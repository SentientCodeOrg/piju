<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\AccountDeletion;
use App\Services\System\AccountFootprint;
use App\Services\System\AccountRecord;
use App\Services\System\WorkspaceRecord;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * System › one account.
 *
 * ⚠️ THE FAILURE THESE GUARD AGAINST IS NOT AN EMPTY PAGE, IT IS A WRONG ONE.
 * Every read here is over `pgsql_reporting` because a superadmin belongs to
 * none of the workspaces they are looking at — so the application connection
 * would answer with the READER's memberships and the page would describe
 * somebody else's account without ever looking broken. Both suites below sign
 * in as a superadmin who is deliberately a member of nothing.
 */
class SystemDetailPagesTest extends TestCase
{
    private int $alpha;
    private int $beta;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            // ⚠️ IN NO WORKSPACE, on purpose. See the class header.
            ['id' => 901, 'name' => 'Root', 'email' => 'root@detail.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
            ['id' => 902, 'name' => 'Boss', 'email' => 'boss@detail.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Bo Ss'],
            ['id' => 903, 'name' => 'Worker', 'email' => 'worker@detail.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Work Er'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Ltd', ownerId: 902);
        $this->beta = $provisioner->workspace('Beta Ltd', ownerId: 902);
        $provisioner->addMember($this->alpha, 903, 'member');
    }

    // ------------------------------------------------------------- the account

    /**
     * The `/system/users/{user}` page's `person` prop.
     *
     * ⚠️ THE PAGE IS REACT NOW, SO `assertSee` PROVES NOTHING HERE. An Inertia
     * response is a root `<div>` carrying the props as escaped JSON, and a
     * string that used to be an `assertSee` target keeps appearing there
     * whether the page draws it or not. Reading the prop is the only
     * assertion that means what the old one meant. See
     * dev-docs/2026-09-05-pijuapp-react-frontend.md §7 and
     * tests/Tasks/TaskTrashTest.php's own `prop()` helper, the worked example
     * this follows.
     *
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

    /** The page a superadmin who is in none of these workspaces actually gets. */
    public function test_the_account_page_lists_every_workspace_the_person_is_in(): void
    {
        $response = $this->actingAs(User::find(901))->get('/system/users/902')->assertOk();

        $person = $this->person($response);

        $this->assertContains('boss@detail.test', $person['chips']);
        $this->assertSame(['Alpha Ltd', 'Beta Ltd'], array_column($person['workspaces'], 'name'));
    }

    /**
     * ⚠️ THE SUSPENDED MEMBERSHIP IS THE ONE THE ACCESS LIST DROPS, and it is
     * exactly the row that answers "why can they not see that board".
     */
    public function test_a_membership_suspended_in_one_workspace_is_still_shown(): void
    {
        DB::connection('pgsql_provisioning')->table('tenant_users')
            ->where('tenant_id', $this->alpha)->where('user_id', 903)
            ->update(['suspended_at' => now(), 'suspended_by' => 902]);

        $record = app(AccountRecord::class)->find(903);

        $this->assertNotNull($record);
        $this->assertSame(['Alpha Ltd'], array_column($record['workspaces'], 'name'));
        $this->assertNotNull($record['workspaces'][0]['suspended_at']);
    }

    /** An account in no workspace is a state, not an error, and says so. */
    public function test_an_account_in_no_workspace_says_so(): void
    {
        $response = $this->actingAs(User::find(901))->get('/system/users/901')->assertOk();

        $person = $this->person($response);

        $this->assertSame([], $person['workspaces']);
        $this->assertSame(__('app.system_user_no_workspaces'), $person['noWorkspaces']);
    }

    /**
     * ⚠️ WHAT THEY CAN SIGN IN WITH, NEVER THE MATERIAL. A support screen that
     * renders a credential is one screenshot away from being the incident.
     */
    public function test_the_account_page_never_renders_a_credential(): void
    {
        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', 903)->update(['password_hash' => '$2y$10$notarealhashbutlongenough1234567890abcdefghij']);

        DB::table('two_factor_settings')->insert([
            'user_id' => 903,
            'totp_secret' => 'SECRETSECRETSECRETSECRET',
            'totp_confirmed_at' => now(),
            'email_enabled' => false,
            'recovery_codes' => json_encode(['one', 'two', 'three']),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $html = $this->actingAs(User::find(901))->get('/system/users/903')->assertOk()->getContent();

        $this->assertStringNotContainsString('SECRETSECRET', $html, 'the TOTP secret must never reach the page');
        $this->assertStringNotContainsString('$2y$10$', $html, 'the password hash must never reach the page');
        // What it DOES say: that there is a password, and that TOTP is on.
        $this->assertStringContainsString(__('app.system_user_totp'), $html);
        $this->assertStringContainsString('3', $html, 'the number of recovery codes left is a fact, the codes are not');
    }

    /**
     * ⚠️ THE TWO REFUSALS ARE SAID BEFORE THE BUTTON, NOT AFTER. Learning that
     * an account cannot be deleted only once the address has been typed is the
     * wrong order to find it out in.
     */
    public function test_the_page_names_the_refusal_instead_of_drawing_the_button(): void
    {
        // 902 is the only admin of two workspaces, which is a refusal.
        $blocked = $this->actingAs(User::find(901))->get('/system/users/902')->assertOk();
        $blockedPerson = $this->person($blocked);

        $this->assertSame('last-admin', $blockedPerson['verb']);
        $this->assertNull($blockedPerson['delete']);
        $this->assertNotNull($blockedPerson['verbHint']);

        $open = $this->actingAs(User::find(901))->get('/system/users/903')->assertOk();
        $openPerson = $this->person($open);

        $this->assertSame('open', $openPerson['verb']);
        $this->assertNotNull($openPerson['delete']);
    }

    /**
     * ⚠️ A TOKEN CHOOSES BETWEEN TWO PLACES; THE ADDRESS IS BUILT FROM THE
     * ROUTE. A `next=` carrying a path would be an open redirect on the page
     * whose other button erases an account across every workspace.
     */
    public function test_a_verb_pressed_on_the_account_page_answers_on_it(): void
    {
        $this->actingAs(User::find(901))
            ->post('/system/users/903/suspend', ['suspended' => '1', 'return' => 'person'])
            ->assertRedirect('/system/users/903');

        // And a body that asks for anything else still lands on the list.
        $this->actingAs(User::find(901))
            ->post('/system/users/903/suspend', ['suspended' => '0', 'return' => 'https://elsewhere.test'])
            ->assertRedirect('/system/users');
    }

    /**
     * ⚠️ AND A DELETION THAT WORKED GOES TO THE LIST WHATEVER THE BODY SAYS.
     * The account it would return to has gone, so honouring the token there is
     * a 404 over a deletion that succeeded.
     */
    public function test_a_deletion_answers_on_the_list_even_when_asked_otherwise(): void
    {
        $this->actingAs(User::find(901))
            ->post('/system/users/903/delete', ['email' => 'worker@detail.test', 'return' => 'person'])
            ->assertRedirect('/system/users');

        $this->assertDatabaseMissing('users', ['id' => 903]);
    }

    /** An id nobody has is a 404, not an empty page pretending to be an account. */
    public function test_an_unknown_account_is_not_found(): void
    {
        $this->actingAs(User::find(901))->get('/system/users/98765')->assertNotFound();
    }

    /** The section's gate, which is the route group's. */
    public function test_the_account_page_is_superadmin_only(): void
    {
        $this->actingAs(User::find(902))->get('/system/users/903')->assertStatus(403);
    }

    /**
     * ⚠️ THE FOOTPRINT IS THE PURGE MAPS THEMSELVES, which is what keeps it
     * true when a table is added tomorrow — and it is the same pair of numbers
     * `piju:erase-account --test` prints, from the same seam.
     */
    public function test_the_footprint_counts_what_an_erasure_would_take(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);
        DB::table('spaces')->insert([
            'name' => 'Their board', 'visibility' => 'private',
            'owner_user_id' => 903, 'created_by' => 903,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        TenantContext::clear();

        $goes = app(AccountFootprint::class)->goes(903);

        $this->assertArrayHasKey('users.id', $goes);
        $this->assertArrayHasKey('tenant_users.user_id', $goes);
        // ⚠️ THE BOARD, WHICH IS WHY ONE WAS MADE. Without this the test passes
        // even if `spaces.owner_user_id` falls out of the purge maps entirely —
        // exactly the rot PurgeMapGuardTest was written about.
        $this->assertArrayHasKey('spaces.owner_user_id', $goes);

        // ⚠️ AND THE PAGE DROPS `users.id`, because the account itself is not
        // their work. Leaving it in made "nothing of theirs is anywhere"
        // unreachable and put `users.id: 1` at the head of every footprint.
        $page = app(AccountRecord::class)->find(903);

        $this->assertArrayNotHasKey('users.id', $page['goes']);
        $this->assertArrayHasKey('spaces.owner_user_id', $page['goes']);
    }

    /**
     * ⚠️ AND THE PAGE SAYS IT IN WORDS, NOT IN COLUMN NAMES. `AccountFootprint`
     * is keyed `table.column` because the erasure proves itself column by
     * column; the screen printed those keys, so the one section a superadmin
     * reads before erasing somebody described the act in
     * `spaces.owner_user_id` — untranslated on every screen in the product, and
     * unreadable to anybody who has not seen the schema.
     * `PurgeMapGuardTest::test_every_mapped_column_has_a_phrase_in_every_language()`
     * is what keeps a phrase there for each of them; this is what proves the
     * page asks for one.
     */
    public function test_the_footprint_is_drawn_in_words_and_not_in_column_names(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);
        DB::table('spaces')->insert([
            'name' => 'Their board', 'visibility' => 'private',
            'owner_user_id' => 903, 'created_by' => 903,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        TenantContext::clear();

        $person = $this->person(
            $this->actingAs(User::find(901))->get('/system/users/903')->assertOk()
        );

        $labels = array_column($person['footprint']['goes'], 'label');

        $this->assertContains(__('app.system_user_footprint_col_spaces_owner_user_id'), $labels);
        $this->assertNotContains('spaces.owner_user_id', $labels);

        // ⚠️ AND NEVER THE KEY EITHER. `__()` answers with the key it could not
        // resolve, so a column nobody phrased would draw
        // `app.system_user_footprint_col_…` — worse than the column name it
        // replaced. `SystemUsersController::footprintLabel()` falls back to the
        // column instead; nothing here may start with `app.`.
        foreach ($labels as $label) {
            $this->assertStringStartsNotWith('app.', (string) $label);
        }
    }

    /**
     * ⚠️ A LIST CUT SHORT SAYS SO. Every other capped list in this section
     * does, so silence here reads as completeness — on the page somebody
     * consults before erasing an account.
     */
    public function test_a_list_longer_than_the_cap_says_it_was_cut_short(): void
    {
        $provisioner = new TenantProvisioner();

        // One more workspace than the page will draw.
        foreach (range(1, 26) as $n) {
            $provisioner->addMember($provisioner->workspace('Extra ' . $n, ownerId: 902), 903, 'member');
        }

        $record = app(AccountRecord::class)->find(903);

        $this->assertTrue($record['capped']['workspaces']);
        $this->assertCount(25, $record['workspaces']);

        $response = $this->actingAs(User::find(901))->get('/system/users/903')->assertOk();

        $person = $this->person($response);

        $this->assertSame(__('app.system_detail_capped', ['count' => 25]), $person['workspacesCapped']);
    }

    /** And one that fits does not claim it was. */
    public function test_a_list_within_the_cap_is_not_marked_short(): void
    {
        $record = app(AccountRecord::class)->find(903);

        $this->assertFalse($record['capped']['workspaces']);
        $this->assertFalse($record['capped']['teams']);
    }

    // ---------------------------------------------------- sessions, by driver

    /**
     * ⚠️ COUNTED, NOT LISTED — see AccountRecord::signin() — and read only
     * when `SESSION_DRIVER` is actually `database`. The test below pins the
     * other half: everywhere else, this must be null rather than 0.
     */
    public function test_the_sessions_count_is_read_when_the_session_driver_is_database(): void
    {
        config(['session.driver' => 'database']);

        DB::table('sessions')->insert([
            ['id' => 'sess-a', 'user_id' => 903, 'payload' => 'x', 'last_activity' => now()->getTimestamp()],
            ['id' => 'sess-b', 'user_id' => 903, 'payload' => 'x', 'last_activity' => now()->getTimestamp()],
        ]);

        $record = app(AccountRecord::class)->find(903);

        $this->assertSame(2, $record['signin']['sessions']);

        $person = $this->person(
            $this->actingAs(User::find(901))->get('/system/users/903')->assertOk()
        );

        $sessionsCard = collect($person['signin']['cards'])->firstWhere('label', __('app.system_user_sessions'));

        $this->assertSame('2', $sessionsCard['value']);
    }

    /**
     * ⚠️ NULL, NOT ZERO, OFF THE DATABASE DRIVER — the whole point of the
     * change. `SESSION_DRIVER=redis` (the test suite's own default is `array`,
     * which is exactly such a driver) keys a session by its own id with no
     * per-user index, so the count is genuinely unavailable, and a support
     * screen answering "0" would tell a signed-in person they have none.
     */
    public function test_the_sessions_count_is_not_tracked_off_the_database_driver(): void
    {
        // Asserted rather than assumed, so this does not silently start
        // passing for the wrong reason if phpunit.xml's own default changes.
        $this->assertNotSame('database', config('session.driver'));

        $record = app(AccountRecord::class)->find(903);

        $this->assertNull($record['signin']['sessions']);

        $person = $this->person(
            $this->actingAs(User::find(901))->get('/system/users/903')->assertOk()
        );

        $sessionsCard = collect($person['signin']['cards'])->firstWhere('label', __('app.system_user_sessions'));

        $this->assertSame(__('app.system_user_sessions_not_tracked'), $sessionsCard['value']);
    }
}
