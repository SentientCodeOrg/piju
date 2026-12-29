<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Concerns\RendersGuestScreen;
use App\Http\Controllers\Controller;
use App\Services\Api\DeviceTokens;
use App\Services\Mcp\McpOAuth;
use App\Support\Demo;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Inertia\Inertia;
use Inertia\Response as InertiaResponse;
use Symfony\Component\HttpFoundation\Response;

/**
 * The browser half of OAuth for the MCP server — `dev-docs/2026-10-03-mcp-oauth.md` §4.
 * The twin of {@see AppSignInController}: it signs nobody in, it parks the
 * request, sends the browser through the ordinary sign-in, and asks.
 *
 * ⚠️ THE ONE REDIRECT IN THIS APPLICATION THAT READS A REQUEST PARAMETER, and
 * it is allowed for one reason: {@see decide()} sends the browser to a
 * `redirect_uri` only after {@see authorize()} matched it EXACTLY against a URI
 * the client registered (a CIMD document or a signed DCR id). Everything that
 * fails before that point is a page ({@see unreadable()}), never a redirect to
 * an address nobody checked. `AGENTS.md`'s "neither redirect may read a request
 * parameter" is about `RouteByHost`'s two host redirects, not this.
 *
 * ⚠️ THE CODE IS MINTED ONLY BY {@see decide()}: a CSRF POST behind `auth`, by
 * the person who is signed in, acting on the flow id the URL names — never "the"
 * flow, so an authorize opened in another tab cannot redirect this Allow to its
 * client.
 *
 * ⚠️ `iss` GOES ON EVERY REDIRECT TO THE CLIENT, success and error alike
 * (RFC 9207); `state` only when the client sent one.
 *
 * @package App\Http\Controllers\Auth
 */
class McpAuthorizeController extends Controller
{
    use RendersGuestScreen;

    /** A base64url SHA-256: exactly 43 characters (AppHandoff's looser pattern stays the phone's). */
    private const S256_CHALLENGE = '/^[A-Za-z0-9_-]{43}\z/';

    public function __construct(private readonly McpOAuth $oauth, private readonly DeviceTokens $tokens)
    {
    }

    /**
     * GET /login/oauth/authorize
     */
    public function authorize(Request $request): RedirectResponse|InertiaResponse
    {
        $q = $request->query();
        $text = static fn (string $key, int $max): ?string => is_string($q[$key] ?? null) && strlen($q[$key]) <= $max
            ? $q[$key] : null;

        $clientId = $text('client_id', 2048);
        $redirect = $text('redirect_uri', 2048);
        $challenge = $text('code_challenge', 256);
        $state = array_key_exists('state', $q) ? $text('state', 1024) : '';
        $resource = array_key_exists('resource', $q) ? $text('resource', 2048) : '';

        if (($q['response_type'] ?? null) !== 'code' || ($q['code_challenge_method'] ?? null) !== 'S256'
            || $challenge === null || preg_match(self::S256_CHALLENGE, $challenge) !== 1
            || $clientId === null || $clientId === '' || $redirect === null || $redirect === ''
            || $state === null || $resource === null
            || ($resource !== '' && !$this->oauth->resourceAccepted($resource))
            || ($client = $this->oauth->client($clientId)) === null
            || !$this->oauth->redirectAllowed($client, $redirect)) {
            return $this->unreadable($request);
        }

        $id = McpOAuth::remember($request, [
            'client_id' => $clientId,
            'primary' => McpOAuth::primary($client, $redirect),
            'name' => $client['name'],
            'redirect_uri' => $redirect,
            'challenge' => $challenge,
            'state' => array_key_exists('state', $q) ? $state : null,
            'resource' => $resource === '' ? null : $resource,
        ]);

        // ⚠️ A signed-in browser is still shown the page; it only skips the password.
        return Auth::check()
            ? redirect()->route('login.oauth.confirm', ['flow' => $id])
            : redirect()->route('login');
    }

    /**
     * GET /login/oauth/confirm?flow=
     */
    public function confirm(Request $request): InertiaResponse|Response|RedirectResponse
    {
        if ($refused = Demo::signOutOfConsent($request)) {
            return $refused;
        }

        $id = $request->query('flow');
        $flow = McpOAuth::held($request, is_string($id) ? $id : null);

        if ($flow === null) {
            return $this->unreadable($request);
        }

        $name = (string) (Auth::user()?->name ?? '');
        $email = (string) (Auth::user()?->email ?? '');
        $uri = (string) $flow['redirect_uri'];
        $scheme = (string) parse_url($uri, PHP_URL_SCHEME);
        $host = (string) parse_url($uri, PHP_URL_HOST);
        $loopback = $scheme === 'http' && in_array($host, ['localhost', '127.0.0.1', '[::1]'], true);

        $key = $loopback ? 'mcp_confirm_grants_local' : ($scheme === 'https' ? 'mcp_confirm_grants' : 'mcp_confirm_grants_app');

        $screen = $this->guestScreen($request, 'Auth/AppConfirm', [
            'title' => __('auth.app_confirm_title'),
            'lead' => __('auth.mcp_confirm_lead', ['client' => $flow['primary']]),
            'brand' => $this->brand(),
            'action' => route('login.oauth.decide', ['flow' => $id]),
            'accountLine' => __('auth.app_confirm_account', ['name' => $name !== '' ? $name : $email]),
            'grants' => __('auth.' . $key, ['name' => $flow['name'] !== '' ? $flow['name'] : $flow['primary'], 'host' => $host, 'scheme' => $scheme]),
            'labels' => [
                'allow' => __('auth.app_confirm_allow'),
                'deny' => __('auth.app_confirm_deny'),
                'language' => __('auth.language'),
            ],
            'note' => __('auth.app_confirm_foot'),
            'people' => ['label' => __('auth.mcp_confirm_people'), 'hint' => __('auth.mcp_confirm_people_hint')],
            'foot' => $this->foot(),
        ]);

        return $this->framed($screen, $request);
    }

    /**
     * POST /login/oauth/confirm?flow=
     */
    public function decide(Request $request): RedirectResponse|InertiaResponse|Response
    {
        if ($refused = Demo::signOutOfConsent($request)) {
            return $refused;
        }

        $id = $request->query('flow');
        $id = is_string($id) ? $id : null;
        $flow = McpOAuth::held($request, $id);

        if ($flow === null) {
            return $this->unreadable($request);
        }

        if ($request->input('decision') !== 'allow') {
            McpOAuth::forget($request, $id);

            return Inertia::location($this->back($flow, ['error' => 'access_denied']));
        }

        // ⚠️ BEFORE ANY CODE EXISTS: a full token list is told so here, not at the token endpoint.
        if (!$this->tokens->hasRoom(Auth::user())) {
            return redirect()->route('login.oauth.confirm', ['flow' => $id])
                ->with('status', __('api.device_limit_reached'));
        }

        McpOAuth::forget($request, $id);

        return Inertia::location($this->back($flow, [
            // ⚠️ THE BOX IS DEFAULT OFF: only a literal true, or the form's '1', ticks it.
            'code' => $this->oauth->issueCode((int) Auth::id(), $flow, $request->json('people') === true || $request->input('people') === true || $request->input('people') === '1'),
        ]));
    }

    /**
     * The client's redirect URI with the answer appended. `iss` always, `state`
     * only when the client sent one.
     *
     * @param array<string, mixed> $flow
     * @param array<string, string> $answer
     */
    private function back(array $flow, array $answer): string
    {
        if ($flow['state'] !== null) {
            $answer['state'] = $flow['state'];
        }

        $answer['iss'] = $this->oauth->issuer();
        $uri = (string) $flow['redirect_uri'];

        return $uri . (str_contains($uri, '?') ? '&' : '?') . http_build_query($answer, '', '&', PHP_QUERY_RFC3986);
    }

    /**
     * ⚠️ NO FRAME MAY HOLD THIS PAGE: a framed Allow button is clickjacking.
     * `Inertia\Response` has no header API, so the answer is built first. Same
     * for an `X-Inertia` JSON answer.
     */
    private function framed(InertiaResponse $screen, Request $request): Response
    {
        return $screen->toResponse($request)->withHeaders([
            'X-Frame-Options' => 'DENY',
            'Content-Security-Policy' => "frame-ancestors 'none'",
        ]);
    }

    /**
     * ⚠️ ONE PAGE FOR EVERY REFUSAL: it never says which rule failed, and it
     * redirects nowhere.
     */
    private function unreadable(Request $request): InertiaResponse
    {
        return $this->guestScreen($request, 'Auth/AppDeclined', [
            'title' => __('auth.mcp_unreadable_title'),
            'lead' => __('auth.mcp_unreadable_title'),
            'brand' => $this->brand(),
            'body' => __('auth.mcp_unreadable_body'),
            'labels' => ['language' => __('auth.language')],
            'foot' => $this->foot(),
        ]);
    }
}
