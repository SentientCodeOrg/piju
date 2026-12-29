<?php

/**
 * Task Model
 *
 * The unit of work. Belongs to exactly one space, and access is decided on that
 * space — never on the task.
 *
 * ⚠️ EVERY READ GOES THROUGH `Task::visibleTo($adminId)`. A bare
 * `Task::query()` reads every task in every private space, including spaces the
 * reader has never been given. `TaskQueryScopeTest` fails the build when a
 * product service or controller queries this model without the scope.
 *
 * @package App\Models
 */

namespace App\Models;

use App\Services\Ordering\RankOrder;
use App\Services\TaskAccessService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * @property int $id
 * @property int $space_id The HOME board. A task can be on several at once —
 *           see task_space_links and TaskSpaceLinkService — and this is the one
 *           the activity link, the personal space, inline label creation and
 *           the restore path each resolve against.
 * @property int|null $parent_task_id
 * @property string $title
 * @property string|null $description
 * @property string|null $source_url The page this task was made from, when
 *           somebody made it by pasting a link. NOT in the title, which is
 *           plain text on eight screens and in two emails, and no longer in the
 *           description either — see the 2026_08_24 migration.
 * @property string $type
 * @property string|null $approval_status
 * @property int|null $assigned_to
 * @property \Illuminate\Support\Carbon|null $start_date
 * @property \Illuminate\Support\Carbon|null $due_date
 * @property string|null $due_time
 * @property int|null $duration_minutes
 * @property string $priority
 * @property \Illuminate\Support\Carbon|null $completed_at
 * @property int|null $completed_by
 * @property \Illuminate\Support\Carbon|null $created_at
 * @property int|null $created_by
 * @property \Illuminate\Support\Carbon|null $updated_at
 * @property int|null $updated_by
 * @property \Illuminate\Support\Carbon|null $deleted_at
 * @property int|null $deleted_by
 *
 * ⚠️ WHERE A TASK SITS IS NOT ON THIS MODEL. A section and a position are
 * facts about a MEMBERSHIP — the same task is in Doing on one board and in
 * Planned on another — so they live in `task_space_links` and reach a Task
 * only as the `link_section_id` / `link_position` / `link_rank` projections
 * that {@see scopeInSpace()} and {@see scopeWithPlaceOn()} add. None of the
 * three exists unless a board was named, which is the point: there is no
 * answer until there is a question.
 *
 * @method static \Illuminate\Database\Eloquent\Builder visibleTo(int $adminId)
 * @method static \Illuminate\Database\Eloquent\Builder inSpace(int $spaceId)
 * @method static \Illuminate\Database\Eloquent\Builder withPlaceOn(int $spaceId)
 * @method static \Illuminate\Database\Eloquent\Builder inSiblingOrder()
 * @method static \Illuminate\Database\Eloquent\Builder open()
 * @method static \Illuminate\Database\Eloquent\Builder topLevel()
 *
 * Eloquent's magic static API, which plain PHPStan cannot resolve.
 * @method static Task create(array $attributes)
 * @method static Task|null find(mixed $id)
 * @method static \Illuminate\Database\Eloquent\Builder where(mixed ...$args)
 * @method static \Illuminate\Database\Eloquent\Builder query()
 * @method static \Illuminate\Database\Eloquent\Builder withTrashed() */
class Task extends Model
{
    use SoftDeletes;

    /**
     * The address this task came from, if it is one this application will draw.
     *
     * ⚠️ ONE RULE, THREE BLADE CALLERS. The card, the list row and the sub-task
     * row each turn this into an `href`, and the first cut asked the question
     * three times with `Str::startsWith($url, ['http://', 'https://'])` — which
     * is CASE-SENSITIVE, while both the validation rule and the drawer's own
     * check end `/i`. `HTTPS://example.org` was therefore storable, drawn in
     * the drawer, and invisible on exactly the two screens the column was added
     * for.
     *
     * ⚠️ AND IT IS CHECKED HERE EVEN THOUGH TaskRequest CHECKS IT. This is what
     * decides whether a stored value becomes a link, and a row written before
     * that rule existed — or by any path that is not the request — must not.
     *
     * @return string|null
     */
    public function sourceLink(): ?string
    {
        $url = trim((string) ($this->source_url ?? ''));

        return preg_match('#^https?://#i', $url) === 1 ? $url : null;
    }

    protected $table = 'tasks';
    protected $guarded = ['id'];

    public const PRIORITY_LOW = 'low';
    public const PRIORITY_MEDIUM = 'medium';
    public const PRIORITY_HIGH = 'high';
    public const PRIORITY_URGENT = 'urgent';

    /**
     * The four, weakest first.
     *
     * ⚠️ THE LIST EXISTS SO A STORED VALUE CAN BE CHECKED BEFORE IT IS BUILT
     * INTO A TRANSLATION KEY. `__('app.priority_' . $whatever)` on an unknown
     * string returns the key, which is truthy, and prints `tasks.priority_x` at
     * the reader — the trap {@see \App\Services\TaskEventSentence}
     * already guards `Task::TYPES` and `Task::APPROVAL_OUTCOMES` against.
     */
    public const PRIORITIES = [
        self::PRIORITY_LOW,
        self::PRIORITY_MEDIUM,
        self::PRIORITY_HIGH,
        self::PRIORITY_URGENT,
    ];

    /**
     * What KIND of thing this is. Three, and they are genuinely different
     * things rather than a label on the same thing:
     *
     *  - `task` — work with a span. What every row was before the column
     *    existed, and what a row with no type still is.
     *  - `milestone` — a point in time. It has a due date and NO start date;
     *    "the release ships on the 4th" is not three weeks long, and the
     *    timeline draws it as a marker rather than a bar for that reason.
     *  - `approval` — work whose completion is a DECISION. Closing it answers
     *    approved / changes requested / rejected, and `approval_status` records
     *    which, so "it is done" and "it was approved" stop being one fact.
     */
    public const TYPE_TASK = 'task';
    public const TYPE_MILESTONE = 'milestone';
    public const TYPE_APPROVAL = 'approval';

    public const TYPES = [self::TYPE_TASK, self::TYPE_MILESTONE, self::TYPE_APPROVAL];

    /**
     * ⚠️ `changes_requested` LEAVES THE TASK OPEN. It is the one outcome that
     * is not an ending, which is why the outcome cannot live in `completed_at`.
     */
    public const APPROVAL_APPROVED = 'approved';
    public const APPROVAL_CHANGES_REQUESTED = 'changes_requested';
    public const APPROVAL_REJECTED = 'rejected';

    public const APPROVAL_OUTCOMES = [
        self::APPROVAL_APPROVED,
        self::APPROVAL_CHANGES_REQUESTED,
        self::APPROVAL_REJECTED,
    ];

    /**
     * `due_time` is a MySQL TIME and is deliberately left uncast: Eloquent has
     * no time-only cast, and casting it to a datetime would invent a date that
     * then disagrees with `due_date`.
     */
    /**
     * ⚠️ `date:Y-m-d`, NOT `date`.
     *
     * A bare `date` cast is a Carbon at local midnight, and Eloquent serialises
     * it to JSON as UTC. Under Europe/Rome that turns a due date of 2026-08-20
     * into `"2026-08-19T22:00:00.000000Z"` — and every JSON consumer that reads
     * the first ten characters, which is the only sane way to fill a
     * `<input type="date">`, gets the day before.
     *
     * That was not merely a display bug: the drawer sends the whole shape back
     * on every field edit, so changing a task's priority silently walked its due
     * date one day earlier, every time, for anyone east of UTC. The format keeps
     * a date a date.
     */
    protected $casts = [
        'start_date' => 'date:Y-m-d',
        'due_date' => 'date:Y-m-d',
        // Null stays null: "nobody has said how long" is not zero minutes.
        'duration_minutes' => 'integer',
        // ⚠️ CAST, because sqlite hands a tinyint back as the string "0" and
        // MySQL as the int 0 — and `"0"` is falsy in PHP but `!== false`. Every
        // read here asks "does this step come back", and a test that passed on
        // one driver and not the other is exactly what this product's date
        // columns already taught.
        'repeats_with_parent' => 'boolean',
        'completed_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    /**
     * The space this task belongs to, and the thing its access is decided on.
     *
     * @return BelongsTo
     */
    public function space(): BelongsTo
    {
        return $this->belongsTo(Space::class, 'space_id');
    }

    /**
     * Every board this task is on, as membership rows.
     *
     * ⚠️ THE ROWS, NOT THE BOARDS — because what a caller nearly always wants
     * is the section and position this task has ON a given board, which is a
     * property of the membership rather than of either end of it.
     *
     * ⚠️ INCLUDES THE INHERITED ONES (`is_listed = 0`) — a sub-task carried
     * onto a board with a parent it was not linked alongside. Filter for
     * `is_listed` when asking a membership question; do NOT filter for it when
     * asking an access question. See {@see \App\Services\TaskSpaceLinkService}.
     *
     * @return HasMany
     */
    public function links(): HasMany
    {
        return $this->hasMany(SpaceLink::class, 'task_id');
    }

    /**
     * The boards themselves.
     *
     * ⚠️ NOT ACCESS-SCOPED. A task the reader can see through one board names
     * every board it is on, including private ones they have no role in — this
     * relation says which spaces exist behind a task, and the drawer must draw
     * only the ones its reader can view.
     *
     * @return BelongsToMany
     */
    public function spaces(): BelongsToMany
    {
        return $this->belongsToMany(Space::class, 'space_links', 'task_id', 'space_id')
            ->withPivot(['section_id', 'rank', 'is_home', 'is_listed']);
    }

    /**
     * The ONE board this reader may be shown for this task — its home when they
     * can see it, else a board it is linked onto that they can.
     *
     * ⚠️ THE HOME IS NOT ALWAYS THE READER'S TO KNOW. {@see scopeVisibleTo()}
     * admits a task through ANY board it is on, so a task filed on a private
     * board and linked onto a shared one is readable while its home is not —
     * and printing `$task->space->name` then names a board this reader has no
     * role in. Every surface that names, links or groups by "the task's
     * board" asks this instead; {@see \App\Services\TaskDeadlineService} picks
     * the same board in SQL. Null only when no board of theirs is left.
     *
     * ⚠️ `$visibleSpaceIds` IS THE CALLER'S, read once per request from
     * {@see TaskAccessService::visibleSpaceIds()} — never per row. Eager-load
     * `spaces` on a list; unloaded, a link-only task asks one query that reads
     * only boards in that set, and nothing is cached on the model, so a
     * payload serialised after this cannot carry private boards along.
     *
     * ⚠️ A LOADED `spaces` THAT ANSWERS NOTHING IS NOT THE LAST WORD. `/mine`
     * loads the LISTED memberships only ({@see \App\Services\MyTaskQuery::renderRelations()}),
     * while visibility counts an unlisted one too — so a row readable only
     * through an inherited link still asks the query below, one row at a time,
     * which is the rare case.
     *
     * @param array<int, int> $visibleSpaceIds
     * @return Space|null
     */
    public function shownSpace(array $visibleSpaceIds): ?Space
    {
        if (in_array((int) $this->space_id, $visibleSpaceIds) && $this->space !== null) {
            return $this->space;
        }

        if ($this->relationLoaded('spaces')) {
            $shown = $this->spaces
                ->filter(static fn (Space $space): bool => in_array((int) $space->id, $visibleSpaceIds))
                ->sortBy(static fn (Space $space): array => [$space->pivot?->is_home ? 0 : 1, (int) $space->id])
                ->first();

            if ($shown !== null) {
                return $shown;
            }
        }

        return $visibleSpaceIds === [] ? null : $this->spaces()
            ->whereIn('spaces.id', $visibleSpaceIds)
            ->orderByDesc('space_links.is_home')
            ->orderBy('spaces.id')
            ->first();
    }

    /**
     * The board the Task visibility column should name — or null for "Only me".
     *
     * ⚠️ LISTED MEMBERSHIPS, HOME FIRST. A task can sit on the reader's own
     * personal board AND on a shared board at once; asking only
     * `$this->space->isPersonal()` then answers "Only me" about work colleagues
     * on that shared board can already see. The drawer's own gate
     * (`TaskSurface.tsx`'s `isOnlyInMyTasks`) walks every listed board the same
     * way — this is that walk for the list cell.
     *
     * ⚠️ NULL MEANS ONLY PERSONAL BOARDS. Callers draw the lock glyph and
     * `visibility_only_me`. A shared (or tenant-wide) board among the listed
     * links is returned instead — prefer the home board when it is itself
     * shared, else the first non-personal link in home-first order.
     *
     * ⚠️ EXPECTS `spaces` EAGER-LOADED with `is_listed` already filtered when
     * the page asks the multi-home question (My tasks). Without that relation,
     * falls back to the home board alone — the pre-multi-home answer — so a
     * board list that never loads links stays one query per row away from an
     * N+1 rather than paying one here.
     *
     * @return Space|null
     */
    public function visibilitySpace(): ?Space
    {
        if ($this->relationLoaded('spaces') && $this->spaces->isNotEmpty()) {
            foreach ($this->spaces as $space) {
                if (!$space->isPersonal()) {
                    return $space;
                }
            }

            return null;
        }

        $home = $this->space;

        return ($home !== null && !$home->isPersonal()) ? $home : null;
    }

    // ⚠️ NO projectActivity() RELATION HERE. `tasks.project_activity_id` is
    // vestigial for the reason spaces.project_id is, and the relation pointed at
    // App\Models\ProjectActivity -- Sentient OS's, and the other half of the one
    // link this application was extracted out of. Zero rows on all three
    // production instances when it was measured.

    /**
     * The task this one is a sub-task of.
     *
     * @return BelongsTo
     */
    public function parent(): BelongsTo
    {
        return $this->belongsTo(Task::class, 'parent_task_id');
    }

    /**
     * DIRECT children only.
     *
     * ⚠️ Sub-tasks nest now. This relation is one level, which is what a drawer
     * or a count wants; anything asking about the whole SUBTREE — a delete, a
     * cross-space move — must go through {@see \App\Services\TaskTree},
     * or it will silently leave grandchildren behind.
     *
     * @return HasMany
     */
    public function subtasks(): HasMany
    {
        return $this->hasMany(Task::class, 'parent_task_id');
    }

    /**
     * The admin the task is assigned to.
     *
     * @return BelongsTo
     */
    public function assignee(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_to');
    }

    /**
     * Who completed it.
     *
     * @return BelongsTo
     */
    public function completer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'completed_by');
    }

    /**
     * Who created it.
     *
     * @return BelongsTo
     */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Who last updated it.
     *
     * @return BelongsTo
     */
    public function updater(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    /**
     * Discussion on this task, newest last.
     *
     * @return HasMany
     */
    public function comments(): HasMany
    {
        return $this->hasMany(Comment::class, 'task_id');
    }

    /**
     * Files on this task.
     *
     * @return HasMany
     */
    public function attachments(): HasMany
    {
        return $this->hasMany(Attachment::class, 'task_id');
    }

    /**
     * The append-only timeline.
     *
     * @return HasMany
     */
    public function events(): HasMany
    {
        return $this->hasMany(Activity::class, 'task_id');
    }

    /**
     * Admins who get told when something happens here.
     *
     * Following is not access: a follower who loses the space stops being able
     * to read the task, and the notification path checks the space rather than
     * this list.
     *
     * @return BelongsToMany
     */
    public function followers(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'followers', 'task_id', 'user_id')
            ->withPivot('created_at');
    }

    /**
     * The tasks that must finish before this one may start.
     *
     * ⚠️ BOTH SIDES COME OFF ONE TABLE, and the pivot's two columns are used
     * the other way round in each. `blockedBy` joins on `blocked_task_id` and
     * hands back the BLOCKERS; `blocking` joins on `blocker_task_id` and hands
     * back what is waiting. There is no reverse row to keep in step.
     *
     * @return BelongsToMany
     */
    public function blockedBy(): BelongsToMany
    {
        return $this->belongsToMany(
            self::class,
            'dependencies',
            'blocked_task_id',
            'blocker_task_id'
        )->withPivot('created_at', 'created_by');
    }

    /**
     * The tasks that are waiting for this one.
     *
     * @return BelongsToMany
     */
    public function blocking(): BelongsToMany
    {
        return $this->belongsToMany(
            self::class,
            'dependencies',
            'blocker_task_id',
            'blocked_task_id'
        )->withPivot('created_at', 'created_by');
    }

    /**
     * Labels on this task.
     *
     * @return BelongsToMany
     */
    public function labels(): BelongsToMany
    {
        return $this->belongsToMany(Label::class, 'label_task', 'task_id', 'label_id')
            ->withPivot('created_at');
    }

    /**
     * Only tasks on a board this admin may read.
     *
     * ⚠️ The scope every read starts from. An empty visible-space list compiles
     * to a false predicate, so an admin with no access gets no rows rather than
     * an unfiltered query.
     *
     * ⚠️ A UNION SINCE MULTI-HOMING. A task can be on several boards at once
     * and is visible to whoever can see ANY of them. That is not a hole in
     * "access is a property of the space, never of a task" — it is that
     * sentence with the arity changed, and this is still the one place it is
     * decided.
     *
     * ⚠️ THE TWO CLAUSES ARE WRAPPED IN ONE GROUP, EXPLICITLY. Eloquent already
     * wraps the wheres a LOCAL SCOPE adds (`callScope()` calls
     * `addNewWheresWithinGroup()`), so this particular method would be safe
     * without it — measured, not assumed. The group is written out anyway
     * because that protection belongs to the scope wrapper and not to the
     * predicate: the moment this union is copied into a `->when()` chain, a
     * relation constraint or a plain builder somewhere else, a bare
     * `orWhereExists` escapes whatever `where` the caller has already composed
     * and turns a filtered board into "…or anything I can see anywhere". That
     * is a leak with no error message. Anything that repeats this shape outside
     * a scope MUST carry its own group.
     *
     * ⚠️ `is_listed` IS DELIBERATELY NOT MENTIONED. A sub-task kept off a board
     * its parent joined is still readable through that board — the card above
     * it counts the whole subtree, so hiding it would leave a card claiming
     * five sub-tasks over a disclosure that opens on three. Listing is
     * {@see scopeInSpace()}'s question, not this one's.
     *
     * The `space_id` clause is strictly redundant once every task has its home
     * membership row, and is kept as the fast path — an index-covered `whereIn`
     * on a column MySQL already has statistics for — and as the answer if a
     * membership row is ever missing.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeVisibleTo($query, int $adminId)
    {
        $spaceIds = app(TaskAccessService::class)->visibleSpaceIds($adminId);

        return $query->where(function ($scoped) use ($spaceIds) {
            $scoped->whereIn('tasks.space_id', $spaceIds)
                ->orWhereExists(function ($linked) use ($spaceIds) {
                    $linked->from('space_links')
                        ->whereColumn('space_links.task_id', 'tasks.id')
                        ->whereIn('space_links.space_id', $spaceIds);
                });
        });
    }

    /**
     * Only tasks that DRAW on one particular board.
     *
     * ⚠️ WHAT EVERY BOARD, LIST, CALENDAR AND TIMELINE READS, in place of the
     * `where('space_id', …)` they each carried before a task could be on more
     * than one board.
     *
     * ⚠️ IT IS NOT AN ACCESS CHECK and never composes with one. Compose it
     * ON TOP of {@see scopeVisibleTo()}, exactly as the old column predicate
     * was: this says which board's cards are wanted, that says which tasks the
     * reader may see at all.
     *
     * ⚠️ `is_listed` IS REQUIRED HERE. That is the Include-sub-tasks answer:
     * a sub-task carried onto a board with a parent it was not linked alongside
     * draws nowhere on it, while remaining readable through it.
     *
     * ⚠️ THE SECTION AND POSITION COME FROM THE MEMBERSHIP, not from `tasks`.
     * They are per-board facts — the same task sits in Doing here and in
     * Planned there — so the join projects them as `link_section_id` and
     * `link_position`, and every view above orders by the latter.
     *
     * ⚠️ AND `link_rank` BESIDE IT, WHICH IS WHAT THE VIEWS ORDER BY NOW.
     * Phase 3 stage 4 — see {@see \App\Services\Ordering\RankOrder},
     * which carries the argument for every choice here. Two consequences worth
     * stating at the projection rather than at the eighteen call sites:
     *
     *  - it is added only when the column EXISTS, because a deploy is a
     *    checkout and then a migration, in that order, and a fixture builds
     *    this table from whichever migrations it happens to list;
     *  - so a caller must ask `RankOrder` for its `ORDER BY` too rather than
     *    naming `link_rank` by hand — the two guards have to be the same guard,
     *    or a board sorts by a column the select did not add.
     *
     * ⚠️ `task_space_links.rank` IS QUOTED BY THE BUILDER, NOT BY THIS FILE.
     * `rank` is a reserved word in MySQL 8 (it is the window function) and legal
     * bare in SQLite, so a hand-written `DB::raw('… rank as link_rank')` here
     * would be a syntax error in production that no test in this repository
     * could catch. The two projections above are `DB::raw()` because
     * `section_id` and `position` are ordinary words; this one is handed to
     * `addSelect()` as a plain `x as y` string deliberately, because that is
     * the form Laravel's grammar splits and backticks on both sides.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $spaceId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeInSpace($query, int $spaceId)
    {
        $query
            ->join('space_links', 'space_links.task_id', '=', 'tasks.id')
            ->where('space_links.space_id', $spaceId)
            ->where('space_links.is_listed', true)
            // ⚠️ `tasks.*` EXPLICITLY. A join without it selects the pivot's
            // columns too, and `id` from the right-hand table overwrites the
            // task's own — every model in the result would then carry its
            // membership row's id, and every link built from one would point at
            // the wrong task.
            ->select('tasks.*')
            ->addSelect(DB::raw('space_links.section_id as link_section_id'));

        // ⚠️ THE RANK ONLY WHERE THE COLUMN IS, WHICH THIS DID NOT ASK. The
        // projection was unconditional, though {@see rankOnBoard()} says a
        // paragraph above that this scope "adds the projection only when the
        // column exists" — and on an instance whose checkout has landed but
        // whose migration has not, naming it is not a null: PostgreSQL reads
        // `space_links.rank` on a table without that column as the BUILT-IN
        // `rank()` ordered-set aggregate and refuses the query outright
        // (42809, `WITHIN GROUP is required`). Every board read through this
        // scope was a 500 for the length of that window.
        if (RankOrder::of()->has('space_links')) {
            $query->addSelect('space_links.rank as link_rank');
        }

        return $query;
    }


    /**
     * This row's rank on the board it was fetched for, or null if it has none.
     *
     * ⚠️ NO SENTINEL, UNLIKE {@see placeOnBoard()}, AND THE ASYMMETRY IS THE
     * POINT. `NO_PLACE` exists because an int comparator has to put an unplaced
     * row SOMEWHERE, and last was the answer that matched the SQL. A rank has
     * no such obligation: the browser's comparator uses a pair of ranks only
     * when it has BOTH, so "absent" can stay absent instead of being dressed up
     * as a value. Inventing one here — `'zzz'`, or an empty string that sorts
     * first — would be a claim about an ordering the server never made.
     *
     * ⚠️ AND ABSENT IS THE ORDINARY CASE ON AN INSTANCE THAT HAS NOT MIGRATED.
     * {@see scopeInSpace()} adds the projection only when the column exists, so
     * this returns null for every row until the rank migration has run, and the
     * view falls back to `position` on its own. That is the same guard, read
     * from the other end.
     *
     * @return string|null
     */
    public function rankOnBoard(): ?string
    {
        // ⚠️ `getAttribute()`, for the same reason as above: `link_rank` is a
        // projection two scopes add, and on an unmigrated instance not even
        // they add it.
        $rank = $this->getAttribute('link_rank');

        return $rank === null ? null : (string) $rank;
    }

    /**
     * Where these tasks sit on ONE named board, without narrowing them to it.
     *
     * ⚠️ THE CROSS-BOARD ANSWER TO {@see scopeInSpace()}. My tasks lists work
     * from every board the reader belongs to and arranges the part of it that
     * is on their OWN board — so it needs the section and the position from
     * that one board while still listing rows that are on none of it.
     * `inSpace()` cannot do that: it is a join, and a join is a filter.
     *
     * ⚠️ CORRELATED SUBSELECTS, NOT A JOIN, and that is the whole point. The
     * product's rule is never to JOIN `task_space_links` in a query that is not
     * already per-board — a join whose predicate somebody later loosens starts
     * returning one row per membership, and a card counted twice is a bug with
     * no error message. A subselect cannot do that whatever is done to it.
     *
     * ⚠️ NULL IS A REAL ANSWER HERE, and it means "not on that board" rather
     * than "in no section". A row with no place on the board being asked about
     * has no place to draw and falls to the id tie-break, which is what every
     * caller wants: the group it belongs to is somebody else's board.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $spaceId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeWithPlaceOn($query, int|array $spaceId, ?int $userId = null)
    {
        // ⚠️ SEVERAL BOARDS AT ONCE, for My tasks. A personal board is per
        // workspace and a task is in exactly one workspace, so among a
        // reader's personal boards a task has at most ONE place — the
        // `limit(1)` below stays a formality rather than a coin toss.
        $ids = array_values(array_map('intval', (array) $spaceId));
        $spaceList = implode(', ', $ids ?: [0]);

        if ($userId !== null && $userId > 0) {
            if ($query->getQuery()->columns === null) {
                $query->select('tasks.*');
            }

            $query->leftJoin('mine_links as ml', function ($join) use ($userId) {
                $join->on('ml.task_id', '=', 'tasks.id')
                    ->where('ml.user_id', '=', $userId);
            });

            $query->selectRaw("CASE WHEN ml.id IS NOT NULL THEN ml.mine_section_id ELSE (select sl.section_id from space_links sl where sl.task_id = tasks.id and sl.space_id in ({$spaceList}) limit 1) END AS link_section_id");
            $query->selectRaw("CASE WHEN ml.id IS NOT NULL THEN ml.\"rank\" ELSE (select sl.\"rank\" from space_links sl where sl.task_id = tasks.id and sl.space_id in ({$spaceList}) limit 1) END AS link_rank");

            return $query;
        }

        // ⚠️ `limit(1)`, LIKE {@see scopeInSiblingOrder()} BELOW. A scalar
        // subquery that returns two rows is `1242 Subquery returns more than
        // one row` — a 500 on every page that composes this — and the only
        // thing standing between here and that is `uniq_task_space_link`. This
        // table carries no foreign keys by design, and its production copy has
        // already diverged once from what its own migration declares, so the
        // index is not something to bet a page on.
        $place = fn (string $column) => SpaceLink::query()
            ->select($column)
            ->whereColumn('space_links.task_id', 'tasks.id')
            ->whereIn('space_links.space_id', $ids)
            ->limit(1);

        $query->addSelect(['link_section_id' => $place('section_id')]);

        // ⚠️ THE RANK IS A THIRD SUBSELECT, NOT A CHEAPER SHORTCUT. It is one
        // more correlated read of the same row through the same index, which is
        // what the other two already are — and taking it any other way would
        // mean joining, which this method's docblock spends four paragraphs
        // explaining it must never do. `select('rank')` is backticked by the
        // builder; see {@see scopeInSpace()} on why that matters.
        // ⚠️ UNCONDITIONAL, LIKE EVERY OTHER RANK READ SINCE STAGE 3.6. The
        // guard that stood here asked whether the column existed, which was a
        // real question in a product whose fixtures each listed their own
        // migrations. Here the schema declares it NOT NULL, so the answer is
        // always yes — and a memoised false was enough to make My tasks order
        // by a column the select had skipped.
        $query->addSelect(['link_rank' => $place(RankOrder::COLUMN)]);

        return $query;
    }

    /**
     * Sub-tasks in the order they are drawn under their parent.
     *
     * ⚠️ THE ONE ORDERING THAT IS THE SAME ON EVERY BOARD, which is why it can
     * be asked without naming one. A sub-task is grouped by its parent rather
     * than by a section — it takes no place in a column anywhere — so every one
     * of its membership rows carries the same number, and the home row is
     * simply the one every task is guaranteed to have.
     *
     * ⚠️ IT ORDERS RATHER THAN PROJECTING, deliberately. A `withHomePlace()`
     * that merely handed back the home board's numbers would be reached for by
     * the next person writing a board query, and would quietly draw one board's
     * arrangement on another. This can only do the one thing it is for.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeInSiblingOrder($query)
    {
        // ⚠️ ONE SUBSELECT PER COLUMN, AND THE RANK GOES IN FRONT. Phase 3
        // stage 4: `rank` is the ordering and `position` is the tie-break
        // beneath it — see {@see \App\Services\Ordering\RankOrder} for
        // why the second is kept and why there is no null-aware wrapper around
        // the first. Each of these is the same correlated read of the same home
        // membership row; the `limit(1)` on both is what stands between here
        // and `1242 Subquery returns more than one row`, exactly as it did when
        // there was only one of them.
        $home = fn (string $column) => SpaceLink::query()
            ->select($column)
            ->whereColumn('space_links.task_id', 'tasks.id')
            ->where('space_links.is_home', true)
            ->limit(1);

        if (RankOrder::of()->has('space_links')) {
            $query->orderBy($home(RankOrder::COLUMN));
        }

        return $query
            ->orderBy($home('rank'))
            ->orderBy('tasks.id');
    }

    /**
     * Tasks nobody has completed yet.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeOpen($query)
    {
        return $query->whereNull('completed_at');
    }

    /**
     * Tasks this person has NOT held back — snoozed past `$today` or parked
     * ("Someday"). The one server definition of "held"
     * (dev-docs/2026-10-12-simpler-surface-features.md D2, `mine_flags`).
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $userId
     * @param string $today The reader's day, `Y-m-d` — `HostClock::nowFor()`.
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeNotHeldBy($query, int $userId, string $today)
    {
        return $query->whereNotExists(fn ($held) => self::heldFlag($held, $userId, $today));
    }

    /**
     * The inverse of {@see scopeNotHeldBy()}, for `held=only`.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @param int $userId
     * @param string $today
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeHeldBy($query, int $userId, string $today)
    {
        return $query->whereExists(fn ($held) => self::heldFlag($held, $userId, $today));
    }

    private static function heldFlag($held, int $userId, string $today): void
    {
        $held->from('mine_flags')
            ->whereColumn('mine_flags.task_id', 'tasks.id')
            ->where('mine_flags.user_id', $userId)
            ->where(fn ($state) => $state->whereNotNull('mine_flags.parked_at')
                ->orWhere('mine_flags.snoozed_until', '>', $today));
    }

    /**
     * Top-level tasks — the ones a board draws as cards.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeTopLevel($query)
    {
        return $query->whereNull('parent_task_id');
    }

    /**
     * Whether the task is done.
     *
     * @return bool
     */
    public function isComplete(): bool
    {
        return $this->completed_at !== null;
    }

    /**
     * Whether this task is a sub-task of another.
     *
     * @return bool
     */
    public function isSubtask(): bool
    {
        return $this->parent_task_id !== null;
    }

    /**
     * What kind of thing this is, with the default spelled out.
     *
     * ⚠️ Read through here rather than off the column. Rows that predate the
     * column have NULL in it on any instance where the default did not apply,
     * and a screen switching on a null kind draws nothing at all.
     *
     * @return string
     */
    public function kind(): string
    {
        $type = (string) ($this->type ?? '');

        return in_array($type, self::TYPES, true) ? $type : self::TYPE_TASK;
    }

    /**
     * A point in time rather than a span.
     *
     * @return bool
     */
    public function isMilestone(): bool
    {
        return $this->kind() === self::TYPE_MILESTONE;
    }

    /**
     * Work whose completion is a decision.
     *
     * @return bool
     */
    public function isApproval(): bool
    {
        return $this->kind() === self::TYPE_APPROVAL;
    }

    /**
     * The fields this task's BOARD defines.
     *
     * ⚠️ Through the space, not through the task: a field is part of how one
     * board works, and a task that moves arrives under a different set.
     *
     * @return HasMany
     */
    public function fieldValues(): HasMany
    {
        return $this->hasMany(FieldValue::class, 'task_id');
    }

    /**
     * Whether the task is past its due date and still open, on the READER's day.
     *
     * ⚠️ Compared against the START of today, not against now. `due_date` is
     * cast to a date, so it is midnight; `->isPast()` would call a task due
     * TODAY overdue from 00:00:01 onwards, and a red chip on work that is not
     * late yet is a lie the reader learns to ignore.
     *
     * ⚠️ `$today` IS REQUIRED, AND IT USED TO BE `Carbon::today()` — the
     * PROCESS clock, which is the STORAGE zone and nobody's day. "Is this
     * late" is a question about whoever is reading the chip, and the four
     * screens that draw this beside a {@see \App\Services\DueLabel} word were
     * saying "Today" and "late" about one task at once, because only the WORD
     * had been moved onto the reader's day. The default is gone rather than
     * redirected — dev-docs/2026-09-02-pijuapp-time-zones.md, "a caller who
     * cannot name a day must not be handed the machine's, because the wrong
     * answer still returns rows". A leaf with genuinely no reader in scope
     * passes {@see \readerToday()}; everybody else threads the `$readerNow`
     * they already hold from {@see \App\Contracts\HostClock}.
     *
     * ⚠️ AND IT IS A COMPARISON OF `'Y-m-d'` STRINGS, NEVER OF INSTANTS —
     * {@see \App\Services\PublishedBoard::factsFor()} states the whole of the
     * reasoning and this is the same fix on the signed-in side. `due_date` is
     * cast `date:Y-m-d`, so it is midnight in the STORAGE zone and carries no
     * zone of its own; a reader's day arrives as midnight in THEIRS. West of
     * UTC the second instant is LATER than the first, so `lt()` called a task
     * due TODAY overdue for every reader in the Americas — measured true for
     * America/New_York and America/Los_Angeles and false for UTC, Europe/Rome
     * and Pacific/Auckland, on one and the same row. Two `'Y-m-d'` strings
     * cannot have an operand-zone mismatch, and lexicographic order on that
     * format is chronological order; the same trap
     * {@see \App\Services\DueBucket::for()} and
     * {@see \App\Services\DueLabel::classify()} document at length.
     *
     * @param Carbon $today The reader's own today — read for its CALENDAR DAY
     *        and nothing else. Any zone, any hour; both are discarded.
     * @return bool
     */
    public function isOverdue(Carbon $today): bool
    {
        return $this->completed_at === null
            && $this->due_date !== null
            && $this->due_date->format('Y-m-d') < $today->format('Y-m-d');
    }
}
