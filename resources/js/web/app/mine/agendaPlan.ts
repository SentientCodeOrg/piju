/**
 * Where in the day a block for this task would go — `/mine`'s day and days
 * agenda, and `/plan`'s clock, answering one question the same way.
 *
 * ⚠️ SHARED BY TWO HOSTS, WHICH IS WHY IT IS NOT IN EITHER OF THEM. It lived
 * in `web/app/mine/AgendaHost.tsx` until `resources/js/app/agenda.js` was
 * deleted; `/plan`'s `ClockHost.tsx` declares `plan` in its own
 * `data-menu-offers` and had nothing behind it at all, so every "Plan time…"
 * there was answered with "A time block cannot cross midnight" — a wrong
 * diagnosis on every press, not a near-midnight one. Both hosts hand this
 * function to `web/planFor.ts` on mount now.
 *
 * ⚠️ ONE FUNCTION SERVES BOTH BECAUSE BOTH DRAW THE SAME GRID, checked
 * against `ClockHost.tsx`'s rendered markup rather than assumed:
 *
 *   - The canvas. Both render `ui/app/mine/MineAgendaGrid.tsx`, whose one
 *     canvas node carries `dataSet={{ mineAgendaCanvas: column.key }}`
 *     (`MineAgendaGrid.tsx:296`) — `data-mine-agenda-canvas="<day>"` on both
 *     screens, one column on `/plan` and one-or-many on `/mine`.
 *   - The window. `data-window-start` is written imperatively by each host's
 *     own seam 3 (`AgendaHost.tsx`, `ClockHost.tsx:595-596`), not by the grid,
 *     and `mineAgendaWindowStartOf()` below reads exactly that attribute.
 *   - The block. `MineAgendaGrid` renders `ui/app/mine/MineAgendaBlock.tsx`,
 *     which stamps `data-mine-agenda-block` and `data-minutes`
 *     (`MineAgendaBlock.tsx:281-284`) — what `mineAgendaPlannedLength()` reads.
 *   - The composer's length. Both pages carry their own `newTaskMinutes`
 *     (`ClockHost.tsx:209,632`), and each host binds its own into the function
 *     it registers.
 *
 * ⚠️ AND ONE THING GENUINELY DIFFERS, WHICH THE FALLBACK ALREADY HANDLES.
 * `/mine`'s all-day band is `ui/app/mine/MineAgendaBand.tsx` and carries
 * `data-mine-agenda-band`; `/plan`'s is `ui/app/plan/PlanClockAllDayBand.tsx`
 * and carries `data-plan-clock-all-day` instead, so `closest()` matches
 * neither selector for a chip in it. That is the "chip in no column" case
 * below — fix review D1 — and its answer is the day being LOOKED AT, which on
 * a one-column `/plan` is the only day there is.
 *
 * ⚠️ `/plan`'s BACKLOG ROWS ARE NOT THAT CASE, AND AN EARLIER DRAFT OF THIS
 * DOCBLOCK SAID THEY WERE. They never reach this function at all: a backlog
 * row carries `data-plan-task` and deliberately never `data-task-id`
 * (`PlanBacklogRow.tsx`'s own `rowMarkers()`), so it matches no `MENU_TARGETS`
 * entry and `openMenu()` returns at its `if (!current.id)` having drawn
 * nothing. Both ways in route through `seams.ts`'s `openPlanRowMenu` —
 * `openPlanMenu()` → `planItemsFor()`, four possible rows and no `plan-time`.
 * The `plan` token being document-wide is necessary and not sufficient: it
 * gates a flag inside `stateOf()`, and which OPENER ran decides whether
 * `stateOf()` is consulted at all. `web/menu/row.ts`'s own "Plan time…"
 * comment carries the long form.
 */

import { DEFAULT_MINUTES, MIN_MINUTES, hhmm, planSlot } from '../../../ui/app/mine/agendaCalc';
import { MINE_AGENDA_CANVAS_SELECTOR } from './useMineAgendaNow';
import type { AgendaPlanSlot } from '../../planFor';

/**
 * The two facts the SCREEN knows and this function cannot work out for
 * itself. Each host binds its own into the planner it registers.
 */
export interface MineAgendaPlanContext {
  /**
   * The length a chip with no block of its own is planned at — the reader's
   * own compose length (`page.newTaskMinutes`), which differs between `/mine`
   * and `/plan` and is `null` on a screen that sent none.
   */
  newTaskMinutes: number | null;
  /**
   * `Y-m-d` — **the day the SERVER calls today**, when it is on screen, and
   * `null` when it is not (or the screen sent no such fact).
   *
   * ⚠️ THE DEVICE'S DATE IS NOT THIS ANSWER, and reading it was a real defect
   * this function carried over from `agenda.js`. `App\Contracts\HostClock`
   * exists because "a product sold to strangers, where two people on one board
   * are in two places" measures a person's day in the ACCOUNT's timezone, not
   * the machine's — and the two genuinely disagree for a reader travelling, or
   * for anyone at all in the hours between the two zones' midnights. Suppose an
   * account on Europe/Rome read from a laptop still set to America/New_York at
   * 20:00 in New York: the server says today is the 16th and draws that column,
   * the device says the 15th, and the old comparison concluded "not today" —
   * so a press on the column the reader is actually looking at booked from the
   * drawn window's start (08:00, hours in the past) instead of from now.
   * Reversed, a reader looking at the server's TOMORROW would have been booked
   * at the device's current minute on a day that minute means nothing on.
   *
   * ⚠️ BOTH SCREENS ALREADY HAVE THE ANSWER. `/plan` sends `page.isToday`
   * beside `page.shownDay`; `/mine` sends `isToday` on every column
   * (`MineDayAgenda.isToday`, `MineDaysAgenda.days[].isToday`), computed on
   * the reader's own day server-side. Nothing new is fetched for this.
   */
  todayYmd: string | null;
}

// ─────────────────────────────────────────────────────────────────────────
// "Plan time…" — contract §6. `web/menu/row.ts`'s own call hands this the
// CHIP ELEMENT the menu opened on (`web/menu/row.ts`'s own
// `current.on = element`) and expects back exactly what `POST /blocks` takes
// (`block_date`/`start_time`/`duration_minutes`), MINUS `task_id`/
// `client_token`, which `web/menu/row.ts`'s own `planTime()` adds itself and
// posts itself. `planFor` is therefore near-pure: find which day this press
// is on, ask `planSlot()` for the next open slot, hand the answer back —
// no network call of this file's own to make.
//
// ⚠️ THE MEASUREMENT THAT USED TO STAND HERE HAS EXPIRED WITH ITS SUBJECT.
// It read: "measured 2026-09-11: `window.TasksAgenda` does not exist at all on
// React `/mine` before `drawer.ts`'s `loadDrawer()` has resolved, and
// `agenda.js:811` ASSIGNS the whole global, clobbering anything installed
// before it loads." Both halves were true and both are gone: `agenda.js` is
// deleted, and this function is handed to `web/planFor.ts`'s registry by
// whichever host is mounted. There is no global to clobber and no loader to
// wait for — see that file's own docblock on why neither side can be early.
// ─────────────────────────────────────────────────────────────────────────

/** `agenda.js:315-335`'s own `planFor()` — see this file's own §6 comment above for the exact contract `web/menu/row.ts` calls this against. */
function mineAgendaLocalYmd(at: Date): string {
  const month = String(at.getMonth() + 1).padStart(2, '0');
  const day = String(at.getDate()).padStart(2, '0');

  return `${at.getFullYear()}-${month}-${day}`;
}

/**
 * How long a block planned for one chip should be — `agenda.js:2483-2488`'s
 * own `plannedLength()`, seams review #4.
 *
 * ⚠️ THE TASK'S OWN DRAWN LENGTH WHERE THE CHIP HAS ONE, which is the block
 * around it on the clock: `MineAgendaBlock.tsx` writes `data-minutes` on the
 * wrapper for exactly this (contract §0). A chip in the all-day band has no
 * length to state and falls through to the length this reader composes at —
 * `page.newTaskMinutes`, then `DEFAULT_MINUTES`. Measured before the fix, on
 * a 120-minute block: Blade planned 120, React planned 60.
 */
function mineAgendaPlannedLength(element: Element | null, newTaskMinutes: number | null): number {
  const box = element?.closest('[data-mine-agenda-block]') ?? null;
  const stated = box === null ? 0 : Number(box.getAttribute('data-minutes'));

  if (isFinite(stated) && stated > 0) return stated;

  // `agenda.js:3990-3992`'s own `composeLength()` — the composer's chosen
  // minutes, or the default. Guarded the way `useMineAgendaCompose` guards
  // the same field, so a wire value off the 5-minute grid cannot reach a
  // `POST /blocks`.
  return newTaskMinutes !== null && newTaskMinutes >= MIN_MINUTES && newTaskMinutes % 5 === 0 ? newTaskMinutes : DEFAULT_MINUTES;
}

export function mineAgendaPlanFor(on: unknown, context: MineAgendaPlanContext, stated?: unknown): AgendaPlanSlot | false {
  const element = on instanceof Element ? on : null;
  const near = element?.closest(MINE_AGENDA_CANVAS_SELECTOR) ?? element?.closest('[data-mine-agenda-band]') ?? null;
  const own = near?.getAttribute('data-mine-agenda-canvas') ?? near?.getAttribute('data-mine-agenda-band') ?? null;
  // ⚠️ A CHIP IN NO COLUMN IS THE COLUMN ON SCREEN'S, NOT TODAY'S — fix
  // review D1. The "No due date" pile sits inside the scope and its chips
  // carry `offerRowMenu`, so "Plan time…" really is offered there, on a node
  // `closest()` matches nothing for. Blade answers that press with the
  // MODULE-LEVEL `day`: `planFor()` calls `useSurface(surfaceOf(element))`,
  // which is a documented no-op for a node in no column
  // (`agenda.js:936-950`), leaving `day` at its initial
  // `canvases[0].getAttribute('data-day')` (`agenda.js:900-901`) — the day
  // being looked at. Falling back to the wall clock's date instead planned a
  // block on TODAY for a reader looking at 20 September, and after 23:55
  // produced §6's false "a time block cannot cross midnight".
  const day = own ?? mineAgendaFirstCanvasDay();
  // ⚠️ ALWAYS THE CANVAS, EVEN FOR A BAND CHIP — `agenda.js`'s own
  // `surfaceOf()` answers "the band counts as its column" and then
  // `useSurface()` swaps in `canvasFor(day)`, so `windowStart()` below is
  // read off the CLOCK rather than off the all-day cell (which carries no
  // window attributes at all: seam 3 writes them on canvases only).
  const canvas = day === null ? null : document.querySelector(`[data-mine-agenda-canvas="${day}"]`);
  const now = new Date();
  // ⚠️ BY HAND, NEVER `toISOString()` — `useMineAgendaNow.ts`'s own
  // `mineAgendaYmd()` states the reason: that method serialises local midnight
  // as UTC, a day behind east of Greenwich.
  const deviceToday = mineAgendaLocalYmd(now);
  // ⚠️ THE SERVER'S TODAY WHEREVER THE SERVER SPOKE — see
  // `MineAgendaPlanContext.todayYmd` for the two readers this used to get
  // wrong. What stood here was `deviceToday` unconditionally, compared against
  // the column on screen.
  //
  // ⚠️ AND THE DEVICE'S ONLY WHERE NOTHING ELSE CAN ANSWER: no column in the
  // document AND no `isToday` from the wire. Both hosts register only while
  // their own clock is mounted, so `day` is non-null on every reachable press;
  // a caller reaching the registry from a screen with no column at all has
  // nothing better to be about than the machine it is running on, and this
  // keeps that case answering exactly what it answered before.
  const today = context.todayYmd ?? (day === null ? deviceToday : null);
  const planning = day ?? today ?? deviceToday;

  // ⚠️ THE WALL CLOCK MATTERS ONLY ON TODAY — and "today" is the server's
  // word, while "the current minute" is the device's. That split is the whole
  // of this branch: WHICH DAY is a `HostClock` question the wire already
  // answered (`context.todayYmd`), WHAT MINUTE IT IS NOW is a genuinely local
  // fact with no server zone to get wrong, and only the second is read off
  // `new Date()` below. `agenda.js:2417-2421`, whose
  // own comment says why: "a reader planning against Thursday from Tuesday
  // was being booked at Tuesday's current minute — in the past on a past day,
  // and refused outright after 23:55 for a day with every hour still free."
  // Seams review #3, measured at 10:55 for 2026-09-20: Blade planned 08:00,
  // React planned 10:55. Any other day starts where the DRAWN window opens —
  // `data-window-start` on the column's own canvas, the same attribute
  // `agenda.js:1153-1155`'s `windowStart()` reads and `AgendaHost`'s seam 3
  // keeps current.
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const from = planning === today ? nowMinutes : mineAgendaWindowStartOf(canvas);

  // `agenda.js:2431`'s own `stated > 0 ? stated : plannedLength(element)` —
  // `web/menu/row.ts` passes a length only where the caller knows better than
  // the chip; every call from that file's "Plan time…" row passes none.
  const asked = Math.round(Number(stated));
  const wanted = isFinite(asked) && asked > 0 ? asked : mineAgendaPlannedLength(element, context.newTaskMinutes);

  const slot = planSlot(from, wanted);

  if (slot === null) return false;

  // ⚠️ THE DAY ON SCREEN, not `new Date()` — `agenda.js:2438-2444`.
  return { block_date: planning, start_time: hhmm(slot.start), duration_minutes: slot.minutes };
}

/**
 * The day the FIRST column on screen draws, or `null` where there is none.
 *
 * ⚠️ THIS IS `agenda.js`'s MODULE-LEVEL `day` AT REST. That file opens with
 * `var canvas = canvases[0]; var day = canvas.getAttribute('data-day')`
 * (`agenda.js:900-901`) and only ever moves it through `useSurface()`, which
 * returns early for a null surface — so a press on a node in no column (the
 * undated pile, the planner's backlog) is answered with the day the clock was
 * drawn for. Document order is column order on both pages.
 */
function mineAgendaFirstCanvasDay(): string | null {
  return document.querySelector(MINE_AGENDA_CANVAS_SELECTOR)?.getAttribute('data-mine-agenda-canvas') ?? null;
}

/** `agenda.js:1153-1155`'s own `windowStart()` — the drawn window's first minute, off the column's own canvas, `0` when nothing says otherwise. */
function mineAgendaWindowStartOf(canvas: Element | null): number {
  const raw = canvas === null ? null : canvas.getAttribute('data-window-start');
  const minutes = raw === null || raw === '' ? 0 : Number(raw);

  return isFinite(minutes) && minutes > 0 ? minutes : 0;
}
