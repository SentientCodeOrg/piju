<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Services\OverviewDigest;
use App\Services\TaskAccessService;
use App\Services\TaskDependencyService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * What the product's front page says.
 *
 * Overview stopped being a task list: it was a worse copy of `/tasks/mine` —
 * the same rows with four fewer views and no filters — and answers a different
 * question now. {@see OverviewDigest} is where each card's answer comes from,
 * and what is pinned here is the two things a card can be silently wrong
 * about: WHOSE work it counts, and whether a reader is shown something they
 * may not see.
 *
 * ⚠️ THE ACCESS CASES ARE THE POINT. Three of these cards read tables that
 * carry no board of their own — an attachment hangs off a task, a notification
 * off a task that may since have moved — so the `visibleTo` scope IS the check
 * and there is no second one further down. A test that only counted rows would
 * pass with the scope deleted.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/OverviewDigestTest.php
 */
final class OverviewDigestTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        '2026_08_18_210000_add_project_activity_to_tasks',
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
        '2026_08_21_214440_add_client_token_to_tasks',
        '2026_08_22_180510_add_reminder_to_tasks',
        '2026_08_23_065133_create_task_dependencies',
        // ⚠️ THE READER'S OWN BOARD, which the strip of boards deliberately
        // leaves out — so the column has to exist for the query that excludes
        // it, and for the test that pins the exclusion.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        // A board's notes, which the front page's last card reads. Three
        // migrations because the shelves and the drag order arrived after the
        // table did, and `Note` reads columns from all three.
        // ⚠️ THE RAIL'S PINS, which the strip's second answer reads. Without
        // this table TaskSpacePins::forRail() returns an empty rail by design
        // — a guard for the window between a deploy and its migrate — so a
        // fixture missing it would test the "no pins" branch and call it the
        // whole feature.
        '2026_08_18_234923_create_task_space_pins_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private OverviewDigest $digest;

    private User $owner;
    private User $mate;
    private User $outsider;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = app(TaskService::class);
        $this->digest = app(OverviewDigest::class);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->mate = $this->admin('mate', ['module_tasks_view', 'module_tasks_edit']);
        $this->outsider = $this->admin('outsider', ['module_tasks_view']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        // ⚠️ A MEMBER, because TaskService refuses to assign a task to somebody
        // who cannot see the board — which is right, and means "somebody else's
        // work" needs a somebody who is actually on it.
        $this->spaces->addMember(
            \App\Models\Space::find($this->spaceId),
            (int) $this->mate->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();
    }

    // ------------------------------------------------------- what needs them

    /**
     * ⚠️ ASSIGNED TO THEM, not merely visible. A board somebody can read is not
     * a claim on their day, and the card would otherwise fill with other
     * people's work the moment they joined a busy board.
     */
    public function test_it_lists_only_this_readers_own_late_and_today_work(): void
    {
        $mine = $this->task('Mine and late', ['due_date' => $this->days(-3), 'assigned_to' => (int) $this->owner->id]);
        $this->task('Mine and today', ['due_date' => $this->days(0), 'assigned_to' => (int) $this->owner->id]);

        // Three that must NOT be there.
        $this->task('Somebody else and late', ['due_date' => $this->days(-3), 'assigned_to' => (int) $this->mate->id]);
        $this->task('Mine but tomorrow', ['due_date' => $this->days(1), 'assigned_to' => (int) $this->owner->id]);
        $this->task('Mine but undated', ['assigned_to' => (int) $this->owner->id]);

        $found = $this->digest->needsYouNow((int) $this->owner->id);

        // Today first, then the late ones.
        $this->assertSame(
            ['Mine and today', 'Mine and late'],
            $found->pluck('title')->all()
        );
        $this->assertSame((int) $mine->id, (int) $found->last()->id);
    }

    /**
     * Today's work leads; the overdue rows after it stay oldest-first and take the slots today leaves free.
     */
    public function test_due_today_leads_and_fills_the_cap(): void
    {
        for ($i = 1; $i <= 7; $i++) {
            $this->task('Late ' . $i, ['due_date' => $this->days(-8 + $i), 'assigned_to' => (int) $this->owner->id]);
        }
        $this->task('Today A', ['due_date' => $this->days(0), 'assigned_to' => (int) $this->owner->id]);
        $this->task('Today B', ['due_date' => $this->days(0), 'assigned_to' => (int) $this->owner->id]);

        $this->assertSame(
            ['Today A', 'Today B', 'Late 1', 'Late 2', 'Late 3', 'Late 4'],
            $this->digest->needsYouNow((int) $this->owner->id)->pluck('title')->all()
        );
    }

    /**
     * The cap is split: a pile of today's work cannot hide the late tasks.
     */
    public function test_late_work_keeps_a_share_of_the_cap_when_today_is_full(): void
    {
        for ($i = 1; $i <= 7; $i++) {
            $this->task('Late ' . $i, ['due_date' => $this->days(-8 + $i), 'assigned_to' => (int) $this->owner->id]);
            $this->task('Today ' . $i, ['due_date' => $this->days(0), 'assigned_to' => (int) $this->owner->id]);
        }

        $this->assertSame(
            ['Today 1', 'Today 2', 'Today 3', 'Late 1', 'Late 2', 'Late 3'],
            $this->digest->needsYouNow((int) $this->owner->id)->pluck('title')->all()
        );
    }

    /**
     * A task that has been closed is not waiting for anybody, however late it
     * was — every card of work on this page lists OPEN work only.
     */
    public function test_a_finished_task_is_not_waiting(): void
    {
        $done = $this->task('Was late, is done', [
            'due_date' => $this->days(-9),
            'assigned_to' => (int) $this->owner->id,
        ]);
        DB::table('tasks')->where('id', $done->id)->update(['completed_at' => Carbon::now()]);

        $this->assertCount(0, $this->digest->needsYouNow((int) $this->owner->id));
        $this->assertSame(['overdue' => 0, 'today' => 0], $this->digest->urgency((int) $this->owner->id));
    }

    /**
     * ⚠️ THE CARD IS CAPPED AND THE COUNT IS NOT. "6 overdue" over a card
     * showing six rows would be the cap talking rather than the reader's day,
     * which is the one number they opened the page for.
     */
    public function test_the_count_outruns_the_card(): void
    {
        for ($i = 0; $i < 9; $i++) {
            $this->task('Late ' . $i, [
                'due_date' => $this->days(-1 - $i),
                'assigned_to' => (int) $this->owner->id,
            ]);
        }

        $this->assertCount(OverviewDigest::ROWS, $this->digest->needsYouNow((int) $this->owner->id));
        $this->assertSame(9, $this->digest->urgency((int) $this->owner->id)['overdue']);
    }

    /**
     * ⚠️ THE CARD AFTER THE LATE ONE STARTS WHERE THAT ONE STOPS. Strictly
     * after today, so no task can be drawn in both — and seven days out,
     * because that is the window {@see \App\Services\DueBucket} already
     * calls soon.
     */
    public function test_what_is_due_soon_starts_the_day_after_today(): void
    {
        $this->task('Late', ['due_date' => $this->days(-1), 'assigned_to' => (int) $this->owner->id]);
        $this->task('Today', ['due_date' => $this->days(0), 'assigned_to' => (int) $this->owner->id]);
        $this->task('Tomorrow', ['due_date' => $this->days(1), 'assigned_to' => (int) $this->owner->id]);
        $this->task('The seventh day', ['due_date' => $this->days(7), 'assigned_to' => (int) $this->owner->id]);
        $this->task('The eighth', ['due_date' => $this->days(8), 'assigned_to' => (int) $this->owner->id]);
        $this->task('Undated', ['assigned_to' => (int) $this->owner->id]);

        $this->assertSame(
            ['Tomorrow', 'The seventh day'],
            $this->digest->dueSoon((int) $this->owner->id)->pluck('title')->all()
        );

        // And the two cards do not share a row between them.
        $this->assertSame(
            ['Today', 'Late'],
            $this->digest->needsYouNow((int) $this->owner->id)->pluck('title')->all()
        );
    }

    // -------------------------------------------------- one row, one card

    /**
     * ⚠️ EVERY OPEN TASK LANDS IN EXACTLY ONE OF THE THREE. An overdue approval
     * waiting on an unfinished blocker used to satisfy all of them at once —
     * three rows on one page carrying the same `data-task-id` and the same
     * `data-complete`, which web/completeToggle.ts answers BY ID: ticking one copy
     * left the others unticked with their cards' counts one too high.
     */
    public function test_one_task_is_never_drawn_by_two_cards(): void
    {
        $links = app(TaskDependencyService::class);

        $approval = $this->task('Sign it', [
            'type' => 'approval',
            'due_date' => $this->days(-2),
            'assigned_to' => (int) $this->owner->id,
        ]);
        $blocker = $this->task('Not done yet', ['assigned_to' => (int) $this->owner->id]);
        $links->link($approval, $blocker, (int) $this->owner->id);

        $lateAndBlocked = $this->task('Late and waiting', [
            'due_date' => $this->days(-2),
            'assigned_to' => (int) $this->owner->id,
        ]);
        $links->link($lateAndBlocked, $blocker, (int) $this->owner->id);

        $soonAndBlocked = $this->task('Soon and waiting', [
            'due_date' => $this->days(2),
            'assigned_to' => (int) $this->owner->id,
        ]);
        $links->link($soonAndBlocked, $blocker, (int) $this->owner->id);

        $adminId = (int) $this->owner->id;
        $seen = [];

        foreach (['needsYouNow', 'dueSoon', 'approvals', 'blocked'] as $card) {
            foreach ($this->digest->{$card}($adminId) as $task) {
                $seen[] = (int) $task->id;
            }
        }

        $this->assertSame(
            array_values(array_unique($seen)),
            $seen,
            'a task drawn by two cards puts two rows with one data-task-id on the page'
        );

        // And each landed where it belongs rather than nowhere at all.
        $this->assertSame(['Sign it'], $this->digest->approvals($adminId)->pluck('title')->all());
        $this->assertSame(
            ['Late and waiting', 'Soon and waiting'],
            $this->digest->blocked($adminId)->pluck('title')->all()
        );
    }

    /**
     * ⚠️ WITHOUT THE TABLE, NOTHING IS BLOCKED — so every task belongs in the
     * date cards, which is what the unfiltered query already returns. The
     * fallback has to be that way round: dropping the whole card would be
     * right, dropping every dated row would not.
     */
    public function test_the_date_cards_survive_a_missing_dependency_table(): void
    {
        $this->task('Still due', ['due_date' => $this->days(2), 'assigned_to' => (int) $this->owner->id]);

        app()->forgetInstance(TaskDependencyService::class);

        $this->assertSame(
            ['Still due'],
            $this->digest->dueSoon((int) $this->owner->id)->pluck('title')->all()
        );
    }

    // ------------------------------------------------------------ the boards

    public function test_a_board_says_how_much_is_open_on_it_and_how_much_is_late(): void
    {
        $this->task('Open and late', ['due_date' => $this->days(-2)]);
        $this->task('Open and soon', ['due_date' => $this->days(4)]);
        $this->task('Open and undated');

        $shut = $this->task('Closed', ['due_date' => $this->days(-2)]);
        DB::table('tasks')->where('id', $shut->id)->update(['completed_at' => Carbon::now()]);

        $board = $this->digest->spaces((int) $this->owner->id)->firstWhere('id', $this->spaceId);

        $this->assertNotNull($board);
        $this->assertSame(3, $board->open_count, 'the finished one is not open work');
        $this->assertSame(1, $board->late_count);
    }

    /**
     * ⚠️ NOT THE PERSONAL BOARD. It has its own entry in the rail and is not
     * somewhere work "lives" in the sense this strip means — listed among the
     * team's boards it read as one somebody had forgotten to file.
     */
    public function test_the_personal_board_is_not_one_of_these(): void
    {
        $personal = $this->spaces->personalFor((int) $this->owner->id);
        $this->access->flush();

        $this->assertNotContains(
            (int) $personal->id,
            $this->digest->spaces((int) $this->owner->id)->pluck('id')->map('intval')->all()
        );
    }

    public function test_an_archived_board_drops_out(): void
    {
        DB::table('spaces')->where('id', $this->spaceId)->update(['archived_at' => Carbon::now()]);

        $this->assertCount(0, $this->digest->spaces((int) $this->owner->id));
    }

    // ------------------------------------------------ the strip's other answer

    /**
     * ⚠️ RAIL ORDER, NOT RECENCY, and the two are made to disagree here on
     * purpose. The pins are a list somebody arranged; a strip that re-sorted
     * them would contradict the sidebar two inches to its left about the order
     * of the same boards.
     */
    public function test_the_pinned_strip_is_in_the_order_the_reader_arranged(): void
    {
        $second = (int) $this->spaces->create(['name' => 'Later'], (int) $this->owner->id)->id;
        $this->access->flush();

        // 'Later' is the more recently touched of the two, so recency and the
        // reader's order are opposites from here on.
        $this->pin($second, 0);
        $this->pin($this->spaceId, 1);

        $this->assertSame(
            [$second, $this->spaceId],
            $this->digest->pinnedSpaces((int) $this->owner->id)->pluck('id')->map('intval')->all()
        );
    }

    public function test_the_pinned_strip_carries_the_same_counts_as_the_recent_one(): void
    {
        $this->task('Open and late', ['due_date' => $this->days(-2)]);
        $this->task('Open and undated');
        $this->pin($this->spaceId, 0);

        $board = $this->digest->pinnedSpaces((int) $this->owner->id)->firstWhere('id', $this->spaceId);

        $this->assertNotNull($board);
        $this->assertSame(2, $board->open_count);
        $this->assertSame(1, $board->late_count);
    }

    /**
     * ⚠️ A PIN IS NOT ACCESS. Somebody removed from a board keeps the row until
     * they unpin it, and the strip must not be the thing that keeps showing it
     * to them — {@see TaskSpacePins::forRail()} is where that is enforced, and
     * this is the front page holding it to that.
     */
    public function test_a_pin_on_a_board_somebody_cannot_see_shows_nothing(): void
    {
        $this->pin($this->spaceId, 0);

        $this->assertCount(0, $this->digest->pinnedSpaces((int) $this->outsider->id));
    }

    /**
     * The emptiness is load-bearing: it is what tells the view to draw no
     * filter at all rather than a chip leading to an empty strip.
     */
    public function test_a_reader_with_no_pins_gets_an_empty_strip(): void
    {
        $this->assertCount(0, $this->digest->pinnedSpaces((int) $this->owner->id));
    }

    public function test_the_pinned_strip_is_capped_like_the_recent_one(): void
    {
        $this->pin($this->spaceId, 0);

        for ($i = 0; $i < OverviewDigest::SPACES; $i++) {
            $this->pin((int) $this->spaces->create(['name' => 'Board ' . $i], (int) $this->owner->id)->id, $i + 1);
        }

        $this->access->flush();

        $this->assertCount(
            OverviewDigest::SPACES,
            $this->digest->pinnedSpaces((int) $this->owner->id)
        );
    }

    // ------------------------------------------------- one board's own card

    /**
     * ⚠️ THE WHOLE BOARD, NOT THE READER'S SLICE OF IT. Every other card on
     * this page counts what is waiting on the person reading it; this one is
     * about the board, which is why it can honestly differ from "Needs you
     * now" beside it — and why a count that quietly meant "mine, here" would
     * disagree with the strip of boards at the top of the same page.
     */
    public function test_a_space_card_counts_the_whole_board(): void
    {
        $this->task('Late, and somebody else\'s', [
            'due_date' => $this->days(-2),
            'assigned_to' => (int) $this->mate->id,
        ]);
        $this->task('Due this week', ['due_date' => $this->days(3)]);
        $this->task('Undated');

        $shut = $this->task('Finished today');
        DB::table('tasks')->where('id', $shut->id)->update(['completed_at' => Carbon::now()]);

        $card = $this->spaceCard($this->spaceId);

        $this->assertNotNull($card);
        $this->assertSame(3, $card['open'], 'the finished one is not open work');
        $this->assertSame(1, $card['late']);
        $this->assertSame(1, $card['soon']);
        $this->assertSame(1, $card['done_week']);
    }

    /**
     * ⚠️ A DEADLINE THAT HAS PASSED IS NOT "NEXT 7 DAYS". The two windows have
     * to meet at today and not overlap, or a late task would be counted twice
     * and the four figures would not add up against the open count.
     */
    public function test_a_late_task_is_not_also_due_soon(): void
    {
        $this->task('Late', ['due_date' => $this->days(-1)]);

        $card = $this->spaceCard($this->spaceId);

        $this->assertSame(1, $card['late']);
        $this->assertSame(0, $card['soon']);
    }

    /**
     * ⚠️ UNASSIGNED IS A ROW, NOT A GAP. A board where work belongs to nobody
     * is the single most useful thing this card says, and leaving it out would
     * make the named shares add up to less than the open count with nothing on
     * screen to explain the difference.
     */
    public function test_a_space_card_says_who_is_carrying_it_including_nobody(): void
    {
        $this->task('Theirs one', ['assigned_to' => (int) $this->mate->id]);
        $this->task('Theirs two', ['assigned_to' => (int) $this->mate->id]);
        $this->task('Mine', ['assigned_to' => (int) $this->owner->id]);
        $this->task('Nobody\'s');

        $card = $this->spaceCard($this->spaceId);

        $this->assertSame(4, $card['open']);
        $this->assertSame(1, $card['unassigned']);

        // Heaviest first: the card is scanned, and the question is who has most.
        $this->assertSame([2, 1], array_column($card['members'], 'open'));
        $this->assertSame((int) $this->mate->id, $card['members'][0]['id']);
        $this->assertSame(0, $card['others']);

        $this->assertSame(
            $card['open'],
            array_sum(array_column($card['members'], 'open')) + $card['unassigned'],
            'the shares and the unassigned row must account for every open task'
        );
    }

    /**
     * "and 3 others" answers "is this list the whole team". It counts PEOPLE,
     * not their tasks, or it would read as a fifth share.
     */
    public function test_the_load_list_is_capped_and_says_how_many_it_left_out(): void
    {
        $people = [];

        for ($i = 0; $i < 3; $i++) {
            $person = $this->admin('carrier' . $i, ['module_tasks_view', 'module_tasks_edit']);
            $this->spaces->addMember(
                \App\Models\Space::findOrFail($this->spaceId),
                (int) $person->id,
                'editor',
                (int) $this->owner->id
            );
            $people[] = $person;
        }

        $this->access->flush();

        foreach ($people as $person) {
            $this->task('For ' . $person->username, ['assigned_to' => (int) $person->id]);
        }

        $card = $this->spaceCard($this->spaceId, 2);

        $this->assertCount(2, $card['members']);
        $this->assertSame(1, $card['others']);
    }

    /**
     * ⚠️ NOBODY'S WORK MUST NOT TAKE A NAMED SLOT. The ranking happens in SQL
     * now, so the unassigned row is in the same window as the people — and on
     * most boards it holds MORE than any one person, which would have ranked a
     * real name off the card to make room for "Nobody yet". The `IS NULL` term
     * in the window's ORDER BY is what stops it.
     */
    public function test_unassigned_work_never_ranks_a_person_off_the_card(): void
    {
        // Five tasks belonging to nobody: more than either person holds.
        for ($i = 0; $i < 5; $i++) {
            $this->task('Nobody ' . $i);
        }

        $this->task('Theirs one', ['assigned_to' => (int) $this->mate->id]);
        $this->task('Theirs two', ['assigned_to' => (int) $this->mate->id]);
        $this->task('Mine', ['assigned_to' => (int) $this->owner->id]);

        $card = $this->spaceCard($this->spaceId, 2);

        $this->assertSame(5, $card['unassigned']);
        $this->assertSame([2, 1], array_column($card['members'], 'open'), 'both people kept their slots');
        $this->assertSame(0, $card['others']);
    }

    /**
     * The cut happens in SQL, so the tally of who did not survive it has to be
     * computed before the rows are dropped — a window count, not count() over
     * what came back.
     */
    public function test_the_others_tally_counts_people_the_query_never_returned(): void
    {
        $people = [];

        for ($i = 0; $i < 4; $i++) {
            $person = $this->admin('carrier' . $i, ['module_tasks_view', 'module_tasks_edit']);
            $this->spaces->addMember(
                \App\Models\Space::findOrFail($this->spaceId),
                (int) $person->id,
                'editor',
                (int) $this->owner->id
            );
            $people[] = $person;
        }

        $this->access->flush();

        foreach ($people as $person) {
            $this->task('For ' . $person->username, ['assigned_to' => (int) $person->id]);
        }

        $card = $this->spaceCard($this->spaceId, 1);

        $this->assertCount(1, $card['members']);
        $this->assertSame(3, $card['others'], 'three people held work and were not drawn');
    }

    public function test_a_board_that_is_gone_is_no_card_rather_than_an_error(): void
    {
        $this->assertNull($this->spaceCard($this->spaceId + 9999));
    }

    /**
     * ⚠️ THE SCOPE IS THE CHECK, which this method did not have when it took an
     * id and trusted a comment about who called it. A board's name and the
     * names of everyone assigned on it are what comes back, so an unscoped
     * public method was a way to read both for any id somebody cared to name.
     */
    public function test_a_space_card_is_refused_for_a_board_the_reader_cannot_see(): void
    {
        $this->task('Theirs', ['assigned_to' => (int) $this->owner->id]);

        $this->assertNotNull($this->spaceCard($this->spaceId));
        $this->assertNull($this->spaceCard($this->spaceId, 4, (int) $this->outsider->id));
    }

    /**
     * Four cards asked one at a time was three queries each. The page has a cap
     * of four, so the whole answer has to be a fixed handful however many the
     * reader keeps.
     *
     * ⚠️ FIVE NOW, AND THE INVARIANT IS THE "however many" RATHER THAN THE
     * NUMBER. `spaceLoad()` used to left-join `admins` to label its rows;
     * it asks HostDirectory for those names instead, which is one more round
     * trip and one fewer join. It is O(1) in the number of cards — the names of
     * everybody drawn across every board, resolved once after the ranking has
     * already dropped the rest — so what this test exists to catch, a query per
     * card, still fails it.
     *
     * ⚠️ AND THE FIFTH IS `spaceCounts()` ASKING THIS READER'S OWN ZONE —
     * dev-docs/2026-09-02-pijuapp-time-zones.md. "Late"/"soon"/"done" used to
     * bucket against `Carbon::now()`, the PROCESS clock, for free; asking
     * `HostClock` instead costs the one query `users.timezone` was always
     * going to cost the first time anything asks it in a request — memoized
     * afterwards ({@see \App\Support\Clock}'s own `$memo`), so it is paid
     * once per request in production, not once per card here either.
     *
     * ⚠️ EQUAL, NOT JUST UNDER A CEILING. A fixed `assertLessThanOrEqual(5, …)`
     * was true before the zone query was added and stayed true after, and it
     * would stay true if some future change taped one more unrelated query
     * onto `spaceOverviews()` — a ceiling this loose cannot see a regression
     * land. What the paragraph above actually claims is "one query each,
     * whatever the number of cards": two cards and five cards have to cost
     * the exact same fixed handful, because every one of those round trips is
     * already batched over every id at once rather than asked per card.
     *
     * ⚠️ TWO READERS, NOT TWO CALLS FOR ONE. {@see \App\Support\Clock}'s
     * `$memo` is keyed by user id, so measuring five cards with a SECOND call
     * for `$this->owner` would answer the zone query out of the memo for
     * free and hide a genuine per-card leak behind a count that only looks
     * flat.
     *
     * ⚠️ A FRESH READER, NOT `$this->mate`. `$this->mate` is added to
     * `$this->spaceId` in `setUp()` via `addMember()`, which notifies them —
     * and that notification is what warms {@see \App\Support\Clock}'s `$memo`
     * for their zone, silently, long before this test ever calls
     * `spaceOverviews()`. Measuring `$this->owner` (never notified of
     * anything) against `$this->mate` (already zone-warm from `setUp()`)
     * would compare a cold reader to a warm one and call the difference
     * "cards" — so the five-card reader here is a brand new admin this test
     * creates and never notifies, owning five boards of their own, cold the
     * same way `$this->owner` starts.
     *
     * ⚠️ THE OTHER CACHE — {@see \App\Services\TaskAccessService}'s own
     * `$spaceIdCache`, entirely separate from `Clock`'s — IS warmed
     * explicitly for both readers below, because `create()` flushes it on
     * every board it makes and a reader who just made four boards would
     * otherwise walk into the logged call cold while `$this->owner` (warmed
     * incidentally by `task('One', …)`'s assignee check) did not. Warming it
     * on purpose for both, and never touching `Clock` to do it, keeps that
     * one-time membership-resolution cost off the measurement symmetrically
     * — what the logged call pays for is only the boards, their counts,
     * their load, the names, and — the first time, for THIS reader — their
     * zone.
     */
    public function test_every_space_card_is_answered_in_one_pass(): void
    {
        $second = (int) $this->spaces->create(['name' => 'Second'], (int) $this->owner->id)->id;
        $this->access->flush();
        $this->task('One', ['assigned_to' => (int) $this->owner->id]);
        $this->access->visibleSpaceIds((int) $this->owner->id);

        DB::enableQueryLog();
        DB::flushQueryLog();

        $twoCards = $this->digest->spaceOverviews((int) $this->owner->id, [$this->spaceId, $second]);

        $twoCardQueries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $colleague = $this->admin('colleague', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();
        $third = (int) $this->spaces->create(['name' => 'Third'], (int) $colleague->id)->id;
        $fourth = (int) $this->spaces->create(['name' => 'Fourth'], (int) $colleague->id)->id;
        $fifth = (int) $this->spaces->create(['name' => 'Fifth'], (int) $colleague->id)->id;
        $sixth = (int) $this->spaces->create(['name' => 'Sixth'], (int) $colleague->id)->id;
        $seventh = (int) $this->spaces->create(['name' => 'Seventh'], (int) $colleague->id)->id;
        // ⚠️ AND A TASK, THE SAME AS `task('One', …)` GIVES THE OWNER ABOVE —
        // `spaceLoad()`'s member/names query only runs when a board has at
        // least one assignee. Without this, colleague's five empty boards
        // skip the names round trip entirely and "five cards" would cost
        // ONE FEWER query than "two cards" for a reason that has nothing to
        // do with the invariant this test pins — an empty page being
        // cheaper than a populated one, not five cards costing the same as
        // two. Self-assigned, like `task('One', …)`, so it does not touch
        // `Clock` the way notifying a DIFFERENT person would.
        $this->tasks->create($third, ['title' => 'Extra', 'assigned_to' => (int) $colleague->id], (int) $colleague->id);
        $this->access->flush();
        $this->access->visibleSpaceIds((int) $colleague->id);

        DB::enableQueryLog();
        DB::flushQueryLog();

        $fiveCards = $this->digest->spaceOverviews(
            (int) $colleague->id,
            [$third, $fourth, $fifth, $sixth, $seventh]
        );

        $fiveCardQueries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertCount(2, $twoCards);
        $this->assertCount(5, $fiveCards);
        $this->assertSame(
            $twoCardQueries,
            $fiveCardQueries,
            "two cards cost $twoCardQueries and five cost $fiveCardQueries — the boards, their counts, "
            . 'their load, the names and the reader\'s own zone must each be ONE query whatever the '
            . 'number of cards, not one per card.'
        );
        $this->assertLessThanOrEqual(5, $twoCardQueries, 'a sanity ceiling on the fixed per-request overhead.');
    }

    /**
     * The tile asks for open, late and done and nothing else, so who carries
     * the work is not read at all: one query fewer, and the numbers the same.
     */
    public function test_a_board_asked_for_its_figures_alone_skips_who_is_carrying_it(): void
    {
        $owner = (int) $this->owner->id;
        $this->task('Mine', ['assigned_to' => $owner, 'due_date' => $this->days(-1)]);
        $this->task('Nobody\'s');
        $this->access->visibleSpaceIds($owner);
        $this->digest->spaceOverviews($owner, [$this->spaceId]);

        DB::enableQueryLog();
        DB::flushQueryLog();
        $full = $this->digest->spaceOverviews($owner, [$this->spaceId]);
        $fullQueries = count(DB::getQueryLog());
        DB::flushQueryLog();
        $bare = $this->digest->spaceOverviews($owner, [$this->spaceId], 0);
        $bareQueries = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertSame(1, $full[$this->spaceId]['unassigned']);
        $this->assertSame(2, $bare[$this->spaceId]['open']);
        $this->assertSame(1, $bare[$this->spaceId]['late']);
        $this->assertSame(0, $bare[$this->spaceId]['unassigned']);
        $this->assertSame([], $bare[$this->spaceId]['members']);
        $this->assertLessThan($fullQueries, $bareQueries);
    }

    /**
     * ⚠️ TWO AGGREGATES WHATEVER THE WEEK HOLDS, which is why a busy week is
     * counted rather than capped at the card's six rows.
     */
    public function test_the_week_ahead_costs_the_same_two_queries_whatever_it_holds(): void
    {
        $owner = (int) $this->owner->id;
        $this->task('One', ['assigned_to' => $owner, 'due_date' => $this->days(2)]);
        $this->digest->comingUp($owner);

        DB::enableQueryLog();
        DB::flushQueryLog();
        $this->digest->comingUp($owner);
        $quiet = count(DB::getQueryLog());
        DB::disableQueryLog();

        foreach (range(1, 9) as $n) {
            $this->task('Crowd ' . $n, ['assigned_to' => $owner, 'due_date' => $this->days(($n % 7) + 1)]);
        }

        DB::enableQueryLog();
        DB::flushQueryLog();
        $week = $this->digest->comingUp($owner);
        $busy = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertSame($quiet, $busy);
        $this->assertSame(10, array_sum(array_column($week, 'count')));
        $this->assertCount(7, $week);
    }

    // ----------------------------------------------------------- approvals

    public function test_approvals_are_counted_apart_from_tasks(): void
    {
        $this->task('An ordinary task', ['assigned_to' => (int) $this->owner->id]);
        $this->task('Sign the lease', ['type' => 'approval', 'assigned_to' => (int) $this->owner->id]);
        $this->task('Somebody else signs', ['type' => 'approval', 'assigned_to' => (int) $this->mate->id]);

        $this->assertSame(
            ['Sign the lease'],
            $this->digest->approvals((int) $this->owner->id)->pluck('title')->all()
        );
    }

    // ------------------------------------------------------------- blocked

    /**
     * ⚠️ AN OPEN BLOCKER, NOT ANY BLOCKER. A blocker that is finished is still
     * part of the plan — it says why this task is where it is — but it is not
     * in the way, and a card that drew both alike would teach readers to
     * ignore it.
     */
    public function test_only_work_waiting_on_something_unfinished_is_blocked(): void
    {
        $links = app(TaskDependencyService::class);

        $waiting = $this->task('Book the venue', ['assigned_to' => (int) $this->owner->id]);
        $blocker = $this->task('Sign off the budget', ['assigned_to' => (int) $this->owner->id]);
        $links->link($waiting, $blocker, (int) $this->owner->id);

        $freed = $this->task('Send the invitations', ['assigned_to' => (int) $this->owner->id]);
        $finished = $this->task('Draft the list', ['assigned_to' => (int) $this->owner->id]);
        $links->link($freed, $finished, (int) $this->owner->id);
        DB::table('tasks')->where('id', $finished->id)->update(['completed_at' => Carbon::now()]);

        $found = $this->digest->blocked((int) $this->owner->id);

        $this->assertSame(['Book the venue'], $found->pluck('title')->all());
        $this->assertSame(1, $found->first()->blocked_by_count);
    }

    // --------------------------------------------------------------- files

    /**
     * ⚠️ A FILE HAS NO BOARD OF ITS OWN. It hangs off a task, and the task's
     * boards decide who may see it — so `Attachment::visibleTo()` is the
     * whole access check and this is the test that says so.
     */
    public function test_a_file_is_only_shown_to_somebody_who_may_read_its_task(): void
    {
        $task = $this->task('Has a file');

        DB::table('attachments')->insert([
            'task_id' => (int) $task->id,
            'filename' => 'stored.pdf',
            'original_name' => 'Contract.pdf',
            'mime_type' => 'application/pdf',
            'size_bytes' => 120,
            'storage_path' => 'tasks/stored.pdf',
            'uploaded_by' => (int) $this->owner->id,
            'created_at' => Carbon::now(),
        ]);

        $this->assertSame(
            ['Contract.pdf'],
            $this->digest->files((int) $this->owner->id)->pluck('original_name')->all()
        );
        $this->assertCount(0, $this->digest->files((int) $this->outsider->id));
    }

    // ------------------------------------------------ the whole backlog

    /**
     * ⚠️ UNCAPPED, unlike needsYouNow(), and that is the whole difference. The
     * card shows a handful and says how many more; the control that moves the
     * backlog has to see ALL of it, or it would quietly move six and leave the
     * rest — having said it moved everything.
     */
    public function test_the_backlog_is_every_overdue_task_not_a_page_of_them(): void
    {
        for ($i = 1; $i <= 9; $i++) {
            $this->task('Late ' . $i, ['due_date' => $this->days(-$i), 'assigned_to' => (int) $this->owner->id]);
        }

        $dates = $this->digest->overdueDates((int) $this->owner->id);

        $this->assertCount(9, $dates);
        $this->assertGreaterThan(count($this->digest->needsYouNow((int) $this->owner->id)), count($dates));
    }

    /**
     * ⚠️ STRICTLY BEFORE TODAY. needsYouNow() draws today's work alongside the
     * late work because both need this reader now; nothing due TODAY is late,
     * and sliding it forward would be inventing a debt.
     */
    public function test_what_is_due_today_is_not_in_the_backlog(): void
    {
        $this->task('Today', ['due_date' => $this->days(0), 'assigned_to' => (int) $this->owner->id]);
        $this->task('Yesterday', ['due_date' => $this->days(-1), 'assigned_to' => (int) $this->owner->id]);

        $this->assertSame(
            [$this->days(-1)],
            array_values($this->digest->overdueDates((int) $this->owner->id))
        );
    }

    /**
     * ⚠️ AND THE BLOCKED ONES ARE IN. `unblocked()` is right for a card of
     * things to act on — a blocked row looks actionable and is not — but it is
     * wrong here: a task waiting on somebody else is exactly the kind that
     * slips, and leaving it in the past while everything around it moves is how
     * a backlog quietly keeps one.
     */
    public function test_a_blocked_task_is_still_part_of_the_backlog(): void
    {
        $blocker = $this->task('Blocks it', ['assigned_to' => (int) $this->owner->id]);
        $blocked = $this->task('Waits, and is late', [
            'due_date' => $this->days(-3),
            'assigned_to' => (int) $this->owner->id,
        ]);

        DB::table('dependencies')->insert([
            'blocked_task_id' => (int) $blocked->id,
            'blocker_task_id' => (int) $blocker->id,
            'created_at' => Carbon::now(),
        ]);

        $this->assertArrayHasKey(
            (int) $blocked->id,
            $this->digest->overdueDates((int) $this->owner->id)
        );
        // And it is NOT on the card, which is the difference being pinned.
        $this->assertCount(0, $this->digest->needsYouNow((int) $this->owner->id));
    }

    public function test_somebody_elses_overdue_work_is_not_in_it(): void
    {
        $this->task('Theirs', ['due_date' => $this->days(-3), 'assigned_to' => (int) $this->mate->id]);

        $this->assertSame([], $this->digest->overdueDates((int) $this->owner->id));
    }

    // --------------------------------------------------------------- notes

    /**
     * ⚠️ WHAT MOVED, NOT WHAT WAS WRITTEN. Every other card of things that
     * happened orders by `created_at`; a note is rewritten far more often than
     * it is written, so a page corrected this morning is the news even when it
     * was first typed a year ago.
     */
    public function test_the_notes_card_reads_what_was_edited_last(): void
    {
        $this->note('Written today, untouched', '2026-08-20 09:00:00', '2026-08-20 09:00:00');
        $this->note('Written in March, fixed today', '2026-03-01 09:00:00', '2026-08-24 09:00:00');

        $this->assertSame(
            ['Written in March, fixed today', 'Written today, untouched'],
            $this->digest->notes((int) $this->owner->id)->pluck('title')->all()
        );
    }

    /**
     * ⚠️ READABLE EXACTLY WHEN ITS BOARD IS. A note belongs to one board and
     * carries no access rule of its own — `Note::visibleTo()` resolves
     * through `Space::visibleTo()`, and this is the test that says so.
     */
    public function test_a_note_is_only_shown_to_somebody_on_its_board(): void
    {
        $this->note('Door codes', '2026-08-20 09:00:00', '2026-08-20 09:00:00');

        $this->assertSame(
            ['Door codes'],
            $this->digest->notes((int) $this->owner->id)->pluck('title')->all()
        );
        $this->assertCount(0, $this->digest->notes((int) $this->outsider->id));
    }

    /**
     * ⚠️ A DELETED NOTE IS GONE FROM HERE TOO. `task_notes` is soft-deleted, and
     * a front page is the one screen where a row nobody can open any more reads
     * as the product being broken rather than as history.
     */
    public function test_a_deleted_note_is_not_recent(): void
    {
        $id = $this->note('Thrown away', '2026-08-20 09:00:00', '2026-08-24 09:00:00');
        DB::table('notes')->where('id', $id)->update(['deleted_at' => '2026-08-24 10:00:00']);

        $this->assertCount(0, $this->digest->notes((int) $this->owner->id));
    }

    /**
     * ⚠️ NOT PINNED-FIRST, unlike the board's own notes tab. Pinning is that
     * board's ordering for its own list; here the question is what MOVED, and a
     * pin from March would hold the top of this card forever.
     */
    public function test_a_pin_does_not_hold_the_top_of_this_card(): void
    {
        $pinned = $this->note('Pinned in March', '2026-03-01 09:00:00', '2026-03-01 09:00:00');
        DB::table('notes')->where('id', $pinned)->update(['pinned_at' => '2026-03-01 09:00:00']);
        $this->note('Edited today', '2026-08-20 09:00:00', '2026-08-24 09:00:00');

        $this->assertSame(
            ['Edited today', 'Pinned in March'],
            $this->digest->notes((int) $this->owner->id)->pluck('title')->all()
        );
    }

    /**
     * ⚠️ CAPPED LIKE EVERY OTHER CARD HERE. A front page that lists every note
     * on every board is the Notes tab, drawn worse and without its search.
     */
    public function test_the_notes_card_stops_at_its_cap(): void
    {
        for ($i = 1; $i <= OverviewDigest::EVENTS + 2; $i++) {
            $this->note('Note ' . $i, '2026-08-01 09:00:00', '2026-08-' . str_pad((string) $i, 2, '0', STR_PAD_LEFT) . ' 09:00:00');
        }

        $this->assertCount(OverviewDigest::EVENTS, $this->digest->notes((int) $this->owner->id));
    }

    // -------------------------------------------------------------- events

    /**
     * ⚠️ ONE ROW PER TASK, NEWEST WINS. Reassigning a task writes a second
     * `assigned` row, so the raw rows draw the same title twice under one
     * heading — which reads as a bug rather than as history.
     */
    public function test_the_same_task_is_only_reported_once(): void
    {
        $task = $this->task('Reassigned twice');

        foreach (['2026-08-01 09:00:00', '2026-08-02 09:00:00'] as $when) {
            DB::table('alerts')->insert([
                'task_id' => (int) $task->id,
                'space_id' => $this->spaceId,
                'user_id' => (int) $this->owner->id,
                'event' => 'assigned',
                'created_at' => $when,
            ]);
        }

        $found = $this->digest->assignedRecently((int) $this->owner->id);

        $this->assertCount(1, $found);
        // ⚠️ THE INSTANT, NOT THE STRING. `created_at` is `timestamptz`, so
        // Postgres hands back `2026-08-02 09:00:00+00` and a string compare
        // fails on the offset the column exists to carry.
        $this->assertTrue(
            Carbon::parse('2026-08-02 09:00:00')->equalTo(Carbon::parse((string) $found[0]['created_at'])),
            'the newest of the two rows is not the one reported'
        );
    }

    /**
     * ⚠️ THE JOIN IS THE ACCESS CHECK. A notification survives the task moving
     * out of the reader's reach — measured on the dev replica, one does — and
     * a card built off the notification alone would surface a title from a
     * board they were removed from.
     */
    public function test_an_event_about_a_task_they_can_no_longer_see_is_dropped(): void
    {
        $task = $this->task('Secret');

        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->outsider->id,
            'event' => 'mentioned',
            'created_at' => Carbon::now(),
        ]);

        $this->assertCount(0, $this->digest->mentions((int) $this->outsider->id));
    }

    /**
     * ⚠️ ORDERED BY THE PIN, NOT BY THE EDIT. A pinned note nobody has touched
     * in a month is still the one somebody pinned most recently; ordering these
     * by `updated_at` would put the whole point of the filter — the deliberate
     * choice — behind whichever note happened to be typed in last.
     */
    public function test_pinned_notes_are_ordered_by_the_pin(): void
    {
        $old = $this->pinnedNote('Pinned first', '2026-08-01 09:00:00', '2026-08-27 09:00:00');
        $new = $this->pinnedNote('Pinned second', '2026-08-20 09:00:00', '2026-08-02 09:00:00');

        $found = $this->digest->pinnedNotes((int) $this->owner->id);

        $this->assertSame(
            [(int) $new->id, (int) $old->id],
            $found->pluck('id')->map(fn ($id): int => (int) $id)->all()
        );
    }

    /**
     * A note nobody pinned is not in the second list, however recent it is.
     */
    public function test_an_unpinned_note_is_not_in_the_pinned_list(): void
    {
        DB::table('notes')->insert([
            'space_id' => $this->spaceId,
            'title' => 'Just written',
            'body' => 'Body',
            'created_by' => (int) $this->owner->id,
            'created_at' => Carbon::now(),
            'updated_at' => Carbon::now(),
        ]);

        $this->assertCount(0, $this->digest->pinnedNotes((int) $this->owner->id));
    }

    /**
     * ⚠️ THE SAME SCOPE AS EVERY OTHER READ HERE. A pin is not a share: a note
     * pinned on a board this reader cannot open must not surface on their front
     * page because somebody thought it important.
     */
    public function test_a_pinned_note_on_a_board_they_cannot_see_stays_hidden(): void
    {
        $this->pinnedNote('Secret runbook');

        $this->assertCount(0, $this->digest->pinnedNotes((int) $this->outsider->id));
    }

    /**
     * @param string $title
     * @param string|null $pinnedAt
     * @param string|null $updatedAt
     * @return \App\Models\Note
     */
    private function pinnedNote(string $title, ?string $pinnedAt = null, ?string $updatedAt = null)
    {
        $id = DB::table('notes')->insertGetId([
            'space_id' => $this->spaceId,
            'title' => $title,
            'body' => 'Body',
            'created_by' => (int) $this->owner->id,
            'pinned_at' => $pinnedAt ?? Carbon::now()->toDateTimeString(),
            'created_at' => Carbon::now(),
            'updated_at' => $updatedAt ?? Carbon::now()->toDateTimeString(),
        ]);

        return \App\Models\Note::findOrFail($id);
    }

    /**
     * ⚠️ THREE FACTS FOR THE ROW'S MENU, and every one is read off the TASK
     * rather than off the notification: a notification says something
     * happened, and the menu acts on what the task IS NOW.
     *
     * `space_id` is what lets the controller ask who may edit it — the card
     * spans boards the reader holds different roles on. `type` is the fork
     * `itemsFor()` makes between "Approve" and "Mark complete". `priority` is
     * what the flyout ticks, because nothing on an event row says the rank out
     * loud for the menu to read back.
     */
    public function test_an_event_row_carries_what_the_menu_is_drawn_from(): void
    {
        $task = $this->task('Sign the lease');

        DB::table('tasks')->where('id', (int) $task->id)->update([
            'type' => 'approval',
            'priority' => 'urgent',
        ]);

        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->owner->id,
            'event' => 'assigned',
            'created_at' => Carbon::now(),
        ]);

        $row = $this->digest->assignedRecently((int) $this->owner->id)[0];

        $this->assertSame($this->spaceId, $row['space_id']);
        $this->assertSame('approval', $row['type']);
        $this->assertSame('urgent', $row['priority']);
    }

    /**
     * ⚠️ NORMALISED THE WAY Task::kind() DOES, because these rows never become
     * models. A `type` this product does not know — an older row, a hand-edited
     * one — is a task, which is the answer the model gives and the one the
     * menu is safe to draw. Anything else reaches `itemsFor()` as a kind it
     * has no branch for.
     */
    public function test_a_kind_the_module_does_not_know_reads_as_a_task(): void
    {
        $task = $this->task('Odd one');

        DB::table('tasks')->where('id', (int) $task->id)->update(['type' => 'epic']);

        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->owner->id,
            'event' => 'assigned',
            'created_at' => Carbon::now(),
        ]);

        $this->assertSame('task', $this->digest->assignedRecently((int) $this->owner->id)[0]['type']);
    }

    /**
     * The notification says a mention happened and where; the words come from
     * the newest comment on that task naming this reader, so the card does not
     * make them open every row to find out whether it was about them.
     */
    public function test_a_mention_carries_the_sentence_it_was_written_in(): void
    {
        $task = $this->task('Venue');
        $tag = '<@' . (int) $this->owner->id . '>';

        DB::table('comments')->insert([
            'task_id' => (int) $task->id,
            'user_id' => (int) $this->mate->id,
            'body' => "Older one, {$tag}",
            'created_at' => '2026-08-01 09:00:00',
        ]);
        DB::table('comments')->insert([
            'task_id' => (int) $task->id,
            'user_id' => (int) $this->mate->id,
            'body' => "{$tag} can you confirm the room?",
            'created_at' => '2026-08-02 09:00:00',
        ]);
        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->owner->id,
            'event' => 'mentioned',
            'created_at' => '2026-08-02 09:00:01',
        ]);

        $found = $this->digest->mentions((int) $this->owner->id);

        $this->assertCount(1, $found);
        $this->assertSame("{$tag} can you confirm the room?", $found[0]['snippet']);
    }

    /**
     * ⚠️ A LONGER ID IS NOT A MENTION OF A SHORTER ONE. Unlike a handle,
     * `<@18>` has no ambiguous prefix — the closing `>` pins the boundary — but
     * this still pins that the LIKE prefilter over-matching a run of digits
     * that merely CONTAINS this reader's id is taken back out by
     * {@see TaskMentions::ids()}, exactly as it was for a handle.
     */
    public function test_a_longer_id_is_not_a_mention_of_a_shorter_one(): void
    {
        $task = $this->task('Rota');
        $longer = (int) ($this->owner->id . '9');

        DB::table('comments')->insert([
            'task_id' => (int) $task->id,
            'user_id' => (int) $this->mate->id,
            'body' => "ownership of this is unclear, ask <@{$longer}>",
            'created_at' => '2026-08-02 09:00:00',
        ]);
        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->owner->id,
            'event' => 'mentioned',
            'created_at' => '2026-08-02 09:00:01',
        ]);

        $found = $this->digest->mentions((int) $this->owner->id);

        $this->assertCount(1, $found, 'the notification is still reported');
        $this->assertSame('', $found[0]['snippet'], 'but not with somebody else\'s sentence');
    }

    /**
     * ⚠️ TWO MENTIONS IN ONE COMMENT, AND EACH READER GETS THEIR OWN SNIPPET.
     * The LIKE prefilter narrows by this reader's own id, so the row a search
     * for one admin's mention returns is not simply "the newest comment
     * naming anybody".
     */
    public function test_a_comment_naming_two_people_gives_each_their_own_snippet(): void
    {
        $named = $this->admin('maria_r', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            \App\Models\Space::find($this->spaceId),
            (int) $named->id,
            \App\Models\SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $task = $this->task('Venue');

        DB::table('comments')->insert([
            'task_id' => (int) $task->id,
            'user_id' => (int) $this->owner->id,
            'body' => "<@{$named->id}> can you confirm, cc <@{$this->mate->id}>?",
            'created_at' => '2026-08-02 09:00:00',
        ]);
        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $named->id,
            'event' => 'mentioned',
            'created_at' => '2026-08-02 09:00:01',
        ]);
        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->mate->id,
            'event' => 'mentioned',
            'created_at' => '2026-08-02 09:00:01',
        ]);

        $sentence = "<@{$named->id}> can you confirm, cc <@{$this->mate->id}>?";

        $foundForNamed = $this->digest->mentions((int) $named->id);
        $this->assertCount(1, $foundForNamed);
        $this->assertSame($sentence, $foundForNamed[0]['snippet']);

        $foundForMate = $this->digest->mentions((int) $this->mate->id);
        $this->assertCount(1, $foundForMate);
        $this->assertSame($sentence, $foundForMate[0]['snippet']);
    }

    /**
     * ⚠️ A MENTION WITH NO SENTENCE IS STILL A MENTION. The comment may have
     * been deleted since, or the id rewritten — the card says where it
     * happened either way rather than vanishing.
     */
    public function test_a_mention_without_a_findable_comment_still_reports(): void
    {
        $task = $this->task('Quiet');

        DB::table('alerts')->insert([
            'task_id' => (int) $task->id,
            'space_id' => $this->spaceId,
            'user_id' => (int) $this->owner->id,
            'event' => 'mentioned',
            'created_at' => Carbon::now(),
        ]);

        $found = $this->digest->mentions((int) $this->owner->id);

        $this->assertCount(1, $found);
        $this->assertSame('', $found[0]['snippet']);
        $this->assertSame('Quiet', $found[0]['title']);
    }

    // -------------------------------------------------------- what they added

    /**
     * ⚠️ WHAT THIS READER TYPED IN, WHICH NOTHING ON THE PAGE SAID. Every other
     * event card is a notification, and nobody is notified that they added
     * something — so a quick-add box could file four tasks and leave the front
     * page looking exactly as it did.
     */
    public function test_what_this_reader_added_is_reported_newest_first(): void
    {
        $first = $this->task('Filed on Monday');
        $second = $this->task('Filed on Tuesday');

        DB::table('tasks')->where('id', (int) $first->id)
            ->update(['created_at' => '2026-08-01 09:00:00']);
        DB::table('tasks')->where('id', (int) $second->id)
            ->update(['created_at' => '2026-08-02 09:00:00']);

        $found = $this->digest->createdRecently((int) $this->owner->id);

        $this->assertSame(
            ['Filed on Tuesday', 'Filed on Monday'],
            array_column($found, 'title')
        );
        $this->assertSame([(int) $second->id, (int) $first->id], array_column($found, 'task_id'));
        $this->assertSame(['created', 'created'], array_column($found, 'event'));
    }

    /**
     * ⚠️ WHO ADDED IT, NOT WHO IT IS FOR. The card beside this one already
     * answers "assigned to me"; a list that quietly agreed with it would be the
     * same rows behind a second chip.
     */
    public function test_somebody_else_s_task_is_not_in_the_list(): void
    {
        $this->tasks->create(
            $this->spaceId,
            ['title' => 'Theirs', 'assigned_to' => (int) $this->owner->id],
            (int) $this->mate->id
        );

        $this->assertSame([], $this->digest->createdRecently((int) $this->owner->id));
    }

    /**
     * ⚠️ CREATING A TASK IS NOT A LASTING CLAIM ON IT. `created_by` outlives
     * the membership that made it readable, so somebody moved off the board
     * they filed it on would otherwise keep reading its title on their front
     * page. `Task::visibleTo()` is the check, exactly as it is for every other
     * card here.
     */
    public function test_a_task_they_added_on_a_board_they_cannot_see_is_dropped(): void
    {
        $task = $this->task('Filed and then locked out');

        DB::table('tasks')->where('id', (int) $task->id)
            ->update(['created_by' => (int) $this->outsider->id]);

        $this->assertSame([], $this->digest->createdRecently((int) $this->outsider->id));
    }

    /**
     * The cap is the cap: a card that grows without bound stops being a summary.
     */
    public function test_the_list_of_what_they_added_is_capped(): void
    {
        for ($i = 0; $i < OverviewDigest::EVENTS + 3; $i++) {
            $this->task('Filed ' . $i);
        }

        $this->assertCount(
            OverviewDigest::EVENTS,
            $this->digest->createdRecently((int) $this->owner->id)
        );
    }

    /**
     * ⚠️ THE SHAPE IS {@see OverviewDigest::events()}'s, TO THE KEY, because
     * one partial draws both — and a row missing `priority` is a right-click
     * menu that ticks nothing.
     */
    public function test_the_row_carries_what_the_menu_is_drawn_from(): void
    {
        $task = $this->task('Sign the lease');

        DB::table('tasks')->where('id', (int) $task->id)->update([
            'type' => 'approval',
            'priority' => 'urgent',
        ]);

        $row = $this->digest->createdRecently((int) $this->owner->id)[0];

        $this->assertSame($this->spaceId, $row['space_id']);
        $this->assertSame('approval', $row['type']);
        $this->assertSame('urgent', $row['priority']);
        $this->assertSame('Gala', $row['space_name']);
        $this->assertFalse($row['done']);
    }

    /**
     * Normalised the way Task::kind() does, for the reason events() states: a
     * kind the product does not know reaches `itemsFor()` as a branch it has
     * none for.
     */
    public function test_a_kind_the_module_does_not_know_reads_as_a_task_when_added(): void
    {
        $task = $this->task('Odd one');

        DB::table('tasks')->where('id', (int) $task->id)->update(['type' => 'epic']);

        $this->assertSame('task', $this->digest->createdRecently((int) $this->owner->id)[0]['type']);
    }

    /**
     * ⚠️ NULL SORTS FIRST DESCENDING IN POSTGRES, so a date-less task would
     * hold the top of a five-row card for ever — and the view draws it with an
     * empty date rather than anything that looks wrong. `tasks.created_at` is
     * nullable, and imports and hand-written inserts leave it so.
     */
    public function test_a_task_with_no_created_at_does_not_lead_the_list(): void
    {
        $dateless = $this->task('Imported, undated');
        $typed = $this->task('Typed this morning');

        DB::table('tasks')->where('id', (int) $dateless->id)->update(['created_at' => null]);
        DB::table('tasks')->where('id', (int) $typed->id)
            ->update(['created_at' => '2026-08-02 09:00:00']);

        $found = $this->digest->createdRecently((int) $this->owner->id);

        $this->assertSame(
            ['Typed this morning', 'Imported, undated'],
            array_column($found, 'title'),
            'a task with no created_at took the top of the card'
        );
    }

    /**
     * ⚠️ THE SPAWNER WRITES THE RULE'S OWNER AS THE AUTHOR, so a daily series
     * would file a fresh row here every morning and own the whole card.
     * `recurrences.task_id` is repointed onto each occurrence as it is made,
     * which is exactly the one that would lead this list.
     */
    public function test_the_live_occurrence_of_a_series_is_not_reported_as_added(): void
    {
        $repeating = $this->task('Stand-up');
        $typed = $this->task('Typed by hand');

        DB::table('recurrences')->insert([
            'task_id' => (int) $repeating->id,
            'frequency' => 'daily',
            'interval' => 1,
            'created_by' => (int) $this->owner->id,
            'created_at' => Carbon::now(),
            'updated_at' => Carbon::now(),
        ]);

        $this->assertSame(
            ['Typed by hand'],
            array_column($this->digest->createdRecently((int) $this->owner->id), 'title')
        );

        // And the card beside it is untouched: a series is still work, and
        // being handed one is still news.
        $this->assertSame($this->spaceId, (int) $repeating->space_id);
    }

    /**
     * ⚠️ THE DEMO BOARD IS WRITTEN AS THE READER, so a brand-new reader's very
     * first Home would open on examples they have never seen, under a heading
     * saying they added them. `spaces.demo_user_id` is the mark.
     */
    public function test_the_demo_board_is_not_reported_as_added(): void
    {
        $example = $this->task('An example task');

        DB::table('spaces')->where('id', $this->spaceId)
            ->update(['demo_user_id' => (int) $this->owner->id]);

        $this->assertSame([], $this->digest->createdRecently((int) $this->owner->id));

        DB::table('spaces')->where('id', $this->spaceId)->update(['demo_user_id' => null]);

        $this->assertSame(
            ['An example task'],
            array_column($this->digest->createdRecently((int) $this->owner->id), 'title')
        );
    }

    /**
     * A task somebody added and has since finished still reports, marked.
     */
    public function test_a_finished_task_they_added_still_reports_as_done(): void
    {
        $task = $this->task('Filed and finished');

        DB::table('tasks')->where('id', (int) $task->id)
            ->update(['completed_at' => Carbon::now()]);

        $row = $this->digest->createdRecently((int) $this->owner->id)[0];

        $this->assertTrue($row['done']);
    }

    /**
     * ⚠️ THE HOME BOARD MAY BE ONE THE READER IS NOT ON. `visibleTo()` is
     * `space_id IN (…) OR EXISTS(space_links …)`, so a task filed on a private
     * board and linked onto a shared one is readable while its home board is
     * not — and naming it would disclose a board they have no access to.
     */
    public function test_a_board_the_reader_is_not_on_is_not_named(): void
    {
        $task = $this->task('Filed elsewhere, linked here');

        // Move the task's HOME board to one the reader cannot see, leaving the
        // membership row that makes it readable where it is.
        $elsewhere = (int) $this->spaces->create(['name' => 'Somewhere private'], (int) $this->mate->id)->id;
        $this->access->flush();

        DB::table('tasks')->where('id', (int) $task->id)->update(['space_id' => $elsewhere]);

        $rows = $this->digest->createdRecently((int) $this->owner->id);

        $this->assertCount(1, $rows, 'the task is still readable through the board it is linked onto');
        $this->assertSame('', $rows[0]['space_name'], 'a board the reader is not on was named');
    }

    /**
     * ⚠️ `alert_id`, NOT `id`. One key meaning a notification on one card and a
     * task on the other is a collision waiting for the first caller that pools
     * these rows.
     */
    public function test_a_typed_task_carries_no_notification_id(): void
    {
        $this->task('Typed');

        $this->assertNull($this->digest->createdRecently((int) $this->owner->id)[0]['alert_id']);
    }

    // ----------------------------------------------------------------- done

    public function test_what_they_closed_this_week_is_counted(): void
    {
        $recent = $this->task('Closed today', ['assigned_to' => (int) $this->owner->id]);
        DB::table('tasks')->where('id', $recent->id)->update(['completed_at' => Carbon::now()]);

        $old = $this->task('Closed a fortnight ago', ['assigned_to' => (int) $this->owner->id]);
        DB::table('tasks')->where('id', $old->id)
            ->update(['completed_at' => Carbon::now()->subDays(14)]);

        $theirs = $this->task('Somebody else closed it', ['assigned_to' => (int) $this->mate->id]);
        DB::table('tasks')->where('id', $theirs->id)->update(['completed_at' => Carbon::now()]);

        $this->assertSame(1, $this->digest->doneThisWeek((int) $this->owner->id));
    }

    // ------------------------------------------------ nothing takes it down

    /**
     * ⚠️ AN EMPTY CARD IS THE FAILURE MODE, never a 500. `task_notifications`,
     * `task_dependencies` and `task_notes` are all younger than this product,
     * and an instance between a deploy and its migrate has none of them —
     * losing the product's front page over one card would lose every other
     * answer on it too.
     */
    public function test_a_missing_table_costs_one_card_and_not_the_page(): void
    {

        $this->assertSame([], $this->digest->mentions((int) $this->owner->id));
        $this->assertSame([], $this->digest->assignedRecently((int) $this->owner->id));
        $this->assertCount(0, $this->digest->blocked((int) $this->owner->id));
        $this->assertCount(0, $this->digest->notes((int) $this->owner->id));

        // And the cards that do not need those tables still answer.
        $this->task('Still here', ['due_date' => $this->days(-1), 'assigned_to' => (int) $this->owner->id]);
        $this->assertCount(1, $this->digest->needsYouNow((int) $this->owner->id));
    }

    // --------------------------------------------------------------- helpers

    /**
     * @param string $title
     * @param array<string, mixed> $attributes
     * @return Task
     */
    private function task(string $title, array $attributes = []): Task
    {
        return $this->tasks->create(
            $this->spaceId,
            ['title' => $title] + $attributes,
            (int) $this->owner->id
        );
    }

    /**
     * One note on the shared board, written and last edited when told.
     *
     * ⚠️ WRITTEN WITH `DB::table()` RATHER THAN THROUGH TaskNoteService, which
     * would stamp `updated_at` itself and refuse to be told otherwise — and the
     * whole of what these tests pin is the ORDER those two columns produce.
     *
     * @param string $title
     * @param string $created
     * @param string $updated
     * @return int
     */
    private function note(string $title, string $created, string $updated): int
    {
        return (int) DB::table('notes')->insertGetId([
            'space_id' => $this->spaceId,
            'title' => $title,
            'body' => '',
            'created_by' => (int) $this->owner->id,
            'updated_by' => (int) $this->owner->id,
            'created_at' => $created,
            'updated_at' => $updated,
        ]);
    }

    /**
     * A date this many days from today, as the column stores it.
     *
     * @param int $offset
     * @return string
     */
    private function days(int $offset): string
    {
        return Carbon::now()->startOfDay()->addDays($offset)->format('Y-m-d');
    }

    /**
     * One board's card, as the front page asks for it.
     *
     * ⚠️ THROUGH THE SCOPED, BATCHED ENTRY POINT. spaceOverviews() takes the
     * reader's id and runs the ids through Space::visibleTo(), so a test
     * that reached past it would be pinning a contract the page does not use.
     *
     * @param int $spaceId
     * @param int $members
     * @param int|null $adminId Defaults to the owner.
     * @return array<string, mixed>|null
     */
    private function spaceCard(int $spaceId, int $members = 4, ?int $adminId = null): ?array
    {
        $cards = $this->digest->spaceOverviews(
            $adminId ?? (int) $this->owner->id,
            [$spaceId],
            $members
        );

        return $cards[$spaceId] ?? null;
    }

    /**
     * Pin one board to the owner's rail, at a position of our choosing.
     *
     * ⚠️ WRITTEN STRAIGHT TO THE TABLE, not through TaskSpacePins::pin(). The
     * order is the thing under test, and the service assigns the position
     * itself — so going through it would let the test only ever see the order
     * the service happened to pick.
     *
     * @param int $spaceId
     * @param int $position
     * @param int|null $adminId Defaults to the owner.
     * @return void
     */
    private function pin(int $spaceId, int $position, ?int $adminId = null): void
    {
        DB::table('space_pins')->insert([
            'user_id' => $adminId ?? (int) $this->owner->id,
            'space_id' => $spaceId,
            // ⚠️ A RANK, WHICH IS A STRING COMPARED WITH strcmp — see
            // App\Services\Ordering\RankOrder. Zero-padded so the fixture's
            // own indexes keep sorting like indexes.
            'rank' => sprintf('%04d', $position),
            'created_at' => Carbon::now(),
        ]);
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
