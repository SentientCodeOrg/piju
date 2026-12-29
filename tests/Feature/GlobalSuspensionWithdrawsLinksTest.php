<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\InvitationRefused;
use App\Services\Invitations;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A product-wide suspension withdraws the links the account minted, and a link
 * whose minter is deactivated is refused even if one survived.
 */
class GlobalSuspensionWithdrawsLinksTest extends TestCase
{
    private int $org;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 921, 'name' => 'Admin', 'email' => 'gs-admin@example.test', 'password' => 'x'],
            ['id' => 922, 'name' => 'Root', 'email' => 'gs-root@example.test', 'password' => 'x'],
            ['id' => 923, 'name' => 'Holder', 'email' => 'gs-holder@example.test', 'password' => 'x'],
        ]);
        DB::connection('pgsql_provisioning')->table('users')->whereIn('id', [921, 923])->update(['email_verified_at' => now()]);
        DB::connection('pgsql_provisioning')->table('users')->where('id', 922)->update(['is_superadmin' => true]);

        $this->org = (new TenantProvisioner())->workspace('Suspended Org', ownerId: 921);
        (new TenantProvisioner())->personalTenantFor(923, 'Holder');
    }

    public function test_suspending_the_minter_withdraws_their_unspent_links(): void
    {
        TenantContext::apply([$this->org], $this->org);
        $token = app(Invitations::class)->create($this->org, 921, 'admin', null);
        TenantContext::clear();

        $this->actingAs(User::find(922))->post('/system/users/921/suspend', ['suspended' => '1']);

        $this->assertSame(0, DB::connection('pgsql_reporting')->table('invitations')->where('created_by', 921)->count());

        $this->expectException(InvitationRefused::class);
        app(Invitations::class)->accept($token, User::find(923));
    }

    public function test_a_surviving_link_of_an_inactive_minter_is_refused(): void
    {
        TenantContext::apply([$this->org], $this->org);
        $token = app(Invitations::class)->create($this->org, 921, 'admin', null);
        TenantContext::clear();
        DB::connection('pgsql_provisioning')->table('users')->where('id', 921)->update(['is_active' => false]);

        try {
            app(Invitations::class)->accept($token, User::find(923));
            $this->fail('joined through a deactivated minter');
        } catch (InvitationRefused) {
            $this->assertFalse(app(TenantProvisioner::class)->isMember($this->org, 923));
        }
    }
}
