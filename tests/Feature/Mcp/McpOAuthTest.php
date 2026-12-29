<?php

namespace Tests\Feature\Mcp;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Links\OutboundUrlGuard;
use App\Services\Mcp\McpOAuth;
use App\Support\AppHandoff;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\PersonalAccessToken;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The server half of OAuth for the MCP endpoint — `dev-docs/2026-10-03-mcp-oauth.md` §7.
 * The browser half is `McpAuthorizeTest`'s.
 *
 * @package Tests\Feature\Mcp
 */
final class McpOAuthTest extends TestCase
{
    use BuildsTaskSchema;

    private const VERIFIER = 'a-verifier-of-at-least-forty-three-characters-xx';
    private const CIMD = 'https://claude.ai/oauth/claude-code-client-metadata';
    private const CB = 'http://localhost/callback';

    /** The test app's own origin: `APP_URL` is http://localhost:8000. */
    private string $origin;

    private User $person;
    private User $other;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        $this->person = $this->admin('oauth-owner');
        $this->other = $this->admin('suspended-one');
        $this->origin = rtrim(url('/'), '/');
        $this->guard(['93.184.216.34']);
    }

    private function guard(array $addresses): void
    {
        $this->app->instance(OutboundUrlGuard::class, new OutboundUrlGuard(static fn (string $host): array => $addresses));
    }

    private function oauth(): McpOAuth
    {
        return $this->app->make(McpOAuth::class);
    }

    private function document(string $id = self::CIMD, array $over = []): array
    {
        return array_merge([
            'client_id' => $id,
            'client_name' => 'Claude Code',
            'redirect_uris' => [self::CB, 'http://127.0.0.1/callback'],
            'token_endpoint_auth_method' => 'none',
        ], $over);
    }

    private function fakeDocument(array $doc, array $headers = [], int $status = 200): void
    {
        $this->fake(json_encode($doc), $status, $headers + ['Content-Type' => 'application/json']);
    }

    /** ⚠️ A SECOND `Http::fake()` NEVER OVERRIDES THE FIRST, so each one starts a fresh factory. */
    private function fake(string $body, int $status = 200, array $headers = []): void
    {
        Http::clearResolvedInstances();
        $this->app->forgetInstance(Factory::class);
        // A closure: a stub that is one Response object has its stream spent by the first read.
        Http::fake(['*' => static fn () => Http::response($body, $status, $headers)]);
    }

    private function register(array $over = []): TestResponse
    {
        return $this->postJson('/api/oauth/register', array_merge(['redirect_uris' => [self::CB]], $over));
    }

    /** @return array<string, mixed> */
    private function flow(array $over = []): array
    {
        return array_merge([
            'client_id' => self::CIMD,
            'primary' => 'claude.ai',
            'name' => 'Claude Code',
            'redirect_uri' => self::CB,
            'challenge' => AppHandoff::challengeFor(self::VERIFIER),
            'state' => 'st',
            'resource' => null,
        ], $over);
    }

    private function token(string $code, array $over = []): TestResponse
    {
        return $this->post('/api/oauth/token', array_merge([
            'grant_type' => 'authorization_code',
            'code' => $code,
            'code_verifier' => self::VERIFIER,
            'client_id' => self::CIMD,
            'redirect_uri' => self::CB,
        ], $over), ['Accept' => 'application/json']);
    }

    private function sessionRequest(): Request
    {
        $request = Request::create('/');
        $request->setLaravelSession(new Store('t', new ArraySessionHandler(120)));

        return $request;
    }

    // ----------------------------------------------------------- documents

    public function test_the_protected_resource_document(): void
    {
        foreach (['/.well-known/oauth-protected-resource/api/mcp', '/.well-known/oauth-protected-resource'] as $path) {
            $r = $this->getJson($path)->assertOk()->assertExactJson([
                'resource' => $this->origin . '/api/mcp',
                'authorization_servers' => [$this->origin],
                'scopes_supported' => ['mcp'],
                'bearer_methods_supported' => ['header'],
                'resource_name' => 'PiJu',
            ]);

            $this->assertStringContainsString('no-store', (string) $r->headers->get('Cache-Control'));
            $this->assertSame([], $r->headers->getCookies(), 'a probe must not start a session');
        }
    }

    public function test_a_nested_path_other_than_the_mcp_endpoint_is_a_json_404(): void
    {
        $r = $this->getJson('/.well-known/oauth-protected-resource/api/user')->assertNotFound();

        $this->assertNotSame('', $r->getContent());
        $this->assertStringContainsString('no-store', (string) $r->headers->get('Cache-Control'));
    }

    public function test_the_authorization_server_document(): void
    {
        $r = $this->getJson('/.well-known/oauth-authorization-server')->assertOk()->assertExactJson([
            'issuer' => $this->origin,
            'authorization_endpoint' => $this->origin . '/login/oauth/authorize',
            'token_endpoint' => $this->origin . '/api/oauth/token',
            'registration_endpoint' => $this->origin . '/api/oauth/register',
            'response_types_supported' => ['code'],
            'grant_types_supported' => ['authorization_code'],
            'code_challenge_methods_supported' => ['S256'],
            'token_endpoint_auth_methods_supported' => ['none'],
            'scopes_supported' => ['mcp'],
            'client_id_metadata_document_supported' => true,
            'authorization_response_iss_parameter_supported' => true,
        ]);

        $this->assertStringContainsString('no-store', (string) $r->headers->get('Cache-Control'));
        $this->assertSame([], $r->headers->getCookies());
    }

    public function test_the_401_points_at_the_metadata(): void
    {
        $r = $this->postJson('/api/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'ping'])->assertUnauthorized();

        $this->assertStringContainsString(
            'resource_metadata="' . $this->origin . '/.well-known/oauth-protected-resource/api/mcp"',
            (string) $r->headers->get('WWW-Authenticate')
        );
    }

    // ---------------------------------------------------------------- CORS

    public function test_cors_on_the_four_paths_only(): void
    {
        foreach (['/.well-known/oauth-protected-resource/api/mcp', '/.well-known/oauth-protected-resource',
            '/.well-known/oauth-authorization-server', '/api/oauth/token', '/api/oauth/register'] as $path) {
            $r = $this->options($path, [], ['Origin' => 'https://inspector.example', 'Access-Control-Request-Method' => 'POST'])
                ->assertOk()->assertExactJson([]);

            $this->assertSame('*', $r->headers->get('Access-Control-Allow-Origin'));
            $this->assertFalse($r->headers->has('Access-Control-Allow-Credentials'));
            $this->assertStringContainsString('MCP-Protocol-Version', (string) $r->headers->get('Access-Control-Allow-Headers'));
        }

        $this->post('/api/oauth/token', [], ['Origin' => 'https://inspector.example', 'Accept' => 'application/json'])
            ->assertHeader('Access-Control-Allow-Origin', '*');

        $other = $this->options('/api/v1/tasks', [], ['Origin' => 'https://inspector.example', 'Access-Control-Request-Method' => 'GET']);
        $this->assertFalse($other->headers->has('Access-Control-Allow-Origin'));
    }

    // ------------------------------------------------------------ register

    public function test_register_answers_an_id_that_resolves(): void
    {
        $r = $this->register(['client_name' => 'My app'])->assertCreated();

        $this->assertSame(['authorization_code'], $r->json('grant_types'));
        $this->assertSame('none', $r->json('token_endpoint_auth_method'));
        $this->assertStringContainsString('no-store', (string) $r->headers->get('Cache-Control'));

        $client = $this->oauth()->client($r->json('client_id'));
        $this->assertSame('dcr', $client['kind']);
        $this->assertSame('My app', $client['name']);
        $this->assertSame([self::CB], $client['redirect_uris']);
    }

    public function test_the_largest_registration_fits_the_id_budget(): void
    {
        $uris = array_map(static fn (int $i): string => 'https://a.example/' . $i . str_repeat('p', 255 - 19), [1, 2, 3]);
        $this->assertSame(255, strlen($uris[0]));

        $id = $this->register(['redirect_uris' => $uris, 'client_name' => str_repeat('𝔸', 100)])
            ->assertCreated()->json('client_id');

        $this->assertLessThanOrEqual(1632, strlen($id));
        $this->assertNotNull($this->oauth()->client($id));
    }

    public function test_acceptable_redirects_register(): void
    {
        foreach (['http://127.0.0.1:33418', 'myapp.example:/cb', 'https://claude.ai/api/mcp/auth_callback', 'cursor://anysphere/oauth/callback',
            'Cursor://anysphere/cb', 'vscode://x/cb', 'vscode-insiders://x/cb', 'windsurf://x/cb', 'https://xn--bcher-kva.example/cb',
            'https://a.example/cb?client=1'] as $uri) {
            $this->register(['redirect_uris' => [$uri]])->assertCreated();
        }
    }

    /**
     * The AI apps the Security tab's connect dialog names, each with the
     * callback it registers: they must register and later redirect back.
     */
    public function test_every_ai_app_the_connect_dialog_names_registers(): void
    {
        foreach ([
            'Claude' => 'https://claude.ai/api/mcp/auth_callback',
            'Claude (claude.com)' => 'https://claude.com/api/mcp/auth_callback',
            'ChatGPT' => 'https://chatgpt.com/connector_platform_oauth_redirect',
            'ChatGPT (legacy host)' => 'https://chat.openai.com/aip/g-123/oauth/callback',
            'Le Chat' => 'https://chat.mistral.ai/connectors/oauth/callback',
            'VS Code (web)' => 'https://vscode.dev/redirect',
            'VS Code (desktop)' => 'http://127.0.0.1:33418',
            'VS Code (scheme)' => 'vscode://vscode.github-authentication/did-authenticate',
            'Cursor' => 'cursor://anysphere.cursor-retrieval/oauth/callback',
        ] as $app => $uri) {
            $id = $this->register(['redirect_uris' => [$uri], 'client_name' => $app])->assertCreated()->json('client_id');
            $client = $this->oauth()->client($id);

            $this->assertNotNull($client, "$app's registration does not resolve");
            $this->assertTrue($this->oauth()->redirectAllowed($client, $uri), "$app may not be sent back to $uri");
        }
    }

    public function test_refused_registrations(): void
    {
        foreach (['http://evil.com/cb', 'javascript:alert(1)', 'data:,x', 'file:///x', 'https://a.example/cb#f',
            'https://u:p@a.example/cb', 'https://a.example/c"b', "https://a.example/c\nb", 'myapp:', 'JavaScript:alert(1)',
            // #4: a scheme with no period that is not a listed client.
            'smb://evil.com/share', 'ms-officecmd:/x', 'search-ms:query=x', 'mailto:a@b.example', 'myapp:/cb', 'HTTPS://a.example/cb',
            // #2: printable ASCII only; an IDN must arrive as punycode.
            "https://cl\u{0430}ude.ai/cb", "https://claude.ai\u{202E}/cb", "http://localhost/cb\u{0430}",
            // #10: a registered query must not already carry an answer key.
            'https://a.example/cb?iss=https://evil', 'https://a.example/cb?code=1', 'https://a.example/cb?x=1&state=s',
            'https://a.example/cb?error=x', 'https://a.example/cb?error_description=x', 'http://localhost/cb?state=s'] as $uri) {
            $this->register(['redirect_uris' => [$uri]])->assertStatus(400)->assertJsonPath('error', 'invalid_redirect_uri');
        }

        // `TrimStrings` trims a request's edges, so whitespace is the rule's own business.
        foreach ([' https://a.example/cb', 'https://a.example/cb ', ' cursor://x/cb', "cursor://x/cb\t"] as $uri) {
            $this->assertFalse(McpOAuth::redirectValid($uri), json_encode($uri));
        }

        $this->register(['redirect_uris' => array_fill(0, 4, self::CB)])->assertStatus(400)->assertJsonPath('error', 'invalid_redirect_uri');
        $this->register(['redirect_uris' => []])->assertStatus(400);
        $this->register(['token_endpoint_auth_method' => 'tls_client_auth'])->assertStatus(400)->assertJsonPath('error', 'invalid_client_metadata');
        $this->register(['grant_types' => ['implicit']])->assertStatus(400);
    }

    public function test_the_name_is_stripped_and_a_secret_method_is_replaced(): void
    {
        $r = $this->register(['client_name' => "Evil\u{202E}gnp", 'token_endpoint_auth_method' => 'client_secret_post'])->assertCreated();

        $this->assertSame('Evilgnp', $r->json('client_name'));
        $this->assertSame('none', $r->json('token_endpoint_auth_method'));
        $this->assertSame('localhost', $this->register()->json('client_name'));
    }

    public function test_a_tampered_id_does_not_resolve(): void
    {
        $id = $this->register()->json('client_id');
        [$tag, $payload, $mac] = explode('.', $id);

        $flip = static fn (string $s): string => ($s[0] === 'A' ? 'B' : 'A') . substr($s, 1);

        $this->assertNotNull($this->oauth()->client($id));
        $this->assertNull($this->oauth()->client("$tag." . $flip($payload) . ".$mac"));
        $this->assertNull($this->oauth()->client("$tag.$payload." . $flip($mac)));
        $this->assertNull($this->oauth()->client("$tag.$payload"));

        // A re-encoded payload naming another redirect, under the old MAC.
        $forged = \App\Support\Jose::encode(json_encode(['n' => 'localhost', 'r' => ['http://localhost/evil']], JSON_UNESCAPED_SLASHES));
        $this->assertNull($this->oauth()->client("$tag.$forged.$mac"));
    }

    public function test_an_id_has_one_spelling(): void
    {
        $id = $this->register()->json('client_id');
        [$tag, $payload, $mac] = explode('.', $id);

        // 32 bytes is 43 characters: the last carries 2 unused bits.
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
        $twins = array_filter(str_split($alphabet), static fn (string $c): bool => $c !== $mac[42]
            && intdiv(strpos($alphabet, $c), 4) === intdiv(strpos($alphabet, $mac[42]), 4));

        $this->assertCount(3, $twins);
        foreach ($twins as $c) {
            $this->assertNull($this->oauth()->client("$tag.$payload." . substr($mac, 0, 42) . $c), $c);
        }

        $this->assertNull($this->oauth()->client("$tag.$payload.$mac="));
    }

    public function test_the_31st_registration_in_a_minute_is_throttled(): void
    {
        for ($i = 0; $i < 30; $i++) {
            $this->register()->assertCreated();
        }

        $this->register()->assertStatus(429);
    }

    // ---------------------------------------------------------------- CIMD

    public function test_a_valid_document_resolves(): void
    {
        $this->fakeDocument($this->document());

        $client = $this->oauth()->client(self::CIMD);

        $this->assertSame('cimd', $client['kind']);
        $this->assertSame('claude.ai', $client['host']);
        $this->assertSame('Claude Code', $client['name']);
        $this->assertTrue($this->oauth()->redirectAllowed($client, 'http://localhost:51234/callback'));
    }

    public function test_ids_refused_before_any_fetch(): void
    {
        // ⚠️ EACH DOCUMENT ECHOES ITS OWN ID, so only the pre-fetch rule can refuse it.
        foreach (['https://claude.ai/oauth/x#f', 'https://claude.ai/a/../x', 'https://claude.ai/a/./x', 'https://claude.ai',
            'https://u@claude.ai/x', 'http://claude.ai/x', 'https://claude.ai/a\\b', "https://cl\u{0430}ude.ai/oauth/x",
            ' https://claude.ai/oauth/x', 'https://claude.ai/oauth/x '] as $id) {
            $this->fakeDocument($this->document($id));
            $this->assertNull($this->oauth()->client($id), $id);
            Http::assertNothingSent();
        }
    }

    public function test_documents_that_must_not_resolve(): void
    {
        // The document names the id with its host lower-cased: the compare is exact.
        $this->fakeDocument($this->document());
        $this->assertNull($this->oauth()->client('https://CLAUDE.ai/oauth/claude-code-client-metadata'));
        Http::assertSentCount(1);

        foreach ([
            'a secret' => $this->document(self::CIMD, ['client_secret' => 's']),
            'a secret method' => $this->document(self::CIMD, ['token_endpoint_auth_method' => 'client_secret_basic']),
            'another client_id' => $this->document('https://claude.ai/other'),
            'no uris' => $this->document(self::CIMD, ['redirect_uris' => []]),
            'a bad uri' => $this->document(self::CIMD, ['redirect_uris' => ['http://evil.com/cb']]),
            'a homograph uri' => $this->document(self::CIMD, ['redirect_uris' => ["https://cl\u{0430}ude.ai/cb"]]),
        ] as $what => $doc) {
            $this->fakeDocument($doc);
            $this->assertNull($this->oauth()->client(self::CIMD), $what);
        }

        // Under the per-address limit of ten, so no refusal below is the limiter's.
        Cache::flush();

        $this->fakeDocument($this->document(), [], 404);
        $this->assertNull($this->oauth()->client(self::CIMD), '404');

        $this->fakeDocument($this->document(), [], 302);
        $this->assertNull($this->oauth()->client(self::CIMD), '302');

        $this->fake('<html>');
        $this->assertNull($this->oauth()->client(self::CIMD), 'not json');

        $json = json_encode($this->document());
        $this->fake(str_pad($json, 16385));
        $this->assertNull($this->oauth()->client(self::CIMD), '16 KB + 1');

        $this->fake(str_pad($json, 16384));
        $this->assertNotNull($this->oauth()->client(self::CIMD), 'exactly 16 KB');
        Cache::flush();

        $this->guard(['10.0.0.5']);
        $this->fakeDocument($this->document());
        $this->assertNull($this->oauth()->client(self::CIMD), 'a private address');
    }

    public function test_a_failure_is_not_cached_and_max_age_is_honoured(): void
    {
        $this->fake('nope', 500);
        $this->oauth()->client(self::CIMD);
        $this->oauth()->client(self::CIMD);
        Http::assertSentCount(2);

        $this->fakeDocument($this->document(), ['Cache-Control' => 'max-age=300']);
        $this->assertNotNull($this->oauth()->client(self::CIMD));
        $this->assertNotNull($this->oauth()->client(self::CIMD));
        Http::assertSentCount(1);

        $this->travel(301)->seconds();
        $this->assertNotNull($this->oauth()->client(self::CIMD));
        Http::assertSentCount(2);
    }

    public function test_no_store_is_not_cached(): void
    {
        $this->fakeDocument($this->document(), ['Cache-Control' => 'no-store']);
        $this->oauth()->client(self::CIMD);
        $this->oauth()->client(self::CIMD);

        Http::assertSentCount(2);
    }

    public function test_the_11th_uncached_fetch_from_one_address_is_refused_and_a_cached_one_is_not(): void
    {
        $this->fakeDocument($this->document(), ['Cache-Control' => 'max-age=300']);
        $this->assertNotNull($this->oauth()->client(self::CIMD), 'cached');

        for ($i = 2; $i <= 10; $i++) {
            $id = "https://claude.ai/c/$i";
            $this->fakeDocument($this->document($id), ['Cache-Control' => 'no-store']);
            $this->assertNotNull($this->oauth()->client($id), "fetch $i");
        }

        $this->fakeDocument($this->document('https://claude.ai/c/11'), ['Cache-Control' => 'no-store']);
        $this->assertNull($this->oauth()->client('https://claude.ai/c/11'));
        $this->assertNotNull($this->oauth()->client(self::CIMD), 'a cached document pays nothing');

        // Another address still has its own ten.
        $this->app['request']->server->set('REMOTE_ADDR', '203.0.113.9');
        $this->assertNotNull($this->oauth()->client('https://claude.ai/c/11'));
    }

    public function test_the_301st_uncached_fetch_in_a_minute_is_refused_from_any_address(): void
    {
        $this->fakeDocument($this->document(), ['Cache-Control' => 'max-age=300']);
        $this->assertNotNull($this->oauth()->client(self::CIMD), 'cached');

        RateLimiter::increment('mcp-cimd-fetch:global', 60, 299);
        $this->app['request']->server->set('REMOTE_ADDR', '203.0.113.9');

        $this->fakeDocument($this->document('https://claude.ai/c/2'), ['Cache-Control' => 'no-store']);
        $this->assertNull($this->oauth()->client('https://claude.ai/c/2'));
        $this->assertNotNull($this->oauth()->client(self::CIMD), 'a cached document pays nothing');
    }

    // ------------------------------------------------------ redirectAllowed

    public function test_redirect_matching(): void
    {
        $o = $this->oauth();
        $local = ['redirect_uris' => ['http://localhost/callback']];
        $vscode = ['redirect_uris' => ['http://127.0.0.1:33418']];
        $app = ['redirect_uris' => ['https://claude.ai/api/mcp/auth_callback']];

        $this->assertTrue($o->redirectAllowed($local, 'http://localhost/callback'));
        $this->assertTrue($o->redirectAllowed($local, 'http://localhost:8123/callback'));
        $this->assertTrue($o->redirectAllowed(['redirect_uris' => ['http://127.0.0.1/callback']], 'http://127.0.0.1:9/callback'));
        $this->assertTrue($o->redirectAllowed($vscode, 'http://127.0.0.1:5555'));
        $this->assertTrue($o->redirectAllowed($app, 'https://claude.ai/api/mcp/auth_callback'));

        $this->assertFalse($o->redirectAllowed($local, 'http://127.0.0.1/callback'), 'localhost is not 127.0.0.1');
        $this->assertFalse($o->redirectAllowed($local, 'http://localhost:1@evil.com/callback'));
        $this->assertFalse($o->redirectAllowed($local, 'http://localhost:1\\@evil.com/'));
        $this->assertFalse($o->redirectAllowed($local, 'http://localhost:0/callback'));
        $this->assertFalse($o->redirectAllowed($local, 'http://localhost:65536/callback'));
        $this->assertFalse($o->redirectAllowed($local, 'http://localhost/other'));
        $this->assertFalse($o->redirectAllowed($app, 'https://claude.ai/api/mcp/auth_callback/x'));
        $this->assertFalse($o->redirectAllowed($app, 'https://claude.ai/api/mcp/auth_callback?x=1'));
    }

    // ------------------------------------------------------- session flows

    public function test_parked_flows(): void
    {
        $r = $this->sessionRequest();

        $ids = [];
        for ($i = 1; $i <= 6; $i++) {
            $ids[] = McpOAuth::remember($r, $this->flow(['state' => "s$i"]));
        }

        $this->assertCount(6, array_unique($ids));
        $this->assertMatchesRegularExpression('/^[A-Za-z0-9]{32}$/', $ids[0]);
        $this->assertNull(McpOAuth::held($r, $ids[0]), 'the sixth dropped the oldest');
        $this->assertSame('s2', McpOAuth::held($r, $ids[1])['state']);

        McpOAuth::forget($r, $ids[2]);
        $this->assertNull(McpOAuth::held($r, $ids[2]));
        $this->assertNotNull(McpOAuth::held($r, $ids[3]));

        $this->assertNull(McpOAuth::held($r, 'unknown'));
        $this->assertNull(McpOAuth::held($r, null));
        $this->assertSame($this->origin . '/login/oauth/confirm?flow=' . $ids[5], McpOAuth::pendingUrl($r));

        $this->travel(901)->seconds();
        $this->assertNull(McpOAuth::held($r, $ids[3]));
        $this->assertNull(McpOAuth::pendingUrl($r));
    }

    // -------------------------------------------------------- names

    public function test_primary_and_token_names(): void
    {
        $cimd = ['kind' => 'cimd', 'host' => 'claude.ai'];

        $this->assertSame('claude.ai', McpOAuth::primary($cimd, 'http://localhost/callback'));
        $this->assertSame('vscode.dev', McpOAuth::primary(['kind' => 'dcr'], 'https://vscode.dev/redirect'));
        $this->assertSame('cursor://', McpOAuth::primary(['kind' => 'dcr'], 'cursor://anysphere/cb'));
        $this->assertSame('xn--bcher-kva.example', McpOAuth::primary(['kind' => 'dcr'], 'https://xn--bcher-kva.example/cb'));

        $date = now()->format('Y-m-d');
        $this->assertSame("claude.ai · Claude Code, $date", McpOAuth::tokenName('claude.ai', 'Claude Code'));
        $this->assertSame("claude.ai, $date", McpOAuth::tokenName('claude.ai', 'claude.ai'));
        $this->assertSame("claude.ai · Claude, $date", McpOAuth::tokenName('claude.ai', "Cla\u{202E}ude"));
        $this->assertLessThanOrEqual(100, mb_strlen(McpOAuth::tokenName('claude.ai', str_repeat('n', 300))));
    }

    // --------------------------------------------------------------- token

    public function test_a_code_trades_for_a_90_day_mcp_token(): void
    {
        $code = $this->oauth()->issueCode($this->person->id, $this->flow());

        $r = $this->token($code)->assertOk();

        $this->assertSame('Bearer', $r->json('token_type'));
        $this->assertSame(7776000, $r->json('expires_in'));
        $this->assertSame('mcp', $r->json('scope'));
        $this->assertArrayNotHasKey('refresh_token', $r->json());
        $this->assertStringContainsString('no-store', (string) $r->headers->get('Cache-Control'));

        $row = PersonalAccessToken::findToken($r->json('access_token'));
        $this->assertSame(['mcp'], $row->abilities);
        $this->assertSame(McpOAuth::tokenName('claude.ai', 'Claude Code'), $row->name);
        $this->assertEqualsWithDelta(now()->addDays(90)->timestamp, $row->expires_at->timestamp, 5);
        $this->assertSame(1, PersonalAccessToken::count());

        $rpc = fn () => $this->postJson('/api/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'ping'],
            ['Authorization' => 'Bearer ' . $r->json('access_token')]);

        $this->app['auth']->forgetGuards();
        $rpc()->assertOk();

        $this->travel(91)->days();
        $this->app['auth']->forgetGuards();
        $rpc()->assertUnauthorized();
    }

    public function test_every_failure_is_one_identical_invalid_grant(): void
    {
        $o = $this->oauth();
        $fail = fn (TestResponse $r): string => $r->assertStatus(400)->assertExactJson(['error' => 'invalid_grant'])->getContent();

        $bodies = [];
        $bodies[] = $fail($this->token($o->issueCode($this->person->id, $this->flow()), ['code_verifier' => str_repeat('b', 64)]));
        $bodies[] = $fail($this->token($o->issueCode($this->person->id, $this->flow()), ['client_id' => 'https://claude.ai/other']));
        $bodies[] = $fail($this->token($o->issueCode($this->person->id, $this->flow()), ['redirect_uri' => 'http://localhost/other']));
        $bodies[] = $fail($this->token($o->issueCode($this->person->id, $this->flow()), ['resource' => $this->origin . '/api/mcp']));
        $bodies[] = $fail($this->token($o->issueCode($this->person->id, $this->flow(['resource' => $this->origin . '/api/mcp'])), ['resource' => $this->origin]));
        $bodies[] = $fail($this->token($o->issueCode($this->person->id, $this->flow()), ['resource' => $this->origin . '/api/user']));
        $bodies[] = $fail($this->token(str_repeat('z', 64)));

        $reused = $o->issueCode($this->person->id, $this->flow());
        $this->token($reused)->assertOk();
        $bodies[] = $fail($this->token($reused));

        $expired = $o->issueCode($this->person->id, $this->flow());
        $this->travel(301)->seconds();
        $bodies[] = $fail($this->token($expired));
        $this->travelBack();

        $gone = $this->other;
        $suspended = $o->issueCode($gone->id, $this->flow());
        $gone->forceFill(['is_active' => false])->save();
        $bodies[] = $fail($this->token($suspended));

        $this->assertCount(1, array_unique($bodies));
        $this->assertSame(1, PersonalAccessToken::count(), 'only the one good redemption minted');
    }

    public function test_a_code_already_marked_spent_does_not_redeem(): void
    {
        $code = $this->oauth()->issueCode($this->person->id, $this->flow());
        Cache::put('mcp-oauth-spent:' . $code, 1, 300);

        $this->assertNull($this->oauth()->redeem($code, self::VERIFIER, self::CIMD, self::CB, null));
    }

    public function test_a_wrong_verifier_spends_the_code(): void
    {
        $code = $this->oauth()->issueCode($this->person->id, $this->flow());

        $this->token($code, ['code_verifier' => str_repeat('b', 64)])->assertStatus(400);
        $this->token($code)->assertStatus(400);
    }

    public function test_resource_case_and_trailing_slash_are_accepted(): void
    {
        $o = $this->oauth();

        $this->token($o->issueCode($this->person->id, $this->flow(['resource' => $this->origin . '/api/mcp'])), ['resource' => strtoupper($this->origin) . '/api/mcp/'])
            ->assertOk();
        $this->assertTrue($o->resourceAccepted($this->origin . '/'));
        $this->assertTrue($o->resourceAccepted(null));
        $this->assertFalse($o->resourceAccepted($this->origin . '/api/MCP'));
        $this->assertFalse($o->resourceAccepted($this->origin . '/api/mcp?x=1'));
    }

    public function test_the_token_request_shape(): void
    {
        $code = $this->oauth()->issueCode($this->person->id, $this->flow());

        $this->postJson('/api/oauth/token', ['grant_type' => 'authorization_code', 'code' => $code])
            ->assertStatus(400)->assertJsonPath('error', 'invalid_request');
        $this->postJson('/api/oauth/token', ['grant_type' => 'authorization_code', 'code' => ['x'], 'code_verifier' => 'v', 'client_id' => 'c', 'redirect_uri' => 'r'])
            ->assertStatus(400)->assertJsonPath('error', 'invalid_request');
        $this->postJson('/api/oauth/token', ['grant_type' => 'password', 'code' => $code, 'code_verifier' => 'v', 'client_id' => 'c', 'redirect_uri' => 'r'])
            ->assertStatus(400)->assertJsonPath('error', 'unsupported_grant_type');

        // None of those spent it.
        $this->token($code)->assertOk();
    }

    public function test_at_the_token_limit_the_exchange_is_invalid_grant(): void
    {
        $tokens = app(DeviceTokens::class);
        for ($i = 0; $i < DeviceTokens::LIMIT; $i++) {
            $tokens->mint($this->person, "t$i", [DeviceTokens::MCP]);
        }

        $this->assertFalse($tokens->hasRoom($this->person));

        $this->token($this->oauth()->issueCode($this->person->id, $this->flow()))
            ->assertStatus(400)->assertExactJson(['error' => 'invalid_grant']);
    }

    public function test_has_room_ignores_an_expired_row(): void
    {
        $tokens = app(DeviceTokens::class);
        for ($i = 0; $i < DeviceTokens::LIMIT; $i++) {
            $tokens->mint($this->person, "t$i", [DeviceTokens::MCP], now()->addDay());
        }

        $this->assertFalse($tokens->hasRoom($this->person));

        $this->travel(2)->days();

        $this->assertTrue($tokens->hasRoom($this->person));
    }

    public function test_the_two_code_kinds_do_not_cross(): void
    {
        $phone = str_repeat('P', 64);
        Cache::put('app-handoff:' . $phone, ['user_id' => $this->person->id, 'challenge' => AppHandoff::challengeFor(self::VERIFIER)], 300);

        $this->token($phone)->assertStatus(400)->assertExactJson(['error' => 'invalid_grant']);
        $this->assertSame(0, PersonalAccessToken::count());

        $code = $this->oauth()->issueCode($this->person->id, $this->flow());
        $this->postJson('/api/v1/tokens/exchange', ['code' => $code, 'code_verifier' => self::VERIFIER, 'device_name' => 'Phone'])
            ->assertStatus(401);
        $this->assertSame(0, PersonalAccessToken::count());
    }
}
