<?php

namespace Tests\Feature;

use App\Contracts\HostMailer;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Queue;
use App\Jobs\SendAddressChangeNotice;
use App\Jobs\SendPasswordChangeNotice;
use Tests\TestCase;

/**
 * The account, told that its password moved.
 *
 * ⚠️ THE TWO PATHS THAT WRITE `users.password_hash` ARE BOTH UNDER TEST HERE,
 * the rule {@see EmailChangeNoticeTest} states for the address: an assertion
 * living beside only one of them is how the other one loses the mail the next
 * time somebody refactors it.
 *
 * ⚠️ THE MAIL GOES TO THE ACCOUNT'S OWN ADDRESS, unlike the address notice. The
 * password moved and the address did not, so the owner is exactly there — and
 * if both moved in one sitting, the address notice already went to where the
 * owner was before, which is the one that matters.
 *
 * ⚠️ THE SPY IS THE CONTRACT, NOT THE TRANSPORT, and the queue is `sync` in
 * phpunit.xml, so `dispatch()` renders and sends inline and a refusal inside
 * the job surfaces in the caller — which `SecurityMail` catches.
 *
 * Run with:
 *   php vendor/bin/phpunit tests/Feature/PasswordChangeNoticeTest.php
 *
 * @package Tests\Feature
 */
final class PasswordChangeNoticeTest extends TestCase
{
    private const PASSWORD = 'a-known-long-password';
    private const NEW_PASSWORD = 'a-much-longer-new-password';

    /** @var array<int, array{to: string, subject: string, html: string, alt: ?string, name: ?string}> */
    private array $sent = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->spyOnMail();
    }

    private function spyOnMail(bool $answer = true): void
    {
        $this->sent = [];
        $sink = &$this->sent;

        $this->app->instance(HostMailer::class, new class ($sink, $answer) implements HostMailer {
            /**
             * @param array<int, array{to: string, subject: string, html: string, alt: ?string, name: ?string}> $sink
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
     * Written over `pgsql_provisioning`, the rule every fixture that makes an
     * account keeps — see {@see EmailChangeNoticeTest::person()}.
     *
     * @param bool $withPassword False for an account that arrived over Google.
     */
    private function person(?string $language = null, bool $withPassword = true): User
    {
        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Me', 'full_name' => 'Ada Lovelace', 'email' => 'me@piju.test',
            'password_hash' => $withPassword ? Hash::make(self::PASSWORD) : null,
            'language_preference' => $language,
            'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT, 'user_id' => $id, 'role' => 'admin',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return User::findOrFail($id);
    }

    /**
     * @return array<string, string>
     */
    private function bearer(User $person): array
    {
        return ['Authorization' => 'Bearer ' . $person->createToken('probe')->plainTextToken];
    }

    private function hashOf(int $id): string
    {
        return (string) DB::table('users')->where('id', $id)->value('password_hash');
    }

    // ------------------------------------------------------------------- web

    public function test_changing_the_password_on_the_web_writes_to_the_account(): void
    {
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => self::NEW_PASSWORD,
            'password_confirmation' => self::NEW_PASSWORD,
        ])->assertRedirect('/account/security#profile-password');

        $this->assertTrue(Hash::check(self::NEW_PASSWORD, $this->hashOf((int) $me->id)));
        $this->assertCount(1, $this->sent, 'one notice, and only one');
        $this->assertSame('me@piju.test', $this->sent[0]['to']);
        $this->assertSame('Ada Lovelace', $this->sent[0]['name']);
        $this->assertSame(
            (string) __('app.security_mail_password_subject', ['app' => (string) config('app.name')]),
            $this->sent[0]['subject']
        );

        // The plain part says what happened to every other device, and never a
        // word of the password itself.
        $this->assertStringContainsString((string) __('app.security_mail_password_line_devices'), (string) $this->sent[0]['alt']);
        $this->assertStringNotContainsString(self::NEW_PASSWORD, $this->sent[0]['html'] . (string) $this->sent[0]['alt']);
        $this->assertStringNotContainsString(self::PASSWORD, $this->sent[0]['html'] . (string) $this->sent[0]['alt']);
    }

    /**
     * ⚠️ A FIRST PASSWORD IS AN ADDITION, NOT A CHANGE, and the sentence says
     * so. An account that arrived over Google has just gained a second way in —
     * which is what its owner needs to recognise, and what somebody holding a
     * stolen session would do first.
     */
    public function test_a_first_password_on_the_web_is_announced_as_added(): void
    {
        $me = $this->person(withPassword: false);

        $this->actingAs($me)->post('/account/profile/password', [
            'password' => self::NEW_PASSWORD,
            'password_confirmation' => self::NEW_PASSWORD,
        ])->assertRedirect('/account/security#profile-password');

        $this->assertCount(1, $this->sent);
        $this->assertSame(
            (string) __('app.security_mail_password_subject_set', ['app' => (string) config('app.name')]),
            $this->sent[0]['subject']
        );
    }

    /**
     * ⚠️ A REFUSED SEND MUST NOT COST THE CHANGE. The hash is already written
     * when the notice goes out; a 500 here would report a failure that had in
     * fact succeeded, and send somebody back to type a current password that is
     * no longer current.
     */
    public function test_a_mailer_that_refuses_does_not_cost_the_change(): void
    {
        $this->spyOnMail(answer: false);
        $me = $this->person();

        $this->actingAs($me)->post('/account/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => self::NEW_PASSWORD,
            'password_confirmation' => self::NEW_PASSWORD,
        ])->assertRedirect('/account/security#profile-password');

        $this->assertTrue(Hash::check(self::NEW_PASSWORD, $this->hashOf((int) $me->id)));
        $this->assertCount(1, $this->sent, 'the send was attempted');
    }

    // ----------------------------------------------------------------- phone

    public function test_changing_the_password_from_a_phone_writes_to_the_account(): void
    {
        $me = $this->person();

        $this->postJson('/api/v1/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => self::NEW_PASSWORD,
        ], $this->bearer($me))->assertOk();

        $this->assertCount(1, $this->sent);
        $this->assertSame('me@piju.test', $this->sent[0]['to']);
        $this->assertSame(
            (string) __('app.security_mail_password_subject', ['app' => (string) config('app.name')]),
            $this->sent[0]['subject']
        );
    }

    /**
     * ⚠️ THE PHONE MAY NOT SET A FIRST PASSWORD, so there is nothing to
     * announce: `CredentialRequest` refuses an account with none, and a notice
     * for a change that did not happen would be worse than silence.
     */
    public function test_a_phone_refused_a_first_password_sends_nothing(): void
    {
        $me = $this->person(withPassword: false);

        $this->postJson('/api/v1/profile/password', [
            'password' => self::NEW_PASSWORD,
        ], $this->bearer($me))->assertStatus(403);

        $this->assertSame([], $this->sent);
        $this->assertSame('', $this->hashOf((int) $me->id));
    }

    /**
     * ⚠️ THE LANGUAGE IS THE ACCOUNT'S OWN, RESOLVED BEFORE THE WRITE — never
     * the request's. `SetUserLocale` is on the `web` group alone, so without
     * this a phone's notice would arrive in `app.locale` while a browser's came
     * in the reader's language.
     */
    public function test_it_is_written_in_the_readers_own_language_from_a_phone(): void
    {
        $me = $this->person(language: 'it');
        $app = ['app' => (string) config('app.name')];

        $this->postJson('/api/v1/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => self::NEW_PASSWORD,
        ], $this->bearer($me))->assertOk();

        $italian = (string) __('app.security_mail_password_subject', $app, 'it');
        $english = (string) __('app.security_mail_password_subject', $app, 'en');

        $this->assertNotSame($english, $italian, 'the two locales must actually differ');
        $this->assertSame($italian, $this->sent[0]['subject']);
    }

    public function test_the_request_keeps_its_own_language(): void
    {
        $me = $this->person(language: 'es');
        $before = app()->getLocale();

        $this->postJson('/api/v1/profile/password', [
            'current_password' => self::PASSWORD,
            'password' => self::NEW_PASSWORD,
        ], $this->bearer($me))->assertOk();

        $this->assertSame($before, app()->getLocale(), 'the notice must not leave the request in the reader\'s language');
    }

    public function test_the_security_notices_ride_the_notifications_queue(): void
    {
        Queue::fake();

        SendPasswordChangeNotice::dispatch('a@piju.test', 'A', 'en', 'UTC', time(), false, 1);
        SendAddressChangeNotice::dispatch('a@piju.test', 'b@piju.test', 'A', 'en', 'UTC', time(), 1);

        Queue::assertPushedOn('notifications', SendPasswordChangeNotice::class);
        Queue::assertPushedOn('notifications', SendAddressChangeNotice::class);
    }
}
