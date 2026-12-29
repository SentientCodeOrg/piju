<?php

namespace Tests\Feature\Mcp;

use App\Models\Habit;
use App\Models\HabitCheckin;
use App\Models\HabitRewardEntry;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\HabitService;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The habit and stats tools, over HTTP. `dev-docs/2026-10-03-mcp-organise-tools.md` §3.
 * Frozen at 2026-10-03 12:30 UTC: Auckland is already on the 4th.
 *
 * @package Tests\Feature\Mcp
 */
final class McpHabitsStatsTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private User $kiwi;
    private User $other;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildSchema();
        $this->travelTo(Carbon::parse('2026-10-03 12:30:00', 'UTC'));

        $this->access = app(TaskAccessService::class);
        $this->kiwi = $this->admin('habit-kiwi');
        $this->other = $this->admin('habit-other');
        DB::table('users')->where('id', $this->kiwi->id)->update(['timezone' => 'Pacific/Auckland']);
        app()->forgetInstance(\App\Contracts\HostClock::class);
    }

    /** @param array<string, mixed> $arguments */
    private function invoke(User $user, string $tool, array $arguments = [], array $abilities = [DeviceTokens::MCP]): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], ['Authorization' => 'Bearer ' . $user->createToken('agent', $abilities)->plainTextToken]);
    }

    /** @return array<string, mixed> */
    private function ok(User $user, string $tool, array $arguments = []): array
    {
        $response = $this->invoke($user, $tool, $arguments)->assertOk();
        $this->assertFalse((bool) $response->json('result.isError'), (string) $response->json('result.content.0.text'));

        return $response->json('result.structuredContent');
    }

    private function refused(User $user, string $tool, array $arguments = []): string
    {
        $response = $this->invoke($user, $tool, $arguments)->assertOk();
        $this->assertTrue((bool) $response->json('result.isError'), (string) $response->json('result.content.0.text'));

        return (string) $response->json('result.content.0.text');
    }

    /** @param array<string, mixed> $data */
    private function habit(User $user, array $data = []): Habit
    {
        return app(HabitService::class)->create((int) $user->id, $data + ['title' => 'Run']);
    }

    public function test_list_habits_is_an_allowlist_in_the_persons_day(): void
    {
        $this->habit($this->kiwi);
        $this->habit($this->other, ['title' => 'Theirs']);

        $out = $this->ok($this->kiwi, 'list_habits');

        $this->assertSame(['today', 'enabled', 'habits'], array_keys($out));
        $this->assertSame('2026-10-04', $out['today']);
        $this->assertSame(['Run'], array_column($out['habits'], 'title'));
        $this->assertSame(['id', 'title', 'color', 'frequency', 'schedule', 'goal', 'streak', 'longest_streak', 'paused_until', 'ends_on', 'today', 'week'], array_keys($out['habits'][0]));
        $this->assertSame(['expected', 'amount', 'met', 'skipped'], array_keys($out['habits'][0]['today']));
        $this->assertSame(['day', 'expected', 'amount', 'skipped'], array_keys($out['habits'][0]['week'][0]));
    }

    public function test_list_habits_writes_nothing_and_hides_an_ended_habit(): void
    {
        $ended = $this->habit($this->kiwi, ['title' => 'Over', 'starts_on' => '2026-09-01', 'duration_kind' => Habit::DURATION_CUSTOM, 'ends_on' => '2026-09-10', 'reward_enabled' => true, 'reward_unit' => 5]);
        $running = $this->habit($this->kiwi, ['title' => 'Going', 'starts_on' => '2026-09-25', 'reward_enabled' => true, 'reward_unit' => 5]);
        Habit::query()->whereIn('id', [$ended->id, $running->id])->update(['reward_started_on' => '2026-09-01']);
        $before = HabitRewardEntry::query()->count();

        $out = $this->ok($this->kiwi, 'list_habits');

        $this->assertSame(['Going'], array_column($out['habits'], 'title'));
        $this->assertNull($ended->fresh()->archived_at);
        $this->assertSame($before, HabitRewardEntry::query()->count());

        // The control: the screen's own read does settle and archive, so the above is the parameter's doing.
        app(HabitService::class)->forScreen((int) $this->kiwi->id);
        $this->assertNotNull($ended->fresh()->archived_at);
        $this->assertGreaterThan($before, HabitRewardEntry::query()->count());
        $this->assertNotNull($running->fresh());
    }

    public function test_check_in_defaults_to_the_persons_day_and_future_days_are_refused(): void
    {
        $habit = $this->habit($this->kiwi);

        $out = $this->ok($this->kiwi, 'check_in_habit', ['habit_id' => $habit->id]);

        $this->assertSame(['habit_id' => (int) $habit->id, 'day' => '2026-10-04', 'amount' => 1], array_intersect_key($out, array_flip(['habit_id', 'day', 'amount'])));
        $this->assertTrue($out['habit']['today']['met']);
        $this->assertSame('2026-10-04', HabitCheckin::query()->where('habit_id', $habit->id)->value('day')->format('Y-m-d'));

        $this->assertStringContainsString('not come yet', $this->refused($this->kiwi, 'check_in_habit', ['habit_id' => $habit->id, 'day' => '2026-10-05']));
        $this->assertSame(1, HabitCheckin::query()->where('habit_id', $habit->id)->count());
    }

    public function test_check_in_never_lowers_or_deletes_a_day(): void
    {
        $habit = $this->habit($this->kiwi, ['goal_kind' => Habit::GOAL_COUNT, 'goal_target' => 5]);
        $this->ok($this->kiwi, 'check_in_habit', ['habit_id' => $habit->id, 'amount' => 3]);
        HabitCheckin::query()->where('habit_id', $habit->id)->update(['note' => 'diary']);

        foreach ([0, 2] as $amount) {
            $this->refused($this->kiwi, 'check_in_habit', ['habit_id' => $habit->id, 'amount' => $amount]);
            $row = HabitCheckin::query()->where('habit_id', $habit->id)->first();
            $this->assertSame([3, 'diary'], [$row->amount, $row->note]);
        }

        $this->assertSame(4, $this->ok($this->kiwi, 'check_in_habit', ['habit_id' => $habit->id, 'amount' => 4])['amount']);
        $this->assertSame('diary', HabitCheckin::query()->where('habit_id', $habit->id)->value('note'));
        // No amount on a count habit is its goal.
        $this->assertSame(5, $this->ok($this->kiwi, 'check_in_habit', ['habit_id' => $habit->id])['amount']);
    }

    public function test_check_in_never_overwrites_a_skipped_day(): void
    {
        $habit = $this->habit($this->kiwi, ['goal_kind' => Habit::GOAL_COUNT, 'goal_target' => 8]);
        HabitCheckin::query()->forceCreate(['created_at' => now(), 'habit_id' => $habit->id, 'user_id' => $this->kiwi->id, 'day' => '2026-10-04', 'amount' => 0, 'skipped' => true, 'note' => 'sick today']);

        foreach ([['amount' => 1], ['amount' => 8], []] as $args) {
            $this->assertSame(__('api.mcp_habit_skipped'), $this->refused($this->kiwi, 'check_in_habit', ['habit_id' => $habit->id] + $args));
        }

        $row = HabitCheckin::query()->where('habit_id', $habit->id)->sole();
        $this->assertSame([0, true, 'sick today'], [(int) $row->amount, (bool) $row->skipped, $row->note]);
    }

    public function test_a_day_the_habit_does_not_expect_is_an_error_and_writes_nothing(): void
    {
        // 2026-10-04 is a Sunday; only Mondays.
        $habit = $this->habit($this->kiwi, ['schedule' => ['days' => [1]], 'starts_on' => '2026-09-01']);

        $this->assertStringContainsString('not expected', $this->refused($this->kiwi, 'check_in_habit', ['habit_id' => $habit->id]));
        $this->assertSame(0, HabitCheckin::query()->where('habit_id', $habit->id)->count());

        $this->ok($this->kiwi, 'check_in_habit', ['habit_id' => $habit->id, 'day' => '2026-09-28']);
    }

    public function test_habits_never_cross_people_and_archived_ids_are_not_found(): void
    {
        $theirs = $this->habit($this->other, ['title' => 'Theirs']);
        $archived = $this->habit($this->kiwi, ['title' => 'Old']);
        $archived->forceFill(['archived_at' => now()])->save();

        foreach ([$theirs, $archived] as $habit) {
            $this->assertSame(__('api.command_target_missing'), $this->refused($this->kiwi, 'check_in_habit', ['habit_id' => $habit->id]));
        }

        $this->assertSame(0, HabitCheckin::query()->count());
    }

    public function test_create_habit_mints_a_token_and_builds_the_goal_and_schedule(): void
    {
        $out = $this->ok($this->kiwi, 'create_habit', ['title' => 'Water', 'goal_target' => 8, 'goal_unit_name' => 'glasses']);
        $habit = Habit::query()->findOrFail($out['habit_id']);

        $this->assertStringStartsWith('mcp-', (string) $habit->client_token);
        $this->assertSame([(int) $this->kiwi->id, Habit::GOAL_COUNT, 8], [(int) $habit->user_id, $habit->goal_kind, (int) $habit->goal_target]);
        $this->assertSame(['target' => 8, 'unit' => 'glasses'], $out['habit']['goal']);

        $weekly = Habit::query()->findOrFail($this->ok($this->kiwi, 'create_habit', ['title' => 'Gym', 'frequency' => 'weekly', 'times_per_week' => 3])['habit_id']);
        $this->assertSame(['times_per_week' => 3], $weekly->schedule);
        $this->assertSame(Habit::GOAL_BINARY, $weekly->goal_kind);
        $this->assertNotSame('', $this->refused($this->kiwi, 'create_habit', ['title' => 'x', 'frequency' => 'hourly']));
    }

    public function test_habit_tools_are_closed_to_an_admin_token(): void
    {
        foreach (['list_habits', 'check_in_habit', 'create_habit', 'get_stats'] as $tool) {
            $this->invoke($this->kiwi, $tool, [], [DeviceTokens::MCP, DeviceTokens::MCP_ADMIN])->assertJsonPath('error.code', -32602);
        }
    }

    public function test_get_stats_is_an_exact_allowlist(): void
    {
        $out = $this->ok($this->kiwi, 'get_stats');

        $this->assertEqualsCanonicalizing(['today', 'week', 'month', 'total', 'active_days', 'best_day', 'first_day', 'goals', 'daily_streak', 'weekly_streak', 'close_run', 'week_close_run', 'day_bars', 'week_bars', 'spaces', 'punctuality', 'calibration', 'plan', 'badges'], array_keys($out));
        $this->assertSame(['daily', 'weekly', 'off'], array_keys($out['goals']));
        $this->assertSame(['current', 'longest'], array_keys($out['daily_streak']));
        $this->assertCount(14, $out['day_bars']);
        $this->assertCount(12, $out['week_bars']);
        $this->assertSame(['named', 'elsewhere'], array_keys($out['spaces']));
        $this->assertSame(['enough', 'tasks', 'ratio'], array_keys($out['calibration']));
        $this->assertSame(['ok', 'planned', 'done', 'logged'], array_keys($out['plan']));
        $this->assertSame(['earned', 'total'], array_keys($out['badges']));
    }

    public function test_get_stats_names_only_spaces_the_reader_can_still_see(): void
    {
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $space = $spaces->create(['name' => 'Gala'], (int) $this->kiwi->id);
        $this->access->flush();
        $tasks->complete($tasks->create((int) $space->id, ['title' => 'Done'], (int) $this->kiwi->id), (int) $this->kiwi->id);
        $this->access->flush();

        $out = $this->ok($this->kiwi, 'get_stats');
        $this->assertSame(1, $out['total']);
        $this->assertSame([['id' => (int) $space->id, 'name' => 'Gala', 'tally' => 1]], $out['spaces']['named']);

        // Someone else's stats count nothing of it.
        $this->assertSame(0, $this->ok($this->other, 'get_stats')['total']);

        // Leave the space: its name goes, its completion stays as "elsewhere".
        DB::table('spaces')->where('id', $space->id)->update(['visibility' => 'private']);
        DB::table('space_members')->where('space_id', $space->id)->where('user_id', $this->kiwi->id)->delete();
        $this->access->flush();

        $out = $this->ok($this->kiwi, 'get_stats');
        $this->assertSame([], $out['spaces']['named']);
        $this->assertSame(1, $out['spaces']['elsewhere']);
    }

    /** @return array{0: TaskService, 1: TaskSpaceService} */
    private function services(): array
    {
        return [new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access)), new TaskSpaceService($this->access, new TaskNotifier($this->access))];
    }

    private function finish(User $user, int $workspace, string $space, ?int $existing = null): int
    {
        [$tasks, $spaces] = $this->services();
        TenantContext::apply(TenantContext::membershipsFor((int) $user->id), $workspace);
        $this->access->flush();
        $id = $existing ?? (int) $spaces->create(['name' => $space], (int) $user->id)->id;
        $this->access->flush();
        $tasks->complete($tasks->create($id, ['title' => 'Done'], (int) $user->id), (int) $user->id);
        $this->access->flush();

        return $id;
    }

    public function test_get_stats_never_names_another_workspaces_space(): void
    {
        $theirs = $this->secondWorkspace('Beta', $this->other);
        $this->finish($this->other, $theirs, 'Theirs');
        $this->finish($this->kiwi, \Tests\TestCase::TENANT, 'Mine');

        $out = $this->ok($this->kiwi, 'get_stats');

        $this->assertSame(['Mine'], array_column($out['spaces']['named'], 'name'));
        $this->assertStringNotContainsString('Theirs', json_encode($out));
    }

    public function test_a_colleagues_completion_on_a_shared_space_does_not_count_for_the_reader(): void
    {
        $space = $this->finish($this->other, \Tests\TestCase::TENANT, 'Shared');
        [, $spaces] = $this->services();
        $spaces->addMember(\App\Models\Space::findOrFail($space), (int) $this->kiwi->id, 'editor', (int) $this->other->id);
        $this->access->flush();

        $out = $this->ok($this->kiwi, 'get_stats');

        $this->assertSame(0, $out['total']);
        $this->assertSame([], $out['spaces']['named']);
        $this->assertSame(1, $this->ok($this->other, 'get_stats')['total']);
    }

    public function test_one_person_in_two_workspaces_is_counted_once_in_each(): void
    {
        $beta = $this->secondWorkspace('Beta', $this->kiwi);
        $this->finish($this->kiwi, \Tests\TestCase::TENANT, 'Alpha space');
        $this->finish($this->kiwi, $beta, 'Beta space');

        $out = $this->ok($this->kiwi, 'get_stats');

        $this->assertSame(2, $out['total']);
        $this->assertEqualsCanonicalizing(['Alpha space', 'Beta space'], array_column($out['spaces']['named'], 'name'));
        $this->assertSame([1, 1], array_column($out['spaces']['named'], 'tally'));
    }

    public function test_calibration_is_an_object_with_goals_off(): void
    {
        $raw = $this->invoke($this->kiwi, 'get_stats')->assertOk()->getContent();

        $this->assertMatchesRegularExpression('/"calibration":\{/', $raw);
        $this->assertFalse($this->ok($this->kiwi, 'get_stats')['calibration']['enough']);
    }
}
