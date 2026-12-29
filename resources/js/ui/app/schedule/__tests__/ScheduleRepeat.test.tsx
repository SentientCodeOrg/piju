/**
 * `ScheduleRepeat` — seven rows, seven discs and five custom fields.
 *
 * §16.11g is the census item. What matters here is that the file decides
 * nothing: which row wears the tick is `repeatChoiceOf`'s answer, what a row
 * would do is `repeatRuleFor`'s and how it is said is `repeatLabel`'s — because
 * there is no `weekday` frequency in the database and a chain of conditions
 * written here would be a second, disagreeing reading of the weekdays column.
 *
 * ⚠️ AND `repeatLabel` IS CALLED WITH TWO ARGUMENTS. rev3's B4: the vanilla
 * arm shipped `4539c8c`'s literal "Every week (:day)" by handing a two-argument
 * translator to a three-argument slot. The seam pre-binds, `ScheduleCalc` types
 * it pre-bound, and the last assertion below is the one that would fail if a
 * later hand put a translator back.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ScheduleRepeat, type ScheduleRepeatProps } from '../ScheduleRepeat';
import { fakeCalc } from './calc';

const LABELS: ScheduleRepeatProps['labels'] = {
  repeatEvery: 'Every',
  repeatOnDays: 'On these days',
  repeatMode: 'Repeats',
  repeatOnSchedule: 'On its date',
  repeatAfterCompletion: 'After I finish it',
  repeatEndsOn: 'Ends on',
  repeatEndsNever: 'Empty is never',
  repeatMaxOccurrences: 'How many times',
};

function props(over: Partial<ScheduleRepeatProps> = {}): ScheduleRepeatProps {
  return {
    calc: fakeCalc(),
    rule: null,
    dueYmd: '2026-09-11',
    custom: false,
    labels: LABELS,
    customLabel: 'Custom',
    tick: '✓',
    onChoose: vi.fn(),
    onToggleWeekday: vi.fn(),
    onCustomField: vi.fn(),
    ...over,
  };
}

function choices(): string[] {
  return Array.from(document.querySelectorAll('[data-testid^="schedule-repeat-choice-"]')).map(
    (node) => node.getAttribute('data-testid')?.replace('schedule-repeat-choice-', '') ?? ''
  );
}

describe('ScheduleRepeat', () => {
  it('draws the seven rows of the menu in their own order', () => {
    render(<ScheduleRepeat {...props()} />);

    expect(choices()).toEqual(['none', 'daily', 'weekly', 'monthly', 'yearly', 'weekdays', 'custom']);
  });

  it('lets the calculator name six rows and names only the seventh itself', () => {
    render(<ScheduleRepeat {...props()} />);

    expect(screen.getByTestId('schedule-repeat-choice-daily').getAttribute('aria-label')).toBe(
      'every:daily:2026-09-11'
    );
    // ⚠️ `repeatRuleFor('custom')` answers the rule the panel OPENS on, which
    // is a weekly one — so labelling that row by its rule would put "Every
    // week" under "Every week".
    expect(screen.getByTestId('schedule-repeat-choice-custom').getAttribute('aria-label')).toBe('Custom');
  });

  it('puts the tick where repeatChoiceOf puts it', () => {
    render(<ScheduleRepeat {...props({ rule: { frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5' } })} />);

    expect(screen.getByTestId('schedule-repeat-choice-weekdays').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('schedule-repeat-choice-weekly').getAttribute('aria-checked')).not.toBe('true');
  });

  it('moves the tick onto Custom while the custom pane is unfolded', () => {
    const rule = { frequency: 'weekly', interval: 1, weekdays: '5' };

    const { rerender } = render(<ScheduleRepeat {...props({ rule })} />);

    expect(screen.getByTestId('schedule-repeat-choice-weekly').getAttribute('aria-checked')).toBe('true');

    rerender(<ScheduleRepeat {...props({ rule, custom: true })} />);

    expect(screen.getByTestId('schedule-repeat-choice-custom').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('schedule-repeat-choice-weekly').getAttribute('aria-checked')).not.toBe('true');
  });

  it('folds the custom pane away until it is asked for', () => {
    const { rerender } = render(<ScheduleRepeat {...props()} />);

    expect(screen.queryByTestId('schedule-repeat-custom')).toBeNull();

    rerender(<ScheduleRepeat {...props({ custom: true })} />);

    expect(screen.getByTestId('schedule-repeat-custom')).toBeTruthy();
  });

  it('reports a row press by its own name', () => {
    const onChoose = vi.fn();

    render(<ScheduleRepeat {...props({ onChoose })} />);

    fireEvent.click(screen.getByTestId('schedule-repeat-choice-monthly'));
    expect(onChoose).toHaveBeenCalledWith('monthly');

    fireEvent.click(screen.getByTestId('schedule-repeat-choice-custom'));
    expect(onChoose).toHaveBeenCalledWith('custom');
  });

  it('draws seven discs, Monday first, lit from the rule', () => {
    render(<ScheduleRepeat {...props({ custom: true, rule: { frequency: 'weekly', weekdays: '1,3' } })} />);

    const pressed = [1, 2, 3, 4, 5, 6, 7].map((iso) =>
      screen.getByTestId(`schedule-repeat-day-${iso}`).getAttribute('aria-pressed')
    );

    expect(pressed).toEqual(['true', 'false', 'true', 'false', 'false', 'false', 'false']);
    expect(screen.getByTestId('schedule-repeat-day-1').getAttribute('aria-label')).toBe('Monday');
  });

  it('names the group of discs, because seven letters announce nothing on their own', () => {
    render(<ScheduleRepeat {...props({ custom: true })} />);

    const group = screen.getByTestId('schedule-repeat-days');

    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-labelledby')).toBe('schedule-repeat-days-label');
    expect(document.getElementById('schedule-repeat-days-label')?.textContent).toBe('On these days');
  });

  it('reports a disc as the ISO weekday it is', () => {
    const onToggleWeekday = vi.fn();

    render(<ScheduleRepeat {...props({ custom: true, onToggleWeekday })} />);

    fireEvent.click(screen.getByTestId('schedule-repeat-day-7'));

    expect(onToggleWeekday).toHaveBeenCalledWith(7);
  });

  it('offers the two modes as two answers and reports the one pressed', () => {
    const onCustomField = vi.fn();

    render(<ScheduleRepeat {...props({ custom: true, onCustomField })} />);

    expect(screen.getByTestId('schedule-repeat-mode-after_completion').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('schedule-repeat-mode-on_schedule'));

    expect(onCustomField).toHaveBeenCalledWith('mode', 'on_schedule');
  });

  /**
   * ⚠️ NOT PER KEYSTROKE. The host clamps what it is given and writes the
   * clamped number back; a per-keystroke commit would remount the field
   * mid-word and put the caret at the end of it.
   */
  it('commits a custom number field on blur, not on every keystroke', () => {
    const onCustomField = vi.fn();

    render(<ScheduleRepeat {...props({ custom: true, onCustomField })} />);

    const field = screen.getByTestId('schedule-repeat-interval');

    fireEvent.change(field, { target: { value: '9999' } });
    expect(onCustomField).not.toHaveBeenCalled();

    fireEvent.blur(field);
    expect(onCustomField).toHaveBeenCalledWith('interval', '9999');
  });

  it('takes the host’s clamped answer back into the box', () => {
    const { rerender } = render(<ScheduleRepeat {...props({ custom: true })} />);

    const field = screen.getByTestId('schedule-repeat-interval');

    fireEvent.change(field, { target: { value: '9999' } });
    fireEvent.blur(field);

    rerender(<ScheduleRepeat {...props({ custom: true, rule: { frequency: 'weekly', interval: 365 } })} />);

    expect((screen.getByTestId('schedule-repeat-interval') as HTMLInputElement).value).toBe('365');
  });

  it('takes a real date control for Ends on when the host has one', () => {
    render(
      <ScheduleRepeat
        {...props({ custom: true, endsOnPicker: <input data-testid="host-date" type="date" /> })}
      />
    );

    expect(screen.getByTestId('host-date')).toBeTruthy();
    expect(screen.queryByTestId('schedule-repeat-ends')).toBeNull();
  });

  /**
   * The B4 guard, said as a compile-time fact rather than a runtime one: the
   * calculator's `repeatLabel` takes two arguments, so nothing in this tree can
   * hand it a translator. If a later change widens the signature back, this
   * assertion is what shows the literal placeholder on screen.
   */
  it('never asks the calculator to translate for it', () => {
    const calls: unknown[][] = [];
    const calc = fakeCalc();
    const spy: typeof calc.repeatLabel = (...args) => {
      calls.push(args);

      return 'said';
    };

    render(<ScheduleRepeat {...props({ calc: { ...calc, repeatLabel: spy } })} />);

    expect(calls).not.toHaveLength(0);
    calls.forEach((args) => {
      expect(args).toHaveLength(2);
      expect(typeof args[0]).not.toBe('function');
      expect(typeof args[1]).not.toBe('function');
    });
  });
});
