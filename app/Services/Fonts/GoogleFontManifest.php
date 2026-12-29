<?php

namespace App\Services\Fonts;

/**
 * Emits @font-face CSS for the locally mirrored Google Fonts, replacing the
 * css2 stylesheet <link> tags this application used to render.
 *
 * WHY: a stylesheet or font fetched from Google's CDN hands the visitor's IP address,
 * User-Agent and Referer to Google before any consent exists. That is the transfer
 * LG München I (Az. 3 O 17493/20) found unlawful, on the reasoning that self-hosting
 * removes the need for it. Our embeds are the sharpest case — they render inside an
 * iframe on a customer's site, where the customer's consent banner cannot reach our
 * outbound requests and the customer carries the controller obligation.
 *
 * The files and manifest are produced by `php artisan fonts:sync` and committed to the
 * repository; see that command for why they are not fetched at deploy time.
 *
 * URLs emitted here are deliberately ROOT-RELATIVE. Every surface that renders this CSS
 * is served by this application — including embed iframes, whose src points at us — so a
 * relative URL always resolves to the same origin as the document. That sidesteps CORS
 * entirely: @font-face is a CORS-governed fetch, and an absolute APP_URL would turn every
 * vanity-host page (nl.example.org, donate.example.org, a link-in-bio domain) into a
 * cross-origin font request needing an Access-Control-Allow-Origin header to work at all.
 * Absolute URLs are opt-in via $baseUrl, for the one context that cannot use relative
 * ones: newsletter email HTML, which is rendered inside someone else's mail client.
 */
class GoogleFontManifest
{
    /** Web path (and, under public/, the directory) holding the mirror. */
    public const PUBLIC_DIR = '/assets/fonts/google';

    /** Manifest filename inside PUBLIC_DIR. */
    public const MANIFEST_FILE = 'manifest.json';

    /** Stylesheet inside PUBLIC_DIR declaring every mirrored face, for callers that
     *  cannot know in advance which font they will need (the newsletter editor). */
    public const COMBINED_FILE = 'all.css';

    /** @var array<string, list<array<string, string>>>|null */
    private ?array $manifest = null;

    public function __construct(
        private string $publicPath,
        private string $appUrl = '',
    ) {}

    /**
     * Read the manifest from the default location, for callers with no container.
     *
     * Builds a fresh instance each call, so the per-instance cache does not apply —
     * read once and keep the array rather than calling this in a loop.
     *
     * @return array<string, list<array<string, string>>>
     */
    public static function read(?string $publicPath = null): array
    {
        $publicPath ??= public_path();

        return (new self($publicPath))->all();
    }

    /**
     * An instance backed by an in-memory manifest instead of the file on disk.
     *
     * Lets `fonts:sync` render the combined stylesheet from the manifest it just built,
     * and `--check` render it from the manifest it just read, without either going back
     * to disk — so the two can be compared byte for byte.
     *
     * @param array<string, list<array<string, string>>> $manifest
     */
    public static function fromArray(array $manifest, string $appUrl = ''): self
    {
        $instance = new self('', $appUrl);
        $instance->manifest = $manifest;

        return $instance;
    }

    /**
     * Every mirrored parameter set, keyed by its css2 `family=` parameter.
     *
     * @return array<string, list<array<string, string>>>
     */
    public function all(): array
    {
        if ($this->manifest !== null) {
            return $this->manifest;
        }

        $path = rtrim($this->publicPath, '/') . self::PUBLIC_DIR . '/' . self::MANIFEST_FILE;
        if (!is_file($path)) {
            return $this->manifest = [];
        }

        $decoded = json_decode((string) file_get_contents($path), true);

        return $this->manifest = is_array($decoded) ? $decoded : [];
    }

    /**
     * Whether a given css2 parameter has been mirrored.
     */
    public function has(string $param): bool
    {
        return isset($this->all()[$param]);
    }

    /**
     * Build the @font-face rules for the given css2 parameters, without a <style> wrapper.
     *
     * A parameter with no mirrored faces contributes nothing, so the page falls through to
     * the generic family in its font stack. It must never fall back to Google — a silent
     * reintroduction of the transfer this class exists to remove is worse than a font that
     * renders in Helvetica.
     *
     * @param list<string> $params css2 `family=` parameters, e.g. ['Inter:wght@400;500;600;700']
     * @param bool $absolute Emit absolute URLs (newsletter email only — see class docblock)
     */
    public function css(array $params, bool $absolute = false): string
    {
        $manifest = $this->all();
        $css = '';
        $seen = [];

        foreach ($params as $param) {
            foreach ($manifest[$param] ?? [] as $face) {
                $file = $this->safeFile((string) ($face['file'] ?? ''));
                $family = $this->safeFamily((string) ($face['family'] ?? ''));
                if ($file === '' || $family === '') {
                    continue;
                }

                // Overlapping parameters (Inter 300..700 and Inter 400..700) repeat faces;
                // emit each one once per document. The key must carry weight, style and
                // subset, NOT just the filename: Google serves variable families as one
                // file referenced by several @font-face blocks that differ only in
                // font-weight, so deduplicating on the file would keep weight 400 alone
                // and leave every bold run to be synthesised by the browser.
                $key = implode('|', [
                    $family,
                    $face['style'] ?? '',
                    $face['weight'] ?? '',
                    $face['subset'] ?? '',
                    $file,
                ]);
                if (isset($seen[$key])) {
                    continue;
                }
                $seen[$key] = true;

                $css .= $this->rule($face, $family, $file, $absolute);
            }
        }

        return $css;
    }

    /**
     * Build a complete <style> element, or an empty string when nothing is mirrored.
     *
     * Drop-in replacement for the <link> tags previously emitted into <head>.
     *
     * @param list<string> $params css2 `family=` parameters
     * @param bool $absolute Emit absolute URLs (newsletter email only)
     */
    public function styleTag(array $params, bool $absolute = false): string
    {
        $css = $this->css($params, $absolute);

        // data-fonts marks the block so a layout can be checked for emitting fonts
        // exactly once. It replaces the `family=` URL fragment that duplicate-include
        // guards used to count, which no longer exists anywhere.
        return $css === '' ? '' : "<style data-fonts=\"google\">\n" . $css . "</style>\n";
    }

    /**
     * Render one @font-face rule.
     *
     * @param array<string, string> $face
     */
    private function rule(array $face, string $family, string $file, bool $absolute): string
    {
        $url = self::PUBLIC_DIR . '/files/' . $file;
        if ($absolute && $this->appUrl !== '') {
            $url = rtrim($this->appUrl, '/') . $url;
        }

        $style = (string) ($face['style'] ?? 'normal');
        if (!in_array($style, ['normal', 'italic', 'oblique'], true)) {
            $style = 'normal';
        }

        $rule = "@font-face {\n";
        $rule .= "  font-family: '" . $family . "';\n";
        $rule .= "  font-style: " . $style . ";\n";
        $rule .= "  font-weight: " . $this->safeNumeric((string) ($face['weight'] ?? '400'), '400') . ";\n";

        $stretch = $this->safeNumeric((string) ($face['stretch'] ?? ''), '');
        if ($stretch !== '') {
            $rule .= "  font-stretch: " . $stretch . ";\n";
        }

        // font-display: swap matches what we asked Google for, and keeps text visible
        // during the (now same-origin, so much shorter) font fetch.
        $rule .= "  font-display: swap;\n";
        $rule .= "  src: url('" . $url . "') format('woff2');\n";

        $range = $this->safeUnicodeRange((string) ($face['unicodeRange'] ?? ''));
        if ($range !== '') {
            $rule .= "  unicode-range: " . $range . ";\n";
        }

        return $rule . "}\n";
    }

    /**
     * Constrain a family name to what can safely sit inside a single-quoted CSS string.
     */
    private function safeFamily(string $family): string
    {
        return trim(preg_replace('/[^A-Za-z0-9 _-]/', '', $family) ?? '');
    }

    /**
     * Constrain a filename to a bare basename in our own directory.
     */
    private function safeFile(string $file): string
    {
        $file = basename($file);

        return preg_match('/^[A-Za-z0-9._-]+\.woff2$/', $file) === 1 ? $file : '';
    }

    /**
     * Allow a single value or a variable-font range ("400" or "400 700").
     */
    private function safeNumeric(string $value, string $fallback): string
    {
        $value = trim($value);
        if ($value === '') {
            return $fallback;
        }

        return preg_match('/^[0-9]{1,4}(?:%|)(?: [0-9]{1,4}(?:%|))?$/', $value) === 1 ? $value : $fallback;
    }

    /**
     * Allow only the codepoint syntax a unicode-range descriptor can contain.
     */
    private function safeUnicodeRange(string $range): string
    {
        $range = trim($range);

        return preg_match('/^U\+[0-9A-Fa-f?]+(?:-[0-9A-Fa-f]+)?(?:\s*,\s*U\+[0-9A-Fa-f?]+(?:-[0-9A-Fa-f]+)?)*$/', $range) === 1
            ? $range
            : '';
    }
}
