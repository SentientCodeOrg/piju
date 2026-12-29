<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

class PaneHandoffTest extends TestCase
{
    use BuildsTaskSchema;

    /**
     * ⚠️ THE PANE'S ROUTES ARE OFF BY DEFAULT, AND THEY REGISTER AT BOOT.
     * `config/piju.php`'s `pane_enabled` decides whether `POST
     * /api/v1/pane/handoff` and `GET /pane/redeem` exist at all, and route
     * files run while the application boots — so setting the config inside a
     * test is already too late. The value has to be in the environment before
     * `parent::setUp()`, and in all three places `Illuminate\Support\Env`
     * reads: $_ENV, $_SERVER and the putenv adapter (see
     * `Tests\Unit\ReverbPublishTargetTest` for what happens when only one is
     * set and a worker process is shared).
     */
    protected function setUp(): void
    {
        $_ENV['PIJU_PANE_ENABLED'] = 'true';
        $_SERVER['PIJU_PANE_ENABLED'] = 'true';
        putenv('PIJU_PANE_ENABLED=true');

        parent::setUp();
    }

    protected function tearDown(): void
    {
        parent::tearDown();

        unset($_ENV['PIJU_PANE_ENABLED'], $_SERVER['PIJU_PANE_ENABLED']);
        putenv('PIJU_PANE_ENABLED');
    }

    private function createUserWithToken(string $name, array $abilities = [DeviceTokens::WRITE]): array
    {
        $user = $this->admin($name);
        $token = $user->createToken('desktop', $abilities);

        return [$user, $token];
    }

    public function test_handoff_is_refused_for_read_only_token(): void
    {
        [$user, $token] = $this->createUserWithToken('pane_read', [DeviceTokens::READ]);

        $response = $this->withHeader('Authorization', 'Bearer ' . $token->plainTextToken)
            ->postJson('/api/v1/pane/handoff', ['destination' => '/activity']);

        $response->assertForbidden();
    }

    public function test_handoff_can_be_minted_with_write_token(): void
    {
        [$user, $token] = $this->createUserWithToken('pane_write', [DeviceTokens::WRITE]);

        $response = $this->withHeader('Authorization', 'Bearer ' . $token->plainTextToken)
            ->postJson('/api/v1/pane/handoff', ['destination' => '/activity']);

        $response->assertOk();
        $response->assertJsonStructure(['success', 'code', 'url']);
        $this->assertTrue($response->json('success'));

        $this->assertDatabaseHas('pane_handoffs', [
            'code' => $response->json('code'),
            'user_id' => $user->id,
            'device_token_id' => $token->accessToken->id,
            'destination' => '/activity',
        ]);
    }

    public function test_handoff_is_spendable_once(): void
    {
        [$user, $token] = $this->createUserWithToken('pane_spend', [DeviceTokens::WRITE]);

        $mint = $this->withHeader('Authorization', 'Bearer ' . $token->plainTextToken)
            ->postJson('/api/v1/pane/handoff', ['destination' => '/activity']);
        $mint->assertOk();

        $code = $mint->json('code');

        // First redemption succeeds and sets session
        $first = $this->get('/pane/redeem?code=' . $code);
        $first->assertRedirect('/activity');
        $first->assertSessionHas('pane_session', true);
        $first->assertSessionHas('pane_device_token_id', $token->accessToken->id);
        $this->assertAuthenticatedAs($user);

        // Second redemption with the same code is refused
        $second = $this->get('/pane/redeem?code=' . $code);
        $second->assertForbidden();
    }

    public function test_handoff_expires_after_one_minute(): void
    {
        [$user, $token] = $this->createUserWithToken('pane_expire', [DeviceTokens::WRITE]);

        $code = bin2hex(random_bytes(32));
        DB::table('pane_handoffs')->insert([
            'code' => $code,
            'user_id' => $user->id,
            'device_token_id' => $token->accessToken->id,
            'destination' => '/activity',
            'expires_at' => now()->subSecond(),
            'created_at' => now()->subMinutes(2),
        ]);

        $response = $this->get('/pane/redeem?code=' . $code);
        $response->assertForbidden();
    }

    public function test_pane_marked_session_is_refused_on_sensitive_routes(): void
    {
        [$user, $token] = $this->createUserWithToken('pane_sensitive', [DeviceTokens::WRITE]);

        $sessionData = [
            'pane_session' => true,
            'pane_device_token_id' => $token->accessToken->id,
        ];

        // Refused on /system
        $this->actingAs($user)
            ->withSession($sessionData)
            ->get('/system')
            ->assertForbidden();

        // Refused on /account/security
        $this->actingAs($user)
            ->withSession($sessionData)
            ->get('/account/security')
            ->assertForbidden();

        // Refused on /account/profile/password
        $this->actingAs($user)
            ->withSession($sessionData)
            ->post('/account/profile/password', [])
            ->assertForbidden();

        // Refused on /account/delete
        $this->actingAs($user)
            ->withSession($sessionData)
            ->post('/account/delete', [])
            ->assertForbidden();
    }

    public function test_pane_marked_session_is_refused_everywhere_once_device_token_is_deleted(): void
    {
        [$user, $token] = $this->createUserWithToken('pane_token_del', [DeviceTokens::WRITE]);

        $sessionData = [
            'pane_session' => true,
            'pane_device_token_id' => $token->accessToken->id,
        ];

        // Accessing /activity while token exists is allowed (or redirects/ok, not 403)
        $response = $this->actingAs($user)
            ->withSession($sessionData)
            ->get('/activity');

        $this->assertNotSame(403, $response->getStatusCode());

        // Delete the token (simulate revocation)
        $token->accessToken->delete();

        // Accessing /activity after token deletion is refused 403
        $refused = $this->actingAs($user)
            ->withSession($sessionData)
            ->get('/activity');

        $refused->assertForbidden();
    }
}
