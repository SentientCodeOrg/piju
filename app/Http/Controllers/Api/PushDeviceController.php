<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Api\CommandFailed;
use App\Services\Api\PushDevices;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Laravel\Sanctum\PersonalAccessToken;

/**
 * A phone telling the server where to push to, and taking it back.
 *
 * ⚠️ THE TOKEN ID IS TAKEN FROM THE REQUEST'S OWN CREDENTIAL, NEVER FROM THE
 * BODY, AND THAT IS THE WHOLE POINT OF THE ENDPOINT BEING SHAPED THIS WAY.
 * `push_devices.token_id` is NOT NULL with a cascading foreign key precisely
 * so that revoking a token kills the push channel riding on it — a guarantee
 * that means nothing if a client can nominate which token it is registering
 * under. {@see PushDevices::register()} refuses a credential that is not the
 * caller's own as a second line of defence, but this controller never gives
 * it the chance: the id comes from `currentAccessToken()`, which is the token
 * that actually authenticated this request.
 *
 * ⚠️ SO A BROWSER SESSION CANNOT REGISTER A DEVICE, AND THAT IS CORRECT
 * RATHER THAN A GAP. A cookie-authenticated caller is given Sanctum's
 * `TransientToken`, which has no id because it is not a row — there is
 * nothing for `token_id` to point at, and nothing for a later revocation to
 * revoke. A phone registering for push necessarily holds a device token
 * already ({@see \App\Services\Api\DeviceTokens}), because that is what it
 * authenticates its sync and its commands with. A session caller asking to be
 * pushed to is a client bug, and is told so.
 *
 * ⚠️ GATED ON `READ`, NOT `WRITE`. A push carries a task's title to a lock
 * screen, which is strictly less than the sync feed already hands to the same
 * token — so a read-only device has every right to be told about the tasks it
 * can already read, and requiring `WRITE` would mean a phone paired for
 * reading could not receive its own reminders.
 *
 * @package App\Http\Controllers\Api
 */
class PushDeviceController extends Controller
{
    /**
     * @param PushDevices $devices
     */
    public function __construct(private readonly PushDevices $devices)
    {
    }

    /**
     * GET /api/v1/devices/push
     *
     * The devices this person has registered, most recently seen first.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function index(Request $request): JsonResponse
    {
        $devices = $this->devices->forUser($request->user())
            ->map(fn ($device) => $this->present($device))
            ->all();

        return response()->json(['success' => true, 'devices' => $devices]);
    }

    /**
     * POST /api/v1/devices/push
     *
     * Register this device to receive the caller's push notifications.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'platform' => ['required', 'string', Rule::in(PushDevices::PLATFORMS)],
            // Length is bounded here as well as in the service, so an
            // oversized body is refused by the framework's own validator
            // before it reaches a query — but the service keeps its own check,
            // because it has callers that are not this route.
            'device_token' => ['required', 'string', 'min:1', 'max:' . PushDevices::TOKEN_MAX],
            // ⚠️ OPTIONAL, AND ABSENT MEANS TODAY'S BEHAVIOUR. A client built
            // before this field existed sends none, and the sender falls back
            // to `config('push.apns.sandbox')` for that row exactly as it did
            // before — see PushDevices::register()'s own docblock.
            'apns_env' => ['sometimes', 'nullable', 'string', Rule::in(PushDevices::APNS_ENVIRONMENTS)],
            // The reminder tags this phone rings locally; absent (an older
            // build) is stored as null — see PushDevices::register().
            'local_reminders' => ['sometimes', 'nullable', 'array', 'max:200'],
            'local_reminders.*' => ['string', 'max:64', 'regex:/^piju\.r\.(?:[0-9a-f]{32}|i\d+)\.\d+$/'],
        ]);

        $token = $request->user()->currentAccessToken();

        // See the class docblock: a TransientToken is a session, not a row.
        if (!$token instanceof PersonalAccessToken) {
            return response()->json([
                'success' => false,
                'error' => __('api.device_needs_a_token_credential'),
            ], 422);
        }

        try {
            $device = $this->devices->register(
                $request->user(),
                $validated['platform'],
                $validated['device_token'],
                (int) $token->id,
                $validated['apns_env'] ?? null,
                $validated['local_reminders'] ?? null
            );
        } catch (CommandFailed $e) {
            return response()->json(['success' => false, 'error' => $e->getMessage()], $e->status);
        }

        return response()->json(['success' => true, 'device' => $this->present($device)]);
    }

    /**
     * DELETE /api/v1/devices/push/{device}
     *
     * Deregister one of this person's own devices.
     *
     * ⚠️ 404, NOT 403, FOR SOMEBODY ELSE'S DEVICE. {@see PushDevices::forget()}
     * scopes the delete to the caller and answers `false` for both "no such
     * device" and "not yours", so this cannot become an oracle for which
     * device ids are real — the same rule
     * {@see \App\Http\Controllers\DeviceTokenController} follows for tokens.
     *
     * @param Request $request
     * @param int     $device
     * @return JsonResponse
     */
    public function destroy(Request $request, int $device): JsonResponse
    {
        if (!$this->devices->forget($request->user(), $device)) {
            return response()->json([
                'success' => false,
                'error' => __('api.device_not_found'),
            ], 404);
        }

        return response()->json(['success' => true]);
    }

    /**
     * One device, as a client should see it.
     *
     * ⚠️ THE REGISTRATION TOKEN IS NEVER RETURNED. It is the address of a
     * handset, and a client that already holds it does not need it echoed —
     * while anything that logs or caches this response would be storing a
     * push address for somebody's phone. The id is what `destroy()` takes.
     *
     * @param \App\Models\PushDevice $device
     * @return array<string, mixed>
     */
    private function present($device): array
    {
        return [
            'id' => (int) $device->id,
            'platform' => (string) $device->platform,
            'last_seen_at' => $device->last_seen_at?->toIso8601String(),
            'created_at' => $device->created_at?->toIso8601String(),
        ];
    }
}
