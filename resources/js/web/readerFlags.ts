/**
 * The reader's own pins and holds (`mine_flags`) and their today, for the row
 * menu's Pin/Unpin and Snooze/"Back to my lists" on EVERY screen — boards,
 * matrix, timeline, calendar, search, the drawer — not only where a Pinned band
 * or the held list happens to be drawn.
 *
 * ⚠️ THE SHARED `mineFlags` PROP (`HandleInertiaRequests`, an always-prop), so a
 * partial reload after a flag write brings it back fresh; `noteFlags()` folds in
 * a write's own answer for the paths that do not reload through Inertia.
 *
 * ⚠️ PUBLISHED AS `window.TasksReaderFlags`, NOT IMPORTED BY `menu/row.ts`: that
 * file is evaluated import-free by ten harnesses (`browserScript()`), and talks
 * to every other module through a window seam.
 */

import { router } from '@inertiajs/react';
import { snoozeDays } from '@piju/core/view/flags';

export interface MineFlagsProp {
  pinned: number[];
  held: number[];
  /** The reader's today (`HostClock`), `Y-m-d`. */
  today: string;
}

let pinned = new Set<string>();
let held = new Set<string>();
let today: string | null = null;

function apply(prop: MineFlagsProp | null | undefined): void {
  if (!prop) return;

  pinned = new Set(prop.pinned.map(String));
  held = new Set(prop.held.map(String));
  today = prop.today;
}

export function installReaderFlags(initial: MineFlagsProp | null | undefined): void {
  apply(initial);

  (window as unknown as { TasksReaderFlags: unknown }).TasksReaderFlags = {
    of: readerFlags,
    note: noteFlags,
    // core's one rule, from the reader's today and week start (`regionSync.ts` writes `data-week-start`).
    snoozeDays: () => snoozeDays(today ?? localDay(), Number(document.documentElement.getAttribute('data-week-start')) || 1),
  };

  router.on('success', (event) => {
    apply((event.detail.page.props as { mineFlags?: MineFlagsProp | null }).mineFlags);
  });
}

function localDay(): string {
  const now = new Date();

  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** What the reader has done to task `id`. */
export function readerFlags(id: string | null): { pinned: boolean; held: boolean } {
  return { pinned: id !== null && pinned.has(id), held: id !== null && held.has(id) };
}

/** A flags write's answer (`{pinned_at, snoozed_until, parked_at}`), applied to task `id`. */
export function noteFlags(id: string, flags: { pinned_at: string | null; snoozed_until: string | null; parked_at: string | null }): void {
  if (flags.pinned_at !== null) pinned.add(id); else pinned.delete(id);

  if (flags.parked_at !== null || (flags.snoozed_until !== null && today !== null && flags.snoozed_until > today)) held.add(id);
  else held.delete(id);
}
