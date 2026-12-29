<?php

namespace Tests\Feature;

use App\Contracts\HostMailer;
use App\Support\Locales;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The invitation, sent rather than copied.
 *
 * ⚠️ THE LINK EXISTS FOR ONE REQUEST. Only its hash is stored, so everything
 * here turns on the same fact: whatever the mailer does, the raw token must
 * still reach the page, because there is no second chance to be shown it and no
 * way to re-send the one that was minted.
 *
 * ⚠️ THE SPY IS THE CONTRACT, NOT THE TRANSPORT. `Mail::fake()` would prove
 * Laravel was asked to send something; what matters here is which address, which
 * subject and — the one that actually breaks — whether the LINK is in the body,
 * so the double is an implementation of {@see HostMailer} that keeps its
 * arguments. It also lets the false answer be tested, which is the branch a
 * bounced address, an unverified sending domain or a missing key all take.
 */
class InvitationEmailTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    /** @var array<int, array{to: string, subject: string, html: string, alt: ?string}> */
    private array $sent = [];

    /**
     * Put a recording mailer in the container.
     *
     * @param bool $answer What the transport says — false is "not sent".
     * @return void
     */
    private function spyOnMail(bool $answer = true): void
    {
        $this->sent = [];
        $sink = &$this->sent;

        $this->app->instance(HostMailer::class, new class ($sink, $answer) implements HostMailer {
            /**
             * @param array<int, array{to: string, subject: string, html: string, alt: ?string}> $sink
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
                $this->sink[] = ['to' => $to, 'subject' => $subject, 'html' => $htmlBody, 'alt' => $altBody];

                return $this->answer;
            }
        });
    }

    /**
     * @return string The flashed message.
     */
    private function flash(): string
    {
        return (string) (session('flash')['message'] ?? '');
    }

    public function test_an_address_with_no_account_is_sent_the_link(): void
    {
        $this->spyOnMail();
        $boss = $this->tenantAdmin('boss');
        DB::table('users')->where('id', (int) $boss->id)->update(['email_verified_at' => now()]);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'stranger@example.test', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect()
            ->assertSessionHas('invitation_url');

        $this->assertCount(1, $this->sent, 'one mail, to the address the link is bound to');
        $this->assertSame('stranger@example.test', $this->sent[0]['to']);

        // ⚠️ THE LINK ITSELF, IN THE BODY. A mail that arrives without it is
        // an invitation the reader cannot accept — and the flashed URL is the
        // one the admin is shown, so the two must be the same string.
        $url = (string) session('invitation_url');
        $this->assertStringContainsString($url, $this->sent[0]['html']);
        $this->assertStringContainsString($url, (string) $this->sent[0]['alt'], 'the plain part carries it too');

        $this->assertStringContainsString('Boss', $this->sent[0]['subject'], 'it says who is writing');
        $this->assertSame(
            __('app.workspace_person_invited_sent', ['person' => 'stranger@example.test']),
            $this->flash()
        );
    }

    /**
     * ⚠️ A REFUSED SEND MUST NOT COST THE LINK, which is the whole reason
     * {@see HostMailer} answers false instead of throwing. The invitation is
     * minted, the page is told it was not sent, and the copy box is what the
     * admin uses instead.
     */
    public function test_a_mailer_that_refuses_still_leaves_a_usable_invitation(): void
    {
        $this->spyOnMail(answer: false);
        $boss = $this->tenantAdmin('boss');
        DB::table('users')->where('id', (int) $boss->id)->update(['email_verified_at' => now()]);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'stranger@example.test', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect()
            ->assertSessionHas('invitation_url');

        $this->assertSame(
            __('app.workspace_person_invited', ['person' => 'stranger@example.test']),
            $this->flash(),
            'the sentence says to copy it, because nothing was sent'
        );

        TenantContext::apply([self::TENANT], self::TENANT);
        $this->assertSame(
            'stranger@example.test',
            (string) DB::table('invitations')->where('tenant_id', self::TENANT)->value('email')
        );
    }

    /** An unbound link has nobody to send to, and must not invent one. */
    public function test_an_empty_box_sends_nothing(): void
    {
        $this->spyOnMail();
        $boss = $this->tenantAdmin('boss');
        DB::table('users')->where('id', (int) $boss->id)->update(['email_verified_at' => now()]);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', ['role' => TenantRole::MEMBER])
            ->assertRedirect()
            ->assertSessionHas('invitation_url');

        $this->assertSame([], $this->sent);
        $this->assertSame(__('profile.invitation_made'), $this->flash());
    }

    /**
     * ⚠️ AN ADDRESS WITH AN ACCOUNT IS MAILED LIKE ANY OTHER. Nothing about the
     * answer may say whether the account exists, so the admin cannot tell the
     * two apart — and neither can the mailer.
     */
    public function test_an_address_with_an_account_is_mailed_like_any_other(): void
    {
        $this->spyOnMail();
        $boss = $this->tenantAdmin('boss');
        DB::table('users')->where('id', (int) $boss->id)->update(['email_verified_at' => now()]);

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 811, 'name' => 'Has One', 'email' => 'hasone@example.test', 'password' => 'x'],
        ]);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'hasone@example.test', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect();

        $this->assertCount(1, $this->sent);
        $this->assertSame('hasone@example.test', $this->sent[0]['to']);
    }

    /**
     * ⚠️ A REFUSED MINT MUST NOT POST ANYTHING, and only the ORDER says so.
     * `create()` throws before the send is reached — a second live link for one
     * address, or somebody who became a member between the page being drawn and
     * the button being pressed — and an edit that moved the send up, or into a
     * `finally`, would mail a link that was never minted. Nothing pinned that
     * until now.
     */
    public function test_a_refused_mint_sends_nothing(): void
    {
        $this->spyOnMail();
        $boss = $this->tenantAdmin('boss');
        DB::table('users')->where('id', (int) $boss->id)->update(['email_verified_at' => now()]);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'stranger@example.test', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect();

        $this->assertCount(1, $this->sent);

        // The second is refused by `create()`: one live link per address.
        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'stranger@example.test', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $f): bool => $f['type'] === 'error');

        $this->assertCount(1, $this->sent, 'the refused mint posted nothing');
    }

    /**
     * ⚠️ THE ADDRESS IS FOLDED, BECAUSE THE LINK IS BOUND TO THE FOLDED ONE.
     * `Invitations::create()` lowercases before storing and acceptance compares
     * case-insensitively, so a mail addressed to the typed casing would name an
     * address in its own sentence that is not the one in the row.
     */
    public function test_the_mail_goes_to_the_address_the_link_is_bound_to(): void
    {
        $this->spyOnMail();
        $boss = $this->tenantAdmin('boss');
        DB::table('users')->where('id', (int) $boss->id)->update(['email_verified_at' => now()]);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => '  Stranger@Example.test ', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect();

        $this->assertCount(1, $this->sent);
        $this->assertSame('stranger@example.test', $this->sent[0]['to']);

        TenantContext::apply([self::TENANT], self::TENANT);
        $this->assertSame(
            'stranger@example.test',
            (string) DB::table('invitations')->where('tenant_id', self::TENANT)->value('email'),
            'the same string the row holds'
        );
    }

    /**
     * ⚠️ THE LIMIT IS THE MAIL'S, NOT THE ENDPOINT'S. It sat on the route as
     * `throttle:30,60` and refused the thirty-first COLLEAGUE added by an admin
     * onboarding a company. Only the MAIL is limited now: the invitation is
     * minted either way and the admin is shown the link.
     */
    public function test_the_limit_counts_mail_and_not_adding(): void
    {
        $this->spyOnMail();
        $boss = $this->tenantAdmin('boss');
        DB::table('users')->where('id', (int) $boss->id)->update(['email_verified_at' => now()]);

        \Illuminate\Support\Facades\RateLimiter::clear('invitation-mail:' . (int) $boss->id);

        for ($i = 0; $i < 31; $i++) {
            $this->actingAs($boss)->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'stranger' . $i . '@example.test', 'role' => TenantRole::MEMBER,
            ])->assertRedirect();
        }

        $this->assertCount(30, $this->sent, 'the thirty-first mail is not sent');

        // ⚠️ AND THE THIRTY-FIRST INVITATION IS STILL MINTED. The link is made
        // before the limiter is asked, because refusing after the mint would
        // throw away an invitation rather than a mail — the admin is shown it
        // and can send it themselves.
        $this->assertSame(
            __('app.workspace_person_invited', ['person' => 'stranger30@example.test']),
            $this->flash()
        );
        $this->assertNotSame('', (string) session('invitation_url'));

        // An address WITH an account is mailed under the same limit — nothing
        // tells the two apart — and is still minted, never added.
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 812, 'name' => 'Has One', 'email' => 'colleague@example.test', 'password' => 'x'],
        ]);

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'colleague@example.test', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $f): bool => $f['type'] === 'success');

        $this->assertCount(30, $this->sent);
        TenantContext::apply([self::TENANT], self::TENANT);
        $this->assertFalse(
            DB::table('tenant_users')->where('tenant_id', self::TENANT)->where('user_id', 812)->exists(),
            'typing an address never adds anybody'
        );
    }

    /**
     * ⚠️ THE WORKSPACE'S LANGUAGE, because the invitee has none. There is no
     * `users.language_preference` to read for somebody with no account and no
     * session to inherit a choice from, so the only thing the product knows
     * about them is the workspace they are being asked to join.
     */
    public function test_the_mail_is_written_in_the_workspaces_language(): void
    {
        $this->spyOnMail();
        $boss = $this->tenantAdmin('boss');
        DB::table('users')->where('id', (int) $boss->id)->update(['email_verified_at' => now()]);

        TenantContext::apply([self::TENANT], self::TENANT);
        DB::table('settings')->insert([
            'tenant_id' => self::TENANT,
            'setting_key' => Locales::SETTING,
            'setting_value' => 'it',
        ]);

        // ⚠️ THE ADMIN IS PINNED TO ENGLISH ON PURPOSE, and without that this
        // test proves nothing: the workspace's language is also the SECOND step
        // of the reader's own chain, so an admin with no preference would be
        // reading Italian too and a mailer that never restored the locale would
        // look identical to one that did.
        DB::table('users')->where('id', (int) $boss->id)->update(['language_preference' => 'en']);
        // ⚠️ AND READ BACK, because `actingAs()` authenticates the MODEL it is
        // handed: a row updated behind a stale instance leaves the middleware
        // reading a null preference and falling through to the workspace —
        // which is the very value this test is trying to tell it apart from.
        $boss = $boss->fresh();

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', [
                'person' => 'straniero@example.test', 'role' => TenantRole::MEMBER,
            ])
            ->assertRedirect();

        $this->assertCount(1, $this->sent);
        $this->assertStringContainsString('ti ha invitato', $this->sent[0]['subject'], 'the invitee reads the workspace');

        // And the locale is put back before the flash is written: the sentence
        // the ADMIN reads is theirs, not the invitee's.
        $this->assertSame(
            __('app.workspace_person_invited_sent', ['person' => 'straniero@example.test'], 'en'),
            $this->flash()
        );
    }
}
