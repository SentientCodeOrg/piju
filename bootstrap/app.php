<?php

use App\Http\Middleware\IdempotentWrite;
use App\Services\Api\CommandFailed;
use App\Support\DemoRefused;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        then: function (): void {
            // Lifted whole out of Sentient OS's 474 KB routes/web.php.
            Illuminate\Support\Facades\Route::middleware('web')
                ->group(__DIR__.'/../routes/app.php');

            // OAuth for the MCP server (dev-docs/2026-10-03-mcp-oauth.md §3).
            // ⚠️ THE .well-known GETs SIT OUTSIDE EVERY GROUP: in `web` each
            // probe would start a session row. The POSTs get `api` — no
            // session, JSON errors — and NAMED throttles, since an unnamed one
            // keys a guest on domain|ip with no route in it and would share
            // `social.form`'s counter.
            Illuminate\Support\Facades\Route::middleware(\App\Http\Middleware\NoEmptyBody::class)->group(function (): void {
                $oauth = \App\Http\Controllers\Api\McpOAuthController::class;
                Illuminate\Support\Facades\Route::get('/.well-known/oauth-protected-resource/{path}', [$oauth, 'resourceMetadata'])
                    ->where('path', '.*')->name('mcp.oauth.protected-resource.nested');
                Illuminate\Support\Facades\Route::get('/.well-known/oauth-protected-resource', [$oauth, 'resourceMetadata'])
                    ->name('mcp.oauth.protected-resource');
                Illuminate\Support\Facades\Route::get('/.well-known/oauth-authorization-server', [$oauth, 'serverMetadata'])
                    ->name('mcp.oauth.authorization-server');

                // OpenAI's app review proves domain ownership by fetching this
                // token as plain text. Unset, it is a 404 — with a body, for Traefik.
                Illuminate\Support\Facades\Route::get('/.well-known/openai-apps-challenge', function () {
                    $token = (string) config('services.openai.apps_challenge');

                    return response($token !== '' ? $token : 'Not Found', $token !== '' ? 200 : 404)
                        ->header('Content-Type', 'text/plain; charset=UTF-8')
                        ->header('Cache-Control', 'no-store');
                })->name('openai.apps-challenge');

                // Universal links / App Links: a task or note link tapped in
                // another app (Slack, Mail) opens the phone app, which reads
                // the path through `openHref`'s own matcher. Only those paths
                // are claimed; every other page stays in the browser.
                $paths = ['/t/*', '/items/*/open', '/tasks/items/*/open', '/notes/*/open'];
                Illuminate\Support\Facades\Route::get('/.well-known/apple-app-site-association', fn () => response()->json(['applinks' => ['details' => [[
                    'appIDs' => ['NVV546PCYR.app.piju.mobile', 'NVV546PCYR.app.piju.mobile.dev'],
                    'components' => array_map(fn ($path) => ['/' => $path], $paths),
                ]]]]))->name('mobile.aasa');
                // The Play signing key's SHA-256 (Play Console → App integrity), comma-separated. Unset, a 404.
                Illuminate\Support\Facades\Route::get('/.well-known/assetlinks.json', function () {
                    $prints = array_values(array_filter(array_map('trim', explode(',', (string) config('services.android.cert_sha256')))));

                    return $prints === [] ? response('Not Found', 404) : response()->json([[
                        'relation' => ['delegate_permission/common.handle_all_urls'],
                        'target' => ['namespace' => 'android_app', 'package_name' => 'app.piju.mobile', 'sha256_cert_fingerprints' => $prints],
                    ]]);
                })->name('mobile.assetlinks');
            });

            Illuminate\Support\Facades\Route::middleware(['api', \App\Http\Middleware\NoEmptyBody::class])
                ->prefix('api')
                ->group(function (): void {
                    $oauth = \App\Http\Controllers\Api\McpOAuthController::class;
                    Illuminate\Support\Facades\Route::post('/oauth/register', [$oauth, 'register'])
                        ->middleware('throttle:30,1,oauth-register')->name('mcp.oauth.register');
                    Illuminate\Support\Facades\Route::post('/oauth/token', [$oauth, 'token'])
                        ->middleware('throttle:60,1,oauth-token')->name('mcp.oauth.token');
                });
        },
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    // ⚠️ ON THE `web` GROUP, WHICH IS THE ONLY WAY THE CHECK CAN RUN AT ALL.
    // `/broadcasting/auth` is a POST from Echo carrying the session cookie, and
    // routes/channels.php reads both the signed-in person and `app.tenant_ids`
    // — the latter written by `SetTenantContext`, which lives in this group.
    // Registered without attributes the endpoint gets no middleware at all, so
    // the authoriser sees a guest and refuses every subscription, silently, on
    // a page where nothing else looks broken.
    ->withBroadcasting(
        __DIR__.'/../routes/channels.php',
        ['middleware' => ['web']],
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // ⚠️ THE HOST IS ONLY THE REAL ONE IF THE PROXY IS TRUSTED. These two
        // names are served through TLS termination in front of the application,
        // so `getHost()` reads X-Forwarded-Host — and without this it reads the
        // container's own name instead, the host split below matches neither
        // side, and the middleware is INERT IN PRODUCTION while passing every
        // test locally. `secure` cookies and https:// URL generation depend on
        // X-Forwarded-Proto for the same reason.
        //
        // ⚠️ `*` IS SAFE ONLY BECAUSE NOTHING REACHES THIS APPLICATION EXCEPT
        // THROUGH THAT PROXY. Those headers are client-supplied: anything able
        // to connect to the container directly could claim any host and any
        // scheme. If the container is ever exposed, this becomes a list.
        //
        // ⚠️ `*` ALSO MAKES `ip()` THE LEFTMOST X-Forwarded-For ENTRY, because
        // every hop is "trusted" and Symfony skips them all. If anything in
        // front (Cloudflare) relays a client-supplied XFF, the client picks its
        // own IP and every per-IP limiter is per request. TRUSTED_PROXIES,
        // comma-separated addresses/CIDRs, narrows it to the hops that are
        // really ours: Traefik's docker network `proxy` (its subnet, from
        // `docker network inspect proxy`), PLUS Cloudflare's published ranges —
        // the hosts are proxied through it, and without them every client is a
        // Cloudflare edge address. Unset or empty keeps `*`.
        // `env()`, not `config()`: this runs before configuration is loaded;
        // docker-compose hands .env over as real environment, so it survives
        // `config:cache`. The account-wide limiters in LoginRequest and the
        // two-factor doors are what keep a forged IP from being worth much.
        // Trimmed, empty entries dropped: `a, b,` is two hops, and a value of
        // only spaces or commas is unset, not a list that trusts nothing.
        $proxies = array_values(array_filter(array_map('trim', explode(',', (string) env('TRUSTED_PROXIES', ''))), 'strlen'));
        $middleware->trustProxies(at: $proxies === [] ? '*' : $proxies);

        // Guest routes redirect signed-in readers to the app, not to this
        // request's `/` (the public landing page on the sign-in host).
        $middleware->redirectUsersTo(fn () => \App\Support\Hosts::application());

        // ⚠️ BEFORE ROUTING. It answers with a redirect and never needs a route
        // to have been matched -- which is the point, since most of what the
        // sign-in host is asked for has no route there at all.
        $middleware->prepend([
            \App\Http\Middleware\RouteByHost::class,
        ]);

        // ⚠️ PREPENDED SO IT RUNS BEFORE THE FRAMEWORK'S `HandleCors`, which
        // answers every `api/*` preflight itself against the Tauri-only
        // origins. It acts on the four OAuth paths and nothing else.
        $middleware->prepend(\App\Http\Middleware\OAuthCors::class);

        // ⚠️ THE ONE ENDPOINT IN THIS APPLICATION WITH NO CSRF TOKEN, and it
        // has none because it can have none. Apple answers a sign-in with a
        // form POST from appleid.apple.com — asking for any scope forces
        // `response_mode=form_post` — and a cross-site POST carries no
        // `SameSite=Lax` cookie, so that request arrives with NO SESSION: no
        // token to compare, and nothing to compare it against.
        //
        // ⚠️ IT IS SAFE BECAUSE THE ENDPOINT DOES NOTHING. It signs nobody in
        // and reads nobody's session; it parks the posted fields under a random
        // key for five minutes and bounces the browser to the GET callback,
        // where the state nonce, the id_token and the flow this browser started
        // are all checked. See App\Http\Controllers\Auth\SocialController.
        //
        // ⚠️ AND IT IS ONE PATTERN, NOT A PREFIX. `login/*/callback` matches
        // the callbacks and nothing else — never `/login` itself, which is the
        // form that takes a password.
        $middleware->validateCsrfTokens(except: [
            'login/*/callback',
        ]);

        $middleware->alias([
            'superadmin' => \App\Http\Middleware\EnsureSuperadmin::class,

            // ⚠️ ON THE FOUR PAGES THAT WEAR `?org=`, AND NOWHERE ELSE. It
            // answers a page with a redirect, which is only ever right for a
            // whole page — a fragment endpoint like /plan/head takes the
            // workspace from the URL its caller already carries. Route
            // middleware, so it runs after the `web` group has put the
            // memberships on the connection: it validates what it remembers.
            'workspace.lens' => \App\Http\Middleware\RemembersWorkspaceLens::class,

            // ⚠️ NOT A NARROWER `superadmin`, AND NOT A WIDER ONE. This is the
            // tenant role — whoever runs the workspace the request is acting
            // in — and it reads the active tenant, so it only means anything
            // inside the `web` group, where `SetTenantContext` has run. Outside
            // it the active tenant is 0 and the answer is a refusal, which is
            // the safe direction for a gate to fail in.
            'tenant.admin' => \App\Http\Middleware\EnsureTenantAdmin::class,

            // ⚠️ ROUTES ALREADY ASK FOR THIS ONE. `routes/app.php` puts
            // `idempotent` on /complete and /reopen, and an alias Laravel
            // cannot resolve is not ignored — it is treated as a class name
            // and throws when the route is matched. The port brought the
            // routes and the middleware across and left the alias behind.
            'idempotent' => \App\Http\Middleware\IdempotentWrite::class,

            // ⚠️ LARAVEL 11+ NO LONGER REGISTERS SANCTUM'S OWN ABILITY
            // MIDDLEWARE ALIASES ITSELF — earlier versions wired these two up
            // automatically; this application's skeleton does not, so
            // `routes/api.php`'s `ability:tasks:write` / `ability:tasks:read`
            // would otherwise throw the same way `idempotent` did above: an
            // unregistered alias is not ignored, it is treated as a class
            // name and fails when the route is MATCHED, not at boot —
            // `tests/Feature/RouteMiddlewareResolvesTest.php` is what catches
            // that shape of mistake before it reaches a real request.
            // `abilities` requires EVERY named ability (CheckAbilities);
            // `ability` requires ANY ONE of them (CheckForAnyAbility) — only
            // the latter is used today, but both are registered together
            // since both are Sanctum's and neither works without this.
            'abilities' => \Laravel\Sanctum\Http\Middleware\CheckAbilities::class,
            'ability' => \Laravel\Sanctum\Http\Middleware\CheckForAnyAbility::class,
            'deny_pane' => \App\Http\Middleware\DenyPaneSession::class,
        ]);

        // Runs for guests too. The tenant context is session-scoped on a
        // connection PHP-FPM reuses, so it must be overwritten on every
        // request rather than inherited from the previous one.
        //
        // ⚠️ APPENDED PUTS IT AFTER `SubstituteBindings`, AND A BINDING WAS
        // ADDED. This block used to say that appending was safe because every
        // controller took an int and looked the row up itself. `TeamController`
        // types six of its parameters as `Team`, and route-model binding then
        // ran the SELECT with no `app.tenant_ids` on the connection — which
        // under FORCE row-level security matches nothing, so every write on
        // the teams screen answered **404 for a row that is right there**.
        // Renaming, archiving, deleting and both member buttons, all of them,
        // and the 404 names the model rather than the context, so it reads as
        // a missing team.
        //
        // It still cannot simply be prepended: it reads the session, so it has
        // to run after `StartSession`. The priority list below is what puts it
        // in the one place that satisfies both.
        $middleware->web(append: [
            \App\Http\Middleware\SetTenantContext::class,

            // ⚠️ BEFORE SetUserLocale, WHICH IS WHAT MAKES THE SWITCH TAKE
            // EFFECT ON THE PAGE THAT ASKED FOR IT. `?lang=` is stored and
            // answered with a redirect to the same path without it, so the
            // request that renders is the one after this and reads the session
            // like any other. Behind StartSession, since it writes the session.
            \App\Http\Middleware\SwitchesLanguage::class,

            // ⚠️ AFTER StartSession FOR THE SAME REASON as the line above: it
            // reads the signed-in person. Appended rather than prepended, and
            // before the response is rendered, which is all the locale needs --
            // it decides `__()` on the server AND which
            // resources/js/lang/{locale}.js the layout asks Vite for, so both
            // halves of the application answer from one call.
            \App\Http\Middleware\SetUserLocale::class,

            // The shared demo account's refusals; see the class for why it is
            // a deny-list and what guards the list.
            \App\Http\Middleware\RefuseInDemo::class,

            // ⚠️ LAST IN THE GROUP, BECAUSE ITS SHARED PROPS READ EVERYTHING
            // ABOVE IT. `reader` needs the session, `locale` needs
            // SetUserLocale to have decided, and the flash needs the session
            // started. It also decides the root view and the asset version, so
            // it has to be on every web request that could ever answer with an
            // Inertia response rather than on the routes that do today.
            \App\Http\Middleware\HandleInertiaRequests::class,

            // ⚠️ ENSURES PANE SESSION DIES WITH ITS DEVICE TOKEN.
            \App\Http\Middleware\EnsurePaneTokenValid::class,

            // ⚠️ LAST OF ALL, AND THAT IS WHAT PUTS IT AFTER `auth` TOO.
            // `auth` is route middleware, not a member of this group, but it
            // is on the priority list below — and so is `SetTenantContext`,
            // prepended there ahead of `SubstituteBindings` for exactly the
            // same reason. Laravel's sort only ever moves a PRIORITY-LISTED
            // middleware; this one is not on that list, so it keeps whatever
            // position append order gives it, and the last position in this
            // array is after every priority-listed middleware any route
            // carries — including `auth`, wherever a route declares it. See
            // App\Http\Middleware\RequireConfirmedEmail's own docblock for the
            // full reasoning and for why `SetTenantContext` had to come first.
            \App\Http\Middleware\RequireConfirmedEmail::class,
        ]);

        // ⚠️ THE API GROUP NEEDS ITS OWN, AND WITHOUT ONE IT ANSWERS AN EMPTY
        // DATABASE WITH A 200. `SetTenantContext` above reads the session; the
        // api group is stateless and has none, so a token holder reached the
        // controller with no `app.tenant_ids` at all and row-level security
        // filtered every query to nothing. See the class comment.
        //
        // ⚠️ PREPENDED, unlike the web one — it reads no session, so it can go
        // first, which puts it ahead of `SubstituteBindings` and makes the
        // ordering above a non-question here rather than a live dependency on
        // nobody using a model-typed parameter.
        $middleware->api(prepend: [
            \App\Http\Middleware\SetApiTenantContext::class,
        ]);

        // ⚠️ THE WALL'S API-SIDE COUNTERPART, AND WITHOUT IT `/v1/tokens`
        // WAS A BACKDOOR. `App\Http\Middleware\RequireConfirmedEmail` above
        // sits on the `web` group only, so a signup that never opens its
        // confirmation mail could still mint a bearer token with the right
        // password and use every other API route forever — see that class's
        // own docblock for why it resolves the caller off the `sanctum`
        // guard rather than `$request->user()`, and why it is not a shared
        // base class with the web wall despite the name.
        //
        // ⚠️ APPENDED, NOT PREPENDED, THOUGH ORDER AGAINST
        // `SetApiTenantContext` DOES NOT ACTUALLY MATTER HERE. Neither reads
        // anything the other sets — this middleware needs only the sanctum
        // guard, which resolves independently of tenant context — so the two
        // calls could be merged into one `api()` call with either order.
        // Left separate and appended so this addition reads as what it is: a
        // second, independent concern bolted on after the group's original
        // one, not a reordering of it.
        $middleware->api(append: [
            \App\Http\Middleware\RequireConfirmedEmailForApi::class,
            // Which app and build a device token belongs to — /system/apps.
            \App\Http\Middleware\RecordAppClient::class,
        ]);

        // ⚠️ WHAT ACTUALLY ORDERS THE WEB CONTEXT AGAINST ROUTE-MODEL BINDING.
        // `append` decides where a middleware sits in the group; the priority
        // list decides where it ends up once the stack is sorted, and it is the
        // only lever that can place something BETWEEN `StartSession` (which the
        // context reads) and `SubstituteBindings` (which must not run before
        // it). Without this line a model-typed route parameter is resolved with
        // whatever the previous request left on the connection — an empty
        // context for the first request on it, and ANOTHER PERSON'S
        // memberships for the second, which is the worse of the two and the
        // one that returns a row rather than a 404.
        $middleware->prependToPriorityList(
            \Illuminate\Routing\Middleware\SubstituteBindings::class,
            \App\Http\Middleware\SetTenantContext::class,
        );

    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );

        // ⚠️ A TENANCY REFUSAL IS NOT A CRASH, AND IT USED TO LOOK LIKE ONE.
        // `42501` is what Postgres answers when a write fails a row-level
        // security check or the tenant pin — the two ways this application
        // says "not in this workspace". Unhandled it is a 500, and a 500
        // behind a tick box is a control that springs back saying nothing, on
        // a screen where every other row works. The browser modules all read
        // `error` off the body, so a refusal that names itself becomes a
        // sentence the reader can act on.
        //
        // ⚠️ THE DETAIL STAYS IN THE LOG. The exception text carries the SQL
        // and the table; the reader gets the fact and not the schema.
        // ⚠️ THE API'S OWN REFUSAL TYPE, RENDERED AS THE API'S OWN ENVELOPE.
        // `CommandFailed` already carries the status, the machine-readable
        // slug, the sentence and any extra a client needs — the exact shape
        // every hand-written refusal in `Api\TokenController` builds — but
        // outside the command batch, which catches it per command, nothing
        // rendered it and it was a 500. That is why the sign-in door's two
        // commonest answers had to be thrown as validation errors instead, in
        // a different shape from every other answer the same endpoint gives.
        $exceptions->render(function (CommandFailed $e, Request $request) {
            if (!$request->is('api/*') && !$request->expectsJson()) {
                return null;
            }

            return response()->json([
                'success' => false,
                'error' => array_merge([
                    'code' => (string) $e->code,
                    'message' => $e->getMessage(),
                    'http_status' => $e->status,
                ], $e->extra),
            ], $e->status);
        });

        // The shared demo account asked for something it may not do. A STRING
        // `error` (resources/js/web/write.ts reads it as one) AND THE RELEASE
        // HEADER, or an `idempotent` route replays the refusal for ever -- the
        // 42501 handler's lesson below. Anything else flashes the sentence
        // and goes back; a refused GET goes Home, so it never bounces to itself.
        $exceptions->render(function (DemoRefused $e, Request $request) {
            $message = $e->getMessage();

            if ($request->is('api/*') || $request->expectsJson()) {
                return response()
                    ->json(['success' => false, 'error' => $message, 'code' => 'demo_refused'], 403)
                    ->header(IdempotentWrite::RELEASE_HEADER, '1');
            }

            session()->put('flash', ['message' => $message, 'type' => 'error']);

            return ($request->isMethod('GET') ? redirect('/') : redirect()->back())
                ->withErrors(['demo' => $message]);
        });

        $exceptions->render(function (QueryException $e, Request $request) {
            // 42501 exactly, never the class it belongs to — the same rule
            // `IdempotentWrite` learned the hard way about 23505 vs 23000.
            if (($e->errorInfo[0] ?? null) !== '42501') {
                return null;
            }

            Log::warning('Tenancy refused a write', [
                'path' => $request->path(),
                'reason' => $e->getMessage(),
            ]);

            $message = __('app.tenant_write_refused');

            if ($request->is('api/*') || $request->expectsJson()) {
                // ⚠️ AND IT MUST NOT BE REMEMBERED. `/complete` and `/reopen`
                // carry the `idempotent` alias, and IdempotentWrite stores any
                // answer under 500 against the client's key — so without this
                // header the refusal would be replayed for ever, including
                // after the person switched to the workspace that would
                // have accepted it, and would block every queued write behind
                // it. See IdempotentWrite::RELEASE_HEADER.
                return response()
                    ->json(['success' => false, 'error' => $message], 409)
                    ->header(IdempotentWrite::RELEASE_HEADER, '1');
            }

            // ⚠️ NOT A BARE `back()`. It falls through to `/` when the request
            // carries no Referer — which a privacy extension, a proxy or a
            // re-submitted form is enough to cause — and Home draws no error
            // bag, so the refusal would vanish and the control would look as
            // though it had simply done nothing. That is the silent failure
            // this whole handler exists to remove, so it must not reintroduce
            // it on its own fallback path.
            return redirect()
                ->to(url()->previous() ?: '/settings/profile')
                ->withErrors(['tenant' => $message]);
        });
    })->create();
