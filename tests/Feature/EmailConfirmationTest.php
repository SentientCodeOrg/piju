<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\ConfirmEmail;
use App\Services\Auth\EmailConfirmationOutcome;
use App\Services\Auth\EmailConfirmations;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia;
use ReflectionProperty;
use Tests\TestCase;

/**
 * Proving that the address a signup typed belongs to whoever typed it —
 * the ninth guest screen and the wiring that sends a fresh account to it.
 *
 * ⚠️ `ConfirmEmail`'s TOKEN IS `private readonly` AND STAYS THAT WAY — it is
 * step 0's own file, listed in the build sheet as already built and not to be
 * touched. `Notification::fake()` still hands the instance to an assertion
 * closure, so `tokenFrom()` reads it back with `ReflectionProperty` rather
 * than adding a getter no production code would ever call.
 *
 * @package Tests\Feature
 */
class EmailConfirmationTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    protected function setUp(): void
    {
        parent::setUp();

        RateLimiter::clear('register|127.0.0.1');
    }

    /**
     * @param array<string, mixed> $overrides
     * @return array<string, mixed>
     */
    private function payload(array $overrides = []): array
    {
        return array_merge([
            'full_name' => 'New Person',
            'email' => 'new@piju.test',
            'password' => self::PASSWORD,
            'password_confirmation' => self::PASSWORD,
        ], $overrides);
    }

    /**
     * @param bool $active
     * @param string $email
     * @return User
     */
    private function person(bool $active = true, string $email = 'known@piju.test'): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Known', 'full_name' => 'Known Person', 'email' => $email,
            'password_hash' => Hash::make(self::PASSWORD),
            'is_active' => $active, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    private function tokenFrom(ConfirmEmail $notification): string
    {
        $property = new ReflectionProperty(ConfirmEmail::class, 'token');
        $property->setAccessible(true);

        return (string) $property->getValue($notification);
    }

    // ------------------------------------------------------ registering

    public function test_registering_sends_one_confirmation_mail_and_proves_nothing_yet(): void
    {
        Notification::fake();

        $this->post('/register', $this->payload())->assertRedirect(route('verify-email'));

        $person = User::where('email', 'new@piju.test')->firstOrFail();

        $this->assertNull($person->email_verified_at);

        Notification::assertSentToTimes($person, ConfirmEmail::class, 1);
    }

    public function test_a_fresh_signup_lands_on_the_verify_email_screen(): void
    {
        Notification::fake();

        $response = $this->post('/register', $this->payload());

        $response->assertRedirect(route('verify-email'));
        $this->followRedirects($response)->assertOk();
    }

    // ------------------------------------------------------------ using it

    public function test_opening_the_link_confirms_the_address_and_stamps_the_column(): void
    {
        Notification::fake();

        $this->post('/register', $this->payload());

        $person = User::where('email', 'new@piju.test')->firstOrFail();
        $token = null;

        Notification::assertSentTo(
            $person,
            ConfirmEmail::class,
            function (ConfirmEmail $notification) use (&$token): bool {
                $token = $this->tokenFrom($notification);

                return true;
            }
        );

        $this->assertIsString($token);

        // ⚠️ THE SAME BROWSER THAT REGISTERED, so the confirmed person is the
        // one signed in — the branch that sends them on into the application
        // rather than to `/login`.
        $this->post('/verify-email/' . $token)->assertRedirect();

        $this->assertNotNull($person->refresh()->email_verified_at);
    }

    public function test_the_same_token_cannot_be_used_twice(): void
    {
        Notification::fake();

        $this->post('/register', $this->payload());

        $person = User::where('email', 'new@piju.test')->firstOrFail();
        $token = null;

        Notification::assertSentTo(
            $person,
            ConfirmEmail::class,
            function (ConfirmEmail $notification) use (&$token): bool {
                $token = $this->tokenFrom($notification);

                return true;
            }
        );

        $this->post('/verify-email/' . $token);

        // ⚠️ READ BACK FROM THE DATABASE, NOT `$person->refresh()` AGAINST A
        // `now()` TAKEN HERE. `timestamptz(0)` ROUNDS, `Carbon` TRUNCATES — a
        // stamp `consume()` wrote a moment ago can sit a whole second AHEAD of
        // one this test would build fresh, so the only comparison that cannot
        // pass by accident is the SECOND open's row against a byte-identical
        // read of what the FIRST open actually wrote.
        $firstEmailVerifiedAt = DB::table('users')->where('id', $person->id)->value('email_verified_at');
        $firstConsumedAt = DB::table('email_verifications')
            ->where('token_hash', hash('sha256', $token))
            ->value('consumed_at');

        $this->assertNotNull($firstEmailVerifiedAt, 'the first open must have proven the address');
        $this->assertNotNull($firstConsumedAt, 'the first open must have spent the row');

        // ⚠️ THE SECOND OPEN IS NOT AN ERROR SCREEN ANY MORE — the exact
        // production bug this whole change exists for. `consume()` now reads
        // the row regardless of `consumed_at` and answers `Consumed` rather
        // than `Unknown`; signed in as the very person the first click just
        // confirmed, `EmailConfirmationController::confirm()` finds that
        // account already proven and answers the same way a fresh
        // `Confirmed` would — on into the application with a success flash —
        // rather than bouncing them back to `/verify-email` with a string
        // that used to say "we do not know that link" about a link this
        // table remembers perfectly well.
        $this->post('/verify-email/' . $token)->assertRedirect();

        $this->assertSame(__('auth.verify_already'), session('flash')['message'] ?? null);

        // ⚠️ THE NAME OF THIS TEST IS A DATABASE CLAIM, NOT A SCREEN STRING —
        // no version of it, before these two assertions, ever asked the
        // database anything: the string check above holds even if the second
        // open silently re-wrote every column `consume()` touches. "Cannot be
        // used twice" means the second open changes NOTHING: the same
        // `email_verified_at`, byte for byte, and the same `consumed_at`.
        $this->assertSame(
            $firstEmailVerifiedAt,
            DB::table('users')->where('id', $person->id)->value('email_verified_at'),
            'the second open must not move the confirmed stamp at all'
        );

        $this->assertSame(
            $firstConsumedAt,
            DB::table('email_verifications')->where('token_hash', hash('sha256', $token))->value('consumed_at'),
            'the second open must not touch consumed_at either'
        );
    }

    /**
     * ⚠️ THE SIBLING CASE THE TEST ABOVE DOES NOT COVER. A signup token
     * proves the address already on `users.email`; a CHANGE token MOVES it —
     * a second open re-running that write is a materially different failure
     * (a stranger's stale link overwriting an address a second time) from a
     * second open re-stamping the same `email_verified_at`. The runtime
     * property already holds — `consume()`'s lock and its `Consumed` branch
     * make no distinction between purposes — this is the missing proof, not
     * a fix.
     */
    public function test_a_spent_change_token_cannot_move_the_email_a_second_time(): void
    {
        $person = $this->person(email: 'old@piju.test');
        $confirmations = app(EmailConfirmations::class);

        $token = $confirmations->issue($person, EmailConfirmations::CHANGE, 'new@piju.test');

        $this->actingAs($person)->post('/verify-email/' . $token);

        $firstEmail = DB::table('users')->where('id', $person->id)->value('email');
        $this->assertSame('new@piju.test', $firstEmail, 'the first open must have moved the address');

        $this->actingAs($person)->post('/verify-email/' . $token)->assertRedirect();

        $this->assertSame(
            $firstEmail,
            DB::table('users')->where('id', $person->id)->value('email'),
            'a spent CHANGE token must not move the address a second time'
        );
    }

    public function test_an_expired_token_says_so(): void
    {
        $person = $this->person();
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

        $this->actingAs($person)->post('/verify-email/' . $token)
            ->assertRedirect(route('verify-email'))
            ->assertSessionHasErrors('email');

        $this->assertSame(__('auth.verify_expired'), session('errors')->first('email'));
        $this->assertNull($person->refresh()->email_verified_at);
    }

    public function test_an_unknown_token_says_so_too(): void
    {
        $this->actingAs($this->person())->post('/verify-email/not-a-real-token')
            ->assertRedirect(route('verify-email'))
            ->assertSessionHasErrors('email');

        $this->assertSame(__('auth.verify_unknown'), session('errors')->first('email'));
    }

    // --------------------------------------------- only from the account's own session

    /**
     * ⚠️ OPENING THE LINK PROVES NOTHING. Mail scanners open every link, and
     * an unconfirmed account may be somebody else's at this address: the
     * owner of the mailbox clicking it — or their scanner — must not prove an
     * account its maker still holds the password to.
     */
    public function test_opening_the_link_draws_a_button_and_proves_nothing(): void
    {
        $person = $this->person();
        $token = app(EmailConfirmations::class)->issue($person, EmailConfirmations::SIGNUP);

        $this->actingAs($person)->get('/verify-email/' . $token)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Auth/VerifyEmail')
                ->where('canResend', true)
                ->where('action', route('verify-email.confirm.post', ['token' => $token]))
                ->where('labels.resend', __('auth.verify_link_confirm')));

        $this->assertNull($person->refresh()->email_verified_at);
    }

    /**
     * ⚠️ THE BUTTON IS AN INERTIA POST, so the answer that crosses to the
     * application host is a 409 location, never a 302 the XHR would follow.
     */
    public function test_pressing_the_button_confirms_and_answers_inertia_with_a_location(): void
    {
        $person = $this->person();
        $token = app(EmailConfirmations::class)->issue($person, EmailConfirmations::SIGNUP);

        $this->actingAs($person)
            ->post('/verify-email/' . $token, [], ['X-Inertia' => 'true'])
            ->assertStatus(409)
            ->assertHeader('X-Inertia-Location');

        $this->assertNotNull($person->refresh()->email_verified_at);
    }

    public function test_a_guest_is_told_to_sign_in_and_cannot_spend_the_link(): void
    {
        $person = $this->person();
        $token = app(EmailConfirmations::class)->issue($person, EmailConfirmations::SIGNUP);

        $this->get('/verify-email/' . $token)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('canResend', false)
                ->where('body', __('auth.verify_link_sign_in')));

        $this->post('/verify-email/' . $token)
            ->assertRedirect(route('verify-email.confirm', ['token' => $token]));

        $this->assertNull($person->refresh()->email_verified_at);
        $this->assertNull(DB::table('email_verifications')->where('token_hash', hash('sha256', $token))->value('consumed_at'));
    }

    /** Another account's session reads what a guest reads, and spends nothing. */
    public function test_another_account_cannot_spend_the_link(): void
    {
        $person = $this->person();
        $other = $this->person(email: 'other@piju.test');
        $token = app(EmailConfirmations::class)->issue($person, EmailConfirmations::SIGNUP);

        $this->actingAs($other)->get('/verify-email/' . $token)
            ->assertInertia(fn (AssertableInertia $page) => $page->where('canResend', false));

        $this->actingAs($other)->post('/verify-email/' . $token)
            ->assertRedirect(route('verify-email.confirm', ['token' => $token]));

        $this->assertNull($person->refresh()->email_verified_at);
        $this->assertNull($other->refresh()->email_verified_at);
    }

    /**
     * ⚠️ A CHANGE LINK TOO. Moving an account onto somebody else's address
     * and letting their scanner open the mail would be the same takeover.
     */
    public function test_a_change_link_moves_nothing_without_the_accounts_session(): void
    {
        $person = $this->person(email: 'old@piju.test');
        $token = app(EmailConfirmations::class)->issue($person, EmailConfirmations::CHANGE, 'new@piju.test');

        $this->get('/verify-email/' . $token)->assertOk();
        $this->post('/verify-email/' . $token)->assertRedirect();

        $this->assertSame('old@piju.test', $person->refresh()->email);

        $this->actingAs($person)->get('/verify-email/' . $token)
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->where('body', __('auth.verify_link_press_change', ['email' => 'new@piju.test'])));
    }

    // ----------------------------------------------------------- issuing

    /**
     * ⚠️ A SECURITY PROPERTY, NOT ONLY A TIDINESS ONE — the plan's §5 asks
     * for it by name and nothing exercised it. Mistype an address at signup
     * and the mail goes nowhere the person can read; correcting it has to
     * mean the FIRST link is worth nothing from that moment, not merely that
     * a second one now also exists. `issue()`'s own docblock promises this
     * — "issuing retires every earlier link for the same purpose" — and this
     * is what would go red if a resend ever stopped retiring: the old token
     * would keep confirming an address its holder no longer wants proven.
     */
    public function test_issuing_a_new_link_retires_the_one_mailed_to_a_mistyped_address(): void
    {
        $person = $this->person();
        $confirmations = app(EmailConfirmations::class);

        $mistyped = $confirmations->issue($person, EmailConfirmations::SIGNUP, 'typoo@piju.test');
        $corrected = $confirmations->issue($person, EmailConfirmations::SIGNUP, 'typo@piju.test');

        $stale = $confirmations->consume($mistyped);
        $this->assertSame(EmailConfirmationOutcome::Consumed, $stale['outcome'], 'the mistyped link must stop working');

        $fresh = $confirmations->consume($corrected);
        $this->assertSame(EmailConfirmationOutcome::Confirmed, $fresh['outcome']);
        $this->assertNotNull($person->refresh()->email_verified_at, 'the corrected link still works');
    }

    // -------------------------------------------------------- the Taken race

    /**
     * ⚠️ A REAL RACE, NOT A MOCKED OUTCOME — but a SCRIPTED one, and the
     * difference matters to how much this proves. `consume()`'s own
     * `takenByAnybodyElse()` SELECT already turns away the common case; what
     * it cannot see is somebody registering the exact address in the instant
     * between that SELECT and the `users` UPDATE below it. `Connection::
     * beforeExecuting()` fires immediately before that UPDATE, and from
     * inside it a genuinely SEPARATE connection — `pgsql_provisioning`, its
     * own Postgres session — inserts and commits a rival account at the
     * address `takenByAnybodyElse()` has just finished calling free. By the
     * time the real UPDATE runs, the unique index really is held by somebody
     * else: Postgres refuses a real write here, and the `catch` in
     * `consume()` is what turns that into `Taken` instead of a 500.
     *
     * ⚠️ HOW HONEST THIS IS: the INTERLEAVING is scripted — a hook forces the
     * rival's insert to land at the one moment that matters, rather than two
     * genuinely parallel requests happening to arrive in that order. What is
     * NOT scripted is the failure itself: the rival row is real, committed on
     * its own connection, and the unique-constraint violation `consume()`
     * catches is the genuine one Postgres raises for it. This proves the
     * catch answers a real DB-level conflict correctly; it does not measure
     * how often two real requests actually land close enough to collide.
     */
    public function test_a_race_to_the_same_address_answers_taken_rather_than_crashing(): void
    {
        $person = $this->person(email: 'moving@piju.test');
        $confirmations = app(EmailConfirmations::class);

        $token = $confirmations->issue($person, EmailConfirmations::CHANGE, 'contested@piju.test');

        $rivalInserted = false;

        DB::connection('pgsql')->beforeExecuting(
            function (string $query, array $bindings, $connection) use (&$rivalInserted): void {
                if ($rivalInserted || !str_contains(strtolower($query), 'update "users" set')) {
                    return;
                }

                $rivalInserted = true;

                DB::connection('pgsql_provisioning')->table('users')->insert([
                    'name' => 'Rival', 'full_name' => 'Rival', 'email' => 'contested@piju.test',
                    'password_hash' => 'x', 'is_active' => true,
                    'created_at' => now(), 'updated_at' => now(),
                ]);
            }
        );

        $result = $confirmations->consume($token);

        $this->assertTrue($rivalInserted, 'the hook must actually have fired, or this proved nothing');
        $this->assertSame(EmailConfirmationOutcome::Taken, $result['outcome']);
        $this->assertSame(
            'moving@piju.test',
            $person->fresh()->email,
            'the loser of the race keeps the address it already had'
        );
    }

    // ------------------------------------------------------------ locale

    /**
     * ⚠️ THE PROCESS LOCALE IS NOT THE READER'S — `EmailConfirmations::send()`
     * calls `->locale($this->localeFor($user))` for exactly this reason, and
     * a mail rendered in whatever locale the worker happens to be holding
     * would be the same bug `TenantProvisioner::languageOf()` and
     * `SecurityMail`'s own notices both already guard against. This pins the
     * NOTIFICATION carries the person's own `language_preference`, not the
     * app's ambient one, at the moment `send()` builds it — the property
     * Laravel's own notification pipeline reads to decide which language
     * `toMail()` actually renders in.
     */
    public function test_the_confirmation_mail_carries_the_readers_own_language_not_the_process_locale(): void
    {
        app()->setLocale('it');

        Notification::fake();

        $person = $this->person();
        $person->forceFill(['language_preference' => 'es'])->save();

        app(EmailConfirmations::class)->send($person, EmailConfirmations::SIGNUP);

        Notification::assertSentTo(
            $person,
            ConfirmEmail::class,
            static fn (ConfirmEmail $notification): bool => $notification->locale === 'es'
        );
    }

    // --------------------------------------------------------------- resend

    public function test_resend_is_rate_limited(): void
    {
        Notification::fake();

        $person = $this->person();

        RateLimiter::clear('verify-email-resend|' . $person->id);

        $this->actingAs($person);

        for ($i = 0; $i < 3; $i++) {
            $this->post('/verify-email/resend')->assertSessionHasNoErrors();
        }

        $this->post('/verify-email/resend')->assertSessionHasErrors('email');

        Notification::assertSentToTimes($person, ConfirmEmail::class, 3);
    }

    /**
     * ⚠️ THIS ASSERTION USED TO PIN THE PRODUCTION LIE. `resend()` has always
     * skipped the send for an already-proven account — `Notification::
     * assertNothingSentTo()` below was never wrong — but the response used to
     * say `auth.verify_resent` ("Sent. Give it a minute…") regardless, which
     * is the exact sentence two real users read after an invitation's
     * `markProven()` beat their mail link to the punch: they watched an inbox
     * that was never going to receive anything. The honest answer is
     * `auth.verify_already_resend`, and this test now pins THAT instead.
     *
     * ⚠️ AND IT NO LONGER TRAVELS AS `status` ON A `back()` — a 2026-09-07
     * review's own fix, exercised end to end in
     * `EmailConfirmationAlreadyProvenTest` (including the real Inertia 409
     * shape this button actually posts through). `resend()` on a proven
     * account now answers the way `show()` does — `Inertia::location()`
     * carrying the sentence as `Controller::getFlashMessage()`'s `flash` key
     * — because `back()` would have sent the client's own XHR follow-up back
     * to `/verify-email`, which `show()`'s proven-person guard now refuses
     * to render at all.
     */
    public function test_resend_does_nothing_once_the_address_is_already_confirmed(): void
    {
        Notification::fake();

        $person = $this->person();
        $person->forceFill(['email_verified_at' => now()])->save();

        RateLimiter::clear('verify-email-resend|' . $person->id);

        $this->actingAs($person)
            ->post('/verify-email/resend')
            ->assertRedirect();

        $this->assertSame(__('auth.verify_already_resend'), session('flash')['message'] ?? null);
        $this->assertSame('success', session('flash')['type'] ?? null);
        Notification::assertNothingSentTo($person);
    }

    // ------------------------------------------------------------ the link

    public function test_the_confirmation_link_points_at_the_sign_in_host_when_the_split_is_on(): void
    {
        // ⚠️ BOTH HOSTS, UNLIKE `PasswordResetTest`'s OWN VERSION OF THIS
        // ASSERTION. `ResetPassword` predates `App\Support\Hosts` and checks
        // `piju.hosts.auth` alone; `ConfirmEmail` is built on `Hosts::signIn()`,
        // which is a split only when BOTH `piju.hosts.app` and `piju.hosts.auth`
        // are set (`Hosts::split()`) — half a split is not a split, and
        // `HostSplitTest::test_one_host_alone_is_not_a_split` pins that rule
        // where it belongs.
        config(['piju.hosts.app' => 'web.piju.app', 'piju.hosts.auth' => 'piju.app']);

        $person = $this->person();
        $notification = new ConfirmEmail('a-token', $person->email, EmailConfirmations::SIGNUP, 48);
        $mail = $notification->toMail($person);

        $url = collect($mail->actionUrl)->first() ?? $mail->actionUrl;

        $this->assertStringStartsWith('https://piju.app/verify-email/a-token', (string) $url);
    }
}
