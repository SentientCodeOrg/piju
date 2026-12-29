<?php

namespace Tests\Feature;

use App\Models\KnownDevice;
use App\Models\TwoFactorSetting;
use App\Models\User;
use App\Services\Auth\KnownDevices;
use App\Services\Auth\TwoFactorService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia;
use PragmaRX\Google2FA\Google2FA;
use Tests\TestCase;

/**
 * Remembering a device, and the list of the ones that have been remembered.
 *
 * ⚠️ THE CLAIMS WORTH ASSERTING ARE THE NEGATIVE ONES, as they were for the
 * challenge itself. A trusted device SKIPS a second factor, so the tests that
 * matter are the ones saying what it does not do: it does not stand in for the
 * password, it does not carry from one account to another on a shared browser,
 * it does not survive the factor being switched, and it does not outlive its
 * own clock. A file that only proved the box works could not tell a remembered
 * device from a disabled second factor.
 *
 * @package Tests\Feature
 */
class KnownDevicesTest extends TestCase
{
    private const PASSWORD = 'correct-horse-battery';

    /**
     * @param string $email
     * @return User
     */
    private function person(string $email = 'device@piju.test'): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Device', 'full_name' => 'Device', 'email' => $email,
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * @param User $user
     * @return string  The secret.
     */
    private function withTotp(User $user): string
    {
        $service = app(TwoFactorService::class);
        $secret = $service->newSecret();

        $service->stageSecret((int) $user->id, $secret);

        TwoFactorSetting::where('user_id', $user->id)
            ->update(['totp_confirmed_at' => now()]);

        return $secret;
    }

    /**
     * Sign in, answer the challenge, and tick the box.
     *
     * @param User $user
     * @param string $secret
     * @param bool $trust
     * @return string  The device token the browser was handed.
     */
    private function signInAndTrust(User $user, string $secret, bool $trust = true): string
    {
        $this->post('/login', ['email' => $user->email, 'password' => self::PASSWORD])
            ->assertRedirect('/two-factor-challenge');

        $answer = $this->post('/two-factor-challenge', [
            'code' => (new Google2FA())->getCurrentOtp($secret),
            'trust_device' => $trust ? '1' : '0',
        ]);

        $cookie = $answer->getCookie(KnownDevices::COOKIE);

        $this->assertNotNull($cookie, 'signing in handed the browser no device cookie');

        return (string) $cookie->getValue();
    }

    // ------------------------------------------------------------ remembering

    public function test_an_ordinary_sign_in_records_the_device_and_trusts_nothing(): void
    {
        $person = $this->person();

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD]);

        $device = KnownDevice::where('user_id', $person->id)->first();

        $this->assertNotNull($device, 'signing in recorded no device');
        $this->assertNull($device->trusted_until, 'an ordinary sign-in trusted the browser');
    }

    public function test_ticking_the_box_at_the_challenge_trusts_the_device(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $this->signInAndTrust($person, $secret);

        $device = KnownDevice::where('user_id', $person->id)->firstOrFail();

        $this->assertTrue($device->isTrusted());
        $this->assertTrue(
            $device->trusted_until->between(
                now()->addDays(KnownDevices::TRUST_DAYS - 1),
                now()->addDays(KnownDevices::TRUST_DAYS + 1)
            )
        );
    }

    public function test_leaving_the_box_alone_records_the_device_untrusted(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $this->signInAndTrust($person, $secret, false);

        $this->assertFalse(
            KnownDevice::where('user_id', $person->id)->firstOrFail()->isTrusted()
        );
    }

    // ----------------------------------------------------------- the skipping

    public function test_a_trusted_device_skips_the_challenge(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $token = $this->signInAndTrust($person, $secret);

        $this->post('/logout');
        $this->assertGuest();

        $this->withCookie(KnownDevices::COOKIE, $token)
            ->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect();

        $this->assertAuthenticatedAs($person);
    }

    /**
     * ⚠️ THE ONE THAT MATTERS. A device cookie is not a credential; it removes
     * the second factor and touches nothing else.
     *
     * @return void
     */
    public function test_a_trusted_device_does_not_stand_in_for_the_password(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $token = $this->signInAndTrust($person, $secret);

        $this->post('/logout');

        $this->withCookie(KnownDevices::COOKIE, $token)
            ->post('/login', ['email' => $person->email, 'password' => 'not-the-password']);

        $this->assertGuest();
    }

    /**
     * ⚠️ ONE BROWSER, TWO ACCOUNTS. The cookie names the browser; the row names
     * the browser AND the account, which is why the unique key is the pair.
     *
     * @return void
     */
    public function test_trusting_one_account_does_not_trust_another_on_the_same_browser(): void
    {
        $one = $this->person('one@piju.test');
        $two = $this->person('two@piju.test');

        $secret = $this->withTotp($one);
        $this->withTotp($two);

        $token = $this->signInAndTrust($one, $secret);

        $this->post('/logout');

        $this->withCookie(KnownDevices::COOKIE, $token)
            ->post('/login', ['email' => $two->email, 'password' => self::PASSWORD])
            ->assertRedirect('/two-factor-challenge');

        $this->assertGuest();
    }

    public function test_a_lapsed_trust_asks_again(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $token = $this->signInAndTrust($person, $secret);

        KnownDevice::where('user_id', $person->id)
            ->update(['trusted_until' => now()->subMinute()]);

        $this->post('/logout');

        $this->withCookie(KnownDevices::COOKIE, $token)
            ->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect('/two-factor-challenge');

        $this->assertGuest();
    }

    /**
     * ⚠️ USING A TRUSTED DEVICE DOES NOT EXTEND ITS TRUST. Thirty days from the
     * tick, not thirty days from the last visit — otherwise a browser somebody
     * opens daily is trusted for ever.
     *
     * @return void
     */
    public function test_signing_in_on_a_trusted_device_does_not_roll_the_clock_forward(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $token = $this->signInAndTrust($person, $secret);

        $granted = KnownDevice::where('user_id', $person->id)->firstOrFail()->trusted_until;

        $this->post('/logout');

        $this->withCookie(KnownDevices::COOKIE, $token)
            ->post('/login', ['email' => $person->email, 'password' => self::PASSWORD]);

        $this->assertSame(
            $granted->toIso8601String(),
            KnownDevice::where('user_id', $person->id)->firstOrFail()->trusted_until->toIso8601String()
        );
    }

    // ---------------------------------------------------------- the settings

    /**
     * ⚠️ `isThis` IS THE SERVER'S ANSWER, AND WITHOUT IT THE FEATURE WOULD HAVE
     * VANISHED IN SILENCE. `security-body.blade.php:198` hashed
     * `$device->token_hash` itself, which Blade can read whatever `$hidden`
     * says; `KnownDevice::$hidden` strips it from `toArray()`, so under the
     * Inertia/JSON branches every row would arrive indistinguishable and "this
     * is the browser you are on" would be gone with no test noticing. Plan
     * §3.5 asks for exactly this assertion — the flag, not "the same keys".
     *
     * @return void
     */
    public function test_the_security_tab_lists_the_devices_and_says_which_one_is_this_browser(): void
    {
        $person = $this->person();

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD]);

        $this->get('/account/security')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Security')
                ->where('labels.devicesTitle', __('security.devices_title'))
                ->where('labels.devicesThisOne', __('security.devices_this_one'))
                ->has('devices', 1)
                ->where('devices.0.isThis', true)
                ->where(
                    'devices.0.forgetUrl',
                    url('/account/security/devices/' . KnownDevice::where('user_id', $person->id)->value('id') . '/delete')
                ));
    }

    /**
     * ⚠️ AND THE HASH ITSELF NEVER SHIPS, which is the other half of the same
     * change: the flag exists so the column does not have to.
     *
     * @return void
     */
    public function test_the_devices_hash_never_reaches_the_payload(): void
    {
        $person = $this->person();

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD]);

        $hash = (string) KnownDevice::where('user_id', $person->id)->value('token_hash');

        $this->assertNotSame('', $hash);
        $this->get('/account/security')->assertOk()->assertDontSee($hash, false);
    }

    public function test_forgetting_a_device_removes_it_and_its_trust(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $token = $this->signInAndTrust($person, $secret);
        $device = KnownDevice::where('user_id', $person->id)->firstOrFail();

        $this->post('/account/security/devices/' . $device->id . '/delete')
            ->assertRedirect();

        $this->assertSame(0, KnownDevice::where('user_id', $person->id)->count());

        $this->post('/logout');

        $this->withCookie(KnownDevices::COOKIE, $token)
            ->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect('/two-factor-challenge');
    }

    public function test_a_device_belonging_to_somebody_else_cannot_be_forgotten(): void
    {
        $mine = $this->person('mine@piju.test');
        $theirs = $this->person('theirs@piju.test');

        $device = KnownDevice::create([
            'user_id' => $theirs->id,
            'token_hash' => hash('sha256', 'somebody-elses-browser'),
            'browser' => 'Firefox',
            'platform' => 'Linux',
            'last_seen_at' => now(),
        ]);

        $this->actingAs($mine)
            ->post('/account/security/devices/' . $device->id . '/delete')
            ->assertRedirect();

        $this->assertNotNull(KnownDevice::find($device->id));
    }

    public function test_forgetting_the_others_keeps_this_one(): void
    {
        $person = $this->person();

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD]);

        $mine = KnownDevice::where('user_id', $person->id)->firstOrFail();

        KnownDevice::create([
            'user_id' => $person->id,
            'token_hash' => hash('sha256', 'another-browser'),
            'browser' => 'Safari',
            'platform' => 'iPhone',
            'last_seen_at' => now(),
        ]);

        $this->post('/account/security/devices/forget-others')->assertRedirect();

        $left = KnownDevice::where('user_id', $person->id)->pluck('id')->all();

        $this->assertSame([$mine->id], $left);
    }

    /**
     * ⚠️ THE HOLE THIS CLOSES. Turn a factor off and on again and every device
     * trusted under the old one would still be skipping the new one — a second
     * factor somebody just set up, asked for nowhere.
     *
     * @return void
     */
    public function test_changing_a_factor_stops_every_device_skipping_it(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $token = $this->signInAndTrust($person, $secret);

        $this->post('/account/security/totp/disable')->assertRedirect();

        $device = KnownDevice::where('user_id', $person->id)->firstOrFail();

        $this->assertNotNull($device, 'the device itself should still be listed');
        $this->assertFalse($device->isTrusted());

        // And the cookie no longer skips anything once a factor is back on.
        $this->post('/logout');
        $this->withTotp($person->fresh());

        $this->withCookie(KnownDevices::COOKIE, $token)
            ->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect('/two-factor-challenge');
    }

    /**
     * ⚠️ THE STRONGER HALF OF A PASSWORD CHANGE. Signing every other session
     * out is undone by a trusted device, which skips the second factor — so
     * somebody who had the old password and a trusted browser would need only
     * the new one.
     *
     * @return void
     */
    public function test_changing_the_password_stops_every_device_skipping_the_code(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $token = $this->signInAndTrust($person, $secret);

        $this->post('/account/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => 'a-brand-new-long-password',
            'password_confirmation' => 'a-brand-new-long-password',
        ])->assertRedirect();

        $this->assertFalse(
            KnownDevice::where('user_id', $person->id)->firstOrFail()->isTrusted(),
            'the password changed and the device still skips the code'
        );

        $this->post('/logout');

        $this->withCookie(KnownDevices::COOKIE, $token)
            ->post('/login', ['email' => $person->email, 'password' => 'a-brand-new-long-password'])
            ->assertRedirect('/two-factor-challenge');
    }

    /**
     * ⚠️ THE COOKIE'S ATTRIBUTES ARE THE FEATURE. `httpOnly` is what keeps a
     * token that skips a second factor away from every script on the page, and
     * the session's own domain is what lets a cookie minted on the sign-in host
     * be read by the settings tab on the application host.
     *
     * @return void
     */
    public function test_the_device_cookie_is_http_only_and_spans_the_hosts(): void
    {
        $person = $this->person();

        $response = $this->post('/login', [
            'email' => $person->email,
            'password' => self::PASSWORD,
        ]);

        $cookie = $response->getCookie(KnownDevices::COOKIE, false);

        $this->assertNotNull($cookie);
        $this->assertTrue($cookie->isHttpOnly());
        $this->assertSame(config('session.domain'), $cookie->getDomain());
        $this->assertSame('/', $cookie->getPath());
    }

    // ------------------------------------------------------------- the naming

    public function test_a_user_agent_is_read_specific_token_first(): void
    {
        $edge = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
            . '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0';

        $this->assertSame('Edge', KnownDevices::browser($edge));
        $this->assertSame('Windows', KnownDevices::platform($edge));

        $iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) '
            . 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

        $this->assertSame('Safari', KnownDevices::browser($iphone));
        // ⚠️ `iPhone`, not `macOS` — the agent string says `Mac OS X` too.
        $this->assertSame('iPhone', KnownDevices::platform($iphone));

        $this->assertNull(KnownDevices::browser('something-else'));
        $this->assertNull(KnownDevices::platform(null));
    }
}
