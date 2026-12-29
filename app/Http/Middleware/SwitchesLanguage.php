<?php

/**
 * Switches Language
 *
 * `?lang=it` on any page: keep it, then send the browser to the same page
 * without it.
 *
 * ⚠️ THIS EXISTS FOR THE PAGES WHERE THERE IS NOBODY TO ASK. Every other
 * language control in this product writes a row — the profile column, the
 * workspace setting — and neither is reachable by somebody who has not got an
 * account yet. `Accept-Language` gets the register form into the right language
 * on its own for almost everybody; this is the way out for the rest: a shared
 * machine, a browser somebody else set up, an English-configured laptop in
 * Milan.
 *
 * ⚠️ IT REDIRECTS RATHER THAN RENDERING, and that is the same choice
 * {@see RemembersWorkspaceLens} makes about `?org=`. The parameter is an
 * instruction, not part of the page's identity, so leaving it in the bar means
 * every link copied from that page carries a language switch, and every
 * back-button press re-applies one. One redirect and the address is the page
 * again.
 *
 * ⚠️ AND THE TARGET IS THE REQUEST'S OWN URL, NEVER A PARAMETER. These pages
 * are served on the sign-in host, which is the one host that takes a password —
 * AGENTS.md's rule is that neither redirect there may read a request parameter,
 * because an open redirect on the host holding the password is the one that
 * gets used. `fullUrlWithoutQuery()` strips a key from the URL the request
 * arrived on; it cannot be aimed.
 *
 * ⚠️ GET ONLY. A redirect answering a POST drops the body, so a `?lang=` that
 * arrived on a form action would throw away the registration it was attached
 * to. Nothing in this application posts one — the control is a link — and the
 * guard is here so that staying true is not a thing somebody has to remember.
 *
 * @package App\Http\Middleware
 */

namespace App\Http\Middleware;

use App\Support\Locales;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class SwitchesLanguage
{
    /** The query key the switch is asked for with. */
    public const PARAM = 'lang';

    /**
     * @param Request $request
     * @param Closure $next
     * @return Response
     */
    public function handle(Request $request, Closure $next): Response
    {
        if (!$request->isMethod('GET') || !$request->query->has(self::PARAM)) {
            return $next($request);
        }

        $wanted = $request->query(self::PARAM);

        // ⚠️ A LANGUAGE THIS APPLICATION DOES NOT CARRY IS DROPPED, not
        // refused. The value ends up on `lang/` and on a Vite entry name, so it
        // cannot be trusted — and a 404 or a 422 in front of a sign-in form,
        // over a language, is a worse answer than the page in English.
        if (is_string($wanted) && Locales::isShipped($wanted)) {
            $request->session()->put(Locales::SESSION, $wanted);
        }

        // ⚠️ EVEN WHEN IT WAS REFUSED. A `?lang=` that stayed in the address
        // bar because nothing shipped for it is a switch that looks pressed
        // and did nothing; the redirect happens for the parameter's presence,
        // not for its validity.
        return redirect()->to($request->fullUrlWithoutQuery(self::PARAM));
    }
}
