<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\SubscriptionEvent;
use App\Services\Admin\AdminAuthService;
use App\Services\PlannerBacklog;
use App\Services\PlannerWeek;
use App\Services\SubscribedEventChip;
use App\Services\TaskDayCloseService;
use App\Services\TaskWeekCloseService;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockService;
use App\Services\TaskTimeService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use App\Support\Settings;
use Inertia\Testing\AssertableInertia;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `/tasks/plan` — phase 5 of
 * dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md.
 *
 * ⚠️ THE PAGE IS REACT NOW (work surfaces page 13, batch 13a), SO READING THE
 * RESPONSE BODY AS HTML PROVES NOTHING HERE. `PlannerController::show()`
 * answers through `appScreen()`, never a Blade view — `assertInertia()` /
 * `inertiaProps()` read the props instead, the idiom
 * dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.13.1 names and
 * `tests/Tasks/FocusPageTest.php` already sets for a page shaped like this
 * one (one reader's own plate, spanning workspaces).
 *
 * ⚠️ AND A CONVERSION BATCH THAT LEFT THE OLD MARKUP ASSERTIONS IN PLACE
 * WOULD HAVE PROVEN NOTHING EITHER WAY — §4.13.1's own warning, and the
 * reason every method below was re-read rather than left alone. A positive
 * `assertStringContainsString` against a full HTML page a plain `get()` no
 * longer returns fails loudly; a NEGATIVE one goes green for free and proves
 * nothing. Assertions that were purely about Blade markup, script load
 * order, ARIA wiring or stylesheet rules — with no fact left for a props
 * array to state — are removed rather than kept in a form that cannot fail;
 * their subject now belongs to `ui/app/plan/` and `web/app/plan/`'s own
 * tests (batches 13b–13e). Everything else is rewritten as a direct claim
 * about the prop that carries the same fact.
 *
 * {@see \Tests\Unit\Tasks\PlannerWeekTest} covers the strip's and the
 * header's arithmetic; {@see TimeBlockAgendaViewTest} covers what a block
 * looks like on a clock. This file is what only a rendered planner proved,
 * translated onto its props:
 *
 *  - a VIEW-ONLY admin gets the page, because a block is personal planning and
 *    the route carries no `,edit`;
 *  - `?day=` survives a date that is not one, the CalendarWindow round-trip
 *    rule, landing on today rather than on 2 March or on a 500;
 *  - the backlog is `MyTaskQuery`'s scoped plate, in four piles
 *    ({@see PlannerBacklog::GROUPS}), each row a
 *    {@see \App\Services\Mine\TaskWireRow};
 *  - every TASK chip the day's `agenda` carries states `can_edit: true` so
 *    duration grips draw; body-drags open a move/block choice rather than
 *    silently rewriting `due_time`;
 *  - the toolbar button that leads here is on My Tasks and on no board.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/PlannerPageTest.php
 */
final class PlannerPageTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * What the planner needs on top of the shared fixture — the same five My
     * Tasks carries (this page draws the same plate and the same clock), plus
     * the block table and the column phase 5 adds to it.
     */
    private const PLANNER_MIGRATIONS = [
        // ⚠️ THE ESTIMATE, which the shared fixture does not carry: nothing in
        // BuildsTaskSchema's own suites writes it, but the planner's sliver is
        // "Σ blocks / estimate" and a fixture without the column would test a
        // page that can never draw one.
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_143810_create_task_view_preferences_table',
        '2026_08_24_185006_create_task_view_states_table',
        '2026_08_24_201500_create_task_saved_views_table',
        '2026_08_26_120000_add_scope_to_task_saved_views_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // Both calendar sources are read on every render, connected or not —
        // without the tables the page is a 500 rather than an empty read.
        '2026_08_26_225447_create_task_google_calendar_tables',
        '2026_08_27_113928_create_task_calendar_subscription_tables',
        '2026_08_27_235500_create_task_time_blocks_table',
        // ⚠️ AFTER THE CREATE, and the migration guards on the table existing
        // for exactly that reason.
        '2026_08_27_235900_add_client_token_to_task_time_blocks',
        // ⚠️ THE RUNNING CLOCK, phase T1 of
        // dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md. In
        // this copy rather than in BuildsTaskSchema, which is that trait's own
        // policy — the shared list is what a task READ needs, and the
        // product's copies move into it as they are touched. Needed here
        // because `openRun()` answers null on a missing table: without it the
        // page and the head could only ever be asked about a clock that is
        // not running.
        '2026_08_27_210000_create_task_time_runs_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskTimeBlockService $blocks;

    /** Holds module_tasks_view AND module_tasks_edit. */
    private User $reader;
    /** Holds module_tasks_view ALONE — the planner's whole access argument. */
    private User $viewer;
    /** Somebody else, with a private board of their own. */
    private User $stranger;

    private int $personalId = 0;
    private int $strangerSpaceId = 0;
    private string $today = '';

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        // ⚠️ THE RENAME RUNS LAST BY CONSTRUCTION, not by array position — a
        // migration appended to the list would otherwise land after it and
        // build a column this fixture never renames.
        foreach (self::PLANNER_MIGRATIONS as $migration) {
            if ($migration === '2026_09_01_092000_rename_task_admin_columns_to_user') {
                continue;
            }

        }


        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->blocks = new TaskTimeBlockService();

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);

        // ⚠️ THIS READER READS ITALIAN — the suite's own posture, kept from
        // before the flip: the page is translated PER READER, from
        // `users.language_preference` (see SetUserLocale), so a lang-file
        // assertion below has to say so too.
        // ⚠️ THROUGH THE MODEL, NOT ROUND IT. `actingAs()` signs in the INSTANCE
        // this property holds, and SetUserLocale reads `Auth::user()` — so a
        // straight UPDATE leaves the signed-in object still saying null and the
        // page still in English.
        $this->reader->forceFill(['language_preference' => 'it'])->save();

        // ⚠️ NO DEMO BOARD. SeedTasksDemoSpace hands a reader who has never been
        // here a private board of example tasks on their first page view, and
        // this file reads "the first row the backlog drew" and "the last row in
        // the pile" — so those examples answered both. See FocusPageTest, where
        // the same middleware was choosing the answer outright.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);
        $this->viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->stranger = $this->admin('stranger', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->today = Carbon::now()->format('Y-m-d');
        $this->personalId = (int) $this->spaces->personalFor((int) $this->reader->id)->id;

        // A board the stranger runs and the reader is not on — the scoping
        // fixture. Its task must never reach the reader's backlog.
        $this->strangerSpaceId = (int) $this->spaces->create(
            ['name' => 'Somebody elses board'],
            (int) $this->stranger->id
        )->id;
        $this->access->flush();

        // ⚠️ ASSIGNED TO THE READER, AND ON A BOARD THEY ARE NOT ON. This is
        // the fixture that makes the scoping test mean something: a task the
        // stranger merely owns is excluded by MyTaskQuery's OWN clauses —
        // it is not on the reader's personal board and not assigned to them —
        // so deleting `Task::visibleTo()` outright would not have failed a
        // test built on one. Assignment satisfies the second clause, which
        // leaves the visibility scope as the only thing keeping it off this
        // page. An assignment CAN outlive the membership that allowed it,
        // which is exactly why MyTaskQuery's docblock says "assigned to me is
        // not an access rule".
        // ⚠️ ADDED, ASSIGNED, THEN REMOVED — and the middle step needs the
        // first: TaskService refuses an assignee who cannot see the board
        // (AssigneeHasNoAccess), which is the rule that makes this shape rare
        // rather than impossible. Removing the membership afterwards is the
        // ordinary way it happens in life: somebody leaves a team and their
        // assignments outlive it.
        $this->spaces->addMember(
            Space::find($this->strangerSpaceId),
            (int) $this->reader->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->stranger->id
        );
        $this->access->flush();

        $this->tasks->create($this->strangerSpaceId, [
            'title' => 'A task the reader may not see',
            'assigned_to' => (int) $this->reader->id,
        ], (int) $this->stranger->id);

        DB::table('space_members')
            ->where('space_id', $this->strangerSpaceId)
            ->where('user_id', (int) $this->reader->id)
            ->delete();
        $this->access->flush();
    }

    // ------------------------------------------------------------- the page

    public function test_a_member_gets_the_planner(): void
    {
        // ⚠️ `false` — THE COMPONENT FILE ITSELF IS ANOTHER BATCH'S. Batches
        // 13b/13c/13d build `resources/js/web/screens/App/Plan.tsx` in
        // parallel with this one; `AssertableInertia::component()` otherwise
        // fails the moment the STRING is right but the file is not on disk
        // yet, which is expected mid-crossing per
        // dev-docs/2026-09-06-pijuapp-work-surfaces.md §4.13.2's own batch
        // table. What this controller test owns is the component NAME.
        $this->planResponse($this->reader)->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Plan', false)
            ->where('title', __('app.plan_title'))
            ->etc());
    }

    /**
     * ⚠️ THE WHOLE ACCESS ARGUMENT OF THIS PAGE, and it is why the route
     * carries no `,edit`. A time block is personal planning — every read and
     * write of the table is `WHERE user_id = ?` — so a viewer-role admin
     * plans their own reading exactly as an editor does. If `/tasks/plan` ever
     * gains an edit gate, this fails.
     */
    public function test_a_view_only_admin_gets_the_planner_because_planning_is_personal(): void
    {
        $response = $this->planResponse($this->viewer);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Plan', false)
            ->etc());

        // And the clock is live for them: a block is theirs whatever their
        // role — `timeBlocks` and the day's `agenda` carry no role branch.
        $this->assertTrue($response->inertiaProps('timeBlocks'));
        $this->assertIsArray($response->inertiaProps('agenda'));
    }

    public function test_a_guest_is_sent_to_the_sign_in_page(): void
    {
        $this->get('/plan')->assertStatus(302);
    }

    /**
     * ⚠️ THE CalendarWindow ROUND-TRIP RULE. `2026-02-30` parses in PHP and
     * comes back as 2 March — so a page that merely pattern-matched the query
     * string would plan a day nobody asked for, silently.
     */
    public function test_a_day_that_is_not_a_day_lands_on_today(): void
    {
        $this->assertSame($this->today, $this->plan('2026-02-30')['shownDay']);
    }

    // ---------------------------------------------------------- the backlog

    /**
     * ⚠️ THE PLATE IS MyTaskQuery's, WHICH IS SCOPED BY `Task::visibleTo()`.
     * The fixture makes this meaningful in both directions: the reader's own
     * task proves they hold the module and the page draws work at all, and the
     * stranger's — assigned to the reader, on a board they have since been
     * removed from — proves the SCOPE is what excludes it. MyTaskQuery's
     * assigned-clause matches that row, so `visibleTo()` is the only thing
     * standing between it and this page; a fixture the query's own clauses
     * already reject would pass with the scope deleted.
     */
    public function test_the_backlog_is_this_readers_plate_and_nobody_elses(): void
    {
        $this->tasks->create($this->personalId, ['title' => 'Write the funder report'], (int) $this->reader->id);

        $backlog = $this->plan()['backlog'];

        $this->assertNotNull($this->pileHolding($backlog, 'Write the funder report'));
        $this->assertStringNotContainsString(
            'A task the reader may not see',
            (string) json_encode($backlog),
            "the stranger's task must not reach this reader's plate"
        );
    }

    public function test_the_four_piles_are_all_drawn(): void
    {
        $backlog = $this->plan()['backlog'];

        foreach (PlannerBacklog::GROUPS as $group) {
            $this->assertArrayHasKey($group, $backlog, $group);
            $this->assertIsArray($backlog[$group], $group);
        }
    }

    /**
     * ⚠️ ONE ROW PER PILE, AND THE PILE IS DECIDED BY THE DUE DATE. Work due
     * beyond the horizon is in NONE of them, deliberately — a backlog listing
     * the whole quarter would bury the four rows that are actually late.
     */
    public function test_each_task_lands_in_the_pile_its_deadline_puts_it_in(): void
    {
        $this->tasks->create($this->personalId, [
            'title' => 'Late already',
            'due_date' => Carbon::now()->subDays(3)->format('Y-m-d'),
        ], (int) $this->reader->id);
        $this->tasks->create($this->personalId, [
            'title' => 'Wanted today',
            'due_date' => $this->today,
        ], (int) $this->reader->id);
        $this->tasks->create($this->personalId, [
            'title' => 'Later in the week',
            'due_date' => Carbon::now()->addDays(3)->format('Y-m-d'),
        ], (int) $this->reader->id);
        $this->tasks->create($this->personalId, ['title' => 'Someday'], (int) $this->reader->id);
        $this->tasks->create($this->personalId, [
            'title' => 'Beyond the horizon',
            'due_date' => Carbon::now()->addDays(40)->format('Y-m-d'),
        ], (int) $this->reader->id);

        $backlog = $this->plan()['backlog'];

        $this->assertSame('overdue', $this->pileHolding($backlog, 'Late already'));
        $this->assertSame('today', $this->pileHolding($backlog, 'Wanted today'));
        $this->assertSame('week', $this->pileHolding($backlog, 'Later in the week'));
        $this->assertSame('undated', $this->pileHolding($backlog, 'Someday'));
        $this->assertNull(
            $this->pileHolding($backlog, 'Beyond the horizon'),
            'work due beyond the horizon belongs to no pile'
        );
    }

    /**
     * ⚠️ THE PILE STRETCHES TO COVER THE DAY ON SCREEN. `?day=` reaches any
     * day at all, and on one past the rolling horizon the clock drew a task's
     * deadline chip while the backlog offered no row to plan against it — work
     * visible and unplannable on the same screen, because the chip refuses the
     * drag by design. The last pile widens rather than being relabelled.
     */
    public function test_a_day_beyond_the_horizon_still_offers_that_days_work(): void
    {
        $far = Carbon::now()->addDays(40);

        $this->tasks->create($this->personalId, [
            'title' => 'Forty days out',
            'due_date' => $far->format('Y-m-d'),
        ], (int) $this->reader->id);

        // On today it is beyond the horizon and in no pile — the rule the
        // widening does not change.
        $this->assertNull($this->pileHolding($this->plan()['backlog'], 'Forty days out'));

        // Looking AT that day, the pile reaches it.
        $this->assertSame(
            'week',
            $this->pileHolding($this->plan($far->format('Y-m-d'))['backlog'], 'Forty days out')
        );
    }

    /**
     * ⚠️ `require`d, NEVER THROUGH `__()` — a missing key falls back to the
     * key string, which makes a `trans()` assertion vacuous. Unaffected by
     * the Inertia flip: this reads the lang files directly, never the page.
     */
    public function test_the_planner_menu_key_exists_in_every_language(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            $this->assertArrayHasKey('js', $lang, $locale);
            $this->assertArrayHasKey('plan_menu_next_slot', $lang['js'], $locale);
            $this->assertNotSame('', trim((string) $lang['js']['plan_menu_next_slot']), $locale);

            // The ⋯ reuses the product's own label rather than minting one.
            $this->assertArrayHasKey('row_menu', $lang, $locale);

            $this->assertArrayNotHasKey('plan_grip', $lang, $locale);
        }
    }

    public function test_completed_work_is_not_offered_for_planning(): void
    {
        $done = $this->tasks->create($this->personalId, ['title' => 'Already finished'], (int) $this->reader->id);
        $this->tasks->complete($done, (int) $this->reader->id);

        $this->assertStringNotContainsString(
            'Already finished',
            (string) json_encode($this->plan()['backlog'])
        );
    }

    /**
     * ⚠️ THE ROW'S OWN IDENTITY IS `id`, {@see \App\Services\Mine\TaskWireRow}'s
     * OWN FIELD — there is no second, DOM-only identity to keep separate from
     * a task's any more (`data-plan-task` vs `data-task-id` was a Blade/JS
     * binding concern; a props array has exactly one id per row).
     */
    public function test_a_row_carries_the_planners_own_identity(): void
    {
        $task = $this->tasks->create($this->personalId, ['title' => 'Draft the appeal'], (int) $this->reader->id);

        $backlog = $this->plan()['backlog'];
        $pile = $this->pileHolding($backlog, 'Draft the appeal');

        $this->assertNotNull($pile);
        $row = $this->rowTitled($backlog[$pile], 'Draft the appeal');
        $this->assertSame((int) $task->id, $row['id']);
    }

    /**
     * ⚠️ THE FOCUS URL IS THE SERVER'S — `planFocusHrefs`, `route('app.focus',
     * …)` resolved in the controller, never a client-built `/focus?task=…`.
     * See {@see \App\Http\Controllers\PlannerController::planFocusHrefs()}.
     */
    public function test_a_row_states_where_its_task_opens_in_focus(): void
    {
        $task = $this->tasks->create($this->personalId, ['title' => 'Draft the appeal'], (int) $this->reader->id);

        $props = $this->plan();

        $this->assertSame(
            route('app.focus', ['task' => (int) $task->id]),
            $props['planFocusHrefs'][(int) $task->id]
        );
    }

    /**
     * ⚠️ THE ESTIMATE AND WHAT IS ALREADY SET ASIDE, both sibling maps keyed
     * by task id — `planEstimates` and `plannedMinutes` — because
     * {@see \App\Services\Mine\TaskWireRow} carries neither.
     */
    public function test_a_row_states_its_estimate_and_what_is_already_planned(): void
    {
        $timed = $this->tasks->create($this->personalId, [
            'title' => 'Two hours of writing',
            'duration_minutes' => 120,
        ], (int) $this->reader->id);
        $untimed = $this->tasks->create($this->personalId, ['title' => 'Nobody has said'], (int) $this->reader->id);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $timed->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);
        // ⚠️ A SECOND DAY, because the sum is Σ over every day STILL AHEAD —
        // "40m planned of 1h" is a fact about the task and not about Tuesday,
        // as long as the hours have not already been and gone. See
        // TaskTimeBlockService::planFromDayFor().
        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $timed->id,
            'block_date' => Carbon::now()->addDay()->format('Y-m-d'),
            'start_time' => '09:00',
            'duration_minutes' => 15,
        ]);

        $props = $this->plan();

        $this->assertSame(120, $props['planEstimates'][(int) $timed->id]);
        // ⚠️ `?? 0`, LIKE plan.blade.php's OWN READ OF THIS MAP
        // (`$plannedMinutes[$task->id] ?? 0`, :934). `plannedMinutes` — kept
        // exactly as {@see \App\Http\Controllers\Concerns\ReadsPlannerFacts::standingPlanMinutes()}
        // built it before this batch — carries an entry only for a row
        // {@see \App\Services\TaskTimeBlockService::planFromDayFor()} has a
        // standing fact for; a row with no blocks at all is simply absent,
        // not zero.
        $this->assertSame(45, $props['plannedMinutes'][(int) $timed->id] ?? 0);
        // ⚠️ ZERO, NOT ABSENT. "Nobody has said" and "no time at all" are
        // different answers on the Blade row; here `planEstimates` states 0
        // either way and there is nothing further for a row to distinguish —
        // the sliver's own client-side arithmetic reads it the same way.
        $this->assertSame(0, $props['planEstimates'][(int) $untimed->id]);
    }

    /**
     * ⚠️ ANOTHER ADMIN'S BLOCKS ARE NOT THIS READER'S PLAN. The sum behind
     * `plannedMinutes` is `WHERE user_id = ?` like every other read of that
     * table.
     */
    public function test_the_sliver_counts_only_this_readers_own_blocks(): void
    {
        $shared = (int) $this->spaces->create(['name' => 'Shared'], (int) $this->reader->id)->id;
        $this->access->flush();
        $this->spaces->addMember(
            Space::find($shared),
            (int) $this->stranger->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->reader->id
        );
        $this->access->flush();

        $task = $this->tasks->create($shared, [
            'title' => 'Work we share',
            'duration_minutes' => 60,
            'assigned_to' => (int) $this->reader->id,
        ], (int) $this->reader->id);

        $this->blocks->create((int) $this->stranger->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 45,
        ]);

        // ⚠️ `?? 0` — a task nobody has planned FOR THIS READER carries no
        // entry in `plannedMinutes` at all, not a zero one. See the note at
        // test_a_row_states_its_estimate_and_what_is_already_planned().
        $this->assertSame(0, $this->plan()['plannedMinutes'][(int) $task->id] ?? 0);
    }

    // ----------------------------------------------------------- the canvas

    /**
     * Task chips on the planner clock are editable so duration grips draw —
     * body-drags still go through the move/block choice menu, not a silent
     * `due_time` rewrite. {@see \App\Http\Controllers\PlannerController::dayChips()}.
     */
    public function test_a_task_chip_on_the_planners_clock_is_editable(): void
    {
        $this->tasks->create($this->personalId, [
            'title' => 'Due at four',
            'due_date' => $this->today,
            'due_time' => '16:00',
        ], (int) $this->reader->id);

        $agenda = $this->plan($this->today)['agenda'];
        $chip = $this->agendaChip($agenda, 'timed', 'title', 'Due at four');

        $this->assertNotNull($chip, 'the task chip is on the clock');
        $this->assertTrue($chip['can_edit']);
    }

    /**
     * ⚠️ AND A BLOCK IS STILL LIVE THERE. `can_edit` false is a statement
     * about TASKS; a block grants its own gestures off its own id, unrelated
     * to the task flag beside it.
     */
    public function test_a_block_on_the_planners_clock_is_on_the_agenda(): void
    {
        $block = $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 90,
        ]);

        $agenda = $this->plan($this->today)['agenda'];
        $chip = $this->agendaChip($agenda, 'timed', 'block_id', (int) $block->id);

        $this->assertNotNull($chip);
        $this->assertSame('time_block', $chip['type']);
    }

    /**
     * ⚠️ THE PAGE THE FINISH ROW WAS ASKED FOR, and it reaches `block_task`/
     * `block_task_do` through four hops none of the other tests of it walk:
     * `ReadsPlannerFacts::plannerDay()` → `timeBlockChips()` →
     * `TimeBlockReader::chips()` → `TimeBlockChip::from()`. My Tasks and Home
     * each prove their own route to the same chip shape; any of these hops
     * narrowing what it forwards would take the fact off THIS clock with both
     * of those still green.
     */
    public function test_a_block_on_the_planners_clock_offers_to_finish_its_task(): void
    {
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Write the funder report',
        ], (int) $this->reader->id);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 90,
        ]);

        $agenda = $this->plan($this->today)['agenda'];
        $chip = $this->agendaChip($agenda, 'timed', 'block_task', (int) $task->id);

        $this->assertNotNull($chip);
        $this->assertTrue($chip['block_task_do']);
    }

    /**
     * ⚠️ AND THE PLANNER DROPS IT ON THE SAME TERMS THE OTHER TWO DO. A block
     * planned against work somebody has already finished keeps its id and its
     * link, and has nothing left to complete.
     */
    public function test_the_planners_clock_drops_the_offer_once_the_task_is_done(): void
    {
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Write the funder report',
        ], (int) $this->reader->id);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 90,
        ]);

        Task::where('id', (int) $task->id)->update(['completed_at' => Carbon::now()->subHour()]);

        $agenda = $this->plan($this->today)['agenda'];
        $chip = $this->agendaChip($agenda, 'timed', 'block_task', (int) $task->id);

        $this->assertNotNull($chip);
        $this->assertFalse($chip['block_task_do']);
    }

    /**
     * ⚠️ A BARE BLOCK NAMES NO TASK AND OFFERS NO WAY TO FINISH ONE, which on
     * this page is worth its own line: the planner is the screen where a block
     * is most often made from nothing at all, straight onto the clock.
     */
    public function test_a_bare_block_on_the_planner_offers_nothing_to_finish(): void
    {
        $block = $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 90,
        ]);

        $agenda = $this->plan($this->today)['agenda'];
        $chip = $this->agendaChip($agenda, 'timed', 'block_id', (int) $block->id);

        $this->assertNotNull($chip);
        $this->assertNull($chip['block_task']);
    }

    /**
     * ⚠️ THE YOUNG-TABLE POSTURE, the one TimeBlockReader already takes for
     * the chips: a deploy checks out code before it migrates, and inside that
     * window every read of `task_time_blocks` throws. The planner degrades to
     * "nothing planned", which is exactly true where there is no table.
     */
    public function test_the_planner_survives_the_blocks_table_not_existing_yet(): void
    {
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Still listed',
            'duration_minutes' => 60,
        ], (int) $this->reader->id);

        $this->dropTableForTest('time_blocks');

        $props = $this->plan();

        $this->assertNotNull($this->pileHolding($props['backlog'], 'Still listed'));
        // `?? 0` — with the table gone, `whileTableIsYoung()` catches and
        // returns `[]`, so nothing is in `plannedMinutes` at all.
        $this->assertSame(0, $props['plannedMinutes'][(int) $task->id] ?? 0);
        $this->assertSame(0, $props['capacity']['planned']);
        $this->assertIsArray($props['agenda'], 'the clock must still draw');
    }

    // ------------------------------------------------------- the peek (9c)

    /**
     * ⚠️ THE PANEL'S ACCESS ARGUMENT SURVIVES THE FLIP EVEN THOUGH ITS DOM
     * WIRING DOES NOT — the drawer's own React port is a different batch's
     * page. What this file can still prove is that a task on this clock is
     * the SAME task id the drawer would be asked to open, which `agenda`
     * already states per chip; the peek gesture itself is
     * `resources/js/web/`'s own test now.
     */

    // ------------------------------------------- phase P: the all-day band

    /**
     * ⚠️ NO TASK CHIPS IN THE RENDERED BAND, and the fixture is the one that
     * makes the point: a task due today with NO due time is drawn in the band
     * on every other clock — and here it is already the backlog's "Due today"
     * pile, where it can be DRAGGED onto an hour.
     *
     * ⚠️ AND THIS IS NOW A FRONTEND FILTER, NOT A CONTROLLER ONE.
     * `DayAgenda::from()` buckets purely on clock time — a task with no
     * `due_time` lands in `agenda['allDay']` exactly like a meeting — and it
     * was `agenda.blade.php`'s own `$bandChips` that dropped anything whose
     * `type` was not `gcal`/`ics` before drawing the band. Whichever
     * component replaces that partial reads the same `type` field to do the
     * same filtering; what this test can still prove from the props alone is
     * the DATA that filter reads.
     */
    public function test_the_planners_agenda_carries_the_untimed_task_and_no_task_chips_are_shipped_undraggable(): void
    {
        $this->tasks->create($this->personalId, [
            'title' => 'Owed today, unclocked',
            'due_date' => $this->today,
        ], (int) $this->reader->id);

        $props = $this->plan();
        $agenda = $props['agenda'];

        $chip = $this->agendaChip($agenda, 'allDay', 'title', 'Owed today, unclocked');
        $this->assertNotNull($chip, "a task with no due time lands in the agenda's all-day bucket");
        $this->assertSame('task', $chip['type']);
        // Every task chip is editable since 4776b464 — see dayChips(). The
        // band keeps it out by `type` in allDayBand(), not by this flag.
        $this->assertTrue($chip['can_edit']);

        // The same task is still a row in the pile it can be planned from.
        $this->assertSame('today', $this->pileHolding($props['backlog'], 'Owed today, unclocked'));
    }

    /**
     * ⚠️ A TIMED TASK NEVER REACHES THE ALL-DAY BUCKET AT ALL. The band is
     * about work filed under the DAY; a task at 10:00 has a clock time, so
     * `DayAgenda::from()` places it in `timed` on the server, before any
     * frontend filter is even asked.
     */
    public function test_a_day_with_timed_work_places_the_task_in_the_timed_bucket_not_all_day(): void
    {
        $this->tasks->create($this->personalId, [
            'title' => 'Due at ten',
            'due_date' => $this->today,
            'due_time' => '10:00',
        ], (int) $this->reader->id);

        $agenda = $this->plan()['agenda'];

        $this->assertNull($this->agendaChip($agenda, 'allDay', 'title', 'Due at ten'));
        $this->assertNotNull($this->agendaChip($agenda, 'timed', 'title', 'Due at ten'));
    }

    /**
     * ⚠️ AN ALL-DAY MEETING IS THE ONE THING THE BAND IS KEPT FOR. Somebody
     * else's claim on the whole of a day is exactly what a planner has to see
     * before it spends those hours.
     *
     * ⚠️ UNCAPPED AND UNFILTERED IN `agenda.allDay`, DELIBERATELY, AND THAT IS
     * NOT THE WHOLE STORY ANY MORE. `agenda.allDay` is
     * `DayAgenda::forWindow()`'s shared shape and My Tasks reads the same key,
     * so it states the full, unordered set. The planner's own three decisions
     * — filter to calendar types, order, cut at two — now arrive beside it as
     * the `band` prop; see the three tests below this one. When this docblock
     * was written they were said to have "no controller equivalent any more",
     * which was true of that commit and is why they were nearly lost.
     */
    public function test_all_day_meetings_reach_the_agenda_with_their_source_type(): void
    {
        $this->subscribeAllDay((int) $this->reader->id, [
            'Bank holiday',
            'Team offsite',
            'Conference day',
            'Somebody on leave',
        ]);

        $agenda = $this->plan()['agenda'];

        foreach (['Bank holiday', 'Team offsite', 'Conference day', 'Somebody on leave'] as $title) {
            $chip = $this->agendaChip($agenda, 'allDay', 'title', $title);
            $this->assertNotNull($chip, $title);
            $this->assertSame(SubscribedEventChip::TYPE, $chip['type'], $title);
        }
    }

    /**
     * ⚠️ A TASK IS NOT IN THE PLANNER'S BAND, AND IT IS IN MY TASKS'. This is
     * the first of `agenda.blade.php`'s three `$planner` decisions
     * (`:88-100`), and the one no markup assertion would have missed quietly:
     * a planner asks "when will I do it", and a task due today with no time
     * already has a pile two columns left to sit in. The meeting stays because
     * it is somebody else's claim on hours this reader is about to spend.
     */
    public function test_the_band_keeps_meetings_and_drops_tasks(): void
    {
        $this->tasks->create($this->personalId, [
            'title' => 'Owed today, unclocked',
            'due_date' => $this->today,
        ], (int) $this->reader->id);
        $this->subscribeAllDay((int) $this->reader->id, ['Bank holiday']);

        $props = $this->plan();

        $bandTitles = array_map(
            static fn (array $chip): string => (string) $chip['title'],
            array_merge($props['band']['shown'], $props['band']['rest'])
        );

        $this->assertSame(['Bank holiday'], $bandTitles);
        $this->assertContains(
            SubscribedEventChip::TYPE,
            array_column($props['band']['shown'], 'type')
        );

        // The unfiltered key still carries both, because My Tasks reads it.
        $allDayTitles = array_map(
            static fn (array $chip): string => (string) $chip['title'],
            $props['agenda']['allDay']
        );
        $this->assertContains('Owed today, unclocked', $allDayTitles);
        $this->assertContains('Bank holiday', $allDayTitles);
    }

    /**
     * ⚠️ ORDERED BEFORE IT IS CUT — `agenda.blade.php:118-125`. Which two chips
     * survive the cap would otherwise be decided by the order the feeds
     * happened to merge in, so a reader who had learnt that their holiday
     * calendar folds and their stand-up shows would have that swap the day a
     * feed was added. Titles here are deliberately inserted out of order.
     */
    public function test_the_band_is_ordered_by_title_before_it_is_cut(): void
    {
        $this->subscribeAllDay((int) $this->reader->id, [
            'Quarter freeze',
            'Anna on leave',
            'Company all-hands',
            'Board offsite',
        ]);

        $band = $this->plan()['band'];

        $this->assertSame(
            ['Anna on leave', 'Board offsite'],
            array_map(static fn (array $c): string => (string) $c['title'], $band['shown'])
        );
        $this->assertSame(
            ['Company all-hands', 'Quarter freeze'],
            array_map(static fn (array $c): string => (string) $c['title'], $band['rest'])
        );
    }

    /**
     * ⚠️ THE TOGGLE'S BOTH WORDS TRAVEL WITH THE CUT. It swaps between them
     * without asking the server again, and neither key is in the `js` group
     * (`plan_allday_more`/`_less` are top-level, en:2857-2858; the group starts
     * at en:3984), so `PijuT` cannot reach them and they are props.
     *
     * ⚠️ AND A BAND UNDER THE CAP STILL CARRIES THEM, with an empty `rest` —
     * "no toggle is drawn" is the count being zero, not the words being absent,
     * which is the distinction that keeps a missing lang key visible.
     */
    public function test_the_band_says_how_many_it_folded_away(): void
    {
        $this->subscribeAllDay((int) $this->reader->id, [
            'Anna on leave',
            'Board offsite',
            'Company all-hands',
            'Quarter freeze',
        ]);

        $band = $this->plan()['band'];

        $this->assertCount(2, $band['rest']);
        $this->assertSame(
            trans_choice('app.plan_allday_more', 2, ['count' => 2]),
            $band['moreLabel']
        );
        $this->assertSame(__('app.plan_allday_less'), $band['lessLabel']);
        $this->assertNotSame('app.plan_allday_more', $band['moreLabel']);
        $this->assertNotSame('app.plan_allday_less', $band['lessLabel']);
    }

    /**
     * ⚠️ THE CLOCK'S WORDS ARE A TWIN OF `/mine`'s, AND THIS TEST EXISTS TO
     * CATCH THE DRIFT. `MineScreen::calendarChrome()` (`MineScreen.php:2381`)
     * builds the identical ten for `/mine?view=calendar`, and this page's
     * clock is composed from that screen's own components — so the two maps
     * are one contract kept in two files. Asserted key-for-key against
     * `MineScreen`'s source rather than against a copied literal, so a key
     * renamed there fails HERE rather than shipping a React grid whose band
     * has no heading.
     */
    public function test_the_clock_words_match_my_tasks_key_for_key(): void
    {
        $words = $this->plan()['agendaWords'];

        $mine = file_get_contents(base_path('app/Services/Mine/MineScreen.php'));
        $this->assertIsString($mine);

        // ⚠️ `before(after(…))`, NOT `between()`. `Str::between()` is
        // `beforeLast(after(…))`, so it runs to the LAST `],` in the file and
        // swallows every map after this one — which is how this test first
        // failed, on a key from a different block entirely.
        $block = Str::before(Str::after($mine, "'agenda' => ["), '],');
        preg_match_all("/'([a-zA-Z]+)' => __\('(app\.[a-z_]+)'\)/", $block, $found, PREG_SET_ORDER);
        $this->assertNotEmpty($found, 'MineScreen no longer has an agenda words map in the shape this test reads');

        $expected = [];
        foreach ($found as $pair) {
            $expected[$pair[1]] = $pair[2];
        }

        $this->assertSame(array_keys($expected), array_keys($words));

        foreach ($expected as $prop => $key) {
            $this->assertSame(__($key), $words[$prop], $prop);
            $this->assertNotSame($key, $words[$prop], $key . ' is missing from every locale');
        }
    }

    /**
     * ⚠️ THE CAPS COME FROM THE SERVICES THAT ENFORCE THEM, never from a
     * literal. Blade drew `maxlength` off these same constants and the React
     * modals had 160/500/500 typed in — three more places to remember on the
     * day a cap moves, which is the drift `TaskWeekCloseService::numbered()`
     * already argues against for `MAX_INTENTIONS`.
     */
    public function test_the_length_caps_are_the_services_own(): void
    {
        $caps = $this->plan()['caps'];

        $this->assertSame(TaskDayCloseService::NOTE_MAX, $caps['dayNote']);
        $this->assertSame(TaskWeekCloseService::TITLE_MAX, $caps['weekTitle']);
        $this->assertSame(TaskWeekCloseService::NOTE_MAX, $caps['weekNote']);

        foreach ($caps as $name => $cap) {
            $this->assertIsInt($cap, $name);
            $this->assertGreaterThan(0, $cap, $name);
        }
    }

    /**
     * Today's top priority rides the plan for today only: the prop is a closure
     * (unlensed, like Home's), `null` on any other day.
     */
    public function test_the_priority_prop_is_present_for_today_and_null_for_tomorrow(): void
    {
        $today = $this->plan()['priority'];
        $this->assertSame($this->today, $today['today']['day']);
        $this->assertSame(TaskDayCloseService::PRIORITY_MAX, $today['max']);
        $this->assertArrayHasKey('words', $today);

        $this->assertNull($this->plan(Carbon::parse($this->today)->addDay()->format('Y-m-d'))['priority']);
    }

    /**
     * ⚠️ THE ROW'S TWO SERVER-BUILT URLS, AND THE SENTENCE A BROWSER COULD NOT
     * HAVE COMPOSED. `plan_planned_elsewhere` is a ROOT-group key (en:2867)
     * whose `:day` is `Carbon::translatedFormat('D j M')` — neither half is
     * reachable from TypeScript, so the whole sentence is finished here.
     *
     * ⚠️ AND THE VISIBLE FRAGMENT IS NOT THE SENTENCE. The blade draws "Thu 3"
     * for the eye and the full sentence for a screen reader, which is why both
     * are sent rather than one derived from the other.
     */
    public function test_a_row_carries_the_urls_the_server_built_for_it(): void
    {
        // A row in the backlog to have a name, and a task with minutes on a
        // LATER day than the one on screen so the "elsewhere" branch is taken.
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Owed, and unclocked',
            'due_date' => $this->today,
        ], (int) $this->reader->id);

        // ⚠️ MINUTES ON A LATER DAY AND NONE ON THIS ONE, which is exactly the
        // condition `plan.blade.php:951-956` gates the "elsewhere" link on:
        // more minutes in total than on the day on screen, and a `next` day
        // carrying them. Without this the loop below iterates an empty map and
        // proves nothing — the trap this page has been caught by before.
        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => Carbon::parse($this->today)->addDays(2)->format('Y-m-d'),
            'start_time' => '09:00',
            'duration_minutes' => 45,
        ]);

        $props = $this->plan();

        $this->assertNotEmpty(
            $props['planElsewhere'],
            'the fixture must take the elsewhere branch, or the loop below asserts nothing'
        );

        // Every backlog row has somewhere for its name to lead.
        $ids = [];

        foreach ($props['backlog'] as $rows) {
            foreach ($rows as $row) {
                $ids[] = (int) $row['id'];
            }
        }

        $this->assertNotEmpty($ids, 'the fixture must have at least one backlog row');

        // ⚠️ AND THE SAME IS ASKED OF `planFocusHrefs`, EXHAUSTIVELY, BECAUSE A
        // MISSING KEY IS NOW A MISSING MENU ROW AND NOTHING ELSE. Both maps are
        // stamped onto the row as `data-plan-open`/`data-plan-focus`
        // (`ui/app/plan/PlanBacklogRow.tsx`), and `web/menu/row.ts`'s
        // `planStateOf()` gates "Open task"/"Open in focus" on them — a row
        // absent from either map draws one row fewer than Blade did, silently,
        // with nothing on screen to say so. Asserting one id (as the focus
        // test above does) proves the ROUTE; this loop proves the COVERAGE.
        foreach ($ids as $id) {
            $this->assertArrayHasKey($id, $props['planOpenHrefs'], 'row ' . $id . ' has no open href');
            $this->assertSame(route('app.items.open', ['task' => $id]), $props['planOpenHrefs'][$id]);

            $this->assertArrayHasKey($id, $props['planFocusHrefs'], 'row ' . $id . ' has no focus href');
            $this->assertSame(route('app.focus', ['task' => $id]), $props['planFocusHrefs'][$id]);
        }

        // The "elsewhere" link is present only where the facts say so, and
        // carries a finished sentence with no placeholder left in it.
        foreach ($props['planElsewhere'] as $taskId => $link) {
            $fact = $props['planFacts'][$taskId] ?? null;

            $this->assertNotNull($fact, 'an elsewhere link with no fact behind it');
            $this->assertGreaterThan($fact['onDay'], $fact['minutes'], 'task ' . $taskId);
            $this->assertNotNull($fact['next'], 'task ' . $taskId);

            $this->assertStringContainsString('day=' . Carbon::parse($fact['next'])->format('Y-m-d'), $link['href']);
            $this->assertNotSame('', $link['dateText']);
            $this->assertStringNotContainsString(':day', $link['said']);
            $this->assertNotSame('app.plan_planned_elsewhere', $link['said']);
            $this->assertStringContainsString($link['dateText'], $link['said']);
        }

        // And the condition is exhaustive the other way: no fact that qualifies
        // may be missing a link.
        foreach ($props['planFacts'] as $taskId => $fact) {
            if (($fact['minutes'] ?? 0) > ($fact['onDay'] ?? 0) && ($fact['next'] ?? null) !== null) {
                $this->assertArrayHasKey($taskId, $props['planElsewhere'], 'task ' . $taskId . ' qualifies and has no link');
            }
        }
    }

    /**
     * ⚠️ THE WEEK'S OWN SENTENCE, WHICH THE FLIP LOST ENTIRELY.
     * `plan.blade.php:760-775` draws a button carrying the week's first
     * intention — or that title plus a count of the rest — and after the port
     * `bookend.line`/`bookend.more` were still on the wire with nothing
     * drawing them. The sentence is finished server-side because
     * `week_line_more` is a ROOT-group key (en:2595) taking `:title` and
     * `:count`, and a React file has no `__()` to fill those in.
     *
     * ⚠️ NULL IS THE "NOTHING TO SAY" CASE, matching the blade's own `@if`,
     * so the absent case is a missing button rather than an empty one.
     */
    public function test_the_week_line_says_what_the_week_is_for(): void
    {
        $props = $this->plan();

        // A week with no intentions says nothing at all.
        if ($props['bookend']['line'] === null) {
            $this->assertNull($props['weekLine'], 'no line means no button');
        } else {
            $this->assertIsArray($props['weekLine']);
            $this->assertSame(__('app.week_line_label'), $props['weekLine']['label']);
            $this->assertNotSame('app.week_line_label', $props['weekLine']['label']);

            $expected = ($props['bookend']['more'] ?? 0) > 0
                ? __('app.week_line_more', [
                    'title' => $props['bookend']['line'],
                    'count' => $props['bookend']['more'],
                ])
                : $props['bookend']['line'];

            $this->assertSame($expected, $props['weekLine']['said']);
            $this->assertStringNotContainsString(':title', (string) $props['weekLine']['said']);
            $this->assertStringNotContainsString(':count', (string) $props['weekLine']['said']);
        }

        // The key itself must resolve in every locale, whichever branch ran.
        $this->assertNotSame('app.week_line_more', __('app.week_line_more', ['title' => 'x', 'count' => 2]));
    }

    /**
     * ⚠️ THE BACKLOG'S WORDS, AND THE FOUR PILE NAMES COUNTED OFF
     * `PlannerBacklog::GROUPS` RATHER THAN TYPED. The pile keys are the
     * server's list and `backlog` itself is keyed by it, so a fifth pile added
     * there must arrive here with a name — asserted against the constant so
     * this test fails on that day instead of the page drawing a heading-less
     * column.
     *
     * ⚠️ `row_menu` IS DELIBERATELY ABSENT. It is a `js`-group key (en:5674)
     * and the backlog reads it through `PijuT`, as does `app.tasks` (en:6055).
     * Asserted here so the absence reads as a decision rather than a gap.
     */
    public function test_the_backlog_carries_its_own_words(): void
    {
        $words = $this->plan()['backlogWords'];

        $keys = [
            'heading' => 'app.plan_backlog',
            'all' => 'app.plan_group_all',
            'filterLabel' => 'app.plan_filter_label',
            'filterPlaceholder' => 'app.plan_filter_placeholder',
            'filterClear' => 'app.plan_filter_clear',
            'filterNone' => 'app.plan_filter_none',
            'groupEmpty' => 'app.plan_group_empty',
        ];

        foreach ($keys as $prop => $key) {
            $this->assertSame(__($key), $words[$prop], $prop);
            $this->assertNotSame($key, $words[$prop], $key . ' is missing from every locale');
        }

        $this->assertSame(PlannerBacklog::GROUPS, array_keys($words['groups']));

        foreach (PlannerBacklog::GROUPS as $group) {
            $this->assertSame(__('app.plan_group_' . $group), $words['groups'][$group], $group);
            $this->assertNotSame('app.plan_group_' . $group, $words['groups'][$group], $group);
        }

        $this->assertArrayNotHasKey('rowMenu', $words, 'row_menu is a js-group key and is read through PijuT');
    }

    /**
     * ⚠️ THE THREE MODALS' CHROME, AND THE TWO KEYS THAT ARE NOT `app.php`
     * KEYS AT ALL. `Cancel` and `Save` are Laravel literal-string
     * translations out of `lang/es.json` / `lang/it.json` — a third channel
     * beside the root group and the `js` group, with no `en.json` because
     * English is the literal. `plan-at.blade.php:95` and
     * `plan-week-open.blade.php:160` draw them that way, so the props do too;
     * a React file has no door to that channel at all.
     *
     * ⚠️ AND THE NUMBERED SENTENCES ARE COUNTED OFF THE SERVICE. There is one
     * per intention line and `TaskWeekCloseService::MAX_INTENTIONS` is what
     * says how many — asserted against the constant here rather than against
     * a literal five, so this test moves with it the way
     * `plan-week-open.blade.php:99` does.
     */
    public function test_the_modals_carry_their_own_chrome(): void
    {
        $props = $this->plan();

        $this->assertSame(
            ['go' => __('app.plan_at_go'), 'cancel' => __('Cancel')],
            $props['atWords']
        );

        foreach ([
            'closeWords' => [
                'title' => 'app.day_close_title',
                'lead' => 'app.day_close_lead',
                'doneTitle' => 'app.day_close_done_title',
                'groupPlanned' => 'app.day_close_group_planned',
                'groupOffPlan' => 'app.day_close_group_offplan',
                'unfinishedTitle' => 'app.day_close_unfinished_title',
                'unreachedTitle' => 'app.day_close_unreached_title',
                'noteLabel' => 'app.day_close_note_label',
                'notePlaceholder' => 'app.day_close_note_placeholder',
                'confirm' => 'app.day_close_confirm',
                'empty' => 'app.day_close_empty',
            ],
            'weekCloseWords' => [
                'title' => 'app.week_close_title',
                'lead' => 'app.week_close_lead',
                'intentionsTitle' => 'app.week_close_intentions_title',
                'daysTitle' => 'app.week_close_days_title',
                'noteLabel' => 'app.week_close_note_label',
                'notePlaceholder' => 'app.week_close_note_placeholder',
                'confirm' => 'app.week_close_confirm',
                'empty' => 'app.week_close_empty',
            ],
        ] as $prop => $keys) {
            $this->assertSame(array_keys($keys), array_keys($props[$prop]), $prop);

            foreach ($keys as $name => $key) {
                $this->assertSame(__($key), $props[$prop][$name], $prop . '.' . $name);
                $this->assertNotSame($key, $props[$prop][$name], $key . ' is missing from every locale');
            }
        }

        $open = $props['weekOpenWords'];
        $this->assertSame(__('app.week_open_title'), $open['title']);
        $this->assertSame(__('app.week_open_lead'), $open['lead']);
        $this->assertSame(__('app.week_open_placeholder'), $open['placeholder']);
        $this->assertSame(__('Save'), $open['save']);

        // One sentence per line, already numbered, counted off the service.
        foreach (['label' => 'app.week_open_label', 'moveUp' => 'app.week_open_move_up', 'moveDown' => 'app.week_open_move_down'] as $name => $key) {
            $this->assertCount(TaskWeekCloseService::MAX_INTENTIONS, $open[$name], $name);

            foreach (range(1, TaskWeekCloseService::MAX_INTENTIONS) as $n) {
                $this->assertSame(__($key, ['n' => $n]), $open[$name][$n - 1], $name . ' ' . $n);
                $this->assertStringNotContainsString(':n', $open[$name][$n - 1], $name . ' ' . $n . ' still carries its placeholder');
            }
        }
    }

    /**
     * ⚠️ THE HEAD'S BUTTON WORDS ARE PROPS, AND `today` IS WHY THIS TEST
     * ASSERTS THE VALUE AND NOT MERELY THE KEY. Fourteen of these fifteen keys
     * exist ONLY at the root of `lang/{locale}/app.php`, so a React control
     * reaching for them through `PijuT` would render the key itself and the
     * mistake would be loud. `today` exists at the root (en:1678, the one the
     * blade drew) AND inside the `js` group (en:6084) — so that one would find
     * a real string, render it, and look perfectly correct while being a
     * different translator's answer to a different question. Asserting against
     * `__('app.today')` is what tells the two apart.
     */
    public function test_the_head_carries_every_static_button_word(): void
    {
        $labels = $this->plan()['labels'];

        $keys = [
            'previousDay' => 'app.previous_day',
            'nextDay' => 'app.next_day',
            'today' => 'app.today',
            'jump' => 'app.plan_jump',
            'jumpGo' => 'app.plan_jump_go',
            'weekNav' => 'app.plan_week_nav',
            'weekFull' => 'app.plan_week_full',
            'more' => 'app.plan_more',
            'moreWeek' => 'app.plan_more_week',
            'moreView' => 'app.plan_more_view',
            'dayClose' => 'app.day_close_button',
            'weekOpen' => 'app.week_open_button',
            'weekClose' => 'app.week_close_button',
            'weekCloseLast' => 'app.week_close_last_button',
            'aiPlan' => 'app.ai_plan_button',
        ];

        $this->assertSame(array_keys($keys), array_keys($labels));

        foreach ($keys as $prop => $key) {
            $this->assertSame(__($key), $labels[$prop], $prop);
            $this->assertNotSame($key, $labels[$prop], $key . ' is missing from every locale');
        }

        // ⚠️ AND NOT THE `js` GROUP'S `today`, which is a different string for
        // a different screen. If these ever become the same sentence this
        // assertion is the one to argue with, not to delete.
        $this->assertSame(__('app.today'), $labels['today']);
    }

    /**
     * ⚠️ THE FIVE SENTENCES BESIDE THE NUDGE DOTS. Every one of them was a
     * `<span class="uk-hidden-visually">` in `plan.blade.php` (`:438`, `:508`,
     * `:529` and the two beside it): the dot is what a reader who can see it
     * gets, and this is what a screen reader is given instead. `closeNudge` and
     * `bookend`'s flags say WHETHER a dot is drawn; these say what it says.
     *
     * ⚠️ ASSERTED AGAINST `__()` AND ALSO AGAINST THE BARE KEY, because a key
     * missing from every locale renders as itself and would satisfy the first
     * assertion alone.
     */
    public function test_every_nudge_carries_the_sentence_a_screen_reader_is_given(): void
    {
        $said = $this->plan()['nudgeSaid'];

        $keys = [
            'day' => 'app.day_close_nudge',
            'more' => 'app.plan_more_nudge',
            'weekOpen' => 'app.week_open_nudge',
            'weekClose' => 'app.week_close_nudge',
            'weekLast' => 'app.week_close_last_nudge',
        ];

        $this->assertSame(array_keys($keys), array_keys($said));

        foreach ($keys as $prop => $key) {
            $this->assertSame(__($key), $said[$prop], $prop);
            $this->assertNotSame($key, $said[$prop], $key . ' is missing from every locale');
            $this->assertNotSame('', trim((string) $said[$prop]), $prop);
        }
    }

    /**
     * ⚠️ RE-POINTED AT THE INERTIA PROPS, NOT BLADE MARKUP. My Tasks is a
     * different controller ({@see \App\Http\Controllers\MyTasksController})
     * and still untouched by THIS page's own filtering — but `/mine` now
     * answers Inertia unconditionally (the Blade page and its `react_mine`
     * flag are both deleted), so `bandOf()`'s scraped-HTML idiom no longer
     * has anything to scrape. The server-testable half of "no cap" survives
     * intact: unlike {@see self::plan()}'s own `props['band']`, which
     * {@see self::test_all_day_meetings_are_kept_and_capped_at_two()} (below)
     * proves is split into `shown`/`rest` at a hard cap of two,
     * `MineWire::calendarProps()`'s `agenda.allDay` for My Tasks carries no
     * such split at all — the whole, uncapped {@see \App\Services\DayAgenda}
     * output, however many chips it holds.
     *
     * ⚠️ THE `data-add-day` ASSERTION IS DROPPED, NOT REPLACED WITH A PROPS
     * CHECK, on the same grounds
     * {@see self::test_the_all_day_plus_is_not_offered_on_the_planner()}
     * gives for the Planner's own "+": `PlannerController::show()`'s own "NO
     * `planner` flag on the wire" comment and `PlanClockAllDayBandProps`
     * carrying no `addLabel`/`onAdd` at all mean whether the "+" is offered
     * is now a purely client-side rendering decision with no server flag
     * behind it, on this screen exactly as much as on the Planner's. There is
     * no prop left for this test to assert against.
     */
    public function test_my_tasks_keeps_the_whole_band_with_no_cap(): void
    {
        $this->tasks->create($this->personalId, [
            'title' => 'Owed today, unclocked',
            'due_date' => $this->today,
        ], (int) $this->reader->id);
        $this->subscribeAllDay((int) $this->reader->id, [
            'Bank holiday',
            'Team offsite',
            'Conference day',
            'Somebody on leave',
        ]);

        AdminAuthService::clearCache();

        $props = $this->actingAs($this->reader)
            ->get('/mine?' . http_build_query(['view' => 'calendar', 'cal' => 'day', 'day' => $this->today]))
            ->assertOk()
            ->inertiaProps();

        $allDay = $props['agenda']['allDay'] ?? null;
        $this->assertIsArray($allDay);

        $titles = array_map(static fn (array $chip): mixed => $chip['title'] ?? null, $allDay);

        $this->assertContains('Owed today, unclocked', $titles, 'the task chip stays there');
        $this->assertContains('Conference day', $titles);
        $this->assertContains('Somebody on leave', $titles);
        $this->assertCount(5, $allDay, 'the task plus all four subscribed events, none dropped by a cap');

        $this->assertArrayNotHasKey(
            'band',
            $props,
            "My Tasks' own agenda carries no capped 'band' split at all — that key belongs to the "
            . "Planner's props()['band'] only."
        );
    }

    /**
     * ⚠️ `require`d, NEVER THROUGH `__()` — a missing key falls back to the
     * key string, which makes a `trans()` assertion vacuous.
     */
    public function test_the_bands_cap_words_exist_in_every_language(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            $this->assertArrayHasKey('plan_allday_more', $lang, $locale);
            $this->assertArrayHasKey('plan_allday_less', $lang, $locale);
            $this->assertNotSame('', trim((string) $lang['plan_allday_less']), $locale);
            // ⚠️ A PLURAL PAIR. `trans_choice` needs the `|`, and a single form
            // there answers the same words for one row and for nine.
            $this->assertStringContainsString('|', (string) $lang['plan_allday_more'], $locale);
            $this->assertStringContainsString(':count', (string) $lang['plan_allday_more'], $locale);
        }
    }

    // ------------------------------------------- phase P: the settled rows

    /**
     * ⚠️ A ROW WHOSE HOURS ARE FOUND SETTLES — `planSettled` — BUT THE SERVER
     * DOES NOT RE-SORT THE PILE. Sinking a settled row to the foot of its pile
     * used to be `plan.blade.php`'s own `usort()`; it is client-side work now,
     * off `planEstimates` + `plannedMinutes` (or `planSettled` directly), and
     * `backlog` keeps `MyTaskQuery`'s own order whatever is planned — the same
     * order `planOrder` states per row.
     */
    public function test_a_fully_planned_row_settles_without_the_server_reordering_the_pile(): void
    {
        $first = $this->tasks->create($this->personalId, [
            'title' => 'Aaa first unplanned',
            'due_date' => $this->today,
        ], (int) $this->reader->id);
        $spoken = $this->tasks->create($this->personalId, [
            'title' => 'Bbb hours already found',
            'due_date' => $this->today,
            'duration_minutes' => 60,
        ], (int) $this->reader->id);
        $last = $this->tasks->create($this->personalId, [
            'title' => 'Ccc second unplanned',
            'due_date' => $this->today,
        ], (int) $this->reader->id);

        $order = [(int) $first->id, (int) $spoken->id, (int) $last->id];

        $before = $this->plan();
        $this->assertSame($order, array_column($before['backlog']['today'], 'id'), "the query's own order");
        $this->assertArrayNotHasKey((int) $spoken->id, $before['planSettled']);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $spoken->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $after = $this->plan();

        $this->assertSame(
            $order,
            array_column($after['backlog']['today'], 'id'),
            'the server never reorders the pile — settling is client-side'
        );
        $this->assertTrue($after['planSettled'][(int) $spoken->id] ?? false, 'its hours are found');
        $this->assertArrayNotHasKey((int) $first->id, $after['planSettled']);
        $this->assertArrayNotHasKey((int) $last->id, $after['planSettled']);
    }

    /**
     * ⚠️ WITH NO ESTIMATE, ANY BLOCK AT ALL SETTLES THE ROW — the other half
     * of `planSettled`'s predicate, and it is not a shortcut. There is no
     * remainder to measure against.
     */
    public function test_a_row_with_no_estimate_settles_on_its_first_block(): void
    {
        $vague = $this->tasks->create($this->personalId, [
            'title' => 'No estimate at all',
            'due_date' => $this->today,
        ], (int) $this->reader->id);
        $id = (int) $vague->id;

        $this->assertSame(0, $this->plan()['planEstimates'][$id]);
        $this->assertArrayNotHasKey($id, $this->plan()['planSettled']);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => $id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $this->assertTrue($this->plan()['planSettled'][$id] ?? false);
    }

    /**
     * ⚠️ PART OF AN ESTIMATE IS NOT ALL OF IT. Half an hour set aside against
     * a two-hour job is the sliver moving, not the row settling.
     */
    public function test_a_partly_planned_row_does_not_settle(): void
    {
        $big = $this->tasks->create($this->personalId, [
            'title' => 'Two hours of it',
            'due_date' => $this->today,
            'duration_minutes' => 120,
        ], (int) $this->reader->id);
        $id = (int) $big->id;

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => $id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 30,
        ]);

        $props = $this->plan();

        $this->assertNotNull($this->pileHolding($props['backlog'], 'Two hours of it'));
        $this->assertArrayNotHasKey($id, $props['planSettled']);
        $this->assertSame(30, $props['plannedMinutes'][$id] ?? 0);
        $this->assertSame(120, $props['planEstimates'][$id]);
    }

    // ------------------------------------------------- the strip and the head

    public function test_the_week_strip_draws_seven_pills_with_a_load_each(): void
    {
        $days = $this->plan()['week']['days'];

        $this->assertCount(7, $days);

        foreach ($days as $pill) {
            $this->assertIsInt($pill['load'], $pill['day']);
        }

        // Monday-first, the product's convention — the first pill is the shown
        // day's Monday.
        $monday = PlannerWeek::mondayOf($this->today, $this->today);
        $this->assertSame($monday, $days[0]['day']);
    }

    // -------------------------------------------- the strip opens on today

    /*
     * ⚠️ EVERY TEST IN THIS SECTION FREEZES THE CLOCK, AND IT HAS TO. Whether
     * the week on screen has anything BEHIND it depends on the weekday the
     * suite happens to run on: on a Monday the current week has no past day at
     * all, so a test written against the real clock would assert nothing on one
     * day in seven and be green for the wrong reason on the other six.
     * Thursday 3 September 2026 gives three days behind, today, and three
     * ahead — the ordinary shape of this page.
     */

    /**
     * ⚠️ PLANNING IS FORWARD-FACING — Sunsama's idiom, decided with the owner.
     * `week.days[].isPast` is the fact; WHICH days that fact folds away is a
     * rendering decision (`plan.blade.php`'s own `$weekHides`, derived from
     * exactly these three flags — `isPast`, `isShown`, `isToday` — for a whole
     * week) that now belongs to whichever component reads this prop.
     */
    public function test_the_week_prop_marks_the_days_already_past(): void
    {
        $days = $this->planFrozen('2026-09-03 09:00:00', '2026-09-03')['week']['days'];

        $past = array_values(array_map(
            fn (array $pill): string => $pill['day'],
            array_filter($days, fn (array $pill): bool => $pill['isPast'])
        ));

        $this->assertSame(['2026-08-31', '2026-09-01', '2026-09-02'], $past, 'Monday to Wednesday are behind us');
        $this->assertCount(7, $days, 'nothing is dropped from the week — folding is a rendering choice');
    }

    /**
     * ⚠️ THE DAY ON SCREEN IS STILL STATED EVEN WHEN IT IS BEHIND US.
     * Stepping back to last Tuesday is a thing this page's stepper does, and
     * `isShown` says so on the pill wearing it whatever `isPast` says beside
     * it — the fact `$weekHides`'s own "never take the reader's own day away"
     * clause reads.
     */
    public function test_a_day_behind_us_is_still_the_shown_pill(): void
    {
        $days = $this->planFrozen('2026-09-03 09:00:00', '2026-09-01')['week']['days'];

        $shown = array_values(array_filter($days, fn (array $pill): bool => $pill['isShown']));

        $this->assertCount(1, $shown);
        $this->assertSame('2026-09-01', $shown[0]['day']);
        $this->assertTrue($shown[0]['isPast'], 'the day on screen is one of the past ones');
    }

    /** A week wholly behind us is still seven pills — nothing is dropped. */
    public function test_a_week_wholly_behind_us_is_still_seven_pills(): void
    {
        $this->assertCount(7, $this->planFrozen('2026-09-03 09:00:00', '2026-08-25')['week']['days']);
    }

    /** A week with nothing behind it marks no day past. */
    public function test_a_week_still_ahead_of_us_marks_no_day_past(): void
    {
        $days = $this->planFrozen('2026-09-03 09:00:00', '2026-09-10')['week']['days'];

        foreach ($days as $pill) {
            $this->assertFalse($pill['isPast'], $pill['day']);
        }
    }

    /**
     * ⚠️ `require`d, NEVER THROUGH `__()` — a missing key falls back to the
     * key string, which makes a `trans()` assertion vacuous.
     */
    public function test_the_full_week_words_exist_in_every_language(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            $this->assertArrayHasKey('plan_week_full', $lang, $locale);
            $this->assertNotSame('', trim((string) $lang['plan_week_full']), $locale);

            // ⚠️ AND IT IS NOT THE STRIP'S OWN LABEL. `plan_week_nav` names the
            // navigation for a screen reader; this names a mode. A file where
            // the two are the same string is one where somebody copied a line.
            $this->assertNotSame(
                (string) $lang['plan_week_nav'],
                (string) $lang['plan_week_full'],
                $locale
            );
        }
    }

    /**
     * ⚠️ EVERY ROW CARRIES WHAT THE FILTER SEARCHES, and it is composed on
     * the server — {@see \App\Http\Controllers\PlannerController::planFind()}
     * — so the browser's comparison is one lookup per row rather than
     * re-folding a title and a space name on every keystroke.
     */
    public function test_every_row_carries_what_the_filter_searches(): void
    {
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Publish the June Newsletter',
        ], (int) $this->reader->id);

        $props = $this->plan();
        $id = (int) $task->id;

        // ⚠️ LOWERCASED BY THE SERVER, so the comparison is one indexOf per
        // row rather than folding on every keystroke.
        $this->assertStringContainsString('publish the june newsletter', $props['planFind'][$id]);

        // ⚠️ AND THE SPACE WITH IT — asserted against the label the page
        // itself drew (`spaceLabels`), never a literal this test composed:
        // `contextLabel()` NAMES a board and DESCRIBES the reader's own, and
        // the suite renders Italian.
        $label = $props['spaceLabels'][$id] ?? null;
        $this->assertNotNull($label, 'the row draws a space');
        $this->assertStringContainsString(mb_strtolower($label), $props['planFind'][$id]);
    }

    /**
     * ⚠️ `require`d, NEVER THROUGH `__()`. Both keys are the browser's, so
     * both must be in the `js` block of every locale.
     */
    public function test_both_planning_rows_are_named_in_every_locale(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path('lang/' . $locale . '/app.php');

            foreach (['plan_menu_next_slot', 'plan_menu_at', 'plan_at_looking', 'plan_at_no_gap'] as $key) {
                $this->assertArrayHasKey($key, $lang['js'], $locale . ' ' . $key);
                $this->assertNotSame('', trim((string) $lang['js'][$key]), $locale . ' ' . $key);
            }

            $this->assertArrayHasKey('plan_at_go', $lang, $locale);
            // ⚠️ THE ELLIPSIS IS THE DIFFERENCE, and it is asserted rather than
            // trusted: the two rows are one word apart in three languages.
            $this->assertStringEndsWith('…', (string) $lang['js']['plan_menu_at'], $locale);
            $this->assertStringEndsNotWith('…', (string) $lang['js']['plan_menu_next_slot'], $locale);
        }
    }

    public function test_the_header_states_planned_and_meetings_always(): void
    {
        $capacity = $this->plan()['capacity'];

        $this->assertSame(0, $capacity['planned']);
        $this->assertSame(0, $capacity['meetings']);
    }

    public function test_the_planned_figure_counts_this_days_blocks(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 90,
        ]);
        // A block on another day must not reach this day's figure.
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Tomorrow',
            'block_date' => Carbon::now()->addDay()->format('Y-m-d'),
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $this->assertSame(90, $this->plan($this->today)['capacity']['planned']);
    }

    /**
     * ⚠️ BOOKED TIME (owner, 2026-09-29), one test per rule — the same four
     * fixtures `packages/core/view/__tests__/plan.test.ts` runs through
     * `planScreen()` for the same numbers. {@see PlannerWeek::bookedTasks()}.
     *
     * @return array<string, array{0: array<string, mixed>, 1: int|null, 2: int, 3: int}>
     *         Task fields, an own block's start minute, planned, free.
     */
    public static function bookedTimeCases(): array
    {
        return [
            'a timed task with a duration is booked' => [['due_time' => '10:00', 'duration_minutes' => 45], null, 45, 675],
            'a bare due time is a deadline, not booked' => [['due_time' => '12:00'], null, 0, 720],
            'a done timed task is not booked' => [['due_time' => '14:00', 'duration_minutes' => 60, 'done' => true], null, 0, 720],
            // Its block at 18:00–19:00 is the plan; the 16:00 due time is a deadline.
            'a task with its own block is booked by the block alone' => [['due_time' => '16:00', 'duration_minutes' => 30], 18 * 60, 60, 660],
        ];
    }

    /**
     * @param array<string, mixed> $fields
     */
    #[DataProvider('bookedTimeCases')]
    public function test_booked_time_rules(array $fields, ?int $blockAt, int $planned, int $free): void
    {
        $day = Carbon::now()->addDays(2)->format('Y-m-d');
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Timed',
            'due_date' => $day,
            'due_time' => $fields['due_time'],
            'duration_minutes' => $fields['duration_minutes'] ?? null,
        ], (int) $this->reader->id);

        if ($fields['done'] ?? false) {
            $this->tasks->complete($task, (int) $this->reader->id);
        }

        if ($blockAt !== null) {
            $this->blocks->create((int) $this->reader->id, [
                'task_id' => (int) $task->id,
                'block_date' => $day,
                'start_time' => sprintf('%02d:%02d', intdiv($blockAt, 60), $blockAt % 60),
                'duration_minutes' => 60,
            ]);
        }

        $props = $this->plan($day);
        $head = $this->headAs($this->reader, $day);

        $this->assertSame($planned, $props['capacity']['planned']);
        $this->assertSame($planned, collect($props['week']['days'])->firstWhere('day', $day)['planned']);
        $this->assertSame($free, $props['capacity']['free']);
        $this->assertSame($props['capacity'], $head['capacity']);
    }

    /**
     * ⚠️ NEXT-FREE-SLOT NEVER LANDS ON A BOOKED TIMED TASK (owner, 2026-09-29).
     */
    public function test_the_slot_endpoint_steps_over_a_booked_timed_task(): void
    {
        $tomorrow = Carbon::now()->addDay()->format('Y-m-d');
        $this->tasks->create($this->personalId, [
            'title' => 'First thing',
            'due_date' => $tomorrow,
            'due_time' => '08:00',
            'duration_minutes' => 90,
        ], (int) $this->reader->id);

        $this->assertSame(9 * 60 + 30, $this->slotAs($this->reader, $tomorrow, 60)['start']);
    }

    /**
     * ⚠️ `/plan/head` READS THE BOOKED TASKS IN ONE NARROW QUERY, not the whole
     * plate — it is re-asked after every act on the day. The count holds still
     * as the plate grows, and stays under a ceiling.
     */
    public function test_the_head_reads_a_fixed_number_of_queries(): void
    {
        $day = Carbon::now()->addDays(2)->format('Y-m-d');
        $count = function () use ($day): int {
            $this->headAs($this->reader, $day);
            DB::flushQueryLog();
            DB::enableQueryLog();
            $this->headAs($this->reader, $day);
            DB::disableQueryLog();

            return count(DB::getQueryLog());
        };

        $this->tasks->create($this->personalId, ['title' => 'One', 'due_date' => $day, 'due_time' => '09:00', 'duration_minutes' => 30], (int) $this->reader->id);
        $one = $count();

        for ($i = 0; $i < 8; $i++) {
            $this->tasks->create($this->personalId, ['title' => 'Row ' . $i, 'due_date' => $day, 'due_time' => sprintf('%02d:00', 10 + $i), 'duration_minutes' => 30], (int) $this->reader->id);
            $this->tasks->create($this->personalId, ['title' => 'Plate ' . $i], (int) $this->reader->id);
        }

        $this->assertSame($one, $count(), 'no query per task');
        // 23 when this was written (2026-09-29); the whole-plate read it replaced cost more.
        $this->assertLessThanOrEqual(23, $one);
    }

    /**
     * ⚠️ THE FREE FIGURE IS DRAWN ON EVERY DAY THAT IS NOT BEHIND US, and it
     * says a DIFFERENT thing on each side of today — `capacity['scope']` is
     * `left` on today, `window` on a day still ahead, and `past` (with `free`
     * null) on one behind us, {@see \App\Http\Controllers\PlannerController::capacity()}.
     */
    public function test_the_free_figure_is_offered_on_today_and_on_days_ahead(): void
    {
        $today = $this->plan($this->today)['capacity'];

        $this->assertNotNull($today['free']);
        $this->assertSame('left', $today['scope']);

        $ahead = $this->plan(Carbon::now()->addDays(2)->format('Y-m-d'))['capacity'];

        $this->assertNotNull($ahead['free']);
        $this->assertSame('window', $ahead['scope']);

        $behind = $this->plan(Carbon::now()->subDays(2)->format('Y-m-d'))['capacity'];

        $this->assertNull($behind['free'], 'there is no planning to do in a day that is over');
        $this->assertSame('past', $behind['scope']);
    }

    /**
     * ⚠️ HOURS SET ASIDE ON A DAY THAT IS OVER ARE NOT A PLAN. Measured before
     * this changed: a task whose only block sat on a past Saturday read "2h 5m
     * of 2h 5m planned" on the following Monday and sank to the foot of the
     * overdue pile — hiding a late task on the strength of hours nobody spent.
     * {@see \App\Services\TaskTimeBlockService::planFromDayFor()}.
     */
    public function test_a_block_on_a_day_gone_by_no_longer_counts_as_planned(): void
    {
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Late and unplanned',
            'duration_minutes' => 60,
        ], (int) $this->reader->id);
        $id = (int) $task->id;

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => $id,
            'block_date' => Carbon::now()->subDays(2)->format('Y-m-d'),
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->plan($this->today);

        // ⚠️ `?? 0` / `?? []` — a task with no STANDING plan (nothing from
        // today forward) has no entry in either map at all, not a zero one.
        // {@see \App\Services\TaskTimeBlockService::planFromDayFor()} only
        // states a fact for a row it found something for.
        $this->assertSame(
            0,
            $props['plannedMinutes'][$id] ?? 0,
            'hours set aside on a day that is over are not a plan'
        );
        $this->assertSame(0, $props['planFacts'][$id]['onDay'] ?? 0);
        $this->assertArrayNotHasKey($id, $props['planSettled'], 'a plan behind us must not settle the row');
    }

    /**
     * ⚠️ AND A PLAN THAT IS STILL AHEAD STILL COUNTS, WHEREVER IT SITS —
     * `planFacts[id]['next']` names the day, so "1h of 1h planned" over an
     * empty clock is not otherwise a riddle.
     */
    public function test_a_plan_on_a_later_day_counts_and_names_its_day(): void
    {
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Planned for Thursday',
            'duration_minutes' => 60,
        ], (int) $this->reader->id);
        $id = (int) $task->id;
        $later = Carbon::now()->addDays(3);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => $id,
            'block_date' => $later->format('Y-m-d'),
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->plan($this->today);

        $this->assertSame(
            60,
            $props['plannedMinutes'][$id] ?? 0,
            'a plan still ahead of the reader is still a plan'
        );
        $this->assertSame($later->format('Y-m-d'), $props['planFacts'][$id]['next'] ?? null);
    }

    /**
     * ⚠️ THE MARK IS A GLYPH AND A SENTENCE ON THE BLADE PAGE; on the props
     * it is `capacity['over']`, and the measure is the MERGED claim on the day
     * rather than `planned + meetings`, so an hour deliberately planned
     * inside a call does not trip it — {@see \App\Services\PlannerWeek::claimedMinutes()}.
     */
    public function test_the_head_marks_a_day_with_more_claimed_than_it_holds(): void
    {
        $this->assertFalse($this->plan($this->today)['capacity']['over']);

        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Everything, at once',
            'block_date' => $this->today,
            'start_time' => '07:00',
            // The default window is 08:00–20:00, so 13h of claim cannot fit in
            // it however it is arranged.
            'duration_minutes' => 780,
        ]);

        $this->assertTrue($this->plan($this->today)['capacity']['over']);
    }

    /**
     * ⚠️ THE HEADER AND THE CLOCK BENEATH IT ARE THE SAME DAY, which is
     * decision 3 of the time-blocks proposal: the frame the free figure is
     * measured against, the hour it names (`capacity['until']`), and the fold
     * the agenda draws (`agenda['earlyMinutes']`/`['lateMinutes']`) are all
     * one preference.
     */
    public function test_the_free_figure_is_measured_against_the_readers_own_day(): void
    {
        $default = $this->plan($this->today);

        $this->assertSame('20:00', $default['capacity']['until']);
        $this->assertSame(1200, $default['agenda']['lateMinutes']);
        // Plan §11: the free-time labels' frame — the same window, in minutes.
        $this->assertSame(['start' => 480, 'end' => 1200], $default['window']);

        DB::table('compose_preferences')->updateOrInsert(
            ['user_id' => (int) $this->reader->id],
            [
                'work_starts_minute' => 9 * 60,
                'work_ends_minute' => 13 * 60,
                'updated_at' => now(),
            ]
        );

        $chosen = $this->plan($this->today);

        $this->assertSame('13:00', $chosen['capacity']['until']);
        // …and the clock below it folds at the same hour, from the same read.
        $this->assertSame(540, $chosen['agenda']['earlyMinutes']);
        $this->assertSame(780, $chosen['agenda']['lateMinutes']);
        $this->assertSame(['start' => 540, 'end' => 780], $chosen['window']);
    }

    /**
     * ⚠️ A DAY RUNNING TO MIDNIGHT READS "00:00", NOT "24:00". 1440 is the
     * value the settings tab's own "Midnight" row stores, and there is no hour
     * called 24 on any clock this product draws.
     */
    public function test_a_day_running_to_midnight_names_the_hour_a_clock_would(): void
    {
        DB::table('compose_preferences')->updateOrInsert(
            ['user_id' => (int) $this->reader->id],
            [
                'work_starts_minute' => 9 * 60,
                'work_ends_minute' => 24 * 60,
                'updated_at' => now(),
            ]
        );

        $this->assertSame('00:00', $this->plan($this->today)['capacity']['until']);
    }

    // ---------------------------------------------------------- the way in

    /**
     * ⚠️ BUTTONS V1, NO RAIL ITEM — the design doc's entry decision. The Home
     * card is hideable, so the calendar toolbar's control is the deliberate
     * backstop.
     *
     * ⚠️ RE-POINTED AT THE INERTIA PROPS, NOT BLADE MARKUP — the first two
     * arms used to scrape `tasks-plan-open`/`/plan?day=` out of
     * `/mine`'s own rendered HTML, which the Blade page's deletion leaves
     * with nothing to scrape. THE CONTROLLER-SIDE FIX HAS ALREADY LANDED,
     * NOT LEFT PENDING: {@see \App\Services\Mine\MineScreen::calendarChrome()}
     * (`:2400-2406`) already ships this exact button as `calendarChrome.plan`
     * — `{href, label, glyph}`, present only when `$space === null` (i.e. on
     * `/mine`, never on a shared board's own calendar) and day-aware only on
     * `cal=day`/`cal=days` ({@see \App\Services\CalendarWindow::isDay()}) —
     * and that method's own comment names this test by name as the place
     * that pins the key's ABSENCE-not-null shape on the third, space arm
     * below. All three arms are now genuinely structural, Inertia-props
     * checks; none of them are a parity gap.
     */
    public function test_my_tasks_calendar_offers_the_way_in_and_a_space_calendar_does_not(): void
    {
        AdminAuthService::clearCache();

        $day = $this->actingAs($this->reader)
            ->get('/mine?' . http_build_query(['view' => 'calendar', 'cal' => 'day', 'day' => $this->today]))
            ->assertOk()
            ->inertiaProps();

        $this->assertSame(
            route('app.plan', ['day' => $this->today]),
            $day['calendarChrome']['plan']['href'] ?? null,
            'a day window must offer "Plan my day" carrying that exact day.'
        );

        // ⚠️ AND ON A MONTH TOO, carrying no day: somebody looking at a month
        // is exactly who wants to sit down and plan one, and a month names no
        // single day to carry.
        $month = $this->actingAs($this->reader)
            ->get('/mine?' . http_build_query(['view' => 'calendar', 'cal' => 'month', 'month' => '2026-08']))
            ->assertOk()
            ->inertiaProps();

        $this->assertSame(
            route('app.plan'),
            $month['calendarChrome']['plan']['href'] ?? null,
            'a month window still offers "Plan my day", carrying no single day.'
        );
        $this->assertStringNotContainsString('day=', $month['calendarChrome']['plan']['href'] ?? '');

        // ⚠️ NEVER ON A SHARED SCREEN. A space calendar draws nobody's plan, so
        // a door to one would lead somewhere the screen cannot show.
        $shared = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->reader->id)->id;
        $this->access->flush();

        AdminAuthService::clearCache();
        $props = $this->actingAs($this->reader)
            ->get('/spaces/' . $shared . '?' . http_build_query(['view' => 'calendar', 'cal' => 'day', 'day' => $this->today]))
            ->assertStatus(200)
            ->inertiaProps();

        $this->assertArrayNotHasKey(
            'plan',
            $props['calendarChrome'],
            'a shared board calendar must not offer "Plan my day" — see this test\'s own docblock and the '
            . 'finding recorded above it.'
        );
    }

    // ---------------------------------------------- phase 7: the log offer

    /**
     * Whether ticking a block here offers to log the minutes it planned —
     * `blockLogTime`, the fixed prop name.
     *
     * ⚠️ THREE CONDITIONS, AND THIS PAGE IS WHERE THE THIRD ONE BITES.
     * `/tasks/plan` sits in the group's plain `module:module_tasks` — a
     * viewer-role admin really does draw this screen, which is the page's own
     * access argument — while `/tasks/items/{task}/time` carries `,edit`, and
     * `/tasks/account/focus` carries neither. So a viewer can turn the
     * log-time box on and would otherwise be offered a write refused for
     * certain, which is the product offering what it cannot do.
     */
    public function test_the_log_offer_needs_the_box_ticked_and_the_module_grant(): void
    {
        $this->assertFalse($this->plan()['blockLogTime']);

        // ⚠️ AND THE RENAME AFTER IT. The migration above creates its person
        // column as `user_id`; this is what turns it into `user_id`, which is
        // what the product reads. A fixture that requires a migration directly
        // has to require this one too — the MIGRATIONS lists get it for free.
        DB::table('focus_preferences')->insert([
            ['user_id' => (int) $this->reader->id, 'focus_minutes' => 25, 'break_minutes' => 5, 'log_time' => 1],
            ['user_id' => (int) $this->viewer->id, 'focus_minutes' => 25, 'break_minutes' => 5, 'log_time' => 1],
        ]);

        $this->assertTrue($this->plan()['blockLogTime']);

        // ⚠️ AND THE READER IT IS STILL WITHHELD FROM IS NOT "A VIEWER". This
        // asserted the offer was absent for a view-only admin, because
        // `blockLogTime` reads `canEditApp()` — which in Sentient OS
        // separated two module grants and here separates nobody: reaching the
        // product means you may edit what you have been granted. The one person
        // it is false for is somebody in no workspace, and the endpoint
        // behind the offer would indeed refuse them.
        $orgless = User::findOrFail((int) DB::table('users')->insertGetId([
            'username' => 'orgless',
            'email' => 'orgless@example.test',
            'full_name' => 'Orgless',
        ]));

        DB::table('focus_preferences')->insert([
            'user_id' => (int) $orgless->id,
            'focus_minutes' => 25,
            'break_minutes' => 5,
            'log_time' => 1,
        ]);

        $this->assertFalse($this->planAs($orgless)['blockLogTime']);
    }

    // ------------------------------------------------ the head, on its own

    /**
     * `GET /tasks/plan/head` — phase 10, the endpoint that stops the capacity
     * line and the week pills going stale after a create. UNCHANGED by this
     * batch: it already answered JSON before the flip and answers the same
     * JSON after it.
     */
    public function test_the_head_endpoint_answers_the_days_figures(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 90,
        ]);

        $body = $this->headAs($this->reader);

        $this->assertTrue($body['success']);
        $this->assertSame($this->today, $body['day'], 'it says which day it answered for');
        $this->assertSame(90, $body['capacity']['planned']);
        $this->assertSame(0, $body['capacity']['meetings']);
        // Today, so the third figure is offered and phrased against the frame.
        $this->assertNotNull($body['capacity']['free']);
        $this->assertMatchesRegularExpression('/^\d{2}:00$/', $body['capacity']['until']);

        $this->assertCount(PlannerWeek::DAYS, $body['week']['days']);
        $this->assertSame(90, $body['week']['peak']);

        $shown = array_values(array_filter(
            $body['week']['days'],
            fn (array $pill): bool => $pill['day'] === $this->today
        ));

        $this->assertSame(90, $shown[0]['planned']);
        // ⚠️ AN HOUR AND A HALF OF A TWELVE-HOUR DAY, not a full bar for being
        // the busiest of seven. The bars measure the reader's working window
        // now — see PlannerWeek::strip(), and the test that argues why.
        $this->assertSame(13, $shown[0]['load'], 'the bar is a share of the working day');
        $this->assertFalse($shown[0]['over']);
        $this->assertTrue($shown[0]['isShown']);
    }

    /**
     * ⚠️ THE SAME NUMBERS THE PAGE'S OWN PROPS CARRY, because both come out of
     * one method — {@see \App\Http\Controllers\PlannerController::headFigures()}.
     * Two implementations would agree until the day one changed, and the
     * failure would be a header and a strip disagreeing about the same day.
     */
    public function test_the_head_endpoint_agrees_with_the_page_it_belongs_to(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 45,
        ]);

        $head = $this->headAs($this->reader);
        $props = $this->plan();

        $this->assertSame($head['capacity']['planned'], $props['capacity']['planned']);
        $this->assertSame($head['week']['days'][0]['load'], $props['week']['days'][0]['load']);
    }

    /**
     * ⚠️ THE ROUND-TRIP RULE, HERE TOO. `?day=` reaches this endpoint from the
     * same query string the page reads, so a date that is not one must land on
     * today rather than on 2 March or on a 500.
     */
    public function test_the_head_endpoint_takes_a_bad_day_the_way_the_page_does(): void
    {
        $this->assertSame($this->today, $this->headAs($this->reader, '2026-02-30')['day']);
    }

    /** A block is personal planning, so a viewer-role admin reads their own. */
    public function test_a_view_only_admin_may_read_the_head(): void
    {
        $this->assertTrue($this->headAs($this->viewer)['success']);
    }

    public function test_a_guest_may_not_read_the_head(): void
    {
        AdminAuthService::clearCache();

        $this->get('/plan/head')->assertRedirect();
    }

    /**
     * ⚠️ ONE READER'S BLOCKS AND NOBODY ELSE'S. Every read in
     * TaskTimeBlockService is `WHERE user_id = ?`, and this endpoint is a new
     * door onto the same numbers — so the scoping is pinned from here as well
     * as from the service.
     */
    public function test_the_head_endpoint_counts_only_the_callers_own_blocks(): void
    {
        $this->blocks->create((int) $this->stranger->id, [
            'title' => 'Somebody elses morning',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 120,
        ]);

        $this->assertSame(0, $this->headAs($this->reader)['capacity']['planned']);
    }

    // ------------------------------------------------ the running presence

    /**
     * Phase T1 of
     * dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md, "the
     * running presence" — `openRun`, the fixed prop name, and the same
     * `TaskTimeService::openRunFacts()` answer `/plan/head` publishes as
     * `run`.
     */
    public function test_the_page_and_the_head_are_handed_the_same_running_clock(): void
    {
        $taskId = $this->runningClock();

        $page = $this->planResponse($this->reader)->inertiaProps('openRun');
        $head = $this->headAs($this->reader)['run'];

        foreach (['page' => $page, 'head' => $head] as $where => $run) {
            $this->assertIsArray($run, $where);
            $this->assertSame($taskId, (int) $run['task_id'], $where);
            $this->assertSame('The one still going', $run['title'], $where);
            $this->assertSame(route('app.items.open', ['task' => $taskId]), $run['url'], $where);
            $this->assertArrayHasKey('started_at', $run, $where);
            $this->assertArrayHasKey('elapsed_minutes', $run, $where);
            $this->assertArrayHasKey('elapsed_said', $run, $where);
            $this->assertArrayHasKey('proposed_minutes', $run, $where);
        }
    }

    /** No clock is null on both, which is the shape neither draws anything for. */
    public function test_no_running_clock_is_null_on_the_page_and_in_the_head(): void
    {
        $this->assertNull($this->planResponse($this->reader)->inertiaProps('openRun'));
        $this->assertNull($this->headAs($this->reader)['run']);
    }

    /**
     * ⚠️ ON EVERY DAY, NOT ONLY ON TODAY. One admin has at most one run, and
     * withholding it on Thursday's page would leave somebody hunting for a
     * timer they know they started.
     */
    public function test_the_clock_is_stated_on_a_day_that_is_not_today(): void
    {
        $this->runningClock();

        $thursday = Carbon::parse($this->today)->addDays(3)->format('Y-m-d');

        $this->assertIsArray($this->planResponse($this->reader, $thursday)->inertiaProps('openRun'));
        $this->assertIsArray($this->headAs($this->reader, $thursday)['run']);
    }

    /**
     * ⚠️ ONE READER'S CLOCK AND NOBODY ELSE'S. `openRun()` is
     * `WHERE user_id = ?`, the same scoping the blocks above are pinned for.
     */
    public function test_another_admins_clock_never_reaches_this_reader(): void
    {
        $task = $this->tasks->create(
            $this->strangerSpaceId,
            ['title' => 'Their own clock'],
            (int) $this->stranger->id
        );

        app(TaskTimeService::class)->startRun($task, (int) $this->stranger->id);

        $this->assertNull($this->planResponse($this->reader)->inertiaProps('openRun'));
        $this->assertNull($this->headAs($this->reader)['run']);
    }

    /**
     * ⚠️ AND BOTH SURVIVE THE RUNS TABLE NOT EXISTING YET — the posture every
     * young-table read on this page keeps. "Nothing is running" is also the
     * true answer there.
     */
    public function test_the_planner_survives_the_runs_table_not_existing_yet(): void
    {
        $this->dropTableForTest('time_runs');

        $this->assertNull($this->planResponse($this->reader)->inertiaProps('openRun'));
        $this->assertNull($this->headAs($this->reader)['run']);
    }

    /**
     * A clock running on one of the reader's own tasks.
     *
     * @return int The task it is running on.
     */
    private function runningClock(): int
    {
        $task = $this->tasks->create(
            $this->personalId,
            ['title' => 'The one still going'],
            (int) $this->reader->id
        );

        app(TaskTimeService::class)->startRun($task, (int) $this->reader->id);

        return (int) $task->id;
    }

    // ------------------------------------------------ play, on today's plan

    /**
     * Phase T2 of
     * dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md, "play on
     * the plan" — `block_task_time` on the block's own chip in `agenda`,
     * which is what a play control is drawn from.
     */
    public function test_todays_block_chip_states_it_may_grow_a_play_control(): void
    {
        $task = $this->tasks->create(
            $this->personalId,
            ['title' => 'Write the appeal'],
            (int) $this->reader->id
        );

        $block = $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $agenda = $this->plan()['agenda'];
        $chip = $this->agendaChip($agenda, 'timed', 'block_id', (int) $block->id);

        $this->assertNotNull($chip);
        $this->assertSame((int) $task->id, $chip['block_task']);
        $this->assertTrue($chip['block_task_time']);
    }

    /**
     * ⚠️ THE CAPABILITY DATA DOES NOT VARY BY DAY. `block_task_time` answers
     * "may this reader ever start a clock on this task", not "is today the
     * day for it" — TODAY ONLY is `isToday` (a fixed prop) gating the CONTROL
     * client-side, which this props-only file can no longer see drawn or
     * withheld.
     */
    public function test_a_block_on_another_day_still_states_its_play_capability(): void
    {
        $thursday = Carbon::parse($this->today)->addDays(3)->format('Y-m-d');

        $task = $this->tasks->create(
            $this->personalId,
            ['title' => 'Thursday work'],
            (int) $this->reader->id
        );

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $thursday,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->plan($thursday);
        $chip = $this->agendaChip($props['agenda'], 'timed', 'block_task', (int) $task->id);

        $this->assertNotNull($chip, 'the chip is there');
        $this->assertFalse($props['isToday'], 'the client gates the control on this, not on the day it is asked for');
    }

    /**
     * ⚠️ A BARE BLOCK NEVER. A run needs a task to land on, and there is
     * nothing here for `/tasks/items/{task}/timer/start` to be pressed
     * against.
     */
    public function test_a_bare_block_states_no_play_capability(): void
    {
        $block = $this->blocks->create((int) $this->reader->id, [
            'title' => 'Thinking time',
            'block_date' => $this->today,
            'start_time' => '11:00',
            'duration_minutes' => 45,
        ]);

        $chip = $this->agendaChip($this->plan()['agenda'], 'timed', 'block_id', (int) $block->id);

        $this->assertNotNull($chip);
        $this->assertNull($chip['block_task']);
        $this->assertFalse($chip['block_task_time']);
    }

    /**
     * ⚠️ AND NOT ON SOMEBODY ELSE'S BLOCK EITHER, which is a rule this page
     * gets for free and is worth pinning anyway: every read of
     * `task_time_blocks` is `WHERE user_id = ?`, so a stranger's hour is not
     * on this canvas at all.
     */
    public function test_another_admins_block_does_not_reach_this_agenda(): void
    {
        $shared = (int) $this->spaces->create(['name' => 'Shared'], (int) $this->reader->id)->id;
        $this->access->flush();
        $this->spaces->addMember(
            Space::find($shared),
            (int) $this->stranger->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->reader->id
        );
        $this->access->flush();

        $task = $this->tasks->create($shared, [
            'title' => 'Their hour',
        ], (int) $this->reader->id);

        $block = $this->blocks->create((int) $this->stranger->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '14:00',
            'duration_minutes' => 60,
        ]);

        $agenda = $this->plan()['agenda'];

        $this->assertNull($this->agendaChip($agenda, 'timed', 'block_id', (int) $block->id));
    }

    /**
     * ⚠️ AND NOT FOR AN ADMIN WHO WOULD ONLY EVER MEET A 403. Starting a run
     * writes against the TASK, so `block_task_time` is the task's answer and
     * not the page's — `TaskTimeService::openRunFacts()`'s own
     * `canCommentTask()` check, restated here per chip.
     *
     * ⚠️ THE GRANT IS TAKEN AWAY AFTER THE FIXTURE IS BUILT, which is both the
     * only way to build one and the way this happens in life. `roleIn()` caps
     * an admin without `canEditApp()` at ROLE_VIEWER on every board they are
     * on, so a view-only admin cannot create the task or the run in the first
     * place — they can only ever ARRIVE at this state.
     */
    public function test_a_view_only_admin_is_offered_no_play_capability_on_a_board_they_may_only_read(): void
    {
        // Their own board: they may write here, so the chip states it.
        $mine = $this->tasks->create(
            $this->personalId,
            ['title' => 'Their own hour'],
            (int) $this->reader->id
        );

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $mine->id,
            'block_date' => $this->today,
            'start_time' => '11:00',
            'duration_minutes' => 60,
        ]);

        $theirs = $this->viewerOnlyTask();

        $agenda = $this->plan()['agenda'];

        $mineChip = $this->agendaChip($agenda, 'timed', 'block_task', (int) $mine->id);
        $theirsChip = $this->agendaChip($agenda, 'timed', 'block_task', $theirs);

        // ⚠️ BOTH HOURS ARE ON THE PAGE. The block is the reader's own row
        // either way — planning time against a board you may read is
        // allowed, and taking the hour away would be answering a different
        // question.
        $this->assertNotNull($mineChip);
        $this->assertNotNull($theirsChip);
        $this->assertTrue($mineChip['block_task_time'], 'their own board offers a play');
        $this->assertFalse(
            $theirsChip['block_task_time'],
            'the hour on a board this reader may only READ must not offer a play'
        );
    }

    /**
     * A task this reader may SEE but not write to, and its planned hour.
     *
     * ⚠️ A VIEWER MAY STILL PLAN AN HOUR AGAINST IT. Blocks are the reader's
     * own rows and the service checks task VISIBILITY on create, not
     * editability — which is exactly why the play capability has to be gated
     * on something else, and why this fixture is possible at all.
     *
     * @param string $title
     * @return int The task id.
     */
    private function viewerOnlyTask(string $title = 'Their board, my hour'): int
    {
        $this->spaces->addMember(
            Space::find($this->strangerSpaceId),
            (int) $this->reader->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->stranger->id
        );
        $this->access->flush();

        $task = $this->tasks->create(
            $this->strangerSpaceId,
            ['title' => $title],
            (int) $this->stranger->id
        );

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        return (int) $task->id;
    }

    // ------------------------------------------- the presence, as carried

    /**
     * Phase T2, "the running presence". `openRun` is the page's ONE carrier
     * of the run — every clock face on the screen is painted from it, so a
     * run stamped on each chip would be the same fact written a dozen times
     * and free to disagree with itself.
     */
    public function test_the_presence_carries_the_clock_the_page_was_handed(): void
    {
        $taskId = $this->runningClock();

        $run = $this->plan()['openRun'];

        $this->assertIsArray($run);
        $this->assertSame($taskId, (int) $run['task_id']);
        $this->assertSame('The one still going', $run['title']);
        // The skew's other half: what the SERVER thought had passed when it
        // drew this, which against `started_at` is the two clocks measured
        // off each other.
        $this->assertArrayHasKey('started_at', $run);
        $this->assertArrayHasKey('elapsed_minutes', $run);
    }

    /** No running clock is `null`, never a run-shaped array with nothing in it. */
    public function test_the_presence_is_null_when_no_clock_is_running(): void
    {
        $this->assertNull($this->plan()['openRun']);
    }

    /**
     * ⚠️ THE LINE STILL SAYS WHAT IS RUNNING, AND ONLY THE VERB THAT CANNOT
     * LAND IS WITHHELD. `can_stop`/`can_discard` are `openRun`'s own fields —
     * {@see \App\Services\TaskTimeService::openRunFacts()}.
     *
     * ⚠️ AND THE DISCARD STAYS, which is the half that was wrong before. The
     * two verbs were gated together on the module's edit grant, so fixing the
     * stop by itself would have left a reader who may not write to the task
     * with a clock they can neither settle NOR abandon.
     */
    public function test_a_view_only_admin_sees_the_clock_and_keeps_only_the_discard(): void
    {
        $taskId = $this->viewerOnlyTask('The one still going');

        // ⚠️ THE RUN ROW DIRECTLY, because startRun() refuses this reader —
        // which is the rule under test stated from the other side. They
        // arrive at this state by losing the role mid-run, not by starting
        // one.
        DB::table('time_runs')->insert([
            'user_id' => (int) $this->reader->id,
            'task_id' => $taskId,
            'started_at' => Carbon::now()->subMinutes(20),
            'created_at' => Carbon::now(),
        ]);
        $this->access->flush();

        $run = $this->plan()['openRun'];

        $this->assertIsArray($run);
        $this->assertSame($taskId, (int) $run['task_id']);
        $this->assertFalse($run['can_stop']);
        $this->assertTrue(
            $run['can_discard'],
            'a clock they cannot settle must still be one they can abandon'
        );
    }

    /**
     * ⚠️ AND THE READER WHO HOLDS THE GRANT KEEPS BOTH, which is what makes
     * the case above a gate rather than a removal.
     */
    public function test_the_presence_keeps_its_verbs_for_an_admin_who_may_press_them(): void
    {
        $this->runningClock();

        $run = $this->plan()['openRun'];

        $this->assertTrue($run['can_stop']);
        $this->assertTrue($run['can_discard']);
    }

    /**
     * ⚠️ AN EMPTY DAY — phase B2, closing what phase P opened. Which SENTENCE
     * an empty clock draws (`plan_day_empty`/`plan_day_empty_ai`, chosen on
     * `aiUsable`) is a genuine gap this batch flags rather than fixes: both
     * are ordinary, non-`js`-group lang keys, which AGENTS.md's rule says
     * must be resolved server-side and shipped as a prop — and nothing on
     * this page's props carries either string today. What IS provable here
     * is the underlying fact an empty-state message would be drawn FROM.
     */
    public function test_a_planner_day_with_nothing_on_it_has_an_empty_agenda(): void
    {
        $agenda = $this->plan()['agenda'];

        $this->assertSame([], $agenda['allDay']);
        $this->assertSame([], $agenda['timed']);
    }

    public function test_a_planner_day_with_something_on_it_has_a_non_empty_agenda(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $this->assertNotSame([], $this->plan()['agenda']['timed']);
    }

    public function test_the_planner_empty_words_exist_in_every_language(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            $this->assertArrayHasKey('plan_day_empty', $lang, $locale);
            $this->assertNotSame('', trim((string) $lang['plan_day_empty']), $locale);
            // And it is not the deadline sentence said twice.
            $this->assertNotSame($lang['nothing_due'] ?? null, $lang['plan_day_empty'], $locale);
        }
    }

    /**
     * ⚠️ `planOrder` IS MyTaskQuery's OWN POSITION, WITHIN ITS PILE — the
     * server-side twin of `plan.blade.php`'s pre-sort `$planOrder`, stamped
     * before that template's own `usort()` ran. The pile itself is proof the
     * server does not resort: `backlog['overdue']`'s array order is still the
     * query's, whatever `planOrder`/`planSettled` say about the second row.
     */
    public function test_every_backlog_row_states_the_order_the_query_gave_it(): void
    {
        $this->tasks->create($this->personalId, [
            'title' => 'First by query',
            'due_date' => Carbon::now()->subDays(3)->format('Y-m-d'),
            'duration_minutes' => 60,
        ], (int) $this->reader->id);

        $second = $this->tasks->create($this->personalId, [
            'title' => 'Second by query',
            'due_date' => Carbon::now()->subDays(2)->format('Y-m-d'),
            'duration_minutes' => 60,
        ], (int) $this->reader->id);

        // Fully planned — settled, per `planSettled` — and its stated order
        // must still be the one the query gave it.
        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $second->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->plan();

        $this->assertSame(1, $props['planOrder'][(int) $second->id], 'the query put it second in its pile');
        $this->assertTrue($props['planSettled'][(int) $second->id] ?? false);
        $this->assertSame(
            1,
            array_search((int) $second->id, array_column($props['backlog']['overdue'], 'id'), true),
            'the pile itself is still in the query order — the server does not sink a settled row'
        );
    }

    // ------------------------------------ phase B2: "Plan my day for me"

    /**
     * ⚠️ `aiUsable`, THE FIXED PROP NAME — the same
     * `AiSettings::forModule('tasks')->isUsable()` the drawer's "Break into
     * steps" buttons ride: an instance with the product's AI switched off, or
     * switched on with no key pasted, gets `false` rather than a control
     * whose every press is a 403. The fixture instance has neither the flag
     * nor a key, which is where every instance starts.
     */
    public function test_no_plan_button_where_the_ai_gate_is_off(): void
    {
        $this->assertFalse($this->plan()['aiUsable']);
    }

    /**
     * ⚠️ `isUsable()`, NOT THE ENABLE FLAG ALONE — an instance that switched
     * the surface on and never pasted a key must still answer `false`.
     */
    public function test_a_flag_with_no_key_still_answers_ai_not_usable(): void
    {
        Settings::set('ai_tasks_enabled', '1');
        Settings::clearCache();

        $this->assertFalse($this->plan()['aiUsable']);
    }

    public function test_ai_usable_is_true_where_the_gate_is_usable(): void
    {
        $this->enableAi();

        $this->assertTrue($this->plan()['aiUsable']);
    }

    /**
     * ⚠️ THE WHOLE ACCESS ARGUMENT OF THIS PLAY, and it is where the button
     * parts company with the drawer's pair: those two write sub-tasks on
     * somebody's board and are correctly hidden from a view-only admin, while
     * this proposes the reader's OWN hours. Neither `/tasks/plan/suggest` nor
     * `/tasks/blocks` carries an `,edit` gate, so hiding it would leave the
     * one person who cannot move anybody's deadlines as the one person who
     * cannot be helped to decide their own.
     */
    public function test_a_view_only_admin_is_offered_the_plan_button(): void
    {
        $this->enableAi();

        $this->assertTrue($this->planAs($this->viewer)['aiUsable']);
    }

    /**
     * ⚠️ `require`d, NEVER THROUGH `__()`. Both blocks: Blade used to draw the
     * button, the window's title, its note and the accept label; the
     * `js`-group half is what the browser's own panel re-says.
     */
    public function test_the_plan_words_exist_in_every_language(): void
    {
        $server = ['ai_plan_button', 'ai_plan_title', 'ai_plan_note', 'ai_plan_accept'];
        $browser = [
            'ai_plan_accept',
            'ai_plan_keep',
            'ai_plan_start',
            'ai_plan_length',
            'ai_plan_failed',
            'ai_plan_err_step',
            'ai_plan_err_short',
            'ai_plan_err_frame',
            // Already there, and the row's unit is drawn from it rather than
            // from a second key meaning "m".
            'duration_unit_minute',
        ];

        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            foreach ($server as $key) {
                $this->assertArrayHasKey($key, $lang, "{$locale}.{$key}");
                $this->assertNotSame('', trim((string) $lang[$key]), "{$locale}.{$key}");
            }

            foreach ($browser as $key) {
                $this->assertArrayHasKey($key, $lang['js'], "{$locale}.js.{$key}");
                $this->assertNotSame('', trim((string) $lang['js'][$key]), "{$locale}.js.{$key}");
            }

            // The floor is stated by the sentence, not left for the reader to
            // guess — and it arrives as a parameter, so the number and the
            // constant cannot drift apart in one language only.
            $this->assertStringContainsString(':min', (string) $lang['js']['ai_plan_err_short'], $locale);

            // ⚠️ THE TWO 422 SENTENCES B1 SHIPPED ARE WHAT THE WINDOW'S EMPTY
            // STATE DRAWS, so they are still owed in every language.
            $this->assertArrayHasKey('ai_plan_no_tasks', $lang, $locale);
            $this->assertArrayHasKey('ai_plan_no_gaps', $lang, $locale);
        }
    }

    /**
     * The instance switch both AI surfaces in this product ride — the flag and
     * a key, which is what `AiConfig::isUsable()` is.
     *
     * @return void
     */
    private function enableAi(): void
    {
        Settings::set('ai_tasks_enabled', '1');
        // The key is the environment's, not a setting — see AiSettings.
        config(['services.anthropic.key' => 'sk-test-key']);
        Settings::clearCache();
    }

    /**
     * ⚠️ "Plan the next slot" LOOKS FOR A SLOT NOW. It used to book at the next
     * five-minute mark and nothing more; overlapping blocks are legal here, so
     * nothing refused it and the answer to "plan this" was routinely a block
     * laid straight over the 10:00 meeting.
     *
     * UNCHANGED by this batch — `/plan/slot` was, and stays, a JSON endpoint.
     */
    public function test_the_slot_endpoint_lands_after_what_the_day_already_holds(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'The whole morning',
            'block_date' => $this->today,
            'start_time' => '08:00',
            'duration_minutes' => 240,
        ]);

        Carbon::setTestNow($this->today . ' 07:30:00');

        try {
            $answer = $this->slotAs($this->reader, $this->today, 60);
        } finally {
            Carbon::setTestNow();
        }

        $this->assertTrue($answer['success']);
        $this->assertSame($this->today, $answer['day']);
        // 12:00, the far side of the block — not 07:35, and not 08:00.
        $this->assertSame(720, $answer['start']);
        $this->assertSame(60, $answer['minutes']);
    }

    /**
     * ⚠️ AND IT SHORTENS RATHER THAN REFUSING. Half an hour of a two-hour job
     * set aside is a start; nothing set aside is a task that quietly went
     * nowhere. {@see \App\Services\PlannerWeek::firstFit()}, rule 2.
     */
    public function test_the_slot_endpoint_shortens_the_work_to_the_room_there_is(): void
    {
        // 08:00–19:00 taken, leaving one hour before the window's 20:00 end.
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Almost everything',
            'block_date' => $this->today,
            'start_time' => '08:00',
            'duration_minutes' => 660,
        ]);

        Carbon::setTestNow($this->today . ' 07:30:00');

        try {
            $answer = $this->slotAs($this->reader, $this->today, 240);
        } finally {
            Carbon::setTestNow();
        }

        $this->assertSame(19 * 60, $answer['start']);
        $this->assertSame(60, $answer['minutes']);
    }

    /**
     * ⚠️ A FULL DAY IS A 422 AND A SENTENCE, never a silent fallback to
     * "book it anyway". The words name the gesture that still works, because
     * planning over something is legal and the clock is right there.
     */
    public function test_the_slot_endpoint_refuses_a_day_with_no_room_left(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Every hour of it',
            'block_date' => $this->today,
            'start_time' => '08:00',
            'duration_minutes' => 720,
        ]);

        Carbon::setTestNow($this->today . ' 07:30:00');

        try {
            $body = (array) $this->actingAs($this->reader)
                ->getJson('/plan/slot?' . http_build_query([
                    'day' => $this->today,
                    'minutes' => 60,
                ]))
                ->assertStatus(422)
                ->json();
        } finally {
            Carbon::setTestNow();
        }

        $this->assertFalse($body['success']);
        $this->assertSame(__('app.plan_slot_none'), $body['error']);
    }

    /**
     * ⚠️ A DAY THAT HAS NOT BEGUN HAS NO PART THAT HAS ALREADY GONE, which is
     * DayCloseController::tomorrow()'s rule: carrying the clock into tomorrow
     * would cost the reader tomorrow's whole morning.
     */
    public function test_the_slot_endpoint_gives_a_future_day_its_whole_window(): void
    {
        $tomorrow = Carbon::now()->addDay()->format('Y-m-d');

        Carbon::setTestNow($this->today . ' 16:00:00');

        try {
            $answer = $this->slotAs($this->reader, $tomorrow, 60);
        } finally {
            Carbon::setTestNow();
        }

        $this->assertSame(8 * 60, $answer['start']);
    }

    /**
     * @param User $admin
     * @param string $day `Y-m-d`.
     * @param int $minutes How long the work still wants.
     * @return array<string, mixed>
     */
    private function slotAs(User $admin, string $day, int $minutes): array
    {
        AdminAuthService::clearCache();

        return (array) $this->actingAs($admin)
            ->getJson('/plan/slot?' . http_build_query(['day' => $day, 'minutes' => $minutes]))
            ->assertStatus(200)
            ->json();
    }

    /**
     * @param User $admin
     * @param string|null $day
     * @return array<string, mixed>
     */
    private function headAs(User $admin, ?string $day = null): array
    {
        AdminAuthService::clearCache();

        return (array) $this->actingAs($admin)
            ->getJson('/plan/head' . ($day === null ? '' : '?' . http_build_query(['day' => $day])))
            ->assertStatus(200)
            ->json();
    }


    // ============================================================
    // RESTORED FROM THE PRE-13a SUITE (batch 13a-fix, 2026-09-15)
    //
    // 13a converted this file from markup assertions to Inertia props and, in
    // doing so, deleted 42 test methods with no `markTestSkipped` left behind
    // — against this product's standing rule (2026-09-15): a test whose
    // subject no longer has a markup form is SKIPPED with a citation naming
    // what now covers it, never deleted. Everything below restores one of
    // those 42 methods, under its ORIGINAL name. Where the fact is still
    // computed on the server it is asserted directly against the props
    // above, with no skip. Where the fact is genuinely browser-only, the
    // server-provable half (if any) is asserted first — so the test still
    // fails if that half breaks — and the method then calls
    // `markTestSkipped()` naming the vitest or component that covers the
    // rest, exactly as {@see \Tests\Feature\SectionDescriptionOnScreenTest}
    // does at its own crossing.
    //
    // Four of the original 42 are NOT restored here because 13a's rename
    // already carries their entire original subject with nothing left over
    // to skip — restoring them would be a pure duplicate:
    //  - test_a_row_carries_the_planners_own_identity_and_not_a_tasks — the
    //    "not a task's" half was about a SECOND, DOM-only identity
    //    (`data-plan-task` vs `data-task-id`) that cannot exist once a row is
    //    a props array with one `id` field; the identity half itself is
    //    {@see test_a_row_carries_the_planners_own_identity}'s exact subject.
    //  - test_the_planners_band_draws_no_task_chips_and_then_no_band — fully
    //    translated as {@see test_the_planners_agenda_carries_the_untimed_task_and_no_task_chips_are_shipped_undraggable}.
    //  - test_a_day_with_timed_work_still_draws_no_band_on_the_planner — fully
    //    translated as {@see test_a_day_with_timed_work_places_the_task_in_the_timed_bucket_not_all_day}.
    //  - test_a_partly_planned_row_stays_where_it_is — fully translated as
    //    {@see test_a_partly_planned_row_does_not_settle}, which asserts both
    //    halves the original checked (still in its pile, not settled) and more.
    // ============================================================

    // ---------------------------------------------- the backlog row's chrome

    /**
     * ⚠️ RESTORED (b). The grip/⋯-keyboard-affordance claim is pure Blade-era
     * DOM (a handle class, `tabindex`, a literal Italian string) with no prop
     * counterpart — a row menu button and its reachability are React
     * rendering, not a server fact. What IS still a server fact is that the
     * row reaches the wire at all, with the identity a menu button would act
     * on.
     */
    public function test_the_grip_is_gone_and_the_row_menu_is_the_keyboard_way_in(): void
    {
        $task = $this->tasks->create($this->personalId, ['title' => 'Reachable'], (int) $this->reader->id);

        $backlog = $this->plan()['backlog'];
        $pile = $this->pileHolding($backlog, 'Reachable');

        $this->assertNotNull($pile);
        $this->assertSame((int) $task->id, $this->rowTitled($backlog[$pile], 'Reachable')['id']);

        $this->markTestSkipped(
            'the grip/⋯ markup this test pinned is client-only now — PlanBacklogRow.tsx renders no grip at '
            . 'all and its own ⋯ is a real <button>, never tabindex-excluded. Covered by '
            . 'resources/js/ui/app/plan/__tests__/PlanBacklog.test.tsx:189 ("calls onRowMenu with the row id '
            . 'when its ⋯ is pressed, and never opens the task"). This test now only pins that the row this '
            . 'menu would act on reaches the wire with its own id.'
        );
    }

    /**
     * ⚠️ RESTORED (b). "Opens the drawer on a plain click" is `task-drawer.js`
     * OPENERS-selector wiring — a DOM/script concern with no server
     * counterpart. The server-provable half is that the chip a click would
     * act on is really on this clock.
     */
    public function test_a_task_chip_on_the_planner_is_a_drawer_opener(): void
    {
        $this->tasks->create($this->personalId, [
            'title' => 'Due today',
            'due_date' => $this->today,
            'due_time' => '10:00',
        ], (int) $this->reader->id);

        $chip = $this->agendaChip($this->plan()['agenda'], 'timed', 'title', 'Due today');
        $this->assertNotNull($chip, 'the chip a click would open is on the clock');

        $this->markTestSkipped(
            'whether a task chip opens a drawer on click is DOM/script wiring with no server prop — still a '
            . 'real, uncovered gap: no React TaskDrawer exists anywhere on disk (only the legacy '
            . 'resources/js/app/task-drawer.js), even though batches 13b-13e themselves have since landed '
            . '(screens/App/Plan.tsx, web/app/plan/ClockHost.tsx and their siblings all exist now). This '
            . 'test now only pins that the chip such a click would act on is really drawn on this clock.'
        );
    }

    // --------------------------------------------------------- the canvas

    /**
     * ⚠️ RESTORED (b), UN-SKIPPED (fix batch D). `data-planner`/
     * `data-agenda-blocks`/`data-agenda-canvas` were markers for legacy JS to
     * bind against; the React screen carries none of them, and never will —
     * `resources/js/web/screens/App/Plan.tsx` (landed since) composes
     * `ClockHost.tsx` with props, not query-selector markers, so there is no
     * DOM half left to disclose. Which SCREEN this is, and that the day's
     * clock is on it, are both server facts — the component name and the
     * `agenda` prop — and that is now this test's whole, complete subject.
     */
    public function test_the_canvas_says_which_screen_it_is_and_that_blocks_live_on_it(): void
    {
        $response = $this->planResponse($this->reader);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Plan', false)
            ->etc());
        $this->assertIsArray($response->inertiaProps('agenda'));
    }

    /**
     * ⚠️ RESTORED (b). The "foot and its menu" claim is DOM only
     * (`data-agenda-grip`, `data-row-menu-block`); the underlying fact that a
     * bare block is really on the clock is already proven server-side.
     */
    public function test_a_block_on_the_planners_clock_keeps_its_foot_and_its_menu(): void
    {
        $block = $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 90,
        ]);

        $chip = $this->agendaChip($this->plan($this->today)['agenda'], 'timed', 'block_id', (int) $block->id);
        $this->assertNotNull($chip, 'the block a foot/menu would be drawn on is on the clock');

        $this->markTestSkipped(
            'the grip and the row-menu button this test pinned are drawn by the shared Tier A block '
            . 'component, not by this controller — both grips (gated on editability) are covered by '
            . 'resources/js/ui/app/mine/__tests__/MineAgendaBlock.test.tsx ("both grips, at every length, '
            . 'gated on editability", lines 227-260) and the block-flavoured row menu by the same file '
            . '("the wrapper\'s own row-menu button", lines 260-281). App/Plan.tsx\'s own composition of that '
            . 'component has since landed — resources/js/web/app/plan/ClockHost.tsx renders the timed list '
            . 'through the shared MineAgendaBlock/MineCalendarChip components unchanged (its own comment: '
            . '"both buttons MineAgendaBlock.tsx/MineCalendarChip.tsx already render unchanged") — but which '
            . 'blocks are actually gripped/menu-able on THIS page is still a rendering fact no PHP prop test '
            . 'can see.'
        );
    }

    /**
     * ⚠️ RESTORED (b), UN-SKIPPED (fix batch D). Script load order
     * (zoom-stepper.js → agenda-zoom.js → agenda.js) has no meaning once
     * there are no script tags — a single React tree replaces the three
     * files, permanently, not merely "not yet". The hour window it fed is a
     * server fact, asserted below; the remembered-hour-height behaviour the
     * scripts wired together now lives in
     * resources/js/web/app/mine/useMineAgendaZoom.ts, proven by its own
     * __tests__/useMineAgendaZoom.test.ts, and `screens/App/Plan.tsx` calls
     * that hook once and hands it to both `PlanHeadHost` and `ClockHost` —
     * landed, not this test's job to re-verify. Nothing is left disclosed.
     */
    public function test_the_planner_draws_the_hour_stepper_and_wires_it_before_the_clock(): void
    {
        $props = $this->plan();

        $this->assertArrayHasKey('earlyMinutes', $props['agenda']);
        $this->assertArrayHasKey('lateMinutes', $props['agenda']);
    }

    /**
     * ⚠️ RESTORED (b). Script order for task-drawer.js relative to
     * web/schedule/picker.ts/web/menu/row.ts/planner.js is moot with no script tags;
     * there is no server fact behind "the panel is on this page" beyond the
     * task ids a drawer would open, which the day's chips already carry.
     */
    public function test_the_planner_carries_the_task_drawer(): void
    {
        $task = $this->tasks->create($this->personalId, [
            'title' => 'Draft the appeal',
            'due_date' => $this->today,
            'due_time' => '10:00',
        ], (int) $this->reader->id);

        $chip = $this->agendaChip($this->plan()['agenda'], 'timed', 'title', 'Draft the appeal');
        $this->assertSame((int) $task->id, $chip['id'] ?? null);

        $this->markTestSkipped(
            'no React TaskDrawer exists on disk yet — still a real, open gap, not merely a stale citation: '
            . 'batches 13b-13e have otherwise landed in full (resources/js/web/ and resources/js/ui/app/plan/ '
            . 'both hold every sibling component named elsewhere in this file), but grepping either tree for '
            . '"TaskDrawer" turns up nothing beyond the legacy resources/js/app/task-drawer.js. No test '
            . 'currently covers a drawer opening off this clock. This test now only pins that the chip a '
            . 'drawer would open carries the real task id.'
        );
    }

    /**
     * ⚠️ RESTORED (b), MOOT PREMISE, UN-SKIPPED (fix batch D). `view-refresh.js`'s
     * "swap root.innerHTML" strategy is a Blade-era full-page-refresh idiom;
     * Inertia replaces it everywhere in this product, not only on this page.
     * There is no server fact left to assert and no risk left to name — the
     * file this test pinned the absence of belongs to a rendering strategy
     * `/plan` no longer uses at all, so nothing remains to disclose behind a
     * skip; the component-identity assertion below is this test's whole,
     * complete subject now.
     */
    public function test_the_planner_does_not_load_the_view_refresher(): void
    {
        $this->planResponse($this->reader)->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Plan', false)
            ->etc());
    }

    /**
     * ⚠️ RESTORED (b). Drawer placement (`data-drawer-place="centre"`) is a
     * `task-place.js` preference read from the browser's own storage, with no
     * prop on this page at all.
     */
    public function test_the_planners_panel_is_seeded_centred(): void
    {
        $task = $this->tasks->create($this->personalId, ['title' => 'Draft the appeal'], (int) $this->reader->id);
        $this->assertSame(
            route('app.focus', ['task' => (int) $task->id]),
            $this->plan()['planFocusHrefs'][(int) $task->id],
            'the drawer such a panel would open still has a real task and a real URL behind it'
        );

        $this->markTestSkipped(
            'the drawer\'s seeded placement is a browser-storage preference (task-place.js\'s own read), '
            . 'never a prop on this page — still a real, open gap: no React TaskDrawer exists on disk yet to '
            . 'carry it, even though the surrounding batches (13b-13e) have otherwise landed in full.'
        );
    }

    // --------------------------------------------- phase P: the all-day band

    /**
     * ⚠️ RESTORED (b), UN-SKIPPED AND CORRECTED (fix batch D). "Kept" is
     * server-provable and already asserted by
     * {@see test_all_day_meetings_reach_the_agenda_with_their_source_type};
     * this method adds the one fact that sibling does not — the exact COUNT
     * reaching the agenda.
     *
     * ⚠️ THE EARLIER CITATION WAS WRONG, NOT MERELY STALE. It claimed the
     * cap-at-two-then-toggle rule has "no controller equivalent any more",
     * quoting `PlannerController::show()`'s docblock at `:750-757`. That is
     * no longer true — {@see \App\Http\Controllers\PlannerController::allDayBand()}
     * computes the filter, the sort AND the cap server-side now, and hands
     * the result out as the `band` prop (`shown`/`rest`/`moreLabel`/
     * `lessLabel`, `BAND_CAP = 2`). The cap is exactly the kind of fact this
     * suite exists to pin: asserted directly below, against the real prop,
     * with no skip left to carry it.
     */
    public function test_all_day_meetings_are_kept_and_capped_at_two(): void
    {
        $this->subscribeAllDay((int) $this->reader->id, [
            'Bank holiday',
            'Team offsite',
            'Conference day',
            'Somebody on leave',
        ]);

        $props = $this->plan();

        $this->assertCount(4, $props['agenda']['allDay'], 'nothing is dropped before any cap is applied');
        $this->assertCount(2, $props['band']['shown'], 'the band keeps only the first two, capped server-side');
        $this->assertCount(2, $props['band']['rest'], 'the other two are held back, not dropped');
        $this->assertNotSame('', trim((string) $props['band']['moreLabel']), 'a toggle would have something to say');
    }

    /**
     * ⚠️ RESTORED (b), UN-SKIPPED (fix batch D), same reasoning as the
     * sibling above: `band.rest` being empty at exactly the cap is the
     * server's own proof that no toggle would have anything to reveal.
     */
    public function test_a_band_within_the_cap_draws_no_toggle(): void
    {
        $this->subscribeAllDay((int) $this->reader->id, ['Bank holiday', 'Team offsite']);

        $props = $this->plan();

        $this->assertCount(2, $props['band']['shown']);
        $this->assertSame([], $props['band']['rest'], 'nothing held back means nothing a toggle could reveal');
    }

    /**
     * ⚠️ RESTORED (b). `data-add-day` (withheld) / `data-agenda-add` (offered)
     * are markup for the composer's two buttons; `PlannerController::show()`
     * itself says there is "NO `planner` flag on the wire" gating this any
     * more — it is a rendering decision entirely.
     */
    public function test_the_all_day_plus_is_not_offered_on_the_planner(): void
    {
        $this->assertIsArray($this->plan()['agenda']['allDay'], 'the band data such a + would compose against is real');

        $this->markTestSkipped(
            'there is no server flag behind this any more — PlannerController::show()\'s own "NO `planner` '
            . 'flag on the wire" comment (still there, now at :387-391). CONFIRMED, not merely cited: '
            . 'resources/js/ui/app/plan/PlanClockAllDayBand.tsx — the component App/Plan.tsx now actually '
            . 'composes for this band — has no addLabel/onAdd props at all in its own '
            . 'PlanClockAllDayBandProps interface, and its top docblock states outright "NO `+` AND NO '
            . 'EMPTY-DAY SENTENCE... `agenda.blade.php:268` gates the `+` on `!$planner` outright". The "+" '
            . 'is architecturally impossible to offer here, not merely untested — a real, permanent, '
            . 'DOM-only fact with nothing left for a controller prop to carry.'
        );
    }

    // ----------------------------------------------- phase P: the settled rows

    /**
     * ⚠️ RESTORED (b). The SERVER half — that settling never reorders the
     * backlog array — is already proven by
     * {@see test_a_fully_planned_row_settles_without_the_server_reordering_the_pile}.
     * What that sibling explicitly does NOT prove (and cannot: it asserts the
     * opposite) is that a settled row visually sinks in the rendered list —
     * a client sort this test originally pinned as DOM string order.
     */
    public function test_a_fully_planned_row_sinks_to_the_foot_of_its_pile(): void
    {
        $spoken = $this->tasks->create($this->personalId, [
            'title' => 'Hours already found',
            'due_date' => $this->today,
            'duration_minutes' => 60,
        ], (int) $this->reader->id);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $spoken->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $this->assertTrue($this->plan()['planSettled'][(int) $spoken->id] ?? false);

        $this->markTestSkipped(
            'the visual "sinks to the foot" sort is client-side and currently UNIMPLEMENTED, not merely '
            . 'untested — PlanBacklogRow.tsx\'s own docblock says so: "is-lifted/is-settled are not drawn — '
            . 'both depend on planner-only facts... this row\'s props do not carry" (component docblock, '
            . 'resources/js/ui/app/plan/PlanBacklogRow.tsx). Flagged as a disclosed-but-real gap for '
            . 'whichever batch wires PlanBacklog\'s settle sort. This test now only pins the settled fact '
            . 'the sort would read.'
        );
    }

    // ------------------------------------------- the strip and the head

    /**
     * ⚠️ RESTORED (b). The server fact (`week.days[].isPast`) is already
     * pinned by the rename {@see test_the_week_prop_marks_the_days_already_past};
     * "folded away by DEFAULT" is a rendering decision this controller's own
     * docblock hands to whichever component reads the prop.
     */
    public function test_the_days_already_past_are_folded_away_by_default(): void
    {
        $days = $this->planFrozen('2026-09-03 09:00:00', '2026-09-03')['week']['days'];

        $this->assertCount(7, $days, 'every pill is still on the wire — folding is a rendering choice');
        $this->assertSame(3, count(array_filter($days, fn (array $p): bool => $p['isPast'])));

        $this->markTestSkipped(
            'WHICH days a fold hides by default is genuinely a client rendering decision, unlike the '
            . 'all-day cap (which turned out to have moved server-side, see the corrected '
            . 'test_all_day_meetings_are_kept_and_capped_at_two) — CONFIRMED against the real component: '
            . 'resources/js/ui/app/plan/PlanWeekStrip.tsx\'s own docblock computes each pill\'s `hidden` as '
            . '`weekHides && pill.isPast && !weekOpen` inside resources/js/web/app/plan/PlanHeadHost.tsx '
            . '(the WEEK_KEY localStorage read/write), never on the wire. This test now only pins the isPast '
            . 'facts a fold would read.'
        );
    }

    /**
     * ⚠️ RESTORED (b). The lang key this test also checked
     * (`plan_week_full`, distinct from `plan_week_nav`) is already pinned,
     * unmodified, by {@see test_the_full_week_words_exist_in_every_language}.
     * The aria wiring (`aria-pressed`, `aria-controls`) has no prop.
     */
    public function test_the_full_week_toggle_names_the_strip_it_opens(): void
    {
        $this->assertNotSame('', trim((string) __('app.plan_week_full', [], 'it')));

        $this->markTestSkipped(
            'the toggle\'s aria-pressed/aria-controls wiring is DOM with no prop counterpart — the toggle '
            . 'button itself now lives in resources/js/ui/app/plan/PlanTools.tsx (PlanWeekStrip.tsx\'s own '
            . 'docblock: "the toggle BUTTON itself lives in PlanTools"), landed and under its own '
            . '__tests__/PlanTools.test.tsx, so this remains a real DOM-only fact rather than an aspirational '
            . 'one. The lang key itself stays pinned, unmodified, by '
            . 'test_the_full_week_words_exist_in_every_language.'
        );
    }

    /**
     * ⚠️ RESTORED (b). Sticky-band CSS and the `--tasks-plan-head-h` variable
     * it reads are legacy `resources/js/app/planner.js`/`resources/css/app.css`
     * — files the live page no longer loads (it renders `App/Plan` through
     * Inertia). Checking their content pins dead code, not the live screen.
     */
    public function test_the_head_and_the_week_strip_are_one_pinnable_band(): void
    {
        $props = $this->plan();

        $this->assertIsArray($props['week']);
        $this->assertIsArray($props['capacity']);

        $this->markTestSkipped(
            'resources/js/app/planner.js and resources/css/app.css are dead code on this route now — the '
            . 'live page renders App/Plan through Inertia and loads neither file, so asserting their '
            . 'content would pin an orphan rather than the live screen. The sticky-band layout has since '
            . 'moved to resources/js/web/app/plan/PlanHeadHost.tsx (composes PlanHead + PlanWeekStrip as one '
            . 'chrome unit), but whether it actually sticks is a CSS/layout fact no PHP prop test can '
            . 'measure. This test now only pins that the two props a sticky head would measure are really '
            . 'there.'
        );
    }

    /**
     * ⚠️ RESTORED (b). "The rows scroll, not the column" was a measured CSS
     * layout defect (grid-item min-content collapse) with no server fact at
     * all — the backlog array itself is the only thing to pin.
     */
    public function test_the_rows_scroll_inside_the_column_and_not_with_it(): void
    {
        $this->tasks->create($this->personalId, ['title' => 'Reachable'], (int) $this->reader->id);

        $this->assertNotNull($this->pileHolding($this->plan()['backlog'], 'Reachable'));

        $this->markTestSkipped(
            'this was a measured CSS layout defect (a grid item that is a scroll container collapsing to '
            . '0px min-content height, backlog drawn at 351px tall with the clock painted through it at '
            . '390px) with no server fact behind it at all. resources/js/web/screens/App/Plan.tsx now exists '
            . 'and lays the two columns out, so the "no React layout to verify against" excuse is gone — this '
            . 'is a real, currently-unverified regression-risk gap worth a fresh Playwright measurement '
            . 'against the live page, not a documentation note about code that does not exist yet.'
        );
    }

    /**
     * ⚠️ RESTORED (a). The gap 13a's own docblock flagged rather than fixed —
     * closed here by `dayEmptyText`. Both lang keys this test checked
     * (`plan_day_empty`, `plan_day_empty_ai`) already exist in every locale;
     * what was missing is a prop resolving them, which this batch adds.
     */
    public function test_the_empty_day_names_a_gesture_every_reader_can_make(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            $this->assertArrayHasKey('plan_day_empty', $lang, $locale);
            $this->assertArrayHasKey('plan_day_empty_ai', $lang, $locale);
            $this->assertStringContainsString('⋯', (string) $lang['plan_day_empty'], $locale);
        }

        // The prop resolves the base sentence alone where the AI gate is off…
        $this->assertStringContainsString(__('app.plan_day_empty', [], 'it'), $this->plan()['dayEmptyText']);
        $this->assertStringNotContainsString(
            __('app.plan_day_empty_ai', [], 'it'),
            (string) $this->plan()['dayEmptyText']
        );

        // …and BOTH sentences together once "Plan my day for me" is usable.
        $this->enableAi();
        $this->assertStringContainsString(__('app.plan_day_empty_ai'), (string) $this->plan()['dayEmptyText']);
    }

    /**
     * ⚠️ RESTORED (b). The `<form method="get">` day picker is DOM; the
     * address it submits to and the day it carries are already server facts.
     */
    public function test_the_day_heading_opens_a_way_to_any_day(): void
    {
        $props = $this->plan();

        $this->assertNotSame('', trim((string) $props['dayLabel']));
        $this->assertSame($this->today, $props['shownDay']);
        $this->assertNotSame('', route('app.plan'), 'the address a picker would submit to resolves');

        $this->markTestSkipped(
            'the <form method="get"> day picker itself is gone — resources/js/ui/app/plan/PlanStepper.tsx '
            . '(landed) replaces it with real prev/next/today links plus a jump-to-date popover, its own '
            . 'top docblock stating "PREV/NEXT/TODAY ARE REAL, ⌘-CLICKABLE LINKS, NEVER BUTTONS". Which '
            . 'exact control draws, and whether the popover opens, is DOM with no prop counterpart, proven '
            . 'instead by PlanStepper.tsx\'s own __tests__/PlanStepper.test.tsx. This test now only pins the '
            . 'day label and the shown day such a picker would read and submit.'
        );
    }

    /**
     * ⚠️ RESTORED (b). "Plan at a time…" is a row-menu modal
     * (`plan-at.js`/`web/schedule/picker.ts`) with no prop of its own; the window
     * it acts against (this reader's working window, unconditional on every
     * day) is a server fact.
     */
    public function test_the_plan_at_a_time_window_is_on_every_day(): void
    {
        foreach ([$this->today, Carbon::now()->addDays(3)->format('Y-m-d')] as $day) {
            $capacity = $this->plan($day)['capacity'];

            $this->assertMatchesRegularExpression('/^\d{2}:00$/', $capacity['from'], $day);
            $this->assertMatchesRegularExpression('/^\d{2}:00$/', $capacity['until'], $day);
        }

        $this->markTestSkipped(
            '"Plan at a time…"\'s own modal is DOM/script with no prop — the legacy plan-at.js is retired, '
            . 'replaced by resources/js/ui/app/plan/PlanAtModal.tsx and its Tier B host, '
            . 'resources/js/web/app/plan/PlanAtHost.tsx, both landed with their own __tests__ coverage. '
            . 'Which window such a modal actually draws is still DOM the modal\'s own vitest owns, not this '
            . 'file. This test now only pins that the window such a modal would offer against is stated on '
            . 'every day, not only today.'
        );
    }

    /**
     * ⚠️ RESTORED (b). The overflow ⋯ for the week-sized acts and the view
     * toggle is DOM; the underlying facts it would gate (the week bookend,
     * the capacity line) are already server-side.
     */
    public function test_the_week_sized_acts_and_the_view_toggle_live_in_the_overflow(): void
    {
        $props = $this->planFrozen('2026-09-03 09:00:00', '2026-09-03');

        $this->assertIsArray($props['bookend']);
        $this->assertIsArray($props['capacity']);

        $this->markTestSkipped(
            'the overflow ⋯ that groups the week-sized acts and the view toggle is DOM with no prop of its '
            . 'own — the toolbar is resources/js/ui/app/plan/PlanTools.tsx now (landed, "the ⋯ overflow (the '
            . 'week\'s two bookends, the way back to last week, and the \'Full week\' view toggle...)" per '
            . 'its own top docblock), proven by its own __tests__/PlanTools.test.tsx. This test now only '
            . 'pins the two prop groups such a toolbar would read.'
        );
    }

    /**
     * ⚠️ RESTORED (b). The server half — which days are past, and which pill
     * is the shown one — is already pinned by the renames
     * {@see test_the_week_prop_marks_the_days_already_past} and
     * {@see test_a_day_behind_us_is_still_the_shown_pill}. "Draws its whole
     * week and no toggle" is the fold-rendering half, which has no
     * controller equivalent.
     */
    public function test_a_day_behind_us_draws_its_whole_week_and_no_toggle(): void
    {
        $days = $this->planFrozen('2026-09-03 09:00:00', '2026-09-01')['week']['days'];

        $past = array_values(array_filter($days, fn (array $p): bool => $p['isPast']));
        $shown = array_values(array_filter($days, fn (array $p): bool => $p['isShown']));

        $this->assertSame(['2026-08-31', '2026-09-01', '2026-09-02'], array_column($past, 'day'));
        $this->assertCount(1, $shown);
        $this->assertTrue($shown[0]['isPast'], 'the day on screen is one of the past ones, and is still stated');

        $this->markTestSkipped(
            'which days a fold hides, and whether a toggle is drawn at all, is rendering policy with no '
            . 'controller equivalent — CONFIRMED still true against the real component: '
            . 'resources/js/ui/app/plan/PlanWeekStrip.tsx takes each pill\'s `hidden` already resolved from '
            . 'resources/js/web/app/plan/PlanHeadHost.tsx\'s own WEEK_KEY/localStorage state, never from the '
            . 'wire. Same cut as the sibling week-fold tests.'
        );
    }

    /**
     * ⚠️ RESTORED (b). Same reasoning as the sibling above; the server half
     * (every day of the shown week is past) is the one new fact this method
     * adds over {@see test_a_week_wholly_behind_us_is_still_seven_pills}.
     */
    public function test_a_week_wholly_behind_us_is_drawn_whole(): void
    {
        $days = $this->planFrozen('2026-09-03 09:00:00', '2026-08-25')['week']['days'];

        $this->assertCount(7, $days);
        foreach ($days as $pill) {
            $this->assertTrue($pill['isPast'], $pill['day']);
        }

        $this->markTestSkipped(
            'whether a wholly-past week is drawn folded or whole, and whether a toggle appears at all, is '
            . 'rendering policy with no controller equivalent — same confirmed gap as the sibling '
            . 'test_a_day_behind_us_draws_its_whole_week_and_no_toggle: PlanWeekStrip.tsx reads `hidden` '
            . 'already resolved from PlanHeadHost.tsx\'s client-only fold state.'
        );
    }

    /**
     * ⚠️ RESTORED (b). The server half (no day of a week still ahead is past)
     * is already pinned by the rename
     * {@see test_a_week_still_ahead_of_us_marks_no_day_past}; "folds nothing"
     * / "no toggle" is the same rendering-policy gap as its siblings.
     */
    public function test_a_week_still_ahead_of_us_folds_nothing(): void
    {
        $days = $this->planFrozen('2026-09-03 09:00:00', '2026-09-10')['week']['days'];

        foreach ($days as $pill) {
            $this->assertFalse($pill['isPast'], $pill['day']);
        }

        $this->markTestSkipped(
            'whether a week with nothing behind it draws a toggle at all is rendering policy with no '
            . 'controller equivalent — same confirmed gap as the sibling week-fold tests: PlanWeekStrip.tsx '
            . 'reads `hidden` already resolved from PlanHeadHost.tsx\'s client-only fold state.'
        );
    }

    /**
     * ⚠️ RESTORED (b). `[hidden]`/CSS-grid file assertions pin dead
     * `resources/js/app/planner.js`/`resources/css/app.css` content, not the
     * live React screen.
     */
    public function test_the_folded_strip_has_a_browser_half_and_a_stylesheet_half(): void
    {
        $this->assertIsArray($this->plan()['week']);

        $this->markTestSkipped(
            'resources/js/app/planner.js and resources/css/app.css are dead code on this route (the live '
            . 'page loads neither — see the sibling test_the_head_and_the_week_strip_are_one_pinnable_band\'s '
            . 'own finding). The fold mechanism is real now, in resources/js/ui/app/plan/PlanWeekStrip.tsx, '
            . 'but which pills it actually draws hidden is still a DOM-only fact no PHP prop test can read.'
        );
    }

    /**
     * ⚠️ RESTORED (b), UN-SKIPPED (fix batch D). `data-plan-figure`/
     * `data-plan-until`/`data-plan-pill` were query-selector hooks for
     * `/plan/head`'s JSON to patch into the DOM by hand; the SAME numbers are
     * already server facts, pinned elsewhere (capacity/week tests) and again
     * below. Nothing here is lost, only the hand-patching mechanism, which a
     * React re-render replaces outright — permanently, not merely "not yet":
     * `resources/js/web/app/plan/PlanHeadHost.tsx` re-renders off state, and
     * no successor component anywhere in resources/js/ reads
     * `data-plan-figure`/`data-plan-until`/`data-plan-pill` at all (that
     * selector-based idiom has no React equivalent to grow one day — a
     * re-render just happens). There is nothing left to disclose behind a
     * skip.
     */
    public function test_the_head_the_browser_repaints_is_findable(): void
    {
        $props = $this->plan();

        $this->assertArrayHasKey('meetings', $props['capacity']);
        $this->assertArrayHasKey('free', $props['capacity']);
        $this->assertArrayHasKey('until', $props['capacity']);
        $this->assertCount(PlannerWeek::DAYS, $props['week']['days']);
    }

    // -------------------------------------------------- play, on today's plan

    /**
     * ⚠️ RESTORED (b). `data-run-chip`/`data-run-task`/`data-run-block`/
     * `data-run-start`/`data-run-stop`/`data-run-discard` are the legacy
     * web/runChip.ts markup; the SAME capability is `block_task_time` now,
     * already asserted by the rename
     * {@see test_todays_block_chip_states_it_may_grow_a_play_control}.
     *
     * ⚠️ CORRECTING THE COORDINATOR'S OWN CITATION for this test and its four
     * siblings below: the earlier note named `block_task_do` (the FINISH
     * capability, {@see \App\Services\TimeBlockChip}:211, covered by the
     * UNCHANGED test_a_block_on_the_planners_clock_offers_to_finish_its_task
     * and its siblings) as the field these five tests ride. It is not —
     * these five are all about the PLAY/TIMER control, `block_task_time`
     * (:219), which the renames already assert correctly. Checked against
     * the code per this file's own housekeeping note.
     */
    public function test_todays_block_chip_grows_a_play_control(): void
    {
        $task = $this->tasks->create($this->personalId, ['title' => 'Write the appeal'], (int) $this->reader->id);

        $block = $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $chip = $this->agendaChip($this->plan()['agenda'], 'timed', 'block_id', (int) $block->id);

        $this->assertNotNull($chip);
        $this->assertTrue($chip['block_task_time']);

        $this->markTestSkipped(
            'the data-run-* markup this test pinned is drawn by RunChip.tsx now — its dataSet contract is '
            . 'pinned in resources/js/ui/app/run/__tests__/RunChip.test.tsx:160-181 ("carries data-run-task, '
            . 'data-run-block..." / "never wears data-task-id or data-block-id"), and its three-state '
            . 'markup (▶ / clock+⏹+✕) in the same file\'s "idle"/"running" describe blocks. The capability '
            . 'itself (block_task_time) is pinned server-side above and, unchanged, by the rename '
            . 'test_todays_block_chip_states_it_may_grow_a_play_control.'
        );
    }

    /** ⚠️ RESTORED (b). Same reasoning as the sibling immediately above. */
    public function test_a_block_on_another_day_grows_no_play_control(): void
    {
        $thursday = Carbon::parse($this->today)->addDays(3)->format('Y-m-d');

        $task = $this->tasks->create($this->personalId, ['title' => 'Thursday work'], (int) $this->reader->id);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $thursday,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $props = $this->plan($thursday);
        $chip = $this->agendaChip($props['agenda'], 'timed', 'block_task', (int) $task->id);

        $this->assertNotNull($chip);
        $this->assertFalse($props['isToday'], 'the client gates the control on isToday, not on block_task_time');

        $this->markTestSkipped(
            'same RunChip.tsx coverage as the sibling test_todays_block_chip_grows_a_play_control — the '
            . 'component is gated by the caller\'s own isToday check, pinned server-side here and, '
            . 'unchanged, by test_a_block_on_another_day_still_states_its_play_capability.'
        );
    }

    /** ⚠️ RESTORED (b). Same reasoning as the two siblings above. */
    public function test_a_bare_block_grows_no_play_control(): void
    {
        $block = $this->blocks->create((int) $this->reader->id, [
            'title' => 'Thinking time',
            'block_date' => $this->today,
            'start_time' => '11:00',
            'duration_minutes' => 45,
        ]);

        $chip = $this->agendaChip($this->plan()['agenda'], 'timed', 'block_id', (int) $block->id);

        $this->assertNotNull($chip);
        $this->assertNull($chip['block_task']);
        $this->assertFalse($chip['block_task_time']);

        $this->markTestSkipped(
            'same RunChip.tsx coverage as test_todays_block_chip_grows_a_play_control — a null block_task '
            . 'is what RunChip\'s own runChipGate treats as false (RunChip.test.tsx:200, "is false when '
            . 'blockTask is null"). Pinned server-side above and, unchanged, by '
            . 'test_a_bare_block_states_no_play_capability.'
        );
    }

    /** ⚠️ RESTORED (b). Same reasoning as the three siblings above. */
    public function test_another_admins_block_brings_no_play_control(): void
    {
        $shared = (int) $this->spaces->create(['name' => 'Shared'], (int) $this->reader->id)->id;
        $this->access->flush();
        $this->spaces->addMember(
            Space::find($shared),
            (int) $this->stranger->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->reader->id
        );
        $this->access->flush();

        $task = $this->tasks->create($shared, ['title' => 'Their hour'], (int) $this->reader->id);

        $block = $this->blocks->create((int) $this->stranger->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '14:00',
            'duration_minutes' => 60,
        ]);

        $this->assertNull($this->agendaChip($this->plan()['agenda'], 'timed', 'block_id', (int) $block->id));

        $this->markTestSkipped(
            'no chip reaches the agenda at all — RunChip.tsx has nothing to be asked about. Pinned '
            . 'server-side above and, unchanged, by test_another_admins_block_does_not_reach_this_agenda.'
        );
    }

    /**
     * ⚠️ RESTORED (b). The permission scenario is NOT lost — the coordinator's
     * concern that this deletion "removed permission coverage" does not hold
     * up: {@see test_a_view_only_admin_is_offered_no_play_capability_on_a_board_they_may_only_read}
     * is the SAME fixture (own board vs. viewer-only board) asserting the
     * SAME two-way split on `block_task_time`, unchanged. Checked against the
     * code per this file's own housekeeping note.
     */
    public function test_a_view_only_admin_is_offered_no_play_control(): void
    {
        $mine = $this->tasks->create($this->personalId, ['title' => 'Their own hour'], (int) $this->reader->id);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $mine->id,
            'block_date' => $this->today,
            'start_time' => '11:00',
            'duration_minutes' => 60,
        ]);

        $theirs = $this->viewerOnlyTask();

        $agenda = $this->plan()['agenda'];
        $mineChip = $this->agendaChip($agenda, 'timed', 'block_task', (int) $mine->id);
        $theirsChip = $this->agendaChip($agenda, 'timed', 'block_task', $theirs);

        $this->assertTrue($mineChip['block_task_time']);
        $this->assertFalse($theirsChip['block_task_time']);

        $this->markTestSkipped(
            'permission coverage is NOT lost — the same fixture and the same two-way split are asserted, '
            . 'unchanged, by test_a_view_only_admin_is_offered_no_play_capability_on_a_board_they_may_only_read. '
            . 'The remaining DOM half (a run-chip cluster drawn on exactly one of the two chips) is RunChip.tsx\'s '
            . 'own contract, pinned in RunChip.test.tsx.'
        );
    }

    /**
     * ⚠️ RESTORED (b). The script tag this test pinned is gone with every
     * other script tag; the component it named is RunChip.tsx now.
     */
    public function test_the_planner_loads_the_run_chip_script(): void
    {
        $task = $this->tasks->create($this->personalId, ['title' => 'Write the appeal'], (int) $this->reader->id);
        $block = $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $chip = $this->agendaChip($this->plan()['agenda'], 'timed', 'block_id', (int) $block->id);
        $this->assertTrue($chip['block_task_time'], 'the fact a run chip would be drawn from is on the wire');

        $this->markTestSkipped(
            'js/app/run-chip.js no longer exists on disk at all — the control is '
            . 'resources/js/ui/app/run/RunChip.tsx, pinned by its own __tests__/RunChip.test.tsx. '
            . 'resources/js/web/app/plan/ClockHost.tsx now composes it into /plan\'s clock (its own '
            . '`buildTimedBlocks()` builds a `RunChipProps` per running-eligible block, gated on '
            . '`page.isToday && wire.block_task_time === true`, matching the server fact asserted above) — '
            . 'landed, but whether the control actually paints on screen remains DOM no PHP prop test can '
            . 'see.'
        );
    }

    /**
     * ⚠️ RESTORED (b). "Drawn hidden" pins a persistent-but-hidden DOM node,
     * a Blade idiom; a React component more plausibly mounts nothing at all
     * when there is no run rather than mounting a hidden one. Whether it does
     * either is a rendering decision this props-only file cannot see.
     */
    public function test_the_presence_is_drawn_hidden_when_no_clock_is_running(): void
    {
        $this->assertNull($this->plan()['openRun']);

        $this->markTestSkipped(
            'the guess was wrong, and it is settled now, not merely landed: '
            . 'resources/js/ui/app/run/RunPresence.tsx\'s own top docblock states outright "RENDERED ALWAYS; '
            . 'DRAWS NOTHING AT run === null" and "the React reading is a component that returns null for '
            . 'its own content while staying mounted" — never the Blade hidden-node idiom this test '
            . 'originally pinned. Proven by its own __tests__/RunPresence.test.tsx ("returns null for its '
            . 'own content rather than an empty wrapper"). resources/js/web/app/plan/PlanHeadHost.tsx composes '
            . 'it as `RunHost`. Pinned server-side above and, unchanged, by '
            . 'test_the_presence_is_null_when_no_clock_is_running.'
        );
    }

    // ------------------------------------------------ phase B2: the AI button

    /**
     * ⚠️ RESTORED (b). `aiUsable: false` is already asserted, unchanged, by
     * the rename {@see test_no_plan_button_where_the_ai_gate_is_off}; the
     * DOM half (no button, no window, but the zoom stays in its slot) has no
     * prop.
     */
    public function test_no_plan_button_and_no_window_where_the_ai_gate_is_off(): void
    {
        $this->assertFalse($this->plan()['aiUsable']);

        $this->markTestSkipped(
            'whether the AI button and its window are DRAWN at all off aiUsable is a rendering decision — '
            . 'covered by resources/js/web/app/plan/__tests__/PlanWithAiHost.test.tsx:110 ("renders nothing '
            . 'when closed") for the window half; the offer button itself now lives in '
            . 'resources/js/ui/app/plan/PlanTools.tsx (`{props.aiUsable && <Button onPress={props.onOpenAi}...`), '
            . 'landed and under its own __tests__/PlanTools.test.tsx. aiUsable itself is pinned above and, '
            . 'unchanged, by test_no_plan_button_where_the_ai_gate_is_off.'
        );
    }

    /** ⚠️ RESTORED (b). Same reasoning as the sibling immediately above. */
    public function test_a_flag_with_no_key_still_draws_no_plan_button(): void
    {
        Settings::set('ai_tasks_enabled', '1');
        Settings::clearCache();

        $this->assertFalse($this->plan()['aiUsable']);

        $this->markTestSkipped(
            'same gap as the sibling test_no_plan_button_and_no_window_where_the_ai_gate_is_off — aiUsable '
            . 'itself is pinned above and, unchanged, by test_a_flag_with_no_key_still_answers_ai_not_usable.'
        );
    }

    /**
     * ⚠️ RESTORED (b). `aiUsable: true` is already asserted, unchanged, by
     * the rename {@see test_ai_usable_is_true_where_the_gate_is_usable}; the
     * window's own markup (its title/note/accept text, its position in the
     * head's tools cluster) is now React's.
     */
    public function test_the_plan_button_and_its_window_are_drawn_where_the_gate_is_usable(): void
    {
        $this->enableAi();

        $this->assertTrue($this->plan()['aiUsable']);

        $this->markTestSkipped(
            'the window\'s own rendering (title/note/accept text, its position beside the zoom control) is '
            . 'covered by resources/js/ui/app/plan/__tests__/PlanWithAiModal.test.tsx ("renders compose '
            . 'phase with header, board selector, textarea, and dropzone", line 79) and '
            . 'resources/js/web/app/plan/__tests__/PlanWithAiHost.test.tsx (open/close wiring). The OFFER '
            . 'BUTTON itself, in the head\'s tools cluster, now lives in '
            . 'resources/js/ui/app/plan/PlanTools.tsx, under its own __tests__/PlanTools.test.tsx. aiUsable '
            . 'is pinned above and, unchanged, by test_ai_usable_is_true_where_the_gate_is_usable.'
        );
    }

    /**
     * ⚠️ RESTORED (b). Script order (plan-ai.js after planner.js) and the
     * legacy files' own network calls are moot with no script tags; the real
     * network call this panel now makes is `usePlanWithAiOpen.ts`'s, already
     * under vitest.
     */
    public function test_the_panel_ships_below_the_planner_it_books_through(): void
    {
        $this->enableAi();

        $this->assertTrue($this->plan()['aiUsable']);

        $this->markTestSkipped(
            'script LOAD ORDER is moot with no script tags — the panel is '
            . 'resources/js/web/app/plan/PlanWithAiHost.tsx now, and its open/extract/accept flow (including '
            . 'which requests it makes) is pinned by its own '
            . '__tests__/PlanWithAiHost.test.tsx ("executes extract flow and switches to review mode", '
            . '"accepts tasks sequentially, dispatches task-created events, and closes modal"). aiUsable, '
            . 'the gate this panel is offered under, is pinned above.'
        );
    }

    // -------------------------------------------------- the empty day (B2)

    /**
     * ⚠️ RESTORED (a). The gap 13a's own docblock named and left open — this
     * batch closes it with `dayEmptyText`, resolved server-side per
     * AGENTS.md's rule for a sentence the screen cannot change before the
     * server speaks again.
     */
    public function test_a_planner_day_with_nothing_on_it_says_so(): void
    {
        $props = $this->plan();

        $this->assertSame([], $props['agenda']['allDay']);
        $this->assertSame([], $props['agenda']['timed']);
        $this->assertSame(
            __('app.plan_day_empty', [], 'it'),
            $props['dayEmptyText'],
            'with the AI gate off, the sentence is the base one alone'
        );

        $this->enableAi();

        $this->assertStringContainsString(__('app.plan_day_empty_ai'), (string) $this->plan()['dayEmptyText']);
    }

    /** ⚠️ RESTORED (a). The other half of the same gap. */
    public function test_a_planner_day_with_something_on_it_says_nothing(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ]);

        $this->assertNull($this->plan()['dayEmptyText'], 'a day with anything on it has no empty-day sentence to draw');
    }

    // -------------------------------------------------------------- helpers

    /**
     * The planner's own props, as the reader — `/plan` through Inertia.
     *
     * @param string|null $day `Y-m-d`, or nothing for today.
     * @return array<string, mixed>
     */
    private function plan(?string $day = null): array
    {
        return $this->planAs($this->reader, $day);
    }

    /**
     * The planner's own props, as a stated admin.
     *
     * @param User $admin
     * @param string|null $day
     * @return array<string, mixed>
     */
    private function planAs(User $admin, ?string $day = null): array
    {
        return $this->planResponse($admin, $day)->inertiaProps();
    }

    /**
     * The planner as a RESPONSE rather than as props — the one shape a caller
     * needs to reach `component()`/`inertiaProps($key)` or the status code
     * itself.
     *
     * ⚠️ `AdminAuthService::clearCache()` BEFORE EVERY `actingAs()` SWITCH —
     * it memoises the signed-in admin in a static that `actingAs()` does not
     * know to clear. TimeBlockEndpointsTest's class docblock states the same
     * trap.
     *
     * @param User $admin
     * @param string|null $day `Y-m-d`, or nothing for today.
     * @return TestResponse
     */
    private function planResponse(User $admin, ?string $day = null): TestResponse
    {
        AdminAuthService::clearCache();

        return $this->actingAs($admin)
            ->get('/plan' . ($day === null ? '' : '?' . http_build_query(['day' => $day])))
            ->assertStatus(200);
    }

    /**
     * The planner's props as they would be on a stated clock.
     *
     * ⚠️ RESET IN A `finally`, so a failed assertion cannot leave the frozen
     * hour behind for every test after it in this class.
     *
     * @param string $now Anything Carbon parses.
     * @param string $day `Y-m-d`, the day to draw.
     * @return array<string, mixed>
     */
    private function planFrozen(string $now, string $day): array
    {
        Carbon::setTestNow($now);

        try {
            return $this->plan($day);
        } finally {
            Carbon::setTestNow();
        }
    }

    /**
     * ⚠️ `AdminAuthService::clearCache()` BEFORE EVERY `actingAs()` SWITCH,
     * for the reason `planResponse()` states.
     *
     * @param User $admin
     * @param string $url
     * @return string
     */
    private function renderAs(User $admin, string $url): string
    {
        AdminAuthService::clearCache();

        return (string) $this->actingAs($admin)->get($url)->assertStatus(200)->getContent();
    }

    /**
     * Which pile a row is drawn in, by title, or null when it is in none.
     *
     * @param array<string, array<int, array<string, mixed>>> $backlog
     * @param string $title
     * @return string|null
     */
    private function pileHolding(array $backlog, string $title): ?string
    {
        foreach ($backlog as $group => $rows) {
            if ($this->rowTitled($rows, $title) !== null) {
                return $group;
            }
        }

        return null;
    }

    /**
     * The first row in a pile carrying this title, or null.
     *
     * @param array<int, array<string, mixed>> $rows
     * @param string $title
     * @return array<string, mixed>|null
     */
    private function rowTitled(array $rows, string $title): ?array
    {
        foreach ($rows as $row) {
            if (($row['title'] ?? null) === $title) {
                return $row;
            }
        }

        return null;
    }

    /**
     * The first chip in `agenda[$bucket]` whose `$key` equals `$value`, or
     * null — `agenda['allDay']`/`agenda['timed']`'s own shape
     * ({@see \App\Services\DayAgenda::from()}).
     *
     * @param array<string, mixed> $agenda
     * @param 'allDay'|'timed' $bucket
     * @param string $key
     * @param mixed $value
     * @return array<string, mixed>|null
     */
    private function agendaChip(array $agenda, string $bucket, string $key, $value): ?array
    {
        foreach ($agenda[$bucket] as $chip) {
            if (($chip[$key] ?? null) === $value) {
                return $chip;
            }
        }

        return null;
    }

    /**
     * Just the all-day band, or '' where the page drew none — kept for
     * `test_my_tasks_keeps_the_whole_band_with_no_cap()`, the one test in
     * this file still reading Blade markup (`/mine`, a different controller).
     *
     * @param string $html
     * @return string
     */
    private function bandOf(string $html): string
    {
        $from = strpos($html, 'tasks-agenda-allday');
        $until = $from === false ? false : strpos($html, 'data-agenda-fold', $from);

        return $from === false || $until === false ? '' : substr($html, $from, $until - $from);
    }

    /**
     * A subscribed calendar carrying one all-day event per title, today.
     *
     * ⚠️ ROWS, NOT A SERVICE CALL. The sync that normally fills these two tables
     * fetches an `.ics` over the network and this test is about what the
     * agenda does with what it finds — SubscriptionReader reads exactly these
     * columns (see `scopeInWindowFor`, which is why `is_shown` matters), and
     * `start_time` NULL is the whole of "all day" as far as DayAgenda is
     * concerned.
     *
     * ⚠️ THE EVENTS GO THROUGH THE MODEL AND THE SUBSCRIPTION DOES NOT, and the
     * split is load-bearing rather than untidy. `start_date` carries a `date`
     * cast, and on sqlite that writes `2026-08-28 00:00:00` where a raw insert
     * writes `2026-08-28` — while `scopeOverlappingDays` compares against
     * `… 00:00:00` precisely because of it (see ScopesExternalEventWindow). A
     * hand-written date is therefore a fixture the window query silently never
     * matches. The subscription itself cannot go through the model: `url` is a
     * NOT NULL column deliberately left out of `$fillable`, because ownership
     * of an address is the service's business and not a mass assignment's.
     *
     * @param int $adminId
     * @param array<int, string> $titles
     * @return void
     */
    private function subscribeAllDay(int $adminId, array $titles): void
    {
        $subscriptionId = (int) DB::table('calendar_subscriptions')->insertGetId([
            'user_id' => $adminId,
            'name' => 'Holidays',
            // Never read by anything on this path — the reader takes the name
            // and the colour, and the address is a credential nothing prints.
            'url' => 'encrypted-placeholder',
            'color' => '#8a6d3b',
            'is_shown' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        foreach ($titles as $index => $title) {
            SubscriptionEvent::create([
                'subscription_id' => $subscriptionId,
                'user_id' => $adminId,
                'uid' => 'fixture-' . $index,
                'title' => $title,
                'start_date' => $this->today,
                'end_date' => $this->today,
                'start_time' => null,
                'end_time' => null,
                'all_day' => true,
                'duration_minutes' => null,
            ]);
        }
    }
}
