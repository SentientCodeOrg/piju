/**
 * The Arrange panel's own docked/overlay switch — shared by `CalendarHost.tsx`
 * and `AgendaHost.tsx` (calendar-scroll plan, decision E, step 3; the two
 * hosts used to carry byte-identical copies of this hook, `layoutStyles` and
 * `MINE_ARRANGE_OPEN_MIN_WIDTH` — review m2 — until this file).
 *
 * ⚠️ MATCHES `shared/mine.css`'s OWN `@container (max-width: 759px)` BREAK,
 * ON `[data-mine-arrange-layout]` — NOT THE SCOPE (review B1). The scope
 * (`#tasks-mine-calendar-scope`/`#tasks-mine-agenda-scope`) is a partial
 * desktop shares (`apps/desktop/src/views/MineCalendar.tsx`/`MineAgenda.tsx`
 * carry the same two scope attributes, keeping their own pile until step 12)
 * — `container-type: inline-size` on the scope would have given desktop's
 * scope containment and an independent formatting context it never asked
 * for, and broken `Mine.test.tsx`'s "repeats none of the web's selectors"
 * check. The layout row is web-only, so this hook — and the CSS rule it
 * matches — read that row instead, never the scope around it.
 *
 * ⚠️ A `useLayoutEffect`, NOT `useEffect` (review M4). Measuring after paint
 * left the panel open — its own uncontrolled `useWindowDimensions()`
 * fallback answers `true` before any measurement lands — for one visible
 * frame on every narrow load, which recurred on every calendar ↔ agenda
 * visit because the host remounts. A layout effect (and the state update it
 * makes, since React flushes a layout effect's own `setState` before the
 * browser paints) measures and corrects before anything is shown.
 *
 * ⚠️ ESCAPE CLOSES HERE, TIER B, NOT INSIDE `MineArrangePanel.tsx` (review
 * m6). `@piju/ui`'s own `View` never forwards `onKeyDown` to the DOM at all
 * (`primitives.tsx`'s own destructure list) — only `Pressable`/`Text` do —
 * so an `onKeyDown` on the sheet's own root View is silently dropped; a
 * document-level listener, the same shape `useMinePickerEscape.ts` already
 * uses for the toolbar's pickers, is what this needs. `MineArrangePanel.tsx`
 * itself still returns focus to the toggle on any open→closed transition,
 * from whatever closed it — the ✕, this listener, or a future caller.
 *
 * ⚠️ CLOSED UNLESS CHOSEN (owner, 2026-09-28): a reader who never toggled
 * the panel gets the calendar at full width; only a stored `true` opens it.
 *
 * ⚠️ STEP 4 — `initialOpen` FOLDS THE STORED PREFERENCE IN, WIDTH-GATED.
 * `CalendarPreference::ARRANGE_FALLBACK`'s own rule: `null` means "never
 * chosen", so this keeps the width-only default; a stored `true`/`false`
 * applies ONLY where the panel DOCKS (§7 P: "stored true/false applies where
 * it docks; the overlay always starts closed on load") — an overlay sheet
 * ignores it on the INITIAL measurement, exactly as if nothing had been
 * chosen, because a phone reader who left the panel open on a wide monitor
 * should not have it cover the calendar the moment they open this page on
 * their phone. `docked` is `null` until the first real measurement lands
 * (jsdom's own zero-width "unmeasurable" case, see `measure()` below), so the
 * uncontrolled default before that stays `true` — the same guess this hook
 * always made pre-measurement.
 *
 * ⚠️ `onOpenChange` FIRES ONLY ON A REAL TOGGLE, NEVER ON THE MEASURED OR
 * STORED DEFAULT LANDING — a host POSTs this to `rememberArrange()`, and a
 * width-driven correction (resizing the browser) is not "the reader chose a
 * state", so it must never write one.
 *
 * ⚠️ REVIEW — AN OVERLAY TOGGLE IS NEVER REMEMBERED (§7 P: "stored true/false
 * applies where it docks; the overlay always starts closed on load" reads the
 * other half too: a phone reader who opens the overlay sheet, then closes it,
 * must not silently flip the desktop's own remembered `open` the next time
 * this reader is back on a wide monitor). `onOpenChange` therefore fires only
 * while `docked` — the SAME measurement `initialOpen` is already gated on,
 * restated here for the live toggle rather than only the initial one.
 * `storedOpen` is what was actually persisted (or the reader's stored
 * preference, verbatim, before any toggle at all) — a host's own filter POST
 * must send THIS, never the merely-measured `open` above, or a filter change
 * made while an overlay happens to be open would silently write that
 * transient state back as if it were chosen.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet } from '@piju/ui';

/** Shared by both hosts' `#tasks-mine-*-scope` wrapper. */
export const layoutStyles = StyleSheet.create({
  arrangeLayout: { flexDirection: 'row', alignItems: 'flex-start', gap: 12.8 },
  arrangeMain: { flex: 1, minWidth: 0 },
});

const MINE_ARRANGE_OPEN_MIN_WIDTH = 760;

export function useMineArrangeOpen(
  scopeId: string,
  /** The reader's stored `arrange.open` — `null` (never chosen) keeps the width-only default. Omitted, same as `null`. */
  initialOpen: boolean | null = null,
  /** A REAL toggle (the ✕, the toggle button, Escape) — never the width-driven default. The host POSTs this. */
  onOpenChange?: (open: boolean) => void
): { open: boolean; onToggleOpen: () => void; storedOpen: boolean | null } {
  // A stored choice shows from the first frame; the first measurement drops it where the panel would overlay.
  const [manualOpen, setManualOpen] = useState<boolean | null>(initialOpen);
  // Whether the layout row is currently wide enough to dock — see this
  // file's own top docblock ("AN OVERLAY TOGGLE IS NEVER REMEMBERED").
  // `true` before the first real measurement lands.
  const [docked, setDocked] = useState(true);
  // Whether the stored preference has already been applied — see this
  // file's own top docblock: only the FIRST real measurement may apply it.
  const appliedStored = useRef(false);
  // The last value actually worth persisting — the reader's OWN stored
  // preference until a real, DOCKED toggle replaces it. Never the merely
  // measured `open` above.
  const [storedOpen, setStoredOpen] = useState<boolean | null>(initialOpen);

  useLayoutEffect(() => {
    const row = document.getElementById(scopeId)?.querySelector<HTMLElement>('[data-mine-arrange-layout]') ?? null;

    if (row === null) return undefined;

    // ⚠️ A ZERO WIDTH IS "UNMEASURABLE", NOT "NARROW" — jsdom (this file's
    // own test suite) never runs layout, so `getBoundingClientRect()`
    // always answers zeros there; treating that as "narrow" would default
    // every host test to a closed panel none of them asked for. A real,
    // mounted row in a real browser is never genuinely zero-wide.
    const measure = (): void => {
      const width = row.getBoundingClientRect().width;

      if (width === 0) return;

      const isDocked = width >= MINE_ARRANGE_OPEN_MIN_WIDTH;

      setDocked(isDocked);

      // The stored preference survives only the FIRST real measurement, and
      // only where it docks — see this file's own top docblock. A later
      // resize across the docked/overlay boundary never re-applies it: that
      // is a live width change, not a fresh load.
      if (!appliedStored.current) {
        appliedStored.current = true;

        if (!isDocked) {
          setManualOpen(null);
        }
      }
    };

    measure();

    // ⚠️ GUARDED — jsdom implements no `ResizeObserver` at all; `AppBar.tsx`'s
    // own identical guard.
    if (typeof ResizeObserver !== 'function') return undefined;

    const observer = new ResizeObserver(measure);

    observer.observe(row);

    return () => observer.disconnect();
    // `initialOpen` deliberately excluded — see `appliedStored`'s own note,
    // this reads it only once, off whatever the mount was called with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeId]);

  // Closed until the reader opens it (owner, 2026-09-28): the calendar gets the width.
  const open = manualOpen ?? false;

  const close = useCallback(() => {
    setManualOpen(false);

    // Overlay toggles are not remembered — see this file's own top docblock.
    if (docked) {
      setStoredOpen(false);
      onOpenChange?.(false);
    }
  }, [onOpenChange, docked]);

  useEffect(() => {
    if (!open) return undefined;

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || event.defaultPrevented) return;

      event.preventDefault();
      close();
    }

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, close]);

  return {
    open,
    onToggleOpen: () => {
      const next = !open;

      setManualOpen(next);

      // Overlay toggles are not remembered — see this file's own top docblock.
      if (docked) {
        setStoredOpen(next);
        onOpenChange?.(next);
      }
    },
    storedOpen,
  };
}
