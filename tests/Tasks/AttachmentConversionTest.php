<?php

namespace SentientOS\Tests\Tasks;

use App\Models\Attachment;
use App\Services\AttachmentDocumentConverter;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * Turning a .docx or .xlsx into something a browser can draw.
 *
 * ⚠️ LIBREOFFICE IS NOT ASSUMED, and the tests that would need it say so and
 * skip. The deploy hook does not rebuild the Docker image, so "no converter on
 * this machine" is a state every instance passes through — which makes it the
 * state most worth having covered. Everything here that does not need a real
 * conversion runs everywhere.
 *
 * No database: {@see AttachmentDocumentConverter} reads three attributes off
 * the model and never queries, so an unsaved model is the whole fixture.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Tasks/AttachmentConversionTest.php
 */
final class AttachmentConversionTest extends TestCase
{
    private AttachmentDocumentConverter $converter;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');

        $this->converter = new AttachmentDocumentConverter();
    }

    /**
     * A stored attachment with real bytes behind it.
     *
     * @param string $stored The stored filename.
     * @param int $bytes How big to make it.
     * @return Attachment
     */
    private function attachment(string $stored, int $bytes = 32): Attachment
    {
        $path = 'tasks/7/' . $stored;
        Storage::disk('local')->put($path, str_repeat('x', $bytes));

        return new Attachment([
            'task_id' => 7,
            'filename' => $stored,
            'storage_path' => $path,
        ]);
    }

    /**
     * ⚠️ THE CACHE LIVES INSIDE THE TASK'S OWN DIRECTORY, which is what makes
     * TaskPurgeService reclaim it: that service removes `tasks/{id}` whole, and
     * a cache kept anywhere else would outlive every task it describes.
     *
     * ⚠️ AND IT IS KEYED ON THE STORED NAME. The original name is
     * client-supplied; keying on it would put an uploader in charge of a path.
     */
    public function test_the_cache_sits_under_the_task_it_belongs_to(): void
    {
        $attachment = $this->attachment('budget.xlsx');

        $this->assertSame(
            'tasks/7/.previews/budget.xlsx.pdf',
            $this->converter->cachePath($attachment)
        );
    }

    /**
     * The leading dot is load-bearing: the sanitiser strips leading dots, so no
     * upload can ever be named `.previews` and the cache directory can never
     * collide with a stored file.
     *
     * ⚠️ ASKED OF `TaskAttachmentService`, WHERE THE SANITISER LIVES. This
     * called `App\Services\Support\UploadedFileStore`, a class the extraction
     * folded into the attachment service — so the test was a "class not found"
     * rather than a claim about names.
     *
     * ⚠️ AND THROUGH REFLECTION, DELIBERATELY. The method is private, which is
     * right: naming a file is the service's own business and no caller should
     * be able to pre-sanitise. What is being pinned is a property of the
     * NAMING, not an interface — and the alternative, uploading a file called
     * `.previews` through the whole stack to look at where it landed, would be
     * a slower test of the same one line.
     */
    public function test_the_cache_directory_is_a_name_no_upload_can_take(): void
    {
        $sanitise = new \ReflectionMethod(\App\Services\TaskAttachmentService::class, 'sanitizeFilename');
        $sanitise->setAccessible(true);

        $named = $sanitise->invoke(app(\App\Services\TaskAttachmentService::class), '.previews');

        $this->assertSame('previews', $named);
        // The cache directory's own name, which is private to the converter —
        // spelled here so the two cannot drift apart silently.
        $this->assertNotSame('.previews', $named, 'an upload could take the cache directory\'s name');
    }

    /**
     * ⚠️ THE ONE THAT MATTERS ON A NOT-YET-REBUILT INSTANCE. With no LibreOffice
     * there is no preview, and the answer has to be null rather than an
     * exception — the caller is a preview route whose reply is a 404 either
     * way, and a throw would turn a file this application merely cannot draw
     * into a 500 in the reader's face.
     */
    public function test_no_converter_means_no_preview_rather_than_an_error(): void
    {
        config(['tasks.attachment_convert_binary' => '/nonexistent/soffice']);
        $converter = new AttachmentDocumentConverter();

        $this->assertFalse($converter->isAvailable());
        $this->assertNull($converter->pdfFor($this->attachment('minutes.docx')));
    }

    /**
     * A file that needs no conversion is not this class's business, whatever
     * its bytes look like — the preview route streams those itself.
     */
    public function test_a_file_that_needs_no_conversion_is_refused_outright(): void
    {
        $this->assertNull($this->converter->pdfFor($this->attachment('diagram.png')));
        $this->assertNull($this->converter->pdfFor($this->attachment('invoice.pdf')));
        $this->assertNull($this->converter->pdfFor($this->attachment('notes.txt')));
    }

    /**
     * A row whose file has gone — a manual repair, a half-finished restore —
     * must not reach LibreOffice at all.
     */
    public function test_a_missing_source_is_not_handed_to_the_converter(): void
    {
        $attachment = new Attachment([
            'task_id' => 7,
            'filename' => 'gone.docx',
            'storage_path' => 'tasks/7/gone.docx',
        ]);

        $this->assertNull($this->converter->pdfFor($attachment));
    }

    /**
     * ⚠️ THE CACHE IS CHECKED BEFORE THE CONVERTER EXISTS. Proven by pointing
     * the binary at a path that cannot run: a cached PDF still comes back, so
     * a converted file keeps working even on an instance where LibreOffice was
     * later removed — and, more importantly, the second reader of a document
     * never waits for a conversion.
     */
    public function test_an_existing_pdf_is_returned_without_converting_anything(): void
    {
        config(['tasks.attachment_convert_binary' => '/nonexistent/soffice']);
        $converter = new AttachmentDocumentConverter();

        $attachment = $this->attachment('minutes.docx');
        $cached = $converter->cachePath($attachment);
        Storage::disk('local')->put($cached, '%PDF-1.4 fake');
        touch(Storage::disk('local')->path($cached), time() + 5);

        $this->assertSame(
            Storage::disk('local')->path($cached),
            $converter->pdfFor($attachment)
        );
    }

    /**
     * ⚠️ A PDF OLDER THAN ITS SOURCE IS STALE BY DEFINITION. `duplicateTo()`
     * writes new bytes into a task directory, and a purge-and-restore can put a
     * different file under a name that already has a cache entry. Without the
     * mtime comparison the reader would be shown the previous file's contents.
     */
    public function test_a_pdf_older_than_its_source_is_not_reused(): void
    {
        config(['tasks.attachment_convert_binary' => '/nonexistent/soffice']);
        $converter = new AttachmentDocumentConverter();

        $attachment = $this->attachment('minutes.docx');
        $cached = $converter->cachePath($attachment);
        Storage::disk('local')->put($cached, '%PDF-1.4 stale');
        touch(Storage::disk('local')->path($cached), time() - 60);

        // Falls through to conversion, which cannot run here — so null, not the
        // stale file.
        $this->assertNull($converter->pdfFor($attachment));
    }

    /**
     * Deleting an attachment must take its converted copy with it: the cache is
     * derived from bytes that are about to stop existing, and the stored name
     * it is keyed on goes back into circulation for the next upload.
     */
    public function test_forgetting_an_attachment_removes_its_pdf(): void
    {
        $attachment = $this->attachment('minutes.docx');
        $cached = $this->converter->cachePath($attachment);
        Storage::disk('local')->put($cached, '%PDF-1.4 fake');

        $this->converter->forget($attachment);

        Storage::disk('local')->assertMissing($cached);
    }

    /**
     * Over the size cap the file stays a download. Below `attachment_max_mb` on
     * purpose — a 25 MB spreadsheet is minutes of work and hundreds of pages
     * nobody reads in a drawer.
     */
    public function test_a_file_over_the_cap_is_never_converted(): void
    {
        config([
            // ⚠️ PHP'S OWN BINARY AS THE STAND-IN, WHERE THIS SAID `/bin/true`.
            // The test needs a path `is_executable()` agrees with and nothing
            // more — it never runs it — and `/bin/true` is Linux's: on macOS
            // the file is `/usr/bin/true`, so `isAvailable()` answered false
            // and the test failed on its own arrangement. PHP_BINARY exists
            // wherever this suite can run at all.
            'tasks.attachment_convert_binary' => PHP_BINARY,
            'tasks.attachment_convert_max_mb' => 1,
        ]);
        $converter = new AttachmentDocumentConverter();

        $this->assertTrue($converter->isAvailable(), 'a real executable stands in for a converter that exists');
        $this->assertNull($converter->pdfFor($this->attachment('huge.xlsx', 2 * 1024 * 1024)));
    }

    /**
     * ⚠️ A CONVERTER THAT EXITS 0 WITHOUT WRITING A PDF STILL MEANS NO PREVIEW.
     * `/bin/true` is exactly that, and it is not a contrived case: LibreOffice
     * reports success for some documents it then fails to export, and trusting
     * the exit status alone would hand the reader a 0-byte frame.
     */
    public function test_a_successful_run_that_produced_nothing_is_still_no_preview(): void
    {
        config(['tasks.attachment_convert_binary' => '/bin/true']);
        $converter = new AttachmentDocumentConverter();

        $this->assertNull($converter->pdfFor($this->attachment('minutes.docx')));
    }

    /**
     * The real thing, where the image has been rebuilt. Skipped rather than
     * failed everywhere else — see the class docblock.
     */
    public function test_libreoffice_turns_a_real_document_into_a_readable_pdf(): void
    {
        $converter = new AttachmentDocumentConverter();

        if (!$converter->isAvailable()) {
            $this->markTestSkipped('No LibreOffice on this instance; the image has not been rebuilt.');
        }

        $attachment = $this->attachment('minutes.docx');
        // A real .docx, not the placeholder bytes the other tests use.
        file_put_contents(
            Storage::disk('local')->path((string) $attachment->storage_path),
            $this->minimalDocx()
        );

        $pdf = $converter->pdfFor($attachment);

        $this->assertNotNull($pdf, 'LibreOffice is installed but produced nothing.');
        $this->assertStringStartsWith('%PDF', (string) file_get_contents($pdf));
    }

    /**
     * The smallest .docx LibreOffice will open: a zip with the two parts an
     * OOXML reader insists on and one paragraph.
     *
     * @return string
     */
    private function minimalDocx(): string
    {
        $path = tempnam(sys_get_temp_dir(), 'docx') . '.docx';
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

        $bytes = (string) file_get_contents($path);
        @unlink($path);

        return $bytes;
    }
}
