<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * How one reader has arranged the product's front page.
 *
 * The page drew six cards in the order the partial wrote them, in two fixed
 * stacks, the same way for everybody. Which of them matter is entirely
 * personal: somebody who is never mentioned and never sent a file reads two
 * dead cards on every load, above the two they came for.
 *
 * ⚠️ THE MODEL IS {@see ColumnPreference}, DELIBERATELY. That class already
 * answers the same question for the list's columns — order and hiding as ONE
 * fact, a stored string laid over what the page actually offers, and never an
 * exception — and a second vocabulary for "how this reader likes their screen"
 * is how the two come to disagree about what a `-` means.
 *
 * ⚠️ WHAT IS STORED IS ONE STRING: the stacks separated by `|`, the cards in
 * each comma-separated, a leading `-` on the hidden ones —
 * `blocked,-assigned|mentions|notes,files`. Order, stack and visibility are one
 * fact: a hidden card still has a place to come back to, and storing that apart
 * would be two columns that can disagree.
 *
 * ⚠️ STACKS BECAUSE THE PAGE DRAWS STACKS, and that is not a layout detail this
 * class can be spared. A grid sizes each row to its tallest card, so six cards
 * as grid children left 37% of the section as void; a stack has no rows to
 * align to. The reader drags between them, so which stack a card is in is part
 * of what they arranged.
 *
 * ⚠️ FOUR OF THEM, AND IT WAS TWO. The product's pages used to sit on a 1180px
 * reading measure, which is two 23rem stacks and no more; they run the width of
 * the window now, and at 1920px two stacks meant a card 811px wide holding rows
 * of a task name and a date — the rest air. Four fit from a grid of 95.75rem
 * (4 × 23rem and three gaps), which is a window of about 1810px.
 *
 * ⚠️ AND THE PAGE DOES NOT DRAW FOUR COLUMNS BELOW THAT. The count here is how
 * many stacks EXIST, not how many columns are shown: narrower than 95.75rem the
 * view groups them so that three, two or one column each hold whole stacks. See
 * tasks/partials/home-stacks.blade.php.
 *
 * The count is a constant here and read from here by the view, the request and
 * the tests, so it is the one place that has to change.
 *
 * ⚠️ NEVER THROWS, and never blocks a page. An arrangement is a convenience: an
 * instance whose table has not been migrated yet, or a write that loses a race,
 * must fall back to the stock layout rather than take the front page down —
 * the same rule {@see ViewPreference} and {@see ColumnPreference} follow, and
 * the same one {@see OverviewDigest} follows for its two young tables.
 *
 * @package App\Services
 */
class HomeCardPreference
{
    /**
     * Every card the front page can draw, and the stack it starts in.
     *
     * ⚠️ THE ORDER HERE IS THE ANSWER FOR SOMEBODY WHO HAS ARRANGED NOTHING,
     * and the split is what the cards ARE: how it is going, what needs this
     * reader, what is on the boards, and the boards themselves.
     *
     * ⚠️ IT IS ALSO WHAT "Reset layout" MEANS. The Customise panel's reset
     * deletes the stored row rather than writing this out
     * ({@see forget()}), so a reader who resets today and a reader who has
     * never touched the page read the same screen — including after this
     * constant next changes.
     *
     * ⚠️ AND IT IS THE ALLOW-LIST. A stored name that is not in here is dropped
     * rather than drawn — which is what stops a posted string from reaching
     * `@include('app.partials.home-card-' . $name)` with anything of its own
     * choosing.
     */
    public const DEFAULT_LAYOUT = [
        [
            // ⚠️ THE PLANNER'S FRONT DOOR, AND IT LEADS EVEN BADGES BELOW IT.
            // Every other card on this page REPORTS on the reader's day — what
            // is already done, what is still owed. This is the one card that
            // CHANGES what they do next: a compressed timeline of today —
            // blocks, meetings, due-timed work — and one button to
            // /tasks/plan. A front page that only ever counts is read; a front
            // page with a door on it is opened. Phase 6 of
            // dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md,
            // "Surfaces → 2. Home".
            'today_plan',
            // ⚠️ HOW IT IS GOING, AND IT LED THE PAGE UNTIL TODAY_PLAN ARRIVED
            // ABOVE IT. A streak is the one OTHER card here that is not a
            // queue — what this reader has already closed, today's goal, the
            // rarest badges earned — and it sat last, under three stacks of
            // debt, where a card nobody scrolls to is a card nobody is
            // motivated by. It is also ONE short card against a stack of
            // four, and those two stacks share a column at three columns
            // wide: leading its own stack still means it sits above the queue
            // rather than beside a column of air.
            'badges',
        ],
        // ⚠️ WHAT NEEDS YOU, IN ONE STACK. An approval that has been asked for,
        // a task handed to you, a mention, and one of yours that something is
        // waiting behind — every one of them is a decision nobody else can
        // take, and this is the stack somebody opens the product to read. It was
        // two ("owed by you" above "pointed at you"), which was a distinction
        // the reader had to hold rather than one the page made for them; the
        // order inside it says the same thing without a gap. `assigned` leads
        // "pointed at you" because it is the newest work, and `blocked` closes
        // it because waiting on somebody else is the entry you act on last.
        ['approvals', 'assigned', 'mentions', 'blocked'],
        // ⚠️ WHAT IS ON THE BOARDS. Pages and files somebody has put somewhere
        // you can see. Nothing here is owed and nothing here is addressed to
        // you; it is the work's material, and it is read rather than acted on —
        // which is why it is the stack that joins the two above it as the
        // window narrows to two columns.
        ['notes', 'files'],
        // ⚠️ THE BOARDS THEMSELVES, AND NOTHING ELSE. Every space card lands
        // here — see defaults() — and this stack keeps a column of its own at
        // every width down to one, so a reader's boards read as a column of
        // boards rather than as the tail of somebody's queue. It is empty for
        // a reader who has taken every space card off, which is their own doing
        // and reads as such.
        [],
    ];

    /** How many stacks exist. Four; see the class comment. */
    public const STACKS = 4;

    /**
     * Cards the day sheet leaves off the page of a reader who has arranged nothing — and, because Reset deletes
     * the row, of one who has just reset. A saved row is honoured untouched: it already names every stock card.
     * They stay addable through Customise.
     */
    public const OFF_BY_DEFAULT = ['badges', 'notes', 'files'];

    /** How a hidden card is written in the stored string. */
    private const HIDDEN_MARK = '-';

    /** What separates one stack from the next in the stored string. */
    private const STACK_MARK = '|';

    /**
     * The cards to draw, per stack, plus the ones this reader has put away.
     *
     * ⚠️ THE DEFAULT DECIDES WHAT EXISTS; the stored row only decides the
     * order, the stack and the hiding. So a name that is no longer a card is
     * dropped rather than drawn as an empty box, and a card added to the page
     * this morning is appended to its home stack, VISIBLE, rather than silently
     * missing because it is not in a string written last week.
     *
     * @param int $adminId
     * @return array{stacks: array<int, array<int, array{card: string, hidden: bool}>>, hidden: array<int, string>}
     */
    public function layout(int $adminId, array $extra = []): array
    {
        return self::apply($this->stored($adminId), $extra);
    }

    /**
     * Remember one reader's arrangement.
     *
     * ⚠️ THE WHOLE ARRANGEMENT, EVERY TIME. A caller sends what it is drawing,
     * hidden cards included; there is no "hide this one" write, because a
     * partial update could not say where a card that is not mentioned belongs.
     *
     * @param int $adminId
     * @param array<int, array<int, string>> $stacks Card names per stack, in
     *        draw order. A name opening with `-` is hidden, which is what the
     *        browser posts.
     * @param array<int, string> $extra Card names outside DEFAULT_LAYOUT that
     *        this reader has — the space cards. See {@see defaults()}.
     * @return bool Whether an arrangement was actually stored.
     *
     * ⚠️ THE ANSWER IS NOT DECORATION. A caller that acts on this save — the
     * front page deletes a space card's ROW when the arrangement no longer
     * names it — must not act on a payload this method refused, or a POST of
     * two empty stacks would destroy every space card while recording nothing
     * about why. {@see MyTasksController::arrange()}.
     */
    public function remember(int $adminId, array $stacks, array $extra = []): bool
    {
        $stored = self::encode($stacks, $extra);

        if ($stored === '') {
            // An empty arrangement is not an arrangement. Writing one would
            // mean "this reader has chosen to see nothing", and the resolver
            // cannot tell that from "the browser posted junk".
            return false;
        }

        try {
            DB::table('home_preferences')->updateOrInsert(
                ['user_id' => $adminId],
                ['cards' => $stored, 'updated_at' => now()]
            );
        } catch (Throwable $e) {
            // A preference nobody could save is a preference nobody notices.
            // Losing the page over it would be the actual failure.
            return false;
        }

        return true;
    }

    /**
     * Throw one reader's arrangement away, back to the stock layout.
     *
     * ⚠️ THE ROW IS DELETED, NOT OVERWRITTEN WITH DEFAULT_LAYOUT. A row saying
     * exactly what the constant says is a row that stops agreeing with it the
     * next time the page gains a card or the split changes — the reader would
     * have pressed "Reset layout" and been pinned to the layout of the day they
     * pressed it. No row is the one state that tracks the default for ever.
     *
     * ⚠️ AND IT IS THE ONLY WAY BACK. Every other write here is the reader
     * moving one thing; this is them saying they would rather not have moved
     * any of it, which no sequence of drags can express — a card put away
     * leaves a mark that outlives its own restoration ({@see storedNames()}),
     * and that mark is exactly what a reset has to clear.
     *
     * ⚠️ NEVER THROWS, like everything else here. A reset that could not be
     * saved leaves the reader's own arrangement in place, which is the state
     * they were already reading.
     *
     * @param int $adminId
     * @return void
     */
    public function forget(int $adminId): void
    {
        try {
            $row = DB::table('home_preferences')->where('user_id', $adminId);
            if ($row->value('links') !== null) {
                $row->update(['cards' => '', 'updated_at' => now()]);
            } else {
                $row->delete();
            }
        } catch (Throwable $e) {
            // See the class comment: never at the cost of the page.
        }
    }

    /**
     * Every name in this reader's stored arrangement, `-` marks kept.
     *
     * ⚠️ THE MARKS ARE THE POINT, not the names. A space card is removed by
     * deleting its row, so the row can no longer say the reader ever had one —
     * and `-space1` sitting in this string is what stops the default card from
     * reappearing on the next load as though nothing had happened.
     * {@see HomeSpaceCards::forAdmin()} takes that as `$settled`.
     *
     * @param int $adminId
     * @return array<int, string>
     */
    public function storedNames(int $adminId): array
    {
        $names = [];

        foreach ($this->stored($adminId) as $stack) {
            foreach ($stack as $name) {
                $names[] = $name;
            }
        }

        return $names;
    }

    /**
     * Take the hidden mark off one card, leaving it where it is.
     *
     * ⚠️ IN PLACE, WHICH IS WHY THIS EXISTS AT ALL. Adding a board back could
     * have been "append it to a stack"; keeping the marked entry means the card
     * returns to the position the reader had put it in, and the fact that they
     * pointed it at a different board this time changes nothing about where it
     * belongs on the page.
     *
     * @param int $adminId
     * @param string $card
     * @param array<int, string> $extra Every card name outside DEFAULT_LAYOUT
     *        this reader has, the one being lifted included.
     * @return void
     */
    public function unhide(int $adminId, string $card, array $extra = []): void
    {
        $stacks = $this->stored($adminId);

        if ($stacks === []) {
            return;
        }

        $touched = false;

        foreach ($stacks as $index => $names) {
            foreach ($names as $at => $name) {
                if ($name === self::HIDDEN_MARK . $card) {
                    $stacks[$index][$at] = $card;
                    $touched = true;
                }
            }
        }

        if (!$touched) {
            return;
        }

        // ⚠️ EVERY SPACE NAME IS DECLARED, NOT JUST THE ONE BEING LIFTED, and
        // that is the whole reason `$extra` is a parameter. encode() drops any
        // name outside its allow-list, so declaring only `$card` silently
        // deleted the reader's OTHER space cards from the stored string — and
        // apply() then treated each of them as a card it had never seen and
        // moved it to the front of a stack. The caller's list is computed after
        // the new row was written, so it holds the lifted card too; the union
        // below is belt and braces for a caller that forgets.
        $declared = in_array($card, $extra, true) ? $extra : array_merge($extra, [$card]);

        try {
            DB::table('home_preferences')->updateOrInsert(
                ['user_id' => $adminId],
                ['cards' => self::encode($stacks, $declared), 'updated_at' => now()]
            );
        } catch (Throwable $e) {
            // The card is on the page either way; it is only its place at
            // stake, and losing the page over a position would be worse.
        }
    }

    /**
     * One stored arrangement, as the stacks it was written as.
     *
     * @param int $adminId
     * @return array<int, array<int, string>> Raw stored names, `-` marks kept.
     */
    private function stored(int $adminId): array
    {
        try {
            $row = DB::table('home_preferences')
                ->where('user_id', $adminId)
                ->value('cards');
        } catch (Throwable $e) {
            return [];
        }

        return self::split(is_string($row) ? $row : '');
    }

    /**
     * A stored arrangement laid over the cards that actually exist.
     *
     * Pure, and separated from the query above so it can be unit-tested with no
     * container and no database — which is where every rule in the docblock on
     * layout() is actually pinned.
     *
     * ⚠️ A HIDDEN CARD STAYS IN ITS STACK, marked, rather than being lifted out
     * into the `hidden` list alone. That list is what the bar at the foot
     * draws; the marked entry is the card's PLACE, and the view renders an
     * empty slot for it so that restoring puts it back where it was rather than
     * at the end of a stack. It is the same `{key, hidden}` shape
     * {@see ColumnPreference::apply()} returns, for the same reason.
     *
     * @param array<int, array<int, string>> $stored Raw stored names per stack.
     * @return array{stacks: array<int, array<int, array{card: string, hidden: bool}>>, hidden: array<int, string>}
     */
    public static function apply(array $stored, array $extra = []): array
    {
        $known = self::known($extra);
        $stacks = array_fill(0, self::STACKS, []);
        $hidden = [];
        $seen = [];

        // ⚠️ AN ARRANGEMENT NAMING FEWER STACKS THAN THE PAGE DRAWS IS RE-HOMED,
        // and this is the one place a stored choice is deliberately overruled.
        // Such a row was written when the page drew that many — its numbers say
        // where the reader wanted a card among the stacks that EXISTED, and
        // nothing at all about one that did not. Honouring it literally would
        // leave every reader who had ever arranged their page with two full
        // columns and a blank one, and no way to find out the third was there
        // but to press Arrange.
        //
        // ⚠️ ORDER AND HIDING SURVIVE IT. Cards are appended in the order the
        // string names them, so the relative order the reader chose holds
        // inside whichever stack they land in, and a `-` still marks the place
        // a put-away card comes back to.
        //
        // ⚠️ ONCE ONLY. The next drag posts all three stacks, and from then on
        // the row is as long as the page and this branch never fires again.
        $homes = count($stored) < self::STACKS ? self::homes($extra) : [];

        foreach ($stored as $index => $names) {
            // ⚠️ A STACK PAST THE LAST IS FOLDED INTO IT. The string can only
            // be written by this class today, but it is a text column somebody
            // could edit, and silently dropping a stack would lose cards
            // rather than misplace them.
            $target = min($index, self::STACKS - 1);

            foreach ($names as $name) {
                $isHidden = str_starts_with($name, self::HIDDEN_MARK);
                $key = $isHidden ? substr($name, 1) : $name;

                if (!isset($known[$key]) || isset($seen[$key])) {
                    continue;
                }

                $seen[$key] = true;
                $stacks[$homes[$key] ?? $target][] = ['card' => $key, 'hidden' => $isHidden];

                if ($isHidden) {
                    $hidden[] = $key;
                }
            }
        }

        // ⚠️ ANYTHING THE STORED STRING NEVER MENTIONED IS NEW, and new cards
        // arrive visible in their home stack. The alternative — treating an
        // absent name as hidden — means every card this product ever adds is
        // invisible to every reader who has arranged their page once.
        $off = $stored === [] ? self::OFF_BY_DEFAULT : [];

        foreach (self::defaults($extra) as $stackIndex => $names) {
            // ⚠️ COLLECTED, NOT APPENDED ONE BY ONE, because a new EXTRA card
            // goes to the FRONT of its stack and a new stock card to the back.
            // A reader who has arranged their page once has a stored string
            // holding every stock card, so appending is only ever seen by
            // somebody who has arranged nothing — while a space card is added
            // by a reader who has certainly arranged something, and appended it
            // landed under "Latest files" where nobody scrolls.
            $lead = [];

            foreach ($names as $name) {
                if (isset($seen[$name])) {
                    continue;
                }

                $seen[$name] = true;
                $entry = ['card' => $name, 'hidden' => in_array($name, $off, true)];

                if ($entry['hidden']) {
                    $hidden[] = $name;
                }

                if (in_array($name, $extra, true)) {
                    $lead[] = $entry;
                } else {
                    $stacks[$stackIndex][] = $entry;
                }
            }

            if ($lead !== []) {
                $stacks[$stackIndex] = array_merge($lead, $stacks[$stackIndex]);
            }
        }

        return ['stacks' => $stacks, 'hidden' => $hidden];
    }

    /**
     * The arrangement as one string, ready to store.
     *
     * ⚠️ UNKNOWN NAMES ARE DROPPED HERE TOO, not only on the way out. The
     * browser posts what it is drawing, and what it is drawing came from this
     * class — but a write is the one place a bad name would become permanent,
     * and a row full of junk is a row whose next read is all fallback.
     *
     * @param array<int, array<int, string>> $stacks
     * @return string
     */
    public static function encode(array $stacks, array $extra = []): string
    {
        $known = self::known($extra);
        $written = [];
        $seen = [];

        foreach (array_slice(array_values($stacks), 0, self::STACKS) as $names) {
            $keep = [];

            foreach ($names as $name) {
                $name = (string) $name;
                $isHidden = str_starts_with($name, self::HIDDEN_MARK);
                $key = $isHidden ? substr($name, 1) : $name;

                if (!isset($known[$key]) || isset($seen[$key])) {
                    continue;
                }

                $seen[$key] = true;
                $keep[] = ($isHidden ? self::HIDDEN_MARK : '') . $key;
            }

            $written[] = implode(',', $keep);
        }

        // Nothing survived: not an arrangement, and remember() refuses it.
        return trim(implode(self::STACK_MARK, $written), self::STACK_MARK) === ''
            ? ''
            : implode(self::STACK_MARK, $written);
    }

    /**
     * A stored string back into stacks of raw names.
     *
     * @param string $stored
     * @return array<int, array<int, string>>
     */
    public static function split(string $stored): array
    {
        if (trim($stored) === '') {
            return [];
        }

        return array_map(
            static fn (string $stack): array => array_values(array_filter(
                array_map('trim', explode(',', $stack)),
                static fn (string $name): bool => $name !== ''
            )),
            explode(self::STACK_MARK, $stored)
        );
    }

    /**
     * Which stack each card starts in, as a lookup.
     *
     * Built from {@see defaults()} rather than DEFAULT_LAYOUT, so a space card
     * is homed where that method puts it rather than being absent and left
     * wherever a short stored string had it.
     *
     * @param array<int, string> $extra
     * @return array<string, int>
     */
    private static function homes(array $extra): array
    {
        $homes = [];

        foreach (self::defaults($extra) as $index => $names) {
            foreach ($names as $name) {
                $homes[$name] = $index;
            }
        }

        return $homes;
    }

    /**
     * Every card name that exists, as a lookup.
     *
     * @param array<int, string> $extra
     * @return array<string, bool>
     */
    private static function known(array $extra = []): array
    {
        $known = [];

        foreach (self::defaults($extra) as $names) {
            foreach ($names as $name) {
                $known[$name] = true;
            }
        }

        return $known;
    }

    /**
     * The stock layout with this page's extra cards folded into it.
     *
     * ⚠️ THE EXTRAS ARE THE LAST STACK, and that stack holds nothing else. The
     * three before it are how this reader is going, what needs them and what is
     * on the boards; a board's own health is none of those, and it is the one
     * stack that keeps a column of its own at every width — so a reader's
     * boards read as a column of boards. They lead it rather than trail it for
     * the case where a stored string has put a stock card there: a card
     * appended under one is one nobody scrolls to, and a space card is meant to
     * be seen the first time somebody opens the page. A reader who disagrees
     * drags it, which is what this class is for.
     *
     * ⚠️ AND THEY ARE PART OF THE ALLOW-LIST, which is why they arrive as a
     * parameter rather than being read here. This class must stay pure — every
     * rule in it is pinned by unit tests that boot no container — so the caller
     * says what the extra names are and {@see HomeSpaceCards::names()} is what
     * decides.
     *
     * @param array<int, string> $extra
     * @return array<int, array<int, string>>
     */
    private static function defaults(array $extra): array
    {
        $layout = self::DEFAULT_LAYOUT;

        if ($extra === []) {
            return $layout;
        }

        $last = self::STACKS - 1;
        $layout[$last] = array_merge(array_values($extra), $layout[$last]);

        return $layout;
    }
}
