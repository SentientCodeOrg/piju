<?php

namespace App\Services\Images;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * Where a re-encoded square photo LIVES: named, written, checked, deleted.
 *
 * {@see SquarePhoto} answers "is this a picture, and what are its pixels".
 * This answers the four questions that came after it and were answered twice —
 * once for a staff photo and once for a board's, in two classes that agreed by
 * coincidence:
 *
 *   - what the file is called (nothing the uploader chose),
 *   - whether the write actually landed,
 *   - whether a path read back out of a column is one of ours,
 *   - and deleting it, but only when it is.
 *
 * ⚠️ THE NAME CARRIES NOTHING THE UPLOADER CHOSE. Not their filename, not their
 * extension — a name is one more string somebody else's browser is asked to
 * interpret, and this one is ours end to end: `<directory>/<owner>-<16 hex>.jpg`.
 *
 * ⚠️ THE PATH IS RE-CHECKED ON THE WAY BACK OUT. The column is data like any
 * other; it is written only by us today, but a path read out of a row and handed
 * to the filesystem is exactly the shape a traversal takes, and "nothing else
 * writes it" is a property of today's code rather than of the row.
 *
 * ⚠️ IT DOES NOT TOUCH A DATABASE, on purpose. Which row records the path, and
 * in what order relative to the write, is the caller's — and the order matters
 * enough that both callers argue it in their own docblocks: file first, row
 * second, and the old file deleted only once the row no longer names it.
 *
 * @package App\Services\Images
 */
class SquarePhotoStore
{
    /**
     * @param string $directory Where these live on the `local` disk.
     * @param string $failed The translation key for "it could not be saved".
     */
    public function __construct(
        private readonly string $directory,
        private readonly string $failed
    ) {
    }

    /**
     * Write one re-encoded photo and hand back where it went.
     *
     * ⚠️ THE WRITE IS CHECKED. `put()` answers false on a full disk or a
     * directory the web user cannot write — and carrying on from there records
     * a row pointing at a file that is not there AND deletes the one that was,
     * so a failed upload took the reader's existing picture with it and left a
     * broken image nothing could repair.
     *
     * @param string $bytes What SquarePhoto::encode() returned.
     * @param int $ownerId The row this belongs to — a user, or a board.
     * @return string The stored path, relative to the `local` disk.
     * @throws RuntimeException When the disk refuses it.
     */
    public function put(string $bytes, int $ownerId): string
    {
        $path = $this->directory . '/' . $ownerId . '-' . bin2hex(random_bytes(8)) . '.jpg';

        if (Storage::disk('local')->put($path, $bytes) === false) {
            throw new RuntimeException(__($this->failed));
        }

        return $path;
    }

    /**
     * The absolute path of a stored photo, if it is ours and it is there.
     *
     * @param string|null $path As the row holds it.
     * @return string|null
     */
    public function file(?string $path): ?string
    {
        if ($path === null || !$this->holds($path)) {
            return null;
        }

        $disk = Storage::disk('local');

        return $disk->exists($path) ? $disk->path($path) : null;
    }

    /**
     * Delete a stored file, if there is one and it is ours.
     *
     * @param string|null $path
     * @return void
     */
    public function forget(?string $path): void
    {
        if ($path === null || !$this->holds($path)) {
            return;
        }

        Storage::disk('local')->delete($path);
    }

    /**
     * The cache-busting token for a stored path.
     *
     * ⚠️ IT IS A CACHE KEY, NOT A CREDENTIAL. The responses are held for a week,
     * so without something in the URL that moves when the file does, a picture
     * that changed goes on being the old one everywhere until the cache expires.
     * The token is the random half of the stored name, which {@see put()} draws
     * fresh for every upload; nothing reads it back.
     *
     * @param string $path
     * @return string
     */
    public function version(string $path): string
    {
        return preg_match('/-([0-9a-f]{8})/', $path, $found) === 1
            ? $found[1]
            : substr(md5($path), 0, 8);
    }

    /**
     * Whether this path is one this store wrote.
     *
     * @param string $path
     * @return bool
     */
    public function holds(string $path): bool
    {
        return str_starts_with($path, $this->directory . '/')
            && !str_contains($path, '..')
            && preg_match('~^' . preg_quote($this->directory, '~') . '/[0-9]+-[0-9a-f]{16}\.jpg$~', $path) === 1;
    }
}
