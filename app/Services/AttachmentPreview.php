<?php

namespace App\Services;

/**
 * Which uploaded files may be shown IN the browser, and as what.
 *
 * ⚠️ THE ALLOWLIST IS THE SECURITY BOUNDARY, and it is read from the stored
 * FILENAME — never from the stored `mime_type`, which is whatever the uploading
 * browser claimed and is therefore attacker-controlled. Serving a file inline
 * hands the browser a document on this application's own origin; serving it as
 * a download does not. Anything not named here is refused a preview and stays a
 * download, which is the safe default.
 *
 * ⚠️ SVG IS DELIBERATELY ABSENT and must stay absent, and so are html/htm/xhtml.
 * An SVG is a document, not a picture: it can carry <script>, and inline on this
 * origin that script runs as this application, with this admin's session. Every
 * format named below is inert by construction — a raster, a PDF, a media
 * container, or bytes we pin to text/plain so the browser renders them as
 * characters rather than parsing them as anything.
 *
 * ⚠️ A ZIP IS NOT SERVED AT ALL EITHER — a text listing of what is in it is.
 * {@see AttachmentArchiveLister} reads the archive's index without extracting
 * anything, so a zip bomb has nothing to expand into and no entry is ever
 * written to disk.
 *
 * ⚠️ A DOCUMENT AND A SPREADSHEET ARE NOT SERVED AT ALL — a PDF made from
 * them is. {@see AttachmentDocumentConverter} runs LibreOffice over the stored
 * file and the preview route streams the result, which is why their
 * Content-Type below is `application/pdf`. Their own bytes never go inline, so
 * an .xlsm full of macros is as inert here as it is in the download.
 *
 * ⚠️ THE TEXT FAMILY IS SERVED AS text/plain ON PURPOSE, never as its "real"
 * type. `.xml`, `.json`, `.csv` and friends are all just characters to a
 * reader, and text/plain is the one text type no browser will ever execute or
 * treat as markup. Adding `text/html` here — for any extension — would undo the
 * whole boundary this class exists to draw.
 *
 * Pure — no container, no database, no filesystem. The extension is all it
 * looks at, so it can be unit-tested without storing anything.
 *
 * @package App\Services
 */
final class AttachmentPreview
{
    /** A picture: rendered as a thumbnail, and full-size in the lightbox. */
    public const IMAGE = 'image';

    /** A PDF: a glyph tile, and an embedded viewer in the lightbox. */
    public const PDF = 'pdf';

    /** Characters: a glyph tile, and the text itself in the lightbox. */
    public const TEXT = 'text';

    /**
     * ⚠️ THE TWO EXTENSIONS THAT ARE SHOWN AS A DOCUMENT RATHER THAN AS
     * CHARACTERS. Both are `TEXT` above and stay `TEXT`: the bytes still go out
     * as `text/plain` and every other reader of `kind()` is untouched. What
     * this list decides is only whether `/attachments/{id}/markdown` will
     * render them — see `AttachmentController::markdown()`, and
     * `web/filePreview.ts`, which asks for that HTML and falls back to the `<pre>`
     * it has always drawn when the answer is anything but 200.
     *
     * @var array<int, string>
     */
    private const MARKDOWN = ['md', 'markdown'];

    /** Sound: a glyph tile, and a player in the lightbox. */
    public const AUDIO = 'audio';

    /** Moving pictures: a glyph tile, and a player in the lightbox. */
    public const VIDEO = 'video';

    /**
     * A word-processor document: converted to PDF, then shown as one.
     *
     * ⚠️ NOT THE ORIGINAL BYTES. See {@see self::needsConversion()}.
     */
    public const DOC = 'doc';

    /** A spreadsheet: converted to PDF, then shown as one. */
    public const SHEET = 'sheet';

    /**
     * A .zip: its table of CONTENTS is shown, never its contents.
     *
     * ⚠️ The preview response for one of these is a text listing this
     * application generated — see {@see AttachmentArchiveLister}. The archive's
     * own bytes are never served inline, and nothing is ever extracted.
     */
    public const ARCHIVE = 'archive';

    /**
     * The kinds whose preview is a PDF this application produced.
     *
     * @var array<int, string>
     */
    private const CONVERTED = [self::DOC, self::SHEET];

    /**
     * Extension → [kind, Content-Type].
     *
     * The Content-Type is stated here rather than sniffed with finfo, because
     * sniffing is what `nosniff` exists to stop us relying on: a file whose
     * bytes look like HTML must still be served as the type its name promises,
     * or refused.
     *
     * @var array<string, array{0: string, 1: string}>
     */
    private const TYPES = [
        'png' => [self::IMAGE, 'image/png'],
        'jpg' => [self::IMAGE, 'image/jpeg'],
        'jpeg' => [self::IMAGE, 'image/jpeg'],
        'gif' => [self::IMAGE, 'image/gif'],
        'webp' => [self::IMAGE, 'image/webp'],
        'avif' => [self::IMAGE, 'image/avif'],
        'bmp' => [self::IMAGE, 'image/bmp'],
        'pdf' => [self::PDF, 'application/pdf'],
        'txt' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'text' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'log' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'md' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'markdown' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'csv' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'tsv' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'json' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'xml' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'yml' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'yaml' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'ini' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'conf' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'sql' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'vtt' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'srt' => [self::TEXT, 'text/plain; charset=UTF-8'],
        'mp3' => [self::AUDIO, 'audio/mpeg'],
        'm4a' => [self::AUDIO, 'audio/mp4'],
        'aac' => [self::AUDIO, 'audio/aac'],
        'wav' => [self::AUDIO, 'audio/wav'],
        'flac' => [self::AUDIO, 'audio/flac'],
        // `.ogg` is claimed by both families. Audio is what it is used for in
        // practice, and a video in an .ogg would still play — with no picture,
        // which is a disappointment rather than a bug. `.ogv` is unambiguous.
        'ogg' => [self::AUDIO, 'audio/ogg'],
        'oga' => [self::AUDIO, 'audio/ogg'],
        'opus' => [self::AUDIO, 'audio/ogg'],
        'mp4' => [self::VIDEO, 'video/mp4'],
        'm4v' => [self::VIDEO, 'video/mp4'],
        'webm' => [self::VIDEO, 'video/webm'],
        'ogv' => [self::VIDEO, 'video/ogg'],
        'mov' => [self::VIDEO, 'video/quicktime'],
        // ⚠️ THE CONTENT-TYPE IS THE ONE THE RESPONSE CARRIES, and for these
        // that is `application/pdf` — never `application/vnd.openxml…`. The
        // preview route serves the CONVERTED file, so declaring the source
        // type here would label a PDF as a Word document and the browser would
        // download it. The bytes on disk keep their own type on the download
        // route, which reads none of this.
        'doc' => [self::DOC, 'application/pdf'],
        'docx' => [self::DOC, 'application/pdf'],
        'odt' => [self::DOC, 'application/pdf'],
        'rtf' => [self::DOC, 'application/pdf'],
        'xls' => [self::SHEET, 'application/pdf'],
        'xlsx' => [self::SHEET, 'application/pdf'],
        'ods' => [self::SHEET, 'application/pdf'],
        // ⚠️ text/plain because that is what the route sends: a listing, not
        // the archive. `.jar` is a zip too and is deliberately absent — upload
        // refuses it outright, so it can never reach here anyway.
        'zip' => [self::ARCHIVE, 'text/plain; charset=UTF-8'],
    ];

    /**
     * What kind of preview this file gets, or null for none.
     *
     * @param string $filename The STORED filename, not the client's original.
     * @return string|null One of the kind constants, or null for no preview.
     */
    /**
     * Is this file Markdown, and therefore renderable as a document?
     *
     * @param string $stored The stored filename, whose extension is the only
     *        thing consulted — the same rule `kind()` uses, for the same
     *        reason: the ORIGINAL name is somebody else's text.
     * @return bool
     */
    public static function isMarkdown(string $stored): bool
    {
        $extension = strtolower((string) pathinfo($stored, PATHINFO_EXTENSION));

        return in_array($extension, self::MARKDOWN, true);
    }

    public static function kind(string $filename): ?string
    {
        return self::TYPES[self::extension($filename)][0] ?? null;
    }

    /**
     * The Content-Type an inline response may declare, or null to refuse.
     *
     * @param string $filename The STORED filename.
     * @return string|null
     */
    public static function contentType(string $filename): ?string
    {
        return self::TYPES[self::extension($filename)][1] ?? null;
    }

    /**
     * Whether showing this file means converting it first.
     *
     * ⚠️ TRUE HERE MEANS `kind()` IS A PROMISE THIS CLASS CANNOT KEEP ALONE.
     * The conversion needs LibreOffice in the image, and the image is rebuilt
     * by hand per instance — so a caller offering a preview must ALSO ask
     * {@see AttachmentDocumentConverter::isAvailable()} before it does, or it
     * will offer a tile that 404s everywhere the rebuild has not reached.
     *
     * @param string $filename The STORED filename.
     * @return bool
     */
    public static function needsConversion(string $filename): bool
    {
        return in_array(self::kind($filename), self::CONVERTED, true);
    }

    /**
     * The last dot-segment, lowercased.
     *
     * The LAST one on purpose: `report.pdf.exe` is an executable, and taking
     * the first segment would call it a PDF. Upload already refuses that name
     * outright — this is the second of the two checks, not the only one.
     *
     * @param string $filename
     * @return string Empty when the name has no extension.
     */
    private static function extension(string $filename): string
    {
        $base = basename(str_replace('\\', '/', $filename));
        $dot = strrpos($base, '.');

        if ($dot === false || $dot === strlen($base) - 1) {
            return '';
        }

        return mb_strtolower(substr($base, $dot + 1));
    }
}
