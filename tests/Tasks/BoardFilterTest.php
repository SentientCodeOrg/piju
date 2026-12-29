<?php

namespace SentientOS\Tests\Tasks;

use App\Services\Ordering\RankOrder;
use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The filter bar, applied to a real board.
 *
 * {@see \Tests\Unit\Tasks\SpaceFiltersTest} covers reading the query string.
 * This covers the two things only a rendered page can show:
 *
 *  - the filter narrows what the board draws, and
 *  - it narrows what the board COUNTS, because the counts are built from the
 *    same collection. A filter applied in the view instead would leave every
 *    column stating a number the reader cannot see.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/BoardFilterTest.php
 */
final class BoardFilterTest extends TestCase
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
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        // Every create goes through TaskService::insert(), which writes the
        // task's kind — so this is needed wherever `tasks` is.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // The drawer payload asks a board for its own fields on every open,
        // so the tables have to exist wherever a task is read.
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;

    private User $owner;
    private User $mate;
    private int $spaceId = 0;

    /** setUp()'s own four fixture rows, by id — every converted test narrows to these instead of a title. */
    private int $mineAndUrgent = 0;

    private int $theirsAndLow = 0;

    private int $nobodys = 0;

    private int $alreadyFinished = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->mate = $this->admin('mate', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->mate->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->mineAndUrgent = (int) $this->tasks->create($this->spaceId, [
            'title' => 'Mine and urgent',
            'assigned_to' => (int) $this->owner->id,
            'priority' => 'urgent',
        ], (int) $this->owner->id)->id;

        $this->theirsAndLow = (int) $this->tasks->create($this->spaceId, [
            'title' => 'Theirs and low',
            'assigned_to' => (int) $this->mate->id,
            'priority' => 'low',
        ], (int) $this->owner->id)->id;

        $this->nobodys = (int) $this->tasks->create($this->spaceId, ['title' => 'Nobodys'], (int) $this->owner->id)->id;

        $done = $this->tasks->create($this->spaceId, ['title' => 'Already finished'], (int) $this->owner->id);
        $this->tasks->complete($done, (int) $this->owner->id);
        $this->alreadyFinished = (int) $done->id;
    }

    /**
     * ⚠️ THE ONE THING SQLITE AND MySQL DISAGREE ABOUT HERE. `due_date` is a
     * DATE column and `created_at` a DATETIME; SQLite stores both as strings
     * and compares them lexically, so a task due '2026-08-21' falls OUTSIDE
     * `BETWEEN '2026-08-21 00:00:00' AND …` — the row vanishes under sqlite and
     * appears under MySQL. whereDate() is what makes the two agree, and this
     * case is what would catch it going back.
     */
    public function test_a_deadline_window_reaches_the_boundary_days(): void
    {
        $late = $this->dated('Late', Carbon::today()->subDay());
        $dueToday = $this->dated('Due on the day itself', Carbon::today());
        $lastDay = $this->dated('Last day of the week', Carbon::today()->addDays(6));
        $justOutside = $this->dated('Just outside the week', Carbon::today()->addDays(7));

        $week = $this->ids($this->props(['due' => 'week']));

        // ⚠️ TODAY AND THE SIXTH DAY ARE BOTH IN. "The next 7 days" spans today
        // plus six, not today plus seven — off by one here makes "last 7 days"
        // and "last 30 days" overlap at the near end, where nobody looks.
        $this->assertContains($dueToday, $week);
        $this->assertContains($lastDay, $week);
        $this->assertNotContains($justOutside, $week);
        $this->assertNotContains($late, $week);

        $overdue = $this->ids($this->props(['due' => 'overdue']));

        $this->assertContains($late, $overdue);
        // ⚠️ TODAY IS NOT LATE.
        $this->assertNotContains($dueToday, $overdue);
    }

    /**
     * ⚠️ "No deadline" AND "Has a deadline" ARE THE TWO HALVES OF THE BOARD,
     * and the fixture's undated tasks are what proves neither quietly drops the
     * other's rows.
     */
    public function test_a_deadline_filter_can_ask_for_the_undated(): void
    {
        $this->dated('Has a day', Carbon::today());

        $undated = $this->board(['due' => 'none']);

        $this->assertStringContainsString('Nobodys', $undated);
        $this->assertStringNotContainsString('Has a day', $undated);

        $dated = $this->board(['due' => 'set']);

        $this->assertStringContainsString('Has a day', $dated);
        $this->assertStringNotContainsString('Nobodys', $dated);
    }

    /**
     * ⚠️ NOT THE SAME QUESTION AS "Hide completed". This one asks WHEN, and its
     * "Not finished" is that checkbox's opposite — both apply, and a reader who
     * sets them against each other gets the empty board they asked for.
     */
    public function test_the_completed_window_and_hide_completed_are_two_controls(): void
    {
        $finished = $this->board(['completed' => 'set']);

        $this->assertStringContainsString('Already finished', $finished);
        $this->assertStringNotContainsString('Nobodys', $finished);

        $open = $this->board(['completed' => 'none']);

        $this->assertStringContainsString('Nobodys', $open);
        $this->assertStringNotContainsString('Already finished', $open);

        // Asked against each other, on purpose.
        $neither = $this->board(['completed' => 'set', 'done' => 'hide']);

        $this->assertStringNotContainsString('Already finished', $neither);
        $this->assertStringNotContainsString('Nobodys', $neither);
    }

    /**
     * Every task in this fixture was raised by the owner, so "created by me"
     * is the whole board for them and nothing at all for anybody else — which
     * is the same `me` rule the assignee filter follows, over the other column.
     */
    public function test_created_by_is_resolved_against_whoever_is_reading(): void
    {
        $ours = $this->board(['creator' => 'me']);

        $this->assertStringContainsString('Mine and urgent', $ours);

        $theirs = $this->board(['creator' => 'me'], $this->mate);

        $this->assertStringNotContainsString('Mine and urgent', $theirs);
    }

    /**
     * ⚠️ A STALE LINK FROM ANOTHER BOARD MUST NOT EMPTY THIS ONE. Field ids are
     * global and fields belong to one space, so a `?field=` this board has
     * never heard of has to be no filter rather than a board with nothing in
     * it — which is indistinguishable from one somebody emptied.
     */
    public function test_a_custom_field_from_another_board_is_no_filter(): void
    {
        $html = $this->board(['field' => '9999', 'fv' => 'Blocked']);

        $this->assertStringContainsString('Mine and urgent', $html);
        $this->assertStringContainsString('Nobodys', $html);
    }

    /**
     * The promoted search still narrows the board and still rides through the
     * panel — and the panel does not claim it. Counting it made the button read
     * "1 filter" beside a box already showing the words, and made that button's
     * Clear empty a search nobody had pointed it at.
     */
    public function test_the_search_left_the_panel_and_is_no_longer_counted_by_it(): void
    {
        $props = $this->props(['q' => 'urgent']);
        $ids = $this->ids($props);

        $this->assertContains($this->mineAndUrgent, $ids);
        $this->assertNotContains($this->theirsAndLow, $ids);

        // Out of the panel, riding through as its own filter field...
        $this->assertSame('urgent', $props['filters']['search'], 'the words must still reach the server as `filters.search`.');

        // ...and no longer one of the panel's COUNTED dimensions —
        // `MineScreen::toolbarChrome()`'s own `$filters->activeCount() -
        // ($filters->workspace !== null ? 1 : 0)`, which `search` plays no
        // part in. `filtersCountLabel` is always `trans_choice('app.filters_count',
        // …)`, never a bare "Filter" label — `FilterPicker.tsx` is what
        // decides whether to show it at all once the count is 0 (pinned in
        // its own `__tests__/FilterPicker.test.tsx`: "never reaches the count
        // word while nothing is active") — so what this response owes is the
        // COUNT reading zero with search the only thing set, not "1 filter".
        $this->assertSame(
            trans_choice('app.filters_count', 0),
            $props['toolbarChrome']['filtersCountLabel'],
            'a search alone must not count as an active filter.'
        );
    }

    /**
     * ⚠️ AND "CLEAR FILTERS" HANDS THE SEARCH BACK. One ✕ emptying two controls
     * is the same confusion the count was: the panel clears what the panel is
     * holding.
     *
     * ⚠️ THE HREF IS THE SERVER'S OWN. `toolbarChrome.filtersClearHref` —
     * `MineScreen::toolbarChrome()` — is resolved once, server-side, and
     * `FilterPicker.tsx` renders it verbatim; asserting on it here is asserting
     * on the fact the old regex was reading off the rendered anchor, not
     * inventing a new one.
     */
    public function test_clearing_the_filters_keeps_the_search(): void
    {
        $props = $this->props(['q' => 'urgent', 'priority' => 'urgent']);

        $this->assertSame('urgent', $props['filters']['search']);
        $this->assertSame('urgent', $props['filters']['priority']);

        $query = [];
        parse_str((string) parse_url($props['toolbarChrome']['filtersClearHref'], PHP_URL_QUERY), $query);

        // The Clear href drops the priority and keeps the words.
        $this->assertArrayHasKey('q', $query);
        $this->assertSame('urgent', $query['q']);
        $this->assertArrayNotHasKey('priority', $query);
    }

    /**
     * A task with a deadline, for the window cases above.
     *
     * ⚠️ RETURNS THE ID. The old Blade-era tests matched these by title
     * against rendered HTML; the converted ones narrow `props()['tasks']` by
     * id instead, which needs the id back from the fixture that created it.
     *
     * @param string $title
     * @param \Carbon\CarbonInterface $day
     * @return int
     */
    private function dated(string $title, $day): int
    {
        return (int) $this->tasks->create(
            $this->spaceId,
            ['title' => $title, 'due_date' => $day->format('Y-m-d')],
            (int) $this->owner->id
        )->id;
    }

    public function test_an_unfiltered_board_shows_everything(): void
    {
        $html = $this->board();

        foreach (['Mine and urgent', 'Theirs and low', 'Nobodys', 'Already finished'] as $title) {
            $this->assertStringContainsString($title, $html);
        }
    }

    /**
     * `me` is resolved against the reader, so a filtered link a colleague opens
     * shows THEIR work — which is what the words in the picker say.
     */
    public function test_assigned_to_me_means_whoever_is_reading(): void
    {
        $mine = $this->board(['assignee' => 'me']);

        $this->assertStringContainsString('Mine and urgent', $mine);
        $this->assertStringNotContainsString('Theirs and low', $mine);

        $theirs = $this->board(['assignee' => 'me'], $this->mate);

        $this->assertStringContainsString('Theirs and low', $theirs);
        $this->assertStringNotContainsString('Mine and urgent', $theirs);
    }

    public function test_unassigned_is_a_filter_of_its_own(): void
    {
        $html = $this->board(['assignee' => 'none']);

        $this->assertStringContainsString('Nobodys', $html);
        $this->assertStringNotContainsString('Mine and urgent', $html);
    }

    public function test_a_named_admin_narrows_to_their_work(): void
    {
        $html = $this->board(['assignee' => (string) $this->mate->id]);

        $this->assertStringContainsString('Theirs and low', $html);
        $this->assertStringNotContainsString('Mine and urgent', $html);
    }

    public function test_priority_narrows_the_board(): void
    {
        $html = $this->board(['priority' => 'urgent']);

        $this->assertStringContainsString('Mine and urgent', $html);
        $this->assertStringNotContainsString('Theirs and low', $html);
    }

    public function test_kind_narrows_the_board_by_task_type(): void
    {
        DB::table('tasks')->where('id', $this->theirsAndLow)->update(['type' => 'milestone']);

        $html = $this->board(['kind' => 'milestone']);

        $this->assertStringContainsString('Theirs and low', $html);
        $this->assertStringNotContainsString('Mine and urgent', $html);
    }

    public function test_hiding_completed_removes_them_from_every_view(): void
    {
        foreach (['board' => [], 'list' => ['view' => 'list'], 'calendar' => ['view' => 'calendar']] as $view => $extra) {
            $html = $this->board(['done' => 'hide'] + $extra);

            $this->assertStringNotContainsString('Already finished', $html, "still shown on the {$view}");
            $this->assertStringContainsString('Nobodys', $html, "the {$view} lost an open task");
        }
    }

    /**
     * The reason the filter is a query scope and not a view concern.
     */
    public function test_the_masthead_count_follows_the_filter(): void
    {
        // `total` is the count the masthead's own trans_choice is built from
        // — an integer exactly when this response holds the whole matching
        // set, which a four-row fixture always does.
        $this->assertSame(4, $this->props()['total']);
        $this->assertSame(1, $this->props(['priority' => 'urgent'])['total']);
    }

    /**
     * A typo in a shared URL must widen, never empty: a board showing nothing
     * because of a bad parameter looks exactly like a board somebody cleared.
     */
    public function test_a_nonsense_filter_shows_everything_rather_than_nothing(): void
    {
        $html = $this->board(['assignee' => 'everyone', 'priority' => 'critical']);

        $this->assertStringContainsString('Mine and urgent', $html);
        $this->assertStringContainsString('Theirs and low', $html);
    }

    /**
     * ⚠️ THE FILTERS REACH THE BRANCHES, and for years they did not: the
     * sub-task query was deliberately unfiltered, so "hide completed" drew a
     * list with no completed tasks in it and a disclosure that opened on three
     * of them. Every other tool gets this wrong in a louder way — Asana hides
     * the carets altogether the moment a filter is on, ClickUp only filters
     * sub-tasks once you flatten them out of the hierarchy — so this is the
     * case that pins the behaviour rather than letting it drift back.
     */
    public function test_hiding_completed_reaches_the_sub_tasks(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Has a branch'], (int) $this->owner->id);

        $openChild = $this->subtask((int) $parent->id, 'Still open child');
        $doneChild = $this->subtask((int) $parent->id, 'Finished child');
        $this->tasks->complete($doneChild, (int) $this->owner->id);

        $everything = $this->props(['view' => 'list', 'done' => 'show']);
        $children = $everything['subtasksByParent'][(string) $parent->id] ?? [];
        $this->assertContains((int) $openChild->id, $children);
        $this->assertContains((int) $doneChild->id, $children);

        $open = $this->props(['view' => 'list', 'done' => 'hide']);
        $this->assertContains((int) $parent->id, $this->ids($open), 'the parent must survive the filter for its branch to draw at all.');
        $openChildren = $open['subtasksByParent'][(string) $parent->id] ?? [];
        $this->assertContains((int) $openChild->id, $openChildren);
        $this->assertNotContains((int) $doneChild->id, $openChildren);
    }

    /**
     * A task completed on the list stays drawn, struck through, until the reader
     * leaves: the list's redraw names it in `kept`, which the DEFAULT hide spares
     * — with its open branch still under it, not promoted. `done=hide` is the
     * reader's own word and spares nothing.
     */
    public function test_a_task_completed_here_stays_on_the_list_until_the_reader_leaves(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Just ticked'], (int) $this->owner->id);
        $openChild = $this->subtask((int) $parent->id, 'Still open child');
        $this->tasks->complete($parent, (int) $this->owner->id);

        $gone = $this->props(['view' => 'list']);
        $this->assertNotContains((int) $parent->id, $this->ids($gone));
        $this->assertArrayHasKey((string) $openChild->id, (array) $gone['promotedIds'], 'left, its open child stands on its own.');

        $kept = $this->props(['view' => 'list', 'kept' => (string) $parent->id]);
        $this->assertContains((int) $parent->id, $this->ids($kept));
        $this->assertContains((int) $openChild->id, $kept['subtasksByParent'][(string) $parent->id] ?? []);
        $this->assertArrayNotHasKey((string) $openChild->id, (array) $kept['promotedIds'], 'its open child stays under it, not promoted.');
        $this->assertNull($kept['filters']['done'] ?? null);

        $this->assertNotContains((int) $parent->id, $this->ids($this->props(['view' => 'list', 'done' => 'hide', 'kept' => (string) $parent->id])));
    }

    /**
     * A list the default emptied of finished work says so: `hiddenDone`, which
     * the empty state turns into "Show completed" instead of "Add a task".
     */
    public function test_a_list_emptied_only_by_the_default_says_completed_tasks_are_hidden(): void
    {
        $this->assertFalse($this->props(['view' => 'list'])['hiddenDone']);

        foreach ([$this->mineAndUrgent, $this->theirsAndLow, $this->nobodys] as $id) {
            $this->tasks->complete(Task::query()->findOrFail($id), (int) $this->owner->id);
        }
        $this->assertTrue($this->props(['view' => 'list'])['hiddenDone']);
        $this->assertFalse($this->props(['view' => 'list', 'done' => 'show'])['hiddenDone']);
        $this->assertFalse($this->props(['view' => 'list', 'priority' => 'high'])['hiddenDone']);
    }

    /**
     * The count above the disclosure is built from the rows the disclosure
     * actually opens on — so a filtered branch states what it draws instead of
     * claiming rows it is hiding. This is the half that made the old behaviour
     * defensible, and it is why filtering the branch costs nothing to fix.
     *
     * ⚠️ NOT `subtasksCount`/`completedSubtasksCount`. Those two are a raw
     * `withCount()` off the DATABASE sibling set (`TaskWireRow::fromTask()`,
     * `$task->subtasks_count`/`$task->completed_subtasks_count`) — constant
     * whatever the filter, which is exactly the number this test exists to
     * tell apart from the drawn branch. The branch the disclosure actually
     * opens on is `subtasksByParent`, already proven filtered by
     * {@see self::test_hiding_completed_reaches_the_sub_tasks()}; this counts
     * that array and how many of ITS rows carry `done`, off `subtasks`.
     */
    public function test_the_disclosure_count_states_what_the_branch_draws(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Has a branch'], (int) $this->owner->id);

        $this->subtask((int) $parent->id, 'Still open child');
        $doneChild = $this->subtask((int) $parent->id, 'Finished child');
        $this->tasks->complete($doneChild, (int) $this->owner->id);

        $everyProps = $this->props(['view' => 'list', 'done' => 'show']);
        $everyDrawn = $everyProps['subtasksByParent'][(string) $parent->id] ?? [];
        $this->assertCount(2, $everyDrawn);
        $this->assertSame(1, $this->doneAmong($everyProps, $everyDrawn));

        $openProps = $this->props(['view' => 'list', 'done' => 'hide']);
        $openDrawn = $openProps['subtasksByParent'][(string) $parent->id] ?? [];
        $this->assertCount(1, $openDrawn);
        $this->assertSame(0, $this->doneAmong($openProps, $openDrawn));
    }

    /**
     * How many of the given sub-task ids `props()['subtasks']` marks `done` —
     * the arithmetic behind the disclosure's own count, off the DRAWN branch.
     *
     * @param array<string, mixed> $props
     * @param array<int, int> $childIds
     * @return int
     */
    private function doneAmong(array $props, array $childIds): int
    {
        $done = 0;

        foreach ($childIds as $childId) {
            if (($props['subtasks'][(string) $childId]['done'] ?? false) === true) {
                $done++;
            }
        }

        return $done;
    }

    /**
     * Not just the completion filter: every control in the panel is about
     * tasks, and a sub-task is a task.
     */
    public function test_every_panel_filter_reaches_the_sub_tasks(): void
    {
        // ⚠️ THE PARENT HAS TO SURVIVE THE FILTER ITSELF, or this would be
        // testing the older rule instead: a top-level task the filter drops
        // takes its whole branch off the screen with it.
        $parent = $this->tasks->create($this->spaceId, [
            'title' => 'Has a branch',
            'assigned_to' => (int) $this->owner->id,
            'priority' => 'urgent',
        ], (int) $this->owner->id);

        $mine = $this->subtask((int) $parent->id, 'Child of mine', [
            'assigned_to' => (int) $this->owner->id,
            'priority' => 'urgent',
        ]);
        $theirs = $this->subtask((int) $parent->id, 'Child of theirs', [
            'assigned_to' => (int) $this->mate->id,
            'priority' => 'low',
        ]);

        $byAssignee = $this->props(['view' => 'list', 'assignee' => 'me'])['subtasksByParent'][(string) $parent->id] ?? [];
        $this->assertContains((int) $mine->id, $byAssignee);
        $this->assertNotContains((int) $theirs->id, $byAssignee);

        $byPriority = $this->props(['view' => 'list', 'priority' => 'urgent'])['subtasksByParent'][(string) $parent->id] ?? [];
        $this->assertContains((int) $mine->id, $byPriority);
        $this->assertNotContains((int) $theirs->id, $byPriority);
    }

    /**
     * ⚠️ A ROW WHOSE PARENT THE FILTER DROPPED STANDS ON ITS OWN. It cannot
     * hang where it belongs — the row it belongs under is not on screen — and
     * hiding it would mean "hide completed" hiding an OPEN task, which is the
     * control doing the opposite of what it says. So it is promoted, and the
     * chip names the task it came out of.
     */
    public function test_a_match_under_a_dropped_parent_is_promoted_with_a_chip(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Has a branch'], (int) $this->owner->id);
        $child = $this->subtask((int) $parent->id, 'Finished child');
        $grandchild = $this->subtask((int) $child->id, 'Open grandchild');
        $this->tasks->complete($child, (int) $this->owner->id);

        $props = $this->props(['view' => 'list', 'done' => 'hide']);
        $ids = $this->ids($props);

        // ⚠️ BY ID, NOT BY TITLE. The completed row is gone as a ROW, and it
        // must not be reachable via the parent's own branch either — but its
        // NAME must still be resolvable, in `promotedParents`, which is what
        // the chip on the promoted row reads.
        $this->assertNotContains((int) $child->id, $ids);
        $this->assertNotContains((int) $child->id, $props['subtasksByParent'][(string) $parent->id] ?? []);
        $this->assertContains((int) $grandchild->id, $ids, 'the open grandchild must stand as a row of its own.');

        // Promoted, not nested: marked so the drag engine leaves it alone,
        // with a way back to the parent the filter hid.
        $this->assertArrayHasKey((string) $grandchild->id, $props['promotedIds']);
        $this->assertSame(
            ['id' => (int) $child->id, 'title' => 'Finished child'],
            $props['promotedParents'][(string) $grandchild->id] ?? null,
            'the chip must name the immediate parent the filter dropped, not the grandparent.'
        );
    }

    /**
     * The case the whole promotion exists for: a sub-task assigned to the
     * reader, under a parent that is not. Before this it was invisible — the
     * list draws top-level rows and hands each one its children, so a row whose
     * parent the filter dropped went with it, and "assigned to me" was hiding
     * work assigned to me.
     */
    public function test_a_sub_task_of_mine_under_somebody_elses_task_is_on_screen(): void
    {
        $theirs = $this->tasks->create($this->spaceId, [
            'title' => 'Their parent',
            'assigned_to' => (int) $this->mate->id,
        ], (int) $this->owner->id);

        $buried = $this->subtask((int) $theirs->id, 'My buried sub-task', [
            'assigned_to' => (int) $this->owner->id,
        ]);

        $props = $this->props(['view' => 'list', 'assignee' => 'me']);

        $this->assertContains((int) $buried->id, $this->ids($props));
        $this->assertSame(
            ['id' => (int) $theirs->id, 'title' => 'Their parent'],
            $props['promotedParents'][(string) $buried->id] ?? null
        );
    }

    /**
     * ⚠️ FILED UNDER THE SECTION ITS CHAIN HANGS FROM, not under "No section".
     * A sub-task's membership row carries `section_id = null` by design — it
     * takes no place in a column — so left alone every promoted row would pile
     * up in the unsectioned bucket, which says nothing about the work.
     */
    public function test_a_promoted_row_is_filed_under_its_ancestors_section(): void
    {
        $sectionId = (int) DB::table('sections')->insertGetId([
            'space_id' => $this->spaceId,
            'name' => 'Delivery',
            'created_at' => Carbon::now(),
            'updated_at' => Carbon::now(),
        ]);

        $parent = $this->tasks->create($this->spaceId, [
            'title' => 'Their parent',
            'section_id' => $sectionId,
            'assigned_to' => (int) $this->mate->id,
        ], (int) $this->owner->id);

        $child = $this->subtask((int) $parent->id, 'My buried sub-task', [
            'assigned_to' => (int) $this->owner->id,
        ]);

        $row = $this->row($this->props(['view' => 'list', 'assignee' => 'me']), (int) $child->id);

        // The section its ancestor's chain hangs from — not the unsectioned
        // bucket (`sectionId` absent) that a raw `section_id = null` sub-task
        // row would otherwise carry.
        $this->assertSame($sectionId, $row['sectionId'] ?? null);
    }

    /**
     * ⚠️ THE NOTICE READS THE ROWS, NOT THE QUERY. A filtered list whose only
     * matches are promoted sub-tasks has an empty `$tasks` and rows on screen —
     * the exact case the promotion exists for — so a notice keyed off `$tasks`
     * printed "no tasks" directly underneath the tasks.
     */
    public function test_a_list_of_only_promoted_rows_is_not_an_empty_list(): void
    {
        $theirs = $this->tasks->create($this->spaceId, [
            'title' => 'Their parent',
            'assigned_to' => (int) $this->mate->id,
        ], (int) $this->owner->id);

        $buried = $this->subtask((int) $theirs->id, 'My buried sub-task', [
            'assigned_to' => (int) $this->owner->id,
        ]);

        // The promoted row is IN `tasks` — the same array `MineListView.tsx`
        // reads its own empty-state gate from, rather than a second variable
        // the notice could read while the promoted row draws beside it. So
        // `tasks` is never empty here, whatever else this reader is assigned
        // (setUp's own "Mine and urgent" survives the same filter and rides
        // along beside it).
        $props = $this->props(['view' => 'list', 'assignee' => 'me']);

        $this->assertNotSame([], $props['tasks']);
        $this->assertContains((int) $buried->id, $this->ids($props));
    }

    /**
     * ⚠️ AND THE MASTHEAD COUNTS THEM. `$tasks` is deliberately without the
     * promoted rows, so counting it alone put "1 task" above a section heading
     * reading "2" — two numbers about the same screen, disagreeing.
     */
    public function test_the_masthead_counts_the_promoted_rows_it_drew(): void
    {
        $theirs = $this->tasks->create($this->spaceId, [
            'title' => 'Their parent',
            'assigned_to' => (int) $this->mate->id,
        ], (int) $this->owner->id);

        $this->subtask((int) $theirs->id, 'My buried sub-task', [
            'assigned_to' => (int) $this->owner->id,
        ]);

        // One top-level task of the reader's from setUp ("Mine and urgent"),
        // plus the promoted row — counted off the same `tasks` array the
        // masthead reads, so a promoted row cannot go missing from one number
        // while it is drawn on screen.
        $this->assertCount(2, $this->props(['view' => 'list', 'assignee' => 'me'])['tasks']);
    }

    /**
     * ⚠️ A PROMOTED ROW HOLDS NO PLACE ON THIS BOARD. `link_position` on a
     * sub-task is its index among its SIBLINGS: left as it came, a first
     * child's 0 would beat a top-level task's 40 on TaskSort's tie-break and
     * jump it to the top of every tie group, and resort.js would reproduce that
     * from `data-position`.
     */
    public function test_a_promoted_row_claims_no_place_on_the_board(): void
    {
        $theirs = $this->tasks->create($this->spaceId, [
            'title' => 'Their parent',
            'assigned_to' => (int) $this->mate->id,
        ], (int) $this->owner->id);

        $child = $this->subtask((int) $theirs->id, 'My buried sub-task', [
            'assigned_to' => (int) $this->owner->id,
        ]);

        // ⚠️ THIS ASSERTED A SMALL INTEGER — a sibling index, which is what
        // used to beat a top-level task's place on every tie. The index is
        // gone; what stands in its place is a rank, and the fact worth pinning
        // is that the sub-task HAS one on this board, because the row below is
        // about the board refusing to draw it as a card of its own anyway.
        $this->assertNotNull(
            DB::table('space_links')
                ->where('task_id', (int) $child->id)
                ->where('space_id', $this->spaceId)
                ->value(RankOrder::COLUMN),
            'a sub-task was carried onto the board with no rank at all'
        );

        $row = $this->row($this->props(['view' => 'list', 'assignee' => 'me']), (int) $child->id);

        // ⚠️ NO `rank` KEY AT ALL, WHERE THIS ONCE ASSERTED AN INT SENTINEL.
        // `MineTaskRow.rank` is absent exactly when `Task::rankOnBoard()`
        // answers null — deliberately, because the browser's comparator uses a
        // pair of ranks only when it holds both. See MyTasksPageTest, which
        // pins the same distinction from both ends.
        $this->assertArrayNotHasKey('rank', $row, 'a promoted row must claim no place among this board\'s own cards.');
    }

    /**
     * ⚠️ NOTHING IS PROMOTED WHILE NOTHING NARROWS, and the guard is not an
     * optimisation. "Its parent does not match" is only the same question as
     * "the filter dropped its parent" while a filter is running: unfiltered, a
     * parent can be missing from the board's own rows for a second reason — it
     * is not `is_listed` here — and such a sub-task is "readable here and draws
     * nowhere" by design.
     */
    /**
     * ⚠️ REPOINTED AT `props()`, NOT `getContent()` — this file's own
     * `props()` docblock (`:897-904` below) already states why:
     * `getContent()` is the app shell plus a JSON blob carrying every task
     * title, board name and label the page holds, so a substring search
     * proves nothing either way. Both needles this test used to assert
     * absent make that literal rather than a generality: `tasks-row--
     * promoted` is a class only `resources/js/ui/app/mine/` ever writes,
     * client-side, and `data-task-id="…"` names an HTML attribute that dies
     * on `JSON_HEX_QUOT` the moment it is inside the page's own JSON —
     * neither string could ever have appeared in this response, converted
     * or not. Pre-existing, not caused by this round — fixed anyway, this
     * project's rule for a defect met on the way.
     *
     * ⚠️ `promotedIds`, NOT `promoted` — `SpaceController::show()` does build
     * a `promoted` array beside `tasks`
     * (`app/Http/Controllers/SpaceController.php:1259`), but
     * `BoardWireData::for()` merges it into `tasks` and then drops the key
     * entirely before the response ships (`app/Services/Board/
     * BoardWireData.php:95-102`, `:349`) — "leaves the array the exact shape
     * `forView()`'s docblock describes… `promotedParents`/`promotedIds` stay:
     * those two ARE wire keys, and neither is a row." Asserting `$props
     * ['promoted']` would be an `Undefined array key` error, not a passing
     * test — the actually-shipped fact is `promotedIds`
     * (`SpaceController.php:1265-1267`), the id ⇒ true map every promoted
     * row's id would appear in. Its own comment says it is "empty on every
     * view but the list, and on every unfiltered list", which is this test's
     * whole claim.
     */
    public function test_an_unfiltered_list_promotes_nothing(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Unlisted parent'], (int) $this->owner->id);
        $child = $this->subtask((int) $parent->id, 'Inherited child');

        // The parent is carried by this board without drawing on it, which is
        // what an inherited membership row is.
        DB::table('space_links')
            ->where('task_id', (int) $parent->id)
            ->where('space_id', $this->spaceId)
            ->update(['is_listed' => false]);

        $props = $this->props(['view' => 'list']);

        $this->assertSame([], $props['promotedIds'], 'nothing narrows, so no id should be marked promoted');
        $this->assertArrayNotHasKey(
            (int) $child->id,
            $props['promotedIds'],
            'the inherited child must not be marked promoted on an unfiltered list'
        );
    }

    /**
     * ⚠️ A PARENT THE READER MAY NOT SEE IS NAMED BY NO CHIP. It is not enough
     * that the CHILD was resolved: a sub-task can be linked onto a board the
     * reader can open while its own space — which is also its parent's space,
     * the product refuses to parent across one — stays closed to them. A raw
     * title read published that name in the chip's text, its tooltip and its
     * aria-label.
     */
    public function test_a_parent_in_a_space_the_reader_cannot_open_is_not_named(): void
    {
        // A board the reader is not a member of, with work of its own.
        $elsewhere = $this->spacesService()->create(['name' => 'Closed'], (int) $this->mate->id);
        $this->access->flush();

        // ⚠️ NARROWED BY PRIORITY, NOT BY ASSIGNEE. The service refuses to
        // assign work in a space to somebody who cannot see it — which is the
        // product defending the same boundary this test is about — so the filter
        // that separates parent from child has to be one that needs no
        // membership.
        $parent = $this->tasks->create(
            (int) $elsewhere->id,
            ['title' => 'Secret parent', 'priority' => 'low'],
            (int) $this->mate->id
        );
        $child = $this->tasks->create(
            (int) $elsewhere->id,
            [
                'title' => 'Carried child',
                'parent_task_id' => (int) $parent->id,
                'priority' => 'urgent',
            ],
            (int) $this->mate->id
        );

        // The child is carried onto the reader's board and draws on it; the
        // parent is not, and lives where the reader cannot look.
        DB::table('space_links')->insert([
            'task_id' => (int) $child->id,
            'space_id' => $this->spaceId,
            'section_id' => null,
            'is_listed' => true,
            'is_home' => false,
            // ⚠️ `linked_at` / `linked_by`, not `created_at` / `created_by` —
            // this table renames both so a board JOIN can never make an
            // unqualified reference to either ambiguous.
            'linked_by' => (int) $this->mate->id,
            'linked_at' => Carbon::now(),
        ]);
        $this->access->flush();

        $props = $this->props(['view' => 'list', 'priority' => 'urgent']);
        $ids = $this->ids($props);

        $this->assertContains((int) $child->id, $ids);
        $this->assertNotContains((int) $parent->id, $ids);

        // ⚠️ AND IT IS STILL A PROMOTED ROW. Losing the chip must not lose the
        // structural fact with it — the row is a sub-task standing where a
        // top-level row stands, so it stays out of the drag and out of the
        // section's slots whether or not it can name where it came from.
        $this->assertArrayHasKey((string) $child->id, $props['promotedIds']);

        // ⚠️ AND NAMELESS. `PromotedSubtasks::parentsOf()` is scoped to what
        // THIS reader may see; a parent in a space closed to them gets no
        // entry at all, rather than one carrying a title they should never
        // have read.
        $this->assertArrayNotHasKey(
            (string) $child->id,
            $props['promotedParents'],
            'a parent in a space the reader cannot open must not be named.'
        );
    }

    /**
     * ⚠️ THE LIST ONLY. A sub-task is drawn inside its parent and is never a
     * card of its own — that is the product's rule, not this screen's — and the
     * board, the calendar and the timeline have nowhere to put a parent.
     */
    public function test_the_board_draws_no_promoted_cards(): void
    {
        $theirs = $this->tasks->create($this->spaceId, [
            'title' => 'Their parent',
            'assigned_to' => (int) $this->mate->id,
        ], (int) $this->owner->id);

        $this->subtask((int) $theirs->id, 'My buried sub-task', [
            'assigned_to' => (int) $this->owner->id,
        ]);

        $this->assertStringNotContainsString(
            'My buried sub-task',
            $this->board(['view' => 'board', 'assignee' => 'me'])
        );
    }

    /**
     * ⚠️ THE ONE NUMBER THE FILTER MUST NOT TOUCH. `data-subtree-height` is
     * what decides whether the indent button is live, and the endpoint refuses
     * a move that would push a leaf past TaskTree::MAX_DEPTH with a 422. Read
     * off the FILTERED tree it would report a trimmed branch as shorter than
     * it is, and light a button on a move the server rejects.
     */
    public function test_the_subtree_height_is_read_off_the_whole_tree(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Has a branch'], (int) $this->owner->id);
        $child = $this->subtask((int) $parent->id, 'Finished child');
        $this->subtask((int) $child->id, 'Open grandchild');
        $this->tasks->complete($child, (int) $this->owner->id);

        // Two levels below it, whether or not the middle row is on screen —
        // `subtreeHeights` is built off the UNFILTERED tree, per its own
        // docblock in props.ts, for exactly the reason this test states.
        $props = $this->props(['view' => 'list', 'done' => 'hide']);

        $this->assertSame(2, $props['subtreeHeights'][(string) $parent->id] ?? null);
    }

    /**
     * @param int $parentId
     * @param string $title
     * @param array<string, mixed> $extra
     * @return \App\Models\Task
     */
    private function subtask(int $parentId, string $title, array $extra = [])
    {
        return $this->tasks->create(
            $this->spaceId,
            ['title' => $title, 'parent_task_id' => $parentId] + $extra,
            (int) $this->owner->id
        );
    }

    /**
     * The request every other helper below shares — `SpaceController::show()`
     * answers Inertia now, so this is what both `board()` (kept, for the
     * methods in this file whose own assertions never needed converting) and
     * `props()` (every converted method below) build on.
     *
     * @param array<string, string> $query
     * @param User|null $as
     * @return \Illuminate\Testing\TestResponse
     */
    private function visit(array $query = [], ?User $as = null): \Illuminate\Testing\TestResponse
    {
        $url = '/spaces/' . $this->spaceId . ($query === [] ? '' : '?' . http_build_query($query));

        return $this->actingAs($as ?? $this->owner)->get($url)->assertStatus(200);
    }

    /**
     * @param array<string, string> $query
     * @param User|null $as
     * @return string
     */
    private function board(array $query = [], ?User $as = null): string
    {
        return $this->visit($query, $as)->getContent();
    }

    /**
     * The same request as `board()`, narrowed to its Inertia props instead of
     * the rendered document — `getContent()` is the app shell plus a JSON blob
     * carrying every task title, board name and label the page holds, so
     * `assertStringContainsString`/`assertDontSee` against it proves nothing:
     * the brief this file was converted under says why at length. Every
     * converted test below reads this instead and asserts the ids/fields it
     * finds there.
     *
     * @param array<string, string> $query
     * @param User|null $as
     * @return array<string, mixed>
     */
    private function props(array $query = [], ?User $as = null): array
    {
        return $this->visit($query, $as)->inertiaProps();
    }

    /**
     * The ids of every row `props()['tasks']` carries, in wire order — what
     * every "does the board show X" assertion below narrows to, instead of a
     * substring search over the whole page.
     *
     * @param array<string, mixed> $props
     * @return array<int, int>
     */
    private function ids(array $props): array
    {
        return array_map('intval', array_column($props['tasks'], 'id'));
    }

    /**
     * One row of `props()['tasks']`, by id — for the tests that need a FIELD
     * off a row (a section, a rank, a subtask count) rather than merely its
     * presence.
     *
     * @param array<string, mixed> $props
     * @param int $taskId
     * @return array<string, mixed>
     */
    private function row(array $props, int $taskId): array
    {
        foreach ($props['tasks'] as $task) {
            if ((int) $task['id'] === $taskId) {
                return $task;
            }
        }

        $this->fail("task {$taskId} is not a row in props['tasks'].");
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

    // ---------------------------------------------------------------- search

    public function test_a_search_narrows_the_board_by_title(): void
    {
        $html = $this->board(['q' => 'urgent']);

        $this->assertStringContainsString('Mine and urgent', $html);
        $this->assertStringNotContainsString('Nobodys', $html);
    }

    /**
     * ⚠️ A bare % must not match everything. LIKE treats it as a wildcard, so
     * without escaping a reader searching for "50%" gets the whole board and no
     * way to tell why.
     */
    public function test_a_wildcard_is_searched_for_literally(): void
    {
        $this->tasks->create($this->spaceId, ['title' => 'Refund 50% of the fee'], (int) $this->owner->id);

        $everything = $this->board(['q' => '%']);
        $this->assertStringNotContainsString('Mine and urgent', $everything);

        // And the literal string still finds its task.
        $this->assertStringContainsString('Refund 50% of the fee', $this->board(['q' => '50%']));
    }

    public function test_an_underscore_is_searched_for_literally_too(): void
    {
        $this->tasks->create($this->spaceId, ['title' => 'Rename report_final'], (int) $this->owner->id);

        // `_` matches any single character in LIKE, so unescaped "report_final"
        // would also match "reportXfinal" — and "a_c" would match half the board.
        $this->assertStringNotContainsString('Mine and urgent', $this->board(['q' => 'M_ne']));
        $this->assertStringContainsString('Rename report_final', $this->board(['q' => 'report_final']));
    }

    /**
     * The search is grouped, so it narrows within the space rather than
     * escaping it: `A AND (B OR C)` flattened to `A AND B OR C` would match
     * every task in the database.
     */
    public function test_a_search_does_not_escape_the_space_scope(): void
    {
        $elsewhere = $this->spacesService()->create(['name' => 'Other'], (int) $this->owner->id);
        $this->access->flush();
        $this->tasks->create((int) $elsewhere->id, ['title' => 'Mine and urgent too'], (int) $this->owner->id);

        $html = $this->board(['q' => 'Mine and urgent']);

        $this->assertStringContainsString('Mine and urgent', $html);
        $this->assertStringNotContainsString('Mine and urgent too', $html);
    }

    // ------------------------------------------------- rearranging the columns

    /**
     * ⚠️ A NARROWED BOARD IS NOT A BOARD SOMEBODY CAN REARRANGE. Dragging a
     * column heading writes the section's own order — `sections.rank`, which
     * every reader of the board sees — and under a filter the reader is
     * dragging past columns whose contents they cannot see: the
     * emptied-looking one they drop it beside may be the fullest on the board.
     * The handles come off, exactly as the card grips come off under a sort.
     *
     * ⚠️ AND `.is-draggable` GOES WITH THEM. It is what a MOUSE drags a heading
     * by (see board-columns.js), so a heading that kept it would still move
     * with the grip gone.
     */
    /**
     * ⚠️ PREMISE PARTLY DIED WITH THE BLADE PAGE — see the method body. The
     * grip and `is-draggable` were server-rendered classes; the board now
     * ships no "columns may reorder" flag at all; the decision is entirely a
     * client one, `BoardHost.tsx:961`'s `mayMoveColumns = page.canEdit &&
     * isSectionGrouping && !mineFiltersNarrow(page.filters)`, over three facts
     * this response DOES carry (`canEdit`, `grouping`, `filters`). That
     * arithmetic and its rendering are already pinned, twice over:
     *  - `resources/js/web/app/mine/__tests__/BoardHost.test.tsx:658-687`
     *    — `mayMoveColumns` true on an unfiltered, section-grouped, editable
     *    board and false under each of `hideDone`/a search/any other filter;
     *  - `packages/ui/__tests__/app/mine/MineBoardColumn.test.tsx:151-192`
     *    — the grip and `data-mine-column-draggable` render only while
     *    `columnMoves` (`mayMoveColumns && isSectionColumn`) is true.
     * `mineFiltersNarrow` is `SpaceFilters::narrows()` ported
     * (`BoardHost.test.tsx:348`), so the PHP predicate is pinned too, in
     * `tests/Unit/Tasks/SpaceFiltersTest.php`. Nothing here re-derives that
     * arithmetic — see the class docblock's rule against inventing an
     * assertion to keep a name alive.
     */
    public function test_a_filtered_board_cannot_have_its_columns_reordered(): void
    {
        $this->spacesService()->createSection(
            Space::findOrFail($this->spaceId),
            'Doing',
            (int) $this->owner->id
        );

        // The three inputs `mayMoveColumns` reads, confirmed present and
        // correct on an unfiltered board.
        $open = $this->props();
        $this->assertTrue($open['canEdit']);
        $this->assertSame('section', $open['grouping']['key']);

        foreach ([['priority' => 'urgent'], ['q' => 'urgent'], ['assignee' => 'none']] as $narrowed) {
            $props = $this->props($narrowed);
            $this->assertSame('section', $props['grouping']['key'], 'grouping must not itself change under a filter.');
        }

        $this->markTestSkipped(
            'the grip/is-draggable rendering this test pinned is client-only now; see the method docblock for the '
            . 'vitest files that cover mayMoveColumns and its rendering.'
        );
    }

    /**
     * ⚠️ THE UNSECTIONED BUCKET IS NOT A SECTION. It has no row in `sections`
     * to carry an order, so it can neither be moved nor be moved past —
     * board-columns.js names it as the zone's header for exactly that reason,
     * and the view draws it no handle.
     */
    /**
     * ⚠️ PREMISE PARTLY DIED WITH THE BLADE PAGE. `MineBoardColumn.tsx:400`:
     * `columnMoves = mayMoveColumns && isSectionColumn && column.id !== ''`
     * — the unsectioned bucket (`byArea['']`) is refused the grip by its OWN
     * `id !== ''` term, independent of `mayMoveColumns`, so no server flag
     * says so; there is nothing here to assert it against without re-deriving
     * the client's own rule. Pinned in
     * `packages/ui/__tests__/app/mine/MineBoardColumn.test.tsx:189`
     * ("draws no grip and no rename field, even though canEdit &&
     * mayMoveColumns are both true").
     */
    public function test_the_unsectioned_bucket_has_no_handle(): void
    {
        $this->spacesService()->createSection(
            Space::findOrFail($this->spaceId),
            'Doing',
            (int) $this->owner->id
        );

        $props = $this->props();

        // The unsectioned bucket is a real lane on this board's wire — the
        // fixture's own premise, structurally confirmed — and a real section
        // ("Doing") exists beside it, so the test below is not vacuously true
        // over a board with no sectioned column at all.
        $this->assertArrayHasKey('', $props['byArea'], 'the unsectioned lane must exist on the wire.');
        $this->assertNotSame([], $props['sections'], 'a real section must exist beside it.');

        $this->markTestSkipped(
            'the grip-absence this test pinned is client-only now (MineBoardColumn.tsx\'s own id !== \'\' term); '
            . 'see the method docblock for the vitest coverage.'
        );
    }

    /**
     * @return \App\Services\TaskSpaceService
     */
    private function spacesService()
    {
        return new \App\Services\TaskSpaceService(
            $this->access,
            new \App\Services\TaskNotifier($this->access)
        );
    }
}
