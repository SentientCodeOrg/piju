/**
 * The reader's notes and open tasks in macOS Spotlight (`spotlight.rs`).
 * One place feeds it: after every revision — a sync's apply and a local
 * write alike bump one — main reads what it holds and sends the difference
 * from its last send. A profile's first send this launch replaces its whole
 * domain, so what went while PiJu was closed leaves Spotlight too.
 * Completed and deleted tasks are not indexed: a done task found by title
 * would open as clutter, and a deleted one is not in `tasks` at all. Nor is
 * an offline create (negative id): the link could not name it for long — the
 * adopted row, under its server id, arrives in the next diff.
 *
 * Settings → Desktop → General → "Show notes and tasks in Spotlight": per
 * device, ON by default; off deletes everything PiJu indexed.
 */
import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Db } from '@piju/core/store/db';
import { snippetAround } from '@piju/core/view/notes';

import { itemLink } from './itemLinks';
import { isMac } from './quickRelay';

// ponytail: the 5,000 most recently changed — one batch, a quick diff; page the sends if a reader needs older items found.
export const SPOTLIGHT_CAP = 5000;
const SNIPPET = 160;
const OFF = 'desktop.spotlight';

export interface SpotlightItem { id: string; title: string; snippet: string; container: string | null }

export function spotlightOn(): boolean {
  try { return localStorage.getItem(OFF) !== '0'; } catch { return true; }
}

/** domain → (identifier → what was sent), this launch. */
const sent = new Map<string, Map<string, string>>();
const turnedOn = new Set<() => void>();
let queue: Promise<unknown> = Promise.resolve();

export function setSpotlightOn(on: boolean): void {
  try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, '0'); } catch { /* this launch keeps the default */ }
  if (on) { turnedOn.forEach(again => again()); return; }
  queue = queue.then(() => { sent.clear(); return invoke('spotlight_clear', { domain: null }); }).catch(() => undefined);
}

const domainOf = (profileId: string) => `profile:${profileId}`;

/** Sign-out and erasure: this profile's results leave Spotlight. */
export function forgetSpotlight(profileId: string): void {
  // In the queue: a send already in flight must not re-mark the domain as sent after it is gone.
  queue = queue.then(() => { sent.delete(domainOf(profileId)); return invoke('spotlight_clear', { domain: domainOf(profileId) }); }).catch(() => undefined);
}

/** Flattened prose — markdown and any raw HTML gone — cut for a result's line. */
const snippetOf = (text: string | null) => snippetAround((text ?? '').replace(/<[^>]*>/g, ' '), SNIPPET);

export async function spotlightItems(db: Db, profileId: string): Promise<SpotlightItem[]> {
  const rows = await db.all<{ kind: 'note' | 'task'; tenant_id: number; id: number; title: string; text: string | null; space: string | null }>(
    `select * from (
       select 'note' as kind, tenant_id, id, title, substr(body, 1, 400) as text, null as space, coalesce(updated_at, '') as at from notes where id > 0
       union all
       select 'task', t.tenant_id, t.id, t.title, substr(t.description, 1, 400), s.name, coalesce(t.updated_at, '') from tasks t
         left join spaces s on s.tenant_id = t.tenant_id and s.id = t.space_id
         where t.completed_at is null and t.id > 0
     ) order by at desc limit ?`,
    [SPOTLIGHT_CAP],
  );
  return rows.map(row => ({
    id: itemLink(row.kind, Number(row.tenant_id), Number(row.id), profileId),
    title: row.title,
    snippet: snippetOf(row.text),
    container: row.space,
  }));
}

/** Send what changed since this profile's last send — or the whole set, replacing the domain, on its first. Marked sent only once Spotlight said yes; a refusal is retried on the next revision. */
export async function syncSpotlight(db: Db, profileId: string): Promise<void> {
  if (!spotlightOn()) return;
  const domain = domainOf(profileId);
  const items = await spotlightItems(db, profileId);
  const before = sent.get(domain);
  const now = new Map(items.map(item => [item.id, JSON.stringify([item.title, item.snippet, item.container])]));
  const changed = before ? items.filter(item => before.get(item.id) !== now.get(item.id)) : items;
  const removed = before ? [...before.keys()].filter(id => !now.has(id)) : [];
  if (before && changed.length === 0 && removed.length === 0) return;
  await invoke('spotlight_update', { domain, items: changed, removed, reset: !before });
  if (spotlightOn()) sent.set(domain, now);
}

/** Main's one feed: a quiet second after the last revision, one send at a time. macOS only. */
export function useSpotlight(db: Db, profileId: string, revision: number): void {
  const [again, setAgain] = useState(0);
  useEffect(() => {
    const turned = () => setAgain(n => n + 1);
    turnedOn.add(turned);
    return () => { turnedOn.delete(turned); };
  }, []);
  useEffect(() => {
    if (!isTauri() || !isMac() || !spotlightOn()) return;
    const timer = setTimeout(() => { queue = queue.then(() => syncSpotlight(db, profileId)).catch(() => undefined); }, 1000);
    return () => clearTimeout(timer);
  }, [db, profileId, revision, again]);
}
