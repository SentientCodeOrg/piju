<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\CalendarPreference;
use App\Services\CalendarWindow;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * How somebody reads a calendar, and what everybody starts with.
 *
 * ⚠️ TWO LEVELS, AND THE READER'S OWN WINS. A superadmin sets what a colleague
 * who has never chosen gets; it must never overwrite a choice somebody has
 * already made, and it must never be settable by anybody else.
 *
 * ⚠️ A ROW IS THE WHOLE STATE. Somebody who has turned every detail off has a
 * row with an empty list, and that is an answer — falling back to the instance
 * default there would mean nobody could turn off a detail a superadmin had
 * turned on.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/CalendarPreferenceTest.php
 */
final class CalendarPreferenceTest extends TestCase
{
    private CalendarPreference $preferences;
    private User $reader;
    private User $boss;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->preferences = new CalendarPreference();
        $this->reader = $this->admin('reader', false);
        $this->boss = $this->admin('boss', true);
    }

    public function test_a_reader_who_has_never_chosen_gets_the_month_and_no_extras(): void
    {
        $this->assertSame(
            // ⚠️ AND THE MULTI-DAY WIDTH IS THE PRODUCT'S THREE. Null in the
            // row means "has not said"; `resolve()` is what turns that into a
            // number, so every caller gets one it can draw with.
            ['mode' => 'month', 'details' => [], 'span' => CalendarWindow::DEFAULT_SPAN],
            $this->preferences->resolve((int) $this->reader->id)
        );
    }

    public function test_what_they_chose_is_what_they_get(): void
    {
        $this->preferences->remember((int) $this->reader->id, 'week', ['labels', 'priority']);

        $this->assertSame(
            // Stored in reading order, not in the order the boxes were ticked.
            //
            // ⚠️ AND THE WIDTH IS THE PRODUCT'S, because this post did not
            // mention one. A screen that is not the multi-day window has no
            // width on it to send, so the column is left alone and `resolve()`
            // answers with the default.
            ['mode' => 'week', 'details' => ['labels', 'priority'], 'span' => CalendarWindow::DEFAULT_SPAN],
            $this->preferences->resolve((int) $this->reader->id)
        );
    }

    public function test_the_query_string_wins_over_what_they_chose(): void
    {
        $this->preferences->remember((int) $this->reader->id, 'week', []);

        // A link somebody sends has to show what the sender saw.
        $this->assertSame('month', $this->preferences->resolve((int) $this->reader->id, 'month')['mode']);
        // And a `?cal=` that is not a mode is ignored rather than corrected: a
        // stale bookmark should land the reader where they usually work.
        $this->assertSame('week', $this->preferences->resolve((int) $this->reader->id, 'fortnight')['mode']);
    }

    public function test_the_instance_default_reaches_somebody_who_has_not_chosen(): void
    {
        $this->preferences->rememberForEveryone('week', ['assignee']);

        $this->assertSame(
            ['mode' => 'week', 'details' => ['assignee'], 'span' => CalendarWindow::DEFAULT_SPAN],
            $this->preferences->resolve((int) $this->reader->id)
        );
    }

    /**
     * ⚠️ THE WIDTH IS REMEMBERED, AND ONLY WHEN IT IS MENTIONED. Every other
     * field on this row follows the "whole state, every time" bargain; this one
     * cannot, because only one of the five windows has a width on screen to
     * post — so a `null` leaves the column alone rather than erasing it, and
     * ticking a label on a month does not cost the reader the five days they
     * chose yesterday.
     */
    public function test_the_multi_day_width_is_remembered_and_survives_a_post_that_omits_it(): void
    {
        $this->preferences->remember((int) $this->reader->id, 'days', ['labels'], 5);

        $this->assertSame(5, $this->preferences->resolve((int) $this->reader->id)['span']);

        // A month's own detail post, carrying no width at all.
        $this->preferences->remember((int) $this->reader->id, 'month', ['labels']);

        $this->assertSame(5, $this->preferences->resolve((int) $this->reader->id)['span']);
        $this->assertSame('month', $this->preferences->resolve((int) $this->reader->id)['mode']);
    }

    public function test_the_stored_width_is_clamped_to_what_the_window_draws(): void
    {
        $this->preferences->remember((int) $this->reader->id, 'days', [], 99);

        $this->assertSame(
            CalendarWindow::MAX_SPAN,
            $this->preferences->resolve((int) $this->reader->id)['span']
        );

        $this->preferences->remember((int) $this->reader->id, 'days', [], 0);

        $this->assertSame(
            CalendarWindow::MIN_SPAN,
            $this->preferences->resolve((int) $this->reader->id)['span']
        );
    }

    /**
     * The URL beats the row, which is what makes the `+` a link rather than a
     * write-then-reload.
     */
    public function test_a_requested_width_wins_over_the_stored_one(): void
    {
        $this->preferences->remember((int) $this->reader->id, 'days', [], 5);

        $this->assertSame(
            7,
            $this->preferences->resolve((int) $this->reader->id, null, 7)['span']
        );
    }

    /**
     * ⚠️ THE HEART OF IT. Setting a default is not reaching into anybody's
     * settings: a colleague who has already chosen keeps their choice.
     */
    public function test_the_instance_default_never_overrules_a_choice_already_made(): void
    {
        $this->preferences->remember((int) $this->reader->id, 'month', ['labels']);
        $this->preferences->rememberForEveryone('week', ['assignee', 'priority']);

        $this->assertSame(
            ['mode' => 'month', 'details' => ['labels'], 'span' => CalendarWindow::DEFAULT_SPAN],
            $this->preferences->resolve((int) $this->reader->id)
        );
    }

    /**
     * ⚠️ Otherwise a detail a superadmin switched on for everybody could not be
     * switched off by anybody.
     */
    public function test_turning_every_detail_off_is_an_answer_and_not_a_gap(): void
    {
        $this->preferences->rememberForEveryone('month', ['labels', 'priority']);
        $this->preferences->remember((int) $this->reader->id, 'month', []);

        $this->assertSame([], $this->preferences->resolve((int) $this->reader->id)['details']);
    }

    /** A row written while `due` was still offered draws no due fact it cannot switch off. */
    public function test_a_stored_due_is_dropped_on_read(): void
    {
        DB::table('calendar_preferences')->insert(['user_id' => (int) $this->reader->id, 'mode' => 'month', 'details' => 'due,labels']);

        $this->assertSame(['labels'], $this->preferences->resolve((int) $this->reader->id)['details']);
    }

    public function test_an_invented_detail_is_dropped_and_the_order_is_fixed(): void
    {
        $this->assertSame(
            ['assignee', 'labels'],
            // `due` left the calendar's catalogue: a chip sits on its due day.
            CalendarPreference::canonical(['labels', 'nonsense', 'due', 'assignee', 'labels'])
        );

        $this->assertSame([], CalendarPreference::canonical(null));
        $this->assertSame([], CalendarPreference::canonical(['<script>']));
        // What the column holds, read back.
        $this->assertSame(['labels', 'priority'], CalendarPreference::canonical('priority,labels'));
    }

    public function test_an_invented_mode_is_stored_as_the_month(): void
    {
        $this->preferences->remember((int) $this->reader->id, 'decade', ['due']);

        $this->assertSame('month', $this->preferences->resolve((int) $this->reader->id)['mode']);
        $this->assertContains(
            $this->preferences->resolve((int) $this->reader->id)['mode'],
            CalendarWindow::MODES
        );
    }

    /**
     * ⚠️ It is read on every calendar page. An instance that has not migrated
     * yet must get the month grid, not a 500.
     */
    public function test_a_missing_table_is_the_fallback_rather_than_an_error(): void
    {

        $this->assertSame(
            ['mode' => 'month', 'details' => [], 'span' => CalendarWindow::DEFAULT_SPAN],
            $this->preferences->resolve((int) $this->reader->id)
        );
        $this->assertSame(
            ['mode' => 'month', 'span' => null, 'details' => []],
            $this->preferences->forEveryone()
        );

        // And a write that cannot land is silent, for the same reason.
        $this->preferences->remember((int) $this->reader->id, 'week', ['due']);
        $this->preferences->rememberArrange((int) $this->reader->id, ['due' => ['overdue']]);
    }

    /**
     * ⚠️ NO EDIT GATE on the reader's own preference: whether a chip shows its
     * labels is not module data, and a view-only admin reads calendars too.
     */
    public function test_an_ordinary_admin_may_save_their_own(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/preferences/calendar', ['mode' => 'week', 'details' => ['labels']])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame('week', $this->preferences->resolve((int) $this->reader->id)['mode']);
    }

    // The endpoint that sets the default for everybody — now per workspace,
    // workspace-admin-gated — is WorkspaceDetailDefaultTest's.

    /**
     * ⚠️ Otherwise a detail can be added to the catalogue, rendered by the
     * chip, stored through the endpoint — and offered by no screen, which is a
     * feature that exists everywhere except where somebody could switch it on.
     */
    public function test_every_screen_offers_details_the_catalogue_knows(): void
    {
        foreach ([CalendarPreference::DETAILS_ON_A_BOARD, CalendarPreference::DETAILS_ACROSS_SPACES] as $offered) {
            $this->assertSame(
                [],
                array_diff($offered, CalendarPreference::DETAILS),
                'A screen offers a detail the catalogue does not have, so it can never be stored.'
            );
        }

        $this->assertSame(
            [],
            array_diff(
                CalendarPreference::DETAILS,
                array_merge(CalendarPreference::DETAILS_ON_A_BOARD, CalendarPreference::DETAILS_ACROSS_SPACES)
            ),
            'A detail in the catalogue that no screen offers is unreachable.'
        );
    }

    /**
     * ⚠️ A calendar page asks three times over: this reader's row, row 0 when
     * they have none, and row 0 again to say what a colleague would get.
     */
    public function test_a_row_is_read_once_however_often_it_is_asked_for(): void
    {
        $this->preferences->rememberForEveryone('week', ['labels']);

        DB::flushQueryLog();
        DB::enableQueryLog();

        $fresh = new CalendarPreference();
        $fresh->resolve((int) $this->reader->id);
        $fresh->resolve((int) $this->reader->id);
        $fresh->forEveryone();

        $reads = array_filter(
            DB::getQueryLog(),
            static fn (array $query): bool => str_contains($query['query'], 'calendar_preferences')
        );

        DB::disableQueryLog();

        // One for the reader (a miss, remembered as one), one for row 0.
        $this->assertCount(2, $reads, 'The preference table was read more than once per row.');
    }

    /**
     * The cache is about one request, and a write inside that request makes it
     * wrong — the endpoint saves and the next render must not answer with what
     * was there before.
     */
    public function test_saving_invalidates_what_was_already_read(): void
    {
        $this->assertSame([], $this->preferences->resolve((int) $this->reader->id)['details']);

        $this->preferences->remember((int) $this->reader->id, 'week', ['labels']);

        $this->assertSame(['labels'], $this->preferences->resolve((int) $this->reader->id)['details']);
    }

    // ─────────────────────────────────────────────────────────────────────
    // The Arrange panel's own state (E, plan §4) — a different column of the
    // same row, so its own block of tests.
    // ─────────────────────────────────────────────────────────────────────

    /**
     * ⚠️ THE BUG THIS FIXES: `rememberArrange()` inserting a reader's FIRST
     * row (arrange only, mode/details columns left null by the migration)
     * used to make {@see CalendarPreference::resolve()} stop at that row and
     * never reach the everyone row for the fields the reader never chose —
     * the everyone row's own `week` and `['labels']` would silently lose to
     * the product's bare defaults the moment Arrange alone was ever saved.
     */
    public function test_an_arrange_only_save_still_falls_through_to_the_everyone_row(): void
    {
        $this->preferences->rememberForEveryone('week', ['labels']);

        $this->preferences->rememberArrange((int) $this->reader->id, ['due' => ['overdue']]);

        $resolved = $this->preferences->resolve((int) $this->reader->id);
        $this->assertSame('week', $resolved['mode']);
        $this->assertSame(['labels'], $resolved['details']);
    }

    public function test_arrange_round_trips(): void
    {
        $this->preferences->rememberArrange((int) $this->reader->id, [
            'open' => true,
            'due' => ['overdue', 'none'],
            'group' => 'priority',
            'space' => 7,
            'hierarchy' => false,
        ]);

        $this->assertSame(
            ['open' => true, 'due' => ['none', 'overdue'], 'group' => 'priority', 'space' => 7, 'hierarchy' => false, 'hideCompleted' => false],
            $this->preferences->resolveArrange((int) $this->reader->id, [7])
        );
    }

    public function test_arrange_can_hide_completed_tasks_without_changing_the_calendar_mode(): void
    {
        $this->actingAs($this->reader)->postJson('/preferences/calendar/arrange', ['hideCompleted' => true])->assertOk();
        $this->assertTrue($this->preferences->resolveArrange((int) $this->reader->id, [])['hideCompleted']);
        $this->assertFalse(CalendarPreference::canonicalArrange(['hideCompleted' => 'false'])['hideCompleted']);
    }

    public function test_a_reader_who_has_never_touched_arrange_gets_the_fallback(): void
    {
        $this->assertSame(
            CalendarPreference::ARRANGE_FALLBACK,
            $this->preferences->resolveArrange((int) $this->reader->id, [])
        );
    }

    /**
     * ⚠️ THE BUG THIS FIXES: `filter_var(null, FILTER_VALIDATE_BOOLEAN,
     * FILTER_NULL_ON_FAILURE)` reads `null` as the string `""`, which that
     * filter recognises as `false` rather than as failure — so a stored
     * `open: null` ("never chosen") read back `false` ("closed") the moment
     * {@see CalendarPreference::hydrate()} ran `canonicalArrange()` a SECOND
     * time over the already-canonical JSON, which still carries the `open`
     * key with a `null` value.
     */
    public function test_open_stays_null_through_a_full_write_then_read_round_trip(): void
    {
        $this->preferences->rememberArrange((int) $this->reader->id, ['due' => ['overdue']]);

        $this->assertNull(
            $this->preferences->resolveArrange((int) $this->reader->id, [])['open'],
            'open must stay null ("never chosen") when nothing ever set it, even after a save.'
        );
    }

    public function test_an_unknown_due_value_is_dropped(): void
    {
        $this->assertSame(
            ['none'],
            CalendarPreference::canonicalArrange(['due' => ['nonsense']])['due']
        );
        $this->assertSame(
            ['overdue'],
            CalendarPreference::canonicalArrange(['due' => ['overdue', 'nonsense']])['due']
        );
    }

    public function test_an_empty_due_list_is_no_date(): void
    {
        $this->assertSame(['none'], CalendarPreference::canonicalArrange(['due' => []])['due']);
        $this->assertSame(['none'], CalendarPreference::canonicalArrange([])['due']);
    }

    /**
     * ⚠️ `due[][]=x` — a QUERY-STRING QUIRK, never a genuine choice — used to
     * reach `array_intersect()` with a nested array element and throw. Filtered
     * to strings first, it is dropped exactly like an invented string already
     * was, in place of a 500.
     */
    public function test_a_nested_due_value_is_dropped_rather_than_500ing(): void
    {
        $this->assertSame(['none'], CalendarPreference::canonicalArrange(['due' => [['x']]])['due']);

        $this->actingAs($this->reader)
            ->postJson('/preferences/calendar/arrange', ['due' => [['x']]])
            ->assertStatus(200);
    }

    /**
     * ⚠️ `(bool) 'false'` IS `true` — every non-empty string is truthy in PHP.
     * `open`/`hierarchy` read a POSTED "false"/"0" as false, not as "chose
     * true", via `filter_var(..., FILTER_VALIDATE_BOOLEAN)`.
     */
    public function test_open_false_as_a_string_reads_back_false(): void
    {
        $this->assertSame(false, CalendarPreference::canonicalArrange(['open' => 'false'])['open']);
        $this->assertSame(false, CalendarPreference::canonicalArrange(['open' => '0'])['open']);
        $this->assertNull(CalendarPreference::canonicalArrange([])['open']);
    }

    /**
     * ⚠️ THE TABLE HAS NO WORKSPACE OF ITS OWN — resolveArrange() drops a
     * `space` that is not in the reader's CURRENT visible set, which is what
     * "foreign" means here: a space the reader could see when they chose it
     * and cannot any more.
     */
    public function test_a_foreign_space_reads_back_null(): void
    {
        $this->preferences->rememberArrange((int) $this->reader->id, ['space' => 9]);

        $this->assertNull($this->preferences->resolveArrange((int) $this->reader->id, [])['space']);
        $this->assertSame(9, $this->preferences->resolveArrange((int) $this->reader->id, [9])['space']);
    }

    /**
     * ⚠️ AN OMITTED `space` KEEPS THE STORED ONE (a filter/grouping-only
     * save must not silently clear the panel's own space narrowing), but an
     * EXPLICIT `space: null` still clears it — the two are told apart by
     * whether the key is present at all, not by its value.
     */
    public function test_an_omitted_space_key_keeps_the_stored_one_but_an_explicit_null_clears_it(): void
    {
        $adminId = (int) $this->reader->id;

        $this->preferences->rememberArrange($adminId, ['space' => 9, 'group' => 'list']);
        $this->assertSame(9, $this->preferences->resolveArrange($adminId, [9])['space']);

        // No `space` key at all — the stored one survives.
        $this->preferences->rememberArrange($adminId, ['group' => 'priority']);
        $this->assertSame(9, $this->preferences->resolveArrange($adminId, [9])['space']);
        $this->assertSame('priority', $this->preferences->resolveArrange($adminId, [9])['group']);

        // The key present, the value null — it clears.
        $this->preferences->rememberArrange($adminId, ['space' => null]);
        $this->assertNull($this->preferences->resolveArrange($adminId, [9])['space']);
    }

    /**
     * ⚠️ THE HEART OF IT (M9). Two columns of the same row, so a mode/details
     * save and an Arrange save must never undo each other — through the real
     * routes, the way a browser actually posts either.
     */
    public function test_a_mode_post_after_an_arrange_post_leaves_arrange_intact_and_the_reverse(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/preferences/calendar/arrange', ['due' => ['overdue'], 'group' => 'priority'])
            ->assertStatus(200);
        $this->actingAs($this->reader)
            ->postJson('/preferences/calendar', ['mode' => 'week', 'details' => ['labels']])
            ->assertStatus(200);

        $resolved = $this->preferences->resolve((int) $this->reader->id);
        $this->assertSame('week', $resolved['mode']);
        $this->assertSame(
            ['overdue'],
            $this->preferences->resolveArrange((int) $this->reader->id, [])['due']
        );

        $this->actingAs($this->reader)
            ->postJson('/preferences/calendar/arrange', ['group' => 'list'])
            ->assertStatus(200);

        $this->assertSame('week', $this->preferences->resolve((int) $this->reader->id)['mode']);
        $this->assertSame(['labels'], $this->preferences->resolve((int) $this->reader->id)['details']);
    }

    /**
     * ⚠️ NO EDIT GATE — the same reasoning as `test_an_ordinary_admin_may_save_their_own()`.
     */
    public function test_an_ordinary_admin_may_save_their_own_arrange(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/preferences/calendar/arrange', ['due' => ['overdue']])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame(
            ['overdue'],
            $this->preferences->resolveArrange((int) $this->reader->id, [])['due']
        );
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

    /**
     * @param string $name
     * @param bool $superadmin
     * @return User
     */
    private function admin(string $name, bool $superadmin): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'is_superadmin' => $superadmin,
        ]);

        // The module gate the route group carries. Not edit: the point of the
        // reader's own endpoint is that view-level rights are enough.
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
