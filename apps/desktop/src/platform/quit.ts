/**
 * Quitting without loss — D7 of `dev-docs/2026-09-24-desktop-post-its.md`.
 *
 * ⌘Q, the app menu's and the tray's Quit are the host's own item (`piju-quit`, not muda's
 * predefined one, which sends `terminate:` and cannot be held). Rust emits
 * `app:quit`; every flusher registered here writes what it holds, then the
 * signed-in profile's own quit guard (`platform/quitSync.ts`, set by
 * `session/runtime.ts`) gets a turn to wait for its queue, and only then does
 * `app_exit` end the process. Rust's own backstop (`src-tauri/src/lib.rs`'s
 * `QUIT_BACKSTOP_SECS`) is sized to outlast the guard's own cap and is for a
 * dead webview alone. A profile closing (`session/runtime.ts`) waits for the
 * same flushers before its database goes.
 */

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

const flushers = new Set<() => Promise<unknown>>();
/** Run once every {@link flushers} has settled: they save what those handed over. */
const finishers = new Set<() => Promise<unknown>>();

/** Run `flush` before the app exits; answers the way to take it back. */
export function beforeQuit(flush: () => Promise<unknown>): () => void {
  flushers.add(flush);
  return () => { flushers.delete(flush); };
}

/** The same, after every flusher has settled. */
export function afterFlush(finish: () => Promise<unknown>): () => void {
  finishers.add(finish);
  return () => { finishers.delete(finish); };
}

/** Every flusher, settled, then every finisher — one that fails still lets the caller go on. */
export async function flush(): Promise<void> {
  await Promise.allSettled([...flushers].map(one => Promise.resolve().then(one)));
  await Promise.allSettled([...finishers].map(one => Promise.resolve().then(one)));
}

/** One at a time — there is exactly one signed-in profile at once. */
let guard: (() => Promise<void>) | null = null;

/**
 * The signed-in profile's own wait-for-sync guard, run after the flushers
 * and before `app_exit`. Answers the way to take it back — `beforeQuit`'s own
 * shape — so a profile switch or sign-out (`session/runtime.ts`'s
 * `closeActive`) cannot leave a stale guard pointing at a closed database.
 */
export function setQuitGuard(next: (() => Promise<void>) | null): () => void {
  guard = next;
  return () => { if (guard === next) guard = null; };
}

/** Flush everything, let the guard have its say, then exit. */
export async function quit(): Promise<void> {
  await flush();
  if (guard) await guard();
  await invoke('app_exit');
}

/** `main.tsx`'s wiring: Rust's `app:quit` is answered by {@link quit}. A failed listen is said, never swallowed. */
export function listenForQuit(): Promise<unknown> {
  return listen('app:quit', () => { void quit(); }).catch(error => { console.error('The Quit menu item is not wired:', error); });
}
