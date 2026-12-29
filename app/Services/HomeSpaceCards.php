<?php

namespace App\Services;

use App\Models\Space;
use App\Services\Ordering\RankOrder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Throwable;

/**
 * Which board each of one admin's "space overview" cards is about.
 *
 * The front page said a great deal about the reader — what is late for them,
 * what waits on them, what they have finished — and almost nothing about a
 * BOARD. "How is Gala doing, and who is carrying it" was a question you
 * answered by opening the board and counting.
 *
 * ⚠️ A SLOT, NOT A SPACE, IS THE CARD'S IDENTITY. The front page arranges cards
 * by name ({@see HomeCardPreference}), so the name has to survive the reader
 * re-pointing a card at a different board — `space1` stays `space1` and keeps
 * its place in the stack, where a name like `space:12` would be a card the
 * arrangement had never seen every time somebody changed the picker.
 *
 * ⚠️ THE DEFAULT CARDS EXIST BEFORE ANYBODY ASKS FOR THEM, and they are not
 * stored. A reader who has never touched this gets a card per board they have
 * PINNED, up to {@see LIMIT} of them, in rail order — a pin is already their
 * answer to "which boards do I live in", and asking it a second time on the
 * front page was a question they had answered. Somebody with no pins gets the
 * old default instead: slot 1, pointed at the first board they were added to.
 * The rows are written the first time they add or remove one; materialising
 * them on a page load would make a GET write, which is the thing this product
 * refuses everywhere else.
 *
 * ⚠️ A CARD IS SINGLE-USE, AND THE ROW GOES WITH IT. There is no picker: the
 * way to point a card at another board is to take it off and add the board you
 * wanted, so {@see drop()} DELETES the row rather than reserving the slot — a
 * reserved slot would leak, and four remove-and-add rounds would strand
 * somebody at the ceiling with one card on screen. What remembers the removal
 * is the marked name left in the stored arrangement, which is both the place
 * the next board comes back into and the answer to `$settled`.
 *
 * ⚠️ AND A CARD IS NOT ACCESS. Every read intersects with
 * {@see TaskAccessService::visibleSpaceIds()} AND drops what that method
 * deliberately keeps — archived boards and the personal one — so a board
 * somebody is removed from, or that gets archived, leaves their front page on
 * the next load and the row behind it grants nothing. That row is not deleted
 * by the change: a membership change writing to somebody else's preferences is
 * a worse rule than a row that draws nothing.
 *
 * ⚠️ NOTHING HERE MAY TAKE THE PAGE DOWN. An instance between a deploy and its
 * migrate has no `task_home_space_cards`, and a front page that 500s over a
 * card is worse than one drawn without it.
 *
 * @package App\Services
 */
class HomeSpaceCards
{
    /**
     * How many space cards one admin may keep.
     *
     * ⚠️ AND IT IS THE ALLOW-LIST, not merely a cap. The card names this
     * produces reach `@include('app.partials.home-card-' . $name)` through
     * HomeCardPreference, so the set of legal names has to be small, fixed and
     * derivable without asking the database anything.
     *
     * ⚠️ THREE, AND IT WAS FOUR. These cards are the whole of the front page's
     * last stack now — one column of boards, at every width down to one — and
     * four of them made that column taller than the three beside it put
     * together, so the page ended in a run of counts nobody had scrolled for.
     * Three is what fits beside the queue.
     *
     * ⚠️ LOWERING IT DROPS A CARD SOMEBODY HAD. A row in slot 4 is read back by
     * {@see stored()} and refused, and `space4` no longer resolves in
     * {@see slotOf()} — so the card stops drawing and its name stops being
     * declared to HomeCardPreference, which drops it from the arrangement on
     * the next save. That is the intended cost and the reason it is stated
     * here: the row survives, so raising this again brings the card back.
     */
    public const LIMIT = 3;

    /** What a card's name looks like: this, then the slot. */
    private const PREFIX = 'space';

    /**
     * Per-request memo of the stored rows, keyed by admin id.
     *
     * ⚠️ ONE PAGE LOAD ASKED FOR THESE FIVE TIMES. forAdmin() is re-entered by
     * freeSlot() and twice more by addable(), and each pass ran a SELECT plus a
     * `Schema::hasTable()` probe — an information_schema query on MySQL. The
     * memo is per instance and the service is resolved once per request, so it
     * cannot outlive the writes below, which clear it.
     *
     * @var array<int, array<int, int>>
     */
    private array $storedCache = [];

    /**
     * @param TaskAccessService $access
     */
    public function __construct(private readonly TaskAccessService $access)
    {
    }

    /**
     * What one slot is called on the front page.
     *
     * @param int $slot
     * @return string
     */
    public static function nameFor(int $slot): string
    {
        return self::PREFIX . $slot;
    }

    /**
     * The card names for a set of slots, for {@see HomeCardPreference}.
     *
     * ⚠️ ONLY THE SLOTS IN USE, not all four. These names are the arrangement's
     * allow-list AND the list of cards that exist, and a name in the second is
     * a card the page draws — so handing over four would put three empty boxes
     * on the page of somebody who added one.
     *
     * ⚠️ A SLOT LEAVES THIS LIST BY LOSING ITS BOARD OR BY BEING TAKEN OFF THE
     * PAGE, and both delete the card. What keeps its PLACE is the marked name
     * in the arrangement, not this list — so the caller declares those names
     * alongside these, or the mark is dropped on the next save and the default
     * card comes back as though the removal never happened.
     * {@see MyTasksController::spaceCardNames()}.
     *
     * @param array<int, int> $cards Slot => space id, from {@see forAdmin()}.
     * @return array<int, string>
     */
    public static function namesFor(array $cards): array
    {
        return array_map(
            static fn (int $slot): string => self::nameFor($slot),
            array_keys($cards)
        );
    }

    /**
     * The slot a card name is about, or null if it is not one of these cards.
     *
     * Pure, and static, because the VIEW asks it: the front page includes cards
     * by name and has to know which of them are space cards before it can hand
     * one its slot.
     *
     * @param string $card
     * @return int|null 1..LIMIT, never anything else.
     */
    public static function slotOf(string $card): ?int
    {
        if (!str_starts_with($card, self::PREFIX)) {
            return null;
        }

        $slot = substr($card, strlen(self::PREFIX));

        // ⚠️ ctype_digit BEFORE THE CAST. `(int) '1abc'` is 1, so a cast alone
        // would accept a name this class never wrote and hand it back as a
        // legitimate slot.
        if (!ctype_digit($slot)) {
            return null;
        }

        $slot = (int) $slot;

        return $slot >= 1 && $slot <= self::LIMIT ? $slot : null;
    }

    /**
     * This admin's cards: slot => space id, in slot order.
     *
     * ⚠️ THE IMPLICIT FIRST CARD IS ADDED HERE and nowhere else, so that every
     * caller — the page, the picker, the arrangement — agrees about what exists
     * without any of them writing a row to find out.
     *
     * @param int $adminId
     * @param bool $settled Whether this reader has already had their say about
     *        space cards — {@see HomeCardPreference} knows, because removing one
     *        leaves its name marked in the stored arrangement. With no rows and
     *        no such mark the reader has never met these cards, and gets the
     *        default ones ({@see defaultCards()}); with the mark, an absent card
     *        is a decision.
     * @return array<int, int> Keyed by slot. Empty when this reader can see no
     *         board at all — the state the card explains — or when they have
     *         taken every one of theirs away.
     */
    public function forAdmin(int $adminId, bool $settled = false): array
    {
        $live = $this->liveSpaceIds($adminId);

        if ($live === []) {
            return [];
        }

        $allowed = array_flip($live);
        $cards = [];

        foreach ($this->stored($adminId) as $slot => $spaceId) {
            // A board they have lost. The row stays; the card does not draw.
            if (isset($allowed[$spaceId])) {
                $cards[$slot] = $spaceId;
            }
        }

        if ($cards !== []) {
            ksort($cards);

            return $cards;
        }

        // ⚠️ THE DEFAULT CARDS COME BACK UNLESS THEY SAID OTHERWISE, and that
        // distinction is the whole reason `$settled` exists. Without it,
        // removing a card that was never asked for would put it straight back
        // on the next load — the one bug this feature can have that looks like
        // the page ignoring the reader. What stops the OTHER default cards
        // going with it is drop(), which writes the survivors down.
        if ($settled) {
            return [];
        }

        return $this->defaultCards($adminId, $live);
    }

    /**
     * What a reader who has never touched this reads: their pinned boards.
     *
     * ⚠️ PINNED FIRST, BECAUSE A PIN IS ALREADY THE ANSWER. The default card
     * pointed at the board somebody was added to FIRST, which for anybody who
     * has been here a year is a board they no longer open — and the same reader
     * has usually already said which boards they live in, by pinning them to
     * the rail. Reading that instead of asking again is the whole of this
     * method: the page opens on the boards they chose, and the Customise panel
     * is where they disagree.
     *
     * ⚠️ AND IT IS NOT A SECOND KIND OF PIN. Nothing is written here — these
     * cards are computed on every load until the reader adds or removes one,
     * exactly as the single default card was — so unpinning a board takes its
     * card off the front page too, which is the behaviour a reader who has
     * never opened Customise would predict.
     *
     * ⚠️ THE FALLBACK IS THE OLD DEFAULT, not an empty page. Somebody with no
     * pins at all — which is everybody on their first day — still gets one card
     * pointed at the board they were added to first, because a front page whose
     * last column is empty says nothing about what this feature is for.
     *
     * @param int $adminId
     * @param array<int, int> $live From {@see liveSpaceIds()} — already
     *        narrowed to the boards a card may be about.
     * @return array<int, int> Keyed by slot, from 1.
     */
    private function defaultCards(int $adminId, array $live): array
    {
        $chosen = $this->pinnedSpaceIds($adminId, $live);

        if ($chosen === []) {
            $first = $this->firstSpaceFor($adminId, $live);

            if ($first === null) {
                return [];
            }

            $chosen = [$first];
        }

        $cards = [];
        $slot = 1;

        foreach (array_slice($chosen, 0, self::LIMIT) as $spaceId) {
            $cards[$slot++] = $spaceId;
        }

        return $cards;
    }

    /**
     * This reader's pinned boards, in rail order, narrowed to what a card may
     * be about.
     *
     * ⚠️ THE PIN TABLE IS READ HERE RATHER THAN {@see TaskSpacePins::forRail()}
     * BEING CALLED. That method answers with names, icons and colours — a
     * second query over `task_spaces` — and this needs ids alone, on a path
     * that runs several times per page load. What it does NOT skip is the
     * access check: `$live` is already `visibleSpaceIds()` narrowed to
     * unarchived, non-personal boards, so intersecting with it is the same
     * bound forRail() applies, in the same order.
     *
     * ⚠️ AND IT DEGRADES LIKE EVERYTHING ELSE HERE. An instance whose pins
     * table has not been migrated yet gets no pins and therefore the old
     * default card, rather than a front page that will not draw.
     *
     * @param int $adminId
     * @param array<int, int> $live From {@see liveSpaceIds()}.
     * @return array<int, int>
     */
    private function pinnedSpaceIds(int $adminId, array $live): array
    {
        if ($live === []) {
            return [];
        }

        try {
            if (!Schema::hasTable('space_pins')) {
                return [];
            }

            // access-checked: intersected with $live below, which is
            // TaskAccessService::visibleSpaceIds() narrowed by liveSpaceIds().
            //
            // ⚠️ THE SAME ORDER {@see TaskSpacePins::forRail()} READS, and it
            // has to stay the same order: the front page's cards and the rail
            // beside them are the same list of pins, so a rank read here and a
            // position read there would draw one board first in one place and
            // another first in the other. Phase 3 stage 4 — see
            // {@see \App\Services\Ordering\RankOrder}.
            $pinned = RankOrder::of()->by(
                DB::table('space_pins')->where('user_id', $adminId),
                'space_pins',
                RankOrder::COLUMN,
                'id'
            )
                ->pluck('space_id')
                ->map(static fn ($id): int => (int) $id)
                ->all();
        } catch (Throwable $e) {
            return [];
        }

        // ⚠️ THE READER'S ORDER, NOT THE DATABASE'S — array_intersect keeps the
        // order of its FIRST argument, which is the rail's. Reversing the
        // arguments would hand back the boards in whatever order the access
        // service happened to list them, so the first card would point
        // somewhere different from the first pin.
        return array_values(array_intersect($pinned, $live));
    }

    /**
     * The boards a card of this reader's may point at.
     *
     * ⚠️ `visibleSpaceIds()` IS NOT THE WHOLE ANSWER, and its own docblock says
     * so: "Every space the given admin may read, archived ones included". Every
     * other consumer in the product filters — the rail
     * ({@see TaskSpacePins::forRail()}), the boards strip
     * ({@see OverviewDigest::spaces()}) — and this one did not, so a board that
     * was archived kept drawing a card on the front page after vanishing from
     * both of those. The personal board goes for the reason the strip excludes
     * it: it is not somewhere work lives in the sense this card means.
     *
     * @param int $adminId
     * @return array<int, int>
     */
    private function liveSpaceIds(int $adminId): array
    {
        $visible = $this->access->visibleSpaceIds($adminId);

        if ($visible === []) {
            return [];
        }

        // ⚠️ NOT MEMOISED, DELIBERATELY. Two things change what belongs in this
        // list and neither is a write this class makes: access, which
        // `TaskAccessService::flush()` exists to signal, and a board being
        // ARCHIVED, which changes no access at all. A memo keyed on the admin
        // went stale on the first; one keyed on the visible ids went stale on
        // the second. What is saved is one indexed SELECT over at most a
        // handful of ids, which is not worth a cache that can be wrong.
        try {
            // access-checked: bounded by TaskAccessService::visibleSpaceIds(),
            // and narrowed here to what a card may actually be about.
            return Space::query()
                ->whereIn('id', $visible)
                ->whereNull('archived_at')
                ->whereNull('personal_user_id')
                ->pluck('id')
                ->map(static fn ($id): int => (int) $id)
                ->all();
        } catch (Throwable $e) {
            // The column arrived after `task_spaces` did. An empty answer draws
            // no card, which beats taking the front page down.
            return [];
        }
    }

    /**
     * The lowest slot with no card in it, or null when all four are taken.
     *
     * ⚠️ THE IMPLICIT CARD COUNTS AS A CARD. Reading the rows alone would hand
     * back slot 1 to somebody whose slot 1 is the default card — and the row
     * written there would replace the board they were reading rather than add
     * the one they asked for. "Add" must never take something away.
     *
     * @param int $adminId
     * @param bool $settled See {@see forAdmin()}.
     * @return int|null
     */
    public function freeSlot(int $adminId, bool $settled = false): ?int
    {
        // ⚠️ THE ROWS AND THE CARDS, NOT EITHER ALONE. A slot whose row names a
        // board the reader has lost draws nothing, so it is absent from
        // forAdmin() — and handing it back as free meant the next add()
        // OVERWROTE it. Counting the rows as well means "add" can only ever
        // put something down.
        $onPage = $this->forAdmin($adminId, $settled);
        $stored = $this->stored($adminId);

        for ($slot = 1; $slot <= self::LIMIT; $slot++) {
            if (!isset($onPage[$slot]) && !isset($stored[$slot])) {
                return $slot;
            }
        }

        return null;
    }

    /**
     * Take one slot's card away.
     *
     * ⚠️ THE ROW IS DELETED, NOT MARKED. A space card is single-use — the way
     * to point one at another board is to take it away and add the board you
     * wanted — so a slot that stayed reserved would leak: four remove-and-add
     * rounds and the reader is at the ceiling with one card on screen.
     *
     * ⚠️ WHAT REMEMBERS THE REMOVAL IS THE ARRANGEMENT, not this table. The
     * name stays in the stored string marked hidden, which is both the card's
     * PLACE for when a board is put back in it and the answer to "has this
     * reader had their say" — see `$settled` on {@see forAdmin()}.
     *
     * ⚠️ THE CARDS THAT STAY ARE WRITTEN DOWN FIRST, and that is not an
     * optimisation. The default cards have no rows — they are computed from the
     * pins on every load ({@see defaultCards()}) — and taking ONE of them off
     * leaves a `-spaceN` mark that makes `$settled` true for ALL of them, so
     * without this the reader pressed ✕ on one board's card and watched all
     * three disappear. Writing the survivors down turns the computed set into a
     * stored one, which is what the mark is then read against.
     *
     * @param int $adminId
     * @param int $slot
     * @param array<int, int> $onPage Slot => space id, the cards being drawn
     *        when this removal was asked for — from {@see forAdmin()}. Empty is
     *        safe and means "nothing to keep", which is what a caller with one
     *        card is saying.
     * @return void
     */
    public function drop(int $adminId, int $slot, array $onPage = []): void
    {
        // The slot becomes a card name that reaches a Blade include, and this
        // method deletes by it. Every caller happens to pass a slot read back
        // out of forAdmin(), which is bounded — but a delete is the one place
        // where "happens to" is not a guarantee worth relying on.
        if ($slot < 1 || $slot > self::LIMIT) {
            return;
        }

        // ⚠️ INCLUDING THE ONE BEING DROPPED, which reads wrong and is right:
        // the delete below removes it again, and singling it out would mean
        // this loop and that delete could disagree about which slot is which.
        // Two removals in one save then work by the same rule — the second
        // deletes a row the first wrote.
        $this->materialise($adminId, $onPage);

        try {
            DB::table('home_space_cards')
                ->where('user_id', $adminId)
                ->where('slot', $slot)
                ->delete();
        } catch (Throwable $e) {
            // See the class comment: never at the cost of the page.
        }

        unset($this->storedCache[$adminId]);
    }

    /**
     * Put one board on the page, in the lowest slot with nothing in it.
     *
     * ⚠️ THE SLOT IS THE SERVICE'S CHOICE AND THE BOARD IS THE READER'S, which
     * is the whole shape of this control now. There is no picker on the card
     * any more: pointing a card somewhere else is removing it and adding the
     * board you wanted, and that is cheap because the slot it comes back into
     * is the one it left — {@see drop()} deletes the row and the arrangement
     * keeps the place.
     *
     * ⚠️ AND IT IS A READ OF A BOARD, so it is checked as one. A row naming a
     * board somebody cannot see would never draw — but it is a record that they
     * named an id, and inventing ids is the cheapest thing there is.
     *
     * @param int $adminId
     * @param int $spaceId
     * @param bool $settled See {@see forAdmin()}.
     * @return int|null The slot taken, or null when the board was refused,
     *         is already on the page, or there is no room for another card.
     */
    public function add(int $adminId, int $spaceId, bool $settled = false): ?int
    {
        // access-checked: canView() is the product's own answer to "may this
        // admin see this board", and a card is a read of one.
        if (!$this->access->canView($spaceId, $adminId)) {
            return null;
        }

        $onPage = $this->forAdmin($adminId, $settled);

        // The same board twice would be the same answer twice, which is not
        // what "add" promised.
        if (in_array($spaceId, $onPage, true)) {
            return null;
        }

        $slot = $this->freeSlot($adminId, $settled);

        if ($slot === null) {
            return null;
        }

        // ⚠️ EVERY VISIBLE CARD WITHOUT A ROW IS WRITTEN DOWN FIRST. See
        // materialise() for why, and why the test is per slot.
        $this->materialise($adminId, $onPage);

        return $this->write($adminId, $slot, $spaceId) ? $slot : null;
    }

    /**
     * Give every card on the page a row, if it has not got one already.
     *
     * ⚠️ THE TEST IS PER SLOT, NOT "are there no rows at all". A default card
     * is computed from the reader's pins whenever the STORED rows hold nothing
     * they can see — so a single row for a board they have lost is enough to
     * pass a whole-table check, and the default cards would then vanish the
     * moment the next row landed. The reader would press "add" and watch the
     * cards they were already reading disappear.
     *
     * @param int $adminId
     * @param array<int, int> $onPage Slot => space id, from {@see forAdmin()}.
     * @return void
     */
    private function materialise(int $adminId, array $onPage): void
    {
        if ($onPage === []) {
            return;
        }

        $stored = $this->stored($adminId);

        foreach ($onPage as $slot => $spaceId) {
            if (!isset($stored[$slot])) {
                $this->write($adminId, $slot, $spaceId);
            }
        }
    }

    /**
     * Take every one of this reader's space cards away.
     *
     * ⚠️ FOR THE RESET, AND NOTHING ELSE. "Reset layout" puts the front page
     * back to what somebody who has never touched it reads, and these rows are
     * half of what makes a page not that: the arrangement's stored string is
     * the other half, and {@see HomeCardPreference::forget()} clears it. Delete
     * one without the other and the reader gets the default arrangement holding
     * the boards they had chosen, or their arrangement holding the default
     * boards — neither of which is the page the button promised.
     *
     * ⚠️ ROWS, NOT CARDS. What comes back afterwards is computed from the pins
     * again, so a reader who resets reads the boards they have pinned today
     * rather than the ones they carded a year ago.
     *
     * @param int $adminId
     * @return void
     */
    public function forget(int $adminId): void
    {
        try {
            DB::table('home_space_cards')->where('user_id', $adminId)->delete();
        } catch (Throwable $e) {
            // See the class comment: never at the cost of the page.
        }

        unset($this->storedCache[$adminId]);
    }

    /**
     * The boards this reader could still put a card on.
     *
     * ⚠️ WHAT IS ALREADY ON THE PAGE IS NOT OFFERED, and neither is anything at
     * all once the ceiling is reached. The list IS the control — it is what the
     * Customise panel draws — so an entry in it that could only be refused
     * would be a button whose whole job is to disappoint.
     *
     * @param int $adminId
     * @param bool $settled See {@see forAdmin()}.
     * @return array<int, array{id: int, name: string}> In the order the strip
     *         of boards uses: most recently touched first.
     */
    public function addable(int $adminId, bool $settled = false): array
    {
        if ($this->freeSlot($adminId, $settled) === null) {
            return [];
        }

        // Rows count as taken here too, for the reason freeSlot() states: a
        // board whose slot still has a row cannot be added into that slot.
        $taken = array_flip($this->forAdmin($adminId, $settled))
            + array_flip($this->stored($adminId));

        try {
            $live = $this->liveSpaceIds($adminId);

            if ($live === []) {
                return [];
            }

            // access-checked: $live is visibleSpaceIds() narrowed to the boards
            // a card may be about. See liveSpaceIds().
            return Space::query()
                ->whereIn('id', $live)
                ->orderByDesc('updated_at')
                ->orderBy('name')
                ->get(['id', 'name'])
                ->reject(static fn (Space $space): bool => isset($taken[(int) $space->id]))
                ->map(static fn (Space $space): array => [
                    'id' => (int) $space->id,
                    'name' => (string) $space->name,
                ])
                ->values()
                ->all();
        } catch (Throwable $e) {
            return [];
        }
    }

    /**
     * The board this reader was added to first.
     *
     * ⚠️ MEMBERSHIP ORDER, NOT RECENCY. "The first space they're added to" is
     * what the card defaults to, and a board somebody joined in January is that
     * whatever was touched this morning. The personal board is excluded for the
     * same reason the strip excludes it: it is not somewhere work lives in the
     * sense this card means.
     *
     * @param int $adminId
     * @param array<int, int> $live From {@see liveSpaceIds()} — already
     *        narrowed to the boards a card may be about.
     * @return int|null
     */
    private function firstSpaceFor(int $adminId, array $live): ?int
    {
        $ordered = $this->orderedSpaceIds($adminId, $live);

        return $ordered[0] ?? null;
    }

    /**
     * Every board this reader may see, oldest membership first.
     *
     * ⚠️ THE FALLBACK IS NOT DECORATION. A superadmin sees every board through
     * `visibleSpaceIds()` without being a member of any, so the membership join
     * answers with nothing for exactly the people who have the most boards —
     * and a card that drew nothing for them would look broken rather than
     * empty.
     *
     * @param int $adminId
     * @param array<int, int> $live From {@see liveSpaceIds()}.
     * @return array<int, int>
     */
    private function orderedSpaceIds(int $adminId, array $live): array
    {
        if ($live === []) {
            return [];
        }

        try {
            // access-checked: bounded by $live, which is
            // TaskAccessService::visibleSpaceIds() narrowed by liveSpaceIds().
            $rows = DB::table('space_members')
                ->where('user_id', $adminId)
                ->whereIn('space_id', $live)
                ->orderBy('id')
                ->pluck('space_id')
                ->map(static fn ($id): int => (int) $id)
                ->all();
        } catch (Throwable $e) {
            $rows = [];
        }

        if ($rows !== []) {
            return $rows;
        }

        // The superadmin's path: no membership row to read, so fall back to the
        // narrowed list in id order. See the docblock.
        sort($live);

        return $live;
    }

    /**
     * What this admin has actually stored: slot => space id.
     *
     * @param int $adminId
     * @return array<int, int>
     */
    private function stored(int $adminId): array
    {
        if (isset($this->storedCache[$adminId])) {
            return $this->storedCache[$adminId];
        }

        try {
            if (!Schema::hasTable('home_space_cards')) {
                return $this->storedCache[$adminId] = [];
            }

            $rows = DB::table('home_space_cards')
                ->where('user_id', $adminId)
                ->orderBy('slot')
                ->get(['slot', 'space_id']);
        } catch (Throwable $e) {
            return $this->storedCache[$adminId] = [];
        }

        $cards = [];

        foreach ($rows as $row) {
            $slot = (int) $row->slot;

            // A slot outside the range is a row from a version of this class
            // that allowed more of them, or a hand-edit. Dropping it is right:
            // the name it would produce is not one the page can include.
            if ($slot >= 1 && $slot <= self::LIMIT) {
                $cards[$slot] = (int) $row->space_id;
            }
        }

        return $this->storedCache[$adminId] = $cards;
    }

    /**
     * One row, written or replaced.
     *
     * @param int $adminId
     * @param int $slot
     * @param int $spaceId
     * @return bool
     */
    private function write(int $adminId, int $slot, int $spaceId): bool
    {
        $where = ['user_id' => $adminId, 'slot' => $slot];

        // ⚠️ INSERT FIRST, UPDATE ON REFUSAL, rather than exists()-then-insert.
        // The check-then-act form has a window: two adds racing — a double
        // press, or two tabs — both saw no row, both inserted, and the loser
        // hit `uniq_task_home_space_card`. That exception was swallowed and the
        // endpoint answered "that space is no longer available to you", which
        // is not what happened. `insertOrIgnore` lets the database settle it.
        //
        // ⚠️ AND NOT updateOrInsert(). Its second argument is written on BOTH
        // paths, so a `created_at` in there would be reset every time somebody
        // re-pointed a card — the column would record the last change rather
        // than when the card was made.
        try {
            $inserted = DB::table('home_space_cards')->insertOrIgnore($where + [
                'space_id' => $spaceId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            if ($inserted === 0) {
                DB::table('home_space_cards')
                    ->where($where)
                    ->update(['space_id' => $spaceId, 'updated_at' => now()]);
            }
        } catch (Throwable $e) {
            // See the class comment: a preference nobody could save is not
            // worth the page.
            return false;
        }

        unset($this->storedCache[$adminId]);

        return true;
    }
}
