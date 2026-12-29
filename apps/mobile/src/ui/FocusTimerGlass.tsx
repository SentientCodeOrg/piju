/**
 * Focus's one SwiftUI moment (D14): Start morphs into the running clock + Stop.
 *
 * ⚠️ iOS 26 LIQUID GLASS ONLY. `FocusScreen` hands this to `FocusView`'s
 * `startSlot` only when `useMaterial()` says glass — the footer's Start slot,
 * kept mounted from idle to running so the morph has one view to melt; everywhere
 * else FocusView's own footer Start draws.
 *
 * ⚠️ THE MORPH IS THE SHARED `glassEffectId`: Start and the clock pill carry the
 * SAME id in one `Namespace`, so SwiftUI melts one into the other when
 * `running` flips; Stop has its own id and splits out of the same glass. The
 * `animation` modifier keyed on that flip is what makes it animate at all.
 */

import React, { useId, useState } from 'react';
import { View } from 'react-native';
import { Button, GlassEffectContainer, HStack, Host, Namespace, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityAddTraits, accessibilityElement, accessibilityLabel, animation, Animation, buttonStyle,
  fixedSize, font, frame, foregroundStyle, glassEffect, glassEffectId, kerning, monospacedDigit, padding, textCase,
} from '@expo/ui/swift-ui/modifiers';
import { useTokens } from '@piju/ui/tokens';

import { activeScheme, colour } from './theme';
import { useReduceMotion } from './reduceMotion';

const TIMER = 'focus-timer';
const STOP = 'focus-stop';

export function FocusTimerGlass({ running, immersed, startLabel, stopLabel, onStart, onStop }: {
  running: { clock: string; phase: string } | null;
  immersed: boolean;
  startLabel: string;
  stopLabel: string;
  onStart: () => void;
  onStop: () => void;
}): React.ReactElement {
  const ns = useId();
  // ⚠️ THE HOST KEEPS THE WIDTH IT FIRST LAID OUT AT: a focus phase widens the
  // card (no peek), and the clock stayed the idle card's width. The width is
  // read here and handed to SwiftUI as a frame, so the glass follows it.
  const [width, setWidth] = useState<number | null>(null);
  const tokens = useTokens();
  const display = tokens['font-display'];
  const sans = tokens['font-sans'];
  const reduceMotion = useReduceMotion();
  // Reduce Motion: no spring at all, rather than a shorter one — the morph
  // itself (not just its speed) is the motion the setting asks to skip.
  const timerAnimation = reduceMotion ? Animation.linear({ duration: 0 }) : Animation.spring({ duration: 0.45 });
  // ⚠️ THE CLOCK'S PILL IS TINTED WITH THE ACCENT WASH (owner, 2026-09-23):
  // untinted regular glass on the pale page read as a grey blob, not a clock.
  const pill = (interactive: boolean, tint?: string, wide = false) => [
    padding({ horizontal: 16, vertical: wide ? 14 : 10 }),
    // Not .infinity: the bridge sends JSON, which has no Infinity.
    ...(wide ? [frame({ maxWidth: 10000 })] : []),
    glassEffect({ glass: { variant: 'regular', interactive, tint }, shape: 'capsule' }),
  ];
  const button = [buttonStyle('plain'), foregroundStyle(colour.ink), ...pill(true)];

  return (
    // ⚠️ STRETCHED, NOT CONTENT-SIZED: a width that jumped to the new state
    // first would clip the morph mid-flight. The trailing Spacer keeps it leading.
    <View style={{ alignSelf: 'stretch' }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
    <Host matchContents={{ vertical: true }} colorScheme={activeScheme()} style={{ alignSelf: 'stretch' }}>
      <Namespace id={ns}>
        <GlassEffectContainer
          spacing={12}
          // Two keys: the Start/Stop morph on the idle/running flip, and a
          // second one on `immersed` so the clock's own size step (26→56,
          // Focus phase only) animates too instead of snapping.
          modifiers={[...(width === null ? [] : [frame({ width })]), animation(timerAnimation, running !== null), animation(timerAnimation, immersed)]}
        >
          {running === null ? (
            // The card's one big act: a full-width bar, as the clock it melts into.
            <Button label={startLabel} systemImage="play.fill" onPress={onStart}
              modifiers={[buttonStyle('plain'), foregroundStyle(colour.ink), font({ family: sans, size: 17, weight: 'semibold' }), ...pill(true, undefined, true), glassEffectId(TIMER, ns)]} />
          ) : (
            // ⚠️ TWO ROWS (owner, 2026-09-23): the clock takes the whole width, and
            // the phase word and Stop sit under it. On one row the three fought
            // for room — the clock wrapped, then "FOCUS", then "St / op".
            <VStack spacing={12} alignment="leading">
              {/* ⚠️ ONE VOICEOVER ELEMENT, "Focus, 24:59" — the bare clock would read with no context. */}
              <HStack spacing={0}
                modifiers={[
                  ...pill(false, colour.accentTint, true), glassEffectId(TIMER, ns),
                  accessibilityElement('ignore'), accessibilityLabel(`${running.phase}, ${running.clock}`),
                  accessibilityAddTraits(['updatesFrequently']),
                ]}
              >
                {/* ⚠️ FIXED SIZE: at 56pt "24:57" once wrapped to "24:5 / 7". */}
                <Text modifiers={[font({ family: display, size: immersed ? 56 : 26 }), monospacedDigit(), foregroundStyle(colour.accent), fixedSize()]}>
                  {running.clock}
                </Text>
              </HStack>
              <HStack spacing={12}>
                {/* Matches FocusView.tsx's `styles.phase` (web): uppercase, 0.48 letter-spacing. */}
                <Text
                  modifiers={[
                    font({ textStyle: 'caption', family: sans, size: 13 }), foregroundStyle(colour.muted),
                    textCase('uppercase'), kerning(0.48), fixedSize(),
                  ]}
                >
                  {running.phase}
                </Text>
                <Spacer />
                <Button label={stopLabel} onPress={onStop} modifiers={[...button, fixedSize(), glassEffectId(STOP, ns)]} />
              </HStack>
            </VStack>
          )}
        </GlassEffectContainer>
      </Namespace>
    </Host>
    </View>
  );
}
