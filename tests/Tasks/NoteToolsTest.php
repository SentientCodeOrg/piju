<?php

namespace SentientOS\Tests\Tasks;

use App\Jobs\ConvertAttachmentToPdf;
use App\Models\Activity;
use App\Models\Attachment;
use App\Models\Note;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\Task;
use App\Models\User;
use App\Services\AttachmentDocumentConverter;
use App\Services\NotePublication;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The note menu's Duplicate, Move to space and Convert to task — web and API.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=notetools php vendor/bin/phpunit tests/Tasks/NoteToolsTest.php
 */
final class NoteToolsTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskNoteService $notes;
    private User $owner;
    private User $viewer;
    private User $outsider;
    private int $spaceId = 0;
    private int $targetId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        Storage::fake('local');

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $notifier = new TaskNotifier($this->access);
        $this->spaces = new TaskSpaceService($this->access, $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), new TaskService($this->access, new TaskEventRecorder(), $notifier));

        $this->owner = $this->admin('owner');
        $this->viewer = $this->admin('viewer');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->targetId = (int) $this->spaces->create(['name' => 'Target', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->spaces->addMember(Space::findOrFail($this->spaceId), (int) $this->viewer->id, SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        $this->access->flush();
    }

    private function as(User $who): self
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->actingAs($who);
    }

    private function note(string $title, string $body = '', ?int $folderId = null, ?int $spaceId = null): Note
    {
        return $this->notes->create($spaceId ?? $this->spaceId, ['title' => $title, 'body' => $body, 'folder_id' => $folderId], (int) $this->owner->id);
    }

    private function label(?int $spaceId, string $name): int
    {
        return (int) DB::table('labels')->insertGetId(['space_id' => $spaceId, 'name' => $name, 'created_at' => now()]);
    }

    /** A stored file owned by a note, and its id. */
    private function file(int $noteId, string $name, string $bytes): int
    {
        $path = 'notes/' . $noteId . '/' . $name;
        Storage::disk('local')->put($path, $bytes);

        return (int) DB::table('attachments')->insertGetId([
            'tenant_id' => self::TENANT, 'note_id' => $noteId, 'filename' => $name, 'original_name' => $name,
            'mime_type' => 'text/plain', 'size_bytes' => strlen($bytes), 'storage_path' => $path,
            'uploaded_by' => (int) $this->owner->id, 'created_at' => now(),
        ]);
    }

    /** @return array<int, int> */
    private function labelsOf(int $noteId): array
    {
        return DB::table('label_note')->where('note_id', $noteId)->orderBy('label_id')->pluck('label_id')->map(fn ($id): int => (int) $id)->all();
    }

    /** @return array<int, int> */
    private function shelf(?int $folderId): array
    {
        return Note::query()->where('space_id', $this->spaceId)
            ->when($folderId === null, fn ($q) => $q->whereNull('folder_id'), fn ($q) => $q->where('folder_id', $folderId))
            ->orderBy('rank')->orderBy('id')->pluck('id')->map(fn ($id): int => (int) $id)->all();
    }

    // ------------------------------------------------------------ duplicate

    public function test_duplicate_copies_body_folder_labels_and_files_right_below_the_original(): void
    {
        $folder = (int) $this->notes->createFolder($this->spaceId, 'Shelf', (int) $this->owner->id)->id;
        $original = $this->note('Rota', 'placeholder', $folder);
        $above = $this->note('Newer', '', $folder);
        $file = $this->file((int) $original->id, 'rota.txt', 'the rota');
        DB::table('notes')->where('id', $original->id)->update(['body' => "Mondays.\n\n[rota.txt](/attachments/{$file}/preview)"]);
        $label = $this->label($this->spaceId, 'kitchen');
        DB::table('label_note')->insert(['tenant_id' => self::TENANT, 'note_id' => $original->id, 'label_id' => $label]);

        $response = $this->as($this->owner)->postJson('/notes/' . $original->id . '/duplicate')->assertOk();
        $copyId = (int) $response->json('note_id');
        $copy = Note::findOrFail($copyId);

        $this->assertTrue($response->json('success'));
        $this->assertStringContainsString('note=' . $copyId, (string) $response->json('url'));
        $this->assertSame('Copy of Rota', $copy->title);
        $this->assertSame($folder, (int) $copy->folder_id);
        $this->assertSame([$label], $this->labelsOf($copyId));
        $this->assertSame([(int) $above->id, (int) $original->id, $copyId], $this->shelf($folder), 'right below the original');

        $copied = Attachment::query()->where('note_id', $copyId)->sole();
        $this->assertNotSame($file, (int) $copied->id);
        $this->assertSame("Mondays.\n\n[rota.txt](/attachments/{$copied->id}/preview)", $copy->body);
        $this->assertStringStartsWith('notes/' . $copyId . '/', (string) $copied->storage_path);
        $this->assertSame('the rota', Storage::disk('local')->get((string) $copied->storage_path));

        // The copy's file outlives the original going to the bin.
        $this->as($this->owner)->postJson('/notes/' . $original->id . '/delete')->assertOk();
        $this->as($this->owner)->get('/attachments/' . $copied->id)->assertOk();
        $this->as($this->outsider)->get('/attachments/' . $copied->id)->assertNotFound();
    }

    public function test_duplicate_copies_a_file_the_body_never_names(): void
    {
        $original = $this->note('Rota', 'No link here.');
        $this->file((int) $original->id, 'attached.txt', 'by attach_file');

        $copyId = (int) $this->as($this->owner)->postJson('/notes/' . $original->id . '/duplicate')->assertOk()->json('note_id');

        $copied = Attachment::query()->where('note_id', $copyId)->sole();
        $this->assertSame('by attach_file', Storage::disk('local')->get((string) $copied->storage_path));
    }

    public function test_a_duplicated_files_preview_is_warmed_after_the_commit(): void
    {
        Queue::fake();
        $this->partialMock(AttachmentDocumentConverter::class, fn ($mock) => $mock->shouldReceive('isAvailable')->andReturn(true));
        $original = $this->note('Plan', 'x');
        $this->file((int) $original->id, 'plan.docx', 'bytes');

        $this->as($this->owner)->postJson('/notes/' . $original->id . '/duplicate')->assertOk();

        Queue::assertPushed(ConvertAttachmentToPdf::class, fn (ConvertAttachmentToPdf $job): bool => $job->afterCommit === true);
    }

    public function test_a_viewer_cannot_duplicate_move_or_convert_and_an_outsider_is_told_nothing(): void
    {
        $note = $this->note('Rota', 'x');

        foreach (['duplicate' => [], 'move' => ['space_id' => $this->targetId], 'to-task' => []] as $act => $body) {
            $this->as($this->viewer)->postJson('/notes/' . $note->id . '/' . $act, $body)->assertForbidden();
            $this->as($this->outsider)->postJson('/notes/' . $note->id . '/' . $act, $body)->assertNotFound();
        }

        $this->assertSame(1, Note::query()->count());
        $this->assertSame($this->spaceId, (int) Note::findOrFail($note->id)->space_id);
        $this->assertSame(0, Task::query()->count());
    }

    // ----------------------------------------------------------------- move

    public function test_move_unfiles_drops_board_labels_unpins_and_carries_its_links_and_publication(): void
    {
        $folder = (int) $this->notes->createFolder($this->spaceId, 'Shelf', (int) $this->owner->id)->id;
        $note = $this->note('Rota', 'x', $folder);
        $asker = $this->note('Asker', 'See [[Rota]]');
        $seeker = $this->note('Seeker', 'Where is [[Rota]]?', null, $this->targetId);
        $boardLabel = $this->label($this->spaceId, 'kitchen');
        $orgLabel = $this->label(null, 'everywhere');
        DB::table('label_note')->insert([
            ['tenant_id' => self::TENANT, 'note_id' => $note->id, 'label_id' => $boardLabel],
            ['tenant_id' => self::TENANT, 'note_id' => $note->id, 'label_id' => $orgLabel],
        ]);
        DB::table('notes')->where('id', $note->id)->update(['pinned_at' => now()]);
        app(NotePublication::class)->publish('note', (int) $note->id, (int) $this->owner->id, []);
        $this->assertSame((int) $note->id, (int) DB::table('note_links')->where('from_note_id', $asker->id)->value('to_note_id'));

        $response = $this->as($this->owner)->postJson('/notes/' . $note->id . '/move', ['space_id' => $this->targetId])->assertOk();

        $response->assertJsonPath('success', true)->assertJsonPath('note_id', (int) $note->id)->assertJsonPath('space_id', $this->targetId);
        $this->assertStringContainsString('note=' . $note->id, (string) $response->json('url'));

        $moved = Note::findOrFail($note->id);
        $this->assertSame($this->targetId, (int) $moved->space_id);
        $this->assertNull($moved->folder_id);
        $this->assertNull($moved->pinned_at);
        $this->assertSame([$orgLabel], $this->labelsOf((int) $note->id));
        $this->assertSame($this->targetId, (int) DB::table('published_notes')->where('note_id', $note->id)->value('space_id'));
        $this->assertNull(DB::table('note_links')->where('from_note_id', $asker->id)->value('to_note_id'), 'the old board no longer resolves it');
        $this->assertSame((int) $note->id, (int) DB::table('note_links')->where('from_note_id', $seeker->id)->value('to_note_id'), 'the new board does');
    }

    public function test_move_takes_the_publication_down_where_its_publisher_may_not_publish(): void
    {
        $theirs = (int) $this->spaces->create(['name' => 'Theirs', 'visibility' => 'private'], (int) $this->outsider->id)->id;
        $this->spaces->addMember(Space::findOrFail($theirs), (int) $this->owner->id, SpaceMember::ROLE_EDITOR, (int) $this->outsider->id);
        $note = $this->note('Rota', 'x');
        app(NotePublication::class)->publish('note', (int) $note->id, (int) $this->owner->id, []);

        $this->as($this->owner)->postJson('/notes/' . $note->id . '/move', ['space_id' => $theirs])->assertOk();

        $this->assertSame(0, DB::table('published_notes')->where('note_id', $note->id)->count());
    }

    public function test_a_day_note_cannot_move(): void
    {
        $note = $this->note('Today', 'x');
        DB::table('notes')->where('id', $note->id)->update(['journal_day' => '2026-10-30']);

        $this->as($this->owner)->postJson('/notes/' . $note->id . '/move', ['space_id' => $this->targetId])
            ->assertStatus(422)->assertJsonPath('error', __('app.note_move_journal'));

        $this->assertSame($this->spaceId, (int) Note::findOrFail($note->id)->space_id);
    }

    public function test_a_moved_note_older_than_a_namesake_there_takes_its_links(): void
    {
        $moving = $this->note('Rota', 'x');
        $younger = $this->note('Rota', 'y', null, $this->targetId);
        $seeker = $this->note('Seeker', 'Where is [[Rota]]?', null, $this->targetId);
        $this->assertSame((int) $younger->id, (int) DB::table('note_links')->where('from_note_id', $seeker->id)->value('to_note_id'));

        $this->as($this->owner)->postJson('/notes/' . $moving->id . '/move', ['space_id' => $this->targetId])->assertOk();

        $this->assertSame((int) $moving->id, (int) DB::table('note_links')->where('from_note_id', $seeker->id)->value('to_note_id'), 'the older namesake wins');
    }

    public function test_a_reader_who_cannot_see_where_it_went_gets_a_tombstone(): void
    {
        $note = $this->note('Rota', 'x');
        $sync = function (User $who, ?string $cursor = null) {
            Route::getRoutes()->getByName('api.v1.tasks.sync')?->flushController();
            $this->app['auth']->forgetGuards();

            return $this->getJson('/api/v1/tasks/sync' . ($cursor === null ? '' : '?cursor=' . urlencode($cursor)), [
                'Authorization' => 'Bearer ' . $who->createToken('probe')->plainTextToken,
                'X-Tenant-Id' => (string) self::TENANT,
            ])->assertOk();
        };

        $viewerFirst = $sync($this->viewer);
        $ownerFirst = $sync($this->owner);
        $this->assertContains((int) $note->id, array_column($viewerFirst->json('notes'), 'id'));

        $this->as($this->owner)->postJson('/notes/' . $note->id . '/move', ['space_id' => $this->targetId])->assertOk();
        // A closed second — see TaskTransferTombstoneTest::closeTheSecond().
        DB::table('note_departures')->update(['departed_at' => now()->subMinute()]);

        $viewerNext = $sync($this->viewer, (string) $viewerFirst->json('cursor'));
        $this->assertSame([(int) $note->id], $viewerNext->json('tombstones.note'));
        $this->assertSame([], $sync($this->viewer, (string) $viewerNext->json('cursor'))->json('tombstones.note'), 'sent once');

        // The owner sees the target: the row, never a tombstone that would delete it.
        $ownerNext = $sync($this->owner, (string) $ownerFirst->json('cursor'));
        $this->assertNotContains((int) $note->id, $ownerNext->json('tombstones.note'));
        $this->assertContains((int) $note->id, array_column($ownerNext->json('notes'), 'id'));
    }

    public function test_move_refuses_another_workspace_a_read_only_board_an_archived_one_and_its_own(): void
    {
        $note = $this->note('Rota', 'x');

        $tenant = $this->secondWorkspace('Elsewhere', $this->owner);
        TenantContext::actIn($tenant);
        $this->access->flush();
        $far = (int) $this->spaces->create(['name' => 'Far', 'visibility' => 'private'], (int) $this->owner->id)->id;
        TenantContext::actIn(self::TENANT);

        $theirs = (int) $this->spaces->create(['name' => 'Theirs', 'visibility' => 'private'], (int) $this->outsider->id)->id;
        $this->spaces->addMember(Space::findOrFail($theirs), (int) $this->owner->id, SpaceMember::ROLE_VIEWER, (int) $this->outsider->id);
        $archived = (int) $this->spaces->create(['name' => 'Old', 'visibility' => 'private'], (int) $this->owner->id)->id;
        DB::table('spaces')->where('id', $archived)->update(['archived_at' => now()]);

        $refused = __('app.note_move_refused');
        $this->as($this->owner)->postJson('/notes/' . $note->id . '/move', ['space_id' => $far])->assertStatus(422)->assertJsonPath('error', $refused);
        $this->as($this->owner)->postJson('/notes/' . $note->id . '/move', ['space_id' => $archived])->assertStatus(422)->assertJsonPath('error', $refused);
        $this->as($this->owner)->postJson('/notes/' . $note->id . '/move', ['space_id' => $this->spaceId])->assertStatus(422);
        $this->as($this->owner)->postJson('/notes/' . $note->id . '/move', ['space_id' => $theirs])->assertForbidden();
        $this->as($this->owner)->postJson('/notes/' . $note->id . '/move', [])->assertStatus(422);

        $this->assertSame($this->spaceId, (int) Note::findOrFail($note->id)->space_id);
    }

    public function test_space_options_list_editable_boards_of_the_notes_workspace_but_its_own(): void
    {
        $note = $this->note('Rota', 'x');
        $theirs = (int) $this->spaces->create(['name' => 'Theirs', 'visibility' => 'private'], (int) $this->outsider->id)->id;
        $this->spaces->addMember(Space::findOrFail($theirs), (int) $this->owner->id, SpaceMember::ROLE_VIEWER, (int) $this->outsider->id);
        $archived = (int) $this->spaces->create(['name' => 'Old', 'visibility' => 'private'], (int) $this->owner->id)->id;
        DB::table('spaces')->where('id', $archived)->update(['archived_at' => now()]);
        $tenant = $this->secondWorkspace('Elsewhere', $this->owner);
        TenantContext::actIn($tenant);
        $this->access->flush();
        $far = (int) $this->spaces->create(['name' => 'Far', 'visibility' => 'private'], (int) $this->owner->id)->id;
        TenantContext::actIn(self::TENANT);

        $spaces = $this->as($this->owner)->getJson('/notes/' . $note->id . '/space-options')->assertOk()->assertJsonPath('success', true)->json('spaces');
        $ids = array_column($spaces, 'id');

        $this->assertContains($this->targetId, $ids);
        foreach ([$this->spaceId, $theirs, $archived, $far] as $absent) {
            $this->assertNotContains($absent, $ids);
        }
        $row = $spaces[array_search($this->targetId, $ids, true)];
        $this->assertSame('Target', $row['name']);
        $this->assertArrayHasKey('teams', $row);
        $this->assertArrayHasKey('color', $row);

        $this->as($this->outsider)->getJson('/notes/' . $note->id . '/space-options')->assertNotFound();
    }

    // -------------------------------------------------------------- to task

    public function test_to_task_makes_the_task_hands_it_the_files_and_bins_a_restorable_note(): void
    {
        $note = $this->note('Fix the boiler', 'placeholder');
        $file = $this->file((int) $note->id, 'quote.txt', 'the quote');
        $body = "Call Mario.\n\n[quote.txt](/attachments/{$file}/preview)";
        DB::table('notes')->where('id', $note->id)->update(['body' => $body]);
        $label = $this->label($this->spaceId, 'house');
        DB::table('label_note')->insert(['tenant_id' => self::TENANT, 'note_id' => $note->id, 'label_id' => $label]);

        $response = $this->as($this->owner)->postJson('/notes/' . $note->id . '/to-task')->assertOk();
        $taskId = (int) $response->json('task_id');
        $task = Task::findOrFail($taskId);

        $this->assertSame('/items/' . $taskId . '/open', $response->json('url'));
        $this->assertSame('Fix the boiler', $task->title);
        $this->assertSame($body, $task->description);
        $this->assertSame($this->spaceId, (int) $task->space_id);
        $this->assertSame([$label], DB::table('label_task')->where('task_id', $taskId)->pluck('label_id')->map(fn ($id): int => (int) $id)->all());
        $this->assertSame([$taskId, null], [(int) Attachment::findOrFail($file)->task_id, Attachment::findOrFail($file)->note_id]);
        $this->assertSoftDeleted('notes', ['id' => $note->id]);
        $this->as($this->owner)->get('/attachments/' . $file)->assertOk();

        $event = Activity::query()->where('task_id', $taskId)->where('event_type', Activity::TYPE_CONVERTED_FROM_NOTE)->sole();
        $this->assertSame(['note_id' => (int) $note->id, 'title' => 'Fix the boiler'], [
            'note_id' => (int) $event->payload['note_id'], 'title' => $event->payload['title'],
        ]);

        $this->as($this->owner)->postJson('/notes/' . $note->id . '/restore')->assertOk();
        $this->assertNotNull(Note::find($note->id));
    }

    // ------------------------------------------------------------------ api

    public function test_the_api_mirrors_answer_the_same_json(): void
    {
        $note = $this->note('Rota', 'x');
        $headers = ['Authorization' => 'Bearer ' . $this->owner->createToken('probe', ['*'])->plainTextToken];

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/v1/notes/' . $note->id . '/space-options', $headers)->assertOk()->assertJsonPath('spaces.0.id', $this->targetId);

        $this->app['auth']->forgetGuards();
        $copyId = (int) $this->postJson('/api/v1/notes/' . $note->id . '/duplicate', [], $headers)->assertOk()->json('note_id');
        $this->assertSame('Copy of Rota', Note::findOrFail($copyId)->title);

        $this->app['auth']->forgetGuards();
        $this->postJson('/api/v1/notes/' . $copyId . '/move', ['space_id' => $this->targetId], $headers)->assertOk()->assertJsonPath('space_id', $this->targetId);

        $this->app['auth']->forgetGuards();
        $taskId = (int) $this->postJson('/api/v1/notes/' . $copyId . '/to-task', [], $headers)->assertOk()->json('task_id');
        $this->assertSame($this->targetId, (int) Task::findOrFail($taskId)->space_id);
    }
}
