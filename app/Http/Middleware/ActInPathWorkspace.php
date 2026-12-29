<?php

namespace App\Http\Middleware;

use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * The `/api/v1/workspace/{tenant}/*` mirrors' gate: the workspace is the one
 * in the PATH, checked here, and acted in before the controller runs — A4 of
 * dev-docs/2026-09-24-desktop-settings-and-language.md.
 *
 * ⚠️ NOT `tenant.admin`. That asks {@see TenantRole::isAdminOfSession()},
 * i.e. {@see TenantContext::applied()}, which on `api.*` is `X-Tenant-Id` or
 * the token's default ({@see SetApiTenantContext}) — so an admin of A whose
 * default is A could aim at B, and an admin of B whose default is A could not
 * reach B at all.
 *
 * ⚠️ MEMBERSHIP FROM `app.tenant_ids`, NEVER FROM THE REQUEST. That list was
 * written from `tenant_users` (suspended rows excluded) by
 * `SetApiTenantContext`; the path only picks a member of it. A workspace that
 * does not exist and one that is not yours answer the same 403, as
 * `SetApiTenantContext` does, so no answer enumerates ids.
 *
 * ⚠️ AND THE PATH OVERWRITES WHAT THE WEB CONTROLLERS READ: `?workspace=`
 * (`WorkspaceSectionContext`), `tenant_id` in the body (the General form
 * requests) and in the query (`SpaceTemplateController::index()`). A body
 * naming another workspace is replaced, never honoured.
 */
class ActInPathWorkspace
{
    /**
     * @param Request $request
     * @param Closure $next
     * @param string $role `admin` (default) or `member` — the templates list is open to members on the web too.
     * @return Response
     */
    public function handle(Request $request, Closure $next, string $role = 'admin'): Response
    {
        $tenant = (int) $request->route('tenant');
        $userId = (int) (Auth::id() ?? 0);

        $allowed = in_array($tenant, TenantContext::current()['ids'], true)
            && ($role === 'member' || TenantRole::isAdminOf($tenant, $userId));

        if (!$allowed) {
            return new JsonResponse([
                'success' => false,
                'error' => __('http.tenant_not_yours'),
            ], 403);
        }

        TenantContext::actIn($tenant);

        $request->query->set('workspace', (string) $tenant);
        // The query too: a JSON GET's input source is its body, not the query
        // `SpaceTemplateController::index()` reads.
        $request->query->set('tenant_id', (string) $tenant);
        $request->merge(['tenant_id' => $tenant]);

        $response = $next($request);

        // What was acted in: the path, not the header or the token's default.
        $response->headers->set(SetApiTenantContext::HEADER, (string) $tenant);

        return $response;
    }
}
