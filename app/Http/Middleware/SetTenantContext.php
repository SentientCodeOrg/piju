<?php

namespace App\Http\Middleware;

use App\Services\TaskAccessService;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\DefaultWorkspace;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Puts the tenant context on the connection for every request.
 *
 * ⚠️ RUNS UNCONDITIONALLY, INCLUDING FOR GUESTS. The context is session-scoped
 * on a connection PHP-FPM reuses, so skipping the guest case would let one
 * request inherit the previous user's memberships. Guests get an explicit clear.
 *
 * ⚠️ THE ACTIVE TENANT MAY COME FROM THE REQUEST; THE MEMBERSHIP LIST MAY NOT.
 * `apply()` rejects an active tenant outside the membership list, so a forged
 * header can at worst name a tenant the user already belongs to.
 */
class SetTenantContext
{
    public function handle(Request $request, Closure $next): Response
    {
        // ⚠️ THE ACCESS CACHE IS PER REQUEST, AND THIS IS WHERE A REQUEST
        // BEGINS. TaskAccessService memoises visible space ids, roles and
        // grants, and it is bound `scoped` so that one request's services share
        // one answer — see TasksServiceProvider, where resolving it per
        // injection meant a flush reached nobody. A scoped instance is only
        // dropped when the framework says so, which a web server does between
        // requests and a test process does not: two `$this->get()` calls in one
        // test would otherwise have the second read the first's roles. Measured
        // on the superadmin usage page, which asks about two workspaces in
        // two requests and answered the second with the first's people.
        //
        // ⚠️ AND IT BELONGS HERE RATHER THAN IN A `terminating` CALLBACK,
        // because what makes those answers stale is precisely what this
        // middleware is about to change: which workspaces the connection can
        // see. Flushed before the context is applied, never after — a read
        // during THIS request must not find the last one's.
        app(TaskAccessService::class)->flush();

        $user = Auth::user();

        if ($user === null) {
            TenantContext::clear();

            return $next($request);
        }

        $memberships = TenantContext::membershipsFor((int) $user->getAuthIdentifier());

        $active = $request->session()->get('active_tenant_id');
        $active = is_numeric($active) ? (int) $active : null;

        if ($active !== null && !in_array($active, $memberships, true)) {
            $active = null;    // stale or forged
        }

        // ⚠️ THE DEFAULT CHOSEN IN SETTINGS, before the first membership. It
        // is kept in `preferences` and copied into the session here, once per
        // sign-in, so the person lands in the workspace they chose rather
        // than the one with the lowest id — which is what "no session value"
        // used to mean after every sign-out.
        if ($active === null) {
            $stored = DefaultWorkspace::for((int) $user->getAuthIdentifier());

            if ($stored !== null && in_array($stored, $memberships, true)) {
                $active = $stored;
                $request->session()->put('active_tenant_id', $stored);
            }
        }

        TenantContext::apply($memberships, $active, (int) $user->getAuthIdentifier());

        return $next($request);
    }
}
