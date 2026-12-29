<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\ResetPassword;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\RateLimiter;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * A forgotten password.
 *
 * ⚠️ THE ANSWER MUST NOT DEPEND ON WHETHER THE ADDRESS EXISTS, and most of this
 * file is about that. A form that says "no account with that address" is an
 * account-enumeration endpoint with a helpful label, and the sign-in form next
 * door is already deliberately vague — if these two disagree, the pair of them
 * answers the question together.
 *
 * @package Tests\Feature
 */
class PasswordResetTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('reset-request|known@piju.test|127.0.0.1');
        RateLimiter::clear('reset-request|nobody@piju.test|127.0.0.1');
    }

    /**
     * @param bool $active
     * @param string $email
     * @return User
     */
    private function person(bool $active = true, string $email = 'known@piju.test', bool $confirmed = false): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Known', 'full_name' => 'Known Person', 'email' => $email,
            'password_hash' => Hash::make(self::PASSWORD),
            'email_verified_at' => $confirmed ? now() : null,
            'is_active' => $active, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    // ------------------------------------------------------- not telling

    public function test_a_known_and_an_unknown_address_get_the_same_answer(): void
    {
        $this->person();

        $known = $this->post('/forgot-password', ['email' => 'known@piju.test']);
        $unknown = $this->post('/forgot-password', ['email' => 'nobody@piju.test']);

        $known->assertRedirect();
        $unknown->assertRedirect();
        $known->assertSessionHasNoErrors();
        $unknown->assertSessionHasNoErrors();

        // ⚠️ THE SAME SENTENCE, not merely the same status. A page that said
        // "sent" for one and "check your address" for the other would answer
        // the question in prose while the status code kept the secret.
        $this->assertSame(
            session()->get('status'),
            __('passwords.sent'),
            'The two answers differ, which is what tells somebody the address exists.'
        );
    }

    public function test_only_a_real_active_account_is_actually_sent_anything(): void
    {
        Notification::fake();

        $known = $this->person();
        $this->post('/forgot-password', ['email' => 'known@piju.test']);
        $this->post('/forgot-password', ['email' => 'nobody@piju.test']);

        Notification::assertSentTo($known, ResetPassword::class);
        Notification::assertCount(1);
    }

    public function test_a_deactivated_account_is_sent_nothing_and_told_the_same(): void
    {
        // ⚠️ SIGN-IN ALREADY REFUSES THEM, so a working reset would hand them a
        // password that opens nothing — and the difference between "no such
        // address" and "deactivated" is exactly what must not be observable.
        Notification::fake();

        $off = $this->person(false);

        $this->post('/forgot-password', ['email' => 'known@piju.test'])->assertSessionHasNoErrors();

        Notification::assertNothingSentTo($off);
        $this->assertSame(session()->get('status'), __('passwords.sent'));
    }

    // ---------------------------------------------------------- the link

    public function test_the_link_points_at_the_sign_in_host_when_the_split_is_on(): void
    {
        // ⚠️ THE PAGE IT OPENS TAKES A PASSWORD, and every page that takes a
        // password is served from the other name. Laravel builds the default
        // from APP_URL, which under the split is the application host.
        config(['piju.hosts.auth' => 'piju.app']);

        $person = $this->person();
        $notification = new ResetPassword('a-token');
        $mail = $notification->toMail($person);

        $url = collect($mail->actionUrl)->first() ?? $mail->actionUrl;

        $this->assertStringStartsWith('https://piju.app/reset-password/a-token', (string) $url);
    }

    public function test_with_no_split_configured_the_link_is_just_this_host(): void
    {
        config(['piju.hosts.auth' => null]);

        $mail = (new ResetPassword('a-token'))->toMail($this->person());

        $this->assertStringContainsString('/reset-password/a-token', (string) $mail->actionUrl);
        $this->assertStringNotContainsString('https://piju.app', (string) $mail->actionUrl);
    }

    // --------------------------------------------------------- using it

    public function test_a_valid_token_sets_the_password_and_the_new_one_works(): void
    {
        $person = $this->person();
        $token = Password::createToken($person);

        $this->post('/reset-password', [
            'token' => $token,
            'email' => $person->email,
            'password' => 'a-brand-new-password',
            'password_confirmation' => 'a-brand-new-password',
        ])->assertRedirect(route('login'));

        // ⚠️ ASSERTED BY SIGNING IN. `password` and `password_hash` both exist
        // here, and writing the framework's one produces an account that
        // reports a successful reset and only opens to the old password — after
        // the person has spent their one-use token finding out.
        $this->post('/login', ['email' => $person->email, 'password' => 'a-brand-new-password']);
        $this->assertAuthenticatedAs($person);
    }

    /**
     * ⚠️ THE WAY BACK IN FOR AN ACCOUNT THAT NEVER HAD A PASSWORD. The Sentient
     * OS handoff was removed on 2026-11-19 and two imported accounts had no
     * other door: this flow is the only one left to them, so it may never
     * start requiring a password to already exist.
     */
    public function test_an_account_that_never_had_a_password_gets_one_by_email(): void
    {
        Notification::fake();

        $person = $this->person(confirmed: true);
        $person->forceFill(['password_hash' => null])->save();

        $this->post('/forgot-password', ['email' => $person->email])->assertSessionHasNoErrors();
        Notification::assertSentTo($person, ResetPassword::class);

        $this->resetTo($person, 'a-brand-new-password');

        $this->post('/login', ['email' => $person->email, 'password' => 'a-brand-new-password']);
        $this->assertAuthenticatedAs($person);
    }

    /**
     * ⚠️ AN UNCONFIRMED ACCOUNT MAY BE SOMEBODY ELSE'S AT THIS ADDRESS. A new
     * password alone would leave their passkey and paired phone working.
     */
    public function test_resetting_an_unconfirmed_account_takes_every_other_way_in_with_it(): void
    {
        $person = $this->person();
        $this->plantPasskey((int) $person->id);
        $person->createToken('their phone');

        $this->resetTo($person, 'a-brand-new-password');

        $this->assertSame(0, DB::table('passkeys')->where('user_id', $person->id)->count());
        $this->assertSame(0, $person->tokens()->count());
        $this->post('/login', ['email' => $person->email, 'password' => 'a-brand-new-password']);
        $this->assertAuthenticatedAs($person);
    }

    public function test_resetting_a_confirmed_account_keeps_its_passkeys(): void
    {
        $person = $this->person(confirmed: true);
        $this->plantPasskey((int) $person->id);

        $this->resetTo($person, 'a-brand-new-password');

        $this->assertSame(1, DB::table('passkeys')->where('user_id', $person->id)->count());
    }

    private function plantPasskey(int $userId): void
    {
        DB::table('passkeys')->insert(['user_id' => $userId, 'credential_id' => 'planted', 'source' => '{}', 'name' => 'Theirs', 'created_at' => now(), 'updated_at' => now()]);
    }

    private function resetTo(User $person, string $password): void
    {
        $this->post('/reset-password', [
            'token' => Password::createToken($person),
            'email' => $person->email,
            'password' => $password,
            'password_confirmation' => $password,
        ])->assertRedirect(route('login'));
    }

    public function test_the_same_token_cannot_be_used_twice(): void
    {
        $person = $this->person();
        $token = Password::createToken($person);
        $payload = [
            'token' => $token, 'email' => $person->email,
            'password' => 'a-brand-new-password', 'password_confirmation' => 'a-brand-new-password',
        ];

        $this->post('/reset-password', $payload)->assertRedirect(route('login'));
        $this->post('/logout');

        $this->post('/reset-password', array_merge($payload, [
            'password' => 'a-third-password', 'password_confirmation' => 'a-third-password',
        ]))->assertSessionHasErrors('email');

        $this->post('/login', ['email' => $person->email, 'password' => 'a-third-password']);
        $this->assertGuest();
    }

    public function test_a_token_belonging_to_somebody_else_is_refused(): void
    {
        $mine = $this->person();
        $theirs = $this->person(true, 'other@piju.test');

        $this->post('/reset-password', [
            'token' => Password::createToken($theirs),
            'email' => $mine->email,
            'password' => 'a-brand-new-password',
            'password_confirmation' => 'a-brand-new-password',
        ])->assertSessionHasErrors('email');

        $this->assertTrue(Hash::check(self::PASSWORD, $mine->refresh()->password_hash));
    }

    public function test_a_short_password_is_refused(): void
    {
        $person = $this->person();

        $this->post('/reset-password', [
            'token' => Password::createToken($person),
            'email' => $person->email,
            'password' => 'short', 'password_confirmation' => 'short',
        ])->assertSessionHasErrors('password');
    }

    public function test_the_form_renders_without_checking_the_token(): void
    {
        // ⚠️ DELIBERATE. Checking it here would make the page answer "is this
        // token valid", which is a question worth asking a stolen link. It is
        // checked once, on the POST, where a wrong answer costs an attempt.
        $this->get('/reset-password/not-a-real-token?email=known@piju.test')->assertOk();
    }

    public function test_requests_are_rate_limited(): void
    {
        $this->person();

        for ($i = 0; $i < 5; $i++) {
            $this->post('/forgot-password', ['email' => 'known@piju.test']);
        }

        $this->post('/forgot-password', ['email' => 'known@piju.test'])
            ->assertSessionHasErrors('email');
    }

    // ---------------------------------------------- the guest root view

    /**
     * ⚠️ THE SECOND AND THIRD OF PHASE 7's THREE, PROVING `guestScreen()` IS
     * ACTUALLY REACHED for both halves of this controller — see
     * `RegisterTest::test_the_register_screen_renders_through_the_guest_
     * root_view`'s own note on why these live here rather than in
     * `GuestScreenTest`.
     */
    public function test_the_forgot_password_screen_renders_through_the_guest_root_view(): void
    {
        $this->get('/forgot-password')
            ->assertOk()
            ->assertViewIs('inertia-auth')
            ->assertInertia(function (AssertableInertia $page): void {
                $page->component('Auth/ForgotPassword')
                    ->whereNull('chrome')
                    ->whereNull('settings')
                    ->whereNull('reader')
                    ->where('title', __('passwords.forgot_title'))
                    ->where('lead', __('passwords.forgot_lead'))
                    ->has('langs', count(\App\Support\Locales::shipped()));
            });
    }

    /**
     * ⚠️ AND THE TOKEN IS STILL NOT CHECKED TO RENDER THIS PAGE — the same
     * invariant `test_the_form_renders_without_checking_the_token` pins, now
     * also true of what actually reaches the screen: a bogus token still
     * comes back as a `token` prop, not a 404 or a redirect.
     */
    public function test_the_reset_password_screen_renders_through_the_guest_root_view(): void
    {
        $this->get('/reset-password/not-a-real-token?email=known@piju.test')
            ->assertOk()
            ->assertViewIs('inertia-auth')
            ->assertInertia(function (AssertableInertia $page): void {
                $page->component('Auth/ResetPassword')
                    ->whereNull('chrome')
                    ->whereNull('settings')
                    ->whereNull('reader')
                    ->where('title', __('passwords.reset_title'))
                    ->where('token', 'not-a-real-token')
                    ->where('email', 'known@piju.test')
                    ->has('langs', count(\App\Support\Locales::shipped()));
            });
    }
}
