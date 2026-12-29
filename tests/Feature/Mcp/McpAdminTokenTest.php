<?php

namespace Tests\Feature\Mcp;

use App\Models\User;
use App\Services\Api\CommandFailed;
use App\Services\Api\DeviceTokens;
use App\Services\Links\OutboundUrlGuard;
use App\Services\Mcp\McpOAuth;
use App\Services\SystemAudit;
use App\Support\AppHandoff;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\PersonalAccessToken;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The `mcp:admin` ability — `dev-docs/2026-10-03-mcp-system-tools.md` S4, §3 P1.
 *
 * @package Tests\Feature\Mcp
 */
final class McpAdminTokenTest extends TestCase
{
    use BuildsTaskSchema;

    private User $plain;
    private User $super;

    protected function setUp(): void
    {
        parent::setUp();

        $this->buildSchema();
        $this->plain = $this->admin('plain');
        $this->super = $this->admin('super');
        $this->super->forceFill(['is_superadmin' => true])->save();
    }

    private function mint(User $user, array $abilities, $expires = null)
    {
        return app(DeviceTokens::class)->mint($user, 'Agent', $abilities, $expires);
    }

    public function test_the_ability_alone_or_mixed_with_a_device_ability_is_refused(): void
    {
        foreach ([[DeviceTokens::MCP_ADMIN], [DeviceTokens::MCP_ADMIN, DeviceTokens::WRITE]] as $set) {
            try {
                $this->mint($this->super, $set);
                $this->fail('minted ' . implode(',', $set));
            } catch (CommandFailed $e) {
                $this->assertSame('device_unknown_ability', $e->code);
            }
        }

        $this->assertSame(0, PersonalAccessToken::count());
    }

    public function test_a_non_superadmin_is_refused(): void
    {
        $this->expectException(CommandFailed::class);
        $this->expectExceptionMessage(__('api.device_admin_needs_superadmin'));

        $this->mint($this->plain, [DeviceTokens::MCP, DeviceTokens::MCP_ADMIN]);
    }

    public function test_a_superadmin_gets_the_normalised_set(): void
    {
        $t = $this->mint($this->super, [DeviceTokens::MCP_ADMIN, DeviceTokens::MCP]);

        $this->assertSame(['mcp', 'mcp:admin'], $t->accessToken->abilities);
        $this->assertSame('agent_admin', DeviceTokens::kind($t->accessToken->abilities));
        $this->assertSame(__('security.paired_agent_admin'), DeviceTokens::describe($t->accessToken->abilities));
    }

    public function test_a_repeated_ability_is_refused_not_stored(): void
    {
        foreach ([[DeviceTokens::MCP, DeviceTokens::MCP], [DeviceTokens::MCP_ADMIN, DeviceTokens::MCP, DeviceTokens::MCP]] as $set) {
            try {
                $this->mint($this->super, $set);
                $this->fail('minted ' . implode(',', $set));
            } catch (CommandFailed $e) {
                $this->assertSame('device_unknown_ability', $e->code);
            }
        }

        $this->assertSame(0, PersonalAccessToken::count());
        // A phone's own set still mints.
        $this->assertSame(DeviceTokens::ABILITIES, $this->mint($this->plain, DeviceTokens::ABILITIES)->accessToken->abilities);
    }

    public function test_minting_it_is_audited_with_the_id_and_expiry_and_a_plain_agent_is_not(): void
    {
        $this->mint($this->plain, [DeviceTokens::MCP]);
        $this->assertSame(0, DB::table('system_audit')->count());

        $t = $this->mint($this->super, [DeviceTokens::MCP, DeviceTokens::MCP_ADMIN]);
        $row = DB::table('system_audit')->where('action', SystemAudit::TOKEN_ADMIN_MINTED)->sole();

        $this->assertSame('user', $row->subject_type);
        $this->assertSame((int) $this->super->id, (int) $row->subject_user_id);
        $details = json_decode($row->details, true);
        $this->assertSame(['token_id', 'expires_at'], array_keys($details));
        $this->assertSame((int) $t->accessToken->id, $details['token_id']);
        $this->assertSame($t->accessToken->expires_at->toIso8601String(), $details['expires_at']);

        // A refusal writes no row.
        try {
            $this->mint($this->plain, [DeviceTokens::MCP, DeviceTokens::MCP_ADMIN]);
        } catch (CommandFailed) {
        }
        $this->assertSame(1, DB::table('system_audit')->count());
    }

    public function test_expiry_is_always_thirty_days(): void
    {
        foreach ([null, now()->addDays(365), now()->addDays(5)] as $asked) {
            $t = $this->mint($this->super, [DeviceTokens::MCP, DeviceTokens::MCP_ADMIN], $asked);
            $this->assertEqualsWithDelta(now()->addDays(30)->timestamp, $t->accessToken->expires_at->timestamp, 5);
        }
    }

    public function test_plain_agent_tokens_are_unchanged(): void
    {
        $t = $this->mint($this->plain, [DeviceTokens::MCP]);
        $this->assertSame(['mcp'], $t->accessToken->abilities);
        $this->assertNull($t->accessToken->expires_at);
        $this->assertSame('agent', DeviceTokens::kind(['mcp']));
        $this->assertSame('write', DeviceTokens::kind(DeviceTokens::ABILITIES));
        $this->assertSame('read', DeviceTokens::kind([DeviceTokens::READ]));
    }

    public function test_oauth_never_mints_it(): void
    {
        $this->app->instance(OutboundUrlGuard::class, new OutboundUrlGuard(static fn (string $host): array => ['93.184.216.34']));
        $verifier = 'a-verifier-of-at-least-forty-three-characters-xx';
        $code = $this->app->make(McpOAuth::class)->issueCode($this->super->id, [
            'client_id' => 'https://claude.ai/oauth/claude-code-client-metadata',
            'primary' => 'claude.ai',
            'name' => 'Claude Code',
            'redirect_uri' => 'http://localhost/callback',
            'challenge' => AppHandoff::challengeFor($verifier),
            'state' => 'st',
            'resource' => null,
            'scope' => 'mcp mcp:admin',
        ]);

        $r = $this->post('/api/oauth/token', [
            'grant_type' => 'authorization_code',
            'code' => $code,
            'code_verifier' => $verifier,
            'client_id' => 'https://claude.ai/oauth/claude-code-client-metadata',
            'redirect_uri' => 'http://localhost/callback',
        ], ['Accept' => 'application/json'])->assertOk();

        $this->assertSame(['mcp'], PersonalAccessToken::findToken($r->json('access_token'))->abilities);
    }
}
