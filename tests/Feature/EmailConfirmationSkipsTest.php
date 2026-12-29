<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Auth\Social\SocialSignIn;
use App\Services\InvitationRefused;
use App\Services\Invitations;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

/**
 * The three doors that prove an address without a confirmation link.
 *
 * ⚠️ ONE COLUMN, AND THIS FILE HOLDS THREE OF ITS FOUR WRITERS. Everything
 * that decides `users.email_verified_at` outside a clicked mail link —
 * `SocialSignIn`, an invitation that named the accepting address, and
 * `ImportSentientOs` — is proven here. `EmailConfirmations`'s own test file
 * holds the fourth writer, the mail link itself, and the password signup that
 * sends one. See dev-docs/2026-09-06-pijuapp-email-confirmation.md §3.2.
 *
 * @package Tests\Feature
 */
class EmailConfirmationSkipsTest extends TestCase
{
    // ------------------------------------------------------------ SocialSignIn

    /**
     * ⚠️ A FIRST ARRIVAL IS CONFIRMED AT CREATION, AND MAILED NOTHING. The
     * provider proved the address before it ever reached this application; a
     * confirmation mail on top of that would ask somebody to prove a fact this
     * account already has.
     */
    public function test_a_first_google_arrival_is_confirmed_at_creation_and_sent_no_mail(): void
    {
        Notification::fake();

        $user = app(SocialSignIn::class)->resolve('google', [
            'sub' => '110248495921238986420',
            'email' => 'ada@example.test',
            'email_verified' => true,
        ], 'Ada Lovelace');

        $this->assertNotNull($user->email_verified_at);
        Notification::assertNothingSent();
    }

    /**
     * ⚠️ THE CASE `SocialSignIn`'S OWN DOCBLOCK CALLS "THE COMMONEST CASE
     * THERE IS": registered with a password, never confirmed, then presses
     * "Continue with Google" under the SAME address a month later. The
     * provider just proved that address a second, independent way — the
     * account is attached to, not created, and `markProven()` is what closes
     * the gap.
     */
    public function test_an_existing_unconfirmed_account_is_confirmed_by_a_matching_provider_arrival(): void
    {
        Notification::fake();

        $id = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'Ada',
            'full_name' => 'Ada',
            'email' => 'ada@example.test',
            'password_hash' => 'x',
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        (new TenantProvisioner())->personalTenantFor($id, 'Ada');

        $this->assertNull(User::findOrFail($id)->email_verified_at);

        $user = app(SocialSignIn::class)->resolve('google', [
            'sub' => '110248495921238986420',
            'email' => 'ada@example.test',
            'email_verified' => true,
        ]);

        $this->assertSame($id, (int) $user->id);
        $this->assertNotNull($user->fresh()->email_verified_at);
        Notification::assertNothingSent();
    }

    // ------------------------------------------------------------ Invitations

    /**
     * ⚠️ ACCEPTING AN INVITATION THAT NAMED YOUR ADDRESS PROVES NOTHING. Its
     * minter is shown the same link, so a second account of the person who
     * registered at somebody else's address could invite it and take it.
     */
    public function test_accepting_an_invitation_addressed_to_you_does_not_confirm_the_address(): void
    {
        [$org, $adminId, $newcomer] = $this->orgWithAdminAndNewcomer();

        TenantContext::apply([$org], $org);
        $token = app(Invitations::class)->create($org, $adminId, 'member', 'newcomer@example.test');

        $this->assertNull($newcomer->fresh()->email_verified_at);

        $this->actingAs($newcomer->fresh())->post("/join/{$token}")->assertRedirect('/');

        $this->assertNull($newcomer->fresh()->email_verified_at);
    }

    /**
     * ⚠️ AN INVITATION NAMING NOBODY PROVES NOTHING. Its whole security is the
     * token itself, for whoever holds it — see `Invitations::awaiting()`'s own
     * note on why an unbound link is never treated as address proof — so
     * accepting one must leave the column exactly as it found it.
     */
    public function test_accepting_an_unbound_invitation_leaves_the_address_unconfirmed(): void
    {
        [$org, $adminId, $newcomer] = $this->orgWithAdminAndNewcomer();

        TenantContext::apply([$org], $org);
        $token = app(Invitations::class)->create($org, $adminId, 'member');

        $this->actingAs($newcomer->fresh())->post("/join/{$token}")->assertRedirect('/');

        $this->assertNull($newcomer->fresh()->email_verified_at);
    }

    // ------------------------------------------------- acceptAddressedTo()

    /**
     * ⚠️ A WAY IN WITHOUT THE LINK, AND UNTESTED UNTIL NOW.
     * `Invitations::acceptAddressedTo()` is the join that happens off
     * `awaiting()`'s own listing — by the invitation's id, not its token —
     * for the case its own docblock names: the session lost the token but
     * the account can show a second, independent proof of the address the
     * link named. A `email_verified_at` already set is that proof, and this
     * pins that it is actually enough on its own: no token argument at all.
     */
    public function test_accept_addressed_to_lets_a_proven_address_join_without_holding_the_link(): void
    {
        [$org, $adminId, $newcomer] = $this->orgWithAdminAndNewcomer();

        TenantContext::apply([$org], $org);
        app(Invitations::class)->create($org, $adminId, 'member', 'newcomer@example.test');

        $id = $this->invitationIdFor($org, 'newcomer@example.test');

        $proven = $newcomer->fresh();
        $proven->forceFill(['email_verified_at' => now()])->save();

        $tenantId = app(Invitations::class)->acceptAddressedTo($id, $proven);

        $this->assertSame($org, $tenantId);
        $this->assertTrue(
            (new TenantProvisioner())->isMember($org, (int) $proven->id),
            'a proven address is enough to join, with no token in sight'
        );
    }

    /**
     * ⚠️ THE REFUSAL IS THE OTHER HALF OF THE SAME GATE. An account that has
     * never proven this address and is not holding the token either is
     * exactly who `invitation_link_needed` exists to turn away —
     * {@see Invitations::acceptAddressedTo()}'s own docblock states why the
     * address alone was never enough on its own before this column meant
     * something: simply registering an address nobody holds must not be a
     * way into a workspace that address was invited to.
     */
    public function test_accept_addressed_to_refuses_an_unproven_address_with_no_held_token(): void
    {
        [$org, $adminId, $newcomer] = $this->orgWithAdminAndNewcomer();

        TenantContext::apply([$org], $org);
        app(Invitations::class)->create($org, $adminId, 'member', 'newcomer@example.test');

        $id = $this->invitationIdFor($org, 'newcomer@example.test');

        $this->assertNull($newcomer->fresh()->email_verified_at);

        try {
            app(Invitations::class)->acceptAddressedTo($id, $newcomer->fresh());
            $this->fail('an unproven address with no held token must be refused');
        } catch (InvitationRefused $refused) {
            $this->assertSame('invitation_link_needed', $refused->reason);
        }

        $this->assertFalse(
            (new TenantProvisioner())->isMember($org, (int) $newcomer->id),
            'a refused attempt must not have joined anybody'
        );
    }

    private function invitationIdFor(int $tenantId, string $email): int
    {
        return (int) DB::connection('pgsql_provisioning')->table('invitations')
            ->where('tenant_id', $tenantId)
            ->where('email', $email)
            ->value('id');
    }

    /**
     * A workspace with an admin who can mint, and a newcomer with a personal
     * workspace of their own — the same shape {@see InvitationTest} sets up.
     *
     * @return array{0: int, 1: int, 2: User}
     */
    private function orgWithAdminAndNewcomer(): array
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 9101, 'name' => 'Org Admin', 'email' => 'admin-9101@example.test', 'password' => 'x'],
            ['id' => 9102, 'name' => 'Newcomer', 'email' => 'newcomer@example.test', 'password' => 'x'],
        ]);
        // The admin who invites has proven their address; the newcomer has not.
        DB::connection('pgsql_provisioning')->table('users')->where('id', 9101)->update(['email_verified_at' => now()]);

        $provisioner = new TenantProvisioner();
        $org = $provisioner->workspace('Skips Org', ownerId: 9101);
        $provisioner->personalTenantFor(9102, 'Newcomer');

        return [$org, 9101, User::findOrFail(9102)];
    }

    // ------------------------------------------------------------ ImportSentientOs

    /**
     * ⚠️ IMPORTED ACCOUNTS ARE CREATED CONFIRMED. Those addresses were proven
     * in the system they came from; re-proving every one of them here would
     * lock out everybody on the day of a cutover.
     */
    public function test_an_imported_account_is_created_confirmed(): void
    {
        $file = sys_get_temp_dir() . '/piju-import-confirm-test-' . getmypid() . '.json';

        file_put_contents($file, json_encode([
            'format' => 1,
            'provider' => 'skiptest',
            'exported_at' => '2026-09-01T12:00:00+00:00',
            'admins' => [
                ['id' => 1, 'email' => 'imported@example.test', 'username' => 'imported', 'full_name' => 'Imported Person', 'language' => 'en', 'is_active' => true],
            ],
            'table_order' => [],
            'tables' => [],
            'attachments' => [],
            'skipped_attachments' => [],
            'missing_tables' => [],
        ]));

        try {
            $this->artisan('piju:import', ['file' => $file, '--tenant-name' => 'Skip Test'])
                ->assertSuccessful();
        } finally {
            @unlink($file);
        }

        $user = User::where('email', 'imported@example.test')->firstOrFail();
        $this->assertNotNull($user->email_verified_at);
    }
}
