<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * Signing a device out from the device itself.
 *
 * ⚠️ THIS DID NOT EXIST UNTIL 2026-09-06, AND ITS ABSENCE WAS THE LAST OPEN
 * ITEM ON `dev-docs/2026-09-06-pijuapp-email-confirmation.md`'s §11. A device
 * token never expires — `DeviceTokens::mint()` accepts that trade explicitly
 * on the grounds that revocation works — and revocation worked from the web's
 * security tab and nowhere else. An app could forget its token locally, which
 * leaves the row alive and readable by anybody who copied the value off the
 * device. "Sign out" that only forgets is not sign-out.
 *
 * ⚠️ AND THE ROUTES ARE UNDER `/v1/devices/`, WHICH IS A HOST DECISION RATHER
 * THAN A NAMING ONE. `config('piju.auth_paths')` carries `api/v1/tokens` as a
 * whole segment, so a `/v1/tokens/current` would have been redirected to the
 * sign-in host — and every common mobile client strips `Authorization` across
 * an origin, so the DELETE would arrive as a guest. `test_the_revoke_routes_
 * stay_on_the_application_host` is what keeps that from coming back.
 *
 * @package Tests\Feature
 */
class ApiDeviceRevokeTest extends TestCase
{
    // ⚠️ `TENANT` IS PUBLIC ON `Tests\TestCase`, so a private one here is a
    // fatal at load time rather than a failing test — the workspace every
    // fixture in this suite is a member of.
    private const PASSWORD = 'a-long-enough-password';

    public function test_a_device_signs_itself_out_and_the_token_stops_working(): void
    {
        $user = $this->person();
        $token = $user->createToken('phone', [DeviceTokens::READ])->plainTextToken;

        $this->withHeaders(['Authorization' => 'Bearer ' . $token])
            ->deleteJson('/api/v1/devices/current')
            ->assertOk()
            ->assertJson(['success' => true, 'revoked' => 1]);

        $this->assertSame(0, $user->tokens()->count(), 'the row is gone, not merely forgotten by the client');

        // ⚠️ `forgetGuards()` BETWEEN THE TWO REQUESTS, AND WITHOUT IT THIS
        // TEST LIES. Sanctum's `RequestGuard` caches the first user it
        // resolves for the life of the process, so a second request in the
        // same test keeps answering as the person whose token was just
        // deleted — 200, from a credential that no longer exists. The
        // application is fine; the harness is what remembers.
        $this->app['auth']->forgetGuards();

        // ⚠️ THE SECOND HALF OF "SIGNED OUT": the value that was working one
        // request ago opens nothing now. A revoke that deleted a row while the
        // token kept authenticating would pass every assertion above.
        $this->withHeaders(['Authorization' => 'Bearer ' . $token])
            ->getJson('/api/v1/profile')
            ->assertUnauthorized();
    }

    public function test_a_read_only_token_may_sign_itself_out(): void
    {
        $user = $this->person();
        $token = $user->createToken('phone', [DeviceTokens::READ])->plainTextToken;

        // ⚠️ NO `ability:` GATE ON THESE ROUTES, AND THIS IS THE TEST THAT SAYS
        // SO. `tasks:read` scopes what a token may do to TASKS; a read-only
        // device that cannot sign itself out is the same standing credential
        // with a smaller blast radius.
        $this->withHeaders(['Authorization' => 'Bearer ' . $token])
            ->deleteJson('/api/v1/devices/current')
            ->assertOk();
    }

    public function test_the_other_devices_go_and_this_one_stays(): void
    {
        $user = $this->person();

        // ⚠️ BOTH ABILITIES ON THE KEEPER, because this test reads the profile
        // through it afterwards and `GET /v1/profile` carries `ability:tasks:read`.
        // A write-only token answers 403 there — which is Sanctum's ability
        // gate doing its job, and has nothing to say about revocation.
        $keep = $user->createToken('this phone', DeviceTokens::ABILITIES)->plainTextToken;
        $lost = $user->createToken('lost phone', DeviceTokens::ABILITIES)->plainTextToken;
        $user->createToken('old tablet', [DeviceTokens::READ]);

        $this->withHeaders(['Authorization' => 'Bearer ' . $keep])
            ->deleteJson('/api/v1/devices/others')
            ->assertOk()
            ->assertJson(['success' => true, 'revoked' => 2]);

        $this->assertSame(1, $user->tokens()->count());

        $this->withHeaders(['Authorization' => 'Bearer ' . $keep])->getJson('/api/v1/profile')->assertOk();

        $this->app['auth']->forgetGuards();

        $this->withHeaders(['Authorization' => 'Bearer ' . $lost])->getJson('/api/v1/profile')->assertUnauthorized();
    }

    /**
     * ⚠️ THE WALL MUST NOT TRAP A DEVICE. Being unable to prove an address is a
     * reason to stop somebody USING the product; it is not a reason to stop a
     * phone leaving — the web wall opens `/account/security` for the same
     * reason. This is the test that fails if the two entries ever fall off
     * `RequireConfirmedEmailForApi::ALLOWED`.
     */
    public function test_a_walled_device_can_still_sign_itself_out(): void
    {
        $user = $this->person(['created_at' => now()->subDays(30)]);
        $token = $user->createToken('phone', [DeviceTokens::WRITE])->plainTextToken;

        // The wall is up: anything that is not the way out answers 403.
        $this->withHeaders(['Authorization' => 'Bearer ' . $token])
            ->getJson('/api/v1/workspaces')
            ->assertStatus(403)
            ->assertJsonPath('error.code', 'email_unconfirmed');

        $this->withHeaders(['Authorization' => 'Bearer ' . $token])
            ->deleteJson('/api/v1/devices/current')
            ->assertOk();

        $this->assertSame(0, $user->tokens()->count());
    }

    public function test_a_walled_device_can_throw_off_the_others(): void
    {
        $user = $this->person(['created_at' => now()->subDays(30)]);
        $keep = $user->createToken('this phone', DeviceTokens::ABILITIES)->plainTextToken;
        $user->createToken('lost phone', DeviceTokens::ABILITIES);

        $this->withHeaders(['Authorization' => 'Bearer ' . $keep])
            ->deleteJson('/api/v1/devices/others')
            ->assertOk()
            ->assertJson(['revoked' => 1]);
    }

    public function test_a_guest_is_refused_rather_than_told_anything(): void
    {
        $this->deleteJson('/api/v1/devices/current')->assertUnauthorized();
        $this->deleteJson('/api/v1/devices/others')->assertUnauthorized();
    }

    /**
     * ⚠️ A SESSION-AUTHENTICATED CALLER HOLDS A `TransientToken` WITH NO ROW,
     * so "revoke the current token" names nothing. 409 rather than a fatal on
     * `->getKey()`, and rather than a 200 that deleted nothing while saying it
     * had.
     */
    public function test_a_session_caller_is_told_there_is_no_device_token(): void
    {
        $this->actingAs($this->person())
            ->deleteJson('/api/v1/devices/current')
            ->assertStatus(409)
            ->assertJsonPath('error.code', 'no_device_token');
    }

    /**
     * ⚠️ THE HOST TRAP THE ROUTE NAMES EXIST TO AVOID. Under `/v1/tokens/` these
     * would inherit `config('piju.auth_paths')`'s `api/v1/tokens` entry and be
     * 307'd to the sign-in host, where a client that strips `Authorization`
     * across an origin arrives as a guest.
     */
    public function test_the_revoke_routes_stay_on_the_application_host(): void
    {
        Config::set('piju.hosts.app', 'web.piju.test');
        Config::set('piju.hosts.auth', 'piju.test');

        $user = $this->person();
        $token = $user->createToken('phone', [DeviceTokens::WRITE])->plainTextToken;

        $this->withHeaders(['Authorization' => 'Bearer ' . $token])
            ->deleteJson('http://web.piju.test/api/v1/devices/current')
            ->assertOk();
    }

    /**
     * @param array<string, mixed> $overrides
     * @return User
     */
    private function person(array $overrides = []): User
    {
        $attrs = array_merge([
            'full_name' => 'Phone Owner',
            'email' => 'device-' . bin2hex(random_bytes(6)) . '@piju.test',
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true,
            'email_verified_at' => null,
            'timezone' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ], $overrides);

        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId($attrs);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => parent::TENANT,
            'user_id' => $id,
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }
}
