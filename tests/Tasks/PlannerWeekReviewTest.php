<?php

namespace Tests\Tasks;

use App\Models\Space;
use App\Models\User;
use App\Services\Mine\MineFlags;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The week close's review step (dev-docs/2026-10-12-simpler-surface-features.md
 * D12): `review` on `GET /plan/week/facts` — three capped lists of the reader's
 * own work, a held task kept out of two of them, and an empty review.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=b7 php vendor/bin/phpunit tests/Tasks/PlannerWeekReviewTest.php
 */
final class PlannerWeekReviewTest extends TestCase
{
    use BuildsTaskSchema;

    private const TODAY = '2026-10-12';

    private TaskAccessService $access;
    private TaskService $tasks;
    private User $owner;
    private Space $board;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse(self::TODAY . 'T10:00:00Z'));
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

    private function late(string $title, int $days): int
    {
        $due = Carbon::parse(self::TODAY)->subDays($days)->format('Y-m-d');
        $task = $this->tasks->create((int) $this->board->id, ['title' => $title, 'due_date' => $due, 'assigned_to' => (int) $this->owner->id], (int) $this->owner->id);
        $this->access->flush();

        return (int) $task->id;
    }

    /** @return array<string, mixed> */
    private function review(): array
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->actingAs($this->owner)->getJson('/plan/week/facts?monday=2026-10-12')->assertOk()->json('review');
    }

    /** @param array<string, mixed> $list @return array<int, string> */
    private function titles(array $list): array
    {
        return array_column($list, 'title');
    }

    private function hold(int $taskId, array $changes): void
    {
        app(MineFlags::class)->set((int) $this->owner->id, \App\Models\Task::findOrFail($taskId), $changes);
    }

    public function test_slipped_work_is_split_between_overdue_and_gone_quiet_and_each_row_names_its_workspace(): void
    {
        $this->late('Fresh slip', 3);
        $this->late('Old slip', 30);

        $review = $this->review();

        $this->assertSame(['Fresh slip'], $this->titles($review['overdue']));
        $this->assertSame(['Old slip'], $this->titles($review['stale']));
        $this->assertSame([], $review['returning']);
        $this->assertSame('3 days late', $review['overdue'][0]['said']);
        $this->assertSame((int) DB::table('tasks')->where('title', 'Fresh slip')->value('tenant_id'), $review['overdue'][0]['tenant_id']);
        $this->assertNotSame('', $review['overdue'][0]['url']);
        $this->assertTrue($review['can_complete']);
        $this->assertSame('2026-10-19', $review['snooze_until']);
    }

    public function test_each_list_stops_at_ten_rows(): void
    {
        for ($n = 1; $n <= 12; $n++) {
            $this->late("Slip {$n}", 2);
        }

        $this->assertCount(10, $this->review()['overdue']);
    }

    public function test_a_held_task_leaves_overdue_and_gone_quiet(): void
    {
        $snoozed = $this->late('Snoozed', 3);
        $parked = $this->late('Parked', 40);
        $this->late('Kept', 4);

        $this->hold($snoozed, ['snoozed_until' => '2026-10-15']);
        $this->hold($parked, ['parked' => true]);

        $review = $this->review();

        $this->assertSame(['Kept'], $this->titles($review['overdue']));
        $this->assertSame([], $review['stale']);
    }

    public function test_a_snooze_ending_within_a_week_comes_back_and_a_later_one_does_not(): void
    {
        $soon = $this->late('Soon', 3);
        $later = $this->late('Later', 3);
        $parked = $this->late('Parked', 3);

        $this->hold($soon, ['snoozed_until' => '2026-10-16']);
        $this->hold($later, ['snoozed_until' => '2026-10-30']);
        $this->hold($parked, ['parked' => true]);

        $review = $this->review();

        $this->assertSame(['Soon'], $this->titles($review['returning']));
        $this->assertStringStartsWith('Until', $review['returning'][0]['said']);
        $this->assertSame(1, $review['someday_count']);
        $this->assertSame('1 task parked for someday', $review['someday_said']);
    }

    public function test_a_reader_with_nothing_to_review_gets_three_empty_lists(): void
    {
        $review = $this->review();

        $this->assertSame([[], [], []], [$review['overdue'], $review['returning'], $review['stale']]);
        $this->assertSame(0, $review['someday_count']);
    }

    public function test_someone_elses_flags_do_not_hide_my_work(): void
    {
        $id = $this->late('Mine', 3);
        $other = $this->admin('other');
        DB::table('mine_flags')->insert(['user_id' => (int) $other->id, 'task_id' => $id, 'parked_at' => now(), 'created_at' => now(), 'updated_at' => now()]);

        $this->assertSame(['Mine'], $this->titles($this->review()['overdue']));
    }
}
