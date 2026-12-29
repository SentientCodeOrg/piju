<?php

namespace Tests\Feature\PermissionAudit;

use App\Models\Task;

/**
 * HOLE (non-atomic write behind a 403): TaskService::moveToSpace() links the
 * target, moves the HOME there, then unlinks every old board one by one with
 * no transaction. unlink() of the old home asserts editor there and throws —
 * after link()+setHome() already committed. The actor is told "forbidden" and
 * the task has moved its home anyway.
 */
final class MoveToSpaceHalfAppliesTest extends PermissionAuditCase
{
    protected function linkerIsViewerOnHome(): bool
    {
        return true;
    }

    public function test_a_refused_move_to_board_changes_nothing(): void
    {
        $response = $this->api('POST', "/api/v1/tasks/{$this->task->id}/move-to-space", ['space_id' => (int) $this->other->id]);

        if ($response->status() === 200) {
            $this->markTestSkipped('move was allowed outright; not the half-applied case');
        }

        $this->assertSame(
            (int) $this->home->id,
            (int) Task::find($this->task->id)->space_id,
            'HTTP ' . $response->status() . ' but the home board changed'
        );
        $this->assertNotContains((int) $this->other->id, $this->links->linkedSpaceIds((int) $this->task->id));
    }
}
