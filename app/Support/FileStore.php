<?php

namespace App\Support;

use App\Contracts\HostFileStore;
use App\Contracts\HostFileStoreException;
use Illuminate\Support\Facades\Storage;

/**
 * Laravel's Storage. Limits stay CALL ARGUMENTS rather than construction-time
 * config: `makeWith()` on a singleton silently drops its parameters, which is
 * how they became arguments in the first place — and it turns out to be what a
 * per-tenant upload quota wants anyway.
 */
final class FileStore implements HostFileStore
{
    private function disk()
    {
        return Storage::disk(config('filesystems.default'));
    }

    public function put(string $path, $contents): bool
    {
        return (bool) $this->disk()->put($path, $contents);
    }

    public function exists(string $path): bool
    {
        return $this->disk()->exists($path);
    }

    public function readStream(string $path)
    {
        return $this->disk()->readStream($path);
    }

    public function path(string $path): string
    {
        return $this->disk()->path($path);
    }

    public function delete(string $path): bool
    {
        return $this->disk()->delete($path);
    }

    public function sanitize(string $filename, int $maxLength = 180): string
    {
        $name = preg_replace('/[^A-Za-z0-9._-]+/', '-', $filename) ?? 'file';
        $name = trim($name, '-.') ?: 'file';

        if (strlen($name) <= $maxLength) {
            return $name;
        }

        $ext = pathinfo($name, PATHINFO_EXTENSION);
        $stem = pathinfo($name, PATHINFO_FILENAME);

        return substr($stem, 0, max(1, $maxLength - strlen($ext) - 1)) . ($ext !== '' ? '.' . $ext : '');
    }

    public function reservePath(string $directory, string $sanitized, int $maxAttempts = 200): string
    {
        $ext = pathinfo($sanitized, PATHINFO_EXTENSION);
        $stem = pathinfo($sanitized, PATHINFO_FILENAME);

        // ⚠️ AN EXCLUSIVE CREATE, NOT AN exists() CHECK. Two same-name uploads
        // that both saw "free" would share one stored file; fopen('x') is
        // O_CREAT|O_EXCL, so exactly one of them claims each name. Local disk
        // only — put() and path() already assume it.
        $this->disk()->makeDirectory($directory);
        $absoluteDirectory = $this->path($directory);

        if (! is_dir($absoluteDirectory) || ! is_writable($absoluteDirectory)) {
            throw new HostFileStoreException(
                HostFileStoreException::REASON_UNWRITABLE,
                'Attachment directory is not writable.',
            );
        }

        for ($i = 0; $i < $maxAttempts; $i++) {
            $candidate = $directory . '/' . $stem . ($i === 0 ? '' : "-{$i}") . ($ext !== '' ? '.' . $ext : '');
            $handle = @fopen($this->path($candidate), 'x');

            if ($handle !== false) {
                fclose($handle);

                return $candidate;
            }
        }

        throw new HostFileStoreException(
            HostFileStoreException::REASON_NAME_TAKEN,
            'Could not reserve a filename after ' . $maxAttempts . ' attempts.',
        );
    }
}
