<?php

namespace Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskSpaceService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The sub-task tick's server half: `HomeScreen::taskRows()` gains
 * `openSubtasks`/`openSubtasksLabel`, computed once per page —
 * dev-docs/2026-09-26-toolbar-popovers.md sibling plan,
 * dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md §"Data per
 * component".
 *
 * ⚠️ "OPEN" IS UNFILTERED AND ONE LEVEL DEEP — the plan's own decision.
 * `openSubtaskCounts()` groups straight off `parent_task_id`, so a done or
 * trashed child never counts and a grandchild never counts either.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/HomeOpenSubtasksTest.php
 */
final class HomeOpenSubtasksTest extends TestCase
{
    private User $reader;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        // A demo board on first view would add rows to `needsYou`/`dueSoon`
        // this file did not ask for.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $readerId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'username' => 'home_subtasks_reader',
            'email' => 'home.subtasks.reader@example.test',
            'full_name' => 'Home Subtasks Reader',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $workspace = (new TenantProvisioner())->workspace('Home Subtasks Org', ownerId: $readerId);
        $this->reader = User::findOrFail($readerId);

        TenantContext::apply([$workspace], $workspace);

        $this->spaceId = (int) app(TaskSpaceService::class)->personalFor($readerId)->id;

        app(TaskAccessService::class)->flush();
    }

    /**
     * @param int $openChildren How many open, non-trashed direct children.
     * @param bool $withADoneChild Also add one completed child (excluded).
     * @param bool $withATrashedChild Also add one soft-deleted child (excluded).
     * @return int The parent's id.
     */
    private function seedParentDueToday(int $openChildren, bool $withADoneChild = false, bool $withATrashedChild = false): int
    {
        $readerId = (int) $this->reader->id;

        $parentId = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->spaceId,
            'title' => 'Parent with sub-tasks',
            'due_date' => now()->toDateString(),
            'created_by' => $readerId,
            'assigned_to' => $readerId,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        for ($i = 0; $i < $openChildren; $i++) {
            DB::table('tasks')->insert([
                'space_id' => $this->spaceId,
                'parent_task_id' => $parentId,
                'title' => 'Open child ' . $i,
                'created_by' => $readerId,
                'assigned_to' => $readerId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        if ($withADoneChild) {
            DB::table('tasks')->insert([
                'space_id' => $this->spaceId,
                'parent_task_id' => $parentId,
                'title' => 'Done child',
                'completed_at' => now(),
                'created_by' => $readerId,
                'assigned_to' => $readerId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        if ($withATrashedChild) {
            $trashedId = (int) DB::table('tasks')->insertGetId([
                'space_id' => $this->spaceId,
                'parent_task_id' => $parentId,
                'title' => 'Trashed child',
                'created_by' => $readerId,
                'assigned_to' => $readerId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::table('tasks')->where('id', $trashedId)->update(['deleted_at' => now()]);
        }

        return $parentId;
    }

    /** @return array<string, mixed> */
    private function needsYouRow(): array
    {
        $rows = $this->actingAs($this->reader)
            ->get('/')
            ->assertOk()
            ->inertiaProps('needsYou')['rows'];

        return $rows[0];
    }

    public function test_a_row_carries_its_open_subtask_count_and_plural_label(): void
    {
        $this->seedParentDueToday(openChildren: 3, withADoneChild: true, withATrashedChild: true);

        $row = $this->needsYouRow();

        $this->assertSame(3, $row['openSubtasks'], 'the done and the trashed child must not count');
        $this->assertSame(trans_choice('app.js.open_subtasks_tick', 3), $row['openSubtasksLabel']);
    }

    public function test_the_label_is_singular_for_one_open_child(): void
    {
        $this->seedParentDueToday(openChildren: 1);

        $row = $this->needsYouRow();

        $this->assertSame(1, $row['openSubtasks']);
        $this->assertSame(trans_choice('app.js.open_subtasks_tick', 1), $row['openSubtasksLabel']);
        $this->assertStringNotContainsString('sub-tasks', $row['openSubtasksLabel']);
    }

    public function test_the_label_translates_with_the_readers_locale(): void
    {
        $this->seedParentDueToday(openChildren: 2);

        // ⚠️ NOT `app()->setLocale()` — {@see \App\Http\Middleware\SetUserLocale}
        // overwrites it from the person's own `language_preference` on every
        // request, which is the setting a real Italian reader actually has.
        $this->reader->forceFill(['language_preference' => 'it'])->save();

        $row = $this->needsYouRow();

        $this->assertSame(trans_choice('app.js.open_subtasks_tick', 2, [], 'it'), $row['openSubtasksLabel']);
        $this->assertNotSame('app.js.open_subtasks_tick', $row['openSubtasksLabel'], 'the key is missing from lang/it/');
    }

    public function test_no_open_children_means_zero_and_no_label(): void
    {
        $this->seedParentDueToday(openChildren: 0, withADoneChild: true);

        $row = $this->needsYouRow();

        $this->assertSame(0, $row['openSubtasks']);
        $this->assertNull($row['openSubtasksLabel']);
    }

    /**
     * ⚠️ ONE QUERY FOR THE WHOLE PAGE, not one per row and not one per card.
     * `taskRows()` is called four times (`needsYou`, `dueSoon`, the approvals
     * and blocked cards); {@see \App\Services\HomeScreen::openSubtaskCounts()}
     * is memoised the way `repeatingIds()` is, so all four share one query.
     */
    public function test_the_counts_cost_exactly_one_query_for_the_whole_page(): void
    {
        $this->seedParentDueToday(openChildren: 2);

        $hits = 0;
        DB::listen(function ($event) use (&$hits): void {
            // The counts query itself — MyTaskQuery's rows also say `parent_task_id is null`.
            if (str_contains($event->sql, 'open_count')) {
                $hits++;
            }
        });

        $this->actingAs($this->reader)->get('/')->assertOk();

        $this->assertSame(1, $hits, 'openSubtaskCounts() must be memoised across every taskRows() call on the page');
    }
}
