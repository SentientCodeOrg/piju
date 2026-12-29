<?php

namespace Tests\Feature;

use App\Services\WorkspacePicker;
use App\Services\ProductTotals;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The system Usage page's two product-wide answers, and the filter beside them.
 *
 * ⚠️ EVERYTHING ELSE ON THAT PAGE IS ONE WORKSPACE'S. It is read inside
 * `Reporting::asWorkspace()`, chosen in a picker — so "how big is this
 * product" meant choosing every customer in turn and adding up by hand, and
 * "how many are on Plus" could not be asked at all: the filter separated
 * tenants by SHAPE, which is how one was created rather than what it is.
 *
 * ⚠️ AND THE FAILURE MODE OF A TOTAL IS THAT IT LOOKS FINE. A count that joined
 * four tables against one row is the product of their rows rather than the
 * tally — silent, always too big, and indistinguishable from success on a
 * fixture with one of everything. These use two workspaces with different
 * amounts in them for exactly that reason.
 */
class ProductTotalsTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private int $alpha;
    private int $beta;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 501, 'name' => 'Alpha Boss', 'email' => 'alpha@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Alpha Boss'],
            ['id' => 502, 'name' => 'Beta Boss', 'email' => 'beta@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Beta Boss'],
            ['id' => 503, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Ltd', ownerId: 501, plan: Plans::MAX);
        $this->beta = $provisioner->workspace('Beta Ltd', ownerId: 502, plan: Plans::PLUS);
        // A second member of Alpha, who is ALSO in Beta — the case a headline
        // built on `tenant_users` gets wrong.
        $provisioner->addMember($this->alpha, 502, 'member');
    }

    /**
     * One space with some tasks on it, in one workspace.
     *
     * ⚠️ WRITTEN THROUGH THE TENANT CONTEXT, so `tenant_id` comes from the
     * column default and the rows land under the policies the pages run
     * under — the rule AGENTS.md states for the seeder.
     */
    private function fill(int $tenant, int $owner, string $board, int $tasks): void
    {
        TenantContext::apply([$tenant], $tenant);

        $spaceId = (int) DB::table('spaces')->insertGetId([
            'name' => $board, 'visibility' => 'private',
            'owner_user_id' => $owner, 'created_by' => $owner,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        for ($i = 1; $i <= $tasks; $i++) {
            DB::table('tasks')->insert([
                'space_id' => $spaceId, 'title' => $board . ' ' . $i,
                'created_by' => $owner, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
    }

    /**
     * ⚠️ DISTINCT PEOPLE, NOT MEMBERSHIP ROWS. Somebody in two workspaces is
     * one person and has two rows; counting the table is a headline that grows
     * every time an existing customer invites an existing user.
     */
    public function test_people_counts_a_person_once_however_many_workspaces(): void
    {
        $totals = (new ProductTotals())->totals();

        $this->assertSame(
            3,
            DB::connection('pgsql_reporting')->table('tenant_users')
                ->whereIn('tenant_id', [$this->alpha, $this->beta])->count(),
            'the fixture must have more memberships than people, or this proves nothing'
        );

        // 501 and 502, plus whatever the base fixture already had.
        $this->assertSame(
            (int) DB::connection('pgsql_reporting')->table('tenant_users')->distinct()->count('user_id'),
            $totals['people']
        );
        $this->assertLessThan(
            (int) DB::connection('pgsql_reporting')->table('tenant_users')->count(),
            $totals['people']
        );
    }

    /**
     * ⚠️ THE COUNTS ARE TALLIES AND NOT A FAN-OUT. Two workspaces with
     * different numbers of spaces and tasks: a join that multiplied them would
     * still be a plausible-looking integer, and on a one-of-everything fixture
     * it would be the right one.
     */
    public function test_the_biggest_table_counts_each_workspace_separately(): void
    {
        $this->fill($this->alpha, 501, 'Alpha Board', 3);
        $this->fill($this->beta, 502, 'Beta Board', 1);

        $rows = collect((new ProductTotals())->biggest(20))->keyBy('id');

        $this->assertSame(3, $rows[$this->alpha]['tasks']);
        $this->assertSame(1, $rows[$this->alpha]['spaces']);
        $this->assertSame(2, $rows[$this->alpha]['people']);

        $this->assertSame(1, $rows[$this->beta]['tasks']);
        $this->assertSame(1, $rows[$this->beta]['spaces']);
        $this->assertSame(1, $rows[$this->beta]['people']);

        // Biggest first, and Alpha has more.
        $ordered = array_column((new ProductTotals())->biggest(20), 'id');
        $this->assertLessThan(
            array_search($this->beta, $ordered, true),
            array_search($this->alpha, $ordered, true)
        );
    }

    /**
     * ⚠️ AN WORKSPACE WITH NOTHING IN IT STILL HAS A ROW, which is the half
     * of "who is using this" that a join would drop.
     */
    public function test_an_empty_workspace_is_still_listed(): void
    {
        $empty = (new TenantProvisioner())->workspace('Nothing Yet Ltd', ownerId: 501);

        $rows = collect((new ProductTotals())->biggest(50))->keyBy('id');

        $this->assertArrayHasKey($empty, $rows->all());
        $this->assertSame(0, $rows[$empty]['tasks']);
        $this->assertSame(0, $rows[$empty]['files_bytes']);
    }

    /**
     * ⚠️ THE FILTER IS BY PLAN NOW, AND IT USED TO BE BY SHAPE. A personal
     * tenant on Max is a company; `personal_for_user_id` called it "one person"
     * for ever, on the strength of how its owner registered.
     */
    public function test_the_filter_counts_every_plan_and_the_total(): void
    {
        $counts = (new WorkspacePicker())->counts('');

        $this->assertSame(
            $counts[WorkspacePicker::TIER_ALL],
            array_sum(array_map(
                static fn (string $plan): int => $counts[$plan],
                Plans::keys()
            )),
            'every tenant in the fixture is on a plan this build knows'
        );

        $this->assertGreaterThanOrEqual(1, $counts[Plans::MAX]);
        $this->assertGreaterThanOrEqual(1, $counts[Plans::PLUS]);
    }

    /**
     * ⚠️ COUNTED AGAINST THE SEARCH, NOT THE WHOLE TABLE. A filter whose number
     * ignored the search box says "Plus 40" beside a list of two, and the
     * reader cannot tell which half is hiding the rest.
     */
    public function test_the_counts_narrow_with_the_search(): void
    {
        $counts = (new WorkspacePicker())->counts('Alpha Ltd');

        $this->assertSame(1, $counts[WorkspacePicker::TIER_ALL]);
        $this->assertSame(1, $counts[Plans::MAX]);
        $this->assertSame(0, $counts[Plans::PLUS]);
    }

    /**
     * ⚠️ THE OLD VALUES ARE IN BOOKMARKS AND IN EVERY LINK THIS PAGE HAS EVER
     * PRODUCED. `?tier=workspace` is not a plan; it falls through to the
     * default rather than erroring, which is what an unknown sort column does.
     */
    public function test_the_filters_old_values_fall_back_rather_than_break(): void
    {
        $this->assertSame(WorkspacePicker::TIER_ALL, WorkspacePicker::tier('workspace'));
        $this->assertSame(WorkspacePicker::TIER_ALL, WorkspacePicker::tier('personal'));
        $this->assertSame(WorkspacePicker::TIER_ALL, WorkspacePicker::tier(['plus']));
        $this->assertSame(Plans::PLUS, WorkspacePicker::tier(Plans::PLUS));
    }

    /**
     * And the page draws both, for a superadmin.
     *
     * ⚠️ THE PAGE IS REACT NOW — see
     * dev-docs/2026-09-05-pijuapp-react-frontend.md §7/§19. The two DOM ids
     * this test used to grep for (`usage-product-totals`,
     * `usage-product-biggest-table`) went with the Blade; `product.totals`
     * and `product.biggest` are the props that replaced them, and
     * `assertInertia` reading them is what "the page draws both" means now.
     */
    public function test_the_usage_page_draws_the_product_totals(): void
    {
        $response = $this->actingAs(\App\Models\User::findOrFail(503))
            ->get('/system/usage')
            ->assertOk();

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('System/Usage')
            ->has('product.totals')
            ->has('product.biggest'));

        $this->assertTrue(
            collect($response->inertiaProps('product.biggest'))->contains(fn (array $row): bool => $row['name'] === 'Alpha Ltd')
        );
    }

    public function test_recent_counts_signups_and_interactive_sign_ins_in_windows(): void
    {
        $db = DB::connection('pgsql_provisioning')->table('users');
        $db->update(['created_at' => now()->subDays(100), 'last_login_at' => null]);
        $db->where('id', 501)->update(['created_at' => now()->subDays(3), 'last_login_at' => now()->subDay()]);
        DB::connection('pgsql_provisioning')->table('users')->where('id', 502)
            ->update(['created_at' => now()->subDays(20), 'last_login_at' => now()->subDays(15)]);

        $this->assertSame(
            ['signups_7d' => 1, 'signups_30d' => 2, 'signed_in_7d' => 1, 'signed_in_30d' => 2],
            (new ProductTotals())->recent()
        );
    }
}
