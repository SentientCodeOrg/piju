<?php

namespace Tests\Feature\Mcp;

use App\Models\Note;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * An agent sees and writes exactly what its person does: not another
 * workspace's rows, not a private board's. `dev-docs/2026-10-03-mcp-server.md`
 * §6.
 *
 * @package Tests\Feature\Mcp
 */
final class McpTenancyTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private User $a;
    private User $b;
    private int $workspaceB;
    private int $mine;
    private int $theirs;
    private int $private;
    private Task $theirTask;
    private Task $privateTask;
    private Note $theirNote;
    private Note $privateNote;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $notes = app(TaskNoteService::class);

        $this->a = $this->admin('person-a');
        $colleague = $this->admin('colleague');
        // secondWorkspace() wants a member of the suite's tenant; B then leaves it.
        $this->b = $this->admin('person-b');
        $workspaceB = $this->workspaceB = $this->secondWorkspace('Beta', $this->b);
        DB::table('tenant_users')
            ->where('tenant_id', self::TENANT)->where('user_id', (int) $this->b->id)->delete();

        // Workspace 1: A's own board, and a private board A has no role on.
        TenantContext::apply(TenantContext::membershipsFor((int) $this->a->id), self::TENANT);
        $this->access->flush();
        $this->mine = (int) $spaces->create(['name' => 'Mine'], (int) $this->a->id)->id;
        $this->private = (int) $spaces->create(['name' => 'Private'], (int) $colleague->id)->id;
        $this->privateTask = $tasks->create($this->private, ['title' => 'Secret ribbon'], (int) $colleague->id);
        $this->privateNote = $notes->create($this->private, ['title' => 'Secret ribbon note', 'body' => 'ribbon'], (int) $colleague->id);
        $tasks->create($this->mine, ['title' => 'Visible ribbon'], (int) $this->a->id);

        // Workspace 2: B's.
        TenantContext::apply(TenantContext::membershipsFor((int) $this->b->id), $workspaceB);
        $this->access->flush();
        $this->theirs = (int) $spaces->create(['name' => 'Theirs'], (int) $this->b->id)->id;
        $this->theirTask = $tasks->create($this->theirs, ['title' => 'Their ribbon'], (int) $this->b->id);
        $this->theirNote = $notes->create($this->theirs, ['title' => 'Their ribbon note', 'body' => 'ribbon'], (int) $this->b->id);

        TenantContext::apply([self::TENANT], self::TENANT);
        $this->access->flush();
    }

    /**
     * @param array<string, mixed> $arguments
     */
    private function invoke(string $tool, array $arguments = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . $this->a->createToken('agent', [DeviceTokens::MCP])->plainTextToken])->assertOk();
    }

    private function notFound(string $tool, array $arguments): void
    {
        $response = $this->invoke($tool, $arguments);

        $this->assertTrue((bool) $response->json('result.isError'), $tool);
        $this->assertStringContainsString(__('api.command_target_missing'), (string) $response->json('result.content.0.text'), $tool);
    }

    /** Read across tenants, as nobody in particular. */
    private function db(string $table): \Illuminate\Database\Query\Builder
    {
        return DB::connection('pgsql_reporting')->table($table);
    }

    public function test_searches_never_return_another_workspaces_or_a_private_boards_rows(): void
    {
        $titles = array_column($this->invoke('find_tasks', ['q' => 'ribbon'])->json('result.structuredContent.tasks'), 'title');
        $this->assertSame(['Visible ribbon'], $titles);

        $notes = $this->invoke('find_notes', ['q' => 'ribbon'])->json('result.structuredContent.notes');
        $this->assertSame([], $notes);

        $listed = array_column($this->invoke('list_spaces')->json('result.structuredContent.spaces'), 'id');
        $this->assertContains($this->mine, $listed);
        $this->assertNotContains($this->theirs, $listed);
        $this->assertNotContains($this->private, $listed);

        // Naming the other workspace or board as a filter widens nothing.
        $this->assertSame([], $this->invoke('find_tasks', ['workspace_id' => $this->workspaceB, 'q' => 'ribbon'])->json('result.structuredContent.tasks'));
        $this->assertSame([], $this->invoke('find_tasks', ['space_id' => $this->private])->json('result.structuredContent.tasks'));
    }

    public function test_reads_by_id_are_not_found(): void
    {
        $this->notFound('get_task', ['task_id' => $this->theirTask->id]);
        $this->notFound('get_task', ['task_id' => $this->privateTask->id]);
        $this->notFound('get_note', ['note_id' => $this->theirNote->id]);
        $this->notFound('get_note', ['note_id' => $this->privateNote->id]);
        $this->notFound('get_space', ['space_id' => $this->theirs]);
        $this->notFound('get_space', ['space_id' => $this->private]);
    }

    public function test_writes_are_not_found_and_change_nothing(): void
    {
        foreach ([$this->theirTask, $this->privateTask] as $task) {
            $this->notFound('update_task', ['task_id' => $task->id, 'title' => 'Hacked', 'done' => true]);
            $this->notFound('add_comment', ['task_id' => $task->id, 'body' => 'hello']);
            $this->assertSame(0, $this->db('comments')->where('task_id', $task->id)->count());
            $row = $this->db('tasks')->where('id', $task->id)->first();
            $this->assertNotSame('Hacked', $row->title);
            $this->assertNull($row->completed_at);
        }

        foreach ([$this->theirNote, $this->privateNote] as $note) {
            $this->notFound('update_note', ['note_id' => $note->id, 'title' => 'Hacked']);
            $this->assertNotSame('Hacked', $this->db('notes')->where('id', $note->id)->value('title'));
        }

        foreach ([$this->theirs, $this->private] as $space) {
            $this->notFound('create_task', ['title' => 'Planted', 'space_id' => $space]);
            $this->notFound('create_note', ['title' => 'Planted', 'space_id' => $space]);
        }

        $this->assertSame(0, $this->db('tasks')->where('title', 'Planted')->count());
        $this->assertSame(0, $this->db('notes')->where('title', 'Planted')->count());
    }
}
