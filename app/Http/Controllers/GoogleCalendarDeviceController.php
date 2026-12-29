<?php

namespace App\Http\Controllers;

use App\Models\GoogleAccount;
use App\Models\User;
use App\Services\Google\GoogleAccountLimitReached;
use App\Services\Google\GoogleCalendarConnection;
use App\Services\Google\GoogleCalendarOAuth;
use App\Services\Google\GoogleCalendarSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;
use Throwable;

/**
 * Google Calendar connect from the phone — D23 (c) of
 * dev-docs/2026-09-23-mobile-web-parity.md.
 *
 * Google's web client refuses a `piju://` redirect, so the phone borrows the
 * web's: it asks `connect()` for a consent URL, opens it in an auth session,
 * and Google sends the browser to `callback()` on the application host.
 *
 * ⚠️ THE CALLBACK HAS NO SESSION AND NEVER WRITES. Its only credential is the
 * nonce {@see GoogleCalendarOAuth::deviceAuthUrl()} bound to the person and
 * the device token that asked, re-checked so revoking the phone between the
 * two requests refuses the callback — but that is a state check, not a
 * request one, and the callback is necessarily a GET a victim's own browser
 * can be made to complete for an attacker's minted consent URL. So the
 * callback only hands its result to {@see GoogleCalendarOAuth::storeHandoff()}
 * and bounces to {@see RETURN_URL} with the handoff id; `finish()` — called by
 * the phone itself, over its own device token — is what attaches. That is
 * the whole reason `finish()` exists rather than the callback attaching
 * directly: the write happens on the device that asked, never on whichever
 * browser happened to complete the consent screen.
 *
 * ⚠️ THE RETURN URL IS A CONSTANT carrying one handoff id or status word —
 * never a token, an email or the code, and never a target the request could
 * choose.
 *
 * @package App\Http\Controllers
 */
final class GoogleCalendarDeviceController extends Controller
{
    public const RETURN_URL = 'piju://google-connected';

    public function __construct(private readonly GoogleCalendarConnection $connection)
    {
    }

    /**
     * POST /api/v1/account/google-calendar/connect
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function connect(Request $request): JsonResponse
    {
        $user = $request->user();
        $token = $user?->currentAccessToken();

        // A session reaching the API has a TransientToken with no id to bind.
        if (!$user instanceof User || !$token instanceof PersonalAccessToken) {
            return response()->json(['success' => false, 'error' => __('app.google_connect_failed')], 403);
        }

        if (!GoogleCalendarSettings::isConfigured()) {
            return response()->json(['success' => false, 'error' => __('app.google_not_configured', ['app' => config('app.name')])], 503);
        }

        if ($this->connection->isFull((int) $user->id)) {
            return response()->json(['success' => false, 'error' => __('app.google_accounts_full', ['count' => GoogleAccount::MAX_PER_USER])], 422);
        }

        return response()->json([
            'success' => true,
            'url' => GoogleCalendarOAuth::deviceAuthUrl($this->redirectUri(), (int) $user->id, (int) $token->getKey()),
            'max' => GoogleAccount::MAX_PER_USER,
        ]);
    }

    /**
     * GET /account/google-calendar/device-callback
     *
     * ⚠️ NEVER ATTACHES. See the class docblock — this hands the code off to
     * {@see GoogleCalendarOAuth::storeHandoff()} for the phone's own `finish()`
     * to claim, rather than writing anything itself.
     *
     * @param Request $request
     * @return RedirectResponse
     */
    public function callback(Request $request): RedirectResponse
    {
        // Burned before anything else is read, whatever follows — Google's
        // `error=access_denied` included.
        $bound = GoogleCalendarOAuth::consumeDeviceState($request->query('state'));

        if ($bound === null || !self::tokenStillHeld($bound['user'], $bound['token'])) {
            return self::back('invalid');
        }

        $code = $request->query('code');

        if (!is_string($code) || $code === '') {
            return self::back('denied');
        }

        $handoff = GoogleCalendarOAuth::storeHandoff([
            'user' => $bound['user'],
            'token' => $bound['token'],
            'code' => $code,
        ]);

        return redirect()->away(self::RETURN_URL . '?handoff=' . $handoff);
    }

    /**
     * POST /api/v1/account/google-calendar/finish
     *
     * ⚠️ THE WRITE HAPPENS HERE, ON THE DEVICE THAT ASKED. A handoff claimed
     * by a different token, or a different person, than the one bound to it
     * writes nothing — the claim itself still burns the handoff, so it is
     * only ever usable once.
     *
     * @param Request $request
     * @return JsonResponse
     */
    public function finish(Request $request): JsonResponse
    {
        $user = $request->user();
        $token = $user?->currentAccessToken();

        if (!$user instanceof User || !$token instanceof PersonalAccessToken) {
            return response()->json(['success' => true, 'status' => 'invalid']);
        }

        $handoffId = $request->input('handoff');
        $bound = is_string($handoffId) ? GoogleCalendarOAuth::consumeHandoff($handoffId) : null;

        if ($bound === null
            || (int) $bound['token'] !== (int) $token->getKey()
            || (int) $bound['user'] !== (int) $user->id) {
            return response()->json(['success' => true, 'status' => 'invalid']);
        }

        try {
            $this->connection->attach($bound['user'], (string) $bound['code'], $this->redirectUri());
        } catch (GoogleAccountLimitReached) {
            return response()->json(['success' => true, 'status' => 'full']);
        } catch (Throwable $e) {
            // The reason is logged, not sent: Google's refusals quote the
            // client id and redirect URI. Never the code or a token.
            error_log('tasks google: device attach failed: ' . $e->getMessage());

            return response()->json(['success' => true, 'status' => 'failed']);
        }

        return response()->json(['success' => true, 'status' => 'ok']);
    }

    private static function tokenStillHeld(int $userId, int $tokenId): bool
    {
        $token = PersonalAccessToken::query()->find($tokenId);

        return $token instanceof PersonalAccessToken
            && $token->tokenable_type === (new User())->getMorphClass()
            && (int) $token->tokenable_id === $userId
            && ($token->expires_at === null || $token->expires_at->isFuture());
    }

    /** Built exactly as the web callback's is — Google matches it as a string. */
    private function redirectUri(): string
    {
        return route('app.account.google-calendar.device-callback');
    }

    private static function back(string $status): RedirectResponse
    {
        return redirect()->away(self::RETURN_URL . '?status=' . $status);
    }
}
