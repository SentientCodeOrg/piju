<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\Workspaces;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The workspaces this credential may act in — `GET /api/v1/workspaces`.
 *
 * ⚠️ WITHOUT THIS A CLIENT CANNOT KNOW IT IS IN A SECOND WORKSPACE, AND HAS
 * NO WAY TO FIND OUT. Every other endpoint here acts in exactly one:
 * {@see \App\Http\Middleware\SetApiTenantContext} honours `X-Tenant-Id` or
 * falls back to the default, and echoes the one it chose. A phone holding one
 * cursor per membership — which is what the sync feed's cursor forces, since
 * {@see \App\Services\Api\SyncCursor} refuses one minted for another tenant —
 * needs the LIST, and until this route existed the list was reachable only
 * from a browser session. The mobile plan's Phase 3 gate is "a second
 * workspace added to the account appears without a reinstall"; this is the
 * whole of what makes that possible.
 *
 * ⚠️ AND IT CANNOT BE REPLACED BY PROBING. `SetApiTenantContext` answers 403
 * identically for a workspace that does not exist and one that merely is not
 * yours, on purpose, so that no response can be used to enumerate real ids.
 * That refusal is right and stays; this endpoint is the sanctioned answer to
 * the question it declines.
 *
 * ⚠️ GATED ON `READ`, NOT `WRITE`, like the sync feed and the push registry.
 * A device paired to read tasks must be able to say which workspaces those
 * tasks are in, or it can read none of them properly. It reveals nothing the
 * feed does not: a token that can pull a workspace's boards can already tell
 * that workspace exists.
 *
 * ⚠️ FOUR FIELDS, AND THE RESTRAINT IS THE POINT. A build can be six months
 * stale in an app store, so every field here is a promise kept for as long as
 * old versions are in the wild — adding one later is compatible, removing one
 * is not. `name` is what a picker draws, `is_default` is what it preselects,
 * `image` is what the desktop rail's switcher wears — and there is
 * deliberately no plan, no role and no seat count: each is a screen this
 * client does not have yet, and a field nobody reads is a field that goes
 * stale without anybody noticing.
 *
 * ⚠️ `image` IS AN ABSOLUTE URL ON THE BEARER ROUTE, `api.v1.workspaces.image`,
 * NOT THE WEB'S. The web's `/workspace/{tenant}/image` sits behind the
 * session guard, which a device token cannot pass; the same controller method
 * answers both, and the `v=` moves when the picture does, so a client can key
 * its cache on the whole URL. Null for a workspace with none.
 *
 * @package App\Http\Controllers\Api
 */
class WorkspaceController extends Controller
{
    /**
     * GET /api/v1/workspaces
     *
     * ⚠️ THE MEMBERSHIP LIST COMES OFF THE CONNECTION, NOT OUT OF A SECOND
     * QUERY. `SetApiTenantContext` has already read `tenant_users` for this
     * request and written the result into `app.tenant_ids`; asking again
     * would be a second answer to a question already decided, and the two can
     * differ — a membership revoked between the two reads would leave this
     * endpoint naming a workspace the same request's row-level security is
     * now refusing.
     *
     * ⚠️ `Workspaces::names()` NAMES THE SET IN THE QUERY rather than leaning
     * on the SELECT policy to filter `tenants` for it. Its own docblock gives
     * the reason and this repository has been bitten by the alternative: a
     * read that must be about a known set says so.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function index(Request $request): JsonResponse
    {
        $memberships = TenantContext::current()['ids'];

        $default = DefaultWorkspace::effectiveFor(
            (int) $request->user()->getAuthIdentifier(),
            $memberships
        );

        $workspaces = [];
        $images = Workspaces::images('api.v1.workspaces.image');

        // Name order, then id — `Workspaces::names()`'s order, which is what
        // every other list of these in the product is drawn in.
        foreach (Workspaces::names() as $id => $name) {
            $workspaces[] = [
                'id' => (int) $id,
                'name' => (string) $name,
                // ⚠️ WHERE A WRITE WITH NO WORKSPACE ON IT ACTUALLY LANDS,
                // which is not the same as "the one chosen in Settings": for
                // the great majority of accounts nothing was ever chosen, and
                // the answer is the first membership.
                // {@see DefaultWorkspace::effectiveFor()} is the one place
                // that rule is written, and the middleware resolves a
                // headerless request through the same call.
                'is_default' => (int) $id === $default,
                'image' => $images[(int) $id] ?? null,
            ];
        }

        return response()->json(['success' => true, 'workspaces' => $workspaces]);
    }
}
