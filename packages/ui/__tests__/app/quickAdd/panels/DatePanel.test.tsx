/**
 * `DatePanel` — the quick-add box's date panel: the four quick picks, the
 * month grid, the Time/Duration/Repeat rows, and the clear button.
 *
 * ⚠️ EVERY CASE DRIVES THE REAL COMPONENT AND MUTATES THE CALL SITE. `labels`
 * carries each word as its own prop key (`quickToday: 'quickToday'`, the
 * `SearchOverlay.test.tsx` trick) so a sentence on screen that is not one of
 * those keys is a sentence this file hardcoded rather than one a prop
 * supplied.
 *
 * ⚠️ TWO ARMS FOR THE INERT-WITHOUT-A-DATE RULE, BECAUSE A SUITE THAT ONLY
 * PRESSES TIME AFTER SETTING A DATE WOULD NEVER PROVE THE LOCK EXISTS — that
 * is exactly how the batch brief says two states came back byte-identical
 * under a screenshot harness. `locked()`/`unlocked()` below assert both the
 * disabled arm and the working arm for Time and for Duration.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { monthGrid } from '../../../../components/app/quickAdd/quickAddCalc';
import type { Cell, Repeat } from '../../../../components/app/quickAdd/quickAddSpec';
import type { DatePanelProps } from '../../../../components/app/quickAdd/quickAddView';
import { DatePanel } from '../../../../components/app/quickAdd/panels/DatePanel';

const CELLS: Cell[] = monthGrid(2026, 9, '2026-09-17');

function labels(): DatePanelProps['labels'] {
  return {
    quickToday: 'quickToday',
    quickTonight: 'quickTonight',
    quickTomorrow: 'quickTomorrow',
    quickInAWeek: 'quickInAWeek',
    previousMonth: 'previousMonth',
    thisMonth: 'thisMonth',
    nextMonth: 'nextMonth',
    dueTime: 'dueTime',
    duration: 'duration',
    repeat: 'repeat',
    clearDate: 'clearDate',
    clearTime: 'clearTime',
    repeatDaily: 'repeatDaily',
    repeatWeekly: 'repeatWeekly',
    repeatMonthly: 'repeatMonthly',
    repeatYearly: 'repeatYearly',
    repeatWeekdays: 'repeatWeekdays',
    repeatNone: 'repeatNone',
    repeatUnavailable: 'repeatUnavailable',
  };
}

/**
 * `SearchOverlay.test.tsx`'s own stub: a glyph is a marked, empty span. The
 * channel is REQUIRED (`QuickAddIcon`'s own docblock), so this suite has to
 * hand one in — a panel that could be drawn without it is a panel free to
 * invent a Unicode stand-in, which is the defect that channel exists to stop.
 */
function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function baseProps(over: Partial<DatePanelProps> = {}): DatePanelProps {
  return {
    labels: labels(),
    icon,
    month: { year: 2026, month: 9 },
    monthLabel: 'September 2026',
    cells: CELLS,
    weekdays: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
    dueDate: null,
    dueTime: null,
    dueDuration: null,
    dueDateImplied: false,
    repeatRule: null,
    // ⚠️ NULL IS THE ORDINARY VALUE, NOT A PLACEHOLDER — see
    // `DatePanelProps.repeatText`. It is null for no rule AND for every rule
    // one of the five preset rows can tick; only a rule they cannot tick
    // carries the sentence's own words.
    repeatText: null,
    when: null,
    timeFaces: ['09:00', '09:30', '10:00'],
    lengths: [15, 30, 60],
    lengthLabel: (minutes) => `${minutes}m`,
    onOpenWhen: vi.fn(),
    onStepMonth: vi.fn(),
    onPickDay: vi.fn(),
    onPickQuickDay: vi.fn(),
    onPickTime: vi.fn(),
    onPickLength: vi.fn(),
    onPickRepeat: vi.fn(),
    onClearDate: vi.fn(),
    ...over,
  };
}

describe('DatePanel — the quick row', () => {
  it('draws the four quick picks in order, each labelled by its own prop', () => {
    render(<DatePanel {...baseProps()} />);

    const buttons = screen.getAllByTestId(/^date-panel-quick-/);

    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'quickToday',
      'quickTonight',
      'quickTomorrow',
      'quickInAWeek',
    ]);
  });

  it('fires "week" from the fourth button — "In 7 days", never "tomorrow"', () => {
    const onPickQuickDay = vi.fn();

    render(<DatePanel {...baseProps({ onPickQuickDay })} />);
    fireEvent.click(screen.getByTestId('date-panel-quick-week'));

    expect(onPickQuickDay).toHaveBeenCalledWith('week');
    expect(onPickQuickDay).not.toHaveBeenCalledWith('tomorrow');
  });

  it('fires the matching kind from each of the other three buttons', () => {
    const onPickQuickDay = vi.fn();

    render(<DatePanel {...baseProps({ onPickQuickDay })} />);
    fireEvent.click(screen.getByTestId('date-panel-quick-today'));
    fireEvent.click(screen.getByTestId('date-panel-quick-tonight'));
    fireEvent.click(screen.getByTestId('date-panel-quick-tomorrow'));

    expect(onPickQuickDay.mock.calls).toEqual([['today'], ['tonight'], ['tomorrow']]);
  });
});

describe('DatePanel — the calendar', () => {
  it('draws six week rows of forty-two cells, Monday first', () => {
    const { container } = render(<DatePanel {...baseProps()} />);

    expect(container.querySelectorAll('[role="row"]')).toHaveLength(6);
    expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(42);
  });

  it('calls onPickDay with the pressed cell\'s own ymd', () => {
    const onPickDay = vi.fn();
    const target = CELLS[12].ymd;

    render(<DatePanel {...baseProps({ onPickDay })} />);
    fireEvent.click(screen.getByTestId(`date-panel-cal-day-${target}`));

    expect(onPickDay).toHaveBeenCalledWith(target);
  });

  it('marks only the due date\'s own cell selected', () => {
    const chosen = CELLS[12].ymd;
    const other = CELLS[13].ymd;

    render(<DatePanel {...baseProps({ dueDate: chosen })} />);

    expect(screen.getByTestId(`date-panel-cal-day-${chosen}`).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId(`date-panel-cal-day-${other}`).getAttribute('aria-selected')).not.toBe('true');
  });

  it('draws the seven weekday heads it was given, in order, hidden from a screen reader', () => {
    render(<DatePanel {...baseProps({ weekdays: ['L', 'M', 'M', 'G', 'V', 'S', 'D'] })} />);

    expect(screen.getByTestId('date-panel-cal-weekdays').getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByTestId('date-panel-cal-weekdays').textContent).toBe('LMMGVSD');
  });

  /**
   * ⚠️ THE CONTAINER SPELLS THE MONTH, AND THIS PANEL PRINTS WHAT IT IS GIVEN.
   * `Intl` is Tier B (`ScheduleCalendar.tsx`'s own docblock), so a panel handed
   * only `{year, month}` can do no better than `09/2026` — which is what this
   * file used to draw, and is not what `.tasks-schedule-month` says. The
   * heading is a prop for the same reason the seven weekday heads are.
   */
  it('prints the month heading it was handed, verbatim, and never spells one itself', () => {
    const { rerender } = render(
      <DatePanel {...baseProps({ month: { year: 2026, month: 9 }, monthLabel: 'September 2026' })} />
    );

    expect(screen.getByTestId('date-panel-cal-month').textContent).toBe('September 2026');

    // The reader's own language, not English, and still printed verbatim.
    rerender(<DatePanel {...baseProps({ month: { year: 2026, month: 9 }, monthLabel: 'settembre 2026' })} />);
    expect(screen.getByTestId('date-panel-cal-month').textContent).toBe('settembre 2026');

    // Nothing to show is nothing shown — never `09/2026`, never a guess.
    rerender(<DatePanel {...baseProps({ month: null, monthLabel: '' })} />);
    expect(screen.getByTestId('date-panel-cal-month').textContent).toBe('');
  });

  /**
   * ⚠️ ROUND 4b-ii, FINDING 7. `CELLS` is built with `monthGrid(2026, 9,
   * '2026-09-17')`, so it already carries exactly one cell with `isToday:
   * true` — the fixture had this all along; nothing before this round ever
   * asked what the panel DREW for it. The cause of the defect this finding
   * names ("no cell is ever drawn as today") is store-side — `monthGrid()`
   * called with no `todayYmd` — and owned by another agent; this is this
   * file's own half: proving the render branch is right, and would fail
   * loudly if it stopped being reached.
   */
  it('rings the cell whose own isToday is true, and colours its number accent-deep — never a plain day', () => {
    const today = CELLS.find((cell) => cell.isToday);
    const plain = CELLS.find((cell) => !cell.isToday && cell.inMonth && cell.day !== today?.day);

    // Guards the fixture itself: if `monthGrid` ever stopped marking one cell
    // `isToday`, this fails here rather than the assertions below silently
    // comparing `undefined` to `undefined`.
    expect(today).toBeDefined();
    expect(plain).toBeDefined();

    render(<DatePanel {...baseProps()} />);

    const todayDisc = screen.getByTestId(`date-panel-cal-day-${today!.ymd}`).firstElementChild as HTMLElement;
    const plainDisc = screen.getByTestId(`date-panel-cal-day-${plain!.ymd}`).firstElementChild as HTMLElement;

    // `.tasks-schedule-day.is-today::before { box-shadow: inset 0 0 0 1px
    // var(--line-strong); }` (`app-drawer.css:3571`) — a ring is a
    // borderColor here, never a background (nothing is filled but the
    // SELECTED day — `app-drawer.css`'s own comment, "the only filled thing
    // in the panel").
    expect(getComputedStyle(todayDisc).borderColor).not.toBe(getComputedStyle(plainDisc).borderColor);
    expect(getComputedStyle(todayDisc).backgroundColor).toBe(getComputedStyle(plainDisc).backgroundColor);

    const todayText = todayDisc.firstElementChild as HTMLElement;
    const plainText = plainDisc.firstElementChild as HTMLElement;

    // `.tasks-schedule-day.is-today { color: var(--accent-deep); }`.
    expect(getComputedStyle(todayText).color).not.toBe(getComputedStyle(plainText).color);
  });

  it('drops the ring once today is also the chosen day — the fill answers, not the ring', () => {
    const today = CELLS.find((cell) => cell.isToday);

    expect(today).toBeDefined();

    render(<DatePanel {...baseProps({ dueDate: today!.ymd })} />);

    const disc = screen.getByTestId(`date-panel-cal-day-${today!.ymd}`).firstElementChild as HTMLElement;

    // `.tasks-schedule-day.is-selected::before { background: var(--accent);
    // box-shadow: none; }` (`app-drawer.css:3581-3584`) overrides the ring.
    expect(screen.getByTestId(`date-panel-cal-day-${today!.ymd}`).getAttribute('aria-selected')).toBe('true');
    expect(getComputedStyle(disc).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  });

  it('steps the month back, home and forward from its own three buttons', () => {
    const onStepMonth = vi.fn();

    render(<DatePanel {...baseProps({ onStepMonth })} />);
    fireEvent.click(screen.getByTestId('date-panel-cal-prev'));
    fireEvent.click(screen.getByTestId('date-panel-cal-home'));
    fireEvent.click(screen.getByTestId('date-panel-cal-next'));

    expect(onStepMonth.mock.calls).toEqual([[-1], [0], [1]]);
    expect(screen.getByTestId('date-panel-cal-prev').getAttribute('aria-label')).toBe('previousMonth');
    expect(screen.getByTestId('date-panel-cal-home').getAttribute('aria-label')).toBe('thisMonth');
    expect(screen.getByTestId('date-panel-cal-next').getAttribute('aria-label')).toBe('nextMonth');
  });
});

describe('DatePanel — Time and Duration are inert without a date', () => {
  it('locks Time with no date: greyed, and the press reaches nothing', () => {
    const onOpenWhen = vi.fn();

    render(<DatePanel {...baseProps({ dueDate: null, onOpenWhen })} />);

    const open = screen.getByTestId('date-panel-row-time-open');

    expect(open.getAttribute('aria-disabled')).toBe('true');
    expect(open.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(open);
    expect(onOpenWhen).not.toHaveBeenCalled();
  });

  it('unlocks Time once the sentence carries a date, and the press reaches onOpenWhen', () => {
    const onOpenWhen = vi.fn();

    render(<DatePanel {...baseProps({ dueDate: '2026-09-20', onOpenWhen })} />);

    const open = screen.getByTestId('date-panel-row-time-open');

    expect(open.getAttribute('aria-disabled')).not.toBe('true');
    fireEvent.click(open);
    expect(onOpenWhen).toHaveBeenCalledWith('time');
  });

  it('locks Duration with a date but no time', () => {
    const onOpenWhen = vi.fn();

    render(<DatePanel {...baseProps({ dueDate: '2026-09-20', dueTime: null, onOpenWhen })} />);

    const open = screen.getByTestId('date-panel-row-length-open');

    expect(open.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(open);
    expect(onOpenWhen).not.toHaveBeenCalled();
  });

  it('unlocks Duration once the sentence carries a date AND a time', () => {
    const onOpenWhen = vi.fn();

    render(<DatePanel {...baseProps({ dueDate: '2026-09-20', dueTime: '09:00', onOpenWhen })} />);

    const open = screen.getByTestId('date-panel-row-length-open');

    expect(open.getAttribute('aria-disabled')).not.toBe('true');
    fireEvent.click(open);
    expect(onOpenWhen).toHaveBeenCalledWith('length');
  });

  it('never locks Repeat, dated or not', () => {
    const onOpenWhen = vi.fn();

    render(<DatePanel {...baseProps({ dueDate: null, onOpenWhen })} />);

    const open = screen.getByTestId('date-panel-row-repeat-open');

    expect(open.getAttribute('aria-disabled')).not.toBe('true');
    fireEvent.click(open);
    expect(onOpenWhen).toHaveBeenCalledWith('repeat');
  });
});

describe('DatePanel — the three rows say whether they are open', () => {
  it('carries aria-expanded on all three, true only for the open one', () => {
    render(<DatePanel {...baseProps({ dueDate: '2026-09-20', dueTime: '09:00', when: 'length' })} />);

    expect(screen.getByTestId('date-panel-row-time-open').getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('date-panel-row-length-open').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('date-panel-row-repeat-open').getAttribute('aria-expanded')).toBe('false');
  });
});

describe('DatePanel — the Time layer', () => {
  it('opens with the given faces, ticks the chosen one, and calls onPickTime on press', () => {
    const onPickTime = vi.fn();

    render(
      <DatePanel
        {...baseProps({
          dueDate: '2026-09-20',
          dueTime: '09:30',
          when: 'time',
          timeFaces: ['09:00', '09:30', '10:00'],
          onPickTime,
        })}
      />
    );

    expect(screen.getByTestId('date-panel-times-option-09:30').getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('date-panel-times-option-09:00').getAttribute('aria-current')).not.toBe('true');

    fireEvent.click(screen.getByTestId('date-panel-times-option-10:00'));
    expect(onPickTime).toHaveBeenCalledWith('10:00');
  });

  it('shows the chosen time as the row\'s own value', () => {
    render(<DatePanel {...baseProps({ dueDate: '2026-09-20', dueTime: '14:30' })} />);

    expect(screen.getByTestId('date-panel-row-time-value').textContent).toBe('14:30');
  });

  it('reads 12h in both the row value and the option list when timeFormat is 12h — plan D9/D10, the wire value is untouched', () => {
    const onPickTime = vi.fn();

    render(
      <DatePanel
        {...baseProps({
          dueDate: '2026-09-20',
          dueTime: '14:30',
          when: 'time',
          timeFaces: ['09:00', '14:30'],
          timeFormat: '12h',
          onPickTime,
        })}
      />
    );

    expect(screen.getByTestId('date-panel-row-time-value').textContent).toBe('2:30 PM');
    expect(screen.getByTestId('date-panel-times-option-14:30').textContent).toContain('2:30 PM');

    // The testID and onPick argument stay the wire's own `H:i` — only the
    // drawn label changes.
    fireEvent.click(screen.getByTestId('date-panel-times-option-09:00'));
    expect(onPickTime).toHaveBeenCalledWith('09:00');
  });
});

describe('DatePanel — the Duration layer', () => {
  it('opens with the given lengths, reads each through lengthLabel, and calls onPickLength on press', () => {
    const onPickLength = vi.fn();

    render(
      <DatePanel
        {...baseProps({
          dueDate: '2026-09-20',
          dueTime: '09:00',
          dueDuration: 30,
          when: 'length',
          lengths: [15, 30, 60],
          lengthLabel: (m) => `${m} minutes`,
          onPickLength,
        })}
      />
    );

    expect(screen.getByTestId('date-panel-lengths-option-30').textContent).toBe('30 minutes');
    expect(screen.getByTestId('date-panel-lengths-option-30').getAttribute('aria-current')).toBe('true');

    fireEvent.click(screen.getByTestId('date-panel-lengths-option-60'));
    expect(onPickLength).toHaveBeenCalledWith(60);
  });
});

describe('DatePanel — the Repeat layer', () => {
  it('offers the five rules and "does not repeat" last, in that order', () => {
    render(<DatePanel {...baseProps({ when: 'repeat' })} />);

    const rows = screen.getAllByTestId(/^date-panel-repeats-option-/);

    expect(rows.map((row) => row.textContent)).toEqual([
      'repeatDaily',
      'repeatWeekly',
      'repeatMonthly',
      'repeatYearly',
      'repeatWeekdays',
      'repeatNone',
    ]);
  });

  it('ticks the row a plain weekly rule resolves to', () => {
    const rule: Repeat = { frequency: 'weekly', interval: 1, weekdays: [] };

    render(<DatePanel {...baseProps({ when: 'repeat', repeatRule: rule })} />);

    expect(screen.getByTestId('date-panel-repeats-option-weekly').getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('date-panel-repeats-option-none').getAttribute('aria-current')).not.toBe('true');
  });

  it('ticks "does not repeat" when there is no rule', () => {
    render(<DatePanel {...baseProps({ when: 'repeat', repeatRule: null })} />);

    expect(screen.getByTestId('date-panel-repeats-option-none').getAttribute('aria-current')).toBe('true');
  });

  it('calls onPickRepeat with the kind for a known row, and null for "does not repeat"', () => {
    const onPickRepeat = vi.fn();

    render(<DatePanel {...baseProps({ when: 'repeat', onPickRepeat })} />);
    fireEvent.click(screen.getByTestId('date-panel-repeats-option-daily'));
    fireEvent.click(screen.getByTestId('date-panel-repeats-option-none'));

    expect(onPickRepeat.mock.calls).toEqual([['daily'], [null]]);
  });

  /**
   * ⚠️ ROUND 4b-ii, FINDING 6. `box.ts:3364`'s `repeatSaid()` answers in two
   * voices: the product's translated label for a rule one of the five rows
   * can tick, and the READER's own words — `input.value.slice(mark.start,
   * mark.end)` — for everything else. This panel had only the first, so
   * "every 2 weeks" read as "Every week" and the interval vanished from the
   * one place the reader could check it. `repeatText` is the second voice.
   */
  describe('the repeat row s face', () => {
    it('prefers the sentence s own words for a rule the rows cannot tick', () => {
      const rule: Repeat = { frequency: 'weekly', interval: 2, weekdays: [] };

      render(<DatePanel {...baseProps({ repeatRule: rule, repeatText: 'every 2 weeks' })} />);

      expect(screen.getByTestId('date-panel-row-repeat-value').textContent).toBe('every 2 weeks');
    });

    /**
     * ⚠️ THE CASE THAT PROVES A COMPOSED STRING WOULD BE WRONG.
     * `quick_add_words.every` is `every|each` (`lang/en/app.php`), so a reader
     * may have typed either — and anything built HERE out of `rule.interval`
     * plus a label word would hand back the other one, rewording them in
     * their own sentence. Only the slice can answer this.
     */
    it('reads back "each 2 weeks" verbatim, not a phrase rebuilt from the rule', () => {
      const rule: Repeat = { frequency: 'weekly', interval: 2, weekdays: [] };

      render(<DatePanel {...baseProps({ repeatRule: rule, repeatText: 'each 2 weeks' })} />);

      const said = screen.getByTestId('date-panel-row-repeat-value').textContent;

      expect(said).toBe('each 2 weeks');
      expect(said).not.toContain('every');
      expect(said).not.toContain('repeatWeekly');
    });

    /**
     * ⚠️ THE PRESET ROWS ARE THE OTHER VOICE, AND THE RULE DECIDES, NOT THE
     * TEXT. `box.ts:3372` answers `t(known.key)` for a rule `repeatKindOf()`
     * recognises — so an Italian reader who typed `each week` reads "Ogni
     * settimana" back, not their own English. A panel that preferred the
     * slice unconditionally would hand them the English.
     */
    it('says the translated label for a preset rule, even if a slice is handed in anyway', () => {
      const rule: Repeat = { frequency: 'weekly', interval: 1, weekdays: [] };

      render(<DatePanel {...baseProps({ repeatRule: rule, repeatText: 'each week' })} />);

      expect(screen.getByTestId('date-panel-row-repeat-value').textContent).toBe('repeatWeekly');
    });

    it('says nothing at all when there is no rule, whatever the text says', () => {
      render(<DatePanel {...baseProps({ repeatRule: null, repeatText: 'every 2 weeks' })} />);

      expect(screen.getByTestId('date-panel-row-repeat-value').textContent).toBe('');
    });

    /**
     * The last resort — a rule the rows cannot tick that the reader never
     * typed (a picker wrote it), so there is no mark to slice. `box.ts` says
     * `''` there; the bare frequency word is more than that and is what this
     * panel has always fallen back to.
     */
    it('falls back to the bare frequency word when no slice is available', () => {
      const rule: Repeat = { frequency: 'weekly', interval: 2, weekdays: [] };

      render(<DatePanel {...baseProps({ repeatRule: rule, repeatText: null })} />);

      expect(screen.getByTestId('date-panel-row-repeat-value').textContent).toBe('repeatWeekly');
    });
  });
});

describe('DatePanel — the clear button', () => {
  it('is absent with no date at all', () => {
    render(<DatePanel {...baseProps({ dueDate: null, repeatRule: null })} />);

    expect(screen.queryByTestId('date-panel-clear')).toBeNull();
  });

  it('reads "clear the date" for an explicit date with no repeat rule', () => {
    render(<DatePanel {...baseProps({ dueDate: '2026-09-20', repeatRule: null })} />);

    expect(screen.getByTestId('date-panel-clear').textContent).toBe('clearDate');
  });

  /**
   * ⚠️ `dueDateImplied`, NOT "A REPEAT RULE IS SET". `box.ts`'s `drawDayClear()`
   * reads the parse's own flag: a date the rule IMPLIED has no span in the
   * sentence, so there is nothing there to clear and the button offers the hour
   * instead. An earlier draft of this panel had no such prop and stood a proxy
   * in its place — "a repeat rule alongside a date" — which is wrong for every
   * dated sentence that also repeats. The two cases below are that proxy's own
   * two mistakes, kept as cases because a passing proxy is how it survived.
   */
  it('reads "clear the time" for a date the repeat rule implied, once an hour is on it', () => {
    const rule: Repeat = { frequency: 'daily', interval: 1, weekdays: [] };

    render(
      <DatePanel
        {...baseProps({
          dueDate: '2026-09-20',
          dueTime: '09:00',
          dueDateImplied: true,
          repeatRule: rule,
        })}
      />
    );

    expect(screen.getByTestId('date-panel-clear').textContent).toBe('clearTime');
  });

  it('still reads "clear the date" for a date the reader SAID, repeat rule or not', () => {
    const rule: Repeat = { frequency: 'weekly', interval: 1, weekdays: [] };

    // "monday every week" — an explicit day AND a rule. The proxy read this as
    // implied and offered to clear a time the sentence does not carry.
    render(
      <DatePanel
        {...baseProps({
          dueDate: '2026-09-21',
          dueTime: null,
          dueDateImplied: false,
          repeatRule: rule,
        })}
      />
    );

    expect(screen.getByTestId('date-panel-clear').textContent).toBe('clearDate');
  });

  it('draws no clear button for an implied date carrying no hour — there is nothing to take out', () => {
    const rule: Repeat = { frequency: 'daily', interval: 1, weekdays: [] };

    render(
      <DatePanel
        {...baseProps({
          dueDate: '2026-09-20',
          dueTime: null,
          dueDateImplied: true,
          repeatRule: rule,
        })}
      />
    );

    expect(screen.queryByTestId('date-panel-clear')).toBeNull();
  });

  it('calls onClearDate on press', () => {
    const onClearDate = vi.fn();

    render(<DatePanel {...baseProps({ dueDate: '2026-09-20', onClearDate })} />);
    fireEvent.click(screen.getByTestId('date-panel-clear'));

    expect(onClearDate).toHaveBeenCalled();
  });
});
