/**
 * `/mine`'s board — a card dragged from one column's dropzone into another,
 * or reordered within its own — `web/drag/engine.ts` over markup React owns, plus the
 * one write a drop means.
 *
 * The vanilla this ports is `board-dnd.js` (304 lines) in full: unlike
 * `list-sections.js`/`list-dnd.js` (ported as an ENGINE file plus a separate
 * state-and-write hook — `sectionDrag.ts` + `useMineSections.ts`,
 * `rowDrag.ts` + `useMineRowMove.ts`), `board-dnd.js` keeps the engine and
 * the write in ONE file, because a board card's move is one fact
 * (`section_id`) and one pair (`after_id`/`before_id`) with no sub-tree, no
 * cross-board reparenting and no nest gesture to split out. This file keeps
 * that shape rather than inventing a second hook nobody else needs.
 *
 * ⚠️ THE SELECTORS ARE ATTRIBUTES, NEVER BLADE'S CLASSES — L4/L12/C5, stage
 * 3's own fix round, and the worst defect either engine shipped with: the
 * FIRST draft of this file armed `web/drag/engine.ts` on
 * `.tasks-column:not(.tasks-column--assigned) .tasks-card` /
 * `.tasks-dropzone`, copied straight from `board-dnd.js` itself, and
 * `packages/ui/primitives.tsx` exposes no `className` on anything — checked
 * directly, the word does not occur in the file. `web/drag/engine.ts` throws nothing
 * when a selector matches nothing (`event.target.closest(itemSelector)`
 * returns `null` and the handler returns), so the engine was armed, the
 * listeners were bound, and no gesture could ever start — and 85 tests
 * passed over it, because every one of them built its OWN fixture DOM out of
 * the same Blade classes the source used, so the fixture and the source
 * agreed about a selector that could never match a real board. The stage-3
 * fix contract's own §0 is the vocabulary now: this file's two selectors
 * below match `MineBoardColumn.tsx`'s own `dataSet` — `data-mine-board-column`
 * (every column) plus `data-mine-assigned` (the assigned arm only) for the
 * item/handle, `data-tasks-dropzone` for the zone — and this file's own test
 * suite renders the REAL `MineBoardView` and asserts each one matches at
 * least one node, because a selector that matches nothing is otherwise
 * indistinguishable from a working one.
 *
 * ⚠️ NO `preview`, WHERE `sectionDrag.ts`/`rowDrag.ts` BOTH USE ONE — a real
 * divergence from the list's own ports, disclosed rather than smuggled.
 * Those two exist for WINDOWING: a live per-frame `insertBefore` fights
 * `WindowedMineList`'s spacer arithmetic, because the window is drawn INSIDE
 * group boxes that themselves must not move. The board is not windowed —
 * every column and every card is always mounted — and `web/drag/engine.ts:20-26`'s own
 * words are the board's: a card crossing a column IS its own feedback. This
 * port follows vanilla: the card moves live, under the pointer, exactly as
 * `board-dnd.js:202-303` arms it.
 *
 * ⚠️ THE CARD IS ITS OWN HANDLE (`board-dnd.js:165`, `HANDLE_SELECTOR`).
 * `itemSelector` and `handleSelector` are the identical string, deliberately
 * narrower than `.tasks-card`: My tasks draws a last column of work assigned
 * to the reader on OTHER people's boards (`.tasks-column--assigned`), and
 * this engine must never arm a drag with nowhere to drop it — see
 * `MINE_BOARD_CARD_SELECTOR`'s own docblock. `web/menu/row.ts:754` re-declares
 * this exact string so a 300ms drag hold stands down the 500ms long-press
 * menu; this file does not touch that coupling, only states it.
 *
 * ⚠️ READ THE `data-*` FACTS FIRST, `restore()` THE NODE SECOND, THEN REPORT
 * UP — `sectionDrag.ts:474-491`'s own idiom, and the reason transfers even
 * though the board keeps no ghost. `web/drag/engine.ts`'s live gesture already moved the
 * card into a DIFFERENT REACT SUBTREE than the one it started in (one
 * `MineBoardColumn` instance's dropzone to another's) by the time `onDrop`
 * runs. React's reconciler still believes the card is a child of the OLD
 * column at that instant; undoing the raw move before handing control back
 * is what keeps React's fiber tree and the actual DOM agreeing about
 * structure at the moment React is asked to do the real move, `onCardMoved`
 * below, from ITS OWN state — exactly the "single account of where the card
 * is, rather than one of two" `sectionDrag.ts` states for a section box.
 * Skipping this (leaving the node where the live drag left it) does not just
 * risk a visual flicker on a refused write; it risks a genuinely INVALID
 * reconciliation on an accepted one, because React would try to reconcile a
 * "new" child into the destination column while the browser DOM already
 * holds the node there, unannounced.
 *
 * ⚠️ `neighbours` IS TAKEN STRAIGHT FROM `onDrop`'s OWN ARGUMENT, NOT
 * RECOMPUTED — `stage3-explore-drag.md` §8's own finding. `rowDrag.ts`'s
 * `mountedPair()` exists only because (a) the list's row wrapper carries
 * `data-mine-row-for`, not the `data-task-id` `web/drag/helpers.ts:288-296`'s
 * `neighbourIds()` reads, and (b) the list is windowed, so not every row is
 * mounted to read a neighbour off. Neither applies here: a board card is
 * always `[data-task-row][data-task-id]`, mounted, which is exactly what
 * `neighbourIds()` already produces — so the hand-rolled version is not
 * needed and is not built.
 *
 * ⚠️ THE WRITE, `board-dnd.js:245-266` PLUS `movePayload()` `:76-105`:
 *
 *     /mine             POST /mine/items/{taskId}/place   X-Offline-Queue: 1
 *     /spaces/{space}   POST /items/{taskId}/move          X-Offline-Queue: 1
 *     { section_id: number|null, at?: 'start',
 *       after_id?: string|null, before_id?: string|null,
 *       space_id?: number }   ← the board endpoint only, and never optional there
 *
 * ⚠️ `place`, NOT `/items/{id}/move`, **ON `/mine`** — AND THE SURFACE IS WHAT
 * DECIDES, `minePlacement.ts`. The columns on `/mine`'s board are the READER'S
 * sections, and a card in one of them can be a task on anybody's board —
 * dropping it writes `mine_links`, `(user_id, task_id)` with no tenant, which
 * is the only table that can hold that place (`/items/{id}/move` writes
 * `space_links`, composite-FK'd to `(task_id, tenant_id)`, and refuses a task
 * from another workspace outright).
 * dev-docs/2026-09-13-pijuapp-one-my-tasks.md §6.2. A person-scoped write has
 * no board to name, so `movePayload()`'s conditional `space_id` has nothing to
 * say there and this file sends none.
 *
 * ⚠️ ON `/spaces/{space}` IT IS `/items/{id}/move` AND `space_id` COMES BACK —
 * `board-dnd.js:245-266` verbatim. A board column is a `space_links` section,
 * `MineVocabulary::place()` validates `section_id` against the reader's PERSONAL
 * board and 422s for any other, and the unsectioned bucket (`section_id: null`)
 * passes that check and writes a personal row nobody on the board can see. The
 * placement is taken from `handlers.placement` per drop rather than decided
 * here, so this file states the rule once and infers nothing.
 *
 * `section_id` is ALWAYS present: `''`/`null`/`undefined` (the unsectioned
 * bucket's own `data-section-id` value, and an absent attribute) become
 * `null`; anything else is `Number(raw)`. `at: 'start'` fires ONLY when
 * `neighbours` names an EMPTY column (`after_id === null && before_id ===
 * null`); a non-null, non-empty pair sends `after_id`/`before_id` instead,
 * either half independently nullable; a `null` `neighbours` (the engine
 * could not find the dropped card in its own zone — a concurrent-redraw
 * race) sends NEITHER — `web/drag/engine.ts`'s own "say nothing rather than both ends"
 * rule (`web/drag/engine.ts:162-163`).
 *
 * ⚠️ `position` IS NEVER SENT — the trap `board-dnd.js`'s OWN docblock sets
 * for a port written from the comment instead of the code.
 * `movePayload()`'s header (`:60-74`) still promises "`position` is still
 * sent, unchanged" and even carries `@param {number} position`; the function
 * signature two lines later, and the whole body, has no such parameter and
 * writes no such key. `mineRowOrder.ts`'s own docblock names the identical
 * staleness for the list's twin. Corroborated server-side:
 * `MoveTaskRequest::rules()` has no `position` key at all — "retired at
 * stage 3.6". `mineCardMovePayload()` below sends what the CODE sends.
 *
 * ⚠️ THE RESPONSE READ-BACK ORDER, `board-dnd.js:267-301`, through
 * `web/write.ts`'s `post()` rather than a raw `fetch` (its own `WriteResult`
 * union already encodes vanilla's three-way split — `queued` checked before
 * `ok`, `ok` requiring BOTH `response.ok` and `payload.success === true`):
 *   1. `result.kind === 'refused'` → **throw**, so `web/drag/engine.ts`'s own
 *      `refusedDrop()` restores the card to the `{parent,next}` it recorded
 *      at `pointerdown` (a SEPARATE, automatic mechanism from this file's own
 *      `restore()` above — redundant here since this file already put the
 *      node back, but harmless) and toasts `move_failed`.
 *   2. `result.kind === 'queued'` → mark the task pending and STOP,
 *      DELIBERATELY NOT reading `completed` — `board-dnd.js:276-281`:
 *      toggling on the ABSENCE of `completed` "would strike a done card back
 *      through on any drag, and un-strike one dropped into Done."
 *   3. otherwise → report `body.completed` up, the one visual fact this
 *      screen defers to the server rather than assuming from the drop.
 *
 * ⚠️ `markTaskPending()`, NOT `window.TasksOffline.markPending(card)` —
 * `web/seams.ts`'s own docblock on the pair: "`markPending` (an ELEMENT) and
 * `markPendingTask` (an ID) are the same act on two different handles; a
 * React row is not a `[data-task-id]` node… so the id form is the only one
 * reachable from here." It marks any VANILLA twin on the same document (a
 * sub-task row, say); the CARD's own pending mark is `onCardQueued`'s job,
 * reported up so `BoardHost` can hold it in a `pending` prop — a React node
 * has no class list for this file to write into, `useMineRowEdit.ts:117-121`
 * states the identical split for a row's own inline edits.
 */

import { enableDrag, markTaskPending } from '../../seams';
import { t } from '../../t';
import { type Json, type WriteResult, post } from '../../write';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';
import { MINE_PLACEMENT, minePlaceWrite, type MinePlacement } from './minePlacement';

/**
 * The card, AND the engine's own `itemSelector`/`handleSelector` — the
 * attribute twin of `board-dnd.js:165`'s `HANDLE_SELECTOR`, narrower than
 * every card on purpose. `[data-mine-assigned]` (`MineBoardView.tsx`'s own
 * assigned-arm marker) draws work from OTHER people's boards that this
 * engine must never move — it has no `[data-tasks-dropzone]` at all
 * (contract §3.2), so a card there would arm a gesture with nowhere to land.
 * The ancestor half of the selector (`:not(...)`) matches OUTSIDE a column's
 * own subtree by design: `querySelectorAll()` restricts RESULTS to
 * descendants, never the selector's own ancestry, which is why the exclusion
 * has to be stated here rather than folded into a narrower zone.
 */
export const MINE_BOARD_CARD_SELECTOR = '[data-mine-board-column]:not([data-mine-assigned]) [data-task-row]';

/**
 * The drop target — a SECTION column's own dropzone only. A derived-bucket
 * column and the assigned column both draw `[data-tasks-column-fixed]`
 * instead (contract §3.2): this engine finds no zone at all inside either,
 * so a drag started on one (impossible anyway, see the selector above) or
 * one dropped near one simply has nowhere to land.
 */
export const MINE_BOARD_DROPZONE_SELECTOR = '[data-tasks-dropzone]';

/** Where a card stood before the gesture took it — `sectionDrag.ts`'s own `Origin`. */
interface Origin {
  node: Element;
  parent: Node;
  next: Node | null;
}

/**
 * What a card drop settles on, once the DOM is already back where it was —
 * enough for `BoardHost` to move the task in ITS OWN state (the section/lane
 * it draws the card under) and enough to build the write's body.
 */
export interface MineCardDrop {
  taskId: number;
  /**
   * The DESTINATION column's raw `data-section-id` — `''` for unsectioned,
   * a section id as a string otherwise. Never absent: a card can only be
   * dropped on a `[data-tasks-dropzone]`, and only a section column draws
   * one.
   */
  sectionId: string;
  /** The pair the card now sits between, straight from `web/drag/engine.ts`'s own argument. `null` when the engine could not resolve one — see this file's own docblock on `withNeighbours`. */
  afterId: string | null;
  beforeId: string | null;
}

export interface MineCardDragHandlers {
  /**
   * The move landed. `BoardHost` re-lanes the task in its own optimistic
   * state from this alone — see this file's own top docblock on why the DOM
   * is already restored by the time this fires.
   */
  onCardMoved(drop: MineCardDrop): void;
  /** The write is sitting in the outbox — mark the task pending. */
  onCardQueued?(taskId: number): void;
  /** The write answered, and did not queue — the one fact this screen defers to the server rather than assumes from the drop. */
  onCardCompleted?(taskId: number, completed: boolean): void;
  /**
   * The write was refused, AFTER `web/drag/engine.ts`'s own `refusedDrop()` has already
   * restored the card and toasted `move_failed` — optional, for a caller
   * that wants to know rather than a second toast.
   */
  onCardRefused?(taskId: number, error: string | null): void;
  /**
   * WHICH SURFACE THIS BOARD IS, and therefore which endpoint a drop writes —
   * `minePlacement.ts`, and see this file's own top docblock on why `/mine`'s
   * answer is the personal one.
   *
   * ⚠️ IT RIDES ON THE HANDLERS RATHER THAN ON `armMineCardDrag()`'s OWN
   * ARGUMENT LIST, WHICH IS WHERE `spaceId` USED TO SIT — and that is the fix
   * for a trap the old argument had. An engine is armed ONCE per container
   * (`ARMED`), so anything read at arm time is frozen for the life of the
   * page, while `HANDLERS` is re-set on every render and re-read on every
   * drop. A placement is a fact about the RESPONSE (a board id can change
   * under a visit that keeps the same container), so it belongs with the
   * things that stay fresh.
   *
   * ⚠️ OPTIONAL, AND ABSENT IS `/mine` — {@link MINE_PLACEMENT}, byte for byte
   * what this engine sent before the board existed.
   */
  placement?: MinePlacement;
}

/**
 * What {@link MineCardEngineHandlers.send} is handed: the drop, the column it
 * landed in (`data-lane-key` — a host drawing more than one unsectioned
 * column tells them apart by it), and the engine's own pair, `null` when it
 * could not resolve one.
 */
export interface MineCardSend extends MineCardDrop {
  laneKey: string;
  neighbours: { after_id: string | null; before_id: string | null } | null;
}

/**
 * The engine's handlers: the web's, plus the one write a drop means.
 *
 * ⚠️ `send` IS REQUIRED — `rowDrag.ts`'s split. An optional one with a default
 * would draw a draggable board that quietly wrote nothing. Its answer is read
 * back in `board-dnd.js`'s order: `refused` throws (the engine puts the card
 * back), `queued` marks it pending, anything else reports `body.completed`.
 */
export interface MineCardEngineHandlers extends MineCardDragHandlers {
  send(drop: MineCardSend): Promise<WriteResult>;
  /**
   * Whether a column takes this card — the engine offers no zone where it
   * answers false. Read at arm time for its presence (the web passes none,
   * `board-dnd.js` passes none), then fresh on every hover.
   */
  accepts?(taskId: number, laneKey: string): boolean;
}

/** Containers whose card engine is registered — see this file's own docblock on why this is a SEPARATE set from `sectionDrag.ts`'s/`columnDrag.ts`'s. */
const ARMED = new WeakSet<Element>();

/** The load that is arming a container right now — recorded synchronously, before the `import()`'s own await; see `armMineSectionDrag()`'s docblock for why. */
const ARMING = new WeakMap<Element, Promise<boolean>>();

/** The latest handlers for a container, re-read on every drop rather than closed over at arm time. */
const HANDLERS = new WeakMap<Element, MineCardEngineHandlers>();

function originOf(node: Element | null): Origin | null {
  if (node === null || node.parentNode === null) {
    return null;
  }

  return { node, parent: node.parentNode, next: node.nextSibling };
}

/**
 * Put a card back where the gesture found it — `sectionDrag.ts`'s own
 * `restore()`, verbatim including its fallback: the recorded `next` sibling
 * can be gone by the time this runs (a redraw landed mid-drag), and
 * `insertBefore` throws for an anchor that is no longer a child, so
 * appending into the right PARENT is what matters and the sibling is a
 * courtesy only.
 */
function restore(origin: Origin | null, node: Element): void {
  if (origin === null || origin.node !== node || !document.contains(origin.parent)) {
    return;
  }

  try {
    origin.parent.insertBefore(node, origin.next);
  } catch {
    try {
      origin.parent.appendChild(node);
    } catch {
      // The parent itself left in a concurrent redraw. React owns this
      // subtree and is about to redraw it from the state `onCardMoved` sets.
    }
  }
}

/**
 * The payload for one placement — `movePayload()` ported, and exported so the
 * arithmetic (the one thing that can be silently wrong) is testable without a
 * DOM. See this file's own top docblock for every rule; this function is
 * nothing more than those rules, stated once.
 *
 * ⚠️ IT STILL TAKES NO SPACE ID, AND THAT IS NOT THE SAME CLAIM AS "NO BODY
 * EVER CARRIES ONE". `space_id` is decided with the ENDPOINT, not with the
 * arithmetic — `minePlaceWrite()` answers both together so neither can be sent
 * without the other (`board-dnd.js:76-85`: a `move` with no `space_id`
 * silently reorders the task's HOME board instead) — and `onDrop` merges its
 * `keys` over what this returns.
 */
export function mineCardMovePayload(
  sectionId: string,
  neighbours: { after_id: string | null; before_id: string | null } | null
): Json {
  const body: Json = {
    section_id: sectionId === '' || sectionId === null || sectionId === undefined ? null : Number(sectionId),
  };

  if (neighbours !== null && neighbours.after_id === null && neighbours.before_id === null) {
    body.at = 'start';
  } else if (neighbours !== null) {
    body.after_id = neighbours.after_id;
    body.before_id = neighbours.before_id;
  }

  return body;
}

/**
 * The web's write for one placement — the path and `space_id` from
 * `minePlaceWrite()`, the body from {@link mineCardMovePayload}, and a board's
 * move admitted to the offline queue when the server cannot be reached. The
 * drag sends through here, and so does a freshly composed card's placement.
 */
export async function postMineCardMove(
  placement: MinePlacement,
  taskId: number,
  sectionId: string,
  neighbours: { after_id: string | null; before_id: string | null } | null
): Promise<WriteResult> {
  const { path, keys } = minePlaceWrite(placement, taskId);
  const body = { ...mineCardMovePayload(sectionId, neighbours), ...keys };
  // ⚠️ THE HEADER STAYS, AND ON A BOARD IT IS NO LONGER INERT.
  // `offline-commands.js`'s `task.move` matches `/^\/items\/\d+\/move$/`,
  // anchored — so `/mine`'s placement still goes out or fails like any
  // other write (the gap `useMineRowMove.ts`'s own `HELD_IF_OFFLINE`
  // docblock records), while a board's drop now matches that rule and CAN
  // be held. That is the vanilla board's own behaviour, restored rather
  // than invented: `board-dnd.js:245-266` posts this exact path with this
  // exact header, and the three-way read-back is already what an
  // opted-in composer owes the outbox (`queued` checked before `ok`, the
  // card already where the reader dropped it, no `completed` read out of a
  // queued answer).
  const commands = placement.surface === 'board' ? commandQueue() : undefined;

  return admitUnreachable(
    await post(path, body, commands === undefined ? { 'X-Offline-Queue': '1' } : undefined),
    { type: 'task.move', args: { task_id: taskId, ...body } },
    commands
  );
}

/**
 * The web's board: the engine with {@link postMineCardMove} as its send, the
 * surface re-read off the handlers on every drop.
 */
export function armMineCardDrag(container: HTMLElement, handlers: MineCardDragHandlers): Promise<void> {
  return armCardDrag(container, {
    ...handlers,
    send: (drop) => postMineCardMove(handlers.placement ?? MINE_PLACEMENT, drop.taskId, drop.sectionId, drop.neighbours),
  });
}

/**
 * Register the card engine over one board, once, and keep its callbacks
 * fresh — the same arm-once shape `sectionDrag.ts`/`rowDrag.ts` established
 * (`ARMED` `WeakSet` + `ARMING` `WeakMap` recorded synchronously before the
 * `await` + `HANDLERS` `WeakMap`), kept as this file's OWN sets rather than
 * shared with `columnDrag.ts` — `rowDrag.ts:58-62`'s own rule: two engines
 * bind the same `#tasks-board` container, and sharing a set would let one
 * engine's arm silently stand in for the other's.
 *
 * ⚠️ IT TOOK A `spaceId` AND DOES NOT ANY MORE — AND THE BOARD DID NOT GIVE IT
 * BACK. The board this page arranges was read once AT ARM TIME for
 * `movePayload()`'s `space_id`, and an engine is armed exactly once per
 * container: anything captured here is frozen for the life of the page, while
 * `HANDLERS` is re-set on every render. So the surface and its board id ride
 * on `MineCardDragHandlers.placement` instead, re-read on every drop — see
 * that field's own docblock, and `minePlacement.ts`.
 */
export async function armCardDrag(
  container: HTMLElement,
  handlers: MineCardEngineHandlers
): Promise<void> {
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
    // ⚠️ A FAILED LOAD IS NOT CACHED — `sectionDrag.ts`'s own rule, for the
    // same reason: a chunk that was slow, blocked, or 404'd by a deploy
    // mid-session must not leave the board looking armed for the life of the
    // page, with card dragging silently dead and no second try.
    ARMING.delete(container);

    return;
  }

  ARMED.add(container);

  let origin: Origin | null = null;

  // ⚠️ CAPTURE PHASE — `sectionDrag.ts`'s own reason applies unchanged: a
  // card carries interactive controls of its own (its checkbox, its due
  // chip, its ⋯), each a real `Pressable` that calls `stopPropagation()`
  // before it decides whether an `onPress` is wired. A bubble-phase listener
  // here would miss the press that starts a drag from inside one of them —
  // though `web/drag/engine.ts`'s own `INTERACTIVE` guard (`:895-924`) refuses such a
  // press from BECOMING a drag anyway, this file still needs its origin
  // recorded the instant the pointer goes down, not after that guard runs.
  container.addEventListener(
    'pointerdown',
    (event: PointerEvent): void => {
      const target = event.target;

      origin = target instanceof Element ? originOf(target.closest(MINE_BOARD_CARD_SELECTOR)) : null;
    },
    true
  );

  const options = {
    container,
    itemSelector: MINE_BOARD_CARD_SELECTOR,
    handleSelector: MINE_BOARD_CARD_SELECTOR,
    zoneSelector: MINE_BOARD_DROPZONE_SELECTOR,
    ...(handlers.accepts === undefined ? {} : {
      accepts: (item: Element | null, zone: Element): boolean => HANDLERS.get(container)?.accepts?.(
        Number(item?.getAttribute('data-task-id')),
        zone.closest('[data-mine-board-column]')?.getAttribute('data-lane-key') ?? ''
      ) ?? true,
    }),
    onDrop: async (
      dropped: Element,
      zone: Element,
      _index: number,
      neighbours: { after_id: string | null; before_id: string | null } | null
    ): Promise<void> => {
      // ⚠️ READ FIRST, RESTORE SECOND, THEN REPORT — this file's own top
      // docblock states why, at length; this is that order, applied.
      const taskIdRaw = dropped.getAttribute('data-task-id');
      const taskId = taskIdRaw === null ? Number.NaN : Number(taskIdRaw);
      const column = zone.closest('[data-mine-board-column]');
      const sectionId = column?.getAttribute('data-section-id') ?? '';
      const laneKey = column?.getAttribute('data-lane-key') ?? '';

      restore(origin, dropped);
      origin = null;

      if (!Number.isFinite(taskId)) {
        // No id to move — nothing this file can report or write. Restoring
        // above is still correct: whatever the pointer landed on, the DOM is
        // back where it was.
        return;
      }

      const drop: MineCardDrop = {
        taskId,
        sectionId,
        afterId: neighbours?.after_id ?? null,
        beforeId: neighbours?.before_id ?? null,
      };

      HANDLERS.get(container)?.onCardMoved(drop);

      const handlers = HANDLERS.get(container);

      if (handlers === undefined) return;

      const result = await handlers.send({ ...drop, laneKey, neighbours });

      if (result.kind === 'refused') {
        HANDLERS.get(container)?.onCardRefused?.(taskId, result.error);

        // ⚠️ `t('move_failed')`, NEVER A BARE ENGLISH LITERAL — found
        // alongside N18 (`useMineLanes.ts`'s own identical trap for the
        // column write) rather than named by the review, so recorded here as
        // this batch's own extra finding. `web/drag/engine.ts`'s own `refusedDrop()`
        // reads `error.message` verbatim for its toast
        // (`moveFailedToast()`), so whatever this throws IS what a reader
        // sees on screen; `result.error` (the server's own validation
        // message) is already in the reader's language, but the FALLBACK for
        // "the server said nothing in particular" has to be too.
        throw new Error(result.error ?? t('move_failed'));
      }

      if (result.kind === 'queued') {
        markTaskPending(taskId);
        HANDLERS.get(container)?.onCardQueued?.(taskId);

        return;
      }

      HANDLERS.get(container)?.onCardCompleted?.(taskId, result.body.completed === true);
    },
  };

  enableDrag(options);
}
