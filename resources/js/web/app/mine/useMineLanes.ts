/**
 * Putting a board column away, bringing it back, and stepping one past its
 * nearest visible neighbour — the Tier B port of `board-lanes.js` (362
 * lines) for `/mine`'s board (stage 3, batch C — the column chrome).
 *
 * ⚠️ "LANE", NOT "COLUMN", THROUGHOUT — `board-lanes.js`'s own opening
 * words, kept: this product already has `list-columns.js` (the list's own
 * table columns) and `board-columns.js` (the board's own drag reorder), and
 * `App\Services\HiddenLanes` insists on the same word server-side. A hook
 * called `useMineColumns` already exists for stage 2's list and means
 * something else entirely.
 *
 * ⚠️ IT IS THIS READER'S OWN VIEW AND NOBODY ELSE'S BOARD. There is no
 * permission test in here beyond `canView` (implicit: this hook is only ever
 * mounted on a page the reader can see at all) — `board-lanes.js`'s own
 * docblock: "a column out of sight protects nothing… the board it was hidden
 * on is unchanged for everybody else." `PreferenceController::boardLanes`
 * agrees server-side (`HiddenLanes.php:31-34`).
 *
 * ⚠️ THE EMPTY STRING IS A REAL LANE KEY, throughout this file. `''` is the
 * unsectioned bucket's `hideKey` and its own entry in `hiddenLanes`/`lanes`.
 * Every comparison below is `===`/`.includes()`/`Array.prototype.filter`
 * equality — never a truthiness test — because a truthiness filter anywhere
 * on this path makes "No section" the one column nobody can put away
 * (`HiddenLanes.php:282-285`, `board-lanes.js:40-46`).
 *
 * ⚠️ EVERY WRITE IS WHOLE-STATE — the complete list of put-away keys for
 * ONE grouping, every time, never a single toggle
 * (`PreferenceController.php:305-307`, `HiddenLanes.php:122-127`). A column
 * that is put away STAYS MOUNTED on screen (Batch A's job, `.is-put-away`);
 * this hook only tracks which keys that class belongs on.
 *
 * ⚠️ FIRE AND FORGET, on the hide/show write — `board-lanes.js:139-141`'s
 * own words: "the board on screen is already right." No rollback, no flash,
 * on either success or failure — the reader has already seen the column
 * leave or return, and a preference that failed to save is at worst a
 * column that comes back on the next load.
 *
 * ⚠️ CALLER SUPPLIES `lanes` FRESH EVERY RENDER; THIS HOOK KEEPS NO CANONICAL
 * ORDER OF ITS OWN, ONLY AN OPTIMISTIC OVERRIDE OF ONE. `board-lanes.js`
 * reads the board's own DOM for both the away-keys list and the move
 * arithmetic (`lanes()`, `board.querySelectorAll(...)`). There is no DOM
 * here to read the STANDING order from, so which columns exist and in what
 * order belongs to whoever assembles the board (`BoardHost.tsx`, batch B,
 * from `sections`/`byArea`/`laneOrder`) — handed to every function below as
 * `options.lanes`, read fresh, never copied. What THIS hook adds is
 * `orderLanes()`: a pending rearrangement from a just-pressed Move,
 * mirroring `useMineSections.ts`'s own `order`/`orderGroups()` pattern for
 * the identical reason — the move already happened on screen and the wire's
 * own `sections`/`byArea` order will not catch up until the next redraw.
 *
 * ⚠️ MOVE LEFT/RIGHT CALL `columnDrag.ts`'s OWN `saveMineColumnOrderFor()`
 * — NOT `saveMineColumnOrder()`, AND THE DIFFERENCE IS N3's FIX. `onMoveLeft`/
 * `onMoveRight` compute the new order and hold it as PENDING STATE (below);
 * the caller is expected to run it through `orderLanes()` when composing
 * which columns to render (exactly as `BoardHost.tsx` is already expected to
 * do for `useMineSections().orderGroups()` on the list side), which puts the
 * moved column in its new DOM position on the SAME commit. THIS FILE'S OWN
 * FIRST DRAFT then threw that computed order away and asked
 * `saveMineColumnOrder(board, spaceId)` — the drag engine's own caller,
 * which RE-READS `#tasks-board`'s `data-section-id`s off the live DOM
 * (`mineColumnOrderOf()`) — to re-derive the same thing, on the theory that
 * the commit above had already painted it there. It measured wrong: at the
 * INSTANT this hook's own `useEffect` runs (React guarantees after paint,
 * not after anything else), a button press has touched no DOM at all beyond
 * whatever React itself just committed, and in the fixture that caught this
 * the read came back `[]` — `ReorderSectionsRequest` is `['required',
 * 'array']`, and Laravel refuses an empty array as a 422 the reader did
 * nothing to cause. `saveMineColumnOrderFor(hideKeys, spaceId)` is
 * `columnDrag.ts`'s OWN fix for exactly this caller: it takes the order this
 * hook ALREADY computed and posts it directly, never touching the DOM.
 * `board-lanes.js:349-352`'s own words still hold ("THE WHOLE ORDER, THROUGH
 * board-columns.js's OWN SAVER… this file must not post its own idea of the
 * arrangement") — this hook computes WHICH order to ask for, never the
 * request itself; only the SOURCE of the id list changed.
 *
 * ⚠️ AND THAT MEANS A REFUSED MOVE IS FLASHED AND ROLLED BACK — a widening
 * over vanilla's own button path, which `columnDrag.ts`'s own docblock
 * confesses to on purpose: "a caller that is NOT [the drag engine] (a button
 * press) can catch it and flash". Grepped, vanilla's own
 * `window.TasksBoardColumns.nudge(...)` call (`board-lanes.js:357-360`) is a
 * bare, unhandled statement — `nudge()` calls `save()`, which THROWS on
 * refusal, and nothing between the button and that throw ever catches it,
 * so a refused reorder from the Move button was an unhandled promise
 * rejection in production: no rollback, no flash, and the column visibly
 * stayed in its new (unsaved) place until the next reload silently put it
 * back. This hook does not reproduce that gap; it mirrors
 * `useMineSections.ts`'s own `reorderSections()` instead — the one existing
 * precedent in this codebase for an optimistic, `t('move_failed')`-flashing,
 * roll-back-if-still-standing board rearrangement — because that IS what a
 * refused Move now is.
 *
 * ⚠️ RENAME'S SENTINEL RULE NO LONGER LIVES HERE — L10, then R1, stage 3's
 * two fix rounds. The first fix round's own draft exported `nameToSave()`
 * from this file, a verbatim port of `board-rename.js:54-62`, for
 * `MineBoardColumn.tsx`/`BoardHost.tsx` to call before ever reaching for
 * stage 2's `useMineSections().renameSection()`. The second fix round found
 * that comparing against a CALLER-SUPPLIED `current` was itself the trap L10
 * warned about: `BoardHost.tsx` passed `column.name`, a prop it never
 * updates after a successful rename (`useMineSections.renameSection()` only
 * posts and reports `{ok}`), so a rename back to an EARLIER name compared
 * against a stale "current" and was silently dropped. `MineBoardColumn.tsx`'s
 * own `commitRename()` now carries the identical empty-or-unchanged rule
 * against a `committed` ref IT keeps current itself — see that file's own
 * top docblock — and `BoardHost.tsx`'s `onRenameCommit` is a bare pass to
 * `renameSection()`, matching `ListHost.tsx:1703`'s own precedent for the
 * list. Nothing in this file calls or exports the rule any more.
 */

import { useEffect, useRef, useState } from 'react';

import { flash } from '../../seams';
import { t } from '../../t';
import { post } from '../../write';
import { saveMineColumnOrderFor } from './columnDrag';

/**
 * One column's identity for the hide/move arithmetic — `board.blade.php`'s
 * own `hideKey` (what `HiddenLanes`/`board-lanes.js` key a lane by) plus
 * which `task_sections` row, if any, it stands for.
 *
 * ⚠️ `sectionId` IS `null` FOR THE UNSECTIONED BUCKET AND FOR EVERY DERIVED
 * (`?group=`) BUCKET — `MineSectionGroupRef`'s identical split in
 * `useMineSections.ts`, restated here rather than imported: that type lives
 * in a different domain (the LIST's section headings) and importing it would
 * couple two unrelated reorder surfaces that happen to share a shape. A lane
 * with `sectionId === null` can be hidden and shown like any other, but is
 * never a candidate to receive Move — see `onMoveLeft`/`onMoveRight`'s own
 * docblock for why, straight off `board-columns.js`'s own `COLUMN_SELECTOR`.
 */
export interface MineLaneOrderRef {
  /** `''` for unsectioned, a section id as a string for a real section, or a derived bucket's `nameKey ?? key`. */
  hideKey: string;
  /** The `task_sections` row this lane stands for, or `null` for the unsectioned bucket / any derived bucket. */
  sectionId: number | null;
}

export interface UseMineLanesOptions {
  /** `page.pickerSpaceId` — what `space_id` is posted as. `board-lanes.js:109`'s own `window.TASKS_SPACE_ID` guard: falsy skips the write entirely (the server would no-op anyway; this only saves the round trip). */
  pickerSpaceId: number | null;
  /**
   * `page.grouping.key`, UNTRANSLATED — `''` for section grouping. This hook
   * does the `'' → 'section'` translation itself (`board-lanes.js:130-136`);
   * never pass the translated word in, or a genuinely derived grouping whose
   * key happens to be `'section'` (it cannot be — `TaskGrouping::OPTIONS`
   * reserves the word — but the point stands) would be indistinguishable
   * from the untouched board.
   */
  groupingKey: string;
  /** `page.hiddenLanes` — `HiddenLanes::forGrouping()`'s answer for the CURRENT grouping, off the wire. Re-seeds this hook's own state when it (or the grouping, or the picker space) genuinely changes — see the hook's own docblock. */
  hiddenLanes: readonly string[];
  /** Every lane the board draws right now, in board order, read fresh on every call — this hook keeps no copy of its own. */
  lanes: readonly MineLaneOrderRef[];
  /**
   * N19's fix. Any value whose REFERENCE changes exactly when a genuine
   * redraw has landed — `BoardHost.tsx`'s own `page`, compared here by
   * `!==` and never read. That file already tracks this identity for its
   * OWN `cardPlan`/`doneOverrides` ("a real redraw landed… clear every
   * optimistic mark rather than let it outlive the response that was going
   * to settle it") — `pendingOrder` below is the identical class of state
   * and had no such rule, so a Move button's remembered order could outlive
   * its own write indefinitely and silently reapply itself over a LATER,
   * unrelated drag reorder on the next unrelated redraw. `hiddenLanes`'s
   * own content is NOT what this hook uses for that: a redraw with
   * genuinely unchanged `hiddenLanes` (a live poll, a task created,
   * anything not about lanes at all) must still clear the stale order, and
   * `hiddenLanes` alone cannot say that redraw happened at all. Optional —
   * omitting it simply means `pendingOrder` is never cleared this way,
   * matching this hook's own behaviour before N19's fix.
   */
  redrawToken?: unknown;
}

export interface UseMineLanesResult {
  /** Whether this lane is currently put away. */
  isHidden: (hideKey: string) => boolean;
  /**
   * Whether ONE MORE lane may be hidden right now — board-wide, not
   * per-lane: `paintHideButtons()` (`board-lanes.js:227-247`) applies the
   * SAME `allowed` boolean to every column's hide button, because the
   * question is "would this leave the board with at least one column
   * visible", never "would THIS ONE leave the board empty" (any lane hidden
   * when exactly one other remains visible would ask the identical
   * question). Read fresh every render.
   */
  canHideAnother: boolean;
  /**
   * Put a lane away. Re-checks `canHideAnother` itself, from `options.lanes`
   * fresh — never trusts a caller's own idea of it — mirroring
   * `board-lanes.js:303-308`: "CHECKED AGAIN HERE, not only on the button.
   * `disabled` is a property a stale panel or a keyboard can get past."
   * A no-op (no state change, no write) when hiding this lane would leave
   * fewer than one column visible, or when it is already hidden.
   */
  onHide: (hideKey: string) => void;
  /** Bring a lane back. Always allowed — `mayHide()` gates hiding, never showing. A no-op when the lane is not currently hidden. */
  onShow: (hideKey: string) => void;
  /** Step this lane past its nearest VISIBLE section-lane neighbour to the left, then post the whole new section order. A no-op at the left edge, or on a lane that is not a real section (the unsectioned bucket, or a derived bucket — see this export's own docblock). */
  onMoveLeft: (hideKey: string) => void;
  /** The mirror of `onMoveLeft`, stepping right. */
  onMoveRight: (hideKey: string) => void;
  /**
   * Arrange the caller's own lane list to match a pending Move, or hand it
   * back unchanged when there is none (or it no longer applies) —
   * `useMineSections.ts`'s own `orderGroups()`, mirrored for lanes. Call it
   * on every render, around whatever `BoardHost.tsx` is about to draw: the
   * SAME lane objects come back, only reordered, which is what puts the
   * moved column in its new DOM position on screen (see this file's own top
   * docblock on N3 — the write itself, `saveMineColumnOrderFor()`, no longer
   * reads that position back off the DOM; it already has the order).
   *
   * ⚠️ THE SET, NOT THE ORDER — mirroring `orderGroups()`'s own rule. A
   * redraw that brings back a DIFFERENT set of lanes (a section added or
   * removed, a grouping switch) makes the pending order stale; it is
   * detected and ignored here rather than applied to the wrong board, and
   * nothing needs to clear it explicitly.
   */
  orderLanes: <T extends { hideKey: string }>(lanes: readonly T[]) => T[];
}

/**
 * `board-lanes.js:349-352`'s own `nudge()`, in array terms — see this
 * export's own return-value docblock for the `sectionId === null` exclusion.
 *
 * ⚠️ `COLUMN_SELECTOR`, NOT EVERY LANE — `board-columns.js:144-155`'s own
 * comment: "THE UNSECTIONED BUCKET, WHICH HAS NO ROW AND STAYS FIRST; A
 * DERIVED BUCKET, WHICH IS NOT A PLACE." Move is only ever OFFERED on a real
 * section column in the first place (`columnMoves = mayMoveColumns &&
 * isSectionColumn && id !== ''`, batch A's own gate) — this function
 * enforces the identical restriction independently, rather than trusting the
 * caller never to invoke it on the wrong kind of lane.
 *
 * Ported from DOM `insertBefore` semantics to array splicing: `nudge()`
 * removes the subject from nowhere (DOM re-parents it atomically) and
 * inserts it immediately before/after its target neighbour in DOCUMENT
 * order, which may have hidden lanes between the old and new position — that
 * is fine, and this function reproduces it by removing the subject from the
 * section-only list FIRST, THEN finding the target's post-removal index, so
 * the splice point is resolved exactly the way the DOM would resolve it.
 *
 * @returns The new order of every REAL section lane (never null-`sectionId`
 *   lanes, which are not in `sectionLanes` to begin with), or `null` when the
 *   move is out of range (the edge of the board) or the lane named is not a
 *   real section at all.
 */
export function nudgeSectionLanes(
  sectionLanes: readonly MineLaneOrderRef[],
  hidden: readonly string[],
  hideKey: string,
  step: -1 | 1
): MineLaneOrderRef[] | null {
  // Self-or-visible, in the SAME relative order as sectionLanes — the
  // candidates a step may land on, `board-lanes.js`'s own `siblings`.
  const siblings = sectionLanes.filter((lane) => lane.hideKey === hideKey || !hidden.includes(lane.hideKey));
  const at = siblings.findIndex((lane) => lane.hideKey === hideKey);
  const to = at + step;

  if (at === -1 || to < 0 || to >= siblings.length) {
    return null;
  }

  const target = siblings[to];
  const subject = sectionLanes.find((lane) => lane.hideKey === hideKey);

  if (subject === undefined) {
    return null;
  }

  const withoutSubject = sectionLanes.filter((lane) => lane.hideKey !== hideKey);
  const targetIndex = withoutSubject.findIndex((lane) => lane.hideKey === target.hideKey);

  if (targetIndex === -1) {
    return null;
  }

  const reordered = withoutSubject.slice();

  // step < 0 (left): land BEFORE the target, mirroring `insertBefore(column,
  // siblings[to])`. step > 0 (right): land AFTER it, mirroring
  // `insertBefore(column, siblings[to].nextSibling)`.
  reordered.splice(step < 0 ? targetIndex : targetIndex + 1, 0, subject);

  return reordered;
}

/**
 * Fold a new SECTION-only order back into the FULL lane list, leaving every
 * non-section lane (the unsectioned bucket; there is never a derived bucket
 * alongside a Move-capable board) exactly where it already was. Walks
 * `lanes` in its own order and substitutes the next entry of
 * `reorderedSectionLanes` — itself already in the new order — into every
 * slot that held a section lane; a non-section slot is returned unchanged.
 * `reorderedSectionLanes.length` always equals the number of `sectionId !==
 * null` entries in `lanes` (it is built by reordering exactly that subset),
 * so the two never run out of step.
 */
function fullOrderAfterMove(
  lanes: readonly MineLaneOrderRef[],
  reorderedSectionLanes: readonly MineLaneOrderRef[]
): MineLaneOrderRef[] {
  let cursor = 0;

  return lanes.map((lane) => {
    if (lane.sectionId === null) {
      return lane;
    }

    const next = reorderedSectionLanes[cursor];

    cursor += 1;

    return next;
  });
}

/** Same keys, any order — `sectionDrag.ts`'s own `sameGroupSet()`, reimplemented rather than imported (see `MineLaneOrderRef`'s own docblock on why this file keeps its own copies rather than reaching into the list's reorder domain). */
function sameKeySet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }

  const seen = new Set(a);

  return b.every((key) => seen.has(key));
}

/** Same keys, same order — `sectionDrag.ts`'s own `sameGroupOrder()`, reimplemented for the identical reason. `null` is equal only to `null`. */
function sameOrder(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }

  return a.length === b.length && a.every((key, index) => key === b[index]);
}

export function useMineLanes(options: UseMineLanesOptions): UseMineLanesResult {
  const { pickerSpaceId, groupingKey, hiddenLanes, lanes, redrawToken } = options;

  // ⚠️ `pendingOrder` IS DECLARED BEFORE `hidden`'S OWN RE-SEED EFFECT,
  // BELOW — NOT WHERE THE ORIGINAL DRAFT OF THIS FILE PUT IT, NEXT TO
  // `move()`. That effect now clears this on every genuine redraw (N19's
  // fix; see its own docblock), so the state it clears has to already exist
  // by the time the effect's own closure is built. See `move()`'s own
  // docblock, further down, for what this holds and why.
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const pendingOrderRef = useRef<string[] | null>(null);
  const rollbackToRef = useRef<string[] | null>(null);

  function takePendingOrder(next: string[] | null): void {
    pendingOrderRef.current = next;
    setPendingOrder(next);
  }

  // ⚠️ R12, stage 3's second fix round — THE WRITE EFFECT'S OWN ROLLBACK CAN
  // OTHERWISE RE-ARM ITSELF. That effect (further down) reacts to
  // `pendingOrder` changing, on the theory that every change is a fresh Move
  // to post; a rollback (`takePendingOrder(rollbackTo)`, in that same
  // effect's own catch handler) is ALSO a change to `pendingOrder` — so when
  // `rollbackTo` is non-null (a SECOND Move was already pending when the
  // FIRST one's refusal landed), the effect fired a second time over the
  // rollback value and posted it: a write the reader never asked for, over
  // an order the server may already hold. Set to `true` in the one call that
  // performs such a rollback, immediately before `takePendingOrder`;
  // consumed (and cleared) by the very next effect run, so it never survives
  // to suppress a later, genuine Move. A `null` `rollbackTo` needs no flag —
  // the effect's own `pendingOrder === null` guard already stops it there.
  const skipWriteRef = useRef(false);

  // ⚠️ OWN STATE, SEEDED FROM THE WIRE AND RE-SEEDED EVERY TIME THE WIRE
  // GENUINELY CHANGES — C11's fix, and `seedKey()`'s own CONTENT (not the
  // array's reference) is what "genuinely" means, on purpose. The FIRST
  // draft of this file's own fix keyed the reseed guard on
  // `spaceId:groupingKey` ALONE (`useMineColumns.ts`'s own idiom, copied too
  // literally) — a redraw that brought a genuinely fresher `hiddenLanes`
  // under an UNCHANGED grouping (this reader's own fire-and-forget write
  // finally landing, another tab, a live poll) was silently ignored, and
  // the board kept showing whatever `hidden` last held.
  //
  // ⚠️ AND A SECOND DRAFT TRIED DROPPING THE GUARD ENTIRELY, RELYING ON
  // `hiddenLanes`'S OWN REFERENCE STAYING STABLE ACROSS AN UNRELATED
  // RE-RENDER — measured, in this file's own test suite, to INFINITE-LOOP.
  // `BoardHost.tsx` reads `hiddenLanes: page.hiddenLanes` straight off the
  // `page` prop, so in PRODUCTION that reference genuinely is stable until a
  // real redraw — but that is an invariant of ONE CALLER, not a promise this
  // hook's own contract makes, and relying on it silently is exactly the
  // kind of coupling that turns into a production bug the day a caller
  // (this file's own tests, to start) rebuilds the array on every render
  // without the CONTENT changing: `setHidden`/`takePendingOrder` each cause
  // a re-render, which hands the effect a "new" (but equal) `hiddenLanes`
  // again, which fires it again, forever. `seedKey()` folds the array's
  // CONTENT into the comparison instead of its identity — a real content
  // change (C11's own case) still reseeds; an unchanged list, however many
  // times it is reconstructed, does not.
  //
  // `onHide`/`onShow` toggle a class in vanilla (`put()`,
  // `board-lanes.js:254-259`); there is no DOM class to toggle here, so the
  // equivalent optimistic act is a local `setState`, and reading
  // `options.hiddenLanes` on every render without ever copying it into state
  // would mean `onHide` changes nothing any render can see.
  const [hidden, setHidden] = useState<string[]>(() => hiddenLanes.slice());

  // `JSON.stringify`, not `.join()` with any fixed separator — a derived
  // bucket's own `hideKey` can be a person's NAME (`byPerson`'s own
  // grouping), which may itself contain whatever character a join would
  // pick, making two DIFFERENT lists seed identically. `JSON.stringify`
  // quotes and commas every element unambiguously.
  const seedKey = (space: number | null, grouping: string, hiddenAway: readonly string[]): string =>
    `${space ?? ''}:${grouping}:${JSON.stringify(hiddenAway)}`;

  const seededFor = useRef(seedKey(pickerSpaceId, groupingKey, hiddenLanes));

  // ⚠️ `redrawToken`'S OWN LAST-SEEN VALUE, COMPARED BY REFERENCE — N19's
  // fix, and DELIBERATELY THE ONE COMPARISON IN THIS FILE THAT IS
  // IDENTITY-BASED, NOT CONTENT-BASED. It is safe here for a reason
  // `hiddenLanes` above is not: `options.redrawToken` is documented (see
  // `UseMineLanesOptions`'s own field) as changing ONLY on a genuine
  // redraw — the caller's OWN promise, not an assumption this file makes
  // about a field it does not control the construction of. A caller that
  // cannot make that promise simply omits it, and this half of the effect
  // below never fires.
  const redrawSeenRef = useRef(redrawToken);

  useEffect(() => {
    const key = seedKey(pickerSpaceId, groupingKey, hiddenLanes);
    const hiddenChanged = seededFor.current !== key;
    // ⚠️ N19's fix — a genuine redraw clears `pendingOrder` even when
    // `hiddenLanes` itself did not change at all (a live poll, a task
    // created, anything not about lanes): `hiddenChanged` alone cannot see
    // that redraw happen, which is the whole reason `redrawToken` exists.
    const redrew = redrawSeenRef.current !== redrawToken;

    if (!hiddenChanged && !redrew) {
      return;
    }

    seededFor.current = key;
    redrawSeenRef.current = redrawToken;

    if (hiddenChanged) {
      setHidden(hiddenLanes.slice());
    }

    // Either signal clears the pending order — a genuine `hiddenLanes`
    // change is ALSO the wire moving out from under a stale optimistic
    // guess, the identical reasoning `BoardHost.tsx:390-399` applies to
    // `cardPlan`/`doneOverrides` on its own `page` change. See
    // `UseMineLanesOptions.redrawToken`'s own docblock for "reorder by
    // button, then reorder by drag: the next redraw re-sorts the columns
    // back to the button order" — the bug this clears.
    takePendingOrder(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `takePendingOrder` closes over refs/state and is stable in effect; listing it would re-run this on every render.
  }, [pickerSpaceId, groupingKey, hiddenLanes, redrawToken]);

  const isHidden = (hideKey: string): boolean => hidden.includes(hideKey);

  const visibleCount = lanes.filter((lane) => !isHidden(lane.hideKey)).length;
  const canHideAnother = visibleCount > 1;

  /**
   * `board-lanes.js:108-142`'s own `save()`. The caller has already applied
   * the toggle to `hidden`; this only posts it.
   */
  function postLanes(nextHidden: readonly string[]): void {
    // `!window.TASKS_SPACE_ID`'s own falsy guard, ported: `pickerSpaceId` is
    // `number | null`, so `0` and `null` both skip, matching vanilla exactly
    // (the server's own `space_id > 0` check would refuse either anyway).
    if (!pickerSpaceId) {
      return;
    }

    // ⚠️ THE TRANSLATION, NOT A DEFAULT — `TaskGrouping::toParam()` answers
    // `''` for section grouping so an untouched board keeps a clean URL;
    // this substitutes the literal word the server's `grouping` key expects.
    const grouping = groupingKey === '' ? 'section' : groupingKey;

    // ⚠️ FILTERED TO THE BOARD'S OWN CURRENT LANES — C10's fix.
    // `board-lanes.js:113-118`'s own `save()` rebuilds its away-keys list
    // from `lanes()`, a LIVE DOM query, every single time it runs — a column
    // no longer on the board (a section deleted, a grouping switched away
    // and back under a different set) is simply not among the elements
    // `lanes()` returns, so vanilla can never post a key for a column that
    // is not there any more. `hidden` here is REACT STATE, not a DOM query,
    // so a key can outlive the lane it named and get posted forever after —
    // filtering against `options.lanes` (read fresh, this hook's own rule
    // throughout) reproduces the DOM's own forgetting without this hook
    // having to prune `hidden` itself on every possible change to `lanes`.
    const currentKeys = new Set(lanes.map((lane) => lane.hideKey));
    const stillPresent = nextHidden.filter((key) => currentKeys.has(key));

    // Deduped, mirroring `awayKeys()`'s own `out.indexOf(key) === -1` guard
    // — belt and braces, since `onHide`/`onShow` below already keep `hidden`
    // free of duplicates.
    const deduped = Array.from(new Set(stillPresent));

    // `post()` never rejects (a thrown `fetch` resolves to `{kind:
    // 'refused', …}` — `write.ts`'s own docblock), so there is nothing here
    // for a `.catch()` to do; kept unawaited (`void`) because this write is
    // fire-and-forget by design — `board-lanes.js:139-141`: "the board on
    // screen is already right." No rollback, no flash, on refusal either.
    void post('/preferences/board-lanes', {
      space_id: pickerSpaceId,
      grouping,
      lanes: deduped,
    });
  }

  const onHide = (hideKey: string): void => {
    // Re-derived from `options.lanes`/`hidden` fresh, not from a stale
    // `canHideAnother` closure — `board-lanes.js:303-308`'s own "not only on
    // the button" rule.
    const stillVisible = lanes.filter((lane) => !isHidden(lane.hideKey)).length;

    if (stillVisible <= 1 || isHidden(hideKey)) {
      return;
    }

    const next = hidden.concat([hideKey]);

    setHidden(next);
    postLanes(next);
  };

  const onShow = (hideKey: string): void => {
    if (!isHidden(hideKey)) {
      return;
    }

    const next = hidden.filter((key) => key !== hideKey);

    setHidden(next);
    postLanes(next);
  };

  // `pendingOrder`/`pendingOrderRef`/`rollbackToRef`/`takePendingOrder` are
  // declared above, beside `hidden` — see that declaration's own docblock on
  // why (N19: the re-seed effect up there has to close over
  // `takePendingOrder` already). MIRRORING `useMineSections.ts`'s OWN
  // `order`/`orderRef` PAIRING, FOR THE IDENTICAL REASON: the refusal (see
  // the write effect below) lands one round trip after the move; by then the
  // reader may have pressed Move again, and rolling back to a stale "before"
  // would undo a move the server never refused. `pendingOrderRef` is what
  // the rollback compares against, always read fresh rather than closed
  // over.

  const orderLanes = <T extends { hideKey: string }>(input: readonly T[]): T[] => {
    if (pendingOrder === null) {
      return input.slice();
    }

    const currentKeys = input.map((lane) => lane.hideKey);

    // ⚠️ THE SET, NOT THE ORDER — see this hook's own `orderLanes` return-type
    // docblock: a genuinely different board (a section added/removed, a
    // grouping switch) makes `pendingOrder` stale, and this is where that is
    // noticed rather than applying it to the wrong lanes.
    if (!sameKeySet(currentKeys, pendingOrder)) {
      return input.slice();
    }

    const rank = new Map(pendingOrder.map((key, index) => [key, index]));

    return input
      .map((lane, index) => ({ lane, at: rank.get(lane.hideKey) ?? index }))
      .sort((one, other) => one.at - other.at)
      .map((entry) => entry.lane);
  };

  /**
   * ⚠️ STARTS FROM `orderLanes(lanes)`, NOT RAW `lanes` — the fix for a real
   * bug caught by this batch's own test suite: computing every move against
   * the untouched wire order means a SECOND Move pressed before the first
   * has round-tripped would recompute from the board's ORIGINAL arrangement,
   * silently discarding the first move rather than stepping the column one
   * further from where it visually now sits. Applying any standing
   * `pendingOrder` first is what makes successive presses compose, exactly
   * as a reader watching the board expects — each press acts on what is
   * drawn, not on what the server last confirmed.
   */
  function move(hideKey: string, step: -1 | 1): void {
    const effectiveLanes = orderLanes(lanes);
    const sectionLanes = effectiveLanes.filter((lane) => lane.sectionId !== null);
    const reorderedSections = nudgeSectionLanes(sectionLanes, hidden, hideKey, step);

    if (reorderedSections === null) {
      return;
    }

    const fullOrder = fullOrderAfterMove(effectiveLanes, reorderedSections).map((lane) => lane.hideKey);

    rollbackToRef.current = pendingOrderRef.current;
    takePendingOrder(fullOrder);
  }

  const onMoveLeft = (hideKey: string): void => move(hideKey, -1);
  const onMoveRight = (hideKey: string): void => move(hideKey, 1);

  // ⚠️ THE ACTUAL WRITE — see this file's own top docblock on why it lives in
  // an effect rather than inside `move()` itself, and on N3: this posts
  // `pendingOrder` DIRECTLY, through `saveMineColumnOrderFor()`, rather than
  // reading `#tasks-board` back out through `saveMineColumnOrder()` the way
  // the FIRST draft of this file did. `orderLanes()` has (if the caller uses
  // it when composing the board, as it must) already put the moved column
  // into its new position for THIS commit — which is what a caller reading
  // the DOM back out would be trusting — but this effect does not need that
  // guarantee at all any more: it already holds the exact order it is
  // asking for.
  useEffect(() => {
    if (pendingOrder === null || !pickerSpaceId) {
      return;
    }

    // ⚠️ R12's fix — this run IS a rollback the catch handler below just
    // committed, not a fresh Move to post. See `skipWriteRef`'s own
    // docblock, above, for why the effect cannot tell the two apart any
    // other way.
    if (skipWriteRef.current) {
      skipWriteRef.current = false;
      return;
    }

    const attempted = pendingOrder;
    const rollbackTo = rollbackToRef.current;

    void saveMineColumnOrderFor(attempted, pickerSpaceId).catch((error: unknown) => {
      flash(error instanceof Error ? error.message : t('move_failed'), 'danger');

      // Only if THIS attempt's order is still the standing one — a later
      // move already superseded it otherwise, and rolling back now would
      // undo a move the server never refused.
      if (sameOrder(pendingOrderRef.current, attempted)) {
        // A non-null target re-enters THIS SAME effect once the rollback
        // commits (`pendingOrder` is its own dependency) — flag it so that
        // re-entry restores the display order without posting it a second
        // time.
        if (rollbackTo !== null) {
          skipWriteRef.current = true;
        }

        takePendingOrder(rollbackTo);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `pickerSpaceId` participates; the functions closed over read refs/state fresh, not a stale render's copy.
  }, [pendingOrder, pickerSpaceId]);

  return { isHidden, canHideAnother, onHide, onShow, onMoveLeft, onMoveRight, orderLanes };
}
