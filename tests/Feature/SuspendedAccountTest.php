<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

/**
 * Suspending an account, and what it is supposed to take away.
 *
 * ⚠️ EVERY GATE ON `is_active` WAS ON A DOOR THAT ONLY A CREDENTIAL OPENS.
 * {@see \App\Http\Requests\LoginRequest::authenticate()}, the passkey door,
 * `Api\TokenController` and the two-factor challenge each refuse a suspended
 * account when a password, a key or a code is presented — and somebody already
 * signed in presents none of those, ever again. So a suspension did not stop
 * anybody: their live session ran to the end of a THIRTY-DAY idle window
 * (`SESSION_LIFETIME=43200`), and their recaller cookie signed them back in for
 * the 400 days `CookieJar::forever()` gives it.
 *
 * {@see \App\Services\Auth\ActiveUserProvider} is the fix, and this file is what
 * would notice its removal: `config/auth.php` reverted to the framework's
 * `eloquent` driver leaves the whole rest of the suite green.
 *
 * ⚠️ AND EVERY TEST HERE CALLS `forgetGuards()` BETWEEN THE TWO REQUESTS.
 * `SessionGuard::user()` memoises the person it resolved, and this suite does
 * not rebuild the container per request — so without it the second request
 * answers out of the FIRST one's memory and the provider is never asked. The
 * production shape being modelled is the plain one: a new process, a new guard,
 * the same session cookie. `ApiDeviceRevokeTest` names the same trap.
 *
 * @package Tests\Feature
 */
class SuspendedAccountTest extends TestCase
{
    private const PASSWORD = 'correct-horse-battery';

    /** An account this screen may act on, and the superadmin who acts. */
    private const THEM = 901;
    private const ROOT = 902;

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('them@piju.test|127.0.0.1');
    }

    /**
     * Somebody with a password, a workspace and a session to lose.
     *
     * @return User
     */
    private function person(): User
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            'id' => self::THEM,
            'name' => 'Them',
            'full_name' => 'Them',
            'email' => 'them@piju.test',
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT,
            'user_id' => self::THEM,
            'role' => 'admin',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail(self::THEM);
    }

    /** The superadmin who presses the button on /system/users. */
    private function root(): User
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            'id' => self::ROOT,
            'name' => 'Root',
            'full_name' => 'Root',
            'email' => 'root@piju.test',
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => true,
            'is_superadmin' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return User::findOrFail(self::ROOT);
    }

    /** What an operator's suspension writes, without going through the screen. */
    private function suspend(bool $suspended = true): void
    {
        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', self::THEM)
            ->update(['is_active' => !$suspended, 'updated_at' => now()]);
    }

    /** A fresh guard, as the next request in a new process would build one. */
    private function theirNextRequest(): void
    {
        $this->app['auth']->forgetGuards();
    }

    private function signIn(bool $remember = false): \Illuminate\Testing\TestResponse
    {
        return $this->post('/login', array_filter([
            'email' => 'them@piju.test',
            'password' => self::PASSWORD,
            'remember' => $remember ? 1 : null,
        ]))->assertRedirect();
    }

    // ── The live session ────────────────────────────────────────────────────

    /**
     * ⚠️ THE ONE THAT REGRESSED FROM TWO HOURS TO THIRTY DAYS. The session's
     * idle window was two hours when these gates were written, so a suspension
     * that only took effect at the end of it was wrong and nearly invisible.
     * `SESSION_LIFETIME=43200` — thirty days, live since 2026-09-15 — is what
     * turned that into a suspended person keeping the product for a MONTH, on
     * the one control /system/users offers for stopping somebody now.
     *
     * Nothing in app/Http/Middleware re-reads `is_active`, so the only place
     * this can be asked on a request carrying no credential is the guard's
     * provider: `SessionGuard::user()` hands it the id out of the session and
     * takes whatever comes back. Now it gets nothing back.
     *
     * @return void
     */
    public function test_a_suspended_account_is_a_guest_on_its_very_next_request(): void
    {
        $person = $this->person();

        $this->signIn();
        $this->assertAuthenticatedAs($person);

        $this->suspend();
        $this->theirNextRequest();

        $this->get('/account/profile')->assertRedirect(route('login'));
        $this->assertGuest();
    }

    /**
     * ⚠️ THE PREMISE, AND WITHOUT IT THE TEST ABOVE PASSES FOR A BROKEN GUARD.
     * A provider that answered `null` for everybody would satisfy every
     * refusal in this file; this is what says the session survives a second
     * request at all when nobody has been suspended.
     *
     * @return void
     */
    public function test_an_account_nobody_suspended_keeps_its_session(): void
    {
        $person = $this->person();

        $this->signIn();
        $this->theirNextRequest();

        $this->get('/account/profile')->assertOk();
        $this->assertAuthenticatedAs($person);
    }

    // ── The recaller cookie ─────────────────────────────────────────────────

    /**
     * ⚠️ THE PREMISE AGAIN, FOR THE OTHER DOOR. `retrieveByToken()` is reached
     * with NO SESSION AT ALL, so a test that only proved a refusal would also
     * pass for a recaller that never worked. This is what makes the next test
     * mean something.
     *
     * @return void
     */
    public function test_the_recaller_cookie_signs_an_active_account_back_in(): void
    {
        $person = $this->person();

        [$name, $value] = $this->recallerFrom($this->signIn(remember: true));

        $this->forgetTheSession();

        $this->withCookie($name, $value)->get('/account/profile')->assertOk();
        $this->assertAuthenticatedAs($person);
        $this->assertTrue(Auth::viaRemember(), 'the session was not actually thrown away');
    }

    /**
     * ⚠️ THE COOKIE OUTLIVES THE SUSPENSION BY UP TO 400 DAYS, and nothing
     * downstream of it asks a second question. `CookieJar::forever()` is
     * 576,000 minutes in this framework version, `SystemUsersController::suspend()`
     * rotated no token until now, and `remember_token` is otherwise rewritten in
     * exactly ONE place in the whole codebase — `PasswordResetController`. For
     * an account created through SSO or a social provider `password_hash` is
     * null, so "reset the password you have never had" was the only lever an
     * operator had over this cookie.
     *
     * Reproduced before the fix: suspend, throw the session away, send one GET
     * carrying only the recaller — `Auth::check()` true, `viaRemember()` true.
     *
     * @return void
     */
    public function test_the_recaller_cookie_does_not_sign_a_suspended_account_back_in(): void
    {
        $this->person();

        [$name, $value] = $this->recallerFrom($this->signIn(remember: true));

        $this->suspend();
        $this->forgetTheSession();

        $this->withCookie($name, $value)->get('/account/profile')->assertRedirect(route('login'));
        $this->assertGuest();
    }

    // ── Lifting it ──────────────────────────────────────────────────────────

    /**
     * ⚠️ THE REFUSAL MUST BE THE COLUMN AND NOTHING ELSE. A gate that shut an
     * account for good — a rotated token read as a broken row, a memoised
     * refusal — would look identical to this file's other tests and would be
     * found by an operator, on a person, after the fact.
     *
     * @return void
     */
    public function test_lifting_the_suspension_lets_them_sign_in_again(): void
    {
        $person = $this->person();

        $this->suspend();

        $this->post('/login', ['email' => 'them@piju.test', 'password' => self::PASSWORD])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        $this->suspend(suspended: false);
        RateLimiter::clear('them@piju.test|127.0.0.1');
        $this->theirNextRequest();

        $this->signIn();
        $this->assertAuthenticatedAs($person);

        $this->theirNextRequest();
        $this->get('/account/profile')->assertOk();
    }

    // ── What the screen writes ──────────────────────────────────────────────

    /**
     * ⚠️ BELT AND BRACES, AND THE BRACES ARE THE POINT. The provider above
     * already refuses the cookie while `is_active` is false — but a cookie that
     * is refused is still a cookie, sitting in a browser for 400 days, and the
     * day somebody lifts the suspension it starts working again and signs in a
     * machine nobody remembers leaving open. Rotating the token is what makes
     * lifting a suspension mean what it says: the person signs in again.
     *
     * @return void
     */
    public function test_suspending_from_the_system_screen_rotates_the_recaller_token(): void
    {
        $this->person();
        $root = $this->root();

        $this->signIn(remember: true);

        $armed = DB::connection('pgsql_reporting')->table('users')
            ->where('id', self::THEM)->value('remember_token');
        $this->assertNotNull($armed, 'the premise: there is a recaller to kill');

        $this->theirNextRequest();

        $this->actingAs($root)
            ->post('/system/users/' . self::THEM . '/suspend', ['suspended' => 1])
            ->assertRedirect();

        $after = DB::connection('pgsql_reporting')->table('users')
            ->where('id', self::THEM)->value('remember_token');

        $this->assertNotNull($after);
        $this->assertNotSame($armed, $after, 'the suspension left the recaller alive');
    }

    /**
     * ⚠️ AND ONLY ON THE WAY DOWN. One route serves both directions, so a
     * rotation written outside the `if` would invalidate a recaller the person
     * armed AFTER being let back in — signing them out of a browser for a
     * button somebody else pressed on their behalf.
     *
     * @return void
     */
    public function test_restoring_an_account_leaves_its_recaller_token_alone(): void
    {
        $this->person();
        $root = $this->root();

        $this->suspend();

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', self::THEM)
            ->update(['remember_token' => 'a-recaller-armed-after-they-came-back']);

        $this->actingAs($root)
            ->post('/system/users/' . self::THEM . '/suspend', ['suspended' => 0])
            ->assertRedirect();

        $this->assertSame(
            'a-recaller-armed-after-they-came-back',
            DB::connection('pgsql_reporting')->table('users')->where('id', self::THEM)->value('remember_token')
        );
        $this->assertTrue(
            (bool) DB::connection('pgsql_reporting')->table('users')->where('id', self::THEM)->value('is_active')
        );
    }

    // ── Plumbing ────────────────────────────────────────────────────────────

    /**
     * The recaller the sign-in queued, decrypted, as the browser would send it
     * back.
     *
     * @param \Illuminate\Testing\TestResponse $response
     * @return array{0: string, 1: string}
     */
    private function recallerFrom(\Illuminate\Testing\TestResponse $response): array
    {
        $name = Auth::guard('web')->getRecallerName();

        $response->assertCookie($name);

        return [$name, (string) $response->getCookie($name)->getValue()];
    }

    /**
     * Throw the session away and leave the cookie holding the whole sign-in.
     *
     * ⚠️ BOTH HALVES, OR THE RECALLER IS NEVER REACHED. `SessionGuard::user()`
     * only looks at the cookie once the session has told it nothing, and it
     * only asks either once its memoised user is gone.
     *
     * @return void
     */
    private function forgetTheSession(): void
    {
        $this->flushSession();
        $this->theirNextRequest();
    }
}
