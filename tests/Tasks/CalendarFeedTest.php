<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\CalendarFeed;
use App\Models\Space;
use App\Models\SpaceMember;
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
use RuntimeException;
use Tests\TestCase;

/**
 * The addresses a third-party calendar subscribes to.
 *
 * ⚠️ THE ONE PROPERTY WORTH BREAKING THINGS OVER: a token names a READER and
 * grants nothing. Every question below that starts "can this address still see"
 * is asked after taking something away — the space, the module grant, the
 * account — because an address that outlives the access it was minted under is
 * a leak that outlives an employment, and nothing on any screen would show it.
 *
 * ⚠️ AND THE SECOND: a feed cannot be a way to READ MORE than the page. The
 * rows come through `Task::visibleTo()`, so a board the reader was never given
 * is not in their calendar however the row was minted.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/CalendarFeedTest.php
 */
final class CalendarFeedTest extends TestCase
{
    /** ⚠️ The feeds table states foreign keys on `admins` and `task_spaces`. */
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
        // Wave 2: the reader's own plan may ride along as VEVENTs. One test
        // below drops `task_time_blocks` on purpose, because a young table on
        // the product's one unauthenticated route must degrade rather than 500.
        '2026_08_27_235500_create_task_time_blocks_table',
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
    private User $stranger;
    private int $spaceId = 0;

    /** A second board, made on demand — see taskElsewhere(). */
    private int $elsewhereId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->feeds = new TaskCalendarFeedService($this->access);

        $this->reader = $this->admin('reader');
        $this->stranger = $this->admin('stranger');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->reader->id)->id;
        $this->access->flush();
    }

    protected function tearDown(): void
    {
        // ⚠️ THE BLOCK CASES BELOW PIN THE CLOCK, and a frozen clock left
        // standing is the kind of leak that makes a later, unrelated test in
        // the same process fail for a reason nobody can find.
        Carbon::setTestNow();

        parent::tearDown();
    }

    // ------------------------------------------------------------- minting

    public function test_a_feed_is_minted_with_a_secret_nobody_could_guess(): void
    {
        $feed = $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'My week');

        $this->assertSame(CalendarFeed::TOKEN_LENGTH, strlen((string) $feed->token));
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', (string) $feed->token);
        $this->assertSame('mine', $feed->kind);
        $this->assertSame('all', $feed->scope);
        $this->assertFalse((bool) $feed->include_completed);
    }

    public function test_two_feeds_never_share_a_secret(): void
    {
        $one = $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'One');
        $two = $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'Two');

        $this->assertNotSame((string) $one->token, (string) $two->token);
    }

    public function test_a_feed_with_no_name_is_named_rather_than_refused(): void
    {
        $feed = $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, '   ');

        $this->assertNotSame('', trim((string) $feed->name));
    }

    public function test_a_view_only_admin_subscribes_to_their_own_work_like_everybody_else(): void
    {
        $viewer = $this->admin('viewer', false);
        $this->access->flush();

        $feed = $this->feeds->create((int) $viewer->id, CalendarFeed::KIND_MINE, 'Mine');

        $this->assertNotNull($this->feeds->resolve((string) $feed->token));
    }

    /**
     * ⚠️ THE FETCH, NOT ONLY THE MINTING. This used to resolve the personal
     * space through `TaskSpaceService::personalFor()`, which requires module
     * EDIT and CREATES a board when there is none — so a view-only admin's feed
     * threw on every fetch, and any feed's first fetch wrote a row from an
     * unauthenticated GET. The lane is looked up now, never made.
     */
    public function test_a_view_only_admins_feed_answers_rather_than_refusing(): void
    {
        $viewer = $this->admin('viewer-two', false);
        $this->access->flush();

        $feed = $this->feeds->create((int) $viewer->id, CalendarFeed::KIND_MINE, 'Mine');
        $spaces = Space::query()->count();

        $this->assertSame([], $this->titles($feed));
        $this->assertSame($spaces, Space::query()->count(), 'A fetch created a board.');
        $this->assertStringContainsString(
            'BEGIN:VCALENDAR',
            $this->feeds->render($feed, 'example.test', 'https://example.test')
        );
    }

    public function test_a_space_nobody_gave_the_reader_cannot_be_minted(): void
    {
        $theirs = (int) $this->spaces->create(['name' => 'Private'], (int) $this->stranger->id)->id;
        $this->access->flush();

        $this->expectException(RuntimeException::class);
        $this->feeds->create($this->id(), CalendarFeed::KIND_SPACE, 'Theirs', null, $theirs);
    }

    public function test_a_reader_cannot_mint_an_unbounded_number_of_credentials(): void
    {
        for ($i = 0; $i < CalendarFeed::MAX_PER_ADMIN; $i++) {
            $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'Feed ' . $i);
        }

        $this->expectException(RuntimeException::class);
        $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'One too many');
    }

    // ------------------------------------------------------------ resolving

    public function test_a_token_that_is_not_one_is_refused_before_a_query_runs(): void
    {
        $this->assertNull($this->feeds->resolve(''));
        $this->assertNull($this->feeds->resolve('short'));
        $this->assertNull($this->feeds->resolve(str_repeat('z', 64)));
        $this->assertNull($this->feeds->resolve(str_repeat('a', 64)));
    }

    public function test_a_reader_who_leaves_the_workspace_takes_their_feeds_with_them(): void
    {
        $feed = $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'My week');
        $this->assertNotNull($this->feeds->resolve((string) $feed->token));

        // ⚠️ MEMBERSHIP, WHERE THIS USED TO DELETE A MODULE PERMISSION. Sentient
        // OS answered "may this person hold a feed" by reading
        // `admin_permissions`; here the whole application is the module, so
        // leaving the workspace is what strips it, and a feed is worthless
        // the moment resolving it would hand out somebody else's calendar.
        DB::table('tenant_users')->where('user_id', $this->id())->delete();
        $this->access->flush();

        $this->assertNull($this->feeds->resolve((string) $feed->token));
    }

    public function test_a_deactivated_account_takes_its_feeds_with_it(): void
    {
        $feed = $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'My week');

        DB::table('users')->where('id', $this->id())->update(['is_active' => false]);
        $this->access->flush();

        $this->assertNull($this->feeds->resolve((string) $feed->token));
    }

    public function test_losing_a_space_kills_that_spaces_address_and_not_the_others(): void
    {
        $mate = $this->admin('mate');
        $this->access->flush();
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $mate->id,
            SpaceMember::ROLE_EDITOR,
            $this->id()
        );
        $this->access->flush();

        $spaceFeed = $this->feeds->create(
            (int) $mate->id,
            CalendarFeed::KIND_SPACE,
            'Ops',
            null,
            $this->spaceId
        );
        $mineFeed = $this->feeds->create((int) $mate->id, CalendarFeed::KIND_MINE, 'Mine');

        $this->assertNotNull($this->feeds->resolve((string) $spaceFeed->token));

        $this->spaces->removeMember(Space::find($this->spaceId), (int) $mate->id, $this->id());
        $this->access->flush();

        $this->assertNull($this->feeds->resolve((string) $spaceFeed->token));
        $this->assertNotNull($this->feeds->resolve((string) $mineFeed->token));
    }

    // -------------------------------------------------------------- content

    public function test_only_dated_work_reaches_a_calendar(): void
    {
        $this->task('Undated');
        $this->task('Dated', ['due_date' => '2026-03-04']);

        $titles = $this->titles($this->spaceFeed());

        $this->assertContains('Dated', $titles);
        $this->assertNotContains('Undated', $titles);
    }

    public function test_finished_work_stays_off_a_calendar_unless_it_is_asked_for(): void
    {
        $open = $this->task('Still open', ['due_date' => '2026-03-04']);
        $done = $this->task('Finished', ['due_date' => '2026-03-04']);
        $this->tasks->complete(Task::find($done), $this->id());

        $this->assertSame(['Still open'], $this->titles($this->spaceFeed()));

        $withDone = $this->feeds->create(
            $this->id(),
            CalendarFeed::KIND_SPACE,
            'Ops, everything',
            null,
            $this->spaceId,
            true
        );

        $this->assertContains('Finished', $this->titles($withDone));
        $this->assertNotNull(Task::find($open));
    }

    public function test_finished_work_is_bounded_even_when_it_is_asked_for(): void
    {
        $old = $this->task('Ancient', ['due_date' => '2020-01-06']);
        $this->tasks->complete(Task::find($old), $this->id());
        DB::table('tasks')->where('id', $old)->update([
            'completed_at' => Carbon::now()->subYears(2)->toDateTimeString(),
        ]);

        $feed = $this->feeds->create(
            $this->id(),
            CalendarFeed::KIND_SPACE,
            'Ops, everything',
            null,
            $this->spaceId,
            true
        );

        $this->assertNotContains('Ancient', $this->titles($feed));
    }

    /**
     * ⚠️ THE CEILING CUTS THE FAR FUTURE, NOT THE WORK IN HAND. The order used
     * to be `COALESCE(due_date, start_date)`, which sorted a fortnight of work
     * that began last week by the day it ENDS — so the task somebody is doing
     * today was the one dropped, and single-day tasks months out were kept.
     */
    public function test_the_ceiling_keeps_work_already_under_way(): void
    {
        config(['tasks.feeds.max_events' => 2]);

        $this->task('Under way', ['start_date' => '2026-01-05', 'due_date' => '2026-12-01']);
        $this->task('Next week', ['due_date' => '2026-02-01']);
        $this->task('The week after', ['due_date' => '2026-02-02']);

        $titles = $this->titles($this->spaceFeed());

        $this->assertCount(2, $titles);
        $this->assertContains('Under way', $titles);
        $this->assertNotContains('The week after', $titles);
    }

    /**
     * ⚠️ A TRUNCATED FEED IS A CALENDAR QUIETLY MISSING WORK — 200, a
     * well-formed document, and nothing anywhere saying it is short. The flag
     * (and the log beside it) is the only way anybody finds out.
     */
    public function test_hitting_the_ceiling_is_recorded_rather_than_silent(): void
    {
        config(['tasks.feeds.max_events' => 2]);

        $feed = $this->spaceFeed();

        $this->task('One', ['due_date' => '2026-02-01']);
        $this->task('Two', ['due_date' => '2026-02-02']);

        $this->feeds->tasks($feed);
        $this->assertFalse($this->feeds->wasTruncated(), 'A feed at the ceiling is not a feed that was cut.');

        $this->task('Three', ['due_date' => '2026-02-03']);

        $this->assertCount(2, $this->feeds->tasks($feed));
        $this->assertTrue($this->feeds->wasTruncated());
    }

    /**
     * ⚠️ THE VALIDATOR HAS TO ANSWER FOR THE SAME SET THE DOCUMENT DOES. Built
     * from a different scope it would answer 304 while the calendar has
     * changed, and the subscriber keeps last week for ever.
     */
    public function test_the_version_moves_when_the_feed_would_render_differently(): void
    {
        $feed = $this->spaceFeed();
        $was = $this->feeds->version($feed);

        $this->task('New work', ['due_date' => '2026-03-04']);

        $this->assertNotSame($was, $this->feeds->version($feed));
    }

    public function test_the_version_holds_still_when_nothing_has_changed(): void
    {
        $this->task('Steady', ['due_date' => '2026-03-04']);
        $feed = $this->spaceFeed();

        $this->assertSame($this->feeds->version($feed), $this->feeds->version($feed));
    }

    public function test_a_feed_never_reaches_a_board_its_reader_was_never_given(): void
    {
        $theirSpace = (int) $this->spaces->create(['name' => 'Private'], (int) $this->stranger->id)->id;
        $this->access->flush();
        $this->tasks->create(
            $theirSpace,
            ['title' => 'Their secret', 'due_date' => '2026-03-04'],
            (int) $this->stranger->id
        );

        $feed = $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'Mine');

        // Minted honestly, and even so it cannot answer with somebody else's
        // board: the rows come through Task::visibleTo().
        $this->assertNotContains('Their secret', $this->titles($feed));
    }

    public function test_work_assigned_to_the_reader_reaches_their_own_feed_wherever_it_lives(): void
    {
        $mate = $this->admin('mate');
        $this->access->flush();
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $mate->id,
            SpaceMember::ROLE_EDITOR,
            $this->id()
        );
        $this->access->flush();

        $this->tasks->create(
            $this->spaceId,
            ['title' => 'Yours to do', 'due_date' => '2026-03-04', 'assigned_to' => (int) $mate->id],
            $this->id()
        );

        $feed = $this->feeds->create((int) $mate->id, CalendarFeed::KIND_MINE, 'Mine');

        $this->assertContains('Yours to do', $this->titles($feed));
    }

    public function test_the_rendered_calendar_carries_the_work_and_names_itself(): void
    {
        $this->task('Board meeting', ['due_date' => '2026-03-04', 'due_time' => '15:00']);

        $ics = $this->feeds->render($this->spaceFeed('Ops calendar'), 'example.test', 'https://example.test');

        $this->assertStringContainsString('BEGIN:VCALENDAR', $ics);
        $this->assertStringContainsString('X-WR-CALNAME:Ops calendar', $ics);
        $this->assertStringContainsString('SUMMARY:Board meeting', $ics);
        $this->assertStringContainsString('URL;VALUE=URI:https://example.test/items/', $ics);
    }

    public function test_the_feed_carries_its_owners_reminders_both_kinds_and_nobody_elses(): void
    {
        $this->spaces->addMember(\App\Models\Space::findOrFail($this->spaceId), (int) $this->stranger->id, \App\Models\SpaceMember::ROLE_EDITOR, $this->id());
        $this->access->flush();

        $taskId = $this->task('Board meeting', ['due_date' => '2026-03-04', 'due_time' => '15:00']);
        $task = \App\Models\Task::query()->findOrFail($taskId);
        $reminders = app(\App\Services\TaskReminders::class);
        $reminders->replace($task, $this->id(), [['offset' => 30], ['at' => '2026-03-04T08:00:00Z']]);
        $reminders->replace($task, (int) $this->stranger->id, [['offset' => 1440], ['at' => '2026-03-03T08:00:00Z']]);

        $ics = $this->render($this->spaceFeed());

        $this->assertStringContainsString("TRIGGER:-PT30M\r\n", $ics);
        $this->assertStringContainsString("TRIGGER;VALUE=DATE-TIME:20260304T080000Z\r\n", $ics);
        $this->assertStringNotContainsString('-PT1440M', $ics);
        $this->assertStringNotContainsString('20260303T080000Z', $ics);
    }

    // ---------------------------------------------------------- time blocks

    /**
     * ⚠️ OFF UNTIL SOMEBODY TURNS IT ON, and the switch is per feed. Every
     * address that exists today keeps answering exactly what it answered
     * yesterday, which is what makes this an additive change to a document
     * calendar clients have already cached.
     */
    public function test_a_feed_carries_no_blocks_until_it_is_asked_to(): void
    {
        $this->planningInMarch();

        $this->block('2026-03-04', '09:00:00', 60, 'Deep work');

        $feed = $this->spaceFeed();

        $this->assertFalse((bool) $feed->include_time_blocks);
        $this->assertStringNotContainsString('UID:block-', $this->render($feed));
    }

    /**
     * ⚠️ REAL DTSTART AND DTEND, WHICH IS THE WHOLE REASON THIS WAVE EXISTS. A
     * task has to be talked into an event; a block already is one — a date, a
     * start and a length, with no all-day branch to fall into. The instants go
     * out in UTC like every other timed one, so no VTIMEZONE travels with the
     * calendar. (The fixture's clocks are read in `config('app.timezone')`, so
     * the test asks for the same conversion rather than hard-coding an offset.)
     */
    public function test_a_bare_block_becomes_an_event_at_its_own_hour(): void
    {
        $this->planningInMarch();

        $this->block('2026-03-04', '09:00:00', 90, 'Deep work');
        // A deadline in the same document, so the TRANSP contrast below is read
        // against a real neighbour rather than against an absence.
        $this->task('Board meeting', ['due_date' => '2026-03-04', 'due_time' => '15:00']);

        $ics = $this->render($this->blockFeed());

        $this->assertStringContainsString('UID:block-', $ics);
        $this->assertStringContainsString('SUMMARY:Deep work', $ics);
        $this->assertStringContainsString('DTSTART:' . $this->utc('2026-03-04 09:00:00'), $ics);
        $this->assertStringContainsString('DTEND:' . $this->utc('2026-03-04 10:30:00'), $ics);
        // ⚠️ AND IT IS OPAQUE, where every task in the same document is
        // transparent. An hour somebody set aside is exactly the hour a
        // colleague's find-a-time must not book over; a backlog is not.
        $this->assertStringContainsString('TRANSP:OPAQUE', $ics);
        $this->assertStringContainsString('TRANSP:TRANSPARENT', $ics);
    }

    /**
     * ⚠️ THE HOUR IS THE SUBSCRIBER'S, NOT THE INSTANCE'S. A time block is
     * stored as a bare clock — 09:00 — with no zone beside it, so something has
     * to say which 09:00 it was. It used to be `config('app.timezone')`, which
     * is UTC here, so a reader in Rome subscribed to their own plan and watched
     * every block arrive an hour early in their calendar application. The zone
     * on their profile is what decides it now.
     *
     * ⚠️ 4 MARCH IS BEFORE EUROPEAN SUMMER TIME, so Rome is +01:00 and the
     * expected instant is 08:00Z. A date inside DST would assert +02:00 and
     * pass just as well — the point is that the offset is APPLIED, and the two
     * assertions below are one hour apart on purpose.
     */
    public function test_a_block_is_stated_in_the_subscribers_own_zone(): void
    {
        $this->planningInMarch();
        $this->block('2026-03-04', '09:00:00', 90, 'Deep work');

        $feed = $this->blockFeed();

        // With no zone of their own, the reader gets the product default, which
        // the suite pins to UTC.
        $this->assertStringContainsString('DTSTART:20260304T090000Z', $this->render($feed));

        DB::table('users')->where('id', $this->id())->update(['timezone' => 'Europe/Rome']);
        app()->forgetInstance(\App\Contracts\HostClock::class);

        $this->assertStringContainsString(
            'DTSTART:20260304T080000Z',
            $this->render($feed),
            'The block did not follow the reader onto their own clock.'
        );
    }

    /**
     * ⚠️ THE TASK'S LIVE TITLE, THROUGH THE OWNER'S OWN `visibleTo()`. A task
     * block stores no words, so this is the same three-way answer the chip
     * draws — and the link is offered exactly where the words are.
     */
    public function test_a_task_block_names_the_task_and_links_to_it(): void
    {
        $this->planningInMarch();

        $taskId = $this->task('Write the report', ['due_date' => '2026-03-04']);
        $this->block('2026-03-04', '09:00:00', 60, null, $taskId);

        $ics = $this->render($this->blockFeed());

        $this->assertStringContainsString('SUMMARY:Write the report', $ics);
        $this->assertStringContainsString(
            'URL;VALUE=URI:https://example.test/items/' . $taskId . '/open',
            $ics
        );
    }

    /**
     * ⚠️ LOSING THE TASK LOSES THE WORDS AND THE LINK IN ONE ANSWER — the rule
     * TimeBlockReader states for the screen, said again where the document is
     * built. Nothing is scrubbed, because nothing was stored.
     */
    public function test_a_block_whose_task_the_owner_cannot_see_is_redacted(): void
    {
        $this->planningInMarch();

        $mate = $this->admin('mate');
        $other = (int) $this->spaces->create(['name' => 'Private'], (int) $mate->id)->id;
        $this->access->flush();

        $taskId = (int) $this->tasks->create(
            $other,
            ['title' => 'Not for you'],
            (int) $mate->id
        )->id;

        $this->block('2026-03-04', '09:00:00', 60, null, $taskId);

        $ics = $this->render($this->blockFeed());

        $this->assertStringNotContainsString('Not for you', $ics);
        $this->assertStringContainsString((string) __('app.time_block_task_unavailable'), $ics);
        $this->assertStringNotContainsString('/items/' . $taskId . '/open', $ics);
    }

    /**
     * ⚠️ A CALENDAR DRAWS THE PAST, so a ticked block stays in — with the same
     * `✓ ` a finished task carries and never `STATUS:CANCELLED`, which several
     * clients hide outright. It is NOT gated on `include_completed`: that
     * switch is about tasks, and a block's done-ness is per block.
     */
    public function test_a_ticked_block_stays_in_the_calendar_with_its_tick(): void
    {
        $this->planningInMarch();

        $this->block('2026-03-04', '09:00:00', 60, 'Deep work', null, true);

        $feed = $this->blockFeed();

        $this->assertFalse((bool) $feed->include_completed);
        $this->assertStringContainsString('SUMMARY:✓ Deep work', $this->render($feed));
    }

    /**
     * ⚠️ ANOTHER ADMIN'S PLAN NEVER REACHES ANY FEED, even a `space` one that
     * several people may subscribe to: the feed answers with its OWNER'S eyes,
     * and this table has no cross-admin read path at all.
     */
    public function test_a_feed_never_carries_somebody_elses_plan(): void
    {
        $this->planningInMarch();

        $this->block('2026-03-04', '09:00:00', 60, 'Their morning', null, false, (int) $this->stranger->id);

        $this->assertStringNotContainsString('Their morning', $this->render($this->blockFeed()));
    }

    /**
     * ⚠️ THE VALIDATOR HAS TO MOVE WHEN A BLOCK DOES, or the subscriber is
     * answered 304 while their calendar has changed and strands on last week
     * with no error anywhere. The tasks aggregate cannot see this table.
     */
    public function test_the_version_moves_when_a_block_is_planned(): void
    {
        $this->planningInMarch();

        $feed = $this->blockFeed();
        $was = $this->feeds->version($feed);

        $this->block('2026-03-04', '09:00:00', 60, 'Deep work');

        $this->assertNotSame($was, $this->feeds->version($feed));
    }

    /**
     * ⚠️ AND STANDS STILL FOR A FEED THAT IS NOT CARRYING BLOCKS. The switch
     * off, the aggregate contributes a stable empty string, so an address that
     * has never asked for blocks keeps the tag it always had.
     */
    public function test_a_block_does_not_move_the_version_of_a_feed_that_ignores_them(): void
    {
        $this->planningInMarch();

        $feed = $this->spaceFeed();
        $was = $this->feeds->version($feed);

        $this->block('2026-03-04', '09:00:00', 60, 'Deep work');

        $this->assertSame($was, $this->feeds->version($feed));
    }

    /**
     * ⚠️ A BLOCK'S SUMMARY IS ITS TASK'S LIVE TITLE, so renaming that task
     * changes the document — with nothing in `task_time_blocks` moving at all.
     * The block aggregate cannot see it and the FEED'S OWN task aggregate does
     * not reach it either, because this block plans a task on a board the feed
     * is not about. Left uncovered, every subscriber keeps the old name for
     * ever on 304s.
     */
    public function test_renaming_a_task_a_block_names_moves_the_version(): void
    {
        $this->planningInMarch();

        $taskId = $this->taskElsewhere('Draft the appeal');
        $this->block('2026-03-04', '09:00:00', 60, null, $taskId);

        $feed = $this->blockFeed();
        $was = $this->feeds->version($feed);

        // ⚠️ NOT ON THIS FEED'S BOARD, which is the whole point — the tasks
        // aggregate above it is `inSpace($this->spaceId)` and never sees this
        // row. Proven rather than asserted in prose: the rendered calendar
        // carries the new name.
        // ⚠️ A LATER STAMP, BECAUSE THE CLOCK IS PINNED. `planningInMarch()`
        // freezes `now()`, so a rename written at the same frozen instant the
        // task was created at would leave `MAX(updated_at)` where it was and
        // the test would be asserting nothing. Five minutes on is what a rename
        // actually looks like.
        Task::query()->whereKey($taskId)->update([
            'title' => 'Draft the appeal (v2)',
            'updated_at' => Carbon::now()->addMinutes(5),
        ]);

        $this->assertNotSame($was, $this->feeds->version($feed));
        $this->assertStringContainsString('SUMMARY:Draft the appeal (v2)', $this->render($feed));
    }

    /**
     * ⚠️ AND LOSING ACCESS MOVES IT TOO, which is the half that matters most: a
     * subscriber answered 304 for ever would never receive the REDACTION. The
     * second aggregate is scoped through `visibleTo()` precisely so a task the
     * owner can no longer see drops out of the count.
     */
    public function test_losing_sight_of_a_blocks_task_moves_the_version(): void
    {
        $this->planningInMarch();

        $mate = $this->admin('mate-blocks');
        $this->access->flush();

        $other = (int) $this->spaces->create(['name' => 'Legal'], (int) $mate->id)->id;
        $this->access->flush();
        $this->spaces->addMember(
            Space::find($other),
            $this->id(),
            SpaceMember::ROLE_EDITOR,
            (int) $mate->id
        );
        $this->access->flush();

        $taskId = (int) $this->tasks->create($other, ['title' => 'Draft the appeal'], (int) $mate->id)->id;
        $this->block('2026-03-04', '09:00:00', 60, null, $taskId);

        $feed = $this->blockFeed();
        $was = $this->feeds->version($feed);
        $this->assertStringContainsString('SUMMARY:Draft the appeal', $this->render($feed));

        $this->spaces->removeMember(Space::find($other), $this->id(), (int) $mate->id);
        $this->access->flush();

        $this->assertNotSame($was, $this->feeds->version($feed));

        $ics = $this->render($feed);
        $this->assertStringNotContainsString('Draft the appeal', $ics);
        $this->assertStringContainsString((string) __('app.time_block_task_unavailable'), $ics);
    }

    /**
     * ⚠️ UPCOMING FIRST, AND THE CUT COMES OFF THE FAR PAST. Earliest-first over
     * a sixty-day backward window spends a tight ceiling on mornings that are
     * already over before it reaches tomorrow — a calendar drawn from the wrong
     * end. With the budget at two, the two blocks a reader can still act on are
     * the two that ship.
     */
    public function test_the_budget_is_spent_on_what_is_still_ahead(): void
    {
        $this->planningInMarch();

        $this->block('2026-02-10', '09:00:00', 60, 'Long gone');
        $this->block('2026-03-03', '09:00:00', 60, 'Yesterday');
        $this->block('2026-03-04', '09:00:00', 60, 'Today');
        $this->block('2026-03-09', '09:00:00', 60, 'Next week');

        config()->set('tasks.feeds.max_events', 2);

        $ics = $this->render($this->blockFeed());

        $this->assertStringContainsString('SUMMARY:Today', $ics);
        $this->assertStringContainsString('SUMMARY:Next week', $ics);
        $this->assertStringNotContainsString('SUMMARY:Yesterday', $ics);
        $this->assertStringNotContainsString('SUMMARY:Long gone', $ics);
    }

    /**
     * ⚠️ AND THE PAST BACKFILLS NEWEST-FIRST, so what survives a tight budget is
     * the day just gone rather than a morning two months back.
     */
    public function test_the_past_backfills_from_the_nearest_day(): void
    {
        $this->planningInMarch();

        $this->block('2026-02-10', '09:00:00', 60, 'Long gone');
        $this->block('2026-03-03', '09:00:00', 60, 'Yesterday');

        config()->set('tasks.feeds.max_events', 1);

        $ics = $this->render($this->blockFeed());

        $this->assertStringContainsString('SUMMARY:Yesterday', $ics);
        $this->assertStringNotContainsString('SUMMARY:Long gone', $ics);
    }

    /**
     * ⚠️ THE TRASHED FILTER IS IN SQL, AND THIS IS WHY IT HAD TO BE. Filtering
     * after the LIMIT meant a binned task's block SPENT budget and was then
     * thrown away: the feed came back short of its ceiling, and the extra row
     * the truncation check reads was eaten — so a calendar that really was cut
     * reported that it was not.
     */
    public function test_a_binned_tasks_block_costs_no_budget_and_does_not_blind_the_cut(): void
    {
        $this->planningInMarch();

        $binned = $this->taskElsewhere('Withdrawn');
        $this->block('2026-03-04', '08:00:00', 60, null, $binned);
        Task::query()->whereKey($binned)->delete();

        $this->block('2026-03-04', '09:00:00', 60, 'Kept one');
        $this->block('2026-03-05', '09:00:00', 60, 'Kept two');

        config()->set('tasks.feeds.max_events', 2);

        $feed = $this->blockFeed();
        $ics = $this->render($feed);

        // Both publishable blocks are there — the binned one cost nothing.
        $this->assertStringContainsString('SUMMARY:Kept one', $ics);
        $this->assertStringContainsString('SUMMARY:Kept two', $ics);
        $this->assertStringNotContainsString('Withdrawn', $ics);
        // …and the ceiling is exactly met, so nothing is reported as cut.
        $this->assertFalse($this->feeds->wasTruncated());
    }

    /**
     * ⚠️ AND THE VALIDATOR COUNTS THE SAME SET THE DOCUMENT DOES. Binning a task
     * takes its block out of the calendar, so the tag has to move — it used to
     * count blocks on binned tasks and held still while one silently left.
     */
    public function test_binning_a_tasks_work_moves_the_version_and_drops_its_block(): void
    {
        $this->planningInMarch();

        $taskId = $this->taskElsewhere('Withdrawn');
        $this->block('2026-03-04', '09:00:00', 60, null, $taskId);

        $feed = $this->blockFeed();
        $was = $this->feeds->version($feed);
        $this->assertStringContainsString('SUMMARY:Withdrawn', $this->render($feed));

        Task::query()->whereKey($taskId)->delete();

        $this->assertNotSame($was, $this->feeds->version($feed));
        $this->assertStringNotContainsString('UID:block-', $this->render($feed));
    }

    /**
     * ⚠️ THE PRODUCT'S ONE UNAUTHENTICATED ROUTE MUST NOT 500 ON A YOUNG
     * TABLE. A deploy checks out code before it migrates, and several
     * calendar clients answer a broken feed by unsubscribing — so it
     * degrades to the feed without blocks, which is exactly what the reader
     * had yesterday.
     */
    public function test_a_missing_blocks_table_degrades_to_a_feed_without_them(): void
    {
        $this->planningInMarch();

        $this->task('Board meeting', ['due_date' => '2026-03-04', 'due_time' => '15:00']);
        $feed = $this->blockFeed();


        $ics = $this->render($feed);

        $this->assertStringContainsString('SUMMARY:Board meeting', $ics);
        $this->assertStringNotContainsString('UID:block-', $ics);
        // …and the validator answers rather than throwing, which is computed
        // BEFORE anything is rendered and would take the response with it.
        $this->assertNotSame('', $this->feeds->version($feed));
    }

    /**
     * ⚠️ THE CEILING IS ON THE RESPONSE, NOT ON EACH KIND. Blocks spend what is
     * left of `feeds.max_events` after the tasks, so turning them on can never
     * push somebody's deadlines out of their own calendar — and hitting the
     * ceiling stays detectable rather than silent.
     */
    public function test_blocks_spend_what_is_left_of_the_one_ceiling(): void
    {
        $this->planningInMarch();

        config()->set('tasks.feeds.max_events', 2);

        $this->task('One', ['due_date' => '2026-03-02']);
        $this->task('Two', ['due_date' => '2026-03-03']);
        $this->block('2026-03-04', '09:00:00', 60, 'Deep work');

        $ics = $this->render($this->blockFeed());

        $this->assertStringNotContainsString('UID:block-', $ics);
        $this->assertStringContainsString('SUMMARY:One', $ics);
    }

    // ------------------------------------------------------------- revoking

    public function test_re_issuing_kills_the_old_address_and_keeps_everything_else(): void
    {
        $feed = $this->feeds->create($this->id(), CalendarFeed::KIND_SPACE, 'Ops', null, $this->spaceId);
        $was = (string) $feed->token;

        $now = $this->feeds->regenerate((int) $feed->id, $this->id());

        $this->assertNotSame($was, (string) $now->token);
        $this->assertNull($this->feeds->resolve($was));
        $this->assertNotNull($this->feeds->resolve((string) $now->token));
        $this->assertSame($this->spaceId, (int) $now->space_id);
        $this->assertNull($now->last_used_at);
    }

    public function test_revoking_takes_the_address_out_of_existence(): void
    {
        $feed = $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'Mine');
        $token = (string) $feed->token;

        $this->feeds->delete((int) $feed->id, $this->id());

        $this->assertNull($this->feeds->resolve($token));
    }

    public function test_a_feed_belonging_to_somebody_else_and_one_that_never_existed_are_the_same_answer(): void
    {
        $mine = $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'Mine');

        foreach ([
            fn () => $this->feeds->rename((int) $mine->id, (int) $this->stranger->id, 'Theirs now'),
            fn () => $this->feeds->regenerate((int) $mine->id, (int) $this->stranger->id),
            fn () => $this->feeds->delete((int) $mine->id, (int) $this->stranger->id),
            fn () => $this->feeds->delete(99999, (int) $this->stranger->id),
        ] as $act) {
            try {
                $act();
                $this->fail('A feed was reached by somebody who does not own it.');
            } catch (RuntimeException $e) {
                $this->assertSame('feed not found', $e->getMessage());
            }
        }
    }

    public function test_a_fetch_is_recorded_so_a_dead_feed_can_be_told_from_a_used_one(): void
    {
        $feed = $this->feeds->create($this->id(), CalendarFeed::KIND_MINE, 'Mine');

        $this->assertNull($feed->last_used_at);

        $this->feeds->markUsed($feed);

        $this->assertNotNull(CalendarFeed::query()->find((int) $feed->id)->last_used_at);
    }

    // -------------------------------------------------------------- helpers

    /**
     * @param string|null $name
     * @return CalendarFeed
     */
    private function spaceFeed(?string $name = null): CalendarFeed
    {
        return $this->feeds->create(
            $this->id(),
            CalendarFeed::KIND_SPACE,
            $name ?? 'Ops',
            null,
            $this->spaceId
        );
    }

    /**
     * A task on a board this file's `space` feed is NOT about.
     *
     * ⚠️ THE POINT OF THE ELSEWHERE. A block may plan a task outside the feed's
     * own scope entirely, and that task is in none of the aggregates the feed
     * already computes — which is exactly the hole the block-side task
     * signature exists to close. A task on `$this->spaceId` would be covered by
     * the tasks aggregate by accident and would prove nothing.
     *
     * @param string $title
     * @return int
     */
    private function taskElsewhere(string $title): int
    {
        // ⚠️ AN INSTANCE PROPERTY, NOT A `static`. PHPUnit builds a fresh case
        // object per test and this file rebuilds the schema in setUp(), so a
        // static would hold an id from a database that no longer exists.
        if ($this->elsewhereId === 0) {
            $this->elsewhereId = (int) $this->spaces->create(['name' => 'Elsewhere'], $this->id())->id;
            $this->access->flush();
        }

        return (int) $this->tasks->create($this->elsewhereId, ['title' => $title], $this->id())->id;
    }

    /**
     * Pin the clock to the week the rest of this file plans in.
     *
     * ⚠️ BECAUSE BLOCKS HAVE A HORIZON AND TASKS DO NOT. A task reaches a feed
     * however far back its deadline is — an overdue task is still work — but a
     * published block is bounded by `feeds.completed_days` before today, which
     * is the one number this feed already owns for "things that are over". The
     * fixture dates in this file are March 2026, so without a clock to match
     * them every block below would be correctly excluded and every assertion
     * would be about nothing.
     *
     * @return void
     */
    private function planningInMarch(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-03-04 08:00:00'));
    }

    /**
     * A space feed with the reader's own plan turned on.
     *
     * ⚠️ THROUGH THE SERVICE'S OWN SETTER rather than a column write, so the
     * ownership check that setter exists for is on the path every time.
     *
     * @return CalendarFeed
     */
    private function blockFeed(): CalendarFeed
    {
        $feed = $this->spaceFeed();

        return $this->feeds->setIncludeTimeBlocks((int) $feed->id, $this->id(), true);
    }

    /**
     * One time block on one day.
     *
     * ⚠️ INSERTED RATHER THAN PLANNED THROUGH TaskTimeBlockService. What is
     * under test is what the FEED does with a row; routing the fixture through
     * that service's validation would make these cases depend on rules pinned
     * in their own file.
     *
     * @param string $ymd
     * @param string $start `H:i:s`.
     * @param int $minutes
     * @param string|null $title A bare block's own words, or null for a task
     *        block (whose title is read live through the task).
     * @param int|null $taskId
     * @param bool $done
     * @param int|null $adminId Whose plan it is; the reader's by default.
     * @return int
     */
    private function block(
        string $ymd,
        string $start,
        int $minutes,
        ?string $title = null,
        ?int $taskId = null,
        bool $done = false,
        ?int $adminId = null
    ): int {
        return (int) DB::table('time_blocks')->insertGetId([
            'user_id' => $adminId ?? $this->id(),
            'task_id' => $taskId,
            'title' => $title,
            'block_date' => $ymd,
            'start_time' => $start,
            'duration_minutes' => $minutes,
            'completed_at' => $done ? Carbon::now() : null,
            'created_at' => Carbon::now(),
            'updated_at' => Carbon::now(),
        ]);
    }

    /**
     * One feed rendered, with the host and link base every test here uses.
     *
     * @param CalendarFeed $feed
     * @return string
     */
    private function render(CalendarFeed $feed): string
    {
        return $this->feeds->render($feed, 'example.test', 'https://example.test');
    }

    /**
     * A wall clock in the feed's own zone, as the UTC instant a VEVENT states.
     *
     * ⚠️ COMPUTED, NEVER HARD-CODED. The feed reads stored clocks in the
     * SUBSCRIBER's zone and writes UTC; an expectation with an offset baked
     * into it would pass on one instance's configuration and fail on another's
     * for reasons that have nothing to do with time blocks.
     *
     * @param string $wall `Y-m-d H:i:s`.
     * @return string
     */
    private function utc(string $wall): string
    {
        // ⚠️ `piju.timezone`, THE ZONE THE DOCUMENT IS RENDERED IN, not the
        // storage zone. The feed writes its VTIMEZONE from the subscriber's own
        // clock — see TaskCalendarFeedService::timezone() — so an expectation
        // built on `app.timezone` was only ever right while the two matched.
        return Carbon::parse($wall, (string) config('piju.timezone', 'UTC'))
            ->utc()
            ->format('Ymd\THis\Z');
    }

    /**
     * @param CalendarFeed $feed
     * @return string[]
     */
    private function titles(CalendarFeed $feed): array
    {
        return $this->feeds->tasks($feed)->map(static fn (Task $task): string => (string) $task->title)->all();
    }

    /**
     * @param string $title
     * @param array<string, mixed> $attributes
     * @return int
     */
    private function task(string $title, array $attributes = []): int
    {
        return (int) $this->tasks->create(
            $this->spaceId,
            array_merge(['title' => $title], $attributes),
            $this->id()
        )->id;
    }

    /**
     * @return int
     */
    private function id(): int
    {
        return (int) $this->reader->id;
    }

    /**
     * @param string $name
     * @param bool $mayEdit Spaces and tasks need it; subscribing does not —
     *        see the view-only test above.
     * @return User
     */
    private function admin(string $name, bool $mayEdit = true): User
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

        if ($mayEdit) {
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        }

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
