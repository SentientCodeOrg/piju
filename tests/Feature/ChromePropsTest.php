<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Chrome;
use App\Services\RailLayout;
use App\Services\TaskSpacePins;
use App\Services\TasksNavigation;
use App\Services\TenantProvisioner;
use App\Services\WorkspaceDeletion;
use App\Support\Locales;
use App\Support\Tenancy\Plans;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The `chrome` prop every Inertia page is given: the React shell's whole
 * picture of the rail, the bar, the sections and the account menu.
 *
 * ⚠️ THE SHAPE IS A CONTRACT WITH `resources/js/web/chrome/types.ts`, and
 * this file is its server-side half. A field renamed there without a change
 * here — or here without a change there — is a shell reading `undefined`.
 *
 * ⚠️ THE BLADE CHROME IS GONE, AND WITH IT A RULE THIS FILE USED TO HOLD.
 * Until this round the lens and the workspace picker were each asked twice —
 * once of `Chrome::props()`, once by scraping the Blade chrome's own markup
 * out of a rendered page — so the two could not drift apart while both drew.
 * `resources/views/inertia.blade.php`'s `#app` is a static, `aria-hidden`
 * skeleton now (see that view's own docblock): there is no second paint left
 * to diff against, on this request or any other. `test_the_lens_names_and_
 * links_every_workspace_for_the_narrowed_view()` and `test_the_picker_names_
 * every_workspace_the_reader_is_in_in_order()` assert the props' own
 * correctness directly instead — the expected hrefs are derived from the
 * business rule (`Chrome::lens()`'s own `LENS_DROPS`, `Chrome::picker()`'s
 * own ordering), not scraped from a page that no longer exists. What that
 * change gives up is real: a renamed CSS hook or a Blade partial edited on
 * its own no longer has a test noticing the two chromes disagree, because
 * there is only one chrome left to disagree with itself. What it keeps is
 * the shape of both controls, pinned as facts about the service rather than
 * as a comparison — and the React side (`resources/js/web/chrome/__tests__/
 * Rail.test.tsx`'s `describe('the workspace lens', …)` and `SectionSidebar
 * .test.tsx`'s `describe('the workspace picker', …)`) is what proves either
 * one actually paints.
 */
class ChromePropsTest extends TestCase
{
    private int $alpha;

    private int $beta;

    private int $gamma;

    /** @var array<int, int> board id by workspace */
    private array $boards = [];

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 981, 'name' => 'root', 'email' => 'root@chrome.test', 'password' => 'x', 'is_superadmin' => true, 'full_name' => 'Root Person'],
            ['id' => 982, 'name' => 'member', 'email' => 'member@chrome.test', 'password' => 'x', 'is_superadmin' => false, 'full_name' => 'Plain Member'],
        ]);
        // The root account mints invitations in this suite; it has proven its address.
        DB::connection('pgsql_provisioning')->table('users')->where('id', 981)->update(['email_verified_at' => now()]);

        $provisioner = new TenantProvisioner();
        $this->alpha = $provisioner->workspace('Alpha Org', ownerId: 981);
        $this->beta = $provisioner->workspace('Beta Org', ownerId: 981);
        // ⚠️ A READER IN EXACTLY ONE, for the picker's own guard. Owned by
        // nobody else in this fixture, so it is invisible to every other test.
        $this->gamma = $provisioner->workspace('Gamma Org', ownerId: 982);

        foreach ([$this->alpha, $this->beta] as $tenant) {
            TenantContext::apply([$tenant], $tenant);
            $space = (int) DB::table('spaces')->insertGetId([
                'name' => 'Marketing', 'visibility' => 'private', 'owner_user_id' => 981, 'created_by' => 981,
                'icon' => 'fas fa-star', 'color' => '#123456',
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('space_members')->insert([
                'space_id' => $space, 'user_id' => 981, 'role' => 'owner', 'created_by' => 981, 'created_at' => now(),
            ]);
            $this->boards[$tenant] = $space;
        }
    }

    private function asRoot()
    {
        return $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs(User::find(981))
            ->withSession(['active_tenant_id' => $this->alpha]);
    }

    public function test_a_work_page_gets_the_rail_and_the_bottom_bar(): void
    {
        $this->asRoot()->get('/trash')->assertOk()->assertInertia(function (AssertableInertia $page): void {
            $page->component('Trash')
                ->where('chrome.active.sidebar', 'trash')
                ->where('chrome.section', null)
                ->where('chrome.brand.href', '/')
                ->where('chrome.brand.label', config('app.name'))
                // Search, Home, My tasks, Notes, Spaces, Plan, More (Focus, Habits, Trash).
                // Stats sits in the account menu, Activity in the bar.
                ->has('chrome.rail.primary', 7)
                ->where('chrome.rail.primary.6.key', 'more')
                ->where('chrome.rail.primary.6.label', __('app.js.rail_more'))
                ->where('chrome.rail.primary.6.icon', 'fas fa-ellipsis')
                ->has('chrome.rail.primary.6.children', 3)
                ->where('chrome.rail.primary.6.children.0.key', 'focus')
                ->where('chrome.rail.primary.6.children.1.key', 'habits')
                ->where('chrome.rail.primary.6.children.2.key', 'trash')
                ->where('chrome.rail.primary.6.children.2.inertia', true)
                ->where('chrome.rail.primary.0.key', 'search')
                ->where('chrome.rail.primary.1.href', '/')
                // ⚠️ TRUE SINCE THE FLIP: Home is `Chrome::REACT_EXACT`'s
                // third entry (work surfaces page 8), so the rail's own Home
                // row is an Inertia visit rather than a full load.
                ->where('chrome.rail.primary.1.inertia', true)
                // ⚠️ A FIXED ROW, RIGHT AFTER MY TASKS — dev-docs/2026-09-23-notes-page.md D6.
                ->where('chrome.rail.primary.3.key', 'notes')
                ->where('chrome.rail.primary.3.href', '/notes')
                ->where('chrome.rail.primary.3.inertia', true)
                // The default order, exactly as before the rail could be arranged.
                ->where('chrome.rail.primary.2.key', 'mine')
                ->where('chrome.rail.primary.4.key', 'spaces')
                ->where('chrome.rail.primary.5.key', 'plan')
                // The arrangement the Customise sidebar dialog starts from.
                ->where('chrome.rail.customise.layout', ['order' => ['notes', 'spaces', 'plan', 'focus', 'habits', 'trash'], 'more' => ['focus', 'habits', 'trash']])
                ->where('chrome.rail.customise.defaults', ['order' => ['notes', 'spaces', 'plan', 'focus', 'habits', 'trash'], 'more' => ['focus', 'habits', 'trash']])
                ->where('chrome.rail.customise.url', '/preferences/rail')
                ->has('chrome.bar.actions', 1)
                ->where('chrome.bar.actions.0.key', 'activity')
                ->where('chrome.bar.actions.0.badge.url', '/activity/unseen')
                ->where('chrome.bar.actions.0.badge.title', __('app.js.activity_unseen', ['count' => ':count']))
                ->has('chrome.user.links', 3)
                ->where('chrome.user.links.0.key', 'stats')
                ->where('chrome.user.links.1.key', 'guide')
                // Another site: a new tab, never an Inertia visit to its `/`.
                ->where('chrome.user.links.2.key', 'apps')
                ->where('chrome.user.links.2.href', config('app.website') . '/#downloads')
                ->where('chrome.user.links.2.external', true)
                ->where('chrome.user.links.2.inertia', false)
                ->where('chrome.rail.more', [])
                // The account, the workspace, the product — the product for a superadmin only.
                ->has('chrome.rail.bottom', 3)
                ->where('chrome.rail.bottom.0.key', 'account')
                // ⚠️ TRUE SINCE THE FLIP: the rail's Account row points at
                // /account/profile, which is an Inertia screen now.
                ->where('chrome.rail.bottom.0.inertia', true)
                ->where('chrome.rail.bottom.1.key', 'workspace')
                // ⚠️ TRUE SINCE WORK SURFACES PAGE 14: the rail's
                // Collaboration row points at /workspace, and the whole
                // section — all seven screens — crossed in one commit.
                ->where('chrome.rail.bottom.1.inertia', true)
                ->where('chrome.rail.bottom.2.key', 'system')
                ->where('chrome.rail.reorderUrl', '/spaces/pins/reorder')
                ->where('chrome.rail.labels.pinned', __('app.pinned'))
                ->where('chrome.rail.labels.collapse', __('Collapse sidebar'))
                ->where('chrome.rail.labels.saveFailed', __('app.js.save_failed'))
                // Trash does not narrow: the lens holds its place, fixed.
                ->where('chrome.rail.lens.disabled', true)
                ->where('chrome.rail.lens.options', [])
                ->where('chrome.rail.lens.said', __('app.home_all_workspaces'))
                // Home, My tasks, Plan, Spaces on the phone; everything else in the sheet.
                ->has('chrome.bottom.primary', 4)
                ->where('chrome.bottom.primary.0.key', 'home')
                ->where('chrome.bottom.labels.more', __('More'))
                ->where('chrome.bottom.add.label', __('app.add_task'))
                ->where('chrome.bar.subnav', [])
                ->where('chrome.footer.name', config('app.name'))
                ->where('chrome.footer.year', date('Y'))
                ->where('chrome.banner', null)
                ->etc();
        });
    }

    /** The reader's suggestions switch rides the quick-add bundle, so a reader who is off is never asked. */
    public function test_the_quick_add_bundle_carries_the_suggestions_switch(): void
    {
        $this->asRoot()->get('/trash')->assertOk()->assertInertia(fn (AssertableInertia $page) => $page
            ->where('chrome.dialogs.quickAdd.suggestions', true));

        app(\App\Services\SuggestionsPreference::class)->remember(981, false);

        $this->asRoot()->get('/trash')->assertOk()->assertInertia(fn (AssertableInertia $page) => $page
            ->where('chrome.dialogs.quickAdd.suggestions', false));
    }

    public function test_with_habits_off_more_holds_focus_and_the_bin(): void
    {
        app(\App\Services\HabitPreferences::class)->remember(981, ['enabled' => false]);

        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            $this->assertSame(['search', 'home', 'mine', 'notes', 'spaces', 'plan', 'more', '  focus', '  trash'], $this->railKeys($page));
            $page->where('chrome.rail.customise.layout', ['order' => ['notes', 'spaces', 'plan', 'focus', 'trash'], 'more' => ['focus', 'trash']])
                ->etc();
        });
    }

    /** @return list<string> The keys of the rail's primary rows, a More group as `more` followed by its children. */
    private function railKeys(AssertableInertia $page): array
    {
        $keys = [];

        foreach ($page->toArray()['props']['chrome']['rail']['primary'] as $row) {
            $keys[] = $row['key'];

            foreach ($row['children'] ?? [] as $child) {
                $keys[] = '  ' . $child['key'];
            }
        }

        return $keys;
    }

    public function test_a_saved_layout_orders_the_rail_and_fills_more(): void
    {
        RailLayout::remember(981, ['order' => ['plan', 'notes', 'habits', 'spaces', 'focus'], 'more' => ['notes', 'focus']]);

        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            $this->assertSame(
                ['search', 'home', 'mine', 'plan', 'habits', 'spaces', 'more', '  notes', '  focus', '  trash'],
                $this->railKeys($page)
            );
            $page->where('chrome.rail.customise.layout', ['order' => ['plan', 'habits', 'spaces', 'notes', 'focus', 'trash'], 'more' => ['notes', 'focus', 'trash']])
                // The default is what Reset goes back to, whatever is saved.
                ->where('chrome.rail.customise.defaults', ['order' => ['notes', 'spaces', 'plan', 'focus', 'habits', 'trash'], 'more' => ['focus', 'habits', 'trash']])
                ->etc();
        });
    }

    public function test_a_saved_layout_with_one_row_in_more_keeps_the_group_and_an_empty_more_is_not_drawn(): void
    {
        RailLayout::remember(981, ['order' => ['notes', 'spaces', 'plan', 'focus', 'habits', 'trash'], 'more' => ['plan']]);

        $this->asRoot()->get('/trash')->assertInertia(fn (AssertableInertia $page) => $this->assertSame(
            ['search', 'home', 'mine', 'notes', 'spaces', 'focus', 'habits', 'trash', 'more', '  plan'],
            $this->railKeys($page)
        ));

        RailLayout::remember(981, ['order' => ['notes', 'spaces', 'plan', 'focus', 'habits', 'trash'], 'more' => []]);

        $this->asRoot()->get('/trash')->assertInertia(fn (AssertableInertia $page) => $this->assertSame(
            ['search', 'home', 'mine', 'notes', 'spaces', 'plan', 'focus', 'habits', 'trash'],
            $this->railKeys($page)
        ));
    }

    public function test_a_saved_more_of_focus_and_habits_with_habits_off_leaves_focus_and_the_bin_in_the_group(): void
    {
        RailLayout::remember(981, ['order' => ['notes', 'spaces', 'plan', 'focus', 'habits'], 'more' => ['focus', 'habits']]);
        app(\App\Services\HabitPreferences::class)->remember(981, ['enabled' => false]);

        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            // Habits is not the reader's, so it is in neither list; what they saved still stands.
            $this->assertSame(['search', 'home', 'mine', 'notes', 'spaces', 'plan', 'more', '  focus', '  trash'], $this->railKeys($page));
            $page->where('chrome.rail.customise.layout.order', ['notes', 'spaces', 'plan', 'focus', 'trash'])->etc();
        });
    }

    /**
     * A save made with Habits off names only the rows the reader has, so the
     * server merges Habits back where it was — at the top, not in More, where
     * a row the layout never placed would go.
     */
    public function test_a_save_made_with_habits_off_keeps_where_habits_was(): void
    {
        $habits = app(\App\Services\HabitPreferences::class);

        RailLayout::remember(981, ['order' => ['habits', 'notes', 'spaces', 'plan', 'focus'], 'more' => ['focus']]);
        $habits->remember(981, ['enabled' => false]);
        // What the dialog sends with Habits off: Notes and Spaces swapped, no Habits.
        RailLayout::remember(981, ['order' => ['spaces', 'notes', 'plan', 'focus'], 'more' => ['focus']]);
        $habits->remember(981, ['enabled' => true]);

        $this->asRoot()->get('/trash')->assertInertia(fn (AssertableInertia $page) => $this->assertSame(
            ['search', 'home', 'mine', 'habits', 'spaces', 'notes', 'plan', 'more', '  focus', '  trash'],
            $this->railKeys($page)
        ));
    }

    public function test_the_sheet_expands_a_group_inline_and_skips_the_primary_four(): void
    {
        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            $sheet = $page->toArray()['props']['chrome']['bottom']['sheet'];
            $types = array_column($sheet, 'type');
            $keys = array_map(static fn (array $row): ?string => $row['link']['key'] ?? null, $sheet);

            $this->assertNotContains('home', $keys, 'a primary item is not repeated in the sheet');
            $this->assertContains('search', $keys);
            $this->assertContains('trash', $keys);
            $this->assertNotContains('more', $keys, 'the rail-only More group never reaches the phone');
            $this->assertContains('system-users', $keys, 'the System group is expanded into its tabs');
            $this->assertContains('account-profile', $keys, 'and so is the Account group');
            $this->assertContains('header', $types);
            $this->assertContains('divider', $types);
            $this->assertNotContains('system', $keys, 'a group is its tabs, not an item of its own');

            // ⚠️ THE REGRESSION GUARD FOR THE PHONE. `Rail.tsx` now filters
            // `account`/`workspace` OUT of the desktop rail's foot — presentation
            // only, per its own docblock — and `Chrome::bottom()` builds this
            // sheet from the same unfiltered `$items` the rail read before that
            // filter existed. A filter that crept into `TasksNavigation` or into
            // `bottom()` itself would silently drop both destinations from the
            // phone's only way to reach them.
            $this->assertContains('workspace', $keys, 'the Collaboration link is not dropped from the sheet');
            $this->assertContains(
                __('app.account'),
                array_column($sheet, 'label'),
                'the Account group still has its header'
            );
        });
    }

    public function test_pinned_boards_ride_with_their_workspace_and_their_canonical_path(): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        app(TaskSpacePins::class)->pin($this->boards[$this->alpha], 981);
        TenantContext::apply([$this->alpha, $this->beta], $this->beta);
        app(TaskSpacePins::class)->pin($this->boards[$this->beta], 981);

        $alpha = $this->boards[$this->alpha];

        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page) use ($alpha): void {
            $page->has('chrome.rail.pins', 2)
                ->where('chrome.rail.pins.0.id', $alpha)
                ->where('chrome.rail.pins.0.name', 'Marketing')
                ->where('chrome.rail.pins.0.workspace', 'Alpha Org')
                ->where('chrome.rail.pins.0.url', '/spaces/' . $alpha . '-marketing')
                ->where('chrome.rail.pins.0.icon', 'fas fa-star')
                ->where('chrome.rail.pins.0.color', '#123456')
                ->where('chrome.rail.pins.0.unpinUrl', '/spaces/' . $alpha . '/pin')
                // ⚠️ `true` SINCE THE BOARD FLIP, AND `Chrome::pins()` GREW NO
                // SECOND CLAUSE FOR IT. The line there has always been
                // `self::isReact(space_path($pin))` (switched off in
                // a20e7495); `isReact()` learned board paths in this commit
                // and every pin's `<Link>` turned on with it. Asserted on BOTH
                // pins, because a pin is `space_path()`'d per workspace and
                // the flag must not depend on which one.
                ->where('chrome.rail.pins.0.inertia', true)
                ->where('chrome.rail.pins.1.workspace', 'Beta Org')
                ->where('chrome.rail.pins.1.inertia', true)
                ->etc();
        });
    }

    public function test_a_member_is_offered_no_system_item(): void
    {
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs(User::find(982))
            ->get('/trash')
            ->assertInertia(function (AssertableInertia $page): void {
                $keys = array_column($page->toArray()['props']['chrome']['rail']['bottom'], 'key');

                $this->assertSame(['account', 'workspace'], $keys);
            });
    }

    public function test_a_system_page_gets_the_section_sidebar_and_the_tab_strip_instead(): void
    {
        $this->asRoot()->get('/system/users')->assertOk()->assertInertia(function (AssertableInertia $page): void {
            $page->where('chrome.rail', null)
                ->where('chrome.bottom', null)
                ->where('chrome.active.sidebar', 'system')
                ->where('chrome.active.page', 'system-users')
                ->where('chrome.section.key', 'system')
                ->where('chrome.section.title', __('app.system'))
                ->where('chrome.section.backLabel', __('app.section_back'))
                ->where('chrome.section.backHref', url('/'))
                ->where('chrome.section.foot', null)
                ->has('chrome.section.rows', 1)
                ->where('chrome.section.rows.0.label', null)
                // ⚠️ 14 — `system-overview` leads; `system-bugs` sits before
                // Jobs. See App\Services\TasksNavigation::groups()['system'].
                ->has('chrome.section.rows.0.items', 14)
                ->where('chrome.section.rows.0.items.3.key', 'system-users')
                ->where('chrome.section.rows.0.items.3.id', 'system-page-system-users')
                ->where('chrome.section.rows.0.items.3.inertia', true)
                ->where('chrome.section.rows.0.items.8.key', 'system-log')
                ->where('chrome.section.rows.0.items.8.inertia', true)
                ->has('chrome.bar.subnav', 14)
                ->where('chrome.bar.subnav.3.key', 'system-users')
                ->where('chrome.bar.subnav.3.href', '/system/users')
                ->etc();
        });
    }

    public function test_the_account_menu_names_the_person_as_every_other_surface_does(): void
    {
        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            $page->where('chrome.user.name', 'Root Person')
                ->where('chrome.user.initials', 'RP')
                ->where('chrome.user.photo', null)
                ->has('chrome.user.locales', count(Locales::shipped()))
                ->where('chrome.user.locales.'.array_search('en', Locales::shipped()).'.current', true)
                ->has('chrome.user.themes', 3)
                ->where('chrome.user.themes.0.value', 'system')
                ->where('chrome.user.themes.0.current', true)
                ->where('chrome.user.labels.signOut', __('Sign out'))
                ->where('chrome.user.urls.profile.href', url('/account/profile'))
                ->where('chrome.user.urls.security.href', url('/account/security'))
                ->where('chrome.user.urls.appearance.href', url('/account/appearance'))
                ->where('chrome.user.urls.logout', url('/logout'))
                ->where('chrome.user.urls.language', url('/account/language'))
                ->etc();

            $csrf = $page->toArray()['props']['chrome']['user']['csrf'];
            $this->assertIsString($csrf);
            $this->assertNotSame('', $csrf);
        });
    }

    /**
     * ⚠️ `Chrome::user()['urls']` CARRIES A PER-URL `inertia` FLAG, plan §3.4:
     * `profile`, `security` and `appearance` become `{href, inertia}`, where
     * `inertia` is the same `Chrome::isReact()` call `section()` and
     * `subnav()` already make per row — mirrored here the way
     * `test_is_react_matches_by_segment()` proves the underlying check.
     */
    public function test_the_account_menu_urls_carry_an_inertia_flag(): void
    {
        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            // ⚠️ ALL THREE READ TRUE SINCE THE FLIP. The account menu's three
            // destinations are Inertia screens now, so `UserMenu.tsx` draws a
            // <Link> and the shell survives the visit instead of being torn
            // down and redrawn identically.
            $page->where('chrome.user.urls.profile.inertia', true)
                ->where('chrome.user.urls.security.inertia', true)
                ->where('chrome.user.urls.appearance.inertia', true)
                ->etc();
        });

        $this->assertTrue(Chrome::isReact('/account/profile'));
        // And a destination that is still Blade keeps its full page load —
        // the flag is a per-URL answer, not a blanket one. ⚠️ `/workspace`
        // used to stand here and cannot any more: work surfaces page 14 put
        // it in `Chrome::REACT`, so the contrast is drawn against a path that
        // is genuinely still Blade — `/account/devices`, which the nine-tab
        // assertion below also pins as unlisted.
        $this->assertFalse(Chrome::isReact('/account/devices'));
        $this->assertTrue(Chrome::isReact('/workspace'));
    }

    /**
     * ⚠️ `Chrome::workspace()`'s FIRST BRANCH, EXERCISED FOR FREE BY THE
     * FIXTURE EVERY OTHER TEST IN THIS FILE ALREADY USES. `$this->alpha` is
     * provisioned by `TenantProvisioner::workspace()`, never
     * `personalTenantFor()` — so `personal_for_user_id` is null and the plan
     * is `Plans::MAX`, its default — and root is its only member. That lands
     * on `canInvite` (admin, not personal, nobody else here yet), not on
     * `isPersonalAdmin`: don't assume "Individual" here, the seeded default
     * is Max.
     */
    public function test_the_user_prop_carries_the_active_workspaces_plan_and_an_invite_offer(): void
    {
        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            $page->where('chrome.user.workspace.planLabel', __(Plans::label(Plans::MAX)))
                ->where('chrome.user.workspace.team.icon', 'fas fa-user-plus')
                ->where('chrome.user.workspace.team.label', __('app.invite_people'))
                ->where('chrome.user.workspace.team.href', url('/workspace/people'))
                ->etc();
        });
    }

    /**
     * ⚠️ THE OTHER SOLO SHAPE, AND IT NEEDS A GENUINELY PERSONAL WORKSPACE —
     * `personalTenantFor()`, not `workspace()` — because `isPersonalAdmin`
     * requires `personal_for_user_id` to be set. This is what a fresh signup
     * actually gets: `Plans::INDIVIDUAL` and nobody else to invite, so the
     * row points at the workspace's own settings rather than offering to
     * invite people into it. Starting a SECOND workspace used to stand here
     * and now lives one press further in, on `/workspace`'s own sidebar foot.
     */
    public function test_a_lone_personal_admin_is_pointed_at_the_workspace_settings(): void
    {
        $userId = (int) DB::connection('pgsql_provisioning')->table('users')->insertGetId([
            'name' => 'solo', 'email' => 'solo@chrome.test', 'password' => 'x',
            'is_superadmin' => false, 'full_name' => 'Solo Person',
        ]);
        $personal = app(TenantProvisioner::class)->personalTenantFor($userId, 'Solo Person');

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs(User::find($userId))
            ->withSession(['active_tenant_id' => $personal])
            ->get('/trash')
            ->assertInertia(function (AssertableInertia $page): void {
                $page->where('chrome.user.workspace.planLabel', __('app.plan_individual'))
                    ->where('chrome.user.workspace.team.icon', 'fas fa-gear')
                    ->where('chrome.user.workspace.team.label', __('app.workspace_settings'))
                    ->where('chrome.user.workspace.team.href', url('/workspace'))
                    ->etc();
            });
    }

    /**
     * ⚠️ `members > 1` WINS OVER EVERYTHING ELSE, admin or not — see
     * `Chrome::workspace()`'s own precedence. `TenantProvisioner::addMember()`
     * is the existing helper every fixture in this file could reach for; no
     * new scaffolding needed.
     *
     * ⚠️ THE HREF SPLITS ON ADMIN. An admin's "N members" opens the roster,
     * `/workspace/people` — the page behind `tenant.admin` in `routes/app.php`.
     * The non-admin variant below points at the ungated `/workspace` instead,
     * because that route is the one a member is allowed to hit.
     */
    public function test_a_workspace_with_teammates_offers_the_roster_instead(): void
    {
        app(TenantProvisioner::class)->addMember($this->alpha, 982);

        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            $page->where('chrome.user.workspace.team.icon', 'fas fa-users')
                ->where('chrome.user.workspace.team.label', trans_choice('app.member_count', 2, ['count' => 2]))
                ->where('chrome.user.workspace.team.href', url('/workspace/people'))
                ->etc();
        });
    }

    /**
     * ⚠️ THE NON-ADMIN HALF OF THE SPLIT ABOVE. `/workspace/people` sits
     * behind `tenant.admin` and would 403 a plain member, so their "N
     * members" has to stay on `/workspace` — the one path in that section
     * left deliberately ungated. Acts as 982, added a plain member of
     * `alpha` alongside admin 981.
     */
    public function test_a_non_admin_with_teammates_is_pointed_at_the_ungated_workspace_page(): void
    {
        app(TenantProvisioner::class)->addMember($this->alpha, 982);

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs(User::find(982))
            ->withSession(['active_tenant_id' => $this->alpha])
            ->get('/trash')
            ->assertInertia(function (AssertableInertia $page): void {
                $page->where('chrome.user.workspace.team.icon', 'fas fa-users')
                    ->where('chrome.user.workspace.team.label', trans_choice('app.member_count', 2, ['count' => 2]))
                    ->where('chrome.user.workspace.team.href', url('/workspace'))
                    ->etc();
            });
    }

    /**
     * ⚠️ THE ONE BRANCH THE OTHER THREE TESTS CANNOT REACH: `canInvite` FALSE
     * WITH `team` STILL NULL. That needs a non-personal workspace with exactly
     * one member who is not its admin — a role `TenantProvisioner` never
     * hands out on its own (its one member always becomes admin), so this
     * inserts the row directly rather than inventing a second provisioning
     * path. The simplest version that proves the branch; no roster helper
     * beyond it.
     */
    public function test_a_non_admin_alone_in_a_workspace_is_offered_no_team_row(): void
    {
        $tenant = (int) DB::connection('pgsql_provisioning')->table('tenants')->insertGetId([
            'name' => 'Delta Org', 'plan' => Plans::MAX, 'max_teams' => null, 'max_admins' => null,
            'personal_for_user_id' => null, 'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $tenant, 'user_id' => 982, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs(User::find(982))
            ->withSession(['active_tenant_id' => $tenant])
            ->get('/trash')
            ->assertInertia(function (AssertableInertia $page): void {
                $page->where('chrome.user.workspace.planLabel', __(Plans::label(Plans::MAX)))
                    ->where('chrome.user.workspace.team', null)
                    ->etc();
            });
    }

    public function test_a_narrowed_lens_shows_only_that_workspace_s_pins(): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        app(TaskSpacePins::class)->pin($this->boards[$this->alpha], 981);
        TenantContext::apply([$this->alpha, $this->beta], $this->beta);
        app(TaskSpacePins::class)->pin($this->boards[$this->beta], 981);

        $this->asRoot()->get('/spaces?workspace=' . $this->beta)->assertOk();
        $rail = app(Chrome::class)->props(request())['rail'];

        $this->assertSame($this->beta, $rail['lens']['workspace']);
        $this->assertSame([$this->boards[$this->beta]], array_column($rail['pins'], 'id'));
    }

    /**
     * ⚠️ REWRITTEN AGAINST `Chrome::lens()` DIRECTLY — see this file's own
     * docblock for why the Blade comparison this test used to make is gone
     * rather than papered over. The three hrefs below are not read off a
     * rendered page any more; they are what `lens()`'s own rule
     * (`LENS_DROPS`, and the request's query carried or dropped around it)
     * says for THIS request, worked out by hand the same way the method
     * works it out in code — which is a real, independent check precisely
     * because a bug in `lens()` would have to be repeated here to pass.
     */
    public function test_the_lens_names_and_links_every_workspace_for_the_narrowed_view(): void
    {
        $beta = $this->boards[$this->beta];

        $this->asRoot()
            ->get('/spaces?workspace=' . $this->beta . '&space=' . $beta . '&sort=name')
            ->assertOk();

        $lens = app(Chrome::class)->props(request())['rail']['lens'];

        $this->assertNotNull($lens, 'the spaces list narrows, so the lens is drawn');
        $this->assertSame('Beta Org', $lens['said']);
        $this->assertTrue($lens['narrowed']);
        $this->assertSame(__('app.rail_workspace_showing', ['name' => 'Beta Org']), $lens['tooltip']);
        $this->assertCount(3, $lens['options'], 'all workspaces, then one row per workspace');

        // "All workspaces" leads, named for what it is and never current
        // while one workspace is chosen.
        $this->assertNull($lens['options'][0]['id']);
        $this->assertSame(__('app.home_all_workspaces'), $lens['options'][0]['name']);
        $this->assertFalse($lens['options'][0]['current']);

        // Then one row per workspace, and the chosen one is lit.
        $this->assertSame($this->alpha, $lens['options'][1]['id']);
        $this->assertSame('Alpha Org', $lens['options'][1]['name']);
        $this->assertFalse($lens['options'][1]['current']);

        $this->assertSame($this->beta, $lens['options'][2]['id']);
        $this->assertSame('Beta Org', $lens['options'][2]['name']);
        $this->assertTrue($lens['options'][2]['current']);

        // ⚠️ THE HREFS ARE THE RULE ITSELF. A sort survives a change of
        // workspace; a board does not, because it may not exist in the one
        // being switched to — `LENS_DROPS` strips it for every NAMED
        // workspace and only those. "All workspaces" keeps the whole query,
        // board included, because nothing about the current view stops
        // applying once nothing is narrowed. `workspace` itself is always
        // last: the request's own copy is unset first and the chosen one
        // appended after.
        $this->assertSame('/spaces?space=' . $beta . '&sort=name&workspace=all', $lens['options'][0]['href']);
        $this->assertSame('/spaces?sort=name&workspace=' . $this->alpha, $lens['options'][1]['href']);
        $this->assertSame('/spaces?sort=name&workspace=' . $this->beta, $lens['options'][2]['href']);
    }

    /**
     * ⚠️ THE COLLABORATION SECTION IS THE ONE WHOSE SUBJECT IS NOT THE
     * SESSION'S WORKSPACE, so every row it draws has to carry `?workspace=`
     * and one control above them has to say which company they are about.
     * Both come from `App\Services\WorkspaceSectionContext`, which the Blade
     * sidebar the Inertia document still paints and this service both ask —
     * one class, so the first paint and the React sidebar cannot draw six
     * rows pointing at two different companies.
     *
     * ⚠️ THE REQUEST IS AN INERTIA ONE NOW (work surfaces page 14 crossed all
     * seven), and this test is unchanged by that on purpose: the chrome is
     * built for the request either way, so what it asserts is the SHAPE, not
     * which host drew it.
     */
    public function test_the_workspace_section_carries_the_chosen_workspace_on_every_row(): void
    {
        $this->asRoot()->get('/workspace/people?workspace=' . $this->beta)->assertOk();

        $section = app(Chrome::class)->props(request())['section'];

        $this->assertSame('workspace', $section['key']);
        $this->assertSame(__('app.collaboration'), $section['title']);
        $this->assertCount(1, $section['rows']);

        foreach (\App\Services\WorkspaceSection::pages() as $key => $page) {
            $row = collect($section['rows'][0]['items'])->firstWhere('key', 'workspace-' . $key);

            $this->assertNotNull($row, $key);
            $this->assertSame('workspace-page-' . $key, $row['id'], $key);
            $this->assertSame(url($page['path']) . '?workspace=' . $this->beta, $row['href'], $key);
        }

        // ⚠️ AND THE FOOT NEVER CARRIES IT. There is no per-workspace version
        // of "start one", and `?workspace=` on it would answer with the same
        // blank form and look as though the link did nothing.
        $this->assertSame(url('/workspace/new'), $section['foot']['href']);
    }

    /**
     * ⚠️ AND NOTHING IS APPENDED WHEN THE PAGE IS ABOUT THE SESSION'S OWN
     * WORKSPACE — the rule the strip has always applied, restated here because
     * the service now owns it. An unconditional `?workspace=` would be
     * harmless to read and wrong to bookmark.
     */
    public function test_the_workspace_section_names_no_workspace_when_it_is_the_session_s_own(): void
    {
        $this->asRoot()->get('/workspace/people')->assertOk();

        $section = app(Chrome::class)->props(request())['section'];

        foreach ($section['rows'][0]['items'] as $row) {
            $this->assertStringNotContainsString('?workspace=', $row['href'], $row['key']);
        }
    }

    /**
     * ⚠️ REWRITTEN AGAINST THE PROPS DIRECTLY — see this file's own docblock
     * for why the Blade `<select id="workspace-sidebar-pick">` this test used
     * to scrape and diff against is gone rather than stood in for with an
     * assertion that cannot fail. Every fact the Blade cross-check used to
     * stand in for — the label, the action, which options exist, their order,
     * which one is selected — is already stated below as a fact about
     * `Chrome::picker()` itself, the same way its sibling tests just below
     * (`test_a_workspace_the_reader_only_belongs_to_is_named_as_one`,
     * `test_the_create_page_offers_the_workspace_being_made_last_and_disabled`)
     * already prove the picker's shape with no Blade page in the loop at all.
     * The React side is `resources/js/web/chrome/__tests__/SectionSidebar
     * .test.tsx`'s `describe('the workspace picker', …)`, which renders this
     * exact prop shape and proves the `<select>` it draws now.
     */
    public function test_the_picker_names_every_workspace_the_reader_is_in_in_order(): void
    {
        $this->asRoot()
            ->get('/workspace/people?workspace=' . $this->beta)
            ->assertOk();

        $picker = app(Chrome::class)->props(request())['section']['picker'];

        $this->assertNotNull($picker);
        $this->assertSame(__('app.workspace_which_label'), $picker['label']);
        $this->assertSame(__('app.workspace_which_show'), $picker['showLabel']);
        $this->assertSame(url('workspace/people'), $picker['action'], 'switching keeps you on the page you are on');

        $this->assertSame(
            [$this->alpha, $this->beta],
            array_column($picker['options'], 'id'),
            'every workspace the reader is in, ordered by name'
        );
        $this->assertSame(['Alpha Org', 'Beta Org'], array_column($picker['options'], 'name'));
        $this->assertSame([false, true], array_column($picker['options'], 'selected'));
        $this->assertSame([false, false], array_column($picker['options'], 'disabled'));
    }

    /**
     * ⚠️ AND A NAME THAT IS NOT THE READER'S TO EDIT SAYS SO, IN THE PROP.
     * The suffix is a server fact about a row, not a sentence the browser
     * composes, so it arrives finished — the same join `picker.blade.php`
     * makes with `@unless ($option['admin'])`.
     */
    public function test_a_workspace_the_reader_only_belongs_to_is_named_as_one(): void
    {
        // ⚠️ THROUGH THE PROVISIONING ROLE. The request connection writes into
        // the ACTIVE workspace and RLS refuses anything else, which is the
        // whole point of it — a membership in a third workspace is exactly the
        // row the request connection may not write.
        DB::connection('pgsql_provisioning')->table('tenant_users')->insert([
            'tenant_id' => $this->gamma, 'user_id' => 981, 'role' => 'member',
            'created_at' => now(), 'updated_at' => now(),
        ]);

        $this->asRoot()->get('/workspace/people')->assertOk();

        $picker = app(Chrome::class)->props(request())['section']['picker'];
        $gamma = collect($picker['options'])->firstWhere('id', $this->gamma);

        $this->assertNotNull($gamma);
        $this->assertSame('Gamma Org — ' . __('app.workspace_you_are_a_member'), $gamma['name']);
    }

    /**
     * ⚠️ THE PROVISIONAL ROW IS LAST, DISABLED, AND STILL THE ONE ON SHOW —
     * and that is not a contradiction, it is the mechanism. A select whose
     * selected option is disabled submits no value at all, so pressing Show on
     * the create page without choosing anything asks for `/workspace` with no
     * workspace named: the reader's own. Anything that draws this contract has
     * to keep it, which is why `disabled` is a field rather than a convention.
     */
    public function test_the_create_page_offers_the_workspace_being_made_last_and_disabled(): void
    {
        $this->asRoot()->get('/workspace/new')->assertOk();

        $section = app(Chrome::class)->props(request())['section'];
        $picker = $section['picker'];

        $this->assertSame(
            [$this->alpha, $this->beta, 0],
            array_column($picker['options'], 'id'),
            'the thing being made belongs last, not sorted into the reader\'s own'
        );
        $this->assertSame(__('app.workspace_unnamed'), $picker['options'][2]['name']);
        $this->assertTrue($picker['options'][2]['disabled']);
        $this->assertTrue($picker['options'][2]['selected']);
        $this->assertSame([false, false], array_column(array_slice($picker['options'], 0, 2), 'disabled'));

        // ⚠️ AND THE ONE PAGE THE FORM DOES NOT POST BACK TO ITSELF. Re-asking
        // for the create page with `?workspace=` would answer with the same
        // blank form and look as though the switch did nothing.
        $this->assertSame(url('/workspace'), $picker['action']);

        // And the six pages are still drawn bare here: id 0 never travels.
        foreach ($section['rows'][0]['items'] as $row) {
            $this->assertStringNotContainsString('?workspace=', $row['href'], $row['key']);
        }
    }

    /**
     * ⚠️ AND NO PICKER FOR A READER WITH ONE WORKSPACE, nor for the two
     * sections that have one answer each. A control naming the only workspace
     * there is would be noise on every page of the section for the commonest
     * kind of account — `picker.blade.php`'s own `count() > 1`, moved into PHP
     * where a test can ask it.
     */
    public function test_a_single_workspace_and_the_other_two_sections_carry_no_picker(): void
    {
        $this->withoutMiddleware(\App\Http\Middleware\SeedTasksDemoSpace::class)
            ->actingAs(User::find(982))
            ->withSession(['active_tenant_id' => $this->gamma])
            ->get('/workspace/people')
            ->assertOk();

        $this->assertNull(app(Chrome::class)->props(request())['section']['picker']);

        $this->asRoot()->get('/system/users')->assertOk()->assertInertia(
            fn (AssertableInertia $page) => $page->where('chrome.section.picker', null)->etc()
        );

        $this->asRoot()->get('/account/profile')->assertOk()->assertInertia(
            fn (AssertableInertia $page) => $page->where('chrome.section.picker', null)->etc()
        );
    }

    public function test_the_banner_names_the_date_the_active_workspace_goes(): void
    {
        TenantContext::apply([$this->alpha, $this->beta], $this->alpha);
        $due = app(WorkspaceDeletion::class)->schedule($this->alpha);

        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page) use ($due): void {
            $page->where('chrome.banner.text', __('app.workspace_delete_banner', ['date' => $due->isoFormat('LL')]))
                ->where('chrome.banner.linkLabel', __('app.workspace_delete_banner_link'))
                ->where('chrome.banner.linkHref', url('/workspace/danger'))
                ->etc();
        });
    }

    /**
     * ⚠️ SENT ON EVERY REQUEST, NEVER NULL — only the browser knows the
     * device's zone, so the client decides whether to draw anything; this
     * proves the two facts it decides from, and that a reader with neither a
     * stored zone nor the preference gets `''` and `false` rather than a
     * missing key.
     */
    public function test_the_timezone_fact_states_the_stored_zone_and_the_auto_preference(): void
    {
        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            $page->where('chrome.timezone.stored', '')
                ->where('chrome.timezone.auto', false)
                ->etc();
        });

        DB::table('users')->where('id', 981)->update(['timezone' => 'Europe/Rome']);
        app(\App\Services\TimezonePreference::class)->remember(981, true);

        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            $page->where('chrome.timezone.stored', 'Europe/Rome')
                ->where('chrome.timezone.auto', true)
                ->etc();
        });
    }

    /**
     * ⚠️ THE BLOCK-REPEAT EDITOR'S NINE WORDS RIDE ON THE CHROME, AND `/trash`
     * IS THE POINT RATHER THAN AN ACCIDENT. The editor opens from three places
     * — a chip on the day agenda, a row on Home's "Today" card, a chip on the
     * planner's clock — and the ⋯ panel that opens it
     * (`resources/js/web/menu/row.ts`) is on every page. Its Blade ancestor was
     * included from the layout for exactly that reason, and `Chrome::dialogs()`
     * is that reason restated: asked of a screen with no block on it at all,
     * the words are still there. A per-screen prop would be one the third
     * surface forgot, silently — `row.ts` gates the editor row on the seam
     * existing, so a forgotten surface draws no row rather than breaking.
     *
     * ⚠️ AND THE WORDS THEMSELVES, NOT ONLY THE SHAPE. Four of the nine are
     * ROOT-level lang keys, which the browser translator cannot reach at all:
     * a key renamed in `lang/en/app.php` alone makes `__('app.repeat_every')`
     * resolve to the literal string `app.repeat_every`, which type-checks
     * cleanly and renders as itself on the interval field's own label.
     * `BlockRepeatLabelsAgreeTest` is the authority for the English table;
     * this asserts that whatever that service resolves actually ARRIVES on a
     * page object, which is the half a unit test of the service cannot see.
     */
    public function test_the_shell_dialogs_carry_the_block_repeat_editors_own_words(): void
    {
        $this->asRoot()->get('/trash')->assertInertia(function (AssertableInertia $page): void {
            $page->where('chrome.dialogs.blockRepeat.repeat', 'Repeat')
                ->where('chrome.dialogs.blockRepeat.repeatDaily', 'Every day')
                ->where('chrome.dialogs.blockRepeat.repeatWeekly', 'Every week')
                ->where('chrome.dialogs.blockRepeat.repeatMonthly', 'Every month')
                ->where('chrome.dialogs.blockRepeat.repeatYearly', 'Every year')
                // The four root-only keys — see this test's own docblock.
                ->where('chrome.dialogs.blockRepeat.repeatEvery', 'Every')
                ->where('chrome.dialogs.blockRepeat.repeatOnDays', 'On these days')
                ->where('chrome.dialogs.blockRepeat.repeatEndsOn', 'Until')
                ->where('chrome.dialogs.blockRepeat.repeatEndsNever', 'Never')
                ->etc();
        });

        // ⚠️ AND NOTHING ELSE UNDER `dialogs` BUT `search` AND `quickAdd` YET,
        // ASSERTED SO THE NEXT WINDOW TO CROSS HAS TO COME PAST THIS LINE. The
        // key is nested rather than a bare `chrome.blockRepeat` precisely so
        // round 4b (the search overlay and quick add, both landed) and round 5
        // can add siblings; a sibling added without a `types.ts` field is a
        // shell reading `undefined`.
        $dialogs = (array) $this->asRoot()->get('/trash')->inertiaProps('chrome.dialogs');

        $this->assertSame(['blockRepeat', 'search', 'quickAdd'], array_keys($dialogs));

        // ⚠️ AND `quickAdd` CARRIES BOTH ITS HALVES, because only one of them
        // is a word. `quickWords` is `app.quick_add_words` — the seventeen
        // sigil spellings the parser matches against — and its writer until
        // round 4b-ii was a `<script>` at the foot of the deleted partial. A
        // `labels`-only bundle would draw the box correctly and stop `@tomorrow`
        // parsing, with nothing in this repository to say so.
        $quickAdd = (array) $this->asRoot()->get('/trash')->inertiaProps('chrome.dialogs.quickAdd');

        $this->assertSame(['labels', 'quickWords', 'suggestions'], array_keys($quickAdd));
    }

    /**
     * ⚠️ A GUEST SCREEN IS HANDED NO CHROME AT ALL, AND THE DIALOG BUNDLE GOES
     * WITH IT. {@see \App\Http\Middleware\HandleInertiaRequests} is where the
     * null is decided, on the `GUEST` request attribute rather than on
     * `$request->user() === null` — `/login/app/confirm` is `auth`-gated and
     * still guest-SHAPED.
     *
     * ⚠️ AND THE BROWSER REFUSES IT A SECOND TIME, WHICH IS WHY THIS TEST CAN
     * ASSERT THE WHOLE PROP RATHER THAN THE BUNDLE INSIDE IT. A guest screen
     * is drawn by `resources/js/pages/inertia-auth.tsx`, which sets no layout,
     * so `web/chrome/Shell.tsx` is never mounted there and neither is any
     * dialog host — `window.TasksBlockRepeat.ask` is absent because nothing
     * published it, not because a null prop withdrew it. Adding `dialogs` to
     * the guest payload would therefore not even draw an editor; it would just
     * ship nine words to a page with no shell to read them.
     */
    public function test_a_guest_screen_is_offered_no_dialog_words_because_it_is_offered_no_chrome(): void
    {
        $this->get('/login')->assertOk()->assertInertia(function (AssertableInertia $page): void {
            $page->where('chrome', null)->etc();
        });
    }

    /**
     * ⚠️ `Chrome::REACT` DECIDES WHICH LINKS ARE INERTIA VISITS. A path listed
     * there that a controller answers with Blade would make the shell ask for
     * JSON and receive a document; one missing would make a React destination
     * a full page load. Each is asked as Inertia asks.
     *
     * ⚠️ AND `Chrome::REACT_EXACT`, BESIDE IT — page 5's `/spaces` included,
     * since it is exactly as much a promise that a real GET answers Inertia
     * as anything in the prefix list is.
     */
    public function test_every_react_path_answers_an_inertia_visit(): void
    {
        // ⚠️ THE VERSION HEADER, OR A BUILT CHECKOUT ANSWERS 409. The middleware
        // hashes the Vite manifest when there is one, and a visit naming no
        // version is told to reload rather than given a page.
        $version = (new \App\Http\Middleware\HandleInertiaRequests())->version($this->app['request']);

        // ⚠️ `/t` AND `/join` ARE EXCLUDED HERE, NOT ASSERTED THE SAME WAY AS
        // THEIR 20-ODD SIBLINGS, AND THIS IS PERMANENT RATHER THAN A
        // WORK-SURFACES-PAGE-10 STOPGAP. Every other entry is a concrete,
        // requestable path; `/t` and `/join` are bare prefixes over
        // `/t/{task}` and `/join/{token}` and are not themselves routes — a
        // GET against either literal string 404s whether or not the real page
        // answers Inertia, because it names no task or token. See
        // `test_the_task_page_answers_an_inertia_visit` and
        // `test_the_join_page_answers_an_inertia_visit`, right below, for the
        // real things this exclusion stands in for.
        foreach (array_diff([...Chrome::REACT, ...Chrome::REACT_EXACT], ['/t', '/join']) as $path) {
            $this->asRoot()
                ->withHeaders(array_filter([
                    'X-Inertia' => 'true',
                    'X-Requested-With' => 'XMLHttpRequest',
                    'X-Inertia-Version' => $version,
                ]))
                ->get($path)
                ->assertOk()
                ->assertHeader('X-Inertia', 'true')
                ->assertJsonStructure(['component', 'props' => ['chrome']]);
        }
    }

    /**
     * ⚠️ WORK SURFACES PAGE 10, BATCH 10D — THE FLIP ITSELF. Batch 10a listed
     * `/t` in `Chrome::REACT` a batch ahead of the render (`Chrome::isReact()`
     * matched it while `TaskController::page()` still answered
     * `view('app.task', ...)`); this test used to pin both halves of that
     * split truth (`test_the_task_page_is_listed_react_but_not_yet_inertia`).
     * `page()` answers `Inertia::render()` now, so there is only one thing
     * left to prove: a real task's `/t/{id}` answers an Inertia visit, same
     * as everything else `Chrome::REACT` lists.
     *
     * ⚠️ A REAL TASK, BECAUSE `/t/{task}` HAS NO LITERAL FORM TO PUT IN A
     * LIST. Unlike every entry in `Chrome::REACT`, this route needs an id —
     * exactly why `/t` itself, the bare prefix, is what is listed there, and
     * why this test cannot simply join the loop above.
     */
    public function test_the_task_page_answers_an_inertia_visit(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);

        $taskId = (int) DB::table('tasks')->insertGetId([
            'space_id' => $this->boards[$this->alpha], 'title' => 'Confirm the marquee delivery window',
            'created_by' => 981, 'assigned_to' => 981,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        DB::table('space_links')->insert([
            'task_id' => $taskId, 'space_id' => $this->boards[$this->alpha], 'rank' => 'a0001',
            'is_home' => true, 'is_listed' => true, 'linked_at' => now(), 'linked_by' => 981,
        ]);

        $this->assertTrue(Chrome::isReact('/t/' . $taskId));

        $version = (new \App\Http\Middleware\HandleInertiaRequests())->version($this->app['request']);

        $this->asRoot()
            ->withHeaders(array_filter([
                'X-Inertia' => 'true',
                'X-Requested-With' => 'XMLHttpRequest',
                'X-Inertia-Version' => $version,
            ]))
            ->get('/t/' . $taskId)
            ->assertOk()
            ->assertHeader('X-Inertia', 'true')
            ->assertJsonStructure(['component', 'props' => ['chrome', 'task' => ['id', 'title']]]);
    }

    /**
     * ⚠️ THE LAST WORK-SURFACE BLADE PAGE'S OWN FLIP. `InvitationController::
     * show()` answered `view('app.join', ...)` for a signed-in reader;
     * `app/join.blade.php` is gone and the same branch now answers
     * `appScreen('App/Join', ...)`, same as every other crossed page.
     *
     * ⚠️ A REAL INVITATION, FOR `/t`'s OWN REASON. `/join/{token}` has no
     * literal form to put in a list — `/join` itself, the bare prefix, is
     * what `Chrome::REACT` lists, and this test cannot join the loop above.
     */
    public function test_the_join_page_answers_an_inertia_visit(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);

        $token = app(\App\Services\Invitations::class)->create($this->alpha, 981, 'member');

        $this->assertTrue(Chrome::isReact('/join/' . $token));

        $version = (new \App\Http\Middleware\HandleInertiaRequests())->version($this->app['request']);

        $this->asRoot()
            ->withHeaders(array_filter([
                'X-Inertia' => 'true',
                'X-Requested-With' => 'XMLHttpRequest',
                'X-Inertia-Version' => $version,
            ]))
            ->get('/join/' . $token)
            ->assertOk()
            ->assertHeader('X-Inertia', 'true')
            ->assertJsonStructure(['component', 'props' => ['chrome', 'state']]);
    }

    /**
     * ⚠️ `settings` IS SHARED ON EVERY INERTIA VISIT, NOT ONLY ON `/account/*`
     * — the dialog is an island that can open from any page, `/trash`
     * included. See App\Services\SettingsDialog, pinned in detail by
     * `SettingsDialogPropsTest`; this is only the wiring in
     * `HandleInertiaRequests::share()`.
     */
    public function test_trash_shares_a_settings_prop_with_tabs_and_an_index(): void
    {
        $this->asRoot()->get('/trash')->assertOk()->assertInertia(function (AssertableInertia $page): void {
            $page->has('settings.tabs', 10)
                ->has('settings.index')
                ->where('settings.tabs.0.key', 'account-profile')
                ->has('settings.sections')
                ->etc();
        });
    }

    /**
     * ⚠️ THE BOARD'S OWN HALF OF `test_every_react_path_answers_an_inertia_visit`.
     * That loop walks `Chrome::REACT` + `REACT_EXACT`; a board is in neither —
     * it is `SpacePath::isBoardPath()` inside `isReact()` — and, exactly like
     * `/t/{task}` above, it needs a real id, so it cannot join the loop. With
     * nothing here, `isReact()` could go on claiming a board path for a year
     * after the route stopped answering Inertia, and the only symptom would be
     * `#inertia-error-dialog` opening on a rail pin.
     *
     * ⚠️ THROUGH `space_path()`, THE SAME BUILDER `Chrome::pins()` USES, so
     * what is asked for is the address the rail actually links to — id, slug
     * and all — rather than a hand-typed `/spaces/13`.
     */
    public function test_a_board_answers_an_inertia_visit_and_is_claimed_by_isreact(): void
    {
        TenantContext::apply([$this->alpha], $this->alpha);

        $path = space_path(['id' => $this->boards[$this->alpha], 'name' => 'Marketing']);

        $this->assertTrue(Chrome::isReact($path), $path);

        $version = (new \App\Http\Middleware\HandleInertiaRequests())->version($this->app['request']);

        $this->asRoot()
            ->withHeaders(array_filter([
                'X-Inertia' => 'true',
                'X-Requested-With' => 'XMLHttpRequest',
                'X-Inertia-Version' => $version,
            ]))
            ->get($path)
            ->assertOk()
            ->assertHeader('X-Inertia', 'true')
            ->assertJsonStructure(['component', 'props' => ['chrome']]);
    }

    public function test_is_react_matches_by_segment(): void
    {
        $this->assertTrue(Chrome::isReact('/trash'));
        $this->assertTrue(Chrome::isReact('/system/users/42'));
        $this->assertTrue(Chrome::isReact('http://piju.test/system/workspaces/7?x=1'));
        $this->assertFalse(Chrome::isReact('/trashy'));

        // ⚠️ `/spaces` IS STILL `REACT_EXACT`, NOT `REACT`, AND THE BOARD FLIP
        // IS WHY THAT MATTERS MORE NOW RATHER THAN LESS. A `/spaces` PREFIX
        // entry would claim the board — which is wanted — AND `/spaces/new`,
        // `/spaces/{space}/settings`, `/spaces/{space}/icon` and thirty-odd
        // siblings, which is not. The board is claimed by
        // `SpacePath::isBoardPath()` instead: one segment, nothing under it.
        $this->assertTrue(Chrome::isReact('/spaces'));
        // Trailing slash — the normalised path answers the same either way.
        $this->assertTrue(Chrome::isReact('/spaces/'));

        // ⚠️ THE BOARD, WHICH CROSSED IN THIS COMMIT. Slug or no slug, and
        // with the trailing slash the normaliser trims.
        $this->assertTrue(Chrome::isReact('/spaces/13-marketing-site'));
        $this->assertTrue(Chrome::isReact('/spaces/13'));
        $this->assertTrue(Chrome::isReact('/spaces/13-marketing-site/'));
        $this->assertTrue(Chrome::isReact('http://piju.test/spaces/13-marketing-site'));

        // ⚠️ AND EVERY `?view=` ON IT, BECAUSE `isReact()` DROPS THE QUERY.
        // This is only honest because `board`, `list`, `calendar` and
        // `timeline` crossed together and `activity`/`files`/`notes`/`trash`
        // already answered Inertia — see `Chrome::isReact()`'s own ⚠️. One
        // view left behind and the rail would `<Link>` into a Blade 200,
        // which opens `#inertia-error-dialog` rather than full-loading.
        foreach (['list', 'calendar', 'timeline', 'activity', 'files', 'notes', 'trash'] as $view) {
            $this->assertTrue(
                Chrome::isReact('/spaces/13-marketing-site?view=' . $view),
                '?view=' . $view . ' normalises to the board path'
            );
        }

        // ⚠️ THE BLAST RADIUS, ASSERTED THE OTHER WAY. Each of these would be
        // claimed by a `/spaces` prefix entry, and each stays FALSE because
        // `isBoardPath()` allows exactly one segment of `[0-9]+(-…)?` and
        // nothing beyond it. Without these a loosened regex passes every
        // positive above.
        $this->assertFalse(Chrome::isReact('/spaces/new'), 'a literal segment is not an id');
        $this->assertFalse(Chrome::isReact('/spaces/13-marketing-site/settings'));
        $this->assertFalse(Chrome::isReact('/spaces/13/settings'));
        $this->assertFalse(Chrome::isReact('/spaces/13/icon'));
        $this->assertFalse(Chrome::isReact('/spaces/13/labels'));
        $this->assertFalse(Chrome::isReact('/spaces/13/quick-add'));
        $this->assertFalse(Chrome::isReact('/spaces/13/notes/link-options'));
        $this->assertFalse(Chrome::isReact('/spaces/pins/reorder'));
        $this->assertFalse(Chrome::isReact('/spaces/13/pin'), 'a write path is not a board');

        // ⚠️ `/search` IS `REACT_EXACT` TOO (work surfaces page 6), and for the
        // same reason: `/search/results` and `/search/facets` are JSON
        // endpoints the quick-search modal depends on, and a prefix match
        // would have claimed both.
        $this->assertTrue(Chrome::isReact('/search'));
        // `isReact()` drops the query, so a search term still normalises to
        // the bare path and matches.
        $this->assertTrue(Chrome::isReact('/search?q=x'));
        $this->assertFalse(Chrome::isReact('/search/results'));
        $this->assertFalse(Chrome::isReact('/search/facets'));

        // ⚠️ `/` IS `REACT_EXACT`, AND IT CANNOT BE ANYTHING ELSE (work
        // surfaces page 8). The Home href is '/', which normalises to '/': in
        // the PREFIX list every path in the product would be a child of it.
        $this->assertTrue(Chrome::isReact('/'));
        $this->assertTrue(Chrome::isReact('http://piju.test/?workspace=7'));
        // ⚠️ `/plan` IS `REACT_EXACT` TOO, WORK SURFACES PAGE 13, AND THIS
        // ASSERTION IS WHY. It was written when `/plan` was Blade, as the one
        // that would catch a careless `Chrome::REACT` entry — and it did: the
        // batch that crossed the page put `/plan` in the PREFIX list, where
        // the segment match claimed all eleven of its JSON children. Flipped
        // to `assertTrue` here, with the children asserted the other way
        // below, which is the pair that keeps the distinction alive.
        $this->assertTrue(Chrome::isReact('/plan'));
        $this->assertTrue(Chrome::isReact('/plan/'));
        $this->assertTrue(Chrome::isReact('/plan?day=2026-09-15'));
        $this->assertTrue(Chrome::isReact('http://piju.test/plan?day=2026-09-15'));

        // ⚠️ THE BLAST RADIUS A PREFIX ENTRY WOULD HAVE CLAIMED. Every one of
        // these is JSON and none answers an Inertia visit; the rail links to
        // none of them, which is exactly why a prefix entry here would have
        // gone unnoticed until somebody added a link.
        foreach ([
            '/plan/head',
            '/plan/slot',
            '/plan/suggest',
            '/plan/extract',
            '/plan/close',
            '/plan/close/facts',
            '/plan/close/tomorrow',
            '/plan/priority',
            '/plan/week/facts',
            '/plan/week/intentions',
            '/plan/week/intentions/held',
            '/plan/week/close',
        ] as $endpoint) {
            $this->assertFalse(Chrome::isReact($endpoint), $endpoint . ' is JSON, not an Inertia screen');
        }

        // ⚠️ `/mine` WAS THE ONE CONDITIONAL ANSWER IN THIS METHOD, AND NOW
        // ISN'T — `config('tasks.react_mine')` and `my-tasks.blade.php` are
        // both deleted, and `Chrome::REACT_EXACT` (`:233`) lists `/mine`
        // unconditionally alongside `/spaces`, `/search`, `/` and `/plan`.
        // The two-sided assertion this replaces existed to prove `isReact()`
        // could only be right about ONE of the flag's two states; with no
        // flag left, the constant answer is the only one there is to prove.
        $this->assertTrue(Chrome::isReact('/mine'), '/mine is an unconditional REACT_EXACT entry now');
        // The query is dropped, so a remembered view rides the same answer.
        $this->assertTrue(Chrome::isReact('/mine?view=timeline'));

        // ⚠️ A SPACE'S SETTINGS CROSSED AT WORK SURFACES PAGE 9, AND ONLY ONE
        // OF ITS TWO PATHS CAN BE LISTED. `/mine/settings` has a literal form
        // and is safe in the PREFIX list — a `REACT` prefix entry of its own,
        // unconditional exactly like `/mine` above it now.
        $this->assertTrue(Chrome::isReact('/mine/settings'));
        // A board's settings has no literal form to list — `/spaces` is
        // `REACT_EXACT` precisely so it claims none of its children — so this
        // stays false.
        //
        // ⚠️ AND IT STAYS FALSE NOW THE BOARD ITSELF HAS CROSSED, which is the
        // one assertion in this method that the board flip could most easily
        // have broken: `SpacePath::isBoardPath()` allows ONE segment after
        // `/spaces`, so a board's own settings page is not a board. The mast's
        // gear therefore still full-loads — a document load onto a screen that
        // does answer Inertia, which is a wasted teardown and not the error
        // dialog, and the price of `/spaces/{space}/settings` having no
        // spellable form.
        $this->assertFalse(Chrome::isReact('/spaces/13-marketing-site/settings'));

        // ⚠️ THE NINE ACCOUNT TABS, AND EXACTLY THOSE. The list is the paths
        // of `TasksNavigation::groups()['account']`, read from that table
        // rather than retyped — a tenth tab added there without a screen, or
        // a bare `/account` slipped into `Chrome::REACT`, both fail here.
        $tabs = array_column(TasksNavigation::groups()['account'], 'path');
        sort($tabs);

        $listed = array_values(array_filter(
            Chrome::REACT,
            static fn (string $path): bool => str_starts_with($path, '/account')
        ));
        sort($listed);

        $this->assertSame($tabs, $listed, 'the account half of Chrome::REACT is exactly the nine tabs');

        foreach ($tabs as $path) {
            $this->assertTrue(Chrome::isReact($path), $path);
        }

        // ⚠️ AND NOT `/account` ITSELF, NOR ANYTHING ELSE UNDER IT. A bare
        // `/account` in the list would have claimed all three of these.
        $this->assertFalse(Chrome::isReact('/account'));
        $this->assertFalse(Chrome::isReact('/account/devices'));
        $this->assertFalse(Chrome::isReact('/account/language'));

        // ⚠️ `/workspace` IS THE OPPOSITE CASE TO `/spaces`, AND THE PREFIX IS
        // WHY IT IS ONE ENTRY (work surfaces page 14). All six of its children
        // are Inertia screens, so a bare prefix claims exactly the seven that
        // crossed and nothing that did not — where `/spaces` in this list
        // would have claimed every board.
        $this->assertTrue(Chrome::isReact('/workspace'));

        foreach (\App\Services\WorkspaceSection::pages() as $key => $page) {
            $this->assertTrue(Chrome::isReact($page['path']), $key);
        }

        $this->assertTrue(Chrome::isReact('/workspace/new'));
        // And a sibling STRING is not a child: the match is by segment, the
        // same thing `/trashy` proves at the top of this test.
        $this->assertFalse(Chrome::isReact('/workspaces'));

        // A write path under a listed tab does match, and that is harmless:
        // nothing asks `isReact()` about a path this class never builds a
        // link to. Pinned so the reason is written down rather than assumed.
        $this->assertTrue(Chrome::isReact('/account/profile/avatar'));

        // ⚠️ `/notes` IS `REACT_EXACT` FOR `/spaces`'s REASON AGAIN
        // (dev-docs/2026-09-23-notes-page.md D5). A `REACT` prefix entry
        // would also claim `/notes/{note}/open` (a redirecting GET) and
        // `/notes/{note}/card` (a JSON GET) — neither answers Inertia.
        $this->assertTrue(Chrome::isReact('/notes'));
        $this->assertTrue(Chrome::isReact('/notes?nq=x'));
        $this->assertFalse(Chrome::isReact('/notes/42/open'));
        $this->assertFalse(Chrome::isReact('/notes/42/card'));
    }

    /**
     * The board clause's blast radius, read off `routes/app.php` rather than
     * retyped.
     *
     * ⚠️ THIS IS THE TEST THE BOARD FLIP NEEDED AND THE TWO LISTS CANNOT
     * GIVE. `test_every_react_path_answers_an_inertia_visit` walks
     * `Chrome::REACT` + `REACT_EXACT` and asks each entry for an Inertia
     * response; the board is in NEITHER list — it is
     * `SpacePath::isBoardPath()` inside `isReact()` — so nothing above would
     * notice that predicate widening. A hand-written list of counter-examples
     * would not either: it can only refuse the paths somebody thought of, and
     * the hazard is the route added next month.
     *
     * So the route table itself is the fixture. Every registered path under
     * `/spaces`, GET and POST alike, with `{space}` spelled as a real board
     * address — and exactly two may be claimed: `/spaces` (the list,
     * `REACT_EXACT`) and `/spaces/{space}` (the board). Loosen the predicate
     * to a prefix and `/spaces/{space}/settings` and thirty-odd siblings join
     * the claimed list; narrow it and the board leaves it.
     */
    public function test_isreact_claims_exactly_one_route_under_spaces(): void
    {
        $claimed = [];
        $seen = 0;

        foreach (\Illuminate\Support\Facades\Route::getRoutes() as $route) {
            $uri = '/' . ltrim($route->uri(), '/');

            if ($uri !== '/spaces' && !str_starts_with($uri, '/spaces/')) {
                continue;
            }

            $seen++;

            // ⚠️ A REAL BOARD ADDRESS, SLUG AND ALL, because that is the shape
            // the chrome actually builds (`space_path()`), and the shape
            // `SpacePath::PATTERN` constrains `{space}` to on the routes that
            // bother. `{view}` is a saved view's id.
            $path = str_replace(['{space}', '{view}'], ['13-marketing-site', '9'], $uri);

            if (Chrome::isReact($path)) {
                $claimed[implode('|', $route->methods()) . ' ' . $uri] = true;
            }
        }

        $this->assertGreaterThan(
            20,
            $seen,
            'the route table was not read — a zero-route sweep would make the assertion below vacuous'
        );

        $claimed = array_keys($claimed);
        sort($claimed);

        $this->assertSame(
            [
                'GET|HEAD /spaces',
                'GET|HEAD /spaces/{space}',
                // ⚠️ THE ONE WRITE PATH IN THE LIST, AND IT IS THE HARMLESS
                // COLLISION THIS FILE ALREADY RECORDS FOR
                // `/account/profile/avatar`: `POST /spaces` shares its URI with
                // the board list, `isReact()` is asked about a PATH and knows
                // no methods, and nothing ever builds a `<Link>` to a form
                // action. The sweep keeps the POSTs in rather than filtering to
                // GET, because they are thirty of the thirty-two paths a
                // `/spaces` prefix entry would wrongly claim — dropping them
                // would throw away most of what this test watches.
                'POST /spaces',
            ],
            $claimed,
            'only the board list and the board itself may be Inertia destinations under /spaces'
        );
    }
}
