// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('react-native', async () => ({
  ...await import('@piju/ui'),
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
const { app, wheel } = vi.hoisted(() => ({ app: { locale: 'en', first: 1 as 1 | 6 | 7, clockFormat: '24h' as '24h' | '12h' }, wheel: { at: [7, 30] } }));
vi.mock('../state', () => ({ useApp: () => ({ locale: app.locale, first: app.first, clockFormat: app.clockFormat }) }));
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
// The native wheel: one press "turns" it to `wheel.at` (07:30 unless a test sets it), the way `onValueChange` reports a turn.
vi.mock('@expo/ui/community/datetime-picker', () => ({
  DateTimePicker: ({ onValueChange }: { onValueChange: (e: unknown, d: Date) => void }) => <button data-testid="time-wheel" onClick={() => onValueChange({}, new Date(2000, 0, 1, wheel.at[0], wheel.at[1]))}>wheel</button>,
}));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: {} }));
vi.mock('../parts', () => ({ Button: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button>, Chip: ({ label, onPress }: { label: string; onPress?: () => void }) => <button disabled={!onPress} onClick={onPress}>{label}</button> }));
vi.mock('../theme', () => ({ colour: {}, radius: {}, space: {}, text: {}, themed: () => ({}) }));
// Fix round: `WhenSheet` now draws its head through the shared `SheetHeader`
// (`./SheetHeader`), which pulls in `Chrome` from `../surface` — its own
// native material ladder, `surface.test.tsx`'s to prove.
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
import { WhenSheet } from '../sheets/WhenSheet';
import { dayShortcuts } from '@piju/core/when/pick';
import { isoWeekdayOf } from '@piju/core/when/calendar';
import { strings } from '../strings';
import { scheduleLabels } from '@piju/ui/schedule-labels';
import { palette, defaultAccent } from '@piju/ui/palette';
const today = '2026-09-21';
const cardValue = { due_date: today, due_time: '00:00', duration_minutes: 45 };
afterEach(() => { cleanup(); app.locale = 'en'; app.first = 1; app.clockFormat = '24h'; wheel.at = [7, 30]; });

/** The time row's own Pick chip, beside its 09:00 preset (the length row has one too). */
function pickTime(): void {
  fireEvent.click(within(screen.getByText('09:00', { selector: 'button' }).parentElement as HTMLElement).getByText(strings.pick));
}

/** The round ✓, by its accessible name — `strings.save`, reused as the commit label. */
function tapCommit(): void {
  fireEvent.click(screen.getByRole('button', { name: strings.save }));
}

it('selecting a day writes nothing until the ✓ commits it', async () => {
  const onSet = vi.fn(); const onClose = vi.fn();
  render(<WhenSheet value={cardValue} today={today} onSet={onSet} onClose={onClose} />);
  fireEvent.click(screen.getByText(dayShortcuts(today)[1].label));
  expect(onSet).not.toHaveBeenCalled();
  await act(async () => tapCommit());
  expect(onSet).toHaveBeenCalledWith({ due_date: '2026-09-22' });
  expect(onClose).toHaveBeenCalledOnce();
});

/** Fix round: `SheetHeader`'s own convention — dimmed and unpressable until something actually changed. */
it('the ✓ is disabled until something changes, then enabled', async () => {
  const onSet = vi.fn(); const onClose = vi.fn();
  render(<WhenSheet value={cardValue} today={today} onSet={onSet} onClose={onClose} />);

  const ok = () => screen.getByRole('button', { name: strings.save });

  expect(ok().hasAttribute('disabled')).toBe(true);
  fireEvent.click(ok());
  expect(onSet).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText(dayShortcuts(today)[1].label));
  expect(ok().hasAttribute('disabled')).toBe(false);

  await act(async () => tapCommit());
  expect(onSet).toHaveBeenCalledWith({ due_date: '2026-09-22' });
});

it('the ✕ closes with no write at all', () => {
  const onSet = vi.fn(); const onClose = vi.fn();
  render(<WhenSheet value={cardValue} today={today} onSet={onSet} onClose={onClose} />);
  fireEvent.click(screen.getByText(dayShortcuts(today)[1].label));
  fireEvent.click(screen.getByRole('button', { name: strings.cancel }));
  expect(onSet).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
});

/** D6/D10: the "Next week" shortcut anchors off the reader's own first day, `today` (2026-09-21) being a Monday. */
it('the Next week shortcut follows a Sunday-start reader’s own week, not Monday’s', async () => {
  app.first = 7;
  const onSet = vi.fn(); const onClose = vi.fn();
  render(<WhenSheet value={cardValue} today={today} onSet={onSet} onClose={onClose} />);
  fireEvent.click(screen.getByText('Next week'));
  await act(async () => tapCommit());
  // A Monday-start reader (the default, every other test here) lands one day later, on 2026-10-05.
  expect(onSet).toHaveBeenCalledWith({ due_date: '2026-10-04' });
});

/** D9: the fixed 9am/2pm presets read as the reader's own clock, never the stored `H:i`. */
it('dateOnly draws a day and nothing else: no Duration segment, no time, no repeat', async () => {
  const onSet = vi.fn();
  render(<WhenSheet value={{ due_date: null, due_time: null, duration_minutes: null }} today={today} onSet={onSet} onRepeat={vi.fn()} onClose={() => {}} dateOnly />);

  expect(screen.queryByText(strings.whenTabDuration)).toBeNull();
  expect(screen.queryByText(strings.at)).toBeNull();
  expect(screen.queryByTestId('when-repeat')).toBeNull();
  fireEvent.click(screen.getByText(dayShortcuts(today)[1].label));
  await act(async () => tapCommit());
  expect(onSet).toHaveBeenCalledWith({ due_date: '2026-09-22' });
});

it('shows the time presets as 9:00 AM / 2:00 PM for a 12h-clock reader', () => {
  app.clockFormat = '12h';
  const onSet = vi.fn(); const onClose = vi.fn();
  render(<WhenSheet value={cardValue} today={today} onSet={onSet} onClose={onClose} />);
  fireEvent.click(screen.getByText(strings.at));
  expect(screen.getByText('9:00 AM')).toBeTruthy();
  expect(screen.getByText('2:00 PM')).toBeTruthy();
  expect(screen.queryByText('09:00')).toBeNull();
});

it('✓ right after the wheel turns commits the time it shows, with no extra step', async () => {
  const onSet = vi.fn();
  render(<WhenSheet value={{ due_date: today, due_time: null, duration_minutes: null }} today={today} onSet={onSet} onClose={() => {}} />);
  fireEvent.click(screen.getByText(strings.at));
  fireEvent.click(screen.getByText(strings.pick, { selector: 'button' }));
  fireEvent.click(screen.getByTestId('time-wheel'));
  await act(async () => tapCommit());
  expect(onSet).toHaveBeenCalledWith({ due_time: '07:30' });
});

it('the ✕ or All day while the wheel is out closes it: the next Pick shows it again', () => {
  render(<WhenSheet value={{ due_date: today, due_time: '09:00', duration_minutes: null }} today={today} onSet={vi.fn()} onClose={() => {}} />);
  const pick = pickTime;

  fireEvent.click(screen.getByText(strings.at));
  pick();
  expect(screen.queryByTestId('time-wheel')).not.toBeNull();

  fireEvent.click(screen.getAllByRole('button', { name: strings.whenClear })[0]);
  expect(screen.queryByTestId('time-wheel')).toBeNull();
  pick();
  expect(screen.queryByTestId('time-wheel')).not.toBeNull();

  fireEvent.click(screen.getByText(strings.allDay));
  expect(screen.queryByTestId('time-wheel')).toBeNull();
  pick();
  expect(screen.queryByTestId('time-wheel')).not.toBeNull();
});

it('waits for durable acceptance and ignores duplicate submission', async () => {
  let accept!: () => void;
  const onSet = vi.fn(() => new Promise<void>(resolve => { accept = resolve; })); const onClose = vi.fn();
  render(<WhenSheet value={cardValue} today={today} onSet={onSet} onClose={onClose} />);
  fireEvent.click(screen.getByText(dayShortcuts(today)[1].label));
  act(() => { tapCommit(); tapCommit(); });
  expect(onSet).toHaveBeenCalledOnce(); expect(onClose).not.toHaveBeenCalled();
  await act(async () => accept()); expect(onClose).toHaveBeenCalledOnce();
});

it('retains a failed date selection for retry and reports failure', async () => {
  const onSet = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce(undefined); const onClose = vi.fn();
  render(<WhenSheet value={cardValue} today={today} onSet={onSet} onClose={onClose} />);
  fireEvent.click(screen.getByText(dayShortcuts(today)[1].label));
  await act(async () => tapCommit());
  expect(onClose).not.toHaveBeenCalled(); expect(screen.getByText(scheduleLabels('en').saveFailed)).toBeTruthy();
  await act(async () => tapCommit());
  expect(onSet).toHaveBeenLastCalledWith({ due_date: '2026-09-22' }); expect(onClose).toHaveBeenCalledOnce();
});

it('Clear writes due_date null, and the time along with it', async () => {
  const onSet = vi.fn();
  render(<WhenSheet value={cardValue} today={today} onSet={onSet} onClose={() => {}} />);
  await act(async () => fireEvent.click(screen.getByText(strings.whenClear)));
  expect(onSet).toHaveBeenCalledWith({ due_date: null, due_time: null });
});

it('a refreshed projection does not turn untouched stale values into edits', async () => {
  const onSet = vi.fn(); const onClose = vi.fn();
  const view = render(<WhenSheet value={cardValue} today={today} onSet={onSet} onClose={onClose} />);
  view.rerender(<WhenSheet value={{ ...cardValue, due_time: '14:00', duration_minutes: 90 }} today={today} onSet={onSet} onClose={onClose} />);
  fireEvent.click(screen.getByText(dayShortcuts(today)[1].label));
  await act(async () => tapCommit());
  expect(onSet).toHaveBeenCalledWith({ due_date: '2026-09-22' });
});

/**
 * The month grid, since batch 3 of
 * `dev-docs/2026-09-21-web-components-on-the-phone.md`: the web's own
 * `ScheduleCalendar` over `@piju/core/when/calendar`, in place of the sheet's
 * hand-drawn one. What is asserted here is what the SHEET does with it — the
 * cells it draws, the language it draws them in, the thumb-sized target and
 * the date that reaches `task.schedule`. The arithmetic is pinned in
 * `packages/core/when/__tests__/calendar.test.ts`.
 *
 * ⚠️ THE CALENDAR IS ALWAYS ON SCREEN NOW — there is no "Pick a day…" step to
 * open first (2026-09-23's redesign), so these render the sheet directly.
 */
function openCalendar(value = cardValue, onSet: React.ComponentProps<typeof WhenSheet>['onSet'] = () => {}) {
  return render(<WhenSheet value={value} today={today} onSet={onSet} onClose={() => {}} />);
}

it('draws the shared 42-cell month around the date it already holds', () => {
  const { container } = openCalendar();
  expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(42);
  expect(container.querySelectorAll('[role="row"]')).toHaveLength(6);
  // September 2026 opens on Monday 31 August — the leading cells are real days.
  expect(screen.getByTestId('schedule-cal-due-day-2026-08-31')).toBeTruthy();
  expect(screen.getByTestId('schedule-cal-due-day-2026-09-21')).toBeTruthy();
  expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('September 2026');
});

it('gives a day a thumb-sized target rather than the panel\'s pointer-sized one', () => {
  openCalendar();
  expect(getComputedStyle(screen.getByTestId('schedule-cal-due-day-2026-09-21')).height).toBe('44px');
});

it('says the month and the weekdays in the account\'s language, not English', () => {
  app.locale = 'it';
  const { container } = openCalendar();
  expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('settembre 2026');
  // The header is the calculator's weekday names cut to two, Monday first.
  expect(Array.from(container.querySelectorAll('[aria-hidden] div[dir="auto"]'))
    .map((node) => node.textContent)).toEqual(['lu', 'ma', 'me', 'gi', 've', 'sa', 'do']);
});

it('pages the month without touching the date, and only writes the day that was pressed once ✓ commits', async () => {
  const onSet = vi.fn();
  openCalendar(cardValue, onSet);
  fireEvent.click(screen.getByTestId('schedule-cal-due-next'));
  expect(screen.getByTestId('schedule-cal-due-month').textContent).toBe('October 2026');
  expect(onSet).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('schedule-cal-due-day-2026-10-06'));
  expect(onSet).not.toHaveBeenCalled();
  await act(async () => tapCommit());
  expect(onSet).toHaveBeenCalledExactlyOnceWith({ due_date: '2026-10-06' });
});

/**
 * D2: the Start row, Duration segment. `task.schedule` already carries
 * `start_date` (`ScheduleTask.php:41`) and the feed already sends it back
 * (`TaskSyncFeed.php:1292`) — this is the one row that was missing on the
 * phone.
 */
it('picking a start day writes start_date once the ✓ commits', async () => {
  const onSet = vi.fn();
  render(<WhenSheet value={{ ...cardValue, start_date: null }} today={today} onSet={onSet} onClose={() => {}} />);
  fireEvent.click(screen.getByText(strings.whenTabDuration));
  fireEvent.click(screen.getByText(scheduleLabels('en').start));
  fireEvent.click(screen.getByTestId(`schedule-cal-start-day-${today}`));
  expect(onSet).not.toHaveBeenCalled();
  await act(async () => tapCommit());
  expect(onSet).toHaveBeenCalledExactlyOnceWith({ start_date: today });
});

it('Clear on an existing start date writes start_date null, without touching the due date', async () => {
  const onSet = vi.fn();
  render(<WhenSheet value={{ ...cardValue, start_date: '2026-09-20' }} today={today} onSet={onSet} onClose={() => {}} />);
  fireEvent.click(screen.getByText(strings.whenTabDuration));
  fireEvent.click(screen.getByTestId('when-start-clear'));
  await act(async () => tapCommit());
  expect(onSet).toHaveBeenCalledExactlyOnceWith({ start_date: null });
});

/**
 * M1 (fix round, test gap): Capture has no `start_date` field yet — `cardValue`
 * itself carries none — so the row must not appear there at all. Showing one
 * that opens but can never be cleared BACK to "the caller has no opinion"
 * would be worse than not drawing it.
 */
it('draws no Start row at all when the caller carries no start_date — Capture, today', () => {
  render(<WhenSheet value={cardValue} today={today} onSet={() => {}} onClose={() => {}} />);
  fireEvent.click(screen.getByText(strings.whenTabDuration));
  expect(screen.queryByText(scheduleLabels('en').start)).toBeNull();
});

/**
 * ⚠️ THE REGRESSION THIS SHEET ALREADY RECORDED ONCE: the chosen day styled as
 * an ordinary out-of-month cell, which made the one date that mattered the
 * faintest thing on screen. It survives the move — 31 August is a leading cell
 * of September's grid, and chosen.
 */
it('never dims the chosen day, even as a leading cell of the month before', () => {
  app.locale = 'en';
  openCalendar({ ...cardValue, due_date: '2026-08-31' });
  fireEvent.click(screen.getByTestId('schedule-cal-due-next'));
  const tokens = palette('light', defaultAccent);
  const said = (ymd: string): string =>
    getComputedStyle(
      screen.getByTestId(`schedule-cal-due-day-${ymd}`).querySelector('div[dir="auto"]') as Element
    ).color;
  const probe = document.createElement('span');
  probe.style.color = tokens['on-accent'];
  expect(said('2026-08-31')).toBe(probe.style.color);
  probe.style.color = tokens.faint;
  expect(said('2026-08-31')).not.toBe(probe.style.color);
  // ...and an ordinary out-of-month cell still is dimmed, so the assertion
  // above is about the choice rather than about the grid having no dim state.
  expect(said('2026-10-01')).toBe(probe.style.color);
});

describe('the Repeat row (A2, D1)', () => {
  it('is absent when the caller passes no onRepeat — a task not yet created', () => {
    render(<WhenSheet value={cardValue} today={today} onSet={() => {}} onClose={() => {}} />);
    expect(screen.queryByTestId('when-repeat')).toBeNull();
  });

  it('reads "does not repeat" for a null rule, and picking Daily writes it through onRepeat on commit', async () => {
    const onSet = vi.fn(); const onRepeat = vi.fn(); const onClose = vi.fn();
    render(<WhenSheet value={{ ...cardValue, repeat: null }} today={today} onSet={onSet} onRepeat={onRepeat} onClose={onClose} />);

    expect(screen.getByTestId('when-repeat').textContent).toContain(strings.pick);

    fireEvent.click(screen.getByTestId('when-repeat'));
    fireEvent.click(screen.getByTestId('when-repeat-menu-choice-daily'));

    await act(async () => tapCommit());

    expect(onRepeat).toHaveBeenCalledWith({
      frequency: 'daily', interval: 1, weekdays: '', mode: 'after_completion', ends_on: null, max_occurrences: null,
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('clears an existing rule with the row’s own ✕, with no need to open the menu', async () => {
    const onRepeat = vi.fn();
    render(<WhenSheet
      value={{ ...cardValue, repeat: { frequency: 'daily', interval: 1, weekdays: '' } }}
      today={today} onSet={() => {}} onRepeat={onRepeat} onClose={() => {}}
    />);

    fireEvent.click(screen.getByTestId('when-repeat-clear'));
    await act(async () => tapCommit());

    expect(onRepeat).toHaveBeenCalledWith(null);
  });

  it('fix round, finding 4a: custom from "Does not repeat" seeds a real weekly rule, not a frequency-less one', async () => {
    const onRepeat = vi.fn();
    render(<WhenSheet value={{ ...cardValue, repeat: null }} today={today} onSet={() => {}} onRepeat={onRepeat} onClose={() => {}} />);

    fireEvent.click(screen.getByTestId('when-repeat'));
    fireEvent.click(screen.getByTestId('when-repeat-menu-choice-custom'));
    // The custom pane is open and its interval field reads a real "1" — a
    // `{frequency: null}` seed would still render, but nothing in it means
    // anything, and toggling a day on it would silently do nothing until
    // finding 4b's own fix (below) coerced the frequency back to weekly.
    expect(screen.getByTestId('when-repeat-menu-interval')).toBeTruthy();

    await act(async () => tapCommit());

    expect(onRepeat).toHaveBeenCalledWith(expect.objectContaining({ frequency: 'weekly', weekdays: '' }));
  });

  it('fix round, finding 4b: toggling a weekday with no frequency yet defaults to weekly', async () => {
    const onRepeat = vi.fn();
    render(<WhenSheet value={{ ...cardValue, repeat: null }} today={today} onSet={() => {}} onRepeat={onRepeat} onClose={() => {}} />);

    fireEvent.click(screen.getByTestId('when-repeat'));
    fireEvent.click(screen.getByTestId('when-repeat-menu-choice-custom'));
    fireEvent.click(screen.getByTestId('when-repeat-menu-day-2'));
    await act(async () => tapCommit());

    expect(onRepeat).toHaveBeenCalledWith(expect.objectContaining({ frequency: 'weekly', weekdays: '2' }));
  });

  it('fix round, finding 4c: changing the preset keeps mode and ends_on, and clears only the cap', async () => {
    const onRepeat = vi.fn();
    render(<WhenSheet
      value={{ ...cardValue, repeat: { frequency: 'daily', interval: 1, weekdays: '', mode: 'on_schedule', ends_on: '2026-12-01', max_occurrences: 5 } }}
      today={today} onSet={() => {}} onRepeat={onRepeat} onClose={() => {}}
    />);

    fireEvent.click(screen.getByTestId('when-repeat'));
    fireEvent.click(screen.getByTestId('when-repeat-menu-choice-weekdays'));
    await act(async () => tapCommit());

    expect(onRepeat).toHaveBeenCalledWith({
      frequency: 'weekly', interval: 1, weekdays: '1,2,3,4,5', mode: 'on_schedule', ends_on: '2026-12-01', max_occurrences: null,
    });
  });

  it('fix round, finding 4d: a weekly rule with no due date anchors on today’s own weekday', async () => {
    const onRepeat = vi.fn();
    render(<WhenSheet value={{ ...cardValue, due_date: null, repeat: null }} today={today} onSet={() => {}} onRepeat={onRepeat} onClose={() => {}} />);

    fireEvent.click(screen.getByTestId('when-repeat'));
    fireEvent.click(screen.getByTestId('when-repeat-menu-choice-weekly'));
    await act(async () => tapCommit());

    expect(onRepeat).toHaveBeenCalledWith(expect.objectContaining({ weekdays: String(isoWeekdayOf(today)) }));
  });

  it('fix round, finding 4c: the interval and the cap are clamped to RecurrenceRule’s own ceilings', async () => {
    const onRepeat = vi.fn();
    render(<WhenSheet value={{ ...cardValue, repeat: null }} today={today} onSet={() => {}} onRepeat={onRepeat} onClose={() => {}} />);

    fireEvent.click(screen.getByTestId('when-repeat'));
    fireEvent.click(screen.getByTestId('when-repeat-menu-choice-custom'));
    fireEvent.change(screen.getByTestId('when-repeat-menu-interval'), { target: { value: '9999' } });
    fireEvent.blur(screen.getByTestId('when-repeat-menu-interval'));
    fireEvent.change(screen.getByTestId('when-repeat-menu-max'), { target: { value: '99999' } });
    fireEvent.blur(screen.getByTestId('when-repeat-menu-max'));
    await act(async () => tapCommit());

    expect(onRepeat).toHaveBeenCalledWith(expect.objectContaining({ interval: 365, max_occurrences: 999 }));
  });

  it('does not call onRepeat when the rule was never touched', async () => {
    const onSet = vi.fn(); const onRepeat = vi.fn();
    render(<WhenSheet value={{ ...cardValue, repeat: null }} today={today} onSet={onSet} onRepeat={onRepeat} onClose={() => {}} />);

    fireEvent.click(screen.getByText(dayShortcuts(today)[1].label));
    await act(async () => tapCommit());

    expect(onSet).toHaveBeenCalled();
    expect(onRepeat).not.toHaveBeenCalled();
  });
});

it('words the shortcut chips in the account\'s language, the weekday capitalised like its neighbours', () => {
  app.locale = 'it';
  render(<WhenSheet value={cardValue} today={today} onSet={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getByText('Prossima settimana')).toBeTruthy();
  expect(screen.queryByText('Next week')).toBeNull();
  expect(screen.getByText('Domani')).toBeTruthy();
});

describe('booking', () => {
  const prefill = { due_date: today, due_time: '14:00', duration_minutes: 30 };
  const booking = { heading: 'Write the report', note: 'No free slot' };

  it('opens on Duration with the heading and note, no All day chip and no Clear foot', () => {
    render(<WhenSheet value={prefill} today={today} onSet={vi.fn()} onClose={() => {}} booking={booking} />);

    expect(screen.getByText('Write the report')).toBeTruthy();
    expect(screen.getByText('No free slot')).toBeTruthy();
    expect(screen.getByText(strings.takes)).toBeTruthy();
    fireEvent.click(screen.getByText(strings.at));
    expect(screen.queryByText(strings.allDay)).toBeNull();
    expect(screen.queryByText(strings.whenClear)).toBeNull();
  });

  it('drops the note once another day is picked: it was written for the day the sheet opened on', () => {
    render(<WhenSheet value={prefill} today={today} onSet={vi.fn()} onClose={() => {}} booking={booking} />);

    expect(screen.getByText('No free slot')).toBeTruthy();
    fireEvent.click(screen.getByText(strings.whenTabDate));
    fireEvent.click(screen.getByTestId('schedule-cal-due-day-2026-09-23'));
    expect(screen.queryByText('No free slot')).toBeNull();
  });

  it('enables ✓ on an untouched prefill and passes all three fields', async () => {
    const onSet = vi.fn(); const onClose = vi.fn();
    render(<WhenSheet value={prefill} today={today} onSet={onSet} onClose={onClose} booking={booking} />);

    await act(async () => tapCommit());
    expect(onSet).toHaveBeenCalledWith({ due_date: today, due_time: '14:00', duration_minutes: 30 });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('the wheel lands on a five-minute mark, 23:58 on 23:55; a task off a booking keeps the minute', async () => {
    const turn = async (at: number[], open: React.ReactElement) => {
      wheel.at = at;
      const { unmount } = render(open);

      fireEvent.click(screen.getByText(strings.at));
      pickTime();
      fireEvent.click(screen.getByTestId('time-wheel'));
      await act(async () => tapCommit());
      unmount();
    };
    const onSet = vi.fn();
    const sheet = (props: Partial<React.ComponentProps<typeof WhenSheet>>) => <WhenSheet value={{ ...prefill, due_time: '09:00' }} today={today} onSet={onSet} onClose={() => {}} {...props} />;

    await turn([9, 2], sheet({ booking }));
    expect(onSet).toHaveBeenLastCalledWith(expect.objectContaining({ due_time: '09:00' }));
    await turn([9, 58], sheet({ booking }));
    expect(onSet).toHaveBeenLastCalledWith(expect.objectContaining({ due_time: '10:00' }));
    await turn([23, 58], sheet({ booking }));
    expect(onSet).toHaveBeenLastCalledWith(expect.objectContaining({ due_time: '23:55' }));
    await turn([9, 2], sheet({}));
    expect(onSet).toHaveBeenLastCalledWith(expect.objectContaining({ due_time: '09:02' }));
  });

  it('keeps ✓ off until a time and a length are held', () => {
    render(<WhenSheet value={{ ...prefill, duration_minutes: null }} today={today} onSet={vi.fn()} onClose={() => {}} booking={booking} />);

    expect(screen.getByRole('button', { name: strings.save }).hasAttribute('disabled')).toBe(true);
  });

  it('shows a rejected onSet\'s own message, not the generic one', async () => {
    const onSet = vi.fn().mockRejectedValue(new Error('That day has passed'));
    const onClose = vi.fn();
    render(<WhenSheet value={prefill} today={today} onSet={onSet} onClose={onClose} booking={booking} />);

    await act(async () => tapCommit());
    expect(screen.getByText('That day has passed')).toBeTruthy();
    expect(screen.queryByText(scheduleLabels('en').saveFailed)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});
