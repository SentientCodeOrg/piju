<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\Mine\MineFlags;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Carbon;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The fix round's guards on `mine_flags`: a snooze must end after the reader's
 * today, the pin limit's sentence names its number, the shared `mineFlags`
 * prop the web row menu reads, and the Mine list's Pinned band obeying the
 * list's own search and filters.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/MineFlagsGuardsTest.php
 */
final class MineFlagsGuardsTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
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
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();
        $this->board = $spaces->create(['name' => 'Team'], (int) $this->owner->id);
        $this->access->flush();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function task(string $title): int
    {
        $id = (int) $this->tasks->create((int) $this->board->id, [
            'title' => $title,
            'assigned_to' => (int) $this->owner->id,
        ], (int) $this->owner->id)->id;
        $this->access->flush();

        return $id;
    }

    /** @param array<string, mixed> $body */
    private function flags(int $taskId, array $body): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->actingAs($this->owner)->postJson("/mine/items/{$taskId}/flags", $body);
    }

    public function test_a_snooze_ending_today_or_before_is_refused_on_the_route_and_the_command(): void
    {
        $taskId = $this->task('Book the venue');
        $this->flags($taskId, ['pinned' => true])->assertOk();

        $this->flags($taskId, ['snoozed_until' => '2026-10-12'])->assertStatus(422);
        $this->flags($taskId, ['snoozed_until' => '2026-10-01'])->assertStatus(422);

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => 'task.flags', 'args' => ['task_id' => $taskId, 'snoozed_until' => '2026-10-12']]],
        ], ['Authorization' => 'Bearer ' . $this->owner->createToken('probe')->plainTextToken])
            ->assertOk()->assertJsonPath('results.0.status', 'error');

        // Refused, so the pin it would have cleared is still there.
        $this->assertNotNull(app(MineFlags::class)->of((int) $this->owner->id, $taskId)['pinned_at']);
        $this->flags($taskId, ['snoozed_until' => '2026-10-13'])->assertOk()->assertJsonPath('flags.snoozed_until', '2026-10-13');
    }

    public function test_the_pin_limit_sentence_names_the_limit(): void
    {
        $this->assertStringContainsString((string) MineFlags::PIN_LIMIT, \App\Services\TaskRuleViolation::pinLimitReached(MineFlags::PIN_LIMIT)->getMessage());
        $this->assertStringNotContainsString(':count', __('app.js.pin_limit_reached', ['count' => MineFlags::PIN_LIMIT]));
    }

    public function test_every_page_carries_the_readers_pins_holds_and_today(): void
    {
        [$pinned, $snoozed, $parked, $plain] = [$this->task('Pin'), $this->task('Snooze'), $this->task('Park'), $this->task('Plain')];
        $flags = app(MineFlags::class);
        $me = (int) $this->owner->id;
        $flags->set($me, Task::findOrFail($pinned), ['pinned' => true]);
        $flags->set($me, Task::findOrFail($snoozed), ['snoozed_until' => '2026-10-14']);
        $flags->set($me, Task::findOrFail($parked), ['parked' => true]);

        $prop = $this->actingAs($this->owner)->get('/mine?view=board')->assertStatus(200)->inertiaProps()['mineFlags'];

        $this->assertSame([$pinned], $prop['pinned']);
        $this->assertEqualsCanonicalizing([$snoozed, $parked], $prop['held']);
        $this->assertSame('2026-10-12', $prop['today']);
        $this->assertNotContains($plain, [...$prop['pinned'], ...$prop['held']]);
    }

    public function test_the_list_band_obeys_the_search_and_is_not_drawn_on_the_pinned_or_held_lists(): void
    {
        [$invoice, $venue] = [$this->task('Send the invoice'), $this->task('Book the venue')];
        $flags = app(MineFlags::class);
        $me = (int) $this->owner->id;
        $flags->set($me, Task::findOrFail($invoice), ['pinned' => true]);
        $flags->set($me, Task::findOrFail($venue), ['pinned' => true]);

        $band = fn (string $query): array => collect($this->actingAs($this->owner)->get('/mine?view=list' . $query)
            ->assertStatus(200)->inertiaProps()['pinned'])->pluck('id')->map(fn ($id): int => (int) $id)->sort()->values()->all();

        $this->assertSame(collect([$invoice, $venue])->sort()->values()->all(), $band(''));
        $this->assertSame([$invoice], $band('&q=invoice'));
        $this->assertSame([], $band('&priority=urgent'));
        $this->assertSame([], $band('&pinned=only'));
        $this->assertSame([], $band('&held=only'));
    }
}
