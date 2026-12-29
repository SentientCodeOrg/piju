<?php

namespace App\Support\Push;

use App\Contracts\PushResult;
use App\Models\PushDevice;
use App\Support\Jose;
use Illuminate\Http\Client\Factory as Http;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

/**
 * Apple Push Notification service, over HTTP/2, with a provider token.
 *
 * ⚠️ HTTP/2 IS NOT OPTIONAL AND IS NOT THE DEFAULT. APNs has served nothing but
 * HTTP/2 since the binary interface was retired; a client that negotiates 1.1
 * gets a connection Apple closes, which arrives here as a transport failure
 * with no explanation in it. Guzzle's `version` option is what asks for it, and
 * it needs a curl built against nghttp2 — {@see usable()} is why an instance
 * without one falls back to the log driver rather than failing every send.
 *
 * ⚠️ THE PROVIDER TOKEN IS CACHED, AND APPLE REQUIRES THAT IT BE. A new JWT per
 * notification is documented as abuse — Apple answers `TooManyProviderTokenUpdates`
 * (429) to a provider that refreshes faster than once every twenty minutes —
 * and a token is valid for an hour. {@see TOKEN_LIFETIME} sits between those
 * two numbers rather than at either end: at the ceiling a clock a few seconds
 * out sends an expired token, and at the floor it is one refresh short of the
 * rate limit.
 *
 * ⚠️ AND `ExpiredProviderToken` FORGETS THE CACHED ONE. Apple answering 403 for
 * a token this process believes is fresh means the two clocks disagree or the
 * key was rotated; keeping it would answer every send with the same 403 until
 * the cache expired on its own. The send still reports FAILED — the retry is
 * the next notification, not a loop here.
 *
 * ⚠️ THE THREE-WAY RESULT IS THE WHOLE POINT OF THIS CLASS. `410 Unregistered`
 * and `400 BadDeviceToken` are dead tokens and the caller deletes the row;
 * everything else is retryable, and conflating the two either loses
 * notifications or keeps a dead handset for the life of the account. When the
 * reason is one this driver has never heard of it answers FAILED, which is the
 * safe side: a retried live token costs a duplicate, a deregistered live token
 * costs every future one.
 *
 * @package App\Support\Push
 */
final class ApnsPushSender extends HttpPushSender
{
    public const PRODUCTION = 'https://api.push.apple.com';
    public const SANDBOX = 'https://api.sandbox.push.apple.com';

    /** Between Apple's refresh floor (20 minutes) and its ceiling (60). */
    private const TOKEN_LIFETIME = 2400;

    private const CACHE_KEY = 'apns:provider-token';

    /**
     * Apple's one name for "this token is dead".
     *
     * ⚠️ `BadDeviceToken` AND `DeviceTokenNotForTopic` ARE NOT ON THIS LIST,
     * AND MUST NOT BE. Both are what Apple answers when the CONFIGURATION is
     * wrong rather than the handset: `BadDeviceToken` is what a production
     * token gets from the sandbox gateway (and the reverse), and
     * `DeviceTokenNotForTopic` is what every token gets when `APNS_TOPIC` names
     * the wrong bundle. Deleting on either meant one reminder sweep against a
     * mis-set environment wiped the entire iOS registry — and unlike a FAILED
     * there is nothing left to retry against once the setting is corrected,
     * because the rows are gone. `Unregistered` is the only reason that is
     * genuinely about the device: Apple sends it with a timestamp, for a token
     * that belonged to an app that has been removed.
     *
     * The wrong-configuration reasons are answered by {@see self::MISCONFIGURED}
     * instead, which returns FAILED and says so loudly.
     */
    private const DEAD = ['Unregistered'];

    /**
     * Reasons that mean "this deployment is wrong", never "this phone is gone".
     */
    private const MISCONFIGURED = ['BadDeviceToken', 'DeviceTokenNotForTopic', 'TopicDisallowed', 'BadCertificateEnvironment'];

    /**
     * @param Http $http
     * @param string $teamId The ten-character team identifier.
     * @param string $keyId The `.p8`'s own key id.
     * @param string $privateKey PEM, possibly with escaped newlines.
     * @param string $topic The app's bundle identifier.
     * @param bool $sandbox Whether to talk to the development gateway.
     */
    public function __construct(
        private readonly Http $http,
        private readonly string $teamId,
        private readonly string $keyId,
        private readonly string $privateKey,
        private readonly string $topic,
        private readonly bool $sandbox = false
    ) {
    }

    /**
     * Whether a stored registration token can be put in a URL path at all.
     *
     * ⚠️ IT REFUSES A SHAPE RATHER THAN DEMANDING A FORMAT, DELIBERATELY. Apple
     * issues 64 hex characters today, and a guard that insisted on exactly that
     * would, the day the format moved, quietly answer UNREGISTERED for every
     * live handset — the client re-registers on each launch, so the loop would
     * look like a product where notifications simply never arrive and nothing
     * anywhere would say why. What actually has to be excluded is the character
     * set that makes a path segment stop being one: `/` and `..` (curl
     * normalises them, so `x/../../3/device/<somebody else's token>` delivered
     * this account's task titles to another person's lock screen), and `?` and
     * `#`, which truncate the path instead. Everything in the unreserved set
     * passes, hex included.
     *
     * @param string $token
     * @return bool
     */
    public static function deliverable(string $token): bool
    {
        return preg_match('/^[A-Za-z0-9_-]{1,512}$/', $token) === 1;
    }

    /**
     * ⚠️ THE SHAPE OF THE TOKEN IS CHECKED BEFORE ANYTHING IS SENT, because it
     * lands in a URL PATH and `PushDeviceController` bounds its length and
     * nothing more. See {@see self::deliverable()}.
     *
     * @param PushDevice $device
     * @return PushResult|null
     */
    protected function refuseBeforeSending(PushDevice $device): ?PushResult
    {
        if (self::deliverable((string) $device->device_token)) {
            return null;
        }

        Log::warning('APNs device token is not a token', ['device_id' => (int) $device->id]);

        return PushResult::UNREGISTERED;
    }

    /**
     * @return string
     */
    protected function driver(): string
    {
        return 'APNs';
    }

    /**
     * @param PushDevice $device
     * @param string $title
     * @param string $body
     * @param array<string, mixed> $data
     * @return Response|null
     */
    protected function post(PushDevice $device, string $title, string $body, array $data): ?Response
    {
        $tag = $data['tag'] ?? null;
        $aps = [
            'alert' => ['title' => $title, 'body' => $body],
            'sound' => 'default',
        ];

        // A build that reports local reminders has the Time Sensitive
        // entitlement its local copy uses; an older one does not.
        if ($tag !== null && $device->local_reminders !== null) {
            $aps['interruption-level'] = 'time-sensitive';
        }

        return $this->http
            ->withHeaders(array_filter([
                'authorization' => 'bearer ' . $this->token(),
                'apns-topic' => $this->topic,
                // ⚠️ `alert`, WHICH IS REQUIRED ON iOS 13 AND LATER. A push
                // with no type is rejected outright, and the rejection names
                // the topic rather than the header.
                'apns-push-type' => 'alert',
                // ⚠️ 10, NOT 5. This is a reminder about something with a time
                // on it; delivering it "when convenient for the device" is
                // delivering it after the meeting.
                'apns-priority' => '10',
                // A reminder's tag: a local copy and this push collapse into
                // one entry. See dev-docs/2026-09-25-phone-local-reminders.md.
                'apns-collapse-id' => $tag,
            ], fn ($value) => $value !== null))
            ->withOptions(['version' => 2.0])
            ->timeout(10)
            // ⚠️ `rawurlencode`, AND THE SHAPE CHECK IN
            // {@see self::refuseBeforeSending()} BEFORE IT. A registration
            // reading `x/../../3/device/<somebody else's token>` had curl's own
            // path normalisation deliver this account's task titles to another
            // person's lock screen.
            ->post($this->gateway($device) . '/3/device/' . rawurlencode($device->device_token), [
                'aps' => $aps,
                // ⚠️ IDS ONLY, NEVER CONTENT — the job's own rule. This payload
                // is stored by the OS and readable by anything that can read
                // the app's notification record.
                'piju' => $data,
            ]);
    }

    /**
     * @param Response $response
     * @return string
     */
    protected function refusal(Response $response): string
    {
        return (string) ($response->json('reason') ?? '');
    }

    /**
     * @return array<int, string>
     */
    protected function dead(): array
    {
        return self::DEAD;
    }

    /**
     * ⚠️ APPLE ANSWERING 403 FOR A TOKEN THIS PROCESS BELIEVES IS FRESH means
     * the two clocks disagree or the key was rotated; keeping it would answer
     * every send with the same 403 until the cache expired on its own. The send
     * still reports FAILED — the retry is the next notification.
     *
     * @param Response $response
     * @return void
     */
    protected function forgetCredential(Response $response): void
    {
        if ($this->refusal($response) === 'ExpiredProviderToken' || $response->status() === 403) {
            Cache::forget(self::CACHE_KEY);
        }
    }

    /**
     * @param Response $response
     * @param string $code
     * @return bool
     */
    protected function misconfigured(Response $response, string $code): bool
    {
        return in_array($code, self::MISCONFIGURED, true);
    }

    /**
     * ⚠️ `reason` RATHER THAN `code`, AND `sandbox` BESIDE IT. Apple's own word
     * for the field, and the gateway is half the answer to
     * `DeviceTokenNotForTopic` and `BadDeviceToken` — a production token sent to
     * the development host says exactly that.
     *
     * @param PushDevice $device
     * @param Response $response
     * @param string $code
     * @return array<string, mixed>
     */
    protected function context(PushDevice $device, Response $response, string $code): array
    {
        return [
            'device_id' => (int) $device->id,
            'status' => $response->status(),
            'reason' => $code,
            'sandbox' => $this->gateway($device) === self::SANDBOX,
        ];
    }

    /**
     * The provider token, minted at most once every {@see TOKEN_LIFETIME}.
     *
     * @return string
     */
    private function token(): string
    {
        return (string) Cache::remember(self::CACHE_KEY, self::TOKEN_LIFETIME, function (): string {
            return Jose::es256(
                ['kid' => $this->keyId],
                // ⚠️ NO `exp`, AND THAT IS APPLE'S RULE RATHER THAN AN
                // OVERSIGHT. An APNs provider token carries `iss` and `iat`
                // only; Apple computes the expiry itself from `iat`, and a
                // token carrying `exp` is refused.
                ['iss' => $this->teamId, 'iat' => time()],
                Jose::privateKey($this->privateKey)
            );
        });
    }

    /**
     * The gateway THIS token is valid on.
     *
     * ⚠️ THE DEVICE'S OWN `apns_env` WINS, THE `$sandbox` FLAG ONLY FALLS
     * BACK. A fleet mixes Debug/dev-client phones (sandbox-only tokens) and
     * Release phones (production-only tokens) under ONE server, and Apple
     * answers `BadDeviceToken` — not a dead-handset code — for a token sent
     * to the wrong gateway; before this, `$sandbox` alone decided for every
     * device, so a mixed fleet meant one half of it never received a push
     * from any deployment. A row written before this column existed carries
     * `null` and gets exactly the old behaviour.
     *
     * @param PushDevice $device
     * @return string
     */
    private function gateway(PushDevice $device): string
    {
        return match ($device->apns_env) {
            'sandbox' => self::SANDBOX,
            'production' => self::PRODUCTION,
            default => $this->sandbox ? self::SANDBOX : self::PRODUCTION,
        };
    }

    /**
     * Whether this PHP can speak to APNs at all.
     *
     * ⚠️ ASKED BEFORE THE DRIVER IS BOUND, NOT INSIDE IT. curl without nghttp2
     * cannot negotiate HTTP/2, and every send would then be a connection Apple
     * closes — which reads in the log as a network problem and is a build
     * problem. An instance in that state should run the log driver and say so
     * once, rather than fail silently for ever.
     *
     * @return bool
     */
    public static function usable(): bool
    {
        if (!function_exists('curl_version')) {
            return false;
        }

        $curl = curl_version();

        return is_array($curl) && (($curl['features'] ?? 0) & (defined('CURL_VERSION_HTTP2') ? CURL_VERSION_HTTP2 : 0)) !== 0;
    }
}
