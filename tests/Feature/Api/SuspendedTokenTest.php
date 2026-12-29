<?php

namespace Tests\Feature\Api;

use App\Models\User;
use App\Services\Api\DeviceTokens;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * A suspended account's bearer tokens answer 401, and restoring it revives
 * them — suspension does NOT revoke tokens. See
 * `dev-docs/2026-10-03-mcp-system-tools.md` P0.
 *
 * @package Tests\Feature\Api
 */
final class SuspendedTokenTest extends TestCase
{
    private function person(): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'full_name' => 'Token Owner',
            'email' => 'susp-' . bin2hex(random_bytes(6)) . '@piju.test',
            'password_hash' => Hash::make('a-long-enough-password'),
            'is_active' => true,
            'email_verified_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => parent::TENANT, 'user_id' => $id, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    private function setActive(User $user, bool $active): void
    {
        DB::connection('pgsql_provisioning')->table('users')->where('id', $user->id)->update(['is_active' => $active]);
    }

    /** @return array<string, string> */
    private function bearer(User $user, array $abilities, $expiresAt = null): array
    {
        $this->app['auth']->forgetGuards();

        return ['Authorization' => 'Bearer ' . $user->createToken('probe', $abilities, $expiresAt)->plainTextToken];
    }

    private function sync(array $headers): int
    {
        $this->app['auth']->forgetGuards();

        return $this->getJson('/api/v1/tasks/sync', $headers)->getStatusCode();
    }

    private function mcp(array $headers): int
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/api/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'ping'], $headers)->getStatusCode();
    }

    public function test_a_suspended_account_is_refused_and_restoring_it_revives_the_token(): void
    {
        $user = $this->person();
        $device = $this->bearer($user, [DeviceTokens::READ, DeviceTokens::WRITE]);
        $agent = $this->bearer($user, [DeviceTokens::MCP]);

        $this->assertSame(200, $this->sync($device));
        $this->assertSame(200, $this->mcp($agent));

        $this->setActive($user, false);
        DB::table('personal_access_tokens')->update(['last_used_at' => null]);

        $this->assertSame(401, $this->sync($device));
        $this->assertSame(401, $this->mcp($agent));
        $this->assertSame(0, DB::table('personal_access_tokens')->whereNotNull('last_used_at')->count(), 'a refused token is not "used"');
        $this->assertSame(2, $user->tokens()->count(), 'suspension does not revoke');

        $this->setActive($user, true);

        $this->assertSame(200, $this->sync($device));
        $this->assertSame(200, $this->mcp($agent));
    }

    public function test_an_active_users_expired_token_is_still_refused(): void
    {
        $user = $this->person();

        $this->assertSame(401, $this->sync($this->bearer($user, [DeviceTokens::READ], now()->subMinute())));
    }

    public function test_a_suspended_account_does_not_affect_another_users_token(): void
    {
        $a = $this->person();
        $b = $this->person();
        $this->setActive($a, false);

        $this->assertSame(200, $this->sync($this->bearer($b, [DeviceTokens::READ])));
    }
}
