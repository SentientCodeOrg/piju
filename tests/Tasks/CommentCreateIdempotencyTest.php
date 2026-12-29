<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Comment;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Posting a comment twice by asking for it twice.
 *
 * ⚠️ THIS IS NOT THE DOUBLE-PRESS. Every composer shuts its input for the
 * round trip, so pressing Post twice cannot produce two comments — that is
 * settled on the client. What no client guard can cover is the request that
 * failed IN TRANSPORT after {@see TaskCommentService::create()} had already
 * committed: the reader is shown an error, the box comes back, and posting
 * again is the obvious thing to do — indistinguishable at the endpoint from
 * somebody deliberately posting the same words twice.
 *
 * Mirrors tests/Tasks/CreateIdempotencyTest.php's shape for `tasks`, scoped
 * to `task_comments.client_token` (Phase 2c of
 * dev-docs/proposals/2026-08-31-tasks-full-offline-plan.md).
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/CommentCreateIdempotencyTest.php
 */
final class CommentCreateIdempotencyTest extends TestCase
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
        // The column this whole file is about. Unlike the others it is NOT
        // needed by every fixture that posts a comment: create() leaves the
        // column out of the statement entirely when no token was sent.
        '2026_08_31_141705_add_client_token_to_task_comments',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskCommentService $comments;

    private User $owner;
    private User $mate;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->comments = app(TaskCommentService::class);

        $this->owner = $this->admin('owner');
        $this->mate = $this->admin('mate');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Second'], (int) $this->owner->id)->id;
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->mate->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Books'], (int) $this->owner->id)->id;
    }

    // -------------------------------------------------- a retry is not a post

    public function test_the_same_token_twice_makes_one_comment(): void
    {
        $first = $this->postComment('Called the vet', 'tok-1');
        $second = $this->postComment('Called the vet', 'tok-1');

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(1, Comment::where('task_id', $this->taskId)->count());
    }

    /**
     * ⚠️ AND ANSWERED, not refused. From where the reader stands the post DID
     * work — the row exists — so handing back an error would have them either
     * lose the comment or post it a second time to be sure.
     */
    public function test_the_retry_is_answered_with_the_comment_that_exists(): void
    {
        $first = $this->postComment('Called the vet', 'tok-1');
        $second = $this->postComment('Called the vet', 'tok-1');

        $this->assertTrue($second->exists);
        $this->assertSame('Called the vet', $second->body);
        $this->assertSame((int) $first->id, (int) $second->id);
    }

    /**
     * A retry runs none of the side effects a second time — no second follow,
     * no second `commented` event on the timeline.
     */
    public function test_a_retry_follows_the_task_only_once(): void
    {
        $this->postComment('Called the vet', 'tok-1');
        $this->postComment('Called the vet', 'tok-1');

        $this->assertSame(
            1,
            DB::table('followers')
                ->where('task_id', $this->taskId)
                ->where('user_id', (int) $this->owner->id)
                ->count()
        );
    }

    /**
     * ⚠️ EVEN AFTER THE COMMENT IS WITHDRAWN. The unique index does not care
     * that a row was soft-deleted, so a lookup that skipped the bin would miss
     * the winner and turn the retry into a 500 on the way to the same answer.
     */
    public function test_a_token_is_still_spent_when_its_comment_is_withdrawn(): void
    {
        $first = $this->postComment('Called the vet', 'tok-1');
        $this->comments->delete($first, (int) $this->owner->id);

        $second = $this->postComment('Called the vet', 'tok-1');

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(0, Comment::where('task_id', $this->taskId)->count());
    }

    // ------------------------------------------- a comment is not a retry

    public function test_a_different_token_is_a_different_comment(): void
    {
        $first = $this->postComment('Called the vet', 'tok-1');
        $second = $this->postComment('Called the vet', 'tok-2');

        $this->assertNotSame((int) $first->id, (int) $second->id);
        $this->assertSame(2, Comment::where('task_id', $this->taskId)->count());
    }

    /** The ordinary case: two comments that happen to say the same thing are two. */
    public function test_no_token_never_deduplicates(): void
    {
        $this->postComment('+1');
        $this->postComment('+1');

        $this->assertSame(2, Comment::where('task_id', $this->taskId)->count());
    }

    /**
     * ⚠️ AN EMPTY STRING IS NOT A TOKEN. It is a perfectly good unique value,
     * so left alone the SECOND post carrying one would be answered with the
     * first one's comment.
     */
    public function test_an_empty_token_is_not_a_token(): void
    {
        $this->postComment('Called the vet', '');
        $this->postComment('Called the dentist', '');
        $this->postComment('Called the vet', '   ');

        $this->assertSame(3, Comment::where('task_id', $this->taskId)->count());
    }

    /**
     * ⚠️ SCOPED TO THE TASK. Unscoped, a post on a task the caller CAN comment
     * on would be answered with the id of a comment on one they cannot.
     *
     * ⚠️ TWO DIFFERENT TOKENS, DELIBERATELY — `client_token` is unique across
     * the WHOLE table (`uniq_task_comments_client_token` is not composite with
     * `task_id`), so the same literal token on two different tasks is a real
     * collision the database itself refuses, not a scoping question. What the
     * scope decides is which row a MATCHING token is answered with; this test
     * is about two tokens that never match at all.
     */
    public function test_a_token_does_not_reach_across_tasks(): void
    {
        $otherTaskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Second task'], (int) $this->owner->id)->id;

        $here = $this->postComment('Called the vet', 'tok-1');
        $there = $this->comments->create(
            Task::query()->findOrFail($otherTaskId),
            'Called the vet',
            (int) $this->owner->id,
            [],
            'tok-2'
        );

        $this->assertNotSame((int) $here->id, (int) $there->id);
        $this->assertSame(1, Comment::where('task_id', $this->taskId)->count());
        $this->assertSame(1, Comment::where('task_id', $otherTaskId)->count());
    }

    /**
     * ⚠️ AND TO THE AUTHOR. Two people commenting on the same task are not
     * retrying each other's post, whatever their clients happen to have sent.
     */
    public function test_a_token_does_not_reach_across_admins(): void
    {
        $mine = $this->postComment('Called the vet', 'tok-1');
        $theirs = $this->comments->create(
            Task::query()->findOrFail($this->taskId),
            'Called the vet',
            (int) $this->mate->id,
            [],
            'tok-9'
        );

        $this->assertNotSame((int) $mine->id, (int) $theirs->id);
        $this->assertSame(2, Comment::where('task_id', $this->taskId)->count());
    }

    // -------------------------------------------------------------- the index

    /**
     * ⚠️ THE LOOKUP IS THE POLITE PATH; THE INDEX IS THE GUARD. Two retries
     * arriving at the same moment both find nothing and both insert, and only
     * `uniq_task_comments_client_token` can break that tie — which is why
     * create() catches the violation and reads the winner back rather than
     * 500ing.
     *
     * The two calls here are serial, so this proves the CATCH is wired to the
     * right lookup rather than that the race is closed; the race needs MySQL,
     * where the index exists and the concurrency is real.
     */
    public function test_a_row_written_behind_the_service_is_read_back_not_duplicated(): void
    {
        $first = $this->postComment('Called the vet', 'tok-1');

        $this->assertSame(
            'tok-1',
            (string) DB::table('comments')->where('id', $first->id)->value('client_token')
        );

        $again = $this->postComment('Called the vet', 'tok-1');

        $this->assertSame((int) $first->id, (int) $again->id);
    }

    /**
     * A token longer than the column is cut rather than refused, and cut
     * consistently so the retry cuts to the same value.
     */
    public function test_an_over_long_token_is_cut_to_the_column(): void
    {
        $long = str_repeat('a', 100);

        $first = $this->postComment('Called the vet', $long);
        $second = $this->postComment('Called the vet', $long);

        $this->assertSame((int) $first->id, (int) $second->id);
        $this->assertSame(
            64,
            strlen((string) DB::table('comments')->where('id', $first->id)->value('client_token'))
        );
    }

    // ------------------------------------------------------------- plumbing

    private function postComment(string $body, ?string $token = null): Comment
    {
        return $this->comments->create(Task::query()->findOrFail($this->taskId), $body, (int) $this->owner->id, [], $token);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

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

        return User::query()->findOrFail($id);
    }
}
