<?php

namespace App\Http\Middleware;

use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\DefaultWorkspace;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Puts the tenant context on the connection for every API request.
 *
 * ⚠️ WITHOUT THIS THE API ANSWERS AN EMPTY DATABASE, WITH A 200.
 * {@see SetTenantContext} is appended to the **web** group only, and it reads
 * the active tenant out of the session. `routes/api.php` is the `api` group,
 * which is stateless and has no session — so before this existed an
 * authenticated token holder reached a controller with no `app.tenant_ids` set
 * at all, every query was filtered to nothing by FORCE row-level security, and
 * the response was a perfectly ordinary 200 with an empty list. No error, no
 * log line, nothing to grep for. The sync feed and the command endpoint both
 * live in that group, so this is the first thing they need.
 *
 * ⚠️ `Auth::guard('sanctum')`, NOT `Auth::user()`, AND THE DIFFERENCE IS TOTAL.
 * The default guard is `web` (config/auth.php), which resolves from the
 * session. Called here it returns null for every bearer token, this middleware
 * would clear the context on each one, and the result is *precisely the bug
 * above* — reintroduced by the code meant to fix it, with the same silent
 * shape. The sanctum guard covers both cases: a token, and a cookie session for
 * a first-party caller.
 *
 * ⚠️ THE ACTIVE TENANT COMES FROM THE REQUEST; THE MEMBERSHIP LIST NEVER DOES.
 * Postgres believes `app.tenant_ids` absolutely, so the list is read from
 * `tenant_users` and only the CHOICE among it is the caller's. A header naming
 * a tenant outside the list is refused rather than quietly replaced.
 *
 * ⚠️ AND THAT REFUSAL IS WHERE THIS DIVERGES FROM THE WEB DELIBERATELY. On the
 * web a stale `active_tenant_id` in the session is an ordinary event — somebody
 * left a workspace — and falling back to the first membership is right,
 * because the reader watches the UI switch and can see what happened. An API
 * caller sees nothing. Handing it a DIFFERENT workspace's rows than the ones
 * it named would be merged into the wrong local store by a sync client, and its
 * tombstones applied to the wrong board. So a named tenant is honoured or
 * refused, never substituted.
 *
 * ⚠️ 403 IS THE SAME ANSWER FOR A TENANT THAT DOES NOT EXIST and one that
 * merely is not yours. The check is membership, so the response cannot be used
 * to probe which workspace ids are real.
 */
class SetApiTenantContext
{
    /**
     * Names the workspace to act in, and echoes the one that was chosen.
     *
     * Sent by the caller; set on every successful response, INCLUDING when the
     * caller sent none. That echo is the point: without it, "I did not say
     * which workspace" and "I said one and it was honoured" produce
     * identical output, and a client merging a feed cannot tell which board it
     * is holding.
     */
    public const HEADER = 'X-Tenant-Id';

    /**
     * Handle an incoming request.
     *
     * @param Request $request
     * @param Closure $next
     * @return Response
     */
    public function handle(Request $request, Closure $next): Response
    {
        $user = Auth::guard('sanctum')->user();

        // ⚠️ UNCONDITIONAL, INCLUDING FOR AN UNAUTHENTICATED CALLER. The value
        // is session-scoped on a connection PHP-FPM reuses, so an unauthorised
        // request that merely skipped this would inherit whoever held the
        // connection last.
        if ($user === null) {
            TenantContext::clear();

            return $next($request);
        }

        $memberships = TenantContext::membershipsFor((int) $user->getAuthIdentifier());
        $named = $this->namedTenant($request);

        if ($named !== null && !in_array($named, $memberships, true)) {
            // Cleared before refusing, for the same reason as above: a refusal
            // that leaves the previous request's context standing is a refusal
            // that only protected this one route.
            TenantContext::clear();

            return new JsonResponse([
                'success' => false,
                'error' => __('http.tenant_not_yours'),
            ], 403);
        }

        // No header: the default chosen in Settings, which is what the web
        // session would hold — so a phone and a browser agree about where a
        // create with no board lands.
        //
        // ⚠️ THROUGH `effectiveFor()`, WHICH IS THE SAME CALL
        // App\Http\Controllers\Api\WorkspaceController MAKES TO ANSWER
        // `is_default`. These three lines used to live here alone, and a
        // client has to be able to know what a headerless write will do
        // without sending one to find out — so the rule is now stated once
        // and read from both ends. Written twice they drift silently: the
        // phone draws one workspace as the default and the writes land in
        // another.
        if ($named === null) {
            $named = DefaultWorkspace::effectiveFor((int) $user->getAuthIdentifier(), $memberships);
        }

        TenantContext::apply($memberships, $named, (int) $user->getAuthIdentifier());

        $response = $next($request);

        // What was actually acted in — `apply()` falls back to the first
        // membership, and a caller that named nothing has no other way to learn
        // which that was. Unless an inner middleware already said — the
        // `/v1/workspace/{tenant}/*` mirrors act in their path's workspace
        // ({@see ActInPathWorkspace}).
        if (!$response->headers->has(self::HEADER)) {
            $response->headers->set(self::HEADER, (string) ($named ?? ($memberships[0] ?? 0)));
        }

        return $response;
    }

    /**
     * The workspace this request asks to act in, if it asks at all.
     *
     * ⚠️ A NON-NUMERIC HEADER IS A NAMED TENANT, NOT AN ABSENT ONE. Reading
     * `X-Tenant-Id: nonsense` as "said nothing" would silently fall back to the
     * first membership and hand back another workspace's rows under a header
     * echoing an id the caller never sent. It cannot match any membership, so
     * it is refused by the caller of this method.
     *
     * @param Request $request
     * @return int|null null when the caller named no workspace
     */
    private function namedTenant(Request $request): ?int
    {
        $header = trim((string) $request->header(self::HEADER, ''));

        if ($header === '') {
            return null;
        }

        return ctype_digit($header) ? (int) $header : 0;
    }
}
