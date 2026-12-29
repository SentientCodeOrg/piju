{{--
    Every error page, from one shell.

    ⚠️ IT EXTENDS NOTHING AND LOADS NOTHING OF THE APPLICATION'S. `layouts.admin`
    is the signed-in shell — the rail, the tenant context, the whole built asset
    set — and an error page that rendered it would depend on the thing that has
    just failed. A 500 whose error page throws is a blank white screen and a
    second entry in the log that hides the first.

    ⚠️ AND IT ASKS THE CONTAINER FOR THE LOCALE AND THE PALETTE, AND NOTHING
    ELSE. `@vite` is absent on purpose: during a deploy the manifest can be
    mid-swap, which is exactly when somebody is most likely to be looking at a
    503. `partials.theme-tokens` is the one include, and it renders an array out
    of `config/theme.php` — no manifest, no build, no filesystem — which is why
    it is allowed where a stylesheet is not.

    ⚠️ THE FONTS ARE THE ONE EXTERNAL THING, and they degrade to a system stack
    on their own. Self-hosting them here would mean an asset path, and an asset
    path is the thing that may be broken.

    Sections: `code`, `heading`, `body`, and optionally `action`.
--}}
<!doctype html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}" dir="{{ \App\Support\Locales::direction(app()->getLocale()) }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <meta name="robots" content="noindex, nofollow">
    <title>@yield('heading') &middot; PiJu</title>

    <link rel="icon" href="/favicon.svg" type="image/svg+xml">

    {{-- ⚠️ THE PALETTE COMES FROM config/theme.php, NOT FROM THE BLOCK BELOW,
         and the include is the ONE thing this layout now asks the container
         for besides the locale. It renders an array — no manifest, no build,
         no filesystem — so the rule at the top of this file still holds: a 500
         page that cannot render is a 500 nobody hears about. --}}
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

        .card {
            width: 100%;
            max-width: 420px;
            background: var(--surface);
            border: 1px solid var(--line);
            border-radius: 18px;
            padding: 34px 32px 30px;
            box-shadow: var(--shadow-md);
            text-align: center;
        }

        .brand { display: flex; align-items: center; justify-content: center; gap: 11px; margin-bottom: 26px; }
        .brand-name { font: 700 21px/1 Georgia, 'Times New Roman', serif; }

        .code { font: 700 46px/1 Georgia, 'Times New Roman', serif; color: var(--accent); margin: 0 0 8px; letter-spacing: -.02em; }
        h1 { margin: 0 0 12px; font: 600 19px/1.3 inherit; }
        p { margin: 0 0 22px; font: 400 15px/1.55 inherit; color: var(--muted); }

        .action {
            display: inline-block;
            height: 44px;
            line-height: 44px;
            padding: 0 22px;
            border-radius: 10px;
            background: var(--accent);
            color: var(--on-accent);
            font: 600 15px/44px inherit;
            text-decoration: none;
        }

        .action:hover { background: var(--accent-deep); }
        .action:focus-visible { outline: 2px solid var(--accent-deep); outline-offset: 2px; }
    </style>
</head>
<body>
    <main class="card">
        <div class="brand">
            <img src="/assets/img/logo-square.svg" alt="" width="34" height="34" aria-hidden="true">
            <span class="brand-name">PiJu</span>
        </div>

        <p class="code">@yield('code')</p>
        <h1>@yield('heading')</h1>
        <p>@yield('body')</p>

        @hasSection('action')
            @yield('action')
        @else
            <a class="action" href="{{ url('/') }}">{{ __('errors.take_me_back') }}</a>
        @endif
    </main>
</body>
</html>
