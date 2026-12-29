{{--
    The shell a published board wears.

    ⚠️ NOT layouts.admin, NOT public.layout, NOT auth.layout, and each of the
    three for its own reason. `layouts.admin` is the signed-in shell — a rail, a
    drawer, a service worker, a hundred and eight browser modules and an
    `auth()->user()` on nearly every line; `public.layout` is the landing page's
    prose column with the marketing header and footer around it, which is the
    wrong furniture for somebody's roadmap; `auth.layout` is a centred card for
    a form. This page is one screen of somebody else's board, read by a stranger
    who was sent a link.

    ⚠️ NO SCRIPT, AND THAT IS THE FEATURE. Read-only is not a flag rendered onto
    controls here — there are no controls. Nothing on this page can post
    anywhere, because nothing on this page is wired to. The month links on the
    calendar are `<a>`s.

    ⚠️ THE PALETTE IS INLINE AND THE STYLESHEET IS BUILT. partials.theme-tokens
    carries App\Support\Theme::palette(), so this looks like the product without
    duplicating a colour; the layout rules are their own Vite entry, because
    app.css is written for a page that has a session. Dark mode comes from the
    operating system: there is nobody signed in to have chosen.

    Expects: $title. Optionally $footer — see the footer below.
--}}
<!doctype html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}" dir="{{ \App\Support\Locales::direction(app()->getLocale()) }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>{{ $title }}</title>

    {{-- ⚠️ THE MARKUP SAYS IT AS WELL AS THE HEADER. PublicSpaceController
         sends `X-Robots-Tag`, which is the one that binds for a crawler
         fetching the page directly; this is what an embedder, a preview
         renderer or a browser extension reads. The address is a credential and
         belongs in no index. --}}
    <meta name="robots" content="noindex, nofollow, noarchive">
    <meta name="referrer" content="no-referrer">

    <link rel="icon" href="{{ versionedAsset('/favicon.svg') }}" type="image/svg+xml">
    <link rel="icon" href="{{ versionedAsset('/favicon.ico') }}" sizes="32x32">

    <meta name="theme-color" media="(prefers-color-scheme: light)" content="{{ config('theme.light.paper') }}">
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content="{{ config('theme.dark.paper') }}">

    {!! googleFontStyle(['Fraunces:opsz,wght@9..144,600;9..144,700', 'Hanken Grotesk:wght@400;500;600']) !!}

    @include('partials.theme-tokens')
    @vite('resources/css/public-board.css')
</head>
<body>
    <div class="pb-shell">
        @yield('content')

        <footer class="pb-foot">
            {{-- ⚠️ THE PRODUCT IS NAMED AND LINKED, AND THE LINK IS THE
                 LANDING PAGE, NOT `url('/')`. On the application host the root
                 is Home, which is behind `auth` — so the one link on a page
                 read by strangers would have bounced every one of them to a
                 sign-in form. The front door is the sign-in host when the
                 split is on and this origin otherwise — the same expression
                 PublicFacts derives `landing` from, read straight from config
                 rather than by assembling the whole landing-page fact set
                 (plans, waivers, trust, four Route::has lookups) to take one
                 key off it, on an unauthenticated page, once per request. --}}
            @php
                $authHost = (string) config('piju.hosts.auth', '');
                $landing = $authHost !== '' ? 'https://' . $authHost . '/' : url('/');
            @endphp
            {{-- ⚠️ THE WORD "BOARD" IS NOT ALWAYS RIGHT ANY MORE. This shell
                 serves a published NOTE too, and the caller passes the
                 sentence rather than this file branching on what it is
                 rendering — a layout that knew would be a layout with a
                 subject. --}}
            <span>{{ $footer ?? __('app.publish_footer', ['app' => config('app.name')]) }}</span>
            <a href="{{ $landing }}" rel="noopener">{{ config('app.name') }}</a>
        </footer>
    </div>
</body>
</html>
