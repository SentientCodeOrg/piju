<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\TwoFactorSetting;
use App\Models\User;
use App\Services\Auth\TwoFactorService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Inertia\Testing\AssertableInertia;
use PragmaRX\Google2FA\Google2FA;
use Tests\TestCase;

/**
 * Where every door on the sign-in host sends an INERTIA visit, and what shape
 * the answer has.
 *
 * ⚠️ A REDIRECT OUT OF AN INERTIA VISIT IS SAFE ONLY WHEN ITS DESTINATION
 * ANSWERS WITH AN INERTIA RESPONSE, AND `away()` IS NOT THE WHOLE LIST. The
 * client follows a 302 with XHR and looks for one header: no `x-inertia` on the
 * answer and — absent a 409 — it ends at `dialog_default.show(response.data)`,
 * an error modal over the sign-in card. It leaves the origin only on a **409
 * carrying `X-Inertia-Location`**, which is what `Inertia::location()` mints.
 * So every exit from these doors is one of exactly two things, and this file
 * says which for each: a 409 out of the host, or a 302 to a screen on it.
 *
 * ⚠️ AND ALL OF IT IS INVISIBLE UNLESS THE SPLIT IS ON. With `APP_HOST` unset
 * `Hosts::application()` answers a same-origin URL, XHR follows it happily, and
 * every assertion in the suite passes while production breaks on the product's
 * most important POST. `setUp()` sets both hosts the way
 * `HostSplitTest::split()` does, and that is the whole reason this file exists
 * separately from `SignInTest`.
 *
 * ⚠️ THE VERSION HEADER IS NOT DECORATION EITHER. `Inertia\Middleware::handle()`
 * compares `X-Inertia-Version` against its own on **GET** requests and answers a
 * mismatch with a 409 of its own — so a GET here without the right version
 * would report a 409 that says nothing about the door under test. It is
 * computed from the same manifest the middleware reads.
 *
 * See dev-docs/2026-09-06-pijuapp-phase7-sign-in-host-and-public-pages.md §3.6,
 * whose table is this file's checklist.
 *
 * @package Tests\Feature
 */
class InertiaRedirectsTest extends TestCase
{
    private const APP_HOST = 'web.piju.test';
    private const AUTH_HOST = 'piju.test';
    private const PASSWORD = 'correct-horse-battery';

    /** 40 alphanumerics — `App\Services\Invitations::looksLikeToken()`'s shape. */
    private const JOIN_TOKEN = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    protected function setUp(): void
    {
        parent::setUp();

        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);
    }

    /**
     * The three headers `@inertiajs/core`'s axios actually sends.
     *
     * ⚠️ `Accept: text/html…` IS THE ONE THAT DECIDES A FAILED VALIDATION.
     * Laravel's `expectsJson()` is false because of it, so a
     * `ValidationException` redirects back with the bag instead of answering
     * 422 JSON — see `ValidationRedirectsBackTest`, which pins that half.
     *
     * @return array<string, string>
     */
    private function inertia(): array
    {
        return [
            'X-Inertia' => 'true',
            'X-Inertia-Version' => (string) (new HandleInertiaRequests())->version(Request::create('/')),
            'Accept' => 'text/html, application/xhtml+xml',
        ];
    }

    /**
     * @param string $email
     * @return User
     */
    private function person(string $email = 'someone@piju.test'): User
    {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Someone',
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
     * A person whose password is not enough on its own.
     *
     * @param User $user
     * @return string The TOTP secret.
     */
    private function withTotp(User $user): string
    {
        $service = app(TwoFactorService::class);
        $secret = $service->newSecret();

        $service->stageSecret((int) $user->id, $secret);
        TwoFactorSetting::where('user_id', $user->id)->update(['totp_confirmed_at' => now()]);

        return $secret;
    }

    // --------------------------------------------------------------- /login

    public function test_a_finished_sign_in_leaves_the_host_with_a_409_the_client_can_follow(): void
    {
        $person = $this->person();

        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/login', [
                'email' => $person->email,
                'password' => self::PASSWORD,
            ])
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', 'https://' . self::APP_HOST . '/');

        $this->assertTrue(Auth::check(), 'the 409 is the shape of the answer, not a refusal');
    }

    /**
     * ⚠️ AND THE 409 IS NOT EMPTY. `Inertia::location()` writes no body, and
     * the production proxy's buffering middleware answered every bodiless 409
     * with its own plain-text 500 — so from the Phase 7 deploy until
     * `HandleInertiaRequests::handle()` grew this, nobody could sign in with a
     * password while Google and passkeys (a 302 with a page, a 200 with JSON)
     * kept working. The body is Symfony's redirect page naming the same URL
     * the header names; the client reads the header, a proxy reads the body.
     */
    public function test_the_409_carries_a_body_a_proxy_can_read(): void
    {
        $person = $this->person();

        $body = (string) $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/login', [
                'email' => $person->email,
                'password' => self::PASSWORD,
            ])
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', 'https://' . self::APP_HOST . '/')
            ->getContent();

        $this->assertNotSame('', $body, 'a bodiless 409 is what the proxy cannot read');
        $this->assertStringContainsString('https://' . self::APP_HOST . '/', $body);
        $this->assertStringContainsString('Redirecting', $body);
    }

    /**
     * ⚠️ AND THE SAME DOOR IS STILL AN ORDINARY 302 FOR A BROWSER THAT POSTED A
     * FORM. `Inertia::location()` answers `Redirect::away()` when the request
     * carries no `X-Inertia` header, which is what keeps
     * `SignInTest::test_the_destination_after_signing_in_cannot_be_chosen_by_the_caller`
     * — and every non-scripted client — reading the same thing it always did.
     */
    public function test_the_same_sign_in_from_a_plain_form_is_still_an_ordinary_302(): void
    {
        $person = $this->person();

        $this->post('http://' . self::AUTH_HOST . '/login', [
            'email' => $person->email,
            'password' => self::PASSWORD,
        ])->assertRedirect('https://' . self::APP_HOST . '/');
    }

    /**
     * ⚠️ ONE HOP, NOT TWO. `/join/{token}` is not on `config('piju.auth_paths')`,
     * so a 302 to it on this host would be answered by `RouteByHost` with a
     * SECOND redirect to the application host — and the client, having followed
     * the first with XHR, would meet HTML with no `x-inertia` header and draw
     * the error modal. The door builds the destination itself: the token from
     * the session, the host from configuration.
     */
    public function test_a_held_invitation_is_one_hop_to_the_application_host(): void
    {
        $person = $this->person();

        $this->withSession(['join.token' => self::JOIN_TOKEN])
            ->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/login', [
                'email' => $person->email,
                'password' => self::PASSWORD,
            ])
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', 'https://' . self::APP_HOST . '/join/' . self::JOIN_TOKEN);
    }

    /**
     * ⚠️ THE ONE EXIT FROM `/login` THAT IS STILL A 302, AND THE REASON IS THE
     * HOST. `/two-factor-challenge` is served here and answers with an Inertia
     * response of its own — which is only true because sign-in and the
     * challenge crossed in ONE batch. Land either alone and nobody with a
     * second factor can sign in, so the assertion below is on BOTH halves: the
     * 302, and that its target really is Inertia.
     */
    public function test_a_second_factor_is_a_same_host_302_whose_target_is_an_inertia_screen(): void
    {
        $person = $this->person('2fa@piju.test');
        $this->withTotp($person);

        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/login', [
                'email' => $person->email,
                'password' => self::PASSWORD,
            ])
            ->assertRedirect('http://' . self::AUTH_HOST . '/two-factor-challenge');

        // ⚠️ THE HEADER IS THE ASSERTION, BECAUSE THE HEADER IS WHAT THE CLIENT
        // READS. Following the 302, it looks for `x-inertia` on the answer and
        // draws its error modal without one — so what has to be true of the
        // target is not "it renders" but "it says so in a header".
        // `assertInertia` cannot see this: it reads `viewData('page')`, which
        // an XHR answer does not have, being the page object itself.
        $this->withHeaders($this->inertia())
            ->get('http://' . self::AUTH_HOST . '/two-factor-challenge')
            ->assertOk()
            ->assertHeader('X-Inertia', 'true')
            ->assertJsonPath('component', 'Auth/TwoFactorChallenge');

        // And the same door, loaded cold, is the guest root view's own render.
        // ⚠️ `flushHeaders()` FIRST: `withHeaders()` sets the DEFAULTS for every
        // later request this test makes, so without it "cold" is another XHR.
        $this->flushHeaders();

        $this->get('http://' . self::AUTH_HOST . '/two-factor-challenge')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page->component('Auth/TwoFactorChallenge'));
    }

    /**
     * ⚠️ LARAVEL'S OWN 302, AND THIS FILE DOES NOT PRETEND OTHERWISE. `/login`
     * carries the `guest` middleware, which answers a signed-in request before
     * `SessionController` is ever reached — so the redirect is
     * `RedirectIfAuthenticated`'s to the application host. A stale login form
     * can still submit after the session signs in elsewhere, but it must not
     * send that reader back to the public landing page.
     *
     * What is asserted is that this door does NOT mint a 409 of its own and
     * does NOT reach the controller — a second answer to the same case would be
     * two rules for one door.
     */
    public function test_an_already_signed_in_inertia_post_to_login_is_laravel_s_own_302(): void
    {
        $person = $this->person();

        $this->actingAs($person)
            ->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/login', [
                'email' => $person->email,
                'password' => self::PASSWORD,
            ])
            ->assertStatus(302)
            ->assertHeaderMissing('X-Inertia-Location')
            ->assertRedirect('https://' . self::APP_HOST . '/');
    }

    // ------------------------------------------------ /two-factor-challenge

    public function test_the_answered_challenge_leaves_the_host_the_same_way(): void
    {
        $person = $this->person('2fa@piju.test');
        $secret = $this->withTotp($person);

        $this->post('http://' . self::AUTH_HOST . '/login', [
            'email' => $person->email,
            'password' => self::PASSWORD,
        ]);

        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/two-factor-challenge', [
                'code' => (new Google2FA())->getCurrentOtp($secret),
                'trust_device' => 'yes',
            ])
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', 'https://' . self::APP_HOST . '/');

        $this->assertTrue(Auth::check());
    }

    public function test_a_held_invitation_is_one_hop_from_the_challenge_too(): void
    {
        $person = $this->person('2fa@piju.test');
        $secret = $this->withTotp($person);

        $this->withSession(['join.token' => self::JOIN_TOKEN])
            ->post('http://' . self::AUTH_HOST . '/login', [
                'email' => $person->email,
                'password' => self::PASSWORD,
            ]);

        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/two-factor-challenge', [
                'code' => (new Google2FA())->getCurrentOtp($secret),
            ])
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', 'https://' . self::APP_HOST . '/join/' . self::JOIN_TOKEN);
    }

    /**
     * ⚠️ EVERY FLASHING DOOR STILL FLASHES, AND THAT IS NOT FREE.
     * `Inertia::location()` returns `Response::make('', 409, …)`, not a
     * `RedirectResponse`, so `->with()` and `->withErrors()` do not exist on
     * it — an `Error`, not a silent loss. The grep was run before the change:
     * every door here that flashes targets a screen on THIS host and therefore
     * stays a 302. This is what says it still does.
     */
    public function test_the_challenge_doors_that_flash_still_flash(): void
    {
        $person = $this->person('2fa@piju.test');
        $this->withTotp($person);
        app(TwoFactorService::class)->setEmailEnabled((int) $person->id, true);

        $this->post('http://' . self::AUTH_HOST . '/login', [
            'email' => $person->email,
            'password' => self::PASSWORD,
        ]);

        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/two-factor-challenge/email')
            ->assertRedirect('http://' . self::AUTH_HOST . '/two-factor-challenge')
            ->assertSessionHas('status', __('security.code_sent'));

        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/two-factor-challenge/cancel')
            ->assertRedirect('http://' . self::AUTH_HOST . '/login');
    }

    // -------------------------------------------------------------- /logout

    /**
     * ⚠️ THE OTHER DIRECTION OF THE SAME RULE. Signing out happens on the
     * APPLICATION host and lands on the sign-in one, so it is a crossing too —
     * and the sign-out form is rendered on every application page, which is how
     * this one gets exercised by everybody.
     */
    public function test_signing_out_leaves_the_application_host_the_same_way(): void
    {
        $person = $this->person();

        $this->actingAs($person)
            ->withHeaders($this->inertia())
            ->post('http://' . self::APP_HOST . '/logout')
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', 'https://' . self::AUTH_HOST . '/login');

        $this->assertFalse(Auth::check());
    }

    // ------------------------------------------------------- and not aimable

    /**
     * ⚠️ THE 409 IS A NEW WAY TO WRITE A DESTINATION, SO IT IS A NEW WAY TO GET
     * ONE WRONG. `X-Inertia-Location` is followed by the browser exactly as a
     * `Location` is; a value the caller could move would be an open redirect on
     * the host that takes the password, wearing a different header.
     */
    public function test_no_destination_moves_when_the_request_names_one(): void
    {
        $person = $this->person();

        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/login?next=https://evil.test', [
                'email' => $person->email,
                'password' => self::PASSWORD,
                'next' => 'https://evil.test',
                'intended' => 'https://evil.test',
            ])
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', 'https://' . self::APP_HOST . '/');
    }

    public function test_the_challenge_destination_cannot_be_aimed_either(): void
    {
        $person = $this->person('2fa@piju.test');
        $secret = $this->withTotp($person);

        $this->post('http://' . self::AUTH_HOST . '/login', [
            'email' => $person->email,
            'password' => self::PASSWORD,
        ]);

        $this->withHeaders($this->inertia())
            ->post('http://' . self::AUTH_HOST . '/two-factor-challenge?next=https://evil.test', [
                'code' => (new Google2FA())->getCurrentOtp($secret),
                'next' => 'https://evil.test',
                'intended' => 'https://evil.test',
            ])
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', 'https://' . self::APP_HOST . '/');
    }

    /*
     * ------------------------------------------------------------------------
     * WHERE THE OTHER DOORS' ROWS ACTUALLY LIVE.
     *
     * §3.6's table named every door; this file only ever held sign-in's own.
     * The rest landed in their own files instead, per the plan's §5 note that
     * two sessions in one checkout must not both hold a pencil over the same
     * one — checked here rather than duplicated so this comment cannot drift
     * from them a second time:
     *
     *   - `RegisterController::store()`'s `away()` to the application host,
     *     and its own copy of the join hop — `InertiaRedirectsRegisterTest`.
     *   - `AppSignInController`'s two `away()`-shaped doors —
     *     `InertiaRedirectsAppSignInTest`, whose own docblock also corrects
     *     the method each lives in: `social.redirect` is `start()`, not
     *     `decide()` as §3.6's table and this file's own comment used to say.
     *
     * Two rows in the original table turned out not to need one at all:
     * `PasswordResetController` crosses no host by itself — its two screens
     * are the targets other screens' `below` links point at, not a door of
     * their own — and `InvitationController::show()`'s guest branch answers
     * through `guestScreen()` directly, the same as any other screen on this
     * host, with nothing for `Inertia::location()` to do.
     * ------------------------------------------------------------------------
     */
}
