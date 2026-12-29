<?php

namespace Tests\Feature;

use App\Models\Team;
use App\Models\User;
use App\Services\TaskRuleViolation;
use App\Services\TaskTeamService;
use App\Services\TenantProvisioner;
use App\Services\WorkspaceImage;
use App\Support\Tenancy\DefaultWorkspace;
use App\Support\Tenancy\Membership;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * Settings › Workspace: the name, the plan, and the limits the plan means.
 *
 * Four properties, and the last two are the ones that would go wrong quietly:
 *
 *  1. **The tenant role decides, not membership.** Every other org-wide tab was
 *     writable by any member until 2026-09-02; this one is born with the check,
 *     and the check is asked about the workspace in the PAYLOAD rather than
 *     the one in the session — the distinction that matters for somebody who
 *     runs one workspace and merely belongs to another.
 *  2. **A write reaches a workspace the session is not in.** `tenants` is
 *     protected on its own `id`, so its UPDATE policy's WITH CHECK is
 *     `id = app.tenant_id`: without `TenantContext::actIn()` the rename is
 *     refused by Postgres, and with a missing `tenant_id` it would rename the
 *     wrong workspace instead. Both halves are pinned here.
 *  3. **A plan is not a label.** Changing it rewrites `max_teams` and
 *     `max_admins`, which is what every limit check reads. A plan changed
 *     without them is the failure that looks exactly like success.
 *  4. **The limits actually refuse.** Both columns were written at signup and
 *     read by nothing at all until now, so the tests that matter are the two
 *     that watch a create and a roster add being turned away.
 */
class WorkspaceSettingsTest extends TestCase
{
    use \Tests\Concerns\BuildsTaskSchema;

    public function test_the_tab_offers_a_name_and_a_plan_to_an_admin(): void
    {
        // ⚠️ REWRITTEN AGAINST THE PROPS. The name and plan forms are Tier A
        // React now, so the hidden `tenant_id` field, the rename button and
        // the plan's save button are Tier A concerns — what this controller
        // actually promises is the DATA those controls act on:
        // `workspaceId` (what the hidden field used to carry), `workspace`
        // (the name and plan on screen), `canEdit` (whether they are drawn at
        // all) and `plans` (the catalogue the plan cards are built from).
        $this->actingAs($this->provenAdmin('boss'))
            ->get('/workspace')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('workspaceId', self::TENANT)
                ->where('workspace.id', self::TENANT)
                ->where('workspace.name', 'Test Org')
                ->where('workspace.plan', Plans::MAX)
                ->where('canEdit', true)
                // ⚠️ THE SERVER'S OWN ANSWER, NEVER A LITERAL PINNED HERE. A
                // hard-coded `'image/png,image/jpeg,image/webp'` would pass
                // even after the picker and `WorkspaceImage::acceptAttribute()`
                // drifted apart — which is exactly what happened before this
                // prop existed: GIF is a real decoder in `SquarePhoto::DECODERS`
                // and the file dialog refused it anyway.
                ->where('imageAccept', WorkspaceImage::acceptAttribute())
                ->has('plans', 3));
    }

    /**
     * ⚠️ A MEMBER SEES NONE OF THIS SECTION'S PAGES, and reaches exactly one:
     * the create, which is about no workspace at all. The section's rule is
     * still that every route acting ON a workspace asks `tenant.admin` —
     * what changed is the front door. `/workspace` is the fixed path the
     * rail item points at, so refusing it outright hid the create from the only
     * person it was written for: somebody who works at a company as a member
     * and wants a company of their own. The GET admits them and sends them
     * there; the four tabs beside it still refuse.
     */
    public function test_a_member_is_sent_to_the_only_page_here_that_is_theirs(): void
    {
        $member = $this->admin('bystander');

        $this->actingAs($member)
            ->get('/workspace')
            ->assertRedirect('/workspace/new');

        $this->actingAs($member)
            ->get('/workspace/new')
            ->assertOk();

        foreach (['/workspace/people', '/workspace/teams', '/workspace/ai', '/workspace/payments'] as $path) {
            $this->actingAs($member)->get($path)->assertForbidden();
        }
    }

    /**
     * ⚠️ AND THE SUB-NAV DRAWS NO TAB FOR THEM. Presentation only — the four
     * routes above refuse regardless — but five pills that answer 403 are five
     * invitations to find that out one at a time. The create button beside the
     * picker is what a member is offered, and it is the page they are on.
     *
     * ⚠️ REPOINTED AT THE `chrome` PROPS. `components/section-sidebar
     * .blade.php` is deleted, and `resources/views/inertia.blade.php`'s
     * `#app` is now a static, `aria-hidden` skeleton with no ids at all — see
     * that view's own docblock — so `id="workspace-page-*"` never reaches
     * this response's HTML for anybody, member or admin. The sidebar is
     * React's alone now, drawing `App\Services\Chrome::section()`'s
     * `chrome.section` prop (`SectionLayoutTest` pins the full contract), and
     * that method's workspace branch only ever appends a row inside
     * `if (isTenantAdmin())` — a member never enters it, so `rows` comes back
     * `[]` rather than a filtered six. An empty array cannot draw a row
     * regardless of what the renderer does with it, so this still proves no
     * tab reaches a member; the foot (the create page, which is about no
     * workspace at all) is still there. What this does NOT prove is that
     * `SectionSidebar.tsx` actually renders the foot correctly on screen —
     * that is `SectionSidebar.test.tsx`'s job
     * ("renders the one foot item, lit by lit.keys like any other"), not
     * this suite's.
     */
    public function test_the_tabs_are_not_drawn_for_a_member(): void
    {
        $this->actingAs($this->admin('bystander'))
            ->get('/workspace/new')
            ->assertOk();

        $section = app(\App\Services\Chrome::class)->props(request())['section'];

        $this->assertSame([], $section['rows'], 'a member was offered a workspace tab');
        $this->assertNotNull($section['foot']);
        $this->assertSame('workspace-page-new', $section['foot']['id']);
    }

    /**
     * ⚠️ TWO GATES ANSWER THIS, AND BOTH ARE MEANT. `tenant.admin` on the route
     * refuses a member before the controller runs; the controller asks again
     * about the workspace in the PAYLOAD, which is the case the middleware
     * cannot see. `test_an_workspace_the_reader_is_not_in_is_refused` is the
     * second half.
     */
    public function test_a_member_may_neither_rename_nor_change_the_plan(): void
    {
        $member = $this->admin('bystander');

        $this->actingAs($member)
            ->post('/workspace', ['tenant_id' => self::TENANT, 'name' => 'Theirs Now'])
            ->assertForbidden();

        $this->actingAs($member)
            ->post('/workspace/plan', ['tenant_id' => self::TENANT, 'plan' => Plans::INDIVIDUAL])
            ->assertForbidden();

        $this->assertSame('Test Org', $this->row()->name);
        $this->assertSame(Plans::MAX, $this->row()->plan);
    }

    public function test_an_admin_renames_the_workspace(): void
    {
        $this->actingAs($this->provenAdmin('boss'))
            ->post('/workspace', ['tenant_id' => self::TENANT, 'name' => 'Renamed Ltd'])
            ->assertRedirect();

        $this->assertSame('Renamed Ltd', $this->row()->name);
    }

    /**
     * ⚠️ THE PLAN AND ITS TWO LIMITS MOVE TOGETHER. This is the assertion that
     * would still pass if `plan` alone were written — which is why both columns
     * are named rather than the label being checked on the next page load.
     */
    public function test_changing_the_plan_rewrites_both_limit_columns(): void
    {
        $this->actingAs($this->provenAdmin('boss'))
            ->post('/workspace/plan', ['tenant_id' => self::TENANT, 'plan' => Plans::PLUS])
            ->assertRedirect();

        $row = $this->row();

        $this->assertSame(Plans::PLUS, $row->plan);
        $this->assertSame(Plans::maxTeams(Plans::PLUS), (int) $row->max_teams);
        // ⚠️ NULL SURVIVES THE READ, and a cast is what would hide it. Plus has
        // no seat ceiling — the price is per person — and `(int) null` is 0,
        // which on this column means the opposite: none at all.
        $this->assertNull($row->max_admins, 'The unlimited seat allowance was stored as a number.');
        $this->assertNull(Plans::maxAdmins(Plans::PLUS));
    }

    /**
     * ⚠️ NOTHING IS DELETED TO MAKE A PLAN FIT. The workspace stays where it
     * was, over nothing, and the admin is told both numbers.
     */
    public function test_a_plan_too_small_for_what_is_in_use_is_refused(): void
    {
        $boss = $this->provenAdmin('boss');
        $this->teamNamed('Engineering', $boss);

        $this->actingAs($boss)
            ->post('/workspace/plan', ['tenant_id' => self::TENANT, 'plan' => Plans::INDIVIDUAL])
            ->assertRedirect();

        $row = $this->row();

        $this->assertSame(Plans::MAX, $row->plan, 'The plan moved despite a team standing in the way.');
        $this->assertSame(50, (int) $row->max_teams);
    }

    /** A personal workspace never has members: only Individual is accepted, and the row stays put. */
    public function test_a_personal_workspace_stays_on_the_individual_plan(): void
    {
        $boss = $this->provenAdmin('boss');
        DB::table('tenants')->where('id', self::TENANT)->update([
            'personal_for_user_id' => $boss->id, 'plan' => Plans::INDIVIDUAL,
            'max_teams' => 0, 'max_admins' => 1,
        ]);

        foreach ([Plans::PLUS, Plans::MAX] as $plan) {
            $this->actingAs($boss)
                ->post('/workspace/plan', ['tenant_id' => self::TENANT, 'plan' => $plan])
                ->assertRedirect();

            $row = $this->row();
            $this->assertSame(Plans::INDIVIDUAL, $row->plan);
            $this->assertSame(0, (int) $row->max_teams);
            $this->assertSame(1, (int) $row->max_admins);
        }

        $this->actingAs($boss)
            ->post('/workspace/plan', ['tenant_id' => self::TENANT, 'plan' => Plans::INDIVIDUAL])
            ->assertRedirect();
        $this->assertSame(Plans::INDIVIDUAL, $this->row()->plan);
    }

    /** Teams would be empty in a personal workspace, so none is made even on a plan that allows them. */
    public function test_a_personal_workspace_cannot_make_a_team(): void
    {
        $boss = $this->provenAdmin('boss');
        DB::table('tenants')->where('id', self::TENANT)->update(['personal_for_user_id' => $boss->id]);

        $this->actingAs($boss)
            ->postJson('/teams', ['name' => 'Nobody'])
            ->assertStatus(422)
            ->assertJsonPath('success', false);

        $this->assertSame(0, (int) DB::table('teams')->where('tenant_id', self::TENANT)->count());
    }

    /** A personal workspace is "Personal workspace": no People or Teams tab (a kept link lands on General), no Payments while free. */
    public function test_a_personal_workspace_reads_as_personal_workspace(): void
    {
        $boss = $this->provenAdmin('boss');
        DB::table('tenants')->where('id', self::TENANT)->update([
            'personal_for_user_id' => $boss->id, 'plan' => Plans::INDIVIDUAL, 'max_teams' => 0, 'max_admins' => 1,
        ]);

        $this->actingAs($boss)->get('/workspace/teams')->assertRedirect('/workspace?workspace=' . self::TENANT);
        $this->actingAs($boss)->get('/workspace/people')->assertRedirect('/workspace?workspace=' . self::TENANT);
        $this->actingAs($boss)->get('/workspace/payments')->assertRedirect('/workspace?workspace=' . self::TENANT);

        $this->actingAs($boss)->get('/workspace')->assertOk()->assertInertia(function (AssertableInertia $page): void {
            $section = $page->toArray()['props']['chrome']['section'];
            $keys = array_column($section['rows'][0]['items'], 'key');

            $this->assertSame(__('app.personal_workspace'), $section['title']);
            $this->assertSame(['workspace-general', 'workspace-reminders', 'workspace-ai'], $keys);
            $page->where('text.personalInviteHeading', __('app.personal_invite_heading'));

            // The settings search offers only the pages this workspace shows, under its own title.
            $hits = array_column($page->toArray()['props']['settings']['index'], null, 'href');
            $this->assertArrayHasKey(url('/workspace') . '#workspace-name', $hits);
            $this->assertStringStartsWith(__('app.personal_workspace') . ' › ', $hits[url('/workspace') . '#workspace-name']['where']);
            foreach (['/workspace/people#workspace-people', '/workspace/teams#teams', '/workspace/payments#workspace-payments-plan', '/workspace#workspace-plan'] as $gone) {
                $this->assertArrayNotHasKey(url($gone), $hits);
            }
        });
    }

    public function test_pages_for_hides_payments_only_on_a_free_personal_workspace(): void
    {
        $this->assertSame(['general', 'reminders', 'ai'], array_keys(\App\Services\WorkspaceSection::pagesFor(true, Plans::INDIVIDUAL)));
        $this->assertSame(['general', 'reminders', 'ai', 'payments'], array_keys(\App\Services\WorkspaceSection::pagesFor(true, Plans::PLUS)));
        $this->assertSame(array_keys(\App\Services\WorkspaceSection::pages()), array_keys(\App\Services\WorkspaceSection::pagesFor(false, Plans::INDIVIDUAL)));
    }

    public function test_a_personal_workspace_refuses_a_nonprofit_application(): void
    {
        $boss = $this->provenAdmin('boss');
        DB::table('tenants')->where('id', self::TENANT)->update(['personal_for_user_id' => $boss->id]);

        $this->actingAs($boss)->post('/workspace/nonprofit', [
            'tenant_id' => self::TENANT, 'organisation_name' => 'Rete Felina APS', 'country' => 'it',
            'registry' => 'RUNTS', 'registration_number' => '123456',
            'proof' => \Illuminate\Http\UploadedFile::fake()->create('estratto.pdf', 120, 'application/pdf'),
        ])->assertRedirect();

        $this->assertNull($this->row()->waiver_status);
    }

    /** The data migration moves personal rows down to Individual and leaves one that has a team. */
    public function test_the_migration_puts_personal_workspaces_back_on_individual(): void
    {
        $boss = $this->provenAdmin('boss');
        $other = $this->tenantAdmin('other');
        $stay = (int) DB::connection('pgsql_provisioning')->table('tenants')->insertGetId([
            'name' => 'Has team', 'personal_for_user_id' => $other->id, 'plan' => Plans::PLUS,
            'max_teams' => 3, 'max_admins' => null, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('tenants')->where('id', self::TENANT)->update([
            'personal_for_user_id' => $boss->id, 'plan' => Plans::MAX, 'max_teams' => null, 'max_admins' => null,
        ]);
        TenantContext::apply([$stay], $stay);
        DB::table('teams')->insert(['tenant_id' => $stay, 'name' => 'T', 'created_by' => $other->id, 'created_at' => now(), 'updated_at' => now()]);
        TenantContext::clear();

        (require base_path('database/migrations/2026_09_30_100000_personal_workspaces_stay_individual.php'))->up();

        $limits = Plans::limits(Plans::INDIVIDUAL);
        $row = $this->row();
        $this->assertSame(Plans::INDIVIDUAL, $row->plan);
        $this->assertSame($limits['max_teams'], (int) $row->max_teams);
        $this->assertSame($limits['max_admins'], (int) $row->max_admins);
        $this->assertSame(Plans::PLUS, DB::connection('pgsql_provisioning')->table('tenants')->where('id', $stay)->value('plan'));
    }

    public function test_an_unknown_plan_is_refused_by_the_catalogue(): void
    {
        $this->actingAs($this->provenAdmin('boss'))
            ->post('/workspace/plan', ['tenant_id' => self::TENANT, 'plan' => 'enterprise'])
            ->assertSessionHasErrors('plan');

        $this->assertSame(Plans::MAX, $this->row()->plan);
    }

    /**
     * ⚠️ THE WORKSPACE IN THE PAYLOAD IS CHECKED AGAINST THE MEMBERSHIP
     * LIST, never against the body. `app.tenant_ids` is written once per request
     * out of `tenant_users`, so the most a form can do is name one the person is
     * already in.
     */
    public function test_an_workspace_the_reader_is_not_in_is_refused(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 401, 'name' => 'Elsewhere', 'email' => 'elsewhere@example.test', 'password' => 'x'],
        ]);
        $theirs = (new TenantProvisioner())->workspace('Not Yours', ownerId: 401);

        $this->actingAs($this->provenAdmin('boss'))
            ->post('/workspace', ['tenant_id' => $theirs, 'name' => 'Mine Now'])
            ->assertSessionHasErrors('tenant_id');

        $this->assertSame(
            'Not Yours',
            (string) DB::connection('pgsql_provisioning')->table('tenants')->where('id', $theirs)->value('name')
        );
    }

    /**
     * ⚠️ THE SEAM THIS WHOLE SCREEN RESTS ON. Without `actIn()` the UPDATE
     * passes its USING clause and fails its WITH CHECK, and the rename silently
     * touches no rows: `UPDATE 0`, no error, a success message over an unchanged
     * name.
     */
    public function test_an_admin_of_two_renames_the_one_the_session_is_not_in(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 402, 'name' => 'In Two', 'email' => 'intwo@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 402);
        $beta = $provisioner->workspace('Beta Org', ownerId: 402);

        $this->actingAs(User::findOrFail(402))
            ->withSession(['active_tenant_id' => $alpha])
            ->post('/workspace', ['tenant_id' => $beta, 'name' => 'Beta Renamed'])
            ->assertRedirect();

        TenantContext::apply([$alpha, $beta], $alpha);

        $this->assertSame('Beta Renamed', (string) DB::table('tenants')->where('id', $beta)->value('name'));
        $this->assertSame('Alpha Org', (string) DB::table('tenants')->where('id', $alpha)->value('name'));
    }

    /**
     * ⚠️ THE LIST IS DRAWN EVEN FOR SOMEBODY IN ONE, which is the opposite of
     * the rule every other screen follows. There a chip naming the only
     * workspace there is would be noise on a page about something else; this
     * tab's subject IS the workspace, so a one-row table is the answer rather
     * than decoration.
     */
    public function test_the_list_names_every_workspace_and_marks_the_one_in_hand(): void
    {
        $this->actingAs($this->tenantAdmin('only'))
            ->get('/workspace')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('workspace.name', 'Test Org'));

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 403, 'name' => 'In Two', 'email' => 'intwotoo@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 403);
        $beta = $provisioner->workspace('Beta Org', ownerId: 403);

        $response = $this->actingAs(User::findOrFail(403))
            ->withSession(['active_tenant_id' => $alpha])
            ->get('/workspace?workspace=' . $beta)
            ->assertOk();

        // ⚠️ THE PAGE'S OWN PROPS NAME ONLY THE CHOSEN WORKSPACE. The list of
        // every workspace the reader is in is the sidebar's own picker now,
        // carried as `chrome.section.picker` (`App\Services\Chrome::picker()`),
        // not something this page's own props carry — `WorkspaceSectionContext`
        // is what `ChromePropsTest` pins that contract against.
        $response->assertInertia(fn (AssertableInertia $page) => $page
            ->component('App/Workspace/General')
            ->where('workspace.name', 'Beta Org')
            ->where('workspaceId', $beta));

        // ⚠️ REPOINTED AT `chrome.section.picker`, NOT THE MARKUP.
        // `components/section-sidebar.blade.php` is deleted and `#app` is a
        // static, `aria-hidden` skeleton with no ids at all any more — see
        // this file's class docblock and `resources/views/inertia.blade.php`'s
        // own. The picker is `SectionSidebar.tsx` drawing this exact prop, so
        // what a props assertion can still prove is that BOTH workspaces are
        // named in its options and that Beta — the one `?workspace=` asked
        // for — is the one marked `selected`, not the session's Alpha. What
        // it does NOT prove, and is not asserted here: that the `<select>`
        // itself carries `id="workspace-sidebar-pick"`, or that the browser
        // actually marks that option `selected` in the DOM — both are
        // `WorkspacePicker.test.tsx`'s job, named as exactly that gap in
        // `SectionLayoutTest`'s own class docblock, not this suite's.
        $response->assertInertia(function (AssertableInertia $page) use ($alpha, $beta): void {
            $picker = $page->toArray()['props']['chrome']['section']['picker'];
            $this->assertNotNull($picker, 'no picker was drawn for a reader in two workspaces');

            $alphaOption = collect($picker['options'])->firstWhere('id', $alpha);
            $betaOption = collect($picker['options'])->firstWhere('id', $beta);

            $this->assertNotNull($alphaOption, 'Alpha Org was missing from the picker');
            $this->assertNotNull($betaOption, 'Beta Org was missing from the picker');
            $this->assertStringContainsString('Alpha Org', $alphaOption['name']);
            $this->assertStringContainsString('Beta Org', $betaOption['name']);

            $this->assertFalse($alphaOption['selected'], 'the session workspace was marked selected');
            $this->assertTrue($betaOption['selected'], 'the picker did not mark the chosen workspace selected');
        });
    }

    /**
     * ⚠️ THE PROFILE TAB DRAWS NO WORKSPACES AT ALL NOW, and what left was a
     * duplicate rather than a section. It listed every workspace the reader
     * belongs to, under the paragraph explaining what a default is, with a
     * button per row — and Collaboration's header lists the same workspaces
     * in its picker, above the same paragraph. Two screens drawing one control
     * is how they drift.
     */
    /**
     * ⚠️ `/account/profile`, WHICH IS WHERE THE TAB IS. `/settings/profile`
     * still answers — with a 301 to this — because the account moved off
     * the workspace's bar; asking the old address here measured the
     * redirect and nothing on the page.
     *
     * ⚠️ REWRITTEN AGAINST THE INERTIA BODY, dev-docs/2026-09-05-react-
     * settings-dialog.md §6. The page is React now, so the ids this test
     * asserted absent (`profile-workspaces`, `workspace-new-form`,
     * `profile-invite-form`) never rendered server-side either way —
     * `assertStringNotContainsString` on the raw HTML had gone vacuous.
     * `missing('workspaces')` asserts the one fact that actually matters:
     * `ProfileController::show()` builds no such prop at all.
     */
    public function test_the_profile_tab_draws_no_workspaces(): void
    {
        $this->actingAs($this->provenAdmin('boss'))
            ->get('/account/profile')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('Account/Profile')
                ->missing('workspaces'));
    }

    /**
     * ⚠️ AND THE COLLABORATION SECTION NO LONGER DRAWS THE BUTTON. Its header
     * carries a switch of its own, and it is a different control: `?workspace=`
     * changes what the five tabs are ABOUT, and does not touch where the
     * reader's next task lands. Two screens drawing one control is how they
     * drift, and only one of the two is reachable by everybody who needs it.
     */
    /**
     * ⚠️ REPOINTED AT THE DECODED PROPS, NOT THE RAW HTML. Both needles carry
     * a `/`, so `assertStringNotContainsString` against `getContent()` could
     * never have failed either way: `HandleInertiaRequests` builds
     * `<script data-page="…">` with `json_encode()` run without
     * `JSON_UNESCAPED_SLASHES`, so a slash-bearing needle arrives as `\/` and
     * can never match the raw document — the same lesson this file's own
     * `:352-357` already draws for the neighbouring `profile` test.
     * `AssertableInertia`/`inertiaProps()` decode the same JSON properly, so
     * a URL that really is a prop value is found here.
     *
     * The rule itself: `/workspace` still SAYS whether the workspace in hand
     * is the reader's default (`isDefault`, `defaultElsewhere` —
     * `WorkspaceController::show()`) but offers no control that CHANGES it.
     * `/workspace/switch` has never been a route in this application at all.
     * `/account/workspaces/default` is real
     * (`ProfileController::chooseWorkspace()`, exercised by this file's own
     * default-workspace tests below) but is reached from nowhere in this
     * page's own props or in the `chrome.section.picker` it carries — that
     * picker (`App\Services\Chrome::picker()`) is a GET form whose `action`
     * is this same page, never a write.
     */
    public function test_the_section_looks_but_no_longer_chooses(): void
    {
        // The common case: one workspace, so the picker does not even draw
        // (`Chrome::picker()` returns null for `count($options) <= 1`).
        $soloProps = $this->actingAs($this->provenAdmin('boss'))
            ->get('/workspace')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page->component('App/Workspace/General'))
            ->inertiaProps();

        $this->assertNull(Arr::get($soloProps, 'chrome.section.picker'), 'a lone workspace should draw no picker');

        foreach (['/workspace/switch', '/account/workspaces/default'] as $needle) {
            $this->assertUrlNotAnywhereIn($soloProps, $needle);
        }

        // The case the rule actually guards: two workspaces, so the picker
        // really is on screen — its one control is checked directly, not by
        // the absence of a string.
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 409, 'name' => 'Picks Between Two', 'email' => 'picks-two@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 409);
        $beta = $provisioner->workspace('Beta Org', ownerId: 409);

        $props = $this->actingAs(User::findOrFail(409))
            ->withSession(['active_tenant_id' => $alpha])
            ->get('/workspace?workspace=' . $beta)
            ->assertOk()
            ->inertiaProps();

        foreach (['/workspace/switch', '/account/workspaces/default'] as $needle) {
            $this->assertUrlNotAnywhereIn($props, $needle);
        }

        $picker = Arr::get($props, 'chrome.section.picker');
        $this->assertNotNull($picker, 'two workspaces should draw a picker');
        $this->assertSame(
            url('/workspace'),
            $picker['action'],
            'the picker only GETs this same page — it looks, it does not choose'
        );
    }

    /**
     * Walks a decoded Inertia prop tree and fails as soon as $needle appears
     * in any string leaf — the JSON-safe replacement for
     * `assertStringNotContainsString` against raw HTML, which a slash-
     * bearing needle can never match (see the docblock immediately above).
     */
    private function assertUrlNotAnywhereIn(mixed $value, string $needle, string $path = 'props'): void
    {
        if (is_array($value)) {
            foreach ($value as $key => $item) {
                $this->assertUrlNotAnywhereIn($item, $needle, $path . '.' . $key);
            }

            return;
        }

        if (is_string($value)) {
            $this->assertStringNotContainsString($needle, $value, "found '{$needle}' at {$path}");
        }
    }

    /**
     * ⚠️ THE LINK IS SHOWN ONCE AND ONLY ITS HASH IS KEPT, so a mint that does
     * not put it on screen wastes an invitation with no way to recover it. It
     * used to answer with a bare `redirect()`, which the settings dialog's
     * fetch() followed silently — consuming the flash on the way past and
     * redrawing the tab with no link on it.
     */
    public function test_minting_an_invitation_shows_the_link_on_the_workspace_tab(): void
    {
        $boss = $this->provenAdmin('boss');

        $this->actingAs($boss)
            ->post('/workspace/' . self::TENANT . '/people/add', ['role' => 'member'])
            ->assertRedirect()
            ->assertSessionHas('invitation_url');

        // ⚠️ REWRITTEN AGAINST THE PROP. The link is shown once and only its
        // hash is kept ({@see \App\Http\Controllers\WorkspacePeopleController::show()}),
        // so what used to be `id="workspace-invite-link"` in the markup is
        // now `invitationUrl` — `''` when there is nothing to show, and the
        // minted URL the one time there is.
        $this->actingAs($boss)
            ->get('/workspace/people')
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/People') // p14: the container landed (batch 14l)
                ->where('invitationUrl', fn (string $url): bool => $url !== ''));
    }

    /**
     * ⚠️ AND FROM THE DIALOG IT MUST NOT REDIRECT AT ALL. `AnswersSettingsPanel`
     * states the rule: fetch() follows a 302 silently, so the reader gets a
     * whole settings PAGE as the result of a save and the flash is spent on the
     * way past. The panel header is what the dialog sends.
     */
    public function test_minting_from_the_settings_dialog_answers_json_and_keeps_the_link(): void
    {
        $this->actingAs($this->provenAdmin('boss'))
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/workspace/' . self::TENANT . '/people/add', ['role' => 'member'])
            ->assertOk()
            ->assertJsonPath('ok', true)
            ->assertSessionHas('invitation_url');
    }

    /** Choosing the default workspace moved here with the table that draws it. */
    public function test_the_default_workspace_is_chosen_from_the_account_tab(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 404, 'name' => 'In Two', 'email' => 'default@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 404);
        $beta = $provisioner->workspace('Beta Org', ownerId: 404);

        $this->actingAs(User::findOrFail(404))
            ->withSession(['active_tenant_id' => $alpha])
            ->post('/account/workspaces/default', ['tenant_id' => $beta])
            ->assertRedirect()
            ->assertSessionHas('active_tenant_id', $beta);
    }

    /**
     * ⚠️ FROM THE DIALOG THE SWITCH NAVIGATES, and it is the only write on this
     * bar that does. Every settings tab answers for the default workspace and
     * the dialog keeps each tab's markup once it has fetched it, so redrawing
     * the one that was saved would leave the others showing the workspace
     * that is no longer the default.
     *
     * ⚠️ AND THE FLASH IS STILL THERE. `settingsSaved()` reads it, which clears
     * it — right for a tab that redraws in place, wrong for one that navigates,
     * because the page being navigated to is what draws it.
     */
    public function test_the_switch_tells_the_settings_dialog_to_navigate(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 406, 'name' => 'In Two', 'email' => 'dialog@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 406);
        $beta = $provisioner->workspace('Beta Org', ownerId: 406);

        $this->actingAs(User::findOrFail(406))
            ->withSession(['active_tenant_id' => $alpha])
            ->withHeaders(['X-Tasks-Panel' => '1'])
            ->post('/account/workspaces/default', ['tenant_id' => $beta])
            ->assertOk()
            ->assertJsonPath('reload', '/account/profile')
            ->assertSessionHas('flash');
    }

    /**
     * And it refuses a workspace the person is not in.
     *
     * ⚠️ THE ASSERTION IS ABOUT WHAT WAS KEPT, NOT ABOUT THE SESSION. The default
     * outlives the session by design — `DefaultWorkspace` is the whole point
     * of the screen — and `SetTenantContext` rebuilds `active_tenant_id` on
     * every request from the membership list, so a session holding the right
     * number proves nothing about what was stored. The refusal is asserted too:
     * a write that quietly did nothing and a write that said no are different
     * screens, and only one of them is this one.
     */
    public function test_the_default_cannot_be_moved_to_an_workspace_the_reader_is_not_in(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 405, 'name' => 'Elsewhere', 'email' => 'far@example.test', 'password' => 'x'],
        ]);
        $theirs = (new TenantProvisioner())->workspace('Not Yours', ownerId: 405);
        $boss = $this->provenAdmin('boss');

        $this->actingAs($boss)
            ->post('/account/workspaces/default', ['tenant_id' => $theirs])
            ->assertRedirect()
            ->assertSessionHas('flash', static fn (array $flash): bool => $flash['type'] === 'error');

        $this->assertNotSame($theirs, DefaultWorkspace::for((int) $boss->id));
    }

    // ── The limits, which were written at signup and read by nothing ────────

    /**
     * ⚠️ THE REFUSAL IS A 422 AND NOT A 500. `TeamController::store()` caught
     * only `TaskAccessDenied` until the plan gave a create an invariant it could
     * break, and an uncaught rule violation is an error page over a form.
     */
    public function test_the_plan_caps_how_many_teams_can_be_made(): void
    {
        DB::table('tenants')->where('id', self::TENANT)->update(['max_teams' => 1]);

        $boss = $this->provenAdmin('boss');
        $this->teamNamed('First', $boss);

        $this->actingAs($boss)
            ->postJson('/teams', ['name' => 'Second'])
            ->assertStatus(422)
            ->assertJsonPath('success', false);

        $this->assertSame(1, (int) DB::table('teams')->where('tenant_id', self::TENANT)->count());
    }

    /**
     * ⚠️ A SEAT IS A PERSON, NOT A ROSTER ROW. Somebody already on one of the
     * workspace's teams costs nothing to add to a second — refusing that
     * would cap rosters instead of seats and leave a full workspace unable to
     * move its own people around.
     */
    public function test_the_plan_caps_seats_and_a_second_team_is_free_for_the_same_person(): void
    {
        DB::table('tenants')->where('id', self::TENANT)->update(['max_admins' => 1]);

        $boss = $this->provenAdmin('boss');
        $first = $this->teamNamed('First', $boss);
        $second = $this->teamNamed('Second', $boss);
        $teams = app(TaskTeamService::class);

        $teams->addMember($first, (int) $boss->id, (int) $boss->id);
        // The seat is theirs already; a second roster is free.
        $teams->addMember($second, (int) $boss->id, (int) $boss->id);

        $this->assertSame(1, (int) DB::table('team_members')->where('tenant_id', self::TENANT)->distinct()->count('user_id'));

        $newcomer = $this->admin('newcomer');

        $this->expectException(TaskRuleViolation::class);
        $teams->addMember($first, (int) $newcomer->id, (int) $boss->id);
    }

    /** The refusal names the number, so an admin knows which limit stopped them. */
    public function test_the_seat_refusal_names_the_limit(): void
    {
        DB::table('tenants')->where('id', self::TENANT)->update(['max_admins' => 1]);

        $boss = $this->provenAdmin('boss');
        $team = $this->teamNamed('First', $boss);
        $teams = app(TaskTeamService::class);
        $teams->addMember($team, (int) $boss->id, (int) $boss->id);

        try {
            $teams->addMember($team, (int) $this->admin('newcomer')->id, (int) $boss->id);
            $this->fail('A seat past the limit was granted.');
        } catch (TaskRuleViolation $e) {
            $this->assertStringContainsString('1', $e->getMessage());
            $this->assertStringNotContainsString('plan_seats_exhausted', $e->getMessage(), 'The key came through untranslated.');
        }
    }

    /**
     * ⚠️ A MEMBER OF ONE AND AN ADMIN OF ANOTHER IS THE SHAPE THAT BREAKS THIS.
     * The section shows whichever workspace was asked for, and `tenant.admin`
     * cannot see that: it answers about the ACTIVE workspace, which this
     * person does run. So the page has to decide for itself, per workspace on
     * screen, and offer nothing it would then refuse.
     *
     * ⚠️ IT USED TO AIM THE FORM SOMEWHERE ELSE INSTEAD OF HIDING IT. The old
     * tab fell back to the first workspace the reader ran — so a screen about
     * company B carried a control that acted on company A, with only a `<select>`
     * to say so. Drawing nothing is the honest answer: the page is about an
     * workspace this person does not run.
     */
    public function test_a_member_of_the_chosen_workspace_is_offered_no_controls(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 407, 'name' => 'Half In', 'email' => 'halfin@example.test', 'password' => 'x'],
            ['id' => 408, 'name' => 'Runs The Other', 'email' => 'runsother@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        // One they run, and one somebody else runs and they merely belong to.
        $theirs = $provisioner->workspace('Runs This', ownerId: 407);
        $others = $provisioner->workspace('Only A Member', ownerId: 408);
        $provisioner->addMember($others, 407);

        // The name is readable either way; whether anything on the page could
        // edit it now travels as `canEdit`, presentation only — every write
        // re-asks `assertAdminOf()` and refuses regardless.
        $this->actingAs(User::findOrFail(407))
            ->withSession(['active_tenant_id' => $theirs])
            ->get('/workspace?workspace=' . $others)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/General')
                ->where('workspace.name', 'Only A Member')
                ->where('canEdit', false));

        // ⚠️ REWRITTEN AGAINST THE PROP, ALONGSIDE THE `General` CHECK ABOVE.
        // `id="workspace-add-form"` and the per-row `/people/remove` control
        // were both governed by the one fact this page's `canEdit` already
        // names — a member of a workspace they do not run is offered no
        // controls on this page either.
        $this->actingAs(User::findOrFail(407))
            ->withSession(['active_tenant_id' => $theirs])
            ->get('/workspace/people?workspace=' . $others)
            ->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page
                ->component('App/Workspace/People') // p14: the container landed (batch 14l)
                ->where('canEdit', false));
    }

    /**
     * The rail has to carry the section, or every page in it is unreachable.
     *
     * ⚠️ IT IS A RAIL ITEM AND NO LONGER A SETTINGS TAB. The tab was one scroll
     * carrying the workspace list, a create form, the name, the plan, the
     * payments note, the roster and the invitations — and the roster alone has
     * five verbs on it now.
     */
    /**
     * ⚠️ REPOINTED AT THE PROPS. The five pills this test used to pin
     * (`workspace-tab-*`, then `workspace-page-*` in `components/section-
     * sidebar.blade.php`) drew from the same table this now reads directly:
     * `App\Services\Chrome::section()`'s workspace branch, built off
     * `WorkspaceSection::pages()`. That partial is deleted and `#app` is a
     * static, `aria-hidden` skeleton with no ids at all any more — see this
     * file's own note above and `resources/views/inertia.blade.php`'s
     * docblock — so nothing of this fact survives in the response's raw
     * HTML to grep for. This proves the DATA the sidebar is given, not that
     * `SectionSidebar.tsx` draws all five of them on screen — that half is
     * `SectionSidebar.test.tsx`'s job — and `ChromePropsTest` pins the same
     * contract this reads here in full.
     */
    public function test_the_rail_carries_the_workspace_section(): void
    {
        $this->actingAs($this->provenAdmin('boss'))
            ->get('/workspace')
            ->assertOk();

        $section = app(\App\Services\Chrome::class)->props(request())['section'];
        $ids = collect($section['rows'][0]['items'])->pluck('id')->all();

        // ⚠️ FIVE PAGES, AND TEAMS AND AI ASSIST ARE TWO OF THEM. Both left the
        // settings bar for this section: a team is a group of the
        // workspace's people and its size is what the plan sells, and AI
        // assist spends the workspace's money.
        foreach (['general', 'people', 'teams', 'ai', 'payments'] as $page) {
            $this->assertContains('workspace-page-' . $page, $ids, $page);
        }

        // ⚠️ AND NO `danger` ROW. Ending a workspace had a page of its own
        // for about a day, which was a whole place for one control — and a tab
        // is somewhere a reader arrives by accident, while that control is the
        // only one in the product with no undo. It is a dialog on this page —
        // Tier B (`WorkspaceDeleteDialog.tsx`), so its own button is a
        // frontend batch's test to write, not something this response draws.
        $this->assertNotContains('workspace-page-danger', $ids);
    }

    /** And the tab's old URLs still land somewhere, for everything that kept them. */
    public function test_the_old_settings_paths_redirect_into_the_section(): void
    {
        $boss = $this->provenAdmin('boss');

        $this->actingAs($boss)->get('/settings/workspace')->assertRedirect('/workspace');
        $this->actingAs($boss)->get('/settings/workspace/anything')->assertRedirect('/workspace');
    }

    /**
     * The workspace row as the application reads it.
     */
    private function row(): object
    {
        TenantContext::apply([self::TENANT], self::TENANT);

        return DB::table('tenants')->where('id', self::TENANT)->first();
    }

    /**
     * A team in the default workspace, made past the service so the fixture
     * is not itself subject to the limit under test.
     */
    private function teamNamed(string $name, User $by): Team
    {
        return Team::create([
            'name' => $name,
            'created_by' => (int) $by->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /**
     * A workspace admin who has proven their address: the only kind who may invite.
     * The people they invite stay unproven.
     */
    private function provenAdmin(string $name): \App\Models\User
    {
        $user = $this->tenantAdmin($name);
        DB::table('users')->where('id', (int) $user->id)->update(['email_verified_at' => now()]);

        return $user;
    }
}
