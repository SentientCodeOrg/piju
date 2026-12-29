/**
 * The account's week start and clock — plan
 * `dev-docs/2026-09-25-week-start-and-time-format.md` §6, modelled on
 * `look.ts`'s publish/subscribe shape (a module value, `onRegionChange`,
 * `useRegion()` via `useSyncExternalStore`).
 *
 * ⚠️ `clock` IS RESOLVED AT READ TIME, NEVER CAPTURED. `auto` follows the
 * language (`resolveClock`, plan D3), and the signed-in tree remounts on a
 * locale change (`runtime.ts`'s own `locale?` state) rather than telling this
 * module — so `snapshot()` re-resolves from `desktopLocale()` on every read
 * and is cached only by `(weekStart, timeFormat, locale)` agreeing with the
 * last one, which keeps `useSyncExternalStore`'s snapshot referentially
 * stable between renders when nothing has actually changed.
 */
import { useSyncExternalStore } from 'react';
import { isoDayOf, type TimeFormat, type WeekStart } from '@piju/core/wire/profile';
import { resolveClock } from '@piju/core/when/format';
import { desktopLocale } from './locale';

export interface DesktopRegion {
  weekStart: WeekStart;
  timeFormat: TimeFormat;
}

export const DEFAULT_REGION: DesktopRegion = { weekStart: 'monday', timeFormat: 'auto' };

/** The resolved read: `first` for core's `monthGrid`/`weekStart`/`dayShortcuts`, `clock` for every label. */
export interface RegionSnapshot {
  weekStart: WeekStart;
  timeFormat: TimeFormat;
  first: 1 | 6 | 7;
  clock: '24h' | '12h';
}

/** Main's word to the quick and post-it windows — same origin, same storage, `locale.ts`'s own `MIRROR` pattern. */
const MIRROR = 'desktop.region';

/** Main's last word (the mirror) until it speaks again: the quick and post-it windows read nothing else. */
let published: DesktopRegion = mirroredRegion();
const listeners = new Set<() => void>();

let cacheKey = '';
let cached: RegionSnapshot = snapshotOf(published);

function snapshotOf(region: DesktopRegion): RegionSnapshot {
  return { weekStart: region.weekStart, timeFormat: region.timeFormat, first: isoDayOf(region.weekStart), clock: resolveClock(region.timeFormat, desktopLocale()) };
}

/** The current snapshot, re-resolved against the current locale but referentially stable when nothing moved. */
export function publishedRegion(): RegionSnapshot {
  const key = `${published.weekStart}|${published.timeFormat}|${desktopLocale()}`;
  if (key !== cacheKey) { cacheKey = key; cached = snapshotOf(published); }
  return cached;
}

export function onRegionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// Main calls `publishRegion()` itself, in its own process, on every change — the quick and
// post-it windows never do, so `published` here is only ever `mirroredRegion()`'s one read
// at load, stale for as long as the window stays open. `storage` fires on every OTHER
// same-origin document when one writes `localStorage` (never on the writer's own, so this
// is a no-op in main, which already knows) — the same mechanism `locale.ts` skips in favour
// of an explicit Tauri event, but region has none yet, and this needs no new IPC to work.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key !== MIRROR) return;
    try {
      published = event.newValue === null ? DEFAULT_REGION : parseRegion(JSON.parse(event.newValue) as { weekStart?: unknown; timeFormat?: unknown });
    } catch { published = DEFAULT_REGION; }
    listeners.forEach(listener => listener());
  });
}

export function publishRegion(next: DesktopRegion): void {
  published = next;
  try { localStorage.setItem(MIRROR, JSON.stringify(next)); } catch { /* those windows fall back to the defaults */ }
  listeners.forEach(listener => listener());
}

/** What main last published — a post-it or quick window starts here, same as `locale.ts`'s `mirroredLocale()`. */
export function mirroredRegion(): DesktopRegion {
  try {
    const held = localStorage.getItem(MIRROR);
    return held ? parseRegion(JSON.parse(held) as { weekStart?: unknown; timeFormat?: unknown }) : DEFAULT_REGION;
  } catch { return DEFAULT_REGION; }
}

/** A held/cached value, tolerant of an absent or rubbish field — the same leniency `RegionPreference::normalize()` gives the server. */
export function parseRegion(held: { weekStart?: unknown; timeFormat?: unknown } | null | undefined): DesktopRegion {
  const weekStart = held?.weekStart === 'sunday' || held?.weekStart === 'saturday' || held?.weekStart === 'monday' ? held.weekStart : 'monday';
  const timeFormat = held?.timeFormat === '24h' || held?.timeFormat === '12h' || held?.timeFormat === 'auto' ? held.timeFormat : 'auto';
  return { weekStart, timeFormat };
}

/** A locale change (which remounts the signed-in tree) must repaint every `useRegion()` host too — the resolved `clock` moved. */
export function useRegion(): RegionSnapshot {
  return useSyncExternalStore(onRegionChange, publishedRegion, publishedRegion);
}
