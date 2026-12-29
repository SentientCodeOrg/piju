<?php

namespace Tests\Tasks;

use App\Models\Label;
use App\Models\Space;
use App\Models\Task;
use App\Models\User;
use App\Services\SuggestionsPreference;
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
 * `GET /quick-add/suggestions?q=` — the reader's OWN finished tasks, offered
 * while they type a title (dev-docs/2026-10-12-simpler-surface-features.md
 * D13–D14): assigned to them or homed in their personal space, 90 days, tasks
 * only, still visible, deduplicated, five at most, nothing when switched off.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=b2 php vendor/bin/phpunit tests/Tasks/QuickAddSuggestionsTest.php
 */
final class QuickAddSuggestionsTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private User $owner;
    private User $other;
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
        $this->other = $this->admin('other');
        $this->access->flush();
        $this->board = $this->spaces->create(['name' => 'Team'], (int) $this->owner->id);
        $this->access->flush();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    /** A finished task on `$space`, assigned to `$assignee` (or nobody), completed `$daysAgo` days ago. */
    private function done(string $title, ?Space $space = null, ?int $assignee = null, int $daysAgo = 1, array $extra = []): int
    {
        $id = (int) $this->tasks->create((int) ($space ?? $this->board)->id, ['title' => $title] + $extra, (int) $this->owner->id)->id;

        // The assignee goes straight to the row: who may be assigned is another rule's test.
        DB::table('tasks')->where('id', $id)->update([
            'assigned_to' => $assignee,
            'completed_at' => Carbon::now()->subDays($daysAgo)->subMinutes($id),
        ]);
        $this->access->flush();

        return $id;
    }

    private function ask(string $term, ?User $as = null): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->actingAs($as ?? $this->owner)->getJson('/quick-add/suggestions?q=' . rawurlencode($term));
    }

    /** @return array<int, string> */
    private function titles(string $term, ?User $as = null): array
    {
        return array_column($this->ask($term, $as)->assertOk()->json('suggestions'), 'title');
    }

    public function test_it_offers_my_assigned_and_my_personal_tasks_with_their_space_priority_and_labels(): void
    {
        $me = (int) $this->owner->id;
        $personal = $this->spaces->personalFor($me);
        $assigned = $this->done('Call the dentist', $this->board, $me, 1, ['priority' => 'high']);
        $this->done('Dentist at home', $personal, null, 2);
        $label = Label::query()->create(['name' => 'health', 'space_id' => (int) $this->board->id]);
        DB::table('label_task')->insert(['task_id' => $assigned, 'label_id' => (int) $label->id, 'created_at' => now()]);

        $rows = $this->ask('dent')->assertOk()->json('suggestions');

        $this->assertSame(['Call the dentist', 'Dentist at home'], array_column($rows, 'title'));
        $this->assertSame((int) $this->board->id, $rows[0]['space_id']);
        $this->assertSame('high', $rows[0]['priority']);
        $this->assertSame(['health'], $rows[0]['labels']);
        $this->assertSame((int) $personal->id, $rows[1]['space_id']);
    }

    public function test_somebody_elses_finished_work_on_a_shared_board_is_not_mine_to_be_offered(): void
    {
        $this->done('Dentist for the team', $this->board, (int) $this->other->id);
        $this->done('Dentist unassigned', $this->board);

        $this->assertSame([], $this->titles('dentist'));
    }

    public function test_it_ignores_open_tasks_old_ones_approvals_and_what_i_can_no_longer_see(): void
    {
        $me = (int) $this->owner->id;
        $open = $this->done('Dentist open', $this->board, $me);
        DB::table('tasks')->where('id', $open)->update(['completed_at' => null]);
        $this->done('Dentist old', $this->board, $me, 100);
        $approval = $this->done('Dentist approval', $this->board, $me);
        DB::table('tasks')->where('id', $approval)->update(['type' => Task::TYPE_APPROVAL]);
        $kept = $this->done('Dentist kept', $this->board, $me, 89);

        // Assigned to me on a board I am not a member of: the workspace I left.
        $elsewhere = $this->spaces->create(['name' => 'Elsewhere'], (int) $this->other->id);
        $this->access->flush();
        $gone = (int) $this->tasks->create((int) $elsewhere->id, ['title' => 'Dentist gone'], (int) $this->other->id)->id;
        DB::table('tasks')->where('id', $gone)->update(['assigned_to' => $me, 'completed_at' => Carbon::now()->subDay()]);
        $this->access->flush();

        $this->assertSame(['Dentist kept'], $this->titles('dentist'));
        $this->assertGreaterThan(0, $kept);
    }

    public function test_it_dedupes_by_lowercased_title_newest_first_and_stops_at_five(): void
    {
        $me = (int) $this->owner->id;

        foreach (range(1, 7) as $n) {
            $this->done("Pay bill {$n}", $this->board, $me, $n);
        }

        $this->done('PAY BILL 1', $this->board, $me, 10);

        $this->assertSame(
            ['Pay bill 1', 'Pay bill 2', 'Pay bill 3', 'Pay bill 4', 'Pay bill 5'],
            $this->titles('pay bill')
        );
    }

    public function test_it_is_empty_for_one_character_a_bare_wildcard_and_when_switched_off(): void
    {
        $me = (int) $this->owner->id;
        $this->done('Call the dentist', $this->board, $me);

        $this->assertSame([], $this->titles('c'));
        $this->assertSame([], $this->titles('%%'));
        $this->assertSame(['Call the dentist'], $this->titles('DENTIST'));

        app(SuggestionsPreference::class)->remember($me, false);
        $this->assertSame([], $this->titles('dentist'));

        app(SuggestionsPreference::class)->remember($me, true);
        $this->assertSame(['Call the dentist'], $this->titles('dentist'));
    }

    public function test_absent_means_on_and_the_profile_command_writes_it(): void
    {
        $me = (int) $this->owner->id;
        $this->assertTrue(app(SuggestionsPreference::class)->isOn($me));

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => 'c1', 'type' => 'profile.preferences', 'args' => ['quick_add_suggestions' => false]]],
        ], ['Authorization' => 'Bearer ' . $this->owner->createToken('probe')->plainTextToken])
            ->assertOk()
            ->assertJsonPath('results.0.status', 'ok');

        $this->assertFalse(app(SuggestionsPreference::class)->isOn($me));
    }
}
