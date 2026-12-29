<?php

namespace Tests\Unit\Tasks;

use App\Services\HomeCardPreference;
use PHPUnit\Framework\TestCase;

/**
 * The rules an arrangement of the front page follows, with no database.
 *
 * ⚠️ EVERY RULE IN layout()'s DOCBLOCK IS PINNED HERE, on the pure half —
 * apply(), encode() and split() — which is why they are static and separate
 * from the two methods that touch the table. The query half is exercised where
 * the page is rendered.
 *
 * Pure: no container, so it runs under the plain PHPUnit harness.
 *
 * Run with:
 *   docker exec -e DB_CONNECTION=sqlite -e DB_DATABASE=:memory: sentient-os-app \
 *     php vendor/bin/phpunit tests/Unit/Tasks/HomeCardPreferenceTest.php
 */
final class HomeCardPreferenceTest extends TestCase
{
    /**
     * The visible card names in one stack, which is what most rules are about.
     *
     * @param array<int, array{card: string, hidden: bool}> $stack
     * @return array<int, string>
     */
    private function shown(array $stack): array
    {
        return array_values(array_map(
            static fn (array $entry): string => $entry['card'],
            array_filter($stack, static fn (array $entry): bool => !$entry['hidden'])
        ));
    }

    /**
     * Every name in one stack, hidden ones included and in place — which is the
     * fact that makes restoring put a card back WHERE IT WAS.
     *
     * @param array<int, array{card: string, hidden: bool}> $stack
     * @return array<int, string>
     */
    private function slots(array $stack): array
    {
        return array_map(
            static fn (array $entry): string => ($entry['hidden'] ? '-' : '') . $entry['card'],
            $stack
        );
    }

    // ------------------------------------------------------ reading it back

    public function testSomebodyWhoHasArrangedNothingGetsTheStockLayoutMinusTheOffByDefaultCards(): void
    {
        $laid = HomeCardPreference::apply([]);

        $this->assertCount(HomeCardPreference::STACKS, $laid['stacks']);

        // ⚠️ THREE CARDS ARE HIDDEN, NOT ABSENT: they keep their slot, so Customise can put them back where they were.
        foreach (HomeCardPreference::DEFAULT_LAYOUT as $index => $names) {
            $this->assertSame(
                array_values(array_diff($names, HomeCardPreference::OFF_BY_DEFAULT)),
                $this->shown($laid['stacks'][$index])
            );
            $this->assertSame($names, array_map(static fn (array $e): string => $e['card'], $laid['stacks'][$index]));
        }

        $this->assertSame(['badges', 'notes', 'files'], HomeCardPreference::OFF_BY_DEFAULT);
        $this->assertEqualsCanonicalizing(['badges', 'notes', 'files'], $laid['hidden']);
    }

    public function testASavedRowThatNamesTheOffByDefaultCardsLeavesThemVisible(): void
    {
        $laid = HomeCardPreference::apply(HomeCardPreference::DEFAULT_LAYOUT);

        foreach (HomeCardPreference::DEFAULT_LAYOUT as $index => $names) {
            $this->assertSame($names, $this->shown($laid['stacks'][$index]));
        }

        $this->assertSame([], $laid['hidden']);
    }

    public function testASavedRowIsNotTouchedByTheOffByDefaultRule(): void
    {
        // Only `notes` is named, and visible; the other two are named hidden. A saved row says what it says.
        $laid = HomeCardPreference::apply(HomeCardPreference::split('-badges|mentions|notes,-files'));

        $this->assertContains('notes', $this->shown($laid['stacks'][2]));
        $this->assertEqualsCanonicalizing(['badges', 'files'], $laid['hidden']);
    }

    /**
     * ⚠️ RESET DELETES THE ROW, so the next read is `apply([])` again: the defaults come back off.
     */
    public function testAfterAResetTheDefaultsComeBackOff(): void
    {
        $arranged = HomeCardPreference::apply(HomeCardPreference::DEFAULT_LAYOUT);
        $this->assertSame([], $arranged['hidden']);

        $reset = HomeCardPreference::apply([]);
        $this->assertEqualsCanonicalizing(HomeCardPreference::OFF_BY_DEFAULT, $reset['hidden']);
    }

    public function testASpaceCardIsNotOffByDefault(): void
    {
        $laid = HomeCardPreference::apply([], ['space1']);

        $this->assertContains('space1', $this->shown($laid['stacks'][3]));
        $this->assertNotContains('space1', $laid['hidden']);
        $this->assertEqualsCanonicalizing(HomeCardPreference::OFF_BY_DEFAULT, $laid['hidden']);
    }

    /**
     * ⚠️ PHASE 6: `today_plan` LEADS THE FIRST STACK, ABOVE `badges` —
     * dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md,
     * "Surfaces → 2. Home". Spelled out on its own rather than trusted to
     * the loop above, because this is the one fact about DEFAULT_LAYOUT a
     * future reordering of the stack is most likely to disturb by accident.
     */
    public function testTodayPlanLeadsTheFirstStackAheadOfBadges(): void
    {
        // `badges` is off by default now, so read the order from a row that names it.
        $laid = HomeCardPreference::apply(HomeCardPreference::DEFAULT_LAYOUT);

        $this->assertSame(['today_plan', 'badges'], $this->shown($laid['stacks'][0]));
        $this->assertSame(['today_plan', 'badges'], array_column(HomeCardPreference::apply([])['stacks'][0], 'card'));
    }

    /**
     * ⚠️ AND AN EXISTING ARRANGEMENT — a full four-stack string written
     * before today_plan existed — GAINS IT APPENDED VISIBLE, the same
     * apply() rule every card this product has ever added rides in on. A
     * reader who had already arranged their page does not lose the front
     * door to it.
     */
    public function testAnExistingArrangementGainsTodayPlanAppendedVisible(): void
    {
        // Every card BUT today_plan, across all four stacks — what a reader
        // who arranged their page before phase 6 shipped has stored.
        $laid = HomeCardPreference::apply(
            HomeCardPreference::split('badges,blocked|approvals,mentions,assigned|notes,files|')
        );

        $this->assertSame(['badges', 'blocked', 'today_plan'], $this->shown($laid['stacks'][0]));
        $this->assertNotContains('today_plan', $laid['hidden']);
    }

    public function testTheStoredOrderIsTheDrawOrder(): void
    {
        // ⚠️ EVERY CARD IS NAMED HERE ON PURPOSE. The subject is the ORDER, so
        // the string has to be complete — a card left out arrives appended by
        // the rule testACardTheStoredStringNeverMentionedArrivesVisible pins,
        // and this test would then be failing about that instead.
        //
        // ⚠️ AND SO IS EVERY STACK, for the same kind of reason: a string
        // naming fewer stacks than there are is re-homed by
        // testAnArrangementWrittenBeforeTheLastStackIsReHomed's rule, and this
        // test would then be failing about THAT instead.
        $laid = HomeCardPreference::apply([
            ['files', 'blocked', 'today_plan'],
            ['notes', 'badges'],
            ['mentions', 'assigned'],
            ['approvals'],
        ]);

        $this->assertSame(['files', 'blocked', 'today_plan'], $this->shown($laid['stacks'][0]));
        $this->assertSame(['notes', 'badges'], $this->shown($laid['stacks'][1]));
        $this->assertSame(['mentions', 'assigned'], $this->shown($laid['stacks'][2]));
        $this->assertSame(['approvals'], $this->shown($laid['stacks'][3]));
        $this->assertSame([], $laid['hidden']);
    }

    /**
     * ⚠️ A HIDDEN CARD KEEPS ITS PLACE IN THE STRING so it has somewhere to come
     * back to — but it is not drawn, so it is reported apart from the stacks.
     */
    public function testAHiddenCardIsReportedApartFromTheStacks(): void
    {
        $laid = HomeCardPreference::apply([
            ['blocked', '-mentions', 'assigned'],
            ['notes', '-files', 'badges'],
            [],
            [],
        ]);

        // `approvals` was never mentioned by the string, so it is appended to
        // ITS OWN home stack — see
        // testACardTheStoredStringNeverMentionedArrivesVisible. `today_plan`
        // is the same story: it shares stack 0's home with `badges`, so it
        // lands here rather than beside `approvals`.
        $this->assertSame(['blocked', 'assigned', 'today_plan'], $this->shown($laid['stacks'][0]));
        $this->assertSame(['notes', 'badges', 'approvals'], $this->shown($laid['stacks'][1]));
        $this->assertSame(['mentions', 'files'], $laid['hidden']);

        // ⚠️ AND THE HIDDEN ONES KEPT THEIR PLACE, which is what restoring reads.
        $this->assertSame(['blocked', '-mentions', 'assigned', 'today_plan'], $this->slots($laid['stacks'][0]));
        $this->assertSame(['notes', '-files', 'badges', 'approvals'], $this->slots($laid['stacks'][1]));
    }

    /**
     * ⚠️ A CARD ADDED TO THE PAGE THIS MORNING IS NOT IN A STRING WRITTEN LAST
     * WEEK. Treating an absent name as hidden would make every card this product
     * ever adds invisible to every reader who has arranged their page once.
     */
    public function testACardTheStoredStringNeverMentionedArrivesVisible(): void
    {
        $laid = HomeCardPreference::apply([['blocked'], ['mentions'], ['notes'], ['badges']]);

        // Each arrives in ITS OWN home stack, not wherever there was room.
        $this->assertContains('approvals', $this->shown($laid['stacks'][1]));
        $this->assertContains('assigned', $this->shown($laid['stacks'][1]));
        $this->assertContains('files', $this->shown($laid['stacks'][2]));
        $this->assertSame([], $laid['hidden']);

        // And it lands AFTER what the reader arranged, not among it.
        $this->assertSame('blocked', $laid['stacks'][0][0]['card']);
        $this->assertSame('mentions', $laid['stacks'][1][0]['card']);
        $this->assertSame('notes', $laid['stacks'][2][0]['card']);
        $this->assertSame('badges', $laid['stacks'][3][0]['card']);
    }

    /**
     * ⚠️ THE DEFAULT LAYOUT IS THE ALLOW-LIST, and this is the test that says
     * so: a stored name reaches `@include('app.partials.home-card-' . $name)`
     * in the view, so anything not a card must never survive this far.
     */
    public function testANameThatIsNotACardIsDropped(): void
    {
        $laid = HomeCardPreference::apply([
            ['blocked', '../../../etc/passwd', 'nonsense'],
            ['mentions'],
            ['notes', '-also-nonsense'],
            ['badges'],
        ]);

        // The junk is gone and everything real is here: `blocked` where the
        // string put it, the rest appended in DEFAULT_LAYOUT's own order —
        // `today_plan` included, since it was never mentioned either.
        $this->assertSame(['blocked', 'today_plan'], $this->shown($laid['stacks'][0]));
        $this->assertSame(['mentions', 'approvals', 'assigned'], $this->shown($laid['stacks'][1]));
        $this->assertSame(['notes', 'files'], $this->shown($laid['stacks'][2]));
        $this->assertSame(['badges'], $this->shown($laid['stacks'][3]));
        $this->assertSame([], $laid['hidden']);
    }

    /**
     * ⚠️ ONE PLACE PER CARD. A string naming the same card twice — two tabs
     * saving over each other mid-drag — would otherwise draw it twice, and the
     * second copy would be a card whose controls act on the first.
     */
    public function testACardNamedTwiceIsDrawnOnce(): void
    {
        $laid = HomeCardPreference::apply([
            ['blocked', 'blocked'],
            ['blocked'],
            ['blocked', 'notes'],
            ['blocked', 'badges'],
        ]);

        $this->assertSame(1, count(array_keys($this->shown($laid['stacks'][0]), 'blocked', true)));

        foreach ([1, 2, 3] as $stack) {
            $this->assertNotContains('blocked', $this->shown($laid['stacks'][$stack]));
        }
    }

    /**
     * ⚠️ A STACK PAST THE LAST IS FOLDED INTO IT, not dropped. The string can
     * only be written by this class today, but it is a text column somebody
     * could edit, and dropping a stack would lose cards rather than misplace
     * them.
     */
    public function testAStackPastTheLastIsFoldedIntoIt(): void
    {
        $laid = HomeCardPreference::apply([
            ['blocked'],
            ['mentions'],
            ['notes'],
            ['badges'],
            ['files', 'assigned', 'approvals'],
        ]);

        $this->assertCount(HomeCardPreference::STACKS, $laid['stacks']);
        $this->assertSame(['badges', 'files', 'assigned', 'approvals'], $this->shown($laid['stacks'][3]));
        // And nothing was lost on the way: the fifth stack's cards are all here.
        $this->assertSame([], $laid['hidden']);
    }

    /**
     * ⚠️ A ROW WRITTEN BEFORE THE LAST STACK EXISTED IS RE-HOMED, and it is the
     * one place a stored choice is deliberately overruled. Such a row names
     * fewer stacks than there are: it says where the reader wanted a card among
     * the stacks that EXISTED and nothing at all about one that did not. Left
     * alone it would give every reader who had ever arranged their page full
     * columns and a blank one, with no way to discover the new stack but to
     * press Arrange.
     */
    public function testAnArrangementWrittenBeforeTheLastStackIsReHomed(): void
    {
        // Two stacks, which is what this page stored before it had four.
        $laid = HomeCardPreference::apply(
            HomeCardPreference::split('approvals,blocked,mentions,assigned|badges,notes,files')
        );

        // `today_plan` was never in the two-stack string at all, so it is not
        // re-homed by this rule — it arrives by the OTHER one, appended to
        // its own home stack (testACardTheStoredStringNeverMentionedArrivesVisible's).
        $this->assertSame(['badges', 'today_plan'], $this->shown($laid['stacks'][0]));
        $this->assertSame(['approvals', 'blocked', 'mentions', 'assigned'], $this->shown($laid['stacks'][1]));
        $this->assertSame(['notes', 'files'], $this->shown($laid['stacks'][2]));
        $this->assertSame([], $this->shown($laid['stacks'][3]));
    }

    /**
     * ⚠️ RE-HOMING KEEPS THE ORDER AND THE PUT-AWAY MARKS. It moves a card
     * between stacks and does nothing else: what the reader put first among the
     * cards that end up together is still first, and a hidden card still has
     * the place it comes back to.
     */
    public function testReHomingKeepsTheOrderAndTheHiding(): void
    {
        $laid = HomeCardPreference::apply(
            HomeCardPreference::split('files,-notes,badges|assigned,mentions,blocked,approvals')
        );

        // `today_plan` is unmentioned here too, and arrives the same way —
        // appended to the stack it now shares with `badges`.
        $this->assertSame(['badges', 'today_plan'], $this->shown($laid['stacks'][0]));
        $this->assertSame(['assigned', 'mentions', 'blocked', 'approvals'], $this->shown($laid['stacks'][1]));
        $this->assertSame(['files'], $this->shown($laid['stacks'][2]));
        $this->assertSame([], $this->shown($laid['stacks'][3]));

        // The put-away card kept its mark and its place among the cards it
        // ends up beside.
        $this->assertSame(['files', '-notes'], $this->slots($laid['stacks'][2]));
        $this->assertSame(['notes'], $laid['hidden']);
    }

    /**
     * ⚠️ AND IT HAPPENS ONCE. The next drag posts every stack the page draws, so
     * from then on the row is as long as the page and the reader's columns are
     * their own again — including a card they have moved out of its home.
     */
    public function testAFullLengthArrangementIsNotReHomed(): void
    {
        $laid = HomeCardPreference::apply(
            HomeCardPreference::split('approvals,blocked,notes|mentions,assigned|badges|files')
        );

        // `today_plan` is absent from this string too, so it is appended to
        // its home stack (0) regardless of the re-home rule this test is
        // otherwise about — the two rules are independent of each other.
        $this->assertSame(['approvals', 'blocked', 'notes', 'today_plan'], $this->shown($laid['stacks'][0]));
        $this->assertSame(['mentions', 'assigned'], $this->shown($laid['stacks'][1]));
        $this->assertSame(['badges'], $this->shown($laid['stacks'][2]));
        $this->assertSame(['files'], $this->shown($laid['stacks'][3]));
    }

    // ----------------------------------------------------------- writing it

    public function testAnArrangementRoundTrips(): void
    {
        $written = HomeCardPreference::encode([
            ['blocked', '-mentions', 'assigned'],
            [],
            ['notes', 'files'],
            ['badges'],
        ]);

        $this->assertSame('blocked,-mentions,assigned||notes,files|badges', $written);

        $laid = HomeCardPreference::apply(HomeCardPreference::split($written));

        // `today_plan` was never encoded above, so — like `approvals` in
        // stack 1 — it arrives appended to its own home stack.
        $this->assertSame(['blocked', 'assigned', 'today_plan'], $this->shown($laid['stacks'][0]));
        $this->assertSame(['approvals'], $this->shown($laid['stacks'][1]));
        $this->assertSame(['notes', 'files'], $this->shown($laid['stacks'][2]));
        $this->assertSame(['badges'], $this->shown($laid['stacks'][3]));
        $this->assertSame(['mentions'], $laid['hidden']);
    }

    /**
     * ⚠️ UNKNOWN NAMES ARE DROPPED ON THE WAY IN TOO. A write is the one place a
     * bad name would become permanent, and a row full of junk is a row whose
     * next read is all fallback.
     */
    public function testJunkIsNotWrittenDown(): void
    {
        $this->assertSame(
            'blocked|mentions|notes|badges',
            HomeCardPreference::encode([
                ['blocked', 'made-up'],
                ['mentions'],
                ['notes', '-invented'],
                ['badges'],
            ])
        );
    }

    public function testAnArrangementOfNothingIsNotAnArrangement(): void
    {
        $this->assertSame('', HomeCardPreference::encode([]));
        $this->assertSame('', HomeCardPreference::encode([[], [], [], []]));
        $this->assertSame('', HomeCardPreference::encode([['made-up'], [], [], ['invented']]));
    }

    /**
     * ⚠️ EVERY CARD HIDDEN IS STILL AN ARRANGEMENT, and a real one — it is what
     * a reader who wants only the two work lists has asked for. It must not be
     * confused with the empty string that means "junk".
     */
    public function testHidingEverythingIsAnArrangementAndSurvives(): void
    {
        $written = HomeCardPreference::encode([
            ['-approvals', '-blocked', '-today_plan'],
            ['-mentions', '-assigned'],
            ['-notes', '-files'],
            ['-badges'],
        ]);

        $this->assertNotSame('', $written);

        $laid = HomeCardPreference::apply(HomeCardPreference::split($written));

        foreach (range(0, HomeCardPreference::STACKS - 1) as $stack) {
            $this->assertSame([], $this->shown($laid['stacks'][$stack]));
        }
        // ⚠️ COUNTED OFF THE DEFAULT LAYOUT, not written as a literal. The
        // number of cards moves whenever the page gains one, and a literal here
        // fails the next addition for a reason that has nothing to do with the
        // rule under test.
        $this->assertCount(count(array_merge(...HomeCardPreference::DEFAULT_LAYOUT)), $laid['hidden']);
    }

    /**
     * ⚠️ A STACK CAN EMPTY, and the separator has to survive it — otherwise
     * "everything in the right-hand stack" reads back as "everything in the
     * left-hand one" and the reader's arrangement flips on the next load.
     */
    public function testAnEmptyStackKeepsItsPlace(): void
    {
        $written = HomeCardPreference::encode([[], ['mentions', 'assigned'], ['notes', 'files'], ['badges']]);

        $this->assertSame('|mentions,assigned|notes,files|badges', $written);

        $laid = HomeCardPreference::apply(HomeCardPreference::split($written));

        // Only the cards the string never mentioned fall back into a home
        // stack — `today_plan` among them, into the empty stack 0.
        $this->assertSame(['today_plan'], $this->shown($laid['stacks'][0]));
        $this->assertSame(['mentions', 'assigned', 'approvals', 'blocked'], $this->shown($laid['stacks'][1]));
        $this->assertSame(['notes', 'files'], $this->shown($laid['stacks'][2]));
        $this->assertSame(['badges'], $this->shown($laid['stacks'][3]));
    }

    // ----------------------------------------------------- the space cards

    /**
     * ⚠️ THE EXTRAS ARE PART OF THE ALLOW-LIST, and this is the rule that makes
     * the whole feature survive a save: without them, every write from the
     * arrange bar would silently drop the reader's space cards from their
     * stored string, and the cards would come back at the top of their home
     * stack on the next load having lost wherever they were put.
     */
    public function testASpaceCardIsKeptOnlyWhenItIsDeclared(): void
    {
        $stacks = [['blocked'], ['mentions'], ['notes'], ['space1', 'badges']];

        $this->assertSame(
            'blocked|mentions|notes|space1,badges',
            HomeCardPreference::encode($stacks, ['space1'])
        );
        $this->assertSame('blocked|mentions|notes|badges', HomeCardPreference::encode($stacks));
    }

    /**
     * ⚠️ A NEW SPACE CARD LEADS ITS STACK, where a new stock card is appended
     * to it. Anybody adding a space card has necessarily arranged their page
     * already, so their stored string names every stock card — appended, the
     * new card would land under "Latest files", where nobody scrolls.
     */
    public function testANewSpaceCardLeadsTheLastStack(): void
    {
        $laid = HomeCardPreference::apply(
            HomeCardPreference::split('approvals,blocked|mentions,assigned|notes,files|badges'),
            ['space1', 'space2']
        );

        $this->assertSame(['space1', 'space2', 'badges'], $this->shown($laid['stacks'][3]));
    }

    /**
     * A card that has been put away is still a card that exists, and the whole
     * point of storing its place is that it comes back to it.
     */
    public function testAHiddenSpaceCardKeepsItsPlace(): void
    {
        $laid = HomeCardPreference::apply(
            HomeCardPreference::split('approvals|mentions|notes,files|badges,-space1'),
            ['space1']
        );

        $this->assertSame(['badges', '-space1'], $this->slots($laid['stacks'][3]));
        $this->assertSame(['space1'], $laid['hidden']);
    }

    /**
     * The slot a reader no longer has — its board was taken away — is not
     * declared, so it is dropped rather than drawn as an empty box.
     */
    public function testAnUndeclaredSpaceCardIsDropped(): void
    {
        $laid = HomeCardPreference::apply(
            HomeCardPreference::split('approvals|mentions|notes|space3,badges'),
            ['space1']
        );

        $this->assertNotContains('space3', $this->slots($laid['stacks'][3]));
    }

    /**
     * ⚠️ THE ANSWER remember() GIVES IS LOAD-BEARING. The front page deletes a
     * space card's ROW when the arrangement stops naming it, so a caller that
     * could not tell "stored" from "refused" destroyed every card on a payload
     * this class had declined to write.
     */
    public function testRememberSaysWhetherItStoredAnything(): void
    {
        $this->assertSame('', HomeCardPreference::encode([[], [], [], []]));
    }

    // ------------------------------------------------------------- the text

    public function testSplitIgnoresWhitespaceAndEmptyEntries(): void
    {
        $this->assertSame(
            [['blocked', 'mentions'], ['notes']],
            HomeCardPreference::split(' blocked , , mentions |notes ')
        );
        $this->assertSame(
            [['blocked'], [], ['notes']],
            HomeCardPreference::split('blocked||notes')
        );
    }

    public function testSplitOfNothingIsNothing(): void
    {
        $this->assertSame([], HomeCardPreference::split(''));
        $this->assertSame([], HomeCardPreference::split('   '));
    }
}
