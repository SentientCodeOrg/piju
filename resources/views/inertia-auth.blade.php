{{--
    The root view every screen on the sign-in host renders through — the
    guest twin of `inertia.blade.php`, selected per response by
    `App\Http\Controllers\Concerns\RendersGuestScreen::guestScreen()`.

    ⚠️ ITS OWN DOCUMENT, NOT `app.layouts.admin`. That layout is the
    signed-in shell — the rail, the tenant context, the account menu. These
    eight screens are served on the OTHER host to somebody who is nobody
    yet, so this is a full `<html>` of its own, the way `auth/layout.
    blade.php` (which this replaces, screen by screen, across Phase 7's
    batches — see that plan's §5) already stands alone.

    ⚠️ `@inertia` CANNOT BE USED HERE, BECAUSE IT ENCODES THE PAGE WITH NO
    FLAGS. Its CSR branch is hard-coded to
    `json_encode($page)` with none of `JSON_HEX_TAG | JSON_HEX_AMP |
    JSON_HEX_APOS | JSON_HEX_QUOT` (`vendor/inertiajs/inertia-laravel/src/
    Directive.php:24`) — the same gap `inertia.blade.php`'s own docblock
    explains at length: default `/` escaping stops a literal `</script>`,
    but `<!--` inside script data alone enters "script data escaped", and a
    following `<script` enters "script data double escaped" — after which
    the document's own closing `</script>` no longer closes the element and
    `getElementById('app')` returns null. `/join/{token}` puts a workspace
    name — typed by somebody else — into a guest's own props, so this is not
    hypothetical here either. So this view resolves the SSR response once
    and branches by hand, below.

    ⚠️ AND `JSON_UNESCAPED_UNICODE` BESIDE THEM, WHICH IS NOT A FIFTH GUARD
    BUT THE ABSENCE OF A SIXTH ESCAPE. Without it every non-ASCII character in
    the page — every accented word in a Spanish or Italian sentence, every
    workspace name typed outside ASCII — travels as `\uXXXX`, which the browser
    reads back identically and a human reading the source, or a test asserting
    a sentence, does not. It changes none of `<`, `>`, `&`, `'`, `"`: the
    tokenizer trap above is about those five bytes and this flag touches none
    of them. `InertiaFitsTheLayoutTest` pins all five on both root views.

    ⚠️ THE SAME HOLE EXISTS ON THE SSR PATH, WHERE NO PHP FLAG CAN REACH IT.
    `@inertiajs/core`'s `buildSSRBody` is a bare `JSON.stringify(page).
    replace(/\//g,'\\/')` — the identical `<!--<script` gap, in the Node
    process. `resources/js/ssr.tsx` (0a, after this batch) is the one that
    rewrites that half; this view only has to print whatever it returns.

    ⚠️ `@inertiaHead` IS FOR REACT-NATIVE-WEB'S STYLESHEET, AND THERE IS NO
    `<Head>` COMPONENT ANYWHERE ON THIS HOST. This view writes `<title>`
    itself; the head manager can only ADD elements, never remove markup
    already written, so a screen rendering its own `<Head title>` would
    leave two `<title>` tags. `resources/js/web/guest/useDocumentTitle.ts`
    is the ten-line alternative a screen calls instead.

    ⚠️ THE `react-native-stylesheet` PLACEHOLDER IS SSR-ABSENT ONLY. RNW
    resolves `style` props to atomic class names backed by a runtime sheet it
    injects on the client; under SSR, `ssr.tsx` reads that sheet itself
    (`StyleSheet.getSheet()`) and appends `<style id="react-native-
    stylesheet">…</style>` to the head array `@inertiaHead` prints — printing
    an empty one here too would be a second element with the same id the
    moment SSR is what actually answered.

    ⚠️ THE INLINE `<style>` BELOW IS SHORT ON PURPOSE, AND STAYS SHORT.
    `auth/layout.blade.php`'s own block additionally drew `.card`, `.brand`,
    every form control, `.errors`/`.notice`, `.social-ways`, `.langs` and
    more — all of that now lives in `ui/auth/AuthCard` and its siblings
    (token-based inline styles, exactly like every other Tier A view) or in
    `resources/js/web/guest/`'s own Tier B leaves (`LanguageWays`,
    `SocialWays`, inline `style` objects reading the same `var(--…)`
    strings). What is left here is only what must be true before anything
    has mounted into `#app` at all: the box reset, the body's own
    centring/background, and the width of the box React mounts into, taken
    from that file unchanged in substance. See plan §3.4.

    ⚠️ WITH ONE ADDITION SINCE, AND IT IS THE EXCEPTION THAT KEEPS THE RULE:
    the `:-webkit-autofill` block. A pseudo-class is not something a Tier A
    style prop can express at all — see its own note below — so it is here or
    it is nowhere. Anything that CAN be written as a style prop still cannot
    be written here.

    ⚠️ `#app` CARRIES THE CARD'S WIDTH, AND IT HAS TO BE HERE RATHER THAN IN
    `AuthCard`. `<main class="card">` used to be the flex item of the body
    itself, so its `width: 100%; max-width: 380px` resolved against the body's
    content box. `#app` is the flex item now, and a flex item whose `width` is
    `auto` takes its MAX-CONTENT size — against which a percentage width
    resolves to `auto` in turn. Leave this rule out and `AuthCard`'s own
    `width: '100%'` measures the card's own longest unwrapped line instead of
    the viewport: `/login` comes out ~314px wide (the foot row), the same page
    in Spanish comes out wider, `/login/app/declined` narrowest of the eight,
    and a `role="alert"` sentence widens the card mid-flow. One rule here and
    all eight screens are the one width the Blade drew, on both the CSR
    `<div id="app">` and the SSR `<div data-server-rendered … id="app">`.

    ⚠️ NOT THE SAME `<style>` AS `partials.theme-tokens`. That include
    (below) declares the `--…` custom properties on `:root`; this one only
    reads them.
--}}
@php
    /** @var array<string, mixed> $page */
    $inertiaProps = (array) ($page['props'] ?? []);
    $inertiaTitle = (string) ($inertiaProps['title'] ?? '');
    $ssr = app(\Inertia\Ssr\SsrState::class)->setPage($page)->dispatch();
@endphp
<!doctype html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}" dir="{{ \App\Support\Locales::direction(app()->getLocale()) }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <meta name="robots" content="noindex, nofollow">
    <title>{{ $inertiaTitle }} &middot; {{ config('app.name') }}</title>

    {{-- ⚠️ THE TOKEN AS A META TAG, AND ONLY HERE — copied from `auth/
         layout.blade.php`'s own note. This document loads no transport-
         interceptor to attach it to every fetch; the passkey leaf
         (`resources/js/web/screens/Auth/passkeys.ts`, a later batch) reads
         the token from here, the way the Blade passkey script does today. --}}
    <meta name="csrf-token" content="{{ csrf_token() }}">

    <link rel="icon" href="{{ versionedAsset('/favicon.svg') }}" type="image/svg+xml">
    <link rel="icon" href="{{ versionedAsset('/favicon.ico') }}" sizes="32x32">
    <link rel="apple-touch-icon" href="{{ versionedAsset('/apple-touch-icon.png') }}">

    {{-- ⚠️ NO MANIFEST AND NO `web-app-capable` HERE, ON PURPOSE. This host is
         not the application: its `/` is the WordPress front page, and a
         manifest's `start_url` and `scope` must share an origin with the page
         that links it, so an install from here could only ever open the
         marketing site — and leave its own scope the moment somebody signs
         in. The app is installed from the application host, whose shell
         (`inertia.blade.php`) links the manifest. This page linked it until
         2026-10-03 with every icon in it a WordPress 404; see
         docs/handbook/routing/hosts.md. --}}
    <meta name="theme-color" media="(prefers-color-scheme: light)" content="{{ config('theme.light.accent') }}">
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="{{ config('theme.dark.paper') }}">

    <meta name="apple-mobile-web-app-title" content="PiJu">

    {!! googleFontStyle(['Fraunces:opsz,wght@9..144,600;9..144,700', 'Hanken Grotesk:wght@400;500;600']) !!}

    {{-- ⚠️ AN INCLUDE AND NOT `@vite`, because this document must not depend
         on a build: it is served from the OTHER host, and `errors/
         layout.blade.php` beside it has to render when the build is the
         thing that broke. Same reasoning as `auth/layout.blade.php`. --}}
    @include('partials.theme-tokens')

    <style>
        * { box-sizing: border-box; }

        body {
            margin: 0;
            min-height: 100dvh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 24px;
            background: var(--paper);
            color: var(--ink);
            font-family: var(--font-sans);
            -webkit-font-smoothing: antialiased;
        }

        #app {
            width: 100%;
            max-width: 380px;
        }

        /*
            ⚠️ AUTOFILL, AND IT HAS TO BE HERE. `:-webkit-autofill` is a
            pseudo-class: there is no Tier A style prop that reaches it and no
            react-native-web mapping for one, so `ui/system/Field` cannot draw
            this and the alternative is not "draw it elsewhere", it is Chrome
            and Safari painting their own pale blue over `--surface` — two
            bright bars across a dark card, with `--ink` text on them at the
            contrast the browser guessed rather than the one the theme sets.

            The inset shadow is the standard way to hold a background the UA
            insists on repainting, and the transition is the second half of the
            same trick: the repaint is animated, so a transition long enough
            never to arrive never lets it land.

            ⚠️ THE FOCUS RING IS REPEATED IN THE `:focus` RULE ON PURPOSE.
            `Field` draws its ring as a `box-shadow` (see its own note on why
            not a border), and the shadow here would otherwise replace it —
            an autofilled field would be the one field on the card that
            answers focus with nothing.
        */
        input:-webkit-autofill,
        input:-webkit-autofill:hover {
            -webkit-text-fill-color: var(--ink);
            caret-color: var(--ink);
            -webkit-box-shadow: 0 0 0 40px var(--surface) inset;
            box-shadow: 0 0 0 40px var(--surface) inset;
            transition: background-color 100000s ease-in-out 0s;
        }

        input:-webkit-autofill:focus {
            -webkit-box-shadow: 0 0 0 40px var(--surface) inset, 0 0 4px 0 color-mix(in srgb, var(--accent) 28%, transparent);
            box-shadow: 0 0 0 40px var(--surface) inset, 0 0 4px 0 color-mix(in srgb, var(--accent) 28%, transparent);
        }
    </style>

    @inertiaHead

    @unless ($ssr)
        {{-- ⚠️ PIN: the id here is RNW's own `defaultId`
             (`react-native-web/dist/exports/StyleSheet/dom/index.js:13`),
             which is what lets `createCSSStyleSheet` adopt this element
             rather than insert a second one — `TheSsrEntryAgreesWithThe
             GuestEntryTest`'s sibling in 0a asserts the two agree rather
             than assuming it. --}}
        <style id="react-native-stylesheet"></style>
    @endunless
</head>
<body>
    @if ($ssr)
        {!! $ssr->body !!}
    @else
        <script data-page="app" type="application/json">{!! json_encode($page, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE) !!}</script>
        <div id="app"></div>
    @endif

    @vite('resources/js/pages/inertia-auth.tsx')
</body>
</html>
