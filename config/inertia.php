<?php

/**
 * Inertia's own configuration — the SSR block, and the screen-path key.
 *
 * ⚠️ `assertInertia` CHECKS THAT THE SCREEN EXISTS ON DISK, and it looks in
 * `resources/js/Pages` unless told otherwise — `inertia.pages.paths`, which is
 * NOT the `inertia.testing.*` key the check reads for its on/off switch. This product's screens are at
 * `resources/js/web/screens` — Tier B, beside `resources/js/ui` which is Tier A
 * — so without this every Inertia assertion in the suite fails with "page
 * component file does not exist" about a file that is right there.
 *
 * ⚠️ AND THAT CHECK IS WORTH KEEPING RATHER THAN SWITCHING OFF. A controller
 * naming a screen that was renamed or never written answers 200 with a page
 * object no browser can resolve; the failure is a blank page area, and nothing
 * on the server says so. This is the only place that catches it.
 *
 * ⚠️ THE `ssr` BLOCK BELOW IS THE PACKAGE'S OWN, COPIED WHOLE, AND IT HAS TO
 * BE WHOLE. `mergeConfigFrom` is a SHALLOW top-level merge: writing only
 * `enabled` here would REPLACE the package's whole `ssr` array rather than
 * merge into it, taking `runtime`, `hot_url`, `ensure_runtime_exists`,
 * `bundle` and `throw_on_error` with it. Every one of those has a code
 * default, so nothing breaks and nothing says anything — the only symptom is
 * that `INERTIA_SSR_THROW_ON_ERROR` silently stops being settable. Copying the
 * block is what keeps every key reachable from `.env`; a package bump reads
 * this file against `vendor/inertiajs/inertia-laravel/config/inertia.php`.
 *
 * See dev-docs/2026-09-05-pijuapp-react-frontend.md, and
 * dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md §3.2 for
 * the SSR arrangement this block configures.
 *
 * @package config
 */

return [

    'ssr' => [

        /*
         * ⚠️ `false` DOES NOT DISABLE A FEATURE — IT GIVES SUPERVISOR A
         * PROGRAM THAT ERRORS. `StartSsr::handle()` returns FAILURE when this
         * is off, so `[program:inertia-ssr]` retries and goes FATAL, while the
         * application quietly client-renders. Off is the right answer in the
         * SUITE (`phpunit.xml` pins it, so a developer machine that has ever
         * run `npm run build:ssr` does not start dialling 13714 mid-test) and
         * the wrong one on a box running the supervisor program.
         */
        'enabled' => (bool) env('INERTIA_SSR_ENABLED', true),

        'runtime' => env('INERTIA_SSR_RUNTIME', 'node'),

        'ensure_runtime_exists' => (bool) env('INERTIA_SSR_ENSURE_RUNTIME_EXISTS', false),

        /*
         * Inside the container, never through the proxy: the Node process
         * listens on 13714 beside Apache and nothing outside may reach it.
         */
        'url' => env('INERTIA_SSR_URL', 'http://127.0.0.1:13714'),

        'hot_url' => env('INERTIA_SSR_HOT_URL'),

        /*
         * ⚠️ THIS IS WHAT MAKES A MISSING BUNDLE SILENT, AND IT IS STILL THE
         * RIGHT SETTING. With no `bootstrap/ssr/*.js` the gateway returns null
         * BEFORE it dials, so nothing is logged and every page client-renders
         * — which is the correct behaviour between the deploy that adds SSR
         * and the hand steps that build it, and the reason the deploy hook
         * builds the bundle ASIDE and swaps it rather than emptying it in
         * place. `App\Services\System\SsrHealth` is what makes the state
         * visible on /system/jobs while it lasts.
         */
        'ensure_bundle_exists' => (bool) env('INERTIA_SSR_ENSURE_BUNDLE_EXISTS', true),

        // Left to `Inertia\Ssr\BundleDetector`, which finds
        // bootstrap/ssr/ssr.js — the name `vite build --ssr` writes here.
        // 'bundle' => base_path('bootstrap/ssr/ssr.mjs'),

        /*
         * ⚠️ FALSE, AND THE FAILURE IS THEREFORE INVISIBLE UNLESS SOMETHING
         * LISTENS. A failed render fires `Inertia\Ssr\SsrRenderFailed` and
         * falls through to client rendering; `App\Listeners\LogSsrFailure` is
         * the listener that turns that into one log line a minute.
         */
        'throw_on_error' => (bool) env('INERTIA_SSR_THROW_ON_ERROR', false),

    ],

    'pages' => [

        /*
         * Where a screen named by `Inertia::render()` is expected to be.
         */
        'paths' => [
            resource_path('js/web/screens'),
        ],

        /*
         * ⚠️ `tsx` ONLY. A screen is a component; a `.ts` beside one is
         * something it imports — the same distinction `vite.config.js` makes
         * when it globs `pages/` twice rather than widening a filter.
         */
        'extensions' => [
            'tsx',
        ],

    ],

];
