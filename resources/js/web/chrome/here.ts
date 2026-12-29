/**
 * Where the screen says it is, for the shell to read.
 *
 * ⚠️ A STORE, NOT A DOM SWEEP. Until Phase 3 the chrome was Blade and
 * `useChrome()` corrected it after the fact by toggling `active` on links the
 * document had drawn. The shell is React now and re-renders from its props,
 * so a screen publishes its URL and its nav keys here and the shell subscribes
 * with `useSyncExternalStore`. One writer per commit — the screen on stage —
 * and one reader.
 *
 * ⚠️ MODULE STATE, ON PURPOSE. A context would need the shell to wrap the
 * screen and the screen to reach up through it; Inertia's persistent layout
 * does wrap the screen, but a store the screen writes in a layout effect is
 * simpler and survives the screen being tested without a shell around it —
 * every screen test renders a container bare, and publishing into a store
 * nobody reads costs nothing.
 */

import { useSyncExternalStore } from 'react';

export interface Here {
  /** The page's path, with no query. '' until a screen has spoken. */
  url: string;
  /**
   * The nav keys the screen named, or null to let the path decide — the same
   * `null` the old `syncChrome` accepted for "use the prefix rule".
   */
  keys: readonly string[] | null;
}

const NOWHERE: Here = { url: '', keys: null };

let here: Here = NOWHERE;
const listeners = new Set<() => void>();

function sameKeys(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null || b === null) return a === b;

  return a.length === b.length && a.every((key, index) => key === b[index]);
}

/** Say where the screen is. A repeat of the current answer notifies nobody. */
export function publishHere(next: Here): void {
  if (next.url === here.url && sameKeys(next.keys, here.keys)) return;

  here = next;
  listeners.forEach((listener) => listener());
}

export function readHere(): Here {
  return here;
}

export function subscribeHere(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** For tests: back to "no screen has spoken". */
export function forgetHere(): void {
  here = NOWHERE;
  listeners.forEach((listener) => listener());
}

/** The shell's subscription. */
export function useHere(): Here {
  return useSyncExternalStore(subscribeHere, readHere, readHere);
}
