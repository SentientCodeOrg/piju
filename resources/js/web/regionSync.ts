/**
 * Keeps `<html data-week-start data-clock>` in step with `reader.region`
 * across an Inertia visit.
 *
 * ⚠️ BLADE RENDERS ONLY ON A FULL LOAD — `resources/views/inertia.blade.php`
 * writes both attributes once, from `App\Services\RegionPreference`, and an
 * Inertia visit never re-renders that root view. A save on the Profile tab
 * that moves either preference would otherwise leave the DOCUMENT saying the
 * old week start and clock until the next hard reload, even though
 * `reader.region` in the shared props already carries the new answer — the
 * same gap `resources/js/web/appearance.tsx`'s own docblock describes for
 * `data-theme`, closed there by a picker that writes the attribute directly.
 * This is the equivalent for the two preferences that have no such picker:
 * they only ever change through a Profile save, which is a whole-page
 * `PATCH /account/profile` whose ANSWER never repeats `reader.region` (plan
 * §5's `router.flushAll()` handles the STALE-PREFETCH half of that; this
 * handles the DOCUMENT'S OWN attributes for the reader who saved it).
 *
 * ⚠️ TIER B, LIKE `appearance.tsx` — it reads `event.detail.page.props` off
 * an Inertia `router.on('navigate', …)` callback, which only exists once
 * `createInertiaApp()` has booted. `web/picker.ts`'s vanilla `monthGrid()`
 * and clock faces read the attributes this writes; `core/when/day.ts` never
 * reads the DOM at all — it takes `first`/`clock` as arguments.
 */

import { router } from '@inertiajs/react';

interface Region {
  weekStart: number;
  clock: string;
}

interface ReaderProp {
  region?: Region;
}

function apply(region: Region | undefined): void {
  if (region === undefined) return;

  document.documentElement.setAttribute('data-week-start', String(region.weekStart));
  document.documentElement.setAttribute('data-clock', region.clock);
}

/**
 * Called once at boot with the document's own initial props — so a visit
 * that never fires `navigate` (there is always at least one, the first
 * paint, which needs no sync) still has a reader with a moved preference
 * corrected without waiting on a second visit that may never come.
 */
export function installRegionSync(initialReader: ReaderProp | null | undefined): void {
  apply(initialReader?.region);

  router.on('navigate', (event) => {
    const props = event.detail.page.props as { reader?: ReaderProp };

    apply(props.reader?.region);
  });
}
