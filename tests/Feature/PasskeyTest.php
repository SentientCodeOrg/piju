<?php

namespace Tests\Feature;

use App\Models\Passkey;
use App\Models\User;
use App\Services\Auth\TwoFactorService;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Tests\Support\SoftwareAuthenticator;
use Tests\TestCase;

/**
 * Passkeys: registering one, and signing in with one.
 *
 * ⚠️ EVERY TEST HERE DRIVES A REAL CEREMONY. `Tests\Support\SoftwareAuthenticator`
 * holds a P-256 key, assembles the CBOR the specification describes and signs
 * with it — because a test that hands the service a hand-written array checks
 * the JSON parsing and nothing else, and would pass identically against a
 * verifier that skipped the signature entirely.
 *
 * ⚠️ AND HALF OF THEM ARE THE AUTHENTICATOR LYING. A corrupted signature, a
 * replayed challenge, an origin from somewhere else, a counter that goes
 * backwards: each one is a check the library performs, and the only way to know
 * the check is wired up is to watch it refuse.
 *
 * @package Tests\Feature
 */
class PasskeyTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    /**
     * ⚠️ READ FROM THE APPLICATION RATHER THAN WRITTEN DOWN. With no host split
     * configured — which is the state a test run, CI and a local checkout are
     * all in — `PasskeyService` derives both the RP ID and the allowed origin
     * from the request, and the test client builds its requests from `APP_URL`.
     * Hardcoding `http://localhost` here passed on a machine whose APP_URL had
     * no port and failed on one whose APP_URL was `http://localhost:8000`, with
     * every test reporting the same "Invalid origin" — so the authenticator
     * asks the same source the service will.
     *
     * @return string
     */
    private function rpId(): string
    {
        return (string) parse_url((string) config('app.url'), PHP_URL_HOST);
    }

    /**
     * ⚠️ SCHEME, HOST AND PORT — the serialisation a browser writes into
     * clientDataJSON, which is what `getSchemeAndHttpHost()` produces and what
     * the ceremony compares against. A trailing slash or a path here would not
     * match.
     *
     * @return string
     */
    private function origin(): string
    {
        $parts = (array) parse_url((string) config('app.url'));

        return ($parts['scheme'] ?? 'http') . '://' . ($parts['host'] ?? 'localhost')
            . (isset($parts['port']) ? ':' . $parts['port'] : '');
    }

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('passkey-login|127.0.0.1');
    }

    /**
     * @param string $email
     * @param bool $withPassword
     * @return User
     */
    private function person(string $email = 'key@piju.test', bool $withPassword = true): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Key Holder',
            'full_name' => 'Key Holder',
            'email' => $email,
            'password_hash' => $withPassword ? Hash::make(self::PASSWORD) : null,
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
     * @return SoftwareAuthenticator
     */
    private function authenticator(): SoftwareAuthenticator
    {
        return new SoftwareAuthenticator($this->rpId(), $this->origin());
    }

    /**
     * Register a key for somebody who is signed in.
     *
     * @param User $user
     * @param SoftwareAuthenticator $device
     * @param string $name
     * @return \Illuminate\Testing\TestResponse
     */
    private function registerFor(User $user, SoftwareAuthenticator $device, string $name = 'Laptop')
    {
        $options = $this->actingAs($user)
            ->post('/account/security/passkeys/options')
            ->assertOk()
            ->json();

        return $this->actingAs($user)->postJson('/account/security/passkeys', [
            'name' => $name,
            'credential' => $device->register($options),
        ]);
    }

    // ------------------------------------------------------------ registering

    public function test_a_key_can_be_registered(): void
    {
        $person = $this->person();
        $device = $this->authenticator();

        $this->registerFor($person, $device)->assertOk()->assertJson(['ok' => true]);

        $stored = Passkey::where('user_id', $person->id)->first();

        $this->assertNotNull($stored);
        $this->assertSame('Laptop', $stored->name);
        $this->assertSame($device->credentialId(), $stored->credential_id);
    }

    /**
     * ⚠️ THE CHALLENGE IS THE ONLY THING MAKING A CEREMONY FRESH. Without a
     * pending one there is nothing to compare against, and a service that
     * accepted a credential anyway would accept a recorded one for ever.
     *
     * @return void
     */
    public function test_a_registration_with_no_pending_challenge_is_refused(): void
    {
        $person = $this->person();
        $device = $this->authenticator();

        $this->actingAs($person)->postJson('/account/security/passkeys', [
            'name' => 'Laptop',
            'credential' => $device->register(['challenge' => 'bmV2ZXItaXNzdWVk', 'user' => ['id' => 'bm9ib2R5']]),
        ])->assertStatus(422);

        $this->assertSame(0, Passkey::where('user_id', $person->id)->count());
    }

    public function test_a_guest_cannot_register_a_key(): void
    {
        $this->post('/account/security/passkeys/options')->assertRedirect();
        $this->assertGuest();
    }

    // -------------------------------------------------------------- signing in

    public function test_a_key_signs_somebody_in_with_no_password_at_all(): void
    {
        $person = $this->person();
        $device = $this->authenticator();
        $this->registerFor($person, $device);

        $this->post('/logout');
        $this->assertGuest();

        $options = $this->post('/passkey/options')->assertOk()->json();

        $this->postJson('/passkey/login', [
            'credential' => $device->assert($options['challenge']),
        ])->assertOk()->assertJson(['ok' => true]);

        $this->assertTrue(Auth::check());
        $this->assertSame($person->id, Auth::id());
    }

    /**
     * ⚠️ AND IT DOES NOT THEN ASK FOR A CODE. A passkey is two factors on its
     * own — something held, unlocked by something known or something you are —
     * so somebody with a key AND an authenticator app has set up two ways in,
     * not a two-step passkey.
     *
     * @return void
     */
    public function test_a_key_signs_in_even_when_the_account_has_two_factor(): void
    {
        $person = $this->person();
        app(TwoFactorService::class)->setEmailEnabled((int) $person->id, true);

        $device = $this->authenticator();
        $this->registerFor($person, $device);
        $this->post('/logout');

        $options = $this->post('/passkey/options')->json();

        $this->postJson('/passkey/login', [
            'credential' => $device->assert($options['challenge']),
        ])->assertOk();

        $this->assertTrue(Auth::check());
        $this->assertSame($person->id, Auth::id());
    }

    public function test_the_last_used_stamp_is_written(): void
    {
        $person = $this->person();
        $device = $this->authenticator();
        $this->registerFor($person, $device);

        $this->assertNull(Passkey::where('user_id', $person->id)->first()->last_used_at);

        $this->post('/logout');
        $options = $this->post('/passkey/options')->json();
        $this->postJson('/passkey/login', ['credential' => $device->assert($options['challenge'])]);

        $this->assertNotNull(Passkey::where('user_id', $person->id)->first()->last_used_at);
    }

    // -------------------------------------------------------- remembering

    /**
     * ⚠️ THE RECALLER COOKIE, NOT THE SESSION COOKIE. The session survives a
     * sign-in either way, for the plain `SESSION_LIFETIME` — thirty days
     * (43200 minutes); the recaller is what stretches that to four hundred
     * (`CookieJar::forever()` is 576000 minutes, not five years), and until
     * this batch this door never armed it at all — whoever came in this way
     * got the thirty-day session on the product, whatever the "keep me signed
     * in" box said.
     *
     * @return void
     */
    public function test_remember_checked_arms_the_recaller_cookie(): void
    {
        $person = $this->person();
        $device = $this->authenticator();
        $this->registerFor($person, $device);
        $this->post('/logout');

        $options = $this->post('/passkey/options')->assertOk()->json();

        $response = $this->postJson('/passkey/login', [
            'credential' => $device->assert($options['challenge']),
            'remember' => true,
        ])->assertOk();

        $response->assertCookie(Auth::guard('web')->getRecallerName());
        $this->assertNotNull($person->fresh()->remember_token);
    }

    /**
     * ⚠️ THIS PASSES IDENTICALLY AGAINST THE REVERTED CODE, and that is not a
     * gap. Before this batch `Auth::login($user)` armed no recaller for
     * anybody off this door, ticked or not — an unticked box leaving the
     * cookie absent was already true. This pins the OTHER rule
     * (`$request->boolean('remember')` must not become unconditional), not
     * evidence that the fix above works; `test_remember_checked_arms_the_recaller_cookie`
     * is the one that would fail against the reverted code.
     *
     * @return void
     */
    public function test_remember_left_unticked_leaves_the_recaller_cookie_absent(): void
    {
        $person = $this->person();
        $device = $this->authenticator();
        $this->registerFor($person, $device);
        $this->post('/logout');

        $options = $this->post('/passkey/options')->assertOk()->json();

        $response = $this->postJson('/passkey/login', [
            'credential' => $device->assert($options['challenge']),
        ])->assertOk();

        $response->assertCookieMissing(Auth::guard('web')->getRecallerName());
    }

    // ------------------------------------------------- the authenticator lying

    public function test_a_corrupted_signature_is_refused(): void
    {
        $person = $this->person();
        $device = $this->authenticator();
        $this->registerFor($person, $device);
        $this->post('/logout');

        $options = $this->post('/passkey/options')->json();

        $this->postJson('/passkey/login', [
            'credential' => $device->assert($options['challenge'], corruptSignature: true),
        ])->assertStatus(422);

        $this->assertGuest();
    }

    /**
     * ⚠️ A RECORDED SIGN-IN MUST NOT WORK TWICE. The challenge is pulled from
     * the session on first use, so the second presentation has nothing to be
     * checked against.
     *
     * @return void
     */
    public function test_a_replayed_assertion_is_refused(): void
    {
        $person = $this->person();
        $device = $this->authenticator();
        $this->registerFor($person, $device);
        $this->post('/logout');

        $options = $this->post('/passkey/options')->json();
        $assertion = $device->assert($options['challenge']);

        $this->postJson('/passkey/login', ['credential' => $assertion])->assertOk();
        $this->post('/logout');

        $this->postJson('/passkey/login', ['credential' => $assertion])->assertStatus(422);
        $this->assertGuest();
    }

    /**
     * ⚠️ THE ORIGIN IS WHAT STOPS A PAGE ON ANOTHER DOMAIN DRIVING THIS. A
     * ceremony that did not check it would let any site anybody visits ask
     * their authenticator for a signature over our challenge.
     *
     * @return void
     */
    public function test_an_assertion_from_another_origin_is_refused(): void
    {
        $person = $this->person();
        $device = $this->authenticator();
        $this->registerFor($person, $device);
        $this->post('/logout');

        $options = $this->post('/passkey/options')->json();

        $this->postJson('/passkey/login', [
            'credential' => $device->assert($options['challenge'], origin: 'https://evil.example'),
        ])->assertStatus(422);

        $this->assertGuest();
    }

    /**
     * ⚠️ A COUNTER THAT DOES NOT MOVE IS A CLONED KEY. The authenticator
     * increments it on every use; a value at or below the stored one means two
     * devices are answering for one credential.
     *
     * @return void
     */
    public function test_a_counter_that_goes_backwards_is_refused(): void
    {
        $person = $this->person();
        $device = $this->authenticator();
        $this->registerFor($person, $device);
        $this->post('/logout');

        // One good sign-in, which moves the stored counter.
        $options = $this->post('/passkey/options')->json();
        $this->postJson('/passkey/login', ['credential' => $device->assert($options['challenge'])])
            ->assertOk();
        $this->post('/logout');

        // Then one claiming a counter it has already passed.
        $options = $this->post('/passkey/options')->json();
        $this->postJson('/passkey/login', [
            'credential' => $device->assert($options['challenge'], counter: 0),
        ])->assertStatus(422);

        $this->assertGuest();
    }

    public function test_an_unregistered_key_signs_nobody_in(): void
    {
        $this->person();
        $stranger = $this->authenticator();

        $options = $this->post('/passkey/options')->json();

        $this->postJson('/passkey/login', [
            'credential' => $stranger->assert($options['challenge']),
        ])->assertStatus(422);

        $this->assertGuest();
    }

    /**
     * ⚠️ THE CREDENTIAL STAYS VALID FOR EVER ONCE REGISTERED; whether the
     * account may still be signed into is a separate question, asked last.
     *
     * @return void
     */
    public function test_a_deactivated_account_cannot_sign_in_with_its_key(): void
    {
        $person = $this->person();
        $device = $this->authenticator();
        $this->registerFor($person, $device);
        $this->post('/logout');

        $person->forceFill(['is_active' => false])->save();

        $options = $this->post('/passkey/options')->json();

        $this->postJson('/passkey/login', [
            'credential' => $device->assert($options['challenge']),
        ])->assertStatus(422);

        $this->assertGuest();
    }

    // ---------------------------------------------------------------- removing

    public function test_a_key_can_be_removed(): void
    {
        $person = $this->person();
        $device = $this->authenticator();
        $this->registerFor($person, $device);

        $key = Passkey::where('user_id', $person->id)->firstOrFail();

        $this->actingAs($person)
            ->post('/account/security/passkeys/' . $key->id . '/delete')
            ->assertRedirect();

        $this->assertSame(0, Passkey::where('user_id', $person->id)->count());
    }

    /**
     * ⚠️ THE ANSWER CARRIES THE FINISHED ROW, AND THAT IS WHAT REPLACED A
     * RELOAD. `security-passkeys.js:224` ended the ceremony with
     * `window.location.reload()` — which inside the settings dialog destroyed
     * the dialog — because the list was server-rendered and a new key changes
     * the "last way in" rule for every other row on it. The React container
     * appends this row instead, so the sentences on it are finished here like
     * every other sentence on the tab.
     *
     * ⚠️ AND `source` IS NOT IN IT. `Passkey` declares no `$hidden` at all, so
     * a model handed back whole would carry the COSE public key, the AAGUID
     * and the signature counter with it.
     *
     * @return void
     */
    public function test_a_registered_key_comes_back_as_a_finished_row_rather_than_a_reload(): void
    {
        $person = $this->person();
        $device = $this->authenticator();

        $response = $this->registerFor($person, $device, 'MacBook')->assertOk();

        $stored = Passkey::where('user_id', $person->id)->firstOrFail();

        $response->assertJsonPath('ok', true);
        $response->assertJsonPath('message', __('security.passkeys_added'));
        $response->assertJsonPath('passkey.key', (string) $stored->id);
        $response->assertJsonPath('passkey.name', 'MacBook');
        $response->assertJsonPath(
            'passkey.deleteUrl',
            url('/account/security/passkeys/' . $stored->id . '/delete')
        );

        $this->assertStringContainsString(
            (string) __('security.passkeys_never_used'),
            (string) $response->json('passkey.meta')
        );

        $body = (string) $response->getContent();

        $this->assertStringNotContainsString('"source"', $body);
        $this->assertStringNotContainsString($device->credentialId(), $body);
    }

    /**
     * ⚠️ NOT IF IT IS THE ONLY WAY IN. Somebody who has a key and no password
     * has one door, and the Remove button is beside it.
     *
     * @return void
     */
    public function test_the_only_way_in_cannot_be_removed(): void
    {
        $person = $this->person('nopassword@piju.test', withPassword: false);
        $device = $this->authenticator();
        $this->registerFor($person, $device);

        $key = Passkey::where('user_id', $person->id)->firstOrFail();

        $this->actingAs($person)
            ->post('/account/security/passkeys/' . $key->id . '/delete')
            ->assertSessionHasErrors('passkey');

        $this->assertSame(1, Passkey::where('user_id', $person->id)->count());
    }

    public function test_a_second_key_makes_the_first_removable(): void
    {
        $person = $this->person('nopassword2@piju.test', withPassword: false);

        $first = $this->authenticator();
        $this->registerFor($person, $first, 'Phone');

        $second = $this->authenticator();
        $this->registerFor($person, $second, 'Laptop');

        $key = Passkey::where('user_id', $person->id)->where('name', 'Phone')->firstOrFail();

        $this->actingAs($person)
            ->post('/account/security/passkeys/' . $key->id . '/delete')
            ->assertRedirect();

        $this->assertSame(1, Passkey::where('user_id', $person->id)->count());
    }

    /**
     * ⚠️ AND THE DIALOG IS TOLD IN A SHAPE IT CAN READ. `settingsSaved()`
     * decides `ok` from the flash TYPE and never sees the error bag, so a
     * refusal that only set the bag answered `ok: true` to the one caller that
     * cannot see the page the bag was drawn on. `refused()` sets both and
     * echoes the bag into the answer, which is what puts the sentence beside
     * the list rather than only in a toast.
     *
     * @return void
     */
    public function test_the_dialog_is_told_the_only_way_in_cannot_be_removed(): void
    {
        $person = $this->person('nopassword3@piju.test', withPassword: false);
        $this->registerFor($person, $this->authenticator());

        $key = Passkey::where('user_id', $person->id)->firstOrFail();

        $this->actingAs($person)
            ->post('/account/security/passkeys/' . $key->id . '/delete', [], ['X-Tasks-Panel' => '1'])
            ->assertOk()
            ->assertJsonPath('ok', false)
            ->assertJsonPath('status', 'danger')
            ->assertJsonPath('message', __('security.passkeys_last_way_in'))
            ->assertJsonPath('errors.passkey.0', __('security.passkeys_last_way_in'));

        $this->assertSame(1, Passkey::where('user_id', $person->id)->count());
    }

    /**
     * ⚠️ SOMEBODY ELSE'S KEY IS A 404, NOT A 403. A 403 confirms the row
     * exists, which is the same leak a space's 404 exists to avoid.
     *
     * @return void
     */
    public function test_one_person_cannot_remove_anothers_key(): void
    {
        $owner = $this->person('owner@piju.test');
        $this->registerFor($owner, $this->authenticator());

        $other = $this->person('other@piju.test');
        $key = Passkey::where('user_id', $owner->id)->firstOrFail();

        $this->actingAs($other)
            ->post('/account/security/passkeys/' . $key->id . '/delete')
            ->assertNotFound();

        $this->assertSame(1, Passkey::where('user_id', $owner->id)->count());
    }
}
