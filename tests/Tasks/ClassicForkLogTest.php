<?php

namespace Tests\Tasks;

use App\Http\Middleware\RecordAppClient;
use App\Models\Task;
use Illuminate\Support\Facades\Http;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Log;
use Illuminate\Testing\TestResponse;

/**
 * Phone live-editing plan §5.2: a save that loses its body to a conflict (a note that forks, a
 * description that 409s) leaves one log line naming the doc, the actor and the app that sent it.
 * `classic_fork` is a writer outside a room, `room_fork` a `fork: true` save (a room's keep path).
 * The phone's rollout is judged by these two counts.
 */
final class ClassicForkLogTest extends CollabTestCase
{
    /** @var list<array{0: string, 1: array<string, mixed>}> Every fork line logged, in order. */
    private array $lines = [];

    private const CLIENT = 'ios/1.4.0 0f8fad5b-d9cb-469f-a165-70867728950e';

    protected function setUp(): void
    {
        parent::setUp();

        Http::fake(['127.0.0.1:13720/*' => Http::response([])]); // no room: the flush before a fork finds nothing
        Log::listen(function (MessageLogged $e): void {
            if (in_array($e->message, ['classic_fork', 'room_fork'], true)) {
                $this->lines[] = [$e->message, $e->context];
            }
        });
    }

    /** @param array<string, mixed> $args */
    private function command(string $type, array $args, ?string $client = self::CLIENT): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        $headers = ['Authorization' => 'Bearer ' . $this->editor->createToken('probe')->plainTextToken]
            + ($client === null ? [] : [RecordAppClient::HEADER => $client]);

        $response = $this->postJson('/api/v1/tasks/commands', ['commands' => [['id' => 'c1', 'type' => $type, 'args' => $args]]], $headers);
        $this->home();

        return $response;
    }

    /** Exactly one line, of this kind, with this context. */
    private function seen(string $message, string $doc, string $client = self::CLIENT): void
    {
        $this->assertSame([[$message, ['doc' => $doc, 'actor' => (int) $this->editor->id, 'client' => $client]]], $this->lines);
        $this->lines = [];
    }

    private function silent(): void
    {
        $this->assertSame([], $this->lines);
    }

    public function test_a_note_that_forks_for_a_classic_writer_logs_classic_fork(): void
    {
        $r = $this->command('note.update', ['note_id' => $this->note->id, 'body' => 'mine', 'base' => ['body' => 'what I last saw']]);
        
        $r->assertOk()->assertJsonPath('results.0.data.forked.note_id', fn ($id) => $id > 0);

        $this->seen('classic_fork', 'note:' . $this->note->id);
    }

    public function test_a_note_fork_that_carried_fork_true_logs_room_fork(): void
    {
        $this->command('note.update', ['note_id' => $this->note->id, 'body' => 'mine', 'fork' => true, 'base' => ['body' => 'what I last saw']])
            ->assertOk()->assertJsonPath('results.0.data.forked.note_id', fn ($id) => $id > 0);

        $this->seen('room_fork', 'note:' . $this->note->id);
    }

    public function test_a_note_save_that_did_not_fork_logs_nothing(): void
    {
        $this->command('note.update', ['note_id' => $this->note->id, 'body' => "# Rota\n\nbeta\n", 'base' => ['body' => (string) $this->note->body]])
            ->assertOk()->assertJsonPath('results.0.data.forked', null);

        $this->silent();
    }

    public function test_a_description_409_logs_classic_fork_and_a_fork_true_one_logs_room_fork(): void
    {
        $this->command('task.update', ['task_id' => $this->task->id, 'description' => 'mine', 'base' => ['description' => 'stale']])
            ->assertJsonPath('results.0.error.code', 'conflict');
        $this->seen('classic_fork', 'task:' . $this->task->id);

        $this->command('task.update', ['task_id' => $this->task->id, 'description' => 'mine', 'fork' => true, 'base' => ['description' => 'stale']])
            ->assertJsonPath('results.0.error.code', 'conflict');
        $this->seen('room_fork', 'task:' . $this->task->id);
    }

    public function test_a_fork_that_finds_its_task_binned_logs_room_fork(): void
    {
        $this->tasks->delete(Task::findOrFail($this->task->id), (int) $this->owner->id);
        $this->home();

        $this->command('task.update', ['task_id' => $this->task->id, 'description' => 'words typed in the room the bin ended', 'fork' => true])
            ->assertJsonPath('results.0.error.code', 'conflict');

        $this->seen('room_fork', 'task:' . $this->task->id);
    }

    public function test_a_409_on_another_field_logs_nothing(): void
    {
        $this->command('task.update', ['task_id' => $this->task->id, 'title' => 'Mine', 'base' => ['title' => 'stale']])
            ->assertJsonPath('results.0.error.code', 'conflict');

        $this->silent();
    }

    public function test_a_header_that_is_not_ours_is_never_logged(): void
    {
        $this->command('note.update', ['note_id' => $this->note->id, 'body' => 'mine', 'base' => ['body' => 'stale']], "evil\nforged line")->assertOk();
        $this->seen('classic_fork', 'note:' . $this->note->id, 'unknown');

        $this->command('note.update', ['note_id' => $this->note->id, 'body' => 'mine too', 'base' => ['body' => 'stale again']], null)->assertOk();
        $this->seen('classic_fork', 'note:' . $this->note->id, 'unknown');
    }
}
