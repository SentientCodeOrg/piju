/**
 * `/mine`'s board — a column dragged into a new place among its siblings —
 * `web/drag/engine.ts` over markup React owns, plus the write a drop means. The vanilla
 * this ports is `board-columns.js` (212 lines), in full: engine and write in
 * one file, the same shape `cardDrag.ts`'s own docblock explains for the
 * identical reason `board-columns.js:4-9` states — this reorders the same
 * `sections.rank` the list's headings and the settings screen write, and
 * there is nothing to split into a second hook.
 *
 * ⚠️ `requireHandle: true` IS WHAT KEEPS THE TWO BOARD ENGINES APART. This
 * file and `cardDrag.ts` both bind `#tasks-board` — `board-columns.js:23-26`:
 * "A column CONTAINS `board-dnd.js`'s cards; without it a mouse press on a
 * card would start THIS engine as well and dragging a task between columns
 * would reorder the columns." Reproduced verbatim: a mouse may start a card
 * drag from anywhere on the card (no `requireHandle` in `cardDrag.ts`), but
 * a column drag needs a real handle — the grip, or (mouse only) the whole
 * draggable head — every time.
 *
 * ⚠️ NO `preview`, LIVE UNDER THE POINTER — `board-columns.js:203-207`: "a
 * column visibly crossing its neighbour is the clearest thing this can
 * say." Same board, same reasoning as `cardDrag.ts`'s own divergence from
 * `sectionDrag.ts`.
 *
 * ⚠️ `onDrop` TAKES NONE OF `web/drag/engine.ts`'s FOUR ARGUMENTS — `board-columns.js
 * :208-210`'s own `function () { return save(); }`. Unlike a card crossing
 * into a DIFFERENT `MineBoardColumn`'s subtree, a column reordering among
 * its SIBLINGS never leaves the parent `#tasks-board` React itself renders,
 * so there is no cross-subtree relocation for React's reconciler to trip
 * over. `saveMineColumnOrder()` below re-reads the board's own DOM order —
 * already correct, because `web/drag/engine.ts` moved the column there live — and
 * simply posts it, exactly as vanilla does. AND THAT IS WHY THIS FILE NEVER
 * `restore()`s a node, where `cardDrag.ts` always does: as long as the
 * columns React draws keep coming from a STABLE key order (this page's own
 * `sections`, unchanged until a real redraw), React's own reconciliation for
 * an unmoved key list never touches child DOM order on an unrelated
 * re-render — the live drag's own `insertBefore`s simply stand, the same way
 * a jQuery plugin's raw DOM edits survive a React re-render around them as
 * long as the surrounding list's own keys do not reorder. `BoardHost` is
 * built on that guarantee: it derives column order from `page.sections`
 * every render rather than keeping a second, parallel "column order" state
 * that could itself disagree with what the drag just did.
 *
 * ⚠️ THE WRITE — `board-columns.js:93-117`'s `save()`, through the CANONICAL
 * URL rather than the source's own:
 *
 *     POST /spaces/{spaceId}/sections/reorder
 *     { section_ids: number[] }
 *
 * `board-columns.js:104` posts to `'/' + window.TASKS_SPACE_ID +
 * '/sections/reorder'` — no `/spaces/` segment. It still works on the Blade
 * page only because of the catch-all `Route::post('/{space}/{tail}', …)` at
 * `routes/app.php:2618-2621`, a 308 redirect that preserves method and body
 * and that `fetch()` follows transparently — described in its own comment
 * there as "legacy". The REGISTERED route is `POST
 * /spaces/{space}/sections/reorder` (`routes/app.php:2486-2487`,
 * `SpacePath::PREFIX = '/spaces'`); this port builds that URL directly
 * rather than taking the redirect hop the legacy form needs.
 *
 * ⚠️ `section_ids` IS EVERY `MINE_BOARD_COLUMN_SELECTOR` match's id, IN DOM
 * ORDER (the drag caller) OR IN THE CALLER'S OWN ORDER (the button caller —
 * see N3, below), filtered to `raw !== '' && isFinite(id) && id > 0` —
 * `orderOf()` (`board-columns.js:54-70`) ported as `realSectionId()` below,
 * applied by both `mineColumnOrderOf()` (the DOM) and
 * `sectionIdsFromHideKeys()` (an already-computed order). `Number('')` is
 * `0`, which is somebody's real section id nowhere and a falsy value
 * everywhere, so the empty string is refused AS A STRING first, exactly as
 * `web/drag/helpers.ts` itself reads a row's id.
 *
 * ⚠️ NO `X-Offline-Queue`. `offline-commands.js`'s registry
 * (`task.complete/reopen/create/update/move/delete/schedule/assign/labels`,
 * `space.pin`, `comment.create`) has no `section`/board-reorder command at
 * all — offline, this write simply fails and the browser's own automatic
 * `refusedDrop()` restore takes over. Not an omission: stated so a later
 * reader does not add the header on the belief every board write carries
 * one.
 *
 * ⚠️ THE WRITE ITSELF IS ONE FUNCTION, `postSectionOrder()`, SHARED BY TWO
 * PUBLIC CALLERS — `board-columns.js:122-127`'s own rule, "the order is
 * written in one place". `saveMineColumnOrder(board, spaceId)` is the drag
 * engine's own caller (below): it re-reads `#tasks-board`, because `web/drag/engine.ts`
 * already moved the column there live and re-reading is what makes that
 * order correct. `saveMineColumnOrderFor(ids, spaceId)` is `useMineLanes.ts`
 * (batch C)'s Move left/right: it has ALREADY computed the new order (see
 * this file's own top docblock on N3) and must not ask this file to
 * re-derive it from a DOM a button press never touched. Two doors, one write.
 *
 * ⚠️ RESPONSE READ-BACK — `board-columns.js:108-115`: `!ok || !success` →
 * throw, so `web/drag/engine.ts`'s own `refusedDrop()` restores the column to its
 * `pointerdown` origin and toasts `move_failed`. The resolved body is
 * otherwise unused — there is nothing else on it to read.
 *
 * ⚠️ NO ALT+ARROW, NO KEYBOARD BINDING OF THIS FILE'S OWN. `board-columns.js`
 * registers no `keydown` at all; Move left/right are ordinary buttons
 * (native Enter/Space), not a binding this file owns. Escape is `web/drag/engine.ts`'s,
 * on `document`, capture phase, and cancels with no write — nothing to wire
 * here.
 *
 * ⚠️ `enable()` REGISTERS FIVE ANONYMOUS CONTAINER LISTENERS IT NEVER
 * REMOVES (`web/drag/engine.ts:826,834,1106,1316,1452` — `dragstart`, `pointerdown`,
 * `pointermove`, `pointerup`, `pointercancel`). There is no teardown; the
 * `ARMED` `WeakSet` below is the only defence, so this file arms `#tasks
 * -board` exactly once for its life.
 *
 * ⚠️ THE SELECTORS ARE ATTRIBUTES — L4/L12/C5, stage 3's own fix round.
 * `MINE_BOARD_COLUMN_SELECTOR` and its three siblings below used to be
 * `board-columns.js`'s own literal class strings (`.tasks-column[data-
 * section-id]…`, `.tasks-column-grip`, `.tasks-column-head.is-draggable`),
 * copied straight from the vanilla source; `packages/ui/primitives.tsx`
 * exposes no `className` at all, so none of them could ever match a real
 * board and this engine was armed over nothing — see `cardDrag.ts`'s own top
 * docblock for the fuller account, which applies here unchanged. The
 * contract's own §0 vocabulary is what the four selectors below match now,
 * against `MineBoardColumn.tsx`'s own `dataSet`; this file's test suite
 * renders the REAL `MineBoardView` and asserts each one matches at least one
 * node.
 *
 * ⚠️ `saveMineColumnOrderFor()` IS THE FIX FOR N3, A LIVE WRITE WITH A WRONG
 * BODY — a DIFFERENT bug from the dead selectors above, found only once
 * those were fixed enough to actually exercise this path. `useMineLanes.ts`'s
 * Move left/right ALREADY COMPUTES the new order (it has to, to put the
 * moved column in its new DOM position for the SAME commit) and then, in the
 * first draft of this round, threw that array away and asked
 * `saveMineColumnOrder()` to re-derive it by re-reading `#tasks-board` —
 * which, at the moment a button (not a drag) is pressed, has not been
 * touched by anything, so `mineColumnOrderOf()` read the board's UNCHANGED
 * order. That is not even the interesting failure: `ReorderSectionsRequest`
 * is `['required','array']`, and Laravel does not distinguish "an empty
 * array" from "narrowed to nothing" — a filtered-out or otherwise-empty read
 * posts `{section_ids: []}`, which the validator refuses as 422, which
 * `useMineLanes.ts` then rolls back and flashes as a failure the reader did
 * nothing to cause. `saveMineColumnOrderFor()` below takes the ALREADY-
 * COMPUTED order directly and posts it, never touching the DOM at all — the
 * drag engine's own `onDrop` (below) keeps re-reading `#tasks-board` through
 * `saveMineColumnOrder()`, because THAT caller has no order of its own to
 * hand over; `web/drag/engine.ts` moved the DOM live and re-reading it is what makes
 * that caller correct in the first place. One write (`postSectionOrder()`),
 * two ways to arrive at the id list.
 */

import { enableDrag } from '../../seams';
import { t } from '../../t';
import { post } from '../../write';

/**
 * What may be dragged: a section's own column, never the unsectioned bucket
 * — the attribute twin of `board-columns.js:34-42`'s own `COLUMN_SELECTOR`.
 * `data-section-id=""` IS the unsectioned bucket and has no row in
 * `sections`, so there is no id to send and no order to write; a derived
 * bucket (`?group=` other than `section`) carries no `data-section-id`
 * attribute at all, which is what keeps this selector matching nothing on a
 * board grouped by anything else.
 *
 * ⚠️ THE `[data-mine-board-column]` PREFIX IS LOAD-BEARING — C2. The foot
 * "+ Add task" button (`MineBoardColumn.tsx`'s own `data-section-id` on the
 * button itself, faithful to `board.blade.php:624`) ALSO carries
 * `data-section-id`, so a bare `[data-section-id]:not([data-section-id=""])`
 * would match it too and feed a button into `mineColumnOrderOf()`. Blade's
 * own selector is safe only because it is prefixed `.tasks-column`; this one
 * needs the identical prefix, in attributes.
 */
export const MINE_BOARD_COLUMN_SELECTOR = '[data-mine-board-column][data-section-id]:not([data-section-id=""])';

/** The board itself — columns reorder among themselves and have nowhere else to go. One zone, so `web/drag/engine.ts`'s `accepts` option has nothing to say here. Unchanged: `#tasks-board` is a real DOM `id`, not a class. */
const MINE_BOARD_ZONE_SELECTOR = '#tasks-board';

/** A finger's only way in — `MineBoardColumn.tsx`'s own `data-mine-column-grip`, so the strip above it keeps its own scroll. */
const MINE_BOARD_COLUMN_GRIP_SELECTOR = '[data-mine-column-grip]';

/** A mouse's way in: the whole draggable head — every board a reader arrives from moves a column by its title. `data-mine-column-draggable` is written only while `columnMoves` holds (`MineBoardColumn.tsx`'s own gate), the attribute twin of Blade's `.is-draggable`. */
const MINE_BOARD_COLUMN_HEAD_SELECTOR = '[data-mine-column-draggable]';

/** Stays first: the unsectioned bucket is a column, not a section, and nothing may be dropped before "no section". */
const MINE_BOARD_UNSECTIONED_SELECTOR = '[data-mine-board-column][data-section-id=""]';

/** Containers whose column engine is registered — this file's OWN set; see its top docblock on why it is not shared with `cardDrag.ts`. */
const ARMED = new WeakSet<Element>();

/** The latest `send` for a container, re-read on every drop rather than closed over at arm time. */
const HANDLERS = new WeakMap<Element, { send(ids: number[]): Promise<void> }>();

/** The load that is arming a container right now — recorded synchronously, before the `import()`'s own await. */
const ARMING = new WeakMap<Element, Promise<boolean>>();

/**
 * A raw `data-section-id` value — or a `useMineLanes.ts` `hideKey`, the
 * IDENTICAL string for a real section (`String(section.id)`, `BoardHost
 * .tsx`'s own `buildMineBoardColumns()`) — to a positive integer, or `null`
 * when it names no real section. `orderOf()`'s own per-item filter
 * (`board-columns.js:59-64`), pulled out so `mineColumnOrderOf()` (reading
 * the DOM) and `sectionIdsFromHideKeys()` (reading an already-computed order)
 * apply the identical rule without one calling the other. `Number('')` is
 * `0`, which is somebody's real section id nowhere and a falsy value
 * everywhere, so the empty string (the unsectioned bucket's own key) is
 * refused AS A STRING first, exactly as `web/drag/helpers.ts` itself reads a row's id.
 */
function realSectionId(raw: string | null): number | null {
  if (raw === null || raw === '') {
    return null;
  }

  const id = Number(raw);

  // `!== 0`, not `> 0`: the desktop names a section it has not synced yet by `-seq`.
  return Number.isInteger(id) && id !== 0 ? id : null;
}

/**
 * Every section column's id, in current DOM order — `orderOf()`
 * (`board-columns.js:54-70`) ported unchanged. Pure and exported so the
 * arithmetic is testable without arming a real drag. The drag engine's OWN
 * caller (`saveMineColumnOrder()` below): a live drag has already moved the
 * DOM, and re-reading it is what makes this correct.
 */
export function mineColumnOrderOf(board: ParentNode): number[] {
  const ids: number[] = [];

  for (const column of board.querySelectorAll(MINE_BOARD_COLUMN_SELECTOR)) {
    const id = realSectionId(column.getAttribute('data-section-id'));

    if (id !== null) {
      ids.push(id);
    }
  }

  return ids;
}

/**
 * Every REAL section id, in order, out of a full `hideKey` list —
 * `useMineLanes.ts`'s own case, N3's fix: that hook already knows the order
 * a Move press just computed (`fullOrder`, every lane's `hideKey`, the
 * unsectioned bucket's own `''` included) and must not ask this file to
 * re-derive it from a DOM a button press never touched. Applies the
 * identical filter `mineColumnOrderOf()` does, over an array instead of a
 * live `NodeList`.
 */
export function sectionIdsFromHideKeys(hideKeys: readonly string[]): number[] {
  const ids: number[] = [];

  for (const key of hideKeys) {
    const id = realSectionId(key);

    if (id !== null) {
      ids.push(id);
    }
  }

  return ids;
}

/**
 * The write both callers share — `save()` (`board-columns.js:93-117`)
 * ported, through the canonical URL (this file's own top docblock). Neither
 * public function below re-implements this; each only decides WHERE the id
 * list comes from.
 *
 * @throws on a refused write, so a caller driving `web/drag/engine.ts` can let it
 *         propagate into `refusedDrop()`, and a caller that is NOT (a button
 *         press) can catch it and flash — `board-columns.js` itself has only
 *         the one caller, so this is a widening this port makes on purpose.
 */
async function postSectionOrder(ids: readonly number[], spaceId: number | string): Promise<void> {
  const result = await post(`/spaces/${spaceId}/sections/reorder`, { section_ids: ids });

  if (result.kind === 'refused') {
    // ⚠️ `t('move_failed')`, NEVER A BARE ENGLISH LITERAL — N18. This batch's
    // own earlier draft threw `'reorder refused'`, which is what
    // `result.error`'s OWN fallback becomes the instant the server has
    // nothing specific to say — an untranslated string reaching
    // `useMineLanes.ts`'s `flash()` (and `web/drag/engine.ts`'s own `refusedDrop()`
    // toast) every time, so that hook's OWN `t('move_failed')` fallback
    // could almost never fire. See `cardDrag.ts`'s identical fix.
    throw new Error(result.error ?? t('move_failed'));
  }
}

/**
 * Read the board's own section columns, in DOM order, and post that whole
 * order — the drag engine's own caller (`onDrop` below). See this file's own
 * top docblock: a live drag has already reordered the DOM, so re-reading it
 * is correct here in a way it is not for a button press.
 */
export async function saveMineColumnOrder(board: ParentNode, spaceId: number | string): Promise<void> {
  return postSectionOrder(mineColumnOrderOf(board), spaceId);
}

/**
 * Post an ALREADY-COMPUTED order directly, never touching the DOM —
 * `useMineLanes.ts`'s Move left/right, N3's fix. See this file's own top
 * docblock for the failure this replaces: re-reading `#tasks-board` at the
 * moment a button (not a drag) is pressed found the board unchanged, and
 * posted `{section_ids: []}` once the unsectioned bucket and every put-away
 * lane were filtered out — a `required`, `array` field Laravel treats as
 * absent, refused as a 422 the reader did nothing to cause.
 *
 * @param hideKeys Every lane's `hideKey`, in the NEW order — `useMineLanes
 *        .ts`'s own `pendingOrder`/`fullOrder`, unsectioned bucket and
 *        derived buckets included. Filtered down to real section ids here,
 *        the identical rule `mineColumnOrderOf()` applies to the DOM.
 */
export async function saveMineColumnOrderFor(hideKeys: readonly string[], spaceId: number | string): Promise<void> {
  return postSectionOrder(sectionIdsFromHideKeys(hideKeys), spaceId);
}

/**
 * Register the column engine over one board, once — the same arm-once
 * `WeakSet`/`WeakMap` discipline `sectionDrag.ts`/`cardDrag.ts` keep, minus
 * a `HANDLERS` map: this engine's `onDrop` takes no per-caller callback at
 * all (`saveMineColumnOrder()` is the whole of it), and `spaceId` cannot
 * change under a mounted board, so there is nothing here that goes stale
 * between one arm and the next the way a closed-over callback would.
 *
 * `seams.ts`'s `DragOptions` types only `container, itemSelector,
 * zoneSelector, handleSelector?, requireHandle?, preview?, onDrop` —
 * `mouseHandleSelector`, `axis` and `headerSelector` are real options of
 * `web/drag/engine.ts` it does not list. Built as a `const` and passed BY NAME
 * rather than as a fresh literal, the workaround `sectionDrag.ts:435-442`
 * already uses: TypeScript's excess-property check fires only on an object
 * literal AT THE CALL SITE, never on an already-typed variable passed by
 * reference.
 */
export function armMineColumnDrag(container: HTMLElement, spaceId: number | string): Promise<void> {
  return armColumnDrag(container, { send: (ids) => postSectionOrder(ids, spaceId) });
}

/**
 * The column engine over one board, with the one write a drop means.
 *
 * ⚠️ `send` IS REQUIRED — `cardDrag.ts`'s split (`armCardDrag`): an optional
 * one would draw grips that quietly wrote nothing. It is handed the board's
 * section ids in their new DOM order and throws to refuse; the web's is
 * {@link armMineColumnDrag}'s post, the desktop's a queued `section.reorder`.
 * Re-read on every drop, like the card engine's handlers.
 */
export async function armColumnDrag(container: HTMLElement, handlers: { send(ids: number[]): Promise<void> }): Promise<void> {
  HANDLERS.set(container, handlers);

  if (ARMED.has(container)) {
    return;
  }

  const already = ARMING.get(container);

  if (already !== undefined) {
    await already;

    return;
  }

  // The engine's own chunk: its module body publishes `window.TasksDrag`.
  const loading = import('../../drag/engine').then(
    () => true,
    () => false
  );

  ARMING.set(container, loading);

  const loaded = await loading;

  if (!loaded) {
    // A failed load is not cached — the same rule `sectionDrag.ts`/`cardDrag.ts` keep, and for the identical reason.
    ARMING.delete(container);

    return;
  }

  ARMED.add(container);

  const options = {
    container,
    itemSelector: MINE_BOARD_COLUMN_SELECTOR,
    zoneSelector: MINE_BOARD_ZONE_SELECTOR,
    handleSelector: MINE_BOARD_COLUMN_GRIP_SELECTOR,
    mouseHandleSelector: MINE_BOARD_COLUMN_HEAD_SELECTOR,
    requireHandle: true,
    axis: 'x',
    headerSelector: MINE_BOARD_UNSECTIONED_SELECTOR,
    onDrop: (): Promise<void> => HANDLERS.get(container)!.send(mineColumnOrderOf(container)),
  };

  enableDrag(options);
}
