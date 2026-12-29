<?php

namespace Tests\Feature\PermissionAudit;

/**
 * HOLE (read leak): TaskController::parentOptions() lists
 * `Task::where('space_id', $found->space_id)` with no visibleTo(). A reader who
 * reaches the task only through a linked board gets every open title on its
 * PRIVATE home board.
 */
final class ParentOptionsLeakPrivateHomeBoardTest extends PermissionAuditCase
{
    protected function linkerIsViewerOnHome(): bool
    {
        return false;
    }

    public function test_parent_options_do_not_name_tasks_on_a_board_the_reader_cannot_open(): void
    {
        $this->tasks->create((int) $this->home->id, ['title' => 'Secret acquisition plan'], (int) $this->owner->id);

        $response = $this->api('GET', "/api/v1/tasks/{$this->task->id}/parent-options");

        $response->assertOk();
        $this->assertNotContains('Secret acquisition plan', array_column((array) $response->json('options'), 'title'));
    }
}
