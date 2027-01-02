<?php

namespace Tests\Unit\Tasks;

use App\Services\TasksNavigation;
use App\Services\WorkspaceSection;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class TasksNavigationTest extends TestCase
{
    /**
     * ⚠️ THE PRODUCT OPENS ON HOME. `/tasks` used to be the list of boards,
     * which answered "where does work live" to somebody who had asked "what is
     * mine". Spaces has its own segment now.
     *
     * ⚠️ THE SLUG IS `home`, NOT `overview`. The page was renamed to the name
     * everything else already used, and this assertion is the one reader of
     * rootPage() outside the class itself — so it is where a half-done rename
     * shows up.
     */
    #[DataProvider('rootPathProvider')]
    public function testRootPathsResolveToHome(string $path): void
    {
        $nav = TasksNavigation::resolve($path);
        $this->assertSame('home', $nav['page'], $path);
        $this->assertSame('home', $nav['sidebar'], $path);
        $this->assertNull($nav['group'], $path);
    }

    public static function rootPathProvider(): array
    {
        return [['/'], ['/'], ['/index.php']];
    }

    #[DataProvider('pageProvider')]
    public function testPagesResolveToTheirSidebarItem(string $path, string $page, string $sidebar): void
    {
        $nav = TasksNavigation::resolve($path);
        $this->assertSame($page, $nav['page'], $path);
        $this->assertSame($sidebar, $nav['sidebar'], $path);
    }

    public static function pageProvider(): array
    {
        return [
            'my own board'   => ['/mine',        'mine',     'mine'],
            'spaces'         => ['/spaces',      'spaces',   'spaces'],
            // ⚠️ The calendar has NO rail item of its own — it is Overview's
            // other view, reached from a switch in Overview's header, so it is
            // Overview that must light up while the reader is on it.
            // ⚠️ THE OLD TEAMS PATH LIGHTS THE COLLABORATION ITEM, because the
            // page moved there and the path is now a redirect. A row for it
            // stays: without one it falls through to '/' and lights SPACES,
            // the wiring failure this table's own notes describe twice.
            'teams tab'      => ['/settings/teams',         'workspace',           'workspace'],
            'collaboration'  => ['/workspace',           'workspace',           'workspace'],
            'its people'     => ['/workspace/people',    'workspace',           'workspace'],
            'its teams'      => ['/workspace/teams',     'workspace',           'workspace'],
            // ⚠️ AN ACCOUNT TAB, WHICH LIGHTS THE ACCOUNT ITEM. It sat on the
            // Settings bar until the two sections were split; a row here that
            // still said 'settings' would pass for a rail that lights the
            // wrong one of the two feet.
            'notifications'  => ['/account/notifications', 'account-notifications', 'account'],
            'account root'   => ['/account',               'account-profile',       'account'],
            // ⚠️ REMINDERS IS A PAGE OF THE COLLABORATION SECTION, and the
            // old tab path redirects there — so both light the workspace
            // item. A row that still said 'settings' would pass for a rail
            // item that no longer exists.
            'reminders'      => ['/workspace/reminders',    'workspace',              'workspace'],
            'old reminders'  => ['/settings/reminders',     'workspace',              'workspace'],
            'usage tab'      => ['/system/usage',           'system-usage',           'system'],
            'ai spend tab'   => ['/system/ai-usage',        'system-ai-usage',        'system'],
            'settings root'  => ['/settings',               'workspace',              'workspace'],
            // ⚠️ THE PLANNER LIGHTS ITSELF (phase 9). It lit `mine` for as long
            // as it had no rail item — an alias of necessity, because a page
            // with no row of its own falls through to '/' and lights
            // SPACES, a wiring failure no assertion about the page's own
            // content would catch. The slot is promoted, so the alias is gone.
            'the planner'    => ['/plan',        'plan',     'plan'],
            'a board'        => ['/spaces/12-marketing',          'space',    'spaces'],
            'board settings' => ['/spaces/12-marketing/settings', 'space',    'spaces'],
            // ⚠️ THE BARE NUMBER TOO, which is the board's address without the
            // name slug — the form every link built from `$spaceRoot` uses.
            'a board, unnamed' => ['/spaces/12',   'space',    'spaces'],
            // And the LIST is not a board, which is the pair this table exists
            // to keep apart: '/spaces' is a prefix of every board's path.
            'the spaces list' => ['/spaces',      'spaces',   'spaces'],
            'a task'         => ['/items/34',    'space',    'spaces'],
        ];
    }

    /**
     * ⚠️ THE SECTION SHELL IS DERIVED FROM THE PATH, from this same table, so a
     * view added under /workspace, /system or /account gets it without passing
     * `sectionNav` — the parameter 21 views each had to remember, and the 22nd
     * would have forgotten, drawing the rail and the settings dialog over an
     * administrative page. The work surface answers null and keeps its rail.
     */
    #[DataProvider('sectionProvider')]
    public function testTheSectionShellFollowsThePath(string $path, ?string $section): void
    {
        $this->assertSame($section, TasksNavigation::sectionFor($path), $path);
    }

    public static function sectionProvider(): array
    {
        return [
            ['/workspace', 'workspace'],
            ['/workspace/reminders?workspace=4', 'workspace'],
            ['/workspace/new', 'workspace'],
            ['/workspace/teams', 'workspace'],
            ['/system/log', 'system'],
            ['/system/ai-usage', 'system'],
            ['/system/users', 'system'],
            ['/account/security', 'account'],
            ['/account/calendar-feeds', 'account'],
            ['/account/profile', 'account'],
            ['/', null],
            ['/mine', null],
            ['/spaces/12-marketing', null],
            ['/spaces/12-marketing/settings', null],
            ['/plan', null],
            ['/trash', null],
            ['/spaces', null],
        ];
    }

    /**
     * The named pages sit under the same prefix as a space id, so they only
     * resolve correctly while they precede '/' in pagePrefixes(). Reorder
     * that table and /tasks/mine silently becomes a board.
     */
    #[DataProvider('namedPageProvider')]
    public function testNamedPagesWinOverTheSpaceCatchAll(string $path, string $expected): void
    {
        $this->assertSame($expected, TasksNavigation::resolve($path)['page'], $path);
    }

    public static function namedPageProvider(): array
    {
        return [
            ['/mine', 'mine'],
            ['/mine?due=week', 'mine'],
            ['/spaces', 'spaces'],
            ['/spaces?archived=1', 'spaces'],
            ['/settings/teams', 'workspace'],
            ['/settings/teams?archived=1', 'workspace'],
            // ⚠️ '/account' is a PREFIX of this one, so it resolves
            // correctly only while the longer path is declared first. Swap the
            // two rows in pagePrefixes() and Notifications silently becomes
            // Profile — the tab bar still draws, pointing at the wrong tab.
            ['/account/notifications', 'account-notifications'],
            ['/settings/reminders', 'workspace'],
            ['/workspace/reminders', 'workspace'],
            // Literal, above the catch-all, and with a query string on it —
            // the planner's own `?day=` rides every link the page draws, and
            // the day stepper has to keep the rail item lit while it walks.
            ['/plan', 'plan'],
            ['/plan?day=2026-08-27', 'plan'],
            // The record, its filters, its own next page (`?cursor=`, a
            // partial reload of the page itself) and the rail's badge request
            // — a prefix match, so the rail stays lit while the page pages
            // backwards and the badge asks what is new.
            ['/activity', 'activity'],
            ['/activity?space=4&kind=done', 'activity'],
            ['/activity?cursor=2026-09-01+00%3A00%3A00%7C12', 'activity'],
            ['/activity/unseen', 'activity'],
            ['/habits', 'habits'],
            ['/stats', 'stats'],
            ['/focus', 'focus'],
        ];
    }

    /**
     * Every sidebar destination the rail can draw must be a page the resolver
     * knows, or the item is drawn and then never lights up when reached.
     */
    public function testEverySidebarItemHasAResolvablePath(): void
    {
        foreach (TasksNavigation::items() as $key => $item) {
            if ($item['external']) {
                continue; // another site's page: nothing here lights up
            }

            $path = TasksNavigation::prefix() . $item['path'];
            $this->assertSame($key, TasksNavigation::resolve($path)['sidebar'], $path);
        }
    }

    /**
     * ⚠️ THE RAIL DRAWS THREE PLACEMENTS AND SILENTLY DROPS ANYTHING ELSE.
     * `app-sidebar.blade.php` filtered on the string; the Blade chrome is
     * gone and `Chrome::rail()`'s `$byPlacement` closure does the same
     * filtering now, feeding `Rail.tsx`'s `rail.primary`/`rail.more`/
     * `rail.bottom` — so a typo is still not an error, it is an item that
     * stops appearing, on a page that still resolves to it.
     */
    public function testEveryItemHasAPlacementTheRailCanDraw(): void
    {
        foreach (TasksNavigation::items() as $key => $item) {
            $this->assertContains($item['placement'], ['primary', 'more', 'bottom', 'bar', 'menu'], $key);
        }
    }

    /**
     * The foot of the rail is errands, not places work happens: the
     * person, the workspace, the product.
     *
     * ⚠️ assertSame, so ORDER is pinned too. The bin left for More on
     * 2026-12-22 (owner). They are one group with one
     * divider above it — `Chrome::rail()`'s `$byPlacement` closure loops the
     * placement now (`app-sidebar.blade.php`, which used to, is deleted), so
     * an item added here silently grows the foot rather than failing to draw.
     *
     * ⚠️ AND NO `settings`. It held one tab, Reminders, which is the
     * workspace's and is a page of the Collaboration section now — one owner
     * per surface (dev-docs/2026-09-03-pijuapp-settings-surfaces.md). A fifth
     * item reappearing here is that split coming undone.
     */
    public function testTheFootOfTheRailIsThePersonTheWorkspaceAndTheProduct(): void
    {
        $bottom = array_keys(array_filter(
            TasksNavigation::items(),
            static fn (array $item): bool => $item['placement'] === 'bottom'
        ));

        $this->assertSame(['account', 'workspace', 'system'], $bottom);
        $this->assertArrayNotHasKey('settings', TasksNavigation::items());
    }

    /**
     * ⚠️ EVERY TAB IS A PAGE THE RESOLVER KNOWS, and every one of them lights
     * the rail item that owns the group. A tab whose path resolves elsewhere
     * draws a bar that goes dark the moment somebody takes it.
     *
     * ⚠️ ITS OWN TEST RATHER THAN A LOOP OVER EVERY GROUP: what is being
     * asserted is that each tab lights ITS OWN rail item, and a loop that took
     * the group name from the key it is iterating would pass for a table
     * where every path resolved to the same foot. The system group has the
     * same test below for the same reason.
     */
    public function testEveryAccountTabResolvesToItselfAndLightsAccount(): void
    {
        foreach (TasksNavigation::groups()['account'] as $key => $tab) {
            $path = TasksNavigation::prefix() . $tab['path'];
            $nav = TasksNavigation::resolve($path);

            $this->assertSame($key, $nav['page'], $path);
            $this->assertSame('account', $nav['sidebar'], $path);
            $this->assertSame('account', $nav['group'], $path);
        }
    }

    /**
     * The Account item's own destination is its first tab, so opening it lands
     * on a screen rather than on a list of links to screens — and that tab is
     * one of its own, which is the state the account/settings split was
     * undoing: the gear once pointed at /settings/profile, so two rail items
     * led to one screen and the account had no home of its own.
     */
    public function testTheAccountItemPointsAtItsOwnFirstTab(): void
    {
        $items = TasksNavigation::items();
        $firstTab = array_key_first(TasksNavigation::groups()['account']);

        $this->assertSame(
            $firstTab,
            TasksNavigation::resolve(TasksNavigation::prefix() . $items['account']['path'])['page']
        );
        $this->assertSame(TasksNavigation::groups()['account'][$firstTab]['path'], $items['account']['path']);
    }

    /**
     * ⚠️ EVERY PAGE OF THE COLLABORATION SECTION LIGHTS THE WORKSPACE ITEM,
     * and none of them is in a nav group — the section draws its own sub-nav
     * from WorkspaceSection::pages() because every page carries `?workspace=`.
     * Reminders is the newest of them; a page whose path fell through to the
     * catch-all would light Spaces, the wiring failure the table's own
     * comments describe.
     */
    public function testEveryWorkspacePageLightsTheWorkspaceItemAndNoGroup(): void
    {
        foreach (WorkspaceSection::pages() as $key => $page) {
            $nav = TasksNavigation::resolve(TasksNavigation::prefix() . $page['path']);

            $this->assertSame('workspace', $nav['sidebar'], $key);
            $this->assertNull($nav['group'], $key);
        }

        $this->assertArrayHasKey('reminders', WorkspaceSection::pages());
        $this->assertSame('/workspace/reminders', WorkspaceSection::pages()['reminders']['path']);
        $this->assertSame('app.reminders', WorkspaceSection::labelFor('/workspace/reminders'));
        $this->assertNull(WorkspaceSection::labelFor('/account/profile'));
    }

    /**
     * ⚠️ THREE SECTIONS, AND EVERY ACCOUNT TAB NAMES ONE. The settings
     * dialog's rail and the account pages' sidebar both draw their groups by
     * walking groups()['account'] once and reading each tab's `section`, so
     * the tabs are listed section by section in sections()' own order — a
     * tab filed out of order draws a heading twice, and one with no section
     * draws under none.
     */
    public function testEveryAccountTabNamesASectionAndTheTabsReadSectionBySection(): void
    {
        $sections = array_keys(TasksNavigation::sections());

        $this->assertSame(['account', 'preferences', 'connections'], $sections);

        $order = [];

        foreach (TasksNavigation::groups()['account'] as $key => $tab) {
            $this->assertArrayHasKey('section', $tab, $key);
            $this->assertContains($tab['section'], $sections, $key);
            $order[] = array_search($tab['section'], $sections, true);
        }

        $sorted = $order;
        sort($sorted);

        $this->assertSame($sorted, $order, 'account tabs are listed section by section');
        $this->assertSame([0, 1, 2], array_values(array_unique($order)), 'every section has a tab');
    }

    /**
     * ⚠️ THE SYSTEM SECTION IS SUPERADMIN-ONLY AND NOTHING ELSE IS. Its rail
     * item, both its tabs — and no settings tab at all. Usage and AI spend are
     * the product's own screens: they count across spaces the reader cannot
     * open and bills across workspaces the reader is not in, and no module
     * permission can express that gate — a superadmin holds every grant
     * without being given one, so keying it to `module_tasks` would offer it
     * to every editor on the instance. Once billing lands these are the screens
     * a customer must never reach, which is why they are a section rather than
     * two tabs at the end of Settings.
     *
     * ⚠️ AND permitted() FAILS CLOSED. A caller that does not answer the
     * question at all hides the section, which is the harmless direction.
     */
    public function testTheSystemSectionIsOfferedToSuperadminsAlone(): void
    {
        $this->assertSame(
            ['system', 'system-overview', 'system-usage', 'system-ai-usage', 'system-users', 'system-non-profits', 'system-spaces', 'system-workspaces', 'system-mailbox', 'system-log', 'system-audit', 'system-bugs', 'system-jobs', 'system-apps-desktop', 'system-apps-mobile'],
            TasksNavigation::superadminOnly()
        );

        $mayEdit = fn (): bool => true;
        $yes = fn (): bool => true;
        $no = fn (): bool => false;

        // The rail item.
        $this->assertArrayHasKey('system', TasksNavigation::permitted(TasksNavigation::items(), $mayEdit, $yes));
        $this->assertArrayNotHasKey('system', TasksNavigation::permitted(TasksNavigation::items(), $mayEdit, $no));
        $this->assertArrayNotHasKey('system', TasksNavigation::permitted(TasksNavigation::items(), $mayEdit));

        // Its tabs, as a group.
        $system = TasksNavigation::groups()['system'];

        $this->assertSame(
            ['system-overview', 'system-usage', 'system-ai-usage', 'system-users', 'system-non-profits', 'system-spaces', 'system-workspaces', 'system-mailbox', 'system-log', 'system-audit', 'system-bugs', 'system-jobs', 'system-apps-desktop', 'system-apps-mobile'],
            array_keys(TasksNavigation::permitted($system, $mayEdit, $yes))
        );
        $this->assertSame([], TasksNavigation::permitted($system, $mayEdit, $no));
        $this->assertSame([], TasksNavigation::permitted($system, $mayEdit));

        // And neither of the other two groups carries a superadmin gate: every
        // tab in both is offered whether or not that question is answered.
        $account = TasksNavigation::groups()['account'];

        $this->assertSame(
            [
                // Who you are, then how you prove it; then how the product
                // behaves for you and nobody else, appearance first; then
                // what it connects to outside.
                'account-profile',
                'account-security',
                'account-appearance',
                'account-notifications',
                'account-new-tasks',
                'account-goals',
                'account-focus',
                'account-habits',
                'account-calendar-feeds',
                // ⚠️ WHOLLY THE READER'S NOW. This tab used to serve two
                // audiences — one person's own forwarding address, and the
                // instance mailbox it hangs off — and the second half moved to
                // /system/mailbox. What is left is a secret minted for one
                // person and shown to nobody else, which is why it is here and
                // not on the workspace's bar.
                'account-email',
            ],
            array_keys(TasksNavigation::permitted($account, $mayEdit))
        );

        // ⚠️ AND THERE IS NO SETTINGS GROUP ANY MORE. Its one tab, Reminders,
        // is a page of the Collaboration section (WorkspaceSection::pages()),
        // so nothing in these tables is admin-gated: the workspace item is
        // offered to a member for its create page, and every route that acts
        // on a workspace carries `tenant.admin` itself. The account's tabs
        // are offered whether or not the admin question is answered.
        $this->assertArrayNotHasKey('settings', TasksNavigation::groups());
        $this->assertSame([], TasksNavigation::adminOnly());
        $this->assertSame(
            array_keys($account),
            array_keys(TasksNavigation::permitted($account, $mayEdit, $no, $no))
        );
    }

    /**
     * ⚠️ EVERY SYSTEM TAB LIGHTS THE SYSTEM ITEM, and its own group — the
     * same rule the settings tabs are held to, for the same reason.
     */
    public function testEverySystemTabResolvesToItselfAndLightsSystem(): void
    {
        foreach (TasksNavigation::groups()['system'] as $key => $tab) {
            $path = TasksNavigation::prefix() . $tab['path'];
            $nav = TasksNavigation::resolve($path);

            $this->assertSame($key, $nav['page'], $path);
            $this->assertSame('system', $nav['sidebar'], $path);
            $this->assertSame('system', $nav['group'], $path);
        }
    }

    /**
     * The mobile bar looks its slots up in items(); a key that is not there
     * would be an undefined-index the moment the bar renders on a phone.
     */
    public function testMobilePrimarySlotsAllExist(): void
    {
        $items = TasksNavigation::items();

        foreach (TasksNavigation::mobilePrimary() as $key) {
            $this->assertArrayHasKey($key, $items, $key);
        }
    }

    /**
     * ⚠️ THE RAIL READS AS A SENTENCE, AND THE ORDER IS THE SENTENCE. Home →
     * My tasks → Notes → Spaces → Plan → Focus → Habits. Notes right after
     * My tasks (dev-docs/2026-09-23-notes-page.md D6), Spaces before Plan
     * (boards hold the work; planning is when), Habits immediately after
     * Focus.
     */
    public function testTheRailOrderIsTheSentence(): void
    {
        $keys = array_keys(TasksNavigation::items());

        $this->assertSame(
            array_search('mine', $keys, true) + 1,
            array_search('notes', $keys, true),
            'Notes must follow My tasks'
        );
        $this->assertSame(
            array_search('notes', $keys, true) + 1,
            array_search('spaces', $keys, true),
            'Spaces must follow Notes'
        );
        $this->assertSame(
            array_search('spaces', $keys, true) + 1,
            array_search('plan', $keys, true),
            'Plan must follow Spaces'
        );
        $this->assertSame(
            array_search('plan', $keys, true) + 1,
            array_search('focus', $keys, true),
            'Focus must follow Plan'
        );
        $this->assertSame(
            array_search('focus', $keys, true) + 1,
            array_search('habits', $keys, true),
            'Habits must follow Focus'
        );

        $item = TasksNavigation::items()['plan'];

        $this->assertSame('/plan', $item['path']);
        $this->assertSame('primary', $item['placement']);
        $this->assertSame('fas fa-hourglass-half', $item['icon']);
        $this->assertSame(
            1,
            count(array_filter(
                TasksNavigation::items(),
                static fn (array $each): bool => $each['icon'] === 'fas fa-hourglass-half'
            )),
            'the hourglass names the planner and nothing else'
        );
    }

    /**
     * ⚠️ FOUR THUMB SLOTS matching the rail: home, mine, spaces, plan.
     * Focus, Habits and Stats stay behind the overflow.
     */
    public function testTheMobileBarHoldsFourPagesWithThePlannerAmongThem(): void
    {
        $this->assertSame(['home', 'mine', 'spaces', 'plan'], TasksNavigation::mobilePrimary());
        $this->assertNotContains('focus', TasksNavigation::mobilePrimary());
        $this->assertNotContains('habits', TasksNavigation::mobilePrimary());
        $this->assertNotContains('stats', TasksNavigation::mobilePrimary());
    }

    /**
     * ⚠️ ONE ITEM IS EDIT-ONLY, and only one. The personal space is made on
     * first use and TaskSpaceService refuses to make one for somebody who
     * cannot write in the module — so for a view-only reader that rail item
     * would be a link that bounces. Every other destination here is readable,
     * and gating one of those would hide a page from the people it is for.
     */
    public function testOnlyThePersonalSpaceIsGatedOnEditPermission(): void
    {
        $this->assertSame(['mine'], TasksNavigation::editOnly());

        // And the key it names is a real item, or the gate would hide nothing.
        $this->assertArrayHasKey('mine', TasksNavigation::items());

        // Home is NOT gated: it only reads, and a view-only admin has as
        // much right to see what is assigned to them as anybody else. The key
        // is the one the rail actually carries — asserting the old `overview`
        // slug passed by naming a key nothing has.
        $this->assertArrayHasKey('home', TasksNavigation::items());
        $this->assertNotContains('home', TasksNavigation::editOnly());
    }

    /**
     * ⚠️ THERE IS NO LONGER SUCH A THING AS A PATH OUTSIDE THE MODULE, and
     * this test used to say there was. It asserted that `/projects/12` lit
     * nothing — true while Tasks was one module of twenty behind a `/tasks`
     * prefix, and false the moment `prefix()` became empty because the module
     * IS the application. The last entry in `pagePrefixes()` is `'/' =>
     * 'space'`, a deliberate catch-all: `/12`, `/12/settings` and
     * `/items/12` are all somewhere inside a board.
     *
     * So the honest assertion is the one that still has teeth — that the
     * catch-all lands on Spaces rather than on nothing, which is what keeps
     * the rail lit on a board's own pages.
     */
    public function testAnUnlistedPathFallsThroughToSpaces(): void
    {
        $nav = TasksNavigation::resolve('/12');

        $this->assertSame('space', $nav['page']);
        $this->assertSame('spaces', $nav['sidebar']);
    }
}
