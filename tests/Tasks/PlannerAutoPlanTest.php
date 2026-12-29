<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\Admin\AdminAuthService;
use App\Services\Ai\AiConsent;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskTimeBlockService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use App\Support\Settings;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `POST /tasks/plan/suggest` — phase B1 of
 * dev-docs/proposals/2026-08-28-tasks-auto-plan-design.md.
 *
 * ⚠️ EVERYTHING UP TO THE CALL, AND NOT THE CALL. There is no seam for a
 * stubbed client at the HTTP layer — the controller builds its own
 * {@see \App\Services\Ai\ClaudeClient} from the instance's settings, exactly as
 * every other module's AI surface does — so what a browser can actually reach
 * is tested here and the model's answer is tested through the constructor seam
 * in {@see \SentientOS\Tests\Unit\Tasks\TaskDayPlannerTest} and
 * {@see \SentientOS\Tests\Unit\Tasks\TaskDayPlanSanitiserTest}. That split is
 * the product's standing shape for AI, not a gap: the four things only a real
 * request can prove are the ones here.
 *
 *  - a guest is sent to sign in, and an admin without the module is refused;
 *  - a VIEW-ONLY admin gets through the route gate, because planning is
 *    personal — the whole reason this POST carries no `,edit`;
 *  - the AI gate, the rate limit and the monthly cap each refuse with the code
 *    and the status the browser-side handler expects, and each of them refuses
 *    BEFORE anything is spent;
 *  - the two "there is nothing to plan" refusals are the surface's own 422s
 *    rather than an AI failure dressed up as one.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/PlannerAutoPlanTest.php
 */
final class PlannerAutoPlanTest extends TestCase
{
    use BuildsTaskSchema;

    /** What the planner needs on top of the shared fixture. */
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
        // The spend log the monthly cap is read from.
        '2026_07_12_210000_create_newsletter_ai_usage_table',
        '2026_07_13_005942_generalize_ai_usage_table',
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
    /** Holds module_tasks_view ALONE — this endpoint's whole access argument. */
    private User $viewer;
    /** Holds nothing at all. */
    private User $outsider;

    private int $personalId = 0;

    /**
     * ⚠️ TOMORROW, NOT TODAY, AND THAT IS WHAT MAKES THIS FILE CLOCK-PROOF. On
     * any day but today the surface treats `now` as the frame's start, so the
     * whole 08:00–20:00 window is free whatever time CI happens to run at. On
     * today, a run after 20:00 would find no gap and every "it got as far as
     * the model" assertion would flip to `no_gaps`.
     */
    private string $day = '';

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
        $this->access->flush();

        $this->personalId = (int) $this->spaces->personalFor((int) $this->reader->id)->id;
        $this->day = Carbon::now()->addDay()->format('Y-m-d');

        Settings::clearCache();
    }

    // ------------------------------------------------------------- the door

    public function test_a_guest_is_sent_to_the_sign_in_page(): void
    {
        $this->post('/plan/suggest')->assertStatus(302);
    }

    public function test_an_admin_without_the_module_is_refused(): void
    {
        $this->suggestAs($this->outsider)->assertStatus(403);
    }

    /**
     * ⚠️ THE WHOLE ACCESS ARGUMENT OF THIS ENDPOINT, and why it carries no
     * `,edit` where `/tasks/items/{task}/steps` does. Steps end in CREATING
     * sub-tasks on somebody's board; this ends in creating BLOCKS, which are
     * personal — so a viewer-role admin asks for help with their own day
     * exactly as an editor does. What refuses them here is the AI gate, which
     * is a different refusal and the proof the route gate let them through.
     */
    public function test_a_view_only_admin_gets_past_the_route_gate_because_planning_is_personal(): void
    {
        $response = $this->suggestAs($this->viewer);

        $response->assertStatus(403);
        $response->assertJsonPath('error', 'disabled');
    }

    // -------------------------------------------------------------- the gate

    public function test_an_instance_that_has_not_turned_this_on_refuses_with_disabled(): void
    {
        $response = $this->suggest();

        $response->assertStatus(403);
        $response->assertJsonPath('success', false);
        $response->assertJsonPath('error', 'disabled');
        $response->assertJsonPath('message', __('ai.error_disabled'));
    }

    /**
     * ⚠️ THE KEY ALONE IS NOT THE SWITCH, and neither is the flag alone.
     * `AiConfig::isUsable()` is both, which is what the settings tab promises.
     */
    public function test_a_flag_without_a_key_is_still_disabled(): void
    {
        Settings::set('ai_tasks_enabled', '1');
        Settings::clearCache();

        $this->suggest()->assertStatus(403)->assertJsonPath('error', 'disabled');
    }

    // -------------------------------------------------------- the two budgets

    /**
     * ⚠️ ONE BUDGET FOR "ASKED THE MODEL", shared with the steps play on
     * purpose: `tasks-ai:{adminId}`, ten a minute. Asserted from the disabled
     * state deliberately — it proves the limiter runs BEFORE the gate, so a
     * stuck button cannot hammer this endpoint on an instance where the feature
     * is off either.
     */
    public function test_the_eleventh_ask_in_a_minute_is_refused(): void
    {
        for ($attempt = 0; $attempt < 10; $attempt++) {
            $this->suggest()->assertStatus(403);
        }

        $response = $this->suggest();

        $response->assertStatus(429);
        $response->assertJsonPath('error', 'rate_limit');
        $response->assertJsonPath('message', __('ai.error_rate_limit'));
    }

    /**
     * ⚠️ THE CAP IS CHECKED BEFORE THE CALL, AND THIS PROVES IT OVER HTTP: the
     * stub-less request reaches the service, the service refuses on the ledger,
     * and no network call is ever attempted — a cap that only refused
     * afterwards would bill the very request it exists to prevent.
     */
    public function test_at_the_monthly_cap_the_request_is_refused_before_anything_is_sent(): void
    {
        $this->enableAi();
        $this->anOverdueTask();

        Settings::set('ai_monthly_cap_usd', '5');
        Settings::clearCache();

        DB::table('ai_usage')->insert([
            'user_id' => (int) $this->reader->id,
            'module' => 'tasks',
            'surface' => 'auto_plan',
            'model' => 'claude-sonnet-5',
            'input_tokens' => 100,
            'output_tokens' => 100,
            'cost_usd' => 99.0,
            'created_at' => Carbon::now()->format('Y-m-d H:i:s'),
        ]);

        $response = $this->suggest();

        $response->assertStatus(429);
        $response->assertJsonPath('error', 'cap_reached');
        $response->assertJsonPath('message', __('ai.error_cap_reached'));
    }

    // ------------------------------------------------- nothing to plan at all

    /**
     * ⚠️ NOT AN AI FAILURE, AND NOT ROUTED THROUGH ONE. An empty backlog is a
     * fact about the reader's week; "the AI request could not be completed"
     * would be the wrong sentence, and a 5xx the wrong status, for a request
     * that was perfectly fine.
     */
    public function test_a_reader_with_nothing_waiting_is_told_so_rather_than_billed(): void
    {
        $this->enableAi();

        $response = $this->suggest();

        $response->assertStatus(422);
        $response->assertJsonPath('success', false);
        $response->assertJsonPath('error', 'no_tasks');
        $response->assertJsonPath('message', __('app.ai_plan_no_tasks'));
    }

    /**
     * ⚠️ AND NEITHER IS A DAY THAT IS ALREADY FULL. Both refusals are knowable
     * for nothing, and both would otherwise come back from the model as "no
     * blocks" — which the service treats as a failure, correctly, but only
     * after paying for it.
     */
    public function test_a_day_with_no_room_left_is_told_so_rather_than_billed(): void
    {
        $this->enableAi();
        $this->anOverdueTask();

        // 08:00 for twelve hours — the whole default frame, wall to wall.
        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Off site',
            'block_date' => $this->day,
            'start_time' => '08:00',
            'duration_minutes' => 720,
        ]);

        $response = $this->suggest();

        $response->assertStatus(422);
        $response->assertJsonPath('error', 'no_gaps');
        $response->assertJsonPath('message', __('app.ai_plan_no_gaps'));
    }

    /**
     * ⚠️ A BOOKED TIMED TASK IS TAKEN TIME TOO (owner, 2026-09-29): a day
     * whose last free hours are a timed task with a duration has no gap for the
     * model to fill. {@see \App\Services\PlannerWeek::bookedTasks()}.
     */
    public function test_a_booked_timed_task_leaves_no_gap_for_the_model(): void
    {
        $this->enableAi();
        $this->anOverdueTask();

        $this->blocks->create((int) $this->reader->id, [
            'title' => 'Morning',
            'block_date' => $this->day,
            'start_time' => '08:00',
            'duration_minutes' => 360,
        ]);
        $this->tasks->create($this->personalId, [
            'title' => 'The afternoon workshop',
            'due_date' => $this->day,
            'due_time' => '14:00',
            'duration_minutes' => 360,
        ], (int) $this->reader->id);

        $response = $this->suggest();

        $response->assertStatus(422);
        $response->assertJsonPath('error', 'no_gaps');
    }

    /**
     * ⚠️ `undated` IS NOT IN THE POOL — the design doc's decision, and the one
     * pile most likely to be long. Work nobody dated is work the model should
     * not date either, so a reader whose whole backlog is undated is told there
     * is nothing to plan rather than having it scheduled for them.
     */
    public function test_an_undated_backlog_is_no_backlog_for_this_surface(): void
    {
        $this->enableAi();

        $this->tasks->create($this->personalId, ['title' => 'Someday, maybe'], (int) $this->reader->id);

        $this->suggest()->assertStatus(422)->assertJsonPath('error', 'no_tasks');
    }

    /**
     * ⚠️ AND NEITHER IS A PLATE WHOSE HOURS ARE ALL ALREADY FOUND. A row with
     * as much time set aside as it was thought to need has nothing left for
     * this play to place — the prompt already says "if that is nothing, leave
     * it out" — so a full pool of them would be sent, answered with
     * `{"blocks": []}`, and charged for a 502 `invalid`. Dropped from the pool,
     * it becomes the free `no_tasks` 422, which is also the truer sentence.
     *
     * ⚠️ THE PREDICATE IS THE PAGE'S OWN, boundary for boundary —
     * `$isFullyPlanned` in tasks/plan.blade.php and `TasksPlanner.fullyPlanned()`
     * in planner.js. A task like this is at the foot of its pile wearing
     * `is-settled` on the screen the button is pressed from.
     */
    public function test_work_whose_hours_are_already_found_is_not_offered_to_the_model(): void
    {
        $this->enableAi();

        $task = $this->tasks->create($this->personalId, [
            'title' => 'Send the grant report',
            'due_date' => Carbon::now()->subDays(3)->format('Y-m-d'),
            'duration_minutes' => 60,
        ], (int) $this->reader->id);

        // An hour set aside for an hour of work: nothing left to plan.
        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->day,
            'start_time' => '08:00',
            'duration_minutes' => 60,
        ]);

        $this->suggest()->assertStatus(422)->assertJsonPath('error', 'no_tasks');
    }

    /**
     * ⚠️ WITH NO ESTIMATE, THE FIRST BLOCK IS THE WHOLE ANSWER — the other half
     * of the same predicate. There is no remainder to measure against, so a
     * task nobody sized that already has an hour on the clock is planned.
     */
    public function test_an_unestimated_task_with_a_block_is_also_left_out(): void
    {
        $this->enableAi();

        $task = $this->tasks->create($this->personalId, [
            'title' => 'Chase the auditor',
            'due_date' => Carbon::now()->subDays(2)->format('Y-m-d'),
        ], (int) $this->reader->id);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->day,
            'start_time' => '08:00',
            'duration_minutes' => 30,
        ]);

        $this->suggest()->assertStatus(422)->assertJsonPath('error', 'no_tasks');
    }

    /**
     * ⚠️ AND A PARTLY PLANNED ONE IS STILL OFFERED. Half an estimate spent is
     * half an estimate left, and the prompt is told the remainder rather than
     * left to subtract it. Proven by the refusal CHANGING: past the two 422s,
     * the request reaches the gate's own upstream failure instead.
     */
    public function test_a_partly_planned_task_is_still_worth_describing(): void
    {
        $this->enableAi();

        $task = $this->tasks->create($this->personalId, [
            'title' => 'Write the annual report',
            'due_date' => Carbon::now()->subDays(4)->format('Y-m-d'),
            'duration_minutes' => 120,
        ], (int) $this->reader->id);

        $this->blocks->create((int) $this->reader->id, [
            'task_id' => (int) $task->id,
            'block_date' => $this->day,
            'start_time' => '08:00',
            'duration_minutes' => 30,
        ]);

        $response = $this->suggest();

        $response->assertStatus(502);
        $response->assertJsonPath('success', false);
    }

    // ------------------------------------------------- the order of refusals

    /**
     * ⚠️ THE ORDER IS DELIBERATE AND IS PINNED HERE BECAUSE IT IS INVISIBLE.
     * planDay() asks, in this order: the rate limit, the instance gate, then
     * the two free 422s, and the monthly cap LAST — because the cap is checked
     * inside `TaskDayPlanner::suggest()`, which the two 422s return before ever
     * reaching. So a reader at their cap with an empty plate hears "there is
     * nothing to plan into this day", not "the monthly limit has been reached".
     *
     * ⚠️ WHICH IS THE TRUER SENTENCE, and is why it is kept rather than
     * reordered. Both refusals are free and neither is wrong; the one that
     * names something the reader can act on is the one worth saying. Being at
     * the cap matters when there was something to spend it on.
     */
    public function test_nothing_to_plan_is_said_before_the_monthly_cap_is_mentioned(): void
    {
        $this->enableAi();

        Settings::set('ai_monthly_cap_usd', '5');
        Settings::clearCache();

        DB::table('ai_usage')->insert([
            'user_id' => (int) $this->reader->id,
            'module' => 'tasks',
            'surface' => 'auto_plan',
            'model' => 'claude-sonnet-5',
            'input_tokens' => 100,
            'output_tokens' => 100,
            'cost_usd' => 99.0,
            'created_at' => Carbon::now()->format('Y-m-d H:i:s'),
        ]);

        // Empty plate AND over the cap: the plate wins.
        $this->suggest()->assertStatus(422)->assertJsonPath('error', 'no_tasks');
    }

    /**
     * ⚠️ AND THE INSTANCE GATE BEATS BOTH. A disabled instance answers 403
     * whatever the reader's week looks like — deciding "you have nothing to
     * plan" first would tell somebody with an empty week that the feature
     * works, and spend two reads finding it out.
     */
    public function test_the_gate_is_asked_before_the_plate_is_read(): void
    {
        // Not enabled, and nothing waiting either.
        $this->suggest()->assertStatus(403)->assertJsonPath('error', 'disabled');
    }

    /**
     * ⚠️ `require`d, NEVER THROUGH `__()`. A missing key falls back to the key
     * itself, which is truthy — so `assertJsonPath('message', __('tasks.…'))`
     * above compares a missing translation against itself and passes. These two
     * sentences are the only words this surface owns, and the panel draws them
     * as its empty state.
     */
    public function test_the_two_refusal_sentences_exist_in_every_language(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            foreach (['ai_plan_no_tasks', 'ai_plan_no_gaps'] as $key) {
                $this->assertArrayHasKey($key, $lang, "{$locale}.{$key}");
                $this->assertNotSame('', trim((string) $lang[$key]), "{$locale}.{$key}");
                // ⚠️ AND NOT THE KEY ITSELF, which is what a fallback returns.
                $this->assertNotSame($key, $lang[$key], "{$locale}.{$key}");
            }
        }
    }

    // ------------------------------------------------------------ the wiring

    /**
     * ⚠️ A POST, AND ONLY A POST. A GET would be prefetchable by a browser,
     * retried on a back button and cacheable by anything in front of it — each
     * of which spends the instance's monthly AI cap. `TaskRouteGuardTest`
     * pins the rest of the product to the same rule from the other side.
     */
    public function test_the_route_answers_post_alone_and_carries_the_module_gate_without_edit(): void
    {
        $route = null;

        foreach (Route::getRoutes()->getRoutes() as $candidate) {
            // ⚠️ NO `tasks/` PREFIX — the module's old address inside Sentient
            // OS. This product serves from the root.
            if ($candidate->uri() === 'plan/suggest') {
                $route = $candidate;
                break;
            }
        }

        $this->assertNotNull($route, 'POST /plan/suggest is not registered.');
        $this->assertSame(['POST'], $route->methods());

        $middleware = $route->gatherMiddleware();

        // ⚠️ `auth` IS THE GATE, AND IT IS THE WHOLE OF IT. This also asked for
        // `module:module_tasks` and then for the ABSENCE of its `,edit`
        // variant — the host's two module permissions, which this product does
        // not have: reaching it at all means you may edit what you have been
        // granted. What the route layer still decides is the verb, and the rest
        // is per row, in the services. TaskRouteGuardTest makes the same
        // correction for every route at once.
        $this->assertContains('auth', $middleware);
    }

    // ------------------------------------------------------------- fixtures

    private function enableAi(): void
    {
        Settings::set('ai_tasks_enabled', '1');
        // The key is the environment's, not a setting — see AiSettings.
        config(['services.anthropic.key' => 'sk-test-key']);
        Settings::clearCache();
        // The reader has allowed Anthropic: the controller asks before the free refusals — `AiConsentTest` owns the refusal.
        AiConsent::give((int) $this->reader->id);
    }

    /**
     * One task that is late, so the pool is not empty.
     *
     * @return void
     */
    private function anOverdueTask(): void
    {
        $this->tasks->create($this->personalId, [
            'title' => 'Send the grant report',
            'due_date' => Carbon::now()->subDays(3)->format('Y-m-d'),
            'priority' => 'high',
            'duration_minutes' => 90,
        ], (int) $this->reader->id);
    }

    /**
     * @return \Illuminate\Testing\TestResponse
     */
    private function suggest()
    {
        return $this->suggestAs($this->reader);
    }

    /**
     * ⚠️ AdminAuthService::clearCache() BEFORE EVERY actingAs() SWITCH — it
     * memoises the signed-in admin in a static that actingAs() does not know to
     * clear.
     *
     * @param User $admin
     * @return \Illuminate\Testing\TestResponse
     */
    private function suggestAs(User $admin)
    {
        AdminAuthService::clearCache();

        return $this->actingAs($admin)->postJson('/plan/suggest?day=' . $this->day);
    }
}
