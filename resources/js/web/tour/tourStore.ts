/** Open state of the walkthrough — `bug-report/useBugReportOpen.ts`'s shape: module state a menu row can reach. */

import { useEffect, useSyncExternalStore } from 'react';

let open = false;
let onEnd: (() => void) | null = null;
/** Mounted `TourHost`s: the account menu's row draws only while one can answer it. */
let hosts = 0;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (open === next) return;
  open = next;
  listeners.forEach((listener) => listener());
}

export const startTour = (): void => set(true);

export function endTour(): void {
  if (!open) return;
  set(false);
  onEnd?.();
}

/** Called however the reader leaves, and whoever started it: the shell or the account menu. */
export function whenTourEnds(ended: (() => void) | null): void {
  onEnd = ended;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => { listeners.delete(listener); };
}

const isOpen = (): boolean => open;
const hosted = (): boolean => hosts > 0;

export function useTourOpen(): boolean {
  return useSyncExternalStore(subscribe, isOpen, isOpen);
}

/** Whether a mounted host would answer `startTour()`. */
export function useTourAvailable(): boolean {
  return useSyncExternalStore(subscribe, hosted, hosted);
}

/**
 * Called by `TourHost`. ⚠️ A host going away does NOT close the tour: the desktop
 * rebuilds its whole tree when the account's language arrives, which is during a
 * first sign-in — the new host draws the tour again, in the right words.
 */
export function useTourHost(): void {
  useEffect(() => {
    hosts += 1;
    listeners.forEach((listener) => listener());

    return () => {
      hosts -= 1;
      listeners.forEach((listener) => listener());
    };
  }, []);
}
