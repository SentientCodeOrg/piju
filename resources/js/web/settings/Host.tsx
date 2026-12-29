/**
 * The settings dialog's overlay — the portal, the backdrop, the focus trap,
 * ESC and backdrop click, the body scroll lock. `dev-docs/2026-09-05-react-
 * settings-dialog.md` §3.2: kept out of Tier A because `position:'fixed'` is
 * a hard refusal in `@piju/ui`'s `StyleSheet.create`
 * (`packages/ui/style.ts:62-68`) — `Dialog.tsx`'s own Tier A tree draws
 * everything inside this box, never the box itself.
 *
 * ⚠️ TWO PORTAL TARGETS, ONE PER HOST. `#piju-settings-root` is the div
 * `app/partials/settings-dialog.blade.php` renders on a Blade page;
 * `document.body` is where the Inertia host mounts this instead, because that
 * root has no such div — `Shell.tsx` renders this component directly, inside
 * the tree that is already running.
 *
 * ⚠️ AND EXACTLY ONE `<Appearance>` PER DOCUMENT, WHICH IS WHY IT IS WRAPPED
 * ONLY ON THE BLADE HOST. `resources/js/pages/inertia.tsx:88` already wraps
 * the whole React tree in one, and `Shell.tsx` — where the Inertia host
 * mounts this — is inside it; a second would be a second `MutationObserver`
 * on `<html>` and a second `matchMedia` listener for the same two attributes,
 * the duplication plan §3.1 refuses in the same breath as a second React
 * root. ⚠️ A PORTAL DOES NOT LEAVE THE CONTEXT BEHIND: React context follows
 * the React tree, never the DOM one, so the tree below reads the outer
 * provider's palette even though its nodes land on `document.body`. On a
 * Blade page there is no outer provider at all — this is the only React on
 * the document — so the wrapper here is what makes the dialog recolour live.
 *
 * ⚠️ EVERY CLOSE PATH RUNS THE SAME SEQUENCE. ESC and a backdrop click, both
 * this file's own, call `Dialog.tsx`'s exported `closeAndRestore()` — the
 * same function its close button and "open in page" call — so the
 * appearance restore and the draft wipe happen "at the same moment" plan §8
 * requires, whichever of the four ways the dialog closes.
 *
 * ⚠️ `narrow` IS READ HERE, ONCE, AND HANDED DOWN — `Dialog.tsx` and the Tier
 * A `SettingsDialog` never touch `matchMedia` themselves. `NARROW_QUERY`
 * matches `settings-dialog.css`'s own `max-width: 640px` breakpoint, so the
 * CSS overlay going full-screen and the React tree switching to the one-
 * pane-at-a-time layout happen at the same width. An environment with no
 * `matchMedia` at all (server-side rendering, some test runners) reads as
 * wide rather than throwing.
 *
 * ⚠️ THE OVERLAY'S NAME IS BUILT HERE, NOT IN TIER A. The Tier A
 * `SettingsDialog` (`resources/js/ui/settings/SettingsDialog.tsx`) draws the
 * pane head's title as plain `@piju/ui` `Text`, with no DOM id this file can
 * point `aria-labelledby` at without changing that component — out of this
 * fix's scope. `props.settings.tabs` is the same blob `Dialog.tsx` reads for
 * that title, so this file reaches for the current tab's own `title` and
 * hands it down as a plain `aria-label` instead.
 *
 * ⚠️ EVERYTHING OUTSIDE THE OVERLAY IS MARKED `inert` WHILE OPEN, restored on
 * close/unmount, so a screen-reader's virtual cursor (and Tab, belt-and-
 * braces alongside the trap below) cannot wander into the page underneath.
 * "Outside" means a different sibling per host: on Blade, every child of
 * `document.body` except the `#piju-settings-root` subtree the portal target
 * already is; on Inertia, every child of `document.body` except the backdrop
 * element itself, since there `document.body` IS the portal target and the
 * backdrop lands as a sibling of the app's own root. Only the elements this
 * effect itself inerts are tracked and released — one already `inert` for
 * some other reason is left alone.
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Appearance } from '../appearance';
import { OVERLAY_ATTR, releaseInert, sweepInert } from '../chrome/overlayInert';

import { closeAndRestore, Dialog, type SettingsDialogBlob } from './Dialog';
import { useSettingsOpen } from './open';

export interface HostProps {
  settings: SettingsDialogBlob;
  host: 'blade' | 'inertia';
}

const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

const NARROW_QUERY = '(max-width: 640px)';

function readNarrow(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;

  return window.matchMedia(NARROW_QUERY).matches;
}

export function Host(props: HostProps): React.ReactElement | null {
  const open = useSettingsOpen();
  const isOpen = open.tab !== null;
  const [closingTab, setClosingTab] = useState<string | null>(null);
  const lastTab = useRef<string | null>(null);
  if (open.tab !== null) lastTab.current = open.tab;
  const renderedTab = open.tab ?? closingTab ?? lastTab.current;
  const visible = renderedTab !== null;

  useEffect(() => {
    if (isOpen) {
      setClosingTab(null);
      return;
    }
    if (lastTab.current === null) return;
    setClosingTab(lastTab.current);
    const timer = window.setTimeout(() => {
      lastTab.current = null;
      setClosingTab(null);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);

  const [narrow, setNarrow] = useState<boolean>(readNarrow);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mql = window.matchMedia(NARROW_QUERY);
    setNarrow(mql.matches);

    const onChange = (event: MediaQueryListEvent): void => setNarrow(event.matches);
    mql.addEventListener('change', onChange);

    return () => mql.removeEventListener('change', onChange);
  }, []);

  /**
   * Body scroll lock, and the opener's focus, for the life of the open
   * dialog. ⚠️ THE OPENER IS CAPTURED ON OPEN, NOT ON MOUNT — this component
   * (and its effects) only exist while a Blade/Inertia root has mounted the
   * entry at all; capturing `document.activeElement` the moment `isOpen`
   * turns true is what lets focus return to the element that actually
   * triggered the dialog, whichever page it was on.
   */
  useEffect(() => {
    if (!visible) return;

    openerRef.current = document.activeElement;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [visible]);

  /** ESC, backdrop click's Tab cycling, and the initial focus into the box. */
  useEffect(() => {
    if (!isOpen) return;

    const overlay = overlayRef.current;

    overlay?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    function onKeyDown(event: KeyboardEvent): void {
      // A native modal `<dialog>` opened from a tab (the connect-AI one) owns
      // its own Escape and focus; this box only answers for itself.
      if ((event.target as Element | null)?.closest?.('dialog[open]')) return;

      if (event.key === 'Escape') {
        // ⚠️ AN OPEN POPUP (ZonePicker's listbox) CLAIMS ITS OWN ESCAPE FIRST —
        // `apps/desktop/src/screens/Settings.tsx`'s identical guard on its own
        // capture listener. `ZonePicker.tsx`'s input carries
        // `aria-expanded="true"` while its list is open and closes only the
        // list on Escape; without this guard this listener beat it to the key.
        if ((event.target as Element | null)?.closest?.('[aria-expanded="true"]')) return;

        closeAndRestore();

        return;
      }

      if (event.key !== 'Tab' || overlay === null) return;

      const focusable = Array.from(overlay.querySelectorAll<HTMLElement>(FOCUSABLE));

      if (focusable.length === 0) return;

      const first = focusable[0] as HTMLElement;
      const last = focusable[focusable.length - 1] as HTMLElement;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    // ⚠️ CAPTURE, NOT BUBBLE — the reason this Escape/Tab listener moved
    // here. `react-native-web`'s `TextInput` stops every keydown it sees at
    // the target before it bubbles (`resources/js/web/rnw-textinput-
    // overwrites-onkeydown` and this codebase's own note on it), and the
    // rail's search box is what takes focus on open (`Dialog.tsx`), so a
    // bubbling listener here never heard Escape while it was focused. A
    // capture listener runs on the way DOWN, ahead of the target, so it
    // hears the key regardless.
    document.addEventListener('keydown', onKeyDown, true);

    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen]);

  /**
   * Marks every sibling of the portal outside `inert` while open — see this
   * file's own docblock. Runs after the portal itself has committed (this is
   * a passive effect, and `backdropRef`/the `#piju-settings-root` div are
   * both already in the DOM by then), so the one element to spare is read
   * fresh each time rather than carried in from an earlier render.
   */
  useEffect(() => {
    if (!isOpen) return;

    const keep = props.host === 'blade' ? document.getElementById('piju-settings-root') : backdropRef.current;

    inertedRef.current = sweepInert(keep);

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];

      // ⚠️ THE OPENER IS REFOCUSED HERE, NOT IN THE SCROLL-LOCK EFFECT'S OWN
      // CLEANUP WHERE IT USED TO SIT. React runs cleanups in declaration
      // order, so that one ran while `#app` was still `inert` — and an element
      // inside an inert subtree is not focusable, which made the call a silent
      // no-op and left focus on `<body>`. Restoring it after the release above
      // is the whole fix; the ordering is the bug.
      //
      // ⚠️ jsdom DOES NOT IMPLEMENT `inert`'s FOCUS BLOCKING, so a test that
      // only asserts `document.activeElement` passes either way. Assert the
      // ordering itself.
      if (openerRef.current instanceof HTMLElement) {
        openerRef.current.focus();
      }
    };
  }, [visible, props.host]);

  if (!visible) return null;

  const target = props.host === 'blade' ? document.getElementById('piju-settings-root') : document.body;

  // A Blade page with no root div is a broken deploy, not a state to render
  // around — but this component still must not throw over it.
  if (target === null) return null;

  // Same tab list `Dialog.tsx` reads for the pane head's own title — see
  // this file's own docblock on why the name is built here rather than
  // pointed at with `aria-labelledby`.
  const currentTitle = props.settings.tabs?.find((tab) => tab.key === renderedTab)?.title;

  const overlay = (
    <div
      className={`piju-settings-backdrop${isOpen ? '' : ' is-closing'}`}
      ref={backdropRef}
      // ⚠️ THE GENERIC OVERLAY MARK, AND IT IS A FENCE AS MUCH AS AN
      // EXEMPTION. `overlayInert.ts`'s `DIALOG_OVER_PAGE` is what
      // `shortcuts.ts` and `cursor/row.ts` ask "is a dialog over the page",
      // and without this the settings window was not in that answer: `q`
      // threw quick add over it and ↓ walked the list behind it.
      {...{ [OVERLAY_ATTR]: '' }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeAndRestore();
      }}
    >
      <div
        className="piju-settings-overlay"
        role="dialog"
        aria-modal="true"
        aria-label={currentTitle}
        ref={overlayRef}
      >
        <Dialog settings={props.settings} host={props.host} narrow={narrow} closingTab={isOpen ? null : renderedTab} />
      </div>
    </div>
  );

  return createPortal(
    props.host === 'blade' ? <Appearance>{overlay}</Appearance> : overlay,
    target
  );
}
