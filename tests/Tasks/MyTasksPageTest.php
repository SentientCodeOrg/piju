<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\Admin\AdminAuthService;
use App\Services\MyTaskQuery;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Tasks\Concerns\BuildsTaskFieldSchema;
use Tests\TestCase;

/**
 * My tasks: the reader's own board, and the work other people put on their
 * plate.
 *
 * ⚠️ IT IS NO LONGER A SPACE. It used to render the personal board and nothing
 * else, which left a private list to copy things into beside a separate page
 * saying what was actually assigned to you. The set is the union now, and the
 * three scopes are three questions over it rather than a partition — a personal
 * task you assigned to yourself answers two of them.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/MyTasksPageTest.php
 */
final class MyTasksPageTest extends TestCase
{
    use BuildsTaskFieldSchema;

    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        // The personal space is half of what this page is, and it is a column
        // on task_spaces.
        '2026_08_18_203900_add_personal_admin_to_task_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // ⚠️ WITHOUT THIS THE RANK ASSERTIONS BELOW PASS FOR THE WRONG REASON.
        // `Task::rankOnBoard()` reads a projection that scopeWithPlaceOn() adds
        // only when the column EXISTS, so a fixture without it renders an empty
        // `data-rank` on every card — including the ones that do have a place —
        // and a test asking whether an OFF-BOARD card is empty would be asking
        // nothing at all.
        '2026_08_31_162248_add_rank_to_task_space_links',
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
        // ⚠️ THE PAIR, through the trait — the custom-field tables alone are
        // not enough to draw a field on this page. {@see BuildsTaskFieldSchema}.
        ...self::FIELD_MIGRATIONS,
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // ⚠️ THE CALENDAR ON THIS PAGE READS THEM ON EVERY RENDER. It draws
        // this reader's Google events beside their deadlines, and the query is
        // unconditional — a reader with no account attached simply matches no
        // rows. Without the tables the whole page is a 500, on every view.
        '2026_08_26_225447_create_task_google_calendar_tables',
        // ⚠️ AND THE SECOND CALENDAR SOURCE, for the same reason. The grid asks
        // both on every render — an account connected over OAuth, and the
        // addresses subscribed to by hand — and each query is unconditional, so
        // a reader with neither simply matches no rows. Without the tables the
        // whole page is a 500 on every view.
        '2026_08_27_113928_create_task_calendar_subscription_tables',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];
    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;

    private User $reader;
    private User $boss;
    private int $sharedId = 0;
    private int $viewOnlyId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->reader = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);
        $this->boss = $this->admin('boss', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        // A board somebody else runs, with the reader on it as an editor.
        $this->sharedId = (int) $this->spaces->create(['name' => 'Demo board'], (int) $this->boss->id)->id;
        $this->spaces->addMember(
            Space::find($this->sharedId),
            (int) $this->reader->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->boss->id
        );

        // And one they may only read.
        $this->viewOnlyId = (int) $this->spaces->create(['name' => 'Finance'], (int) $this->boss->id)->id;
        $this->spaces->addMember(
            Space::find($this->viewOnlyId),
            (int) $this->reader->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->boss->id
        );
        $this->access->flush();

        $personal = $this->spaces->personalFor((int) $this->reader->id);

        $this->tasks->create((int) $personal->id, ['title' => 'Buy the stamps'], (int) $this->reader->id);
        $this->tasks->create($this->sharedId, [
            'title' => 'Q4 appeal copy',
            'assigned_to' => (int) $this->reader->id,
        ], (int) $this->boss->id);
        $this->tasks->create($this->sharedId, [
            'title' => 'Somebody elses job',
            'assigned_to' => (int) $this->boss->id,
        ], (int) $this->boss->id);
        $this->tasks->create($this->viewOnlyId, [
            'title' => 'Reconcile the ledger',
            'assigned_to' => (int) $this->reader->id,
        ], (int) $this->boss->id);
    }

    /**
     * ⚠️ THE WHOLE POINT. One page, both halves.
     */
    public function test_it_shows_the_readers_own_work_and_what_is_assigned_to_them(): void
    {
        $html = $this->page();

        $this->assertStringContainsString('Buy the stamps', $html);
        $this->assertStringContainsString('Q4 appeal copy', $html);
        $this->assertStringContainsString('Reconcile the ledger', $html);
    }

    /**
     * ⚠️ THE GEAR OPENS THE DIALOG HERE TOO, and it was the one gear in the
     * product that still navigated: this page had no panel, so pressing it left
     * a board the reader had just filtered and scrolled and came back to a
     * fresh one. Both halves of the wiring are asserted because either alone is
     * a no-op — the id is what space-panel.js binds, the dialog is what it
     * shows — and neither is visible to any other test.
     *
     * ⚠️ AND THE HREF STAYS. It is the whole screen for a modified press and
     * for a reader whose JavaScript never ran, and `/mine/settings` rather than
     * `/{id}/settings` is what keeps the rail on My tasks.
     */
    public function test_the_gear_opens_the_settings_dialog_over_this_page(): void
    {
        $props = $this->props();

        // ⚠️ THE MARKUP IS GONE — `SpaceSettingsModal` opens client-side off
        // `mast.settings.href` (`Mine.tsx`'s `settingsHref` state, set by
        // `MineMastActions`' gear press) rather than a `uk-modal` UIkit panel
        // wired to an anchor id, so what a props-level test can still prove
        // is the fact that opening it can never get wrong: WHICH screen it
        // points at.
        $this->assertSame('mine', $props['mast']['kind'] ?? null);
        $this->assertSame(route('app.mine.settings'), $props['mast']['settings']['href'] ?? null);

        // ⚠️ AND THE WAY OUT OF IT IS `/mine/settings`, NEVER THE NUMERIC
        // BOARD PATH — the rail cannot tell the reader's own board from
        // anybody else's by the numeric id alone, so that path would walk a
        // reader out of My tasks while rendering the very same screen.
        $this->assertNotSame(
            '/spaces/' . $this->personalId() . '/settings',
            $props['mast']['settings']['href'] ?? null
        );
    }

    /**
     * ⚠️ AND NOTHING ELSE. A board the reader can open is not a board whose
     * every task belongs on their plate.
     */
    public function test_it_shows_nothing_that_is_neither(): void
    {
        $this->assertStringNotContainsString('Somebody elses job', $this->page());
    }

    /**
     * ⚠️ ASSIGNMENT IS NOT ACCESS. It can outlive the membership that allowed
     * it, and this page must not be the thing that keeps showing a task in a
     * space somebody has been removed from.
     */
    public function test_losing_the_space_takes_the_task_off_the_page(): void
    {
        $this->spaces->removeMember(
            Space::find($this->sharedId),
            (int) $this->reader->id,
            (int) $this->boss->id
        );
        $this->access->flush();
        AdminAuthService::clearCache();

        $this->assertStringNotContainsString('Q4 appeal copy', $this->page());
    }

    public function test_the_personal_scope_is_the_readers_own_board_only(): void
    {
        $html = $this->page(['scope' => MyTaskQuery::SCOPE_PERSONAL]);

        $this->assertStringContainsString('Buy the stamps', $html);
        $this->assertStringNotContainsString('Q4 appeal copy', $html);
    }

    /**
     * "Buy the stamps" is nobody's assignment, so it is absent — the scopes are
     * questions, not a partition of the same list.
     */
    public function test_the_assigned_scope_is_what_other_people_put_there(): void
    {
        $html = $this->page(['scope' => MyTaskQuery::SCOPE_ASSIGNED]);

        $this->assertStringContainsString('Q4 appeal copy', $html);
        $this->assertStringNotContainsString('Buy the stamps', $html);
    }

    /**
     * ⚠️ ITS TWIN, `test_a_card_from_another_board_sorts_last_rather_than_first`,
     * IS GONE FROM HERE. It asserted `data-position="Task::NO_PLACE"` — an int
     * sentinel on an attribute the views no longer render, keyed to a constant
     * the model no longer defines. The question it asked is the one below,
     * asked of the attribute that replaced it, and the answer the two give is
     * deliberately opposite: an int comparator had to put an unplaced row
     * somewhere and chose last; a rank comparator can decline to answer.
     */
    /**
     * ⚠️ AND THE RANK BESIDE IT SAYS NOTHING AT ALL, WHICH IS THE OPPOSITE
     * CHOICE AND THE RIGHT ONE. `NO_PLACE` exists because an int comparator has
     * to put an unplaced row somewhere and last was the answer that matched the
     * SQL. A rank is under no such obligation: resort.js compares a pair of
     * ranks only when it holds BOTH, so an off-board card can leave the
     * attribute empty and fall through to the position beside it.
     *
     * ⚠️ THE TEMPTING WRONG ANSWER IS AN EMPTY STRING THAT MEANS SOMETHING.
     * `""` sorts BEFORE every real rank, so a sentinel-shaped rank would put
     * every foreign card at the TOP of the board — the same bug as the old
     * `data-position="0"` above, arrived at from the other direction. It is
     * empty here because the comparator refuses to read it, not because empty
     * is where those rows belong.
     *
     * @return void
     */
    public function test_a_card_from_another_board_carries_no_rank_rather_than_a_sentinel(): void
    {
        $props = $this->props(['view' => 'board']);

        // ⚠️ `rank` IS OMITTED, NEVER AN EMPTY-STRING SENTINEL — `props.ts`'s
        // own rule for `MineTaskRow.rank`: "Absent means no rank." The Blade
        // page's `data-rank=""` was the same fact spelled as an empty
        // attribute; the wire spells it as a missing key.
        $elsewhere = $this->rowFor($props, 'Q4 appeal copy');
        $this->assertArrayNotHasKey(
            'rank',
            $elsewhere,
            'a card with no place on this board invented a rank for itself'
        );

        // ⚠️ AND THE OTHER HALF, WITHOUT WHICH THE FIRST PROVES NOTHING. If
        // the fixture lacked the rank column every row would omit the key and
        // the assertion above would pass for a reason that has nothing to do
        // with being off-board. This is what makes the pair a distinction
        // rather than a constant.
        $own = $this->rowFor($props, 'Buy the stamps');
        $this->assertArrayHasKey(
            'rank',
            $own,
            'a card WITH a place on this board carried no rank, so the test above is vacuous'
        );
        $this->assertMatchesRegularExpression('/^[0-9a-z]+$/', $own['rank']);
    }

    public function test_a_scope_that_is_not_one_is_ignored_rather_than_fatal(): void
    {
        foreach (['everything', '', 'ALL'] as $raw) {
            $this->assertSame(MyTaskQuery::SCOPE_ALL, MyTaskQuery::scopeFrom($raw));
        }

        $this->assertStringContainsString('Buy the stamps', $this->page(['scope' => 'nonsense']));
    }

    /**
     * ⚠️ FOUR VIEWS, ONE SET. Each one groups by section id, and this page
     * hands them tasks from boards whose sections it has never heard of — a
     * missing variable or a dropped group here is a 500 or a silently shorter
     * page, and neither says anything on its way past.
     */
    public function test_every_view_draws_both_halves(): void
    {
        foreach (['board', 'list', 'calendar', 'timeline'] as $view) {
            $html = $this->page(['view' => $view]);

            $this->assertStringContainsString('Buy the stamps', $html, "the {$view} lost the reader's own work");
            $this->assertStringContainsString('Q4 appeal copy', $html, "the {$view} lost what is assigned to them");
        }
    }

    /**
     * ⚠️ THE ASSIGNED COLUMN IS NOT A DROP TARGET. A card dragged out of it and
     * into a section would be somebody else's task moved into a private space,
     * so the column carries no `.tasks-dropzone` and board-dnd.js excludes its
     * cards by selector.
     */
    public function test_the_assigned_column_cannot_be_dragged_into(): void
    {
        $props = $this->props();

        // ⚠️ THE ASSIGNED COLUMN IS `assignedGroup`, STRUCTURALLY — never a
        // `byArea` lane at all. `BoardHost.tsx` only wires `byArea`'s lanes
        // into drag-and-drop (`MineBoardAssigned` — the type `assignedGroup`
        // becomes — carries no `column`/`hideKey`, the fields a drop target
        // is built from); a card cannot be dragged INTO a structure the drag
        // engine never reaches.
        $assignedTitles = array_column($props['assignedGroup']['tasks'] ?? [], 'title');
        $this->assertContains('Q4 appeal copy', $assignedTitles, 'The slice missed the column.');

        $assignedIds = array_column($props['assignedGroup']['tasks'] ?? [], 'id');
        $laneIds = $this->laneIdsFlat($props);

        // ⚠️ NON-VACUITY GUARD — `assertSame([], array_intersect(...))`
        // passes for free if `byArea` is empty, which is not what this test
        // is about. 'Buy the stamps' is the reader's own personal-board task
        // from setUp(), seeded onto a real board lane, so this proves the
        // board actually populated `byArea` before the negative check above
        // is allowed to mean anything.
        $this->assertContains(
            (int) $this->rowFor($props, 'Buy the stamps')['id'],
            $laneIds,
            'the board fixture seeded no lane at all — the check above proves nothing.'
        );

        $this->assertSame(
            [],
            array_values(array_intersect($assignedIds, $laneIds)),
            'The assigned column is a drop target.'
        );
    }

    /**
     * ⚠️ NOTHING IN THIS COLUMN OFFERS TO BE DRAGGED, editable or not, and that
     * is a rule that has changed. board-dnd.js excludes the assigned column
     * from `itemSelector` by name — a card dragged out of it would move
     * somebody else's task into the reader's private space — so these cards
     * have never been movable, and the grip they used to carry was an
     * affordance for a gesture no engine would start. It cost nothing while it
     * was a 14px glyph; it costs a `grab` cursor now that the card IS the
     * handle, which is the card claiming something the board refuses.
     *
     * ⚠️ AND THE PER-CARD EDIT RIGHT IS STILL THE THING THAT DIFFERS, which is
     * what stops this passing vacuously: one of these two comes off a board the
     * reader edits and the other off one they only read.
     */
    public function test_no_card_in_the_assigned_column_offers_a_drag(): void
    {
        $props = $this->props();

        $editable = $this->rowFor($props, 'Q4 appeal copy');
        $readOnly = $this->rowFor($props, 'Reconcile the ledger');

        // Neither is part of any draggable board lane — see
        // test_the_assigned_column_cannot_be_dragged_into()'s own note:
        // `assignedGroup` never enters `byArea`, which is the only structure
        // `BoardHost.tsx` wires into drag-and-drop.
        $laneIds = $this->laneIdsFlat($props);
        // ⚠️ NON-VACUITY GUARD — see
        // test_the_assigned_column_cannot_be_dragged_into()'s own note: both
        // checks below pass for free if `byArea` came back empty.
        $this->assertContains(
            (int) $this->rowFor($props, 'Buy the stamps')['id'],
            $laneIds,
            'the board fixture seeded no lane at all — the checks below prove nothing.'
        );
        $this->assertNotContains((int) $editable['id'], $laneIds, 'the editable row is a drop target.');
        $this->assertNotContains((int) $readOnly['id'], $laneIds, 'the read-only row is a drop target.');

        // The two cards really are what this test says they are — `canEdit`
        // is omitted on false, so its bare presence/absence is the answer.
        $this->assertTrue($editable['canEdit'] ?? false, 'the editable row lost its per-row edit answer.');
        $this->assertArrayNotHasKey('canEdit', $readOnly, 'the read-only row wrongly carries an edit right.');
    }

    /**
     * ⚠️ THE READER'S OWN SUB-TASKS EXISTED AND NO SCREEN COULD SHOW THEM.
     * MyTaskQuery fetches the personal board `whereNull('parent_task_id')` —
     * a sub-task of yours drawn as a card beside its parent would be the same
     * work counted twice — so until the list learned to nest, the only way to
     * see what was under one of your own tasks was to open it.
     */
    public function test_the_list_folds_the_readers_own_sub_tasks_under_their_parent(): void
    {
        $parent = $this->tasks->create(
            (int) $this->spaces->personalFor((int) $this->reader->id)->id,
            ['title' => 'Plan the gala'],
            (int) $this->reader->id
        );
        $child = $this->tasks->create(
            (int) $this->spaces->personalFor((int) $this->reader->id)->id,
            ['title' => 'Book the venue', 'parent_task_id' => (int) $parent->id],
            (int) $this->reader->id
        );

        $props = $this->props(['view' => 'list']);

        // The caret in front of the parent, and the branch it opens —
        // `subtasksByParent[parentId]` id-referencing `subtasks` is what
        // `data-disclose`/`data-children-of` were built FROM.
        $this->assertArrayHasKey(
            (string) $parent->id,
            $props['subtasksByParent'] ?? [],
            'a parent with a folded child carries no subtasksByParent entry at all.'
        );
        $this->assertContains(
            (int) $child->id,
            $props['subtasksByParent'][$parent->id],
            'the child is not folded under its parent.'
        );
        $this->assertSame(
            'Book the venue',
            $props['subtasks'][$child->id]['title'] ?? null,
            'the child has no row in the subtasks dictionary.'
        );
    }

    /**
     * ⚠️ A CHILD IS STILL A ROW THIS PAGE DRAWS, AND IT ANSWERS FIELDS LIKE
     * ANY OTHER. `MyTasksController::valuesAcrossSpaces()` used to fold only
     * the top-level ids in `$found`, so a sub-task drawn under its parent
     * showed a blank field cell and an edit that started from "" — the
     * answer was there in `field_values`, just never folded onto the id this
     * page ships. `MineWire::listProps()` used to throw it away a second
     * time regardless, narrowing `fieldValues` to `$kept` (top-level ids
     * only) instead of the full `$subtreeIds` the branch actually draws.
     */
    public function test_a_sub_task_carries_its_own_field_answer(): void
    {
        $mine = $this->statusOn($this->personalId());
        $answer = $mine->choices()[0];

        $parent = $this->tasks->create(
            $this->personalId(),
            ['title' => 'Plan the gala'],
            (int) $this->reader->id
        );
        $child = $this->tasks->create(
            $this->personalId(),
            ['title' => 'Book the venue', 'parent_task_id' => (int) $parent->id],
            (int) $this->reader->id
        );
        $this->fields()->setValue($child, (int) $mine->id, $answer, (int) $this->reader->id);

        $props = $this->props(['view' => 'list']);

        $this->assertSame(
            $answer,
            $props['fieldValues'][$child->id][$mine->id] ?? null,
            'the sub-task answered Status, but the row carries no answer on the wire.'
        );
    }

    /**
     * ⚠️ AND THE BRANCH SORTS BY IT TOO. `TaskSort::sortTree()` takes the same
     * `$fieldValues`/`$fieldTypes` `sort()` does — the controller used to call
     * it with neither, so a branch under `?sort=field.<id>` silently fell back
     * to the due/place tie-break for every child, agreeing with the top level
     * by accident on any fixture where that fallback happened to match.
     */
    public function test_the_branch_sorts_by_field_like_the_top_level_does(): void
    {
        $mine = $this->statusOn($this->personalId());
        $choices = $mine->choices();

        // A select sorts alphabetically ({@see \App\Services\TaskSort::compareField()}),
        // not by choice order — so the two answers are sorted here the same
        // way, rather than assumed from the template's own listing order.
        $ordered = [$choices[0], $choices[count($choices) - 1]];
        usort($ordered, 'strcmp');
        [$lower, $higher] = $ordered;

        $parent = $this->tasks->create(
            $this->personalId(),
            ['title' => 'Plan the gala'],
            (int) $this->reader->id
        );
        $early = $this->tasks->create(
            $this->personalId(),
            ['title' => 'Book the venue', 'parent_task_id' => (int) $parent->id],
            (int) $this->reader->id
        );
        $late = $this->tasks->create(
            $this->personalId(),
            ['title' => 'Pick the date', 'parent_task_id' => (int) $parent->id],
            (int) $this->reader->id
        );

        // The field order and the creation order disagree, so a fallback to
        // due/place (both unset — a tie) settles on creation order and would
        // pass this assertion for the wrong reason if it were not reversed.
        $this->fields()->setValue($late, (int) $mine->id, $lower, (int) $this->reader->id);
        $this->fields()->setValue($early, (int) $mine->id, $higher, (int) $this->reader->id);

        $props = $this->props(['view' => 'list', 'sort' => \App\Services\TaskSort::fieldKey((int) $mine->id)]);

        $this->assertSame(
            [(int) $late->id, (int) $early->id],
            $props['subtasksByParent'][$parent->id] ?? [],
            'the branch did not sort by the field.'
        );
    }

    /**
     * ⚠️ AND THE PANEL'S FILTERS REACH INTO THE BRANCH. This page draws the
     * same list partial the board does and reads the same SpaceFilters, so
     * "hide completed" has to mean the same thing on both — a caret that opens
     * on the completed rows the reader just asked to be rid of is the control
     * failing in front of them. {@see \App\Services\SpaceFilters::keep()}.
     */
    public function test_the_list_narrows_the_branch_by_the_same_filters(): void
    {
        $personal = (int) $this->spaces->personalFor((int) $this->reader->id)->id;

        $parent = $this->tasks->create($personal, ['title' => 'Plan the gala'], (int) $this->reader->id);
        $book = $this->tasks->create(
            $personal,
            ['title' => 'Book the venue', 'parent_task_id' => (int) $parent->id],
            (int) $this->reader->id
        );
        $done = $this->tasks->create(
            $personal,
            ['title' => 'Pick the date', 'parent_task_id' => (int) $parent->id],
            (int) $this->reader->id
        );
        $this->tasks->complete($done, (int) $this->reader->id);

        // `done=show`: the list hides completed tasks by default (owner, 2026-10-12).
        $everything = $this->props(['view' => 'list', 'done' => 'show']);
        $everyChildIds = $everything['subtasksByParent'][$parent->id] ?? [];
        $this->assertContains((int) $book->id, $everyChildIds, 'Book the venue did not survive the unfiltered branch.');
        $this->assertContains((int) $done->id, $everyChildIds, 'Pick the date did not survive the unfiltered branch.');

        $open = $this->props(['view' => 'list', 'done' => 'hide']);
        $topIds = array_column($open['tasks'] ?? [], 'id');
        $this->assertContains((int) $parent->id, $topIds, 'Plan the gala was filtered out with its branch untouched.');

        $openChildIds = $open['subtasksByParent'][$parent->id] ?? [];
        $this->assertContains((int) $book->id, $openChildIds, 'Book the venue was filtered out though it is still open.');
        $this->assertNotContains((int) $done->id, $openChildIds, 'Pick the date survived a filter that hides completed work.');
    }

    /**
     * ⚠️ AND NOTHING MAY BE DRAWN TWICE. A sub-task assigned to the reader is
     * work in its own right and arrives here as a row of its own — but if its
     * parent is on the page as well, drawing both puts the same `data-task-id`
     * on screen twice, and the drawer, the right-click menu and every count key
     * off exactly that.
     */
    public function test_a_sub_task_whose_parent_is_also_listed_is_drawn_once(): void
    {
        $parent = $this->tasks->create(
            (int) $this->spaces->personalFor((int) $this->reader->id)->id,
            ['title' => 'Plan the gala'],
            (int) $this->reader->id
        );
        $child = $this->tasks->create(
            (int) $this->spaces->personalFor((int) $this->reader->id)->id,
            ['title' => 'Book the venue', 'parent_task_id' => (int) $parent->id],
            (int) $this->reader->id
        );
        // Assigned to themselves, so MyTaskQuery's second branch returns it as
        // a top-level row as well.
        $this->tasks->assign($child, (int) $this->reader->id, (int) $this->reader->id);

        $props = $this->props(['view' => 'list']);

        // ⚠️ NOT A TOP-LEVEL ROW OF ITS OWN — `props.ts`'s own rule for
        // `MineListProps.tasks`: "Sub-tasks folded under an on-page parent are
        // excluded on THIS view only." A row drawn both ways would put the
        // same id in `tasks` AND under its parent in `subtasksByParent`.
        $topIds = array_column($props['tasks'] ?? [], 'id');
        $this->assertSame(
            0,
            count(array_keys($topIds, (int) $child->id, true)),
            'the same task was drawn as its own top-level row as well as its parent\'s child'
        );

        // ⚠️ AND IT IS FOLDED, EXACTLY ONCE — the other half, without which
        // the check above would pass just as happily on a task dropped from
        // the page entirely.
        $childIds = $props['subtasksByParent'][$parent->id] ?? [];
        $this->assertSame(
            1,
            count(array_keys($childIds, (int) $child->id, true)),
            'the child is not folded under its parent exactly once.'
        );
        $this->assertArrayHasKey((int) $child->id, $props['subtasks'] ?? [], 'the child carries no row in the subtasks dictionary.');

        // ⚠️ AND THE BOARD STILL DRAWS IT AS A CARD. Only the list has anywhere
        // to fold it into; a card that vanished from the board because its
        // parent happened to be listed would be work the reader could no longer
        // see at all there.
        $board = $this->props(['view' => 'board']);
        $boardIds = array_merge(
            array_column($board['tasks'] ?? [], 'id'),
            array_column($board['assignedGroup']['tasks'] ?? [], 'id')
        );
        $this->assertContains((int) $child->id, $boardIds, 'the board dropped the child entirely.');
    }

    // ------------------------------------------------------------ the order

    /**
     * ⚠️ THE SAME FOUR ORDERS THE SPACE BOARD OFFERS. This page draws the same
     * board and list partials, and a picker that worked on one board and not on
     * another would read as the page being broken rather than as a page with
     * fewer options.
     *
     * Asserted inside the assigned column, which is where this page holds more
     * than one row from more than one board — the reader's own half has a
     * single task.
     */
    public function test_the_assigned_column_follows_the_chosen_order(): void
    {
        DB::table('tasks')->where('title', 'Reconcile the ledger')->update(['due_date' => '2026-01-01']);
        DB::table('tasks')->where('title', 'Q4 appeal copy')->update(['due_date' => '2030-01-01']);

        // Created in the other order, so this cannot pass on `position`.
        $manual = array_column($this->props()['assignedGroup']['tasks'], 'title');
        $this->assertLessThan(
            array_search('Reconcile the ledger', $manual, true),
            array_search('Q4 appeal copy', $manual, true)
        );

        $byDue = array_column($this->props(['sort' => 'due'])['assignedGroup']['tasks'], 'title');
        $this->assertLessThan(
            array_search('Q4 appeal copy', $byDue, true),
            array_search('Reconcile the ledger', $byDue, true),
            'the sooner deadline is still below the later one'
        );
    }

    /**
     * ⚠️ THE PAIRING IS THE POINT, and getting it wrong cost this page its
     * dragging, its "Add task" and its "Add section" all at once.
     *
     * This page declares NO page-wide edit right — it spans every board the
     * reader's work sits on, so the drawer and the right-click menu must fall
     * back to the per-task flags the server sends. But everything that
     * ARRANGES here acts on the personal board, which is the reader's own by
     * construction. Four scripts read the absent flag and returned at parse
     * time; the grips went on being drawn, so the page looked draggable and was
     * not.
     */
    public function test_the_page_may_arrange_its_own_board_while_declaring_no_page_wide_edit_right(): void
    {
        $props = $this->props();

        // `canEdit` is ALWAYS true on `/mine` (`props.ts`'s own note on
        // `MineCommonProps.canEdit`: "the personal space cannot exist without
        // module edit rights in the first place") — it is what lets the
        // reader arrange their own board, the same fact
        // `window.TASKS_CAN_ARRANGE = true` used to state.
        $this->assertTrue($props['canEdit'] ?? false, 'the page must be able to arrange its own board.');

        // ⚠️ AND A ROW FROM A BOARD THE READER ONLY READS STILL SAYS SO, on
        // its own. `canEdit` being page-wide true is exactly why the drawer
        // and the right-click menu must read the PER-ROW answer instead of
        // this one — see `props.ts`'s own "read THAT for anything tied to a
        // task, and this only for a board-level affordance no row can
        // answer." A row carrying the page's answer rather than its own would
        // be the page-wide edit right leaking into a task it does not cover.
        $readOnly = $this->rowFor($props, 'Reconcile the ledger');
        $this->assertArrayNotHasKey(
            'canEdit',
            $readOnly,
            'a row from a board the reader only reads carries an edit right it should not have'
        );
    }

    /**
     * ⚠️ AND THE CALENDAR NEEDS THE ANSWER PER CHIP, for the same reason. A
     * chip that declares nothing falls back to the page-wide flag this page
     * does not set — which reads as "no", so NOTHING on this calendar could be
     * dragged to another day.
     *
     * The read-only board's task is what stops this passing vacuously: it must
     * declare 0 while the others declare 1.
     */
    public function test_every_calendar_chip_carries_its_own_edit_answer(): void
    {
        $props = $this->props(['view' => 'calendar']);

        // ⚠️ NONE OF THIS FIXTURE'S TASKS CARRY A DUE DATE, so every chip
        // this response can hold is in `undated` — `byDate`/`spanChips` would
        // both be empty, which is why this collects all three rather than
        // assuming the grid.
        $chips = collect($props['byDate'] ?? [])
            ->flatten(1)
            ->concat(collect($props['spanChips'] ?? [])->flatten(1))
            ->concat(collect($props['undated'] ?? []));

        // `can_edit` is omitted on false — MineCalendarChip's own rule.
        $this->assertTrue(
            $chips->contains(fn (array $chip): bool => ($chip['can_edit'] ?? false) === true),
            'no chip on this calendar may be moved'
        );
        $this->assertTrue(
            $chips->contains(fn (array $chip): bool => !array_key_exists('can_edit', $chip)),
            'every chip on this calendar may be moved'
        );
    }

    /**
     * ⚠️ AND SO DOES EVERY CARD AND EVERY ROW, for exactly the same reason.
     * web/menu/row.ts reads `data-can-edit` off the element and falls back to
     * window.TASKS_CAN_EDIT — which this page deliberately never sets, and
     * which an absent flag resolves to "no". So the right-click menu here
     * offered neither Duplicate, Follow-up, Convert to nor Delete on ANY task,
     * the reader's own personal work included.
     *
     * The read-only board's task is what stops this passing vacuously: it must
     * declare 0 while the reader's own declares 1.
     */
    public function test_every_card_and_row_carries_its_own_edit_answer(): void
    {
        foreach (['board', 'list'] as $view) {
            $rows = $this->props(['view' => $view])['assignedGroup']['tasks'] ?? [];

            $this->assertTrue(
                collect($rows)->contains(fn (array $row): bool => ($row['canEdit'] ?? false) === true),
                "the {$view} declared nothing editable"
            );
            $this->assertTrue(
                collect($rows)->contains(fn (array $row): bool => !array_key_exists('canEdit', $row)),
                "the {$view} declared a board the reader only reads editable"
            );
        }
    }

    /**
     * ⚠️ A drop writes `position`, which is exactly what manual order draws
     * back — so a sorted page has to refuse the drag, and say so. Both halves
     * are asserted because on a mouse the whole card drags with or without a
     * grip, so hiding the grip alone would leave the page draggable.
     */
    public function test_a_sorted_page_cannot_be_dragged(): void
    {
        $manual = $this->props();
        $this->assertSame('manual', $manual['sort']['key'] ?? null, 'the page did not open in manual order.');
        // ⚠️ THE REAL GATE, NOT `sort.key` — REVISED. `ListHost.tsx:2279`'s
        // own `$mayDrag` is `page.sort.sorts.length === 0 && page.grouping.key
        // === 'section'` (`manualOrder`), never `sort.key`. `sort.key` can
        // read "manual" while `sorts` is non-empty or `grouping.key` is
        // something else, and this test would still pass without proving the
        // page is actually draggable — the fact its own name claims.
        $this->assertSame([], $manual['sort']['sorts'] ?? null, 'the page is not actually in manual order — `sorts` is not empty.');
        $this->assertSame('section', $manual['grouping']['key'] ?? null, 'the page is not grouped by section — the drag gate\'s other half.');
        $manualNotices = array_column($manual['notices'] ?? [], 'text');
        $this->assertNotContains(
            // Through __(), not a literal: the suite runs under APP_LOCALE=it.
            __('app.sorted_no_drag', ['order' => __('app.sort_priority')]),
            $manualNotices,
            'a manual order must not declare itself undraggable.'
        );

        $sorted = $this->props(['sort' => 'priority']);
        $this->assertSame('priority', $sorted['sort']['key'] ?? null);
        // ⚠️ AND THE REAL GATE'S OWN HALF THAT ACTUALLY FLIPS: a real sort
        // populates `sorts`, which is what `manualOrder` reads to refuse the
        // drag — `sort.key` naming the field sorted by is a label, not this.
        $this->assertNotEmpty($sorted['sort']['sorts'] ?? [], 'a sorted page must carry a non-empty sorts stack — the real drag gate.');

        // ⚠️ THE SENTENCE, NOT THE MARKUP — `MineScreen::notices()`
        // (`resources/js/web/app/mine/SortPicker.tsx`'s "cannot drag while
        // sorted" panel reads exactly this) is what
        // `window.TASKS_MANUAL_ORDER = false` and the missing grip used to
        // stand for: the page saying, in words, that a chosen order refuses a
        // drag.
        $sortedNotices = array_column($sorted['notices'] ?? [], 'text');
        $this->assertContains(
            __('app.sorted_no_drag', ['order' => __('app.sort_priority')]),
            $sortedNotices,
            'the page did not declare itself undraggable under a sort.'
        );
    }

    /**
     * ⚠️ THE SCOPE, AND ONLY THE SCOPE — this used to assert the order rode
     * along too, and the reason it no longer does is the whole of pass one.
     * Each of this page's four views keeps its own filters and order,
     * remembered per reader, so a tab carries only which view you want and the
     * server answers the rest from what you left there. A tab that named the
     * order would be a URL saying "I have decided", which ViewState answers
     * literally — and the view you switched to would open with the previous
     * view's order and none of its own filters.
     *
     * The scope stays because it is NOT part of that state: it is this page's
     * own parameter, ViewState does not read it, and dropping it would send a
     * reader looking at what they created back to everything on their plate.
     * {@see App\Services\ViewState}, and ViewStateTest.
     *
     * ⚠️ THE SCOPE HAS NO SWITCHER — the filter popover asks the same question
     * — so it is only asserted to SURVIVE a view change, not to be offered as a
     * link of its own.
     */
    public function test_the_view_links_carry_the_scope_and_nothing_else(): void
    {
        $props = $this->props(['sort' => 'due']);

        $listTab = $this->tabFor($props, 'list');
        $this->assertSame('/mine?view=list', $listTab['href'] ?? null);

        $scoped = $this->props(['sort' => 'due', 'scope' => MyTaskQuery::SCOPE_PERSONAL]);
        $listTabScoped = $this->tabFor($scoped, 'list');

        $this->assertSame(
            '/mine?view=list&scope=' . MyTaskQuery::SCOPE_PERSONAL,
            $listTabScoped['href'] ?? null
        );
    }

    public function test_the_default_order_appears_nowhere_in_a_url(): void
    {
        $this->assertStringNotContainsString('sort=manual', $this->page());
    }

    /**
     * ⚠️ EVERY VIEW DRAWS THE PICKER, and two of them did not until 2026-08-21.
     * The calendar and the timeline are both built from tasks the order has
     * already sorted — which of four things due on the same day leads its cell,
     * and the top-to-bottom order of the bars in a band — so hiding the control
     * left an order changing those screens with nothing on the page saying so.
     */
    public function test_every_view_draws_the_picker_and_keeps_the_order(): void
    {
        foreach ([null, 'list', 'calendar', 'timeline'] as $view) {
            $props = $this->props(array_filter(['view' => $view, 'sort' => 'due']));

            // ⚠️ `toolbarChrome` DRAWS THE PICKER — `SortPicker.tsx` reads it
            // unconditionally on every one of the four views (its own top
            // docblock: "the toolbar draws on all four views, so this is
            // never null"), unlike `columns`, which is `[]` on board/calendar.
            $sortRows = $props['toolbarChrome']['sortRows'] ?? null;
            $this->assertIsArray($sortRows, "the {$view} drew no picker");

            $sortKeys = array_column($sortRows, 'key');
            $this->assertContains('due', $sortKeys, "the {$view} dropped the order");
        }
    }

    /**
     * The cross-space calendar keeps its window through a filter and a search,
     * exactly as a space's own does.
     *
     * ⚠️ THIS PAGE CARRIED NONE OF IT. `$keepsWithFilters` named the view, the
     * scope, the order and the grouping and stopped — so a bare reload resolved
     * the MODE against the reader's saved preference and the DATE against
     * today, and filtering while reading March 2029 answered with this month
     * under the same heading.
     *
     * ⚠️ ONE KEY PER MODE, AND THREE OF THEM ARE NOT `?month=`.
     * {@see \App\Services\CalendarWindow::from()} reads a different
     * parameter per mode and ignores the rest, so `cal=year` beside
     * `month=2029-08` is answered with this year.
     */
    public function test_the_calendar_window_rides_through_a_filter_and_a_search(): void
    {
        $windows = [
            'year' => ['cal' => 'year', 'year' => '2029'],
            'month' => ['cal' => 'month', 'month' => '2029-03'],
            'week' => ['cal' => 'week', 'week' => '2029-03-05'],
            'day' => ['cal' => 'day', 'day' => '2029-03-07'],
            // The one mode that is not a calendar unit — see the space page's
            // own test: the date it opens on AND how many columns wide it is.
            'days' => ['cal' => 'days', 'day' => '2029-03-07', 'span' => '5'],
        ];

        foreach ($windows as $mode => $query) {
            $props = $this->props($query + ['view' => 'calendar']);

            // ⚠️ `toolbarChrome.filtersClearHref` IS ONE SURVIVING FORM, AND
            // ONLY THE CLEAR ✕'S OWN ONE — `FilterPicker.tsx:733`'s only
            // reader of it. It proves nothing about Apply or search submit,
            // which never read it at all.
            $href = $props['toolbarChrome']['filtersClearHref'] ?? null;
            $this->assertNotNull($href, "the {$mode} calendar drew no filter chrome to check.");

            foreach ($query as $name => $value) {
                $this->assertStringContainsString(
                    $name . '=' . $value,
                    $href,
                    "the {$mode} did not carry {$name}={$value} through the filter chrome"
                );
            }

            // ⚠️ AND `page.calendar` ITSELF — REVISED, this is what Apply
            // (`FilterPicker.tsx:440`'s `mineFilterKeeps(page)`) and search
            // submit (`MineSearchBox.tsx:269`, same call) actually read to
            // build their NEXT url, via `mineFilterKeeps.ts:87-100`'s
            // `calendarParams()`. Neither reads `filtersClearHref` — the
            // check above proves nothing about either of them, which is the
            // defect `mineFilterKeeps.ts:19-31` records fixing once already
            // (a bare `FilterPicker.tsx` `keeps()` that dropped the calendar
            // window, so filtering while reading next March answered with
            // this month). Asserting the window prop itself is what actually
            // proves a filter or a search does not fall back to today's.
            $calendar = $props['calendar'] ?? null;
            $this->assertIsArray($calendar, "the {$mode} calendar drew no calendar window prop to check.");
            $this->assertSame($query['cal'], $calendar['mode'] ?? null, "the {$mode} window prop named the wrong mode.");

            switch ($mode) {
                case 'year':
                    $this->assertSame($query['year'], substr((string) $calendar['anchor'], 0, 4), "the {$mode} window lost its year.");
                    break;
                case 'month':
                    $this->assertSame($query['month'], substr((string) $calendar['anchor'], 0, 7), "the {$mode} window lost its month.");
                    break;
                case 'week':
                    $this->assertSame($query['week'], substr((string) $calendar['gridStart'], 0, 10), "the {$mode} window lost its week.");
                    break;
                case 'day':
                    $this->assertSame($query['day'], substr((string) $calendar['anchor'], 0, 10), "the {$mode} window lost its day.");
                    break;
                case 'days':
                    $this->assertSame($query['day'], substr((string) $calendar['anchor'], 0, 10), "the {$mode} window lost its day.");
                    $this->assertSame((int) $query['span'], $calendar['span'] ?? null, "the {$mode} window lost its span.");
                    break;
            }
        }
    }

    /**
     * And the order picker carries it too — see the space page's own test for
     * why the assertion is on `data-sort-href` and not on the page.
     *
     * ⚠️ THE PICKER IS ON ALL FOUR VIEWS, so it is the one control here that
     * renders over a window and used to carry none of it. The grouping picker
     * is not asked: it is drawn on the list and the board only.
     */
    public function test_the_order_picker_carries_the_calendar_window(): void
    {
        $windows = [
            ['cal' => 'year', 'year' => '2029'],
            ['cal' => 'month', 'month' => '2029-03'],
            ['cal' => 'week', 'week' => '2029-03-05'],
            ['cal' => 'day', 'day' => '2029-03-07'],
            ['cal' => 'days', 'day' => '2029-03-07', 'span' => '5'],
        ];

        foreach ($windows as $query) {
            $props = $this->props($query + ['view' => 'calendar']);

            // ⚠️ `toolbarChrome.sortAdd` — no order is applied on any of
            // these windows, so `sortRows` (the entries a link REMOVES or
            // FLIPS) is empty and `sortAdd` (the entries a link ADDS) is what
            // carries a real href, every one of them built through the same
            // `sortHref()` closure `data-sort-href` used to spell out.
            $sortAdd = $props['toolbarChrome']['sortAdd'] ?? [];
            $this->assertNotEmpty($sortAdd, "the {$query['cal']} order picker offered nothing to sort by.");
            $href = $sortAdd[0]['href'] ?? null;
            $this->assertNotNull($href, "the {$query['cal']} order picker's first row carries no href.");

            foreach ($query as $name => $value) {
                $this->assertStringContainsString(
                    $name . '=' . $value,
                    $href,
                    "the {$query['cal']} order links dropped {$name}"
                );
            }
        }
    }

    /**
     * The attribute value that follows a marker, as far as the next quote.
     *
     * @param string $html
     * @param string $needle Everything up to and including the opening quote.
     * @return string
     */
    private function valueAfter(string $html, string $needle): string
    {
        $at = strpos($html, $needle);

        $this->assertNotFalse($at, "The page carries no {$needle}.");

        $start = $at + strlen($needle);
        $end = strpos($html, '"', $start);

        $this->assertNotFalse($end, "Unterminated {$needle}.");

        return html_entity_decode(substr($html, $start, $end - $start));
    }

    /**
     * And no other view carries a window, because none of them has one: a `cal`
     * on a list is a parameter the page cannot act on and a URL nobody can read.
     */
    public function test_no_other_view_carries_a_calendar_window(): void
    {
        // ⚠️ THIS ASKED FOR A HIDDEN `<input name="cal">` AND COULD NOT FAIL.
        // The Blade filter form carried the window as a hidden field; no view
        // renders one now (`grep -rn 'name="cal"' resources/views/` finds
        // nothing), so the string was absent from every response whatever the
        // window did. It was green in exactly the case it was written to catch:
        // a `cal` leaking into a non-calendar view's own toolbar hrefs, which
        // is where the window actually travels on the wire.
        foreach ([null, 'list', 'timeline'] as $view) {
            $props = $this->props(array_filter(['view' => $view, 'cal' => 'year', 'year' => '2029']));

            // The premise: this iteration is really measuring a view that has
            // no window to carry. ⚠️ NOT `assertSame($view, …)` — a BARE `/mine`
            // resolves through `ViewPreference::stored()`, so the null case
            // answers whatever this reader last chose (`board` in this
            // fixture), not `list`. What has to hold is only that it is not the
            // calendar, which is the one view a window belongs to.
            $resolved = $props['view'] ?? null;

            $this->assertNotSame('calendar', $resolved);
            $this->assertContains($resolved, ['list', 'board', 'timeline'], 'resolved somewhere unexpected');

            if ($view !== null) {
                $this->assertSame($view, $resolved);
            }

            // No window on the wire at all — `calendar` is the prop every host
            // reads one from ({@see \App\Services\MineWire}'s own `calendar`
            // key), and a view that cannot act on a window is not handed one.
            $this->assertNull($props['calendar'] ?? null, "the {$view} carried a calendar window");

            // And none of the hrefs this view builds carries the parameter
            // forward either — the leak the hidden field was standing in for.
            $toolbar = $props['toolbarChrome'] ?? [];

            $this->assertStringNotContainsString(
                'cal=',
                (string) ($toolbar['filtersClearHref'] ?? ''),
                "the {$view}'s clear href carried a calendar window"
            );

            foreach (($toolbar['sortAdd'] ?? []) as $row) {
                $this->assertStringNotContainsString(
                    'cal=',
                    (string) ($row['href'] ?? ''),
                    "the {$view}'s sort href carried a calendar window"
                );
            }
        }
    }

    /**
     * The assigned column's markup, from its opening tag to the next column.
     *
     * @param string $html
     * @return string
     */
    private function assignedColumn(string $html): string
    {
        // ⚠️ The boundary needs a word break after "tasks-column", or the
        // slice ends at the column's own head — `tasks-column-head` starts with
        // the same characters as `tasks-column `.
        $found = preg_match(
            '~<div class="tasks-column tasks-column--assigned".*?(?=<div class="tasks-column[ "]|\z)~s',
            $html,
            $matches
        );

        $this->assertSame(1, $found, 'The page drew no assigned column.');

        return $matches[0];
    }

    /**
     * One card's markup, from the slice it sits in.
     *
     * @param string $html
     * @param string $title
     * @return string
     */
    private function cardFor(string $html, string $title): string
    {
        $at = strpos($html, $title);

        $this->assertNotFalse($at, "No card for {$title}.");

        $before = substr($html, 0, $at);
        // ⚠️ The trailing space matters: without it this anchors on the card's
        // own title div, which sits closer to the text than the card does.
        $opens = strrpos($before, '<div class="tasks-card ');

        $this->assertNotFalse($opens, "No card wrapper around {$title}.");

        return substr($html, $opens, $at - $opens + strlen($title));
    }

    // ------------------------------------------------- the templated column

    /**
     * ⚠️ NO CANONICAL FIELD, NO COLUMN. A reader who has not added Status to
     * their own board sees this page exactly as it was — which is what makes
     * the whole thing optional, and it is the same act in both places: add the
     * field to the board you are looking at.
     *
     * ⚠️ RE-POINTED AT THE `fields` PROP, NOT THE `tasks-field-cell` CLASS —
     * `/mine` answers Inertia unconditionally now, so the cell's own class
     * (`MineColumnHead.tsx`'s `cellClass`) is never in the response at all;
     * the fact it stood for is upstream of it — no field the reader's own
     * board offers means no entry in `fields` in the first place, which is
     * exactly what leaves `columns` with nothing to build that cell from.
     * Mirrors {@see self::test_a_colleagues_board_answers_the_readers_own_status_column()}'s
     * own positive `assertContains` on the same prop.
     */
    public function test_the_page_draws_no_field_column_until_the_reader_adds_one(): void
    {
        // Somebody else's board HAS one. That alone must change nothing here.
        $theirs = $this->statusOn($this->sharedId);

        $props = $this->props(['view' => 'list']);

        $this->assertNotContains(
            (int) $theirs->id,
            array_column($props['fields'] ?? [], 'id'),
            'a field the reader has not added to their own board must not reach the wire at all.'
        );
    }

    /**
     * ⚠️ THE FOLD, END TO END. The reader's own board's Status is canonical and
     * a colleague's board's answer is drawn under it — which is the thing a
     * field belonging to one board could never do, and the reason `template_key`
     * exists.
     */
    public function test_a_colleagues_board_answers_the_readers_own_status_column(): void
    {
        $mine = $this->statusOn($this->personalId());
        $theirs = $this->statusOn($this->sharedId);
        $answer = $theirs->choices()[0];

        $this->fields()->setValue(
            Task::where('title', 'Q4 appeal copy')->firstOrFail(),
            (int) $theirs->id,
            $answer,
            (int) $this->boss->id
        );

        $props = $this->props(['view' => 'list']);

        // The column is the reader's own field…
        $this->assertContains((int) $mine->id, array_column($props['fields'] ?? [], 'id'));

        // …and the colleague's answer is under it — folded onto the
        // canonical id by TaskFieldService::valuesAcrossSpaces(), which is
        // the whole reason `template_key` exists.
        $row = $this->rowFor($props, 'Q4 appeal copy');
        $this->assertSame(
            $answer,
            $props['fieldValues'][$row['id']][$mine->id] ?? null,
            "the colleague's answer did not fold onto the reader's own field."
        );
    }

    /**
     * ⚠️ READ-ONLY OFF THE BOARD THAT SUPPLIED THE COLUMN, the same rule the
     * section and assignee cells follow: a write names a field id belonging to
     * a space the task is not in, which is exactly what the service refuses. A
     * control whose every use 422s is worse than a printed value.
     */
    public function test_a_row_from_another_board_prints_its_status_rather_than_offering_a_control(): void
    {
        $mine = $this->statusOn($this->personalId());
        $theirs = $this->statusOn($this->sharedId);
        $answer = $theirs->choices()[0];

        $this->fields()->setValue(
            Task::where('title', 'Q4 appeal copy')->firstOrFail(),
            (int) $theirs->id,
            $answer,
            (int) $this->boss->id
        );

        $props = $this->props(['view' => 'list']);

        // The colleague's answer is on screen…
        $q4 = $this->rowFor($props, 'Q4 appeal copy');
        $this->assertSame(
            $answer,
            $props['fieldValues'][$q4['id']][$mine->id] ?? null,
            "the colleague's answer is not on screen."
        );

        // …and the OTHER board's field id never appears on the wire at all:
        // every answer is folded onto the canonical id before it ships, so
        // there is no id a control could be built from that would write to a
        // space this task is not in.
        foreach ($props['fieldValues'] ?? [] as $taskAnswers) {
            $this->assertArrayNotHasKey((string) $theirs->id, $taskAnswers, 'the foreign field id leaked onto the wire.');
        }

        // ⚠️ AND THE CANONICAL ID IS A CONTROL — EDITABLE — ON EXACTLY THE ROW
        // THAT SITS ON THE PICKER BOARD, never on whether an answer happens to
        // be set. `ListHost.tsx`'s own rule (`ownsPickers`): `row.spaceId ===
        // pickerSpaceId`.
        $this->assertSame($this->personalId(), $props['pickerSpaceId'] ?? null);

        $mineRow = $this->rowFor($props, 'Buy the stamps');
        $this->assertSame(
            $this->personalId(),
            $mineRow['spaceId'] ?? null,
            'the one row that can edit Status is not on the picker board.'
        );
        $this->assertNotSame(
            $this->personalId(),
            $q4['spaceId'] ?? null,
            'The Status cell is a control on a row from another board.'
        );
    }

    /**
     * ⚠️ THE FILTER RUNS IN SQL against rows carrying the OTHER board's field
     * id, so matching the canonical id alone would have narrowed this page to
     * the reader's own board while calling itself "Status is …".
     */
    public function test_the_status_filter_reaches_every_board_on_the_page(): void
    {
        $mine = $this->statusOn($this->personalId());
        $theirs = $this->statusOn($this->sharedId);
        $answer = $theirs->choices()[0];

        $this->fields()->setValue(
            Task::where('title', 'Q4 appeal copy')->firstOrFail(),
            (int) $theirs->id,
            $answer,
            (int) $this->boss->id
        );

        $html = $this->page(['view' => 'list', 'field' => (string) $mine->id, 'fv' => $answer]);

        $this->assertStringContainsString('Q4 appeal copy', $html);
        // The reader's own untouched task answers nothing, so it is filtered out.
        $this->assertStringNotContainsString('Buy the stamps', $html);
    }

    public function test_the_page_groups_by_status_across_boards(): void
    {
        $mine = $this->statusOn($this->personalId());
        $theirs = $this->statusOn($this->sharedId);
        $answer = $theirs->choices()[0];

        $this->fields()->setValue(
            Task::where('title', 'Q4 appeal copy')->firstOrFail(),
            (int) $theirs->id,
            $answer,
            (int) $this->boss->id
        );

        $html = $this->page(['view' => 'list', 'group' => 'field.' . (int) $mine->id]);

        // The answer is a heading, and the unanswered rows are under their own.
        $this->assertStringContainsString($answer, $html);
        $this->assertStringContainsString(__('app.field_no_answer'), $html);
    }

    /**
     * @param int $spaceId
     * @return \App\Models\FieldDefinition
     */
    private function statusOn(int $spaceId): \App\Models\FieldDefinition
    {
        $field = $this->fields()->createFromTemplate(
            Space::find($spaceId),
            \App\Services\TaskFieldTemplates::STATUS,
            (int) ($spaceId === $this->sharedId ? $this->boss->id : $this->reader->id)
        );

        $this->access->flush();

        return $field;
    }

    private function fields(): \App\Services\TaskFieldService
    {
        return app(\App\Services\TaskFieldService::class);
    }

    private function personalId(): int
    {
        return (int) $this->spaces->personalFor((int) $this->reader->id)->id;
    }

    /**
     * @param array<string, string> $query
     * @return string
     */
    /**
     * ⚠️ THE DIALOG BELONGS TO A BOARD, AND THIS PAGE IS NOT ONE. My tasks draws
     * the same list partial the board does, passes a `$space` (the reader's
     * personal one) and hardcodes `canEdit`, and SECTION is its default
     * grouping — so every other clause of that guard is true here. Only
     * SpaceController ever sets `duplicateSpaces`, which is why its PRESENCE is
     * what the guard asks about.
     *
     * With the guard reading `!$duplicateSpaces->isEmpty()` the dialog was kept
     * out by accident, because the variable is undefined here; dropping that
     * clause to let an archived-board reader reach it let it onto this page too.
     * list-sections.js gates the ⋯ entry on the modal's presence, so "Duplicate
     * section" appeared on every heading of a page whose picker holds no board
     * at all.
     *
     * ⚠️ RE-POINTED AT THE `duplicateSpaces` PROP, NOT THE `#tasks-duplicate-section`
     * ID — `/mine` answers Inertia unconditionally now, and
     * `MineSectionMenu.tsx`/`MineSectionHead.tsx` both gate the dialog on
     * `duplicateSpaces !== null`, never on its length
     * ({@see \App\Services\Mine\MineScreen::duplicateDestinations()}; `null`
     * on `/mine` because `MyTasksController::mine()` never passes a
     * `$duplicateSpaces` iterable, exactly the Blade `isset()` guard this
     * test's own docblock describes). The exact fact the id used to stand for.
     */
    public function test_the_duplicate_section_dialog_is_not_drawn_here(): void
    {
        $personal = (int) $this->spaces->personalFor((int) $this->reader->id)->id;

        $this->tasks->create($personal, ['title' => 'Plan the gala'], (int) $this->reader->id);

        $props = $this->props(['view' => 'list']);

        $this->assertNull(
            $props['duplicateSpaces'],
            'my tasks has no board picker to copy a section into, so the wire must answer null, not an empty list.'
        );
    }

    /**
     * ⚠️ THE WORD AND THE RED ON ONE CHIP, ON ALL THREE BLADE VIEWS. The due
     * chip's word has been said on the reader's own day since the time-zone
     * round ({@see \App\Services\DueLabel}, threaded `$readerNow`); its red
     * was still `Task::isOverdue()`'s `Carbon::today()` — the SERVER's day,
     * which is `APP_TIMEZONE` and therefore the STORAGE zone. So the board
     * card drew `fa-triangle-exclamation` in a `tasks-chip--overdue` chip
     * whose own text read "Today", the list row painted `is-overdue` around a
     * cell reading "Today", and the timeline drew a red bar in the column its
     * own "today" marker stands in — for every reader west of UTC.
     *
     * ⚠️ THE CARD ASSERTION IS THE GLYPH AND THE WORD IN ONE STRING, on
     * purpose: `card.blade.php` renders `<i class="fas fa-…"></i>{{ $dueSaid }}`
     * with no gap, so `triangle-exclamation"></i>Today` is literally the
     * defect, spelled. Nothing softer could tell "no red anywhere" apart from
     * "red on the right rows".
     *
     * ⚠️ AND IT NEEDS A ZONE-CARRYING CLOCK. `phpunit.xml` pins
     * `PIJU_TIMEZONE=UTC` and no fixture sets `users.timezone`, so a fake
     * answering UTC for everybody puts reader and server on one day — the one
     * input under which the old code was right, and the mistake
     * {@see \Tests\Tasks\ReaderDayRequiredTest}'s docblock records shipping
     * once already.
     */
    public function test_the_due_chips_word_and_its_red_agree_on_every_blade_view(): void
    {
        // ⚠️ NO DEMO BOARD. SeedTasksDemoSpace gives a first-time reader an
        // example task that is deliberately overdue, and these assertions are
        // page-wide — the fixture's own four tasks carry no date at all, so
        // with the demo off the ONLY dated row on the page is this one.
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $personal = (int) $this->spaces->personalFor((int) $this->reader->id)->id;

        // bindReaderZone() reads '09:00' IN each zone below, so every reader
        // is on 2026-09-15 locally however far their UTC date has drifted.
        $task = $this->tasks->create($personal, [
            'title' => 'Due on the readers own day',
            'due_date' => '2026-09-15',
        ], (int) $this->reader->id);

        // ⚠️ THE WORD ("Today"/"Yesterday") IS NOT ON THE WIRE — it is a pure
        // function of `dueDate` and the common `readerNow` prop, computed
        // identically on every host, so the Blade fix that made it agree with
        // the reader's own day is not what regresses here. `overdue` is: it
        // is the SERVER's own answer (`props.ts`'s own note on
        // `MineTaskRow.overdue`, "taken against readerNow's START OF DAY…
        // which is why the server answers this rather than shipping dueDate
        // and letting a browser compare it against its own clock"), and it is
        // exactly the flag `Task::isOverdue()`'s old `Carbon::today()` bug
        // got wrong for every reader west of UTC. Board, list and timeline
        // all read the SAME `overdue` key off the SAME row shape, so one
        // check covers what used to need three different markup idioms.
        foreach (['America/Los_Angeles', 'America/New_York', 'Europe/Rome', 'Pacific/Auckland'] as $zone) {
            $this->bindReaderZone($zone, '2026-09-15 09:00:00');

            foreach (['board', 'list', 'timeline'] as $view) {
                $props = $this->props(['view' => $view]);
                $row = $this->rowFor($props, 'Due on the readers own day');

                $this->assertSame(
                    '2026-09-15',
                    $row['dueDate'] ?? null,
                    "a $zone reader's {$view} row lost its due date."
                );
                $this->assertArrayNotHasKey(
                    'overdue',
                    $row,
                    "a $zone reader's {$view} row was wired overdue on its own day."
                );
                // ⚠️ AND `readerNow` ITSELF — REVISED, this is what this test
                // is actually named for and used to drop: the WORD is a pure
                // client function of `dueDate` and `readerNow`
                // (`BoardHost.tsx:741`'s `new Date(\`${page.readerNow.slice(0,
                // 10)}T00:00:00\`)`, the same zone-naive slice `ListHost.tsx
                // :1110-1127`'s own REVISED note explains), and `readerNow` is
                // the one prop that changes per zone here — `dueDate` is
                // identical in all four. Reverting `ListHost.tsx`'s own fix
                // back to `new Date(page.readerNow)` (the exact bug that note
                // records finding) would read an Auckland reader's card as
                // "Tomorrow" while this suite stayed green, because nothing
                // above pins `readerNow` to the reader's own zone. This is not
                // provable by re-running the client's own date arithmetic in
                // PHP — only that the SERVER threads the right instant, in the
                // right zone, onto the wire for the client to read.
                $readerNow = $props['readerNow'] ?? null;
                $this->assertNotNull($readerNow, "a $zone reader's {$view} page carried no readerNow.");
                $this->assertSame(
                    '2026-09-15',
                    \Illuminate\Support\Carbon::parse($readerNow)->setTimezone($zone)->format('Y-m-d'),
                    "a $zone reader's readerNow did not carry their own day."
                );
            }
        }
    }

    /**
     * ⚠️ AND THE RED STILL MEANS SOMETHING. The fix cannot have been "never
     * paint it": the day before the reader's own is late on every view, in
     * every zone, and the word beside it names it yesterday.
     */
    public function test_work_the_reader_is_behind_on_is_still_painted_late(): void
    {
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class);

        $personal = (int) $this->spaces->personalFor((int) $this->reader->id)->id;

        $this->tasks->create($personal, [
            'title' => 'Behind on the readers own day',
            'due_date' => '2026-09-14',
        ], (int) $this->reader->id);

        foreach (['America/Los_Angeles', 'Europe/Rome', 'Pacific/Auckland'] as $zone) {
            $this->bindReaderZone($zone, '2026-09-15 09:00:00');

            foreach (['board', 'list', 'timeline'] as $view) {
                $row = $this->rowFor($this->props(['view' => $view]), 'Behind on the readers own day');

                $this->assertTrue(
                    $row['overdue'] ?? false,
                    "a $zone reader's {$view} row did not paint yesterday's work late."
                );
            }
        }
    }

    /**
     * A clock that puts every reader in one real zone, at one moment of it —
     * {@see \Tests\Tasks\ReaderDayRequiredTest::bindClock()}'s single-reader
     * shape, and its docblock says at length why the ZONE has to be part of
     * the answer for a test like this to prove anything at all.
     */
    private function bindReaderZone(string $zone, string $at): void
    {
        $this->app->bind(\App\Contracts\HostClock::class, fn (): \App\Contracts\HostClock => new class ($at, $zone) implements \App\Contracts\HostClock {
            public function __construct(private readonly string $at, private readonly string $zone)
            {
            }

            public function timezoneFor(int $userId): \DateTimeZone
            {
                return new \DateTimeZone($this->zone);
            }

            public function nowFor(int $userId): \Carbon\CarbonImmutable
            {
                return \Carbon\CarbonImmutable::parse($this->at, $this->timezoneFor($userId));
            }
        });
    }

    private function page(array $query = []): string
    {
        $url = '/mine' . ($query === [] ? '' : '?' . http_build_query($query));

        return $this->actingAs($this->reader)->get($url)->assertStatus(200)->getContent();
    }

    /**
     * `/mine`'s Inertia props — `GET /mine` answers Inertia unconditionally
     * now (the Blade page and `tasks.react_mine` are both gone), so this is
     * the decoded `MineWire::forView()` + `MineScreen::chrome()` payload a
     * browser actually receives, JSON round-tripped exactly as
     * `AssertableInertia` reads it off the response.
     *
     * @param array<string, string> $query
     * @return array<string, mixed>
     */
    private function props(array $query = []): array
    {
        $url = '/mine' . ($query === [] ? '' : '?' . http_build_query($query));

        return $this->actingAs($this->reader)->get($url)->assertStatus(200)->inertiaProps();
    }

    /**
     * One row off the wire, by title — searched across both arms
     * (`tasks` and `assignedGroup.tasks`), the way a reader looking at
     * either column would find it.
     *
     * @param array<string, mixed> $props
     * @param string $title
     * @return array<string, mixed>
     */
    private function rowFor(array $props, string $title): array
    {
        foreach (array_merge($props['tasks'] ?? [], $props['assignedGroup']['tasks'] ?? []) as $row) {
            if (($row['title'] ?? null) === $title) {
                return $row;
            }
        }

        $this->fail("No row for {$title}.");
    }

    /**
     * Every task id any board LANE claims — `byArea`'s own ids, flattened —
     * which is the one structure `BoardHost.tsx` wires into drag-and-drop.
     * A row absent from this set (however it is drawn) offers no drag.
     *
     * @param array<string, mixed> $props
     * @return array<int, int>
     */
    private function laneIdsFlat(array $props): array
    {
        $ids = [];

        foreach ($props['byArea'] ?? [] as $lane) {
            foreach ($lane['ids'] ?? [] as $id) {
                $ids[] = (int) $id;
            }
        }

        return $ids;
    }

    /**
     * One entry of `tabs.items`, by its `key` — the view-switch strip
     * `MineScreen::tabs()` builds.
     *
     * @param array<string, mixed> $props
     * @param string $key
     * @return array<string, mixed>
     */
    private function tabFor(array $props, string $key): array
    {
        foreach ($props['tabs']['items'] ?? [] as $item) {
            if (($item['key'] ?? null) === $key) {
                return $item;
            }
        }

        $this->fail("No tab for {$key}.");
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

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
