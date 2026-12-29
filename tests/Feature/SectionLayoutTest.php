<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\TenantProvisioner;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia;
use Tests\Concerns\BuildsTaskSchema;
use Tests\TestCase;

/**
 * The three full-screen sections — the account, the workspace, the product —
 * and the one rule they share: no rail, no bottom bar, no window over work.
 *
 * ⚠️ WHAT THIS PINS IS THE ACCIDENTAL OPEN. On a Collaboration page the app
 * rail used to stay, with the Account item one row under the current one, so
 * a missed click raised the person's preferences over the workspace's
 * settings. Its sidebar is the section's own pages now, and there is no rail
 * to miss. See dev-docs/2026-09-03-pijuapp-settings-surfaces.md.
 *
 * ⚠️ AND THE DIALOG IS REACT, WITH A NARROWER GUARD THAN IT HAD —
 * dev-docs/2026-09-05-react-settings-dialog.md §3.1. `app/layouts/admin.blade.php`
 * used to exclude the island from ALL THREE sections (`empty($sectionNav)`);
 * it now excludes `system` and `account` BY NAME, so a `/workspace/*` page is
 * offered the dialog again — a workspace admin's errand is not a settings
 * surface the way `/account/*` is, and the accidental open it used to be is
 * gone with the rail that caused it. What a Blade page carries is
 * `id="piju-settings-root"` plus the `piju-settings` blob, both from
 * `app/partials/settings-dialog.blade.php`.
 *
 * ⚠️ AND AN INERTIA PAGE CARRIES NEITHER, though it is neither system nor
 * account: the layout's second guard is `reactShell`, and there
 * `resources/js/web/chrome/Shell.tsx` draws the same Host inside the tree
 * that is already running. Two React roots on one document would be two
 * dialogs and two `<Appearance>` observers.
 *
 * ⚠️ WHICH IS NOW WHAT THE WHOLE COLLABORATION SECTION GETS. Work surfaces
 * page 14 crossed all seven `/workspace*` screens in one commit, so the
 * `sectionNav` guard above never fires for them any more — `reactShell` gets
 * there first, and the dialog reaches those pages as the shared `settings`
 * Inertia prop instead of as an island. Everything this file used to read out
 * of the section's Blade markup that the section no longer draws — the strip
 * and its picker, which were `app/workspace/nav.blade.php`'s — is asserted
 * against `chrome.section` instead.
 *
 * ⚠️ AND THERE IS NO "BESIDE" ANY MORE, WHICH IS THE FURTHER CHANGE THIS FILE
 * WAS WRITTEN AGAINST. `resources/views/inertia.blade.php` is a standalone
 * document now: `#app` holds a static, `aria-hidden` skeleton with no ids, no
 * labels and no `data-section` — see that view's own docblock — so nothing
 * this file used to read as "the first paint's own regexes" exists in server
 * HTML at all any more, for a section page or a work page alike.
 * `resources/js/pages/inertia.tsx` never renders server-side either
 * ({@see InertiaFitsTheLayoutTest}'s own note on `data-server-rendered`), so
 * the rail, the section sidebar, the strip and its picker are React's alone
 * from the first frame. What survives to assert against is the `chrome` prop
 * itself — read here the way `ChromePropsTest` reads it, either through
 * `$response->assertInertia()` or `app(Chrome::class)->props(request())`
 * straight after the request — plus the handful of facts that are still
 * genuinely server-rendered outside `#app` (the stylesheet list the layout
 * `@vite`s, and the body class).
 *
 * ⚠️ THE QUICK-ADD PARTIAL WAS ON THAT LIST AND IS GONE, WHICH LEAVES NO
 * SERVER-RENDERED MARKUP OUTSIDE `#app` AT ALL. Round 4b-ii (2026-09-18)
 * deleted `app.partials.quick-add` and `quick-add-pick`, so the last chrome
 * partial `inertia.blade.php` still `@include`d has followed
 * `app/partials/settings-dialog.blade.php` and `app.partials.task-drawer` out
 * of the document. Both of this file's quick-add assertions moved the way the
 * settings dialog's did: the positive one (`/mine`) now asks for the `chrome`
 * prop that decides whether the page has a composer rather than the id the
 * partial printed, and the negative one (a section page) is gone, because a
 * string no response can carry is an assertion that can never fail. What was
 * behind the negative — "a section page composes no task" — is a client-side
 * rule now and is asserted in
 * `resources/js/web/chrome/__tests__/Shell.test.tsx`.
 *
 * ⚠️ ONE RULE HAS NO SERVER SIDE LEFT AT ALL: WHICH ROW IS *ACTIVE*.
 * `App\Services\Chrome::section()` puts no `active` flag on an item by
 * design — the request that first draws the document is not the request that
 * decides which row lights after a later Inertia visit, so the row a reader
 * is on is published by the mounted SCREEN calling `useChrome()`
 * (`resources/js/web/chrome/useChrome.ts`), read back by `lit.keys`
 * entirely client-side. A PHP test cannot see that hand-off; where this file
 * used to assert an `active` class by regex, it now says so and points at
 * `resources/js/web/chrome/__tests__/SectionSidebar.test.tsx` /
 * `WorkspaceStrip.test.tsx`, which render the same components with `lit`
 * supplied and pin exactly this.
 *
 * ⚠️ AND ANOTHER RULE HAS NO SERVER SIDE LEFT AT ALL EITHER: THE ISLAND ITSELF,
 * which this file once asserted only by absence.
 * `assertSettingsIslandAbsent()`/`assertSettingsIslandPresent()`/
 * `settingsBlob()` used to scrape `id="piju-settings-root"` and
 * `<script id="piju-settings">` out of `getContent()` — the exact two ids
 * `app/partials/settings-dialog.blade.php` printed. That partial is deleted
 * this round, so no response this application can ever hand back carries
 * either id again: the five `assertSettingsIslandAbsent()` calls below had
 * gone vacuous the moment the partial left (they could never fail), and
 * `assertSettingsIslandPresent()`/`settingsBlob()` had already lost every
 * caller. All three are removed rather than repointed — there is no HTML
 * fact left for a PHP test to check. "Don't draw the dialog twice" still has
 * a live half, but it lives client-side now:
 * `resources/js/web/chrome/Shell.tsx`'s `NO_DIALOG_SECTIONS` decides whether
 * `<SettingsHost>` mounts at all, fed by `chrome.section.key` — which
 * `test_an_account_page_lists_the_persons_tabs_in_three_labelled_groups()`
 * and `test_a_system_page_lists_the_products_screens_for_a_superadmin()`
 * below already pin to `account`/`system`. The suppression itself is
 * `resources/js/web/chrome/__tests__/Shell.test.tsx`'s own
 * `describe('the settings dialog', …)` block ("is not mounted on a system
 * section page" / "…on an account section page — the tabs are the
 * dialog") — that is where this rule actually lives now, not here.
 */
final class SectionLayoutTest extends TestCase
{
    use BuildsTaskSchema;

    public function test_a_workspace_page_is_a_section_with_its_own_sidebar_and_leaves_the_dialog_to_react(): void
    {
        $response = $this->actingAs($this->tenantAdmin('boss'))
            ->get('/workspace/reminders')
            ->assertOk();

        $html = $response->getContent();

        // ⚠️ STILL REAL: the body class is composed by `inertia.blade.php`
        // itself from `TasksNavigation::sectionFor()`, not by anything
        // `#app` draws, so it is on every document regardless of the
        // skeleton inside `#app`.
        $this->assertStringContainsString('tasks-section', $this->bodyClass($html));

        // ⚠️ NOT `assertStringNotContainsString('id="tasks-quick-add"')` ANY
        // MORE, AND FOR THE SETTINGS DIALOG'S OWN REASON — see this class's
        // docblock. Round 4b-ii deleted `app.partials.quick-add`, so no
        // response this application can hand back carries that id again and
        // the assertion could never have failed. It was a real server guard
        // while it lasted: `inertia.blade.php` gated the `@include` on
        // `empty($inertiaSection)`, because quick add is a window over WORK
        // and a section is an errand away from it.
        //
        // THE GUARD ITSELF IS ALIVE AND HAS MOVED CLIENT-SIDE, exactly as the
        // settings dialog's did: `Shell.tsx` hands `<QuickAddHost />` a null
        // bundle whenever `chrome.section` is non-null, which withdraws the
        // box and makes `window.TasksQuickAdd.open()` answer false. The server
        // fact that feeds it is `chrome.section.key`, asserted three lines
        // below; the suppression itself is pinned in
        // `resources/js/web/chrome/__tests__/Shell.test.tsx` ("hands quick add
        // no bundle on a section page"), which is where this rule lives now.

        $response->assertInertia(function (AssertableInertia $page): void {
            $section = $page->toArray()['props']['chrome']['section'];

            $this->assertSame('workspace', $section['key']);
            $this->assertSame(url('/'), $section['backHref']);
            $this->assertSame(__('app.section_back'), $section['backLabel']);
            $this->assertCount(1, $section['rows']);

            // No rail and no bottom bar beside a section: `Chrome::props()`
            // nulls both whenever the request resolves to one, which is the
            // server half of "no rail item, no bottom bar, no window over
            // work" now that neither is drawn server-side for ANY page.
            $chrome = $page->toArray()['props']['chrome'];
            $this->assertNull($chrome['rail']);
            $this->assertNull($chrome['bottom']);

            foreach (\App\Services\WorkspaceSection::pages() as $key => $meta) {
                $row = collect($section['rows'][0]['items'])->firstWhere('key', 'workspace-' . $key);

                $this->assertNotNull($row, $key);
                $this->assertSame('workspace-page-' . $key, $row['id'], $key);
                $this->assertSame(url($meta['path']), $row['href'], $key);
                // ⚠️ AND EVERY ROW IS AN INERTIA VISIT SINCE THE FLIP. One
                // `Chrome::REACT` entry, `/workspace`, claims all seven by
                // prefix; a row still reading false here would tear the shell
                // down and redraw it identically.
                $this->assertTrue($row['inertia'], $key);
            }

            $this->assertSame('workspace-page-new', $section['foot']['id']);
            $this->assertTrue($section['foot']['inertia']);
        });

        // ⚠️ WHICH ROW IS *ACTIVE* — Reminders, here — HAS NO SERVER FACT TO
        // READ ANY MORE: see this file's own class docblock. Proven instead
        // by `resources/js/web/chrome/__tests__/SectionSidebar.test.tsx`
        // ("the back row" / row-lighting specs) and
        // `WorkspaceStrip.test.tsx`, which render `SectionSidebar` /
        // `WorkspaceStrip` with a `lit` value and pin the `active` class.

        // ⚠️ AND THE DIALOG IS NOT AN ISLAND HERE ANY MORE, WHICH IS THE
        // CHANGE. The `sectionNav` guard would have let it through — a
        // workspace admin's errand is not a settings surface the way
        // `/account/*` is — but `reactShell` gets there first now that these
        // seven pages are Inertia, and `Shell.tsx` draws the same Host inside
        // the tree that is already running. The dialog still reaches the
        // reader; it arrives as the shared `settings` prop.
        //
        // ⚠️ NO `assertSettingsIslandAbsent($html)` HERE ANY MORE — see this
        // class's own docblock: the partial that could ever print that id is
        // deleted, so the check had gone vacuous. What is left to prove —
        // the dialog reaching this page as a prop — is the assertion right
        // below.
        $response->assertInertia(
            fn (AssertableInertia $page): AssertableInertia => $page->has('settings.tabs', 10)->etc()
        );
    }

    /**
     * ⚠️ A MEMBER GETS THE SECTION'S SHELL AND NONE OF ITS PAGES: the way out,
     * the section's name, and the ungated create — the same answer the strip
     * gives them, in the column.
     */
    public function test_a_member_sees_the_way_out_and_the_create_page_and_no_workspace_pages(): void
    {
        $this->actingAs($this->admin('member'))
            ->get('/workspace/new')
            ->assertOk();

        $section = app(\App\Services\Chrome::class)->props(request())['section'];

        $this->assertSame('workspace', $section['key']);
        $this->assertSame(url('/'), $section['backHref']);
        $this->assertSame(__('app.section_back'), $section['backLabel']);
        $this->assertNotNull($section['foot']);
        $this->assertSame('workspace-page-new', $section['foot']['id']);
        $this->assertSame(url('/workspace/new'), $section['foot']['href']);

        // ⚠️ NONE OF THE SIX, NOT SIX HIDDEN ONES. `Chrome::section()`'s
        // workspace branch only ever appends a row inside
        // `if (isTenantAdmin())`; a plain member never enters that branch, so
        // `rows` is empty rather than filtered — the same guard
        // `section-sidebar.blade.php` used to gate its `@foreach` on, read
        // here as the shape it actually produces.
        $this->assertSame([], $section['rows']);
    }

    public function test_an_account_page_lists_the_persons_tabs_in_three_labelled_groups(): void
    {
        $this->actingAs($this->admin('reader'))
            ->get('/account/notifications')
            ->assertOk();

        $props = app(\App\Services\Chrome::class)->props(request());
        $section = $props['section'];

        $this->assertSame('account', $section['key']);
        $this->assertNull($props['rail']);
        $this->assertNull($props['bottom']);

        // ⚠️ THE SERVER'S OWN IDENTIFICATION OF THE PAGE, WHICH IS AS FAR AS A
        // PHP TEST CAN FOLLOW "ACTIVE": `chrome.active.page` is what the
        // request resolves to on the FIRST document load, but which row it
        // lights afterwards is `lit.keys`, published client-side by the
        // mounted screen's own `useChrome()` call — see this file's class
        // docblock. `SectionSidebar.test.tsx` pins the row-lighting itself.
        $this->assertSame('account-notifications', $props['active']['page']);

        // The three groups, in order and each labelled, from the same table
        // the dialog draws — `Chrome::section()`'s account branch only ever
        // pushes a row once it has items, in `TasksNavigation::sections()`
        // order.
        $labels = array_map(
            static fn (string $labelKey): string => __($labelKey),
            array_values(\App\Services\TasksNavigation::sections())
        );
        $this->assertSame($labels, array_column($section['rows'], 'label'), 'the groups read in sections() order, each labelled');

        $allIds = array_merge(...array_map(
            static fn (array $row): array => array_column($row['items'], 'id'),
            $section['rows']
        ));

        foreach (array_keys(\App\Services\TasksNavigation::groups()['account']) as $tab) {
            $this->assertContains('account-page-' . $tab, $allIds, $tab);
        }

        // ⚠️ AND NO DIALOG OVER THE TABS THEMSELVES. `/account/*` IS the
        // dialog's own contents shown as pages; drawing it over them would be
        // the same screen twice.
        //
        // ⚠️ NOT `assertSettingsIslandAbsent($html)` ANY MORE — see this
        // class's own docblock: no response can print that island's markup
        // at all now that its partial is deleted, so the check had gone
        // vacuous. `$section['key'] === 'account'`, asserted just above, is
        // the actual live fact: it is what
        // `resources/js/web/chrome/Shell.tsx`'s `NO_DIALOG_SECTIONS` reads
        // to decide not to mount the dialog, and that decision itself is
        // proven by `Shell.test.tsx`'s "is not mounted on an account section
        // page" spec, not by anything a PHP response carries.
    }

    public function test_a_system_page_lists_the_products_screens_for_a_superadmin(): void
    {
        $staff = $this->tenantAdmin('staff');
        DB::table('users')->where('id', $staff->id)->update(['is_superadmin' => true]);

        $this->actingAs($staff->fresh())
            ->get('/system/log')
            ->assertOk();

        $props = app(\App\Services\Chrome::class)->props(request());
        $section = $props['section'];

        $this->assertSame('system', $section['key']);
        $this->assertNull($props['rail']);
        $this->assertNull($props['bottom']);
        $this->assertSame('system-log', $props['active']['page']);

        $allIds = array_merge(...array_map(
            static fn (array $row): array => array_column($row['items'], 'id'),
            $section['rows']
        ));

        foreach (array_keys(\App\Services\TasksNavigation::groups()['system']) as $tab) {
            $this->assertContains('system-page-' . $tab, $allIds, $tab);
        }

        // ⚠️ NOT `assertSettingsIslandAbsent($html)` ANY MORE — same note as
        // the account test above. `$section['key'] === 'system'`, already
        // asserted above, is `NO_DIALOG_SECTIONS`'s own input; `Shell.test.tsx`'s
        // "is not mounted on a system section page" spec is where the
        // suppression itself is actually proven.
    }

    /**
     * ⚠️ THE WORK SURFACE IS UNTOUCHED, minus the item that left. The dialog
     * still opens over a board, the rail still ends in the bin, the person,
     * the workspace — and never in Settings, which held one tab.
     *
     * ⚠️ RE-POINTED, NOT JUST FIXED IN PLACE — `/mine` answers Inertia
     * unconditionally now, which means it is a `reactShell` page exactly like
     * `/trash` already is, and {@see self::test_an_inertia_page_leaves_the_island_to_its_own_react_shell()}
     * already states the rule this page must now follow too: the Blade
     * island (`piju-settings-root` + its scraped JSON blob) is absent, not
     * present, because `Shell.tsx` renders the same `Host` inside the React
     * tree already running — a second Blade root would be a second dialog.
     *
     * ⚠️ AND THE RAIL ITSELF NO LONGER HAS A FIRST PAINT TO READ, which
     * `test_a_workspace_page_is_a_section_with_its_own_sidebar_and_leaves_the_dialog_to_react()`'s
     * own note explains at the top of this file: `#app` is a static skeleton
     * now, so "the rail still carries these items" is asked of
     * `chrome.rail.bottom` instead of `data-label` text. The layout's
     * stylesheet list IS still real Blade output — it sits outside `#app` and
     * is untouched by the skeleton. (The quick-add partial used to be named
     * here beside it; round 4b-ii deleted it, and the two `@vite` assertions
     * below are what is left.)
     */
    public function test_a_work_page_keeps_the_rail_and_the_dialog_and_has_no_settings_item(): void
    {
        $response = $this->actingAs($this->admin('worker'))
            ->get('/mine')
            ->assertOk();

        $html = $response->getContent();

        $this->assertStringNotContainsString('tasks-section', $this->bodyClass($html));
        // ⚠️ NOT `assertSettingsIslandAbsent($html)` ANY MORE — see this
        // class's own docblock: the partial that used to print that markup
        // is deleted, so no response can carry it and the check had gone
        // vacuous. `/mine` is not in `NO_DIALOG_SECTIONS`, so unlike the
        // account/system tests above there is no substitute server fact
        // either — the dialog really does reach this page, which is exactly
        // what the `settings` prop assertion further down proves.
        // The overlay's own stylesheet is still on the page — Shell.tsx draws
        // the same dialog the island would, wearing the same CSS, named only
        // on the layout's own list now that this page never includes the
        // partial that used to name it.
        $this->assertStringContainsString('vite entry: resources/css/settings-dialog.css', $html);
        // ⚠️ THE PROP, NOT THE MARKUP — the same substitution the line above
        // it made when `app/partials/settings-dialog.blade.php` was deleted,
        // though it lands on a different fact. This asserted
        // `id="tasks-quick-add"` until round 4b-ii deleted
        // `app.partials.quick-add`; the composer is `QuickAddHost` inside
        // `#app` now, so there is no server-rendered quick add left to find.
        // What decides whether this page HAS a composer is the bundle the
        // server sends — `Shell.tsx` hands the host `chrome.dialogs.quickAdd`
        // on a work page and `null` on a section page — so that is what is
        // asked here, and the section tests above ask the other side of it.
        //
        // ⚠️ NOT `vite entry: resources/css/app-quick-add.css`, WHICH WAS THE
        // FIRST DRAFT OF THIS LINE. The entry is on the layout's list and the
        // assertion would pass, but nothing in `resources/js` emits a
        // `tasks-qa-*` class any more — `box.ts` and the two partials were the
        // only writers and all three are deleted. That stylesheet is very
        // likely dead, and pinning it here would make a round-5 sweep trip
        // over a test that never meant to defend it. It is left in place
        // UNMEASURED: the drawer's schedule block was deleted this round on a
        // positive control, and this one has had none.
        $quickAdd = $response->inertiaProps('chrome.dialogs.quickAdd');

        $this->assertIsArray($quickAdd);
        $this->assertSame(['labels', 'quickWords', 'suggestions'], array_keys($quickAdd));

        $props = app(\App\Services\Chrome::class)->props(request());
        $this->assertNull($props['section']);
        $this->assertNotNull($props['rail']);
        // The account, the workspace — Settings is gone for
        // everybody and System was never this reader's, so this is the
        // whole list rather than a filtered one.
        $this->assertSame(['account', 'workspace'], array_column($props['rail']['bottom'], 'key'));

        // ⚠️ THE BLOB RIDES AS THE INERTIA `settings` PROP NOW, not a scraped
        // `<script id="piju-settings">` tag — {@see \App\Http\Middleware\HandleInertiaRequests::share()}'s
        // own `'settings' => fn (): ?array => …` shares the identical
        // `SettingsDialog::props()` builder the deleted island used, on every
        // non-guest visit. Same three groups, same nine account tabs.
        $blob = $response->inertiaProps('settings');

        $this->assertSame(
            array_values(array_map(
                static fn (string $label): string => __($label),
                \App\Services\TasksNavigation::sections()
            )),
            array_column($blob['sections'], 'label'),
            'the dialog offers the three groups, in sections() order'
        );
        $this->assertSame(
            array_keys(\App\Services\TasksNavigation::groups()['account']),
            array_column($blob['tabs'], 'key'),
            'and the nine account tabs, and nothing of the workspace\'s'
        );
        // ⚠️ RE-POINTED AT `TasksNavigation::groups()` ITSELF, NOT A SCRAPED
        // `data-tab` ATTRIBUTE — the dialog is React now (`Shell.tsx`), so its
        // tab markup is never in this SSR-disabled response at all, and the
        // `assertSame` two lines up already pins `$blob['tabs']` to exactly
        // the nine account keys for this reader. What the old string ALSO
        // proved, and what pinning only this response's own blob would not,
        // is the deeper, permanent reason: `groups()`'s own docblock records
        // "NO `settings` group" any more — Reminders left it for
        // `WorkspaceSection::pages()` entirely, so no group the dialog could
        // ever draw, for any reader, carries that tab back.
        $this->assertNotContains(
            'reminders',
            collect(\App\Services\TasksNavigation::groups())
                ->flatMap(static fn (array $tabs): array => array_keys($tabs))
                ->all(),
            'the settings dialog itself must offer no "reminders" tab — that page is the workspace section\'s alone now.'
        );
    }

    /**
     * ⚠️ `/trash` IS AN INERTIA PAGE, AND ITS `settings` PROP REACHES ITS OWN
     * REACT SHELL RATHER THAN A BLADE ISLAND — that half is still real and is
     * what this test proves. Whether the OLD island's markup is itself absent
     * is no longer a fact specific to this page at all: see this class's own
     * docblock on why `assertSettingsIslandAbsent()` is gone (the partial
     * that printed it is deleted, so it is absent from every response, not
     * only an Inertia one). `reactShell` is still the layout's second guard —
     * `Shell.tsx` renders the same `Host` inside the React tree — and the
     * `settings` blob still reaches this page as an Inertia prop, inside
     * `script[data-page]`, which `ChromePropsTest` pins.
     */
    public function test_an_inertia_page_leaves_the_island_to_its_own_react_shell(): void
    {
        $html = $this->actingAs($this->admin('visitor'))
            ->get('/trash')
            ->assertOk()
            ->getContent();

        $this->assertStringContainsString('<script data-page="app"', $html);

        // ⚠️ BUT THE OVERLAY'S OWN STYLESHEET IS STILL ON THE PAGE. The React
        // shell draws the same dialog the island would, from `Shell.tsx`, and
        // it wears `resources/css/settings-dialog.css` — named on the app
        // layout's list, never only on the partial this page does not include.
        // Named only there, a React page rendered the backdrop static at the
        // foot of the document (browser QA, 2026-09-06).
        $this->assertStringContainsString('vite entry: resources/css/settings-dialog.css', $html);
    }

    // ⚠️ `assertSettingsIslandPresent()`/`assertSettingsIslandAbsent()`/
    // `settingsBlob()` USED TO LIVE HERE AND ARE DELETED — see this class's
    // own docblock. `app/partials/settings-dialog.blade.php`, the only thing
    // that ever printed `id="piju-settings-root"` or
    // `<script id="piju-settings">`, is gone; `assertPresent()` and
    // `settingsBlob()` had no caller left at all, and every
    // `assertAbsent()` call site could no longer fail. Nothing replaces
    // them here — the surviving half of "don't draw the dialog twice" is
    // proven where the docblock says it now lives, not in this file.

    /**
     * ⚠️ THE SIDEBAR UNDER THE SWITCH. Every other fixture in this file lives in
     * one workspace, so the picker never rendered and `$workspaceHere` was
     * always '' — and the Reminders and AI pages, which move the connection to
     * the chosen workspace before drawing, marked THAT one `active` in the
     * section header and drew every neighbour without `?workspace=`: one click
     * in the column jumped back to the session's workspace while the picker
     * still named the other. People is the control: it never moves.
     *
     * ⚠️ ONE PAINT NOW, READ ONCE — NOT TWO COMPARED. Both the desktop sidebar
     * (`SectionSidebar.tsx`) and the phone strip (`WorkspaceStrip.tsx`) are
     * React, and both draw the SAME `chrome.section` object handed down once
     * in `chrome` props — `WorkspaceStrip.tsx`'s own docblock says so:
     * "`chrome.section.rows`/`.foot`/`.picker` ARE ALREADY THE RIGHT DATA…a
     * second gate here would either duplicate that check or, worse, disagree
     * with it." There is no independent Blade computation left to disagree
     * WITH — `section-sidebar.blade.php` is never rendered by
     * `inertia.blade.php` any more — so the bug this test exists for (a click
     * during the bundle's fetch going to another company) can now only come
     * from `Chrome::section()` itself computing the wrong thing, which is what
     * the assertions below ask of `chrome.section` for all three routes.
     * That the SAME object reaches two DOM copies without drifting is proven
     * on the React side instead —
     * `resources/js/web/app/workspace/__tests__/WorkspaceStrip.test.tsx` and
     * `SectionSidebar.test.tsx` — and that the two copies carry distinct
     * `<select>` ids (`workspace-sidebar-pick` / `WORKSPACE_STRIP_PICKER_ID`,
     * `workspace-strip-pick`) is `WorkspacePicker.test.tsx`'s own assertion,
     * not something a props blob can state at all.
     */
    public function test_the_sidebar_and_the_strip_keep_the_chosen_workspace_on_every_neighbour(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 611, 'name' => 'In Two', 'email' => 'intwo-sections@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 611);
        $beta = $provisioner->workspace('Beta Org', ownerId: 611);
        $inTwo = User::findOrFail(611);

        foreach (['/workspace/reminders', '/workspace/ai', '/workspace/people'] as $path) {
            $response = $this->actingAs($inTwo)
                ->withSession(['active_tenant_id' => $alpha])
                ->get($path . '?workspace=' . $beta)
                ->assertOk();

            $response->assertInertia(function (AssertableInertia $page) use ($path, $beta): void {
                $section = $page->toArray()['props']['chrome']['section'];

                foreach (\App\Services\WorkspaceSection::pages() as $key => $meta) {
                    $row = collect($section['rows'][0]['items'])->firstWhere('key', 'workspace-' . $key);

                    $this->assertNotNull($row, "$path: no React row for $key");
                    $this->assertSame(
                        url($meta['path']) . '?workspace=' . $beta,
                        $row['href'],
                        "$path: the strip tab for $key lost the chosen workspace"
                    );
                }

                // ⚠️ AND THE FOOT NEVER CARRIES IT, in either paint: there is
                // no per-workspace version of "start one".
                $this->assertSame(url('/workspace/new'), $section['foot']['href'], $path);

                // The strip's picker names the chosen workspace, not the
                // session's — the half of the bug that used to be visible.
                $this->assertNotNull($section['picker'], "$path: no picker");
                $this->assertSame(
                    $beta,
                    collect($section['picker']['options'])->firstWhere('selected', true)['id'] ?? null,
                    "$path: the picker named the session's workspace"
                );
                $this->assertSame(url(ltrim($path, '/')), $section['picker']['action'], $path);
            });
        }
    }

    /**
     * ⚠️ DELETED HERE, DELIBERATELY, RATHER THAN REPOINTED —
     * `test_the_sidebar_keeps_the_chosen_workspace_with_no_view_data_at_all`
     * used to call `view('components.section-sidebar', ['sectionNav' =>
     * 'workspace'])->render()` directly, to prove that the sidebar resolved
     * the chosen workspace from the REQUEST rather than from
     * `$sectionWorkspace` view data a Blade controller chain used to pass
     * down. `inertia.blade.php` never renders `components.section-sidebar` at
     * all any more — no `@include`, no `@if ($sectionNav)`, nothing; the only
     * caller left was this test, dialling the orphaned partial directly. The
     * RULE it proved is not gone: `Chrome::section()` takes the `Request`
     * object as an explicit parameter and asks
     * `WorkspaceSectionContext::forRequest($request)` for the chosen
     * workspace, never anything a controller stashed in view data, which is
     * what `test_the_sidebar_and_the_strip_keep_the_chosen_workspace_on_every_neighbour()`
     * above and `ChromePropsTest::test_the_workspace_section_carries_the_chosen_workspace_on_every_row()`
     * both already exercise against a real request — so the fact this test
     * existed to pin keeps its proof; only the now-dead partial it proved it
     * against is gone. Removed here, ahead of the file, so deleting
     * `components/section-sidebar.blade.php` below does not fatal this class.
     */

    /**
     * ⚠️ THE PROVISIONAL ROW IS DISABLED AND SELECTED AT ONCE, and that pair
     * is a mechanism rather than a contradiction. A select whose selected
     * option is disabled submits no value at all, so pressing Show on the
     * create page without choosing anything asks for /workspace with no
     * workspace named — the reader's own. Whatever draws this control next,
     * in Blade or in React, has to keep both attributes on that row.
     */
    public function test_the_create_page_shows_the_workspace_being_made_as_a_row_that_submits_nothing(): void
    {
        DB::connection('pgsql_provisioning')->table('users')->insert([
            ['id' => 613, 'name' => 'Starting One', 'email' => 'starting-sections@example.test', 'password' => 'x'],
        ]);
        $provisioner = new TenantProvisioner();
        $alpha = $provisioner->workspace('Alpha Org', ownerId: 613);
        $provisioner->workspace('Beta Org', ownerId: 613);

        $this->actingAs(User::findOrFail(613))
            ->withSession(['active_tenant_id' => $alpha])
            ->get('/workspace/new')
            ->assertOk();

        $section = app(\App\Services\Chrome::class)->props(request())['section'];
        $picker = $section['picker'];

        $this->assertNotNull($picker, 'the create page drew no picker in its column');
        $this->assertCount(3, $picker['options'], 'two workspaces and the one being made');
        $provisional = $picker['options'][2];
        $this->assertTrue($provisional['disabled']);
        $this->assertTrue($provisional['selected']);
        $this->assertSame(__('app.workspace_unnamed'), $provisional['name']);

        // ⚠️ AND THE FORM GOES TO GENERAL, NOT BACK HERE. Re-asking for the
        // create page with ?workspace= would answer with the same blank form
        // and read as though the switch had done nothing.
        $this->assertSame(url('/workspace'), $picker['action']);

        // The six pages are still bare: id 0 never travels in ?workspace=.
        foreach ($section['rows'][0]['items'] as $row) {
            $this->assertStringNotContainsString('?workspace=0', $row['href'], $row['key']);
        }
    }

    private function bodyClass(string $html): string
    {
        preg_match('~<body[^>]*class="([^"]*)"~', $html, $m);

        return $m[1] ?? '';
    }
}
