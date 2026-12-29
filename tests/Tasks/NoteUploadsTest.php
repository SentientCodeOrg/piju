<?php

namespace SentientOS\Tests\Tasks;

use App\Http\Middleware\IdempotentWrite;
use App\Models\Attachment;
use App\Models\Note;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Models\User;
use App\Services\NotePublication;
use App\Services\SpaceFileLister;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskPurgeService;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use App\Services\TaskUsageReport;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * A1 of dev-docs/2026-10-02-notes-bigger-items.md: a note takes files into its
 * prose — web and `/v1`, the delete paths, the feed's `note_files` flag, the
 * Files screen, the counts and the public page's own file route.
 */
final class NoteUploadsTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;
    private TaskNoteService $notes;
    private User $owner;
    private User $editor;
    private User $viewer;
    private User $outsider;
    private int $spaceId = 0;
    private Note $note;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        Storage::fake('local');

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $notifier = new TaskNotifier($this->access);
        $this->spaces = new TaskSpaceService($this->access, $notifier);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $this->tasks);

        $this->owner = $this->admin('owner');
        $this->editor = $this->admin('editor');
        $this->viewer = $this->admin('viewer');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $this->spaceId = (int) $this->spaces->create(['name' => 'Ops', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->access->flush();

        foreach ([[$this->editor, SpaceMember::ROLE_EDITOR], [$this->viewer, SpaceMember::ROLE_VIEWER]] as [$who, $role]) {
            $this->spaces->addMember(Space::find($this->spaceId), (int) $who->id, $role, (int) $this->owner->id);
            $this->access->flush();
        }

        $this->note = $this->notes->create($this->spaceId, ['title' => 'Minutes', 'body' => 'Words.'], (int) $this->owner->id);
        $this->access->flush();
    }

    private function as(User $who): self
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        foreach (['api.v1.notes.attachments.store', 'api.v1.tasks.sync', 'api.v1.tasks.commands'] as $name) {
            Route::getRoutes()->getByName($name)?->flushController();
        }

        return $this->actingAs($who);
    }

    private function bearer(User $who, array $extra = []): array
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return ['Authorization' => 'Bearer ' . $who->createToken('probe')->plainTextToken, 'Accept' => 'application/json'] + $extra;
    }

    private function uploadWeb(User $who, string $name = 'photo.png', ?int $noteId = null): TestResponse
    {
        return $this->as($who)->post('/notes/' . ($noteId ?? $this->note->id) . '/attachments', [
            'file' => UploadedFile::fake()->image($name, 4, 3),
        ], ['Accept' => 'application/json']);
    }

    private function uploadApi(User $who, string $name = 'brief.pdf', array $extra = []): TestResponse
    {
        return $this->post('/api/v1/notes/' . $this->note->id . '/attachments', [
            'file' => UploadedFile::fake()->create($name, 8, 'application/pdf'),
        ], $this->bearer($who, $extra));
    }

    // ------------------------------------------------------------ uploads

    public function test_an_editor_uploads_into_a_note_on_the_web_and_it_lives_in_the_notes_folder(): void
    {
        $id = (int) $this->uploadWeb($this->editor)->assertOk()->assertJsonPath('success', true)->json('attachment_id');

        $row = Attachment::query()->findOrFail($id);
        $this->assertNull($row->task_id);
        $this->assertSame((int) $this->note->id, (int) $row->note_id);
        $this->assertStringStartsWith('notes/' . $this->note->id . '/', $row->storage_path);
        Storage::disk('local')->assertExists($row->storage_path);

        // And it previews for a reader of the note.
        $this->as($this->viewer)->get('/attachments/' . $id . '/preview')->assertOk();
    }

    public function test_one_idempotency_key_on_the_api_makes_one_row(): void
    {
        $key = [IdempotentWrite::HEADER => 'note-upload-key-0123456789'];

        $first = $this->uploadApi($this->owner, 'brief.pdf', $key)->assertOk()->json('attachment.id');
        $second = $this->uploadApi($this->owner, 'brief.pdf', $key)->assertOk()->json('attachment.id');

        $this->assertSame($first, $second);
        $this->assertSame(1, Attachment::query()->where('note_id', $this->note->id)->count());
    }

    public function test_a_viewer_is_refused_and_a_stranger_finds_nothing(): void
    {
        $this->uploadWeb($this->viewer)->assertForbidden();
        $this->uploadApi($this->viewer)->assertForbidden();
        $this->uploadWeb($this->outsider)->assertNotFound();
        $this->uploadApi($this->outsider)->assertNotFound();

        $this->assertSame(0, Attachment::query()->where('note_id', $this->note->id)->count());
    }

    public function test_an_api_upload_lands_in_the_notes_own_workspace_not_the_default_one(): void
    {
        $second = $this->secondWorkspace('Second', $this->owner);
        \App\Support\Tenancy\TenantContext::actIn($second);
        $this->access->flush();
        $space = (int) $this->spaces->create(['name' => 'Elsewhere', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->access->flush();
        $note = $this->notes->create($space, ['title' => 'There', 'body' => 'x'], (int) $this->owner->id);
        \App\Support\Tenancy\TenantContext::apply(\App\Support\Tenancy\TenantContext::membershipsFor((int) $this->owner->id), self::TENANT);

        // No workspace header: the request acts in the default one until the note moves it.
        $id = $this->post('/api/v1/notes/' . $note->id . '/attachments', [
            'file' => UploadedFile::fake()->create('brief.pdf', 8, 'application/pdf'),
        ], $this->bearer($this->owner))->assertOk()->json('attachment.id');

        $this->assertSame($second, (int) DB::table('attachments')->where('id', $id)->value('tenant_id'));
    }

    // ------------------------------------------------------------- delete

    public function test_another_editor_deletes_on_the_web_and_a_viewer_may_not(): void
    {
        $id = (int) $this->uploadWeb($this->owner)->assertOk()->json('attachment_id');
        $path = Attachment::query()->findOrFail($id)->storage_path;

        $this->as($this->viewer)->postJson('/attachments/' . $id . '/delete')->assertForbidden();
        $this->assertNotNull(Attachment::query()->find($id));

        $this->as($this->editor)->postJson('/attachments/' . $id . '/delete')->assertOk();
        $this->assertNull(Attachment::query()->find($id));
        Storage::disk('local')->assertMissing($path);
    }

    public function test_the_uploader_deletes_through_the_command_even_after_losing_the_editor_role(): void
    {
        $id = (int) $this->uploadWeb($this->editor)->assertOk()->json('attachment_id');

        DB::table('space_members')->where('space_id', $this->spaceId)->where('user_id', $this->editor->id)
            ->update(['role' => SpaceMember::ROLE_VIEWER]);

        $response = $this->postJson('/api/v1/tasks/commands', ['commands' => [
            ['id' => 'c1', 'type' => 'attachment.delete', 'args' => ['attachment_id' => $id]],
        ]], $this->bearer($this->editor, [IdempotentWrite::HEADER => 'note-delete-key-0123456789']))->assertOk();

        $this->assertSame('ok', $response->json('results.0.status'));
        $this->assertSame((int) $this->note->id, $response->json('results.0.data.note_id'));
        $this->assertNull(Attachment::query()->find($id));
    }

    // --------------------------------------------------------------- feed

    public function test_the_feed_sends_a_notes_files_only_to_a_client_that_asks(): void
    {
        $id = (int) $this->uploadWeb($this->owner)->assertOk()->json('attachment_id');

        $plain = $this->getJson('/api/v1/tasks/sync', $this->bearer($this->owner))->assertOk()->json('attachments');
        $this->assertNotContains($id, array_column($plain, 'id'));
        $this->assertArrayNotHasKey('note_id', $plain[0] ?? []);

        $asked = collect($this->getJson('/api/v1/tasks/sync?note_files=1', $this->bearer($this->editor))->assertOk()->json('attachments'))
            ->keyBy('id');
        $this->assertSame((int) $this->note->id, $asked[$id]['note_id']);
        $this->assertNull($asked[$id]['task_id']);
        $this->assertTrue($asked[$id]['viewer_can_delete']);

        $this->assertFalse(collect($this->getJson('/api/v1/tasks/sync?note_files=1', $this->bearer($this->viewer))->json('attachments'))
            ->keyBy('id')[$id]['viewer_can_delete']);
    }

    // ------------------------------------------------------ files + counts

    public function test_files_lists_a_note_file_under_its_note_and_the_totals_count_it(): void
    {
        $id = (int) $this->uploadWeb($this->owner)->assertOk()->json('attachment_id');
        $this->as($this->owner);

        $row = collect(app(SpaceFileLister::class)->forSpace($this->spaceId, (int) $this->owner->id))->firstWhere('id', $id);
        $this->assertNotNull($row);
        $this->assertSame((int) $this->note->id, $row['note_id']);
        $this->assertSame('Minutes', $row['task_title']);

        $this->assertNull(collect(app(SpaceFileLister::class)->forSpace($this->spaceId, (int) $this->outsider->id))->firstWhere('id', $id));

        $files = $this->getJson('/api/v1/spaces/' . $this->spaceId . '/files', $this->bearer($this->owner))->assertOk()->json('files');
        $this->assertSame('/notes/' . $this->note->id . '/open', collect($files)->firstWhere('id', $id)['taskHref']);
        $this->assertSame(__('app.files_open_note', ['note' => 'Minutes']), collect($files)->firstWhere('id', $id)['taskLabel']);

        $this->assertSame(1, app(TaskUsageReport::class)->totals()['files']);
        $this->assertSame(1, app(\App\Services\ProductTotals::class)->totals()['files']);
    }

    public function test_purging_the_note_removes_its_folder(): void
    {
        $id = (int) $this->uploadWeb($this->owner)->assertOk()->json('attachment_id');
        $this->as($this->owner);
        $this->notes->delete(Note::query()->findOrFail($this->note->id), (int) $this->owner->id);

        app(TaskPurgeService::class)->purgeNoteIds([(int) $this->note->id]);

        $this->assertNull(Attachment::query()->find($id));
        $this->assertFalse(Storage::disk('local')->directoryExists('notes/' . $this->note->id));
    }

    // -------------------------------------------------------- public page

    private function publish(string $body, array $options = []): string
    {
        $this->note->update(['body' => $body]);

        return app(NotePublication::class)->publish('note', (int) $this->note->id, (int) $this->owner->id, $options)->publicPath();
    }

    public function test_the_public_page_serves_a_named_note_file_and_nothing_else(): void
    {
        $named = (int) $this->uploadWeb($this->owner, 'named.png')->assertOk()->json('attachment_id');
        $unnamed = (int) $this->uploadWeb($this->owner, 'unnamed.png')->assertOk()->json('attachment_id');
        $task = $this->tasks->create($this->spaceId, ['title' => 'T'], (int) $this->owner->id);
        Storage::disk('local')->put('tasks/' . $task->id . '/t.png', 'x');
        $taskFile = (int) DB::table('attachments')->insertGetId([
            'tenant_id' => self::TENANT, 'task_id' => $task->id, 'filename' => 't.png', 'original_name' => 't.png',
            'size_bytes' => 1, 'storage_path' => 'tasks/' . $task->id . '/t.png', 'created_at' => now(),
        ]);

        $path = $this->publish("![n](/attachments/{$named}/preview)\n\n![t](/attachments/{$taskFile}/preview)"
            . "\n\n[again](https://app.piju.test/attachments/{$named}/preview?v=2)");
        config(['piju.hosts.app' => 'app.piju.test']);
        $this->app['auth']->forgetGuards();
        auth()->logout();

        $page = (string) $this->get($path)->assertOk()->getContent();
        $this->assertStringContainsString($path . '/files/' . $named, $page);
        $this->assertStringNotContainsString($path . '/files/' . $taskFile, $page);
        // An absolute own-host link with a query string is pointed at the file route too.
        $this->assertStringContainsString('<a href="' . $path . '/files/' . $named . '">again</a>', $page);
        $this->assertSame(['throttle:public-note-files'], array_values(array_filter(
            Route::getRoutes()->getByName('public.note.file')->middleware(),
            static fn ($m) => str_starts_with((string) $m, 'throttle')
        )));

        $served = $this->get($path . '/files/' . $named)->assertOk();
        $this->assertStringStartsWith('image/', (string) $served->headers->get('Content-Type'));
        $this->assertSame('no-referrer', $served->headers->get('Referrer-Policy'));
        $this->assertStringContainsString('noindex', (string) $served->headers->get('X-Robots-Tag'));

        $this->get($path . '/files/' . $unnamed)->assertNotFound();
        $this->get($path . '/files/' . $taskFile)->assertNotFound();
    }

    public function test_another_notes_file_is_not_served_even_when_its_own_body_names_it(): void
    {
        $other = $this->notes->create($this->spaceId, ['title' => 'Private', 'body' => ''], (int) $this->owner->id);
        $theirs = (int) $this->uploadWeb($this->owner, 'theirs.png', (int) $other->id)->assertOk()->json('attachment_id');
        $other->update(['body' => "![p](/attachments/{$theirs}/preview)"]);
        $path = $this->publish('Nothing here.');
        $this->app['auth']->forgetGuards();
        auth()->logout();

        $this->get($path . '/files/' . $theirs)->assertNotFound();
    }

    public function test_a_locked_page_serves_no_file_until_its_passphrase(): void
    {
        $named = (int) $this->uploadWeb($this->owner, 'named.png')->assertOk()->json('attachment_id');
        $path = $this->publish("![n](/attachments/{$named}/preview)", ['passphrase' => 'open sesame']);
        $this->app['auth']->forgetGuards();
        auth()->logout();

        $this->get($path . '/files/' . $named)->assertNotFound();

        $this->post($path . '/unlock', ['passphrase' => 'open sesame']);
        $this->get($path . '/files/' . $named)->assertOk();
    }
}
