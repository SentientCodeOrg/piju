<?php

namespace Tests\Feature;

use App\Models\TwoFactorSetting;
use App\Models\User;
use App\Services\Api\DeviceTokens;
use App\Services\Auth\TwoFactorService;
use App\Support\AppHandoff;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Inertia\Testing\AssertableInertia;
use Laravel\Sanctum\PersonalAccessToken;
use PragmaRX\Google2FA\Google2FA;
use Tests\TestCase;

/**
 * Signing a phone in: the password door, and the browser handoff.
 *
 * ⚠️ THE CLAIMS WORTH TESTING HERE ARE THE NEGATIVE ONES. That a correct
 * password mints a token is the easy half; that a correct password mints
 * NOTHING when a second factor is set up, that a handoff code is worthless
 * without the verifier it was bound to, and that neither door will tell a
 * stranger whether an address has an account, are what this endpoint is for.
 *
 * @package Tests\Feature
 */
class AppSignInTest extends TestCase
{
    private const PASSWORD = 'correct-horse-battery';
    private const VERIFIER = 'iEuBg2GTPRy1UUlyaN9tR5Vb6iEV0zC2xVcXqAHUxKQpm3nS4tLbW7dZeR8cQ1sY';

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('phone@piju.test|127.0.0.1');
    }

    /**
     * @param bool $active
     * @param string $email
     * @return User
     */
    private function person(bool $active = true, string $email = 'phone@piju.test'): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Phone Owner',
            'full_name' => 'Phone Owner',
            'email' => $email,
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => $active,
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
     * @return string
     */
    private function withTotp(User $user): string
    {
        $service = app(TwoFactorService::class);
        $secret = $service->newSecret();

        $service->stageSecret((int) $user->id, $secret);
        TwoFactorSetting::where('user_id', $user->id)->update(['totp_confirmed_at' => now()]);

        return $secret;
    }

    // ------------------------------------------------------ the password door

    public function test_a_password_mints_a_token_that_can_read_and_write(): void
    {
        $person = $this->person();

        $answer = $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'device_name' => 'Alessandro’s iPhone',
        ]);

        $answer->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('abilities', [DeviceTokens::READ, DeviceTokens::WRITE]);

        $token = PersonalAccessToken::findToken((string) $answer->json('token'));

        $this->assertNotNull($token);
        $this->assertSame('Alessandro’s iPhone', $token->name);
        $this->assertSame((int) $person->id, (int) $token->tokenable_id);
    }

    /**
     * ⚠️ NEVER `['*']`. The whole reason `DeviceTokens` exists is that
     * `createToken('name')` mints the entire account.
     *
     * @return void
     */
    public function test_a_read_only_device_gets_read_only(): void
    {
        $person = $this->person();

        $answer = $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'device_name' => 'A borrowed tablet',
            'abilities' => [DeviceTokens::READ],
        ])->assertOk();

        $this->assertSame([DeviceTokens::READ], $answer->json('abilities'));

        $token = PersonalAccessToken::findToken((string) $answer->json('token'));

        $this->assertSame([DeviceTokens::READ], $token->abilities);
    }

    public function test_asking_for_write_alone_gets_read_as_well(): void
    {
        $person = $this->person();

        // A token holding `tasks:write` and not `tasks:read` could post a batch
        // and could not sync — unable to see the board it was writing to.
        $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'device_name' => 'Phone',
            'abilities' => [DeviceTokens::WRITE],
        ])->assertOk()->assertJsonPath('abilities', [DeviceTokens::READ, DeviceTokens::WRITE]);
    }

    public function test_a_wrong_password_mints_nothing_and_says_only_that(): void
    {
        $person = $this->person();

        $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => 'not-the-password',
            'device_name' => 'Phone',
        ])->assertStatus(422)->assertJsonPath('error.code', 'credentials_invalid');

        $this->assertSame(0, PersonalAccessToken::count());
    }

    /**
     * ⚠️ THE SAME SENTENCE, BECAUSE TELLING THEM APART TURNS THIS ENDPOINT INTO
     * A WAY TO ASK WHICH ADDRESSES HAVE ACCOUNTS HERE.
     *
     * @return void
     */
    public function test_an_unknown_address_and_a_wrong_password_answer_alike(): void
    {
        $person = $this->person();

        $wrong = $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => 'not-the-password',
            'device_name' => 'Phone',
        ])->assertStatus(422);

        $unknown = $this->postJson('/api/v1/tokens', [
            'email' => 'nobody@piju.test',
            'password' => 'not-the-password',
            'device_name' => 'Phone',
        ])->assertStatus(422);

        $this->assertSame($wrong->json('error.message'), $unknown->json('error.message'));
        $this->assertSame($wrong->json('error.code'), $unknown->json('error.code'));
    }

    public function test_a_suspended_account_fails_the_same_way_as_a_wrong_password(): void
    {
        $person = $this->person(false, 'suspended@piju.test');

        $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'device_name' => 'Phone',
        ])->assertStatus(422)->assertJsonPath('error.code', 'credentials_invalid');

        $this->assertSame(0, PersonalAccessToken::count());
    }

    /**
     * ⚠️ THE TWO ANSWERS THIS DOOR GIVES MOST OFTEN NOW CARRY A CODE. They were
     * thrown by the form request the web door shares, so they arrived in
     * Laravel's `{message, errors}` while every other refusal from the same
     * endpoint used `{success, error: {code}}` — a client branching on
     * `error.code` had nothing to branch on for a wrong password or a lockout,
     * and could not tell "try again" from "wait a minute".
     *
     * @return void
     */
    public function test_the_lockout_says_so_in_the_apis_own_shape(): void
    {
        $person = $this->person();

        for ($try = 0; $try < 12; $try++) {
            $answer = $this->postJson('/api/v1/tokens', [
                'email' => $person->email,
                'password' => 'not-the-password',
                'device_name' => 'Phone',
            ]);

            if ($answer->status() === 429) {
                $answer->assertJsonPath('error.code', 'sign_in_too_many');
                $this->assertIsInt($answer->json('error.seconds'));
                $this->assertSame(0, PersonalAccessToken::count());

                return;
            }
        }

        $this->fail('twelve wrong passwords never produced a lockout');
    }

    public function test_a_device_name_is_required_so_the_revoke_list_reads_as_one(): void
    {
        $person = $this->person();

        $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
        ])->assertStatus(422)->assertJsonValidationErrors('device_name');
    }

    // -------------------------------------------------------- the second factor

    /**
     * ⚠️ THE ONE THAT MATTERS ON THIS DOOR. A second factor that an API caller
     * can skip is not a second factor.
     *
     * @return void
     */
    public function test_a_correct_password_mints_nothing_when_a_second_factor_is_set_up(): void
    {
        $person = $this->person();
        $this->withTotp($person);

        $answer = $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'device_name' => 'Phone',
        ]);

        $answer->assertStatus(401)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error.code', 'two_factor_required');

        $this->assertNotEmpty($answer->json('error.challenge'));
        $this->assertSame(0, PersonalAccessToken::count());
    }

    public function test_the_code_finishes_the_sign_in(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $challenge = $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'device_name' => 'Phone',
        ])->json('error.challenge');

        $answer = $this->postJson('/api/v1/tokens/two-factor', [
            'challenge' => $challenge,
            'code' => (new Google2FA())->getCurrentOtp($secret),
        ])->assertOk();

        $this->assertNotNull(PersonalAccessToken::findToken((string) $answer->json('token')));
    }

    public function test_a_wrong_code_mints_nothing(): void
    {
        $person = $this->person();
        $this->withTotp($person);

        $challenge = $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'device_name' => 'Phone',
        ])->json('error.challenge');

        $this->postJson('/api/v1/tokens/two-factor', ['challenge' => $challenge, 'code' => '000000'])
            ->assertStatus(422)
            ->assertJsonPath('error.code', 'two_factor_invalid');

        $this->assertSame(0, PersonalAccessToken::count());
    }

    /**
     * ⚠️ A CHALLENGE THAT SURVIVED ITS OWN SUCCESS IS A SECOND TOKEN FOR ONE
     * PASSWORD.
     *
     * @return void
     */
    public function test_a_challenge_is_spent_once(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $challenge = $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'device_name' => 'Phone',
        ])->json('error.challenge');

        $code = (new Google2FA())->getCurrentOtp($secret);

        $this->postJson('/api/v1/tokens/two-factor', ['challenge' => $challenge, 'code' => $code])->assertOk();

        $this->postJson('/api/v1/tokens/two-factor', ['challenge' => $challenge, 'code' => $code])
            ->assertStatus(401)
            ->assertJsonPath('error.code', 'two_factor_unknown');

        $this->assertSame(1, PersonalAccessToken::count());
    }

    public function test_a_challenge_nobody_minted_is_refused(): void
    {
        $this->postJson('/api/v1/tokens/two-factor', ['challenge' => str_repeat('a', 40), 'code' => '000000'])
            ->assertStatus(401)
            ->assertJsonPath('error.code', 'two_factor_unknown');
    }

    /**
     * ⚠️ AN ENDPOINT THAT TOOK A CODE BESIDE AN EMAIL WOULD BE A SECOND WAY TO
     * GUESS CODES AGAINST ANY ACCOUNT, WITH NO PASSWORD IN THE WAY.
     *
     * @return void
     */
    public function test_the_code_endpoint_names_no_account_of_its_own(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $this->postJson('/api/v1/tokens/two-factor', [
            'email' => $person->email,
            'code' => (new Google2FA())->getCurrentOtp($secret),
        ])->assertStatus(422)->assertJsonValidationErrors('challenge');
    }

    // ---------------------------------------------------- the browser handoff

    public function test_a_signed_in_browser_hands_the_app_a_code(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)
            ->get('/login/app?code_challenge=' . $challenge)
            ->assertRedirect(route('login.app.confirm'));

        $this->get('/login/app/confirm')->assertOk();

        $this->assertStringStartsWith('piju://auth?code=', $this->allow());
    }

    public function test_dev_desktop_handoff_uses_its_own_fixed_scheme(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)
            ->get('/login/app/dev?code_challenge=' . $challenge . '&next=evil://auth')
            ->assertRedirect(route('login.app.confirm'));

        $this->assertStringStartsWith('piju-dev://auth?code=', $this->allow());
    }

    /**
     * ⚠️ THE GET MINTS NOTHING, AND THAT IS THE WHOLE FIX. The `code_challenge`
     * comes out of a query string, so PKCE binds the code to whoever STARTED
     * the flow and proves nothing about whether this person wanted them to have
     * it — any application on the device may claim `piju://` and open the system
     * browser here. While a signed-in browser answered that GET with a code, an
     * app the reader had never agreed to could take a read+write token with
     * nothing drawn on screen and nothing pressed.
     *
     * @return void
     */
    public function test_opening_the_url_alone_hands_over_nothing(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $answer = $this->actingAs($person)->get('/login/app?code_challenge=' . $challenge);

        $this->assertStringNotContainsString('piju://', (string) $answer->headers->get('Location'));
        $this->assertSame(0, PersonalAccessToken::count());
    }

    /**
     * ⚠️ AND SAYING NO SPENDS THE FLOW. A refusal that left the challenge in the
     * session would be a refusal somebody could walk back by pressing Back.
     *
     * @return void
     */
    public function test_refusing_hands_over_nothing_and_cannot_be_walked_back(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get('/login/app?code_challenge=' . $challenge);

        $this->post('/login/app/confirm', ['decision' => 'deny'])
            ->assertRedirect(route('login.app.declined'));

        $this->assertSame(0, PersonalAccessToken::count());

        $this->post('/login/app/confirm', ['decision' => 'allow'])
            ->assertRedirect(route('login'));

        $this->assertSame(0, PersonalAccessToken::count());
    }

    /**
     * ⚠️ THE CONSENT PAGE IS BEHIND `auth`, because a guest reaching it is a
     * guest who could be shown a button that hands over somebody else's
     * account the moment they sign in.
     *
     * @return void
     */
    public function test_the_consent_page_is_not_for_guests(): void
    {
        $this->get('/login/app/confirm')->assertRedirect(route('login'));
        $this->post('/login/app/confirm', ['decision' => 'allow'])->assertRedirect(route('login'));
    }

    /**
     * ⚠️ AN ARRAY IS A REFUSAL, NOT A 500. `?code_challenge[]=x` reached a
     * `(string)` cast, and "Array to string conversion" on the unauthenticated
     * sign-in host is a 500 where the honest answer is the same refusal every
     * other unreadable challenge gets.
     *
     * @return void
     */
    public function test_an_array_challenge_is_refused_rather_than_fatal(): void
    {
        $this->get('/login/app?code_challenge[]=x')->assertRedirect(route('login'));
    }

    public function test_the_code_is_worth_nothing_without_its_verifier(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get('/login/app?code_challenge=' . $challenge);

        $code = $this->codeFrom($this->allow());

        // What an application that claimed `piju://` first would have: the code
        // and nothing else.
        $this->postJson('/api/v1/tokens/exchange', [
            'code' => $code,
            'code_verifier' => str_repeat('b', 64),
            'device_name' => 'A thief',
        ])->assertStatus(401)->assertJsonPath('error.code', 'handoff_unusable');

        $this->assertSame(0, PersonalAccessToken::count());
    }

    public function test_the_verifier_trades_the_code_for_a_token_once(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get('/login/app?code_challenge=' . $challenge);

        $code = $this->codeFrom($this->allow());

        $answer = $this->postJson('/api/v1/tokens/exchange', [
            'code' => $code,
            'code_verifier' => self::VERIFIER,
            'device_name' => 'Phone',
        ])->assertOk();

        $this->assertNotNull(PersonalAccessToken::findToken((string) $answer->json('token')));

        // ⚠️ SPENT. A code that could be exchanged twice is a code worth
        // stealing after it has already been used.
        $this->postJson('/api/v1/tokens/exchange', [
            'code' => $code,
            'code_verifier' => self::VERIFIER,
            'device_name' => 'Phone',
        ])->assertStatus(401);
    }

    /**
     * ⚠️ A WRONG VERIFIER SPENDS THE CODE TOO. It is either a bug or an
     * interception, and neither deserves a second attempt at the same code.
     *
     * @return void
     */
    public function test_a_failed_exchange_burns_the_code(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get('/login/app?code_challenge=' . $challenge);

        $code = $this->codeFrom($this->allow());

        $this->postJson('/api/v1/tokens/exchange', [
            'code' => $code, 'code_verifier' => str_repeat('b', 64), 'device_name' => 'A thief',
        ])->assertStatus(401);

        $this->postJson('/api/v1/tokens/exchange', [
            'code' => $code, 'code_verifier' => self::VERIFIER, 'device_name' => 'Phone',
        ])->assertStatus(401);
    }

    public function test_a_flow_with_no_usable_challenge_hands_out_nothing(): void
    {
        $person = $this->person();

        foreach (['', 'short', str_repeat('a', 200), 'has spaces in it'] as $bad) {
            $this->actingAs($person)
                ->get('/login/app?code_challenge=' . urlencode($bad))
                ->assertRedirect(route('login'));
        }
    }

    /**
     * ⚠️ THE WHOLE POINT OF THE ROUTE CONSTRAINT. `/login/app` matched
     * `/login/{provider}` before it was narrowed to the declared slugs, so this
     * route was read as a provider called "app" and answered "that way of
     * signing in is not available" — a true sentence about the wrong thing.
     *
     * @return void
     */
    public function test_the_app_door_is_not_swallowed_by_the_provider_route(): void
    {
        $this->assertSame('login.app', app('router')->getRoutes()->match(
            \Illuminate\Http\Request::create('/login/app', 'GET')
        )->getName());
    }

    /**
     * ⚠️ THE DESTINATION IS CONFIGURATION AND THE PATH THE REQUEST TOOK, NEVER
     * A PARAMETER. An open redirect on the host that takes the password is the
     * one that gets used.
     *
     * @return void
     */
    public function test_the_handoff_ignores_anywhere_the_request_asks_to_go(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get(
            '/login/app?code_challenge=' . $challenge
            . '&next=https://evil.test&redirect_uri=https://evil.test&intended=https://evil.test'
        );

        $to = $this->allow();

        $this->assertStringStartsWith('piju://auth?code=', $to);
        $this->assertStringNotContainsString('evil.test', $to);
    }

    /**
     * A guest is sent to sign in, and lands back at the app afterwards — which
     * is what makes password, second factor, passkey, Google and Apple all work
     * on the phone without any of them knowing the phone exists.
     *
     * @return void
     */
    public function test_a_guest_signs_in_first_and_is_handed_back_afterwards(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->get('/login/app?code_challenge=' . $challenge)->assertRedirect(route('login'));

        $this->post('/login', [
            'email' => $person->email,
            'password' => self::PASSWORD,
        ])->assertRedirect(route('login.app.confirm'));

        $this->assertStringStartsWith('piju://auth?code=', $this->allow());
    }

    // --------------------------------------------- the confirm/declined screens

    /**
     * ⚠️ THE GUEST-SCREEN ASSERTIONS FOR THESE TWO PATHS LIVE HERE, NOT IN
     * `GuestScreenTest` — batch 3's own brief, so the file that owns
     * `AppSignInController` is the file that proves what it renders.
     *
     * @return void
     */
    public function test_the_consent_page_renders_through_the_guest_screen_naming_the_account(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get('/login/app?code_challenge=' . $challenge);

        $this->get('/login/app/confirm')
            // The guest document, not `inertia.blade.php`: this page is served
            // to somebody with a session but no shell, and the root view is
            // chosen per response by `RendersGuestScreen::guestScreen()`.
            ->assertViewIs('inertia-auth')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/AppConfirm')
                ->where('accountLine', __('auth.app_confirm_account', ['name' => 'Phone Owner']))
                ->where('action', route('login.app.decide'))
                ->where('chrome', null)
                ->where('settings', null));
    }

    public function test_the_consent_page_cannot_be_framed(): void
    {
        $person = $this->person();

        $this->actingAs($person)->get('/login/app?code_challenge=' . AppHandoff::challengeFor(self::VERIFIER));

        $this->get('/login/app/confirm')
            ->assertOk()
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Content-Security-Policy', "frame-ancestors 'none'");
        $version = (string) app(\App\Http\Middleware\HandleInertiaRequests::class)->version(request());

        $this->get('/login/app/confirm', ['X-Inertia' => 'true', 'X-Inertia-Version' => $version])
            ->assertOk()
            ->assertHeader('X-Inertia', 'true')
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Content-Security-Policy', "frame-ancestors 'none'");
    }

    /**
     * ⚠️ THE EMAIL FALLS BACK IN FOR THE NAME, NOT THE OTHER WAY ROUND. The
     * controller reads `Auth::user()?->name ?? ''` first and only falls back to
     * the address when that is empty — this account's `full_name`/`name` are
     * both set in {@see person()}, so a row that later ships with no display
     * name is what this test would actually catch.
     *
     * @return void
     */
    public function test_the_consent_page_names_the_account_email_when_it_has_no_name(): void
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => '',
            'full_name' => '',
            'email' => 'nameless@piju.test',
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

        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs(User::findOrFail($id))->get('/login/app?code_challenge=' . $challenge);

        $this->get('/login/app/confirm')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/AppConfirm')
                ->where('accountLine', __('auth.app_confirm_account', ['name' => 'nameless@piju.test'])));
    }

    public function test_the_declined_page_renders_through_the_guest_screen(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get('/login/app?code_challenge=' . $challenge);

        $this->post('/login/app/confirm', ['decision' => 'deny']);

        $this->get(route('login.app.declined'))
            ->assertViewIs('inertia-auth')
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/AppDeclined')
                ->where('body', __('auth.app_declined_body'))
                ->where('chrome', null)
                ->where('settings', null));
    }

    // ------------------------------------------------------- the passkey hint

    /**
     * ⚠️ THE PHONE'S BUTTON SAYS "USE A PASSKEY", SO THE PAGE HAS TO LEAD WITH
     * ONE. Without the hint the app's passkey button opened the ordinary form,
     * where a passkey is the fourth control down — a button that does not do
     * what it says.
     *
     * @return void
     */
    public function test_the_app_may_ask_the_sign_in_page_to_lead_with_a_passkey(): void
    {
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->get('/login/app?code_challenge=' . $challenge . '&hint=passkey')
            ->assertRedirect(route('login'))
            ->assertSessionHas(AppHandoff::PASSKEY_HINT);

        // ⚠️ A PROP, NOT A `data-` ATTRIBUTE, SINCE BATCH 1 CROSSED `/login`.
        // `data-passkey-autostart` was the Blade attribute; the React screen
        // carries the identical fact as `passkey.autostart` on the page.
        $this->get(route('login'))
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Login')
                ->where('passkey.autostart', true));
    }

    /**
     * ⚠️ A HINT AND NOT AN INSTRUCTION. Every other value is the ordinary form,
     * for the same reason an unknown provider slug is: from outside, "not a
     * thing" and "not configured here" must look alike.
     *
     * @return void
     */
    public function test_an_unrecognised_hint_is_the_ordinary_sign_in_page(): void
    {
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->get('/login/app?code_challenge=' . $challenge . '&hint=magic')
            ->assertRedirect(route('login'))
            ->assertSessionMissing(AppHandoff::PASSKEY_HINT);

        $this->get(route('login'))
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/Login')
                ->where('passkey.autostart', false));
    }

    /**
     * ⚠️ THE HINT IS COMPARED, NEVER RENDERED, AND THIS IS THE CLAIM THAT
     * MATTERS. `?hint=` rides a URL any application on the device may open, on
     * the one host that takes a password; a value that reached the markup would
     * be an injection there. The controller matches it against a literal and
     * flashes a boolean, so there is nothing of the request's to echo.
     *
     * @return void
     */
    public function test_the_hint_is_matched_against_a_literal_and_never_rendered(): void
    {
        $challenge = AppHandoff::challengeFor(self::VERIFIER);
        $payload = '"><script>alert(1)</script>';

        $this->get('/login/app?code_challenge=' . $challenge . '&hint=' . urlencode($payload))
            ->assertRedirect(route('login'))
            ->assertSessionMissing(AppHandoff::PASSKEY_HINT);

        $this->get(route('login'))->assertOk()->assertDontSee('alert(1)', false);
    }

    /**
     * ⚠️ THE SAME ARRAY THAT WAS A 500 ON `code_challenge`. `?hint[]=x` hands an
     * array to anything that casts, and this route is the unauthenticated
     * sign-in host, where the intended answer is the ordinary page.
     *
     * @return void
     */
    public function test_an_array_hint_is_ignored_rather_than_fatal(): void
    {
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->get('/login/app?code_challenge=' . $challenge . '&hint[]=passkey')
            ->assertRedirect(route('login'))
            ->assertSessionMissing(AppHandoff::PASSKEY_HINT);
    }

    public function test_a_second_factor_still_stands_between_the_app_and_a_token(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->get('/login/app?code_challenge=' . $challenge);

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect('/two-factor-challenge');

        $this->post('/two-factor-challenge', [
            'code' => (new Google2FA())->getCurrentOtp($secret),
        ])->assertRedirect(route('login.app.confirm'));

        $this->assertStringStartsWith('piju://auth?code=', $this->allow());
    }

    /**
     * ⚠️ A VERIFIER IS NOT A CHALLENGE, AND ITS ALPHABET IS WIDER. RFC 7636's
     * unreserved set carries `.` and `~`; the challenge, being
     * `base64url(sha256(verifier))`, never can. Checking the verifier against
     * the challenge's pattern refused every conformant client that happened to
     * draw one of those two characters — and refused it after the code had
     * already been spent, so there was nothing to try again with.
     *
     * @return void
     */
    public function test_a_verifier_may_use_the_whole_rfc_alphabet(): void
    {
        $person = $this->person();
        $verifier = str_repeat('a', 60) . '-._~';
        $challenge = AppHandoff::challengeFor($verifier);

        $this->assertNotNull($challenge);

        $this->actingAs($person)->get('/login/app?code_challenge=' . $challenge);

        $this->postJson('/api/v1/tokens/exchange', [
            'code' => $this->codeFrom($this->allow()),
            'code_verifier' => $verifier,
            'device_name' => 'Phone',
        ])->assertOk();
    }

    /**
     * ⚠️ A VERIFIER THAT IS NOT EVEN THE RIGHT SHAPE HAS PROVED NOTHING ABOUT
     * ANYBODY, so it must not spend the code. A wrong-but-well-formed verifier
     * still burns it — that is an interception — but a client-side typo should
     * not cost a sign-in that has to be started again from the app.
     *
     * @return void
     */
    public function test_a_malformed_verifier_does_not_burn_the_code(): void
    {
        $person = $this->person();
        $challenge = AppHandoff::challengeFor(self::VERIFIER);

        $this->actingAs($person)->get('/login/app?code_challenge=' . $challenge);

        $code = $this->codeFrom($this->allow());

        $this->postJson('/api/v1/tokens/exchange', [
            'code' => $code,
            'code_verifier' => 'too short',
            'device_name' => 'Phone',
        ])->assertStatus(401);

        $this->postJson('/api/v1/tokens/exchange', [
            'code' => $code,
            'code_verifier' => self::VERIFIER,
            'device_name' => 'Phone',
        ])->assertOk();
    }

    /**
     * ⚠️ THE SECOND FACTOR'S BUDGET IS THE PERSON'S, NOT THE CHALLENGE'S. A
     * challenge is minted by POSTing a correct password, and `LoginRequest`
     * clears the login limiter on every success — so a throttle keyed on the
     * challenge id reset itself on demand, and anybody holding the password had
     * no ceiling at all on six-digit codes.
     *
     * @return void
     */
    public function test_a_fresh_challenge_does_not_buy_more_guesses(): void
    {
        $person = $this->person();
        $this->withTotp($person);

        for ($round = 0; $round < 3; $round++) {
            $challenge = (string) $this->postJson('/api/v1/tokens', [
                'email' => $person->email,
                'password' => self::PASSWORD,
                'device_name' => 'Phone',
            ])->json('error.challenge');

            for ($try = 0; $try < 2; $try++) {
                $answer = $this->postJson('/api/v1/tokens/two-factor', [
                    'challenge' => $challenge,
                    'code' => '000000',
                ]);

                if ($answer->status() === 429) {
                    $this->assertSame(0, PersonalAccessToken::count());

                    return;
                }
            }
        }

        $this->fail('six wrong codes across three challenges were never throttled');
    }

    /**
     * ⚠️ THE LAST MOMENT BEFORE THEY ARE LET IN. A challenge outlives an admin
     * pressing suspend, and `SetApiTenantContext` reads
     * `tenant_users.suspended_at` rather than `users.is_active` — so a token
     * minted here after a suspension is one nothing downstream refuses.
     *
     * @return void
     */
    public function test_an_account_suspended_mid_challenge_mints_nothing(): void
    {
        $person = $this->person();
        $secret = $this->withTotp($person);

        $challenge = (string) $this->postJson('/api/v1/tokens', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'device_name' => 'Phone',
        ])->json('error.challenge');

        $person->forceFill(['is_active' => false])->save();

        $this->postJson('/api/v1/tokens/two-factor', [
            'challenge' => $challenge,
            'code' => (new Google2FA())->getCurrentOtp($secret),
        ])->assertStatus(401)->assertJsonPath('error.code', 'two_factor_unknown');

        $this->assertSame(0, PersonalAccessToken::count());
    }

    /**
     * Press "Connect the app" the way a person does, and answer with where the
     * browser was sent.
     *
     * @return string
     */
    private function allow(): string
    {
        return (string) $this->post('/login/app/confirm', ['decision' => 'allow'])
            ->headers->get('Location');
    }

    /**
     * @param string $location
     * @return string
     */
    private function codeFrom(string $location): string
    {
        parse_str((string) parse_url($location, PHP_URL_QUERY), $query);

        return (string) ($query['code'] ?? '');
    }
}
