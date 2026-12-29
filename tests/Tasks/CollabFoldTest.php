<?php

namespace Tests\Tasks;

use App\Models\Comment;
use App\Models\Note;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;

/**
 * Writers outside a live room (collaborative-editing plan §5.5, §5.8): each lands on the
 * column as it does today, and the room learns of it — the head poll answers the new sha
 * and body, and a store on the old base answers 409 with it — so Node folds it. A
 * close-while-disconnected save (`fork`) always forks a note and conflicts a description.
 */
final class CollabFoldTest extends CollabTestCase
{
    /** @param array<string, mixed> $args */
    private function command(User $as, string $type, array $args): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $response = $this->postJson(
            '/api/v1/tasks/commands',
            ['commands' => [['id' => 'c1', 'type' => $type, 'args' => $args]]],
            ['Authorization' => 'Bearer ' . $as->createToken('probe')->plainTextToken]
        );
        $this->home();

        return $response;
    }

    /** @param array<string, mixed> $payload */
    private function web(User $as, string $uri, array $payload): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $response = $this->actingAs($as)->postJson($uri, $payload);
        $this->home();

        return $response;
    }

    /**
     * The room seeded, then the outside write, then what Node sees: head moved, a store on the
     * old base 409. `$now` is what the writer sent; the column holds it as the request pipeline
     * left it (TrimStrings trims every outside write — S3 correction 4).
     */
    private function assertTheRoomLearns(string $doc, string $was, string $now): void
    {
        $this->assertSame(trim($now), trim($now = $this->column($doc)));
        $this->poll($this->owner, sha1($was), $doc)->assertOk()->assertExactJson(['sha' => sha1($now), 'markdown' => $now]);
        $this->store([$this->owner->id], $was . "typed\n", sha1($was), [], $doc)->assertStatus(409)
            ->assertExactJson(['markdown' => $now, 'sha' => sha1($now)]);
        $this->store([$this->owner->id], $now . "typed\n", sha1($now), [], $doc)->assertOk();
        $this->assertSame($now . "typed\n", $this->column($doc));
    }

    private function seeded(string $doc): string
    {
        $col = $this->column($doc);
        $this->store([$this->owner->id], null, sha1($col), ['seed' => true], $doc)->assertOk();

        return $col;
    }

    public function test_mcp_note(): void
    {
        $was = $this->seeded('note');
        $this->command($this->editor, 'note.update', ['note_id' => $this->note->id, 'body' => $was . "agent\n", 'base' => ['body' => $was]])->assertOk();

        $this->assertTheRoomLearns('note', $was, $was . "agent\n");
    }

    public function test_mcp_task_while_typing(): void
    {
        $was = $this->seeded('task');
        $this->command($this->editor, 'task.update', ['task_id' => $this->task->id, 'description' => $was . "\n- [ ] agent"])->assertOk();

        $this->assertTheRoomLearns('task', $was, $was . "\n- [ ] agent");
    }

    public function test_tick_lands_on_its_box_after_a_box_added_above(): void
    {
        $was = $this->seeded('task');
        // Focus ticks the second box against the description it drew.
        $this->web($this->editor, '/items/' . $this->task->id . '/update', ['description' => "- [ ] one\n- [x] two", 'base' => ['description' => $was]])->assertOk();

        $this->assertTheRoomLearns('task', $was, "- [ ] one\n- [x] two");
    }

    public function test_restore(): void
    {
        $first = $this->column();
        $this->notes->update(Note::findOrFail($this->note->id), ['body' => 'rewritten'], (int) $this->editor->id);
        $was = $this->seeded('note');
        $version = (int) DB::table('note_versions')->where('note_id', $this->note->id)->value('id');
        DB::transaction(fn () => $this->notes->restoreVersion(Note::findOrFail($this->note->id), $version, (int) $this->editor->id));

        $this->assertTheRoomLearns('note', $was, $first);
    }

    public function test_classic_save_mid_room(): void
    {
        $was = $this->seeded('note');

        // A fresh base is written, and the room folds it.
        $this->web($this->editor, '/notes/' . $this->note->id . '/update', ['body' => $was . "classic\n", 'base' => ['body' => $was]])->assertOk()->assertJsonMissingPath('forked_from');
        $this->poll($this->owner, sha1($was))->assertOk()->assertJsonPath('markdown', $was . 'classic');

        // A stale base forks a copy, as two writers do today; the room never sees the classic text.
        $this->web($this->editor, '/notes/' . $this->note->id . '/update', ['body' => 'stale', 'base' => ['body' => $was]])->assertOk()->assertJsonPath('forked_from', (int) $this->note->id);
        $this->assertSame($was . 'classic', $this->column());

        // A description on a stale base answers 409 with `yours`.
        $task = $this->seeded('task');
        $this->tasks->update($this->task->fresh(), ['description' => 'moved'], (int) $this->owner->id);
        $this->web($this->editor, '/items/' . $this->task->id . '/update', ['description' => 'stale', 'base' => ['description' => $task]])
            ->assertStatus(409)->assertJsonPath('conflicts.0.yours', 'stale');
    }

    public function test_a_fork_save_always_forks_a_note_and_conflicts_a_description_unless_already_there(): void
    {
        $col = $this->column();

        $this->web($this->editor, '/notes/' . $this->note->id . '/update', ['body' => 'offline', 'base' => ['body' => $col], 'fork' => true])
            ->assertOk()->assertJsonPath('forked_from', (int) $this->note->id);
        $this->command($this->editor, 'note.update', ['note_id' => $this->note->id, 'body' => 'offline too', 'fork' => true])
            ->assertOk()->assertJsonPath('results.0.data.forked.title', fn ($t) => is_string($t));
        $this->web($this->editor, '/notes/' . $this->note->id . '/update', ['body' => $col, 'fork' => true])->assertOk()->assertJsonMissingPath('forked_from');
        $this->assertSame([trim($col), 2], [$this->column(), Note::where('client_token', 'like', 'fork-%')->count()]);

        $desc = $this->column('task');
        $this->web($this->editor, '/items/' . $this->task->id . '/update', ['description' => 'offline', 'base' => ['description' => $desc], 'fork' => true])
            ->assertStatus(409)->assertJsonPath('conflicts.0.yours', 'offline');
        $this->command($this->editor, 'task.update', ['task_id' => $this->task->id, 'description' => 'offline', 'fork' => true])->assertJsonPath('results.0.error.code', 'conflict');
        $this->web($this->editor, '/items/' . $this->task->id . '/update', ['description' => $desc, 'fork' => true])->assertOk();
        $this->assertSame($desc, $this->column('task'));
    }

    public function test_a_refused_fork_keeps_the_words_as_a_comment_by_their_writer_once(): void
    {
        $desc = $this->column('task');
        $send = fn () => $this->web($this->editor, '/items/' . $this->task->id . '/update', ['description' => 'typed offline', 'base' => ['description' => $desc], 'fork' => true]);

        $send()->assertStatus(409)->assertJsonPath('conflicts.0.yours', 'typed offline');
        $send()->assertStatus(409);

        $kept = Comment::where('task_id', $this->task->id)->get();
        $this->assertCount(1, $kept, 'a retry never duplicates it');
        $this->assertSame((int) $this->editor->id, (int) $kept[0]->user_id);
        $this->assertSame(__('app.collab_description_kept') . "\n\ntyped offline", $kept[0]->body);
        $this->assertSame($desc, $this->column('task'), 'the room\'s text stands');

        // A classic conflict (no fork) is today's: the 409 alone.
        $this->web($this->editor, '/items/' . $this->task->id . '/update', ['description' => 'plain stale', 'base' => ['description' => 'not the column']])->assertStatus(409);
        $this->assertSame(1, Comment::where('task_id', $this->task->id)->count());
    }

    public function test_a_replayed_fork_answers_the_conflict_once_its_kept_comment_was_deleted(): void
    {
        $desc = $this->column('task');
        $send = fn () => $this->web($this->editor, '/items/' . $this->task->id . '/update', ['description' => 'typed offline', 'base' => ['description' => $desc], 'fork' => true]);

        $send()->assertStatus(409);
        Comment::where('task_id', $this->task->id)->firstOrFail()->delete();

        $send()->assertStatus(409)->assertJsonPath('conflicts.0.yours', 'typed offline');
        $this->command($this->editor, 'task.update', ['task_id' => $this->task->id, 'description' => 'typed offline', 'fork' => true])
            ->assertJsonPath('results.0.error.code', 'conflict');
        $this->assertSame(0, Comment::where('task_id', $this->task->id)->count(), 'a deleted comment is not written again');
    }
}
