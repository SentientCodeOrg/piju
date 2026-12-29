/**
 * The agenda's pinch zoom, out of `CalendarScreen.tsx` (B6 of
 * `dev-docs/2026-10-01-mobile-plan-my-day.md`) so Plan my day's clock shares
 * it — see that screen's top docblock for the device checks. The hour height
 * is held at `null` until the stored mark answers: draw no grid until then.
 *
 * `dragRef` lets a caller ride a one-finger chip drag on the SAME
 * capture-phase responder (`useAgendaDrag` writes it); left idle, only the
 * pinch is claimed.
 */

import { useEffect, useRef, useState } from 'react';
import { PanResponder, type GestureResponderEvent, type PanResponderGestureState, type ScrollView, type View } from 'react-native';

import type { Db } from '@piju/core/store/db';
import { AGENDA_HOUR_HEIGHT_DEFAULT, AGENDA_HOUR_HEIGHT_MAX, AGENDA_HOUR_HEIGHT_MIN, readAgendaHourHeight, writeAgendaHourHeight } from './calendarAgendaZoomMark';

/** A drag sharing the pinch's responder, read at gesture time. */
export interface AgendaDrag {
  claim: (gesture: PanResponderGestureState) => boolean;
  move: (gesture: PanResponderGestureState) => boolean;
  drop: () => void;
  cancel: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

const IDLE: AgendaDrag = { claim: () => false, move: () => false, drop: () => {}, cancel: () => {} };

export function useAgendaPinch(db: Db, windowStart: number) {
    // ⚠️ FIX ROUND #5 — HELD AT `null` UNTIL THE MARK RESOLVES, NEVER SEEDED AT
  // `AGENDA_HOUR_HEIGHT_DEFAULT`. Starting at the default and correcting it
  // once `readAgendaHourHeight()` answers drew 48px for one visible beat on
  // every reader whose real height was something else — the grid is held
  // (below, at the render site) rather than flashed. `pinchedRef` is the
  // other half: a pinch that lands BEFORE the read resolves must not be
  // clobbered the moment it does.
  const [hourHeightPx, setHourHeightPx] = useState<number | null>(null);
  const [pinching, setPinching] = useState(false);
  const pinchedRef = useRef(false);
  /** The drag as of the last render, for the responder built once below. */
  const dragRef = useRef<AgendaDrag>(IDLE);

  useEffect(() => {
    let alive = true;

    void readAgendaHourHeight(db).then((stored) => {
      if (!alive || pinchedRef.current) return;
      setHourHeightPx(clamp(stored ?? AGENDA_HOUR_HEIGHT_DEFAULT, AGENDA_HOUR_HEIGHT_MIN, AGENDA_HOUR_HEIGHT_MAX));
    });

    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const wrapRef = useRef<View>(null);
  const scrollRef = useRef<ScrollView>(null);
  const scrollYRef = useRef(0);
  /** This wrapper's own screen `y` — measured once (the screen itself never scrolls; only the `ScrollView`'s own content does), so one measurement stays valid for every gesture. */
  const wrapperPageYRef = useRef(0);
  /** The grid's own `y` offset WITHIN the scrollable content — past the all-day band and the early fold strip, both of which sit above it and both of which can change height (a fold toggle, an expanded band). */
  const gridTopRef = useRef(0);
  const pinchRef = useRef<{ startDistance: number; startHourHeightPx: number; focalMinute: number; liveHeightPx: number } | null>(null);
  // ⚠️ READ AT GESTURE TIME, NOT CAPTURED AT MOUNT — `Swipeable`'s own
  // `latest` ref, restated: the responder below is built once, so a value it
  // closed over at that first render would never see a later `hourHeightPx`/
  // `windowStart`/`db`.
  const latestRef = useRef({ hourHeightPx, windowStart, db });
  latestRef.current = { hourHeightPx, windowStart, db };

  function touchDistance(touches: readonly { pageX: number; pageY: number }[]): number {
    const [a, b] = touches;

    return a === undefined || b === undefined ? 0 : Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY);
  }

  /**
   * ⚠️ FIX ROUND #2 — `pageY`, NEVER `locationY`. `locationY` is relative to
   * whichever nested node a touch first landed ON — a chip, the ruler, the
   * canvas, all different origins — so averaging it answered a different
   * question on almost every gesture. `pageY` is one shared coordinate
   * space; `wrapperPageYRef` turns it into a position inside the scrollable
   * content, and `gridTopRef` turns THAT into a position inside the grid
   * itself, past whatever the all-day band and the early fold are drawing
   * above it right now.
   */
  function touchMidPageY(touches: readonly { pageY: number }[]): number {
    const [a, b] = touches;

    return a === undefined || b === undefined ? 0 : (a.pageY + b.pageY) / 2;
  }

  function focalMinuteFor(touches: readonly { pageY: number }[], hourHeightPxAt: number, windowStartAt: number): number {
    const contentY = scrollYRef.current + (touchMidPageY(touches) - wrapperPageYRef.current) - gridTopRef.current;

    // Linear on purpose, though Plan's clock folds quiet runs to a strip: every row (hour, strip, closed) scales
    // with the hour height, so the minute this guesses and the offset the move handler maps it back to cancel out.
    // ponytail: only the strip's Math.round(h / 3) can drift the anchor by a pixel.
    return windowStartAt + (contentY / hourHeightPxAt) * 60;
  }

  /**
   * ⚠️ FIX ROUND #4 — `current.liveHeightPx`, NEVER `latestRef.current
   * .hourHeightPx`. `latestRef` only refreshes once a RENDER commits;
   * `setHourHeightPx` inside `onPanResponderMove` schedules that render but
   * does not run it synchronously, so reading `latestRef` here can persist
   * the height from one move-event ago. `pinchRef` is written synchronously,
   * in the same handler that computed it — always current. Shared by
   * release AND terminate (fix round #4's other half: a system-cancelled
   * pinch — a call, an alert — must persist exactly like a released one).
   */
  function finishPinch(): void {
    const current = pinchRef.current;

    pinchRef.current = null;
    setPinching(false);

    if (current === null) return;

    void writeAgendaHourHeight(latestRef.current.db, current.liveHeightPx);
  }

  const pinchResponder = useRef(
    PanResponder.create({
      /**
       * ⚠️ FIX ROUND #3 — CAPTURE, NOT BUBBLE. The non-capture variants ask
       * AFTER every descendant has already been offered the gesture, and
       * `ScrollView` is exactly such a descendant, with its own always-on
       * vertical responder — on a real device it claims a two-finger touch
       * (which looks exactly like a one-finger drag to its own check)
       * before this wrapper's bubble-phase question is ever asked, and the
       * pinch silently becomes a scroll instead. The CAPTURE variants ask
       * FIRST, top-down: claiming here at two fingers wins before the
       * `ScrollView` is asked at all, and a single finger still falls
       * through untouched to whatever is under it.
       */
      onStartShouldSetPanResponderCapture: (_event: GestureResponderEvent, gestureState: PanResponderGestureState) => gestureState.numberActiveTouches === 2,
      // …or, after a chip's long press, one finger moving up or down: the caller's drag.
      onMoveShouldSetPanResponderCapture: (_event: GestureResponderEvent, gestureState: PanResponderGestureState) => gestureState.numberActiveTouches === 2 || dragRef.current.claim(gestureState),
      // Once claimed, nothing may take it back mid-pinch — `Swipeable.tsx`'s
      // own precedent ("once horizontal, the list may not take it back"),
      // here against the `ScrollView`'s own termination request.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event: GestureResponderEvent) => {
        const touches = event.nativeEvent.touches;

        if (touches.length !== 2) {
          pinchRef.current = null;

          return;
        }

        pinchedRef.current = true;
        setPinching(true);

        const { hourHeightPx: loadedHeightPx, windowStart: startWindow } = latestRef.current;
        const startHourHeightPx = loadedHeightPx ?? AGENDA_HOUR_HEIGHT_DEFAULT;

        pinchRef.current = {
          startDistance: touchDistance(touches),
          startHourHeightPx,
          focalMinute: focalMinuteFor(touches, startHourHeightPx, startWindow),
          liveHeightPx: startHourHeightPx,
        };

        // A pinch that starts before the stored height has loaded (fix round
        // #5's other half) answers for itself from here on — never mind
        // whichever fallback the render was holding.
        if (loadedHeightPx === null) setHourHeightPx(startHourHeightPx);
      },
      onPanResponderMove: (event: GestureResponderEvent, gestureState: PanResponderGestureState) => {
        if (dragRef.current.move(gestureState)) return;

        const touches = event.nativeEvent.touches;

        if (gestureState.numberActiveTouches !== 2 || touches.length !== 2 || pinchRef.current === null || pinchRef.current.startDistance <= 0) {
          return;
        }

        const scale = touchDistance(touches) / pinchRef.current.startDistance;
        const nextHeightPx = clamp(pinchRef.current.startHourHeightPx * scale, AGENDA_HOUR_HEIGHT_MIN, AGENDA_HOUR_HEIGHT_MAX);

        pinchRef.current.liveHeightPx = nextHeightPx;
        setHourHeightPx(nextHeightPx);

        // Keep the focal point steady: the minute under the fingers at grant
        // time gets the same on-screen Y after the resize.
        const nextContentY = ((pinchRef.current.focalMinute - latestRef.current.windowStart) / 60) * nextHeightPx + gridTopRef.current;

        scrollRef.current?.scrollTo({ y: Math.max(0, nextContentY - (touchMidPageY(touches) - wrapperPageYRef.current)), animated: false });
      },
      onPanResponderRelease: () => { finishPinch(); dragRef.current.drop(); },
      onPanResponderTerminate: () => { finishPinch(); dragRef.current.cancel(); },
    })
  ).current;

  return {
    hourHeightPx, setHourHeightPx, pinching, panHandlers: pinchResponder.panHandlers,
    wrapRef, scrollRef, scrollYRef, wrapperPageYRef, gridTopRef, dragRef,
  };
}
