<?php

namespace App\Contracts;

/**
 * Where task attachments live.
 *
 * ⚠️ WIDER THAN IT LOOKS, AND DELIBERATELY SO. `TaskAttachmentService` does not
 * use one host class — it reaches `Storage::disk('local')` directly for six
 * operations and `UploadedFileStore` for the seventh (reserving a unique path
 * without a race). Modelling only the last of those would leave the disk
 * hardcoded in the module, which is the actual coupling.
 *
 * ⚠️ PATHS ARE RELATIVE TO THE STORE, always. `path()` is the one method that
 * returns an absolute filesystem path, and it exists because hashing and
 * document conversion need a real file. A store with no local filesystem
 * cannot implement it, and that is a real constraint on where this can be
 * hosted.
 */
interface HostFileStore
{
    /**
     * Write a file. `$contents` is a string or a readable stream resource.
     *
     * @param string          $path
     * @param string|resource $contents
     * @return bool
     */
    public function put(string $path, $contents): bool;

    /**
     * @param string $path
     * @return bool
     */
    public function exists(string $path): bool;

    /**
     * A readable stream, or null if the file is gone.
     *
     * @param string $path
     * @return resource|null
     */
    public function readStream(string $path);

    /**
     * The absolute filesystem path of a stored file.
     *
     * @param string $path
     * @return string
     */
    public function path(string $path): string;

    /**
     * @param string $path
     * @return bool
     */
    public function delete(string $path): bool;

    /**
     * Reduce a client-supplied filename to something safe to write.
     *
     * ⚠️ SEPARATE FROM {@see reservePath()} BECAUSE THE CALLER NEEDS IT TWICE:
     * once to place the file and once to record what to call it on screen.
     *
     * @param string $filename  The name as it arrived.
     * @param int    $maxLength  The caller's own column width.
     * @return string Never empty.
     */
    public function sanitize(string $filename, int $maxLength = 180): string;

    /**
     * Reserve an unused path for an upload.
     *
     * ⚠️ EXCLUSIVE BY CONSTRUCTION. Two uploads of the same filename in the
     * same directory at the same moment must get different paths — the
     * implementation, not the caller, is what makes that true.
     *
     * ⚠️ THE LIMITS ARE THE CALLER'S, NOT THE STORE'S, and they are arguments
     * rather than constructor state because the store is shared: the longest
     * name is a fact about the caller's own column, and a second caller with a
     * different column must not inherit the first one's.
     *
     * @param string $directory   Relative directory within the store.
     * @param string $sanitized   A filename already through {@see sanitize()}.
     * @param int    $maxAttempts How many `-1`, `-2` … names to try.
     * @return string Relative path, reserved and empty, ready for {@see put()}.
     * @throws HostFileStoreException With a reason the caller can word.
     */
    public function reservePath(string $directory, string $sanitized, int $maxAttempts = 200): string;
}
