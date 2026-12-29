/**
 * The one place a click on a settings tab's link becomes `openSettings()` —
 * dev-docs/2026-09-05-react-settings-dialog.md §3.1, "Opening from a link".
 *
 * ⚠️ CAPTURE PHASE, ON `document`, INSTALLED BY EACH HOST. §3.1: on an
 * Inertia page the rail's account row is a `<Link>` once `/account/*` is in
 * `Chrome::REACT`, and React's own handler would start a visit before a
 * bubble-phase listener ever ran. Binding in the capture phase means this
 * runs first on both hosts — Blade and Inertia alike — and, when it claims
 * the click, `stopPropagation()` denies every handler underneath it,
 * including React's.
 *
 * ⚠️ A DEFECT THE VANILLA MODAL HAD THAT THIS MUST NOT: its
 * `settings-modal.js:580` (deleted by the flip) never checked `target` or a
 * cross-origin `href`, so "open in a new tab" on an account link was
 * silently swallowed — the click was claimed, the tab was not opened, and
 * nothing told the reader why. Checked here before anything else runs.
 *
 * ⚠️ EXACT PATH MATCH, NOT THE VANILLA'S LONGEST-PREFIX `tabFor()`
 * (`settings-modal.js:543-556`, deleted by the flip). A tab's own `path` is a full route path
 * (`SettingsDialog::tabs()`), and the link's `pathname` already has any hash
 * or query stripped by URL parsing — so `/account/profile#work` and
 * `/account/profile?x=1` both compare equal to `/account/profile` with no
 * extra work, and nothing here needs to guess which of two paths is "more
 * specific".
 *
 * ⚠️ WHOEVER STEALS THE CLICK OWNS THE TIDYING. §3.1: below 960px the
 * settings links live inside `#app-mobile-more`, a UIkit `uk-offcanvas`
 * (`app-mobile-bar.blade.php:76`) — stopping propagation here denies UIkit's
 * own delegated close along with everything else, so this closes it first,
 * the same five lines the vanilla modal's `settings-modal.js:592-602`
 * (deleted by the flip) used to run.
 *
 * ⚠️ `UIkit` READ OFF `window` WITH A LOCAL CAST, NEVER A `declare global` —
 * `chrome/Rail.tsx`'s own note: it is a global the layout loads for Blade
 * pages, absent under jsdom and on any page that failed to load it, and a
 * second ambient `Window.UIkit` augmentation with a different shape than
 * `chrome/MoreSheet.tsx`'s own would be a type conflict across the program.
 */

import { openSettings } from './openStore';

export interface SettingsCaptureTab {
  key: string;
  path: string;
}

export interface SettingsCaptureOptions {
  /** For a test: a document other than the global one. */
  document?: Document;
}

interface UIkitOffcanvasGlobal {
  UIkit?: {
    offcanvas?: (element: Element) => { hide: () => void };
  };
}

/**
 * The six fields {@see isPlainLeftClick} reads, named structurally so BOTH a
 * DOM `MouseEvent` and React's synthetic one satisfy it.
 *
 * ⚠️ A SUPERTYPE, NOT `MouseEvent`, AND THAT IS THE WHOLE POINT.
 * `chrome/ConfirmEmailBanner.tsx` asks the same question from a React
 * `onClick`, whose event is not a DOM `MouseEvent` and is not assignable to
 * one; naming the members instead is what lets one rule answer for both
 * without a cast at either call site.
 */
export interface PlainLeftClick {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Whether `event` is a plain, unmodified left click a link handler should
 * treat as an ordinary press — no modifier key held, the primary button, and
 * nothing upstream has already called `preventDefault()`.
 *
 * ⚠️ EXPORTED, BECAUSE A SECOND SURFACE ASKS IT. The banner's own button
 * (`chrome/ConfirmEmailBanner.tsx`, and the Blade island's entry
 * `pages/confirm-email-dialog.tsx`) opens a dialog over the page and must
 * leave a middle click, a modified click and "open in a new tab" alone —
 * exactly the defect this file's own docblock records the deleted vanilla
 * modal having. One rule, not a second copy of it.
 */
export function isPlainLeftClick(event: PlainLeftClick): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/**
 * Install the capture-phase listener that turns a click on a settings tab's
 * link into `openSettings()`. Call once per host; call the returned function
 * to remove it (a test's own teardown, or a host that unmounts).
 */
export function installSettingsCapture(
  tabs: SettingsCaptureTab[],
  opts?: SettingsCaptureOptions
): () => void {
  const doc = opts?.document ?? document;

  function onClick(event: MouseEvent): void {
    if (!isPlainLeftClick(event)) return;

    const target = event.target;
    const link = target instanceof Element ? target.closest<HTMLAnchorElement>('a[href]') : null;

    if (link === null) return;

    // ⚠️ NO `target`, NO `download` — either one means the reader asked for
    // something other than "replace this document", and the vanilla's own
    // defect (above) is exactly this check missing.
    if (link.hasAttribute('target') || link.hasAttribute('download')) return;

    // `.origin` / `.pathname` / `.hash` are the parsed URL, resolved against
    // the link's own document — so a relative `href` in a test document
    // compares correctly without this file resolving it by hand.
    if (link.origin !== doc.location.origin) return;

    const tab = tabs.find((candidate) => candidate.path === link.pathname);

    if (tab === undefined) return;

    event.preventDefault();
    event.stopPropagation();

    const offcanvas = link.closest('.uk-offcanvas');
    const uiKit = (doc.defaultView as unknown as UIkitOffcanvasGlobal | null)?.UIkit;

    if (offcanvas !== null && uiKit?.offcanvas) {
      uiKit.offcanvas(offcanvas).hide();
    }

    // ⚠️ THE SAME RULE, FOR THE ACCOUNT MENU — "whoever steals the click owns
    // the tidying" applies here exactly as it does to the offcanvas above.
    // `UserMenuView.tsx` is the only thing that draws `.user-menu-dropdown` now —
    // the Blade component it replaced (`components/admin-header.blade.php`)
    // was deleted at Phase 8 — and this hand-applies the same close its own
    // `closeAll()` (`UserMenuView.tsx`) does: the `open` class off
    // `.user-menu-dropdown` and `aria-expanded` off its `.user-menu-button`.
    // Done by hand because `stopPropagation()` above denies that component's
    // own document `click` listener the chance to run it itself.
    const accountMenu = link.closest('.user-menu-dropdown');

    if (accountMenu !== null) {
      accountMenu.classList.remove('open');
      accountMenu.querySelector('.user-menu-button')?.setAttribute('aria-expanded', 'false');
    }

    const anchor = link.hash === '' ? undefined : link.hash.slice(1);

    openSettings(tab.key, anchor);
  }

  doc.addEventListener('click', onClick, true);

  return () => doc.removeEventListener('click', onClick, true);
}
