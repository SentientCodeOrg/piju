/**
 * `FocusView` — one task, and nothing else. Exercised the way the container
 * actually drives it: props and callbacks in, no transport. `StepList` and
 * `DeferChoices` get their own files; this one proves the assembly — which
 * branch draws, the deck's lips, the meta row's two optional pieces, and
 * what `immersed` puts away.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { FocusStart } from '../../components/app/focus/FocusStart';
import { light } from '../../../../resources/js/tokens';
import {
  FocusView,
  type FocusDeferChoice,
  type FocusLabels,
  type FocusStep,
  type FocusTask,
  type FocusTimer,
  type FocusViewProps,
} from '../../components/app/FocusView';

/** jsdom normalises an inline `color` to `rgb(…)`, whatever hex string set it. */
function rgb(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function task(overrides: Partial<FocusTask> = {}): FocusTask {
  return {
    id: 42,
    title: 'Write the annual report',
    space: 'Marketing',
    due: { label: 'Today', late: false },
    openHref: '/t/42',
    writes: {
      complete: '/items/42/complete',
      schedule: '/items/42/schedule',
      update: '/items/42/update',
      time: '/items/42/time',
    },
    ...overrides,
  };
}

function timer(overrides: Partial<FocusTimer> = {}): FocusTimer {
  return {
    minutes: 25,
    breakMinutes: 5,
    logTime: false,
    today: '2026-09-06',
    startLabel: 'Start 25 min',
    ...overrides,
  };
}

const LABELS: FocusLabels = {
  done: 'Done',
  notNow: 'Not now',
  notNowHint: 'Push it to:',
  another: 'Show me another',
  openInPage: 'Open in page',
  steps: 'Steps',
  descriptionMore: 'Read the rest',
  descriptionLess: 'Show less',
  wrapped: 'You have pressed past every task. Here is the first one again.',
  askedDone: 'That one is already done — here is another.',
  timerStop: 'Stop',
  timerFocusPhase: 'Focus',
  timerBreakPhase: 'Break',
  timerDone: 'Run finished.',
  timerBreakOver: 'Break is over.',
  timerNote: 'Focus run',
  timerLogFailed: 'Could not file the time.',
  failed: 'That did not go through.',
};

const DEFER_CHOICES: FocusDeferChoice[] = [
  { key: 'today', label: 'Later today', date: '2026-09-06' },
  { key: 'tomorrow', label: 'Tomorrow', date: '2026-09-07' },
  { key: 'next_week', label: 'Next week', date: '2026-09-13' },
];

const STEPS: FocusStep[] = [
  { id: 1, title: 'Pull last year’s figures', writes: { complete: '/items/1/complete', reopen: '/items/1/reopen' } },
];

function defaultProps(): FocusViewProps {
  return {
    task: task(),
    steps: [],
    wrapped: false,
    more: false,
    askedIsDone: false,
    deferChoices: DEFER_CHOICES,
    timer: timer(),
    empty: null,
    labels: LABELS,
    description: null,
    immersed: false,
    running: null,
    doneSteps: [],
    busySteps: [],
    busy: false,
    leaving: false,
    deferOpen: false,
    onDeferToggle: vi.fn(),
    icon,
    onDone: vi.fn(),
    onDefer: vi.fn(),
    onAnother: vi.fn(),
    onOpen: vi.fn(),
    onStep: vi.fn(),
    onStart: vi.fn(),
    onStop: vi.fn(),
  };
}

function draw(over: Partial<FocusViewProps> = {}) {
  return render(<FocusView {...defaultProps()} {...over} />);
}

describe('the empty state', () => {
  it('draws instead of the card, with the icon, title and hint', () => {
    draw({ task: null, empty: { title: 'Nothing to do', hint: 'Add something when you are ready.' } });

    expect(screen.getByTestId('focus-empty')).toBeTruthy();
    expect(screen.getByTestId('focus-empty-icon')).toBeTruthy();
    expect(screen.getByTestId('focus-empty-title').textContent).toBe('Nothing to do');
    expect(screen.getByTestId('focus-empty-hint').textContent).toBe('Add something when you are ready.');
    expect(screen.queryByTestId('focus-card')).toBeNull();
  });
});

describe('the two notes', () => {
  it('draws askedDone only when askedIsDone', () => {
    draw({ askedIsDone: false });
    expect(screen.queryByTestId('focus-asked-done')).toBeNull();

    draw({ askedIsDone: true });
    expect(screen.getByTestId('focus-asked-done').textContent).toBe(LABELS.askedDone);
  });

  it('draws wrapped only when wrapped', () => {
    draw({ wrapped: false });
    expect(screen.queryByTestId('focus-wrapped')).toBeNull();

    draw({ wrapped: true });
    expect(screen.getByTestId('focus-wrapped').textContent).toBe(LABELS.wrapped);
  });
});

describe('the deck', () => {
  it('shows the next card at the right only when more is true', () => {
    draw({ more: false });
    expect(screen.queryByTestId('focus-lip-1')).toBeNull();
    expect(screen.queryByTestId('focus-lip-2')).toBeNull();
    expect(screen.queryByTestId('focus-next-preview')).toBeNull();

    draw({ more: true });
    expect(screen.getByTestId('focus-next-preview')).toBeTruthy();
    expect(screen.queryByTestId('focus-lip-1')).toBeNull();
  });

  it('draws no lips while immersed, even when more is true', () => {
    draw({ more: true, immersed: true });

    expect(screen.queryByTestId('focus-lip-1')).toBeNull();
    expect(screen.queryByTestId('focus-lip-2')).toBeNull();
    expect(screen.queryByTestId('focus-next-preview')).toBeNull();
  });
});

describe('the meta row', () => {
  it('draws the space when given, and the due label', () => {
    draw({ task: task({ space: 'Marketing', due: { label: 'Today', late: false } }) });

    expect(screen.getByTestId('focus-meta-space').textContent).toBe('Marketing');
    expect(screen.getByTestId('focus-meta-due').textContent).toBe('Today');
    expect(screen.getByTestId('focus-meta-due').style.color).toBe(rgb(light.muted));
  });

  it('omits the space chip when the task has none', () => {
    draw({ task: task({ space: null }) });

    expect(screen.queryByTestId('focus-meta-space')).toBeNull();
  });

  it('tints the due label brick and bold when it is late', () => {
    draw({ task: task({ due: { label: 'Yesterday', late: true } }) });

    const due = screen.getByTestId('focus-meta-due');

    expect(due.style.color).toBe(rgb(light.brick));
    expect(due.style.fontWeight).toBe('600');
  });
});

describe('the title', () => {
  it('is a real level-1 heading', () => {
    draw({ task: task({ title: 'Write the annual report' }) });

    const heading = screen.getByRole('heading', { level: 1 });

    expect(heading.textContent).toBe('Write the annual report');
    expect(screen.getByTestId('focus-title')).toBe(heading);
  });
});

describe('the description slot', () => {
  it('is absent when description is null', () => {
    draw({ description: null });

    expect(screen.queryByTestId('focus-description')).toBeNull();
  });

  it('renders whatever node it is given', () => {
    draw({ description: <span data-testid="the-brief">The brief</span> });

    expect(screen.getByTestId('focus-description')).toBeTruthy();
    expect(screen.getByTestId('the-brief')).toBeTruthy();
  });
});

describe('the steps', () => {
  it('draws no head at all when there are none', () => {
    draw({ steps: [] });

    expect(screen.queryByTestId('focus-steps')).toBeNull();
    expect(screen.queryByTestId('focus-steps-head')).toBeNull();
  });

  it('presses through to onStep with the id and its on-screen state', () => {
    const onStep = vi.fn();

    draw({ steps: STEPS, onStep });
    fireEvent.click(screen.getByTestId('focus-step-1'));

    expect(onStep).toHaveBeenCalledWith(1, false);
  });
});

describe('the timer', () => {
  it('draws Start, and pressing it calls onStart', () => {
    const onStart = vi.fn();

    draw({ running: null, onStart });
    fireEvent.click(screen.getByTestId('focus-timer-start'));

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('focus-timer-running')).toBeNull();
  });

  it('wraps Start in a content-wide View, not a full-width one', () => {
    draw({ running: null });

    const wrapper = screen.getByTestId('focus-timer-start').parentElement as HTMLElement;

    expect(wrapper.style.alignSelf).toBe('flex-start');
  });

  it('draws the running row instead of Start, with the clock and phase given', () => {
    draw({ running: { clock: '24:59', phase: 'Focus' } });

    expect(screen.queryByTestId('focus-timer-start')).toBeNull();
    expect(screen.getByTestId('focus-timer-clock').textContent).toBe('24:59');
    expect(screen.getByTestId('focus-timer-phase').textContent).toBe('Focus');
  });

  it('Stop calls onStop', () => {
    const onStop = vi.fn();

    draw({ running: { clock: '24:59', phase: 'Focus' }, onStop });
    fireEvent.click(screen.getByTestId('focus-timer-stop'));

    expect(onStop).toHaveBeenCalledTimes(1);
  });

  // D14: the phone's SwiftUI morph arrives through this slot.
  it('draws startSlot as the footer Start for idle and running alike, with no timer of its own in the body', () => {
    const seen: number[] = [];
    const slot = ({ minutes }: { minutes: number }) => { seen.push(minutes); return <span data-testid="slot" />; };

    for (const running of [null, { clock: '24:59', phase: 'Focus' }]) {
      const { unmount } = draw({ running, startSlot: slot, cardSize: { deckWidth: 300, height: 480 }, deckPiece: (_p, node) => node,
        labels: { ...LABELS, run: { duration: 'Duration', hint: 'Hint', invalid: 'Bad', start: 'Start :minutes min' } } });

      expect(screen.getByTestId('focus-acts').contains(screen.getByTestId('slot'))).toBe(true);
      expect(screen.queryByTestId('focus-timer-start')).toBeNull();
      expect(screen.queryByTestId('focus-timer-running')).toBeNull();
      unmount();
    }

    expect(seen.length).toBeGreaterThan(0);
  });
});

describe('Done', () => {
  it('calls onDone', () => {
    const onDone = vi.fn();

    draw({ onDone });
    fireEvent.click(screen.getByTestId('focus-done'));

    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('is disabled while busy', () => {
    const onDone = vi.fn();

    draw({ busy: true, onDone });
    fireEvent.click(screen.getByTestId('focus-done'));

    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('Not now', () => {
  it('is announced by its own label', () => {
    draw();

    expect(screen.getByTestId('focus-not-now').getAttribute('aria-label')).toBe(LABELS.notNow);
  });

  it('reads aria-expanded and draws the panel from deferOpen, closed', () => {
    draw({ deferOpen: false });

    expect(screen.getByTestId('focus-not-now').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('focus-defer-panel')).toBeNull();
  });

  it('reads aria-expanded and draws the panel from deferOpen, open — a PROP, not its own state', () => {
    draw({ deferOpen: true });

    expect(screen.getByTestId('focus-not-now').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('focus-defer-panel')).toBeTruthy();
  });

  it('a press calls onDeferToggle(true) when deferOpen is false', () => {
    const onDeferToggle = vi.fn();

    draw({ deferOpen: false, onDeferToggle });
    fireEvent.click(screen.getByTestId('focus-not-now'));

    expect(onDeferToggle).toHaveBeenCalledWith(true);
  });

  it('a press calls onDeferToggle(false) when deferOpen is true', () => {
    const onDeferToggle = vi.fn();

    draw({ deferOpen: true, onDeferToggle });
    fireEvent.click(screen.getByTestId('focus-not-now'));

    expect(onDeferToggle).toHaveBeenCalledWith(false);
  });

  it('a choice calls onDefer with its date, THEN onDeferToggle(false)', () => {
    const calls: string[] = [];
    const onDefer = vi.fn((date: string) => calls.push(`onDefer:${date}`));
    const onDeferToggle = vi.fn((open: boolean) => calls.push(`onDeferToggle:${open}`));

    draw({ deferOpen: true, onDefer, onDeferToggle });
    fireEvent.click(screen.getByTestId('focus-defer-tomorrow'));

    expect(calls).toEqual(['onDefer:2026-09-07', 'onDeferToggle:false']);
  });

  it('holds no state of its own — a press never draws the panel without deferOpen saying so', () => {
    draw({ deferOpen: false, onDeferToggle: vi.fn() });

    fireEvent.click(screen.getByTestId('focus-not-now'));

    // onDeferToggle is a spy, not something that feeds back into this same
    // render's props — a view-held useState would have flipped the panel
    // open regardless; this proves there is none left to fall back on.
    expect(screen.queryByTestId('focus-defer-panel')).toBeNull();
  });
});

describe('Show me another', () => {
  it('calls onAnother', () => {
    const onAnother = vi.fn();

    draw({ onAnother });
    fireEvent.click(screen.getByTestId('focus-another'));

    expect(onAnother).toHaveBeenCalledTimes(1);
  });

  it('is disabled while leaving', () => {
    const onAnother = vi.fn();

    draw({ leaving: true, onAnother });
    fireEvent.click(screen.getByTestId('focus-another'));

    expect(onAnother).not.toHaveBeenCalled();
  });
});

describe('Open as a page', () => {
  it('calls onOpen with the task’s openHref', () => {
    const onOpen = vi.fn();

    draw({ task: task({ openHref: '/t/42' }), onOpen });
    fireEvent.click(screen.getByTestId('focus-open'));

    expect(onOpen).toHaveBeenCalledWith('/t/42');
  });

  it('is announced by its own label', () => {
    draw();

    expect(screen.getByTestId('focus-open').getAttribute('aria-label')).toBe(LABELS.openInPage);
  });
});

describe('immersed', () => {
  it('puts away Not now, Show me another and Open as a page', () => {
    draw({ immersed: true });

    expect(screen.queryByTestId('focus-not-now')).toBeNull();
    expect(screen.queryByTestId('focus-another')).toBeNull();
    expect(screen.queryByTestId('focus-open')).toBeNull();

    // Done and the card itself stay — immersed puts away the periphery, not the work.
    expect(screen.getByTestId('focus-done')).toBeTruthy();
    expect(screen.getByTestId('focus-card')).toBeTruthy();
  });
});

describe('deckPiece (the phone only)', () => {
  it('hands the card, heading and peeking next card to the host, at the size it gives (numeric, native-valid)', () => {
    const pieces: string[] = [];

    draw({
      more: true,
      cardSize: { deckWidth: 312, height: 500 },
      deckPiece: (piece, node) => {
        pieces.push(piece);

        return <div data-testid={`host-${piece}`}>{node}</div>;
      },
    });

    expect(pieces.sort()).toEqual(['card', 'preview', 'title']);
    // The heading is still the heading, inside the host's own wrapper.
    expect(screen.getByTestId('host-title').querySelector('[data-testid="focus-title"]')?.textContent).toBe(task().title);
    // No lips any more: the deck is a carousel, the card a fixed one with its body scrolling.
    expect(screen.queryByTestId('focus-lip-1')).toBeNull();
    expect(screen.getByTestId('focus-card-scroll')).toBeTruthy();
    const card = getComputedStyle(screen.getByTestId('focus-card'));
    const next = getComputedStyle(screen.getByTestId('focus-next-preview'));

    // 312 less the gutter (68 compact, 120 wider), and the next card starting 44 (88) short of the deck's edge.
    expect([244, 192]).toContain(parseFloat(card.width));
    expect(parseFloat(card.height)).toBe(500);
    expect(parseFloat(next.width)).toBe(parseFloat(card.width));
    expect([312 - 44, 312 - 88]).toContain(parseFloat(next.left));
  });

  it('absent (web, desktop), the next card sits beside the current card', () => {
    draw({ more: true, nextTitle: 'The next real task' });
    expect(screen.getByTestId('focus-next-title').textContent).toBe('The next real task');
    const width = getComputedStyle(screen.getByTestId('focus-card')).width;
    expect(width).toMatch(/^calc\(100% - (68|120)px\)$/);
    expect(getComputedStyle(screen.getByTestId('focus-next-preview')).width).toBe(width);

    expect(screen.getByTestId('focus-next-preview').getAttribute('role')).toBe('button');
  });
});


it('previews the whole next card without exposing interactive task controls', () => {
  draw({ more: true, nextPreview: {
    title: 'Next task', space: 'On Marketing', due: { label: 'Tomorrow', late: false },
    description: <p>The actual next brief</p>, steps: [{ id: 900, title: 'Prepare the draft' }],
  } });
  const preview = screen.getByTestId('focus-next-content');
  for (const text of ['Next task', 'On Marketing', 'Tomorrow', 'The actual next brief', 'Prepare the draft']) {
    expect(preview.textContent).toContain(text);
  }
  expect(preview.textContent).toContain(screen.getByTestId('focus-timer-start').textContent);
  expect(preview.textContent).toContain(screen.getByTestId('focus-done').textContent);
  expect(preview.querySelector('button,input,[role="button"],[role="link"]')).toBeNull();
  expect(preview.getAttribute('aria-hidden')).toBe('true');
});


it('steps the run duration within its bounds without changing the default', async () => {
  const start = vi.fn();
  render(<FocusStart minutes={25} min={5} max={90} busy={false} icon={null} onStart={start}
    labels={{ duration: 'Duration', hint: 'Settings', invalid: 'Invalid', start: 'Start :minutes min' }} />);
  const input = screen.getByRole('spinbutton') as HTMLInputElement;
  await waitFor(() => expect(input.type).toBe('number'));
  input.stepUp();
  fireEvent.change(input, { target: { value: input.value } });
  fireEvent.click(screen.getByTestId('focus-timer-start'));
  expect(start).toHaveBeenLastCalledWith(26);
  fireEvent.change(input, { target: { value: '90' } });
  await waitFor(() => expect(input.type).toBe('number'));
  input.stepUp();
  expect(input.value).toBe('90');
  fireEvent.change(input, { target: { value: '5' } });
  await waitFor(() => expect(input.type).toBe('number'));
  input.stepDown();
  expect(input.value).toBe('5');
});


it('keeps Start and task actions outside the scroll body and shares the duration value', () => {
  const onStart = vi.fn();
  draw({ navigationSlot: null, onStart, deferOpen: true, labels: { ...LABELS,
    run: { duration: 'Duration', hint: 'Settings', invalid: 'Invalid', start: 'Start :minutes min' },
  } });
  const body = screen.getByTestId('focus-card-scroll');
  const footer = screen.getByTestId('focus-acts');
  expect(body.contains(screen.getByTestId('focus-title'))).toBe(true);
  expect(body.contains(screen.getByTestId('focus-run-duration'))).toBe(true);
  expect(body.contains(footer)).toBe(false);
  expect(footer.contains(screen.getByTestId('focus-timer-start'))).toBe(true);
  expect(Array.from(footer.querySelectorAll('[role="button"]')).map(button => button.getAttribute('data-testid')).filter(Boolean))
    .toEqual(['focus-timer-start', 'focus-not-now', 'focus-defer-today', 'focus-defer-tomorrow', 'focus-defer-next_week', 'focus-open', 'focus-done']);
  expect(getComputedStyle(screen.getByTestId('focus-defer-panel')).bottom).toBe('48px');
  fireEvent.change(screen.getByTestId('focus-run-duration'), { target: { value: '40' } });
  fireEvent.click(screen.getByTestId('focus-timer-start'));
  expect(onStart).toHaveBeenCalledWith(40);
});

it('PHONE-ONLY durations: chips, Custom reveals the field, Start is primary and Done ghost', () => {
  const run = { duration: 'Duration', hint: 'Settings', invalid: 'Invalid', start: 'Start :minutes min', custom: 'Custom' };
  const onStart = vi.fn();
  draw({ navigationSlot: null, labels: { ...LABELS, run } });
  const doneBefore = getComputedStyle(screen.getByTestId('focus-done')).backgroundColor;
  cleanup();

  draw({ navigationSlot: null, onStart, durations: [15, 25, 45, 60], labels: { ...LABELS, run } });
  expect(['focus-run-15', 'focus-run-25', 'focus-run-45', 'focus-run-60', 'focus-run-custom'].every(id => screen.queryByTestId(id))).toBe(true);
  expect(screen.queryByTestId('focus-run-duration')).toBeNull();
  expect(screen.getByTestId('focus-run-45').getAttribute('aria-selected') ?? '').not.toBe('true');
  expect(getComputedStyle(screen.getByTestId('focus-done')).backgroundColor).not.toBe(doneBefore);

  fireEvent.click(screen.getByTestId('focus-run-45'));
  expect(screen.getByTestId('focus-timer-start').textContent).toContain('Start 45 min');
  fireEvent.click(screen.getByTestId('focus-run-custom'));
  fireEvent.change(screen.getByTestId('focus-run-duration'), { target: { value: '90' } });
  expect(screen.getByTestId('focus-timer-start').textContent).toContain('Start 90 min');
  fireEvent.click(screen.getByTestId('focus-timer-start'));
  expect(onStart).toHaveBeenCalledWith(90);
});
