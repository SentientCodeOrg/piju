<?php

namespace App\Support\Push;

use App\Models\PushDevice;
use App\Support\Jose;
use Illuminate\Http\Client\Factory as Http;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Firebase Cloud Messaging, HTTP v1, with a service account.
 *
 * ⚠️ THE LEGACY SERVER KEY IS GONE AND IS NOT COMING BACK. FCM's old endpoint
 * took a fixed `Authorization: key=…` and was decommissioned; v1 takes an OAuth2
 * access token minted from a service account's RS256 JWT. That is two requests
 * for the first push of every hour and one for the rest — {@see accessToken()}
 * caches it, because minting one per notification is a round trip to Google in
 * front of every reminder this product sends.
 *
 * ⚠️ EVERY `data` VALUE MUST BE A STRING. FCM refuses a payload with a number
 * or a null in it — `INVALID_ARGUMENT`, naming the field — and this product's
 * push data is ids, which are integers everywhere else. {@see strings()} is
 * where that is undone, once, rather than at each call site that happens to
 * remember.
 *
 * ⚠️ AND THE THREE-WAY RESULT IS READ OUT OF `error.details`, NOT OUT OF THE
 * STATUS. A 404 is a dead token and so is a 400 whose `errorCode` is
 * `UNREGISTERED` or `SENDER_ID_MISMATCH`; a 400 about anything else is a bug in
 * this payload and must NOT deregister a live handset. When the code is one
 * this driver has never heard of it answers FAILED, which is the safe side.
 *
 * @package App\Support\Push
 */
final class FcmPushSender extends HttpPushSender
{
    public const ENDPOINT = 'https://fcm.googleapis.com/v1/projects/:project/messages:send';
    public const TOKEN_URL = 'https://oauth2.googleapis.com/token';
    public const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

    /** Google issues an hour; this leaves five minutes for a slow queue. */
    private const TOKEN_LIFETIME = 3300;

    private const CACHE_KEY = 'fcm:access-token';

    /** Google's own names for "this token is dead". */
    /**
     * ⚠️ `UNREGISTERED` AND NOTHING ELSE. This is the one FCM code that is
     * genuinely about the handset: the app was uninstalled, or the token was
     * reissued. `SENDER_ID_MISMATCH` moved to {@see self::MISCONFIGURED},
     * because a token minted for a different Firebase sender is what EVERY
     * token looks like when this deployment names the wrong project — deleting
     * on it turned one wrong environment variable into the loss of the whole
     * Android registry.
     */
    private const DEAD = ['UNREGISTERED'];

    /**
     * Codes that mean "this deployment is wrong", never "this phone is gone".
     */
    private const MISCONFIGURED = ['SENDER_ID_MISMATCH', 'THIRD_PARTY_AUTH_ERROR'];

    /**
     * @param Http $http
     * @param string $projectId The Firebase project.
     * @param string $clientEmail The service account's address.
     * @param string $privateKey PEM, possibly with escaped newlines.
     */
    public function __construct(
        private readonly Http $http,
        private readonly string $projectId,
        private readonly string $clientEmail,
        private readonly string $privateKey
    ) {
    }

    /**
     * @return string
     */
    protected function driver(): string
    {
        return 'FCM';
    }

    /**
     * ⚠️ NULL RATHER THAN A THROW WHEN THERE IS NO ACCESS TOKEN, because the
     * two ways that happens have already been said in their own words — a
     * service account whose key will not load, and a grant Google refused. The
     * base answers FAILED for a null and adds nothing to what was logged.
     *
     * @param PushDevice $device
     * @param string $title
     * @param string $body
     * @param array<string, mixed> $data
     * @return Response|null
     */
    protected function post(PushDevice $device, string $title, string $body, array $data): ?Response
    {
        try {
            $token = $this->accessToken();
        } catch (Throwable $e) {
            Log::warning('FCM would not mint an access token', ['error' => $e::class]);

            return null;
        }

        if ($token === null) {
            return null;
        }

        return $this->http
            ->withToken($token)
            ->timeout(10)
            ->post(str_replace(':project', $this->projectId, self::ENDPOINT), [
                'message' => [
                    'token' => $device->device_token,
                    'notification' => ['title' => $title, 'body' => $body],
                    'data' => self::strings($data),
                    // ⚠️ HIGH, FOR THE REASON APNs' priority 10 IS SET. This is
                    // a reminder about something with a time on it, and "when
                    // convenient for the device" is after it.
                    'android' => self::android($device, $data['tag'] ?? null),
                ],
            ]);
    }

    /**
     * A reminder's tag collapses a local copy and this push into one entry
     * (expo posts its local ones with tag = identifier); the `reminders`
     * channel exists only on a build that reports local reminders.
     *
     * @param PushDevice $device
     * @param string|null $tag
     * @return array<string, mixed>
     */
    private static function android(PushDevice $device, ?string $tag): array
    {
        if ($tag === null) {
            return ['priority' => 'HIGH'];
        }

        $notification = ['tag' => $tag];

        if ($device->local_reminders !== null) {
            $notification['channel_id'] = 'reminders';
        }

        return ['priority' => 'HIGH', 'notification' => $notification];
    }

    /**
     * @param Response $response
     * @return string
     */
    protected function refusal(Response $response): string
    {
        return self::errorCode($response->json());
    }

    /**
     * @return array<int, string>
     */
    protected function dead(): array
    {
        return self::DEAD;
    }

    /**
     * ⚠️ A 401 MEANS THE CACHED TOKEN IS NO LONGER GOOD, whatever this process
     * believes about its lifetime — a rotated key, a revoked account. Keeping
     * it would answer every send with the same 401 until the cache expired on
     * its own.
     *
     * @param Response $response
     * @return void
     */
    protected function forgetCredential(Response $response): void
    {
        if ($response->status() === 401) {
            Cache::forget(self::CACHE_KEY);
        }
    }

    /**
     * ⚠️ A BARE 404 IS THE PROJECT ID IN THE URL PATH BEING WRONG. It was once
     * a disjunct on the DEAD branch instead, ahead of the code — so a mistyped
     * `FCM_PROJECT_ID` 404s every send with `NOT_FOUND` and the caller
     * deregistered every Android handset the first notification touched. A 404
     * that really is a dead token carries `UNREGISTERED` in its body and is
     * matched by {@see self::dead()} before this is asked.
     *
     * @param Response $response
     * @param string $code
     * @return bool
     */
    protected function misconfigured(Response $response, string $code): bool
    {
        return in_array($code, self::MISCONFIGURED, true) || $response->status() === 404;
    }

    /**
     * Google's `errorCode` for this refusal, out of `error.details[]`.
     *
     * @param mixed $body
     * @return string
     */
    private static function errorCode(mixed $body): string
    {
        if (!is_array($body)) {
            return '';
        }

        foreach ((array) ($body['error']['details'] ?? []) as $detail) {
            if (is_array($detail) && isset($detail['errorCode']) && is_string($detail['errorCode'])) {
                return $detail['errorCode'];
            }
        }

        return is_string($body['error']['status'] ?? null) ? $body['error']['status'] : '';
    }

    /**
     * FCM's `data` map, which may hold nothing but strings.
     *
     * @param array<string, mixed> $data
     * @return array<string, string>
     */
    private static function strings(array $data): array
    {
        $flat = [];

        foreach ($data as $key => $value) {
            // ⚠️ A NULL IS DROPPED, NOT SENT AS `""`. The client reads these
            // back to decide where to navigate, and an empty string is a value
            // it would have to know to treat as absent — which is exactly the
            // kind of half-available field this API refuses elsewhere.
            if ($value === null) {
                continue;
            }

            $flat[(string) $key] = is_scalar($value) ? (string) $value : (string) json_encode($value);
        }

        return $flat;
    }

    /**
     * An OAuth2 access token for this service account.
     *
     * @return string|null Null when Google refused the grant.
     */
    private function accessToken(): ?string
    {
        $held = Cache::get(self::CACHE_KEY);

        if (is_string($held) && $held !== '') {
            return $held;
        }

        $now = time();

        $assertion = Jose::rs256([], [
            'iss' => $this->clientEmail,
            'scope' => self::SCOPE,
            'aud' => self::TOKEN_URL,
            'iat' => $now,
            'exp' => $now + 3600,
        ], Jose::privateKey($this->privateKey));

        $response = $this->http->asForm()->timeout(10)->post(self::TOKEN_URL, [
            'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            'assertion' => $assertion,
        ]);

        $token = $response->successful() ? $response->json('access_token') : null;

        if (!is_string($token) || $token === '') {
            // ⚠️ THE STATUS, NEVER THE BODY. Google's refusal echoes the
            // assertion back, and the assertion is signed with the service
            // account's private key — a log line is not the place for it.
            Log::warning('FCM refused the token grant', ['status' => $response->status()]);

            return null;
        }

        Cache::put(self::CACHE_KEY, $token, self::TOKEN_LIFETIME);

        return $token;
    }
}
