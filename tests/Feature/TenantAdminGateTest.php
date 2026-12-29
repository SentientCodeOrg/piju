<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use App\Support\Tenancy\TenantContext;
use App\Support\Tenancy\TenantRole;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Whoever runs THIS workspace, and nobody else.
 *
 * `tenant_users.role` has held `admin | member` since the tenancy tables were
 * created and nothing read it — no middleware, no helper, no navigation gate.
 * Settings, billing and creating teams are the admin's; every one of them was
 * open to every member. This is the gate, and the four facts it has to get
 * right.
 *
 * ⚠️ THE ROUTE IS DEFINED HERE, because the application does not carry one yet
 * — the sections this gates are moved onto it in the next phase. Testing the
 * middleware through a fixture route is the only way to pin its behaviour
 * before there is a screen behind it, and it exercises the real `web` stack, so
 * `SetTenantContext` runs exactly as it will in production.
 */
class TenantAdminGateTest extends TestCase
{
    private const PATH = '/test-fixtures/tenant-admin-gate';

    private User $owner;
    private User $member;
    private User $superadmin;

    /** Runs one workspace, works in the other. */
    private User $both;

    private int $alpha;
    private int $beta;

    protected function setUp(): void
    {
        parent::setUp();

        Route::middleware(['web', 'tenant.admin'])
            ->get(self::PATH, fn (): string => 'through');

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 91, 'name' => 'Owner', 'email' => 'owner@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Owner'],
            ['id' => 92, 'name' => 'Member', 'email' => 'member@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Member'],
            ['id' => 93, 'name' => 'Root', 'email' => 'root@example.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root'],
            ['id' => 94, 'name' => 'Both', 'email' => 'both@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Both'],
            ['id' => 95, 'name' => 'Beta Owner', 'email' => 'betaowner@example.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Beta Owner'],
        ]);

        $provisioner = new TenantProvisioner();

        // The provisioner makes the owner an admin; everybody else is added.
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 91);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 95);

        $provisioner->addMember($this->alpha, 92, 'member');
        $provisioner->addMember($this->alpha, 93, 'member');

        // ⚠️ ADMIN IN ALPHA, MEMBER IN BETA. The one person who proves the
        // answer is about a workspace rather than about a user.
        $provisioner->addMember($this->alpha, 94, 'admin');
        $provisioner->addMember($this->beta, 94, 'member');

        $this->owner = User::find(91);
        $this->member = User::find(92);
        $this->superadmin = User::find(93);
        $this->both = User::find(94);
    }

    public function test_an_admin_is_let_through(): void
    {
        $this->actingAs($this->owner)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get(self::PATH)
            ->assertOk()
            ->assertSee('through');
    }

    public function test_a_member_is_refused(): void
    {
        $this->actingAs($this->member)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get(self::PATH)
            ->assertForbidden();
    }

    public function test_a_guest_is_refused(): void
    {
        $this->get(self::PATH)->assertForbidden();
    }

    /**
     * ⚠️ THE FREE-SEAT RULE, FROM THE OTHER SIDE. A tenant admin is billed only
     * once they join a team, so the two roles must never imply each other:
     * platform staff who happen to be a member of a workspace do not run
     * it, and the middleware asks `tenant_users.role` rather than
     * `users.is_superadmin`. EnsureSuperadmin's docblock states the same rule
     * facing the other way.
     */
    public function test_a_superadmin_is_not_a_tenant_admin(): void
    {
        $this->actingAs($this->superadmin)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get(self::PATH)
            ->assertForbidden();
    }

    /**
     * ⚠️ BOTH DIRECTIONS, WITH ONE PERSON. Asserting only that the admin gets
     * in would pass for a gate that answered "is this user an admin ANYWHERE",
     * which is the mistake worth catching: it would hand somebody another
     * workspace's billing screen on the strength of running their own.
     */
    public function test_the_answer_follows_the_active_workspace(): void
    {
        $this->actingAs($this->both)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get(self::PATH)
            ->assertOk();

        $this->actingAs($this->both)
            ->withSession(['active_tenant_id' => $this->beta])
            ->get(self::PATH)
            ->assertForbidden();
    }

    /**
     * The navigation filter and the middleware must answer from one fact, or a
     * tab is drawn for somebody its destination will refuse.
     *
     * ⚠️ AND THE FACT IS THE WORKSPACE THE REQUEST ARRIVED IN, not the one a
     * row has since moved the connection to. The middleware runs before the
     * controller; every view runs after it, and on a board in Beta the task
     * seam has already called actIn(Beta). A helper that followed the move
     * answered "not an admin" for somebody `tenant.admin` had just let
     * through — and, for an admin of Beta browsing Alpha, drew links to pages
     * that answer for Alpha and 403. This test used to pin the opposite: that
     * the helper follows actIn(). TenantRole::isAdmin() still does, because a
     * write that follows a row must ask about that row.
     */
    public function test_the_helper_answers_what_the_middleware_reads(): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->actingAs($this->both);

        $this->assertTrue(isTenantAdmin());
        $this->assertTrue(TenantRole::isAdmin());
        $this->assertTrue(TenantRole::isAdminOfSession());
        $this->assertSame($this->alpha, TenantContext::applied());

        TenantContext::actIn($this->beta);

        // The connection is Beta's now, and the row-following question says so.
        $this->assertFalse(TenantRole::isAdmin());
        // The helper and the middleware's question still answer for Alpha,
        // where the request arrived and where every link they gate lands.
        $this->assertTrue(isTenantAdmin());
        $this->assertTrue(TenantRole::isAdminOfSession());
        $this->assertSame($this->alpha, TenantContext::applied());

        // And the other way round: arriving in Beta, an actIn() back to Alpha
        // makes them an admin of the row and of nothing the links reach.
        TenantContext::apply([$this->alpha, $this->beta], $this->beta);
        $this->assertFalse(isTenantAdmin());
        TenantContext::actIn($this->alpha);
        $this->assertTrue(TenantRole::isAdmin());
        $this->assertFalse(isTenantAdmin());
    }

    /**
     * ⚠️ THE AFFORDANCE AND THE GATE, ASSERTED AS A PAIR. Either one alone
     * passes while they disagree, which is the whole failure: the page decides
     * whether to draw the Invite control and the POST decides whether to accept
     * it, and until they were folded into one reader those were two queries in
     * two classes on two connections that agreed by luck.
     *
     * ⚠️ BOTH WORKSPACES, WITH ONE PERSON. A test that only checked the
     * workspace they run would pass for a page that drew the control on
     * every row.
     *
     * ⚠️ ON THE WORKSPACE TAB, WHICH IS WHERE BOTH MOVED. This asked
     * `/account/profile` and `/account/profile/workspaces/{tenant}/invite`
     * while the list and the form were on the profile tab for want of anywhere
     * else. `/workspace/people` is that somewhere; the pair being asserted
     * is unchanged.
     */
    public function test_the_invite_control_is_drawn_exactly_where_the_post_is_accepted(): void
    {
        // ⚠️ TWO REQUESTS NOW, AND THE REASON IS THE NOTE ABOVE. The Blade page
        // named both workspaces' POST paths in one document, so one GET could
        // see both answers. `/workspace/people` is React (work surfaces page
        // 14) and is about ONE workspace at a time: the control is drawn from
        // `canEdit`, and the path it posts to is built in the browser from
        // `workspaceId`. Asking only the workspace they run would pass for a
        // page that offered the control in every workspace — which is exactly
        // what this test exists to catch — so both are asked.
        $this->actingAs($this->both)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/workspace/people?workspace=' . $this->alpha)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/People')
                ->where('workspaceId', $this->alpha)
                ->where('canEdit', true));

        $this->actingAs($this->both)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/workspace/people?workspace=' . $this->beta)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/People')
                ->where('workspaceId', $this->beta)
                ->where('canEdit', false));

        $this->actingAs($this->both)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->post('/workspace/' . $this->alpha . '/people/add', ['role' => 'member'])
            ->assertRedirect();

        $this->actingAs($this->both)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->post('/workspace/' . $this->beta . '/people/add', ['role' => 'member'])
            ->assertForbidden();
    }

    /**
     * The three readers that used to exist now answer from one query, so the
     * one that seeds the memo and the one that reads a pair must agree.
     */
    public function test_the_list_and_the_pair_answer_the_same(): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->actingAs($this->both);

        $this->assertSame([$this->alpha], TenantRole::adminTenantIds());

        // Seeded by the call above rather than read again — and still right.
        $this->assertTrue(TenantRole::isAdminOf($this->alpha, 94));
        $this->assertFalse(TenantRole::isAdminOf($this->beta, 94));
    }

    /**
     * The workspace's settings, gated as a group — the shape /system already
     * uses. Reminders is a page of the section like Teams and AI assist.
     *
     * ⚠️ THE WRITES TOO, NOT ONLY THE PAGES. A gate that hides a screen and
     * leaves the URLs it posts to open is the failure app/Helpers/gates.php
     * names in as many words, and it is invisible to any test that only opens
     * pages.
     */
    public function test_the_settings_section_is_the_workspaces_and_a_member_gets_none_of_it(): void
    {
        foreach (['/workspace/teams', '/workspace/reminders', '/workspace/ai'] as $path) {
            $this->actingAs($this->owner)
                ->withSession(['active_tenant_id' => $this->alpha])
                ->get($path)
                ->assertOk();

            $this->actingAs($this->member)
                ->withSession(['active_tenant_id' => $this->alpha])
                ->get($path)
                ->assertForbidden();
        }

        $this->actingAs($this->member)
            ->withSession(['active_tenant_id' => $this->alpha])
            ->post('/teams', ['name' => 'Smuggled'])
            ->assertForbidden();

        $this->assertDatabaseMissing('teams', ['name' => 'Smuggled']);
    }

    /**
     * ⚠️ THE ACCOUNT IS NOT GATED, and asserting that is the other half of the
     * split: a member who can reach none of the workspace's settings must
     * still reach every one of their own, or the move traded one wrong bar for
     * another.
     */
    public function test_a_member_still_has_every_one_of_their_own_settings(): void
    {
        foreach ([
            '/account/profile',
            '/account/security',
            '/account/notifications',
            '/account/new-tasks',
            '/account/goals',
            '/account/focus',
            '/account/appearance',
            '/account/calendar-feeds',
            '/account/email',
        ] as $path) {
            $this->actingAs($this->member)
                ->withSession(['active_tenant_id' => $this->alpha])
                ->get($path)
                ->assertOk();
        }
    }

    /** The old URLs are bookmarks, and they still land somewhere. */
    public function test_the_settings_urls_that_moved_redirect_permanently(): void
    {
        foreach (['profile', 'security', 'notifications', 'goals', 'email'] as $tab) {
            $this->actingAs($this->member)
                ->withSession(['active_tenant_id' => $this->alpha])
                ->get('/settings/' . $tab)
                ->assertStatus(301)
                ->assertRedirect('/account/' . $tab);
        }
    }

    /**
     * ⚠️ THE MEMO IS KEYED BY (TENANT, USER), AND THAT IS WHAT MAKES actIn()
     * SAFE. `actIn()` moves the active workspace per row, mid-request, so a
     * cache keyed by the request would answer the first row's workspace for
     * every row after it — the mistake TaskAccessService's grant cache already
     * records. Read Alpha first so the entry exists, then move: a wrong key
     * returns the Alpha answer for Beta.
     */
    public function test_the_memo_does_not_survive_a_move_between_workspaces(): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $this->actingAs($this->both);

        $this->assertTrue(TenantRole::isAdmin());

        TenantContext::actIn($this->beta);
        $this->assertFalse(TenantRole::isAdmin());

        TenantContext::actIn($this->alpha);
        $this->assertTrue(TenantRole::isAdmin());
    }
}
