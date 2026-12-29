<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * Walking a task's ancestors and descendants.
 *
 * Sub-tasks used to be one level deep, which meant "the children" was a single
 * `where('parent_task_id', $id)` everywhere it appeared. With nesting, every one
 * of those places is asking about a SUBTREE, and getting it wrong does not
 * merely look odd: a delete that walks one level leaves grandchildren alive
 * inside a task that is gone, and a cross-space move leaves them behind in a
 * space their parent has left.
 *
 * ⚠️ EVERY WALK IS ITERATIVE, BOUNDED, AND CYCLE-SAFE. Depth is capped on write
 * ({@see self::MAX_DEPTH}), but a cycle can still exist in data — a bad import,
 * a hand-edited row, a bug in some future reparenting path — and a recursive
 * walk over one would hang the request rather than fail it. The visited set
 * costs one array and removes that whole class of outage.
 *
 * ⚠️ NOT RECURSIVE SQL. MySQL 8 has CTEs and SQLite has them too, but the unit
 * suite runs on SQLite and the MySQL-integration suites do not run in CI, so a
 * recursive CTE would be the one piece of this product nothing green ever
 * exercised. One query per level, over a tree at most MAX_DEPTH deep, is a
 * handful of queries with a ceiling anybody can reason about.
 *
 * @package App\Services
 */
class TaskTree
{
    /**
     * How deep sub-tasks may nest, counting the top-level task as depth 0.
     *
     * Five, because that is roughly where Asana and Todoist land and because a
     * limit is what keeps every walk here bounded. Unlimited nesting is not a
     * feature anybody asks for by name; it is what you get by forgetting to
     * choose a number.
     */
    public const MAX_DEPTH = 5;

    /**
     * A backstop on the number of rows a single walk will visit.
     *
     * Depth is capped, breadth is not: a task with ten thousand children is
     * legal. This stops one pathological subtree turning a delete into a
     * timeout.
     */
    public const MAX_NODES = 5000;

    /**
     * Every descendant of a task, at any depth.
     *
     * @param int $taskId
     * @param bool $withTrashed Include already-deleted rows. Delete needs them
     *        excluded; a cross-space move of a restored branch would want them.
     * @return array<int, int> Ids, breadth-first. The task itself is NOT in it.
     */
    public function descendantIds(int $taskId, bool $withTrashed = false): array
    {
        $found = [];
        $seen = [$taskId => true];
        $frontier = [$taskId];
        $depth = 0;

        while ($frontier !== [] && $depth < self::MAX_DEPTH && count($found) < self::MAX_NODES) {
            // access-checked: the caller asserted its right on the task's space,
            // and a descendant is always in that same space — the parent check
            // on write guarantees it.
            $children = DB::table('tasks')
                ->whereIn('parent_task_id', $frontier)
                ->when(!$withTrashed, fn ($query) => $query->whereNull('deleted_at'))
                ->pluck('id')
                ->all();

            $frontier = [];

            foreach ($children as $id) {
                $id = (int) $id;

                // ⚠️ The cycle guard. Without it a row whose parent is its own
                // descendant makes this loop forever.
                if (isset($seen[$id])) {
                    continue;
                }

                $seen[$id] = true;
                $found[] = $id;
                $frontier[] = $id;
            }

            $depth++;
        }

        return $found;
    }

    /**
     * Every descendant of each of several tasks, in ONE walk.
     *
     * ⚠️ THE POINT IS THE QUERY COUNT. {@see descendantIds()} costs a query per
     * LEVEL, so asking it once per branch costs that many times over — twelve
     * kept sub-tasks was sixty round trips to populate a dialog somebody may
     * dismiss. The walk is the same walk; it simply carries which root each row
     * came from as it goes.
     *
     * ⚠️ A ROOT IS NOT IN ITS OWN LIST, exactly as in descendantIds(). Every
     * root gets a key, empty where it is a leaf.
     *
     * ⚠️ PASS ROOTS THAT ARE NOT NESTED IN ONE ANOTHER. A root that is itself a
     * descendant of another root is pre-seeded as seen, so the walk skips it
     * when it arrives from above: it appears in NEITHER list — not under the
     * ancestor, which is what a caller enumerating that ancestor's subtree
     * would expect, and not under itself, since a root never lists itself. Its
     * own descendants are still found, under its own key. The one caller
     * ({@see TaskService::deletionPreview()}) passes nodes the walk that
     * produced them already guarantees are disjoint.
     *
     * @param array<int, int> $rootIds
     * @param bool $withTrashed Include already-deleted rows.
     * @return array<int, array<int, int>> Keyed by root id, breadth-first.
     */
    public function descendantIdsOf(array $rootIds, bool $withTrashed = false): array
    {
        $roots = array_values(array_unique(array_map('intval', $rootIds)));

        if ($roots === []) {
            return [];
        }

        $found = array_fill_keys($roots, []);
        $owner = array_combine($roots, $roots);
        $seen = array_fill_keys($roots, true);
        $frontier = $roots;
        $depth = 0;
        $visited = 0;

        while ($frontier !== [] && $depth < self::MAX_DEPTH && $visited < self::MAX_NODES) {
            // access-checked: as descendantIds() — the caller asserted its right
            // on the space, and a descendant is always in that same space.
            $rows = DB::table('tasks')
                ->whereIn('parent_task_id', $frontier)
                ->when(!$withTrashed, fn ($query) => $query->whereNull('deleted_at'))
                ->get(['id', 'parent_task_id']);

            $frontier = [];

            foreach ($rows as $row) {
                $id = (int) $row->id;
                $parent = (int) $row->parent_task_id;

                // ⚠️ The cycle guard, and the same one descendantIds() keeps:
                // a row whose parent is its own descendant would loop forever.
                if (isset($seen[$id]) || !isset($owner[$parent])) {
                    continue;
                }

                $seen[$id] = true;
                $owner[$id] = $owner[$parent];
                $found[$owner[$parent]][] = $id;
                $frontier[] = $id;
                $visited++;
            }

            $depth++;
        }

        return $found;
    }

    /**
     * The chain of parents above a task, nearest first.
     *
     * ⚠️ THE OTHER DIRECTION FROM {@see descendantIds()}, and it belongs beside
     * it rather than in whichever caller needed it first: a merge has to refuse
     * both directions — absorbing your own parent re-parents you onto yourself,
     * absorbing your own child bins a task that is about to become the
     * survivor's — so the two are asked in the same breath.
     *
     * ⚠️ CYCLE-SAFE, like every walk in this class. The depth cap alone
     * terminates a ring, but it terminates it by returning the ring's members
     * over and over; the visited set stops at the first repeat, which is also
     * the honest answer about data that has one. A copy of this walk in
     * TaskController had the cap and not the set.
     *
     * @param int $taskId
     * @return int[] Ancestor ids, closest parent first. Empty for a top-level
     *               task, and never longer than self::MAX_DEPTH.
     */
    public function ancestorIds(int $taskId): array
    {
        $ids = [];
        $seen = [$taskId => true];

        // access-checked: reads one row's parent pointer at a time, in a space
        // the caller already asserted.
        $at = DB::table('tasks')->where('id', $taskId)->value('parent_task_id');

        while ($at !== null && count($ids) < self::MAX_DEPTH) {
            $at = (int) $at;

            if (isset($seen[$at])) {
                // A ring. What has been collected is still true of the task;
                // going round again would only repeat it.
                break;
            }

            $ids[] = $at;
            $seen[$at] = true;

            $at = DB::table('tasks')->where('id', $at)->value('parent_task_id');
        }

        return $ids;
    }

    /**
     * How deep a task sits, counting a top-level task as 0.
     *
     * @param int $taskId
     * @return int Never more than self::MAX_DEPTH, whatever the data says.
     */
    public function depthOf(int $taskId): int
    {
        $depth = 0;
        $seen = [$taskId => true];
        $current = $taskId;

        while ($depth < self::MAX_DEPTH) {
            // access-checked: reads one row's parent pointer, in a space the
            // caller already asserted.
            $parent = DB::table('tasks')->where('id', $current)->value('parent_task_id');

            if ($parent === null) {
                return $depth;
            }

            $parent = (int) $parent;

            if (isset($seen[$parent])) {
                // A cycle. Report the cap so every write is refused rather than
                // letting the walk decide the answer.
                return self::MAX_DEPTH;
            }

            $seen[$parent] = true;
            $current = $parent;
            $depth++;
        }

        return $depth;
    }

    /**
     * How deep EVERY task in a space sits, from one query.
     *
     * ⚠️ The bulk answer to {@see depthOf()}, and the one to reach for in a
     * loop. depthOf() walks one row's ancestors a query at a time, which is
     * fine for a single write and ruinous per candidate: the "make this a
     * sub-task" picker asked it two hundred times and paid a thousand round
     * trips to draw one menu.
     *
     * The whole space's parent pointers come back in one query and the depths
     * are resolved in memory, memoised as the walk goes, so each task's chain
     * is climbed once however many tasks share it.
     *
     * ⚠️ Cycle-safe and capped like every other walk here: a ring reports
     * MAX_DEPTH for every node in it, so every write against one is refused
     * rather than letting the walk decide the answer.
     *
     * @param int $spaceId Resolved by the caller through the visibility scope.
     * @return array<int, int> [task id => depth], top-level tasks at 0. A task
     *         whose parent is not in the space is read as a root: the product
     *         refuses to parent across one, so that is a broken row, and
     *         calling it depth 0 is the answer that refuses the most.
     */
    public function depthMap(int $spaceId): array
    {
        // access-checked: keyed by a space the caller resolved, and it reads no
        // task content — only who each row's parent is.
        $parents = DB::table('tasks')
            ->where('space_id', $spaceId)
            ->whereNull('deleted_at')
            ->pluck('parent_task_id', 'id')
            ->all();

        $depths = [];

        foreach ($parents as $start => $ignored) {
            $chain = [];
            $seen = [];
            $current = (int) $start;
            $base = 0;

            while (true) {
                if (isset($depths[$current])) {
                    $base = $depths[$current];
                    break;
                }

                // ⚠️ The cycle guard. Without it a row whose parent is its own
                // descendant makes this loop forever.
                if (isset($seen[$current])) {
                    $base = self::MAX_DEPTH;
                    break;
                }

                $seen[$current] = true;
                $parent = $parents[$current] ?? null;

                if ($parent === null || !array_key_exists((int) $parent, $parents)) {
                    // A root, or a parent outside this space. Either way this
                    // is where the chain stops.
                    $depths[$current] = 0;
                    $base = 0;
                    break;
                }

                $chain[] = $current;
                $current = (int) $parent;
            }

            // Fill the chain in from the top: the node nearest the root is one
            // deeper than what the walk terminated on.
            $length = count($chain);

            foreach ($chain as $index => $id) {
                $depths[$id] = min(self::MAX_DEPTH, $base + $length - $index);
            }
        }

        return $depths;
    }

    /**
     * The deepest branch below a task, counting the task itself as 0.
     *
     * Needed before reparenting: moving a two-deep subtree under a task already
     * three deep would put its leaves at five.
     *
     * @param int $taskId
     * @return int
     */
    public function heightOf(int $taskId): int
    {
        $height = 0;
        $seen = [$taskId => true];
        $frontier = [$taskId];

        while ($frontier !== [] && $height < self::MAX_DEPTH) {
            $children = DB::table('tasks')
                ->whereIn('parent_task_id', $frontier)
                ->whereNull('deleted_at')
                ->pluck('id')
                ->all();

            $frontier = [];

            foreach ($children as $id) {
                $id = (int) $id;

                if (isset($seen[$id])) {
                    continue;
                }

                $seen[$id] = true;
                $frontier[] = $id;
            }

            if ($frontier !== []) {
                $height++;
            }
        }

        return $height;
    }

    /**
     * Whether making `$parentId` the parent of `$taskId` would create a loop.
     *
     * ⚠️ THE CHECK REPARENTING CANNOT SHIP WITHOUT. A task made a child of its
     * own descendant produces a ring with no top-level task in it: every walk
     * over it is bounded here, but the branch is invisible on every screen —
     * it belongs to no board, and nothing can ever delete it, because deleting
     * its parent is deleting itself.
     *
     * @param int $taskId
     * @param int $parentId
     * @return bool
     */
    public function wouldCycle(int $taskId, int $parentId): bool
    {
        if ($taskId === $parentId) {
            return true;
        }

        return in_array($parentId, $this->descendantIds($taskId), true);
    }

    /**
     * The top-level ancestor of a task, walked over parent pointers already in
     * memory.
     *
     * ⚠️ HERE RATHER THAN IN ITS CALLER, because this class is where the
     * product's tree walks live and the cap they are bounded by is declared.
     * {@see PromotedSubtasks::sectionsOn()} had a fourth copy of the same
     * while-loop, which meant raising MAX_DEPTH would silently leave that one
     * truncating at the old value.
     *
     * ⚠️ NO QUERIES, unlike {@see depthOf()} beside it: the caller has the
     * whole board's sub-tasks in memory already, and asking the database per
     * row would be a walk's worth of round trips per promoted row.
     *
     * ⚠️ CYCLE-SAFE AND CAPPED like every other walk in here. A ring answers
     * null rather than a member of itself, for the same reason depthOf()
     * answers MAX_DEPTH: a walk must not be the thing that decides what a
     * broken row means.
     *
     * @param array<int, int|null> $parents [sub-task id => parent id]. A task
     *        absent from this map is a root — which is what makes the walk
     *        terminate without a second lookup.
     * @param int $taskId
     * @return int|null The first ancestor not present in $parents, or null when
     *         the chain rings, runs past the cap, or ends on a row whose own
     *         parent pointer is null inside the map.
     */
    public static function rootIn(array $parents, int $taskId): ?int
    {
        $seen = [$taskId => true];
        $current = $parents[$taskId] ?? null;
        $steps = 0;

        while ($current !== null && $steps < self::MAX_DEPTH) {
            if (isset($seen[$current])) {
                return null;
            }

            $seen[$current] = true;

            if (!array_key_exists($current, $parents)) {
                return $current;
            }

            $current = $parents[$current];
            $steps++;
        }

        return null;
    }

    /**
     * Group a flat collection of tasks by their parent id.
     *
     * ⚠️ The list view renders any depth from ONE query, not one query per
     * level: the whole space arrives flat and the view walks this map. A query
     * per level would scale with how deeply somebody happened to nest.
     *
     * @param iterable<object> $tasks Anything with id and parent_task_id.
     * @return array<int, array<int, object>> Keyed by parent id; top-level
     *         tasks are under 0.
     */
    public static function byParent(iterable $tasks): array
    {
        $map = [];

        foreach ($tasks as $task) {
            $map[(int) ($task->parent_task_id ?? 0)][] = $task;
        }

        return $map;
    }
}
