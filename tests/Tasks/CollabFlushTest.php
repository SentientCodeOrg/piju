<?php

namespace Tests\Tasks;

use App\Contracts\HostAi;
use App\Models\Comment;
use App\Models\Note;
use App\Models\Space;
use App\Models\Task;
use App\Services\Collab\CollabDocs;
use App\Support\Settings;
use App\Services\TaskMergeService;
use App\Services\TaskSpaceLinkService;
use App\Services\TaskSpaceService;
use App\Services\TaskRuleViolation;
use App\Services\TaskTransferService;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Testing\TestResponse;

/**
 * D-A (P6 review): a path that reads a live doc and then ends or copies it first asks Node for
 * what the room holds, stores it in-process, and reports the answer back
 * ({@see CollabDocs::flush()}). Each test drives the real entry point against a fake Node
 * whose room holds a sentence the column does not.
 */
final class CollabFlushTest extends CollabTestCase
{
    private const TYPED = ' Typed just before the menu.';

    /** @var array<string, array{0: string, 1: string}> "task.7" => [the room's markdown, the column's sha it knows] */
    private array $rooms = [];

    /** @var list<array<string, mixed>> What Node was told after each store. */
    private array $reports = [];

    /** @var list<string> Each room asked about, `:end` where the path may end the doc (P8: Node freezes it). */
    private array $asked = [];

    /** @var list<string> Each room closed `gone` after the action committed (P8 review S1). */
    private array $closed = [];

    /** Who the fake room says typed: the editor, unless the doc is somewhere only its owner can type. */
    private ?int $typist = null;

    protected function setUp(): void
    {
        parent::setUp();

        Http::fake(['127.0.0.1:13720/collab/flush' => function (Request $request) {
            $this->assertSame(self::SECRET, $request->header('X-Collab-Secret')[0]);
            $p = $request->data();
            $name = $p['doc'] . '.' . $p['id'];

            if (($p['close'] ?? false) === true) {
                $this->closed[] = $name;

                return Http::response([]);
            }

            if (isset($p['stored'])) {
                $this->reports[] = $p;
                unset($this->rooms[$name]); // the room took the answer as its own store: nothing left

                return Http::response([]);
            }

            $this->asked[] = $name . (($p['end'] ?? false) === true ? ':end' : '');

            if (!isset($this->rooms[$name])) {
                return Http::response([]);
            }

            [$markdown, $base] = $this->rooms[$name];

            return Http::response([
                'epoch' => 4, 'actors' => [(int) $this->editor->id, (int) $this->owner->id], 'typists' => [$this->typist ?? (int) $this->editor->id], 'schema' => 1, 'markdown' => $markdown,
                'state' => base64_encode("\x01\x02\x00\x03"), 'base_sha' => $base, 'first' => false, 'fork_column' => false,
            ]);
        }]);
    }

    /** A live room on `$doc.$id` holding the column plus {@see TYPED}; answers what it holds. */
    private function live(string $doc, int $id, string $column): string
    {
        $this->store([$this->owner->id], null, sha1($column), ['seed' => true], $doc, $id)->assertOk();
        $this->rooms["{$doc}.{$id}"] = [$column . self::TYPED, sha1($column)];

        return $column . self::TYPED;
    }

    private function description(int $id): string
    {
        return (string) Task::withTrashed()->whereKey($id)->value('description');
    }

    private function reported(string $doc, int $id, string $typed, bool $end = false): void
    {
        $this->assertCount(1, $this->reports);
        $this->assertSame($end, $this->reports[0]['end'] ?? false, 'the report ends the room exactly when the path ends the doc');
        $this->assertMatchesRegularExpression('/^\d+$/', (string) $this->reports[0]['stored']['id']);
        $this->assertSame([$doc, $id, 4, sha1($typed), false], [$this->reports[0]['doc'], $this->reports[0]['id'], $this->reports[0]['epoch'], $this->reports[0]['stored']['sha'], $this->reports[0]['stored']['echo']]);
    }

    public function test_convert_to_note_takes_what_was_typed_and_bins_the_task_with_it(): void
    {
        $typed = $this->live('task', (int) $this->task->id, $this->column('task'));

        $note = $this->notes->fromTask(Task::findOrFail($this->task->id), (int) $this->owner->id);

        $this->assertSame($typed, (string) $note->body);
        $this->assertSame($typed, $this->description((int) $this->task->id));
        $this->assertNotNull(Task::withTrashed()->find($this->task->id)->deleted_at);
        $this->reported('task', (int) $this->task->id, $typed, end: true);
        $this->assertSame(['task.' . $this->task->id . ':end'], $this->asked);
        $this->assertSame(['task.' . $this->task->id], $this->closed);
    }

    public function test_bin_keeps_what_was_typed_in_the_task_and_in_a_sub_task_under_it(): void
    {
        $child = $this->tasks->create($this->spaceId, ['title' => 'Child', 'description' => 'child line', 'parent_task_id' => $this->task->id], (int) $this->owner->id);
        $typed = $this->live('task', (int) $this->task->id, $this->column('task'));
        $childTyped = $this->live('task', (int) $child->id, 'child line');

        $this->tasks->delete(Task::findOrFail($this->task->id), (int) $this->owner->id);

        $this->assertSame([$typed, $childTyped], [$this->description((int) $this->task->id), $this->description((int) $child->id)]);
        $this->assertNotNull(Task::withTrashed()->find($child->id)->deleted_at);
        $this->assertSame(['task.' . $this->task->id . ':end', 'task.' . $child->id . ':end'], $this->asked);
        $this->assertSame(['task.' . $this->task->id, 'task.' . $child->id], $this->closed);
    }

    /** P8 review S1 (a): a promoted sub-task survives its parent's bin, and so does its room. */
    public function test_bin_with_its_sub_tasks_promoted_closes_only_the_parents_room(): void
    {
        $child = $this->tasks->create($this->spaceId, ['title' => 'Child', 'description' => 'child line', 'parent_task_id' => $this->task->id], (int) $this->owner->id);
        $this->live('task', (int) $this->task->id, $this->column('task'));
        $childTyped = $this->live('task', (int) $child->id, 'child line');

        $this->tasks->delete(Task::findOrFail($this->task->id), (int) $this->owner->id, promoteSubtasks: true);

        $this->assertNull(Task::find($child->id)->deleted_at);
        $this->assertSame($childTyped, $this->description((int) $child->id));
        $this->assertSame(['task.' . $this->task->id], $this->closed);
    }

    public function test_duplicate_copies_what_was_typed(): void
    {
        $typed = $this->live('task', (int) $this->task->id, $this->column('task'));

        $copy = $this->tasks->duplicate(Task::findOrFail($this->task->id), 'Ship (copy)', (int) $this->owner->id);

        $this->assertSame([$typed, $typed], [$this->description((int) $copy->id), $this->description((int) $this->task->id)]);
        $this->reported('task', (int) $this->task->id, $typed);
        $this->assertSame(['task.' . $this->task->id], $this->asked); // a copy: the room stays
    }

    public function test_merge_bins_the_absorbed_task_with_what_was_typed_in_it(): void
    {
        $survivor = $this->tasks->create($this->spaceId, ['title' => 'Survivor'], (int) $this->owner->id);
        $typed = $this->live('task', (int) $this->task->id, $this->column('task'));

        app(TaskMergeService::class)->merge($survivor, Task::findOrFail($this->task->id), (int) $this->owner->id);

        $this->assertSame($typed, $this->description((int) $this->task->id));
        $this->assertContains('task.' . $this->task->id . ':end', $this->asked);
        $this->assertNotNull(Task::withTrashed()->find($this->task->id)->deleted_at);
        $this->assertSame(['task.' . $this->task->id], $this->closed); // the survivor's room stays
    }

    public function test_convert_to_space_takes_what_was_typed_as_its_brief(): void
    {
        $typed = $this->live('task', (int) $this->task->id, $this->column('task'));

        $space = app(TaskSpaceService::class)->fromTask(Task::findOrFail($this->task->id), (int) $this->owner->id);

        $this->assertSame($typed, (string) $space->description);
        $this->assertSame($typed, $this->description((int) $this->task->id));
        $this->assertContains('task.' . $this->task->id . ':end', $this->asked);
    }

    public function test_binning_a_space_keeps_what_was_typed_in_its_tasks_and_notes(): void
    {
        $typed = $this->live('task', (int) $this->task->id, $this->column('task'));
        $noteTyped = $this->live('note', (int) $this->note->id, $this->column());

        app(TaskSpaceService::class)->delete(Space::findOrFail($this->spaceId), (int) $this->owner->id);

        $this->assertSame([$typed, $noteTyped], [$this->description((int) $this->task->id), (string) Note::withTrashed()->whereKey($this->note->id)->value('body')]);
        $this->assertSame(['task.' . $this->task->id . ':end', 'note.' . $this->note->id . ':end'], $this->asked);
        $this->assertSame(['task.' . $this->task->id, 'note.' . $this->note->id], $this->closed);
    }

    public function test_bin_a_note_keeps_what_was_typed(): void
    {
        $typed = $this->live('note', (int) $this->note->id, $this->column());

        $this->notes->delete(Note::findOrFail($this->note->id), (int) $this->owner->id);

        $this->assertSame($typed, (string) Note::withTrashed()->whereKey($this->note->id)->value('body'));
        $this->reported('note', (int) $this->note->id, $typed, end: true);
        $this->assertSame(['note.' . $this->note->id], $this->closed);
    }

    public function test_move_to_space_takes_what_was_typed_and_keeps_the_room(): void
    {
        $typed = $this->live('note', (int) $this->note->id, $this->column());
        $target = (int) app(TaskSpaceService::class)->create(['name' => 'Elsewhere'], (int) $this->owner->id)->id;
        app(\App\Services\TaskAccessService::class)->flush();

        $this->notes->moveToSpace(Note::findOrFail($this->note->id), $target, (int) $this->owner->id);

        $this->assertSame($typed, (string) Note::query()->whereKey($this->note->id)->value('body'));
        $this->assertSame(['note.' . $this->note->id], $this->asked, 'asked, and not ended');
        $this->assertSame([], $this->closed);
    }

    public function test_save_as_template_copies_what_was_typed(): void
    {
        $typed = $this->live('note', (int) $this->note->id, $this->column());

        $this->actingAs($this->owner)->postJson('/notes/templates', ['note_id' => $this->note->id, 'name' => 'Rota'])->assertOk();
        $this->home();

        $this->assertSame($typed, (string) DB::table('note_templates')->where('name', 'Rota')->value('body'));
        $this->assertSame(['note.' . $this->note->id], $this->asked);
    }

    public function test_transfer_moves_what_was_typed(): void
    {
        $owner = (int) $this->owner->id;
        $personal = (new TenantProvisioner())->personalTenantFor($owner, 'Personal');
        TenantContext::apply([$personal, self::TENANT], $personal, $owner);
        $mine = app(TaskSpaceService::class)->personalFor($owner);
        $task = Task::create(['space_id' => $mine->id, 'title' => 'Leaving', 'description' => 'mine', 'created_by' => $owner]);
        app(TaskSpaceLinkService::class)->createHome($task, $owner, null);
        $this->typist = $owner; // a personal space: a store naming the editor as a typist there is refused
        $typed = $this->live('task', (int) $task->id, 'mine');
        TenantContext::apply([$personal, self::TENANT], $personal, $owner);

        app(TaskTransferService::class)->transfer($task, $this->spaceId, null, $owner);
        $this->home();

        $this->assertSame($typed, $this->description((int) $task->id));
        $this->assertSame(['task.' . $task->id . ':end'], $this->asked);
        $this->assertSame(['task.' . $task->id], $this->closed);
    }

    /** P8 review S1 (b): an action refused after its flush keeps the room open (its editors thaw). */
    public function test_a_transfer_refused_for_a_dependency_closes_no_room(): void
    {
        $owner = (int) $this->owner->id;
        $personal = (new TenantProvisioner())->personalTenantFor($owner, 'Personal');
        TenantContext::apply([$personal, self::TENANT], $personal, $owner);
        $mine = app(TaskSpaceService::class)->personalFor($owner);
        $task = Task::create(['space_id' => $mine->id, 'title' => 'Leaving', 'description' => 'mine', 'created_by' => $owner]);
        $staying = Task::create(['space_id' => $mine->id, 'title' => 'Staying', 'created_by' => $owner]);
        app(TaskSpaceLinkService::class)->createHome($task, $owner, null);
        app(TaskSpaceLinkService::class)->createHome($staying, $owner, null);
        DB::table('dependencies')->insert(['tenant_id' => $personal, 'blocker_task_id' => $staying->id, 'blocked_task_id' => $task->id, 'created_at' => now()]);
        $this->typist = $owner; // a personal space: a store naming the editor as a typist there is refused
        $typed = $this->live('task', (int) $task->id, 'mine');
        TenantContext::apply([$personal, self::TENANT], $personal, $owner);

        try {
            app(TaskTransferService::class)->transfer($task, $this->spaceId, null, $owner);
            $this->fail('the transfer should be refused');
        } catch (TaskRuleViolation) {
        }

        $this->assertSame($typed, $this->description((int) $task->id)); // what was typed is stored all the same
        $this->home();
        $this->assertSame([['task.' . $task->id . ':end'], []], [$this->asked, $this->closed]);
    }

    /** P8 review S1 (b): a bin rolled back by its caller closes nothing either. */
    public function test_a_bin_rolled_back_closes_no_room(): void
    {
        $this->live('task', (int) $this->task->id, $this->column('task'));

        try {
            DB::transaction(function (): void {
                $this->tasks->delete(Task::findOrFail($this->task->id), (int) $this->owner->id);

                throw new \RuntimeException('a rule further on');
            });
        } catch (\RuntimeException) {
        }

        $this->assertSame([], $this->closed);
        $this->assertNull(Task::find($this->task->id)->deleted_at);
    }

    /** The unload save a page sends when it leaves a room with edits Node has not acknowledged (D13). */
    private function fork(string $typed, string $base): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $response = $this->actingAs($this->editor)->postJson('/items/' . $this->task->id . '/update', ['description' => $typed, 'base' => ['description' => $base], 'fork' => true]);
        $this->home();

        return $response;
    }

    /** @return list<string> */
    private function kept(): array
    {
        return Comment::where('task_id', $this->task->id)->pluck('body')->all();
    }

    public function test_an_unload_fork_the_room_holds_unstored_is_stored_and_kept_nowhere_else(): void
    {
        $col = $this->column('task');
        $typed = $this->live('task', (int) $this->task->id, $col);

        $this->fork($typed, $col)->assertOk()->assertJsonPath('description', $typed);

        $this->assertSame([$typed, []], [$this->description((int) $this->task->id), $this->kept()]);
        $this->reported('task', (int) $this->task->id, $typed);
    }

    /** P8 review S2: the flush's store inside a fork save must not turn the request's message into `live_doc`. */
    public function test_a_fork_save_whose_flush_stored_still_tells_bound_peers_to_re_ask(): void
    {
        $col = $this->column('task');
        $this->live('task', (int) $this->task->id, $col);
        $this->rooms['task.' . $this->task->id][0] = $col . ' Quick';
        $sent = $this->broadcasts();

        $this->fork($col . ' Quick words.', $col)->assertStatus(409);

        $this->assertCount(1, $this->kept());
        $this->assertNotEmpty($sent);
        $this->assertSame([], array_filter($sent->getArrayCopy(), fn (array $m): bool => $m['live_doc'] ?? false));
    }

    /** Client review S1: a note's fork save asks the room first, as a description's does (56a66ebd). */
    public function test_a_note_fork_the_room_holds_unstored_is_stored_and_copied_nowhere(): void
    {
        $col = $this->column();
        $typed = $this->live('note', (int) $this->note->id, $col);

        $this->noteFork($typed, $col)->assertOk()->assertJsonMissingPath('forked_from');

        $this->assertSame([trim($typed), 0], [trim($this->column()), Note::where('client_token', 'like', 'fork-%')->count()]);

        // The desktop's command does the same.
        $this->rooms['note.' . $this->note->id] = [$typed . ' More.', sha1($this->column())];
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/tasks/commands', ['commands' => [['id' => 'c1', 'type' => 'note.update', 'args' => ['note_id' => $this->note->id, 'body' => $typed . ' More.', 'fork' => true]]]],
            ['Authorization' => 'Bearer ' . $this->editor->createToken('probe')->plainTextToken])->assertJsonPath('results.0.status', 'ok')->assertJsonPath('results.0.data.forked', null);
        $this->home();

        $this->assertSame([trim($typed . ' More.'), 0], [trim($this->column()), Note::where('client_token', 'like', 'fork-%')->count()]);
    }

    public function test_a_note_fork_the_room_is_behind_on_is_still_a_copy(): void
    {
        $col = $this->column();
        $this->live('note', (int) $this->note->id, $col);
        $this->rooms['note.' . $this->note->id][0] = $col . ' Quick';

        $this->noteFork($col . ' Quick words.', $col)->assertOk()->assertJsonPath('forked_from', (int) $this->note->id);

        $this->assertSame([trim($col . ' Quick'), 1], [trim($this->column()), Note::where('client_token', 'like', 'fork-%')->count()]);
    }

    private function noteFork(string $typed, string $base): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $response = $this->actingAs($this->editor)->postJson('/notes/' . $this->note->id . '/update', ['body' => $typed, 'base' => ['body' => $base], 'fork' => true]);
        $this->home();

        return $response;
    }

    public function test_an_unload_fork_meets_the_rooms_own_store_landing_while_it_asks(): void
    {
        $col = $this->column('task');
        $this->live('task', (int) $this->task->id, $col);
        $typed = $col . self::TYPED;
        // Node's last-disconnect store lands first: the column moves, and the room has nothing left.
        Http::fake(['127.0.0.1:13720/collab/flush' => function () use ($typed) {
            Task::whereKey($this->task->id)->update(['description' => $typed]);

            return Http::response([]);
        }]);

        $this->fork($typed, $col)->assertOk();

        $this->assertSame([$typed, []], [$this->description((int) $this->task->id), $this->kept()]);
    }

    public function test_an_unload_fork_the_room_is_behind_on_is_kept_as_one_comment(): void
    {
        $col = $this->column('task');
        $this->live('task', (int) $this->task->id, $col);
        $this->rooms['task.' . $this->task->id][0] = $col . ' Quick';
        $typed = $col . ' Quick words.';

        $this->fork($typed, $col)->assertStatus(409)->assertJsonPath('conflicts.0.theirs', $col . ' Quick');

        $this->assertSame([$col . ' Quick', [__('app.collab_description_kept') . "\n\n" . $typed]], [$this->description((int) $this->task->id), $this->kept()]);
    }

    public function test_a_replayed_unload_fork_writes_no_second_comment(): void
    {
        $col = $this->column('task');
        $this->live('task', (int) $this->task->id, $col);
        $this->rooms['task.' . $this->task->id][0] = $col . ' Quick';
        $typed = $col . ' Quick words.';

        $this->fork($typed, $col)->assertStatus(409);
        $this->fork($typed, $col)->assertStatus(409);

        $this->assertCount(1, $this->kept());
    }

    /** P8 bin.mjs: a description that left its room as the task was binned (old clients, a freeze that timed out). */
    public function test_a_fork_that_finds_its_task_binned_keeps_the_words_as_a_comment_on_it(): void
    {
        $typed = $this->live('task', (int) $this->task->id, $this->column('task'));
        $this->tasks->delete(Task::findOrFail($this->task->id), (int) $this->owner->id);
        $late = $typed . ' Typed as it went.';

        $this->fork($late, $typed)->assertStatus(409)->assertJsonPath('conflicts.0.theirs', $typed);
        $this->fork($late, $typed)->assertStatus(409); // replayed: one comment
        // Words the bin row already says are no conflict and keep nothing: today's 404.
        $this->fork($typed, $typed)->assertNotFound();

        $this->assertSame([__('app.collab_description_kept') . "\n\n" . $late], $this->kept());
        $this->assertSame($typed, $this->description((int) $this->task->id));
    }

    public function test_a_desktop_fork_that_finds_its_task_binned_keeps_the_words_too(): void
    {
        $typed = $this->live('task', (int) $this->task->id, $this->column('task'));
        $this->tasks->delete(Task::findOrFail($this->task->id), (int) $this->owner->id);
        $this->app['auth']->forgetGuards();

        $this->postJson('/api/v1/tasks/commands', ['commands' => [['id' => 'c1', 'type' => 'task.update', 'args' => ['task_id' => $this->task->id, 'description' => $typed . ' Late.', 'fork' => true]]]],
            ['Authorization' => 'Bearer ' . $this->editor->createToken('probe')->plainTextToken])->assertJsonPath('results.0.status', 'error');
        $this->home();

        $this->assertSame([__('app.collab_description_kept') . "\n\n" . $typed . ' Late.'], $this->kept());
    }

    public function test_a_fork_on_a_task_the_reader_cannot_see_in_the_bin_stays_a_404(): void
    {
        $this->tasks->delete(Task::findOrFail($this->task->id), (int) $this->owner->id);
        $this->app['auth']->forgetGuards();

        $this->actingAs($this->outsider)->postJson('/items/' . $this->task->id . '/update', ['description' => 'x', 'fork' => true])->assertNotFound();
        $this->home();

        $this->assertSame([], $this->kept());
    }

    public function test_node_down_is_logged_and_the_action_carries_on(): void
    {
        $this->live('task', (int) $this->task->id, $col = $this->column('task'));
        Http::fake(['127.0.0.1:13720/collab/flush' => fn () => throw new ConnectionException('refused')]);
        Log::spy();

        $copy = $this->tasks->duplicate(Task::findOrFail($this->task->id), 'Ship (copy)', (int) $this->owner->id);

        $this->assertSame($col, $this->description((int) $copy->id));
        Log::shouldHaveReceived('warning')->withArgs(fn (string $message): bool => str_contains($message, 'Node did not answer'))->once();
    }

    /** P8 review nit: Node hung or down costs one timeout, not one per doc (a space bin asks about every doc). */
    public function test_node_down_stops_asking_after_the_first_doc(): void
    {
        $this->live('task', (int) $this->task->id, $this->column('task'));
        $this->live('note', (int) $this->note->id, $this->column());
        $this->tasks->create($this->spaceId, ['title' => 'Second', 'description' => 'two'], (int) $this->owner->id);
        $this->live('task', (int) Task::where('title', 'Second')->value('id'), 'two');
        $calls = 0;
        Http::fake(['127.0.0.1:13720/collab/flush' => function () use (&$calls) {
            $calls++;

            throw new ConnectionException('refused');
        }]);

        app(TaskSpaceService::class)->delete(Space::findOrFail($this->spaceId), (int) $this->owner->id);

        $this->assertSame(4, $calls); // tasks, then notes: one ask and one close each, not one per doc (6)
    }

    public function test_never_inside_a_transaction_and_never_for_a_doc_that_never_had_a_room(): void
    {
        $this->live('task', (int) $this->task->id, $this->column('task'));
        DB::transaction(fn () => app(CollabDocs::class)->flush(Task::findOrFail($this->task->id)));
        app(CollabDocs::class)->flush(Note::findOrFail($this->note->id)); // no collab_docs row

        Http::assertNothingSent();
    }

    /** Phone plan §5.3: a summary or a rewrite reads the room's last unstored seconds, not the column. */
    public function test_the_ai_reads_what_the_room_holds_and_the_column_does_not(): void
    {
        $typed = $this->live('note', (int) $this->note->id, $col = $this->column());
        Settings::set('ai_tasks_enabled', '1');
        Settings::set('ai_notes_enabled', '1');
        Settings::clearCache();
        $read = [];
        $this->mock(HostAi::class, function ($ai) use (&$read): void {
            $ai->shouldReceive('configured')->andReturn(true);
            $ai->shouldReceive('complete')->andReturnUsing(function (string $system, string $user) use (&$read): array {
                $read[] = $user;

                return ['text' => 'A short summary.', 'error' => null];
            });
        });

        \App\Services\Ai\AiConsent::give((int) $this->editor->id);
        $this->app['auth']->forgetGuards();
        $this->actingAs($this->editor)->postJson('/notes/' . $this->note->id . '/ai/summary')->assertOk()->assertJsonPath('base', $typed);
        $this->home();

        $this->assertCount(1, $read);
        $this->assertStringContainsString(trim(self::TYPED), $read[0]);
        $this->assertStringNotContainsString(trim(self::TYPED), $col);
        $this->assertSame(['note.' . $this->note->id], $this->asked);
    }

    /** The share sheet's file and the shelf's zip are the column too: both ask the room first. */
    public function test_a_note_download_and_a_shelf_zip_carry_the_rooms_unstored_words(): void
    {
        $typed = $this->live('note', (int) $this->note->id, $this->column());
        $this->app['auth']->forgetGuards();

        $file = $this->actingAs($this->editor)->get('/notes/' . $this->note->id . '/download')->assertOk();
        $this->home();
        $this->assertStringContainsString(trim(self::TYPED), (string) file_get_contents($file->baseResponse->getFile()->getPathname()));

        // The shelf: a second room, on a note that lives in it.
        $folder = $this->notes->createFolder($this->spaceId, 'Runbooks', (int) $this->owner->id);
        $shelved = $this->notes->create($this->spaceId, ['title' => 'Deploy', 'body' => 'steps', 'folder_id' => $folder->id], (int) $this->owner->id);
        $this->live('note', (int) $shelved->id, 'steps');

        $this->app['auth']->forgetGuards();
        $zip = $this->actingAs($this->editor)->get('/notes/folders/' . $folder->id . '/download')->assertOk();
        $this->home();

        $path = (string) tempnam(sys_get_temp_dir(), 'piju-flush-zip-');
        file_put_contents($path, file_get_contents($zip->baseResponse->getFile()->getPathname()));
        $archive = new \ZipArchive();
        $archive->open($path);
        $this->assertStringContainsString(trim(self::TYPED), (string) $archive->getFromName('Deploy.md'));
        $archive->close();
        @unlink($path);
        $this->assertContains('note.' . $shelved->id, $this->asked);
    }
}
