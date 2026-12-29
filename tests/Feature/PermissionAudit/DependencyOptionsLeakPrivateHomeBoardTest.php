<?php

namespace Tests\Feature\PermissionAudit;

/**
 * HOLE (read leak): TaskController::dependencyOptions() joins space_links on
 * `$found->space_id` (the HOME board) with no access check — its comment
 * assumes a visible task means a visible home, untrue since multi-board. A
 * reader who reaches the task only through a linked board gets the private
 * home board's titles AND section names.
 */
final class DependencyOptionsLeakPrivateHomeBoardTest extends PermissionAuditCase
{
    protected function linkerIsViewerOnHome(): bool
    {
        return false;
    }

    public function test_dependency_options_do_not_name_tasks_on_a_board_the_reader_cannot_open(): void
    {
        $this->tasks->create((int) $this->home->id, ['title' => 'Secret acquisition plan'], (int) $this->owner->id);
        $this->tasks->create((int) $this->far->id, ['title' => 'Shared prep'], (int) $this->owner->id);

        $response = $this->actingAs($this->linker)->getJson("/items/{$this->task->id}/dependency-options");
        $this->restore();

        $response->assertOk();
        $titles = array_column((array) $response->json('options'), 'title');
        $this->assertNotContains('Secret acquisition plan', $titles);
        // ...and the board the reader reaches it through is offered instead.
        $this->assertContains('Shared prep', $titles);
    }
}
