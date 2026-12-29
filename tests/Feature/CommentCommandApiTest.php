<?php

namespace Tests\Feature;

use App\Models\Attachment;
use App\Models\Comment;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskAttachmentService;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * `comment.update` / `comment.delete` over `POST /api/v1/tasks/commands` —
 * the thread's other two verbs, beside the `comment.create` `TaskCommandApiTest`
 * already exercises end to end.
 *
 * Scoped to what is NEW here rather than repeating `comment.create`'s own
 * ground:
 *
 *   - neither mints, so neither needs a `temp_id` or an adoption path — the
 *     part {@see \App\Services\Api\TaskCommandRegistry} was hard about for
 *     `note.create`/`block.create`, and this batch gets for free;
 *   - the 404-never-403 split through {@see \App\Services\Api\TaskCommand::comment()},
 *     resolved through `Comment::visibleTo()` and never `find()`;
 *   - `comment.update` refuses anybody but the comment's own author, and
 *     stamps `edited_at`;
 *   - `comment.delete` is soft and replay-safe, and its right is narrower
 *     than an editor's: the author, or a space OWNER.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Feature/CommentCommandApiTest.php
 */
final class CommentCommandApiTest extends TestCase
{
    use BuildsTaskSchema;

    private const ENDPOINT = '/api/v1/tasks/commands';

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

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Book the venue'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    // ------------------------------------------------------------- helpers

    /**
     * @param array<string, mixed> $extra
     * @return array<string, string>
     */
    private function headers(User $user, array $extra = []): array
    {
        return array_merge(
            ['Authorization' => 'Bearer ' . $user->createToken('probe')->plainTextToken],
            $extra
        );
    }

    /**
     * @param array<int, array<string, mixed>> $commands
     */
    private function postCommands(User $user, array $commands): TestResponse
    {
        return $this->postJson(self::ENDPOINT, ['commands' => $commands], $this->headers($user));
    }

    /** The owner's own membership, restored after a request made as somebody else. */
    private function asOwnerAgain(): void
    {
        TenantContext::apply(TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);
    }

    // -------------------------------------------------------- comment.update

    public function test_an_update_rewrites_the_body_and_stamps_edited_at(): void
    {
        $task = Task::findOrFail($this->taskId);
        $comment = $this->comments->create($task, 'First draft.', (int) $this->owner->id);
        $this->assertNull($comment->edited_at);

        $response = $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'comment.update', 'args' => [
                'comment_id' => (int) $comment->id,
                'body' => 'Second draft, tidied up.',
            ]],
        ]);

        $response->assertOk()->assertJsonPath('results.0.status', 'ok');
        $response->assertJsonPath('results.0.data.comment_id', (int) $comment->id);
        $response->assertJsonPath('results.0.data.task_id', $this->taskId);

        $saved = Comment::findOrFail((int) $comment->id);

        $this->assertSame('Second draft, tidied up.', $saved->body);
        $this->assertNotNull($saved->edited_at);
        $this->assertSame(
            $saved->edited_at->toIso8601String(),
            $response->json('results.0.data.edited_at'),
            'the answer must carry the same stamp the row was saved with, for the client to write straight back'
        );
    }

    public function test_an_update_by_someone_other_than_the_author_is_403_not_404(): void
    {
        $task = Task::findOrFail($this->taskId);
        $comment = $this->comments->create($task, 'Mine to say.', (int) $this->owner->id);

        $editor = $this->admin('editor');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $editor->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $response = $this->postCommands($editor, [
            ['id' => 'c1', 'type' => 'comment.update', 'args' => [
                'comment_id' => (int) $comment->id,
                'body' => 'Putting words in the owner\'s mouth.',
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('forbidden', $response->json('results.0.error.code'));
        $this->assertSame(403, $response->json('results.0.error.http_status'));

        $this->asOwnerAgain();
        $this->assertSame('Mine to say.', Comment::findOrFail((int) $comment->id)->body);
    }

    public function test_an_update_to_a_comment_on_an_invisible_task_is_a_404_not_a_leak(): void
    {
        $task = Task::findOrFail($this->taskId);
        $comment = $this->comments->create($task, 'Secret.', (int) $this->owner->id);

        $stranger = $this->admin('stranger');
        $this->access->flush();

        $response = $this->postCommands($stranger, [
            ['id' => 'c1', 'type' => 'comment.update', 'args' => [
                'comment_id' => (int) $comment->id,
                'body' => 'Prying.',
            ]],
        ]);

        $response->assertOk();
        $this->assertSame('not_found', $response->json('results.0.error.code'));
        $this->assertSame(404, $response->json('results.0.error.http_status'));

        $this->asOwnerAgain();
        $this->assertSame('Secret.', Comment::findOrFail((int) $comment->id)->body);
    }

    // -------------------------------------------------------- comment.delete

    public function test_a_delete_bins_the_comment_and_a_replay_answers_404(): void
    {
        $task = Task::findOrFail($this->taskId);
        $comment = $this->comments->create($task, 'Withdrawing this.', (int) $this->owner->id);

        $command = ['id' => 'c1', 'type' => 'comment.delete', 'args' => ['comment_id' => (int) $comment->id]];

        $this->postCommands($this->owner, [$command])
            ->assertOk()
            ->assertJsonPath('results.0.status', 'ok')
            ->assertJsonPath('results.0.data.comment_id', (int) $comment->id);

        $this->assertNull(Comment::find((int) $comment->id));
        $this->assertNotNull(Comment::withTrashed()->findOrFail((int) $comment->id)->deleted_at, 'the bin is soft');

        $this->app['auth']->forgetGuards();

        // Not the first answer repeated — `Comment::visibleTo()` excludes a
        // trashed row, so the second application 404s rather than deleting
        // anything twice, `note.delete`'s own story.
        $replay = $this->postCommands($this->owner, [$command]);

        $replay->assertOk();
        $this->assertSame('not_found', $replay->json('results.0.error.code'));
        $this->assertSame(404, $replay->json('results.0.error.http_status'));
    }

    public function test_the_author_may_delete_their_own_without_being_an_owner(): void
    {
        $task = Task::findOrFail($this->taskId);
        $commenter = $this->admin('commenter');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $commenter->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $comment = $this->comments->create($task, 'My own line.', (int) $commenter->id);

        $response = $this->postCommands($commenter, [
            ['id' => 'c1', 'type' => 'comment.delete', 'args' => ['comment_id' => (int) $comment->id]],
        ]);

        $response->assertOk()->assertJsonPath('results.0.status', 'ok');
        $this->asOwnerAgain();
        $this->assertNull(Comment::find((int) $comment->id));
    }

    /**
     * ⚠️ THE RIGHT IS AN OWNER'S, NOT AN EDITOR'S — narrower than
     * `note.delete`'s and worth its own test: removing somebody else's
     * comment is a moderation power, and `TaskCommentService::delete()`
     * checks `roleInTask() === ROLE_OWNER` rather than the editor gate
     * every other write here uses.
     */
    public function test_an_editor_who_did_not_write_it_may_not_delete_somebody_elses_comment(): void
    {
        $task = Task::findOrFail($this->taskId);
        $comment = $this->comments->create($task, 'Not the editor\'s to remove.', (int) $this->owner->id);

        $editor = $this->admin('editor');
        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $editor->id,
            SpaceMember::ROLE_EDITOR,
            (int) $this->owner->id
        );
        $this->access->flush();

        $response = $this->postCommands($editor, [
            ['id' => 'c1', 'type' => 'comment.delete', 'args' => ['comment_id' => (int) $comment->id]],
        ]);

        $response->assertOk();
        $this->assertSame('forbidden', $response->json('results.0.error.code'));

        $this->asOwnerAgain();
        $this->assertNotNull(Comment::find((int) $comment->id));
    }

    // ------------------------------------------- comment.create + attachment_ids

    /** Uploaded first — the rule `CreateComment`'s docblock states — so the id is real. */
    private function upload(Task $task, string $name = 'receipt.pdf'): int
    {
        Storage::fake('local');

        return (int) app(TaskAttachmentService::class)
            ->store($task, UploadedFile::fake()->create($name, 12, 'application/pdf'), (int) $this->owner->id)
            ->id;
    }

    /**
     * @param array<int, int> $ids
     * @return array<string, mixed>
     */
    private function say(array $ids, string $token = 'tok-files-1', ?int $taskId = null): array
    {
        return ['id' => 'c1', 'type' => 'comment.create', 'args' => [
            'task_id' => $taskId ?? $this->taskId,
            'body' => 'The receipts.',
            'client_token' => $token,
            'attachment_ids' => $ids,
        ]];
    }

    public function test_a_create_ties_the_uploaded_files_and_a_replay_ties_nothing_twice(): void
    {
        $task = Task::findOrFail($this->taskId);
        $a = $this->upload($task, 'a.pdf');
        $b = $this->upload($task, 'b.pdf');

        $first = $this->postCommands($this->owner, [$this->say([$a, $b])]);
        $first->assertOk()->assertJsonPath('results.0.status', 'ok');
        $commentId = (int) $first->json('results.0.data.comment_id');

        $this->assertSame([$commentId, $commentId], [
            (int) Attachment::findOrFail($a)->comment_id,
            (int) Attachment::findOrFail($b)->comment_id,
        ]);

        // The same batch retried whole: answered with the comment that exists.
        $this->app['auth']->forgetGuards();
        $replay = $this->postCommands($this->owner, [$this->say([$a, $b])]);

        $replay->assertOk()->assertJsonPath('results.0.status', 'ok');
        $this->assertSame($commentId, (int) $replay->json('results.0.data.comment_id'));
        $this->assertSame(1, Comment::query()->where('task_id', $this->taskId)->count());
        $this->assertSame($commentId, (int) Attachment::findOrFail($a)->comment_id);

        // And a file already on that comment is not moved by a second one naming it.
        $this->app['auth']->forgetGuards();
        $other = $this->postCommands($this->owner, [$this->say([$a], 'tok-files-2')]);
        $other->assertOk()->assertJsonPath('results.0.status', 'ok');
        $this->assertSame($commentId, (int) Attachment::findOrFail($a)->comment_id);
    }

    public function test_a_retry_after_a_first_run_that_died_before_its_files_still_ties_them(): void
    {
        $task = Task::findOrFail($this->taskId);
        $file = $this->upload($task);

        // The first run saved the comment and died before carry(): same token, no files.
        $saved = $this->comments->create($task, 'The receipts.', (int) $this->owner->id, [], 'tok-files-1');

        $this->app['auth']->forgetGuards();
        $this->postCommands($this->owner, [$this->say([$file])])
            ->assertOk()
            ->assertJsonPath('results.0.status', 'ok')
            ->assertJsonPath('results.0.data.comment_id', (int) $saved->id);

        $this->assertSame((int) $saved->id, (int) Attachment::findOrFail($file)->comment_id);
    }

    public function test_an_edit_by_someone_other_than_the_author_ties_no_file(): void
    {
        $task = Task::findOrFail($this->taskId);
        $comment = $this->comments->create($task, 'Mine to say.', (int) $this->owner->id);
        $file = $this->upload($task);

        $editor = $this->admin('editor');
        $this->spaces->addMember(Space::find($this->spaceId), (int) $editor->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->access->flush();

        $response = $this->postCommands($editor, [
            ['id' => 'c1', 'type' => 'comment.update', 'args' => [
                'comment_id' => (int) $comment->id,
                'body' => 'Mine to say.',
                'attachment_ids' => [$file],
            ]],
        ]);

        $this->assertSame('forbidden', $response->json('results.0.error.code'));

        $this->asOwnerAgain();
        $this->assertNull(Attachment::findOrFail($file)->comment_id);
    }

    public function test_a_create_leaves_a_file_on_another_task_alone(): void
    {
        $elsewhere = $this->tasks->create($this->spaceId, ['title' => 'Other'], (int) $this->owner->id);
        $this->access->flush();
        $foreign = $this->upload($elsewhere);

        $this->postCommands($this->owner, [$this->say([$foreign])])
            ->assertOk()
            ->assertJsonPath('results.0.status', 'ok');

        $this->assertNull(Attachment::findOrFail($foreign)->comment_id);
    }

    public function test_a_create_leaves_a_file_in_another_workspace_alone(): void
    {
        $other = $this->secondWorkspace('Elsewhere', $this->owner);
        TenantContext::actIn($other);
        $this->access->flush();
        $space = $this->spaces->create(['name' => 'Theirs'], (int) $this->owner->id);
        $this->access->flush();
        $theirs = $this->tasks->create((int) $space->id, ['title' => 'Theirs'], (int) $this->owner->id);
        $foreign = $this->upload($theirs);

        $this->asOwnerAgain();
        $this->access->flush();

        $this->postCommands($this->owner, [$this->say([$foreign])])
            ->assertOk()
            ->assertJsonPath('results.0.status', 'ok');

        TenantContext::actIn($other);
        $this->assertNull(Attachment::findOrFail($foreign)->comment_id);
    }

    public function test_a_create_naming_more_files_than_a_comment_carries_is_invalid(): void
    {
        $response = $this->postCommands($this->owner, [$this->say(range(1, TaskCommentService::MAX_CARRIED + 1))]);

        $response->assertOk();
        $this->assertSame('invalid_args', $response->json('results.0.error.code'));
        $this->assertSame(0, Comment::query()->where('task_id', $this->taskId)->count());
    }

    public function test_an_update_ties_a_newly_uploaded_file(): void
    {
        $task = Task::findOrFail($this->taskId);
        $comment = $this->comments->create($task, 'Called the vet.', (int) $this->owner->id);
        $file = $this->upload($task);

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'comment.update', 'args' => [
                'comment_id' => (int) $comment->id,
                'body' => 'Called the vet, see attached.',
                'attachment_ids' => [$file],
            ]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->assertSame((int) $comment->id, (int) Attachment::findOrFail($file)->comment_id);
    }

    public function test_the_feed_says_which_comment_carried_a_file(): void
    {
        $task = Task::findOrFail($this->taskId);
        $loose = $this->upload($task, 'loose.pdf');
        $carried = $this->upload($task, 'carried.pdf');

        $commentId = (int) $this->postCommands($this->owner, [$this->say([$carried])])->json('results.0.data.comment_id');

        $this->app['auth']->forgetGuards();
        $rows = collect((array) $this->getJson('/api/v1/tasks/sync', $this->headers($this->owner))->assertOk()->json('attachments'));

        $this->assertNull($rows->firstWhere('id', $loose)['comment_id']);
        $this->assertSame($commentId, $rows->firstWhere('id', $carried)['comment_id']);
    }

    // ------------------------------------------------------------- the feed

    /**
     * The other half of the round trip: an edit reaches every other device
     * through `comments`' own incremental walk, carrying the `edited_at`
     * this command stamped, and a withdrawn line reaches them through the
     * `comment` tombstone bucket rather than by quietly ceasing to appear.
     */
    public function test_an_edited_comment_reaches_the_feed_with_edited_at_and_a_deleted_one_reaches_its_tombstone(): void
    {
        $task = Task::findOrFail($this->taskId);
        $comment = $this->comments->create($task, 'Original.', (int) $this->owner->id);

        $this->postCommands($this->owner, [
            ['id' => 'c1', 'type' => 'comment.update', 'args' => [
                'comment_id' => (int) $comment->id, 'body' => 'Corrected.',
            ]],
        ])->assertOk();

        $this->app['auth']->forgetGuards();
        $feed = $this->getJson('/api/v1/tasks/sync', $this->headers($this->owner))->assertOk();

        $row = collect((array) $feed->json('comments'))->firstWhere('id', (int) $comment->id);

        $this->assertNotNull($row, 'the edited comment must ride the feed');
        $this->assertSame('Corrected.', $row['body']);
        $this->assertNotNull($row['edited_at'], 'the feed must carry the stamp this command wrote');

        $this->app['auth']->forgetGuards();
        $this->postCommands($this->owner, [
            ['id' => 'c2', 'type' => 'comment.delete', 'args' => ['comment_id' => (int) $comment->id]],
        ])->assertOk()->assertJsonPath('results.0.status', 'ok');

        $this->app['auth']->forgetGuards();
        $after = $this->getJson('/api/v1/tasks/sync', $this->headers($this->owner))->assertOk();

        $this->assertContains((int) $comment->id, (array) $after->json('tombstones.comment'));
    }
}
