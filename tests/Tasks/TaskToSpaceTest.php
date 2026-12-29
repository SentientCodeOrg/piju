<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Activity;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\AssigneeHasNoAccess;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;
use App\Support\SpacePath;

/**
 * Turning a task into a space of its own.
 *
 * ⚠️ THE TEST THAT MATTERS MOST IS THE GRANT. A new space is private to
 * whoever made it, and {@see TaskService::moveToSpace()} refuses to hand
 * somebody a task in a space they cannot see — so without making the sub-tasks'
 * assignees members first, a conversion of any real piece of work would be
 * refused on its first assigned child, halfway through, with a space already
 * created and some children already moved.
 *
 * ⚠️ AND THE SECOND IS THAT THE CHILDREN KEEP THEIR OWN THINGS. They are moved,
 * not copied, which is the whole difference between this and the note
 * conversion and the reason the confirmation can promise the work survives.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskToSpaceTest.php
 */
final class TaskToSpaceTest extends TestCase
{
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
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private User $mate;
    private User $viewer;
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

        $this->owner = $this->admin('owner');
        $this->mate = $this->admin('mate');
        $this->viewer = $this->admin('viewer');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;

        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->mate->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->viewer->id,
            SpaceMember::ROLE_VIEWER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Website relaunch', 'description' => 'The brief lives here.'],
            (int) $this->owner->id
        )->id;
    }

    public function test_the_task_becomes_a_space_carrying_its_brief(): void
    {
        $space = $this->convert();

        $this->assertSame('Website relaunch', (string) $space->name);
        $this->assertSame('The brief lives here.', (string) $space->description);
        $this->assertSame((int) $this->owner->id, (int) $space->owner_user_id);
    }

    public function test_the_sub_tasks_become_its_tasks(): void
    {
        $one = $this->child('Pick an agency');
        $two = $this->child('Write the copy');

        $space = $this->convert();

        foreach ([$one, $two] as $id) {
            $moved = Task::find($id);

            $this->assertNotNull($moved, 'a sub-task went to the bin with its parent');
            $this->assertSame((int) $space->id, (int) $moved->space_id);
            $this->assertNull($moved->parent_task_id, 'a sub-task is still filed under something');
        }
    }

    /**
     * ⚠️ MOVED, NOT COPIED. This is the whole difference between this
     * conversion and the note one, and it is what the confirmation promises.
     */
    public function test_a_sub_task_keeps_everything_that_was_on_it(): void
    {
        $child = $this->child('Pick an agency');

        DB::table('comments')->insert([
            'task_id' => $child, 'user_id' => (int) $this->mate->id, 'body' => 'Three quotes in', 'created_at' => now(),
        ]);
        DB::table('time_entries')->insert([
            'task_id' => $child,
            'user_id' => (int) $this->mate->id,
            'minutes' => 90,
            'entry_date' => '2026-08-20',
            'created_at' => now(),
        ]);

        $this->convert();

        $this->assertSame(1, DB::table('comments')->where('task_id', $child)->count());
        $this->assertSame(90, (int) DB::table('time_entries')->where('task_id', $child)->sum('minutes'));
    }

    /**
     * ⚠️ A GRANDCHILD TRAVELS TOO, because its own parent moved — and it is the
     * one whose assignee nothing else would have checked.
     */
    public function test_the_whole_subtree_travels(): void
    {
        $child = $this->child('Pick an agency');
        $grandchild = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'Shortlist three', 'parent_task_id' => $child],
            (int) $this->owner->id
        )->id;

        $space = $this->convert();

        $this->assertSame((int) $space->id, (int) Task::find($grandchild)->space_id);
        $this->assertSame($child, (int) Task::find($grandchild)->parent_task_id);
    }

    /**
     * ⚠️ THE REFUSAL THIS EXISTS TO AVOID. Without the grant, moveToSpace()
     * would refuse the first assigned child — assignment does not grant access
     * anywhere in this product — and the conversion would die halfway with a
     * space already made.
     */
    public function test_the_people_with_sub_tasks_are_let_into_the_new_space(): void
    {
        $child = $this->child('Pick an agency');

        $this->tasks->assign(Task::find($child), (int) $this->mate->id, (int) $this->owner->id);

        $space = $this->convert();

        $this->assertTrue(
            $this->access->canView((int) $space->id, (int) $this->mate->id),
            'the assignee cannot open the space their work was moved into'
        );
        $this->assertSame(
            SpaceMember::ROLE_EDITOR,
            DB::table('space_members')
                ->where('space_id', (int) $space->id)
                ->where('user_id', (int) $this->mate->id)
                ->value('role')
        );
        $this->assertSame((int) $this->mate->id, (int) Task::find($child)->assigned_to);
    }

    /**
     * Only the people with work here. A conversion is not a moment to hand the
     * whole board a role on something new.
     */
    public function test_nobody_else_is_let_in(): void
    {
        $this->child('Pick an agency');

        $space = $this->convert();

        $this->assertFalse($this->access->canView((int) $space->id, (int) $this->viewer->id));
    }

    /**
     * ⚠️ ON THE TASK'S OWN TIMELINE, and before the delete, so a restore brings
     * it back. It is read by whoever restores the task and wonders where its
     * eleven sub-tasks went.
     */
    public function test_the_task_is_binned_with_a_row_naming_the_space(): void
    {
        $space = $this->convert();

        $this->assertNull(Task::find($this->taskId));
        $this->assertNotNull(Task::withTrashed()->find($this->taskId)->deleted_at);

        $event = Activity::where('task_id', $this->taskId)
            ->where('event_type', Activity::TYPE_CONVERTED_TO_SPACE)
            ->firstOrFail();

        $this->assertSame((int) $space->id, $event->payload['space_id']);
        $this->assertSame('Website relaunch', $event->payload['name']);
    }

    /**
     * ⚠️ `task_spaces.name` IS 160 AND `tasks.title` IS 255. A long title would
     * otherwise be a SQL error at the end of a conversion that has already moved
     * every sub-task — the one failure here that cannot be rolled back into
     * anything sensible.
     */
    public function test_a_title_longer_than_the_column_is_cut_rather_than_fatal(): void
    {
        DB::table('tasks')->where('id', $this->taskId)->update(['title' => str_repeat('a', 255)]);

        $space = $this->convert();

        $this->assertSame(160, mb_strlen((string) $space->name));
    }

    public function test_a_viewer_may_not_convert(): void
    {
        $this->actingAs($this->viewer)
            ->postJson('/items/' . $this->taskId . '/to-space')
            ->assertStatus(403);

        $this->assertNotNull(Task::find($this->taskId));
    }

    /**
     * The endpoint answers with somewhere to go, because the task it was asked
     * about is in the bin by the time the reply arrives.
     */
    public function test_the_endpoint_answers_with_the_new_space(): void
    {
        $body = $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/to-space')
            ->assertStatus(200)
            ->json();

        // The board's own address, name slug and all — the drawer navigates to
        // it, so a bare number here would send the reader through a redirect.
        $this->assertSame(
            SpacePath::for($body['space_id'], Space::find($body['space_id'])?->name),
            $body['url']
        );
        $this->assertNotNull(Space::find($body['space_id']));
    }

    /**
     * ⚠️ MEMBERSHIP IS NOT ACCESS, and this conversion is built on the belief
     * that it is: it makes every sub-task's assignee a member precisely so
     * `moveToSpace()` will not refuse the move. But
     * `TaskAccessService::visibleSpaceIds()` short-circuits to an EMPTY list for
     * anybody failing `canViewApp()`, so a colleague who has been switched
     * off is refused however many membership rows were written for them.
     *
     * Nothing nulls `tasks.assigned_to` when an account is deactivated, so this
     * is the ordinary case, not an exotic one — and `AssigneeHasNoAccess`
     * extends plain `Exception`, so before it was caught it left the reader with
     * a 500 rather than the 422 every other endpoint that can reach
     * `moveToSpace()` answers with.
     */
    public function test_a_sub_task_held_by_a_switched_off_colleague_is_refused_not_fatal(): void
    {
        $this->childHeldBySomebodySwitchedOff();

        $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/to-space')
            ->assertStatus(422)
            ->assertJsonPath('success', false);
    }

    /**
     * ⚠️ ALL OF IT OR NONE OF IT. The refusal above arrives in the MIDDLE — the
     * space has been created, the membership granted and the notification
     * queued, and one child may already have been carried across. Without a
     * transaction that left a space in the rail with the task's name on it, a
     * parent still alive holding whichever children had not been reached, and no
     * way for the reader to either finish or undo it. `create()` enforces no
     * name uniqueness, so pressing the menu entry again just made a second one.
     */
    public function test_a_refused_conversion_leaves_nothing_behind(): void
    {
        $first = $this->child('Pick an agency');
        $stranger = $this->childHeldBySomebodySwitchedOff();

        $spacesBefore = Space::query()->count();
        $membersBefore = DB::table('space_members')->count();
        $eventsBefore = DB::table('activity')->count();

        try {
            $this->convert();
            $this->fail('the conversion was not refused');
        } catch (AssigneeHasNoAccess) {
            // The refusal is the point; what it left behind is what is asserted.
        }

        $this->assertSame($spacesBefore, Space::query()->count(), 'a space was left in the rail');
        $this->assertSame($membersBefore, DB::table('space_members')->count(), 'a membership survived');
        $this->assertSame($eventsBefore, DB::table('activity')->count(), 'an event survived');

        $parent = Task::find($this->taskId);
        $this->assertNotNull($parent, 'the task was binned even though the conversion failed');

        foreach ([$first, $stranger] as $id) {
            $child = Task::find($id);

            $this->assertNotNull($child);
            $this->assertSame($this->taskId, (int) $child->parent_task_id, 'a sub-task was left promoted');
            $this->assertSame($this->spaceId, (int) $child->space_id, 'a sub-task was left on the new space');
        }
    }

    /**
     * A sub-task assigned to somebody while they could still read it, whose
     * account is switched off afterwards — which is the only order events can
     * happen in, since `assign()` refuses the other one.
     *
     * @return int The sub-task's id.
     */
    private function childHeldBySomebodySwitchedOff(): int
    {
        $gone = $this->admin('gone');

        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $gone->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $id = $this->child('Write the copy');
        $this->tasks->assign(Task::find($id), (int) $gone->id, (int) $this->owner->id);

        DB::table('users')->where('id', (int) $gone->id)->update(['is_active' => false]);
        $this->access->flush();

        return $id;
    }

    private function convert(): Space
    {
        return $this->spaces->fromTask(Task::find($this->taskId), (int) $this->owner->id);
    }

    private function child(string $title): int
    {
        return (int) $this->tasks->create(
            $this->spaceId,
            ['title' => $title, 'parent_task_id' => $this->taskId],
            (int) $this->owner->id
        )->id;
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
     * @return User
     */
    private function admin(string $name): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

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
