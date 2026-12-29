/**
 * The front page's arrangement: which cards are in which stack, in what
 * order, and which are put away — the pure rules, portable to any host.
 *
 * `home-arrange.js:76`'s `arrangement()`, ported (§9.1 of the props
 * contract). The web's own `resources/js/web/app/home/arrangement.ts`
 * re-exports these; its DOM readers (`readArrangement`, `titleOf`, …) stay
 * there, since this file may hold nothing that touches the DOM.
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
 *
 * ⚠️ TIER A.
 */

import type { HomeStackEntry } from '../HomeView';

/**
 * The arrangement as `/preferences/home` wants it: stacks of names, a leading
 * `-` on the ones put away.
 */
export function namesOf(stacks: readonly (readonly HomeStackEntry[])[]): string[][] {
  return stacks.map((stack) => stack.map((entry) => (entry.kind === 'slot' ? `-${entry.card}` : entry.card)));
}

/**
 * Take one card off the page.
 *
 * ⚠️ IN PLACE, NOT REMOVED. The entry becomes a `slot` where it stands, and
 * that marker is the whole reason restoring puts a card back WHERE IT WAS:
 * drop it from the list instead and every hidden card comes back at the front
 * of a stack the moment anything else moves.
 */
export function hideCard(stacks: readonly (readonly HomeStackEntry[])[], name: string): HomeStackEntry[][] {
  return stacks.map((stack) => stack.map((entry) => (entry.card === name && entry.kind !== 'slot' ? { kind: 'slot', card: name } : entry)));
}

/**
 * Put one card back, at the position its marker was holding.
 *
 * ⚠️ IT COMES BACK AS A `card`, NEVER AS A `place`. Whether it has anything
 * to say today is the server's answer and arrives with the next `layout` —
 * which the caller asks for in the same breath, because the addable list
 * changes server-side too.
 */
export function restoreCard(stacks: readonly (readonly HomeStackEntry[])[], name: string): HomeStackEntry[][] {
  return stacks.map((stack) => stack.map((entry) => (entry.card === name && entry.kind === 'slot' ? { kind: 'card', card: name } : entry)));
}
