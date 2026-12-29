<?php

namespace Tests\Feature;

use App\Support\Locales;
use Tests\TestCase;

/**
 * The web's own `js` payload carries no key only the desktop reads.
 *
 * ⚠️ WHY THIS EXISTS. {@see Locales::forBrowser()}'s own docblock states the
 * reason: `(array) __('app.js')` ships on every Inertia page
 * (`MyTasksController`, `SpaceController`, `Concerns\ManagesWorkspace`), and
 * B1 (`dev-docs/2026-09-24-desktop-settings-and-language.md`) started adding
 * keys to that same group that only `apps/desktop`'s own `t()` ever reads —
 * `MyTasksScaleTest`'s payload budget is what caught the first batch of them.
 * Every new desktop-only key is prefixed `desktop_` for exactly this reason;
 * this test is what keeps that convention honest once code stops reading it
 * back through `forBrowser()` by hand.
 */
class LocalesForBrowserTest extends TestCase
{
    public function test_the_browser_payload_carries_no_desktop_only_key(): void
    {
        $payload = Locales::forBrowser();

        $this->assertNotSame([], $payload, 'forBrowser() answered nothing; this test would prove nothing');

        $desktopKeys = array_values(array_filter(
            array_keys($payload),
            static fn (string $key): bool => str_starts_with($key, 'desktop_') || str_starts_with($key, 'mobile_')
        ));

        $this->assertSame(
            [],
            $desktopKeys,
            "These keys are desktop-only and should not ship on every browser page:\n  " . implode("\n  ", $desktopKeys)
        );
    }

    /**
     * The desktop's OWN bundle is untouched: `forBrowser()` filters what a
     * browser page is handed, not the source `lang/en/app.php` itself, and
     * `php artisan lang:js` reads that file directly — never this method.
     */
    public function test_the_full_js_group_still_carries_desktop_keys(): void
    {
        $lang = require base_path('lang/en/app.php');
        $js = (array) ($lang['js'] ?? []);

        $desktopKeys = array_filter(array_keys($js), static fn (string $key): bool => str_starts_with($key, 'desktop_'));

        $this->assertNotSame([], $desktopKeys, 'no desktop_ keys found in lang/en/app.php\'s js group — B1 has not run yet, or this test is stale');
    }
}
