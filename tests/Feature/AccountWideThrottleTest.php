<?php

namespace Tests\Feature;

use App\Models\BugReport;
use App\Models\User;
use App\Notifications\BugReportSubmitted;
use App\Notifications\WaiverNotice;
use App\Services\Auth\TwoFactorService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\URL;
use Tests\TestCase;

/**
 * ⚠️ EVERY LIMITER ON THE WAY IN ALSO HAS A CEILING PER ACCOUNT. The per-IP
 * buckets stay (one office behind one NAT must not lock itself out), but an
 * attacker holding many addresses — or one forged X-Forwarded-For per request —
 * used to get a fresh five on every new IP, for ever. Each test here rotates
 * the client address on every request, which no per-IP bucket can see.
 *
 * And the invitation link is built from the configured host, never from a
 * forwarded one.
 *
 * @package Tests\Feature
 */
class AccountWideThrottleTest extends TestCase
{
    private const PASSWORD = 'correct-horse-battery';

    private int $ip = 0;

    /**
     * @return User
     */
    private function person(): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Ceiling',
            'full_name' => 'Ceiling',
            'email' => 'ceiling@piju.test',
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true,
            'email_verified_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT,
            'user_id' => $id,
            'role' => 'admin',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * A different client address for every request.
     *
     * @return static
     */
    private function fromNewIp(): static
    {
        $this->ip++;

        return $this->withServerVariables(['REMOTE_ADDR' => '198.51.' . intdiv($this->ip, 250) . '.' . ($this->ip % 250 + 1)]);
    }

    public function test_wrong_passwords_hit_an_account_wide_ceiling(): void
    {
        $person = $this->person();

        for ($i = 0; $i < 50; $i++) {
            $this->fromNewIp()->post('/login', ['email' => $person->email, 'password' => 'wrong'])
                ->assertSessionHasErrors(['email' => __('auth.failed')]);
        }

        // Even the RIGHT password, from yet another address, is made to wait.
        $this->fromNewIp()->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertSessionHasErrors('email');
        $this->assertGuest();
    }

    /**
     * @param User $person
     * @return void
     */
    private function lockOut(User $person): void
    {
        for ($i = 0; $i < 50; $i++) {
            $this->fromNewIp()->post('/login', ['email' => $person->email, 'password' => 'wrong']);
        }
    }

    public function test_a_browser_the_account_signed_in_from_before_is_not_held_to_the_ceiling(): void
    {
        $person = $this->person();
        $this->lockOut($person);

        DB::table('known_devices')->insert([
            'user_id' => $person->id,
            'token_hash' => hash('sha256', 'owners-browser'),
            'last_seen_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // A cookie this account never issued buys nothing.
        $this->fromNewIp()->withCookie('piju_device', 'somebody-elses')
            ->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        $this->fromNewIp()->withCookie('piju_device', 'owners-browser')
            ->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertSessionHasNoErrors();
        $this->assertAuthenticatedAs($person);
    }

    public function test_a_password_reset_empties_the_account_wide_bucket(): void
    {
        $person = $this->person();
        $this->lockOut($person);

        $this->fromNewIp()->post('/reset-password', [
            'token' => Password::createToken($person),
            'email' => $person->email,
            'password' => 'a-brand-new-passphrase',
            'password_confirmation' => 'a-brand-new-passphrase',
        ])->assertSessionHasNoErrors();

        $this->fromNewIp()->post('/login', ['email' => $person->email, 'password' => 'a-brand-new-passphrase'])
            ->assertSessionHasNoErrors();
        $this->assertAuthenticatedAs($person);
    }

    public function test_an_address_and_a_username_share_one_bucket(): void
    {
        $person = $this->person();
        DB::connection('pgsql_provisioning')->table('users')->where('id', $person->id)->update(['username' => 'ceiling']);

        for ($i = 0; $i < 50; $i++) {
            $this->fromNewIp()->post('/login', ['email' => $i % 2 ? 'ceiling' : $person->email, 'password' => 'wrong']);
        }

        $this->fromNewIp()->post('/login', ['email' => 'ceiling', 'password' => self::PASSWORD])
            ->assertSessionHasErrors('email');
        $this->assertGuest();
    }

    public function test_wrong_codes_hit_an_account_wide_ceiling_across_ips(): void
    {
        $person = $this->person();
        $service = app(TwoFactorService::class);
        $service->stageSecret((int) $person->id, $service->newSecret());
        DB::table('two_factor_settings')->where('user_id', $person->id)->update(['totp_confirmed_at' => now()]);

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect('/two-factor-challenge');

        for ($i = 0; $i < 20; $i++) {
            $this->fromNewIp()->post('/two-factor-challenge', ['code' => 'nope'])
                ->assertSessionHasErrors(['code' => __('security.code_invalid')]);
        }

        $response = $this->fromNewIp()->post('/two-factor-challenge', ['code' => 'nope']);

        $response->assertSessionHasErrors('code');
        $this->assertNotSame(__('security.code_invalid'), session('errors')->first('code'));
    }

    public function test_the_api_door_shares_the_account_wide_code_ceiling(): void
    {
        $person = $this->person();
        $service = app(TwoFactorService::class);
        $service->stageSecret((int) $person->id, $service->newSecret());
        DB::table('two_factor_settings')->where('user_id', $person->id)->update(['totp_confirmed_at' => now()]);

        $challenge = $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'device_name' => 'Phone',
        ])->assertStatus(401)->json('error.challenge');

        for ($i = 0; $i < 20; $i++) {
            $this->fromNewIp()->postJson('/api/v1/tokens/two-factor', ['challenge' => $challenge, 'code' => 'nope'])
                ->assertStatus(422);
        }

        $this->fromNewIp()->postJson('/api/v1/tokens/two-factor', ['challenge' => $challenge, 'code' => 'nope'])
            ->assertStatus(429)
            ->assertJsonPath('error.code', 'two_factor_too_many');
    }

    public function test_code_mailings_hit_an_account_wide_ceiling_across_ips(): void
    {
        Notification::fake();

        $person = $this->person();
        app(TwoFactorService::class)->setEmailEnabled((int) $person->id, true);

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect('/two-factor-challenge');

        for ($i = 0; $i < 12; $i++) {
            $this->fromNewIp()->post('/two-factor-challenge/email');
        }

        $this->assertSame(10, DB::table('two_factor_codes')->where('user_id', $person->id)->whereNull('used_at')->count());
    }

    public function test_an_invitation_link_names_the_configured_host_not_a_forwarded_one(): void
    {
        config(['piju.hosts.app' => 'web.piju.test']);

        $person = $this->person();

        $this->actingAs($person)
            ->withSession(['active_tenant_id' => self::TENANT])
            ->withHeader('X-Forwarded-Host', 'attacker.example')
            ->post('/workspace/' . self::TENANT . '/people/add', ['role' => 'member'])
            ->assertRedirect();

        $this->assertStringStartsWith('https://web.piju.test/join/', (string) session('invitation_url'));
    }

    public function test_mailed_system_links_name_the_configured_host_not_the_requests(): void
    {
        config(['piju.hosts.app' => 'web.piju.test']);
        URL::forceRootUrl('https://attacker.example');

        $report = (new BugReport())->forceFill([
            'id' => 7, 'kind' => BugReport::KIND_BUG, 'title' => 'T',
            'severity' => BugReport::SEVERITY_LOW, 'reporter_email' => 'r@piju.test',
        ]);

        $this->assertSame('https://web.piju.test/system/bugs/7', (new BugReportSubmitted($report))->toMail(null)->actionUrl);
        $this->assertSame('https://web.piju.test/workspace', (new WaiverNotice(WaiverNotice::RECEIVED, 'W'))->toMail(null)->actionUrl);
    }
}
