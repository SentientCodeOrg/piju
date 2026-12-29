/**
 * `HoistedPanel` — an anchored popover taken OUT of the panel it is drawn in
 * and pinned to the window instead, so the box's own scroller cannot cut it
 * off.
 *
 * ⚠️ WHY IT EXISTS. `.piju-task-panel-scroll` is the scroll container
 * (`task-panel.css`), and a scroll container clips what overflows it. In
 * `centre` the box is `height: auto` with a `max-height` of 90vh, so a
 * schedule panel opened from a row near the bottom ran straight past the
 * sheet's edge and was cut mid-calendar — the reported *"when the drawer is
 * open as a centred modal, the timepicker should not be clipped"*. `side` and
 * `split` have the same edge, one screen-height further down.
 *
 * ⚠️ AND THE VANILLA HAS NEVER HAD THE PROBLEM, which is why this is parity
 * rather than invention: `web/schedule/picker.ts` puts its panel on `<body>` and
 * places it in VIEWPORT coordinates (`panelSpot()`), and this product's own
 * `SchedulePickerHost.tsx:950-957` already does the identical thing for the
 * page's date cells — *"FIXED, AND HOISTED OUT OF EVERY CARD. The row it
 * belongs to sits inside a folded card inside a stack; a popover that obeyed
 * either would be clipped by it."* The task panel's own pickers are the one
 * place that still drew in the flow.
 *
 * ⚠️ TIER B, AND IT HAS TO BE. `createPortal`, `getBoundingClientRect` and
 * `window` are all DOM; `@piju/ui`'s `StyleSheet.create` refuses `position:
 * 'fixed'` outright. Tier A keeps the anchor it always had and hands its
 * CHILD through `TaskDetailViewProps.hoistPanel`, which is `undefined` for
 * any frame that wants the old in-flow behaviour (the task's own page, and
 * every test that renders `TaskDetailView` on its own).
 *
 * ⚠️ THE TWO MARKERS TRAVEL WITH IT. `TaskSurface`'s outside-click listener
 * asks `target.closest('[data-popover-open]')`, so a panel moved to `<body>`
 * without them would count every press inside itself as a press OUTSIDE and
 * shut on the first click. The wrap keeps `data-popover-panel` too, which is
 * how `triggerOfOpenPopover()` tells a trigger from a panel; the anchor left
 * behind still carries both, and it is EARLIER in the document, so the
 * `querySelector` that looks for the trigger still finds the row's side.
 */

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * The layer the vanilla's own schedule panel sits on — `SchedulePickerHost`'s
 * own `zIndex: 1010`, stated there as *"the drawer's own layer, so the panel
 * sits over the page and under a real modal"*. The same number here keeps the
 * two pickers on one plane: a reader who opens the panel's DUE row and a
 * reader who opens a board cell's are looking at the same control.
 */
const LAYER = 1010;

/** What the panel keeps clear of every window edge, in pixels. */
const MARGIN = 8;

/** Where a panel may reach down to: the window's foot, or the top of the phone's fixed bottom bar where one is drawn. */
export function hoistedFloor(): number {
  const bar = document.querySelector('.app-bottom-bar');
  const top = bar === null ? 0 : bar.getBoundingClientRect().top;

  return top > 0 && top < window.innerHeight ? top : window.innerHeight;
}

/** The slot has left every box that scrolls it (or the window): a panel pinned beside it would float over the chrome. */
function outOfView(slot: DOMRect, from: Element): boolean {
  if (slot.bottom < 0 || slot.top > window.innerHeight) return true;

  for (let node = from.parentElement; node !== null && node !== document.body; node = node.parentElement) {
    if (!/(auto|scroll|hidden)/.test(getComputedStyle(node).overflowY)) continue;

    const box = node.getBoundingClientRect();

    if (slot.bottom < box.top || slot.top > box.bottom) return true;
  }

  return false;
}

export interface HoistedPanelProps {
  children: React.ReactNode;
  /**
   * The thing the panel is beside (a slot, a cell). Given, the panel FLIPS rather than covers it: to its left
   * when the right has no room, else under or over it; it keeps clear of the phone's bottom bar; and it is
   * hidden while the slot is scrolled out of view, rather than pinned over the chrome at the window's edge.
   */
  slot?: () => Element | null | undefined;
  /** The slot left view (`true`) or came back (`false`). */
  onAway?: (away: boolean) => void;
}

export function HoistedPanel(props: HoistedPanelProps): React.ReactElement {
  const marker = useRef<HTMLSpanElement | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState<{ top: number; left: number; away: boolean } | null>(null);
  const latest = useRef(props);
  const awayRef = useRef(false);

  latest.current = props;

  /**
   * ⚠️ MEASURED FROM THE MARKER, NOT FROM THE TRIGGER. The marker is rendered
   * where the panel itself used to be — inside Tier A's own anchor, which is
   * `position: absolute; top: 100%` on the trigger's box — so its rectangle
   * already IS "just under the control", at whatever width the anchor chose
   * (the property grid's narrow variant centres itself the same way it did).
   * Nothing here needs to know which control opened it.
   *
   * ⚠️ CLAMPED, NOT FLIPPED. `panelSpot()` lifts the vanilla's panel above the
   * row when there is no room below; ours cannot, because the marker is the
   * only thing it measures and the trigger's own height is not in it. The
   * clamp is enough for the panel this hoists: `useTaskSchedule` already caps
   * the picker's body at 60% of the window (`BODY_SHARE`), so the whole thing
   * fits on screen at every height this product supports, and pinning it to
   * the bottom edge shows all of it rather than the top two thirds.
   */
  const place = useCallback((): void => {
    const at = marker.current?.getBoundingClientRect();
    const size = box.current?.getBoundingClientRect();

    if (at === undefined || size === undefined) return;

    const slotNode = latest.current.slot?.() ?? null;
    const slot = slotNode?.getBoundingClientRect();
    const floor = slot === undefined ? window.innerHeight : hoistedFloor();
    let top = at.top;
    let left = at.left;

    if (slot !== undefined && left + size.width > window.innerWidth - MARGIN) {
      const before = slot.left - MARGIN - size.width;

      if (before >= MARGIN) {
        left = before;
      } else {
        // Neither side holds it: under the slot, or over it.
        left = slot.left;
        top = slot.bottom + MARGIN + size.height <= floor - MARGIN ? slot.bottom + MARGIN : slot.top - MARGIN - size.height;
      }
    }

    top = Math.max(MARGIN, Math.min(top, floor - MARGIN - size.height));
    left = Math.max(MARGIN, Math.min(left, window.innerWidth - MARGIN - size.width));

    const away = slot !== undefined && slotNode !== null && outOfView(slot, slotNode);

    if (awayRef.current !== away) {
      awayRef.current = away;
      latest.current.onAway?.(away);
    }

    setSpot((was) => (was !== null && was.top === top && was.left === left && was.away === away ? was : { top, left, away }));
  }, []);

  // ⚠️ A LAYOUT EFFECT, AND ON EVERY RENDER — `SchedulePickerHost`'s own
  // reason: the panel has to be rendered before it can be measured, so the
  // first position is the corner and this corrects it before the paint. Every
  // render, because the panel's own height changes under the reader's hands
  // (the Duration tab, a repeat rule opening its rows).
  useLayoutEffect(place);

  /**
   * ⚠️ IT FOLLOWS RATHER THAN CLOSING, and the listener is CAPTURE for the
   * reason `SchedulePickerHost` states: a scroll event does not bubble, and
   * the box being scrolled is the panel, not the document. A reader who
   * scrolls with the picker open is looking for the row it is about.
   */
  useEffect(() => {
    const follow = (): void => place();

    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);

    // ⚠️ AND ON ITS OWN RESIZE. A list opening inside the panel re-renders the panel's CHILD, never this
    // component, so the layout effect above does not run and a footer grown past the window stays there.
    const grows = typeof ResizeObserver === 'undefined' || box.current === null ? null : new ResizeObserver(follow);

    if (box.current !== null) grows?.observe(box.current);

    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
      grows?.disconnect();
    };
  }, [place]);

  // ⚠️ SERVER-RENDERED, THE PANEL STAYS WHERE TIER A PUT IT. There is no
  // `document` to portal into, and an open popover is not a thing SSR draws
  // anyway — this is the honest fallback rather than a crash.
  if (typeof document === 'undefined') return <>{props.children}</>;

  return (
    <>
      <span ref={marker} aria-hidden style={{ display: 'block', width: 0, height: 0 }} />
      {createPortal(
        <div
          ref={box}
          data-popover-open=""
          data-popover-panel=""
          data-testid="task-hoisted-panel"
          style={{
            position: 'fixed',
            // Off-screen until it has been measured — one frame, and never a
            // panel that visibly jumps out of the window's corner.
            top: spot?.top ?? -9999,
            left: spot?.left ?? -9999,
            zIndex: LAYER,
            // Kept mounted while its slot is out of view: what was typed survives the scroll back.
            ...(spot?.away === true ? { visibility: 'hidden' as const, pointerEvents: 'none' as const } : {}),
          }}
        >
          {props.children}
        </div>,
        document.body
      )}
    </>
  );
}
