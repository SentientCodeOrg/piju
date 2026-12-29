<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The superadmin's AI spend page, workspace by workspace.
 *
 * ⚠️ THE READER IS IN NONE OF THE WORKSPACES IT LISTS. That is the whole
 * test: through the request's own connection `ai_usage` is scoped to the
 * reader's memberships, so a superadmin who belongs to nothing would see an
 * empty page and one who belongs to one workspace would see one bill
 * presented as the product's. The page reads over the reporting role instead.
 *
 * @package Tests\Feature
 */
class AiSpendByWorkspaceTest extends TestCase
{
    private User $superadmin;
    private User $ordinary;
    private int $alpha;
    private int $beta;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 61, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true],
            ['id' => 62, 'name' => 'Alpha Owner', 'email' => 'alpha@example.test', 'password' => 'x', 'is_superadmin' => false],
            ['id' => 63, 'name' => 'Beta Owner', 'email' => 'beta@example.test', 'password' => 'x', 'is_superadmin' => false],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 62);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 63);
        // The superadmin is a member of Beta alone — so an access-scoped read
        // would show Beta and call it everything.
        $provisioner->addMember($this->beta, 61, 'admin');

        $this->superadmin = User::find(61);
        $this->ordinary = User::find(62);

        // Written the way the meter writes: through the tenant context, with
        // `tenant_id` taken from the column default.
        foreach ([[$this->alpha, 62, 1000, 200, 0.02500], [$this->alpha, 62, 500, 100, 0.01250], [$this->beta, 63, 100, 10, 0.00100]] as [$tenant, $user, $in, $out, $usd]) {
            TenantContext::apply([$tenant], $tenant);
            DB::table('ai_usage')->insert([
                'user_id' => $user, 'module' => 'tasks', 'surface' => 'break_down',
                'model' => 'claude-sonnet-5', 'input_tokens' => $in, 'output_tokens' => $out,
                'cost_usd' => $usd, 'created_at' => now(),
            ]);
        }
    }

    /**
     * ⚠️ THE PAGE IS REACT NOW, SO `assertSee`/`assertSeeInOrder` ON A ROW'S
     * OWN FIGURES PROVE NOTHING — see
     * dev-docs/2026-09-05-pijuapp-react-frontend.md §7. Reading `rows` is the
     * assertion that means what those calls used to mean: biggest bill first
     * (Alpha's $0.0375 over Beta's $0.001), and the fixture's own workspace,
     * from TestCase, never called — a row of zeros rather than a missing row.
     */
    public function test_every_workspace_is_listed_with_its_own_bill(): void
    {
        $response = $this->actingAs($this->superadmin)
            ->withSession(['active_tenant_id' => $this->beta])
            ->get('/system/ai-usage');

        $response->assertOk();

        // Drawn the way Formatter draws money, whatever separators that is.
        $usd = fn (float $amount): string => '$' . \App\Support\Formatter::number($amount, 2);

        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('System/AiUsage')
            ->has('rows', 3)
            ->where('rows.0.name', 'Alpha Org')
            ->where('rows.0.usdMonth', $usd(0.0375))
            ->where('rows.1.name', 'Beta Org')
            ->where('rows.1.usdMonth', $usd(0.001))
            ->where('rows.2.name', 'Test Org')
            ->where('rows.2.idle', true));
    }

    public function test_the_totals_are_the_product_s_not_the_reader_s(): void
    {
        $rows = app(\App\Services\Ai\AiSpendByWorkspace::class)->rows();
        $byName = array_column($rows, null, 'name');

        $this->assertSame(2, $byName['Alpha Org']['calls_month']);
        $this->assertSame(1500, $byName['Alpha Org']['input_tokens_month']);
        $this->assertEqualsWithDelta(0.0375, $byName['Alpha Org']['usd_month'], 0.000001);
        $this->assertEqualsWithDelta(0.001, $byName['Beta Org']['usd_month'], 0.000001);
        $this->assertSame(0, $byName['Test Org']['calls_month']);
        $this->assertNull($byName['Test Org']['last_used_at']);

        // ⚠️ NO LONGER SUMMED FROM `$rows`. The table is filtered and capped
        // now, so the cards are their own SQL over every workspace —
        // AiSpendPickerTest is where that independence is pinned.
        $totals = app(\App\Services\Ai\AiSpendByWorkspace::class)->totals();

        $this->assertEqualsWithDelta(0.0385, $totals['usd_month'], 0.000001);
        $this->assertSame(3, $totals['calls_month']);
        $this->assertSame(2, $totals['workspaces_month']);
    }

    /** ⚠️ AND THE ROWS ARE THE WORKSPACE'S: written under Alpha, invisible from Beta. */
    public function test_spend_is_filed_under_the_workspace_that_made_the_call(): void
    {
        TenantContext::apply([$this->beta], $this->beta);

        $this->assertSame(1, DB::table('ai_usage')->count(), 'Beta sees its own call and nothing of Alpha\'s');
    }

    public function test_an_workspace_admin_is_refused(): void
    {
        $this->actingAs($this->ordinary)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/system/ai-usage')
            ->assertStatus(403);
    }

    /** Where it lived for a day, as the last tab of Settings: bookmarks still work. */
    public function test_the_old_settings_path_redirects_to_the_system_section(): void
    {
        $this->actingAs($this->superadmin)
            ->withSession(['active_tenant_id' => $this->beta])
            ->get('/settings/ai-usage')
            ->assertRedirect('/system/ai-usage');
    }

    /**
     * ⚠️ NOT A TAB, NOT AN ITEM — for anybody but a superadmin.
     *
     * ⚠️ REPOINTED AT THE PROPS. `resources/views/inertia.blade.php`'s `#app`
     * draws no chrome markup at all any more (that view's own docblock says
     * why), and the broadest of the three needles this test used to probe —
     * a bare `/system/` — was ALREADY vacuous against the response body even
     * before that: `json_encode` writes every `/` in the props JSON escaped
     * (`system\/usage`), so a needle carrying a slash can never match it,
     * pass or fail. `system-usage` and `system-ai-usage` have no slash and
     * were matching by accident — real coincidental coverage of the prop
     * VALUES, but no test should depend on an escaping detail to mean what it
     * says. All three are asked of the decoded `chrome` prop directly now:
     * the rail is the one place "offered" can mean anything structurally on
     * a page this reader can actually load, and `/system/*` itself already
     * answers 403 (`test_an_workspace_admin_is_refused`), so there is no
     * subnav or tab strip left to probe on top of that.
     */
    public function test_an_workspace_admin_is_shown_no_way_to_the_system_section(): void
    {
        $this->actingAs($this->ordinary)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/trash')
            ->assertOk()
            ->assertInertia(function (AssertableInertia $page): void {
                $keys = array_column($page->toArray()['props']['chrome']['rail']['bottom'], 'key');

                $this->assertNotContains('system', $keys, 'a workspace admin was offered the system section on the rail');
            });
    }

    /**
     * And a superadmin is shown the section, on the rail and as its own tabs.
     *
     * ⚠️ REPOINTED AT THE PROPS. There is no Blade chrome drawn any more,
     * first paint or otherwise — `resources/views/inertia.blade.php`'s `#app`
     * is a static, `aria-hidden` skeleton (see that view's own docblock) —
     * and `assertSee('/system/usage')` would fail even if it still meant to
     * check markup: `json_encode` escapes every `/` in the props JSON, so a
     * needle with a slash can never match the response body at all. The rail
     * and the tab strip live only in the decoded `chrome` prop now.
     */
    public function test_a_superadmin_is_shown_the_system_section(): void
    {
        // On the rail, asked from an ordinary work page — `/system/ai-usage`
        // itself is a section, and `Chrome::props()` nulls the rail for one.
        $this->actingAs($this->superadmin)
            ->withSession(['active_tenant_id' => $this->beta])
            ->get('/trash')
            ->assertOk()
            ->assertInertia(function (AssertableInertia $page): void {
                $keys = array_column($page->toArray()['props']['chrome']['rail']['bottom'], 'key');

                $this->assertContains('system', $keys, 'a superadmin was offered no system item on the rail');
            });

        // And as its own tabs, on the section itself.
        $this->actingAs($this->superadmin)
            ->withSession(['active_tenant_id' => $this->beta])
            ->get('/system/ai-usage')
            ->assertOk()
            ->assertInertia(function (AssertableInertia $page): void {
                $keys = array_column($page->toArray()['props']['chrome']['bar']['subnav'], 'key');

                $this->assertContains('system-usage', $keys);
                $this->assertContains('system-ai-usage', $keys);
            });
    }

    // ⚠️ `test_the_fragment_for_the_settings_modal_renders_too` IS GONE, NOT
    // REWORDED. `AnswersSettingsPanel` is dropped from this controller —
    // nothing fetches `/system/ai-usage?panel=1` any more, because the
    // settings modal no longer lists an AI-spend tab (it lists only account,
    // preferences and connections). There is no `?panel=1` fragment left to
    // assert against; see the report for this port.
}
