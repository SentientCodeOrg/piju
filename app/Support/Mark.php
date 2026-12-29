<?php

namespace App\Support;

/**
 * The product's mark: a P that is a cat — two ears on the bowl, and a tail that
 * curls back toward the stem without touching it. It replaced five dots set as
 * a P on 2026-12-29. Drawn ONCE, here, in a 48-unit box; everything that shows
 * it is derived from this path.
 *
 * ⚠️ FOUR SVGS AND FIVE RASTERS CARRY THIS SHAPE, AND NONE OF THEM IS THE
 * SOURCE. `public/favicon.svg` and `public/assets/img/logo-square.svg` are
 * what `svg()` returns, byte for byte; `logo.svg` and
 * `logo-dark.svg` beside it are `logoSvg()`; the four PNGs and the .ico are `polygon()` rasterised with GD.
 * All of them are written by `php scripts/build-icons.php`, and
 * `IconsMatchTheMarkTest` reads every one back against this class — so a
 * number changed here without running the script is a red build rather than
 * an icon set that quietly disagrees with the logo beside it. That is the
 * failure the previous mark had: four PNGs in `public/` with no way back to
 * their source.
 *
 * ⚠️ THE HEXES ARE `config/theme.php`'S, COPIED. An SVG loaded through `<img>`
 * or `rel="icon"` resolves no custom property, and the build script runs
 * without the container, so the tokens cannot be read where they are needed.
 * The test asserts the copies still equal the tokens; change one, change both.
 *
 * ⚠️ THE SQUARE SVGS CARRY THEIR OWN DARK TWIN, THE WIDE ONE IS TWO FILES.
 * `prefers-color-scheme` inside an image answers the page's colour scheme in
 * Chrome and the WINDOW's in WebKit, so in Safari and the Mac app a reader
 * whose theme is not the machine's got a dark wordmark on a dark rail. The
 * rail's stylesheet swaps the file instead. The square mark is legible either
 * way, and the tab icon has only the machine to follow. The PNGs are light
 * only: no manifest icon and no apple-touch-icon has a dark variant to offer.
 */
final class Mark
{
    public const BOX = 48.0;

    /** The tile's own corners. iOS and Android apply theirs instead, to a square file. */
    public const RADIUS = 13.0;

    // ── Light: theme.light `line`, `ink`.
    public const TILE = '#e6eaf1';
    public const INK = '#1e293b';

    // ── Dark: theme.dark `surface`, `ink`.
    public const TILE_DARK = '#181d27';
    public const INK_DARK = '#e7ecf5';

    // ── Mono: theme.light `paper`. The cat of the mono variant
    //    (`scripts/build-icons.php`'s `default`/`dark`/`mono` app-icon set),
    //    which is the negative: paper on a tile of `INK`.
    public const PAPER = '#f4f6fb';

    /** The outline, one closed shape. `M`, `L`, `C` and `Z` only, so the GD drawer needs no arc. */
    public const PATH = 'M10.89 38.12L11 24.97C11.04 20.76 11.83 18.13 13.32 14.88L16.74 7.6C17.18 6.86 18.67 6.77 19.28 7.52L21.65 11.46C23.4 11.14 25.42 11.14 27.22 11.46L30.02 7.56C30.59 6.82 32.08 6.86 32.61 7.69L34.8 12.87C36.21 16.2 37.11 19.44 37.11 22.6C37.11 29.35 31.12 34.73 24.02 34.73L23.84 34.73C22.37 34.73 21.18 33.53 21.18 32.06C21.18 30.59 22.37 29.39 23.84 29.39L24.81 29.37C28.05 29.33 31.12 26.37 31.12 22.6C31.12 19 28.14 16.5 24.28 16.5C19.9 16.5 16.65 19.97 16.65 24.53L16.65 38.12C16.65 39.71 15.36 41 13.77 41C12.18 41 10.89 39.71 10.89 38.12Z';

    /** How tall the ink stands in the box; it is centred both ways. */
    public const HEIGHT = 34.0;

    /**
     * The outline as a polygon, for the drawers that have no curves: GD, and
     * the arithmetic of `reach()`.
     *
     * @return list<array{0: float, 1: float}>
     */
    public static function polygon(): array
    {
        preg_match_all('/([MLC])([^MLCZ]*)/', self::PATH, $commands, PREG_SET_ORDER);
        $points = [];

        foreach ($commands as [, $command, $arguments]) {
            $n = array_map('floatval', explode(' ', $arguments));

            if ($command !== 'C') {
                $points[] = [$n[0], $n[1]];
                continue;
            }

            [$x, $y] = $points[count($points) - 1];

            for ($i = 1; $i <= 32; $i++) {
                $t = $i / 32;
                $u = 1 - $t;
                $points[] = [
                    $u ** 3 * $x + 3 * $u * $u * $t * $n[0] + 3 * $u * $t * $t * $n[2] + $t ** 3 * $n[4],
                    $u ** 3 * $y + 3 * $u * $u * $t * $n[1] + 3 * $u * $t * $t * $n[3] + $t ** 3 * $n[5],
                ];
            }
        }

        return $points;
    }

    /**
     * How far the mark's ink gets from the centre of the box, in units: what
     * every circular mask — Android's adaptive icon, a maskable icon's safe
     * zone — has to clear.
     *
     * @return float
     */
    public static function reach(): float
    {
        $mid = self::BOX / 2;

        return max(array_map(
            static fn (array $point): float => hypot($point[0] - $mid, $point[1] - $mid),
            self::polygon()
        ));
    }

    /**
     * The square mark as a complete SVG document: favicon.svg and logo-square.svg.
     *
     * @return string
     */
    public static function svg(): string
    {
        return implode("\n", [
            '<!-- Written by `php scripts/build-icons.php` from App\Support\Mark. Edit the class, not this file. -->',
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" role="img" aria-label="PiJu">',
            self::style(),
            self::tile(),
            self::cat(),
            '</svg>',
        ]) . "\n";
    }

    /**
     * The wide mark: the tile plus the wordmark. logo.svg, and logo-dark.svg.
     *
     * @param bool $dark
     * @return string
     */
    public static function logoSvg(bool $dark = false): string
    {
        $ink = $dark ? self::INK_DARK : self::INK;
        $tile = self::tile();
        $cat = self::cat();

        if ($dark) {
            [$tile, $cat] = str_replace(
                [self::TILE, self::INK],
                [self::TILE_DARK, self::INK_DARK],
                [$tile, $cat]
            );
        }

        return <<<SVG
<!--
  The wide mark: the tile plus the wordmark. Written by `php scripts/build-icons.php`
  from App\Support\Mark — edit the class, not this file. Its dark or light twin
  is beside it; app-sidebar.css picks one.

  The wordmark is "PiJu" alone. It carried ".App" in a lighter grey until the
  domain stopped being the name — the box is 124 wide rather than 196 because
  of it, and a caller that hard-coded the old width will letterbox the mark.

  ⚠️ THE WORDMARK IS LIVE TEXT IN A SYSTEM SERIF, not Fraunces and not outlines.
  This file is loaded through <img src>, which resolves no webfont and applies no
  external stylesheet, so naming Fraunces here would silently render whatever the
  machine happened to have. Georgia is the closest face present on effectively
  every device. Outline it the day the wordmark is finalised.
-->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 124 48" width="124" height="48" role="img" aria-label="PiJu">
{$tile}
{$cat}
  <text x="60" y="33" fill="{$ink}" font-family="Georgia, 'Iowan Old Style', 'Times New Roman', serif" font-size="27" font-weight="700" letter-spacing="-0.2">PiJu</text>
</svg>

SVG;
    }

    /**
     * A number as SVG writes it: `7`, `18.75`, never `7.00`.
     *
     * @param float $v
     * @return string
     */
    public static function n(float $v): string
    {
        return rtrim(rtrim(number_format($v, 2, '.', ''), '0'), '.');
    }

    /**
     * @return string
     */
    private static function tile(): string
    {
        return '  <rect class="tile" width="48" height="48" rx="' . self::n(self::RADIUS) . '" fill="' . self::TILE . '"/>';
    }

    /**
     * @return string
     */
    private static function cat(): string
    {
        return '  <path class="cat" fill="' . self::INK . '" d="' . self::PATH . '"/>';
    }

    /**
     * The square mark's dark twin.
     *
     * ⚠️ IN A CDATA SECTION: an SVG is parsed as XML, where a bare `<` in a
     * style block is a parse error and the whole file fails to render.
     *
     * @return string
     */
    private static function style(): string
    {
        return implode("\n", [
            '  <style><![CDATA[',
            '    @media (prefers-color-scheme: dark) {',
            '      .tile { fill: ' . self::TILE_DARK . '; }',
            '      .cat { fill: ' . self::INK_DARK . '; }',
            '    }',
            '  ]]></style>',
        ]);
    }
}
