// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Every value an animation or a `setValue` wrote, in order — the effect sequence. */
const host = vi.hoisted(() => ({ pan: null as any, quiet: false, log: [] as string[], title: null as any }));

vi.mock('react-native', async () => {
  class Value {
    v: number;
    constructor(v: number) { this.v = v; }
    setValue(v: number): void { this.v = v; }
    interpolate(): this { return this; }
  }
  const run = (steps: { start(): void }[]) => ({ start: () => steps.forEach((step) => step.start()), stop: () => { host.log.push('stop'); } });

  return {
    ...await import('@piju/ui'),
    Animated: {
      Value,
      View: ({ children, pointerEvents }: { children: React.ReactNode; pointerEvents?: string }) => <div data-pe={pointerEvents}>{children}</div>,
      timing: (value: Value, config: { toValue: number; duration: number }) => ({
        start: () => { host.log.push(`${config.duration}:${config.toValue}`); value.v = config.toValue; }, stop: () => undefined,
      }),
      spring: (value: Value, config: { toValue: number }) => ({ start: () => { host.log.push('spring'); value.v = config.toValue; }, stop: () => undefined }),
      parallel: run,
      sequence: run,
    },
    Easing: { bezier: () => (t: number) => t },
    // The heading's wrapper, with its accessibility props kept for the test to read.
    View: (props: { children: React.ReactNode; testID?: string }) => {
      if (props.testID === 'focus-title-actions') host.title = props;

      return <div>{props.children}</div>;
    },
    PanResponder: { create: (config: unknown) => { host.pan = config; return { panHandlers: {} }; } },
    useWindowDimensions: () => ({ width: 400, height: 800 }),
  };
});
vi.mock('../reduceMotion', () => ({ useReduceMotion: () => host.quiet }));

import { swipeTo, useFocusDeck, type DeckGesture } from '../FocusDeck';

let deck: ReturnType<typeof useFocusDeck>;

function Harness({ title, gesture, screen = title }: { title: string; gesture: DeckGesture; screen?: unknown }): React.ReactElement {
  deck = useFocusDeck();

  return deck.hold(<p data-testid="title">{title}</p>, { ...gesture, screen });
}

const gesture = (over: Partial<DeckGesture> = {}): DeckGesture => ({
  empty: false, enabled: true, hasPrevious: true, hasNext: true, previousLabel: 'Previous task', nextLabel: 'Next task', screen: null,
  onNext: vi.fn(async () => true), onPrevious: vi.fn(async () => true), ...over,
});

beforeEach(() => {
  vi.useFakeTimers();
  host.quiet = false;
  host.log.length = 0;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('decides a release: far or flicked, left is next, right is previous only with one', () => {
  expect(swipeTo(-120, 0, 400, true)).toBe('next');
  expect(swipeTo(120, 0, 400, true)).toBe('previous');
  expect(swipeTo(120, 0, 400, false)).toBeNull();
  expect(swipeTo(-60, 0, 400, true)).toBeNull();
  expect(swipeTo(-40, -0.8, 400, true)).toBe('next');
  // A drag left let go moving right is a change of mind.
  expect(swipeTo(-40, 0.8, 400, true)).toBeNull();
});

it('finish holds the done card while it is filed, then the next one arrives from the promoted peek', () => {
  const g = gesture();
  const { rerender } = render(<Harness title="Done one" gesture={g} />);

  act(() => deck.finish(true));
  // The next task lands mid-animation; the done card is still the one drawn.
  rerender(<Harness title="Next one" gesture={g} />);
  expect(screen.getByTestId('title').textContent).toBe('Done one');
  // Lift 120 → travel 320 to opacity 0.
  expect(host.log).toContain('120:-6');
  expect(host.log).toContain('320:0');

  host.log.length = 0;
  act(() => { vi.advanceTimersByTime(440); });

  expect(screen.getByTestId('title').textContent).toBe('Next one');
  // Arrive: 280ms back to rest from the promoted shape (16px right at .65).
  expect(host.log.filter((line) => line !== 'stop')).toEqual(['280:0', '280:1']);
});

it('the last card fades rather than travels', () => {
  render(<Harness title="Last" gesture={gesture({ empty: false })} />);

  act(() => deck.finish(false));

  expect(host.log.filter((line) => line !== 'stop')).toEqual(['300:0']);
});

it('a swipe past the line leaves, runs next, and a refused one gets the card back', async () => {
  const refused = gesture({ onNext: vi.fn(async () => false) });
  const { rerender } = render(<Harness title="Shown" gesture={refused} />);

  expect(host.pan.onMoveShouldSetPanResponder({}, { dx: 30, dy: 2 })).toBe(true);
  // Vertical stays the ScrollView's.
  expect(host.pan.onMoveShouldSetPanResponder({}, { dx: 10, dy: 30 })).toBe(false);

  act(() => host.pan.onPanResponderRelease({}, { dx: -200, vx: -1 }));
  expect(refused.onNext).toHaveBeenCalledOnce();
  // The card goes a width left (and out), the peeking card settles in its slot, all over 220.
  expect(host.log).toEqual(['220:-400', '220:0', '220:-400']);
  rerender(<Harness title="Shown" gesture={refused} />);
  expect(screen.getByTestId('title').parentElement?.dataset.pe).toBe('none');

  await act(async () => { vi.advanceTimersByTime(220); await Promise.resolve(); });

  // Restored: no arrival played, the card drawn and pressable again.
  expect(host.log).not.toContain('280:1');
  expect(screen.getByTestId('title').parentElement?.dataset.pe).toBe('auto');
});

it('a short swipe snaps back; a swipe right with nothing skipped does nothing', () => {
  const g = gesture({ hasPrevious: false });

  render(<Harness title="Shown" gesture={g} />);

  act(() => host.pan.onPanResponderRelease({}, { dx: -50, vx: 0 }));
  act(() => host.pan.onPanResponderRelease({}, { dx: 200, vx: 1 }));

  expect(g.onNext).not.toHaveBeenCalled();
  expect(g.onPrevious).not.toHaveBeenCalled();
  // The card and the peeking card each spring home.
  expect(host.log).toEqual(['spring', 'spring', 'spring', 'spring']);
});

it('with nothing behind it a swipe left does not go, and the drag is damped; a previous arrives from a width left', () => {
  const g = gesture({ hasNext: false });

  render(<Harness title="Shown" gesture={g} />);

  act(() => host.pan.onPanResponderRelease({}, { dx: -300, vx: -1 }));
  expect(g.onNext).not.toHaveBeenCalled();
  expect(swipeTo(-300, -1, 400, true, false)).toBeNull();

  host.log.length = 0;
  const back = gesture();

  render(<Harness title="Shown" gesture={back} />);
  act(() => host.pan.onPanResponderRelease({}, { dx: 200, vx: 1 }));
  expect(host.log).toEqual(['220:400', '220:0']);
});

it('Reduce Motion: no finish animation, and a swipe acts at once', () => {
  host.quiet = true;
  const g = gesture();

  render(<Harness title="Shown" gesture={g} />);

  act(() => deck.finish(true));
  act(() => host.pan.onPanResponderRelease({}, { dx: 200, vx: 1 }));

  expect(host.log).toEqual([]);
  expect(g.onPrevious).toHaveBeenCalledOnce();
});

it('the next card waits for the re-read, not the hold — and gives up waiting after 3s', () => {
  const g = gesture();
  const { rerender } = render(<Harness title="Done one" gesture={g} />);

  act(() => deck.finish(true));
  act(() => { vi.advanceTimersByTime(440); });
  // Hold over, but the same screen: still the done card, still frozen.
  expect(deck.frozen).toBe(true);

  rerender(<Harness title="Next one" gesture={g} />);
  expect(deck.frozen).toBe(false);
  expect(screen.getByTestId('title').textContent).toBe('Next one');

  // A re-read that never differs: let through after the give-up.
  act(() => deck.finish(true));
  act(() => { vi.advanceTimersByTime(2999); });
  expect(deck.frozen).toBe(true);
  act(() => { vi.advanceTimersByTime(1); });
  expect(deck.frozen).toBe(false);
});

it('a move that never settles restores the card after 3s, and a second tap meanwhile is dropped', async () => {
  const never = vi.fn(() => new Promise<boolean>(() => undefined));
  const g = gesture({ onNext: never });

  render(<Harness title="Shown" gesture={g} />);

  act(() => host.pan.onPanResponderRelease({}, { dx: -200, vx: -1 }));
  act(() => deck.leave('next', never));
  expect(never).toHaveBeenCalledOnce();

  await act(async () => { vi.advanceTimersByTime(3000); });
  expect(deck.frozen).toBe(false);
  expect(screen.getByTestId('title').parentElement?.dataset.pe).toBe('auto');
});

it('a snap-back leaves an arrival that is still settling alone', () => {
  const g = gesture();
  const { rerender } = render(<Harness title="Done one" gesture={g} />);

  act(() => deck.finish(true));
  act(() => { vi.advanceTimersByTime(440); });
  rerender(<Harness title="Next one" gesture={g} />);

  host.log.length = 0;
  act(() => host.pan.onPanResponderRelease({}, { dx: -20, vx: 0 }));

  expect(host.log).toEqual(['spring', 'spring']);
});

it('the heading carries "previous" for a screen reader, labelled, only when there is one', () => {
  function Titled({ gesture: g }: { gesture: DeckGesture }): React.ReactElement {
    deck = useFocusDeck();

    return deck.hold(<>{deck.piece('title', <h1>Task</h1>)}</>, g);
  }

  const g = gesture({ hasNext: false });
  const { rerender } = render(<Titled gesture={g} />);

  // Rendered again so the piece reads the gesture `hold` stored.
  rerender(<Titled gesture={g} />);
  expect(host.title.accessible).toBe(true);
  expect(host.title.accessibilityActions).toEqual([{ name: 'previous', label: 'Previous task' }]);

  act(() => host.title.onAccessibilityAction({ nativeEvent: { actionName: 'previous' } }));
  expect(g.onPrevious).toHaveBeenCalledOnce();

  const none = gesture({ hasPrevious: false, hasNext: false });

  act(() => { vi.advanceTimersByTime(3000); });
  rerender(<Titled gesture={none} />);
  rerender(<Titled gesture={none} />);
  expect(host.title.accessibilityActions).toEqual([]);
});

it('the heading carries "next" for a screen reader, labelled, only when there is one, and it leaves', () => {
  function Titled({ gesture: g }: { gesture: DeckGesture }): React.ReactElement {
    deck = useFocusDeck();

    return deck.hold(<>{deck.piece('title', <h1>Task</h1>)}</>, g);
  }

  const g = gesture({ hasPrevious: false });
  const { rerender } = render(<Titled gesture={g} />);

  rerender(<Titled gesture={g} />);
  expect(host.title.accessibilityActions).toEqual([{ name: 'next', label: 'Next task' }]);

  act(() => host.title.onAccessibilityAction({ nativeEvent: { actionName: 'next' } }));
  act(() => { vi.advanceTimersByTime(3000); });
  expect(g.onNext).toHaveBeenCalledOnce();

  const none = gesture({ hasPrevious: false, hasNext: false });

  rerender(<Titled gesture={none} />);
  rerender(<Titled gesture={none} />);
  expect(host.title.accessibilityActions).toEqual([]);
});
