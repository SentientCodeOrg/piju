<?php

namespace SentientOS\Tests\Tasks;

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
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Putting somebody else on a task, and taking them off.
 *
 * ⚠️ THE RULE THIS FILE EXISTS FOR IS THAT FOLLOWING IS NOT ACCESS. The drawer
 * offers a search over the people who can already see the board; anybody else
 * is refused with the admin id in the answer, so the UI can offer "add them to
 * a board" — one deliberate click — rather than the endpoint quietly handing
 * over a private task's description, its comments and its whole timeline.
 * {@see \App\Services\FollowerHasNoAccess}, and assign(), which draws the
 * same line for the same reason.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/TaskFollowersTest.php
 */
final class TaskFollowersTest extends TestCase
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
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // Turns every `admin_id` COLUMN above into `user_id`. Its POSITION
        // here does not matter — buildSchema() runs it last whatever the order.
        //
        // ⚠️ AND IT DOES NOT TOUCH THE WIRE. The payload key stays `admin_id`,
        // which is why the posts below send one: web/offline/offline.ts stores queued
        // request bodies verbatim and replays them after a deploy, so the name
        // on the wire is a contract with a queue that outlives the rename. See
        // TaskFollowerRequest, which says the same thing from the other side.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private User $mate;
    private User $viewer;
    private User $outsider;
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
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        // Private by default, which is what makes `outsider` a real outsider.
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

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Books'], (int) $this->owner->id)->id;
    }

    public function test_an_editor_puts_somebody_on_the_task(): void
    {
        $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->mate->id])
            ->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertTrue($this->follows($this->mate));
    }

    /**
     * The answer carries the people row so the panel can repaint without
     * asking for the whole task again.
     */
    public function test_the_answer_is_the_people_row(): void
    {
        $people = $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->viewer->id])
            ->assertStatus(200)
            ->json()['people'];

        $names = collect($people)->pluck('name')->all();

        // The creator is followed by TaskService::create(), so both are on it.
        $this->assertContains('Viewer', $names);
        $this->assertContains('Owner', $names);
    }

    /**
     * ⚠️ THE RULE. Following is not access: somebody who cannot already read
     * the task is refused, and the id comes back so the UI can offer the board.
     */
    public function test_somebody_who_cannot_see_the_task_is_refused_not_granted(): void
    {
        $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->outsider->id])
            ->assertStatus(422)
            ->assertJson([
                'success' => false,
                'user_id' => (int) $this->outsider->id,
                'can_be_added' => true,
            ]);

        $this->assertFalse($this->follows($this->outsider));
    }

    /**
     * A viewer may read the task and may follow it themselves. Deciding what
     * reaches somebody ELSE is an editor's act, the same bar as assigning.
     */
    public function test_a_viewer_may_not_put_somebody_else_on_it(): void
    {
        $this->actingAs($this->viewer)
            ->postJson($this->url(), ['admin_id' => (int) $this->mate->id])
            ->assertStatus(403);

        $this->assertFalse($this->follows($this->mate));
    }

    public function test_an_editor_takes_somebody_off_again(): void
    {
        $this->tasks->addFollower(Task::find($this->taskId), (int) $this->mate->id, (int) $this->owner->id);
        $this->assertTrue($this->follows($this->mate));

        $this->actingAs($this->owner)
            ->postJson($this->url('/remove'), ['admin_id' => (int) $this->mate->id])
            ->assertStatus(200);

        $this->assertFalse($this->follows($this->mate));
    }

    /**
     * ⚠️ LEAVING IS ALWAYS YOURS, and needs no editor — the same thing the
     * follow toggle in the drawer's menu has always meant.
     */
    public function test_a_viewer_may_take_themselves_off(): void
    {
        $this->tasks->follow(Task::find($this->taskId), (int) $this->viewer->id);

        $this->actingAs($this->viewer)
            ->postJson($this->url('/remove'), ['admin_id' => (int) $this->viewer->id])
            ->assertStatus(200);

        $this->assertFalse($this->follows($this->viewer));
    }

    /**
     * ⚠️ Removing the assignee's row would leave them DRAWN on the task —
     * peopleOn() lists the assignee whether or not the row exists — and
     * silently no longer told about it.
     */
    public function test_the_assignee_cannot_be_taken_off_by_somebody_else(): void
    {
        $this->tasks->assign(Task::find($this->taskId), (int) $this->mate->id, (int) $this->owner->id);
        $this->assertTrue($this->follows($this->mate));

        $this->actingAs($this->owner)
            ->postJson($this->url('/remove'), ['admin_id' => (int) $this->mate->id])
            ->assertStatus(422);

        $this->assertTrue($this->follows($this->mate));
    }

    /**
     * Their own notifications are still their own decision.
     */
    public function test_the_assignee_may_still_leave_it_themselves(): void
    {
        $this->tasks->assign(Task::find($this->taskId), (int) $this->mate->id, (int) $this->owner->id);

        $this->actingAs($this->mate)
            ->postJson($this->url('/remove'), ['admin_id' => (int) $this->mate->id])
            ->assertStatus(200);

        $this->assertFalse($this->follows($this->mate));
    }

    // ------------------------------------------------------- and being told

    /**
     * ⚠️ THE POINT OF TELLING THEM. Being put on a task is what starts every
     * other notification about it arriving; without this the first a colleague
     * knows is a comment on work nobody told them they were part of.
     *
     * ⚠️ ASSERTED ON `task_notifications`, the product's own row, and not on
     * `admin_notifications_cache`: NotificationService writes that one with
     * `INSERT IGNORE`, which is MySQL-only, so under SQLite a row-counting test
     * there would pass while proving nothing.
     */
    public function test_being_put_on_a_task_is_news(): void
    {
        $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->mate->id])
            ->assertStatus(200);

        $this->assertSame(1, $this->told($this->mate));
    }

    /**
     * Adding yourself is not news, the same rule assigned() follows.
     */
    public function test_adding_yourself_tells_you_nothing(): void
    {
        $this->tasks->unfollow(Task::find($this->taskId), (int) $this->owner->id);

        $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->owner->id])
            ->assertStatus(200);

        $this->assertTrue($this->follows($this->owner));
        $this->assertSame(0, $this->told($this->owner));
    }

    /**
     * ⚠️ ONE ACT, ONE NOTIFICATION. assign() follows the assignee itself and
     * sends `assigned`; a second row here would tell somebody they had been
     * added to a task they had just been told was theirs.
     */
    public function test_the_assignees_own_auto_follow_is_not_a_second_notification(): void
    {
        $this->tasks->assign(Task::find($this->taskId), (int) $this->mate->id, (int) $this->owner->id);

        $this->assertTrue($this->follows($this->mate));
        $this->assertSame(0, $this->told($this->mate));
        $this->assertSame(
            1,
            DB::table('alerts')
                ->where('task_id', $this->taskId)
                ->where('user_id', (int) $this->mate->id)
                ->where('event', 'assigned')
                ->count()
        );
    }

    /**
     * A refusal writes nothing at all — not the follow row, and not a
     * notification announcing that a task they may not see exists.
     */
    public function test_a_refused_add_tells_nobody(): void
    {
        $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->outsider->id])
            ->assertStatus(422);

        $this->assertSame(0, $this->told($this->outsider));
    }

    /**
     * ⚠️ THE SCREEN HAS TO OFFER THE SWITCH. An event TaskNotifier sends and
     * the preferences do not list is mail nobody can turn off — wants() answers
     * false for an unknown key, so it would in fact be silent, which is the
     * other half of the same bug.
     */
    public function test_the_event_is_one_the_settings_screen_lists(): void
    {
        $this->assertContains(
            'added_to_task',
            \App\Services\TaskNotificationPreferences::EVENTS
        );
    }

    /**
     * A task on a board the reader cannot see is a 404, not a 403 — the rule
     * every id in this product follows, and the reason it is not a way to find
     * out which tasks exist.
     */
    public function test_a_task_the_actor_cannot_see_is_not_there(): void
    {
        $this->actingAs($this->outsider)
            ->postJson($this->url(), ['admin_id' => (int) $this->mate->id])
            ->assertStatus(404);
    }

    public function test_the_admin_id_is_required_and_must_exist(): void
    {
        $this->actingAs($this->owner)->postJson($this->url(), [])->assertStatus(422);
        $this->actingAs($this->owner)->postJson($this->url(), ['admin_id' => 99999])->assertStatus(422);
    }

    // ------------------------------------------------ the popover's shortlist

    /**
     * ⚠️ THE PICKER OPENS ON WHO YOU LAST PUT ON A TASK. Everything else in
     * this file is about the search; this is about the case underneath it,
     * where a reader knows exactly who they want and is asked to spell a name
     * the product already recorded them typing yesterday.
     */
    public function test_the_picker_offers_who_you_last_put_on_a_task(): void
    {
        $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->mate->id])
            ->assertStatus(200);

        $this->assertSame([(int) $this->mate->id], $this->recentFor($this->owner));
    }

    /**
     * Most recent first, because that is the only thing that makes five names
     * more useful than the whole list sorted by surname.
     */
    public function test_the_shortlist_is_most_recent_first(): void
    {
        $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->mate->id])
            ->assertStatus(200);
        $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->viewer->id])
            ->assertStatus(200);

        $this->assertSame(
            [(int) $this->viewer->id, (int) $this->mate->id],
            $this->recentFor($this->owner)
        );
    }

    /**
     * ⚠️ ASSIGNING IS PUTTING SOMEBODY ON A TASK TOO. The drawer draws the
     * assignee in the same row as the followers for the same reason, and a
     * shortlist that ignored the commonest way one person hands work to
     * another would be empty for most readers.
     */
    public function test_assigning_somebody_puts_them_on_the_shortlist(): void
    {
        $this->tasks->assign(
            Task::findOrFail($this->taskId),
            (int) $this->mate->id,
            (int) $this->owner->id
        );

        $this->assertSame([(int) $this->mate->id], $this->recentFor($this->owner));
    }

    /**
     * ⚠️ THE OTHER DIRECTION IS NOT A SIGNAL. One event type carries both
     * halves with `added` saying which, so a shortlist read without that flag
     * would suggest the colleague a reader had just taken off.
     */
    public function test_taking_somebody_off_is_not_putting_them_on(): void
    {
        $this->recordFollowerEvent((int) $this->owner->id, (int) $this->mate->id, false);

        $this->assertSame([], $this->recentFor($this->owner));
    }

    /**
     * It is the reader's own history. Who a colleague works with is their
     * shortlist, not everybody's.
     */
    public function test_the_shortlist_is_yours_and_not_the_boards(): void
    {
        $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->viewer->id])
            ->assertStatus(200);

        $this->assertSame([], $this->recentFor($this->mate));
    }

    /**
     * ⚠️ THE ACCESS RULE HOLDS HERE TOO. Recency spans boards; the answer is
     * one board's picker. An id that survived the intersection would be this
     * endpoint telling a reader that an admin it may not offer exists.
     */
    public function test_the_shortlist_never_names_somebody_this_board_cannot_see(): void
    {
        $this->recordFollowerEvent((int) $this->owner->id, (int) $this->outsider->id, true);

        $this->assertSame([], $this->recentFor($this->owner));
    }

    /**
     * Assigning a task to yourself is the commonest act the shortlist is read
     * from, and it must not put the reader at the head of their own list.
     */
    public function test_you_are_not_your_own_suggestion(): void
    {
        $this->tasks->assign(
            Task::findOrFail($this->taskId),
            (int) $this->owner->id,
            (int) $this->owner->id
        );

        $this->assertSame([], $this->recentFor($this->owner));
    }

    /**
     * ⚠️ THE SHORTLIST IS ASKED FOR. Three callers read this endpoint and only
     * the drawer's people popover wants `recent`; computing it for the row
     * assignee menus would be two timeline queries per board menu for a field
     * nobody reads. The flag is what keeps that cost where the feature is.
     */
    public function test_the_shortlist_is_not_computed_unless_it_is_asked_for(): void
    {
        $this->actingAs($this->owner)
            ->postJson($this->url(), ['admin_id' => (int) $this->mate->id])
            ->assertStatus(200);

        $plain = $this->actingAs($this->owner)
            ->getJson('/spaces/' . $this->spaceId . '/assignable')
            ->assertStatus(200)
            ->json();

        $this->assertArrayNotHasKey('recent', $plain);
        $this->assertNotSame([], $plain['users']);

        // And the same reader, one query string later, gets it.
        $this->assertSame([(int) $this->mate->id], $this->recentFor($this->owner));
    }

    /**
     * What GET /tasks/{space}/assignable answers as `recent`, for one reader.
     *
     * @param User $admin
     * @return array<int, int>
     */
    private function recentFor(User $admin): array
    {
        $body = $this->actingAs($admin)
            ->getJson('/spaces/' . $this->spaceId . '/assignable?recent=1')
            ->assertStatus(200)
            ->json();

        return array_map('intval', $body['recent']);
    }

    /**
     * One timeline row, written straight in — the two halves this reads are
     * not both reachable through the endpoint for a person who is not there.
     *
     * @param int $actorId
     * @param int $personId
     * @param bool $added
     * @return void
     */
    private function recordFollowerEvent(int $actorId, int $personId, bool $added): void
    {
        DB::table('activity')->insert([
            'task_id' => $this->taskId,
            'user_id' => $actorId,
            'event_type' => 'follower',
            'payload' => json_encode(['user_id' => $personId, 'name' => 'X', 'added' => $added]),
            'created_at' => now(),
        ]);
    }

    /**
     * @param string $suffix
     * @return string
     */
    private function url(string $suffix = ''): string
    {
        return '/items/' . $this->taskId . '/followers' . $suffix;
    }

    /**
     * How many times this admin has been told they were put on the task.
     *
     * @param User $admin
     * @return int
     */
    private function told(User $admin): int
    {
        return DB::table('alerts')
            ->where('task_id', $this->taskId)
            ->where('user_id', (int) $admin->id)
            ->where('event', 'added_to_task')
            ->count();
    }

    /**
     * @param User $admin
     * @return bool
     */
    private function follows(User $admin): bool
    {
        return DB::table('followers')
            ->where('task_id', $this->taskId)
            ->where('user_id', (int) $admin->id)
            ->exists();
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
