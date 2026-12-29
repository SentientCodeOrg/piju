/**
 * Focus's deck move on the phone — `resources/js/web/cheer/cheer.ts`'s
 * `finish`/`leave`/`arrive`/`restore`, redrawn with `Animated` because there
 * is no DOM node here to hand WAAPI. Every number below is that file's own,
 * and so is the shape: the card is filed (Done) or slid aside (next/previous),
 * the peeking next card settles EXACTLY in the card's slot, and the arriving
 * card slides in from 16px right at .65 after a next, or from a full width
 * left after a previous. Read that file's docblocks for the why of each number.
 *
 * ⚠️ THE VIEW IS HELD WHILE THE CARD LEAVES. The web's hold keeps the old page
 * on screen until the visit; here the write and the re-read are local and land
 * mid-animation, so `hold()` keeps drawing the last element it was given until
 * the hold elapses — otherwise the NEXT task's title would be the one flying off.
 *
 * ⚠️ AND THE SWIPE IS THE NEXT ARROW (left) OR THE PREVIOUS ONE (right), never a
 * new order — `useFocusController`'s `onAnother`/`onPrevious`. Claimed only once
 * clearly horizontal, so the ScrollView keeps the vertical and a tap stays a tap
 * (`parts.tsx`'s `Swipeable` rule). With nothing behind a side it does not
 * move (the web damps a left drag by 5).
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, View, useWindowDimensions } from 'react-native';

import { useReduceMotion } from './reduceMotion';

// cheer.ts's own timings.
const FINISH_LIFT_MS = 120;
const FINISH_MS = FINISH_LIFT_MS + 320;
const FINISH_FADE_MS = 300;
const LEAVE_MS = 220;
const ARRIVE_MS = 280;
const LEAVE_HOLD_MS = LEAVE_MS;
/** The phone's own: how long a move may keep the screen frozen before it is given up on. */
const GIVE_UP_MS = 3000;

// CSS's named curves, which WAAPI's `easing` strings meant.
const LEAVE_EASE = Easing.bezier(0.4, 0, 0.2, 1);
const ARRIVE_EASE = Easing.bezier(0.22, 1, 0.36, 1);
const EASE_IN = Easing.bezier(0.42, 0, 1, 1);
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1);

// `Swipeable`'s flick, and a quarter of the screen for a slow drag.
const FLICK_SPEED = 0.5;
const FLICK_DISTANCE = 32;
const DRAG_SHARE = 0.25;

type Key = 'tx' | 'ty' | 'sx' | 'sy' | 'rot' | 'op';
type Shape = Record<Key, number>;
type Values = Record<Key, Animated.Value>;

const REST: Shape = { tx: 0, ty: 0, sx: 1, sy: 1, rot: 0, op: 1 };
/** Where the next card comes in from: 16px right at .65 when a preview was promoted (`arrive()`). */
const PROMOTED: Partial<Shape> = { tx: 16, op: 0.65 };
/** A drag left with no next card is damped by 5, as `useFocusSwipe` does. */
const DAMP = 5;

/** Where a released drag goes: `next` (left), `previous` (right), or back (null). */
export function swipeTo(dx: number, vx: number, width: number, hasPrevious: boolean, hasNext = true): 'next' | 'previous' | null {
  const far = Math.abs(dx) > width * DRAG_SHARE;
  const flick = Math.abs(vx) > FLICK_SPEED && Math.abs(dx) > FLICK_DISTANCE && Math.sign(vx) === Math.sign(dx);

  if (!far && !flick) return null;
  if (dx < 0) return hasNext ? 'next' : null;

  return hasPrevious ? 'previous' : null;
}

const values = (shape: Shape): Values =>
  Object.fromEntries(Object.entries(shape).map(([key, value]) => [key, new Animated.Value(value)])) as Values;

const set = (target: Values, shape: Shape): void => (Object.keys(shape) as Key[]).forEach((key) => target[key].setValue(shape[key]));

// ⚠️ THE JS DRIVER THROUGHOUT — the drag is `setValue` from JS, and a value a
// native animation has touched cannot be driven from JS again (`Swipeable`).
const to = (target: Values, shape: Partial<Shape>, duration: number, easing: (t: number) => number, delay = 0): Animated.CompositeAnimation =>
  Animated.parallel((Object.keys(shape) as Key[]).map((key) =>
    Animated.timing(target[key], { toValue: shape[key] as number, duration, easing, delay, useNativeDriver: false })
  ));

const styleOf = (shape: Values) => ({
  opacity: shape.op,
  transform: [
    { translateX: shape.tx }, { translateY: shape.ty }, { scaleX: shape.sx }, { scaleY: shape.sy },
    { rotate: shape.rot.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '1deg'] }) },
  ],
});

/** The peeking next card's opacity: quiet at rest, clear as the finger brings it in. */
const PEEK_REST = 0.45;
const PEEK_DRAGGED = 0.7;

const FILL = { position: 'absolute' as const, top: 0, right: 0, bottom: 0, left: 0 };

export interface DeckGesture {
  /** The empty plate is on screen — it arrives as a whole, having no card. */
  empty: boolean;
  /** A card is shown, not immersed, and nothing is in flight. */
  enabled: boolean;
  hasPrevious: boolean;
  /** Another card exists behind this one (`more`) — the web's `onNext: more ? … : undefined`. */
  hasNext: boolean;
  /** `focus_previous` — the screen-reader action's name for the swipe right. */
  previousLabel: string;
  /** `focus_next` — the screen-reader action's name for the swipe left, now the arrows are gone. */
  nextLabel: string;
  /** The controller's current screen — a new reference is the re-read the next card waits for. */
  screen: unknown;
  /** Resolves `true` once the move landed, `false` when it was refused. */
  onNext(): Promise<boolean>;
  onPrevious(): Promise<boolean>;
}

/** `slot` is how far the peeking card travels to land where the card was: the deck's width less its peek. */
export function useFocusDeck(slot?: number) {
  const quiet = useReduceMotion();
  const { width } = useWindowDimensions();
  const travel = Math.max(slot ?? width, 16);
  const card = useRef(values(REST)).current;
  const preview = useRef(new Animated.Value(0)).current;
  const from = useRef<Partial<Shape>>(PROMOTED);
  const [frozen, setFrozen] = useState(false);
  const last = useRef<React.ReactNode>(null);
  const arriving = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const running = useRef<Animated.CompositeAnimation | null>(null);
  const latest = useRef<DeckGesture & { quiet: boolean; width: number; travel: number }>(null!);
  /**
   * The move in flight, or null. `screen` is the one on screen when it froze;
   * the next card is let through only once the hold is over (`held`), the move
   * landed (`ok`) AND a different screen has arrived — the re-read, not the
   * write, is what the next card is drawn from.
   */
  const pending = useRef<{ screen: unknown; held: boolean; ok: boolean | null } | null>(null);

  const play = (animation: Animated.CompositeAnimation): void => {
    running.current?.stop();
    running.current = animation;
    animation.start();
  };

  const after = (ms: number, run: () => void): void => {
    const id = setTimeout(() => {
      timers.current = timers.current.filter((one) => one !== id);
      run();
    }, ms);

    timers.current.push(id);
  };

  const settled = (): void => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    pending.current = null;
  };

  useEffect(() => () => {
    settled();
    running.current?.stop();
  }, []);

  /** The next view is let through; it arrives before it is painted (below). */
  const land = (): void => {
    settled();
    arriving.current = true;
    setFrozen(false);
  };

  /** `restore()`: the move never landed — the card back, at once, no animation. */
  const restore = (): void => {
    settled();
    running.current?.stop();
    set(card, REST);
    preview.setValue(0);
    setFrozen(false);
  };

  const check = (): void => {
    const now = pending.current;

    if (!now || !now.held || now.ok === null) return;
    if (!now.ok) restore();
    else if (latest.current.screen !== now.screen) land();
  };

  // Every render may be the one the re-read landed in.
  useEffect(check);

  // ⚠️ A LAYOUT EFFECT, AS ON THE WEB — the arrival's first keyframe has to be
  // set before the new card is ever drawn at rest. The peek starts over too.
  useLayoutEffect(() => {
    if (frozen || !arriving.current) return;

    arriving.current = false;
    set(card, { ...REST, ...from.current });
    preview.setValue(0);
    play(to(card, { tx: 0, op: 1 }, ARRIVE_MS, ARRIVE_EASE));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frozen]);

  /**
   * Hold the view for `ms`, then wait for the re-read. ⚠️ NEVER FOR EVER: a
   * write that never settles, or a re-read that never differs, would leave the
   * whole screen frozen under `pointerEvents: 'none'` — so after `GIVE_UP_MS`
   * a landed move lets through whatever is there, and an unsettled one restores.
   */
  const freeze = (ms: number, ok: boolean | null): { ok: boolean | null } => {
    const mine = { screen: latest.current.screen, held: false, ok };

    pending.current = mine;
    setFrozen(true);
    after(ms, () => {
      if (pending.current) pending.current.held = true;
      check();
    });
    after(GIVE_UP_MS, () => (pending.current?.ok ? land() : restore()));

    return mine;
  };

  /** `finish()`: Done's write landed. Filed up and right behind the deck, or — the last one — faded. */
  const finish = (more: boolean): void => {
    if (quiet || pending.current) return;

    if (more) {
      from.current = PROMOTED;
      play(Animated.sequence([
        to(card, { ty: -6, sx: 1.01, sy: 1.01 }, FINISH_LIFT_MS, EASE_OUT),
        to(card, { tx: 64, ty: -150, sx: 1, sy: 1, rot: 2, op: 0 }, FINISH_MS - FINISH_LIFT_MS, EASE_IN),
      ]));
      freeze(FINISH_MS, true);

      return;
    }

    from.current = { tx: 0, op: 0 };
    play(to(card, { op: 0 }, FINISH_FADE_MS, EASE_OUT));
    freeze(FINISH_FADE_MS, true);
  };

  /**
   * `leave()`: the card goes off the side it was sent — left for next, where
   * the peeking card settles in its slot; right for previous — and `act` runs
   * alongside, as the web's visit does; the next card arrives once both are
   * over, or this one comes back. A second call while one is in flight (a
   * double tap) is dropped.
   */
  const leave = (kind: 'next' | 'previous', act: () => Promise<boolean>): void => {
    if (pending.current) return;

    if (quiet) {
      set(card, REST);
      void act();

      return;
    }

    from.current = kind === 'previous' ? { tx: -width, op: 0 } : latest.current.hasNext ? PROMOTED : { tx: width, op: 0 };
    play(Animated.parallel([
      to(card, { tx: kind === 'next' ? -width : width, op: 0 }, LEAVE_MS, LEAVE_EASE),
      ...(kind === 'next' ? [Animated.timing(preview, { toValue: -travel, duration: LEAVE_MS, easing: LEAVE_EASE, useNativeDriver: false })] : []),
    ]));
    const mine = freeze(LEAVE_HOLD_MS, null);

    void act().catch(() => false).then((ok) => {
      // A move given up on (or superseded) is not this one to settle.
      if (pending.current !== mine) return;
      mine.ok = ok;
      check();
    });
  };

  const release = (dx: number, vx: number): void => {
    const now = latest.current;
    const where = now.enabled ? swipeTo(dx, vx, now.width, now.hasPrevious, now.hasNext) : null;

    if (where === 'next') return leave('next', now.onNext);
    if (where === 'previous') return leave('previous', now.onPrevious);

    // ⚠️ THE SPRING ALONE, NOT `play()` — stopping `running` would leave an
    // arrival that was still settling half-drawn.
    if (now.quiet) {
      card.tx.setValue(0);
      preview.setValue(0);
    } else {
      Animated.spring(card.tx, { toValue: 0, useNativeDriver: false, bounciness: 0, speed: 20 }).start();
      Animated.spring(preview, { toValue: 0, useNativeDriver: false, bounciness: 0, speed: 20 }).start();
    }
  };

  /** The card's own "previous" action — the swipe right for a screen reader. */
  const previous = (): void => {
    const now = latest.current;

    if (now.enabled && now.hasPrevious) leave('previous', now.onPrevious);
  };

  /** The card's own "next" action — the swipe left for a screen reader. */
  const next = (): void => {
    const now = latest.current;

    if (now.enabled && now.hasNext) leave('next', now.onNext);
  };

  const releasing = useRef(release);
  releasing.current = release;
  const previousing = useRef(previous);
  previousing.current = previous;
  const nexting = useRef(next);
  nexting.current = next;

  // ⚠️ CLAIMED IN THE CAPTURE PHASE TOO: the card's body is a vertical ScrollView, which would
  // otherwise be asked first. Only a clearly horizontal drag is claimed, so it still scrolls and taps.
  const horizontal = (_event: unknown, gesture: { dx: number; dy: number }): boolean =>
    latest.current.enabled && Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5;

  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: horizontal,
    onMoveShouldSetPanResponderCapture: horizontal,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    // A side with nothing behind it does not move, as in `Swipeable`; the peek keeps pace, reaching its slot as the card reaches the edge.
    onPanResponderMove: (_event, gesture) => {
      const now = latest.current;
      const dx = gesture.dx > 0 ? (now.hasPrevious ? gesture.dx : 0) : now.hasNext ? gesture.dx : gesture.dx / DAMP;

      card.tx.setValue(dx);
      preview.setValue(dx < 0 && now.hasNext ? dx * (now.travel / now.width) : 0);
    },
    onPanResponderRelease: (_event, gesture) => releasing.current(gesture.dx, gesture.vx),
    // A cancelled flick was never let go — only a drag past the line counts.
    onPanResponderTerminate: (_event, gesture) => releasing.current(gesture.dx, 0),
  })).current;

  /** `FocusView`'s `deckPiece`. */
  const piece = (which: 'card' | 'title' | 'preview', node: React.ReactElement): React.ReactNode => {
    // The next card peeking at the right edge: quiet at rest, clear once the finger brings it in,
    // and a place to start a swipe from as well.
    if (which === 'preview') {
      return (
        <Animated.View pointerEvents="box-none" {...pan.panHandlers} style={[FILL, {
          opacity: preview.interpolate({ inputRange: [-travel, -8, 0], outputRange: [1, PEEK_DRAGGED, PEEK_REST], extrapolate: 'clamp' }),
          transform: [{ translateX: preview }],
        }]}>{node}</Animated.View>
      );
    }

    if (which === 'card') return <Animated.View style={styleOf(card)} {...pan.panHandlers}>{node}</Animated.View>;

    // ⚠️ THE SWIPE RIGHT FOR A SCREEN READER, ON THE HEADING: an accessible
    // wrapper is one focusable element (its text is its label), which the card
    // itself cannot be without swallowing its own buttons.
    if (which === 'title') {
      return (
        <View
          accessible
          accessibilityRole="header"
          accessibilityActions={[
            ...(latest.current?.hasPrevious ? [{ name: 'previous', label: latest.current.previousLabel }] : []),
            ...(latest.current?.hasNext ? [{ name: 'next', label: latest.current.nextLabel }] : []),
          ]}
          onAccessibilityAction={(event) => {
            const name = event.nativeEvent.actionName;

            if (name === 'previous') previousing.current();
            else if (name === 'next') nexting.current();
          }}
          testID="focus-title-actions"
        >
          {node}
        </View>
      );
    }

    return node;
  };

  /** The screen's view, held still while a card leaves; the empty plate arrives as a whole. */
  const hold = (view: React.ReactNode, gesture: DeckGesture): React.ReactElement => {
    latest.current = { ...gesture, quiet, width, travel };

    if (!frozen) last.current = view;

    return (
      <Animated.View pointerEvents={frozen ? 'none' : 'auto'} style={!frozen && gesture.empty ? styleOf(card) : undefined}>
        {frozen ? last.current : view}
      </Animated.View>
    );
  };

  return { piece, hold, finish, leave, frozen };
}
