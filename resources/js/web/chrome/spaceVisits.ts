import { useEffect, useState } from 'react';
import { decodeSpaceVisits, mergeSpaceVisits, type SpaceVisits } from '@piju/core/store/spaceVisits';

const eventName = 'piju:space-visit';
const keyFor = (accountId: number) => `piju:space-visits:${accountId}`;
const pendingKey = (accountId: number) => `${keyFor(accountId)}:pending`;
const hiddenKey = (accountId: number) => `${keyFor(accountId)}:hidden`;
const inFlight = new Map<number, Promise<void>>();
function read(key: string): SpaceVisits {
  try { return decodeSpaceVisits(localStorage.getItem(key)); } catch { return {}; }
}
export function readSpaceVisits(accountId: number): string[] {
  const hidden = read(hiddenKey(accountId));
  return Object.entries(mergeSpaceVisits(read(keyFor(accountId)), read(pendingKey(accountId))))
    .filter(([key, at]) => hidden[key] === undefined || at > hidden[key]).map(([key]) => key);
}
export function forgetWebSpaceVisits(accountId: number, keys?: readonly string[]): Promise<void> {
  const visits = Object.fromEntries(Object.entries(mergeSpaceVisits(read(keyFor(accountId)), read(pendingKey(accountId))))
    .filter(([key]) => keys === undefined || keys.includes(key)).map(([key, at]) => [key, Math.max(0, at)]));
  try { localStorage.setItem(hiddenKey(accountId), JSON.stringify(mergeSpaceVisits(read(hiddenKey(accountId)), visits))); }
  catch { return Promise.reject(new Error('Could not save recent spaces.')); }
  window.dispatchEvent(new Event(eventName));
  return syncWebSpaceVisits(accountId);
}
export function rememberWebSpaceVisit(accountId: number, key: string, at = Date.now()): void {
  try { localStorage.setItem(pendingKey(accountId), JSON.stringify(mergeSpaceVisits(read(pendingKey(accountId)), { [key]: at }))); }
  catch { return; }
  window.dispatchEvent(new Event(eventName));
}

/** Retry offline visits on navigation, focus and reconnection. Each account owns its cache. */
export function syncWebSpaceVisits(accountId: number): Promise<void> {
  const held = inFlight.get(accountId);
  if (held) return held.then(() => syncWebSpaceVisits(accountId));
  const work = (async () => {
    const cached = localStorage.getItem(keyFor(accountId));
    if (cached?.trimStart().startsWith('[')) {
      // Old history has no timestamps: import it as older than any known visit.
      const legacy = Object.fromEntries(Object.keys(read(keyFor(accountId))).filter(key => /^\d+:\d+$/.test(key)).map(key => [key, 0]));
      localStorage.setItem(pendingKey(accountId), JSON.stringify(mergeSpaceVisits(legacy, read(pendingKey(accountId)))));
      localStorage.setItem(keyFor(accountId), JSON.stringify(legacy));
    }
    for (const [key, at] of Object.entries(read(pendingKey(accountId)))) {
      const id = key.split(':')[1];
      const csrf = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
      const response = await fetch(`/spaces/${id}/visit`, { method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}) },
        body: JSON.stringify({ at, account_id: accountId }),
      });
      if (!response.ok && response.status !== 404) return;
      const pending = read(pendingKey(accountId));
      if (pending[key] === at) delete pending[key];
      // Keep the confirmed visit visible until the refreshed list arrives.
      if (response.ok) localStorage.setItem(keyFor(accountId), JSON.stringify(mergeSpaceVisits(read(keyFor(accountId)), { [key]: at })));
      localStorage.setItem(pendingKey(accountId), JSON.stringify(pending));
    }
    const hidden = read(hiddenKey(accountId));
    if (Object.keys(hidden).length > 0) {
      const csrf = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
      const response = await fetch('/spaces/visits/forget', { method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}) },
        body: JSON.stringify({ visits: hidden, account_id: accountId }),
      });
      if (!response.ok) return;
      const pending = read(hiddenKey(accountId));
      const cached = read(keyFor(accountId));
      for (const [key, at] of Object.entries(hidden)) {
        if (pending[key] === at) delete pending[key];
        if (cached[key] <= at) delete cached[key];
      }
      localStorage.setItem(keyFor(accountId), JSON.stringify(cached));
      localStorage.setItem(hiddenKey(accountId), JSON.stringify(pending));
    }
    const response = await fetch('/spaces/visits', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (!response.ok) return;
    const answer = await response.json() as { account_id: number; visits: SpaceVisits };
    if (answer.account_id !== accountId) return;
    localStorage.setItem(keyFor(accountId), JSON.stringify(answer.visits));
    window.dispatchEvent(new Event(eventName));
  })().catch(() => undefined).finally(() => { inFlight.delete(accountId); });
  inFlight.set(accountId, work);
  return work;
}
export function useSpaceVisits(accountId: number | undefined): string[] {
  const [keys, setKeys] = useState<string[]>(() => accountId === undefined ? [] : readSpaceVisits(accountId));
  useEffect(() => {
    const refresh = () => setKeys(accountId === undefined ? [] : readSpaceVisits(accountId));
    refresh();
    window.addEventListener(eventName, refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener(eventName, refresh); window.removeEventListener('storage', refresh); };
  }, [accountId]);
  return keys;
}
