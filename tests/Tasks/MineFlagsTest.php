<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\Mine\MineFlags;
use App\Services\MyTaskQuery;
use App\Services\OverviewDigest;
use App\Services\SpaceFilters;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Pin, snooze, someday — `mine_flags` (dev-docs/2026-10-12-simpler-surface-features.md
 * D1–D4, Data model): the web route and the `task.flags` command, one state at
 * a time, the live-pin limit, viewers, and the one server definition of held.
 *
 * The list cases (Mine, Focus, Home, the digest) are B3a's and live below them.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/MineFlagsTest.php
 */
final class MineFlagsTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private User $owner;
    private Space $board;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-10-12T10:00:00Z'));
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();
        $this->board = $this->spaces->create(['name' => 'Team'], (int) $this->owner->id);
        $this->access->flush();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function task(string $title = 'Book the venue'): int
    {
        $id = (int) $this->tasks->create((int) $this->board->id, ['title' => $title], (int) $this->owner->id)->id;
        $this->access->flush();

        return $id;
    }

    /** @param array<string, mixed> $body */
    private function flags(User $user, int $taskId, array $body): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->actingAs($user)->postJson("/mine/items/{$taskId}/flags", $body);
    }

    /** @param array<string, mixed> $args */
    private function command(User $user, array $args): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => 'task.flags', 'args' => $args]],
        ], ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken])->assertOk();
    }

    /** @return array<int, array<string, mixed>> */
    private function rows(): array
    {
        return DB::table('mine_flags')->orderBy('user_id')->orderBy('task_id')
            ->get(['user_id', 'task_id', 'pinned_at', 'snoozed_until', 'parked_at'])
            ->map(fn ($row): array => (array) $row)->all();
    }

    public function test_the_route_sets_one_state_at_a_time_and_clearing_the_last_deletes_the_row(): void
    {
        $taskId = $this->task();

        $this->flags($this->owner, $taskId, ['pinned' => true])->assertOk()
            ->assertJsonPath('flags.snoozed_until', null);
        $this->assertNotNull($this->rows()[0]['pinned_at']);

        $this->flags($this->owner, $taskId, ['snoozed_until' => '2026-10-17'])->assertOk()
            ->assertJsonPath('flags.snoozed_until', '2026-10-17')
            ->assertJsonPath('flags.pinned_at', null);

        $this->flags($this->owner, $taskId, ['parked' => true])->assertOk()
            ->assertJsonPath('flags.snoozed_until', null);
        $this->assertNotNull($this->rows()[0]['parked_at']);

        // An absent key is unchanged; clearing the one that is set removes the row.
        $this->flags($this->owner, $taskId, ['pinned' => false])->assertOk();
        $this->assertCount(1, $this->rows());
        $this->flags($this->owner, $taskId, ['parked' => null])->assertOk();
        $this->assertSame([], $this->rows());

        $this->flags($this->owner, $taskId, ['snoozed_until' => 'friday'])->assertStatus(422);
    }

    public function test_the_command_replays_onto_the_same_state_and_keeps_the_pin_stamp(): void
    {
        $taskId = $this->task();

        $first = $this->command($this->owner, ['task_id' => $taskId, 'pinned' => true])
            ->assertJsonPath('results.0.status', 'ok')
            ->json('results.0.data.pinned_at');

        Carbon::setTestNow(Carbon::parse('2026-10-12T11:00:00Z'));
        $this->command($this->owner, ['task_id' => $taskId, 'pinned' => true])
            ->assertJsonPath('results.0.data.pinned_at', $first);

        $this->assertCount(1, $this->rows());
    }

    public function test_a_thirteenth_live_pin_is_refused_and_finished_binned_or_unseen_pins_do_not_count(): void
    {
        $ids = array_map(fn (int $n): int => $this->task("T{$n}"), range(1, 15));

        foreach (array_slice($ids, 0, 12) as $id) {
            $this->flags($this->owner, $id, ['pinned' => true])->assertOk();
        }

        $this->flags($this->owner, $ids[12], ['pinned' => true])->assertStatus(422);
        $this->command($this->owner, ['task_id' => $ids[12], 'pinned' => true])
            ->assertJsonPath('results.0.status', 'error');
        // Re-pinning one already pinned is not a new pin.
        $this->flags($this->owner, $ids[0], ['pinned' => true])->assertOk();

        // Done, binned, and on a board the reader lost: inert, not counted.
        DB::table('tasks')->where('id', $ids[0])->update(['completed_at' => now()]);
        DB::table('tasks')->where('id', $ids[1])->update(['deleted_at' => now()]);
        $this->flags($this->owner, $ids[12], ['pinned' => true])->assertOk();
        $this->flags($this->owner, $ids[13], ['pinned' => true])->assertOk();
        $this->flags($this->owner, $ids[14], ['pinned' => true])->assertStatus(422);

        // A pin on a task the reader cannot see does not count either.
        $other = $this->admin('other');
        $this->access->flush();
        $theirs = $this->spaces->create(['name' => 'Theirs'], (int) $other->id);
        $this->access->flush();
        $hidden = (int) $this->tasks->create((int) $theirs->id, ['title' => 'Hidden'], (int) $other->id)->id;
        DB::table('mine_flags')->insert([
            'user_id' => (int) $this->owner->id, 'task_id' => $hidden, 'pinned_at' => now(), 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->flags($this->owner, $ids[13], ['pinned' => false])->assertOk();
        $this->flags($this->owner, $ids[14], ['pinned' => true])->assertOk();
    }

    public function test_a_viewer_flags_for_themselves_and_nobody_elses_row_moves(): void
    {
        $taskId = $this->task();
        $viewer = $this->admin('viewer');
        $this->access->flush();
        $this->spaces->addMember($this->board, (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();

        $this->flags($this->owner, $taskId, ['parked' => true])->assertOk();
        $this->flags($viewer, $taskId, ['pinned' => true])->assertOk();
        $this->flags($viewer, $taskId, ['pinned' => false])->assertOk();

        $rows = $this->rows();
        $this->assertCount(1, $rows);
        $this->assertSame((int) $this->owner->id, (int) $rows[0]['user_id']);
        $this->assertNotNull($rows[0]['parked_at']);

        $stranger = $this->admin('stranger');
        $this->flags($stranger, $taskId, ['pinned' => true])->assertNotFound();
        $this->command($stranger, ['task_id' => $taskId, 'pinned' => true])->assertJsonPath('results.0.status', 'error');
        $this->assertCount(1, $this->rows());
    }

    /** The Pinned preset shows what the list's band shows: a pin off the plate too. */
    public function test_pinned_only_includes_a_pin_that_is_not_on_the_plate(): void
    {
        [$pinned, $plain] = [$this->task('Pin'), $this->task('Plain')];
        app(MineFlags::class)->set((int) $this->owner->id, Task::findOrFail($pinned), ['pinned' => true]);

        $ids = app(\App\Services\MyTaskQuery::class)
            ->tasks((int) $this->owner->id, [], \App\Services\MyTaskQuery::SCOPE_ALL, \App\Services\SpaceFilters::from(['pinned' => 'only']))
            ->pluck('id')->map(fn ($id): int => (int) $id)->all();

        $this->assertSame([$pinned], $ids);
        $this->assertNotContains($plain, $ids);
    }

    public function test_held_is_parked_or_snoozed_past_the_readers_today(): void
    {
        [$snoozed, $parked, $pinned, $plain] = [$this->task('S'), $this->task('P'), $this->task('Pin'), $this->task('Plain')];
        $flags = app(MineFlags::class);
        $me = (int) $this->owner->id;

        $flags->set($me, Task::findOrFail($snoozed), ['snoozed_until' => '2026-10-13']);
        $flags->set($me, Task::findOrFail($parked), ['parked' => true]);
        $flags->set($me, Task::findOrFail($pinned), ['pinned' => true]);

        $shown = fn (string $today): array => Task::query()->whereIn('id', [$snoozed, $parked, $pinned, $plain])
            ->notHeldBy($me, $today)->orderBy('id')->pluck('id')->all();
        $held = fn (string $today): array => Task::query()->heldBy($me, $today)->orderBy('id')->pluck('id')->all();

        $this->assertSame([$pinned, $plain], $shown('2026-10-12'));
        $this->assertSame([$snoozed, $parked], $held('2026-10-12'));
        // Back on its day.
        $this->assertSame([$snoozed, $pinned, $plain], $shown('2026-10-13'));
        // Somebody else's flags hold nothing for this reader.
        $this->assertSame([$snoozed, $parked, $pinned, $plain], Task::query()->whereIn('id', [$snoozed, $parked, $pinned, $plain])
            ->notHeldBy($me + 1000, '2026-10-12')->orderBy('id')->pluck('id')->all());
    }

    /** An open task assigned to the owner, due today (the fixed test clock). */
    private function mineTask(string $title, ?string $due = '2026-10-12'): int
    {
        $id = (int) $this->tasks->create((int) $this->board->id, [
            'title' => $title,
            'assigned_to' => (int) $this->owner->id,
            'due_date' => $due,
        ], (int) $this->owner->id)->id;
        $this->access->flush();

        return $id;
    }

    /** @return array<int, int> */
    private function plate(array $query = []): array
    {
        $me = (int) $this->owner->id;

        return app(MyTaskQuery::class)
            ->tasks($me, $this->spaces->personalSpaceIds($me), MyTaskQuery::SCOPE_ALL, SpaceFilters::from($query))
            ->pluck('id')->map(fn ($id): int => (int) $id)->sort()->values()->all();
    }

    public function test_a_held_task_leaves_the_plate_and_the_masthead_and_held_only_finds_it(): void
    {
        [$plain, $snoozed, $parked, $pinned] = [$this->mineTask('Plain'), $this->mineTask('Snoozed'), $this->mineTask('Parked'), $this->mineTask('Pinned')];
        $flags = app(MineFlags::class);
        $me = (int) $this->owner->id;

        $flags->set($me, Task::findOrFail($snoozed), ['snoozed_until' => '2026-10-14']);
        $flags->set($me, Task::findOrFail($parked), ['parked' => true]);
        $flags->set($me, Task::findOrFail($pinned), ['pinned' => true]);

        $this->assertSame([$plain, $pinned], $this->plate());
        $this->assertSame([$snoozed, $parked], $this->plate(['held' => 'only']));
        $this->assertSame([$pinned], $this->plate(['pinned' => 'only']));

        // The masthead's open-today count follows the same hide.
        $this->assertSame(2, app(OverviewDigest::class)->urgency($me)['today']);

        // The pin band is its own read, newest first, and ignores the plate.
        $this->assertSame([$pinned], app(MyTaskQuery::class)->pinned($me, $this->spaces->personalSpaceIds($me))->pluck('id')->map(fn ($id): int => (int) $id)->all());

        // Back on its day, in the reader's zone.
        Carbon::setTestNow(Carbon::parse('2026-10-14T10:00:00Z'));
        $this->assertSame([$plain, $snoozed, $pinned], $this->plate());
    }

    public function test_the_held_list_rows_carry_when_they_come_back_and_no_other_list_does(): void
    {
        [$snoozed, $parked, $plain] = [$this->mineTask('Snoozed'), $this->mineTask('Parked'), $this->mineTask('Plain')];
        $flags = app(MineFlags::class);
        $me = (int) $this->owner->id;
        $flags->set($me, Task::findOrFail($snoozed), ['snoozed_until' => '2026-10-14']);
        $flags->set($me, Task::findOrFail($parked), ['parked' => true]);

        $this->assertSame([$snoozed => '2026-10-14', $parked => null], MineFlags::heldDays($me, '2026-10-12'));
        $this->assertSame([$parked => null], MineFlags::heldDays($me, '2026-10-14'));

        $held = $this->actingAs($this->owner)->get('/mine?view=list&held=only')->assertStatus(200)->inertiaProps();
        $rows = collect($held['tasks'])->merge($held['assignedGroup']['tasks'])->keyBy('id');
        $this->assertSame(['until' => '2026-10-14'], $rows[$snoozed]['held']);
        $this->assertSame(['until' => null], $rows[$parked]['held']);

        $plate = $this->actingAs($this->owner)->get('/mine?view=list')->assertStatus(200)->inertiaProps();
        $this->assertArrayNotHasKey('held', collect($plate['tasks'])->merge($plate['assignedGroup']['tasks'])->firstWhere('id', $plain));
    }

    public function test_the_others_assignee_filter_means_assigned_and_not_to_me(): void
    {
        $mine = $this->mineTask('Mine');
        $other = $this->admin('other');
        $this->access->flush();
        $this->spaces->addMember($this->board, (int) $other->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();
        $theirs = (int) $this->tasks->create((int) $this->board->id, ['title' => 'Theirs', 'assigned_to' => (int) $other->id], (int) $this->owner->id)->id;
        $this->tasks->create((int) $this->board->id, ['title' => 'Nobody'], (int) $this->owner->id);

        $ids = Task::query()->where('title', '!=', 'zzz');
        SpaceFilters::from(['assignee' => 'others'])->apply($ids, (int) $this->owner->id);

        $this->assertSame([$theirs], $ids->pluck('id')->map(fn ($id): int => (int) $id)->all());
        $this->assertNotContains($mine, $ids->pluck('id')->all());
    }
}
