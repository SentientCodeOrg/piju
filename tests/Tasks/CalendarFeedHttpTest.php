<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\CalendarFeed;
use App\Services\TaskAccessService;
use App\Services\TaskCalendarFeedService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The unauthenticated feed endpoint, over HTTP.
 *
 * ⚠️ THE SERVICE TESTS CANNOT REACH ANY OF THIS. What a calendar client
 * actually consumes is the STATUS, the HEADERS and the conditional exchange —
 * and each of them fails in a way that returns 200 and looks fine from a
 * browser:
 *
 *   - a 404 on a live feed makes several clients UNSUBSCRIBE, permanently;
 *   - a `Content-Type` of text/html makes others refuse to parse a valid body;
 *   - an ETag that never matches turns every hourly poll into a full render;
 *   - an ETag that never CHANGES freezes a subscriber on last week for ever.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/CalendarFeedHttpTest.php
 */
final class CalendarFeedHttpTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        '2026_08_23_120000_create_task_space_links',
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        '2026_08_23_065133_create_task_dependencies',
        '2026_08_18_144405_create_task_recurrences_table',
        '2026_08_26_230000_create_task_calendar_feeds_table',
        // Wave 2: the per-feed switch that lets the reader's own plan ride
        // along. The tab draws the box and the update endpoint saves it.
        '2026_08_28_090000_add_include_time_blocks_to_task_calendar_feeds',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskCalendarFeedService $feeds;

    private User $reader;
    private int $spaceId = 0;
    private CalendarFeed $feed;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->feeds = app(TaskCalendarFeedService::class);

        $this->reader = $this->admin('reader');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->reader->id)->id;
        $this->access->flush();

        $this->tasks->create(
            $this->spaceId,
            ['title' => 'Board meeting', 'due_date' => '2026-03-04'],
            (int) $this->reader->id
        );

        $this->feed = $this->feeds->create(
            (int) $this->reader->id,
            CalendarFeed::KIND_SPACE,
            'Ops calendar',
            null,
            $this->spaceId
        );
    }

    // ------------------------------------------------------------- serving

    public function test_a_calendar_client_gets_a_calendar_and_no_session_is_involved(): void
    {
        $response = $this->get($this->url());

        $response->assertStatus(200);
        $this->assertSame(
            'text/calendar; charset=utf-8',
            $response->headers->get('Content-Type'),
            'A client that type-checks the response would refuse this body.'
        );
        $this->assertStringContainsString('inline;', (string) $response->headers->get('Content-Disposition'));
        $this->assertStringContainsString('BEGIN:VCALENDAR', $response->getContent());
        $this->assertStringContainsString('SUMMARY:Board meeting', $response->getContent());
    }

    public function test_the_address_asks_not_to_be_indexed_or_shared_by_a_cache(): void
    {
        $response = $this->get($this->url());

        // The URL is a bearer credential: a crawler that finds one in a shared
        // document must not publish somebody's week, and a shared proxy must
        // not hand the document to the next caller.
        $this->assertStringContainsString('noindex', (string) $response->headers->get('X-Robots-Tag'));
        $this->assertStringContainsString('private', (string) $response->headers->get('Cache-Control'));
    }

    // ------------------------------------------------------------ refusing

    public function test_a_token_that_is_not_one_never_reaches_a_controller(): void
    {
        // The router constraint, before any query runs.
        $this->get('/feed/nope.ics')->assertStatus(404);
        $this->get('/feed/' . str_repeat('z', 64) . '.ics')->assertStatus(404);
    }

    public function test_a_revoked_address_is_a_404_and_says_nothing_more(): void
    {
        $url = $this->url();
        $this->feeds->delete((int) $this->feed->id, (int) $this->reader->id);

        $response = $this->get($url);

        $response->assertStatus(404);
        $this->assertStringNotContainsString('BEGIN:VCALENDAR', $response->getContent());
    }

    public function test_a_reader_who_leaves_the_workspace_takes_the_address_with_them(): void
    {
        // The premise: the address still works before it is taken away —
        // otherwise this would pass just as well with the address broken from
        // the start, module or no module.
        $this->get($this->url())->assertStatus(200);

        // ⚠️ MEMBERSHIP, WHERE THIS USED TO DELETE A MODULE PERMISSION. Sentient
        // OS answered "may this address still be resolved" by reading
        // `admin_permissions`; here the whole application is the module, so
        // leaving the workspace is what takes the address with them.
        DB::table('tenant_users')->where('user_id', (int) $this->reader->id)->delete();
        $this->access->flush();

        $this->get($this->url())->assertStatus(404);
    }

    // -------------------------------------------------- conditional fetch

    public function test_an_unchanged_feed_answers_304_without_a_body(): void
    {
        $etag = (string) $this->get($this->url())->headers->get('ETag');

        $this->assertNotSame('', $etag);

        $again = $this->get($this->url(), ['If-None-Match' => $etag]);

        $again->assertStatus(304);
        $this->assertSame('', $again->getContent());
        // ⚠️ RFC 9110 §15.4.5: a 304 describes a body it is not sending.
        $this->assertNull($again->headers->get('Content-Type'));
    }

    /**
     * ⚠️ THE FETCH STAMP MUST NOT MOVE THE TAG, and it did. `markUsed()` writes
     * `last_used_at` on a poll the stamp window has gone stale for — through
     * Eloquent, which appends `updated_at` to any `update()` it is handed, and
     * {@see TaskCalendarFeedService::version()} hashes `updated_at`. So the act
     * of recording the fetch invalidated the validator that fetch had just been
     * given: every poll after the window answered 200 with a document identical
     * to the one the client already held, for ever.
     *
     * Invisible from a browser, and nearly invisible from a test — two requests
     * inside the same second produce the same `updated_at` string and match by
     * luck, which is why this travels rather than trusting the clock.
     */
    public function test_recording_the_fetch_does_not_move_the_tag(): void
    {
        $etag = (string) $this->get($this->url())->headers->get('ETag');

        // Past USE_STAMP_EVERY_MINUTES, so the next poll really does write the
        // stamp rather than being throttled out of it.
        $this->travel(1)->hours();

        $this->get($this->url(), ['If-None-Match' => $etag])->assertStatus(304);

        // ⚠️ AND THE STAMP DID GET WRITTEN. Without this the test passes just
        // as well on a `markUsed()` that writes nothing at all, which is the
        // one repair nobody wants: `last_used_at` is how a settings tab says
        // whether anybody is still subscribed.
        $this->assertSame(
            (string) Carbon::now()->startOfSecond(),
            (string) Carbon::parse(
                (string) DB::table('calendar_feeds')
                    ->where('id', (int) $this->feed->id)
                    ->value('last_used_at')
            )
        );

        // And again a window later: the second write must be as inert as the
        // first, or the tag simply moves one poll behind instead of every poll.
        $this->travel(1)->hours();

        $this->get($this->url(), ['If-None-Match' => $etag])->assertStatus(304);
    }

    public function test_a_weakened_or_listed_tag_still_matches(): void
    {
        $etag = (string) $this->get($this->url())->headers->get('ETag');

        $this->get($this->url(), ['If-None-Match' => 'W/' . $etag])->assertStatus(304);
        $this->get($this->url(), ['If-None-Match' => '"other", ' . $etag])->assertStatus(304);
    }

    /**
     * ⚠️ THE HALF THAT MATTERS MORE. A tag that never matches is wasted work; a
     * tag that never MOVES is a subscriber frozen on last week, for ever, with
     * every fetch answering 304.
     */
    public function test_rescheduling_a_task_moves_the_tag(): void
    {
        $before = (string) $this->get($this->url())->headers->get('ETag');

        DB::table('tasks')
            ->where('space_id', $this->spaceId)
            ->update(['due_date' => '2026-03-11', 'updated_at' => Carbon::now()->addMinute()->toDateTimeString()]);

        $after = (string) $this->get($this->url())->headers->get('ETag');

        $this->assertNotSame($before, $after);
        $this->get($this->url(), ['If-None-Match' => $before])->assertStatus(200);
    }

    public function test_renaming_the_feed_moves_the_tag(): void
    {
        $before = (string) $this->get($this->url())->headers->get('ETag');

        $this->feeds->rename((int) $this->feed->id, (int) $this->reader->id, 'Everything');

        $this->assertNotSame($before, (string) $this->get($this->url())->headers->get('ETag'));
    }

    // ------------------------------------------------------------- fetches

    public function test_a_fetch_is_recorded_including_the_one_that_answers_304(): void
    {
        $this->assertNull($this->feed->last_used_at);

        $etag = (string) $this->get($this->url())->headers->get('ETag');
        $first = CalendarFeed::query()->find((int) $this->feed->id)->last_used_at;

        $this->assertNotNull($first, 'A served feed was not recorded as used.');

        // Nothing to reset the clock, so the stamp is left alone — the write is
        // throttled precisely so an unauthenticated GET is not an
        // unconditional write, once per poll per subscriber for ever.
        DB::table('calendar_feeds')
            ->where('id', (int) $this->feed->id)
            ->update(['last_used_at' => Carbon::now()->subHour()->toDateTimeString()]);

        $this->get($this->url(), ['If-None-Match' => $etag])->assertStatus(304);

        $afterNotModified = CalendarFeed::query()->find((int) $this->feed->id)->last_used_at;

        $this->assertTrue(
            $afterNotModified->greaterThan(Carbon::now()->subMinutes(5)),
            'A 304 did not count as a fetch, so a live feed looks abandoned.'
        );
    }

    public function test_a_second_fetch_soon_after_does_not_write_again(): void
    {
        $this->get($this->url());

        // ⚠️ A DISTINGUISHABLE VALUE, or this passes on the unthrottled code
        // too: two writes a second apart produce the same string, and the
        // assertion would be about the clock rather than about the throttle.
        $recent = Carbon::now()->subMinutes(2);
        DB::table('calendar_feeds')
            ->where('id', (int) $this->feed->id)
            ->update(['last_used_at' => $recent->toDateTimeString()]);

        $this->get($this->url());

        $this->assertSame(
            $recent->toDateTimeString(),
            CalendarFeed::query()->find((int) $this->feed->id)->last_used_at->toDateTimeString(),
            'Every poll writes, which is what the throttle exists to stop.'
        );
    }

    // ------------------------------------------------------- the settings tab

    /**
     * ⚠️ THE RENAME USED TO HAVE NO RULES AT ALL. Creation validated the name
     * and answered a too-long one with a message; the rename took a plain
     * Request and the service quietly cut it at 120 characters under a "Feed
     * saved" notice — the same value refused on one screen and truncated on the
     * other.
     */
    public function test_a_name_too_long_to_store_is_refused_rather_than_truncated(): void
    {
        $response = $this->actingAs($this->reader)->post(
            '/account/calendar-feeds/' . (int) $this->feed->id,
            ['name' => str_repeat('x', CalendarFeed::NAME_MAX + 40)]
        );

        $response->assertSessionHasErrors('name');

        $this->assertSame(
            'Ops calendar',
            (string) CalendarFeed::query()->find((int) $this->feed->id)->name,
            'A name the form refused was stored anyway, cut to fit.'
        );
    }

    public function test_a_rename_and_the_finished_work_switch_are_one_act(): void
    {
        $this->actingAs($this->reader)->post(
            '/account/calendar-feeds/' . (int) $this->feed->id,
            ['name' => 'Everything', 'include_completed' => '1']
        )->assertStatus(302);

        $saved = CalendarFeed::query()->find((int) $this->feed->id);

        $this->assertSame('Everything', (string) $saved->name);
        $this->assertTrue((bool) $saved->include_completed);
    }

    /**
     * ⚠️ THE THIRD HALF OF THE SAME ACT. The row on screen is one form with one
     * Save, so the name, the finished-work switch and the time-block switch are
     * saved together — and every one of them is written on every save, because
     * an unticked checkbox posts NOTHING and "off" has to be reachable.
     */
    public function test_the_time_block_switch_rides_the_same_save(): void
    {
        $this->actingAs($this->reader)->post(
            '/account/calendar-feeds/' . (int) $this->feed->id,
            ['name' => 'Everything', 'include_time_blocks' => '1']
        )->assertStatus(302);

        $this->assertTrue(
            (bool) CalendarFeed::query()->find((int) $this->feed->id)->include_time_blocks
        );

        // …and off again, from a form that simply does not carry the field.
        $this->actingAs($this->reader)->post(
            '/account/calendar-feeds/' . (int) $this->feed->id,
            ['name' => 'Everything']
        )->assertStatus(302);

        $this->assertFalse(
            (bool) CalendarFeed::query()->find((int) $this->feed->id)->include_time_blocks
        );
    }

    /**
     * ⚠️ AND IT IS ANOTHER READER'S ROW THAT MUST NOT MOVE. Ownership is the
     * service's job on every mutation, and this switch is the newest place to
     * forget it — the refusal is the same "feed not found" a rename gets.
     */
    public function test_a_stranger_cannot_turn_somebody_elses_plan_into_a_feed(): void
    {
        $stranger = $this->admin('stranger-blocks');

        $this->actingAs($stranger)->post(
            '/account/calendar-feeds/' . (int) $this->feed->id,
            ['include_time_blocks' => '1']
        )->assertStatus(302);

        $this->assertFalse(
            (bool) CalendarFeed::query()->find((int) $this->feed->id)->include_time_blocks
        );
    }

    /**
     * ⚠️ THE BOX IS ON THE TAB, WHICH IS WHAT MAKES THE SWITCH REACHABLE AT
     * ALL. A settings screen that saved a value it never drew would be a
     * feature only a curl could use.
     *
     * ⚠️ AND IT IS A PROP NOW, NOT MARKUP. The tab is an Inertia screen, so
     * `name="include_time_blocks"` appears in no document at all — what decides
     * whether the control is drawn is `feeds.timeBlocksAvailable`, read by
     * `CalendarFeedsView` on BOTH forms. Asserting the rendered HTML here would
     * pass for ever on a page that renders none of it.
     */
    public function test_the_tab_draws_the_box_and_says_what_it_does(): void
    {
        $this->actingAs($this->reader)
            ->get('/account/calendar-feeds')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/CalendarFeeds')
                ->where('section', 'feeds')
                ->where('feeds.timeBlocksAvailable', true)
                ->has('feeds.timeBlocksLabel')
                ->has('feeds.timeBlocksHint')
                ->has('feeds.rows.0.includeTimeBlocks'));

        // ⚠️ THE WORDS ARE PINNED BY `require`, NOT BY `__()`. A missing key
        // renders as the key STRING, and a test that built its own expectation
        // through `__()` would compare that string against itself and pass with
        // the key deleted — the vacuous assertion phase 6 found the hard way.
        // This asserts the key really is in the array; what it currently SAYS
        // is `TasksTranslationsTest`'s business, and the suite renders in
        // Italian anyway.
        $lang = require dirname(__DIR__, 2) . '/lang/en/app.php';

        foreach (['feed_include_time_blocks', 'feed_include_time_blocks_hint', 'feed_blocks_on'] as $key) {
            $this->assertArrayHasKey($key, $lang, "lang/en/app.php is missing app.{$key}");
        }
    }

    /**
     * ⚠️ THE WINDOW WHERE THE COLUMN IS NOT THERE YET, and the two invariants
     * that decide its shape. This save writes three things in a row; before the
     * fix the third threw, the catch reported "feed not found", and the reader
     * was told their save failed while staring at a page where the rename had
     * plainly happened. **Never report failure for a write that landed.** And
     * the other half: **never silently drop a change somebody asked for** —
     * which is why the tab draws no box in that window, so there is nothing to
     * ask for and nothing to drop.
     */
    public function test_before_the_migration_the_toggle_is_not_drawn_and_the_rest_still_saves(): void
    {
        Schema::table('calendar_feeds', static function (Blueprint $table): void {
            $table->dropColumn('include_time_blocks');
        });

        // ⚠️ AND THE SCHEMA IS PUT BACK AFTERWARDS. PostgreSQL commits DDL
        // immediately and this suite builds the schema once per process, so a
        // column dropped and forgotten is gone for every test after it — see
        // Tests\Concerns\BuildsTaskSchema, where the same rule is written out
        // for a dropped table.
        \Tests\TestCase::scheduleSchemaRebuild();

        // No control, so nothing can be requested and dropped. The flag is what
        // the view reads on both forms; false is what makes the skip honest.
        $this->actingAs($this->reader)
            ->get('/account/calendar-feeds')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/CalendarFeeds')
                ->where('feeds.timeBlocksAvailable', false));

        // ⚠️ AND THE SAVE STILL LANDS AND STILL SAYS SO. Posting the field
        // anyway — a cached page, a curl, the settings dialog holding old
        // props — must not turn the other two writes into a reported failure.
        $this->actingAs($this->reader)->post(
            '/account/calendar-feeds/' . (int) $this->feed->id,
            ['name' => 'Everything', 'include_completed' => '1', 'include_time_blocks' => '1']
        )
            ->assertStatus(302)
            // ⚠️ THE TYPE, NOT THE SENTENCE. Building the expected string with
            // `__()` would compare a translation against itself; what is under
            // test is that the reader is told this SUCCEEDED, and 'success'
            // against 'error' is the whole fact.
            ->assertSessionHas('flash.type', 'success');

        $saved = CalendarFeed::query()->find((int) $this->feed->id);

        $this->assertSame('Everything', (string) $saved->name);
        $this->assertTrue((bool) $saved->include_completed);
    }

    /**
     * ⚠️ AND THE MINTING FORM ASKS TOO — phase 10. The box used to be on the
     * per-feed card alone, on the argument that publishing planned hours as
     * BUSY time is not a decision to make in passing. That argument is kept and
     * is now said to the reader instead of enforced by leaving the control out:
     * the box is drawn unticked with the same hint under it, and what it cost
     * to omit was real — a new feed always started with blocks off, so anybody
     * who wanted them had to create the feed, find its card and save it a
     * second time, having already been asked about finished work on the very
     * form that would not ask this.
     *
     * ⚠️ ONE KEY, ONE HINT, ONE FLAG — which is now structural rather than
     * counted. The per-feed card and the new-feed form read the SAME
     * `feeds.timeBlocksLabel`, `feeds.timeBlocksHint` and
     * `feeds.timeBlocksAvailable`; there is no second copy of the sentence to
     * drift, so what is left to assert is that the minting form is offered at
     * all and that the switch is available to it.
     */
    public function test_the_new_feed_form_offers_the_block_switch(): void
    {
        $this->actingAs($this->reader)
            ->get('/account/calendar-feeds')
            ->assertStatus(200)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/CalendarFeeds')
                ->where('feeds.atLimit', false)
                ->where('feeds.timeBlocksAvailable', true)
                ->has('feeds.create.submitLabel')
                ->has('feeds.create.kinds')
                ->has('feeds.create.scopes'));

        // The label and the hint the two forms share are one key each — the
        // props carry them once, above `create`, which is what makes "two
        // controls for one fact" impossible to spell two ways.
        $props = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/calendar-feeds')
            ->json();

        $this->flushHeaders();

        $this->assertArrayNotHasKey('timeBlocksLabel', $props['feeds']['create']);
        $this->assertArrayNotHasKey('timeBlocksHint', $props['feeds']['create']);
    }

    public function test_a_new_feed_can_be_minted_with_its_blocks_already_on(): void
    {
        $this->actingAs($this->reader)->post('/account/calendar-feeds', [
            'kind' => 'mine',
            'scope' => 'all',
            'name' => 'With my hours',
            'include_time_blocks' => '1',
        ])->assertStatus(302)->assertSessionHas('flash.type', 'success');

        $made = CalendarFeed::query()->where('name', 'With my hours')->firstOrFail();

        $this->assertTrue((bool) $made->include_time_blocks);
    }

    /**
     * ⚠️ UNTICKED IS THE DEFAULT AND STAYS IT. A checkbox posts nothing when it
     * is off, so a form that does not carry the field — an older cached page, a
     * curl, a client that has never heard of blocks — mints a feed with blocks
     * off, exactly as every feed minted before this box existed.
     */
    public function test_a_new_feed_keeps_its_blocks_off_when_nobody_asked(): void
    {
        $this->actingAs($this->reader)->post('/account/calendar-feeds', [
            'kind' => 'mine',
            'scope' => 'all',
            'name' => 'Just the work',
        ])->assertStatus(302);

        $made = CalendarFeed::query()->where('name', 'Just the work')->firstOrFail();

        $this->assertFalse((bool) $made->include_time_blocks);
    }

    /**
     * ⚠️ AND THE MINT STILL LANDS WITH NO COLUMN TO WRITE. The service leaves
     * the key out of the INSERT rather than setting it false — a fillable
     * column that is not there is an "unknown column" on the one act that
     * creates an address, and the reader would be told the feed could not be
     * made at all. The tab draws no box in that window either, so nothing that
     * was asked for is dropped.
     */
    public function test_a_new_feed_can_still_be_minted_before_the_migration(): void
    {
        Schema::table('calendar_feeds', static function (Blueprint $table): void {
            $table->dropColumn('include_time_blocks');
        });

        // ⚠️ AND THE SCHEMA IS PUT BACK AFTERWARDS. PostgreSQL commits DDL
        // immediately and this suite builds the schema once per process, so a
        // column dropped and forgotten is gone for every test after it — see
        // Tests\Concerns\BuildsTaskSchema, where the same rule is written out
        // for a dropped table.
        \Tests\TestCase::scheduleSchemaRebuild();


        $this->actingAs($this->reader)->post('/account/calendar-feeds', [
            'kind' => 'mine',
            'scope' => 'all',
            'name' => 'Older instance',
            'include_time_blocks' => '1',
        ])->assertStatus(302)->assertSessionHas('flash.type', 'success');

        $this->assertNotNull(CalendarFeed::query()->where('name', 'Older instance')->first());
    }

    public function test_an_empty_name_leaves_the_one_the_reader_chose_alone(): void
    {
        $this->actingAs($this->reader)->post(
            '/account/calendar-feeds/' . (int) $this->feed->id,
            ['name' => '   ']
        )->assertStatus(302);

        $this->assertSame(
            'Ops calendar',
            (string) CalendarFeed::query()->find((int) $this->feed->id)->name
        );
    }

    // ------------------------------------------------- the three answers

    /**
     * ⚠️ THE DIALOG AND THE PAGE CARRY THE SAME PAYLOAD, WHICH NOTHING HAS EVER
     * CHECKED. `AnswersSettingsPanel`'s docblock has always promised "a tab
     * cannot show one thing in the modal and another on the page"; with two
     * branches building one array that is true by construction, and this is
     * what would catch the day somebody adds a key to one of them.
     *
     * Nothing is excluded: `title`, `url`, `bodyClass` and `flash` are in both.
     */
    public function test_the_dialog_and_the_page_carry_the_same_payload(): void
    {
        // ⚠️ THE PAGE IS ASKED FOR FIRST, AND THE HEADER IS FLUSHED BETWEEN
        // THEM. `withHeaders()` persists for the REST OF THE TEST, so a JSON
        // request made first turns every later `get()` in the same test into
        // another JSON request — which would compare the dialog's payload with
        // itself and pass for ever.
        $page = $this->actingAs($this->reader)->get('/account/calendar-feeds')->assertStatus(200);

        $props = json_decode(json_encode($page->viewData('page')['props']), true);

        $json = $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/calendar-feeds')
            ->assertStatus(200)
            ->json();

        $this->flushHeaders();

        $this->assertNotSame([], $json, 'an empty payload would make every claim below vacuous');

        foreach ($json as $key => $value) {
            $this->assertArrayHasKey($key, $props, "the page is missing the dialog's `{$key}`");
            $this->assertEquals($value, $props[$key], "the two shapes disagree about `{$key}`");
        }
    }

    /**
     * ⚠️ ONLY THE SECTION ON SCREEN IS BUILT, AND THE PROPS SAY SO. The other
     * two are null rather than empty: an empty list would read as "you have
     * none of these", which is a different sentence from "this is not the
     * section you asked for".
     */
    public function test_only_the_section_asked_for_is_built(): void
    {
        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/calendar-feeds?section=google')
            ->assertStatus(200)
            ->assertJsonPath('section', 'google')
            ->assertJsonPath('feeds', null)
            ->assertJsonPath('subscribe', null)
            ->assertJsonPath('google.anchor', 'calendar-google');

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/calendar-feeds?section=subscribe')
            ->assertStatus(200)
            ->assertJsonPath('section', 'subscribe')
            ->assertJsonPath('feeds', null)
            ->assertJsonPath('google', null);
    }

    /** A `?section=` somebody typed, or a bookmark gone stale, is the first. */
    public function test_a_section_nobody_named_is_the_feeds_section(): void
    {
        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/calendar-feeds?section=nonsense')
            ->assertStatus(200)
            ->assertJsonPath('section', 'feeds');
    }

    // ------------------------------------------------------- the secrets

    /**
     * ⚠️ THE WHOLE-PAYLOAD CHECK, NOT A MISSING KEY. `assertJsonMissing('token')`
     * passes for a body that carries the token under another name, inside a
     * nested row, or as part of a URL nobody meant to build. This searches the
     * RAW body of both React answers for the string itself.
     *
     * ⚠️ AND `remember_token` WITH IT. The rule this enforces is not about
     * calendars: it is that no model reaches `Inertia::render()` or
     * `response()->json()` whole, and a user handed over whole is what would
     * put that column in `<script data-page>` and in `history.state`.
     */
    public function test_no_feed_token_and_no_user_secret_reaches_either_react_answer(): void
    {
        $token = (string) $this->feed->token;

        $this->assertNotSame('', $token, 'a feed with no token would make this test vacuous');

        DB::table('users')
            ->where('id', (int) $this->reader->id)
            ->update(['remember_token' => 'remember-me-9f3a']);

        // The Inertia page first — `withHeaders()` persists for the rest of the
        // test, and a JSON request made before it would turn this into a second
        // reading of the same body.
        $this->actingAs($this->reader)
            ->get('/account/calendar-feeds')
            ->assertStatus(200)
            ->assertDontSee('remember-me-9f3a', false)
            ->assertDontSee('"token"', false);

        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/calendar-feeds')
            ->assertStatus(200)
            // The addresses ARE on this payload — present() built them — so the
            // premise is that the token is reachable and still is not spelled
            // out anywhere on its own.
            ->assertJsonPath('feeds.rows.0.url', getFullUrl($this->feed->feedPath()))
            ->assertDontSee('remember-me-9f3a', false)
            ->assertDontSee('"token"', false);

        $this->flushHeaders();
    }

    // -------------------------------------------------------- the writes

    /**
     * ⚠️ A WRITE FROM THE DIALOG ANSWERS JSON, AND NAMES ITS SECTION. `fetch`
     * follows a 302 silently, so a redirect here would hand the container a
     * whole settings PAGE as the result of a save — and the GET would eat the
     * flash on the way past. The `section` extra is how the container knows
     * which of the tab's three panels to redraw.
     */
    public function test_a_write_from_the_dialog_answers_json_and_names_its_section(): void
    {
        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
            ->post('/account/calendar-feeds/' . (int) $this->feed->id, ['name' => 'Renamed from the dialog'])
            ->assertStatus(200)
            ->assertJsonPath('ok', true)
            ->assertJsonPath('status', 'success')
            ->assertJsonPath('section', 'feeds')
            ->assertJsonStructure(['ok', 'message', 'status', 'section']);

        $this->assertSame(
            'Renamed from the dialog',
            (string) CalendarFeed::query()->find((int) $this->feed->id)->name
        );
    }

    /** Every one of the four writes answers the same shape. */
    public function test_every_write_on_this_section_answers_the_dialog_the_same_way(): void
    {
        $id = (int) $this->feed->id;

        foreach ([
            '/account/calendar-feeds' => ['kind' => 'mine', 'scope' => 'all', 'name' => 'From the dialog'],
            "/account/calendar-feeds/{$id}/regenerate" => [],
            "/account/calendar-feeds/{$id}/delete" => [],
        ] as $path => $payload) {
            $this->actingAs($this->reader)
                ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
                ->post($path, $payload)
                ->assertStatus(200)
                ->assertJsonPath('section', 'feeds')
                ->assertJsonStructure(['ok', 'message', 'status', 'section']);
        }
    }

    /**
     * ⚠️ A REFUSAL IS A 422 WITH THE FIELD ON IT, not a redirect the container
     * would read as a whole page. `CalendarFeedUpdateRequest` declares
     * `$respondsWithJson = false` — a classic browser form still bounces back
     * to the screen — and a `fetch` still gets JSON, because it sends
     * `X-Requested-With` and `FormRequest::wantsJsonFailure()` reads that too.
     */
    public function test_a_refused_rename_answers_422_with_the_field_named(): void
    {
        $this->actingAs($this->reader)
            ->withHeaders(['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest'])
            ->post('/account/calendar-feeds/' . (int) $this->feed->id, ['name' => str_repeat('a', 200)])
            ->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonStructure(['success', 'error', 'message', 'errors' => ['name']]);

        $this->assertSame(
            'Ops calendar',
            (string) CalendarFeed::query()->find((int) $this->feed->id)->name
        );
    }

    // -------------------------------------------------------------- helpers

    /**
     * @return string
     */
    private function url(): string
    {
        return '/feed/' . $this->feed->token . '.ics';
    }

    /**
     * @param string $name
     * @return User
     */
    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
            'is_superadmin' => false,
        ]);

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
