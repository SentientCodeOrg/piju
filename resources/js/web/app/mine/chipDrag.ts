/**
 * `/mine`'s calendar — a chip dragged from one day onto another, or onto the
 * "No due date" pile below the grid.
 *
 * Ports `resources/js/app/calendar-dnd.js` (292 lines, read in full). Shaped
 * exactly like `cardDrag.ts` — the `ARMED`/`ARMING`/`HANDLERS` WeakMap trio
 * (`cardDrag.ts:210-216`), the capture-phase `pointerdown` that records the
 * chip's `Origin` before `web/drag/engine.ts`'s own guards run, the
 * read-facts→`restore()`→report order in `onDrop` (`cardDrag.ts:55-70`), and
 * the refusal throw at the end so `web/drag/engine.ts`'s own `refusedDrop()` puts the
 * chip back and toasts — this file's whole shape is that one, minus what a
 * chip's move does not need.
 *
 * ⚠️ SIMPLER THAN THE BOARD'S MOVE — `calendar-dnd.js:29-38`'s own words:
 * "THIS DRAG SENDS NO ORDER AT ALL." The payload is one due DATE, full stop —
 * no neighbours, no `at:'start'`, no position. `onDrop` below never reads the
 * `index`/`neighbours` arguments `web/drag/engine.ts` still hands every caller.
 *
 * ⚠️ TWO ZONE KINDS, AND THE SECOND ONE CLEARS THE DATE —
 * `calendar-dnd.js:19-22`. `[data-mine-cal-dayzone]` writes the day it sits
 * under; `[data-mine-cal-undated]` writes `null`, and that `null` is a real
 * instruction (`ScheduleRequest` marks both dates nullable for exactly this),
 * never "field omitted".
 *
 * ⚠️ THE DAY'S VALUE IS READ OFF AN ANCESTOR, NOT THE ZONE ITSELF — the one
 * place this file cannot just copy `calendar-dnd.js:247`
 * (`zone.getAttribute('data-day')`, which works only because Blade's zone
 * IS the day cell). Contract §0 puts the date on `[data-mine-cal-day]` and
 * defines `[data-mine-cal-dayzone]` as "the node that DIRECTLY parents that
 * day's chips" — the C1 lesson (`MineBoardColumn.tsx:719-747`) says that node
 * may sit a level below whatever carries the date, so `dateOfZone()` below
 * walks up with `zone.closest('[data-mine-cal-day]')`, exactly the way
 * `cardDrag.ts`'s own `onDrop` reads `zone.closest('[data-mine-board-column]')`
 * for `data-section-id` rather than trusting the zone to carry it directly.
 *
 * ⚠️ NO `headerSelector`. `calendar-dnd.js:76-103`'s `HEADER_SELECTOR` exists
 * only because Blade's zone mixes a day's chrome (day number, weekday, the
 * add button, the span lane strip) INSIDE the same element `web/drag/engine.ts` inserts
 * into — dropping the first chip on an empty day pushed "21" below it
 * otherwise. Contract §0 defines `[data-mine-cal-dayzone]` as parenting ONLY
 * that day's chips (the same separation `MineBoardColumn.tsx` already keeps
 * between its head, its `cardsArea` and its foot), so there is no chrome
 * inside the zone to protect. This is an assumption about a component this
 * batch does not own (`MineCalendarGrid.tsx`) — see this file's own report;
 * if a day's header ends up INSIDE the dayzone after all, `headerSelector`
 * needs adding here.
 *
 * ⚠️ ESCAPE MID-DRAG — this file adds no Escape handling of its own, and
 * needs none: `web/drag/engine.ts:1033` arms a document-level CAPTURE-phase Escape for
 * the life of any gesture `enableDrag()` starts, unconditionally, for every
 * caller — so a chip drag inherits "Escape cancels the drag" for free, and
 * that same capture listener pre-empts any bubble-phase Escape elsewhere on
 * the page (a picker, the drawer) for as long as the drag is held. ⚠️ NOT
 * TESTABLE IN jsdom THROUGH THIS FILE — the sanctioned test shape
 * (`cardDrag.test.tsx`'s own convention) mocks `window.TasksDrag.enable`
 * out entirely, so `web/drag/engine.ts`'s real Escape listener never runs under
 * vitest. This needs a real browser: hold a chip drag and press Escape,
 * confirm the chip snaps back and no picker/drawer underneath also closes.
 *
 * ⚠️ PERMISSION — fail-closed, ported rather than re-invented.
 * `calendar-dnd.js:161-165`'s own `mayMove()` reads a per-chip `data-can-edit`
 * with a page-wide fallback that "My Tasks/cross-space calendars never set"
 * (`calendar-create.js`'s own words) — so on this page, absent already means
 * no. `MineCard.tsx:684` already renders exactly this attribute,
 * unconditionally, as `'1'`/`'0'` (`canEdit: task.canEdit ? '1' : '0'`) for
 * every task row on the page; `mineChipCanEdit()` below assumes
 * `MineCalendarChip.tsx` copies that one line rather than leaving the
 * attribute absent on a read-only chip, and reads only the `'1'` case as
 * movable — never a page-wide fallback, matching vanilla exactly for THIS
 * page. Exported so `spanDrag.ts` can borrow it rather than copy it —
 * `calendar-span.js:133-141`'s own reason for borrowing `TasksCalendarDnd
 * .mayMove` applies unchanged: "so the two cannot drift."
 *
 * ⚠️ THE CHIP SELECTOR — `[data-mine-cal-chip][data-task-id]:not([data-mine-cal-span])`.
 * Contract §0's own row for `data-mine-cal-chip` says the chip "also" carries
 * `data-task-id` / `data-task-row` / `data-row-menu-for`, copied from
 * `MineCard.tsx`'s own three; this engine matches on the first two together so
 * a stray `[data-mine-cal-chip]` with no id (defensive, should not happen) is
 * never armed as a drag item — the same belt-and-braces
 * `MINE_BOARD_CARD_SELECTOR` keeps by pairing an ancestor exclusion with
 * `[data-task-row]`.
 *
 * ⚠️ AND `:not([data-mine-cal-span])`, FIXING DRAG REVIEW #2 — a multi-day bar
 * carries `data-mine-cal-chip`/`data-task-id` too (`MineCalendarChip.tsx`
 * writes `identity.mineCalSpan = ''` only when `segment !== null`, but every
 * other identity attribute is unconditional), so without this exclusion this
 * engine and `spanDrag.ts` both armed on one press. `calendar-dnd.js` states
 * the identical exclusion three times over its own three selectors
 * (`:112,210,214`, against `calendar-span.js`'s three `.is-span`-requiring
 * ones) precisely "so the two never contend for one pointerdown"
 * (`app-my-tasks-3.js`'s own entry comment on why the two files load in that
 * order) — a bar belongs to `spanDrag.ts` alone, mouse or touch, drag or
 * Escape. Ported here as the one exclusion this file's selector needs.
 */

import { enableDrag, markTaskPending } from '../../seams';
import { t } from '../../t';
import { type Json, type WriteResult, post } from '../../write';
import { admitUnreachable, commandQueue } from '../../offline/commandQueue/admit';

/** One chip, excluding a span bar — see this file's own top docblock. The whole chip is its own handle, `calendar-dnd.js:106-125`'s own `HANDLE_SELECTOR` ("a 30px grip existed once, removed"). */
export const MINE_CAL_CHIP_SELECTOR = '[data-mine-cal-chip][data-task-id]:not([data-mine-cal-span])';

/** A day's own chip parent — see this file's own top docblock on why the date is read off an ancestor, not this node. */
export const MINE_CAL_DAYZONE_SELECTOR = '[data-mine-cal-dayzone]';

/** The "No due date" pile's own chip parent — the second zone kind, which CLEARS the date. */
export const MINE_CAL_UNDATED_SELECTOR = '[data-mine-cal-undated]';

/**
 * The Arrange panel's own Overdue block (calendar-scroll plan, decision E,
 * step 4) — NOT a zone kind (absent from `MINE_CAL_ZONE_SELECTOR` below), so
 * `web/drag/engine.ts`'s own `accepts()` never resolves a drop onto it at
 * all. Read only to detect a chip that STARTED here, so a drop on the
 * undated zone by one of its own chips can be refused below (plan's own "the
 * engine ignores a drop on the undated zone by a chip that started in the
 * panel").
 */
export const MINE_ARRANGE_OVERDUE_SELECTOR = '[data-mine-arrange-overdue]';

/** Both zone kinds — `calendar-dnd.js:139`'s own `ZONE_SELECTOR`, ported. */
export const MINE_CAL_ZONE_SELECTOR = `${MINE_CAL_DAYZONE_SELECTOR}, ${MINE_CAL_UNDATED_SELECTOR}`;

/** Where a chip stood before the gesture took it — `cardDrag.ts`'s own `Origin`. */
interface Origin {
  node: Element;
  parent: Node;
  next: Node | null;
}

/** What a chip drop settles on, once the DOM is already back where it was. */
export interface MineChipDrop {
  taskId: number;
  /** `Y-m-d`, or `null` for the undated pile — a real instruction, never "unset". */
  due: string | null;
}

export interface MineChipDragHandlers {
  /**
   * The move landed (or is queued) — the host re-dates the chip in ITS OWN
   * state from this alone, exactly as `cardDrag.ts`'s `onCardMoved` does for
   * a section. Fired optimistically, before the write is sent — see this
   * file's own top docblock and `cardDrag.ts`'s on why the DOM is already
   * restored by the time this fires.
   */
  onChipMoved(drop: MineChipDrop): void;
  /** The write is sitting in the outbox — mark the task pending. */
  onChipQueued?(taskId: number): void;
  /**
   * The write was refused, AFTER `web/drag/engine.ts`'s own `refusedDrop()` has already
   * restored the *DOM node* to its origin cell and toasted `move_failed` —
   * but React redraws from `chipDueOverride` on the very next tick and puts
   * the chip right back on the day it was refused for, undoing that restore
   * (drag review #7). `original` is the chip's own pre-drag due date — read
   * straight off `data-due`, which every task chip already carries
   * (`MineCalendarChip.tsx`'s own `identity.due = chip.due ?? ''`) — so the
   * host can revert its OWN optimistic override locally, the same way
   * `spanDrag.ts`'s `onSpanRefused` already carries the bar's original pair.
   * Without this, a refusal with no network to answer a follow-up redraw
   * (exactly the condition decision #1's queue exists for) leaves the chip
   * showing a due date the task does not have, indefinitely.
   */
  onChipRefused?(taskId: number, original: string | null, error: string | null): void;
}

/**
 * The engine's handlers: the web's, plus the one write a drop means.
 *
 * ⚠️ `send` IS REQUIRED — `cardDrag.ts`'s split. An optional one with a
 * default would draw a draggable calendar that quietly wrote nothing. Its
 * answer is read back as the web's post was: `refused` throws (the engine
 * puts the chip back), `queued` marks it pending, anything else is done.
 */
export interface MineChipEngineHandlers extends MineChipDragHandlers {
  send(drop: MineChipDrop): Promise<WriteResult>;
}

/** Containers whose chip engine is registered — a SEPARATE set from `cardDrag.ts`'s/`spanDrag.ts`'s, `rowDrag.ts:58-62`'s own rule: two engines binding one container must never let one's arm stand in for the other's. */
const ARMED = new WeakSet<Element>();

/** The load that is arming a container right now — recorded synchronously, before the `import()`'s own await; see `armMineChipDrag()`'s docblock for why. */
const ARMING = new WeakMap<Element, Promise<boolean>>();

/** The latest handlers for a container, re-read on every drop rather than closed over at arm time. */
const HANDLERS = new WeakMap<Element, MineChipEngineHandlers>();

function originOf(node: Element | null): Origin | null {
  if (node === null || node.parentNode === null) {
    return null;
  }

  return { node, parent: node.parentNode, next: node.nextSibling };
}

/**
 * Put a chip back where the gesture found it — `cardDrag.ts`'s own
 * `restore()`, verbatim including its fallback: the recorded `next` sibling
 * can be gone by the time this runs, and `insertBefore` throws for an anchor
 * that is no longer a child, so appending into the right PARENT is what
 * matters and the sibling is a courtesy only.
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
      // subtree and is about to redraw it from the state `onChipMoved` sets.
    }
  }
}

/**
 * Whether this reader may move this chip — `calendar-dnd.js:161-165`'s own
 * `mayMove()`, fail-closed, and exported so `spanDrag.ts` can read the
 * identical rule off the identical attribute rather than a second copy of
 * it. See this file's own top docblock.
 */
export function mineChipCanEdit(chip: Element): boolean {
  return chip.getAttribute('data-can-edit') === '1';
}

/**
 * The date a drop on this zone writes — `null` for the undated pile, the
 * ancestor day cell's own `data-mine-cal-day` otherwise, and `undefined` when
 * neither can be resolved (a zone this engine should never have accepted).
 * See this file's own top docblock on why this is `closest()`, not a direct
 * read off the zone.
 *
 * ⚠️ AN EMPTY `data-mine-cal-day=""` IS ALSO `undefined` — drag review #8's
 * own related note. A present-but-empty attribute is not a valid `Y-m-d`;
 * treating it as a real (empty-string) date would post `{due_date: ''}`, a
 * 422 the server has to refuse rather than a drop this file simply refuses
 * to have ever accepted.
 */
function dateOfZone(zone: Element): string | null | undefined {
  if (zone.closest(MINE_CAL_UNDATED_SELECTOR) !== null) {
    return null;
  }

  const day = zone.closest('[data-mine-cal-day]');

  if (day === null) {
    return undefined;
  }

  const value = day.getAttribute('data-mine-cal-day');

  return value === null || value === '' ? undefined : value;
}

/**
 * A chip's own due date, as this engine would write it back — `''` (the
 * attribute's own "no due date" spelling, `MineCalendarChip.tsx`'s
 * `identity.due = chip.due ?? ''`) reads back as `null`, never the literal
 * empty string. Exported for its own test.
 */
export function mineChipOriginalDue(chip: Element): string | null {
  const value = chip.getAttribute('data-due');

  return value === null || value === '' ? null : value;
}

/**
 * The payload for `POST /items/{id}/schedule` — `calendar-dnd.js:71-73`'s own
 * `schedulePayload()`, ported verbatim. Exported so the one rule that can be
 * silently wrong ("null is a real instruction") is testable without a DOM.
 */
export function mineChipSchedulePayload(due: string | null): Json {
  return { due_date: due };
}

/**
 * The web's write for one chip move — `POST /items/{id}/schedule`, admitted
 * to the offline queue when the server cannot be reached.
 */
export async function postMineChipMove(drop: MineChipDrop): Promise<WriteResult> {
  const body = mineChipSchedulePayload(drop.due);

  return admitUnreachable(
    await post(`/items/${drop.taskId}/schedule`, body, { 'X-Offline-Queue': '1' }),
    { type: 'task.schedule', args: { task_id: drop.taskId, ...body } },
    commandQueue()
  );
}

/** The web's calendar: the engine with {@link postMineChipMove} as its send. */
export function armMineChipDrag(container: HTMLElement, handlers: MineChipDragHandlers): Promise<void> {
  return armChipDrag(container, { ...handlers, send: postMineChipMove });
}

/**
 * Register the chip engine over one calendar, once, and keep its callbacks
 * fresh — the identical arm-once shape `cardDrag.ts` establishes (`ARMED`
 * `WeakSet` + `ARMING` `WeakMap` recorded synchronously before the `await` +
 * `HANDLERS` `WeakMap`).
 *
 * @param container The calendar's own shell — every day cell and the undated
 *        pile must be inside it. May be the same node `armMineSpanDrag()` is
 *        given, or a wider ancestor; the two engines never share a `WeakSet`
 *        so it does not matter which.
 */
export async function armChipDrag(container: HTMLElement, handlers: MineChipEngineHandlers): Promise<void> {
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
    // ⚠️ A FAILED LOAD IS NOT CACHED — `cardDrag.ts`'s own rule, for the same
    // reason: a chunk that was slow, blocked, or 404'd by a deploy mid-session
    // must not leave the calendar looking armed with chip dragging silently
    // dead and no second try.
    ARMING.delete(container);

    return;
  }

  ARMED.add(container);

  let origin: Origin | null = null;
  // A press on a one-day chip's end grip (plan H) is `spanDrag.ts`'s — `MINE_CAL_SPAN_GRIP_SELECTOR`, spelled out: that file imports this one.
  let gripPress = false;

  // ⚠️ CAPTURE PHASE — `cardDrag.ts`'s own reason applies unchanged: a chip
  // carries its own interactive controls (its due-date press, its ⋯), each a
  // real `Pressable` that calls `stopPropagation()` before it decides whether
  // an `onPress` is wired. A bubble-phase listener here would miss the press
  // that starts a drag from inside one of them.
  container.addEventListener(
    'pointerdown',
    (event: PointerEvent): void => {
      const target = event.target;

      gripPress = target instanceof Element && target.closest('[data-mine-cal-span-grip]') !== null;
      origin = target instanceof Element ? originOf(target.closest(MINE_CAL_CHIP_SELECTOR)) : null;
    },
    true
  );

  // ⚠️ EXTRA OPTIONS `DragOptions` DOES NOT TYPE — `zoneItemSelector` and
  // `accepts` are real `web/drag/engine.ts` options `calendar-dnd.js:210,214,226-229`
  // itself reads, not on `seams.ts`'s typed `DragOptions` interface; built as
  // a `const` and passed BY NAME rather than a fresh literal so TypeScript's
  // excess-property check never fires — `columnDrag.ts:309-317`'s own
  // workaround (there for `mouseHandleSelector`/`axis`/`headerSelector`),
  // applied here for the identical reason.
  const options = {
    container,
    itemSelector: MINE_CAL_CHIP_SELECTOR,
    handleSelector: MINE_CAL_CHIP_SELECTOR,
    zoneSelector: MINE_CAL_ZONE_SELECTOR,
    zoneItemSelector: MINE_CAL_CHIP_SELECTOR,
    // Asked on each press, after the capture listener above has seen it.
    // ⚠️ NOT ON THE AGENDA LIST — a host that switched month→Agenda in-session
    // keeps this engine armed on the same scope node (no disarm exists), and its
    // chips match the item selector. The list has no drag.
    canStart: (chip: Element): boolean => !gripPress && chip.closest('[data-mine-cal-page^="schedule:"]') === null,
    // ⚠️ PORTS `calendar-dnd.js:239-242`'s OWN `accepts` VERBATIM: a zone this
    // engine cannot resolve a date for (or clear a date for) refuses the
    // chip, and a chip this reader may not move is refused everywhere — the
    // server would refuse the write too, but a drag that visibly cannot land
    // anywhere is the honest gesture, not a doomed round trip.
    accepts: (chip: Element, zone: Element): boolean => {
      return dateOfZone(zone) !== undefined && mineChipCanEdit(chip);
    },
    onDrop: async (dropped: Element, zone: Element): Promise<void> => {
      // ⚠️ READ FIRST, RESTORE SECOND, THEN REPORT — `cardDrag.ts`'s own top
      // docblock states why, at length; this is that order, applied.
      const taskIdRaw = dropped.getAttribute('data-task-id');
      const taskId = taskIdRaw === null ? Number.NaN : Number(taskIdRaw);
      const resolved = dateOfZone(zone);
      const original = mineChipOriginalDue(dropped);
      // step 4 — read BEFORE `restore()` moves `dropped` back: `origin.parent`
      // is the real zone this chip's gesture STARTED in, and the Overdue
      // block is never itself a registered zone (see
      // `MINE_ARRANGE_OVERDUE_SELECTOR`'s own docblock), so this is the only
      // way left to tell a chip that started there from an ordinary one.
      const startedInOverdue = origin !== null && origin.parent instanceof Element && origin.parent.matches(MINE_ARRANGE_OVERDUE_SELECTOR);

      restore(origin, dropped);
      origin = null;

      // ⚠️ ABORT, NEVER CLEAR — drag review #8. `accepts` should already have
      // refused a zone this cannot resolve, but `accepts` is an option, not a
      // guarantee (the C1 lesson: markup this file does not own can drift).
      // `undefined` used to be coerced into `null` here — "clear this task's
      // due date" — which is a real instruction (see `mineChipSchedulePayload`)
      // and the wrong one to send for a zone nobody actually chose. The DOM is
      // already back where it was (`restore()`, above); there is nothing left
      // to do.
      if (resolved === undefined) {
        return;
      }

      const due = resolved;

      if (!Number.isFinite(taskId)) {
        // No id to move — nothing this file can report or write. Restoring
        // above is still correct: whatever the pointer landed on, the DOM is
        // back where it was.
        return;
      }

      // m8/M9 — a same-zone drop (a panel chip dropped back on the panel, or
      // a day chip dropped back on its own day) resolves to the SAME date it
      // already had: nothing changed, so nothing is written. Without this a
      // panel chip — now the main drag source the Arrange panel gives every
      // undated task — could round-trip a `due_date: null` write for a task
      // that was already undated on every small, accidental drag inside its
      // own zone.
      if (due === original) {
        return;
      }

      // step 4 — a chip that started in the Overdue block, dropped on the
      // undated zone, writes nothing either: the plan's own rule ("a drop on
      // the undated zone by a chip that started in the panel — No date OR
      // Overdue — POSTs nothing"). Its own due date is a real, past date, so
      // `due === original` above never catches this on its own.
      if (due === null && startedInOverdue) {
        return;
      }

      HANDLERS.get(container)?.onChipMoved({ taskId, due });

      const result = await HANDLERS.get(container)!.send({ taskId, due });

      if (result.kind === 'refused') {
        HANDLERS.get(container)?.onChipRefused?.(taskId, original, result.error);

        // ⚠️ `t('move_failed')`, NEVER A BARE ENGLISH LITERAL — the lead's own
        // fix this round (`calendar-dnd.js:54,256`) already carries this key;
        // `web/drag/engine.ts`'s own `refusedDrop()` reads `error.message` verbatim for
        // its toast, so whatever this throws IS what a reader sees.
        throw new Error(result.error ?? t('move_failed'));
      }

      if (result.kind === 'queued') {
        markTaskPending(taskId);
        HANDLERS.get(container)?.onChipQueued?.(taskId);

        return;
      }

      // ⚠️ NOTHING FURTHER ON PLAIN SUCCESS. `calendar-dnd.js:250-285`'s own
      // success path also calls `markUndated()` and
      // `TasksCalendarSpan.redraw()` — refreshing the undated pile's heading
      // and every day's own chip-count badge, both server-computed facts a
      // single chip's move cannot patch locally. That refresh is the host's
      // to make (a background partial reload, or a client-computed count
      // delta from `onChipMoved`'s own `{taskId, due}`), not this engine's —
      // see this file's own report.
    },
  };

  enableDrag(options);
}
