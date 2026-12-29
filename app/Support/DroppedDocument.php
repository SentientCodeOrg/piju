<?php

namespace App\Support;

use Illuminate\Http\UploadedFile;
use Throwable;
use ZipArchive;

/**
 * What one file dropped on "Plan with AI" turns into before it reaches a prompt.
 *
 * Two answers, and which one a file gets is the whole of this class:
 *
 *  - A **PDF or an image** is handed to the model AS A FILE, through
 *    {@see \App\Contracts\HostAi::completeWithFiles()}. Anthropic reads both
 *    natively — layout, tables, a photographed whiteboard — and anything this
 *    application did to them first would be a worse copy of that.
 *  - Everything else is **read here into text**, because there is nothing to
 *    hand over: the provider takes documents and images, not `.docx` and not
 *    `.csv`, and a `.docx` posted as a `document` block is a 400 with no useful
 *    detail.
 *
 * ⚠️ A FILE THAT IS NEITHER IS REFUSED BEFORE THE CALL, never after it. The
 * surface is billed: an unsupported type sent anyway comes back as `invalid`,
 * indistinguishable from a malformed request, having cost the reader's
 * organisation money to be told what was knowable for free. The same discipline
 * the planner's two 422s follow.
 *
 * ⚠️ AND THE TEXT THAT COMES OUT IS DATA, NOT INSTRUCTION. Whoever wrote the
 * document chose every word in it — a supplier's brief, a forwarded email — so
 * it reaches the prompt fenced and labelled as somebody's document, and the
 * control that actually matters is the reviewer approving each task before
 * anything is written. {@see \App\Services\Ai\TaskPlanPrompts}.
 *
 * @package App\Support
 */
final class DroppedDocument
{
    /**
     * The types that travel to the model as files.
     *
     * ⚠️ THE LIST IS THE PROVIDER'S, NOT A PREFERENCE. `document` blocks accept
     * PDF; `image` blocks accept exactly these four. Adding a type here that
     * the API does not take turns a free refusal into a billed one.
     */
    public const ATTACHABLE = [
        'application/pdf',
        'image/png',
        'image/jpeg',
        'image/gif',
        'image/webp',
    ];

    /** Word, as the browser announces it. */
    private const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    /**
     * Extensions read as text here, mapped to how they are read.
     *
     * ⚠️ KEYED BY EXTENSION AND NOT BY MEDIA TYPE, which is the opposite of
     * {@see ATTACHABLE} above and is deliberate. A browser announces `.md` as
     * `text/markdown` on one platform, `text/plain` on another and
     * `application/octet-stream` on a third; the extension is the one thing the
     * reader actually chose. The media type still decides the ATTACHABLE half,
     * because there the provider is the one reading it.
     */
    private const TEXTUAL = [
        'txt' => 'plain',
        'md' => 'plain',
        'markdown' => 'plain',
        'csv' => 'plain',
        'tsv' => 'plain',
        'json' => 'plain',
        'log' => 'plain',
        'html' => 'markup',
        'htm' => 'markup',
        'xml' => 'markup',
        'docx' => 'docx',
    ];

    /**
     * The most text one document contributes to a prompt.
     *
     * ⚠️ A CUT, NOT A REFUSAL. A hundred-page minutes file is a perfectly
     * reasonable thing to drop on this button, and refusing it would send the
     * reader away to cut it up by hand. The first stretch of a document is
     * where its subject is, and the reader is told when one was trimmed.
     */
    public const MAX_TEXT_CHARS = 20000;

    /**
     * The most one `.docx` may DECOMPRESS to, in bytes.
     *
     * ⚠️ THE FILE SIZE CAP IS ON THE COMPRESSED BYTES AND IS NO PROTECTION AT
     * ALL HERE. A `.docx` is a zip, deflate reaches roughly 1000:1 on the
     * repetitive XML this reads, and `ZipArchive::getFromName()` allocates the
     * whole entry before anything trims it — so a 4 MB upload inside every
     * limit the panel advertises can ask for gigabytes inside a web request and
     * take the worker with it. The header is checked BEFORE the read, and the
     * read is capped again in case the header lied.
     *
     * Generous against real documents: `word/document.xml` for a hundred-page
     * report is a few megabytes, and only the first {@see MAX_TEXT_CHARS} of
     * what comes out is ever used.
     */
    public const MAX_DOCX_XML_BYTES = 24 * 1024 * 1024;

    /**
     * Whether this file goes to the model whole.
     *
     * @param string $mediaType
     * @return bool
     */
    public static function isAttachable(string $mediaType): bool
    {
        return in_array(strtolower(trim($mediaType)), self::ATTACHABLE, true);
    }

    /**
     * Whether this file can be read into text here.
     *
     * @param string $extension Without the dot; case does not matter.
     * @return bool
     */
    public static function isTextual(string $extension): bool
    {
        return isset(self::TEXTUAL[strtolower(trim($extension))]);
    }

    /**
     * Whether this surface can do anything at all with the file.
     *
     * @param UploadedFile $file
     * @return bool
     */
    public static function isReadable(UploadedFile $file): bool
    {
        // ⚠️ THE ATTACHMENTS' OWN REFUSAL LIST FIRST. `config/tasks.php` blocks
        // `exe`, `php`, `js` and the rest on every attachment upload, and this
        // is a second door into the same product — a `.js` taken here because
        // it happens to be textual would be that list quietly stopping being
        // the answer. {@see \App\Support\PlanWithAiLimits::isBlocked()}.
        if (PlanWithAiLimits::isBlocked((string) $file->getClientOriginalName())) {
            return false;
        }

        return self::isAttachable((string) $file->getMimeType())
            || self::isTextual((string) $file->getClientOriginalExtension());
    }

    /**
     * The text inside one file, or null when there is none to be had.
     *
     * ⚠️ NULL IS "NOTHING USABLE", NOT AN ERROR. A `.docx` that is not really a
     * zip, an HTML file that is all markup, a text file in an encoding nothing
     * can name — each is one document that contributes nothing, and none of
     * them is a reason to refuse the four that were dropped beside it.
     *
     * @param UploadedFile $file
     * @return string|null Trimmed, capped, and never empty.
     */
    public static function text(UploadedFile $file): ?string
    {
        $how = self::TEXTUAL[strtolower((string) $file->getClientOriginalExtension())] ?? null;

        if ($how === null) {
            return null;
        }

        try {
            $raw = $how === 'docx'
                ? self::fromDocx($file->getRealPath())
                : (string) file_get_contents($file->getRealPath());
        } catch (Throwable $e) {
            return null;
        }

        if ($raw === null || $raw === '') {
            return null;
        }

        if ($how === 'markup') {
            $raw = self::fromMarkup($raw);
        }

        return self::tidy($raw);
    }

    /**
     * The words in a Word file.
     *
     * ⚠️ NO LIBRARY, AND NONE IS NEEDED FOR THIS. A `.docx` is a zip whose
     * `word/document.xml` holds the prose; a paragraph is a `<w:p>` and a line
     * break a `<w:br/>`, so turning those two into newlines and dropping every
     * other tag is the whole of what a text extraction owes this feature.
     * Headers, footnotes, tracked changes and tables-as-tables are lost, which
     * is the honest trade for not adding a dependency to read a brief.
     *
     * ⚠️ IT NEVER TRUSTS THE EXTENSION. A file named `.docx` that is not a zip
     * — or is a zip with no document in it — answers null rather than throwing,
     * which is what keeps one bad drop from refusing the whole ask.
     *
     * @param string|false $path
     * @return string|null
     */
    private static function fromDocx(string|false $path): ?string
    {
        if ($path === false || !class_exists(ZipArchive::class)) {
            return null;
        }

        $zip = new ZipArchive();

        if ($zip->open($path) !== true) {
            return null;
        }

        // ⚠️ THE HEADER FIRST, AND THE READ CAPPED ANYWAY. `statName()` reports
        // the entry's uncompressed size from the zip's own directory, which
        // costs nothing and refuses a bomb before a byte is allocated — but it
        // is a number the FILE supplies, so `$len` bounds what is actually read
        // whatever it claimed.
        $stat = $zip->statName('word/document.xml');

        if (!is_array($stat) || (int) ($stat['size'] ?? 0) > self::MAX_DOCX_XML_BYTES) {
            $zip->close();

            return null;
        }

        $xml = $zip->getFromName('word/document.xml', self::MAX_DOCX_XML_BYTES);
        $zip->close();

        if (!is_string($xml) || $xml === '') {
            return null;
        }

        // Paragraph and line ends become line ends before the tags go, or every
        // paragraph in the document runs into the next one.
        $xml = preg_replace('#</w:p>#', "\n", $xml) ?? $xml;
        $xml = preg_replace('#<w:br\s*/?>#', "\n", $xml) ?? $xml;

        return self::fromMarkup($xml);
    }

    /**
     * Tags out, entities decoded — for HTML, XML and the unwrapped `.docx`.
     *
     * ⚠️ `<script>` AND `<style>` GO BODY AND ALL. `strip_tags()` keeps what is
     * BETWEEN the tags, so a saved web page would otherwise contribute a
     * kilobyte of minified JavaScript to a billed prompt and nothing about the
     * work.
     *
     * @param string $markup
     * @return string
     */
    private static function fromMarkup(string $markup): string
    {
        $markup = preg_replace('#<(script|style)\b[^>]*>.*?</\1>#is', ' ', $markup) ?? $markup;
        // A block that ends without whitespace around it would otherwise join
        // the next one into a single word.
        $markup = preg_replace('#</(p|div|li|tr|h[1-6]|td|th)>#i', "\n", $markup) ?? $markup;
        $markup = preg_replace('#<br\s*/?>#i', "\n", $markup) ?? $markup;

        return html_entity_decode(strip_tags($markup), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    }

    /**
     * One document's contribution, in a shape a prompt can carry.
     *
     * ⚠️ IT MUST BE VALID UTF-8 OR IT IS NOTHING. The request body is JSON, and
     * a stray Windows-1252 byte makes `json_encode()` return false — which
     * would fail the whole call over one file. Latin-1 is tried because it is
     * what a `.csv` exported from a spreadsheet on Windows usually is; anything
     * still unreadable after that is dropped.
     *
     * @param string $raw
     * @return string|null
     */
    private static function tidy(string $raw): ?string
    {
        if (!mb_check_encoding($raw, 'UTF-8')) {
            $raw = mb_convert_encoding($raw, 'UTF-8', 'Windows-1252');

            if (!mb_check_encoding($raw, 'UTF-8')) {
                return null;
            }
        }

        // Control characters other than tab and the two line endings are
        // artefacts of the format, not of the writing.
        $raw = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/u', ' ', $raw) ?? $raw;
        // Three blank lines in a stripped document say nothing one says.
        $raw = preg_replace('/\n{3,}/u', "\n\n", $raw) ?? $raw;
        $raw = preg_replace('/[ \t]{2,}/u', ' ', $raw) ?? $raw;
        $raw = trim($raw);

        if ($raw === '') {
            return null;
        }

        return mb_substr($raw, 0, self::MAX_TEXT_CHARS);
    }
}
