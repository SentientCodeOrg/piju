<?php

namespace App\Http\Controllers\Concerns;

use App\Http\Middleware\HandleInertiaRequests;
use App\Support\Locales;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;

/**
 * What every one of the eight screens on the sign-in host needs from
 * `Inertia::render()`, said once — the guest twin of `RendersSystemScreen`.
 *
 * ⚠️ THE ROOT VIEW CHANGES, NOT THE MIDDLEWARE'S DEFAULT. `HandleInertia
 * Requests::$rootView` stays `'inertia'`, because `Inertia\Middleware::
 * handle()` calls `Inertia::setRootView($this->rootView($request))` BEFORE
 * the controller runs, and `ResponseFactory::render()` reads whatever
 * `setRootView()` was called LAST — so this trait's own call, made from
 * inside the controller, wins. See
 * `dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md` §3.4,
 * which refuses overriding `rootView($request)` against a second path list
 * that would have to track `config('piju.auth_paths')` without ever being
 * allowed to drift from it, for a decision the controller is standing right
 * next to.
 *
 * ⚠️ `HandleInertiaRequests::GUEST` IS A REQUEST ATTRIBUTE, NOT A SESSION
 * KEY OR A HEADER, AND IT LIVES ON THE MIDDLEWARE, NOT ON THIS TRAIT. It only
 * has to survive the one request it is set on. `HandleInertiaRequests::
 * share()`'s `chrome`/`settings` closures read it (see that file) AFTER this
 * method has already run, because Inertia resolves a closure prop while
 * building the response, not while the middleware shares it — the same
 * ordering that already lets those closures read the tenant context today.
 * ⚠️ AND IT CANNOT LIVE ON THIS TRAIT INSTEAD. A trait constant (PHP 8.2) is
 * only reachable through a class that `use`s the trait; `HandleInertia
 * Requests` never does, so `RendersGuestScreen::GUEST` from inside it would
 * be a fatal "Cannot access trait constant directly" — checked by running
 * this, not assumed.
 *
 * ⚠️ `langs` IS BUILT HERE, NOT BY EACH CONTROLLER (plan §3.8). Every one of
 * the eight screens draws the identical switch, from the identical list,
 * with the identical URL shape — `request()->fullUrlWithQuery(['lang' =>
 * $code])`, this page's own URL with one key added. Building it once is
 * what keeps a ninth screen from getting it wrong.
 *
 * ⚠️ THE CURRENT LANGUAGE CARRIES `href => null`, AND THAT IS THE SIGNAL, NOT
 * A SAVING. `LanguageWays` draws a bare `<span aria-current>` for the locale
 * you are already reading and an `<a>` for the others, so the address of
 * "switch to the page you are on" never existed in the document at all. Building one here and leaving the browser tree to drop
 * it puts `?lang=en` back into the props blob, where `OnboardingLanguageTest`
 * reads it as an offer this host does not make. `LanguageWays` branches on
 * `href === null` for the same reason: one fact, decided here, not two
 * (`current` still says which one it is, for the styling and `aria-current`).
 *
 * ⚠️ `title` AND `lead` ARE NOT BUILT HERE. They are one sentence apiece and
 * differ on every screen, so each controller passes them in its own
 * `$props`, already translated with `__()` — this trait supplies only what
 * every screen shares.
 *
 * ⚠️ `brand()` AND `foot()` ARE HERE FOR THE OPPOSITE REASON. They are the
 * same three lines on all eight screens, and they were the same three lines
 * copied into five controllers until 2026-09-06 — a shape where the mark
 * moves on seven screens and stays put on the eighth. Every screen's `brand`
 * and `foot` props now come from these two methods.
 */
trait RendersGuestScreen
{
    /**
     * @param Request $request
     * @param string $component The Inertia component under `resources/js/web/screens/Auth/`.
     * @param array<string, mixed> $props The screen's own data — `title` and `lead` included, both already `__()`-translated.
     * @return InertiaResponse
     */
    protected function guestScreen(Request $request, string $component, array $props = []): InertiaResponse
    {
        $request->attributes->set(HandleInertiaRequests::GUEST, true);

        Inertia::setRootView('inertia-auth');

        $locale = app()->getLocale();

        // ⚠️ `$props + [...]`, NOT `array_merge(...)` — see `RendersSystemScreen`'s
        // own docblock for why: PHP's `+` keeps the LEFT array's value on a
        // key both sides name, so a screen's own `status`/`langs` (neither
        // should ever pass one) wins visibly rather than vanishing into
        // whatever this trait decided instead.
        return Inertia::render($component, $props + [
            'status' => $request->session()->get('status'),
            'langs' => array_map(static fn (string $code): array => [
                'code' => $code,
                'name' => Locales::name($code),
                'current' => $code === $locale,
                'href' => $code === $locale ? null : $request->fullUrlWithQuery(['lang' => $code]),
            ], Locales::shipped()),
        ]);
    }

    /**
     * The mark and the product name the card wears — `auth/layout.blade.php`'s
     * own `.brand` block.
     *
     * @return array<string, string>
     */
    protected function brand(): array
    {
        return [
            'name' => (string) config('app.name'),
            'markSrc' => versionedAsset('/assets/img/logo-square.svg'),
        ];
    }

    /**
     * The copyright line under every card on this host.
     *
     * ⚠️ NOT A `__()` STRING, BECAUSE IT NEVER WAS ONE. The Blade layout wrote
     * `&copy; {{ date('Y') }}` and a link to `config('app.website')`; the year
     * and the holder are facts, not sentences, and translating a symbol and a
     * company name would invent three keys that can only ever hold the same
     * value.
     *
     * @return array<string, string>
     */
    protected function foot(): array
    {
        return [
            'notice' => '© ' . date('Y'),
            'holder' => (string) config('app.copyright_holder'),
            'href' => (string) config('app.website'),
        ];
    }
}
