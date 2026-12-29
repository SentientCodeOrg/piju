<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\Admin\AdminAuthService;
use App\Services\TaskAccessService;
use App\Services\TaskTimeBlockRecurrenceService;
use App\Services\TaskTimeBlockService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * The three recurrence write endpoints, over HTTP.
 *
 * {@see TaskTimeBlockRecurrenceServiceTest} covers the service's own rules —
 * the watermark, the walk, the detach, the purge sweep; this file is only the
 * layer on top of it: routing, the module gate, and the shape of a response.
 *
 * ⚠️ THE POINT OF NO `,edit` IS TESTED HERE, NOT THERE. All three routes are
 * registered without an edit gate, deliberately: a series is personal planning
 * like the five block endpoints beside it, and an admin who may plan a morning
 * may repeat it. `$this->viewer` below holds `module_tasks_view` ALONE and is
 * the actor for every happy path — if any of the three regains `,edit`, those
 * tests are what fails.
 *
 * ⚠️ AND THE DELETE FORK IS TESTED FROM BOTH ENDS. "Just this block" is the
 * existing `POST /tasks/blocks/{block}/delete`, unchanged; "the whole series"
 * is `POST /tasks/block-recurrences/{rule}/delete`. There is no `scope` param
 * on the first — see `TimeBlockRecurrenceController`'s docblock for why — so
 * proving both acts reach the server means calling both routes.
 *
 * ⚠️ AdminAuthService::clearCache() BEFORE EVERY actingAs() SWITCH, the rule
 * `TimeBlockEndpointsTest` states: the service memoises the signed-in admin in
 * a static that actingAs() does not clear, and a file with three admins in it
 * silently answers about an earlier one without this. `postAs()` is the one
 * place it is done.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TimeBlockRecurrenceEndpointsTest.php
 */
final class TimeBlockRecurrenceEndpointsTest extends TestCase
{
    private const TODAY = '2026-09-07';

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_27_235500_create_task_time_blocks_table',
        '2026_08_27_235900_add_client_token_to_task_time_blocks',
        // The two this file is about. The second guards on `task_time_blocks`
        // existing, so the order is load-bearing rather than tidy.
        '2026_08_28_150000_create_task_time_block_recurrences_table',
        '2026_08_28_150500_add_recurrence_id_to_task_time_blocks',
        // Phase A3's third migration — a no-op on a database built from
        // scratch, and listed so that stays true. See the note in
        // TaskTimeBlockRecurrenceServiceTest.
        '2026_08_28_150600_add_detached_to_task_time_blocks',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskTimeBlockService $blocks;

    /** Holds ONLY module_tasks_view. Every happy-path test acts as this admin. */
    private User $viewer;
    private User $otherAdmin;
    /** Holds no module grant at all. */
    private User $outsider;

    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        Carbon::setTestNow(Carbon::parse(self::TODAY . ' 09:00:00'));

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $this->blocks = new TaskTimeBlockService();

        // ⚠️ VIEW ONLY, NOT edit — see the class docblock.
        $this->viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->otherAdmin = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->outsider = $this->admin('outsider', []);
        $this->access->flush();

        $this->spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Delivery',
            'visibility' => 'private',
        ]);

        DB::table('space_members')->insert([
            ['space_id' => $this->spaceId, 'user_id' => (int) $this->viewer->id, 'role' => 'owner'],
        ]);

        $this->access->flush();

        $this->taskId = (int) Task::create([
            'space_id' => $this->spaceId,
            'title' => 'Visible task',
            'priority' => 'medium',
            'position' => 0,
        ])->id;
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    // ------------------------------------------------------------- session

    public function test_a_guest_is_refused_with_401_on_a_json_request(): void
    {
        $block = $this->block((int) $this->viewer->id);

        $response = $this->postJson('/blocks/' . $block . '/repeat', ['frequency' => 'daily']);

        $response->assertStatus(401);
        $this->assertSame(0, DB::table('time_block_recurrences')->count());
    }

    /**
     * ⚠️ THE MODULE GRANT IS GONE, THE OWNER CHECK IS NOT. This was
     * `test_an_admin_without_the_module_grant_is_refused`; what it actually
     * arranges is one person trying to make somebody ELSE'S block repeat, and
     * that is refused by `ownBlockOrFail()` matching the id AND the owner in
     * one query — so a block belonging to another reader and a block that was
     * never there are the same 404, deliberately, because a 403 would confirm
     * the block exists.
     */
    public function test_repeating_somebody_elses_block_is_refused(): void
    {
        $block = $this->block((int) $this->viewer->id);

        $response = $this->postAs($this->outsider, '/blocks/' . $block . '/repeat', ['frequency' => 'daily']);

        $response->assertStatus(404);
        // ⚠️ NO `success: false` HERE, AND THAT IS THE SHAPE OF THIS REFUSAL.
        // It is route-model binding failing to find a block belonging to this
        // reader, so the answer is the framework's own 404 rather than the
        // product's refusal envelope — which is exactly what makes it
        // indistinguishable from a block that never existed.
        $this->assertSame(0, DB::table('time_block_recurrences')->count());
    }

    // ---------------------------------------------------------- repeat

    /**
     * ⚠️ THE POINT OF NO `,edit`. $viewer holds `module_tasks_view` alone. It
     * also pins the response shape: `success` (the key every write in this
     * product answers with, not `ok`) and a `recurrence` carrying the service's
     * own normalisation.
     */
    public function test_a_view_only_admin_can_repeat_a_block(): void
    {
        $block = $this->block((int) $this->viewer->id);

        $response = $this->postAs($this->viewer, '/blocks/' . $block . '/repeat', [
            'frequency' => 'weekly',
            'weekdays' => '1,4',
        ]);

        $response->assertStatus(200);
        $response->assertJson(['success' => true]);
        $this->assertSame('weekly', $response->json('recurrence.frequency'));
        $this->assertSame('1,4', $response->json('recurrence.weekdays'));
        $this->assertSame(1, $response->json('recurrence.interval'));
        $this->assertSame(self::TODAY, $response->json('recurrence.anchor_date'));
        $this->assertSame((int) $this->viewer->id, (int) $response->json('recurrence.user_id'));

        // Materialised at once, so the reader sees the fortnight now rather
        // than tomorrow at 05:45.
        $ruleId = (int) $response->json('recurrence.id');
        $this->assertSame(5, DB::table('time_blocks')->where('recurrence_id', $ruleId)->count());
    }

    /**
     * ⚠️ 404, NEVER 403. A block belonging to somebody else and one that never
     * existed must be indistinguishable — telling them apart would confirm
     * another admin's plan exists.
     */
    public function test_repeating_another_admins_block_is_a_404(): void
    {
        $block = $this->block((int) $this->otherAdmin->id);

        $response = $this->postAs($this->viewer, '/blocks/' . $block . '/repeat', ['frequency' => 'daily']);

        $response->assertStatus(404);
        $this->assertSame(0, DB::table('time_block_recurrences')->count());
    }

    public function test_repeating_a_block_that_does_not_exist_is_the_same_404(): void
    {
        $response = $this->postAs($this->viewer, '/blocks/987654/repeat', ['frequency' => 'daily']);

        $response->assertStatus(404);
    }

    /**
     * The service's own sentence, in the reader's own language, straight into
     * the 422's `error` field — which is what makes these UI strings rather
     * than log lines.
     */
    public function test_an_unknown_frequency_is_a_422_carrying_the_services_sentence(): void
    {
        $block = $this->block((int) $this->viewer->id);

        $response = $this->postAs($this->viewer, '/blocks/' . $block . '/repeat', [
            'frequency' => 'fortnightly',
        ]);

        $response->assertStatus(422);
        $response->assertJson(['success' => false]);
        $this->assertSame(
            __('app.time_block_recur_err_frequency', ['list' => 'daily, weekly, monthly, yearly']),
            $response->json('error')
        );
        $this->assertSame(0, DB::table('time_block_recurrences')->count());
    }

    public function test_weekdays_on_a_monthly_repeat_are_a_422(): void
    {
        $block = $this->block((int) $this->viewer->id);

        $response = $this->postAs($this->viewer, '/blocks/' . $block . '/repeat', [
            'frequency' => 'monthly',
            'weekdays' => '1,4',
        ]);

        $response->assertStatus(422);
        $this->assertSame(__('app.time_block_recur_err_weekdays_weekly'), $response->json('error'));
    }

    public function test_an_end_date_in_the_past_is_a_422(): void
    {
        $block = $this->block((int) $this->viewer->id);

        $response = $this->postAs($this->viewer, '/blocks/' . $block . '/repeat', [
            'frequency' => 'daily',
            'ends_on' => '2026-09-01',
        ]);

        $response->assertStatus(422);
        $this->assertSame(__('app.time_block_recur_err_ends_past'), $response->json('error'));
    }

    public function test_repeating_a_block_that_already_repeats_is_a_422(): void
    {
        $block = $this->block((int) $this->viewer->id);
        $this->postAs($this->viewer, '/blocks/' . $block . '/repeat', ['frequency' => 'daily']);

        $response = $this->postAs($this->viewer, '/blocks/' . $block . '/repeat', ['frequency' => 'weekly']);

        $response->assertStatus(422);
        $this->assertSame(__('app.time_block_recur_err_already'), $response->json('error'));
        $this->assertSame(1, DB::table('time_block_recurrences')->count());
    }

    /**
     * ⚠️ A RESHAPED OCCURRENCE OF A LIVE SERIES IS A DIFFERENT REFUSAL WITH A
     * DIFFERENT SENTENCE. The block draws no ↻ and the ⋯ offers it "Repeat…",
     * so "this already repeats" would be a lie about what the reader is looking
     * at; what it is actually still doing is HOLDING that date against the old
     * rule, and letting go of the hold is what would put a second block on this
     * morning. The message names the one act that clears it.
     */
    public function test_repeating_a_reshaped_occurrence_of_a_live_series_is_a_422(): void
    {
        $block = $this->block((int) $this->viewer->id);
        $this->postAs($this->viewer, '/blocks/' . $block . '/repeat', ['frequency' => 'daily']);

        // The move the reader made: same day, another hour — which detaches it
        // and drops the badge.
        $this->postAs($this->viewer, '/blocks/' . $block . '/move', [
            'block_date' => self::TODAY,
            'start_time' => '11:00',
        ])->assertStatus(200);

        $response = $this->postAs($this->viewer, '/blocks/' . $block . '/repeat', ['frequency' => 'weekly']);

        $response->assertStatus(422);
        $this->assertSame(__('app.time_block_recur_err_detached_live'), $response->json('error'));
        $this->assertSame(1, DB::table('time_block_recurrences')->count());
    }

    /**
     * ⚠️ THE BLOCK IS THE TEMPLATE AND THE ENDPOINT ACCEPTS NONE OF ITS
     * FIELDS. A caller cannot repeat one morning as a different morning — the
     * controller reads exactly four keys, and `start_time` is not one of them.
     */
    public function test_template_fields_in_the_body_are_ignored(): void
    {
        $block = $this->block((int) $this->viewer->id);

        $response = $this->postAs($this->viewer, '/blocks/' . $block . '/repeat', [
            'frequency' => 'daily',
            'start_time' => '23:00',
            'duration_minutes' => 5,
            'title' => 'Something else',
            'user_id' => (int) $this->otherAdmin->id,
        ]);

        $response->assertStatus(200);
        $this->assertSame('09:00:00', $response->json('recurrence.start_time'));
        $this->assertSame(60, $response->json('recurrence.duration_minutes'));
        $this->assertSame('Planned hour', $response->json('recurrence.title'));
        $this->assertSame((int) $this->viewer->id, (int) $response->json('recurrence.user_id'));
    }

    // ---------------------------------------------------------- update

    public function test_a_view_only_admin_can_edit_a_rule_and_the_future_is_redrawn(): void
    {
        $ruleId = $this->rule((int) $this->viewer->id, ['frequency' => 'daily']);

        $response = $this->postAs($this->viewer, '/block-recurrences/' . $ruleId . '/update', [
            'frequency' => 'weekly',
        ]);

        $response->assertStatus(200);
        $response->assertJson(['success' => true]);
        $this->assertSame('weekly', $response->json('recurrence.frequency'));

        $dates = DB::table('time_blocks')
            ->where('recurrence_id', $ruleId)
            ->orderBy('block_date')
            ->pluck('block_date')
            ->map(static fn ($d): string => substr((string) $d, 0, 10))
            ->all();

        $this->assertSame([self::TODAY, '2026-09-14', '2026-09-21'], $dates);
    }

    public function test_editing_another_admins_rule_is_a_404(): void
    {
        $ruleId = $this->rule((int) $this->otherAdmin->id, ['frequency' => 'daily']);

        $response = $this->postAs($this->viewer, '/block-recurrences/' . $ruleId . '/update', [
            'frequency' => 'weekly',
        ]);

        $response->assertStatus(404);
        $this->assertSame(
            'daily',
            DB::table('time_block_recurrences')->where('id', $ruleId)->value('frequency')
        );
    }

    public function test_editing_a_rule_with_a_bad_weekday_list_is_a_422(): void
    {
        $ruleId = $this->rule((int) $this->viewer->id, ['frequency' => 'weekly', 'weekdays' => '1,4']);

        $response = $this->postAs($this->viewer, '/block-recurrences/' . $ruleId . '/update', [
            'frequency' => 'weekly',
            'weekdays' => '1,9',
        ]);

        $response->assertStatus(422);
        $this->assertSame(__('app.time_block_recur_err_weekdays'), $response->json('error'));
        $this->assertSame(
            '1,4',
            DB::table('time_block_recurrences')->where('id', $ruleId)->value('weekdays'),
            'a refused edit changes nothing'
        );
    }

    // ---------------------------------------------------------- delete

    /**
     * ⚠️ HALF ONE OF THE FORK: "the whole series". The rule goes, its future
     * occurrences go, and today's stays — see the service test for the past.
     */
    public function test_a_view_only_admin_can_stop_a_series(): void
    {
        $ruleId = $this->rule((int) $this->viewer->id, ['frequency' => 'daily']);

        $response = $this->postAs($this->viewer, '/block-recurrences/' . $ruleId . '/delete');

        $response->assertStatus(200);
        $response->assertJson(['success' => true]);
        $this->assertSame(0, DB::table('time_block_recurrences')->where('id', $ruleId)->count());
        $this->assertSame(
            1,
            DB::table('time_blocks')->where('user_id', (int) $this->viewer->id)->count(),
            "only today's own block is left"
        );
    }

    /**
     * ⚠️ HALF TWO OF THE FORK: "just this block". The block delete endpoint is
     * UNCHANGED and takes no `scope` param — it removes one row, and the
     * watermark is what keeps it removed. Both halves of the confirm A2 draws
     * therefore have a server side already.
     */
    public function test_deleting_one_occurrence_leaves_the_series_standing(): void
    {
        $ruleId = $this->rule((int) $this->viewer->id, ['frequency' => 'daily']);

        $victim = (int) DB::table('time_blocks')
            ->where('recurrence_id', $ruleId)
            ->where('block_date', '2026-09-10')
            ->value('id');

        $response = $this->postAs($this->viewer, '/blocks/' . $victim . '/delete');

        $response->assertStatus(200);
        $this->assertSame(1, DB::table('time_block_recurrences')->where('id', $ruleId)->count());
        $this->assertSame(14, DB::table('time_blocks')->where('recurrence_id', $ruleId)->count());
    }

    public function test_stopping_another_admins_series_is_a_404(): void
    {
        $ruleId = $this->rule((int) $this->otherAdmin->id, ['frequency' => 'daily']);

        $response = $this->postAs($this->viewer, '/block-recurrences/' . $ruleId . '/delete');

        $response->assertStatus(404);
        $this->assertSame(1, DB::table('time_block_recurrences')->where('id', $ruleId)->count());
    }

    // -------------------------------------------------------- the command

    /**
     * ⚠️ REGISTERED AND EXITING 0. The service's behaviour is pinned by direct
     * calls in `TaskTimeBlockRecurrenceServiceTest` — the `SpawnRecurringTasks`
     * precedent — so this is only the smoke that the command exists, is wired
     * to the service, and never fails the scheduler.
     */
    public function test_the_spawn_command_is_registered_and_fills_the_horizon(): void
    {
        $ruleId = $this->rule((int) $this->viewer->id, ['frequency' => 'daily']);

        DB::table('time_block_recurrences')->where('id', $ruleId)->update([
            'spawned_until' => '2026-09-19',
        ]);
        DB::table('time_blocks')
            ->where('recurrence_id', $ruleId)
            ->where('block_date', '>', '2026-09-19')
            ->delete();

        $this->artisan('tasks:spawn-recurring-blocks')->assertExitCode(0);

        $this->assertSame(15, DB::table('time_blocks')->where('recurrence_id', $ruleId)->count());
    }

    public function test_the_spawn_command_in_test_mode_creates_nothing(): void
    {
        $ruleId = $this->rule((int) $this->viewer->id, ['frequency' => 'daily']);

        DB::table('time_block_recurrences')->where('id', $ruleId)->update([
            'spawned_until' => '2026-09-19',
        ]);
        $before = DB::table('time_blocks')->count();

        $this->artisan('tasks:spawn-recurring-blocks', ['--test' => true])->assertExitCode(0);

        $this->assertSame($before, DB::table('time_blocks')->count());
        $this->assertSame(
            '2026-09-19',
            DB::table('time_block_recurrences')->where('id', $ruleId)->value('spawned_until'),
            'test mode touches no watermark either'
        );
    }

    // ------------------------------------------------------------ the words

    /**
     * ⚠️ BY `require`, NOT `trans()`. A missing key returns the key itself,
     * which is truthy, so calling the translator proves nothing —
     * `TasksTranslationsTest` proves the three locales agree with each other,
     * and this proves they agree with the code that names them.
     */
    public function test_the_recurrence_lang_keys_exist_in_all_three_locales(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            foreach (
                [
                    'time_block_recur_err_frequency',
                    'time_block_recur_err_interval',
                    'time_block_recur_err_weekdays',
                    'time_block_recur_err_weekdays_weekly',
                    'time_block_recur_err_ends_on',
                    'time_block_recur_err_ends_past',
                    'time_block_recur_err_already',
                    'time_block_recur_err_detached_live',
                ] as $key
            ) {
                $this->assertArrayHasKey($key, $lang, "app.{$key} is missing from {$locale}");
                $this->assertNotSame('', trim((string) $lang[$key]));
            }
        }
    }

    /**
     * ⚠️ IT "FASCIA", NEVER BARE "BLOCCO" — the product's standing vocabulary
     * decision, made because Italian already spends *blocco* three times over
     * (Bloccato, the dependency copy, the editor's "Blocco di codice").
     *
     * ⚠️ CASE-INSENSITIVE, AND OVER EVERY `time_block*` STRING RATHER THAN ONE.
     * The first version of this test asked `assertStringNotContainsString` for
     * lowercase `blocco` on a single key — so a sentence OPENING with "Blocco"
     * passed, which is the commonest place the wrong word would appear, and so
     * did every one of the other twenty strings this wave writes. The value of
     * the rule is that it holds across the whole vocabulary; a spot check that
     * cannot see a capital letter is a rule nobody is keeping.
     *
     * ⚠️ AND IT WALKS THE `js` BLOCK TOO, which is where most of A2's words
     * live: the menu rows, the two confirms and the editor's own headings are
     * all resolved by `window.t()` against that array and never by `__()`.
     */
    public function test_the_italian_words_use_the_modules_own_vocabulary(): void
    {
        /** @var array<string, mixed> $lang */
        $lang = require base_path('lang/it/app.php');

        $this->assertStringContainsString('fascia', (string) $lang['time_block_recur_err_already']);

        foreach ($this->italianBlockStrings($lang) as $key => $said) {
            $this->assertDoesNotMatchRegularExpression(
                '/\bblocc(o|hi)\b/iu',
                $said,
                "app.{$key} says \"blocco\" where the module's Italian says \"fascia\""
            );
        }
    }

    /**
     * Every Italian string this feature family writes, top level and `js`.
     *
     * @param array<string, mixed> $lang
     * @return array<string, string> Keyed by the key, so a failure names it.
     */
    private function italianBlockStrings(array $lang): array
    {
        $found = [];

        foreach ($lang as $key => $value) {
            if (is_string($value) && str_starts_with((string) $key, 'time_block')) {
                $found[(string) $key] = $value;
            }
        }

        /** @var array<string, mixed> $js */
        $js = is_array($lang['js'] ?? null) ? $lang['js'] : [];

        foreach ($js as $key => $value) {
            if (is_string($value) && str_starts_with((string) $key, 'time_block')) {
                $found['js.' . $key] = $value;
            }
        }

        $this->assertNotEmpty($found, 'the Italian time-block strings could not be found at all');

        return $found;
    }

    /**
     * ⚠️ THE WORDS PHASE A2 DRAWS, IN ALL THREE LANGUAGES, and required by
     * `require` rather than by `trans()`: a missing key comes back as the key
     * itself, which is truthy, so calling the translator would pass whatever
     * happened.
     *
     * ⚠️ THEY LIVE IN THE `js` BLOCK because `window.t()` resolves against that
     * array alone — the menu rows, the two confirms and the repeat editor's own
     * headings are all written by JavaScript.
     */
    public function test_the_a2_menu_and_editor_words_exist_in_every_language(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            /** @var array<string, mixed> $js */
            $js = is_array($lang['js'] ?? null) ? $lang['js'] : [];

            foreach (
                [
                    'time_block_recur_repeat',
                    'time_block_recur_edit',
                    'time_block_recur_stop',
                    'time_block_recur_remove_one',
                    'time_block_recur_remove_one_body',
                    'time_block_recur_stop_confirm',
                    'time_block_recur_stop_body',
                    'time_block_recur_stop_kept',
                    'time_block_recur_new_title',
                    'time_block_recur_new_body',
                    'time_block_recur_edit_title',
                    'time_block_recur_edit_body',
                    'time_block_recur_err_ends_past',
                ] as $key
            ) {
                $this->assertArrayHasKey($key, $js, "tasks.js.{$key} is missing from {$locale}");
                $this->assertNotSame('', trim((string) $js[$key]));
            }

            // ⚠️ THE SAME SENTENCE IN BOTH PLACES. The editor catches the
            // end-date refusal itself so the caret can go back in the field, and
            // window.t() cannot see the top-level key — but a reader must not
            // meet two wordings of one refusal depending on which side caught
            // it.
            $this->assertSame(
                (string) $lang['time_block_recur_err_ends_past'],
                (string) $js['time_block_recur_err_ends_past'],
                "the two spellings of time_block_recur_err_ends_past disagree in {$locale}"
            );
        }
    }

    /**
     * ⚠️ THE EDITOR REUSES THE TASK PICKER'S OWN `repeat_*` WORDS, and this is
     * what stops that becoming a second vocabulary. Its frequency list, "Every",
     * "On these days", "Until" and the "Never" hint are the strings a reader has
     * already met on a task's repeat panel; a new key for any of them would be
     * one word translated twice.
     */
    public function test_the_repeat_editor_reuses_the_existing_repeat_words(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            /** @var array<string, mixed> $lang */
            $lang = require base_path("lang/{$locale}/app.php");

            foreach (
                [
                    'repeat',
                    'repeat_daily',
                    'repeat_weekly',
                    'repeat_monthly',
                    'repeat_yearly',
                    'repeat_every',
                    'repeat_on_days',
                    'repeat_ends_on',
                    'repeat_ends_never',
                ] as $key
            ) {
                $this->assertArrayHasKey($key, $lang, "app.{$key} is missing from {$locale}");
                $this->assertNotSame('', trim((string) $lang[$key]));
            }
        }

        // ⚠️ THE SERVICE, NOT THE BLADE — AND IT IS THE SAME QUESTION.
        // `resources/views/app/partials/block-repeat.blade.php` made these four
        // `__()` calls until 2026-09-17, when phase 8 part 2b round 4a deleted
        // it; `App\Services\BlockRepeatChrome::labels()` makes them now, and
        // hands the results to `BlockRepeatDialogHost` as props. The editor's
        // markup moved to the browser, so there is no longer any Blade for a
        // reader of this test to look at — but "is the editor still drawn with
        // the task picker's own words, or has somebody opened a second
        // vocabulary" is answered in exactly one file either way.
        //
        // ⚠️ AND IT HAD TO STAY A SOURCE SCAN RATHER THAN BECOME A
        // `labels()` CALL. Reading the service's OUTPUT here would compare it
        // to itself and pass over every one of these four being re-pointed at
        // a new key — `BlockRepeatLabelsAgreeTest`'s own argument, restated.
        // What this asserts is the `__()` CALL, by the key it names.
        $chrome = file_get_contents(base_path('app/Services/BlockRepeatChrome.php'));

        foreach (['app.repeat_daily', 'app.repeat_every', 'app.repeat_on_days', 'app.repeat_ends_on'] as $key) {
            $this->assertStringContainsString(
                "__('" . $key . "')",
                (string) $chrome,
                "the repeat editor stopped using {$key}"
            );
        }
    }

    // ------------------------------------------------------------ fixtures

    /**
     * A bare block owned by the given admin, at 09:00 today for an hour.
     *
     * @param int $adminId
     * @return int
     */
    private function block(int $adminId): int
    {
        return (int) $this->blocks->create($adminId, [
            'title' => 'Planned hour',
            'block_date' => self::TODAY,
            'start_time' => '09:00',
            'duration_minutes' => 60,
        ])->id;
    }

    /**
     * A block turned into a series, through the service rather than the wire.
     *
     * @param int $adminId
     * @param array<string, mixed> $rule
     * @return int
     */
    private function rule(int $adminId, array $rule): int
    {
        $series = app(TaskTimeBlockRecurrenceService::class);

        return (int) $series->createFromBlock($adminId, $this->block($adminId), $rule)->id;
    }

    /**
     * @param User $admin
     * @param string $uri
     * @param array<string, mixed> $payload
     * @return TestResponse
     */
    private function postAs(User $admin, string $uri, array $payload = []): TestResponse
    {
        AdminAuthService::clearCache();

        return $this->actingAs($admin)->postJson($uri, $payload);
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
            'password_hash' => '*',
            'is_superadmin' => 0,
            'is_active' => 1,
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

    /**
     * @return void
     */
    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
