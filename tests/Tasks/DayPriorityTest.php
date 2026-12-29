<?php

namespace Tests\Tasks;

use App\Contracts\HostClock;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\HomeScreen;
use App\Services\TaskAccessService;
use App\Services\TaskDayCloseService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskPurgeService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskWeekCloseService;
use App\Support\Tenancy\TenantContext;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * Today's top priority — `POST /plan/priority` and the payload it answers
 * (dev-docs/2026-10-19-home-week-and-day-focus.md, P1).
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/DayPriorityTest.php
 */
final class DayPriorityTest extends TestCase
{
    use BuildsTaskSchema;

    private const TODAY = '2026-10-19';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private User $owner;
    private Space $board;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-10-19T10:00:00Z'));
        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();
        $this->board = $this->spaces->create(['name' => 'Team', 'visibility' => 'private'], (int) $this->owner->id);
        $this->access->flush();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function task(string $title = 'Ship the billing page', ?Space $board = null): int
    {
        $id = (int) $this->tasks->create((int) ($board ?? $this->board)->id, ['title' => $title], (int) $this->owner->id)->id;
        $this->access->flush();

        return $id;
    }

    /** @param array<string, mixed> $body */
    private function save(array $body, ?User $as = null): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->actingAs($as ?? $this->owner)->postJson('/plan/priority', $body);
    }

    /** @return array<string, mixed>|null */
    private function row(?User $of = null, string $day = self::TODAY): ?array
    {
        $row = DB::table('day_priorities')->where('user_id', (int) ($of ?? $this->owner)->id)->where('day', $day)->first();

        return $row === null ? null : ['title' => $row->title, 'task_id' => $row->task_id === null ? null : (int) $row->task_id];
    }

    /** @return array<string, mixed> */
    private function payload(?User $as = null): array
    {
        $this->access->flush();

        return HomeScreen::intentionsFor(Request::create('/'), (int) ($as ?? $this->owner)->id);
    }

    public function test_put_change_and_truncate(): void
    {
        $this->save(['title' => 'Send the update'])->assertOk()
            ->assertJsonPath('intentions.today.title', 'Send the update')
            ->assertJsonPath('intentions.today.day', self::TODAY);
        $this->save(['title' => 'Call the bank'])->assertOk();
        $this->assertSame(['title' => 'Call the bank', 'task_id' => null], $this->row());

        $this->save(['title' => str_repeat('x', 200)])->assertOk();
        $this->assertSame(TaskDayCloseService::PRIORITY_MAX, mb_strlen($this->row()['title']));
        $this->assertSame(1, DB::table('day_priorities')->count());
    }

    /** @return array<string, array{0: mixed}> */
    public static function clears(): array
    {
        return ['an empty string' => [''], 'blanks' => ['   '], 'null' => [null]];
    }

    #[DataProvider('clears')]
    public function test_a_blank_title_clears_the_row_and_its_link(mixed $blank): void
    {
        $taskId = $this->task();
        $this->save(['task_id' => $taskId])->assertOk();
        $this->assertSame($taskId, $this->row()['task_id']);

        $this->save(['title' => $blank])->assertOk()->assertJsonPath('intentions.today.title', null);

        $this->assertNull($this->row());
    }

    public function test_neither_key_is_refused_and_changes_nothing(): void
    {
        $this->save(['title' => 'Keep me'])->assertOk();

        $this->save([])->assertStatus(422)->assertJsonPath('error', __('app.home_priority_err_title'));
        $this->save(['task_id' => null])->assertStatus(422);
        $this->save(['title' => ['a']])->assertStatus(422);
        $this->save(['title' => 12])->assertStatus(422);

        $this->assertSame('Keep me', $this->row()['title']);
    }

    public function test_a_task_id_writes_its_title_cut_to_the_cap_and_links_it(): void
    {
        $taskId = $this->task(str_repeat('y', 200));

        $this->save(['task_id' => $taskId])->assertOk()
            ->assertJsonPath('intentions.today.task.id', $taskId)
            ->assertJsonPath('intentions.today.task.canTick', true);

        $this->assertSame(['title' => str_repeat('y', 160), 'task_id' => $taskId], $this->row());
    }

    public function test_a_task_in_another_workspace_links_with_that_workspaces_id(): void
    {
        $tenant = $this->secondWorkspace('Other', $this->owner);
        TenantContext::actIn($tenant);
        $this->access->flush();
        $far = $this->spaces->create(['name' => 'Far', 'visibility' => 'private'], (int) $this->owner->id);
        $farTask = $this->task('Far task', $far);
        TenantContext::actIn(self::TENANT);

        $this->save(['task_id' => $farTask])->assertOk()
            ->assertJsonPath('intentions.today.task.tenantId', $tenant);
        $this->assertSame($farTask, $this->row()['task_id']);
    }

    public function test_an_invisible_task_is_a_404_and_writes_nothing(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();
        $taskId = $this->task();

        $this->save(['task_id' => $taskId], $stranger)->assertNotFound();
        $this->save(['task_id' => 999999])->assertNotFound();

        $this->assertSame(0, DB::table('day_priorities')->count());
    }

    public function test_a_title_keeps_the_link_and_a_null_task_id_drops_it(): void
    {
        $taskId = $this->task();
        $this->save(['task_id' => $taskId])->assertOk();

        $this->save(['title' => 'Reworded'])->assertOk();
        $this->assertSame(['title' => 'Reworded', 'task_id' => $taskId], $this->row());

        $this->save(['title' => 'Reworded again', 'task_id' => null])->assertOk()
            ->assertJsonPath('intentions.today.task', null);
        $this->assertSame(['title' => 'Reworded again', 'task_id' => null], $this->row());
    }

    public function test_a_viewer_can_link_a_colleagues_task_and_cannot_tick_it(): void
    {
        $viewer = $this->admin('viewer');
        $this->access->flush();
        $this->spaces->addMember($this->board, (int) $viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();
        $taskId = $this->task();

        $this->save(['task_id' => $taskId], $viewer)->assertOk()
            ->assertJsonPath('intentions.today.task.id', $taskId)
            ->assertJsonPath('intentions.today.task.canTick', false);
    }

    public function test_the_write_lands_on_the_readers_today_and_ignores_a_day_in_the_body(): void
    {
        // 09:00 on the 19th in Auckland is still the 18th in UTC.
        $this->app->bind(HostClock::class, fn (): HostClock => new class implements HostClock {
            public function timezoneFor(int $userId): DateTimeZone
            {
                return new DateTimeZone('Pacific/Auckland');
            }

            public function nowFor(int $userId): CarbonImmutable
            {
                return CarbonImmutable::parse('2026-10-19 09:00:00', 'Pacific/Auckland');
            }
        });
        Carbon::setTestNow(Carbon::parse('2026-10-18T20:00:00Z'));

        $this->save(['title' => 'East of UTC', 'day' => '2026-01-01'])->assertOk();

        $this->assertSame(['2026-10-19'], DB::table('day_priorities')->pluck('day')->map(fn ($d) => substr((string) $d, 0, 10))->all());
    }

    public function test_another_readers_row_is_untouched(): void
    {
        $other = $this->admin('other');
        $this->access->flush();
        app(TaskDayCloseService::class)->putPriority((int) $other->id, self::TODAY, 'Theirs', null);

        $this->save(['title' => 'Mine'])->assertOk();
        $this->save(['title' => null])->assertOk();

        $this->assertSame(['title' => 'Theirs', 'task_id' => null], $this->row($other));
    }

    public function test_the_link_follows_what_the_reader_can_see_and_the_sentence_stays(): void
    {
        $taskId = $this->task();
        $this->save(['task_id' => $taskId])->assertOk();
        $title = $this->payload()['today']['title'];

        $this->assertFalse($this->payload()['today']['task']['done']);

        DB::table('tasks')->where('id', $taskId)->update(['completed_at' => now()]);
        $this->assertTrue($this->payload()['today']['task']['done']);
        DB::table('tasks')->where('id', $taskId)->update(['completed_at' => null]);

        DB::table('tasks')->where('id', $taskId)->update(['deleted_at' => now()]);
        $binned = $this->payload()['today'];
        $this->assertNull($binned['task']);
        $this->assertSame($title, $binned['title']);

        DB::table('tasks')->where('id', $taskId)->update(['deleted_at' => null]);
        $this->assertSame($taskId, $this->payload()['today']['task']['id']);
    }

    public function test_rewriting_while_the_task_is_binned_drops_the_link_it_would_bring_back(): void
    {
        $taskId = $this->task();
        $this->save(['task_id' => $taskId])->assertOk();
        DB::table('tasks')->where('id', $taskId)->update(['deleted_at' => now()]);

        $this->save(['title' => 'Call the bank'])->assertOk();

        DB::table('tasks')->where('id', $taskId)->update(['deleted_at' => null]);
        $this->assertSame(['title' => 'Call the bank', 'task_id' => null], $this->row());
        $this->assertNull($this->payload()['today']['task']);
    }

    public function test_a_reader_removed_from_the_space_keeps_the_sentence_and_loses_the_tick(): void
    {
        $member = $this->admin('member');
        $this->access->flush();
        $this->spaces->addMember($this->board, (int) $member->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();
        $taskId = $this->task();
        $this->save(['task_id' => $taskId], $member)->assertOk();

        $this->spaces->removeMember($this->board, (int) $member->id, (int) $this->owner->id);

        $today = $this->payload($member)['today'];
        $this->assertNull($today['task']);
        $this->assertSame('Ship the billing page', $today['title']);
    }

    public function test_purging_the_task_nulls_the_pointer_and_keeps_the_sentence(): void
    {
        $taskId = $this->task();
        $this->save(['task_id' => $taskId])->assertOk();
        DB::table('tasks')->where('id', $taskId)->update(['deleted_at' => now()->subDays(100)]);

        app(TaskPurgeService::class)->purgeTaskIds([$taskId]);

        $this->assertNull(DB::table('tasks')->where('id', $taskId)->first());
        $this->assertSame(['title' => 'Ship the billing page', 'task_id' => null], $this->row());
    }

    public function test_the_payload_shape_and_the_weeks_lines_in_position_order(): void
    {
        $empty = $this->payload();
        $this->assertSame(TaskDayCloseService::PRIORITY_MAX, $empty['max']);
        $this->assertNull($empty['today']['title']);
        $this->assertNull($empty['today']['task']);
        $this->assertSame('2026-10-19', $empty['week']['monday']);
        $this->assertSame([], $empty['week']['titles']);
        $this->assertSame(__('app.home_priority_empty'), $empty['words']['priorityEmpty']);

        $weeks = app(TaskWeekCloseService::class);
        $weeks->putIntentions((int) $this->owner->id, '2026-10-19', ['One']);
        $this->assertSame(['One'], $this->payload()['week']['titles']);

        $weeks->putIntentions((int) $this->owner->id, '2026-10-19', ['A', 'B', 'C', 'D', 'E']);
        $this->assertSame(['A', 'B', 'C', 'D', 'E'], $this->payload()['week']['titles']);
    }

    public function test_the_plan_prop_is_unlensed_so_a_link_into_another_workspace_keeps_its_tick(): void
    {
        $tenant = $this->secondWorkspace('Other', $this->owner);
        TenantContext::actIn($tenant);
        $this->access->flush();
        $far = $this->spaces->create(['name' => 'Far', 'visibility' => 'private'], (int) $this->owner->id);
        $farTask = $this->task('Far task', $far);
        TenantContext::actIn(self::TENANT);
        $this->save(['task_id' => $farTask])->assertOk();

        \App\Services\Admin\AdminAuthService::clearCache();
        $props = $this->actingAs($this->owner)->get('/plan?workspace=' . self::TENANT)->assertOk()->inertiaProps();

        $this->assertSame($farTask, $props['priority']['today']['task']['id']);
        $this->assertSame('Far task', $props['priority']['today']['title']);
    }
}
