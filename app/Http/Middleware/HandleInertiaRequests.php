<?php

/**
 * Handle Inertia Requests
 *
 * What every Inertia page is given without asking, and the asset version that
 * decides when a browser has to reload rather than swap a component.
 *
 * ⚠️ SHARED PROPS ARE SENT ON EVERY VISIT, SO THE LIST IS SHORT ON PURPOSE.
 * A prop added here is added to every response for every screen, for ever —
 * including the ones that will never read it. What is here is what the chrome
 * or every screen genuinely needs: who is reading, and in what language.
 *
 * ⚠️ AND THERE IS NO `flash` PROP, WHICH THERE WAS AND WHICH READ NOTHING.
 * It asked the session for `flashMessage` and `flashType`; this product's flash
 * is a `flash` key holding `['message' => .., 'type' => ..]`, taken and
 * forgotten by `Controller::getFlashMessage()`, and the two names that were
 * being read are the VIEW variables thirty controllers assign AFTER that call.
 * So the prop was `null` on every visit no matter what any request had set —
 * dead in a way that would have stayed dead for whoever first wrote a screen
 * against it. A screen that needs a redirect's sentence should be given it by
 * its controller, in the shape that controller already builds.
 *
 * ⚠️ NO MEMBERSHIP LIST AS SUCH. `app.tenant_ids` is written in exactly one
 * place from `tenant_users` and is never read from a request, and nothing here
 * hands the browser that list to send back. What `chrome` does carry is what
 * the Blade rail already draws for this reader: the names of the workspaces
 * they belong to beside their pins, and — on a page that narrows — the lens's
 * options, one per membership, each with the id the `?workspace=` query names
 * on every Blade page today. Scoped by `Workspaces::names()` to the reader's
 * own context; never another reader's. The active workspace is a fact about
 * the request, and a screen that needs it asks its controller.
 *
 * @package App\Http\Middleware
 */

namespace App\Http\Middleware;

use Closure;
use App\Services\EditorEngine;
use Illuminate\Http\Request;
use Inertia\Middleware;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpFoundation\Response;

class HandleInertiaRequests extends Middleware
{
    /**
     * The request attribute `App\Http\Controllers\Concerns\RendersGuestScreen
     * ::guestScreen()` sets, and the `chrome`/`settings` closures below read.
     *
     * ⚠️ A CONSTANT HERE, NOT ON THE TRAIT, BECAUSE PHP REFUSES TO SAY
     * OTHERWISE. A trait constant (PHP 8.2) can only be read through a class
     * that `use`s the trait — `RendersGuestScreen::GUEST` from a class that
     * does not is a fatal "Cannot access trait constant directly", not a
     * lookup. This middleware never `use`s the trait, so the single name both
     * sides agree on has to live on a class, and this is the one both files
     * already import each other's constant from either way.
     */
    public const GUEST = 'piju.guest_screen';

    /** @var string */
    protected $rootView = 'inertia';

    /**
     * What decides a hard reload.
     *
     * ⚠️ THE VITE MANIFEST, WHICH IS WHAT ACTUALLY CHANGED. A deploy rebuilds
     * `public/build` and a browser holding the old bundle would otherwise keep
     * swapping components with code the server has stopped serving. Inertia
     * compares this string and answers a stale visit with a 409 that the client
     * turns into a full load.
     *
     * ⚠️ AND IT MUST NOT THROW WHEN THERE IS NO BUILD. The suite renders views
     * with `withoutVite()` and never builds; `parent::version()` reads the
     * manifest through the Vite instance, which throws without one.
     *
     * ⚠️ AND THE EDITOR SWITCHES (`App\Services\EditorEngine::stamp()`): a
     * tab opened before `piju:editor` flipped the engine keeps it until its
     * next visit, which this turns into a reload into the new one.
     *
     * @param Request $request
     * @return string|null
     */
    public function version(Request $request): ?string
    {
        $manifest = public_path('build/manifest.json');

        return is_file($manifest) ? md5_file($manifest) . '|' . EditorEngine::stamp() : null;
    }

    /**
     * @param Request $request
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        $user = $request->user();

        return array_merge(parent::share($request), [
            // ⚠️ FOUR FIELDS, NOT THE MODEL. `$request->user()` is a row with a
            // password hash, a two-factor secret and every column this product
            // has ever added to `users`; handing it to Inertia would serialise
            // all of it into the page's `data-page` attribute, where it is
            // readable by anything that can read the document.
            'reader' => $user === null ? null : [
                'id' => (int) $user->id,
                'name' => (string) $user->name,
                'email' => (string) $user->email,
                'is_superadmin' => (bool) $user->is_superadmin,
                // ⚠️ THE ONE FACT EVERY SCREEN NEEDS TO DRAW A GRID OR A
                // CLOCK LABEL WITHOUT ASKING THE DOM —
                // dev-docs/2026-09-25-week-start-and-time-format.md §5.
                // `weekStart` is the ISO weekday (1|6|7) `packages/core`'s
                // `monthGrid()`/`weekStart()` take as `first`; `clock` is the
                // RESOLVED `24h|12h`, never the stored `auto`. React Tier B
                // reads this prop, never `document` — SSR has no DOM.
                // `inertia.blade.php` writes the same two answers onto
                // `<html>` for the first paint, and a small effect re-syncs
                // them from this prop on every Inertia navigation, because
                // Blade renders only on a full load.
                'region' => [
                    'weekStart' => app(\App\Services\RegionPreference::class)->firstDay((int) $user->id),
                    'clock' => app(\App\Services\RegionPreference::class)->clock((int) $user->id),
                ],
            ],

            'locale' => app()->getLocale(),

            // ⚠️ A CLOSURE, SO IT IS BUILT WHEN THE RESPONSE IS, NOT WHEN THIS
            // MIDDLEWARE RUNS. The rail's pins and the lens read the tenant
            // context and the matched route, which are set by middleware that
            // may run after this one; Inertia resolves a closure prop while
            // rendering, after all of them. It is also what lets
            // `router.reload({ only: ['chrome'] })` re-ask for the chrome alone
            // after an unpin. See App\Services\Chrome.
            //
            // ⚠️ `null` FOR A GUEST SCREEN, NEVER BUILT. `Chrome::props()`
            // does not throw for nobody signed in — it describes a logged-out
            // "administrator" with no pins, which is worse than throwing,
            // because it is a cost paid silently on every hit of the
            // product's busiest guest page. `RendersGuestScreen::guestScreen()`
            // is the only thing that sets this attribute, and it does so
            // before this closure ever resolves. See
            // dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md
            // §3.7, which also refuses gating on `$request->user() === null`:
            // `/login/app/confirm` is `auth`-gated and still guest-SHAPED — it
            // draws the auth card, not the rail.
            'chrome' => fn (): ?array => $request->attributes->getBoolean(self::GUEST)
                ? null
                : app(\App\Services\Chrome::class)->props($request),

            // ⚠️ THE READER'S OWN PINS AND HOLDS, for the row menu's Pin/Unpin
            // and Snooze/"Back to my lists" on every screen (`web/readerFlags.ts`).
            // ALWAYS, so a partial reload after a flag write refreshes it too.
            'mineFlags' => \Inertia\Inertia::always(fn (): ?array => $user === null
                ? null
                : \App\Services\Mine\MineFlags::readerProp((int) $user->id)),

            // ⚠️ THE REACT SETTINGS DIALOG'S WHOLE PICTURE — the rail's
            // sections and tabs, the search index, its own chrome labels and
            // a CSRF token — shared on EVERY Inertia visit because the dialog
            // is an island that can open from any of them. Also a closure,
            // for the same reason `chrome` is one: `App\Services\SettingsDialog`
            // filters both by the tenant context this middleware runs before.
            // The Blade island reads the identical builder for the same
            // props, so the two hosts cannot drift apart. See
            // App\Services\SettingsDialog.
            //
            // ⚠️ `null` FOR A GUEST SCREEN TOO, for the identical reason —
            // there is no account to open settings on.
            'settings' => fn (): ?array => $request->attributes->getBoolean(self::GUEST)
                ? null
                : app(\App\Services\SettingsDialog::class)->props($request),

            // ⚠️ WHICH TASK BOARDS THIS DOCUMENT SUBSCRIBES TO, and it is the
            // one shared prop no SCREEN reads. `resources/views/inertia.blade.php`
            // reads it, once, to write `window.TASKS_LIVE` and pull
            // `app-partials-live.js` — the boot the four Blade pages get from
            // `app.partials.live`, which cannot be included here because that
            // partial takes a controller's `$liveSpaceIds` and there is one
            // root view for every screen.
            //
            // ⚠️ RESOLVED ONLY ON A DOCUMENT REQUEST. That template renders
            // exactly once per document — an Inertia visit carries `X-Inertia`
            // and never re-renders the root view — so resolving
            // `visibleSpaceIds()` on every visit would be a query per
            // navigation for a script tag already in the page. `null` on a
            // guest screen for the same reason `chrome` and `settings` are.
            //
            // ⚠️ AND IT IS READER-SCOPED, NOT PAGE-SCOPED, which is what makes
            // one answer per document correct: `visibleSpaceIds()` is every
            // board the reader can see, not the boards a page happens to draw,
            // so it does not change when a filter narrows or when a `<Link>`
            // moves between React screens. The only thing that changes it is a
            // membership change, which is full-load-worthy anyway. See
            // dev-docs — and `resources/js/app/live.js`'s own `watch()`, which
            // exists for pages whose visible-space set CAN change under a
            // visit and which nothing here calls.
            'live' => function () use ($request): ?array {
                if ($request->headers->has('X-Inertia') || $request->attributes->getBoolean(self::GUEST)) {
                    return null;
                }

                $adminId = (int) (\Illuminate\Support\Facades\Auth::id() ?? 0);

                // ⚠️ NOBODY SIGNED IN HAS NOTHING TO WATCH, and asking would
                // cost a query to be told so: `visibleSpaceIds(0)` answers
                // `[]` only after `canViewApp()` has read the module's viewer
                // list. An Inertia document normally requires a reader, so
                // this is the rare path — but it is the one where the answer
                // is known without asking.
                if ($adminId <= 0) {
                    return null;
                }

                return [
                    'spaces' => app(\App\Services\TaskAccessService::class)->visibleSpaceIds($adminId),
                    // ⚠️ THE COMPOSER'S OWN SOURCE, VERBATIM.
                    // `TasksServiceProvider::composeTaskLiveHold()` (:278-288)
                    // is a `View::composer` bound to `app.partials.live`, which
                    // this template does not include, so it will never run for
                    // an Inertia document. This is the same call it makes —
                    // not a session key, not a re-derivation. `hold` is a
                    // DISPLAY preference and never an access decision
                    // (live.blade.php:21-26), which is exactly why it comes
                    // from one place rather than from four controllers.
                    'hold' => app(\App\Services\LiveUpdatePreference::class)->heldFor($adminId),
                ];
            },
        ]);
    }

    /**
     * ⚠️ A LOCATION VISIT CARRIES A BODY, BECAUSE AN EMPTY ONE TOOK SIGN-IN
     * DOWN. `Inertia::location()` mints `409` + `X-Inertia-Location` with no
     * content at all, and Traefik's buffering middleware — `piju-buffering` in
     * docker-compose.prod.yml, on both hosts — cannot read a bodiless answer:
     * `vulcand/oxy/buffer: failed to read response, err: no data ready`, after
     * which it hands the browser its own plain-text 500 "Internal Server
     * Error". The Inertia client shows that in a modal and the visit never
     * leaves `/login`. Every email-and-password sign-in on production failed
     * exactly so from the Phase 7 deploy (2026-09-06, 10:54 UTC) until this
     * landed; Google and passkeys never noticed, because a 302 with Symfony's
     * redirect page and a 200 with JSON both have bodies.
     *
     * ⚠️ HERE, NOT IN THE CONTROLLERS THAT CALL `Inertia::location()`, because
     * there are five of them today and the next one would forget. The body is
     * the page Symfony's own `RedirectResponse` writes — a meta refresh and a
     * link to the same URL — so a client that is not Inertia, or a proxy that
     * renders what it buffered, still ends up where it was sent. The Inertia
     * client reads the header and never the body (`@inertiajs/core`,
     * `isLocationVisitResponse`), so nothing it does changes.
     * `InertiaRedirectsTest` pins the body beside the header.
     *
     * @param Request $request
     * @param Closure $next
     * @return Response
     */
    public function handle(Request $request, Closure $next): Response
    {
        $response = parent::handle($request, $next);

        $location = (string) $response->headers->get('X-Inertia-Location', '');

        if ($response->getStatusCode() === 409 && $location !== '' && (string) $response->getContent() === '') {
            $response->setContent((new RedirectResponse($location, 302))->getContent());
        }

        return $response;
    }
}
