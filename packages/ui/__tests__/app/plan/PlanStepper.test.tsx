/**
 * `PlanStepper` — the day stepper: prev/next/today real links, and the
 * jump-to-date popover. Every marker gets a test that renders the REAL
 * component and asserts the selector matches at least one node, per this
 * page's own contract (`MineCalendarNav.test.tsx`'s own convention).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PlanStepper, type PlanStepperLinkOptions, type PlanStepperProps } from '../../../components/app/plan/PlanStepper';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function renderLink(href: string, content: React.ReactNode, options?: PlanStepperLinkOptions): React.ReactNode {
  return (
    <a href={href} title={options?.title} aria-label={options?.accessibilityLabel} data-testid={options?.testID}>
      {content}
    </a>
  );
}

function baseProps(overrides: Partial<PlanStepperProps> = {}): PlanStepperProps {
  return {
    dayLabel: 'Tuesday 15 September 2026',
    previousHref: '/plan?day=2026-09-14',
    nextHref: '/plan?day=2026-09-16',
    todayHref: null,
    labels: {
      previousDay: 'Previous day',
      nextDay: 'Next day',
      today: 'Today',
      jump: 'Go to a day',
      jumpGo: 'Go',
    },
    jumpOpen: false,
    onToggleJump: vi.fn(),
    shownDay: '2026-09-15',
    renderDayInput: (field) => <input type="date" defaultValue={field.defaultValue} data-testid={field.testID} readOnly />,
    onJumpGo: vi.fn(),
    renderLink,
    icon,
    testID: 'plan-stepper',
    ...overrides,
  };
}

describe('PlanStepper', () => {
  it('draws the day label, and real prev/next links carrying the right hrefs', () => {
    render(<PlanStepper {...baseProps()} />);

    expect(screen.getByTestId('plan-stepper-day').textContent).toContain('Tuesday 15 September 2026');
    expect(screen.getByTestId('plan-stepper-prev').getAttribute('href')).toBe('/plan?day=2026-09-14');
    expect(screen.getByTestId('plan-stepper-next').getAttribute('href')).toBe('/plan?day=2026-09-16');
  });

  it('draws no "Today" link when todayHref is null (isToday)', () => {
    render(<PlanStepper {...baseProps({ todayHref: null })} />);

    expect(screen.queryByTestId('plan-stepper-today')).toBeNull();
  });

  it('draws a real "Today" link when the day on screen is not today', () => {
    render(<PlanStepper {...baseProps({ todayHref: '/plan' })} />);

    const today = screen.getByTestId('plan-stepper-today');

    expect(today.getAttribute('href')).toBe('/plan');
    expect(today.textContent).toBe('Today');
  });

  it('opens the jump popover on a press of the day heading, calling onToggleJump', () => {
    const onToggleJump = vi.fn();

    render(<PlanStepper {...baseProps({ onToggleJump })} />);

    expect(screen.queryByTestId('plan-stepper-jump-panel')).toBeNull();

    fireEvent.click(screen.getByTestId('plan-stepper-day'));

    expect(onToggleJump).toHaveBeenCalledTimes(1);
  });

  it('draws the jump panel with the injected date input and a "Go" button when open', () => {
    const onJumpGo = vi.fn();

    render(<PlanStepper {...baseProps({ jumpOpen: true, onJumpGo })} />);

    const input = screen.getByTestId('plan-stepper-jump-input') as HTMLInputElement;

    expect(input.getAttribute('type')).toBe('date');
    expect(input.value).toBe('2026-09-15');

    fireEvent.click(screen.getByTestId('plan-stepper-jump-go'));
    expect(onJumpGo).toHaveBeenCalledTimes(1);
  });
});
