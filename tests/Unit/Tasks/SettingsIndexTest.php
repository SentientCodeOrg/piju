<?php

namespace Tests\Unit\Tasks;

use App\Services\TasksNavigation;
use App\Services\TasksSettingsIndex;
use App\Services\WorkspaceSection;
use PHPUnit\Framework\TestCase;

/**
 * The settings search index, held to the two things it promises.
 *
 * ⚠️ THE LANG ARRAY IS `require`d, NOT `trans()`ed — the rule AGENTS.md states
 * and the only rule that works here. A missing key returns the KEY, which is a
 * truthy string, so an assertion phrased through `__()` passes on a broken
 * entry and the reader gets a search result reading "app.notify_quiet". This
 * boots no container, so `__()` is not even available: the test can only be
 * written the correct way.
 *
 * ⚠️ AND EVERY ANCHOR IS CHECKED AGAINST WHAT MUST CARRY IT. An anchor is a
 * promise about a block somebody can be sent to; markup moves, and an entry
 * pointing at an id nobody renders still opens the right tab, so the failure
 * is silent — the setting simply is not scrolled to, which reads as the
 * search being vague rather than as a broken index. A page entry is checked
 * against the workspace section's own Blade; a tab entry — every account tab
 * is React since dev-docs/2026-09-05-react-settings-dialog.md's flip — is
 * checked against its Tier A view's own `HIGHLIGHTS` export, read from
 * source the way `AppBodyClassTest` and `TierAStaysPortableTest` already
 * read source.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/SettingsIndexTest.php
 */
final class SettingsIndexTest extends TestCase
{
    /**
     * Where a tab key's Tier A view lives, for the anchor check below — the
     * `HIGHLIGHTS` export in each live implementation (including shared package views),
     * naming the block ids `TasksSettingsIndex` may point a search hit at.
     * The workspace's settings are PAGES, in the map after this one. Getting
     * a name wrong fails loudly here — `highlightsOf()`'s own
     * `assertFileExists` is the first thing that check does — rather than
     * quietly checking nothing.
     */
    private const VIEWS = [
        'account-profile' => 'packages/ui/components/settings/ProfileView',
        'account-security' => 'resources/js/ui/settings/SecurityView',
        'account-notifications' => 'packages/ui/components/settings/NotificationsView',
        'account-new-tasks' => 'packages/ui/components/settings/NewTasksView',
        'account-goals' => 'packages/ui/components/settings/GoalsView',
        'account-focus' => 'packages/ui/components/settings/FocusView',
        'account-habits' => 'packages/ui/components/settings/HabitSettingsView',
        'account-appearance' => 'packages/ui/components/settings/AppearanceView',
        'account-email' => 'packages/ui/components/settings/EmailView',
        'account-calendar-feeds' => 'packages/ui/components/settings/CalendarFeedsView',
    ];

    /**
     * Where a page entry's screen lives — the Tier A view that draws it.
     *
     * ⚠️ THESE WERE BLADE FILES, AND THE ANCHOR PROMISE WENT WITH THEM, FOR A
     * WHILE. Work surfaces page 14 crossed all seven `/workspace*` screens to
     * React and deleted `app/workspace/{general,people,payments}.blade.php`
     * and `app/settings/partials/{teams,ai,reminders}-body.blade.php`, which
     * were the six files this map named and the only things that ever
     * rendered `id="workspace-plan"` and its twelve siblings. The anchor had
     * already stopped travelling one commit earlier, too: the vanilla modal
     * built a page hit's href as `hit.page + (hit.anchor ? '#' + hit.anchor :
     * '')` (`resources/js/app/settings-modal.js:378`, deleted at `8cb4aeb`);
     * `SettingsDialog::index()` shipped without it. Two independent breaks,
     * so the search found "Plan" and landed on `/workspace` with no scroll.
     *
     * ⚠️ THE PAGE BRANCH BELOW NOW CHECKS THE SAME LIVE CONTRACT A TAB
     * ENTRY'S DOES, restored by the work surfaces page 14 fix batch:
     * `SettingsDialog::index()` appends `'#' . $entry['anchor']` to a page
     * hit's `href` (mirroring the deleted `settings-modal.js:378`), and
     * `SettingsHeading.tsx` takes an `anchor` prop that becomes a real DOM
     * `id` — `@piju/ui`'s own name for the react-native-web prop, `id`, not
     * `nativeID`; see that file's own docblock for the reasoning `tsc
     * --noEmit` would otherwise refuse. `anchorsOf()` below reads a page's
     * Tier A view for every `anchor="…"` literal its JSX carries, the same
     * way `highlightsOf()` reads a tab's `HIGHLIGHTS` export, so a renamed or
     * dropped anchor fails this test rather than quietly scrolling nowhere.
     *
     * ⚠️ AND THE MARKUP PROMISE IS STILL THE ONLY WORKSPACE ONE STANDING —
     * `ui/settings/ProfileView.tsx`'s own `highlight` note is untouched: the
     * account tabs tone a block instead of scrolling to one, a different
     * page and out of this batch's scope.
     */
    private const PAGES = [
        '/workspace' => 'GeneralView',
        '/workspace/people' => 'PeopleView',
        '/workspace/teams' => 'TeamsView',
        '/workspace/reminders' => 'RemindersView',
        '/workspace/ai' => 'AiView',
        '/workspace/payments' => 'PaymentsView',
    ];

    /**
     * ⚠️ TWO GROUPS NOW, NOT ONE. Every entry used to be a `tasks.` key by
     * construction — the whole table lived under one product's own words, and
     * the ORIGINAL version of this test hard-coded that file. The profile
     * tab's language row is the exception: the field moved from the
     * appearance tab to the profile tab, and the label it carries is
     * `profile.language` — `lang/{locale}/profile.php`'s own key for the
     * control the profile tab already draws, rather than a second copy of it
     * minted under `tasks.`. A key that does not start `tasks.` is one of
     * these instead, and the assertion below has to know both files rather
     * than assume the one it always used to be handed.
     *
     * @var string[]
     */
    private const GROUPS = ['app', 'profile', 'security'];

    /**
     * @return array<string, string>
     */
    private function lang(string $locale, string $group): array
    {
        return require dirname(__DIR__, 3) . '/lang/' . $locale . '/' . $group . '.php';
    }

    /**
     * Every label and hint the index names is a key that exists, in all three
     * languages this instance ships.
     */
    public function testEveryIndexedKeyIsTranslated(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            $files = [];
            foreach (self::GROUPS as $group) {
                $files[$group] = $this->lang($locale, $group);
            }

            foreach (TasksSettingsIndex::entries() as $entry) {
                foreach (['label', 'hint'] as $field) {
                    $key = $entry[$field];

                    if ($key === null) {
                        continue;
                    }

                    [$group, $name] = array_pad(explode('.', $key, 2), 2, null);

                    $this->assertContains(
                        $group,
                        self::GROUPS,
                        "index keys are module keys: {$key} names neither " . implode(' nor ', self::GROUPS)
                    );

                    $this->assertArrayHasKey(
                        $name,
                        $files[$group],
                        "lang/$locale/{$group}.php is missing {$name}, which the settings search would show as its own key"
                    );
                }
            }
        }
    }

    /**
     * Every tab the index mentions is a tab that exists.
     *
     * The rail is drawn from TasksNavigation and the hits are filtered against
     * it, so an entry naming a tab that is no longer there is an entry nobody
     * can ever reach — and one that has been quietly renamed disappears from
     * the search without disappearing from this table.
     */
    public function testEveryIndexedTabIsARealTab(): void
    {
        // ⚠️ THE ACCOUNT GROUP, WHICH IS THE DIALOG'S WHOLE RAIL. The
        // workspace's settings are page entries and are held to their own
        // table below, not to this one.
        $tabs = TasksNavigation::groups()['account'];

        foreach (TasksSettingsIndex::tabs() as $tab) {
            $this->assertArrayHasKey(
                $tab,
                $tabs,
                "{$tab} is indexed but is not one of the module's settings tabs"
            );
        }
    }

    /**
     * And every settings tab has at least one way to be found.
     *
     * The opposite direction, and the one that catches a tab ADDED without
     * being indexed — which is the likelier mistake, because the tab works
     * perfectly and only the search is poorer for it.
     */
    public function testEveryTabIsIndexed(): void
    {
        foreach (array_keys(TasksNavigation::groups()['account']) as $tab) {
            $this->assertContains(
                $tab,
                TasksSettingsIndex::tabs(),
                "{$tab} is a settings tab that the search cannot find"
            );
        }
    }

    /**
     * Every page entry names a page of the Collaboration section, carries the
     * gate the modal filters it with, and no page of the product's own.
     *
     * ⚠️ THE PATH IS HELD TO WorkspaceSection::pages(), not to a string typed
     * here twice. A page entry pointing at a URL the section does not draw is
     * a hit that navigates to a 404 — worse than no hit, because it says the
     * setting is there.
     */
    public function testEveryPageEntryNamesAPageOfTheWorkspaceSection(): void
    {
        $paths = array_column(WorkspaceSection::pages(), 'path');
        $pages = TasksSettingsIndex::pages();

        $this->assertNotEmpty($pages, 'Reminders left the dialog for a page; the search must still find it');

        foreach ($pages as $entry) {
            $this->assertContains($entry['page'], $paths, $entry['label']);
            $this->assertArrayNotHasKey('tab', $entry, 'an entry is a tab or a page, never both');
            $this->assertSame('admin', $entry['gate'] ?? null, $entry['label'] . ' is the workspace\'s and is offered to its admins');
            $this->assertStringStartsNotWith('/system', $entry['page']);
        }

        // Reminders in particular: three settings, all of them reachable.
        $this->assertCount(3, array_filter($pages, static fn (array $entry): bool => $entry['page'] === '/workspace/reminders'));

        // And every page of the section has at least one way to be found —
        // the create page excepted, which is not a setting.
        foreach (WorkspaceSection::pages() as $key => $page) {
            $this->assertNotEmpty(
                array_filter($pages, static fn (array $entry): bool => $entry['page'] === $page['path']),
                "{$key} is a page of the section that the search cannot find"
            );
        }
    }

    /**
     * Every account tab carries a dateline for the dialog's pane head, and it
     * is a key that exists in every language — the same promise every indexed
     * label makes, held to the same files.
     */
    public function testEveryTabDatelineIsTranslated(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            $files = [];
            foreach (self::GROUPS as $group) {
                $files[$group] = $this->lang($locale, $group);
            }

            foreach (TasksNavigation::groups()['account'] as $tab => $entry) {
                $this->assertArrayHasKey('dateline', $entry, "{$tab} has no dateline for the dialog's pane head");
                [$group, $name] = explode('.', $entry['dateline'], 2);
                $this->assertContains($group, self::GROUPS, $tab);
                $this->assertArrayHasKey($name, $files[$group], "lang/$locale/{$group}.php is missing {$name}, {$tab}'s dateline");
            }
        }
    }

    /**
     * The three group labels the dialog's rail draws are keys that exist, in
     * every language — the same promise every indexed label makes, held to
     * the same file.
     */
    public function testEverySectionLabelIsTranslated(): void
    {
        foreach (['en', 'it', 'es'] as $locale) {
            $strings = $this->lang($locale, 'app');

            foreach (TasksNavigation::sections() as $section => $key) {
                [$group, $name] = explode('.', $key, 2);

                $this->assertSame('app', $group, $section);
                $this->assertArrayHasKey($name, $strings, "lang/$locale/app.php is missing {$name}, the {$section} section's label");
            }
        }
    }

    /**
     * A Blade file, plus the source of every partial it includes.
     *
     * ⚠️ IT FOLLOWS `@include`, AND IT HAS TO NOW. This guard reads the tab's
     * body as TEXT — it never renders it, which is what makes it cheap and what
     * lets it run without a database — so an anchor moved into a partial reads
     * as an anchor that does not exist. That is a guard forbidding partials on
     * principle, on the one tab that has grown a section every quarter. It
     * resolves them instead, recursively, with a seen-set so a partial that
     * includes its own parent is a finite loop rather than a hung test.
     *
     * @param string $file
     * @param array<string, bool> $seen
     * @return string
     */
    private function bodyWithIncludes(string $file, array &$seen = []): string
    {
        $real = realpath($file);

        if ($real === false || isset($seen[$real])) {
            return '';
        }

        $seen[$real] = true;
        $source = (string) file_get_contents($real);

        // ⚠️ EVERY QUOTED VIEW NAME IN AN @include* CALL, NOT THE FIRST
        // ARGUMENT. The conditional forms put an expression before the view —
        // `@includeWhen($cond, 'app.x')` — so a pattern anchored on the paren
        // matches `@include` and silently skips exactly the forms it names in
        // its own alternation. A dotted, lower-case, quoted string inside such a
        // call is a view name and nothing else, so match those.
        preg_match_all(
            "/@include(?:If|When|Unless|First)?\s*\(([^)]*)\)/i",
            $source,
            $calls
        );

        $views = [];

        foreach ($calls[1] as $arguments) {
            preg_match_all("/'([a-z0-9_-]+(?:\.[a-z0-9_-]+)+)'/i", $arguments, $named);

            foreach ($named[1] as $view) {
                $views[] = $view;
            }
        }

        $found = [1 => $views];

        foreach ($found[1] as $view) {
            $source .= "\n" . $this->bodyWithIncludes(
                dirname(__DIR__, 3) . '/resources/views/' . str_replace('.', '/', $view) . '.blade.php',
                $seen
            );
        }

        return $source;
    }

    /**
     * Every anchor is an id the tab's own Tier A view exports in
     * `HIGHLIGHTS`, or — for a page entry — an `anchor="…"` `SettingsHeading`
     * actually carries in the workspace section's own Tier A view.
     *
     * ⚠️ NO MORE CALENDAR SPECIAL CASE. Its three sections used to be three
     * Blade partials the server picked between, with no single file an
     * anchor could be checked against; `CalendarFeedsView.tsx`'s own
     * `HIGHLIGHTS` is one export like every other tab's now, so the same
     * check covers it too. Its other two entries carry a `query` instead of
     * an anchor and are skipped below like any other anchor-less entry —
     * `testCalendarEntriesCarryASection()` asserts the query.
     *
     * ⚠️ THE PAGE BRANCH HOLDS THE SAME MARKUP PROMISE A TAB'S DOES NOW,
     * restored by the work surfaces page 14 fix batch — {@see self::PAGES}
     * says why it once could not. `anchorsOf()` is `highlightsOf()`'s own
     * approach turned on `SettingsHeading`'s JSX prop instead of an exported
     * array, because a workspace screen names its anchors inline
     * (`anchor="workspace-plan"`) rather than through one list.
     */
    public function testEveryAnchorIsRenderedByItsTab(): void
    {
        foreach (TasksSettingsIndex::entries() as $entry) {
            $anchor = $entry['anchor'];

            if ($anchor === '') {
                continue;
            }

            if (isset($entry['page'])) {
                $this->assertArrayHasKey(
                    $entry['page'],
                    self::PAGES,
                    $entry['page'] . ' has no Tier A view this test knows to check'
                );

                // That the path is one of the section's own is
                // `testEveryPageEntryNamesAPageOfTheWorkspaceSection()`'s
                // subject, held to `WorkspaceSection::pages()` rather than to
                // a second list here. What this branch adds is that the
                // screen behind it actually renders the anchor a search hit's
                // `#anchor` (`SettingsDialog::index()`) sends the reader to.
                $this->assertContains(
                    $anchor,
                    $this->anchorsOf(self::PAGES[$entry['page']]),
                    "{$entry['label']} points at '{$anchor}', which "
                    . self::PAGES[$entry['page']] . '.tsx does not pass to a SettingsHeading as anchor'
                );

                continue;
            }

            $this->assertArrayHasKey(
                $entry['tab'],
                self::VIEWS,
                $entry['tab'] . ' has no Tier A view this test knows to check'
            );

            $this->assertContains(
                $anchor,
                $this->highlightsOf(self::VIEWS[$entry['tab']]),
                "{$entry['label']} points at '{$anchor}', which "
                . self::VIEWS[$entry['tab']] . '.tsx does not export in HIGHLIGHTS'
            );
        }
    }

    /**
     * The block ids a Tier A settings view names in its own `HIGHLIGHTS`
     * export, read from source rather than from a running bundle — the same
     * approach `AppBodyClassTest` and `TierAStaysPortableTest` already take.
     *
     * @param string $view
     * @return array<int, string>
     */
    private function highlightsOf(string $view): array
    {
        $file = dirname(__DIR__, 3) . '/' . $view . '.tsx';
        $this->assertFileExists($file);

        $source = (string) file_get_contents($file);

        $this->assertSame(
            1,
            preg_match('/\bHIGHLIGHTS(?::\s*readonly\s+string\[\])?\s*=\s*\[(.*?)\]/s', $source, $matches),
            $view . '.tsx has no HIGHLIGHTS export this test can read'
        );

        preg_match_all("/'([^']+)'/", $matches[1], $anchors);

        return $anchors[1];
    }

    /**
     * Every `anchor="…"` a workspace screen's own `SettingsHeading` usages
     * carry, read from source the same way {@see self::highlightsOf()} reads
     * a tab's `HIGHLIGHTS` export.
     *
     * @param string $view
     * @return array<int, string>
     */
    private function anchorsOf(string $view): array
    {
        $file = dirname(__DIR__, 3) . '/packages/ui/components/app/workspace/' . $view . '.tsx';
        $this->assertFileExists($file);

        $source = (string) file_get_contents($file);

        preg_match_all('/<SettingsHeading\b[^>]*\banchor="([^"]+)"/', $source, $anchors);

        $this->assertNotEmpty($anchors[1], $view . '.tsx names no SettingsHeading anchor this test can read');

        return $anchors[1];
    }

    /**
     * The calendar tab's entries name a section, because scrolling cannot
     * reach a panel the server did not draw.
     */
    public function testCalendarEntriesCarryASection(): void
    {
        $calendar = TasksSettingsIndex::forTab('account-calendar-feeds');

        $this->assertNotEmpty($calendar);

        foreach ($calendar as $entry) {
            $this->assertArrayHasKey('query', $entry, 'a calendar entry with no section opens the wrong panel');
            $this->assertStringStartsWith('section=', $entry['query']);
        }
    }

    /**
     * The Usage tab is superadmin-only, and the rail is filtered by the same
     * call the tab bar uses.
     *
     * ⚠️ THE POINT IS THE RAIL, NOT THE ROUTE. The route carries the
     * `superadmin` middleware and refuses either way; what this pins is that
     * the dialog does not OFFER a tab whose fetch would be refused, and that
     * the search does not answer with a setting nobody can open. Fails closed:
     * an absent answer counts as "not a superadmin".
     */
    /**
     * ⚠️ THE SYSTEM SECTION IS NOT IN THE SETTINGS SEARCH AT ALL. Usage and AI
     * spend used to be indexed as the last two settings tabs and hidden from
     * ordinary admins by the modal's filter; now they are not settings, and a
     * search that could name them would name them to everybody.
     */
    public function testTheSystemSectionIsNotIndexedAsASetting(): void
    {
        foreach (TasksSettingsIndex::tabs() as $tab) {
            $this->assertStringStartsNotWith('system', $tab, "{$tab} is a system page, and the settings search must not find it");
        }

        $this->assertSame([], array_intersect(TasksNavigation::superadminOnly(), TasksSettingsIndex::tabs()));

        foreach (TasksSettingsIndex::pages() as $entry) {
            $this->assertStringStartsNotWith('/system', $entry['page'], "{$entry['page']} is a system page, and the settings search must not find it");
        }
    }
    /**
     * A host can add settings of its own, and they reach the search box.
     *
     * ⚠️ THIS IS THE POINT OF THE CLASS NOT BEING `final` AND OF THE CONSTANT
     * BEING READ THROUGH `entries()`. A standalone product built on this module
     * has tabs this repository will never contain — Billing, Account — and the
     * search box is the only way anybody finds a setting across nine of them.
     * Both were closed until unit 5: the class was final, so this subclass
     * could not exist, and `forTab()`/`tabs()` read `self::ENTRIES`, so even a
     * subclass that overrode the table would have been ignored by them.
     *
     * ⚠️ THE HOST'S ROW IS A KEY, NOT A WORD, like every row beside it.
     */
    public function testAHostCanAddItsOwnSettingsToTheIndex(): void
    {
        $extended = new class extends TasksSettingsIndex {
            public static function entries(): array
            {
                return array_merge(parent::entries(), [
                    ['tab' => 'settings-billing', 'anchor' => 'plan', 'label' => 'host.plan', 'hint' => null],
                ]);
            }
        };

        $class = $extended::class;

        $this->assertContains('settings-billing', $class::tabs());
        $this->assertSame(
            [['tab' => 'settings-billing', 'anchor' => 'plan', 'label' => 'host.plan', 'hint' => null]],
            $class::forTab('settings-billing')
        );

        // The module's own table is untouched by the host's addition.
        $this->assertNotContains('settings-billing', TasksSettingsIndex::tabs());
        $this->assertGreaterThan(count(TasksSettingsIndex::entries()) - 1, count($class::entries()));
    }

    /**
     * The rail is extensible for the same reason, and was final for the same.
     *
     * `app-sidebar.blade.php` is deleted; `Chrome::props()` reads
     * `TasksNavigation::items()` now and `Rail.tsx` draws what it returns, so
     * a host passing a subclass still gets its own items drawn without a line
     * changing in the chrome — but only once the subclass can be written,
     * which is what this test is really pinning.
     */
    public function testAHostCanAddItsOwnRailItems(): void
    {
        $extended = new class extends TasksNavigation {
            public static function items(): array
            {
                return array_merge(parent::items(), [
                    'billing' => [
                        'label' => 'host.billing',
                        'icon' => 'fas fa-credit-card',
                        'path' => '/billing',
                        'placement' => 'primary',
                        'external' => false,
                        'url_helper' => null,
                    ],
                ]);
            }
        };

        $class = $extended::class;

        $this->assertArrayHasKey('billing', $class::items());
        $this->assertArrayNotHasKey('billing', TasksNavigation::items());
    }

}
