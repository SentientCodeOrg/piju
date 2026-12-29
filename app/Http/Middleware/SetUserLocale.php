<?php

/**
 * Set User Locale
 *
 * Puts the language this request should be answered in on the request.
 *
 * ⚠️ WITHOUT THIS, `language_preference` IS A COLUMN NOTHING READS ON A PAGE.
 * The notification mailers and the digest each call `app()->setLocale()` around
 * their own render, so a person's language reaches their EMAIL and never their
 * SCREEN: every web request ran at `APP_LOCALE`, and an Italian member of staff
 * got Italian mail about an English page. Nothing failed, and the setting looked
 * as though it worked.
 *
 * ⚠️ IT ALSO DECIDES WHICH STRINGS THE BROWSER GETS. The layout loads
 * `resources/js/lang/{locale}.js` by `app()->getLocale()`, so this is the one
 * place that answers the question for both halves of the application at once —
 * `__()` on the server and `t()` in the browser read the same locale because
 * they read the same call.
 *
 * ⚠️ EVERY ANSWER IS VALIDATED, NONE IS TRUSTED. Two of the five are set by a
 * person and one is set by anybody at all, and the value is used to build a
 * path (`lang/{locale}`, and the Vite entry name). Anything that is not one of
 * the locales actually shipped is ignored in favour of the next answer down —
 * so a stray value degrades to another language rather than to a missing
 * translation file or a manifest lookup for an entry that was never built.
 *
 * ⚠️ FIVE ANSWERS, IN ORDER, and the order is the whole design:
 *
 *  1. The person's own `language_preference`. Somebody who chose has chosen.
 *  2. Their active workspace's `locale` setting — what the profile tab's blank
 *     option has promised in three languages since it was written. A workspace
 *     hiring in Milan makes Italian the language its people arrive on.
 *  3. A language picked on the way in, kept in the session by
 *     {@see SwitchesLanguage}. This is the one answer available to somebody
 *     with no account: the switch on the sign-in shell.
 *  4. `Accept-Language` — the machine's own language, which is to say the
 *     reader's OS setting. {@see \App\Support\BrowserLocale}.
 *  5. `config('app.locale')`.
 *
 * ⚠️ THE HEADER IS BELOW THE WORKSPACE AND NOT ABOVE IT, deliberately. A
 * workspace that set a language decided something; a browser merely reports
 * one, and a French-configured laptop borrowed for an afternoon must not put a
 * whole workspace into a language nobody there set. It is above the configured
 * default because that default is one answer for the entire installation and
 * is reachable from no screen at all.
 *
 * ⚠️ AND THE WORKSPACE IT ASKS IS THE ACTIVE ONE, which is why this runs AFTER
 * `SetTenantContext` — see the ordering in `bootstrap/app.php`, where both are
 * appended to the `web` group in that order. Ahead of it there is no
 * `app.tenant_id` to read, so every request would take the instance default and
 * the setting would look as though it did nothing.
 *
 * @package App\Http\Middleware
 */

namespace App\Http\Middleware;

use App\Support\BrowserLocale;
use App\Support\Locales;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

class SetUserLocale
{
    /**
     * @param Request $request
     * @param Closure $next
     * @return Response
     */
    public function handle(Request $request, Closure $next): Response
    {
        $chosen = $this->chosen($request);

        if ($chosen !== null) {
            app()->setLocale($chosen);

            return $next($request);
        }

        $detected = BrowserLocale::negotiate($request->header('Accept-Language'));

        if ($detected !== null) {
            app()->setLocale($detected);
        }

        $response = $next($request);

        // ⚠️ THE ANSWER DEPENDS ON A REQUEST HEADER, SO IT HAS TO SAY SO. A
        // cache — a CDN, a proxy, the browser's own — is entitled to serve one
        // stored copy of a URL to every reader unless a response tells it what
        // varied, and the sign-in page is the most cacheable-looking page in
        // the product: no session to speak of, identical for everybody, and now
        // in a different language per reader. Set only on the branch that read
        // the header: a page decided by somebody's column or their workspace
        // does not vary by it, and claiming it does would split those caches
        // for nothing.
        $response->headers->set('Vary', 'Accept-Language', false);

        return $response;
    }

    /**
     * A language somebody actually chose, at any of the three places they can.
     *
     * ⚠️ THE FIRST TWO ARE ONLY FOR SOMEBODY SIGNED IN. A guest has no
     * workspace — the context middleware leaves `app.tenant_id` at 0 for them —
     * and reading a workspace language for one would be a page's language
     * telling a stranger which workspace the connection last served.
     *
     * @param Request $request
     * @return string|null
     */
    private function chosen(Request $request): ?string
    {
        if (Auth::check()) {
            $own = Auth::user()->language_preference;

            if (is_string($own) && Locales::isShipped($own)) {
                return $own;
            }

            $workspace = Locales::forWorkspace();

            if ($workspace !== null) {
                return $workspace;
            }
        }

        // ⚠️ ASKED FOR EVERYBODY, signed in or not. Somebody who picked a
        // language on the sign-in shell and then registered keeps it for the
        // rest of that session even before any row exists to hold it — and for
        // a member of a workspace with no language of its own, the switch is
        // the only control between them and the configured default.
        return $request->hasSession() ? Locales::chosen() : null;
    }
}
