/**
 * The panel a rail row opens beside itself: the More menu, and the workspace
 * lens's list of options.
 *
 * ⚠️ NOT THE `uk-dropdown` ATTRIBUTE, AND THAT IS NOT A PREFERENCE. Blade opens
 * both of these with `uk-dropdown="mode: click; pos: right-top; offset: 8;
 * container: body"`, and `container: body` MOVES the panel out of the rail and
 * onto `<body>`. A node UIkit moved is a node React still believes it owns: the
 * next unmount asks the old parent to remove a child it no longer holds and
 * throws, in the middle of an Inertia visit. Dropping `container: body` is not
 * the way out either — `body.app .app-sidebar` is its own scroll container so a
 * dozen pinned boards scroll inside the rail, UIkit measures the room beside a
 * drop against the nearest scrolling ancestor, and with the rail shut that is
 * 56px: it answers with `max-width: 25px` and flips the menu off the left edge.
 * So React portals the panel itself and UIkit's JS never sees it.
 *
 * ⚠️ AND THE CSS IS UNTOUCHED, BECAUSE UIkit's DROPDOWN IS CLASS-BASED.
 * `.uk-dropdown` plus `.uk-open` is the whole painted panel — the card, the
 * shadow, the radius, `.app-rail-lens-drop`'s own sizing — and none of it needs
 * UIkit's JavaScript. What that JavaScript contributed was the position, which
 * is what the layout effect below restates: `pos: right-top; offset: 8` is the
 * toggle's right edge plus eight, at the toggle's top, clamped so a row near
 * the foot of a short window does not open below it.
 *
 * ⚠️ IT CLOSES ON A PRESS OUTSIDE AND ON ESCAPE, AND NOWHERE ELSE. The rail
 * closes both of its flyouts itself when what is lit changes, which is every
 * Inertia visit; a `router.on('navigate')` subscription here would be a second
 * answer to the same question and one more thing to unsubscribe.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** `offset: 8`, as the Blade attribute says it. */
const OFFSET = 8;

/** How close to the window's own edge the panel may sit. */
const MARGIN = 8;

export interface FlyoutProps {
  open: boolean;
  /** The control it hangs off: measured against, and handed the focus back. */
  anchor: HTMLElement | null;
  onClose: () => void;
  /** The panel's own class, beside `uk-dropdown uk-open`. */
  className?: string;
  children: React.ReactNode;
}

interface At {
  left: number;
  top: number;
}

export function Flyout({ open, anchor, onClose, className, children }: FlyoutProps): React.ReactElement | null {
  const panel = useRef<HTMLDivElement | null>(null);
  const [at, setAt] = useState<At>({ left: 0, top: 0 });

  // ⚠️ A LAYOUT EFFECT, SO NO FRAME SHOWS THE PANEL IN THE CORNER. It is
  // rendered before it can be measured — that is the only way to learn how tall
  // it is — so the first position is 0,0 and this corrects it before the paint.
  useLayoutEffect(() => {
    if (!open || anchor === null) return;

    const rect = anchor.getBoundingClientRect();
    const box = panel.current?.getBoundingClientRect();
    const width = box === undefined ? 0 : box.width;
    const height = box === undefined ? 0 : box.height;

    const left = Math.max(MARGIN, Math.min(rect.right + OFFSET, window.innerWidth - width - MARGIN));
    const top = Math.max(MARGIN, Math.min(rect.top, window.innerHeight - height - MARGIN));

    setAt((was) => (was.left === left && was.top === top ? was : { left, top }));
  }, [open, anchor]);

  useEffect(() => {
    if (!open) return;

    // ⚠️ A PRESS ON THE TOGGLE IS NOT A PRESS OUTSIDE. React's own handler runs
    // as the click passes the root, and this listener is bound before the same
    // click reaches the document — so without this guard the flyout would close
    // in the same gesture that opened it.
    const away = (event: MouseEvent): void => {
      const target = event.target as Node | null;

      if (target === null) return;
      if (panel.current !== null && panel.current.contains(target)) return;
      if (anchor !== null && anchor.contains(target)) return;

      onClose();
    };

    const dismiss = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;

      onClose();
      anchor?.focus();
    };

    // ⚠️ CAPTURE, NOT BUBBLE — every rail control is a `@piju/ui`
    // `Pressable` now, and react-native-web's `PressResponder.onClick` calls
    // `stopPropagation()` unconditionally at React's root container, which is
    // below `document`. Bound on the bubble phase this listener never fires
    // for a press on another rail row, so an open panel hangs there while the
    // reader presses Search or the collapse toggle, and a second panel can be
    // opened beside it. `primitive-types.ts` documents the same trap.
    document.addEventListener('click', away, true);
    document.addEventListener('keydown', dismiss);

    return () => {
      document.removeEventListener('click', away, true);
      document.removeEventListener('keydown', dismiss);
    };
  }, [open, anchor, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={panel}
      className={className === undefined ? 'uk-dropdown uk-open' : `uk-dropdown uk-open ${className}`}
      style={{ position: 'fixed', left: at.left, top: at.top }}
    >
      {children}
    </div>,
    document.body
  );
}
