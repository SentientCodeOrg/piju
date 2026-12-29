<?php

namespace Tests\Feature\Mcp;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `search`: tasks, notes and files in one call, through SearchController::answer().
 *
 * @package Tests\Feature\Mcp
 */
final class McpSearchTest extends TestCase
{
    use BuildsTaskSchema;

    private User $person;
    private int $space;
    private int $taskId;
    private int $noteId;
    private TaskAccessService $access;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        Storage::fake('local');
        $this->access = app(TaskAccessService::class);
        $this->person = $this->admin('search-owner');
        $this->access->flush();
        $this->space = (int) (new TaskSpaceService($this->access, new TaskNotifier($this->access)))->create(['name' => 'Gala'], (int) $this->person->id)->id;
        $this->access->flush();
        $tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->taskId = (int) $tasks->create($this->space, ['title' => 'Book the Venue'], (int) $this->person->id)->id;
        $tasks->create($this->space, ['title' => 'Unrelated'], (int) $this->person->id);
        $this->noteId = (int) app(TaskNoteService::class)->create($this->space, ['title' => 'Ideas', 'body' => 'A café near the venue'], (int) $this->person->id)->id;
        $this->access->flush();

        $this->tool('attach_file', ['task_id' => $this->taskId, 'filename' => 'venue-contract.pdf', 'content_base64' => base64_encode('%PDF')]);
    }

    private function tool(string $tool, array $arguments, ?User $as = null): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        $r = $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . ($as ?? $this->person)->createToken('agent', [DeviceTokens::MCP])->plainTextToken])->assertOk();
        $this->assertFalse((bool) $r->json('result.isError'), (string) $r->json('result.content.0.text'));

        return $r;
    }

    /** @return array<string, mixed> */
    private function search(array $arguments, ?User $as = null): array
    {
        return $this->tool('search', $arguments, $as)->json('result.structuredContent');
    }

    public function test_one_term_finds_a_task_a_note_and_a_file_case_blind(): void
    {
        $out = $this->search(['q' => 'venue']);

        $this->assertSame([$this->taskId], array_column($out['tasks'], 'id'));
        $this->assertSame([$this->noteId], array_column($out['notes'], 'id'));
        $this->assertSame(['venue-contract.pdf'], array_column($out['files'], 'filename'));
        $this->assertSame($this->taskId, $out['files'][0]['task_id']);
        $this->assertSame($this->space, $out['files'][0]['space_id']);
        $this->assertFalse($out['tasks_truncated']);
    }

    public function test_a_stranger_finds_nothing(): void
    {
        $out = $this->search(['q' => 'venue'], $this->admin('search-stranger'));

        $this->assertSame([[], [], []], [$out['tasks'], $out['notes'], $out['files']]);
    }

    public function test_done_tasks_only_on_request(): void
    {
        $this->tool('update_task', ['task_id' => $this->taskId, 'done' => true]);

        $this->assertSame([], $this->search(['q' => 'venue'])['tasks']);
        $this->assertSame([$this->taskId], array_column($this->search(['q' => 'venue', 'include_done' => true])['tasks'], 'id'));
    }

    public function test_the_limit_is_per_kind_and_says_when_it_cut(): void
    {
        $out = $this->search(['q' => 'e', 'limit' => 1]);

        $this->assertCount(1, $out['tasks']);
        $this->assertTrue($out['tasks_truncated']);
        $this->assertSame(1, $out['limit']);
    }

    public function test_space_and_workspace_narrow_all_three_and_a_note_file_has_no_task(): void
    {
        $this->tool('attach_file', ['note_id' => $this->noteId, 'filename' => 'venue-map.png', 'content_base64' => base64_encode('png')]);
        $other = (int) (new TaskSpaceService($this->access, new TaskNotifier($this->access)))->create(['name' => 'Other'], (int) $this->person->id)->id;

        $here = $this->search(['q' => 'venue', 'space_id' => $this->space, 'workspace_id' => \Tests\TestCase::TENANT]);
        $this->assertSame([[$this->taskId], [$this->noteId], 2], [array_column($here['tasks'], 'id'), array_column($here['notes'], 'id'), count($here['files'])]);

        $map = collect($here['files'])->firstWhere('filename', 'venue-map.png');
        $this->assertSame([null, $this->noteId, $this->space], [$map['task_id'], $map['note_id'], $map['space_id']]);

        $elsewhere = $this->search(['q' => 'venue', 'space_id' => $other]);
        $this->assertSame([[], [], []], [$elsewhere['tasks'], $elsewhere['notes'], $elsewhere['files']]);
    }
}
