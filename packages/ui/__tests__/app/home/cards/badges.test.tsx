/**
 * `badges.tsx` — "Your streak". Three states (`none`/`goalsOff`/`full`), the
 * meter, the goal sentence and the badge strip.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import BadgesCardBody, { type BadgesCardShape } from '../../../../components/app/home/cards/badges';
import type { HomeCardComponentProps } from '../../../../components/app/HomeView';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function card(overrides: Partial<BadgesCardShape> = {}): BadgesCardShape {
  return {
    card: 'badges',
    name: 'Your streak',
    glyph: 'fas fa-fire',
    count: 4,
    state: 'full',
    noneText: null,
    offText: null,
    streakText: '4 day streak',
    running: true,
    meter: { share: 60, met: false },
    goalLine: { today: 'Today: 3', week: 'Week: 12' },
    strip: [{ family: 'streak', glyph: 'fas fa-fire', name: '3-day streak' }],
    more: { href: '/stats', label: 'See your stats' },
    ...overrides,
  };
}

function defaultProps(overrides: Partial<HomeCardComponentProps> = {}): HomeCardComponentProps {
  return {
    card: card(),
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
    testID: 'badges',
    ...overrides,
  };
}

function draw(overrides: Partial<HomeCardComponentProps> = {}) {
  return render(<BadgesCardBody {...defaultProps(overrides)} />);
}

describe('state: none', () => {
  it('draws only the none sentence', () => {
    draw({ card: card({ state: 'none', noneText: 'Nothing finished yet', streakText: null, meter: null, goalLine: null, strip: [] }) });

    expect(screen.getByText('Nothing finished yet')).toBeTruthy();
    expect(screen.queryByText('4 day streak')).toBeNull();
  });

  it('still draws the "more" link', () => {
    draw({ card: card({ state: 'none', noneText: 'Nothing finished yet' }) });

    expect(screen.getByText('See your stats')).toBeTruthy();
  });
});

describe('state: goalsOff — the measuring half comes off', () => {
  it('draws the off sentence and the plain goal line, with no strong markup available to it', () => {
    const { container } = draw({
      card: card({ state: 'goalsOff', offText: 'Goals are off', goalLine: { today: 'Today: 5', week: 'Week: 20' }, streakText: null, meter: null, strip: [] }),
    });

    expect(screen.getByText('Goals are off')).toBeTruthy();
    expect(screen.getByText('Today: 5')).toBeTruthy();
    expect(screen.getByText('Week: 20')).toBeTruthy();
    // ⚠️ No <strong> is possible: the props hand this file two finished
    // strings, not a number split from its label. See this file's own
    // docblock.
    expect(container.querySelector('strong')).toBeNull();
  });

  it('draws no meter and no strip while goals are off', () => {
    const { container } = draw({ card: card({ state: 'goalsOff', offText: 'Goals are off', streakText: null, meter: null, strip: [] }) });

    expect(container.querySelector('[role="presentation"]')).toBeNull();
  });
});

describe('state: full', () => {
  it('draws the streak sentence, the meter and the goal line', () => {
    const { container } = draw({ card: card({ state: 'full', streakText: '4 day streak', meter: { share: 60, met: false } }) });

    expect(screen.getByText('4 day streak')).toBeTruthy();
    expect(container.querySelector('[role="presentation"]')).toBeTruthy();
    expect(screen.getByText('Today: 3')).toBeTruthy();
    expect(screen.getByText('Week: 12')).toBeTruthy();
  });

  it('draws the badge strip, one Badge per earned entry', () => {
    draw({
      card: card({
        strip: [
          { family: 'streak', glyph: 'fas fa-fire', name: '3-day streak' },
          { family: 'total', glyph: 'fas fa-star', name: '10 finished' },
        ],
      }),
    });

    expect(screen.getByText('3-day streak')).toBeTruthy();
    expect(screen.getByText('10 finished')).toBeTruthy();
  });

  it('draws no strip when it is empty', () => {
    draw({ card: card({ strip: [] }) });

    expect(screen.queryByTestId('badges-badge-0')).toBeNull();
  });

  it('draws no meter when it is null', () => {
    const { container } = draw({ card: card({ meter: null }) });

    expect(container.querySelector('[role="presentation"]')).toBeNull();
  });
});

describe('the "more" link', () => {
  it('is a real href, always drawn', () => {
    const { container } = draw();

    const link = container.querySelector('a[href="/stats"]');

    expect(link).toBeTruthy();
    expect(screen.getByText('See your stats')).toBeTruthy();
  });
});
