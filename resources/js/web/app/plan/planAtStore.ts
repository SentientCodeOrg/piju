/**
 * Where the "Plan at a time…" window is open, if it is — the store itself,
 * pure JS, no React. Modelled on `./openStore.ts` (the "Plan with AI" modal).
 *
 * ⚠️ EVERY FIELD THE HOST NEEDS TO OPEN PRE-ANSWERED TRAVELS IN THE OPEN
 * CALL. The vanilla `TasksPlanAt.open(element)` read the task id, the title,
 * the day and "what the work still wants" off a backlog row's own DOM
 * attributes (`data-plan-task`, `.tasks-plan-row-title`, `data-plan-minutes`,
 * `data-plan-planned`) — there is no such row here for a React host to read,
 * so the caller (whichever row menu offers "Plan at a time…") computes
 * `wantedMinutes` itself from the backlog row it already has in hand and
 * hands it over explicitly. See `PlanAtHost.tsx`'s own docblock for the
 * `wantedFor()` arithmetic this replaces.
 */

export interface PlanAtOpenRequest {
  taskId: number;
  /** The task's own name — the window's heading. */
  title: string;
  /** `Y-m-d`, the day the clock on screen is drawing. */
  day: string;
  /** "Monday 31 August 2026" — the day in words, off the page's own `dayLabel` prop. */
  dayLabel: string;
  /** What the work still wants, in minutes — `estimate - planned`, floored at 0; the caller's own `wantedFor()`. */
  wantedMinutes: number;
}

export type PlanAtOpen = { open: false } | ({ open: true } & PlanAtOpenRequest);

const CLOSED: PlanAtOpen = { open: false };

let current: PlanAtOpen = CLOSED;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function openPlanAt(request: PlanAtOpenRequest): void {
  current = { open: true, ...request };
  notify();
}

export function closePlanAt(): void {
  if (!current.open) return;

  current = CLOSED;
  notify();
}

export function isPlanAtOpen(): boolean {
  return current.open;
}

export function readPlanAtOpen(): PlanAtOpen {
  return current;
}

export function subscribePlanAt(listener: () => void): () => void {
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
