/**
 * Where the "Close the day" drawer is open, if it is — the store itself,
 * pure JS, no React. Modelled on `./openStore.ts` (the "Plan with AI" modal).
 *
 * ⚠️ `day` TRAVELS IN THE OPEN CALL, NEVER READ OFF A CANVAS. The vanilla
 * `plan-close.js` reads the day off `[data-agenda-canvas][data-planner]` at
 * press time; React's own hour grid emits no such attribute
 * (`AgendaHost.tsx`'s own constraint, carried to `/plan`'s clock — two drag
 * engines on one grid otherwise). The button that opens this drawer (the
 * page's own head, batch 13c2) already has the day on screen as a prop and
 * hands it over here.
 */

export type PlanCloseOpen = { open: false } | { open: true; day: string };

const CLOSED: PlanCloseOpen = { open: false };

let current: PlanCloseOpen = CLOSED;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function openPlanClose(day: string): void {
  current = { open: true, day };
  notify();
}

export function closePlanClose(): void {
  if (!current.open) return;

  current = CLOSED;
  notify();
}

export function isPlanCloseOpen(): boolean {
  return current.open;
}

export function readPlanCloseOpen(): PlanCloseOpen {
  return current;
}

export function subscribePlanClose(listener: () => void): () => void {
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
