<?php

namespace Tests\Tasks;

use App\Models\Comment;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\DataExport;
use App\Services\OverviewDigest;
use App\Services\TaskAccessService;
use App\Services\TaskCommentService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskRuleViolation;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskUsageReport;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\Tasks\Concerns\RecordsLiveTouches;
use Tests\TestCase;

/**
 * A personal note on a task — a comment only its author reads
 * (dev-docs/2026-11-10-personal-notes-on-a-task.md §3, the leak test).
 *
 * ⚠️ ONE FIXTURE, EVERY SURFACE. A task three people see: an ordinary comment
 * that mentions B, then a newer personal note by A that mentions B and whose
 * body is a sentinel, with a reaction by A on it. The tests then read it as B
 * and as the board's owner. A surface that forgets the global scope shows the
 * sentinel, so removing the scope from `Comment` must turn these red.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/PersonalNotesTest.php
 */
final class PersonalNotesTest extends TestCase
{
    use BuildsTaskSchema;
    use RecordsLiveTouches;

    private const SENTINEL = 'SENTINEL-the-vet-is-overcharging-us';

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskCommentService $comments;

    private User $owner;
    private User $author;
    private User $reader;
    private int $spaceId = 0;
    private int $taskId = 0;
    private int $noteId = 0;
    private int $ordinaryId = 0;

    /** @var array<string, int> What the world looked like before the note. */
    private array $before = [];

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        // Before the services, which take the broadcaster in their constructor.
        $this->recordLiveTouches();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));
        $this->comments = app(TaskCommentService::class);

        $this->owner = $this->admin('owner');
        $this->author = $this->admin('author');
        $this->reader = $this->admin('reader');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id)->id;

        foreach ([[$this->author, SpaceMember::ROLE_EDITOR], [$this->reader, SpaceMember::ROLE_COMMENTER]] as [$user, $role]) {
            $this->spaces->addMember(Space::find($this->spaceId), (int) $user->id, $role, (int) $this->owner->id);
        }
        $this->access->flush();

        $this->taskId = (int) $tasks->create($this->spaceId, ['title' => 'Book the vet'], (int) $this->owner->id)->id;
        $this->access->flush();

        $task = Task::findOrFail($this->taskId);
        $this->ordinaryId = (int) $this->comments->create($task, 'Hello <@' . $this->reader->id . '>', (int) $this->owner->id)->id;

        $this->comments->create($task, 'An ordinary remark', (int) $this->author->id);

        $this->before = $this->measure();
        $this->assertGreaterThanOrEqual(1, $this->before['total'], 'a zero baseline would make equal counts mean nothing');
        $this->assertGreaterThanOrEqual(1, $this->before['author_count']);
        $this->forgetLiveTouches();

        $note = $this->comments->create(
            $task,
            self::SENTINEL . ' <@' . $this->reader->id . '>',
            (int) $this->author->id,
            [],
            'tok-note',
            true
        );
        $this->noteId = (int) $note->id;
        $this->assertTrue($this->comments->react($note, (int) $this->author->id, '👍'));
    }

    // ------------------------------------------------------------- helpers

    /** @return array<string, int> */
    private function measure(): array
    {
        $report = app(TaskUsageReport::class);

        return [
            'alerts' => DB::table('alerts')->where('user_id', $this->reader->id)->count(),
            'activity' => DB::table('activity')->where('task_id', $this->taskId)->count(),
            'followers' => DB::table('followers')->where('task_id', $this->taskId)->count(),
            'total' => (int) $report->totals()['comments'],
            'author_count' => (int) (array_column($report->rows(), 'comments', 'user_id')[(int) $this->author->id] ?? 0),
        ];
    }

    private function actAs(User $user): void
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();
        TenantContext::apply(TenantContext::membershipsFor((int) $user->id), self::TENANT);
    }

    /**
     * @param array<int, string> $abilities
     * @return array<string, string>
     */
    private function headers(User $user, array $abilities = ['*']): array
    {
        return ['Authorization' => 'Bearer ' . $user->createToken('probe', $abilities)->plainTextToken];
    }

    private function sync(User $user, ?string $cursor = null): TestResponse
    {
        Route::getRoutes()->getByName('api.v1.tasks.sync')?->flushController();
        $this->actAs($user);

        return $this->getJson('/api/v1/tasks/sync' . ($cursor === null ? '' : '?cursor=' . urlencode($cursor)), $this->headers($user))->assertOk();
    }

    private function drawer(User $user): TestResponse
    {
        $this->actAs($user);

        return $this->getJson("/api/v1/tasks/{$this->taskId}", $this->headers($user, [DeviceTokens::READ]))->assertOk();
    }

    /** @param array<string, mixed> $args */
    private function command(User $user, string $type, array $args): TestResponse
    {
        $this->actAs($user);

        return $this->postJson('/api/v1/tasks/commands', ['commands' => [['id' => 'c1', 'type' => $type, 'args' => $args]]], $this->headers($user));
    }

    private function mcp(User $user, string $tool, array $arguments = []): TestResponse
    {
        $this->actAs($user);

        return $this->postJson('/api/mcp', [
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => ['name' => $tool, 'arguments' => (object) $arguments],
        ], $this->headers($user, [DeviceTokens::MCP]));
    }

    /** @return array<int, array<string, mixed>> */
    private function dbComments(): array
    {
        return DB::table('comments')->where('task_id', $this->taskId)->orderBy('id')->get()->map(fn ($r) => (array) $r)->all();
    }

    // ------------------------------------------------------ nobody else reads

    /** @return array<string, array{0: string}> */
    public static function strangers(): array
    {
        return ['a colleague' => ['reader'], 'the board owner' => ['owner']];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('strangers')]
    public function test_the_drawer_the_feed_and_mcp_never_carry_the_note(string $who): void
    {
        $user = $this->$who;

        $drawer = $this->drawer($user);
        $this->assertStringNotContainsString(self::SENTINEL, $drawer->getContent());
        $this->assertNotContains($this->noteId, array_column($drawer->json('task.comments'), 'id'));
        $this->assertContains($this->ordinaryId, array_column($drawer->json('task.comments'), 'id'));

        // A full pull. The ordinary comment must be in the same answer, or the absence proves nothing.
        $full = $this->sync($user);
        $this->assertStringNotContainsString(self::SENTINEL, $full->getContent());
        $this->assertNotContains($this->noteId, array_column($full->json('comments'), 'id'));
        $this->assertContains($this->ordinaryId, array_column($full->json('comments'), 'id'));
        $this->assertNotContains($this->noteId, array_filter(array_column($full->json('attachments'), 'comment_id')));

        // Its reactions ride the comment rows: the author's thumbs-up on the note is on no row B or the owner gets.
        $reactions = array_merge(...array_column($full->json('comments'), 'reactions'));
        $this->assertNotContains(['user_id' => (int) $this->author->id, 'emoji' => '👍'], $reactions);

        $mcp = $this->mcp($user, 'get_task', ['task_id' => $this->taskId]);
        $this->assertStringNotContainsString(self::SENTINEL, $mcp->getContent());
        $this->assertContains($this->ordinaryId, array_column((array) $mcp->json('result.structuredContent.comments'), 'id'));
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('strangers')]
    public function test_an_incremental_pull_from_before_the_note_does_not_carry_it(string $who): void
    {
        $user = $this->$who;

        // The cursor is minted now; the author then writes a SECOND note and an ORDINARY comment.
        $first = $this->sync($user);
        $task = Task::findOrFail($this->taskId);
        $second = $this->comments->create($task, self::SENTINEL . ' two', (int) $this->author->id, [], 'tok-two', true);
        $this->comments->edit($second, self::SENTINEL . ' three', (int) $this->author->id);
        $ordinary = $this->comments->create($task, 'Visible to all', (int) $this->author->id);
        DB::table('comments')->where('task_id', $this->taskId)->update(['updated_at' => now()->addMinute()]);

        $again = $this->sync($user, (string) $first->json('cursor'));

        $this->assertContains((int) $ordinary->id, array_column((array) $again->json('comments'), 'id'), 'the pull must carry what changed');
        $this->assertStringNotContainsString(self::SENTINEL, $again->getContent());
        $this->assertNotContains((int) $second->id, array_column((array) $again->json('comments'), 'id'));
        $this->assertNotContains($this->noteId, array_column((array) $again->json('comments'), 'id'));
    }

    public function test_the_overview_digest_the_export_and_the_report_hold_nothing_of_it(): void
    {
        $this->actAs($this->reader);
        $found = app(OverviewDigest::class)->mentions((int) $this->reader->id);
        $this->assertNotEmpty($found, 'the ordinary mention must still be a card');
        $this->assertStringNotContainsString(self::SENTINEL, json_encode($found));

        // A file and a reaction naming the note, as raw rows: neither may leave in the export.
        DB::table('attachments')->insert([
            'task_id' => $this->taskId, 'comment_id' => $this->noteId, 'filename' => 'f.pdf', 'original_name' => 'f.pdf',
            'mime_type' => 'application/pdf', 'size_bytes' => 1, 'storage_path' => 'tasks/x/f.pdf',
            'uploaded_by' => $this->author->id, 'created_at' => now(),
        ]);
        $this->actAs($this->owner);
        $export = app(DataExport::class)->workspace(self::TENANT);

        $this->assertStringNotContainsString(self::SENTINEL, json_encode($export));
        $this->assertNotContains($this->noteId, array_column($export['tables']['comments'], 'id'));
        $this->assertContains($this->ordinaryId, array_column($export['tables']['comments'], 'id'));
        $this->assertSame([], array_filter($export['tables']['comment_reactions'], fn ($r) => (int) $r['comment_id'] === $this->noteId));
        $this->assertSame([], array_filter($export['tables']['attachments'], fn ($r) => (int) $r['comment_id'] === $this->noteId));
        $this->assertSame(1, DB::table('comment_reactions')->where('comment_id', $this->noteId)->count(), 'the fixture must hold the reaction');

        // The person's own export keeps their note.
        $mine = app(DataExport::class)->personal((int) $this->author->id);
        $this->assertStringContainsString(self::SENTINEL, json_encode($mine));

        $after = $this->measure();
        $this->assertSame($this->before['total'], $after['total'], 'the instance comment count moved');
        $this->assertSame($this->before['author_count'], $after['author_count'], 'a per-person count would tell an admin who keeps notes');
    }

    public function test_a_note_starts_no_follow_no_activity_no_notification_and_no_broadcast(): void
    {
        $after = $this->measure();

        $this->assertSame($this->before['alerts'], $after['alerts']);
        $this->assertSame($this->before['activity'], $after['activity']);
        $this->assertSame($this->before['followers'], $after['followers'], 'writing a note must not follow the task');
        $this->assertSame([], $this->live->touched, 'create + react of a note must broadcast nothing');

        $note = Comment::forReader((int) $this->author->id)->findOrFail($this->noteId);
        $this->comments->edit($note, self::SENTINEL . ' edited <@' . $this->reader->id . '>', (int) $this->author->id);
        $this->comments->delete($note, (int) $this->author->id);
        $this->assertTrue($this->comments->react(Comment::withTrashed()->forReader((int) $this->author->id)->findOrFail($this->noteId), (int) $this->author->id, '🎉'));

        $this->assertSame([], $this->live->touched, 'edit, delete and react of a note must broadcast nothing');
        $this->assertSame($this->before['alerts'], $this->measure()['alerts'], 'an edit that names somebody must not notify them');
    }

    public function test_update_delete_react_and_pin_answer_404_to_anyone_else_on_both_doors(): void
    {
        foreach ([$this->reader, $this->owner] as $user) {
            foreach ([
                ['comment.update', ['comment_id' => $this->noteId, 'body' => 'overwritten']],
                ['comment.delete', ['comment_id' => $this->noteId]],
                ['comment.react', ['comment_id' => $this->noteId, 'emoji' => '👍', 'on' => true]],
            ] as [$type, $args]) {
                $result = $this->command($user, $type, $args)->assertOk();
                $this->assertSame('error', $result->json('results.0.status'), $type);
                $this->assertSame(404, $result->json('results.0.error.http_status'), $type);
            }

            $this->actAs($user);
            $this->postJson("/api/v1/comments/{$this->noteId}/pin", ['pinned' => true], $this->headers($user))->assertNotFound();

            // The web door.
            $this->actAs($user);
            $this->actingAs($user)->postJson("/comments/{$this->noteId}/update", ['body' => 'overwritten'])->assertNotFound();
            $this->actingAs($user)->postJson("/comments/{$this->noteId}/delete")->assertNotFound();
            $this->actingAs($user)->postJson("/comments/{$this->noteId}/react", ['emoji' => '👍'])->assertNotFound();
            $this->actingAs($user)->postJson("/comments/{$this->noteId}/pin", ['pinned' => true])->assertNotFound();
        }

        $row = collect($this->dbComments())->firstWhere('id', $this->noteId);
        $this->assertStringStartsWith(self::SENTINEL, $row['body'], 'nobody else may have changed it');
        $this->assertNull($row['deleted_at']);
        $this->assertNull($row['pinned_at']);
        $this->assertSame(1, DB::table('comment_reactions')->where('comment_id', $this->noteId)->count());
    }

    // ------------------------------------------------------- the author reads

    public function test_the_author_has_it_in_the_drawer_the_feed_and_mcp_marked_personal(): void
    {
        $drawer = $this->drawer($this->author);
        $row = collect($drawer->json('task.comments'))->firstWhere('id', $this->noteId);
        $this->assertTrue($row['personal']);
        $this->assertStringStartsWith(self::SENTINEL, $row['body']);
        $this->assertSame([], $row['mentions'], 'a note reaches nobody, so it names nobody');
        $this->assertFalse(collect($drawer->json('task.comments'))->firstWhere('id', $this->ordinaryId)['personal']);

        $feed = collect($this->sync($this->author)->json('comments'))->firstWhere('id', $this->noteId);
        $this->assertTrue($feed['personal']);
        $this->assertSame([['user_id' => (int) $this->author->id, 'emoji' => '👍']], $feed['reactions']);

        $mcp = $this->mcp($this->author, 'get_task', ['task_id' => $this->taskId])->json('result.structuredContent.comments');
        $this->assertTrue(collect($mcp)->firstWhere('id', $this->noteId)['personal']);
        $this->assertArrayNotHasKey('personal', collect($mcp)->firstWhere('id', $this->ordinaryId));
    }

    public function test_a_retried_post_answers_the_same_note_on_both_doors(): void
    {
        $task = Task::findOrFail($this->taskId);
        $again = $this->comments->create($task, 'ignored', (int) $this->author->id, [], 'tok-note', true);
        $this->assertSame($this->noteId, (int) $again->id);

        $args = ['task_id' => $this->taskId, 'body' => 'via the command', 'client_token' => 'tok-cmd', 'personal' => true];
        $first = $this->command($this->author, 'comment.create', $args)->assertOk();
        $second = $this->command($this->author, 'comment.create', $args)->assertOk();

        $this->assertSame('ok', $first->json('results.0.status'));
        $this->assertSame($first->json('results.0.data.comment_id'), $second->json('results.0.data.comment_id'));
        $this->assertSame((int) $this->author->id, (int) DB::table('comments')->where('client_token', 'tok-cmd')->value('private_user_id'));
        $this->assertSame([], $this->live->touched);

        // The web door.
        $this->actAs($this->author);
        $web = ['body' => 'via the web', 'client_token' => 'tok-web', 'personal' => true];
        $one = $this->actingAs($this->author)->postJson("/items/{$this->taskId}/comments", $web)->assertOk();
        $two = $this->actingAs($this->author)->postJson("/items/{$this->taskId}/comments", $web)->assertOk();
        $this->assertSame($one->json('comment_id'), $two->json('comment_id'));
        $this->assertSame([], $one->json('mentioned'));
    }

    private function filePicked(): int
    {
        return (int) DB::table('attachments')->insertGetId([
            'task_id' => $this->taskId, 'filename' => 'p.pdf', 'original_name' => 'p.pdf',
            'mime_type' => 'application/pdf', 'size_bytes' => 1, 'storage_path' => 'tasks/x/p.pdf',
            'uploaded_by' => $this->author->id, 'created_at' => now(),
        ]);
    }

    public function test_a_token_that_made_a_note_is_not_a_retry_of_an_ordinary_post_with_files(): void
    {
        $file = $this->filePicked();
        $task = Task::findOrFail($this->taskId);
        $before = DB::table('comments')->count();

        // The note's own token ('tok-note') replayed as an ordinary comment carrying a file.
        try {
            $this->comments->create($task, 'x', (int) $this->author->id, [$file], 'tok-note', false);
            $this->fail('a replay of the other kind was answered');
        } catch (TaskRuleViolation) {
        }

        $this->actAs($this->author);
        $this->actingAs($this->author)->postJson("/items/{$this->taskId}/comments", [
            'body' => 'x', 'client_token' => 'tok-note', 'attachment_ids' => [$file],
        ])->assertStatus(422);

        $this->assertNull(DB::table('attachments')->where('id', $file)->value('comment_id'), 'the file must not ride the note');
        $this->assertSame($before, DB::table('comments')->count());
    }

    public function test_a_token_that_made_an_ordinary_comment_is_not_a_retry_of_a_note(): void
    {
        $file = $this->filePicked();
        $task = Task::findOrFail($this->taskId);
        $ordinary = $this->comments->create($task, 'plain', (int) $this->author->id, [], 'tok-plain');

        try {
            $this->comments->create($task, 'x', (int) $this->author->id, [], 'tok-plain', true);
            $this->fail('a replay of the other kind was answered');
        } catch (TaskRuleViolation) {
        }

        $this->actAs($this->author);
        $this->actingAs($this->author)->postJson("/items/{$this->taskId}/comments", [
            'body' => 'x', 'client_token' => 'tok-plain', 'personal' => true,
        ])->assertStatus(422);

        // The same kind still replays, and still ties its files.
        $again = $this->comments->create($task, 'plain', (int) $this->author->id, [$file], 'tok-plain');
        $this->assertSame((int) $ordinary->id, (int) $again->id);
        $this->assertSame((int) $ordinary->id, (int) DB::table('attachments')->where('id', $file)->value('comment_id'));
        $this->assertNull(DB::table('comments')->where('id', $ordinary->id)->value('private_user_id'));
    }

    public function test_the_service_refuses_a_board_owner_deleting_a_note(): void
    {
        $note = Comment::forReader((int) $this->author->id)->findOrFail($this->noteId);

        try {
            $this->comments->delete($note, (int) $this->owner->id);
            $this->fail('a board owner deleted somebody else\'s note');
        } catch (\App\Services\TaskAccessDenied) {
            $this->assertNull(DB::table('comments')->where('id', $this->noteId)->value('deleted_at'));
        }

        $this->comments->delete($note, (int) $this->author->id);
        $this->assertNotNull(DB::table('comments')->where('id', $this->noteId)->value('deleted_at'));
    }

    public function test_the_author_may_edit_and_delete_it_but_files_and_pins_are_refused(): void
    {
        $this->actAs($this->author);
        $edit = $this->command($this->author, 'comment.update', ['comment_id' => $this->noteId, 'body' => 'rewritten'])->assertOk();
        $this->assertSame('ok', $edit->json('results.0.status'));

        // Files: refused on create and on update, on both doors, as a refusal and not a 500.
        $refusals = [
            $this->command($this->author, 'comment.create', ['task_id' => $this->taskId, 'body' => 'x', 'client_token' => 'tok-f', 'personal' => true, 'attachment_ids' => [1]]),
            $this->command($this->author, 'comment.update', ['comment_id' => $this->noteId, 'body' => 'x', 'attachment_ids' => [1]]),
        ];

        foreach ($refusals as $response) {
            $response->assertOk();
            $this->assertSame('rule_violation', $response->json('results.0.error.code'));
            $this->assertSame(422, $response->json('results.0.error.http_status'));
        }

        // Pin over the API door first: a web `actingAs()` changes the default guard for what follows.
        $this->actAs($this->author);
        $this->postJson("/api/v1/comments/{$this->noteId}/pin", ['pinned' => true], $this->headers($this->author))->assertStatus(422);
        $this->actingAs($this->author)->postJson("/items/{$this->taskId}/comments", ['body' => 'x', 'personal' => true, 'attachment_ids' => [1]])->assertStatus(422);
        $this->actingAs($this->author)->postJson("/comments/{$this->noteId}/update", ['body' => 'x', 'attachment_ids' => [1]])->assertStatus(422);
        $this->assertSame(0, DB::table('comments')->where('client_token', 'tok-f')->count());

        // Pin: refused, on both doors.
        $this->actingAs($this->author)->postJson("/comments/{$this->noteId}/pin", ['pinned' => true])->assertStatus(422);

        try {
            $this->comments->pin(Comment::forReader((int) $this->author->id)->findOrFail($this->noteId), (int) $this->author->id, true);
            $this->fail('a personal note was pinned');
        } catch (TaskRuleViolation) {
            $this->assertNull(DB::table('comments')->where('id', $this->noteId)->value('pinned_at'));
        }
    }

    public function test_mcp_add_comment_takes_personal(): void
    {
        $added = $this->mcp($this->author, 'add_comment', ['task_id' => $this->taskId, 'body' => 'agent note', 'personal' => true])->assertOk();
        $this->assertFalse((bool) $added->json('result.isError'), (string) $added->json('result.content.0.text'));

        $id = (int) $added->json('result.structuredContent.comment_id');
        $this->assertSame((int) $this->author->id, (int) DB::table('comments')->where('id', $id)->value('private_user_id'));

        $full = $this->mcp($this->reader, 'get_task', ['task_id' => $this->taskId]);
        $this->assertStringNotContainsString('agent note', $full->getContent());
    }

    /**
     * ⚠️ THE GLOBAL SCOPE ALONE, with no `forReader()` in sight: every opt-in read above
     * filters for itself, so this is the test that goes red when the scope is removed.
     */
    public function test_a_read_that_never_opted_in_sees_no_personal_note(): void
    {
        $this->actAs($this->owner);

        $this->assertNotContains($this->noteId, Comment::where('task_id', $this->taskId)->pluck('id')->all());
        $this->assertNotContains($this->noteId, Task::findOrFail($this->taskId)->comments()->pluck('id')->all());
        $this->assertNull(Comment::find($this->noteId));

        $this->assertNotContains($this->noteId, Comment::forReader((int) $this->reader->id)->pluck('id')->all());
        $this->assertNotContains($this->noteId, Comment::visibleTo((int) $this->owner->id)->pluck('id')->all());
        $this->assertContains($this->noteId, Comment::visibleTo((int) $this->author->id)->pluck('id')->all());
        $this->assertTrue(Comment::forReader((int) $this->author->id)->findOrFail($this->noteId)->isPersonal());
    }

    public function test_the_foreign_key_cascades_with_the_person(): void
    {
        $this->assertSame('c', DB::selectOne(
            "SELECT c.confdeltype AS t FROM pg_constraint c
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
             WHERE c.contype = 'f' AND c.conrelid = 'comments'::regclass
               AND c.confrelid = 'users'::regclass AND a.attname = 'private_user_id'"
        )->t);
    }
}
