/**
 * The arithmetic behind dragging a `/mine` row: what may move, what a drop
 * means, and the order that comes out of one.
 *
 * The vanilla this ports is `list-dnd.js` — its pure half, every function
 * named against its own `file:line` below. Nothing here touches `document`,
 * `window` or the network: `rowDrag.ts` reads the facts off the DOM and
 * `useMineRowMove.ts` writes, and both ask this file what the answer is.
 * `sectionDrag.ts` splits the same way one level up.
 *
 * ⚠️ THE ORDER IS ARITHMETIC, NOT A DOM READ, AND ON THIS LIST IT HAS TO BE.
 * `list-dnd.js` answers a drop by collecting `sectionRows()` — every `tbody`
 * sharing a `data-section-id` — because a Blade section is split across as
 * many tbodies as it has branches. A React `/mine` list is split a second way
 * that no DOM walk can repair: it is WINDOWED (`MineListWindow.ts`), so a
 * group two thousand rows long has a handful of rows mounted and the rest is
 * blank space. Counting a slot among the mounted rows would post an index
 * measured against a list that is mostly not there. So the authority is the
 * caller's own `listGroups`, handed in as plain arrays of ids, and the
 * document is used only to say WHICH two mounted rows the pointer landed
 * between — `indexBetween()` turns that pair into a place in the whole group,
 * and `neighboursIn()` reads the pair that is actually SENT back off the whole
 * group. The DOM locates; the caller's array decides.
 *
 * ⚠️ AND THAT SECOND STEP IS NOT BELT-AND-BRACES. A pair read off the mounted
 * rows is right whenever both halves are real — mounting is one contiguous
 * slice, so nothing unmounted can sit BETWEEN two mounted rows of a group. It
 * is the NULL half that lies: at the top of the mounted band `after_id` comes
 * back null, which the server reads as "the head of the group" — a fact the
 * reader never claimed and, past the first page, a false one. Recomputing the
 * pair over the caller's full order is what makes the write honest.
 *
 * ⚠️ `position` IS NOT SENT, AND THE DOCBLOCK THAT SAYS OTHERWISE IS STALE.
 * `movePayload()`'s own header (`list-dnd.js:63-80`) still promises "`position`
 * rides along unchanged"; its BODY (`:83-119`) writes `section_id`, then either
 * `at: 'start'` or the `after_id`/`before_id` pair, then `space_id`, and its
 * own inline comment says "with the index gone there is nothing to fall
 * through to". THE CODE WINS: there is no index in this file's output either.
 */

// ─────────────────────────────────────────────────────────────── the row's facts

/**
 * One row's own `data-*` answers, exactly as `getAttribute()` hands them back.
 *
 * ⚠️ `null` MEANS THE ATTRIBUTE IS ABSENT, AND ABSENT IS NOT `''`. Both
 * `mayArrange()` and the section rules below turn on that difference —
 * `data-can-arrange` absent means "yes" while `'0'` means "no", and
 * `data-section-id` absent is a derived bucket while `''` is the unsectioned
 * one. Strings rather than parsed values for the same reason: the moment this
 * is normalised into booleans and numbers, the three-state facts collapse into
 * two and the rules stop being the rules `list-dnd.js` states.
 */
export interface MineRowFacts {
  /** `data-task-id`. */
  taskId: string | null;
  /** `data-space-id` — which board this row was read from. */
  spaceId: string | null;
  /** `data-can-edit`, `'1'`/`'0'`. */
  canEdit: string | null;
  /** `data-can-arrange`, `'1'`/`'0'` — NOT the same fact as `canEdit`. */
  canArrange: string | null;
  /** `data-depth`, `'0'` at the top level. */
  depth: string | null;
  /** `data-child-of` — the parent's id, and present only on a sub-task row. */
  childOf: string | null;
  /** `data-subtree-height` — how deep the branch below runs, the row itself counted as 0. */
  subtreeHeight: string | null;
}

/** A row with nothing said about it — what a caller builds from and what a test starts with. */
export const NO_ROW_FACTS: MineRowFacts = {
  taskId: null,
  spaceId: null,
  canEdit: null,
  canArrange: null,
  depth: null,
  childOf: null,
  subtreeHeight: null,
};

// ──────────────────────────────────────────────────────────────────── legality

/**
 * Whether the page may put this row somewhere, as against edit it —
 * `list-dnd.js:825-827`.
 *
 * ⚠️ ABSENT MEANS YES, and that is the whole three-state point: a space's own
 * page draws one board and every row on it is arrangeable, so it writes no
 * attribute at all. `/mine` spans every board the reader's work sits on and
 * writes `'0'` on the rows whose place belongs to a board this page does not
 * arrange — `sectionBelongsToAnotherSpace` is what the server answers for one.
 */
export function mayArrange(row: MineRowFacts): boolean {
  return row.canArrange !== '0';
}

/**
 * Whether this row may be picked up at all, asked on every press —
 * `list-dnd.js:835-849`.
 *
 * ⚠️ THE VANILLA ALSO STASHES THE ORIGIN HERE AND THIS DOES NOT. `mayDrag()`
 * calls `stashOrigin(row)` on its way to `true`, because the toast's Undo needs
 * the place the gesture started from. There is no Undo on this port (see
 * `useMineRowMove.ts`), the origin a React drop needs is the caller's own
 * order rather than a DOM position, and a predicate with a side effect is not
 * something to reproduce for its own sake. Disclosed rather than smuggled.
 *
 * @param selecting `table.classList.contains('is-selecting')` — bulk mode,
 *        which hides the grips and used to leave a MOUSE dragging anyway.
 */
export function mayDrag(row: MineRowFacts, selecting: boolean): boolean {
  if (selecting || row.canEdit === '0') {
    return false;
  }

  return mayArrange(row);
}

/**
 * Whether a row may be dropped into a group of children — `list-dnd.js:1033-1052`.
 *
 * ⚠️ NOT ITSELF, AND NOT ANYTHING UNDER IT. Either would make a ring that
 * belongs to no space and that nothing can delete.
 *
 * @param subtreeIds Every id under the dragged row. `list-dnd.js` walks the
 *        document for these (`subtreeIds()`, `:390-419`); a windowed list draws
 *        two levels at most, so the caller answers from `allSubtasksByParent`
 *        instead — see `rowDrag.ts`'s own handler.
 */
export function mayNestUnder(draggedId: string | null, targetId: string, subtreeIds: readonly string[]): boolean {
  if (draggedId !== null && String(targetId) === String(draggedId)) {
    return false;
  }

  return !subtreeIds.map(String).includes(String(targetId));
}

/** What `mayNestOnRow()` needs of the tree around the two rows, which no attribute on either of them states. */
export interface MineNestTree {
  /** Every id under the DRAGGED row — see `mayNestUnder()`. */
  subtreeIds: readonly string[];
  /**
   * `TaskTree::MAX_DEPTH` as the page states it. ⚠️ `0` MEANS NOT STATED, and
   * then the depth rule cannot fire at all — `list-dnd.js:1495-1500`'s own "no
   * stated maximum means the server decides — a refused post over a greyed
   * guess".
   *
   * ⚠️ IT IS A REAL PROP NOW, so `0` is the exception rather than the rule.
   * `MineListProps.maxDepth` ships it (`MineWire::PROPS_BY_VIEW['list']`) and
   * `ListHost.tsx` answers `MineRowDragHandlers.maxDepth()` off its own props.
   * This said `0` is "what this port actually gets" while nothing stated it;
   * that stopped being true, and a caller reading it as a description of the
   * live wiring would conclude the depth rule is dead code.
   */
  maxDepth: number;
}

/**
 * Whether the DRAGGED row may be nested onto the TARGET row —
 * `list-dnd.js:1469-1503`.
 *
 * The same refusals the indent button greys out on, asked of a row the pointer
 * is hovering instead of the sibling above: the target must be editable, on the
 * dragged row's own space, not the dragged row or anything under it, not the
 * parent it is already under, and not so deep that the dragged row's own branch
 * would pass the limit.
 */
export function mayNestOnRow(dragged: MineRowFacts, target: MineRowFacts, tree: MineNestTree): boolean {
  if (target.canEdit === '0') {
    return false;
  }

  if (target.spaceId !== dragged.spaceId) {
    return false;
  }

  const targetId = target.taskId;

  // ⚠️ NOT ITS OWN PARENT. Nesting a sub-task onto the parent it is already
  // under is no new parent at all — the server takes it as an append, so
  // pausing over your own parent on the way past silently moved the sub-task to
  // the bottom of its branch and reloaded.
  if (targetId !== null && targetId === dragged.childOf) {
    return false;
  }

  if (targetId === null || targetId === '' || !mayNestUnder(dragged.taskId, targetId, tree.subtreeIds)) {
    return false;
  }

  // No stated maximum means the server decides — see `MineNestTree.maxDepth`.
  if (tree.maxDepth <= 0) {
    return true;
  }

  return (
    indentRefusal(true, Number(target.depth ?? 0), Number(dragged.subtreeHeight ?? 0) || 0, tree.maxDepth) === null
  );
}

/**
 * Whether a pointer sits in a row's NEST band — the middle, where a drop means
 * "onto this task" rather than "between two tasks". `list-dnd.js:518-520`.
 *
 * ⚠️ THE STAGE-2 MAP FILES THIS UNDER `web/drag/helpers.ts`. It is not there:
 * that citation is inside `firstSlot()`, and `inNestBand` is `list-dnd.js`'s
 * own, published on `window.TasksListDnd` at `:743`. The code wins; the line
 * above is where it actually lives.
 *
 * The outer 30% each way still belongs to the SLOTS — a band that ran the row's
 * full height would leave no way to say "directly above this row" at all.
 */
export function inNestBand(top: number, height: number, y: number): boolean {
  return height > 0 && y > top + height * 0.3 && y < top + height * 0.7;
}

/** Why an indent cannot act. Both are `js` keys, translated by whoever draws the refusal — never by this file. */
export type MineIndentRefusal = 'indent_no_sibling' | 'indent_too_deep';

/**
 * Why an indent button cannot act, or null when it can — `list-dnd.js:638-649`.
 *
 * @param hasSibling Whether a row sits above it among its OWN siblings — not
 *        merely above it on screen, which may be a grandchild of the row above.
 * @param depth The row's own depth; a top-level row is 0.
 * @param height The deepest branch below it, itself counted as 0.
 * @param max `TaskTree::MAX_DEPTH`.
 */
export function indentRefusal(
  hasSibling: boolean,
  depth: number,
  height: number,
  max: number
): MineIndentRefusal | null {
  if (!hasSibling) {
    return 'indent_no_sibling';
  }

  // One deeper than it is now, plus whatever hangs below it — the subtree's own
  // height is what the server checks too, because moving a two-deep branch
  // under a task three deep puts its leaves at five.
  return depth + 1 + height >= max ? 'indent_too_deep' : null;
}

/** What `nestOffer()` answers for one row — `list-dnd.js:1743-1745`'s own `?{why: ?string, out: boolean}`, and the shape `web/menu/row.ts` reads. */
export interface MineNestOffer {
  /** The `js` key for a refused indent, or null when the indent is fine. */
  why: MineIndentRefusal | null;
  /** Whether the row is nested at all — not a refusal with a reason: a top-level task has nothing to move out of. */
  out: boolean;
}

/**
 * What nesting a row may be offered, or null when it is not this list's to
 * answer for — `list-dnd.js:1728-1762`, pure.
 *
 * ⚠️ ASKED WHEN THE MENU OPENS, not kept in step on the row. There is one
 * answer and nothing to keep fresh.
 */
export function nestOffer(row: MineRowFacts, hasSiblingAbove: boolean, maxDepth: number): MineNestOffer | null {
  if (row.taskId === null || row.taskId === '' || row.canEdit === '0') {
    return null;
  }

  // ⚠️ NESTING IS A PLACE TOO. Indent files the row under the sibling above it,
  // which on this page can be a row from another of the reader's boards — a
  // parent the endpoint refuses, for the same reason a foreign section is.
  if (!mayArrange(row)) {
    return null;
  }

  const depth = Number(row.depth ?? 0) || 0;

  return {
    // `Infinity` rather than a branch: the depth rule cannot fire, the
    // nothing-above rule still can, and that one is a fact about the list.
    why: indentRefusal(hasSiblingAbove, depth, Number(row.subtreeHeight ?? 0) || 0, maxDepth > 0 ? maxDepth : Infinity),
    out: depth > 0,
  };
}

// ──────────────────────────────────────────────────────────── what a drop means

/** `dropMeaning()`'s three answers — three different acts on two different endpoints. */
export interface MineDropMeaning {
  act: 'reorder' | 'reparent' | 'promote';
  parent: string | null;
}

/**
 * What dropping a row in this zone MEANS — `list-dnd.js:438-456`.
 *
 *  - `reorder` — its own sibling group, so only the order changed;
 *  - `reparent` — another task's group, so it has a new parent;
 *  - `promote` — a top-level group, so it is a task in its own right now.
 *
 * ⚠️ ONLY `promote` IS REACHABLE BY A ZONE DROP ON THIS LIST TODAY, and saying
 * so is part of porting the rule rather than only the code. `MineListRow` draws
 * a task's sub-tasks INSIDE its own wrapper (`MineListRow.tsx:1530-1544`), so
 * the React list has no child GROUP to drop into and no sub-task row carrying a
 * mark of its own — `rowDrag.ts`'s items are top-level rows, exactly as
 * `list-dnd.js`'s first engine's `:not(.tasks-row--child)` makes them. A
 * reparent still happens, through the nest-on-row hover target, which names a
 * ROW rather than a zone. The rule is ported whole so the day this list grows a
 * second engine there is one answer to port to, not two.
 *
 * @param childOf The row's current parent id, `''` for none.
 * @param childrenOf The zone's `data-children-of`, null when the zone is a
 *        top-level section group.
 */
export function dropMeaning(childOf: string, childrenOf: string | null): MineDropMeaning {
  if (childrenOf === null) {
    return { act: 'promote', parent: null };
  }

  if (String(childrenOf) === String(childOf)) {
    return { act: 'reorder', parent: String(childOf) };
  }

  return { act: 'reparent', parent: String(childrenOf) };
}

/**
 * What one group is, as far as a row is concerned — the two selector clauses
 * `list-dnd.js` writes into its own registration, made a value because neither
 * is a fact the React DOM states.
 *
 *  - `section` — a real section or the unsectioned bucket. Takes rows AND may
 *    be a parent. `list-dnd.js:1176-1181`'s `sectionIdOfHead()`: "`''` is the
 *    unsectioned bucket — a real answer the endpoints take as null."
 *  - `bucket` — a derived bucket (`g:overdue`, an assignee, a label). A row may
 *    be NESTED onto one of its rows — nesting names a parent, not a section, and
 *    `list-dnd.js:1518` deliberately excludes only the assigned group from the
 *    nest target — but a row may not be FILED into it, because it has no
 *    `section_id` to send (`list.blade.php:1019` writes no `data-section-id`
 *    there at all, which is why the stage-2b contract calls that key ABSENT
 *    rather than empty).
 *  - `foreign` — the "Assigned to me" group, which is somebody else's board:
 *    neither. `list-dnd.js:1618-1646` cuts it out of the item selector, the zone
 *    selector and the nest target alike — "a row dropped there would be sent
 *    `section_id=null` and moved out of whatever section it sits in on a space
 *    this page is not even showing."
 */
export type MineRowGroupRole = 'section' | 'bucket' | 'foreign';

/**
 * One group as a move needs to see it — the caller's own `listGroups`, said in
 * the four facts the arithmetic here turns on.
 *
 * ⚠️ EVERY GROUP IS IN THE LIST, INCLUDING THE ONES NOTHING MAY BE DROPPED
 * INTO — `useMineSections.ts`'s `MineSectionGroupRef` keeps the same rule one
 * level up. A keyboard crossing steps THROUGH a bucket to the next real
 * section, so a list that left them out would skip the wrong distance.
 */
export interface MineRowGroupRef {
  /** `MineListGroupShape.key`. */
  key: string;
  /**
   * `data-section-id`'s own value: a section id as a string, `''` for the
   * unsectioned bucket, `null` where the group is not a place at all.
   *
   * ⚠️ `''` IS A REAL ANSWER AND `null` IS NOT ONE — `movePayload()`'s own trap
   * (`list-dnd.js:59-63`): the empty string the markup carries for "no section"
   * has to become `null` on the wire rather than `0`, "which would be read as a
   * section id and fail the belongs-to-this-space check".
   */
  sectionId: string | null;
  /** What this group is to a row — see {@link MineRowGroupRole}. */
  role: MineRowGroupRole;
  /**
   * Folded, so a keyboard crossing steps over it rather than into it —
   * `adjacentSection()` (`list-dnd.js:2104-2128`): "the row would land inside a
   * `display:none` tbody, and the focus a keyboard reader is steering by would
   * silently fall to `<body>`. The drag reaches those through the head."
   */
  collapsed: boolean;
  /** The group's rows, in the order the caller is drawing them, as ids. */
  ids: readonly string[];
  /**
   * What the heading says, for the sentence a keyboard crossing announces —
   * `announce(t('moved_to_section', { name: sectionName }))`
   * (`list-dnd.js:2263`). Optional: a swap inside one group says "Moved up" /
   * "Moved down" and needs no name, and every fixture written before the live
   * region existed passes none.
   */
  name?: string;
}

/**
 * The neighbouring group a row can cross into with the keyboard, or null —
 * `adjacentSection()` (`list-dnd.js:2104-2128`).
 *
 * Real sections and the unsectioned bucket only: a derived bucket is not a
 * place, and the assigned group is somebody else's space. ⚠️ COLLAPSED groups
 * are SKIPPED, not entered — see {@link MineRowGroupRef.collapsed}.
 */
export function adjacentGroup(
  groups: readonly MineRowGroupRef[],
  key: string,
  dir: number
): MineRowGroupRef | null {
  let at = groups.findIndex((group) => group.key === key);

  if (at === -1) {
    return null;
  }

  for (;;) {
    at += dir < 0 ? -1 : 1;

    const group = groups[at];

    if (group === undefined) {
      return null;
    }

    if (group.role === 'section' && !group.collapsed) {
      return group;
    }
  }
}

/** One keyboard step's answer — `keyStep()`'s own `{act, to?}`. */
export type MineKeyStep = { act: 'swap'; to: number } | { act: 'cross' } | { act: 'stay' };

/**
 * What one keyboard step from a slot means — `list-dnd.js:465-476`.
 *
 * Within the group it is a swap with the neighbour; past either end it is a
 * question about the NEXT group, which only the caller can answer.
 *
 * @param at The row's index among its siblings; -1 when unknown.
 * @param count How many siblings, the row included.
 * @param dir -1 up, 1 down.
 */
export function keyStep(at: number, count: number, dir: number): MineKeyStep {
  if (at < 0) {
    return { act: 'stay' };
  }

  const to = at + dir;

  if (to < 0 || to >= count) {
    return { act: 'cross' };
  }

  return { act: 'swap', to };
}

// ────────────────────────────────────────────────────────────────── the order

/**
 * The place half of `POST /items/{id}/move`'s body — `movePayload()`
 * (`list-dnd.js:83-119`), and every key of it that names WHERE.
 *
 * ⚠️ NO `position`. See this file's own docblock: the header of that function
 * still promises one and its body has not sent one since the index retired.
 */
export type MineMovePlace = { at: 'start' } | { after_id: string | null; before_id: string | null };

/**
 * `ordered` with `id` carried to `toIndex` — `sectionDrag.ts`'s own
 * `moveSectionTo()`, applied to rows.
 *
 * ⚠️ `toIndex` IS THE INDEX IT ENDS AT, not the one it was dropped in front of,
 * so splicing out first and back in at exactly that index is the identity for a
 * drop onto a row's own place.
 *
 * An id that is not in `ordered` answers with the list unchanged rather than
 * appending it — a cross-group drop uses {@link insertRowAt} instead, and
 * inventing a place for a row the group no longer holds is how a reorder posts
 * an id the board does not have.
 */
export function moveRowTo(input: { ordered: readonly string[]; id: string; toIndex: number }): string[] {
  const from = input.ordered.indexOf(input.id);

  if (from === -1) return input.ordered.slice();

  const next = input.ordered.slice();

  next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, input.toIndex)), 0, input.id);

  return next;
}

/**
 * `ordered` with `id` put in at `index` — the arriving half of a cross-group
 * drop, where {@link moveRowTo} deliberately does nothing.
 *
 * An id already in the list is MOVED rather than doubled: a caller that has
 * mis-read which group a row is in must not be able to draw it twice.
 */
export function insertRowAt(ordered: readonly string[], id: string, index: number): string[] {
  const without = ordered.filter((each) => each !== id);

  without.splice(Math.max(0, Math.min(without.length, index)), 0, id);

  return without;
}

/**
 * Where a drop that landed between these two MOUNTED rows sits in the group's
 * WHOLE order, or null when neither of them says.
 *
 * ⚠️ THIS IS THE WINDOWING TRANSLATION, AND IT HAS NO VANILLA. `list-dnd.js`
 * has every row of a section in the document and reads the slot straight off
 * it (`indexIn(sectionRows(...))`, `:290-300`); a windowed list has a slice.
 * What the pointer CAN always name is the row above it and the row below it,
 * because both were under it — so the pair locates the drop inside the caller's
 * own array and nothing is counted over the mounted handful.
 *
 * @param ordered The destination group's ids, the moved row NOT among them.
 * @param afterId The mounted row immediately above the drop, or null.
 * @param beforeId The mounted row immediately below it, or null.
 * @returns The index to insert at, or null when the pair names no row this
 *          group holds — the caller refuses rather than guessing a slot the
 *          reader never pointed at.
 */
export function indexBetween(
  ordered: readonly string[],
  afterId: string | null,
  beforeId: string | null
): number | null {
  if (afterId !== null) {
    const at = ordered.indexOf(afterId);

    if (at !== -1) return at + 1;
  }

  if (beforeId !== null) {
    const at = ordered.indexOf(beforeId);

    if (at !== -1) return at;
  }

  // ⚠️ BOTH ENDS EMPTY IS AN ANSWER ONLY FOR AN EMPTY GROUP. On a group that
  // still holds rows it means the pointer was over blank space the window is
  // standing in for — `at: 'start'` there would move the row to the head of a
  // list the reader could not see, which is `movePayload()`'s own reason for
  // refusing a drop that names no place.
  if (afterId === null && beforeId === null && ordered.length === 0) {
    return 0;
  }

  return null;
}

/**
 * The two rows a move now sits between, read off the group as it will stand —
 * `neighboursIn()` (`list-dnd.js:276-282`) over `TasksDrag.neighbourIds()`
 * (`web/drag/helpers.ts:332-359`), with `movePayload()`'s own empty-group branch folded in.
 *
 * ⚠️ READ OFF THE CALLER'S WHOLE GROUP, NOT THE DOCUMENT. `list-dnd.js` reads
 * it after the engine's insert because the document is then the destination;
 * here the document is a window onto the destination, so the array is.
 *
 * ⚠️ AND AN EMPTY PAIR SAYS `at: 'start'` RATHER THAN TWO NULLS —
 * `movePayload()`'s own branch: `{after_id: null, before_id: null}` reads as
 * "no neighbour on either side", which `required_without_all` cannot tell from
 * naming no place at all, so the drop would be refused for saying nothing.
 *
 * ⚠️ AN ID-LESS ROW IS STEPPED OVER, NOT STOPPED AT — `neighbourIds()`'s own
 * rule, which in an array of ids is the empty string: a row created offline has
 * no id yet, and a drop beside one still names the real pair around it.
 *
 * @returns null when `movedId` is not in the group at all — `neighbourIds()`'s
 *          own answer for that case, and not the same answer as "both ends".
 */
export function neighboursIn(ordered: readonly string[], movedId: string, toIndex: number): MineMovePlace | null {
  const landed = insertRowAt(ordered, movedId, toIndex);
  const at = landed.indexOf(movedId);

  if (at < 0) {
    return null;
  }

  let after: string | null = null;
  let before: string | null = null;

  for (let i = at - 1; i >= 0; i--) {
    if (landed[i] !== '') {
      after = landed[i];

      break;
    }
  }

  for (let i = at + 1; i < landed.length; i++) {
    if (landed[i] !== '') {
      before = landed[i];

      break;
    }
  }

  if (after === null && before === null) {
    return { at: 'start' };
  }

  return { after_id: after, before_id: before };
}

/** Do these two lists name the same rows in the same places? What a rollback is gated on — `sectionDrag.ts`'s own `sameGroupOrder()`. */
export function sameRowOrder(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null || b === null) return a === b;

  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/** The least a group has to be for {@link applyRowPlan} to place its rows. */
export interface MineOrderableRow {
  id: number;
}

/** The least a group has to be for {@link applyRowPlan} to reorder it. */
export interface MineOrderableGroup {
  key: string;
  rows: readonly MineOrderableRow[];
}

/**
 * `rows`, in `order`'s order — `sectionDrag.ts`'s own `orderGroupsBy()`,
 * applied to rows and keyed on the id as a STRING, because every id the DOM and
 * the payloads deal in is one.
 *
 * Anything `order` does not name keeps its own relative place at the end,
 * answering with every row present rather than with a hole.
 */
export function orderRowsBy<T extends MineOrderableRow>(rows: readonly T[], order: readonly string[]): T[] {
  const at = new Map(order.map((id, index) => [id, index]));
  const last = order.length;

  return rows
    .map((row, index) => ({ row, rank: at.get(String(row.id)) ?? last + index }))
    .sort((one, other) => one.rank - other.rank)
    .map((entry) => entry.row);
}

/**
 * What one optimistic move restates: the whole row order of every group it
 * touched, by group key — the destination, and on a cross-group move the source
 * as well.
 */
export type MineRowPlan = Readonly<Record<string, readonly string[]>>;

/**
 * The caller's groups with a pending move applied, or the caller's groups
 * unchanged when the plan no longer describes this list.
 *
 * ⚠️ THE SET, NOT THE ORDER, IS WHAT THE PLAN IS KEPT AGAINST —
 * `useMineSections.ts`'s own rule for a section reorder, and the reason is the
 * same: a redraw that brings the same rows back is the server agreeing (or not
 * yet knowing) about a move this reader has already made, and the local order
 * stands; a redraw that brings a DIFFERENT set is a new list, and a plan drawn
 * for the old one would place rows by an arrangement made for something else.
 * The set is taken across ALL the groups the plan names at once, because a
 * cross-group move takes a row out of one and puts it in another — asking each
 * group on its own would call every such move a changed list.
 */
export function applyRowPlan<T extends MineOrderableGroup>(groups: readonly T[], plan: MineRowPlan | null): T[] {
  if (plan === null) {
    return groups.slice();
  }

  const keys = Object.keys(plan);
  const touched = groups.filter((group) => keys.includes(group.key));

  if (touched.length !== keys.length) {
    return groups.slice();
  }

  const known = new Map<string, T['rows'][number]>();

  touched.forEach((group) => {
    group.rows.forEach((row) => known.set(String(row.id), row));
  });

  const wanted = new Set(keys.flatMap((key) => plan[key].map(String)));

  if (wanted.size !== known.size || ![...wanted].every((id) => known.has(id))) {
    return groups.slice();
  }

  return groups.map((group) => {
    const order = plan[group.key];

    if (order === undefined) return group;

    const rows = order
      .map((id) => known.get(String(id)))
      .filter((row): row is T['rows'][number] => row !== undefined);

    // ⚠️ ONE CAST, AND ONLY BECAUSE OF `rows`. Every other key comes through
    // the spread untouched and keeps its own type; TypeScript cannot prove that
    // a spread of a generic with one key replaced is still that generic, and
    // widening the constraint until it could would mean this file naming
    // `MineListGroupShape`, which belongs to another tier.
    return { ...group, rows } as T;
  });
}
