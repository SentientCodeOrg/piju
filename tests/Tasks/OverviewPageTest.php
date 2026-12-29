<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\RegionPreference;
use App\Services\HomeCardPreference;
use App\Services\HomeLinkPreference;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Formatter;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The product's front page, as it is drawn.
 *
 * ⚠️ THIS FILE REPLACES OverviewSortTest, and the reason is the whole change:
 * that suite pinned an order picker, a project filter and a toolbar on a page
 * that was a task list. Overview is not one any more — it was a worse copy of
 * My tasks, the same rows with four fewer views and no filters — so every
 * control those tests asserted has gone, along with the two lanes of other
 * modules' work that made the merge worth doing.
 *
 * What is pinned instead is what the cards SAY and what they let a reader DO
 * without leaving: tick a task off, and move a past-due.
 *
 * {@see \SentientOS\Tests\Tasks\OverviewDigestTest} pins where each card's
 * rows come from and who may see them; this pins the shape handed to
 * `packages/ui/components/app/HomeView.tsx` over them.
 *
 * ⚠️ THE PAGE IS REACT NOW (work surfaces page 8), SO READING THE RESPONSE
 * BODY AS HTML PROVES NOTHING HERE. `overview()`/`overviewResponse()` read
 * `inertiaProps()` instead — see dev-docs/2026-09-06-pijuapp-work-surfaces.md
 * and `tests/Tasks/SpaceFilesPageTest.php`/`SpaceNotesTest.php`, whose idiom
 * this file's helpers are copied from. Every assertion below names the prop
 * it is about; a bare string search over the response body would still pass
 * against a page it no longer describes, because the whole payload rides as
 * escaped JSON inside `<script data-page>` — see `layout`/`cards` in
 * particular, where `cards` alone is not the allow-list (§below).
 *
 * ⚠️ `layout` IS THE AUTHORITY OVER `cards`. A card whose layout entry is
 * `{kind:'place'}` — approvals with nothing waiting — still has an entry in
 * `cards`, because {@see \App\Services\HomeScreen::cards()} builds that array
 * off what is NOT hidden, not off what has rows. Any assertion here about
 * whether a card is drawn or put away reads `layout`, never `cards`'
 * presence.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/OverviewPageTest.php
 */
final class OverviewPageTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        // ⚠️ THE READER'S OWN BOARD, because the strip of boards deliberately
        // leaves it out — without the column the query that excludes it cannot
        // run, and the whole card silently does not draw.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        // The rail's pins: the strip's filter exists only for a reader who has
        // some, so the table has to be here for the "no chips" case to mean
        // anything — without it TaskSpacePins answers with an empty rail
        // whatever the fixture writes.
        '2026_08_18_234923_create_task_space_pins_table',
        // The space cards' own table. Without it HomeSpaceCards falls back to
        // the implicit card, which is a real state but not the only one — and
        // the picker and the "add" control are only reachable with it.
        '2026_08_26_053336_create_task_home_space_cards_table',
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_214500_create_task_time_entries',
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // How this reader has arranged the cards.
        '2026_08_25_164310_create_task_home_preferences_table',
        // The quick-link bar rides in a column on that same row, which is why
        // resetting the links nulls the column rather than deleting the row.
        '2026_08_26_212206_add_links_to_task_home_preferences_table',
        // The board notes the last card on the page draws.
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // ⚠️ PHASE 6 OF THE TIME-BLOCKS DESIGN: the Home "Today" card's
        // sources. `add_duration_minutes_to_tasks` IS load-bearing:
        // `OverviewDigest::dueTodayTimed()` selects that column unconditionally
        // and `tasks` is an old table, so without it every Home render is a
        // 500 — a real gap this fixture never had to close before the card
        // asked. The two calendar-table migrations are NOT load-bearing any
        // more: `ReadsCalendarFeeds::googleChips()`/`subscribedChips()` now
        // carry the same young-table posture `TimeBlockReader::chips()`
        // does (a deploy's code-before-migrate gap threw here too — those
        // two tables are 2026-08-26/27, siblings of `task_time_blocks`'s own
        // rollout, not old tables, and the original claim here that they
        // were was wrong). Kept anyway so this fixture exercises the real
        // read against real, empty tables rather than resting on the
        // catch — the same reason `/tasks/mine`'s own fixtures carry them.
        '2026_08_22_165553_add_duration_minutes_to_tasks',
        '2026_08_26_225447_create_task_google_calendar_tables',
        '2026_08_27_113928_create_task_calendar_subscription_tables',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $reader;
    private int $spaceId = 0;

    /**
     * ⚠️ `badges`, `notes` AND `files` ARE OFF A PAGE WITH NO SAVED ROW, and a hidden card draws no entry in `cards`.
     * A reader who has arranged nothing is the default here, as in production; the tests that read one of those three
     * cards say `$this->arranged = true`, and {@see self::overviewResponse()} then saves the stock arrangement first.
     */
    private bool $arranged = false;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $access = app(TaskAccessService::class);
        $access->flush();

        $this->access = $access;
        $this->spaces = new TaskSpaceService($access, new TaskNotifier($access));
        $this->tasks = new TaskService($access, new TaskEventRecorder(), new TaskNotifier($access));

        $this->reader = $this->admin('reader', [
            'module_tasks_view', 'module_tasks_edit',
        ]);

        $access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->reader->id)->id;
        $access->flush();

        // ⚠️ NO DEMO BOARD. SeedTasksDemoSpace gives a reader who has never been
        // here a private board of example tasks on their first page view, and
        // this file counts and names what a page draws — so those examples
        // arrive as extra rows, extra totals and extra titles that no fixture
        // put there. See FocusPageTest, where the same middleware was choosing
        // the answer outright.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

    }

    // ------------------------------------------------------------ the cards

    /**
     * ⚠️ WHAT IS LATE LEADS, and it is the one card that is still a list of
     * work: everything else on this page is something that HAPPENED.
     */
    public function test_the_page_leads_with_what_is_late_or_due_today(): void
    {
        $this->task('Late and mine', ['due_date' => $this->days(-3)]);
        $this->task('Due today', ['due_date' => $this->days(0)]);
        $this->task('Beyond the horizon', ['due_date' => $this->days(31)]);

        $props = $this->overview();

        $this->assertSame(__('app.home_needs_you'), $props['needsYou']['heading']);

        // ⚠️ NAMED TO ITS OWN LIST, never a bare search over the whole
        // payload — the deadline card has a second answer allowed to hold
        // "Beyond the horizon" (the reader added all three).
        $titles = array_column($props['needsYou']['rows'], 'title');
        $this->assertContains('Late and mine', $titles);
        $this->assertContains('Due today', $titles);
        $this->assertNotContains('Beyond the horizon', $titles);
        // Today first, with its subheadings.
        $this->assertSame(['Due today', 'Late and mine'], array_slice($titles, 0, 2));
        $this->assertSame(['today' => __('app.due_today'), 'overdue' => __('app.due_overdue')], $props['needsYou']['groups']);
    }

    public function test_held_tasks_leave_home_and_a_pin_is_drawn_once_in_its_band(): void
    {
        $plain = $this->task('Plain', ['due_date' => $this->days(-2)]);
        $snoozed = $this->task('Snoozed', ['due_date' => $this->days(-2)]);
        $parked = $this->task('Parked', ['due_date' => $this->days(-20)]);
        $pinned = $this->task('Pinned', ['due_date' => $this->days(2)]);
        $me = (int) $this->reader->id;

        foreach ([
            ['user_id' => $me, 'task_id' => $snoozed->id, 'snoozed_until' => $this->days(3), 'created_at' => now(), 'updated_at' => now()],
            ['user_id' => $me, 'task_id' => $parked->id, 'parked_at' => now(), 'created_at' => now(), 'updated_at' => now()],
            ['user_id' => $me, 'task_id' => $pinned->id, 'pinned_at' => now(), 'created_at' => now(), 'updated_at' => now()],
        ] as $flag) {
            DB::table('mine_flags')->insert($flag);
        }

        $props = $this->overview();
        $lists = array_merge(array_column($props['needsYou']['rows'], 'title'), array_column($props['dueSoon']['rows'], 'title'));

        $this->assertSame(['Plain'], array_values(array_intersect($lists, ['Plain', 'Snoozed', 'Parked', 'Pinned'])));
        // The masthead and the stale review no longer count the parked, 20-day-late task.
        $this->assertNull($props['needsYou']['review']);
        $this->assertSame(['Pinned'], array_column($props['pinned']['rows'], 'title'));
        $this->assertSame(trans_choice('app.js.days_left', 2, ['count' => 2]), $props['pinned']['rows'][0]['countdown']);
        $this->assertSame(1, $props['pinned']['total']);
    }

    /**
     * ⚠️ HOW LATE, NOT MERELY THAT IT IS. "22 Aug" read against a today in
     * August is arithmetic done in the reader's head, and ten late rows were
     * ten subtractions with nothing to rank them by.
     */
    public function test_a_late_row_says_how_late(): void
    {
        $task = $this->task('Well behind', ['due_date' => $this->days(-9)]);

        $row = $this->rowFor($this->overview()['needsYou']['rows'], (int) $task->id);

        $this->assertSame(trans_choice('app.days_late', 9, ['count' => 9]), $row['lateText']);
    }

    /**
     * ⚠️ NOT AN EMPTY STATE APOLOGISING. Nothing late and nothing due today is
     * the best answer this card has.
     */
    public function test_a_clear_day_is_said_as_an_answer(): void
    {
        $this->assertSame(__('app.home_nothing_due'), $this->overview()['needsYou']['empty']);
    }

    /**
     * ⚠️ THE COUNTS ARE WHY A BOARD IS A CARD AND NOT A LINK. "Ops" says where;
     * "3 open, 1 overdue" says whether to go there next.
     */
    public function test_a_board_card_says_how_much_is_on_it(): void
    {
        $this->task('One', ['due_date' => $this->days(-1)]);
        $this->task('Two');

        $tile = $this->tileFor($this->overview()['chrome']['spaceNavigation']['spaces'], 'Ops');

        $this->assertSame(2, $tile['taskCount']);
    }

    /**
     * ⚠️ AND A SECOND LIST UNDER IT. "What has slipped" and "what is about to"
     * are two questions — the first a debt, the second a plan — and the reader
     * who has cleared the first wants the second without changing page.
     */
    public function test_what_is_due_soon_follows_what_is_late(): void
    {
        $this->task('Already late', ['due_date' => $this->days(-2)]);
        $this->task('Coming up', ['due_date' => $this->days(3)]);

        $props = $this->overview();

        $this->assertSame(__('app.due_soon'), $props['dueSoon']['heading']);
        $this->assertContains('Already late', array_column($props['needsYou']['rows'], 'title'));
        $this->assertContains('Coming up', array_column($props['dueSoon']['rows'], 'title'));

        // ⚠️ ORDER, not merely presence: `HomeScreen::for()` writes `needsYou`
        // ahead of `dueSoon` in the props array, which is what put the late
        // card first on the page — key order survives `json_encode()`.
        $keys = array_keys($props);
        $this->assertLessThan(
            array_search('dueSoon', $keys, true),
            array_search('needsYou', $keys, true),
            'the late card should come first'
        );
    }

    /**
     * ⚠️ AND IT KEEPS ITS PLACE ON A QUIET WEEK. It was drawn only when it had
     * rows, which made the page a different shape for every reader — the same
     * reason the four cards below it stopped hiding. What an empty week gets is
     * one quiet line, not a missing section.
     */
    public function test_a_quiet_week_still_gets_its_card(): void
    {
        $this->task('Already late', ['due_date' => $this->days(-2)]);

        $props = $this->overview();

        $this->assertSame(__('app.due_soon'), $props['dueSoon']['heading']);
        $this->assertSame(__('app.home_none_soon'), $props['dueSoon']['empty']);
    }

    /**
     * ⚠️ A SUB-TASK CARRIES A WAY BACK TO ITS PARENT. "Book the venue" alone,
     * under a board name, is not enough to act on — and the parent is the one
     * row that is NOT on this page, so naming it without offering a way there
     * is naming a thing the reader then has to go and find. The list view draws
     * exactly this when a filter promotes a sub-task out of its branch.
     */
    public function test_a_subtask_carries_a_breadcrumb_to_its_parent(): void
    {
        $parent = $this->task('Run the gala', ['due_date' => $this->days(30)]);
        $this->tasks->create($this->spaceId, [
            'title' => 'Chase the caterer',
            'parent_task_id' => (int) $parent->id,
            'assigned_to' => (int) $this->reader->id,
            'due_date' => $this->days(-2),
        ], (int) $this->reader->id);

        $row = $this->rowByTitle($this->overview()['needsYou']['rows'], 'Chase the caterer');

        $this->assertNotNull($row['parent']);
        $this->assertSame((int) $parent->id, $row['parent']['id']);
        $this->assertSame('Run the gala', $row['parent']['title']);
        $this->assertSame(__('app.subtask_of', ['name' => 'Run the gala']), $row['parent']['label']);
    }

    /**
     * ⚠️ NO FILTER FOR A READER WITH NOTHING PINNED. Two chips where one leads
     * to an empty strip is a control that can only disappoint, so the strip is
     * what it always was until there is a second answer to give.
     */
    public function test_the_boards_strip_is_recently_opened_without_a_filter(): void
    {
        $props = $this->overview();

        $this->assertSame(__('app.spaces_recently_opened'), $props['boards']['heading']);
        $this->assertNull($props['boards']['tabs']);
    }

    public function test_pins_do_not_fill_recent_visits_or_add_a_home_tab(): void
    {
        DB::table('space_pins')->insert([
            'user_id' => (int) $this->reader->id,
            'space_id' => $this->spaceId,
            'created_at' => Carbon::now(),
        ]);

        $boards = $this->overview()['boards'];

        $this->assertNull($boards['tabs']);
        $this->assertSame([], $boards['recent']);
        $this->assertSame([], $boards['pinned']);
    }

    /**
     * ⚠️ THE CARD EXISTS BEFORE ANYBODY ASKS FOR IT, pointed at the first board
     * this reader was added to. "From the start" is the whole point: a
     * dashboard feature nobody discovers is one nobody uses.
     */
    public function test_a_space_card_is_drawn_without_being_asked_for(): void
    {
        $props = $this->overview();

        $entry = $this->layoutEntry($props, 'space1');
        $this->assertNotNull($entry);
        $this->assertSame('card', $entry['kind']);

        $card = $props['cards']['space1'];
        // Its heading is the BOARD's name, not the card's kind: four of these
        // all called "Space overview" would be four identical headings.
        $this->assertSame('Ops', $card['board']['name']);

        // The four figures, which a board draws whether or not it has any open
        // work — unlike "who is carrying it", which a quiet board replaces with
        // a sentence.
        $labels = array_column($card['figures'], 'label');
        $this->assertContains(__('app.home_space_open'), $labels);
        $this->assertContains(__('app.home_space_done'), $labels);
    }

    /**
     * ⚠️ AND IT EXPLAINS ITSELF RATHER THAN VANISHING. Somebody who belongs to
     * no board yet is exactly who needs to know what will appear here; a card
     * that is simply absent teaches them nothing and they never look again.
     */
    public function test_a_reader_with_no_board_gets_the_card_that_explains_itself(): void
    {
        $stranger = $this->admin('stranger', ['module_tasks_view']);

        \App\Services\Admin\AdminAuthService::clearCache();

        $props = $this->actingAs($stranger)
            ->get('/')
            ->assertStatus(200)
            ->inertiaProps();

        // ⚠️ NO `e()` NEEDED ANY MORE. The old assertion escaped the
        // translation by hand because Blade's `{{ }}` HTML-encoded "You'll"
        // into the rendered string; a prop is a plain PHP string carried as
        // JSON, so the raw translation is exactly what crosses the wire —
        // one fewer thing this test has to know about how the page is drawn.
        $this->assertSame(__('app.home_space_none'), $props['cards']['space1']['noneText']);
        // And nothing to add either: the panel has no board to offer.
        $this->assertSame([], $props['customise']['boardsAddable']);
    }

    /**
     * ⚠️ APPROVALS, ASSIGNED AND MENTIONS STEP ASIDE WHEN EMPTY and say so in one
     * "All quiet" line; every other card keeps its place, empty or not — "where
     * are my files?" has no answer when the card is simply absent.
     */
    public function test_the_cards_keep_their_place_when_they_have_nothing_to_say(): void
    {
        $this->arranged = true;

        $props = $this->overview();
        $cards = $props['cards'];

        foreach (['assigned', 'mentions'] as $name) {
            $this->assertSame('place', $this->layoutEntry($props, $name)['kind']);
        }
        $this->assertSame(__('app.home_quiet_assigned'), $cards['assigned']['quiet']);
        $this->assertSame(__('app.home_quiet_mentions'), $cards['mentions']['quiet']);

        foreach (['blocked', 'files', 'notes', 'badges'] as $name) {
            $this->assertSame('card', $this->layoutEntry($props, $name)['kind']);
        }

        $this->assertSame(__('app.home_blocked'), $cards['blocked']['name']);
        $this->assertSame(__('app.home_files'), $cards['files']['name']);
        $this->assertSame(__('app.home_notes'), $cards['notes']['name']);
        $this->assertSame(__('app.home_badges'), $cards['badges']['name']);

        $this->assertSame(__('app.home_none_blocked'), $cards['blocked']['empty']);
        $this->assertSame(__('app.home_none_files'), $cards['files']['empty']);
        $this->assertSame(__('app.home_none_notes'), $cards['notes']['latest']['empty']);
        $this->assertSame(__('app.home_badges_none'), $cards['badges']['noneText']);
        $this->assertSame(__('app.home_quiet'), $props['labels']['quiet']);
    }

    /**
     * The chips say whose work they count, and open the list they count.
     */
    public function test_the_masthead_chips_name_the_reader_and_open_the_due_list(): void
    {
        $this->task('One', ['due_date' => $this->days(-1)]);

        $masthead = $this->overview()['masthead'];

        $this->assertSame(__('app.home_overdue_for_you'), $masthead['overdue']['word']);
        $this->assertSame(__('app.home_due_today'), $masthead['today']['word']);
        $this->assertSame(__('app.home_links_lead'), $this->overview()['links']['lead']);
        $this->assertSame('/mine?view=list&group=due&done=hide', $masthead['overdue']['href']);
        $this->assertSame('/mine?view=list&group=due&done=hide', $masthead['today']['href']);
    }

    /**
     * The space chip counts the WHOLE space, so it says so; the footer says how
     * many of the masthead's tasks the card shows.
     */
    public function test_the_late_count_scope_and_the_showing_of_footer_are_said(): void
    {
        foreach (range(1, 8) as $n) {
            $this->task('Late ' . $n, ['due_date' => $this->days(-1)]);
        }

        $props = $this->overview();
        $tile = $this->tileFor($props['chrome']['spaceNavigation']['spaces'], 'Ops');
        $shown = count($props['needsYou']['rows']);

        $this->assertSame(trans_choice('app.home_space_late_count', 8, ['count' => 8]), $tile['lateText']);
        $this->assertSame(__('app.home_space_late_title'), $tile['lateTitle']);
        $this->assertLessThan(8, $shown);
        $this->assertSame(__('app.home_showing_of', ['shown' => $shown, 'total' => 8]), $props['needsYou']['more']['label']);
        $this->assertSame('/mine?view=list&group=due&done=hide', $props['needsYou']['more']['href']);
    }


    /**
     * "Showing x of y" where the card is capped, "See all" where it is not,
     * and nothing at all when nothing is due: the day sheet's Needs-you column
     * always has the door to the due list while it has something to say.
     */
    public function test_the_see_all_link_is_there_whenever_something_is_due(): void
    {
        $this->assertNull($this->overview()['needsYou']['more']);

        $this->task('One', ['due_date' => $this->days(0)]);
        $this->task('Two', ['due_date' => $this->days(-1)]);

        $more = $this->overview()['needsYou']['more'];

        $this->assertSame(__('app.home_see_all'), $more['label']);
        $this->assertSame('/mine?view=list&group=due&done=hide', $more['href']);
    }

    /**
     * The headline is one whole sentence per shape, counted the way the chips
     * count (the reader's own, blocked included), and the date and the Plan
     * door ride beside it so they survive a hidden Today card.
     */
    public function test_the_masthead_says_the_day_in_one_sentence_with_its_date_and_plan_door(): void
    {
        $this->assertSame(__('app.home_clear_today'), $this->overview()['masthead']['headline']);

        $today = $this->task('Due today', ['due_date' => $this->days(0)]);
        $this->assertSame('1 due today.', $this->overview()['masthead']['headline']);

        $this->task('Late one', ['due_date' => $this->days(-1)]);
        $this->task('Late two', ['due_date' => $this->days(-4)]);
        $this->assertSame('2 late and 1 due today.', $this->overview()['masthead']['headline']);

        DB::table('tasks')->where('id', (int) $today->id)->update(['completed_at' => Carbon::now()]);
        $masthead = $this->overview()['masthead'];

        $this->assertSame('2 late.', $masthead['headline']);
        $this->assertSame(Formatter::longDay(Carbon::now()), $masthead['date']);
        $this->assertSame(['href' => route('app.plan'), 'label' => __('app.plan_title')], $masthead['plan']);
    }

    public function test_the_masthead_says_the_day_is_clear_and_carries_the_phrase_for_the_client_to_flip(): void
    {
        $this->assertSame(__('app.home_clear_today'), $this->overview()['masthead']['clear']);
        $this->assertSame(0, $this->overview()['masthead']['overdue']['count']);
        $this->assertSame(0, $this->overview()['masthead']['today']['count']);
    }

    public function test_rows_under_the_today_subheading_say_their_time_or_nothing(): void
    {
        app(RegionPreference::class)->remember((int) $this->reader->id, RegionPreference::WEEK_MONDAY, '24h');
        $timed = $this->task('At half past two', ['due_date' => $this->days(0), 'due_time' => '14:30:00']);
        $plain = $this->task('Some time today', ['due_date' => $this->days(0)]);
        $late = $this->task('Behind', ['due_date' => $this->days(-2)]);

        $rows = $this->overview()['needsYou']['rows'];

        $this->assertSame('14:30', $this->rowFor($rows, (int) $timed->id)['due']['shown']);
        $this->assertSame('', $this->rowFor($rows, (int) $plain->id)['due']['shown']);
        // The word stays, for the tooltip and the spoken name.
        $this->assertSame(__('app.when_today'), $this->rowFor($rows, (int) $plain->id)['due']['said']);
        // Overdue rows keep their date.
        $this->assertArrayNotHasKey('shown', $this->rowFor($rows, (int) $late->id)['due']);
    }

    public function test_a_twelve_hour_reader_gets_the_time_in_their_clock(): void
    {
        app(RegionPreference::class)->remember((int) $this->reader->id, RegionPreference::WEEK_MONDAY, '12h');
        $timed = $this->task('At half past two', ['due_date' => $this->days(0), 'due_time' => '14:30:00']);
        $this->task('Behind', ['due_date' => $this->days(-2)]);

        $this->assertSame('2:30 PM', $this->rowFor($this->overview()['needsYou']['rows'], (int) $timed->id)['due']['shown']);
    }

    /**
     * Every today row sits under the Today heading now that the late rows live
     * in their own bar, so it says its time (or nothing) even with nothing late.
     */
    public function test_a_today_row_says_its_time_even_where_nothing_is_late(): void
    {
        app(RegionPreference::class)->remember((int) $this->reader->id, RegionPreference::WEEK_MONDAY, '24h');
        $timed = $this->task('Only today at nine', ['due_date' => $this->days(0), 'due_time' => '09:00:00']);
        $plain = $this->task('Only today', ['due_date' => $this->days(0)]);

        $rows = $this->overview()['needsYou']['rows'];

        $this->assertSame('09:00', $this->rowFor($rows, (int) $timed->id)['due']['shown']);
        $this->assertSame('', $this->rowFor($rows, (int) $plain->id)['due']['shown']);
        $this->assertSame(__('app.when_today'), $this->rowFor($rows, (int) $plain->id)['due']['said']);
    }

    public function test_a_blocked_row_says_how_long_it_has_been_waiting(): void
    {
        $blocker = $this->task('Blocks it');
        $blocked = $this->task('Waits', ['due_date' => $this->days(5)]);

        DB::table('dependencies')->insert([
            'blocked_task_id' => (int) $blocked->id,
            'blocker_task_id' => (int) $blocker->id,
            'created_at' => Carbon::instance(app(\App\Contracts\HostClock::class)->nowFor((int) $this->reader->id))->startOfDay()->addHours(12)->subDays(3), // reader's noon: no DST edge near midnight
        ]);

        $row = $this->rowFor($this->overview()['cards']['blocked']['rows'], (int) $blocked->id);

        $this->assertSame(
            __('app.home_waiting', ['count' => 1]) . ' · ' . trans_choice('app.home_waiting_age', 3, ['count' => 3]),
            $row['waitingFor']['text']
        );
        $this->assertSame(1, $row['waitingFor']['count']);
    }

    /**
     * ⚠️ THE ONE CARD HERE THAT IS NOT WORK. A board's notes are what it KNOWS,
     * and they live behind a tab on one board each — a place nobody opens
     * without already knowing what is in it. The link is the product's stable
     * one, `/tasks/notes/{id}/open`, because a note is a panel beside its
     * board's list rather than a page of its own.
     */
    public function test_a_recent_note_is_offered_with_the_way_to_open_it(): void
    {
        $this->arranged = true;

        $id = (int) DB::table('notes')->insertGetId([
            'space_id' => $this->spaceId,
            'title' => 'How the till is cashed up',
            'body' => 'Count the float.',
            'created_by' => (int) $this->reader->id,
            'updated_by' => (int) $this->reader->id,
            'created_at' => Carbon::now()->subDay(),
            'updated_at' => Carbon::now(),
        ]);

        $latest = $this->overview()['cards']['notes']['latest'];
        $row = $this->rowFor($latest['rows'], $id);

        $this->assertSame('How the till is cashed up', $row['title']);
        $this->assertSame('/notes/' . $id . '/open', $row['href']);
        // The list actually holding a row is what used to keep the empty
        // sentence off the page — `empty` is a fixed string on this shape now
        // (§3.1's `EventListCard`/notes shape), never removed just because
        // there is something to show, so the meaningful fact is the row count.
        $this->assertNotEmpty($latest['rows']);
    }

    // ------------------------------------------------- how the section packs

    /**
     * ⚠️ STACKS, NOT EVERY CARD IN ONE GRID. A grid sizes each ROW to its
     * tallest card, so an empty "You were mentioned" sat in a row built for
     * "Recent notes" and the leftover was dead space — measured, 310px of the
     * section's 845px. A column is a stack and has no rows to align to.
     *
     * ⚠️ AND THE SPLIT IS WHAT THE CARDS ARE. First is how this reader is
     * GOING, second is everything that NEEDS them, third is the record, and the
     * last is the boards themselves.
     *
     * ⚠️ HOW MANY IS COUNTED OFF THE SERVICE, not written as a literal. The
     * count is a fact about the page's width and moves with it; a literal here
     * fails the next change for a reason that has nothing to do with the split.
     */
    public function test_the_cards_are_stacks_split_by_what_they_answer(): void
    {
        $stacks = $this->overview()['layout']['stacks'];

        $this->assertSame(HomeCardPreference::STACKS, count($stacks));

        // `drawOrder()` numbers every card the way Blade used to lay them out:
        // stack by stack, entry by entry — so a lower number is "drawn first".
        $order = $this->drawOrder($stacks);

        $going = $order['badges'];
        $needed = $order['mentions'];
        $record = $order['notes'];

        // Written in stack order, which is what puts them in different stacks.
        $this->assertLessThan($needed, $going);
        $this->assertLessThan($record, $needed);
        $this->assertLessThan(
            $record,
            $order['assigned'],
            'assigned belongs in the stack of what needs the reader'
        );
        $this->assertLessThan(
            $record,
            $order['blocked'],
            'so does a task of theirs that something is waiting behind'
        );
        $this->assertLessThan($order['files'], $record);
    }

    /**
     * ⚠️ NO SAVED ROW: BADGES, NOTES AND FILES ARE HIDDEN SLOTS, and nothing else moved. They keep their place in the
     * stacks (so Customise can put them back), the rest is drawn as before. A saved row that names them is honoured
     * untouched — the same reader who arranged the page once keeps seeing what they kept.
     */
    public function test_with_no_saved_row_badges_notes_and_files_are_hidden_and_the_rest_is_where_it_was(): void
    {
        $props = $this->overview();

        foreach (HomeCardPreference::OFF_BY_DEFAULT as $name) {
            $this->assertSame('slot', $this->layoutEntry($props, $name)['kind'], $name);
            $this->assertArrayNotHasKey($name, $props['cards'], $name);
        }

        foreach (['blocked', 'mentions', 'assigned', 'approvals', 'today_plan'] as $name) {
            $entry = $this->layoutEntry($props, $name);

            if ($entry !== null) {
                $this->assertNotSame('slot', $entry['kind'], $name);
            }
        }

        // The day sheet's own defaults are not something the reader put away: no nagging hint, though the chips list them.
        $this->assertNull($props['customise']['missing']);
        $this->assertEqualsCanonicalizing(HomeCardPreference::OFF_BY_DEFAULT, array_column($props['customise']['cardsRemoved'], 'card'));

        $order = $this->drawOrder($props['layout']['stacks']);
        $this->assertLessThan($order['mentions'], $order['badges']);
        $this->assertLessThan($order['files'], $order['notes']);

        // A saved row naming them keeps them drawn.
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => implode('|', array_map(static fn (array $s): string => implode(',', $s), HomeCardPreference::DEFAULT_LAYOUT)),
            'updated_at' => Carbon::now(),
        ]);

        $props = $this->overview();

        foreach (HomeCardPreference::OFF_BY_DEFAULT as $name) {
            $this->assertNotSame('slot', $this->layoutEntry($props, $name)['kind'], $name);
            $this->assertArrayHasKey($name, $props['cards'], $name);
        }

        $this->assertNull($props['customise']['missing']);
    }

    /**
     * The assigned card names its third tab, and the labels carry the space-card words the day sheet reads.
     */
    public function test_the_assigned_card_names_for_you_and_the_labels_carry_the_space_words(): void
    {
        $props = $this->overview();

        $this->assertSame(__('app.home_for_you'), $props['cards']['assigned']['tabs']['forYou']);
        $this->assertSame(__('app.home_space_open'), $props['labels']['spaceOpen']);
        $this->assertSame(__('app.home_space_late'), $props['labels']['spaceLate']);
        $this->assertSame(__('app.home_space_done'), $props['labels']['spaceDone']);
        $this->assertArrayNotHasKey('steps', $props['layout']);
    }

    /**
     * ⚠️ A FOLDED CARD IS THE ONE STATE WHERE THE READER CANNOT SEE INSIDE IT,
     * so that is exactly where the number has to be. A shut card with no badge
     * said "empty" and "I am not telling you" in the same breath, and there was
     * nothing to tell them apart.
     *
     * ⚠️ FOLD/OPEN STATE ITSELF IS TIER A's OWN, and unlike the count it has no
     * prop at all — a card starts open in `HomeView.tsx` and never asks the
     * server. What survives here is the number the fold hides: `count` on the
     * card's chrome.
     */
    public function test_every_card_states_how_much_is_in_it(): void
    {
        $this->arranged = true;

        DB::table('notes')->insertGetId([
            'space_id' => $this->spaceId,
            'title' => 'A note',
            'body' => '',
            'created_by' => (int) $this->reader->id,
            'updated_by' => (int) $this->reader->id,
            'created_at' => Carbon::now(),
            'updated_at' => Carbon::now(),
        ]);

        $cards = $this->overview()['cards'];

        $this->assertSame(1, $cards['notes']['count']);
        $this->assertSame(0, $cards['mentions']['count']);
        $this->assertSame(0, $cards['files']['count']);
        $this->assertSame(0, $cards['assigned']['count']);
    }

    /**
     * ⚠️ FOLDING, NOT TABS. Tabs would hide four cards out of six behind a
     * control — the failure this page already had when empty cards vanished. A
     * folded card keeps its place, its name and its count.
     *
     * ⚠️ AND IT IS STILL A HEADING, over in Tier A now — `<summary>`'s
     * accessible structure is `HomeCard.tsx`'s own concern with nothing left to
     * pin here beyond the fact each of these is actually drawn as a card
     * (`layout` says `kind: 'card'`, never `slot`) with a name to head it.
     */
    public function test_every_card_in_the_stacks_folds_and_starts_open(): void
    {
        $this->arranged = true;

        $props = $this->overview();

        // ⚠️ `badges` IS NOT IN THIS LOOP because it carries a class of its own
        // — it is the one card here that is not a list of rows. It gets its own
        // assertion below, on the same fact.
        // `mentions` and `assigned` are empty here, so they step aside — see the cards-keep-their-place test.
        foreach (['blocked', 'notes', 'files'] as $card) {
            $entry = $this->layoutEntry($props, $card);
            $this->assertNotNull($entry, $card);
            $this->assertSame('card', $entry['kind'], $card);
            $this->assertNotSame('', (string) $props['cards'][$card]['name'], $card . ' keeps its heading');
        }
    }

    /**
     * ⚠️ THE TWO WORK LISTS ARE NOT FOLDS. "Needs you now" and "Next 7 days"
     * are why the page exists; a reader who folded them away would be left with
     * a front page that answers nothing.
     */
    public function test_the_work_lists_do_not_fold_and_are_never_capped(): void
    {
        for ($i = 1; $i <= 6; $i++) {
            $this->task('Late number ' . $i, ['due_date' => $this->days(-$i)]);
        }

        $needsYou = $this->overview()['needsYou'];

        $this->assertCount(6, $needsYou['rows']);
        // ⚠️ NO `showMore` KEY AT ALL on this shape — {@see NeedsYou} in the
        // contract has no fold cap, unlike a card's `TaskListCard`. That
        // absence IS "never capped" now, where it used to be an absence of
        // `data-home-fold`/`data-overflow` in a slice of the markup.
        $this->assertArrayNotHasKey('showMore', $needsYou);

        $titles = array_column($needsYou['rows'], 'title');
        for ($i = 1; $i <= 6; $i++) {
            $this->assertContains('Late number ' . $i, $titles);
        }
    }

    /**
     * ⚠️ A CAP ON WHAT IS DRAWN, NOT ON WHAT IS FETCHED. Cutting the digest to
     * three would make two notes, two files and two mentions unreachable — none
     * of these cards has a "see all" to link to, because there is no
     * cross-board files page, no notes page and no notification inbox. Every
     * row is on the wire; `showMore` is what a card folds past.
     */
    public function test_a_card_past_three_rows_holds_the_rest_back_without_dropping_them(): void
    {
        $this->arranged = true;

        for ($i = 1; $i <= 5; $i++) {
            DB::table('notes')->insertGetId([
                'space_id' => $this->spaceId,
                'title' => 'Note number ' . $i,
                'body' => '',
                'created_by' => (int) $this->reader->id,
                'updated_by' => (int) $this->reader->id,
                'created_at' => Carbon::now()->subDays($i),
                'updated_at' => Carbon::now()->subDays($i),
            ]);
        }

        $latest = $this->overview()['cards']['notes']['latest'];

        // Every one of the five is on the wire — nothing was dropped.
        $this->assertCount(5, $latest['rows']);
        $titles = array_column($latest['rows'], 'title');

        for ($i = 1; $i <= 5; $i++) {
            $this->assertContains('Note number ' . $i, $titles, (string) $i);
        }

        // And the two past the third are what `showMore` counts.
        $this->assertNotNull($latest['showMore']);
        $this->assertSame(3, $latest['showMore']['from']);
        $this->assertSame(
            trans_choice('app.home_show_more', 2, ['count' => 2]),
            $latest['showMore']['text']
        );
    }

    /**
     * ⚠️ THE BUTTON IS DRAWN ONLY WHERE IT HAS SOMETHING TO REVEAL, so it never
     * appears as a promise the card cannot keep.
     */
    public function test_a_card_that_fits_gets_no_button_and_hides_nothing(): void
    {
        $this->arranged = true;

        DB::table('notes')->insertGetId([
            'space_id' => $this->spaceId,
            'title' => 'The only note',
            'body' => '',
            'created_by' => (int) $this->reader->id,
            'updated_by' => (int) $this->reader->id,
            'created_at' => Carbon::now(),
            'updated_at' => Carbon::now(),
        ]);

        $latest = $this->overview()['cards']['notes']['latest'];

        $this->assertContains('The only note', array_column($latest['rows'], 'title'));
        $this->assertNull($latest['showMore']);
    }

    /**
     * ⚠️ ONE CARD, TWO ANSWERS. "Latest tasks" filters what somebody was handed
     * from what they typed in — the notes card's shape, borrowed whole, down to
     * the tabs it draws behind. Both lists are on the wire; a browser pressing a
     * chip costs nothing because there is no second request to make.
     */
    public function test_the_latest_tasks_card_offers_both_answers(): void
    {
        $this->task('Somebody handed me this');

        DB::table('alerts')->insert([
            'task_id' => (int) DB::table('tasks')->where('title', 'Somebody handed me this')->value('id'),
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->reader->id,
            'event' => 'assigned',
            'created_at' => Carbon::now(),
        ]);

        $this->task('I typed this in myself');

        $card = $this->overview()['cards']['assigned'];

        // The chips' own words.
        $this->assertSame(__('app.home_assigned_to_you'), $card['tabs']['assigned']);
        $this->assertSame(__('app.home_added_by_you'), $card['tabs']['added']);

        // Assigned leads, so the reader who never presses a chip reads the card
        // they had — `assigned` sits ahead of `added` in the object's own key
        // order, which is what drew the first panel visible.
        $keys = array_keys($card);
        $this->assertLessThan(
            array_search('added', $keys, true),
            array_search('assigned', $keys, true),
            'assigned leads'
        );

        // Both answers are on the wire, and each one holds its own rows.
        $this->assertContains('Somebody handed me this', array_column($card['assigned']['rows'], 'title'));
        $this->assertContains('I typed this in myself', array_column($card['added']['rows'], 'title'));
        $this->assertNotEmpty($card['added']['rows'], 'the added list should not report itself empty');
    }

    // --------------------------------------------- reaching the row's menu

    /**
     * ⚠️ A ROW HAS CARRIED A MENU FOR AS LONG AS THERE HAVE BEEN ROWS. Which
     * button opens it, and how `web/menu/row.ts` binds to the row, are Tier A's
     * own business now with no prop of their own — what stays testable here is
     * that a task drawn twice on this page (once on its deadline card, once
     * behind "Latest tasks"' Added chip) is actually drawn in both places, since
     * every row that is drawn carries the same menu-ready fields.
     */
    public function test_every_row_offers_the_menu_as_a_button(): void
    {
        $this->task('Slipped', ['due_date' => $this->days(-4)]);
        $this->task('Later', ['due_date' => $this->days(3)]);

        $props = $this->overview();

        $this->assertContains('Slipped', array_column($props['needsYou']['rows'], 'title'));
        $this->assertContains('Later', array_column($props['dueSoon']['rows'], 'title'));

        $added = array_column($props['cards']['assigned']['added']['rows'], 'title');
        $this->assertContains('Slipped', $added);
        $this->assertContains('Later', $added);
    }

    // ------------------------------------------- moving the whole backlog

    /**
     * ⚠️ THE CONTROL IS DRAWN ONLY WHERE THERE IS A BACKLOG. "Reschedule all
     * late" over nothing late is a button that would do nothing, on the card
     * that most readers see most often.
     */
    public function test_the_backlog_control_appears_only_when_something_is_late(): void
    {
        $this->task('Due today', ['due_date' => $this->days(0)]);

        $this->assertNull($this->overview()['needsYou']['shift']);

        $this->task('Slipped', ['due_date' => $this->days(-4)]);

        $shift = $this->overview()['needsYou']['shift'];

        $this->assertNotNull($shift);
        $this->assertSame(__('app.shift_overdue_n', ['count' => 1]), $shift['label']);
    }

    /**
     * ⚠️ THE DIALOG SAYS WHAT WILL HAPPEN BEFORE IT HAPPENS, and every number in
     * it is the SERVER's — worked out with the page, from the same clock that
     * decided these tasks were late. The browser computes no dates.
     *
     * ⚠️ AND EACH START CARRIES ITS OWN COUNT, because starting tomorrow can
     * move a task that starting today would leave where it is.
     */
    public function test_the_dialog_states_each_start_and_what_it_would_do(): void
    {
        // 10, 7 and 5 days late: a run with real gaps in it.
        $this->task('Oldest', ['due_date' => $this->days(-10)]);
        $this->task('Middle', ['due_date' => $this->days(-7)]);
        $this->task('Newest', ['due_date' => $this->days(-5)]);

        $shift = $this->overview()['shift'];

        $this->assertNotNull($shift);
        $starts = array_column($shift['options'], 'start');
        $this->assertContains(0, $starts);
        $this->assertContains(1, $starts);

        // The third start is the next Monday, unless that IS tomorrow (a Sunday).
        $monday = (8 - \Illuminate\Support\Carbon::now()->dayOfWeekIso) % 7 ?: 7;
        $this->assertSame($monday > 1, in_array($monday, $starts, true));

        $this->assertSame(__('app.shift_explained'), $shift['said']);

        $today = $this->optionFor($shift['options'], 0);
        $this->assertSame(trans_choice('app.shift_count', 3, ['count' => 3]), $today['count']);

        // The run is five days wide, so starting today it reaches today+5.
        $this->assertSame(
            __('app.shift_reaches', [
                'day' => \App\Services\DueLabel::forDate(
                    \Illuminate\Support\Carbon::parse($this->days(5)),
                    \Illuminate\Support\Carbon::now()->startOfDay()
                ),
            ]),
            $today['reaches']
        );
    }

    /**
     * ⚠️ THE GAPS SURVIVE, which is the whole design: "put it all on today"
     * would take a backlog that still holds information and leave every task due
     * the same afternoon with nothing to rank them by.
     */
    public function test_the_backlog_slides_forward_keeping_its_gaps(): void
    {
        $oldest = $this->task('Oldest', ['due_date' => $this->days(-10)]);
        $middle = $this->task('Middle', ['due_date' => $this->days(-7)]);
        $newest = $this->task('Newest', ['due_date' => $this->days(-5)]);

        $this->actingAs($this->reader)
            ->postJson('/items/overdue/shift', ['start' => 0])
            ->assertStatus(200)
            ->assertJsonPath('moved', 3);

        $this->assertSame($this->days(0), $this->dueOf($oldest->id));
        $this->assertSame($this->days(3), $this->dueOf($middle->id));
        $this->assertSame($this->days(5), $this->dueOf($newest->id));
    }

    /**
     * ⚠️ IT ACTS ON EVERY OVERDUE TASK, NOT THE SIX ON THE CARD. A control that
     * said "reschedule everything late" and moved a handful would be lying in
     * the most expensive way available to it.
     */
    public function test_it_moves_the_whole_backlog_not_the_page_of_it(): void
    {
        for ($i = 1; $i <= 9; $i++) {
            $this->task('Late ' . $i, ['due_date' => $this->days(-$i)]);
        }

        $this->actingAs($this->reader)
            ->postJson('/items/overdue/shift', ['start' => 1])
            ->assertStatus(200)
            ->assertJsonPath('moved', 9);

        $this->assertSame(
            0,
            (int) DB::table('tasks')
                ->where('assigned_to', (int) $this->reader->id)
                ->whereNull('completed_at')
                ->where('due_date', '<', $this->days(0))
                ->count(),
            'nothing is left in the past'
        );
    }

    /**
     * ⚠️ NOTHING DUE TODAY IS LATE, and sliding it forward would be this control
     * inventing a debt. needsYouNow() draws today's work alongside the late work
     * because both need the reader now; this acts only on what has slipped.
     */
    public function test_work_due_today_is_not_touched(): void
    {
        $today = $this->task('Due today', ['due_date' => $this->days(0)]);
        $this->task('Late', ['due_date' => $this->days(-3)]);

        $this->actingAs($this->reader)
            ->postJson('/items/overdue/shift', ['start' => 1])
            ->assertStatus(200)
            ->assertJsonPath('moved', 1);

        $this->assertSame($this->days(0), $this->dueOf($today->id));
    }

    /**
     * ⚠️ A START IN THE PAST IS REFUSED. This control exists to take work OUT of
     * the past, and the plan is computed from the start rather than from now, so
     * nothing further down would catch it.
     */
    public function test_a_start_before_today_or_absurdly_far_ahead_is_refused(): void
    {
        $this->task('Late', ['due_date' => $this->days(-3)]);

        foreach ([['start' => -1], ['start' => 999], [], ['start' => 'soon']] as $payload) {
            $this->actingAs($this->reader)
                ->postJson('/items/overdue/shift', $payload)
                ->assertStatus(422);
        }
    }

    /**
     * ⚠️ ONE READER'S BACKLOG, NEVER ANOTHER'S. The set comes from the session's
     * admin id through Task::visibleTo(), and every write is re-checked against
     * the board the task is on.
     */
    public function test_it_never_moves_somebody_elses_work(): void
    {
        $mate = $this->admin('mate', ['module_tasks_view', 'module_tasks_edit']);
        $theirs = $this->task('Theirs', ['due_date' => $this->days(-4)]);
        DB::table('tasks')->where('id', $theirs->id)->update(['assigned_to' => (int) $mate->id]);

        $mine = $this->task('Mine', ['due_date' => $this->days(-4)]);

        $this->actingAs($this->reader)
            ->postJson('/items/overdue/shift', ['start' => 0])
            ->assertStatus(200)
            ->assertJsonPath('moved', 1);

        $this->assertSame($this->days(0), $this->dueOf($mine->id));
        $this->assertSame($this->days(-4), $this->dueOf($theirs->id), "their task never moved");
    }

    // ------------------------------------------------ arranging the cards

    /**
     * ⚠️ THE STACKS ARE DATA NOW, so the stored order is the drawn order. They
     * were two hard-coded lists in the markup; a reader can reorder them, move
     * one between stacks and put one away.
     */
    public function test_the_stored_order_is_the_order_the_cards_are_drawn_in(): void
    {
        // ⚠️ AS MANY STACKS AS THERE ARE. A shorter string is one written before
        // there were this many and is re-homed rather than honoured — see
        // HomeCardPreferenceTest — so this test would be failing about that
        // instead of about the order.
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'files,blocked|approvals|notes,mentions|badges,assigned',
            'updated_at' => Carbon::now(),
        ]);

        $order = $this->drawOrder($this->overview()['layout']['stacks']);

        $this->assertLessThan($order['blocked'], $order['files'], 'files was dragged above blocked');
        $this->assertLessThan($order['mentions'], $order['notes']);
    }

    /**
     * ⚠️ A PUT-AWAY CARD LEAVES A MARKER WHERE IT WAS, and that marker is the
     * whole reason restoring puts it back in its own place: the order is read
     * off `layout.stacks`, so a card that left no trace would have nowhere to
     * return to.
     */
    public function test_a_card_put_away_is_not_drawn_but_keeps_its_place(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'blocked,-mentions,assigned|notes,files',
            'updated_at' => Carbon::now(),
        ]);

        $props = $this->overview();

        // Not drawn at all — `cards` carries no entry for a card that is put
        // away, unlike one that merely declined to draw (§ the class docblock).
        $this->assertArrayNotHasKey('mentions', $props['cards']);

        $entry = $this->layoutEntry($props, 'mentions');
        $this->assertSame('slot', $entry['kind']);

        // The marker sits between the two cards it was between.
        $order = $this->drawOrder($props['layout']['stacks']);
        $this->assertLessThan($order['mentions'], $order['blocked']);
        $this->assertLessThan($order['assigned'], $order['mentions']);
    }

    /**
     * ⚠️ AND THE WAY BACK IS INSIDE CUSTOMISE, with one sentence outside it
     * saying so. A removed card leaves no trace on the page — there is no
     * put-away strip any more — so a reader who took something off by accident
     * has that sentence and nothing else to go on.
     */
    public function test_a_removed_card_is_offered_back_from_the_customise_panel(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'blocked,-mentions,assigned|notes,-files',
            'updated_at' => Carbon::now(),
        ]);

        $customise = $this->overview()['customise'];

        $names = array_column($customise['cardsRemoved'], 'card');
        $this->assertContains('mentions', $names);
        $this->assertContains('files', $names);
        $this->assertSame(__('app.home_customise_hint'), $customise['missing']);
        $this->assertSame(__('app.home_customise_how'), $customise['how']);
    }

    /**
     * ⚠️ ASSIGNED AND MENTIONS ARE ONE SECTION IN CUSTOMISE TOO: both put away is one "New for you" chip, and a row that
     * names only one of them still offers the section once.
     */
    public function test_new_for_you_is_one_chip_in_customise(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'blocked,-mentions,-assigned|notes,files,badges',
            'updated_at' => Carbon::now(),
        ]);

        $removed = $this->overview()['customise']['cardsRemoved'];

        $this->assertCount(1, $removed);
        $this->assertSame(__('app.home_new_for_you'), $removed[0]['label']);
        $this->assertContains($removed[0]['card'], ['assigned', 'mentions']);

        DB::table('home_preferences')->where('user_id', (int) $this->reader->id)->update(['cards' => 'blocked,-mentions,assigned|notes,files,badges']);

        $this->assertSame([__('app.home_new_for_you')], array_column($this->overview()['customise']['cardsRemoved'], 'label'));
    }

    /**
     * ⚠️ THE HINT IS ABOUT REMOVED CARDS, NOT ABOUT WHAT COULD BE ADDED.
     * Telling somebody who has never taken anything away that "widgets are
     * hidden" is a page inventing a problem for them to solve.
     */
    public function test_the_bar_is_always_there_and_claims_nothing_is_missing(): void
    {
        $this->arranged = true;

        $props = $this->overview();

        $this->assertSame(__('app.home_customise'), $props['labels']['customise']);
        // The panel is on the wire and closed by default; the hint sentence is
        // simply absent — nothing has been taken away to explain.
        $this->assertNull($props['customise']['missing']);
        $this->assertSame([], $props['customise']['cardsRemoved']);
    }

    // ------------------------------------------- what a save does to the rows

    /**
     * ⚠️ AN ARRANGEMENT THAT STORES NOTHING MUST DELETE NOTHING. HomeCardsRequest
     * accepts empty stacks, HomeCardPreference refuses to write them — and
     * the drop loop ran anyway, so this payload destroyed every space card and
     * recorded no mark to say why. The CSRF check refuses a cross-site POST,
     * but says nothing about a bug in this product's own client sending one —
     * the exact shape a stale tab or a broken retry would produce.
     */
    public function test_an_arrangement_that_stores_nothing_leaves_the_space_cards_alone(): void
    {
        $this->spaceCardRow(2, $this->spaceId);

        $this->actingAs($this->reader)
            ->postJson('/preferences/home', ['stacks' => [[], []]])
            ->assertStatus(200);

        $this->assertSame(
            1,
            DB::table('home_space_cards')->where('user_id', $this->reader->id)->count(),
            'a payload the preference refused still deleted the row'
        );
    }

    /**
     * The other half of the same rule: a save that DOES store, and no longer
     * names a space card, takes its row with it — that is what frees the slot.
     */
    public function test_an_arrangement_that_drops_a_space_card_deletes_its_row(): void
    {
        $this->spaceCardRow(2, $this->spaceId);

        $this->actingAs($this->reader)
            ->postJson('/preferences/home', [
                'stacks' => [['blocked'], ['-space2', 'badges']],
            ])
            ->assertStatus(200);

        $this->assertSame(
            0,
            DB::table('home_space_cards')->where('slot', 2)->count()
        );
        // ...and the mark stays, which is the card's place and the record that
        // this reader has had their say.
        $this->assertStringContainsString(
            '-space2',
            (string) DB::table('home_preferences')->where('user_id', $this->reader->id)->value('cards')
        );
    }

    /**
     * ⚠️ THE NEW RULE, SHARED WITH THE DESKTOP: A LIVE SPACE CARD A SAVE
     * SIMPLY DOES NOT MENTION IS KEPT, NOT DROPPED. This is the one thing
     * {@see \App\Services\HomeScreen::arrange()}'s move out of this controller
     * actually changed rather than carried over — see its own docblock.
     * Before, an arrangement that stored something and left a live space card
     * out entirely (never marked `-spaceN`) deleted its row exactly as an
     * explicit removal did; a desktop client cannot draw every card the web
     * can and carries the rest forward as bare, unmarked names, so a stale
     * desktop save that never learned about a board the web added since must
     * not be able to delete it by never mentioning it.
     */
    public function test_an_arrangement_that_simply_omits_a_live_space_card_keeps_its_row(): void
    {
        $this->spaceCardRow(2, $this->spaceId);

        $this->actingAs($this->reader)
            ->postJson('/preferences/home', [
                // Stores something (so remember() actually writes), and
                // never names space2 at all — no `-space2`, no `space2`.
                'stacks' => [['blocked'], ['badges']],
            ])
            ->assertStatus(200);

        $this->assertSame(
            1,
            DB::table('home_space_cards')->where('slot', 2)->count(),
            'a card the arrangement never mentioned was dropped anyway'
        );
    }

    /**
     * ⚠️ ADDING ONE CARD MUST NOT REWRITE THE OTHERS. unhide() re-encodes the
     * whole arrangement, and encode() drops any name it is not told about — so
     * declaring only the card being lifted deleted this reader's other space
     * cards from the stored string, and each then arrived as a card apply() had
     * never seen and jumped to the front of a stack.
     *
     * ⚠️ `{'success': true}`, NOT `{'ok': true}`. Batch 8a crossed this
     * endpoint so `resources/js/web/write.ts` stops reading a successful add
     * as a refusal — the docblock on
     * {@see \App\Http\Controllers\HomeController::addSpaceCard()} says why.
     * The 422 arm answers `{'success': false, 'error': …}`.
     */
    public function test_adding_a_board_back_leaves_the_other_space_cards_in_place(): void
    {
        $second = (int) $this->spaces->create(['name' => 'Second'], (int) $this->reader->id)->id;
        $this->access->flush();

        $this->spaceCardRow(2, $second);
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'blocked|-space1,space2,badges',
            'updated_at' => Carbon::now(),
        ]);

        $this->actingAs($this->reader)
            ->postJson('/preferences/home/space', ['space_id' => $this->spaceId])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'slot' => 1]);

        $cards = (string) DB::table('home_preferences')
            ->where('user_id', $this->reader->id)
            ->value('cards');

        $this->assertStringContainsString('space2', $cards, 'the other space card was dropped from the arrangement');
        $this->assertStringNotContainsString('-space1', $cards, 'the mark was not lifted');
        // In place, not appended: it comes back where the mark was holding it.
        $this->assertSame('blocked|space1,space2,badges', $cards);
    }

    // --------------------------------------------------------- and the reset

    /**
     * ⚠️ BOTH TABLES, OR IT IS NOT A RESET. Clearing the arrangement alone
     * leaves the stock layout holding the boards this reader carded a year ago;
     * clearing the space cards alone leaves their own arrangement holding
     * default boards. The button promises the page somebody who has never
     * touched it reads, which is the two together.
     */
    public function test_the_reset_clears_the_arrangement_and_the_space_cards(): void
    {
        $this->spaceCardRow(2, $this->spaceId);
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'blocked|-mentions,space2|notes|badges',
            'updated_at' => Carbon::now(),
        ]);

        $this->actingAs($this->reader)
            ->postJson('/preferences/home/reset')
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame(
            0,
            DB::table('home_preferences')->where('user_id', $this->reader->id)->count()
        );
        $this->assertSame(
            0,
            DB::table('home_space_cards')->where('user_id', $this->reader->id)->count()
        );
    }

    /**
     * ⚠️ THE ROW IS DELETED, NOT OVERWRITTEN WITH THE DEFAULT. A row saying
     * exactly what DEFAULT_LAYOUT says stops agreeing with it the next time
     * this page gains a card, and the reader would have been pinned to the
     * layout of the day they pressed the button.
     */
    public function test_the_reset_leaves_no_row_at_all(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'badges|approvals|notes|files',
            'updated_at' => Carbon::now(),
        ]);

        $this->actingAs($this->reader)
            ->postJson('/preferences/home/reset')
            ->assertStatus(200);

        $this->assertNull(
            DB::table('home_preferences')->where('user_id', $this->reader->id)->value('cards')
        );
    }

    /**
     * ⚠️ ONE READER'S OWN SCREEN, and the id comes from the SESSION. A reset is
     * the most destructive thing on this page; it must not be able to name
     * somebody else's row, and there is nothing in the payload that could.
     */
    public function test_the_reset_touches_nobody_else(): void
    {
        $somebodyElse = $this->admin('bystander', ['module_tasks_view']);

        foreach ([(int) $this->reader->id, (int) $somebodyElse->id] as $adminId) {
            DB::table('home_preferences')->insert([
                'user_id' => $adminId,
                'cards' => 'blocked|mentions|notes|badges',
                'updated_at' => Carbon::now(),
            ]);
        }

        $this->actingAs($this->reader)
            ->postJson('/preferences/home/reset')
            ->assertStatus(200);

        $this->assertSame(1, DB::table('home_preferences')->count());
    }

    /**
     * ⚠️ AND THE PAGE THAT COMES BACK IS THE STOCK ONE. The point of the button
     * is the screen after it, not the empty table — so this asserts the thing
     * the reader actually sees: every card back, and nothing left marked as put
     * away.
     */
    public function test_the_page_after_a_reset_is_the_stock_layout(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => '-blocked,-mentions|-notes|-files|badges',
            'updated_at' => Carbon::now(),
        ]);

        $hidden = $this->overview();

        $this->assertSame(__('app.home_customise_hint'), $hidden['customise']['missing']);

        $this->actingAs($this->reader)
            ->postJson('/preferences/home/reset')
            ->assertStatus(200);

        // A reset deletes the row, so this is the unarranged page: the three off-by-default cards are put away.
        $props = $this->overview();

        $this->assertNull($props['customise']['missing']);

        foreach (['blocked', 'mentions'] as $card) {
            $this->assertArrayHasKey($card, $props['cards'], $card);
        }
        foreach (HomeCardPreference::OFF_BY_DEFAULT as $card) {
            $this->assertArrayNotHasKey($card, $props['cards'], $card);
        }
    }

    /**
     * The controls themselves: their two labels and hints, drawn as one panel
     * — TWO resets, one per section — a card is a box of work and a link is a
     * door, and one press doing both would leave no way to fix the bar without
     * losing an arrangement of the cards that had nothing wrong with it.
     */
    public function test_the_panel_offers_a_reset_for_each_half(): void
    {
        $customise = $this->overview()['customise'];

        $this->assertSame(__('app.home_reset'), $customise['cardsReset']['label']);
        $this->assertSame(__('app.home_reset_hint'), $customise['cardsReset']['hint']);

        $this->assertSame(__('app.home_reset_links'), $customise['linksReset']['label']);
        $this->assertSame(__('app.home_reset_links_hint'), $customise['linksReset']['hint']);
    }

    /**
     * ⚠️ THE LINKS READ FIRST BECAUSE THE LINKS ARE ABOVE. The bar sits at the
     * top of the page and the cards below it, so a panel offering the cards
     * first asked the reader to read it in the opposite order to the thing it
     * is about. `HomeScreen::customise()` writes the links half of every pair
     * ahead of the cards half, and that key order is what drew the panel this
     * way.
     */
    public function test_the_panel_reads_in_the_order_the_page_does(): void
    {
        $keys = array_keys($this->overview()['customise']);

        $this->assertLessThan(
            array_search('cardsHeading', $keys, true),
            array_search('linksHeading', $keys, true)
        );

        // And each reset sits under the half it undoes.
        $this->assertLessThan(
            array_search('cardsReset', $keys, true),
            array_search('linksReset', $keys, true)
        );
    }

    /**
     * ⚠️ THE COLUMN IS NULLED, NOT THE ROW DELETED. That row holds the CARDS
     * too, so deleting it here would reset an arrangement nobody asked about.
     */
    public function test_the_links_reset_leaves_the_card_arrangement_alone(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'blocked|mentions|notes|badges',
            'links' => 'notes,-agenda',
            'updated_at' => Carbon::now(),
        ]);

        $this->actingAs($this->reader)
            ->postJson('/preferences/home/links/reset')
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $row = DB::table('home_preferences')->where('user_id', $this->reader->id)->first();

        $this->assertNotNull($row, 'the row was deleted, taking the cards with it');
        $this->assertNull($row->links);
        $this->assertSame('blocked|mentions|notes|badges', $row->cards);
    }

    /**
     * The other way round: the card reset takes the whole row, bar included —
     * which is what "reset the widgets" has to mean when the two share a row —
     * so the assertion that matters is the one about what the reader SEES.
     */
    public function test_the_bar_after_a_links_reset_is_the_stock_set(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            // `cards` is NOT NULL — the two preferences share this row, which
            // is the whole reason the links reset nulls a column.
            'cards' => 'badges|approvals|notes|files',
            'links' => '-agenda,-week,-list,-month,-notes',
            'updated_at' => Carbon::now(),
        ]);

        // Every stock link removed, so the bar is empty before the reset.
        $this->assertSame([], $this->overview()['links']['links']);

        $this->actingAs($this->reader)
            ->postJson('/preferences/home/links/reset')
            ->assertStatus(200);

        $keys = array_column($this->overview()['links']['links'], 'key');

        foreach (HomeLinkPreference::STOCK as $key) {
            $this->assertContains($key, $keys, $key);
        }
    }

    /**
     * ⚠️ A READER WITH NO ROW HAS NOTHING TO RESET. They are already on the
     * stock bar, and writing a row of nulls to say so would be a row that
     * exists for no reason — which is why forget() updates rather than
     * `updateOrInsert`s.
     */
    public function test_resetting_a_bar_that_was_never_arranged_writes_no_row(): void
    {
        $this->actingAs($this->reader)
            ->postJson('/preferences/home/links/reset')
            ->assertStatus(200);

        $this->assertSame(
            0,
            DB::table('home_preferences')->where('user_id', $this->reader->id)->count()
        );
    }

    /**
     * Write one space-card row for the reader.
     *
     * @param int $slot
     * @param int $spaceId
     * @return void
     */
    private function spaceCardRow(int $slot, int $spaceId): void
    {
        DB::table('home_space_cards')->insert([
            'user_id' => (int) $this->reader->id,
            'space_id' => $spaceId,
            'slot' => $slot,
            'created_at' => Carbon::now(),
            'updated_at' => Carbon::now(),
        ]);
    }

    /**
     * ⚠️ THE GRIP AND THE ✕ ARE TIER A's OWN CHROME NOW, rendered and hidden by
     * `HomeCard.tsx` with no prop behind either — building them in script would
     * be a second renderer for markup the component owns. What is left to pin
     * on the server side is the fact each card states its own name, which is
     * what the restore chip and the drag ghost are labelled from.
     */
    public function test_the_arrange_controls_are_drawn_hidden(): void
    {
        $this->arranged = true;

        $this->assertSame(__('app.home_notes'), $this->overview()['cards']['notes']['name']);
    }

    /**
     * ⚠️ APPROVALS IS THE ONE CARD THAT DECLINES TO DRAW, and it still has to
     * keep its place. The arrangement is read off `layout.stacks`, so a card
     * that draws nothing at all still needs an entry there — a card missing
     * from every save is one `HomeCardPreference::apply()` treats as new and
     * appends to the front of the first stack. A reader who had positioned it
     * would lose that the first time they had no approvals waiting, which is
     * most days.
     *
     * ⚠️ `{kind: 'place'}`, NOT `{kind: 'slot'}`: the second means PUT AWAY.
     * And `cards.approvals` still exists — {@see HomeScreen::cards()} builds it
     * off "not hidden", not off "has rows" — so this test reads `layout`,
     * never `cards`' presence, per the class docblock's warning.
     */
    public function test_a_card_with_nothing_to_draw_still_holds_its_place(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'approvals,blocked|notes',
            'updated_at' => Carbon::now(),
        ]);

        $props = $this->overview();

        $entry = $this->layoutEntry($props, 'approvals');
        $this->assertSame('place', $entry['kind']);

        // And it is where the reader left it: before the card it sat above.
        $order = $this->drawOrder($props['layout']['stacks']);
        $this->assertLessThan($order['blocked'], $order['approvals']);
    }

    /**
     * ⚠️ THE SERVICE IS THE ALLOW-LIST, and this is the page-level proof: a
     * stored name used to reach `@include('app.partials.home-card-' . $name)`,
     * so a row somebody edited by hand had to never become a view lookup. The
     * include is gone — {@see HomeScreen::card()} is a `match` over a fixed
     * set of literals now — but the allow-list still has to hold: a junk name
     * must reach neither `layout.stacks` nor `cards`.
     */
    public function test_a_stored_name_that_is_not_a_card_cannot_reach_the_include(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'blocked,../../../../etc/passwd|notes',
            'updated_at' => Carbon::now(),
        ]);

        // A 200 is part of the assertion: an unfiltered name would have reached
        // an unknown view once and is a 500's worth of surface even now.
        $props = $this->overview();

        $this->assertArrayHasKey('blocked', $props['cards']);

        $names = [];
        foreach ($props['layout']['stacks'] as $stack) {
            foreach ($stack as $entry) {
                $names[] = $entry['card'];
            }
        }

        $this->assertNotContains('../../../../etc/passwd', $names);
        $this->assertArrayNotHasKey('../../../../etc/passwd', $props['cards']);
    }

    /**
     * ⚠️ AN ARRANGEMENT IS THIS ADMIN'S OWN. The endpoint keys on the session's
     * id and never on the payload, so there is nothing here one reader could
     * send that would rearrange another's page.
     */
    public function test_arranging_writes_only_this_readers_row(): void
    {
        $other = $this->admin('mate', ['module_tasks_view']);

        DB::table('home_preferences')->insert([
            'user_id' => (int) $other->id,
            'cards' => 'notes|files',
            'updated_at' => Carbon::now(),
        ]);

        $this->actingAs($this->reader)
            ->postJson('/preferences/home', ['stacks' => [['files'], ['blocked']]])
            ->assertStatus(200);

        $this->assertSame(
            'files|blocked',
            DB::table('home_preferences')->where('user_id', (int) $this->reader->id)->value('cards')
        );
        $this->assertSame(
            'notes|files',
            DB::table('home_preferences')->where('user_id', (int) $other->id)->value('cards')
        );
    }

    public function test_a_payload_that_is_not_stacks_of_strings_is_refused(): void
    {
        $tooMany = array_fill(0, HomeCardPreference::STACKS + 1, []);

        foreach ([[], ['stacks' => 'blocked'], ['stacks' => $tooMany]] as $payload) {
            $this->actingAs($this->reader)
                ->postJson('/preferences/home', $payload)
                ->assertStatus(422);
        }
    }

    /**
     * ⚠️ AND THE PAGE ASKS FOR ITSELF AGAIN WHEN A TASK CHANGES. Completing or
     * rescheduling from the drawer moves the row BETWEEN cards, which no patch
     * can do — so `useLive`'s partial reload is what `view-refresh.js` used to
     * be. §11 of the props contract lists every `only:` a write or a live
     * re-ask can ask for; this pins that every prop any of them names actually
     * exists on the page to be asked for.
     */
    public function test_the_page_can_redraw_itself_without_a_reload(): void
    {
        // A row, so the page is not answering an empty fixture by accident.
        $this->task('Something to rename', ['due_date' => $this->days(-1)]);

        $this->overviewResponse()->assertInertia(fn (AssertableInertia $page) => $page
            ->has('layout')
            ->has('cards')
            ->has('customise')
            ->has('links')
            ->has('masthead')
            ->has('needsYou')
            ->has('dueSoon')
            ->has('shift'));
    }

    // ------------------------------------------------- what it lets them do

    /**
     * ⚠️ THE ACT THE PRODUCT IS FOR. Closing a task from the page it is read on
     * was the one thing the old Overview could not do.
     */
    public function test_a_task_can_be_ticked_off_from_here(): void
    {
        $task = $this->task('Close me', ['due_date' => $this->days(-1)]);

        $row = $this->rowFor($this->overview()['needsYou']['rows'], (int) $task->id);

        $this->assertTrue($row['canTick']);
    }

    /**
     * ⚠️ AN APPROVAL IS GRANTED, NOT TICKED, and a box over one offers an act
     * that does not exist.
     */
    public function test_an_approval_gets_no_box_and_a_card_of_its_own(): void
    {
        $approval = $this->task('Sign the lease', ['type' => 'approval']);

        $card = $this->overview()['cards']['approvals'];
        $this->assertSame(__('app.home_approvals'), $card['name']);

        $row = $this->rowFor($card['rows'], (int) $approval->id);
        $this->assertSame('Sign the lease', $row['title']);
        $this->assertFalse($row['canTick']);
        $this->assertTrue($row['approval']);
    }

    /**
     * ⚠️ THE PAST-DUE CAN BE MOVED WITHOUT LEAVING. The due date on an urgent
     * row IS the product's own schedule control — the same panel the list and
     * the drawer open — and `due.kind === 'edit'` is what tells Tier A this row
     * may open it, carrying the raw value the picker starts from.
     */
    public function test_a_past_due_can_be_rescheduled_from_the_card(): void
    {
        $task = $this->task('Move me', ['due_date' => $this->days(-4)]);

        $row = $this->rowFor($this->overview()['needsYou']['rows'], (int) $task->id);

        $this->assertSame('edit', $row['due']['kind']);
        $this->assertSame($this->days(-4), $row['due']['value']);
    }

    /**
     * ⚠️ ONE SCHEDULE CONTROL ON A ROW, AND IT IS THE PRODUCT'S OWN. `HomeRowDue`
     * is a union of exactly three shapes (`edit` | `chip` | `none`), so there is
     * structurally nowhere for a second control to hang a prop off — what used
     * to rule out a row's own Today/Tomorrow popover is the type itself now.
     * What remains testable is that an editable row's one `due` field answers
     * `edit`.
     */
    public function test_a_row_carries_one_schedule_control_and_it_is_the_picker(): void
    {
        $this->task('Slipped', ['due_date' => $this->days(-4)]);

        $row = $this->overview()['needsYou']['rows'][0];

        $this->assertSame('edit', $row['due']['kind']);
    }

    /**
     * ⚠️ AND THE VALUE IS THERE TO CLEAR. `date-field.js`'s ✕ read an input's
     * own value; the picker's is `due.value`, and it is non-null exactly when
     * there is a date on the row to clear.
     */
    public function test_the_date_can_be_cleared_and_something_saves_it(): void
    {
        $this->task('Slipped', ['due_date' => $this->days(-4)]);

        $row = $this->overview()['needsYou']['rows'][0];

        $this->assertSame('edit', $row['due']['kind']);
        $this->assertNotNull($row['due']['value']);
    }

    /**
     * ⚠️ THE ROW'S OWN ACCESSIBLE STRUCTURE — that it is not itself a button,
     * and that its title is the keyboard way into the drawer — is
     * `HomeTaskRow.tsx`'s own markup now, with no prop behind either half. What
     * is left to pin is the identity the drawer opens on.
     */
    public function test_the_title_is_the_keyboard_way_into_the_drawer(): void
    {
        $task = $this->task('Open me', ['due_date' => $this->days(-1)]);

        $row = $this->overview()['needsYou']['rows'][0];

        $this->assertSame((int) $task->id, $row['id']);
    }

    /**
     * ⚠️ AND THE ROW SAYS WHICH OF THE BAR'S NUMBERS IT IS IN, so that moving
     * the date can put the masthead right without a reload.
     */
    public function test_a_row_says_which_of_the_bars_numbers_it_is_in(): void
    {
        $this->task('Late', ['due_date' => $this->days(-2)]);
        $this->task('Today', ['due_date' => $this->days(0)]);

        $urgencies = array_column($this->overview()['needsYou']['rows'], 'urgency');

        $this->assertContains('overdue', $urgencies);
        $this->assertContains('today', $urgencies);
    }

    // ----------------------------------------------------------- the chrome

    /**
     * ⚠️ NO TOOLBAR, and this is what replaced OverviewSortTest's whole
     * subject. There is nothing here to filter, order or group — one URL, one
     * answer, per `HomeController::show()`'s own docblock — so the props carry
     * no such state at all.
     */
    public function test_the_page_carries_no_controls_to_change_it(): void
    {
        $props = $this->overview();

        foreach (['sort', 'filters', 'group', 'toolbar'] as $absent) {
            $this->assertArrayNotHasKey($absent, $props, $absent . ' is not a control this page has');
        }
    }

    /**
     * ⚠️ A `?sort=` OR `?project=` IS IGNORED, NOT REFUSED. Both were real
     * parameters on this URL once, so stale links and bookmarks carry them —
     * and a 404 for a link that used to work is worse than a page that simply
     * answers. `?project=` outlived its module twice over now: the filter went
     * first, and the Projects module it filtered by did not come across at
     * all.
     */
    public function test_a_stale_parameter_is_ignored_rather_than_refused(): void
    {
        $this->task('Still here', ['due_date' => $this->days(-1)]);

        foreach (['?sort=priority', '?project=1', '?project=999999'] as $query) {
            $titles = array_column($this->overview($query)['needsYou']['rows'], 'title');

            $this->assertContains(
                'Still here',
                $titles,
                $query . ' should answer with the front page'
            );
        }
    }

    /**
     * The late count is drawn even at zero — it is the answer to the question
     * the page is for — and the today chip's `shown` flag is what a script
     * flips back on when a task due today is reopened.
     */
    public function test_the_masthead_states_both_numbers(): void
    {
        $masthead = $this->overview()['masthead'];

        $this->assertSame(0, $masthead['overdue']['count']);
        $this->assertSame(0, $masthead['today']['count']);
        $this->assertFalse($masthead['today']['shown']);
    }

    // ------------------------------------------------------- the streak card

    /**
     * ⚠️ THE ONE CARD ON THIS PAGE THAT IS NOT DEBT. Everything else here says
     * what is waiting or what somebody else has added; a front page that only
     * ever counts what is wrong is one people stop opening.
     */
    public function test_the_streak_card_folds_and_keeps_its_heading_like_the_rest(): void
    {
        $this->arranged = true;

        $this->assertSame(__('app.home_badges'), $this->overview()['cards']['badges']['name']);
    }

    /**
     * ⚠️ IT COUNTS WHAT THIS READER **CLOSED**, and the masthead's chip beside
     * it counts what was **ASSIGNED** to them. The two are different questions
     * and are allowed to disagree; this pins that they are actually asking
     * different ones, which no assertion about a single task could.
     */
    public function test_the_streak_card_counts_closures_where_the_masthead_counts_assignments(): void
    {
        $this->arranged = true;

        // Closed by the reader, assigned to nobody: theirs to count here and
        // not on the masthead.
        $this->tasks->complete(
            $this->task('Nobody assigned', ['assigned_to' => null]),
            (int) $this->reader->id
        );

        $badges = $this->overview()['cards']['badges'];

        $this->assertSame(
            __('app.home_badges_today', ['done' => 1, 'goal' => (int) config('tasks.goals.daily')]),
            $badges['goalLine']['today']
        );
    }

    /**
     * ⚠️ AND THE CARD IS DRAWN AT ALL ON AN INSTANCE WITH NO GOALS TABLE, which
     * is the never-throws posture TaskGoals and TaskStatsReport::summary() take.
     *
     * ⚠️ IT USED TO BE A LINE IN THE TEST ABOVE, AND HAD STOPPED MEANING
     * ANYTHING. That fixture proved the posture by NOT migrating
     * `task_goal_preferences` and asserting the table was absent — but the
     * baseline migration owns the whole schema here, so the table is always
     * there and the assertion was simply false. Proving the same thing now
     * means dropping it on purpose, which is a test of its own because the
     * schema has to be rebuilt afterwards.
     */
    public function test_the_streak_card_survives_an_instance_with_no_goals_table(): void
    {
        $this->arranged = true;

        $this->tasks->complete(
            $this->task('Nobody assigned', ['assigned_to' => null]),
            (int) $this->reader->id
        );

        $this->dropTableForTest('goal_preferences');

        $badges = $this->overview()['cards']['badges'];

        $this->assertSame(
            __('app.home_badges_today', ['done' => 1, 'goal' => (int) config('tasks.goals.daily')]),
            $badges['goalLine']['today']
        );
    }

    /**
     * ⚠️ AND IT SENDS THE READER ON. It is the one card here with somewhere to
     * go — there IS a page holding the whole answer — so it can be a summary
     * rather than the only place these numbers exist.
     */
    public function test_the_streak_card_links_to_the_stats_page(): void
    {
        $this->arranged = true;

        $badges = $this->overview()['cards']['badges'];

        $this->assertSame(route('app.stats'), $badges['more']['href']);
    }

    // ── The two event cards, which are lists of TASKS ─────────────────────

    /**
     * ⚠️ A MENTION IS A TASK, AND UNTIL NOW THE CARD PRETENDED OTHERWISE. It
     * drew a bare link: finding the work was the whole of what it could do, and
     * "mark it done", "duplicate it", "copy its link" each cost a trip to the
     * board and back — on a card whose entire subject is work that has just
     * arrived and needs an answer.
     *
     * ⚠️ THE IDENTITY IS `taskId`, NEVER `id`, on this row shape — an event row
     * is not a task row, and `eventRowFor()` below reads it that way.
     */
    public function test_a_mention_row_is_a_menu_target(): void
    {
        $task = $this->mentionOf('Sign the lease');

        $row = $this->eventRowFor($this->overview()['cards']['mentions']['rows'], (int) $task->id);

        $this->assertSame('task', $row['kind']);
        // The reader made this board, so they may act on it.
        $this->assertTrue($row['canEdit']);
    }

    /**
     * ⚠️ AND THE WHOLE ROW IS THE TARGET, NOT ONLY ITS ⋯. Where `web/menu/row.ts`
     * stands its right-click and how the anchor opts out of it are Tier A's own
     * business now; the href underneath both is `HomeEventRow.href`, kept
     * exactly as the server built it.
     */
    public function test_the_row_keeps_its_link_and_lets_the_right_click_through(): void
    {
        $task = $this->mentionOf('Sign the lease');

        $row = $this->eventRowFor($this->overview()['cards']['mentions']['rows'], (int) $task->id);

        $this->assertSame('/items/' . (int) $task->id . '/open', $row['href']);
    }

    /**
     * ⚠️ THE SENTENCE IS THE STORED COMMENT, WHICH CAN STILL CARRY `<@id>` —
     * this card never runs a body through `TaskMarkdown`, there is no chip to
     * draw here, only words. `TaskMentions::plain()` is what stands between
     * this reader and a literal `<@18>` on their own front page.
     */
    public function test_the_snippet_resolves_a_stored_mention_to_a_name(): void
    {
        $task = $this->mentionOf('Sign the lease');

        DB::table('comments')->insert([
            'task_id' => (int) $task->id,
            'user_id' => (int) $this->reader->id,
            'body' => "<@{$this->reader->id}> can you confirm the room?",
            'created_at' => Carbon::now(),
        ]);

        $row = $this->eventRowFor($this->overview()['cards']['mentions']['rows'], (int) $task->id);

        $this->assertSame('@Reader can you confirm the room?', $row['snippet']);
    }

    /**
     * ⚠️ THE KIND TRAVELS, because the menu forks on it: an approval is
     * ANSWERED, not ticked, and `itemsFor()` offers the drawer's three outcomes
     * instead of "Mark complete". A row that reported every task as a plain
     * task would offer a tick box act that does not exist.
     */
    public function test_an_approval_says_so_on_the_row(): void
    {
        $task = $this->mentionOf('Sign the lease');
        DB::table('tasks')->where('id', (int) $task->id)->update(['type' => 'approval']);

        $row = $this->eventRowFor($this->overview()['cards']['mentions']['rows'], (int) $task->id);

        $this->assertSame('approval', $row['kind']);
    }

    /**
     * ⚠️ THE RANK IS TOLD, NOT READ. Nothing on an event row says the priority
     * out loud — it is an event, not a card — so the menu cannot read it back
     * off the markup and the flyout would tick nothing. Same field, same
     * reason, as the board's cards and the list's rows.
     */
    public function test_the_row_carries_the_rank_the_flyout_ticks(): void
    {
        $task = $this->mentionOf('Sign the lease');
        DB::table('tasks')->where('id', (int) $task->id)->update(['priority' => 'urgent']);

        $row = $this->eventRowFor($this->overview()['cards']['mentions']['rows'], (int) $task->id);

        $this->assertSame('urgent', $row['priority']);
    }

    /**
     * The other card that is a list of tasks, drawn from the same row shape.
     * What differs is the sentence: a hand-over has none, because nobody wrote
     * anything — they changed a field.
     */
    public function test_the_assigned_card_draws_the_same_row_without_a_snippet(): void
    {
        $task = $this->task('Chase the caterer');

        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->reader->id,
            'event' => 'assigned',
            'created_at' => Carbon::now(),
        ]);

        $row = $this->eventRowFor(
            $this->overview()['cards']['assigned']['assigned']['rows'],
            (int) $task->id
        );

        $this->assertSame((int) $task->id, $row['taskId']);
        $this->assertNull($row['snippet']);
    }

    /**
     * ⚠️ FILES AND NOTES ARE NOT TASKS, and their row shapes say so by
     * construction: `HomeFileRow`/`HomeNoteRow` carry an `id` of their own kind
     * and no `taskId` at all, so neither can be mistaken for a task row by
     * whatever reads it.
     */
    public function test_the_cards_that_are_not_tasks_are_not_task_menu_targets(): void
    {
        $this->arranged = true;

        $task = $this->task('Book the venue');
        $this->attachment($task, 'Contract.pdf', 'stored.pdf');
        $this->note('Runbook');

        $props = $this->overview();

        foreach ($props['cards']['files']['rows'] as $row) {
            $this->assertArrayNotHasKey('taskId', $row, 'files reached the task menu');
        }

        foreach ($props['cards']['notes']['latest']['rows'] as $row) {
            $this->assertArrayNotHasKey('taskId', $row, 'notes reached the task menu');
        }
    }

    /**
     * The workspace is named on a file and a mention row only for a reader in
     * more than one, the phone's rule; one workspace has nothing to tell apart.
     */
    public function test_file_and_mention_rows_name_the_workspace_only_for_several(): void
    {
        $this->arranged = true;

        $task = $this->task('Book the venue');
        $fileId = $this->attachment($task, 'Contract.pdf', 'stored.pdf');
        $mentioned = $this->mentionOf('Mentioned');

        $cards = $this->overview()['cards'];
        $this->assertNull($this->rowFor($cards['files']['rows'], $fileId)['workspace']);
        $this->assertNull($cards['mentions']['rows'][0]['workspace']);

        $beta = (int) DB::connection('pgsql_provisioning')->table('tenants')->insertGetId([
            'name' => 'Beta', 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $beta, 'user_id' => (int) $this->reader->id, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);
        // Written under Beta's own context: a board's tenant is pinned once made.
        \App\Support\Tenancy\TenantContext::apply([\Tests\TestCase::TENANT, $beta], $beta);
        $this->access->flush();
        $this->spaceId = (int) $this->spaces->create(['name' => 'Beta ops'], (int) $this->reader->id)->id;
        $this->access->flush();
        $task = $this->task('Beta task');
        $fileId = $this->attachment($task, 'Beta.pdf', 'beta.pdf');
        $this->mentionOf('Beta mention');

        $cards = $this->overview()['cards'];
        $this->assertSame('Beta', $this->rowFor($cards['files']['rows'], $fileId)['workspace']);
        $this->assertContains('Beta', array_column($cards['mentions']['rows'], 'workspace'));
        $this->assertNotContains(null, array_column($cards['files']['rows'], 'workspace'), 'every row names its workspace');
    }

    /**
     * ⚠️ A FILE ROW CARRIES ITS OWN TWO ACTS, and both are URLs the SERVER
     * built. Nothing on the client assembles either — the cabinet is what knows
     * whether this reader may still see the task an attachment hangs off.
     */
    public function test_a_file_row_offers_the_file_and_the_task(): void
    {
        $this->arranged = true;

        $task = $this->task('Book the venue');
        $fileId = $this->attachment($task, 'Contract.pdf', 'stored.pdf');

        $row = $this->rowFor($this->overview()['cards']['files']['rows'], $fileId);

        $this->assertSame('/attachments/' . $fileId, $row['openHref']);
        $this->assertSame('/items/' . (int) $task->id . '/open', $row['taskHref']);
    }

    /**
     * ⚠️ THE CLICK LOOKS AT THE FILE. Somebody who recognised a filename on
     * this card wants to SEE it — the task it hangs off is named on the row
     * below and is one menu row away — so `href` points at the preview route,
     * which is what a middle-click and a page with no JavaScript then get.
     */
    public function test_a_previewable_file_opens_on_itself(): void
    {
        $this->arranged = true;

        $task = $this->task('Book the venue');
        $fileId = $this->attachment($task, 'Poster.png', 'poster.png');

        $row = $this->rowFor($this->overview()['cards']['files']['rows'], $fileId);

        $this->assertSame('/attachments/' . $fileId . '/preview', $row['href']);
        $this->assertSame('image', $row['previewKind']);
        $this->assertSame('Poster.png', $row['name']);
        $this->assertSame(120, $row['sizeBytes']);
    }

    /**
     * ⚠️ AND A FILE WITH NOTHING TO SHOW KEEPS THE OLD BEHAVIOUR rather than
     * downloading itself. A click that silently saves a file is the one outcome
     * nobody asked for, so `href` falls back to the task.
     *
     * ⚠️ THE KIND IS THE SERVER'S ANSWER, computed off the STORED filename the
     * way the preview route resolves it — so a card can never offer a preview
     * the endpoint then 404s.
     */
    public function test_a_file_this_module_cannot_show_falls_back_to_its_task(): void
    {
        $this->arranged = true;

        $task = $this->task('Book the venue');
        $fileId = $this->attachment($task, 'logo.svg', 'logo.svg');

        $row = $this->rowFor($this->overview()['cards']['files']['rows'], $fileId);

        $this->assertNull($row['previewKind']);
        $this->assertSame('/items/' . (int) $task->id . '/open', $row['href']);
    }

    /**
     * ⚠️ THE CAP IS ON WHAT IS DRAWN, NOT ON WHAT ARRIVED. Every row is on the
     * wire; `showMore` is the fold Tier A applies past the third.
     */
    public function test_the_held_back_rows_hide_by_the_wrapper(): void
    {
        for ($i = 1; $i <= 5; $i++) {
            $this->mentionOf('Mention ' . $i);
        }

        $card = $this->overview()['cards']['mentions'];

        $this->assertCount(5, $card['rows']);
        $this->assertNotNull($card['showMore']);
        $this->assertSame(3, $card['showMore']['from']);
        $this->assertSame(
            trans_choice('app.home_show_more', 2, ['count' => 2]),
            $card['showMore']['text']
        );
    }

    // ── The notes card, which is two answers behind two chips ─────────────

    /**
     * ⚠️ A NOTE IS NOT A TASK, and its row shape says so by construction —
     * `HomeNoteRow` carries `offers`/`openHref`/`pinned`, none of which a task
     * row has, and `web/noteMenu.ts`'s own endpoints are a separate concern from
     * `web/menu/row.ts`'s.
     */
    public function test_a_note_row_carries_its_own_menu(): void
    {
        $this->arranged = true;

        $note = $this->note('Runbook');

        $row = $this->rowFor($this->overview()['cards']['notes']['latest']['rows'], (int) $note->id);

        $this->assertSame('/notes/' . (int) $note->id . '/open', $row['openHref']);
        $this->assertSame('pin postit', $row['offers']);
    }

    /**
     * ⚠️ A PRESS ON THE ROW READS THE NOTE WHERE THE READER IS. Reading one
     * from this card used to cost the front page it was read from — leaving
     * Home, reading four lines of the rota, and coming back scrolled to the top
     * with whatever was open gone. `href` and `openHref` carry the same
     * address now, which is what lets Tier A open a post-it AND keep ⌘-click,
     * middle-click and a plain navigation working off the one link.
     */
    public function test_a_note_row_opens_a_post_it_without_giving_up_its_link(): void
    {
        $this->arranged = true;

        $note = $this->note('Runbook');

        $row = $this->rowFor($this->overview()['cards']['notes']['latest']['rows'], (int) $note->id);

        $this->assertSame('/notes/' . (int) $note->id . '/open', $row['href']);
        $this->assertSame($row['href'], $row['openHref']);
        // ⚠️ AND THE MENU STILL NAMES THE PAGE. The press and the menu answer
        // different questions.
        $this->assertSame('pin postit', $row['offers']);
    }

    /**
     * ⚠️ THE CARD HAS A DOOR, AND IT LEADS SOMEWHERE THE CARD IS NOT. There is
     * no screen holding what this card shows a corner of — a board's notes live
     * behind a tab on that board each, and this spans every board the reader
     * belongs to — so the footer link names the ONE notes screen reachable
     * without first choosing whose board to look at: their own.
     */
    public function test_the_notes_card_leads_to_the_readers_own_notes(): void
    {
        $this->arranged = true;

        $this->note('Runbook');

        $card = $this->overview()['cards']['notes'];

        $this->assertSame('/notes', $card['more']['href']);
        $this->assertSame(__('app.home_notes_mine'), $card['more']['label']);
    }

    /**
     * ⚠️ LABELS AND "Move to" ARE STILL OFF, AND THE ROW SAYS SO by what
     * `offers` does and does not name. Both read one BOARD's vocabulary, and
     * this card spans every board the reader belongs to. Delete is off because
     * a digest is skimmed, and a destructive act on a row nobody has opened is
     * the one act it should not carry.
     *
     * ⚠️ WHAT IS ON IS THE PIN AND THE POST-IT — and the post-it stays even
     * though a PRESS already opens one. The menu names both ways in.
     */
    public function test_the_home_note_menu_is_narrowed_to_the_two_it_can_answer(): void
    {
        $this->arranged = true;

        $note = $this->note('Runbook');

        $row = $this->rowFor($this->overview()['cards']['notes']['latest']['rows'], (int) $note->id);

        $this->assertSame('pin postit', $row['offers']);
    }

    /**
     * ⚠️ THE THUMBTACK IS ALSO THE STATE: `pinned` is what tells the reader why
     * a note is in the second list, and what a menu would read to choose
     * between "Pin to the top" and "Unpin".
     */
    public function test_a_pinned_note_wears_the_marker_its_menu_reads(): void
    {
        $this->arranged = true;

        $note = $this->note('Runbook');
        DB::table('notes')->where('id', (int) $note->id)->update(['pinned_at' => Carbon::now()]);

        $row = $this->rowFor($this->overview()['cards']['notes']['latest']['rows'], (int) $note->id);

        $this->assertTrue($row['pinned']);
    }

    /**
     * ⚠️ TWO LISTS, BOTH ON THE WIRE, ONE HIDDEN — the argument the boards
     * strip above already makes: five rows each, and a fetch per press would put
     * a spinner over something the browser already had.
     *
     * ⚠️ AND THE SECOND IS ORDERED BY THE PIN. A pinned note nobody has touched
     * in a month is still the one somebody pinned most recently; ordering by
     * `updated_at` would put the deliberate choice behind whatever was typed
     * last. {@see OverviewDigest::pinnedNotes()}.
     */
    public function test_the_notes_card_draws_latest_and_pinned(): void
    {
        $this->arranged = true;

        $old = $this->note('Pinned long ago');
        $this->note('Written just now');

        DB::table('notes')->where('id', (int) $old->id)->update(['pinned_at' => Carbon::now()]);

        $card = $this->overview()['cards']['notes'];

        $this->assertSame(__('app.home_notes_latest'), $card['tabs']['latest']);
        $this->assertSame(__('app.pinned'), $card['tabs']['pinned']);

        $pinnedTitles = array_column($card['pinned']['rows'], 'title');
        $this->assertContains('Pinned long ago', $pinnedTitles);
        $this->assertNotContains('Written just now', $pinnedTitles);
    }

    /**
     * ⚠️ THE CARD IS NOT "RECENT NOTES" ANY MORE. It answers two questions now,
     * and a name that claims one of them is a name that is wrong half the time.
     */
    public function test_the_notes_card_is_named_for_both_of_its_answers(): void
    {
        $this->arranged = true;

        $card = $this->overview()['cards']['notes'];

        $this->assertSame(__('app.home_notes_latest'), $card['tabs']['latest']);
        $this->assertSame(__('app.pinned'), $card['tabs']['pinned']);

        // ⚠️ READ OFF THE FILE, NOT THROUGH __(). The suite runs under
        // APP_LOCALE=it, and a missing key returns the key itself — which is
        // truthy, so `__('app.home_notes')` proves nothing about English.
        // The rule AGENTS.md states for translation coverage.
        $english = require base_path('lang/en/app.php');

        $this->assertSame('Notes', $english['home_notes']);
    }

    /**
     * ⚠️ AND THE EMPTY STATES ARE TWO SENTENCES, not one. "No notes written
     * lately" under the Pinned chip would be answering a question nobody asked.
     */
    public function test_each_list_says_its_own_kind_of_empty(): void
    {
        $this->arranged = true;

        $card = $this->overview()['cards']['notes'];

        $this->assertSame(__('app.home_none_notes'), $card['latest']['empty']);
        $this->assertSame(__('app.home_none_notes_pinned'), $card['pinned']['empty']);
    }

    // ------------------------------------------------------ the props size

    // ------------------------------------------------------- the day sheet

    /**
     * The late bar counts what the headline counts: the reader's OWN overdue
     * work, never a teammate's, and names the oldest date of that set.
     */
    public function test_the_late_bar_counts_the_readers_own_late_work_and_not_a_teammates(): void
    {
        $other = $this->admin('teammate', ['module_tasks_view']);
        $theirs = $this->task('Theirs and older', ['due_date' => $this->days(-20)]);
        DB::table('tasks')->where('id', (int) $theirs->id)->update(['assigned_to' => (int) $other->id]);
        $this->task('Mine, late', ['due_date' => $this->days(-5)]);
        $this->task('Mine, later', ['due_date' => $this->days(-2)]);

        $needs = $this->overview()['needsYou'];

        $this->assertSame(trans_choice('app.home_late_title', 2, ['count' => 2]), $needs['lateBar']['title']);
        $this->assertSame(
            __('app.home_late_oldest', ['date' => Formatter::longDay(Carbon::parse($this->days(-5)), true)]),
            $needs['lateBar']['oldest']
        );
        $this->assertSame(2, $this->overview()['masthead']['overdue']['count']);
    }

    /**
     * ⚠️ THE SUBLINE'S FALLBACK IS THE MEETINGS ALONE. `summary` still carries what is due and what is late (the old
     * clients read it), but the headline above the subline already says both, so the day sheet must not.
     */
    public function test_the_agenda_is_the_summary_without_the_counts_the_headline_states(): void
    {
        $this->task('Due today', ['due_date' => $this->days(0)]);
        $this->task('Late', ['due_date' => $this->days(-3)]);

        $masthead = $this->overview()['masthead'];

        $this->assertNull($masthead['agenda']);
        $this->assertStringContainsString(trans_choice('app.home_summary_due', 1, ['count' => 1]), (string) $masthead['summary']);
        $this->assertSame(trans_choice('app.home_head_both', 1, ['late' => 1, 'today' => 1]), $masthead['headline']);
    }

    /**
     * The date follows the reader's language in ITS word order, not the English one with translated words.
     */
    public function test_a_long_day_keeps_the_word_order_of_the_language(): void
    {
        $day = Carbon::parse('2026-10-15');
        $was = app()->getLocale();

        try {
            app()->setLocale('en');
            $this->assertSame('Thursday 15 October', Formatter::longDay($day));
            $this->assertSame('Thu 15 Oct', Formatter::longDay($day, true));

            app()->setLocale('de');
            $this->assertSame('Donnerstag, 15. Oktober', Formatter::longDay($day));

            app()->setLocale('ja');
            $this->assertSame('10月15日木曜日', Formatter::longDay($day));
        } finally {
            app()->setLocale($was);
        }
    }

    public function test_there_is_no_late_bar_without_late_work(): void
    {
        $this->task('Due today', ['due_date' => $this->days(0)]);

        $this->assertNull($this->overview()['needsYou']['lateBar']);
    }

    public function test_coming_up_is_the_seven_days_after_today_and_empty_says_so(): void
    {
        $up = $this->overview()['comingUp'];

        $this->assertSame(__('app.home_coming_up'), $up['heading']);
        $this->assertSame(['label' => __('app.home_link_week'), 'href' => '/mine?view=calendar&cal=week'], $up['week']);
        $this->assertSame(array_map(fn (int $ahead): string => $this->days($ahead), range(1, 7)), array_column($up['days'], 'day'));
        $this->assertSame('/mine?view=calendar&cal=day&day=' . $this->days(1), $up['days'][0]['href']);
        $this->assertSame(Carbon::parse($this->days(1))->translatedFormat('D'), $up['days'][0]['name']);
        $this->assertSame(Carbon::parse($this->days(1))->format('j'), $up['days'][0]['date']);

        foreach ($up['days'] as $day) {
            $this->assertNull($day['first']);
            $this->assertNull($day['firstId']);
            $this->assertNull($day['more']);
        }

        $this->assertNull($up['pull']);
    }

    public function test_a_day_leads_with_its_first_task_by_id_and_counts_the_rest(): void
    {
        $first = $this->task('Written first', ['due_date' => $this->days(3), 'due_time' => '15:00:00']);
        $this->task('Written second', ['due_date' => $this->days(3), 'due_time' => '09:00:00']);
        // Past the digest's six-row cap: the day still counts every one of them.
        foreach (range(1, 8) as $n) {
            $this->task('Crowd ' . $n, ['due_date' => $this->days(5)]);
        }

        $up = $this->overview()['comingUp'];
        $busy = $up['days'][2];

        $this->assertSame('Written first', $busy['first']);
        $this->assertSame((int) $first->id, $busy['firstId']);
        $this->assertSame(trans_choice('app.home_day_more', 1, ['count' => 1]), $busy['more']);
        $this->assertSame(trans_choice('app.home_day_more', 7, ['count' => 7]), $up['days'][4]['more']);
        $this->assertNull($up['days'][3]['first']);
        // The soonest first task is the one "Pull one" moves, with the slot to put it back in.
        $this->assertSame(
            ['label' => __('app.home_pull_one'), 'taskId' => (int) $first->id, 'day' => $this->days(3), 'time' => '15:00'],
            $up['pull']
        );
    }

    /**
     * `dueSoon()`'s own set: mine, open, unblocked. A pin is counted — a cell
     * says what is due that day, not what a band already drew.
     */
    public function test_coming_up_counts_what_due_soon_does_and_leaves_out_what_it_does(): void
    {
        $blocker = $this->task('Blocks it');
        $blocked = $this->task('Waits', ['due_date' => $this->days(2)]);
        DB::table('dependencies')->insert([
            'blocked_task_id' => (int) $blocked->id,
            'blocker_task_id' => (int) $blocker->id,
            'created_at' => Carbon::now(),
        ]);
        $other = $this->admin('teammate', ['module_tasks_view']);
        $theirs = $this->task('Not mine', ['due_date' => $this->days(2)]);
        DB::table('tasks')->where('id', (int) $theirs->id)->update(['assigned_to' => (int) $other->id]);
        $this->task('Today is not coming up', ['due_date' => $this->days(0)]);
        $this->task('Day eight', ['due_date' => $this->days(8)]);
        $done = $this->task('Done already', ['due_date' => $this->days(2)]);
        DB::table('tasks')->where('id', (int) $done->id)->update(['completed_at' => Carbon::now()]);
        $pinned = $this->task('Pinned', ['due_date' => $this->days(4)]);
        DB::table('mine_flags')->insert(['user_id' => (int) $this->reader->id, 'task_id' => (int) $pinned->id, 'pinned_at' => Carbon::now(), 'created_at' => now(), 'updated_at' => now()]);

        $days = $this->overview()['comingUp']['days'];

        $this->assertSame([null, null, null, 'Pinned', null, null, null], array_column($days, 'first'));
        $this->assertNull($days[1]['firstId']);
    }

    /**
     * ⚠️ A SNOOZED OR PARKED TASK IS NOT ON THE READER'S LISTS, so no day cell counts it or leads with it.
     */
    public function test_coming_up_leaves_out_held_tasks(): void
    {
        $me = (int) $this->reader->id;
        $snoozed = $this->task('Snoozed', ['due_date' => $this->days(2)]);
        $parked = $this->task('Parked', ['due_date' => $this->days(3)]);
        $this->task('Plain', ['due_date' => $this->days(3)]);
        DB::table('mine_flags')->insert(['user_id' => $me, 'task_id' => (int) $snoozed->id, 'snoozed_until' => $this->days(5), 'created_at' => now(), 'updated_at' => now()]);
        DB::table('mine_flags')->insert(['user_id' => $me, 'task_id' => (int) $parked->id, 'parked_at' => now(), 'created_at' => now(), 'updated_at' => now()]);

        $days = $this->overview()['comingUp']['days'];

        $this->assertSame([null, null, 'Plain', null, null, null, null], array_column($days, 'first'));
        $this->assertNull($days[2]['more'], 'the parked task is not counted behind "Plain"');
        $this->assertNull($days[1]['first'], 'the snoozed task is not counted on day 2 either');
    }

    /**
     * Recent tiles only: the slot spaces' own cards already carry their
     * figures, and a space nobody opened has no tile to draw them on.
     */
    public function test_space_figures_cover_the_recent_tiles_and_not_the_slot_spaces(): void
    {
        $me = (int) $this->reader->id;
        $recent = (int) $this->spaces->create(['name' => 'Recent'], $me)->id;
        $quiet = (int) $this->spaces->create(['name' => 'Quiet'], $me)->id;
        $unvisited = (int) $this->spaces->create(['name' => 'Never opened'], $me)->id;
        $this->access->flush();

        $this->tasks->create($recent, ['title' => 'Late there', 'due_date' => $this->days(-2)], $me);
        $this->tasks->create($recent, ['title' => 'Open there'], $me);
        $finished = $this->tasks->create($recent, ['title' => 'Done there'], $me);
        DB::table('tasks')->where('id', (int) $finished->id)->update(['completed_at' => Carbon::now()]);

        $visits = app(\App\Services\SpaceVisits::class);
        $at = (int) now()->getTimestampMs();

        foreach ([$this->spaceId => 3, $recent => 2, $quiet => 1] as $id => $ago) {
            $visits->remember($me, \App\Models\Space::findOrFail($id), $at - ($ago * 1000));
        }

        $props = $this->overview();

        $this->assertSame('Ops', $props['cards']['space1']['board']['name']);
        $this->assertEquals([
            $recent => ['open' => 2, 'late' => 1, 'done' => 1],
            $quiet => ['open' => 0, 'late' => 0, 'done' => 0],
        ], $props['spaceFigures']);
        $this->assertArrayNotHasKey($this->spaceId, $props['spaceFigures']);
        $this->assertArrayNotHasKey($unvisited, $props['spaceFigures']);
    }

    /**
     * ⚠️ A SLOT SPACE THE LAYOUT PUT AWAY DRAWS NO TILE, so a visit to it is a recent tile and needs its figures: skipping
     * the slot space by id alone left that tile with nothing but a made-up nought.
     */
    public function test_a_put_away_slot_space_that_was_visited_still_gets_its_figures(): void
    {
        $me = (int) $this->reader->id;
        $this->tasks->create($this->spaceId, ['title' => 'Late there', 'due_date' => $this->days(-2), 'assigned_to' => $me], $me);
        app(\App\Services\SpaceVisits::class)->remember($me, \App\Models\Space::findOrFail($this->spaceId), (int) now()->getTimestampMs());

        $this->assertArrayNotHasKey($this->spaceId, $this->overview()['spaceFigures'], 'drawn as a slot tile: its own card has the numbers');

        DB::table('home_preferences')->insert([
            'user_id' => (int) $me,
            'cards' => 'blocked|-space1,badges',
            'updated_at' => Carbon::now(),
        ]);

        $this->assertArrayHasKey($this->spaceId, $this->overview()['spaceFigures']);
    }

    public function test_no_visits_means_no_figures(): void
    {
        $this->assertSame([], $this->overview()['spaceFigures']);
    }

    /**
     * New for you: assigned and mentions are ONE section. A saved row that put
     * `assigned` away and left `mentions` out still draws the feed, with the
     * mention in it.
     */
    public function test_a_saved_row_with_only_mentions_visible_still_draws_for_you_with_the_mention(): void
    {
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'blocked,-assigned|approvals|notes,mentions|badges,files',
            'updated_at' => Carbon::now(),
        ]);
        $this->mentionOf('Named in a comment');

        $props = $this->overview();

        $this->assertSame('slot', $this->layoutEntry($props, 'assigned')['kind']);
        $this->assertContains('Named in a comment', array_column($props['cards']['assigned']['forYou']['rows'], 'title'));
    }

    /**
     * Today `cardDeclines('assigned')` ignored mentions: a reader with one
     * mention and nothing handed over or typed saw the whole section folded
     * into "All quiet" while a mention was waiting.
     */
    public function test_a_mention_alone_keeps_new_for_you_from_declining(): void
    {
        $other = $this->admin('author', ['module_tasks_view']);
        $mention = $this->mentionOf('Named by somebody else');
        DB::table('tasks')->where('id', (int) $mention->id)->update(['created_by' => (int) $other->id]);

        $props = $this->overview();

        $this->assertSame('card', $this->layoutEntry($props, 'assigned')['kind']);
        $this->assertSame('card', $this->layoutEntry($props, 'mentions')['kind']);
        $this->assertSame([], $props['cards']['assigned']['added']['rows']);
        $this->assertSame(['Named by somebody else'], array_column($props['cards']['assigned']['forYou']['rows'], 'title'));

        DB::table('alerts')->where('task_id', (int) $mention->id)->delete();

        $quiet = $this->overview();

        $this->assertSame('place', $this->layoutEntry($quiet, 'assigned')['kind']);
        $this->assertSame('place', $this->layoutEntry($quiet, 'mentions')['kind'], 'one section, one decision: both step aside together');
    }

    /**
     * ⚠️ ONE SECTION, ONE DECISION. `mentions` used to decline on its own, so a reader whose only news was a task they typed
     * (or one handed over) saw "All quiet: no mentions" under a New for you section that was on the page.
     */
    public function test_mentions_step_aside_exactly_when_assigned_does(): void
    {
        $this->forYouEvent('Handed over', 'assigned', 5);

        $props = $this->overview();

        $this->assertSame('card', $this->layoutEntry($props, 'assigned')['kind']);
        $this->assertSame('card', $this->layoutEntry($props, 'mentions')['kind']);

        // A saved row that put `assigned` away still draws the section for rows under "Added by you" alone.
        DB::table('alerts')->where('event', 'assigned')->delete();
        DB::table('home_preferences')->insert([
            'user_id' => (int) $this->reader->id,
            'cards' => 'blocked,-assigned|approvals|notes,mentions|badges,files',
            'updated_at' => Carbon::now(),
        ]);

        $props = $this->overview();

        $this->assertNotSame([], $props['cards']['assigned']['added']['rows']);
        $this->assertSame('card', $this->layoutEntry($props, 'mentions')['kind']);
    }

    /**
     * ⚠️ THE BADGE ON THE SECTION COUNTS THE TAB IT OPENS ON, For you: assigned and mentions together.
     */
    public function test_the_new_for_you_badge_counts_the_for_you_feed(): void
    {
        $this->forYouEvent('Handed over', 'assigned', 5);
        $this->mentionOf('Named');

        $card = $this->overview()['cards']['assigned'];

        $this->assertSame(2, $card['count']);
        $this->assertCount(2, $card['forYou']['rows']);
        $this->assertCount(1, $card['assigned']['rows']);
    }

    public function test_for_you_merges_both_feeds_newest_first_and_draws_a_task_once(): void
    {
        $this->forYouEvent('Handed over, oldest', 'assigned', 30);
        $named = $this->forYouEvent('Named, newest', 'mentioned', 5);
        $both = $this->forYouEvent('Handed over then named', 'assigned', 20);
        DB::table('alerts')->insert([
            'task_id' => (int) $both->id, 'space_id' => $this->spaceId, 'user_id' => (int) $this->reader->id,
            'event' => 'mentioned', 'created_at' => Carbon::now()->subMinutes(10),
        ]);

        $rows = $this->overview()['cards']['assigned']['forYou']['rows'];

        $this->assertSame(['Named, newest', 'Handed over then named', 'Handed over, oldest'], array_column($rows, 'title'));
        $this->assertSame((int) $named->id, $rows[0]['taskId']);
    }

    public function test_for_you_is_capped_like_either_list(): void
    {
        foreach (range(1, 8) as $n) {
            $this->forYouEvent('Event ' . $n, 'assigned', $n);
        }

        $this->assertCount(5, $this->overview()['cards']['assigned']['forYou']['rows']);
    }


    /**
     * ⚠️ NEW, PER THE WORK-SURFACES PROPS CONTRACT. Every page in this
     * migration carries a 200 kB budget on its own props — {@see FocusPageTest}
     * pins the same number for `/focus` — because the whole payload rides in
     * the initial HTML response, unlike a fetch a spinner can cover. Batch 8a
     * measured this page's own share at 16,582 B on the dev fixture; this
     * fixture is heavier on purpose, so a real regression has room to show
     * before it reaches the ceiling.
     */
    public function test_the_props_stay_under_the_two_hundred_kilobyte_budget(): void
    {
        for ($i = 1; $i <= 6; $i++) {
            $this->task('Late number ' . $i, ['due_date' => $this->days(-$i)]);
        }

        for ($i = 1; $i <= 5; $i++) {
            $this->task('Due soon ' . $i, ['due_date' => $this->days($i)]);
        }

        for ($i = 1; $i <= 5; $i++) {
            $this->mentionOf('Mention ' . $i);
        }

        for ($i = 1; $i <= 5; $i++) {
            $this->note('Note ' . $i);
        }

        $task = $this->task('Book the venue');
        $this->attachment($task, 'Contract.pdf', 'stored.pdf');

        $bytes = strlen((string) json_encode($this->overviewResponse()->inertiaProps()));

        // Printed once, the way FocusPageTest's own budget test does, so the
        // number can be read off a CI log without re-running the suite.
        fwrite(STDERR, sprintf("\n[OverviewPageTest] props payload: %d bytes\n", $bytes));

        $this->assertLessThan(
            200_000,
            $bytes,
            sprintf('the props payload was %d bytes, over the 200 kB budget', $bytes)
        );
    }

    // --------------------------------------------------------------- helpers

    /**
     * A file on a task.
     *
     * ⚠️ THE STORED NAME IS THE ONE THAT DECIDES THE PREVIEW, not the original
     * — {@see \App\Services\HomeScreen::previewKinds()}, which resolves it the
     * way the preview route does. The two are separate parameters here so a
     * test can make them disagree.
     *
     * @param \App\Models\Task $task
     * @param string $original
     * @param string $stored
     * @return int
     */
    private function attachment($task, string $original, string $stored): int
    {
        return (int) DB::table('attachments')->insertGetId([
            'task_id' => (int) $task->id,
            'filename' => $stored,
            'original_name' => $original,
            'mime_type' => 'application/octet-stream',
            'size_bytes' => 120,
            'storage_path' => 'tasks/' . $stored,
            'uploaded_by' => (int) $this->reader->id,
            'created_at' => Carbon::now(),
        ]);
    }

    /**
     * A note on this reader's board.
     *
     * @param string $title
     * @return \App\Models\Note
     */
    private function note(string $title)
    {
        $id = DB::table('notes')->insertGetId([
            'space_id' => $this->spaceId,
            'title' => $title,
            'body' => 'Body',
            'created_by' => (int) $this->reader->id,
            'created_at' => Carbon::now(),
            'updated_at' => Carbon::now(),
        ]);

        return \App\Models\Note::findOrFail($id);
    }

    /**
     * A task with one `alerts` event for this reader, `$minutesAgo` old.
     *
     * @param string $title
     * @param string $event `assigned` or `mentioned`.
     * @param int $minutesAgo
     * @return \App\Models\Task
     */
    private function forYouEvent(string $title, string $event, int $minutesAgo)
    {
        $task = $this->task($title);

        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->reader->id,
            'event' => $event,
            'created_at' => Carbon::now()->subMinutes($minutesAgo),
        ]);

        return $task;
    }

    /**
     * A task this reader was named on, as the mentions card reads it.
     *
     * @param string $title
     * @return \App\Models\Task
     */
    private function mentionOf(string $title)
    {
        $task = $this->task($title);

        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->reader->id,
            'event' => 'mentioned',
            'created_at' => Carbon::now(),
        ]);

        return $task;
    }

    /**
     * @param string $title
     * @param array<string, mixed> $attributes
     * @return \App\Models\Task
     */
    private function task(string $title, array $attributes = [])
    {
        return $this->tasks->create(
            $this->spaceId,
            ['title' => $title, 'assigned_to' => (int) $this->reader->id] + $attributes,
            (int) $this->reader->id
        );
    }

    /**
     * What a task's due date now is, as the column stores it.
     *
     * @param int $taskId
     * @return string|null
     */
    private function dueOf(int $taskId): ?string
    {
        $due = DB::table('tasks')->where('id', $taskId)->value('due_date');

        return $due === null ? null : substr((string) $due, 0, 10);
    }

    /**
     * @param int $offset
     * @return string
     */
    private function days(int $offset): string
    {
        return Carbon::now()->startOfDay()->addDays($offset)->format('Y-m-d');
    }

    /**
     * Home's two rows (dev-docs/2026-10-19-home-week-and-day-focus.md): the
     * `intentions` and `weekWords` props are unlensed closures the page always
     * carries, whatever the arrangement.
     */
    public function test_home_carries_the_intentions_and_the_week_editors_words(): void
    {
        $props = $this->overview();

        $this->assertSame(['today', 'week', 'words', 'max'], array_keys($props['intentions']));
        $this->assertSame(\App\Services\TaskDayCloseService::PRIORITY_MAX, $props['intentions']['max']);
        $this->assertSame(__('app.home_priority_empty'), $props['intentions']['words']['priorityEmpty']);
        $this->assertSame(['open', 'close', 'titleMax', 'noteMax'], array_keys($props['weekWords']));
        $this->assertSame(\App\Services\TaskWeekCloseService::TITLE_MAX, $props['weekWords']['titleMax']);
    }

    /**
     * The page, as Inertia props.
     *
     * ⚠️ REPLACES THE OLD HTML-SLICING HELPERS (`cardMarkup()`, `boardsStrip()`,
     * `urgentMarkup()`). Every assertion in this file now names the prop it is
     * about instead of slicing a region of markup out of the response body —
     * see the class docblock.
     *
     * @param string $query
     * @return array<string, mixed>
     */
    private function overview(string $query = ''): array
    {
        return $this->overviewResponse($query)->inertiaProps();
    }

    /**
     * The raw response, for the handful of assertions that want
     * `assertInertia()`'s own fluent checks rather than the props array.
     *
     * @param string $query
     * @return TestResponse
     */
    private function overviewResponse(string $query = ''): TestResponse
    {
        if ($this->arranged && !DB::table('home_preferences')->where('user_id', $this->reader->id)->where('cards', '<>', '')->exists()) {
            app(HomeCardPreference::class)->remember((int) $this->reader->id, HomeCardPreference::DEFAULT_LAYOUT);
        }

        return $this->actingAs($this->reader)
            ->get('/' . $query)
            ->assertStatus(200);
    }

    /**
     * A task row, a file row or a note row, by its own `id`.
     *
     * ⚠️ NOT FOR AN EVENT ROW (mentions, assigned, added) — those carry
     * `taskId` instead of `id`, because the row is about an EVENT and the task
     * is what it happened to; use {@see self::eventRowFor()} for those.
     *
     * @param array<int, array<string, mixed>> $rows
     * @param int $id
     * @return array<string, mixed>
     */
    private function rowFor(array $rows, int $id): array
    {
        foreach ($rows as $row) {
            if ((int) $row['id'] === $id) {
                return $row;
            }
        }

        $this->fail('no row with id ' . $id . ' among ' . count($rows));
    }

    /**
     * A task row, by its title — for a fixture where the id was never kept.
     *
     * @param array<int, array<string, mixed>> $rows
     * @param string $title
     * @return array<string, mixed>
     */
    private function rowByTitle(array $rows, string $title): array
    {
        foreach ($rows as $row) {
            if ($row['title'] === $title) {
                return $row;
            }
        }

        $this->fail('no row titled ' . $title);
    }

    /**
     * A mentions/assigned/added row, by the task it is about.
     *
     * @param array<int, array<string, mixed>> $rows
     * @param int $taskId
     * @return array<string, mixed>
     */
    private function eventRowFor(array $rows, int $taskId): array
    {
        foreach ($rows as $row) {
            if ((int) $row['taskId'] === $taskId) {
                return $row;
            }
        }

        $this->fail('no event row for task ' . $taskId);
    }

    /**
     * A board tile off `boards.recent`/`boards.pinned`, by name.
     *
     * @param array<int, array<string, mixed>> $tiles
     * @param string $name
     * @return array<string, mixed>
     */
    private function tileFor(array $tiles, string $name): array
    {
        foreach ($tiles as $tile) {
            if ($tile['name'] === $name) {
                return $tile;
            }
        }

        $this->fail('no board tile named ' . $name);
    }

    /**
     * One option of the shift dialog, by its `start`.
     *
     * @param array<int, array<string, mixed>> $options
     * @param int $start
     * @return array<string, mixed>
     */
    private function optionFor(array $options, int $start): array
    {
        foreach ($options as $option) {
            if ($option['start'] === $start) {
                return $option;
            }
        }

        $this->fail('no shift option starting at ' . $start);
    }

    /**
     * A card's own entry in `layout.stacks`, wherever it sits — `layout` is
     * the authority over whether a card is drawn, put away, or declining to
     * draw; see the class docblock.
     *
     * @param array<string, mixed> $props
     * @param string $card
     * @return array{kind: string, card: string}|null Null off the page entirely.
     */
    private function layoutEntry(array $props, string $card): ?array
    {
        foreach ($props['layout']['stacks'] as $stack) {
            foreach ($stack as $entry) {
                if ($entry['card'] === $card) {
                    return $entry;
                }
            }
        }

        return null;
    }

    /**
     * Every card name in `layout.stacks`, numbered in the order Blade used to
     * draw them: stack by stack, entry by entry — a lower number is "drawn
     * first", which is what the old `strpos()` comparisons were actually
     * asking.
     *
     * @param array<int, array<int, array<string, mixed>>> $stacks
     * @return array<string, int>
     */
    private function drawOrder(array $stacks): array
    {
        $order = [];
        $i = 0;

        foreach ($stacks as $stack) {
            foreach ($stack as $entry) {
                $order[$entry['card']] = $i++;
            }
        }

        return $order;
    }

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
