<?php

use App\Services\TasksNavigation;
use App\Support\Formatter;
use App\Support\Guide;
use App\Support\SpacePath;
use App\Support\Settings;
use Illuminate\Support\Facades\Artisan;

/**
 * Global helpers the moved code calls without importing.
 *
 * Kept as globals rather than rewritten to `Settings::get()` at the call sites:
 * there are two of them, and a global that forwards is cheaper to read than a
 * diff that touches working code.
 */
if (! function_exists('getConfigValue')) {
    function getConfigValue(string $key, mixed $default = null): mixed
    {
        return Settings::get($key, $default);
    }
}

if (! function_exists('setConfigValue')) {
    function setConfigValue(string $key, string $value): bool
    {
        return Settings::set($key, $value);
    }
}

// ============================================================================
// PORTED FROM SENTIENT OS (app/Helpers/functions.php)
//
// The extraction that created this app copied the file above but kept only
// 3 of its ~103 global helpers. These 13 are ported back because Tasks code
// still calls them. Each is rewired against what THIS app actually has —
// App\Support\Settings instead of SentientOS\Core\Config, the DB facade
// instead of SentientOS\Core\Database, public_path()/base_path() instead of
// the PUBLIC_PATH/BASE_PATH constants — and any reference to a module,
// table or feature this app does not have is either dropped or replaced with
// the closest equivalent, noted inline where it matters.
// ============================================================================

// ----------------------------------------------------------------------
// URL HELPERS
// ----------------------------------------------------------------------

if (!function_exists('buildLocalUrl')) {
    /**
     * Builds a local URL respecting the app's base path if present.
     *
     * @param string $path URL path (e.g., '/maintenance')
     * @param array $query Query parameters
     * @param string $fragment URL fragment (without #)
     * @return string Complete URL
     *
     * @example buildLocalUrl('/maintenance', ['tab' => 5], 'backup')
     */
    function buildLocalUrl(string $path, array $query = [], string $fragment = ''): string
    {
        // ⚠️ NO BASE_URL CONSTANT HERE, and none is wanted. Upstream this
        // prefixed every path with a deploy-time constant, because an instance
        // could be served from a subdirectory. PiJu is served from a root,
        // so the prefix is empty and the constant would be a dead branch that
        // reads like a live one.
        $qs = $query !== [] ? ('?' . http_build_query($query)) : '';
        $frag = $fragment !== '' ? ('#' . ltrim($fragment, '#')) : '';

        return $path . $qs . $frag;
    }
}

if (!function_exists('getAppsUrl')) {
    /** Where piju.app offers the iPhone and desktop apps, in the reader's language. */
    function getAppsUrl(): string
    {
        return Guide::publicHome(app()->getLocale()) . '#downloads';
    }
}

if (!function_exists('getFullUrl')) {
    /**
     * Generates a full URL with protocol and host from a relative path.
     * Handles HTTPS detection including proxy headers (X-Forwarded-Proto).
     *
     * Priority for base URL:
     * 1. config('app.url') (from .env) - most reliable for CLI/queue contexts
     * 2. site_url setting from the settings table
     * 3. Server variables (HTTP_HOST, SERVER_NAME)
     *
     * Sentient OS reads an APP_URL *constant* here, defined by its own
     * bootstrap; this app is stock Laravel, so config('app.url') (backed by
     * the same APP_URL env var) stands in for it. The placeholder this app's
     * own .env.example ships — http://localhost or http://localhost:PORT —
     * is excluded the same way Sentient OS excluded its own 'https://localhost'
     * default, so a queue worker on an unconfigured box falls through to
     * site_url / server variables instead of baking a dev URL into a mailed
     * link.
     *
     * @param string $path Relative path (e.g., '/account/notifications')
     * @return string Full URL (e.g., 'https://example.com/account/notifications')
     */
    function getFullUrl(string $path): string
    {
        $baseUrl = '';

        // Priority 1: config('app.url') (works in CLI/queue context)
        $configuredUrl = (string) config('app.url');
        if (
            $configuredUrl !== ''
            && !str_starts_with($configuredUrl, 'http://localhost')
            && !str_starts_with($configuredUrl, 'https://localhost')
        ) {
            $baseUrl = rtrim($configuredUrl, '/');
        }

        // Priority 2: site_url from database settings
        if ($baseUrl === '') {
            $baseUrl = rtrim((string) getConfigValue('site_url', ''), '/');
        }

        // Priority 3: the request itself, which exists only in a web context.
        //
        // ⚠️ THE REQUEST, NOT $_SERVER. Upstream this read HTTP_HOST and
        // HTTP_X_FORWARDED_PROTO by hand, which is a proxy-header trust
        // decision made in a helper. Laravel already makes it once, in
        // TrustProxies, and getSchemeAndHttpHost() is the answer that honours
        // it — so a deployment behind a terminating proxy gets https here
        // because the framework was configured to believe it, rather than
        // because this function believed a header nobody vetted.
        if ($baseUrl === '') {
            $request = request();

            $baseUrl = $request === null ? '' : rtrim($request->getSchemeAndHttpHost(), '/');
        }

        // Ensure path starts with a slash
        $cleanPath = '/' . ltrim($path, '/');

        return $baseUrl . $cleanPath;
    }
}

// ----------------------------------------------------------------------
// FORMATTING HELPERS
// ----------------------------------------------------------------------

if (!function_exists('parseDateFlexible')) {
    /**
     * Parse a date string trying system and common formats.
     *
     * @param string|null $dateString Date string to parse
     * @return DateTime|null Parsed DateTime instance or null on failure
     */
    function parseDateFlexible(?string $dateString): ?DateTime
    {
        if ($dateString === null) {
            return null;
        }

        $dateString = trim($dateString);
        if ($dateString === '') {
            return null;
        }

        $systemFormat = (string) getConfigValue('system_date_format', 'd/m/Y');

        $candidateFormats = array_unique(array_filter([
            $systemFormat,
            $systemFormat . ' H:i',
            $systemFormat . ' H:i:s',
            'Y-m-d',
            'Y-m-d H:i',
            'Y-m-d H:i:s',
            'd/m/Y',
            'd/m/Y H:i',
            'd/m/Y H:i:s',
            'm/d/Y',
            'm/d/Y H:i',
            'm/d/Y H:i:s',
            'd-m-Y',
            'd-m-Y H:i',
            'd-m-Y H:i:s',
            'd.m.Y',
            'd.m.Y H:i',
            'd.m.Y H:i:s'
        ]));

        foreach ($candidateFormats as $format) {
            $date = DateTime::createFromFormat($format, $dateString);
            if ($date instanceof DateTime) {
                $errors = DateTime::getLastErrors();
                if (($errors['warning_count'] ?? 0) === 0 && ($errors['error_count'] ?? 0) === 0) {
                    return $date;
                }
            }
        }

        $timestamp = strtotime($dateString);
        if ($timestamp !== false) {
            $date = new DateTime('@' . $timestamp);
            $date->setTimezone(new DateTimeZone(date_default_timezone_get()));
            return $date;
        }

        return null;
    }
}

if (!function_exists('formatDate')) {
    /**
     * Format a date according to system settings.
     *
     * Blade-friendly alias of Formatter::date(), which holds the
     * implementation — see app/Support/Formatter.php, already ported into
     * this app with the same API as Sentient OS's SentientOS\Core\Formatter.
     *
     * ⚠️ app/Support/Formatter.php currently calls a bare `Config::get()`
     * with no such class in scope (it needs `Settings::get()`, same as every
     * other helper in this file) — confirmed by direct invocation, which
     * throws `Error: Class "App\Support\Config" not found`. That bug is
     * pre-existing, independent of this port, and already reachable from
     * Formatter::number()/date() call sites elsewhere in this app (see
     * TaskEventSentence.php, TaskUsageReport.php, and the usage/activity Blade
     * partials). It is NOT fixed here — this file is the only file this port
     * is allowed to touch — so formatDate() will throw the same error until
     * app/Support/Formatter.php is fixed. Delegating anyway (rather than
     * duplicating the timezone-resolution logic inline) matches upstream and
     * avoids recreating the exact "two implementations disagree" bug
     * Formatter.php's own docblock says already happened once.
     *
     * @param string|int|DateTimeInterface|null $date Date string, timestamp, DateTime or null
     * @param bool $includeTime Whether to include time (default: false)
     * @return string Formatted date
     */
    function formatDate($date, bool $includeTime = false): string
    {
        return Formatter::date($date, $includeTime);
    }
}

if (!function_exists('parseNumber')) {
    /**
     * Parse a formatted number back to float.
     * Useful for processing user input that uses system number format.
     *
     * @param string $formattedNumber Formatted number string
     * @return float Parsed number
     */
    function parseNumber(string $formattedNumber): float
    {
        $decimalSeparator = (string) getConfigValue('system_decimal_separator', ',');
        $thousandsSeparator = (string) getConfigValue('system_thousands_separator', '.');

        // Remove thousands separator
        $cleaned = str_replace($thousandsSeparator, '', $formattedNumber);

        // Replace decimal separator with dot for float conversion
        $cleaned = str_replace($decimalSeparator, '.', $cleaned);

        return (float) $cleaned;
    }
}

// ----------------------------------------------------------------------
// SYSTEM HELPERS
// ----------------------------------------------------------------------

if (!function_exists('getSystemCurrency')) {
    /**
     * Get system currency code.
     *
     * @return string Currency code (e.g., 'EUR', 'USD')
     */
    function getSystemCurrency(): string
    {
        return (string) getConfigValue('system_currency', 'EUR');
    }
}

if (!function_exists('getSystemDateFormat')) {
    /**
     * Get system date format.
     *
     * @return string Date format string (e.g., 'd/m/Y')
     */
    function getSystemDateFormat(): string
    {
        return (string) getConfigValue('system_date_format', 'd/m/Y');
    }
}

// ----------------------------------------------------------------------
// LOGO HELPERS
// ----------------------------------------------------------------------

if (!function_exists('getOrgLogoUrl')) {
    /**
     * Returns the logo URL for the interface with cache-busting (?v=mtime).
     * Preference: Optional SVG (org_logo_svg) -> main raster (org_logo) -> fallback assets.
     *
     * Sentient OS resolves the document root from a PUBLIC_PATH constant
     * defined by its own bootstrap; this app is stock Laravel, so
     * public_path() stands in for it. The final fallback path
     * ('/assets/img/logo.png') matches what app-header.blade.php already
     * assumes when this function does not exist.
     *
     * @return string Logo URL with version query string
     */
    function getOrgLogoUrl(): string
    {
        $docRoot = public_path();

        $svgRel = getConfigValue('org_logo_svg');
        if (!empty($svgRel)) {
            $absSvg = $docRoot . '/' . ltrim($svgRel, '/');
            if (is_file($absSvg)) {
                $v = @filemtime($absSvg) ?: time();
                return $svgRel . '?v=' . $v;
            }
        }

        $logoRel = getConfigValue('org_logo');
        if (!empty($logoRel)) {
            $abs = $docRoot . '/' . ltrim($logoRel, '/');
            if (is_file($abs)) {
                $v = @filemtime($abs) ?: time();
                return $logoRel . '?v=' . $v;
            }
        }

        // ⚠️ .svg, AND THE FILE IS NOW THERE. This returned '/assets/img/logo.png'
        // unconditionally when nothing was configured -- it even asked is_file()
        // and returned the path regardless -- against a public/assets/img that
        // did not exist, so every page 404ed twice for a mark nobody had drawn.
        $fallbackRel = '/assets/img/logo.svg';
        $fallbackAbs = $docRoot . $fallbackRel;
        $v = is_file($fallbackAbs) ? (@filemtime($fallbackAbs) ?: time()) : time();
        return $fallbackRel . '?v=' . $v;
    }
}

if (!function_exists('getOrgSquareLogoUrl')) {
    /**
     * Returns the square variant of the workspace's mark, or '' when none is
     * configured.
     *
     * ⚠️ IT DOES NOT FALL BACK to getOrgLogoUrl(), unlike its neighbour. The
     * caller has to be able to tell "they uploaded a square mark" from "they
     * did not": the collapsed rail crops the wide logo to a square when there
     * is no square asset, and a fallback would hand it a wordmark it would
     * then crop again to the same smear the crop exists to avoid.
     *
     * @return string Square logo URL with a ?v=mtime cache-buster, or ''
     */
    function getOrgSquareLogoUrl(): string
    {
        $docRoot = public_path();

        $rel = getConfigValue('org_logo_square');
        if (empty($rel)) {
            return '';
        }

        $abs = $docRoot . '/' . ltrim($rel, '/');
        if (!is_file($abs)) {
            return '';
        }

        return $rel . '?v=' . (@filemtime($abs) ?: time());
    }
}

// ----------------------------------------------------------------------
// MODULE HELPERS
// ----------------------------------------------------------------------

if (!function_exists('currentModuleChrome')) {
    /**
     * Resolve a request path to the display name and icon of the module that
     * owns it, by matching against each configured module's base URL.
     *
     * ⚠️ NEITHER NAMED CALLER STILL EXISTS. This was shared by
     * app-sidebar.blade.php (desktop rail heading) and app-mobile-title.blade
     * .php (the <960px title) — the reason the loop lived here rather than
     * being copied into both. app-mobile-title.blade.php went with Phase 8's
     * header deletion; app-sidebar.blade.php went when the React chrome took
     * over the rail and the Blade layout chain that drew it was deleted. No
     * other view calls this function today — confirmed by grepping
     * `currentModuleChrome` across app/ and resources/ — so it is currently
     * dead code, left rather than removed because deleting a helper function
     * was outside the scope of the change that orphaned it.
     *
     * Sentient OS defaults $modules to getSystemModulesConfig(), reading a
     * multi-module registry that does not exist here — this app has exactly
     * one module. So the default is a single-entry list describing Tasks,
     * built from TasksNavigation::prefix() (so the URL cannot drift from the
     * routes it actually owns) and the existing 'app.module_name'
     * translation. $modules stays injectable, for tests and for the day a
     * second module is extracted into this app.
     *
     * @param string $requestPath Request URI; query string and trailing slash tolerated.
     * @param array<int, array{url: string, name: string, icon: string}>|null $modules
     *        Module config. Defaults to a single Tasks entry; injectable for tests.
     * @return array{name: string, icon: string} Empty strings when nothing matches.
     */
    function currentModuleChrome(string $requestPath, ?array $modules = null): array
    {
        if ($modules === null) {
            $modules = [
                [
                    'url'  => TasksNavigation::prefix(),
                    'name' => __('app.module_name'),
                    'icon' => 'fas fa-list-check',
                ],
            ];
        }

        $path = rtrim(parse_url($requestPath, PHP_URL_PATH) ?: '', '/');

        foreach ($modules as $module) {
            $base = rtrim(parse_url($module['url'] ?? '', PHP_URL_PATH) ?: '', '/');
            if ($base !== '' && str_starts_with($path, $base)) {
                return [
                    'name' => (string) ($module['name'] ?? ''),
                    'icon' => (string) ($module['icon'] ?? ''),
                ];
            }
        }

        return ['name' => '', 'icon' => ''];
    }
}

// ----------------------------------------------------------------------
// MIGRATION HELPERS
// ----------------------------------------------------------------------

// ----------------------------------------------------------------------
// AUTH HELPERS
// ----------------------------------------------------------------------

if (!function_exists('guestLoginRedirectUrl')) {
    /**
     * Where to send an unauthenticated browser that hit a staff-only URL.
     *
     * Sentient OS gates the target behind an admin-login path-obfuscation
     * feature (adminLoginMayBeDisclosed(), adminLoginObfuscated(),
     * requestHasAdminLoginMarker()) that this app does not have: there is one
     * login route, named 'login' (see routes/web.php), and nothing hides its
     * path. So the target here is always route('login').
     *
     * ANCHORED ON THE APP HOST when the request arrived on a different host.
     * route()/url() build from the incoming request root, so a request that
     * reached this app on a host other than config('app.url') would otherwise
     * bounce the browser back to whatever host it just came in on rather than
     * the app's real one. This app has no vanity/custom-domain middleware
     * today, so the branch is currently unreachable in practice — kept
     * because it costs nothing and the one real caller
     * (AdminAuthService::redirectToLogin()) is written to assume it.
     *
     * @param \Illuminate\Http\Request|null $request Defaults to the current request.
     * @return string
     */
    function guestLoginRedirectUrl(?\Illuminate\Http\Request $request = null): string
    {
        $request ??= request();

        $target = route('login');

        $appHost = strtolower((string) parse_url((string) config('app.url'), PHP_URL_HOST));
        $requestHost = strtolower((string) $request?->getHost());

        if ($appHost !== '' && $requestHost !== '' && $appHost !== $requestHost) {
            $path = (string) parse_url($target, PHP_URL_PATH);
            return rtrim((string) config('app.url'), '/') . ($path === '' ? '/' : $path);
        }

        return $target;
    }
}

if (!function_exists('inReaderZone')) {
    /**
     * A stored instant, drawn on the clock of the person reading it.
     *
     * ⚠️ THE VIEWS HAD NO WAY TO ASK THIS, WHICH IS WHY THEY DID NOT. A Blade
     * that writes `{{ $file['uploaded_at']->format('d/m/Y H:i') }}` formats an
     * Eloquent-cast Carbon, and Eloquent casts in `app.timezone` — the STORAGE
     * zone, UTC. So every timestamp on a page was a UTC clock printed beside
     * dates that App\Support\Clock draws in the reader's own: two zones on one
     * screen, neither of them labelled. See
     * dev-docs/2026-09-02-pijuapp-time-zones.md.
     *
     * ⚠️ FOR AN INSTANT, NOT A CALENDAR DATE. A task due on the 3rd is due on
     * the 3rd in every zone there is, and putting `due_date` through this would
     * move it to the 2nd for anybody west of the reading zone. The rule is the
     * column: `timestamptz` yes, `date` never.
     *
     * ⚠️ A BARE STRING IS READ AS UTC, which is what the database hands back
     * and what `app.timezone` says PHP should assume. Anything unparseable
     * comes back as written rather than as an empty cell, so a value that is
     * wrong stays visible instead of vanishing.
     *
     * @param \DateTimeInterface|string|int|null $when
     * @param string|null $format Any `date()` format. Null (the default)
     *        draws the translated `j M Y` date — the same unambiguous,
     *        named-month shape `AiUsageController::drawn()` and
     *        `ReadsWeekCloseFacts::closedLine()` already print — beside this
     *        reader's own clock label, 24h or 12h (plan D3/D9), rather than a
     *        fixed `H:i`; the week-start-and-time-format plan calls this "the
     *        inReaderZone() default change". A caller needing the raw 24h
     *        wire shape (a comparison, a stored form) still passes one,
     *        `'Y-m-d H:i'` and `'H:i:s'` among them.
     *
     *        ⚠️ IT USED TO BE `d/m/Y`, WHICH IS AMBIGUOUS IN THE ONE LINE
     *        THAT MATTERS: "05/09/2026" is 5 September here and 9 May to a
     *        reader who says m/d/Y. `SendAddressChangeNotice::when()`'s own
     *        docblock records the same defect and the same fix — a named
     *        month rather than the system's dead `system_date_format`
     *        default, which was `d/m/Y` too and nowhere actually configured.
     * @return string '' when there is nothing to draw.
     */
    function inReaderZone($when, ?string $format = null): string
    {
        if ($when === null || $when === '') {
            return '';
        }

        try {
            $moment = $when instanceof DateTimeInterface
                ? $when
                : (is_int($when) ? new DateTime('@' . $when) : new DateTime((string) $when));
        } catch (Throwable) {
            return is_string($when) ? trim($when) : '';
        }

        $resolved = (new DateTime('@' . $moment->getTimestamp()))->setTimezone(Formatter::readerTimezone());

        if ($format !== null) {
            return $resolved->format($format);
        }

        return \Illuminate\Support\Carbon::instance($resolved)->translatedFormat('j M Y')
            . ', ' . Formatter::clock($resolved->format('H:i'));
    }
}

if (!function_exists('readerToday')) {
    /**
     * Midnight today, on the clock of the person reading the page.
     *
     * ⚠️ THE EDGE, NOT A DEFAULT. {@see \App\Services\DueLabel},
     * {@see \App\Services\DueBucket} and {@see \App\Services\TaskGrouping} each
     * used to answer "is this today?" from a `?Carbon $today = null` parameter
     * that fell back to `Carbon::now()` — the PROCESS clock — so a caller who
     * forgot to pass a day still got rows back, labelled against the server's
     * midnight instead of the reader's. A wrong answer that returns results is
     * the shape every bug in dev-docs/2026-09-02-pijuapp-time-zones.md had. The
     * parameter is required on all three now, and this is what a leaf with
     * genuinely no reader in scope passes.
     *
     * ⚠️ SO IT IS FOR LEAVES ONLY. A caller that already holds the reader —
     * a controller with `HostClock::nowFor($adminId)`, a service with its own
     * `now()` — THREADS THAT, and must not call this instead: two resolutions
     * of one person's day on one page is how `?view=board` and `?view=list`
     * came to disagree about which day it was
     * ({@see \App\Services\MineWire::listGroupsDerived()}). This exists for
     * Blade partials and field formatters, which are handed a value and never
     * a person.
     *
     * ⚠️ AND IT IS THE READER'S MIDNIGHT, NOT UTC MIDNIGHT SHIFTED. The zone
     * comes from {@see \App\Support\Formatter::readerTimezone()} — the same one
     * answer {@see inReaderZone()} draws stamps in — so a page cannot print a
     * time in one zone and bucket it in another.
     *
     * @return \Illuminate\Support\Carbon Midnight, in the reader's own zone.
     */
    function readerToday(): \Illuminate\Support\Carbon
    {
        $userId = (int) (auth()->id() ?? 0);

        if ($userId > 0) {
            try {
                return \Illuminate\Support\Carbon::instance(
                    app(\App\Contracts\HostClock::class)->nowFor($userId)
                )->startOfDay();
            } catch (Throwable) {
                // Container not booted, or no binding — fall through to the
                // reading default, which is what a reader with no row gets.
            }
        }

        return \Illuminate\Support\Carbon::now(Formatter::readerTimezone())->startOfDay();
    }
}

/**
 * Where a board lives, for a Blade template holding one.
 *
 * ⚠️ TWELVE `href="/{{ $space->id }}"`s ARE WHY THIS EXISTS. The board moved
 * from `/13` to `/spaces/13-marketing-site`, and a template writing the path by
 * hand is a template that will still be writing the old one after the next
 * move — the name slug in particular is read out of `spaces.name` and cannot be
 * spelled in markup without repeating the slug rules everywhere.
 *
 * Takes a model, an array or a bare id, because the strip on the front page
 * carries Space models, the stats page carries arrays, and some callers have
 * only the number. {@see \App\Support\SpacePath}.
 *
 * @param mixed $space A Space model, an array with `id` (and optionally
 *        `name`), or an id.
 * @param string $tail Anything under the board — `/settings`, `?view=trash`.
 * @return string
 */
if (! function_exists('space_path')) {
    function space_path(mixed $space, string $tail = ''): string
    {
        if (is_array($space)) {
            $id = (int) ($space['id'] ?? 0);
            $name = $space['name'] ?? null;
        } elseif (is_object($space)) {
            $id = (int) ($space->id ?? 0);
            $name = $space->name ?? null;
        } else {
            $id = (int) $space;
            $name = null;
        }

        return SpacePath::for($id, $name === null ? null : (string) $name) . $tail;
    }
}
