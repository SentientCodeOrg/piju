<?php

namespace Tests\Feature;

use App\Support\IconManifest;
use App\Support\Mark;
use GdImage;
use Tests\UnitTestCase;

/**
 * Every file that shows the mark is derived from `App\Support\Mark`, and this
 * is what makes that true rather than intended.
 *
 * ⚠️ THE VECTOR AND THE BITMAP CAN DISAGREE WITHOUT ANYTHING ERRORING. Change
 * a number in the class and forget `php scripts/build-icons.php`, and the tab
 * shows one icon while the home screen shows the last one for as long as
 * nobody adds the app to a phone. So this reads the SVGs back byte for byte,
 * and samples the PNGs at the places the shapes ought to be.
 *
 * @package Tests\Feature
 */
class IconsMatchTheMarkTest extends UnitTestCase
{
    /** Resampling from 4x moves an edge pixel by a few steps; a wrong colour moves it by a hundred. */
    private const TOLERANCE = 8;

    /** Places in the mark's 48-unit box. Those in `INKED` are the cat; the rest are ground. */
    private const PROBES = [
        'stem' => [13.76, 31.54],
        'rim' => [11.3, 31.54],
        'head' => [24.37, 14.01],
        'ear' => [17.97, 9.18],
        'tail' => [28.66, 31.98],
        'outside' => [10.34, 31.54],
        'counter' => [23.84, 22.77],
        'gap' => [18.84, 31.98],
        'notch' => [24.37, 9.18],
        'beside' => [3.5, 24.0],
    ];

    private const INKED = ['stem', 'rim', 'head', 'ear', 'tail'];

    /**
     * @param string $file
     * @return string
     */
    private function publicPath(string $file): string
    {
        return dirname(__DIR__, 2) . '/public/' . $file;
    }

    // -------------------------------------------------------------- the SVGs

    public function test_the_four_svgs_are_what_the_mark_draws(): void
    {
        $hint = 'is not what App\Support\Mark draws; run `php scripts/build-icons.php` and commit what it writes.';

        $this->assertSame(Mark::svg(), file_get_contents($this->publicPath('favicon.svg')), "public/favicon.svg {$hint}");
        $this->assertSame(Mark::svg(), file_get_contents($this->publicPath('assets/img/logo-square.svg')), "public/assets/img/logo-square.svg {$hint}");
        $this->assertSame(Mark::logoSvg(), file_get_contents($this->publicPath('assets/img/logo.svg')), "public/assets/img/logo.svg {$hint}");
        $this->assertSame(Mark::logoSvg(dark: true), file_get_contents($this->publicPath('assets/img/logo-dark.svg')), "public/assets/img/logo-dark.svg {$hint}");
    }

    /**
     * ⚠️ A `<` IN A COMMENT OR A STYLE BLOCK IS A PARSE ERROR in an SVG served
     * as XML, and the failure is a broken-image icon with no message. The prose
     * inside these files is long enough to get one wrong.
     *
     * @return void
     */
    public function test_each_svg_is_well_formed_xml(): void
    {
        foreach (['favicon.svg', 'assets/img/logo-square.svg', 'assets/img/logo.svg', 'assets/img/logo-dark.svg'] as $file) {
            $previous = libxml_use_internal_errors(true);
            $document = simplexml_load_string((string) file_get_contents($this->publicPath($file)));
            libxml_use_internal_errors($previous);

            $this->assertNotFalse($document, "public/{$file} does not parse as XML.");
        }
    }

    // ------------------------------------------------------------ the tokens

    /**
     * The class copies the theme's hexes because neither an `<img>` nor the
     * build script can read them. This is where a copy that drifted shows up.
     *
     * @return void
     */
    public function test_the_marks_hexes_are_the_theme_tokens(): void
    {
        $light = config('theme.light');
        $dark = config('theme.dark');

        $this->assertSame($light['line'], Mark::TILE, 'The light tile is theme.light.line.');
        $this->assertSame($light['ink'], Mark::INK, 'The light cat is theme.light.ink.');

        $this->assertSame($dark['surface'], Mark::TILE_DARK, 'The dark tile is theme.dark.surface.');
        $this->assertSame($dark['ink'], Mark::INK_DARK, 'The dark cat is theme.dark.ink.');
    }

    // ----------------------------------------------------------- the rasters

    /**
     * The 512 is the largest, so an edge is furthest from every sample point.
     * The stem, the head, an ear and the tail are ink; the counter, the notch
     * between the ears, the tile beside the mark and the gap under the bowl are
     * not — that gap is what keeps the shape a P. `rim` and `outside` sit either
     * side of the stem's left edge, which pins the scale.
     *
     * @return void
     */
    public function test_the_rasters_were_built_from_this_path(): void
    {
        $this->assertCat(imagecreatefrompng($this->publicPath('icon-512.png')), $this->probes(512), Mark::INK, Mark::TILE, 'icon-512.png');
    }

    /**
     * The apple-touch-icon is a square file — iOS draws the corners — so its
     * corner pixel is the tile, in the tile's colour, and nothing else.
     *
     * @return void
     */
    public function test_the_square_icon_is_tile_to_its_corners(): void
    {
        $image = imagecreatefrompng($this->publicPath('apple-touch-icon.png'));

        $this->assertPixel($image, 0, 0, Mark::TILE, 'the top-left corner');
        $this->assertPixel($image, 179, 179, Mark::TILE, 'the bottom-right corner');
    }

    /**
     * ⚠️ ANDROID KEEPS ONLY THE MIDDLE 80% OF A MASKABLE ICON, a circle of 40%
     * of the side. The end of the cat's stem reaches past it, so the icon is
     * pulled in. This checks the arithmetic the script's comment
     * claims, at whatever scale the script declares, and that the file was
     * drawn at that scale.
     *
     * @return void
     */
    public function test_the_maskable_icon_keeps_the_mark_inside_the_safe_zone(): void
    {
        $scale = $this->maskableScale();

        $this->assertLessThan(0.4 * Mark::BOX, Mark::reach() * $scale, 'The mark reaches outside the circle Android keeps.');

        $image = imagecreatefrompng($this->publicPath('icon-maskable-512.png'));

        $at = $this->probes(512, $scale);
        $this->assertCat($image, $at, Mark::INK, Mark::TILE, 'the maskable icon');
        $this->assertPixel($image, 0, 0, Mark::TILE, 'the corner of the maskable icon, which is full bleed');
    }

    // ---------------------------------------------------------- the manifest

    /**
     * ⚠️ THE MANIFEST IS SOMETHING THE SCRIPT WRITES NOW, so it is read back
     * like every other file here. `php scripts/build-icons.php` stamps each
     * `icons[*].src` with a hash of the PNG it just drew, because Cloudflare
     * caches `public/` for four hours per host and a bare path let
     * `web.piju.app` serve the PREVIOUS home-screen icon after the deploy on
     * 2026-09-05 — and an installed home screen re-reads that path only when
     * the manifest itself changes.
     *
     * Rendering is idempotent: the version is the file's bytes and the path is
     * re-read with `parse_url()`, so an already-stamped manifest renders to
     * itself. A difference here means an icon was redrawn without rerunning the
     * script, or the manifest was edited by hand and not put back through it.
     *
     * @return void
     */
    public function test_the_manifest_is_what_the_build_script_writes(): void
    {
        $public = dirname(__DIR__, 2) . '/public';

        $this->assertSame(
            IconManifest::rendered($public),
            (string) file_get_contents($public . '/site.webmanifest'),
            'public/site.webmanifest is not what `php scripts/build-icons.php` writes; '
            . 'run it and commit what it writes.'
        );
    }

    /**
     * ⚠️ AND EVERY ICON THE SCRIPT DRAWS HAS TO BE NAMED THERE, or the one it
     * forgot keeps whatever version it was last given — which is the failure
     * this whole stamp exists to stop, wearing the manifest's clothes.
     *
     * @return void
     */
    public function test_the_manifest_names_every_icon_the_script_draws(): void
    {
        $manifest = json_decode(
            (string) file_get_contents(dirname(__DIR__, 2) . '/public/site.webmanifest'),
            true
        );

        $named = array_map(
            static fn (array $icon): string => (string) parse_url($icon['src'], PHP_URL_PATH),
            $manifest['icons']
        );

        foreach (['/icon-192.png', '/icon-512.png', '/icon-maskable-512.png'] as $icon) {
            $this->assertContains($icon, $named, "site.webmanifest no longer names {$icon}.");
        }
    }

    // ------------------------------------------------------------ the phone

    /**
     * @param string $file
     * @return string
     */
    private function mobilePath(string $file): string
    {
        return dirname(__DIR__, 2) . '/apps/mobile/assets/' . $file;
    }

    /**
     * ⚠️ NOTHING REQUESTS THESE FILES, so nothing noticed when they stopped
     * being the mark. `apps/mobile/assets/` held the pre-board icon from the
     * import until 2026-09-21, and an app icon is compiled into a build: the
     * first person to see it is a tester holding a phone.
     *
     * @return void
     */
    public function test_the_phones_icon_is_the_same_mark(): void
    {
        $image = imagecreatefrompng($this->mobilePath('icon.png'));
        $at = $this->probes(1024);

        $this->assertCat($image, $at, Mark::INK, Mark::TILE, 'apps/mobile/assets/icon.png');
        $this->assertPixel($image, 0, 0, Mark::TILE, 'the top-left corner');
        $this->assertPixel($image, 1023, 1023, Mark::TILE, 'the bottom-right corner');
    }

    /**
     * ⚠️ AN ALPHA CHANNEL FAILS THE UPLOAD, not the build — App Store Connect
     * refuses the binary after everything else has succeeded. PNG colour type
     * 6 is truecolour with alpha; 2 is truecolour without.
     *
     * @return void
     */
    public function test_the_phones_icon_carries_no_alpha_channel(): void
    {
        $bytes = (string) file_get_contents($this->mobilePath('icon.png'));

        $this->assertSame(
            2,
            ord($bytes[25]),
            'apps/mobile/assets/icon.png has an alpha channel, which App Store Connect rejects.'
        );
    }

    /**
     * Android composes three files and reads the alpha of two of them. The
     * background is flat, the foreground is the mark on transparency, and
     * both lose their corners to whatever shape the launcher masks with.
     *
     * @return void
     */
    public function test_the_android_layers_are_a_flat_tile_and_a_mark_in_the_safe_zone(): void
    {
        $background = imagecreatefrompng($this->mobilePath('android-icon-background.png'));

        $this->assertPixel($background, 0, 0, Mark::TILE, 'the corner of the Android background layer');
        $this->assertPixel($background, 512, 512, Mark::TILE, 'the middle of the Android background layer');

        $unit = 1024 / Mark::BOX;
        $mid = 1024 / 2;
        $scale = $this->mobileSafeScale();
        $at = static fn (float $v): float => $mid + ($v * $unit - $mid) * $scale;

        foreach (['android-icon-foreground.png', 'android-icon-monochrome.png'] as $file) {
            $image = imagecreatefrompng($this->mobilePath($file));

            $this->assertSame(
                127,
                (imagecolorat($image, 0, 0) >> 24) & 0x7F,
                "apps/mobile/assets/{$file} is not transparent in the corner the launcher masks away."
            );
        }

        $this->assertPixel(
            imagecreatefrompng($this->mobilePath('android-icon-foreground.png')),
            $at(self::PROBES['stem'][0]),
            $at(self::PROBES['stem'][1]),
            Mark::INK,
            'the stem on the Android foreground layer'
        );
    }

    /**
     * The scale `scripts/build-icons.php` gives the Android layers, read from
     * the script rather than repeated, like the maskable icon's.
     *
     * @return float
     */
    private function mobileSafeScale(): float
    {
        $script = (string) file_get_contents(dirname(__DIR__, 2) . '/scripts/build-icons.php');

        $this->assertMatchesRegularExpression(
            '/const MOBILE_SAFE = ([0-9]+) \/ ([0-9]+);/',
            $script,
            'scripts/build-icons.php no longer declares MOBILE_SAFE the way this test reads it.'
        );

        preg_match('/const MOBILE_SAFE = ([0-9]+) \/ ([0-9]+);/', $script, $m);

        return (float) $m[1] / (float) $m[2];
    }

    // ---------------------------------------------------------------- helpers

    /**
     * The scale `scripts/build-icons.php` applies to the maskable icon, read
     * from the script rather than repeated, so the two cannot disagree.
     *
     * @return float
     */
    private function maskableScale(): float
    {
        $script = (string) file_get_contents(dirname(__DIR__, 2) . '/scripts/build-icons.php');

        $this->assertMatchesRegularExpression(
            "/'icon-maskable-512\\.png' => \\[512, false, ([0-9.]+)\\]/",
            $script,
            'scripts/build-icons.php no longer declares the maskable icon the way this test reads it.'
        );

        preg_match("/'icon-maskable-512\\.png' => \\[512, false, ([0-9.]+)\\]/", $script, $m);

        return (float) $m[1];
    }

    /**
     * @param GdImage $image
     * @param float $x
     * @param float $y
     * @param string $hex
     * @param string $what
     * @return void
     */
    private function assertPixel(GdImage $image, float $x, float $y, string $hex, string $what): void
    {
        $rgb = imagecolorat($image, (int) round($x), (int) round($y));
        $got = [($rgb >> 16) & 0xFF, ($rgb >> 8) & 0xFF, $rgb & 0xFF];

        sscanf($hex, '#%02x%02x%02x', $r, $g, $b);

        foreach ([$r, $g, $b] as $i => $want) {
            $this->assertEqualsWithDelta(
                $want,
                $got[$i],
                self::TOLERANCE,
                sprintf('%s should be %s and is #%02x%02x%02x; run `php scripts/build-icons.php`.', ucfirst($what), $hex, ...$got)
            );
        }
    }

    // ------------------------------------------------------- the tray glyph

    /**
     * ⚠️ "PURE BLACK + ALPHA ONLY" IS THE macOS/Windows TRAY CONTRACT: the
     * shell tints the glyph itself, so any hue baked into the PNG fights
     * whatever tint the OS applies. Every visible pixel's RGB must be exactly
     * black; only alpha may vary.
     *
     * @return void
     */
    public function test_the_tray_template_is_44_and_black_plus_alpha_only(): void
    {
        $image = imagecreatefrompng($this->publicPath('tray-template.png'));

        $this->assertSame(44, imagesx($image));
        $this->assertSame(44, imagesy($image));

        for ($x = 0; $x < 44; $x += 2) {
            for ($y = 0; $y < 44; $y += 2) {
                $rgba = imagecolorat($image, $x, $y);
                $alpha = ($rgba >> 24) & 0x7F;

                if ($alpha === 127) {
                    continue; // Fully transparent: no colour to check.
                }

                $this->assertSame(
                    0,
                    $rgba & 0xFFFFFF,
                    "tray-template.png has a non-black, non-transparent pixel at ({$x}, {$y})."
                );
            }
        }
    }

    /**
     * A `.ico`'s own header states how many images it packs and each one's
     * square size — read back the same way `writeIco()` in the build script
     * writes it, rather than decoding the pixel data this test does not need.
     *
     * @param string $file
     * @return void
     */
    private function assertIcoSizes(string $file, array $sizes): void
    {
        $bytes = (string) file_get_contents($this->publicPath($file));
        $count = unpack('v3', substr($bytes, 0, 6))[3] ?? 0;

        $this->assertSame(count($sizes), $count, "public/{$file} does not pack " . count($sizes) . ' images.');

        $got = [];

        for ($i = 0; $i < $count; $i++) {
            $entry = unpack('Cw/Ch', substr($bytes, 6 + $i * 16, 2));
            $got[] = $entry['w'];
        }

        $this->assertSame($sizes, $got, "public/{$file} does not pack the sizes " . implode(', ', $sizes) . '.');
    }

    public function test_the_tray_icos_pack_16_20_24_32(): void
    {
        $this->assertIcoSizes('tray.ico', [16, 20, 24, 32]);
        $this->assertIcoSizes('tray-dark.ico', [16, 20, 24, 32]);
    }

    // --------------------------------------------------- the app-icon variants

    /**
     * @return void
     */
    public function test_the_app_icon_variants_are_1024_full_colour(): void
    {
        foreach (['default', 'dark', 'mono'] as $variant) {
            $image = imagecreatefrompng($this->publicPath("app-icon-{$variant}-1024.png"));

            $this->assertSame(1024, imagesx($image), "app-icon-{$variant}-1024.png is not 1024 wide.");
            $this->assertSame(1024, imagesy($image), "app-icon-{$variant}-1024.png is not 1024 tall.");
        }

        $unit = 1024 / Mark::BOX;
        [$x, $y] = self::PROBES['stem'];

        foreach (['default' => Mark::INK, 'dark' => Mark::INK_DARK, 'mono' => Mark::PAPER] as $variant => $ink) {
            $this->assertPixel(
                imagecreatefrompng($this->publicPath("app-icon-{$variant}-1024.png")),
                $x * $unit,
                $y * $unit,
                $ink,
                "the {$variant} variant's cat"
            );
        }

        // Mono: the tile beside the mark is `ink` — it is the negative, and
        // the whole point of the variant is that it is not the default's tile.
        $this->assertPixel(
            imagecreatefrompng($this->publicPath('app-icon-mono-1024.png')),
            3.5 * $unit,
            Mark::BOX / 2 * $unit,
            Mark::INK,
            'the mono variant\'s ground'
        );
    }

    // ------------------------------------------------------- the phone icons

    /**
     * @param string $variant
     * @param string $file
     * @return string
     */
    private function mobileIconPath(string $variant, string $file): string
    {
        return dirname(__DIR__, 2) . "/apps/mobile/assets/icons/{$variant}/{$file}";
    }

    /**
     * ⚠️ App Store Connect rejects an alpha channel on an iOS icon upload —
     * same reason `apps/mobile/assets/icon.png` is flattened. Colour type 2
     * is truecolour with no alpha; 6 carries one.
     *
     * @return void
     */
    public function test_each_variants_ios_icon_is_1024_opaque(): void
    {
        foreach (['default', 'mono'] as $variant) {
            $path = $this->mobileIconPath($variant, 'ios-1024.png');
            $bytes = (string) file_get_contents($path);

            $this->assertNotSame('', $bytes, "apps/mobile/assets/icons/{$variant}/ios-1024.png is missing.");

            [$width, $height] = getimagesize($path);
            $this->assertSame(1024, $width);
            $this->assertSame(1024, $height);
            $this->assertSame(2, ord($bytes[25]), "apps/mobile/assets/icons/{$variant}/ios-1024.png carries an alpha channel.");
        }
    }

    /**
     * The tinted appearance is greyscale — iOS applies its own single hue on
     * top, so any saturation left in the file is a second opinion about the
     * colour fighting the system's.
     *
     * @return void
     */
    public function test_each_variants_ios_tinted_icon_is_greyscale(): void
    {
        foreach (['default', 'mono'] as $variant) {
            $image = imagecreatefrompng($this->mobileIconPath($variant, 'ios-tinted-1024.png'));

            $this->assertSame(1024, imagesx($image));

            $rgba = imagecolorat($image, ...$this->probes(1024)['stem']);

            $r = ($rgba >> 16) & 0xFF;
            $g = ($rgba >> 8) & 0xFF;
            $b = $rgba & 0xFF;

            $this->assertTrue(
                abs($r - $g) <= 1 && abs($g - $b) <= 1,
                "apps/mobile/assets/icons/{$variant}/ios-tinted-1024.png still carries colour (#%02x%02x%02x) on the cat."
            );
        }
    }

    /**
     * ⚠️ ANDROID'S SAFE ZONE IS A 264px CIRCLE, NOT A SQUARE. Launchers mask to
     * a circle or a squircle, so any visible pixel farther than 132px from the
     * centre can be cut — the Pixel cropped the board's corners when this test
     * only checked the canvas corners, which a board filling the 264 SQUARE
     * passed. Every non-transparent pixel of both layers must sit inside it.
     *
     * @return void
     */
    public function test_each_variants_android_layers_stay_inside_the_264_circle(): void
    {
        foreach (['default', 'mono'] as $variant) {
            foreach (['android-fg-432.png', 'android-mono-432.png'] as $file) {
                $image = imagecreatefrompng($this->mobileIconPath($variant, $file));

                $this->assertSame(432, imagesx($image));
                $this->assertSame(432, imagesy($image));

                $farthest = 0.0;

                for ($y = 0; $y < 432; $y++) {
                    for ($x = 0; $x < 432; $x++) {
                        if ((((imagecolorat($image, $x, $y) >> 24) & 0x7F)) < 127) {
                            $farthest = max($farthest, hypot($x + 0.5 - 216, $y + 0.5 - 216));
                        }
                    }
                }

                $this->assertLessThanOrEqual(
                    132.0,
                    $farthest,
                    "apps/mobile/assets/icons/{$variant}/{$file} draws {$farthest}px from the centre; Android's safe circle is 132."
                );
            }
        }
    }

    /**
     * @return void
     */
    public function test_each_variants_android_monochrome_is_432_alpha_only(): void
    {
        foreach (['default', 'mono'] as $variant) {
            $image = imagecreatefrompng($this->mobileIconPath($variant, 'android-mono-432.png'));

            $this->assertSame(432, imagesx($image));

            $alpha = (imagecolorat($image, 0, 0) >> 24) & 0x7F;
            $this->assertSame(127, $alpha, "apps/mobile/assets/icons/{$variant}/android-mono-432.png is not transparent in the corner the launcher masks away.");
        }
    }

    /**
     * @return void
     */
    public function test_each_variants_background_json_names_its_adaptive_colour(): void
    {
        $expected = ['default' => Mark::TILE, 'mono' => Mark::INK];

        foreach ($expected as $variant => $hex) {
            $path = $this->mobileIconPath($variant, 'background.json');
            $decoded = json_decode((string) file_get_contents($path), true);

            $this->assertIsArray($decoded, "apps/mobile/assets/icons/{$variant}/background.json is not valid JSON.");
            $this->assertSame($hex, $decoded['background'] ?? null, "apps/mobile/assets/icons/{$variant}/background.json does not name {$hex}.");
        }
    }

    // ------------------------------------------- the mono and alpha-only cuts

    /**
     * The places of `PROBES` in a canvas of `$size` with the mark scaled by
     * `$scale` about the middle, the way the build script scales it.
     *
     * @param int $size
     * @param float $scale
     * @return array<string, array{0: int, 1: int}>
     */
    private function probes(int $size, float $scale = 1.0): array
    {
        $unit = $size / Mark::BOX;
        $mid = $size / 2;
        $at = static fn (float $v): int => (int) round($mid + ($v * $unit - $mid) * $scale);

        return array_map(static fn (array $p): array => [$at($p[0]), $at($p[1])], self::PROBES);
    }

    /**
     * @param GdImage $image
     * @param array<string, array{0: int, 1: int}> $at
     * @param string $ink
     * @param string $ground
     * @param string $name
     * @return void
     */
    private function assertCat(GdImage $image, array $at, string $ink, string $ground, string $name): void
    {
        foreach (self::INKED as $probe) {
            $this->assertPoint($image, $at[$probe], $ink, "{$name}, the {$probe}");
        }

        foreach (array_diff(array_keys($at), self::INKED) as $probe) {
            $this->assertPoint($image, $at[$probe], $ground, "{$name}, the {$probe}");
        }
    }

    /**
     * @param GdImage $image
     * @param array{0: int, 1: int} $point
     * @param string $hex
     * @param string $what
     * @return void
     */
    private function assertPoint(GdImage $image, array $point, string $hex, string $what): void
    {
        $this->assertPixel($image, $point[0], $point[1], $hex, $what);
    }

    /**
     * GD's alpha at a point: 0 is opaque, 127 is clear.
     *
     * @param GdImage $image
     * @param array{0: int, 1: int} $point
     * @return int
     */
    private function alphaAt(GdImage $image, array $point): int
    {
        return (imagecolorat($image, $point[0], $point[1]) >> 24) & 0x7F;
    }

    /**
     * `app-icon-mono-1024.png` and the phone's mono icon are the NEGATIVE: an
     * ink tile and a paper cat.
     *
     * ⚠️ AND IT IS NOT THE INK CAT ON PAPER, which nobody could tell from the
     * default. The phone's dev build wears mono so that it does not look like
     * the release beside it; this is the assertion that keeps that true.
     *
     * @return void
     */
    public function test_the_mono_icons_are_a_paper_cat_on_ink(): void
    {
        $files = [
            'public/app-icon-mono-1024.png' => $this->publicPath('app-icon-mono-1024.png'),
            'icons/mono/ios-1024.png' => $this->mobileIconPath('mono', 'ios-1024.png'),
        ];

        foreach ($files as $name => $path) {
            $this->assertCat(imagecreatefrompng($path), $this->probes(1024), Mark::PAPER, Mark::INK, $name);
        }
    }

    /**
     * ⚠️ A TINTED iOS ICON IS LAID ON THE SYSTEM'S OWN DARK GROUND, so the cat
     * is drawn LIGHT. Ink there is dark on dark and the icon is a blank tile.
     *
     * @return void
     */
    public function test_each_variants_ios_tinted_icon_is_a_light_cat_on_alpha(): void
    {
        $at = $this->probes(1024);

        foreach (['default', 'mono'] as $variant) {
            $name = "apps/mobile/assets/icons/{$variant}/ios-tinted-1024.png";
            $image = imagecreatefrompng($this->mobileIconPath($variant, 'ios-tinted-1024.png'));

            $this->assertAlphaCat($image, $at, $name);
            $this->assertGreaterThan(200, imagecolorat($image, ...$at['stem']) & 0xFF, "{$name} draws the cat dark; iOS lays it on a dark ground.");
        }
    }

    /**
     * ⚠️ THE FILES A PHONE ACTUALLY SHIPS WERE THE ONES NOBODY READ. The
     * release's Android foreground was checked only for staying inside the
     * safe circle, which an empty file does, and its dark iOS icon was never
     * opened at all — `with-app-icons.js` falls back to the light one without
     * a word if it is missing.
     *
     * @return void
     */
    public function test_the_release_phone_icons_are_the_mark(): void
    {
        $foreground = imagecreatefrompng($this->mobileIconPath('default', 'android-fg-432.png'));
        $at = $this->probes(432, $this->androidScale());

        $this->assertAlphaCat($foreground, $at, 'default/android-fg-432.png');
        $this->assertPoint($foreground, $at['stem'], Mark::INK, 'default/android-fg-432.png, the stem');

        $dark = imagecreatefrompng($this->mobileIconPath('default', 'ios-dark-1024.png'));
        $at = $this->probes(1024);

        // Transparent ground: iOS supplies it.
        $this->assertAlphaCat($dark, $at, 'default/ios-dark-1024.png');
        $this->assertPoint($dark, $at['stem'], Mark::INK_DARK, 'default/ios-dark-1024.png, the stem');
    }

    /**
     * ⚠️ MONO HAS TO STAY UNLIKE THE DEFAULT IN BOTH APPEARANCES, because the
     * phone's dev build wears it to be told apart from the release. In Light
     * that is the ink tile; in Dark the default is itself a light cat on a dark
     * ground, so mono's dark twin is a PAPER tile with an ink cat.
     *
     * @return void
     */
    public function test_monos_dark_twin_is_a_paper_tile(): void
    {
        $image = imagecreatefrompng($this->mobileIconPath('mono', 'ios-dark-1024.png'));

        $this->assertCat($image, $this->probes(1024), Mark::INK, Mark::PAPER, 'mono/ios-dark-1024.png');

        $plugin = (string) file_get_contents(dirname(__DIR__, 2) . '/apps/mobile/plugins/with-dev-icon.js');

        $this->assertStringContainsString("dark: rel(path.join(ICON_DIR, 'ios-dark-1024.png'))", $plugin, 'The dev build no longer wears mono\'s dark twin in Dark appearance.');
    }

    /**
     * `android-mono-432.png` in both variants, and mono's own foreground: only
     * the alpha survives a themed icon, so the cat IS the alpha.
     *
     * @return void
     */
    public function test_the_android_alpha_layers_are_the_cat(): void
    {
        $at = $this->probes(432, $this->androidScale());

        foreach ([['default', 'android-mono-432.png'], ['mono', 'android-mono-432.png'], ['mono', 'android-fg-432.png']] as [$variant, $file]) {
            $this->assertAlphaCat(imagecreatefrompng($this->mobileIconPath($variant, $file)), $at, "apps/mobile/assets/icons/{$variant}/{$file}");
        }
    }

    /**
     * The tray glyph, read at the script's own scale, recomputed the way it
     * computes it: the cat standing 36px in 44.
     *
     * @return void
     */
    public function test_the_tray_glyph_is_the_cat(): void
    {
        $at = $this->probes(44, (36 / 44) / (Mark::HEIGHT / Mark::BOX));

        // The two either side of the stem's edge are under a pixel apart here.
        unset($at['rim'], $at['outside']);

        $this->assertAlphaCat(imagecreatefrompng($this->publicPath('tray-template.png')), $at, 'tray-template.png');
    }

    /**
     * The scale the script gives the per-variant Android layers: the mark's
     * reach brought to 124px of the 132 the safe circle allows.
     *
     * @return float
     */
    private function androidScale(): float
    {
        return (124 / 216) / (Mark::reach() / (Mark::BOX / 2));
    }

    /**
     * Opaque where the cat is, transparent where the ground is.
     *
     * @param GdImage $image
     * @param array<string, array{0: int, 1: int}> $at
     * @param string $name
     * @return void
     */
    private function assertAlphaCat(GdImage $image, array $at, string $name): void
    {
        foreach ($at as $probe => $point) {
            $this->assertSame(in_array($probe, self::INKED, true) ? 0 : 127, $this->alphaAt($image, $point), "{$name}, the {$probe}");
        }
    }
}
