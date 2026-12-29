import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Reduce Motion, live — mirrors `surface.tsx`'s reduce-transparency read
 * (module load + `addEventListener`). Read by Focus's glass morph and its deck
 * move, the phone's `prefers-reduced-motion`, and now every `Swipeable` row and
 * every drag-reorder list on screen.
 *
 * ⚠️ ONE MODULE-LEVEL STORE, ONE `AccessibilityInfo` LISTENER — NOT ONE PER
 * CALLER. `useReduceMotion()` used to be its own `useState`/`useEffect` pair,
 * fine for the handful of call sites it had; a `Swipeable` row is one per task
 * on screen, so a list of a few hundred rows was a few hundred live listeners
 * doing the same read. `useSyncExternalStore` shares the one subscription
 * `start()` opens across every caller, and each gets the current value back
 * synchronously rather than waiting a render for its own effect to run.
 *
 * ⚠️ THE EFFECTIVE VALUE IS THE OS OR THE STORED SETTING, NEVER THE STORED
 * SETTING ALONE (row 7c) — the same rule `highContrast.ts` states for
 * contrast. Unlike contrast, the OR happens IN HERE rather than in
 * `state.tsx`, because every caller of {@link useReduceMotion} — Swipeable,
 * drag-reorder, Focus's glass morph — reads this module directly, never
 * `app.look`; {@link setStoredReduceMotion} is `state.tsx`'s one way to tell
 * this store what the account's own row says.
 */
let reduce = false;
let storedReduce = false;
let started = false;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/** Told by `state.tsx` whenever `app.look.reduceMotion` changes. */
export function setStoredReduceMotion(value: boolean): void {
  if (value !== storedReduce) {
    storedReduce = value;
    notify();
  }
}

function start(): void {
  if (started) return;
  started = true;

  // ⚠️ A REAL `try`, NOT JUST OPTIONAL CHAINING — a test's own `react-native`
  // mock that never mentions `AccessibilityInfo` at all throws the MOMENT the
  // name is read (Vitest's own guard on an untracked export), before the `?.`
  // on a method of it ever runs. Every such test already means "reduce motion
  // never came up here"; `reduce` just stays at its default `false`.
  try {
    AccessibilityInfo.isReduceMotionEnabled?.().then((value) => {
      if (value !== reduce) {
        reduce = value;
        notify();
      }
    }).catch(() => {});

    AccessibilityInfo.addEventListener?.('reduceMotionChanged', (value) => {
      reduce = value;
      notify();
    });
  } catch {
    // See above.
  }
}

function subscribe(listener: () => void): () => void {
  start();
  listeners.add(listener);

  return () => listeners.delete(listener);
}

function getSnapshot(): boolean {
  return reduce || storedReduce;
}

export function useReduceMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
