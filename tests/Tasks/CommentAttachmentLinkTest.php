<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * A file the comment box carries actually reaches the comment.
 *
 * ⚠️ THE DEFECT THIS CLOSES. `TaskAttachmentService::store()` leaves a
 * freshly-uploaded file's `comment_id` null — it is a row on the TASK until
 * something ties it to the comment that carried it,
 * {@see \App\Services\TaskCommentService::carry()}. `CommentRequest` has
 * always validated `attachment_ids` for BOTH `store()` and `update()`, but
 * until this round `CommentController::update()` read the field and threw it
 * away — {@see \App\Services\TaskCommentService::edit()} took no such
 * parameter at all, so a file chipped into the edit box (the vanilla's own
 * "ONE box", reused for composing and editing alike — `task-drawer.js:
 * 12600-12603`) stayed exactly as orphaned as one nobody ever told a comment
 * about. This test drives both HTTP endpoints the React composer and editor
 * actually call, and proves the row's `comment_id` actually changes — a
 * mocked seam, or an assertion on the request alone, would not have caught
 * either half of this.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/CommentAttachmentLinkTest.php
 */
final class CommentAttachmentLinkTest extends TestCase
{
    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Books'], (int) $this->owner->id)->id;
    }

    public function test_posting_a_comment_ties_the_chipped_files_id_to_it(): void
    {
        $attachmentId = $this->upload('receipt.pdf');

        $response = $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/comments', [
                'body' => 'Here is the receipt',
                'attachment_ids' => [$attachmentId],
            ])
            ->assertStatus(200);

        $commentId = (int) $response->json('comment_id');

        $this->assertSame(
            $commentId,
            (int) DB::table('attachments')->where('id', $attachmentId)->value('comment_id')
        );
    }

    /**
     * ⚠️ THIS ROUND'S OWN FIX. Before it, `CommentController::update()` never
     * read `attachment_ids` at all, so this assertion would have failed with
     * `comment_id` still `null` — the exact orphan the paperclip's brief
     * names.
     */
    public function test_saving_a_comment_edit_ties_a_newly_chipped_files_id_to_it(): void
    {
        $commentId = (int) $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/comments', ['body' => 'Called the vet'])
            ->json('comment_id');

        $attachmentId = $this->upload('note.pdf');

        $this->actingAs($this->owner)
            ->postJson('/comments/' . $commentId . '/update', [
                'body' => 'Called the vet, see attached',
                'attachment_ids' => [$attachmentId],
            ])
            ->assertStatus(200);

        $this->assertSame(
            $commentId,
            (int) DB::table('attachments')->where('id', $attachmentId)->value('comment_id')
        );
    }

    /**
     * ⚠️ SCOPED, NOT A FREE MOVE — `carry()`'s own guard, exercised through
     * the edit path this round added it to. An id already tied to one
     * comment must not be handed to a DIFFERENT one by an edit that happens
     * to name it, same as `create()` already relies on.
     */
    public function test_editing_does_not_move_a_file_already_tied_to_another_comment(): void
    {
        $firstAttachmentId = $this->upload('first.pdf');

        $firstCommentId = (int) $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/comments', [
                'body' => 'First comment',
                'attachment_ids' => [$firstAttachmentId],
            ])
            ->json('comment_id');

        $secondCommentId = (int) $this->actingAs($this->owner)
            ->postJson('/items/' . $this->taskId . '/comments', ['body' => 'Second comment'])
            ->json('comment_id');

        $this->actingAs($this->owner)
            ->postJson('/comments/' . $secondCommentId . '/update', [
                'body' => 'Second comment, edited',
                'attachment_ids' => [$firstAttachmentId],
            ])
            ->assertStatus(200);

        $this->assertSame(
            $firstCommentId,
            (int) DB::table('attachments')->where('id', $firstAttachmentId)->value('comment_id')
        );
    }

    private function upload(string $name): int
    {
        $response = $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->create($name, 12, 'application/pdf'),
            ])
            ->assertStatus(200);

        return (int) $response->json('attachment_id');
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
