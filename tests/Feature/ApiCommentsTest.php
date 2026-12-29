<?php

namespace Tests\Feature;

use App\Models\Comment;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Concerns\CallsTheApi;
use Tests\TestCase;

/**
 * The thread on a task: in the offline feed, and now written from it.
 *
 * ⚠️ A COMMENT COULD NOT SAY WHEN IT CHANGED, WHICH IS WHY THIS BUCKET ARRIVED
 * LAST. `comments` recorded four different acts — written, edited, pinned,
 * deleted — and no single instant to order by, so the incremental walk every
 * other bucket uses had nothing to walk. Sending the set whole, the way
 * `attachments` and `label_task` are sent, was never available either: a thread
 * is the one thing on a task that grows without bound, and a busy card
 * outweighs every note in the workspace. `comments.updated_at` and the trigger
 * that writes it are what this bucket is built on, and the tests below are as
 * much about that column as about the payload.
 *
 * ⚠️ AND `comment.create` IS THE ELEVENTH COMMAND, THE FIRST THAT IS PROSE, AND
 * THE ONLY ONE THAT DEMANDS ITS TOKEN. Everything else in the vocabulary
 * changes a FACT about a task and is last-write-wins or already-in-that-state
 * on a second application; a thread is append-only, which is easier — nothing
 * to fight over — and exposed to exactly one hazard, the whole batch replayed
 * after a reply died in transport. `comments.client_token` is globally unique
 * so that retry is answered with the comment that already exists, which is why
 * the rules make it `required` where a create's is `nullable`.
 *
 * ⚠️ THE TRIGGER IS TESTED THROUGH A WRITER THAT DOES NOT KNOW ABOUT IT. That
 * is the whole argument for putting it in the database:
 * {@see \App\Services\TaskMergeService} moves a comment to another task with a
 * raw `update .. set task_id` and touches no timestamp, and six services write
 * this table. A column every writer must remember is a column the seventh
 * writer forgets, and the failure is silent — right on the server, stale on
 * every phone.
 */
final class ApiCommentsTest extends TestCase
{
    use BuildsTaskSchema, CallsTheApi;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskCommentService $comments;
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
        $this->comments = app(TaskCommentService::class);

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Gala'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Seed'], (int) $this->owner->id)->id;
        $this->access->flush();
    }



    private function say(string $body): Comment
    {
        $comment = $this->comments->create(
            \App\Models\Task::findOrFail($this->taskId),
            $body,
            (int) $this->owner->id
        );
        $this->access->flush();

        return $comment;
    }

    /**
     * Put a comment in yesterday, so that the change a test makes next lands
     * in a different second from the one the row was written in.
     *
     * ⚠️ THIS IS THE SAME-SECOND RESIDUAL, NOT A BUG BEING PAPERED OVER. The
     * mark is `(updated_at, ids[])`, so a row changed in the second it was
     * delivered is correctly held back until the second moves — see
     * {@see \App\Services\Api\TaskSyncFeed}'s docblock. A test that let real
     * time decide would pass or fail on how fast the machine is.
     */
    private function ageComment(int $id): void
    {
        DB::table('comments')->where('id', $id)->update(['updated_at' => now()->subDay()]);
    }

    /**
     * @param array<string, mixed> $args
     */
    private function command(array $args, string $id = 'c1'): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/v1/tasks/commands', [
            'commands' => [['id' => $id, 'type' => 'comment.create', 'args' => $args]],
        ], $this->headers());
    }

    // ---------------------------------------------------------- the payload

    public function test_a_comment_reaches_the_feed_with_its_body_and_its_author(): void
    {
        $said = $this->say('Doors at seven, not eight.');

        $rows = $this->sync()->assertOk()->json('comments');

        $this->assertCount(1, $rows);
        $this->assertSame((int) $said->id, $rows[0]['id']);
        $this->assertSame($this->taskId, $rows[0]['task_id']);
        $this->assertSame((int) $this->owner->id, $rows[0]['user_id']);
        $this->assertSame('Doors at seven, not eight.', $rows[0]['body']);
        $this->assertNull($rows[0]['edited_at']);
    }

    /**
     * ⚠️ WHAT WAS SAID STAYS AND THE NAME GOES. `comments.user_id` is nullable
     * for exactly this, and a client that dropped an authorless comment would
     * be deleting a workspace's record of a decision because somebody left.
     */
    public function test_a_comment_whose_author_is_gone_still_arrives(): void
    {
        $said = $this->say('Signed off by finance.');
        DB::table('comments')->where('id', $said->id)->update(['user_id' => null]);

        $rows = $this->sync()->assertOk()->json('comments');

        $this->assertCount(1, $rows);
        $this->assertNull($rows[0]['user_id']);
    }

    // ------------------------------------------------------ the incremental walk

    public function test_an_unchanged_thread_is_not_sent_again(): void
    {
        // Aged into a closed second: a row in the open one is re-sent by
        // design (TaskSyncFeed::nextMark()).
        $this->ageComment((int) $this->say('Doors at seven.')->id);

        $first = $this->sync()->assertOk();

        $this->assertCount(1, $first->json('comments'));
        $this->assertSame([], $this->sync($first->json('cursor'))->assertOk()->json('comments'));
    }

    /**
     * ⚠️ THE INSTANT IS WRITTEN EXPLICITLY, NOT FROZEN WITH `Carbon::setTestNow()`.
     * This column is stamped by a Postgres trigger reading the DATABASE's clock,
     * which PHP's test clock cannot move — and the trigger deliberately lets an
     * explicit value through, so that a test, a backfill and an import can each
     * place a row in time. This test is that escape hatch as much as it is the
     * walk.
     */
    public function test_an_edited_comment_comes_back_on_the_next_pull(): void
    {
        $said = $this->say('Doors at seven.');

        $cursor = $this->sync()->assertOk()->json('cursor');

        DB::table('comments')->where('id', $said->id)->update([
            'body' => 'Doors at half past seven.',
            'edited_at' => now(),
            'updated_at' => now()->addMinutes(5),
        ]);

        $rows = $this->sync($cursor)->assertOk()->json('comments');

        $this->assertCount(1, $rows);
        $this->assertSame('Doors at half past seven.', $rows[0]['body']);
        $this->assertNotNull($rows[0]['edited_at']);
    }

    /**
     * ⚠️ THE POINT OF THE TRIGGER, ASSERTED THROUGH A WRITER THAT SAYS NOTHING
     * ABOUT THE COLUMN. `TaskCommentService::edit()` sets `body` and
     * `edited_at`; nothing in it mentions `updated_at`, and the row still moves.
     */
    public function test_an_ordinary_edit_moves_the_column_without_anybody_setting_it(): void
    {
        $said = $this->say('Doors at seven.');

        DB::table('comments')->where('id', $said->id)->update([
            'updated_at' => now()->subDay(),
        ]);

        $this->comments->edit(
            Comment::findOrFail($said->id),
            'Doors at half past seven.',
            (int) $this->owner->id
        );

        $moved = DB::table('comments')->where('id', $said->id)->value('updated_at');

        $this->assertTrue(
            now()->subMinutes(5)->lt($moved),
            'The trigger should have stamped updated_at on an ordinary edit; it read ' . $moved
        );
    }

    /**
     * ⚠️ A RAW `task_id` MOVE IS THE CASE THAT DECIDED THE DESIGN.
     * {@see \App\Services\TaskMergeService} absorbs one task into another by
     * rewriting this column with the query builder — no timestamp, no model
     * event, nothing an application-maintained column would catch. Under the
     * `greatest(created_at, edited_at, deleted_at)` expression this bucket
     * nearly used, that comment stays on the absorbed task on every phone, for
     * ever.
     */
    public function test_a_comment_moved_to_another_task_is_delivered_again(): void
    {
        $said = $this->say('Doors at seven.');
        $other = (int) $this->tasks->create($this->spaceId, ['title' => 'Other'], (int) $this->owner->id)->id;
        $this->access->flush();

        // ⚠️ AGED BEFORE THE FIRST PULL, AND THE MOVE ITSELF IS LEFT ALONE.
        // `comments.updated_at` has whole-second precision, so a row created
        // and changed inside one second carries one timestamp and the mark's
        // ids[] correctly excludes it — the same-second residual the feed's own
        // docblock describes. Putting the row in yesterday makes the mark
        // yesterday's, so what this asserts is that the TRIGGER stamped the
        // raw update, which is the whole point.
        $this->ageComment((int) $said->id);

        $cursor = $this->sync()->assertOk()->json('cursor');

        DB::table('comments')->where('id', $said->id)->update(['task_id' => $other]);

        $rows = $this->sync($cursor)->assertOk()->json('comments');

        $this->assertCount(1, $rows);
        $this->assertSame($other, $rows[0]['task_id']);
    }

    public function test_a_deleted_comment_arrives_as_a_tombstone_and_not_as_a_row(): void
    {
        $said = $this->say('Ignore this.');
        $this->ageComment((int) $said->id);

        $cursor = $this->sync()->assertOk()->json('cursor');

        $this->comments->delete(Comment::findOrFail($said->id), (int) $this->owner->id);

        $next = $this->sync($cursor)->assertOk();

        $this->assertSame([], $next->json('comments'));
        $this->assertSame([(int) $said->id], $next->json('tombstones.comment'));
    }

    // ------------------------------------------------------ writing one

    public function test_a_comment_written_from_a_phone_lands_and_comes_back_in_the_feed(): void
    {
        $response = $this->command([
            'task_id' => $this->taskId,
            'body' => 'Doors at seven. @nobody',
            'client_token' => 'tok-one',
        ]);

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame($this->taskId, $response->json('results.0.data.task_id'));

        $id = (int) $response->json('results.0.data.comment_id');
        $rows = $this->sync()->assertOk()->json('comments');

        $this->assertCount(1, $rows);
        $this->assertSame($id, $rows[0]['id']);
        $this->assertSame('Doors at seven. @nobody', $rows[0]['body']);
        $this->assertSame((int) $this->owner->id, $rows[0]['user_id']);
    }

    /**
     * ⚠️ THE TEST THIS COMMAND EXISTS TO PASS. The outbox retries a whole
     * batch, so every command before a failure runs a second time — and a
     * comment is the one act in the vocabulary where a duplicate is visible to
     * everybody on the board, for ever, with no way to tell which one to
     * delete.
     */
    public function test_the_same_token_twice_is_one_comment(): void
    {
        $first = $this->command([
            'task_id' => $this->taskId,
            'body' => 'Doors at seven.',
            'client_token' => 'tok-replay',
        ])->assertOk();

        $again = $this->command([
            'task_id' => $this->taskId,
            'body' => 'Doors at seven.',
            'client_token' => 'tok-replay',
        ], 'c2')->assertOk();

        $this->assertSame(
            (int) $first->json('results.0.data.comment_id'),
            (int) $again->json('results.0.data.comment_id')
        );
        $this->assertSame(1, DB::table('comments')->where('task_id', $this->taskId)->count());
    }

    /**
     * ⚠️ REQUIRED, NOT NULLABLE, AND THE DIFFERENCE IS THE REPLAY ABOVE. The
     * base class demands a token only from a command that mints a TASK, so
     * without this rule a client could post a comment with no protection at all
     * and discover the duplicate on somebody else's screen.
     */
    public function test_a_comment_with_no_token_is_refused(): void
    {
        $response = $this->command(['task_id' => $this->taskId, 'body' => 'Doors at seven.']);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame(422, $response->json('results.0.error.http_status'));
        $this->assertSame(0, DB::table('comments')->where('task_id', $this->taskId)->count());
    }

    public function test_an_empty_comment_is_refused(): void
    {
        $this->command([
            'task_id' => $this->taskId,
            'body' => '   ',
            'client_token' => 'tok-empty',
        ])->assertOk()->assertJsonPath('results.0.status', 'error');
    }

    /**
     * ⚠️ A TASK THIS READER CANNOT SEE IS A 404, never a 403 — the web's own
     * rule, and the reason {@see \App\Services\Api\TaskCommand::task()}
     * resolves through `visibleTo()` rather than `find()`. A refusal that said
     * "forbidden" would confirm the task exists.
     */
    public function test_a_comment_on_an_invisible_task_is_not_found(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $theirSpace = (int) $this->spaces->create(['name' => 'Theirs'], (int) $stranger->id)->id;
        $this->access->flush();

        $theirTask = $this->tasks->create($theirSpace, ['title' => 'Private'], (int) $stranger->id);
        $this->access->flush();

        $response = $this->command([
            'task_id' => (int) $theirTask->id,
            'body' => 'Not for you.',
            'client_token' => 'tok-stranger',
        ]);

        $response->assertOk();
        $this->assertSame('error', $response->json('results.0.status'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));
        $this->assertSame(0, DB::table('comments')->where('task_id', $theirTask->id)->count());
    }

    /**
     * ⚠️ A CAPTURE AND WHAT SOMEBODY SAID ABOUT IT, IN ONE BATCH, BEFORE EITHER
     * HAS REACHED THE SERVER. That is the ordinary case on a train, and it is
     * why `task_id` is declared referable — the temp id the create minted is
     * substituted before this handler ever sees an argument.
     */
    public function test_a_comment_can_name_a_task_created_in_the_same_batch(): void
    {
        $this->app['auth']->forgetGuards();

        $response = $this->postJson('/api/v1/tasks/commands', [
            'commands' => [
                [
                    'id' => 'c1',
                    'type' => 'task.create',
                    'temp_id' => 't1',
                    'args' => [
                        'space_id' => $this->spaceId,
                        'title' => 'Book the venue',
                        'client_token' => 'tok-task',
                    ],
                ],
                [
                    'id' => 'c2',
                    'type' => 'comment.create',
                    'args' => [
                        'task_id' => 't1',
                        'body' => 'Seven, not eight.',
                        'client_token' => 'tok-said',
                    ],
                ],
            ],
        ], $this->headers());

        $response->assertOk();
        $this->assertSame('ok', $response->json('results.1.status'));

        $made = (int) $response->json('results.0.data.task_id');

        $this->assertSame($made, (int) $response->json('results.1.data.task_id'));
        $this->assertSame(1, DB::table('comments')->where('task_id', $made)->count());
    }

    /**
     * ⚠️ SAYING SOMETHING IS FOLLOWING IT, which is the service's rule and not
     * this command's — the handler goes through `TaskCommentService` precisely
     * so that the follow, the mentions, the notifications and the activity
     * entry all happen exactly as they do from the web. A handler that inserted
     * the row itself would post a comment nobody is told about.
     */
    public function test_writing_a_comment_follows_the_task(): void
    {
        $this->command([
            'task_id' => $this->taskId,
            'body' => 'Doors at seven.',
            'client_token' => 'tok-follow',
        ])->assertOk();

        $this->assertDatabaseHas('followers', [
            'task_id' => $this->taskId,
            'user_id' => $this->owner->id,
        ]);
    }

    // ------------------------------------------------------------- the scope

    /**
     * ⚠️ A COMMENT IS READABLE EXACTLY WHEN ITS TASK IS, and this is that rule
     * from the other side. The stranger has a board and a task of their own;
     * nothing of theirs may appear in this reader's feed.
     */
    public function test_a_thread_on_an_invisible_task_is_not_sent(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $theirSpace = (int) $this->spaces->create(['name' => 'Theirs'], (int) $stranger->id)->id;
        $this->access->flush();

        $theirTask = $this->tasks->create($theirSpace, ['title' => 'Private'], (int) $stranger->id);
        $this->access->flush();

        $this->comments->create($theirTask, 'Not for you.', (int) $stranger->id);
        $this->access->flush();

        $rows = $this->sync()->assertOk()->json('comments');

        $this->assertSame([], $rows, 'A stranger\'s thread reached this reader\'s feed.');
    }

    /**
     * ⚠️ AND THROUGH A LINKED BOARD IT IS SENT, which is why the scope goes
     * through {@see \App\Services\Api\TaskSyncFeed::byHomeOrLink()}'s rule one
     * join further out rather than matching on `tasks.space_id`. A task whose
     * HOME board is private can still be visible on a shared one — the feed
     * sends the task, so the thread has to come with it or the drawer draws an
     * empty conversation that exists.
     */
    public function test_a_thread_arrives_through_a_board_the_task_is_merely_linked_to(): void
    {
        $shared = (int) $this->spaces->create(['name' => 'Shared'], (int) $this->owner->id)->id;
        $this->access->flush();

        $said = $this->say('Doors at seven.');

        DB::table('space_links')->insert([
            'tenant_id' => self::TENANT,
            'space_id' => $shared,
            'task_id' => $this->taskId,
            'is_home' => false,
            'is_listed' => true,
            'rank' => 'm',
            'linked_at' => now(),
        ]);

        $rows = $this->sync()->assertOk()->json('comments');

        $this->assertCount(1, $rows);
        $this->assertSame((int) $said->id, $rows[0]['id']);
    }

    /**
     * ⚠️ THE COMMENT DID NOT CHANGE; WHAT CHANGED IS WHO MAY SEE IT. The feed
     * walks `comments.updated_at`, scoped through the task — so a task moved
     * from a board this reader cannot see onto one they can arrives (its own
     * `updated_at` moved) while every comment on it sits below the cursor and
     * never does. The migration
     * `2026_09_05_130000_a_thread_follows_its_task_onto_another_board` puts a
     * trigger on `tasks.space_id` for exactly this; the raw update below is the
     * write `setHome()` makes, without the service around it.
     *
     * ⚠️ THE READER MUST ALREADY HOLD A COMMENT MARK, or the test proves
     * nothing: with no mark the feed sends every comment in scope, trigger or
     * not. So this reader says something first, and the stranger's comment is
     * aged below it.
     */
    public function test_a_thread_follows_its_task_onto_a_board_this_reader_can_see(): void
    {
        $stranger = $this->admin('stranger');
        $this->access->flush();

        $theirSpace = (int) $this->spaces->create(['name' => 'Theirs'], (int) $stranger->id)->id;
        $this->access->flush();

        $theirTask = $this->tasks->create($theirSpace, ['title' => 'Private'], (int) $stranger->id);
        $this->access->flush();

        $said = $this->comments->create($theirTask, 'Said before the move.', (int) $stranger->id);
        $this->access->flush();
        $this->ageComment((int) $said->id);

        // Aged too: in the open second it would be re-sent beside the thread.
        $this->ageComment((int) $this->say('Something of my own, so the cursor carries a comment mark.')->id);

        $cursor = $this->sync()->assertOk()->json('cursor');

        DB::table('tasks')->where('id', $theirTask->id)->update([
            'space_id' => $this->spaceId,
            'updated_at' => now(),
        ]);
        DB::table('space_links')->where('task_id', $theirTask->id)->update(['space_id' => $this->spaceId]);

        $rows = $this->sync($cursor)->assertOk()->json('comments');

        $this->assertCount(1, $rows, 'The thread did not follow its task onto the visible board.');
        $this->assertSame((int) $said->id, $rows[0]['id']);
    }
}
