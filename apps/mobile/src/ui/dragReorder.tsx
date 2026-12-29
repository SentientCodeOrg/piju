/**
 * Long-press, then move — the phone's drag reorder over a list of lanes.
 *
 * Built on React Native's own `PanResponder` and `Animated` (no gesture-handler,
 * no reanimated, no native build), the same two pieces `Swipeable` is made of.
 * A screen hands it the lanes it draws (a board's one section; My tasks'
 * section groups) and gets back:
 *
 * - `handlers` for the screen's ROOT view — the one responder that takes a
 *   lifted row's move, claimed in the CAPTURE phase so neither the row's
 *   `Swipeable` nor the list's scroll can have it;
 * - `scroll` for the list's `ScrollView` — scroll off while a row is lifted,
 *   and the offset/size the auto-scroll needs;
 * - `row(id)`/`head(lane)` for the `Animated.View` around each row and lane
 *   heading — measured, and shifted to open the gap;
 * - `press(id, open)` for the row's `onLongPress`/`onPressOut`;
 * - `arrange()` — a lane's cards in the order just dropped, until the store's
 *   own re-read lands.
 *
 * ⚠️ THE LONG PRESS LIFTS; THE MENU WAITS FOR THE LET-GO. A finger that moves
 * past {@link DRAG_SLOP} after the press is dragging and never gets a menu; one
 * that lets go where it pressed gets the menu exactly as before. A press with
 * no point (a screen reader, a keyboard) cannot drag and opens the menu at
 * once, where Move up/Move down stay the non-gesture path.
 *
 * ⚠️ DIRECTION DECIDES WHO OWNS THE FINGER. Horizontal is always the swipe
 * (`Swipeable` claims it before any long press could fire, and a lifted row
 * moved sideways drops back and lets it); vertical after a long press is the
 * drag. Vertical before one is the list's own scroll.
 *
 * ⚠️ THE ORDER DRAWN AFTER A DROP IS CUMULATIVE. A plan that named only the
 * lanes THIS drop touched would put back every lane an earlier drop changed
 * the moment it redrew (`optimistic-plan-must-be-cumulative`); each drop
 * carries the previous plan forward, and the plan is dropped only once the
 * store's re-read lands with no write still in flight. The store itself is
 * already right — each write applies locally in its own transaction.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, PanResponder,
  type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView,
} from 'react-native';

import { DropZone, type DropZoneProps } from '../../modules/drag-menu';
import { useReduceMotion } from './reduceMotion';
import { closeOpenSwipe } from './swipeOpen';
import type { Anchor } from './sheets/ContextMenu';

export type DragLane = {
  key: string;
  /** The rows drawn in this lane, in order. */
  ids: readonly string[];
  /** Whether the lane draws a heading of its own (wrapped with `head(key)`). */
  head?: boolean;
  /** A lane nothing may be dropped into, or dragged out of. */
  locked?: boolean;
  /** Said to a screen reader when a row lands here from another lane. */
  name?: string;
};

export type DragDrop = {
  id: string;
  from: string;
  to: string;
  /** The destination lane's rows after the drop, the dropped one included. */
  ids: string[];
  /** Whether the row went up the list. */
  up: boolean;
};

/** Points of travel after the long press that make it a drag rather than a rest. */
export const DRAG_SLOP = 8;
/** How close to the list's top or bottom edge the finger scrolls it. */
export const EDGE = 64;
/** The fastest auto-scroll, in points per tick. */
const STEP = 14;
export const TICK_MS = 16;
const SHIFT_MS = 150;
const LIFT = 1.03;

/**
 * The auto-scroll's speed, in points per tick, for a finger at window `y` over
 * a list whose visible box runs `top`..`bottom`: nothing in the middle, up to
 * {@link STEP} within {@link EDGE} of either edge (negative is up).
 */
export function edgeSpeed(y: number, top: number, bottom: number): number {
  const into = y < top + EDGE ? y - top - EDGE : y > bottom - EDGE ? y - bottom + EDGE : 0;

  return Math.max(-STEP, Math.min(STEP, (into / EDGE) * STEP));
}

type Plan = Record<string, string[]>;
type Item = { key: string; lane: string; head: boolean; mid: number; at: number };

const rowKey = (id: string): string => `row:${id}`;
const headKey = (lane: string): string => `head:${lane}`;

/**
 * The lanes with a plan drawn over them — reconciled as a SET: the ids the plan
 * names must be exactly the ids those lanes hold, or the plan is stale (a lane
 * collapsed under it) and the lanes are drawn as they are.
 */
export function applyPlan(lanes: readonly DragLane[], plan: Plan | null): readonly DragLane[] {
  if (!plan) return lanes;

  const touched = lanes.filter((lane) => plan[lane.key]);
  const held = touched.flatMap((lane) => lane.ids).sort().join();
  const named = touched.flatMap((lane) => plan[lane.key]).sort().join();

  return held === named ? lanes.map((lane) => (plan[lane.key] ? { ...lane, ids: plan[lane.key] } : lane)) : lanes;
}

/** Where a slot among the other items lands: the lane above it, and how many of its rows come first. */
function landing(others: readonly Item[], slot: number, first: string): { lane: string; index: number } {
  let lane = first;
  let index = 0;

  for (const one of others.slice(0, slot)) {
    if (one.lane !== lane) {
      lane = one.lane;
      index = 0;
    }

    if (!one.head) index += 1;
  }

  return { lane, index };
}

export function useDragReorder({ enabled, lanes: base, version, onDrop, words, edgeBottom = 0 }: {
  enabled: boolean;
  lanes: readonly DragLane[];
  /** The store read the lanes came from — a new one ends the drawn plan. */
  version: unknown;
  onDrop: (drop: DragDrop) => Promise<void> | void;
  words: { movedUp: string; movedDown: string; movedToSection: (name: string) => string };
  /** What floats over the list's bottom edge (the rail), so the scroll zone sits above it. */
  edgeBottom?: number;
}) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const planRef = useRef<Plan | null>(null);
  const inFlight = useRef(0);
  const resetting = useRef(false);
  const takePlan = (next: Plan | null): void => { planRef.current = next; setPlan(next); };
  // ⚠️ REDUCE MOTION SNAPS, IT DOES NOT SKIP: the lift and the gap opening are
  // the drag's own feedback, not a flourish on top of it, so `quiet` sets the
  // end value directly rather than leaving nothing to show at all.
  const quiet = useReduceMotion();

  useEffect(() => { if (inFlight.current === 0) takePlan(null); }, [version]);

  const lanes = applyPlan(base, plan);
  const live = useRef({ enabled, lanes, onDrop, words, edgeBottom, quiet });
  live.current = { enabled, lanes, onDrop, words, edgeBottom, quiet };

  const [lifted, setLifted] = useState<string | null>(null);
  // iOS: UIKit's preview carries the row, so its own place is only the gap.
  const [ghost, setGhost] = useState(false);
  const g = useRef({
    phase: 'idle' as 'idle' | 'armed' | 'dragging' | 'swiped',
    id: '', lane: '', open: null as ((at?: Anchor) => void) | null, at: undefined as Anchor | undefined,
    claim: 0, dy: 0, y: 0, speed: 0, start: 0, h: 0, s: 0, slot: 0, others: [] as Item[],
  }).current;
  const boxes = useRef(new Map<string, { y: number; height: number }>()).current;
  const values = useRef(new Map<string, Animated.Value>()).current;
  const shifts = useRef(new Map<string, number>()).current;
  const scale = useRef(new Animated.Value(1)).current;
  const scroll = useRef<ScrollView>(null);
  const port = useRef({ y: 0, min: 0, content: 0, height: 0, top: 0, startY: 0 }).current;
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const valueOf = (key: string): Animated.Value => {
    let value = values.get(key);

    if (!value) {
      value = new Animated.Value(0);
      values.set(key, value);
    }

    return value;
  };

  // ⚠️ `live.current.quiet`, NOT THE `quiet` VARIABLE ABOVE. `handlers` below is
  // built once (`useRef`) and its callbacks close over THIS render's `place`/
  // `arm`/`snapBack` forever — reading a plain closed-over `quiet` would freeze
  // it at whatever reduce motion was on mount, the same trap `live` already
  // exists to avoid for `enabled`/`lanes`/`onDrop`/`words`/`edgeBottom`.
  const springScale = (to: number): void => {
    if (live.current.quiet) scale.setValue(to);
    else Animated.spring(scale, { toValue: to, useNativeDriver: false, bounciness: 0, speed: 40 }).start();
  };

  const timeShift = (value: Animated.Value, to: number): void => {
    if (live.current.quiet) value.setValue(to);
    else Animated.timing(value, { toValue: to, duration: SHIFT_MS, useNativeDriver: false }).start();
  };

  // The drop's new order and the rows' zeroed offsets land in ONE frame: reset
  // here, after the plan's render commits, not in the handler before it.
  useLayoutEffect(() => {
    if (!resetting.current) return;
    resetting.current = false;
    values.forEach((value) => value.setValue(0));
  }, [plan]);

  const stop = (): void => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  useEffect(() => stop, []);

  /** The row back down, the scroll back on; the caller says which phase follows. */
  const lower = (phase: 'idle' | 'swiped' = 'idle'): void => {
    stop();
    g.phase = phase;
    setLifted(null);
    springScale(1);
  };

  const snapBack = (): void => {
    const moved = [rowKey(g.id), ...shifts.keys()];

    shifts.clear();
    moved.forEach((key) => timeShift(valueOf(key), 0));
    lower();
  };

  // A row a sync took away mid-drag may never report its end: the drag ends with it.
  useEffect(() => {
    if (g.phase !== 'idle' && !lanes.some((one) => one.ids.includes(g.id))) snapBack();
  });

  const arm = (id: string, lane: string, open: (at?: Anchor) => void, at: Anchor): void => {
    Object.assign(g, { phase: 'armed', id, lane, open, at });
    closeOpenSwipe();
    setGhost(false);
    setLifted(rowKey(id));
    springScale(LIFT);
    measure();
  };

  const measure = (): void => {
    const host = scroll.current?.getNativeScrollRef?.() ?? null;

    host?.measureInWindow?.((_x, y, _w, height) => {
      port.top = y;
      if (height > 0) port.height = height;
    });
  };

  const begin = (claim: number): void => {
    const items = live.current.lanes.flatMap((lane) => [
      ...(lane.head ? [headKey(lane.key)] : []).map((key) => ({ key, lane: lane.key, head: true })),
      ...lane.ids.map((id) => ({ key: rowKey(id), lane: lane.key, head: false })),
    ]);
    const mid = (key: string): number => {
      const box = boxes.get(key) ?? { y: 0, height: 0 };

      return box.y + box.height / 2;
    };

    g.phase = 'dragging';
    g.claim = claim;
    g.s = items.findIndex((one) => one.key === rowKey(g.id));
    g.slot = g.s;
    g.h = boxes.get(rowKey(g.id))?.height ?? 0;
    g.start = mid(rowKey(g.id));
    g.others = items.map((one, at) => ({ ...one, mid: mid(one.key), at })).filter((one) => one.at !== g.s);
    port.startY = port.y;
  };

  const place = (): void => {
    const offset = g.dy + (port.y - port.startY);
    const center = g.start + offset;
    let slot = 0;

    valueOf(rowKey(g.id)).setValue(offset);
    while (slot < g.others.length && g.others[slot].mid < center) slot += 1;

    if (slot === g.slot) return;
    g.slot = slot;

    g.others.forEach((one, k) => {
      const shift = one.at > g.s && k < slot ? -g.h : one.at < g.s && k >= slot ? g.h : 0;

      if ((shifts.get(one.key) ?? 0) === shift) return;
      if (shift === 0) shifts.delete(one.key); else shifts.set(one.key, shift);
      timeShift(valueOf(one.key), shift);
    });
  };

  // ponytail: the list's rest offset is the lowest one `onScroll` has reported
  // (iOS starts below 0 under a large title); a bounce past it lowers the floor.
  const tick = (): void => {
    const most = Math.max(port.min, port.content - port.height);
    const next = Math.min(most, Math.max(port.min, port.y + g.speed));

    if (next === port.y) return;
    port.y = next;
    scroll.current?.scrollTo?.({ y: next, animated: false });
    place();
  };

  const edge = (): void => {
    g.speed = port.height > 0 ? edgeSpeed(g.y, port.top - port.min, port.top + port.height - live.current.edgeBottom) : 0;

    if (g.speed === 0) stop();
    else if (!timer.current) timer.current = setInterval(tick, TICK_MS);
  };

  const drop = (): void => {
    stop();

    const { lanes: now, onDrop: send, words: said } = live.current;
    const { lane: to, index } = landing(g.others, g.slot, now[0]?.key ?? '');
    const src = now.find((lane) => lane.key === g.lane);
    const dest = now.find((lane) => lane.key === to);

    if (!src || !dest || dest.locked) {
      snapBack();
      return;
    }

    const id = g.id;
    const rest = src.ids.filter((one) => one !== id);
    const without = dest === src ? rest : dest.ids.filter((one) => one !== id);
    const landed = [...without.slice(0, index), id, ...without.slice(index)];

    if (dest === src && landed.join() === src.ids.join()) {
      snapBack();
      return;
    }

    const up = dest === src ? landed.indexOf(id) < src.ids.indexOf(id) : now.indexOf(dest) < now.indexOf(src);
    const was = planRef.current;
    const merged: Plan = { ...(was ?? {}), [dest.key]: landed, ...(dest === src ? {} : { [src.key]: rest }) };

    shifts.clear();
    resetting.current = true;
    takePlan(merged);
    lower();
    AccessibilityInfo.announceForAccessibility?.(dest !== src && dest.name ? said.movedToSection(dest.name) : up ? said.movedUp : said.movedDown);

    inFlight.current += 1;
    void Promise.resolve()
      .then(() => send({ id, from: src.key, to: dest.key, ids: landed, up }))
      .catch(() => { if (planRef.current === merged) takePlan(was); })
      .finally(() => { inFlight.current -= 1; });
  };

  /** The lane a row may be dragged out of, or none. */
  const laneFor = (id: string): DragLane | undefined => {
    const lane = live.current.lanes.find((one) => one.ids.includes(id));

    return live.current.enabled && lane && !lane.locked ? lane : undefined;
  };

  // iOS: UIKit's own drag (`DragMenuRow`) carries the finger. The drop zone
  // reports it where the rows are measured (`y`) and in the window (`windowY`,
  // as a pan's `moveY`, for the edge scroll); the lane math is the pan's own.
  // ⚠️ NOT A DELTA FROM THE LIFT, AND NOT WHERE IT WAS GRABBED: UIKit begins
  // the drag only once the finger has moved, and shrinks the preview round the
  // finger — so the row's centre is the finger's.
  const nativeBegin = (id: string): void => {
    const lane = laneFor(id);

    if (!lane || g.phase !== 'idle') return;
    Object.assign(g, { phase: 'armed', id, lane: lane.key, open: null, at: undefined });
    closeOpenSwipe();
    setGhost(true);
    setLifted(rowKey(id));
    measure();
    begin(0);
  };

  const nativeMove = (y: number, windowY: number): void => {
    if (g.phase !== 'dragging') return;
    // `place()` adds the scroll since the lift itself, so the tick moves the row on under a still finger.
    g.dy = y - g.start - (port.y - port.startY);
    g.y = windowY;
    place();
    edge();
  };

  const nativeDrop = (): void => { if (g.phase === 'dragging') drop(); };
  // Every native drag ends here, a drop included — by then the drop has left `dragging`.
  const nativeCancel = (): void => { if (g.phase === 'dragging') snapBack(); };

  // Built once: every handler reads refs, never a render's closure.
  const handlers = useRef<ReturnType<typeof PanResponder.create>['panHandlers'] | null>(null);

  handlers.current ??= PanResponder.create({
    // ⚠️ CAPTURE, SO THE ROOT HEARS THE MOVE BEFORE THE ROW'S SWIPE OR THE LIST.
    onMoveShouldSetPanResponderCapture: (_event, gesture) => {
      if (g.phase !== 'armed') return false;

      if (Math.abs(gesture.dy) >= DRAG_SLOP && Math.abs(gesture.dy) >= Math.abs(gesture.dx)) {
        begin(gesture.dy);
        return true;
      }

      if (Math.abs(gesture.dx) >= DRAG_SLOP) {
        // Sideways after the press is the swipe's: the row drops back and lets it.
        lower('swiped');
      }

      return false;
    },
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderMove: (_event, gesture) => {
      g.dy = g.claim + gesture.dy;
      g.y = gesture.moveY;
      place();
      edge();
    },
    onPanResponderRelease: () => drop(),
    onPanResponderTerminate: () => snapBack(),
  }).panHandlers;

  const item = (key: string) => ({
    testID: `drag-${key}`,
    onLayout: (event: LayoutChangeEvent) => {
      const { y, height } = event.nativeEvent.layout;

      boxes.set(key, { y, height });
    },
    style: [
      { transform: [{ translateY: valueOf(key) }, { scale: key === lifted ? scale : 1 }] },
      key === lifted ? (ghost ? { opacity: 0 } : liftedStyle) : null,
    ],
  });

  return {
    lanes,
    handlers: handlers.current,
    scroll: {
      ref: scroll,
      scrollEnabled: lifted === null,
      scrollEventThrottle: 16,
      // O21: a scroll start closes whichever row's swipe buttons are showing.
      onScrollBeginDrag: closeOpenSwipe,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        // A programmatic scroll's own events trail the drag; the drag keeps its own offset.
        if (g.phase === 'dragging') return;

        port.y = event.nativeEvent.contentOffset.y;
        port.min = Math.min(port.min, port.y);
      },
      onContentSizeChange: (_width: number, height: number) => { port.content = height; },
      onLayout: (event: LayoutChangeEvent) => { port.height = event.nativeEvent.layout.height; },
    },
    row: (id: string) => item(rowKey(id)),
    /** iOS: the native row's drag (`HoldMenu`'s `drag`), and the list's `DropArea`. */
    hold: (id: string) => ({
      draggable: laneFor(id) !== undefined,
      onDragBegin: () => nativeBegin(id),
      onDragEnd: nativeCancel,
    }),
    zone: {
      onDragMove: (event: { nativeEvent: { y: number; windowY: number } }) => nativeMove(event.nativeEvent.y, event.nativeEvent.windowY),
      onDrop: nativeDrop,
    },
    head: (lane: string) => item(headKey(lane)),
    press: (id: string, open: (at?: Anchor) => void) => ({
      onLongPress: (at?: Anchor) => {
        const lane = laneFor(id);

        // No point is a screen reader or a keyboard: nothing to drag with.
        if (!lane || at === undefined || g.phase !== 'idle') {
          open(at);
          return;
        }

        arm(id, lane.key, open, at);
      },
      onPressOut: () => {
        if (g.id !== id) return;

        if (g.phase === 'armed') {
          const { open: opener, at } = g;

          lower();
          opener?.(at);
        } else if (g.phase === 'swiped') {
          g.phase = 'idle';
        }
      },
    }),
    /** A lane's things in the order last dropped, off the pool every lane draws from. */
    arrange: <T,>(lane: string, fallback: readonly T[], pool: ReadonlyMap<string, T>): T[] => {
      // Only a lane the plan names AND that survived the set check; any other draws as read.
      const ids = plan?.[lane] && lanes !== base ? lanes.find((one) => one.key === lane)?.ids : undefined;

      return ids ? ids.map((id) => pool.get(id)).filter((one): one is T => one !== undefined) : [...fallback];
    },
  };
}

/**
 * iOS: the list's native drop target, round every row and heading, so a native
 * drag reports its moves and its drop (`useDragReorder`'s `zone`). Elsewhere —
 * and on a build without the module — the rows alone, as they always were.
 */
export function DropArea({ zone, children }: { zone: DropZoneProps; children: React.ReactNode }): React.ReactElement {
  return DropZone ? <DropZone {...zone}>{children}</DropZone> : <>{children}</>;
}

// ⚠️ LITERAL, LIKE `theme.shadow`, WHICH IT DEEPENS: a shadow does not move with
// the theme (see there), and importing the theme here would reach into every
// screen test's own theme stand-in.
const liftedStyle = {
  zIndex: 10,
  elevation: 8,
  shadowColor: '#0f172a',
  shadowOpacity: 0.18,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
} as const;
