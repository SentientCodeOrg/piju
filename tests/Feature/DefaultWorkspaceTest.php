<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The default workspace: chosen in Settings, kept, and only a default.
 *
 * ⚠️ IT USED TO BE A SESSION VALUE AND NOTHING ELSE, so every sign-out put
 * the person back in the workspace with the lowest id. And it used to be
 * the only way to say which "My tasks" a task with no board went to; the
 * add-task box now offers one My tasks above the company boards, and this
 * is only the default for everything else.
 */
class DefaultWorkspaceTest extends TestCase
{
    private User $person;
    private int $alpha;
    private int $beta;

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 171, 'name' => 'In Two Orgs', 'email' => 'two@example.test', 'password' => 'x', 'email_verified_at' => now()],
        ]);
        $provisioner = new TenantProvisioner();
        // Alpha first, so "lowest id" and "the default" can differ.
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 171);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 171);
        // ⚠️ THE PERSONAL WORKSPACE EVERY ACCOUNT HAS. Signup makes one;
        // this fixture used to skip it, which let the old one-per-company
        // "My tasks" tests pass against a shape production never has.
        $provisioner->personalTenantFor(171, 'In Two Orgs');
        $this->person = User::find(171);
    }

    public function test_the_choice_made_in_settings_is_kept_and_used_by_the_next_session(): void
    {
        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->post('/account/workspaces/default', ['tenant_id' => $this->beta])
            // Back to the tab it was pressed on. The table has been on three
            // screens now — /settings/profile, then Settings › Workspace,
            // and back to the account — and the redirect moved with it each
            // time. This move is the one that had a reason beyond tidiness:
            // Settings › Workspace carries `tenant.admin`, so the control
            // was refused to anybody whose active workspace was one they did
            // not run, which is exactly who needs it.
            ->assertRedirect('/account/profile');

        $this->assertSame($this->beta, DefaultWorkspace::for(171));

        // A fresh session: no active_tenant_id at all.
        $this->flushSession();
        $this->actingAs($this->person)->get('/account/profile')->assertOk();

        $this->assertSame($this->beta, TenantContext::current()['active'], 'the stored default, not the lowest id');
        $this->assertSame($this->beta, (int) session('active_tenant_id'), 'and it is copied into the session');
    }

    /**
     * ⚠️ A MEMBER OF THEIR ACTIVE WORKSPACE CAN STILL MOVE THEIR DEFAULT, and
     * this is the whole reason the control left Settings › Workspace.
     *
     * The trap, in order: an admin of Beta mints a `member` invitation; the
     * invitee accepts it, and `InvitationController::accept()` writes
     * `active_tenant_id` so they land in what they came for. From that moment
     * their ACTIVE workspace is one they do not run — and every route under
     * `/settings/workspace` carries `tenant.admin`, which asks about exactly
     * that workspace. The tab was a 403, and so was the one control on it
     * that would have moved them back to their own. Nothing else writes the
     * choice, so it was not recoverable from any screen.
     *
     * Everybody has at least a personal workspace to move back to, which is
     * what this asserts they reach: the form is on a page they can open, and
     * the POST behind it is not gated on a role in a workspace the choice
     * is about leaving.
     */
    public function test_a_member_of_their_active_workspace_can_still_move_their_default_away(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 172, 'name' => 'Invitee', 'email' => 'invitee@example.test', 'password' => 'x'],
        ]);
        $invitee = User::findOrFail(172);
        // Their own workspace, which everybody has and which they run.
        $mine = (new TenantProvisioner())->personalTenantFor(172, 'Invitee');

        // Beta's admin mints a `member` invitation, from the page that mints
        // them — the link is flashed once and only its hash is kept.
        $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->beta])
            ->post('/workspace/' . $this->beta . '/people/add', ['role' => 'member'])
            ->assertRedirect();

        $token = basename((string) session('invitation_url'));

        // The invitee takes it, and lands in what they came for.
        $this->actingAs($invitee)->post('/join/' . $token)->assertRedirect('/');
        $this->assertSame($this->beta, (int) session('active_tenant_id'), 'landed in the workspace just joined');

        // ⚠️ THE PAGES THAT ACT ON AN WORKSPACE ARE STILL REFUSED, and that
        // is not the bug — the roster is the business of whoever pays. The bug
        // was that the remedy was behind the same door. The section's front
        // door admits them and hands them to the one page in it that is about
        // no workspace, which is where the remedy is drawn.
        $this->actingAs($invitee)->get('/workspace/people')->assertForbidden();
        $this->actingAs($invitee)->get('/workspace')->assertRedirect('/workspace/new');

        // ⚠️ REWRITTEN AGAINST THE PROPS. The form is Tier B now
        // (`WorkspacePicker`-adjacent React, not a Blade `<form>`); what this
        // controller promises is that `held` — "the reader's real workspaces,
        // without the provisional id-0 row" — carries BOTH of the invitee's:
        // the one they just landed in (Beta, active) and their own (mine,
        // not active), which is the row a "make this my default" control
        // would act on.
        $this->actingAs($invitee)->get('/workspace/new')
            ->assertOk()
            ->assertInertia(function (AssertableInertia $page) use ($mine): void {
                $page->component('App/Workspace/New')->etc();

                $held = collect($page->toArray()['props']['held']);
                $this->assertCount(2, $held, 'the provisional row must not be among them');

                $mineRow = $held->firstWhere('id', $mine);
                $this->assertNotNull($mineRow, 'the invitee\'s own workspace was not offered as a default');
                $this->assertSame('Invitee', $mineRow['name']);
                $this->assertFalse($mineRow['active']);

                $betaRow = $held->firstWhere('id', $this->beta);
                $this->assertNotNull($betaRow);
                $this->assertTrue($betaRow['active'], 'the workspace just joined is the one active now');
            });

        $this->actingAs($invitee)
            ->post('/account/workspaces/default', ['tenant_id' => $mine, 'from' => 'workspace'])
            ->assertRedirect('/workspace?workspace=' . $mine);

        $this->assertSame($mine, DefaultWorkspace::for(172), 'kept, so the next sign-in lands there too');
        $this->assertSame($mine, (int) session('active_tenant_id'));
    }

    /** A default naming a workspace the person has since left falls back. */
    public function test_a_stale_default_falls_back_to_the_first_membership(): void
    {
        DefaultWorkspace::set(171, 999999);

        $this->actingAs($this->person)->get('/account/profile')->assertOk();

        $this->assertSame($this->alpha, TenantContext::current()['active']);
    }

    public function test_the_api_uses_the_default_when_no_header_names_one(): void
    {
        DefaultWorkspace::set(171, $this->beta);
        $token = $this->person->createToken('probe')->plainTextToken;

        $this->getJson('/api/v1/tasks/sync', ['Authorization' => 'Bearer ' . $token])
            ->assertOk()
            ->assertHeader('X-Tenant-Id', (string) $this->beta);
    }

    /** ⚠️ ONE "MY TASKS", ABOVE EVERY WORKSPACE — not one per company workspace. */
    public function test_the_add_task_box_offers_one_my_tasks_above_the_workspaces(): void
    {
        DefaultWorkspace::set(171, $this->beta);

        $personalTenant = (int) (DB::connection('pgsql_reporting')
            ->table('tenants')
            ->where('personal_for_user_id', 171)
            ->value('id') ?? 0);
        $this->assertNotSame(0, $personalTenant, 'every account has a personal workspace');

        $personals = $this->actingAs($this->person)
            ->getJson('/quick-add/boards')
            ->assertOk()
            ->json('personals');

        $this->assertCount(1, $personals);
        $this->assertNull($personals[0]['workspace'], 'no workspace heading — it sits above the company groups');
        $this->assertTrue($personals[0]['default']);
        $this->assertSame($personalTenant, $personals[0]['tenant_id']);
    }

    /**
     * ⚠️ WHICH WORKSPACE'S BOARDS THE BOX DRAWS FIRST. The picker groups by
     * workspace, so it has to be told which group goes on top — the lens
     * the reader last chose, and the default workspace when there is none.
     */
    public function test_the_add_task_box_puts_the_workspace_being_looked_at_first(): void
    {
        DefaultWorkspace::set(171, $this->beta);

        $answer = $this->actingAs($this->person)
            ->getJson('/quick-add/boards')->assertOk();

        $this->assertSame($this->beta, $answer->json('preferred'), 'the default, with no lens chosen');

        // The lens wins while one is set — the box is opened over a page
        // narrowed to one workspace.
        $answer = $this->actingAs($this->person)
            ->withSession([\App\Http\Middleware\RemembersWorkspaceLens::SESSION_KEY => $this->alpha])
            ->getJson('/quick-add/boards')->assertOk();

        $this->assertSame($this->alpha, $answer->json('preferred'));
    }

    public function test_a_remembered_workspace_they_are_not_in_orders_nothing(): void
    {
        // Ordering only, and never believed on its own: an id outside the
        // membership list falls back to the default.
        $answer = $this->actingAs($this->person)
            ->withSession([\App\Http\Middleware\RemembersWorkspaceLens::SESSION_KEY => 999999])
            ->getJson('/quick-add/boards')->assertOk();

        $this->assertSame(TenantContext::current()['active'], $answer->json('preferred'));
    }

    public function test_every_board_says_which_workspace_it_is_in(): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->beta);
        $space = (int) DB::table('spaces')->insertGetId([
            'name' => 'Beta board', 'visibility' => 'tenant', 'owner_user_id' => 171, 'created_by' => 171,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $boards = $this->actingAs($this->person)
            ->getJson('/quick-add/boards')->assertOk()->json('boards');

        $mine = collect($boards)->firstWhere('id', $space);

        $this->assertNotNull($mine, 'the board is offered');
        // ⚠️ THE ID, NOT ONLY THE NAME: the panel buckets by it, and two
        // workspaces may be called the same thing.
        $this->assertSame($this->beta, $mine['tenant_id']);
        $this->assertSame('Beta Org', $mine['workspace']);
    }

    public function test_a_task_with_no_board_lands_on_the_personal_workspace_even_when_a_company_is_named(): void
    {
        $personalTenant = (int) (DB::connection('pgsql_reporting')
            ->table('tenants')
            ->where('personal_for_user_id', 171)
            ->value('id') ?? 0);

        $response = $this->actingAs($this->person)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->postJson('/personal/items', ['title' => 'Filed personally', 'tenant_id' => $this->beta]);

        $response->assertOk();

        $space = DB::connection('pgsql_reporting')->table('spaces')->where('id', $response->json('space_id'))->first(['tenant_id', 'personal_user_id']);

        $this->assertSame($personalTenant, (int) $space->tenant_id, 'tenant_id on the create is ignored — My tasks is one board');
        $this->assertSame(171, (int) $space->personal_user_id);
        $this->assertSame(
            $personalTenant,
            (int) DB::connection('pgsql_reporting')->table('tasks')->where('id', $response->json('task_id'))->value('tenant_id')
        );
    }

    public function test_a_task_with_no_board_lands_on_the_personal_workspace(): void
    {
        DefaultWorkspace::set(171, $this->beta);
        $this->flushSession();

        $personalTenant = (int) (DB::connection('pgsql_reporting')
            ->table('tenants')
            ->where('personal_for_user_id', 171)
            ->value('id') ?? 0);

        $response = $this->actingAs($this->person)
            ->postJson('/personal/items', ['title' => 'Filed by default']);

        $response->assertOk();

        $this->assertSame(
            $personalTenant,
            (int) DB::connection('pgsql_reporting')->table('tasks')->where('id', $response->json('task_id'))->value('tenant_id')
        );
    }
}
