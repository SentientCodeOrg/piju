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
 * System › one workspace.
 *
 * ⚠️ THE FAILURE THESE GUARD AGAINST IS NOT AN EMPTY PAGE, IT IS A WRONG ONE.
 * Every read here is over `pgsql_reporting` because a superadmin belongs to
 * none of the workspaces they are looking at — so the application connection
 * would answer with the READER's memberships and the page would describe
 * somebody else's account without ever looking broken. Both suites below sign
 * in as a superadmin who is deliberately a member of nothing.
 */
class SystemWorkspaceDetailTest extends TestCase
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

    // ----- the workspace

    /**
     * The whole `workspace` prop of an Inertia response, since every fact
     * this page shows now lives in a prop rather than in rendered HTML.
     *
     * ⚠️ THE PAGE IS REACT NOW, SO `getContent()`/`assertSee` PROVE NOTHING OF
     * WHAT THE SCREEN ACTUALLY DRAWS. See
     * dev-docs/2026-09-05-pijuapp-react-frontend.md §7 and
     * tests/Tasks/TaskTrashTest.php's own `listed()`/`prop()` for the pattern
     * this copies.
     *
     * @param TestResponse $response
     * @return array<string, mixed>
     */
    private function workspaceProp(TestResponse $response): array
    {
        $workspace = [];

        $response->assertInertia(function (AssertableInertia $page) use (&$workspace): void {
            $page->component('System/Workspace');
            $workspace = $page->toArray()['props']['workspace'];
        });

        return $workspace;
    }

    /** Who is in it, with the two suspensions kept apart. */
    public function test_the_workspace_page_lists_its_people_and_their_roles(): void
    {
        $workspace = $this->workspaceProp(
            $this->actingAs(User::find(901))->get('/system/workspaces/' . $this->alpha)->assertOk()
        );

        $this->assertSame('Alpha Ltd', $workspace['name']);

        $boss = collect($workspace['people'])->firstWhere('email', 'boss@detail.test');
        $worker = collect($workspace['people'])->firstWhere('email', 'worker@detail.test');

        $this->assertNotNull($boss);
        $this->assertNotNull($worker);
        $this->assertSame(__('profile.role_admin'), $boss['role']);
    }

    /**
     * ⚠️ TWO SUSPENSIONS, AND MERGING THEM WOULD BE A LIE. `is_active` is the
     * product's — they cannot sign in anywhere — and `suspended_at` is this one
     * company's, which leaves the account working everywhere else.
     */
    public function test_the_workspace_page_tells_the_two_suspensions_apart(): void
    {
        DB::connection('pgsql_provisioning')->table('tenant_users')
            ->where('tenant_id', $this->alpha)->where('user_id', 903)
            ->update(['suspended_at' => now(), 'suspended_by' => 902]);

        $record = app(WorkspaceRecord::class)->find($this->alpha);

        $this->assertNotNull($record);

        $worker = collect($record['people'])->firstWhere('id', 903);

        $this->assertNotNull($worker);
        $this->assertTrue($worker['active'], 'the product has not suspended them');
        $this->assertNotNull($worker['suspended_at'], 'this company has');
    }

    /**
     * ⚠️ THE PAGE REACHES EVERY WORKSPACE; THE VERB DOES NOT. Winding up one
     * somebody can still reach is its own admin's decision, and a button here
     * would be a name typed into a dialog to reach a no.
     */
    public function test_a_reachable_workspace_is_shown_without_the_wind_up_button(): void
    {
        $workspace = $this->workspaceProp(
            $this->actingAs(User::find(901))->get('/system/workspaces/' . $this->alpha)->assertOk()
        );

        $this->assertSame('occupied', $workspace['verb'], 'the screen would draw the wind-up button over this');
        $this->assertSame(__('app.system_workspace_occupied'), $workspace['verbHint']);
    }

    /** And one nobody is in gets it, because nobody else can. */
    public function test_a_workspace_nobody_is_in_offers_the_wind_up(): void
    {
        app(AccountDeletion::class)->erase(903);

        $this->emptyIt($this->beta);

        $workspace = $this->workspaceProp(
            $this->actingAs(User::find(901))->get('/system/workspaces/' . $this->beta)->assertOk()
        );

        $this->assertSame(__('app.system_workspace_nobody'), $workspace['nobody']);
        $this->assertSame('schedule', $workspace['verb']);
    }

    /** A verb pressed on the workspace page answers on it. */
    public function test_a_verb_pressed_on_the_workspace_page_answers_on_it(): void
    {
        $this->emptyIt($this->beta);

        $this->actingAs(User::find(901))
            ->post('/system/workspaces/' . $this->beta . '/schedule', [
                'name' => 'Beta Ltd',
                'return' => 'workspace',
            ])
            ->assertRedirect('/system/workspaces/' . $this->beta);
    }

    /**
     * ⚠️ `/system/workspaces/picker` MUST STILL REACH THE PICKER. It is a
     * literal segment under the same prefix as `{tenant}`, and without
     * `whereNumber` the detail route eats it — silently, because the caller
     * swallows a failed fetch into an empty list.
     */
    public function test_the_workspace_picker_is_not_eaten_by_the_detail_route(): void
    {
        $this->actingAs(User::find(901))
            ->getJson('/system/workspaces/picker')
            ->assertOk()
            ->assertJsonStructure(['workspaces']);
    }

    /** The section's gate, which is the route group's. */
    public function test_the_workspace_page_is_superadmin_only(): void
    {
        $this->actingAs(User::find(902))->get('/system/workspaces/' . $this->alpha)->assertStatus(403);
    }

    /** An id nobody has is a 404. */
    public function test_an_unknown_workspace_is_not_found(): void
    {
        $this->actingAs(User::find(901))->get('/system/workspaces/98765')->assertNotFound();
    }

    /**
     * Take everybody out of a workspace.
     *
     * ⚠️ ON THE APPLICATION CONNECTION, INSIDE THE CONTEXT. The provisioning
     * role holds SELECT, INSERT and UPDATE on `tenant_users` and no DELETE —
     * signup adds people, it does not remove them — so the obvious spelling
     * fails with 42501 rather than emptying anything.
     *
     * @param int $tenantId
     * @return void
     */
    private function emptyIt(int $tenantId): void
    {
        TenantContext::apply([$tenantId], $tenantId);
        DB::table('tenant_users')->where('tenant_id', $tenantId)->delete();
        TenantContext::clear();
    }
}
