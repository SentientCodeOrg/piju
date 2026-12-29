<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Comment;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Tasks\Concerns\RecordsLiveTouches;
use Tests\TestCase;

/**
 * That posting a comment actually reaches the live channel.
 *
 * ⚠️ THE HALF THAT LOOKED WIRED WAS THE OTHER HALF. "Somebody is typing" is a
 * whisper — browser to browser over the socket live.js already holds, with no
 * server, no event class and no endpoint behind it — so it worked whether or
 * not anything server-side ever broadcast. The comment itself needs a message
 * from Laravel, and the live channel was fed by `Task` model events alone:
 * a comment writes `comments` and `comment_reactions`, touches no `tasks` row,
 * and `Comment` sets UPDATED_AT = null, so there was not even an incidental
 * save to ride on. Measured behaviour: the typing notice appeared, the words
 * did not, and reopening the drawer showed them — which reads as "the socket is
 * fine, the drawer is broken".
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=live php vendor/bin/phpunit tests/Tasks/CommentLiveBroadcastTest.php
 */
final class CommentLiveBroadcastTest extends TestCase
{
    use RecordsLiveTouches;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskCommentService $comments;

    private User $owner;
    private User $mate;
    private int $spaceId = 0;
    private int $sharedSpaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        \App\Support\Settings::clearCache();

        // Before the services, which take the broadcaster as a constructor
        // argument — see the trait.
        $this->recordLiveTouches();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->comments = app(TaskCommentService::class);

        $this->owner = $this->admin('owner');
        $this->mate = $this->admin('mate');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;
        $this->sharedSpaceId = (int) $this->spaces->create(['name' => 'Comms'], (int) $this->owner->id)->id;

        $this->spaces->addMember(
            Space::find($this->spaceId),
            (int) $this->mate->id,
            SpaceMember::ROLE_COMMENTER,
            (int) $this->owner->id
        );
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Books'], (int) $this->owner->id)->id;
    }

    // ------------------------------------------------------ the write speaks

    public function test_posting_a_comment_tells_the_board(): void
    {
        $this->forgetLiveTouches();

        $this->comments->create($this->task(), 'Called the vet', (int) $this->owner->id);

        $this->assertContains($this->spaceId, $this->spacesTold());
        $this->assertContains($this->taskId, $this->tasksTold());
    }

    public function test_editing_a_comment_tells_the_board(): void
    {
        $comment = $this->comments->create($this->task(), 'Called the vet', (int) $this->owner->id);
        $this->forgetLiveTouches();

        $this->comments->edit($comment, 'Called the dentist', (int) $this->owner->id);

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    public function test_withdrawing_a_comment_tells_the_board(): void
    {
        $comment = $this->comments->create($this->task(), 'Called the vet', (int) $this->owner->id);
        $this->forgetLiveTouches();

        $this->comments->delete($comment, (int) $this->owner->id);

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    public function test_pinning_a_comment_tells_the_board(): void
    {
        $comment = $this->comments->create($this->task(), 'Read this one', (int) $this->owner->id);
        $this->forgetLiveTouches();

        $this->comments->pin($comment, (int) $this->owner->id, true);

        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    /** A reaction is a change to the thread the same way a comment is. */
    public function test_reacting_tells_the_board_both_ways(): void
    {
        $comment = $this->comments->create($this->task(), 'Called the vet', (int) $this->owner->id);

        $this->forgetLiveTouches();
        $this->assertTrue($this->comments->react($comment, (int) $this->mate->id, '👍'));
        $this->assertContains($this->spaceId, $this->spacesTold());

        $this->forgetLiveTouches();
        $this->assertFalse($this->comments->react($comment, (int) $this->mate->id, '👍'));
        $this->assertContains($this->spaceId, $this->spacesTold());
    }

    // ------------------------------------------------------- and to how many

    /**
     * ⚠️ EVERY BOARD THE CARD IS ON, ON EVERY PATH. live.js subscribes to the
     * boards on the page in front of the reader, so a message sent only to the
     * home board never reaches somebody reading the same task through a link —
     * the shared-card case the drawer's `liveConcerns` already handles at the
     * receiving end.
     *
     * ⚠️ AND ALL SIX PATHS, NOT ONLY create(). They share one call into
     * {@see \App\Services\TaskLiveBroadcaster::touchTask()}, which is exactly
     * why this matters: narrowing that one method to
     * `touch($task->space_id, $task->id)` — the obvious "simplification" — would
     * leave every other test in this file green while breaking shared cards
     * everywhere.
     */
    #[DataProvider('threadWrites')]
    public function test_a_shared_card_tells_every_board_it_is_on(string $path): void
    {
        app(TaskSpaceLinkService::class)->link(
            $this->task(),
            $this->sharedSpaceId,
            null,
            (int) $this->owner->id
        );
        $this->access->flush();

        // Made before the recording is cleared, so the fixture's own messages
        // are not mistaken for the act under test.
        $comment = $this->comments->create($this->task(), 'Called the vet', (int) $this->owner->id);

        $this->forgetLiveTouches();

        match ($path) {
            'create' => $this->comments->create($this->task(), 'And the dentist', (int) $this->owner->id),
            'edit' => $this->comments->edit($comment, 'Called the dentist', (int) $this->owner->id),
            'delete' => $this->comments->delete($comment, (int) $this->owner->id),
            'pin' => $this->comments->pin($comment, (int) $this->owner->id, true),
            'react_on' => $this->comments->react($comment, (int) $this->mate->id, '👍'),
            'react_off' => $this->reactTwice($comment),
        };

        $told = $this->spacesTold();
        $this->assertContains($this->spaceId, $told, $path . ' did not tell the home board');
        $this->assertContains($this->sharedSpaceId, $told, $path . ' did not tell the linked board');
    }

    /** @return array<string, array{0: string}> */
    public static function threadWrites(): array
    {
        return [
            'create' => ['create'],
            'edit' => ['edit'],
            'delete' => ['delete'],
            'pin' => ['pin'],
            'react on' => ['react_on'],
            'react off' => ['react_off'],
        ];
    }

    // -------------------------------------------------------- and when not to

    /**
     * ⚠️ A RETRY IS NOT A POST, so it is not a message either. The idempotent
     * path returns the comment that already exists without writing anything;
     * announcing there would wake every open drawer on the board for a request
     * that changed nothing.
     */
    public function test_an_idempotent_retry_says_nothing(): void
    {
        $this->comments->create($this->task(), 'Called the vet', (int) $this->owner->id, [], 'tok-1');

        $this->forgetLiveTouches();

        $this->comments->create($this->task(), 'Called the vet', (int) $this->owner->id, [], 'tok-1');

        $this->assertSame([], $this->live->touched);
        $this->assertSame(1, Comment::where('task_id', $this->taskId)->count());
    }

    /**
     * ⚠️ AND NEITHER IS A REACTION THAT WAS ALREADY THERE. `uq_comment_reaction`
     * breaks the tie when two tabs press at once, and the loser's INSERT is
     * caught and swallowed — nothing was written, so nothing may be announced.
     * Before this the touch sat below the try/catch and fired for both racers.
     *
     * ⚠️ THE ROW HAS TO APPEAR BETWEEN THE READ AND THE WRITE, which is the
     * only interleaving that reaches the catch at all — planted before the call
     * it is simply found and withdrawn, which is the other branch entirely and
     * what a first attempt at this test asserted. A query listener is the
     * precise way to land it there: it fires when react()'s own SELECT on
     * `comment_reactions` comes back, and the INSERT two lines later is then
     * refused by the index exactly as the second tab's would be.
     */
    public function test_a_reaction_that_lost_the_race_says_nothing(): void
    {
        $comment = $this->comments->create($this->task(), 'Called the vet', (int) $this->owner->id);
        $mateId = (int) $this->mate->id;
        $planted = false;

        DB::listen(function ($query) use (&$planted, $comment, $mateId): void {
            if ($planted || !str_contains($query->sql, 'comment_reactions')) {
                return;
            }

            if (!str_starts_with(ltrim(strtolower($query->sql)), 'select')) {
                return;
            }

            $planted = true;

            DB::table('comment_reactions')->insert([
                'comment_id' => (int) $comment->id,
                'user_id' => $mateId,
                'emoji' => '🎉',
                'created_at' => now(),
            ]);
        });

        $this->forgetLiveTouches();

        // Answered "it is on", which is the right answer for both racers.
        $this->assertTrue($this->comments->react($comment, $mateId, '🎉'));

        $this->assertTrue($planted, 'The race was never staged.');
        $this->assertSame([], $this->live->touched);
        $this->assertSame(
            1,
            DB::table('comment_reactions')->where('comment_id', (int) $comment->id)->count()
        );
    }

    // ------------------------------------------------------------- plumbing

    private function reactTwice(Comment $comment): void
    {
        $this->comments->react($comment, (int) $this->mate->id, '👍');
        $this->forgetLiveTouches();
        $this->comments->react($comment, (int) $this->mate->id, '👍');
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
