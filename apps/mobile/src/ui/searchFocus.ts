/**
 * The Search quick action opens Search with the keyboard up — one tap saved.
 * A request made before SearchScreen has mounted (a cold start) is held and
 * taken by the first screen that listens.
 */
const listeners = new Set<() => void>();
let pending = false;

export function requestSearchFocus(): void {
  if (listeners.size === 0) pending = true;
  else listeners.forEach((fn) => fn());
}

export function onSearchFocusRequest(fn: () => void): () => void {
  listeners.add(fn);

  if (pending) {
    pending = false;
    fn();
  }

  return () => {
    listeners.delete(fn);
  };
}
