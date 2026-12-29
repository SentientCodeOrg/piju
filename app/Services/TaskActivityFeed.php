<?php

namespace App\Services;

use App\Models\Task;
use App\Models\Activity;
use App\Models\Space;
use App\Contracts\HostClock;
use App\Support\Formatter;
use App\Support\Tenancy\Lens;
use App\Support\Tenancy\TenantRole;
use App\Support\Tenancy\Workspaces;
use DateTimeInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * What happened, across every task a person may read.
 *
 * See dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md.
 *
 * ⚠️ THIS IS A RECORD, NOT AN INBOX. The header bell, the digest and the
 * batches are this product's triage surface and they are addressed per recipient
 * — better than the thing Asana calls an Inbox. What nothing answered was the
 * retrospective question: what moved on this board while I was away, what did
 * we get through last week, who changed this and when. So there is no archive
 * button here and no per-reader state beyond a mark of where they had got to:
 * the value of the page is that it is the same record for everybody, which is
 * the property that makes it answerable to an auditor.
 *
 * ⚠️ `Task::visibleTo()` IS THE ACCESS CHECK AND THE ONLY ONE. Not the space
 * filter the reader picked, not the module gate on the route. A task can live
 * on several boards at once (`task_space_links`), so its readers are the UNION
 * of those audiences and any predicate reasoning from the home board alone gets
 * it wrong in both directions.
 *
 * ⚠️ A SOFT-DELETED TASK'S EVENTS LEAVE THE FEED, because `Task::visibleTo()`
 * does not return binned tasks. That is the product being consistent with
 * itself: a task in the bin is on no board, and the bin is the screen that
 * answers for it. Restoring it brings its history back with it.
 *
 * @package App\Services
 */
final class TaskActivityFeed
{
    /**
     * Bundles per page.
     */
    public const PAGE = 40;

    /**
     * The most the rail's count will say out loud.
     *
     * ⚠️ A CAP RATHER THAN A TRUE TOTAL, and the cap is what bounds the work.
     * Counting every unseen bundle means bundling every unseen row, and a badge
     * on every page in the product cannot be allowed to cost a week of a busy
     * board's history. Past this the answer is "more than nine", which is the
     * same decision the reader makes anyway: they open the page.
     */
    public const UNSEEN_CAP = 9;

    /**
     * How far apart two acts by the same person on the same task can be and
     * still read as one thing that happened.
     *
     * ⚠️ AN HOUR, NOT A SESSION. There is no session to key on — the events are
     * written by services, not by a browser — and an hour is the window in
     * which "Marta reworked this task" is still one sentence rather than six.
     */
    public const BUNDLE_WINDOW = 3600;

    /**
     * Rows fetched per bundle asked for.
     *
     * ⚠️ THE OVER-FETCH IS WHAT MAKES BUNDLING POSSIBLE AT ALL, and it is the
     * shape `OverviewDigest::events()` already uses for its own dedupe: you
     * cannot know how many bundles a page of rows collapses into until you have
     * the rows. One drag renumbers a whole column and a bulk complete writes a
     * row per task, so the ratio has to be generous.
     */
    private const OVERFETCH = 6;

    /**
     * @param TaskAccessService $access
     * @param TaskEventSentence $sentence
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskEventSentence $sentence = new TaskEventSentence()
    ) {
    }

    /**
     * One page of the feed, newest first.
     *
     * @param int $adminId Who is reading.
     * @param array{space?: int|null, actor?: int|null, types?: array<int, string>, from?: string|null, to?: string|null} $filters
     * @param string|null $cursor From a previous call's `cursor`.
     * @param int $limit Bundles wanted.
     * @return array{bundles: array<int, array<string, mixed>>, cursor: string|null}
     */
    public function for(int $adminId, array $filters = [], ?string $cursor = null, int $limit = self::PAGE): array
    {
        $limit = max(1, min($limit, self::PAGE));
        $empty = ['bundles' => [], 'cursor' => null];

        $spaceId = isset($filters['space']) ? (int) $filters['space'] : 0;

        // ⚠️ A BOARD THIS READER MAY NOT READ ANSWERS NOTHING, rather than
        // answering with the subset they happen to reach another way. A task
        // whose home is a private board can be linked onto a shared one, so
        // `Task::visibleTo()` would let its rows through under a filter naming
        // the private board — which tells the reader that board exists and what
        // is filed on it. The filter is refused instead.
        if ($spaceId > 0 && !in_array($spaceId, $this->access->visibleSpaceIds($adminId), true)) {
            return $empty;
        }

        $take = ($limit * self::OVERFETCH) + 1;
        $rows = $this->rows($adminId, $spaceId, $filters, $cursor, $take);

        if ($rows->isEmpty()) {
            return $empty;
        }

        $bundles = $this->bundle($rows);
        $more = count($bundles) > $limit;
        $bundles = array_slice($bundles, 0, $limit);

        if ($bundles === []) {
            return $empty;
        }

        $last = end($bundles);
        $used = 0;

        foreach ($bundles as $bundle) {
            $used += count($bundle['events']);
        }

        // ⚠️ THE CURSOR IS THE LAST ROW WE ACTUALLY USED, not the last row
        // fetched. A bundle never spans a page boundary: the rows of a
        // half-consumed bundle open a fresh bundle on the next page rather than
        // being skipped, which is the honest trade for a pager over a table
        // that is still being appended to.
        //
        // ⚠️ AND A FULL FETCH IS ITSELF A REASON TO HAND ONE BACK. One person
        // reworking one task all afternoon collapses into a single bundle, so
        // every row fetched can be used and there can still be more behind them
        // — a page that stopped there would end the feed in the middle of a
        // busy day.
        $next = ($more || $rows->count() > $used || $rows->count() >= $take)
            ? $this->cursorFor($last['events'])
            : null;

        return [
            'bundles' => $this->render($bundles, $adminId),
            'cursor' => $next,
        ];
    }

    /**
     * How much this reader has not seen, as the page would draw it.
     *
     * ⚠️ BUNDLES, NOT ROWS, BECAUSE THE PAGE DRAWS BUNDLES. One drag renumbers
     * a column and one bulk complete writes a row per task — a badge counting
     * rows would say 47 over a page showing three entries, and a reader who
     * meets that twice stops reading the number at all.
     *
     * ⚠️ AND NOT THIS READER'S OWN ACTS, which is the one place this deliberately
     * disagrees with the divider below it. The page is a record and shows
     * everybody's work including yours; a badge is news, and on the individual
     * plan — one person, one workspace — counting your own edits would light
     * the rail every time you ticked something off and never mean anything
     * again.
     *
     * ⚠️ THE CALLER PASSES THE FLOOR, AND IT IS NOT NEGOTIABLE HERE. The page
     * looks back a bounded window, so a mark older than that window would have
     * this promising rows clicking through does not show. See
     * `ActivityController::unseen()`.
     *
     * @param int $adminId Who is reading.
     * @param DateTimeInterface $since The reader's mark, already clamped.
     * @param int $cap
     * @return int Bundles, at most $cap — which the caller draws as "9+".
     */
    public function unseen(int $adminId, DateTimeInterface $since, int $cap = self::UNSEEN_CAP): int
    {
        $cap = max(1, $cap);
        $take = ($cap * self::OVERFETCH) + 1;

        // ⚠️ UTC, SAID OUT LOUD. The binding goes to Postgres as a naked
        // 'Y-m-d H:i:s' string and the `pgsql` connection sets no timezone, so
        // it is read in Etc/UTC — which is right only because the mark is
        // normalised here rather than formatted in whatever offset it was
        // parsed with. See AGENTS.md, `app.timezone` is the STORAGE zone.
        $at = Carbon::instance($since)->utc()->format('Y-m-d H:i:s');

        // ⚠️ NO `NULLS LAST` CLAUSE, unlike `rows()`: `created_at > ?` is never
        // true of NULL, so an unstamped row cannot reach this ordering at all.
        $rows = $this->readable($adminId, 0)
            ->where('created_at', '>', $at)
            ->where(function ($others) use ($adminId): void {
                $others->whereNull('user_id')->orWhere('user_id', '!=', $adminId);
            })
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit($take)
            ->get();

        if ($rows->isEmpty()) {
            return 0;
        }

        // ⚠️ A FULL FETCH ANSWERS THE CAP WHATEVER IT BUNDLED INTO. Fifty-five
        // unseen rows is unambiguously "lots" even in the pathological case
        // where one person made all of them on one task, and the alternative —
        // reporting the bundles of a truncated fetch — is a number that goes
        // DOWN as more happens.
        if ($rows->count() >= $take) {
            return $cap;
        }

        return min(count($this->bundle($rows)), $cap);
    }

    /**
     * Every stamped row this reader may read from `$since` on — the sync feed's
     * walk (D2 of dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md).
     *
     * ⚠️ `readable()` AND NOTHING SECOND. The feed narrows it to one tenant and
     * pages it; the access rule is this class's, never re-derived there. An
     * unstamped row is left out: the walk marks by `created_at`, and a null
     * could never be marked past.
     *
     * @param int $adminId
     * @param DateTimeInterface $since
     * @return Builder
     */
    public function readableSince(int $adminId, DateTimeInterface $since, int $spaceId = 0): Builder
    {
        $query = $this->readable($adminId, $spaceId);
        // As in for(): linked tasks must not reveal a private home board.
        if ($spaceId > 0 && !in_array($spaceId, $this->access->visibleSpaceIds($adminId), true)) {
            $query->whereRaw('1 = 0');
        }

        return $query
            ->whereNotNull('created_at')
            ->where('created_at', '>=', Carbon::instance($since)->utc()->format('Y-m-d H:i:s'));
    }

    /**
     * What the synced rows of one workspace were chosen and worded under: the
     * locale, the workspaces this reader runs, and the boards they see there.
     * A change to any of them answers `activity_reset` (D3) — a newly visible
     * board's older rows are otherwise never walked.
     *
     * @param int $adminId
     * @param array<int, int> $spaceIds This tenant's visible boards.
     * @param string $locale
     * @return string
     */
    public function syncScope(int $adminId, array $spaceIds, string $locale): string
    {
        $runs = $this->runs($adminId);
        sort($runs);
        sort($spaceIds);

        return sha1($locale . '|' . implode(',', $runs) . '|' . implode(',', $spaceIds));
    }

    /**
     * Every person the reader's window names, as `{id: name}` — the sync
     * feed's `activity_people`, sent whole: actors, and the people the
     * assignment, follower and grant sentences tokenize. Departed and
     * deactivated people resolve ({@see TaskEventSentence::names()}); an erased
     * one has no `users` row and simply drops out.
     *
     * @param int $adminId
     * @param DateTimeInterface $since
     * @return array<int, string>
     */
    public function peopleSince(int $adminId, DateTimeInterface $since): array
    {
        $rows = $this->readableSince($adminId, $since)
            ->selectRaw("user_id as a, case when event_type = ? then payload->>'to' "
                . "when event_type in (?, ?) then payload->>'user_id' end as b", [
                    Activity::TYPE_ASSIGNED, Activity::TYPE_FOLLOWER, Activity::TYPE_SPACE_MEMBER,
                ])
            ->distinct()
            ->toBase()
            ->get();

        $ids = [];

        foreach ($rows as $row) {
            foreach ([$row->a, $row->b] as $id) {
                if (is_numeric($id) && (int) $id > 0) {
                    $ids[(int) $id] = true;
                }
            }
        }

        return array_map(
            static fn (array $person): string => $person['name'],
            app(\App\Contracts\HostDirectory::class)->users(array_keys($ids))
        );
    }

    /**
     * Rows as the sync feed sends them: `{id, task_id, space_id, actor_id,
     * type, at, text}`, the sentence in the current locale with its people as
     * `{p:ID}` tokens (D3).
     *
     * ⚠️ `$withTenant` IS AN OPT-IN, NEVER THE DEFAULT — the sync feed
     * (`TaskSyncFeed.php`) calls this with no second argument, so its wire
     * bytes are untouched; only `ActivityController::online()` passes `true`,
     * because an online row (90/365 days) carries no local task to join back
     * to its workspace the way a synced row does — the desktop needs
     * `tenant_id` on the row itself to key its own store lookups.
     *
     * @param Collection<int, Activity> $rows
     * @param bool $withTenant Adds `tenant_id` to each row — S2's own online read only.
     * @return array<int, array<string, mixed>>
     */
    public function wireRows(Collection $rows, bool $withTenant = false): array
    {
        // access-checked: the rows came through `readable()`; this only names
        // the sections the move sentences point at.
        $sections = $this->sentence->sections(
            Task::query()->whereIn('id', $rows->pluck('task_id')->filter()->unique()->all())->pluck('space_id')->all()
        );

        return $rows->map(fn (Activity $row): array => [
            'id' => (int) $row->id,
            ...($withTenant ? ['tenant_id' => (int) $row->tenant_id] : []),
            'task_id' => $row->task_id === null ? null : (int) $row->task_id,
            'space_id' => $row->space_id === null ? null : (int) $row->space_id,
            'actor_id' => $row->user_id === null ? null : (int) $row->user_id,
            'type' => (string) $row->event_type,
            'at' => $row->created_at?->toIso8601String(),
            'text' => $this->sentence->text($row, [], $sections, true),
        ])->values()->all();
    }

    /**
     * The events themselves, access-scoped, filtered and paged.
     *
     * @param int $adminId
     * @param int $spaceId 0 for every board this reader can see.
     * @param array<string, mixed> $filters
     * @param string|null $cursor
     * @param int $take
     * @return Collection<int, Activity>
     */
    private function rows(int $adminId, int $spaceId, array $filters, ?string $cursor, int $take): Collection
    {
        // access-checked: by `readable()`, which is the whole of the check.
        $query = $this->readable($adminId, $spaceId)->with('actor');

        if (isset($filters['actor']) && (int) $filters['actor'] > 0) {
            $query->where('user_id', (int) $filters['actor']);
        }

        $types = $this->knownTypes($filters['types'] ?? []);

        if ($types !== []) {
            $query->whereIn('event_type', $types);
        }

        // Day bounds rather than dates: `created_at` is a datetime, and
        // `whereDate()` on it wraps the column in a function, which no index
        // can be read through.
        //
        // ⚠️ `$adminId`'S OWN ZONE, NOT A BARE STRING — {@see self::dayBoundary()}'s
        // own note. `$filters['from']`/`['to']` are this reader's CALENDAR
        // day ({@see \App\Http\Controllers\ActivityController::filters()});
        // `created_at` is `timestamptz`, so the boundary must be converted
        // through their zone to the right UTC instant, not pasted onto a
        // bare `' 00:00:00'`/`' 23:59:59'` and left for Postgres to read back
        // in Etc/UTC.
        if (($from = $this->day($filters['from'] ?? null)) !== null) {
            $query->where('created_at', '>=', $this->dayBoundary($from, '00:00:00', $adminId));
        }

        if (($to = $this->day($filters['to'] ?? null)) !== null) {
            $query->where('created_at', '<=', $this->dayBoundary($to, '23:59:59', $adminId));
        }

        $this->applyCursor($query, $cursor);

        // ⚠️ NULLS LAST, SAID OUT LOUD, BECAUSE POSTGRES PUTS THEM FIRST.
        // `created_at` is nullable and has been there longer than the recorder
        // has been its only writer, so an unstamped row is a real row — and
        // descending, PostgreSQL sorts NULL FIRST where MySQL sorts it last.
        // Left to the default it climbed to the TOP of everybody's activity
        // feed, above this morning's work, and the cursor built from the page's
        // last event then paged around it wrongly. This is the trap AGENTS.md
        // names under Schema, on a column that cannot simply be made NOT NULL.
        return $query
            ->orderByRaw('created_at DESC NULLS LAST')
            ->orderByDesc('id')
            ->limit($take)
            ->get();
    }

    /**
     * Every event this reader may see, and nothing else.
     *
     * access-checked: a row survives on ONE of two grounds, and the two are
     * different in kind.
     *
     *  - A TASK ROW is readable when its task is, which `Task::visibleTo()`
     *    settles — a task can live on several boards, so its readers are the
     *    union of those audiences and no column here can stand in for that.
     *  - A BOARD ROW has no task to scope through, so `space_id` IS the check:
     *    who was given the keys to a board is readable by the people who hold
     *    them. See 2026_08_31_140000_allow_board_rows_in_task_events.
     *
     * ⚠️ THE TWO MUST NOT BE COLLAPSED INTO ONE PREDICATE ON `space_id`. That
     * column is display-only on a task row — the board as it was — and reading
     * it as access there would both hide linked tasks and show rows from boards
     * the reader has left.
     *
     * ⚠️ ONE METHOD BECAUSE THERE ARE TWO READERS NOW. The page's own pager is
     * one; the rail's count of what is new is the other, and a count reading a
     * predicate of its own is how a badge comes to promise rows the page will
     * not draw.
     *
     * @param int $adminId
     * @param int $spaceId 0 for every board this reader can see.
     * @return Builder
     */
    private function readable(int $adminId, int $spaceId): Builder
    {
        $boards = $spaceId > 0 ? [$spaceId] : $this->access->visibleSpaceIds($adminId);
        $workspaces = $spaceId > 0 ? [] : $this->runs($adminId);

        // access-checked: the three grounds above, spelled out in the closure.
        return Activity::query()
            ->where(function ($scoped) use ($adminId, $spaceId, $boards, $workspaces): void {
                $scoped->whereIn('task_id', $this->taskIds($adminId, $spaceId))
                    ->orWhere(function ($board) use ($boards): void {
                        $board->whereNull('task_id')->whereIn('space_id', $boards);
                    })
                    // ⚠️ `whereNull('space_id')` ON BOTH SIDES OF THE PAIR, so
                    // the two task-less grounds cannot overlap: a board row
                    // names a board and never reaches this, a workspace row
                    // names none and never reaches the one above it.
                    ->orWhere(function ($workspace) use ($workspaces): void {
                        $workspace->whereNull('task_id')
                            ->whereNull('space_id')
                            ->whereIn('tenant_id', $workspaces);
                    });
            });
    }

    /**
     * The workspaces this reader RUNS, as the page is currently narrowed.
     *
     * ⚠️ ADMINS ONLY, WHICH IS THE WHOLE OF THE THIRD GROUND. A workspace row
     * — who joined, and by which door — is the roster's history, and the
     * roster belongs to whoever runs the place. A member of the same workspace
     * sees none of these rows, exactly as they see none of a private board's.
     *
     * ⚠️ AND THE LENS NARROWS IT, for the reason
     * {@see TaskAccessService::visibleSpaceIds()} gives about boards: a page
     * narrowed to one workspace must not keep drawing another's joins in
     * between. Narrowed AFTER the role check, never instead of it.
     *
     * ⚠️ EMPTY IS SAFE. `whereIn('tenant_id', [])` compiles to a false
     * predicate, so a reader who runs nothing fails closed without a branch.
     *
     * ⚠️ IT ANSWERS ABOUT THE ID IT IS GIVEN, which is why this is not
     * {@see TenantRole::adminTenantIds()}. That one narrows
     * `TenantContext::current()['ids']` — the SIGNED-IN reader's memberships —
     * by the role of whoever is asked about, so the two halves of its answer
     * come from two different people the moment this feed is built for
     * anybody but the session's own reader (a digest, a job, a future "view
     * as"). Every other access helper this class leans on — `Task::visibleTo()`,
     * `visibleSpaceIds()` — answers about its argument, and so does this.
     *
     * ⚠️ ON `pgsql_reporting`, LIKE {@see TenantContext::membershipsFor()},
     * WHICH IS THE SAME READ ONE COLUMN OVER. Through the request role the
     * `tenant_users` policy narrows to the reader's own workspaces, which is
     * the very substitution above. It widens nothing: the SELECT policy on
     * `activity` is still `tenant_id = ANY (app.tenant_ids)`, so a workspace
     * this reader is not in cannot be read whatever this list says.
     *
     * @param int $adminId
     * @return array<int, int>
     */
    private function runs(int $adminId): array
    {
        $ids = DB::connection('pgsql_reporting')
            ->table('tenant_users')
            ->where('user_id', $adminId)
            ->where('role', TenantRole::ADMIN)
            // Suspended is not "runs it": `membershipsFor()` drops those, and
            // a suspended admin is refused every row in the workspace anyway.
            ->whereNull('suspended_at')
            ->pluck('tenant_id')
            ->map('intval')
            ->all();

        $lens = Lens::current();

        return $lens === null ? $ids : array_values(array_intersect($ids, [$lens]));
    }

    /**
     * Which tasks this reader may see, narrowed to one board when asked.
     *
     * ⚠️ NO `is_listed` PREDICATE, unlike `Task::inSpace()`. That flag answers
     * "does this card DRAW on the board"; a sub-task carried along by its parent
     * draws nowhere and is still work that happened on that board, and a record
     * that hid it would be answering a different question from the one it says
     * it answers.
     *
     * @param int $adminId
     * @param int $spaceId
     * @return Builder
     */
    private function taskIds(int $adminId, int $spaceId): Builder
    {
        $tasks = Task::visibleTo($adminId);

        if ($spaceId > 0) {
            $tasks->where(function ($scoped) use ($spaceId): void {
                $scoped->where('tasks.space_id', $spaceId)
                    ->orWhereExists(function ($linked) use ($spaceId): void {
                        $linked->from('space_links')
                            ->whereColumn('space_links.task_id', 'tasks.id')
                            ->where('space_links.space_id', $spaceId);
                    });
            });
        }

        return $tasks->select('tasks.id');
    }

    /**
     * Group consecutive acts by one person on one task.
     *
     * ⚠️ INTERLEAVING DOES NOT CLOSE A BUNDLE. Two people working the same board
     * at once produce rows that alternate; closing a bundle on the first
     * unrelated row would turn one person's five edits into five entries
     * because somebody else commented in the middle of them.
     *
     * @param Collection<int, Activity> $rows Newest first.
     * @return array<int, array{key: string, events: array<int, Activity>}>
     */
    private function bundle(Collection $rows): array
    {
        $bundles = [];
        $open = [];

        foreach ($rows as $row) {
            // ⚠️ A BOARD ROW IS KEYED BY ITS BOARD, NOT BY TASK 0. Every row
            // with no task would otherwise share one key and two boards renamed
            // in the same hour would read as one act on one of them.
            // ⚠️ AND A WORKSPACE ROW BY ITS WORKSPACE, for the same reason
            // one floor down: those carry no board either, so keying them by
            // board 0 would read two people joining two different workspaces
            // in the same hour as one act.
            $subject = match (true) {
                $row->task_id !== null => (string) ((int) $row->task_id),
                $row->space_id !== null => 's' . ((int) $row->space_id),
                default => 'w' . ((int) ($row->tenant_id ?? 0)),
            };

            $key = $subject . ':' . ((int) ($row->user_id ?? 0));
            $at = $row->created_at?->getTimestamp() ?? 0;

            if (isset($open[$key])) {
                $index = $open[$key];
                $head = $bundles[$index]['events'][0]->created_at?->getTimestamp() ?? 0;

                if ($head - $at <= self::BUNDLE_WINDOW) {
                    $bundles[$index]['events'][] = $row;
                    continue;
                }
            }

            $bundles[] = ['key' => $key, 'events' => [$row]];
            $open[$key] = count($bundles) - 1;
        }

        return $bundles;
    }

    /**
     * Bundles as the page draws them.
     *
     * @param array<int, array{key: string, events: array<int, Activity>}> $bundles
     * @param int $adminId Who is reading — the board each task row names is theirs.
     * @return array<int, array<string, mixed>>
     */
    private function render(array $bundles, int $adminId): array
    {
        $events = collect($bundles)->flatMap(static fn (array $bundle): array => $bundle['events']);

        // access-checked: these ids come off rows the feed query already
        // scoped through `Task::visibleTo()`, so re-scoping the lookup would
        // ask the same question twice — and would answer it differently the
        // moment a reader's access changed mid-page, drawing a bundle with no
        // title on it.
        //
        // ⚠️ `query()`, not the magic static. `Task` carries no `@method`
        // docblock for `whereIn()`, and plain PHPStan cannot resolve Eloquent's
        // magic static API at the level this repository runs.
        $tasks = Task::query()
            ->whereIn('id', $events->pluck('task_id')->filter()->unique()->all())
            ->with(['space', 'spaces'])
            ->get()
            ->keyBy('id');

        // ⚠️ THE BOARD EACH TASK ROW NAMES AND LINKS TO IS ONE THIS READER CAN
        // SEE — linked tasks must not reveal a private home board, as
        // readableSince() says. {@see Task::shownSpace()}.
        $visible = $this->access->visibleSpaceIds($adminId);

        // ⚠️ AND THE BOARDS THE TASK-LESS ROWS ARE ABOUT. Those rows have no
        // task to read a name through, so the board IS the subject of the
        // sentence and the thing the row links to.
        //
        // access-checked: these ids are the ones the query above already
        // narrowed to this reader's visible boards.
        $boards = Space::query()
            ->whereIn('id', $events->whereNull('task_id')->pluck('space_id')->filter()->unique()->all())
            ->get(['id', 'name'])
            ->keyBy('id');

        // ⚠️ AND THE WORKSPACES THE ROWS WITH NO BOARD ARE ABOUT. A join has
        // neither a task nor a board to read a name through, so the workspace
        // IS the subject — and the name comes from the reader's own membership
        // list rather than a lookup by id, which is what stops a row naming a
        // workspace this reader is not in.
        //
        // access-checked: `Workspaces::names()` reads `app.tenant_ids`, and
        // `readable()` has already narrowed these rows to the ones this reader
        // RUNS out of that list.
        $workspaces = $events->whereNull('task_id')->whereNull('space_id')->isEmpty()
            ? []
            : Workspaces::names();

        $names = $this->sentence->names($events);
        // ⚠️ THE SHOWN BOARD'S COLUMNS, NOT THE HOME'S: a private home's section
        // names would read out of every "moved from … to …" line. A move made on
        // a hidden home then reads with the neutral wording, as the drawer's
        // timeline does ({@see TaskTimeline::for()}).
        $sections = $this->sentence->sections(
            $tasks->map(static fn (Task $task): int => (int) $task->shownSpace($visible)?->id)->all()
        );

        $rendered = [];

        foreach ($bundles as $bundle) {
            /** @var Activity $newest */
            $newest = $bundle['events'][0];
            $task = $tasks->get((int) $newest->task_id);

            $lines = array_map(fn (Activity $event): array => [
                'icon' => $this->sentence->icon((string) $event->event_type),
                'type' => (string) $event->event_type,
                'text' => $this->sentence->text($event, $names, $sections),
                // ⚠️ THE READER'S CLOCK, NOT STORAGE. `created_at` is a
                // `timestamptz`, cast by Eloquent in `app.timezone` — UTC — so
                // formatting it directly draws the wrong hour for anybody east
                // or west of Greenwich. `inReaderZone()` keeps the shape
                // exactly: {@see \App\Services\ActivityScreen::bundles()}
                // slices and string-compares this same value, and a different
                // shape breaks both silently. See AGENTS.md and
                // dev-docs/2026-09-02-pijuapp-time-zones.md.
                'at' => inReaderZone($event->created_at, 'Y-m-d H:i'),
                // ⚠️ A LABEL NEXT TO `at`, NOT INSTEAD OF IT — `at` stays the
                // comparison shape above requires; this is what the client
                // now prints, in this reader's own 12h/24h clock (plan §4).
                'label' => Formatter::clockOf($event->created_at),
            ], $bundle['events']);

            // A row with no task is about the board itself: the board is the
            // subject, the link, and the only name there is.
            $board = $newest->task_id === null && $newest->space_id !== null
                ? $boards->get((int) $newest->space_id)
                : null;

            // A row with neither a task nor a board is about the workspace
            // itself — see Activity::TYPE_MEMBER_JOINED.
            $isWorkspace = $newest->task_id === null && $newest->space_id === null;
            $workspaceId = $isWorkspace ? (int) ($newest->tenant_id ?? 0) : 0;

            $rendered[] = [
                // ⚠️ THE SAME SHAPE FOR BOTH KINDS OF ROW, deliberately. The
                // template draws one list, and a bundle whose subject is a
                // board differs from one whose subject is a task in `is_board`
                // and in where the link goes — not in having half the keys
                // missing, which is how a partial acquires four @isset guards
                // and starts drawing blank rows.
                'is_board' => $newest->task_id === null && !$isWorkspace,
                // ⚠️ ITS OWN FLAG RATHER THAN A THIRD READING OF `is_board`.
                // The page turns these two into one `subject.kind`, and a
                // board row and a workspace row differ in where the link goes
                // — `/spaces/13-marketing-site` against the roster — which is
                // not something a caller can work out from `space_id` being
                // null, since that is also true of a task with no home.
                'is_workspace' => $isWorkspace,
                'workspace_id' => $workspaceId,
                // ⚠️ WHETHER THE SUBJECT IS STILL THERE, which decides whether
                // the row is a LINK or plain words. A task deleted between the
                // event query and this one — or a board row whose space is gone
                // — otherwise rendered as a link to `/tasks/t/412` or, worse,
                // `/tasks/0`: an invitation to a 404 in a page whose whole job
                // is to be trustworthy about the past.
                'exists' => match (true) {
                    $isWorkspace => isset($workspaces[$workspaceId]),
                    $newest->task_id === null => $board !== null,
                    default => $task !== null,
                },
                'task' => [
                    'id' => (int) ($newest->task_id ?? 0),
                    'title' => match (true) {
                        $isWorkspace => (string) ($workspaces[$workspaceId] ?? __('app.event_a_workspace')),
                        $newest->task_id === null => (string) ($board?->name ?? __('app.event_a_space')),
                        default => (string) ($task?->title ?? __('app.event_a_task')),
                    },
                    'space_id' => (int) ($newest->task_id === null
                        ? ($newest->space_id ?? 0)
                        : ($task?->shownSpace($visible)?->id ?? 0)),
                    // The board as it is NOW, unlike every name the recorder
                    // stored: this one is a link the reader is about to follow,
                    // not a statement about what happened.
                    'space_name' => $newest->task_id === null
                        ? ''
                        : (string) ($task?->shownSpace($visible)?->name ?? ''),
                    'completed' => $task?->completed_at !== null,
                ],
                'actor' => [
                    'id' => (int) ($newest->user_id ?? 0),
                    'name' => $this->sentence->actorName($newest),
                ],
                // ⚠️ THE READER'S CLOCK — see the identical note on `$lines`
                // above; same column, same shape, same reason.
                'at' => inReaderZone($newest->created_at, 'Y-m-d H:i'),
                'label' => $lines[0]['label'],
                'icon' => $lines[0]['icon'],
                'text' => $lines[0]['text'],
                'lines' => $lines,
                // What the "and 3 more" line says. Counted rather than derived
                // in the browser, so a page that renders one line per bundle
                // does not have to hold the rest to know the number.
                'more' => count($lines) - 1,
            ];
        }

        return $rendered;
    }

    /**
     * Only types this product has named.
     *
     * ⚠️ VALIDATED AGAINST `Activity::TYPES` BECAUSE THE VALUE IS RENDERED. A
     * type reaches this from a query string and the page above builds icons and
     * filter labels from it; an unfiltered one would be drawn back at the
     * reader.
     *
     * @param mixed $types
     * @return array<int, string>
     */
    private function knownTypes($types): array
    {
        if (!is_array($types)) {
            return [];
        }

        return array_values(array_intersect(
            array_map(static fn ($type): string => is_string($type) ? $type : '', $types),
            Activity::TYPES
        ));
    }

    /**
     * A `Y-m-d` day, or null for anything that is not one.
     *
     * ⚠️ ROUND-TRIPPED, because Carbon ROLLS OVER rather than refusing:
     * '2026-02-30' matches the regex below and `Carbon::createFromFormat()`
     * parses it happily into 2026-03-02. The old code pasted the regex-only
     * result straight into a query string and Postgres answered `date/time
     * field value out of range` — loud. {@see self::dayBoundary()} instead
     * rolls a bad day forward and silently binds a window for the wrong
     * days, so the check has to be made here, before a bad day ever reaches
     * it. Same rule, same '!Y-m-d' parse, as {@see DueBucket::for()},
     * {@see DueLabel::parse()} and {@see TaskGrouping::pastBucket()} — a date
     * this code cannot read is not a date to filter by, so it comes back
     * null and the caller's `if ($this->day(...) !== null)` guard leaves
     * that bound off entirely, the same as an absent `from`/`to`.
     *
     * @param mixed $day
     * @return string|null
     */
    private function day($day): ?string
    {
        if (!is_string($day) || preg_match('/^\d{4}-\d{2}-\d{2}$/', $day) !== 1) {
            return null;
        }

        try {
            $parsed = Carbon::createFromFormat('!Y-m-d', $day);
        } catch (\Throwable $e) {
            return null;
        }

        return $parsed !== false && $parsed->format('Y-m-d') === $day ? $day : null;
    }

    /**
     * A `Y-m-d` day's boundary, on THIS READER'S clock, as a UTC instant.
     *
     * ⚠️ UTC, SAID OUT LOUD — {@see self::unseen()}'s own note, the identical
     * reason. The binding goes to Postgres as a naked 'Y-m-d H:i:s' string and
     * the `pgsql` connection sets no timezone, so it is read back in Etc/UTC.
     * `$ymd` is already this reader's own calendar day
     * ({@see \App\Http\Controllers\ActivityController::filters()}); parsing
     * it as midnight/end-of-day in the SERVER's zone and binding that would
     * cut the window at the wrong instant for any reader not on UTC —
     * `created_at` is `timestamptz`, never treated as if it were a bare date.
     *
     * @param string $ymd 'Y-m-d'.
     * @param string $time 'H:i:s' — the start or end of that day.
     * @param int $adminId Whose day this is.
     * @return string 'Y-m-d H:i:s', in UTC.
     */
    private function dayBoundary(string $ymd, string $time, int $adminId): string
    {
        return Carbon::createFromFormat(
            'Y-m-d H:i:s',
            $ymd . ' ' . $time,
            app(HostClock::class)->timezoneFor($adminId)
        )->utc()->format('Y-m-d H:i:s');
    }

    /**
     * Continue after the row a cursor names.
     *
     * ⚠️ A KEYSET CURSOR, NOT AN OFFSET. `task_events` is appended to while a
     * reader is on the page, and an offset pager over a table that grows at the
     * head shows page two starting inside page one.
     *
     * ⚠️ AND WRITTEN OUT LONGHAND rather than as a row constructor. `(a, b) <
     * (?, ?)` is MySQL and modern SQLite only, and the unit suite is the second
     * of those.
     *
     * ⚠️ PUBLIC SO `ActivityController::online()` CAN REUSE IT. That endpoint
     * pages a flat `readableSince()` walk rather than this class's own bundled
     * `for()`, but a cursor means one thing everywhere it appears — the same
     * `"{created_at}|{id}"` shape {@see cursorFor()} writes — so the parse
     * lives here once rather than a second copy the two could drift apart on.
     *
     * @param Builder $query
     * @param string|null $cursor
     * @return void
     */
    public function applyCursor(Builder $query, ?string $cursor): void
    {
        if (!is_string($cursor) || !str_contains($cursor, '|')) {
            return;
        }

        [$at, $id] = explode('|', $cursor, 2);

        if (!is_numeric($id) || preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $at) !== 1) {
            return;
        }

        $query->where(function ($scoped) use ($at, $id): void {
            $scoped->where('created_at', '<', $at)
                ->orWhere(function ($tie) use ($at, $id): void {
                    $tie->where('created_at', '=', $at)->where('id', '<', (int) $id);
                });
        });
    }

    /**
     * The cursor that continues after the last bundle handed out.
     *
     * ⚠️ IT WALKS BACK TO A ROW THAT HAS A TIMESTAMP. `created_at` is nullable
     * — the column has been there longer than the recorder has been its only
     * writer — and a null on the last row used to return null, which the caller
     * reads as "the record ends here". One unstamped row silently truncated
     * everything older than it.
     *
     * @param array<int, Activity> $events The bundle's rows, newest first.
     * @return string|null Null only when NONE of them is stamped, which is a
     *         page that genuinely cannot say where to continue from.
     */
    private function cursorFor(array $events): ?string
    {
        foreach (array_reverse($events) as $event) {
            $at = $event->created_at?->format('Y-m-d H:i:s');

            if ($at !== null) {
                return $at . '|' . (int) $event->id;
            }
        }

        return null;
    }
}
