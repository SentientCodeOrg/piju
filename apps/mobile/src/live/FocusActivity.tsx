/**
 * Focus's Live Activity (D21): the lock screen and the Dynamic Island.
 *
 * The task's title shows on the lock screen and the expanded island, one line,
 * tail-truncated (owner, 2026-09-23, reversing D21's "never the title"); the
 * compact and minimal island stay icon + countdown. Pushes still carry ids only.
 *
 * ⚠️ THE `'widget'` FUNCTION IS STRINGIFIED at build time and evaluated in the
 * widget extension's own JS context: it can reference nothing declared outside
 * it (no imports' values beyond `@expo/ui/swift-ui` components and modifiers,
 * no constants, no labels). Everything it shows comes through props, and the
 * accent is written inline for that reason (`--accent`, `#667eea`).
 *
 * ⚠️ BOTH PHASES RIDE IN THE PROPS, because a locked phone suspends the app and
 * no app JS runs at the break. The activity is started with `staleDate =
 * focusEnds`, so the system itself flips `environment.isStale` and the view
 * redraws with the break word and the break's countdown. The system marks it
 * stale lazily (seen ~90s late on the simulator), so the view also checks the
 * clock whenever it renders.
 * Times are epoch ms (the props cross as JSON); the system draws the countdown,
 * so nothing updates it within a phase. After `breakEnds` it reads 0:00 until
 * the app next runs and ends it — the banner carries the news.
 */
import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  font, foregroundStyle, frame, lineLimit, monospacedDigit, multilineTextAlignment, padding, truncationMode,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

export type FocusActivityProps = {
  /** The run's task title — lock screen and expanded island only. */
  title: string;
  /** The phase words, already translated (`focusTimerFocusPhase` / `focusTimerBreakPhase`). */
  focusWord: string;
  breakWord: string;
  /** The run's start, the focus end (= the break start) and the break end, epoch ms. */
  start: number;
  focusEnds: number;
  breakEnds: number;
};

const FocusActivity = (props: FocusActivityProps, environment: LiveActivityEnvironment) => {
  'widget';
  const accent = environment.isLuminanceReduced ? '#FFFFFF' : '#667eea';
  // Stale = the system passed the staleDate (`focusEnds`) with no JS running; the
  // clock covers any render after it (a JS update at the break, a lazy stale
  // mark). A run with no break stays on the focus word.
  const onBreak = props.breakEnds > props.focusEnds && (environment.isStale === true || Date.now() >= props.focusEnds);
  const phase = onBreak ? props.breakWord : props.focusWord;
  const interval = onBreak
    ? { lower: new Date(props.focusEnds), upper: new Date(props.breakEnds) }
    : { lower: new Date(props.start), upper: new Date(props.focusEnds) };
  const symbol = 'timer';

  return {
    banner: (
      <HStack spacing={0} modifiers={[padding({ all: 16 })]}>
        <VStack alignment="leading" spacing={2}>
          <HStack spacing={0}>
            <Image systemName={symbol} color={accent} />
            <Text modifiers={[font({ textStyle: 'headline', weight: 'semibold' }), foregroundStyle(accent)]}>{phase}</Text>
          </HStack>
          <Text modifiers={[font({ textStyle: 'subheadline' }), lineLimit(1), truncationMode('tail')]}>{props.title}</Text>
        </VStack>
        <Spacer />
        <Text
          timerInterval={interval}
          countsDown
          modifiers={[font({ textStyle: 'largeTitle', weight: 'bold', design: 'rounded' }), monospacedDigit(), multilineTextAlignment('trailing')]}
        />
      </HStack>
    ),
    compactLeading: <Image systemName={symbol} color={accent} />,
    compactTrailing: (
      <Text
        timerInterval={interval}
        countsDown
        modifiers={[monospacedDigit(), foregroundStyle(accent), multilineTextAlignment('trailing'), frame({ maxWidth: 64 })]}
      />
    ),
    minimal: <Image systemName={symbol} color={accent} />,
    expandedLeading: (
      <HStack spacing={0} modifiers={[padding({ leading: 8 })]}>
        <Image systemName={symbol} color={accent} />
        <Text modifiers={[font({ textStyle: 'headline', weight: 'semibold' }), foregroundStyle(accent)]}>{phase}</Text>
      </HStack>
    ),
    expandedTrailing: (
      <VStack spacing={0} modifiers={[padding({ trailing: 8 })]}>
        <Text
          timerInterval={interval}
          countsDown
          modifiers={[font({ textStyle: 'title', weight: 'bold', design: 'rounded' }), monospacedDigit(), multilineTextAlignment('trailing'), frame({ maxWidth: 136 })]}
        />
      </VStack>
    ),
    expandedBottom: (
      <Text modifiers={[font({ textStyle: 'subheadline' }), lineLimit(1), truncationMode('tail'), padding({ horizontal: 8 })]}>{props.title}</Text>
    ),
  };
};

export default createLiveActivity('Focus', FocusActivity);
