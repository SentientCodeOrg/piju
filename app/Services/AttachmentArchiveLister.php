<?php

namespace App\Services;

use App\Models\Attachment;
use App\Support\Bytes;
use Illuminate\Support\Facades\Storage;
use Throwable;
use ZipArchive;

/**
 * What is inside a .zip, as text, without taking anything out of it.
 *
 * A zip is the one attachment whose useful preview is not its contents but its
 * table of contents: "did they send me the photos or the invoices" is answered
 * by the names alone, and answering it today means downloading and unpacking.
 *
 * ⚠️ NOTHING IS EVER EXTRACTED. Only the central directory is read — the index
 * a zip carries at its end — so no entry is decompressed, no bytes are written,
 * and a zip bomb has nothing to expand into.
 *
 * ⚠️ AND THE WORK IS BOUNDED TWICE, because reading an index is not free. At
 * most {@see self::MAX_ENTRIES} entries are ever inspected — `numFiles` gives
 * the true total for nothing, so a listing can say how big the archive is
 * without walking it — and the rendered result is CACHED beside the archive the
 * way a converted PDF is. Without the first, a 25 MB zip of one-byte names
 * (~336,000 entries) cost a full walk on every click; without the second,
 * ZipArchive::open() re-parsed that whole index every time.
 *
 * ⚠️ EVERY ENTRY NAME IS ATTACKER-CONTROLLED TEXT and is treated as such. It is
 * never used as a path, and it is scrubbed before it goes in the listing:
 *
 *  - **Newlines and control characters are stripped.** The listing is
 *    line-oriented, so an entry literally named "a\nSHIPPED: yes" would
 *    otherwise invent a row that is not in the archive. This is the injection
 *    that matters here, and it is cheap to shut.
 *  - **Names are truncated**, because a 64 KB filename is legal in a zip and
 *    would otherwise be 64 KB of one line in a drawer.
 *
 * The result is served as `text/plain` and rendered by the client with
 * `textContent`, so it is inert twice over. See {@see AttachmentPreview}.
 *
 * @package App\Services
 */
class AttachmentArchiveLister
{
    /**
     * How many entries one listing will name.
     *
     * ⚠️ A CEILING ON A HOSTILE ARCHIVE, not a guess at a big one. A zip may
     * hold hundreds of thousands of entries with no bytes behind them at all,
     * and naming them would build a multi-megabyte string inside a web request
     * to render a list nobody reads past the first screen. Over this, the
     * listing says how many it did not name.
     */
    private const MAX_ENTRIES = 500;

    /**
     * Longest entry name that goes in the listing, in characters.
     */
    private const MAX_NAME_LENGTH = 160;

    /**
     * Where rendered listings live, relative to the task's own directory.
     *
     * ⚠️ THE SAME DIRECTORY THE CONVERTED PDFs USE, and for the same three
     * reasons: no upload can be named `.previews` (sanitizeFilename() strips
     * leading dots), TaskPurgeService reclaims it with the task because it
     * removes `tasks/{id}` whole, and the two caches are then deleted together.
     */
    private const CACHE_DIR = '.previews';

    /**
     * The locale a listing is cached under when the app's is unusable.
     *
     * `getLocale()` is configuration and is normally `en`, `it` or `es` — but
     * it is scrubbed to `[A-Za-z0-9_-]` before it becomes a path segment, and
     * a value that scrubs away to nothing still has to key something.
     */
    private const UNKNOWN_LOCALE = 'xx';

    /**
     * The listing for an attachment, or null when there is none to give.
     *
     * ⚠️ NULL FOR THE TWO GENUINELY NOT-FOUND CASES ONLY — the wrong kind of
     * file, and no file on disk. The caller is a preview route whose answer to
     * both is a 404. An archive that will not OPEN is neither of them: it is a
     * real attachment the drawer has already offered a tile for, so it answers
     * with a listing that says it could not be read. The note beside that
     * branch says why that sentence is never cached.
     *
     * ⚠️ AND NOTHING HERE THROWS. A broken upload must not become a 500, which
     * is what the catch below and {@see remember()}'s own guard are for.
     *
     * @param Attachment $attachment
     * @return string|null Plain text, newline-separated.
     */
    public function listingFor(Attachment $attachment): ?string
    {
        if (AttachmentPreview::kind((string) $attachment->filename) !== AttachmentPreview::ARCHIVE) {
            return null;
        }

        $disk = Storage::disk('local');
        $path = $disk->path((string) $attachment->storage_path);

        if (!is_file($path)) {
            return null;
        }

        $cached = $disk->path($this->cachePath($attachment));

        // ⚠️ THE MTIME COMPARISON, not merely `is_file()` — the same rule
        // AttachmentDocumentConverter follows. `duplicateTo()` writes new bytes
        // into a task directory and a repair can replace a file under a name
        // that already has a cache entry; a listing older than its archive
        // describes the previous file.
        if (is_file($cached) && filemtime($cached) >= filemtime($path)) {
            $hit = @file_get_contents($cached);

            if ($hit !== false) {
                return $hit;
            }
        }

        try {
            $listing = $this->read($path, (string) $attachment->original_name);
        } catch (Throwable $e) {
            $listing = null;
        }

        // ⚠️ "COULD NOT BE READ" IS AN ANSWER, AND IT IS NOT CACHED. The drawer
        // decides whether to offer a preview from the FILENAME — it cannot open
        // every archive on every task to find out — so a 404 here would make
        // the tile a promise the route breaks, and the client's own fallback
        // link points back at this same URL. But the reason a zip would not
        // open is often momentary: a file still being flushed, a handle that
        // could not be had. Writing that sentinel to the cache would make one
        // bad moment permanent, because the archive's mtime never moves again
        // and the mtime is what would have to change for the cache to lapse.
        if ($listing === null) {
            return $this->scrub((string) $attachment->original_name)
                . "\n\n" . __('app.archive_unreadable');
        }

        $this->remember($cached, $listing);

        return $listing;
    }

    /**
     * Where this attachment's rendered listing belongs, relative to the disk.
     *
     * ⚠️ KEYED ON THE STORED NAME, which storage has already made unique within
     * the task and reduced to `[A-Za-z0-9._-]`. The original name is
     * client-supplied and would put an uploader in charge of a path.
     *
     * ⚠️ AND ON THE LOCALE, because a listing is not the archive — it is TEXT
     * THIS APPLICATION WROTE about the archive. The header is a `trans_choice`,
     * the empty and truncated lines are `__()`, so the bytes on disk are in
     * whichever language rendered them. Cached under the name alone, the first
     * reader's language was served to everybody afterwards and nothing ever
     * lapsed it: the mtime test compares against the ARCHIVE, which never
     * changes again. The converted-PDF cache next to it needs none of this —
     * a PDF carries no strings this application chose.
     *
     * @param Attachment $attachment
     * @return string
     */
    public function cachePath(Attachment $attachment): string
    {
        return $this->cacheDir($attachment) . '/' . $this->locale() . '.txt';
    }

    /**
     * Every cached listing for an attachment, whatever language it is in.
     *
     * @param Attachment $attachment
     * @return string
     */
    public function cacheDir(Attachment $attachment): string
    {
        return sprintf(
            '%s/%s/%s.listing',
            // ⚠️ THE FILE'S OWN DIRECTORY, not `task_id`: a note-owned file has none,
            // and `tasks/0/…` would be one cache shared by every note in every
            // workspace. Byte-identical to the old path for every task file.
            dirname((string) $attachment->storage_path),
            self::CACHE_DIR,
            basename((string) $attachment->filename)
        );
    }

    /**
     * Drop the cached listings for an attachment, if there are any.
     *
     * Called when the attachment is deleted: the listing describes bytes that
     * are about to stop existing, and the stored name it is keyed on goes back
     * into circulation for the next upload of that filename.
     *
     * ⚠️ THE DIRECTORY, not one file. There is a listing per language the
     * archive has been read in, and a leftover in a language nobody has opened
     * yet is exactly the one that would be served to the next reader who does.
     *
     * @param Attachment $attachment
     * @return void
     */
    public function forget(Attachment $attachment): void
    {
        Storage::disk('local')->deleteDirectory($this->cacheDir($attachment));
    }

    /**
     * The app's locale, reduced to something that may be a path segment.
     *
     * @return string
     */
    private function locale(): string
    {
        $clean = preg_replace('/[^A-Za-z0-9_-]/', '', (string) app()->getLocale());

        return ($clean === null || $clean === '') ? self::UNKNOWN_LOCALE : $clean;
    }

    /**
     * Write a listing to the cache, best effort.
     *
     * ⚠️ WRITTEN BESIDE THE TARGET AND RENAMED. Two readers can ask for the
     * same uncached archive at once, and neither may be served a half-written
     * file; `rename()` within one directory is atomic, so the loser simply
     * replaces identical bytes. A failure here is silent on purpose — the
     * caller already has the listing, and a cache that could not be written is
     * slower, not wrong.
     *
     * ⚠️ AND NOTHING IN HERE MAY REACH THE CALLER. The `@` covers the
     * filesystem calls, but `random_bytes()` THROWS where the system has no
     * usable randomness to give — and this runs AFTER the try/catch around
     * read(), so a listing that was produced perfectly well would have gone out
     * as a 500 because the cache write could not pick a temporary name.
     *
     * @param string $cached Absolute path.
     * @param string $listing
     * @return void
     */
    private function remember(string $cached, string $listing): void
    {
        try {
            $directory = dirname($cached);

            if (!is_dir($directory) && !@mkdir($directory, 0775, true) && !is_dir($directory)) {
                return;
            }

            $staging = $cached . '.' . bin2hex(random_bytes(6)) . '.part';

            if (@file_put_contents($staging, $listing) === false) {
                @unlink($staging);

                return;
            }

            if (!@rename($staging, $cached)) {
                @unlink($staging);
            }
        } catch (Throwable $e) {
            // See the docblock: a cache that could not be written is slower,
            // never wrong, and must never cost the reader the listing itself.
            return;
        }
    }

    /**
     * Open the archive and render its index.
     *
     * @param string $path
     * @param string $displayName What the reader calls the file.
     * @return string|null
     */
    private function read(string $path, string $displayName): ?string
    {
        $zip = new ZipArchive();

        // ⚠️ NOT ::CHECKCONS. The consistency check rejects archives that many
        // real tools produce — anything with a prepended stub, and some
        // streamed writers — and a reader whose perfectly openable zip showed
        // no preview would have no way to tell that from a bug.
        //
        // ⚠️ NULL, AND listingFor() TURNS IT INTO A SENTENCE. An unopenable zip
        // is answered with "this could not be read" rather than a 404 — see
        // there — but the answer is built by the caller precisely so that it is
        // never written to the cache: this method's job is to say what the
        // archive holds, and null is it saying it could not find out.
        if ($zip->open($path) !== true) {
            return null;
        }

        try {
            $total = $zip->numFiles;

            if ($total === 0) {
                // ⚠️ NO SUMMARY LINE HERE. `archive_empty` already says it; a
                // header reading "— no files" above it states the same fact
                // twice in four lines.
                return $this->scrub($displayName) . "\n\n" . __('app.archive_empty');
            }

            // ⚠️ THE LOOP IS BOUNDED, and `numFiles` is why it can be. The true
            // total is free — libzip has it the moment the archive is open — so
            // nothing is gained by walking 336,000 entries to count what has
            // already been counted. Past the cap the header reports the total
            // and stops claiming a files/folders split it did not measure.
            $scan = min($total, self::MAX_ENTRIES);
            $lines = [];
            $files = 0;
            $folders = 0;
            $named = 0;

            for ($i = 0; $i < $scan; $i++) {
                $entry = $zip->statIndex($i);

                if ($entry === false) {
                    continue;
                }

                $name = (string) ($entry['name'] ?? '');
                $isFolder = $this->isFolder($zip, $i, $name);

                $isFolder ? $folders++ : $files++;

                $lines[] = $this->line($name, (int) ($entry['size'] ?? 0), $isFolder);
                $named++;
            }

            $header = $total > $named
                ? $this->scrub($displayName) . ' — ' . trans_choice('app.archive_entries', $total, ['count' => $total])
                : $this->header($displayName, $files, $folders);

            $out = $header . "\n\n" . implode("\n", $lines);

            if ($total > $named) {
                $out .= "\n\n" . __('app.archive_truncated', ['count' => $total - $named]);
            }

            return $out;
        } finally {
            $zip->close();
        }
    }

    /**
     * Whether an entry is a directory rather than a file.
     *
     * ⚠️ THE TRAILING SLASH IS NOT THE ONLY MARKER, though it is the common
     * one. Several writers store a directory as `photos` with no slash and the
     * directory bit set in the external attributes instead — MS-DOS 0x10, or
     * S_IFDIR in the high half on Unix. Reading only the name printed those as
     * `0 B  photos`, which the line() comment itself calls out as reading like
     * an empty file, and counted them among the files so the header overstated
     * how much was in the archive.
     *
     * @param ZipArchive $zip
     * @param int $index
     * @param string $name
     * @return bool
     */
    private function isFolder(ZipArchive $zip, int $index, string $name): bool
    {
        if ($name !== '' && substr($name, -1) === '/') {
            return true;
        }

        $opsys = 0;
        $attributes = 0;

        if ($zip->getExternalAttributesIndex($index, $opsys, $attributes) !== true) {
            return false;
        }

        // MS-DOS keeps its attribute byte in the low bits whatever the host
        // system claims, so the directory flag is worth checking either way.
        if (($attributes & 0x10) !== 0) {
            return true;
        }

        // Unix hosts put st_mode in the high 16 bits; 0x4000 is S_IFDIR.
        return $opsys === ZipArchive::OPSYS_UNIX && ((($attributes >> 16) & 0xF000) === 0x4000);
    }

    /**
     * The first line: what this is and how much of it there is.
     *
     * @param string $displayName
     * @param int $files
     * @param int $folders
     * @return string
     */
    private function header(string $displayName, int $files, int $folders): string
    {
        // ⚠️ trans_choice, not __(): "1 folders" is the kind of wrong that
        // makes a reader distrust the numbers beside it.
        //
        // ⚠️ AND archive_files CARRIES A {0} FORM, because this line is drawn
        // whatever the count is: an archive of nothing but directories reads
        // "no files, 3 folders". It is `archive_folders` that needs none — the
        // folder half is left out entirely at zero, since "3 files, no folders"
        // states a fact nobody was wondering about.
        $summary = trans_choice('app.archive_files', $files, ['count' => $files]);

        if ($folders > 0) {
            $summary .= ', ' . trans_choice('app.archive_folders', $folders, ['count' => $folders]);
        }

        return $this->scrub($displayName) . ' — ' . $summary;
    }

    /**
     * One entry: its size, then its name.
     *
     * A folder gets no size — zip stores 0 for one, and printing "0 B" beside a
     * directory reads as an empty file rather than as a directory.
     *
     * @param string $name
     * @param int $size Uncompressed size in bytes.
     * @param bool $isFolder
     * @return string
     */
    private function line(string $name, int $size, bool $isFolder): string
    {
        // ⚠️ Bytes::human(), NOT a formatter of our own. Its docblock states the
        // rule: two formatters in one codebase means the same number renders
        // differently on two screens — and this listing sits directly beneath a
        // row whose size comes from elsewhere.
        return str_pad($isFolder ? '' : Bytes::human($size), 9, ' ', STR_PAD_LEFT)
            . '  '
            . $this->scrub($name);
    }

    /**
     * Reduce a zip-supplied string to something that cannot rearrange a listing.
     *
     * ⚠️ THE NEWLINE STRIP IS THE POINT. See the class docblock: without it an
     * entry name can invent rows. Other control characters go with it because a
     * listing is read, and a stray ESC or NUL in a terminal or an editor is a
     * different kind of surprise.
     *
     * @param string $value
     * @return string
     */
    private function scrub(string $value): string
    {
        $clean = preg_replace('~[\x00-\x1F\x7F]+~u', ' ', $value);

        // preg_replace returns null on invalid UTF-8, which a zip name may well
        // be — zip has no encoding field worth trusting. Fall back to a
        // byte-wise strip so a mojibake name still lists rather than vanishing.
        if ($clean === null) {
            $clean = preg_replace('~[\x00-\x1F\x7F]+~', ' ', $value) ?? '';
        }

        $clean = trim($clean);

        if ($clean === '') {
            return '?';
        }

        if (mb_strlen($clean) > self::MAX_NAME_LENGTH) {
            return mb_substr($clean, 0, self::MAX_NAME_LENGTH - 1) . '…';
        }

        return $clean;
    }
}
