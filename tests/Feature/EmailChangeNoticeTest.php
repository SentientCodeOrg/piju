<?php

namespace Tests\Feature;

use App\Contracts\HostClock;
use App\Contracts\HostMailer;
use App\Jobs\SendAddressChangeNotice;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * The address being LEFT, told that a change was asked for.
 *
 * ⚠️ NEITHER PATH WRITES `users.email` ANY MORE — plan
 * §3.5. Both used to move the address straight onto the row; now both only
 * start a `change` row and mail the NEW address, and this file's business is
 * the ONE thing that still happens at request time regardless: the mailbox
 * being left is told, unconditionally, whether or not the change is ever
 * confirmed. `EmailChangeConfirmationTest` covers the row itself — issuing,
 * confirming, the race with somebody else registering the address first —
 * and this file is deliberately one, rather than two additions to the profile
 * suites, because the act has the same weight from a browser and from a
 * phone: an assertion living beside only one of them is how the other one
 * loses the mail the next time somebody refactors it.
 *
 * ⚠️ THE SPY IS THE CONTRACT, NOT THE TRANSPORT — {@see InvitationEmailTest}'s
 * rule, and here it is load-bearing for a second reason: `Mail::fake()` would
 * prove Laravel was asked, and what matters is WHICH address was asked for.
 * A notice that went to the new mailbox instead would pass every "a mail was
 * sent" assertion and be worth nothing at all, because whoever asked for the
 * change is already reading that inbox.
 *
 * ⚠️ THE NOTICE IS A QUEUED JOB AND THE SUITE RUNS `QUEUE_CONNECTION=sync`
 * (phpunit.xml), so `dispatch()` renders and sends inline here. That is what
 * lets these tests assert on the body at all; it also means a throw inside the
 * job surfaces in the caller, which is exactly the case
 * `test_a_mailer_that_refuses_does_not_cost_the_save` pins.
 *
 * Run with:
 *   php vendor/bin/phpunit tests/Feature/EmailChangeNoticeTest.php
 *
 * @package Tests\Feature
 */
final class EmailChangeNoticeTest extends TestCase
{
    private const PASSWORD = 'a-known-long-password';

    /** @var array<int, array{to: string, subject: string, html: string, alt: ?string, name: ?string}> */
    private array $sent = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->spyOnMail();
    }

    /**
     * @param bool $answer What the transport says — false is "not sent".
     * @return void
     */
    private function spyOnMail(bool $answer = true): void
    {
        $this->sent = [];
        $sink = &$this->sent;

        $this->app->instance(HostMailer::class, new class ($sink, $answer) implements HostMailer {
            /**
             * @param array<int, array{to: string, subject: string, html: string, alt: ?string, name: ?string}> $sink
             * @param bool $answer
             */
            public function __construct(private array &$sink, private bool $answer)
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
                $this->sink[] = [
                    'to' => $to, 'subject' => $subject, 'html' => $htmlBody,
                    'alt' => $altBody, 'name' => $toName,
                ];

                return $this->answer;
            }
        });
    }

    /**
     * ⚠️ WRITTEN OVER `pgsql_provisioning`, the rule every fixture that makes an
     * account keeps: the INSERT policy on a tenant wants a context that does not
     * exist yet, and `insertGetId()` reads the new row back through the SELECT
     * policy as well.
     *
     * @param string $email
     * @param string|null $language `users.language_preference`.
     * @param bool $verified Whether `email_verified_at` is set — set here
     *        directly on the fixture row, bypassing however the product
     *        itself would arrive at it (a clicked confirmation link, a
     *        provider arrival, an imported account). This file's business is
     *        the notice that fires when a change is ASKED for, never the
     *        column itself, which nothing this suite exercises writes any
     *        more except {@see \App\Services\Auth\EmailConfirmations::consume()};
     *        {@see \App\Services\Invitations::acceptAddressedTo()} reads the
     *        column as proof of the address already on the row.
     * @return User
     */
    private function person(
        string $email = 'me@piju.test',
        ?string $language = null,
        bool $verified = false,
    ): User {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Me', 'full_name' => 'Ada Lovelace', 'email' => $email,
            // `password_hash`, never `password` — the API route asks for the
            // current one and the framework's column is read by nothing.
            'password_hash' => Hash::make(self::PASSWORD),
            'language_preference' => $language,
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
     * @param User $person
     * @return array<string, string>
     */
    private function bearer(User $person): array
    {
        return ['Authorization' => 'Bearer ' . $person->createToken('probe')->plainTextToken];
    }

    /**
     * @param int $id
     * @return bool
     */
    private function isVerified(int $id): bool
    {
        return DB::table('users')->where('id', $id)->value('email_verified_at') !== null;
    }

    // ------------------------------------------------------------------- web

    /**
     * ⚠️ THE ADDRESS DOES NOT MOVE HERE ANY MORE — plan §3.5. Asking for a
     * change only starts one, mailed to the NEW address; `users.email` is
     * untouched until that link is opened. The notice to the address being
     * LEFT is the one thing this test still pins: it goes out the moment the
     * change is asked for, whether or not it is ever confirmed.
     */
    public function test_changing_the_address_on_the_web_notifies_the_one_being_left(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Ada Lovelace',
            'email' => 'moved@piju.test',
        ])->assertRedirect('/account/profile');

        $this->assertSame('me@piju.test', $me->refresh()->email, 'the address is only pending');
        $this->assertCount(1, $this->sent, 'one notice, and only one');

        // ⚠️ THE ADDRESS THAT WAS. A notice to the new mailbox proves nothing:
        // whoever asked for the change is reading that one already.
        $this->assertSame('me@piju.test', $this->sent[0]['to']);
        $this->assertSame('Ada Lovelace', $this->sent[0]['name']);

        // The reader's own address, in full, in both parts.
        $this->assertStringContainsString('me@piju.test', $this->sent[0]['html']);
        $this->assertStringContainsString('me@piju.test', (string) $this->sent[0]['alt']);
    }

    /**
     * ⚠️ THE DESTINATION IS MASKED, AND THAT IS A DECISION RATHER THAN AN
     * OVERSIGHT. This mail goes to a mailbox somebody may be trying to get away
     * from — a shared family or employer one — so handing it their new PRIVATE
     * address in full is the wrong half of the tradeoff. The domain survives,
     * which is the half that answers "was this me?".
     */
    public function test_the_new_address_is_masked_and_the_domain_is_not(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Ada Lovelace',
            'email' => 'moved@piju.test',
        ])->assertRedirect('/account/profile');

        $body = $this->sent[0]['html'] . "\n" . (string) $this->sent[0]['alt'];

        $this->assertStringContainsString('m****@piju.test', $body);
        $this->assertStringNotContainsString('moved@piju.test', $body);
    }

    public function test_a_save_that_leaves_the_address_alone_sends_nothing(): void
    {
        // The commonest save on that form is a name with the address untouched,
        // and a security notice for it would train people to ignore the one
        // that matters.
        $me = $this->person(verified: true);

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Ada King',
            'email' => 'me@piju.test',
        ])->assertSessionHasNoErrors();

        $this->assertSame('Ada King', $me->refresh()->full_name);
        $this->assertSame([], $this->sent);
        $this->assertTrue($this->isVerified((int) $me->id), 'an untouched address stays proved');
    }

    public function test_the_same_address_in_another_case_is_not_a_change(): void
    {
        $me = $this->person(verified: true);

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Ada Lovelace',
            'email' => 'Me@Piju.test',
        ])->assertSessionHasNoErrors();

        $this->assertSame([], $this->sent, 'a mailbox is case-insensitive; this is not news');
        $this->assertTrue($this->isVerified((int) $me->id), 'and not grounds for unproving it either');
    }

    /**
     * ⚠️ ASKING FOR A MOVE NO LONGER UNPROVES ANYTHING AT REQUEST TIME — plan
     * §3.5. The old behaviour nulled `email_verified_at` the moment a change
     * was asked for, on the theory that the address was already gone; it is
     * not, until the link mailed to the NEW address is opened
     * ({@see EmailConfirmations::consume()}), and the account's existing
     * proof — of the address it still has — must survive a request that has
     * not yet changed it. {@see \App\Services\Invitations::acceptAddressedTo()}
     * still reads this column as proof of the address on the row TODAY, which
     * is exactly why it must not go stale a request early.
     */
    public function test_asking_to_move_the_address_leaves_verification_exactly_as_it_was(): void
    {
        $me = $this->person(verified: true);

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Ada Lovelace',
            'email' => 'moved@piju.test',
        ])->assertRedirect('/account/profile');

        $this->assertTrue($this->isVerified((int) $me->id), 'nothing about the CURRENT address has changed yet');
    }

    public function test_asking_to_move_the_address_from_a_phone_leaves_verification_exactly_as_it_was(): void
    {
        $me = $this->person(verified: true);

        $this->postJson('/api/v1/profile/email', [
            'current_password' => self::PASSWORD,
            'email' => 'moved@piju.test',
        ], $this->bearer($me))->assertOk();

        $this->assertTrue($this->isVerified((int) $me->id), 'nothing about the CURRENT address has changed yet');
    }

    /**
     * ⚠️ THE LANGUAGE IS THE ONE THEY HAD, NOT THE ONE THE SAVE SET. Both ride
     * the same form, so a session that has been taken could move the address
     * and put the warning about it into a language its reader does not have —
     * which is a warning nobody acts on. Everything the notice says about the
     * reader is snapshotted before the write for this reason.
     */
    public function test_the_notice_uses_the_language_from_before_the_save(): void
    {
        $me = $this->person(language: 'it');
        $app = ['app' => (string) config('app.name')];

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Ada Lovelace',
            'email' => 'moved@piju.test',
            'language_preference' => 'es',
        ])->assertRedirect('/account/profile');

        $italian = (string) __('app.security_mail_address_subject', $app, 'it');
        $spanish = (string) __('app.security_mail_address_subject', $app, 'es');

        $this->assertNotSame($spanish, $italian, 'the two locales must actually differ');
        $this->assertCount(1, $this->sent);
        $this->assertSame($italian, $this->sent[0]['subject']);
        $this->assertSame('es', $me->refresh()->language_preference, 'the save still happened');
    }

    /**
     * ⚠️ A REFUSED SEND MUST NOT COST THE SAVE. The address was never written
     * here in the first place — only the pending change and the other fields
     * on the form are — so a relay being down has nothing to undo; it can only
     * fail to warn the address being left, which this still attempts.
     */
    public function test_a_mailer_that_refuses_does_not_cost_the_save(): void
    {
        $this->spyOnMail(answer: false);
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Ada Lovelace',
            'email' => 'moved@piju.test',
        ])->assertRedirect('/account/profile')->assertSessionHasNoErrors();

        $this->assertSame('me@piju.test', $me->refresh()->email, 'the address is only pending, not yet moved');
        $this->assertCount(1, $this->sent, 'it was attempted');
    }

    /**
     * ⚠️ AND NEITHER DOES ANYTHING ELSE ON THE WAY TO THE MAILER. The other
     * fields on the form still save, and the pending change this starts does
     * not depend on this notice succeeding — a broken clock while BUILDING the
     * notice must not cost either one.
     */
    public function test_a_notice_that_cannot_be_built_does_not_cost_the_save(): void
    {
        $this->app->instance(HostClock::class, new class implements HostClock {
            public function timezoneFor(int $userId): \DateTimeZone
            {
                throw new \RuntimeException('no clock');
            }

            public function nowFor(int $userId): \Carbon\CarbonImmutable
            {
                throw new \RuntimeException('no clock');
            }
        });

        $me = $this->person();

        $this->actingAs($me)->post('/account/profile', [
            'full_name' => 'Ada Lovelace',
            'email' => 'moved@piju.test',
        ])->assertRedirect('/account/profile')->assertSessionHasNoErrors();

        $this->assertSame('me@piju.test', $me->refresh()->email, 'the address is only pending, not yet moved');
        $this->assertSame([], $this->sent, 'nothing was sent, and nothing was lost either');
    }

    /**
     * An account with no address to write to is a move with no recipient, not a
     * failure — and the two clauses of that guard are separate on purpose.
     */
    public function test_an_account_with_no_previous_address_is_not_written_to(): void
    {
        $me = $this->person(verified: true);
        DB::table('users')->where('id', $me->id)->update(['email' => '']);

        $this->actingAs($me->refresh())->post('/account/profile', [
            'full_name' => 'Ada Lovelace',
            'email' => 'moved@piju.test',
        ])->assertRedirect('/account/profile');

        $this->assertSame([], $this->sent, 'there was nobody to warn');
        // ⚠️ VERIFICATION IS UNTOUCHED, NOT UNPROVED — this request never
        // writes `email_verified_at` at all any more (plan §3.5); the `true`
        // here is simply whatever the fixture set up, carried through.
        $this->assertTrue($this->isVerified((int) $me->id), 'this request does not touch verification either way');
    }

    // ------------------------------------------------------------------- api

    /**
     * ⚠️ THE JSON ANSWER STILL NAMES THE OLD ADDRESS — plan §3.5. It used to
     * echo back the address just written; now nothing was written, so the
     * honest answer is the one the account actually still has.
     */
    public function test_changing_the_address_from_a_phone_notifies_the_one_being_left(): void
    {
        $me = $this->person();

        $this->postJson('/api/v1/profile/email', [
            'current_password' => self::PASSWORD,
            'email' => 'moved@piju.test',
        ], $this->bearer($me))->assertOk()->assertJsonPath('profile.email', 'me@piju.test');

        $this->assertCount(1, $this->sent);
        $this->assertSame('me@piju.test', $this->sent[0]['to']);
        $this->assertStringContainsString('m****@piju.test', $this->sent[0]['html']);
    }

    /**
     * ⚠️ THE LANGUAGE IS RESOLVED BY THE MAIL, NOT INHERITED FROM THE REQUEST.
     * `SetUserLocale` is on the `web` group alone — the api group prepends the
     * tenant context and nothing else — so without
     * {@see \App\Support\Locales::forPerson()} the same notice would arrive in
     * English from a phone and in Italian from a browser.
     *
     * ⚠️ AND IT ASSERTS A STRING THAT DIFFERS BETWEEN THE TWO LOCALES, which is
     * AGENTS.md's rule for translation tests: a missing Italian key falls
     * through to English, so "the Italian subject appeared" is a claim that
     * passes when nothing has been translated at all.
     */
    public function test_it_is_written_in_the_readers_own_language_from_a_phone(): void
    {
        $me = $this->person(language: 'it');
        $app = ['app' => (string) config('app.name')];

        $this->postJson('/api/v1/profile/email', [
            'current_password' => self::PASSWORD,
            'email' => 'moved@piju.test',
        ], $this->bearer($me))->assertOk();

        $italian = (string) __('app.security_mail_address_subject', $app, 'it');
        $english = (string) __('app.security_mail_address_subject', $app, 'en');

        $this->assertNotSame($english, $italian, 'the Italian file must actually carry this key');
        $this->assertCount(1, $this->sent);
        $this->assertSame($italian, $this->sent[0]['subject']);
    }

    /**
     * The locale is put back, whatever it was. A mail rendered in the
     * recipient's language must not leave the worker — or the request — in it.
     */
    public function test_the_request_keeps_its_own_language(): void
    {
        $me = $this->person(language: 'it');
        $before = app()->getLocale();

        $this->postJson('/api/v1/profile/email', [
            'current_password' => self::PASSWORD,
            'email' => 'moved@piju.test',
        ], $this->bearer($me))->assertOk();

        $this->assertSame($before, app()->getLocale());
    }

    // ------------------------------------------------------------- the notice

    /**
     * ⚠️ THE LINK IS ON THE APPLICATION HOST, AND NOTHING ELSE PROVES IT. One
     * of the two callers is `POST /api/v1/profile/email`, which `RouteByHost`
     * has already moved to the SIGN-IN host — `config/piju.php`'s `auth_paths`
     * carries it — so a URL built from the request would put half of these
     * mails on the name where passwords are typed and task titles are not
     * rendered. `Hosts::application()` is what stops that, and a "simplify" to
     * `url()` or `route()` would pass every other test in this file.
     */
    public function test_the_link_is_on_the_application_host(): void
    {
        config([
            'piju.hosts.app' => 'web.piju.test',
            'piju.hosts.auth' => 'piju.test',
        ]);

        (new SendAddressChangeNotice(
            'me@piju.test',
            'moved@piju.test',
            'Ada Lovelace',
            'en',
            'Europe/Rome',
            time(),
            1,
        ))->handle(app(HostMailer::class));

        $this->assertCount(1, $this->sent);
        $this->assertStringContainsString('https://web.piju.test/account/profile', $this->sent[0]['html']);
        $this->assertStringNotContainsString('https://piju.test/account/profile', $this->sent[0]['html']);
    }

    /**
     * ⚠️ AN ADDRESS CANNOT REWRITE THE SENTENCE IT IS PUT INTO. Laravel's
     * `__()` substitutes one placeholder at a time over the string it has
     * already substituted into, so a value carrying another placeholder's token
     * gets rewritten by the next pass — and `":new"@piju.test` is a value
     * FILTER_VALIDATE_EMAIL and RFC 5321 both accept. The job uses `strtr`,
     * which replaces every key in one pass and never re-scans what it wrote.
     */
    public function test_an_address_carrying_a_placeholder_does_not_rewrite_the_line(): void
    {
        (new SendAddressChangeNotice(
            '":new"@piju.test',
            'moved@elsewhere.test',
            'Ada Lovelace',
            'en',
            'Europe/Rome',
            time(),
            1,
        ))->handle(app(HostMailer::class));

        $body = (string) $this->sent[0]['alt'];

        $this->assertStringContainsString('":new"@piju.test', $body, 'the old address survives verbatim');
        $this->assertStringContainsString('m****@elsewhere.test', $body);
        $this->assertStringNotContainsString('"m****@elsewhere.test"@piju.test', $body);
    }

    /**
     * @return array<string, array{0: string, 1: string}>
     */
    public static function addresses(): array
    {
        return [
            'ordinary' => ['moved@piju.test', 'm****@piju.test'],
            'two letters' => ['ab@piju.test', 'a*@piju.test'],
            // Showing the first character of a one-character local part would
            // be showing all of it.
            'one letter' => ['a@piju.test', '*@piju.test'],
            'long' => ['alessandro@piju.test', 'a*****@piju.test'],
            'no at' => ['nonsense', '*****'],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('addresses')]
    public function test_masking_keeps_the_domain_and_hides_the_person(string $raw, string $shown): void
    {
        $this->assertSame($shown, SendAddressChangeNotice::maskedFor($raw));
    }
}
