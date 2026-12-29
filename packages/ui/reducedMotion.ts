/**
 * Less motion: the account's own switch (`body.tasks-reduce-motion`, written by
 * `AppearancePreference` on the web and by `look.ts` on the desktop) OR the
 * OS's `prefers-reduced-motion`. Either one is a yes.
 *
 * ⚠️ THE CSS ALREADY OBEYS THE SWITCH (`shared/appearance.css` zeroes every
 * transition under it), BUT NOT THE OS. An inline `transitionDuration` on a
 * Tier A style is reached by the first and not the second, so a component
 * that animates asks this and drops its duration itself.
 *
 * The phone keeps its own store (`apps/mobile/src/ui/reduceMotion.ts`), which
 * also holds the stored setting; off the DOM this answers `false`.
 */

import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';
const SWITCH = 'tasks-reduce-motion';

/** Asked once, now — for code outside React (a gesture, a timer). */
export function prefersReducedMotion(): boolean {
  if (typeof document !== 'undefined' && document.body?.classList.contains(SWITCH)) return true;

  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;
}

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};

  const media = typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
  media?.addEventListener?.('change', onChange);
  // The switch flips without a reload when Appearance is saved.
  const observer = typeof MutationObserver === 'function' && document.body ? new MutationObserver(onChange) : null;
  observer?.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  return () => {
    media?.removeEventListener?.('change', onChange);
    observer?.disconnect();
  };
}

/** Live: re-renders when either the OS setting or the account's switch changes. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
}
