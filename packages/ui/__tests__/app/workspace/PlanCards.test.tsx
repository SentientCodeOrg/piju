/**
 * `.tasks-plan-card`: one card per plan, the chosen one marked checked, a
 * press on another calls `onChange`, a press on the already-chosen one does
 * not, and a disabled group presses nothing.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PlanCards, type PlanCardOption } from '../../../components/app/workspace/PlanCards';

const PLANS: PlanCardOption[] = [
  {
    key: 'individual',
    label: 'Individual',
    description: 'One person.',
    priceLine: 'Free',
    teamsLine: 'No teams',
    seatsLine: '1 seat',
  },
  {
    key: 'plus',
    label: 'Plus',
    description: 'A small company.',
    priceLine: '€9/month',
    teamsLine: '3 teams',
    seatsLine: '10 seats',
  },
];

describe('PlanCards', () => {
  it('draws every plan’s finished lines', () => {
    render(<PlanCards plans={PLANS} value="individual" onChange={vi.fn()} accessibilityLabel="Plan" />);

    expect(screen.getByText('Plus')).toBeTruthy();
    expect(screen.getByText('€9/month')).toBeTruthy();
    expect(screen.getByText('A small company.')).toBeTruthy();
    expect(screen.getByText('3 teams · 10 seats')).toBeTruthy();
  });

  it('marks the current value checked and the rest unchecked, via aria-checked', () => {
    render(
      <PlanCards plans={PLANS} value="individual" onChange={vi.fn()} accessibilityLabel="Plan" testID="plan" />
    );

    expect(screen.getByTestId('plan-individual').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('plan-plus').getAttribute('aria-checked')).toBe('false');
  });

  it('gives each card role="button", not role="radio"', () => {
    render(
      <PlanCards plans={PLANS} value="individual" onChange={vi.fn()} accessibilityLabel="Plan" testID="plan" />
    );

    expect(screen.getByTestId('plan-plus').getAttribute('role')).toBe('button');
  });

  it('marks the wrapper role="radiogroup" with its own accessibilityLabel', () => {
    render(<PlanCards plans={PLANS} value="individual" onChange={vi.fn()} accessibilityLabel="Plan" testID="plan" />);

    const group = screen.getByTestId('plan');

    expect(group.getAttribute('role')).toBe('radiogroup');
    expect(group.getAttribute('aria-label')).toBe('Plan');
  });

  it('calls onChange with the pressed plan’s key', () => {
    const onChange = vi.fn();

    render(<PlanCards plans={PLANS} value="individual" onChange={onChange} accessibilityLabel="Plan" testID="plan" />);
    fireEvent.click(screen.getByTestId('plan-plus'));

    expect(onChange).toHaveBeenCalledWith('plus');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('does not call onChange when the already-chosen card is pressed', () => {
    const onChange = vi.fn();

    render(<PlanCards plans={PLANS} value="individual" onChange={onChange} accessibilityLabel="Plan" testID="plan" />);
    fireEvent.click(screen.getByTestId('plan-individual'));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not call onChange when disabled', () => {
    const onChange = vi.fn();

    render(
      <PlanCards plans={PLANS} value="individual" onChange={onChange} accessibilityLabel="Plan" disabled testID="plan" />
    );
    fireEvent.click(screen.getByTestId('plan-plus'));

    expect(onChange).not.toHaveBeenCalled();
  });
});
