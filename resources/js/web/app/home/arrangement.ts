/**
 * The front page's arrangement: which cards are in which stack, in what
 * order, and which are put away.
 *
 * `home-arrange.js:76`'s `arrangement()` and `:124`'s `titleOf()`, ported —
 * the rules, not the reads (§9.1 of the props contract). Blade kept the
 * order in the DOM because the server re-rendered the page whole on every
 * refresh and a copy in a variable was one more thing to put back; React
 * keeps it in state, so the same three entry kinds have to survive the round
 * trip through this file instead.
 *
 * ⚠️ THREE KINDS OF ENTRY AND THEY ARE NOT INTERCHANGEABLE — `HomeScreen::
 * layout()`'s own list:
 *
 * - `card`  — drawn, written back as its bare name.
 * - `slot`  — PUT AWAY, written back with a leading `-`.
 * - `place` — a card that had nothing to say today (approvals is the only one
 *   allowed to decline), written back WITHOUT the `-`.
 *
 * ⚠️ A `place` MUST NOT BECOME A `-name`. The arrangement is read back from
 * what is on the page, so a card absent from every save is one
 * `HomeCardPreference::apply()` treats as NEW and appends to the front of the
 * first stack. A reader who had positioned approvals would lose that the
 * first time they had none waiting, which is most days — and marking it `-`
 * instead would put it away for good.
 *
 * ⚠️ AND `place` IS THE SERVER'S ANSWER, NOT THIS FILE'S. It is derived in
 * `HomeScreen::layout()` because a React card handed an empty list has no way
 * to know whether it is the one card allowed to decline — which is why
 * `layout` is in every `only:` list that can empty a card.
 */
// ⚠️ `namesOf`/`hideCard`/`restoreCard` LIVE IN `@piju/ui/components/app/home/arrangement`
// — pure rules with no DOM in them, portable to any host, so the desktop's Customise
// reuses them rather than porting them a second time. Re-exported here so the web
// screen keeps importing them from one place.
export { namesOf, hideCard, restoreCard } from '@piju/ui/components/app/home/arrangement';
