<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\InvitationRefused;
use App\Services\Invitations;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The invitations waiting for the signed-in person — the desktop's and the
 * phone's banner, drawn from `GET /api/v1/invitations`.
 *
 * ⚠️ A SMALL CONTROLLER OF ITS OWN, NOT THE WEB'S. The web `take()`/`decline()`
 * answer through a flash and a redirect, and `take()` writes the session's
 * active workspace; a bearer client has neither. The rules are the service's:
 * {@see Invitations::awaitingFor()} lists only to a proven address, and both
 * verbs refuse somebody else's id and a missing one with one reason.
 *
 * ⚠️ NO WORKSPACE IN THE PATH. These act on none the caller is in — that is
 * the point of them — so there is no `ActInPathWorkspace`.
 *
 * @package App\Http\Controllers\Api
 */
class InvitationController extends Controller
{
    public function __construct(private readonly Invitations $invitations)
    {
    }

    /** GET /api/v1/invitations */
    public function index(Request $request): JsonResponse
    {
        return response()->json([
            'invitations' => array_map(static fn (array $row): array => [
                'id' => $row['id'],
                'tenant_id' => $row['tenant_id'],
                'tenant_name' => $row['tenant_name'],
                'role' => $row['role'],
                'expires_at' => $row['expires_at']->toIso8601String(),
            ], $this->invitations->awaitingFor($request->user())),
        ]);
    }

    /** POST /api/v1/invitations/{invitation}/accept */
    public function accept(Request $request, int $invitation): JsonResponse
    {
        try {
            $tenant = $this->invitations->acceptAddressedTo($invitation, $request->user(), null);
        } catch (InvitationRefused $e) {
            return $this->refused($e);
        }

        return response()->json(['tenant_id' => $tenant]);
    }

    /** POST /api/v1/invitations/{invitation}/decline */
    public function decline(Request $request, int $invitation): JsonResponse
    {
        try {
            $this->invitations->declineAddressedTo($invitation, $request->user());
        } catch (InvitationRefused $e) {
            return $this->refused($e);
        }

        return response()->json(['declined' => true]);
    }

    private function refused(InvitationRefused $e): JsonResponse
    {
        return response()->json(['error' => __('profile.' . $e->reason), 'reason' => $e->reason], 422);
    }
}
