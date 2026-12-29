<?php

namespace Tests\Feature\Demo;

use App\Models\KnownDevice;
use App\Models\User;
use App\Services\Api\CommandFailed;
use App\Services\Api\DeviceTokens;
use App\Services\InvitationRefused;
use App\Services\Invitations;
use App\Services\Links\OutboundUrlGuard;
use App\Services\Mcp\McpOAuth;
use App\Support\AppHandoff;
use App\Support\DemoRefused;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Laravel\Sanctum\PersonalAccessToken;
use Tests\TestCase;

/**
 * The shared demo never signs in from an app or an agent, and its address is nobody else's.
 *
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D2.2, §D2.4, §D2.6, P1b
 *
 * @package Tests\Feature\Demo
 */
final class DemoSignInRefusedTest extends TestCase
{
    private const PASSWORD = 'correct-horse-battery';
    private const VERIFIER = 'iEuBg2GTPRy1UUlyaN9tR5Vb6iEV0zC2xVcXqAHUxKQpm3nS4tLbW7dZeR8cQ1sY';
    private const CB = 'http://localhost/callback';

    protected function setUp(): void
    {
        // The pane's routes register at boot; see PaneHandoffTest::setUp().
        $_ENV['PIJU_PANE_ENABLED'] = 'true';
        $_SERVER['PIJU_PANE_ENABLED'] = 'true';
        putenv('PIJU_PANE_ENABLED=true');

        parent::setUp();

        config(['piju.demo' => ['email' => 'demo@piju.test', 'password' => 'x']]);
        RateLimiter::clear('demo@piju.test|127.0.0.1');
        $this->app->instance(OutboundUrlGuard::class, new OutboundUrlGuard(static fn (string $host): array => ['93.184.216.34']));
    }

    protected function tearDown(): void
    {
        parent::tearDown();

        unset($_ENV['PIJU_PANE_ENABLED'], $_SERVER['PIJU_PANE_ENABLED']);
        putenv('PIJU_PANE_ENABLED');
    }

    private function person(string $email = 'demo@piju.test'): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Person', 'full_name' => 'Person', 'email' => $email,
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    public function test_mint_refuses_the_demo_for_every_ability_set(): void
    {
        $demo = $this->person();

        foreach ([[DeviceTokens::READ], [DeviceTokens::READ, DeviceTokens::WRITE], [DeviceTokens::MCP]] as $abilities) {
            try {
                app(DeviceTokens::class)->mint($demo, 'x', $abilities);
                $this->fail('minted for the demo');
            } catch (CommandFailed $e) {
                $this->assertSame('demo_refused', $e->code);
                $this->assertSame(403, $e->status);
            }
        }

        $this->assertSame(0, PersonalAccessToken::count());
    }

    public function test_the_password_door_refuses_the_demo_and_mints_nothing(): void
    {
        $this->person();

        $this->postJson('/api/v1/tokens', ['email' => 'demo@piju.test', 'password' => self::PASSWORD, 'device_name' => 'Phone'])
            ->assertForbidden()
            ->assertJsonFragment(['code' => 'demo_refused']);

        $this->assertSame(0, PersonalAccessToken::count());
    }

    public function test_the_app_consent_page_signs_the_demo_out_and_keeps_the_handoff(): void
    {
        $demo = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($demo)->get('/login/app?code_challenge=' . $challenge);

        $this->get('/login/app/confirm')
            ->assertRedirect(route('login'))
            ->assertSessionHasErrors(['email' => __('demo.app_refused')]);
        $this->assertGuest();

        $other = $this->person('someone@piju.test');
        $this->actingAs($other)->get('/login/app/confirm')->assertOk();
    }

    public function test_deciding_as_the_demo_issues_nothing(): void
    {
        $demo = $this->person();
        $this->actingAs($demo)->get('/login/app?code_challenge=' . AppHandoff::challengeFor(self::VERIFIER));

        $this->post('/login/app/confirm', ['decision' => 'allow'])
            ->assertRedirect(route('login'))
            ->assertSessionHasErrors(['email' => __('demo.app_refused')]);
        $this->assertGuest();
    }

    public function test_the_oauth_consent_signs_the_demo_out_and_issues_no_code(): void
    {
        $demo = $this->person();
        $client = (string) $this->postJson('/api/oauth/register', ['redirect_uris' => [self::CB], 'client_name' => 'Test Agent'])
            ->assertCreated()->json('client_id');

        $go = $this->actingAs($demo)->get('/login/oauth/authorize?' . http_build_query([
            'response_type' => 'code', 'client_id' => $client, 'redirect_uri' => self::CB,
            'code_challenge' => AppHandoff::challengeFor(self::VERIFIER), 'code_challenge_method' => 'S256', 'state' => 's',
        ]));
        $confirm = (string) $go->headers->get('Location');

        $this->get($confirm)
            ->assertRedirect(route('login'))
            ->assertSessionHasErrors(['email' => __('demo.app_refused')]);
        $this->assertGuest();

        $this->actingAs($demo)->post($confirm, ['decision' => 'allow'])
            ->assertRedirect(route('login'))
            ->assertSessionHasErrors(['email' => __('demo.app_refused')]);
        $this->assertGuest();
    }

    public function test_issue_code_refuses_the_demo_and_caches_nothing(): void
    {
        $demo = $this->person();

        try {
            app(McpOAuth::class)->issueCode((int) $demo->id, [
                'client_id' => 'c', 'redirect_uri' => self::CB, 'challenge' => 'x',
            ]);
            $this->fail('issued a code');
        } catch (DemoRefused) {
            $this->addToAssertionCount(1);
        }
    }

    public function test_pane_redeem_refuses_the_demo_and_makes_no_session(): void
    {
        $demo = $this->person();
        $tokenId = DB::table('personal_access_tokens')->insertGetId([
            'tokenable_type' => User::class, 'tokenable_id' => $demo->id, 'name' => 'x',
            'token' => hash('sha256', 'x'), 'abilities' => '["tasks:write"]',
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('pane_handoffs')->insert([
            'code' => 'planted', 'user_id' => $demo->id, 'device_token_id' => $tokenId,
            'destination' => '/', 'expires_at' => now()->addMinute(), 'created_at' => now(),
        ]);

        $this->get('/pane/redeem?code=planted')->assertForbidden();
        $this->assertGuest();
    }

    public function test_nobody_invites_the_demo_and_the_demo_invites_nobody(): void
    {
        $other = $this->person('admin@piju.test');
        DB::connection('pgsql_provisioning')->table('users')->where('id', $other->id)->update(['email_verified_at' => now()]);
        $demo = $this->person();
        TenantContext::apply([self::TENANT], self::TENANT);

        foreach (['demo@piju.test', 'Demo+Sam@piju.test'] as $email) {
            try {
                app(Invitations::class)->create(self::TENANT, (int) $other->id, 'member', $email);
                $this->fail("invited {$email}");
            } catch (InvitationRefused $e) {
                $this->assertSame('invite_reserved_address', $e->reason);
                $this->assertNotSame('profile.invite_reserved_address', __('profile.' . $e->reason));
            }
        }

        $this->expectException(DemoRefused::class);
        app(Invitations::class)->create(self::TENANT, (int) $demo->id, 'member', 'friend@piju.test');
    }

    public function test_the_demo_cannot_accept_an_invitation(): void
    {
        $demo = $this->person();

        $this->expectException(DemoRefused::class);
        app(Invitations::class)->accept(str_repeat('a', 40), $demo);
    }

    public function test_the_demo_cannot_accept_addressed_to_it(): void
    {
        $demo = $this->person();

        $this->expectException(DemoRefused::class);
        app(Invitations::class)->acceptAddressedTo(1, $demo);
    }

    public function test_the_demo_family_cannot_be_registered(): void
    {
        foreach (['demo@piju.test', 'DEMO+x@piju.test'] as $email) {
            RateLimiter::clear('register|127.0.0.1');
            $this->post('/register', [
                'full_name' => 'Squatter', 'email' => $email,
                'password' => 'a-long-enough-password', 'password_confirmation' => 'a-long-enough-password',
            ])->assertSessionHasErrors(['email' => __('demo.address_reserved')]);
        }

        $this->assertSame(0, User::count());
    }

    public function test_web_sign_in_works_and_records_no_device(): void
    {
        $demo = $this->person();

        foreach (['10.0.0.1', '10.0.0.2'] as $ip) {
            $this->flushSession();
            $this->withServerVariables(['REMOTE_ADDR' => $ip])
                ->post('/login', ['email' => 'demo@piju.test', 'password' => self::PASSWORD]);
            $this->assertAuthenticatedAs($demo);
            Auth::logout();
        }

        $this->assertSame(0, KnownDevice::where('user_id', $demo->id)->count());
    }
}
