<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\ConfirmEmail;
use App\Services\Invitations;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\RateLimiter;
use ReflectionProperty;
use Tests\TestCase;

/**
 * `RegisterController::store()` always mails a confirmation link — the
 * guarantee a since-reverted predicate broke, and the reason it must never
 * come back.
 *
 * ⚠️ `joinWillProve()` SKIPPED THE MAIL FOR A HELD BOUND INVITATION, ON THE
 * REASONING THAT `Invitations::accept()` WOULD PROVE THE ADDRESS A MOMENT
 * LATER ANYWAY. That reasoning assumed the moment later happens.
 * `GET /join/{token}` only RENDERS the offer; `accept()` runs solely from
 * `POST /join/{token}`, and nothing makes that POST happen — the join page
 * carries no decline button at all, because not pressing accept already IS
 * declining: closing the tab is the whole of it. Register as `a@x` holding a
 * bound invitation for `a@x`, read what the role costs, and close the tab:
 * the predicate skipped the mail, no `email_verifications` row was even
 * minted, and the account that resulted had no proof path left — not "harder
 * to reach", NONE. Abandoning the join is the single commonest way a bound
 * invitation does not prove anything, and the predicate's own docblock could
 * not list it as a case that "still gets the mail below", because whether a
 * tab gets closed is not knowable at request time. Two TOCTOU variants land
 * the same person in the same place: the admin revokes the invitation, or it
 * crosses `expires_at`, in the gap between the register POST and a join POST
 * that was going to come but has not yet.
 *
 * ⚠️ THE MAIL THIS SKIPPED WAS NEVER THE PROBLEM THE PREDICATE CLAIMED.
 * `EmailConfirmationOutcome::Consumed` (a sibling change, already landed) is
 * what actually closed the "two real signups opened a mail whose link had
 * already been retired" incident — a retired signup link on a proven account
 * now answers `auth.verify_already`, never `auth.verify_unknown`. And since
 * joining stopped proving anything ({@see \App\Services\Invitations::accept()}),
 * this mail is the ONLY way an invited signup proves its address. Skipping it
 * leaves an account that can never prove its address. That trade is not close
 * enough to reopen without reading this file first.
 *
 * ⚠️ MOST OF WHAT FOLLOWS IS SHAPED LIKE `accept()`'s OWN REFUSALS, not like
 * a list of inputs somebody guessed at — the predicate's mistake was
 * mirroring those refusals correctly and still being wrong, because
 * abandonment is not one of them and could never be.
 */
class RegisterInvitationMailTest extends TestCase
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
     * A workspace with an admin who can mint — the minimum shape
     * {@see Invitations::create()} needs, copied from
     * `EmailConfirmationSkipsTest::orgWithAdminAndNewcomer()`'s own helper of
     * the same purpose.
     *
     * @return array{0: int, 1: int} [$tenantId, $adminUserId]
     */
    private function orgWithAdmin(): array
    {
        $adminId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Org Admin',
            'full_name' => 'Org Admin',
            'email' => 'admin@example.test',
            'password_hash' => 'x',
            // Confirmed: an unconfirmed account may not invite anybody.
            'email_verified_at' => now(),
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $org = (new TenantProvisioner())->workspace('Invite Source', ownerId: $adminId);

        return [$org, $adminId];
    }

    /**
     * Mint a link the same way {@see \Tests\Feature\InvitationTest::mintFor()}
     * does — `TenantContext::apply()` first, because `create()`'s own INSERT
     * rides `app.tenant_id`, not a tenant it is merely told about.
     *
     * @param int $org
     * @param int $adminId
     * @param string|null $email Null mints an unbound link.
     * @return string The raw token.
     */
    private function mintToken(int $org, int $adminId, ?string $email): string
    {
        TenantContext::apply([$org], $org);

        return app(Invitations::class)->create($org, $adminId, 'member', $email);
    }

    private function expire(string $token): void
    {
        DB::connection('pgsql_provisioning')->table('invitations')
            ->where('token_hash', hash('sha256', $token))
            ->update(['expires_at' => now()->subDay()]);
    }

    private function markAccepted(string $token, int $byUserId): void
    {
        DB::connection('pgsql_provisioning')->table('invitations')
            ->where('token_hash', hash('sha256', $token))
            ->update(['accepted_at' => now(), 'accepted_by' => $byUserId]);
    }

    /**
     * ⚠️ `ConfirmEmail`'s TOKEN IS `private readonly` AND STAYS THAT WAY —
     * see `EmailConfirmationTest::tokenFrom()`'s own copy of this helper.
     * `Notification::fake()` still hands the instance to an assertion
     * closure, so this reads it back with `ReflectionProperty` rather than
     * adding a getter no production code would ever call.
     */
    private function tokenFrom(ConfirmEmail $notification): string
    {
        $property = new ReflectionProperty(ConfirmEmail::class, 'token');
        $property->setAccessible(true);

        return (string) $property->getValue($notification);
    }

    // ---------------------------------------------------------- the baseline

    /**
     * ⚠️ THE CASE THE PREDICATE NEVER TOUCHED, PINNED SO IT STAYS THAT WAY.
     * Nobody holding an errand still gets exactly what registration always
     * promised: a mail, a row, a wall. If this ever regressed alongside the
     * invitation cases below, the fault would be in `store()` itself rather
     * than in anything join-shaped.
     */
    public function test_a_plain_registration_holding_nothing_sends_the_mail_mints_a_row_and_lands_on_verify_email(): void
    {
        Notification::fake();

        $this->post('/register', $this->payload(['email' => 'plain@piju.test']))
            ->assertRedirect(route('verify-email'));

        $user = User::where('email', 'plain@piju.test')->firstOrFail();

        Notification::assertSentTo($user, ConfirmEmail::class);
        $this->assertSame(1, DB::table('email_verifications')->count());
        $this->assertNull($user->email_verified_at);
    }

    // ------------------------------------------- the exact incident, reverted

    /**
     * ⚠️ THE REGRESSION ITSELF. A bound invitation for the address just
     * registered is exactly the case the reverted predicate skipped the mail
     * for, on the theory that accepting the join would prove the address a
     * moment later. Nothing here accepts anything — the person is only sent
     * to the join hop, the same as before — so if this regresses to skipping
     * the mail again, an abandoned tab is an account with no proof path at
     * all, silently, forever.
     */
    public function test_a_bound_invitation_for_the_same_address_still_sends_the_mail_and_mints_a_row(): void
    {
        Notification::fake();

        [$org, $adminId] = $this->orgWithAdmin();
        $token = $this->mintToken($org, $adminId, 'join@piju.test');

        $this->withSession(['join.token' => $token])
            ->post('/register', $this->payload(['email' => 'join@piju.test']))
            ->assertRedirect('/join/' . $token);

        $user = User::where('email', 'join@piju.test')->firstOrFail();

        Notification::assertSentTo($user, ConfirmEmail::class);
        $this->assertSame(1, DB::table('email_verifications')->count(), 'the mail was sent with no row behind it, or not sent at all');
        $this->assertNull($user->email_verified_at, 'not proven yet — only accepting the join proves it');
    }

    /**
     * ⚠️ THE HAPPY PATH, END TO END. Joining proves nothing — the minter
     * holds the same link ({@see \App\Services\Invitations::accept()}) — so
     * the mailed confirmation link is still live afterwards, and pressing it
     * from the newcomer's own session is what proves the address.
     */
    public function test_after_joining_through_an_invitation_the_mailed_link_still_proves_the_address(): void
    {
        Notification::fake();

        [$org, $adminId] = $this->orgWithAdmin();
        $token = $this->mintToken($org, $adminId, 'accept@piju.test');

        $this->withSession(['join.token' => $token])
            ->post('/register', $this->payload(['email' => 'accept@piju.test']))
            ->assertRedirect('/join/' . $token);

        $user = User::where('email', 'accept@piju.test')->firstOrFail();

        $mailedToken = null;

        Notification::assertSentTo(
            $user,
            ConfirmEmail::class,
            function (ConfirmEmail $notification) use (&$mailedToken): bool {
                $mailedToken = $this->tokenFrom($notification);

                return true;
            }
        );

        $this->assertIsString($mailedToken);

        // The browser follows the hop it was just sent to, still signed in
        // from `store()`'s own `Auth::login()` — no `actingAs()` needed.
        $this->post('/join/' . $token)->assertRedirect('/');

        $this->assertNull($user->fresh()->email_verified_at, 'joining must not prove the address');

        $this->post('/verify-email/' . $mailedToken)->assertRedirect();

        $this->assertNotNull($user->fresh()->email_verified_at, 'the mailed link, pressed from their own session, proves it');
        $this->assertSame(__('auth.verify_done'), session('flash')['message'] ?? null);
    }

    // ------------------------------------------------- accept() would refuse

    /**
     * ⚠️ AN UNBOUND LINK PROVES NOTHING. `accept()` never calls
     * `markProven()` for one — the token alone secures it, for whoever holds
     * it, which says nothing about a mailbox. This case was never the one the
     * predicate skipped, and it must stay that way: an unbound invitee left
     * with no mail would have NO way to prove their address at all.
     */
    public function test_an_unbound_invitation_still_sends_the_mail(): void
    {
        Notification::fake();

        [$org, $adminId] = $this->orgWithAdmin();
        $token = $this->mintToken($org, $adminId, null);

        $this->withSession(['join.token' => $token])
            ->post('/register', $this->payload(['email' => 'unbound@piju.test']))
            ->assertRedirect('/join/' . $token);

        $user = User::where('email', 'unbound@piju.test')->firstOrFail();
        Notification::assertSentTo($user, ConfirmEmail::class);
        $this->assertSame(1, DB::table('email_verifications')->count());
    }

    /**
     * ⚠️ A BOUND LINK FOR SOMEBODY ELSE'S ADDRESS PROVES NOTHING FOR THIS
     * ACCOUNT. `accept()` refuses it as `invitation_other_address` before it
     * ever reaches `markProven()`. Skipping the mail here would leave this
     * person with no way to confirm an address the invitation never named.
     */
    public function test_a_bound_invitation_for_a_different_address_still_sends_the_mail(): void
    {
        Notification::fake();

        [$org, $adminId] = $this->orgWithAdmin();
        $token = $this->mintToken($org, $adminId, 'somebody-else@piju.test');

        $this->withSession(['join.token' => $token])
            ->post('/register', $this->payload(['email' => 'me@piju.test']))
            ->assertRedirect('/join/' . $token);

        $user = User::where('email', 'me@piju.test')->firstOrFail();
        Notification::assertSentTo($user, ConfirmEmail::class);
    }

    /**
     * ⚠️ EXPIRED IS ONE OF THE TWO TOCTOU SHAPES THE INCIDENT DESCRIBES.
     * `accept()` throws for an expired invitation before it ever reaches
     * `markProven()` — whether it was already expired when `/register` ran,
     * or crossed `expires_at` in the gap before the join POST, the mail is
     * still the only proof this person is ever going to get.
     */
    public function test_an_expired_invitation_still_sends_the_mail(): void
    {
        Notification::fake();

        [$org, $adminId] = $this->orgWithAdmin();
        $token = $this->mintToken($org, $adminId, 'expired@piju.test');
        $this->expire($token);

        $this->withSession(['join.token' => $token])
            ->post('/register', $this->payload(['email' => 'expired@piju.test']))
            ->assertRedirect('/join/' . $token);

        $user = User::where('email', 'expired@piju.test')->firstOrFail();
        Notification::assertSentTo($user, ConfirmEmail::class);
    }

    /**
     * ⚠️ THE OTHER TOCTOU SHAPE — REVOKED, OR SIMPLY ALREADY SPENT. An
     * already-accepted link is the other thing `accept()` throws for before
     * `markProven()`. Somebody re-opening a spent link as a fresh signup must
     * not be quietly denied the one proof left available to them.
     */
    public function test_an_already_accepted_invitation_still_sends_the_mail(): void
    {
        Notification::fake();

        [$org, $adminId] = $this->orgWithAdmin();
        $token = $this->mintToken($org, $adminId, 'accepted@piju.test');
        $this->markAccepted($token, $adminId);

        $this->withSession(['join.token' => $token])
            ->post('/register', $this->payload(['email' => 'accepted@piju.test']))
            ->assertRedirect('/join/' . $token);

        $user = User::where('email', 'accepted@piju.test')->firstOrFail();
        Notification::assertSentTo($user, ConfirmEmail::class);
    }

    // --------------------------------------------------------- app handoff

    /**
     * ⚠️ THE HANDOFF OUTRANKS THE JOIN, AND THE MAIL FOLLOWS IT THERE.
     * `heldErrand()` gives an app handoff priority over a held join — this
     * person lands on the consent page, not `/join/{token}`, so the
     * invitation is not being accepted now and cannot prove anything yet. A
     * predicate that only checked the join and not the handoff first would
     * send this person to the consent screen with no mail in flight and an
     * invitation that was never actually taken.
     */
    public function test_an_app_handoff_held_alongside_a_bound_invitation_still_sends_the_mail(): void
    {
        Notification::fake();

        [$org, $adminId] = $this->orgWithAdmin();
        $token = $this->mintToken($org, $adminId, 'handoff@piju.test');

        $this->withSession([
            'join.token' => $token,
            'app.handoff' => ['challenge' => str_repeat('a', 43), 'expires' => time() + 900],
        ])->post('/register', $this->payload(['email' => 'handoff@piju.test']))
            ->assertRedirect(route('login.app.confirm'));

        $user = User::where('email', 'handoff@piju.test')->firstOrFail();
        Notification::assertSentTo($user, ConfirmEmail::class);
        $this->assertNull($user->email_verified_at, 'the invitation was not accepted now — the handoff took priority');
    }
}
