<?php

namespace Tests\Feature\PermissionAudit;

use App\Models\Task;

/**
 * HOLE: TaskService::followUp() asserts canEditTask() (the union across boards)
 * and then insert()s the new task on the ORIGINAL'S HOME board with no
 * canEdit($home) — so a viewer on that board creates work on it.
 */
final class FollowUpCreatesOnViewOnlyHomeBoardTest extends PermissionAuditCase
{
    protected function linkerIsViewerOnHome(): bool
    {
        return true;
    }

    public function test_a_viewer_on_the_home_board_cannot_create_a_follow_up_there(): void
    {
        $before = Task::where('space_id', $this->home->id)->count();

        $response = $this->api('POST', "/api/v1/tasks/{$this->task->id}/follow-up");

        $this->assertSame($before, Task::where('space_id', $this->home->id)->count(), 'a task was created on a board the actor can only view');
        $response->assertStatus(403);
    }
}
