<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The order picker, applied to a real board.
 *
 * {@see \Tests\Unit\Tasks\TaskSortTest} covers the comparator. This covers the
 * three things only a rendered page can show:
 *
 *  - the chosen order is the order the cards and rows come out in,
 *  - the DRAG AFFORDANCES GO WITH IT — grips off, and the flag both drag
 *    engines read set to false. `position` is what a drop writes and what
 *    manual order draws back, so a drop under any other order gives a card a
 *    place nobody can see and it lands somewhere else on the next load, and
 *  - every self-link carries the order, so switching view does not silently
 *    re-sort what is on screen.
 *
 * ⚠️ The three fixtures below are arranged so that EVERY order differs from
 * the creation order. A test whose expected order happens to match `position`
 * passes with the sort wired to nothing at all.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/BoardSortTest.php
 */
final class BoardSortTest extends TestCase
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
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;

    private User $owner;
    private User $mate;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        // ⚠️ "Mate" sorts before "Owner": the assignee order has to be able to
        // disagree with both the creation order and the alphabet of the titles.
        $this->owner = $this->admin('owner', 'Owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->mate = $this->admin('mate', 'Mate', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->mate->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->tasks->create($this->spaceId, [
            'title' => 'Alpha task',
            'due_date' => '2030-01-01',
            'priority' => 'low',
            'assigned_to' => (int) $this->mate->id,
        ], (int) $this->owner->id);

        $this->tasks->create($this->spaceId, [
            'title' => 'Bravo task',
            'priority' => 'urgent',
        ], (int) $this->owner->id);

        $this->tasks->create($this->spaceId, [
            'title' => 'Charlie task',
            'due_date' => '2026-01-01',
            'priority' => 'medium',
            'assigned_to' => (int) $this->owner->id,
        ], (int) $this->owner->id);
    }

    // ------------------------------------------------------------- the orders

    public function test_the_board_opens_in_the_order_the_team_arranged(): void
    {
        $this->assertOrder(['Alpha task', 'Bravo task', 'Charlie task'], $this->props());
    }

    public function test_deadline_puts_the_soonest_first_and_the_undated_last(): void
    {
        $this->assertOrder(
            ['Charlie task', 'Alpha task', 'Bravo task'],
            $this->props(['sort' => 'due'])
        );
    }

    public function test_priority_runs_urgent_to_low(): void
    {
        $this->assertOrder(
            ['Bravo task', 'Charlie task', 'Alpha task'],
            $this->props(['sort' => 'priority'])
        );
    }

    public function test_assignee_is_alphabetical_with_the_unassigned_last(): void
    {
        $this->assertOrder(
            ['Alpha task', 'Charlie task', 'Bravo task'],
            $this->props(['sort' => 'assignee'])
        );
    }

    public function test_the_list_is_ordered_the_same_way_as_the_board(): void
    {
        $this->assertOrder(
            ['Charlie task', 'Alpha task', 'Bravo task'],
            $this->props(['view' => 'list', 'sort' => 'due'])
        );
    }

    /**
     * ⚠️ CONVERTED AT THE FLIP. `list.blade.php`'s own column headings —
     * `href="…?view=list&sort=…"` on each `<th>` — never rendered server-side
     * again once `GET /spaces/{space}` answers Inertia; the equivalent now
     * lives in the `columns` prop, `MineScreen::columns()`'s own plan
     * (`app/Services/Mine/MineScreen.php:1070` onward), one entry per
     * heading with its own `sort.asc.href`.
     *
     * ⚠️ THE HREF IS THE PATH THE READER ARRIVED BY, measured rather than
     * rebuilt from `SpacePath::for()` — the same rule `BoardPageReactTest`
     * states for `mast`/`tabs`: `sortHref()` is built off the request's own
     * base, and this fixture arrives at the bare-id spelling.
     *
     * ⚠️ THE NAME COLUMN IS ONE OF THEM NOW. It was left out on the grounds
     * that "a title has no order", which was only ever true because nothing had
     * written the comparator — and it is the column a reader spends the most
     * time in. "Which section" is still not here: that IS the arrangement, and
     * it no longer has a column at all.
     */
    public function test_the_list_headings_offer_every_order_that_exists(): void
    {
        $columns = $this->props(['view' => 'list'])['columns'];

        foreach (['title', 'assignee', 'due', 'priority'] as $order) {
            $column = $this->columnFor($columns, $order);

            $this->assertTrue($column['sortable'], "the {$order} column could not be sorted by");
            $this->assertSame(
                '/spaces/' . $this->spaceId . '?view=list&sort=' . $order,
                $column['sort']['asc']['href'],
                "the {$order} column's ascending order did not point where a press would carry it"
            );
        }
    }

    /**
     * ⚠️ RE-PREMISED ON THE `columns` PLAN. `locked: true` is
     * `MineScreen::columns()`'s own flag for the name column
     * (`app/Services/Mine/MineScreen.php:1233`, `$entry(TaskSort::TITLE, …,
     * true, …)`) — the wire fact a move-or-hide menu would have to read
     * before drawing itself, which is what `data-col`'s absence and the
     * missing arrangement rows amounted to on the Blade page. `sortable` and
     * `sort.current` are the same facts the heading's `aria-sort` used to
     * restate visually.
     */
    public function test_the_name_column_sorts_but_cannot_be_moved_or_hidden(): void
    {
        $columns = $this->props(['view' => 'list', 'sort' => 'title'])['columns'];
        $title = $this->columnFor($columns, 'title');

        $this->assertTrue($title['sortable']);
        $this->assertSame('asc', $title['sort']['current']);
        $this->assertTrue($title['locked'], 'the name column must refuse a move or a hide, not merely decline to offer one.');

        // Every OTHER column is unlocked — the name column is the one
        // heading in the plan that cannot be moved or hidden, not the rule.
        foreach ($columns as $column) {
            if ($column['key'] === 'title') {
                continue;
            }

            $this->assertFalse($column['locked'], "the {$column['key']} column must not be locked like the name column.");
        }
    }

    public function test_the_name_column_orders_the_rows_alphabetically(): void
    {
        // ⚠️ DESCENDING, on purpose. These three were created in alphabetical
        // order, so `title` ascending is indistinguishable from the arranged
        // order — a test that asked for it would pass with the comparator wired
        // to nothing at all, which is the trap this whole file is arranged
        // around.
        $this->assertOrder(
            ['Charlie task', 'Bravo task', 'Alpha task'],
            $this->props(['view' => 'list', 'sort' => 'title:desc'])
        );
    }

    /**
     * ⚠️ PRESSING THE COLUMN ALREADY IN FORCE PUTS IT BACK. `column.sort
     * .clearHref` is that press, present only while `isSorted` —
     * `MineScreen::columns()`'s own `$entry()` closure — and this measures
     * where it actually points: `?view=list&reset=1`, not the bare view the
     * Blade page answered with. Whatever the exact spelling, the load-bearing
     * fact this test pins is that a way BACK exists at all, and that the
     * column reports itself sorted while it is offered.
     */
    public function test_pressing_the_sorted_heading_returns_to_the_arranged_order(): void
    {
        $props = $this->props(['view' => 'list', 'sort' => 'due']);
        $due = $this->columnFor($props['columns'], 'due');

        $this->assertSame('asc', $due['sort']['current']);
        $this->assertNotNull($due['sort']['clearHref'], 'a sorted column must offer a way back to the arranged order.');
        $this->assertSame('/spaces/' . $this->spaceId . '?view=list&reset=1', $due['sort']['clearHref']);
    }

    /**
     * A typo in a shared URL must land on a valid order, exactly as a nonsense
     * filter widens rather than empties.
     */
    public function test_a_nonsense_order_is_no_order_at_all(): void
    {
        $this->assertOrder(
            ['Alpha task', 'Bravo task', 'Charlie task'],
            $this->props(['sort' => 'sideways'])
        );
    }

    /**
     * The two are separate controls answering separate questions, and the URL
     * has to carry both at once.
     */
    public function test_an_order_and_a_filter_apply_together(): void
    {
        $titles = array_column($this->props(['sort' => 'due', 'assignee' => 'none'])['tasks'], 'title');

        $this->assertContains('Bravo task', $titles);
        $this->assertNotContains('Alpha task', $titles);
    }

    // --------------------------------------------------- what the order costs

    /**
     * ⚠️ RE-PREMISED. `is-draggable`/`window.TASKS_MANUAL_ORDER` were Blade's
     * own DOM/global rendering of one fact: `BoardHost.tsx:955-956`'s
     * `isManualOrder = page.sort.sorts.length === 0` — read off `TaskSort
     * ::isManual()`'s own body verbatim, never a `key === 'manual'` string
     * check — ANDed with the board being grouped by section
     * (`mayDragCards = isManualOrder && isSectionGrouping`,
     * `BoardHost.tsx:983`). Both wire facts are asserted, because the React
     * formula reads both: a sort applied under a NON-section grouping would
     * leave `sort.sorts` non-empty but the drag question moot, which is why
     * this pins `grouping.key` unchanged alongside it. The drawing
     * consequence itself — a card losing `is-draggable` — is covered by
     * `resources/js/web/app/mine/__tests__/BoardHost.test.tsx` and
     * `packages/ui/__tests__/app/mine/MineBoardView.test.tsx`.
     */
    public function test_a_sorted_board_cannot_be_dragged(): void
    {
        $manual = $this->props();
        $this->assertSame([], $manual['sort']['sorts'], 'an untouched board must report no sort stack at all.');
        $this->assertSame('section', $manual['grouping']['key']);

        $sorted = $this->props(['sort' => 'due']);
        $this->assertNotSame([], $sorted['sort']['sorts'], 'a sorted board must report a non-empty sort stack.');
        $this->assertSame('section', $sorted['grouping']['key'], 'the grouping must not have moved — only the sort did.');
    }

    /**
     * On a space page the two flags agree, because a space page IS one board.
     * `canEdit` is the single wire fact both `window.TASKS_CAN_EDIT` and
     * `window.TASKS_CAN_ARRANGE` restated on the Blade page — see this
     * class's own docblock precedent, and `MineCommonProps.canEdit`'s own
     * note that it is "the page-wide fallback" a board-level affordance
     * reads.
     */
    public function test_a_reader_who_may_not_edit_the_board_may_not_arrange_it_either(): void
    {
        $this->assertTrue($this->props()['canEdit']);

        $viewer = $this->admin('viewer', 'Viewer', ['module_tasks_view']);
        app(TaskSpaceService::class)->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->assertFalse($this->props([], $viewer)['canEdit']);
    }

    /**
     * ⚠️ THE SECTION HEADINGS KEEP THEIRS. Reordering the sections is a
     * different `position` on a different table, and sorting the tasks inside
     * them says nothing about the order of the headings. Structurally: the
     * section this test adds still comes back in `sections` while the tasks
     * are sorted, and the grouping stays `'section'` throughout — the two
     * wire facts a section heading's own drag affordance is built from,
     * independent of `sort`.
     */
    public function test_the_sections_can_still_be_reordered_while_the_tasks_are_sorted(): void
    {
        DB::table('sections')->insert([
            'space_id' => $this->spaceId,
            'name' => 'Doing',
        ]);

        $props = $this->props(['view' => 'list', 'sort' => 'due']);

        $this->assertNotSame([], $props['sort']['sorts'], 'the tasks must still be sorted for this to mean anything.');
        $this->assertSame('section', $props['grouping']['key'], 'the section headings only stay arrangeable while grouping is by section.');
        $this->assertContains('Doing', array_column($props['sections'], 'name'), 'the new section must still be drawn as a heading while the tasks are sorted.');
    }

    /**
     * ⚠️ `notices` IS THE WIRE HALF OF `tasks-sort-notice` —
     * `MineScreen::notices()` (`app/Services/Mine/MineScreen.php:991`) builds
     * the identical `__('app.sorted_no_drag', ['order' => …])` sentence this
     * used to search the rendered page for, and only while `!$sort
     * ->isManual()` — a control that vanishes without saying so reads as a
     * bug either way, on a DOM node or in a JSON array.
     */
    public function test_the_page_says_why_nothing_can_be_dragged(): void
    {
        $this->assertSame([], $this->props()['notices'], 'an unsorted board has nothing to explain.');

        $notices = $this->props(['sort' => 'due'])['notices'];
        $texts = array_column($notices, 'text');

        $this->assertContains(
            // Through __(), not a literal: the suite runs under APP_LOCALE=it.
            __('app.sorted_no_drag', ['order' => __('app.sort_due')]),
            $texts
        );
    }

    /**
     * ⚠️ `data-menu-offers`'s `' place'` HALF IS `menuOffersPlace`, a value
     * `BoardHost.tsx:1565` computes and passes to `MineBoardView.tsx:145` as
     * `mayDragCards && page.canEdit` — never shipped as its own wire key. The
     * wire facts behind it are exactly the ones {@see
     * self::test_a_sorted_board_cannot_be_dragged()} already pins
     * (`sort.sorts`, `grouping.key`) plus `canEdit`; asserted again here
     * because this is a SEPARATE downstream consumer (the add-a-task menu,
     * not the card drag engine) reading the identical facts, covered by
     * `packages/ui/__tests__/app/mine/MineBoardView.test.tsx:156`
     * ("data-menu-offers is 'ranks' plus ' place' only when the caller says
     * cards may be manually reordered").
     */
    public function test_a_sorted_board_offers_no_slot_to_add_a_task_at(): void
    {
        $manual = $this->props();
        $this->assertSame([], $manual['sort']['sorts']);
        $this->assertSame('section', $manual['grouping']['key']);
        $this->assertTrue($manual['canEdit']);

        $sorted = $this->props(['sort' => 'due']);
        $this->assertNotSame([], $sorted['sort']['sorts'], 'a sorted board has nowhere for "add task at a place" to mean anything.');
    }

    /**
     * ⚠️ AND THE COLUMNS THEMSELVES ARE NOT THE CARDS. `mayMoveColumns`
     * (`BoardHost.tsx:967`, `page.canEdit && isSectionGrouping &&
     * !mineFiltersNarrow(page.filters)`) carries no `sort` term at all — a
     * column's place is the section's own order, so `?sort=` has nothing to
     * say about whether a heading may be dragged. This measures the three
     * wire facts the formula actually reads, before AND after a sort is
     * applied, to show none of them move.
     */
    public function test_the_column_grips_survive_a_sort(): void
    {
        $this->spacesService()->createSection(
            Space::findOrFail($this->spaceId),
            'Doing',
            (int) $this->owner->id
        );

        $unsorted = $this->props();
        $sorted = $this->props(['sort' => 'due']);

        foreach ([$unsorted, $sorted] as $props) {
            $this->assertTrue($props['canEdit']);
            $this->assertSame('section', $props['grouping']['key']);
            $this->assertFalse($this->filtersNarrow($props['filters']), 'this fixture applies no filter; the column grips must not depend on the sort either way.');
        }
    }

    /**
     * @return TaskSpaceService
     */
    private function spacesService(): TaskSpaceService
    {
        return new TaskSpaceService($this->access, new TaskNotifier($this->access));
    }

    // ------------------------------------------------------------ the linkage

    /**
     * ⚠️ THIS USED TO ASSERT THE OPPOSITE, and the reason it was right then and
     * is wrong now is worth keeping. A view link carried the order so that
     * switching view did not silently re-sort what was on screen — true, and
     * the cost of it was that the LIST's order re-sorted the calendar, because
     * one URL cannot hold four views' answers.
     *
     * Each view now keeps its own, remembered per reader per board, so a tab
     * carries only which view you want and the server answers the rest from
     * what you left there. Converted onto `tabs`, the same prop
     * `BoardPageReactTest::test_the_chrome_is_the_boards_own_and_is_pointed_at_this_board()`
     * walks — measured rather than guessed: a bare `/spaces/{id}?view=list`
     * with no `sort` anywhere in the switcher.
     */
    public function test_no_view_link_carries_the_order_any_more(): void
    {
        $props = $this->props(['sort' => 'priority']);
        $hrefs = $this->hrefsIn($props['tabs']);

        foreach (['list', 'calendar', 'timeline'] as $view) {
            $this->assertContains(
                '/spaces/' . $this->spaceId . '?view=' . $view,
                $hrefs,
                "the {$view} link is not a bare view switch"
            );
        }

        foreach ($hrefs as $href) {
            $this->assertStringNotContainsString('sort=', $href, "the view switcher must carry no order: {$href}");
        }
    }

    /**
     * ⚠️ Clearing the FILTERS is not resetting the ORDER. Somebody pressing
     * Clear is saying "show me everything", not "put it back the way it was"
     * — `toolbarChrome.filtersClearHref` (`MineToolbarChrome`, built beside
     * `sortHref`/`groupHref` in `MineScreen::chrome()`) is exactly that
     * button, and it is measured to carry `sort=priority` forward while
     * dropping `assignee=none`.
     */
    public function test_clearing_the_filters_keeps_the_order(): void
    {
        $props = $this->props(['sort' => 'priority', 'assignee' => 'none']);

        $this->assertSame(
            '/spaces/' . $this->spaceId . '?sort=priority',
            $props['toolbarChrome']['filtersClearHref']
        );
    }

    /**
     * An untouched board keeps the URL it has always had: nothing to carry, so
     * nothing appears. Converted onto `sort.key`, `MineSort`'s own name for
     * "nothing chosen" (`props.ts`'s own docblock: "'manual'/'asc' when
     * `sorts` is empty") — never spelled out in a URL because {@see
     * self::test_no_view_link_carries_the_order_any_more()} already proves no
     * link carries a `sort=` at all off an untouched board.
     */
    public function test_the_default_order_appears_nowhere_in_a_url(): void
    {
        $props = $this->props();

        $this->assertSame('manual', $props['sort']['key']);

        foreach ($this->hrefsIn($props['tabs']) as $href) {
            $this->assertStringNotContainsString('sort=manual', $href);
        }
    }

    /**
     * ⚠️ THE CALENDAR DRAWS THE PICKER TOO, and it did not until 2026-08-21.
     * `toolbarChrome.sortRows` is common to all four views (unlike `columns`,
     * list/timeline only) — one row per entry on the sort stack, so a
     * calendar carrying `?sort=priority` must show exactly one, keyed
     * `priority`. `sort.key` restates the same fact the hidden field used to
     * carry across a step onto the calendar and back.
     */
    public function test_the_calendar_draws_the_picker_and_keeps_the_order(): void
    {
        $props = $this->props(['view' => 'calendar', 'sort' => 'priority']);

        $this->assertCount(1, $props['toolbarChrome']['sortRows'], 'the calendar must draw the sort picker with the reader\'s own order in it.');
        $this->assertSame('priority', $props['toolbarChrome']['sortRows'][0]['key']);
        $this->assertSame('priority', $props['sort']['key']);
    }

    // ---------------------------------------------------------------- helpers

    /**
     * ⚠️ THE id LIST, IN ORDER — never `strpos()` of two titles in the raw
     * response. A `strpos` pair comparison over the embedded props JSON would
     * happily pass for a completely unordered render, which is the whole
     * reason this file exists; this instead reads `tasks` — an ordered array
     * — and asserts its rows come out in exactly the titles given.
     *
     * @param array<int, string> $titles
     * @param array<string, mixed> $props
     * @return void
     */
    private function assertOrder(array $titles, array $props): void
    {
        $drawn = array_column($props['tasks'], 'title');

        $this->assertSame($titles, $drawn, 'drawn as: ' . implode(', ', $drawn));
    }

    /**
     * @param array<int, array<string, mixed>> $columns
     * @param string $key
     * @return array<string, mixed>
     */
    private function columnFor(array $columns, string $key): array
    {
        foreach ($columns as $column) {
            if ($column['key'] === $key) {
                return $column;
            }
        }

        $this->fail("no {$key} column in the plan.");
    }

    /**
     * Every `href` string nested anywhere inside a chrome node — the same
     * `array_walk_recursive` idiom `BoardPageReactTest` uses to collect
     * `tabs`' own hrefs.
     *
     * @param mixed $node
     * @return array<int, string>
     */
    private function hrefsIn($node): array
    {
        $hrefs = [];

        array_walk_recursive($node, static function ($value, $key) use (&$hrefs): void {
            if ($key === 'href' && is_string($value)) {
                $hrefs[] = $value;
            }
        });

        return $hrefs;
    }

    /**
     * `BoardHost.tsx`'s own `mineFiltersNarrow()`, ported for a fixture that
     * never narrows: every field null/false but `fieldIds`, which is `[]`.
     *
     * @param array<string, mixed> $filters
     * @return bool
     */
    private function filtersNarrow(array $filters): bool
    {
        foreach (['assignee', 'creator', 'priority', 'label', 'due', 'created', 'modified', 'completed', 'space', 'workspace', 'field', 'search'] as $key) {
            if (($filters[$key] ?? null) !== null) {
                return true;
            }
        }

        return (bool) ($filters['hideDone'] ?? false);
    }

    /**
     * @param array<string, string> $query
     * @param User|null $as
     * @return array<string, mixed>
     */
    private function props(array $query = [], ?User $as = null): array
    {
        return $this->page($query, $as)->inertiaProps();
    }

    /**
     * @param array<string, string> $query
     * @param User|null $as
     * @return \Illuminate\Testing\TestResponse
     */
    private function page(array $query = [], ?User $as = null): \Illuminate\Testing\TestResponse
    {
        $url = '/spaces/' . $this->spaceId . ($query === [] ? '' : '?' . http_build_query($query));

        return $this->actingAs($as ?? $this->owner)->get($url)->assertOk();
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $handle
     * @param string $fullName
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $handle, string $fullName, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $handle,
            'email' => $handle . '@example.test',
            'full_name' => $fullName,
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
