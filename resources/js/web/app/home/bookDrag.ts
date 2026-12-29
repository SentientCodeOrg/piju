/**
 * Drag a "Needs you now" row onto the pinned Today card to book its next free
 * slot. Mouse only: a touch press is a scroll, and the row menu's "Book a
 * time…" is the touch way in. Modelled on `plan/planClockDrag.ts`, minus the
 * clock — the drop target is one box (`[data-book-drop]`), not a minute.
 *
 * ⚠️ ONE DOCUMENT LISTENER, ARMED ONCE. The rows are React's and re-render
 * under live re-asks, so nothing is bound to a row; the press is classified
 * from its target. A press on the tick, the ⋯, the date cell or a link is the
 * control's own, never a drag.
 */

import { planSlot } from '../../../ui/app/mine/agendaCalc';
import { bookBlock, type PlanBookResult } from '../plan/planBook';
import { read } from '../../write';

const THRESHOLD_PX = 4;
const CLICK_SWALLOW_MS = 400;
/** The Needs-you list, and the controls inside a row that are never a gesture's start — shared with `rowSwipe`. */
export const LIST = '[data-home-list="late"]';
export const OWN_CONTROLS = '[data-complete], [data-row-menu], [data-date-cell], a[href]';
const DROP = '[data-book-drop]';
const FALLBACK_MINUTES = 60;

export interface BookDragOptions {
  /** True while Customise is open: the rows are not drag sources then. */
  arranging(): boolean;
  /** The reader's compose length, for a row that states none. */
  composeMinutes(): number | null;
  onDrop(taskId: number, wanted: number): void;
}

interface Held {
  id: number;
  row: Element;
  x: number;
  y: number;
  ghost: HTMLElement | null;
  over: Element | null;
}

export function bookLength(row: Element, fallback: number | null): number {
  const own = Number(row.getAttribute('data-minutes'));

  if (Number.isFinite(own) && own > 0) {
    return own;
  }

  return fallback !== null && fallback > 0 ? fallback : FALLBACK_MINUTES;
}

export function armBookDrag(options: BookDragOptions): () => void {
  let held: Held | null = null;

  function lift(entry: Held): void {
    const ghost = document.createElement('div');

    ghost.textContent = entry.row.querySelector('[data-open-task]')?.textContent ?? '';
    ghost.setAttribute('data-book-ghost', '');
    ghost.style.cssText =
      'position:fixed;z-index:1100;pointer-events:none;max-width:18rem;padding:.35rem .7rem;border-radius:.6rem;' +
      'background:var(--surface);color:var(--ink);border:1px solid var(--line-strong);box-shadow:0 6px 18px rgba(0,0,0,.18);' +
      'font-size:.8rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    document.body.appendChild(ghost);
    entry.ghost = ghost;
    // ⚠️ A MOUSE DRAG SELECTS TEXT UNDER THE POINTER: freeze selection on the root for the
    // drag and clear whatever was swept before the threshold was crossed.
    document.documentElement.style.userSelect = 'none';
    window.getSelection()?.removeAllRanges();
  }

  function track(entry: Held, event: PointerEvent): void {
    if (entry.ghost !== null) {
      entry.ghost.style.left = `${event.clientX + 12}px`;
      entry.ghost.style.top = `${event.clientY + 12}px`;
    }

    const over = event.target instanceof Element ? event.target.closest(DROP) : null;

    if (over !== entry.over) {
      entry.over?.removeAttribute('data-book-over');
      (entry.over as HTMLElement | null)?.style.removeProperty('outline');
      over?.setAttribute('data-book-over', '');
      (over as HTMLElement | null)?.style.setProperty('outline', '2px solid var(--accent)');
      entry.over = over;
    }
  }

  function swallowNextClick(): void {
    const timer = window.setTimeout(done, CLICK_SWALLOW_MS);

    function done(): void {
      window.clearTimeout(timer);
      window.removeEventListener('click', swallow, true);
    }

    function swallow(event: Event): void {
      event.stopPropagation();
      event.preventDefault();
      done();
    }

    window.addEventListener('click', swallow, true);
  }

  function release(): Held | null {
    const entry = held;

    held = null;
    entry?.ghost?.remove();
    entry?.over?.removeAttribute('data-book-over');
    (entry?.over as HTMLElement | null | undefined)?.style.removeProperty('outline');

    if (entry?.ghost) {
      document.documentElement.style.removeProperty('user-select');
      window.getSelection()?.removeAllRanges();
    }

    document.removeEventListener('pointermove', onMove, true);
    document.removeEventListener('pointerup', onUp, true);
    document.removeEventListener('pointercancel', onCancel, true);
    document.removeEventListener('keydown', onKey, true);

    return entry;
  }

  function onMove(event: PointerEvent): void {
    if (held === null) return;

    if (held.ghost === null) {
      if (Math.hypot(event.clientX - held.x, event.clientY - held.y) < THRESHOLD_PX) return;

      lift(held);
    }

    track(held, event);
  }

  function onUp(): void {
    const entry = release();

    if (entry === null || entry.ghost === null) return;

    swallowNextClick();

    if (entry.over !== null) {
      options.onDrop(entry.id, bookLength(entry.row, options.composeMinutes()));
    }
  }

  function onCancel(): void {
    const entry = release();

    if (entry?.ghost) swallowNextClick();
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') onCancel();
  }

  function onDown(event: PointerEvent): void {
    if (held !== null || event.pointerType !== 'mouse' || event.button !== 0 || options.arranging()) return;

    const target = event.target;

    if (!(target instanceof Element) || target.closest(OWN_CONTROLS) !== null) return;

    const row = target.closest('[data-task-row]');
    const id = Number(row?.getAttribute('data-task-id'));

    if (row === null || row.closest(LIST) === null || !Number.isFinite(id) || id <= 0) return;

    held = { id, row, x: event.clientX, y: event.clientY, ghost: null, over: null };
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onCancel, true);
    document.addEventListener('keydown', onKey, true);
  }

  document.addEventListener('pointerdown', onDown, true);

  return () => {
    release();
    document.removeEventListener('pointerdown', onDown, true);
  };
}

/** `&workspace=N` off the address bar, or '' — the lens rides on every Home read. */
export function workspaceQuery(): string {
  const workspace = new URLSearchParams(window.location.search).get('workspace');

  return workspace ? `&workspace=${encodeURIComponent(workspace)}` : '';
}

/**
 * Book the next free slot of `day` for a task: ask the server where there is
 * room, and book it. When the server cannot be reached the clock decides with
 * `planSlot()` — the same ceil-to-the-step walk the day agenda uses offline.
 */
export async function bookNextSlot(args: { taskId: number; day: string; wanted: number; now?: Date }): Promise<PlanBookResult> {
  const { taskId, day, wanted } = args;
  const answer = await read(`/plan/slot?day=${encodeURIComponent(day)}${workspaceQuery()}&minutes=${encodeURIComponent(String(wanted))}`);
  let slot: { start: number; minutes: number } | null = null;

  if (answer.kind === 'ok') {
    const start = Math.round(Number(answer.body.start));
    const minutes = Math.round(Number(answer.body.minutes));

    if (answer.body.day !== day || !Number.isFinite(start) || !Number.isFinite(minutes)) {
      return { kind: 'refused', error: typeof answer.body.error === 'string' ? answer.body.error : null };
    }

    slot = { start, minutes };
  } else if (answer.kind === 'refused' && answer.unreachable === true) {
    const now = args.now ?? new Date();

    slot = planSlot(now.getHours() * 60 + now.getMinutes(), wanted);
  } else {
    return { kind: 'refused', error: answer.kind === 'refused' ? answer.error : null };
  }

  if (slot === null) {
    return { kind: 'refused', error: null };
  }

  return bookBlock({ taskId, day, start: slot.start, wanted: slot.minutes });
}
