<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\WorkspacePicker;
use App\Support\Formatter;
use App\Support\Tenancy\Plans;
use App\Services\TenantProvisioner;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The workspace picker on /system/usage is a FILTER, not a list of every
 * tenant.
 *
 * ⚠️ WHY THIS TEST EXISTS. The picker was `SELECT name FROM tenants` drawn as
 * one `<option>` per row, and a tenant is created by every REGISTRATION — its
 * personal one — so the select grew with the user table rather than with the
 * customer list. At ten thousand accounts that is ten thousand options in every
 * load of the page, with the one workspace the reader wanted somewhere in
 * the middle of them.
 *
 * ⚠️ AND THE TWO KINDS ARE TOLD APART. `personal_for_user_id` is what the
 * tenant was CREATED as — one person's own, or a workspace somebody made
 * for other people — and it is a different question from `plan`, which is what
 * it is billed at.
 *
 * ⚠️ THE PAGE IS REACT NOW — see dev-docs/2026-09-05-pijuapp-react-frontend.md
 * §7/§19. Everything the Blade `<option>` loop and the masthead used to print
 * is now read back off `workspaces`/`workspaceName`/`workspaceLine`/`listNote`
 * through `assertInertia`/`inertiaProps()` rather than out of rendered HTML.
 * The two tests against `/system/workspaces/picker` are unaffected — that
 * endpoint answers JSON and always has.
 */
class SystemUsagePickerTest extends TestCase
{
    private User $superadmin;
    private int $personal;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 91, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
            ['id' => 92, 'name' => 'Solo', 'email' => 'solo@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Solo Trader'],
        ]);

        $this->superadmin = User::find(91);
        $this->personal = (new TenantProvisioner())->personalTenantFor(92, 'Solo Trader');
    }

    /**
     * ⚠️ THE FILTER IS THE PLAN, AND THE DEFAULT IS EVERY ONE. It used to
     * separate tenants by SHAPE — `personal_for_user_id`, which says how one
     * was created — and default to workspaces, so the page opened on a
     * filtered view without saying it was filtered. Individual, team and
     * workspace are one shape at three plan limits, so a personal tenant on
     * Max is a company the old default hid.
     */
    public function test_the_filter_is_the_plan_and_the_default_is_every_one(): void
    {
        // The personal tenant is on Individual; the fixture workspace is not.
        $default = $this->actingAs($this->superadmin)->get('/system/usage')->assertOk();
        $defaultLabels = collect($default->inertiaProps('workspaces'))->pluck('label');

        $this->assertTrue($defaultLabels->contains(fn (string $label): bool => str_contains($label, 'Test Org')));
        $this->assertTrue($defaultLabels->contains(fn (string $label): bool => str_contains($label, 'Solo Trader')));

        $individual = $this->actingAs($this->superadmin)->get('/system/usage?tier=' . Plans::INDIVIDUAL)->assertOk();

        $this->assertTrue(
            collect($individual->inertiaProps('workspaces'))->pluck('label')->contains(fn (string $label): bool => str_contains($label, 'Solo Trader'))
        );

        // ⚠️ AND EVERY OPTION CARRIES ITS COUNT. A filter with no number beside
        // it cannot be told from an empty one.
        $default->assertInertia(fn (AssertableInertia $page) => $page
            ->component('System/Usage')
            ->where('tiers.0.value', WorkspacePicker::TIER_ALL)
            ->where('tiers.0.label', __('app.usage_tier_option', [
                'name' => __('app.usage_tier_all'),
                'count' => (int) DB::connection('pgsql_reporting')->table('tenants')->count(),
            ])));
    }

    /**
     * ⚠️ THE ONE BEING REPORTED ON IS ALWAYS IN THE SELECT. Left out because
     * the tier excludes it, the select draws somebody ELSE as chosen and the
     * next submit quietly moves the report to them.
     */
    public function test_the_chosen_workspace_is_offered_even_when_the_filter_excludes_it(): void
    {
        $this->actingAs($this->superadmin)
            ->get('/system/usage?workspace=' . $this->personal . '&tier=' . Plans::MAX)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Usage')
                ->where('workspaceName', 'Solo Trader')
                ->where('workspaceLine.kindChip', __('app.usage_tier_personal_one')));
    }

    /** The kind and the plan are drawn beside the numbers, and they differ. */
    public function test_the_report_says_which_kind_of_tenant_it_is_about(): void
    {
        $this->actingAs($this->superadmin)->get('/system/usage?workspace=' . $this->personal)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Usage')
                ->where('workspaceLine.kindChip', __('app.usage_tier_personal_one'))
                ->where('workspaceLine.planChip', __('app.usage_plan_chip', ['plan' => __('app.plan_individual')])));

        $this->actingAs($this->superadmin)->get('/system/usage?workspace=' . self::TENANT)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Usage')
                ->where('workspaceLine.planChip', __('app.usage_plan_chip', ['plan' => __('app.plan_max')])));
    }

    /** ⚠️ THE CAP IS THE POINT, and the page says what it is leaving out. */
    public function test_the_list_is_capped_and_says_so(): void
    {
        $bulk = [];
        for ($i = 0; $i < WorkspacePicker::LIMIT + 10; $i++) {
            $bulk[] = [
                'name' => 'Bulk Org ' . $i,
                'plan' => 'max',
                'max_teams' => 50,
                'max_admins' => 20,
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }
        DB::connection('pgsql_provisioning')->table('tenants')->insert($bulk);

        $response = $this->actingAs($this->superadmin)->get('/system/usage')->assertOk();

        // ⚠️ COUNTED FROM THE TABLE, NOT WRITTEN DOWN. The default filter is
        // every plan now — it was every WORKSPACE, one of two shapes — so a
        // hard-coded total here would be asserting which tenants the old
        // default happened to hide.
        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('System/Usage')
            // The picker offered no more than its cap.
            ->has('workspaces', WorkspacePicker::LIMIT)
            ->where('listNote', __('app.usage_workspace_capped', [
                'shown' => WorkspacePicker::LIMIT,
                'matched' => Formatter::number(
                    (int) DB::connection('pgsql_reporting')->table('tenants')->count(),
                    0
                ),
            ])));
    }

    /**
     * ⚠️ AND THE SEARCH IS HOW ONE IS FOUND ONCE THE CAP BITES — by name, by
     * the owner's address (two people share a name long before they share an
     * address), or by id.
     */
    public function test_the_search_finds_one_by_name_by_address_or_by_id(): void
    {
        $tier = '&tier=' . WorkspacePicker::TIER_ALL;

        $byName = $this->actingAs($this->superadmin)->get('/system/usage?q=Solo' . $tier)->assertOk();
        $this->assertTrue(
            collect($byName->inertiaProps('workspaces'))->pluck('label')->contains(fn (string $label): bool => str_contains($label, 'Solo Trader'))
        );

        $byAddress = $this->actingAs($this->superadmin)->get('/system/usage?q=solo@example.test' . $tier)->assertOk();
        $this->assertTrue(
            collect($byAddress->inertiaProps('workspaces'))->pluck('label')->contains(fn (string $label): bool => str_contains($label, 'Solo Trader'))
        );

        $byId = $this->actingAs($this->superadmin)->get('/system/usage?q=' . $this->personal . $tier)->assertOk();
        $this->assertTrue(
            collect($byId->inertiaProps('workspaces'))->pluck('label')->contains(fn (string $label): bool => str_contains($label, 'Solo Trader'))
        );
    }

    /**
     * ⚠️ THE WILDCARDS ARE ESCAPED. Unescaped, a search for "%" is every row —
     * which is the one thing the cap exists to stop the page doing.
     */
    public function test_a_wildcard_is_a_character_and_not_a_wildcard(): void
    {
        $this->actingAs($this->superadmin)->get('/system/usage?q=%25&tier=' . WorkspacePicker::TIER_ALL)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('System/Usage')
                ->where('listNote', __('app.usage_workspace_none')));
    }

    /** An unknown tier falls back rather than 500ing, like the sort column. */
    public function test_an_unknown_tier_falls_back(): void
    {
        $this->actingAs($this->superadmin)->get('/system/usage?tier[]=nonsense')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page->component('System/Usage'));
        $this->actingAs($this->superadmin)->get('/system/usage?tier=nonsense')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page->component('System/Usage'));
    }

    /**
     * The picker asks this for more as somebody types — see
     * `resources/js/web/screens/System/Usage.tsx`'s own docblock on why this
     * endpoint replaced Tom Select instead of being replaced by it.
     *
     * ⚠️ IT ANSWERS WITH WHAT TO DRAW, JSON, UNCHANGED BY THE PORT. The kind
     * and the plan are worded by the server, so the browser needs no second
     * copy of five names in three locales, and `value`/`text` are Tom
     * Select's own field names, kept as-is so the container's own fetch reads
     * the same shape.
     */
    public function test_the_endpoint_answers_with_the_same_offer_the_page_renders(): void
    {
        $response = $this->actingAs($this->superadmin)
            ->getJson('/system/workspaces/picker?tier=' . WorkspacePicker::TIER_ALL . '&q=solo@example.test')
            ->assertOk();

        $response->assertJsonPath('capped', false);
        $response->assertJsonPath('workspaces.0.value', (string) $this->personal);
        $response->assertJsonPath('workspaces.0.text', 'Solo Trader');
        $response->assertJsonPath('workspaces.0.detail', 'solo@example.test');
        $response->assertJsonPath('workspaces.0.kind', __('app.usage_tier_personal_one'));
        $response->assertJsonPath('workspaces.0.plan', __('app.usage_plan_chip', ['plan' => __('app.plan_individual')]));
        $response->assertJsonCount(1, 'workspaces');
    }

    /** The filter narrows the endpoint exactly as it narrows the page. */
    public function test_the_endpoint_honours_the_tier(): void
    {
        $this->actingAs($this->superadmin)
            ->getJson('/system/workspaces/picker?tier=' . Plans::MAX . '&q=Solo')
            ->assertOk()
            ->assertJsonCount(0, 'workspaces');
    }

    /**
     * ⚠️ GATED BY BEING UNDER /system, and pinned because this list names every
     * customer and the address each personal workspace was signed up with.
     * 403 exactly, not merely "not 200".
     */
    public function test_the_endpoint_is_superadmin_only(): void
    {
        $this->actingAs(User::find(92))->getJson('/system/workspaces/picker')->assertStatus(403);
    }
}
