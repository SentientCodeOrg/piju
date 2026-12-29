<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\IconManifest;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * The icons a browser and a phone actually ask for.
 *
 * ⚠️ THE TAB ICON WAS ALWAYS FINE, WHICH IS WHY NOBODY LOOKED. `rel="icon"`
 * pointed at an SVG and every modern browser drew it. What was broken was
 * everything a phone does:
 *
 *   - `apple-touch-icon` was an SVG on the app host and ABSENT on the sign-in
 *     host. iOS has never supported SVG here, so Add to Home Screen fell back
 *     to a screenshot of the page — on both.
 *   - There was no web app manifest at all, so Android had no name, no icon
 *     set, no standalone display and no theme colour, and Chrome would not
 *     offer to install despite a service worker with a fetch handler.
 *   - `favicon.ico` was 0 bytes and served 200 as `image/vnd.microsoft.icon`.
 *
 * ⚠️ SO THIS ASSERTS THE FILES AS WELL AS THE LINKS. A `<link>` to a missing
 * or empty icon renders exactly like a `<link>` to a good one, and the failure
 * only shows up on somebody's home screen, days later, where nobody reports it.
 *
 * @package Tests\Feature
 */
class HomeScreenIconTest extends TestCase
{
    /** Everything the two layouts point a phone at. */
    private const ICONS = [
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png',
        'icon-maskable-512.png',
        'favicon.ico',
        'favicon.svg',
    ];

    /**
     * @return string
     */
    private function publicPath(string $file = ''): string
    {
        return dirname(__DIR__, 2) . '/public/' . $file;
    }

    // ------------------------------------------------------------- the files

    public function test_every_icon_exists_and_is_not_empty(): void
    {
        foreach (self::ICONS as $file) {
            $path = $this->publicPath($file);

            $this->assertFileExists($path, "public/{$file} is missing.");
            $this->assertGreaterThan(
                100,
                (int) filesize($path),
                "public/{$file} is present but effectively empty, which is how the "
                . 'starter kit\'s 0-byte favicon.ico survived.'
            );
        }
    }

    /**
     * ⚠️ THE SIZE IS PART OF THE CONTRACT. iOS picks `apple-touch-icon` by
     * declared size and Chrome's installability check looks for 192 and 512 by
     * name — a file of the wrong dimensions passes an existence check and
     * fails on the device.
     *
     * @return void
     */
    public function test_each_raster_icon_is_the_size_its_name_claims(): void
    {
        $expected = [
            'apple-touch-icon.png' => 180,
            'icon-192.png' => 192,
            'icon-512.png' => 512,
            'icon-maskable-512.png' => 512,
        ];

        foreach ($expected as $file => $side) {
            [$width, $height] = getimagesize($this->publicPath($file));

            $this->assertSame($side, $width, "public/{$file} is {$width}px wide, not {$side}.");
            $this->assertSame($side, $height, "public/{$file} is {$height}px tall, not {$side}.");
        }
    }

    /**
     * ⚠️ iOS COMPOSITES TRANSPARENCY ONTO BLACK. An apple-touch-icon with an
     * alpha channel that is actually used comes out as a mark on a black tile,
     * which is not a design anybody chose.
     *
     * @return void
     */
    public function test_the_apple_touch_icon_has_no_transparent_pixels(): void
    {
        $image = imagecreatefrompng($this->publicPath('apple-touch-icon.png'));

        // The four corners are where a rounded rect would have left holes.
        foreach ([[0, 0], [179, 0], [0, 179], [179, 179]] as [$x, $y]) {
            $alpha = (imagecolorat($image, $x, $y) >> 24) & 0x7F;

            $this->assertSame(
                0,
                $alpha,
                "apple-touch-icon.png is transparent at ({$x}, {$y}); iOS will fill that with black."
            );
        }
    }

    // ---------------------------------------------------------- the manifest

    public function test_the_manifest_is_valid_and_says_what_a_phone_needs(): void
    {
        $manifest = json_decode((string) file_get_contents($this->publicPath('site.webmanifest')), true);

        $this->assertIsArray($manifest, 'site.webmanifest is not valid JSON.');

        foreach (['name', 'short_name', 'start_url', 'display', 'theme_color', 'background_color', 'icons'] as $key) {
            $this->assertArrayHasKey($key, $manifest, "site.webmanifest has no `{$key}`.");
        }

        $this->assertSame('standalone', $manifest['display']);
    }

    /**
     * ⚠️ AND THE ICONS IT NAMES HAVE TO BE THERE. A manifest referring to a
     * missing file is not a parse error — Chrome drops that entry silently and
     * installs with whatever is left, which may be nothing.
     *
     * ⚠️ THE `src` CARRIES A `?v=` NOW, so the path is read with `parse_url()`.
     * `ltrim($icon['src'], '/')` was enough while these were bare paths and
     * would look for a file called `icon-192.png?v=8873a902` today.
     *
     * @return void
     */
    public function test_every_icon_the_manifest_names_exists(): void
    {
        $manifest = json_decode((string) file_get_contents($this->publicPath('site.webmanifest')), true);

        $this->assertNotEmpty($manifest['icons']);

        foreach ($manifest['icons'] as $icon) {
            $file = $this->publicPath(ltrim((string) parse_url($icon['src'], PHP_URL_PATH), '/'));

            $this->assertFileExists(
                $file,
                "site.webmanifest names {$icon['src']}, which is not in public/."
            );

            [$width] = getimagesize($file);
            [$declared] = explode('x', $icon['sizes']);

            $this->assertSame((int) $declared, $width, "{$icon['src']} is not {$icon['sizes']}.");
        }
    }

    /**
     * ⚠️ A BARE PATH HERE IS A HOME-SCREEN ICON AN EDGE CACHE CAN FREEZE.
     * Cloudflare fronts both hosts and caches `public/` for four hours,
     * separately per host: after the deploy that replaced the icon set on
     * 2026-09-05, `web.piju.app/icon-192.png` and `/icon-maskable-512.png`
     * answered the PREVIOUS files — `cf-cache-status: HIT`, `age: 4444` —
     * while `piju.app` and every `?v=` URL served the new ones. An installed
     * home screen is worse than four hours, because nothing asks for that icon
     * again until the manifest changes.
     *
     * The pages were never exposed: `versionedAsset()` stamps every icon a
     * layout links, and the layouts link the manifest itself through it too.
     * These three `src` values were the only bare paths left, and
     * `php scripts/build-icons.php` now stamps them with a hash of the bytes.
     *
     * @return void
     */
    public function test_every_manifest_icon_carries_a_content_version(): void
    {
        $manifest = json_decode((string) file_get_contents($this->publicPath('site.webmanifest')), true);

        foreach ($manifest['icons'] as $icon) {
            parse_str((string) parse_url($icon['src'], PHP_URL_QUERY), $query);

            $this->assertArrayHasKey(
                'v',
                $query,
                "site.webmanifest names {$icon['src']} with no `?v=`; an edge cache will go on "
                . 'serving the previous icon after a deploy. Run `php scripts/build-icons.php`.'
            );

            $path = ltrim((string) parse_url($icon['src'], PHP_URL_PATH), '/');

            $this->assertSame(
                IconManifest::version($this->publicPath($path)),
                $query['v'],
                "The version on {$icon['src']} is not the hash of the file in public/; "
                . 'run `php scripts/build-icons.php` and commit what it writes.'
            );
        }
    }

    /**
     * ⚠️ A MASKABLE ICON IS NOT OPTIONAL ON ANDROID. Without one, Chrome puts
     * the whole square inside a white circle rather than filling the mask — the
     * "letterboxed icon" every PWA gets wrong once.
     *
     * @return void
     */
    public function test_the_manifest_offers_a_maskable_icon(): void
    {
        $manifest = json_decode((string) file_get_contents($this->publicPath('site.webmanifest')), true);

        $purposes = array_map(static fn (array $i): string => $i['purpose'] ?? 'any', $manifest['icons']);

        $this->assertContains('maskable', $purposes);
    }

    // ------------------------------------------------------------- the pages

    /**
     * ⚠️ BOTH HOSTS LINK THE ICONS; ONLY THE APPLICATION HOST IS INSTALLABLE.
     * `piju.app` linked none of this once, then all of it — manifest included —
     * and since WordPress took that host's root (2026-10-03) the manifest there
     * named three icons that answered a WordPress 404 and a `start_url` that
     * opened the marketing site. A manifest cannot point at another origin, so
     * the sign-in page offers the icons and nothing that makes it an app.
     *
     * @return void
     */
    public function test_the_sign_in_page_links_the_icons_and_no_manifest(): void
    {
        $html = $this->get('/login')->assertOk()->getContent();

        $this->assertStringContainsString('rel="apple-touch-icon"', $html);
        $this->assertStringContainsString('apple-touch-icon.png', $html);
        $this->assertStringContainsString('name="theme-color"', $html);

        $this->assertStringNotContainsString('rel="manifest"', $html);
        $this->assertStringNotContainsString('site.webmanifest', $html);
        $this->assertStringNotContainsString('web-app-capable', $html);
    }

    public function test_the_application_page_links_them_and_the_manifest(): void
    {
        $html = $this->actingAs($this->person())->get('/account/profile')->assertOk()->getContent();

        $this->assertStringContainsString('rel="apple-touch-icon"', $html);
        $this->assertStringContainsString('apple-touch-icon.png', $html);
        $this->assertStringContainsString('rel="manifest"', $html);
        $this->assertStringContainsString('site.webmanifest', $html);
        $this->assertStringContainsString('mobile-web-app-capable', $html);
        $this->assertStringContainsString('name="theme-color"', $html);
    }

    /**
     * ⚠️ AN SVG apple-touch-icon IS THE ORIGINAL BUG, and it renders in a
     * browser's dev tools exactly like a working one. This is the assertion
     * that would have caught it.
     *
     * @return void
     */
    public function test_no_page_offers_an_svg_as_an_apple_touch_icon(): void
    {
        $pages = [
            $this->get('/login')->getContent(),
            $this->actingAs($this->person())->get('/account/profile')->getContent(),
        ];

        foreach ($pages as $html) {
            preg_match_all('/<link[^>]*rel="apple-touch-icon"[^>]*>/i', $html, $links);

            $this->assertNotEmpty($links[0]);

            foreach ($links[0] as $link) {
                $this->assertStringNotContainsString(
                    '.svg',
                    $link,
                    'iOS has never supported SVG for apple-touch-icon; this falls back to a screenshot.'
                );
            }
        }
    }

    /**
     * @return User
     */
    private function person(): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Icon', 'full_name' => 'Icon', 'email' => 'icon@piju.test',
            'password_hash' => Hash::make('a-long-enough-password'),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
