/**
 * Where either half of the weekly bookend is open, if it is — one store for
 * both drawers, `plan-week.js`'s own reason kept here: they share the week
 * on screen and the one endpoint that answers both, and are never both the
 * reader's subject at once.
 *
 * ⚠️ `day` TRAVELS IN THE OPEN CALL, NEVER READ OFF A CANVAS — `./planCloseStore.ts`'s
 * own note, verbatim: React's hour grid emits no `data-agenda-canvas`, so the
 * button that opens either drawer (the page's own head, batch 13c2) hands
 * over the day on screen.
 *
 * ⚠️ `monday` IS THE CLOSING DRAWER'S OWN OVERRIDE, for "Close last week" —
 * one window, two Mondays, all through the current week while last week's is
 * still unclosed (`plan-week-close.blade.php`'s own docblock). Absent, the
 * closing drawer asks about the week `day` falls in; present, it asks about
 * that Monday instead — the caller already knows it (`data-week-monday`, the
 * button's own attribute in the vanilla page) and hands it over the same way
 * `day` is handed over.
 */

export type PlanWeekOpen =
  | { open: false }
  | { open: true; which: 'open'; day: string }
  | { open: true; which: 'close'; day: string; monday: string | null };

const CLOSED: PlanWeekOpen = { open: false };

let current: PlanWeekOpen = CLOSED;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/** The opening drawer — "This week", up to five sentences. */
export function openPlanWeekOpen(day: string): void {
  current = { open: true, which: 'open', day };
  notify();
}

/** The closing drawer — the reckoning. `monday` overrides for "Close last week". */
export function openPlanWeekClose(day: string, monday?: string): void {
  current = { open: true, which: 'close', day, monday: monday ?? null };
  notify();
}

export function closePlanWeek(): void {
  if (!current.open) return;

  current = CLOSED;
  notify();
}

export function isPlanWeekOpen(): boolean {
  return current.open;
}

export function readPlanWeekOpen(): PlanWeekOpen {
  return current;
}

export function subscribePlanWeek(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** For tests: reset store back to closed state without subscribers. */
export function _resetForTests(): void {
  current = CLOSED;
  listeners.clear();
}
