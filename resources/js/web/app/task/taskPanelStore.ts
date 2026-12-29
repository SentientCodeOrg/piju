/**
 * Which task the React panel is showing, if any — the store itself, no React.
 *
 * ⚠️ THE SAME SHAPE `settings/openStore.ts` USES, AND FOR THE SAME REASON —
 * `seams.ts`'s `openDrawer`/`closeDrawer` write here (work-surfaces page 10
 * stage 2), and `seams.ts` is imported by call sites that must not pull React
 * in just to press a row. `openStore.ts`'s own docblock names the cost line
 * this avoids; the same bargain holds here.
 *
 * ⚠️ SPLIT OUT OF `panel.ts` SO NOTHING THAT MUST STAY REACT-FREE IMPORTS IT.
 * `panel.ts` still imports `react` at its own top level for `useTaskPanel`,
 * and an ES module's top-level imports run the moment anything imports it, no
 * matter which of its exports is actually reached for — so `seams.ts` imports
 * THIS file, never `panel.ts`. `panel.ts` re-exports everything here for the
 * callers that already import it (`TaskPanelHost.tsx` and the rest of the
 * React tree) — every such caller keeps working unchanged.
 *
 * ⚠️ ONE WRITER PER MOMENT, LIKE `openStore.ts`'s `SettingsOpen`.
 * `openDrawer`/`closeDrawer` are the only two callers; nothing else touches
 * this store.
 */

export interface TaskPanelOpen {
  openBoards?: boolean;
  /** The task the panel is showing, or `null` when it is closed. */
  taskId: number | string | null;
}

const CLOSED: TaskPanelOpen = { taskId: null };

let open: TaskPanelOpen = CLOSED;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/**
 * Open the panel on `taskId`.
 *
 * ⚠️ NOTIFIES EVEN WHEN THE SAME ID IS ALREADY OPEN, unlike `closeTaskPanel`'s
 * repeat-close guard below. Pressing a row the reader already has open is a
 * real "re-ask the server" gesture — `TaskPanelHost` re-fetches on every
 * `taskId` it is handed, and a caller that presses the same row twice (a
 * stale row before its own re-render, a second click while the first fetch is
 * still in flight) means it again. Skipping the notify here would silently
 * turn a deliberate refresh into a no-op.
 */
export function openTaskPanel(taskId: number | string, openBoards = false): void {
  open = { taskId, ...(openBoards ? { openBoards: true } : {}) };
  notify();
}

/** Close the panel. A repeat close (already closed) notifies nobody. */
export function closeTaskPanel(): void {
  if (open.taskId === null) return;

  open = CLOSED;
  notify();
}

export function readTaskPanel(): TaskPanelOpen {
  return open;
}

/** For a non-React caller — `seams.ts`'s `openDrawer`/`closeDrawer`. */
export function subscribeTaskPanel(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** For tests: back to closed, with nobody notified of anything they missed. */
export function forgetTaskPanel(): void {
  open = CLOSED;
}
