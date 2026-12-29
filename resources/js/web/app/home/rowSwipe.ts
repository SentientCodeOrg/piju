/**
 * Swipe a "Needs you now" row on a phone: right completes it, left opens its
 * ⋯ menu (the date strip lives there). Touch only — a mouse has `bookDrag` —
 * and only at phone width.
 *
 * ⚠️ ONE DOCUMENT LISTENER, ARMED ONCE, like `bookDrag`: the rows are React's
 * and re-render under live re-asks, so nothing is bound to a row. The press is
 * classified from its target; the tick, the ⋯, the date cell and any link are
 * the control's own.
 *
 * ⚠️ HORIZONTAL INTENT ONLY. The row wears `touch-action: pan-y` (app.css), so
 * the browser keeps vertical scrolling and hands horizontal movement to us. If
 * the finger goes vertical first, the gesture is abandoned and the page
 * scrolls. The first 24px at either screen edge belong to the OS back gesture.
 */

import { prefersReducedMotion } from '@piju/ui/reducedMotion';
import { LIST, OWN_CONTROLS } from './bookDrag';

const PHONE = '(max-width: 767px)';
const EDGE_PX = 24;
const INTENT_PX = 8;
const COMMIT = 0.35;
const SNAP_MS = 150;

export interface RowSwipeOptions {
  /** True while Customise is open: rows are not gesture targets then. */
  arranging(): boolean;
  /** Swipe right: the tick's own path, undo and all. */
  onComplete(taskId: number): void;
  /** Swipe left: the ⋯ menu of that row. */
  onMenu(taskId: number): void;
}

interface Held {
  id: number;
  row: HTMLElement;
  pointerId: number;
  x: number;
  y: number;
  dx: number;
  dragging: boolean;
}

export function armRowSwipe(options: RowSwipeOptions): () => void {
  let held: Held | null = null;

  function reset(entry: Held): void {
    const calm = prefersReducedMotion();

    if (!calm) {
      entry.row.style.transition = `transform ${SNAP_MS}ms ease-out`;
      window.setTimeout(() => entry.row.style.removeProperty('transition'), SNAP_MS);
    }

    entry.row.style.removeProperty('transform');
  }

  function release(): Held | null {
    const entry = held;

    held = null;
    document.removeEventListener('pointermove', onMove, true);
    document.removeEventListener('pointerup', onUp, true);
    document.removeEventListener('pointercancel', onCancel, true);

    return entry;
  }

  function onMove(event: PointerEvent): void {
    if (held === null || event.pointerId !== held.pointerId) return;

    const dx = event.clientX - held.x;
    const dy = event.clientY - held.y;

    if (!held.dragging) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) >= INTENT_PX) {
        release();

        return;
      }

      if (Math.abs(dx) < INTENT_PX) return;

      held.dragging = true;
    }

    held.dx = dx;
    held.row.style.transform = `translateX(${dx}px)`;
  }

  function onUp(event: PointerEvent): void {
    if (held === null || event.pointerId !== held.pointerId) return;

    const entry = release();

    if (entry === null || !entry.dragging) return;

    reset(entry);

    const width = entry.row.getBoundingClientRect().width || entry.row.offsetWidth;

    if (width <= 0 || Math.abs(entry.dx) < width * COMMIT) return;

    if (entry.dx > 0) options.onComplete(entry.id);
    else options.onMenu(entry.id);
  }

  function onCancel(): void {
    const entry = release();

    if (entry?.dragging) reset(entry);
  }

  function onDown(event: PointerEvent): void {
    if (held !== null || event.pointerType !== 'touch' || options.arranging()) return;
    if (typeof window.matchMedia !== 'function' || !window.matchMedia(PHONE).matches) return;
    if (event.clientX < EDGE_PX || event.clientX > window.innerWidth - EDGE_PX) return;

    const target = event.target;

    if (!(target instanceof Element) || target.closest(OWN_CONTROLS) !== null) return;

    const row = target.closest<HTMLElement>('[data-task-row]');
    const id = Number(row?.getAttribute('data-task-id'));

    if (row === null || row.closest(LIST) === null || !Number.isFinite(id) || id <= 0) return;

    held = { id, row, pointerId: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dragging: false };
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onCancel, true);
  }

  document.addEventListener('pointerdown', onDown, true);

  return () => {
    const entry = release();

    if (entry?.dragging) entry.row.style.removeProperty('transform');
    document.removeEventListener('pointerdown', onDown, true);
  };
}
