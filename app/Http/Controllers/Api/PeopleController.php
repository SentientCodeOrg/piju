<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Admin\AvatarService;
use App\Services\Api\WorkspacePeople;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * The people behind the ids the sync feed sends — `GET /api/v1/people`.
 *
 * ⚠️ THE ONE THING A TOKEN CANNOT WORK OUT FOR ITSELF IS WHOSE IT IS, and
 * `me` is here for that alone. Every task row carries `assigned_to` as an
 * integer; "assigned to me" is a comparison a client had no left-hand side
 * for, so the phone could draw a filter for every board, every label and
 * every kind and not that one. It was the gap the mobile plan's §8 named as
 * the one worth closing first.
 *
 * ⚠️ NOT FOLDED INTO THE SYNC FEED, AND THE REASON IS THE CURSOR. That feed is
 * an incremental walk with tombstones, and a person is not a row in this
 * workspace's history — somebody joining a team changes who can be assigned
 * without touching one task, so a bucket in the feed would either be sent whole
 * on every page (bloating a walk that already pages five resources) or would go
 * stale exactly when a colleague arrives. A directory is a small whole set
 * fetched beside the feed, the same shape and for the same reason as
 * `GET /api/v1/workspaces`.
 *
 * ⚠️ PER WORKSPACE, THROUGH THE SAME HEADER AS EVERYTHING ELSE.
 * {@see \App\Http\Middleware\SetApiTenantContext} honours `X-Tenant-Id` or
 * falls back to the default and echoes what it chose, and the roster is
 * intersected with that workspace's own boards — see
 * {@see WorkspacePeople::inWorkspace()}. A phone holding one store per
 * membership holds one directory per membership.
 *
 * ⚠️ GATED ON `READ`, LIKE THE FEED. It names nobody the feed does not already
 * imply: every id here is somebody who can view a board this token can already
 * pull, and the feed has been handing out their ids as `assigned_to` since it
 * existed. What this adds is the ability to draw them as people rather than as
 * numbers — which is the whole of it.
 *
 * ⚠️ AND IT IS NOT A USER SEARCH. There is no `?q=`, no paging and no lookup by
 * address: the answer is exactly the reader's own assignable set for one
 * workspace, which is bounded by that workspace's seats. An endpoint that took
 * a term would be a way to ask whether an address has an account here, and
 * this product refuses that question everywhere else it is asked — see the
 * single message behind `/login`.
 *
 * @package App\Http\Controllers\Api
 */
class PeopleController extends Controller
{
    /**
     * GET /api/v1/people
     *
     * @param Request $request
     * @param WorkspacePeople $people
     * @return JsonResponse
     */
    public function index(Request $request, WorkspacePeople $people): JsonResponse
    {
        $actorId = (int) $request->user()->getAuthIdentifier();

        // ⚠️ THE WORKSPACE COMES OFF THE CONNECTION, NOT OUT OF THE HEADER.
        // The middleware has already validated the caller's choice against the
        // membership list and written the result; reading the header again here
        // would be a second answer to a question already decided, and only one
        // of the two was checked.
        $tenantId = (int) TenantContext::current()['active'];

        return response()->json([
            'success' => true,
            'me' => $people->me($actorId),
            'people' => $people->inWorkspace($actorId, $tenantId),
        ]);
    }

    /**
     * GET /api/v1/people/{user}/photo — one person's face, as bytes.
     *
     * ⚠️ RE-CHECKED HERE, NOT TRUSTED FROM THE URL. The address came out of
     * this same directory's own `avatar` field, but a bearer token is a
     * standing credential rather than a session — a face fetched an hour
     * after being removed from every shared board must 404 exactly as it
     * would if it had never been visible, which is what
     * {@see WorkspacePeople::isAssignable()} re-asks rather than assumes.
     *
     * ⚠️ 404 FOR BOTH "NOT ALLOWED" AND "NO PHOTO", never 403 — the same rule
     * `Attachment::visibleTo()` follows, so the response itself never
     * confirms that `$user` is a real id this workspace can see.
     *
     * ⚠️ `setPrivate()`, LIKE `/v1/profile/photo`'s own. A face is not
     * something to leave in a shared proxy, and `response()->file()` calls
     * `setPublic()` after whatever headers it is handed — the comment says
     * private only because this calls `setPrivate()` last.
     *
     * @param Request $request
     * @param int $user
     * @param AvatarService $avatars
     * @param WorkspacePeople $people
     * @return BinaryFileResponse
     */
    public function photo(Request $request, int $user, AvatarService $avatars, WorkspacePeople $people): BinaryFileResponse
    {
        $actorId = (int) $request->user()->getAuthIdentifier();
        $tenantId = (int) TenantContext::current()['active'];

        if (!$people->isAssignable($actorId, $tenantId, $user)) {
            abort(404);
        }

        $file = $avatars->fileFor($user);

        if ($file === null || !is_file($file)) {
            abort(404);
        }

        return response()->file($file)->setPrivate()->setMaxAge(604800);
    }
}
