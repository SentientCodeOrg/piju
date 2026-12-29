/** Desktop owns q/s; the calendar shares only the pure input guards. */

import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

import { isTyping, isPlain } from '../../../../resources/js/web/keyGuards';
export { isTyping, isPlain } from '../../../../resources/js/web/keyGuards';

/**
 * What `s` should reach on this page — the opted-in control the search page's
 * own field wears, or `null` for the global modal. Same shape as
 * `resources/js/web/shortcuts.ts`'s own `pageSearch()`; a bare attribute
 * rather than a fixed id because only one screen carries it today and a
 * second would need no change here to be found.
 */
function pageSearch(): HTMLElement | null {
  return document.querySelector('[data-search-shortcut]') as HTMLElement | null;
}

/**
 * Whether something is already up over the page — either of this shell's own
 * two global modals, or a dialog a later screen has raised.
 *
 * ⚠️ `[role="dialog"]`, NOT A FIXED LIST. Desktop has no UIkit and no
 * `DIALOG_OVER_PAGE` selector of its own; the two slots this file guards
 * (`QuickAddSlot`, `SearchSlot`) both wear the role, and so will whatever
 * modal a later screen adds — a task panel, a confirm — without this guard
 * needing to learn its name.
 */
export function covered(): boolean {
  // A hidden dialog (the lightbox, kept in the DOM once built) covers nothing;
  // an open menu does, as on the web.
  return document.querySelector('[role="dialog"]:not([hidden]), [role="menu"]:not([hidden])') !== null;
}

/**
 * What sits over the page AND the task drawer — `covered()` less the drawer's
 * own box, which wears `role="dialog"` when it floats. The row cursor's fence,
 * and what ⌘W closes before the drawer.
 */
export const OVER_PANEL = '[role="dialog"]:not(.piju-task-panel-box):not([hidden]), [role="menu"]:not([hidden])';

/**
 * ⌘W on main (`lib.rs`'s `close_focused` sends `menu://close`): the mounted
 * work screen's answer — a menu, Settings or the drawer closes first — or,
 * with none mounted (loading, failed, signed out), main itself closes.
 */
export const closeClaim: { current: (() => void) | null } = { current: null };

/** Main closes — which hides it (Rust's `on_run_event`, D7). */
export function closeMain(): void {
  try { void getCurrentWindow().close().catch(() => undefined); } catch { /* no native shell */ }
}

/** Once, from `main.tsx`: whoever claims ⌘W answers it, else main closes. */
export function listenForClose(): Promise<() => void> {
  return listen('menu://close', () => { if (closeClaim.current) closeClaim.current(); else closeMain(); });
}

/**
 * `s` on the search page (M9) — the caret into that page's own field, ahead
 * of the reader rather than a modal on top of a field they are already on.
 * `resources/js/web/shortcuts.ts`'s own `search()`.
 */
function focusPageSearch(target: HTMLElement): void {
  target.focus();

  const field = target as HTMLInputElement;

  if (typeof field.setSelectionRange === 'function') {
    try {
      field.setSelectionRange(field.value.length, field.value.length);
    } catch {
      // A `type=search` input refuses `setSelectionRange` in some browsers —
      // the focus above is the part that matters.
    }
  }
}

const PALETTE_EVENT = 'piju:palette';

/**
 * ⌘K on main when no rich editor has the caret (`formatMenu.ts`'s
 * `onNoEditor`): opens the search overlay as `s` does, but from a field too —
 * a menu accelerator is not typing. The shell's own `bindChromeShortcuts`
 * answers it, so the overlay stays one thing.
 */
export function openPalette(): void {
  document.dispatchEvent(new CustomEvent(PALETTE_EVENT));
}

/** The keys this shell answers, bare, exactly like the web. */
export function bindChromeShortcuts(handlers: { q(): void; s(): void }): () => void {
  const keys: Record<string, () => void> = {
    q: handlers.q,
    s: () => {
      const target = pageSearch();
      if (target === null) { handlers.s(); return; }
      // My Tasks' collapsible box (`MineSearchField`) is un-collapsed by its
      // own seam, not focused — the web's `search()` second shape.
      if (target.hasAttribute('data-search-box')) {
        (window as unknown as { TasksSearchBox?: { open(): void } }).TasksSearchBox?.open();
        return;
      }
      focusPageSearch(target);
    },
  };

  function onKeyDown(event: KeyboardEvent): void {
    if (!isPlain(event)) return;

    const key = String(event.key || '').toLowerCase();

    if (!Object.prototype.hasOwnProperty.call(keys, key)) return;
    if (isTyping(event.target) || covered()) return;

    event.preventDefault();
    keys[key]();
  }

  function onPalette(): void {
    if (!covered()) handlers.s();
  }

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener(PALETTE_EVENT, onPalette);
  return () => {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener(PALETTE_EVENT, onPalette);
  };
}
