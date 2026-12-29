<?php

namespace Tests\Feature\PermissionAudit;

use Illuminate\Support\Facades\DB;

/**
 * INCONSISTENCY: TaskService::resolveMoveSpace() asserts canEdit() on the board
 * a card is placed on — except the HOME board, which it returns unchecked. A
 * viewer on the home board (editor elsewhere) can rearrange the home board's
 * columns; the same actor as a viewer on a LINKED board is refused there.
 */
final class MoveWithinViewOnlyHomeBoardTest extends PermissionAuditCase
{
    protected function linkerIsViewerOnHome(): bool
    {
        return true;
    }

    public function test_a_viewer_on_the_home_board_cannot_move_the_card_between_its_columns(): void
    {
        $section = $this->spaces->createSection($this->home, 'Doing', (int) $this->owner->id);

        $result = $this->command('task.move', [
            'task_id' => (int) $this->task->id,
            'section_id' => (int) $section->id,
            'at' => 'end',
        ]);

        $placed = DB::table('space_links')->where('task_id', $this->task->id)->where('space_id', $this->home->id)->value('section_id');

        $this->assertNotSame((int) $section->id, (int) $placed, 'card moved on a board the actor can only view: ' . json_encode($result));
    }

    /**
     * The same reader indenting through `far`, where they ARE an editor, under
     * a task that lives on `home` only: they can see that parent but not edit
     * it, and nesting adds a sub-task to it — a create() they would be refused.
     */
    public function test_a_viewer_on_the_home_board_cannot_nest_the_task_under_a_home_only_parent(): void
    {
        $parent = $this->tasks->create((int) $this->home->id, ['title' => 'Home-only parent'], (int) $this->owner->id);

        $r = $this->api('POST', "/api/v1/tasks/{$this->task->id}/parent", [
            'parent_task_id' => (int) $parent->id, 'at' => 'end', 'space_id' => (int) $this->far->id,
        ]);

        $this->assertNull(\App\Models\Task::find($this->task->id)->parent_task_id, 'HTTP ' . $r->status() . ' — nested under a parent the actor may only view');
    }
}
