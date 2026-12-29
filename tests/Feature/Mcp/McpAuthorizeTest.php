<?php

namespace Tests\Feature\Mcp;

use App\Models\TwoFactorSetting;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Auth\TwoFactorService;
use App\Services\Links\OutboundUrlGuard;
use App\Support\AppHandoff;
use App\Support\Hosts;
use Illuminate\Cache\Events\KeyWritten;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Inertia\Testing\AssertableInertia;
use Laravel\Sanctum\PersonalAccessToken;
use PHPUnit\Framework\Attributes\DataProvider;
use PragmaRX\Google2FA\Google2FA;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The browser half of OAuth for the MCP endpoint — `dev-docs/2026-10-03-mcp-oauth.md` §7.
 *
 * @package Tests\Feature\Mcp
 */
final class McpAuthorizeTest extends TestCase
{
    use BuildsTaskSchema;

    private const VERIFIER = 'a-verifier-of-at-least-forty-three-characters-xx';
    private const CB = 'http://localhost/callback';
    private const CIMD = 'https://claude.ai/oauth/claude-code-client-metadata';
    private const PASSWORD = 'correct-horse-battery';

    private User $person;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        $this->person = $this->admin('oauth-owner');
        DB::connection('pgsql_provisioning')->table('users')->where('id', $this->person->id)
            ->update(['password_hash' => Hash::make(self::PASSWORD), 'is_active' => true]);
        $this->app->instance(OutboundUrlGuard::class, new OutboundUrlGuard(static fn (string $host): array => ['93.184.216.34']));
    }

    private function client(array $uris = [self::CB], array $over = []): string
    {
        return (string) $this->postJson('/api/oauth/register', ['redirect_uris' => $uris, 'client_name' => 'Test Agent'] + $over)
            ->assertCreated()->json('client_id');
    }

    /** @return array<string, string> */
    private function params(string $clientId, array $over = []): array
    {
        return array_merge([
            'response_type' => 'code',
            'client_id' => $clientId,
            'redirect_uri' => self::CB,
            'code_challenge' => AppHandoff::challengeFor(self::VERIFIER),
            'code_challenge_method' => 'S256',
            'state' => 'st-1',
        ], $over);
    }

    private function authorizeAs(array $params): \Illuminate\Testing\TestResponse
    {
        return $this->actingAs($this->person)->get('/login/oauth/authorize?' . http_build_query($params));
    }

    /** The flow id out of the confirm redirect. */
    private function flowOf(\Illuminate\Testing\TestResponse $r): string
    {
        $r->assertRedirectContains('/login/oauth/confirm?flow=');
        parse_str((string) parse_url((string) $r->headers->get('Location'), PHP_URL_QUERY), $q);

        return (string) $q['flow'];
    }

    private function decide(string $flow, string $decision = 'allow', array $extra = []): \Illuminate\Testing\TestResponse
    {
        return $this->post('/login/oauth/confirm?flow=' . $flow, ['decision' => $decision] + $extra);
    }

    /** The abilities of the token a consent with these extras ends in. @return array<int, string> */
    private function abilitiesAfterConsent(array $extra): array
    {
        $id = $this->client();
        $flow = $this->flowOf($this->authorizeAs($this->params($id)));
        $q = $this->qs((string) $this->decide($flow, 'allow', $extra)->headers->get('Location'));
        $token = $this->postJson('/api/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $q['code'], 'code_verifier' => self::VERIFIER,
            'client_id' => $id, 'redirect_uri' => self::CB,
        ])->assertOk()->json('access_token');

        $abilities = PersonalAccessToken::findToken($token)->abilities;
        sort($abilities);

        return $abilities;
    }

    public function test_the_people_box_is_offered_and_off_by_default(): void
    {
        $flow = $this->flowOf($this->authorizeAs($this->params($this->client())));

        $this->get('/login/oauth/confirm?flow=' . $flow)->assertOk()->assertInertia(fn (AssertableInertia $page) => $page
            ->where('people.label', __('auth.mcp_confirm_people'))
            ->where('people.hint', __('auth.mcp_confirm_people_hint')));
    }

    public function test_consent_without_the_box_mints_a_plain_key_and_with_it_the_people_key(): void
    {
        $this->assertSame(['mcp'], $this->abilitiesAfterConsent([]));
        $this->assertSame(['mcp'], $this->abilitiesAfterConsent(['people' => false]));
        $this->assertSame(['mcp'], $this->abilitiesAfterConsent(['people' => 'maybe']));
        // Strict: only the form's true (or its '1'); 'on', 'yes' and 0 do not tick the box.
        foreach (['on', 'yes', 'true', 0, '0'] as $loose) {
            $this->assertSame(['mcp'], $this->abilitiesAfterConsent(['people' => $loose]), var_export($loose, true));
        }
        $this->assertSame(['mcp', 'mcp:people'], $this->abilitiesAfterConsent(['people' => true]));
        $this->assertSame(['mcp', 'mcp:people'], $this->abilitiesAfterConsent(['people' => '1']));
    }

    /** @return array<string, string> */
    private function qs(string $location): array
    {
        parse_str((string) parse_url($location, PHP_URL_QUERY), $q);

        return $q;
    }

    private function iss(): string
    {
        return rtrim(url('/'), '/');
    }

    public function test_the_full_flow_ends_in_a_working_mcp_token(): void
    {
        $id = $this->client();
        $flow = $this->flowOf($this->authorizeAs($this->params($id)));

        $this->get('/login/oauth/confirm?flow=' . $flow)
            ->assertOk()
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Content-Security-Policy', "frame-ancestors 'none'")
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/AppConfirm')
                ->where('lead', __('auth.mcp_confirm_lead', ['client' => 'localhost']))
                ->where('grants', __('auth.mcp_confirm_grants_local', ['name' => 'Test Agent']))
                ->where('action', route('login.oauth.decide', ['flow' => $flow])));

        $this->get('/login/oauth/confirm?flow=' . $flow, ['X-Inertia' => 'true', 'X-Inertia-Version' => $this->inertiaVersion()])
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Content-Security-Policy', "frame-ancestors 'none'");

        $location = (string) $this->decide($flow)->headers->get('Location');
        $this->assertStringStartsWith(self::CB . '?', $location);
        $q = $this->qs($location);
        $this->assertSame('st-1', $q['state']);
        $this->assertSame($this->iss(), $q['iss']);

        $token = $this->postJson('/api/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $q['code'], 'code_verifier' => self::VERIFIER,
            'client_id' => $id, 'redirect_uri' => self::CB,
        ])->assertOk()->json('access_token');

        $this->app['auth']->forgetGuards();
        $tools = $this->postJson('/api/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'], ['Authorization' => 'Bearer ' . $token])
            ->assertOk()->json('result.tools');
        // Consent without the people box mints a plain key: no people tools.
        $this->assertCount(count(McpToolsTest::EXPECTED) - count(McpToolsTest::PEOPLE), $tools);
    }

    private function inertiaVersion(): string
    {
        return (string) app(\App\Http\Middleware\HandleInertiaRequests::class)->version(request());
    }

    public function test_two_flows_each_keep_their_own_client_and_redirect(): void
    {
        $a = $this->client(['http://localhost/a'], ['client_name' => 'Agent A']);
        $b = $this->client(['http://localhost/b'], ['client_name' => 'Agent B']);

        $flowA = $this->flowOf($this->authorizeAs($this->params($a, ['redirect_uri' => 'http://localhost/a'])));
        $flowB = $this->flowOf($this->authorizeAs($this->params($b, ['redirect_uri' => 'http://localhost/b'])));

        $location = (string) $this->decide($flowA)->headers->get('Location');
        $this->assertStringStartsWith('http://localhost/a?', $location);

        $code = $this->qs($location)['code'];
        $this->postJson('/api/oauth/token', [
            'grant_type' => 'authorization_code', 'code' => $code, 'code_verifier' => self::VERIFIER,
            'client_id' => $b, 'redirect_uri' => 'http://localhost/b',
        ])->assertStatus(400)->assertJsonPath('error', 'invalid_grant');

        // B's flow is still held (the burnt code was A's).
        $this->get('/login/oauth/confirm?flow=' . $flowB)->assertInertia(fn ($p) => $p->component('Auth/AppConfirm'));
    }

    public function test_a_cimd_client_is_named_by_its_host_not_its_document(): void
    {
        Http::clearResolvedInstances();
        Http::fake([self::CIMD => Http::response(json_encode([
            'client_id' => self::CIMD,
            'client_name' => 'Totally Your Bank',
            'redirect_uris' => [self::CB],
        ]), 200, ['Content-Type' => 'application/json', 'Cache-Control' => 'no-store'])]);

        $flow = $this->flowOf($this->authorizeAs($this->params(self::CIMD)));

        $this->get('/login/oauth/confirm?flow=' . $flow)->assertInertia(fn ($p) => $p
            ->where('lead', __('auth.mcp_confirm_lead', ['client' => 'claude.ai']))
            ->where('grants', __('auth.mcp_confirm_grants_local', ['name' => 'Totally Your Bank'])));
    }

    public function test_a_private_use_scheme_opens_through_inertia_location(): void
    {
        $uri = 'myapp.example:/cb';
        $id = $this->client([$uri]);
        $flow = $this->flowOf($this->authorizeAs($this->params($id, ['redirect_uri' => $uri])));

        $this->get('/login/oauth/confirm?flow=' . $flow)->assertInertia(fn ($p) => $p
            ->where('grants', __('auth.mcp_confirm_grants_app', ['name' => 'Test Agent', 'scheme' => 'myapp.example'])));

        $r = $this->post('/login/oauth/confirm?flow=' . $flow, ['decision' => 'allow'], ['X-Inertia' => 'true', 'X-Inertia-Version' => $this->inertiaVersion()])
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location');
        $this->assertStringStartsWith('myapp.example:/cb?code=', (string) $r->headers->get('X-Inertia-Location'));
    }

    public function test_the_largest_dynamic_registration_authorizes(): void
    {
        $uris = array_map(static fn (int $i) => 'https://example.test/' . str_repeat('a', 220) . $i, [1, 2, 3]);
        $id = $this->client($uris, ['client_name' => str_repeat("\u{1F600}", 100)]);

        $this->flowOf($this->authorizeAs($this->params($id, ['redirect_uri' => $uris[0]])));
    }

    public function test_a_guest_signs_in_and_lands_on_the_confirm_page(): void
    {
        $id = $this->client();

        $this->get('/login/oauth/authorize?' . http_build_query($this->params($id)))->assertRedirect(route('login'));

        $to = (string) $this->post('/login', ['email' => $this->person->email, 'password' => self::PASSWORD])
            ->assertRedirectContains('/login/oauth/confirm?flow=')->headers->get('Location');

        $this->get($to)->assertOk()->assertInertia(fn ($p) => $p->component('Auth/AppConfirm'));
    }

    public function test_a_second_factor_still_leads_to_the_confirm_page(): void
    {
        $service = app(TwoFactorService::class);
        $secret = $service->newSecret();
        $service->stageSecret((int) $this->person->id, $secret);
        TwoFactorSetting::where('user_id', $this->person->id)->update(['totp_confirmed_at' => now()]);

        $this->get('/login/oauth/authorize?' . http_build_query($this->params($this->client())));

        $this->post('/login', ['email' => $this->person->email, 'password' => self::PASSWORD])
            ->assertRedirect('/two-factor-challenge');

        $this->post('/two-factor-challenge', ['code' => (new Google2FA())->getCurrentOtp($secret)])
            ->assertRedirectContains('/login/oauth/confirm?flow=');
    }

    /** @return array<string, array{0: array<string, mixed>}> */
    public static function refusals(): array
    {
        return [
            'redirect mismatch' => [['redirect_uri' => 'http://localhost/elsewhere']],
            'foreign host' => [['redirect_uri' => 'https://evil.example/cb']],
            'plain' => [['code_challenge_method' => 'plain']],
            'no method' => [['code_challenge_method' => null]],
            'no challenge' => [['code_challenge' => null]],
            '44-character challenge' => [['code_challenge' => AppHandoff::challengeFor(self::VERIFIER) . 'A']],
            'array challenge' => [['code_challenge' => ['x']]],
            'foreign resource' => [['resource' => 'https://evil.example/api/mcp']],
            'token response' => [['response_type' => 'token']],
            'unknown client' => [['client_id' => 'pjc.AAAA.BBBB']],
            'array state' => [['state' => ['x']]],
        ];
    }

    #[DataProvider('refusals')]
    public function test_a_refusal_is_a_page_and_redirects_nowhere(array $over): void
    {
        $params = array_filter(array_merge($this->params($this->client()), $over), static fn ($v) => $v !== null);

        $this->authorizeAs($params)
            ->assertOk()
            ->assertInertia(fn ($p) => $p->component('Auth/AppDeclined')->where('body', __('auth.mcp_unreadable_body')));
    }

    public function test_deny_redirects_with_access_denied_and_mints_nothing(): void
    {
        $flow = $this->flowOf($this->authorizeAs($this->params($this->client())));
        $written = $this->codesWritten();

        $q = $this->qs((string) $this->decide($flow, 'deny')->assertRedirectContains(self::CB . '?')->headers->get('Location'));

        $this->assertSame(['error' => 'access_denied', 'state' => 'st-1', 'iss' => $this->iss()], $q);
        $this->assertSame([], $written->getArrayCopy());
        $this->get('/login/oauth/confirm?flow=' . $flow)->assertInertia(fn ($p) => $p->component('Auth/AppDeclined'));
    }

    /** Every `mcp-oauth-code:` key the cache writes from here on. */
    private function codesWritten(): \ArrayObject
    {
        $keys = new \ArrayObject();
        Event::listen(KeyWritten::class, static function (KeyWritten $e) use ($keys): void {
            if (str_starts_with($e->key, 'mcp-oauth-code:')) {
                $keys[] = $e->key;
            }
        });

        return $keys;
    }

    public function test_state_is_omitted_when_the_client_sent_none(): void
    {
        $params = $this->params($this->client());
        unset($params['state']);
        $flow = $this->flowOf($this->authorizeAs($params));

        $q = $this->qs((string) $this->decide($flow)->headers->get('Location'));
        $this->assertArrayNotHasKey('state', $q);
        $this->assertSame($this->iss(), $q['iss']);
    }

    public function test_confirm_without_a_live_flow_is_the_unreadable_page_even_signed_in(): void
    {
        $flow = $this->flowOf($this->authorizeAs($this->params($this->client())));

        foreach ([null, 'nope', ['x']] as $bad) {
            $url = '/login/oauth/confirm' . ($bad === null ? '' : '?' . http_build_query(['flow' => $bad]));
            $this->get($url)->assertOk()->assertInertia(fn ($p) => $p->component('Auth/AppDeclined'));
            $this->post($url, ['decision' => 'allow'])->assertOk()->assertInertia(fn ($p) => $p->component('Auth/AppDeclined'));
        }

        $this->travel(901)->seconds();
        $this->get('/login/oauth/confirm?flow=' . $flow)->assertInertia(fn ($p) => $p->component('Auth/AppDeclined'));
        $this->decide($flow)->assertOk()->assertInertia(fn ($p) => $p->component('Auth/AppDeclined'));
    }

    public function test_at_the_token_limit_the_page_says_so_and_no_code_exists(): void
    {
        for ($i = 0; $i < DeviceTokens::LIMIT; $i++) {
            $this->person->createToken('t' . $i, [DeviceTokens::MCP]);
        }

        $flow = $this->flowOf($this->authorizeAs($this->params($this->client())));
        $written = $this->codesWritten();

        $this->decide($flow)->assertRedirect(route('login.oauth.confirm', ['flow' => $flow]));
        $this->assertSame([], $written->getArrayCopy());
        $this->get('/login/oauth/confirm?flow=' . $flow)->assertInertia(fn ($p) => $p
            ->component('Auth/AppConfirm')->where('status', __('api.device_limit_reached')));
    }

    public function test_authorize_has_its_own_throttle(): void
    {
        $params = $this->params($this->client());

        // ⚠️ social.form's 60 SPENT FIRST: an unnamed throttle here would share
        // that counter and refuse the very first authorize.
        for ($i = 0; $i < 60; $i++) {
            $this->post('/login/google/callback');
        }
        $this->post('/login/google/callback')->assertStatus(429);

        for ($i = 0; $i < 30; $i++) {
            $this->get('/login/oauth/authorize?' . http_build_query($params))->assertRedirect();
        }

        $this->get('/login/oauth/authorize?' . http_build_query($params))->assertStatus(429);
    }

    public function test_an_invitation_outranks_a_parked_connect(): void
    {
        $this->get('/login/oauth/authorize?' . http_build_query($this->params($this->client())));
        $token = str_repeat('j', 40);

        $this->withSession(['join.token' => $token])
            ->post('/login', ['email' => $this->person->email, 'password' => self::PASSWORD])
            ->assertRedirect(Hosts::application('/join/' . $token));
    }

    public function test_a_publish_edit_outranks_a_parked_connect(): void
    {
        $this->get('/login/oauth/authorize?' . http_build_query($this->params($this->client())));

        $this->withSession(['publish.edit' => '/spaces/13-marketing-site'])
            ->post('/login', ['email' => $this->person->email, 'password' => self::PASSWORD])
            ->assertRedirect(Hosts::application('/spaces/13-marketing-site'));
    }

    public function test_with_the_hosts_split_every_url_names_the_right_host(): void
    {
        $query = http_build_query($this->params($this->client()));
        config(['piju.hosts.app' => 'web.piju.test', 'piju.hosts.auth' => 'piju.test']);
        $app = 'https://web.piju.test';

        $as = $this->getJson($app . '/.well-known/oauth-authorization-server')->assertOk();
        $this->assertSame($app, $as->json('issuer'));
        $this->assertSame('https://piju.test/login/oauth/authorize', $as->json('authorization_endpoint'));
        $this->assertSame($app . '/api/oauth/token', $as->json('token_endpoint'));
        $this->assertSame($app . '/api/oauth/register', $as->json('registration_endpoint'));
        $this->getJson($app . '/.well-known/oauth-protected-resource/api/mcp')->assertOk()
            ->assertJsonPath('resource', $app . '/api/mcp')->assertJsonPath('authorization_servers', [$app]);

        // The discovery documents live on the application host only.
        $this->get('https://piju.test/.well-known/oauth-authorization-server')
            ->assertRedirect($app . '/.well-known/oauth-authorization-server');

        // Authorize on the application host goes to the sign-in host, query kept.
        $moved = (string) $this->get($app . '/login/oauth/authorize?' . $query)->assertRedirect()->headers->get('Location');
        $this->assertStringStartsWith('https://piju.test/login/oauth/authorize?', $moved);
        parse_str($query, $sent);
        $this->assertEquals($sent, $this->qs($moved));

        $flow = $this->flowOf($this->actingAs($this->person)->get('https://piju.test/login/oauth/authorize?' . $query));
        $location = (string) $this->post('https://piju.test/login/oauth/confirm?flow=' . $flow, ['decision' => 'allow'])
            ->headers->get('Location');

        // ⚠️ BYTE-EQUAL, RFC 9207: the client compares `iss` to the document's `issuer`.
        $this->assertSame($as->json('issuer'), $this->qs($location)['iss']);
    }

    public function test_an_app_handoff_in_the_same_session_still_wins(): void
    {
        $this->get('/login/oauth/authorize?' . http_build_query($this->params($this->client())));
        $this->get('/login/app?code_challenge=' . AppHandoff::challengeFor(self::VERIFIER));

        $this->post('/login', ['email' => $this->person->email, 'password' => self::PASSWORD])
            ->assertRedirect(route('login.app.confirm'));
    }
}
