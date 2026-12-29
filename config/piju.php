<?php

/**
 * PiJu.App hosts.
 *
 * The product is served from two names: the application from one, sign-in from
 * the other. Both are optional, and the split is OFF unless BOTH are set —
 * which is what lets a local checkout, a CI run and a preview environment serve
 * everything from one host without special-casing any of them.
 */

return [

    /*
    |--------------------------------------------------------------------------
    | The desktop embedded administration pane
    |--------------------------------------------------------------------------
    |
    | Whether this deployment serves the two routes that hand a desktop device
    | token a web session for the embedded pane: `POST /api/v1/pane/handoff`
    | and `GET /pane/redeem`.
    |
    | ⚠️ OFF UNLESS A DEPLOYMENT SAYS OTHERWISE, AND THAT IS NOT CAUTION — IT IS
    | A CLOSED ESCALATION. A device token is ability-scoped (`routes/api.php`
    | gates every endpoint on DeviceTokens::READ or ::WRITE); a web session is
    | scoped to nothing. `redeem` takes no authentication of its own and calls
    | `Auth::guard('web')->login()`, so while these routes answer, a token that
    | may only edit tasks buys a session that may do very nearly anything —
    | including `POST /account/devices`, which mints a SUCCESSOR token and so
    | outlives revoking the first one.
    |
    | Nothing calls them yet: `apps/desktop/src/pane/pane.ts` exports
    | `openPane` and `requestPaneHandoff` and no file outside its own test
    | imports either, so the desktop half of that batch was never written. Turn
    | this on in the same change that builds it, once `DenyPaneSession` covers
    | every route a pane session must not reach and its guard test derives that
    | list rather than hardcoding four patterns.
    |
    */

    'pane_enabled' => env('PIJU_PANE_ENABLED', false),

    /*
    |--------------------------------------------------------------------------
    | The product's default time zone
    |--------------------------------------------------------------------------
    |
    | Whose day it is, for a reader who has not said. Every wall-clock decision
    | asks App\Support\Clock, which reads `users.timezone` first and lands here
    | when that is empty — which today is everybody, because nothing has ever
    | filled the column in.
    |
    | ⚠️ THIS IS NOT `app.timezone`, AND THE TWO MUST NOT BE MERGED. That one is
    | PHP's default zone, so it is the zone Eloquent writes a timestamp in — and
    | the `pgsql` connection sets no `timezone`, so Postgres reads those naked
    | 'Y-m-d H:i:s' strings in the SERVER's zone (Etc/UTC). The two agree only
    | while `app.timezone` is UTC. Moving it to Europe/Rome to fix a displayed
    | hour would silently shift every timestamp written from that moment on, and
    | nothing would report it. Storage stays UTC; this is the reading zone.
    |
    | UTC by default, so an instance that says nothing behaves as it always did.
    |
    */

    'timezone' => env('PIJU_TIMEZONE', 'UTC'),

    /*
    |--------------------------------------------------------------------------
    | The shared demo account
    |--------------------------------------------------------------------------
    |
    | One public login, wiped and reseeded every 30 minutes by
    | `piju:demo-reset`. OFF UNLESS BOTH ARE SET: locally, in CI and in tests
    | there is no demo until something sets them. App\Support\Demo is the one
    | place that reads this. dev-docs/2026-10-08-onboarding-guide-and-demo-account.md
    |
    */

    'demo' => [
        'email' => env('PIJU_DEMO_EMAIL'),
        'password' => env('PIJU_DEMO_PASSWORD'),
    ],

    // Languages the public guide on piju.app is published in. An app linking
    // the public guide sends any other locale to English. Add one only after
    // its pages render on WordPress (`/it/guide/`).
    'guide_locales' => ['en', 'it'],

    'hosts' => [

        /*
        |----------------------------------------------------------------------
        | The application host
        |----------------------------------------------------------------------
        |
        | Where the app lives: web.piju.app. Home is at the root of it, so the
        | address a person bookmarks is the host itself.
        |
        */

        'app' => env('APP_HOST'),

        /*
        |----------------------------------------------------------------------
        | The sign-in host
        |----------------------------------------------------------------------
        |
        | Where signing in happens: piju.app. Kept apart from the application so
        | that the page which takes a password is not served from the same name
        | as the pages that render other people's task titles and note bodies.
        |
        | ⚠️ A SHARED SESSION COOKIE IS WHAT MAKES THE TWO ONE PRODUCT, and it
        | is also the cost: SESSION_DOMAIN has to be `.piju.app` for a session
        | minted here to be readable there, and a dot-prefixed cookie domain is
        | sent to EVERY subdomain of it — including any that is ever added for
        | something else. Do not point either of these at a name whose siblings
        | are not equally trusted.
        |
        */

        'auth' => env('AUTH_HOST'),

    ],

    /*
    |--------------------------------------------------------------------------
    | Paths the sign-in host serves
    |--------------------------------------------------------------------------
    |
    | Everything else asked of the sign-in host is redirected to the application
    | host. An ALLOWLIST rather than a denylist: a route added tomorrow is
    | reachable on the application host and nowhere else until somebody says
    | otherwise here, which is the failure everyone would rather have.
    |
    | Matched as whole segments — `/login` matches `/login` and `/login/x`, and
    | does not match `/loginish`.
    |
    */

    'auth_paths' => [
        'login',

        // ⚠️ `logout` IS DELIBERATELY NOT HERE, and it was until the sign-out
        // button started answering 405. This list takes a REQUEST off the
        // application host and sends it to the other name — as a 307 now, but
        // it was a 302, and a 302 answering a POST is refetched as a GET. So
        // the one form rendered on EVERY application page posted to
        // `web.piju.app/logout`, arrived at `piju.app/logout` as a GET, and met
        // the route's `POST`-only declaration: "The server returned a 405
        // Method Not Allowed", in production, for everybody signing out.
        //
        // It does not belong here on its own merits either. What this list is
        // for is the pages that take or set a PASSWORD; signing out takes
        // nothing, is POST-only with a CSRF token, and its button is on the
        // application host by definition. The session cookie spans both names
        // (`SESSION_DOMAIN=.piju.app`), so invalidating it on either host ends
        // it on both — and `SessionController::destroy()` finishes by sending
        // the reader to the sign-in host anyway.

        // ⚠️ EVERY PAGE THAT TAKES OR SETS A PASSWORD BELONGS HERE, and adding
        // one is the whole gesture. A reset form left off this list is served
        // from the application host — the same name that renders other people's
        // task titles and note bodies — which is the one thing the split exists
        // to prevent.
        'register',
        'forgot-password',
        'reset-password',

        // ⚠️ THE SECOND FACTOR IS PART OF SIGNING IN. Left off this list it is
        // served from the application host while the form that leads to it is
        // served from here, so answering the challenge is a hop to the other
        // name in the middle of authenticating — the exact shape the split
        // exists to keep out of this flow.
        // ⚠️ THE API'S SIGN-IN DOOR BELONGS HERE FOR THE REASON THE PAGES DO:
        // `/api/v1/tokens` takes an address and a password, and this list is
        // "everything that takes or sets one". It was left off when the mobile
        // API was written, so the one endpoint on it that carries a password
        // was served from the application host — the same name that renders
        // other people's task titles and note bodies.
        //
        // ⚠️ MATCHED AS A WHOLE SEGMENT, so this one entry also covers
        // `/two-factor`, `/two-factor/email` and `/exchange` beneath it. That is
        // deliberate rather than incidental: they are the rest of the same
        // sign-in, and a second factor answered on a different host from the
        // password that asked for it would be the split doing half a job.
        //
        // ⚠️ AND A NON-GET CROSSES IT AS A 307. `RouteByHost` answers anything
        // that is not a GET with the one status a client may not rewrite, so a
        // POST arrives with its method and its body intact — which is what lets
        // the app hold ONE base URL and let the redirect do the routing, the
        // same bargain `/login/app` already relies on.
        'api/v1/tokens',

        // The two endpoints that SET a credential rather than trading one:
        // both demand the current password through `CredentialRequest`, which
        // puts them under this list's own sentence.
        'api/v1/profile/password',
        'api/v1/profile/email',

        'two-factor-challenge',

        // ⚠️ NOT A PAGE THAT TAKES A PASSWORD, AND IT IS HERE ANYWAY — the one
        // entry on this list that needs its own sentence. A confirmation link
        // is opened by somebody who may not be signed in (another device, a
        // phone's mail app), so the page has to render for a guest; the guest
        // root view, the guest entry and `RendersGuestScreen` are all on this
        // host, and a link mailed to the application host would be answered
        // there by `auth` middleware sending them to `/login` on this one —
        // a redirect chain across two names for a link somebody just clicked.
        // The mail points here directly, the way the password reset does.
        'verify-email',

        // The sign-in form's other button, and the two JSON endpoints behind
        // it. See config/webauthn.php: a passkey is bound to the host it was
        // created under, which is why signing in with one has to happen here.
        'passkey',

        // ⚠️ THE HEALTH ROUTE, AND THE UPTIME MONITOR WATCHES IT ON THIS HOST.
        // `/up` is registered outside the `web` group, so it starts no session
        // and writes no row — which is the whole reason the monitor was moved
        // onto it (2026-09-15) from `/`, whose every 60-second probe minted a
        // guest session, about 1,900 rows a day nobody would ever read. That
        // move only stays lossless while
        // `App\Providers\AppServiceProvider::provedTheHealthCheck()` keeps
        // proving Postgres: `/` was, by accident, the only thing checking it.
        //
        // ⚠️ SO `https://piju.app/up` IS THE ADDRESS, NOT `web.piju.app/up`,
        // which this very entry answers with a 302 to the other name. A monitor
        // pointed at the application host reports the redirect, not the health.
        'up',
    ],

    /*
    |--------------------------------------------------------------------------
    | The legal documents' state
    |--------------------------------------------------------------------------
    |
    | The privacy policy and the terms carry a Draft banner while this is
    | false — a draft that reads as binding is worse than a banner.
    |
    | ⚠️ TRUE BY DEFAULT SINCE 2026-09-03, on the owner's word that the texts
    | as committed that day are fine. A material change to either document
    | is a new draft: set PIJU_LEGAL_REVIEWED=false in the environment (or
    | flip this default) until it has been read again, and move the date at
    | the top of the document (PublicPageController::UPDATED).
    |
    */

    'legal_reviewed' => (bool) env('PIJU_LEGAL_REVIEWED', true),

    /*
    |--------------------------------------------------------------------------
    | The imprint
    |--------------------------------------------------------------------------
    |
    | Who runs the product, as the law in most of the EU wants it stated. Blank
    | values are not printed and the page says the details are to follow, so a
    | deployment that has not filled them in shows a gap rather than a lie.
    |
    */

    /*
     * ⚠️ THE DEFAULTS ARE THIS DEPLOYMENT'S, NOT A PLACEHOLDER, and that is a
     * change of posture. They were all `''` — which prints the "details to
     * follow" notice, an honest gap — for as long as the operator was a
     * company still being registered. It is now a natural person, whose
     * details do not depend on a register, so there is nothing left to wait
     * for and no reason for the page the privacy policy links to as "the legal
     * details" to keep saying they are coming.
     *
     * ⚠️ `legal_name` MUST BE SET, NOT LEFT TO FALL BACK. The view prints
     * `app.copyright_holder` when it is blank, so the name looked right while
     * blank — but the placeholder notice below it is driven by `legal_name`
     * and `address` BOTH being non-empty, so a blank one kept the notice on a
     * page that no longer needed it.
     *
     * ⚠️ `vat` AND `register` STAY EMPTY, DELIBERATELY. A private individual
     * with no partita IVA has neither, and the view omits a blank line rather
     * than printing an empty label. Filling them in with "n/a" would be
     * inventing a legal fact.
     *
     * The env variables still win, which is how this hands over to the company
     * on the day it is registered — no code change, four values in the
     * server's environment.
     */
    'imprint' => [
        'legal_name' => env('PIJU_IMPRINT_LEGAL_NAME', 'Alessandro Ricciuti'),
        // Rendered through `nl2br(e(...))`, so the newlines are the layout.
        'address' => env('PIJU_IMPRINT_ADDRESS', "Via Raffaele Bovio, 4\n70126 Bari (BA)\nItaly"),
        'vat' => env('PIJU_IMPRINT_VAT', ''),
        'register' => env('PIJU_IMPRINT_REGISTER', ''),
    ],

    /*
    |--------------------------------------------------------------------------
    | What the public pages say about where data lives
    |--------------------------------------------------------------------------
    |
    | Read by the product page's "Private by default" section, the security
    | page's subprocessor list and the privacy policy. ONE list, so adding a
    | provider is one edit that appears in all three — a subprocessor named on
    | the security page and missing from the policy is the kind of gap a data
    | protection officer finds in a minute.
    |
    | ⚠️ EVERY ROW HERE IS A CLAIM ON A PUBLIC PAGE. `region` is where that
    | provider processes what we hand it, not where the company is registered;
    | `when` is the moment data leaves this deployment for it. "always" is only
    | true of the two that carry every notification.
    |
    */

    /*
    |--------------------------------------------------------------------------
    | Proving the address a signup typed
    |--------------------------------------------------------------------------
    |
    | The address is the only way back into an account — it is what a password
    | reset is sent to — so an address with a typo in it is an account nobody
    | can recover. A password signup proves it; a Google or Apple arrival and an
    | invitation that NAMED the address already have.
    |
    | ⚠️ `grace_days` NULL TURNS THE WALL OFF AND LEAVES THE BANNER. That is the
    | switch to reach for if mail delivery turns out to be the problem: it needs
    | no deploy of new code and it locks nobody out of an account they are
    | already using.
    |
    | ⚠️ `countdown_days` IS SMALLER THAN `grace_days` OR THE BANNER COUNTS FROM
    | THE FIRST DAY. A banner that says "6 days left" on the day somebody signs
    | up is noise, and noise is what a banner gets dismissed for; the number
    | becomes information near the end. Decided 2026-09-06 by the user: seven
    | days, counted in the last three.
    |
    */

    'verification' => [
        'grace_days' => env('PIJU_VERIFY_GRACE_DAYS', 7),
        'countdown_days' => env('PIJU_VERIFY_COUNTDOWN_DAYS', 3),

        // How long one link lasts. The mail says so, for the reason
        // App\Notifications\ResetPassword's docblock gives: an expired link and
        // a link that was never valid otherwise produce the same page, so the
        // only place somebody can learn the difference is the mail.
        'link_hours' => env('PIJU_VERIFY_LINK_HOURS', 48),
    ],

    /*
    |--------------------------------------------------------------------------
    | Self-hosted OTA updates for the phone app
    |--------------------------------------------------------------------------
    |
    | dev-docs/2026-09-25-phone-ota-updates.md, decisions 7–8, and M2's own
    | per-keyid rotation. The private key never touches this config, or the
    | server: signing happens on the Mac, and `piju:ota publish` only
    | verifies against a public certificate found in this directory —
    | `ota-certificate.pem` for keyid `main`, `ota-certificate-<keyid>.pem`
    | for any other (a rotation). A test points this at a throwaway
    | directory rather than the real one committed at `apps/mobile/certs/`.
    |
    */

    'ota' => [
        'certificates_dir' => env(
            'PIJU_OTA_CERTIFICATES_DIR',
            base_path('apps/mobile/certs')
        ),
    ],

    'trust' => [

        // Where the application, the database and every uploaded file are.
        // ⚠️ A REGION, NOT A CITY, on the owner's word (2026-09-03): the public
        // pages say "in the EU" and never name the data centre.
        'hosting' => [
            'provider' => 'Hetzner Online GmbH',
            'location' => 'European Union',
            'region' => 'EU',
        ],

        'subprocessors' => [
            ['name' => 'Hetzner Online GmbH', 'purpose' => 'hosting', 'region' => 'EU', 'when' => 'always'],
            // ⚠️ THE ROW THAT WAS MISSING WHILE THE PAGES SAID "no content
            // delivery network in front of it". Cloudflare proxies BOTH names
            // — `server: cloudflare` on piju.app and web.piju.app — which
            // means it terminates TLS and every single request passes through
            // it, not merely the public files it caches (see
            // App\Support\IconManifest for the four-hour cache that made this
            // visible). An undisclosed processor that sees every request and
            // every IP is the kind of gap a data protection officer finds in a
            // minute, and it sat under a sentence claiming the opposite.
            ['name' => 'Cloudflare', 'purpose' => 'cdn', 'region' => 'US', 'when' => 'always'],
            ['name' => 'Resend', 'purpose' => 'email', 'region' => 'US', 'when' => 'always'],
            ['name' => 'Anthropic', 'purpose' => 'ai', 'region' => 'US', 'when' => 'ai_on'],
            ['name' => 'Google', 'purpose' => 'google', 'region' => 'US', 'when' => 'connected'],
            ['name' => 'Apple', 'purpose' => 'apple', 'region' => 'US', 'when' => 'connected'],
        ],

    ],

];
