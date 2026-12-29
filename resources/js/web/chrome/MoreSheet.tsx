/**
 * The bottom sheet behind the phone bar's More item: the flat workspace
 * switcher on a page that narrows, then every destination that is not one of
 * the bar's primary four.
 *
 * ⚠️ PORTALED INTO `document.body`, RATHER THAN NESTED UNDER `<nav
 * class="app-bottom-bar">`. `#app-mobile-more` is `position: fixed` and full
 * width (`app-sidebar.css`'s own note: `overlay: true` is load-bearing
 * because `.uk-offcanvas-overlay` is what gives it `width: 100vw`), so it has
 * nothing to gain from sitting in the bar's flow — and a fair amount to lose:
 * `Shell.tsx` mounts `<BottomBar>` as a sibling of the rail inside
 * `.app-shell`, a tree neither this batch nor the rail's owns exclusively, and
 * `.app-shell`'s own rules (the collapse toggle, the section swap) are free to
 * gain a `transform` or a clipped `overflow` some day for reasons that have
 * nothing to do with this sheet. A `position: fixed` element inside such an
 * ancestor stops being fixed to the viewport — it becomes fixed to that
 * ancestor instead. Rendering straight into `document.body` means the sheet's
 * containing block is the viewport, unconditionally, exactly as Blade's own
 * `#app-mobile-more` — sitting outside `.app-shell` in the document, a sibling
 * of it rather than a descendant — already guarantees for free.
 *
 * ⚠️ `uk-offcanvas` IS SAFE TO HAND TO UIkit FROM INSIDE A REACT TREE; A
 * `uk-dropdown` HERE WOULD NOT BE. Both default to `container: false` in
 * UIkit's own source (`data:{...container:!1...}` on both the offcanvas and
 * the dropdown/drop mixins) — neither reparents its element on its own. But a
 * dropdown that needs correct positioning against a scroll-clipped ancestor
 * routinely opts INTO `container: 'body'` to escape it — see
 * `rail-workspace.blade.php`'s own flyout, which sets exactly that because the
 * rail's `overflow-y: auto` clips it otherwise. A dropdown moved that way is
 * detached from the node React thinks it owns; the next re-render's
 * reconciliation reaches for a child that is no longer where it was left and
 * throws. `#app-mobile-more` never asks for a container — it is already fixed
 * and full-screen, so it has no clipping ancestor to escape — so UIkit reads
 * and writes attributes and classes on the node in place and nothing here
 * ever needs to fight it for custody of the DOM.
 *
 * ⚠️ `className` ON THE ELEMENTS UIkit OR THIS FILE'S OWN EFFECT MUTATE STAYS
 * A CONSTANT ACROSS RENDERS — NEVER COMPUTED FROM PROPS OR STATE. UIkit toggles
 * `uk-open`/`uk-offcanvas-overlay` on `#app-mobile-more` itself as it opens and
 * closes, and the drag effect below toggles `uk-offcanvas-bar-animation` on
 * `.uk-offcanvas-bar`; neither goes through React. `#app-mobile-more` carries
 * no `className` prop at all here (Blade's own markup gives it no `class`
 * attribute either), and `.uk-offcanvas-bar`'s is the literal string
 * `"uk-offcanvas-bar"` on every render. Because the value React sees never
 * changes, its diff never calls `setAttribute('class', …)` on either node —
 * only ever true for a value that stays == across renders, so a className
 * built from `lit` or `lens` here would have re-stamped the class list on
 * every visit and erased whatever UIkit or the drag handler had just added.
 *
 * ⚠️ THE DRAG-TO-DISMISS GESTURE IS `components/app-mobile-bar.blade.php`'S
 * INLINE SCRIPT, PORTED VERBATIM INTO AN EFFECT. Same constants, same
 * velocity tracking, same capture-phase click swallow on the handle after a
 * drag ends on it — UIkit only ever emits `swipeLeft`/`swipeRight`
 * (`uikit.js:8840`), so the vertical gesture has always been hand-written and
 * moving frameworks does not change that. `window.UIkit` is absent under
 * jsdom (and on any page that failed to load it), so the effect binds nothing
 * when it is undefined rather than throwing on `UIkit.offcanvas(...)`.
 *
 * ⚠️ AN INERTIA LINK CLOSES THE SHEET ITSELF, BEFORE `<Link>` EVER VISITS.
 * Nothing here re-renders this component after a route change — Inertia swaps
 * the page, not the persistent shell — so the sheet would otherwise stay open,
 * stacked over whatever the visit just drew. A plain `<a>` full-loads the
 * document, which already clears it.
 *
 * ⚠️ AND SO DOES AN ACCOUNT LINK, WHICH VISITS NOTHING AT ALL. The sheet lists
 * every account tab on a phone (`Chrome::bottom()`'s expanded groups), and
 * `settings/capture.ts` claims those clicks in the capture phase — no visit,
 * no re-render, `stopPropagation()` denying UIkit's own delegated close. The
 * capture already asks UIkit to hide whatever `.uk-offcanvas` the link sat in
 * (plan §3.1, the same five lines the vanilla modal's `settings-modal.js:
 * 592-602`, deleted by the flip, used to run); the subscription
 * below is the half that does not depend on UIkit having initialised the
 * element yet, and it is what makes the rule "whoever steals the click owns
 * the tidying" true from THIS side of the sheet rather than from the
 * listener's. Both are idempotent: hiding a hidden offcanvas does nothing.
 */

import { Link } from '@inertiajs/react';
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { readSettingsOpen, subscribeSettingsOpen } from '../settings/open';

import { searchModalPress } from './searchModal';

import type { ChromeBottomBar, ChromeLens, Lit } from './types';

export interface MoreSheetProps {
  bottom: ChromeBottomBar;
  lens: ChromeLens | null;
  lit: Lit;
}

interface UIkitOffcanvas {
  hide: () => void;
}

interface UIkitGlobal {
  offcanvas: (element: Element) => UIkitOffcanvas;
  util: {
    on: (element: Element, event: string, handler: () => void) => void;
    off: (element: Element, event: string, handler: () => void) => void;
  };
}

declare global {
  interface Window {
    UIkit?: UIkitGlobal;
  }
}

/** Closes the sheet through UIkit, or does nothing where there is none to ask. */
function hideSheet(sheet: HTMLElement | null): void {
  if (sheet === null || typeof window === 'undefined' || window.UIkit === undefined) return;

  window.UIkit.offcanvas(sheet).hide();
}

export function MoreSheet({ bottom, lens, lit }: MoreSheetProps): React.ReactElement | null {
  const sheetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const sheet = sheetRef.current;

    if (sheet === null || typeof window === 'undefined' || window.UIkit === undefined) return undefined;

    const barOrNull = sheet.querySelector<HTMLElement>('.uk-offcanvas-bar');
    const handleOrNull = sheet.querySelector<HTMLElement>('.app-sheet-handle');

    if (barOrNull === null || handleOrNull === null) return undefined;

    // ⚠️ REBOUND, NOT JUST CHECKED. `bar`/`handle` are read once and never
    // reassigned, but the closures below are declared (and, for the
    // listeners, called) after this point — and TypeScript's narrowing from
    // an `=== null` check does not reach into a nested function body. A fresh
    // `const` at the narrowed type is the standard way out: it captures the
    // already-proven-non-null value once, and every closure over IT keeps
    // that type with no `!` scattered through the gesture logic below.
    const bar = barOrNull;
    const handle = handleOrNull;
    const uikit = window.UIkit;
    const ANIMATION_CLASS = 'uk-offcanvas-bar-animation';
    const DISMISS_PX = 90;
    const DISMISS_VELOCITY = 0.5; // px per ms
    const CLICK_SLOP = 8; // px of movement that still counts as a tap

    let dragging = false;
    let startY = 0;
    let delta = 0;
    let suppressClick = false;

    // Terminal-velocity tracking: the most recent touchmove sample, so a
    // flick is judged by the speed of the final motion, not the whole-gesture
    // average.
    let lastY = 0;
    let lastTime = 0;
    let velocity = 0;

    // Restores the resting open state and hands the transition back to UIkit.
    function settle(): void {
      dragging = false;
      delta = 0;
      bar.style.transform = '';
      bar.classList.add(ANIMATION_CLASS);
    }

    function onTouchStart(event: TouchEvent): void {
      suppressClick = false;

      if (event.touches.length !== 1) return;

      // Only take the gesture over when it cannot be a scroll: either it
      // started on the handle, or the sheet is already scrolled to the top.
      if (!handle.contains(event.target as Node) && bar.scrollTop > 0) return;

      dragging = true;
      delta = 0;
      startY = event.touches[0].clientY;
      lastY = startY;
      lastTime = event.timeStamp;
      velocity = 0;
    }

    function onTouchMove(event: TouchEvent): void {
      if (!dragging) return;

      const currentY = event.touches[0].clientY;
      const dy = currentY - startY;

      if (dy < -6) {
        settle(); // upward: the user meant to scroll after all
        return;
      }

      if (dy <= 0) return;

      // Velocity of just this segment, so the final flick dominates.
      const segmentTime = event.timeStamp - lastTime;

      if (segmentTime > 0) velocity = (currentY - lastY) / segmentTime;

      lastY = currentY;
      lastTime = event.timeStamp;
      delta = dy;

      // Required, or the browser rubber-bands the page instead of dragging.
      if (event.cancelable) event.preventDefault();

      bar.classList.remove(ANIMATION_CLASS);
      bar.style.transform = `translateY(${dy}px)`;
    }

    function release(): void {
      if (!dragging) return;

      const flick = velocity > DISMISS_VELOCITY;

      // A drag that ends on the handle would otherwise fire a click, and the
      // handle is UIkit's close control — swallow it so a spring-back does
      // not close the sheet anyway.
      suppressClick = delta > CLICK_SLOP;

      if (delta > DISMISS_PX || flick) {
        dragging = false;
        // Animate on from wherever the finger left it; clearing the inline
        // transform first would snap the sheet back up before falling.
        bar.classList.add(ANIMATION_CLASS);
        bar.style.transform = 'translateY(100%)';
        hideSheet(sheet);

        return;
      }

      settle();
    }

    function onHandleClick(event: MouseEvent): void {
      if (!suppressClick) return;

      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    }

    // A sheet dismissed mid-drag must reopen from its closed position. UIkit
    // strips ANIMATION_CLASS itself on hidden, so only the inline style is ours.
    function onHidden(): void {
      dragging = false;
      delta = 0;
      suppressClick = false;
      bar.style.transform = '';
    }

    bar.addEventListener('touchstart', onTouchStart, { passive: true });
    bar.addEventListener('touchmove', onTouchMove, { passive: false });
    bar.addEventListener('touchend', release);
    bar.addEventListener('touchcancel', release);
    // capture: beat UIkit's delegated close handler on the sheet
    handle.addEventListener('click', onHandleClick, true);
    uikit.util.on(sheet, 'hidden', onHidden);

    return () => {
      bar.removeEventListener('touchstart', onTouchStart);
      bar.removeEventListener('touchmove', onTouchMove);
      bar.removeEventListener('touchend', release);
      bar.removeEventListener('touchcancel', release);
      handle.removeEventListener('click', onHandleClick, true);
      uikit.util.off(sheet, 'hidden', onHidden);
    };
  }, []);

  /**
   * The settings dialog opening is the sheet's cue to go. Subscribed rather
   * than rendered from, because this component must not re-render on every
   * store write: the class lists UIkit and the drag effect mutate are
   * constants across renders on purpose (this file's own docblock), and a
   * `useSyncExternalStore` here would put that guarantee back in play for a
   * value nothing in the markup reads.
   */
  useEffect(() => {
    let wasOpen = readSettingsOpen().tab !== null;

    return subscribeSettingsOpen(() => {
      const isOpen = readSettingsOpen().tab !== null;

      // Only the closed → open edge: a tab SWITCH inside an open dialog is
      // not a reason to ask UIkit for anything, and neither is the close.
      if (isOpen && !wasOpen) hideSheet(sheetRef.current);

      wasOpen = isOpen;
    });
  }, []);

  function closeSheetThenVisit(): void {
    hideSheet(sheetRef.current);
  }

  return createPortal(
    <div id="app-mobile-more" ref={sheetRef} uk-offcanvas="overlay: true">
      <div className="uk-offcanvas-bar">
        <button
          className="uk-offcanvas-close app-sheet-handle"
          type="button"
          aria-label={bottom.labels.close}
        />

        {/* A fixed lens (`Chrome::fixedLens()`) has no list: nothing to switch to here. */}
        {lens !== null && lens.options.length > 0 && (
          <ul className="app-sheet-nav app-rail-lens-flat">
            <li className="app-sheet-header">{lens.label}</li>

            {lens.options.map((option) => (
              <li key={option.id ?? 'all'}>
                <a
                  className={option.current ? 'app-sheet-item active' : 'app-sheet-item'}
                  href={option.href}
                  aria-current={option.current ? 'true' : undefined}
                >
                  {option.image !== null ? (
                    <img
                      className="app-workspace-mark"
                      src={option.image}
                      width={20}
                      height={20}
                      loading="lazy"
                      decoding="async"
                      alt=""
                      aria-hidden="true"
                    />
                  ) : (
                    <i className={option.id === null ? 'fas fa-city' : 'fas fa-building'} aria-hidden="true" />
                  )}{' '}
                  {option.name}
                </a>
              </li>
            ))}

            <li className="app-sheet-divider" role="separator" />
          </ul>
        )}

        <ul className="app-sheet-nav">
          {bottom.sheet.map((entry, index) => {
            if (entry.type === 'header') {
              return (
                <li key={`header-${index}`} className="app-sheet-header">
                  {entry.label}
                </li>
              );
            }

            if (entry.type === 'divider') {
              return <li key={`divider-${index}`} className="app-sheet-divider" role="separator" />;
            }

            const link = entry.link;
            const className = lit.keys.has(link.key) ? 'app-sheet-item active' : 'app-sheet-item';

            // ⚠️ THE SHEET CLOSES EITHER WAY. Search opens the quick box over
            // the page underneath (see `searchModal.ts`), and a dialog under a
            // full-height offcanvas is a dialog nobody can see — so the sheet
            // is dismissed first and the opener runs after, whether the press
            // ends in a visit or in the box.
            const openSearch = searchModalPress(link);
            const body = (
              <>
                <i className={link.icon} aria-hidden="true" /> {link.label}
              </>
            );

            return (
              <li key={link.key}>
                {link.inertia ? (
                  <Link
                    href={link.href}
                    className={className}
                    onClick={(event) => {
                      closeSheetThenVisit();
                      openSearch?.(event);
                    }}
                  >
                    {body}
                  </Link>
                ) : (
                  <a
                    href={link.href}
                    target={link.external ? '_blank' : undefined}
                    className={className}
                    // ⚠️ NO HANDLER AT ALL WHERE THERE IS NOTHING TO CLAIM.
                    // A plain `<a>` here is a full load or a new tab, and this
                    // branch has never dismissed the sheet for either — a
                    // `_blank` link that closed it would be a change nobody
                    // asked for. Only the search row, which stays on the page,
                    // needs the sheet out of the way.
                    onClick={
                      openSearch === undefined
                        ? undefined
                        : (event) => {
                            closeSheetThenVisit();
                            openSearch(event);
                          }
                    }
                  >
                    {body}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body
  );
}
