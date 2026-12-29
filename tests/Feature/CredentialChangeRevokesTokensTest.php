<?php

namespace Tests\Feature;

use App\Contracts\HostMailer;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Tests\TestCase;

/**
 * A password reset and a browser password change sign out every other way in:
 * other browser sessions AND every paired phone, desktop or agent token.
 *
 * ⚠️ BOTH ARE WHAT SOMEBODY DOES WHEN THEY THINK ANOTHER PERSON HAS A WAY IN.
 * A confirmed account's reset used to leave every session and token alive, and
 * the web change left every token alive while its API sibling revoked them.
 *
 * Run with:
 *   php vendor/bin/phpunit tests/Feature/CredentialChangeRevokesTokensTest.php
 */
final class CredentialChangeRevokesTokensTest extends TestCase
{
    private const PASSWORD = 'a-known-long-password';
    private const NEW_PASSWORD = 'a-brand-new-password-1';

    protected function setUp(): void
    {
        parent::setUp();

        $this->app->instance(HostMailer::class, new class implements HostMailer {
            public function send(string $to, string $subject, string $htmlBody, ?string $toName = null, ?string $altBody = null, ?string $fromName = null): bool
            {
                return true;
            }
        });
    }

    private function person(): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Me', 'full_name' => 'Ada Lovelace', 'email' => 'me@piju.test',
            'password_hash' => Hash::make(self::PASSWORD),
            'email_verified_at' => now(),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $user = User::findOrFail($id);
        app(DeviceTokens::class)->mint($user, 'phone', DeviceTokens::ABILITIES);
        app(DeviceTokens::class)->mint($user, 'agent', [DeviceTokens::MCP]);
        DB::table('sessions')->insert([
            'id' => 'attacker', 'user_id' => $id, 'ip_address' => '203.0.113.9', 'user_agent' => 'x',
            'payload' => base64_encode(serialize([])), 'last_activity' => time(),
        ]);

        return $user;
    }

    public function test_a_reset_of_a_confirmed_account_signs_out_every_session_and_token(): void
    {
        $me = $this->person();

        $this->post('/reset-password', [
            'token' => Password::createToken($me),
            'email' => $me->email,
            'password' => self::NEW_PASSWORD,
            'password_confirmation' => self::NEW_PASSWORD,
        ])->assertRedirect(route('login'));

        $this->assertSame(0, $me->tokens()->count());
        $this->assertFalse(DB::table('sessions')->where('id', 'attacker')->exists());
    }

    public function test_a_password_change_in_the_browser_revokes_every_token(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => self::NEW_PASSWORD,
            'password_confirmation' => self::NEW_PASSWORD,
        ])->assertRedirect('/account/security#profile-password');

        $this->assertSame(0, $me->tokens()->count());
    }

    public function test_setting_a_first_password_keeps_the_paired_tokens(): void
    {
        $me = $this->person();
        DB::connection('pgsql_provisioning')->table('users')->where('id', $me->id)->update(['password_hash' => null]);
        $me->refresh();

        $this->actingAs($me)->post('/account/profile/password', [
            'password' => self::NEW_PASSWORD,
            'password_confirmation' => self::NEW_PASSWORD,
        ])->assertRedirect('/account/security#profile-password');

        $this->assertNotSame('', (string) $me->fresh()->password_hash);
        $this->assertSame(2, $me->tokens()->count());
    }
}
