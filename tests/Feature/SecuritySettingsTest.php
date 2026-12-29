<?php

namespace Tests\Feature;

use App\Models\Identity;
use App\Models\KnownDevice;
use App\Models\Passkey;
use App\Models\TwoFactorSetting;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Auth\TwoFactorService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia;
use PragmaRX\Google2FA\Google2FA;
use Tests\TestCase;

/**
 * The security settings tab.
 *
 * ⚠️ THE TWO THINGS WORTH ASSERTING ARE BOTH ABOUT NOT LOCKING SOMEBODY OUT.
 * A secret written before a code has proved the person scanned it, and a factor
 * turned on with no recovery codes behind it, are the two ways this screen can
 * take somebody's account away while reporting success.
 *
 * ⚠️ AND SINCE THE TAB CROSSED TO REACT, A THIRD: WHAT IS IN THE PAYLOAD.
 * `assertSee` over rendered HTML has become `assertInertia` on the page and a
 * `X-Tasks-Panel` `getJson` on the dialog — plus the check neither of those
 * makes, that the two shapes carry the SAME payload, which
 * `AnswersSettingsPanel`'s own docblock has always promised and nothing ever
 * verified. The secret checks below are deliberately made against the RAW body
 * of both, never as `assertJsonMissing` on a key: a model handed whole to
 * `Inertia::render()` fails exactly the raw check and passes the key one.
 *
 * @package Tests\Feature
 */
class SecuritySettingsTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    /**
     * @param string $email
     * @return User
     */
    private function person(string $email = 'sec@piju.test'): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Sec', 'full_name' => 'Sec', 'email' => $email,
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
     * The props inside the Inertia page's own `<script data-page>`.
     *
     * ⚠️ READ OUT OF THE DOCUMENT RATHER THAN OFF `AssertableInertia`, because
     * half of what these tests are about is what the DOCUMENT carries — the
     * blob is the thing a person can read with View Source, and it is also
     * what `history.state` keeps.
     *
     * @param string $html
     * @return array<string, mixed>
     */
    private function pageProps(string $html): array
    {
        $found = preg_match('#<script data-page="app" type="application/json">(.*?)</script>#s', $html, $matches);

        $this->assertSame(1, $found, 'the Inertia page carries no data-page blob');

        return (array) (json_decode((string) $matches[1], true)['props'] ?? []);
    }

    // ------------------------------------------------------------- the page

    public function test_the_page_is_an_inertia_screen_naming_the_account_tab(): void
    {
        $this->actingAs($this->person())->get('/account/security')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Security')
                ->where('title', __('security.title'))
                ->where('dateline', __('security.lead'))
                ->where('url', '/account/security')
                ->where('labels.totpTitle', __('security.totp_title'))
                ->where('labels.passkeysTitle', __('security.passkeys_title'))
                ->where('urls.password', url('/account/profile/password'))
                ->where('hasPassword', true)
                ->where('totpReady', false)
                ->where('totpPending', false));
    }

    public function test_the_dialog_gets_the_same_payload_as_the_page(): void
    {
        $person = $this->person();

        // ⚠️ THE PAGE FIRST, AND THAT IS NOT AN ACCIDENT OF STYLE.
        // `withHeaders()` sets the test client's DEFAULT headers for the rest
        // of the test, so a `X-Tasks-Panel` sent before the page read would
        // send the page read to the dialog's branch too — and the comparison
        // would be a payload against itself.
        $page = $this->pageProps(
            (string) $this->actingAs($person)->get('/account/security')->assertOk()->getContent()
        );

        $json = $this->actingAs($person)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/security')
            ->assertOk()
            ->json();

        $this->assertNotSame([], $json, 'an empty payload would make every claim below vacuous');

        // ⚠️ EVERY KEY, NOT A SAMPLE. The page's props are a superset only by
        // the shared ones `HandleInertiaRequests` adds (`chrome`, `errors`);
        // everything this controller built must be identical in both shapes,
        // `title`/`url`/`bodyClass`/`flash` included — nothing is excluded
        // from the JSON branch.
        $this->assertSame([], array_diff(array_keys($json), array_keys($page)));

        foreach ($json as $key => $value) {
            $this->assertEquals($value, $page[$key], "the two shapes disagree about {$key}");
        }
    }

    public function test_a_guest_gets_no_security_page(): void
    {
        $this->get('/account/security')->assertRedirect();
        $this->assertGuest();
    }

    // ---------------------------------------------------------------- TOTP

    /**
     * ⚠️ THE QR CODE IS SERVED FROM HERE, NOT FROM ANYBODY ELSE. The usual
     * `<img src="https://chart.googleapis.com/...">` puts the TOTP secret — a
     * bearer credential that never expires — in a third party's access log and
     * in the browser's history.
     *
     * ⚠️ AND IT ARRIVES IN THE ANSWER TO THE WRITE, NOT ON THE NEXT PAGE —
     * plan §3.6. The square is a `data:image/svg+xml;base64,…` URI because
     * Tier A may draw neither an `<svg>` nor `dangerouslySetInnerHTML`.
     *
     * @return void
     */
    public function test_setting_up_answers_with_a_qr_code_drawn_by_this_server(): void
    {
        $person = $this->person();

        $answer = $this->actingAs($person)
            ->post('/account/security/totp', [], ['X-Tasks-Panel' => '1'])
            ->assertOk()
            ->json();

        $this->assertTrue($answer['ok']);
        $this->assertTrue($answer['totpPending']);
        $this->assertSame((string) session('security.pending_totp_secret'), $answer['pendingSecret']);

        $this->assertStringStartsWith('data:image/svg+xml;base64,', (string) $answer['pendingQr']);

        $svg = base64_decode(substr((string) $answer['pendingQr'], strlen('data:image/svg+xml;base64,')));

        $this->assertStringContainsString('<svg', $svg);
        $this->assertStringNotContainsString('chart.googleapis.com', $svg);
    }

    /**
     * ⚠️ THE PENDING SECRET NEVER TRAVELS ON A PAGE OR DIALOG READ, AND THAT
     * IS THE WHOLE OF PLAN §3.6. `Session::get` (not `pull`) re-emits it on
     * every render until enrolment ends, Inertia keeps each visit's props in
     * `history.state`, and nothing here calls `encryptHistory()` — so an
     * abandoned enrolment on a shared machine would hand the otpauth secret
     * back after a sign-out and a press of Back.
     *
     * @return void
     */
    public function test_the_pending_secret_is_never_a_page_prop(): void
    {
        $person = $this->person();

        $this->actingAs($person)->post('/account/security/totp');

        $secret = (string) session('security.pending_totp_secret');
        $this->assertNotSame('', $secret);

        $page = (string) $this->actingAs($person)->get('/account/security')->assertOk()->getContent();
        $json = (string) $this->actingAs($person)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/security')
            ->assertOk()
            ->getContent();

        $this->assertStringNotContainsString($secret, $page);
        $this->assertStringNotContainsString($secret, $json);

        // What the two branches DO say is that an enrolment is in progress.
        $this->assertTrue($this->pageProps($page)['totpPending']);
    }

    /**
     * ⚠️ SHOWING THE QR CODE TURNS NOTHING ON. Somebody who opens this, scans
     * nothing and closes it must still be able to sign in with their password
     * alone — a secret treated as enabled on sight is a lock-out.
     *
     * @return void
     */
    public function test_showing_the_qr_code_does_not_enable_anything(): void
    {
        $person = $this->person();

        $this->actingAs($person)->post('/account/security/totp');

        $this->assertFalse(app(TwoFactorService::class)->isRequiredFor((int) $person->id));
    }

    public function test_a_code_from_the_app_turns_it_on(): void
    {
        $person = $this->person();

        $this->actingAs($person)->post('/account/security/totp');

        $secret = (string) session('security.pending_totp_secret');
        $this->assertNotSame('', $secret);

        $this->actingAs($person)->post('/account/security/totp/confirm', [
            'code' => (new Google2FA())->getCurrentOtp($secret),
        ])->assertRedirect();

        $this->assertTrue(app(TwoFactorService::class)->isRequiredFor((int) $person->id));
    }

    public function test_a_wrong_code_turns_nothing_on(): void
    {
        $person = $this->person();

        $this->actingAs($person)->post('/account/security/totp');

        $this->actingAs($person)->post('/account/security/totp/confirm', ['code' => '000000'])
            ->assertSessionHasErrors('code');

        $this->assertFalse(app(TwoFactorService::class)->isRequiredFor((int) $person->id));
    }

    /**
     * ⚠️ A REFUSAL FROM THE DIALOG IS 200 WITH `ok: false`, NOT A 422, AND IT
     * CARRIES THE FIELD. There is no request class on this route — the code is
     * checked against a secret, not against a rule — so `refused()` sets the
     * flash (which is what `settingsSaved()` reads its verdict from) and
     * echoes the error bag into the answer, which is what puts the sentence
     * beside the confirm field rather than only in a toast.
     *
     * @return void
     */
    public function test_a_wrong_code_answers_the_dialog_with_the_field_it_belongs_to(): void
    {
        $person = $this->person();

        $this->actingAs($person)->post('/account/security/totp');

        $this->actingAs($person)
            ->post('/account/security/totp/confirm', ['code' => '000000'], ['X-Tasks-Panel' => '1'])
            ->assertOk()
            ->assertJsonPath('ok', false)
            ->assertJsonPath('status', 'danger')
            ->assertJsonPath('message', __('security.totp_bad_code'))
            ->assertJsonPath('errors.code.0', __('security.totp_bad_code'));
    }

    /**
     * ⚠️ RECOVERY CODES ARRIVE WITH THE FIRST FACTOR, UNASKED. The moment
     * somebody's phone becomes the only way in is the moment they need a way
     * back that is not their phone, and nobody goes looking for one before they
     * need it.
     *
     * @return void
     */
    public function test_turning_on_a_factor_issues_recovery_codes(): void
    {
        $person = $this->person();

        $this->assertSame(0, app(TwoFactorService::class)->recoveryCodesLeft((int) $person->id));

        $this->actingAs($person)->post('/account/security/totp');
        $secret = (string) session('security.pending_totp_secret');
        $this->actingAs($person)->post('/account/security/totp/confirm', [
            'code' => (new Google2FA())->getCurrentOtp($secret),
        ]);

        $this->assertSame(
            TwoFactorService::RECOVERY_CODES,
            app(TwoFactorService::class)->recoveryCodesLeft((int) $person->id)
        );
    }

    public function test_turning_it_off_leaves_nothing_behind(): void
    {
        $person = $this->person();

        $this->actingAs($person)->post('/account/security/totp');
        $secret = (string) session('security.pending_totp_secret');
        $this->actingAs($person)->post('/account/security/totp/confirm', [
            'code' => (new Google2FA())->getCurrentOtp($secret),
        ]);

        $this->actingAs($person)->post('/account/security/totp/disable')->assertRedirect();

        $settings = TwoFactorSetting::find($person->id);

        $this->assertNotNull($settings);
        $this->assertNull($settings->totp_secret);
        $this->assertFalse($settings->totpReady());
    }

    /**
     * ⚠️ THE HEADINGS READ THE ANSWER, BECAUSE THE TAB NEVER RELOADS. Without
     * these keys "Turn off" would sit beside a factor that is now off and
     * "None yet" beside twelve fresh codes until the next visit.
     *
     * @return void
     */
    public function test_a_write_restates_the_state_its_headings_read(): void
    {
        $person = $this->person();

        $this->actingAs($person)->post('/account/security/totp');
        $secret = (string) session('security.pending_totp_secret');

        $answer = $this->actingAs($person)->post(
            '/account/security/totp/confirm',
            ['code' => (new Google2FA())->getCurrentOtp($secret)],
            ['X-Tasks-Panel' => '1']
        )->assertOk()->json();

        $this->assertSame(
            ['ok', 'message', 'status'],
            array_values(array_intersect(array_keys($answer), ['ok', 'message', 'status']))
        );
        $this->assertTrue($answer['ok']);
        $this->assertTrue($answer['totpReady']);
        $this->assertFalse($answer['totpPending']);
        $this->assertSame(TwoFactorService::RECOVERY_CODES, $answer['recoveryLeft']);
        $this->assertSame(
            __('security.recovery_left', ['count' => TwoFactorService::RECOVERY_CODES]),
            $answer['recoveryLabel']
        );
    }

    // --------------------------------------------------------- email codes

    public function test_the_email_factor_toggles(): void
    {
        $person = $this->person();

        $this->actingAs($person)->post('/account/security/email', ['enabled' => '1'])->assertRedirect();
        $this->assertTrue(app(TwoFactorService::class)->isRequiredFor((int) $person->id));

        $this->actingAs($person)->post('/account/security/email', ['enabled' => '0'])->assertRedirect();
        $this->assertFalse(app(TwoFactorService::class)->isRequiredFor((int) $person->id));
    }

    public function test_the_email_toggle_answers_the_dialog_with_its_new_state(): void
    {
        $person = $this->person();

        $this->actingAs($person)
            ->post('/account/security/email', ['enabled' => '1'], ['X-Tasks-Panel' => '1'])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('status', 'success')
            ->assertJsonPath('message', __('security.email_enabled'))
            ->assertJsonPath('emailEnabled', true);
    }

    // ------------------------------------------------------ recovery codes

    /**
     * ⚠️ SHOWN ONCE. Leaving them in the session would put them back on screen
     * on every reload of this page for the rest of the session, including after
     * somebody has walked away from it — and under React they never reach a
     * page read at all: they ride in the answer to the write that made them.
     *
     * @return void
     */
    public function test_recovery_codes_ride_in_the_answer_and_never_in_a_read(): void
    {
        $person = $this->person();

        $answer = $this->actingAs($person)
            ->post('/account/security/recovery', [], ['X-Tasks-Panel' => '1'])
            ->assertOk()
            ->json();

        $this->assertTrue($answer['ok']);
        $this->assertCount(TwoFactorService::RECOVERY_CODES, $answer['recoveryCodes']);

        $one = (string) $answer['recoveryCodes'][0];

        $page = (string) $this->actingAs($person)->get('/account/security')->assertOk()->getContent();

        $this->assertStringNotContainsString($one, $page);
    }

    public function test_generating_a_new_set_replaces_the_old_one(): void
    {
        $person = $this->person();
        $service = app(TwoFactorService::class);

        $old = $service->regenerateRecoveryCodes((int) $person->id);

        $this->actingAs($person)->post('/account/security/recovery')->assertRedirect();

        $this->assertFalse($service->verifyRecoveryCode((int) $person->id, $old[0]));
        $this->assertSame(TwoFactorService::RECOVERY_CODES, $service->recoveryCodesLeft((int) $person->id));
    }

    // --------------------------------------------------------- the password

    /**
     * ⚠️ THE 422 ENVELOPE IS WHAT REPARENTING `PasswordRequest` BOUGHT. On
     * Laravel's own base a refusal here was a 302 back, which a `fetch`
     * follows and then fails to parse — so a wrong current password drew no
     * field error at all.
     *
     * @return void
     */
    public function test_a_refused_password_answers_the_dialog_per_field(): void
    {
        $this->actingAs($this->person())
            ->post(
                '/account/profile/password',
                ['current_password' => 'not-the-one', 'password' => 'a-long-enough-new-one', 'password_confirmation' => 'a-long-enough-new-one'],
                ['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest']
            )
            ->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonStructure(['success', 'error', 'message', 'errors' => ['current_password']]);
    }

    /**
     * ⚠️ AND A PLAIN BROWSER FORM STILL GETS THE REDIRECT BACK, WHICH IS WHY
     * `PasswordRequest` DECLARES `$respondsWithJson = false`. The base class
     * defaults to `true`, and `true` would have answered a form post with no
     * script behind it — the state the whole security tab was built to survive
     * — with a JSON body in the browser's window.
     *
     * @return void
     */
    public function test_a_refused_password_still_redirects_a_plain_form_post(): void
    {
        $this->actingAs($this->person())
            ->post('/account/profile/password', [
                'current_password' => 'not-the-one',
                'password' => 'a-long-enough-new-one',
                'password_confirmation' => 'a-long-enough-new-one',
            ])
            ->assertRedirect()
            ->assertSessionHasErrors('current_password');
    }

    public function test_a_password_change_tells_the_tab_there_is_one_now(): void
    {
        $person = $this->person();

        $this->actingAs($person)
            ->post(
                '/account/profile/password',
                ['current_password' => self::PASSWORD, 'password' => 'another-long-enough-one', 'password_confirmation' => 'another-long-enough-one'],
                ['X-Tasks-Panel' => '1', 'X-Requested-With' => 'XMLHttpRequest']
            )
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('hasPassword', true)
            ->assertJsonPath('message', __('profile.password_changed'));
    }

    // ----------------------------------------------------------- the secret

    /**
     * ⚠️ ENCRYPTED IN THE COLUMN. Anybody holding the plaintext can generate
     * this person's codes for ever, so a database dump must not be a list of
     * them.
     *
     * @return void
     */
    public function test_the_totp_secret_is_encrypted_at_rest(): void
    {
        $person = $this->person();

        $this->actingAs($person)->post('/account/security/totp');
        $secret = (string) session('security.pending_totp_secret');
        $this->actingAs($person)->post('/account/security/totp/confirm', [
            'code' => (new Google2FA())->getCurrentOtp($secret),
        ]);

        $raw = DB::table('two_factor_settings')->where('user_id', $person->id)->value('totp_secret');

        $this->assertNotSame($secret, $raw);
        $this->assertStringNotContainsString($secret, (string) $raw);
        // And it still reads back through the model.
        $this->assertSame($secret, TwoFactorSetting::find($person->id)->totp_secret);
    }

    /**
     * THE WHOLE-PAYLOAD SECRET CHECK — plan §6.
     *
     * ⚠️ AGAINST THE RAW BODY OF BOTH SHAPES, NEVER AS `assertJsonMissing` ON A
     * KEY. A model handed whole to `Inertia::render()` or `response()->json()`
     * fails exactly this and nothing else: `Passkey` declares no `$hidden` at
     * all, so its whole `source` jsonb — the COSE public key, the AAGUID, the
     * signature counter — would ship, and `User` hid only `password_hash`, so
     * `remember_token` would too.
     *
     * @return void
     */
    public function test_no_secret_this_tab_touches_reaches_either_payload(): void
    {
        $person = $this->person();

        $person->forceFill(['remember_token' => 'a-remember-token-nobody-should-see'])->save();

        // A confirmed second factor, so the secret is the real one, not a
        // pending one.
        $this->actingAs($person)->post('/account/security/totp');
        $secret = (string) session('security.pending_totp_secret');
        $this->actingAs($person)->post('/account/security/totp/confirm', [
            'code' => (new Google2FA())->getCurrentOtp($secret),
        ]);

        $device = KnownDevice::create([
            'user_id' => $person->id,
            'token_hash' => hash('sha256', 'a-device-cookie-nobody-should-see'),
            'browser' => 'Safari',
            'platform' => 'iPhone',
            'ip_address' => '203.0.113.9',
            'last_seen_at' => now(),
        ]);

        $passkey = Passkey::create([
            'user_id' => $person->id,
            'credential_id' => 'Y3JlZGVudGlhbC1pZC1ub2JvZHktc2hvdWxkLXNlZQ',
            'source' => ['type' => 'public-key', 'publicKey' => 'a-cose-key-nobody-should-see', 'counter' => 3],
            'name' => 'MacBook',
        ]);

        Identity::create([
            'user_id' => $person->id,
            'provider' => 'google',
            'subject' => 'sub-1',
            'email' => 'sec@piju.test',
        ]);

        $minted = app(DeviceTokens::class)->mint($person->fresh(), 'My phone', [DeviceTokens::READ]);
        $token = (string) $minted->plainTextToken;

        $page = (string) $this->actingAs($person)->get('/account/security')->assertOk()->getContent();
        $json = (string) $this->actingAs($person)
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->getJson('/account/security')
            ->assertOk()
            ->getContent();

        foreach (
            [
                'the confirmed TOTP secret' => $secret,
                'the trusted browser’s token hash' => (string) $device->token_hash,
                'the passkey’s credential id' => (string) $passkey->credential_id,
                'a value out of the passkey’s source jsonb' => 'a-cose-key-nobody-should-see',
                'the minted device token' => $token,
                'the remember token' => 'a-remember-token-nobody-should-see',
            ] as $what => $value
        ) {
            $this->assertStringNotContainsString($value, $page, "{$what} is in the Inertia page body");
            $this->assertStringNotContainsString($value, $json, "{$what} is in the dialog's JSON body");
        }

        // And the tab still drew what it is supposed to: the row is there, and
        // it is the browser this request came from that is NOT flagged.
        $props = $this->pageProps($page);

        $this->assertCount(1, $props['devices']);
        $this->assertFalse($props['devices'][0]['isThis']);
        $this->assertCount(1, $props['passkeys']);
        $this->assertSame('MacBook', $props['passkeys'][0]['name']);
        $this->assertCount(1, $props['apiDevices']);
        $this->assertCount(1, $props['identities']);
    }

    public function test_an_expired_agent_row_is_hidden_and_the_lead_names_the_connector_url(): void
    {
        $person = $this->person();
        $tokens = app(DeviceTokens::class);

        $tokens->mint($person, 'Live agent', [DeviceTokens::MCP], now()->addDays(90));
        $tokens->mint($person, 'Lapsed agent', [DeviceTokens::MCP], now()->addDays(1));
        $this->travel(2)->days();

        $this->actingAs($person)->get('/account/security')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->has('apiDevices', 1)
                ->where('apiDevices.0.name', 'Live agent')
                ->where('labels.pairedLead', __('security.paired_lead'))
                ->where('connectUrl', url('/api/mcp')));
    }

    // ------------------------------------------------------------ sessions

    private function signedIn(User $person, string $id, string $agent, int $minutesAgo): void
    {
        DB::table('sessions')->insert([
            'id' => $id, 'user_id' => $person->id, 'ip_address' => '203.0.113.9',
            'user_agent' => $agent, 'payload' => 'x', 'last_activity' => now()->subMinutes($minutesAgo)->timestamp,
        ]);
    }

    public function test_the_sessions_list_names_browsers_and_phones_and_never_an_id_or_token(): void
    {
        $person = $this->person();
        $safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
        $chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

        $this->signedIn($person, 'secret-session-active', $safari, 1);
        $this->signedIn($person, 'secret-session-idle', $chrome, 60);
        $this->signedIn($person, 'secret-session-lapsed', $chrome, (int) config('session.lifetime') + 5);

        $tokens = app(DeviceTokens::class);
        $phone = $tokens->mint($person, 'My iPhone', [DeviceTokens::WRITE]);
        $tokens->mint($person, 'An agent', [DeviceTokens::MCP], now()->addDays(90));

        $response = $this->actingAs($person)->withHeaders(['X-Tasks-Panel' => '1'])->getJson('/account/security')->assertOk();
        $sessions = $response->json('sessions');

        $this->assertSame(['Safari on macOS', 'Chrome on Windows', 'My iPhone'], array_column($sessions, 'name'));
        $this->assertSame([true, false, false], array_column($sessions, 'active'));
        $this->assertSame(['key', 'name', 'meta', 'isThis', 'active', 'app'], array_keys($sessions[0]));
        $this->assertSame([false, false, true], array_column($sessions, 'app'));

        $body = (string) $response->getContent();
        $this->assertStringNotContainsString('secret-session', $body);
        $this->assertStringNotContainsString(explode('|', $phone->plainTextToken)[1], $body);
        $this->assertStringNotContainsString('An agent', json_encode($sessions));
    }

    public function test_logging_out_other_devices_needs_the_password_and_keeps_this_one(): void
    {
        $person = $this->person();
        $this->signedIn($person, 'other-browser', 'Firefox/130.0', 2);
        $token = $person->remember_token;

        $this->actingAs($person)->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson('/account/security/sessions/logout-others', ['current_password' => 'wrong'])
            ->assertStatus(422)->assertJsonValidationErrors('current_password');
        $this->assertTrue(DB::table('sessions')->where('id', 'other-browser')->exists());

        $answer = $this->actingAs($person)->withHeaders(['X-Tasks-Panel' => '1'])
            ->postJson('/account/security/sessions/logout-others', ['current_password' => self::PASSWORD])
            ->assertOk();

        $this->assertTrue($answer->json('ok'));
        $this->assertFalse(DB::table('sessions')->where('id', 'other-browser')->exists());
        $this->assertNotSame($token, $person->fresh()->remember_token);
    }

    public function test_a_remembered_browser_gets_a_fresh_cookie_and_the_old_one_dies(): void
    {
        $person = $this->person();
        $person->forceFill(['remember_token' => 'old-token'])->save();
        $recaller = auth()->guard()->getRecallerName();

        $response = $this->actingAs($person)->withHeaders(['X-Tasks-Panel' => '1'])
            ->withCredentials()->withCookie($recaller, $person->id . '|old-token|' . $person->password_hash)
            ->postJson('/account/security/sessions/logout-others', ['current_password' => self::PASSWORD])
            ->assertOk();

        $fresh = (string) $person->fresh()->remember_token;
        $this->assertNotSame('old-token', $fresh);
        $response->assertCookie($recaller);
        $this->assertStringContainsString('|' . $fresh . '|', (string) $response->getCookie($recaller)?->getValue());
    }
}
