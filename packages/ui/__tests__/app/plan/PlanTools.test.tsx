/**
 * `PlanTools` — the head's right-hand cluster: AI offer, Close the day, the
 * ⋯ overflow (week bookend + full-week toggle), and the zoom stepper.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PlanTools, type PlanToolsProps } from '../../../components/app/plan/PlanTools';

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function baseProps(overrides: Partial<PlanToolsProps> = {}): PlanToolsProps {
  return {
    aiUsable: true,
    onOpenAi: vi.fn(),
    isToday: true,
    closeDayNudged: false,
    onOpenDayClose: vi.fn(),
    bookend: {
      openOffered: false,
      openNudge: false,
      closeOffered: false,
      closeNudge: false,
      lastMonday: null,
      lastOffered: false,
      lastNudge: false,
    },
    weekHides: false,
    weekOpen: false,
    onToggleWeek: vi.fn(),
    onOpenWeekOpen: vi.fn(),
    onOpenWeekClose: vi.fn(),
    onOpenWeekCloseLast: vi.fn(),
    zoomOutDisabled: false,
    zoomInDisabled: false,
    onZoomOut: vi.fn(),
    onZoomIn: vi.fn(),
    labels: {
      aiPlan: 'Plan my day for me',
      dayClose: 'Close the day',
      more: 'More',
      moreWeek: 'Week',
      moreView: 'View',
      weekOpen: 'What this week is for',
      weekClose: 'Close the week',
      weekCloseLast: 'Close last week',
      weekFull: 'Full week',
      zoomGroup: 'Zoom',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
    },
    nudgeSaid: {
      day: 'The working day is over and this one is not closed yet.',
      more: 'Something in this menu is waiting.',
      weekOpen: 'Nothing written down for this week yet.',
      weekClose: 'The working week is over and it is not closed yet.',
      weekLast: 'Last week was never closed.',
    },
    moreOpen: false,
    onToggleMore: vi.fn(),
    icon,
    testID: 'plan-tools',
    ...overrides,
  };
}

describe('PlanTools', () => {
  it('draws the AI button only when aiUsable', () => {
    const { rerender } = render(<PlanTools {...baseProps({ aiUsable: true })} />);

    expect(screen.getByTestId('plan-tools-ai').textContent).toContain('Plan my day for me');

    rerender(<PlanTools {...baseProps({ aiUsable: false })} />);
    expect(screen.queryByTestId('plan-tools-ai')).toBeNull();
  });

  it('calls onOpenAi on a press', () => {
    const onOpenAi = vi.fn();

    render(<PlanTools {...baseProps({ onOpenAi })} />);
    fireEvent.click(screen.getByTestId('plan-tools-ai'));

    expect(onOpenAi).toHaveBeenCalledTimes(1);
  });

  it('draws Close the day only on today, and calls onOpenDayClose', () => {
    const onOpenDayClose = vi.fn();
    const { rerender } = render(<PlanTools {...baseProps({ isToday: true, onOpenDayClose })} />);

    fireEvent.click(screen.getByTestId('plan-tools-close-day'));
    expect(onOpenDayClose).toHaveBeenCalledTimes(1);

    rerender(<PlanTools {...baseProps({ isToday: false })} />);
    expect(screen.queryByTestId('plan-tools-close-day')).toBeNull();
  });

  it('carries the close-day nudge sentence only when nudged', () => {
    const { rerender } = render(<PlanTools {...baseProps({ closeDayNudged: false })} />);

    expect(screen.queryByText('The working day is over and this one is not closed yet.')).toBeNull();

    rerender(<PlanTools {...baseProps({ closeDayNudged: true })} />);
    expect(screen.getByText('The working day is over and this one is not closed yet.')).not.toBeNull();
  });

  it('draws no ⋯ overflow at all when nothing is offered', () => {
    render(<PlanTools {...baseProps({ weekHides: false })} />);

    expect(screen.queryByTestId('plan-tools-more')).toBeNull();
  });

  it('toggles moreOpen via onToggleMore on a press of the ⋯ trigger', () => {
    const onToggleMore = vi.fn();

    render(<PlanTools {...baseProps({ weekHides: true, onToggleMore })} />);

    fireEvent.click(screen.getByTestId('plan-tools-more'));
    expect(onToggleMore).toHaveBeenCalledTimes(1);
  });

  it('draws only the offered week rows once open, each calling its own callback', () => {
    const onOpenWeekOpen = vi.fn();
    const onOpenWeekClose = vi.fn();

    render(
      <PlanTools
        {...baseProps({
          moreOpen: true,
          bookend: {
            openOffered: true,
            openNudge: false,
            closeOffered: true,
            closeNudge: false,
            lastMonday: null,
            lastOffered: false,
            lastNudge: false,
          },
          onOpenWeekOpen,
          onOpenWeekClose,
        })}
      />
    );

    expect(screen.getByTestId('plan-tools-week-open').textContent).toContain('What this week is for');
    expect(screen.getByTestId('plan-tools-week-close').textContent).toContain('Close the week');
    expect(screen.queryByTestId('plan-tools-week-close-last')).toBeNull();

    fireEvent.click(screen.getByTestId('plan-tools-week-open'));
    expect(onOpenWeekOpen).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('plan-tools-week-close'));
    expect(onOpenWeekClose).toHaveBeenCalledTimes(1);
  });

  it('draws the "Full week" toggle only when weekHides, and its own TODO(13e) stub still calls onToggleWeek', () => {
    const onToggleWeek = vi.fn();

    render(<PlanTools {...baseProps({ weekHides: true, moreOpen: true, onToggleWeek })} />);

    const toggle = screen.getByTestId('plan-tools-week-toggle');

    expect(toggle.textContent).toContain('Full week');
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(toggle);
    expect(onToggleWeek).toHaveBeenCalledTimes(1);
  });

  it('draws the ⋯ trigger nudge dot and sentence only when any bookend row is nudged', () => {
    const { rerender } = render(<PlanTools {...baseProps({ weekHides: true })} />);

    expect(screen.queryByText('Something in this menu is waiting.')).toBeNull();

    rerender(
      <PlanTools
        {...baseProps({
          weekHides: true,
          bookend: {
            openOffered: true,
            openNudge: true,
            closeOffered: false,
            closeNudge: false,
            lastMonday: null,
            lastOffered: false,
            lastNudge: false,
          },
        })}
      />
    );

    expect(screen.getByText('Something in this menu is waiting.')).not.toBeNull();
  });

  it('wires the zoom buttons to onZoomOut/onZoomIn and their disabled state', () => {
    const onZoomOut = vi.fn();
    const onZoomIn = vi.fn();

    render(<PlanTools {...baseProps({ zoomOutDisabled: true, zoomInDisabled: false, onZoomOut, onZoomIn })} />);

    fireEvent.click(screen.getByTestId('plan-tools-zoom-in'));
    expect(onZoomIn).toHaveBeenCalledTimes(1);

    // The out button is disabled — react-native-web withholds the press at the primitive.
    fireEvent.click(screen.getByTestId('plan-tools-zoom-out'));
    expect(onZoomOut).not.toHaveBeenCalled();
  });
});
