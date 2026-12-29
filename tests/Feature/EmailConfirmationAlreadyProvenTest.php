<?php

namespace Tests\Feature;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\User;
use App\Notifications\ConfirmEmail;
use App\Services\Auth\EmailConfirmations;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * A confirmation link that is real but already spent, and the three screens
 * that used to answer it with the same lie a link nobody ever issued gets.
 *
 * ⚠️ THE PRODUCTION BUG THIS FILE EXISTS FOR. Two real signups arrived
 * through an invitation: `RegisterController::store()` mailed a signup
 * confirmation link and sent them to `/join/{token}`; accepting the
 * invitation called `EmailConfirmations::markProven()`, which both stamps
 * `email_verified_at` and retires the pending signup row. Fifteen seconds
 * later the person clicked the mail and was told "we do not know that
 * link" — indistinguishable from a link that never existed — pressed "Send
 * another link", and `resend()`'s own `if (!proven)` guard sent nothing
 * while the screen still said "Sent." `EmailConfirmationOutcome::Consumed`
 * and the branches in `EmailConfirmationController` below are what make the
 * three surfaces tell the truth instead; this file is what proves they do.
 *
 * ⚠️ `EmailConfirmationTest` COVERS `Unknown`, `Expired`, `Taken` AND
 * `Confirmed` ALREADY — this file is the fifth outcome only, and the two
 * places `Unknown` and `Consumed` must NOT collapse back into one case.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=confirm php vendor/bin/phpunit tests/Feature/EmailConfirmationAlreadyProvenTest.php
 *
 * @package Tests\Feature
 */
final class EmailConfirmationAlreadyProvenTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    private const APP_HOST = 'web.alreadyproven.test';

    private const AUTH_HOST = 'alreadyproven.test';

    /**
     * ⚠️ WRITTEN OVER `pgsql_provisioning`, THE RULE EVERY FIXTURE THAT
     * MAKES AN ACCOUNT KEEPS — the same reason `EmailChangeConfirmationTest::
     * person()` states: the INSERT policy on a tenant wants a context that
     * does not exist yet.
     *
     * @param bool $verified
     * @param string $email
     * @return User
     */
    private function person(bool $verified = false, string $email = 'known@piju.test'): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Known', 'full_name' => 'Known Person', 'email' => $email,
            'password_hash' => Hash::make(self::PASSWORD),
            'email_verified_at' => $verified ? now() : null,
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * The three headers `@inertiajs/core`'s axios actually sends — copied
     * from `InertiaRedirectsTest` and `EmailConfirmationGateTest`, which pin
     * the same contract for the other doors this screen now shares a
     * redirect shape with: `resend()`'s button posts through exactly this,
     * and without it `Inertia::location()` cannot be told apart from an
     * ordinary form post answering with an ordinary 302.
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

    // ------------------------------------------------------- the production bug

    /**
     * ⚠️ END TO END, THE EXACT SEQUENCE THAT SHIPPED BROKEN. `issue()` mints
     * the link `RegisterController` would have mailed; `markProven()` is the
     * accepted invitation's own move, and its docblock already says it
     * retires the signup row — the row this token names is now `consumed_at`
     * NOT NULL before the link is ever opened. Signed in as the very person
     * that row belongs to, `confirm()` must answer `verify_already`, on the
     * application host, and never `verify_unknown` — the sentence that sent
     * two real people to press Resend into a silent no-op.
     */
    public function test_a_signup_link_beaten_by_an_accepted_invitation_lands_on_the_application_host(): void
    {
        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        $person = $this->person(verified: false);
        $confirmations = app(EmailConfirmations::class);

        $token = $confirmations->issue($person, EmailConfirmations::SIGNUP);

        // The invitation's own move: proves the address AND retires this
        // very token, both before the mail is ever opened.
        $confirmations->markProven($person);

        $destination = 'https://' . self::APP_HOST . '/';

        $this->actingAs($person)
            ->post('/verify-email/' . $token)
            ->assertRedirect($destination);

        $this->assertSame(__('auth.verify_already'), session('flash')['message'] ?? null);
        $this->assertNotSame(__('auth.verify_unknown'), session('flash')['message'] ?? null);
    }

    /**
     * ⚠️ THE SAME TOKEN, NO SESSION AT ALL — sent back to the link's page,
     * which tells a guest to sign in first and says nothing about the link.
     */
    public function test_the_same_token_with_no_session_is_sent_to_sign_in_first(): void
    {
        $person = $this->person(verified: false);
        $confirmations = app(EmailConfirmations::class);

        $token = $confirmations->issue($person, EmailConfirmations::SIGNUP);
        $confirmations->markProven($person);

        $this->post('/verify-email/' . $token)
            ->assertRedirect(route('verify-email.confirm', ['token' => $token]));
        $this->assertNull(session('status'));
    }

    // -------------------------------------------------------- unknown, still

    /**
     * ⚠️ THE OTHER HALF OF THE SPLIT, PINNED WHERE IT WOULD BREAK IF
     * `Unknown` AND `Consumed` EVER COLLAPSED BACK INTO ONE CASE. A token
     * nobody ever issued still answers `verify_unknown` — never
     * `verify_used`, which would be a lie of the opposite kind: claiming a
     * link existed and was spent when this table never held it at all.
     */
    public function test_a_token_that_never_existed_still_says_unknown(): void
    {
        $this->actingAs($this->person())->post('/verify-email/not-a-real-token-at-all')
            ->assertRedirect(route('verify-email'))
            ->assertSessionHasErrors('email');

        $message = session('errors')->first('email');

        $this->assertSame(__('auth.verify_unknown'), $message);
        $this->assertNotSame(__('auth.verify_used'), $message);
    }

    // --------------------------------------------------------- change is different

    /**
     * ⚠️ A SPENT `CHANGE` LINK DOES NOT QUALIFY FOR THE GOOD-NEWS BRANCH,
     * EVEN ON AN ACCOUNT WHOSE OWN ADDRESS IS PROVEN. The account being
     * proven is a fact about the address already on `users.email`; it says
     * nothing about whether the address THIS link was moving TO ever
     * landed. `EmailConfirmations::issue()` retires the earlier link of the
     * same purpose the moment a second one is minted — exactly the
     * "corrected a mistyped address" case `EmailConfirmationTest` already
     * covers for `SIGNUP` — and the stale `CHANGE` link must answer
     * `verify_used`, not `verify_already`.
     *
     * ⚠️ AND THE ANSWER NOW LANDS ON THE APPLICATION HOST, NOT ON
     * `/verify-email` — a 2026-09-07 adversarial review's own fix. Being
     * proven is exactly the shape `show()`'s guard exists for: the account
     * this stale token names IS proven (`verified: true` below is the point
     * of the fixture, not incidental), so `confirm()`'s
     * `redirect()->route('verify-email')->withErrors()` used to hand
     * `verify_used` to a screen that would refuse to render it — the guard
     * would fire on the browser's own follow-up GET, overwrite the bag with
     * `verify_already`, and the reader would read a SUCCESS about a move
     * that never happened. This test used to assert only that first hop
     * (`assertRedirect(route('verify-email'))` plus the error bag) and
     * stayed green through exactly that swallow, because nothing here ever
     * made the second GET a real browser would make. The fix short-circuits
     * `confirm()` itself for a proven, signed-in person, so there is only
     * ONE hop to assert now: straight to the application host, carrying the
     * message as the `flash` key `getFlashMessage()` reads, not the error
     * bag `show()` would have drawn.
     */
    public function test_a_spent_change_link_says_used_not_already_even_on_a_proven_account(): void
    {
        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        $person = $this->person(verified: true, email: 'me@piju.test');
        $confirmations = app(EmailConfirmations::class);

        $stale = $confirmations->issue($person, EmailConfirmations::CHANGE, 'first-typo@piju.test');
        $confirmations->issue($person, EmailConfirmations::CHANGE, 'second-typo@piju.test');

        $destination = 'https://' . self::APP_HOST . '/';

        $this->actingAs($person)
            ->post('/verify-email/' . $stale)
            ->assertRedirect($destination);

        $this->assertSame(__('auth.verify_used'), session('flash')['message'] ?? null);
        $this->assertSame('error', session('flash')['type'] ?? null);
        $this->assertNotSame(__('auth.verify_already'), session('flash')['message'] ?? null);
    }

    /**
     * ⚠️ THE REGRESSION THAT MUST NEVER COME BACK. This is the class
     * docblock's own opening sequence — a proven person asks to move to an
     * address somebody else registers first — and it is the HIGH-severity
     * defect the 2026-09-07 review found: `confirm()`'s `Taken` sentence used
     * to be handed to `withErrors()` on a redirect to `/verify-email`, which
     * `show()`'s proven-person guard now refuses to render at all. The error
     * aged out unread, and the reader landed on the application host reading
     * a GREEN "already confirmed, nothing left to do" about an address move
     * that FAILED. Nothing ever told them it was taken.
     */
    public function test_a_proven_person_opening_a_taken_change_link_lands_on_the_application_host_with_the_taken_flash(): void
    {
        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        $person = $this->person(verified: true, email: 'me@piju.test');
        $confirmations = app(EmailConfirmations::class);

        $token = $confirmations->issue($person, EmailConfirmations::CHANGE, 'wanted@piju.test');

        // Somebody else registers the wanted address before the link is
        // opened — `takenByAnybodyElse()`'s own check, exercised for real
        // rather than through the scripted race `EmailConfirmationTest`
        // covers separately.
        DB::connection('pgsql_provisioning')->table('users')->insert([
            'name' => 'Rival', 'full_name' => 'Rival', 'email' => 'wanted@piju.test',
            'password_hash' => 'x', 'is_active' => true,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $destination = 'https://' . self::APP_HOST . '/';

        $this->actingAs($person)
            ->post('/verify-email/' . $token)
            ->assertRedirect($destination);

        $this->assertSame(__('auth.verify_taken'), session('flash')['message'] ?? null);
        $this->assertSame('error', session('flash')['type'] ?? null);
        $this->assertNotSame(__('auth.verify_already'), session('flash')['message'] ?? null);

        $this->assertSame(
            'me@piju.test',
            $person->fresh()->email,
            'a taken change must not move the address either'
        );
    }

    /**
     * ⚠️ THE SAME SWALLOW, A THIRD OUTCOME. `Expired` reaches the identical
     * `withErrors()` line `Taken` and `Consumed` do, so the same guard ate it
     * too — an expired SIGNUP link opened by somebody whose address has since
     * been proven some other way (an accepted invitation, a second device)
     * must still say so, not "already confirmed."
     */
    public function test_a_proven_person_opening_an_expired_link_lands_on_the_application_host_with_the_expired_flash(): void
    {
        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        $person = $this->person(verified: true);
        $token = Str::random(64);

        DB::table('email_verifications')->insert([
            'user_id' => $person->id,
            'email' => $person->email,
            'purpose' => EmailConfirmations::SIGNUP,
            'token_hash' => hash('sha256', $token),
            'created_at' => now()->subDays(5),
            'expires_at' => now()->subDay(),
            'consumed_at' => null,
        ]);

        $destination = 'https://' . self::APP_HOST . '/';

        $this->actingAs($person)
            ->post('/verify-email/' . $token)
            ->assertRedirect($destination);

        $this->assertSame(__('auth.verify_expired'), session('flash')['message'] ?? null);
        $this->assertSame('error', session('flash')['type'] ?? null);
        $this->assertNotSame(__('auth.verify_already'), session('flash')['message'] ?? null);
    }

    // ------------------------------------------------------------- show()

    /**
     * ⚠️ THE SCREEN ITSELF, NOT ONLY THE LINK. `/verify-email` is reachable
     * by a plain visit AND by a genuine Inertia XHR — `resend()`'s own
     * round trip and `POST /register`'s redirect both land an Inertia
     * visit exactly here, which is `show()`'s own reason for answering with
     * `Inertia::location()` rather than a bare `redirect()` (see its
     * docblock; nothing under `resources/js` actually `<Link>`s to this
     * screen). A proven, signed-in person must never see a screen built to
     * ask them to confirm an address that is already confirmed.
     */
    public function test_a_proven_signed_in_visitor_is_sent_on_rather_than_shown_the_screen(): void
    {
        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        $person = $this->person(verified: true);

        $destination = 'https://' . self::APP_HOST . '/';

        $this->actingAs($person)
            ->get('/verify-email')
            ->assertRedirect($destination);

        $this->assertSame(__('auth.verify_already'), session('flash')['message'] ?? null);
    }

    // ----------------------------------------------------------- resend()

    /**
     * ⚠️ `Notification::fake()` IS THE ASSERTION, NOT DECORATION. The
     * sentence changed from `verify_resent` to `verify_already_resend`
     * precisely because the OLD sentence was a lie about mail that never
     * left — `assertNothingSentTo()` proves the send is still skipped, the
     * new copy is what stops the screen from claiming otherwise.
     *
     * ⚠️ AND IT NO LONGER TRAVELS AS `status` ON A `back()` — the MEDIUM
     * defect a 2026-09-07 review found. `VerifyEmail.tsx`'s resend button is
     * an Inertia `form.post`; `back()` sent its XHR to `/verify-email`
     * itself, which `show()`'s own guard now refuses to render for a proven
     * person — it would OVERWRITE this very flash with `verify_already` and
     * bounce the reader off-host, leaving `verify_already_resend` dead copy
     * in every locale. `resend()` now answers the way `show()` does: a
     * `flash` key on the application host. Both shapes of the same button
     * press are asserted here — a plain form post (an ordinary 302) and the
     * real Inertia XHR the button actually sends (a 409 carrying
     * `X-Inertia-Location`, `InertiaRedirectsTest`'s own contract) — because
     * asserting only the first is exactly how the swallow stayed invisible: a
     * bare `assertSessionHasNoErrors()` plus a `status` read never made the
     * second, XHR-shaped request that used to trip the guard.
     */
    public function test_resend_as_a_proven_user_sends_nothing_and_says_so(): void
    {
        Notification::fake();

        Config::set('piju.hosts.app', self::APP_HOST);
        Config::set('piju.hosts.auth', self::AUTH_HOST);

        $person = $this->person(verified: true);
        $destination = 'https://' . self::APP_HOST . '/';

        RateLimiter::clear('verify-email-resend|' . $person->id);

        $this->actingAs($person)
            ->post('/verify-email/resend')
            ->assertRedirect($destination);

        $this->assertSame(__('auth.verify_already_resend'), session('flash')['message'] ?? null);
        $this->assertSame('success', session('flash')['type'] ?? null);

        RateLimiter::clear('verify-email-resend|' . $person->id);

        $this->actingAs($person)
            ->withHeaders($this->inertiaHeaders())
            ->post('/verify-email/resend')
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location', $destination);

        Notification::assertNothingSentTo($person);
    }

    /**
     * ⚠️ THE UNPROVEN PATH IS UNCHANGED, AND THIS IS WHAT PROVES IT. Adding
     * the proven short-circuit above must not turn `resend()` into a route
     * that never mails anybody — an account that genuinely has not
     * confirmed yet still gets a fresh link and the original `verify_resent`
     * sentence.
     */
    public function test_resend_as_an_unproven_user_still_sends_and_says_resent(): void
    {
        Notification::fake();

        $person = $this->person(verified: false);

        RateLimiter::clear('verify-email-resend|' . $person->id);

        $this->actingAs($person)
            ->post('/verify-email/resend')
            ->assertSessionHasNoErrors();

        $this->assertSame(__('auth.verify_resent'), session('status'));
        Notification::assertSentToTimes($person, ConfirmEmail::class, 1);
    }
}
