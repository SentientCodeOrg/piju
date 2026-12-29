<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TaskAccessService;
use App\Services\TaskUsageReport;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\Reporting;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The system Usage page describes ONE workspace, chosen on the page, read
 * over the reporting role.
 *
 * ⚠️ THE SUPERADMIN BELONGS TO NEITHER WORKSPACE. Through their own
 * connection every tenant-scoped table is empty for them; that the page still
 * reports both is what proves the read went over the reporting role.
 *
 * ⚠️ AND THE SEAT LEAK IS PINNED. The people list used to take seats on live
 * spaces with no workspace filter, so somebody with a seat in Alpha got a
 * row of zeros on Beta's page with a chip saying they "no longer hold the
 * module".
 *
 * ⚠️ AND SO IS THE SECOND HALF OF IT, WHICH THE FIRST FIX LEFT BEHIND. Scoping
 * those reads narrowed the QUERIES; it did not narrow the ROSTER, which is
 * memoised per request under a key that does not move when
 * {@see \App\Support\Tenancy\Reporting::asWorkspace()} does. Reporting on
 * two workspaces in one process therefore served the second one the first
 * one's people — Beta's page named Alpha's seat and omitted Beta's own admin,
 * which is why the two requests below are made in that order and why finding
 * `'Beta Owner'` among `people.rows` is the assertion that catches it.
 *
 * ⚠️ THE PAGE IS REACT NOW — see dev-docs/2026-09-05-pijuapp-react-frontend.md
 * §7/§19. `assertSee`/`assertSeeInOrder` proved nothing was rendered whole;
 * `assertInertia` and `inertiaProps()` read the same facts off the props
 * `UsageController::show()` actually built.
 */
class SystemUsageByWorkspaceTest extends TestCase
{
    private User $superadmin;
    private int $alpha;
    private int $beta;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 81, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
            ['id' => 82, 'name' => 'Seat In Alpha', 'email' => 'alpha@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Seat In Alpha'],
            ['id' => 83, 'name' => 'Beta Owner', 'email' => 'beta@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Beta Owner'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 82);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 83);
        $this->superadmin = User::find(81);

        TenantContext::apply([$this->alpha], $this->alpha);
        $spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => 'Alpha Board', 'visibility' => 'private',
            'owner_user_id' => 82, 'created_by' => 82, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_members')->insert([
            'space_id' => $spaceId, 'user_id' => 82, 'role' => 'owner', 'created_by' => 82, 'created_at' => now(),
        ]);
    }

    public function test_each_workspace_is_reported_on_its_own_even_to_a_superadmin_in_neither(): void
    {
        $alpha = $this->actingAs($this->superadmin)->get('/system/usage?workspace=' . $this->alpha)->assertOk();
        $alpha->assertInertia(fn (AssertableInertia $page) => $page
            ->component('System/Usage')
            ->where('workspaceName', 'Alpha Org'));
        $this->assertTrue(
            collect($alpha->inertiaProps('people.rows'))->contains(fn (array $row): bool => $row['name'] === 'Seat In Alpha'),
            "Alpha's own report must list the person on it."
        );

        $beta = $this->actingAs($this->superadmin)->get('/system/usage?workspace=' . $this->beta)->assertOk();
        $beta->assertInertia(fn (AssertableInertia $page) => $page
            ->component('System/Usage')
            ->where('workspaceName', 'Beta Org'));

        $betaRows = collect($beta->inertiaProps('people.rows'));
        $this->assertTrue($betaRows->contains(fn (array $row): bool => $row['name'] === 'Beta Owner'));
        $this->assertFalse($betaRows->contains(fn (array $row): bool => $row['name'] === 'Seat In Alpha'));
    }

    /**
     * ⚠️ EVERY WORKSPACE IT OFFERS, WHICH IS NOT EVERY TENANT. The picker
     * is filtered, searched and capped since the day a tenant stopped meaning
     * a customer — see `SystemUsagePickerTest`. All three below were created
     * as workspaces, so all three are on the default tier.
     */
    public function test_the_picker_offers_the_workspaces(): void
    {
        $response = $this->actingAs($this->superadmin)->get('/system/usage')->assertOk();

        $labels = collect($response->inertiaProps('workspaces'))->pluck('label');

        $this->assertTrue($labels->contains(fn (string $label): bool => str_contains($label, 'Alpha Org')));
        $this->assertTrue($labels->contains(fn (string $label): bool => str_contains($label, 'Beta Org')));
        $this->assertTrue($labels->contains(fn (string $label): bool => str_contains($label, 'Test Org')));
    }

    /** A workspace the picker does not offer falls back rather than 404s. */
    public function test_an_unknown_workspace_falls_back(): void
    {
        $this->actingAs($this->superadmin)->get('/system/usage?workspace=999999')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page->component('System/Usage'));
    }

    /** ⚠️ NOTHING AFTER THE REPORT RUNS ON THE READ-ONLY ROLE. */
    public function test_the_default_connection_is_put_back(): void
    {
        $this->actingAs($this->superadmin)->get('/system/usage?workspace=' . $this->alpha)->assertOk();

        $this->assertSame('pgsql', DB::getDefaultConnection());
    }

    /**
     * ⚠️ AND SO IS THE SEAT COUNT ON THE ROW, which is a different leak in the
     * same page. The people list is built from this workspace's directory,
     * so somebody in BOTH workspaces belongs on both pages — but the ten
     * columns beside their name are counts, and the two membership reads
     * behind the space columns carried no workspace of their own.
     *
     * The report runs over `piju_reporting`, which is BYPASSRLS, so nothing
     * narrows a query it does not narrow itself: Beta drew a person holding
     * one board, one of them as owner, on a workspace with no boards at
     * all.
     */
    public function test_a_seat_in_one_workspace_is_not_counted_on_the_others_page(): void
    {
        // Seat In Alpha joins Beta as well, so Beta's directory lists them and
        // Beta's page has a row to get wrong.
        (new TenantProvisioner())->addMember($this->beta, 82);

        // And their Alpha board is also reached through an Alpha team, so both
        // membership reads have something to leak.
        $alphaSpace = (int) DB::table('spaces')->where('tenant_id', $this->alpha)->value('id');
        $teamId = (int) DB::table('teams')->insertGetId([
            'name' => 'Alpha Team', 'created_by' => 82, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('team_members')->insert([
            'team_id' => $teamId, 'user_id' => 82, 'role' => 'member', 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('space_teams')->insert([
            'space_id' => $alphaSpace, 'team_id' => $teamId, 'role' => 'editor',
            'created_by' => 82, 'created_at' => now(),
        ]);

        $onBeta = $this->rowFor($this->beta, 82);

        $this->assertSame(0, $onBeta['spaces_member'], 'Beta has no boards, so nobody holds one on it.');
        $this->assertSame(0, $onBeta['spaces_owner']);
        $this->assertSame(0, $onBeta['spaces_via_teams']);
        $this->assertSame(0, $onBeta['spaces_reachable']);

        // ⚠️ AND THE FILTER DID NOT SIMPLY ZERO THE COLUMN. Alpha still counts
        // the same seat, by both paths, which is what tells the two apart.
        $onAlpha = $this->rowFor($this->alpha, 82);

        $this->assertSame(1, $onAlpha['spaces_member']);
        $this->assertSame(1, $onAlpha['spaces_owner']);
        $this->assertSame(1, $onAlpha['spaces_via_teams']);
        $this->assertSame(1, $onAlpha['spaces_reachable'], 'One board, reached two ways, is one board.');
    }

    /**
     * One person's row on one workspace's report.
     *
     * ⚠️ A REPORT PER ASK, NOT ONE REUSED. `activeAdminIds()` is memoised per
     * instance and its answer is about ONE workspace, so a second ask
     * through the same object would be the first workspace's answer wearing
     * the second one's name — which is the very confusion under test.
     *
     * @return array<string, mixed>
     */
    private function rowFor(int $tenantId, int $userId): array
    {
        $rows = Reporting::asWorkspace(
            $tenantId,
            static fn (): array => (new TaskUsageReport(app(TaskAccessService::class)))->rows()
        );

        foreach ($rows as $row) {
            if ((int) $row['user_id'] === $userId) {
                return $row;
            }
        }

        $this->fail("No row for user {$userId} on workspace {$tenantId}.");
    }
}
