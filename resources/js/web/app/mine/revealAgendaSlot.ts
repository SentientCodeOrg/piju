/**
 * Scroll the agenda's pane the least it takes to show a slot — what a quick-create card that walks on to the next
 * slot after a create needs, so it stays open and anchored instead of being hidden (or, empty, closed) by
 * `HoistedPanel`'s "the slot left view" rule. Nothing moves when the slot is already in view.
 *
 * The slot's place is the canvas's top plus `blockTop()`, exactly where `QuickCreateAnchor` draws it.
 */

import { blockTop, rowTopsFrom } from '../../../ui/app/mine/agendaCalc';
import { hoistedFloor } from '../task/HoistedPanel';

/** The agenda's vertical scroller — what `useMineAgendaNow.ts` and the desktop's grid both scroll. */
const PANE_SELECTOR = '.tasks-pane';

/** Room kept between the slot and the pane's edges, like `HoistedPanel`'s own. */
const MARGIN = 8;

/** Whether it had to scroll. */
export function revealAgendaSlot(day: string, start: number, minutes: number, windowStart: number, hourHeightPx: number): boolean {
  const canvas = document.querySelector(`[data-mine-agenda-canvas="${day}"]`);

  if (canvas === null) return false;

  const pane = document.querySelector<HTMLElement>(PANE_SELECTOR);
  const view = pane?.getBoundingClientRect();
  const rows = rowTopsFrom(canvas.getAttribute('data-row-tops'));
  const drawn = blockTop(start, windowStart, hourHeightPx, rows);
  const top = canvas.getBoundingClientRect().top + drawn;
  const bottom = top + Math.max(24, blockTop(start + minutes, windowStart, hourHeightPx, rows) - drawn);
  const floor = Math.min(view?.bottom ?? Infinity, hoistedFloor());
  const ceil = Math.max(view?.top ?? 0, 0);
  const by = bottom + MARGIN > floor ? bottom + MARGIN - floor : top - MARGIN < ceil ? top - MARGIN - ceil : 0;

  if (by === 0) return false;

  if (pane === null) window.scrollBy(0, by);
  else pane.scrollTop += by;

  return true;
}
