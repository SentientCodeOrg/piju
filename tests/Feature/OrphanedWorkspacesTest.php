<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\AccountDeletion;
use App\Services\OrphanedWorkspaces;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * System › Orphaned workspaces: the ones nobody is in.
 *
 * ⚠️ AN EMPTY WORKSPACE CANNOT WIND ITSELF UP, and that is what makes this a
 * page rather than a report. Every route that would — schedule the deletion,
 * cancel it, change the plan, invite somebody back — carries `tenant.admin`,
 * and a workspace whose last member has gone has no admin to satisfy it. The
 * row goes on being a customer record with boards and tasks under it.
 *
 * ⚠️ AND THE SUSPENDED HALF IS THE HALF WITH THE TESTS, the rule
 * {@see OrphanedSpacesTest} states one floor down: a suspension keeps every
 * row, role and roster so that lifting it puts people back exactly where they
 * were.
 */
class OrphanedWorkspacesTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    private int $alpha;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 801, 'name' => 'Boss', 'email' => 'boss@orgs.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Boss'],
            ['id' => 802, 'name' => 'Second', 'email' => 'second@orgs.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Second'],
            ['id' => 803, 'name' => 'Root', 'email' => 'root@orgs.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
        ]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Ltd', ownerId: 801);
        $provisioner->addMember($this->alpha, 802, 'member');
    }

    /**
     * A workspace with somebody in it is not orphaned, and must never be listed.
     *
     * ⚠️ ASSERTED ABOUT THIS WORKSPACE RATHER THAN ABOUT AN EMPTY LIST. The
     * suite's own fixture seeds a memberless "Test Org", which is a genuine
     * orphan by every rule this page states — so a test demanding nothing at
     * all be listed would be asserting about the fixture, not the product.
     */
    public function test_an_occupied_workspace_is_not_listed(): void
    {
        $this->assertNull($this->listed($this->alpha));
    }

    /**
     * ⚠️ THE CASE THAT WALKS PAST `AccountDeletion`. Erasing somebody takes
     * every workspace they were the ONLY member of, so what lands here is a
     * workspace with two people in it whose second one leaves — the roster can
     * empty a company without a word.
     */
    public function test_a_workspace_emptied_by_its_roster_is_listed(): void
    {
        $this->emptyIt($this->alpha);

        $row = $this->listed($this->alpha);

        $this->assertNotNull($row);
        $this->assertSame(OrphanedWorkspaces::REASON_NOBODY, $row['reason']);
        $this->assertSame('Alpha Ltd', $row['name']);
        $this->assertSame(0, $row['members']);
    }

    /** ⚠️ THE PRODUCT'S SUSPENSION: `users.is_active`, written by /system/users. */
    public function test_a_workspace_whose_people_the_product_suspended_says_so(): void
    {
        DB::connection('pgsql_provisioning')->table('users')
            ->whereIn('id', [801, 802])->update(['is_active' => false]);

        $row = $this->listed($this->alpha);

        $this->assertNotNull($row);
        $this->assertSame(OrphanedWorkspaces::REASON_SUSPENDED, $row['reason']);
        $this->assertSame(2, $row['members'], 'the roster is kept, which is what makes it recoverable');
    }

    /** ⚠️ AND THE WORKSPACE'S OWN: `tenant_users.suspended_at`, a different column. */
    public function test_a_workspace_whose_people_it_suspended_itself_says_so(): void
    {
        DB::connection('pgsql_provisioning')->table('tenant_users')
            ->where('tenant_id', $this->alpha)->update(['suspended_at' => now()]);

        $this->assertSame(OrphanedWorkspaces::REASON_SUSPENDED, $this->listed($this->alpha)['reason']);
    }

    /** One live member is enough, however many suspended ones there are beside them. */
    public function test_one_live_member_keeps_it_off_the_page(): void
    {
        DB::connection('pgsql_provisioning')->table('users')
            ->where('id', 802)->update(['is_active' => false]);

        $this->assertNull($this->listed($this->alpha));
    }

    /**
     * ⚠️ A PERSONAL WORKSPACE WHOSE PERSON IS NOT THERE IS ITS OWN ANSWER.
     * `tenants.personal_for_user_id` is declared `foreignId()` without
     * `constrained()`, so nothing cascaded; a complete erasure nulls it and
     * takes the workspace with the person, and a row still naming a missing
     * account is an erasure that stopped half way.
     */
    public function test_a_personal_workspace_whose_person_is_gone_is_its_own_reason(): void
    {
        $this->emptyIt($this->alpha);

        DB::connection('pgsql_provisioning')->table('tenants')
            ->where('id', $this->alpha)->update(['personal_for_user_id' => 802]);

        DB::table('users')->where('id', 802)->delete();

        $this->assertSame(OrphanedWorkspaces::REASON_DANGLING, $this->listed($this->alpha)['reason']);
    }

    // ── The page and its two verbs ──────────────────────────────────────────

    /**
     * The whole props array of an Inertia response, since every fact this
     * page shows now lives in a prop rather than in rendered HTML.
     *
     * ⚠️ THE PAGE IS REACT NOW, SO `getContent()`/`assertSee` PROVE NOTHING OF
     * THE ROW ITSELF. See dev-docs/2026-09-05-pijuapp-react-frontend.md §7 and
     * tests/Tasks/TaskTrashTest.php's own `listed()`/`prop()` for the pattern
     * this copies.
     *
     * @param TestResponse $response
     * @return array<string, mixed>
     */
    private function props(TestResponse $response): array
    {
        $props = [];

        $response->assertInertia(function (AssertableInertia $page) use (&$props): void {
            $page->component('System/Workspaces');
            $props = $page->toArray()['props'];
        });

        return $props;
    }

    /** The page draws the row, with the fact that decides the button: `verb`. */
    public function test_the_page_lists_an_orphan_and_offers_the_clock(): void
    {
        $this->emptyIt($this->alpha);

        $props = $this->props(
            $this->actingAs(User::findOrFail(803))->get('/system/workspaces')->assertOk()
        );

        $row = collect($props['workspaces'])->firstWhere('id', $this->alpha);

        $this->assertNotNull($row);
        $this->assertSame('Alpha Ltd', $row['name']);
        $this->assertSame('schedule', $row['verb']);
    }

    /**
     * ⚠️ THIS PAGE TOOK THE PICKER'S ADDRESS, AND A BROWSER MAY STILL BE
     * HOLDING A PAGE THAT SAYS SO. The Usage page bakes its `data-endpoint`
     * into the markup and the service worker keeps serving old HTML after a
     * deploy — AGENTS.md says to plan for that window — so the old address goes
     * on answering the picker for anything that asks for JSON. A page load
     * never does, which is what tells the two apart.
     */
    public function test_the_address_the_picker_used_still_answers_json(): void
    {
        $this->actingAs(User::findOrFail(803))
            ->getJson('/system/workspaces')
            ->assertOk()
            ->assertJsonStructure(['workspaces']);

        // ⚠️ THE ONE ASSERTION LEFT ON RAW HTML IN THIS FILE, AND DELIBERATELY
        // SO. `assertInertia()` alone would prove the RIGHT COMPONENT rendered
        // but not that a browser actually got markup rather than the picker's
        // JSON; the document's own `<title>` is the one thing Blade still
        // renders server-side for an Inertia screen (see
        // resources/views/inertia.blade.php), which the JSON payload has no
        // analog of at all.
        $this->actingAs(User::findOrFail(803))
            ->get('/system/workspaces')
            ->assertOk()
            ->assertSee(__('app.system_workspaces'));
    }

    /** ⚠️ AND NO VERB AT ALL ON THE RECOVERABLE ONE. */
    public function test_the_page_offers_no_clock_for_a_suspended_workspace(): void
    {
        DB::connection('pgsql_provisioning')->table('users')
            ->whereIn('id', [801, 802])->update(['is_active' => false]);

        $props = $this->props(
            $this->actingAs(User::findOrFail(803))->get('/system/workspaces')->assertOk()
        );

        $row = collect($props['workspaces'])->firstWhere('id', $this->alpha);

        $this->assertNotNull($row);
        $this->assertSame('Alpha Ltd', $row['name']);
        $this->assertNull($row['verb'], 'a suspended workspace was offered the clock');
    }

    /**
     * ⚠️ THE WRITE LANDS IN A WORKSPACE THE SUPERADMIN IS NOT IN, which is the
     * whole difficulty. `WorkspaceDeletion` moves the active tenant with
     * `TenantContext::actIn()`, and that returns in SILENCE for a tenant that is
     * not in the membership list — so without the context applied for it the
     * UPDATE is refused by the policy and reports nothing.
     */
    public function test_the_clock_starts_in_a_workspace_the_superadmin_is_not_in(): void
    {
        $this->emptyIt($this->alpha);

        $this->assertNotContains($this->alpha, TenantContext::membershipsFor(803));

        $this->actingAs(User::findOrFail(803))
            ->post('/system/workspaces/' . $this->alpha . '/schedule', ['name' => 'Alpha Ltd'])
            ->assertRedirect('/system/workspaces');

        $due = DB::connection('pgsql_reporting')->table('tenants')
            ->where('id', $this->alpha)->value('delete_after');

        $this->assertNotNull($due, 'the clock never started');
    }

    /** ⚠️ AND STOPPING IT IS THE ONE THING ONLY THIS PAGE CAN DO. */
    public function test_the_clock_can_be_stopped_again(): void
    {
        $this->emptyIt($this->alpha);

        $root = User::findOrFail(803);

        $this->actingAs($root)
            ->post('/system/workspaces/' . $this->alpha . '/schedule', ['name' => 'Alpha Ltd'])
            ->assertRedirect();

        $this->actingAs($root)
            ->post('/system/workspaces/' . $this->alpha . '/cancel')
            ->assertRedirect();

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('tenants')->where('id', $this->alpha)->value('delete_after')
        );
    }

    /**
     * ⚠️ THE VERB THAT UNDOES A DELETION HAS TO ASK THE SAME QUESTION THE ONE
     * THAT STARTS IT ASKS. Every workspace with a clock on it is NOT on this
     * page — most of them are healthy companies whose own admin pressed the
     * button on their own danger page — and this route takes an id, so a stray
     * post would call off a deletion a customer asked for and tell neither of
     * them.
     */
    public function test_stopping_the_clock_on_a_workspace_somebody_is_in_is_refused(): void
    {
        $this->emptyIt($this->alpha);

        $root = User::findOrFail(803);

        $this->actingAs($root)
            ->post('/system/workspaces/' . $this->alpha . '/schedule', ['name' => 'Alpha Ltd'])
            ->assertRedirect();

        // Somebody joins it again while the clock runs, exactly as an invited
        // person would.
        (new TenantProvisioner())->addMember($this->alpha, 801, 'admin');

        $this->actingAs($root)
            ->post('/system/workspaces/' . $this->alpha . '/cancel')
            ->assertRedirect();

        $this->assertNotNull(
            DB::connection('pgsql_reporting')->table('tenants')->where('id', $this->alpha)->value('delete_after'),
            'a deletion somebody else had asked for was called off from this page'
        );
        $this->assertSame(__('app.system_workspace_not_ours'), session('flash.message'));
    }

    /** ⚠️ AND A CLOCK THAT IS NOT RUNNING CANNOT BE STOPPED. */
    public function test_stopping_a_clock_that_is_not_running_says_so(): void
    {
        $this->emptyIt($this->alpha);

        $this->actingAs(User::findOrFail(803))
            ->post('/system/workspaces/' . $this->alpha . '/cancel')
            ->assertRedirect();

        $this->assertSame(__('app.system_workspace_not_due'), session('flash.message'));
    }

    /** ⚠️ AND A CLOCK ALREADY RUNNING IS NOT STARTED TWICE. */
    public function test_starting_a_clock_that_is_already_running_says_so(): void
    {
        $this->emptyIt($this->alpha);

        $root = User::findOrFail(803);

        $this->actingAs($root)
            ->post('/system/workspaces/' . $this->alpha . '/schedule', ['name' => 'Alpha Ltd'])
            ->assertRedirect();

        $due = DB::connection('pgsql_reporting')->table('tenants')
            ->where('id', $this->alpha)->value('delete_after');

        $this->actingAs($root)
            ->post('/system/workspaces/' . $this->alpha . '/schedule', ['name' => 'Alpha Ltd'])
            ->assertRedirect();

        $this->assertSame(__('app.system_workspace_already_due'), session('flash.message'));
        $this->assertSame(
            $due,
            DB::connection('pgsql_reporting')->table('tenants')->where('id', $this->alpha)->value('delete_after'),
            'the deadline moved on a second press'
        );
    }

    /** ⚠️ AND NEITHER VERB INVENTS A WORKSPACE. */
    public function test_neither_verb_acts_on_an_id_that_is_not_there(): void
    {
        $root = User::findOrFail(803);

        $this->actingAs($root)
            ->post('/system/workspaces/999999/schedule', ['name' => 'Whatever'])
            ->assertRedirect();
        $this->assertSame(__('app.system_workspace_unknown'), session('flash.message'));

        $this->actingAs($root)
            ->post('/system/workspaces/999999/cancel')
            ->assertRedirect();
        $this->assertSame(__('app.system_workspace_unknown'), session('flash.message'));
    }

    /**
     * ⚠️ THE WILDCARDS ARE ESCAPED, which nothing asserted. A term of "%" is
     * otherwise every workspace in the product and "_" every two-letter name —
     * on a page whose rows each carry a button that deletes a company.
     */
    public function test_the_search_narrows_and_its_wildcards_are_literal(): void
    {
        $this->emptyIt($this->alpha);

        $this->assertSame(
            ['Alpha Ltd'],
            array_column(app(OrphanedWorkspaces::class)->all('Alpha')['rows'], 'name')
        );

        $this->assertSame([], app(OrphanedWorkspaces::class)->all('%')['rows']);
        $this->assertSame([], app(OrphanedWorkspaces::class)->all('Nothing here')['rows']);
    }

    /** ⚠️ THE NAME IS TYPED, and a wrong one schedules nothing. */
    public function test_the_wrong_name_schedules_nothing(): void
    {
        $this->emptyIt($this->alpha);

        $this->actingAs(User::findOrFail(803))
            ->post('/system/workspaces/' . $this->alpha . '/schedule', ['name' => 'Something else'])
            ->assertRedirect();

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('tenants')->where('id', $this->alpha)->value('delete_after')
        );
    }

    /**
     * ⚠️ REFUSED IN THE CONTROLLER AND NOT ONLY IN THE MARKUP. A button that is
     * not drawn is not a rule: the form can be posted by hand, and the
     * workspace it would wind up is one people come back to.
     */
    public function test_a_suspended_workspace_is_refused_even_when_posted_by_hand(): void
    {
        DB::connection('pgsql_provisioning')->table('users')
            ->whereIn('id', [801, 802])->update(['is_active' => false]);

        $this->actingAs(User::findOrFail(803))
            ->post('/system/workspaces/' . $this->alpha . '/schedule', ['name' => 'Alpha Ltd'])
            ->assertRedirect();

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('tenants')->where('id', $this->alpha)->value('delete_after'),
            'a workspace whose people are suspended was scheduled for deletion'
        );
    }

    /** ⚠️ AND A WORKSPACE SOMEBODY IS STILL IN IS REFUSED TOO. */
    public function test_an_occupied_workspace_is_refused(): void
    {
        $this->actingAs(User::findOrFail(803))
            ->post('/system/workspaces/' . $this->alpha . '/schedule', ['name' => 'Alpha Ltd'])
            ->assertRedirect();

        $this->assertNull(
            DB::connection('pgsql_reporting')->table('tenants')->where('id', $this->alpha)->value('delete_after')
        );
    }

    /** ⚠️ AND A CUSTOMER REACHES NONE OF IT — the section is superadmin-only. */
    public function test_the_page_and_its_verbs_are_superadmin_only(): void
    {
        $reader = User::findOrFail(801);

        $this->actingAs($reader)->get('/system/workspaces')->assertForbidden();
        $this->actingAs($reader)
            ->post('/system/workspaces/' . $this->alpha . '/schedule', ['name' => 'Alpha Ltd'])
            ->assertForbidden();
        $this->actingAs($reader)
            ->post('/system/workspaces/' . $this->alpha . '/cancel')
            ->assertForbidden();
    }

    /**
     * ⚠️ AND THE ERASURE STILL TAKES THE ONES IT SHOULD. A workspace somebody
     * was the only member of goes with them, so it never reaches this page —
     * which is what keeps the page a list of the cases nothing else catches.
     */
    public function test_a_workspace_of_one_never_gets_here(): void
    {
        $only = (new TenantProvisioner())->workspace('Theirs Alone Ltd', ownerId: 802);

        app(AccountDeletion::class)->erase(802);

        $this->assertSame(
            0,
            (int) DB::connection('pgsql_reporting')->table('tenants')->where('id', $only)->count()
        );
        $this->assertNotContains($only, array_column(app(OrphanedWorkspaces::class)->all()['rows'], 'id'));
    }

    /**
     * The page's row for one workspace, or null when it is not listed.
     *
     * @param int $tenantId
     * @return array<string, mixed>|null
     */
    private function listed(int $tenantId): ?array
    {
        foreach (app(OrphanedWorkspaces::class)->all()['rows'] as $row) {
            if ($row['id'] === $tenantId) {
                return $row;
            }
        }

        return null;
    }

    /**
     * Take everybody out of it, the way the People page does.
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
