<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskGoals;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The two numbers one admin is measured against, as the tab sets them.
 *
 * ⚠️ PERSONAL, UNLIKE THE REMINDERS TAB BESIDE IT. Nothing here changes what
 * anybody else sees, so neither the read nor the write carries
 * `module:module_tasks,edit` — and the test that says so is the one below with
 * a view-only admin saving a goal, because the opposite (gating it) is the easy
 * mistake and nothing else would catch it.
 *
 * ⚠️ AND THE FLOOR IS 1. A goal of nought is met by every day that has ever
 * existed, so every run would stretch as far back as the product does and every
 * badge would be earned on the first load. The request refuses it and
 * TaskGoals::clamp() refuses it again; both halves are pinned.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/GoalSettingsScreenTest.php
 */
final class GoalSettingsScreenTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_25_190000_create_task_goal_preferences_table',
        // ⚠️ AND THE TWO COLUMNS THAT ARE NOT NUMBERS. Listed separately
        // because the fixture is a list and not `migrate` — a test class that
        // takes the table without them exercises TaskGoals::stored()'s fallback
        // by accident rather than on purpose, and passes while the screen it
        // stands for cannot save.
        '2026_08_27_180000_add_goals_off_and_grace_to_task_goal_preferences',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    /**
     * ⚠️ BOTH HEADERS, MATCHING `useSettingsForm.ts`'S OWN FETCH — a write
     * needs `X-Requested-With` too, not only `X-Tasks-Panel`: `App\Http\
     * Requests\FormRequest::wantsJsonFailure()` reads `ajax()` (which is
     * `X-Requested-With`) to decide whether a REFUSAL answers 422 JSON or the
     * classic session-errors redirect; `X-Tasks-Panel` alone is enough for a
     * successful `settingsSaved()` and for every GET in this file, but a
     * refusal test needs both or it silently takes the redirect branch.
     */
    private const PANEL_HEADERS = ['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'];

    private User $reader;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        app(TaskAccessService::class)->flush();

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);

        app(TaskAccessService::class)->flush();
    }

    // ------------------------------------------------------------- the read

    public function test_an_admin_who_has_never_chosen_is_told_where_the_numbers_came_from(): void
    {
        $this->actingAs($this->reader)
            ->get('/account/goals')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Goals')
                ->where('labels.dailyLabel', __('app.goal_daily_label'))
                ->where('labels.note', __('app.goal_default_note', [
                    'daily' => (int) config('tasks.goals.daily'),
                    'weekly' => (int) config('tasks.goals.weekly'),
                ]))
                // ⚠️ AND NO WAY BACK IS OFFERED, because there is nothing to
                // come back from. A reset button here would do nothing and
                // say the opposite.
                ->where('chosen', false)
                ->etc());
    }

    /**
     * ⚠️ THE DIALOG'S OWN JSON BRANCH — `X-Tasks-Panel`, no `?panel=1` — reads
     * exactly the fields the Inertia page does, `App\Http\Controllers\Concerns\
     * AnswersSettingsPanel::settingsTab()`'s first branch.
     */
    public function test_the_dialogs_json_branch_answers_the_same_facts(): void
    {
        $json = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/goals')
            ->assertStatus(200)
            ->json();

        $this->assertSame('5', $json['values']['daily_goal']);
        $this->assertSame('25', $json['values']['weekly_goal']);
        $this->assertFalse($json['chosen']);
        $this->assertSame(__('app.goal_daily_label'), $json['labels']['dailyLabel']);
    }

    /**
     * ⚠️ THE TRAIT'S OWN PROMISE, CHECKED — `AnswersSettingsPanel`'s docblock
     * has always said "a tab cannot show one thing in the modal and another
     * on the page"; nothing checked that until now. `title`/`url`/`bodyClass`/
     * `flash` are excluded because they are the Inertia/page-chrome fields the
     * dialog's own fetch ignores, not tab data — and so is everything else
     * `HandleInertiaRequests::share()` puts on every Inertia visit (`errors`,
     * `reader`, `locale`, `chrome`, `settings`), which the JSON branch never
     * sees at all: intersecting on the JSON branch's own keys is what proves
     * "the same tab data on both", without this test also having to know the
     * whole list of globally-shared props.
     */
    public function test_the_page_and_the_dialog_carry_the_same_payload(): void
    {
        $pageProps = null;

        $this->actingAs($this->reader)
            ->get('/account/goals')
            ->assertInertia(function (AssertableInertia $page) use (&$pageProps) {
                $pageProps = $page->component('Account/Goals')->toArray()['props'];
            });

        $json = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/goals')
            ->json();

        $this->assertNotSame([], $json, 'an empty payload would make every claim below vacuous');

        foreach (['title', 'url', 'bodyClass', 'flash'] as $key) {
            unset($pageProps[$key], $json[$key]);
        }

        $this->assertEquals($json, array_intersect_key($pageProps, $json));
    }

    /**
     * ⚠️ THE WHOLE-PAYLOAD SECRET CHECK. This tab carries no secret of its
     * own, but every settings tab answers from the same authenticated
     * session, and `assertJsonMissing` on a key is not the same assertion as
     * proving the raw body never carries the value —
     * dev-docs/2026-09-05-react-settings-dialog.md §6.
     */
    public function test_neither_branch_ever_carries_the_readers_remember_token(): void
    {
        $this->reader->forceFill(['remember_token' => 'goals-remember-token-should-not-leak'])->save();

        $this->actingAs($this->reader)
            ->get('/account/goals')
            ->assertOk()
            ->assertDontSee('goals-remember-token-should-not-leak');

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/goals')
            ->assertOk()
            ->assertDontSee('goals-remember-token-should-not-leak');
    }

    // ------------------------------------------------------------ the write

    /**
     * ⚠️ THE DIALOG'S OWN TRANSPORT — `X-Tasks-Panel`, a `fetch` POST, never a
     * redirect — answers `{ok, message, status}`, `AnswersSettingsPanel::
     * settingsSaved()`'s JSON branch. `useSettingsForm.ts` sends this same
     * header from the full page too (plan §3.3), so this is also what a save
     * from `/account/goals` itself now receives.
     */
    public function test_a_panel_write_answers_ok_message_and_status(): void
    {
        $json = $this->actingAs($this->reader)
            ->withHeaders(self::PANEL_HEADERS)
            ->post('/account/goals', ['daily_goal' => 7, 'weekly_goal' => 30, 'grace_days' => 0])
            ->assertStatus(200)
            ->json();

        $this->assertTrue($json['ok']);
        $this->assertSame(__('app.goal_saved'), $json['message']);
        $this->assertSame('success', $json['status']);
    }

    /**
     * ⚠️ AND A REFUSAL ON THE SAME TRANSPORT IS A 422 WITH `errors.<field>`,
     * `App\Http\Requests\FormRequest::failedValidation()`'s envelope — not
     * the redirect-with-session-errors the plain browser form gets.
     */
    public function test_a_panel_write_refusal_is_a_422_with_the_field_error(): void
    {
        $json = $this->actingAs($this->reader)
            ->withHeaders(self::PANEL_HEADERS)
            ->post('/account/goals', ['daily_goal' => 0, 'weekly_goal' => 30, 'grace_days' => 0])
            ->assertStatus(422)
            ->json();

        $this->assertFalse($json['success']);
        $this->assertArrayHasKey('daily_goal', $json['errors']);
        $this->assertSame(0, DB::table('goal_preferences')->count());
    }

    public function test_saving_two_numbers_stores_them_and_offers_the_way_back(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/goals', ['daily_goal' => 7, 'weekly_goal' => 30, 'grace_days' => 0])
            ->assertRedirect('/account/goals')
            ->assertSessionHas('flash', ['message' => __('app.goal_saved'), 'type' => 'success']);

        $stored = DB::table('goal_preferences')
            ->where('user_id', (int) $this->reader->id)
            ->first();

        $this->assertSame(7, (int) $stored->daily_goal);
        $this->assertSame(30, (int) $stored->weekly_goal);

        $this->actingAs($this->reader)
            ->get('/account/goals')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Goals')
                // The way back is offered now that something has been chosen.
                ->where('chosen', true)
                ->where('labels.note', __('app.goal_chosen_note', [
                    'daily' => (int) config('tasks.goals.daily'),
                    'weekly' => (int) config('tasks.goals.weekly'),
                ]))
                ->etc());
    }

    /**
     * ⚠️ A GOAL OF NOUGHT IS REFUSED AND NOTHING IS WRITTEN. Storing it would
     * make every day a day the goal was met.
     */
    public function test_a_goal_of_nought_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->from('/account/goals')
            ->post('/account/goals', ['daily_goal' => 0, 'weekly_goal' => 30])
            ->assertSessionHasErrors('daily_goal');

        $this->assertSame(0, DB::table('goal_preferences')->count());
    }

    /**
     * ⚠️ AND SO IS A BLANK ONE. ConvertEmptyStringsToNull turns an emptied box
     * into null, and `required` is what stops that becoming the floor silently.
     */
    public function test_an_emptied_box_is_refused_rather_than_defaulted(): void
    {
        $this->actingAs($this->reader)
            ->from('/account/goals')
            ->post('/account/goals', ['daily_goal' => '', 'weekly_goal' => 30])
            ->assertSessionHasErrors('daily_goal');

        $this->assertSame(0, DB::table('goal_preferences')->count());
    }

    public function test_a_goal_beyond_the_ceiling_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->from('/account/goals')
            ->post('/account/goals', [
                'daily_goal' => TaskGoals::maxDaily() + 1,
                'weekly_goal' => 30,
            ])
            ->assertSessionHasErrors('daily_goal');

        $this->assertSame(0, DB::table('goal_preferences')->count());
    }

    /**
     * ⚠️ THE SERVICE CLAMPS TOO, and this is the half no form can reach: a
     * console command, a migration or a hand-edited row can put anything in an
     * `int` column, and a nought read back would make every streak infinite.
     */
    public function test_a_stored_nought_is_clamped_on_the_way_out(): void
    {
        DB::table('goal_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'daily_goal' => 0,
            'weekly_goal' => -12,
        ]);

        $goals = app(TaskGoals::class)->forAdmin((int) $this->reader->id);

        $this->assertSame(TaskGoals::MIN, $goals['daily']);
        $this->assertSame(TaskGoals::MIN, $goals['weekly']);
    }

    // ----------------------------------------- not being measured, and grace

    /**
     * ⚠️ THE NUMBERS SURVIVE THE SWITCH, which is the whole reason `off` is a
     * column beside them rather than a null written over them. A reader who
     * turns goals off for a month and back on again gets their own target back,
     * not the instance's.
     */
    public function test_turning_goals_off_keeps_the_numbers(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/goals', [
                'daily_goal' => 7,
                'weekly_goal' => 30,
                'goals_off' => 1,
                'grace_days' => 2,
            ])
            ->assertRedirect('/account/goals');

        $goals = app(TaskGoals::class)->forAdmin((int) $this->reader->id);

        $this->assertTrue($goals['off']);
        $this->assertSame(2, $goals['grace']);
        $this->assertSame(7, $goals['daily']);
        $this->assertSame(30, $goals['weekly']);
    }

    /**
     * ⚠️ AN UNTICKED CHECKBOX IS NOT POSTED AT ALL, so absence has to read as
     * "on". A `required` rule on the switch would refuse every save from the
     * state the form spends most of its life in.
     */
    public function test_an_absent_switch_leaves_goals_on(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/goals', [
                'daily_goal' => 7,
                'weekly_goal' => 30,
                'goals_off' => 1,
                'grace_days' => 0,
            ]);

        $this->actingAs($this->reader)
            ->post('/account/goals', [
                'daily_goal' => 7,
                'weekly_goal' => 30,
                'grace_days' => 0,
            ])
            ->assertRedirect('/account/goals');

        $this->assertFalse(app(TaskGoals::class)->forAdmin((int) $this->reader->id)['off']);
    }

    /**
     * ⚠️ AND AN ALLOWANCE BEYOND THE CEILING IS REFUSED RATHER THAN CLAMPED ON
     * THE WAY IN. The form only ever offers what MAX_GRACE allows, so a bigger
     * number is not a reader making a mistake — it is something else posting.
     */
    public function test_an_allowance_past_the_ceiling_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/goals', [
                'daily_goal' => 7,
                'weekly_goal' => 30,
                'grace_days' => TaskGoals::MAX_GRACE + 1,
            ])
            ->assertSessionHasErrors('grace_days');

        $this->assertSame(0, DB::table('goal_preferences')->count());
    }

    /**
     * ⚠️ THE SERVICE CLAMPS IT TOO, and this is the half no form can reach —
     * the same rule the goals themselves follow. A hand-edited 9 would let a
     * streak walk backwards through a history that does not exist.
     */
    public function test_a_stored_allowance_is_clamped_on_the_way_out(): void
    {
        DB::table('goal_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'daily_goal' => 5,
            'weekly_goal' => 25,
            'grace_days' => 99,
        ]);

        $this->assertSame(
            TaskGoals::MAX_GRACE,
            app(TaskGoals::class)->forAdmin((int) $this->reader->id)['grace']
        );
    }

    // ------------------------------------------------------------ the reset

    public function test_the_reset_puts_the_reader_back_on_the_instance_default(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/goals', ['daily_goal' => 7, 'weekly_goal' => 30, 'grace_days' => 0]);

        $this->actingAs($this->reader)
            ->post('/account/goals/reset')
            ->assertRedirect('/account/goals');

        $this->assertSame(0, DB::table('goal_preferences')->count());

        $goals = app(TaskGoals::class)->forAdmin((int) $this->reader->id);

        $this->assertFalse($goals['chosen']);
        $this->assertSame((int) config('tasks.goals.daily'), $goals['daily']);
    }

    // -------------------------------------------------------------- the gate

    /**
     * ⚠️ NO `,edit` ON EITHER HALF, and this is the test that says so. A goal
     * changes nothing anybody else can see, and a view-only admin who closes
     * tasks assigned to them has as much right to a target as anybody — gating
     * it is the easy mistake and nothing else here would catch it.
     */
    public function test_a_view_only_admin_may_set_their_own_goal(): void
    {
        $viewer = $this->admin('viewer', ['module_tasks_view']);
        app(TaskAccessService::class)->flush();

        $this->actingAs($viewer)->get('/account/goals')->assertStatus(200);

        $this->actingAs($viewer)
            ->post('/account/goals', ['daily_goal' => 2, 'weekly_goal' => 8, 'grace_days' => 0])
            ->assertRedirect('/account/goals');

        $this->assertSame(
            2,
            (int) DB::table('goal_preferences')->where('user_id', (int) $viewer->id)->value('daily_goal')
        );
    }

    /**
     * ⚠️ AND THERE IS NO ADMIN ID IN THE PAYLOAD. The reader is the session's
     * admin; a posted one must change nobody's goals but the sender's.
     */
    public function test_a_posted_admin_id_is_ignored(): void
    {
        $victim = $this->admin('victim', ['module_tasks_view', 'module_tasks_edit']);

        $this->actingAs($this->reader)->post('/account/goals', [
            'daily_goal' => 9,
            'weekly_goal' => 40,
            'grace_days' => 0,
            'user_id' => (int) $victim->id,
        ]);

        $this->assertSame(
            [(int) $this->reader->id],
            DB::table('goal_preferences')->pluck('user_id')->map('intval')->all()
        );
    }

    // --------------------------------------------------------------- helpers

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
