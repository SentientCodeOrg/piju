<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\KnownDevice;
use App\Models\User;
use App\Services\Auth\EmailConfirmations;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The banner that asks, and the wall that stops — plan §3.1 and §5 of
 * dev-docs/2026-09-06-pijuapp-email-confirmation.md.
 *
 * ⚠️ ONE SYNTHETIC ROUTE, USED FOR EVERY "IS THIS APPLICATION ROUTE WALLED"
 * QUESTION. It carries no `auth` middleware of its own on purpose: what is
 * under test is `RequireConfirmedEmail`'s OWN reading of `$request->user()`,
 * not Laravel's separate `auth` gate, which would otherwise turn a guest
 * request into a sign-in redirect before this middleware ever ran and prove
 * nothing about it. `actingAs()` still puts a person on the session-backed
 * guard regardless of whether the matched route asks for one.
 *
 * ⚠️ THE REAL ROUTES ARE USED FOR THE ALLOWLIST THROUGHOUT, NEVER A STUB.
 * `/account/profile`, `/logout` and `/up` predate this feature (`/privacy`
 * left for WordPress in adcdcd32);
 * `/verify-email` and its neighbours (`EmailConfirmationController`) and the
 * newer entries — the real in-app language switch, `/join/{token}` and the
 * `/login/{provider}` family — are this plan's own, and are exercised as the
 * actual controllers they are, not a placeholder route that would prove
 * nothing about whether the real one is reachable.
 *
 * ⚠️ `/account/security`, `/account/profile/password` AND THE TWO
 * DEVICE-FORGETTING POSTS ARE THE 2026-09-06 ADVERSARIAL REVIEW'S OWN FIX,
 * NOT THE ORIGINAL BUILD'S — the wall used to close the one screen a walled
 * person needs to answer a stolen password or a wrongly-trusted device from.
 * Proven the same way as the rest of this file: the real `SecurityController`
 * and `ProfileController::password()`, exercised for the effect they actually
 * have (a row deleted, a hash changed, a pending change retired), never a
 * placeholder that would only prove the middleware lets a GET through.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=batchB php vendor/bin/phpunit tests/Feature/EmailConfirmationGateTest.php
 */
final class EmailConfirmationGateTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    private const APP_HOST = 'web.gate.test';

    private const AUTH_HOST = 'gate.test';

    /** Not one of `RequireConfirmedEmail::ALLOWED`, not a public path — an ordinary page. */
    private const APP_PAGE = '/__email_gate_test/page';

    protected function setUp(): void
    {
        parent::setUp();

        Route::get(self::APP_PAGE, fn () => response('ok-app-page'))->middleware('web');

        Config::set('piju.verification.grace_days', 7);
        Config::set('piju.verification.countdown_days', 3);
    }

    /**
     * @param array<string, mixed> $overrides
     * @return User
     */
    private function person(array $overrides = []): User
    {
        $attrs = array_merge([
            'name' => 'Gate Reader',
            'full_name' => 'Gate Reader',
            'email' => 'gate-' . bin2hex(random_bytes(6)) . '@piju.test',
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true,
            'email_verified_at' => null,
            'timezone' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ], $overrides);

        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId($attrs);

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
     * The three headers `@inertiajs/core`'s axios actually sends — copied
     * from `InertiaRedirectsTest`, which pins the same contract for the
     * sign-in doors this middleware now shares a redirect shape with.
     *
     * @return array<string, string>
     */
    private function inertiaHeaders(): array
    {
        return [
            'X-Inertia' => 'true',
            'X-Inertia-Version' => (string) (new HandleInertiaRequests())->version(Request::create('/')),
            'Accept' => 'text/html, application/xhtml+xml',
        ];
    }

    // --------------------------------------------------------- inside grace

    public function test_inside_the_grace_period_an_application_route_answers_normally_and_the_banner_asks_without_a_number(): void
    {
        $user = $this->person(['created_at' => now()]);

        $this->actingAs($user)->get(self::APP_PAGE)
            ->assertOk()
            ->assertContent('ok-app-page');

        $this->actingAs($user)->get('/account/profile')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('chrome.confirmEmail.tone', 'asking')
                ->where('chrome.confirmEmail.title', __('auth.confirm_banner_title'))
                ->where('chrome.confirmEmail.detail', __('auth.confirm_banner_detail', ['email' => $user->email]))
                ->where('chrome.confirmEmail.linkLabel', __('auth.confirm_banner_link'))
                ->etc());
    }

    // ---------------------------------------------------------- past grace

    public function test_past_the_deadline_an_application_route_is_walled(): void
    {
        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        $user = $this->person(['created_at' => now()->subDays(8)]);

        // ⚠️ HARD-CODED, NOT `Hosts::signIn('/verify-email')` — the same call
        // the middleware itself makes. Computing the expectation with the
        // production helper would still pass if both were changed to answer
        // the wrong host; `EmailConfirmationTest.php`'s own host test spells
        // the literal string for the identical reason.
        $destination = 'https://' . self::AUTH_HOST . '/verify-email';

        $this->actingAs($user)
            ->get('http://' . self::APP_HOST . self::APP_PAGE)
            ->assertRedirect($destination);

        $this->actingAs($user)
            ->withHeaders($this->inertiaHeaders())
            ->get('http://' . self::APP_HOST . self::APP_PAGE)
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', $destination);
    }

    /**
     * ⚠️ AND A REAL `auth`-GATED ROUTE, NOT ONLY THE SYNTHETIC ONE ABOVE.
     * `auth` is route middleware, not a member of the `web` group — see
     * `RequireConfirmedEmail`'s own docblock on why appending last still puts
     * it after `auth` once Laravel's priority list has sorted the stack. This
     * is the empirical half of that argument: `/trash` carries `auth` and is
     * still walled.
     */
    public function test_a_real_auth_gated_route_is_walled_too(): void
    {
        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        $user = $this->person(['created_at' => now()->subDays(8)]);

        // Hard-coded for the same reason the test above states.
        $destination = 'https://' . self::AUTH_HOST . '/verify-email';

        $this->actingAs($user)
            ->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->withSession(['active_tenant_id' => self::TENANT])
            ->get('http://' . self::APP_HOST . '/trash')
            ->assertRedirect($destination);
    }

    public function test_every_allowlisted_path_is_still_reachable_while_walled(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        // ⚠️ THE REAL SCREEN, NOT A STUB — `EmailConfirmationController::
        // show()` is built now, and a placeholder route here would prove only
        // that a middleware lets an arbitrary GET through, not that the actual
        // wall destination renders for the person it is walling.
        $this->actingAs($user)->get('/verify-email')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Auth/VerifyEmail')
                ->where('email', $user->email)
                ->etc());

        $this->actingAs($user)->get('/account/profile')->assertOk();

        $this->actingAs($user)->post('/account/profile', [
            'full_name' => $user->full_name,
            'email' => $user->email,
        ])->assertRedirect('/account/profile');

        $this->assertTrue(Auth::check(), 'the address tab must still be open, not bounced to the wall');

        $this->actingAs($user)->post('/logout')->assertRedirect();
        $this->assertFalse(Auth::check(), 'sign-out is one of the three ways off the wall (plan §1)');

        $this->actingAs($user)->get('/up')->assertOk();
    }

    /**
     * ⚠️ NO EXPLICIT ALLOWLIST ENTRY FOR `?lang=`, AND THIS IS WHAT PROVES
     * THAT IS SAFE. `SwitchesLanguage` sits earlier in the `web` group and
     * answers a GET carrying the parameter with its own redirect before
     * `RequireConfirmedEmail` ever runs — so a walled person pressing the
     * language switch lands back on the SAME page (stripped of the query),
     * not on `/verify-email`.
     */
    public function test_the_language_switch_is_never_intercepted_by_the_wall(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        $this->actingAs($user)
            ->get(self::APP_PAGE . '?lang=it')
            ->assertRedirect(self::APP_PAGE);
    }

    /**
     * ⚠️ THE THREE NEWLY-ALLOWLISTED ROUTES, EACH PROVEN BY ITS OWN EFFECT
     * RATHER THAN BY "NOT A 409" — a redirect to the wrong place is still a
     * redirect, so each assertion below pins the actual thing the real
     * controller does when it is allowed to run, which a walled request would
     * never reach.
     */
    public function test_the_newly_allowlisted_escape_routes_are_reachable_while_walled(): void
    {
        // Deterministic regardless of what this environment's own Google
        // credentials happen to be — `SocialController::link()` and
        // `::callback()` are exercised for their UNCONFIGURED answer, which
        // is still a controller answer and not the wall's.
        Config::set('social.providers.google.client_id', '');
        Config::set('social.providers.google.client_secret', '');

        $user = $this->person(['created_at' => now()->subDays(8)]);

        // The real in-app language switch (routes/app.php's POST), not the
        // `?lang=` query string the test above covers.
        $this->actingAs($user)
            ->post('/account/language', ['locale' => 'it'])
            ->assertRedirect();
        $this->assertSame(
            'it',
            $user->fresh()->language_preference,
            'the write must have actually run — a walled request would never reach the controller at all'
        );

        // Accepting an invitation that names the address is the plan's
        // second way of proving one (§3.2); both halves of it must be open.
        $token = str_repeat('a', 40);

        $this->actingAs($user)->get('/join/' . $token)->assertOk();

        $this->actingAs($user)
            ->post('/join/' . $token)
            ->assertRedirect('/join/' . $token);

        // Linking a provider is the third way (`SocialSignIn::firstArrival()`'s
        // `markProven()`, reached through the sign-in side of this same
        // door) — the wall must not stop the `auth`-gated write that starts
        // it, or the callback that finishes it.
        $this->actingAs($user)
            ->post('/login/google/link')
            ->assertRedirect('/account/security#profile-identities');

        $this->actingAs($user)
            ->get('/login/google/callback')
            ->assertRedirect(route('login'));
    }

    /**
     * ⚠️ THE OTHER HALF OF THE EXACT-MATCH FIX, UNDER TEST FOR ITSELF. A
     * prefix match on `account/profile` used to open the avatar and identity
     * routes below along with the password one; an exact match must not — and
     * the 2026-09-06 review's fix, which opens `account/security` and its two
     * device-forgetting POSTs, must not have opened the REST of that tab
     * either. TOTP, passkeys and the recovery-code reset are none of them
     * what the security mail tells a victim to do, so they stay walled even
     * though the tab that draws them does not.
     */
    public function test_the_avatar_identity_and_other_security_controls_stay_behind_the_wall(): void
    {
        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        $user = $this->person(['created_at' => now()->subDays(8)]);
        $destination = 'https://' . self::AUTH_HOST . '/verify-email';

        $this->actingAs($user)
            ->post('http://' . self::APP_HOST . '/account/profile/avatar', [])
            ->assertRedirect($destination);

        $this->actingAs($user)
            ->post('http://' . self::APP_HOST . '/account/profile/identities/1/unlink', [])
            ->assertRedirect($destination);

        $this->actingAs($user)
            ->post('http://' . self::APP_HOST . '/account/security/totp', [])
            ->assertRedirect($destination);

        $this->actingAs($user)
            ->post('http://' . self::APP_HOST . '/account/security/totp/disable', [])
            ->assertRedirect($destination);

        $this->actingAs($user)
            ->post('http://' . self::APP_HOST . '/account/security/passkeys/1/delete', [])
            ->assertRedirect($destination);

        $this->actingAs($user)
            ->post('http://' . self::APP_HOST . '/account/security/recovery', [])
            ->assertRedirect($destination);
    }

    // ------------------------------------------------- fix: security escape

    /**
     * ⚠️ FIX STEP 1 OF THE 2026-09-06 ADVERSARIAL REVIEW. The wall's
     * allowlist closed `/account/security` along with every other account
     * tab, which left somebody who believes their password is known or a
     * device is wrongly trusted with no page to act from — the GET below is
     * that page; the two tests after it are the actions the review named.
     */
    public function test_the_security_tab_is_reachable_while_walled(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        $this->actingAs($user)->get('/account/security')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Account/Security')
                ->etc());
    }

    /**
     * ⚠️ PROVEN BY THE REAL EFFECT, NOT BY "NOT A 409" — a walled request
     * that reached the wrong controller would still not redirect to
     * `/verify-email`. The hash must actually move, and a pending address
     * change started before the incident must be retired with it —
     * {@see \App\Http\Controllers\ProfileController::password()}'s own
     * `EmailConfirmations::cancel()` call, which is exactly the account-
     * takeover door this fix closes: an attacker on a stolen session who
     * asked to move the address, followed by the victim doing what the
     * security mail says, must not leave that request still pending.
     */
    public function test_the_password_change_is_reachable_while_walled_and_retires_a_pending_address_change(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        $confirmations = app(EmailConfirmations::class);
        $confirmations->issue($user, EmailConfirmations::CHANGE, 'new-address@piju.test');
        $this->assertNotNull(
            $confirmations->pending($user, EmailConfirmations::CHANGE),
            'the test must start with a pending change, or retiring it proves nothing'
        );

        $this->actingAs($user)->post('/account/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => 'a-different-long-enough-password',
            'password_confirmation' => 'a-different-long-enough-password',
        ])->assertRedirect();

        $this->assertTrue(
            Hash::check('a-different-long-enough-password', (string) $user->fresh()->password_hash),
            'a walled person must actually be able to change the password, not just reach a page that refuses it'
        );

        $this->assertNull(
            $confirmations->pending($user, EmailConfirmations::CHANGE),
            'the password change must retire a pending address change from behind the wall too'
        );
    }

    /**
     * ⚠️ FORGETTING A DEVICE IS HOW TRUST IN IT IS REVOKED — there is no
     * separate untrust button ({@see \App\Http\Controllers\SecurityController::forgetDevice()}'s
     * own docblock) — so this is the device-token half of what the security
     * mail tells a victim to do. Proven by the row actually going.
     */
    public function test_forgetting_one_device_is_reachable_while_walled(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        $device = KnownDevice::create([
            'user_id' => $user->id,
            'token_hash' => hash('sha256', 'gate-test-device-one'),
            'trusted_until' => now()->addDays(30),
            'last_seen_at' => now(),
        ]);

        $this->actingAs($user)
            ->post('/account/security/devices/' . $device->id . '/delete')
            ->assertRedirect();

        $this->assertNull(
            KnownDevice::find($device->id),
            'the device-revoke POST must actually run behind the wall, not just answer with a redirect'
        );
    }

    /**
     * ⚠️ THE SAME ACTION, PLURAL — "something on this list I do not
     * recognise", which {@see \App\Services\Auth\KnownDevices::forgetOthers()}
     * answers by deleting every row but the one asking. The test request
     * carries no device cookie, so every row is an "other" one.
     */
    public function test_forgetting_other_devices_is_reachable_while_walled(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        $other = KnownDevice::create([
            'user_id' => $user->id,
            'token_hash' => hash('sha256', 'gate-test-device-other'),
            'trusted_until' => now()->addDays(30),
            'last_seen_at' => now(),
        ]);

        $this->actingAs($user)
            ->post('/account/security/devices/forget-others')
            ->assertRedirect();

        $this->assertNull(
            KnownDevice::find($other->id),
            'forget-others must actually run behind the wall, not just answer with a redirect'
        );
    }

    // ------------------------------------------------------- never walled

    public function test_a_confirmed_account_and_a_guest_are_never_walled(): void
    {
        $confirmed = $this->person([
            'created_at' => now()->subDays(30),
            'email_verified_at' => now(),
        ]);

        $this->actingAs($confirmed)->get(self::APP_PAGE)
            ->assertOk()
            ->assertContent('ok-app-page');

        $this->get(self::APP_PAGE)
            ->assertOk()
            ->assertContent('ok-app-page');
    }

    public function test_with_grace_days_null_nothing_is_walled_and_the_banner_still_asks(): void
    {
        Config::set('piju.verification.grace_days', null);

        $user = $this->person(['created_at' => now()->subDays(30)]);

        $this->actingAs($user)->get(self::APP_PAGE)
            ->assertOk()
            ->assertContent('ok-app-page');

        $this->actingAs($user)->get('/account/profile')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('chrome.confirmEmail.tone', 'asking')
                ->where('chrome.confirmEmail.detail', __('auth.confirm_banner_detail', ['email' => $user->email]))
                ->etc());
    }
}
