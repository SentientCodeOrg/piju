<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Ai\AiSpendByWorkspace;
use App\Services\System\Pager;
use App\Services\WorkspacePicker;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The filter and the cap on the AI spend table.
 *
 * ⚠️ `tenants` HOLDS A ROW PER REGISTRATION. Every signup mints a personal
 * tenant, so the table this page joins over grows with accounts rather than
 * with customers — the page used to draw all of them and sum them in PHP. The
 * fixtures here are deliberately mostly personal tenants, because that is the
 * shape production has.
 *
 * ⚠️ THE VOCABULARY IS {@see WorkspacePicker}'S, the same one the
 * workspace picker on /system/usage uses. `SystemUsagePickerTest` covers
 * the picker itself; this file covers what the AI spend table does with it,
 * which is the part that differs: it aggregates, it orders by the bill, and it
 * draws product-wide cards above the list.
 *
 * ⚠️ AND THE CARDS ARE PINNED SEPARATELY FROM THE ROWS. A cap that quietly
 * shrinks a total is the failure that would survive review — the numbers still
 * add up, to the wrong thing — so the tests below check the product-wide
 * figures while the table is showing a filtered handful.
 *
 * @package Tests\Feature
 */
class AiSpendPickerTest extends TestCase
{
    private User $superadmin;
    private int $alpha;
    private int $beta;

    /** More personal tenants than the cap, so LIMIT actually bites. */
    private const CROWD = WorkspacePicker::LIMIT + 5;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 91, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true],
            ['id' => 92, 'name' => 'Alpha Owner', 'email' => 'alpha-owner@example.test', 'password' => 'x', 'is_superadmin' => false],
            ['id' => 93, 'name' => 'Beta Owner', 'email' => 'beta-owner@example.test', 'password' => 'x', 'is_superadmin' => false],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 92);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 93);
        $this->superadmin = User::find(91);

        // The crowd: one person, one personal tenant, exactly as registration
        // makes them. None of them has ever called AI assist.
        //
        // ⚠️ NOT ONE DIGIT IN A NAME OR AN EMAIL. The search matches name OR
        // owner address OR id, so a fixture called "Person 3" is a legitimate
        // hit for the term `3` and the id test could not tell a whole-id match
        // from a substring one. Letters make that distinction observable.
        //
        // ⚠️ AND BULK-INSERTED RATHER THAN PROVISIONED ONE BY ONE. Fifty-five
        // calls to `personalTenantFor()` is fifty-five transactions in every
        // test's setUp, on a cluster several runs share. The FIRST one still
        // goes through the real path, so what marks a tenant personal stays
        // pinned to what registration actually writes; the rest are copies of
        // the row it produces.
        $people = [];
        for ($i = 0; $i < self::CROWD; $i++) {
            $tag = $this->letters($i);
            $people[] = [
                'id' => 1000 + $i,
                'name' => 'Person ' . $tag,
                'email' => 'person' . $tag . '@example.test',
                'password' => 'x',
                'is_superadmin' => false,
            ];
        }
        DB::connection('pgsql_provisioning')->table('users')->insert($people);

        $first = array_shift($people);
        $provisioner->personalTenantFor($first['id'], 'Personal ' . $first['name']);

        DB::connection('pgsql_provisioning')->table('tenants')->insert(array_map(
            static fn (array $person): array => [
                'name' => 'Personal ' . $person['name'],
                'plan' => 'individual',
                'max_teams' => 0,
                'max_admins' => 1,
                'personal_for_user_id' => $person['id'],
                'created_at' => now(),
                'updated_at' => now(),
            ],
            $people,
        ));

        // Two workspaces that have spent, so the order the cap keeps is
        // observable: Alpha above Beta, both above every zero.
        foreach ([[$this->alpha, 92, 0.02500], [$this->alpha, 92, 0.01250], [$this->beta, 93, 0.00100]] as [$tenant, $user, $usd]) {
            TenantContext::apply([$tenant], $tenant);
            DB::table('ai_usage')->insert([
                'user_id' => $user, 'module' => 'tasks', 'surface' => 'break_down',
                'model' => 'claude-sonnet-5', 'input_tokens' => 100, 'output_tokens' => 10,
                'cost_usd' => $usd, 'created_at' => now(),
            ]);
        }
    }

    /** A unique digit-free tag for the nth fixture: a, b, … z, ba, bb, … */
    private function letters(int $n): string
    {
        $tag = '';

        do {
            $tag = chr(97 + $n % 26) . $tag;
            $n = intdiv($n, 26);
        } while ($n > 0);

        return $tag;
    }

    /**
     * ⚠️ THE DEFAULT IS EVERY TENANT NOW, AND IT USED TO BE EVERY WORKSPACE
     * — one of two SHAPES, read off `personal_for_user_id`. That says how a
     * tenant was created and nothing about what it is: individual, team and
     * workspace are one shape at three plan limits, so a personal tenant on
     * Max is a company the old default hid. The filter is by plan, every option
     * carries its count, and a default that hides half the table without saying
     * so is what the counts made unnecessary.
     */
    public function test_the_default_view_is_every_tenant(): void
    {
        $spend = app(AiSpendByWorkspace::class);

        $this->assertSame(WorkspacePicker::TIER_ALL, WorkspacePicker::DEFAULT_TIER);
        $this->assertSame(
            $spend->matches(WorkspacePicker::TIER_ALL),
            $spend->matches(),
            'no argument and "all" are the same question'
        );
        $this->assertContains('Alpha Org', array_column($spend->rows(), 'name'));
    }

    /** ⚠️ AND THE BOUND EXISTS AT ALL. It was every row, in every tier. */
    public function test_every_kind_is_capped_and_the_biggest_bills_survive_the_cap(): void
    {
        $spend = app(AiSpendByWorkspace::class);
        $rows = $spend->rows(WorkspacePicker::TIER_ALL);

        $this->assertCount(WorkspacePicker::LIMIT, $rows);
        $this->assertGreaterThan(WorkspacePicker::LIMIT, $spend->matches(WorkspacePicker::TIER_ALL));

        // Ordered by this month's bill, so the cap drops the cheap tail rather
        // than an arbitrary slice: the two spenders are the first two rows.
        $this->assertSame('Alpha Org', $rows[0]['name']);
        $this->assertSame('Beta Org', $rows[1]['name']);
    }

    public function test_the_product_totals_are_the_whole_product_while_the_table_is_capped(): void
    {
        $totals = app(AiSpendByWorkspace::class)->totals();

        $this->assertEqualsWithDelta(0.0385, $totals['usd_month'], 0.000001);
        $this->assertSame(3, $totals['calls_month']);
        $this->assertSame(2, $totals['workspaces_month']);
    }

    /** ⚠️ AND A FILTER THAT HIDES A SPENDER MUST NOT MOVE THEM. */
    public function test_the_product_totals_ignore_a_filter_that_hides_a_spender(): void
    {
        $spend = app(AiSpendByWorkspace::class);

        $rows = $spend->rows(WorkspacePicker::TIER_ALL, 'Alpha Org');
        $this->assertCount(1, $rows);
        $this->assertSame('Alpha Org', $rows[0]['name']);

        // Beta's bill is out of the table entirely, and still in the cards.
        $totals = $spend->totals();
        $this->assertEqualsWithDelta(0.0385, $totals['usd_month'], 0.000001);
        $this->assertSame(2, $totals['workspaces_month']);
    }

    /**
     * ⚠️ THE FILTER IS THE PLAN, AND IT USED TO BE `personal_for_user_id`. The
     * shape says how a tenant was created; the plan is what it pays and what
     * its ceilings are, which is the question a billing page is for.
     */
    public function test_the_filter_separates_the_plans(): void
    {
        $spend = app(AiSpendByWorkspace::class);

        foreach (\App\Support\Tenancy\Plans::keys() as $plan) {
            $rows = $spend->rows($plan);

            $this->assertSame(
                $rows,
                array_filter($rows, static fn (array $row): bool => $row['plan'] === $plan),
                "the {$plan} filter is {$plan} tenants and nothing else",
            );
        }

        $counted = array_sum(array_map(
            static fn (string $plan): int => $spend->matches($plan),
            \App\Support\Tenancy\Plans::keys()
        ));

        $this->assertSame($spend->matches(WorkspacePicker::TIER_ALL), $counted);
    }

    public function test_the_search_finds_a_row_by_name_by_owner_address_and_by_id(): void
    {
        $spend = app(AiSpendByWorkspace::class);
        $all = WorkspacePicker::TIER_ALL;

        $this->assertSame(['Beta Org'], array_column($spend->rows($all, 'beta org'), 'name'));
        $this->assertSame(['Beta Org'], array_column($spend->rows($all, (string) $this->beta), 'name'));

        // ⚠️ THE ADDRESS IS THE PERSONAL TENANT'S OWNER — the same join the
        // picker makes, on `personal_for_user_id`. It is how one person is
        // found among many: two people share a name long before an address.
        $this->assertSame(
            ['Personal Person a'],
            array_column($spend->rows($all, 'persona@example.test'), 'name'),
        );
    }

    /**
     * ⚠️ A LONE `%` MUST NOT MATCH EVERYTHING.
     *
     * The failure mode this guards is a filtered-looking page answering "all
     * of them" — no error, just a result set that is too big, which is the
     * shape of the bug this whole change is about.
     */
    public function test_a_wildcard_typed_into_the_search_box_is_a_literal(): void
    {
        $spend = app(AiSpendByWorkspace::class);
        $all = WorkspacePicker::TIER_ALL;

        $this->assertSame(0, $spend->matches($all, '%'));
        $this->assertSame(0, $spend->matches($all, '_lpha Org'));
    }

    /** An id is matched whole, so `1` is not every workspace starting with a 1. */
    public function test_an_id_is_matched_whole_rather_than_as_a_substring(): void
    {
        $spend = app(AiSpendByWorkspace::class);
        $ids = array_column($spend->rows(WorkspacePicker::TIER_ALL, (string) $this->alpha), 'tenant_id');

        $this->assertSame([$this->alpha], $ids);
    }

    /** ⚠️ GUARDED RATHER THAN CAST: `?tier[]=` and `?q[]=` are arrays. */
    public function test_an_array_or_an_unknown_tier_falls_back_rather_than_warning(): void
    {
        $this->assertSame(WorkspacePicker::DEFAULT_TIER, WorkspacePicker::tier(['plus']));
        $this->assertSame(WorkspacePicker::DEFAULT_TIER, WorkspacePicker::tier('enterprise'));
        // ⚠️ AND THE OLD SHAPE VALUES, which are in bookmarks and in every link
        // this page has ever produced. They are not plans, so they fall through
        // to the default rather than erroring — what an unknown sort column
        // already does.
        $this->assertSame(WorkspacePicker::DEFAULT_TIER, WorkspacePicker::tier('personal'));
        $this->assertSame(WorkspacePicker::DEFAULT_TIER, WorkspacePicker::tier('workspace'));
        $this->assertSame(\App\Support\Tenancy\Plans::PLUS, WorkspacePicker::tier(\App\Support\Tenancy\Plans::PLUS));
        $this->assertSame('', WorkspacePicker::search(['alpha']));
        $this->assertSame('alpha', WorkspacePicker::search('  alpha  '));
    }

    /**
     * The page says which rows these are and offers the rest.
     *
     * ⚠️ IT USED TO STATE A CAP AND STOP THERE. The fifty-first workspace by
     * spend was unreachable through the product, on the screen that exists to
     * answer what AI assist is costing — see App\Services\System\Pager for why
     * the picker's "a cap, not a page" rule did not travel to the tables that
     * cited it.
     *
     * ⚠️ THE PAGE IS REACT NOW, SO THE PAGER LINK AND ROW ASSERTIONS READ
     * `pager`/`rows`/`totals` THROUGH `assertInertia` RATHER THAN
     * `assertSee` — see dev-docs/2026-09-05-pijuapp-react-frontend.md §7.
     *
     * ⚠️ `tier=workspace` RESOLVES TO `all`, NOT TO `workspace`. It is the old
     * shape value from a bookmark — `WorkspacePicker::tier()` falls back to
     * `DEFAULT_TIER` for it, exactly as
     * `test_an_array_or_an_unknown_tier_falls_back_rather_than_warning` pins
     * — so the `tier` prop the controller actually returns is `all`; `q=beta`
     * is what narrows the table to Beta Org.
     */
    public function test_the_page_pages_and_honours_the_query_string(): void
    {
        // ⚠️ THE NUMBER THE PAGE STATES IS THE NUMBER THAT MATCHED, read back
        // rather than recomputed here from the fixture. A page that names a
        // total it did not measure is the same bug in a different place.
        $matched = app(AiSpendByWorkspace::class)->matches(WorkspacePicker::TIER_ALL);
        $this->assertGreaterThan(Pager::PER_PAGE, $matched);

        $showing = __('app.system_pager_showing', [
            'first' => '1',
            'last' => \App\Support\Formatter::number(Pager::PER_PAGE, 0),
            'matched' => \App\Support\Formatter::number($matched, 0),
        ]);

        $this->actingAs($this->superadmin)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/system/ai-usage?tier=all')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/AiUsage')
                ->where('pager.page', 1)
                ->where('pager.showing', $showing)
                ->where('pager.nextUrl', '/system/ai-usage?tier=all&page=2'));

        // And the second page is a different set of workspaces.
        $this->actingAs($this->superadmin)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/system/ai-usage?tier=all&page=2')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/AiUsage')
                ->where('pager.page', 2)
                ->where('pager.hasPrevious', true));

        $this->actingAs($this->superadmin)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/system/ai-usage?tier=workspace&q=beta')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/AiUsage')
                ->where('search', 'beta')
                ->where('tier', WorkspacePicker::DEFAULT_TIER)
                ->has('rows', 1)
                ->where('rows.0.name', 'Beta Org')
                // The cards are still the product's while one row is on screen.
                ->where('totals.0.value', '$' . \App\Support\Formatter::number(0.0385, 2)));
    }
}
