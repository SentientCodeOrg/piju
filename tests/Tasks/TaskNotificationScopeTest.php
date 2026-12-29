<?php

namespace SentientOS\Tests\Tasks;

use App\Services\ActivityNotificationRecipients;
use App\Services\TaskAccessService;
use App\Services\TaskDeadlineService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use DateTimeImmutable;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use App\Support\Database;
use Tests\TestCase;

/**
 * Who a task notification reaches, and who it must not.
 *
 * A notification carries a task's TITLE. That is the thing a private space
 * exists to keep in, so every path that can carry one is checked here:
 *
 *  - the bell row is addressed to one admin, never broadcast by module;
 *  - the deadline source returns only the reader's own tasks, in spaces they
 *    can still read;
 *  - a follower who has since lost the space is not told;
 *  - the type is registered in a way that actually reaches somebody — the
 *    fan-out intersects the addressee with the type's audience, so a type
 *    missing from moduleByType() would silently notify nobody.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks
 */
final class TaskNotificationScopeTest extends TestCase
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
    private TaskSpaceService $spaces;
    private TaskNotifier $notifier;

    private int $owner = 0;
    private int $member = 0;
    private int $outsider = 0;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->notifier = new TaskNotifier($this->access);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $this->notifier);
        $this->spaces = new TaskSpaceService($this->access, $this->notifier);

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->member = $this->admin('member', ['module_tasks_view', 'module_tasks_edit']);
        $this->outsider = $this->admin('outsider', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Ops'], $this->owner);
        $this->spaceId = (int) $space->id;
        $this->spaces->addMember($space, $this->member, 'editor', $this->owner);
        $this->access->flush();
    }

    // ------------------------------------------------------ the registration

    public function test_the_task_type_would_actually_reach_somebody(): void
    {
        // FanOutActivityNotification intersects the addressee with this map.
        // A type missing from it resolves to nobody, so the whole notification
        // path would be silent with nothing failing.
        $this->assertArrayHasKey('task', ActivityNotificationRecipients::moduleByType());
        $this->assertSame('module_tasks', ActivityNotificationRecipients::moduleByType()['task']);
    }

    // ------------------------------------------------------------ addressing

    /**
     * ⚠️ These assert on the AUDIENCE, not on rows in
     * `admin_notifications_cache`. NotificationService writes with
     * `INSERT IGNORE`, which is MySQL-only, so under SQLite no row is ever
     * written and a row-counting test would pass while proving nothing. The
     * audience is the security decision; the insert is plumbing.
     */
    public function test_a_follower_who_lost_the_space_is_dropped_from_the_audience(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Secret work'], $this->owner);
        $this->tasks->follow($task, $this->member);

        $this->assertContains($this->member, $this->notifier->commentAudience($task, $this->owner));

        $this->spaces->removeMember(\App\Models\Space::find($this->spaceId), $this->member, $this->owner);
        $this->access->flush();

        // The follow row survives — following is not access, so the notifier is
        // what has to notice.
        $this->assertSame(1, DB::table('followers')->where('user_id', $this->member)->count());
        $this->assertNotContains($this->member, $this->notifier->commentAudience($task, $this->owner));
    }

    public function test_an_outsider_is_never_in_any_audience(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Secret work'], $this->owner);
        $this->tasks->follow($task, $this->outsider);

        // Even named directly as a follower, somebody who cannot read the space
        // is refused.
        $this->assertFalse($this->notifier->wouldTell($task, $this->outsider));
        $this->assertNotContains($this->outsider, $this->notifier->commentAudience($task, null));
        $this->assertNotContains($this->outsider, $this->notifier->completionAudience($task, null));
    }

    public function test_the_actor_is_not_told_about_their_own_action(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Mine'], $this->owner);

        $this->assertNotContains($this->owner, $this->notifier->commentAudience($task, $this->owner));
        $this->assertNotContains($this->owner, $this->notifier->completionAudience($task, $this->owner));
    }

    public function test_the_creator_hears_that_their_task_was_finished(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Asked for'], $this->owner);

        $this->assertContains($this->owner, $this->notifier->completionAudience($task, $this->member));
    }

    // -------------------------------------------------------------- deadlines

    public function test_the_deadline_source_returns_only_my_own_tasks(): void
    {
        $this->tasks->create(
            $this->spaceId,
            ['title' => 'Mine', 'assigned_to' => $this->member, 'due_date' => '2026-08-20'],
            $this->owner
        );
        $this->tasks->create(
            $this->spaceId,
            ['title' => 'Theirs', 'assigned_to' => $this->owner, 'due_date' => '2026-08-20'],
            $this->owner
        );

        $rows = $this->deadlines()->collect(30, $this->member);

        $this->assertCount(1, $rows);
        $this->assertSame('Mine', $rows[0]['name']);

        // NOT 'task' — that type is the CRM's, and the bell's badge and click
        // target both key off this value.
        $this->assertSame('space_task', $rows[0]['type']);
        $this->assertSame($this->spaceId, $rows[0]['space_id']);

        // The link opens the task, not the board it sits on.
        $this->assertSame('/items/' . $rows[0]['id'] . '/open', $rows[0]['url']);
    }

    public function test_the_deadline_source_gives_an_outsider_nothing(): void
    {
        $this->tasks->create(
            $this->spaceId,
            ['title' => 'Secret', 'assigned_to' => $this->member, 'due_date' => '2026-08-20'],
            $this->owner
        );

        $this->assertSame([], $this->deadlines()->collect(30, $this->outsider));
    }

    public function test_losing_the_space_removes_the_deadline_too(): void
    {
        $this->tasks->create(
            $this->spaceId,
            ['title' => 'Secret', 'assigned_to' => $this->member, 'due_date' => '2026-08-20'],
            $this->owner
        );

        $this->assertCount(1, $this->deadlines()->collect(30, $this->member));

        $this->spaces->removeMember(\App\Models\Space::find($this->spaceId), $this->member, $this->owner);
        $this->access->flush();

        $this->assertSame([], $this->deadlines()->collect(30, $this->member));
    }

    /**
     * ⚠️ THE BELL FOLLOWS THE UNION TOO. This reader is written in raw SQL and
     * cannot inherit `Task::visibleTo()`, so a task reached only through a
     * board it was ADDED to would sit on a board they are looking at and be
     * missing from their bell.
     */
    public function test_a_task_added_to_my_board_reaches_my_bell(): void
    {
        $far = $this->spaces->create(['name' => 'Comms'], $this->owner);
        $this->spaces->addMember($far, $this->member, 'editor', $this->owner);
        $this->access->flush();

        $task = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Shared', 'assigned_to' => $this->member, 'due_date' => '2026-08-20'],
            $this->owner
        );

        $this->spaces->removeMember(\App\Models\Space::find($this->spaceId), $this->member, $this->owner);
        $this->access->flush();

        // Homed on a board they have lost, and on one they still hold.
        $this->assertSame([], $this->deadlines()->collect(30, $this->member));

        app(\App\Services\TaskSpaceLinkService::class)
            ->link($task, (int) $far->id, null, $this->owner);

        $rows = $this->deadlines()->collect(30, $this->member);

        $this->assertCount(1, $rows);
        $this->assertSame('Shared', $rows[0]['name']);
    }

    /**
     * ⚠️ AND IT NAMES A BOARD THEY CAN OPEN. The task's HOME may be a board
     * this reader has no role in; printing its name in their bell discloses it,
     * and linking to it answers 404. The row carries the reader's own board,
     * preferring the home when the home is one of theirs.
     */
    public function test_the_bell_never_names_a_board_the_reader_cannot_open(): void
    {
        $far = $this->spaces->create(['name' => 'Comms'], $this->owner);
        $this->spaces->addMember($far, $this->member, 'editor', $this->owner);
        $this->access->flush();

        $task = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Shared', 'assigned_to' => $this->member, 'due_date' => '2026-08-20'],
            $this->owner
        );
        app(\App\Services\TaskSpaceLinkService::class)
            ->link($task, (int) $far->id, null, $this->owner);

        $this->spaces->removeMember(\App\Models\Space::find($this->spaceId), $this->member, $this->owner);
        $this->access->flush();

        $rows = $this->deadlines()->collect(30, $this->member);

        $this->assertCount(1, $rows);
        $this->assertSame((int) $far->id, (int) $rows[0]['space_id']);
        $this->assertStringNotContainsString('Ops', json_encode($rows[0]));
    }

    public function test_a_completed_task_is_not_a_deadline(): void
    {
        $task = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Done', 'assigned_to' => $this->member, 'due_date' => '2026-08-20'],
            $this->owner
        );
        $this->tasks->complete($task, $this->member);

        $this->assertSame([], $this->deadlines()->collect(30, $this->member));
    }

    // ----------------------------------------------------------- arrangement

    private function deadlines(): TaskDeadlineService
    {
        return new TaskDeadlineService(
            Database::getConnection(),
            new DateTimeImmutable('2026-08-18'),
            $this->access
        );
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

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }
}
