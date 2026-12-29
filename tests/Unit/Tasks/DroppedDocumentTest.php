<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Support\DroppedDocument;
use Illuminate\Http\UploadedFile;
use Tests\UnitTestCase;
use ZipArchive;

/**
 * What one file dropped on "Plan with AI" turns into before it reaches a prompt.
 *
 * ⚠️ THE SPLIT IS THE SUBJECT: a PDF or an image goes to the model AS A FILE,
 * everything else is read into text HERE, and anything neither is refused for
 * free. Getting that wrong costs money in the direction nobody notices — a
 * `.docx` posted as a `document` block is a billed 400 whose message says
 * nothing useful, and a PDF read as text is a page of binary in a prompt.
 *
 * ⚠️ `Tests\UnitTestCase`, WHICH BOOTS THE CONTAINER AND SKIPS THE SCHEMA. The
 * files are real temporary files and `UploadedFile` needs nothing booted — but
 * {@see DroppedDocument::isReadable()} asks the attachments' own blocked-
 * extension list, and that is `config()`. The reset and the seed are still
 * skipped, which is what this base class is for.
 */
final class DroppedDocumentTest extends UnitTestCase
{
    /** @var array<int, string> Everything written, removed afterwards. */
    private array $made = [];

    protected function tearDown(): void
    {
        foreach ($this->made as $path) {
            if (is_file($path)) {
                unlink($path);
            }
        }

        parent::tearDown();
    }

    public function test_the_provider_reads_pdfs_and_images_itself(): void
    {
        $this->assertTrue(DroppedDocument::isAttachable('application/pdf'));
        $this->assertTrue(DroppedDocument::isAttachable('image/png'));
        $this->assertTrue(DroppedDocument::isAttachable('IMAGE/JPEG'));
    }

    /**
     * ⚠️ THE LIST IS THE PROVIDER'S, NOT A PREFERENCE. A type added here that
     * the API does not take turns a free refusal into a billed one.
     */
    public function test_everything_else_is_not_handed_over_whole(): void
    {
        $this->assertFalse(DroppedDocument::isAttachable('text/plain'));
        $this->assertFalse(DroppedDocument::isAttachable(
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        ));
        $this->assertFalse(DroppedDocument::isAttachable('image/svg+xml'));
    }

    public function test_a_text_file_is_read_as_it_stands(): void
    {
        $file = $this->upload('notes.txt', "Book the hall.\nWrite to the sponsors.");

        $this->assertSame("Book the hall.\nWrite to the sponsors.", DroppedDocument::text($file));
    }

    /**
     * ⚠️ KEYED BY EXTENSION AND NOT BY MEDIA TYPE. A browser calls `.md`
     * `text/markdown` on one platform and `application/octet-stream` on
     * another; the extension is the one thing the reader actually chose.
     */
    public function test_the_extension_decides_and_not_the_announced_type(): void
    {
        $file = $this->upload('notes.md', '# Minutes', 'application/octet-stream');

        $this->assertSame('# Minutes', DroppedDocument::text($file));
    }

    /**
     * ⚠️ `<script>` GOES BODY AND ALL. `strip_tags()` keeps what is BETWEEN the
     * tags, so a saved web page would otherwise contribute a kilobyte of
     * minified JavaScript to a billed prompt and nothing about the work.
     */
    public function test_a_saved_web_page_loses_its_markup_and_its_scripts(): void
    {
        $file = $this->upload('page.html', '<html><head><style>a{color:red}</style>'
            . '<script>var x = 1;</script></head><body><h1>Minutes</h1>'
            . '<p>Book the hall</p><p>Write to the sponsors &amp; the council</p></body></html>');

        $text = DroppedDocument::text($file);

        $this->assertStringNotContainsString('var x', $text);
        $this->assertStringNotContainsString('color:red', $text);
        $this->assertStringContainsString('Minutes', $text);
        // The two paragraphs are two lines, not one run-on.
        $this->assertStringContainsString("Book the hall\nWrite to the sponsors & the council", $text);
    }

    public function test_a_word_file_gives_up_its_paragraphs(): void
    {
        if (!class_exists(ZipArchive::class)) {
            $this->markTestSkipped('ext-zip is not loaded.');
        }

        $file = $this->docx('<w:p><w:r><w:t>Book the hall</w:t></w:r></w:p>'
            . '<w:p><w:r><w:t>Write to </w:t></w:r><w:r><w:t>the sponsors</w:t></w:r></w:p>');

        $this->assertSame("Book the hall\nWrite to the sponsors", DroppedDocument::text($file));
    }

    /**
     * ⚠️ NULL IS "NOTHING USABLE", NOT AN ERROR. One bad drop must not refuse
     * the four dropped beside it — the caller turns a null into a refusal that
     * names the file, and everything else carries on.
     */
    public function test_a_word_file_that_is_not_a_zip_answers_nothing(): void
    {
        $file = $this->upload('broken.docx', 'this is not a zip archive');

        $this->assertNull(DroppedDocument::text($file));
    }

    public function test_a_file_nothing_here_reads_answers_nothing(): void
    {
        $this->assertNull(DroppedDocument::text($this->upload('slides.key', 'anything')));
        $this->assertFalse(DroppedDocument::isReadable($this->upload('slides.key', 'anything')));
    }

    public function test_a_readable_file_says_so_whichever_half_it_is_in(): void
    {
        $this->assertTrue(DroppedDocument::isReadable($this->upload('notes.csv', 'a,b')));
        $this->assertTrue(DroppedDocument::isReadable(
            $this->upload('brief.pdf', "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", 'application/pdf')
        ));
    }

    /**
     * ⚠️ IT MUST BE VALID UTF-8 OR IT IS NOTHING. The request body is JSON, and
     * one stray Windows-1252 byte makes `json_encode()` return false — which
     * would fail the whole call over one file. Latin-1 is tried because it is
     * what a `.csv` exported from a spreadsheet on Windows usually is.
     */
    public function test_a_windows_encoded_file_is_converted_rather_than_dropped(): void
    {
        // "Réunion" in Windows-1252: the é is a bare 0xE9.
        $file = $this->upload('agenda.csv', "R\xE9union,Book the hall");

        $text = DroppedDocument::text($file);

        $this->assertNotNull($text);
        $this->assertTrue(mb_check_encoding($text, 'UTF-8'));
        $this->assertStringContainsString('Réunion', $text);
    }

    public function test_an_empty_file_contributes_nothing(): void
    {
        $this->assertNull(DroppedDocument::text($this->upload('empty.txt', "   \n\n  ")));
    }

    /**
     * ⚠️ A CUT, NOT A REFUSAL. A hundred-page minutes file is a reasonable
     * thing to drop on this button, and refusing it would send the reader away
     * to cut it up by hand.
     */
    public function test_a_very_long_document_is_cut_rather_than_refused(): void
    {
        $file = $this->upload('long.txt', str_repeat('word ', DroppedDocument::MAX_TEXT_CHARS));

        $this->assertSame(
            DroppedDocument::MAX_TEXT_CHARS,
            mb_strlen((string) DroppedDocument::text($file))
        );
    }

    /**
     * ⚠️ THE COMPRESSED SIZE IS NO PROTECTION. `word/document.xml` is highly
     * compressible, so a `.docx` inside every limit the panel advertises can
     * ask for gigabytes when it is read — and `getFromName()` allocates the
     * whole entry before anything trims it.
     */
    public function test_a_word_file_that_expands_absurdly_is_refused_rather_than_read(): void
    {
        if (!class_exists(ZipArchive::class)) {
            $this->markTestSkipped('ext-zip is not loaded.');
        }

        // One entry claiming — and holding — more than the ceiling allows,
        // written as compressible filler so the file on disk stays small.
        $file = $this->docx('<w:p><w:r><w:t>'
            . str_repeat('A', DroppedDocument::MAX_DOCX_XML_BYTES + 1024)
            . '</w:t></w:r></w:p>');

        $this->assertLessThan(
            DroppedDocument::MAX_DOCX_XML_BYTES,
            (int) filesize($file->getRealPath()),
            'the fixture must be small on disk, or it proves nothing'
        );
        $this->assertNull(DroppedDocument::text($file));
    }

    /**
     * ⚠️ THE ATTACHMENTS' OWN REFUSAL LIST, HONOURED HERE TOO. `config/tasks.php`
     * blocks these on every attachment upload, and a second door into the same
     * product taking one because it happens to be textual would be that list
     * quietly stopping being the answer.
     */
    public function test_an_extension_the_attachments_refuse_is_refused_here_too(): void
    {
        config(['tasks.attachment_blocked_extensions' => ['exe', 'php', 'js']]);

        $this->assertFalse(DroppedDocument::isReadable($this->upload('notes.php', 'plain words')));
        // ⚠️ EVERY DOT-SEGMENT, not the last: `photo.txt.exe` is the shape.
        $this->assertFalse(DroppedDocument::isReadable($this->upload('photo.txt.exe', 'plain words')));
        $this->assertTrue(DroppedDocument::isReadable($this->upload('notes.txt', 'plain words')));
    }

    /**
     * One real temporary file, presented as an upload.
     *
     * `test: true` is what stops `UploadedFile` treating it as a genuine
     * multipart temp file it has to move.
     *
     * @param string $name
     * @param string $contents
     * @param string|null $mediaType
     * @return UploadedFile
     */
    private function upload(string $name, string $contents, ?string $mediaType = null): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'dropped');
        file_put_contents($path, $contents);
        $this->made[] = $path;

        return new UploadedFile($path, $name, $mediaType, null, true);
    }

    /**
     * A minimal `.docx`: a zip with one `word/document.xml` in it.
     *
     * @param string $body The `<w:p>` runs, without the surrounding document.
     * @return UploadedFile
     */
    private function docx(string $body): UploadedFile
    {
        // ⚠️ BOTH PATHS ARE RECORDED. `tempnam()` CREATES the file it names, and
        // appending an extension makes a DIFFERENT path — so recording only the
        // `.zip` left one zero-byte file behind in the temp directory on every
        // run, for ever, with tearDown() reporting nothing amiss.
        $reserved = tempnam(sys_get_temp_dir(), 'dropped');
        $path = $reserved . '.zip';
        $this->made[] = $reserved;
        $this->made[] = $path;

        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $zip->addFromString(
            'word/document.xml',
            '<?xml version="1.0"?><w:document xmlns:w="x"><w:body>' . $body . '</w:body></w:document>'
        );
        $zip->close();

        return new UploadedFile($path, 'minutes.docx', null, null, true);
    }
}
