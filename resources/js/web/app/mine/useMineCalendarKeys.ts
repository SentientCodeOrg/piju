/**
 * The calendar's own keyboard shortcuts — `dev-docs/2026-09-26-calendar-
 * scroll-and-arrange.md`, decision F, step 2. One hook, called from both
 * `CalendarHost.tsx` (year/month/week) and `AgendaHost.tsx` (day/days), so
 * there is exactly one set of guards and one place each key's meaning is
 * written down.
 *
 * `t` today, `j`/`k` next/previous, `d`/`w`/`m`/`y` switch mode — each one
 * does exactly what its own button/pill already does: `t`/`j`/`k` visit
 * `calendarChrome.nav`'s own hrefs the same way `MineCalendarNav`'s pills do
 * (`onNavigate`, an ordinary `router.visit(href, { preserveState: true })`);
 * the mode letters (`a` Agenda, `d` Day, `w`, `m`, `y`) call `onSwitchMode`, which both hosts build from the same
 * code their own `renderLink` posts the new mode from — see
 * `switchCalendarMode` in each host. **No key for Days** (§7 K): `d` is Day,
 * the single-day agenda, never the multi-day span.
 *
 * ⚠️ NOT A SHORTCUT REGISTRY — decision F's own words. This hook binds its
 * own `keydown` listener rather than adding to `web/shortcuts.ts`'s
 * `chordMap`/`KEYS`, because those are unmodified letters bound on every
 * page; a bare `j`/`k`/`m`/… would collide with a task title the reader is
 * about to type on `/mine`'s own list. It DOES reuse that file's guards —
 * `isTyping`/`isPlain` (exported), and `covered()`/`chordHeld()`, published
 * from `window.TasksShortcuts` for exactly this (see that file's own
 * docblock on why those two moved from locals to the published seam).
 *
 * Guards, in order: `event.repeat` (holding a key must not replay it),
 * `isPlain` (no modifier — a shortcut is a bare letter, same rule as `q`/
 * `s`), `isTyping` (a title, a description, a search box), `covered()` (a
 * dialog or menu already over the page), `chordHeld()` (Tab is down — the
 * drawer's own chords own that keystroke), `body.tasks-dragging` (a drag is
 * live — nothing here may steal focus from it), an open picker/popover
 * (`[data-picker-panel]` — `MineCalendarDetails`'s own mode menu is one of
 * these — or `[data-popover-open]`, the task panel's own popovers), and
 * finally `event.defaultPrevented` (something upstream already answered this
 * keystroke).
 */

import { useEffect, useRef } from 'react';

import { isPlain, isTyping } from '../../keyGuards';
import type {} from '../../shortcuts';
import { DIALOG_OVER_PAGE } from '../../chrome/overlayInert';

/** One calendar-window destination — `calendarChrome.nav.previous|next|today`'s own shape. */
export interface MineCalendarKeysNavLink {
  href: string;
}

/** `calendarChrome.details.modes[]`'s own shape, only the two fields this hook reads. */
export interface MineCalendarKeysMode {
  key: string;
  href: string;
}

export interface UseMineCalendarKeysOptions {
  nav: {
    previous: MineCalendarKeysNavLink;
    next: MineCalendarKeysNavLink;
    today: MineCalendarKeysNavLink;
    /** `calendar->isCurrent()` — `t` does nothing when true, matching the inert Today pill. */
    here: boolean;
  };
  /** `calendarChrome.details.modes` — every window this calendar can switch to, `day`/`week`/`month`/`year` read by key. */
  modes: readonly MineCalendarKeysMode[];
  /** `router.visit(href, { preserveState: true })` — what `t`/`j`/`k` do, bound by the caller so this file never imports Inertia itself. */
  onNavigate: (href: string) => void;
  /** `switchCalendarMode(mode, href)` — the POST-then-visit `renderLink`'s own mode links already make. */
  onSwitchMode: (mode: string, href: string) => void;
}

/** `a`/`d`/`w`/`m`/`y` → the mode key each one switches to. No entry for Days (§7 K). `a` is Google Calendar's own key for its Schedule view. */
const MODE_KEYS: Record<string, string> = {
  a: 'schedule',
  d: 'day',
  w: 'week',
  m: 'month',
  y: 'year',
};

/** Whether a drag is in progress — `body.tasks-dragging`, the same class every calendar drag engine sets. */
function isDragging(): boolean {
  return document.body.classList.contains('tasks-dragging');
}

/**
 * Whether a picker or popover already claims the keyboard —
 * `MineCalendarDetails`'s own mode menu, a filter panel, a task-panel
 * popover.
 *
 * ⚠️ `:not([hidden])` IS LOAD-BEARING. Most `[data-picker-panel]`s
 * (`MineCalendarDetails`, `MineBoardDetails`, …) render conditionally and are
 * simply absent from the DOM while closed, but `CalendarModeMenu.tsx`'s own
 * panel is mounted UNCONDITIONALLY and toggles `hidden={!open}` instead — so
 * a bare `[data-picker-panel]` match answered true on every calendar page,
 * whether or not anything was open, and swallowed every key. Found live,
 * against the real page, not against a fixture that happened not to render
 * one.
 */
function hasOpenPickerOrPopover(): boolean {
  return document.querySelector('[data-picker-panel]:not([hidden]), [data-popover-open]') !== null;
}

/**
 * Whether something else owns the input — a field, a dialog or menu, a drag,
 * an open picker/popover, the task panel. Also the pinch's guard (step 9,
 * `useMineCalendarModeZoom.ts`), which asks about the focused element.
 */
export function mineCalendarBusy(target: EventTarget | null): boolean {
  return (
    isTyping(target) ||
    (window.TasksShortcuts?.covered?.() ?? (document.querySelector(`${DIALOG_OVER_PAGE}, [role="dialog"]:not([hidden]), [role="menu"]:not([hidden]), [data-task-panel]:not([data-task-panel="split"]), .tasks-menu`) !== null)) ||
    isDragging() ||
    hasOpenPickerOrPopover() ||
    (target instanceof Element && target.closest('[data-task-panel]') !== null)
  );
}

export function useMineCalendarKeys(options: UseMineCalendarKeysOptions): void {
  // A ref, not a dependency array — see `useMineAgendaZoom.ts`'s identical
  // `stepRef` for the same reason: the listener binds once, and every host
  // re-renders on nearly every keystroke it handles (a redraw), which would
  // otherwise tear the listener down and rebuild it on every one.
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.repeat || !isPlain(event) || mineCalendarBusy(event.target) || window.TasksShortcuts?.chordHeld?.() === true || event.defaultPrevented) {
        return;
      }

      const key = String(event.key || '').toLowerCase();
      const { nav, modes, onNavigate, onSwitchMode } = latest.current;

      if (key === 't') {
        if (nav.here) {
          return;
        }

        event.preventDefault();
        onNavigate(nav.today.href);

        return;
      }

      if (key === 'j') {
        event.preventDefault();
        onNavigate(nav.next.href);

        return;
      }

      if (key === 'k') {
        event.preventDefault();
        onNavigate(nav.previous.href);

        return;
      }

      const mode = MODE_KEYS[key];

      if (mode === undefined) {
        return;
      }

      const target = modes.find((entry) => entry.key === mode);

      if (target === undefined) {
        return;
      }

      event.preventDefault();
      onSwitchMode(target.key, target.href);
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
}
