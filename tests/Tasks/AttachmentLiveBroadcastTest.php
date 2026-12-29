<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Attachment;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskAttachmentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\Tasks\Concerns\RecordsLiveTouches;
use Tests\TestCase;

/**
 * That attaching a file actually reaches the live channel.
 *
 * ⚠️ THE SAME HOLE {@see CommentLiveBroadcastTest} CLOSES, one table over. The
 * live channel is fed by `Task` model events alone
 * ({@see \App\Providers\TasksServiceProvider::registerTaskLiveBroadcaster()}),
 * and an attachment writes `attachments` and never touches the `tasks` row — so
 * a colleague dropping a receipt on the task somebody had open was invisible to
 * them until the drawer was reopened. Found while fixing the comment side; the
 * failure looks identical from a reader's seat and has the same cause.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=live php vendor/bin/phpunit tests/Tasks/AttachmentLiveBroadcastTest.php
 */
final class AttachmentLiveBroadcastTest extends TestCase
{
    use RecordsLiveTouches;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskAttachmentService $files;

    private User $owner;
    private int $spaceId = 0;
    private int $sharedSpaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');

        \App\Support\Settings::clearCache();

        // Before the services, which take the broadcaster as a constructor
        // argument — see the trait.
        $this->recordLiveTouches();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->files = app(TaskAttachmentService::class);

        $this->owner = $this->admin('owner');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->sharedSpaceId = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Books'], (int) $this->owner->id)->id;
    }

    // ------------------------------------------------------ the write speaks

    public function test_attaching_a_file_tells_the_board(): void
    {
        $this->forgetLiveTouches();

        $this->store();

        $this->assertContains($this->spaceId, $this->spacesTold());
        $this->assertContains($this->taskId, $this->tasksTold());
    }

    public function test_removing_a_file_tells_the_board(): void
    {
        $attachment = $this->store();
        $this->forgetLiveTouches();

        $this->files->delete($attachment, (int) $this->owner->id, $this->task());

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    /**
     * ⚠️ EVERY BOARD THE CARD IS ON, for the reason the comment side states:
     * live.js subscribes to the boards on the page in front of the reader, so a
     * message sent only to the home board never reaches somebody reading the
     * same task through a link.
     */
    public function test_a_shared_card_tells_every_board_it_is_on(): void
    {
        $this->linkToSharedBoard();

        $this->forgetLiveTouches();

        $this->store();

        $told = $this->spacesTold();
        $this->assertContains($this->spaceId, $told);
        $this->assertContains($this->sharedSpaceId, $told);
    }

    public function test_removing_a_file_from_a_shared_card_tells_every_board(): void
    {
        $this->linkToSharedBoard();
        $attachment = $this->store();
        $this->forgetLiveTouches();

        $this->files->delete($attachment, (int) $this->owner->id, $this->task());

        $told = $this->spacesTold();
        $this->assertContains($this->spaceId, $told);
        $this->assertContains($this->sharedSpaceId, $told);
    }

    // -------------------------------------------------------- and when not to

    /**
     * ⚠️ A REFUSED UPLOAD SAYS NOTHING. `photo.pdf.exe` never reaches a row, so
     * waking every open drawer on the board for it would be a live update about
     * a file that does not exist.
     *
     * ⚠️ THE REFUSAL IS ASSERTED OUTSIDE THE `try`, DELIBERATELY. PHPUnit's
     * `AssertionFailedError` extends `PHPUnit\Framework\Exception`, which
     * extends `\RuntimeException` — so a `$this->fail()` written INSIDE the try
     * is caught and discarded by the very catch below it, and the guard against
     * a future store() that stopped refusing this name would be dead code.
     */
    public function test_a_refused_upload_says_nothing(): void
    {
        $this->forgetLiveTouches();

        $refused = false;

        try {
            $this->files->store(
                $this->task(),
                UploadedFile::fake()->create('photo.pdf.exe', 4),
                (int) $this->owner->id
            );
        } catch (\RuntimeException $e) {
            // The refusal is what this test is about; the message is
            // AttachmentRoundTripTest's business.
            $refused = true;
        }

        $this->assertTrue($refused, 'The upload should have been refused.');
        $this->assertSame([], $this->live->touched);
    }

    /**
     * ⚠️ AND duplicateTo() SAYS NOTHING EITHER, which is the claim
     * {@see TaskAttachmentService::store()}'s comment makes and nothing held
     * until now. Its only caller is SectionDuplicator, whose target task was
     * created earlier in the same unit of work — `Task::created` has already
     * touched that board, so a second message would say nothing the create did
     * not. Asserted against a target that ALREADY EXISTS, so the create's own
     * touch cannot be mistaken for one of this method's.
     */
    public function test_copying_a_file_onto_another_task_says_nothing(): void
    {
        $source = $this->store();

        $targetId = (int) $this->tasks->create(
            $this->spaceId,
            ['title' => 'The copy'],
            (int) $this->owner->id
        )->id;

        $this->forgetLiveTouches();

        $copy = $this->files->duplicateTo(
            $source,
            Task::query()->findOrFail($targetId),
            (int) $this->owner->id
        );

        $this->assertNotNull($copy);
        $this->assertSame([], $this->live->touched);
    }

    // ------------------------------------------------------------- plumbing

    private function linkToSharedBoard(): void
    {
        app(TaskSpaceLinkService::class)->link(
            $this->task(),
            $this->sharedSpaceId,
            null,
            (int) $this->owner->id
        );
        $this->access->flush();
    }

    private function store(string $name = 'receipt.pdf'): Attachment
    {
        return $this->files->store(
            $this->task(),
            UploadedFile::fake()->create($name, 12, 'application/pdf'),
            (int) $this->owner->id
        );
    }

    private function task(): Task
    {
        return Task::query()->findOrFail($this->taskId);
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
