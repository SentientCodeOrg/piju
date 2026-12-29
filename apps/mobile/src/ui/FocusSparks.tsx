/**
 * A finished step's sparks and its one rising word — `web/cheer/cheer.ts`'s
 * `step()` (STEP_FLIGHT, `flight()`, `praise()`, `say()`), drawn with
 * `Animated` in a layer over the Focus screen. Its numbers are that file's.
 *
 * ⚠️ FROM THE FINGER, NOT THE TICK. The web measures the step's own box; a
 * native host cannot reach into `StepList` (Tier A) for it, so the burst comes
 * off where the press landed on the row — on a phone, that is the tick's row.
 *
 * ⚠️ REDUCE MOTION KEEPS THE WORD, STILL, AND DROPS THE SPARKS — `say()`'s
 * rule: less movement was asked for, not less acknowledgement.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Text, View } from 'react-native';

import { colour, font, textFactor } from './theme';
import { useReduceMotion } from './reduceMotion';

/** `STEP_FLIGHT`. */
const FLIGHT = { count: 7, spread: 1.5, reach: 46, drop: 26, ms: 620, spin: 240 };
const WORD_NUDGE = 34;
const WORD_MS = 1100;
const STILL_MS = 1200;
const TONES = ['accent', 'forest', 'gold', 'brick'] as const;

export interface Piece { dx: number; dy: number; drop: number; spin: number; ms: number; delay: number; tone: typeof TONES[number]; round: boolean }

/** `flight()`: an even fan straight up, jittered inside each piece's own slice. */
export function flight(index: number, random: () => number): Piece {
  const slice = FLIGHT.spread / FLIGHT.count;
  const angle = -(Math.PI / 2) - FLIGHT.spread / 2 + slice * (index + random());
  const distance = FLIGHT.reach * (0.55 + random() * 0.45);

  return {
    dx: Math.cos(angle) * distance,
    dy: Math.sin(angle) * distance,
    drop: FLIGHT.drop * (0.6 + random() * 0.7),
    spin: (random() * 2 - 1) * FLIGHT.spin,
    ms: Math.round(FLIGHT.ms * (0.75 + random() * 0.25)),
    delay: Math.round(random() * 90),
    tone: TONES[index % TONES.length],
    round: index % 3 === 0,
  };
}

/** `praise()`: the word for the nth finished step of this visit. */
export function praise(n: number, list: readonly string[]): string {
  return list.length ? list[Math.abs(n) % list.length] : '';
}

interface Burst { id: number; x: number; y: number; word: string; still: boolean; pieces: Piece[] }

function Spark({ piece, x, y }: { piece: Piece; x: number; y: number }): React.ReactElement {
  const t = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    // `cubic-bezier(.15,.6,.4,1)` over the whole flight, keyframes at 0/.45/1.
    Animated.timing(t, { toValue: 1, duration: piece.ms, delay: piece.delay, easing: Easing.bezier(0.15, 0.6, 0.4, 1), useNativeDriver: true }).start();
  }, [piece, t]);

  const along = (mid: number, end: number) => t.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, mid, end] });

  return (
    <Animated.View
      style={{
        position: 'absolute', left: x - 4, top: y - 4, width: 8, height: 8,
        borderRadius: piece.round ? 4 : 2, backgroundColor: colour[piece.tone],
        opacity: t.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 1, 0] }),
        transform: [
          { translateX: along(piece.dx * 0.62, piece.dx) },
          { translateY: along(piece.dy, piece.dy + piece.drop) },
          { rotate: along(piece.spin * 0.5, piece.spin).interpolate({ inputRange: [0, 1], outputRange: ['0deg', '1deg'] }) },
        ],
      }}
    />
  );
}

function Word({ burst }: { burst: Burst }): React.ReactElement {
  const t = useRef(new Animated.Value(burst.still ? 1 : 0)).current;

  useEffect(() => {
    if (!burst.still) Animated.timing(t, { toValue: 1, duration: WORD_MS, easing: Easing.bezier(0, 0, 0.58, 1), useNativeDriver: true }).start();
  }, [burst.still, t]);

  // A 200-wide box centred on the point stands in for `translate(-50%, …)`.
  return (
    <Animated.View
      style={{
        position: 'absolute', left: burst.x + WORD_NUDGE - 100, top: burst.y - 4, width: 200, alignItems: 'center',
        opacity: burst.still ? 1 : t.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 0] }),
        transform: [{ translateY: burst.still ? -26 : t.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, -16, -34] }) }],
      }}
    >
      <Text style={{ fontFamily: font.display, fontSize: 13 * textFactor(), fontWeight: '600', color: colour.forest }}>{burst.word}</Text>
    </Animated.View>
  );
}

/** The layer to draw over the screen, and `fire` — call it once a step's close has landed. */
export function useFocusSparks(words: readonly string[]) {
  const quiet = useReduceMotion();
  const [bursts, setBursts] = useState<Burst[]>([]);
  const said = useRef(0);
  const next = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const fire = (at: { x: number; y: number }): void => {
    const id = next.current++;
    const pieces = quiet ? [] : Array.from({ length: FLIGHT.count }, (_, index) => flight(index, Math.random));
    const word = praise(said.current++, words);
    // `sweep()`'s own margin past the longest flight, and the word's.
    const gone = quiet ? STILL_MS : Math.max(WORD_MS + 300, ...pieces.map((piece) => piece.ms + piece.delay + 400));

    setBursts((was) => [...was, { id, x: at.x, y: at.y, word, still: quiet, pieces }]);
    timers.current.push(setTimeout(() => setBursts((was) => was.filter((one) => one.id !== id)), gone));
  };

  const layer = (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
      {bursts.map((burst) => (
        <React.Fragment key={burst.id}>
          {burst.pieces.map((piece, index) => <Spark key={index} piece={piece} x={burst.x} y={burst.y} />)}
          {burst.word ? <Word burst={burst} /> : null}
        </React.Fragment>
      ))}
    </View>
  );

  return { layer, fire };
}
