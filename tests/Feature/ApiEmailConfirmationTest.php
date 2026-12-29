<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\ConfirmEmail;
use App\Services\Api\DeviceTokens;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

/**
 * The API's own wall — `App\Http\Middleware\RequireConfirmedEmailForApi` —
 * and the escape-hatch routes beside it.
 *
 * ⚠️ THIS FILE EXISTS BECAUSE `RequireConfirmedEmail` (the web wall,
 * `EmailConfirmationGateTest`'s own subject) SAT ON THE `web` MIDDLEWARE
 * GROUP ONLY. `dev-docs/2026-09-06-pijuapp-email-confirmation.md` §10 named
 * the gap on the day the web half shipped: `POST /api/v1/tokens` minted a
 * bearer token for an unconfirmed account with the right password, and every
 * other `/api/v1` route then answered exactly as it would for a confirmed
 * one — a signup that never opens its mail could use the product from a
 * phone forever. What is under test here is the API-side counterpart that
 * closes it, and — since a token holder has no screen to be redirected to —
 * the JSON refusal shape and the narrower allowlist that keeps the same
 * doors open a phone actually needs.
 *
 * Fixture conventions follow `AppSignInTest` and `EmailConfirmationGateTest`:
 * a real row on `pgsql_provisioning` with an explicit `created_at`, because
 * `EmailConfirmations::past()` is measured from it, and a real Sanctum
 * bearer token rather than `actingAs()` — NOT because `actingAs()` is
 * invisible to `Auth::guard('sanctum')`. It is not: `config('sanctum.guard')`
 * is `['web']`, and `Laravel\Sanctum\Guard::__invoke()` checks every guard on
 * that list for a user BEFORE it ever looks for a bearer token, so
 * `actingAs($user)` — which sets `$user` on the `web` guard — is exactly the
 * kind of caller the sanctum guard recognises too, wrapped in a
 * `TransientToken` whose `can()` answers true UNCONDITIONALLY (see
 * `routes/api.php`'s own note beside `/v1/tasks/commands`). THAT is the real
 * reason a real token is used here: `test_a_read_only_token_can_use_the_
 * escape_hatch()` below has to hand a token that genuinely lacks
 * `tasks:write`, which `actingAs()` cannot produce — every ability gate would
 * pass regardless of what the test meant to grant.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=apigate php vendor/bin/phpunit tests/Feature/ApiEmailConfirmationTest.php
 */
final class ApiEmailConfirmationTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    protected function setUp(): void
    {
        parent::setUp();

        // ⚠️ SET EXPLICITLY RATHER THAN LEFT TO WHATEVER `.env.testing` HAPPENS
        // TO CARRY, the same reason `EmailConfirmationGateTest` sets both in
        // its own setUp(): a test pinning "past the deadline" must not depend
        // on an environment value it never states.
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
            'full_name' => 'Phone Owner',
            'email' => 'phone-' . bin2hex(random_bytes(6)) . '@piju.test',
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
            'role' => 'member',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * @param array<int, string> $abilities
     * @return array<string, string>
     */
    private function headersFor(User $user, array $abilities = [DeviceTokens::READ, DeviceTokens::WRITE]): array
    {
        return ['Authorization' => 'Bearer ' . $user->createToken('probe', $abilities)->plainTextToken];
    }

    // --------------------------------------------------------------- the wall

    public function test_an_unconfirmed_account_past_the_deadline_is_walled_on_an_ordinary_endpoint(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        $this->getJson('/api/v1/workspaces', $this->headersFor($user))
            ->assertStatus(403)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error.code', 'email_unconfirmed')
            ->assertJsonPath('error.http_status', 403)
            ->assertJsonPath('error.email', $user->email)
            ->assertJsonPath('error.message', __('api.email_unconfirmed', ['email' => $user->email]));
    }

    /**
     * ⚠️ THE ESCAPE HATCH ITSELF, UNDER TEST. Reading the profile, asking to
     * move the address, and both buttons on the pending-change block it
     * draws — the exact four routes
     * `App\Http\Middleware\RequireConfirmedEmailForApi::ALLOWED` names, and
     * the same four the web wall leaves open on `account/profile`.
     */
    public function test_the_walled_account_still_reads_and_writes_the_allowlisted_profile_routes(): void
    {
        Notification::fake();

        $user = $this->person(['created_at' => now()->subDays(8)]);
        $headers = $this->headersFor($user);

        $this->getJson('/api/v1/profile', $headers)
            ->assertOk()
            ->assertJsonPath('profile.email', $user->email);

        $moveTo = 'moved-' . bin2hex(random_bytes(4)) . '@piju.test';

        $this->postJson('/api/v1/profile/email', [
            'current_password' => self::PASSWORD,
            'email' => $moveTo,
        ], $headers)
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('profile.pendingEmail.email', $moveTo);

        $this->postJson('/api/v1/profile/confirmation/resend', [], $headers)
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('profile.pendingEmail.email', $moveTo);

        $this->postJson('/api/v1/profile/confirmation/cancel', [], $headers)
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('profile.pendingEmail', null);
    }

    /**
     * ⚠️ THE OTHER HALF OF THE EXACT-MATCH FIX, UNDER TEST FOR ITSELF — the
     * API's own version of `EmailConfirmationGateTest::
     * test_the_password_and_avatar_routes_stay_behind_the_wall()`. A PATH
     * match alone would have reopened this: `GET /api/v1/profile` and
     * `PATCH /api/v1/profile` share a path and answer to two different
     * controller methods, and only the read belongs on the allowlist —
     * `PATCH` rewrites the name, the time zone, the handle and the language,
     * none of which is the address field this wall exists to keep reachable.
     */
    public function test_the_profile_write_stays_behind_the_wall_though_the_read_does_not(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);
        $headers = $this->headersFor($user);

        $this->getJson('/api/v1/profile', $headers)->assertOk();

        $this->patchJson('/api/v1/profile', ['name' => 'Should Not Land'], $headers)
            ->assertStatus(403)
            ->assertJsonPath('error.code', 'email_unconfirmed');
    }

    /**
     * ⚠️ THE ONE DOOR THAT MUST NEVER CLOSE, AND THE ONE THAT PROVES IT
     * OPENS NOTHING ELSE. A phone must be able to authenticate before it can
     * do anything about being walled — including fix the address it typed
     * wrong — so `/v1/tokens` stays open to a guest regardless of the
     * account it names; the token that comes back is still an ordinary,
     * walled token everywhere but the routes above.
     */
    public function test_a_walled_account_can_still_mint_a_token_and_the_token_is_walled_everywhere_else(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        $answer = $this->postJson('/api/v1/tokens', [
            'email' => $user->email,
            'password' => self::PASSWORD,
            'device_name' => 'Phone',
        ])->assertOk();

        $this->assertTrue((bool) $answer->json('success'));
        $minted = (string) $answer->json('token');
        $this->assertNotSame('', $minted);

        $this->getJson('/api/v1/workspaces', ['Authorization' => 'Bearer ' . $minted])
            ->assertStatus(403)
            ->assertJsonPath('error.code', 'email_unconfirmed');

        // ⚠️ AND THE SAME FRESHLY-MINTED TOKEN CAN STILL USE THE ESCAPE
        // HATCH, which is what makes the account recoverable rather than
        // merely able to sign in and immediately be stuck again.
        $this->getJson('/api/v1/profile', ['Authorization' => 'Bearer ' . $minted])->assertOk();
    }

    // ------------------------------------------------------------ never walled

    public function test_inside_the_grace_period_nothing_is_walled(): void
    {
        $user = $this->person(['created_at' => now()]);

        $this->getJson('/api/v1/workspaces', $this->headersFor($user))->assertOk();
    }

    public function test_a_confirmed_account_is_never_walled(): void
    {
        $user = $this->person(['created_at' => now()->subDays(30), 'email_verified_at' => now()]);

        $this->getJson('/api/v1/workspaces', $this->headersFor($user))->assertOk();
    }

    /**
     * ⚠️ THE SAME SWITCH THE WEB WALL ANSWERS TO. `null` turns the wall off
     * entirely — the lever to reach for if deliverability turns out to be
     * the problem — and it must turn off BOTH walls from one config value,
     * not just the one a browser meets.
     *
     * ⚠️ WALLED FIRST, WITH THE DEFAULT GRACE PERIOD STILL IN PLACE — a
     * review finding. Without that first assertion this test passed with
     * the middleware deleted outright (the route was never walled to begin
     * with, so `grace_days = null` changed nothing observable) and with the
     * allowlist emptied (irrelevant to a route it never named). Walling the
     * account first, on the SAME route, is what proves the second assertion
     * is actually exercising the config switch.
     */
    public function test_grace_days_null_disables_the_wall(): void
    {
        $user = $this->person(['created_at' => now()->subDays(365)]);
        $headers = $this->headersFor($user);

        $this->getJson('/api/v1/workspaces', $headers)->assertStatus(403);

        Config::set('piju.verification.grace_days', null);

        $this->getJson('/api/v1/workspaces', $headers)->assertOk();
    }

    // ----------------------------------------------------------- the throttle

    /**
     * ⚠️ THE ACCOUNT IS WALLED, NOT FRESH — a review finding. The old
     * fixture (`created_at => now()`) exercised the same rate-limiter key
     * but never went through the wall to reach it, so it proved nothing
     * about the escape hatch's own throttle surviving contact with the wall
     * in front of it. Walled here, each of the first three calls has
     * something real to send — no pending `CHANGE`, so the SIGNUP branch
     * fires — which is what makes every one of them a genuine spend of the
     * budget rather than a no-op the fix in
     * `test_a_no_op_resend_spends_no_budget()` below deliberately does NOT
     * spend.
     */
    public function test_the_resend_is_throttled(): void
    {
        Notification::fake();

        $user = $this->person(['created_at' => now()->subDays(8)]);
        $headers = $this->headersFor($user);

        for ($i = 0; $i < 3; $i++) {
            $this->postJson('/api/v1/profile/confirmation/resend', [], $headers)->assertOk();
        }

        $this->postJson('/api/v1/profile/confirmation/resend', [], $headers)
            ->assertStatus(429)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error.code', 'email_change_throttled')
            ->assertJsonPath('error.http_status', 429);
    }

    /**
     * ⚠️ THE OTHER HALF OF THE SAME FIX — a review finding. Before it, this
     * route hit the shared limiter before deciding whether there was
     * anything to send at all, so three taps that mailed nobody — an
     * already-confirmed account with no pending change — could lock the
     * real resend, or the web's own address field, for an hour. A caller
     * already authenticated as themselves is not the "probe an address for
     * an account" case `RegisterController::throttle()`'s own "hit the
     * limiter first" rule is written for, so there is nothing to protect by
     * charging a click that mails nobody.
     */
    public function test_a_no_op_resend_spends_no_budget(): void
    {
        $user = $this->person(['created_at' => now(), 'email_verified_at' => now()]);
        $headers = $this->headersFor($user);

        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/v1/profile/confirmation/resend', [], $headers)
                ->assertOk()
                ->assertJsonPath('profile.pendingEmail', null);
        }

        // The budget is still whole: a real address change right after five
        // no-op taps still succeeds, which it would not if any of the five
        // had spent it.
        Notification::fake();

        $this->postJson('/api/v1/profile/email', [
            'current_password' => self::PASSWORD,
            'email' => 'first-real-' . bin2hex(random_bytes(4)) . '@piju.test',
        ], $headers)->assertOk();
    }

    /**
     * ⚠️ THE ENTIRE REASON `EMAIL_CHANGE_THROTTLE_KEY` IS A PUBLIC CONSTANT
     * ON ONE CONTROLLER RATHER THAN A LITERAL COPIED INTO TWO — a review
     * finding. Nothing before this test proved the budget actually crosses
     * the two applications that read it; both directions matter, because a
     * budget only one of them can see is not a shared budget at all.
     *
     * ⚠️ TWO TEST METHODS, NOT ONE WITH BOTH DIRECTIONS IN IT — a Sanctum
     * testing trap, not a design choice. `SanctumServiceProvider::
     * configureGuard()` builds ONE `RequestGuard` per test (the `auth`
     * manager caches it by name for the container's lifetime, which in a
     * test IS the whole method), and `RequestGuard::user()` caches whatever
     * it first resolves in `$this->user` forever after — `setRequest()` on
     * a rebind updates which request it WOULD resolve next time, but never
     * clears that cache. So a single test that authenticates as a SECOND
     * bearer-token identity after a FIRST silently keeps answering with the
     * first one, which is a fact about the test tool, not about
     * `RequireConfirmedEmailForApi`. Splitting the two directions across two
     * methods gives each its own fresh guard instead.
     */
    public function test_spending_the_budget_on_the_web_locks_the_phones_resend(): void
    {
        Notification::fake();

        $webPerson = $this->person(['full_name' => 'Web Person']);

        for ($i = 0; $i < 3; $i++) {
            $this->actingAs($webPerson)->post('/account/profile', [
                'full_name' => 'Web Person',
                'email' => 'moved-' . $i . '-' . bin2hex(random_bytes(4)) . '@piju.test',
            ])->assertRedirect();
        }

        $this->postJson('/api/v1/profile/confirmation/resend', [], $this->headersFor($webPerson))
            ->assertStatus(429)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error.code', 'email_change_throttled');
    }

    /** @see test_spending_the_budget_on_the_web_locks_the_phones_resend() for why this is its own method. */
    public function test_spending_the_budget_on_the_phone_locks_the_webs_address_field(): void
    {
        Notification::fake();

        $phonePerson = $this->person(['full_name' => 'Phone Person']);
        $headers = $this->headersFor($phonePerson);

        for ($i = 0; $i < 3; $i++) {
            $this->postJson('/api/v1/profile/confirmation/resend', [], $headers)->assertOk();
        }

        $this->actingAs($phonePerson)->post('/account/profile', [
            'full_name' => 'Phone Person',
            'email' => 'moved-again-' . bin2hex(random_bytes(4)) . '@piju.test',
        ])->assertSessionHasErrors('email');
    }

    // ------------------------------------------------------- the resend logic

    /**
     * ⚠️ THE FIX ITSELF, UNDER TEST — a review finding. The account that
     * most needs this button has no `CHANGE` row at all: the address it
     * never proved IS the one already on the account. Before this fix,
     * `resendEmailChange()` only ever looked for a pending `CHANGE`, found
     * none, and answered `success: true` having mailed nothing — a phone
     * whose address was typed CORRECTLY at signup, but whose mail was lost,
     * had no button anywhere that would ever re-mail it. Re-posting the SAME
     * address through `email()` does not help either:
     * `SecurityMail::isMove()` answers false for it, so that route sends
     * nothing too.
     *
     * ⚠️ `Notification::assertSentTo($user, ...)` IS WHAT DISTINGUISHES THE
     * TWO BRANCHES, not merely a smoke check. A `CHANGE` mail goes out
     * through `Notification::route('mail', $address)->notify(...)` — an
     * on-demand notifiable, never `$user` itself — so a SIGNUP mail is the
     * only one of the two `Notification::assertSentTo($user, ...)` can ever
     * see.
     */
    public function test_resend_sends_the_signup_link_when_no_change_is_pending(): void
    {
        Notification::fake();

        $user = $this->person(['created_at' => now()->subDays(8)]);
        $headers = $this->headersFor($user);

        $this->postJson('/api/v1/profile/confirmation/resend', [], $headers)
            ->assertOk()
            ->assertJsonPath('success', true);

        Notification::assertSentTo($user, ConfirmEmail::class);
    }

    // ------------------------------------------------------------- the ability

    /**
     * ⚠️ THE ABILITY FIX ITSELF, UNDER TEST — a review finding. All four
     * escape routes are about the ACCOUNT, not about tasks, but three of
     * them were gated on `ability:tasks:write` — and the wall runs AHEAD of
     * `CheckForAnyAbility` in the stack, which knows nothing about the
     * wall's allowlist. A `tasks:read`-only token reaching one of those
     * three used to meet Sanctum's own `{"message":"Invalid ability
     * provided."}`, not this application's `{success, error: {code}}` shape
     * and not something a client could branch on — a read-only, walled phone
     * had no working way out of the wall at all. `WRITE` implies `READ`
     * (`DeviceTokens::implied()`), so gating these on `READ` costs a
     * write-capable token nothing while finally letting a read-only one
     * through.
     */
    public function test_a_read_only_token_can_use_the_escape_hatch(): void
    {
        Notification::fake();

        $user = $this->person(['created_at' => now()->subDays(8)]);
        $headers = $this->headersFor($user, [DeviceTokens::READ]);

        $this->getJson('/api/v1/profile', $headers)->assertOk();

        $moveTo = 'moved-' . bin2hex(random_bytes(4)) . '@piju.test';

        $this->postJson('/api/v1/profile/email', [
            'current_password' => self::PASSWORD,
            'email' => $moveTo,
        ], $headers)
            ->assertOk()
            ->assertJsonPath('profile.pendingEmail.email', $moveTo);

        $this->postJson('/api/v1/profile/confirmation/resend', [], $headers)
            ->assertOk()
            ->assertJsonPath('profile.pendingEmail.email', $moveTo);

        $this->postJson('/api/v1/profile/confirmation/cancel', [], $headers)
            ->assertOk()
            ->assertJsonPath('profile.pendingEmail', null);
    }

    // -------------------------------------------------------------- the locale

    /**
     * ⚠️ THE READER'S OWN LANGUAGE, NOT `APP_LOCALE` — a review finding. The
     * `api` middleware group carries no locale middleware — `SetUserLocale`
     * is `web`-only — so nothing upstream of the wall ever set the app
     * locale for a bearer-token request. `Config::set('app.locale', 'en')`
     * pins the instance default away from the reader's own `it`, so this
     * test fails before the fix (the message comes back in English) and
     * passes after it.
     */
    public function test_the_refusal_speaks_the_readers_own_language(): void
    {
        Config::set('app.locale', 'en');

        $user = $this->person([
            'created_at' => now()->subDays(8),
            'language_preference' => 'it',
        ]);

        $this->getJson('/api/v1/workspaces', $this->headersFor($user))
            ->assertStatus(403)
            ->assertJsonPath('error.message', __('api.email_unconfirmed', ['email' => $user->email], 'it'));
    }

    // --------------------------------------------------------- path matching

    /**
     * ⚠️ THE ROUTER ITSELF DECODES A PATH SEGMENT BEFORE IT EVER MATCHES A
     * ROUTE (`rawurldecode($pathinfo)`, `Symfony\Component\Routing\Matcher
     * \UrlMatcher::match()`) — a review finding. `Request::path()` does not,
     * so the allowlist's own string comparison used to see the raw bytes: a
     * percent-encoded path segment reached exactly the same controller
     * action as its plain twin and still met the wall. Fail-closed rather
     * than a bypass, but still the wrong refusal for a caller who did
     * nothing adversarial — a proxy or a strict URL builder can encode an
     * ordinary segment for reasons that have nothing to do with this wall.
     */
    public function test_an_encoded_path_is_still_matched_against_the_allowlist(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        $this->getJson('/api/v1/%70rofile', $this->headersFor($user))
            ->assertOk()
            ->assertJsonPath('profile.email', $user->email);
    }

    /**
     * ⚠️ `Route::get()` REGISTERS `GET|HEAD` ON ONE ROUTE — a review
     * finding. `ProfileController::show()` answers either, but the allowlist
     * named `GET api/v1/profile` alone, so an exact-string match sent a HEAD
     * probe of the SAME route into the wall while the GET beside it passed
     * straight through.
     */
    public function test_head_is_treated_like_get_on_the_allowlisted_profile_route(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        $this->head('/api/v1/profile', $this->headersFor($user))->assertOk();
    }
}
