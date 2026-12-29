<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
use App\Models\Activity;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\AssigneeHasNoAccess;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The invariants the schema deliberately does not express.
 *
 * Each of these is a rule that only exists in PHP, so each is a rule that a
 * refactor can quietly delete:
 *
 *  - sub-tasks are one level deep;
 *  - a section only ever groups tasks of its own space;
 *  - assignment does NOT grant access — an assignee who cannot see the space is
 *    refused, and moving a task to a space they cannot see is refused too;
 *  - dropping into a done section completes, dragging out reopens;
 *  - soft-deleting a task takes its sub-tasks, because the FK cascade fires on
 *    hard deletes only;
 *  - deleting a section detaches its tasks rather than stranding them behind a
 *    deleted_at every screen filters out.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks
 */
final class TaskServiceTest extends TestCase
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
    private TaskService $tasks;
    private TaskSpaceService $spaces;

    private int $editor = 0;
    private int $outsider = 0;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));

        $this->editor = $this->admin('editor', ['module_tasks_view', 'module_tasks_edit']);
        $this->outsider = $this->admin('outsider', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], $this->editor)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Second'], $this->editor)->id;
    }

    // ------------------------------------------------------------ sub-tasks

    /**
     * Sub-tasks nest. This used to assert the opposite — that a sub-task could
     * not have one of its own — and the rule it pinned is gone, not relaxed by
     * accident.
     */
    /**
     * ⚠️ THE WRITE THAT BREAKS THE ORDER SENDS ONE DATE. ScheduleRequest refuses
     * an inverted PAIR, but the right-click deadline strip, the agenda's all-day
     * drop and the chip drag all send `due_date` alone — so the pair rule has
     * nothing to compare, and the row landed with a start after its due date.
     * Nothing rejected it and nothing drew it: the calendar stopped treating it
     * as work that lasts, and the timeline drew a bar of negative width.
     */
    public function test_a_due_date_written_alone_pulls_the_start_back_with_it(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Rebuild the welcome sequence',
            'start_date' => '2026-08-18',
            'due_date' => '2026-08-25',
        ], $this->editor);

        // What the deadline strip sends: one date, and nothing about the start.
        $this->tasks->update($task, ['due_date' => '2026-08-17'], $this->editor);

        $this->assertSame('2026-08-17', $task->due_date->format('Y-m-d'));
        $this->assertSame(
            '2026-08-17',
            $task->start_date->format('Y-m-d'),
            'A range that cannot contain the due date collapses onto it — a task on one day, which the calendar can draw.'
        );
    }

    /**
     * The pair the reader really meant is left alone.
     */
    public function test_a_start_before_its_due_date_is_untouched(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Publish the newsletter',
            'start_date' => '2026-08-18',
            'due_date' => '2026-08-25',
        ], $this->editor);

        $this->tasks->update($task, ['due_date' => '2026-08-20'], $this->editor);

        $this->assertSame('2026-08-18', $task->start_date->format('Y-m-d'));
        $this->assertSame('2026-08-20', $task->due_date->format('Y-m-d'));
    }

    /**
     * ⚠️ AND ON CREATE TOO. Nothing in the UI can post an inverted pair — the
     * form request refuses it — but the service is called from the recurrence
     * service and from imports, and this is the one place the rule lives.
     */
    public function test_a_task_created_inverted_starts_on_the_day_it_is_due(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Backwards',
            'start_date' => '2026-09-10',
            'due_date' => '2026-09-01',
        ], $this->editor);

        $this->assertSame('2026-09-01', $task->start_date->format('Y-m-d'));
        $this->assertSame('2026-09-01', $task->due_date->format('Y-m-d'));
    }

    public function test_a_subtask_may_have_subtasks_of_its_own(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], $this->editor);
        $child = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Child', 'parent_task_id' => $parent->id],
            $this->editor
        );

        $grandchild = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Grandchild', 'parent_task_id' => $child->id],
            $this->editor
        );

        $this->assertSame((int) $child->id, (int) $grandchild->parent_task_id);
    }

    /**
     * ⚠️ But not without end. The limit is what makes every walk in TaskTree
     * bounded — unlimited nesting is not a feature anybody asks for by name, it
     * is what you get by forgetting to choose a number.
     */
    public function test_nesting_stops_at_the_depth_limit(): void
    {
        $parentId = null;

        // MAX_DEPTH levels, counting the top-level task as 0.
        for ($depth = 0; $depth < \App\Services\TaskTree::MAX_DEPTH; $depth++) {
            $task = $this->tasks->create(
                $this->spaceId,
                ['title' => 'Level ' . $depth, 'parent_task_id' => $parentId],
                $this->editor
            );

            $parentId = (int) $task->id;
        }

        $this->expectException(TaskRuleViolation::class);

        $this->tasks->create(
            $this->spaceId,
            ['title' => 'One too deep', 'parent_task_id' => $parentId],
            $this->editor
        );
    }

    public function test_a_parent_in_another_space_is_refused(): void
    {
        $elsewhere = $this->tasks->create($this->otherSpaceId, ['title' => 'Elsewhere'], $this->editor);

        $this->expectException(TaskRuleViolation::class);
        $this->tasks->create(
            $this->spaceId,
            ['title' => 'Child', 'parent_task_id' => $elsewhere->id],
            $this->editor
        );
    }

    // ----------------------------------------------------------- assignment

    public function test_assigning_somebody_who_cannot_see_the_space_is_refused(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Secret'], $this->editor);

        try {
            $this->tasks->assign($task, $this->outsider, $this->editor);
            $this->fail('Expected AssigneeHasNoAccess.');
        } catch (AssigneeHasNoAccess $e) {
            // The id is carried so the caller can offer to add them instead of
            // silently granting the space.
            $this->assertSame($this->outsider, $e->assigneeId);
            $this->assertSame($this->spaceId, $e->spaceId);
        }

        $this->assertNull($task->fresh()->assigned_to);
    }

    public function test_assignment_does_not_grant_access(): void
    {
        $this->spaces->addMember(
            Space::find($this->spaceId),
            $this->outsider,
            SpaceMember::ROLE_EDITOR,
            $this->editor
        );
        $this->access->flush();

        $task = $this->tasks->create($this->spaceId, ['title' => 'Shared'], $this->editor);
        $this->tasks->assign($task, $this->outsider, $this->editor);

        // Now take the membership away again: the assignment must not be what
        // keeps them in.
        $this->spaces->removeMember(Space::find($this->spaceId), $this->outsider, $this->editor);
        $this->access->flush();

        $this->assertFalse($this->access->canView($this->spaceId, $this->outsider));
        $this->assertSame(0, Task::visibleTo($this->outsider)->where('id', $task->id)->count());
    }

    public function test_the_assignee_and_the_creator_follow_the_task(): void
    {
        $this->spaces->addMember(
            Space::find($this->spaceId),
            $this->outsider,
            SpaceMember::ROLE_EDITOR,
            $this->editor
        );
        $this->access->flush();

        $task = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Watched', 'assigned_to' => $this->outsider],
            $this->editor
        );

        $followers = DB::table('followers')->where('task_id', $task->id)->pluck('user_id')
            ->map(fn ($id) => (int) $id)->all();
        sort($followers);

        $expected = [$this->editor, $this->outsider];
        sort($expected);

        $this->assertSame($expected, $followers);
    }

    // -------------------------------------------------------------- sections

    public function test_a_section_from_another_space_is_refused(): void
    {
        $foreign = $this->spaces->createSection(Space::find($this->otherSpaceId), 'Doing', $this->editor);

        $this->expectException(TaskRuleViolation::class);
        $this->tasks->create($this->spaceId, ['title' => 'T', 'section_id' => $foreign->id], $this->editor);
    }

    public function test_dropping_into_a_done_section_completes_and_dragging_out_reopens(): void
    {
        $space = Space::find($this->spaceId);
        $doing = $this->spaces->createSection($space, 'Doing', $this->editor);
        $done = $this->spaces->createSection($space, 'Done', $this->editor, true);

        $task = $this->tasks->create($this->spaceId, ['title' => 'T', 'section_id' => $doing->id], $this->editor);
        $this->assertNull($task->completed_at);

        $this->tasks->move($task, (int) $done->id, $this->editor, anchor: TaskService::AT_START);
        $this->assertNotNull($task->fresh()->completed_at);
        $this->assertSame($this->editor, (int) $task->fresh()->completed_by);

        $this->tasks->move($task, (int) $doing->id, $this->editor, anchor: TaskService::AT_START);
        $this->assertNull($task->fresh()->completed_at);

        $types = Activity::where('task_id', $task->id)->pluck('event_type')->all();
        $this->assertContains(Activity::TYPE_COMPLETED, $types);
        $this->assertContains(Activity::TYPE_REOPENED, $types);
    }

    /**
     * ⚠️ REOPENING IS ABOUT LEAVING A DONE SECTION, not about changing
     * section. A task ticked complete in "To do" and then filed under "In
     * progress" was completed by a person — the move must not quietly undo
     * that decision. It used to: any section change of a completed task
     * reopened it.
     */
    public function test_moving_a_completed_task_between_ordinary_sections_keeps_it_done(): void
    {
        $space = Space::find($this->spaceId);
        $todo = $this->spaces->createSection($space, 'To do', $this->editor);
        $doing = $this->spaces->createSection($space, 'Doing', $this->editor);

        $task = $this->tasks->create($this->spaceId, ['title' => 'T', 'section_id' => $todo->id], $this->editor);
        $this->tasks->complete($task, $this->editor);
        $this->assertNotNull($task->fresh()->completed_at);

        $this->tasks->move($task, (int) $doing->id, $this->editor, anchor: TaskService::AT_START);

        $this->assertNotNull($task->fresh()->completed_at);
        $this->assertNotContains(
            Activity::TYPE_REOPENED,
            Activity::where('task_id', $task->id)->pluck('event_type')->all()
        );
    }

    public function test_deleting_a_section_detaches_its_tasks_rather_than_stranding_them(): void
    {
        $space = Space::find($this->spaceId);
        $section = $this->spaces->createSection($space, 'Doing', $this->editor);
        $task = $this->tasks->create($this->spaceId, ['title' => 'T', 'section_id' => $section->id], $this->editor);

        $this->spaces->deleteSection($section, $this->editor);

        // Still reachable, and now genuinely unsectioned — not pointing at a
        // section every screen filters out.
        //
        // ⚠️ ASKED OF THE MEMBERSHIP. This read `$task->fresh()->section_id`,
        // which passed for free the day that column was dropped: Eloquent
        // answers null for an attribute that does not exist, so the assertion
        // could not fail whatever the service did.
        $link = DB::table('space_links')
            ->where('task_id', $task->id)
            ->where('space_id', $this->spaceId)
            ->first();

        $this->assertNotNull($link);
        $this->assertNull($link->section_id);
        $this->assertSame(1, Task::visibleTo($this->editor)->where('id', $task->id)->count());

        // ⚠️ AND THE TASK SAYS IT WAS TOUCHED. Where the card is drawn changed;
        // `task_space_links` carries no audit columns to record it — `linked_at`
        // is when the membership was created and must not be rewritten by a
        // filing change — so the stamp goes on the task, as it did before the
        // detach moved off `tasks`. Without it a section delete moves every
        // card in it and neither table records that anything happened.
        $this->assertSame($this->editor, (int) $task->fresh()->updated_by);
    }

    // --------------------------------------------------------- moving spaces

    public function test_moving_to_a_space_the_assignee_cannot_see_is_refused(): void
    {
        $this->spaces->addMember(
            Space::find($this->spaceId),
            $this->outsider,
            SpaceMember::ROLE_EDITOR,
            $this->editor
        );
        $this->access->flush();

        $task = $this->tasks->create(
            $this->spaceId,
            ['title' => 'T', 'assigned_to' => $this->outsider],
            $this->editor
        );

        // The assignee is a member of the source space but not the target.
        $this->expectException(AssigneeHasNoAccess::class);
        $this->tasks->moveToSpace($task, $this->otherSpaceId, $this->editor);
    }

    public function test_a_move_carries_the_subtasks_with_it(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], $this->editor);
        $child = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Child', 'parent_task_id' => $parent->id],
            $this->editor
        );

        $this->tasks->moveToSpace($parent, $this->otherSpaceId, $this->editor);

        $this->assertSame($this->otherSpaceId, (int) $child->fresh()->space_id);
    }

    /**
     * ⚠️ THE WHOLE SUBTREE'S ASSIGNEES, not only the moved task's.
     *
     * A sub-task travels with its parent, so the check that was done for the
     * parent alone let a move hand somebody a task in a space they hold no role
     * on — "assignment does NOT grant access" held for the parent and quietly
     * not for anything under it.
     */
    public function test_a_move_is_refused_when_a_SUBTASK_assignee_cannot_see_the_target(): void
    {
        $this->spaces->addMember(
            Space::find($this->spaceId),
            $this->outsider,
            SpaceMember::ROLE_EDITOR,
            $this->editor
        );
        $this->access->flush();

        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], $this->editor);
        $child = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Child', 'parent_task_id' => $parent->id, 'assigned_to' => $this->outsider],
            $this->editor
        );

        try {
            $this->tasks->moveToSpace($parent, $this->otherSpaceId, $this->editor);
            $this->fail('A sub-task was handed to somebody who cannot see the target space.');
        } catch (AssigneeHasNoAccess $e) {
            $this->assertSame($this->outsider, $e->assigneeId);
        }

        // ⚠️ AND NOTHING MOVED. The check runs before the first write, so a
        // refusal leaves the whole tree where it was rather than stranding the
        // parent in the target space with its children behind it.
        $this->assertSame($this->spaceId, (int) $parent->fresh()->space_id);
        $this->assertSame($this->spaceId, (int) $child->fresh()->space_id);
    }

    // -------------------------------------------------------------- deletion

    public function test_soft_deleting_a_task_takes_its_subtasks(): void
    {
        $parent = $this->tasks->create($this->spaceId, ['title' => 'Parent'], $this->editor);
        $child = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Child', 'parent_task_id' => $parent->id],
            $this->editor
        );

        $this->tasks->delete($parent, $this->editor);

        // The FK cascade never fires on a soft delete, so without the service
        // doing it the sub-task would resurface as a top-level card.
        $this->assertNull(Task::find($child->id));
        $this->assertNotNull(Task::withTrashed()->find($child->id));
    }

    // ----------------------------------------------------------------- gates

    public function test_an_outsider_cannot_create_in_a_space_they_cannot_see(): void
    {
        try {
            $this->tasks->create($this->spaceId, ['title' => 'Intrusion'], $this->outsider);
            $this->fail('Expected TaskAccessDenied.');
        } catch (TaskAccessDenied $e) {
            // hadAnyRole false is what tells the controller to answer 404: a
            // 403 would confirm the space exists.
            $this->assertFalse($e->hadAnyRole);
        }
    }

    // ----------------------------------------------------------- arrangement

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
     * @return int
     */
    private function admin(string $name, array $permissions): int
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

        return $id;
    }

    // ------------------------------------------------------------------ dates

    /**
     * ⚠️ Every screen keys off `due_date` — the board chip, the calendar grid,
     * the digest, the header bell. A `due_time` left behind by a cleared date
     * is data nobody can see, and the next date somebody sets would silently
     * inherit it.
     */
    public function test_clearing_the_due_date_clears_the_time_with_it(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Board call',
            'due_date' => '2026-09-01',
            'due_time' => '14:30',
        ], $this->editor);

        $this->assertNotNull($task->fresh()->due_time);

        $this->tasks->update($task, ['title' => 'Board call', 'due_date' => null], $this->editor);

        $this->assertNull($task->fresh()->due_date);
        $this->assertNull($task->fresh()->due_time);
    }

    public function test_a_time_survives_a_date_that_only_changed(): void
    {
        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Board call',
            'due_date' => '2026-09-01',
            'due_time' => '14:30',
        ], $this->editor);

        $this->tasks->update($task, [
            'title' => 'Board call',
            'due_date' => '2026-09-08',
            'due_time' => '14:30',
        ], $this->editor);

        $this->assertSame('2026-09-08', $task->fresh()->due_date->format('Y-m-d'));
        $this->assertNotNull($task->fresh()->due_time);
    }

    /**
     * ⚠️ A date must serialise as a date.
     *
     * A bare `date` cast is a Carbon at LOCAL midnight and Eloquent serialises
     * it to JSON as UTC, so under any timezone east of UTC a due date of
     * 2026-08-20 left as `"2026-08-19T22:00:00.000000Z"`. The drawer fills an
     * `<input type="date">` from the first ten characters — the only sane way —
     * and then sends the whole shape back on every field edit, so changing a
     * task's priority silently walked its due date one day earlier. Every time.
     */
    public function test_a_due_date_serialises_as_the_day_it_is(): void
    {
        config(['app.timezone' => 'Europe/Rome']);
        date_default_timezone_set('Europe/Rome');

        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Board pack',
            'start_date' => '2026-08-18',
            'due_date' => '2026-08-20',
        ], $this->editor);

        $json = json_decode((string) json_encode($task->fresh()), true);

        $this->assertSame('2026-08-20', $json['due_date']);
        $this->assertSame('2026-08-18', $json['start_date']);
    }

    /**
     * The round trip the drawer actually performs: read the payload, send it
     * back with one field changed, and the date must not move.
     */
    public function test_editing_another_field_does_not_walk_the_due_date(): void
    {
        config(['app.timezone' => 'Europe/Rome']);
        date_default_timezone_set('Europe/Rome');

        $task = $this->tasks->create($this->spaceId, [
            'title' => 'Board pack',
            'due_date' => '2026-08-20',
        ], $this->editor);

        $payload = json_decode((string) json_encode($task->fresh()), true);

        for ($i = 0; $i < 3; $i++) {
            $this->tasks->update($task, [
                'title' => $payload['title'],
                // What the drawer sends: the first ten characters of whatever
                // the API handed it.
                'due_date' => substr((string) $payload['due_date'], 0, 10),
                'priority' => 'high',
            ], $this->editor);

            $payload = json_decode((string) json_encode($task->fresh()), true);
        }

        $this->assertSame('2026-08-20', substr((string) $payload['due_date'], 0, 10));
    }
}
