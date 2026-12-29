/**
 * `today_plan.tsx`'s default export — the Today card's own body, wrapped by
 * `FoldCard` (batch 8b) in the real page and rendered bare here.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { HomeCard, HomeCardComponentProps } from '../../../../components/app/HomeView';
import type { OpenRun } from '../../../../components/app/run/RunPresence';
import type { TodayPlanRowShape } from '../../../../components/app/home/TodayRow';
import TodayPlanCard, { type TodayPlanCardProps, type TodayPlanCardShape } from '../../../../components/app/home/cards/today_plan';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function taskRow(overrides: Partial<TodayPlanRowShape> = {}): TodayPlanRowShape {
  return {
    type: 'task',
    title: 'Send the invoice',
    time: '09:00',
    minutes: 30,
    done: false,
    muted: false,
    next: false,
    glyph: null,
    repeats: false,
    taskId: 1,
    canEdit: true,
    taskType: 'task',
    blockId: null,
    blockOpenUrl: null,
    blockFocusUrl: null,
    blockTask: null,
    blockTaskDo: false,
    blockTaskTime: false,
    blockRepeat: null,
    eventId: null,
    eventUrl: null,
    url: null,
    menued: true,
    ...overrides,
  };
}

function openRun(overrides: Partial<OpenRun> = {}): OpenRun {
  return {
    taskId: 12,
    // A run is unpaused unless a test says otherwise — `OpenRun.paused`,
    // added 2026-09-15 with the pause verb. Stated rather than defaulted so a
    // fixture cannot drift from the wire contract.
    paused: false,
    startedAt: '2026-09-07T09:00:00Z',
    elapsedSeconds: 320,
    title: 'Draft the quarterly letter',
    elapsedSaid: '5m20s',
    canStop: true,
    canDiscard: true,
    unattended: false,
    proposedMinutes: 5,
    ...overrides,
  };
}

function cardShape(overrides: Partial<TodayPlanCardShape> = {}): TodayPlanCardShape {
  return {
    rows: [taskRow()],
    nowLineIndex: null,
    overflow: null,
    empty: null,
    run: null,
    unclosed: null,
    lastWeek: null,
    cta: { href: '/plan', label: 'Plan my day' },
    ...overrides,
  };
}

function homeCard(overrides: Partial<TodayPlanCardShape> = {}): HomeCard {
  return {
    card: 'today_plan',
    name: 'Today',
    glyph: 'fas fa-hourglass-half',
    count: 1,
    ...cardShape(overrides),
  } as unknown as HomeCard;
}

const baseCardProps: HomeCardComponentProps = {
  card: homeCard(),
  open: true,
  arranging: false,
  revealed: false,
  onReveal: vi.fn(),
  icon,
  rowMenuLabel: 'Row menu',
  markCompleteLabel: 'Mark complete',
  onOpenTask: vi.fn(),
  onOpenParent: vi.fn(),
  onRowMenu: vi.fn(),
  onComplete: vi.fn(),
  onOpenEvent: vi.fn(),
  onOpenNote: vi.fn(),
  onOpenFile: vi.fn(),
  testID: 'today',
};

function defaultProps(overrides: Partial<TodayPlanCardProps> = {}): TodayPlanCardProps {
  return {
    ...baseCardProps,
    card: homeCard(),
    timeBlockDoneLabel: 'Done',
    repeatLabel: 'Repeats',
    runStartLabel: 'Start',
    runStopLabel: 'Stop',
    runDiscardLabel: 'Discard',
    runPresenceLabel: 'Running',
    onOpenMeeting: vi.fn(),
    onBlockMenu: vi.fn(),
    onEventMenu: vi.fn(),
    onRunStart: vi.fn(),
    onRunStop: vi.fn(),
    onRunDiscard: vi.fn(),
    ...overrides,
  };
}

function draw(overrides: Partial<TodayPlanCardProps> = {}) {
  return render(<TodayPlanCard {...defaultProps(overrides)} />);
}

describe('the empty state', () => {
  it('draws card.empty when there are no rows, and nothing else', () => {
    draw({ card: homeCard({ rows: [], empty: 'Nothing planned yet — you have 3 due today' }) });

    expect(screen.getByTestId('today-empty').textContent).toBe('Nothing planned yet — you have 3 due today');
    expect(screen.queryByTestId('today-rows')).toBeNull();
  });

  it('still draws the CTA at the foot on an empty day', () => {
    draw({ card: homeCard({ rows: [], empty: 'Nothing planned' }) });

    expect(screen.getByTestId('today-cta')).toBeTruthy();
  });
});

describe('this file reads `run` off `card.run` — NOT a widened prop', () => {
  it('needs no extra prop to draw a running presence: it is already on the card', () => {
    // ⚠️ `run` rides on `HomeScreen::todayPlanCard()`'s own return
    // (`'run' => $this->openRun()`), so it reaches this file through the
    // ordinary, unwidened `card` prop every card gets — see this file's own
    // top docblock and this batch's report.
    draw({ card: homeCard({ run: openRun() }) });

    expect(screen.getByTestId('today-presence')).toBeTruthy();
    expect(screen.getByTestId('today-presence-title').textContent).toBe('Draft the quarterly letter');
  });
});

describe('the now-line — drawn from `nowLineIndex`, never recomputed', () => {
  it('is drawn immediately above the row at that index, and nowhere else', () => {
    draw({
      card: homeCard({
        rows: [taskRow({ taskId: 1, title: 'First' }), taskRow({ taskId: 2, title: 'Second' })],
        nowLineIndex: 1,
      }),
    });

    expect(screen.getByTestId('today-now-line')).toBeTruthy();
  });

  it('is absent when every row has passed, or there are none', () => {
    draw({ card: homeCard({ rows: [taskRow()], nowLineIndex: null }) });

    expect(screen.queryByTestId('today-now-line')).toBeNull();
  });
});

describe('the overflow — the third state', () => {
  it('links to the planner with the server-composed count text', () => {
    draw({
      card: homeCard({
        overflow: { count: 3, text: '+3 more today', href: '/plan', upcoming: false },
      }),
    });

    const link = screen.getByTestId('today-overflow');
    expect(link.getAttribute('href')).toBe('/plan');
    expect(link.textContent).toBe('+3 more today');
    expect(screen.queryByTestId('today-overflow-now-line')).toBeNull();
  });

  it('draws the now-line immediately above it when the next-up row was sliced into the overflow', () => {
    draw({
      card: homeCard({
        overflow: { count: 1, text: '+1 more today', href: '/plan', upcoming: true },
      }),
    });

    expect(screen.getByTestId('today-overflow-now-line')).toBeTruthy();
  });
});

describe('the running presence — always rendered, drawing nothing at run === null', () => {
  /**
   * ⚠️ THE MARKER IS `data-run-presence-react`, AND THIS ASSERTION WENT
   * UNFALSIFIABLE FOR ONE ROUND WHEN IT WAS NOT. `RunPresence.tsx` used to
   * draw the bare `data-run-presence`; it was renamed on 2026-09-15 because
   * `runChip.ts`'s DOM guard binds that exact attribute and then hid the
   * React line (`presence.hidden = run === null` against a run the module
   * never sees). This test kept querying the OLD name — which the component
   * no longer emits under any conditions — so it would have passed just as
   * happily had a full presence line been drawn for `run: null`. An absence
   * assertion over a selector nothing can match is not a test.
   */
  it('draws nothing (and no DOM node) when nothing is running', () => {
    const { container } = draw({ card: homeCard({ run: null }) });

    expect(container.querySelector('[data-run-presence-react]')).toBeNull();
  });

  it('draws the presence line, and a stop from it sends no block id', () => {
    const onRunStop = vi.fn();
    draw({ card: homeCard({ run: openRun({ taskId: 12 }) }), onRunStop });

    fireEvent.click(screen.getByTestId('today-presence-stop'));

    expect(onRunStop).toHaveBeenCalledWith(null);
  });

  it('falls back to run.elapsedSaid before the container is wired for a live face', () => {
    draw({ card: homeCard({ run: openRun({ elapsedSaid: '12m40s' }) }) });

    expect(screen.getByTestId('today-presence-clock').textContent).toBe('12m40s');
  });

  it('prefers a live runFace over elapsedSaid once the container supplies one', () => {
    draw({ card: homeCard({ run: openRun({ elapsedSaid: '12m40s' }) }), runFace: '13m01s' });

    expect(screen.getByTestId('today-presence-clock').textContent).toBe('13m01s');
  });
});

describe('the shutdown/bookend nudges — both can be true at once', () => {
  it('draws neither by default', () => {
    draw();

    expect(screen.queryByTestId('today-unclosed')).toBeNull();
    expect(screen.queryByTestId('today-lastweek')).toBeNull();
  });

  it('draws both on the one Monday they can both be true', () => {
    draw({
      card: homeCard({
        unclosed: { href: '/plan', text: 'Yesterday was never closed' },
        lastWeek: { href: '/plan', text: 'Last week was never closed' },
      }),
    });

    expect(screen.getByTestId('today-unclosed').textContent).toContain('Yesterday was never closed');
    expect(screen.getByTestId('today-lastweek').textContent).toContain('Last week was never closed');
  });
});

describe('the daily note\'s line', () => {
  it('is a plain link to the door the server names, with its words', () => {
    draw({ card: homeCard({ journal: { href: '/notes/today', text: 'Today\'s note' } }) });

    const line = screen.getByTestId('today-journal');
    expect(line.getAttribute('href')).toBe('/notes/today');
    expect(line.textContent).toContain('Today\'s note');
    // A redirect that writes nothing: no prefetch hint rides on it.
    expect(line.getAttribute('data-prefetch')).toBeNull();
  });

  it('sits after the rows and before the nudges', () => {
    draw({
      card: homeCard({
        journal: { href: '/notes/today', text: 'Today\'s note' },
        unclosed: { href: '/plan', text: 'Yesterday was never closed' },
      }),
    });

    const follows = (first: string, second: string): boolean =>
      (screen.getByTestId(first).compareDocumentPosition(screen.getByTestId(second)) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

    expect(follows('today-rows', 'today-journal')).toBe(true);
    expect(follows('today-journal', 'today-unclosed')).toBe(true);
  });

  it('is drawn on a day with no rows too, and not at all without the key or with a null', () => {
    draw({ card: homeCard({ rows: [], empty: 'Nothing today', journal: { href: '/notes/today', text: 'Today\'s note' } }) });

    expect(screen.getByTestId('today-journal')).toBeTruthy();

    cleanup();
    draw({ card: homeCard({ journal: null }) });

    expect(screen.queryByTestId('today-journal')).toBeNull();

    cleanup();
    draw();

    expect(screen.queryByTestId('today-journal')).toBeNull();
  });
});

describe('the CTA — always drawn', () => {
  it('links to the planner with the server label', () => {
    draw({ card: homeCard({ cta: { href: '/plan', label: 'Plan my day' } }) });

    const cta = screen.getByTestId('today-cta');
    expect(cta.getAttribute('href')).toBe('/plan');
    expect(cta.textContent).toContain('Plan my day');
  });

  it('is left out when the host says its masthead already carries the door', () => {
    draw({ card: homeCard(), ctaInMasthead: true });

    expect(screen.queryByTestId('today-cta')).toBeNull();
  });
});

describe('rows thread the run cluster\'s callbacks through to their own block id', () => {
  it('onRunStart(taskId, blockId) fires from a runnable block row\'s ▶', () => {
    const onRunStart = vi.fn();
    draw({
      card: homeCard({
        rows: [
          taskRow({
            type: 'time_block',
            taskId: null,
            taskType: '',
            blockId: 900,
            blockTask: 12,
            blockTaskTime: true,
            url: '/items/12/open',
          }),
        ],
      }),
      onRunStart,
    });

    fireEvent.click(screen.getByTestId('today-row-900-run-start'));

    expect(onRunStart).toHaveBeenCalledWith(12, 900);
  });
});

describe('the glance line', () => {
  it('joins next and free with a dot, or draws nothing', () => {
    const { rerender } = render(<TodayPlanCard {...defaultProps({ glance: { next: 'Next: Standup in 25 min', free: '2 h free after 14:00' } })} />);
    expect(screen.getByTestId('today-glance').textContent).toBe('Next: Standup in 25 min · 2 h free after 14:00');
    rerender(<TodayPlanCard {...defaultProps({ glance: { next: null, free: '2 h free' } })} />);
    expect(screen.getByTestId('today-glance').textContent).toBe('2 h free');
    rerender(<TodayPlanCard {...defaultProps({ glance: { next: null, free: null } })} />);
    expect(screen.queryByTestId('today-glance')).toBeNull();
  });
});

describe("a row's time", () => {
  it("draws the server's reader-clock label through the card, falling back to HH:MM", () => {
    draw({ card: homeCard({ rows: [taskRow({ time: '14:30', label: '2:30 PM' }), taskRow({ time: '16:00' })] }) });

    const text = screen.getByTestId('today-rows').textContent ?? '';
    expect(text).toContain('2:30 PM');
    expect(text).not.toContain('14:30');
    expect(text).toContain('16:00');
  });
});
