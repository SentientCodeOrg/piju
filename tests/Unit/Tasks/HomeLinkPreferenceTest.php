<?php

namespace Tests\Unit\Tasks;

use App\Services\HomeLinkPreference;
use PHPUnit\Framework\TestCase;

/**
 * The rules the front page's quick-link bar follows, with no database.
 *
 * ⚠️ EVERY RULE IN THE CLASS DOCBLOCK IS PINNED HERE, on the pure half —
 * apply() — which is why it is static and separate from the three methods that
 * touch the table. The query half is exercised where the page is rendered.
 *
 * Pure: no container, so it runs under the plain PHPUnit harness. `__()` would
 * throw here, which is why every label below is a literal.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/HomeLinkPreferenceTest.php
 */
final class HomeLinkPreferenceTest extends TestCase
{
    /**
     * A catalogue of the shape HomeQuickLinks::forAdmin() returns.
     *
     * ⚠️ IT HOLDS EVERY STOCK KEY plus two that are not stock — one fixed
     * window and one saved view — because the difference between those two
     * kinds is the rule most of this file is about.
     *
     * @return array<string, array{icon: string, label: string, href: string, saved: bool}>
     */
    private function catalogue(): array
    {
        $entry = static fn (string $label, bool $saved = false): array => [
            'icon' => 'fa-thing',
            'label' => $label,
            'href' => '/mine?view=list',
            'saved' => $saved,
        ];

        return [
            'agenda' => $entry('Today in agenda'),
            'week' => $entry('This week'),
            'month' => $entry('This month'),
            'list' => $entry('As a list'),
            'notes' => $entry('Notes'),
            'board' => $entry('As a board'),
            'saved:7' => $entry('My overdue', true),
        ];
    }

    /**
     * The keys on the bar, in order.
     *
     * @param array{links: array<int, array<string, mixed>>} $bar
     * @return array<int, string>
     */
    private function shown(array $bar): array
    {
        return array_map(
            static fn (array $link): string => (string) $link['key'],
            $bar['links']
        );
    }

    /**
     * The keys this reader has taken off, in order.
     *
     * @param array{removed: array<int, array{key: string, label: string}>} $bar
     * @return array<int, string>
     */
    private function off(array $bar): array
    {
        return array_map(
            static fn (array $link): string => $link['key'],
            $bar['removed']
        );
    }

    public function testAReaderWhoHasArrangedNothingGetsTheStockBar(): void
    {
        $bar = HomeLinkPreference::apply([], $this->catalogue());

        $this->assertSame(HomeLinkPreference::STOCK, $this->shown($bar));
        $this->assertSame([], $this->off($bar));
    }

    public function testAStoredBarDecidesTheOrder(): void
    {
        $bar = HomeLinkPreference::apply(['notes', 'list', 'week', 'agenda'], $this->catalogue());

        // `month` is stock and this string has never heard of it, so it is
        // appended — see the test below, whose rule this one is not about.
        $this->assertSame(['notes', 'list', 'week', 'agenda', 'month'], $this->shown($bar));
    }

    /**
     * The rule that makes a link shipped this morning reach a reader who
     * arranged their bar a year ago.
     */
    public function testAStockLinkTheStoredBarHasNeverHeardOfIsAppendedVisible(): void
    {
        $bar = HomeLinkPreference::apply(['notes', 'agenda'], $this->catalogue());

        // Appended in STOCK's own order, after what the reader arranged.
        $this->assertSame(['notes', 'agenda', 'list', 'week', 'month'], $this->shown($bar));
    }

    /**
     * ⚠️ THE OTHER HALF OF THAT RULE, and the one that keeps the bar short. A
     * reader with nine saved views must not find nine pills.
     */
    public function testACatalogueEntryThatIsNotStockIsNeverAppendedOnItsOwn(): void
    {
        $bar = HomeLinkPreference::apply(['agenda'], $this->catalogue());

        $this->assertNotContains('board', $this->shown($bar));
        $this->assertNotContains('saved:7', $this->shown($bar));
    }

    public function testAnAddedLinkThatIsNotStockIsDrawnWhereTheBarNamesIt(): void
    {
        $bar = HomeLinkPreference::apply(
            ['agenda', 'saved:7', 'week', 'board', 'list', 'notes'],
            $this->catalogue()
        );

        $this->assertSame(
            ['agenda', 'saved:7', 'week', 'board', 'list', 'notes', 'month'],
            $this->shown($bar)
        );
    }

    /**
     * ⚠️ A REMOVED LINK IS NOT AN ABSENT ONE. `-week` says "week belongs second
     * and is off", which is what stops the append loop above from putting it
     * back visible on the very next load.
     */
    public function testARemovedStockLinkStaysOff(): void
    {
        $bar = HomeLinkPreference::apply(['agenda', '-week', 'list', 'notes'], $this->catalogue());

        $this->assertSame(['agenda', 'list', 'notes', 'month'], $this->shown($bar));
        $this->assertSame(['week'], $this->off($bar));
    }

    public function testARemovedLinkIsNamedForThePanelThatPutsItBack(): void
    {
        $bar = HomeLinkPreference::apply(['-week'], $this->catalogue());

        $this->assertSame(
            [['key' => 'week', 'label' => 'This week']],
            $bar['removed']
        );
    }

    public function testEveryStockLinkCanBeTakenOff(): void
    {
        // ⚠️ EVERY STOCK KEY IS NAMED, not four of them: a key the string has
        // never heard of is appended VISIBLE, so leaving one out would make
        // this test fail about that rule rather than about this one.
        $bar = HomeLinkPreference::apply(
            array_map(
                static fn (string $key): string => '-' . $key,
                HomeLinkPreference::STOCK
            ),
            $this->catalogue()
        );

        $this->assertSame([], $this->shown($bar));
        $this->assertSame(HomeLinkPreference::STOCK, $this->off($bar));
    }

    /**
     * ⚠️ THE ALLOW-LIST. A stored key the catalogue does not hold never reaches
     * the view, which is what stops a posted string from choosing its own href.
     */
    public function testAKeyThatIsNotInTheCatalogueIsDropped(): void
    {
        $bar = HomeLinkPreference::apply(
            ['agenda', '../../etc/passwd', 'saved:999', 'week'],
            $this->catalogue()
        );

        $this->assertSame(['agenda', 'week', 'list', 'month', 'notes'], $this->shown($bar));
    }

    /**
     * A saved view somebody deleted leaves the bar on its own, because the
     * catalogue is rebuilt per reader per load and no longer holds it.
     */
    public function testADeletedSavedViewSimplyStopsDrawing(): void
    {
        $catalogue = $this->catalogue();
        unset($catalogue['saved:7']);

        $bar = HomeLinkPreference::apply(['agenda', 'saved:7', 'week'], $catalogue);

        $this->assertSame(['agenda', 'week', 'list', 'month', 'notes'], $this->shown($bar));
    }

    public function testTheSameKeyTwiceIsDrawnOnce(): void
    {
        $bar = HomeLinkPreference::apply(['week', 'week', 'agenda'], $this->catalogue());

        $this->assertSame(['week', 'agenda', 'list', 'month', 'notes'], $this->shown($bar));
    }

    /**
     * ⚠️ THE FIRST MENTION WINS, removed or not. A string saying both would
     * otherwise draw a link AND offer to restore it, which is one pill and one
     * button claiming two answers about the same thing.
     */
    public function testALinkNamedBothOnAndOffIsSettledByItsFirstMention(): void
    {
        $on = HomeLinkPreference::apply(['week', '-week'], $this->catalogue());
        $off = HomeLinkPreference::apply(['-week', 'week'], $this->catalogue());

        $this->assertContains('week', $this->shown($on));
        $this->assertSame([], $this->off($on));

        $this->assertNotContains('week', $this->shown($off));
        $this->assertSame(['week'], $this->off($off));
    }

    /**
     * Every drawn link carries what the view needs, including the key it was
     * found by — the view reads that back into `data-home-link`.
     */
    public function testADrawnLinkCarriesItsKeyAlongsideItsFacts(): void
    {
        $bar = HomeLinkPreference::apply(['week'], $this->catalogue());

        $this->assertSame('week', $bar['links'][0]['key']);
        $this->assertSame('This week', $bar['links'][0]['label']);
        $this->assertSame('fa-thing', $bar['links'][0]['icon']);
        $this->assertSame('/mine?view=list', $bar['links'][0]['href']);
        $this->assertFalse($bar['links'][0]['saved']);
    }

    /**
     * An empty catalogue is what a reader gets on an instance whose links
     * table has not been migrated, or whose saved views all failed to load.
     * The bar is empty; the page is not.
     */
    public function testAnEmptyCatalogueDrawsAnEmptyBarRatherThanThrowing(): void
    {
        $bar = HomeLinkPreference::apply(['agenda', 'week'], []);

        $this->assertSame([], $bar['links']);
        $this->assertSame([], $bar['removed']);
    }
}
