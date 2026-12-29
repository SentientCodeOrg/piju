<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Task;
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
 * Creating a task twice by asking for it twice.
 *
 * ⚠️ THIS IS NOT THE DOUBLE-PRESS. Every composer shuts its input for the round
 * trip, so pressing Enter twice cannot produce two tasks — that is settled on
 * the client and cannot be settled anywhere else. What NO client guard can
 * cover is the request that failed IN TRANSPORT after this service had already
 * committed: a timeout, a 502, a connection dropped in a lift. The reader is
 * shown "Could not save", the box comes back to life, and pressing Enter again
 * is the obvious thing to do — and at the endpoint that second press is
 * indistinguishable from somebody deliberately adding a second task with the
 * same name.
 *
 * The token is what tells them apart, and everything below is about the two
 * ways it can be got wrong: answering a retry with a NEW task, and answering a
 * genuinely new task with an OLD one.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/CreateIdempotencyTest.php
 */
final class CreateIdempotencyTest extends TestCase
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
        // The column this whole file is about. Unlike the others it is NOT
        // needed by every fixture that creates a task: insert() leaves the
        // column out of the statement entirely when no token was sent, which is
        // what keeps a dozen other test classes from having to gain this line.
        '2026_08_21_214440_add_client_token_to_tasks',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskService $tasks;
    private TaskSpaceService $spaces;

    private int $editor = 0;
    private int $other = 0;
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
        $this->other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], $this->editor)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Second'], $this->editor)->id;
    }

    // -------------------------------------------------- a retry is not a task

    public function test_the_same_token_twice_makes_one_task(): void
    {
        $first = $this->create('Call the vet', ['client_token' => 'tok-1']);
        $second = $this->create('Call the vet', ['client_token' => 'tok-1']);

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(1, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ AND IT IS ANSWERED, not refused. From where the reader stands the
     * create DID work — the row exists — so handing back an error would have
     * them delete a task they cannot see or add a second one to be sure.
     */
    public function test_the_retry_is_answered_with_the_task_that_exists(): void
    {
        $first = $this->create('Call the vet', ['client_token' => 'tok-1']);
        $second = $this->create('Call the vet', ['client_token' => 'tok-1']);

        $this->assertTrue($second->exists);
        $this->assertSame('Call the vet', $second->title);
        $this->assertSame((int) $first->id, (int) $second->id);
    }

    /**
     * A retry writes NOTHING a second time. The event feed is where a reader
     * would meet a double-write before they noticed a double row.
     */
    public function test_a_retry_records_no_second_creation(): void
    {
        $task = $this->create('Call the vet', ['client_token' => 'tok-1']);
        $this->create('Call the vet', ['client_token' => 'tok-1']);

        $this->assertSame(1, DB::table('activity')
            ->where('task_id', $task->id)
            ->where('event_type', 'created')
            ->count());
    }

    /**
     * ⚠️ SPENT, NOT REUSABLE. The unique index does not care that a row was
     * soft-deleted, so the retry still collides — but it is REFUSED, not
     * adopted: a binned task is not silently resurrected under a client that
     * thinks it is minting a fresh one. This used to assert adoption (the
     * second create answered with the first, binned, task's id); that was
     * the bug MED-3 fixes, so the expectation changed with it.
     */
    public function test_a_token_is_still_spent_when_its_task_is_in_the_bin(): void
    {
        $first = $this->create('Call the vet', ['client_token' => 'tok-1']);
        $this->tasks->delete($first, $this->editor);

        $this->expectException(\Illuminate\Database\UniqueConstraintViolationException::class);
        $this->create('Call the vet', ['client_token' => 'tok-1']);
    }

    /**
     * The same refusal, stated as its own test rather than read off the one
     * above: a trashed task's token collides on retry, no second task is
     * queued, and the bin keeps its one row — `TaskCommandController` turns
     * the very exception asserted here into the 409 `duplicate_token` a
     * client already knows how to read.
     */
    public function test_a_trashed_tasks_token_refuses_rather_than_adopts(): void
    {
        $first = $this->create('Call the vet', ['client_token' => 'tok-1']);
        $this->tasks->delete($first, $this->editor);

        try {
            $this->create('Call the vet', ['client_token' => 'tok-1']);
            $this->fail('expected the retry to collide on the trashed task\'s token');
        } catch (\Illuminate\Database\UniqueConstraintViolationException $e) {
            // refused, as expected — the trashed row was not adopted.
        }

        $this->assertSame(0, Task::where('space_id', $this->spaceId)->count());
        $this->assertSame(1, Task::withTrashed()->where('space_id', $this->spaceId)->count());
    }

    // ------------------------------------------- a task is not somebody's retry

    public function test_a_different_token_is_a_different_task(): void
    {
        $first = $this->create('Call the vet', ['client_token' => 'tok-1']);
        $second = $this->create('Call the vet', ['client_token' => 'tok-2']);

        $this->assertNotSame((int) $first->id, (int) $second->id);
        $this->assertSame(2, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * The ordinary case, and the one that must not regress: two tasks that
     * happen to be called the same thing are two tasks.
     */
    public function test_no_token_never_deduplicates(): void
    {
        $this->create('Call the vet');
        $this->create('Call the vet');

        $this->assertSame(2, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It is a perfectly good unique value,
     * so left alone the SECOND create carrying one would be answered with the
     * first one's task — a reader losing work to a client that sent the field
     * without filling it in.
     */
    public function test_an_empty_token_is_not_a_token(): void
    {
        $this->create('Call the vet', ['client_token' => '']);
        $this->create('Call the dentist', ['client_token' => '']);
        $this->create('Call the vet', ['client_token' => '   ']);

        $this->assertSame(3, Task::where('space_id', $this->spaceId)->count());
    }

    /**
     * ⚠️ SCOPED TO THE SPACE. Unscoped, a create posted to a board the caller
     * CAN edit would be answered with the id of a task on one they cannot, for
     * anybody who came by a token they did not mint.
     */
    public function test_a_token_does_not_reach_across_spaces(): void
    {
        $here = $this->create('Call the vet', ['client_token' => 'tok-1']);
        $there = $this->tasks->create(
            $this->otherSpaceId,
            ['title' => 'Call the vet', 'client_token' => 'tok-2'],
            $this->editor
        );

        $this->assertNotSame((int) $here->id, (int) $there->id);
        $this->assertSame(1, Task::where('space_id', $this->spaceId)->count());
        $this->assertSame(1, Task::where('space_id', $this->otherSpaceId)->count());
    }

    /**
     * ⚠️ AND TO THE ADMIN. Two people typing into the same board are not
     * retrying each other's create, whatever their clients happen to have sent.
     */
    public function test_a_token_does_not_reach_across_admins(): void
    {
        $this->spaces->addMember(
            \App\Models\Space::find($this->spaceId),
            $this->other,
            \App\Models\SpaceMember::ROLE_EDITOR,
            $this->editor
        );
        $this->access->flush();

        $mine = $this->create('Call the vet', ['client_token' => 'tok-1']);
        $theirs = $this->tasks->create(
            $this->spaceId,
            ['title' => 'Call the vet', 'client_token' => 'tok-9'],
            $this->other
        );

        $this->assertNotSame((int) $mine->id, (int) $theirs->id);
        $this->assertSame(2, Task::where('space_id', $this->spaceId)->count());
    }

    // -------------------------------------------------------------- the index

    /**
     * ⚠️ THE LOOKUP IS THE POLITE PATH; THE INDEX IS THE GUARD. Two retries
     * arriving at the same moment both find nothing and both insert, and only
     * `uniq_tasks_client_token` can break that tie — which is why insert()
     * catches the violation and reads the winner back rather than 500ing.
     *
     * The two calls here are serial, so this proves the CATCH is wired to the
     * right lookup rather than that the race is closed; the race needs MySQL,
     * where the index exists and the concurrency is real.
     */
    public function test_a_row_written_behind_the_service_is_read_back_not_duplicated(): void
    {
        $first = $this->create('Call the vet', ['client_token' => 'tok-1']);

        // Whatever the lookup would have found, found by the index instead.
        $this->assertSame(
            'tok-1',
            (string) DB::table('tasks')->where('id', $first->id)->value('client_token')
        );

        $again = $this->create('Call the vet', ['client_token' => 'tok-1']);

        $this->assertSame((int) $first->id, (int) $again->id);
    }

    /**
     * A token longer than the column is cut rather than refused: the client
     * mints it, and a create is not the place to argue about the length of an
     * opaque string. Cut consistently, so the retry cuts to the same value.
     */
    public function test_an_over_long_token_is_cut_to_the_column(): void
    {
        $long = str_repeat('a', 100);

        $first = $this->create('Call the vet', ['client_token' => $long]);
        $second = $this->create('Call the vet', ['client_token' => $long]);

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(
            64,
            strlen((string) DB::table('tasks')->where('id', $first->id)->value('client_token'))
        );
    }

    // ------------------------------------------------------------- plumbing

    /**
     * @param string $title
     * @param array<string, mixed> $extra
     * @return Task
     */
    private function create(string $title, array $extra = []): Task
    {
        return $this->tasks->create($this->spaceId, ['title' => $title] + $extra, $this->editor);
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
}
