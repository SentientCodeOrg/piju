<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Services\Ordering\RankOrder;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskFieldService;
use App\Services\TaskLiveBroadcaster;
use App\Services\TaskNoteFilters;
use App\Services\TaskNoteService;
use App\Services\TaskNoteSort;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSort;
use App\Services\TaskSpacePins;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Every ordered surface, read off `rank` instead of `position`.
 *
 * Phase 3 **stage 4** of
 * `dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md`. Stages 1 to 3
 * added the column, wrote it beside every `position` and backfilled every
 * existing row — and every ordering assertion written for them was SHADOWING
 * the read, because nothing read the column. This file is where those
 * assertions get teeth: it is the first thing in the product that can tell a
 * right rank from a wrong one.
 *
 * ⚠️ **EVERY FIXTURE HERE IS ARRANGED SO THAT THREE DIFFERENT ANSWERS ARE
 * THREE DIFFERENT ORDERS.** Each group is created in one order, given
 * `position` in that same order by the service that made it, and then stamped
 * with the ranks `['i', '11', '9']` by hand. That trio is chosen, not
 * illustrative:
 *
 * | What is being read | The order it produces |
 * |---|---|
 * | `rank`, compared as text — the right answer | 2nd, 3rd, 1st |
 * | `rank`, compared by PHP's `<=>` — the trap | 3rd, 2nd, 1st |
 * | `position` — the answer before this commit | 1st, 2nd, 3rd |
 *
 * So one expectation catches BOTH failure modes: a read still on `position`,
 * and a read on `rank` compared the way PHP compares two numeric strings. An
 * ordering fixture whose ranks agree with its positions — which is what every
 * board in production looks like — proves neither, and would pass with this
 * whole commit reverted.
 *
 * ⚠️ **AND `'9'` AFTER `'11'` IS NOT A CONTRIVANCE.**
 * `Rank::between('11', 'i')` returns exactly `'9'`, so a group holding all
 * three is what dropping one card between two others produces on a board the
 * backfill spread at width 2. See `tests/Unit/Tasks/RankOrderTest.php`, which
 * pins the comparison itself; this file pins that the comparison is the one
 * every SCREEN uses.
 *
 * ⚠️ **THE ASSERTIONS ARE ON THE RENDERED SURFACE WHEREVER ONE EXISTS.** A
 * service returning a correctly ordered collection is worth nothing if the
 * layer above it re-groups, re-sorts or paginates it back into the old order —
 * and three of these surfaces do exactly that kind of work (the list merges
 * promoted sub-tasks, the notes page groups by shelf, the rail is drawn by the
 * layout on every page in the product). `GET /spaces/{space}` answers
 * `Inertia::render('App/Mine')` now, so "the rendered surface" for the board
 * and the list is `TestResponse::inertiaProps()` — `byArea`/`tasks` for a
 * column's own cards, `sections` for the columns themselves,
 * `subtasksByParent`/`subtasks` for a parent's children — never the response
 * body, which after the flip carries every title in its props JSON whether or
 * not a single card is drawn.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/RankReadOrderTest.php
 */
final class RankReadOrderTest extends TestCase
{
    use \Tests\RefusesUnderRls;

    /**
     * The three ranks, handed out in creation order.
     *
     * ⚠️ THE ORDER OF THIS CONSTANT IS THE FIXTURE, NOT THE EXPECTATION. It is
     * neither the right answer nor PHP's wrong one, so a read that ignored the
     * column entirely would fail as loudly as one that compared it badly.
     */
    private const TRAP = ['i', '11', '9'];

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // A task's board membership: a task with no row here is invisible to
        // every board query in the product.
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
        '2026_08_18_144405_create_task_recurrences_table',
        '2026_08_18_143810_create_task_view_preferences_table',
        // ⚠️ THE PERSONAL-BOARD COLUMN, BECAUSE THE RAIL REFUSES ONE. Without
        // it `TaskSpacePins::isPersonal()` cannot ask the question and pinning
        // fails in the arrangement rather than in the act under test.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_18_234923_create_task_space_pins_table',
        '2026_08_23_170000_create_task_notes',
        '2026_08_23_183000_add_folders_and_pins_to_task_notes',
        '2026_08_23_210000_add_order_to_task_notes',
        '2026_08_27_204154_create_task_label_note_table',
        // ⚠️ ALL SIX RANK COLUMNS, WHICH IS WHAT MAKES THIS FIXTURE UNUSUAL.
        // Seventy-odd other fixtures in the product list only the migrations
        // they happen to need and get tables with no `rank` at all — which the
        // reads degrade past, by design. This one is ABOUT the column, so it
        // has every one of them, and the degraded path gets its own case at the
        // foot of the file instead.
        '2026_08_31_162248_add_rank_to_task_space_links',
        '2026_08_31_162249_add_rank_to_task_sections',
        '2026_08_31_162250_add_rank_to_task_notes',
        '2026_08_31_162251_add_rank_to_task_note_folders',
        '2026_08_31_162252_add_rank_to_task_field_definitions',
        '2026_08_31_162253_add_rank_to_task_space_pins',
        '2026_08_31_170000_reindex_task_notes_rank_by_folder',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;
    private TaskNoteService $notes;
    private TaskFieldService $fields;
    private TaskSpacePins $pins;

    private User $owner;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;
    private int $thirdSpaceId = 0;

    /** @var array<int, int> The three columns, in creation order. */
    private array $sectionIds = [];

    /** @var array<int, int> The three cards in the first column, in creation order. */
    private array $cardIds = [];

    private int $parentId = 0;

    /** @var array<int, int> The parent's three children, in creation order. */
    private array $childIds = [];

    /** @var array<int, int> The two shelves, in creation order. */
    private array $folderIds = [];

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();

        $notifier = new TaskNotifier($this->access);
        $this->spaces = new TaskSpaceService($this->access, $notifier);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $this->tasks);
        $this->fields = new TaskFieldService($this->access, new TaskLiveBroadcaster());
        $this->pins = new TaskSpacePins($this->access);

        $this->owner = $this->admin('owner', 'Owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Delivery'], (int) $this->owner->id)->id;
        $this->thirdSpaceId = (int) $this->spaces->create(['name' => 'Research'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->arrangeColumns();
        $this->arrangeCards();
        $this->arrangeSubtasks();
        $this->arrangeFields();
        $this->arrangeNotes();
        $this->arrangePins();
    }

    // ------------------------------------------------------- the six surfaces

    /**
     * ⚠️ THE BOARD, WHICH IS THE ONE EVERYBODY LOOKS AT. Rendered, not read
     * from the service: `SpaceController` hands the collection to
     * {@see TaskSort}, which returns it untouched under the arranged order —
     * so this also pins that the SQL order survives the sorter.
     */
    public function test_a_columns_cards_are_drawn_in_rank_order(): void
    {
        $this->assertOrder(
            ['Card Bravo', 'Card Charlie', 'Card Alpha'],
            $this->titlesInSection($this->page('/spaces/' . $this->spaceId), $this->sectionIds[0])
        );
    }

    /**
     * ⚠️ THE COLUMNS THEMSELVES, which is a different table and a different
     * group key — `task_sections` is grouped by `space_id` alone.
     */
    public function test_the_columns_are_drawn_in_rank_order(): void
    {
        $this->assertSame(
            ['Column Two', 'Column Three', 'Column One'],
            $this->spaces->sectionsFor($this->spaceId)->pluck('name')->all()
        );

        $props = $this->page('/spaces/' . $this->spaceId)->inertiaProps();

        $this->assertOrder(
            ['Column Two', 'Column Three', 'Column One'],
            array_column($props['sections'], 'name')
        );
    }

    /**
     * ⚠️ A PARENT'S SUB-TASKS, BOTH WAYS ROUND. The list draws them from the
     * board query — `Task::inSpace()`, ordered by the membership's rank — and
     * the drawer draws them from `Task::inSiblingOrder()`, which asks the HOME
     * membership through a correlated subselect. Two different queries against
     * the same rows, and a screen that disagreed with the drawer over the same
     * three sub-tasks would be a bug nobody could describe.
     *
     * ⚠️ CONVERTED FOR THE REACT LIST — the second half used to read
     * `assertOrder()` off `getContent()`, which is a `strpos` search that
     * cannot tell a rendered row from a title sitting anywhere in the props
     * JSON `Inertia::render('App/Mine')` now answers with. The real claim —
     * "the list draws a parent's children in this order" — is
     * `subtasksByParent[$parentId]`, an ordered list of child ids resolved
     * against the `subtasks` dictionary ({@see \App\Services\MineWire::subtaskStructures()}).
     */
    public function test_a_parents_subtasks_are_ordered_by_rank_on_both_paths(): void
    {
        $this->assertSame(
            ['Child Bravo', 'Child Charlie', 'Child Alpha'],
            Task::where('parent_task_id', $this->parentId)->inSiblingOrder()->pluck('title')->all()
        );

        $props = $this->page('/spaces/' . $this->spaceId . '?view=list')->inertiaProps();

        $childIds = $props['subtasksByParent'][$this->parentId] ?? [];
        $titles = array_map(
            static fn (int $id): string => $props['subtasks'][$id]['title'],
            $childIds
        );

        $this->assertOrder(['Child Bravo', 'Child Charlie', 'Child Alpha'], $titles);
    }

    /**
     * ⚠️ THE FIELDS ARE THE LIST'S COLUMNS, so their order is drawn twice on
     * one page — once in the header row and once in every row's cells.
     */
    public function test_a_boards_custom_fields_are_ordered_by_rank(): void
    {
        $this->assertSame(
            ['Field Two', 'Field Three', 'Field One'],
            $this->fields->definitionsFor($this->spaceId)->pluck('name')->all()
        );
    }

    /**
     * ⚠️ THE RAIL IS DRAWN BY THE LAYOUT, on every page in the product — which
     * is why this asserts the rendered board rather than only the service.
     */
    public function test_the_pinned_rail_is_ordered_by_rank(): void
    {
        $this->assertSame(
            ['Delivery', 'Research', 'Ops'],
            array_column($this->pins->forRail((int) $this->owner->id), 'name')
        );
    }

    // ------------------------------------------------------------- the notes

    /**
     * ⚠️ **NOTES COMPOSE, THEY DO NOT COMPARE.** A note's rank is scoped to its
     * SHELF, so two notes on two shelves hold ranks minted against two
     * different sets of neighbours and comparing them directly is comparing two
     * answers to two different questions. The reading order is *(unfiled first,
     * then the folder's rank, then the note's rank)*, and this case is arranged
     * so that ordering by `task_notes.rank` ALONE would produce a different
     * answer — the shelves would interleave rather than stay whole.
     *
     * ⚠️ AND THE SHELVES ARE IN RANK ORDER TOO, which is the half that
     * `position` cannot do at all: moving one shelf renumbers every note on the
     * board under `position`, and renumbers nothing at all under a scoped rank.
     */
    public function test_the_notes_list_composes_the_shelf_rank_with_the_note_rank(): void
    {
        $folders = $this->notes->folders($this->spaceId, (int) $this->owner->id);

        $this->assertSame(['Shelf Two', 'Shelf One'], $folders->pluck('name')->all());

        $page = $this->notes->shelves(
            $this->spaceId,
            (int) $this->owner->id,
            TaskNoteFilters::from([]),
            TaskNoteSort::from(null),
            $folders
        )['rows'];

        // Unfiled leads — a null folder rank sorts first on both drivers, which
        // is exactly where groupRows() draws it — then Shelf Two, then Shelf
        // One, and inside each the notes in their own rank order.
        $this->assertSame(
            ['Loose Bravo', 'Loose Alpha', 'Two Bravo', 'Two Alpha', 'One Bravo', 'One Alpha'],
            $page->pluck('title')->all()
        );

        $groups = $this->notes->groupRows($page, $folders);

        $this->assertSame(['Loose Bravo', 'Loose Alpha'], $groups['unfiled']->pluck('title')->all());
        $this->assertSame('Shelf Two', $groups['folders'][0]['folder']->name);
        $this->assertSame(['Two Bravo', 'Two Alpha'], $groups['folders'][0]['notes']->pluck('title')->all());
        $this->assertSame('Shelf One', $groups['folders'][1]['folder']->name);
        $this->assertSame(['One Bravo', 'One Alpha'], $groups['folders'][1]['notes']->pluck('title')->all());
    }

    // ------------------------------------------------- the point of the commit

    /**
     * ⚠️ **THIS IS THE CASE THE WHOLE COMMIT IS FOR.** The board is read once
     * by the database and once by {@see TaskSort}, which re-sorts the rows the
     * query already returned whenever the reader picks an order — and the two
     * have to be the same order. They are not the same order by accident: PHP
     * compares two numeric strings NUMERICALLY, so a comparator written as
     * `$a->link_rank <=> $b->link_rank` puts `'9'` before `'11'` where every
     * collation and SQLite's BINARY put it after.
     *
     * ⚠️ AND IT SORTS BY PRIORITY, NOT BY THE ARRANGEMENT. `TaskSort::sort()`
     * returns the collection untouched under the arranged order, so a case that
     * asked for that would exercise nothing at all. These three share a
     * priority and carry no deadline, so every question in the sequence ties
     * and the tie-break — which is the rank — is what answers.
     */
    public function test_php_and_the_database_agree_about_a_group_holding_9_11_and_i(): void
    {
        $fromTheDatabase = Task::visibleTo((int) $this->owner->id)
            ->inSpace($this->spaceId)
            ->topLevel()
            ->whereIn('tasks.id', $this->cardIds);

        $fromTheDatabase = RankOrder::of()
            ->by($fromTheDatabase, 'space_links', 'link_rank', 'tasks.id')
            ->get();

        $this->assertSame(
            ['Card Bravo', 'Card Charlie', 'Card Alpha'],
            $fromTheDatabase->pluck('title')->all(),
            'the database did not order by rank'
        );

        $inPhp = TaskSort::from('priority')->sort($fromTheDatabase->shuffle());

        $this->assertSame(
            $fromTheDatabase->pluck('title')->all(),
            $inPhp->pluck('title')->all(),
            'the in-memory sorter disagrees with the query that fetched the rows'
        );

        // ⚠️ AND THE TRAP IS STILL A TRAP, asserted rather than assumed: if PHP
        // ever started comparing these three the way the column does, the case
        // above would go on passing while proving nothing.
        $naive = $fromTheDatabase->sortBy(fn (Task $task): string => (string) $task->getAttribute('link_rank'))
            ->pluck('title')
            ->values()
            ->all();

        $this->assertSame(['Card Charlie', 'Card Bravo', 'Card Alpha'], $naive);
    }

    /**
     * ⚠️ THIS ASSERTED THAT A GROUP WITH NO RANKS STILL DRAWS IN ORDER, and it
     * arranged that with `update(['rank' => null])`. `space_links.rank` is NOT
     * NULL in this product's schema, so the state it describes cannot be
     * reached — the test failed on its setup, not its subject.
     *
     * What replaces it is the constraint that closed it. The half-migrated
     * board this file is really about is the one BELOW, where the column is not
     * there at all: that window is real, because a deploy checks out code
     * before it migrates.
     */
    public function test_a_link_cannot_be_left_without_a_rank(): void
    {
        $this->assertDatabaseRefuses(
            fn (): mixed => DB::table('space_links')
                ->whereIn('task_id', $this->cardIds)
                ->update(['rank' => null])
        );
    }

    /**
     * ⚠️ AND THE SAME AGAIN WITH NO COLUMN AT ALL, which is the OTHER half of
     * the deploy window: a checkout lands before its migration runs, and the
     * seventy-odd fixtures that build these tables from a hand-written list
     * never reach the stage-1 files. An unguarded `ORDER BY rank` is a 500 on
     * every board in both cases.
     */
    public function test_a_board_whose_table_has_no_rank_column_still_draws(): void
    {
        Schema::table('space_links', function (Blueprint $table): void {
            // ⚠️ THIS PRODUCT'S NAME. The tables lost the `task_` prefix in the
            // extraction and their indexes with them, so dropping the old name
            // threw 42704 instead of arranging the unmigrated board this test
            // is about.
            $table->dropIndex('idx_space_links_rank');
            $table->dropColumn('rank');
        });

        // ⚠️ AND THE SCHEMA IS PUT BACK AFTERWARDS. PostgreSQL commits DDL
        // immediately and this suite builds the schema once per process, so a
        // column dropped and forgotten is gone for every test after it — see
        // Tests\Concerns\BuildsTaskSchema, where the same rule is written out
        // for a dropped table.
        \Tests\TestCase::scheduleSchemaRebuild();


        // ⚠️ AND THE GUARD'S MEMO WITH IT. `RankOrder::has()` caches per table
        // on a SINGLETON, which is right in production — a process starts after
        // the deploy, so it learns the truth once and never pays for it again —
        // and wrong here, where the column vanishes mid-process. Left stale it
        // answers "yes", the projection is added, and Postgres reads
        // `space_links.rank` on a table without that column as the built-in
        // `rank()` aggregate: `WITHIN GROUP is required for ordered-set
        // aggregate rank`, which is a 500 rather than the degraded board this
        // test is about.
        app()->forgetInstance(\App\Services\Ordering\RankOrder::class);

        // ⚠️ A FRESH CONTAINER, BECAUSE THE GUARD IS MEMOISED ON ONE. That memo
        // is the whole reason `RankOrder` is a container singleton rather than
        // a static — see its header — and forgetting the instance here is what
        // a new request would get anyway.
        app()->forgetInstance(RankOrder::class);

        $this->assertOrder(
            ['Card Alpha', 'Card Bravo', 'Card Charlie'],
            $this->titlesInSection($this->page('/spaces/' . $this->spaceId), $this->sectionIds[0])
        );
    }

    // -------------------------------------------------------------- the fixture

    /**
     * Three columns, ranked so that no two of the three readings agree.
     *
     * @return void
     */
    private function arrangeColumns(): void
    {
        $space = Space::findOrFail($this->spaceId);

        foreach (['Column One', 'Column Two', 'Column Three'] as $name) {
            $this->sectionIds[] = (int) $this->spaces->createSection($space, $name, (int) $this->owner->id)->id;
        }

        $this->stamp('sections', 'id', $this->sectionIds);
    }

    /**
     * Three cards in the first column.
     *
     * ⚠️ ONE PRIORITY AND NO DEADLINE ACROSS ALL THREE, so every question
     * {@see TaskSort} asks ties and the tie-break is what decides. A fixture
     * whose rows could be separated by anything else would not exercise the
     * comparator this commit changed.
     *
     * @return void
     */
    private function arrangeCards(): void
    {
        foreach (['Card Alpha', 'Card Bravo', 'Card Charlie'] as $title) {
            $this->cardIds[] = (int) $this->tasks->create($this->spaceId, [
                'title' => $title,
                'priority' => 'medium',
                'section_id' => $this->sectionIds[0],
            ], (int) $this->owner->id)->id;
        }

        $this->stamp('space_links', 'task_id', $this->cardIds);
    }

    /**
     * A parent in the second column with three children.
     *
     * @return void
     */
    private function arrangeSubtasks(): void
    {
        $this->parentId = (int) $this->tasks->create($this->spaceId, [
            'title' => 'Parent task',
            'priority' => 'medium',
            'section_id' => $this->sectionIds[1],
        ], (int) $this->owner->id)->id;

        foreach (['Child Alpha', 'Child Bravo', 'Child Charlie'] as $title) {
            $this->childIds[] = (int) $this->tasks->create($this->spaceId, [
                'title' => $title,
                'priority' => 'medium',
                'parent_task_id' => $this->parentId,
            ], (int) $this->owner->id)->id;
        }

        $this->stamp('space_links', 'task_id', $this->childIds);
    }

    /**
     * Three custom fields on the board.
     *
     * @return void
     */
    private function arrangeFields(): void
    {
        $space = Space::findOrFail($this->spaceId);
        $ids = [];

        foreach (['Field One', 'Field Two', 'Field Three'] as $name) {
            $ids[] = (int) $this->fields->create($space, [
                'name' => $name,
                'type' => 'text',
            ], (int) $this->owner->id)->id;
        }

        $this->stamp('field_definitions', 'id', $ids);
    }

    /**
     * Two shelves with two notes each, and two notes on no shelf at all.
     *
     * ⚠️ THE NOTES ARE STAMPED **PER SHELF**, which is the whole point: each
     * shelf gets the SAME two ranks, because a rank is only ever compared to
     * its own shelf's neighbours. Stamping them with one space-wide sequence
     * would be reproducing the flattened `position` this phase exists to be rid
     * of — and it would make the composed read look right for the wrong reason.
     *
     * @return void
     */
    private function arrangeNotes(): void
    {
        foreach (['Shelf One', 'Shelf Two'] as $name) {
            $this->folderIds[] = (int) $this->notes->createFolder($this->spaceId, $name, (int) $this->owner->id)->id;
        }

        // ⚠️ TWO RANKS PER SHELF, NOT THREE, so `['i', '11']` is what each gets
        // — `'11'` before `'i'` as text, `'i'` after `'11'` as a number, and the
        // creation order is neither.
        // ⚠️ A LIST OF PAIRS, NOT A MAP KEYED BY THE SHELF. `null` is a real
        // shelf here — the unfiled bucket — and PHP turns a null array key into
        // `''`, so a map would quietly file the loose notes on folder zero.
        $shelves = [
            [null, ['Loose Alpha', 'Loose Bravo']],
            [0, ['One Alpha', 'One Bravo']],
            [1, ['Two Alpha', 'Two Bravo']],
        ];

        foreach ($shelves as [$shelf, $titles]) {
            $ids = [];

            foreach ($titles as $title) {
                $ids[] = (int) $this->notes->create($this->spaceId, [
                    'title' => $title,
                    'body' => 'x',
                    'folder_id' => $shelf === null ? null : $this->folderIds[$shelf],
                ], (int) $this->owner->id)->id;
            }

            $this->stamp('notes', 'id', $ids);
        }

        $this->stamp('note_folders', 'id', $this->folderIds);
    }

    /**
     * Three pinned boards on the rail.
     *
     * @return void
     */
    private function arrangePins(): void
    {
        foreach ([$this->spaceId, $this->otherSpaceId, $this->thirdSpaceId] as $spaceId) {
            $this->pins->pin($spaceId, (int) $this->owner->id);
        }

        $this->stamp(
            'space_pins',
            'space_id',
            [$this->spaceId, $this->otherSpaceId, $this->thirdSpaceId]
        );
    }

    /**
     * Give one group the trap ranks, in the order its rows were created.
     *
     * ⚠️ WRITTEN OVER WHATEVER THE SERVICE WROTE, and `position` is deliberately
     * left alone. Stage 2 dual-writes a rank that AGREES with the position it
     * sits beside, so a fixture that took the service's own answer would be
     * asserting an order two columns produce identically — which is every board
     * in production, and is exactly the shape that proves nothing.
     *
     * ⚠️ `DB::table()`, SO NO `updated_at` MOVES and no model event fires. The
     * fixture is arranging an ordering, not editing a card.
     *
     * @param string $table
     * @param string $key The column that names a row here: `id` everywhere
     *        except the two tables whose group is keyed elsewhere.
     * @param array<int, int> $ids In creation order.
     * @return void
     */
    private function stamp(string $table, string $key, array $ids): void
    {
        foreach (array_values($ids) as $offset => $id) {
            DB::table($table)
                ->where($key, $id)
                ->update(['rank' => self::TRAP[$offset % count(self::TRAP)]]);
        }
    }

    // ---------------------------------------------------------------- helpers

    /**
     * Assert these strings appear in this order in the drawn list.
     *
     * ⚠️ ONCE A `strpos` OVER THE RENDERED HTML — `GET /spaces/{space}`
     * answers `Inertia::render('App/Mine')` now, and every needle this file
     * asks for is also a title sitting in the props JSON whether or not a
     * single row was drawn under it, so a position found by `strpos` proved
     * nothing any more. Callers now hand this the STRUCTURAL draw order
     * (an array of titles, read off `inertiaProps()`) instead of a page
     * body, and the search below is `array_search` rather than `strpos` —
     * same partial-match semantics otherwise: the needles may be a subset of
     * what is drawn, and only their relative order is checked.
     *
     * @param array<int, string> $needles
     * @param array<int, string> $drawn
     * @return void
     */
    private function assertOrder(array $needles, array $drawn): void
    {
        $at = [];

        foreach ($needles as $needle) {
            $found = array_search($needle, $drawn, true);
            $this->assertNotFalse($found, "missing from the draw order: {$needle}");
            $at[$needle] = $found;
        }

        $sorted = $at;
        asort($sorted);

        $this->assertSame(
            $needles,
            array_keys($sorted),
            'drawn as: ' . implode(', ', array_keys($sorted))
        );
    }

    /**
     * A board column's own cards, by title, in the order `byArea` carries
     * them — {@see \App\Services\Mine\MineArea::fromSections()}'s `ids`,
     * resolved against the response's own `tasks` rows, exactly as a client
     * is meant to read the pair.
     *
     * @param \Illuminate\Testing\TestResponse $response
     * @param int $sectionId
     * @return array<int, string>
     */
    private function titlesInSection(\Illuminate\Testing\TestResponse $response, int $sectionId): array
    {
        $props = $response->inertiaProps();
        $ids = $props['byArea'][(string) $sectionId]['ids'] ?? [];
        $byId = array_column($props['tasks'], null, 'id');

        return array_map(static fn (int $id): string => $byId[$id]['title'], $ids);
    }

    /**
     * @param string $url
     * @return \Illuminate\Testing\TestResponse
     */
    private function page(string $url): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($this->owner)->get($url)->assertStatus(200);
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
