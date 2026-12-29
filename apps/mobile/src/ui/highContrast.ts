import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * The OS's own "increase contrast" flag, live — mirrors `reduceMotion.ts`'s
 * shape exactly (one module-level store, one `AccessibilityInfo` listener
 * shared across every caller via `useSyncExternalStore`), but never the
 * stored setting: iOS names it Increase Contrast (`isDarkerSystemColorsEnabled`,
 * `darkerSystemColorsChanged`), Android names it high text contrast
 * (`isHighTextContrastEnabled`, `highTextContrastChanged`) — one call reads
 * the platform's own pair. Effective contrast is this OR'd with the stored
 * `high_contrast` setting, which is `state.tsx`'s job, the same way the web
 * ORs its own setting with `prefers-contrast: more`.
 */
let on = false;
let started = false;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

function start(): void {
  if (started) return;
  started = true;

  // ⚠️ A REAL `try`, `reduceMotion.ts`'s OWN REASON — a test's `react-native`
  // mock that never mentions `AccessibilityInfo` or `Platform` throws the
  // moment either name is read, before any `?.` on it runs.
  try {
    const read = Platform.OS === 'ios'
      ? AccessibilityInfo.isDarkerSystemColorsEnabled
      : AccessibilityInfo.isHighTextContrastEnabled;
    const event = Platform.OS === 'ios' ? 'darkerSystemColorsChanged' : 'highTextContrastChanged';

    read?.().then((value) => {
      if (value !== on) {
        on = value;
        notify();
      }
    }).catch(() => {});

    AccessibilityInfo.addEventListener?.(event, (value: boolean) => {
      on = value;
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
  return on;
}

export function useOSHighContrast(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
