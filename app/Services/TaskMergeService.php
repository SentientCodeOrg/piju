<?php

namespace App\Services;

use App\Models\Task;
use App\Services\Collab\CollabDocs;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Fold one task into another.
 *
 * Two people file the same job twice — a card from a meeting, an e-mail turned
 * into a task, a form submission. Until now the only answer was to delete one,
 * which throws away whichever half of the conversation happened on it.
 *
 * ⚠️ THE SURVIVOR IS NAMED FIRST AND IS ALWAYS THE ONE IN THE URL. The design
 * sketch carried a `keep: 'this'|'other'` flag; two ids and a direction is a
 * shape a caller can read backwards, and reading it backwards bins the task the
 * reader meant to keep. There is one direction here. The panel offers a swap,
 * which flips which id goes in the URL and nothing else.
 *
 * ⚠️ EVERY STEP GOES THROUGH THE SERVICE THAT OWNS THE RULE rather than writing
 * the rows behind it. Re-parenting is {@see TaskService::reparent()}, so the
 * cycle, depth and same-space checks apply; a dependency is
 * {@see TaskDependencyService::link()}, so the cycle and shares-a-space checks
 * apply and both timelines get their row; the bin is the ordinary
 * {@see TaskService::delete()}, so the repeat rule is forgotten the way it is
 * for any other soft delete. A merge that wrote its own UPDATEs would be a
 * second set of invariants to keep in step with the first.
 *
 * ⚠️ THE ORDER OF THE STEPS IS LOAD-BEARING. Space links are unioned FIRST,
 * because a dependency may only be drawn between tasks that share a space and
 * the survivor has to be on the absorbed task's spaces before that question is
 * asked. Sub-tasks are re-parented LAST before the delete, because the delete
 * takes the whole remaining subtree to the bin with it.
 *
 * ⚠️ WHAT DOES NOT MOVE IS AS DELIBERATE AS WHAT DOES — the repeat rule and the
 * activity log. Both are statements about the task that had them.
 * {@see \App\Models\Activity::TYPE_MERGED} and the notes on `mergeRecurrence`
 * below.
 *
 * @package App\Services
 */
class TaskMergeService
{
    /**
     * @param TaskAccessService $access
     * @param TaskEventRecorder $events
     */
    public function __construct(
        private TaskAccessService $access,
        private TaskEventRecorder $events
    ) {
    }

    /**
     * What a merge would move, without moving any of it.
     *
     * ⚠️ IT ASSERTS THE SAME RULES AS THE WRITE, so a merge the server would
     * refuse is refused here too — with the same sentence, before the reader
     * has confirmed anything. One rule, one place, two moments.
     *
     * @param Task $survivor The task that stays.
     * @param Task $absorbed The task that goes to the bin.
     * @param int $actorId
     * @return array<string, int|bool>
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function preview(Task $survivor, Task $absorbed, int $actorId): array
    {
        $this->assertMergeable($survivor, $absorbed, $actorId);

        $links = app(TaskSpaceLinkService::class);
        $dependencies = app(TaskDependencyService::class);
        $absorbedId = (int) $absorbed->id;
        $survivorId = (int) $survivor->id;

        $onBoth = fn (string $table, string $column): int => DB::table($table)
            ->where('task_id', $absorbedId)
            ->whereNotIn($column, DB::table($table)->where('task_id', $survivorId)->pluck($column))
            ->count();

        $drawn = $dependencies->linksFor($absorbed);

        return [
            // The person's own notes count with them; moveOwned() moves everybody's.
            'comments' => $absorbed->comments()->forReader($actorId)->count(),
            'attachments' => $absorbed->attachments()->count(),
            // ⚠️ DIRECT CHILDREN, not the subtree. They are what is re-parented;
            // everything under them travels with them and counting the lot
            // would tell the reader a number no step of the merge acts on.
            // access-checked: keyed by a task whose access assertMergeable()
            // has just asserted, and it counts rows rather than reading them.
            'subtasks' => Task::where('parent_task_id', $absorbedId)->count(),
            // ⚠️ THE SAME PREDICATE moveOwned() MOVES BY. A soft-deleted
            // entry stays with the absorbed task, so it is not counted here
            // either — the dialog's number and the write's effect are one
            // query, or an hour somebody deleted reappears on the survivor the
            // day it is restored.
            'minutes' => (int) DB::table('time_entries')
                ->where('task_id', $absorbedId)
                ->whereNull('deleted_at')
                ->sum('minutes'),
            'labels' => $onBoth('label_task', 'label_id'),
            'fields' => $onBoth('field_values', 'field_id'),
            'followers' => $onBoth('followers', 'user_id'),
            'spaces' => count(array_diff(
                $links->linkedSpaceIds($absorbedId),
                $links->linkedSpaceIds($survivorId)
            )),
            'dependencies' => count($drawn['blocked_by']) + count($drawn['blocking']),
            // ⚠️ NOT A COUNT BUT A WARNING. The repeat rule does not move —
            // see the class docblock — so this is the one line in the dialog
            // that names a LOSS rather than a transfer.
            //
            // ⚠️ AND THE TABLE IS ASKED ABOUT FIRST, the way
            // TaskDependencyService asks about its own. A deploy checks the
            // code out and then migrates, so new code runs against the old
            // schema for as long as that takes — and a preview that fataled
            // there would take the whole dialog down over a warning line.
            'recurrence_stops' => Schema::hasTable('recurrences')
                && DB::table('recurrences')->where('task_id', $absorbedId)->exists(),
        ];
    }

    /**
     * Fold `$absorbed` into `$survivor` and send it to the bin.
     *
     * @param Task $survivor
     * @param Task $absorbed
     * @param int $actorId
     * @return array<string, int|bool> What moved, plus `dependencies_dropped`.
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function merge(Task $survivor, Task $absorbed, int $actorId): array
    {
        $moved = $this->preview($survivor, $absorbed, $actorId);
        // D-A: the absorbed task is binned inside the transaction, where delete() cannot flush.
        app(CollabDocs::class)->flush($absorbed, end: true);
        $title = (string) $absorbed->title;
        $absorbedId = (int) $absorbed->id;

        // ⚠️ ONE TRANSACTION, and `3` retries like every other multi-table
        // write in this product. Half a merge is the worst of both tasks: a
        // thread on a card nobody can find, or a card in the bin still holding
        // the only copy of it.
        $dropped = DB::transaction(function () use ($survivor, $absorbed, $actorId, $moved, $title): int {
            $this->mergeSpaces($survivor, $absorbed, $actorId);
            $this->mergeRows($survivor, $absorbed);
            $this->mergeFields($survivor, $absorbed, $actorId);
            $this->moveOwned($survivor, $absorbed);

            $dropped = $this->mergeDependencies($survivor, $absorbed, $actorId);

            $this->mergeSubtasks($survivor, $absorbed, $actorId);

            $this->events->merged($survivor, $actorId, (int) $absorbed->id, $title, $moved);

            // Last. It takes whatever subtree is left with it, which is why the
            // children were moved out one line above.
            // ⚠️ WITHOUT A `deleted` ROW. The survivor's `merged` row is the
            // record of where this task went; a second row on the absorbed one
            // saying it was binned would answer the reader's question with the
            // shallower half of it.
            app(TaskService::class)->delete($absorbed, $actorId, false, false);

            return $dropped;
        }, 3);

        return $moved + ['dependencies_dropped' => $dropped, 'absorbed_id' => $absorbedId];
    }

    /**
     * Every rule a merge has to satisfy before anything is written.
     *
     * @param Task $survivor
     * @param Task $absorbed
     * @param int $actorId
     * @return void
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    private function assertMergeable(Task $survivor, Task $absorbed, int $actorId): void
    {
        // ⚠️ BOTH, AND EDIT ON BOTH. One of them is about to be emptied and the
        // other is about to inherit a stranger's thread; being able to edit
        // only the one you happen to have open is not consent to either.
        foreach ([$survivor, $absorbed] as $task) {
            if (!$this->access->canViewTask($task, $actorId)) {
                throw TaskAccessDenied::invisible((int) $task->space_id, $actorId);
            }

            if (!$this->access->canEditTask($task, $actorId)) {
                throw TaskAccessDenied::needsRole(
                    (int) $task->space_id,
                    $actorId,
                    \App\Models\SpaceMember::ROLE_EDITOR
                );
            }
        }

        if ((int) $survivor->id === (int) $absorbed->id) {
            throw TaskRuleViolation::aTaskCannotAbsorbItself();
        }

        // ⚠️ AND EDIT ON EVERY SPACE THE ABSORBED TASK IS FILED ON, not merely
        // the one it calls home. {@see mergeSpaces()} puts the survivor onto
        // each of them through TaskSpaceLinkService::link(), whose second line
        // asserts EDITOR ON THAT SPACE — and `canEditTask()` above cannot stand
        // in for it, because `roleInTask()` takes the STRONGEST role across a
        // task's spaces, not the weakest. So a task the actor may edit through a
        // shared space, multi-homed by somebody else onto a private one they
        // have no role on, passed every check here, was offered by the picker,
        // was priced by the dialog, and then died on the first `link()` inside
        // the transaction — rolling the whole merge back and answering **404**,
        // since `denied()` turns a TaskAccessDenied carrying no role at all into
        // "no such task". The pair could never be merged and nothing said why.
        //
        // Refused here instead, in one sentence the reader can act on. Refusing
        // rather than dropping the link, the way mergeDependencies() drops a
        // refused dependency: a space quietly left off the survivor is a task
        // that vanishes for the team who were watching it there, which is a
        // worse answer than not merging.
        $links = app(TaskSpaceLinkService::class);
        $alreadyOn = $links->linkedSpaceIds((int) $survivor->id);

        foreach ($links->linkedSpaceIds((int) $absorbed->id) as $spaceId) {
            // Only the spaces this merge would actually write. The survivor is
            // already on the rest, so `mergeSpaces()` skips them and asks
            // nothing of the actor there.
            if (in_array($spaceId, $alreadyOn, true)) {
                continue;
            }

            if (!$this->access->canEdit((int) $spaceId, $actorId)) {
                throw TaskRuleViolation::mergeNeedsEveryBoard();
            }
        }

        // ⚠️ A TASK IN THE BIN IS NOT A DUPLICATE, it is a decision somebody
        // already made. Merging into one would hide the survivor's thread
        // inside a deleted task; merging one in would resurrect its contents
        // without restoring it.
        if ($survivor->deleted_at !== null || $absorbed->deleted_at !== null) {
            throw TaskRuleViolation::aBinnedTaskCannotBeMerged();
        }

        $tree = app(TaskTree::class);

        // Either direction. Absorbing your own parent would re-parent you onto
        // yourself; absorbing your own child would bin a task that is about to
        // become the survivor's.
        if (
            in_array((int) $survivor->id, $tree->descendantIds((int) $absorbed->id), true)
            || in_array((int) $absorbed->id, $tree->descendantIds((int) $survivor->id), true)
        ) {
            throw TaskRuleViolation::relatedTasksCannotBeMerged();
        }

        // ⚠️ THE ONE CONDITIONAL REFUSAL, and it is conditional because the
        // limitation is. A sub-task may not cross a space — the product's own
        // invariant, enforced by reparent() — so children cannot follow their
        // parent into a survivor that lives somewhere else, and the merge would
        // fail halfway rather than at the door. Everything else about a
        // cross-space merge is fine, so only this case is refused, and the
        // reader is told the move that unblocks it.
        if (
            (int) $survivor->space_id !== (int) $absorbed->space_id
            // access-checked: an existence check on the children of a task
            // whose access was asserted at the top of this method.
            && Task::where('parent_task_id', (int) $absorbed->id)->exists()
        ) {
            throw TaskRuleViolation::subtasksCannotFollowAcrossSpaces();
        }
    }

    /**
     * Put the survivor on every space the absorbed task was on.
     *
     * ⚠️ FIRST OF ALL THE STEPS. {@see TaskDependencyService::link()} refuses a
     * dependency between tasks that share no space, so the links the absorbed
     * task carried would be dropped as "crosses boards" if this ran after them.
     *
     * ⚠️ THE SURVIVOR'S HOME IS NOT TOUCHED. `link()` adds a membership and
     * leaves `is_home` alone, which is the answer: the surviving task is the one
     * the reader chose to keep, and a merge that moved it to another space would
     * make it disappear from the list they were looking at.
     *
     * @param Task $survivor
     * @param Task $absorbed
     * @param int $actorId
     * @return void
     */
    private function mergeSpaces(Task $survivor, Task $absorbed, int $actorId): void
    {
        // ⚠️ READ AGAIN HERE, THOUGH preview() JUST READ THE SAME TWO LISTS, and
        // deliberately: preview() runs BEFORE the transaction opens, so its
        // answer is a snapshot from outside it. Passing that snapshot in would
        // make the write act on what was true a moment ago rather than on what
        // is true now — the whole reason the write re-reads. Four SELECTs on a
        // deliberate, rare act is the price of that, and it is the right way
        // round to be wrong.
        $links = app(TaskSpaceLinkService::class);
        $already = $links->linkedSpaceIds((int) $survivor->id);

        foreach ($links->linkedSpaceIds((int) $absorbed->id) as $spaceId) {
            if (in_array($spaceId, $already, true)) {
                continue;
            }

            // ⚠️ Sub-tasks NOT carried: the survivor's own children belong on
            // the survivor's spaces because somebody put them there, and a
            // merge is not the moment to widen where they are drawn.
            $links->link($survivor, $spaceId, null, $actorId, false);
        }
    }

    /**
     * The three unions that are one row each: followers, labels, and nothing
     * else that a unique key would reject.
     *
     * ⚠️ INSERT-IF-ABSENT, NOT `UPDATE task_id`. Both tables carry a unique key
     * on `(task_id, …)`, so repointing a row for somebody who follows both
     * tasks is a duplicate-key error rather than a no-op. The absorbed rows are
     * left where they are; the delete takes them to the bin with the task, and
     * a restore gets its own followers back.
     *
     * @param Task $survivor
     * @param Task $absorbed
     * @return void
     */
    private function mergeRows(Task $survivor, Task $absorbed): void
    {
        $survivorId = (int) $survivor->id;
        $absorbedId = (int) $absorbed->id;

        foreach (['followers' => 'user_id', 'label_task' => 'label_id'] as $table => $column) {
            $mine = DB::table($table)->where('task_id', $survivorId)->pluck($column)->all();

            $rows = DB::table($table)
                ->where('task_id', $absorbedId)
                // `whereNotIn(col, [])` already compiles to a true predicate,
                // so an empty survivor needs no sentinel — and a sentinel of 0
                // would exclude a real id 0 in the one case it fires.
                ->whereNotIn($column, $mine)
                ->pluck($column);

            foreach ($rows as $value) {
                DB::table($table)->insert([
                    'task_id' => $survivorId,
                    $column => (int) $value,
                    'created_at' => now(),
                ]);
            }
        }
    }

    /**
     * Custom field answers, where the survivor has none of its own.
     *
     * ⚠️ THE SURVIVOR WINS EVERY CONFLICT, silently and on purpose. The reader
     * chose which task to keep; overwriting an answer they can see with one
     * from a task that is about to vanish is the merge deciding something they
     * did not ask it to. The absorbed answer is still in the bin with its task.
     *
     * ⚠️ THEN THE FOREIGN ONES GO. A field belongs to a space, and a
     * cross-space merge can hand over an answer to a field no space the
     * survivor is on defines — invisible, un-editable, and back the moment
     * somebody links that space. {@see TaskFieldService::dropValuesOutsideSpaces()}
     * is the rule a cross-space MOVE already follows.
     *
     * @param Task $survivor
     * @param Task $absorbed
     * @param int $actorId
     * @return void
     */
    private function mergeFields(Task $survivor, Task $absorbed, int $actorId): void
    {
        $survivorId = (int) $survivor->id;

        // ⚠️ WHERE THE ABSORBED TASK CAME FROM, IF THE SURVIVOR CAME FROM
        // NOWHERE. Same rule as a custom field below: the survivor keeps what
        // it has and the other one fills a gap. Without this the merge moved
        // the comments, the files, the subtree and the hours, and silently
        // dropped the one fact that said what the absorbed task was ABOUT —
        // with nothing in the timeline to say a source had gone.
        if ($survivor->sourceLink() === null && $absorbed->sourceLink() !== null) {
            $survivor->source_url = $absorbed->source_url;
            $survivor->save();
        }

        $mine = DB::table('field_values')->where('task_id', $survivorId)->pluck('field_id')->all();

        $rows = DB::table('field_values')
            ->where('task_id', (int) $absorbed->id)
            ->whereNotIn('field_id', $mine)
            ->get(['field_id', 'value']);

        foreach ($rows as $row) {
            DB::table('field_values')->insert([
                'task_id' => $survivorId,
                'field_id' => (int) $row->field_id,
                'value' => $row->value,
                'updated_by' => $actorId,
                'updated_at' => now(),
            ]);
        }

        app(TaskFieldService::class)->dropValuesOutsideSpaces(
            $this->access->taskSpaceIds($survivorId, (int) $survivor->space_id),
            [$survivorId]
        );
    }

    /**
     * The three tables with no unique key on the task: comments, files, hours.
     *
     * ⚠️ REPOINTED RATHER THAN COPIED, which is what makes the merge a merge.
     * A comment carries its own author and its own date, so it says the same
     * true thing on the survivor as it did where it was written; only the
     * `commented` EVENT stays behind, because that one is a statement about the
     * other task. An attachment written against a comment travels by
     * `comment_id` and needs no separate rule.
     *
     * ⚠️ AND THE BIN GETS A SHELL. This is the loss the confirm dialog has to
     * name: restoring the absorbed task gives back its title, its dates and its
     * history, and none of the conversation, because the conversation is now
     * somewhere else and moving it twice would be worse.
     *
     * @param Task $survivor
     * @param Task $absorbed
     * @return void
     */
    private function moveOwned(Task $survivor, Task $absorbed): void
    {
        foreach (['comments', 'attachments', 'time_entries'] as $table) {
            $rows = DB::table($table)->where('task_id', (int) $absorbed->id);

            // ⚠️ SOFT-DELETED ROWS STAY BEHIND, and the preview counts the
            // same way. An hour or a comment somebody deleted is a decision
            // they made about THAT task; carrying it over means restoring it
            // later adds time to a task it was never logged against, and the
            // confirm dialog — which counts only the live ones — would have
            // promised a smaller move than the one that happened.
            if ($this->softDeletes($table)) {
                $rows->whereNull('deleted_at');
            }

            $rows->update(['task_id' => (int) $survivor->id]);
        }
    }

    /**
     * Whether one of the repointed tables can hold a soft-deleted row.
     *
     * `task_attachments` has no `deleted_at` — a file is removed outright.
     *
     * @param string $table
     * @return bool
     */
    private function softDeletes(string $table): bool
    {
        return in_array($table, ['comments', 'time_entries'], true);
    }

    /**
     * Re-draw the absorbed task's dependencies against the survivor.
     *
     * ⚠️ THROUGH `link()`, WHICH MAY REFUSE, and the refusals are the point.
     * A task that was waiting for the survivor becomes a task waiting for
     * itself; a chain that ran through both tasks becomes a ring. Neither can
     * be written, and neither is an error in the merge — they are two links
     * that described the same fact and now describe one. They are counted and
     * reported rather than swallowed.
     *
     * @param Task $survivor
     * @param Task $absorbed
     * @param int $actorId
     * @return int How many links could not be re-drawn.
     */
    private function mergeDependencies(Task $survivor, Task $absorbed, int $actorId): int
    {
        $dependencies = app(TaskDependencyService::class);
        $drawn = $dependencies->linksFor($absorbed);
        $dropped = 0;

        foreach ($drawn['blocked_by'] as $blocker) {
            $dropped += $this->redraw(
                fn () => $dependencies->link($survivor, $this->live((int) $blocker['id']), $actorId)
            );
        }

        foreach ($drawn['blocking'] as $blocked) {
            $dropped += $this->redraw(
                fn () => $dependencies->link($this->live((int) $blocked['id']), $survivor, $actorId)
            );
        }

        return $dropped;
    }

    /**
     * Move the absorbed task's children onto the survivor.
     *
     * ⚠️ DIRECT CHILDREN ONLY, and each through `reparent()`. Everything below
     * them travels because their own parent moved, and the one call is what
     * applies the cycle, depth and same-space rules — a subtree two deep landing
     * under a task already three deep is the case a raw UPDATE would write and
     * every later walk would then refuse to finish.
     *
     * ⚠️ AND BEFORE THE DELETE, never after. `delete()` takes the whole
     * remaining subtree to the bin with the task.
     *
     * @param Task $survivor
     * @param Task $absorbed
     * @param int $actorId
     * @return void
     * @throws TaskRuleViolation Depth, which is a refusal the reader must see
     *         rather than a subtree quietly left behind to be binned.
     */
    private function mergeSubtasks(Task $survivor, Task $absorbed, int $actorId): void
    {
        $tasks = app(TaskService::class);

        // access-checked: the subtree of a task whose access assertMergeable()
        // asserted. It cannot be scoped to the ACTOR either — the delete below
        // takes the whole remaining subtree to the bin regardless of who can
        // see which part of it, so a narrower walk would strand children.
        $children = Task::where('parent_task_id', (int) $absorbed->id)
            ->inSiblingOrder()
            ->get();

        foreach ($children as $child) {
            // ⚠️ AT THE END OF THE SURVIVOR'S CHILDREN, said out loud: a
            // reparent that names no place is refused, and the children arrive
            // in `inSiblingOrder()` — so appending each in turn is what keeps
            // the order they were absorbed in.
            // ⚠️ `applySectionRules: false` — a reparent nobody dragged, so
            // it does not ask for editor on the child's board again: the right
            // is the merge's own, asserted above. A sub-task has no section,
            // so the section rules had nothing to do here anyway.
            $tasks->reparent($child, (int) $survivor->id, $actorId, applySectionRules: false, anchor: TaskService::AT_END);
        }
    }

    /**
     * Run one dependency re-draw, counting a refusal rather than raising it.
     *
     * ⚠️ `TaskAccessDenied` IS COUNTED TOO, and that is not laxity. The
     * `blocking` loop passes a THIRD PARTY'S task as the blocked end, and
     * {@see TaskDependencyService::link()} opens by asserting edit on exactly
     * that end — so a task of somebody else's that was waiting on the absorbed
     * one throws here for a space the actor has nothing to do with. Letting it
     * out would roll back a merge the actor had every right to make, with a 403
     * naming a space they cannot place, after they had already confirmed.
     *
     * Refusing to re-draw that link is the correct outcome either way: the
     * actor may not write on the other task, so the link is dropped and
     * reported in `dependencies_dropped` like any other refusal.
     *
     * @param callable $work
     * @return int 1 when the link could not be drawn.
     */
    private function redraw(callable $work): int
    {
        try {
            $work();
        } catch (TaskRuleViolation | TaskAccessDenied $e) {
            return 1;
        }

        return 0;
    }

    /**
     * The other end of a dependency, as a model.
     *
     * ⚠️ `linksFor()` hands back ids and titles, and `link()` wants tasks. Read
     * inside the transaction so a task deleted between the preview and the
     * write is a refusal counted above rather than a fatal.
     *
     * @param int $taskId
     * @return Task
     * @throws TaskRuleViolation When the other end is gone.
     */
    private function live(int $taskId): Task
    {
        // access-checked: the id comes from linksFor() on a task whose access
        // assertMergeable() has already made, and the row is only read to hand
        // link() a model — which asserts on its own account.
        $task = Task::find($taskId);

        if ($task === null) {
            // ⚠️ ITS OWN REFUSAL, not relatedTasksCannotBeMerged(). Both are
            // caught by redraw() and counted the same, but the message is what
            // the reader is shown if one ever escapes — and "a task cannot be
            // merged with its own parent" about a task that has simply been
            // deleted sends them looking for a sub-task that is not there.
            throw TaskRuleViolation::aDependencyEndIsGone();
        }

        return $task;
    }
}
