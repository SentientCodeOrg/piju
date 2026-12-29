<?php

namespace Tests\Feature\PermissionAudit;

use App\Models\Task;

/**
 * HOLE: TaskService::reparent() checks the new parent with resolveParentId(),
 * which reads `tasks` under RLS only (same workspace + same home board) — never
 * whether the ACTOR can see that parent. A reader who edits the task through a
 * linked board can nest it under any task id on a private board they cannot
 * open (and probe ids: success vs 422 says whether the id is on that board).
 */
final class ReparentUnderInvisibleParentTest extends PermissionAuditCase
{
    protected function linkerIsViewerOnHome(): bool
    {
        return false;
    }

    public function test_a_task_cannot_be_nested_under_a_parent_the_actor_cannot_see(): void
    {
        $secret = $this->tasks->create((int) $this->home->id, ['title' => 'Secret parent'], (int) $this->owner->id);

        $r = $this->api("POST", "/api/v1/tasks/{$this->task->id}/parent", ["parent_task_id" => (int) $secret->id, "at" => "end"]);

        $this->assertNull(Task::find($this->task->id)->parent_task_id, 'HTTP ' . $r->status() . ' — nested under a parent the actor cannot see');
    }

    /**
     * The same act named on the linked board, where the actor IS an editor —
     * so only the parent's visibility stands in the way — and answered exactly
     * as an id that does not exist, so the refusal says nothing about the
     * private board.
     */
    public function test_on_a_board_the_actor_edits_an_invisible_parent_reads_as_a_missing_one(): void
    {
        $secret = $this->tasks->create((int) $this->home->id, ['title' => 'Secret parent'], (int) $this->owner->id);
        $body = ['at' => 'end', 'space_id' => (int) $this->far->id];

        $hidden = $this->api('POST', "/api/v1/tasks/{$this->task->id}/parent", $body + ['parent_task_id' => (int) $secret->id]);
        $missing = $this->api('POST', "/api/v1/tasks/{$this->task->id}/parent", $body + ['parent_task_id' => 999999999]);

        $this->assertNull(Task::find($this->task->id)->parent_task_id, 'HTTP ' . $hidden->status() . ' — nested under a parent the actor cannot see');
        $this->assertSame($missing->status(), $hidden->status());
        $this->assertSame($missing->json(), $hidden->json());
    }
}
