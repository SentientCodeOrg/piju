<?php

namespace Tests\Feature;

use App\Contracts\HostMailer;
use App\Models\User;
use App\Notifications\ConfirmEmail;
use App\Services\Auth\EmailConfirmationOutcome;
use App\Services\Auth\EmailConfirmations;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

/**
 * Changing the address in `/account` writes nothing until the new address is
 * proven — dev-docs/2026-09-06-pijuapp-email-confirmation.md §3.5 and §4 row 9.
 *
 * ⚠️ THIS FILE IS THE ADDRESS-CHANGE HALF OF THE PLAN, NOT THE WHOLE OF IT.
 * `EmailConfirmationSkipsTest` covers the three doors that prove an address
 * with no link at all; the signup mail and the generic Confirmed/Unknown/
 * Expired outcomes belong to whichever file tests `EmailConfirmations` itself
 * and `RegisterController`. What is specific to a CHANGE — that `users.email`
 * does not move at request time, that the OLD address keeps signing in, and
 * the race where somebody else registers the wanted address first — is here.
 *
 * ⚠️ `send()` IS CALLED DIRECTLY FOR THE CONSUME-SIDE TESTS, RATHER THAN
 * THROUGH `/account/profile`. The raw token exists nowhere this suite can read
 * back once it has been mailed — `EmailConfirmations` stores only its hash —
 * and `send()` hands it back synchronously for exactly this reason (its own
 * docblock: "for tests and for callers that need the URL"). Going through the
 * guest `/verify-email/{token}` route instead would couple this file to a
 * screen a different batch of this plan owns.
 *
 * Run with:
 *   PIJU_TEST_SUFFIX=batchD php vendor/bin/phpunit tests/Feature/EmailChangeConfirmationTest.php
 *
 * @package Tests\Feature
 */
final class EmailChangeConfirmationTest extends TestCase
{
    private const PASSWORD = 'a-known-long-password';

    /** @var array<int, array{to: string, subject: string, html: string}> */
    private array $sent = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->spyOnMail();
    }

    /**
     * A stand-in for the security notice's transport, the same shape
     * {@see EmailChangeNoticeTest} uses: the spy is the contract (WHICH
     * address was written to), not proof that Laravel was asked at all.
     */
    private function spyOnMail(): void
    {
        $this->sent = [];
        $sink = &$this->sent;

        $this->app->instance(HostMailer::class, new class ($sink) implements HostMailer {
            /** @param array<int, array{to: string, subject: string, html: string}> $sink */
            public function __construct(private array &$sink)
            {
            }

            public function send(
                string $to,
                string $subject,
                string $htmlBody,
                ?string $toName = null,
                ?string $altBody = null,
                ?string $fromName = null,
            ): bool {
                $this->sink[] = ['to' => $to, 'subject' => $subject, 'html' => $htmlBody];

                return true;
            }
        });
    }

    /**
     * ⚠️ WRITTEN OVER `pgsql_provisioning`, the rule every fixture that makes
     * an account keeps — the INSERT policy on a tenant wants a context that
     * does not exist yet.
     *
     * @param string $email
     * @param bool $verified Whether `email_verified_at` is already set.
     * @param CarbonImmutable|null $createdAt Defaults to now — override to put
     *        an account past `piju.verification.grace_days` for the wall.
     * @return User
     */
    private function person(string $email = 'me@piju.test', bool $verified = true, ?CarbonImmutable $createdAt = null): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Me', 'full_name' => 'Me', 'email' => $email,
            'password_hash' => Hash::make(self::PASSWORD),
            'email_verified_at' => $verified ? now() : null,
            'is_active' => true, 'created_at' => $createdAt ?? now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    private function isVerified(int $id): bool
    {
        return DB::table('users')->where('id', $id)->value('email_verified_at') !== null;
    }

    // -------------------------------------------------------------- asking

    /**
     * ⚠️ THE ONE ASSERTION THE WHOLE PLAN TURNS ON. Asking for a change must
     * not move the column, must not touch the proof already standing for the
     * address that is still on the account, and must mail the NEW address —
     * never the account's own `routeNotificationForMail()`, or the mail would
     * ask the OLD mailbox to prove the new one.
     */
    public function test_asking_for_a_change_writes_nothing_and_mails_the_new_address(): void
    {
        Notification::fake();
        $me = $this->person(verified: true);

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me',
            'email' => 'new@piju.test',
        ])->assertRedirect('/account/profile');

        $me->refresh();
        $this->assertSame('me@piju.test', $me->email, 'nothing is written until the link is opened');
        $this->assertNotNull($me->email_verified_at, 'the proof for the CURRENT address survives a request that has not changed it');

        Notification::assertSentOnDemand(
            ConfirmEmail::class,
            fn ($notification, $channels, $notifiable): bool => ($notifiable->routes['mail'] ?? null) === 'new@piju.test'
        );
    }

    /**
     * ⚠️ THE ESCAPE HATCH THE WALL ITSELF IS JUSTIFIED BY (plan §3.1's own
     * words: "the wall must be escapable by the person who typed the wrong
     * address"), under test for real rather than only for reachability.
     * `EmailConfirmationGateTest` pins that `/account/profile` stays open
     * past the deadline; this is the write it stays open FOR, and it must
     * behave exactly as it does before the wall ever closes — nothing written
     * to `users.email` yet, and a mail to the new address.
     */
    public function test_a_walled_person_can_still_ask_for_a_change_and_is_mailed_at_the_new_address(): void
    {
        Notification::fake();

        // Unverified and eight days old: past `piju.verification.grace_days`'
        // default of 7, so this account is behind the wall.
        $me = $this->person(verified: false, createdAt: CarbonImmutable::now()->subDays(8));

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me',
            'email' => 'new@piju.test',
        ])->assertRedirect('/account/profile');

        $me->refresh();
        $this->assertSame('me@piju.test', $me->email, 'nothing is written until the link is opened');
        $this->assertNull($me->email_verified_at, 'still unproven — that is exactly why this account is walled');

        $pending = app(EmailConfirmations::class)->pending($me, EmailConfirmations::CHANGE);
        $this->assertNotNull($pending, 'the wall must not have swallowed the request before it reached the service');
        $this->assertSame('new@piju.test', $pending->email);

        Notification::assertSentOnDemand(
            ConfirmEmail::class,
            fn ($notification, $channels, $notifiable): bool => ($notifiable->routes['mail'] ?? null) === 'new@piju.test'
        );
    }

    // -------------------------------------------------------------- pending

    /**
     * ⚠️ THE ESCAPE HATCH THE WHOLE PLAN NAMES §3.1's WALL FOR. An address
     * pending confirmation is not an address that has taken over the account
     * — the old one is exactly as good a way in as it was before the change
     * was ever asked for.
     */
    public function test_the_old_address_still_signs_in_while_the_change_is_pending(): void
    {
        $me = $this->person(verified: true);

        app(EmailConfirmations::class)->send($me, EmailConfirmations::CHANGE, 'new@piju.test');

        $this->post('/logout');
        $this->post('/login', ['email' => 'me@piju.test', 'password' => self::PASSWORD]);

        $this->assertAuthenticatedAs($me);
    }

    // -------------------------------------------------------------- consume

    /**
     * Opening the link is the only thing that moves `users.email`, and the
     * proof it stamps is for the address the link actually named.
     */
    public function test_opening_the_link_moves_the_address_and_stamps_verification(): void
    {
        $me = $this->person(verified: false);

        $token = app(EmailConfirmations::class)->send($me, EmailConfirmations::CHANGE, 'new@piju.test');

        $result = app(EmailConfirmations::class)->consume($token);

        $this->assertSame(EmailConfirmationOutcome::Confirmed, $result['outcome']);

        $me->refresh();
        $this->assertSame('new@piju.test', $me->email);
        $this->assertTrue($this->isVerified((int) $me->id));
    }

    /**
     * ⚠️ THE SECOND UNIQUENESS CHECK, UNDER TEST FOR ITS OWN SAKE. The
     * validator on the form already refused this at request time; the race
     * this pins is somebody ELSE registering the wanted address in the hours
     * between that check and the link being opened — {@see
     * EmailConfirmations::consume()}'s own docblock names it as the check
     * that decides.
     */
    public function test_a_race_for_the_address_refuses_as_taken_and_leaves_the_row_untouched(): void
    {
        $me = $this->person('me@piju.test');

        $token = app(EmailConfirmations::class)->send($me, EmailConfirmations::CHANGE, 'race@piju.test');

        // Somebody else takes the address after the link was mailed.
        $this->person('race@piju.test');

        $result = app(EmailConfirmations::class)->consume($token);

        $this->assertSame(EmailConfirmationOutcome::Taken, $result['outcome']);
        $this->assertSame('me@piju.test', $me->refresh()->email);

        // The row is refused, not spent — a second look at the same link
        // still finds it live rather than "already used".
        $this->assertNotNull(app(EmailConfirmations::class)->pending($me, EmailConfirmations::CHANGE));
    }

    /**
     * ⚠️ THE SAME RACE, WHERE THE TWO ADDRESSES ARE NOT EVEN THE SAME BYTES.
     * `İnci@piju.test` and `İNCİ@piju.test` are two different rows under the
     * plain unique index on `users.email` and one mailbox under PostgreSQL's
     * `lower()` — U+0130 `İ`, the Turkish/Azerbaijani dotted capital I that
     * Laravel's `email` rule accepts, folds to a plain `i` there.
     * `mb_strtolower('İ')` folds to `i` + U+0307 instead, so a needle folded
     * that way could never equal `lower(email)` for either row: this check
     * would find nobody, `consume()` would report `Confirmed`, and the two
     * accounts would land on the same mailbox with nothing — no unique index,
     * no case-insensitive guard — left to tell them apart.
     * {@see \App\Services\Auth\EmailConfirmations::takenByAnybodyElse()}.
     */
    public function test_a_race_for_an_address_carrying_a_turkish_dotted_i_is_still_caught(): void
    {
        $me = $this->person('me@piju.test');

        $token = app(EmailConfirmations::class)->send($me, EmailConfirmations::CHANGE, 'İNCİ@piju.test');

        // Somebody else already holds the same mailbox, spelled with different bytes.
        $this->person('İnci@piju.test');

        $result = app(EmailConfirmations::class)->consume($token);

        $this->assertSame(EmailConfirmationOutcome::Taken, $result['outcome']);
        $this->assertSame('me@piju.test', $me->refresh()->email);
    }

    // ------------------------------------------------------------ the notice

    /**
     * ⚠️ AN ATTACKER WITH A LIVE SESSION IS EXACTLY WHO WOULD WANT THIS
     * SUPPRESSED — the plan's own reasoning for why it is unconditional. The
     * mail goes to the address being LEFT the moment the change is asked for,
     * never mind that the change itself is only pending.
     */
    public function test_the_old_address_is_still_notified_when_the_change_is_requested(): void
    {
        $me = $this->person(verified: true);

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Me',
            'email' => 'new@piju.test',
        ])->assertRedirect('/account/profile');

        $this->assertCount(1, $this->sent, 'one notice, to the address being left');
        $this->assertSame('me@piju.test', $this->sent[0]['to']);
    }

    // -------------------------------------------------------------- untouched

    /**
     * The commonest save on this form: a name, the address untouched. It must
     * cost neither kind of mail, and every other field still saves.
     */
    public function test_saving_with_the_address_unchanged_still_saves_other_fields_and_sends_nothing(): void
    {
        Notification::fake();
        $me = $this->person(verified: true);

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'New Name',
            'email' => 'me@piju.test',
        ])->assertRedirect('/account/profile');

        $this->assertSame('New Name', $me->refresh()->full_name);
        $this->assertSame('me@piju.test', $me->email);
        $this->assertTrue($this->isVerified((int) $me->id));

        Notification::assertNothingSent();
        $this->assertSame([], $this->sent, 'nothing was sent to the address either, because it never moved');

        $this->assertNull(
            app(EmailConfirmations::class)->pending($me, EmailConfirmations::CHANGE),
            'no pending row was started for a save that did not touch the address'
        );
    }
}
