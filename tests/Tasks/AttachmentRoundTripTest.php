<?php

namespace SentientOS\Tests\Tasks;

use App\Models\User;
use App\Models\Task;
use App\Models\Space;
use App\Models\SpaceMember;
use App\Services\AttachmentDocumentConverter;
use App\Services\TaskAccessService;
use App\Services\TaskEventRecorder;
use App\Services\TaskNotifier;
use App\Services\TaskService;
use App\Services\TaskSpaceService;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * Files on a task, from the upload to the download.
 *
 * The drawer only grew a file input today, so this is the first test that puts
 * a file through the whole path. Three of these are the reasons the path is
 * shaped the way it is:
 *
 *  - ⚠️ **Leak surface #5.** The download checks the owning task's SPACE, not
 *    the Tasks module permission. An admin with the module but not the space
 *    must get a 404 — and a 404, never a 403, because the file's existence is
 *    itself the disclosure.
 *  - Attaching needs the COMMENTER role, not the editor one: contributing
 *    evidence is the same kind of act as saying something.
 *  - `photo.pdf.exe` is an executable. Every dot-segment is checked, not the
 *    last one.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/AttachmentRoundTripTest.php
 */
final class AttachmentRoundTripTest extends TestCase
{
    private const MIGRATIONS = [
        '2026_08_17_153236_create_task_teams_and_spaces',
        '2026_08_17_155804_create_task_sections_and_tasks',
        // ⚠️ A TASK'S BOARD MEMBERSHIP, written by TaskService::insert() on
        // every create — a task with no row here is invisible to every board
        // query in the product, so this is needed wherever `tasks` is.
        '2026_08_23_120000_create_task_space_links',
        // Where a card sits on a board is the membership's fact and no longer a
        // column on `tasks` — this drops the mirror, so a fixture without it
        // tests a schema that no instance has.
        '2026_08_23_150000_drop_section_and_position_from_tasks',
        // Every task carries the activity it is work on, and TaskService::insert()
        // writes the column on every create — so it is needed wherever `tasks` is.
        '2026_08_18_210000_add_project_activity_to_tasks',
        // The drawer payload reads the time logged on every open, so this is
        // needed wherever a task is read.
        '2026_08_18_214500_create_task_time_entries',
        // Every create goes through TaskService::insert(), which writes the
        // task's kind — so this is needed wherever `tasks` is.
        '2026_08_18_165746_add_type_and_approval_to_tasks',
        // The drawer payload asks a board for its own fields on every open,
        // so the tables have to exist wherever a task is read.
        '2026_08_18_165747_create_task_custom_field_tables',
        '2026_08_17_172540_create_task_collaboration_tables',
        '2026_08_31_120000_add_space_id_to_task_events',
        '2026_08_31_140000_allow_board_rows_in_task_events',
        // A file can arrive with a comment, so `task_attachments` carries the
        // comment that brought it — the drawer payload eager-loads that
        // relation on every open.
        '2026_08_24_082314_add_comment_id_to_task_attachments',
        '2026_08_18_103730_create_task_notifications_table',
        // Turns every `user_id` above into `user_id`. Its POSITION here does
        // not matter — buildSchema() runs it last whatever the order.
        '2026_09_01_092000_rename_task_admin_columns_to_user',
    ];

    private TaskAccessService $access;
    private TaskSpaceService $spaces;
    private TaskService $tasks;

    private User $owner;
    private int $spaceId = 0;
    private int $taskId = 0;

    protected function setUp(): void
    {
        parent::setUp();


        Storage::fake('local');

        $this->buildSchema();

        $this->access = app(TaskAccessService::class);
        $this->access->flush();
        $this->spaces = new TaskSpaceService($this->access, new TaskNotifier($this->access));
        $this->tasks = new TaskService($this->access, new TaskEventRecorder(), new TaskNotifier($this->access));

        $this->owner = $this->admin('owner', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        // Private, so "has the module" and "can see this space" are different
        // facts — which is the whole point of the download test below.
        $this->spaceId = (int) $this->spaces->create(
            ['name' => 'Ops', 'visibility' => 'private'],
            (int) $this->owner->id
        )->id;
        $this->access->flush();

        $this->taskId = (int) $this->tasks->create($this->spaceId, ['title' => 'Receipts'], (int) $this->owner->id)->id;
    }

    public function test_a_file_uploaded_from_the_drawer_comes_back_on_the_task(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf'),
            ])
            ->assertStatus(200)
            ->assertJson(['success' => true, 'original_name' => 'receipt.pdf']);

        $row = DB::table('attachments')->where('task_id', $this->taskId)->first();

        $this->assertNotNull($row);
        Storage::disk('local')->assertExists($row->storage_path);

        // And the drawer's own endpoint hands it back with the per-file delete
        // flag it renders the × from.
        $payload = $this->actingAs($this->owner)->getJson('/items/' . $this->taskId)
            ->assertStatus(200)
            ->json('task.attachments');

        $this->assertCount(1, $payload);
        $this->assertSame('receipt.pdf', $payload[0]['original_name']);
        $this->assertTrue($payload[0]['viewer_can_delete']);
    }

    public function test_an_executable_hiding_behind_a_second_extension_is_refused(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->create('photo.pdf.exe', 4),
            ])
            ->assertStatus(422);

        $this->assertSame(0, DB::table('attachments')->where('task_id', $this->taskId)->count());
    }

    /** `evil.exe` plus a trailing space the sanitiser turns into a dash and trims: the stored name is `evil.exe`. */
    public function test_a_blocked_extension_behind_a_trailing_unicode_space_is_refused(): void
    {
        foreach (["evil.exe\u{A0}", "evil.php\u{3000}", 'evil.exe '] as $name) {
            $this->actingAs($this->owner)
                ->post('/items/' . $this->taskId . '/attachments', ['file' => UploadedFile::fake()->create($name, 4)])
                ->assertStatus(422);
        }

        $this->assertSame(0, DB::table('attachments')->where('task_id', $this->taskId)->count());
    }

    public function test_a_file_over_the_limit_is_refused_with_the_limit_in_the_message(): void
    {
        $maxMb = (int) config('tasks.attachment_max_mb', 25);

        $response = $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->create('huge.pdf', ($maxMb + 1) * 1024),
            ])
            ->assertStatus(422);

        // The drawer shows this string verbatim rather than one of its own, so
        // it has to name the number.
        $this->assertStringContainsString((string) $maxMb, (string) $response->json('error'));
    }

    /**
     * ⚠️ Two uploads of one name used to write ONE file and TWO rows, so
     * deleting either row unlinked the bytes the other still pointed at.
     * Re-uploading a corrected document is ordinary, so this needed nothing
     * strange to reach.
     */
    public function test_a_second_upload_of_one_name_gets_its_own_file(): void
    {
        foreach ([1, 2, 3] as $ignored) {
            $this->actingAs($this->owner)
                ->post('/items/' . $this->taskId . '/attachments', [
                    'file' => UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf'),
                ])
                ->assertStatus(200);
        }

        $rows = DB::table('attachments')->where('task_id', $this->taskId)
            ->orderBy('id')->get();

        $this->assertCount(3, $rows);

        // Three rows, three DISTINCT paths, three files actually on disk.
        $paths = $rows->pluck('storage_path')->all();
        $this->assertSame($paths, array_values(array_unique($paths)));

        foreach ($paths as $path) {
            Storage::disk('local')->assertExists($path);
        }

        $this->assertCount(3, Storage::disk('local')->files('tasks/' . $this->taskId));

        // The reader still sees the name they uploaded, every time.
        foreach ($rows as $row) {
            $this->assertSame('receipt.pdf', $row->original_name);
        }

        // And the suffix lands before the extension, so the stored name is
        // still a .pdf — AttachmentPreview reads the type from exactly this.
        $stored = array_map('basename', $paths);
        $this->assertSame(['receipt.pdf', 'receipt-1.pdf', 'receipt-2.pdf'], $stored);
    }

    /**
     * The point of the whole thing: one delete must not blind the others.
     */
    public function test_deleting_one_of_two_same_named_files_leaves_the_other_readable(): void
    {
        foreach ([1, 2] as $ignored) {
            $this->actingAs($this->owner)
                ->post('/items/' . $this->taskId . '/attachments', [
                    'file' => UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf'),
                ])
                ->assertStatus(200);
        }

        $rows = DB::table('attachments')->where('task_id', $this->taskId)->orderBy('id')->get();
        $first = $rows[0];
        $second = $rows[1];

        $this->actingAs($this->owner)
            ->post('/attachments/' . $first->id . '/delete')
            ->assertStatus(200);

        Storage::disk('local')->assertMissing($first->storage_path);

        // The survivor still has its bytes, and still downloads.
        Storage::disk('local')->assertExists($second->storage_path);
        $this->actingAs($this->owner)->get('/attachments/' . $second->id)->assertStatus(200);
    }

    public function test_a_name_with_no_extension_still_gets_a_distinct_second_file(): void
    {
        foreach ([1, 2] as $ignored) {
            $this->actingAs($this->owner)
                ->post('/items/' . $this->taskId . '/attachments', [
                    'file' => UploadedFile::fake()->create('README', 4),
                ])
                ->assertStatus(200);
        }

        $stored = DB::table('attachments')->where('task_id', $this->taskId)
            ->orderBy('id')->pluck('filename')->all();

        $this->assertSame(['README', 'README-1'], $stored);
    }

    /**
     * ⚠️ The name is claimed with an empty file BEFORE the bytes are written,
     * so a failure in between would leave that file behind AND burn the name —
     * the next `receipt.pdf` would silently become `receipt-1.pdf` with no
     * `receipt.pdf` anywhere to explain it.
     */
    public function test_a_failed_write_releases_the_name_it_reserved(): void
    {
        $service = app(\App\Services\TaskAttachmentService::class);
        $task = \App\Models\Task::findOrFail($this->taskId);

        // A file whose backing temp path is gone: getRealPath() no longer opens,
        // so store() throws after the reservation has been made.
        $broken = UploadedFile::fake()->create('receipt.pdf', 4);
        @unlink($broken->getRealPath());

        try {
            $service->store($task, $broken, (int) $this->owner->id);
            $this->fail('storing an unreadable upload should throw');
        } catch (\RuntimeException $e) {
            // expected
        }

        $this->assertSame(0, DB::table('attachments')->where('task_id', $this->taskId)->count());
        $this->assertSame([], Storage::disk('local')->files('tasks/' . $this->taskId));

        // And the name is free again, so the next upload is not suffixed.
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->create('receipt.pdf', 12, 'application/pdf'),
            ])
            ->assertStatus(200);

        $this->assertSame(
            'receipt.pdf',
            DB::table('attachments')->where('task_id', $this->taskId)->value('filename')
        );
    }

    /**
     * ⚠️ Leak surface #5, as a test.
     */
    public function test_the_module_alone_does_not_open_another_spaces_file(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->create('private.pdf', 8),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        // Has the module, in full. Has no role on the space.
        $outsider = $this->admin('outsider', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        // 404 and not 403: a 403 would confirm the file is there.
        $this->actingAs($outsider)->get('/attachments/' . $attachmentId)->assertStatus(404);
    }

    /**
     * ⚠️ Both admins here hold `module_tasks_edit` even though the rule under
     * test is the SPACE role, because today they have to.
     *
     * routes/web.php says of these routes "Comments and attachments —
     * commenter-level, so module edit is not required here either", and then
     * puts `module:module_tasks,edit` on every one of them. So an admin with
     * only `module_tasks_view` is refused at the middleware before any of this
     * is reached, and the commenter role the service describes is unreachable
     * for them. Giving them module edit here keeps this test about the space
     * role instead of about that contradiction.
     */
    public function test_a_commenter_may_attach_and_remove_their_own_but_not_somebody_elses(): void
    {
        $commenter = $this->admin('commenter', ['module_tasks_view', 'module_tasks_edit']);
        $other = $this->admin('other', ['module_tasks_view', 'module_tasks_edit']);

        foreach ([$commenter, $other] as $admin) {
            $this->spaces->addMember(
                Space::find($this->spaceId),
                (int) $admin->id,
                SpaceMember::ROLE_COMMENTER,
                (int) $this->owner->id
            );
        }

        $this->access->flush();

        $this->actingAs($commenter)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->create('evidence.pdf', 6),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        // A different commenter is not the uploader and cannot edit: refused,
        // and the file is still there afterwards.
        $this->actingAs($other)
            ->postJson('/attachments/' . $attachmentId . '/delete')
            ->assertStatus(403);

        $this->assertSame(1, DB::table('attachments')->where('id', $attachmentId)->count());

        $this->actingAs($commenter)
            ->postJson('/attachments/' . $attachmentId . '/delete')
            ->assertStatus(200);

        $this->assertSame(0, DB::table('attachments')->where('id', $attachmentId)->count());
    }

    /**
     * ⚠️ The preview route serves a file INLINE — the browser treats the bytes
     * as a document on this application's own origin. Three things have to hold
     * at once, and this pins all three.
     */
    public function test_a_picture_is_served_inline_with_the_headers_that_make_that_safe(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->image('chart.png', 40, 40),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        $response = $this->actingAs($this->owner)->get('/attachments/' . $attachmentId . '/preview')
            ->assertStatus(200)
            ->assertHeader('Content-Type', 'image/png')
            // Without nosniff a browser may overrule the type we chose from the
            // file's NAME by guessing from its bytes, which is the whole
            // allowlist defeated.
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            // The global default is DENY, which would blank our own lightbox.
            ->assertHeader('X-Frame-Options', 'SAMEORIGIN');

        $this->assertStringContainsString(
            'inline',
            (string) $response->headers->get('Content-Disposition')
        );
        $this->assertStringContainsString(
            "default-src 'none'",
            (string) $response->headers->get('Content-Security-Policy')
        );
    }

    /**
     * ⚠️ A DOCUMENT IS NOT SERVED — A PDF MADE FROM IT IS. The .docx bytes
     * never go inline, which is why an .xlsm full of macros is as inert on this
     * route as it is in the download. Three things follow, and this pins all
     * three: the response is a PDF, its filename is a PDF's, and the file on
     * disk is untouched.
     *
     * Skipped where LibreOffice is absent — see AttachmentConversionTest.
     */
    public function test_a_document_is_shown_as_a_pdf_and_downloaded_as_itself(): void
    {
        if (!app(AttachmentDocumentConverter::class)->isAvailable()) {
            $this->markTestSkipped('No LibreOffice on this instance; the image has not been rebuilt.');
        }

        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => new UploadedFile($this->writeDocx(), 'minutes.docx', null, null, true),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        $response = $this->actingAs($this->owner)
            ->get('/attachments/' . $attachmentId . '/preview')
            ->assertStatus(200)
            ->assertHeader('Content-Type', 'application/pdf')
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'SAMEORIGIN');

        // ⚠️ .pdf, NOT .docx. What is being sent is a PDF; offering it under a
        // spreadsheet's or a document's name makes every browser that saves it
        // write a file that will not open in the application the name promises.
        $this->assertStringContainsString(
            'minutes.pdf',
            (string) $response->headers->get('Content-Disposition')
        );

        $this->assertStringStartsWith('%PDF', $response->streamedContent());

        // The download is still the document itself. Converting is a way to
        // LOOK at a file, never a replacement for it.
        $saved = $this->actingAs($this->owner)
            ->get('/attachments/' . $attachmentId)
            ->assertStatus(200);

        $this->assertStringStartsWith('PK', $saved->streamedContent());
    }

    /**
     * ⚠️ AN ARCHIVE IS NOT SERVED — A LISTING OF IT IS. Nothing is extracted,
     * the response is text rather than the zip's own bytes, and the disposition
     * name ends `.txt` because a browser that saves it must not write a text
     * file under a name no unzipper will open.
     */
    public function test_a_zip_is_shown_as_a_listing_and_downloaded_as_itself(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => new UploadedFile($this->writeZip(), 'bundle.zip', null, null, true),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        $response = $this->actingAs($this->owner)
            ->get('/attachments/' . $attachmentId . '/preview')
            ->assertStatus(200)
            ->assertHeader('Content-Type', 'text/plain; charset=UTF-8')
            // Without nosniff a browser may guess a type from the bytes, which
            // is the whole allowlist defeated.
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'SAMEORIGIN');

        $this->assertStringContainsString(
            'bundle.txt',
            (string) $response->headers->get('Content-Disposition'),
            'The listing is text, and must not be offered under the archive\'s name.'
        );
        $this->assertStringContainsString(
            "default-src 'none'",
            (string) $response->headers->get('Content-Security-Policy')
        );

        $body = $response->getContent();
        $this->assertStringContainsString('notes.txt', (string) $body);
        $this->assertStringNotContainsString('PK', (string) $body, 'The archive itself must never go inline.');

        // The download is still the archive. Listing it is a way to LOOK at it,
        // never a replacement for it.
        $saved = $this->actingAs($this->owner)
            ->get('/attachments/' . $attachmentId)
            ->assertStatus(200);

        $this->assertStringStartsWith('PK', $saved->streamedContent());
    }

    /**
     * A small real .zip, on disk.
     *
     * @return string Absolute path to a temporary file.
     */
    private function writeZip(): string
    {
        $path = tempnam(sys_get_temp_dir(), 'zip');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::CREATE | \ZipArchive::OVERWRITE);
        $zip->addFromString('notes.txt', 'hello');
        $zip->addFromString('photos/summer.jpg', str_repeat('x', 2048));
        $zip->close();

        return $path;
    }

    /**
     * The smallest .docx LibreOffice will open, on disk.
     *
     * @return string Absolute path to a temporary file.
     */
    private function writeDocx(): string
    {
        $path = tempnam(sys_get_temp_dir(), 'docx');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::CREATE | \ZipArchive::OVERWRITE);

        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument'
            . '.wordprocessingml.document.main+xml"/></Types>');

        $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships'
            . '/officeDocument" Target="word/document.xml"/></Relationships>');

        $zip->addFromString('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?>'
            . '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
            . '<w:p><w:r><w:t>Minutes of the meeting.</w:t></w:r></w:p></w:body></w:document>');

        $zip->close();

        return $path;
    }

    /**
     * ⚠️ THE REFUSAL THAT MATTERS. An SVG is a document that can carry a
     * script, and inline on this origin that script would run as this
     * application with this admin's session. The upload is allowed — an SVG is
     * a legitimate file to keep — but it never gets an inline response.
     */
    public function test_a_file_outside_the_allowlist_has_no_preview_at_all(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->create('logo.svg', 2, 'image/svg+xml'),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        $this->actingAs($this->owner)
            ->get('/attachments/' . $attachmentId . '/preview')
            ->assertStatus(404);

        // Still downloadable: refusing to SHOW it is not refusing to keep it.
        $this->actingAs($this->owner)
            ->get('/attachments/' . $attachmentId)
            ->assertStatus(200);

        // And the drawer is told there is nothing to show, so it renders a
        // plain link rather than a tile that would 404 on click.
        $payload = $this->actingAs($this->owner)->getJson('/items/' . $this->taskId)
            ->json('task.attachments');

        $this->assertNull($payload[0]['preview_kind']);
    }

    /**
     * ⚠️ Leak surface #5 again, on the new route. A second way in is a second
     * thing to scope, and an unscoped preview would be the same disclosure the
     * download was written to prevent.
     */
    public function test_the_preview_is_scoped_to_the_space_like_the_download(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->image('private.png', 10, 10),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        $outsider = $this->admin('peeker', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->actingAs($outsider)
            ->get('/attachments/' . $attachmentId . '/preview')
            ->assertStatus(404);
    }

    /**
     * A Markdown attachment is offered as a DOCUMENT, not as characters: the
     * viewer asks this route for HTML this application rendered, because it
     * will not let a file's own bytes become a document on our origin.
     */
    public function test_a_markdown_file_comes_back_rendered(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->createWithContent(
                    'read-me.md',
                    "# Heading\n\nSome **bold** text.\n"
                ),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        $html = $this->actingAs($this->owner)
            ->getJson('/attachments/' . $attachmentId . '/markdown')
            ->assertStatus(200)
            ->json('html');

        $this->assertStringContainsString('<h1>Heading</h1>', (string) $html);
        $this->assertStringContainsString('<strong>bold</strong>', (string) $html);
    }

    /**
     * The browser renders the file itself now (`toHtml`): the reply carries the
     * source and who its `<@id>`s are — a co-worker named, a stranger absent —
     * and `html` only for a tab whose old JS predates `?prose=1`.
     */
    public function test_a_markdown_file_carries_its_source_and_prose_and_html_only_without_the_flag(): void
    {
        $mate = $this->admin('mate', ['module_tasks_view', 'module_tasks_edit']);
        // Shares no workspace: no `tenant_users` row.
        $stranger = (int) DB::table('users')->insertGetId([
            'username' => 'rival',
            'email' => 'rival@example.test',
            'full_name' => 'Rival Stranger',
        ]);
        $this->access->flush();

        $source = "# Heading\n\nHi <@{$mate->id}> and <@{$stranger}>\n";

        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->createWithContent('read-me.md', $source),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        app()->forgetInstance(\App\Services\MentionNames::class);
        $flagged = $this->actingAs($this->owner)
            ->getJson('/attachments/' . $attachmentId . '/markdown?prose=1')
            ->assertStatus(200)
            ->json();

        $this->assertSame($source, $flagged['markdown']);
        $this->assertSame([(string) $mate->id => 'Mate'], $flagged['prose']['people']);
        $this->assertArrayNotHasKey('html', $flagged);

        app()->forgetInstance(\App\Services\MentionNames::class);
        $this->actingAs($this->owner)
            ->getJson('/attachments/' . $attachmentId . '/markdown')
            ->assertStatus(200)
            ->assertJsonStructure(['html', 'markdown', 'prose']);
    }

    /**
     * ⚠️ AND THE MARKUP IN IT IS SOMEBODY ELSE'S TEXT. The file came from
     * outside this product; `TaskMarkdown`'s own `html_input => strip` is what
     * makes inserting the answer safe, and this is the assertion that says so
     * rather than trusting the configuration to stay that way.
     */
    public function test_html_inside_a_markdown_file_is_stripped(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->createWithContent(
                    'nasty.md',
                    "# Fine\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n"
                ),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        $html = (string) $this->actingAs($this->owner)
            ->getJson('/attachments/' . $attachmentId . '/markdown')
            ->assertStatus(200)
            ->json('html');

        $this->assertStringNotContainsString('<script', $html);
        $this->assertStringNotContainsString('onerror', $html);
    }

    /**
     * Every other text file keeps the `<pre>` it has always had — this route
     * is for the one type that asked to be formatted, and says so with a 404
     * the viewer reads as "draw the characters".
     */
    public function test_a_text_file_that_is_not_markdown_has_no_rendered_form(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->createWithContent('notes.txt', "# not markdown\n"),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        $this->actingAs($this->owner)
            ->get('/attachments/' . $attachmentId . '/markdown')
            ->assertStatus(404);
    }

    /**
     * And it is scoped exactly as the preview and the download are.
     */
    public function test_the_rendered_form_is_scoped_to_the_space(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->createWithContent('private.md', "# Secret\n"),
            ])
            ->assertStatus(200);

        $attachmentId = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        $outsider = $this->admin('reader', ['module_tasks_view', 'module_tasks_edit']);
        $this->access->flush();

        $this->actingAs($outsider)
            ->get('/attachments/' . $attachmentId . '/markdown')
            ->assertStatus(404);
    }

    /**
     * A task's file list must not be readable by somebody who cannot read the
     * task, which is the same 404 the download gives.
     */
    public function test_the_drawer_endpoint_is_scoped_the_same_way(): void
    {
        $outsider = $this->admin('nobody', ['module_tasks_view']);
        $this->access->flush();

        $this->actingAs($outsider)->getJson('/items/' . $this->taskId)->assertStatus(404);
    }

    private function buildSchema(): void
    {
        // Nothing to build: the baseline migration owns the schema, and
        // Tests\TestCase runs it once per suite. This method used to
        // assemble the tables by requiring migration files by name.
        \App\Support\Settings::clearCache();
    }

    /**
     * @param string $name
     * @param string[] $permissions
     * @return User
     */
    private function admin(string $name, array $permissions): User
    {
        $id = (int) DB::table('users')->insertGetId([
            'username' => $name,
            'email' => $name . '@example.test',
            'full_name' => ucfirst($name),
        ]);

        // ⚠️ THE MEMBERSHIP IS UNCONDITIONAL, AND THIS LOOPED OVER THE OLD
        // MODULE PERMISSIONS TO WRITE IT. Every entry wrote the same row —
        // `insertOrIgnore`, so two grants meant one membership — and an EMPTY
        // list wrote none at all, which made "an admin with no permissions" a
        // person in no workspace by accident. There is no module gate here
        // (see Tests\Concerns\BuildsTaskSchema::admin(), which says so at
        // length); a fixture that wants somebody outside builds them
        // deliberately.
        DB::table('tenant_users')->insertOrIgnore([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * `response()->download()/file()` go out `Cache-Control: public` unless the
     * handler says otherwise; an attachment is read-gated, so a shared cache
     * must not be invited to keep it.
     */
    public function test_a_download_and_a_preview_are_private_to_shared_caches(): void
    {
        $this->actingAs($this->owner)
            ->post('/items/' . $this->taskId . '/attachments', [
                'file' => UploadedFile::fake()->image('chart.png', 40, 40),
            ])
            ->assertStatus(200);

        $id = (int) DB::table('attachments')->where('task_id', $this->taskId)->value('id');

        foreach (['/attachments/' . $id, '/attachments/' . $id . '/preview'] as $uri) {
            $cache = (string) $this->actingAs($this->owner)->get($uri)->assertStatus(200)->headers->get('Cache-Control');

            $this->assertStringContainsString('private', $cache, $uri);
            $this->assertStringNotContainsString('public', $cache, $uri);
        }
    }
}
