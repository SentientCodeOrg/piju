<?php

/**
 * Route By Host
 *
 * Keeps the application on one host and sign-in on the other.
 *
 * ⚠️ IT IS INERT UNLESS BOTH HOSTS ARE CONFIGURED, and that is deliberate
 * rather than defensive. A local checkout, a CI run and a preview deploy all
 * serve everything from one name; a middleware that guessed at the split from
 * one half of it would redirect a developer's browser to a host that does not
 * resolve, and the failure would look like the application being broken.
 *
 * ⚠️ THE SIGN-IN HOST SERVES AN ALLOWLIST. Anything not on it is sent to the
 * application host, so a route added tomorrow is reachable in one place until
 * somebody deliberately publishes it in the other. A denylist would have the
 * opposite default, and the thing it would leak first is whatever was added
 * last.
 *
 * ⚠️ AND NEITHER REDIRECT READS A REQUEST PARAMETER. Both targets are built
 * from config and the request's own path — never from a `?next=`, `?return=` or
 * `Referer`, because a login page that redirects where the query string says is
 * an open redirect, and an open redirect on the host that takes the password is
 * the one that gets used.
 *
 * ⚠️ AND A REDIRECT KEEPS THE METHOD IT WAS GIVEN. A 302 answering a POST is
 * refetched as a GET, with the body dropped — which is not a redirect at all
 * but a silent downgrade, and the route on the other side then refuses the
 * method it never asked for. It shipped exactly that way: the sign-out form,
 * rendered on every application page, POSTed to the application host, was sent
 * to the sign-in host as a 302, arrived as a GET, and answered 405. `logout`
 * has since come off `auth_paths` where it never belonged, but the downgrade
 * was the middleware's, so the middleware answers a non-GET with a 307 — the
 * one redirect status a browser may not rewrite.
 *
 * @package App\Http\Middleware
 */

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RouteByHost
{
    /**
     * @param Request $request
     * @param Closure $next
     * @return Response
     */
    public function handle(Request $request, Closure $next): Response
    {
        $app = (string) config('piju.hosts.app', '');
        $auth = (string) config('piju.hosts.auth', '');

        if ($app === '' || $auth === '') {
            return $next($request);
        }

        $host = $request->getHost();

        if ($host === $auth && !$this->isAuthPath($request)) {
            return redirect()->away($this->urlOn($app, $request), $this->status($request));
        }

        if ($host === $app && $this->isAuthPath($request)) {
            return redirect()->away($this->urlOn($auth, $request), $this->status($request));
        }

        // A host that is neither is somebody else's problem — a health check, a
        // direct hit on the container, a name pointed here by mistake. Passing
        // it through leaves the application's own guards to answer, which is
        // what they are for.
        return $next($request);
    }

    /**
     * 302 for a read, 307 for anything else.
     *
     * ⚠️ 307 IS THE ONLY ONE THAT KEEPS THE METHOD. 301 and 302 are rewritten
     * to GET by every browser there is, and 303 says to do so; a POST sent
     * across the split under any of them arrives without its method or its
     * body, and is answered 405 by whichever route was declared POST-only.
     * GET and HEAD stay on 302 because nothing about them needs preserving and
     * a plain redirect is what a cache, a crawler and a bookmark expect.
     *
     * @param Request $request
     * @return int
     */
    private function status(Request $request): int
    {
        return $request->isMethod('GET') || $request->isMethod('HEAD') ? 302 : 307;
    }

    /**
     * Is this one of the paths sign-in serves?
     *
     * ⚠️ WHOLE SEGMENTS. `str_starts_with($path, 'login')` would also match
     * `loginish` and `login-as-somebody`, and the point of an allowlist is lost
     * the moment a prefix test decides what is on it.
     *
     * @param Request $request
     * @return bool
     */
    private function isAuthPath(Request $request): bool
    {
        return $this->isListed($request, 'piju.auth_paths');
    }

    /**
     * Whole-segment match against the authentication path list.
     *
     * @param Request $request
     * @param string $key
     * @return bool
     */
    private function isListed(Request $request, string $key): bool
    {
        $path = trim($request->path(), '/');

        foreach ((array) config($key, []) as $allowed) {
            $allowed = trim((string) $allowed, '/');

            if ($path === $allowed || str_starts_with($path, $allowed . '/')) {
                return true;
            }
        }

        return false;
    }

    /**
     * The same request, asked of the other host.
     *
     * ⚠️ ALWAYS https. These two names exist together only in a deployment that
     * terminates TLS in front of the application, and a redirect that dropped to
     * http would hand the session cookie to the first network in the way. There
     * is no configuration to get this wrong with.
     *
     * ⚠️ THE QUERY STRING RIDES, THE PATH IS THE REQUEST'S OWN. Neither is read
     * from anything the caller can aim: the host comes from config and the path
     * from the URL that was actually asked for.
     *
     * @param string $host
     * @param Request $request
     * @return string
     */
    private function urlOn(string $host, Request $request): string
    {
        $query = $request->getQueryString();

        return 'https://' . $host . '/' . ltrim($request->path(), '/') . ($query !== null ? '?' . $query : '');
    }
}
