<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\AccountRecovery;
use App\Notifications\ResetPassword;
use App\Services\Auth\TwoFactorService;
use App\Services\SystemAudit;
use App\Support\Locales;
use App\Support\Tenancy\DefaultWorkspace;
use Illuminate\Contracts\Notifications\Dispatcher as NotificationDispatcher;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use RuntimeException;
use Tests\TestCase;

/**
 * System › one account's recovery verbs: clearing a second factor, clearing
 * passkeys, ending every session, and flipping the superadmin flag.
 *
 * ⚠️ THE CLAIM UNDER TEST IS NOT "THE BUTTON WORKS". `SystemAudit`'s own
 * docblock calls these three the opposite of every other entry on that page —
 * recorded though they destroy almost nothing, because what they destroy is
 * the PROOF that whoever signs in next is the account's owner. So every
 * success case here checks three things together: the write happened, the
 * audit row says so, and the owner was told — a page that did the first two
 * and forgot the third would leave somebody locked out believing nobody
 * touched their account.
 *
 * ⚠️ AND THE REFUSALS ARE THE OTHER HALF, ON PURPOSE. `SystemAudit`'s
 * docblock states it: a refusal is not an act, so "nothing to clear" and "not
 * your own account" must write NOTHING and mail NOTHING — a refused press
 * that still sent a "your account was changed" letter would be worse than
 * the bug it was meant to guard against.
 */
class SystemUserRecoveryTest extends TestCase
{
    private int $root;

    protected function setUp(): void
    {
        parent::setUp();

        $this->root = $this->makeUser('root@recovery.test', superadmin: true);
    }

    // ------------------------------------------------------------- fixtures

    /**
     * @param string $email
     * @param bool $superadmin
     * @param bool $active `users.is_active` — the PRODUCT's suspension, not
     *        one workspace's. See {@see \App\Http\Controllers\SystemUsersController}.
     * @param string|null $language `users.language_preference`, unset by default.
     * @return int
     */
    private function makeUser(
        string $email,
        bool $superadmin = false,
        bool $active = true,
        ?string $language = null
    ): int {
        return (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => $email,
            'full_name' => ucfirst((string) strstr($email, '@', true)),
            'email' => $email,
            'password' => 'x',
            'is_active' => $active,
            'is_superadmin' => $superadmin,
            'language_preference' => $language,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * Put this account in the suite's seeded workspace.
     *
     * @param int $userId
     * @param string $role
     * @return void
     */
    private function joinDefaultWorkspace(int $userId, string $role = 'member'): void
    {
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => self::TENANT,
            'user_id' => $userId,
            'role' => $role,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * The audit entry for one action, with its `details` already decoded.
     *
     * @param string $action
     * @return array<string, mixed>
     */
    private function auditDetails(string $action): array
    {
        $row = DB::table('system_audit')->where('action', $action)->first();

        $this->assertNotNull($row, "nothing was recorded for {$action}");

        $details = json_decode((string) $row->details, true);

        return is_array($details) ? $details : [];
    }

    /**
     * The `/system/users/{user}` page's `person` prop — the same helper
     * `SystemDetailPagesTest` reads it with, because an Inertia response is a
     * root `<div>` carrying the props as escaped JSON and `assertSee` proves
     * nothing about it.
     *
     * @param TestResponse $response
     * @return array<string, mixed>
     */
    private function person(TestResponse $response): array
    {
        $person = null;

        $response->assertInertia(function (AssertableInertia $page) use (&$person): void {
            $page->component('System/User');
            $person = (array) $page->toArray()['props']['person'];
        });

        return $person;
    }

    // ---------------------------------------------------------- two-factor

    /**
     * ⚠️ TOTP AND MAILED CODES BOTH ON, which is the case that made the flash
     * lie. `email_enabled` was left alone by the clear, so the page answered
     * "they sign in with a password alone" to an operator whose ticket was
     * about somebody still being posted a code on every sign-in.
     */
    public function test_clearing_a_second_factor_succeeds_is_audited_and_mailed(): void
    {
        Notification::fake();

        $target = $this->makeUser('locked@recovery.test');

        DB::table('two_factor_settings')->insert([
            'user_id' => $target,
            'totp_secret' => 'encrypted-secret',
            'totp_confirmed_at' => now(),
            'totp_last_slice' => 123456,
            'email_enabled' => true,
            'recovery_codes' => json_encode(['one', 'two']),
            'recovery_codes_generated_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('two_factor_codes')->insert([
            'user_id' => $target,
            'code_hash' => str_repeat('a', 64),
            'expires_at' => now()->addMinutes(10),
            'created_at' => now(),
        ]);
        DB::table('known_devices')->insert([
            'user_id' => $target,
            'token_hash' => str_repeat('b', 64),
            'trusted_until' => now()->addDays(30),
            'last_seen_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'two-factor'])
            ->assertRedirect();

        $this->assertDatabaseHas('two_factor_settings', [
            'user_id' => $target,
            'totp_secret' => null,
            'totp_confirmed_at' => null,
            'totp_last_slice' => null,
            'email_enabled' => false,
            'recovery_codes' => null,
            'recovery_codes_generated_at' => null,
        ]);
        $this->assertDatabaseMissing('two_factor_codes', ['user_id' => $target]);

        // ⚠️ THE DEVICE ROW SURVIVES, UNTRUSTED — it used to be DELETEd. This
        // verb is pressed during a suspected takeover, which is the one moment
        // the list of browsers an account has signed in from is evidence;
        // `KnownDevices::untrustAll()` takes the permission and keeps the row.
        $this->assertDatabaseHas('known_devices', ['user_id' => $target, 'trusted_until' => null]);

        // ⚠️ THE CLAIM IS THE SIGN-IN PATH'S OWN, NOT A LIST OF COLUMNS. The
        // verb's promise is that a password alone now gets them in, and the
        // method that decides that is this one.
        $this->assertFalse(app(TwoFactorService::class)->isRequiredFor($target));

        $row = DB::table('system_audit')->where('action', SystemAudit::USER_TWO_FACTOR_CLEARED)->first();
        $this->assertNotNull($row, 'the clear was not recorded');
        $this->assertSame($target, (int) $row->subject_user_id);
        $this->assertSame('locked@recovery.test', $row->subject_label);

        $this->assertSame(__('app.system_user_2fa_cleared'), session('flash')['message'] ?? null);

        Notification::assertSentTo(
            User::find($target),
            AccountRecovery::class,
            static fn (AccountRecovery $n): bool => $n->kind === AccountRecovery::TWO_FACTOR
        );
    }

    /**
     * ⚠️ ANY ONE OF THE THREE IS ENOUGH TO CLEAR — a confirmed TOTP, a
     * recovery code, or a device still skipping the challenge. This test
     * pins the other side: none of the three present is the only case
     * refused.
     */
    public function test_clearing_a_second_factor_with_nothing_to_clear_is_refused(): void
    {
        Notification::fake();

        $target = $this->makeUser('clean@recovery.test');

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'two-factor'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_2fa_nothing'), session('flash')['message'] ?? null);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::USER_TWO_FACTOR_CLEARED]);
        Notification::assertNothingSent();
    }

    /**
     * ⚠️ AN EMPTY ROW IS STILL NOTHING. `two_factor_settings` gains a row the
     * moment somebody opens the security screen and turns something on and off
     * again, so "the row exists" must not be read as "there is a factor here" —
     * every column is null and `email_enabled` is false, and the page has to
     * say so. This is also what pins the DATABASE's answers being read as
     * booleans rather than as the non-empty strings a driver can hand back.
     */
    public function test_an_empty_two_factor_row_is_nothing_to_clear(): void
    {
        Notification::fake();

        $target = $this->makeUser('emptyrow@recovery.test');

        DB::table('two_factor_settings')->insert([
            'user_id' => $target,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        $this->assertNotContains('two-factor', array_column($person['recovery']['verbs'], 'key'));

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'two-factor'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_2fa_nothing'), session('flash')['message'] ?? null);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::USER_TWO_FACTOR_CLEARED]);
        Notification::assertNothingSent();
    }

    /**
     * ⚠️ A LAPSED TRUST DOES NOT COUNT. A device row whose `trusted_until` is
     * already in the past is not a hole to close, so it must not be read as
     * "something to clear" by itself — the same predicate `KnownDevices::
     * trusts()` checks at sign-in.
     */
    public function test_a_device_no_longer_trusted_is_not_something_to_clear(): void
    {
        $target = $this->makeUser('stale-device@recovery.test');

        DB::table('known_devices')->insert([
            'user_id' => $target,
            'token_hash' => str_repeat('c', 64),
            'trusted_until' => now()->subDay(),
            'last_seen_at' => now()->subDays(2),
            'created_at' => now()->subDays(2),
            'updated_at' => now()->subDays(2),
        ]);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'two-factor'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_2fa_nothing'), session('flash')['message'] ?? null);
        // ⚠️ AND THE ROW SURVIVES. A refusal is not an act, so nothing here
        // deletes it either.
        $this->assertDatabaseHas('known_devices', ['user_id' => $target]);
    }

    /**
     * ⚠️ THE FACTOR THE PAGE COULD NOT SEE. `TwoFactorService::isRequiredFor()`
     * is `totpReady() || email_enabled`, so an account with nothing but mailed
     * codes IS challenged on every sign-in — and both the button and the press
     * read only the TOTP columns, so the page told an operator holding exactly
     * that ticket there was "no second factor to clear".
     */
    public function test_mailed_codes_alone_are_offered_and_cleared(): void
    {
        Notification::fake();

        $target = $this->makeUser('mailedcodes@recovery.test');

        DB::table('two_factor_settings')->insert([
            'user_id' => $target,
            'email_enabled' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->assertTrue(
            app(TwoFactorService::class)->isRequiredFor($target),
            'the fixture must be an account sign-in really does challenge'
        );

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        $this->assertContains('two-factor', array_column($person['recovery']['verbs'], 'key'));

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'two-factor'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_2fa_cleared'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('two_factor_settings', ['user_id' => $target, 'email_enabled' => false]);
        $this->assertFalse(app(TwoFactorService::class)->isRequiredFor($target));
    }

    /**
     * ⚠️ THE SUITE USED TO SHORT-CIRCUIT PAST THIS ONE. Every fixture set
     * `totp_confirmed_at` as well, so the first term of the predicate answered
     * before the device was ever looked at and the trusted-device branch was
     * never actually executed. A live trust IS the hole this verb closes:
     * whoever holds that cookie skips the challenge entirely.
     */
    public function test_a_live_trusted_device_alone_is_something_to_clear(): void
    {
        Notification::fake();

        $target = $this->makeUser('trusted-only@recovery.test');

        DB::table('known_devices')->insert([
            'user_id' => $target,
            'token_hash' => str_repeat('d', 64),
            'trusted_until' => now()->addDays(30),
            'last_seen_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        $this->assertContains('two-factor', array_column($person['recovery']['verbs'], 'key'));

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'two-factor'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_2fa_cleared'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('known_devices', ['user_id' => $target, 'trusted_until' => null]);
        $this->assertSame(1, $this->auditDetails(SystemAudit::USER_TWO_FACTOR_CLEARED)['devices_untrusted'] ?? null);
        $this->assertFalse(app(TwoFactorService::class)->isRequiredFor($target));
    }

    /** Codes left in the row are a way in, with or without an app to generate them. */
    public function test_remaining_recovery_codes_alone_are_something_to_clear(): void
    {
        Notification::fake();

        $target = $this->makeUser('codes-only@recovery.test');

        DB::table('two_factor_settings')->insert([
            'user_id' => $target,
            'recovery_codes' => json_encode(['one', 'two', 'three']),
            'recovery_codes_generated_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        $this->assertContains('two-factor', array_column($person['recovery']['verbs'], 'key'));

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'two-factor'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_2fa_cleared'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('two_factor_settings', ['user_id' => $target, 'recovery_codes' => null]);
        $this->assertSame(3, $this->auditDetails(SystemAudit::USER_TWO_FACTOR_CLEARED)['recovery_codes'] ?? null);
    }

    /**
     * ⚠️ AN ABANDONED ENROLMENT IS NOT NOTHING. `totp_secret` is written when
     * the QR code is drawn and `totp_confirmed_at` only once a code it
     * generated has been typed — so a secret with no confirmation is ciphertext
     * sitting in the row that the page reported as "no second factor to clear",
     * leaving nothing on this screen able to take it away.
     */
    public function test_an_unconfirmed_totp_secret_alone_is_something_to_clear(): void
    {
        Notification::fake();

        $target = $this->makeUser('halfway@recovery.test');

        DB::table('two_factor_settings')->insert([
            'user_id' => $target,
            'totp_secret' => 'encrypted-but-never-confirmed',
            'totp_confirmed_at' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        $this->assertContains('two-factor', array_column($person['recovery']['verbs'], 'key'));

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'two-factor'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_2fa_cleared'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('two_factor_settings', ['user_id' => $target, 'totp_secret' => null]);

        // The enrolment was never finished, so the entry says so.
        $this->assertFalse($this->auditDetails(SystemAudit::USER_TWO_FACTOR_CLEARED)['totp_confirmed'] ?? null);
    }

    /**
     * ⚠️ COUNTS AND BOOLEANS, NEVER MATERIAL. `system_audit` is a table nothing
     * purges, so a secret, a code hash or a device token copied into it is
     * permanent — the rule `SystemAudit`'s own docblock states. What the entry
     * owes its reader is WHAT was taken away, because the same sentence
     * otherwise covers an authenticator app, a mailed code and a browser
     * somebody else was holding.
     */
    public function test_the_two_factor_entry_records_what_went_and_no_credential(): void
    {
        Notification::fake();

        $target = $this->makeUser('audited@recovery.test');

        DB::table('two_factor_settings')->insert([
            'user_id' => $target,
            'totp_secret' => 'encrypted-secret-material',
            'totp_confirmed_at' => now(),
            'email_enabled' => true,
            'recovery_codes' => json_encode(['one', 'two', 'three', 'four']),
            'recovery_codes_generated_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('two_factor_codes')->insert([
            'user_id' => $target,
            'code_hash' => str_repeat('e', 64),
            'expires_at' => now()->addMinutes(10),
            'created_at' => now(),
        ]);
        DB::table('known_devices')->insert([
            'user_id' => $target,
            'token_hash' => str_repeat('f', 64),
            'trusted_until' => now()->addDays(30),
            'last_seen_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'two-factor'])
            ->assertRedirect();

        $details = $this->auditDetails(SystemAudit::USER_TWO_FACTOR_CLEARED);

        // ⚠️ SORTED, BECAUSE `details` IS `jsonb` AND jsonb DOES NOT KEEP KEY
        // ORDER — it stores them by length and then bytewise, so asserting the
        // order they were written in would pin Postgres's storage rather than
        // this controller. The SET is the claim: these five and nothing else.
        $keys = array_keys($details);
        sort($keys);

        $this->assertSame(
            ['codes_deleted', 'devices_untrusted', 'email_codes', 'recovery_codes', 'totp_confirmed'],
            $keys
        );
        $this->assertTrue($details['totp_confirmed']);
        $this->assertTrue($details['email_codes']);
        $this->assertSame(4, $details['recovery_codes']);
        $this->assertSame(1, $details['devices_untrusted']);
        $this->assertSame(1, $details['codes_deleted']);

        $written = (string) DB::table('system_audit')
            ->where('action', SystemAudit::USER_TWO_FACTOR_CLEARED)->value('details');

        foreach (['encrypted-secret-material', str_repeat('e', 64), str_repeat('f', 64)] as $material) {
            $this->assertStringNotContainsString($material, $written);
        }
    }

    // ------------------------------------------------------------ passkeys

    public function test_clearing_passkeys_succeeds_is_audited_and_mailed(): void
    {
        Notification::fake();

        $target = $this->makeUser('haspasskeys@recovery.test');

        DB::table('passkeys')->insert([
            [
                'user_id' => $target, 'credential_id' => 'cred-one',
                'source' => json_encode(['type' => 'public-key', 'counter' => 1]),
                'name' => 'Laptop', 'created_at' => now(), 'updated_at' => now(),
            ],
            [
                'user_id' => $target, 'credential_id' => 'cred-two',
                'source' => json_encode(['type' => 'public-key', 'counter' => 1]),
                'name' => 'Phone', 'created_at' => now(), 'updated_at' => now(),
            ],
        ]);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'passkeys'])
            ->assertRedirect();

        $this->assertDatabaseMissing('passkeys', ['user_id' => $target]);

        $row = DB::table('system_audit')->where('action', SystemAudit::USER_PASSKEYS_CLEARED)->first();
        $this->assertNotNull($row, 'the clear was not recorded');
        $this->assertSame($target, (int) $row->subject_user_id);
        $this->assertSame(2, json_decode((string) $row->details, true)['removed'] ?? null);

        $this->assertSame(__('app.system_user_passkeys_cleared'), session('flash')['message'] ?? null);

        Notification::assertSentTo(
            User::find($target),
            AccountRecovery::class,
            static fn (AccountRecovery $n): bool => $n->kind === AccountRecovery::PASSKEYS
        );
    }

    public function test_clearing_passkeys_with_none_is_refused(): void
    {
        Notification::fake();

        $target = $this->makeUser('nopasskeys@recovery.test');

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'passkeys'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_passkeys_nothing'), session('flash')['message'] ?? null);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::USER_PASSKEYS_CLEARED]);
        Notification::assertNothingSent();
    }

    // ------------------------------------------------------------ sessions

    public function test_revoking_sessions_succeeds_is_audited_and_mailed(): void
    {
        Notification::fake();
        config(['session.driver' => 'database']);

        $target = $this->makeUser('hassessions@recovery.test');

        DB::table('sessions')->insert([
            ['id' => 'sess-a', 'user_id' => $target, 'payload' => 'x', 'last_activity' => now()->getTimestamp()],
            ['id' => 'sess-b', 'user_id' => $target, 'payload' => 'x', 'last_activity' => now()->getTimestamp()],
        ]);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'sessions'])
            ->assertRedirect();

        $this->assertDatabaseMissing('sessions', ['user_id' => $target]);

        $row = DB::table('system_audit')->where('action', SystemAudit::USER_SESSIONS_REVOKED)->first();
        $this->assertNotNull($row, 'the revoke was not recorded');
        $this->assertSame($target, (int) $row->subject_user_id);
        $this->assertSame(2, json_decode((string) $row->details, true)['ended'] ?? null);

        $this->assertSame(__('app.system_user_sessions_revoked'), session('flash')['message'] ?? null);

        Notification::assertSentTo(
            User::find($target),
            AccountRecovery::class,
            static fn (AccountRecovery $n): bool => $n->kind === AccountRecovery::SESSIONS
        );
    }

    /**
     * ⚠️ THE SUITE'S OWN DEFAULT IS `array` — see phpunit.xml — which is
     * exactly such a driver: sessions are genuinely UNTRACKED without the
     * config change the test above makes, the other half of the guard
     * `AccountRecord::signin()` states for the same reason.
     */
    public function test_revoking_sessions_with_nothing_tracked_is_refused(): void
    {
        Notification::fake();

        $this->assertNotSame('database', config('session.driver'));

        $target = $this->makeUser('nosession@recovery.test');

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'sessions'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_sessions_nothing'), session('flash')['message'] ?? null);
        // ⚠️ AND NOTHING IS RECORDED, which is the half its two sibling
        // refusals already carried and this one did not. `SystemAudit`'s
        // docblock states the rule: a refusal is not an act.
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::USER_SESSIONS_REVOKED]);
        Notification::assertNothingSent();
    }

    // -------------------------------------------------------- superadmin

    /**
     * ⚠️ NO MAIL — see `AccountRecovery`'s own docblock for why.
     *
     * ⚠️ AND THE ADDRESS IS TYPED. This is the largest privilege escalation in
     * the product and it cost two clicks, while DELETING an account has always
     * asked for the address back. The three tests below hold the other side.
     */
    public function test_granting_superadmin_succeeds_and_is_audited_with_no_mail(): void
    {
        Notification::fake();

        $target = $this->makeUser('promote@recovery.test');

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', [
                'verb' => 'superadmin-grant',
                'email' => 'promote@recovery.test',
            ])
            ->assertRedirect();

        $this->assertDatabaseHas('users', ['id' => $target, 'is_superadmin' => true]);

        $row = DB::table('system_audit')->where('action', SystemAudit::SUPERADMIN_GRANTED)->first();
        $this->assertNotNull($row, 'the grant was not recorded');
        $this->assertSame($target, (int) $row->subject_user_id);

        $this->assertSame(__('app.system_user_superadmin_granted'), session('flash')['message'] ?? null);

        Notification::assertNothingSent();
    }

    public function test_revoking_superadmin_succeeds_and_is_audited_with_no_mail(): void
    {
        Notification::fake();

        // Two superadmins besides root's own gate is not what is under test
        // here — root plus this one is already enough for the count
        // `flipSuperadmin()` reads to allow it.
        $target = $this->makeUser('demote@recovery.test', superadmin: true);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'superadmin-revoke'])
            ->assertRedirect();

        $this->assertDatabaseHas('users', ['id' => $target, 'is_superadmin' => false]);

        $row = DB::table('system_audit')->where('action', SystemAudit::SUPERADMIN_REVOKED)->first();
        $this->assertNotNull($row, 'the revoke was not recorded');

        $this->assertSame(__('app.system_user_superadmin_revoked'), session('flash')['message'] ?? null);

        Notification::assertNothingSent();
    }

    /**
     * Already in the state asked for is a refusal, not a no-op success — and
     * it is now read off the affected-row count of the one conditional
     * statement rather than from a `SELECT` taken before it.
     *
     * ⚠️ THE ADDRESS IS TYPED CORRECTLY HERE ON PURPOSE, so what this pins is
     * the state and not the typing. Post it wrong and the mismatch answers
     * first — which is the order {@see test_granting_superadmin_is_refused_on_a_mistyped_address()}
     * holds.
     */
    public function test_granting_an_already_superadmin_account_is_refused(): void
    {
        $target = $this->makeUser('already@recovery.test', superadmin: true);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', [
                'verb' => 'superadmin-grant',
                'email' => 'already@recovery.test',
            ])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_recovery_unknown'), session('flash')['message'] ?? null);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::SUPERADMIN_GRANTED]);
    }

    /**
     * ⚠️ CHECKED BEFORE THE WRITE, AND AGAINST THE ADDRESS THE DATABASE HOLDS
     * — never against anything the dialog carried. The button sits in a list of
     * verbs and the dialog is opened by whichever one was pressed; two clicks
     * one row out would otherwise hand somebody every workspace in the product.
     */
    public function test_granting_superadmin_is_refused_on_a_mistyped_address(): void
    {
        $target = $this->makeUser('careful@recovery.test');

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', [
                'verb' => 'superadmin-grant',
                'email' => 'somebody-else@recovery.test',
            ])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_delete_mismatch'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('users', ['id' => $target, 'is_superadmin' => false]);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::SUPERADMIN_GRANTED]);
    }

    /**
     * An empty field is a mismatch, not a confirmation nobody had to give —
     * and so is a field that is not a string at all, for the reason the array
     * `verb` test below states: a cast there would be a 500 rather than a no.
     */
    public function test_granting_superadmin_is_refused_with_no_address_at_all(): void
    {
        $target = $this->makeUser('unconfirmed@recovery.test');

        foreach (['', ['unconfirmed@recovery.test']] as $sent) {
            $this->actingAs(User::find($this->root))
                ->post('/system/users/' . $target . '/recovery', [
                    'verb' => 'superadmin-grant',
                    'email' => $sent,
                ])
                ->assertRedirect();

            $this->assertSame(__('app.system_user_delete_mismatch'), session('flash')['message'] ?? null);
            $this->assertDatabaseHas('users', ['id' => $target, 'is_superadmin' => false]);
        }
    }

    /**
     * ⚠️ AND THE REVOKE ASKS FOR NOTHING TYPED. Taking the flag away is the
     * safe direction: the worst a mistake there costs is a grant somebody
     * repeats. Making both sides demand typing would be a habit rather than a
     * confirmation.
     */
    public function test_revoking_superadmin_needs_no_typed_address(): void
    {
        $target = $this->makeUser('demote-plain@recovery.test', superadmin: true);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'superadmin-revoke'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_superadmin_revoked'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('users', ['id' => $target, 'is_superadmin' => false]);
    }

    /**
     * ⚠️ THE ONLY WAY TO SEE THIS FIRE OVER HTTP. The acting superadmin is
     * themselves always counted among "every current superadmin" — the gate
     * that let them in requires it — so the sole account this refusal could
     * ever be ABOUT is the acting superadmin's own, which `refusalFor()`
     * already blocks before this is ever reached. Root's own flag is flipped
     * away through another channel here, after `actingAs()` has already
     * resolved the request's user for this test — `Auth::user()` answers from
     * that resolved object for the rest of the test, exactly as a request
     * would if somebody else revoked the acting session's flag a moment
     * after it signed in — leaving `$target` as the one and only superadmin
     * `flipSuperadmin()` counts fresh from the database.
     */
    public function test_revoking_the_last_superadmin_is_refused(): void
    {
        $target = $this->makeUser('lonely@recovery.test', superadmin: true);

        $this->actingAs(User::find($this->root));

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', $this->root)->update(['is_superadmin' => false]);

        $this->post('/system/users/' . $target . '/recovery', ['verb' => 'superadmin-revoke'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_superadmin_last'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('users', ['id' => $target, 'is_superadmin' => true]);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::SUPERADMIN_REVOKED]);
    }

    // ------------------------------------------ the invariant, under two hands

    /**
     * How many superadmins the database actually holds right now.
     *
     * ⚠️ READ OVER `pgsql_reporting`, WHICH IS THE ONLY HONEST WAY TO ASK IT
     * HERE. `Auth::user()` in these tests is an in-memory model whose
     * `is_superadmin` may be a state the row has not been in for several
     * lines — see `test_revoking_the_last_superadmin_is_refused()` — and the
     * whole claim under test is about rows, not about the object the request
     * happens to be holding.
     *
     * @return int
     */
    private function superadminCount(): int
    {
        return (int) DB::connection('pgsql_reporting')
            ->table('users')->where('is_superadmin', true)->count();
    }

    /**
     * The invariant itself: two superadmins, two revokes, one left standing.
     *
     * ⚠️ THIS IS THE SEQUENTIAL HALF AND IT DOES NOT PROVE SERIALISATION. The
     * second revoke is issued only after the first has COMMITTED, so it would
     * pass against the unlocked check-then-act this replaced too — the race
     * that emptied the product of superadmins needed two revokes IN FLIGHT at
     * once, and this test never has two. What it pins is the decision itself:
     * the floor is one, the refusal is `system_user_superadmin_last`, and the
     * account that was refused still holds the flag afterwards.
     * `test_a_revoke_waits_for_a_lock_another_session_already_holds()` and its
     * twin for the console command are what hold the concurrent half.
     *
     * ⚠️ ROOT'S OWN FLAG IS CLEARED SO THAT THERE ARE EXACTLY TWO. The acting
     * superadmin is always counted among the superadmins, and this page refuses
     * every verb against your own account, so root can neither be one of the
     * two nor be revoked. The trick is
     * `test_revoking_the_last_superadmin_is_refused()`'s, word for word: flip
     * the row after `actingAs()` has resolved the request's user, which is
     * exactly what a real session that was demoted a moment after signing in
     * looks like.
     */
    public function test_two_revokes_of_two_superadmins_leave_one_standing(): void
    {
        $first = $this->makeUser('first@recovery.test', superadmin: true);
        $second = $this->makeUser('second@recovery.test', superadmin: true);

        $this->actingAs(User::find($this->root));

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', $this->root)->update(['is_superadmin' => false]);

        $this->assertSame(2, $this->superadminCount(), 'the fixture did not leave exactly two');

        $this->post('/system/users/' . $first . '/recovery', ['verb' => 'superadmin-revoke'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_superadmin_revoked'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('users', ['id' => $first, 'is_superadmin' => false]);
        $this->assertSame(1, $this->superadminCount());

        $this->post('/system/users/' . $second . '/recovery', ['verb' => 'superadmin-revoke'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_superadmin_last'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('users', ['id' => $second, 'is_superadmin' => true]);

        // The claim, stated as the claim: never zero.
        $this->assertGreaterThanOrEqual(1, $this->superadminCount(),
            'the product was left with no superadmin, and /system with nobody who can open it');

        // One act, one line. The refused revoke recorded nothing.
        $this->assertSame(1, DB::table('system_audit')
            ->where('action', SystemAudit::SUPERADMIN_REVOKED)->count());
    }

    /**
     * Hold ONE account's row in a session of our own, and run `$body`.
     *
     * ⚠️ THE ROW IS SOMEBODY ELSE'S, AND THAT IS THE ENTIRE DESIGN OF THESE
     * TESTS. Locking the row the revoke is AIMED at proves nothing: the
     * `UPDATE` has always had to take that row, so it blocked under the broken
     * guard too and a test built that way passes against the very bug it claims
     * to catch — which is how the first draft of this helper was written and
     * why this paragraph exists. The race that emptied the product of
     * superadmins was two revokes aimed at two DIFFERENT accounts: they shared
     * no row, the `count(*)` scalar subquery inside the `UPDATE` took no locks,
     * so they contended on NOTHING, both counted two, and both wrote. What
     * distinguishes the fix is that the decision is now taken with
     * `select .. for update` over EVERY superadmin row — so a revoke of one
     * account must wait on a session holding another's.
     *
     * ⚠️ THIS IS AS CLOSE TO A RACE AS ONE PHP PROCESS GETS, AND CLOSER THAN IT
     * SOUNDS. PHP here is single-threaded: nothing can be driven WHILE the code
     * under test waits, because the wait is this process blocking. So the rival
     * takes its row and never lets go, and the writer is given a `lock_timeout`
     * — which turns "would have waited" into an error that can be caught and
     * named. A revoke that comes back at all, instead of dying on 55P03, is one
     * that never looked at the other superadmin.
     *
     * ⚠️ THE RIVAL IS A CLONE OF `pgsql_provisioning`, NOT THAT CONNECTION. A
     * second Laravel connection name is a second PDO handle and therefore a
     * second PostgreSQL session; reusing the name would hand the code under
     * test the very transaction holding the lock, and it would sail through.
     *
     * ⚠️ AND IT IS TORN DOWN IN A `finally`, ALWAYS. A transaction left open on
     * row locks would block the next test's `TRUNCATE` — see `Tests\TestCase`,
     * which cleans by truncation because RLS filters `DELETE` — and HANG the
     * suite rather than fail it. `TestCase::resetConnections()` purges three
     * names it knows by hand and not this one, so it is purged here.
     *
     * @param int $userId The account whose row the other session holds.
     * @param callable(): void $body
     * @return void
     */
    private function whileAnotherSessionHoldsTheRowOf(int $userId, callable $body): void
    {
        config(['database.connections.pgsql_rival' => config('database.connections.pgsql_provisioning')]);

        $rival = DB::connection('pgsql_rival');
        $writer = DB::connection('pgsql_provisioning');

        $rival->beginTransaction();

        try {
            $rival->select('select id from users where id = ? for update', [$userId]);

            $writer->statement("set lock_timeout = '750ms'");

            $body();
        } finally {
            try {
                $writer->statement('set lock_timeout = 0');
            } catch (QueryException) {
                // The connection may already be gone; the next test purges it.
            }

            $rival->rollBack();
            DB::purge('pgsql_rival');
        }
    }

    /**
     * Assert `$body` died waiting for a row lock, and say what it means if not.
     *
     * @param callable(): void $body
     * @return void
     */
    private function assertWaitedForTheLock(callable $body): void
    {
        try {
            $body();
        } catch (QueryException $e) {
            $this->assertStringContainsString('55P03', $e->getMessage() . '|' . $e->getCode(),
                'it failed, but not on the lock: ' . $e->getMessage());

            return;
        }

        $this->fail('the revoke never looked at the other superadmin\'s row: it decided from an '
            . 'unlocked count and wrote, which is exactly how two concurrent revokes leave the '
            . 'product with ZERO superadmins and /system open to nobody');
    }

    /**
     * ⚠️ REVOKING ONE SUPERADMIN WAITS ON A SESSION HOLDING ANOTHER'S ROW, and
     * that is the claim the sequential test above cannot make. Two revokes
     * aimed at two DIFFERENT accounts share no row, so under the guard this
     * replaced — `and (select count(*) from users where is_superadmin) > 1`
     * inside the `UPDATE`, a scalar subquery that takes no locks at all — they
     * contended on nothing: both counted two superadmins, both wrote, and the
     * deployment was left with ZERO. `/system` then opens for nobody and the
     * only way back is `php artisan piju:superadmin grant` from a shell on the
     * production host.
     */
    public function test_a_revoke_waits_on_a_session_holding_another_superadmins_row(): void
    {
        $target = $this->makeUser('contended@recovery.test', superadmin: true);
        $spare = $this->makeUser('spare@recovery.test', superadmin: true);

        $this->actingAs(User::find($this->root));

        $this->withoutExceptionHandling();

        $this->whileAnotherSessionHoldsTheRowOf($spare, function () use ($target): void {
            $this->assertWaitedForTheLock(function () use ($target): void {
                $this->post('/system/users/' . $target . '/recovery', ['verb' => 'superadmin-revoke']);
            });
        });

        // Nothing moved, and nothing was claimed to have moved.
        $this->assertDatabaseHas('users', ['id' => $target, 'is_superadmin' => true]);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::SUPERADMIN_REVOKED]);
    }

    /**
     * ⚠️ AND THE CONSOLE COMMAND WAITS ON THE SAME LOCK, WHICH IS THE HALF OF
     * THE INVARIANT NEITHER FILE CAN HOLD ALONE. `piju:superadmin revoke` and
     * `/system/users/{user}` are the only two writers of `users.is_superadmin`
     * in the product, and the guard is worth nothing unless a shell and a
     * browser serialise against EACH OTHER. Both now take
     * `select id from users where is_superadmin = true order by id for update`
     * over `pgsql_provisioning` before deciding anything, so a command aimed at
     * one superadmin must stop at a session holding another's row.
     *
     * ⚠️ TESTED HERE RATHER THAN IN `SuperadminCommandTest` ON PURPOSE. What is
     * under test is the PAIR — that the two call sites take one lock, over one
     * connection, in one order — and splitting the halves across two files is
     * how they drift apart without either file's suite noticing.
     */
    public function test_the_console_revoke_waits_on_the_very_same_lock(): void
    {
        $target = $this->makeUser('contended-cli@recovery.test', superadmin: true);
        $spare = $this->makeUser('spare-cli@recovery.test', superadmin: true);

        $this->whileAnotherSessionHoldsTheRowOf($spare, function (): void {
            $this->assertWaitedForTheLock(function (): void {
                Artisan::call('piju:superadmin', [
                    'action' => 'revoke',
                    'email' => 'contended-cli@recovery.test',
                ]);
            });
        });

        $this->assertDatabaseHas('users', ['id' => $target, 'is_superadmin' => true]);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::SUPERADMIN_REVOKED]);
    }

    /**
     * ⚠️ AND A GRANT IS NOT MADE TO WAIT, WHICH IS ALSO A CLAIM AND NOT AN
     * OMISSION. A grant only ever RAISES the number of superadmins, so it
     * cannot violate the invariant, has no floor to fall through, and takes no
     * lock — parking every grant behind every revoke would buy nothing. This is
     * the test that fails if somebody later "makes the two symmetric": the
     * rival is holding a superadmin's row throughout, and the grant sails past
     * it.
     */
    public function test_a_grant_takes_no_lock_and_is_never_made_to_wait(): void
    {
        $target = $this->makeUser('promote-unblocked@recovery.test');
        $spare = $this->makeUser('spare-grant@recovery.test', superadmin: true);

        $this->actingAs(User::find($this->root));

        $this->whileAnotherSessionHoldsTheRowOf($spare, function () use ($target): void {
            $this->post('/system/users/' . $target . '/recovery', [
                'verb' => 'superadmin-grant',
                'email' => 'promote-unblocked@recovery.test',
            ])->assertRedirect();
        });

        $this->assertSame(__('app.system_user_superadmin_granted'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('users', ['id' => $target, 'is_superadmin' => true]);
    }

    // --------------------------------------------------- refusals, shared

    /**
     * ⚠️ EVERY ONE OF THE SIX, NOT JUST THE DESTRUCTIVE-LOOKING ONES.
     * `recovery()`'s own docblock states why `$destructive` is `true`
     * unconditionally: clearing your own second factor from this page skips
     * the reauthentication `/account/security` demands first. `password-reset`
     * is in the list for the same reason wearing a different hat — a hijacked
     * superadmin session could post its own account a reset link and set the
     * password from the mailbox it is already reading.
     */
    public function test_none_of_the_six_verbs_apply_to_your_own_account(): void
    {
        Notification::fake();

        $verbs = ['password-reset', 'two-factor', 'passkeys', 'sessions', 'superadmin-grant', 'superadmin-revoke'];

        foreach ($verbs as $verb) {
            $this->actingAs(User::find($this->root))
                ->post('/system/users/' . $this->root . '/recovery', ['verb' => $verb])
                ->assertRedirect();

            $this->assertSame(
                __('app.system_user_not_yourself'),
                session('flash')['message'] ?? null,
                "verb under test: {$verb}"
            );
        }

        $this->assertDatabaseMissing('system_audit', ['subject_user_id' => $this->root]);
        $this->assertDatabaseMissing('password_reset_tokens', ['email' => 'root@recovery.test']);
        Notification::assertNothingSent();
    }

    public function test_an_unknown_verb_is_refused(): void
    {
        $target = $this->makeUser('anyone@recovery.test');

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'reboot-the-mainframe'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_recovery_unknown'), session('flash')['message'] ?? null);
    }

    /** The route sits in the section's own gate, like every other one there. */
    public function test_a_non_superadmin_gets_the_sections_gate(): void
    {
        $plain = $this->makeUser('plainviewer@recovery.test');
        $target = $this->makeUser('someone@recovery.test');

        $this->actingAs(User::find($plain))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'passkeys'])
            ->assertStatus(403);
    }

    // ---------------------------------------------------------- person()

    /** Nothing to clear, and not a superadmin: only the grant is offered. */
    public function test_person_offers_the_link_and_the_grant_when_theres_nothing_else(): void
    {
        $target = $this->makeUser('plain@recovery.test');

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        // ⚠️ THE RESET LINK IS OFFERED AGAINST AN ACCOUNT WITH NOTHING TO
        // CLEAR, which is the whole of its case: there is no second factor, no
        // passkey and no session here, and somebody who has simply forgotten
        // their password is exactly who this page could not help before.
        $this->assertSame(
            ['password-reset', 'superadmin-grant'],
            array_column($person['recovery']['verbs'], 'key')
        );
        $this->assertNull($person['recovery']['blockedHint']);
    }

    /** Everything there is to clear, offered together, in the stated order. */
    public function test_person_offers_every_verb_theres_something_to_clear_for(): void
    {
        config(['session.driver' => 'database']);

        $target = $this->makeUser('everything@recovery.test');

        DB::table('two_factor_settings')->insert([
            'user_id' => $target, 'totp_confirmed_at' => now(),
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('passkeys')->insert([
            'user_id' => $target, 'credential_id' => 'cred-x',
            'source' => json_encode(['type' => 'public-key']),
            'name' => 'Laptop', 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('sessions')->insert([
            'id' => 'sess-x', 'user_id' => $target, 'payload' => 'x', 'last_activity' => now()->getTimestamp(),
        ]);

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        $this->assertSame(
            ['password-reset', 'two-factor', 'passkeys', 'sessions', 'superadmin-grant'],
            array_column($person['recovery']['verbs'], 'key')
        );
        $this->assertNull($person['recovery']['blockedHint']);
    }

    /** A superadmin who is not the last one offers a revoke, not a grant. */
    public function test_person_offers_revoke_for_an_ordinary_superadmin(): void
    {
        $target = $this->makeUser('spare-admin@recovery.test', superadmin: true);

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        $this->assertSame(
            ['password-reset', 'superadmin-revoke'],
            array_column($person['recovery']['verbs'], 'key')
        );
        $this->assertNull($person['recovery']['blockedHint']);
    }

    /** Your own account offers nothing at all, and says why. */
    public function test_person_offers_nothing_on_your_own_account(): void
    {
        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $this->root)->assertOk()
        );

        $this->assertSame([], $person['recovery']['verbs']);
        $this->assertSame(__('app.system_user_recovery_none'), $person['recovery']['blockedHint']);
    }

    /**
     * ⚠️ THE REVOKE IS OFFERED EVEN AGAINST THE LAST SUPERADMIN, AND THE PRESS
     * ANSWERS IT. The page used to run a `count(is_superadmin)` — a sequential
     * scan over an unindexed column, on every load of any superadmin's account
     * page — to hide a button whose server-side twin re-checks the same thing
     * anyway, now atomically. The count could go stale between the draw and the
     * press either way, and only one of the two places can act on it, so the
     * refusal lives where the write does. See
     * `test_revoking_the_last_superadmin_is_refused()` for how the fixture
     * manufactures that state over HTTP.
     */
    public function test_person_still_offers_the_revoke_against_the_last_superadmin(): void
    {
        $target = $this->makeUser('lonely-two@recovery.test', superadmin: true);

        $this->actingAs(User::find($this->root));

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', $this->root)->update(['is_superadmin' => false]);

        $person = $this->person($this->get('/system/users/' . $target)->assertOk());

        $this->assertSame(
            ['password-reset', 'superadmin-revoke'],
            array_column($person['recovery']['verbs'], 'key')
        );
        $this->assertNull($person['recovery']['blockedHint']);

        $this->post('/system/users/' . $target . '/recovery', ['verb' => 'superadmin-revoke'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_superadmin_last'), session('flash')['message'] ?? null);
        $this->assertDatabaseHas('users', ['id' => $target, 'is_superadmin' => true]);
    }

    /**
     * ⚠️ THE GRANT IS THE ONE VERB THAT DRAWS A TYPED FIELD, and the screen
     * decides that from this prop alone — `null` draws none. The contract is
     * checked here rather than only in the React tests because the sentence and
     * the address in it are the controller's to build.
     */
    public function test_only_the_grant_carries_a_typed_confirmation(): void
    {
        config(['session.driver' => 'database']);

        $target = $this->makeUser('typed@recovery.test');

        DB::table('two_factor_settings')->insert([
            'user_id' => $target, 'totp_secret' => 'x', 'totp_confirmed_at' => now(),
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('passkeys')->insert([
            'user_id' => $target, 'credential_id' => 'cred-typed',
            'source' => json_encode(['type' => 'public-key']),
            'name' => 'Laptop', 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('sessions')->insert([
            'id' => 'sess-typed', 'user_id' => $target, 'payload' => 'x',
            'last_activity' => now()->getTimestamp(),
        ]);

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        $typed = [];
        foreach ($person['recovery']['verbs'] as $verb) {
            $typed[(string) $verb['key']] = $verb['typedLabel'];
        }

        $this->assertSame([
            'password-reset' => null,
            'two-factor' => null,
            'passkeys' => null,
            'sessions' => null,
            'superadmin-grant' => __('app.system_user_superadmin_grant_confirm', ['email' => 'typed@recovery.test']),
        ], $typed);
    }

    /** And the revoke draws no field either — see the verb's own test above. */
    public function test_the_revoke_verb_carries_no_typed_confirmation(): void
    {
        $target = $this->makeUser('typed-admin@recovery.test', superadmin: true);

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        $this->assertSame(
            ['password-reset', 'superadmin-revoke'],
            array_column($person['recovery']['verbs'], 'key')
        );
        $this->assertNull($person['recovery']['verbs'][1]['typedLabel']);
    }

    // ------------------------------------------------- the body, and the id

    /**
     * ⚠️ THE REFUSAL HAS TO LAND SOMEWHERE THAT EXISTS. The account page posts
     * `return=person` so its refusals answer where they were pressed, and for
     * an id with no account behind it that redirect goes to a page which 404s
     * — a status that renders none of the flash, so the operator was told
     * nothing at all and the message aged out unread. It answers on the LIST,
     * the same place a completed deletion does and for the same reason.
     */
    public function test_a_verb_against_an_unknown_account_answers_on_the_list(): void
    {
        Notification::fake();

        $this->actingAs(User::find($this->root))
            ->post('/system/users/999999/recovery', ['verb' => 'two-factor', 'return' => 'person'])
            ->assertRedirect('/system/users');

        $this->assertSame(__('app.system_user_unknown'), session('flash')['message'] ?? null);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::USER_TWO_FACTOR_CLEARED]);
        Notification::assertNothingSent();
    }

    /**
     * ⚠️ A 500 IS NOT A REFUSAL. `verb[]=two-factor` hands `input()` an array,
     * and the `(string)` cast this used to open with raised an `ErrorException`
     * before the `match`'s default arm could say no — on the one route in this
     * section whose body is entirely attacker-controlled.
     */
    public function test_a_verb_posted_as_an_array_is_refused_rather_than_raised(): void
    {
        $target = $this->makeUser('arrayverb@recovery.test');

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => ['two-factor']])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_recovery_unknown'), session('flash')['message'] ?? null);
        $this->assertDatabaseMissing('system_audit', ['subject_user_id' => $target]);
    }

    // ---------------------------------------------------- the letter's language

    /**
     * ⚠️ IN THE RECIPIENT'S LANGUAGE, NEVER THE SUPERADMIN'S. The person being
     * written to is locked out of their account; the letter telling them why is
     * the one piece of this page they ever see.
     */
    public function test_the_letter_is_written_in_the_owners_own_language(): void
    {
        Notification::fake();

        // ⚠️ AND THE DEFAULT IS NOT THE ANSWER UNDER TEST. AGENTS.md's rule for
        // translation tests: a claim that passes when nothing resolved at all
        // proves nothing.
        $this->assertNotSame('it', (string) config('app.locale'));

        $target = $this->makeUser('parla@recovery.test', language: 'it');

        DB::table('passkeys')->insert([
            'user_id' => $target, 'credential_id' => 'cred-it',
            'source' => json_encode(['type' => 'public-key']),
            'name' => 'Laptop', 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'passkeys'])
            ->assertRedirect();

        Notification::assertSentTo(
            User::find($target),
            AccountRecovery::class,
            static fn (AccountRecovery $n): bool => $n->locale === 'it'
        );
    }

    /**
     * ⚠️ AND THE WORKSPACE'S LANGUAGE WHEN THEY HAVE CHOSEN NONE, which is what
     * reading `language_preference` raw threw away: it fell straight to
     * `config('app.locale')`, skipping the answer the profile tab's blank
     * option promises. {@see \App\Support\Locales::forPerson()}.
     *
     * ⚠️ AND THE SUPERADMIN IS IN NONE OF THE TARGET'S WORKSPACES, which is the
     * half this test used to arrange AROUND rather than assert. `settings` is
     * row-level-security protected and `Locales::forPerson()` reads it on the
     * REQUEST's connection, under the acting reader's `app.tenant_ids` — so
     * putting the superadmin in the workspace was the only way that fallback
     * could resolve, and every real support ticket is the other case: somebody
     * who runs the product and belongs to none of its customers. Answered that
     * way the letter went out in `config('app.locale')`, and nothing anywhere
     * said so — RLS returns zero rows, and zero rows is spelled exactly like
     * "this workspace has chosen nothing".
     *
     * {@see \App\Support\Locales::forPersonOverReporting()} crosses to
     * `pgsql_reporting`, the read-only role the rest of `/system` already uses,
     * and the membership assertion below is what keeps this test honest if
     * somebody later reaches for the request connection again.
     */
    public function test_the_letter_falls_back_to_the_workspaces_language(): void
    {
        Notification::fake();

        $this->assertNotSame('it', (string) config('app.locale'));

        $target = $this->makeUser('senza@recovery.test');

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('users')->where('id', $target)->value('language_preference'),
            'the fixture must be somebody who has chosen no language of their own'
        );

        $this->joinDefaultWorkspace($target);
        DefaultWorkspace::set($target, self::TENANT);

        $this->assertSame(
            0,
            DB::connection('pgsql_reporting')->table('tenant_users')
                ->where('user_id', $this->root)->count(),
            'the superadmin must be in no workspace at all, or this test proves the easy case'
        );

        DB::table('settings')->insert([
            'tenant_id' => self::TENANT,
            'setting_key' => Locales::SETTING,
            'setting_value' => 'it',
        ]);

        DB::table('passkeys')->insert([
            'user_id' => $target, 'credential_id' => 'cred-ws',
            'source' => json_encode(['type' => 'public-key']),
            'name' => 'Laptop', 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'passkeys'])
            ->assertRedirect();

        Notification::assertSentTo(
            User::find($target),
            AccountRecovery::class,
            static fn (AccountRecovery $n): bool => $n->locale === 'it'
        );
    }

    /**
     * ⚠️ AND NEVER THE SUPERADMIN'S OWN WORKSPACE, which is what "no default
     * workspace" used to resolve to. `DefaultWorkspace::for()` answers the
     * STORED choice and null for everybody who never made one — most accounts,
     * since nobody visits that setting until they are in a second workspace —
     * and `Locales::forPerson($preference, null)` then reads the workspace the
     * CONNECTION is sitting in. On this page that connection is sitting in a
     * workspace of the person pressing the button.
     *
     * So the recipient of a letter about THEIR account was told in a language
     * chosen by a stranger who runs the product: an Italian-speaking superadmin
     * clearing a passkey wrote Italian to somebody who has no connection to
     * Italian at all. The configured default is a worse answer than the
     * workspace's and a much better one than that.
     *
     * ⚠️ AND THE ASSERTION IS AGAINST `app.fallback_locale`, NEVER
     * `app.locale`. `Application::setLocale()` writes `config('app.locale')`,
     * so by the time `SetUserLocale` has run for the superadmin that key holds
     * the SUPERADMIN's language — asserting against it would compare the leak
     * with itself and pass on the broken code.
     * {@see \App\Support\Locales::forPeopleOverReporting()} floors on the one
     * key nothing in a request moves.
     */
    public function test_the_letter_never_borrows_the_superadmins_own_workspace_language(): void
    {
        Notification::fake();

        config(['app.fallback_locale' => 'en']);

        // The workspace is the SUPERADMIN's, and speaks Italian.
        $this->joinDefaultWorkspace($this->root, 'admin');

        DB::table('settings')->insert([
            'tenant_id' => self::TENANT,
            'setting_key' => Locales::SETTING,
            'setting_value' => 'it',
        ]);

        // The recipient is in no workspace and has chosen no language: there is
        // no answer for them anywhere but the installation's own.
        $target = $this->makeUser('nessuno@recovery.test');

        $this->assertNull(
            DefaultWorkspace::for($target),
            'the fixture must be somebody with no default workspace stored'
        );

        DB::table('passkeys')->insert([
            'user_id' => $target, 'credential_id' => 'cred-none',
            'source' => json_encode(['type' => 'public-key']),
            'name' => 'Laptop', 'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'passkeys'])
            ->assertRedirect();

        Notification::assertSentTo(
            User::find($target),
            AccountRecovery::class,
            static fn (AccountRecovery $n): bool => $n->locale === 'en'
        );

        Notification::assertSentTo(
            User::find($target),
            AccountRecovery::class,
            static fn (AccountRecovery $n): bool => $n->locale !== 'it'
        );
    }

    // ------------------------------------------------------- the reset link

    /**
     * ⚠️ THE CLAIM IS "A LETTER WENT, AND NOTHING ELSE HAPPENED". Every other
     * verb on this page is judged by what it took away; this one is judged by
     * what it left alone — the password stands, and what exists afterwards is
     * a token and a piece of mail. A verb that quietly reset the password
     * itself would pass a test that only looked for the flash.
     */
    public function test_sending_a_reset_link_succeeds_is_audited_and_mailed(): void
    {
        Notification::fake();

        $target = $this->makeUser('forgot@recovery.test');

        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', $target)->update(['password_hash' => 'the-hash-they-forgot']);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        $this->assertSame(
            __('app.system_user_password_reset_sent', ['email' => 'forgot@recovery.test']),
            session('flash')['message'] ?? null
        );

        $token = DB::table('password_reset_tokens')->where('email', 'forgot@recovery.test')->first();
        $this->assertNotNull($token, 'no reset token was created');

        // ⚠️ AND THE PASSWORD IS EXACTLY WHERE IT WAS. The letter offers a way
        // to set a new one; it does not set one, so an operator who pressed
        // this against the wrong row has not locked anybody out.
        $this->assertDatabaseHas('users', ['id' => $target, 'password_hash' => 'the-hash-they-forgot']);

        $row = DB::table('system_audit')->where('action', SystemAudit::USER_PASSWORD_RESET_SENT)->first();
        $this->assertNotNull($row, 'the send was not recorded');
        $this->assertSame($target, (int) $row->subject_user_id);
        $this->assertSame('forgot@recovery.test', $row->subject_label);

        Notification::assertSentTo(User::find($target), ResetPassword::class);
    }

    /**
     * ⚠️ THE ENTRY SAYS HOW LONG THE LINK LASTS AND NEVER WHAT IT IS. The token
     * in `password_reset_tokens` is hashed; the one in the letter is not, and
     * `system_audit` is a table nothing purges and a screen anybody in this
     * section can read. The window is the fact a later reader needs — whether
     * a link forwarded into a ticket is still worth anything.
     */
    public function test_the_reset_entry_records_the_window_and_no_credential(): void
    {
        Notification::fake();

        $target = $this->makeUser('recorded@recovery.test');

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        $this->assertSame(
            ['expires_minutes' => ResetPassword::linkMinutes()],
            $this->auditDetails(SystemAudit::USER_PASSWORD_RESET_SENT)
        );

        $stored = (string) DB::table('password_reset_tokens')
            ->where('email', 'recorded@recovery.test')->value('token');
        $details = (string) DB::table('system_audit')
            ->where('action', SystemAudit::USER_PASSWORD_RESET_SENT)->value('details');

        $this->assertNotSame('', $stored);
        $this->assertStringNotContainsString($stored, $details);
    }

    /**
     * ⚠️ IN THE OWNER'S LANGUAGE, like every other letter this page sends —
     * and this is the one the framework would have written in the SUPERADMIN's.
     * `Password::sendResetLink()` calls `sendPasswordResetNotification()` with
     * no locale at all, so the mail is built in whatever the request is set to;
     * the callback `sendPasswordReset()` passes exists for this alone.
     */
    public function test_the_reset_link_is_written_in_the_owners_own_language(): void
    {
        Notification::fake();

        $this->assertNotSame('it', (string) config('app.locale'));

        $target = $this->makeUser('scordata@recovery.test', language: 'it');

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        Notification::assertSentTo(
            User::find($target),
            ResetPassword::class,
            static fn (ResetPassword $n): bool => $n->locale === 'it'
        );
    }

    /**
     * ⚠️ THE BROKER'S OWN THROTTLE, SURFACED RATHER THAN SWALLOWED. A second
     * press inside the window creates no token and sends nothing, and the
     * framework says so by returning a status this page has to read — answered
     * as a success it would have told an operator a letter was on its way when
     * none was.
     */
    public function test_a_second_reset_link_within_the_window_is_refused(): void
    {
        Notification::fake();

        $target = $this->makeUser('twice@recovery.test');

        $this->actingAs(User::find($this->root));

        $this->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();
        $this->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        $this->assertSame(
            __('app.system_user_password_reset_throttled'),
            session('flash')['message'] ?? null
        );

        Notification::assertSentTimes(ResetPassword::class, 1);
        $this->assertSame(
            1,
            DB::table('system_audit')->where('action', SystemAudit::USER_PASSWORD_RESET_SENT)->count()
        );
    }

    /**
     * ⚠️ A LETTER THAT WAS NOT ACCEPTED TAKES ITS TOKEN WITH IT. The broker
     * writes the token BEFORE the callback sends, so a refusing transport would
     * otherwise leave a live reset link nobody was told about and a throttle
     * against pressing again — the operator reads "wait a minute" over a letter
     * that never existed. Nothing is recorded either: a refusal is not an act.
     */
    public function test_a_letter_that_could_not_be_sent_leaves_no_token_behind(): void
    {
        $target = $this->makeUser('deadmailbox@recovery.test');

        $this->mock(NotificationDispatcher::class, function ($mock): void {
            $mock->shouldReceive('send')->andThrow(new RuntimeException('the mailbox refused it'));
        });

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        $this->assertSame(
            __('app.system_user_password_reset_failed'),
            session('flash')['message'] ?? null
        );

        $this->assertDatabaseMissing('password_reset_tokens', ['email' => 'deadmailbox@recovery.test']);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::USER_PASSWORD_RESET_SENT]);
    }

    /**
     * ⚠️ THE LETTER SAYS STAFF ASKED FOR IT, and the self-service one must not.
     * `ResetPassword` carries both: the public form's copy ends "if it was not
     * you, nothing has happened — you can ignore this", which is the wrong
     * instruction for a link the reader did not ask for and somebody with
     * `/system` did. Ignoring it is precisely what a person being talked into a
     * takeover would do.
     */
    public function test_the_letter_says_a_superadmin_asked_for_it(): void
    {
        Notification::fake();

        $target = $this->makeUser('told@recovery.test');

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        Notification::assertSentTo(
            User::find($target),
            ResetPassword::class,
            static fn (ResetPassword $n): bool => $n->bySupport === true
        );

        // ⚠️ AND THE PUBLIC DOOR IS UNTOUCHED. The same class, the same route
        // into it, and a reader who asked for their own link must still be told
        // they may ignore it.
        //
        // ⚠️ ASKED OF A SECOND ACCOUNT, because the broker's throttle is per
        // address: the press above minted a token for the first one seconds
        // ago, so `/forgot-password` would answer `RESET_THROTTLED` for it and
        // send nothing — a green assertion over a letter that never left.
        // ⚠️ AND SIGNED OUT FIRST: `/forgot-password` is behind `guest`, so the
        // superadmin session left over from the press above would be redirected
        // away from it and nothing would be sent at all.
        $themselves = $this->makeUser('asked@recovery.test');

        Auth::logout();

        $this->post('/forgot-password', ['email' => 'asked@recovery.test'])
            ->assertRedirect();

        Notification::assertSentTo(
            User::find($themselves),
            ResetPassword::class,
            static fn (ResetPassword $n): bool => $n->bySupport === false
        );
    }

    /**
     * ⚠️ A BUDGET PER OPERATOR, BECAUSE THE BROKER'S THROTTLE IS PER TARGET.
     * `recentlyCreatedToken()` says nothing about one session mailing every
     * account in the product once — a single loop over `/system/users`, handing
     * out a live one-hour token for every customer, which is what a stolen
     * superadmin session would do first.
     *
     * ⚠️ THE BUDGET IS SPENT HERE RATHER THAN EARNED, on purpose: twenty real
     * sends would be twenty trips through `PasswordBroker`, whose `Timebox`
     * floors each one at 200ms whatever happens.
     */
    public function test_an_operator_may_not_send_more_links_than_their_hourly_budget(): void
    {
        Notification::fake();

        $target = $this->makeUser('flood@recovery.test');

        for ($sent = 0; $sent < 20; $sent++) {
            RateLimiter::hit('system-reset-link|' . $this->root, 3600);
        }

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        $this->assertStringStartsWith(
            'That is a lot of reset links',
            (string) (session('flash')['message'] ?? '')
        );

        $this->assertDatabaseMissing('password_reset_tokens', ['email' => 'flood@recovery.test']);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::USER_PASSWORD_RESET_SENT]);
        Notification::assertNothingSent();
    }

    /**
     * ⚠️ AND A REFUSAL COSTS NOTHING. The budget caps LETTERS; an operator told
     * to wait a minute by the broker's own throttle, or refused over a
     * suspended account, must not also have spent an hour's worth of it.
     */
    public function test_a_refused_press_does_not_spend_the_budget(): void
    {
        Notification::fake();

        $target = $this->makeUser('nolink@recovery.test', active: false);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        $this->assertSame(0, RateLimiter::attempts('system-reset-link|' . $this->root));
    }

    /**
     * ⚠️ THE TOKEN TABLE IS KEYED BY ADDRESS, ONE ROW PER ACCOUNT — so a
     * cleanup on the way out of a failure takes away whatever link that account
     * has, including the one the OWNER asked for at `/forgot-password` five
     * minutes ago. It is theirs to keep unless this press replaced it: the
     * letter in their inbox would otherwise stop working with nothing anywhere
     * saying why.
     */
    public function test_a_failure_before_the_token_is_minted_keeps_the_owners_own_link(): void
    {
        Notification::fake();

        $target = $this->makeUser('theirs@recovery.test');

        Password::shouldReceive('sendResetLink')
            ->once()
            ->andThrow(new RuntimeException('the token store said no'));

        // ⚠️ THE ASSERTION IS THE ABSENCE OF A CALL. Nothing was minted here,
        // so nothing may be taken away.
        Password::shouldReceive('deleteToken')->never();

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        $this->assertSame(
            __('app.system_user_password_reset_failed'),
            session('flash')['message'] ?? null
        );
    }

    /**
     * ⚠️ AND THE CLEANUP MAY NOT BE THE THING THAT BREAKS. The commonest reason
     * to be in that `catch` at all is a database that has just refused
     * something, and `Password::deleteToken()` goes straight back to the same
     * store — a throw from it, inside a `catch`, is an unhandled 500 on the one
     * path whose whole job is to say "that did not work" politely.
     */
    public function test_a_cleanup_that_fails_still_answers_politely(): void
    {
        Notification::fake();

        $target = $this->makeUser('cleanup@recovery.test');
        $account = User::find($target);

        Password::shouldReceive('sendResetLink')
            ->once()
            ->andReturnUsing(static function (array $credentials, callable $callback) use ($account) {
                $callback($account, 'a-token');

                throw new RuntimeException('and then the mailbox went away');
            });

        Password::shouldReceive('deleteToken')
            ->once()
            ->andThrow(new RuntimeException('the store is still down'));

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        $this->assertSame(
            __('app.system_user_password_reset_failed'),
            session('flash')['message'] ?? null
        );
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::USER_PASSWORD_RESET_SENT]);
    }

    /**
     * ⚠️ SUSPENDING SOMEBODY TAKES AWAY THE LINKS ALREADY OUT. `Password::reset()`
     * asks nothing about `is_active`, and a token outlives this write by up to
     * an hour — so a link minted while the account was open still rewrites the
     * password, untrusts every device and cancels every pending address change,
     * from an unauthenticated request, after an operator has shut the account.
     * Sign-in still refuses them, so it is not a way back in; it is three
     * writes to an account somebody has just decided to stop.
     */
    public function test_suspending_an_account_takes_away_its_live_reset_link(): void
    {
        Notification::fake();

        $target = $this->makeUser('shutdown@recovery.test');

        $this->actingAs(User::find($this->root));

        $this->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        $this->assertDatabaseHas('password_reset_tokens', ['email' => 'shutdown@recovery.test']);

        $this->post('/system/users/' . $target . '/suspend', ['suspended' => true])
            ->assertRedirect();

        $this->assertDatabaseMissing('password_reset_tokens', ['email' => 'shutdown@recovery.test']);
        $this->assertDatabaseHas('users', ['id' => $target, 'is_active' => false]);
    }

    // -------------------------------------------------------- a suspended account

    /**
     * ⚠️ SUSPENSION IS NOT A SECOND GATE ON THESE VERBS, and this test exists
     * to say so out loud rather than to approve of it. `users.is_active` says
     * the person cannot sign in ANYWHERE; the recovery verbs are about what
     * they would sign in WITH, and a support ticket is routinely worked while
     * an account is suspended — clearing a stolen second factor before lifting
     * the suspension is the safe order, not a contradiction. The behaviour was
     * unspecified, so it is pinned here: both are allowed, and neither touches
     * `is_active`.
     *
     * ⚠️ WITH ONE EXCEPTION, AND IT IS THE ONE WHOSE PAYLOAD IS A LETTER. See
     * `test_a_suspended_account_is_sent_no_reset_link()` below: the other five
     * change what is stored, and the person finds out when they next sign in;
     * `password-reset` walks somebody through setting a password that opens no
     * door, on an account sign-in refuses outright. `Auth\PasswordResetController::
     * send()` gives a deactivated account nothing for the same reason.
     */
    public function test_the_verbs_apply_to_a_suspended_account_too(): void
    {
        Notification::fake();

        $target = $this->makeUser('suspended@recovery.test', active: false);

        DB::table('two_factor_settings')->insert([
            'user_id' => $target, 'totp_secret' => 'x', 'totp_confirmed_at' => now(),
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'two-factor'])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_2fa_cleared'), session('flash')['message'] ?? null);
        $this->assertFalse(app(TwoFactorService::class)->isRequiredFor($target));

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', [
                'verb' => 'superadmin-grant',
                'email' => 'suspended@recovery.test',
            ])
            ->assertRedirect();

        $this->assertSame(__('app.system_user_superadmin_granted'), session('flash')['message'] ?? null);

        // ⚠️ AND THE SUSPENSION IS STILL THERE. A granted flag is not a way
        // back in: `is_active` is read by sign-in itself.
        $this->assertDatabaseHas('users', [
            'id' => $target, 'is_superadmin' => true, 'is_active' => false,
        ]);
    }

    /**
     * ⚠️ THE ONE VERB SUSPENSION DOES GATE — the exception the test above
     * names. Neither offered nor pressable: the page draws no button, and the
     * route refuses the body anyway, because a hidden button is a request
     * anybody with the address of this route can still make.
     */
    public function test_a_suspended_account_is_sent_no_reset_link(): void
    {
        Notification::fake();

        $target = $this->makeUser('locked-out@recovery.test', active: false);

        $person = $this->person(
            $this->actingAs(User::find($this->root))->get('/system/users/' . $target)->assertOk()
        );

        $this->assertNotContains('password-reset', array_column($person['recovery']['verbs'], 'key'));

        $this->actingAs(User::find($this->root))
            ->post('/system/users/' . $target . '/recovery', ['verb' => 'password-reset'])
            ->assertRedirect();

        $this->assertSame(
            __('app.system_user_password_reset_inactive'),
            session('flash')['message'] ?? null
        );

        $this->assertDatabaseMissing('password_reset_tokens', ['email' => 'locked-out@recovery.test']);
        $this->assertDatabaseMissing('system_audit', ['action' => SystemAudit::USER_PASSWORD_RESET_SENT]);
        Notification::assertNothingSent();
    }
}
