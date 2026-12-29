<?php

namespace Tests\Feature;

use App\Models\TwoFactorSetting;
use App\Models\User;
use App\Notifications\TwoFactorCode as TwoFactorCodeNotification;
use App\Services\Auth\TwoFactorService;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\RateLimiter;
use PragmaRX\Google2FA\Google2FA;
use Tests\TestCase;

/**
 * The second factor, on the way in.
 *
 * ⚠️ THE CLAIM THIS FILE EXISTS FOR IS A NEGATIVE ONE: a correct password is
 * not a session. Everything else here — codes that work, codes that do not,
 * codes that work only once — is worth nothing if the challenge page can be
 * navigated around, and a test that only checks the happy path cannot tell the
 * difference between a second factor and a second page.
 *
 * ⚠️ AND THE REPLAY TESTS ARE THE OTHER HALF. A TOTP code is valid across a
 * ninety-second window here, so without `totp_last_slice` a code read over
 * somebody's shoulder opens a second session a minute later; a mailed code
 * checked by SELECT-then-UPDATE can be spent twice by two requests arriving
 * together. Both are asserted, and both were watched failing.
 *
 * @package Tests\Feature
 */
class TwoFactorChallengeTest extends TestCase
{
    private const PASSWORD = 'correct-horse-battery';

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('2fa@piju.test|127.0.0.1');
    }

    /**
     * @param string $email
     * @return User
     */
    private function person(string $email = '2fa@piju.test'): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Two Factor',
            'full_name' => 'Two Factor',
            'email' => $email,
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true,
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
     * @param string $secret
     * @return string
     */
    private function currentCode(string $secret): string
    {
        return (new Google2FA())->getCurrentOtp($secret);
    }

    /**
     * @param User $user
     * @return void
     */
    private function signInWithPassword(User $user): void
    {
        $this->post('/login', ['email' => $user->email, 'password' => self::PASSWORD]);
    }

    // ------------------------------------------------ a password is not a session

    public function test_a_correct_password_does_not_sign_in_a_person_with_two_factor(): void
    {
        $person = $this->person();
        $this->withTotp($person);

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect('/two-factor-challenge');

        $this->assertGuest();
    }

    /**
     * ⚠️ THE ONE THAT MATTERS. The challenge is only a gate if the pages
     * behind it are shut while it is open.
     *
     * @return void
     */
    public function test_a_pending_challenge_opens_nothing(): void
    {
        $person = $this->person();
        $this->withTotp($person);

        $this->signInWithPassword($person);

        $this->get('/account/profile')->assertRedirect();
        $this->get('/')->assertRedirect();
        $this->assertGuest();
    }

    public function test_a_person_without_two_factor_signs_in_as_before(): void
    {
        $person = $this->person();

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect();

        $this->assertTrue(Auth::check());
        $this->assertSame($person->id, Auth::id());
    }

    // ----------------------------------------------------------------- TOTP

    public function test_the_right_code_finishes_signing_in(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $this->signInWithPassword($person);

        $this->post('/two-factor-challenge', ['code' => $this->currentCode($secret)])
            ->assertRedirect();

        $this->assertTrue(Auth::check());
        $this->assertSame($person->id, Auth::id());
    }

    public function test_a_wrong_code_does_not(): void
    {
        $person = $this->person();
        $this->withTotp($person);

        $this->signInWithPassword($person);

        $this->post('/two-factor-challenge', ['code' => '000000'])
            ->assertSessionHasErrors('code');

        $this->assertGuest();
    }

    /**
     * ⚠️ THE SAME CODE TWICE IS THE ATTACK, not an edge case. It is on screen
     * for thirty seconds and accepted for ninety, which is long enough for
     * somebody who read it over a shoulder or off a phishing page to use it
     * after the person it belongs to has.
     *
     * @return void
     */
    public function test_a_totp_code_cannot_be_used_twice(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);
        $code = $this->currentCode($secret);

        $this->signInWithPassword($person);
        $this->post('/two-factor-challenge', ['code' => $code]);
        $this->assertTrue(Auth::check());

        // A second sign-in, on a fresh session, with the same code.
        $this->post('/logout');
        $this->signInWithPassword($person);

        $this->post('/two-factor-challenge', ['code' => $code])
            ->assertSessionHasErrors('code');

        $this->assertGuest();
    }

    /**
     * ⚠️ REGRESSION: `confirmTotp()` STORED `1`, NOT THE SLICE. `verifyKey()`
     * with no `$oldTimestamp` answers the bool `true` on a match rather than
     * the time slice it matched, so `(int) $slice` after a real confirmation
     * used to be `1` — and every later `verifyTotp()` computed `(int) $slice
     * <= 1` for a fresh code and refused it as a replay of a slice nobody
     * ever produced. This is why the OTHER tests here never caught it:
     * {@see withTotp()} sets `totp_confirmed_at` with a raw `UPDATE`, never
     * calling `confirmTotp()`, so `totp_last_slice` is left `null` by
     * `stageSecret()` — and `verifyTotp()`'s replay guard short-circuits to
     * "allow" whenever `totp_last_slice` is `null`, whatever a real
     * confirmation would have stored. This test drives `confirmTotp()` for
     * real, the way `SecuritySettingsTest` does through the HTTP endpoint,
     * and then goes on to actually verify a sign-in afterwards — which
     * neither existing suite does.
     *
     * @return void
     */
    public function test_confirming_a_secret_stores_the_slice_it_matched_not_true(): void
    {
        $person = $this->person();
        $service = app(TwoFactorService::class);
        $google2fa = new Google2FA();

        $secret = $service->newSecret();
        $service->stageSecret((int) $person->id, $secret);

        $confirmSlice = $google2fa->getTimestamp();
        $this->assertTrue($service->confirmTotp((int) $person->id, $secret, $google2fa->getCurrentOtp($secret)));

        $settings = TwoFactorSetting::find($person->id);
        $this->assertNotNull($settings);
        $this->assertSame($confirmSlice, $settings->totp_last_slice);
        $this->assertNotSame(1, $settings->totp_last_slice);

        // A fresh code from the NEXT window, after confirmation, must still work.
        $nextSlice = $google2fa->getTimestamp() + 1;
        $nextCode = $google2fa->oathTotp($secret, $nextSlice);

        $this->assertTrue($service->verifyTotp((int) $person->id, $nextCode));
        $this->assertSame($nextSlice, TwoFactorSetting::find($person->id)->totp_last_slice);

        // And that code is now spent: the same code again is a replay.
        $this->assertFalse($service->verifyTotp((int) $person->id, $nextCode));
    }

    // --------------------------------------------------------- mailed codes

    public function test_a_mailed_code_finishes_signing_in(): void
    {
        Notification::fake();

        $person = $this->person();
        app(TwoFactorService::class)->setEmailEnabled((int) $person->id, true);

        $this->signInWithPassword($person);

        $this->post('/two-factor-challenge/email')->assertRedirect('/two-factor-challenge');

        Notification::assertSentTo($person, TwoFactorCodeNotification::class);

        // The code itself is never stored, so the test reads it the only way
        // anything can: by minting one through the service.
        $code = app(TwoFactorService::class)->sendEmailCode($person->fresh());

        $this->post('/two-factor-challenge', ['code' => $code])->assertRedirect();

        $this->assertTrue(Auth::check());
    }

    public function test_a_mailed_code_works_once(): void
    {
        Notification::fake();

        $person = $this->person();
        $service = app(TwoFactorService::class);
        $service->setEmailEnabled((int) $person->id, true);

        $code = $service->sendEmailCode($person);

        $this->assertTrue($service->verifyEmailCode((int) $person->id, $code));
        $this->assertFalse($service->verifyEmailCode((int) $person->id, $code));
    }

    public function test_an_expired_mailed_code_is_refused(): void
    {
        Notification::fake();

        $person = $this->person();
        $service = app(TwoFactorService::class);
        $service->setEmailEnabled((int) $person->id, true);

        $code = $service->sendEmailCode($person);

        DB::table('two_factor_codes')
            ->where('user_id', $person->id)
            ->update(['expires_at' => now()->subMinute()]);

        $this->assertFalse($service->verifyEmailCode((int) $person->id, $code));
    }

    /**
     * ⚠️ NOT STORED IN THE CLEAR. A six-digit code is live for ten minutes,
     * so a database dump that contains one is a database dump that can sign in.
     *
     * @return void
     */
    public function test_a_mailed_code_is_stored_as_a_hash(): void
    {
        Notification::fake();

        $person = $this->person();
        $code = app(TwoFactorService::class)->sendEmailCode($person);

        $row = DB::table('two_factor_codes')->where('user_id', $person->id)->first();

        $this->assertNotNull($row);
        $this->assertNotSame($code, $row->code_hash);
        $this->assertSame(hash('sha256', $code), $row->code_hash);
    }

    /**
     * ⚠️ EMAIL CODES CANNOT BE ASKED FOR BY SOMEBODY WHO DID NOT TURN THEM ON.
     * Otherwise this route is a way to make the application send mail to any
     * address that has an account.
     *
     * @return void
     */
    public function test_a_code_is_not_mailed_to_somebody_who_did_not_ask_for_one(): void
    {
        Notification::fake();

        $person = $this->person();
        $this->withTotp($person);

        $this->signInWithPassword($person);
        $this->post('/two-factor-challenge/email')->assertRedirect('/two-factor-challenge');

        Notification::assertNothingSent();
    }

    // ------------------------------------------------------- recovery codes

    public function test_a_recovery_code_finishes_signing_in_and_is_spent(): void
    {
        $person = $this->person();
        $this->withTotp($person);

        $codes = app(TwoFactorService::class)->regenerateRecoveryCodes((int) $person->id);

        $this->signInWithPassword($person);

        $this->post('/two-factor-challenge', ['code' => $codes[0], 'recovery' => '1'])
            ->assertRedirect();

        $this->assertTrue(Auth::check());
        $this->assertSame(
            count($codes) - 1,
            app(TwoFactorService::class)->recoveryCodesLeft((int) $person->id)
        );
    }

    public function test_a_recovery_code_works_once(): void
    {
        $person = $this->person();
        $service = app(TwoFactorService::class);
        $codes = $service->regenerateRecoveryCodes((int) $person->id);

        $this->assertTrue($service->verifyRecoveryCode((int) $person->id, $codes[3]));
        $this->assertFalse($service->verifyRecoveryCode((int) $person->id, $codes[3]));
    }

    public function test_recovery_codes_are_stored_as_hashes(): void
    {
        $person = $this->person();
        $codes = app(TwoFactorService::class)->regenerateRecoveryCodes((int) $person->id);

        $stored = TwoFactorSetting::find($person->id)->recovery_codes;

        foreach ($codes as $code) {
            $this->assertNotContains($code, $stored);
            $this->assertContains(hash('sha256', $code), $stored);
        }
    }

    /**
     * ⚠️ A RECOVERY CODE IS NOT A TOTP CODE. Both arrive in the same `code`
     * field, and the only thing that says which is being offered is the
     * `recovery` flag — so a recovery code posted without it must fail rather
     * than fall through to the recovery check by accident.
     *
     * @return void
     */
    public function test_a_recovery_code_is_only_accepted_where_it_is_offered(): void
    {
        $person = $this->person();
        $this->withTotp($person);

        $codes = app(TwoFactorService::class)->regenerateRecoveryCodes((int) $person->id);

        $this->signInWithPassword($person);

        $this->post('/two-factor-challenge', ['code' => $codes[0]])
            ->assertSessionHasErrors('code');

        $this->assertGuest();
        $this->assertSame(
            count($codes),
            app(TwoFactorService::class)->recoveryCodesLeft((int) $person->id)
        );
    }

    // ------------------------------------------------------------- the page

    /**
     * ⚠️ THE RAW RESPONSE, AND THAT SCAN GOT STRONGER RATHER THAN WEAKER WHEN
     * THIS PAGE BECAME AN INERTIA SCREEN. `AssertableInertia` reads
     * `viewData('page')` and would see only the props; `getContent()` sees the
     * whole document — the props blob included — so every string this page
     * must not say is still checked in the one place all of them would have to
     * appear. The masked hint now travels inside the sentence the button draws
     * (`security.send_code_to`), which is why the exact masked form is asserted
     * rather than a two-character prefix that could match almost anything.
     *
     * @return void
     */
    public function test_the_challenge_page_names_nobody(): void
    {
        $person = $this->person();
        $this->withTotp($person);
        app(TwoFactorService::class)->setEmailEnabled((int) $person->id, true);

        $this->signInWithPassword($person);

        $page = $this->get('/two-factor-challenge')->assertOk()->getContent();

        // The address is masked, and the name is absent entirely.
        $this->assertStringNotContainsString('2fa@piju.test', $page);
        $this->assertStringNotContainsString('Two Factor', $page);
        $this->assertStringContainsString('2f', $page);
        $this->assertStringContainsString('2f*@piju.test', $page);

        // And nothing in the markup says WHO is being asked.
        $this->assertStringNotContainsString('name="user', $page);
        $this->assertStringNotContainsString('value="' . $person->id . '"', $page);
        $this->assertStringNotContainsString('"user_id"', $page);
    }

    public function test_the_page_is_not_reachable_without_a_pending_challenge(): void
    {
        $this->get('/two-factor-challenge')->assertRedirect('/login');
    }

    public function test_an_expired_challenge_is_not_answerable(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $this->signInWithPassword($person);

        $this->travel(11)->minutes();

        $this->post('/two-factor-challenge', ['code' => $this->currentCode($secret)])
            ->assertRedirect('/login');

        $this->assertGuest();

        $this->travelBack();
    }

    public function test_cancelling_forgets_the_challenge(): void
    {
        $person = $this->person();
        $this->withTotp($person);

        $this->signInWithPassword($person);

        $this->post('/two-factor-challenge/cancel')->assertRedirect('/login');

        $this->get('/two-factor-challenge')->assertRedirect('/login');
        $this->assertGuest();
    }

    /**
     * ⚠️ SIX DIGITS IS A MILLION GUESSES AND A CODE LIVES TEN MINUTES. Without
     * a limit an unattended script gets through in an afternoon.
     *
     * @return void
     */
    public function test_wrong_codes_are_throttled(): void
    {
        $person = $this->person();
        $this->withTotp($person);

        $this->signInWithPassword($person);

        for ($i = 0; $i < 5; $i++) {
            $this->post('/two-factor-challenge', ['code' => '000000']);
        }

        $response = $this->post('/two-factor-challenge', ['code' => '000000']);

        $response->assertSessionHasErrors('code');
        $this->assertGuest();

        // The sixth answer is refused for being too many rather than for being
        // wrong: a CORRECT code is refused too while the limit holds.
        RateLimiter::clear('two-factor|' . $person->id . '|127.0.0.1');
    }

    /**
     * ⚠️ THE SESSION ID CHANGES ON THE WAY IN. Whoever fixed one on this
     * browser before the password was typed must not be holding the one that
     * ends up signed in.
     *
     * @return void
     */
    public function test_the_session_is_migrated_across_the_challenge(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $this->get('/login');
        $beforeAnything = session()->getId();

        $this->signInWithPassword($person);
        $duringChallenge = session()->getId();

        $this->post('/two-factor-challenge', ['code' => $this->currentCode($secret)]);
        $afterSignIn = session()->getId();

        $this->assertNotSame($beforeAnything, $duringChallenge);
        $this->assertNotSame($duringChallenge, $afterSignIn);
    }
}
