/**
 * The agenda's chip drag, out of `CalendarScreen.tsx` so Plan my day's clock
 * shares it. iOS: the chip's native menu turns into a drag once the finger
 * moves (`hold()` → `HoldMenu`'s `drag`), reported through the list's
 * `DropArea` (`zone`). Elsewhere: a JS long press arms (`arm`), a move rides
 * the pinch's own responder (`useAgendaPinch`'s `dragRef`), and the let-go of
 * a press never moved is the caller's menu (`release`).
 *
 * As the web agenda does it (`agendaDrag.ts`): a timed chip moves by the
 * finger's travel from its own start (`:823`); an untimed one lands with its
 * top at the finger (`:815-820`); both snap to 5 minutes and stay inside the
 * drawn window (`:810-823`). Over the band it takes no time; over the fold
 * strip between the band and the clock, nothing (`:946-951`). `rows` — Plan's
 * folded quiet runs — read the finger through `minutesAt()`'s own row walk.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Text, View, type LayoutChangeEvent, type PanResponderGestureState } from 'react-native';

import { DRAG_SLOP, TICK_MS, edgeSpeed, type DropArea } from '../dragReorder';
import { knock } from '../haptics';
import { RAIL_CLEARANCE } from '../surface';
import { colour, text, themed } from '../theme';
import { clockLabel } from '@piju/core/when/format';
import { blockTop, clampStart, hhmm, minutesAt, snap } from '@piju/ui/components/app/mine/agendaCalc';
import type { useAgendaPinch } from './useAgendaPinch';

/** What a drop would do now — drawn as a line at the time it would take. */
export type Aim = { kind: 'band' } | { kind: 'none' } | { kind: 'clock'; start: number };

/**
 * The item held or dragged: `y` is the finger in the drop zone's own points
 * (the scroll content's) when `scrollAt` was the offset, and `first` where the
 * drag began there, `firstAt` the minute that was under it then (read once, so a
 * refolding clock cannot move the aim). `armed` is a JS long press not yet
 * moved (its let-go is the menu).
 */
type Held<T> = { item: T; phase: 'armed' | 'dragging'; first: number | null; firstAt: number | null; y: number; scrollAt: number };

export function useAgendaDrag<T>(pinch: ReturnType<typeof useAgendaPinch>, { windowStart, windowEnd, rows, span, onDrop }: {
  windowStart: number;
  /** The last minute drawn: a drop is held inside it. */
  windowEnd: number;
  /** Plan's row tops; the Calendar's hours are all an hour tall. */
  rows?: readonly number[];
  /** Where the item starts now (`null`: untimed) and the length it is drawn at. */
  span: (item: T) => { from: number | null; length: number };
  /** A drop that lands: on the clock at `start`, or on the band. */
  onDrop: (item: T, aim: Exclude<Aim, { kind: 'none' }>) => void;
}) {
  const { hourHeightPx, scrollRef, scrollYRef, gridTopRef, dragRef } = pinch;
  const dragged = useRef<Held<T> | null>(null);
  const [aim, setAim] = useState<Aim | null>(null);
  /** A JS drag holds the list still; the edge scroll moves it instead. */
  const [lifting, setLifting] = useState(false);
  /** The all-day band's bottom, in the same content points — the fold strip lies between it and the grid. */
  const bandBottomRef = useRef(0);
  /** The list's own box in the window, and its content's height — the edge scroll's bounds. */
  const viewport = useRef({ top: 0, height: 0, content: 0 }).current;
  const edgeTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const edgeSpeedRef = useRef(0);
  /** `aimNow` as of the last render, for the edge timer started in an earlier one. */
  const aimNowRef = useRef(() => {});
  useEffect(() => () => { if (edgeTimer.current) clearInterval(edgeTimer.current); }, []);

  const aimOf = (held: Held<T>): Aim => {
    const y = held.y + scrollYRef.current - held.scrollAt;

    if (y < bandBottomRef.current) return { kind: 'band' };
    if (y < gridTopRef.current || hourHeightPx === null || held.firstAt === null) return { kind: 'none' };

    const { from, length } = span(held.item);
    const at = minutesAt(y - gridTopRef.current, hourHeightPx, windowStart, rows);
    const start = from === null ? at : from + at - held.firstAt;

    return { kind: 'clock', start: clampStart(snap(start), length, windowStart, windowEnd) };
  };
  const aimNow = (): void => {
    const held = dragged.current;
    const next = held?.phase === 'dragging' ? aimOf(held) : null;

    setAim((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
  };
  aimNowRef.current = aimNow;
  const stopEdge = (): void => {
    if (edgeTimer.current) clearInterval(edgeTimer.current);
    edgeTimer.current = null;
  };
  // `useDragReorder`'s own edge scroll: near the list's top or bottom the
  // finger scrolls it, so hours off screen and a scrolled-away band are reachable.
  const edge = (windowY: number): void => {
    edgeSpeedRef.current = viewport.height > 0 ? edgeSpeed(windowY, viewport.top, viewport.top + viewport.height - RAIL_CLEARANCE) : 0;

    if (edgeSpeedRef.current === 0) stopEdge();
    else edgeTimer.current ??= setInterval(() => {
      const next = Math.max(0, Math.min(viewport.content - viewport.height, scrollYRef.current + edgeSpeedRef.current));

      if (next === scrollYRef.current) return;
      scrollYRef.current = next;
      scrollRef.current?.scrollTo({ y: next, animated: false });
      aimNowRef.current();
    }, TICK_MS);
  };
  const measureViewport = (): void => {
    scrollRef.current?.getNativeScrollRef?.()?.measureInWindow?.((_x: number, y: number, _w: number, height: number) => {
      viewport.top = y;
      if (height > 0) viewport.height = height;
    });
  };
  /** Where the drag began, at zone `y`: the point and the minute under it. */
  const begin = (held: Held<T>, y: number): void => {
    held.first = y;
    held.firstAt = hourHeightPx === null ? null : minutesAt(y - gridTopRef.current, hourHeightPx, windowStart, rows);
  };
  /** The finger at zone `y` (window `windowY` for the edge scroll). */
  const track = (y: number, windowY: number): void => {
    const held = dragged.current;

    if (!held) return;
    if (held.first === null) begin(held, y);
    held.y = y;
    held.scrollAt = scrollYRef.current;
    aimNow();
    edge(windowY);
  };
  const end = (): void => {
    stopEdge();
    dragged.current = null;
    setAim(null);
    setLifting(false);
  };
  const drop = (): void => {
    const held = dragged.current;
    const outcome = held?.phase === 'dragging' ? aimOf(held) : null;

    end();
    if (held && outcome && outcome.kind !== 'none') onDrop(held.item, outcome);
  };
  /** The window's `y` as the drop zone's. */
  const zoneY = (windowY: number): number => windowY - viewport.top + scrollYRef.current;
  dragRef.current = {
    claim: (gesture: PanResponderGestureState): boolean => {
      const held = dragged.current;

      if (held?.phase !== 'armed') return false;

      if (Math.abs(gesture.dy) >= DRAG_SLOP && Math.abs(gesture.dy) >= Math.abs(gesture.dx)) {
        held.phase = 'dragging';
        begin(held, zoneY(gesture.moveY - gesture.dy));
        setLifting(true);
        track(zoneY(gesture.moveY), gesture.moveY);

        return true;
      }

      // Sideways is not a drag, and not a menu either.
      if (Math.abs(gesture.dx) >= DRAG_SLOP) dragged.current = null;

      return false;
    },
    move: (gesture: PanResponderGestureState): boolean => {
      if (dragged.current?.phase !== 'dragging') return false;
      track(zoneY(gesture.moveY), gesture.moveY);

      return true;
    },
    drop,
    cancel: end,
  };

  const zone: React.ComponentProps<typeof DropArea>['zone'] = { onDragMove: (event) => track(event.nativeEvent.y, event.nativeEvent.windowY), onDrop: drop };

  return {
    aim, lifting, bandBottomRef, zone,
    /** The `ScrollView`'s own box and content height. */
    scroll: {
      onLayout: (event: LayoutChangeEvent) => { viewport.height = event.nativeEvent.layout.height; },
      onContentSizeChange: (_width: number, height: number) => { viewport.content = height; },
    },
    /** iOS: `HoldMenu`'s `drag` for `item`. */
    hold: (item: T, draggable: boolean) => ({
      draggable,
      onDragBegin: () => { dragged.current = { item, phase: 'dragging', first: null, firstAt: null, y: 0, scrollAt: scrollYRef.current }; measureViewport(); },
      onDragEnd: end,
    }),
    /** Elsewhere: a long press arms `item` — one at a time. */
    arm: (item: T): void => {
      if (dragged.current) return;
      knock();
      dragged.current = { item, phase: 'armed', first: null, firstAt: null, y: 0, scrollAt: scrollYRef.current };
      measureViewport();
    },
    /** A new press drops a hold whose chip went away before its let-go (a re-keyed row): never a drag in progress. */
    disarm: (): void => { if (dragged.current?.phase === 'armed') dragged.current = null; },
    /** The let-go: the armed item `is` picks, never moved — the caller opens its menu — else `undefined`. */
    release: (is: (item: T) => boolean): T | undefined => {
      const held = dragged.current;

      if (held?.phase !== 'armed' || !is(held.item)) return undefined;
      dragged.current = null;

      return held.item;
    },
  };
}

/** Where a drop would land: a line across the clock, its time at the left. */
export function AgendaAim({ aim, windowStart, hourHeightPx, rows, clock, testID }: {
  aim: Aim | null;
  windowStart: number;
  hourHeightPx: number | null;
  rows?: readonly number[];
  clock?: '24h' | '12h';
  testID: string;
}): React.ReactElement | null {
  if (aim?.kind !== 'clock' || hourHeightPx === null) return null;

  return (
    <View pointerEvents="none" style={[styles.aim, { top: blockTop(aim.start, windowStart, hourHeightPx, rows) }]} testID={testID}>
      <Text style={[text.small, styles.aimLabel]}>{clockLabel(hhmm(aim.start), clock)}</Text>
    </View>
  );
}

const styles = themed(() => ({
  aim: { position: 'absolute', left: 0, right: 0, borderTopWidth: 2, borderTopColor: colour.accentDeep },
  aimLabel: { color: colour.accentDeep, backgroundColor: colour.paper, alignSelf: 'flex-start', paddingHorizontal: 4 },
}));
