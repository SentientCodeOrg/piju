<?php

namespace App\Services;

use App\Services\TaskAccessDenied;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Services\Collab\CollabDocs;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * In-place transfer of a task from a personal workspace to a company workspace.
 *
 * See dev-docs/2026-09-13-pijuapp-one-my-tasks.md §7:
 * A task joins a workspace once. Update tenant_id in place, on the task and
 * every child table, in one transaction. The numeric id survives and no references
 * need rewriting.
 */
class TaskTransferService
{
    public function __construct(
        private readonly TaskAccessService $access,
        private readonly TaskEventRecorder $events,
        private readonly TaskSpaceLinkService $links,
        private readonly TaskTree $tree
    ) {
    }

    /**
     * Transfer a task and its descendants into a target company space.
     *
     * @param Task $task
     * @param int $targetSpaceId
     * @param int|null $sectionId
     * @param int $actorId
     * @return void
     *
     * @throws TaskAccessDenied
     * @throws TaskRuleViolation
     */
    public function transfer(Task $task, int $targetSpaceId, ?int $sectionId, int $actorId): void
    {
        // 1. Resolve target space and tenant
        $targetSpace = DB::table('spaces')->where('id', $targetSpaceId)->first();
        if ($targetSpace === null) {
            throw TaskRuleViolation::transferTargetNotPersonal();
        }

        $targetTenantId = (int) $targetSpace->tenant_id;
        $taskTenantId = (int) ($task->tenant_id ?? DB::table('tasks')->where('id', (int) $task->id)->value('tenant_id'));

        // Target workspace must NOT be personal
        $targetTenant = DB::table('tenants')->where('id', $targetTenantId)->first();
        if ($targetTenant === null || $targetTenant->personal_for_user_id !== null) {
            throw TaskRuleViolation::transferTargetNotPersonal();
        }

        // Idempotency / replay: if the task is already in the target workspace, no-op
        if ($taskTenantId === $targetTenantId && (int) $task->space_id === $targetSpaceId) {
            return;
        }

        // Origin tenant must be the actor's own personal workspace
        $originTenant = DB::table('tenants')->where('id', $taskTenantId)->first();
        if ($originTenant === null || (int) $originTenant->personal_for_user_id !== $actorId) {
            throw TaskRuleViolation::transferOnlyFromPersonal();
        }

        // Access check on target space
        if (!$this->access->canView($targetSpaceId, $actorId)) {
            throw TaskAccessDenied::invisible($targetSpaceId, $actorId);
        }
        if (!$this->access->canEdit($targetSpaceId, $actorId)) {
            throw TaskAccessDenied::needsRole($targetSpaceId, $actorId, SpaceMember::ROLE_EDITOR);
        }

        // Validate section on target space
        if ($sectionId !== null) {
            $sectionExists = DB::table('sections')
                ->where('id', $sectionId)
                ->where('space_id', $targetSpaceId)
                ->whereNull('deleted_at')
                ->exists();
            if (!$sectionExists) {
                $sectionId = null;
            }
        }

        // ⚠️ THE ACTIVE WORKSPACE IS PUT BACK AFTERWARDS, because the `actIn()`
        // inside writes `app.tenant_id` at SESSION scope: neither commit nor
        // rollback undoes it, and the request carries on afterwards writing
        // into the target workspace. Every other `actIn()` on a path that
        // continues — {@see TaskSpaceService::personalFor()} — restores it the
        // same way, and this one moves the context further than most.
        $was = TenantContext::active();

        // D-A: the subtree's `collab_docs` rows are dropped below; its columns hold what was typed first.
        app(CollabDocs::class)->flushTree($task, end: true);

        // 2. In-place database transaction with pessimistic locking
        try {
            DB::transaction(function () use (
                $task,
                $targetSpaceId,
                $targetTenantId,
                $taskTenantId,
                $sectionId,
                $actorId
            ): void {
                // Lock root task and collect full subtree under lock (SEC-02)
                DB::table('tasks')->where('id', (int) $task->id)->lockForUpdate()->first();
                $descendants = $this->tree->descendantIds((int) $task->id, true);
                $allTaskIds = array_merge([(int) $task->id], $descendants);
                DB::table('tasks')->whereIn('id', $allTaskIds)->lockForUpdate()->get();

                // Dependency validation: refuse if any dependency crosses out of the transferred subtree
                $blocking = DB::table('dependencies')
                    ->whereIn('blocker_task_id', $allTaskIds)
                    ->whereNotIn('blocked_task_id', $allTaskIds)
                    ->first();

                if ($blocking !== null) {
                    $otherTitle = (string) (DB::table('tasks')->where('id', $blocking->blocked_task_id)->value('title') ?? ('Task #' . $blocking->blocked_task_id));
                    throw TaskRuleViolation::cannotTransferWithDependency($otherTitle);
                }

                $blocked = DB::table('dependencies')
                    ->whereIn('blocked_task_id', $allTaskIds)
                    ->whereNotIn('blocker_task_id', $allTaskIds)
                    ->first();

                if ($blocked !== null) {
                    $otherTitle = (string) (DB::table('tasks')->where('id', $blocked->blocker_task_id)->value('title') ?? ('Task #' . $blocked->blocker_task_id));
                    throw TaskRuleViolation::cannotTransferWithDependency($otherTitle);
                }

                // ⚠️ THE DEPARTURE IS WRITTEN IN THE SOURCE WORKSPACE, BEFORE THE
                // SWITCH: the INSERT policy wants `tenant_id` = the active one.
                // It is how a second device still syncing the source learns the
                // task left — see the task_departures migration.
                TenantContext::actIn($taskTenantId);
                DB::table('task_departures')->insert(array_map(
                    static fn (int $id): array => ['tenant_id' => $taskTenantId, 'task_id' => $id],
                    $allTaskIds
                ));

                // A live room's stored copy of the description stays behind in a workspace the task
                // left; a task that came back would find that lineage. RLS filters this DELETE, so it
                // runs here, still in the source workspace.
                app(CollabDocs::class)->end('task', $allTaskIds); // after the commit; a refused transfer keeps its rooms
                DB::table('collab_docs')->whereIn('task_id', $allTaskIds)->delete();

                // Set active tenant to target workspace so WITH CHECK policies accept the write
                TenantContext::actIn($targetTenantId);

                // ⚠️ TRANSACTION-LOCAL, WHICH IS THE POINT OF THE THIRD ARGUMENT.
                // This is the only place in the application that opens the pin
                // trigger's exception, and `true` means the flag dies with this
                // transaction whether it commits or rolls back. Written
                // session-wide it would leave the door open for the rest of the
                // request, and the trigger guards about sixty tables.
                DB::statement("SELECT set_config('app.transfer', '1', true)");

                // Defer composite foreign key constraints
                DB::statement('SET CONSTRAINTS ALL DEFERRED');

                // Delete space_links on old board for root and subtasks
                DB::table('space_links')->whereIn('task_id', $allTaskIds)->delete();

                // Preserve personal label mappings into mine_label_task before deleting label_task
                $personalLabels = DB::table('label_task')
                    ->whereIn('task_id', $allTaskIds)
                    ->get(['task_id', 'label_id', 'created_at']);

                foreach ($personalLabels as $row) {
                    DB::table('mine_label_task')->insertOrIgnore([
                        'user_id' => $actorId,
                        'task_id' => (int) $row->task_id,
                        'mine_label_id' => (int) $row->label_id,
                        'created_at' => $row->created_at,
                    ]);
                }
                DB::table('label_task')->whereIn('task_id', $allTaskIds)->delete();

                // Validate roster: find assignees and prune followers who do not belong to target workspace (SEC-06)
                $targetMemberIds = DB::table('tenant_users')
                    ->where('tenant_id', $targetTenantId)
                    ->pluck('user_id')
                    ->map(static fn ($id): int => (int) $id)
                    ->all();

                $externalAssignees = DB::table('tasks')
                    ->whereIn('id', $allTaskIds)
                    ->whereNotNull('assigned_to')
                    ->whereNotIn('assigned_to', $targetMemberIds)
                    ->pluck('id')
                    ->all();

                DB::table('followers')
                    ->whereIn('task_id', $allTaskIds)
                    ->whereNotIn('user_id', $targetMemberIds)
                    ->delete();

                DB::table('followers')->whereIn('task_id', $allTaskIds)->update(['tenant_id' => $targetTenantId]);

                // Update tenant_id in child tables
                DB::table('attachments')->whereIn('task_id', $allTaskIds)->update(['tenant_id' => $targetTenantId]);
                DB::table('comments')->whereIn('task_id', $allTaskIds)->update(['tenant_id' => $targetTenantId]);

                $commentIds = DB::table('comments')->whereIn('task_id', $allTaskIds)->pluck('id')->all();
                if (!empty($commentIds)) {
                    DB::table('comment_reactions')->whereIn('comment_id', $commentIds)->update(['tenant_id' => $targetTenantId]);
                }

                DB::table('activity')->whereIn('task_id', $allTaskIds)->update(['tenant_id' => $targetTenantId]);
                DB::table('field_values')->whereIn('task_id', $allTaskIds)->update(['tenant_id' => $targetTenantId]);
                DB::table('alerts')->whereIn('task_id', $allTaskIds)->update(['tenant_id' => $targetTenantId]);
                DB::table('alert_batches')->whereIn('task_id', $allTaskIds)->update(['tenant_id' => $targetTenantId]);
                DB::table('recurrences')->whereIn('task_id', $allTaskIds)->update(['tenant_id' => $targetTenantId]);
                DB::table('time_entries')->whereIn('task_id', $allTaskIds)->update(['tenant_id' => $targetTenantId]);

                // ⚠️ THE NOTE STAYS BEHIND, SO ITS LINK TO THE TASK CANNOT FOLLOW.
                // A backlink between a note in the personal workspace and a task
                // that has just left it is not a link that can be made valid by
                // moving its `tenant_id`: one end would still be in the other
                // workspace, and the reader who can see the note is not the reader
                // who can now see the task. Cut it, and drop the provenance the
                // same way — `converted_from_task_id` names a task the note's
                // workspace can no longer read.
                DB::table('note_links')
                    ->where(function ($q) use ($allTaskIds): void {
                        $q->whereIn('from_task_id', $allTaskIds)
                            ->orWhereIn('to_task_id', $allTaskIds);
                    })
                    ->delete();

                DB::table('notes')
                    ->whereIn('converted_from_task_id', $allTaskIds)
                    ->update(['converted_from_task_id' => null]);

                // Internal dependencies between transferred tasks
                DB::table('dependencies')
                    ->whereIn('blocker_task_id', $allTaskIds)
                    ->whereIn('blocked_task_id', $allTaskIds)
                    ->update(['tenant_id' => $targetTenantId]);

                // Update tasks
                DB::table('tasks')->whereIn('id', $allTaskIds)->update([
                    'tenant_id' => $targetTenantId,
                    'space_id' => $targetSpaceId,
                ]);

                if (!empty($externalAssignees)) {
                    DB::table('tasks')->whereIn('id', $externalAssignees)->update(['assigned_to' => null]);
                }

                // Create home space links on target board (including soft-deleted subtasks, SEC-01)
                $task->tenant_id = $targetTenantId;
                $task->space_id = $targetSpaceId;
                $this->links->createHome($task, $actorId, $sectionId);

                foreach ($descendants as $subtaskId) {
                    $subtask = Task::withTrashed()->find($subtaskId);
                    if ($subtask !== null) {
                        $subtask->tenant_id = $targetTenantId;
                        $subtask->space_id = $targetSpaceId;
                        $this->links->createHome($subtask, $actorId, null);
                    }
                }

                // Record activity in target workspace
                $this->events->linked($task, $actorId, $targetSpaceId, !empty($descendants));
            });
        } finally {
            if ($was !== 0 && $was !== TenantContext::active()) {
                TenantContext::actIn($was);
            }
        }

        $this->access->flush();
    }
}
