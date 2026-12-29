<?php

namespace Tests\Feature;

use App\Http\Controllers\Auth\EmailConfirmationController;
use App\Http\Controllers\ProfileController;
use App\Jobs\SendAddressChangeNotice;
use App\Models\User;
use App\Notifications\ConfirmEmail;
use App\Services\Auth\EmailConfirmations;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

/**
 * The dialog the "Confirm your email address" banner opens, and the two writes
 * behind it — `/account/confirm-email/resend` and `/account/confirm-email/address`.
 *
 * ⚠️ WHAT THIS FILE IS REALLY FOR IS THE ANSWER'S `dialog` KEY. The surface
 * never refetches itself, so the one fact it draws — which mailbox the link
 * went to — reaches it only through the envelope a write answers with. A
 * controller that saved correctly and answered a stale blob would leave the
 * reader watching the wrong inbox with every test still green.
 *
 * ⚠️ AND THE BUDGETS ARE SHARED BY KEY, NOT BY ACCIDENT. Two doors onto one
 * mailbox with a limiter each is one budget twice the size; both are asserted
 * against the constants the other two controllers hit.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=dialog php vendor/bin/phpunit tests/Feature/ConfirmEmailDialogTest.php
 */
final class ConfirmEmailDialogTest extends TestCase
{
    private const PASSWORD = 'a-long-enough-password';

    /** The header `AnswersSettingsPanel` reads, which `web/write.ts`'s `saved()` sends. */
    private const PANEL = ['X-Tasks-Panel' => '1'];

    protected function setUp(): void
    {
        parent::setUp();

        Config::set('piju.verification.grace_days', 7);
        Config::set('piju.verification.countdown_days', 3);

        Notification::fake();
        Mail::fake();
        Bus::fake();
    }

    /**
     * ⚠️ ASSERTED, NOT MERELY FAKED. `Notification::fake()` alone lets a
     * controller that mails NOTHING pass every state assertion in this file —
     * which is exactly how the first draft's headline resend test stayed green
     * with the branch it existed to pin deleted. Every send below is checked
     * for the mailbox it dialled, because the mailbox IS the behaviour.
     *
     * @param string $address
     * @return void
     */
    private function assertLinkWentTo(string $address): void
    {
        Notification::assertSentOnDemand(
            ConfirmEmail::class,
            static fn (ConfirmEmail $n, array $channels, object $notifiable): bool
                => ($notifiable->routes['mail'] ?? null) === $address
        );
    }

    /** The signup link goes to the account itself, not to an on-demand route. */
    private function assertSignupLinkWentTo(User $user): void
    {
        Notification::assertSentTo($user, ConfirmEmail::class);
    }

    /** The token on the pending row, so a "sent again" can be told from a no-op. */
    private function tokenHash(User $user): ?string
    {
        $row = DB::table('email_verifications')
            ->where('user_id', (int) $user->getAuthIdentifier())
            ->whereNull('consumed_at')
            ->orderByDesc('id')
            ->first();

        return $row === null ? null : (string) $row->token_hash;
    }

    /**
     * @param array<string, mixed> $overrides
     * @return User
     */
    private function person(array $overrides = []): User
    {
        $attrs = array_merge([
            'name' => 'Dialog Reader',
            'full_name' => 'Dialog Reader',
            'email' => 'dialog-' . bin2hex(random_bytes(6)) . '@piju.test',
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

    private function confirmations(): EmailConfirmations
    {
        return app(EmailConfirmations::class);
    }

    // ------------------------------------------------------------- resending

    public function test_resend_sends_the_signup_link_and_answers_the_dialogs_own_facts(): void
    {
        $user = $this->person();

        $response = $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/resend');

        $response->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('message', __('auth.verify_resent'))
            ->assertJsonPath('dialog.email', $user->email)
            ->assertJsonPath('dialog.body', __('auth.verify_sent_to', ['email' => $user->email]))
            ->assertJsonPath('dialog.resendAction', url('/account/confirm-email/resend'))
            ->assertJsonPath('dialog.sendAction', url('/account/confirm-email/address'));

        $this->assertNotNull($this->confirmations()->pending($user, EmailConfirmations::SIGNUP));
    }

    /**
     * ⚠️ THE PENDING CHANGE, NOT THE SIGNUP LINK. The dialog's own sentence
     * names the pending address, so the button under it has to mean the link
     * to THAT mailbox — sending the signup link instead would mail an address
     * the reader was not just told about.
     */
    public function test_resend_sends_the_pending_change_link_when_one_is_in_flight(): void
    {
        $user = $this->person();

        $this->confirmations()->send($user, EmailConfirmations::CHANGE, 'moved@piju.test');

        // ⚠️ THE ARRANGE ALREADY MADE THE STATE TRUE, so state is not what this
        // test may assert. The first draft checked `dialog.email` and the
        // pending row's address — both true BEFORE the POST, because the blob
        // is built from that same row — and stayed green with the whole branch
        // deleted, or replaced by a signup send. What moves is the token (the
        // link really is re-issued) and the mailbox that was dialled.
        $before = $this->tokenHash($user);
        Notification::fake();

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/resend')
            ->assertOk()
            ->assertJsonPath('dialog.email', 'moved@piju.test')
            ->assertJsonPath('dialog.body', __('profile.email_pending', ['email' => 'moved@piju.test']));

        $this->assertLinkWentTo('moved@piju.test');
        Notification::assertNotSentTo($user, ConfirmEmail::class);

        $this->assertNotSame($before, $this->tokenHash($user), 'the change link was not re-issued');

        $pending = $this->confirmations()->pending($user, EmailConfirmations::CHANGE);

        $this->assertNotNull($pending);
        $this->assertSame('moved@piju.test', $pending->email);
    }

    /**
     * ⚠️ THE PENDING ADDRESS IS ONE THE READER NAMED, so resending to it is the
     * address-change errand and must spend that budget — not the signup one.
     * Charged the other way, `/account/profile/email/resend` and this door were
     * two independent three-an-hour budgets for the same mailbox: six messages
     * an hour to an address a stolen session could name.
     */
    public function test_resending_a_pending_change_spends_the_address_budget_not_the_signup_one(): void
    {
        $user = $this->person();
        $this->confirmations()->send($user, EmailConfirmations::CHANGE, 'moved@piju.test');

        $changeKey = ProfileController::EMAIL_CHANGE_THROTTLE_KEY . $user->getAuthIdentifier();
        $resendKey = EmailConfirmationController::RESEND_THROTTLE_KEY . $user->getAuthIdentifier();

        $this->actingAs($user)->withHeaders(self::PANEL)->post('/account/confirm-email/resend')->assertOk();

        $this->assertSame(1, RateLimiter::attempts($changeKey));
        $this->assertSame(0, RateLimiter::attempts($resendKey));

        RateLimiter::hit($changeKey, 3600);
        RateLimiter::hit($changeKey, 3600);

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/resend')
            ->assertStatus(422)
            ->assertJsonValidationErrors(['email']);
    }

    public function test_a_proven_account_is_told_so_and_the_dialog_comes_back_null(): void
    {
        $user = $this->person(['email_verified_at' => now()]);

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/resend')
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('message', __('auth.verify_already_resend'))
            ->assertJsonPath('dialog', null);
    }

    public function test_the_resend_shares_the_sign_in_hosts_own_budget(): void
    {
        $user = $this->person();
        $key = EmailConfirmationController::RESEND_THROTTLE_KEY . $user->getAuthIdentifier();

        RateLimiter::hit($key, 3600);
        RateLimiter::hit($key, 3600);
        RateLimiter::hit($key, 3600);

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/resend')
            ->assertStatus(422)
            ->assertJsonValidationErrors(['email']);
    }

    // --------------------------------------------------- changing the address

    public function test_a_new_address_becomes_a_pending_change_and_never_touches_the_account(): void
    {
        $user = $this->person(['email' => 'typo@piju.test']);

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/address', ['email' => 'right@piju.test'])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('message', __('profile.email_change_started', ['email' => 'right@piju.test']))
            ->assertJsonPath('dialog.email', 'right@piju.test')
            ->assertJsonPath('dialog.body', __('profile.email_pending', ['email' => 'right@piju.test']));

        // ⚠️ THE ACCOUNT STILL HOLDS THE OLD ADDRESS. Nothing moves `users.email`
        // until the link mailed to the new one is opened — the rule the address
        // tab already states, and the reason a stolen session cannot move an
        // account to a mailbox its owner cannot read.
        $this->assertSame('typo@piju.test', User::findOrFail($user->getAuthIdentifier())->email);

        $pending = $this->confirmations()->pending($user, EmailConfirmations::CHANGE);

        $this->assertNotNull($pending);
        $this->assertSame('right@piju.test', $pending->email);

        // The link goes to the NEW mailbox...
        $this->assertLinkWentTo('right@piju.test');

        // ...and the warning goes to the OLD one. This is the half the commit
        // calls the thing that stops a stolen session moving an account to a
        // mailbox its owner cannot read, and deleting it used to break nothing.
        Bus::assertDispatched(
            SendAddressChangeNotice::class,
            static fn (SendAddressChangeNotice $job): bool => true
        );
    }

    /**
     * ⚠️ THE FIELD IS PRE-FILLED WITH THE PENDING ADDRESS, so pressing the
     * button without editing posts an address that has already been asked for.
     * Read as a fresh move it spent a slot of the change budget and fired a
     * "you can no longer sign in with this address" warning at the old mailbox
     * on EVERY press. It is a resend: the link is re-issued, and nobody is
     * warned about a change that is not happening.
     */
    public function test_sending_the_address_already_in_flight_is_a_resend_not_a_second_move(): void
    {
        $user = $this->person(['email' => 'old@piju.test']);
        $this->confirmations()->send($user, EmailConfirmations::CHANGE, 'new@piju.test');

        $before = $this->tokenHash($user);
        Notification::fake();
        Bus::fake();

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/address', ['email' => 'new@piju.test'])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('message', __('auth.verify_resent'))
            ->assertJsonPath('dialog.email', 'new@piju.test');

        $this->assertLinkWentTo('new@piju.test');
        Bus::assertNotDispatched(SendAddressChangeNotice::class);

        $this->assertNotSame($before, $this->tokenHash($user), 'the change link was not re-issued');
        $this->assertSame('old@piju.test', User::findOrFail($user->getAuthIdentifier())->email);
    }

    /**
     * ⚠️ THE WAY BACK CANCELS, AND A CANCEL IS A COMMITTED WRITE. Throttled
     * after it rather than before, a refused request left the pending row
     * retired, its mailed link dead and no signup link sent in its place — an
     * account with no live link at all, told only that it had tried too often.
     */
    public function test_a_throttled_way_back_destroys_nothing(): void
    {
        $user = $this->person(['email' => 'mine@piju.test']);
        $this->confirmations()->send($user, EmailConfirmations::CHANGE, 'oops@piju.test');

        $key = EmailConfirmationController::RESEND_THROTTLE_KEY . $user->getAuthIdentifier();

        RateLimiter::hit($key, 3600);
        RateLimiter::hit($key, 3600);
        RateLimiter::hit($key, 3600);

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/address', ['email' => 'mine@piju.test'])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['email'])
            // ⚠️ AND THE REFUSAL CARRIES THE DIALOG'S OWN FACTS. The surface
            // never refetches itself, so a 422 with the envelope alone left it
            // drawing whatever it held before the request.
            ->assertJsonPath('dialog.email', 'oops@piju.test');

        $pending = $this->confirmations()->pending($user, EmailConfirmations::CHANGE);

        $this->assertNotNull($pending, 'the pending change was retired by a request that was then refused');
        $this->assertSame('oops@piju.test', $pending->email);
    }

    /**
     * A dialog left open while the address was confirmed somewhere else must
     * not be able to retire a legitimate pending change or mail a proven
     * account anything — `resend()` has refused a proven account since it was
     * written, and this door did not.
     */
    public function test_a_proven_account_changes_nothing_through_the_address_door(): void
    {
        $user = $this->person(['email_verified_at' => now()]);
        $this->confirmations()->send($user, EmailConfirmations::CHANGE, 'pending@piju.test');

        Notification::fake();
        Bus::fake();

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/address', ['email' => $user->email])
            ->assertOk()
            ->assertJsonPath('message', __('auth.verify_already_resend'))
            ->assertJsonPath('dialog', null);

        Notification::assertNothingSent();
        Bus::assertNotDispatched(SendAddressChangeNotice::class);

        $pending = $this->confirmations()->pending($user, EmailConfirmations::CHANGE);

        $this->assertNotNull($pending, 'a proven account had its pending change silently retired');
    }

    /**
     * ⚠️ THE WAY BACK. This surface has no cancel button by design, so retyping
     * the account's own address is what retires a change asked for by mistake —
     * and it must send the SIGNUP link, because that is the one the account's
     * own address is still waiting for.
     */
    public function test_retyping_the_accounts_own_address_retires_the_change_and_sends_its_link_again(): void
    {
        $user = $this->person(['email' => 'mine@piju.test']);

        $this->confirmations()->send($user, EmailConfirmations::CHANGE, 'oops@piju.test');

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/address', ['email' => 'mine@piju.test'])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('message', __('auth.confirm_dialog_same'))
            ->assertJsonPath('dialog.email', 'mine@piju.test')
            ->assertJsonPath('dialog.body', __('auth.verify_sent_to', ['email' => 'mine@piju.test']));

        $this->assertNull($this->confirmations()->pending($user, EmailConfirmations::CHANGE));
        $this->assertNotNull($this->confirmations()->pending($user, EmailConfirmations::SIGNUP));

        $this->assertSignupLinkWentTo($user);
    }

    public function test_an_address_another_account_holds_is_refused_on_the_field(): void
    {
        $taken = $this->person(['email' => 'taken@piju.test']);
        $user = $this->person();

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/address', ['email' => $taken->email])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['email']);

        $this->assertNull($this->confirmations()->pending($user, EmailConfirmations::CHANGE));
    }

    public function test_a_nonsense_address_is_refused_on_the_field(): void
    {
        $user = $this->person();

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/address', ['email' => 'not-an-address'])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['email']);
    }

    public function test_the_change_shares_the_address_tabs_own_budget(): void
    {
        $user = $this->person();
        $key = ProfileController::EMAIL_CHANGE_THROTTLE_KEY . $user->getAuthIdentifier();

        RateLimiter::hit($key, 3600);
        RateLimiter::hit($key, 3600);
        RateLimiter::hit($key, 3600);

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/address', ['email' => 'somewhere@piju.test'])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['email']);

        $this->assertNull($this->confirmations()->pending($user, EmailConfirmations::CHANGE));
    }

    /**
     * ⚠️ THE TRANSPORT AS IT ACTUALLY IS, NOT AS THE TESTS ABOVE POST IT.
     * `web/write.ts`'s `saved()` sends a JSON body with `Accept` and
     * `X-Requested-With` beside the panel header; the other cases here send
     * form data and the panel header alone, deliberately, because that is what
     * proves {@see ConfirmEmailDialogController::answering()} is doing the
     * work rather than Laravel's own `expectsJson()`. This one pins the real
     * shape, so a field read correctly from a form body but not from a JSON
     * one could not pass unnoticed.
     */
    public function test_the_browsers_own_json_transport_reaches_the_field(): void
    {
        $user = $this->person(['email' => 'json@piju.test']);

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->postJson('/account/confirm-email/address', ['email' => 'moved-json@piju.test'])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('dialog.email', 'moved-json@piju.test');

        $pending = $this->confirmations()->pending($user, EmailConfirmations::CHANGE);

        $this->assertNotNull($pending);
        $this->assertSame('moved-json@piju.test', $pending->email);
    }

    // ------------------------------------------------------------ the guards

    public function test_a_guest_is_turned_away_from_both(): void
    {
        $this->post('/account/confirm-email/resend')->assertRedirect();
        $this->post('/account/confirm-email/address', ['email' => 'x@piju.test'])->assertRedirect();
    }

    /**
     * ⚠️ PAST THE DEADLINE THEY STILL ANSWER, because resending the link and
     * correcting the address ARE the wall's own two escape hatches — and a
     * reader whose deadline passed while the page was open meets the wall on
     * exactly the surface offering the only two things that would fix it.
     */
    public function test_both_answer_past_the_deadline(): void
    {
        $user = $this->person(['created_at' => now()->subDays(8)]);

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/resend')
            ->assertOk()
            ->assertJsonPath('ok', true);

        $this->actingAs($user)
            ->withHeaders(self::PANEL)
            ->post('/account/confirm-email/address', ['email' => 'later@piju.test'])
            ->assertOk()
            ->assertJsonPath('ok', true);
    }
}
