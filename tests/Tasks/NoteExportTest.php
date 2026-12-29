<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\DataExport;
use App\Services\MentionNames;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskMentions;
use App\Services\TaskNoteService;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;
use ZipArchive;

/**
 * A note downloaded as a `.md` or a zip, and a folder as a zip — plan
 * 2026-09-30 D7 (N6).
 */
final class NoteExportTest extends TestCase
{
    use BuildsTaskSchema;

    private TaskAccessService $access;
    private TaskNoteService $notes;
    private TaskService $tasks;
    private User $owner;
    private User $outsider;
    private int $spaceId = 0;
    private int $hiddenSpaceId = 0;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        Storage::fake('local');
        config(['piju.hosts.app' => 'app.piju.test']);

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $notifier = new TaskNotifier($this->access);
        $spaces = new TaskSpaceService($this->access, $notifier);
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), $notifier);
        $this->notes = new TaskNoteService($this->access, $notifier, new TaskEventRecorder(), $this->tasks);

        $this->owner = $this->admin('owner');
        $this->outsider = $this->admin('outsider');
        $this->access->flush();

        $this->spaceId = (int) $spaces->create(['name' => 'Ops', 'visibility' => 'private'], (int) $this->owner->id)->id;
        $this->hiddenSpaceId = (int) $spaces->create(['name' => 'Secret', 'visibility' => 'private'], (int) $this->outsider->id)->id;
        $this->access->flush();
    }

    private function attachment(int $spaceId, int $actorId, string $name): int
    {
        $taskId = (int) $this->tasks->create($spaceId, ['title' => 'Holder ' . $name], $actorId)->id;
        Storage::disk('local')->put('attachments/' . $name, 'bytes of ' . $name);

        return (int) DB::table('attachments')->insertGetId([
            'tenant_id' => self::TENANT,
            'task_id' => $taskId,
            'filename' => $name,
            'original_name' => $name,
            'mime_type' => 'image/png',
            'size_bytes' => 10,
            'storage_path' => 'attachments/' . $name,
            'uploaded_by' => $actorId,
            'created_at' => now(),
        ]);
    }

    private function fetch(User $as, string $uri): TestResponse
    {
        $this->app['auth']->forgetGuards();
        $this->access->flush();

        return $this->actingAs($as)->get($uri);
    }

    /** @return array<string, string> Entry name => contents. */
    private function unzip(TestResponse $response): array
    {
        $path = (string) tempnam(sys_get_temp_dir(), 'piju-test-zip-');
        file_put_contents($path, $this->bytes($response));
        $zip = new ZipArchive();
        $this->assertTrue($zip->open($path) === true);
        $out = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $out[(string) $zip->getNameIndex($i)] = (string) $zip->getFromIndex($i);
        }
        $zip->close();
        unlink($path);

        return $out;
    }

    private function bytes(TestResponse $response): string
    {
        return (string) file_get_contents($response->baseResponse->getFile()->getPathname());
    }

    public function test_a_plain_note_is_markdown_with_names_absolute_links_and_wiki_kept(): void
    {
        $note = $this->notes->create($this->spaceId, [
            'title' => 'Rota: week/2',
            'body' => "Ask <@{$this->owner->id}> about [[Shift plan]].\n\nSee [the task](/items/4/open) and [x](https://example.test/a).",
        ], (int) $this->owner->id);

        $response = $this->fetch($this->owner, '/notes/' . $note->id . '/download')->assertOk();

        $this->assertStringStartsWith('text/markdown', (string) $response->headers->get('Content-Type'));
        $this->assertStringContainsString('Rota week2.md', (string) $response->headers->get('Content-Disposition'));
        $this->assertSame(
            "# Rota: week/2\n\nAsk @Owner about [[Shift plan]].\n\nSee [the task](https://app.piju.test/items/4/open) and [x](https://example.test/a).",
            $this->bytes($response)
        );
    }

    public function test_a_note_naming_a_visible_attachment_is_a_zip_and_an_invisible_one_stays_absolute(): void
    {
        $seen = $this->attachment($this->spaceId, (int) $this->owner->id, 'shot.png');
        $hidden = $this->attachment($this->hiddenSpaceId, (int) $this->outsider->id, 'secret.png');
        $note = $this->notes->create($this->spaceId, [
            'title' => 'Floor',
            'body' => "![a](/attachments/{$seen}/preview)\n![b](/attachments/{$hidden}/preview)",
        ], (int) $this->owner->id);

        $response = $this->fetch($this->owner, '/notes/' . $note->id . '/download')->assertOk();
        $this->assertSame('application/zip', $response->headers->get('Content-Type'));
        $files = $this->unzip($response);

        $this->assertSame(['note.md', "attachments/{$seen}-shot.png"], array_keys($files));
        $this->assertSame('bytes of shot.png', $files["attachments/{$seen}-shot.png"]);
        $this->assertSame(
            "# Floor\n\n![a](attachments/{$seen}-shot.png)\n![b](https://app.piju.test/attachments/{$hidden}/preview)",
            $files['note.md']
        );
    }

    public function test_a_note_naming_only_invisible_attachments_is_a_markdown_file(): void
    {
        $hidden = $this->attachment($this->hiddenSpaceId, (int) $this->outsider->id, 'secret.png');
        $note = $this->notes->create($this->spaceId, ['title' => 'Floor', 'body' => "![b](/attachments/{$hidden}/preview)"], (int) $this->owner->id);

        $response = $this->fetch($this->owner, '/notes/' . $note->id . '/download')->assertOk();

        $this->assertStringStartsWith('text/markdown', (string) $response->headers->get('Content-Type'));
        $this->assertStringContainsString("https://app.piju.test/attachments/{$hidden}/preview", $this->bytes($response));
    }

    public function test_the_folder_zip_bundles_visible_attachments_and_dedups_names(): void
    {
        $seen = $this->attachment($this->spaceId, (int) $this->owner->id, 'shot.png');
        $hidden = $this->attachment($this->hiddenSpaceId, (int) $this->outsider->id, 'secret.png');
        $folder = $this->notes->createFolder($this->spaceId, 'Runbooks', (int) $this->owner->id);
        $this->notes->create($this->spaceId, ['title' => 'Deploy', 'body' => "![a](/attachments/{$seen}/preview)", 'folder_id' => $folder->id], (int) $this->owner->id);
        $this->notes->create($this->spaceId, ['title' => 'Deploy', 'body' => "![b](/attachments/{$hidden}/preview)", 'folder_id' => $folder->id], (int) $this->owner->id);
        $this->notes->create($this->spaceId, ['title' => 'Elsewhere', 'body' => 'not on the shelf'], (int) $this->owner->id);

        $response = $this->fetch($this->owner, '/notes/folders/' . $folder->id . '/download')->assertOk();
        $this->assertStringContainsString('Runbooks.zip', (string) $response->headers->get('Content-Disposition'));
        $files = $this->unzip($response);

        $this->assertSame(['Deploy.md', 'Deploy (2).md', "attachments/{$seen}-shot.png"], array_keys($files));
        $this->assertSame("# Deploy\n\n![a](attachments/{$seen}-shot.png)", $files['Deploy.md']);
        $this->assertStringContainsString("https://app.piju.test/attachments/{$hidden}/preview", $files['Deploy (2).md']);
    }

    public function test_a_reader_without_view_gets_a_404_on_the_web_and_the_api(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Private', 'body' => 'x'], (int) $this->owner->id);
        $folder = $this->notes->createFolder($this->spaceId, 'Shelf', (int) $this->owner->id);

        $this->fetch($this->outsider, '/notes/' . $note->id . '/download')->assertNotFound();
        $this->fetch($this->outsider, '/notes/folders/' . $folder->id . '/download')->assertNotFound();

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $outsider = ['Authorization' => 'Bearer ' . $this->outsider->createToken('desktop', [DeviceTokens::READ])->plainTextToken];
        $this->get('/api/v1/notes/' . $note->id . '/download', $outsider)->assertNotFound();

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $owner = ['Authorization' => 'Bearer ' . $this->owner->createToken('desktop', [DeviceTokens::READ])->plainTextToken];
        $this->assertSame("# Private\n\nx", $this->bytes($this->get('/api/v1/notes/' . $note->id . '/download', $owner)->assertOk()));
    }

    public function test_the_folder_zip_has_a_bearer_twin_gated_by_view_and_read(): void
    {
        $folder = $this->notes->createFolder($this->spaceId, 'Runbooks', (int) $this->owner->id);
        $this->notes->create($this->spaceId, ['title' => 'Deploy', 'body' => 'ship it', 'folder_id' => $folder->id], (int) $this->owner->id);
        $uri = '/api/v1/notes/folders/' . $folder->id . '/download';
        $bearer = fn (User $u, array $abilities): array => ['Authorization' => 'Bearer ' . $u->createToken('desktop', $abilities)->plainTextToken];

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $response = $this->get($uri, $bearer($this->owner, [DeviceTokens::READ]))->assertOk();
        $this->assertStringContainsString('Runbooks.zip', (string) $response->headers->get('Content-Disposition'));
        $this->assertSame(['Deploy.md' => "# Deploy\n\nship it"], $this->unzip($response));

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $this->get($uri, $bearer($this->outsider, [DeviceTokens::READ]))->assertNotFound();

        $this->app['auth']->forgetGuards();
        $this->access->flush();
        $this->get($uri, $bearer($this->owner, [DeviceTokens::WRITE]))->assertForbidden();
    }

    public function test_file_names_lose_unsafe_characters_and_fall_back_to_the_id(): void
    {
        $this->assertSame('a b', DataExport::fileNameOf("a/\\:*?\"<>|\x01 b", 'note-1'));
        $this->assertSame('note-7', DataExport::fileNameOf('/:?', 'note-7'));
    }

    /**
     * ⚠️ THE FIXTURE `packages/core/prose/__tests__/exportMarkdown.test.ts`
     * READS TOO: the desktop builds the same `.md` offline.
     */
    public function test_the_export_fixture_core_also_reads(): void
    {
        $cases = json_decode((string) file_get_contents(base_path('packages/core/prose/fixtures/export.json')), true);
        $this->assertNotEmpty($cases);

        foreach ($cases as $case) {
            $names = $case['names'];
            $this->app->instance(MentionNames::class, new class ($names) extends MentionNames {
                /** @param array<string, string> $names */
                public function __construct(private array $names) {}

                public function forIds(array $ids): array
                {
                    $out = [];
                    foreach ($ids as $id) {
                        if (isset($this->names[(string) $id])) {
                            $out[(int) $id] = $this->names[(string) $id];
                        }
                    }

                    return $out;
                }
            });

            $this->assertSame(
                $case['expected'],
                DataExport::markdownOf($case['title'], TaskMentions::plain($case['body']), $case['origin']),
                $case['name']
            );
        }
    }

    public function test_an_export_is_private_to_shared_caches(): void
    {
        $note = $this->notes->create($this->spaceId, ['title' => 'Plain', 'body' => 'x'], (int) $this->owner->id);

        $cache = (string) $this->fetch($this->owner, '/notes/' . $note->id . '/download')->assertOk()->headers->get('Cache-Control');

        $this->assertStringContainsString('private', $cache);
        $this->assertStringNotContainsString('public', $cache);
    }
}
