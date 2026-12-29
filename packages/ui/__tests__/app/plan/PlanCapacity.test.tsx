/**
 * `PlanCapacity` — the head's three figures and the over-commit mark.
 * `plan.blade.php:296-333`'s own rule: facts, never judgement; the mark
 * recolours "Planned" and reveals a glyph, nothing else.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { PlanCapacity, type PlanCapacityProps } from '../../../components/app/plan/PlanCapacity';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function baseProps(overrides: Partial<PlanCapacityProps> = {}): PlanCapacityProps {
  return {
    over: false,
    plannedText: 'Planned 1h 30m',
    meetingsText: 'Meetings 1h',
    freeText: 'Free before 18:00 ~2h',
    overSaidText: '',
    icon,
    testID: 'plan-capacity',
    ...overrides,
  };
}

describe('PlanCapacity', () => {
  it('draws all three figures when free is present', () => {
    render(<PlanCapacity {...baseProps()} />);

    expect(screen.getByTestId('plan-capacity-planned').textContent).toBe('Planned 1h 30m');
    expect(screen.getByTestId('plan-capacity-meetings').textContent).toBe('Meetings 1h');
    expect(screen.getByTestId('plan-capacity-free').textContent).toBe('Free before 18:00 ~2h');
  });

  it('draws no free figure and no separator for it when freeText is null (a day behind us)', () => {
    render(<PlanCapacity {...baseProps({ freeText: null })} />);

    expect(screen.queryByTestId('plan-capacity-free')).toBeNull();
  });

  it('draws no over-mark and an empty hidden sentence when not over', () => {
    render(<PlanCapacity {...baseProps({ over: false, overSaidText: '' })} />);

    expect(screen.queryByTestId('plan-capacity-overmark')).toBeNull();
    // Always drawn, even empty — `plan.blade.php:325`'s own rule.
    expect(screen.getByTestId('plan-capacity-over-said').textContent).toBe('');
  });

  it('draws the over-mark and the hidden sentence when over', () => {
    render(<PlanCapacity {...baseProps({ over: true, overSaidText: 'More is set aside than this day holds.' })} />);

    expect(screen.getByTestId('plan-capacity-overmark')).not.toBeNull();
    expect(screen.getByTestId('plan-capacity-over-said').textContent).toBe('More is set aside than this day holds.');
  });
});
