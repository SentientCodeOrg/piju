<?php

namespace App\Services\Mcp;

use App\Services\Api\CommandFailed;
use App\Services\Links\OutboundUrlGuard;
use App\Models\User;
use App\Support\AppHandoff;
use App\Support\Demo;
use App\Support\DemoRefused;
use App\Support\Hosts;
use App\Support\Jose;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Throwable;

/**
 * OAuth for the MCP server, minus every table: who the client is, whether a
 * redirect may be trusted, the parked browser flows, and the single-use code.
 * See `dev-docs/2026-10-03-mcp-oauth.md`.
 *
 * ⚠️ NOTHING HERE REDIRECTS, AND NOTHING REDIRECTS BEFORE THE REDIRECT URI
 * MATCHED A URI THE CLIENT REGISTERED ({@see redirectAllowed()}). Every
 * failure before that point is a page, never a redirect to an unchecked
 * address.
 *
 * ⚠️ A CODE IS A BEARER SECRET FOR 300 SECONDS: never logged, never put in an
 * exception message.
 *
 * @package App\Services\Mcp
 */
final class McpOAuth
{
    /** The session key holding `id => flow`. */
    private const SESSION = 'mcp.oauth';

    private const FLOW_ID = '/^[A-Za-z0-9]{32}$/';

    private const MAX_FLOWS = 5;

    private const CODE = 'mcp-oauth-code:';

    /** ⚠️ ITS OWN PREFIX AGAIN: the marker is what makes redemption atomic. */
    private const SPENT = 'mcp-oauth-spent:';

    /** What an OAuth-minted token lives for. */
    public const TOKEN_DAYS = 90;

    private const CIMD_MAX_BYTES = 16384;

    private const CIMD_FETCHES_PER_MINUTE = 300;

    private const CIMD_FETCHES_PER_IP = 10;

    /** Ceiling of the DCR id's length, under authorize's 2,048. */
    private const MAX_ID = 2048;

    /** Exact loopback shape, `$` strict: no trailing newline. */
    private const LOOPBACK = '~^http://(localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?(/[^#\\\\@\s\x00-\x1f\x7f]*)?$~D';

    /**
     * ⚠️ PRINTABLE ASCII, NOTHING ELSE, in a redirect URI or a CIMD id. A
     * Cyrillic `а` in `clаude.ai` would lead the consent page with a name the
     * attacker's punycode host only looks like; an IDN arrives as `xn--…` and
     * is shown that way. No whitespace, no controls, and no byte `parse_url`
     * would rewrite into invalid UTF-8 (a 500 on the JSON or Inertia answer).
     */
    private const ASCII = '/^[\x21-\x7e]+$/D';

    /**
     * Private-use schemes without a period that real MCP clients register.
     * Anything else must be reverse-DNS (RFC 8252 §7.1), which keeps out
     * every OS handler scheme (`smb:`, `ms-officecmd:`, `search-ms:`, …).
     */
    private const PRIVATE_SCHEMES = ['cursor', 'vscode', 'vscode-insiders', 'windsurf'];

    /** Keys an answer appends; a registered URI already holding one is ambiguous (RFC 9207). */
    private const ANSWER_KEYS = ['code', 'state', 'iss', 'error', 'error_description'];

    public function __construct(private readonly OutboundUrlGuard $guard)
    {
    }

    public function issuer(): string
    {
        return rtrim(Hosts::application('/'), '/');
    }

    public function resource(): string
    {
        return Hosts::application('/api/mcp');
    }

    /**
     * RFC 8707, checked and never echoed: the resource or the issuer, scheme
     * and host case-insensitive, trailing `/` ignored, path exact.
     */
    public function resourceAccepted(?string $resource): bool
    {
        if ($resource === null) {
            return true;
        }

        $given = self::normalise($resource);

        return $given !== null
            && ($given === self::normalise($this->resource()) || $given === self::normalise($this->issuer()));
    }

    /**
     * @return string|null null when it is not an absolute URL with a bare path.
     */
    private static function normalise(string $url): ?string
    {
        $p = parse_url($url);

        if ($p === false || !isset($p['scheme'], $p['host']) || isset($p['query']) || isset($p['fragment'])
            || isset($p['user']) || isset($p['pass'])) {
            return null;
        }

        return strtolower($p['scheme']) . '://' . strtolower($p['host'])
            . (isset($p['port']) ? ':' . $p['port'] : '') . rtrim($p['path'] ?? '', '/');
    }

    // ------------------------------------------------------------------
    // Clients
    // ------------------------------------------------------------------

    /**
     * @return array{id: string, kind: string, host: string, name: string, redirect_uris: array<int, string>}|null
     */
    public function client(string $clientId): ?array
    {
        if ($clientId === '' || strlen($clientId) > 2048) {
            return null;
        }

        if (str_starts_with($clientId, 'pjc.')) {
            return $this->dcrClient($clientId);
        }

        return str_starts_with($clientId, 'https://') ? $this->cimdClient($clientId) : null;
    }

    /**
     * Dynamic registration (RFC 7591), stateless: the answer is a signed
     * description of itself.
     *
     * @param array<string, mixed> $input
     * @return array<string, mixed>
     * @throws CommandFailed 400, `invalid_redirect_uri` or `invalid_client_metadata`.
     */
    public function register(array $input): array
    {
        $uris = $input['redirect_uris'] ?? null;

        if (!is_array($uris) || !array_is_list($uris) || count($uris) < 1 || count($uris) > 3) {
            throw new CommandFailed(400, 'invalid_redirect_uri', 'redirect_uris must be a list of 1 to 3 URIs.');
        }

        foreach ($uris as $uri) {
            if (!is_string($uri) || strlen($uri) > 255 || !self::redirectValid($uri)) {
                throw new CommandFailed(400, 'invalid_redirect_uri', 'A redirect URI is not acceptable.');
            }
        }

        $name = $input['client_name'] ?? null;

        if ($name !== null) {
            $name = is_string($name) ? self::clean($name) : null;

            if ($name === null || mb_strlen($name) > 100) {
                throw new CommandFailed(400, 'invalid_client_metadata', 'client_name must be text of at most 100 characters.');
            }
        }

        $method = $input['token_endpoint_auth_method'] ?? 'none';

        // RFC 7591 §2: the default is client_secret_basic and the server may
        // replace it; a public client with PKCE is all this issues.
        if (!is_string($method) || ($method !== 'none' && !str_starts_with($method, 'client_secret_'))) {
            throw new CommandFailed(400, 'invalid_client_metadata', 'token_endpoint_auth_method is not supported.');
        }

        foreach (['grant_types' => 'authorization_code', 'response_types' => 'code'] as $key => $needed) {
            if (isset($input[$key]) && (!is_array($input[$key]) || !in_array($needed, $input[$key], true))) {
                throw new CommandFailed(400, 'invalid_client_metadata', "$key must include $needed.");
            }
        }

        $name = $name === null || $name === '' ? self::primary(['kind' => 'dcr'], $uris[0]) : $name;

        $payload = json_encode(['n' => $name, 'r' => $uris], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $id = 'pjc.' . Jose::encode($payload) . '.' . Jose::encode(hash_hmac('sha256', $payload, $this->dcrKey(), true));

        if (strlen($id) > self::MAX_ID) {
            throw new CommandFailed(400, 'invalid_client_metadata', 'The registration is too large.');
        }

        return [
            'client_id' => $id,
            'client_id_issued_at' => time(),
            'client_name' => $name,
            'redirect_uris' => $uris,
            'grant_types' => ['authorization_code'],
            'response_types' => ['code'],
            'token_endpoint_auth_method' => 'none',
        ];
    }

    /**
     * ⚠️ A PURPOSE-DERIVED KEY, never the raw `APP_KEY` that also signs URLs
     * and cookies.
     */
    private function dcrKey(): string
    {
        return hash_hmac('sha256', 'piju.mcp.dcr', app('encrypter')->getKey(), true);
    }

    private function dcrClient(string $id): ?array
    {
        $parts = explode('.', $id);

        if (count($parts) !== 3) {
            return null;
        }

        $payload = self::decode($parts[1]);
        $mac = self::decode($parts[2]);

        // ⚠️ THE MAC BEFORE `json_decode`: nothing unsigned is ever parsed.
        if ($payload === null || $mac === null
            || !hash_equals(hash_hmac('sha256', $payload, $this->dcrKey(), true), $mac)) {
            return null;
        }

        $d = json_decode($payload, true);

        if (!is_array($d) || !is_string($d['n'] ?? null) || !is_array($d['r'] ?? null) || $d['r'] === []) {
            return null;
        }

        return ['id' => $id, 'kind' => 'dcr', 'host' => '', 'name' => $d['n'], 'redirect_uris' => array_values($d['r'])];
    }

    private static function decode(string $s): ?string
    {
        $out = base64_decode(strtr($s, '-_', '+/'), true);

        // One spelling per id: no padding, no stray trailing bits.
        return $out === false || Jose::encode($out) !== $s ? null : $out;
    }

    /**
     * A Client ID Metadata Document: the client_id IS the URL.
     */
    private function cimdClient(string $id): ?array
    {
        $p = parse_url($id);

        // ⚠️ ALL ON THE RAW STRING. The guard hands back a NORMALISED URL, so
        // it is used to fetch and never to compare. Printable ASCII only
        // ({@see ASCII}), so the host the consent page leads with is the one
        // the browser goes to.
        if (preg_match(self::ASCII, $id) !== 1 || $p === false || ($p['scheme'] ?? '') !== 'https' || ($p['host'] ?? '') === ''
            || ($p['path'] ?? '') === '' || isset($p['user']) || isset($p['pass'])
            || str_contains($id, '#') || str_contains($id, '\\')
            || array_intersect(explode('/', $p['path']), ['.', '..']) !== []) {
            return null;
        }

        $key = 'mcp-cimd:' . hash('sha256', $id);
        $cached = Cache::get($key);

        if (is_array($cached)) {
            return $cached;
        }

        // ⚠️ BEFORE THE NETWORK, AND A CACHED DOCUMENT PAYS NEITHER: authorize
        // fetches before any sign-in, and each fetch holds a worker for up to
        // the timeout. Per address first, so one caller cannot empty the
        // global bucket every other client's first connect needs.
        if (!RateLimiter::attempt('mcp-cimd-fetch:ip:' . request()->ip(), self::CIMD_FETCHES_PER_IP, static fn () => true, 60)
            || !RateLimiter::attempt('mcp-cimd-fetch:global', self::CIMD_FETCHES_PER_MINUTE, static fn () => true, 60)) {
            return null;
        }

        try {
            [$response, $body] = $this->guard->allow($id)->get(
                Http::withHeaders(['Accept' => 'application/json', 'User-Agent' => 'PiJu-OAuth/1'])
                    ->connectTimeout(3)
                    ->timeout(5),
                self::CIMD_MAX_BYTES
            );

            if ($response->status() !== 200 || strlen($body) > self::CIMD_MAX_BYTES) {
                return null;
            }

            $client = $this->cimdDocument($id, strtolower($p['host']), $body);
            $ttl = $this->cimdTtl((string) $response->header('Cache-Control'));
        } catch (Throwable) {
            return null;
        }

        // ⚠️ FAILURES ARE NEVER CACHED (draft-02 MUST NOT).
        if ($client !== null && $ttl > 0) {
            Cache::put($key, $client, $ttl);
        }

        return $client;
    }

    private function cimdDocument(string $id, string $host, string $body): ?array
    {
        $d = json_decode($body, true);

        if (!is_array($d) || array_is_list($d) || ($d['client_id'] ?? null) !== $id
            || array_key_exists('client_secret', $d)) {
            return null;
        }

        $method = $d['token_endpoint_auth_method'] ?? null;

        if ($method !== null && (!is_string($method) || str_starts_with($method, 'client_secret_'))) {
            return null;
        }

        $uris = $d['redirect_uris'] ?? null;

        if (!is_array($uris) || $uris === [] || !array_is_list($uris)) {
            return null;
        }

        foreach ($uris as $uri) {
            if (!is_string($uri) || !self::redirectValid($uri)) {
                return null;
            }
        }

        $name = is_string($d['client_name'] ?? null) ? self::clean($d['client_name']) : null;

        return [
            'id' => $id,
            'kind' => 'cimd',
            'host' => $host,
            'name' => mb_substr((string) $name, 0, 100),
            'redirect_uris' => $uris,
        ];
    }

    /** min(max-age, 3600); none at all on no-store, no-cache or max-age=0. */
    private function cimdTtl(string $cacheControl): int
    {
        if (preg_match('/\b(no-store|no-cache)\b/i', $cacheControl) === 1) {
            return 0;
        }

        // ponytail: 300 s when the document names no max-age, an arbitrary short default.
        return preg_match('/max-age=(\d+)/i', $cacheControl, $m) === 1 ? min((int) $m[1], 3600) : 300;
    }

    /** Valid UTF-8 with control and format characters (bidi included) removed, or null. */
    private static function clean(string $s): ?string
    {
        $out = preg_replace('/[\p{Cc}\p{Cf}]/u', '', $s);

        return is_string($out) ? trim($out) : null;
    }

    // ------------------------------------------------------------------
    // Redirect URIs
    // ------------------------------------------------------------------

    /**
     * The rule for a URI a client may REGISTER.
     */
    public static function redirectValid(string $uri): bool
    {
        if (strlen($uri) > 2048 || preg_match(self::ASCII, $uri) !== 1 || preg_match('~[#\\\\"]~', $uri) === 1) {
            return false;
        }

        $p = parse_url($uri);

        if ($p === false || !isset($p['scheme'])) {
            return false;
        }

        parse_str($p['query'] ?? '', $query);

        if (array_intersect_key($query, array_flip(self::ANSWER_KEYS)) !== []) {
            return false;
        }

        if (self::loopbackKey($uri) !== null) {
            return true;
        }

        $scheme = strtolower($p['scheme']);

        // Case-sensitive on purpose: `HTTPS://` is refused rather than shown as a scheme.
        if ($scheme === 'https') {
            return str_starts_with($uri, 'https://') && ($p['host'] ?? '') !== ''
                && !isset($p['user']) && !isset($p['pass']);
        }

        // RFC 8252 §7.1 private-use scheme: reverse-DNS, or one of the few
        // clients that never adopted it. `http`, `javascript`, `data`, `file`
        // have no period and are not listed, so they fall out here too.
        return preg_match('/^[a-z][a-z0-9+.-]*$/', $scheme) === 1
            && (str_contains($scheme, '.') || in_array($scheme, self::PRIVATE_SCHEMES, true))
            && ($p['path'] ?? '') !== '';
    }

    /**
     * The URI with its port removed (RFC 8252 §7.3), or null when it is not a
     * loopback URI of the one accepted shape.
     */
    private static function loopbackKey(string $uri): ?string
    {
        if (preg_match(self::LOOPBACK, $uri, $m) !== 1) {
            return null;
        }

        if (($m[2] ?? '') !== '' && ((int) $m[2] < 1 || (int) $m[2] > 65535)) {
            return null;
        }

        return $m[1] . ($m[3] ?? '');
    }

    /**
     * Exact string equality against a registered URI; loopback differs only in
     * port. `localhost` never matches `127.0.0.1`.
     */
    public function redirectAllowed(array $client, string $uri): bool
    {
        if (!self::redirectValid($uri)) {
            return false;
        }

        $asked = self::loopbackKey($uri);

        foreach ($client['redirect_uris'] ?? [] as $registered) {
            if (!is_string($registered)) {
                continue;
            }

            if ($registered === $uri || ($asked !== null && $asked === self::loopbackKey($registered))) {
                return true;
            }
        }

        return false;
    }

    /**
     * What the consent page leads with: a name the client cannot choose.
     */
    public static function primary(array $client, string $redirectUri): string
    {
        if (($client['kind'] ?? '') === 'cimd' && ($client['host'] ?? '') !== '') {
            return (string) $client['host'];
        }

        $p = parse_url($redirectUri);
        $scheme = (string) ($p['scheme'] ?? '');

        if (($scheme === 'https' || $scheme === 'http') && ($p['host'] ?? '') !== '') {
            return (string) $p['host'];
        }

        return $scheme . '://';
    }

    /**
     * `"<primary> · <client_name>, <Y-m-d>"`, at most 100 characters.
     */
    public static function tokenName(string $primary, string $clientName): string
    {
        $primary = self::clean($primary) ?? '';
        $name = self::clean($clientName) ?? '';
        $base = $name === '' || $name === $primary ? $primary : $primary . ' · ' . $name;
        $date = ', ' . now()->format('Y-m-d');

        return mb_substr($base, 0, 100 - mb_strlen($date)) . $date;
    }

    // ------------------------------------------------------------------
    // Parked browser flows (O9)
    // ------------------------------------------------------------------

    /**
     * Park a flow under a new random id; at most five, the oldest dropped.
     *
     * @param array<string, mixed> $flow
     */
    public static function remember(Request $request, array $flow): string
    {
        $flows = self::live($request);
        $id = Str::random(32);
        $flows[$id] = [...$flow, 'expires' => now()->getTimestamp() + AppHandoff::FLOW_LIFETIME];

        $request->session()->put(self::SESSION, array_slice($flows, -self::MAX_FLOWS, null, true));

        return $id;
    }

    /**
     * @return array<string, mixed>|null
     */
    public static function held(Request $request, ?string $id): ?array
    {
        if ($id === null || preg_match(self::FLOW_ID, $id) !== 1) {
            return null;
        }

        return self::live($request)[$id] ?? null;
    }

    public static function forget(Request $request, string $id): void
    {
        $request->session()->forget(self::SESSION . '.' . $id);
    }

    /**
     * The doors' redirect to {@see pendingUrl()}, or null.
     *
     * ⚠️ LAST IN EVERY DOOR'S CHAIN: the phone hand-off, a pending invitation
     * and a publish-edit all outrank it. A connect abandoned a few minutes ago
     * must not swallow the invitation somebody opens next.
     */
    public static function afterSignIn(Request $request): ?RedirectResponse
    {
        $to = self::pendingUrl($request);

        return $to === null ? null : redirect()->to($to);
    }

    /**
     * The confirm URL of the newest live flow, for the sign-in doors.
     */
    public static function pendingUrl(Request $request): ?string
    {
        $id = array_key_last(self::live($request));

        // The path is a literal on the sign-in host, as `login.oauth.confirm` is.
        return $id === null ? null : Hosts::signIn('/login/oauth/confirm') . '?flow=' . $id;
    }

    /**
     * The map with expired flows dropped (and the session cleaned of them).
     *
     * ⚠️ EXPIRY IS CHECKED HERE, NOT LEFT TO THE SESSION: it lives for hours.
     *
     * @return array<string, array<string, mixed>>
     */
    private static function live(Request $request): array
    {
        $all = $request->session()->get(self::SESSION);
        $now = now()->getTimestamp();
        $live = [];

        foreach (is_array($all) ? $all : [] as $id => $flow) {
            if (is_array($flow) && (int) ($flow['expires'] ?? 0) >= $now) {
                $live[$id] = $flow;
            }
        }

        if (is_array($all) && count($live) !== count($all)) {
            $request->session()->put(self::SESSION, $live);
        }

        return $live;
    }

    // ------------------------------------------------------------------
    // The code
    // ------------------------------------------------------------------

    /**
     * Mint the authorization code. Called only from the consent POST.
     *
     * @param array<string, mixed> $flow
     * @param bool $people The consent box for the people tools, default OFF; stored with the code.
     */
    public function issueCode(int $userId, array $flow, bool $people = false): string
    {
        if (Demo::is(User::find($userId))) {
            throw new DemoRefused();
        }

        $code = Str::random(64);

        Cache::put(self::CODE . $code, [
            'user_id' => $userId,
            'client_id' => (string) $flow['client_id'],
            'redirect_uri' => (string) $flow['redirect_uri'],
            'challenge' => (string) $flow['challenge'],
            'resource' => $flow['resource'] ?? null,
            'name' => self::tokenName((string) ($flow['primary'] ?? ''), (string) ($flow['name'] ?? '')),
            'people' => $people,
        ], now()->addSeconds(AppHandoff::CODE_LIFETIME));

        return $code;
    }

    /**
     * Trade a code for who it was minted for, once.
     *
     * ⚠️ `Cache::add` BEFORE `pull`. `pull` is `get()` then `forget()`, not
     * atomic; `add` is (Redis `SET NX`, a unique insert on the database store).
     * The code is spent on the first well-shaped attempt, as
     * {@see AppHandoff::redeem()} does.
     *
     * ⚠️ `hash_equals` ON THE CHALLENGE, and one null for every mismatch: the
     * caller must not be able to tell which half was wrong.
     *
     * @return array{user_id: int, name: string, people: bool}|null
     */
    public function redeem(string $code, string $verifier, string $clientId, string $redirectUri, ?string $resource): ?array
    {
        if (preg_match('/^[A-Za-z0-9]{64}$/', $code) !== 1 || preg_match(AppHandoff::VERIFIER_PATTERN, $verifier) !== 1) {
            return null;
        }

        if (!Cache::add(self::SPENT . $code, 1, AppHandoff::CODE_LIFETIME)) {
            return null;
        }

        $held = Cache::pull(self::CODE . $code);
        $expected = AppHandoff::challengeFor($verifier);

        if (!is_array($held) || $expected === null
            || !hash_equals((string) ($held['challenge'] ?? ''), $expected)
            || !hash_equals((string) ($held['client_id'] ?? ''), $clientId)
            || !hash_equals((string) ($held['redirect_uri'] ?? ''), $redirectUri)) {
            return null;
        }

        if ($resource !== null && (!$this->resourceAccepted($resource)
            || !is_string($held['resource'] ?? null)
            || self::normalise($resource) !== self::normalise($held['resource']))) {
            return null;
        }

        return ['user_id' => (int) $held['user_id'], 'name' => (string) $held['name'], 'people' => ($held['people'] ?? false) === true];
    }
}
