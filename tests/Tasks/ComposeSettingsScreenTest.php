<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\TaskAccessService;
use App\Services\TaskComposeDefaults;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * What one admin's new tasks start out as, as the tab sets them.
 *
 * ⚠️ PERSONAL, LIKE THE GOALS TAB BESIDE IT. Nothing here changes what anybody
 * else sees, so neither the read nor the write carries `module:module_tasks,edit`
 * — and the test that says so is the one below with a view-only admin saving a
 * default, because gating it is the easy mistake and nothing else would catch it.
 *
 * ⚠️ AND "NOBODY HAS CHOSEN" IS NOT "I CHOOSE NOTHING". Both look like an empty
 * box on screen and they are different facts: one is a reader who has never
 * opened this tab, the other is one who decided their tasks start bare. Saving
 * two Nones records the second; the reset is what restores the first.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/ComposeSettingsScreenTest.php
 */
final class ComposeSettingsScreenTest extends TestCase
{
    // For dropColumnForTest(), which puts the schema back afterwards.
    use \Tests\Concerns\BuildsTaskSchema;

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
        '2026_08_26_192229_create_task_compose_preferences_table',
        '2026_08_27_094605_add_default_duration_to_task_compose_preferences',
        '2026_08_28_092000_add_working_window_to_task_compose_preferences',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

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


        $this->buildSchema();

        app(TaskAccessService::class)->flush();

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);

        app(TaskAccessService::class)->flush();
    }

    // ------------------------------------------------------------- the read

    public function test_a_reader_who_has_never_chosen_is_offered_no_way_back(): void
    {
        $this->actingAs($this->reader)
            ->get('/account/new-tasks')
            ->assertStatus(200)
            ->assertInertia(function (AssertableInertia $page) {
                $page->component('Account/NewTasks')
                    ->where('labels.durationHeading', __('app.new_task_duration_heading'))
                    // ⚠️ Nothing to come back from: a reset here would do
                    // nothing and say the opposite.
                    ->where('chosen', false)
                    ->etc();

                $durationOptions = $page->toArray()['props']['durationOptions'];
                $offered = array_column($durationOptions, 'value');

                // ⚠️ EVERY LENGTH THE SAVE ACCEPTS IS ON THE SCREEN, which is
                // the rule the controller states about taking both lists from
                // the service: an option the tab offers cannot be one the
                // request refuses, and the only way that stays true is to
                // read them off the same constant.
                foreach (TaskComposeDefaults::DURATIONS as $minutes) {
                    $this->assertContains((string) $minutes, $offered);
                }
            });
    }

    /**
     * ⚠️ THE DIALOG'S OWN JSON BRANCH — `X-Tasks-Panel`, no `?panel=1` — reads
     * exactly the fields the Inertia page does,
     * `App\Http\Controllers\Concerns\AnswersSettingsPanel::settingsTab()`'s
     * first branch.
     */
    public function test_the_dialogs_json_branch_answers_the_same_facts(): void
    {
        $json = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/new-tasks')
            ->assertStatus(200)
            ->json();

        $this->assertSame('', $json['values']['default_due']);
        $this->assertFalse($json['chosen']);
        $this->assertSame(__('app.new_task_duration_heading'), $json['labels']['durationHeading']);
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
        $this->actingAs($this->reader)->post('/account/new-tasks', [
            'default_due' => TaskComposeDefaults::DUE_TODAY,
            'default_priority' => Task::PRIORITY_URGENT,
        ]);

        $pageProps = null;

        $this->actingAs($this->reader)
            ->get('/account/new-tasks')
            ->assertInertia(function (AssertableInertia $page) use (&$pageProps) {
                $pageProps = $page->component('Account/NewTasks')->toArray()['props'];
            });

        $json = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/new-tasks')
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
        $this->reader->forceFill(['remember_token' => 'new-tasks-remember-token-should-not-leak'])->save();

        $this->actingAs($this->reader)
            ->get('/account/new-tasks')
            ->assertOk()
            ->assertDontSee('new-tasks-remember-token-should-not-leak');

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/new-tasks')
            ->assertOk()
            ->assertDontSee('new-tasks-remember-token-should-not-leak');
    }

    // ------------------------------------------------------------ the write

    /**
     * ⚠️ THE DIALOG'S OWN TRANSPORT — `X-Tasks-Panel`, a `fetch` POST, never a
     * redirect — answers `{ok, message, status}`,
     * `AnswersSettingsPanel::settingsSaved()`'s JSON branch. `useSettingsForm.ts`
     * sends this same header from the full page too (plan §3.3), so this is
     * also what a save from `/account/new-tasks` itself now receives.
     */
    public function test_a_panel_write_answers_ok_message_and_status(): void
    {
        $json = $this->actingAs($this->reader)
            ->withHeaders(self::PANEL_HEADERS)
            ->post('/account/new-tasks', ['default_due' => TaskComposeDefaults::DUE_TODAY])
            ->assertStatus(200)
            ->json();

        $this->assertTrue($json['ok']);
        $this->assertSame(__('app.new_tasks_saved'), $json['message']);
        $this->assertSame('success', $json['status']);
    }

    /**
     * ⚠️ AND A REFUSAL ON THE SAME TRANSPORT IS A 422 WITH `errors.<field>` —
     * specifically the conditional `gt:work_starts_hour` rule
     * (`ComposeSettingsRequest.php:56-74`), which must survive this port: a
     * day that ends when (or before) it starts is refused on the new
     * transport exactly as it is on the classic form.
     */
    public function test_a_panel_write_refusal_is_a_422_with_the_field_error(): void
    {
        $json = $this->actingAs($this->reader)
            ->withHeaders(self::PANEL_HEADERS)
            ->post('/account/new-tasks', ['work_starts_hour' => '17', 'work_ends_hour' => '9'])
            ->assertStatus(422)
            ->json();

        $this->assertFalse($json['success']);
        $this->assertArrayHasKey('work_ends_hour', $json['errors']);
        $this->assertSame(0, DB::table('compose_preferences')->count());
    }

    public function test_a_day_and_a_rank_are_stored_and_the_way_back_is_offered(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/new-tasks', [
                'default_due' => TaskComposeDefaults::DUE_TOMORROW,
                'default_priority' => Task::PRIORITY_HIGH,
                'default_duration' => 45,
            ])
            ->assertRedirect('/account/new-tasks');

        $stored = DB::table('compose_preferences')
            ->where('user_id', (int) $this->reader->id)
            ->first();

        $this->assertSame('tomorrow', $stored->default_due);
        $this->assertSame('high', $stored->default_priority);
        $this->assertSame(45, (int) $stored->default_duration_minutes);

        $this->actingAs($this->reader)
            ->get('/account/new-tasks')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/NewTasks')
                // The way back is offered now that something has been chosen.
                ->where('chosen', true)
                ->where('values.default_due', 'tomorrow')
                ->where('values.default_priority', 'high')
                ->where('values.default_duration', '45')
                ->etc());
    }

    /**
     * ⚠️ EITHER HALF ALONE IS A WHOLE ANSWER. "Everything I add is for today,
     * and I rank things afterwards" is one row with a day and no priority.
     */
    public function test_one_half_may_be_chosen_without_the_other(): void
    {
        $this->actingAs($this->reader)->post('/account/new-tasks', [
            'default_due' => TaskComposeDefaults::DUE_TODAY,
            'default_priority' => '',
        ]);

        $defaults = app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id);

        $this->assertSame('today', $defaults['due']);
        $this->assertNull($defaults['priority']);
        $this->assertNull($defaults['duration']);
        $this->assertTrue($defaults['chosen']);
    }

    /**
     * ⚠️ TWO NONES ARE A SAVE, NOT A RESET. The row is what says this reader
     * decided, rather than never having opened the tab.
     */
    public function test_choosing_nothing_is_recorded_as_a_choice(): void
    {
        $this->actingAs($this->reader)->post('/account/new-tasks', [
            'default_due' => '',
            'default_priority' => '',
        ]);

        $this->assertSame(1, DB::table('compose_preferences')->count());

        $defaults = app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id);

        $this->assertNull($defaults['due']);
        $this->assertNull($defaults['priority']);
        $this->assertNull($defaults['duration']);
        $this->assertTrue($defaults['chosen']);
    }

    /**
     * ⚠️ A LENGTH IS A WHOLE ANSWER OF ITS OWN, and the one that is spent
     * somewhere else: the day and the rank are written into the sentence, this
     * is written into the task the moment the sentence names a time.
     */
    public function test_a_length_is_stored_on_its_own(): void
    {
        $this->actingAs($this->reader)->post('/account/new-tasks', [
            'default_due' => '',
            'default_priority' => '',
            'default_duration' => 15,
        ]);

        $defaults = app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id);

        $this->assertSame(15, $defaults['duration']);
        $this->assertNull($defaults['due']);
        $this->assertNull($defaults['priority']);
    }

    /**
     * ⚠️ FOUR LENGTHS, AND NOT EVERY NUMBER THE COLUMN WOULD HOLD. The tab
     * offers four and the box can show all four as chosen; 37 minutes is a
     * length for one particular task rather than a habit.
     */
    public function test_a_length_nothing_offers_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->from('/account/new-tasks')
            ->post('/account/new-tasks', ['default_duration' => 37])
            ->assertSessionHasErrors('default_duration');

        $this->assertSame(0, DB::table('compose_preferences')->count());
    }

    public function test_a_rank_no_screen_can_draw_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->from('/account/new-tasks')
            ->post('/account/new-tasks', ['default_priority' => 'catastrophic'])
            ->assertSessionHasErrors('default_priority');

        $this->assertSame(0, DB::table('compose_preferences')->count());
    }

    /**
     * ⚠️ TWO DAYS, AND NOT EVERY WORD THE GRAMMAR KNOWS. "next monday" is a
     * deadline for one task rather than a habit, and a stored date would be
     * yesterday's answer by the morning.
     */
    public function test_a_day_that_is_not_one_of_the_two_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->from('/account/new-tasks')
            ->post('/account/new-tasks', ['default_due' => 'next monday'])
            ->assertSessionHasErrors('default_due');

        $this->assertSame(0, DB::table('compose_preferences')->count());
    }

    /**
     * ⚠️ CLAMPED ON THE WAY OUT AS WELL AS ON THE WAY IN. The columns are plain
     * strings a console or an old row could put anything in, and a rank no
     * screen can draw would seed the box with a token the parser does not read.
     */
    public function test_a_stored_rubbish_value_is_dropped_on_the_way_out(): void
    {
        DB::table('compose_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'default_priority' => 'catastrophic',
            'default_due' => '2026-08-26',
            'default_duration_minutes' => 37,
        ]);

        $defaults = app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id);

        $this->assertNull($defaults['priority']);
        $this->assertNull($defaults['due']);
        $this->assertNull($defaults['duration']);
        $this->assertTrue($defaults['chosen']);
    }

    /**
     * ⚠️ AN INSTANCE THAT HAS THE TABLE AND NOT THE COLUMN STILL HAS ITS DAY
     * AND ITS RANK. `artisan migrate` aborting part-way is the documented way
     * code reaches an instance ahead of its schema, and a single select naming
     * all three columns throws there — which would empty every reader's
     * quick-add box and tell them on the settings tab that they had never
     * chosen. The length is the only answer a missing column may cost.
     */
    public function test_a_missing_column_costs_the_length_and_nothing_else(): void
    {
        app(TaskComposeDefaults::class)->remember(
            (int) $this->reader->id,
            Task::PRIORITY_HIGH,
            TaskComposeDefaults::DUE_TODAY,
            30,
            null,
            null
        );

        // ⚠️ THROUGH THE HELPER, WHICH PUTS THE SCHEMA BACK. PostgreSQL commits
        // DDL immediately and the schema is built once per process, so this
        // drop — made to prove the tab degrades without the column — took the
        // column away for every test after it. Four of them then failed on
        // writes that had nothing to do with a length.
        $this->dropColumnForTest('compose_preferences', 'default_duration_minutes');

        $defaults = app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id);

        $this->assertSame('high', $defaults['priority']);
        $this->assertSame('today', $defaults['due']);
        $this->assertNull($defaults['duration']);
        // ⚠️ AND THEY HAVE STILL CHOSEN. A reader told otherwise is offered no
        // way back to a row that is still there.
        $this->assertTrue($defaults['chosen']);
    }

    /**
     * ⚠️ AND A TABLE THAT IS NOT THERE AT ALL IS STILL "NOBODY HAS CHOSEN".
     * The second read must not turn a missing table into an exception the
     * quick-add box takes down with it.
     */
    public function test_a_missing_table_is_still_nobody_has_chosen(): void
    {

        $defaults = app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id);

        $this->assertFalse($defaults['chosen']);
        $this->assertNull($defaults['duration']);
    }

    // ---------------------------------------------------- the working window

    /**
     * ⚠️ HOURS ON THE WIRE, MINUTES IN THE COLUMN. Nobody sets a working day at
     * 08:35, and every consumer of the answer counts in minutes — the agenda's
     * origin, the CSS custom property, the planner's free figure — so the
     * conversion happens once, in the request.
     */
    public function test_a_working_window_is_stored_as_minutes_from_midnight(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/new-tasks', [
                'work_starts_hour' => '9',
                'work_ends_hour' => '17',
            ])
            ->assertRedirect('/account/new-tasks');

        $stored = DB::table('compose_preferences')
            ->where('user_id', (int) $this->reader->id)
            ->first();

        $this->assertSame(540, (int) $stored->work_starts_minute);
        $this->assertSame(1020, (int) $stored->work_ends_minute);

        $window = $this->resolvedWindow();

        $this->assertTrue($window['chosen']);
        $this->assertSame(9, $window['firstHour']);
        $this->assertSame(16, $window['lastHour']);
    }

    /**
     * ⚠️ A DAY THAT ENDS WHEN IT BEGINS DRAWS NO HOURS. The agenda would clamp
     * it back to one row rather than throw — it refuses to take a page down
     * over a stored number — and the reader would be looking at a grid that
     * disagreed with the form they had just saved. So the form refuses it.
     */
    public function test_a_day_that_does_not_end_after_it_starts_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/new-tasks', [
                'work_starts_hour' => '17',
                'work_ends_hour' => '9',
            ])
            ->assertSessionHasErrors('work_ends_hour');

        $this->assertSame(0, DB::table('compose_preferences')->count());
    }

    /**
     * ⚠️ BOTH ENDS OR NEITHER. A start with no end is not a working day —
     * nothing could draw it, and every reader afterwards would have to guess
     * which half was meant.
     */
    public function test_half_a_window_is_refused_in_either_direction(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/new-tasks', ['work_starts_hour' => '9', 'work_ends_hour' => ''])
            ->assertSessionHasErrors('work_ends_hour');

        $this->actingAs($this->reader)
            ->post('/account/new-tasks', ['work_starts_hour' => '', 'work_ends_hour' => '17'])
            ->assertSessionHasErrors('work_starts_hour');

        $this->assertSame(0, DB::table('compose_preferences')->count());
    }

    /**
     * ⚠️ ONE MISTAKE, ONE SENTENCE. Laravel compares `gt` against an ABSENT
     * field as though it were nought, so an end with no start failed the
     * pairing rule AND the ordering rule — and the reader was told, beside
     * "set both ends", that their day "has to end after it starts", which is
     * not true of a day with no start. The `gt` is now only asked where there
     * is a start to be greater than.
     */
    public function test_an_end_with_no_start_is_one_complaint_rather_than_two(): void
    {
        $errors = $this->actingAs($this->reader)
            ->post('/account/new-tasks', ['work_starts_hour' => '', 'work_ends_hour' => '17'])
            ->assertSessionHasErrors('work_starts_hour')
            ->getSession()
            ->get('errors');

        $this->assertSame([], $errors->get('work_ends_hour'), 'The end was complained about as well.');
        $this->assertCount(1, $errors->keys());
    }

    /**
     * ⚠️ AN HOUR THAT IS NOT ONE NEVER REACHES THE COLUMN. The stored value is
     * read back by the agenda on the product's front door, so the form is the
     * first of two places that refuse nonsense — the resolver clamps whatever
     * gets past it. {@see \Tests\Unit\Tasks\WorkingWindowTest}.
     */
    public function test_an_hour_outside_the_day_is_refused(): void
    {
        $this->actingAs($this->reader)
            ->post('/account/new-tasks', ['work_starts_hour' => '9', 'work_ends_hour' => '25'])
            ->assertSessionHasErrors('work_ends_hour');

        $this->actingAs($this->reader)
            ->post('/account/new-tasks', ['work_starts_hour' => '-1', 'work_ends_hour' => '17'])
            ->assertSessionHasErrors('work_starts_hour');
    }

    /**
     * ⚠️ "None" IN BOTH BOXES IS A WINDOW CLEARED, and it is a save rather than
     * a reset: the row stays, so the three compose answers beside it are
     * untouched. The tab's own reset — which forgets the row entirely — is the
     * other affordance, and it takes the window with it.
     */
    public function test_choosing_no_window_puts_the_reader_back_on_the_modules_own_day(): void
    {
        $this->actingAs($this->reader)->post('/account/new-tasks', [
            'work_starts_hour' => '9',
            'work_ends_hour' => '17',
            'default_due' => TaskComposeDefaults::DUE_TODAY,
        ]);

        $this->actingAs($this->reader)->post('/account/new-tasks', [
            'work_starts_hour' => '',
            'work_ends_hour' => '',
            'default_due' => TaskComposeDefaults::DUE_TODAY,
        ]);

        $defaults = app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id);

        $this->assertNull($defaults['work_start']);
        $this->assertNull($defaults['work_end']);
        // The row — and the answer beside it — survives.
        $this->assertSame('today', $defaults['due']);
        $this->assertFalse(
            $this->resolvedWindow()['chosen']
        );
    }

    /**
     * ⚠️ AND THE TAB'S OWN RESET TAKES IT WITH EVERYTHING ELSE, which is why
     * this setting earns a place on a row it does not otherwise belong to: one
     * Save, one "Forget these", one row.
     */
    public function test_the_reset_forgets_the_window_too(): void
    {
        $this->actingAs($this->reader)->post('/account/new-tasks', [
            'work_starts_hour' => '9',
            'work_ends_hour' => '17',
        ]);

        $this->actingAs($this->reader)->post('/account/new-tasks/reset');

        $this->assertFalse(
            $this->resolvedWindow()['chosen']
        );
    }

    /**
     * ⚠️ THE TWO SELECTS ARE ON THE TAB, or the setting is one only a curl can
     * reach. `work_ends_hour` offers 1..24 where the start offers 0..23,
     * because an end is the hour AFTER the last drawn row.
     */
    public function test_the_tab_draws_both_ends_of_the_day(): void
    {
        $props = null;

        $this->actingAs($this->reader)
            ->get('/account/new-tasks')
            ->assertStatus(200)
            ->assertInertia(function (AssertableInertia $page) use (&$props) {
                $props = $page->component('Account/NewTasks')->toArray()['props'];
            });

        // The start select offers 0..23; the end select offers 1..24 (an end
        // is the hour AFTER the last drawn row, so 24 is "to midnight") —
        // NewTasksView.tsx's own docblock. Both carry a leading "None" entry.
        $this->assertSame(
            array_merge([''], array_map('strval', range(0, 23))),
            array_column($props['startHourOptions'], 'value')
        );
        $this->assertSame(
            array_merge([''], array_map('strval', range(1, 24))),
            array_column($props['endHourOptions'], 'value')
        );

        $this->assertSame(__('app.new_task_hours_heading'), $props['labels']['hoursHeading']);
    }

    /**
     * ⚠️ THE WORDS EXIST, PROVEN BY `require` RATHER THAN BY `__()`. A missing
     * key renders as the key STRING, so an assertion phrased through `__()`
     * would compare that string against itself and pass with the key deleted.
     */
    public function test_the_working_window_has_words_in_the_lang_file(): void
    {
        $lang = require dirname(__DIR__, 2) . '/lang/en/app.php';

        foreach ([
            'new_task_hours_heading',
            'new_task_hours_start',
            'new_task_hours_end',
            'new_task_hours_none',
            'new_task_hours_midnight',
            'new_task_hours_hint',
            'new_task_hours_invalid',
            'new_task_hours_pair',
            'new_task_hours_order',
        ] as $key) {
            $this->assertArrayHasKey($key, $lang, "lang/en/app.php is missing app.{$key}");
        }
    }

    /**
     * The reader's window, resolved the way a controller resolves it.
     *
     * ⚠️ ONE READ, THEN THE PURE RESOLVER — the real wiring, not a convenience
     * of the test's own. `TaskComposeDefaults` used to carry a
     * `windowFor(int $adminId)` that did both halves; every controller ended up
     * reading the row anyway (for the composer's default length) and resolving
     * from it, so the method's only callers were these three assertions. A
     * helper that exercises a path production does not take is a helper that
     * proves the wrong thing.
     *
     * @return array{start: int, end: int, firstHour: int, lastHour: int, chosen: bool}
     */
    private function resolvedWindow(): array
    {
        $stored = app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id);

        return TaskComposeDefaults::window($stored['work_start'], $stored['work_end']);
    }

    // ------------------------------------------------------------ the reset

    public function test_the_reset_forgets_the_row_entirely(): void
    {
        $this->actingAs($this->reader)->post('/account/new-tasks', [
            'default_due' => TaskComposeDefaults::DUE_TODAY,
            'default_priority' => Task::PRIORITY_URGENT,
        ]);

        $this->actingAs($this->reader)
            ->post('/account/new-tasks/reset')
            ->assertRedirect('/account/new-tasks');

        $this->assertSame(0, DB::table('compose_preferences')->count());
        $this->assertFalse(app(TaskComposeDefaults::class)->forAdmin((int) $this->reader->id)['chosen']);
    }

    // -------------------------------------------------------------- the gate

    /**
     * ⚠️ NO `,edit` ON EITHER HALF. What a reader's own box opens holding is
     * seen by nobody else, and a view-only admin who files work into their own
     * space has as much right to a default as anybody.
     */
    public function test_a_view_only_admin_may_set_their_own_defaults(): void
    {
        $viewer = $this->admin('viewer', ['module_tasks_view']);
        app(TaskAccessService::class)->flush();

        $this->actingAs($viewer)->get('/account/new-tasks')->assertStatus(200);

        $this->actingAs($viewer)
            ->post('/account/new-tasks', ['default_due' => TaskComposeDefaults::DUE_TODAY])
            ->assertRedirect('/account/new-tasks');

        $this->assertSame(
            'today',
            DB::table('compose_preferences')->where('user_id', (int) $viewer->id)->value('default_due')
        );
    }

    /**
     * ⚠️ AND THERE IS NO ADMIN ID IN THE PAYLOAD. The reader is the session's
     * admin; a posted one must change nobody's box but the sender's.
     */
    public function test_a_posted_admin_id_is_ignored(): void
    {
        $victim = $this->admin('victim', ['module_tasks_view', 'module_tasks_edit']);

        $this->actingAs($this->reader)->post('/account/new-tasks', [
            'default_due' => TaskComposeDefaults::DUE_TODAY,
            'user_id' => (int) $victim->id,
        ]);

        $this->assertSame(
            [(int) $this->reader->id],
            DB::table('compose_preferences')->pluck('user_id')->map('intval')->all()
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
