/**
 * Open state for the global bug-report modal — same shape as
 * `usePlanWithAiOpen`: an external store + `useSyncExternalStore`.
 */

import { useEffect, useSyncExternalStore } from 'react';

type Listener = () => void;

let open = false;
/** Mounted `BugReportHost`s: the account menu's row draws only while one can answer it. */
let hosts = 0;
const listeners = new Set<Listener>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function openBugReport(): void {
  if (open) return;
  open = true;
  emit();
}

export function closeBugReport(): void {
  if (!open) return;
  open = false;
  emit();
}

export function isBugReportOpen(): boolean {
  return open;
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): boolean {
  return open;
}

export function useBugReportOpen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Called by `BugReportHost`: while it is mounted, a press can open it. */
export function useBugReportHost(): void {
  useEffect(() => {
    hosts += 1;
    emit();
    return () => {
      hosts -= 1;
      emit();
    };
  }, []);
}

const hosted = (): boolean => hosts > 0;

/** Whether a mounted host would answer `openBugReport()` — the menu row's gate. */
export function useBugReportAvailable(): boolean {
  return useSyncExternalStore(subscribe, hosted, hosted);
}
