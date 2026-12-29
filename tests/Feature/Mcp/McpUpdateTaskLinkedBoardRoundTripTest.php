<?php

namespace Tests\Feature\Mcp;

use App\Models\Section;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use Illuminate\Support\Facades\DB;
use Tests\Feature\PermissionAudit\PermissionAuditCase;

/**
 * An agent that sees a task only through a board it was linked onto is told
 * that board as `space_id` and that board's column as `section_id`
 * (Wire::task()). Echoing them back into update_task must arrange the task
 * on that board — never re-home it, which would take it off its private home.
 */
final class McpUpdateTaskLinkedBoardRoundTripTest extends PermissionAuditCase
{
    private Section $farFrom;
    private Section $farTo;

    protected function linkerIsViewerOnHome(): bool
    {
        return false;
    }

    protected function setUp(): void
    {
        parent::setUp();

        $ownerId = (int) $this->owner->id;
        $this->farFrom = $this->spaces->createSection($this->far, 'Far from', $ownerId);
        $this->farTo = $this->spaces->createSection($this->far, 'Far to', $ownerId);
        DB::table('space_links')->where('task_id', $this->task->id)->where('space_id', $this->far->id)
            ->update(['section_id' => (int) $this->farFrom->id]);
        $this->access->flush();
    }

    /** @return array<string, mixed> */
    private function mcp(User $as, string $tool, array $arguments): array
    {
        $response = $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0',
            'id' => 1,
            'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . $as->createToken('agent', [DeviceTokens::MCP])->plainTextToken]);
        $this->restore();

        $response->assertOk();
        $this->assertFalse((bool) $response->json('result.isError'), (string) $response->json('result.content.0.text'));

        return (array) $response->json('result.structuredContent');
    }

    private function farSection(): ?int
    {
        $id = DB::table('space_links')->where('task_id', $this->task->id)->where('space_id', $this->far->id)->value('section_id');

        return $id === null ? null : (int) $id;
    }

    private function assertStillHomedAndLinked(): void
    {
        $this->assertSame((int) $this->home->id, (int) Task::query()->findOrFail($this->task->id)->space_id, 'the task was re-homed');
        $this->assertTrue(DB::table('space_links')->where('task_id', $this->task->id)->where('space_id', $this->far->id)->exists(), 'the task fell off Far');
    }

    public function test_a_link_only_agent_echoing_space_and_section_arranges_the_linked_board(): void
    {
        $shown = $this->mcp($this->linker, 'get_task', ['task_id' => (int) $this->task->id]);
        $this->assertSame((int) $this->far->id, $shown['space_id']);
        $this->assertSame((int) $this->farFrom->id, $shown['section_id']);

        $this->mcp($this->linker, 'update_task', [
            'task_id' => (int) $this->task->id,
            'space_id' => $shown['space_id'],
            'section_id' => (int) $this->farTo->id,
        ]);

        $this->assertStillHomedAndLinked();
        $this->assertSame((int) $this->farTo->id, $this->farSection());
    }

    public function test_a_link_only_agent_echoing_section_alone_arranges_the_linked_board(): void
    {
        $this->mcp($this->linker, 'update_task', ['task_id' => (int) $this->task->id, 'section_id' => (int) $this->farTo->id]);

        $this->assertStillHomedAndLinked();
        $this->assertSame((int) $this->farTo->id, $this->farSection());
    }

    public function test_a_link_only_agent_echoing_the_whole_row_changes_nothing_about_boards(): void
    {
        $shown = $this->mcp($this->linker, 'get_task', ['task_id' => (int) $this->task->id]);

        $this->mcp($this->linker, 'update_task', [
            'task_id' => (int) $this->task->id,
            'space_id' => $shown['space_id'],
            'title' => 'Renamed',
        ]);

        $this->assertStillHomedAndLinked();
        $this->assertSame((int) $this->farFrom->id, $this->farSection());
        $this->assertSame('Renamed', (string) Task::query()->findOrFail($this->task->id)->title);
    }

    public function test_a_home_agent_still_rehomes_onto_a_board_the_task_is_not_on(): void
    {
        $this->mcp($this->owner, 'update_task', ['task_id' => (int) $this->task->id, 'space_id' => (int) $this->other->id]);

        $this->assertSame((int) $this->other->id, (int) Task::query()->findOrFail($this->task->id)->space_id);
    }

    public function test_a_home_agent_echoing_the_home_moves_within_it(): void
    {
        $homeTo = $this->spaces->createSection($this->home, 'Home to', (int) $this->owner->id);
        $this->access->flush();

        $shown = $this->mcp($this->owner, 'get_task', ['task_id' => (int) $this->task->id]);
        $this->assertSame((int) $this->home->id, $shown['space_id']);

        $this->mcp($this->owner, 'update_task', [
            'task_id' => (int) $this->task->id,
            'space_id' => $shown['space_id'],
            'section_id' => (int) $homeTo->id,
        ]);

        $this->assertStillHomedAndLinked();
        $this->assertSame((int) $homeTo->id, (int) DB::table('space_links')
            ->where('task_id', $this->task->id)->where('is_home', true)->value('section_id'));
        $this->assertSame((int) $this->farFrom->id, $this->farSection(), 'Far was rearranged too');
    }
}
