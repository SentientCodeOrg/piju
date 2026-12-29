<?php

/**
 * Every icon file, drawn from `App\Support\Mark`: three SVGs, four PNGs and
 * the .ico — and `site.webmanifest`, whose icon paths it stamps with a hash of
 * each file it just wrote.
 *
 * ⚠️ IT EXISTS BECAUSE SVG IS NOT ENOUGH FOR A HOME SCREEN. `<link rel="icon">`
 * takes an SVG in every modern browser, so the tab icon was fine — but iOS has
 * never supported SVG for `apple-touch-icon`, and a web app manifest's `icons`
 * are expected to be raster at declared sizes. Add to Home Screen therefore got
 * a SCREENSHOT OF THE PAGE.
 *
 * ⚠️ AND IT IS A SCRIPT RATHER THAN FILES SOMEBODY EXPORTED ONCE. The mark has
 * changed three times already — a tick became a board on 2026-09-05, the board
 * five dots on 2026-10-03 and the dots a cat-P on 2026-12-29 — and eight files in
 * `public/` with no way back to their source is how an icon set comes to
 * disagree with the logo beside it. The numbers live in ONE class, the SVGs
 * are written from it as well as the rasters, and `IconsMatchTheMarkTest`
 * reads every file back. Run this and commit what it writes:
 *
 *     php scripts/build-icons.php
 *
 * ⚠️ NO IMAGE LIBRARY BEYOND GD, deliberately. librsvg, ImageMagick and sharp
 * are each a dependency this repository would carry for a handful of files
 * that change once a year; GD is already in the container. The cost is that
 * the shape is drawn twice — as an SVG path by the class, as a GD polygon here —
 * from the same path, which is what the test is for.
 *
 * @package scripts
 */

require __DIR__ . '/../vendor/autoload.php';

use App\Support\IconManifest;
use App\Support\Mark;

/**
 * ⚠️ EVERYTHING IS DRAWN AT 4x AND RESAMPLED DOWN. GD antialiases lines and
 * nothing else — `imagefilledellipse` and every rounded corner come out with a
 * hard staircase edge at final size. Supersampling is what makes a 180px icon
 * look drawn rather than plotted.
 */
const SUPERSAMPLE = 4;

/**
 * Android promises only the middle 72 of an adaptive icon's 108 units; a
 * circular mask keeps the circle inscribed in that. The mark sits inside it.
 */
const MOBILE_SAFE = 72 / 108;

/**
 * @param int $size Final pixel size.
 * @param bool $rounded Draw the SVG's rounded corners.
 * @param float $scale Shrink the mark toward the centre; the tile stays full bleed.
 * @return GdImage
 */
function drawIcon(int $size, bool $rounded, float $scale = 1.0): GdImage
{
    $big = $size * SUPERSAMPLE;
    $canvas = imagecreatetruecolor($big, $big);

    imagealphablending($canvas, false);
    imagesavealpha($canvas, true);
    imagefill($canvas, 0, 0, imagecolorallocatealpha($canvas, 0, 0, 0, 127));
    imagealphablending($canvas, true);

    $unit = $big / Mark::BOX;

    if ($rounded) {
        roundedBox($canvas, 0, 0, $big, $big, Mark::RADIUS * $unit, rgb($canvas, Mark::TILE));
    } else {
        // ⚠️ SQUARE, AND THAT IS RIGHT FOR iOS. Home Screen applies its own
        // mask, so an icon with corners of its own ends up a rounded rectangle
        // inside a rounded rectangle.
        imagefilledrectangle($canvas, 0, 0, $big - 1, $big - 1, rgb($canvas, Mark::TILE));
    }

    // The mark. `$scale` pulls it toward the centre wherever a mask keeps less
    // than the whole tile.

    drawCat($canvas, $unit, $scale, Mark::INK);

    $out = imagecreatetruecolor($size, $size);
    imagealphablending($out, false);
    imagesavealpha($out, true);
    imagecopyresampled($out, $canvas, 0, 0, 0, 0, $size, $size, $big, $big);

    return $out;
}

/**
 * The mark's polygon, scaled about the middle of the canvas.
 *
 * @param GdImage $im Square.
 * @param float $unit Pixels per unit of the mark's box.
 * @param float $scale
 * @param string $hex `#rrggbb`
 * @return void
 */
function drawCat(GdImage $im, float $unit, float $scale, string $hex): void
{
    $mid = imagesx($im) / 2;
    $points = [];

    foreach (Mark::polygon() as [$x, $y]) {
        $points[] = (int) round($mid + ($x * $unit - $mid) * $scale);
        $points[] = (int) round($mid + ($y * $unit - $mid) * $scale);
    }

    imagefilledpolygon($im, $points, rgb($im, $hex));
}

/**
 * A filled rectangle with rounded corners: two rectangles and four discs.
 *
 * @param GdImage $im
 * @param float $x
 * @param float $y
 * @param float $w
 * @param float $h
 * @param float $r
 * @param int $colour
 * @return void
 */
function roundedBox(GdImage $im, float $x, float $y, float $w, float $h, float $r, int $colour): void
{
    $x1 = (int) round($x);
    $y1 = (int) round($y);
    $x2 = (int) round($x + $w) - 1;
    $y2 = (int) round($y + $h) - 1;
$r = (int) min(round($r), intdiv($x2 - $x1, 2), intdiv($y2 - $y1, 2));

    imagefilledrectangle($im, $x1 + $r, $y1, $x2 - $r, $y2, $colour);
    imagefilledrectangle($im, $x1, $y1 + $r, $x2, $y2 - $r, $colour);

    foreach ([[$x1 + $r, $y1 + $r], [$x2 - $r, $y1 + $r], [$x1 + $r, $y2 - $r], [$x2 - $r, $y2 - $r]] as [$cx, $cy]) {
        imagefilledellipse($im, $cx, $cy, $r * 2, $r * 2, $colour);
    }
}

/**
 * The mark with no tile under it, on transparency: the layers Android
 * composes itself. A silhouette is the cat in one colour — Android's themed
 * icons and the notification tray keep the ALPHA and throw the colour away.
 *
 * @param int $size Final pixel size.
 * @param float $scale Scale the mark about the centre of the canvas.
 * @param string|null $silhouette One colour for the cat, or null for the mark's own.
 * @return GdImage
 */
function drawMark(int $size, float $scale, ?string $silhouette = null): GdImage
{
    $big = $size * SUPERSAMPLE;
    $canvas = imagecreatetruecolor($big, $big);

    imagealphablending($canvas, false);
    imagesavealpha($canvas, true);
    imagefill($canvas, 0, 0, imagecolorallocatealpha($canvas, 0, 0, 0, 127));
    imagealphablending($canvas, true);

    $unit = $big / Mark::BOX;

    drawCat($canvas, $unit, $scale, $silhouette ?? Mark::INK);

    $out = imagecreatetruecolor($size, $size);
    imagealphablending($out, false);
    imagesavealpha($out, true);
    imagecopyresampled($out, $canvas, 0, 0, 0, 0, $size, $size, $big, $big);

    return $out;
}

/**
 * One flat colour, edge to edge: the layer Android puts behind the mark.
 *
 * @param int $size
 * @param string $hex `#rrggbb`
 * @return GdImage
 */
function flat(int $size, string $hex): GdImage
{
    $image = imagecreatetruecolor($size, $size);

    imagefilledrectangle($image, 0, 0, $size - 1, $size - 1, rgb($image, $hex));

    return $image;
}

/**
 * ⚠️ AN iOS APP ICON MAY NOT CARRY AN ALPHA CHANNEL — App Store Connect
 * rejects the upload, and the message names the asset rather than this file.
 * Every other icon here keeps its alpha, so the flattening is done once, on
 * the way out.
 *
 * @param GdImage $image
 * @param string $hex What shows through where the icon was transparent.
 * @return GdImage
 */
function opaque(GdImage $image, string $hex): GdImage
{
    $size = imagesx($image);
    $out = flat($size, $hex);

    imagealphablending($out, true);
    imagecopy($out, $image, 0, 0, 0, 0, $size, $size);
    imagesavealpha($out, false);

    return $out;
}

/**
 * @param GdImage $im
 * @param string $hex `#rrggbb`
 * @return int
 */
function rgb(GdImage $im, string $hex): int
{
    sscanf($hex, '#%02x%02x%02x', $r, $g, $b);

    return imagecolorallocate($im, $r, $g, $b);
}

// ---------------------------------------------------------------------------

$public = dirname(__DIR__) . '/public';

// The vectors first: the tab icon, the square mark the headers show, and the
// wide mark with the wordmark, light and dark.
foreach (['favicon.svg' => Mark::svg(), 'assets/img/logo-square.svg' => Mark::svg(), 'assets/img/logo.svg' => Mark::logoSvg(), 'assets/img/logo-dark.svg' => Mark::logoSvg(dark: true)] as $name => $svg) {
    file_put_contents($public . '/' . $name, $svg);

    printf("%-24s %d bytes\n", $name, strlen($svg));
}

$wanted = [
    // iOS Home Screen. 180 is the largest any current iPhone asks for, and iOS
    // downsamples the rest itself.
    'apple-touch-icon.png' => [180, false, 1.0],

    // The manifest's `any` icons. 192 and 512 are what Chrome's installability
    // check looks for by name.
    'icon-192.png' => [192, true, 1.0],
    'icon-512.png' => [512, true, 1.0],

    // The manifest's `maskable` icon: full bleed, mark inside the safe zone.
    // The zone is a circle of 19.2 units and the cat's stem reaches 20.3 from
    // the centre, so it is pulled in. The test checks the arithmetic.
    'icon-maskable-512.png' => [512, false, 0.9],
];

foreach ($wanted as $name => [$size, $rounded, $scale]) {
    $image = drawIcon($size, $rounded, $scale);

    imagepng($image, $public . '/' . $name, 9);

    printf("%-24s %dx%d\n", $name, $size, $size);
}

// ⚠️ AND THE .ico, WHICH WAS 0 BYTES. Laravel's starter kit ships an empty
// `public/favicon.ico`, and browsers request that path by convention whatever
// the `<link>` says — so the fallback every browser reaches for was a valid
// 200 with no image in it. A single 32x32 BMP-in-ICO is enough; GD cannot
// write .ico, and the format is small enough to assemble.
$ico = drawIcon(32, true, 1.0);

$rows = [];
for ($y = 31; $y >= 0; $y--) {          // ICO stores rows bottom-up.
    for ($x = 0; $x < 32; $x++) {
        $rgba = imagecolorat($ico, $x, $y);
        $alpha = ($rgba >> 24) & 0x7F;   // GD alpha: 0 opaque .. 127 clear.

        $rows[] = pack(
            'CCCC',
            $rgba & 0xFF,                // B
            ($rgba >> 8) & 0xFF,         // G
            ($rgba >> 16) & 0xFF,        // R
            (int) round((127 - $alpha) * 255 / 127)
        );
    }
}

$pixels = implode('', $rows);
// The AND mask is unused for 32-bit icons but the format still reserves it.
$mask = str_repeat("\x00", 32 * 4);

$header = pack('vvv', 0, 1, 1);                       // reserved, type=icon, count
$dib = pack('VVVvvVVVVVV', 40, 32, 64, 1, 32, 0, strlen($pixels) + strlen($mask), 0, 0, 0, 0);
$entry = pack('CCCCvvVV', 32, 32, 0, 0, 1, 32, strlen($dib) + strlen($pixels) + strlen($mask), 22);

file_put_contents($public . '/favicon.ico', $header . $entry . $dib . $pixels . $mask);

printf("%-24s 32x32\n", 'favicon.ico');

// ⚠️ AND THE MANIFEST, BECAUSE AN EDGE CACHE KEEPS THE ICON A PHONE INSTALLED.
// Cloudflare caches `public/` for four hours per host, and on 2026-09-05 —
// the deploy that replaced this whole set — `web.piju.app/icon-192.png` and
// `/icon-maskable-512.png` answered the PREVIOUS files with `cf-cache-status:
// HIT` while `piju.app` and every `?v=` URL served the new ones. The pages
// were never exposed: every icon a layout links goes through
// `versionedAsset()`. `site.webmanifest` is a static file that cannot call it,
// so its three bare `src` paths were the last ones left — and a home screen
// re-reads them only when the manifest itself changes.
//
// The stamp is a hash of each file's bytes, not its mtime: this document is
// committed, so a timestamp would rewrite it on every checkout and every
// rebuild that drew the same icon. Everything but `src` is left exactly as the
// JSON has it. See `App\Support\IconManifest`.
$manifest = IconManifest::rendered($public);

file_put_contents($public . '/site.webmanifest', $manifest);

foreach (json_decode($manifest, true)['icons'] as $icon) {
    printf("%-24s %s\n", 'site.webmanifest', $icon['src']);
}

// ---------------------------------------------------------------------------
// ⚠️ AND THE PHONE'S OWN ASSETS, WHICH ARE NOT UNDER `public/` AND WHICH NO
// BROWSER EVER REQUESTS. `apps/mobile/assets/` was drawn once, by hand, from
// the mark this product had before the board — and it stayed that way through
// the redesign because nothing here wrote it and no test read it back. An app
// icon is compiled into a build: the first person to notice is a tester
// looking at a home screen.
//
// Expo composes the Android icon from three layers and reads the alpha of two
// of them, so these are not four crops of one picture; see `app.json`, which
// names every file below.
$mobile = dirname(__DIR__) . '/apps/mobile/assets';

// iOS. Square, full bleed and flattened: the Home Screen applies its own mask.
imagepng(opaque(drawIcon(1024, false, 1.0), Mark::TILE), $mobile . '/icon.png', 9);

// Expo's web favicon, and the splash mark, which sits on the `paper` of
// whichever theme the phone is in — so it keeps its rounded corners and the
// transparency outside them.
imagepng(drawIcon(64, true, 1.0), $mobile . '/favicon.png', 9);
imagepng(drawIcon(512, true, 1.0), $mobile . '/splash-icon.png', 9);

// Android's adaptive icon: a flat background, and a foreground inside the
// 66% of the canvas every mask keeps, whatever shape the launcher cuts.
imagepng(flat(1024, Mark::TILE), $mobile . '/android-icon-background.png', 9);
imagepng(drawMark(1024, MOBILE_SAFE, null), $mobile . '/android-icon-foreground.png', 9);

// The themed and notification icons, where only the alpha survives.
imagepng(drawMark(1024, MOBILE_SAFE, Mark::INK), $mobile . '/android-icon-monochrome.png', 9);
imagepng(drawMark(96, 1.2, '#ffffff'), $mobile . '/notification-icon.png', 9);

foreach (['icon.png', 'favicon.png', 'splash-icon.png', 'android-icon-background.png', 'android-icon-foreground.png', 'android-icon-monochrome.png', 'notification-icon.png'] as $name) {
    printf("%-24s apps/mobile/assets/%s\n", $name, $name);
}

// =============================================================================
// TRAY, DESKTOP APP-ICON VARIANTS, AND PER-VARIANT PHONE ASSETS
// =============================================================================
//
// The desktop tray glyph, three full app-icon variants (`default`, `dark`,
// `mono`), and the phone's per-variant rasters (`default`, `mono` — `dark` has
// no phone slot of its own; iOS asks each variant for its OWN dark twin, drawn
// below) under `apps/mobile/assets/icons/<variant>/`. Same GD, same 4x
// supersample, same `drawCat()`/`roundedBox()`/`rgb()` — no second image library for a
// handful more files.

/**
 * `drawIcon()` with the fills swapped for a given palette, instead of `Mark`'s
 * own light constants. `default`, `dark` and `mono` are colour twins of one
 * layout, and so is every alpha-only glyph (the tray, a tinted iOS icon), which
 * is this with no tile under it. One function draws them all.
 *
 * @param int $size
 * @param bool $rounded
 * @param float $scale
 * @param string|null $tile `null` skips the tile fill — a transparent ground,
 *     for the layer an OS's own dark appearance supplies its background to.
 * @param string $ink
 * @return GdImage
 */
function drawPalette(int $size, bool $rounded, float $scale, ?string $tile, string $ink): GdImage
{
    $big = $size * SUPERSAMPLE;
    $canvas = imagecreatetruecolor($big, $big);

    imagealphablending($canvas, false);
    imagesavealpha($canvas, true);
    imagefill($canvas, 0, 0, imagecolorallocatealpha($canvas, 0, 0, 0, 127));
    imagealphablending($canvas, true);

    $unit = $big / Mark::BOX;

    if ($tile !== null) {
        if ($rounded) {
            roundedBox($canvas, 0, 0, $big, $big, Mark::RADIUS * $unit, rgb($canvas, $tile));
        } else {
            imagefilledrectangle($canvas, 0, 0, $big - 1, $big - 1, rgb($canvas, $tile));
        }
    }

    drawCat($canvas, $unit, $scale, $ink);

    $out = imagecreatetruecolor($size, $size);
    imagealphablending($out, false);
    imagesavealpha($out, true);
    imagecopyresampled($out, $canvas, 0, 0, 0, 0, $size, $size, $big, $big);

    return $out;
}

/**
 * One ICO entry's data — a BITMAPINFOHEADER, the XOR pixels bottom-up, and an
 * unused AND mask the format still reserves room for. Generalised from the
 * single-size `favicon.ico` writer above; a tray icon needs several sizes in
 * one file, which GD cannot write at all.
 *
 * @param GdImage $image Square.
 * @return string
 */
function icoEntryData(GdImage $image): string
{
    $size = imagesx($image);
    $rows = [];

    for ($y = $size - 1; $y >= 0; $y--) {
        for ($x = 0; $x < $size; $x++) {
            $rgba = imagecolorat($image, $x, $y);
            $alpha = ($rgba >> 24) & 0x7F;

            $rows[] = pack(
                'CCCC',
                $rgba & 0xFF,
                ($rgba >> 8) & 0xFF,
                ($rgba >> 16) & 0xFF,
                (int) round((127 - $alpha) * 255 / 127)
            );
        }
    }

    $pixels = implode('', $rows);
    $mask = str_repeat("\x00", $size * 4); // 1 bit/pixel, padded to 4 bytes/row; true for every size below (all ≤ 32px wide).

    return pack('VVVvvVVVVVV', 40, $size, $size * 2, 1, 32, 0, strlen($pixels) + strlen($mask), 0, 0, 0, 0) . $pixels . $mask;
}

/**
 * A multi-size .ico: one ICONDIR, one ICONDIRENTRY per image, then the images'
 * own data back to back.
 *
 * @param string $path
 * @param list<GdImage> $images Square, each a distinct size, ≤ 256px a side.
 * @return void
 */
function writeIco(string $path, array $images): void
{
    $header = pack('vvv', 0, 1, count($images));
    $entries = '';
    $data = '';
    $offset = 6 + 16 * count($images);

    foreach ($images as $image) {
        $size = imagesx($image);
        $blob = icoEntryData($image);

        $entries .= pack('CCCCvvVV', $size, $size, 0, 0, 1, 32, strlen($blob), $offset);
        $data .= $blob;
        $offset += strlen($blob);
    }

    file_put_contents($path, $header . $entries . $data);
}

// ── The tray glyph: the cat, alpha-only, no ground. Scaled up so it stands
// ~36px tall in the 44px template rather than the mark's usual 71% of the tile.
const TRAY_GLYPH_SCALE = (36 / 44) / (Mark::HEIGHT / Mark::BOX);

imagepng(drawPalette(44, false, TRAY_GLYPH_SCALE, null, '#000000'), $public . '/tray-template.png', 9);
printf("%-24s 44x44\n", 'tray-template.png');

writeIco($public . '/tray.ico', array_map(
    static fn (int $size): GdImage => drawPalette($size, false, TRAY_GLYPH_SCALE, null, '#000000'),
    [16, 20, 24, 32]
));
printf("%-24s 16,20,24,32 (mono, dark glyph — for a LIGHT taskbar)\n", 'tray.ico');

// ⚠️ WHETHER A DARK-TASKBAR TWIN IS NEEDED IS A DESKTOP-SHELL QUESTION THIS
// SCRIPT CANNOT ANSWER — Windows lets the taskbar itself be light or dark
// independent of the app theme. Writing it is one call, so it is written;
// wire it up (or delete it) once the desktop tray code picks between them.
writeIco($public . '/tray-dark.ico', array_map(
    static fn (int $size): GdImage => drawPalette($size, false, TRAY_GLYPH_SCALE, null, '#ffffff'),
    [16, 20, 24, 32]
));
printf("%-24s 16,20,24,32 (mono, light glyph — for a DARK taskbar)\n", 'tray-dark.ico');

// ── The desktop app-icon variants, full colour, 1024. `dark` reuses Mark's
// existing dark twin (`TILE_DARK`/`INK_DARK` — already `config/theme.php`'s
// dark `surface`/`ink`, per `IconsMatchTheMarkTest`). `mono` is the NEGATIVE:
// an ink tile with the cat in `Mark::PAPER`. ⚠️ NOT THE INK CAT ON PAPER,
// which nobody could tell from the default in a Dock, and the phone's dev build
// wears mono precisely so that it does not look like the release beside it.
imagepng(drawPalette(1024, true, 1.0, Mark::TILE, Mark::INK), $public . '/app-icon-default-1024.png', 9);
imagepng(drawPalette(1024, true, 1.0, Mark::TILE_DARK, Mark::INK_DARK), $public . '/app-icon-dark-1024.png', 9);
imagepng(drawPalette(1024, true, 1.0, Mark::INK, Mark::PAPER), $public . '/app-icon-mono-1024.png', 9);

foreach (['default', 'dark', 'mono'] as $variant) {
    printf("%-24s 1024x1024\n", "app-icon-{$variant}-1024.png");
}

// ── The phone's per-variant assets. `default` and `mono` only — `dark` has no
// separate phone slot; iOS is handed `default`'s own dark twin as
// `ios-dark-1024.png` and decides itself when to show it.
// ⚠️ ANDROID'S SAFE ZONE IS A CIRCLE, NOT A SQUARE. It is 66dp (264 of a 432
// canvas) ACROSS, and launchers mask to a circle or a squircle — the owner saw
// the board's corners cut on a Pixel when it filled the 264 SQUARE. So the
// mark is scaled by its REACH, the farthest its ink gets from the centre, to
// 124px: inside the 132 the circle allows, with the room the board was given.
$androidFgScale = (124 / 216) / (Mark::reach() / (Mark::BOX / 2));

foreach (['default', 'mono'] as $variant) {
    $dir = $mobile . "/icons/{$variant}";

    if (!is_dir($dir)) {
        mkdir($dir, 0775, true);
    }

    if ($variant === 'default') {
        $ios1024 = opaque(drawPalette(1024, false, 1.0, Mark::TILE, Mark::INK), Mark::TILE);
        $iosDark = drawPalette(1024, false, 1.0, null, Mark::INK_DARK);
        $iosTinted = drawPalette(1024, false, 1.0, null, Mark::INK_DARK);
        $androidFg = drawMark(432, $androidFgScale, null);
        $background = Mark::TILE;
    } else {
        $ios1024 = opaque(drawPalette(1024, false, 1.0, Mark::INK, Mark::PAPER), Mark::INK);
        // ⚠️ MONO'S DARK TWIN IS ITS OWN NEGATIVE AGAIN: a paper tile, an ink cat.
        // In Dark appearance the default icon is a light cat on the dark ground
        // iOS supplies, which is what mono's ink tile looks like — so without
        // this the dev build, which wears mono, looks like the release.
        $iosDark = drawPalette(1024, false, 1.0, Mark::PAPER, Mark::INK);
        $iosTinted = drawPalette(1024, false, 1.0, null, Mark::INK_DARK);
        $androidFg = drawMark(432, $androidFgScale, Mark::PAPER); // A paper cat on alpha — `background.json`'s ink is the ground.
        $background = Mark::INK;
    }

    imagepng($ios1024, "{$dir}/ios-1024.png", 9);

    if ($iosDark !== null) {
        imagepng($iosDark, "{$dir}/ios-dark-1024.png", 9);
    }

    // ⚠️ THE TINTED ICON IS DRAWN LIGHT. iOS lays it on its own dark ground and
    // tints the light pixels, so an ink cat there is dark on dark.
    imagefilter($iosTinted, IMG_FILTER_GRAYSCALE);
    imagepng($iosTinted, "{$dir}/ios-tinted-1024.png", 9);

    imagepng($androidFg, "{$dir}/android-fg-432.png", 9);
    imagepng(drawMark(432, $androidFgScale, Mark::INK), "{$dir}/android-mono-432.png", 9);

    file_put_contents("{$dir}/background.json", json_encode(['background' => $background], JSON_PRETTY_PRINT) . "\n");

    printf("%-24s apps/mobile/assets/icons/%s/*\n", '', $variant);
}
