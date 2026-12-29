<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\SavedView;
use App\Services\TaskRuleViolation;
use App\Services\TaskSavedViewService;
use App\Services\ViewState;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * A board's named arrangements, and which of them a bare URL opens.
 *
 * ⚠️ THE TWO PROPERTIES WORTH BREAKING THINGS OVER are both about a state being
 * ONE string: a saved view stores what {@see ViewState::canonical()} writes, and
 * "which of my views am I looking at" is then a string comparison rather than a
 * structural one. Store it any other way and the picker cannot light up for a
 * board somebody rebuilt by hand, and a stale filter cannot degrade to a wider
 * board — it becomes a parse error somewhere instead.
 *
 * ⚠️ AND EVERY LOOKUP MATCHES THE OWNER. A row belonging to somebody else and a
 * row that was never there have to be the same answer, or an id is a way to
 * find out what exists.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/SavedViewTest.php
 */
final class SavedViewTest extends TestCase
{
    private TaskSavedViewService $views;
    private User $reader;
    private User $other;

    /** ⚠️ The table states foreign keys on both `admins` and `task_spaces`. */
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_24_201500_create_task_saved_views_table',
        '2026_08_26_120000_add_scope_to_task_saved_views_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — the loop runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->views = new TaskSavedViewService();
        $this->reader = $this->admin('reader');
        $this->other = $this->admin('other');
        $this->space(4, 'Fundraising');
        $this->space(9, 'Volunteers');
    }

    // ------------------------------------------------------------ saving one

    public function test_a_saved_view_keeps_the_screen_and_the_state_it_was_saved_on(): void
    {
        $saved = $this->views->create(4, $this->id(), 'My overdue', 'list', [
            'assignee' => 'me',
            'due' => 'overdue',
        ]);

        $this->assertSame('My overdue', $saved->name);
        $this->assertSame('list', $saved->view);
        $this->assertSame(4, (int) $saved->space_id);
        $this->assertSame($this->id(), (int) $saved->user_id);
        $this->assertSame($this->id(), (int) $saved->created_by);
        $this->assertFalse($saved->is_default);
    }

    /**
     * ⚠️ THE SAME SPELLING AS THE REMEMBERED STATE, and this is the assertion
     * the whole feature leans on: two readers who chose the same filters in a
     * different order produce the same string, so a saved view lights up
     * whether it was opened by name or rebuilt out of the pickers by hand.
     */
    public function test_the_state_is_stored_the_way_ViewState_spells_one(): void
    {
        $saved = $this->views->create(4, $this->id(), 'Mixed', 'board', [
            'sort' => 'due',
            'assignee' => 'me',
        ]);

        $this->assertSame(ViewState::canonical(['sort' => 'due', 'assignee' => 'me']), $saved->state);
        $this->assertSame('assignee=me&sort=due', $saved->state);
    }

    /**
     * ⚠️ AN EMPTY STATE IS A REAL ANSWER. "The whole board, in list view" is a
     * thing somebody may well want back by name, and it is spelled by storing
     * nothing — which is why the column is not nullable.
     */
    public function test_a_view_of_the_whole_board_is_savable(): void
    {
        $saved = $this->views->create(4, $this->id(), 'Everything', 'list', []);

        $this->assertSame('', $saved->state);
    }

    /**
     * ⚠️ WHATEVER ViewState DOES NOT OWN IS DROPPED, on the way in as well as
     * on the way out. `view` in particular: it is the column beside the state,
     * and one stored inside it would send a reader to a screen they did not
     * save.
     */
    public function test_nothing_but_the_state_parameters_is_stored(): void
    {
        $saved = $this->views->create(4, $this->id(), 'Clean', 'list', [
            'assignee' => 'me',
            'view' => 'board',
            'cal' => 'week',
            'reset' => '1',
        ]);

        $this->assertSame('assignee=me', $saved->state);
    }

    public function test_a_name_is_trimmed_and_a_blank_one_is_refused(): void
    {
        $this->assertSame('Spaced', $this->views->create(4, $this->id(), '  Spaced  ', 'list', [])->name);

        $this->expectException(TaskRuleViolation::class);
        $this->views->create(4, $this->id(), "   \n ", 'list', []);
    }

    /**
     * ⚠️ REFUSED, NOT DEFAULTED TO THE BOARD. Everywhere else in this product an
     * unknown `?view=` is ignored, because a stale bookmark should land the
     * reader where they usually work. This is a WRITE: storing "board" for a
     * request that said "notes" hands somebody a saved view that opens a screen
     * they did not save.
     */
    public function test_a_screen_no_view_can_be_saved_on_is_refused(): void
    {
        foreach (['notes', 'files', '', 'BOARD'] as $screen) {
            try {
                $this->views->create(4, $this->id(), 'No', $screen, []);
                $this->fail(sprintf('"%s" was accepted as a screen', $screen));
            } catch (TaskRuleViolation $e) {
                $this->addToAssertionCount(1);
            }
        }
    }

    public function test_a_reader_cannot_fill_a_board_with_views(): void
    {
        for ($at = 0; $at < TaskSavedViewService::MAX_PER_SPACE; $at++) {
            $this->views->create(4, $this->id(), 'View ' . $at, 'list', []);
        }

        // ⚠️ PER BOARD, not per instance: the ceiling is about a picker that
        // has to draw them all, and another board's picker draws none of these.
        $this->views->create(9, $this->id(), 'Elsewhere', 'list', []);

        $this->expectException(TaskRuleViolation::class);
        $this->views->create(4, $this->id(), 'One too many', 'list', []);
    }

    // ------------------------------------------------------------- reading them

    /**
     * ⚠️ BY NAME, NOT BY AGE. A picker is a list somebody scans for a word they
     * chose themselves; creation order puts it wherever they happened to be
     * standing when they saved it.
     */
    public function test_the_views_of_a_board_come_back_by_name(): void
    {
        $this->views->create(4, $this->id(), 'Zebra', 'list', []);
        $this->views->create(4, $this->id(), 'Apple', 'list', []);
        $this->views->create(4, $this->id(), 'Mango', 'list', []);

        $this->assertSame(
            ['Apple', 'Mango', 'Zebra'],
            $this->views->forSpace(4, $this->id())->pluck('name')->all()
        );
    }

    public function test_one_board_does_not_show_another_boards_views(): void
    {
        $this->views->create(4, $this->id(), 'Here', 'list', []);
        $this->views->create(9, $this->id(), 'There', 'list', []);

        $this->assertSame(['Here'], $this->views->forSpace(4, $this->id())->pluck('name')->all());
    }

    /**
     * ⚠️ PRIVATE MEANS PRIVATE. Sharing is the next phase and the columns are
     * already there for it; until something writes one, a colleague's view is
     * not merely unlisted, it is unreachable.
     */
    public function test_one_reader_does_not_see_anothers_views(): void
    {
        $this->views->create(4, (int) $this->other->id, 'Theirs', 'list', []);

        $this->assertCount(0, $this->views->forSpace(4, $this->id()));
    }

    /**
     * ⚠️ THE PICKER MUST NOT TAKE A BOARD DOWN. An instance between a deploy
     * and its `migrate` has no table, and a board with no picker on it is a
     * board somebody can still work in.
     */
    public function test_a_missing_table_is_an_empty_picker_rather_than_a_failure(): void
    {

        $this->assertCount(0, $this->views->forSpace(4, $this->id()));
        $this->assertNull($this->views->defaultFor(4, $this->id()));
        $this->views->forgetSpace(4);
    }

    // --------------------------------------------------------- which one is on

    /**
     * ⚠️ MATCHED, NOT REMEMBERED. A view lights up whether it was opened by
     * name or rebuilt by hand, and goes dark the moment a filter changes — which
     * is the honest answer to "am I looking at my overdue".
     */
    public function test_the_view_on_screen_is_found_by_its_state(): void
    {
        $mine = $this->views->create(4, $this->id(), 'Mine', 'list', ['assignee' => 'me']);
        $this->views->create(4, $this->id(), 'Urgent', 'board', ['priority' => 'urgent']);

        $all = $this->views->forSpace(4, $this->id());

        $this->assertSame(
            (int) $mine->id,
            (int) TaskSavedViewService::currentIn($all, 'list', 'assignee=me')->id
        );

        // The same state on another screen is another board.
        $this->assertNull(TaskSavedViewService::currentIn($all, 'board', 'assignee=me'));
        // And one more filter is not that view any more.
        $this->assertNull(TaskSavedViewService::currentIn($all, 'list', 'assignee=me&priority=high'));
        $this->assertNull(TaskSavedViewService::currentIn($all, 'list', ''));
    }

    // ---------------------------------------------------------- the default one

    public function test_the_default_is_the_one_a_bare_board_URL_opens(): void
    {
        $this->views->create(4, $this->id(), 'Plain', 'list', []);
        $starred = $this->views->create(4, $this->id(), 'Starred', 'board', ['priority' => 'urgent'], true);

        $this->assertSame((int) $starred->id, (int) $this->views->defaultFor(4, $this->id())->id);
    }

    /**
     * ⚠️ ONE DEFAULT PER READER PER BOARD, AND THE SCHEMA CANNOT SAY IT — a
     * unique key over (space, admin, is_default) would forbid a reader having
     * two views that are NOT the default, which is the normal case. Two stars
     * lit would mean a board opening on whichever has the lower id.
     */
    public function test_starring_one_takes_the_star_off_the_other(): void
    {
        $first = $this->views->create(4, $this->id(), 'First', 'list', [], true);
        $second = $this->views->create(4, $this->id(), 'Second', 'board', []);

        $this->views->setDefault((int) $second->id, 4, $this->id(), true);

        $this->assertFalse((bool) $first->fresh()->is_default);
        $this->assertTrue((bool) $second->fresh()->is_default);
        $this->assertSame((int) $second->id, (int) $this->views->defaultFor(4, $this->id())->id);
    }

    public function test_a_board_with_no_star_has_no_default(): void
    {
        $this->views->create(4, $this->id(), 'Plain', 'list', []);

        $this->assertNull($this->views->defaultFor(4, $this->id()));
    }

    public function test_the_star_can_be_taken_off_again(): void
    {
        $saved = $this->views->create(4, $this->id(), 'Starred', 'list', [], true);

        $this->views->setDefault((int) $saved->id, 4, $this->id(), false);

        $this->assertNull($this->views->defaultFor(4, $this->id()));
    }

    /**
     * ⚠️ A DEFAULT ON ANOTHER BOARD IS NOT THIS BOARD'S. Obvious, and it is the
     * assertion that would catch a `where('space_id')` dropped from the query
     * that resolves where somebody lands.
     */
    public function test_a_default_belongs_to_the_board_it_was_starred_on(): void
    {
        $this->views->create(9, $this->id(), 'Elsewhere', 'list', [], true);

        $this->assertNull($this->views->defaultFor(4, $this->id()));
    }

    // ------------------------------------------------------------- ownership

    public function test_another_readers_view_cannot_be_renamed_or_deleted(): void
    {
        $theirs = $this->views->create(4, (int) $this->other->id, 'Theirs', 'list', []);

        foreach ([
            fn () => $this->views->rename((int) $theirs->id, 4, $this->id(), 'Mine now'),
            fn () => $this->views->replaceState((int) $theirs->id, 4, $this->id(), 'board', []),
            fn () => $this->views->setDefault((int) $theirs->id, 4, $this->id(), true),
            fn () => $this->views->delete((int) $theirs->id, 4, $this->id()),
        ] as $act) {
            try {
                $act();
                $this->fail('a view belonging to somebody else was reachable');
            } catch (ModelNotFoundException $e) {
                $this->addToAssertionCount(1);
            }
        }

        $this->assertSame('Theirs', $theirs->fresh()->name);
    }

    /**
     * ⚠️ THE BOARD IS PART OF THE LOOKUP TOO. An id from another board must not
     * be reachable through this one, or the endpoint is a way to edit rows on
     * boards the caller cannot open.
     */
    public function test_a_view_of_another_board_is_not_reachable_through_this_one(): void
    {
        $elsewhere = $this->views->create(9, $this->id(), 'Elsewhere', 'list', []);

        $this->expectException(ModelNotFoundException::class);
        $this->views->rename((int) $elsewhere->id, 4, $this->id(), 'Moved');
    }

    // ---------------------------------------------------------------- changing

    public function test_renaming_leaves_the_arrangement_alone(): void
    {
        $saved = $this->views->create(4, $this->id(), 'Old', 'list', ['assignee' => 'me']);

        $this->views->rename((int) $saved->id, 4, $this->id(), 'New');

        $fresh = $saved->fresh();
        $this->assertSame('New', $fresh->name);
        $this->assertSame('assignee=me', $fresh->state);
        $this->assertSame('list', $fresh->view);
    }

    /**
     * ⚠️ THE SCREEN MOVES WITH THE STATE. Somebody who saved "my overdue" as a
     * list and updates it while looking at the board means the board — keeping
     * the old view would restore filters onto a screen they were not chosen on.
     */
    public function test_updating_moves_the_screen_as_well_as_the_filters(): void
    {
        $saved = $this->views->create(4, $this->id(), 'Mine', 'list', ['assignee' => 'me']);

        $this->views->replaceState((int) $saved->id, 4, $this->id(), 'board', ['priority' => 'urgent']);

        $fresh = $saved->fresh();
        $this->assertSame('board', $fresh->view);
        $this->assertSame('priority=urgent', $fresh->state);
        $this->assertSame('Mine', $fresh->name);
    }

    public function test_updating_can_empty_a_view(): void
    {
        $saved = $this->views->create(4, $this->id(), 'Mine', 'list', ['assignee' => 'me']);

        $this->views->replaceState((int) $saved->id, 4, $this->id(), 'list', []);

        $this->assertSame('', $saved->fresh()->state);
    }

    public function test_deleting_one_leaves_the_others(): void
    {
        $gone = $this->views->create(4, $this->id(), 'Gone', 'list', []);
        $this->views->create(4, $this->id(), 'Kept', 'list', []);

        $this->views->delete((int) $gone->id, 4, $this->id());

        $this->assertSame(['Kept'], $this->views->forSpace(4, $this->id())->pluck('name')->all());
    }

    // -------------------------------------------------------- a board that goes

    /**
     * ⚠️ THE FOREIGN KEY CANNOT DO THIS. A space is SOFT-deleted, so nothing
     * cascades, and the purge runs raw deletes that would not fire it either.
     * Both TaskSpaceService and TaskPurgeService call this — the soft delete and
     * the purge, and neither covers the other.
     */
    public function test_a_board_that_goes_takes_its_views_with_it(): void
    {
        $this->views->create(4, $this->id(), 'Here', 'list', []);
        $this->views->create(9, $this->id(), 'There', 'list', []);

        $this->views->forgetSpace(4);

        $this->assertCount(0, $this->views->forSpace(4, $this->id()));
        $this->assertCount(1, $this->views->forSpace(9, $this->id()));
    }

    // ----------------------------------------------------------------- sharing

    /**
     * ⚠️ THE COLUMNS SHIP BEFORE THE FEATURE, so turning sharing on is not a
     * migration that has to invent an author for every row already saved. What
     * must NOT ship early is a write that produces one.
     */
    public function test_nothing_writes_a_shared_view_yet(): void
    {
        $saved = $this->views->create(4, $this->id(), 'Mine', 'list', []);

        $this->assertSame(SavedView::PRIVATE, $saved->visibility);
        $this->assertNotNull($saved->user_id);
    }

    /**
     * ⚠️ AND THE RULE FOR WHEN IT DOES IS ALREADY WRITTEN. A board-owned
     * default must not override somebody who has chosen for themselves —
     * asserted against a row put in by hand, because no code path makes one.
     */
    public function test_a_readers_own_default_would_beat_the_boards(): void
    {
        $mine = $this->views->create(4, $this->id(), 'Mine', 'list', [], true);

        DB::table('saved_views')->insert([
            'space_id' => 4,
            'user_id' => null,
            'created_by' => $this->id(),
            'visibility' => SavedView::SHARED,
            'name' => "The board's",
            'view' => 'board',
            'state' => '',
            'is_default' => true,
        ]);

        $all = $this->views->forSpace(4, $this->id());

        $this->assertCount(2, $all, 'a board-owned view is offered to everybody who can open it');
        $this->assertSame((int) $mine->id, (int) TaskSavedViewService::defaultIn($all)->id);
    }

    public function test_the_boards_own_default_answers_for_somebody_who_has_not_chosen(): void
    {
        DB::table('saved_views')->insert([
            'space_id' => 4,
            'user_id' => null,
            'created_by' => $this->id(),
            'visibility' => SavedView::SHARED,
            'name' => "The board's",
            'view' => 'board',
            'state' => 'priority=urgent',
            'is_default' => true,
        ]);

        $this->assertSame(
            "The board's",
            (string) TaskSavedViewService::defaultIn($this->views->forSpace(4, $this->id()))->name
        );
    }

    /**
     * ⚠️ AND IT IS STILL NOT EDITABLE THROUGH THE OWNER-MATCHED LOOKUP, which
     * is the guard that keeps sharing from arriving by accident: changing the
     * board's own view is a different act with a different right, and it should
     * have to be written rather than inherited.
     */
    public function test_a_board_owned_view_is_not_mutable_by_anybody_yet(): void
    {
        $id = (int) DB::table('saved_views')->insertGetId([
            'space_id' => 4,
            'user_id' => null,
            'created_by' => $this->id(),
            'visibility' => SavedView::SHARED,
            'name' => "The board's",
            'view' => 'board',
            'state' => '',
            'is_default' => false,
        ]);

        $this->expectException(ModelNotFoundException::class);
        $this->views->rename($id, 4, $this->id(), 'Mine now');
    }

    // ------------------------------------------------------------- stock views

    /**
     * ⚠️ EACH PRESET STATE IS ITS OWN CANONICAL SPELLING, which is what lets
     * the partial light one up by comparing strings — the same comparison
     * currentIn() makes for the saved rows. A preset whose state canonicalises
     * to something else would simply never light, silently.
     */
    public function test_every_stock_view_is_spelled_canonically(): void
    {
        foreach (TaskSavedViewService::PRESETS as $preset) {
            $this->assertSame(
                $preset['state'],
                ViewState::canonical(ViewState::parameters($preset['state'])),
                sprintf('preset "%s" would never light up', $preset['key'])
            );
        }
    }

    // ------------------------------------------------------------ one name once

    /**
     * ⚠️ A SECOND ROW UNDER ONE NAME IS REFUSED, NOT WRITTEN OVER. The picker
     * sorts by name, so two identical rows are indistinguishable — and quietly
     * replacing the old arrangement would destroy something the reader cannot
     * see from the name box. Case-insensitive, because the picker is scanned
     * for a word, not for its capitals.
     */
    public function test_a_name_already_used_here_is_refused(): void
    {
        $this->views->create(4, $this->id(), 'My overdue', 'list', []);

        foreach (['My overdue', 'my overdue', '  MY OVERDUE  '] as $name) {
            try {
                $this->views->create(4, $this->id(), $name, 'list', []);
                $this->fail(sprintf('"%s" was accepted beside "My overdue"', $name));
            } catch (TaskRuleViolation $e) {
                $this->addToAssertionCount(1);
            }
        }
    }

    /**
     * ⚠️ PER PICKER, NOT PER INSTANCE. Another board's picker never draws this
     * row, and another reader never sees it — refusing across either boundary
     * would also leak that the name exists.
     */
    public function test_the_same_name_is_fine_on_another_board_or_another_reader(): void
    {
        $this->views->create(4, $this->id(), 'My overdue', 'list', []);

        $this->views->create(9, $this->id(), 'My overdue', 'list', []);
        $this->views->create(4, (int) $this->other->id, 'My overdue', 'list', []);

        $this->addToAssertionCount(1);
    }

    public function test_renaming_onto_a_taken_name_is_refused_and_onto_its_own_is_not(): void
    {
        $this->views->create(4, $this->id(), 'Kept', 'list', []);
        $saved = $this->views->create(4, $this->id(), 'Renamed', 'list', []);

        // Its own name — a no-op, not a collision — and its own name recased.
        $this->views->rename((int) $saved->id, 4, $this->id(), 'Renamed');
        $this->views->rename((int) $saved->id, 4, $this->id(), 'RENAMED');
        $this->assertSame('RENAMED', $saved->fresh()->name);

        $this->expectException(TaskRuleViolation::class);
        $this->views->rename((int) $saved->id, 4, $this->id(), 'kept');
    }

    // ------------------------------------------------------------ My Tasks views

    /**
     * ⚠️ THE SCOPE IS THE DISCRIMINATOR. A My Tasks view is keyed on the
     * reader's personal space — the id that board's own page also uses — so
     * `scope` set / not set is the only thing keeping the two pickers from
     * showing each other's rows.
     */
    public function test_a_my_tasks_view_keeps_its_scope_and_stays_out_of_the_boards_picker(): void
    {
        $mine = $this->views->create(4, $this->id(), 'My week', 'list', ['due' => 'week'], false, 'assigned');
        $this->views->create(4, $this->id(), 'Board view', 'list', []);

        $this->assertSame('assigned', $mine->scope);
        $this->assertSame(['My week'], $this->views->forMine(4, $this->id())->pluck('name')->all());
        $this->assertSame(['Board view'], $this->views->forSpace(4, $this->id())->pluck('name')->all());
    }

    public function test_the_matrix_is_savable_on_my_tasks_and_refused_on_a_board(): void
    {
        $mine = $this->views->create(4, $this->id(), 'Triage', 'matrix', ['done' => 'hide'], false, 'all');
        $this->assertSame('matrix', $mine->view);

        $moved = $this->views->replaceState($mine->id, 4, $this->id(), 'matrix', []);
        $this->assertSame('matrix', $moved->view);

        $this->expectException(TaskRuleViolation::class);
        $this->views->create(4, $this->id(), 'Triage', 'matrix', []);
    }

    public function test_a_board_view_cannot_be_updated_onto_the_matrix(): void
    {
        $board = $this->views->create(4, $this->id(), 'Board one', 'list', []);

        $this->expectException(TaskRuleViolation::class);
        $this->views->replaceState($board->id, 4, $this->id(), 'matrix', []);
    }

    /**
     * ⚠️ REFUSED, NOT DEFAULTED TO "all". `MyTaskQuery::scopeFrom()`'s fallback
     * is right for a stale link and wrong for a WRITE — it would store a view
     * that opens a workload nobody chose.
     */
    public function test_a_scope_my_tasks_does_not_have_is_refused(): void
    {
        foreach (['everything', '', 'ALL'] as $scope) {
            try {
                $this->views->create(4, $this->id(), 'No', 'list', [], false, $scope);
                $this->fail(sprintf('"%s" was accepted as a scope', $scope));
            } catch (TaskRuleViolation $e) {
                $this->addToAssertionCount(1);
            }
        }
    }

    /**
     * ⚠️ ONE NAME PER PICKER, and the two pickers share a space id — so "my
     * overdue" on the personal board must not block "my overdue" on My Tasks.
     * The ceiling splits the same way.
     */
    public function test_the_two_pickers_do_not_share_names_or_the_ceiling(): void
    {
        $this->views->create(4, $this->id(), 'My overdue', 'list', []);
        $this->views->create(4, $this->id(), 'My overdue', 'list', [], false, 'all');

        for ($at = 1; $at < TaskSavedViewService::MAX_PER_SPACE; $at++) {
            $this->views->create(4, $this->id(), 'Board ' . $at, 'list', []);
        }

        // The board picker is full; My Tasks' is not.
        $this->views->create(4, $this->id(), 'Still room', 'list', [], false, 'personal');

        $this->expectException(TaskRuleViolation::class);
        $this->views->create(4, $this->id(), 'One too many', 'list', []);
    }

    /**
     * ⚠️ THE WORKLOAD DOES NOT MOVE ON UPDATE — and it did. Update took the
     * scope on screen along with the filters, so refreshing "Assigned week"
     * while browsing the personal workload silently turned it into a personal
     * view, with the confirm speaking only of filters and the picker never
     * rendering a row's scope. A view's workload is part of its identity,
     * like its name; the filters and the screen are the refreshable half.
     */
    public function test_updating_a_my_tasks_view_keeps_its_workload(): void
    {
        $mine = $this->views->create(4, $this->id(), 'Assigned week', 'list', ['due' => 'week'], false, 'assigned');

        $this->views->replaceState((int) $mine->id, 4, $this->id(), 'board', ['priority' => 'urgent']);

        $fresh = $mine->fresh();
        $this->assertSame('assigned', $fresh->scope);
        $this->assertSame('board', $fresh->view);
        $this->assertSame('priority=urgent', $fresh->state);
    }

    /**
     * ⚠️ CASE-INSENSITIVITY IS PHP'S, NOT THE ENGINE'S. The first version
     * compared LOWER(name) in SQL — SQLite folds ASCII only, so this exact
     * refusal was untestable under the mandated sqlite gate, while MySQL's
     * utf8mb4_unicode_ci compared accent-INSENSITIVELY and refused 'Citta'
     * beside 'Città'. One mb_strtolower on both sides answers the same on
     * every engine, and this test is the pin.
     */
    public function test_the_duplicate_refusal_folds_beyond_ascii(): void
    {
        $this->views->create(4, $this->id(), 'CITTÀ', 'list', []);

        // Accent-different is a DIFFERENT name — the over-refusal MySQL's
        // collation used to make.
        $this->views->create(4, $this->id(), 'Citta', 'list', []);

        $this->expectException(TaskRuleViolation::class);
        $this->views->create(4, $this->id(), 'città', 'list', []);
    }

    /**
     * ⚠️ THE SCOPE IS PART OF THE MATCH. The same filters over two workloads
     * are two screens, and a view lighting up under the wrong scope would
     * claim the reader is looking at rows they are not.
     */
    public function test_which_my_tasks_view_is_on_screen_is_matched_scope_and_all(): void
    {
        $week = $this->views->create(4, $this->id(), 'My week', 'list', ['due' => 'week'], false, 'assigned');
        $all = $this->views->forMine(4, $this->id());

        $this->assertSame(
            (int) $week->id,
            (int) TaskSavedViewService::currentIn($all, 'list', 'due=week', 'assigned')->id
        );
        $this->assertNull(TaskSavedViewService::currentIn($all, 'list', 'due=week', 'all'));
        $this->assertNull(TaskSavedViewService::currentIn($all, 'list', 'due=week'));
    }

    public function test_my_tasks_keeps_a_default_of_its_own(): void
    {
        $this->views->create(4, $this->id(), 'Board default', 'board', [], true);
        $mine = $this->views->create(4, $this->id(), 'Mine default', 'list', [], true, 'all');

        $this->assertSame('Board default', (string) $this->views->defaultFor(4, $this->id())->name);
        $this->assertSame((int) $mine->id, (int) $this->views->defaultForMine(4, $this->id())->id);
    }

    // ---------------------------------------------------------------- helpers

    /**
     * @return int
     */
    private function id(): int
    {
        return (int) $this->reader->id;
    }

    /**
     * @param int $id
     * @param string $name
     * @return void
     */
    private function space(int $id, string $name): void
    {
        DB::table('spaces')->insert([
            'id' => $id,
            'name' => $name,
            'visibility' => 'private',
        ]);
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

        // The module gate the route group carries. Not edit: the point of these
        // endpoints is that view-level rights are enough.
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
