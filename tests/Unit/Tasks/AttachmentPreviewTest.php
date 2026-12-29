<?php

namespace SentientOS\Tests\Unit\Tasks;

use App\Services\AttachmentPreview;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * What may be shown in the browser, and what stays a download.
 *
 * ⚠️ THIS IS A SECURITY ALLOWLIST, so the important cases here are the
 * REFUSALS, and the Content-Type every text-ish extension is pinned to. Serving
 * a file inline hands the browser a document on this application's origin; the
 * download response cannot execute. Every entry that is absent is absent on
 * purpose.
 *
 * Pure — no container, so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/AttachmentPreviewTest.php
 */
final class AttachmentPreviewTest extends TestCase
{
    /**
     * @return array<string, array{0: string, 1: string, 2: string}>
     */
    public static function previewable(): array
    {
        return [
            'png' => ['diagram.png', AttachmentPreview::IMAGE, 'image/png'],
            'jpg' => ['photo.jpg', AttachmentPreview::IMAGE, 'image/jpeg'],
            'jpeg' => ['photo.jpeg', AttachmentPreview::IMAGE, 'image/jpeg'],
            'gif' => ['loop.gif', AttachmentPreview::IMAGE, 'image/gif'],
            'webp' => ['shot.webp', AttachmentPreview::IMAGE, 'image/webp'],
            'pdf' => ['invoice.pdf', AttachmentPreview::PDF, 'application/pdf'],
            'uppercase' => ['SCAN.PDF', AttachmentPreview::PDF, 'application/pdf'],
            'mixed case' => ['Receipt.PnG', AttachmentPreview::IMAGE, 'image/png'],
            'dotted name' => ['2026.08.report.pdf', AttachmentPreview::PDF, 'application/pdf'],
            'txt' => ['notes.txt', AttachmentPreview::TEXT, 'text/plain; charset=UTF-8'],
            'log' => ['import.log', AttachmentPreview::TEXT, 'text/plain; charset=UTF-8'],
            'csv' => ['donors.csv', AttachmentPreview::TEXT, 'text/plain; charset=UTF-8'],
            'markdown' => ['README.md', AttachmentPreview::TEXT, 'text/plain; charset=UTF-8'],
            'mp3' => ['call.mp3', AttachmentPreview::AUDIO, 'audio/mpeg'],
            'wav' => ['voice.wav', AttachmentPreview::AUDIO, 'audio/wav'],
            'mp4' => ['clip.mp4', AttachmentPreview::VIDEO, 'video/mp4'],
            'webm' => ['screen.webm', AttachmentPreview::VIDEO, 'video/webm'],
            // ⚠️ application/pdf, not the source type. What the preview route
            // sends for these is a PDF this application produced from them.
            'docx' => ['minutes.docx', AttachmentPreview::DOC, 'application/pdf'],
            'doc' => ['old.doc', AttachmentPreview::DOC, 'application/pdf'],
            'odt' => ['notes.odt', AttachmentPreview::DOC, 'application/pdf'],
            'rtf' => ['letter.rtf', AttachmentPreview::DOC, 'application/pdf'],
            'xlsx' => ['budget.xlsx', AttachmentPreview::SHEET, 'application/pdf'],
            'xls' => ['legacy.xls', AttachmentPreview::SHEET, 'application/pdf'],
            'ods' => ['plan.ods', AttachmentPreview::SHEET, 'application/pdf'],
            // ⚠️ text/plain, because the route sends a LISTING of the archive
            // and never the archive.
            'zip' => ['photos.zip', AttachmentPreview::ARCHIVE, 'text/plain; charset=UTF-8'],
        ];
    }

    /**
     * ⚠️ needsConversion() IS WHAT STOPS A TILE BEING OFFERED WHERE IT CANNOT
     * WORK. LibreOffice arrives with a Docker image rebuild the deploy hook
     * does not perform, so `kind()` alone promises a preview an instance may
     * be unable to produce. Callers pair it with the converter's own
     * availability check; getting this list wrong silently un-pairs them.
     *
     * @return array<string, array{0: string, 1: bool}>
     */
    public static function conversionNeeded(): array
    {
        return [
            'docx' => ['minutes.docx', true],
            'xlsx' => ['budget.xlsx', true],
            'odt' => ['notes.odt', true],
            'ods' => ['plan.ods', true],
            'rtf' => ['letter.rtf', true],
            'pdf is already a pdf' => ['invoice.pdf', false],
            'png' => ['diagram.png', false],
            'txt' => ['notes.txt', false],
            'mp4' => ['clip.mp4', false],
            'refused outright' => ['logo.svg', false],
            // An archive listing is generated, not converted — no LibreOffice
            // is involved, so it must not be gated on one being installed.
            'zip is listed, not converted' => ['photos.zip', false],
            'no extension' => ['README', false],
        ];
    }

    #[DataProvider('conversionNeeded')]
    public function test_only_office_formats_have_to_be_converted(string $name, bool $expected): void
    {
        $this->assertSame($expected, AttachmentPreview::needsConversion($name));
    }

    #[DataProvider('previewable')]
    public function test_an_inert_file_may_be_shown(string $name, string $kind, string $type): void
    {
        $this->assertSame($kind, AttachmentPreview::kind($name));
        $this->assertSame($type, AttachmentPreview::contentType($name));
    }

    /**
     * ⚠️ THE TEXT FAMILY IS text/plain, NEVER ITS "REAL" TYPE.
     *
     * This is the whole reason those extensions are allowed to be shown at all:
     * text/plain is the one text type no browser executes or parses as markup.
     * A well-meaning change to `text/html`, `image/svg+xml` or even
     * `application/xml` for any of these would turn an inline preview back into
     * a document running on this application's origin.
     *
     * @return array<string, array{0: string}>
     */
    public static function textFamily(): array
    {
        return [
            'txt' => ['notes.txt'],
            'log' => ['import.log'],
            'md' => ['README.md'],
            'markdown' => ['README.markdown'],
            'csv' => ['donors.csv'],
            'tsv' => ['donors.tsv'],
            'json' => ['payload.json'],
            'xml' => ['feed.xml'],
            'yml' => ['deploy.yml'],
            'yaml' => ['deploy.yaml'],
            'ini' => ['php.ini'],
            'conf' => ['nginx.conf'],
            'sql' => ['dump.sql'],
            'vtt' => ['captions.vtt'],
            'srt' => ['captions.srt'],
        ];
    }

    #[DataProvider('textFamily')]
    public function test_everything_textual_is_served_as_plain_text(string $name): void
    {
        $this->assertSame(AttachmentPreview::TEXT, AttachmentPreview::kind($name));
        $this->assertSame('text/plain; charset=UTF-8', AttachmentPreview::contentType($name));
    }

    /**
     * @return array<string, array{0: string}>
     */
    public static function refused(): array
    {
        return [
            // ⚠️ The one that matters most. An SVG is a document that can carry
            // <script>, and inline on this origin that script runs as this
            // application with this admin's session.
            'svg' => ['logo.svg'],
            'html' => ['page.html'],
            'htm' => ['page.htm'],
            'xhtml' => ['page.xhtml'],
            // Markup that a browser would parse rather than print. `.xml` IS
            // allowed above, but only because it is pinned to text/plain — an
            // extension whose whole purpose is to be rendered as a page has no
            // safe Content-Type to be shown under.
            'mhtml' => ['saved.mhtml'],
            // ⚠️ .docx and .xlsx are NOT here any more — they are converted to
            // PDF and shown as one. .pptx still is: showing it would need
            // libreoffice-impress, which the image deliberately does not carry.
            'presentation' => ['deck.pptx'],
            // ⚠️ .jar is a zip, and must NOT get the archive listing: upload
            // refuses the extension outright, so treating it as one here would
            // be the allowlist and the blocklist disagreeing.
            'jar' => ['applet.jar'],
            'tar' => ['bundle.tar'],
            'gzip' => ['bundle.tar.gz'],
            '7z' => ['bundle.7z'],
            'no extension' => ['README'],
            'trailing dot' => ['weird.'],
            'empty' => [''],
            // Upload refuses this name outright; if one ever got stored, the
            // preview must not call it a PDF on the strength of the first
            // segment.
            'double extension' => ['photo.pdf.exe'],
        ];
    }

    #[DataProvider('refused')]
    public function test_everything_else_stays_a_download(string $name): void
    {
        $this->assertNull(AttachmentPreview::kind($name));
        $this->assertNull(AttachmentPreview::contentType($name));
    }

    /**
     * A name that tries to leave its directory still resolves on its last
     * segment, so the answer is about the file's type and nothing else.
     */
    public function test_a_path_like_name_is_read_from_its_last_segment(): void
    {
        $this->assertSame(AttachmentPreview::IMAGE, AttachmentPreview::kind('../../secrets/photo.png'));
        $this->assertNull(AttachmentPreview::kind('photo.png/../evil.svg'));
    }
}
