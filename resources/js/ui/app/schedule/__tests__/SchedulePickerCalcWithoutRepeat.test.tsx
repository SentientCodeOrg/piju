/**
 * A `ScheduleCalc` built the way a client on `packages/core` has to: without
 * `repeatChoiceOf`, `repeatRuleFor`, `repeatLabel`, `ruleOf` or `weekdayList`.
 * An audit found no recurrence anywhere in core — no table, no write command
 * — so there is nothing to build those five from, and `SchedulePicker.tsx`'s
 * `ScheduleCalc` is a union whose other arm carries none of them. The Tauri
 * desktop is the live case.
 *
 * ⚠️ THE OMISSION IS REAL, NOT TYPED AWAY. This destructures the five keys
 * off `fakeCalc()`'s answer, which drops them from the object at runtime —
 * the way a caller who never built them would hand one over. A calc that
 * merely typed them optional while still handing over working functions
 * would prove nothing: the bug this guards is `calc.repeatLabel(...)` being
 * called whether or not the repeat row is ever drawn, and only a calc that
 * truly lacks the function can catch that.
 *
 * ⚠️ AND `canRepeat: false` IS NOT THE INTERESTING CASE. This file used to
 * claim `canRepeat` was false for "every milestone", which is wrong: every
 * producer computes it from edit rights and parenthood alone
 * (`web/schedule/picker.ts:2008`, `web/app/task/TaskSchedule.ts:444`,
 * `web/screens/App/Home.tsx:997`), so an editable TOP-LEVEL task — milestone
 * or not — arrives here with `canRepeat: true`. The second test below is that
 * task, and on the old code it threw `calc.repeatLabel is not a function` at
 * render: the guard read one fact where two were needed.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { SchedulePicker, type ScheduleCalc, type SchedulePickerChrome, type SchedulePickerProps } from '../SchedulePicker';
import { TODAY, blankDraft, fakeCalc } from './calc';

/** `fakeCalc()`'s answer, minus the five members a phone cannot build. */
function calcWithoutRepeat(): ScheduleCalc {
  const { repeatChoiceOf, repeatRuleFor, repeatLabel, ruleOf, weekdayList, ...rest } = fakeCalc();

  return rest;
}

const CHROME: SchedulePickerChrome = {
  allDayHour: 7,
  labels: {
    due: 'Due',
    start: 'Start',
    end: 'End',
    dueTime: 'Time',
    zoneNote: 'Times are your own clock, Europe/Rome (UTC+02:00).',
    allDay: 'All day',
    tabDate: 'Date',
    tabDuration: 'Duration',
    quickToday: 'Today',
    quickTomorrow: 'Tomorrow',
    quickNextWeek: 'Next week',
    quickTonight: 'Tonight',
    previousMonth: 'Previous month',
    thisMonth: 'This month',
    nextMonth: 'Next month',
    reminder: 'Reminder',
    clear: 'Clear',
    ok: 'OK',
    repeat: 'Repeat',
    repeatEvery: 'Every',
    repeatOnDays: 'On these days',
    repeatMode: 'Repeats',
    repeatOnSchedule: 'On its date',
    repeatAfterCompletion: 'After I finish it',
    repeatEndsNever: 'Empty is never',
    repeatEndsOn: 'Ends on',
    repeatMaxOccurrences: 'How many times',
  },
};

const GLYPHS: SchedulePickerProps['glyphs'] = {
  quickToday: 'T',
  quickTomorrow: 'M',
  quickNextWeek: 'W',
  quickTonight: 'N',
  previousMonth: '<',
  thisMonth: 'o',
  nextMonth: '>',
  time: 'c',
  reminder: 'b',
  repeat: 'r',
  startDate: 's',
  endDate: 'e',
  allDay: 'd',
  chevron: '›',
  tick: '✓',
};

function props(over: Partial<SchedulePickerProps> = {}): SchedulePickerProps {
  return {
    calc: calcWithoutRepeat(),
    draft: blankDraft(),
    today: TODAY,
    chrome: CHROME,
    words: { noTime: 'No time', timeNotUnderstood: 'Not a time.', repeatCustom: 'Custom' },
    glyphs: GLYPHS,
    task: { canRepeat: false, milestone: false },
    hint: null,
    saving: false,
    focusTypedField: false,
    onQuickPick: () => {},
    onPickDay: () => {},
    onPickTime: () => true,
    onTypedTime: () => true,
    onTyping: () => {},
    onPickRepeat: () => {},
    onCustomOpen: () => {},
    onToggleWeekday: () => {},
    onCustomField: () => {},
    onToggleAllDay: () => {},
    onClear: () => {},
    onOk: () => {},
    ...over,
  };
}

describe('SchedulePicker with a calc a core client could actually build', () => {
  it('renders when the task cannot repeat, with none of the five repeat members present', () => {
    render(<SchedulePicker {...props()} />);

    expect(screen.getByTestId('schedule-panel')).toBeTruthy();
    expect(screen.queryByTestId('schedule-panel-row-repeat')).toBeNull();
    // Nothing else the task can answer should disappear along with it.
    expect(screen.getByTestId('schedule-panel-row-time')).toBeTruthy();
  });

  /**
   * ⚠️ THE ONE THE `!` COULD NOT SURVIVE. `canRepeat` is the TASK's fact and
   * says nothing about what this host can compute, so the two have to be read
   * together — an editable top-level task reaches a repeat-less calculator
   * with `canRepeat: true` on the first day the desktop mounts this panel.
   * Both spellings are here because the old comment blamed milestones: the
   * milestone drops the TAB STRIP and keeps the repeat row, which is exactly
   * why the strip's own question cannot stand in for this one.
   */
  it.each([
    ['an ordinary top-level task', false],
    ['a top-level milestone, whose tab strip goes but whose repeat row does not', true],
  ])('draws no repeat row for %s the reader may repeat but this calc cannot', (_name, milestone) => {
    render(
      <SchedulePicker
        {...props({ task: { canRepeat: true, milestone } })}
      />
    );

    expect(screen.getByTestId('schedule-panel')).toBeTruthy();
    expect(screen.queryByTestId('schedule-panel-row-repeat')).toBeNull();
    expect(screen.getByTestId('schedule-panel-row-time')).toBeTruthy();
    // The strip is the milestone's question and it is a different one.
    expect(screen.queryByTestId('schedule-panel-tabs') === null).toBe(milestone);
  });
});
