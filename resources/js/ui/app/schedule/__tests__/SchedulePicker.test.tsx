/**
 * `SchedulePicker` — the frame: two tabs, four quick picks, seven rows, a hint
 * line and two buttons, over a draft it does not own.
 *
 * The census items asserted here: §16.11a (exactly one panel, by attribute),
 * §16.11b (four quick picks including Tonight), §16.11c's tab-strip half
 * (←/→/Home/End), §16.11e (no tab strip at all on a milestone), §16.11h's
 * §16.11i
 * (the hint line, in red, and only when there is one) and §16.11j's first two
 * steps (the custom pane, then the layer, then nothing left to close).
 *
 * ⚠️ AND THE ONE THING THAT IS NOT A CENSUS ITEM BUT IS THE REASON THE PANEL
 * LOOKS THE WAY IT DOES: three calendars are mounted and two are hidden. A
 * single calendar moved between those places would be a node the browser
 * re-parents mid-interaction, which loses focus and scroll with it.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  SchedulePicker,
  type SchedulePickerChrome,
  type SchedulePickerHandle,
  type SchedulePickerProps,
} from '../SchedulePicker';
import { TODAY, blankDraft, fakeCalc } from './calc';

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
    calc: fakeCalc(),
    draft: blankDraft(),
    today: TODAY,
    chrome: CHROME,
    words: { noTime: 'No time', timeNotUnderstood: 'Not a time.', repeatCustom: 'Custom' },
    glyphs: GLYPHS,
    task: { canRepeat: true, milestone: false },
    hint: null,
    saving: false,
    focusTypedField: false,
    onQuickPick: vi.fn(),
    onPickDay: vi.fn(),
    onPickTime: vi.fn(() => true),
    onTypedTime: vi.fn(() => true),
    onTyping: vi.fn(),
    onPickRepeat: vi.fn(),
    onCustomOpen: vi.fn(),
    onToggleWeekday: vi.fn(),
    onCustomField: vi.fn(),
    onToggleAllDay: vi.fn(),
    onClear: vi.fn(),
    onOk: vi.fn(),
    ...over,
  };
}

function value(row: string): string {
  return screen.getByTestId(`schedule-panel-row-${row}-value`).textContent ?? '';
}

describe('SchedulePicker', () => {
  /**
   * §16.11a. The drawer's singleton `[data-schedule-pop]` is in the DOM of
   * every Inertia page, so the QA count is over both spellings — and it counts
   * zero on a working page unless this attribute is here.
   */
  it('marks itself as the React panel, once', () => {
    const { container } = render(<SchedulePicker {...props()} />);

    expect(container.querySelectorAll('[data-schedule-panel-react]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-schedule-pop]')).toHaveLength(0);
    expect(screen.getByTestId('schedule-panel').getAttribute('role')).toBe('dialog');
  });

  it('mounts three calendars and moves none of them', () => {
    render(<SchedulePicker {...props()} />);

    expect(screen.getByTestId('schedule-panel-cal-due')).toBeTruthy();
    expect(screen.getByTestId('schedule-panel-cal-start')).toBeTruthy();
    expect(screen.getByTestId('schedule-panel-cal-end')).toBeTruthy();
  });

  it('draws four quick picks and reports the one pressed by name', () => {
    const onQuickPick = vi.fn();
    const { container } = render(<SchedulePicker {...props({ onQuickPick })} />);

    expect(container.querySelectorAll('[data-testid^="schedule-panel-quick-"]')).toHaveLength(4);

    // ⚠️ Tonight is today at six, even at seven — the calculator's rule, and
    // all this file may do is name it.
    fireEvent.click(screen.getByTestId('schedule-panel-quick-tonight'));

    expect(onQuickPick).toHaveBeenCalledWith('tonight');
  });

  it('takes the due calendar to the month a quick pick landed in', () => {
    const { rerender } = render(<SchedulePicker {...props({ draft: blankDraft() })} />);

    fireEvent.click(screen.getByTestId('schedule-panel-cal-due-next'));
    expect(screen.getByTestId('schedule-panel-cal-due-month').textContent).toBe('2026-10');

    fireEvent.click(screen.getByTestId('schedule-panel-quick-today'));
    rerender(<SchedulePicker {...props({ draft: blankDraft({ due_date: TODAY }) })} />);

    expect(screen.getByTestId('schedule-panel-cal-due-month').textContent).toBe('2026-09');
  });

  it('shows the Date tab first and keeps the Duration panel out of the way', () => {
    render(<SchedulePicker {...props()} />);

    expect(screen.getByTestId('schedule-panel-tab-date').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('schedule-panel-panel-duration').style.display).toBe('none');
  });

  /** §16.11e — the strip goes away rather than losing one tab. */
  it('draws no tab strip at all on a milestone', () => {
    render(<SchedulePicker {...props({ task: { canRepeat: true, milestone: true } })} />);

    expect(screen.queryByTestId('schedule-panel-tabs')).toBeNull();
    expect(screen.getByTestId('schedule-panel-panel-duration').style.display).toBe('none');
  });

  it('puts one tab in the tab order and moves along the strip with the arrows', () => {
    render(<SchedulePicker {...props()} />);

    const date = screen.getByTestId('schedule-panel-tab-date');
    const duration = screen.getByTestId('schedule-panel-tab-duration');

    expect(date.getAttribute('tabindex')).toBe('0');
    expect(duration.getAttribute('tabindex')).toBe('-1');

    fireEvent.keyDown(date, { key: 'ArrowRight' });

    // ⚠️ ARROWING SELECTS rather than only moving the focus: it matches the
    // mouse, where the tab you land on is the tab you get.
    expect(duration.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('schedule-panel-panel-date').style.display).toBe('none');
    expect(document.activeElement).toBe(duration);

    fireEvent.keyDown(duration, { key: 'Home' });
    expect(date.getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(date, { key: 'End' });
    expect(duration.getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(duration, { key: 'ArrowLeft' });
    expect(date.getAttribute('aria-selected')).toBe('true');
  });

  it('leaves a key the strip does not own alone', () => {
    render(<SchedulePicker {...props()} />);

    fireEvent.keyDown(screen.getByTestId('schedule-panel-tab-date'), { key: 'ArrowDown' });

    expect(screen.getByTestId('schedule-panel-tab-date').getAttribute('aria-selected')).toBe('true');
  });

  it('closes an open layer when the reader changes tab', () => {
    render(<SchedulePicker {...props({ draft: blankDraft({ due_date: TODAY }) })} />);

    fireEvent.click(screen.getByTestId('schedule-panel-row-time-open'));
    expect(screen.getByTestId('schedule-panel-times-time')).toBeTruthy();

    fireEvent.click(screen.getByTestId('schedule-panel-tab-duration'));
    expect(screen.queryByTestId('schedule-panel-times-time')).toBeNull();
  });

  it('greys the time row on a task with no day, and never the repeat row', () => {
    const { rerender } = render(<SchedulePicker {...props()} />);

    expect(screen.getByTestId('schedule-panel-row-time-open').getAttribute('aria-disabled')).toBe('true');
    // A rule with no date still starts somewhere — the service anchors it to
    // today — so refusing one until a day is picked would be this panel
    // inventing a rule the service does not have.
    expect(screen.getByTestId('schedule-panel-row-repeat-open').getAttribute('aria-disabled')).not.toBe('true');

    rerender(<SchedulePicker {...props({ draft: blankDraft({ due_date: TODAY }) })} />);

    expect(screen.getByTestId('schedule-panel-row-time-open').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('leaves out a row the task cannot answer at all', () => {
    render(<SchedulePicker {...props({ task: { canRepeat: false, milestone: false } })} />);

    expect(screen.queryByTestId('schedule-panel-row-repeat')).toBeNull();
    expect(screen.getByTestId('schedule-panel-row-time')).toBeTruthy();
  });

  it('says what each row is holding, and says nothing as an em dash', () => {
    render(
      <SchedulePicker
        {...props({
          draft: blankDraft({
            start_date: '2026-09-01',
            due_date: '2026-09-11',
            due_time: '09:30',
            duration_minutes: 60,
          }),
        })}
      />
    );

    expect(value('time')).toBe('09:30');
    expect(value('repeat')).toBe('Does not repeat');
    expect(value('start-date')).toBe('said:2026-09-01');
    expect(value('end-date')).toBe('said:2026-09-11');
    expect(value('end-time')).toBe('10:30');
  });

  it('shows an em dash on every row with nothing in it', () => {
    render(<SchedulePicker {...props()} />);

    expect(value('time')).toBe('—');
    expect(value('start-date')).toBe('—');
    expect(value('end-time')).toBe('—');
  });

  /** R2 of dev-docs/2026-09-25-multiple-task-reminders.md: reminders have their own cell beside Due. */
  it('has no reminder row', () => {
    render(<SchedulePicker {...props({ draft: blankDraft({ due_date: TODAY }) })} />);

    expect(screen.queryByTestId('schedule-panel-row-reminder')).toBeNull();
    expect(screen.queryByTestId('schedule-panel-reminders')).toBeNull();
  });

  it('closes the time layer on a pick the host took, and keeps it on one it did not', () => {
    const onPickTime = vi.fn(() => false);
    const { rerender } = render(
      <SchedulePicker {...props({ draft: blankDraft({ due_date: TODAY }), onPickTime })} />
    );

    fireEvent.click(screen.getByTestId('schedule-panel-row-time-open'));
    fireEvent.click(screen.getByTestId('schedule-panel-times-time-option-09:30'));

    expect(onPickTime).toHaveBeenCalledWith('time', '09:30');
    expect(screen.getByTestId('schedule-panel-times-time')).toBeTruthy();

    rerender(<SchedulePicker {...props({ draft: blankDraft({ due_date: TODAY }), onPickTime: vi.fn(() => true) })} />);

    fireEvent.click(screen.getByTestId('schedule-panel-times-time-option-09:30'));
    expect(screen.queryByTestId('schedule-panel-times-time')).toBeNull();
  });

  it('locks the end time until there is a clock to measure from', () => {
    const { rerender } = render(<SchedulePicker {...props({ draft: blankDraft({ due_date: TODAY }) })} />);

    expect(screen.getByTestId('schedule-panel-row-end-time-open').getAttribute('aria-disabled')).toBe('true');

    rerender(<SchedulePicker {...props({ draft: blankDraft({ due_date: TODAY, due_time: '09:00' }) })} />);

    expect(screen.getByTestId('schedule-panel-row-end-time-open').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('draws the All Day switch pressed when there is no clock, and dead when there is no day', () => {
    const { rerender } = render(<SchedulePicker {...props()} />);

    expect(screen.getByTestId('schedule-panel-allday').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('schedule-panel-allday').getAttribute('aria-pressed')).toBe('true');

    rerender(<SchedulePicker {...props({ draft: blankDraft({ due_date: TODAY, due_time: '09:00' }) })} />);

    expect(screen.getByTestId('schedule-panel-allday').getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByTestId('schedule-panel-allday'));
  });

  it('draws the hint only when the host has one, and paints a refusal differently', () => {
    const { rerender } = render(<SchedulePicker {...props()} />);

    expect(screen.queryByTestId('schedule-panel-hint')).toBeNull();

    rerender(<SchedulePicker {...props({ hint: { text: 'Times apply to the day it is due.', refusal: false } })} />);

    const note = screen.getByTestId('schedule-panel-hint').getAttribute('style');

    rerender(<SchedulePicker {...props({ hint: { text: 'The end cannot be before the start.', refusal: true } })} />);

    const refusal = screen.getByTestId('schedule-panel-hint');

    expect(refusal.textContent).toBe('The end cannot be before the start.');
    expect(refusal.getAttribute('style')).not.toBe(note);
  });

  /**
   * ⚠️ THE SERVER'S SENTENCE, DRAWN WHOLE. `zoneNote` names the zone the
   * reader's times are actually in — `ScheduleChrome` builds it from
   * `HostClock::nowFor()` — so the one thing this file can get wrong is
   * failing to draw it, or composing something of its own beside it.
   */
  it('always names the reader’s own clock, in the muted hint idiom', () => {
    render(<SchedulePicker {...props()} />);

    const note = screen.getByTestId('schedule-panel-zone-note');

    expect(note.textContent).toBe(CHROME.labels.zoneNote);
  });

  /**
   * ⚠️ A NOTE IS NOT A REFUSAL, and a reader cannot be asked to tell them
   * apart by reading. The zone line wears `hint`; a refusal wears
   * `hint` + `hintRefusal`, which is `--brick`.
   */
  it('paints the zone note as a note and never as a refusal', () => {
    render(<SchedulePicker {...props({ hint: { text: 'The end cannot be before the start.', refusal: true } })} />);

    expect(screen.getByTestId('schedule-panel-zone-note').getAttribute('style')).not.toBe(
      screen.getByTestId('schedule-panel-hint').getAttribute('style')
    );
  });

  /**
   * ⚠️ ONE LINE, NOT ONE PER TAB. Both tabpanels stay mounted, so a note
   * rendered inside each would be in the DOM twice and read twice by a screen
   * reader — and would still be invisible on whichever tab was hidden.
   */
  it('draws the zone note once for both tabs', () => {
    const { container } = render(<SchedulePicker {...props()} />);

    expect(container.querySelectorAll('[data-testid="schedule-panel-zone-note"]')).toHaveLength(1);

    fireEvent.click(screen.getByTestId('schedule-panel-tab-duration'));

    expect(container.querySelectorAll('[data-testid="schedule-panel-zone-note"]')).toHaveLength(1);
    expect(screen.getByTestId('schedule-panel-zone-note').textContent).toBe(CHROME.labels.zoneNote);
  });

  it('stands OK down while a commit is in flight, and never Clear', () => {
    const onClear = vi.fn();

    render(<SchedulePicker {...props({ saving: true, onClear })} />);

    expect(screen.getByTestId('schedule-panel-ok').getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByTestId('schedule-panel-clear'));

    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('empties the panel’s own state when Clear is pressed', () => {
    render(<SchedulePicker {...props({ draft: blankDraft({ due_date: TODAY }) })} />);

    fireEvent.click(screen.getByTestId('schedule-panel-row-time-open'));
    expect(screen.getByTestId('schedule-panel-times-time')).toBeTruthy();

    fireEvent.click(screen.getByTestId('schedule-panel-clear'));
    expect(screen.queryByTestId('schedule-panel-times-time')).toBeNull();
  });

  it('reports OK once and only when pressed', () => {
    const onOk = vi.fn();

    render(<SchedulePicker {...props({ onOk })} />);

    fireEvent.click(screen.getByTestId('schedule-panel-ok'));

    expect(onOk).toHaveBeenCalledTimes(1);
  });

  /**
   * §16.11j's first two steps. The third — closing the panel — and the fourth
   * — not closing the drawer behind it — are the host's, and this is the answer
   * it drives them from.
   */
  it('unwinds Escape innermost first: the custom pane, then the layer, then nothing', () => {
    const handle = createRef<SchedulePickerHandle>();

    render(<SchedulePicker {...props({ handle })} />);

    // The host calls this from inside a keypress, so each step is one act.
    const escape = (): boolean | undefined => {
      let closed: boolean | undefined;

      act(() => {
        closed = handle.current?.closeInnerLayer();
      });

      return closed;
    };

    expect(escape()).toBe(false);

    fireEvent.click(screen.getByTestId('schedule-panel-row-repeat-open'));
    fireEvent.click(screen.getByTestId('schedule-panel-repeat-choice-custom'));
    expect(screen.getByTestId('schedule-panel-repeat-custom')).toBeTruthy();

    expect(escape()).toBe(true);
    expect(screen.queryByTestId('schedule-panel-repeat-custom')).toBeNull();
    expect(screen.getByTestId('schedule-panel-repeat')).toBeTruthy();

    expect(escape()).toBe(true);
    expect(screen.queryByTestId('schedule-panel-repeat')).toBeNull();

    expect(escape()).toBe(false);
  });

  it('tells the host when the custom pane opens, so a rule can be seeded for it', () => {
    const onCustomOpen = vi.fn();

    render(<SchedulePicker {...props({ onCustomOpen })} />);

    fireEvent.click(screen.getByTestId('schedule-panel-row-repeat-open'));
    fireEvent.click(screen.getByTestId('schedule-panel-repeat-choice-custom'));

    expect(onCustomOpen).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByTestId('schedule-panel-repeat-choice-custom'));

    expect(onCustomOpen).toHaveBeenLastCalledWith(false);
  });

  it('closes the repeat layer on a preset and folds the custom pane away with it', () => {
    const onPickRepeat = vi.fn();

    render(<SchedulePicker {...props({ onPickRepeat })} />);

    fireEvent.click(screen.getByTestId('schedule-panel-row-repeat-open'));
    fireEvent.click(screen.getByTestId('schedule-panel-repeat-choice-custom'));
    fireEvent.click(screen.getByTestId('schedule-panel-repeat-choice-daily'));

    expect(onPickRepeat).toHaveBeenCalledWith('daily');
    expect(screen.queryByTestId('schedule-panel-repeat')).toBeNull();
  });

  it('reports a day from whichever calendar drew it', () => {
    const onPickDay = vi.fn();

    render(<SchedulePicker {...props({ onPickDay })} />);

    fireEvent.click(screen.getByTestId('schedule-panel-cal-due-day-2026-09-23'));
    expect(onPickDay).toHaveBeenCalledWith('due', '2026-09-23');

    fireEvent.click(screen.getByTestId('schedule-panel-tab-duration'));
    fireEvent.click(screen.getByTestId('schedule-panel-row-start-date-open'));
    fireEvent.click(screen.getByTestId('schedule-panel-cal-start-day-2026-09-02'));
    expect(onPickDay).toHaveBeenCalledWith('start', '2026-09-02');

    // ⚠️ THE "END DATE" CALENDAR SETS THE DUE DATE — one draft asked twice.
    fireEvent.click(screen.getByTestId('schedule-panel-row-end-date-open'));
    fireEvent.click(screen.getByTestId('schedule-panel-cal-end-day-2026-09-30'));
    expect(onPickDay).toHaveBeenCalledWith('end', '2026-09-30');
  });

  /**
   * The month is where the reader has got to in the year, and it lives inside
   * the calendar — so a layer that unmounted its grid would send them back to
   * the due date's own month every time they closed the row.
   */
  it('keeps a duration calendar’s month across a close and a reopen', () => {
    render(<SchedulePicker {...props()} />);

    fireEvent.click(screen.getByTestId('schedule-panel-tab-duration'));
    fireEvent.click(screen.getByTestId('schedule-panel-row-start-date-open'));
    fireEvent.click(screen.getByTestId('schedule-panel-cal-start-next'));

    expect(screen.getByTestId('schedule-panel-cal-start-month').textContent).toBe('2026-10');

    fireEvent.click(screen.getByTestId('schedule-panel-row-start-date-open'));
    fireEvent.click(screen.getByTestId('schedule-panel-row-start-date-open'));

    expect(screen.getByTestId('schedule-panel-cal-start-month').textContent).toBe('2026-10');
  });
});
