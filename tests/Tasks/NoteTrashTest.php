<?php

namespace Tests\Tasks;

use App\Models\Activity;
use App\Models\Note;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\NotePublication;
use App\Services\TaskAccessDenied;
use App\Services\TaskAccessService;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskPurgeService;
use App\Services\TaskRuleViolation;
use App\Services\TaskSpaceService;
use App\Services\TaskTrashService;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * N3 of `dev-docs/2026-09-30-notes-improvements.md` (D4): notes in the task bin.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=<you> php vendor/bin/phpunit tests/Tasks/NoteTrashTest.php
 */
final class NoteTrashTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskNoteService $notes;
    private TaskTrashService $trash;

    private User $owner;
    private User $editor;
    private User $viewer;
    private int $spaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->notes = app(TaskNoteService::class);
        $this->trash = app(TaskTrashService::class);

        $this->owner = $this->admin('owner');
        $this->editor = $this->admin('editor');
        $this->viewer = $this->admin('viewer');
        $this->access->flush();

        $space = $this->spaces->create(['name' => 'Ops'], (int) $this->owner->id);
        $this->spaceId = (int) $space->id;
        $this->spaces->addMember($space, (int) $this->editor->id, SpaceMember::ROLE_EDITOR, (int) $this->owner->id);
        $this->spaces->addMember($space, (int) $this->viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();
    }

    // ------------------------------------------------------------- helpers

    private function binned(string $title = 'Rota'): Note
    {
        $note = $this->notes->create($this->spaceId, ['title' => $title, 'body' => 'Mondays.'], (int) $this->owner->id);
        $this->notes->delete($note, (int) $this->owner->id);

        return $note;
    }

    private function id(User $user): int
    {
        return (int) $user->id;
    }

    /** @param array<string, mixed> $payload */
    private function api(User $as, string $method, string $uri, array $payload = []): TestResponse
    {
        $this->app['auth']->forgetGuards();

        $response = $this->json($method, $uri, $payload, [
            'Authorization' => 'Bearer ' . $as->createToken('probe')->plainTextToken,
            'X-Idempotency-Key' => bin2hex(random_bytes(8)),
        ]);
        \App\Support\Tenancy\TenantContext::apply([self::TENANT], self::TENANT);

        return $response;
    }

    private function noteRows(): int
    {
        return DB::table('notes')->count();
    }

    // ------------------------------------------------------------- restore

    public function test_restore_needs_edit(): void
    {
        $note = $this->binned();

        try {
            $this->trash->restoreNote((int) $note->id, $this->id($this->viewer));
            $this->fail('A viewer restored a note.');
        } catch (TaskAccessDenied) {
            $this->assertNotNull(Note::withTrashed()->find($note->id)->deleted_at);
        }

        $this->trash->restoreNote((int) $note->id, $this->id($this->editor));
        $this->assertNull(Note::find($note->id)?->deleted_at);
    }

    public function test_restore_clears_who_and_leaves_updated_at_and_resends_via_the_feed(): void
    {
        $note = $this->binned();
        DB::table('notes')->where('id', $note->id)->update([
            'updated_at' => '2026-01-01 10:00:00',
            'touched_at' => '2026-01-01 10:00:00',
        ]);

        $this->trash->restoreNote((int) $note->id, $this->id($this->editor));

        $row = DB::table('notes')->where('id', $note->id)->first();
        $this->assertNull($row->deleted_at);
        $this->assertNull($row->deleted_by);
        $this->assertStringStartsWith('2026-01-01 10:00:00', (string) $row->updated_at);
        $this->assertGreaterThan('2026-01-02', (string) $row->touched_at);
    }

    public function test_labels_backlinks_and_the_share_link_are_back(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'x'], $this->id($this->owner));
        $token = app(NotePublication::class)->publish('note', (int) $note->id, $this->id($this->owner), [])->token;
        DB::table('label_note')->insert(['tenant_id' => self::TENANT, 'note_id' => $note->id, 'label_id' => 77]);
        DB::table('note_links')->insert([
            'tenant_id' => self::TENANT, 'space_id' => $this->spaceId, 'from_note_id' => 9001, 'to_note_id' => $note->id,
        ]);

        $this->notes->delete($note, $this->id($this->owner));
        $this->trash->restoreNote((int) $note->id, $this->id($this->owner));

        $this->assertSame(1, DB::table('label_note')->where('note_id', $note->id)->count());
        $this->assertSame(1, DB::table('note_links')->where('to_note_id', $note->id)->count());
        $this->assertNotNull(app(NotePublication::class)->resolve($token));
        $this->assertSame((int) $note->id, (int) DB::table('published_notes')->where('token', $token)->value('note_id'));
    }

    public function test_a_note_whose_folder_was_deleted_comes_back_unfiled(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Shelf', $this->id($this->owner));
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'x', 'folder_id' => $folder->id], $this->id($this->owner));
        $this->notes->delete($note, $this->id($this->owner));
        $this->notes->deleteFolder($folder, $this->id($this->owner));

        $this->trash->restoreNote((int) $note->id, $this->id($this->owner));

        $this->assertNull(Note::find($note->id)->folder_id);
    }

    public function test_a_trashed_space_refuses(): void
    {
        $note = $this->binned();
        $this->spaces->delete(\App\Models\Space::find($this->spaceId), $this->id($this->owner));
        $this->access->flush();

        $this->expectException(TaskRuleViolation::class);
        $this->trash->restoreNote((int) $note->id, $this->id($this->owner));
    }

    public function test_the_timeline_says_restored(): void
    {
        $note = $this->binned('Rota');
        $this->trash->restoreNote((int) $note->id, $this->id($this->owner));

        $row = Activity::query()->where('event_type', Activity::TYPE_NOTE)->orderByDesc('id')->first();
        $this->assertSame('restored', $row->payload['action'] ?? json_decode((string) $row->payload, true)['action']);
        $this->assertStringContainsString('restored the note', __('app.event_note_restored', ['title' => 'Rota']));
    }

    // --------------------------------------------------------------- purge

    public function test_purge_note_ids_clears_the_four_tables_and_spares_live_notes(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Gone', 'body' => 'x'], $this->id($this->owner));
        app(NotePublication::class)->publish('note', (int) $note->id, $this->id($this->owner), []);
        $this->notes->delete($note, $this->id($this->owner));
        $live = $this->notes->create($this->spaceId, ['title' => 'Live', 'body' => 'x'], $this->id($this->owner));
        DB::table('label_note')->insert(['tenant_id' => self::TENANT, 'note_id' => $note->id, 'label_id' => 77]);
        DB::table('note_links')->insert(['tenant_id' => self::TENANT, 'space_id' => $this->spaceId, 'from_note_id' => $note->id, 'to_note_id' => 9001]);
        DB::table('note_links')->insert(['tenant_id' => self::TENANT, 'space_id' => $this->spaceId, 'from_note_id' => 9001, 'to_note_id' => $note->id]);

        $result = app(TaskPurgeService::class)->purgeNoteIds([(int) $note->id, (int) $live->id]);

        $this->assertSame([(int) $note->id], $result['purged_ids']);
        $this->assertSame(0, DB::table('notes')->where('id', $note->id)->count());
        $this->assertSame(0, DB::table('label_note')->where('note_id', $note->id)->count());
        $this->assertSame(0, DB::table('note_links')->where('from_note_id', $note->id)->orWhere('to_note_id', $note->id)->count());
        $this->assertSame(0, DB::table('published_notes')->where('note_id', $note->id)->count());
        $this->assertSame(1, DB::table('notes')->where('id', $live->id)->count());
    }

    public function test_retention_purges_only_past_the_window(): void
    {
        $old = $this->binned('Old');
        $recent = $this->binned('Recent');
        DB::table('notes')->where('id', $old->id)->update(['deleted_at' => now()->subDays(100)]);
        DB::table('notes')->where('id', $recent->id)->update(['deleted_at' => now()->subDays(10)]);

        $result = app(TaskPurgeService::class)->purge(90);

        $this->assertSame(1, $result['notes']);
        $this->assertNull(DB::table('notes')->where('id', $old->id)->first());
        $this->assertNotNull(DB::table('notes')->where('id', $recent->id)->first());
    }

    public function test_a_space_purge_leaves_no_notes_folders_or_label_rows(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Shelf', $this->id($this->owner));
        $note = $this->notes->create($this->spaceId, ['title' => 'Rota', 'body' => 'x', 'folder_id' => $folder->id], $this->id($this->owner));
        DB::table('label_note')->insert(['tenant_id' => self::TENANT, 'note_id' => $note->id, 'label_id' => 77]);
        DB::table('spaces')->where('id', $this->spaceId)->update(['deleted_at' => now()->subDays(100)]);

        app(TaskPurgeService::class)->purge(90);

        $this->assertSame(0, DB::table('notes')->where('space_id', $this->spaceId)->count());
        $this->assertSame(0, DB::table('note_folders')->where('space_id', $this->spaceId)->count());
        $this->assertSame(0, DB::table('label_note')->where('note_id', $note->id)->count());
    }

    // ----------------------------------------------------------------- API

    public function test_the_api_lists_notes_only_with_kinds(): void
    {
        $note = $this->binned('Rota');

        $plain = $this->api($this->owner, 'GET', '/api/v1/trash')->assertOk();
        $this->assertSame([], $plain->json('data.items') ?? $plain->json('items'));

        $with = $this->api($this->owner, 'GET', '/api/v1/trash?kinds=task,note')->assertOk();
        $items = $with->json('data.items') ?? $with->json('items');
        $this->assertCount(1, $items);
        $this->assertSame('note', $items[0]['kind']);
        $this->assertSame((int) $note->id, $items[0]['id']);
        $this->assertTrue($items[0]['deleted_by_you']);
        $this->assertSame(0, $items[0]['subtask_count']);
    }

    public function test_an_old_shape_empty_leaves_every_trashed_note(): void
    {
        $this->binned('A');
        $this->binned('B');

        $this->api($this->owner, 'POST', '/api/v1/trash/empty')->assertOk();
        $this->assertSame(2, $this->noteRows());

        $this->api($this->owner, 'POST', '/api/v1/trash/empty', ['kinds' => ['task', 'note']])->assertOk();
        $this->assertSame(0, $this->noteRows());
    }

    public function test_bulk_touches_notes_only_with_kinds(): void
    {
        $a = $this->binned('A');

        $this->api($this->owner, 'POST', '/api/v1/trash/bulk', ['note_ids' => [$a->id], 'action' => 'purge'])->assertOk();
        $this->assertSame(1, $this->noteRows());

        $this->api($this->owner, 'POST', '/api/v1/trash/bulk', ['note_ids' => [$a->id], 'kinds' => ['task', 'note'], 'action' => 'restore'])->assertOk();
        $this->assertNull(Note::find($a->id)->deleted_at ?? null);
    }

    private function binnedTask(string $title = 'Receipts'): int
    {
        $svc = app(\App\Services\TaskService::class);
        $task = $svc->create($this->spaceId, ['title' => $title], $this->id($this->owner));
        $svc->delete($task, $this->id($this->owner));

        return (int) $task->id;
    }

    private function taskRows(): int
    {
        return DB::table('tasks')->count();
    }

    public function test_kinds_note_lists_notes_alone_and_no_kinds_lists_tasks_alone(): void
    {
        $this->binned('Rota');
        $this->binnedTask();
        $kinds = fn (string $q) => array_column(($r = $this->api($this->owner, 'GET', '/api/v1/trash' . $q)->assertOk())->json('data.items') ?? $r->json('items'), 'kind');

        $this->assertSame(['note'], $kinds('?kinds=note'));
        $this->assertSame(['task'], $kinds(''));
        $this->assertEqualsCanonicalizing(['task', 'note'], $kinds('?kinds=task,note'));
    }

    public function test_empty_with_kinds_note_leaves_tasks(): void
    {
        $this->binned('A');
        $this->binnedTask();

        $this->api($this->owner, 'POST', '/api/v1/trash/empty', ['kinds' => ['note']])->assertOk();
        $this->assertSame(0, $this->noteRows());
        $this->assertSame(1, $this->taskRows());

        $this->binned('B');
        $this->api($this->owner, 'POST', '/api/v1/trash/empty', ['kinds' => ['task', 'note']])->assertOk();
        $this->assertSame(0, $this->noteRows());
        $this->assertSame(0, $this->taskRows());
    }

    public function test_bulk_with_kinds_note_ignores_task_ids(): void
    {
        $note = $this->binned('A');
        $task = $this->binnedTask();

        $this->api($this->owner, 'POST', '/api/v1/trash/bulk', ['task_ids' => [$task], 'note_ids' => [$note->id], 'kinds' => ['note'], 'action' => 'purge'])->assertOk();
        $this->assertSame(0, $this->noteRows());
        $this->assertSame(1, $this->taskRows());
    }

    public function test_the_note_routes_restore_and_purge(): void
    {
        $a = $this->binned('A');
        $b = $this->binned('B');

        $this->api($this->viewer, 'POST', "/api/v1/notes/{$a->id}/restore")->assertStatus(403);
        $this->api($this->editor, 'POST', "/api/v1/notes/{$a->id}/restore")->assertOk();
        $this->assertNull(Note::find($a->id)->deleted_at);

        $this->api($this->editor, 'POST', "/api/v1/notes/{$b->id}/purge")->assertOk();
        $this->assertSame(0, DB::table('notes')->where('id', $b->id)->count());

        // A live note is never purged through the bin.
        $this->api($this->editor, 'POST', "/api/v1/notes/{$a->id}/purge")->assertStatus(422);
        $this->assertSame(1, DB::table('notes')->where('id', $a->id)->count());
    }

    public function test_the_web_bin_lists_notes_for_its_own_screen(): void
    {
        $this->binned('Rota');
        $this->app['auth']->forgetGuards();

        $this->actingAs($this->owner)->get('/trash')->assertOk()
            ->assertInertia(fn ($page) => $page->where('items.0.kind', 'note'));
        \App\Support\Tenancy\TenantContext::apply([self::TENANT], self::TENANT);
    }
}
