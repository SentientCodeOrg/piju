<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\AccountDeletion;
use App\Services\SystemAudit;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * System › Audit: what a superadmin did, and to whom.
 *
 * ⚠️ THE PROPERTY THIS FILE EXISTS FOR IS THAT AN ENTRY OUTLIVES BOTH PARTIES.
 * The commonest act recorded here erases an account across every workspace in
 * the product, and the row saying so is written after that account has gone —
 * so a foreign key, a cascade, or a place in either purge map would delete the
 * record of the deletion. Two of the tests below are that sentence, from each
 * end: the subject erased, and the superadmin who did it erased afterwards.
 *
 * ⚠️ AND THE TABLE IS UNPROTECTED ON PURPOSE, which `SchemaGuardTest` and
 * `PurgeMapGuardTest` already hold the reasons for. What is checked here is the
 * consequence they cannot see: that the page a superadmin opens actually has
 * rows in it. A `tenant_id` on this table would be correct by every structural
 * check in the repository and would render blank, because a superadmin is a
 * member of none of the workspaces their acts are about.
 */
class SystemAuditTest extends TestCase
{
    private int $alpha;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 811, 'name' => 'Root', 'email' => 'root@audit.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
            ['id' => 812, 'name' => 'Person', 'email' => 'person@audit.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Person'],
            ['id' => 813, 'name' => 'Leaver', 'email' => 'leaver@audit.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Leaver'],
            ['id' => 814, 'name' => 'Second', 'email' => 'second@audit.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Second'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Ltd', ownerId: 812);
        $provisioner->addMember($this->alpha, 813, 'member');
    }

    /** Suspending somebody is recorded, with who did it and who it was done to. */
    public function test_suspending_an_account_is_recorded(): void
    {
        $this->actingAs(User::find(811))
            ->post('/system/users/813/suspend', ['suspended' => '1'])
            ->assertRedirect();

        $row = DB::table('system_audit')->latest('id')->first();

        $this->assertNotNull($row);
        $this->assertSame(SystemAudit::USER_SUSPENDED, $row->action);
        $this->assertSame(811, (int) $row->actor_user_id);
        $this->assertSame('root@audit.test', $row->actor_email);
        $this->assertSame(SystemAudit::USER, $row->subject_type);
        $this->assertSame(813, (int) $row->subject_user_id);
        $this->assertSame('leaver@audit.test', $row->subject_label);
        // The subject is a person, so the general-purpose id column is empty:
        // exactly one of the two is ever set. See the migration.
        $this->assertNull($row->subject_id);
    }

    /** And lifting it is a different act, not the same row edited. */
    public function test_letting_somebody_back_in_is_its_own_entry(): void
    {
        $this->actingAs(User::find(811))->post('/system/users/813/suspend', ['suspended' => '1']);
        $this->actingAs(User::find(811))->post('/system/users/813/suspend', ['suspended' => '0']);

        $this->assertSame(
            [SystemAudit::USER_SUSPENDED, SystemAudit::USER_RESTORED],
            DB::table('system_audit')->orderBy('id')->pluck('action')->all()
        );
    }

    /**
     * ⚠️ THE ONE THIS TABLE EXISTS FOR. The row is written after the account has
     * gone, and nothing in the erasure — which visits every workspace and then
     * proves nothing of theirs survives — may take it away again.
     */
    public function test_the_record_of_an_erasure_outlives_the_person_erased(): void
    {
        $this->actingAs(User::find(811))
            ->post('/system/users/813/delete', ['email' => 'leaver@audit.test'])
            ->assertRedirect();

        $this->assertDatabaseMissing('users', ['id' => 813]);

        $row = DB::table('system_audit')->where('action', SystemAudit::USER_ERASED)->first();

        $this->assertNotNull($row, 'the erasure left no record of itself');
        $this->assertSame(813, (int) $row->subject_user_id);
        $this->assertSame('leaver@audit.test', $row->subject_label);
    }

    /**
     * ⚠️ AND FROM THE OTHER END. A superadmin erased later would otherwise take
     * their name off every act they ever did — the reason
     * `tenant_users.suspended_by` is a dangling id one floor down.
     */
    public function test_the_record_outlives_the_superadmin_who_made_it(): void
    {
        $this->actingAs(User::find(814))
            ->post('/system/users/813/suspend', ['suspended' => '1'])
            ->assertRedirect();

        app(AccountDeletion::class)->erase(814);

        $this->assertDatabaseMissing('users', ['id' => 814]);

        $row = DB::table('system_audit')->latest('id')->first();

        $this->assertNotNull($row);
        $this->assertSame(814, (int) $row->actor_user_id, 'the actor id must dangle rather than vanish');
        $this->assertSame('second@audit.test', $row->actor_email, 'the address is a copy, not a join');
    }

    /**
     * ⚠️ THE ENTRY THAT COULD NOT LIVE IN THE LOG. Emptying it was recorded in
     * the file it had just emptied, which is to say nowhere.
     */
    public function test_emptying_a_log_is_recorded_outside_the_log(): void
    {
        $file = storage_path('logs/systemaudittest.log');
        file_put_contents($file, "[2026-09-01 10:00:00] testing.ERROR: Something\n");

        $this->actingAs(User::find(811))
            ->post('/system/log/purge', ['file' => 'systemaudittest.log'])
            ->assertRedirect();

        $row = DB::table('system_audit')->where('action', SystemAudit::LOG_EMPTIED)->first();

        $this->assertNotNull($row);
        $this->assertSame(SystemAudit::PRODUCT, $row->subject_type);
        $this->assertSame('systemaudittest.log', $row->subject_label);
        $this->assertSame(0, filesize($file));

        @unlink($file);
    }

    /**
     * ⚠️ THE FIELD NAMES, NEVER THE VALUES. One of them is the mailbox
     * password, and this table is never purged — a credential reaching it is
     * what the log page next door exists to remove, with no way to remove it.
     */
    public function test_a_mailbox_save_records_which_fields_changed_and_no_value(): void
    {
        $this->actingAs(User::find(811))->post('/system/mailbox', [
            'source' => 'imap',
            'address' => 'tasks@audit.test',
            'imap_host' => 'imap.audit.test',
            'imap_port' => '993',
            'imap_encryption' => 'ssl',
            'imap_username' => 'tasks',
            'imap_password' => 'hunter2-do-not-store',
            'imap_folder' => 'INBOX',
        ]);

        $row = DB::table('system_audit')->where('action', SystemAudit::MAILBOX_SAVED)->first();

        $this->assertNotNull($row);
        $this->assertStringContainsString('imap_password', (string) $row->details, 'the field name is the point');
        $this->assertStringNotContainsString('hunter2', (string) $row->details, 'the value must never be recorded');
        $this->assertStringNotContainsString('hunter2', (string) $row->subject_label);
    }

    /**
     * ⚠️ NULL ACTOR MEANS THE CONSOLE, and it is the honest answer rather than
     * a gap: `piju:erase-account` is where AGENTS.md sends an operator when the
     * page gives up, so an audit blind there is blind on the erasures that went
     * wrong.
     */
    public function test_an_act_from_the_console_is_recorded_with_no_actor(): void
    {
        $this->artisan('piju:erase-account', ['user' => 813])->assertExitCode(0);

        $row = DB::table('system_audit')->where('action', SystemAudit::USER_ERASED)->first();

        $this->assertNotNull($row);
        $this->assertNull($row->actor_user_id);
        $this->assertNull($row->actor_email);
        $this->assertStringContainsString('piju:erase-account', (string) $row->details);
    }

    /** The page is the section's, and a customer typing the URL gets a 403. */
    public function test_the_page_is_superadmin_only(): void
    {
        $this->actingAs(User::find(812))->get('/system/audit')->assertStatus(403);
        $this->actingAs(User::find(811))->get('/system/audit')->assertOk();
    }

    /** It draws what happened, and the filter narrows to one act. */
    public function test_the_page_lists_entries_and_filters_by_act(): void
    {
        $this->actingAs(User::find(811))->post('/system/users/813/suspend', ['suspended' => '1']);
        $this->actingAs(User::find(811))->post('/system/users/813/suspend', ['suspended' => '0']);

        // ⚠️ THE PAGE IS REACT NOW, SO `assertSee` PROVES NOTHING HERE — see
        // dev-docs/2026-09-05-pijuapp-react-frontend.md §7. Reading `entries`
        // is the assertion that means what the old `assertSee` calls meant:
        // both acts are on the page, newest (the restore) first, each naming
        // the account they were done to.
        $this->actingAs(User::find(811))->get('/system/audit')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Audit')
                ->has('entries', 2)
                ->where('entries.0.actionLabel', __('app.system_audit_action_user_restore'))
                ->where('entries.0.subject.label', 'leaver@audit.test')
                ->where('entries.1.actionLabel', __('app.system_audit_action_user_suspend'))
                ->where('entries.1.subject.label', 'leaver@audit.test'));

        // ⚠️ THE FILTERED PAGE IS CHECKED BY ITS COUNT AND NOT BY WHAT IT DOES
        // NOT SAY. The `<select>` offers every act the product can record —
        // deliberately, so that "erased" is selectable before the first erasure
        // — so every label is on the page whatever the filter is, and asserting
        // an action's label is absent here would be asserting the filter is
        // broken.
        $this->actingAs(User::find(811))->get('/system/audit?action=' . SystemAudit::USER_RESTORED)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Audit')
                ->where('countChip', trans_choice('app.system_audit_count', 1, ['count' => 1]))
                ->has('entries', 1)
                ->where('entries.0.actionLabel', __('app.system_audit_action_user_restore')));

        $this->assertSame(
            [SystemAudit::USER_RESTORED],
            array_column(app(SystemAudit::class)->page(SystemAudit::USER_RESTORED)['entries'], 'action')
        );
    }

    /**
     * ⚠️ A PAGER, WHICH NOTHING ELSE IN THIS SECTION HAS. A cap with no way
     * past it is a date before which nobody can answer who did what — and the
     * walk is by id, so an entry written between two page loads can neither
     * skip a row nor repeat one.
     */
    public function test_the_log_can_be_walked_backwards_by_id(): void
    {
        $audit = app(SystemAudit::class);

        foreach (range(1, SystemAudit::PER_PAGE + 5) as $n) {
            $audit->product(SystemAudit::LOG_EMPTIED, 'file-' . $n . '.log');
        }

        $first = $audit->page();

        $this->assertCount(SystemAudit::PER_PAGE, $first['entries']);
        $this->assertNotNull($first['older']);

        $second = $audit->page(null, $first['older']);

        $this->assertCount(5, $second['entries']);
        $this->assertNull($second['older']);

        $ids = array_merge(array_column($first['entries'], 'id'), array_column($second['entries'], 'id'));

        $this->assertSame($ids, array_unique($ids), 'a keyset walk may not repeat an entry');
        $this->assertCount(SystemAudit::PER_PAGE + 5, $ids, 'nor skip one');
    }

    /** A board binned from the section names the workspace it belonged to. */
    public function test_binning_an_orphaned_board_names_its_workspace(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);

        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Ghost board', 'visibility' => 'private',
            'owner_user_id' => 813, 'created_by' => 813,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_members')->insert([
            'space_id' => $space, 'user_id' => 813, 'role' => 'owner',
            'created_by' => 813, 'created_at' => now(),
        ]);

        TenantContext::clear();

        app(AccountDeletion::class)->erase(813);

        $this->actingAs(User::find(811))
            ->post('/system/spaces/' . $space . '/trash', ['name' => 'Ghost board'])
            ->assertRedirect();

        $row = DB::table('system_audit')->where('action', SystemAudit::SPACE_TRASHED)->first();

        $this->assertNotNull($row);
        $this->assertSame(SystemAudit::SPACE, $row->subject_type);
        $this->assertSame($space, (int) $row->subject_id);
        $this->assertSame('Ghost board', $row->subject_label);
        $this->assertNull($row->subject_user_id);
        $this->assertStringContainsString('workspace_id', (string) $row->details);
    }
}
