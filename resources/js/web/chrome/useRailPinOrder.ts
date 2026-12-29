/**
 * The rail's pin order and the drag that changes it — moved out of `Rail.tsx`
 * unchanged, so the desktop's rail host arranges its pins with the web's own
 * gesture. How an order is SAVED is the host's (`save`): a POST on the web, a
 * queued command on the desktop. Nothing here imports Inertia.
 *
 * ⚠️ `row` NAMES THE `data-*` MARK A DRAGGABLE ROW CARRIES (`rail-pin`, the
 * pins') SO THE "CUSTOMISE SIDEBAR" DIALOG ARRANGES ITS ROWS WITH THE SAME
 * GESTURE: it passes `rail-layout-row` and numbers its rows by index. A press on
 * anything inside `[data-rail-nodrag]` (the dialog's arrows and switch) is a
 * press, not a drag.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { carried } from '@piju/ui/components/app/chrome/Rail';

/** How far a press has to travel before it is a drag. `space-pin.js`'s five. */
const THRESHOLD = 5;

/**
 * Swallow the click the release produces, once.
 *
 * ⚠️ WITHOUT THIS A DROP NAVIGATES. The pointer comes up over a rail row, which
 * is an anchor, and the browser's click follows the release — so arranging the
 * rail took you to whichever board you dropped onto. And it must not outlive
 * its click: a release that produces none (the pointer left the window) would
 * leave this armed to eat the reader's next press on anything at all.
 */
function swallowNextClick(): void {
  const eat = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    document.removeEventListener('click', eat, true);
  };

  document.addEventListener('click', eat, true);

  window.setTimeout(() => {
    document.removeEventListener('click', eat, true);
  }, 400);
}

/**
 * A finger or a button held down on a pinned row.
 *
 * ⚠️ POINTER EVENTS, AND A PRESS IS NOT A DRAG UNTIL IT HAS TRAVELLED. Nothing
 * is preventDefault-ed below the threshold, so a rail row stays an ordinary
 * link for ninety-nine presses in a hundred.
 */
interface Press {
  id: number;
  pointerId: number;
  y: number;
  /** The order the press found, to put back if it is abandoned. */
  origin: number[];
}

export function useRailPinOrder({
  band,
  ids,
  arrangeable,
  save,
  onFresh,
  row: mark = 'rail-pin',
}: {
  band: React.RefObject<HTMLElement | null>;
  /** The pins in the saved order — what the local order resets to whenever the set changes. */
  ids: number[];
  /** False: no drag is armed (the host cannot save one). */
  arrangeable: boolean;
  save: (ids: number[]) => void;
  /** Called when the set itself changes, after the order is reset. */
  onFresh?: () => void;
  /** The mark on each draggable row, `data-` left off: `rail-pin` or `rail-layout-row`. */
  row?: string;
}): { order: number[]; dragging: number | null; reorder: (ids: number[]) => void; revert: () => void } {
  // ⚠️ THE SERVER'S LIST IS THE TRUTH, AND THE DRAG IS A LOCAL OPINION OF IT.
  // The rows are reordered here while the pointer is still down, so the rail
  // shows the answer rather than promising one; the ids the server sent are
  // what that opinion is reset to whenever the list itself changes — a pin
  // added, one taken out, or an order the server refused and re-sent.
  const signature = ids.join(',');
  const [order, setOrder] = useState<number[]>(() => ids);
  const saved = useRef(ids);
  saved.current = ids;
  const known = useRef(signature);
  const held = useRef(order);

  if (known.current !== signature) {
    known.current = signature;
    held.current = ids;
    setOrder(ids);
    onFresh?.();
  }

  const arrange = useCallback((next: number[]): void => {
    held.current = next;
    setOrder(next);
  }, []);

  /** What the portable rail calls when a keystroke or a drop settles an order. */
  const reorder = useCallback(
    (ids: number[]): void => {
      arrange(ids);
      save(ids);
    },
    [arrange, save]
  );

  // ------------------------------------------------------------- the drag

  const attr = `[data-${mark}]`;
  const field = mark.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());
  const [press, setPress] = useState<Press | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const active = useRef(false);

  /**
   * ⚠️ DELEGATED ON THE BAND, NOT BOUND PER ROW. A portable `View` exposes
   * `onPointerEnter`/`onPointerLeave` and no `onPointerDown` — there is no such
   * prop in React Native — so the press is caught where the rows are, on the
   * one element this file owns. Scoped to the `<aside>` rather than the
   * document, which is the bargain `space-pin.js` got wrong.
   */
  useEffect(() => {
    const node = band.current;

    if (node === null || !arrangeable) return undefined;

    const down = (event: PointerEvent): void => {
      if (event.button !== 0) return;

      const target = event.target as Element | null;
      const row = target?.closest<HTMLElement>(attr) ?? null;

      if (row === null) return;

      // The ✕ is a button inside the row and owns its own press.
      if (target?.closest('[data-rail-unpin], [data-rail-nodrag]') != null) return;

      const id = Number(row.dataset[field]);

      if (Number.isNaN(id)) return;

      setPress({ id, pointerId: event.pointerId, y: event.clientY, origin: held.current });
    };

    node.addEventListener('pointerdown', down);

    return () => {
      node.removeEventListener('pointerdown', down);
    };
  }, [arrangeable, attr, field]);

  // ⚠️ ON THE WINDOW, AND ONLY WHILE SOMETHING IS HELD. The row travels UNDER
  // the pointer rather than with it, so the moves stop arriving at the row
  // almost at once.
  useEffect(() => {
    if (press === null) return;

    const rowFor = (id: number): HTMLElement | null =>
      document.querySelector<HTMLElement>(`[data-${mark}="${String(id)}"]`);

    const release = (): void => {
      active.current = false;
      setDragging(null);
      setPress(null);
    };

    const move = (event: PointerEvent): void => {
      if (event.pointerId !== press.pointerId) return;

      // ⚠️ NOTHING IS HELD ANY MORE, SO NOTHING IS BEING DRAGGED. A press that
      // ends where no `pointerup` can reach — released outside the window,
      // swallowed by a native menu — would otherwise resume on the next move,
      // because Chrome reuses pointerId 1 for the mouse for ever.
      if (event.buttons === 0) {
        if (active.current) arrange(press.origin);

        release();

        return;
      }

      if (!active.current) {
        if (Math.abs(event.clientY - press.y) < THRESHOLD) return;

        active.current = true;
        setDragging(press.id);

        try {
          rowFor(press.id)?.setPointerCapture(press.pointerId);
        } catch {
          /* Capture is a nicety; the window listener still fires. */
        }
      }

      // Stops the text of the row being selected as the pointer sweeps it.
      event.preventDefault();

      // ⚠️ elementFromPoint, NOT event.target. With the pointer captured every
      // move reports the CAPTURING element as its target, so asking the event
      // which row it is over answers "the one you picked up", always.
      const under = document.elementFromPoint(event.clientX, event.clientY);
      const over = under === null ? null : under.closest<HTMLElement>(attr);

      if (over === null) return;

      const overId = Number(over.dataset[field]);

      if (Number.isNaN(overId) || overId === press.id) return;

      arrange(carried(held.current, press.id, overId));
    };

    const up = (event: PointerEvent): void => {
      if (event.pointerId !== press.pointerId) return;

      const moved = active.current;
      const ids = held.current;

      release();

      // A press that never became a drag. Leave the anchor alone.
      if (!moved) return;

      swallowNextClick();
      save(ids);
    };

    const cancel = (): void => {
      if (active.current) arrange(press.origin);

      release();
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);

    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
  }, [press, arrange, save, mark, attr, field]);

  /**
   * Back to the saved order — the host's answer to a save that failed. The set
   * has not changed, so the signature above never would have reset it, and the
   * rows would sit where they were dropped as if the drop had been kept.
   */
  const revert = useCallback((): void => {
    held.current = saved.current;
    setOrder(saved.current);
  }, []);

  return { order, dragging, reorder, revert };
}
