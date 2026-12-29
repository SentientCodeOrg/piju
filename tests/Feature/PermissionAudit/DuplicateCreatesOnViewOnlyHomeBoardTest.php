<?php

namespace Tests\Feature\PermissionAudit;

use App\Models\Task;

/**
 * HOLE: TaskService::duplicate() asserts canEditTask() (the union) and insert()s
 * the copy on the HOME board with no canEdit($home). The following link() onto
 * the other boards then refuses (the copy is only on a board the actor views),
 * so the request answers 403 — AFTER the copy was committed on the home board.
 */
final class DuplicateCreatesOnViewOnlyHomeBoardTest extends PermissionAuditCase
{
    protected function linkerIsViewerOnHome(): bool
    {
        return true;
    }

    public function test_a_viewer_on_the_home_board_cannot_leave_a_copy_there(): void
    {
        $before = Task::where('space_id', $this->home->id)->count();

        $response = $this->api('POST', "/api/v1/tasks/{$this->task->id}/duplicate");

        $this->assertSame(
            $before,
            Task::where('space_id', $this->home->id)->count(),
            'HTTP ' . $response->status() . ' — yet a copy now sits on a board the actor can only view'
        );
    }
}
