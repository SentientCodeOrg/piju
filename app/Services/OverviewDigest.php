<?php

namespace App\Services;

use App\Support\LikeSearch;
use App\Contracts\HostClock;
use App\Contracts\HostDirectory;
use App\Models\Task;
use App\Models\Attachment;
use App\Models\Note;
use App\Models\Space;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * What the Tasks module's front page has to say to the person who opened it.
 *
 * ⚠️ THIS IS NOT A TASK LIST, and that is the whole change it belongs to.
 * Home used to be one — three lanes of work from three modules, merged and
 * bucketed by deadline — and it was a worse copy of the page next to it: its
 * rows were `assigned_to = me`, which is a strict subset of what `/tasks/mine`
 * already draws, with four fewer views and no filters. Two pages over one
 * dataset, and the one with fewer controls opened first.
 *
 * So it answers a different question now: not "list my work" but "what has
 * happened, and what needs me". Each method below is one card, and each is
 * allowed to be a different SHAPE of answer — a count, a handful of rows, a
 * strip of boards — because that is what a front page is.
 *
 * ⚠️ EVERY CARD IS CAPPED, AND THE CAP IS THE POINT. A card that grows without
 * bound stops being a summary and becomes the list it is a summary of, in less
 * room and with fewer controls. Each one links to the screen that holds the
 * whole answer.
 *
 * ⚠️ AND EVERY QUERY GOES THROUGH A `visibleTo` SCOPE. This page spans every
 * board the reader belongs to and several tables that carry no board of their
 * own — an attachment is reachable only through its task, a mention only
 * through the task it was written on — so the scope is the access check, and
 * there is no second one further down.
 *
 * ⚠️ NOTHING HERE MAY TAKE THE PAGE DOWN. A front page that 500s because one
 * card's table has not been migrated yet is worse than one drawn without that
 * card: the reader loses every other answer as well. The two tables that are
 * younger than this product — `task_notifications` and `task_dependencies` —
 * are asked behind a guard, and an empty card is the failure mode.
 *
 * @package App\Services
 */
class OverviewDigest
{
    /**
     * How many boards the "your spaces" strip names.
     *
     * ⚠️ SMALL ON PURPOSE. It is a way back into what somebody is in this week;
     * past about half a dozen it stops being that and becomes the Spaces page
     * drawn twice, in less room and with no search.
     *
     * ⚠️ FOUR, WHICH IS ONE GRID ROW, and that is the whole reason for the
     * number rather than the half-dozen this used to be. The strip stands
     * between the reader and the late work; six boards wrap to a second row on
     * a 1180px page and push the one card somebody opened the product for
     * further down. The phone cap is the same thought at a different width and
     * is set in CSS — see `.tasks-home-boards-row` in tasks.css — because it
     * has to change with the viewport, which the server cannot see.
     */
    public const SPACES = 4;

    /** How many rows a card of work shows before it defers to the full list. */
    public const ROWS = 6;

    /** Late rows the needs-you card keeps even when today's work could fill the cap. */
    public const LATE_SHARE = 3;

    /** How many rows a card of things that HAPPENED shows. */
    public const EVENTS = 5;

    /**
     * @param TaskDependencyService $dependencies
     * @param TaskSpacePins $pins
     */
    public function __construct(
        private readonly TaskDependencyService $dependencies,
        private readonly TaskSpacePins $pins
    ) {
    }

    /**
     * The boards this reader works in, with how much is waiting on each.
     *
     * ⚠️ MOST RECENTLY TOUCHED FIRST, not alphabetical. This is a way back into
     * the two or three boards somebody is actually in this week; sorted by name
     * it would be the Spaces page with a lower limit.
     *
     * ⚠️ NOT THE PERSONAL BOARD. It has its own entry in the rail and is not
     * somewhere work "lives" in the sense this strip means — listing it among
     * the team's boards made a private space look like one somebody had
     * forgotten to file.
     *
     * @param int $adminId
     * @param int $limit
     * @return Collection<int, Space> Each with `open_count` and
     *         `late_count` set as attributes.
     */
    public function spaces(int $adminId, int $limit = self::SPACES): Collection
    {
        // ⚠️ GUARDED LIKE THE REST, and this one was not until a test fixture
        // without `personal_user_id` drew no strip at all rather than failing:
        // both columns this filters on arrived after `task_spaces` did, so an
        // instance between a deploy and its migrate has a front page whose
        // whole first band depends on a column that is not there yet.
        try {
            $spaces = Space::visibleTo($adminId)
                ->whereNull('personal_user_id')
                ->whereNull('archived_at')
                // Name as the tie-break: boards created by one import share a
                // timestamp to the second, and equal rows may come back in any
                // order, so the strip would reshuffle between two loads.
                ->orderByDesc('updated_at')
                ->orderBy('name')
                ->limit($limit)
                ->get();
        } catch (Throwable $e) {
            return new Collection();
        }

        return $this->withCounts($spaces, $adminId);
    }

    /**
     * The same strip, but the boards this reader has pinned to the rail.
     *
     * ⚠️ THE OTHER HALF OF A FILTER, and it exists because recency answers only
     * one of the two questions somebody has about their boards. "What have I
     * been in this week" is what {@see spaces()} sorts for; "where do I always
     * go" is a choice somebody has already made — the rail — and a strip that
     * could not show it made them read the rail instead, which is four points
     * smaller and carries no counts.
     *
     * ⚠️ IN RAIL ORDER, NOT BY RECENCY. The pins are a list somebody arranged;
     * re-sorting them here would be the strip disagreeing with the sidebar two
     * inches to its left about the order of the same six things.
     *
     * ⚠️ ACCESS IS {@see TaskSpacePins::forRail()}'s, AND ONLY ITS. That method
     * intersects the pins with `visibleSpaceIds()`, drops archived boards and
     * refuses the personal one; re-deriving any of that here would be a second
     * answer to a question that must have one.
     *
     * @param int $adminId
     * @param int $limit
     * @return Collection<int, Space> Each with `open_count` and
     *         `late_count` set as attributes.
     */
    public function pinnedSpaces(int $adminId, int $limit = self::SPACES): Collection
    {
        try {
            $ids = array_slice(
                array_map(static fn (array $pin): int => $pin['id'], $this->pins->forRail($adminId)),
                0,
                $limit
            );

            if ($ids === []) {
                return new Collection();
            }

            // access-checked: every id is one forRail() already intersected
            // with TaskAccessService::visibleSpaceIds().
            $spaces = Space::query()
                ->whereIn('id', $ids)
                ->get();
        } catch (Throwable $e) {
            return new Collection();
        }

        // ⚠️ THE READER'S ORDER, PUT BACK. `whereIn` answers in whatever order
        // it likes — the same reason forRail() re-sorts after its own fetch.
        $byId = $spaces->keyBy(fn (Space $space): int => (int) $space->id);
        $ordered = new Collection();

        foreach ($ids as $id) {
            if ($byId->has($id)) {
                $ordered->push($byId->get($id));
            }
        }

        return $this->withCounts($ordered, $adminId);
    }

    /**
     * Hang `open_count` and `late_count` on a strip of boards.
     *
     * ⚠️ ONE QUERY FOR THE WHOLE STRIP, and it is why this is shared rather
     * than written twice: both strips are capped at six, and six boards asked
     * one at a time is a dozen queries on the product's front page.
     *
     * @param Collection<int, Space> $spaces
     * @param int $adminId The reader whose strip this is — threaded to
     *        {@see self::openCountsFor()} for its own `late_count`.
     * @return Collection<int, Space>
     */
    public function withCounts(Collection $spaces, int $adminId): Collection
    {
        if ($spaces->isEmpty()) {
            return $spaces;
        }

        try {
            $counts = $this->openCountsFor(
                $spaces->map(fn (Space $space): int => (int) $space->id)->all(),
                $adminId
            );
        } catch (Throwable $e) {
            // A board without its counts is still a way back into the board.
            $counts = [];
        }

        foreach ($spaces as $space) {
            $found = $counts[(int) $space->id] ?? ['open' => 0, 'late' => 0];

            $space->open_count = $found['open'];
            $space->late_count = $found['late'];
        }

        return $spaces;
    }

    /**
     * What is late or due today, soonest first.
     *
     * ⚠️ THE ONE CARD THAT IS STILL A LIST OF WORK, and the only one that
     * should be: everything else on this page is something that HAPPENED. What
     * a reader opens the product for is whether they are behind, and this is
     * where that is answered — capped, because past a handful the answer is
     * "yes, badly" and the full list is a click away.
     *
     * ⚠️ ASSIGNED TO THEM, not merely visible. A board they can read is not a
     * claim on their day.
     *
     * @param int $adminId
     * @param int $limit
     * @return Collection<int, Task>
     */
    public function needsYouNow(int $adminId, int $limit = self::ROWS): Collection
    {
        $today = $this->today($adminId)->format('Y-m-d');

        // ⚠️ THE CAP IS SPLIT, NOT FILLED BY TODAY. With 43 late and 7 due today
        // the card used to show six "Today" rows and never one late one, hiding
        // what is behind. Up to LATE_SHARE late rows (oldest first) are
        // guaranteed; whichever group is short gives its slots to the other.
        // ⚠️ id AS THE TIE-BREAK: several tasks share a due date by construction.
        // ⚠️ PLAIN COMPARISONS, NOT whereDate(): `due_date` is a DATE column.
        $group = fn (string $op): Collection => $this->unblocked($this->mineOpen($adminId))
            ->with(['space', 'parent'])
            ->whereNotNull('due_date')
            ->where('due_date', $op, $today)
            ->orderBy('due_date')
            ->orderBy('id')
            ->limit($limit)
            ->get();
        $now = $group('=');
        $late = $group('<');

        $lateTake = min($late->count(), max($limit - $now->count(), min(self::LATE_SHARE, $limit)));

        return $now->take($limit - $lateTake)->concat($late->take($lateTake))->values();
    }

    /**
     * Every overdue task of this reader's, as id => the day it is due.
     *
     * ⚠️ UNCAPPED, unlike needsYouNow() above, and that is the whole difference
     * between them. The card shows a handful and says how many more; the
     * "reschedule everything late" control has to act on ALL of it, or it would
     * quietly move six tasks and leave the other twenty where they were —
     * having told the reader it moved everything.
     *
     * ⚠️ STRICTLY BEFORE TODAY. needsYouNow() draws today's work alongside the
     * late work, because both need this reader now; nothing due TODAY is late,
     * and sliding it forward would be this control inventing a debt.
     *
     * ⚠️ AND THE BLOCKED ONES ARE IN. `unblocked()` is right for a card of
     * things to act on — a blocked task is a row that looks actionable and is
     * not — but it is wrong here: a task waiting on somebody else is exactly
     * the kind that slips, and leaving it in the past while everything around
     * it moves is how a backlog quietly keeps one.
     *
     * @param int $adminId
     * @return array<int, string> Task id => 'Y-m-d'.
     */
    public function overdueDates(int $adminId): array
    {
        return $this->mineOpen($adminId)
            ->whereNotNull('due_date')
            ->where('due_date', '<', $this->today($adminId)->format('Y-m-d'))
            ->orderBy('due_date')
            ->orderBy('id')
            ->pluck('due_date', 'id')
            ->map(static fn ($due): string => $due instanceof \DateTimeInterface
                ? $due->format('Y-m-d')
                : (string) $due)
            ->all();
    }

    /**
     * What falls due in the next week, soonest first.
     *
     * ⚠️ THE CARD AFTER THE LATE ONE, and it starts where that one stops:
     * strictly after today, so a task cannot be in both. "What has slipped" and
     * "what is about to" are two different questions — the first is a debt and
     * the second is a plan — and a reader who has cleared the first wants the
     * second without going to another page for it.
     *
     * ⚠️ SEVEN DAYS, the window {@see DueBucket::SOON_DAYS} already calls soon,
     * so the card and the bucket a task falls into elsewhere in the product
     * cannot disagree about what "soon" means.
     *
     * @param int $adminId
     * @param int $limit
     * @return Collection<int, Task>
     */
    public function dueSoon(int $adminId, int $limit = self::ROWS): Collection
    {
        $today = $this->today($adminId);

        return $this->unblocked($this->mineOpen($adminId))
            ->with(['space', 'parent'])
            ->whereNotNull('due_date')
            ->where('due_date', '>', $today->format('Y-m-d'))
            ->where('due_date', '<=', $today->copy()->addDays(DueBucket::SOON_DAYS)->format('Y-m-d'))
            ->orderBy('due_date')
            ->orderBy('id')
            ->limit($limit)
            ->get();
    }

    /**
     * The week ahead, one entry per day: how many tasks fall on it and which
     * one leads.
     *
     * ⚠️ {@see dueSoon()}'S OWN SET, COUNTED RATHER THAN CAPPED. Strictly after
     * today, through the seventh day, over the reader's open, unblocked work —
     * pinned tasks included, because a cell says what is due that day, not what
     * a band already drew. Two aggregate queries, so a heavy week costs the same
     * as an empty one and no row cap decides the answer.
     *
     * ⚠️ `toBase()` FOR BOTH: an Eloquent `pluck()` would hand `due_date` back
     * through the model's date cast, and a Carbon makes a poor array key.
     *
     * ⚠️ THE FIRST TASK IS THE LOWEST ID OF ITS DAY, `dueSoon()`'s own
     * tie-break, so the two lists lead with the same row.
     *
     * @param int $adminId
     * @return array<int, array{day: string, count: int, first: array{id: int, title: string, time: string|null}|null}>
     */
    public function comingUp(int $adminId): array
    {
        $today = $this->today($adminId);
        $days = [];

        for ($ahead = 1; $ahead <= DueBucket::SOON_DAYS; $ahead++) {
            $days[] = $today->copy()->addDays($ahead)->format('Y-m-d');
        }

        $week = fn () => $this->unblocked($this->mineOpen($adminId))
            ->whereNotNull('due_date')
            ->whereBetween('due_date', [$days[0], $days[DueBucket::SOON_DAYS - 1]])
            ->toBase();

        $counts = $week()->groupBy('tasks.due_date')
            ->selectRaw('tasks.due_date AS day, count(*) AS n')
            ->pluck('n', 'day');
        $firsts = $week()->orderBy('tasks.due_date')->orderBy('tasks.id')
            ->selectRaw('DISTINCT ON (tasks.due_date) tasks.due_date AS day, tasks.id, tasks.title, tasks.due_time')
            ->get()->keyBy('day');

        return array_map(static function (string $day) use ($counts, $firsts): array {
            $first = $firsts->get($day);

            return [
                'day' => $day,
                'count' => (int) ($counts[$day] ?? 0),
                'first' => $first === null ? null : [
                    'id' => (int) $first->id,
                    'title' => (string) $first->title,
                    'time' => CalendarChip::clockTime($first->due_time),
                ],
            ];
        }, $days);
    }

    /**
     * How many are late and how many are due today, across the whole set.
     *
     * ⚠️ COUNTED SEPARATELY FROM THE CARD ABOVE, because the card is capped and
     * the masthead must not be. "6 overdue" over a card showing six rows would
     * be the cap talking, not the reader's day.
     *
     * @param int $adminId
     * @return array{overdue: int, today: int}
     */
    public function urgency(int $adminId): array
    {
        $today = $this->today($adminId)->format('Y-m-d');

        return [
            'overdue' => $this->dueCount($adminId, '<', $today),
            'today' => $this->dueCount($adminId, '=', $today),
        ];
    }

    /**
     * How much still-open work of this reader's fell due on one named day.
     *
     * ⚠️ IT TAKES A DAY, WHERE {@see urgency()} TAKES NONE, and that is the only
     * reason it is not part of that method. The shutdown ritual's home nudge
     * asks about YESTERDAY — "did this reader have anything to close" — and
     * every other caller on this page asks about today or about a range from
     * it. One extra public verb over {@see dueCount()} rather than a second
     * private copy of the same three clauses.
     *
     * ⚠️ OPEN WORK, LIKE EVERY OTHER COUNT HERE. `mineOpen()` excludes what has
     * been finished, so a day whose deadlines were all met answers nought — and
     * for the nudge that is the right answer, not a miss: there is nothing left
     * to settle.
     *
     * @param int $adminId
     * @param string $ymd `Y-m-d`. A plain string comparison against an indexed
     *        DATE column, {@see dueCount()}'s own rule.
     * @return int
     */
    public function dueOn(int $adminId, string $ymd): int
    {
        return $this->dueCount($adminId, '=', $ymd);
    }

    /**
     * How much still-open work of this reader's fell due inside a stretch.
     *
     * ⚠️ THE WEEKLY BOOKEND'S HOME NUDGE, phase W2 of
     * dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md — "last week
     * was never closed AND had something in it". {@see dueOn()} above answers
     * the DAILY ritual's version of the same question, and this is the seven-day
     * one: one query, not seven calls to it.
     *
     * ⚠️ OPEN WORK, {@see dueOn()}'s rule and for its reason — a week whose
     * deadlines were all met has nothing left to settle, and calling somebody
     * back to a ledger row is not what this nudge is for.
     *
     * ⚠️ `whereBetween` ON THE RAW COLUMN, never `whereDate()`: both bounds are
     * `Y-m-d` and so is the stored value, so MySQL and SQLite agree.
     *
     * @param int $adminId
     * @param string $fromYmd `Y-m-d`, inclusive.
     * @param string $toYmd `Y-m-d`, inclusive.
     * @return int
     */
    public function dueBetween(int $adminId, string $fromYmd, string $toYmd): int
    {
        // access-checked: `mineOpen()` is this reader's own assigned, unfinished
        // work — the scope every count in this class shares.
        return $this->mineOpen($adminId)
            ->whereNotNull('due_date')
            ->whereBetween('due_date', [$fromYmd, $toYmd])
            ->count();
    }

    /**
     * Approvals waiting on this reader.
     *
     * ⚠️ A CARD OF THEIR OWN, and until now they were a small stamp glyph on a
     * row that nothing counted. An approval is a different job from a task —
     * it is granted or refused rather than done — and while it waits it is
     * holding somebody ELSE up, which is the fact no screen was stating.
     *
     * @param int $adminId
     * @param int $limit
     * @return Collection<int, Task>
     */
    public function approvals(int $adminId, int $limit = self::ROWS): Collection
    {
        return Task::visibleTo($adminId)
            ->notHeldBy($adminId, $this->today($adminId)->format('Y-m-d'))
            // ⚠️ `parent` IS NOT OPTIONAL HERE. The row partial these three
            // cards share draws "sub-task of X" on every row it can, so a card
            // that loads only the space pays a query per row for the title it
            // then prints. {@see app.partials.home-task-row}.
            ->with(['space', 'parent'])
            ->where('assigned_to', $adminId)
            ->whereNull('completed_at')
            ->where('type', Task::TYPE_APPROVAL)
            // Undated last rather than first: `due_date IS NULL` sorts as 1.
            ->orderByRaw('due_date IS NULL')
            ->orderBy('due_date')
            ->orderBy('id')
            ->limit($limit)
            ->get();
    }

    /**
     * This reader's work that is waiting on somebody else's.
     *
     * ⚠️ THE ROWS THAT LOOK ACTIONABLE AND ARE NOT. A blocked task sat in the
     * old Overdue list looking exactly like something that could be picked up,
     * so the reader learned the list was partly a lie and started opening rows
     * to find out. Said out loud it is the opposite: a short list of what is
     * NOT their move.
     *
     * ⚠️ NEVER NAMES THE BLOCKER. {@see TaskDependencyService::openBlockersFor()}
     * reads only whether a blocker is finished, deliberately — a blocker on a
     * board this reader cannot open must not have its title leak through a
     * card. The count is the whole answer here.
     *
     * @param int $adminId
     * @param int $limit
     * @return Collection<int, Task> Each with `blocked_by_count` set.
     */
    public function blocked(int $adminId, int $limit = self::ROWS): Collection
    {
        // ⚠️ THE LIMIT IS IN THE QUERY, not applied to a loaded set. Filtering
        // in PHP would mean hydrating every open task assigned to this reader —
        // hundreds, on a page whose whole job is to open fast — to keep six.
        //
        // ⚠️ BEHIND try/catch for the reason the class comment gives:
        // `task_dependencies` is younger than this product, and an instance
        // between a deploy and its migrate has no such table.
        try {
            $mine = $this->mineOpen($adminId)
                // The parent title, for the reason approvals() gives.
                ->with(['space', 'parent'])
                ->whereExists(fn ($blockers) => $this->whereBlocked($blockers))
                ->orderByRaw('due_date IS NULL')
                ->orderBy('due_date')
                ->orderBy('id')
                ->limit($limit)
                ->get();
        } catch (Throwable $e) {
            return new Collection();
        }

        if ($mine->isEmpty()) {
            return $mine;
        }

        // How many each is waiting for — one query for the handful that
        // survived the cap. {@see TaskDependencyService::openBlockersFor()}.
        $open = $this->dependencies->openBlockersFor(
            $mine->map(fn (Task $task): int => (int) $task->id)->all()
        );

        // ⚠️ SINCE WHEN: the oldest link still holding the task up — the wait began there, one query
        // for the capped set. Home says "Waiting on 1 · 3 days" from it.
        $since = $open === [] ? collect() : DB::table('dependencies')
            ->join('tasks AS blocker', 'blocker.id', '=', 'dependencies.blocker_task_id')
            ->whereIn('dependencies.blocked_task_id', array_keys($open))
            ->whereNull('blocker.completed_at')
            ->whereNull('blocker.deleted_at')
            ->groupBy('dependencies.blocked_task_id')
            ->selectRaw('dependencies.blocked_task_id AS id, MIN(dependencies.created_at) AS since')
            ->pluck('since', 'id');

        foreach ($mine as $task) {
            $task->blocked_by_count = count($open[(int) $task->id] ?? []);
            $task->blocked_since = $since[(int) $task->id] ?? null;
        }

        return $mine;
    }

    /**
     * This reader's due-TIMED tasks for today, soonest first.
     *
     * ⚠️ THE HOME "TODAY" CARD'S THIRD SOURCE, alongside this reader's own
     * time blocks and their Google/subscribed meetings — phase 6 of
     * dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md,
     * "Surfaces → 2. Home". {@see needsYouNow()} cannot serve it: that
     * collection mixes in every OVERDUE task ordered ahead of today's and
     * caps at {@see ROWS} (six) — a reader with six or more overdue rows
     * would never see a due-today row in it at all, on the one card whose
     * whole subject is today. This reads its own set instead.
     *
     * ⚠️ UNCAPPED, unlike every ROWS-limited card above. {@see TodayPlanCard}
     * does its own capping over the MERGED timeline — blocks, meetings and
     * these rows together — and a limit here would make its overflow count
     * wrong the moment blocks or meetings had already spent some of the
     * card's eight rows.
     *
     * ⚠️ BLOCKED TASKS STAY IN, unlike needsYouNow()/dueSoon(). Those two are
     * a to-do list, where a task waiting on somebody else is a row that
     * looks actionable and is not; this is a clock, the same one the full
     * agenda already draws a blocked task's due-time chip on without hiding
     * it.
     *
     * ⚠️ SIX COLUMNS, AND THE LAST TWO ARE NOT DRAWN AT ALL. `space_id` and
     * `type` are what the card's row can be ASKED rather than what it says —
     * phase 9 gave these rows the right-click menu — and both are silently
     * wrong when absent rather than missing:
     *
     *  - `space_id` is one of the two reads
     *    {@see TaskAccessService::roleInTask()} makes (the other is `id`, the
     *    rule {@see \App\Http\Controllers\MyTasksController::eventTasks()}
     *    states for the same reason). Unloaded it is null, `(int) null` is 0,
     *    and the role search runs against a board nobody belongs to — so
     *    `canEditTask()` answers false for the task's own owner wherever
     *    `task_space_links` has no row to cover for it, and the card draws
     *    `data-can-edit="0"`. It fails closed, which is why nothing broke
     *    loudly.
     *  - `type` is what {@see Task::kind()} reads, and unloaded it falls
     *    through to `TYPE_TASK` — so a milestone due today rendered
     *    `data-task-type="task"`, and the menu's Convert submenu ticked the
     *    wrong kind AND raised the "this clears the start date" warning for a
     *    milestone that already was one.
     *
     * @param int $adminId
     * @return Collection<int, Task> Each with `id`, `title`, `due_time`,
     *         `duration_minutes`, `space_id` and `type` loaded — the four
     *         facts the card's row shape draws, plus the two it is asked.
     */
    public function dueTodayTimed(int $adminId, ?Collection $open = null): Collection
    {
        return ($open ?? $this->dueTodayOpen($adminId))
            ->filter(fn (Task $task): bool => $task->due_time !== null)
            ->sortBy(fn (Task $task): string => $task->due_time.'-'.str_pad((string) $task->id, 20, '0', STR_PAD_LEFT))
            ->values();
    }

    /**
     * Every open, non-approval task due on the reader's today — timed or not.
     * Home reads it once and hands it to {@see dueTodayTimed()} as `$open`.
     *
     * @return Collection<int, Task>
     */
    public function dueTodayOpen(int $adminId): Collection
    {
        $personal = app(TaskSpaceService::class)->personalSpaceIds($adminId);

        return app(MyTaskQuery::class)->tasks($adminId, $personal, MyTaskQuery::SCOPE_ALL, dueDate: $this->today($adminId)->format('Y-m-d'))
            ->filter(fn (Task $task): bool => $task->completed_at === null
                && $task->type !== Task::TYPE_APPROVAL)
            ->values();
    }

    /**
     * Where this reader has been named, most recent first.
     *
     * ⚠️ READ OFF `task_notifications` RATHER THAN OFF THE COMMENTS. A mention
     * is `<@id>` inside a body, so finding them by hand means `LIKE '%<@me>%'`
     * across every comment in the instance — an unindexed scan on the one page
     * that has to open fast. The notification row is written when the mention
     * is made, is indexed by admin, and is already the product's record that it
     * happened. {@see TaskNotifier::mentioned()}.
     *
     * ⚠️ THE SNIPPET IS FETCHED FOR THE ROWS THAT SURVIVE THE CAP, and only
     * those: the notification carries no body, so the words come from the newest
     * comment on that task naming this reader — five bounded lookups rather
     * than a join across the table.
     *
     * @param int $adminId
     * @param int $limit
     * @return array<int, array<string, mixed>>
     */
    public function mentions(int $adminId, int $limit = self::EVENTS): array
    {
        $rows = $this->events($adminId, ['mentioned', 'note_mentioned'], $limit);

        if ($rows === []) {
            return [];
        }

        $snippets = $this->snippetsFor(
            array_values(array_filter(array_column($rows, 'task_id'))),
            $adminId
        );

        foreach ($rows as $index => $row) {
            $rows[$index]['snippet'] = $snippets[(int) ($row['task_id'] ?? 0)] ?? '';
        }

        return $rows;
    }

    /**
     * What has landed on this reader's plate lately.
     *
     * The page says what is DUE; nothing on it said what arrived. Somebody who
     * was given four tasks yesterday afternoon had no way to find out but to
     * notice them among everything else.
     *
     * @param int $adminId
     * @param int $limit
     * @return array<int, array<string, mixed>>
     */
    public function assignedRecently(int $adminId, int $limit = self::EVENTS): array
    {
        return $this->events($adminId, ['assigned'], $limit);
    }

    /**
     * What this reader has added by hand lately, newest first.
     *
     * ⚠️ THE OTHER HALF OF THE SAME CARD, and it is a filter rather than a
     * second card — the rule {@see pinnedNotes()} already follows. "Assigned to
     * you" is work somebody else pointed at you; this is the work YOU typed in,
     * which is the one list a quick-add box makes somebody want and the product
     * had nowhere at all. Two names for "what is new here" in a grid the reader
     * arranges by hand is one name too many.
     *
     * ⚠️ AND IT IS READ OFF `tasks`, NOT OFF `alerts`. Every other event card
     * on this page asks the notification table, because being mentioned or
     * being handed something IS a notification; nobody is notified that they
     * typed something. `created_by` is the record, and `idx_tasks_created_by`
     * is the index.
     *
     * ⚠️ `created_by` IS NOT "TYPED BY HAND", WHICH IS WHY THERE ARE TWO
     * EXCLUSIONS. Two machines write this reader as the author of work they
     * never typed, and both of them write it OFTEN enough to own a five-row
     * card outright:
     *
     *  - the spawner. {@see TaskRecurrenceService::spawn()} creates each
     *    occurrence with `(int) ($rule->created_by ?? 0)` as the actor, so a
     *    single daily rule stamps a fresh row every morning. The rule points at
     *    its CURRENT occurrence (`recurrences.task_id`, repointed on every
     *    spawn), and that is exactly the one that would lead this list, so
     *    `whereNotExists` against it is what keeps the series out of the way.
     *    ⚠️ IT IS NOT AIRTIGHT and cannot be: once the rule moves on, yesterday's
     *    occurrence carries no mark at all, so a series can still put ONE aged
     *    row here. A durable "this was spawned" column is the real fix and is
     *    not one this card may invent.
     *  - the demo board. {@see TaskDemoSpaceService} writes its examples with
     *    `created_by = $adminId`, so a reader's very first Home would open on
     *    six tasks they have never seen. `spaces.demo_user_id` is the mark, and
     *    a reader only ever sees their own.
     *
     * ⚠️ `NULLS LAST`, AND NOT `orderByDesc()`. `tasks.created_at` is nullable
     * — imports and hand-written inserts leave it so — and Postgres sorts NULL
     * FIRST descending, which is AGENTS.md's "NOT NULL on any column an ORDER
     * BY reads" arriving as a bug rather than as a schema note: a handful of
     * date-less rows would hold the top of a five-row card for ever, and the
     * view draws them with an empty date rather than anything that looks wrong.
     *
     * ⚠️ THE BOARD'S NAME IS JOINED ONLY WHERE THE READER IS ON IT. Visibility
     * can come from a LINK ({@see \App\Models\Task::scopeVisibleTo()} is
     * `space_id IN (…) OR EXISTS(space_links …)`), so a task filed on a private
     * board and linked onto a shared one is readable while its HOME board is
     * not — and naming it would disclose a board this reader is not on.
     * {@see events()} sidesteps this by naming `alerts.space_id`, the board the
     * notification was raised on; here there is no notification, so the join
     * itself carries the check and an unnameable board reads as no board.
     *
     * ⚠️ NO try/catch, DELIBERATELY. `tasks` and `spaces` are as old as this
     * product — the guards elsewhere in this class are for tables younger than
     * it — and an old-table read that answers `[]` on any Throwable reports a
     * broken column, a bad join and an RLS refusal as "You have not added
     * anything lately", which is byte-for-byte the healthy empty state.
     *
     * ⚠️ NO DEDUPE AND NO WIDENED FETCH, unlike {@see events()}. A task is
     * created once, so the rows are already one per task and the cap is the cap.
     *
     * @param int $adminId
     * @param int $limit
     * @return array<int, array<string, mixed>>
     */
    public function createdRecently(int $adminId, int $limit = self::EVENTS): array
    {
        // Memoised per request by TaskAccessService, so this costs nothing the
        // page's other cards have not already paid for.
        $spaceIds = app(TaskAccessService::class)->visibleSpaceIds($adminId);

        $rows = DB::table('tasks AS made')
            // ⚠️ THE JOIN CARRIES THE CHECK — see the docblock. `whereIn` on
            // the ON clause rather than a WHERE, so a task whose home board is
            // out of reach still LISTS, with no board named.
            ->leftJoin('spaces', function ($join) use ($spaceIds): void {
                $join->on('spaces.id', '=', 'made.space_id')
                    ->whereIn('spaces.id', $spaceIds);
            })
            ->where('made.created_by', $adminId)
            ->whereNull('made.deleted_at')
            ->whereIn('made.id', Task::visibleTo($adminId)->select('tasks.id'))
            // The live occurrence of a series; see the docblock.
            ->whereNotExists(static function ($rule): void {
                $rule->from('recurrences')->whereColumn('recurrences.task_id', 'made.id');
            })
            // The examples nobody typed; see the docblock.
            ->whereNotExists(static function ($demo): void {
                $demo->from('spaces AS demo_space')
                    ->whereColumn('demo_space.id', 'made.space_id')
                    ->whereNotNull('demo_space.demo_user_id');
            })
            ->orderByRaw('made.created_at DESC NULLS LAST')
            ->orderByDesc('made.id')
            ->limit($limit)
            ->get([
                'made.created_at',
                'made.id AS task_id',
                'made.title',
                'made.completed_at',
                'made.space_id',
                'made.type',
                'made.priority',
                'spaces.name AS space_name',
                'spaces.tenant_id',
            ]);

        $found = [];

        foreach ($rows as $row) {
            // ⚠️ NO `alert_id`: there is no notification behind a task somebody
            // typed. The shaper writes null, which is what tells the two lists
            // apart for anything that has to.
            $found[] = self::eventRow($row, 'created', null);
        }

        return $found;
    }

    /**
     * The newest files on any board this reader may read.
     *
     * ⚠️ `Attachment::visibleTo()` IS THE ACCESS CHECK. A file has no board
     * of its own — it hangs off a task, and the task's boards decide who may
     * see it — so the scope is the whole of it and there is no second check
     * below.
     *
     * @param int $adminId
     * @param int $limit
     * @return Collection<int, Attachment>
     */
    public function files(int $adminId, int $limit = self::EVENTS): Collection
    {
        return Attachment::visibleTo($adminId)
            ->with(['task', 'task.space', 'note', 'uploader'])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit($limit)
            ->get();
    }

    /**
     * The pages of shared knowledge that have moved most recently.
     *
     * ⚠️ THE ONE CARD HERE THAT IS NOT ABOUT WORK. Everything else on this page
     * is a task, a deadline or a debt; a board's notes are what it KNOWS — how
     * the till is cashed up, what was decided in March — and they live behind a
     * tab on one board each, which is a place nobody goes without already
     * knowing what is there. That is exactly the thing a front page is for.
     *
     * ⚠️ `updated_at`, NOT `created_at`, unlike every other card of things that
     * happened. A note is rewritten far more often than it is written, and the
     * rewrite is the news — a page edited this morning is worth surfacing even
     * if it was first typed a year ago. The index `idx_task_notes_space` is
     * (space_id, deleted_at, updated_at), which is this query.
     *
     * ⚠️ AND NOT PINNED-FIRST. Pinning is a board's own ordering for its own
     * notes tab; here the question is what MOVED, and a pin from March would
     * hold the top of this card forever.
     *
     * ⚠️ BEHIND A try/catch, for the reason the class comment gives: `task_notes`
     * is younger than this product too, and an instance between a deploy and its
     * migrate has no such table. An empty card is the failure mode.
     *
     * @param int $adminId
     * @param int $limit
     * @return Collection<int, Note>
     */
    public function notes(int $adminId, int $limit = self::EVENTS): Collection
    {
        try {
            return Note::visibleTo($adminId)
                ->with(['space', 'editor', 'author'])
                ->orderByDesc('updated_at')
                ->orderByDesc('id')
                ->limit($limit)
                ->get();
        } catch (Throwable $e) {
            return new Collection();
        }
    }

    /**
     * The notes this reader has pinned to the top of a board, newest pin first.
     *
     * ⚠️ THE OTHER HALF OF THE NOTES CARD, which is a filter and not a second
     * card. "Recent" answers "what has been written"; a pin answers "what do we
     * keep coming back to" — a runbook, a set of credentials, the agenda for a
     * standing meeting — and that is the one a reader wants to reach without
     * remembering which board it is on.
     *
     * ⚠️ ORDERED BY THE PIN, NOT BY THE EDIT. A pinned note that nobody has
     * touched in a month is still the one somebody pinned most recently, and
     * ordering these by `updated_at` would put the whole point of the filter —
     * the deliberate choice — behind whichever note was typed in last.
     *
     * ⚠️ THE SAME SCOPE AND THE SAME GUARD as {@see notes()}: `visibleTo()` is
     * the access check, and the try/catch is there because `task_notes` is
     * young enough that an instance mid-migration must get an empty card rather
     * than a 500 on the product's front page.
     *
     * @param int $adminId
     * @param int $limit
     * @return Collection<int, Note>
     */
    public function pinnedNotes(int $adminId, int $limit = self::EVENTS): Collection
    {
        try {
            return Note::visibleTo($adminId)
                ->whereNotNull('pinned_at')
                ->with(['space', 'editor', 'author'])
                ->orderByDesc('pinned_at')
                ->orderByDesc('id')
                ->limit($limit)
                ->get();
        } catch (Throwable $e) {
            return new Collection();
        }
    }

    /**
     * What this reader has closed since the week began.
     *
     * ⚠️ THE ONE NUMBER HERE THAT IS NOT DEBT. Every other card on this page is
     * something outstanding, and a front page that only ever counts what is
     * wrong is one people stop opening. This is the counter-weight, and it is
     * a count rather than a list because the titles are not the point.
     *
     * @param int $adminId
     * @return int
     */
    public function doneThisWeek(int $adminId): int
    {
        return Task::visibleTo($adminId)
            ->where('assigned_to', $adminId)
            // ⚠️ `->utc()` — `completed_at` is `timestamptz`, not `date`.
            // `startOfWeek(Carbon::MONDAY)` lands on this reader's own Monday
            // midnight, in their own zone — EXPLICIT, never Carbon's ambient
            // locale default (`en` reads Sunday). "Done this week" stays ISO
            // Monday whatever the reader's grid preference is (plan D13):
            // it must agree with Plan and the week close.
            ->where('completed_at', '>=', $this->today($adminId)->startOfWeek(Carbon::MONDAY)->utc())
            ->count();
    }

    /**
     * How much open work each of these boards is carrying, and how much is late.
     *
     * ⚠️ THROUGH `task_space_links`, NOT `tasks.space_id`. A task can be listed
     * on several boards, and the board it is HOMED to is not the only one it
     * counts for — which is the whole point of putting it on a second one.
     * `is_listed` is what separates a real membership from a link left behind.
     *
     * @param array<int, int> $spaceIds
     * @param int $adminId The reader whose strip this is — see
     *        {@see self::today()}'s own note; `due_date` is a DATE column so
     *        this stays `Y-m-d`, never a converted instant.
     * @return array<int, array{open: int, late: int}>
     */
    private function openCountsFor(array $spaceIds, int $adminId): array
    {
        if ($spaceIds === []) {
            return [];
        }

        // access-checked: the ids reach here through withCounts(), whose two
        // callers each scope their own — Space::visibleTo() for the recent
        // strip, TaskSpacePins::forRail() for the pinned one — and nothing here
        // reads a task's title, only how many.
        $rows = DB::table('space_links')
            ->join('tasks', 'tasks.id', '=', 'space_links.task_id')
            ->whereIn('space_links.space_id', $spaceIds)
            ->where('space_links.is_listed', true)
            ->whereNull('tasks.completed_at')
            ->whereNull('tasks.deleted_at')
            ->groupBy('space_links.space_id')
            ->select('space_links.space_id')
            ->selectRaw('COUNT(*) AS open_count')
            // ⚠️ selectRaw WITH ITS BINDING, not DB::raw inside get(). `get()`
            // takes columns and nothing else — a `?` handed to it arrives at
            // the driver with no value behind it.
            ->selectRaw(
                'SUM(CASE WHEN tasks.due_date IS NOT NULL AND tasks.due_date < ? THEN 1 ELSE 0 END) AS late_count',
                [$this->today($adminId)->format('Y-m-d')]
            )
            ->get();

        $counts = [];

        foreach ($rows as $row) {
            $counts[(int) $row->space_id] = [
                'open' => (int) $row->open_count,
                'late' => (int) $row->late_count,
            ];
        }

        return $counts;
    }

    /**
     * Recent notification rows of these kinds, with the task they are about.
     *
     * ⚠️ BEHIND A try/catch, and the class comment says why: `task_notifications`
     * is younger than this product and an instance between a deploy and its
     * migrate has no such table. An empty card is the failure mode; a 500 on
     * the product's front page is not.
     *
     * ⚠️ AND THE TASK IS JOINED RATHER THAN LOOKED UP AFTERWARDS, because the
     * join is also the access check: a notification whose task has been deleted
     * or whose board this reader has since been removed from must not surface a
     * title. `Task::visibleTo()` supplies the set. Measured on the dev replica:
     * one `mentioned` row survives that join and its task does not, which is
     * the check doing its job rather than a card being empty.
     *
     * ⚠️ THE JOIN IS ALIASED, AND THAT IS LOAD-BEARING. `Task::visibleTo()` is
     * a subquery over `tasks` whose body says `tasks.space_id` and `tasks.id` —
     * join `tasks` unaliased out here and those references resolve to whichever
     * scope the database prefers. It happens to pick the inner one, so the
     * access check works today by shadowing rather than by construction: alias
     * either side later and the predicate silently starts correlating to the
     * wrong table, turning the check into a no-op. `event_task` leaves the
     * subquery the only `tasks` in scope.
     *
     * ⚠️ ONE ROW PER TASK, NEWEST WINS. These events repeat — reassigning a
     * task writes a second `assigned`, and the dev data has one task with two
     * of them an hour apart — so the raw rows draw the same title twice under
     * one heading, which reads as a bug rather than as history. Deduplicated
     * in PHP over a widened fetch rather than by GROUP BY: picking the newest
     * row per group needs either a window function or a self-join, and this
     * runs on MySQL and on SQLite.
     *
     * @param int $adminId
     * @param array<int, string> $events
     * @param int $limit
     * @return array<int, array<string, mixed>>
     */
    private function events(int $adminId, array $events, int $limit): array
    {
        // Memoised per request by TaskAccessService, as createdRecently() says.
        $spaceIds = app(TaskAccessService::class)->visibleSpaceIds($adminId);

        try {
            $rows = DB::table('alerts')
                ->join('tasks AS event_task', 'event_task.id', '=', 'alerts.task_id')
                // ⚠️ THE BOARD NAMED IS ONE THE READER CAN SEE. `alerts.space_id`
                // is the task's HOME ({@see TaskNotifier::record()}), and a task
                // reached through a board it was linked onto may be homed on a
                // private one. So: the home when it is theirs, else the first
                // board of theirs it is on — {@see Task::shownSpace()}, in SQL,
                // as {@see TaskDeadlineService} picks it. None left: no board.
                ->leftJoin('spaces', function ($join) use ($spaceIds): void {
                    $join->whereIn('spaces.id', $spaceIds)
                        ->where(function ($pick) use ($spaceIds): void {
                            $pick->whereColumn('spaces.id', 'event_task.space_id')
                                ->orWhere(function ($linked) use ($spaceIds): void {
                                    $linked->whereNotIn('event_task.space_id', $spaceIds)
                                        ->where('spaces.id', '=', function ($first) use ($spaceIds): void {
                                            $first->from('space_links AS shown')
                                                ->select('shown.space_id')
                                                ->whereColumn('shown.task_id', 'event_task.id')
                                                ->whereIn('shown.space_id', $spaceIds)
                                                ->orderBy('shown.space_id')
                                                ->limit(1);
                                        });
                                });
                        });
                })
                ->where('alerts.user_id', $adminId)
                ->whereIn('alerts.event', $events)
                ->whereNull('event_task.deleted_at')
                ->whereIn('event_task.id', Task::visibleTo($adminId)->select('tasks.id'))
                ->orderByDesc('alerts.created_at')
                ->orderByDesc('alerts.id')
                // ⚠️ WIDENED, because the dedupe below is what decides how many
                // survive: a reader whose last four notifications are all about
                // one task would otherwise get a card with one row on it. Four
                // times the cap is a bounded fetch of a few dozen rows, and a
                // card that comes up short is right — it means that is all
                // there was.
                ->limit($limit * 4)
                ->get([
                    'alerts.id AS alert_id',
                    'alerts.event',
                    'alerts.created_at',
                    'event_task.id AS task_id',
                    'event_task.title',
                    'event_task.completed_at',
                    // ⚠️ THE FOUR THE ROW'S MENU IS DRAWN FROM, and they are
                    // read off the TASK rather than off the notification: a
                    // notification says something happened, and the menu acts
                    // on what the task is NOW. `space_id` is what decides
                    // whether this reader may edit it — the card spans boards
                    // they hold different roles on — `type` chooses between
                    // "Mark complete" and the three outcomes of an approval,
                    // and `priority` is what the flyout ticks.
                    //
                    // ⚠️ THE BOARD'S id AND NOT `task_notifications.space_id`,
                    // which is only the board the notification was raised on.
                    // A task can be on several; the one that matters here is
                    // the one it belongs to.
                    'event_task.space_id',
                    'event_task.type',
                    'event_task.priority',
                    'spaces.name AS space_name',
                    // Off the TASK: a row whose board reads as none still has
                    // a workspace.
                    'event_task.tenant_id',
                ]);
        } catch (Throwable $e) {
            return [];
        }

        $seen = [];
        $found = [];

        foreach ($rows as $row) {
            $taskId = (int) $row->task_id;

            if (isset($seen[$taskId]) || count($found) >= $limit) {
                continue;
            }

            $seen[$taskId] = true;
            $found[] = self::eventRow($row, (string) $row->event, (int) $row->alert_id);
        }

        return $found;
    }

    /**
     * One row of a front-page event card, whatever it was read off.
     *
     * ⚠️ ONE SHAPER FOR TWO QUERIES, and it exists because ONE partial draws
     * both. {@see events()} reads `alerts`; {@see createdRecently()} reads
     * `tasks`; app.partials.home-event-row reads the ten keys below and its
     * docblock states the cost of a missing one — a row without `priority` is
     * a right-click menu that ticks nothing. Two copies of this list is how the
     * two come to disagree, silently, on whichever card was not being looked at.
     *
     * ⚠️ SO BOTH QUERIES PROJECT THE SAME COLUMN NAMES. That is what lets this
     * take the row rather than nine arguments, and it is the reason
     * `createdRecently()` aliases `made.id AS task_id` rather than selecting
     * `id`.
     *
     * ⚠️ `alert_id` IS NULLABLE AND IS NOT THE TASK. It used to be `id`, which
     * meant a notification's id on one card and would have meant a task's id on
     * the other — one key, two entities, and anything pooling these rows and
     * keying by it collides the day an alert id equals a task id.
     *
     * @param object $row Projected as: created_at, task_id, title,
     *        completed_at, space_id, type, priority, space_name.
     * @param string $event What happened — `assigned`, `mentioned`, `created`.
     * @param int|null $alertId The notification behind the row, where there is
     *        one. Null for a task somebody simply typed.
     * @return array<string, mixed>
     */
    private static function eventRow(object $row, string $event, ?int $alertId): array
    {
        return [
            'alert_id' => $alertId,
            'event' => $event,
            'created_at' => $row->created_at,
            'task_id' => (int) $row->task_id,
            'title' => (string) $row->title,
            'done' => $row->completed_at !== null,
            'space_name' => $row->space_name === null ? '' : (string) $row->space_name,
            'tenant_id' => (int) $row->tenant_id,
            // ⚠️ THE BOARD, SO THE VIEW CAN ASK WHO MAY EDIT IT. Named
            // `space_id` and not folded into a boolean here: whether a reader
            // may act is a question for TaskAccessService, which the controller
            // holds and this class deliberately does not.
            'space_id' => (int) $row->space_id,
            // ⚠️ NORMALISED THE WAY {@see \App\Models\Task::kind()} does,
            // because these rows never become models. A `type` this product does
            // not know — an older row, a hand-edited one — is a task, which is
            // the same answer the model gives and the one the menu is safe to
            // draw.
            'type' => in_array((string) $row->type, Task::TYPES, true)
                ? (string) $row->type
                : Task::TYPE_TASK,
            'priority' => $row->priority === null ? '' : (string) $row->priority,
        ];
    }

    /**
     * The words a mention was written in, per task.
     *
     * ⚠️ THE NEWEST COMMENT ON THAT TASK NAMING THIS READER. The notification
     * says a mention happened and where; it does not carry the sentence, and
     * a card that showed only "you were mentioned" would make the reader open
     * every row to find out whether it was about them.
     *
     * ⚠️ LIKE IS A PREFILTER, NOT THE ANSWER. Matching the literal substring
     * `<@18>` has no boundary problem a handle had — the closing `>` pins it,
     * so there is no equivalent of "@bobby" over-matching "@bob" — but the
     * LIKE still only narrows the rows; {@see TaskMentions::ids()} — one
     * vocabulary for what a mention is, and it is the parser's — decides which
     * of them actually named this reader, the same way it would for anybody
     * reading the rendered comment.
     *
     * @param array<int, int> $taskIds Already access-checked by the caller.
     * @param int $adminId
     * @return array<int, string> Task id => snippet.
     */
    private function snippetsFor(array $taskIds, int $adminId): array
    {
        $ids = array_values(array_unique(array_map('intval', $taskIds)));

        if ($ids === [] || $adminId <= 0) {
            return [];
        }

        // access-checked: $ids are task ids the caller has already read through
        // Task::visibleTo().
        $rows = DB::table('comments')
            ->whereIn('task_id', $ids)
            ->whereNull('deleted_at')
            // A personal note names nobody, whatever it says.
            ->whereNull('private_user_id')
            ->where('body', LikeSearch::operator(), '%<@' . $adminId . '>%')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get(['task_id', 'body']);

        $snippets = [];

        foreach ($rows as $row) {
            $body = (string) $row->body;

            // ⚠️ THE PARSER'S OWN ANSWER. ids() applies the same rule the
            // renderer would; the LIKE above only had to over-match, never
            // decide.
            if (!in_array($adminId, TaskMentions::ids($body), true)) {
                continue;
            }

            // First wins: the rows arrive newest first, and one per task is
            // what the card has room for.
            $snippets[(int) $row->task_id] ??= $body;
        }

        return $snippets;
    }

    /**
     * Open work assigned to this reader, as every card of work starts.
     *
     * ⚠️ APPROVALS ARE EXCLUDED, and that is what stops one task being drawn
     * three times. An overdue approval waiting on an unfinished blocker
     * satisfied needsYouNow(), approvals() AND blocked() at once — three rows
     * on one page carrying the same `data-task-id` and the same
     * `data-complete`, which web/completeToggle.ts answers by id: ticking one copy
     * left the others unticked and their cards' counts one too high.
     *
     * An approval has a card of its own because it is a different act — granted
     * or refused, not done — so it belongs in exactly that one.
     *
     * @param int $adminId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    private function mineOpen(int $adminId)
    {
        return Task::visibleTo($adminId)
            // ⚠️ A HELD TASK (snoozed or Someday) IS NOT ON THIS READER'S
            // LISTS — masthead counts, dates, every card below read this one
            // query. {@see Task::scopeNotHeldBy()}.
            ->notHeldBy($adminId, $this->today($adminId)->format('Y-m-d'))
            ->where('assigned_to', $adminId)
            ->whereNull('completed_at')
            ->where(function ($kind): void {
                // NULL is an ordinary task: `type` arrived after `tasks` did.
                $kind->whereNull('type')->orWhere('type', '!=', Task::TYPE_APPROVAL);
            });
    }

    /**
     * Does this task wait on work that is not finished?
     *
     * ⚠️ ONE PREDICATE, THREE CALLERS, and the sign is what differs. The two
     * date-driven cards want it FALSE and the blocked card wants it TRUE, which
     * is the whole reason they can be read side by side: every open task
     * assigned to this reader lands in exactly one of the three, so no row is
     * drawn twice.
     *
     * ⚠️ AND THAT IS NOT ONLY TIDINESS. Two rows for one task carry the same
     * `data-task-id` and the same `data-complete`; web/completeToggle.ts answers
     * by id and strikes through the copy that was clicked, so the other copy
     * sat there unticked with its card's count one too high.
     *
     * @param \Illuminate\Database\Query\Builder $query
     * @return void
     */
    private function whereBlocked($query): void
    {
        $query->from('dependencies')
            ->join('tasks AS blocker', 'blocker.id', '=', 'dependencies.blocker_task_id')
            ->whereColumn('dependencies.blocked_task_id', 'tasks.id')
            ->whereNull('blocker.completed_at')
            ->whereNull('blocker.deleted_at');
    }

    /**
     * The same query with anything waiting on somebody else taken out.
     *
     * ⚠️ FALLING BACK TO THE UNFILTERED QUERY, which is the right way round:
     * `task_dependencies` may not exist yet, and on an instance without it
     * nothing is blocked — so every task belongs in the date cards, which is
     * exactly what the unfiltered query returns. Dropping the blocked card
     * there is right; dropping every dated row would not be.
     *
     * @param \Illuminate\Database\Eloquent\Builder $query
     * @return \Illuminate\Database\Eloquent\Builder
     */
    private function unblocked($query)
    {
        if (!$this->dependencies->tableExists()) {
            return $query;
        }

        return $query->whereNotExists(fn ($blockers) => $this->whereBlocked($blockers));
    }

    /**
     * How many open tasks assigned to this reader fall on one side of a day.
     *
     * @param int $adminId
     * @param string $operator
     * @param string $day A 'Y-m-d' date.
     * @return int
     */
    private function dueCount(int $adminId, string $operator, string $day): int
    {
        return $this->mineOpen($adminId)
            ->whereNotNull('due_date')
            // A plain comparison for the reason needsYouNow() gives: DATE() on
            // an indexed DATE column is the same answer without the index.
            ->where('due_date', $operator, $day)
            ->count();
    }

    /**
     * Today, at midnight, on THIS READER'S clock.
     *
     * One place, so every card on the page agrees about where the day begins —
     * a card that computed its own could put a task in "late" while the one
     * beside it called the same task "today". Was `Carbon::now()->startOfDay()`
     * — the PROCESS clock — until the masthead started disagreeing with the
     * row beside it, which reads `late`/`urgency` off `HostClock` already
     * ({@see \App\Services\HomeScreen}); see
     * dev-docs/2026-09-02-pijuapp-time-zones.md.
     *
     * ⚠️ `due_date` IS A DATE COLUMN, NEVER A ZONE-CARRYING INSTANT — every
     * caller here narrows this to `->format('Y-m-d')` before comparing it,
     * which is the reader's CALENDAR DAY and correct in any zone this Carbon
     * happens to carry. A caller comparing against `completed_at`
     * (`timestamptz`) instead — {@see doneThisWeek()}, {@see spaceCounts()}
     * — must convert to UTC first: this object's own zone is the reader's,
     * and binding it (or a string formatted from it) as-is would hand
     * Postgres a reader-local wall clock and no offset to place it by — see
     * AGENTS.md's cardinal rule, `timestamptz` yes, `date` never.
     *
     * @param int $adminId
     * @return Carbon
     */
    private function today(int $adminId): Carbon
    {
        return Carbon::instance(app(HostClock::class)->nowFor($adminId))->startOfDay();
    }

    /**
     * How each of a reader's boards is doing, and who is carrying it.
     *
     * ⚠️ THE ONLY CARD ON THIS PAGE THAT IS ABOUT A BOARD RATHER THAN A READER.
     * Everything else here answers "what is waiting on me"; this answers "how
     * is Gala doing", which was a question you could only settle by opening the
     * board and counting. {@see HomeSpaceCards} decides WHICH boards; this says
     * what is true of them.
     *
     * ⚠️ SCOPED LIKE EVERYTHING ELSE IN THIS CLASS. An earlier form took an id
     * and trusted a comment saying the front page was its only caller — a claim
     * nothing enforced on a public method, over a query that hands back a
     * board's name and the names of everyone assigned on it. The reader's id is
     * a parameter now and `visibleTo` is the check, which is what the class
     * docblock has always promised.
     *
     * ⚠️ AND IT TAKES EVERY BOARD AT ONCE. Asked one at a time this was three
     * queries per card and twelve for a full page — the exact cost
     * {@see withCounts()} exists to avoid two hundred lines up. The cap is four
     * cards, so the whole answer is three round trips whatever the reader has.
     *
     * ⚠️ NOT SCOPED TO THE READER'S OWN WORK, deliberately. A board's open
     * count that quietly meant "mine on this board" would disagree with the
     * strip of boards two inches above it, which counts the whole board — and
     * "who is carrying it" is unanswerable from one person's rows.
     *
     * @param int $adminId
     * @param array<int, int> $spaceIds
     * @param int $members How many people to name before the rest become "and
     *        others". Four fits the card without scrolling.
     * @return array<int, array{space: Space, open: int, late: int,
     *         soon: int, done_week: int, unassigned: int, members: array<int,
     *         array{id: int, name: string, open: int}>, others: int}> Keyed by
     *         space id, and missing any board this reader may not see — which
     *         is a card that draws nothing rather than a page that fails.
     */
    public function spaceOverviews(int $adminId, array $spaceIds, int $members = 4): array
    {
        $spaceIds = array_values(array_unique(array_map('intval', $spaceIds)));

        if ($spaceIds === []) {
            return [];
        }

        try {
            $spaces = Space::visibleTo($adminId)
                ->whereIn('id', $spaceIds)
                ->get()
                ->keyBy(fn (Space $space): int => (int) $space->id);
        } catch (Throwable $e) {
            return [];
        }

        if ($spaces->isEmpty()) {
            return [];
        }

        $found = $spaces->keys()->map(static fn ($id): int => (int) $id)->all();
        $blank = [
            'open' => 0,
            'late' => 0,
            'soon' => 0,
            'done_week' => 0,
            'unassigned' => 0,
            'members' => [],
            'others' => 0,
        ];

        try {
            $counts = $this->spaceCounts($found, $adminId);
            // A caller after the figures alone (`$members` of 0) never reads who carries the work.
            $load = $members === 0 ? [] : $this->spaceLoad($found, $members);
        } catch (Throwable $e) {
            // Boards whose numbers would not come are still boards worth
            // naming: each card draws its heading and says nothing else.
            $counts = [];
            $load = [];
        }

        $cards = [];

        foreach ($found as $spaceId) {
            $cards[$spaceId] = array_merge(
                ['space' => $spaces->get($spaceId)],
                $blank,
                $counts[$spaceId] ?? [],
                $load[$spaceId] ?? []
            );
        }

        return $cards;
    }

    /**
     * The four numbers each space card states.
     *
     * ⚠️ ONE QUERY FOR EVERY BOARD ON THE PAGE. They are four `SUM(CASE ...)`
     * over one join, grouped by board — asked per board this was four round
     * trips for a reader with four cards, and the four numbers were never
     * anything but four sums over the same rows.
     *
     * ⚠️ AND `done_week` COUNTS COMPLETIONS, NOT DUE DATES, so it is the one
     * number here a board can improve by finishing something rather than by
     * letting a deadline pass.
     *
     * @param array<int, int> $spaceIds
     * @param int $adminId The reader whose overview this is — see
     *        {@see self::today()}'s own note on why `late_count`/`soon_count`
     *        stay `Y-m-d` but `done_count` converts to UTC.
     * @return array<int, array{open: int, late: int, soon: int, done_week: int}>
     *         Keyed by space id; a board with no rows at all is absent.
     */
    private function spaceCounts(array $spaceIds, int $adminId): array
    {
        $today = $this->today($adminId);

        // access-checked: the ids reach here through spaceOverviews(), which
        // has already run them through Space::visibleTo().
        $rows = DB::table('space_links')
            ->join('tasks', 'tasks.id', '=', 'space_links.task_id')
            ->whereIn('space_links.space_id', $spaceIds)
            ->where('space_links.is_listed', true)
            ->whereNull('tasks.deleted_at')
            ->groupBy('space_links.space_id')
            ->select('space_links.space_id')
            ->selectRaw('SUM(CASE WHEN tasks.completed_at IS NULL THEN 1 ELSE 0 END) AS open_count')
            ->selectRaw(
                'SUM(CASE WHEN tasks.completed_at IS NULL AND tasks.due_date IS NOT NULL'
                . ' AND tasks.due_date < ? THEN 1 ELSE 0 END) AS late_count',
                [$today->format('Y-m-d')]
            )
            ->selectRaw(
                'SUM(CASE WHEN tasks.completed_at IS NULL AND tasks.due_date IS NOT NULL'
                . ' AND tasks.due_date >= ? AND tasks.due_date <= ? THEN 1 ELSE 0 END) AS soon_count',
                [$today->format('Y-m-d'), $today->copy()->addDays(7)->format('Y-m-d')]
            )
            ->selectRaw(
                'SUM(CASE WHEN tasks.completed_at IS NOT NULL AND tasks.completed_at >= ?'
                . ' THEN 1 ELSE 0 END) AS done_count',
                // ⚠️ `->utc()` BEFORE THE STRING — `completed_at` is
                // `timestamptz`; a bare 'Y-m-d H:i:s' cut from a reader-zone
                // Carbon is a wall clock with no offset, and the `pgsql`
                // connection (no `timezone` of its own) reads it back as
                // UTC. Converting first makes the literal an honest UTC
                // instant instead. late_count/soon_count above stay
                // `Y-m-d` on purpose — `due_date` is a DATE column and must
                // never take this conversion.
                [$today->copy()->subDays(6)->utc()->format('Y-m-d H:i:s')]
            )
            ->get();

        $counts = [];

        foreach ($rows as $row) {
            $counts[(int) $row->space_id] = [
                'open' => (int) ($row->open_count ?? 0),
                'late' => (int) ($row->late_count ?? 0),
                'soon' => (int) ($row->soon_count ?? 0),
                'done_week' => (int) ($row->done_count ?? 0),
            ];
        }

        return $counts;
    }

    /**
     * Who has the open work on each board.
     *
     * ⚠️ UNASSIGNED IS A ROW, NOT A GAP. A board where nine tasks belong to
     * nobody is the single most useful thing this card can say, and leaving it
     * out of the tally would make the named shares add up to less than the open
     * count with no explanation on screen.
     *
     * ⚠️ ONE QUERY FOR EVERY BOARD, AND ONLY THE ROWS THAT ARE DRAWN. The group
     * is (board, assignee); `ROW_NUMBER()` then ranks the people within each
     * board and the outer query keeps the first `$members` of them. Slicing in
     * PHP instead meant a board with two hundred assignees sent two hundred
     * rows over the wire to draw four.
     *
     * ⚠️ AND "and 3 others" SURVIVES THE CUT, which is the whole reason the
     * count is a window function rather than a second query: it is a count of
     * the PEOPLE who did not make the list, so the rows that were dropped still
     * have to be counted before they go. `SUM(...) OVER (PARTITION BY ...)`
     * runs after the grouping, so it counts groups — one per person.
     *
     * ⚠️ THE UNASSIGNED ROW IS NEVER RANKED OUT. `assigned_to IS NULL` sorts
     * last inside the window (it is 0/1 in both engines), so nobody's work can
     * take one of the named slots, and the outer filter keeps that row whatever
     * its rank. Without it a board where most work belongs to nobody would show
     * "Nobody yet" and drop a real person to make room for it.
     *
     * Window functions: MySQL 8.0 and SQLite 3.25+, both well below what this
     * application runs on.
     *
     * @param array<int, int> $spaceIds
     * @param int $members
     * @return array<int, array{unassigned: int, members: array<int, array{
     *         id: int, name: string, open: int}>, others: int}> Keyed by space
     *         id; a board with nothing open is absent.
     */
    private function spaceLoad(array $spaceIds, int $members): array
    {
        $keep = max(0, $members);

        // access-checked: as spaceCounts() above. Reads names and counts, never
        // a task's title.
        // ⚠️ NO JOIN TO THE HOST'S PEOPLE. This used to left-join `admins` and
        // carry `full_name` and `username` through the grouping purely to LABEL
        // the rows — the counts and the window ranking are entirely about
        // `assigned_to`, and both name columns were functionally dependent on
        // it, so grouping by them said nothing. The names are resolved once,
        // afterwards, from the handful of ids that survive the cut.
        $ranked = DB::table('space_links')
            ->join('tasks', 'tasks.id', '=', 'space_links.task_id')
            ->whereIn('space_links.space_id', $spaceIds)
            ->where('space_links.is_listed', true)
            ->whereNull('tasks.completed_at')
            ->whereNull('tasks.deleted_at')
            ->groupBy('space_links.space_id', 'tasks.assigned_to')
            ->select('space_links.space_id', 'tasks.assigned_to')
            ->selectRaw('COUNT(*) AS open_count')
            // ⚠️ THE ORDER INSIDE THE WINDOW IS THE ORDER ON THE CARD, and the
            // `IS NULL` term is what keeps nobody's work out of the named
            // slots. `assigned_to` breaks a tie so two people on the same count
            // do not swap places between two loads of the same page.
            ->selectRaw(
                'ROW_NUMBER() OVER (PARTITION BY space_links.space_id'
                . ' ORDER BY (tasks.assigned_to IS NULL), COUNT(*) DESC, tasks.assigned_to) AS rank_in_space'
            )
            ->selectRaw(
                'SUM(CASE WHEN tasks.assigned_to IS NULL THEN 0 ELSE 1 END)'
                . ' OVER (PARTITION BY space_links.space_id) AS people'
            );

        $rows = DB::query()
            ->fromSub($ranked, 'load')
            ->where(function ($query) use ($keep): void {
                // The unassigned row is kept whatever it ranked, and it is
                // ranked last by the window above — see the docblock.
                $query->where('rank_in_space', '<=', $keep)
                    ->orWhereNull('assigned_to');
            })
            ->orderBy('space_id')
            ->orderBy('rank_in_space')
            ->get();

        // ⚠️ RESOLVED AFTER THE CUT, not before: the query has already dropped
        // everybody past `$keep` per board, so this names only the people who
        // are actually drawn — a handful, in one round trip.
        $named = app(HostDirectory::class)->users(array_values(array_unique(array_filter(
            array_map(static fn ($row): ?int => $row->assigned_to === null ? null : (int) $row->assigned_to, $rows->all()),
            static fn (?int $id): bool => $id !== null
        ))));

        $load = [];

        foreach ($rows as $row) {
            $spaceId = (int) $row->space_id;

            if (!isset($load[$spaceId])) {
                $load[$spaceId] = [
                    'unassigned' => 0,
                    'members' => [],
                    // ⚠️ HOW MANY PEOPLE, NOT HOW MANY TASKS. "and 3 others"
                    // answers "is this list the whole team"; a task count there
                    // would read as a fifth share and break the bar arithmetic
                    // above it. Trimmed to what was actually dropped once the
                    // kept rows are known.
                    'others' => (int) $row->people,
                ];
            }

            if ($row->assigned_to === null) {
                $load[$spaceId]['unassigned'] += (int) $row->open_count;
                continue;
            }

            $load[$spaceId]['members'][] = [
                'id' => (int) $row->assigned_to,
                // An assignment whose admin row is gone still counts as
                // somebody's: the number is the fact, the name is the label.
                // The directory omits an id it cannot resolve, which is what
                // makes the em dash the same answer it was before.
                'name' => ($named[(int) $row->assigned_to]['name'] ?? '') ?: '—',
                'open' => (int) $row->open_count,
            ];
        }

        foreach ($load as $spaceId => $card) {
            $load[$spaceId]['others'] = max(0, $card['others'] - count($card['members']));
        }

        return $load;
    }
}
