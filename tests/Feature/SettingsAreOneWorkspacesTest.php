<?php

namespace Tests\Feature;

use App\Services\TenantProvisioner;
use App\Support\Settings;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A setting belongs to one workspace, and a reader in two must not be handed
 * the other one's.
 *
 * ⚠️ SENTIENT OS CANNOT EXPRESS THIS TEST. It has one tenant by construction, so
 * every settings read there is unambiguous by definition. It stops being
 * unambiguous the moment a person belongs to two workspaces — which is the
 * feature this product was extracted to build.
 *
 * ⚠️ AND ROW-LEVEL SECURITY DOES NOT ANSWER IT. The SELECT policy is
 * `tenant_id = ANY (app.tenant_ids)`, the caller's whole membership list,
 * because the point is that somebody sees both workspaces' boards in one
 * place. Reads SPAN. Only writes land in the active tenant. Anywhere a read is
 * supposed to be about ONE workspace, the query has to say so itself.
 */
class SettingsAreOneWorkspacesTest extends TestCase
{
    private const KEY = 'tasks_mail_imap_password';

    private int $orgA;
    private int $orgB;

    private function seedOneReaderInTwoOrgs(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 21, 'name' => 'In Two Orgs', 'email' => 'two@example.test', 'password' => 'x'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->orgA = $provisioner->workspace('Org A', ownerId: 21);
        $this->orgB = $provisioner->workspace('Org B', ownerId: 21);

        foreach ([$this->orgA => 'secret-of-A', $this->orgB => 'secret-of-B'] as $tenant => $secret) {
            TenantContext::apply([$tenant], $tenant);
            Settings::set(self::KEY, $secret);
        }

        Settings::clearCache();
    }

    /**
     * ⚠️ THE SPAN IS THE PREMISE, not an accident of the fixture. Asserted, so
     * that this test cannot pass by the two workspaces being invisible to
     * each other for some unrelated reason — which would make every assertion
     * below true for the wrong cause.
     */
    public function test_the_reader_really_can_see_both_workspaces_rows(): void
    {
        $this->seedOneReaderInTwoOrgs();

        TenantContext::apply([$this->orgA, $this->orgB], $this->orgA);

        $this->assertSame(
            2,
            DB::table('settings')->where('setting_key', self::KEY)->count(),
            'row-level security spans memberships, so an unscoped read sees two rows'
        );
    }

    /** THE BUG. An unscoped read returned whichever row Postgres yielded first. */
    public function test_the_active_workspace_decides_which_secret_is_returned(): void
    {
        $this->seedOneReaderInTwoOrgs();

        TenantContext::apply([$this->orgA, $this->orgB], $this->orgA);
        Settings::clearCache();
        $this->assertSame('secret-of-A', Settings::get(self::KEY));

        TenantContext::apply([$this->orgA, $this->orgB], $this->orgB);
        Settings::clearCache();
        $this->assertSame('secret-of-B', Settings::get(self::KEY));
    }

    /** prime() reads the same table and had the same hole. */
    public function test_priming_is_scoped_too(): void
    {
        $this->seedOneReaderInTwoOrgs();

        TenantContext::apply([$this->orgA, $this->orgB], $this->orgB);
        Settings::clearCache();
        Settings::prime([self::KEY]);

        $this->assertSame('secret-of-B', Settings::get(self::KEY));
    }

    /**
     * With no context the active tenant is 0, which matches nothing. The default
     * is the right answer there — a command that has not yet entered
     * eachTenant() must not be handed an arbitrary workspace's credential.
     */
    public function test_no_context_yields_the_default_rather_than_somebody_s_secret(): void
    {
        $this->seedOneReaderInTwoOrgs();

        TenantContext::clear();
        Settings::clearCache();

        $this->assertSame('fallback', Settings::get(self::KEY, 'fallback'));
    }
}
