<?php

namespace App\Support;

/**
 * The `src` of every icon in `public/site.webmanifest`, stamped with a version
 * derived from the file's own bytes.
 *
 * ⚠️ AN EDGE CACHE SERVED THE PREVIOUS HOME-SCREEN ICON FOR FOUR HOURS AFTER
 * A DEPLOY. Cloudflare fronts both hosts and caches everything under `public/`
 * with `max-age=14400`, separately per host. On 2026-09-05 the icon set was
 * replaced in `d8716c2`; `https://web.piju.app/icon-192.png` and
 * `/icon-maskable-512.png` went on answering the OLD files — `cf-cache-status:
 * HIT`, `age: 4444` — while `piju.app` and every `?v=` URL served the new ones.
 * A home screen that had already installed the app was worse than four hours:
 * nothing asks for that icon again until the manifest changes.
 *
 * ⚠️ THE PAGES WERE NEVER EXPOSED, WHICH IS WHY ONLY THE MANIFEST WAS. Every
 * icon a layout links goes through `versionedAsset()`, whose `?v=<mtime>`
 * changes the cache key on a deploy. The manifest is a STATIC FILE and cannot
 * call a PHP helper, so its three `src` values were the only bare paths left —
 * and they are exactly the ones a phone keeps.
 *
 * ⚠️ THE VERSION IS THE CONTENT, NOT THE MTIME, and that difference is the
 * point here. `versionedAsset()` can use mtime because it runs on the server
 * that holds the file; this string is written into a file that is COMMITTED,
 * so an mtime would produce a diff on every checkout and every rebuild that
 * drew the same icon. A hash of the bytes changes when — and only when — the
 * icon changes, which is what makes `php scripts/build-icons.php` idempotent
 * and lets `IconsMatchTheMarkTest` read the manifest back like every other
 * file the script writes.
 *
 * ⚠️ AND IT REWRITES `src` AND NOTHING ELSE. `name`, `theme_color`, `sizes`,
 * `purpose` and the rest are the manifest's own business, edited by hand in
 * the JSON; the script reads that file, stamps the paths and writes it back.
 * Generating the whole document from here would move the product's name into
 * a build script, where nobody would look for it.
 *
 * @package App\Support
 */
final class IconManifest
{
    /**
     * ⚠️ EIGHT HEX CHARACTERS, NOT THE WHOLE DIGEST. This lands in a URL a
     * phone stores; the collision it has to avoid is between two versions of
     * one file, not across a corpus, and 32 bits is decisive for that.
     */
    private const LENGTH = 8;

    /**
     * The version string for one public file: a hash of its contents.
     *
     * @param string $file Absolute path.
     * @return string|null `null` when the file cannot be read — the caller
     *                     leaves the path bare rather than inventing a version,
     *                     the same way `versionedAsset()` does.
     */
    public static function version(string $file): ?string
    {
        if (!is_file($file)) {
            return null;
        }

        $digest = hash_file('sha256', $file);

        return $digest === false ? null : substr($digest, 0, self::LENGTH);
    }

    /**
     * The manifest with every `icons[*].src` carrying its file's version.
     *
     * The path is read back with `parse_url()`, so stamping an already-stamped
     * manifest replaces the version rather than appending a second one — which
     * is what makes running the build script twice a no-op.
     *
     * @param array<string, mixed> $manifest Decoded `site.webmanifest`.
     * @param string $publicDir Absolute path to `public/`.
     * @return array<string, mixed>
     */
    public static function stamped(array $manifest, string $publicDir): array
    {
        if (!is_array($manifest['icons'] ?? null)) {
            return $manifest;
        }

        foreach ($manifest['icons'] as $index => $icon) {
            $src = (string) ($icon['src'] ?? '');
            $path = parse_url($src, PHP_URL_PATH);

            if (!is_string($path) || $path === '') {
                continue;
            }

            $version = self::version(rtrim($publicDir, '/') . '/' . ltrim($path, '/'));

            $manifest['icons'][$index]['src'] = $version === null ? $path : $path . '?v=' . $version;
        }

        return $manifest;
    }

    /**
     * The manifest as the file holds it: four-space indent, real slashes in
     * the paths, one trailing newline.
     *
     * @param array<string, mixed> $manifest
     * @return string
     */
    public static function json(array $manifest): string
    {
        return json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";
    }

    /**
     * Read `site.webmanifest`, stamp it and hand back the bytes it should hold.
     *
     * @param string $publicDir Absolute path to `public/`.
     * @return string
     */
    public static function rendered(string $publicDir): string
    {
        $file = rtrim($publicDir, '/') . '/site.webmanifest';
        $manifest = json_decode((string) file_get_contents($file), true);

        if (!is_array($manifest)) {
            throw new \RuntimeException('public/site.webmanifest is not valid JSON.');
        }

        return self::json(self::stamped($manifest, $publicDir));
    }
}
