<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

/**
 * Signing in.
 *
 * ⚠️ WHAT IS ASSERTED HERE IS MOSTLY WHAT MUST NOT HAPPEN. A sign-in that works
 * is easy to see and easy to test; the ways it goes wrong are all invisible from
 * the outside — a session id that survives the login, a deactivated account that
 * still opens the door, an answer that says which addresses have accounts, a
 * destination the caller picked.
 */
class SignInTest extends TestCase
{
    private const PASSWORD = 'correct-horse-battery';

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('someone@piju.test|127.0.0.1');
        RateLimiter::clear('someone|127.0.0.1');
        RateLimiter::clear('nobody|127.0.0.1');
        RateLimiter::clear('|127.0.0.1');
    }

    private function person(
        bool $active = true,
        string $email = 'someone@piju.test',
        ?string $username = null,
    ): User {
        $id = DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Someone',
            'email' => $email,
            'username' => $username,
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

    public function test_the_right_password_signs_a_person_in(): void
    {
        $person = $this->person();

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect();

        $this->assertTrue(Auth::check());
        $this->assertSame($person->id, Auth::id());
    }

    /**
     * ⚠️ THE STAMP IS WRITTEN BY THE GUARD'S EVENT, NOT BY THIS CONTROLLER, and
     * that is the whole design. A person arrives through this form, a passkey,
     * Google, Apple, a Sentient OS handoff or a fresh registration — six doors
     * in five files — and `Illuminate\Auth\Events\Login` is fired by the guard
     * behind all of them, so a seventh added tomorrow is stamped without
     * knowing {@see \App\Listeners\RecordLastSignIn} exists.
     */
    public function test_signing_in_records_when_they_last_got_in(): void
    {
        $person = $this->person();

        $this->assertNull(
            DB::table('users')->where('id', $person->id)->value('last_login_at'),
            'an account that has never signed in is null, and that is the interesting value'
        );

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertRedirect();

        $this->assertNotNull(DB::table('users')->where('id', $person->id)->value('last_login_at'));
    }

    /** ⚠️ AND A REFUSED ATTEMPT RECORDS NOTHING. The event fires on a sign-in. */
    public function test_a_refused_attempt_records_nothing(): void
    {
        $person = $this->person();

        $this->post('/login', ['email' => $person->email, 'password' => 'nope'])
            ->assertSessionHasErrors('email');

        $this->assertNull(DB::table('users')->where('id', $person->id)->value('last_login_at'));
    }

    public function test_the_wrong_password_does_not(): void
    {
        $person = $this->person();

        $this->post('/login', ['email' => $person->email, 'password' => 'nope'])
            ->assertSessionHasErrors('email');

        $this->assertFalse(Auth::check());
    }

    /**
     * ⚠️ THE SAME SENTENCE FOR BOTH. If "no such account" and "wrong password"
     * read differently, the form answers the question "does this address have an
     * account here" for anybody who asks it.
     */
    public function test_an_unknown_address_fails_exactly_as_a_wrong_password_does(): void
    {
        $person = $this->person();

        $wrongPassword = $this->post('/login', ['email' => $person->email, 'password' => 'nope'])
            ->assertSessionHasErrors('email')
            ->getSession()->get('errors')->getBag('default')->get('email');

        $this->flushSession();

        $noSuchAccount = $this->post('/login', ['email' => 'nobody@piju.test', 'password' => 'nope'])
            ->assertSessionHasErrors('email')
            ->getSession()->get('errors')->getBag('default')->get('email');

        $this->assertSame($wrongPassword, $noSuchAccount);
        $this->assertNotSame([], $wrongPassword, 'the premise: there is a message to compare');
    }

    /**
     * ⚠️ `is_active` IS PART OF THE CREDENTIALS, not a check afterwards. A
     * suspended person must not sign in, and must not learn from the answer
     * that their account is still there.
     */
    public function test_a_deactivated_account_cannot_sign_in(): void
    {
        $person = $this->person(active: false, email: 'suspended@piju.test');

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertSessionHasErrors('email');

        $this->assertFalse(Auth::check());
    }

    public function test_a_username_signs_a_person_in(): void
    {
        $person = $this->person(username: 'someone');

        $this->post('/login', ['email' => 'someone', 'password' => self::PASSWORD])
            ->assertRedirect();

        $this->assertTrue(Auth::check());
        $this->assertSame($person->id, Auth::id());
    }

    /**
     * ⚠️ THE SAME SENTENCE AGAIN, FOR THE OTHER KIND OF IDENTIFIER. Dropping
     * the `email` rule from the request is what makes this possible to get
     * wrong: a format check would answer a username with "that is not a valid
     * email address", which is a different sentence and so a way to ask what
     * shape of identifier an account here has.
     */
    public function test_a_username_nobody_holds_fails_exactly_as_a_wrong_password_does(): void
    {
        $person = $this->person(username: 'someone');

        $wrongPassword = $this->post('/login', ['email' => 'someone', 'password' => 'nope'])
            ->assertSessionHasErrors('email')
            ->getSession()->get('errors')->getBag('default')->get('email');

        $this->flushSession();

        $noSuchAccount = $this->post('/login', ['email' => 'nobody', 'password' => 'nope'])
            ->assertSessionHasErrors('email')
            ->getSession()->get('errors')->getBag('default')->get('email');

        $this->assertSame($wrongPassword, $noSuchAccount);
        $this->assertNotSame([], $wrongPassword, 'the premise: there is a message to compare');
    }

    /** ⚠️ `is_active` IS IN THE CREDENTIALS ON BOTH ROADS IN, not just the address one. */
    public function test_a_deactivated_account_cannot_sign_in_by_username_either(): void
    {
        $this->person(active: false, email: 'suspended@piju.test', username: 'suspended');

        $this->post('/login', ['email' => 'suspended', 'password' => self::PASSWORD])
            ->assertSessionHasErrors('email');

        $this->assertFalse(Auth::check());
    }

    /**
     * ⚠️ THE ACCOUNT WITH NO USERNAME IS THE ONE THIS PROTECTS. `users.username`
     * is nullable and most rows are null, so a box holding nothing but spaces
     * must not become a lookup at all — `required` lets it through, and
     * `LoginRequest::identify()` is what turns it back.
     */
    public function test_a_box_holding_only_spaces_is_refused_and_opens_nothing(): void
    {
        $this->person();

        $this->post('/login', ['email' => '   ', 'password' => self::PASSWORD])
            ->assertSessionHasErrors('email');

        $this->assertFalse(Auth::check());
    }

    /**
     * ⚠️ TRIMMED, BECAUSE A PASTED IDENTIFIER CARRIES WHITESPACE. Copying a
     * username out of a chat message brings a trailing space with it, and a
     * sign-in that fails for that reason fails invisibly.
     */
    public function test_a_pasted_username_with_whitespace_around_it_still_signs_in(): void
    {
        $person = $this->person(username: 'someone');

        $this->post('/login', ['email' => ' someone ', 'password' => self::PASSWORD])
            ->assertRedirect();

        $this->assertSame($person->id, Auth::id());
    }

    /**
     * ⚠️ THIS DOES NOT PIN THE CONTROLLER'S regenerate() CALL, AND SAYING SO IS
     * THE POINT. Deleting that line leaves this test green: Laravel's
     * SessionGuard migrates the session itself inside Auth::attempt(), so the id
     * changes either way. Measured, by removing the line and re-running.
     *
     * What it pins is the PROPERTY — an authenticated session never keeps the
     * id an anonymous visitor arrived with — no matter which layer provides it.
     * That is worth a test, because the day the guard is swapped for an SSO one
     * this is the thing that must remain true. The explicit call stays as belt
     * and braces, and this docblock is what stops somebody reading its presence
     * here as evidence that it is doing the work.
     */
    public function test_the_session_id_changes_when_a_person_signs_in(): void
    {
        $person = $this->person();

        $this->startSession();
        $before = session()->getId();

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD]);

        $this->assertNotSame($before, session()->getId());
    }

    public function test_too_many_attempts_are_made_to_wait(): void
    {
        $person = $this->person();

        for ($i = 0; $i < 5; $i++) {
            $this->post('/login', ['email' => $person->email, 'password' => 'nope']);
            $this->flushSession();
        }

        $this->post('/login', ['email' => $person->email, 'password' => self::PASSWORD])
            ->assertSessionHasErrors('email');

        // ⚠️ AND THE RIGHT PASSWORD DOES NOT GET THROUGH EITHER. A throttle that
        // only counted failures would let an attacker who guessed correctly on
        // the sixth try straight in.
        $this->assertFalse(Auth::check());
    }

    /**
     * ⚠️ A SPACE IS NOT A FRESH SET OF ATTEMPTS. The key is built from what was
     * typed, so an untrimmed one would count ` someone`, `someone ` and
     * `someone` separately while all three open the same account — five tries
     * each, for as many spaces as an attacker cares to add.
     */
    public function test_padding_the_box_does_not_buy_more_attempts(): void
    {
        $person = $this->person(username: 'someone');

        for ($i = 0; $i < 5; $i++) {
            $this->post('/login', ['email' => 'someone', 'password' => 'nope']);
            $this->flushSession();
        }

        $this->post('/login', ['email' => '  someone  ', 'password' => self::PASSWORD])
            ->assertSessionHasErrors('email');

        $this->assertFalse(Auth::check());
        $this->assertNotNull($person->id);
    }

    /**
     * ⚠️ THE DESTINATION IS CONFIGURATION. Not `?next=`, not `intended`, not the
     * Referer -- an open redirect on the host that takes the password is the one
     * that gets used.
     */
    public function test_the_destination_after_signing_in_cannot_be_chosen_by_the_caller(): void
    {
        Config::set('piju.hosts.app', 'web.piju.test');
        $person = $this->person();

        $this->post('/login?next=https://evil.test', [
            'email' => $person->email,
            'password' => self::PASSWORD,
            'next' => 'https://evil.test',
            'intended' => 'https://evil.test',
        ])->assertRedirect('https://web.piju.test/');
    }

    public function test_signing_out_ends_the_session(): void
    {
        $person = $this->person();

        $this->actingAs($person)->post('/logout')->assertRedirect();

        $this->assertFalse(Auth::check());
    }

    /**
     * ⚠️ POST ONLY. A GET logout is signed out by a prefetch, a crawler, or an
     * <img src> in somebody's note.
     */
    public function test_logout_refuses_a_get(): void
    {
        $this->actingAs($this->person())->get('/logout')->assertStatus(405);
    }
}
