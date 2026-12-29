<?php

namespace App\Services\Google;

use App\Models\GoogleAccount;
use App\Support\OAuthError;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Session;
use RuntimeException;

/**
 * The OAuth half: an authorisation URL, a code exchange, and an access token
 * from a stored refresh token.
 *
 * ⚠️ THE `state` NONCE IS NOT DECORATION, IT IS THE WHOLE DEFENCE. CSRF is
 * globally disabled in this application, and the callback is necessarily a GET
 * — Google decides that, not us. A callback that trusted `?code` alone would
 * let an attacker send a signed-in admin a link carrying the ATTACKER'S
 * authorisation code, silently attaching the attacker's Google account to the
 * victim's calendar; the victim would then plan their week around somebody
 * else's meetings believing them to be their own. So the nonce is minted here,
 * kept in the session, and {@see consumeState()} refuses anything that does not
 * match and burns it on first use.
 *
 * ⚠️ NOTHING HERE DECIDES WHOSE ACCOUNT IS BEING WRITTEN. The caller is the
 * controller, which knows only the signed-in admin; no admin id ever travels in
 * a URL or a payload on this path.
 *
 * @package App\Services\Google
 */
final class GoogleCalendarOAuth
{
    /** Where a reader is sent to consent. */
    public const AUTH_URI = 'https://accounts.google.com/o/oauth2/v2/auth';

    /** Where a code becomes a token, and a refresh token becomes an access one. */
    public const TOKEN_URI = 'https://oauth2.googleapis.com/token';

    /** The session key the nonce lives under between the two requests. */
    private const STATE_KEY = 'app.google_calendar.oauth_state';

    /** Seconds a phone's nonce lives between `deviceAuthUrl()` and the device callback. */
    public const DEVICE_STATE_TTL = 600;

    /**
     * Seconds a completed device flow's handoff lives between the web
     * callback and the phone's `finish` call.
     */
    public const HANDOFF_TTL = 300;

    /** Seconds a request to Google's token endpoint may take. */
    private const TIMEOUT = 15;

    /**
     * Where to send the reader, and the nonce that proves they came back.
     *
     * ⚠️ `access_type=offline` AND `prompt=consent`, AND BOTH ARE REQUIRED.
     * Without the first there is no refresh token at all. Without the second, a
     * reader who has connected before — and disconnected, and is reconnecting —
     * gets a grant Google considers already given and returns NO refresh token
     * with it: an hour of working calendar followed by permanent silence, which
     * is the hardest possible version of this bug to recognise.
     *
     * @param string $redirectUri Registered in the Google Cloud console,
     *        literally — Google matches it as a string, scheme and all.
     * @return string
     * @throws RuntimeException When the instance has no OAuth client.
     */
    public static function authUrl(string $redirectUri): string
    {
        if (!GoogleCalendarSettings::isConfigured()) {
            throw new RuntimeException('Google Calendar is not configured on this instance');
        }

        $state = bin2hex(random_bytes(32));
        Session::put(self::STATE_KEY, $state);

        return self::consentUrl($redirectUri, $state);
    }

    /**
     * The phone's consent URL (D23): the same request as {@see authUrl()}, but
     * the nonce lives in the cache, bound to the person AND the device token
     * that asked — the phone's browser has no session to keep it in.
     *
     * ⚠️ ONLY ITS HASH IS A KEY. The raw nonce travels to Google and back; a
     * cache dump names no live one.
     *
     * @param string $redirectUri
     * @param int $userId
     * @param int $tokenId
     * @return string
     * @throws RuntimeException When the instance has no OAuth client.
     */
    public static function deviceAuthUrl(string $redirectUri, int $userId, int $tokenId): string
    {
        if (!GoogleCalendarSettings::isConfigured()) {
            throw new RuntimeException('Google Calendar is not configured on this instance');
        }

        $state = bin2hex(random_bytes(32));
        Cache::put(self::deviceKey($state), ['user' => $userId, 'token' => $tokenId], self::DEVICE_STATE_TTL);

        return self::consentUrl($redirectUri, $state);
    }

    /**
     * Who a device callback's nonce was minted for, burning it — or null.
     *
     * ⚠️ SINGLE USE UNDER A RACE. `Cache::add()` is the atomic claim (SET NX on
     * Redis, an INSERT on the database store): of two callbacks carrying one
     * nonce, exactly one gets the binding. Expiry is the cache's TTL.
     *
     * @param mixed $candidate The raw `?state` value.
     * @return array{user: int, token: int}|null
     */
    public static function consumeDeviceState($candidate): ?array
    {
        if (!is_string($candidate) || $candidate === '') {
            return null;
        }

        $key = self::deviceKey($candidate);
        $bound = Cache::get($key);

        if (!is_array($bound) || !Cache::add($key . ':spent', true, self::DEVICE_STATE_TTL)) {
            return null;
        }

        Cache::forget($key);

        return ['user' => (int) $bound['user'], 'token' => (int) $bound['token']];
    }

    private static function deviceKey(string $state): string
    {
        return 'google_calendar.device_state.' . hash('sha256', $state);
    }

    /**
     * Hand a completed device flow's result off from the web callback (no
     * session) to the phone's own `finish` call, under a fresh single-use id.
     *
     * ⚠️ WHY THIS EXISTS: the callback is a state-authenticated GET a victim's
     * browser can be made to complete for an attacker's consent — see the
     * class docblock. Storing the result here instead of attaching it
     * immediately moves the write onto the phone that started the flow,
     * which alone can present the device token `finish()` checks.
     *
     * ⚠️ ONLY ITS HASH IS A KEY, same as {@see deviceAuthUrl()}.
     *
     * @param array{user: int, token: int, code: string} $payload
     * @return string The raw handoff id — travels in the `piju://` redirect.
     */
    public static function storeHandoff(array $payload): string
    {
        $id = bin2hex(random_bytes(16));
        Cache::put(self::handoffKey($id), $payload, self::HANDOFF_TTL);

        return $id;
    }

    /**
     * The device flow result a handoff id names, burning it — or null.
     *
     * ⚠️ SINGLE USE UNDER A RACE, same atomic claim as {@see consumeDeviceState()}.
     *
     * @param string $id
     * @return array{user: int, token: int, code: string}|null
     */
    public static function consumeHandoff(string $id): ?array
    {
        if ($id === '') {
            return null;
        }

        $key = self::handoffKey($id);
        $bound = Cache::get($key);

        if (!is_array($bound) || !Cache::add($key . ':spent', true, self::HANDOFF_TTL)) {
            return null;
        }

        Cache::forget($key);

        return $bound;
    }

    private static function handoffKey(string $id): string
    {
        return 'google_calendar.device_handoff.' . hash('sha256', $id);
    }

    private static function consentUrl(string $redirectUri, string $state): string
    {
        return self::AUTH_URI . '?' . http_build_query([
            'client_id' => GoogleCalendarSettings::clientId(),
            'redirect_uri' => $redirectUri,
            'response_type' => 'code',
            'scope' => GoogleAccount::SCOPE,
            'access_type' => 'offline',
            'prompt' => 'consent',
            'include_granted_scopes' => 'false',
            'state' => $state,
        ]);
    }

    /**
     * Whether this callback carries the nonce this session minted, burning it.
     *
     * ⚠️ SINGLE USE, AND IT IS BURNED WHATEVER THE ANSWER. A nonce that
     * survived a failed attempt would be a nonce an attacker can keep guessing
     * against; a nonce that survived a successful one would make the whole
     * callback replayable. Either way the reader's next attempt starts from
     * `connect`, which mints a new one.
     *
     * ⚠️ `hash_equals`, not `===`. This is a secret comparison and the habit is
     * worth more than the timing it saves.
     *
     * @param mixed $candidate The raw `?state` value.
     * @return bool
     */
    public static function consumeState($candidate): bool
    {
        $expected = Session::pull(self::STATE_KEY);

        if (!is_string($expected) || $expected === '' || !is_string($candidate) || $candidate === '') {
            return false;
        }

        return hash_equals($expected, $candidate);
    }

    /**
     * Trade an authorisation code for a refresh token and the account it names.
     *
     * @param string $code
     * @param string $redirectUri The same one `authUrl()` was given.
     * @return array{refresh_token: string, access_token: string, scope: string}
     * @throws RuntimeException On anything Google refuses.
     */
    public static function exchangeCode(string $code, string $redirectUri): array
    {
        $response = Http::asForm()
            ->timeout(self::TIMEOUT)
            ->post(self::TOKEN_URI, [
                'code' => $code,
                'client_id' => GoogleCalendarSettings::clientId(),
                'client_secret' => GoogleCalendarSettings::clientSecret(),
                'redirect_uri' => $redirectUri,
                'grant_type' => 'authorization_code',
            ]);

        $body = (array) $response->json();

        if ($response->failed() || isset($body['error'])) {
            throw new RuntimeException(OAuthError::sentence($body, $response->status()));
        }

        $refresh = (string) ($body['refresh_token'] ?? '');

        if ($refresh === '') {
            // ⚠️ THE `prompt=consent` FAILURE, AND IT IS WORTH ITS OWN MESSAGE.
            // Everything about this response looks successful — there is an
            // access token in it — and the account would work for exactly one
            // hour before going silent for ever.
            throw new RuntimeException('Google returned no refresh token; the grant must be re-consented');
        }

        return [
            'refresh_token' => $refresh,
            'access_token' => (string) ($body['access_token'] ?? ''),
            'scope' => (string) ($body['scope'] ?? ''),
        ];
    }

    /**
     * An access token for a stored account.
     *
     * ⚠️ NOT CACHED. An access token lives an hour and the sync runs every
     * fifteen minutes, so caching one would save three requests an hour per
     * reader in exchange for holding a live credential somewhere else.
     *
     * @param GoogleAccount $account
     * @return string
     * @throws GoogleTokenUnreadable When our own copy cannot be opened — see
     *         that class; it is NOT a refusal by Google and nothing may be
     *         cleared on the strength of it.
     * @throws GoogleGrantRevoked When Google says the grant is gone for good.
     * @throws RuntimeException On any other refusal.
     */
    public static function accessToken(GoogleAccount $account): string
    {
        // ⚠️ THIS BRANCH NEVER SPOKE TO GOOGLE, AND THAT IS THE WHOLE POINT OF
        // ITS OWN TYPE. `isUsable()` is false when the column is empty OR when
        // EncryptedCredential could not decrypt it — an APP_KEY rotation, most
        // of all. Throwing the wider GoogleGrantRevoked here told the sync that
        // Google had refused a grant Google had never been asked about, and the
        // sync answered by overwriting the intact ciphertext with NULL.
        if (!$account->isUsable()) {
            throw new GoogleTokenUnreadable('No usable refresh token for this account');
        }

        $response = Http::asForm()
            ->timeout(self::TIMEOUT)
            ->post(self::TOKEN_URI, [
                'client_id' => GoogleCalendarSettings::clientId(),
                'client_secret' => GoogleCalendarSettings::clientSecret(),
                'refresh_token' => (string) $account->refresh_token,
                'grant_type' => 'refresh_token',
            ]);

        $body = (array) $response->json();
        $error = (string) ($body['error'] ?? '');

        // ⚠️ `invalid_grant` IS TERMINAL AND EVERY OTHER FAILURE IS NOT. It
        // means the reader revoked us in their own Google account settings, or
        // the token expired from disuse — nothing we retry will ever fix it,
        // and the only honest answer is to clear the token and say so. Treating
        // it as a transient error would leave a calendar quietly stale for ever.
        if ($error === 'invalid_grant') {
            throw new GoogleGrantRevoked(OAuthError::sentence($body, $response->status()));
        }

        if ($response->failed() || $error !== '') {
            throw new RuntimeException(OAuthError::sentence($body, $response->status()));
        }

        $token = (string) ($body['access_token'] ?? '');

        if ($token === '') {
            throw new RuntimeException('Google returned no access token');
        }

        return $token;
    }

}
