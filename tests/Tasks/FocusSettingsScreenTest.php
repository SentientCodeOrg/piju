<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\FocusTimerPreferences;
use App\Services\TaskAccessService;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The focus timer's own run length, break length and the switch that decides
 * whether a completed run is logged as time worked, as the tab sets them.
 *
 * ⚠️ NO DEDICATED SCREEN TEST EXISTED FOR THIS TAB BEFORE THIS FILE — a real
 * gap `dev-docs/2026-09-05-react-settings-dialog.md` §5 names for batch 5 to
 * close, in the shape of `GoalSettingsScreenTest`.
 *
 * ⚠️ PERSONAL, LIKE GOALS AND NEW TASKS AND UNLIKE REMINDERS. Nothing here
 * changes what anybody else sees, so neither the read nor the write carries
 * `module:module_tasks,edit` — and the test that says so is the one below
 * with a view-only admin saving their own timer.
 *
 * ⚠️ AND THE RETURN IS READ. `FocusTimerPreferences::remember()`/`forget()`
 * catch their own exception and answer false — a table missing on a
 * half-migrated instance, a write that lost a race — and the controller
 * flashes error rather than success when that happens; this matters more for
 * `log_time` than for the two numbers, `FocusSettingsController::update()`'s
 * own docblock: a reader told a countdown stopped filing claims when it did
 * not is worse off than one told a number failed to save.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/FocusSettingsScreenTest.php
 */
final class FocusSettingsScreenTest extends TestCase
{
    // For dropColumnForTest(), which puts the schema back afterwards.
    use \Tests\Concerns\BuildsTaskSchema;

    /**
     * ⚠️ BOTH HEADERS, MATCHING `useSettingsForm.ts`'S OWN FETCH — see
     * `GoalSettingsScreenTest`'s own docblock on this constant: a write
     * refusal needs `X-Requested-With` too, or `FormRequest::
     * wantsJsonFailure()` takes the classic session-errors redirect instead
     * of answering 422 JSON.
     */
    private const PANEL_HEADERS = ['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'];

    private User $reader;

    protected function setUp(): void
    {
        parent::setUp();

        app(TaskAccessService::class)->flush();

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);

        app(TaskAccessService::class)->flush();
    }

    // ------------------------------------------------------------- the read

    public function test_an_admin_who_has_never_chosen_is_told_where_the_numbers_came_from(): void
    {
        $defaults = FocusTimerPreferences::defaults();

        $this->actingAs($this->reader)
            ->get('/account/focus')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Focus')
                ->where('chosen', false)
                ->where('values.focus_minutes', (string) $defaults['focus'])
                ->where('values.break_minutes', (string) $defaults['break'])
                ->where('values.log_time', false)
                ->where('labels.note', __('app.focus_default_note', ['minutes' => $defaults['focus']]))
                ->etc());
    }

    public function test_the_dialogs_json_branch_answers_the_same_facts(): void
    {
        $defaults = FocusTimerPreferences::defaults();

        $json = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/focus')
            ->assertStatus(200)
            ->json();

        $this->assertSame((string) $defaults['focus'], $json['values']['focus_minutes']);
        $this->assertFalse($json['chosen']);
        $this->assertSame(__('app.focus_settings_run_heading'), $json['labels']['runHeading']);
    }

    /**
     * ⚠️ THE TRAIT'S OWN PROMISE, CHECKED — see
     * `GoalSettingsScreenTest::test_the_page_and_the_dialog_carry_the_same_payload()`'s
     * own docblock for why the comparison intersects on the JSON branch's own
     * keys rather than naming every prop `HandleInertiaRequests::share()`
     * adds to an Inertia visit.
     */
    public function test_the_page_and_the_dialog_carry_the_same_payload(): void
    {
        $this->actingAs($this->reader)->post('/account/focus', ['focus_minutes' => 15, 'break_minutes' => 3]);

        $pageProps = null;

        $this->actingAs($this->reader)
            ->get('/account/focus')
            ->assertInertia(function (AssertableInertia $page) use (&$pageProps) {
                $pageProps = $page->component('Account/Focus')->toArray()['props'];
            });

        $json = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/focus')
            ->json();

        $this->assertNotSame([], $json, 'an empty payload would make every claim below vacuous');

        foreach (['title', 'url', 'bodyClass', 'flash'] as $key) {
            unset($pageProps[$key], $json[$key]);
        }

        $this->assertEquals($json, array_intersect_key($pageProps, $json));
    }

    /**
     * ⚠️ THE WHOLE-PAYLOAD SECRET CHECK. This tab carries no secret of its
     * own, but `assertJsonMissing` on a key is not the same assertion as
     * proving the raw body never carries the value —
     * dev-docs/2026-09-05-react-settings-dialog.md §6.
     */
    public function test_neither_branch_ever_carries_the_readers_remember_token(): void
    {
        $this->reader->forceFill(['remember_token' => 'focus-remember-token-should-not-leak'])->save();

        $this->actingAs($this->reader)
            ->get('/account/focus')
            ->assertOk()
            ->assertDontSee('focus-remember-token-should-not-leak');

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/focus')
            ->assertOk()
            ->assertDontSee('focus-remember-token-should-not-leak');
    }

    // ------------------------------------------------------------ the write

    /**
     * ⚠️ THE DIALOG'S OWN TRANSPORT — `X-Tasks-Panel`, a `fetch` POST, never a
     * redirect — answers `{ok, message, status}`,
     * `AnswersSettingsPanel::settingsSaved()`'s JSON branch. `useSettingsForm.ts`
     * sends this same header from the full page too (plan §3.3), so this is
     * also what a save from `/account/focus` itself now receives.
     */
    public function test_a_panel_write_answers_ok_message_and_status(): void
    {
        $json = $this->actingAs($this->reader)
            ->withHeaders(self::PANEL_HEADERS)
            ->post('/account/focus', ['focus_minutes' => 15, 'break_minutes' => 10])
            ->assertStatus(200)
            ->json();

        $this->assertTrue($json['ok']);
        $this->assertSame(__('app.focus_settings_saved'), $json['message']);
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
            ->post('/account/focus', ['focus_minutes' => 1, 'break_minutes' => 5])
            ->assertStatus(422)
            ->json();

        $this->assertFalse($json['success']);
        $this->assertArrayHasKey('focus_minutes', $json['errors']);
        $this->assertSame(0, DB::table('focus_preferences')->count());
    }

    public function test_saving_the_run_and_the_break_stores_them_and_offers_the_way_back(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/focus', ['focus_minutes' => 15, 'break_minutes' => 10])
            ->assertRedirect('/account/focus');

        $stored = DB::table('focus_preferences')
            ->where('user_id', (int) $this->reader->id)
            ->first();

        $this->assertSame(15, (int) $stored->focus_minutes);
        $this->assertSame(10, (int) $stored->break_minutes);
        $this->assertSame(0, (int) $stored->log_time);

        $this->actingAs($this->reader)
            ->get('/account/focus')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Focus')
                ->where('chosen', true)
                ->where('values.focus_minutes', '15')
                ->where('values.break_minutes', '10')
                ->etc());
    }

    /**
     * ⚠️ THE FLOOR IS FIVE. A five-minute run is a real strategy for work
     * somebody has been circling for a week — see `FocusSettingsRequest`'s
     * own docblock — but a run shorter than that never reaches this column.
     */
    public function test_a_run_below_the_floor_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->from('/account/focus')
            ->post('/account/focus', ['focus_minutes' => FocusTimerPreferences::MIN_MINUTES - 1, 'break_minutes' => 5])
            ->assertSessionHasErrors('focus_minutes');

        $this->assertSame(0, DB::table('focus_preferences')->count());
    }

    public function test_a_run_beyond_the_ceiling_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->from('/account/focus')
            ->post('/account/focus', ['focus_minutes' => FocusTimerPreferences::MAX_MINUTES + 1, 'break_minutes' => 5])
            ->assertSessionHasErrors('focus_minutes');

        $this->assertSame(0, DB::table('focus_preferences')->count());
    }

    /**
     * ⚠️ A BREAK OF NOUGHT IS A REAL ANSWER, UNLIKE THE RUN. "No break, just
     * tell me the run is over" is a way of working — `FocusSettingsRequest`'s
     * own docblock — so only the ceiling is tested here, not a floor.
     */
    public function test_a_break_beyond_the_ceiling_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->from('/account/focus')
            ->post('/account/focus', ['focus_minutes' => 25, 'break_minutes' => FocusTimerPreferences::MAX_BREAK + 1])
            ->assertSessionHasErrors('break_minutes');

        $this->assertSame(0, DB::table('focus_preferences')->count());
    }

    // ---------------------------------------------------------- log_time

    public function test_log_time_can_be_turned_on_then_off_again(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/focus', ['focus_minutes' => 25, 'break_minutes' => 5, 'log_time' => 1])
            ->assertRedirect('/account/focus');

        $this->assertTrue(app(FocusTimerPreferences::class)->forAdmin((int) $this->reader->id)['log_time']);

        // ⚠️ AN UNTICKED CHECKBOX IS NOT POSTED AT ALL, so absence has to read
        // as "off" — `FocusSettingsRequest::logsTime()`'s own docblock.
        $this->actingAs($this->reader)
            ->post('/account/focus', ['focus_minutes' => 25, 'break_minutes' => 5])
            ->assertRedirect('/account/focus');

        $this->assertFalse(app(FocusTimerPreferences::class)->forAdmin((int) $this->reader->id)['log_time']);
    }

    // ------------------------------------------------------------ the reset

    public function test_the_reset_puts_the_reader_back_on_the_instance_default(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/focus', ['focus_minutes' => 15, 'break_minutes' => 10, 'log_time' => 1]);

        $this->actingAs($this->reader)
            ->post('/account/focus/reset')
            ->assertRedirect('/account/focus');

        $this->assertSame(0, DB::table('focus_preferences')->count());

        $timer = app(FocusTimerPreferences::class)->forAdmin((int) $this->reader->id);

        $this->assertFalse($timer['chosen']);
        $this->assertSame(FocusTimerPreferences::defaults()['focus'], $timer['focus']);
    }

    // -------------------------------------------------------------- the gate

    /**
     * ⚠️ NO `,edit` ON EITHER HALF, and this is the test that says so — the
     * rule `GoalSettingsScreenTest` states for its own two numbers. Nothing
     * here changes anything anybody else can see.
     */
    public function test_a_view_only_admin_may_set_their_own_timer(): void
    {
        $viewer = $this->admin('viewer', ['module_tasks_view']);
        app(TaskAccessService::class)->flush();

        $this->actingAs($viewer)->get('/account/focus')->assertStatus(200);

        $this->actingAs($viewer)
            ->post('/account/focus', ['focus_minutes' => 10, 'break_minutes' => 2])
            ->assertRedirect('/account/focus');

        $this->assertSame(
            10,
            (int) DB::table('focus_preferences')->where('user_id', (int) $viewer->id)->value('focus_minutes')
        );
    }

    /**
     * ⚠️ AND THERE IS NO ADMIN ID IN THE PAYLOAD. The reader is the session's
     * admin; a posted one must change nobody's timer but the sender's.
     */
    public function test_a_posted_admin_id_is_ignored(): void
    {
        $victim = $this->admin('victim', ['module_tasks_view', 'module_tasks_edit']);

        $this->actingAs($this->reader)->post('/account/focus', [
            'focus_minutes' => 20,
            'break_minutes' => 5,
            'user_id' => (int) $victim->id,
        ]);

        $this->assertSame(
            [(int) $this->reader->id],
            DB::table('focus_preferences')->pluck('user_id')->map('intval')->all()
        );
    }

    // ---------------------------------------------------- the service return

    /**
     * ⚠️ THE RETURN IS READ. A write that never lands — here, a column the
     * `updateOrInsert` names has been dropped, the documented way an instance
     * ahead of its schema behaves — must flash error, not success, or the
     * reader is told a countdown stopped filing claims when it never did.
     */
    public function test_the_services_boolean_return_is_read_on_a_write_that_never_lands(): void
    {
        $this->dropColumnForTest('focus_preferences', 'focus_minutes');

        $this->actingAs($this->reader)
            ->post('/account/focus', ['focus_minutes' => 20, 'break_minutes' => 5])
            ->assertRedirect('/account/focus');

        $this->actingAs($this->reader)
            ->get('/account/focus')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('flash.type', 'danger')
                ->where('flash.message', __('app.focus_settings_failed'))
                ->etc());
    }

    // --------------------------------------------------------------- helpers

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

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL — see
        // `Tests\Concerns\BuildsTaskSchema::admin()`, which says so at length;
        // there is no module gate here, only the settings tab's own posture.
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
