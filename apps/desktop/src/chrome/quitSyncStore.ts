/**
 * The quit-wait modal's own state — `askConfirm`'s shape (`confirmStore.ts`),
 * cut down to what `platform/quitSync.ts` (no React) and `QuitSyncSlot.tsx`
 * (no logic) share: how many queued writes are left, whether the last sync
 * attempt left some stuck, and the "Quit now" button's own handler.
 */

export interface QuitSyncState {
  /** The queue's own depth, re-read after every settled sync attempt. */
  remaining: number;
  /** A sync attempt ended with entries still held — offline, parked or refused. */
  stuck: boolean;
}

let pending: QuitSyncState | null = null;
let onQuitNow: (() => void) | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach(listener => listener());
}

/** Open the modal, or update its count — `stuck` carries over until {@link stuckQuitSync} sets it. */
export function showQuitSync(remaining: number): void {
  pending = { remaining, stuck: pending?.stuck ?? false };
  notify();
}

/** A sync attempt settled with the queue still held — switch the modal's words, keep it open. */
export function stuckQuitSync(): void {
  if (pending === null || pending.stuck) return;
  pending = { ...pending, stuck: true };
  notify();
}

/** Close the modal — the queue drained, "Quit now" was pressed, or the cap fired. */
export function hideQuitSync(): void {
  pending = null;
  onQuitNow = null;
  notify();
}

/** `platform/quitSync.ts`'s own way to answer "Quit now" — one handler, the one open question. */
export function onQuitSyncNow(next: () => void): void {
  onQuitNow = next;
}

/** The "Quit now" button's own click. */
export function pressQuitNow(): void {
  onQuitNow?.();
}

export function readQuitSync(): QuitSyncState | null {
  return pending;
}

export function subscribeQuitSync(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** For tests: back to nothing pending. */
export function forgetQuitSync(): void {
  pending = null;
  onQuitNow = null;
}
