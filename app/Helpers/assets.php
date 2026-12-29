<?php

if (!function_exists('versionedAsset')) {
    /**
     * A public asset path with a cache-busting query string.
     *
     * Called 278 times across the Blade layer, and it did not exist here: the
     * extraction copied `app/Helpers/functions.php` but kept three of its
     * hundred-odd functions, so every page carrying a stylesheet or a script
     * was `Call to undefined function versionedAsset()`.
     *
     * ⚠️ VENDOR ONLY NOW. Vite has landed, and everything this application wrote
     * is built and fingerprinted by it. What is still here is the handful Vite
     * cannot express: UIkit's stylesheet, which has to be linked FIRST so that
     * it loses every tie to a rule of ours — a cascade order Rollup would own
     * if it bundled it — plus UIkit's script, Font Awesome and Tom Select,
     * which are already minified and already stable, so passing them through a
     * bundler would buy nothing and cost the `url()` rewriting.
     *
     * The version is the file's own mtime. That is enough for files that change
     * when a dependency is upgraded and at no other time; the build's own
     * content hashes answer the question for everything else.
     *
     * ⚠️ A MISSING FILE RETURNS THE BARE PATH rather than throwing. The caller
     * is a `<link>` or a `<script src>` in a layout, and a 404 on one stylesheet
     * is a page that looks wrong; an exception is a page that is not there at
     * all. The browser's own error is the better diagnostic. It is no diagnostic
     * at all for us, which is why EveryLinkedAssetExistsTest exists.
     *
     * @param string $path Public-relative path, e.g. the UIkit stylesheet under
     *                     assets/css. `@vite` is what serves everything else.
     * @return string The path, with `?v=` when the file could be read.
     */
    function versionedAsset(string $path): string
    {
        $full = public_path($path);

        if (!is_file($full)) {
            return $path;
        }

        $stamp = filemtime($full);

        return $stamp === false ? $path : $path . '?v=' . $stamp;
    }
}

if (!function_exists('googleFontStyle')) {
    /**
     * A `<style>` block loading the named faces from our own mirror.
     *
     * ⚠️ OUR MIRROR, NEVER GOOGLE'S CDN, and that is the whole reason this
     * exists rather than a `<link>`. A CDN font fetch hands the visitor's IP
     * address, User-Agent and Referer to Google before any consent has been
     * asked for — and on a page rendered inside somebody else's site, their
     * consent banner cannot reach the request at all. Files come from
     * `php artisan fonts:sync`.
     *
     * ⚠️ AND IT SWALLOWS EVERYTHING, deliberately. A font is decoration: a
     * missing manifest, an unknown family or an unreadable file costs the face
     * and the page still draws in the fallback stack the caller named. Throwing
     * would trade a typeface for a blank screen.
     *
     * ⚠️ THE MANIFEST HERE HOLDS TWO FAMILIES, not the eight the Sentient OS
     * one lists. An unknown family yields nothing rather than a rule pointing
     * at a file that was never mirrored — so the honest failure is a fallback
     * face, not a 404 per glyph.
     *
     * @param array<int, string>|string $params Google Fonts family specs.
     * @return string A complete <style> element, or '' when nothing resolved.
     */
    function googleFontStyle(array|string $params): string
    {
        try {
            return app(\App\Services\Fonts\GoogleFontManifest::class)->styleTag((array) $params);
        } catch (\Throwable) {
            return '';
        }
    }
}
