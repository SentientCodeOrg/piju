<?php

namespace App\Services;

use App\Models\Task;
use App\Models\Dependency;
use App\Models\SpaceMember;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * What has to finish before what.
 *
 * ⚠️ A LINK IS NOT A LOCK. A blocked task can still be completed — the product
 * says so on the row and asks before it happens, and refuses nothing. That is
 * deliberate: a rule enforced on `/complete` makes a stale blocker into work
 * nobody can close, and there are four ways to close a task (the tick box, the
 * drawer, a drag into a done section, a bulk action), each of which would have
 * to grow the same refusal and the same "yes, anyway" escape. A dependency
 * describes the plan; it does not administer it.
 *
 * ⚠️ ONE BOARD. Same rule as sections, labels and custom fields — a dependency
 * is part of how one board plans its work. Across boards the link would be
 * visible from one side and not the other, and a blocker on a private board
 * would state, by existing, that a task the reader cannot open is in their way.
 *
 * ⚠️ A LINK OUTLIVES A DELETE, because a delete here is a soft one. Nothing
 * reads a link into a deleted task — openBlockersFor() joins `tasks` and
 * filters `deleted_at`, linksFor() reads through relations the SoftDeletes
 * scope covers — so the rows simply wait, and a task restored from the bin
 * comes back with its blockers and its dependents intact. They are swept for
 * good by TaskPurgeService::purgeTaskIds(), from both ends, when the retention
 * window closes.
 *
 * ⚠️ THE CYCLE CHECK IS THE ONE THING THIS CLASS CANNOT GET WRONG. A ring is
 * work that can never start: every task in it is blocked, none can be finished
 * to release the others, and no screen can render it — it would have to draw a
 * chain with no beginning. Checked on the way IN, on every link, from the
 * proposed blocker upwards.
 *
 * @package App\Services
 */
class TaskDependencyService
{
    /**
     * How many blockers, or dependents, one task may have.
     *
     * ⚠️ A BOUND, NOT A GUESS. Every completion walks a task's dependents to
     * see what it releases and every drawer draws both lists; this is here so
     * one task cannot become a fan-out nothing can render or traverse. Well
     * above anything a reader draws by hand.
     */
    public const MAX_LINKS = 50;

    /**
     * How far the cycle check walks before it gives up and refuses.
     *
     * ⚠️ IT REFUSES RATHER THAN ALLOWING. A chain longer than this is beyond
     * what the walk will confirm is safe, and "we could not prove this is not a
     * ring" has to mean no — the alternative is a ring nobody can undo.
     */
    public const MAX_WALK = 1000;

    /**
     * Whether `task_dependencies` exists, once this instance has asked.
     *
     * @var bool|null
     */
    private ?bool $tableIsThere = null;

    /**
     * @param TaskAccessService $access
     * @param TaskEventRecorder $events
     * @param TaskNotifier $notifier
     */
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskEventRecorder $events,
        private readonly TaskNotifier $notifier
    ) {
    }

    /**
     * "This one waits for that one."
     *
     * ⚠️ IDEMPOTENT. A link that is already there is not an error — two people
     * drawing the same one, or one person double-clicking, both mean the same
     * thing and the answer is the link. The unique index is what makes that
     * true under a race; the lookup below is only the polite path.
     *
     * ⚠️ NOT `client_token`-IDEMPOTENT, DELIBERATELY, though
     * `task_dependencies.client_token` and `uniq_task_dependencies_client_token`
     * exist (Phase 2b of dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md).
     * That migration's own docblock argues the pair `(blocker_task_id,
     * blocked_task_id)` cannot tell "I already sent this and got no answer"
     * apart from "somebody else already linked these two tasks" — but this
     * method does not need to tell them apart, because it already answers both
     * the same way: the ⚠️ two lines up is not a description of a special case,
     * it is the whole rule, unconditional on who asked. The identity of a
     * dependency-create request IS the edge — there is no way to mean "a
     * SECOND, DIFFERENT link between these same two tasks" — so the pre-insert
     * lookup and the `catch (QueryException)` re-lookup four lines down
     * already give a retry of THIS create exactly the answer a `client_token`
     * lookup would: the same row, every time, whoever is asking and however
     * many times they ask. A second mechanism keyed on a column nothing here
     * reads would do nothing a working one does not already do — see
     * {@see \SentientOS\Tests\Tasks\TaskDependencyTest::test_drawing_the_same_link_twice_is_not_an_error()},
     * which already pins this without any token in sight. Neither the request
     * nor the controller accepts `client_token` for the same reason: offering
     * a field with no effect would tell a client its retry is protected by
     * something it is not.
     *
     * @param Task $blocked The task that waits.
     * @param Task $blocker The task that must finish first.
     * @param int $actorId
     * @return Dependency
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function link(Task $blocked, Task $blocker, int $actorId): Dependency
    {
        $this->assertCanEditTask($blocked, $actorId);

        // ⚠️ THE SAME GUARD EVERY OTHER METHOD OPENS WITH, and the two write
        // paths were the only ones without it — so the one window it exists for
        // was exactly the window in which they fataled. A reader whose drawer
        // rendered an empty panel (because linksFor() degraded quietly) would
        // add a blocker and get a 500. A refusal, not a silence: see the
        // factory.
        if (!$this->tableExists()) {
            throw TaskRuleViolation::dependenciesUnavailable();
        }

        if ((int) $blocked->id === (int) $blocker->id) {
            throw TaskRuleViolation::dependsOnItself();
        }

        // ⚠️ THEY MUST SHARE A BOARD, not have the same `space_id`. Both can
        // be on several now, and the rule this expresses is unchanged: a
        // dependency is part of how ONE board plans its work, and a blocker
        // nobody on the waiting task's boards can open would state, by
        // existing, that something they cannot see is in their way.
        $shared = array_intersect(
            $this->access->taskSpaceIds((int) $blocked->id, (int) $blocked->space_id),
            $this->access->taskSpaceIds((int) $blocker->id, (int) $blocker->space_id)
        );

        if ($shared === []) {
            throw TaskRuleViolation::dependencyCrossesBoards();
        }

        $existing = Dependency::query()
            ->where('blocked_task_id', $blocked->id)
            ->where('blocker_task_id', $blocker->id)
            ->first();

        if ($existing !== null) {
            return $existing;
        }

        // ⚠️ THE WALK STARTS AT THE BLOCKER AND LOOKS FOR THE BLOCKED ONE, not
        // the other way round. "A waits for B" closes a ring exactly when B
        // already waits — directly or through any chain — for A. Walking from A
        // instead answers a different and harmless question: whether A already
        // waits for B, which is a link that is merely redundant.
        //
        // ⚠️ AND BEFORE THE COUNTS, because a ring is the refusal that matters
        // and a reader who hit both should be told about that one.
        if ($this->reaches($blocker, (int) $blocked->id)) {
            throw TaskRuleViolation::dependencyWouldCycle();
        }

        $this->assertRoom($blocked, $blocker);

        try {
            $link = Dependency::create([
                'blocked_task_id' => $blocked->id,
                'blocker_task_id' => $blocker->id,
                'created_by' => $actorId,
                'created_at' => now(),
            ]);
        } catch (QueryException $e) {
            // ⚠️ THE INDEX IS THE GUARD, and this is the other side of it. Two
            // requests arriving at the same moment both found nothing above;
            // `uniq_task_dependency` breaks the tie, and the loser reads the
            // winner's row back rather than failing an act that, as far as
            // anybody outside can tell, worked.
            $link = Dependency::query()
                ->where('blocked_task_id', $blocked->id)
                ->where('blocker_task_id', $blocker->id)
                ->first();

            if ($link === null) {
                throw $e;
            }

            return $link;
        }

        $this->announce($blocked, $blocker, $actorId, true);

        return $link;
    }

    /**
     * Cut a link.
     *
     * ⚠️ SILENT WHERE THERE IS NOTHING TO CUT, for the reason link() is silent
     * where there is already one: the reader asked for a state, and the state
     * is what they get.
     *
     * @param Task $blocked
     * @param Task $blocker
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    public function unlink(Task $blocked, Task $blocker, int $actorId): void
    {
        $this->assertCanEditTask($blocked, $actorId);

        // Silent here, unlike link(): the reader asked for a state with no link
        // in it, and with no table there is no link. See the docblock.
        if (!$this->tableExists()) {
            return;
        }

        $cut = Dependency::query()
            ->where('blocked_task_id', $blocked->id)
            ->where('blocker_task_id', $blocker->id)
            ->delete();

        if ($cut === 0) {
            return;
        }

        $this->announce($blocked, $blocker, $actorId, false);
    }

    /**
     * Which of a task's blockers are still open.
     *
     * ⚠️ THE QUESTION EVERY SCREEN ASKS, and the reason it is here rather than
     * in each of them: "is this blocked" is not "does this have blockers" — a
     * task whose blockers are all finished is not blocked, and drawing it as
     * such is the fastest way to teach people to ignore the marker.
     *
     * @param int $taskId
     * @return array<int, int> Task ids, open blockers only.
     */
    public function openBlockerIds(int $taskId): array
    {
        return $this->openBlockersFor([$taskId])[$taskId] ?? [];
    }

    /**
     * The same question for a whole screen, in one query.
     *
     * ⚠️ ONE QUERY FOR THE PAGE. A list draws two hundred rows and every one of
     * them asks "am I blocked"; asked per row that is two hundred round trips
     * to render a lock icon.
     *
     * @param array<int, int> $taskIds
     * @return array<int, array<int, int>> Task id => open blocker ids. Tasks
     *         with none are absent, so `isset()` is the test.
     */
    public function openBlockersFor(array $taskIds): array
    {
        $ids = array_values(array_unique(array_map('intval', $taskIds)));

        if ($ids === [] || !$this->tableExists()) {
            return [];
        }

        // access-checked: keyed by task ids the caller has already read, and
        // the join reads only whether the blocker is finished — never its
        // title, which is what a caller without access must not learn.
        $rows = DB::table('dependencies')
            ->join('tasks', 'tasks.id', '=', 'dependencies.blocker_task_id')
            ->whereIn('dependencies.blocked_task_id', $ids)
            ->whereNull('tasks.completed_at')
            ->whereNull('tasks.deleted_at')
            ->get(['dependencies.blocked_task_id', 'dependencies.blocker_task_id']);

        $open = [];

        foreach ($rows as $row) {
            $open[(int) $row->blocked_task_id][] = (int) $row->blocker_task_id;
        }

        return $open;
    }

    /**
     * Every link with at least one end among these tasks, in one query.
     *
     * ⚠️ EITHER END, NOT BOTH, AND THAT IS THE WHOLE POINT. A chart has to say
     * something about a link running off the edge of it — to a task on another
     * board, or to one whose dates put it outside the window — and it cannot
     * say it if the query only returned edges with both ends on screen. What
     * comes back is split by the caller: an edge with both ends drawn is an
     * arrow, an edge with one is a number on a bar. {@see \App\Services\GanttLinks}.
     *
     * ⚠️ ONE QUERY FOR THE PAGE, the same rule {@see self::openBlockersFor()}
     * states: a chart draws two hundred bars and asking each one what it points
     * at is two hundred round trips to draw some arrows.
     *
     * ⚠️ AND IT SAYS NOTHING ABOUT THE FAR END. Only the two ids come back —
     * never a title, never a date. A caller may hold an id for a task on a
     * board it cannot read, and every one of those becomes a COUNT rather than
     * anything with words in it.
     *
     * ⚠️ FINISHED BLOCKERS ARE INCLUDED HERE, unlike openBlockersFor(). A
     * finished blocker is still part of the plan — it says why this task is
     * where it is — and a chart that dropped the arrow the moment somebody
     * ticked the box would erase the shape of the project as it was delivered.
     * Whether an end is done is the caller's to draw.
     *
     * @param array<int, int> $taskIds
     * @return array<int, array{blocker: int, blocked: int}>
     */
    public function linksAmong(array $taskIds): array
    {
        $ids = array_values(array_unique(array_map('intval', $taskIds)));

        if ($ids === [] || !$this->tableExists()) {
            return [];
        }

        // access-checked: keyed by task ids the caller has already read through
        // the visibility scope, and nothing but ids is selected — see above.
        $rows = DB::table('dependencies')
            ->where(function ($query) use ($ids): void {
                $query->whereIn('blocker_task_id', $ids)
                    ->orWhereIn('blocked_task_id', $ids);
            })
            ->orderBy('id')
            ->get(['blocker_task_id', 'blocked_task_id']);

        return $rows->map(static fn ($row): array => [
            'blocker' => (int) $row->blocker_task_id,
            'blocked' => (int) $row->blocked_task_id,
        ])->all();
    }

    /**
     * Both ends of a task's links, as the drawer draws them.
     *
     * ⚠️ HERE RATHER THAN IN THE CONTROLLER, and the table guard is why. The
     * drawer payload is built on every open, and between a deploy and its
     * `migrate` there is no `task_dependencies` — a panel that 500s because a
     * feature has not arrived yet is worse than one that does not show it.
     *
     * ⚠️ `open` IS THE FACT THAT MATTERS. A blocker that is finished is still
     * part of the plan — it says why this task is where it is — but it is not
     * in the way, and a drawer that drew both alike would teach readers to
     * ignore the marker.
     *
     * @param Task $task
     * @return array{blocked_by: array<int, array<string, mixed>>, blocking: array<int, array<string, mixed>>}
     */
    public function linksFor(Task $task): array
    {
        if (!$this->tableExists()) {
            return ['blocked_by' => [], 'blocking' => []];
        }

        $shape = static fn (Task $other): array => [
            'id' => (int) $other->id,
            'title' => (string) $other->title,
            'open' => $other->completed_at === null,
        ];

        return [
            'blocked_by' => $task->blockedBy()
                ->orderBy('tasks.id')
                ->get(['tasks.id', 'tasks.title', 'tasks.completed_at'])
                ->map($shape)
                ->all(),
            'blocking' => $task->blocking()
                ->orderBy('tasks.id')
                ->get(['tasks.id', 'tasks.title', 'tasks.completed_at'])
                ->map($shape)
                ->all(),
        ];
    }

    /**
     * A task was finished: tell whoever was waiting for it.
     *
     * ⚠️ ONLY WHERE IT WAS THE LAST ONE. "Ready to start" is a claim, and a
     * task still held up by two other blockers is not ready — a notification
     * that fires per blocker would be three messages for one piece of work, two
     * of them false.
     *
     * ⚠️ IT NEVER THROWS. This runs from inside completing a task, and a
     * notification that could not be sent must not undo a completion that has
     * already happened.
     *
     * @param Task $blocker The task that has just been completed.
     * @param int $actorId
     * @return array<int, int> The tasks this released, for the caller to report.
     */
    public function released(Task $blocker, int $actorId): array
    {
        if (!$this->tableExists()) {
            return [];
        }

        try {
            $waiting = Dependency::query()
                ->where('blocker_task_id', $blocker->id)
                ->pluck('blocked_task_id')
                ->map(fn ($id): int => (int) $id)
                ->all();

            if ($waiting === []) {
                return [];
            }

            $stillBlocked = $this->openBlockersFor($waiting);
            $freed = [];

            foreach ($waiting as $taskId) {
                if (isset($stillBlocked[$taskId])) {
                    continue;
                }

                // access-checked: $taskId came out of task_dependencies, whose
                // rows the product refuses to write across boards — so it is a
                // task on the SAME board as the one just completed, and the
                // caller asserted that board. The notifier re-checks each
                // recipient's own access before it tells anybody anything.
                $task = Task::find($taskId);

                if ($task === null || $task->completed_at !== null) {
                    continue;
                }

                $freed[] = $taskId;
                $this->notifier->unblocked($task, $blocker, $actorId);
            }

            return $freed;
        } catch (\Throwable $e) {
            // See the docblock: a completion that already happened must not be
            // undone by a message that could not be sent.
            return [];
        }
    }

    /**
     * The tasks that wait for this one directly, and only directly.
     *
     * ⚠️ WHAT A SCREEN HAS TO REDRAW when this task is ticked off or reopened.
     * Completing it changes the open-blocker count of exactly these rows, by
     * exactly one each — so a client holding the list can adjust their chips
     * without asking the server what every count now is, and without leaving
     * them saying what they said when the page was rendered. The transitive set
     * {@see self::dependentIds()} returns is the wrong answer here: a task two
     * links away is not released by this one and its count does not move.
     *
     * @param int $taskId
     * @return array<int, int>
     */
    public function directDependentIds(int $taskId): array
    {
        if (!$this->tableExists()) {
            return [];
        }

        // access-checked: keyed on a task the caller has already asserted, and
        // the product refuses a link across boards — so these are ids on that
        // same board. Only ids are read, never a title.
        return DB::table('dependencies')
            ->where('blocker_task_id', $taskId)
            ->pluck('blocked_task_id')
            ->map(fn ($id): int => (int) $id)
            ->all();
    }

    /**
     * Everything that waits for this task, directly or through any chain.
     *
     * ⚠️ WHAT A PICKER HAS TO EXCLUDE. Adding "A waits for B" closes a ring
     * exactly when B is already downstream of A — so these are precisely the
     * tasks A may not be told to wait for, and offering one is offering a
     * choice the server will refuse.
     *
     * ⚠️ ONE QUERY PER LEVEL, bounded like {@see self::reaches()} — AND IT
     * REFUSES ON THE SAME TERMS. It used to stop at the bound and hand back
     * whatever it had walked so far, which is the one answer this method must
     * not give: a partial exclusion set is a picker offering the very tasks
     * link() will refuse, in an endpoint whose whole contract is that it never
     * does. "We could not prove this is safe to offer" has to mean no, exactly
     * as it does one method down.
     *
     * @param int $taskId
     * @return array<int, int> Task ids, not including the task itself.
     * @throws TaskRuleViolation When the chain is longer than the walk will confirm.
     */
    public function dependentIds(int $taskId): array
    {
        if (!$this->tableExists()) {
            return [];
        }

        $frontier = [$taskId];
        $seen = [];
        $steps = 0;

        while ($frontier !== []) {
            if ($steps++ > self::MAX_WALK) {
                // See MAX_WALK: unproven is refused, never allowed.
                throw TaskRuleViolation::dependencyWouldCycle();
            }

            // access-checked: as reaches() — every id descends from a task on
            // the board the caller asserted, and links cannot cross one.
            $next = DB::table('dependencies')
                ->whereIn('blocker_task_id', $frontier)
                ->pluck('blocked_task_id')
                ->map(fn ($id): int => (int) $id)
                ->all();

            $frontier = [];

            foreach ($next as $id) {
                if ($id === $taskId || isset($seen[$id])) {
                    continue;
                }

                $seen[$id] = true;
                $frontier[] = $id;
            }
        }

        return array_map('intval', array_keys($seen));
    }

    /**
     * Copy the links among a set of tasks onto their copies.
     *
     * ⚠️ ONLY WHERE BOTH ENDS WERE COPIED. A link from a copied task to one
     * OUTSIDE the set would have to point at the original — so a duplicated
     * section would arrive blocked by live work nobody asked it to wait for,
     * and on another board it could not point anywhere at all. What travels is
     * the shape of the plan inside what was copied.
     *
     * ⚠️ NO CYCLE CHECK, and it needs none: the source graph is acyclic —
     * {@see self::link()} is the only way to write one and it refuses rings —
     * and an isomorphic copy of an acyclic graph is acyclic. Re-checking per
     * link would be one walk per edge inside the caller's transaction.
     *
     * ⚠️ NO EVENTS EITHER. The copies have no history to write this into; the
     * act being recorded is the duplicate, on the section.
     *
     * @param array<int, int> $map Source task id => copy task id.
     * @param int $actorId
     * @return int Links written.
     */
    public function copyWithin(array $map, int $actorId): int
    {
        if ($map === [] || !$this->tableExists()) {
            return 0;
        }

        $sourceIds = array_keys($map);

        // access-checked: every id is a task the caller has just copied, which
        // it asserted the right to read.
        $links = DB::table('dependencies')
            ->whereIn('blocker_task_id', $sourceIds)
            ->whereIn('blocked_task_id', $sourceIds)
            ->get(['blocker_task_id', 'blocked_task_id']);

        // ⚠️ ONE TIMESTAMP FOR THE WHOLE COPY, taken once. These rows are one
        // act, so they should carry one moment — and `now()` inside the loop
        // built a fresh Carbon per link, which on a 5000-task duplicate is
        // thousands of objects to arrive at the same second.
        $at = now();
        $rows = [];

        foreach ($links as $link) {
            $rows[] = [
                'blocker_task_id' => $map[(int) $link->blocker_task_id],
                'blocked_task_id' => $map[(int) $link->blocked_task_id],
                'created_by' => $actorId,
                'created_at' => $at,
            ];
        }

        if ($rows === []) {
            return 0;
        }

        // ⚠️ CHUNKED. TaskTree::MAX_NODES is 5000, so a dense section can
        // produce thousands of links, and one statement carrying all of them is
        // a packet the server may refuse outright — a limit that depends on the
        // instance's `max_allowed_packet` rather than on anything this code can
        // see. Chunking makes the write independent of that.
        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('dependencies')->insert($chunk);
        }

        return count($rows);
    }

    /**
     * Whether the table is there at all.
     *
     * ⚠️ NOT DEFENSIVENESS FOR ITS OWN SAKE, and the purge service states the
     * same reason: the three instances do not run the same migrations at the
     * same moment, so between a deploy and its `migrate` every DELETE of a task
     * would fatal on a table that is not there yet — and deleting a task is not
     * a thing that may stop working because a feature has not arrived.
     *
     * ⚠️ It matters in the SUITE too, and that is where it was found: dozens of
     * fixtures build `tasks` from a short list of migrations, and the cascade
     * runs on every one of their deletes.
     *
     * Memoised per instance: `delete()` on a subtree asks once, not per id.
     *
     * ⚠️ PUBLIC, because a caller building its OWN dependency predicate has to
     * ask the same question first. {@see OverviewDigest::unblocked()} splits
     * one page's tasks into "waiting" and "not waiting" with a whereExists of
     * its own — it cannot go through the methods here, which answer about ids
     * this service has already been handed — and on an instance without the
     * table the honest answer is that nothing is blocked.
     *
     * @return bool
     */
    public function tableExists(): bool
    {
        if ($this->tableIsThere === null) {
            $this->tableIsThere = Schema::hasTable('dependencies');
        }

        return $this->tableIsThere;
    }

    /**
     * Whether following `$from`'s blockers ever arrives at `$target`.
     *
     * ⚠️ THE WALK GOES UP, from the proposed BLOCKER towards the things IT
     * already waits for. Adding "A waits for B" makes a ring exactly when B
     * already waits — directly or through any chain — for A, so the walk starts
     * at B and looks for A.
     *
     * ⚠️ Iterative and bounded, like every other walk in this product: depth is
     * capped on write, but a ring can still exist in data — a bad import, a
     * hand-edited row — and a recursive walk over one is a hung request rather
     * than a wrong answer.
     *
     * @param Task $from
     * @param int $target
     * @return bool
     * @throws TaskRuleViolation When the chain is longer than the walk will confirm.
     */
    private function reaches(Task $from, int $target): bool
    {
        $frontier = [(int) $from->id];
        $seen = [(int) $from->id => true];
        $steps = 0;

        while ($frontier !== []) {
            if ($steps++ > self::MAX_WALK) {
                // See MAX_WALK: unproven is refused, never allowed.
                throw TaskRuleViolation::dependencyWouldCycle();
            }

            // access-checked: every id here descends from a task whose board
            // the caller asserted, and the product refuses a link across boards.
            $next = DB::table('dependencies')
                ->whereIn('blocked_task_id', $frontier)
                ->pluck('blocker_task_id')
                ->map(fn ($id): int => (int) $id)
                ->all();

            $frontier = [];

            foreach ($next as $id) {
                if ($id === $target) {
                    return true;
                }

                if (isset($seen[$id])) {
                    continue;
                }

                $seen[$id] = true;
                $frontier[] = $id;
            }
        }

        return false;
    }

    /**
     * Neither end may exceed {@see self::MAX_LINKS}.
     *
     * @param Task $blocked
     * @param Task $blocker
     * @return void
     * @throws TaskRuleViolation
     */
    private function assertRoom(Task $blocked, Task $blocker): void
    {
        $blockers = Dependency::query()->where('blocked_task_id', $blocked->id)->count();
        $dependents = Dependency::query()->where('blocker_task_id', $blocker->id)->count();

        if ($blockers >= self::MAX_LINKS || $dependents >= self::MAX_LINKS) {
            throw TaskRuleViolation::tooManyDependencies(self::MAX_LINKS);
        }
    }

    /**
     * Write the link, or its removal, onto both tasks' timelines.
     *
     * @param Task $blocked
     * @param Task $blocker
     * @param int $actorId
     * @param bool $added
     * @return void
     */
    private function announce(Task $blocked, Task $blocker, int $actorId, bool $added): void
    {
        $this->events->dependency(
            $blocked,
            $actorId,
            (int) $blocker->id,
            (string) $blocker->title,
            false,
            $added
        );
        $this->events->dependency(
            $blocker,
            $actorId,
            (int) $blocked->id,
            (string) $blocked->title,
            true,
            $added
        );
    }

    /**
     * @param int $spaceId
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     */
    private function assertCanEditTask(Task $task, int $actorId): void
    {
        if (!$this->access->canViewTask($task, $actorId)) {
            throw TaskAccessDenied::invisible((int) $task->space_id, $actorId);
        }

        if (!$this->access->canEditTask($task, $actorId)) {
            throw TaskAccessDenied::needsRole((int) $task->space_id, $actorId, SpaceMember::ROLE_EDITOR);
        }
    }

}
