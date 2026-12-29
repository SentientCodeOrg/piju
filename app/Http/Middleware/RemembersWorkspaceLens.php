<?php

namespace App\Http\Middleware;

use App\Support\Tenancy\TenantContext;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The workspace filter follows the reader from page to page.
 *
 * `?workspace=` is what {@see \App\Http\Controllers\Concerns\NarrowsToWorkspace}
 * reads, and it was request state and nothing else: a reader who narrowed Home
 * to one workspace and pressed "Spaces" in the rail got every workspace
 * back, because the rail's links are plain paths. Four pages wear the filter
 * and the choice survived none of them.
 *
 * ⚠️ IT REMEMBERS, THEN REDIRECTS — it does not narrow anything itself. A page
 * arriving without `workspace` when one is remembered is answered with a
 * redirect to the same URL carrying it, so:
 *
 *  - the URL is still the whole truth. A bookmark, a copied link and a shared
 *    link all mean one thing, which is the rule the sort links on the spaces
 *    list are written to ("LINKS, NOT A <select>"). Remembering silently would
 *    make a bare `/spaces` mean two different pages on two different days.
 *  - every entry point is covered, not just the rail — a card, a search
 *    result, a notification link. Appending the choice to hrefs instead would
 *    mean finding every one of them, and missing one drops the filter without
 *    a word.
 *
 * ⚠️ IT DOES NOT MAKE THE OFFLINE CACHE HONEST, and nothing here should be
 * read as claiming it does. `public/sw.js` keys the page cache on
 * `origin + pathname` (`pageKeyFor`), so `?workspace=` has never been part of
 * it — as `?q=`, `?sort=` and `?archived=` never were. Offline, a bare path is
 * answered with whatever copy of that path was cached last, lens or no lens,
 * and the redirect cannot run because there is no network to run it. Making
 * the query part of the key is a change to the worker, not to this.
 *
 * ⚠️ `?workspace=all` IS A CHOICE, NOT AN ABSENCE. Without a token for it the
 * memory could never be turned off: the "All" pill would be a bare path, and a
 * bare path is precisely what this middleware fills in.
 *
 * ⚠️ THE MEMORY IS THE SESSION, NEVER `preferences`. A filter is a browsing
 * mode that dies with the session; {@see \App\Support\Tenancy\DefaultWorkspace}
 * is the durable answer to a different question — which workspace a write
 * with no row lands in. Merging them would turn "where my new board goes" into
 * "hide the other workspaces", and reads span every workspace by design.
 *
 * ⚠️ AND IT IS STILL NOT A GUARD. Nothing here widens what may be read: the
 * remembered id is checked against the membership list on every request, and
 * the controller checks it again before {@see \App\Support\Tenancy\Lens} sees
 * it. The worst a stale or forged value can do is name a workspace the
 * reader is already in.
 */
class RemembersWorkspaceLens
{
    /** Where the choice is kept, for as long as the session lasts. */
    public const SESSION_KEY = 'workspace_lens';

    /**
     * ⚠️ WHAT THIS KEY WAS CALLED BEFORE THE RENAME, read once and moved.
     * Renaming the key alone would have made every signed-in session forget the
     * workspace it had narrowed to at the moment of deploy — Home, Focus, Plan
     * my day and the spaces list all silently widening from one workspace to
     * all of them, for everybody at once, with nothing on screen to say why.
     * The URL paths were renamed with no compatibility layer on purpose; a
     * session value is not a URL, and carrying it across costs one read.
     */
    private const LEGACY_SESSION_KEY = 'organisation_lens';

    /** What "every workspace" looks like in a URL. */
    public const ALL = 'all';

    public function handle(Request $request, Closure $next): Response
    {
        // ⚠️ GET ONLY. A redirect is free on a page load and wrong on anything
        // else; a POST answered with a 302 to itself loses its body.
        if (!$request->isMethod('GET') || !$request->hasSession()) {
            return $next($request);
        }

        $asked = $request->query('workspace');
        $asked = is_string($asked) ? $asked : '';

        if ($asked === self::ALL) {
            $request->session()->forget(self::SESSION_KEY);

            return redirect()->to($this->canonical($request, null));
        }

        // ⚠️ REMEMBERED EVEN WHEN IT IS NOT THEIRS TO SEE — no. Membership is
        // read from `app.tenant_ids`, which SetTenantContext wrote from
        // `tenant_users` this request; anything else is dropped on the floor
        // rather than stored for the next page to act on.
        $memberships = TenantContext::current()['ids'];

        if (ctype_digit($asked)) {
            if (in_array((int) $asked, $memberships, true)) {
                $request->session()->put(self::SESSION_KEY, (int) $asked);
            }

            // ⚠️ NO REDIRECT, INCLUDING FOR AN WORKSPACE THEY ARE NOT IN.
            // The controller already ignores one, and the page it draws is the
            // honest answer to the URL that was asked for. Bouncing it would
            // turn a harmless typo into a URL the reader did not type.
            return $next($request);
        }

        $remembered = $request->session()->get(self::SESSION_KEY);

        if ($remembered === null && $request->session()->has(self::LEGACY_SESSION_KEY)) {
            $remembered = $request->session()->pull(self::LEGACY_SESSION_KEY);
            $request->session()->put(self::SESSION_KEY, $remembered);
        }
        $remembered = is_numeric($remembered) ? (int) $remembered : null;

        if ($remembered === null) {
            return $next($request);
        }

        // Left the workspace since choosing it — forget, and answer the page
        // that was actually asked for rather than redirecting into a filter
        // that no longer means anything.
        if (!in_array($remembered, $memberships, true)) {
            $request->session()->forget(self::SESSION_KEY);

            return $next($request);
        }

        return redirect()->to($this->canonical($request, $remembered));
    }

    /**
     * The same URL, with the workspace set or taken off.
     *
     * ⚠️ EVERY OTHER PARAMETER SURVIVES. These pages carry state of their own —
     * the day on Plan my day, the skipped tasks on Focus, the search and the
     * order on the spaces list — and a redirect that dropped them would read
     * as the page resetting itself.
     */
    private function canonical(Request $request, ?int $tenantId): string
    {
        $query = $request->query();
        unset($query['workspace']);

        if ($tenantId !== null) {
            $query['workspace'] = $tenantId;
        }

        $path = '/' . ltrim($request->path(), '/');

        return $path . ($query === [] ? '' : '?' . http_build_query($query));
    }
}
