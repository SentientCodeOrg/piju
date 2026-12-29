<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Label;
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
 * The endpoints a drag lands on, and the markup a drag needs.
 *
 * The drag itself is browser behaviour; {@see tests/js/tasks-drag.test.mjs}
 * pins the arithmetic. What only the server can answer is here:
 *
 *  - `/schedule` exists because a deadline is more than a day — the hour, the
 *    length and the repeat go with it — and because `/update` demanded a title
 *    when it was written;
 *  - `/update` takes one field on its own now, and still refuses an emptied
 *    title;
 *  - a drag that only carries a due date must NOT clear the start date it never
 *    mentioned;
 *  - the list's sub-task rows sit in their own `<tbody>`, which is the whole
 *    reason a sub-task cannot be dropped under a different parent.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/DragTargetTest.php
 */
final class DragTargetTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // Phase 3 stage 2 dual write: TaskSpaceService::createSection() and
        // reorderSections() now write a rank alongside every position — see
        // dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md.
        '2026_08_31_162249_add_rank_to_task_sections',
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
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        // ⚠️ AN WORKSPACE ADMIN, because this file shapes org-wide labels —
        // which are the admins' now, not every member's. The grant array it
        // used to carry meant nothing here: PiJu has no module permissions.
        $this->owner = $this->admin('owner', []);
        $this->makeWorkspaceAdmin($this->owner);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, [
            'title' => 'Book the venue',
            'start_date' => '2026-09-01',
            'due_date' => '2026-09-04',
        ], (int) $this->owner->id)->id;
    }

    /**
     * ⚠️ The reason this endpoint exists. A deadline is not one column: the
     * picker commits an hour, a length and a repeat with the day, and only
     * `/schedule` carries them.
     */
    public function test_a_date_can_be_changed_without_sending_the_title(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/schedule', ['due_date' => '2026-09-10'])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'due_date' => '2026-09-10']);

        $this->assertSame('2026-09-10', Task::find($this->taskId)->due_date->format('Y-m-d'));
    }

    /**
     * ⚠️ ONE FIELD ON ITS OWN, WHICH IS THE POINT OF `sometimes`. `title` was
     * `required` on this route, so every caller had to send one back — and the
     * drawer sent the title it had LOADED WITH, which reverted a colleague's
     * rename as a side effect of correcting a priority. Absent now means
     * "leave it", the same way every other column on this endpoint already
     * worked.
     */
    public function test_one_field_can_be_edited_without_sending_the_others(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/update', ['priority' => 'urgent'])
            ->assertStatus(200);

        $task = Task::find($this->taskId);

        $this->assertSame('urgent', $task->priority);
        $this->assertSame('Book the venue', $task->title, 'an edit to one field renamed the task');
    }

    /**
     * ⚠️ AND A COLLEAGUE'S WORDS SURVIVE IT. The lost update this route used to
     * force was not hypothetical arithmetic: two admins on one task, one of
     * them with the drawer open, is the case the whole live-board feature
     * exists for.
     */
    public function test_an_edit_by_one_admin_leaves_what_another_wrote(): void
    {
        // The colleague rewrites the description.
        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/update', ['description' => 'Deposit paid.'])
            ->assertStatus(200);

        // The reader, whose panel still shows the description it loaded with,
        // edits something else entirely.
        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/update', ['priority' => 'low'])
            ->assertStatus(200);

        $task = Task::find($this->taskId);

        $this->assertSame('low', $task->priority);
        $this->assertSame('Deposit paid.', $task->description, 'the colleague\'s description was reverted');
    }

    /**
     * ⚠️ `sometimes` AND `required`, NOT `nullable`. Absent is "leave it";
     * SENT EMPTY is a reader who cleared the one column that may not be empty,
     * and it has to come back as a refusal rather than as a silent no-op.
     */
    public function test_an_emptied_title_is_still_refused(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/update', ['title' => ''])
            ->assertStatus(422);

        $this->assertSame('Book the venue', Task::find($this->taskId)->title);
    }

    /**
     * ⚠️ AND A CREATE STILL DEMANDS ONE. The rule is relaxed on the update
     * ROUTE alone — `TaskRequest` is shared with both store endpoints, and a
     * task with no name is not a task.
     */
    public function test_a_create_still_demands_a_title(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/spaces/' . $this->spaceId . '/items', ['priority' => 'high'])
            ->assertStatus(422);
    }

    /**
     * ⚠️ A calendar drag carries a due date and nothing else. Treating the
     * absent start date as null would silently clear a date the reader never
     * touched — and on a timeline, shorten every bar they moved.
     */
    public function test_a_drag_that_names_one_date_leaves_the_other_alone(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/schedule', ['due_date' => '2026-09-20'])
            ->assertStatus(200);

        $task = Task::find($this->taskId);

        $this->assertSame('2026-09-20', $task->due_date->format('Y-m-d'));
        $this->assertNotNull($task->start_date, 'the start date was cleared by a due-date drag');
        $this->assertSame('2026-09-01', $task->start_date->format('Y-m-d'));
    }

    /**
     * Dropping a task out of the calendar is how a date is removed, so an
     * explicit null is a real instruction rather than a missing field.
     */
    public function test_an_explicit_null_still_clears_a_date(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/schedule', ['due_date' => null])
            ->assertStatus(200);

        $this->assertNull(Task::find($this->taskId)->due_date);
    }

    public function test_a_start_after_its_due_date_is_refused(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/schedule', [
                'start_date' => '2026-10-01',
                'due_date' => '2026-09-04',
            ])
            ->assertStatus(422);
    }

    /**
     * ⚠️ ONE DATE ON ITS OWN IS THE WHOLE POINT of this endpoint, and a start
     * date alone was rejected outright.
     *
     * `before_or_equal:due_date` resolves an absent field to null and then
     * compares against it, which is false for every timestamp — so stating the
     * pair rule unconditionally turned every start-only payload into a 422 that
     * named a field the caller had not sent.
     */
    public function test_a_start_date_on_its_own_is_accepted(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/schedule', ['start_date' => '2026-08-20'])
            ->assertStatus(200);

        $this->assertSame('2026-08-20', Task::find($this->taskId)->start_date?->format('Y-m-d'));
    }

    /**
     * And the absent half is genuinely absent rather than read as null: a drag
     * that carries one date must not clear the other.
     */
    public function test_the_date_that_was_not_sent_is_left_alone(): void
    {
        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/schedule', [
                'start_date' => '2026-08-20',
                'due_date' => '2026-09-04',
            ])
            ->assertStatus(200);

        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/schedule', ['due_date' => '2026-09-11'])
            ->assertStatus(200);

        $task = Task::find($this->taskId);

        $this->assertSame('2026-08-20', $task->start_date?->format('Y-m-d'));
        $this->assertSame('2026-09-11', $task->due_date?->format('Y-m-d'));
    }

    /**
     * The same 404 every other task route gives: the file's — or here the
     * task's — existence is itself the disclosure.
     */
    public function test_scheduling_a_task_in_a_space_you_cannot_see_is_a_404(): void
    {
        $outsider = $this->admin('outsider', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->update(
            Space::find($this->spaceId),
            ['visibility' => 'private'],
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->actingAs($outsider)
            ->postJson('/items/' . $this->taskId . '/schedule', ['due_date' => '2026-09-10'])
            ->assertStatus(404);
    }

    /**
     * ⚠️ The markup contract the list's drag depends on. A sub-task's row lives
     * in a tbody containing only its parent's children, which is what makes a
     * drop unable to reparent it; and the section id is on the TBODY because a
     * section with sub-tasks in it is split across several of them.
     *
     * ⚠️ RE-PREMISED AT THE FLIP. `data-children-of`/`tasks-child-group` are
     * the client's own drop-zone boundaries, built from `subtasksByParent` —
     * "which children to draw under each kept parent" — so a child grouped
     * under a parent id there is a child the drag engine can never place
     * outside that parent's own zone, which is the wire fact this converts
     * onto. `data-task-id` is the row itself, `subtasks`' own key. The
     * generic `tasks-list-group`/`tasks-grip` markers this used to search the
     * whole page for (this fixture creates no section, so neither assertion
     * was actually about sectioning) are replaced with the wire fact a grip
     * is drawn from at all: the row's own `canEdit`.
     */
    public function test_the_list_gives_sub_tasks_a_group_of_their_own(): void
    {
        $childId = (int) $this->tasks->create($this->spaceId, [
            'title' => 'Call the caterer',
            'parent_task_id' => $this->taskId,
        ], (int) $this->owner->id)->id;

        $props = $this->actingAs($this->owner)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $this->assertContains($childId, $props['subtasksByParent'][$this->taskId] ?? [], 'the sub-task must be grouped under its own parent, or a drop could reparent it.');
        $this->assertArrayHasKey($childId, $props['subtasks'], 'the sub-task row itself was not sent.');

        // The reader may edit this board, which is the wire fact a drag grip
        // is drawn from at all.
        $parentRow = null;
        foreach ($props['tasks'] as $row) {
            if ((int) $row['id'] === $this->taskId) {
                $parentRow = $row;
            }
        }
        $this->assertNotNull($parentRow);
        $this->assertTrue($parentRow['canEdit'] ?? false);
    }

    /**
     * A viewer must not be given a grip: an optimistic move the server then
     * refuses reads as a bug rather than as a permission.
     *
     * ⚠️ RE-AUDITED (coordinator follow-up) AND RE-PREMISED. `tasks-grip"` is
     * drawn client-side and only client-side — the old
     * `assertStringNotContainsString` over `getContent()` was VACUOUS: it
     * would pass for a viewer refused a handle exactly as it would for an
     * editor who simply never rendered, which is why it could never fail no
     * matter how this was broken (see this class's own mutation-check on
     * this exact method). The wire fact every grip in this file is drawn
     * from is the row's own `canEdit` — omitted, never `false` — which a
     * viewer must never be handed at all.
     */
    public function test_a_viewer_gets_no_drag_handles(): void
    {
        $viewer = $this->admin('viewer', ['module_tasks_view']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $props = $this->actingAs($viewer)
            ->get('/spaces/' . $this->spaceId . '?view=list')
            ->assertOk()
            ->inertiaProps();

        $this->assertNotSame([], $props['tasks'], 'the fixture must draw at least one row for this to mean anything.');

        foreach ($props['tasks'] as $row) {
            $this->assertArrayNotHasKey('canEdit', $row, 'a viewer must not be handed the flag every drag grip is drawn from.');
        }
    }

    /**
     * ⚠️ THE BUG THE SUB-TASK DRAG MADE VISIBLE, and the board had all along.
     *
     * `position` was only ever written on the task being moved, so dropping one
     * at index 2 gave it the position the task already sitting there had. Every
     * list is ordered by (position, id), which breaks that tie by id — not by
     * where the reader just put it. The row moved on screen and moved back on
     * reload.
     */
    public function test_a_move_renumbers_the_whole_group_so_it_survives_a_reload(): void
    {
        $ids = [];

        foreach (['One', 'Two', 'Three'] as $title) {
            $ids[] = (int) $this->tasks->create($this->spaceId, [
                'title' => $title,
                'parent_task_id' => $this->taskId,
            ], (int) $this->owner->id)->id;
        }

        // Drag the first to the end.
        $this->tasks->move(Task::find($ids[0]), null, (int) $this->owner->id, anchor: TaskService::AT_END);

        // ⚠️ READ OFF THE MEMBERSHIP. Where a card sits is the board's fact,
        // and this board is the one the drag happened on.
        $order = Task::inSpace($this->spaceId)
            ->where('tasks.parent_task_id', $this->taskId)
            ->orderBy('link_rank')
            ->orderBy('tasks.id')
            ->pluck('tasks.id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        $this->assertSame([$ids[1], $ids[2], $ids[0]], $order);

        // And no two of them share a rank, which is what made the order depend
        // on the id in the first place. (This read `link_position`, the
        // projection of a column the schema has dropped.)
        $ranks = Task::inSpace($this->spaceId)
            ->where('tasks.parent_task_id', $this->taskId)
            ->pluck('link_rank')
            ->all();
        $this->assertSame($ranks, array_unique($ranks));
    }

    /**
     * The same rule for the board's own columns: a card dropped at the top of a
     * section is at the top after a reload.
     */
    public function test_a_card_dropped_at_the_top_of_a_section_stays_there(): void
    {
        $sectionId = (int) $this->spaces->createSection(
            Space::find($this->spaceId),
            'Doing',
            (int) $this->owner->id
        )->id;

        $ids = [];

        foreach (['A', 'B', 'C'] as $title) {
            $task = $this->tasks->create($this->spaceId, ['title' => $title], (int) $this->owner->id);
            $this->tasks->move($task, $sectionId, (int) $this->owner->id, anchor: TaskService::AT_END);
            $ids[] = (int) $task->id;
        }

        $this->tasks->move(Task::find($ids[2]), $sectionId, (int) $this->owner->id, anchor: TaskService::AT_START);

        $order = Task::inSpace($this->spaceId)
            ->where('space_links.section_id', $sectionId)
            ->orderBy('link_rank')
            ->orderBy('tasks.id')
            ->pluck('tasks.id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        $this->assertSame([$ids[2], $ids[0], $ids[1]], $order);
    }

    /**
     * A sub-task's siblings are its parent's children — never the top-level
     * tasks in the same section. Numbering the two together would make a
     * sub-task's position depend on how many cards happened to be beside it.
     */
    public function test_renumbering_a_sub_task_leaves_top_level_tasks_alone(): void
    {
        $topLevel = $this->tasks->create($this->spaceId, ['title' => 'Untouched'], (int) $this->owner->id);
        $before = (int) Task::find($topLevel->id)->position;

        $child = $this->tasks->create($this->spaceId, [
            'title' => 'A step',
            'parent_task_id' => $this->taskId,
        ], (int) $this->owner->id);

        $this->tasks->move($child, null, (int) $this->owner->id, anchor: TaskService::AT_START);

        $this->assertSame($before, (int) Task::find($topLevel->id)->position);
    }

    // ----------------------------------------------------------------- labels

    /**
     * ⚠️ Renaming had no endpoint at all: a label typed wrong could only be
     * deleted — which takes it off every task carrying it — and made again.
     */
    public function test_a_label_can_be_renamed_and_recoloured(): void
    {
        $labelId = (int) $this->spaces->createLabel(
            Space::find($this->spaceId),
            'Urgant',
            '#ff0000',
            (int) $this->owner->id
        )->id;

        $this->tasks->setLabels(Task::find($this->taskId), [$labelId], (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/labels/' . $labelId . '/update', ['name' => 'Urgent', 'color' => '#00ff00'])
            ->assertStatus(200);

        $label = Label::find($labelId);

        $this->assertSame('Urgent', $label->name);
        $this->assertSame('#00ff00', $label->color);

        // Still on the task: a rename is not a delete-and-recreate.
        $this->assertSame(
            1,
            DB::table('label_task')->where('task_id', $this->taskId)->where('label_id', $labelId)->count()
        );
    }

    /**
     * ⚠️ Renaming can create a duplicate where creating could not — two labels
     * that look identical everywhere they are rendered.
     */
    public function test_a_rename_onto_an_existing_name_is_refused(): void
    {
        $space = Space::find($this->spaceId);
        $this->spaces->createLabel($space, 'Urgent', '#ff0000', (int) $this->owner->id);
        $second = $this->spaces->createLabel($space, 'Later', '#0000ff', (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson('/labels/' . $second->id . '/update', ['name' => 'urgent', 'color' => '#0000ff'])
            ->assertStatus(422);

        $this->assertSame('Later', Label::find($second->id)->name);
    }

    /**
     * Renaming a label to what it already is must not be read as a clash with
     * itself.
     */
    public function test_recolouring_without_renaming_is_allowed(): void
    {
        $label = $this->spaces->createLabel(
            Space::find($this->spaceId),
            'Urgent',
            '#ff0000',
            (int) $this->owner->id
        );

        $this->actingAs($this->owner)
            ->postJson('/labels/' . $label->id . '/update', ['name' => 'Urgent', 'color' => '#123456'])
            ->assertStatus(200);

        $this->assertSame('#123456', Label::find($label->id)->color);
    }

    /**
     * ⚠️ A colour lands in a style attribute. A semicolon in there opens a
     * second CSS declaration, which escaping alone does not stop.
     */
    public function test_a_colour_that_is_not_a_hex_is_refused(): void
    {
        $label = $this->spaces->createLabel(
            Space::find($this->spaceId),
            'Urgent',
            '#ff0000',
            (int) $this->owner->id
        );

        $this->actingAs($this->owner)
            ->postJson('/labels/' . $label->id . '/update', [
                'name' => 'Urgent',
                'color' => 'red; background: url(//evil)',
            ])
            ->assertStatus(422);

        $this->assertSame('#ff0000', Label::find($label->id)->color);
    }

    /**
     * An org-wide label belongs to no space, so there is no space role to check
     * — the workspace's own role is the whole rule. Checking a space that is
     * null the other way round would let anybody with any space rename a label
     * everybody uses.
     *
     * ⚠️ IT WAS `canEditApp()` AND THAT HAD STOPPED REFUSING ANYBODY. Here
     * that answers the roster, so an ordinary member — one on no board at all —
     * could rename and delete a label every board draws. The gate is
     * {@see \App\Support\Tenancy\Membership::isAdmin()} now, the same one the
     * workspace's settings screens were given.
     *
     * ⚠️ Asserted against the SERVICE, not through HTTP, and still deliberately:
     * the route carried `module:module_tasks,edit` upstream, so an HTTP
     * assertion here would have been a test of middleware wearing this test's
     * name.
     */
    public function test_an_org_wide_label_is_the_workspaces_admins_to_shape(): void
    {
        $label = $this->spaces->createLabel(null, 'Board', '#667eea', (int) $this->owner->id);

        $member = $this->admin('reader', []);
        $this->access->flush();

        $this->expectException(\App\Services\TaskAccessDenied::class);

        $this->spaces->updateLabel($label, 'Trustees', '#667eea', (int) $member->id);
    }

    /**
     * And the admin may, which is what stops the rule above from being "nobody".
     */
    public function test_an_workspace_admin_may_rename_one(): void
    {
        $label = $this->spaces->createLabel(null, 'Board', '#667eea', (int) $this->owner->id);

        $this->spaces->updateLabel($label, 'Trustees', '#667eea', (int) $this->owner->id);

        $this->assertSame('Trustees', Label::find($label->id)->name);
    }

    /**
     * And the space-scoped branch is the other half of the same rule: an editor
     * on the space may rename its labels, with no module-wide right needed
     * beyond the one the route already checks.
     */
    public function test_a_space_editor_may_rename_that_spaces_label(): void
    {
        $editor = $this->admin('editor', ['module_tasks_view', 'module_tasks_edit']);
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $editor->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $label = $this->spaces->createLabel(
            Space::find($this->spaceId),
            'Venue',
            '#667eea',
            (int) $this->owner->id
        );

        $this->spaces->updateLabel($label, 'Venues', '#667eea', (int) $editor->id);

        $this->assertSame('Venues', Label::find($label->id)->name);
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

    /**
     * Promote a fixture to the workspace's admin role.
     *
     * ⚠️ SEPARATE FROM {@see admin()} DESPITE THE NAME. That method's "admin"
     * is the host's old word for a signed-in person; this is the tenant role
     * that gates the workspace's own things — the settings screens, and the
     * labels that belong to no board.
     *
     * @param User $user
     * @return void
     */
    private function makeWorkspaceAdmin(User $user): void
    {
        DB::table('tenant_users')
            ->where('tenant_id', self::TENANT)
            ->where('user_id', (int) $user->id)
            ->update(['role' => \App\Support\Tenancy\Membership::ROLE_ADMIN]);
    }
}
