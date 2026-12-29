<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Admin\AdminAuthService;
use App\Services\DayAgenda;
use App\Services\DurationLabel;
use App\Services\TaskComposeDefaults;
use App\Services\TaskAccessService;
use App\Services\TaskDayCloseService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockService;
use App\Services\TaskTimeService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use App\Support\Settings;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * "Close the day" — phase S2 of
 * dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md.
 *
 * {@see \SentientOS\Tests\Unit\Tasks\TaskDayCloseServiceTest} covers the
 * ledger's own invariants — idempotency, the streak walk, the young-table
 * guards — and this file is what only a real request can prove:
 *
 *  - a guest is sent to sign in and an admin without the module is refused, on
 *    all three routes;
 *  - a VIEW-ONLY admin closes their own day and books their own tomorrow,
 *    which is the whole reason neither POST carries `,edit` — and the SAME
 *    admin is not offered "Done", because that verb is the product's own
 *    edit-gated complete endpoint;
 *  - the reckoning splits one day the way the proposal names it: finished with
 *    time set aside, finished off plan, planned and still open, due and never
 *    reached;
 *  - "Tomorrow" writes a block and NEVER a deadline, refuses a task this reader
 *    cannot see with a 404 rather than a 403, answers a full day with the
 *    reader's own sentence and leaves the task untouched, and counts a retry
 *    as one booking;
 *  - the drawer is drawn on today and on no other day.
 *
 * ⚠️ THE CLOCK IS THE REAL ONE, deliberately, and every day this file names is
 * derived from it the way the controller derives its own. A frozen `now` would
 * have to agree with `plannerPlate()`'s seven-day horizon, `PlannerWeek`'s
 * Monday and the working window all at once; taking today from `Carbon::now()`
 * once in setUp is what PlannerPageTest and PlannerAutoPlanTest both do.
 *
 * ⚠️ THE PAGE ITSELF IS REACT NOW (work surfaces page 13, batch 13a) — `plan()`/
 * `planAs()` below read Inertia PROPS, never the raw HTML body, per
 * `PlannerPageTest`'s own class docblock and dev-docs/2026-09-06-pijuapp-work-
 * surfaces.md §4.13.1: a positive `assertStringContainsString` against the old
 * markup would have passed on a coincidence inside the escaped `data-page` JSON
 * blob, and a negative would have gone green for free the moment no Blade
 * rendered. Only the eleven `/plan/*` JSON endpoints below (close, tomorrow,
 * facts…) are untouched by that crossing — they were never Blade to begin with.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/PlannerCloseTest.php
 */
final class PlannerCloseTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * The planner's own fixture, plus the ledger this phase draws.
     *
     * ⚠️ COPIED FROM PlannerPageTest AND NOT SHARED, which is the state
     * BuildsTaskSchema's own docblock describes: every suite under tests/Tasks
     * carries its own list today, and they move into the trait as they are
     * touched rather than in one sweep.
     */
    private const PLANNER_MIGRATIONS = [
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_143810_create_task_view_preferences_table',
        '2026_08_24_185006_create_task_view_states_table',
        '2026_08_24_201500_create_task_saved_views_table',
        '2026_08_26_120000_add_scope_to_task_saved_views_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // Both calendar sources are read on every assembly, connected or not.
        '2026_08_26_225447_create_task_google_calendar_tables',
        '2026_08_27_113928_create_task_calendar_subscription_tables',
        '2026_08_27_235500_create_task_time_blocks_table',
        '2026_08_27_235900_add_client_token_to_task_time_blocks',
        // Phase S1's ledger — the one table this file is about.
        '2026_08_28_174100_create_task_day_closes_table',
        // ⚠️ THE RUNNING CLOCK — phase T1 of
        // dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md. Added
        // to THIS copy rather than to BuildsTaskSchema, which is what that
        // trait's own policy says: the shared list is what a task READ needs,
        // and the product's copies move into it as they are touched rather than
        // in one sweep. It is needed here for the reason the day-closes ledger
        // above is: `openRun()` answers null on a missing table, so the
        // still-running-clock line would pass vacuously against a fact that can
        // never be true.
        //
        // ⚠️ `task_time_entries` IS ALREADY IN THE SHARED LIST, so the day's
        // actuals need nothing extra — and neither `started_at` nor `block_id`
        // is here, because nothing in this file files an entry through a clock
        // or against a plan.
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
    /** Holds module_tasks_view ALONE — both endpoints' whole access argument. */
    private User $viewer;
    /** Holds nothing at all. */
    private User $outsider;
    /** Somebody else, with a private board of their own. */
    private User $stranger;

    private int $personalId = 0;
    private int $strangerSpaceId = 0;
    private string $today = '';
    private string $tomorrow = '';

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
        $this->viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->outsider = $this->admin('outsider', []);
        $this->stranger = $this->admin('stranger', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->today = Carbon::now()->format('Y-m-d');
        $this->tomorrow = Carbon::now()->addDay()->format('Y-m-d');
        $this->personalId = (int) $this->spaces->personalFor((int) $this->reader->id)->id;

        // A board the stranger runs and the reader is not on — the fixture the
        // 404 test needs. Its task must be invisible to the reader.
        $this->strangerSpaceId = (int) $this->spaces->create(
            ['name' => 'Somebody elses board'],
            (int) $this->stranger->id
        )->id;
        $this->access->flush();

        Settings::clearCache();
    }

    // ------------------------------------------------------------- the door

    public function test_a_guest_is_sent_to_the_sign_in_page(): void
    {
        $this->get('/plan/close/facts')->assertStatus(302);
        $this->post('/plan/close')->assertStatus(302);
        $this->post('/plan/close/tomorrow')->assertStatus(302);
    }

    /**
     * ⚠️ THIS ASSERTED A REFUSAL THAT THE PRODUCT DELIBERATELY NO LONGER MAKES.
     * It was `test_an_admin_without_the_module_is_refused`, and the module
     * grant it named is gone: reaching this product at all means you may edit
     * what you have been granted, so there is no "admin without the module" to
     * refuse. `$outsider` is now what the fixture actually built — somebody in
     * no workspace at all — and closing a day is `day_closes`, which
     * Rls::UNPROTECTED files as Category C: the person's own, and ORGLESS.
     *
     * So the boundary worth pinning is not the door, it is the row: they get
     * their own empty day and write their own, and neither read nor write can
     * reach anybody else's.
     */
    public function test_somebody_in_no_workspace_gets_their_own_day_and_nobody_elses(): void
    {
        $orgless = $this->memberless('orgless');

        $this->as($this->reader)->postJson('/plan/close', ['day' => $this->today, 'note' => 'mine'])
            ->assertStatus(200);

        $facts = $this->as($orgless)->getJson('/plan/close/facts')->assertStatus(200)->json();

        $this->assertStringNotContainsString('mine', json_encode($facts), 'another reader\'s day leaked');

        $this->as($orgless)->postJson('/plan/close', ['day' => $this->today, 'note' => 'theirs'])
            ->assertStatus(200);

        // Two rows, one each, and the reader's is untouched.
        $this->assertSame(
            'mine',
            (string) DB::table('day_closes')
                ->where('user_id', (int) $this->reader->id)
                ->where('day', $this->today)
                ->value('note')
        );
    }

    /**
     * ⚠️ THE WHOLE ACCESS ARGUMENT OF THIS FEATURE, and why neither POST
     * carries `,edit`. Closing a day writes one row of the reader's own, and
     * "Tomorrow" writes a `task_time_blocks` row — both are personal planning,
     * every read and write of both tables is `WHERE user_id = ?`, and gating
     * either would leave the one person who cannot move anybody's deadlines as
     * the one person who cannot record the end of their own day. If either
     * route ever gains an edit gate, this fails.
     */
    public function test_a_view_only_admin_closes_their_own_day(): void
    {
        $this->as($this->viewer)
            ->postJson('/plan/close', ['day' => $this->today])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame(
            1,
            (int) DB::table('day_closes')->where('user_id', (int) $this->viewer->id)->count()
        );
    }

    /**
     * ⚠️ AND THE SAME ADMIN IS NOT OFFERED "Done". Everything in this ritual is
     * personal except that one verb, which is the product's own
     * `/tasks/items/{task}/complete` and carries the edit gate — so the facts
     * say so and the drawer draws two buttons instead of three. A control that
     * always 403s teaches people the product is broken.
     */
    /**
     * ⚠️ IT USED TO BE WITHHELD FROM A VIEW-ONLY ADMIN, and there is no such
     * person now: `can_complete` is `canEditApp()`, and this product's
     * directory answers the same list for viewing and for editing, because
     * reaching it at all means you may edit what you have been granted. What
     * the flag still separates is the person who belongs to the workspace
     * from the person who belongs to none — which is the only module-level
     * distinction left, and the one the drawer's Done button reads.
     */
    public function test_the_done_verb_is_offered_to_a_member_and_withheld_from_an_outsider(): void
    {
        $this->assertTrue($this->factsAs($this->viewer)['can_complete']);
        $this->assertTrue($this->factsAs($this->reader)['can_complete']);
        $this->assertFalse($this->factsAs($this->memberless('nobody'))['can_complete']);
    }

    /**
     * ⚠️ POST-ONLY, BOTH OF THEM, AND NO `,edit` ON EITHER. The product's canon,
     * asserted against the router rather than against a memory of it: a GET
     * that wrote would be a one-click CSRF, and an edit gate here would
     * contradict the two allowlists that carry these rows with their reason.
     */
    public function test_both_writes_are_post_only_and_authenticated(): void
    {
        // ⚠️ THE EDIT GATE IT USED TO LOOK FOR IS GONE, and so is the view gate
        // beside it: `module:module_tasks` was Sentient OS's, and this product
        // is the module. What is left to assert is what still decides the
        // answer — the verb, because the CSRF check exempts a GET and a GET
        // that writes is a one-click CSRF, and `auth`, because these write a
        // row keyed by the session's reader.
        foreach (['plan/close', 'plan/close/tomorrow'] as $uri) {
            $route = collect(\Illuminate\Support\Facades\Route::getRoutes()->getRoutes())
                ->first(static fn ($candidate): bool => (string) $candidate->uri() === $uri);

            $this->assertNotNull($route, "POST /{$uri} is not registered.");
            $this->assertSame(['POST'], array_values(array_diff($route->methods(), ['HEAD'])), $uri);
            $this->assertContains('auth', $route->gatherMiddleware(), $uri);
        }
    }


    // ---------------------------------------------------------- the facts

    /**
     * The proposal's own four lists, drawn from one arranged day.
     *
     * ⚠️ THE SPLIT IS "DID IT HAVE HOURS SET ASIDE", never "was it planned
     * well". Finishing something off plan is still finishing it.
     */
    public function test_the_reckoning_sorts_one_day_into_the_proposals_four_lists(): void
    {
        $withTime = $this->task('Finished with time set aside');
        $offPlan = $this->task('Finished off plan');
        $open = $this->task('Planned and still open', 180);
        $missed = $this->task('Due today, never reached', 30, $this->today);

        $this->block($withTime, '09:00', 60);
        $this->block($open, '11:00', 60);

        $this->complete($withTime);
        $this->complete($offPlan);

        $facts = $this->factsAs($this->reader);

        $this->assertSame($this->today, $facts['day']);
        $this->assertSame([$withTime], $this->idsOf($facts['done']['on_plan']));
        $this->assertSame([$offPlan], $this->idsOf($facts['done']['off_plan']));
        $this->assertSame([$open], $this->idsOf($facts['unfinished']));
        $this->assertSame([$missed], $this->idsOf($facts['unreached']));

        // ⚠️ WHAT IS LEFT IS MEASURED ACROSS EVERY DAY, not against today's
        // block: three hours thought to be needed, one set aside, two to go.
        $this->assertSame(60, $facts['unfinished'][0]['minutes']);
        $this->assertSame(120, $facts['unfinished'][0]['remaining']);

        // The server builds every URL and every sentence.
        $this->assertSame(route('app.items.open', ['task' => $open]), $facts['unfinished'][0]['url']);
        // ⚠️ THE LENGTHS COME THROUGH DurationLabel, never typed out here. The
        // suite runs in Italian, where 90 minutes is "1h 30min" and not
        // "1h30" — a hard-coded expectation would be pinning the English
        // spelling of a class that has three.
        $this->assertSame(
            __('app.day_close_row_left', [
                'planned' => DurationLabel::short(60),
                'left' => DurationLabel::short(120),
            ]),
            $facts['unfinished'][0]['said']
        );
    }

    /**
     * ⚠️ A TASK NOBODY ESTIMATED HAS NO REMAINDER, and `null` rather than zero:
     * there is nothing to subtract from, and a zero would read as "nothing
     * left" — a claim about work nobody has measured.
     */
    public function test_a_task_with_no_estimate_reports_todays_hours_and_no_remainder(): void
    {
        $open = $this->task('No estimate at all');
        $this->block($open, '14:00', 45);

        $row = $this->factsAs($this->reader)['unfinished'][0];

        $this->assertSame(45, $row['minutes']);
        $this->assertNull($row['remaining']);
        $this->assertSame(
            __('app.day_close_row_today', ['planned' => DurationLabel::short(45)]),
            $row['said']
        );
    }

    /**
     * ⚠️ THE HEAD'S OWN TWO FIGURES, IN THE HEAD'S OWN WORDS. They are built
     * with the `plan_capacity_*` keys the band above the clock uses, so the
     * drawer over that band cannot phrase one fact two ways.
     */
    public function test_the_totals_are_the_planner_heads_own_sentences(): void
    {
        $open = $this->task('Something planned', 120);
        $this->block($open, '09:00', 90);

        $facts = $this->factsAs($this->reader);

        $this->assertSame(90, $facts['totals']['planned']);
        $this->assertSame(0, $facts['totals']['meetings']);
        $this->assertSame(
            __('app.plan_capacity_planned', ['amount' => DurationLabel::short(90)]),
            $facts['totals']['planned_said']
        );
        // ⚠️ "0h" AND NOT AN EMPTY SENTENCE. DurationLabel::short() answers ''
        // for nothing, and a head figure that is not a number reads as broken.
        $this->assertSame(
            __('app.plan_capacity_meetings', ['amount' => '0' . __('app.duration_unit_hour')]),
            $facts['totals']['meetings_said']
        );
    }

    // -------------------------------------------------- what the day cost

    /**
     * ⚠️ WHAT AN HOUR OF PLAN ACTUALLY COST, BESIDE WHAT IT WAS FOR — phase T1
     * of dev-docs/proposals/2026-08-28-tasks-timer-in-the-day-design.md. Two
     * sentences and two numbers on one row: the hours set aside are a decision,
     * the hours logged are a record, and neither is allowed to overwrite the
     * other.
     */
    public function test_an_unfinished_row_says_what_was_planned_and_what_was_logged(): void
    {
        $open = $this->task('Planned and still open', 180);
        $this->block($open, '11:00', 90);
        $this->logged($open, 55);

        $row = $this->factsAs($this->reader)['unfinished'][0];

        $this->assertSame(90, $row['minutes'], 'the planned figure is untouched');
        $this->assertSame(55, $row['logged']);
        $this->assertSame(
            __('app.day_close_row_logged', ['logged' => DurationLabel::short(55)]),
            $row['logged_said']
        );
        // ⚠️ AND THE PLANNED SENTENCE IS THE ONE IT ALWAYS WAS. The actual is
        // additive; a drawer from before this phase reads the same `said`.
        $this->assertSame(
            __('app.day_close_row_left', [
                'planned' => DurationLabel::short(90),
                'left' => DurationLabel::short(90),
            ]),
            $row['said']
        );
    }

    /**
     * ⚠️ BOTH HALVES OF "FINISHED TODAY" CARRY IT, including the off-plan one —
     * and that row is where the actual is the ONLY thing there is to say,
     * because the planned sentence is deliberately empty there.
     */
    public function test_both_done_lists_carry_what_they_cost(): void
    {
        $withTime = $this->task('Finished with time set aside');
        $offPlan = $this->task('Finished off plan');

        $this->block($withTime, '09:00', 60);
        $this->logged($withTime, 75);
        $this->logged($offPlan, 20);

        $this->complete($withTime);
        $this->complete($offPlan);

        $facts = $this->factsAs($this->reader);

        $this->assertSame(75, $facts['done']['on_plan'][0]['logged']);
        $this->assertSame(20, $facts['done']['off_plan'][0]['logged']);
        $this->assertSame('', $facts['done']['off_plan'][0]['said'], 'the planned sentence stays empty');
        $this->assertSame(
            __('app.day_close_row_logged', ['logged' => DurationLabel::short(20)]),
            $facts['done']['off_plan'][0]['logged_said']
        );
    }

    /**
     * ⚠️ NOTHING LOGGED SAYS NOTHING. "0m logged" beside a morning somebody
     * spent would be the drawer scolding them over a stopwatch they never
     * pressed — the same reason a task finished off plan gets no planned
     * sentence. The NUMBER is still 0 rather than null: the day's entries were
     * read and this task was not among them, which is a measured fact.
     */
    public function test_a_row_nobody_timed_states_a_nought_and_no_sentence(): void
    {
        $open = $this->task('Planned, never timed', 120);
        $this->block($open, '11:00', 60);

        $row = $this->factsAs($this->reader)['unfinished'][0];

        $this->assertSame(0, $row['logged']);
        $this->assertSame('', $row['logged_said']);
    }

    /**
     * ⚠️ "NEVER REACHED" WAS A CLAIM THE FACTS THEMSELVES COULD CONTRADICT —
     * T1's parked question, answered in T3. A task due today with no hours set
     * aside for it can still be the one somebody spent their afternoon on, and
     * the row said nothing about that while the day's total counted the minutes:
     * a figure under the list that the list could not account for.
     *
     * ⚠️ AND THE ARITHMETIC DID NOT MOVE. The row gained the two keys every
     * other row already carried, and the HEADING stopped over-claiming — the
     * query behind this list has only ever asked whether hours were SET ASIDE,
     * never whether the work was touched.
     */
    public function test_an_unreached_row_says_what_it_cost(): void
    {
        $missed = $this->task('Due today, no hour set aside', 30, $this->today);
        $this->logged($missed, 40);

        $row = $this->factsAs($this->reader)['unreached'][0];

        $this->assertSame($missed, (int) $row['task_id'], 'the row left the list it belongs in');
        $this->assertSame((int) DB::table('tasks')->where('id', $missed)->value('tenant_id'), (int) $row['tenant_id']);
        $this->assertSame(40, $row['logged']);
        $this->assertSame(
            __('app.day_close_row_logged', ['logged' => DurationLabel::short(40)]),
            $row['logged_said']
        );
        // ⚠️ AND THE ESTIMATE SENTENCE IS THE ONE IT ALWAYS WAS. The actual is
        // additive here exactly as it is on the other two lists.
        $this->assertSame(
            __('app.day_close_row_estimate', ['estimate' => DurationLabel::short(30)]),
            $row['said']
        );
    }

    /**
     * ⚠️ NOTHING LOGGED STILL SAYS NOTHING, and the rule belongs to the ROW
     * rather than to the list it is drawn in. Almost every row in this list is
     * one nobody timed; "0m logged" on each of them would turn the evening's
     * quietest section into a column of noughts.
     */
    public function test_an_unreached_row_nobody_timed_states_a_nought_and_no_sentence(): void
    {
        $missed = $this->task('Due today, never opened', 30, $this->today);

        $row = $this->factsAs($this->reader)['unreached'][0];

        $this->assertSame($missed, (int) $row['task_id']);
        $this->assertSame(0, $row['logged']);
        $this->assertSame('', $row['logged_said']);
    }

    /**
     * ⚠️ THE DAY'S OWN TOTAL, AND IT IS THE LEDGER'S RATHER THAN THE LIST'S.
     * Time logged on something the drawer draws no row for is still an hour of
     * the day, so the figure counts it — a "logged" total that quietly summed
     * only the rows on screen would be the one number in the ritual that could
     * not be checked against the ledger.
     */
    public function test_the_totals_carry_the_days_logged_sum_including_work_with_no_row(): void
    {
        $open = $this->task('Planned and still open', 120);
        $this->block($open, '11:00', 60);
        $this->logged($open, 45);

        // No block, not due today, not finished — it appears in no list at all.
        $this->logged($this->task('Timed and nowhere on the drawer'), 30);

        $totals = $this->factsAs($this->reader)['totals'];

        $this->assertSame(75, $totals['logged']);
        $this->assertSame(
            __('app.day_close_total_logged', ['amount' => DurationLabel::short(75)]),
            $totals['logged_said']
        );
    }

    /**
     * ⚠️ "0h" AND NOT AN EMPTY SENTENCE, the rule the two head figures beside it
     * already follow: a total that is not a number reads as broken, and a
     * reckoning that omitted the line would read as though the question had not
     * been asked.
     */
    public function test_a_day_nobody_timed_still_states_its_logged_total(): void
    {
        $open = $this->task('Planned, never timed', 120);
        $this->block($open, '11:00', 60);

        $totals = $this->factsAs($this->reader)['totals'];

        $this->assertSame(0, $totals['logged']);
        $this->assertSame(
            __('app.day_close_total_logged', ['amount' => '0' . __('app.duration_unit_hour')]),
            $totals['logged_said']
        );
    }

    /** Somebody else's afternoon is not this reader's — `WHERE user_id = ?`. */
    public function test_another_admins_logged_time_is_not_counted(): void
    {
        $open = $this->task('Planned and still open', 120);
        $this->block($open, '11:00', 60);
        $this->logged($open, 45);

        // The stranger times their own work, on their own board, on the same
        // day. The reckoning is a claim about ONE person's hours.
        $theirs = (int) $this->tasks->create(
            $this->strangerSpaceId,
            ['title' => 'Their own work'],
            (int) $this->stranger->id
        )->id;

        app(TaskTimeService::class)->log(
            Task::findOrFail($theirs),
            (int) $this->stranger->id,
            90,
            $this->today,
            null,
            (int) $this->stranger->id
        );

        $facts = $this->factsAs($this->reader);

        $this->assertSame(45, $facts['unfinished'][0]['logged']);
        $this->assertSame(45, $facts['totals']['logged'], 'somebody elses afternoon reached this reckoning');
    }

    /** A day that is not the one being reckoned is not the one being counted. */
    public function test_yesterdays_minutes_are_not_todays(): void
    {
        $open = $this->task('Planned and still open', 120);
        $this->block($open, '11:00', 60);
        $this->logged($open, 40, Carbon::now()->subDay()->format('Y-m-d'));

        $facts = $this->factsAs($this->reader);

        $this->assertSame(0, $facts['unfinished'][0]['logged']);
        $this->assertSame(0, $facts['totals']['logged']);
    }

    // --------------------------------------------- the clock still running

    /**
     * ⚠️ CLOSING A DAY OVER A FORGOTTEN TIMER IS EXACTLY WHEN IT SHOULD BE
     * CAUGHT, so the reckoning states it — one quiet line, with the stop and
     * discard controls beside it.
     */
    public function test_a_clock_still_running_is_stated_in_the_reckoning(): void
    {
        $open = $this->task('The one still going', 120);
        $this->block($open, '11:00', 60);

        app(TaskTimeService::class)->startRun(Task::findOrFail($open), (int) $this->reader->id);

        $run = $this->factsAs($this->reader)['run'];

        $this->assertNotNull($run);
        $this->assertSame($open, (int) $run['task_id']);
        $this->assertSame('The one still going', $run['title']);
        $this->assertSame(route('app.items.open', ['task' => $open]), $run['url']);
        $this->assertArrayHasKey('started_at', $run);
        $this->assertArrayHasKey('elapsed_minutes', $run);
        $this->assertSame(
            __('app.day_close_run_open', ['title' => 'The one still going']),
            $run['said']
        );
    }

    /** No clock is null, which is the shape the drawer draws nothing for. */
    public function test_an_evening_with_no_clock_running_says_so(): void
    {
        $this->assertNull($this->factsAs($this->reader)['run']);
    }

    /**
     * ⚠️ AND CLOSING THE DAY DOES NOT STOP IT. The proposal is explicit: writing
     * minutes nobody confirmed is the one thing a ledger must never do, so the
     * close leaves the run exactly where it was and writes no entry. The reader
     * decides.
     */
    public function test_closing_the_day_never_stops_the_clock_for_you(): void
    {
        $open = $this->task('The one still going', 120);
        app(TaskTimeService::class)->startRun(Task::findOrFail($open), (int) $this->reader->id);

        $this->as($this->reader)
            ->postJson('/plan/close', ['day' => $this->today])
            ->assertStatus(200);

        $this->assertNotNull(
            app(TaskTimeService::class)->openRun((int) $this->reader->id),
            'closing the day stopped a clock nobody confirmed'
        );
        $this->assertSame(0, DB::table('time_entries')->count());
    }

    /**
     * ⚠️ A CLOCK OUTLIVES ACCESS AND THE WORDS MUST NOT. The run is still the
     * reader's to stop, but the title of a task they may no longer read is not
     * theirs to be shown — it degrades to the product's own redaction line, with
     * no link beside it, exactly as a block chip does.
     */
    public function test_a_clock_on_work_the_reader_has_lost_is_redacted(): void
    {
        // Started before access went; arranged directly, because the endpoint
        // that starts one would refuse the task by then — which is the whole
        // situation being pinned.
        $hidden = (int) $this->tasks->create(
            $this->strangerSpaceId,
            ['title' => 'Somebody elses work'],
            (int) $this->stranger->id
        )->id;

        DB::table('time_runs')->insert([
            'user_id' => (int) $this->reader->id,
            'task_id' => $hidden,
            'started_at' => Carbon::now()->subMinutes(20),
            'created_at' => Carbon::now()->subMinutes(20),
        ]);

        $run = $this->factsAs($this->reader)['run'];

        $this->assertNotNull($run);
        $this->assertSame(__('app.time_block_task_unavailable'), $run['title']);
        $this->assertNull($run['url']);
        $this->assertStringNotContainsString('Somebody elses work', (string) $run['said']);
    }

    /**
     * ⚠️ A BARE BLOCK IS AN HOUR OF THE DAY AND NOT A PIECE OF WORK. "Deep
     * work" with no task behind it counts towards the day's planned total —
     * because the head above the clock counts it — and appears in none of the
     * three lists, because there is no question to ask about it.
     */
    public function test_a_block_with_no_task_counts_as_time_and_asks_nothing(): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Deep work',
            'block_date' => $this->today,
            'start_time' => '08:00',
            'duration_minutes' => 120,
        ]);

        $facts = $this->factsAs($this->reader);

        $this->assertSame(120, $facts['totals']['planned']);
        $this->assertSame([], $facts['unfinished']);
        $this->assertSame([], $facts['done']['on_plan']);
    }

    /**
     * ⚠️ THE READER'S OWN PLATE IS NOT THE WHOLE ANSWER. Time can be set aside
     * for any task somebody can SEE, so a block may name work that is neither
     * on their personal board nor assigned to them — and a drawer built from
     * the plate alone would draw that block on the clock and no row for it in
     * the evening.
     */
    public function test_a_block_naming_work_off_the_plate_still_gets_a_row(): void
    {
        // A board the reader really is on, but whose task is neither theirs nor
        // assigned to them — so `MyTaskQuery` leaves it out of the plate.
        $shared = (int) $this->spaces->create(['name' => 'A shared board'], (int) $this->stranger->id)->id;
        $this->spaces->addMember(
            Space::find($shared),
            (int) $this->reader->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->stranger->id
        );
        $this->access->flush();

        $theirs = (int) $this->tasks->create(
            $shared,
            ['title' => 'Somebody elses work, on my morning'],
            (int) $this->stranger->id
        )->id;

        $this->block($theirs, '10:00', 60);

        $this->assertSame([$theirs], $this->idsOf($this->factsAs($this->reader)['unfinished']));
    }

    public function test_an_open_day_reports_no_close_and_a_closed_one_reports_its_own(): void
    {
        $this->assertNull($this->factsAs($this->reader)['closed']);

        $this->as($this->reader)->postJson('/plan/close', [
            'day' => $this->today,
            'note' => 'Long meeting, short day.',
        ])->assertStatus(200);

        $closed = $this->factsAs($this->reader)['closed'];

        $this->assertSame($this->today, $closed['day']);
        $this->assertSame('Long meeting, short day.', $closed['note']);
        $this->assertSame(1, $this->factsAs($this->reader)['streak']);
    }

    /**
     * ⚠️ ONE PERSON'S EVENING, AND THERE IS NO WAY TO ASK FOR ANOTHER'S. No id
     * in any payload names an admin, and every read is `WHERE user_id = ?` —
     * so a day the stranger closed is invisible here rather than forbidden.
     */
    public function test_one_admins_close_is_not_another_admins(): void
    {
        $this->as($this->stranger)->postJson('/plan/close', ['day' => $this->today])->assertStatus(200);

        $this->assertNull($this->factsAs($this->reader)['closed']);
        $this->assertSame(0, $this->factsAs($this->reader)['streak']);
    }

    // ---------------------------------------------------------- the close

    /**
     * ⚠️ IDEMPOTENT THROUGH HTTP, which is what the drawer actually presses. A
     * second close the same day lands the note and leaves `closed_at` where the
     * first press put it — the row is a fact about when the day was closed, not
     * a counter of how often somebody pressed a button.
     */
    public function test_a_second_close_the_same_day_moves_the_note_and_not_the_hour(): void
    {
        $first = $this->as($this->reader)
            ->postJson('/plan/close', ['day' => $this->today, 'note' => 'First thoughts.'])
            ->assertStatus(200)
            ->json();

        $second = $this->as($this->reader)
            ->postJson('/plan/close', ['day' => $this->today, 'note' => 'On reflection.'])
            ->assertStatus(200)
            ->json();

        $this->assertSame($first['close']['id'], $second['close']['id']);
        $this->assertSame($first['close']['closed_at'], $second['close']['closed_at']);
        $this->assertSame('On reflection.', $second['close']['note']);
        $this->assertSame(1, (int) DB::table('day_closes')->count());
    }

    /**
     * ⚠️ AN EMPTIED BOX MEANS "NO NOTE". The drawer's textarea IS the note, so
     * treating blank as "leave what was there" would give the reader a sentence
     * they cannot delete.
     */
    public function test_an_emptied_note_clears_the_one_that_was_there(): void
    {
        $this->as($this->reader)->postJson('/plan/close', ['day' => $this->today, 'note' => 'Something.']);

        $again = $this->as($this->reader)
            ->postJson('/plan/close', ['day' => $this->today, 'note' => ''])
            ->json();

        $this->assertNull($again['close']['note']);
    }

    /**
     * ⚠️ THE NOTE TRUNCATES RATHER THAN REFUSING — a deliberate departure from
     * "validation never rewrites", because losing an evening's close over a long
     * sentence is the worst trade in the feature. The drawer says the same
     * number to the keyboard as `maxlength`.
     */
    public function test_a_long_note_is_cut_rather_than_costing_the_close(): void
    {
        $answer = $this->as($this->reader)->postJson('/plan/close', [
            'day' => $this->today,
            'note' => str_repeat('a', TaskDayCloseService::NOTE_MAX + 40),
        ])->assertStatus(200)->json();

        $this->assertSame(TaskDayCloseService::NOTE_MAX, mb_strlen((string) $answer['close']['note']));
    }

    /**
     * ⚠️ A DAY THAT IS NOT A DAY IS REFUSED, NEVER LANDED ON TODAY. `?day=` on
     * the PAGE is a bookmark somebody may have mistyped and forgiving it is
     * right there; this is a record of an evening, and quietly closing a
     * different day would be the worst kind of helpful.
     */
    public function test_a_day_that_is_not_a_day_is_refused_with_a_sentence(): void
    {
        foreach (['2026-02-30', 'yesterday', ''] as $bad) {
            $this->as($this->reader)
                ->postJson('/plan/close', ['day' => $bad])
                ->assertStatus(422)
                ->assertJson(['success' => false, 'error' => __('app.day_close_err_day')]);
        }

        $this->assertSame(0, (int) DB::table('day_closes')->count());
    }

    // -------------------------------------------------------- the tomorrow

    /**
     * ⚠️ THE FIRST FREE GAP, AND WHAT IS LEFT OF THE ESTIMATE. Three hours
     * thought to be needed, one already set aside today, so two go into
     * tomorrow's window from its first minute.
     */
    public function test_tomorrow_books_what_is_left_in_the_first_free_gap(): void
    {
        $task = $this->task('Write the report', 180);
        $this->block($task, '09:00', 60);

        $answer = $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => $task])
            ->assertStatus(200)
            ->json();

        $this->assertSame($this->tomorrow, $answer['day']);
        $this->assertSame(120, (int) $answer['block']['duration_minutes']);
        $this->assertSame('08:00', substr((string) $answer['block']['start_time'], 0, 5));
        // The words are the product's own, so the row can say them without
        // adding anything up.
        $this->assertSame('08:00 · ' . DurationLabel::short(120), $answer['said']);
    }

    /**
     * ⚠️ THE FIRST GAP THAT FITS, not the first gap. A morning already taken up
     * to 10:00 pushes the booking past it rather than shortening it.
     */
    public function test_tomorrow_steps_over_what_is_already_taken(): void
    {
        $task = $this->task('Deep work', 60);
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Standing meeting',
            'block_date' => $this->tomorrow,
            'start_time' => '08:00',
            'duration_minutes' => 120,
        ]);

        $answer = $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => $task])
            ->assertStatus(200)
            ->json();

        $this->assertSame('10:00', substr((string) $answer['block']['start_time'], 0, 5));
        $this->assertSame(60, (int) $answer['block']['duration_minutes']);
    }

    /**
     * ⚠️ THE DEADLINE NEVER MOVES — `plan_drag_hint`'s promise, kept by the one
     * verb in the drawer that could have broken it. "Tomorrow" says when the
     * reader will DO the work, which is what this whole screen means by the
     * word.
     */
    public function test_tomorrow_writes_a_block_and_never_a_deadline(): void
    {
        $task = $this->task('Due on Friday', 60, $this->today);

        $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => $task])
            ->assertStatus(200);

        $this->assertSame(
            $this->today,
            Task::findOrFail($task)->due_date?->format('Y-m-d'),
            'the deadline moved'
        );
        $this->assertSame(
            1,
            (int) DB::table('time_blocks')
                ->where('user_id', (int) $this->reader->id)
                ->where('block_date', $this->tomorrow)
                ->count()
        );
    }

    /**
     * ⚠️ 404 AND NEVER 403 — the product's canon for a row somebody may not see.
     * A 403 would confirm the task exists, which for a private board is the one
     * fact it is meant to keep.
     */
    public function test_a_task_this_reader_cannot_see_is_a_404(): void
    {
        $theirs = (int) $this->tasks->create(
            $this->strangerSpaceId,
            ['title' => 'Not yours'],
            (int) $this->stranger->id
        )->id;

        $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => $theirs])
            ->assertStatus(404);

        // And a task that was never there is the same answer.
        $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => 987654])
            ->assertStatus(404);

        $this->assertSame(0, (int) DB::table('time_blocks')->count());
    }

    /**
     * ⚠️ A FULL TOMORROW IS A 422 WITH THE READER'S OWN SENTENCE, and the task
     * is left exactly where it was. Nothing failed — their week is booked — so
     * the drawer draws this on the row rather than in a red toast.
     */
    public function test_a_full_tomorrow_is_refused_in_words_with_the_task_untouched(): void
    {
        $task = $this->task('Nowhere to put this', 60);

        // The whole default window, 08:00 to 20:00.
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'A very long day',
            'block_date' => $this->tomorrow,
            'start_time' => '08:00',
            'duration_minutes' => 720,
        ]);

        $answer = $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => $task])
            ->assertStatus(422)
            ->json();

        // ⚠️ THE SENTENCE AND NOT THE KEY. A missing `__()` key answers with
        // itself, which is truthy and would pass a bare "is there an error"
        // assertion in every language at once.
        $this->assertSame(__('app.day_close_err_no_gap'), $answer['error']);
        $this->assertNotSame('app.day_close_err_no_gap', $answer['error']);

        $this->assertSame(
            1,
            (int) DB::table('time_blocks')->where('block_date', $this->tomorrow)->count(),
            'the refusal wrote a block'
        );
        $this->assertNull(Task::findOrFail($task)->due_date);
    }

    /**
     * ⚠️ A RETRY IS NOT A SECOND BOOKING. The token is `/tasks/blocks`'s own
     * idempotency key, minted per press: two identical blocks are drawn one
     * behind the other at the same minute and the same height, so the duplicate
     * would be invisible until tomorrow was over.
     */
    public function test_a_repeated_press_with_one_token_books_one_hour(): void
    {
        $task = $this->task('Pressed twice', 60);
        $payload = ['task_id' => $task, 'client_token' => 'close-drawer-token-1'];

        $first = $this->as($this->reader)->postJson('/plan/close/tomorrow', $payload)->json();
        $second = $this->as($this->reader)->postJson('/plan/close/tomorrow', $payload)->json();

        $this->assertSame($first['block']['id'], $second['block']['id']);
        $this->assertSame(1, (int) DB::table('time_blocks')->count());
    }

    /**
     * ⚠️ A ROW WHOSE HOURS ARE ALREADY FOUND IS REFUSED, NOT FLOORED. The
     * first cut gave it one step ("asking for more time"), and live QA showed
     * where that goes: the drawer re-lists a tomorrow-booked task as unreached
     * on reopen — it has no block TODAY — so the same press repeated minted a
     * five-minute phantom every time. Found hours now answer with their own
     * sentence and write nothing.
     */
    public function test_a_fully_planned_task_is_refused_in_words_and_books_nothing(): void
    {
        $task = $this->task('Already covered', 60);
        $this->block($task, '09:00', 120);

        $answer = $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => $task])
            ->assertStatus(422)
            ->json();

        $this->assertSame(__('app.day_close_err_planned_already'), $answer['error']);
        $this->assertNotSame('app.day_close_err_planned_already', $answer['error']);

        $this->assertSame(
            1,
            (int) DB::table('time_blocks')->count(),
            'the refusal wrote a block'
        );
    }

    /**
     * ⚠️ THE OTHER HALF OF fullyPlanned, which the review caught the refusal
     * taking only half of: a task with NO estimate and ANY time found is
     * settled too (the page's own rule), and without this the unfinished list
     * re-offered Tomorrow on every reopen — each press booking a FULL default
     * block, the phantom cycle at twelve times the size. The facts also
     * withhold the verb (`tomorrow_open` false), so the drawer never draws a
     * button whose every answer is the same 422.
     */
    public function test_an_estimate_less_task_with_time_found_is_refused_and_loses_the_verb(): void
    {
        $task = $this->task('No estimate, one block', null, $this->today);
        $this->block($task, '09:00', 60);

        $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => $task])
            ->assertStatus(422)
            ->assertJsonPath('error', __('app.day_close_err_planned_already'));

        $this->assertSame(1, (int) DB::table('time_blocks')->count());

        $facts = $this->as($this->reader)
            ->getJson('/plan/close/facts?day=' . $this->today)
            ->assertStatus(200)
            ->json();

        $row = collect($facts['unfinished'])->firstWhere('task_id', $task);
        $this->assertNotNull($row, 'the block keeps the task in the unfinished list');
        $this->assertFalse($row['tomorrow_open']);

        // And a row with an estimate still open keeps the verb.
        $open = $this->task('Half planned', 120, $this->today);
        $this->block($open, '11:00', 30);

        $facts = $this->as($this->reader)
            ->getJson('/plan/close/facts?day=' . $this->today)
            ->json();

        $this->assertTrue(collect($facts['unfinished'])->firstWhere('task_id', $open)['tomorrow_open']);
    }

    /**
     * ⚠️ TOMORROW IS THE RECKONED DAY'S TOMORROW, NOT THE CLOCK'S. A drawer
     * left open past midnight is reckoning yesterday; a clock-derived +1
     * would book two days out while every sentence in the window says
     * otherwise. The drawer sends the day its facts were drawn for, and a
     * stale one is refused with the day sentence — nothing booked.
     */
    public function test_a_drawer_left_open_past_midnight_is_refused_not_booked_two_days_out(): void
    {
        $task = $this->task('From yesterday evening', 60);

        $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', [
                'task_id' => $task,
                'day' => Carbon::now()->subDay()->format('Y-m-d'),
            ])
            ->assertStatus(422)
            ->assertJsonPath('error', __('app.day_close_err_day'));

        $this->assertSame(0, (int) DB::table('time_blocks')->count());

        // The day the facts were actually drawn for books normally.
        $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => $task, 'day' => $this->today])
            ->assertStatus(200);
    }

    /**
     * ⚠️ AND THE PRESS CANNOT COMPOUND THROUGH THE FACTS. The live sequence
     * that found the phantom: book Tomorrow on an unreached row, reopen the
     * drawer — the task still has no block today, so a list keyed on today
     * alone offers it again. Dispatched-to-later is the ritual settling the
     * piece; the second press refuses, and the reckoning stops listing it.
     */
    public function test_a_tomorrow_booked_task_leaves_the_unreached_list_and_a_second_press_refuses(): void
    {
        $task = $this->task('Dispatched to tomorrow', 60, $this->today);

        $first = $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => $task, 'client_token' => 'press-one'])
            ->assertStatus(200)
            ->json();

        $this->assertSame(60, (int) $first['block']['duration_minutes']);

        $facts = $this->as($this->reader)
            ->getJson('/plan/close/facts?day=' . $this->today)
            ->assertStatus(200)
            ->json();

        $this->assertSame(
            [],
            array_filter($facts['unreached'], fn (array $row): bool => (int) $row['task_id'] === $task),
            'a dispatched task is still listed as never reached'
        );

        $this->as($this->reader)
            ->postJson('/plan/close/tomorrow', ['task_id' => $task, 'client_token' => 'press-two'])
            ->assertStatus(422);

        $this->assertSame(1, (int) DB::table('time_blocks')->count());
    }

    // ------------------------------------------------------------ the page

    /**
     * ⚠️ ON TODAY'S OWN VIEW AND NOWHERE ELSE. Closing is an act performed at
     * the end of a day somebody has just lived; on Thursday seen from Tuesday
     * there is nothing to reckon, and the ledger is keyed by day — a button on
     * every day would make it trivially easy to close the wrong one.
     */
    public function test_the_drawer_is_drawn_on_today_and_on_no_other_day(): void
    {
        $this->assertTrue($this->plan()['isToday'], 'the close control is offered on today\'s own view');

        foreach ([Carbon::now()->addDays(2), Carbon::now()->subDays(2)] as $other) {
            $this->assertFalse(
                $this->plan($other->format('Y-m-d'))['isToday'],
                $other->format('Y-m-d') . ' is not today, so no close control'
            );
        }

        $this->markTestSkipped(
            'the id="tasks-plan-close-open"/id="tasks-plan-close-modal" markers and the js/app/plan-close.js '
            . 'script push this test pinned are Blade-era DOM/asset hooks with no prop counterpart — the '
            . 'close control has since landed as packages/ui/components/app/plan/PlanTools.tsx\'s own '
            . '`{props.isToday && (...)}` button (opening resources/js/web/app/plan/PlanCloseHost.tsx through '
            . '`openPlanClose(day)`), and the whole page bundle now loads unconditionally through Vite rather '
            . 'than one script being pushed per feature. The underlying fact — the close control is offered '
            . 'ONLY on today\'s own view — is asserted above against the isToday prop such a control reads, '
            . 'confirmed against the real component rather than merely cited.'
        );
    }

    /**
     * ⚠️ THE BUTTON IS THERE FOR A VIEW-ONLY ADMIN TOO, which is the page half
     * of the access argument the two endpoints make.
     */
    public function test_a_view_only_admin_gets_the_button(): void
    {
        $this->assertTrue(
            $this->planAs($this->viewer)['isToday'],
            'a view-only admin reaches the same close control as an editor — the route carries no ,edit'
        );
    }

    // ------------------------------------------------------------- the dot
    //
    // ⚠️ EVERY "no dot" ASSERTION BELOW NAMES THIS BUTTON'S OWN CLASS rather
    // than searching the page for `is-nudged`, and phase W2 of the weekly
    // bookend is why: that modifier is now one shared rule with three hosts in
    // this same cluster — the day's close, "What this week is for" and
    // "Close the week"
    // (tasks-plan-openweek-btn / tasks-plan-closeweek-btn, one dot so all three
    // marks look alike). A bare search stopped being a question about THIS
    // control the moment a second one could wear the mark, and a page where the
    // current week has no lines written for it wears the weekly one all week.

    /**
     * Phase S3's first nudge. Three conditions, all three the server's:
     * the day on screen is today, the working window has ended, and today is
     * still open. This is the only combination that draws the mark.
     *
     * ⚠️ AND IT IS A CLASS AND A SENTENCE, NOT A TOAST AND NOT A DRAWER THAT
     * OPENS ITSELF. If this ever starts asserting on a notification, the
     * feature has become the thing the proposal was written against.
     *
     * ⚠️ UN-SKIPPED (fix batch D). The day_close_nudge sentence riding inside
     * the button is a js-group translation the React close control reads
     * client-side (PijuT), not a controller prop — but its key existing in
     * every locale is already covered by this file's own
     * test_the_close_words_exist_in_every_language(), and closeNudge below is
     * the one server fact behind both the dot and that sentence appearing at
     * all. There was nothing left for a skip to disclose.
     */
    public function test_the_button_wears_a_dot_once_the_working_day_is_over(): void
    {
        $this->atHour(21);

        $this->assertTrue(
            $this->plan()['closeNudge'],
            'closeNudge should be true once the working window has ended and today is unclosed'
        );
    }

    /**
     * ⚠️ THE END IS EXCLUSIVE, so a day ending at 20:00 is over AT 20:00 and
     * not one minute later. The boundary is the assertion most likely to be
     * quietly wrong.
     */
    public function test_the_dot_arrives_on_the_windows_last_minute_and_not_before(): void
    {
        $this->atMinute(DayAgenda::LATE_MINUTES - 1);
        $this->assertFalse($this->plan()['closeNudge']);

        $this->atMinute(DayAgenda::LATE_MINUTES);
        $this->assertTrue($this->plan()['closeNudge']);
    }

    /**
     * ⚠️ UN-SKIPPED (fix batch D). The day_close_nudge sentence this test
     * once pinned the absence of is a js-group translation read client-side,
     * not a controller prop — but see test_the_close_words_exist_in_every_language():
     * closeNudge false below is the one server fact behind both the missing
     * dot and the missing sentence, and nothing further was left to disclose.
     */
    public function test_no_dot_while_the_working_window_is_still_running(): void
    {
        $this->atHour(9);

        $props = $this->plan();

        $this->assertTrue($props['isToday']);
        $this->assertFalse($props['closeNudge']);
    }

    /**
     * ⚠️ THE MARK COMES OFF THE MOMENT THE DAY IS CLOSED. A dot that outlived
     * the act it was asking for would teach the reader to ignore it.
     */
    public function test_no_dot_once_today_has_been_closed(): void
    {
        $this->atHour(21);

        $this->as($this->reader)
            ->postJson('/plan/close', ['day' => $this->today])
            ->assertStatus(200);

        $this->assertFalse($this->plan()['closeNudge']);
    }

    /**
     * ⚠️ AND NOWHERE BUT TODAY, which is already true of the button itself —
     * asserted here because the nudge's own first condition is a separate line
     * of code from the one that draws the control.
     */
    public function test_no_dot_on_a_day_that_is_not_today(): void
    {
        $this->atHour(21);

        foreach ([Carbon::now()->addDays(2), Carbon::now()->subDays(2)] as $other) {
            $this->assertFalse(
                $this->plan($other->format('Y-m-d'))['closeNudge'],
                $other->format('Y-m-d')
            );
        }
    }

    /**
     * ⚠️ AN INSTANCE WITH NO LEDGER YET DRAWS THE PLANNER UNTOUCHED, and this
     * is the case `closeOf() === null` would have got wrong: it answers null
     * for "no table" as well as for "not closed", so a nudge built on it would
     * mark every planner on the instance for the length of a deploy — pointing
     * at a button whose every press is a 422.
     * {@see \App\Services\TaskDayCloseService::isUnclosed()}.
     */
    public function test_no_dot_when_the_ledger_is_not_there_yet(): void
    {
        $this->atHour(21);

        $this->dropTableForTest('day_closes');

        $props = $this->plan();

        $this->assertTrue($props['isToday']);
        $this->assertFalse($props['closeNudge']);
    }

    /**
     * ⚠️ THE WINDOW IS THE READER'S OWN, which is the entire point of that
     * preference existing: a part-timer whose day ends at two is nudged at two,
     * and the product's own 08–20 frame is only what somebody who has chosen
     * nothing gets.
     */
    public function test_the_dot_follows_this_readers_own_working_window(): void
    {
        // 14:00 is inside the product's default frame and past this reader's.
        app(TaskComposeDefaults::class)->remember(
            (int) $this->reader->id,
            null,
            null,
            null,
            8 * 60,
            13 * 60
        );

        $this->atHour(14);

        $this->assertTrue($this->plan()['closeNudge']);
        // And the reader who chose nothing is still inside theirs at the same
        // hour, so the difference really is the preference and not the clock.
        $this->assertFalse($this->planAs($this->viewer)['closeNudge']);
    }

    /**
     * The weekly bookend, on an instance that has never heard of it — which is
     * exactly what this file's fixture is, and always has been: PLANNER_MIGRATIONS
     * above carries the DAY's ledger and neither of phase W1's two week tables,
     * so every render here is the state a real box is in between `git push` and
     * `artisan migrate`.
     *
     * ⚠️ NO EDITOR, NO WINDOW, AND ABOVE ALL NO DOT. The opening dot was built on
     * an empty LIST of intentions, and an empty list is what a MISSING TABLE
     * answers too — so mid-deploy every planner on the instance wore a mark
     * saying "nothing written down for this week yet" over a Save that could only
     * fail. `TaskWeekCloseService::intentionsKnown()` answers null there, which
     * is the third answer the controller needed, and it takes the drawer away
     * with the mark.
     *
     * ⚠️ AND THE SCRIPT IS STILL PUSHED, deliberately: its own DOM guard stands
     * it down. One cached file, rather than a branch in two places to keep in
     * step.
     *
     * ⚠️ THE CURRENT WEEK'S "Close the week" IS NOT IN THIS LIST, and its absence
     * is the shipped asymmetry rather than an oversight: from Friday onward that
     * button is offered to everybody, ledger or no ledger, because the drawer
     * behind it draws an honest empty reckoning out of guarded reads and its
     * press now answers a worded 422. This file runs on the REAL clock — see the
     * class docblock — so asserting on it either way here would be a test that
     * depends on the day somebody ran the suite. PlannerWeekCloseTest freezes a
     * Wednesday and pins it there.
     *
     * ⚠️ UN-SKIPPED (fix batch D). The js/app/plan-week.js script-push
     * assertion this test once carried is moot on the Inertia page — there is
     * no per-feature script tag any more, the whole App/Plan bundle loads
     * unconditionally through Vite — and the bookend facts a missing ledger
     * withholds are already asserted below against the real bookend prop.
     * Nothing was left for a skip to disclose.
     */
    public function test_the_weekly_bookend_draws_nothing_before_its_migrations_land(): void
    {
        // ⚠️ THE ARRANGEMENT, WHICH HAD GONE MISSING — the two young tables the
        // bookend reads, taken away, which is what an instance between a
        // checkout and its migrate looks like from in here. Without it the
        // ledger was right there and every control below was drawn.
        $this->dropTableForTest('week_closes', 'week_intentions');

        $bookend = $this->plan()['bookend'];

        $this->assertFalse($bookend['openOffered']);
        $this->assertFalse($bookend['openNudge']);
        // The way back to last week asks `isUnclosed()`, which answers FALSE
        // with no ledger — so this one is absent on every weekday.
        $this->assertFalse($bookend['lastOffered']);
        $this->assertNull($bookend['line']);
        // ⚠️ closeOffered IS NOT PINNED HERE — PlannerController::weekBookend()
        // offers it unconditionally from Friday onward, ledger or no ledger (the
        // shipped asymmetry that method's own docblock names), and this file
        // runs on the real clock (see the class docblock) rather than a frozen
        // one. PlannerWeekCloseTest freezes a Wednesday and pins the whole shape
        // there, closeOffered included.

    }

    /**
     * ⚠️ THE WINDOW'S VARIABLE PARTS ARE ALL DRAWN `hidden`. uikit.min.css
     * ships `[hidden]{display:none!important}`, so a section drawn first and
     * emptied by a script is one that flashes on a slow load and stays on a
     * page whose JavaScript never ran.
     *
     * ⚠️ AND THE NOTE BOX STATES THE SERVICE'S OWN CAP, so the truncation is
     * visible before it bites.
     *
     * ⚠️ RE-CITED, NOT MERELY UN-SKIPPED (fix batch D). The close-day drawer
     * has landed — packages/ui/components/app/plan/PlanCloseModal.tsx (Tier A) and
     * resources/js/web/app/plan/PlanCloseHost.tsx (Tier B) both exist, and
     * the old "another batch's Tier A component, not yet on disk" framing is
     * simply wrong now. But the two claims this test carried are STILL
     * genuinely unprovable from PHP, for two different reasons:
     * - the shell's hidden-section rendering has no prop counterpart, ever
     *   (a client rendering decision) — CONFIRMED against the real
     *   component, which does not even use the `[hidden]` idiom the
     *   original test pinned ("not rendering an empty section" instead, per
     *   its own top docblock);
     * - the note cap is drawn as `maxLength={500}` (PlanCloseModal.tsx:329),
     *   a literal that duplicates {@see \App\Services\TaskDayCloseService::NOTE_MAX}
     *   by convention rather than by any shared prop — GET /plan/close/facts
     *   was checked and does not carry it either.
     * Neither half has ANY test today, PHP or vitest — a real, currently
     * uncovered gap, not a stale citation. What PHP can still pin is the
     * constant itself, so a change to it cannot silently stop matching the
     * client's hardcoded literal without at least this test naming the drift.
     */
    public function test_the_windows_shell_is_drawn_empty_and_states_the_note_cap(): void
    {
        $this->assertSame(
            500,
            TaskDayCloseService::NOTE_MAX,
            'PlanCloseModal.tsx:329 hardcodes maxLength={500} to match this constant by convention, with no '
            . 'shared prop — a change here has to be paired with that literal by hand'
        );

        $this->markTestSkipped(
            'the close window\'s shell (which sections render, whether they render empty first) and whether '
            . 'the note box actually draws the maxLength this test just pinned are DOM facts with no prop '
            . 'counterpart — PlanCloseModal.tsx exists now but carries no __tests__ of its own (only its pure '
            . 'half, PlanCloseFacts.ts, does), so this remains a real, currently uncovered gap rather than a '
            . 'citation to coverage that exists.'
        );
    }

    /**
     * ⚠️ EVERY ID THE SCRIPT REACHES FOR IS ON THE PAGE, checked by reading the
     * script rather than by listing them here. plan-close.js fills a window it
     * did not draw, and the two halves are in different languages in different
     * files — a renamed element on one side is a silent no-op on the other, and
     * the only symptom is a drawer that opens empty. This is the one assertion
     * that fails when they drift.
     */
    public function test_every_element_the_script_looks_up_is_drawn(): void
    {
        $this->markTestSkipped(
            'moot premise, not a lost behaviour: plan-close.js\'s "fill a window it did not draw" binding '
            . 'belongs to the Blade era this page has left — CONFIRMED, not merely cited: the close-day '
            . 'drawer is packages/ui/components/app/plan/PlanCloseModal.tsx now, a real, landed React component '
            . 'that owns its own markup and reads props directly, binding nothing across a script/DOM '
            . 'boundary. There is no server prop and no cross-file drift risk left for a controller test to '
            . 'pin — this test has no substitute assertion to make, only a premise to retire.'
        );
    }

    /**
     * ⚠️ AND EVERY `app.js` KEY THE SCRIPT ASKS FOR IS IN THE PAYLOAD THE
     * PAGE PUBLISHES. `window.t()` resolves against `window.translations`, which
     * the layout writes only when the controller hands the view a
     * `$translations` array — without it every label in the drawer silently
     * becomes its own key.
     */
    /**
     * ⚠️ UN-SKIPPED (fix batch D). The resources/js/lang/{locale}.js
     * bundle-load half this test once also carried was about the shared
     * Inertia root layout (RendersAppScreen/chrome), not about
     * PlannerController::show()'s own props — every Inertia page loads it
     * the same way, so it pinned nothing specific to /plan, and product-wide
     * coverage is BrowserTranslationsTest's. The lang-key half below — every
     * key plan-close.js still asks for is published — is unaffected by the
     * port, was always the real, self-contained subject, and genuinely does
     * fail if one of those keys goes missing; there was nothing left for a
     * skip to hide it behind.
     */
    public function test_every_word_the_drawer_asks_for_is_published_to_the_page(): void
    {
        // ⚠️ THE SUBJECT MOVED, THE GUARANTEE DID NOT. This scanned
        // `resources/js/app/plan-close.js` until work surfaces page 13 deleted
        // it; the day-close drawer is now `web/app/plan/PlanCloseHost.tsx` and
        // `ui/app/plan/PlanCloseModal.tsx`, and the same rule binds them: a key
        // the browser composes must live in the `js` group of
        // `lang/{locale}/app.php`, because that group is the whole of what
        // `PijuT` can reach. A key below it renders as its own name.
        $sources = '';

        foreach ([
            'resources/js/web/app/plan/PlanCloseHost.tsx',
            'packages/ui/components/app/plan/PlanCloseModal.tsx',
            'packages/ui/components/app/plan/PlanCloseFacts.ts',
        ] as $file) {
            $this->assertFileExists(base_path($file), 'the drawer moved again — re-point this scan');
            $sources .= (string) file_get_contents(base_path($file));
        }

        // The same call shape the browser translator is reached by, and the
        // same lookbehind `BrowserTranslationsTest` uses so a method call
        // ending in "t(" is not mistaken for one.
        preg_match_all("/(?<![.\\w\\$])t\\(\\s*'([a-z0-9_]+)'/", $sources, $found);

        $keys = array_values(array_unique($found[1]));

        // ⚠️ ONE KEY IS BUILT RATHER THAN WRITTEN — the verb suffix is drawn
        // from a list, so the three real keys are named here; a scan cannot
        // see them.
        foreach (['done', 'tomorrow', 'letgo'] as $verb) {
            $keys[] = 'day_close_verb_' . $verb;
        }

        /** @var array<string, mixed> $lang */
        $lang = require base_path('lang/en/app.php');

        $this->assertGreaterThan(5, count($keys), 'the drawer asks for almost nothing — has the scan stopped matching?');

        foreach ($keys as $key) {
            $this->assertArrayHasKey($key, $lang['js'], $key . ' is asked for in the browser but is not in the js group');
        }
    }

    // ------------------------------------------------------------ the words

    /**
     * ⚠️ `require`d, NEVER THROUGH `__()` — the rule the product's other lang
     * tests state: a missing key falls back to the key string, so an assertion
     * made through the helper compares a translation against itself.
     *
     * ⚠️ AND BOTH BLOCKS. Blade draws the button, the window's title, its three
     * headings, the note label and the foot; plan-close.js draws the streak
     * line, the three verbs and what a settled row says, and `window.t()`
     * resolves against the `js` group alone.
     */
    public function test_the_close_words_exist_in_every_language(): void
    {
        $blade = [
            'day_close_button',
            'day_close_title',
            'day_close_lead',
            'day_close_done_title',
            'day_close_unfinished_title',
            'day_close_unreached_title',
            'day_close_group_planned',
            'day_close_group_offplan',
            'day_close_empty',
            'day_close_note_label',
            'day_close_note_placeholder',
            'day_close_confirm',
            // The three refusals the endpoints answer with, drawn as sentences.
            'day_close_err_day',
            'day_close_err_no_gap',
            // ⚠️ THE ONE THE FIRST LIVE PASS ADDED — a task whose estimate is
            // already wholly set aside has nothing left to book, and saying so
            // is what stopped "Tomorrow" minting a five-minute phantom per
            // press. See the S2 commit message.
            'day_close_err_planned_already',
            // Phase S3's two nudges.
            'day_close_nudge',
            'home_today_unclosed',
            // The one sentence each kind of row states about itself, built on
            // the server.
            'day_close_row_today',
            'day_close_row_left',
            'day_close_row_estimate',
        ];

        $browser = [
            'day_close_streak_none',
            'day_close_streak_one',
            'day_close_streak_many',
            'day_close_closed_at',
            'day_close_verb_done',
            'day_close_verb_tomorrow',
            'day_close_verb_letgo',
            'day_close_said_done',
            'day_close_said_tomorrow',
            'day_close_said_letgo',
            'day_close_failed',
            'day_close_save',
            // Already there, and the drawer's totals are built from these two
            // rather than from a second wording of one fact.
            'plan_capacity_planned',
            'plan_capacity_meetings',
        ];

        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            foreach ($blade as $key) {
                $this->assertArrayHasKey($key, $lang, "{$locale}.{$key}");
                $this->assertNotSame('', trim((string) $lang[$key]), "{$locale}.{$key}");
            }

            foreach ($browser as $key) {
                $this->assertArrayHasKey($key, $lang['js'], "{$locale}.js.{$key}");
                $this->assertNotSame('', trim((string) $lang['js'][$key]), "{$locale}.js.{$key}");
            }

            // The parameters the sentences are built around, so a number and
            // the sentence naming it cannot drift apart in one language only.
            $this->assertStringContainsString(':count', (string) $lang['js']['day_close_streak_many'], $locale);
            $this->assertStringContainsString(':time', (string) $lang['js']['day_close_closed_at'], $locale);
            $this->assertStringContainsString(':when', (string) $lang['js']['day_close_said_tomorrow'], $locale);
            $this->assertStringContainsString(':planned', (string) $lang['day_close_row_today'], $locale);
            $this->assertStringContainsString(':left', (string) $lang['day_close_row_left'], $locale);
            $this->assertStringContainsString(':estimate', (string) $lang['day_close_row_estimate'], $locale);

            // ⚠️ AND ZERO IS ITS OWN SENTENCE RATHER THAN A COUNTER AT NOUGHT,
            // in every language: `day_close_streak_none` must not be the
            // counted form with a nought in it.
            $this->assertStringNotContainsString(':count', (string) $lang['js']['day_close_streak_none'], $locale);
        }
    }

    // ----------------------------------------------------------- fixtures

    /**
     * A task on the reader's own board.
     *
     * @param string $title
     * @param int|null $estimate Minutes, or null for work nobody has measured.
     * @param string|null $due `Y-m-d`.
     * @return int
     */
    private function task(string $title, ?int $estimate = null, ?string $due = null): int
    {
        $fields = ['title' => $title];

        if ($estimate !== null) {
            $fields['duration_minutes'] = $estimate;
        }

        if ($due !== null) {
            $fields['due_date'] = $due;
        }

        return (int) $this->tasks->create($this->personalId, $fields, (int) $this->reader->id)->id;
    }

    /**
     * Time set aside on TODAY for one task.
     *
     * @param int $taskId
     * @param string $start `H:i`.
     * @param int $minutes
     * @return void
     */
    private function block(int $taskId, string $start, int $minutes): void
    {
        $this->blocks->create((int) $this->reader->id, [
            'task_id' => $taskId,
            'block_date' => $this->today,
            'start_time' => $start,
            'duration_minutes' => $minutes,
        ]);
    }

    /**
     * Minutes the reader logged against one task, on TODAY unless told
     * otherwise.
     *
     * ⚠️ THROUGH THE SERVICE, not a `DB::table()->insert()`. `entry_date`
     * carries a `date:Y-m-d` cast, and how that cast SPELLS a day in storage is
     * exactly what the read under test has to survive — a fixture that inserted
     * the string by hand would be proving the query against a shape the
     * application never writes.
     *
     * @param int $taskId
     * @param int $minutes
     * @param string|null $day `Y-m-d`, or nothing for today.
     * @return void
     */
    private function logged(int $taskId, int $minutes, ?string $day = null): void
    {
        app(TaskTimeService::class)->log(
            Task::findOrFail($taskId),
            (int) $this->reader->id,
            $minutes,
            $day ?? $this->today,
            null,
            (int) $this->reader->id
        );
    }

    /**
     * Finish a task now, so it lands in today's "done" list.
     *
     * @param int $taskId
     * @return void
     */
    private function complete(int $taskId): void
    {
        $this->tasks->complete(Task::findOrFail($taskId), (int) $this->reader->id);
    }

    /**
     * @param array<int, array<string, mixed>> $rows
     * @return array<int, int>
     */
    private function idsOf(array $rows): array
    {
        return array_map(static fn (array $row): int => (int) $row['task_id'], $rows);
    }

    /**
     * @param User $admin
     * @return array<string, mixed>
     */
    /**
     * Somebody signed in who belongs to NO workspace.
     *
     * ⚠️ `admin()` CANNOT MAKE ONE, deliberately: it always writes the tenant
     * membership, because that is what every other fixture in this suite needs
     * and what the module grants it replaced used to mean. The state here is
     * the real edge — a person whose last membership was removed while they
     * were signed in — and the planner is the one part of the product that
     * still answers them, because a day close is theirs and orgless.
     *
     * @param string $name
     * @return User
     */
    private function memberless(string $name): User
    {
        return User::findOrFail((int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]));
    }

    private function factsAs(User $admin): array
    {
        return (array) $this->as($admin)
            ->getJson('/plan/close/facts?day=' . $this->today)
            ->assertStatus(200)
            ->json();
    }

    /**
     * Move the clock to an hour of TODAY, leaving the date exactly where it is.
     *
     * ⚠️ THE DATE IS NEVER TOUCHED, which is what keeps this compatible with
     * the class docblock's rule about the real clock. A frozen `now` on some
     * OTHER day would have to agree with `plannerPlate()`'s seven-day horizon,
     * `PlannerWeek`'s Monday and the working window all at once; freezing only
     * the TIME OF DAY changes nothing any of those three read.
     *
     * ⚠️ AND IT IS RESET FOR US. Laravel's own TestCase clears `setTestNow()` in
     * tearDown, so no test leaks its evening into the next one.
     *
     * @param int $hour
     * @return void
     */
    private function atHour(int $hour): void
    {
        $this->atMinute($hour * 60);
    }

    /**
     * The same, to the minute — for the window's own exclusive boundary.
     *
     * @param int $minuteOfDay
     * @return void
     */
    private function atMinute(int $minuteOfDay): void
    {
        Carbon::setTestNow(
            Carbon::parse($this->today)->startOfDay()->addMinutes($minuteOfDay)
        );
    }

    /**
     * One `app.php` string in the locale the page is actually rendering in.
     *
     * ⚠️ `require`d, NEVER `__()`. A missing key returns the key itself, which
     * is truthy — so asserting a rendered page contains `__('app.x')` passes
     * whether or not the string exists. Reading the array for the ACTIVE locale
     * is what makes the assertion a real one without pinning the suite's
     * locale.
     *
     * @param string $key
     * @return string
     */
    private function word(string $key): string
    {
        /** @var array<string, mixed> $lang */
        $lang = require base_path('lang/' . app()->getLocale() . '/app.php');

        $this->assertArrayHasKey($key, $lang, $key);

        return (string) $lang[$key];
    }

    /**
     * The planner's own props, as the reader — `/plan` through Inertia.
     *
     * @param string|null $day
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
     * needs to reach the status code itself.
     *
     * @param User $admin
     * @param string|null $day
     * @return TestResponse
     */
    private function planResponse(User $admin, ?string $day = null): TestResponse
    {
        return $this->as($admin)
            ->get('/plan' . ($day === null ? '' : '?' . http_build_query(['day' => $day])))
            ->assertStatus(200);
    }

    /**
     * ⚠️ AdminAuthService::clearCache() BEFORE EVERY actingAs() SWITCH — it
     * memoises the signed-in admin in a static that `actingAs()` does not know
     * to clear, so a second admin in one test reads as the first.
     *
     * @param User $admin
     * @return $this
     */
    private function as(User $admin): self
    {
        AdminAuthService::clearCache();
        $this->actingAs($admin);

        return $this;
    }
}
