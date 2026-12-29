<?php

namespace App\Http\Middleware;

use App\Support\Tenancy\TenantRole;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Whoever runs THIS workspace.
 *
 * The counterpart to {@see EnsureSuperadmin}, and deliberately not the same
 * thing: that one gates the product's own screens across every workspace,
 * this one gates one workspace's settings and billing for the person who
 * pays for it. A superadmin is not automatically either — they hold no tenant
 * role, and the free-seat rule is what says they must not be handed one.
 *
 * ⚠️ IT ASKS ABOUT THE ACTIVE WORKSPACE, so it must run after
 * `SetTenantContext`. Everything in the `web` group does; a route that wanted
 * this outside that group would be asking about tenant 0 and refused, which is
 * the safe direction.
 *
 * ⚠️ PRESENTATION HIDES THE LINK, THIS REFUSES THE URL. `TasksNavigation`
 * drops the items and tabs a member may not be offered, and a link that is not
 * drawn is still a URL that can be typed — the rule `app/Helpers/gates.php`
 * states for the module gates and `/system` already follows for superadmins.
 */
class EnsureTenantAdmin
{
    public function handle(Request $request, Closure $next): Response
    {
        // The workspace the request arrived in — the same question every
        // presentation gate (`isTenantAdmin()`) asks of a link here, so the
        // two cannot drift apart when a controller later moves the connection.
        abort_unless(TenantRole::isAdminOfSession(), 403);

        return $next($request);
    }
}
