<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Attachment;
use App\Models\Note;
use App\Models\Task;
use App\Models\User;
use App\Services\AttachmentArchiveLister;
use App\Services\AttachmentDocumentConverter;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskPurgeService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\Concerns\BuildsTaskSchema;
use Tests\RefusesUnderRls;
use Tests\TestCase;
use ZipArchive;

/**
 * A file belongs to a task OR a note — A0 of
 * dev-docs/2026-10-02-notes-bigger-items.md: a task converted to a note keeps
 * its files, through the conversion and through the bin's purge.
 */
final class NoteFilesTest extends TestCase
{
    use BuildsTaskSchema;
    use RefusesUnderRls;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskNoteService $notes;
    private User $owner;
    private User $outsider;
    private int $spaceId = 0;
    private int $otherSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        Storage::fake('local');
        config(['piju.hosts.app' => 'app.piju.test']);

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $notifier = new TaskNotifier($this->access);
        $this->spaces = new TaskSpaceService($this->access, $notifier);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $this->tasks);

        $this->owner = $this->admin('owner');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->otherSpaceId = (int) $this->spaces->create(['name' => 'Elsewhere', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->access->flush();
    }

    private function png(): string
    {
        $image = imagecreatetruecolor(3, 2);
        ob_start();
        imagepng($image);

        return (string) ob_get_clean();
    }

    /**
     * A stored file and its row; owned by the task unless a note is given.
     */
    private function file(?int $taskId, string $name, string $bytes, ?int $commentId = null, ?int $noteId = null, int $tenantId = self::TENANT): int
    {
        $path = ($noteId !== null ? 'notes/' . $noteId : 'tasks/' . $taskId) . '/' . $name;
        Storage::disk('local')->put($path, $bytes);

        return (int) DB::table('attachments')->insertGetId([
            'tenant_id' => $tenantId,
            'task_id' => $taskId,
            'note_id' => $noteId,
            'comment_id' => $commentId,
            'filename' => $name,
            'original_name' => $name,
            'mime_type' => 'application/octet-stream',
            'size_bytes' => strlen($bytes),
            'storage_path' => $path,
            'uploaded_by' => (int) $this->owner->id,
            'created_at' => now(),
        ]);
    }

    private function comment(int $taskId): int
    {
        return (int) DB::table('comments')->insertGetId([
            'tenant_id' => self::TENANT,
            'task_id' => $taskId,
            'user_id' => (int) $this->owner->id,
            'body' => 'see attached',
            'created_at' => now(),
        ]);
    }

    private function as(User $who): self
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->actingAs($who);
    }

    private function convert(int $taskId): Note
    {
        $id = (int) $this->as($this->owner)->postJson('/items/' . $taskId . '/to-note')->assertOk()->json('note_id');

        return Note::findOrFail($id);
    }

    private function bytes(TestResponse $response): string
    {
        return (string) file_get_contents($response->baseResponse->getFile()->getPathname());
    }

    private function owner(int $attachmentId): array
    {
        $row = DB::table('attachments')->where('id', $attachmentId)->first(['task_id', 'note_id', 'comment_id']);

        return [$row->task_id === null ? null : (int) $row->task_id, $row->note_id === null ? null : (int) $row->note_id, $row->comment_id];
    }

    private function failingDisk(string $method): void
    {
        $real = Storage::disk('local');
        $disk = \Mockery::mock($real)->makePartial();
        $disk->shouldReceive($method)->andReturn(false);
        Storage::shouldReceive('disk')->with('local')->andReturn($disk);
    }

    private function purge(): TaskPurgeService
    {
        return app(TaskPurgeService::class);
    }

    // ------------------------------------------------------------ conversion

    /**
     * @return array{task: int, image: int, pdf: int, named: int, unnamed: int, note: Note}
     */
    private function convertedTask(): array
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Floor plan'], (int) $this->owner->id);
        $taskId = (int) $task->id;
        $image = $this->file($taskId, 'photo.png', $this->png());
        $pdf = $this->file($taskId, 'spec.pdf', '%PDF-1.4 spec');
        $named = $this->file($taskId, 'sketch.png', $this->png(), $this->comment($taskId));
        $unnamed = $this->file($taskId, 'aside.pdf', '%PDF-1.4 aside', $this->comment($taskId));

        DB::table('tasks')->where('id', $taskId)->update([
            'description' => "The room.\n\n![photo](/attachments/{$image}/preview)\n\n![sketch](/attachments/{$named}/preview)",
        ]);

        return ['task' => $taskId, 'image' => $image, 'pdf' => $pdf, 'named' => $named, 'unnamed' => $unnamed, 'note' => $this->convert($taskId)];
    }

    public function test_conversion_moves_the_files_and_every_reader_follows_the_note(): void
    {
        ['task' => $taskId, 'image' => $image, 'pdf' => $pdf, 'named' => $named, 'unnamed' => $unnamed, 'note' => $note] = $this->convertedTask();
        $noteId = (int) $note->id;

        $this->assertNotNull(Task::withTrashed()->find($taskId)->deleted_at);
        $this->assertSame([null, $noteId, null], $this->owner($image));
        $this->assertSame([null, $noteId, null], $this->owner($pdf));
        $this->assertSame([null, $noteId, null], $this->owner($named), 'a comment file the body names moves, comment_id cleared');
        $this->assertSame($taskId, $this->owner($unnamed)[0], 'a comment file the body does not name stays with the task');
        $this->assertNull($this->owner($unnamed)[1]);

        $this->assertStringEndsWith(
            "![sketch](/attachments/{$named}/preview)\n\n- [spec.pdf](/attachments/{$pdf}/preview)",
            (string) $note->body
        );

        foreach ([$image, $pdf, $named] as $id) {
            $this->as($this->owner)->get('/attachments/' . $id . '/preview')->assertOk();
            $this->as($this->owner)->get('/attachments/' . $id)->assertOk();
            $this->as($this->outsider)->get('/attachments/' . $id . '/preview')->assertNotFound();
            $this->as($this->outsider)->get('/attachments/' . $id)->assertNotFound();
        }

        $zipPath = (string) tempnam(sys_get_temp_dir(), 'piju-test-zip-');
        file_put_contents($zipPath, $this->bytes($this->as($this->owner)->get('/notes/' . $noteId . '/download')->assertOk()));
        $zip = new ZipArchive();
        $this->assertTrue($zip->open($zipPath) === true);
        $entries = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $entries[] = (string) $zip->getNameIndex($i);
        }
        $zip->close();
        unlink($zipPath);
        $this->assertContains('attachments/' . $image . '-photo.png', $entries);
        $this->assertContains('attachments/' . $pdf . '-spec.pdf', $entries);
        $this->assertContains('attachments/' . $named . '-sketch.png', $entries);

        $rtf = $this->bytes($this->as($this->owner)->get('/notes/' . $noteId . '/download?format=rtf')->assertOk());
        $this->assertSame(2, substr_count($rtf, '\pict'), 'both pictures embed');
    }

    public function test_a_failure_inside_the_conversion_leaves_the_task_and_its_files_alone(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Fragile'], (int) $this->owner->id);
        $file = $this->file((int) $task->id, 'keep.pdf', '%PDF');

        $exploding = new class extends TaskEventRecorder {
            public function convertedToNote(Task $task, ?int $adminId, int $noteId, string $title): \App\Models\Activity
            {
                throw new RuntimeException('after the move');
            }
        };
        $notes = new TaskNoteService($this->access, new TaskNotifier($this->access), $exploding, $this->tasks);

        try {
            $notes->fromTask($task, (int) $this->owner->id);
            $this->fail('the conversion should have thrown');
        } catch (RuntimeException $e) {
            $this->assertSame('after the move', $e->getMessage());
        }

        $this->assertNull(Task::withTrashed()->find($task->id)->deleted_at);
        $this->assertSame([(int) $task->id, null, null], $this->owner($file));
        $this->assertSame(0, Note::withTrashed()->where('converted_from_task_id', $task->id)->count());
    }

    /**
     * Two notes in two workspaces, each holding `report.docx`: the preview
     * cache is keyed by the file's directory, so neither serves the other's PDF.
     */
    public function test_same_named_files_on_two_notes_in_two_workspaces_keep_their_own_preview(): void
    {
        $tenant = $this->secondWorkspace('Other', $this->owner);
        TenantContext::actIn($tenant);
        $this->access->flush();
        $farSpace = (int) $this->spaces->create(['name' => 'Far', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $far = $this->tasks->create($farSpace, ['title' => 'Far report'], (int) $this->owner->id);
        $farFile = $this->file((int) $far->id, 'report.docx', 'far docx', null, null, $tenant);
        $farZip = $this->file((int) $far->id, 'bundle.zip', 'far zip', null, null, $tenant);
        TenantContext::actIn(self::TENANT);
        $this->access->flush();

        $near = $this->tasks->create($this->spaceId, ['title' => 'Near report'], (int) $this->owner->id);
        $nearFile = $this->file((int) $near->id, 'report.docx', 'near docx');
        $nearZip = $this->file((int) $near->id, 'bundle.zip', 'near zip');

        $this->convert((int) $near->id);
        $this->convert((int) $far->id);

        $converter = app(AttachmentDocumentConverter::class);
        foreach ([$nearFile => '%PDF near', $farFile => '%PDF far'] as $id => $pdf) {
            Storage::disk('local')->put($converter->cachePath(Attachment::withoutGlobalScopes()->findOrFail($id)), $pdf);
        }

        $this->assertSame('%PDF near', $this->bytes($this->as($this->owner)->get('/attachments/' . $nearFile . '/preview')->assertOk()));
        $this->assertSame('%PDF far', $this->bytes($this->as($this->owner)->get('/attachments/' . $farFile . '/preview')->assertOk()));

        $lister = app(AttachmentArchiveLister::class);
        foreach ([$nearZip => 'near listing', $farZip => 'far listing'] as $id => $listing) {
            Storage::disk('local')->put($lister->cachePath(Attachment::withoutGlobalScopes()->findOrFail($id)), $listing);
        }

        $this->assertSame('near listing', $this->as($this->owner)->get('/attachments/' . $nearZip . '/preview')->assertOk()->getContent());
        $this->assertSame('far listing', $this->as($this->owner)->get('/attachments/' . $farZip . '/preview')->assertOk()->getContent());
    }

    public function test_the_scope_stays_grouped_under_a_chained_id_filter(): void
    {
        ['image' => $image, 'pdf' => $pdf] = $this->convertedTask();
        $live = $this->tasks->create($this->spaceId, ['title' => 'Live'], (int) $this->owner->id);
        $taskFile = $this->file((int) $live->id, 'live.pdf', '%PDF');
        $this->access->flush();

        $this->assertSame([$pdf], Attachment::visibleTo((int) $this->owner->id)->whereIn('id', [$pdf])->pluck('id')->map(fn ($id) => (int) $id)->all());
        $this->assertSame([$taskFile], Attachment::visibleTo((int) $this->owner->id)->whereIn('id', [$taskFile])->pluck('id')->map(fn ($id) => (int) $id)->all());
        $this->assertSame([], Attachment::visibleTo((int) $this->outsider->id)->whereIn('id', [$image, $taskFile])->pluck('id')->all());
    }

    public function test_search_finds_a_converted_file_under_the_notes_board(): void
    {
        $this->convertedTask();

        foreach (['', '&space=' . $this->spaceId] as $narrow) {
            $files = collect($this->as($this->owner)->getJson('/search/results?q=spec' . $narrow)->assertOk()->json('results'))
                ->where('kind', 'file')->values();

            $this->assertCount(1, $files, 'search' . $narrow);
            $this->assertSame('Ops', $files[0]['space']);
        }
    }

    // ----------------------------------------------------------------- purge

    public function test_purging_the_binned_task_keeps_the_notes_files_and_reclaims_the_rest(): void
    {
        ['task' => $taskId, 'image' => $image, 'unnamed' => $unnamed] = $this->convertedTask();
        $unnamedPath = 'tasks/' . $taskId . '/aside.pdf';
        Storage::disk('local')->put('tasks/' . $taskId . '/.previews/old.pdf', 'cache');

        $result = $this->purge()->purgeTaskIds([$taskId]);

        $this->assertSame([$taskId], $result['purged_ids']);
        $this->assertSame(0, DB::table('tasks')->where('id', $taskId)->count());
        Storage::disk('local')->assertMissing($unnamedPath);
        Storage::disk('local')->assertMissing('tasks/' . $taskId . '/.previews/old.pdf');
        $this->assertSame(0, DB::table('attachments')->where('id', $unnamed)->count());
        Storage::disk('local')->assertExists('tasks/' . $taskId . '/photo.png');
        $this->as($this->owner)->get('/attachments/' . $image . '/preview')->assertOk();
    }

    public function test_a_failed_delete_during_the_task_purge_keeps_the_task_stuck(): void
    {
        ['task' => $taskId, 'unnamed' => $unnamed] = $this->convertedTask();
        $this->failingDisk('delete');

        $result = $this->purge()->purgeTaskIds([$taskId]);

        $this->assertSame([], $result['purged_ids']);
        $this->assertGreaterThan(0, $result['errors']);
        $this->assertSame(1, DB::table('tasks')->where('id', $taskId)->count());
        $this->assertSame(1, DB::table('attachments')->where('id', $unnamed)->count());
    }

    /**
     * @return array{binned: int, heir: int, rehomed: int, foreign: int, orphan: int}
     */
    private function binnedNoteWithFiles(): array
    {
        $binned = (int) $this->notes->create($this->spaceId, ['title' => 'Old', 'body' => 'x'], (int) $this->owner->id)->id;
        $rehomed = $this->file(null, 'kept.png', $this->png(), null, $binned);
        $foreign = $this->file(null, 'far.png', $this->png(), null, $binned);
        $orphan = $this->file(null, 'gone.docx', 'docx', null, $binned);

        $heir = (int) $this->notes->create($this->spaceId, ['title' => 'Fork', 'body' => "![k](/attachments/{$rehomed}/preview)"], (int) $this->owner->id)->id;
        $this->notes->create($this->otherSpaceId, ['title' => 'Other board', 'body' => "![f](/attachments/{$foreign}/preview)"], (int) $this->owner->id);
        DB::table('notes')->where('id', $binned)->update(['deleted_at' => now()]);

        return ['binned' => $binned, 'heir' => $heir, 'rehomed' => $rehomed, 'foreign' => $foreign, 'orphan' => $orphan];
    }

    public function test_purging_a_note_rehomes_on_the_same_board_and_deletes_the_rest_with_caches(): void
    {
        ['binned' => $binned, 'heir' => $heir, 'rehomed' => $rehomed, 'foreign' => $foreign, 'orphan' => $orphan] = $this->binnedNoteWithFiles();
        $file = Attachment::withoutGlobalScopes()->findOrFail($orphan);
        $pdfCache = app(AttachmentDocumentConverter::class)->cachePath($file);
        $listing = app(AttachmentArchiveLister::class)->cachePath($file);
        Storage::disk('local')->put($pdfCache, '%PDF');
        Storage::disk('local')->put($listing, 'listing');

        $result = $this->purge()->purgeNoteIds([$binned]);

        $this->assertSame([$binned], $result['purged_ids']);
        $this->assertSame(0, DB::table('notes')->where('id', $binned)->count());
        $this->assertSame([null, $heir, null], $this->owner($rehomed));
        Storage::disk('local')->assertExists('notes/' . $binned . '/kept.png');
        $this->as($this->owner)->get('/attachments/' . $rehomed . '/preview')->assertOk();

        foreach ([$foreign, $orphan] as $id) {
            $this->assertSame(0, DB::table('attachments')->where('id', $id)->count());
        }
        Storage::disk('local')->assertMissing('notes/' . $binned . '/far.png');
        Storage::disk('local')->assertMissing('notes/' . $binned . '/gone.docx');
        Storage::disk('local')->assertMissing($pdfCache);
        Storage::disk('local')->assertMissing($listing);
    }

    public function test_a_failed_delete_during_the_note_purge_keeps_the_notes_rows(): void
    {
        ['binned' => $binned, 'orphan' => $orphan] = $this->binnedNoteWithFiles();
        $this->failingDisk('delete');

        $result = $this->purge()->purgeNoteIds([$binned]);

        $this->assertSame([], $result['purged_ids']);
        $this->assertSame([$binned], $result['stuck']);
        $this->assertSame(1, DB::table('notes')->where('id', $binned)->count());
        $this->assertSame(1, DB::table('attachments')->where('id', $orphan)->count());
    }

    // -------------------------------------------------------------- backfill

    public function test_the_backfill_hands_a_pre_fix_conversion_to_its_live_note_and_logs_the_purged(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Before the fix'], (int) $this->owner->id);
        $taskId = (int) $task->id;
        $loose = $this->file($taskId, 'loose.pdf', '%PDF');
        $named = $this->file($taskId, 'named.png', $this->png(), $this->comment($taskId));
        $kept = $this->file($taskId, 'kept.pdf', '%PDF', $this->comment($taskId));

        $live = (int) $this->notes->create($this->spaceId, ['title' => 'Live', 'body' => "![n](/attachments/{$named}/preview)"], (int) $this->owner->id)->id;
        $binned = (int) $this->notes->create($this->spaceId, ['title' => 'Binned', 'body' => 'x'], (int) $this->owner->id)->id;
        $purgedTaskNote = (int) $this->notes->create($this->spaceId, ['title' => 'Ancient', 'body' => '![a](/attachments/99999998/preview)'], (int) $this->owner->id)->id;
        DB::table('notes')->whereIn('id', [$live, $binned])->update(['converted_from_task_id' => $taskId]);
        DB::table('notes')->where('id', $purgedTaskNote)->update(['converted_from_task_id' => 99999999]);
        DB::table('notes')->where('id', $binned)->update(['deleted_at' => now()]);
        DB::table('tasks')->where('id', $taskId)->update(['deleted_at' => now()]);

        $this->as($this->owner)->get('/attachments/' . $loose . '/preview')->assertNotFound();

        Log::spy();
        $migration = require base_path('database/migrations/2026_10_02_100000_a_file_belongs_to_a_task_or_a_note.php');
        $migration->up();
        $migration->up();

        $this->assertSame([null, $live, null], $this->owner($loose));
        $this->assertSame([null, $live, null], $this->owner($named));
        $this->assertSame($taskId, $this->owner($kept)[0]);
        $this->as($this->owner)->get('/attachments/' . $loose . '/preview')->assertOk();
        $this->as($this->owner)->get('/attachments/' . $named . '/preview')->assertOk();

        Log::shouldHaveReceived('warning')->withArgs(
            fn (string $message): bool => str_contains($message, 'workspace #' . self::TENANT . ': 2 file(s) moved')
                && str_contains($message, '1 converted note(s)')
        )->once();
    }

    // ------------------------------------------------------------ constraints

    public function test_the_schema_refuses_two_owners_no_owner_a_note_comment_and_a_purged_note(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Holder'], (int) $this->owner->id);
        $note = (int) $this->notes->create($this->spaceId, ['title' => 'N', 'body' => ''], (int) $this->owner->id)->id;
        $comment = $this->comment((int) $task->id);

        $this->assertDatabaseRefuses(fn () => $this->file((int) $task->id, 'both.pdf', 'x', null, $note), '23514');
        $this->assertDatabaseRefuses(fn () => $this->file(null, 'none.pdf', 'x'), '23514');
        $this->assertDatabaseRefuses(fn () => $this->file(null, 'comment.pdf', 'x', $comment, $note), '23514');
        $this->assertDatabaseRefuses(fn () => $this->file(null, 'ghost.pdf', 'x', null, 99999999), '23503');
    }

    // ------------------------------------------------- review round (R1–R9)

    /**
     * Somebody who reaches the task through a second board and is no member of
     * the note's board.
     */
    private function taskOnlyReader(int $taskId): User
    {
        $reader = $this->admin('taskreader');
        $shared = $this->spaces->create(['name' => 'Shared', 'visibility' => 'private'], (int) $this->owner->id);
        $this->spaces->addMember($shared, (int) $reader->id, \App\Models\SpaceMember::ROLE_VIEWER, (int) $this->owner->id);
        DB::table('space_links')->insert([
            'task_id' => $taskId, 'space_id' => (int) $shared->id, 'section_id' => null, 'is_home' => false,
            'is_listed' => true, 'linked_at' => now(), 'linked_by' => (int) $this->owner->id,
        ]);
        $this->access->flush();

        return $reader;
    }

    /**
     * Intended: a note reader sees the files through the note; a reader of the
     * task alone sees them only while the task is live (restored), through the
     * converted_from_task_id rule — exactly what they could see before.
     */
    public function test_a_restored_task_shows_its_converted_files_and_ownership_stays_with_the_note(): void
    {
        ['task' => $taskId, 'image' => $image, 'note' => $note] = $this->convertedTask();
        $reader = $this->taskOnlyReader($taskId);

        $this->as($reader)->get('/attachments/' . $image . '/preview')->assertNotFound();
        $this->as($this->owner)->get('/attachments/' . $image . '/preview')->assertOk();

        $this->as($this->owner)->postJson('/items/' . $taskId . '/restore')->assertOk();

        $this->assertSame([null, (int) $note->id, null], $this->owner($image));
        $this->as($reader)->get('/attachments/' . $image . '/preview')->assertOk();
        $this->as($this->owner)->get('/attachments/' . $image . '/preview')->assertOk();
        $this->as($this->outsider)->get('/attachments/' . $image . '/preview')->assertNotFound();
    }

    public function test_convert_restore_delete_and_purge_the_task_leaves_the_note_its_files(): void
    {
        ['task' => $taskId, 'image' => $image, 'pdf' => $pdf, 'note' => $note] = $this->convertedTask();
        $this->as($this->owner)->postJson('/items/' . $taskId . '/restore')->assertOk();
        DB::table('tasks')->where('id', $taskId)->update(['deleted_at' => now()]);

        $this->purge()->purgeTaskIds([$taskId]);

        $this->assertSame(0, DB::table('tasks')->where('id', $taskId)->count());
        foreach ([$image, $pdf] as $id) {
            $this->assertSame((int) $note->id, $this->owner($id)[1]);
            $this->as($this->owner)->get('/attachments/' . $id . '/preview')->assertOk();
        }
    }

    public function test_convert_restore_bin_and_purge_the_note_leaves_the_task_its_named_files(): void
    {
        ['task' => $taskId, 'image' => $image, 'pdf' => $pdf, 'note' => $note] = $this->convertedTask();
        $this->as($this->owner)->postJson('/items/' . $taskId . '/restore')->assertOk();
        DB::table('notes')->where('id', $note->id)->update(['deleted_at' => now()]);

        $this->as($this->owner)->get('/attachments/' . $image . '/preview')->assertOk();

        $this->purge()->purgeNoteIds([(int) $note->id]);

        $this->assertSame([$taskId, null, null], $this->owner($image));
        Storage::disk('local')->assertExists('tasks/' . $taskId . '/photo.png');
        $this->as($this->owner)->get('/attachments/' . $image . '/preview')->assertOk();
        $this->assertSame(0, DB::table('attachments')->where('id', $pdf)->count(), 'the description never named it');
    }

    /**
     * The nightly command purges per workspace; a note in ANOTHER workspace
     * holding a file in the purged task's folder keeps it.
     */
    public function test_the_scheduled_purge_keeps_note_files_of_this_and_other_workspaces(): void
    {
        ['task' => $taskId, 'image' => $image, 'unnamed' => $unnamed] = $this->convertedTask();

        $tenant = $this->secondWorkspace('Other', $this->owner);
        TenantContext::actIn($tenant);
        $this->access->flush();
        $farSpace = (int) $this->spaces->create(['name' => 'Far', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $farNote = (int) $this->notes->create($farSpace, ['title' => 'Moved', 'body' => ''], (int) $this->owner->id)->id;
        Storage::disk('local')->put('tasks/' . $taskId . '/moved.png', 'moved');
        $moved = (int) DB::table('attachments')->insertGetId([
            'tenant_id' => $tenant, 'note_id' => $farNote, 'filename' => 'moved.png', 'original_name' => 'moved.png',
            'size_bytes' => 5, 'storage_path' => 'tasks/' . $taskId . '/moved.png', 'created_at' => now(),
        ]);
        TenantContext::actIn(self::TENANT);
        DB::table('tasks')->where('id', $taskId)->update(['deleted_at' => now()->subDays(91)]);

        $this->artisan('tasks:purge-deleted', ['--days' => 90])->assertExitCode(0);

        $this->assertSame(0, DB::table('tasks')->where('id', $taskId)->count());
        Storage::disk('local')->assertExists('tasks/' . $taskId . '/photo.png');
        Storage::disk('local')->assertExists('tasks/' . $taskId . '/moved.png');
        Storage::disk('local')->assertMissing('tasks/' . $taskId . '/aside.pdf');
        $this->assertSame(0, DB::table('attachments')->where('id', $unnamed)->count());
        $this->assertSame(1, DB::connection('pgsql_reporting')->table('attachments')->where('id', $moved)->count());
        $this->as($this->owner)->get('/attachments/' . $image . '/preview')->assertOk();
    }

    public function test_a_merge_survivor_keeps_the_absorbed_tasks_file_until_it_is_purged_itself(): void
    {
        $survivor = $this->tasks->create($this->spaceId, ['title' => 'Survivor'], (int) $this->owner->id);
        $absorbed = $this->tasks->create($this->spaceId, ['title' => 'Absorbed'], (int) $this->owner->id);
        $file = $this->file((int) $absorbed->id, 'merged.pdf', '%PDF merged');

        app(\App\Services\TaskMergeService::class)->merge($survivor, $absorbed, (int) $this->owner->id);
        $this->assertSame([(int) $survivor->id, null, null], $this->owner($file));

        $this->purge()->purgeTaskIds([(int) $absorbed->id]);
        Storage::disk('local')->assertExists('tasks/' . $absorbed->id . '/merged.pdf');
        $this->as($this->owner)->get('/attachments/' . $file)->assertOk();

        DB::table('tasks')->where('id', $survivor->id)->update(['deleted_at' => now()]);
        $this->purge()->purgeTaskIds([(int) $survivor->id]);
        Storage::disk('local')->assertMissing('tasks/' . $absorbed->id . '/merged.pdf');
        $this->assertSame(0, DB::table('attachments')->where('id', $file)->count());
    }

    public function test_the_backfill_leaves_a_task_binned_long_after_its_conversion_alone(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Converted, restored, deleted'], (int) $this->owner->id);
        $file = $this->file((int) $task->id, 'own.pdf', '%PDF');
        $note = (int) $this->notes->create($this->spaceId, ['title' => 'Old copy', 'body' => ''], (int) $this->owner->id)->id;
        DB::table('notes')->where('id', $note)->update(['converted_from_task_id' => $task->id, 'created_at' => now()->subDays(10)]);
        DB::table('tasks')->where('id', $task->id)->update(['deleted_at' => now()]);

        (require base_path('database/migrations/2026_10_02_100000_a_file_belongs_to_a_task_or_a_note.php'))->up();

        $this->assertSame([(int) $task->id, null, null], $this->owner($file));
    }

    public function test_the_home_files_card_leads_a_note_file_to_its_note_and_names_its_workspace(): void
    {
        $task = $this->tasks->create($this->spaceId, ['title' => 'Raw data'], (int) $this->owner->id);
        $file = $this->file((int) $task->id, 'dump.bin', 'bytes');
        $note = $this->convert((int) $task->id);
        $this->secondWorkspace('Other', $this->owner);
        // `files` is off a page with no saved row; this reader has arranged theirs with it drawn.
        app(\App\Services\HomeCardPreference::class)->remember((int) $this->owner->id, \App\Services\HomeCardPreference::DEFAULT_LAYOUT);

        $rows = $this->as($this->owner)->get('/')->assertOk()->inertiaProps()['cards']['files']['rows'];
        $row = collect($rows)->firstWhere('id', $file);

        $this->assertSame('/notes/' . $note->id . '/open', $row['taskHref']);
        $this->assertSame('/notes/' . $note->id . '/open', $row['href']);
        $this->assertSame('Raw data', $row['taskTitle']);
        $this->assertNotNull($row['workspace']);
    }

    public function test_a_task_only_reader_does_not_see_a_file_rehomed_into_the_converted_note(): void
    {
        ['task' => $taskId, 'image' => $image, 'note' => $note] = $this->convertedTask();
        $this->as($this->owner)->postJson('/items/' . $taskId . '/restore')->assertOk();
        $reader = $this->taskOnlyReader($taskId);

        ['binned' => $binned, 'rehomed' => $rehomed] = $this->binnedNoteWithFiles();
        DB::table('notes')->where('id', $note->id)->update(['body' => $note->body . "\n\n![k](/attachments/{$rehomed}/preview)"]);
        DB::table('notes')->where('id', '<>', $note->id)->where('id', '<>', $binned)->update(['body' => '']);
        $this->purge()->purgeNoteIds([$binned]);
        $this->assertSame([null, (int) $note->id, null], $this->owner($rehomed));

        $this->as($this->owner)->get('/attachments/' . $rehomed . '/preview')->assertOk();
        $this->as($reader)->get('/attachments/' . $rehomed . '/preview')->assertNotFound();
        $this->as($reader)->get('/attachments/' . $image . '/preview')->assertOk();
    }
}
