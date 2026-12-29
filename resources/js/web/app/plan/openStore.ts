/**
 * Where the "Plan with AI" modal is open, if it is — the store itself, pure JS, no React.
 *
 * Modelled on `resources/js/web/settings/openStore.ts` and `resources/js/web/app/task/taskPanelStore.ts`.
 *
 * Can be opened from:
 * 1. Masthead "Plan with AI" button (via `planWithAi()?.open()`)
 * 2. Document-level delegated click on `[data-plan-ai-open]`
 * 3. `window.TasksPlanWithAi.open()`
 */

export interface PlanWithAiOpen {
  open: boolean;
  initialBoardId?: number;
  /** Material to start from and its board — a note's "Make tasks" (D6 of the notes bigger-items plan). */
  seed?: { text: string; spaceId?: number };
}

const CLOSED: PlanWithAiOpen = { open: false };

let current: PlanWithAiOpen = CLOSED;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/** Open the Plan with AI modal, optionally specifying an initial destination board ID. */
export function openPlanWithAi(boardId?: number, seed?: { text: string; spaceId?: number }): void {
  current = { open: true, initialBoardId: boardId, seed };
  notify();
}

/** Close the Plan with AI modal. A repeat close notifies nobody. */
export function closePlanWithAi(): void {
  if (!current.open) return;

  current = CLOSED;
  notify();
}

export function isPlanWithAiOpen(): boolean {
  return current.open;
}

export function readPlanWithAiOpen(): PlanWithAiOpen {
  return current;
}

export function subscribePlanWithAi(listener: () => void): () => void {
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
