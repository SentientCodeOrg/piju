<?php

namespace App\Services;

use App\Models\Task;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * A sub-task the filters found, drawn where the reader can see it.
 *
 * ⚠️ THE OTHER HALF OF "THE FILTERS REACH THE SUB-TASKS". Narrowing a branch
 * answers "hide completed" — it does not answer "assigned to me", because a
 * sub-task of mine hanging under somebody else's task was never on screen at
 * all: the list draws top-level rows and hands each one its children, so a row
 * whose PARENT the filter dropped went with it. The control said it was showing
 * my work and was hiding some of it.
 *
 * So a matching sub-task whose parent does NOT match is promoted to a row of
 * its own, carrying a chip back to the task it came out of.
 *
 * ⚠️ THE RULE IS ONE LINE AND IT HAS TO STAY ONE LINE: **a matching sub-task is
 * promoted exactly when its parent does not match.** Every other formulation —
 * "when no ancestor matches", "when it is not drawn" — is recursive, and the
 * recursion has a fixed point nobody can hold in their head. This one does not:
 * if the parent matches, the parent is itself drawn (nested or promoted), so
 * the child hangs under it; if the parent does not match, nothing above can
 * hold the child, so it stands on its own. Every matching task is therefore
 * drawn exactly once, which is the property the whole screen rests on —
 * `data-task-id` is what the drawer, the right-click menu and every count key
 * off, and a row drawn twice breaks all three.
 *
 * ⚠️ NOT ON THE BOARD, THE CALENDAR OR THE TIMELINE. A sub-task is drawn inside
 * its parent and is never a card of its own — that is the product's rule, not
 * this screen's — and those three views have nowhere to put a parent. The list
 * nests, so the list is the one that can say where a promoted row came from.
 *
 * @package App\Services
 */
final class PromotedSubtasks
{
    /**
     * Which of the matching sub-tasks stand on their own.
     *
     * ⚠️ NOTHING IS PROMOTED WHILE NOTHING NARROWS, and that guard is not an
     * optimisation. "Its parent does not match" is only the same question as
     * "the filter dropped its parent" while a filter is running: on an
     * UNFILTERED board a parent can be missing from `$matchingTopLevel` for a
     * second reason — it is not `is_listed` here, the inherited-sub-task case
     * {@see \App\Models\Task::scopeInSpace()} exists for. Such a row is
     * "readable here and draws nowhere" by design, and without this guard every
     * one of them would have appeared on every unfiltered list, with a chip
     * naming a task that is not on the board.
     *
     * @param Collection<int, Task> $matchingTopLevel The rows the page already draws.
     * @param Collection<int, Task> $matchingSubtasks What {@see SpaceFilters::keep()} kept.
     * @param bool $narrowed Whether anything is actually narrowing the page.
     *        {@see SpaceFilters::narrows()}.
     * @return Collection<int, Task> A subset of $matchingSubtasks, in the order it arrived.
     */
    public static function among(
        Collection $matchingTopLevel,
        Collection $matchingSubtasks,
        bool $narrowed
    ): Collection {
        if (!$narrowed || $matchingSubtasks->isEmpty()) {
            return $matchingSubtasks->take(0);
        }

        // ⚠️ BOTH PILES. A sub-task's parent may be a top-level row on screen
        // OR another sub-task that matched; either way the child has somewhere
        // to hang, and only a parent in NEITHER pile leaves it homeless.
        $matched = array_flip(array_merge(
            $matchingTopLevel->pluck('id')->map(fn ($id): int => (int) $id)->all(),
            $matchingSubtasks->pluck('id')->map(fn ($id): int => (int) $id)->all()
        ));

        return $matchingSubtasks
            ->filter(static fn (Task $task): bool => !isset($matched[(int) $task->parent_task_id]))
            ->values();
    }

    /**
     * The task each promoted row came out of, for the chip on its right.
     *
     * ⚠️ ITS OWN PARENT, NOT THE TOP OF THE CHAIN. The chip answers "where did
     * this come from", and the honest answer is the task it is a sub-task OF —
     * a breadcrumb of five ancestors is a row that no longer reads as a task.
     *
     * ⚠️ ONE QUERY, and titles only. These parents are by definition rows the
     * filters dropped, so none of them is in memory: asked per row this is a
     * query per promoted sub-task, on the screen that exists to be scanned.
     *
     * ⚠️ SCOPED THROUGH `Task::visibleTo()`, like every other read in this
     * product. It is NOT enough that the CHILD was resolved: a sub-task can be
     * linked onto a board the reader can see while its own space — which is
     * also its parent's space, the product refuses to parent across one — stays
     * closed to them. A raw read here published the title of a task in a space
     * the reader has no access to, in the chip's text, its tooltip and its
     * aria-label.
     *
     * ⚠️ AND A PARENT THE READER CANNOT SEE IS SIMPLY ABSENT, not an empty
     * name. The row still draws — it is the reader's own work — it just carries
     * no chip, which is the same shape every ordinary row has.
     *
     * ⚠️ SOFT-DELETED PARENTS INCLUDED. A sub-task outlives nothing — the
     * delete cascades — but the two writes are not one transaction, so a page
     * built between them would otherwise lose the chip for no reason the reader
     * could see.
     *
     * @param iterable<Task> $promoted
     * @param int $viewerId Whose access decides whether a parent may be named.
     * @return array<int, array{id: int, title: string}> Keyed by the sub-task's
     *         id, and holding only the rows whose parent this reader may see.
     */
    public static function parentsOf(iterable $promoted, int $viewerId): array
    {
        $wanted = [];

        foreach ($promoted as $task) {
            if ($task->parent_task_id !== null) {
                $wanted[(int) $task->id] = (int) $task->parent_task_id;
            }
        }

        if ($wanted === []) {
            return [];
        }

        // access-checked: visibleTo() scopes it, exactly as the page's own
        // query is scoped. withTrashed() so the window between a parent's
        // delete and its cascade does not silently drop the chip.
        $titles = Task::withTrashed()
            ->visibleTo($viewerId)
            ->whereIn('tasks.id', array_values(array_unique($wanted)))
            ->pluck('title', 'id')
            ->all();

        $map = [];

        foreach ($wanted as $taskId => $parentId) {
            // ⚠️ NOT `?? ''`. An empty name draws a chevron with nothing after
            // it, pointing at a task the reader cannot open — a control whose
            // every outcome is a dead end.
            if (!isset($titles[$parentId])) {
                continue;
            }

            $map[$taskId] = [
                'id' => $parentId,
                'title' => (string) $titles[$parentId],
            ];
        }

        return $map;
    }

    /**
     * Which section of THIS board each promoted row is filed under.
     *
     * ⚠️ THE TOP-LEVEL ANCESTOR'S SECTION, not its own. A sub-task's membership
     * row carries `section_id = null` by design — it is drawn inside its parent
     * and takes no place in a column — so filing a promoted row by its own
     * answer would drop every one of them into "No section", which says nothing
     * about the work. The section its chain hangs from is the place a reader
     * would look for it.
     *
     * ⚠️ THE WALK IS IN MEMORY, over parent pointers the caller already
     * fetched, and it is cycle-guarded like every other walk in this product —
     * depth is capped on write, but a ring can still exist in data.
     *
     * ⚠️ A CHAIN THAT LEAVES THE BOARD ANSWERS null, which is the unsectioned
     * bucket and a real place. A sub-task can be carried onto a board without
     * the parent it hangs from being listed there, so the walk can run out of
     * rows; inventing a section for that case would file work under a heading
     * its own parent is not under.
     *
     * @param int $spaceId
     * @param Collection<int, Task> $promoted
     * @param Collection<int, Task> $allSubtasks Every sub-task on the board, which
     *        is where the parent pointers come from. {@see TaskTree::byParent()}
     *        is built from the same collection.
     * @return array<int, int|null> [promoted task id => section id on this board]
     */
    public static function sectionsOn(int $spaceId, Collection $promoted, Collection $allSubtasks): array
    {
        if ($promoted->isEmpty()) {
            return [];
        }

        $parents = [];

        foreach ($allSubtasks as $task) {
            $parents[(int) $task->id] = $task->parent_task_id === null ? null : (int) $task->parent_task_id;
        }

        $tops = [];

        foreach ($promoted as $task) {
            $tops[(int) $task->id] = TaskTree::rootIn($parents, (int) $task->id);
        }

        $roots = array_values(array_unique(array_filter(
            $tops,
            static fn ($id): bool => $id !== null
        )));

        if ($roots === []) {
            return array_map(static fn (): ?int => null, $tops);
        }

        // access-checked: the board was resolved by the caller, and this reads
        // only which column a row sits in on it.
        //
        // ⚠️ `is_listed`, LIKE EVERY OTHER MEMBERSHIP READ IN THE PRODUCT.
        // {@see \App\Models\Task::scopeInSpace()} requires it, and an
        // inherited row — a task carried onto a board it does not draw on —
        // holds no column here. Without this a promoted row could be filed
        // under a section its own ancestor is not drawn in.
        $sections = DB::table('space_links')
            ->where('space_id', $spaceId)
            ->where('is_listed', true)
            ->whereIn('task_id', $roots)
            ->pluck('section_id', 'task_id')
            ->all();

        $map = [];

        foreach ($tops as $taskId => $topId) {
            $section = $topId === null ? null : ($sections[$topId] ?? null);
            $map[$taskId] = $section === null ? null : (int) $section;
        }

        return $map;
    }
}
