<?php

namespace Tests\Feature\Mcp;

use App\Mcp\Servers\PijuServer;
use App\Models\Activity;
use App\Models\Comment;
use App\Models\Note;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The person tools, over HTTP, as an agent would call them. See
 * `dev-docs/2026-10-03-mcp-server.md` §6.
 *
 * ⚠️ OVER HTTP ON PURPOSE. `PijuServer::tool()` calls the server in-process and
 * skips the route middleware, so no tenant context is applied and every read is
 * empty.
 *
 * @package Tests\Feature\Mcp
 */
final class McpToolsTest extends TestCase
{
    use BuildsTaskSchema;

    public const EXPECTED = [
        'list_spaces', 'get_space', 'find_tasks', 'get_task', 'find_notes', 'get_note', 'get_attachment', 'search',
        'create_task', 'update_task', 'delete_task', 'duplicate_task', 'add_comment', 'edit_comment', 'create_note', 'update_note', 'duplicate_note', 'publish_note', 'get_journal', 'append_journal', 'import_note', 'attach_file',
        'create_label', 'update_label', 'create_section', 'update_section', 'reorder_sections',
        'create_space', 'update_space', 'create_folder', 'update_folder',
        'list_habits', 'check_in_habit', 'create_habit', 'get_stats',
        'list_members', 'share_space', 'invite_to_workspace',
    ];

    /** The tools that need the `mcp:people` ability: a plain key lists, and can call, the rest. */
    public const PEOPLE = ['share_space', 'invite_to_workspace'];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private User $person;
    private int $space;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->person = $this->admin('agent-owner');
        $this->access->flush();
        $this->space = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->person->id)->id;
        $this->access->flush();
    }

    /**
     * @param array<string, mixed> $arguments
     */
    private function invoke(User $user, string $tool, array $arguments = []): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0',
            'id' => 1,
            'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . $user->createToken('agent', [DeviceTokens::MCP])->plainTextToken]);
    }

    /** @return array<string, mixed> The structured answer of a call that worked. */
    private function ok(User $user, string $tool, array $arguments = []): array
    {
        $response = $this->invoke($user, $tool, $arguments)->assertOk();
        $this->assertFalse((bool) $response->json('result.isError'), (string) $response->json('result.content.0.text'));

        return $response->json('result.structuredContent');
    }

    /** The text of a call that was refused. */
    private function refused(User $user, string $tool, array $arguments = []): string
    {
        $response = $this->invoke($user, $tool, $arguments)->assertOk();
        $this->assertTrue((bool) $response->json('result.isError'), (string) $response->json('result.content.0.text'));

        return (string) $response->json('result.content.0.text');
    }

    private function task(string $title, array $extra = [], ?int $space = null): Task
    {
        $task = $this->tasks->create($space ?? $this->space, ['title' => $title] + $extra, (int) $this->person->id);
        $this->access->flush();

        return $task;
    }

    private function note(string $title, string $body = '', ?int $space = null): Note
    {
        return app(TaskNoteService::class)->create($space ?? $this->space, ['title' => $title, 'body' => $body], (int) $this->person->id);
    }

    private function viewer(): User
    {
        $viewer = $this->admin('agent-viewer');
        $this->spaces->addMember(Space::find($this->space), (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->person->id);
        $this->access->flush();

        return $viewer;
    }

    public function test_tools_list_is_the_person_tools_on_one_page_and_only_delete_task_deletes(): void
    {
        $this->app['auth']->forgetGuards();
        $headers = ['Authorization' => 'Bearer ' . $this->person->createToken('agent', [DeviceTokens::MCP, DeviceTokens::MCP_PEOPLE])->plainTextToken];

        $this->postJson('/api/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'initialize', 'params' => [
            'protocolVersion' => '2025-06-18', 'capabilities' => (object) [], 'clientInfo' => ['name' => 't', 'version' => '1'],
        ]], $headers)->assertOk()->assertJsonPath('result.serverInfo.name', 'PiJu');

        $this->app['auth']->forgetGuards();
        $list = $this->postJson('/api/mcp', ['jsonrpc' => '2.0', 'id' => 2, 'method' => 'tools/list'], $headers)->assertOk();
        $this->assertNull($list->json('result.nextCursor'));
        $tools = $list->json('result.tools');
        $this->assertSame(50, (new \ReflectionClass(PijuServer::class))->getDefaultProperties()['defaultPaginationLength']);

        $names = array_column($tools, 'name');
        $this->assertEqualsCanonicalizing(self::EXPECTED, $names);
        $this->assertSame(['delete_task'], array_values(preg_grep('/delete|remove|purge|trash|archive|unlink|revoke|suspend|demote|board/', $names)));
        $this->assertCount(count(self::EXPECTED), $names);

        foreach ($tools as $tool) {
            // import_note and attach_file fetch a url the agent names; invite_to_workspace emails a stranger.
            $this->assertSame(in_array($tool['name'], ['import_note', 'attach_file', 'invite_to_workspace'], true), $tool['annotations']['openWorldHint'], $tool['name']);

            if (str_ends_with($tool['name'], '_journal')) {
                $this->assertSame($tool['name'] === 'get_journal', $tool['annotations']['readOnlyHint'], $tool['name']);
            }

            if (!$tool['annotations']['readOnlyHint']) {
                $this->assertSame($tool['name'] === 'delete_task', $tool['annotations']['destructiveHint'], $tool['name']);
            }
        }

        $this->assertSame(self::EXPECTED, array_map(fn (string $c): string => (new $c())->name(), (new \ReflectionClass(PijuServer::class))->getDefaultProperties()['tools']));
    }

    public function test_a_plain_key_lists_the_tools_without_the_people_ones(): void
    {
        $this->app['auth']->forgetGuards();
        $list = $this->postJson('/api/mcp', ['jsonrpc' => '2.0', 'id' => 2, 'method' => 'tools/list'], ['Authorization' => 'Bearer ' . $this->person->createToken('agent', [DeviceTokens::MCP])->plainTextToken])->assertOk();

        $this->assertNull($list->json('result.nextCursor'));
        $names = array_column($list->json('result.tools'), 'name');
        $this->assertEqualsCanonicalizing(array_values(array_diff(self::EXPECTED, self::PEOPLE)), $names);
        $this->assertCount(36, $names);
    }

    public function test_wire_folder_tree_nests_a_depth_first_list_with_counts(): void
    {
        $row = fn (int $id, ?int $parent, int $depth): \App\Models\NoteFolder => tap(new \App\Models\NoteFolder(['name' => "f$id", 'parent_id' => $parent]), function ($f) use ($id, $depth): void {
            $f->id = $id;
            $f->depth = $depth;
        });

        $tree = \App\Mcp\Wire::folderTree([$row(1, null, 0), $row(2, 1, 1), $row(3, 2, 2), $row(4, 1, 1), $row(5, null, 0)], [3 => 7]);

        $this->assertSame([1, 5], array_column($tree, 'id'));
        $this->assertSame([2, 4], array_column($tree[0]['children'], 'id'));
        $this->assertSame(7, $tree[0]['children'][0]['children'][0]['notes']);
        $this->assertSame([], $tree[1]['children']);
    }

    public function test_wire_habit_is_an_allowlist(): void
    {
        $week = [['day' => '2026-10-03', 'expected' => true, 'kept' => false, 'met' => false, 'amount' => 0, 'skipped' => false, 'note' => 'secret', 'isToday' => true, 'canToggle' => true]];
        $habit = \App\Mcp\Wire::habit([
            'id' => 4, 'title' => 'Run', 'color' => null, 'frequency' => 'daily', 'schedule' => [], 'goalTarget' => null, 'goalUnitName' => null,
            'streak' => 2, 'streakLongest' => 5, 'pausedUntil' => null, 'endsOn' => null, 'todayAmount' => 0, 'todayMet' => false, 'todaySkipped' => false,
            'week' => $week, 'diary' => ['x'], 'quotes' => ['y'], 'todayNote' => 'secret',
        ]);

        $this->assertSame(['id', 'title', 'color', 'frequency', 'schedule', 'goal', 'streak', 'longest_streak', 'paused_until', 'ends_on', 'today', 'week'], array_keys($habit));
        $this->assertTrue($habit['today']['expected']);
        $this->assertSame(['day', 'expected', 'amount', 'skipped'], array_keys($habit['week'][0]));
    }

    public function test_service_call_answers_refusals_as_tool_errors_without_confirming_a_space(): void
    {
        $tool = new class extends \App\Mcp\Tools\PijuTool {
            protected function run(\Laravel\Mcp\Request $request, int $actor): \Laravel\Mcp\Response|\Laravel\Mcp\ResponseFactory
            {
                return $this->ok(['x' => 1]);
            }

            public function call(\Closure $c): mixed
            {
                return $this->serviceCall($c);
            }
        };

        $this->assertSame('ok', $tool->call(fn () => 'ok'));
        $this->assertTrue($tool->call(fn () => throw new \App\Services\TaskAccessDenied('No role.', 5, 1, false))->isError());
        $this->assertStringContainsString(__('api.command_target_missing'), (string) $tool->call(fn () => throw new \App\Services\TaskAccessDenied('No role.', 5, 1, false))->content());
        $this->assertStringContainsString('Viewers cannot.', (string) $tool->call(fn () => throw new \App\Services\TaskAccessDenied('Viewers cannot.', 5, 1, true))->content());
        $this->assertStringContainsString('No workspace.', (string) $tool->call(fn () => throw new \App\Services\TaskAccessDenied('No workspace.', 0, 1, false))->content());
        $this->assertStringContainsString('Too deep.', (string) $tool->call(fn () => throw new \App\Services\TaskRuleViolation('Too deep.'))->content());
    }

    public function test_list_spaces_and_get_space(): void
    {
        $this->spaces->createSection(Space::find($this->space), 'Doing', (int) $this->person->id);
        $this->access->flush();

        $answer = $this->ok($this->person, 'list_spaces');
        $this->assertSame((int) $this->person->id, $answer['me']['id']);
        $this->assertTrue($answer['workspaces'][0]['is_default']);
        $gala = collect($answer['spaces'])->firstWhere('id', $this->space);
        $this->assertTrue($gala['can_edit']);

        $detail = $this->ok($this->person, 'get_space', ['space_id' => $this->space]);
        $this->assertContains('Doing', array_column($detail['sections'], 'name'));
        $this->assertContains((int) $this->person->id, array_column($detail['people'], 'id'));

        $this->assertStringContainsString(__('api.command_target_missing'), $this->refused($this->person, 'get_space', ['space_id' => 999999]));
    }

    public function test_create_task_without_a_space_lands_in_my_tasks_with_a_minted_token(): void
    {
        $this->assertNull(Space::where('personal_user_id', $this->person->id)->first());

        $task = $this->ok($this->person, 'create_task', ['title' => 'Buy ribbon', 'priority' => 'high', 'due_date' => '2026-12-01']);

        $personal = Space::where('personal_user_id', $this->person->id)->firstOrFail();
        $this->assertSame((int) $personal->id, $task['space_id']);
        $this->assertSame('high', $task['priority']);
        $this->assertSame('2026-12-01', $task['due_date']);
        $this->assertStringStartsWith('mcp-', (string) Task::findOrFail($task['id'])->client_token);
    }

    public function test_create_task_on_a_board_writes_the_commands_activity(): void
    {
        $task = $this->ok($this->person, 'create_task', ['title' => 'Hang lights', 'space_id' => $this->space]);

        $this->assertSame($this->space, $task['space_id']);
        $this->assertTrue(Activity::where('task_id', $task['id'])->where('event_type', Activity::TYPE_CREATED)->exists());
    }

    public function test_create_task_reports_a_bad_field_by_name(): void
    {
        $this->assertStringContainsString('priority', $this->refused($this->person, 'create_task', ['title' => 'x', 'space_id' => $this->space, 'priority' => 'whenever']));
    }

    public function test_update_task_applies_every_field_in_order(): void
    {
        $task = $this->task('Draft');

        $answer = $this->ok($this->person, 'update_task', [
            'task_id' => $task->id, 'title' => 'Final', 'due_date' => '2026-11-05', 'done' => true,
        ]);

        $this->assertSame(['task.update', 'task.schedule', 'task.complete'], $answer['applied']);
        $this->assertSame('Final', $answer['task']['title']);
        $this->assertSame('2026-11-05', $answer['task']['due_date']);
        $this->assertTrue($answer['task']['done']);

        $reopened = $this->ok($this->person, 'update_task', ['task_id' => $task->id, 'done' => false, 'due_date' => null]);
        $this->assertFalse($reopened['task']['done']);
        $this->assertNull($reopened['task']['due_date']);
    }

    public function test_a_viewers_update_is_refused_with_the_role_sentence_and_changes_nothing(): void
    {
        $task = $this->task('Locked');

        $text = $this->refused($this->viewer(), 'update_task', ['task_id' => $task->id, 'title' => 'Hacked']);

        $this->assertStringContainsString(__('app.needs_role', ['role' => mb_strtolower(__('app.role_editor'))]), $text);
        $this->assertSame('Locked', Task::findOrFail($task->id)->title);
    }

    public function test_update_task_unknown_id_and_bad_priority(): void
    {
        $this->assertStringContainsString(__('api.command_target_missing'), $this->refused($this->person, 'update_task', ['task_id' => 999999, 'title' => 'x']));

        $task = $this->task('Fine');
        $this->assertStringContainsString('priority', $this->refused($this->person, 'update_task', ['task_id' => $task->id, 'priority' => 'whenever']));
        $this->assertSame(__('api.mcp_nothing_to_change'), $this->refused($this->person, 'update_task', ['task_id' => $task->id]));
    }

    public function test_a_refusal_midway_says_what_was_applied(): void
    {
        $task = $this->task('Half');

        $text = $this->refused($this->person, 'update_task', ['task_id' => $task->id, 'title' => 'Renamed', 'assigned_to' => (int) $this->admin('agent-outsider')->id]);

        $this->assertStringContainsString(__('api.mcp_applied', ['applied' => 'task.update']), $text);
        $this->assertSame('Renamed', Task::findOrFail($task->id)->title);
    }

    public function test_a_bad_field_applies_nothing(): void
    {
        $task = $this->task('Whole');

        $text = $this->refused($this->person, 'update_task', ['task_id' => $task->id, 'title' => 'Renamed', 'due_date' => 'not-a-date']);

        $this->assertStringContainsString('due date', $text);
        $this->assertStringNotContainsString(__('api.mcp_applied', ['applied' => 'task.update']), $text);
        $this->assertSame('Whole', Task::findOrFail($task->id)->title);
    }

    public function test_update_task_at_alone_keeps_the_section(): void
    {
        $section = (int) $this->spaces->createSection(Space::find($this->space), 'Doing', (int) $this->person->id)->id;
        $this->access->flush();
        $first = $this->task('First');
        $second = $this->task('Second');
        $this->ok($this->person, 'update_task', ['task_id' => $first->id, 'section_id' => $section]);
        $this->ok($this->person, 'update_task', ['task_id' => $second->id, 'section_id' => $section]);

        $answer = $this->ok($this->person, 'update_task', ['task_id' => $second->id, 'at' => 'start']);

        $this->assertSame($section, $answer['task']['section_id']);
        $this->assertSame(['task.move'], $answer['applied']);
    }

    public function test_update_task_moves_a_task_and_its_subtasks_to_another_space(): void
    {
        $other = $this->spaces->create(['name' => 'Office'], (int) $this->person->id);
        $section = (int) $this->spaces->createSection($other, 'Inbox', (int) $this->person->id)->id;
        $this->access->flush();
        $parent = $this->task('Book venue');
        $child = $this->task('Call them', ['parent_task_id' => $parent->id]);

        $answer = $this->ok($this->person, 'update_task', ['task_id' => $parent->id, 'space_id' => (int) $other->id, 'section_id' => $section]);

        $this->assertSame(['task.space', 'task.move'], $answer['applied']);
        $this->assertSame((int) $other->id, $answer['task']['space_id']);
        $this->assertSame('Office', $answer['task']['space']);
        $this->assertSame($section, $answer['task']['section_id']);
        $this->assertSame((int) $other->id, (int) Task::findOrFail($child->id)->space_id);

        // Naming the space it is already in is not a move, and not a refusal either.
        $again = $this->ok($this->person, 'update_task', ['task_id' => $parent->id, 'space_id' => (int) $other->id]);
        $this->assertSame([], $again['applied']);
        $this->assertSame((int) $other->id, $again['task']['space_id']);
    }

    public function test_a_move_the_app_would_refuse_is_a_tool_error_and_moves_nothing(): void
    {
        $owner = $this->admin('agent-elsewhere');
        $this->access->flush();
        $readOnly = $this->spaces->create(['name' => 'Board'], (int) $owner->id);
        $this->spaces->addMember($readOnly, (int) $this->person->id, SpaceMember::ROLE_VIEWER, (int) $owner->id);
        $hidden = $this->spaces->create(['name' => 'Secret'], (int) $owner->id);
        $mine = $this->spaces->create(['name' => 'Office'], (int) $this->person->id);
        $foreignSection = (int) $this->spaces->createSection(Space::find($this->space), 'Here', (int) $this->person->id)->id;
        $this->access->flush();
        $parent = $this->task('Stay');
        $child = $this->task('Sub', ['parent_task_id' => $parent->id]);

        $this->assertStringContainsString(
            __('app.needs_role', ['role' => mb_strtolower(__('app.role_editor'))]),
            $this->refused($this->person, 'update_task', ['task_id' => $parent->id, 'space_id' => (int) $readOnly->id])
        );
        $this->assertSame(__('api.command_target_missing'), $this->refused($this->person, 'update_task', ['task_id' => $parent->id, 'space_id' => (int) $hidden->id]));
        $this->assertSame(
            \App\Services\TaskRuleViolation::sectionBelongsToAnotherSpace()->getMessage(),
            $this->refused($this->person, 'update_task', ['task_id' => $parent->id, 'space_id' => (int) $mine->id, 'section_id' => $foreignSection, 'title' => 'Renamed'])
        );
        $this->assertSame(
            \App\Services\TaskRuleViolation::parentBelongsToAnotherSpace()->getMessage(),
            $this->refused($this->person, 'update_task', ['task_id' => $child->id, 'space_id' => (int) $mine->id])
        );

        $this->assertSame($this->space, (int) Task::findOrFail($parent->id)->space_id);
        $this->assertSame('Stay', Task::findOrFail($parent->id)->title);
        $this->assertSame($this->space, (int) Task::findOrFail($child->id)->space_id);
    }

    public function test_a_move_that_would_strand_the_assignee_is_refused(): void
    {
        $helper = $this->admin('agent-helper');
        $this->spaces->addMember(Space::find($this->space), (int) $helper->id, SpaceMember::ROLE_EDITOR, (int) $this->person->id);
        $other = $this->spaces->create(['name' => 'Office'], (int) $this->person->id);
        $this->access->flush();
        $task = $this->task('Theirs', ['assigned_to' => (int) $helper->id]);

        $text = $this->refused($this->person, 'update_task', ['task_id' => $task->id, 'space_id' => (int) $other->id]);

        $this->assertSame((new \App\Services\AssigneeHasNoAccess((int) $helper->id, (int) $other->id))->getMessage(), $text);
        $this->assertSame($this->space, (int) Task::findOrFail($task->id)->space_id);
    }

    public function test_delete_task_soft_deletes_with_its_subtasks_and_a_viewer_is_refused(): void
    {
        $task = $this->task('Gone');
        $sub = $this->task('Sub', ['parent_task_id' => $task->id]);
        $kept = $this->task('Kept');

        $this->refused($this->viewer(), 'delete_task', ['task_id' => $task->id]);
        $this->assertNotNull(Task::find($task->id));

        $out = $this->ok($this->person, 'delete_task', ['task_id' => $task->id]);
        $this->assertSame($task->id, $out['task_id']);
        $this->assertSoftDeleted('tasks', ['id' => $task->id]);
        $this->assertSoftDeleted('tasks', ['id' => $sub->id]);
        $this->assertNotNull(Task::find($kept->id));

        $this->refused($this->person, 'delete_task', ['task_id' => $task->id]);
    }

    public function test_duplicate_note_and_duplicate_task_copy_beside_the_original_and_a_viewer_is_refused(): void
    {
        $note = $this->note('Plan', 'one');
        $task = $this->task('Ship', ['description' => 'two']);
        $viewer = $this->viewer();

        $this->refused($viewer, 'duplicate_note', ['note_id' => $note->id]);
        $this->refused($viewer, 'duplicate_task', ['task_id' => $task->id]);
        $this->assertSame(1, Note::where('space_id', $this->space)->count());
        $this->assertSame(1, Task::where('space_id', $this->space)->count());

        $copy = $this->ok($this->person, 'duplicate_note', ['note_id' => $note->id]);
        $this->assertSame('Copy of Plan', $copy['title']);
        $this->assertSame('one', Note::findOrFail($copy['note_id'])->body);
        $this->assertSame($this->space, $copy['space_id']);

        $copy = $this->ok($this->person, 'duplicate_task', ['task_id' => $task->id]);
        $this->assertSame('Copy of Ship', $copy['title']);
        $this->assertSame('two', Task::findOrFail($copy['task_id'])->description);

        $this->assertStringContainsString(__('api.command_target_missing'), $this->refused($this->person, 'duplicate_note', ['note_id' => 999999]));
    }

    public function test_comments(): void
    {
        $task = $this->task('Talk');

        $added = $this->ok($this->person, 'add_comment', ['task_id' => $task->id, 'body' => 'First!']);
        $this->assertStringStartsWith('mcp-', (string) Comment::findOrFail($added['comment_id'])->client_token);

        $edited = $this->ok($this->person, 'edit_comment', ['comment_id' => $added['comment_id'], 'body' => 'Second.']);
        $this->assertNotNull($edited['edited_at']);

        $full = $this->ok($this->person, 'get_task', ['task_id' => $task->id]);
        $this->assertSame('Second.', $full['comments'][0]['body']);

        $other = $this->admin('agent-other');
        $this->spaces->addMember(Space::find($this->space), (int) $other->id, SpaceMember::ROLE_EDITOR, (int) $this->person->id);
        $this->access->flush();
        $this->refused($other, 'edit_comment', ['comment_id' => $added['comment_id'], 'body' => 'Mine now']);
        $this->assertSame('Second.', Comment::findOrFail($added['comment_id'])->body);
    }

    public function test_notes_create_get_and_update_with_the_base(): void
    {
        $created = $this->ok($this->person, 'create_note', ['space_id' => $this->space, 'title' => 'Plan', 'body' => 'one']);
        $this->assertStringStartsWith('mcp-', (string) Note::findOrFail($created['note_id'])->client_token);

        $read = $this->ok($this->person, 'get_note', ['note_id' => $created['note_id']]);
        $this->assertSame('one', $read['body']);
        $this->assertSame(sha1('one'), $read['base']);

        $saved = $this->ok($this->person, 'update_note', ['note_id' => $created['note_id'], 'body' => 'two', 'base' => $read['base']]);
        $this->assertNull($saved['forked']);
        $this->assertSame('two', Note::findOrFail($created['note_id'])->body);
    }

    public function test_an_empty_body_update_leaves_the_previous_body_restorable(): void
    {
        $note = $this->note('Plan', 'one');
        $base = $this->ok($this->person, 'get_note', ['note_id' => $note->id])['base'];

        // The person's own edit inside ten minutes: no version of it is kept by the command.
        app(TaskNoteService::class)->update($note->fresh(), ['body' => 'person text v2'], (int) $this->person->id);
        $base = $this->ok($this->person, 'get_note', ['note_id' => $note->id])['base'];

        $this->ok($this->person, 'update_note', ['note_id' => $note->id, 'body' => '', 'base' => $base]);

        $this->assertSame('', (string) Note::findOrFail($note->id)->body);
        $this->assertContains('person text v2', DB::table('note_versions')->where('note_id', $note->id)->pluck('body')->all());
    }

    public function test_a_stale_base_writes_nothing_and_a_body_needs_a_base(): void
    {
        $note = $this->note('Plan', 'one');
        $base = $this->ok($this->person, 'get_note', ['note_id' => $note->id])['base'];

        // The person edits it themselves, inside the ten minutes the version lock ignores.
        app(TaskNoteService::class)->update($note->fresh(), ['body' => 'theirs'], (int) $this->person->id);

        $text = $this->refused($this->person, 'update_note', ['note_id' => $note->id, 'body' => 'agent', 'base' => $base]);
        $this->assertSame(__('api.mcp_note_changed'), $text);
        $this->assertSame('theirs', Note::findOrFail($note->id)->body);
        $this->assertSame(1, Note::where('space_id', $this->space)->count(), 'no fork');

        $this->assertSame(__('api.mcp_base_required'), $this->refused($this->person, 'update_note', ['note_id' => $note->id, 'body' => 'agent']));
        $this->assertSame('theirs', Note::findOrFail($note->id)->body);
    }

    public function test_find_tasks_and_find_notes_are_bounded_and_say_so(): void
    {
        foreach (['a', 'b', 'c'] as $suffix) {
            $this->task('Ribbon ' . $suffix);
            $this->note('Ribbon note ' . $suffix, 'ribbon');
        }

        $tasks = $this->ok($this->person, 'find_tasks', ['q' => 'ribbon', 'limit' => 2]);
        $this->assertCount(2, $tasks['tasks']);
        $this->assertTrue($tasks['truncated']);

        $notes = $this->ok($this->person, 'find_notes', ['q' => 'ribbon', 'limit' => 2]);
        $this->assertCount(2, $notes['notes']);
        $this->assertTrue($notes['truncated']);

        $all = $this->ok($this->person, 'find_tasks', ['q' => 'ribbon']);
        $this->assertCount(3, $all['tasks']);
        $this->assertFalse($all['truncated']);
    }

    public function test_find_tasks_hides_done_unless_asked_and_refuses_bad_values(): void
    {
        $done = $this->task('Ribbon done');
        $this->task('Ribbon open');
        $this->tasks->complete($done, (int) $this->person->id);

        $this->assertSame(['Ribbon open'], array_column($this->ok($this->person, 'find_tasks', ['q' => 'ribbon'])['tasks'], 'title'));
        $this->assertCount(2, $this->ok($this->person, 'find_tasks', ['q' => 'ribbon', 'include_done' => true])['tasks']);

        $this->assertStringContainsString('due', $this->refused($this->person, 'find_tasks', ['due' => 'someday']));
        $this->assertStringContainsString('assignee', $this->refused($this->person, 'find_tasks', ['assignee' => 'everyone']));
        $this->assertStringContainsString('priority', $this->refused($this->person, 'find_tasks', ['priority' => 'meh']));
    }

    public function test_get_task_carries_subtasks_and_a_stranger_is_told_not_found(): void
    {
        $parent = $this->task('Parent');
        $this->task('Child', ['parent_task_id' => $parent->id]);

        $full = $this->ok($this->person, 'get_task', ['task_id' => $parent->id]);
        $this->assertSame(['Child'], array_column($full['subtasks'], 'title'));

        $this->assertStringContainsString(__('api.command_target_missing'), $this->refused($this->memberless('agent-nobody'), 'get_task', ['task_id' => $parent->id]));
    }
}
