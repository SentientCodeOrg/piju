/**
 * `ScheduleTimeList` — the box and the list under it, which are one control.
 *
 * §16.11f is the census item: typing "930" / "9pm" / "9:30" and pressing Enter,
 * and a miss refused with `schedule_time_not_understood`. What is asserted here
 * is the WIRING of that — the box narrows the list, the lead row is the one
 * Enter means, an empty box on a start list still offers the way out, and a
 * refusal puts back what the reader had rather than leaving the panel arguing
 * with a box it has already declined.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ScheduleTimeList, type ScheduleTimeListProps } from '@piju/ui/components/app/schedule/ScheduleTimeList';
import { fakeCalc } from './calc';

function props(over: Partial<ScheduleTimeListProps> = {}): ScheduleTimeListProps {
  return {
    calc: fakeCalc(),
    which: 'time',
    faces: fakeCalc().timeSlots(15),
    chosen: null,
    isStart: true,
    labels: {
      field: 'Time',
      noTime: 'No time',
      notUnderstood: 'Not a time. Try 9:30, 930, or 9pm.',
      placeholder: '09:30',
    },
    tick: '✓',
    focusField: false,
    onPick: vi.fn(),
    onTyped: vi.fn(() => true),
    onTyping: vi.fn(),
    ...over,
  };
}

function box(): HTMLElement {
  return screen.getByTestId('schedule-times-time-typed');
}

function rows(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('[role="button"]')).map(
    (node) => node.getAttribute('aria-label') ?? ''
  );
}

describe('ScheduleTimeList', () => {
  it('opens a start list with the way out of it', () => {
    const { container } = render(<ScheduleTimeList {...props()} />);

    expect(rows(container)[0]).toBe('No time');
  });

  it('offers an end list no way out — that is the length being cleared, not a shorter block', () => {
    const { container } = render(
      <ScheduleTimeList
        {...props({ which: 'end-time', isStart: false, faces: fakeCalc().endSlots('09:00') })}
      />
    );

    expect(rows(container)[0]).toBe('09:15');
  });

  it('narrows the list under the digits, and drops the head row while doing it', () => {
    const { container } = render(<ScheduleTimeList {...props()} />);

    fireEvent.change(box(), { target: { value: '9' } });

    expect(rows(container)).toEqual(['09:00', '09:15', '09:30', '09:45']);
  });

  it('takes a meridiem as the half of the day it names', () => {
    const { container } = render(<ScheduleTimeList {...props()} />);

    fireEvent.change(box(), { target: { value: '9pm' } });

    expect(rows(container)).toEqual(['21:00']);
  });

  it('says nothing matched rather than drawing a blank layer', () => {
    const { container } = render(<ScheduleTimeList {...props()} />);

    fireEvent.change(box(), { target: { value: 'noon' } });

    expect(rows(container)).toEqual([]);
    expect(screen.getByTestId('schedule-times-time-nothing').textContent).toBe(
      'Not a time. Try 9:30, 930, or 9pm.'
    );
  });

  it('tells the host somebody is typing, so a refusal on screen can die', () => {
    const onTyping = vi.fn();

    render(<ScheduleTimeList {...props({ onTyping })} />);

    fireEvent.change(box(), { target: { value: '9' } });
    fireEvent.change(box(), { target: { value: '93' } });

    expect(onTyping).toHaveBeenCalledTimes(2);
  });

  it('commits what was typed on Enter, raw — the parse is the calculator’s', () => {
    const onTyped = vi.fn(() => true);

    render(<ScheduleTimeList {...props({ onTyped })} />);

    fireEvent.change(box(), { target: { value: '930' } });
    fireEvent.keyDown(box(), { key: 'Enter' });

    expect(onTyped).toHaveBeenCalledWith('930');
  });

  /**
   * ⚠️ THE DOM `change` EVENT IS BLUR-WHEN-THE-VALUE-MOVED, and that is what
   * `touched` stands in for. Without it, clicking a row in the list would blur
   * the box first and commit whatever was sitting in it — including, on a row
   * whose value the reader never touched, the empty string, which means
   * "clear the time".
   */
  it('does not commit a blur nobody typed into', () => {
    const onTyped = vi.fn(() => true);

    render(<ScheduleTimeList {...props({ chosen: '16:00', onTyped })} />);

    fireEvent.blur(box());

    expect(onTyped).not.toHaveBeenCalled();

    fireEvent.change(box(), { target: { value: '17:00' } });
    fireEvent.blur(box());

    expect(onTyped).toHaveBeenCalledWith('17:00');
  });

  it('opens the box holding the face the task has, and treats an empty box as an answer', () => {
    const onTyped = vi.fn(() => true);

    render(<ScheduleTimeList {...props({ chosen: '16:00', onTyped })} />);

    expect((box() as HTMLInputElement).value).toBe('16:00');

    fireEvent.change(box(), { target: { value: '' } });
    fireEvent.keyDown(box(), { key: 'Enter' });

    expect(onTyped).toHaveBeenCalledWith('');
  });

  it('puts back what a refusal declined, rather than leaving it on screen', () => {
    render(<ScheduleTimeList {...props({ chosen: '16:00', onTyped: vi.fn(() => false) })} />);

    fireEvent.change(box(), { target: { value: '25:00' } });
    expect((box() as HTMLInputElement).value).toBe('25:00');

    fireEvent.keyDown(box(), { key: 'Enter' });

    expect((box() as HTMLInputElement).value).toBe('16:00');
  });

  it('reports a picked face as itself, and the head row as nothing', () => {
    const onPick = vi.fn();

    render(<ScheduleTimeList {...props({ onPick })} />);

    fireEvent.click(screen.getByTestId('schedule-times-time-option-09:30'));
    expect(onPick).toHaveBeenCalledWith('09:30');

    fireEvent.click(screen.getByTestId('schedule-times-time-option-none'));
    expect(onPick).toHaveBeenCalledWith(null);
  });

  it('ticks what the task holds and rings what Enter would give it', () => {
    render(<ScheduleTimeList {...props({ chosen: '09:00' })} />);

    expect(screen.getByTestId('schedule-times-time-option-09:00').getAttribute('aria-checked')).toBe('true');

    fireEvent.change(box(), { target: { value: '10' } });

    // The tick stays with the task; the lead is the row the digits point at.
    expect(screen.queryByTestId('schedule-times-time-option-09:00')).toBeNull();
    expect(screen.getByTestId('schedule-times-time-option-10:00')).toBeTruthy();
  });
});
