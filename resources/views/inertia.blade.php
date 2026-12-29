{{--
    The root view every Inertia page renders through.

    ⚠️ IT IS A STANDALONE DOCUMENT NOW, AND EXTENDS NOTHING. It used to extend
    `app.layouts.admin` with a `reactShell` flag of true, and that extended
    `layouts/admin.blade.php` — a two-layer chain written when this product was
    a tree of Blade pages that all wore the same chrome. There are no Blade
    pages left: `4644ffcf port(join): the last Blade application page crosses`
    took the last one, and from that commit this file was the ONLY view in the
    tree extending either layout. A layout with one extender is not a layout;
    it is an indirection, and one that hid real things — half of what the two
    files still contained was reachable only through guards this view's own
    `reactShell => true` made permanently false, so reading either file told
    you almost nothing about what a React page actually receives. Everything
    that IS still live is written out below, in the order the two layouts
    emitted it, and both files are deleted in the commit that follows this one.

    ⚠️ WHICH MEANS THE ORDER BELOW IS THE CONTRACT, NOT A TIDY ARRANGEMENT.
    `@vite` emits deferred modules, so DOCUMENT ORDER IS EXECUTION ORDER, and
    three separate arguments in this file depend on it: the locale strings go
    first (nothing may call `t()` before them), the Reverb entry goes
    above every script that reads `window.echo`, and `touch-inputs.css` goes
    last among the stylesheets because it wins ties. The chain reached that
    order through two `@push`/`@stack` pairs — a child's pushes come out ABOVE
    its layout's — and a standalone document has no stack, so the sequence is
    written out by hand. Insert nothing in the middle without reading the note
    that sits above the line you are moving past.

    ⚠️ NAMED `inertia`, NOT `app`. Inertia's default root view is `app`, and
    `resources/views/app/` is this product's entire page tree — a root template
    at `resources/views/app.blade.php` would sit beside a directory of the same
    name and resolve from `view('app')` while every page resolves from
    `view('app.something')`. Both work; one of them is readable.
    `AppServiceProvider` sets this name.

    ⚠️ THE PAGE'S OWN CHROME COMES FROM PROPS, because there is one root view
    for every screen. A Blade page said `@extends(…, ['moduleApp' => true])` in
    its own file; an Inertia page has no file here to say it in, so it passes
    `appShell` and `title` and this reads them. `appShell` rather than
    `moduleApp`: the word `module` is a Sentient OS remnant and each name
    crosses as its screen does — see
    dev-docs/2026-09-05-pijuapp-react-frontend.md §12.

    ⚠️ AND `title` IS RENDERED HERE **AND** KEPT IN STEP BY THE SCREEN. This
    template runs once per document; an Inertia visit changes the page without
    re-rendering it, so a second React screen would leave the browser tab
    naming the screen you left. `useChrome()` writes `document.title` on every
    visit — see resources/js/web/chrome/useChrome.ts.

    ⚠️ AND THE JSON BELOW IS ENCODED WITH JSON_HEX_TAG (PLUS JSON_HEX_AMP,
    JSON_HEX_APOS AND JSON_HEX_QUOT) — NOT PROTECTED BY BLADE'S OWN ESCAPING,
    WHICH NEVER RUNS ON IT. The `<script data-page="app">` body is JSON, and
    JSON inside a `<script>` element is parsed by the HTML tokenizer as script
    data, not as an attribute value, so `{{ }}`'s htmlspecialchars is not what
    guards a prop here — `{{ }}` is never called on this string at all.
    `json_encode`'s default flags escape `/`, so a literal `</script>` cannot
    appear, but they leave `<` untouched, and the tokenizer does not need a
    real tag to go wrong: `<!--` inside script data alone enters the "script
    data escaped" state, and a following `<script` enters "script data double
    escaped" — after which the document's own closing `</script>` no longer
    closes the element, `getElementById('app')` returns null, and the page
    renders blank. `/system/log` prints raw log lines a request wrote, so
    `<!--<script>` reaching this document through a log entry's message is
    not hypothetical — see tests/Feature/SystemLogTest.php. `JSON_HEX_TAG`
    rewrites every `<` and `>` in the encoded string as a six-character
    unicode escape (backslash, u, 0, 0, 3, C or E), so neither character can
    appear literally in the JSON text at all; the other three flags do the
    same for `&`, `'` and `"`. Drop any one of the four and this argument
    stops holding.

    ⚠️ A FIFTH FLAG, JSON_UNESCAPED_UNICODE, RIDES ALONG WITH THOSE FOUR, AND
    GUARDS NOTHING. Left off, every non-ASCII byte in a prop — an accented
    word in a translated sentence, a workspace name typed outside ASCII —
    would leave PHP as `\uXXXX` instead of itself; a browser reads the two
    forms back identically, but a human reading page source, or a test
    asserting the sentence rather than its escape, does not. It touches none
    of `<`, `>`, `&`, `'`, `"` — the five bytes the four `JSON_HEX_*` flags
    above exist for — so it takes nothing away from that argument.
    `InertiaFitsTheLayoutTest` pins all five flags on this view and on
    `inertia-auth.blade.php`, which carries the same flag for the same
    reason.

    ⚠️ AND `inertia-auth.blade.php` IS THE OTHER STANDALONE ROOT VIEW, for the
    sign-in host's guest screens. It has been its own `<html>` since Phase 7.
    This file is not modelled on it and must not be folded into it: that one
    serves somebody who is nobody yet, carries no session, no tenant, no
    machinery and no chrome, and it is server-rendered while an application
    page never is (`resources/js/pages/inertia.tsx` writes no
    `data-server-rendered`, so `createRoot()` is always the branch taken).
--}}
@php
    /** @var array<string, mixed> $page */
    $inertiaProps = (array) ($page['props'] ?? []);
    $inertiaAppShell = (bool) ($inertiaProps['appShell'] ?? false);
    $inertiaSection = \App\Services\TasksNavigation::sectionFor(request()->getPathInfo());

    // ⚠️ WHETHER THE CONFIRM-EMAIL STRIP WILL DRAW IS DECIDED HERE TOO, AND
    // FOR THE SAME REASON THE SKELETON NEEDS IT BELOW: `#app`'s first paint
    // has no banner in it (see the docblock above `<div id="app">`), so on an
    // account with an unconfirmed email the page used to grow by the strip's
    // height the instant React mounts and draws `ConfirmEmailBanner.tsx` —
    // exactly the jump `resources/css/app.css`'s `body:has(#confirm-email-banner)`
    // floor exists to prevent, and it prevents it only when something with
    // that id is already on the page before the jump. `chrome.confirmEmail`
    // is the one fact that decides it: null for a confirmed account or a
    // guest, an array otherwise — `App\Services\Chrome::confirmEmailBanner()`
    // (app/Services/Chrome.php:1011-1075) is the method that resolves it, and
    // `chrome` is a shared Inertia prop (`HandleInertiaRequests::share()`),
    // already resolved into `$page['props']` by the time this view runs. So
    // this reads the SERVER's own answer — the same one `Shell.tsx:189`'s
    // `chrome.confirmEmail ?? null` reads — rather than asking the question a
    // second time in a different language.
    $confirmEmailReserved = ($inertiaProps['chrome']['confirmEmail'] ?? null) !== null;

    // ⚠️ THE WORKSPACE-DELETION BANNER GETS THE SAME TREATMENT, ONE LEVEL
    // DOWN: the old Blade first paint drew `@include('app.partials.
    // workspace-deletion-banner')` inside `.app-page`, between the bar and
    // `.app-section`, and `Shell.tsx:357` draws `<Banner banner={chrome.banner}>`
    // (`resources/js/web/chrome/Banner.tsx`) in that same slot the instant
    // React mounts — so an unreserved skeleton grows by the banner's height
    // the moment React commits, on any account whose ACTIVE workspace is
    // scheduled for deletion. `chrome.banner` is the fact that decides it,
    // resolved the same way `chrome.confirmEmail` is: null on the common
    // path, an array once `App\Services\WorkspaceDeletion::schedule()` has
    // written the active workspace's `delete_after` —
    // `App\Services\Chrome::banner()` (app/Services/Chrome.php:973-987) is
    // the method, already resolved into `$page['props']` by the time this
    // view runs. This is a SEPARATE fact from `confirmEmail` above — one is
    // about the workspace, the other about the account — and a reader can be
    // shown both banners stacked, which is why each gets its own reservation
    // rather than one flag covering both.
    $workspaceBannerReserved = ($inertiaProps['chrome']['banner'] ?? null) !== null;

    // ⚠️ THE HEIGHT ITSELF SPLITS ON `$inertiaAppShell`, MEASURED RATHER THAN
    // COMPUTED — see the docblock beside the box itself, further down, for
    // the real numbers and how they were taken. In short: `.app-page` is a
    // flex column only on a work surface (`body.app`, app-chrome.css:170-171)
    // and a plain block everywhere else (app-nav.css:210-214), and a flex
    // item does not let a child's margin collapse through it the way a block
    // does — so the same markup measures taller inside the shell than it
    // does on a document page.
    $workspaceBannerHeight = $inertiaAppShell ? 84 : 44;

    // ⚠️ THE TIMEZONE STRIP IS DELIBERATELY *NOT* RESERVED THE SAME WAY, and
    // that is a finding, not an oversight. `chrome.timezone`
    // (Chrome.php:1092-1102) is never null — it always carries the stored
    // zone and the standing preference — but whether `TimezoneBanner.tsx`
    // draws anything turns on comparing that against
    // `Intl.DateTimeFormat().resolvedOptions().timeZone`, the DEVICE's own
    // zone, which only the browser can read. That component's own docblock
    // says so in as many words: "THIS HAS NO BLADE TWIN... whether to show it
    // turns on the DEVICE's zone... the server has nothing to paint." There is
    // no server-side fact to gate a reserved box on — every account with a
    // stored zone would either never see the strip (most readers, whose
    // device already agrees with what is stored) or see it decided by a
    // guess this file has no way to make correctly. Reserving space for a
    // strip that mostly never draws would itself BE the jump this change
    // exists to prevent, so the skeleton draws nothing for it; the strip's
    // own mount is, correctly, the first moment anybody — including this
    // document — knows whether it is needed.

    // ⚠️ THE APPEARANCE ANSWERS ARE RESOLVED HERE BECAUSE THE COMPOSER THAT
    // USED TO DO IT CANNOT REACH THIS DOCUMENT ANY MORE.
    // `TasksServiceProvider::composeAppearance()` registers
    // `View::composer('app.layouts.admin', …)` — it is bound to a view NAME,
    // and the moment this file stopped rendering that view the composer
    // stopped running on every React page in the product. Nothing would have
    // failed: `data-theme`/`data-accent` would simply never be written, so a
    // reader who chose light on a dark phone would get dark; and the three
    // appearance body classes (compact density, muted colours, reduced
    // motion) would never be on the body at all, because
    // `Shell.tsx`'s `syncBodyClass()` adds only the SCREEN's own `bodyClass`
    // prop and `app-chrome` — it has never added these, and never had to,
    // because Blade had already put them there and nothing removes them.
    //
    // So the composer's body is restated here, exactly: the same guard on a
    // signed-out reader, the same three calls, the same append-never-replace
    // rule for the class list. It is nine lines rather than a second
    // implementation — every decision still belongs to
    // `App\Services\AppearancePreference`, which is where the class map and
    // the "system is the absence of the attribute" rule live.
    $appearanceReader = (int) (\Illuminate\Support\Facades\Auth::id() ?? 0);
    $appearanceAnswers = $appearanceReader === 0
        ? []
        : app(\App\Services\AppearancePreference::class)->forAdmin($appearanceReader);

    // ⚠️ THE SAME GUEST-GUARD SHAPE AS APPEARANCE, ABOVE, AND FOR THE SAME
    // REASON — dev-docs/2026-09-25-week-start-and-time-format.md §5.
    // `data-week-start`/`data-clock` are what `web/picker.ts`'s vanilla
    // `monthGrid()`/clock faces read before React mounts, and what the small
    // navigation-sync effect (`resources/js/pages/inertia.tsx`) re-writes from
    // the shared `reader.region` prop on every Inertia visit after that —
    // Blade renders only on a full load, so this is the ONLY moment these two
    // attributes get their first values from PHP.
    $regionReader = $appearanceReader;
    $regionAnswers = $regionReader === 0
        ? \App\Services\RegionPreference::normalize(null)
        : app(\App\Services\RegionPreference::class)->forUser($regionReader);
    $weekStartAttribute = $regionReader === 0
        ? \App\Services\RegionPreference::isoDay($regionAnswers['week_start'])
        : app(\App\Services\RegionPreference::class)->firstDay($regionReader);
    $clockAttribute = \App\Services\RegionPreference::resolveClock(
        $regionAnswers['time_format'],
        app()->getLocale()
    );

    $themeAttribute = \App\Services\AppearancePreference::themeAttribute($appearanceAnswers);
    $accentAttribute = \App\Services\AppearancePreference::accentAttribute($appearanceAnswers);
    $contrastAttribute = \App\Services\AppearancePreference::contrastAttribute($appearanceAnswers);
    $textSizeAttribute = \App\Services\AppearancePreference::textSizeAttribute($appearanceAnswers);
    $blackAttribute = \App\Services\AppearancePreference::blackAttribute($appearanceAnswers);

    // ⚠️ THE BODY CLASS, COMPOSED THE WAY THE TWO LAYOUTS COMPOSED IT AND IN
    // THE SAME ORDER — the screen's own class, then the appearance answers,
    // then `app-chrome`, then the two conditional tokens. The whole
    // expression is `app/layouts/admin.blade.php:101-105`'s with its three
    // arguments substituted: `bodyClass` was
    // `(string) ($inertiaProps['bodyClass'] ?? '')`, `moduleApp` was
    // `$inertiaAppShell`, and `sectionNav` was the same
    // `TasksNavigation::sectionFor()` call resolved at :87.
    //
    // ⚠️ AND `resources/js/web/chrome/Shell.tsx`'s `syncBodyClass()` COMPUTES
    // THE SAME STRING IN TYPESCRIPT (Shell.tsx:161-174): `body.add(...own,
    // 'app-chrome')`, `body.toggle('app', appShell)`, `body.toggle(
    // 'tasks-section', section)`. The two must produce the same tokens or the
    // body says one thing on the document and another after the first visit —
    // that bug has already shipped once, and Shell.tsx's own docblock
    // (:126-135) is the record of it: an Inertia visit from Trash into the
    // system section left the body saying "work page", so the tab strip stood
    // beside the sidebar that already listed every tab. Found in a browser;
    // no suite renders a body. A token added on either side is added on both.
    //
    // ⚠️ THE ONE ASYMMETRY IS DELIBERATE AND IS NOT DRIFT: the appearance
    // classes below are Blade's alone. `Shell.tsx` receives the screen's
    // `bodyClass` prop, which does not carry them, and its cleanup removes
    // only the tokens it added — so the three appearance classes are written
    // once, here, and survive every visit.
    // ⚠️ A CLASS ON THE BODY MAY NEVER BE THE CLASS OF ANYTHING DRAWN INSIDE
    // IT. `app-chrome` says "this page wears the bar"; `<header class=
    // "app-bar">` IS the bar. The two were once one name and every element
    // rule written for the bar began matching the body: `display: flex`,
    // `height: 52px`, a border and a background, which turned `.app-shell`
    // into a 703px flex item at a 1280px window. `AppBodyClassTest` fails the
    // build on the next collision.
    $appearanceClasses = $appearanceReader === 0
        ? ''
        : \App\Services\AppearancePreference::bodyClasses($appearanceAnswers);

    $bodyClass = trim(
        trim((string) ($inertiaProps['bodyClass'] ?? '') . ' ' . $appearanceClasses)
        . ' app-chrome'
        . ($inertiaAppShell ? ' app' : '')
        . (!empty($inertiaSection ?? '') ? ' tasks-section' : '')
    );
@endphp
{{-- DOCTYPE must be first to keep the document in standards mode. --}}
<!DOCTYPE html>
{{-- ⚠️ `app()->getLocale()`, NOT `$currentLanguage`. Nothing ever passed that
     variable, so the fallback was the only branch that ran and every page
     declared itself English — to screen readers, to browser translation, and
     to the hyphenation rules, while the page itself rendered in Italian.

     ⚠️ `data-theme` ON `<html>`, AND ONLY FOR AN EXPLICIT CHOICE. "System" is
     the absence of the attribute, resolved by `prefers-color-scheme` inside
     tokens.css before first paint — no cookie, no round trip and no inline
     bootstrap script, which this document may not have (`@vite` defers, so an
     inline script would beat head-transport.js to the first request).

     ⚠️ ON THE ROOT AND NOT THE BODY, unlike the other three appearance
     answers: `color-scheme` counts only here, and the root's background is
     painted before `<body>` exists. --}}
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}"
      dir="{{ \App\Support\Locales::direction(app()->getLocale()) }}"
    @if (!empty($themeAttribute)) data-theme="{{ $themeAttribute }}" @endif
    @if (!empty($accentAttribute)) data-accent="{{ $accentAttribute }}" @endif
    @if (!empty($contrastAttribute)) data-contrast="{{ $contrastAttribute }}" @endif
    @if (!empty($textSizeAttribute)) data-text-size="{{ $textSizeAttribute }}" @endif
    @if ($blackAttribute) data-black @endif
    data-week-start="{{ $weekStartAttribute }}"
    data-clock="{{ $clockAttribute }}">
<head>
    <meta charset="UTF-8">
    {{-- ⚠️ NO `maximum-scale` AND NO `user-scalable=no`. Both were here once,
         and together they stop a phone pinch-zooming the page at all — a WCAG
         1.4.4 failure, and the thing somebody reaches for first when a 12px
         label is too small to read.

         ⚠️ AND THE LOCK WAS DOING A SECOND JOB. Safari zooms in when a form
         control with a font-size under 16px takes focus, and the lock was what
         suppressed that; plenty of controls here are `uk-form-small` at ~13px.
         touch-inputs.css, linked at the foot of this head, is what replaces
         it — 16px on every field on a coarse pointer. Removing that link puts
         the zoom-on-focus back, not the lock.

         ⚠️ `viewport-fit=cover` IS WHAT MAKES `env(safe-area-inset-*)` A
         NUMBER. Without it those functions resolve to 0 on every iPhone, and
         this codebase spends them in seven stylesheets — the bottom bar, the
         More sheet, the bug-report button, the Tasks bars. All of that
         reservation was inert until this attribute landed; the bar sat under
         the home indicator. --}}
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">

    {{-- ⚠️ INLINED, NOT `@include('partials.csrf')` — that partial was never
         part of this extraction and `resources/views/partials/csrf.blade.php`
         does not exist. The fetch/XHR patch layer the partial also loaded here
         DOES exist and is loaded in its place below
         (`resources/js/pages/head-transport.js`). --}}
    <meta name="csrf-token" content="{{ csrf_token() }}">
    {{-- Which editor this reader's boxes mount, "{engine} {collab}": read once per document by `web/editorBox.ts`. --}}
    <meta name="piju-editor" content="{{ \App\Services\EditorEngine::meta(Auth::user()) }}">

    {{-- ⚠️ THE STRINGS, AND THEY GO FIRST. Module scripts run in document
         order, so being the first `@vite` on the page is the whole of "before
         anything calls t()". The file is generated by `php artisan lang:js`
         from the `js` group of lang/{locale}/app.php — the same array `__()`
         reads — and the build runs the generator before Vite.

         ⚠️ THIS REPLACES `window.t`, WHICH THIS APPLICATION NEVER DEFINED. The
         map it read was built by the host application's own layout, populated
         only where a controller passed `$translations`. That layout did not
         come across, so every browser string in the product had been falling
         back to its English literal — in Italian and in Spanish, on every
         page, with nothing failing. See
         dev-docs/2026-09-01-pijuapp-separation-design.md §9a. --}}
    @vite('resources/js/lang/' . app()->getLocale() . '.js')
    @vite('resources/js/pages/head-transport.js')

    {{-- Read by resources/js/offline-outbox.js and resources/js/web/offline/cache.ts. --}}
    <meta name="current-admin-id" content="{{ Auth::id() ?? 0 }}">
    {{-- ⚠️ ONE LITERAL, WHERE THE CHAIN HAD TWO HALVES. `layouts/admin.blade
         .php:93` yielded a `title` section that this file defined at its own
         :114; there is no section to yield now, so the prop is read straight
         into the element. `useChrome()` rewrites it on every Inertia visit —
         see the docblock above. --}}
    <title>{{ (string) ($inertiaProps['title'] ?? '') }} - {{ config('app.name') }}</title>

    {{-- ⚠️ SVG FOR THE TAB, RASTER FOR EVERYTHING ELSE. Every modern browser
         takes an SVG in `rel="icon"`, which is why the tab was always right —
         but iOS has NEVER supported SVG for `apple-touch-icon`, so Add to Home
         Screen fell back to a screenshot of the page. The PNGs come from
         `scripts/build-icons.php`, drawn from the same shape favicon.svg draws.

         ⚠️ AND favicon.ico IS A REAL ICON. Browsers request that path by
         convention whatever the `<link>` says, so the fallback every one of
         them reaches for used to be a 200 with no image in it.

         ⚠️ `versionedAsset()` AND NEVER A BARE PATH: Cloudflare caches
         everything under public/ per host for four hours, so a bare path
         serves the pre-deploy file to anybody who loaded the old one. --}}
    <link rel="icon" href="{{ versionedAsset('/favicon.svg') }}" type="image/svg+xml">
    <link rel="icon" href="{{ versionedAsset('/favicon.ico') }}" sizes="32x32">
    <link rel="apple-touch-icon" href="{{ versionedAsset('/apple-touch-icon.png') }}">

    {{-- ⚠️ THE MANIFEST IS WHAT MAKES IT AN APP RATHER THAN A BOOKMARK.
         Without it, Add to Home Screen on Android has no name, no icon set, no
         standalone display and no theme colour — and Chrome will not offer to
         install at all, however good the service worker is. --}}
    <link rel="manifest" href="{{ versionedAsset('/site.webmanifest') }}">

    {{-- ⚠️ THE BROWSER CHROME FOLLOWS THE THEME, and it cannot do that with one
         line. A `media` attribute is the only way to answer "system", and it is
         the WRONG way to answer an explicit choice — a reader who picked light
         on a dark phone would get a dark address bar over a light page. So an
         explicit answer emits one unconditional line and the absence of one
         emits the pair. `site.webmanifest` is a static file and its
         `theme_color` cannot follow; it only paints the splash while an
         installed app starts, so it stays the product's indigo for everybody. --}}
    {{-- ⚠️ THE DARK GROUND FOLLOWS `data-black` TOO — `blackAttribute()` is
         `true` only in the dark theme, so a reader with pure black on gets a
         pure black address bar, not the ordinary dark paper underneath it. --}}
    @php $darkMetaPaper = $blackAttribute ? config('theme.dark-black.paper') : config('theme.dark.paper'); @endphp
    @if (($themeAttribute ?? null) === 'dark')
        <meta name="theme-color" content="{{ $darkMetaPaper }}">
    @elseif (($themeAttribute ?? null) === 'light')
        <meta name="theme-color" content="{{ config('theme.light.accent') }}">
    @else
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="{{ config('theme.light.accent') }}">
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="{{ $darkMetaPaper }}">
    @endif

    <meta name="mobile-web-app-capable" content="yes">

    {{-- ⚠️ STILL NEEDED FOR iOS BELOW 16.4, which reads neither `display` nor
         `short_name` out of the manifest, and knows only the `apple-` spelling
         — which every other browser now warns is deprecated in favour of the
         line above. On anything newer both lines are redundant and harmless. --}}
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="PiJu">

    {{-- ⚠️ UIKIT FIRST, BEFORE EVERY PAGE STYLESHEET, and the order is the
         rule rather than a habit: on a tie the later sheet wins, so a rule of
         ours has to be able to beat UIkit's and not the other way round. The
         consequence AGENTS.md draws from that still holds — never set `display`
         on an element UIkit controls, because `.uk-drop { display: none }` is
         not `!important` and a `display: flex` of ours leaves a dropdown drawn
         open with UIkit's own open/close inert.

         ⚠️ STILL LOAD-BEARING ON A REACT DOCUMENT, WHICH IS EASY TO DOUBT NOW
         THAT NO BLADE PAGE EXISTS. Five vanilla windows are included at the
         foot of this file — the task dialogs, the prompt dialog, the repeat
         editor, the event detail and the search modal — and every one of them
         is `uk-*` markup driven by uikit.min.js. Remove this and they are
         plain, always-open boxes with no show/hide behaviour at all. --}}
    <link rel="stylesheet" href="{{ versionedAsset('/assets/css/uikit.min.css') }}">

    {{-- ⚠️ THE PALETTE, AND BEFORE EVERY SHEET OF OURS. Generated from
         config/theme.php by `php artisan theme:css`, which the build runs first
         (see package.json) — a build that skipped it dies here on the manifest
         rather than serving an unpainted application.

         ⚠️ AFTER UIKIT AND NOT BEFORE, like everything else of ours: on a tie
         the later sheet wins, and these are the values a rule of ours resolves.

         ⚠️ AND uikit-theme.css IMMEDIATELY AFTER, because UIkit is a LIGHT
         theme we do not control: a compiled LESS build with almost no custom
         properties, which under a dark `--paper` draws white inputs, white
         dropdowns and a white off-canvas. That sheet restates the colours of
         the fourteen components these views actually use — colour only, never
         `display`. --}}
    @vite(['resources/css/tokens.css', 'resources/css/uikit-theme.css'])

    {{-- ⚠️ AND piju-ui.css, WHICH IS NOT A PAGE STYLESHEET AND MUST NOT BECOME
         ONE. It holds the keyboard focus ring for every control `@piju/ui`
         renders — the one thing react-native-web cannot draw for itself,
         because `:focus-visible` is not a state React Native has. Every React
         island needs it, and so does the settings dialog, which is portalled
         to `document.body` outside any page's own container. --}}
    @vite(['resources/css/piju-ui.css'])

    {{-- ⚠️ admin-footer.css IS A SHEET AND NOT THE COMPONENT'S OWN `<style>`,
         because `Footer.tsx` is React and a `<style>` inside a cleared first
         paint would go with it. It stays for the same reason user-menu.css
         does: both are read by markup `resources/js/web/chrome/` draws.

         ⚠️ admin-header.css IS NOT IN THIS ARRAY ANY MORE, AND THAT IS THE ONE
         ASSET THIS FILE DROPS. `components/admin-header.blade.php` and the
         `components/app-header.blade.php` it wrapped were both deleted at
         Phase 8, and every selector in the sheet is theirs: I extracted all 70
         class names in it and grepped `resources/js` and `resources/views` for
         each one. Seven matched, six of them substrings of a filename
         (`blade`, `css`, `js`, `min`, `php`, `open`), and the seventh —
         `.user-menu-dropdown`, which React does draw — appears in that file
         only inside a comment; the two rules near it are scoped to
         `.header-container` and `.software-header`, neither of which is in the
         tree at all. The FILE IS GONE, not merely unlinked: it is deleted from
         `resources/css/` in this same change, and its entry in
         `ThemeTokensTest`'s per-file colour budget went with it
         (`tests/Feature/ThemeTokensTest.php:82-88` — "removed rather than left
         stale", the same rule every other retired sheet in that list follows).
         Nothing reads it and nothing links it any more. --}}
    @vite(['resources/css/modals.css', 'resources/css/user-menu.css', 'resources/css/admin-footer.css'])

    {{-- ⚠️ FONT AWESOME, AND IT IS NOT ONLY THE VANILLA'S. `Shell.tsx`,
         `Rail.tsx`, `AppBar.tsx`, `UserMenu.tsx` and `SectionSidebar.tsx` all
         draw `fas fa-*` glyphs directly (`Shell.tsx:348` is the section's back
         arrow), and every icon-only control in the chrome is one of them. A
         control with no glyph and no label is a control nobody can use. --}}
    <link rel="stylesheet" href="{{ versionedAsset('/assets/fontawesome/css/all.min.css') }}">

    {{-- ⚠️ THE DISPLAY FACES, FROM OUR OWN MIRROR AND NEVER GOOGLE'S CDN. A
         CDN font fetch hands the visitor's IP address, User-Agent and Referer
         to Google before any consent has been asked for. Files come from
         `php artisan fonts:sync`. --}}
    {!! googleFontStyle([
        'Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,500;0,9..144,600;0,9..144,700',
        'Hanken+Grotesk:wght@400;500;600;700;800',
    ]) !!}

    {{-- ⚠️ UIKIT'S SCRIPT, AND NEITHER ICON BUNDLE. Upstream loads three;
         the other two are icon-definition bundles, 82 KB between them, for the
         `uk-icon` component. This application uses `uk-icon` zero times,
         measured rather than assumed: the icon set here is Font Awesome. --}}
    <script src="{{ versionedAsset('/assets/js/uikit.min.js') }}"></script>

    {{-- ⚠️ TOM SELECT IS GONE, AND THE PARAGRAPH THAT STOOD HERE ARGUED FOR
         KEEPING IT. It said "linking the skin alone is worse than linking none
         of it: a stylesheet for a control nobody builds" — and by round 6
         (2026-09-18) nobody built one. `resources/js/person-select.js` held
         the only `new TomSelect(...)` in the tree, and it never ran in THIS
         product at all: it enhanced `select[data-person-select]`, an attribute
         no Blade view, controller or React component here has ever emitted.
         It came across from Sentient OS for modules — Ticketing, Entities,
         DonorCare — that PiJu does not have. So 60 KB of vendor — 51,804
         bytes of script and 9,913 of stylesheet, measured at `39da4fac` — was
         fetched and parsed on every page in the product to enhance nothing.
         PiJu's own assignee picker never went through it: `App\Services\
         PersonInitials` reaches React as props, and the faces are drawn by
         `ui/app/Avatar.tsx` and its pickers.

         ⚠️ AND `person-select.css` WENT WITH IT, WHICH WAS NOT THE FIRST
         ANSWER. This block said the stylesheet stayed because
         `.tasks-usage-pick` was live in it. Measured rather than assumed, that
         was wrong: the class appeared in that file exactly once, as
         `.tasks-usage-pick .ts-wrapper.workspace-select-control` — dead through
         the `.ts-wrapper` like everything else there — and the rules that
         actually draw it are `app.css:24577-24588`, which never moved. With
         the skin gone, the file held no live rule at all: its `.person-select-*`
         rows and `.person-disc` faces were what `person-select.js` and the
         deleted `person-disc.blade.php` / `team-disc.blade.php` built, and the
         picture is `ui/app/Avatar.tsx` now, which writes no class names. So an
         empty stylesheet was being fetched on every page in the product, and
         it is deleted rather than kept as a placeholder. --}}

    {{-- ⚠️ THE FIFTEEN APPLICATION SHEETS, AND `Shell.tsx`'s OWN DOCBLOCK
         (:13-20) NAMES THIS SET AS WHAT IT REUSES UNMODIFIED: "the
         stylesheets — app-sidebar.css, app-chrome.css, app-shell.css,
         user-menu.css, app-section.css — are untouched". The React chrome is
         class-for-class with the Blade chrome that is gone, so these are not
         legacy: they ARE the chrome's stylesheet. They arrived here through
         `@push('head-styles')` (app/layouts/admin.blade.php:497-499) landing
         in `@stack('head-styles')` (layouts/admin.blade.php:290), which is
         why they sit here and before touch-inputs.css.

         ⚠️ AND IT WAS SIXTEEN, ONE COMMIT AGO. `app-quick-add.css` sat
         between `gantt.css` and `app-plan-with-ai.css`; round 6 (2026-09-18)
         deleted it along with the vanilla quick-add module it styled.
         `ui/app/quickAdd/QuickAddBox.tsx` draws the composer now — Tier A,
         tokens and `StyleSheet.create`, no CSS file of its own, the same
         arrangement `app-plan-with-ai.css`'s own note describes for "Plan
         with AI" — so nothing replaced the sheet in this array; the count
         just dropped by one.

         ⚠️ THE ENTRY THEY USED TO SIT AFTER IS GONE. That clause read "after
         layouts-admin.js" until round 6 deleted it: both of its imports —
         `person-select.js` and `user-menu.js` — were modules nothing on a
         React page could reach, so the entry was left with no imports at all.
         The ORDER is unchanged by its removal; it never gave these sheets
         anything, and is named here only so a reader diffing this file does
         not go looking for a step that was removed rather than moved. --}}
    @vite(['resources/css/app-nav.css', 'resources/css/app-sidebar.css', 'resources/css/dispatch-shell.css', 'resources/css/app.css', 'resources/css/gantt.css', 'resources/css/app-plan-with-ai.css', 'resources/css/app-drawer.css', 'resources/css/app-chrome.css', 'resources/css/app-shell.css', 'resources/css/app-nav-transition.css', 'resources/css/app-offline.css', 'resources/css/app-section.css', 'resources/css/settings-dialog.css', 'resources/css/task-panel.css', 'resources/css/workspace.css'])

    {{-- ⚠️ LAST AMONG THE STYLESHEETS, and that is what makes it work. Every
         rule in it overrides a font-size somebody else set on the same
         control, and at equal specificity the later sheet wins. It exists
         because the viewport line above does not lock zoom: iOS zooms into any
         field under 16px, and this is what stops that. Nothing of ours may be
         linked below this line. --}}
    @vite(['resources/css/touch-inputs.css'])

    {{-- ⚠️ IN THE HEAD, AND IT IS THE ONE SCRIPT IN THIS PRODUCT THAT HAS TO
         BE. The product prerenders (see the speculation rules at the foot of
         this file), and four scripts consume one-shot sessionStorage state the
         moment they run — `web/chrome/flashStore.ts`, `app/keep-place.js`,
         `web/notePostIt/index.ts` and `web/taskUndo.ts` (verified by reading
         each one, not by the grep alone: all four call `when(…)` from their own
         top level / closing IIFE lines, which is what makes them LOAD-time
         readers rather than event-time ones).

         ⚠️ AND ONLY ONE OF THE FOUR STILL COMES THROUGH THE GLOBAL. Three of
         them — `flashStore.ts`, `taskUndo.ts` and, since the post-it port,
         `web/notePostIt/index.ts` — import `when` straight from
         `web/presented.ts`, so no load order can reach them. `keep-place.js` is
         the last of the four still vanilla and the last reader of
         `window.TasksPresented`, which this entry publishes for exactly it.
         Loaded below it the global would not exist yet — and a prerender would
         eat the restored scroll position silently, as it would have eaten the
         delivered flash, the reopened post-it or the delete's undo offer before
         the other three stopped depending on this tag's position.

         ⚠️ AND IT IS SAFE IN THE HEAD because it touches no DOM: two functions
         and one `document.prerendering` read, no element lookup.

         The meta beside it says whether the service worker at /sw.js may keep
         this product's pages; `offline-cache.js` UNREGISTERS and purges when
         it says 0 — see config/tasks.php for why the off switch is an env var. --}}
    <meta name="tasks-offline-cache" content="{{ config('tasks.offline_cache') ? '1' : '0' }}">
    @vite('resources/js/pages/app-head-presented.js')

    {{-- ⚠️ BUG-REPORT WIDGET STYLES IN `<head>`. The widget itself is
         mounted by `BugReportHost.tsx` from inside the React tree, and a
         `<link>` discovered from down there painted the button as a default
         browser button in the normal flow and then jumped it to its fixed
         corner — a visible reflow on every cold load. `BugReportHost.tsx`
         imports the same sheet, so this is two load sites for one asset and
         one download. --}}
    @vite(['resources/css/bug-report.css'])
</head>
{{-- ⚠️ NO `uk-background-muted`. It was UIkit's own light grey, set on the one
     element the theme has to own, and it beat `--paper` on every page — which
     is only invisible while the two agree. `MuteBeatsDarkTest` reads this tag. --}}
<body class="{{ $bodyClass }}">
<script data-page="app" type="application/json">{!! json_encode($page, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE) !!}</script>
{{-- ⚠️ THE ROOT ELEMENT IS WRITTEN BY HAND AND NOT BY `@inertia`. The
     directive renders the page as a JSON `<script data-page="app">` followed
     by an empty `<div id="app">` — but it encodes that JSON with none of the
     five flags above (vendor/inertiajs/inertia-laravel/src/Directive.php:24),
     which is the whole of the argument in this file's docblock. So the pair is
     written out, and the client reads the SCRIPT: a root carrying the page as
     an ATTRIBUTE is what an older adapter emitted, and a document written that
     way is `page.component` of null.

     ⚠️ WHAT IS INSIDE THE ROOT IS A SKELETON NOW, AND USED TO BE THE WHOLE
     BLADE CHROME. Until this commit the server drew the real rail, the real
     app bar, both banners and the footer in here, from the same partials every
     Blade page used, so that a cold load painted the chrome at once and
     `createRoot().render()` — `resources/js/pages/inertia.tsx:140`, which
     CLEARS this element's children on its first commit — swapped React's
     identical markup in underneath it. That bought a real thing, and it cost
     two: the server resolved the chrome twice on every document (once for this
     markup, once for the `chrome` prop), and roughly 1,800 lines of Blade had
     to keep drawing, class for class and glyph for glyph, what
     `resources/js/web/chrome/` draws — with no test comparing the two. The
     chrome is React's now, in one implementation, and what is left here is a
     shape.

     ⚠️ WHAT THE SKELETON MAY CONTAIN: boxes. The rail's band, the bar's band,
     and the empty section area — at the sizes and in the colours the real
     stylesheets already give them.

     ⚠️ WHAT IT MAY NOT CONTAIN, EVER: data of any kind — no workspace name, no
     reader, no counts, no pinned boards, no labels; no icon that means
     something; no behaviour, no handler, no `id` any script binds to. Anything
     with content in here is a second implementation of a React component, and
     a second implementation with no test between the two is exactly what this
     commit deletes. If you find yourself wanting to put a word in here, the
     answer is a skeleton row, or nothing.

     ⚠️ ONE DELIBERATE EXCEPTION TO "no id any script binds to", ADDED BELOW:
     the confirm-email placeholder's `id="confirm-email-banner"`. It is not a
     hook for BEHAVIOUR — nothing is bound to it, nothing reads its content,
     nothing is dispatched because it exists. It is there because
     `resources/css/app.css` already carries `:has(#confirm-email-banner)`
     selectors that key an existing layout reservation off that id's mere
     PRESENCE (see the docblock beside that element, further down), and this
     file may not add a new CSS selector of its own to reserve the same space
     a different way — editing app.css is out of scope for this change. The
     placeholder, id included, is gone from the document — along with the rest
     of this skeleton — before React's first commit finishes, so nothing ever
     gets the chance to bind to it.

     ⚠️ AND IT MUST OCCUPY THE SAME SPACE THE REAL CHROME DOES, which is why it
     borrows the real class names rather than inventing boxes. `.app-sidebar`
     is `width: var(--rail-width)` — 238px, declared on `.app-shell` at
     resources/css/app-sidebar.css:95, and `display: none` below 960px at :774,
     so the skeleton disappears on a phone exactly as the rail does.
     `.app-bar` is `height: var(--app-bar-h)` — 52px, resources/css/
     app-chrome.css:67, read at app-chrome.css:452. Both carry their own
     background and border from those same files. No number is written here.
     `Shell.tsx` draws `<aside className="app-sidebar">` (Rail.tsx:603 and
     SectionSidebar.tsx:127, the same element for both) and `<header
     className="app-bar">` (AppBar.tsx:217) into the same nesting, so the swap
     moves nothing.

     ⚠️ `aria-hidden`, because a screen reader must not be walked through four
     empty boxes. There is nothing in here to announce by design.

     ⚠️ NO BOTTOM BAR AND NO FOOTER IN THE SKELETON, AND THE TWO ARE DIFFERENT
     OMISSIONS. The phone's bottom bar is `position: fixed`, so drawing it
     early buys nothing and skipping it shifts nothing — and `.app-shell`
     already reserves its height (app-sidebar.css:747). The footer is a band of
     TEXT: its height is one line of 10pt plus 24px of padding, a number no
     token states, so a reserved band would be a number invented here and a
     coloured strip with nothing in it. `appShell` is still honoured, and by
     the mechanism that matters — it puts `app` on `<body>` above, which is
     what locks the shell to one viewport and drops `.app-page`'s gutter from
     the first paint; `Shell.tsx:362` hides the footer on the same flag.

     ⚠️ THE BAR ITSELF IS NOT RESERVED FOR ITS PHONE HEIGHT EITHER, AND THAT
     IS ARGUED THE SAME WAY THE FOOTER IS, NOT AN OVERSIGHT — investigated
     because below 960px `.app-bar` gives up its fixed `height: var(--app-bar-h)`
     for `height: auto; min-height: var(--app-bar-h); flex-wrap: wrap`
     (app-chrome.css:1097-1101), and the real, filled bar wraps its mark, the
     page's own name and its actions onto more than one row — "two lines,
     which is what the masthead it replaced did at this width"
     (app-chrome.css:1094), or "three or four rows by design" on a page
     carrying a settings tab strip (app-chrome.css:482). This skeleton's bar
     is a flat `--app-bar-h` (52px) at every width, so on a narrow DOCUMENT
     page — outside `body.app`, where nothing else in the column absorbs the
     difference — React mounting a wrapped bar pushes `.app-section` down by
     however many pixels the extra rows add: the same shape of jump as the
     ones reserved elsewhere in this file, confirmed rather than assumed.

     It stays unreserved because there is no number to reserve it WITH.
     `#confirm-email-banner` and the workspace-banner box, both further down
     this document, are each one deterministic line of SERVER-KNOWN text;
     this bar's extra rows are the workspace mark's own width, the page's own
     name — different on every route — and, on a subnav page, a second
     full-width tab strip that wraps again on its own. Stating a height here
     would be exactly the footer's mistake one paragraph up: a number no
     token states, invented in this file — and, unlike the footer's one fixed
     line, there would not even be a single right number to invent: a phone
     bar's row count depends on the page it is on.
     Which is also why the section back-row `.app-shell-main` opens with,
     below, IS reserved while this is only argued: its content is one fixed
     line of icon and label, never a route's own title, so a real number
     exists to reserve it with.

     ⚠️ THE ONE THING THE SKELETON CANNOT KNOW BY ITSELF IS WHETHER THE RAIL
     IS COLLAPSED. `Shell.tsx` reads `localStorage['sentientos.app-rail.collapsed']`
     synchronously in its first render (Shell.tsx:105-114), and the Blade rail
     used to do the same from an inline script inside the partial that is gone.
     Left unanswered, a reader who keeps the rail shut would see a 238px band
     (app-sidebar.css:95) become 3.5rem (app-sidebar.css:111-112) on mount,
     over the 0.18s `transition: width` app-sidebar.css:247 puts on it — so it
     is answered, by the small inline script immediately after this element.
     That script reads the SAME key the SAME way and toggles the SAME class
     `Shell.tsx:330` toggles (`.app-shell.is-rail-collapsed`), before this
     document gets a chance to paint. It draws nothing, decides no content and
     binds nothing — it sets one class from one already-stored fact and stops
     — which is why it is not the second implementation the rest of this
     docblock warns against: a second implementation is a second DECISION
     about what the chrome looks like, and "was this reader's rail open last
     time" is not a decision here, it is a fact already made and stored under
     a key `Shell.tsx` owns. --}}
<div id="app">
    @if ($confirmEmailReserved)
    {{-- ⚠️ A RESERVED BOX, NOT A BANNER — see the docblock above (and the
         `$confirmEmailReserved` computation at the top of this file for the
         condition, and why the timezone strip does not get one of these
         too). It carries the SAME id `ConfirmEmailBanner.tsx` renders
         (`Shell.tsx` draws the real banner, id and all, as this element's
         eventual replacement the moment React mounts) purely because
         `resources/css/app.css`'s `body.app:has(> #confirm-email-banner)` /
         `#app:has(> #confirm-email-banner)` selectors (app.css:25054-25085)
         key the "the shell becomes a column and gives the strip its own
         height" layout off that id's PRESENCE, not off anything inside it —
         this file cannot add a new selector of its own (app.css is out of
         scope for this change), so matching the existing one is the only way
         to reserve the space at all.
         THE HEIGHT is `--app-confirm-only-h`, the SAME custom property
         app.css:25167-25169 sets to 58px the instant an element with this id
         exists on the page — a floor already justified there as "37px of two
         text lines, 20px of padding, 1px of seam" (app.css:25131-25133). Read
         back here with a literal `58px` fallback only for the (currently
         nonexistent) case of a browser old enough not to run the `:has()`
         selector that sets it — in which case this box would not be
         reserving anything either way, so the fallback costs nothing and
         invents no number the CSS did not already commit to.
         WHAT THIS BOX MUST NEVER GAIN: a title, a detail, an icon, an act
         link — any of that is `ConfirmEmailBanner.tsx`'s content, and this
         box's only job is to be the right SIZE before React can be right at
         all. `aria-hidden`, because it announces nothing and a screen reader
         has no reason to be told an empty box is here. --}}
    <div id="confirm-email-banner" aria-hidden="true" style="flex: 0 0 auto; height: var(--app-confirm-only-h, 58px)"></div>
    @endif
    <div class="app-shell" aria-hidden="true">
        <aside class="app-sidebar"></aside>
        <div class="app-shell-main">
            {{-- ⚠️ A RESERVED BOX FOR THE PHONE'S "WAY OUT" ROW, FOUND WHILE
                 ANSWERING THE PHONE-WIDTH QUESTION THE DOCBLOCK ABOVE RAISES
                 (see "NO BOTTOM BAR AND NO FOOTER", above `<div id="app">`).
                 `Shell.tsx:344-352` draws `<a className="tasks-section-
                 backbar">` as `.app-shell-main`'s first child, ahead of
                 `.app-page`, whenever `chrome.section !== null` — the
                 sidebar's own back link, repeated here because
                 `app-sidebar.css` hides every sidebar below 960px and this
                 row is the only way out of a section (`/account`, `/system`)
                 left on a phone. `$inertiaSection` at the top of this file
                 is the SAME server fact `chrome.section` resolves from (both
                 call `TasksNavigation::sectionFor()` on this same request),
                 so the condition costs nothing new to compute — it is the
                 fact the `tasks-section` body class already reads two lines
                 below `$bodyClass`.

                 UNLIKE THE APP-BAR BELOW, THIS ONE IS FIXABLE WITH A REAL
                 NUMBER: `.tasks-section-backbar` is `display: none` by
                 default (app-section.css:33) and `display: flex` only under
                 `@media (max-width: 959px)` (app-section.css:35-47) — the
                 SAME width test this box is reserved for, so reusing the
                 real class here, empty, makes the placeholder appear and
                 disappear at the identical breakpoint for free, with no new
                 selector written. What the real width test cannot give an
                 empty box is the LINE — `padding: .55rem 1rem`
                 (app-section.css:40, 8.8px top and bottom at the 16px root)
                 around `font-size: .85rem` (app-section.css:41, 13.6px) at
                 the document's inherited `line-height: 1.5` (20.4px), plus
                 the `border-bottom: 1px` (app-section.css:45) —
                 8.8 + 20.4 + 8.8 + 1 = 39px, stated here because the class
                 alone has nothing to size itself against with no icon and no
                 label inside it.
                 `flex: 0 0 auto` for the reason the two boxes further down
                 state it: `.app-shell-main` is a flex column unconditionally
                 (app-sidebar.css:155-160), and this box's only job, like
                 theirs, is to hold that height rather than be shrunk for it.
                 `aria-hidden`, same reason. --}}
            @if (!empty($inertiaSection ?? ''))
            <div class="tasks-section-backbar" aria-hidden="true" style="flex: 0 0 auto; height: 39px"></div>
            @endif
            <div class="app-page">
                {{-- ⚠️ NOT GROWN FOR A SUBNAV, AND THAT WAS CHECKED RATHER
                     THAN ASSUMED. `.app-bar:has(.app-subnav)` (app-chrome.css:
                     467-472) makes the real bar `height:auto;flex-wrap:wrap`
                     once `AppBar.tsx` draws `<Subnav>` — a second full-width
                     row, on a settings-style screen, that this skeleton's flat
                     `--app-bar-h` bar does not reserve. That IS a real rule
                     and, read alone, looks exactly like the confirm-email and
                     workspace-banner jumps two docblocks either side of this
                     one fix. It does not fire on any page this product
                     currently serves: `chrome.bar.subnav` is non-empty only
                     for the `account` and `system` nav groups
                     (TasksNavigation::pageToGroup()), and both of those keys
                     resolve to the SAME sidebar value in `pageToSidebar()` —
                     which means every page that could carry a subnav also has
                     `chrome.section !== null`, and `app-section.css:19-23`
                     already hides `.app-bar-nav` at exactly this width on a
                     section page (`@media (min-width:960px){body.tasks-section
                     .app-bar-nav{display:none}}`), because the section
                     sidebar shows the same tabs vertically. Measured rather
                     than inferred: `/account/profile` rendered and mounted at
                     1440px has `.app-bar-nav` computed `display: none` and its
                     `.app-bar` at 53px (plus the same 20px `margin-bottom`
                     every document-page bar carries) — identical, pixel for
                     pixel, to `/trash`'s bar, which has no subnav at all. If a
                     future page ever sets `chrome.bar.subnav` without also
                     being a section (a new nav group not gated through
                     `pageToSidebar()`), this argument needs re-measuring, not
                     assuming — that page would be the one this rule was
                     written for, and this skeleton would need a fourth
                     reserved box the same shape as the two below it. --}}
                <header class="app-bar"></header>
                @if ($workspaceBannerReserved)
                {{-- ⚠️ A RESERVED BOX, THE SAME REASON AND THE SAME IDIOM AS
                     `#confirm-email-banner` ABOVE — see the docblock there,
                     and `$workspaceBannerReserved` at the top of this file
                     for the condition. `Shell.tsx:357` draws
                     `<Banner banner={chrome.banner}>` in exactly this slot,
                     between the bar and `.app-section`, the moment React
                     mounts (`resources/js/web/chrome/Banner.tsx`, a
                     `uk-alert-warning uk-margin` block — the markup of
                     `app/partials/workspace-deletion-banner.blade.php`,
                     which used to sit here in Blade's own first paint).

                     ⚠️ UNLIKE THE CONFIRM-EMAIL BOX, NO ID: nothing in
                     `resources/css` keys a `:has()` layout off this banner's
                     presence — grepped for `workspace-going` (the id
                     `Banner.tsx` renders) and for a `:has()` selector naming
                     it, neither exists. This box is ordinary flow, not a
                     column split, so it stays inside the general "no id any
                     script binds to" rule two docblocks up rather than
                     adding a second exception to it.

                     THE HEIGHT WAS ONCE COMPUTED FROM THE VENDOR RULES
                     `Banner.tsx`'s own classes were assumed to resolve to —
                     94px, from `.uk-alert`'s padding and margin — AND THAT
                     WAS WRONG, in a way no amount of re-reading the
                     stylesheet would have caught, because it was never
                     measured against the actual rendered banner. `Banner.tsx`
                     renders `class="uk-alert-warning uk-margin"` — the SAME
                     two classes `app/partials/workspace-deletion-banner
                     .blade.php` used to render, carrying `uk-alert` only as
                     an ATTRIBUTE (UIkit's JS component hook, matched by
                     `[uk-alert]` for behaviour, never by the CSS class
                     selector `.uk-alert`) — so neither renderer, past or
                     present, ever put the CSS class `.uk-alert` on this
                     element, and `public/assets/css/uikit.min.css`'s
                     `.uk-alert{padding:15px 29px 15px 15px;margin-bottom:
                     20px}` rule has never applied here. `.uk-alert-warning`
                     alone is colour only (`background`, `color`); `.uk-margin`
                     alone is the two margins. There is no padding, and the
                     old 94px was arithmetic for a box this document never
                     draws.

                     MEASURED INSTEAD: `getBoundingClientRect()` on the real
                     `#workspace-going` React renders, at several widths, on
                     both a document page (`/trash`) and a work surface
                     (`/mine`) — Playwright driving a real Chrome against
                     `php -S` serving a signed-in fixture, React mounted, per
                     this file's own recipe. Not the banner's own rect plus
                     its own margins added by hand, either — that arithmetic
                     (64px on a document page: 20 + 24 + 20) overshoots by
                     exactly 20px, confirmed by inserting an empty probe box
                     of each candidate height into the real page and reading
                     where `.app-section` actually lands. What decides the
                     right number is the CONTEXT `.app-page` renders in:

                     ⚠️ A DOCUMENT PAGE (`$inertiaAppShell` false — `/trash`,
                     every `/account`, `/workspace` and `/system` page): 44px.
                     `.app-page` is a plain block here (app-nav.css:210-214),
                     so `Banner.tsx`'s own `<p>` — which carries a 20px
                     `margin-bottom` nothing in this file states — collapses
                     THROUGH the padding-less, border-less banner div and
                     merges with `.app-bar`'s own 20px `margin-bottom`
                     (`body.app-chrome:not(.app) .app-bar`, app-chrome.css)
                     into ONE 20px gap rather than stacking to 40px; the
                     banner's rendered box is then only its one text line
                     (24px), and the sum a reservation actually needs to hold
                     — the exact space `.app-section` moves down by — is
                     20 (collapsed gap, replacing the 20px that gap already
                     was with nothing scheduled) + 24 (the line) = 44px.

                     ⚠️ A WORK SURFACE (`$inertiaAppShell` true — `/mine`, a
                     board, `/plan`, every one-viewport page): 84px.
                     `.app-page` is `display:flex;flex-direction:column`
                     there (app-chrome.css:170-171), and a flex item's
                     children do not collapse their margins through it — so
                     the same `<p>`'s 20px `margin-bottom` stays INSIDE
                     `#workspace-going`, measuring 44px on its own, and the
                     div's own `margin-top`/`margin-bottom` (20px each, from
                     `*+.uk-margin`/`.uk-margin`) no longer collapse with
                     `.app-bar` either, since flex siblings never collapse
                     margins at all: 20 + 44 + 20 = 84px.

                     ⚠️ BOTH ARE DESKTOP RESTING VALUES, A FLOOR AND NOT THE
                     ANSWER — the same standard `--app-confirm-only-h`'s 58px
                     already sets for the confirm-email box above, restated
                     here because this box has no equivalent CSS custom
                     property to fall back on. The banner's one sentence
                     wraps onto more lines at narrower widths — measured, on
                     a document page: 68px at 960-1024px, 88px at 767px, 112px
                     on a phone; on a work surface: 84px held from 1024px
                     down to 767px, 108px at 960px and on a phone. Reserving
                     the widest-desktop figure in each context is still a
                     strictly smaller error, at every width measured, than
                     the 94px this used to state unconditionally — which
                     matched none of them.
                     WHAT THIS BOX MUST NEVER GAIN: a title, a detail, an
                     icon, a link — that is `Banner.tsx`'s content, and this
                     box's only job is to be the right SIZE. `aria-hidden`,
                     for the same reason as the box above it. --}}
                <div aria-hidden="true" style="flex: 0 0 auto; height: {{ $workspaceBannerHeight }}px"></div>
                @endif
                <div class="app-section"></div>
            </div>
        </div>
    </div>
</div>{{-- #app --}}

{{-- ⚠️ NOT ON /workspace. That section's sidebar has no collapse control and
     Shell.tsx leaves `is-rail-collapsed` off it even when the work rail was
     last shut. Painting the skeleton shut and then opening it is the same
     flash this script exists to prevent, in the other direction. --}}
@unless ($inertiaSection === 'workspace')
<script>
    /* ⚠️ THE FIX FOR THE RAIL-COLLAPSE FLASH THE DOCBLOCK ABOVE DESCRIBES.
       `Shell.tsx` (COLLAPSED_KEY/readCollapsed(), Shell.tsx:105-114) reads this
       exact key, synchronously, in its first render, and treats the stored
       string '1' — and only that string — as "collapsed". Restated here, the
       same way, so the skeleton's rail already carries the right width when
       the browser paints it for the first time rather than growing it open
       and animating it shut a frame later.

       ⚠️ MUST NOT THROW. Merely READING `localStorage` — not only a missing
       key — can throw: a private window, or a browser with site data
       blocked, denies the property itself. A skeleton that fails to draw at
       all is worse than one that flashes once, so this fails open: caught,
       the rail simply paints at its normal open width and `Shell.tsx`
       corrects it the ordinary way, on mount, exactly as it would have if
       this script did not exist.

       ⚠️ IT SETS A WIDTH AND STOPS. Toggling `.app-shell.is-rail-collapsed`
       is how it sets that width — `--rail-width` becomes 3.5rem
       (app-sidebar.css:111-112) instead of the shell's own 238px
       (app-sidebar.css:95), which `.app-sidebar`'s `width: var(--rail-width)`
       (app-sidebar.css:204) consumes — rather than writing a pixel number of
       its own, so this file states no width `app-sidebar.css` does not
       already state. No event listener is bound, and no `id` is left for a
       later script to find: this runs once, mutates one class on an element
       already on the page, and is finished. */
    try {
        if (localStorage.getItem('sentientos.app-rail.collapsed') === '1') {
            document.querySelector('#app > .app-shell').classList.add('is-rail-collapsed');
        }
    } catch (e) {
        // Storage denied. The rail paints open for one frame, same as every
        // reader got before this script existed.
    }
</script>
@endunless

{{-- ⚠️ EVERYTHING BELOW THIS LINE IS A SIBLING OF #app, NEVER A CHILD.
     `createRoot(el).render(app)` — where `el` is this document's `#app`,
     resources/js/pages/inertia.tsx:140 — CLEARS THAT ELEMENT'S CHILDREN ON ITS
     FIRST COMMIT. Every Blade page used to put these includes at the end of
     its own `content` section, which here would land inside `#app`: each
     window would be deleted on every single page load, silently, and the
     controls that open them would do nothing at all.
     `InertiaFitsTheLayoutTest::test_the_task_drawer_is_off_every_inertia_document`
     walks a rendered document for this class of mistake; an assertion on
     include ORDER would pass the day somebody wraps one of them in a div. --}}

{{-- ⚠️ THE MERGE DIALOG'S PARTIAL WAS HERE, AND IT IS DELETED — round 5,
     2026-09-18, with `resources/js/app/task-drawer.js`, the file that bound
     its `#tasks-merge-modal` and read the `window.TASKS_ME` it published.
     Merge is not lost with it: `TaskSurface.tsx:3581,3608` drives it and
     `ui/app/task/TaskDialogs.tsx` draws it, as React state over the panel
     rather than a UIkit window beside `#app`. `git show 7347e24c:resources/views/app/partials/task-dialogs.blade.php`
     is the markup, if a citation elsewhere in the tree sends you looking. --}}

{{-- ⚠️ THE INTERIM LOGIN MODAL, unconditional here as it was in the chain
     (`layouts/admin.blade.php:456`, outside every guard). The partial is
     `@auth`-wrapped itself. It is what a request that comes back 401 mid-page
     opens instead of losing the reader's work to a redirect.
     TO DELETE IT: a React host mounted from `Shell.tsx` that `head-transport`
     can reach the same way. There is none. --}}
@include('components.auth-modal')

{{-- ⚠️ THE ONE WEBSOCKET, AND IT MUST STAY ABOVE EVERY SCRIPT BELOW.
     This entry and `inertia.tsx` are `type="module"` and therefore deferred,
     so document order decides which runs first — and `live.js` takes
     `window.echo` if this has already built it. Below the scripts it would
     depend on the `admin:realtime` event alone, which is the fallback.
     It prints nothing until a Reverb host a browser can reach is configured.
     `$reverbConfig` comes from `AppServiceProvider::composeReverbConfig()`. --}}
@if (($reverbConfig ?? null) !== null)
<script>
window.reverbConfig = @json($reverbConfig, JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_HEX_AMP);
</script>
@vite('resources/js/pages/partials-reverb-config.js')
@endif

{{-- ════════════════════════════════════════════════════════════════════════
     THE SCRIPTS, IN THE ORDER THE TWO `@push('scripts')` BLOCKS PRODUCED.

     ⚠️ THIS FILE'S OWN PUSH CAME FIRST AND THE LAYOUT'S SECOND, which is the
     opposite of reading order and is why the Inertia entry is above the
     machinery rather than below it. Blade appends a child's pushes before its
     layout's — `app/layouts/admin.blade.php:391-395` says so in as many words
     ("a layout's pushed scripts come out BELOW its child's") — and
     `resources/js/pages/app-layouts-admin-6.js` was written to be after
     `task-drawer.js` on exactly that rule. Reordering these is a behaviour
     change dressed as a tidy-up.
     ════════════════════════════════════════════════════════════════════════ --}}

{{-- ⚠️ THE LIVE BOOT IS A DOCUMENT THING, NOT A VISIT THING, and this template
     renders exactly once per document. `app.partials.live` is deliberately NOT
     included: that partial exists to take a CONTROLLER's `$liveSpaceIds`, and
     there is no controller here — the value arrives as a shared prop
     (App\Http\Middleware\HandleInertiaRequests::share()'s `live`), which
     resolves to null on a request carrying `X-Inertia` so a navigation never
     pays for a query answering a script tag that is already in the page.

     ⚠️ THE `@if` GUARD IS KEPT, and it is the partial's own (live.blade.php:49).
     It is READER-scoped, not page-scoped: `visibleSpaceIds()` is every board
     this reader can see, so it is the same answer on every Inertia document for
     a given reader and a `<Link>` arrival can never find it missing where a full
     load would have found it present. `live.js:247` returns on an empty list
     anyway; this saves the request.

     ⚠️ WITHOUT IT, THE PANEL STOPS REPAINTING when a colleague edits the open
     task — which is the whole of what live does on a page with no board, no
     list and no calendar for `live.js`'s `refresh()` to find. That is a parity
     loss on shipped behaviour that no test can see.

     ⚠️ AND ONLY WHERE THE APP SHELL IS DRAWN, which is what Blade did.
     `app.partials.live` was included by exactly three views — `mine`, `space`,
     `my-tasks` (and `search`, until page 6 deleted it) — so `/account/*` and
     `/system/*` booted no socket at all. Shipping the boot on every Inertia
     document would have opened a subscription to every board the reader can
     see on the audit log and the notification settings, which is new reach,
     not a port. The `live` PROP still ships on every Inertia document — it is
     a shared prop like `chrome` and costs one query per document and none per
     visit — but nothing subscribes to anything unless the shell that draws
     rows is on the page.

     ⚠️ THE FOUR JSON_HEX_* FLAGS, for the reason the docblock at the top of
     this file gives at length: this is JSON inside a `<script>`, where Blade's
     own escaping never runs. --}}
@if ($inertiaAppShell && !empty($inertiaProps['live']['spaces']))
<script>
window.TASKS_LIVE = @json($inertiaProps['live'], JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_HEX_AMP);
</script>
@endif

{{-- ⚠️ ONE ENTRY FOR EVERY SCREEN. See resources/js/pages/inertia.tsx. --}}
@vite('resources/js/pages/inertia.tsx')

<script>
    /* ⚠️ A FLAG, NOT A REQUEST. This `<script>` is inline, and an inline script
       that fetched would slip past head-transport.js — which attaches the CSRF
       token and the offline outbox — without erroring. So it states one
       boolean and resources/js/app/learn-timezone.js, which is a module, does
       the asking.

       ⚠️ TRUE ONLY WHEN THE COLUMN IS EMPTY, so the browser is asked once in a
       person's life rather than on every page. It is how a reader who arrived
       through SSO gets a zone at all: that door is a redirect from another
       host and carries no form of ours.

       ⚠️ `window.TASKS_NOW` USED TO BE WRITTEN BESIDE THIS AND IS NOT CARRIED
       OVER. It stamped the server's clock for `resort.js`'s `data-modified`
       row comparison; `resources/js/app/resort.js` is not on disk, `TASKS_NOW`
       has exactly one occurrence in this repository (the writer it was, in
       app/layouts/admin.blade.php:191) and `data-modified` has no reader in
       any view. Checked against a control that does have readers
       (`TASKS_AI_STEPS`, four files) before the zero was believed. */
    window.TASKS_TIMEZONE_UNKNOWN =
        {!! trim((string) (auth()->user()?->timezone ?? '')) === '' ? 'true' : 'false' !!};
</script>

{{-- Keeping a board in the rail, and taking it back out.

     ⚠️ ON EVERY PAGE, because the rail's own ✕ is on every page — the header's
     pin toggle is on a board and nowhere else, but the file that posts for
     both belongs in one place. Loaded once: a per-screen copy would bind the
     header toggle twice and post the same change twice.

     ⚠️ AND REACT DOES ALL OF IT NOW, so the entry that stood here is deleted
     (round 6, 2026-09-18). It loaded one module, `resources/js/app/space-pin.js`,
     which acted on `[data-pin-id]`, `[data-pin-reorder]`, `[data-unpin]` and
     `#tasks-pin-toggle` — and `web/chrome/Rail.tsx:12-19` withholds every one
     of those on purpose, in its own words: "Do not add them back to reach an
     existing script." All four of its legs are React's: the header toggle is
     `ui/app/chrome/Mast.tsx` through `web/chrome/MastHost.tsx`, the rail's ✕,
     the pointer drag-reorder and Alt+↑/↓ are all `web/chrome/Rail.tsx`. The
     paragraph above is kept because it is still WHY the behaviour lives in one
     place rather than per screen; only the file that carried it has changed. --}}

{{-- ⚠️ THREE WINDOWS STOOD HERE UNTIL 2026-09-17 AND ALL THREE ARE REACT NOW —
     phase 8 part 2b round 4a. `app.partials.prompt-dialog`,
     `app.partials.block-repeat` and `app.partials.event-detail` were each on
     every page in the product for one reason, which the three notes stated
     three times: the `⋯` panel that opens them (`web/menu/row.ts`) is on every
     page, so "a window included per surface is a window the third surface
     would have forgotten". `resources/js/web/chrome/Shell.tsx` is Inertia's
     one persistent layout and mounts `PromptDialogHost`,
     `BlockRepeatDialogHost` and `EventDetailDialogHost` exactly once for
     exactly that reason — the argument survived the port, the markup did not.

     ⚠️ AND THE INCLUDES HAD TO GO IN THE SAME EDIT THAT MOUNTED THE HOSTS.
     Each partial shipped its driver beside its markup, and each driver
     assigned the same `window.Tasks*` name the React stores assign at import
     time: with both on the page `prompt-dialog.js` and `promptStore.ts` both
     wrote `window.TasksPrompt`, decided by which deferred module ran last,
     and `event-detail.js` and the React host each bound a `document` listener
     over the identical chip selector — one press, two panels.

     The block-repeat editor's nine field names could not follow the markup
     into the browser: four of them are ROOT-level lang keys `PijuT` renders
     as themselves. They arrive as props instead, from
     `App\Services\BlockRepeatChrome` through `App\Services\Chrome::dialogs()`
     on the shared `chrome` prop — one bundle for all three surfaces, and
     absent on a guest page, where the editor is not offered at all.

     ⚠️ AND A FOURTH FOLLOWED THEM THE SAME DAY — round 4b-i.
     `app.partials.search-modal`, the command-palette overlay that opens OVER
     whatever you are doing (never the `/search` SCREEN, which is React and is
     in `Chrome::REACT_EXACT`), is `resources/js/ui/app/search/SearchOverlay.tsx`
     now, mounted by that same `Shell.tsx` as `SearchOverlayHost`. Its own
     driver, `resources/js/web/searchModal.ts`, went with it — and had to, for
     the reason above: both it and `web/chrome/searchOverlayStore.ts` assign
     `window.TasksSearchModal`, which `web/shortcuts.ts`'s `S` key,
     `web/seams.ts`'s `openSearchModal()` and `web/chrome/searchModal.ts` all
     read. Twenty of its twenty-four words are ROOT-level lang keys and arrive
     the way the editor's do, from `App\Services\SearchChrome`.

     ⚠️ THE RAIL LINK IS NO LONGER A LINK WITH JAVASCRIPT OFF, AND IT WAS NOT
     ONE BEFORE THIS EITHER. That claim retired when `/search` became an
     Inertia screen: the rail's Search row has been a real `<Link>` since, and
     `web/chrome/searchModal.ts` is what claims the press. This change removes
     the vanilla href interception that had already stood down on every
     Inertia document. --}}

@vite('resources/js/pages/app-layouts-admin-2.js')

{{-- ⚠️ THE POST-IT, AND THIS ONE IS THE WHOLE FEATURE. A note opened as a
     post-it is stuck to the SCREEN, not to the page it was opened from: you
     put it up precisely so it is still there while you go and do the thing it
     is about, so it has to survive a reload and every navigation inside the
     product. `web/notePostIt/index.ts` reads what this browser had up and puts
     it back — which it can only do on a page that loaded it.

     ⚠️ THE EDITOR IS NOT IN THIS ENTRY, AND THAT IS THE POINT. The box inside
     a post-it is the product's rich editor, ~169KB of source; loading it
     everywhere to be READY for a post-it meant the settings screens, the bin
     and the stats page all parsed an editor for a box none of them has.
     `web/notePostIt/index.ts` imports the pair itself, once, on the first
     post-it that needs one — and since the port, `web/rich/chrome.ts` (the
     BUILDER, 14.4 KB of code) goes through a door of its own for the same
     reason. With nothing remembered the module binds two document listeners
     and returns. --}}
@vite('resources/js/pages/app-layouts-admin-3.js')

{{-- ⚠️ QUICK ADD WAS HERE AND IS GONE — round 4b-ii, 2026-09-18. This block
     was `@if (empty($inertiaSection ?? '')) @include('app.partials.quick-add')
     @endif`, and the checklist it carried — "a React composer host, and the
     four mastheads moved onto it" — is what that round finished.
     `app.partials.quick-add`, `app.partials.quick-add-pick` and
     `resources/js/web/quickAdd/box.ts` are all deleted; the composer is
     `resources/js/web/chrome/QuickAddHost.tsx`, mounted once by `Shell.tsx`.

     ⚠️ AND THE GUARD DID NOT DIE WITH THE INCLUDE — `Shell.tsx` carries it.
     It was the one `app/layouts/admin.blade.php:355` carried before this view:
     quick add and "Plan with AI" are both windows over WORK — a task written
     down mid-board, a day planned from the masthead — and a section
     (`/workspace`, `/system`, `/account`) is an errand away from the work.
     `$inertiaSection` above is `TasksNavigation::sectionFor()` of the request
     path (:95) and so is `Chrome::props()`'s `section` (`Chrome.php:361`), so
     the shell hands `QuickAddHost` a null bundle on exactly the pages this
     `@if` used to skip. Read that mount's own note before assuming a section
     page may now compose a task.

     ⚠️ `app.partials.plan-with-ai` WAS INSIDE THIS SAME BLOCK AND WENT FIRST.
     It was wrapped in `@if (!($reactShell ?? false))` at :361 — a guard this
     view made false on every request it ever served, so the include never once
     fired. `resources/js/web/app/plan/PlanWithAiHost.tsx`, mounted by
     `Shell.tsx`, is the implementation. Nothing is left in this block. --}}

{{-- ⚠️ `web/dueLabel.ts` IS ALREADY ON FIVE SCREENS AND IS LOADED HERE ANYWAY.
     The date chip says "Tomorrow" in DueLabel's own words, and quick add is on
     every page in the product — including Trash, Spaces and Settings, which
     have no reason to carry it otherwise. Naming it twice costs nothing: one
     ES module, evaluated once per document however many entries import it. The
     alternative is a date chip that says "2026-08-19" on three pages and
     "Tomorrow" on the rest, a wording rule that depends on where you stood.

     ⚠️ THE NUMBERING GAP AT 4 IS DELIBERATE. Block 4 held `team-admin.js` and
     `invite-link.js`, whose only render sites went when work surfaces page 14
     crossed the Collaboration section; 5 and 6 keep their numbers because they
     are ORDER-CONTRACTED against 3. --}}
@vite('resources/js/pages/app-layouts-admin-5.js')

<script>
    /* ⚠️ THE ONE FACT "Break into steps" NEEDS BEFORE IT DRAWS ITSELF: whether
       this instance has the product's AI surface set up at all. A property of
       the INSTANCE, not of the task — the same answer for every task on the
       page, and a per-task copy would be the same query once per open. Read by
       `resources/js/web/app/task/TaskSurface.tsx`, which is React: this global
       did not become vanilla-only when the screens crossed.

       ⚠️ A BOOLEAN, AND NOTHING ELSE. No key, no model, no cap — none of which
       the browser has any business holding. It decides whether one button is
       drawn; the endpoint decides everything that matters, and refuses on its
       own if this ever says yes when it should not.

       ⚠️ AND `isUsable()`, NOT the enable flag alone: an instance that switched
       the surface on and never pasted a key would otherwise draw a button
       whose every press is a 403. */
    window.TASKS_AI_STEPS = {!! \App\Services\Ai\AiSettings::forModule('tasks')->isUsable() ? 'true' : 'false' !!};
</script>
@vite('resources/js/pages/app-layouts-admin-6.js')

{{-- Building the next screen while the reader is still deciding to ask for it.

     Measured on a board: ~73ms of server time and ~260ms of parse, style and
     layout, every navigation, with every asset already cached. `@view-transition`
     in app-nav-transition.css takes the white flash out of that third of a
     second; this takes the third of a second out. `eagerness: moderate` starts
     the work when the pointer settles on a link, so by the time the click lands
     the document is already built and activation is a swap.

     ⚠️ AN ALLOWLIST, NOT A DENYLIST, AND THAT IS THE WHOLE SAFETY ARGUMENT. A
     prerender is a REAL GET that runs the controller AND every script in the
     response — so a rule of "/*" would speculatively fire this product's
     three GETs that write (`/mine` and `/mine/settings` create the
     reader's personal board; `/feed/{token}.ics` stamps last_used_at),
     start an OAuth handshake at `/account/google-calendar/connect`, and
     download every attachment the reader hovered. Named individually, a route
     added to this product later is OUT until somebody argues it in.

     ⚠️ `/focus` IS NOT ON THE LIST EITHER, and it is a read. focus-timer.js
     drops a stored run whose task is not the one the page draws, and a
     speculated Focus page is built from whatever task the server picks NOW —
     very often not the one the reader has a clock going on.

     ⚠️ THE FOUR CONSUME-ON-LOAD SCRIPTS ARE GATED, NOT TRUSTED.
     `chrome/flashStore.ts`, `app/keep-place.js`, `web/notePostIt/index.ts` and
     `web/taskUndo.ts` each take a sessionStorage key by reading it, and a
     speculation the reader never clicks would spend the notification, the
     scroll position, the reopened post-it or the delete's undo offer in a
     document nobody sees. All of them wait on `web/presented.ts` first —
     THREE by importing `when` directly (the post-it joined them at its port),
     and ONE, `keep-place.js`, still vanilla and reading
     `window.TasksPresented` — which is why `app-head-presented.js` is in the
     HEAD of this document.

     ⚠️ `:space(\d+)` RATHER THAN A BARE `*`. The board rule has to match ids
     and nothing else, or `/mine` and `/spaces` fall into it. And the query
     string rides along for free: a URL pattern given only a pathname leaves
     `search` a wildcard, so one board rule covers all six views, every filter,
     every sort and `?task=`.

     ⚠️ IT COSTS SERVER TIME. Every hover that is not clicked is a board
     rendered for nobody. `moderate` rather than `eager` is that trade. Chrome
     and Edge act on this; Safari and Firefox ignore the block entirely. --}}
<script type="speculationrules">
{
  "prerender": [
    {
      "where": {
        "or": [
          { "href_matches": "/" },
          { "href_matches": "/spaces" },
          { "href_matches": "/stats" },
          { "href_matches": "/plan" },
          { "href_matches": "/trash" },
          {{-- ⚠️ /tasks/activity IS DELIBERATELY ABSENT. Opening it moves that
               reader's "I have looked" mark, and a prerender is a page rendered
               for a hover nobody followed — so listing it here would mark a
               week of work as seen without anybody seeing it. The controller
               also refuses the mark on a `Sec-Purpose` request, which covers
               the browsers this block does not reach. --}}
          { "href_matches": "/search" },
          {{-- ⚠️ THE BOARD MOVED TO `/spaces/13-marketing-site`, AND THE NAME
               SLUG IS OPTIONAL IN THE PATTERN because both spellings resolve —
               links a reader hovers carry it, `$spaceRoot` does not. These two
               rules said `/:space(\\d+)` while the board was at the root; left
               alone they would now match nothing at all, which is a prerender
               that silently stops happening rather than one that errors.

               ⚠️ AND `/spaces` ABOVE STILL MEANS THE LIST. A `href_matches`
               pattern is matched whole, not as a prefix, so the list's rule
               does not swallow the board's. --}}
          { "href_matches": "/spaces/:space(\\d+)" },
          { "href_matches": "/spaces/:space(\\d+)-*" },
          { "href_matches": "/spaces/:space(\\d+)/settings" },
          { "href_matches": "/spaces/:space(\\d+)-*/settings" },
          { "href_matches": "/t/:task(\\d+)" }
        ]
      },
      "eagerness": "moderate"
    }
  ]
}
</script>
</body>
</html>
