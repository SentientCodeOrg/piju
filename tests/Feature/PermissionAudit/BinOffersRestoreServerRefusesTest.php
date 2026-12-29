<?php

namespace Tests\Feature\PermissionAudit;

/**
 * MISMATCH: deleting a task is gated on canEditTask() (union across boards);
 * restoring and purging it (TaskTrashService::restore/assertTaskMayBePurged)
 * on canEdit(HOME) only; and the bin row's `viewer_can_restore` on
 * canEditTask() again. A linked-board editor who is a viewer on the home board
 * can delete a task, sees Restore enabled in the bin, and is refused.
 */
final class BinOffersRestoreServerRefusesTest extends PermissionAuditCase
{
    protected function linkerIsViewerOnHome(): bool
    {
        return true;
    }

    public function test_whoever_may_delete_a_task_may_restore_it(): void
    {
        $deleted = $this->command('task.delete', ['task_id' => (int) $this->task->id]);
        $this->assertSame('ok', $deleted['status'] ?? null, 'delete itself was refused: ' . json_encode($deleted));

        $bin = $this->api('GET', '/api/v1/trash')->assertOk();
        $row = collect((array) $bin->json('items'))->firstWhere('id', (int) $this->task->id);
        $offered = (bool) ($row['viewer_can_restore'] ?? false);

        $restore = $this->api('POST', "/api/v1/tasks/{$this->task->id}/restore");

        $this->assertSame(
            $offered,
            $restore->status() === 200,
            'bin offers restore=' . var_export($offered, true) . ', server answered HTTP ' . $restore->status()
        );
    }
}
