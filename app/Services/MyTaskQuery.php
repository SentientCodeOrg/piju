<?php

namespace App\Services;

use App\Contracts\HostClock;
use App\Models\Task;
use App\Services\Ordering\RankOrder;
use App\Services\Ordering\TextFold;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Support\Collection;

/**
 * What "My tasks" is made of: the reader's own board, plus the work other
 * people have put on their plate.
 *
 * My tasks used to be a space and nothing else — a private board you had to
 * remember to copy things into, next to a Home listing what was actually
 * assigned to you. Two pages for one question. It is one set now: the tasks in
 * your personal space, and the tasks assigned to you wherever they live.
 *
 * ⚠️ THE TWO HALVES OVERLAP ON PURPOSE. A personal task you assigned to
 * yourself is both, and answers to both questions. The scopes below are
 * questions, not a partition:
 *
 *   - `all`      — everything on your plate: yours, plus what is assigned to you
 *   - `assigned` — assigned to you, wherever it lives, including your own board
 *   - `personal` — everything on your own board, assigned or not
 *
 * ⚠️ SCOPED THROUGH `Task::visibleTo()` like every other read in this product.
 * "Assigned to me" is not an access rule: an assignment can outlive the
 * membership that allowed it, and this list must not be the thing that keeps
 * showing a task in a space somebody has been removed from.
 *
 * @package App\Services
 */
final class MyTaskQuery
{
    public const SCOPE_ALL = 'all';
    public const SCOPE_ASSIGNED = 'assigned';
    public const SCOPE_PERSONAL = 'personal';

    /** @var string[] In the order the switcher draws them. */
    public const SCOPES = [self::SCOPE_ALL, self::SCOPE_ASSIGNED, self::SCOPE_PERSONAL];

    /**
     * What every card and row draws, loaded either way.
     *
     * ⚠️ ONE LIST, SO THE TWO PATHS CANNOT DRIFT. The unbounded path eager
     * loads these before the fetch; the bounded one loads the same set after
     * the `LIMIT` ({@see bounded()}). Spelling them twice is how a row that
     * came back bounded ends up missing a relation the view assumes.
     *
     * ⚠️ `spaces` IS THE LISTED MEMBERSHIPS, HOME FIRST — what
     * {@see Task::visibilitySpace()} and the Task visibility column read so a
     * task homed on the personal board but also linked onto a shared one does
     * not say "Only me". Inherited (`is_listed = 0`) rows stay out: they are
     * an access fact, not a board the task draws on.
     *
     * @return array<int|string, string|\Closure>
     */
    public static function renderRelations(): array
    {
        return [
            'space',
            'parent',
            'labels',
            'assignee',
            'creator',
            'followers',
            'spaces' => static function ($query): void {
                $query->wherePivot('is_listed', true)
                    ->orderByDesc('space_links.is_home')
                    ->orderBy('space_links.id');
            },
        ];
    }

    /**
     * What PHP's `trim()` strips, spelled for `btrim()`.
     *
     * ⚠️ POSTGRES' `btrim()` STRIPS SPACES AND NOTHING ELSE by default, while
     * PHP's `trim()` — which is what {@see TaskSort::titleKey()} and
     * {@see TaskSort::personKey()} call — also strips tab, newline, carriage
     * return and vertical tab. `\0` is left out because a `text` column cannot
     * hold one. A title somebody pasted with a leading tab is the whole reason
     * `TaskSort` trims at all, and an `ORDER BY` that did not would sort it
     * somewhere the PHP comparator does not.
     */
    private const TRIM_CHARS = "E' \\t\\n\\r\\x0B'";

    /**
     * The scope a request asked for, or the default.
     *
     * Pure, and it never throws: `?scope=` arrives from URL bars and stale
     * bookmarks, and a page that 500s on its own query string is worse than one
     * that ignores it.
     *
     * @param mixed $raw
     * @return string One of self::SCOPES.
     */
    public static function scopeFrom($raw): string
    {
        return is_string($raw) && in_array($raw, self::SCOPES, true) ? $raw : self::SCOPE_ALL;
    }

    /**
     * The scope as a URL writes it: the default workload writes as nothing.
     *
     * ⚠️ ONE SPELLING FOR A RULE SIX LINKS CARRIED BY HAND. Every self-link on
     * /tasks/mine — the view switcher, the sort and group menus, the saved-view
     * rows and the stock presets — has to say "scope=all is a bare URL", and
     * each was its own ternary; a change to the suppression rule had six call
     * sites to find and match.
     *
     * @param string|null $scope
     * @return string|null Null where the URL should carry no scope at all.
     */
    public static function queryScope(?string $scope): ?string
    {
        return $scope === null || $scope === self::SCOPE_ALL ? null : $scope;
    }

    /**
     * The reader's work, in one set.
     *
     * ⚠️ TOP-LEVEL ONLY ON YOUR OWN BOARD, everything assigned to you elsewhere.
     * A sub-task somebody assigned you is work on your plate exactly as a
     * top-level one is — Home has always listed both — while your own board
     * draws its own hierarchy, and a sub-task of yours shown as a card beside
     * its parent would be the same work counted twice.
     *
     * ⚠️ THE FILTERS ARE THE SPACE PAGE'S, applied here for the same reason the
     * orders are: this page draws the same board and list partials, and a
     * control that worked on one board and not on another reads as the page
     * being broken rather than as a page with fewer options. My tasks had no
     * search at all until 2026-08-21 — the one screen in the product where a
     * reader's whole workload lands, with no way to ask "which of these are
     * urgent" or to type two words from a title.
     *
     * ⚠️ UNBOUNDED UNLESS A `$window` IS HANDED IN, AND THAT IS THE OPT-IN.
     * This method has never had a `LIMIT`: `/mine` is still Blade, renders the
     * WHOLE set, and shares this query with the calendar feed, the planner and
     * Focus — so a bound applied unconditionally would cut the live page to one
     * page of rows. With no window the query built below is byte-for-byte the
     * one this method has always run; with one it gains an `ORDER BY` that
     * reproduces {@see TaskSort::compare()} in SQL, a `LIMIT`, and a keyset
     * cursor. {@see MyTaskWindow} carries the request and the answer.
     *
     * @param int $adminId
     * @param int $personalSpaceId The reader's own space.
     * @param string $scope One of self::SCOPES.
     * @param SpaceFilters|null $filters Nothing filtered when absent.
     * @param MyTaskWindow|null $window One page of the reader's chosen order,
     *        or null for every matching row in board order — today's behaviour
     *        and every existing caller's.
     * @param string|null $dueDate Restrict a Today card read before loading its rows.
     * @return Collection<int, Task>
     */
    public function tasks(
        int $adminId,
        int|array $personalSpaceId,
        string $scope,
        ?SpaceFilters $filters = null,
        ?MyTaskWindow $window = null,
        ?string $dueDate = null
    ): Collection {
        // ⚠️ ONE LIST ACROSS EVERY WORKSPACE. A personal board is per
        // workspace, so "my own board" is one board per workspace the
        // reader is in, and this page walks all of them: the design choice is
        // that a person has ONE list of tasks and narrows it with filters,
        // never one list per workspace to switch between.
        $personalSpaceIds = array_values(array_map('intval', (array) $personalSpaceId));

        $query = Task::visibleTo($adminId)
            // ⚠️ WHERE EACH ROW SITS ON THE READER'S OWN BOARD, and only there.
            // This page lists work from every board the reader belongs to, and
            // arranges exactly one of them: their own. A row that is somebody
            // else's gets no place at all — which is right, because it has none
            // here — and falls to the id tie-break below.
            //
            // ⚠️ `withPlaceOn()`, NOT `inSpace()`. That one is a join, and a
            // join is a filter: it would narrow this page to the reader's own
            // board and drop everything assigned to them elsewhere.
            ->withPlaceOn($personalSpaceIds, $adminId)
            // `space` for the board a task came out of, which is the first thing
            // a reader needs from a row that is not theirs; the rest is what
            // every card and row draws anyway.
            //
            // ⚠️ DEFERRED PAST THE `LIMIT` ON THE BOUNDED PATH, AND ONLY THERE.
            // These relations are what the CARD draws, not what the ORDER reads: the
            // bounded `ORDER BY` reaches the assignee's, the creator's, the
            // board's and the workspace's names through correlated subselects
            // on the row itself, so nothing here is needed to decide WHICH rows
            // a page holds. Loading them before the limit is queries over
            // every candidate row to render 258 of them. {@see bounded()}
            // re-loads exactly these, by name, over the page's rows alone — so
            // a row that comes back is carrying the same set either way.
            ->with($window === null ? self::renderRelations() : [])
            ->withCount(self::counts());

        // ⚠️ `pinned=only` IS NOT THE PLATE: a pin may sit on a colleague's card,
        // and the list's band ({@see pinned()}) draws it, so the preset must too.
        if (!$filters?->pinned) {
            $query->where(fn ($outer) => $this->onPlate($outer, $adminId, $personalSpaceIds, $scope));
        }

        // ⚠️ THE READER'S OWN HOLDS, AFTER THE GROUPED PLATE AND NEVER INSIDE
        // IT (same reason as the filters below). A snoozed or Someday task is
        // off every list of theirs — Mine, Focus, the planner backlog, Home's
        // due-today read — and `held=only` is the one way to see them.
        // `pinned=only` narrows to the reader's pins, wherever they sit.
        $today = app(HostClock::class)->nowFor($adminId)->format('Y-m-d');
        $filters?->held ? $query->heldBy($adminId, $today) : $query->notHeldBy($adminId, $today);

        if ($filters?->pinned) {
            $query->whereExists(fn ($pin) => self::pinFlag($pin, $adminId));
        }

        // ⚠️ AFTER the scope and never inside it. The two `orWhere`s above are
        // already grouped for exactly this reason: with `A OR B AND C` flattened,
        // C alone would decide the page and a filtered My tasks would list other
        // people's work.
        if ($filters !== null) {
            $filters->apply($query, $adminId);
        }
        if ($dueDate !== null) {
            $query->where('tasks.due_date', $dueDate);
        }

        // ⚠️ NULLS LAST, WHICH IS NOT WHAT EITHER DRIVER DOES BY DEFAULT.
        // `link_position` is null for every row that is not on the reader's own
        // board, and both MySQL and SQLite sort null FIRST ascending — so a
        // plain `orderBy` put everybody else's work ahead of the reader's own.
        // The list view hid it by drawing the two lanes as separate groups; the
        // calendar and the timeline are handed this collection merged and did
        // not. `IS NULL` is 0/1 on both drivers, so one expression covers them.
        //
        // ⚠️ AND THE `IS NULL` TERM STAYS IN FRONT OF THE RANK, WHICH IS THE
        // ONE ORDERING IN THE PRODUCT WHERE THAT MATTERS. Phase 3 stage 4 reads
        // this list by `link_rank`, but the two NULLs here mean different
        // things: a null RANK is "on the board, not backfilled yet" and sorts
        // first, while a null POSITION is "not on this reader's board at all"
        // and must sort LAST. Putting the rank first would collapse the two and
        // hand somebody else's work the top of the page again — the exact
        // regression the paragraph above records. {@see TaskSort::compare()}
        // mirrors these four terms in the same order, because the browser and
        // the server have to agree about this list.
        // ⚠️ `NULLS LAST` RATHER THAN AN `IS NULL` PARTITION, AND POSTGRES FORCES IT.
            // An output alias may be named BARE in ORDER BY but not used inside
            // an EXPRESSION there — `ORDER BY link_rank` resolves,
            // `ORDER BY link_rank IS NULL` does not, and the column "does not
            // exist". MySQL allowed both, which is why the partition form was
            // written. Postgres has the thing the partition was imitating.
            //
            // A NULL here means the subselect matched nothing — not on the
            // board this page arranges — and those rows go last.
        if ($window !== null) {
            return $this->bounded($query, $window, $personalSpaceIds, $adminId);
        }

        return $query
            ->orderByRaw('link_rank ASC NULLS LAST')
            ->orderBy('tasks.id')
            ->get();
    }

    /** The counts a card or row draws, shared by {@see tasks()} and {@see pinned()}. */
    private static function counts(): array
    {
        return [
            'subtasks',
            'subtasks as completed_subtasks_count' => fn ($query) => $query->whereNotNull('completed_at'),
            // ⚠️ SAME COUNT THE BOARD PAGE TAKES (`SpaceController`), so the
            // layer-group badge and the collaborators gate on `/mine` see
            // multi-homed rows instead of always reading the default `1`.
            'links as board_count',
        ];
    }

    private static function pinFlag($pin, int $adminId): void
    {
        $pin->from('mine_flags')
            ->whereColumn('mine_flags.task_id', 'tasks.id')
            ->where('mine_flags.user_id', $adminId)
            ->whereNotNull('mine_flags.pinned_at');
    }

    /**
     * The reader's pinned tasks, newest pin first — the band above the lists.
     *
     * ⚠️ NOT THE PLATE: anyone who can see a task may pin it, so a pin on a
     * colleague's card is here though {@see tasks()} would never list it. Live
     * pins only — open, unbinned, visible — the same set {@see \App\Services\Mine\MineFlags}
     * counts against the limit. Rows come back in {@see tasks()}'s shape.
     *
     * @param int $adminId
     * @param array<int, int> $personalSpaceIds
     * @param SpaceFilters|null $filters The list's own search and filters: a pin
     *        that does not match them is not drawn.
     * @return Collection<int, Task>
     */
    public function pinned(int $adminId, array $personalSpaceIds, ?SpaceFilters $filters = null): Collection
    {
        return Task::visibleTo($adminId)
            ->withPlaceOn(array_values(array_map('intval', $personalSpaceIds)), $adminId)
            ->with(self::renderRelations())
            ->withCount(self::counts())
            ->whereNull('tasks.completed_at')
            ->whereExists(fn ($pin) => self::pinFlag($pin, $adminId))
            ->when($filters !== null, fn ($query) => $filters->apply($query, $adminId))
            ->orderByRaw('(select mine_flags.pinned_at from mine_flags where mine_flags.task_id = tasks.id and mine_flags.user_id = ?) desc', [$adminId])
            ->orderByDesc('tasks.id')
            ->get();
    }

    /**
     * Plan's booked timed tasks on these days, and nothing a card draws.
     *
     * ⚠️ THE PLATE {@see tasks()} LISTS, NARROWED IN SQL — `/plan/head` is re-asked
     * after every act on the day, and loading the whole plate with its relations
     * to read a few due times cost a query per relation on every refresh.
     * {@see PlannerWeek::bookedTasks()} still owns the rule; these `where`s only
     * leave out rows it would drop anyway.
     *
     * @param int $adminId
     * @param array<int, int> $personalSpaceIds
     * @param string $fromYmd
     * @param string $untilYmd
     * @return Collection<int, Task>
     */
    public function timedBetween(int $adminId, array $personalSpaceIds, string $fromYmd, string $untilYmd): Collection
    {
        return Task::visibleTo($adminId)
            ->where(fn ($outer) => $this->onPlate($outer, $adminId, array_values(array_map('intval', $personalSpaceIds)), self::SCOPE_ALL))
            ->notHeldBy($adminId, app(HostClock::class)->nowFor($adminId)->format('Y-m-d'))
            ->whereBetween('tasks.due_date', [$fromYmd, $untilYmd])
            ->whereNotNull('tasks.due_time')
            ->whereNull('tasks.completed_at')
            ->where('tasks.duration_minutes', '>', 0)
            ->get(['tasks.id', 'tasks.due_date', 'tasks.due_time', 'tasks.duration_minutes', 'tasks.completed_at']);
    }

    /**
     * Which rows are the reader's plate — {@see tasks()}'s scope, in one copy.
     * Public so that a reader needing the plate without the list's relations
     * ({@see JournalFacts}) shares the predicate rather than a transcript of it.
     *
     * @param Builder<Task> $outer
     * @param array<int, int> $personalSpaceIds
     */
    public function onPlate($outer, int $adminId, array $personalSpaceIds, string $scope): void
    {
        if ($scope !== self::SCOPE_ASSIGNED) {
            $outer->orWhere(function ($own) use ($personalSpaceIds): void {
                // ⚠️ MEMBERSHIP, NOT THE HOME COLUMN. A task can be
                // ADDED to a personal board without living there — that
                // is what "put this on my list" means now — and reading
                // `space_id` would draw only the ones created here.
                //
                // ⚠️ `is_listed`, because this lane is a LIST. A
                // sub-task carried onto the board with its parent draws
                // under that parent, not as a row of its own; the
                // `parent_task_id IS NULL` beside it says the same
                // thing and both have to agree.
                $own->whereExists(function ($linked) use ($personalSpaceIds): void {
                    $linked->from('space_links')
                        ->whereColumn('space_links.task_id', 'tasks.id')
                        ->whereIn('space_links.space_id', $personalSpaceIds)
                        ->where('space_links.is_listed', true);
                })->whereNull('parent_task_id');
            });
        }

        if ($scope !== self::SCOPE_PERSONAL) {
            $outer->orWhere('assigned_to', $adminId);
        }
    }

    /**
     * The candidate set {@see \App\Http\Controllers\FocusController::show()}
     * picks from: every open, unblocked task on the reader's plate.
     *
     * ⚠️ EXTRACTED VERBATIM FROM `FocusController::show()` (:119-134), SAME
     * BEHAVIOUR. Two filters on top of {@see tasks()}'s `SCOPE_ALL`: finished
     * work is not work, and neither is a task waiting on somebody else's — see
     * that method's own comments for why each exists. Nothing here decides
     * which ONE task wins; {@see FocusPick::chooseFrom()} still does that over
     * whatever this returns.
     *
     * @param int $adminId
     * @param TaskSpaceService $spaces
     * @param TaskDependencyService $dependencies
     * @return Collection<int, Task>
     */
    public function focusCandidates(
        int $adminId,
        TaskSpaceService $spaces,
        TaskDependencyService $dependencies
    ): Collection {
        $candidates = $this
            // One list across every workspace — every personal board.
            ->tasks($adminId, $spaces->personalSpaceIds($adminId) ?: [$spaces->personalIdFor($adminId)], self::SCOPE_ALL)
            // Finished work is not work — a list draws it struck through, one
            // task on a screen is an instruction.
            ->filter(fn (Task $task): bool => $task->completed_at === null);

        // Blocked work is not work either: waiting on somebody else's task is
        // precisely a wall, and handing it to this page would fail the only
        // thing it does.
        $blocked = $dependencies->openBlockersFor($candidates->pluck('id')->all());

        return $candidates->reject(fn (Task $task): bool => isset($blocked[(int) $task->id]));
    }

    /**
     * Whether an order can be pushed into SQL at all.
     *
     * Eleven of the twelve keys {@see TaskSort::MINE_OPTIONS} offers can:
     * MANUAL is already the query's own order, and TITLE, DUE, PRIORITY,
     * ASSIGNEE, CREATOR, CREATED, MODIFIED, COMPLETED, SPACE and WORKSPACE each
     * reduce to one expression over the row. Two cannot:
     *
     *  - {@see TaskSort::LABEL} — a task carries several labels and the order
     *    is "the alphabetically first one", which is a `MIN()` over a
     *    many-to-many, not a column.
     *  - `field.<id>` — the id a row answers under is its OWN board's, resolved
     *    per board by `template_key` and folded onto the reader's board's id in
     *    PHP by {@see TaskFieldService::valuesAcrossSpaces()}. The query cannot
     *    know that map, which is a cross-board join problem and not a decode.
     *
     * ⚠️ **AN ALLOW-LIST, NOT A DENY-LIST, AND THE DIFFERENCE IS WHAT A
     * TWELFTH KEY DOES.** Written as "everything except LABEL and `field.*`", a
     * key added to {@see TaskSort::KEYS} tomorrow would arrive here claiming to
     * be expressible, fall through {@see keyTerm()}'s `match` to whatever the
     * default arm says, and order the page by something nobody asked for —
     * silently, because the rows would still be rows. Named explicitly, a new
     * key is simply not SQL-orderable until somebody writes its expression:
     * the capped PHP path, which is slower and right, instead of fast and
     * wrong.
     *
     * @param TaskSort $sort
     * @return bool
     */
    public static function sqlOrderable(TaskSort $sort): bool
    {
        $expressible = [
            TaskSort::TITLE,
            TaskSort::DUE,
            TaskSort::PRIORITY,
            TaskSort::ASSIGNEE,
            TaskSort::CREATOR,
            TaskSort::CREATED,
            TaskSort::MODIFIED,
            TaskSort::COMPLETED,
            TaskSort::SPACE,
            TaskSort::WORKSPACE,
        ];

        foreach ($sort->sorts as $entry) {
            if (!in_array($entry['key'], $expressible, true)) {
                return false;
            }
        }

        return true;
    }

    /**
     * One page of the reader's order, taken in SQL.
     *
     * ⚠️ **THE TIE-BREAK TAIL IS THE WHOLE CORRECTNESS PROBLEM, AND IT IS WHY
     * A BARE `LIMIT` WOULD HAVE BEEN SILENTLY WRONG.** The rows were ordered by
     * the board's arrangement and re-sorted in PHP afterwards, so a `LIMIT`
     * bolted on to the query as it stood would have taken the first N by RANK
     * and sorted those — a different set from the first N of the sorted whole,
     * with nothing on the page to say so. {@see orderTerms()} reproduces
     * {@see TaskSort::compare()} term for term: the chosen keys, then the
     * implicit `DUE` ascending that method asks when nobody asked for it, then
     * {@see TaskSort::comparePlace()}'s three — unplaced last, the rank, the
     * id. Get any one of them wrong and the bounded page is a DIFFERENT set
     * from the unbounded one, not merely a differently ordered one.
     *
     * ⚠️ **THE TWO PHP-ONLY ORDERS STOP BEING UNBOUNDED WITHOUT BECOMING A
     * PAGE.** LABEL and `field.<id>` come back as the first
     * {@see MineWire::DISPLAY_CAP} rows in the CHEAP board order, for the
     * caller to sort and page in memory. Say plainly what that costs: above
     * 5,000 matching tasks those two orders sort an ARBITRARY 5,000 rather than
     * the true first 5,000 — the alphabetically-first label of row 5,001 is
     * never looked at, so a task that belongs at the top of a label order can
     * be absent from it. Below 5,000 matching tasks, which is every reader this
     * product has, the answer is exact. The alternative — pushing a
     * `MIN(labels.name)` aggregate and a per-board field map into this query —
     * is a different and much larger piece of work, and it would still leave
     * `field.<id>` needing the fold this query cannot see.
     *
     * ⚠️ **AND THE DISPLAY CAP IS ENFORCED HERE, NOT LEFT TO THE CONTAINER.**
     * {@see MineWire}'s container contract used to say a client "builds its
     * LAST window at `min(PAGE_SIZE, DISPLAY_CAP - collected)`" — a rule only
     * the client could apply, so the wire had no way to state the cap at all:
     * a reader who paged to it got `hasMore: true`, a NON-NULL cursor and
     * `truncated: false` from a page the container was quietly never going to
     * advance. The count of rows delivered so far rides in the cursor now
     * ({@see mintCursor()}), so this method clamps the last page ONTO the cap
     * and then withholds the cursor: `hasMore` true with no cursor, which is
     * exactly the `truncated` {@see MineWire::commonProps()} composes. The cap
     * therefore says the same thing on the wire whichever of the twelve orders
     * reached it.
     *
     * @param Builder $query The query as {@see tasks()} built it.
     * @param MyTaskWindow $window
     * @param array<int, int> $personalSpaceIds
     * @return Collection<int, Task>
     */
    private function bounded(Builder $query, MyTaskWindow $window, array $personalSpaceIds, int $adminId): Collection
    {
        $sort = $window->sort;
        $sortedInSql = self::sqlOrderable($sort);
        $terms = $sortedInSql ? $this->orderTerms($sort, $personalSpaceIds, $adminId) : [];
        $board = self::boardFingerprint($personalSpaceIds);

        foreach ($terms as $term) {
            if ($term['select']) {
                $query->selectRaw($term['sql'] . ' as ' . $term['alias'], $term['bindings']);
            }
        }

        // ⚠️ THE CURSOR IS READ AGAINST THE ORDER IT WAS MINTED UNDER. A
        // cursor from `?sort=due` handed to `?sort=title` would compare a date
        // against a title; {@see cursorValues()} answers null — start at the
        // top — rather than throwing, which is how {@see TaskSort::from()}
        // treats an unrecognised `?sort=` and for the same reason: these
        // arrive from URL bars and stale bookmarks.
        $resumeAt = $sortedInSql ? self::cursorValues($window->cursor, $sort, count($terms), $board) : null;

        // ⚠️ HOW MANY ROWS THIS PAGER HAS ALREADY HANDED OUT, carried by the
        // cursor because nothing else on the server knows: a keyset page has
        // no offset, and the count is what the display cap is measured
        // against. Zero on a first page, and zero for anything unreadable —
        // the same "start at the top" every other unreadable cursor gets.
        $delivered = $resumeAt === null ? 0 : $resumeAt['delivered'];

        if ($resumeAt !== null) {
            $this->applyCursor($query, $terms, $resumeAt['values']);
        }

        if ($sortedInSql) {
            foreach ($terms as $term) {
                $query->orderByRaw(
                    $term['order']
                    . ($term['desc'] ? ' desc' : ' asc')
                    . ($term['nullable'] ? ' nulls last' : '')
                );
            }
        } else {
            $query->orderByRaw('link_rank ASC NULLS LAST')->orderBy('tasks.id');
        }

        // ⚠️ THE PAGE, CLAMPED ONTO THE DISPLAY CAP. A window asks for
        // {@see MineWire::PAGE_SIZE} rows and gets them until the last page,
        // which is cut to whatever is left under {@see MineWire::DISPLAY_CAP}
        // so the sequence lands ON the cap rather than over it — the rule the
        // container contract used to state and no server could enforce. The
        // two PHP-sorted orders take the cap as their whole limit instead:
        // they are one candidate set, not a sequence of pages.
        $take = $sortedInSql
            ? max(0, min($window->size(), MineWire::DISPLAY_CAP - $delivered))
            : MineWire::DISPLAY_CAP;

        // ⚠️ ONE ROW MORE THAN THE PAGE, AND THAT IS WHAT ANSWERS "IS THERE
        // MORE" — the same over-fetch {@see \App\Services\SpaceFileLister}
        // makes, for the same reason: a `COUNT` over the whole matching set is the second full
        // scan this revision exists to stop paying. A set whose size is an
        // exact multiple of the page therefore ends on a full page that says
        // it is the last, rather than on a phantom empty one.
        $rows = $query->limit($take + 1)->get();
        $more = $rows->count() > $take;

        /** @var EloquentCollection<int, Task> $page */
        $page = $rows->take($take)->values();

        // ⚠️ THE RELATIONS FOR THE PAGE'S ROWS, NEVER FOR THE CANDIDATES —
        // see the `->with()` this replaces in {@see tasks()}.
        $page->load(self::renderRelations());

        $reached = $delivered + $page->count();

        // ⚠️ THE CAP WITHHOLDS THE CURSOR AND `hasMore` STILL TELLS THE TRUTH.
        // Those two together are what {@see MineWire::commonProps()} reads as
        // `truncated` — "more exists and no cursor can reach it" — so the
        // display cap finally has a wire representation instead of being a
        // rule only a client could apply. Before this, `truncated` could not
        // fire for any of the ten SQL-orderable keys at all: the cursor was
        // non-null exactly when `hasMore` was true, at every page forever.
        $atCap = $sortedInSql && $reached >= MineWire::DISPLAY_CAP;

        $window->answer(
            $sortedInSql && $more && !$atCap
                ? self::mintCursor($page->last(), $sort, $terms, $reached, $board)
                : null,
            $more,
            $sortedInSql
        );

        // ⚠️ THE SORT-KEY COLUMNS COME OFF AGAIN THE MOMENT THE CURSOR IS
        // MINTED. They exist to carry the database's own comparison values out
        // of the query and nowhere further: a `Task` that reached a view or a
        // payload carrying `mtq_k0` would be an internal serialised at a
        // reader, and — the reason this is not merely tidy — a row from the
        // bounded path would then not be the same row the unbounded path
        // returns, which is the whole claim this revision makes.
        foreach ($page as $row) {
            foreach ($terms as $term) {
                if ($term['select']) {
                    $row->offsetUnset((string) $term['alias']);
                }
            }
        }

        return $page;
    }

    /**
     * Every term of the ORDER BY, in the order {@see TaskSort::compare()} asks
     * them — and therefore also every term of the keyset cursor, which has to
     * carry a value for each of them or it cannot say "strictly after".
     *
     * ⚠️ **THE IMPLICIT `DUE` IS A TERM, NOT A NICETY.** `compare()` asks the
     * deadline ascending after the chosen keys whenever DUE was not one of
     * them — "Deadline is the last question when nobody asked it" — so an
     * `ORDER BY` without it agrees with PHP only until two rows tie on the
     * chosen key, at which point the two orders diverge and the bounded page
     * holds rows the unbounded first page does not. It is skipped for MANUAL
     * alone, because {@see TaskSort::sort()} returns the collection untouched
     * there and never reaches `compare()` at all.
     *
     * ⚠️ **AND THE PLACE TERMS ARE THE QUERY'S OWN, UNCHANGED.**
     * `link_rank ASC NULLS LAST` is one expression doing `comparePlace()`'s
     * first two: a NULL rank is "not on the reader's own board" and goes last,
     * and among the placed rows the empty-string rank of a row nothing has
     * ranked yet sorts first, exactly as {@see RankOrder::compare()} puts it.
     * It carries NO `COLLATE`, deliberately — see {@see keyTerm()} on why every
     * OTHER text term carries one, and why this one must not.
     *
     * @param TaskSort $sort
     * @param array<int, int> $personalSpaceIds
     * @return array<int, array{sql: string, bindings: array<int, mixed>, order: string, alias: string, select: bool, desc: bool, nullable: bool}>
     */
    private function orderTerms(TaskSort $sort, array $personalSpaceIds, int $adminId): array
    {
        $terms = [];
        $at = 0;

        foreach ($sort->sorts as $entry) {
            $terms[] = $this->keyTerm($entry['key'], $entry['direction'], 'mtq_k' . $at++);
        }

        if (!$sort->isManual() && !$sort->has(TaskSort::DUE)) {
            $terms[] = $this->keyTerm(TaskSort::DUE, TaskSort::ASC, 'mtq_k' . $at++);
        }

        $terms[] = [
            // ⚠️ THE SAME CORRELATED SUBSELECT {@see Task::scopeWithPlaceOn()}
            // PROJECTS AS `link_rank`, WRITTEN OUT AGAIN — because the cursor's
            // `WHERE` cannot name an output alias, only `ORDER BY` can. Kept
            // beside it rather than derived from it because the two must be the
            // same expression: a `WHERE` reading a different board's rank than
            // the `ORDER BY` would page through an order nothing produced.
            'sql' => self::placeSql($personalSpaceIds, $adminId),
            'bindings' => array_values($personalSpaceIds),
            'order' => 'link_rank',
            'alias' => 'link_rank',
            'select' => false,
            'desc' => false,
            'nullable' => true,
        ];

        $terms[] = [
            // ⚠️ THE ONLY TOTAL ORDER IN THE LIST. `link_rank` is null for
            // every row that is not on the reader's own board and equal for
            // every row nothing has ranked, so `id` is what makes two fetches
            // of one page agree — and what makes a keyset cursor possible at
            // all, since a cursor over a non-unique key cannot say where in a
            // run of equals it stopped.
            'sql' => 'tasks.id',
            'bindings' => [],
            'order' => 'tasks.id',
            'alias' => 'id',
            'select' => false,
            'desc' => false,
            'nullable' => false,
        ];

        return $terms;
    }

    /**
     * One chosen order, as SQL that answers what its comparator answers.
     *
     * ⚠️ **AND THE FOLD IS `TextFold`'s, ON BOTH SIDES, WHICH IS THE OTHER
     * HALF OF THE SAME AGREEMENT AND WAS BROKEN UNTIL IT WAS WRITTEN DOWN.**
     * The `COLLATE` below settles how two folded values are COMPARED; it says
     * nothing about how each was FOLDED, and the two sides folded differently:
     * `lower()` here, `mb_strtolower()` in {@see TaskSort}. They disagree on
     * `İ` (U+0130), on a word-final Σ and on 28 further codepoints, so
     * `Ionic draft` / `izmir review` / `İstanbul trip` ordered one way here and
     * another way there — and a bounded page is then a different SET, not a
     * differently ordered one. {@see \App\Services\Ordering\TextFold} is now
     * the single spelling of the fold: `TextFold::sql()` writes the `lower()`
     * calls below, `TextFold::fold()` is what every text comparator in
     * `TaskSort` folds with, and
     * {@see \Tests\Tasks\MyTasksScaleTest::test_the_php_fold_and_the_sql_fold_are_one_fold()}
     * sweeps every Unicode scalar value through both against the live cluster.
     *
     * ⚠️ **`COLLATE "C"` ON EVERY TEXT TERM, AND IT IS NOT DECORATION.** The
     * PHP comparators are `strcmp()` over a {@see TextFold::fold()}ed value — a
     * BYTE comparison — and this cluster's default collation is `en_US.utf8`,
     * which is not one. Measured on the test cluster: `en_US.utf8` sorts
     * `Scale own task 100/500` before `10/500` before `1/500`, because it
     * ignores `/` at the first level, while `C` and `strcmp()` both sort
     * `1/500`, `10/500`, `100/500`. Without the collation the bounded page is a
     * different SET of rows from the unbounded sorted one for any title
     * carrying punctuation or an accent, and the test that compares them is
     * what says so.
     *
     * ⚠️ **AND THE RANK MUST NOT CARRY ONE** — {@see orderTerms()}. A rank is
     * written in {@see \App\Services\Ordering\Rank::ALPHABET}, single-case
     * base 36, chosen precisely so that every collation agrees about it;
     * measured over 3,206 random ranks, `C`, `en_US.utf8` and PHP's `strcmp()`
     * produce one identical order. `Rank`'s own docblock forbids an explicit
     * `COLLATE` in a query because it would take the comparison away from the
     * column's own — and its index with it.
     *
     * ⚠️ **`CREATED`/`MODIFIED`/`COMPLETED` RUN BACKWARDS, WHICH IS THE
     * COMPARATOR'S OWN INVERSION.** {@see TaskSort::compareStamp()} is
     * `-strcmp()`: `asc` means NEWEST first, because "recently changed" is what
     * a modification order is for. So `asc` compiles to `DESC` here, and it is
     * the only place in this class where the word and the SQL disagree.
     *
     * ⚠️ **AND THEY ARE TRUNCATED TO THE SECOND, WHICH IS A NO-OP TODAY AND
     * SAID OUT LOUD RATHER THAN LEFT AS AN ASSUMPTION.**
     * {@see TaskSort::stampKey()} formats `'Y-m-d H:i:s'`, so two rows written
     * in the same second are EQUAL to PHP and fall to the tie-break, while a
     * full-precision `timestamptz` would separate them. These three columns
     * are `timestamptz(0)` — Laravel's `timestampTz()` defaults to precision 0
     * and `information_schema` confirms it — so no row can hold a sub-second
     * part and `date_trunc('second', ...)` changes nothing that is stored
     * today. It is kept for the reason {@see \App\Services\Ordering\RankOrder}
     * keeps `position`: it is what the two halves of the comparison actually
     * agree on, and raising the column's precision one day must not silently
     * make the bounded page a different set from the unbounded one. Nothing
     * indexes those columns, so the wrapper costs no plan. A mutation run
     * confirms it: removing it leaves every assertion green, which is the
     * honest status of this line and not a claim that it is load-bearing.
     *
     * @param string $key One of {@see TaskSort::KEYS}, LABEL and `field.<id>`
     *        excluded by {@see sqlOrderable()}.
     * @param string $direction TaskSort::ASC or ::DESC.
     * @param string $alias The output name the cursor reads this term back off.
     * @return array{sql: string, bindings: array<int, mixed>, order: string, alias: string, select: bool, desc: bool, nullable: bool}
     */
    private function keyTerm(string $key, string $direction, string $alias): array
    {
        $trim = self::TRIM_CHARS;
        $fold = static fn (string $expression): string => TextFold::sql($expression);
        $person = static fn (string $column): string => '(select ' . $fold(
            "nullif(coalesce(nullif(btrim(u.full_name, {$trim}), ''), btrim(u.username, {$trim})), '')"
        ) . " from users u where u.id = tasks.{$column}) collate \"C\"";

        // [expression, bindings, may be null, runs the other way round]
        [$sql, $bindings, $nullable, $inverted] = match ($key) {
            TaskSort::TITLE => [
                $fold("btrim(coalesce(tasks.title, ''), {$trim})") . ' collate "C"',
                [],
                // `title` is NOT NULL and required on every write, and
                // TaskSort::compareTitle() is the one comparator with no null
                // branch: an empty name sorts FIRST, which is the truthful
                // place for a task with no name.
                false,
                false,
            ],
            TaskSort::DUE => ['tasks.due_date', [], true, false],
            TaskSort::PRIORITY => [
                // ⚠️ A MISSING PRIORITY IS NOT "MEDIUM" AND NOT "AFTER LOW BUT
                // BEFORE NOTHING" — TaskSort::PRIORITY_RANK puts it after
                // `low`, in BOTH directions, which is `NULL` plus
                // `NULLS LAST`. An unknown string ranks there too, exactly as
                // `PRIORITY_RANK[$priority] ?? count(...)` does.
                'case tasks.priority when ? then 0 when ? then 1 when ? then 2 when ? then 3 else null end',
                [Task::PRIORITY_URGENT, Task::PRIORITY_HIGH, Task::PRIORITY_MEDIUM, Task::PRIORITY_LOW],
                true,
                false,
            ],
            TaskSort::ASSIGNEE => [$person('assigned_to'), [], true, false],
            TaskSort::CREATOR => [$person('created_by'), [], true, false],
            TaskSort::CREATED => ["date_trunc('second', tasks.created_at)", [], true, true],
            TaskSort::MODIFIED => ["date_trunc('second', tasks.updated_at)", [], true, true],
            TaskSort::COMPLETED => ["date_trunc('second', tasks.completed_at)", [], true, true],
            // ⚠️ `deleted_at IS NULL`, BECAUSE THE RELATION SAYS SO. `Space`
            // soft-deletes, so the eager-loaded `space` TaskSort::spaceKey()
            // reads is null for a trashed board — and an ORDER BY that still
            // found its name would file those rows somewhere the comparator
            // does not.
            TaskSort::SPACE => [
                '(select ' . $fold("nullif(btrim(s.name, {$trim}), '')") . ' from spaces s '
                . 'where s.id = tasks.space_id and s.deleted_at is null) collate "C"',
                [],
                true,
                false,
            ],
            // ⚠️ THE WORKSPACE'S OWN NAME, WHICH IS WHERE THE CONTROLLER GETS
            // `workspace_name` FROM TOO ({@see \App\Support\Tenancy\Workspaces::names()}).
            // That attribute is set to '' — "no answer", last — for a reader in
            // ONE workspace, which is also exactly when MyTasksController does
            // not offer this order at all; a caller that asks for it while
            // leaving `workspace_name` blank would get a real order here and a
            // flat one from TaskSort, so do not.
            TaskSort::WORKSPACE => [
                '(select ' . $fold("nullif(btrim(w.name, {$trim}), '')") . ' from tenants w '
                . 'where w.id = tasks.tenant_id) collate "C"',
                [],
                true,
                false,
            ],
            // Unreachable while {@see sqlOrderable()} and this `match` name the
            // same ten keys, which is what makes that method an allow-list. It
            // throws rather than ordering by something plausible, because the
            // failure it guards is a key added to one list and not the other —
            // and a page silently in the wrong order is the harder bug of the
            // two by a long way.
            default => throw new \LogicException(
                "MyTaskQuery::sqlOrderable() admitted the key '{$key}' and MyTaskQuery::keyTerm() has no "
                . 'expression for it. The two lists have to name the same orders.'
            ),
        };

        $desc = $direction === TaskSort::DESC;

        return [
            'sql' => $sql,
            'bindings' => $bindings,
            'order' => $alias,
            'alias' => $alias,
            'select' => true,
            'desc' => $inverted ? !$desc : $desc,
            'nullable' => $nullable,
        ];
    }

    /**
     * The reader's rank on their own board, as a scalar subselect.
     *
     * @param array<int, int> $personalSpaceIds
     * @return string
     */
    private static function placeSql(array $personalSpaceIds, int $adminId = 0): string
    {
        if ($personalSpaceIds === []) {
            $spaceSql = '(select null::varchar where 0 = 1)';
        } else {
            $places = implode(', ', array_fill(0, count($personalSpaceIds), '?'));

            // ⚠️ `"rank"` QUOTED. Postgres reads `sl.rank` on a table without that
            // column as the built-in `rank()` ordered-set aggregate and refuses the
            // query outright (42809) rather than saying the column is missing —
            // the trap {@see Task::scopeInSpace()} records. Quoting makes it a
            // column reference and nothing else.
            $spaceSql = "(select sl.\"rank\" from space_links sl "
                . "where sl.task_id = tasks.id and sl.space_id in ({$places}) limit 1)";
        }

        if ($adminId > 0) {
            return "coalesce((select ml.\"rank\" from mine_links ml where ml.task_id = tasks.id and ml.user_id = {$adminId} limit 1), {$spaceSql})";
        }

        return $spaceSql;
    }

    /**
     * Narrow a bounded query to the rows strictly after the cursor's own.
     *
     * ⚠️ **A LEXICOGRAPHIC OR-CHAIN, NOT A ROW COMPARISON.** `(a, b) > (x, y)`
     * would be the short way to write this and it is wrong here twice over:
     * the terms do not all run the same way — a sequence may ask title
     * ascending and modified descending — and every term but the id and the
     * title is nullable under `NULLS LAST`, which no row constructor
     * understands. So each term contributes "after it" OR "equal to it AND the
     * rest", and the rest bottoms out on `tasks.id`.
     *
     * ⚠️ **AND `NULLS LAST` IS WHY A NULL CURSOR VALUE ENDS THE BRANCH.**
     * Under it a NULL is the LAST value, so no row sorts after one: the "after"
     * half of that term is simply absent, and only rows tying on the same NULL
     * can carry the chain further.
     *
     * @param Builder $query
     * @param array<int, array<string, mixed>> $terms {@see orderTerms()}.
     * @param array<int, mixed> $values One per term, from the cursor.
     * @return void
     */
    private function applyCursor(Builder $query, array $terms, array $values): void
    {
        [$sql, $bindings] = $this->cursorPredicate($terms, $values, 0);

        // Reachable only if every term of the cursor is null, which the id term
        // cannot be — kept because "no rows are after this one" is a real
        // answer and an unguarded null here would be a page with no WHERE.
        $query->whereRaw($sql ?? '0 = 1', $bindings);
    }

    /**
     * "Strictly after the cursor" from term `$at` down.
     *
     * @param array<int, array<string, mixed>> $terms
     * @param array<int, mixed> $values
     * @param int $at
     * @return array{0: string|null, 1: array<int, mixed>}
     */
    private function cursorPredicate(array $terms, array $values, int $at): array
    {
        /** @var array{sql: string, bindings: array<int, mixed>, desc: bool, nullable: bool} $term */
        $term = $terms[$at];
        $value = $values[$at];
        $nullHere = $term['nullable'] && $value === null;

        [$restSql, $restBindings] = $at === count($terms) - 1
            ? [null, []]
            : $this->cursorPredicate($terms, $values, $at + 1);

        $tail = null;
        $tailBindings = [];

        if ($restSql !== null) {
            $tail = $nullHere
                ? '(' . $term['sql'] . ' is null and ' . $restSql . ')'
                : '(' . $term['sql'] . ' = ? and ' . $restSql . ')';
            $tailBindings = $nullHere
                ? [...$term['bindings'], ...$restBindings]
                : [...$term['bindings'], $value, ...$restBindings];
        }

        if ($nullHere) {
            return [$tail, $tailBindings];
        }

        $after = '(' . $term['sql'] . ($term['desc'] ? ' < ?' : ' > ?');
        $afterBindings = [...$term['bindings'], $value];

        if ($term['nullable']) {
            $after .= ' or ' . $term['sql'] . ' is null';
            $afterBindings = [...$afterBindings, ...$term['bindings']];
        }

        $after .= ')';

        return $tail === null
            ? [$after, $afterBindings]
            : ['(' . $after . ' or ' . $tail . ')', [...$afterBindings, ...$tailBindings]];
    }

    /**
     * The cursor that resumes after one row.
     *
     * ⚠️ **THE VALUES ARE THE DATABASE'S OWN, NOT RECOMPUTED IN PHP.** Every
     * term is projected as an output column ({@see orderTerms()}), so what the
     * cursor carries is literally what the `ORDER BY` compared — a
     * `lower()`/`btrim()`/`date_trunc()` answer, not PHP's attempt at the same
     * one. {@see \App\Services\Ordering\TextFold} now makes PHP's fold and this
     * one the same function, so the fold is no longer where recomputing would
     * go wrong — `btrim()`'s character set and `date_trunc()`'s precision still
     * are, and a pager one edge case apart from its own `ORDER BY` is a page
     * that skips a row.
     *
     * ⚠️ **AND THEY ARE VALUES, NOT AN OFFSET, WHICH IS THE WHOLE POINT.** An
     * offset pager re-slices a set that has moved under it: one insertion above
     * the cut and every later page repeats a row. This says "the row after THIS
     * position in THIS order" — a row inserted, deleted or re-sorted elsewhere
     * moves nothing. A row that itself crosses the exact boundary between two
     * fetches is the one case no cursor scheme promises, this one or
     * {@see \App\Services\TaskActivityFeed}'s.
     *
     * ⚠️ **THE ORDER IT WAS MINTED UNDER TRAVELS WITH IT** — a cursor from
     * `?sort=due` is meaningless under `?sort=title`, and comparing a date
     * against a title would not error, it would just page through nonsense.
     *
     * ⚠️ **AND SO DOES THE BOARD SET IT WAS MINTED AGAINST, WHICH THE ORDER
     * ALONE DOES NOT PIN.** Two of the terms are not functions of the row at
     * all: `link_rank` and the tie-break under it read
     * {@see placeSql()}, a subselect over `$personalSpaceIds` — one personal
     * board per workspace the reader belongs to. Join or leave a workspace
     * between two fetches and the same `?sort=` produces a DIFFERENT
     * expression, so a rank minted under the old one resumes somewhere the new
     * one never puts a row: rows skipped, or repeated, on the tie-break tail.
     * The set travels as a fingerprint ({@see boardFingerprint()}) and a
     * cursor that does not match it is no cursor — start at the top, exactly
     * as an unreadable one is treated. The SCOPE and the FILTERS deliberately
     * do NOT travel: those narrow WHICH rows match, and resuming "after this
     * position in this order" inside a narrower set is the right answer; only
     * a change that re-values the ORDER's own terms invalidates a keyset
     * position.
     *
     * ⚠️ **AND THE ROWS DELIVERED SO FAR TRAVEL WITH IT TOO** — see
     * {@see bounded()} for why {@see MineWire::DISPLAY_CAP} could otherwise
     * never be stated on the wire. It is a count, not a proof: a reader who
     * rewrites it pages further through their OWN work, which is the same
     * thing every other value in here can do and the reason none of them is
     * trusted for anything but position.
     *
     * @param Task|null $row The last row of the page just returned.
     * @param TaskSort $sort
     * @param array<int, array<string, mixed>> $terms
     * @param int $delivered Rows handed out through the end of this page.
     * @param string $board {@see boardFingerprint()}.
     * @return string|null
     */
    private static function mintCursor(
        ?Task $row,
        TaskSort $sort,
        array $terms,
        int $delivered,
        string $board
    ): ?string {
        if ($row === null) {
            return null;
        }

        $values = [];

        foreach ($terms as $term) {
            $value = $row->getAttribute((string) $term['alias']);
            $values[] = $value === null ? null : (string) $value;
        }

        $json = json_encode([
            'o' => $sort->toParam(),
            'b' => $board,
            'n' => $delivered,
            'v' => $values,
        ]);

        return $json === false ? null : rtrim(strtr(base64_encode($json), '+/', '-_'), '=');
    }

    /**
     * The board set an `ORDER BY` was written against, short enough to ride in
     * a cursor.
     *
     * Sorted before it is hashed, because the ids are a SET: the same two
     * workspaces resolved in either order are the same set of personal boards
     * and must not invalidate a cursor. It names nothing else — see
     * {@see mintCursor()} on why the scope and the filters stay out.
     *
     * @param array<int, int> $personalSpaceIds
     * @return string
     */
    private static function boardFingerprint(array $personalSpaceIds): string
    {
        $ids = array_values(array_unique(array_map('intval', $personalSpaceIds)));
        sort($ids);

        return substr(sha1(implode(',', $ids)), 0, 12);
    }

    /**
     * A cursor read back, or null for "start at the top".
     *
     * ⚠️ NEVER THROWS, AND NEVER TRUSTS. A cursor arrives in a URL, so it is
     * the same class of input as `?sort=` and gets the same treatment
     * {@see TaskSort::from()} gives: anything unreadable, stale, of the wrong
     * length, minted under another order or minted against another board set
     * is no cursor at all. Nor is `?cursor[]=x`: {@see MyTaskWindow}'s own
     * constructor drops anything that is not a string before this method ever
     * sees it, which is where that shape used to be a `TypeError`. The values are
     * bound parameters and the EXPRESSIONS they are compared against come from
     * {@see orderTerms()} — never from the cursor — so a hostile one can move
     * the reader's own page and nothing else.
     *
     * @param string|null $cursor
     * @param TaskSort $sort
     * @param int $terms How many values this order needs.
     * @param string $board The board set this fetch's ORDER BY is written
     *        against — {@see boardFingerprint()}. A cursor minted against a
     *        different one is refused, because its `link_rank` values were
     *        produced by an expression this fetch no longer runs.
     * @return array{values: array<int, string|null>, delivered: int}|null
     */
    private static function cursorValues(?string $cursor, TaskSort $sort, int $terms, string $board): ?array
    {
        if ($cursor === null || $cursor === '') {
            return null;
        }

        $raw = base64_decode(strtr($cursor, '-_', '+/'), true);

        if ($raw === false) {
            return null;
        }

        $read = json_decode($raw, true);

        if (!is_array($read)
            || ($read['o'] ?? null) !== $sort->toParam()
            || ($read['b'] ?? null) !== $board
            || !is_int($read['n'] ?? null)
            || $read['n'] < 0
            || !is_array($read['v'] ?? null)
            || count($read['v']) !== $terms
            || array_keys($read['v']) !== range(0, $terms - 1)
        ) {
            return null;
        }

        $values = [];

        foreach ($read['v'] as $value) {
            if ($value !== null && !is_scalar($value)) {
                return null;
            }

            $values[] = $value === null ? null : (string) $value;
        }

        return ['values' => $values, 'delivered' => (int) $read['n']];
    }
}
