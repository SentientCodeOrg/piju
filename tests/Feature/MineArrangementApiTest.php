<?php

namespace Tests\Feature;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\DefaultWorkspace;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The reader's own My tasks arrangement over the API — batch B1b of
 * dev-docs/2026-09-23-desktop-mine-unified-list.md: `mine_links` and
 * `mine_label_task` on the feed (default workspace only, whole set, the
 * reader's own rows on tasks they can see), and the `task.place` /
 * `task.mine_labels` commands that write them as the web's
 * `MineItemController` does.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/MineArrangementApiTest.php
 */
final class MineArrangementApiTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private User $reader;
    private Space $team;
    private Space $personal;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->reader = $this->admin('reader');
        $this->access->flush();

        $this->team = $this->spaces->create(['name' => 'Team'], (int) $this->reader->id);
        $this->personal = $this->spaces->personalFor((int) $this->reader->id);
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create((int) $this->team->id, ['title' => 'Book the venue'], (int) $this->reader->id)->id;
        $this->access->flush();
    }

    private function sync(User $user, array $headers = [], array $query = []): TestResponse
    {
        Route::getRoutes()->getByName('api.v1.tasks.sync')?->flushController();
        $this->app['auth']->forgetGuards();

        $url = '/api/v1/tasks/sync' . ($query === [] ? '' : '?' . http_build_query($query));

        return $this->getJson($url, $headers + [
            'Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken,
        ])->assertOk();
    }

    /** @param array<string, mixed> $args */
    private function command(User $user, string $type, array $args): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => $type, 'args' => $args]],
        ], ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken])->assertOk();
    }

    private function section(string $name, bool $done = false): int
    {
        $id = (int) $this->spaces->createSection($this->personal, $name, (int) $this->reader->id, $done)->id;
        $this->access->flush();

        return $id;
    }

    private function completed(): bool
    {
        return DB::table('tasks')->where('id', $this->taskId)->value('completed_at') !== null;
    }

    public function test_the_default_answer_carries_the_readers_placement_and_labels_with_the_tasks_workspace(): void
    {
        $later = $this->section('Later');
        $label = (int) $this->spaces->createLabel($this->personal, 'Mine', '#00aa00', (int) $this->reader->id)->id;
        $this->command($this->reader, 'task.place', ['task_id' => $this->taskId, 'section_id' => $later]);
        $this->command($this->reader, 'task.mine_labels', ['task_id' => $this->taskId, 'label_ids' => [$label]]);

        $body = $this->sync($this->reader)->json();

        $this->assertSame([[
            'tenant_id' => self::TENANT,
            'task_id' => $this->taskId,
            'section_id' => $later,
            'rank' => DB::table('mine_links')->where('task_id', $this->taskId)->value('rank'),
        ]], $body['mine_links']);
        $this->assertSame([['tenant_id' => self::TENANT, 'task_id' => $this->taskId, 'label_id' => $label]], $body['mine_label_task']);
    }

    /** ⚠️ `home_cards`' rule: the person's rows ride one answer, never every membership's. */
    public function test_a_second_workspaces_answer_has_neither_key(): void
    {
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha', ownerId: (int) $this->reader->id);
        $beta = $provisioner->workspace('Beta', ownerId: (int) $this->reader->id);
        DefaultWorkspace::set((int) $this->reader->id, $alpha);

        $default = $this->sync($this->reader, ['X-Tenant-Id' => (string) $alpha])->json();
        $this->assertArrayHasKey('mine_links', $default);
        $this->assertArrayHasKey('mine_label_task', $default);

        $other = $this->sync($this->reader, ['X-Tenant-Id' => (string) $beta])->json();
        $this->assertArrayNotHasKey('mine_links', $other);
        $this->assertArrayNotHasKey('mine_label_task', $other);
    }

    public function test_another_persons_rows_and_tasks_the_reader_cannot_see_never_appear(): void
    {
        $colleague = $this->admin('colleague');
        $this->access->flush();
        $hidden = (int) $this->tasks->create(
            (int) $this->spaces->create(['name' => 'Private'], (int) $colleague->id)->id,
            ['title' => 'Not yours'],
            (int) $colleague->id
        )->id;
        $this->access->flush();

        // The colleague's own placement and label on a task the reader CAN see,
        // and a stale placement of the reader's on a task they cannot.
        DB::table('mine_links')->insert([
            ['user_id' => (int) $colleague->id, 'task_id' => $this->taskId, 'mine_section_id' => null, 'rank' => 'a'],
            ['user_id' => (int) $this->reader->id, 'task_id' => $hidden, 'mine_section_id' => null, 'rank' => 'b'],
        ]);
        DB::table('mine_label_task')->insert([
            ['user_id' => (int) $colleague->id, 'task_id' => $this->taskId, 'mine_label_id' => 99],
            ['user_id' => (int) $this->reader->id, 'task_id' => $hidden, 'mine_label_id' => 98],
        ]);

        $body = $this->sync($this->reader)->json();

        $this->assertSame([], $body['mine_links']);
        $this->assertSame([], $body['mine_label_task']);
    }

    public function test_a_placement_moves_no_board_link_and_replays_as_a_no_op(): void
    {
        $later = $this->section('Later');
        $before = DB::table('space_links')->where('task_id', $this->taskId)->orderBy('id')->get()->toArray();

        $first = $this->command($this->reader, 'task.place', ['task_id' => $this->taskId, 'section_id' => $later]);
        $second = $this->command($this->reader, 'task.place', ['task_id' => $this->taskId, 'section_id' => $later]);

        $this->assertSame('ok', $first->json('results.0.status'));
        $this->assertSame('ok', $second->json('results.0.status'));
        $this->assertSame($later, $second->json('results.0.data.section_id'));
        $this->assertSame(1, DB::table('mine_links')->where('task_id', $this->taskId)->count());
        $this->assertEquals($before, DB::table('space_links')->where('task_id', $this->taskId)->orderBy('id')->get()->toArray());
        $this->assertFalse($this->completed());
    }

    public function test_entering_a_done_section_completes_and_leaving_it_reopens(): void
    {
        $done = $this->section('Done', true);
        $later = $this->section('Later');

        $in = $this->command($this->reader, 'task.place', ['task_id' => $this->taskId, 'section_id' => $done]);
        $this->assertTrue($in->json('results.0.data.completed'));
        $this->assertTrue($this->completed());

        // A replay of the same placement leaves it done.
        $this->command($this->reader, 'task.place', ['task_id' => $this->taskId, 'section_id' => $done]);
        $this->assertTrue($this->completed());

        $out = $this->command($this->reader, 'task.place', ['task_id' => $this->taskId, 'section_id' => $later]);
        $this->assertFalse($out->json('results.0.data.completed'));
        $this->assertFalse($this->completed());
    }

    public function test_a_section_off_the_personal_board_is_refused_and_writes_nothing(): void
    {
        $teamSection = (int) $this->spaces->createSection($this->team, 'Team lane', (int) $this->reader->id)->id;
        $this->access->flush();

        $response = $this->command($this->reader, 'task.place', ['task_id' => $this->taskId, 'section_id' => $teamSection]);

        $this->assertSame('rule_violation', $response->json('results.0.error.code'));
        $this->assertSame(0, DB::table('mine_links')->count());
    }

    public function test_the_section_key_is_required(): void
    {
        $response = $this->command($this->reader, 'task.place', ['task_id' => $this->taskId]);

        $this->assertNotSame('ok', $response->json('results.0.status'));
        $this->assertSame(0, DB::table('mine_links')->count());
    }

    public function test_personal_labels_replace_the_set_drop_foreign_ids_and_replay_alike(): void
    {
        $mine = (int) $this->spaces->createLabel($this->personal, 'Mine', null, (int) $this->reader->id)->id;
        $team = (int) $this->spaces->createLabel($this->team, 'Team', null, (int) $this->reader->id)->id;
        $this->access->flush();

        $first = $this->command($this->reader, 'task.mine_labels', ['task_id' => $this->taskId, 'label_ids' => [$mine, $team]]);
        $this->command($this->reader, 'task.mine_labels', ['task_id' => $this->taskId, 'label_ids' => [$mine, $team]]);

        $this->assertSame([$mine], $first->json('results.0.data.label_ids'));
        $this->assertSame([$mine], DB::table('mine_label_task')->where('task_id', $this->taskId)->pluck('mine_label_id')->map('intval')->all());

        $this->command($this->reader, 'task.mine_labels', ['task_id' => $this->taskId, 'label_ids' => []]);
        $this->assertSame(0, DB::table('mine_label_task')->count());
    }

    public function test_a_placement_on_a_task_the_reader_lost_access_to_never_ships(): void
    {
        $colleague = $this->admin('colleague');
        $this->access->flush();
        $shared = $this->spaces->create(['name' => 'Shared'], (int) $colleague->id);
        $this->spaces->addMember($shared, (int) $this->reader->id, SpaceMember::ROLE_EDITOR, (int) $colleague->id);
        $sharedTask = (int) $this->tasks->create((int) $shared->id, ['title' => 'On the shared board'], (int) $colleague->id)->id;
        $this->access->flush();

        $this->command($this->reader, 'task.place', ['task_id' => $sharedTask, 'section_id' => null]);
        $this->assertSame(1, DB::table('mine_links')->count());

        $this->spaces->removeMember($shared, (int) $this->reader->id, (int) $colleague->id);
        $this->access->flush();

        $body = $this->sync($this->reader)->json();

        $this->assertSame([], $body['mine_links']);
    }

    public function test_a_soft_deleted_tasks_placement_never_ships(): void
    {
        $later = $this->section('Later');
        $this->command($this->reader, 'task.place', ['task_id' => $this->taskId, 'section_id' => $later]);
        $this->assertSame(1, DB::table('mine_links')->count());

        $task = Task::find($this->taskId);
        $this->tasks->delete($task, (int) $this->reader->id);
        $this->access->flush();

        $body = $this->sync($this->reader)->json();

        $this->assertSame([], $body['mine_links']);
    }

    public function test_the_retention_cut_applies_to_the_readers_placements_and_labels(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-05-01T12:00:00Z'));

        $later = $this->section('Later');
        $label = (int) $this->spaces->createLabel($this->personal, 'History', null, (int) $this->reader->id)->id;
        $this->command($this->reader, 'task.place', ['task_id' => $this->taskId, 'section_id' => $later]);
        $this->command($this->reader, 'task.mine_labels', ['task_id' => $this->taskId, 'label_ids' => [$label]]);
        $task = Task::find($this->taskId);
        $this->tasks->complete($task, (int) $this->reader->id);
        $this->access->flush();

        Carbon::setTestNow(Carbon::parse('2026-09-19T12:00:00Z'));

        $unfiltered = $this->sync($this->reader)->json();
        $this->assertNotSame([], $unfiltered['mine_links']);
        $this->assertNotSame([], $unfiltered['mine_label_task']);

        $filtered = $this->sync($this->reader, [], [
            'retain_completed_since' => '2026-06-21',
            'calendar_from' => '2025-09-19',
            'calendar_to' => '2027-09-19',
        ])->json();

        $this->assertSame([], $filtered['mine_links']);
        $this->assertSame([], $filtered['mine_label_task']);

        Carbon::setTestNow();
    }

    public function test_placing_a_task_the_reader_cannot_see_answers_not_found_and_writes_nothing(): void
    {
        $colleague = $this->admin('colleague');
        $this->access->flush();
        $hidden = (int) $this->tasks->create(
            (int) $this->spaces->create(['name' => 'Private'], (int) $colleague->id)->id,
            ['title' => 'Not yours'],
            (int) $colleague->id
        )->id;
        $this->access->flush();

        $response = $this->command($this->reader, 'task.place', ['task_id' => $hidden, 'section_id' => null]);

        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(0, DB::table('mine_links')->count());
    }
}
