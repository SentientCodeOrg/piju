/**
 * `DateCellHost` — the wrapper that gives a Tier A date cell a DOM node to be
 * measured against, and the two presses that leave it. See
 * `../DateCellHost.tsx`'s own docblock; what follows is one assertion per rule
 * that fails silently:
 *
 *  - the panel is anchored on the LABEL BUTTON, not on the wrapper, because
 *    that is what the vanilla measures and what the focus goes back to;
 *  - the ✕ WRITES — Home's Blade cell carries no `[data-inline]`, so its ✕
 *    emptied the hidden input and nothing saved;
 *  - clearing a date clears the time with it, which is what `TaskService` does
 *    on the way in;
 *  - the cell wears none of `date-field.js`'s selectors — before round 6
 *    (2026-09-18) deleted the file, it loaded into the same document on the
 *    first row press and could otherwise have claimed it;
 *  - and outside a provider it draws and does nothing, rather than throwing in
 *    the middle of a row press.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

// ⚠️ `post` ALONE IS MOCKED — `read()` STAYS REAL, so the GET below is still
// proved end to end against `write.ts`'s own `send()` (both the `response.ok`
// and the `payload.success` checks, the non-JSON guard, the throwing `fetch`)
// rather than against a stub of it. The tests stub `fetch` itself instead.
vi.mock('../../../write', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../write')>()),
  post,
}));

const { flash } = vi.hoisted(() => ({ flash: vi.fn() }));

vi.mock('../../../seams', () => ({ flash }));

const { loadSchedulePicker, loadDueLabel } = vi.hoisted(() => ({
  loadSchedulePicker: vi.fn(),
  loadDueLabel: vi.fn(),
}));

vi.mock('../load', () => ({ loadSchedulePicker, loadDueLabel }));

// `usePage().props.reader.region` — plan §5. `24h`/Monday, which reproduces
// every existing expectation in this file unchanged.
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props: { reader: { region: { weekStart: 1, clock: '24h' } } } }),
}));

import type { SchedulePickerChrome, SchedulePickerGlyphs } from '../../../../ui/app/schedule/SchedulePicker';
import { DateCellHost } from '../DateCellHost';
import { SchedulePickerHost, type ScheduleSaved } from '../SchedulePickerHost';
import { fakeDueLabel, fakeSeam } from './seam';

let saved: ScheduleSaved[];
let announced: Array<{ taskId: string; dueDate: string }>;
/** Removed after every test: a listener left on the document counts the next one too. */
let listening: ((event: Event) => void) | null = null;

const glyphs = {} as SchedulePickerGlyphs;

const chrome: SchedulePickerChrome = {
  allDayHour: 9,
  labels: {
    due: 'Due',
    start: 'Start',
    end: 'End date',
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
    repeatOnDays: 'On days',
    repeatMode: 'Mode',
    repeatOnSchedule: 'On schedule',
    repeatAfterCompletion: 'After completion',
    repeatEndsNever: 'Never',
    repeatEndsOn: 'Ends on',
    repeatMaxOccurrences: 'Times',
  },
};

function task(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 7,
    type: 'task',
    viewer_can_edit: true,
    parent: null,
    start_date: null,
    due_date: '2026-09-12',
    due_time: '14:30:00',
    duration_minutes: 60,
    reminder_offset_minutes: 30,
    recurrence: null,
    ...over,
  };
}

function cell(value: string | null = '2026-09-10'): React.ReactElement {
  return (
    <DateCellHost
      taskId={7}
      due={{ kind: 'edit', value, said: 'Thursday', overdue: false }}
      canRepeat
      labels={{ due: 'Due', clearDate: 'Clear date' }}
      emptyGlyph="cal"
      plusGlyph="+"
      clearGlyph="x"
    />
  );
}

function hosted(value: string | null = '2026-09-10'): React.ReactElement {
  return (
    <SchedulePickerHost
      chrome={chrome}
      glyphs={glyphs}
      today="2026-09-07"
      onSaved={(change) => saved.push(change)}
    >
      {cell(value)}
    </SchedulePickerHost>
  );
}

beforeEach(() => {
  post.mockReset();
  flash.mockReset();
  saved = [];
  announced = [];
  loadSchedulePicker.mockResolvedValue(fakeSeam());
  loadDueLabel.mockResolvedValue(fakeDueLabel());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ success: true, task: task() }) }) as unknown as Response)
  );
  listening = (event: Event) => {
    announced.push((event as CustomEvent).detail);
  };
  document.addEventListener('tasks:date-changed', listening);
});

afterEach(() => {
  if (listening !== null) document.removeEventListener('tasks:date-changed', listening);

  listening = null;
  vi.unstubAllGlobals();
});

describe('the cell itself', () => {
  it('wears none of date-field.js\'s selectors', () => {
    render(hosted());

    expect(document.querySelector('[data-date]')).toBeNull();
    expect(document.querySelector('[data-date-open]')).toBeNull();
    expect(document.querySelector('[data-date-cell]')).not.toBeNull();
    expect(document.querySelector('[data-date-host]')).not.toBeNull();
  });

  it('offers the ✕ only when there is something to clear', () => {
    const { rerender } = render(hosted());

    expect(screen.queryByTestId('date-cell-clear')).not.toBeNull();

    rerender(hosted(null));

    expect(screen.queryByTestId('date-cell-clear')).toBeNull();
  });
});

describe('opening', () => {
  it('anchors the panel on the label button, not on the wrapper', async () => {
    render(hosted());

    const label = screen.getByTestId('date-cell-open');
    const wrapper = document.querySelector('[data-date-host]') as HTMLElement;

    label.getBoundingClientRect = () =>
      ({ top: 200, bottom: 224, left: 64, right: 164, width: 100, height: 24 }) as DOMRect;
    // Deliberately a different box: if the wrapper were the anchor, the panel
    // would land at 306/300 instead.
    wrapper.getBoundingClientRect = () =>
      ({ top: 300, bottom: 330, left: 300, right: 420, width: 120, height: 30 }) as DOMRect;

    await act(async () => {
      fireEvent.click(label);
    });

    await waitFor(() => expect(screen.queryByTestId('schedule-panel-host')).not.toBeNull());

    expect(screen.getByTestId('schedule-panel-host').style.top).toBe('230px');
    expect(screen.getByTestId('schedule-panel-host').style.left).toBe('64px');
  });

  it('does nothing at all outside a provider', async () => {
    render(cell());

    await act(async () => {
      fireEvent.click(screen.getByTestId('date-cell-open'));
      fireEvent.click(screen.getByTestId('date-cell-clear'));
    });

    expect(fetch).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByTestId('schedule-panel')).toBeNull();
  });
});

describe('the ✕', () => {
  it('fetches the task, then clears the day AND the hour, and opens no panel', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, due_date: null } });

    render(hosted());

    await act(async () => {
      fireEvent.click(screen.getByTestId('date-cell-clear'));
    });

    await waitFor(() => expect(saved).toHaveLength(1));

    expect(fetch).toHaveBeenCalledWith('/items/7?prose=1', {
      method: 'GET',
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/items/7/schedule');
    expect(post.mock.calls[0][1]).toEqual({
      start_date: null,
      due_date: null,
      // ⚠️ Cleared with the date. The LENGTH survives, for the same reason
      // the server keeps it; the reminder is not the panel's since R2.
      due_time: null,
      duration_minutes: 60,
    });
    expect(saved[0]).toEqual({ taskId: 7, dueDate: null, repeats: false });
    expect(screen.queryByTestId('schedule-panel')).toBeNull();
  });

  it('announces the change on the document for whoever holds a derived fact', async () => {
    post.mockResolvedValue({ kind: 'ok', body: { success: true, due_date: null } });

    render(hosted());

    await act(async () => {
      fireEvent.click(screen.getByTestId('date-cell-clear'));
    });

    await waitFor(() => expect(announced).toHaveLength(1));

    expect(announced[0]).toEqual({ taskId: '7', dueDate: '' });
  });

  it('flashes a refusal and tells nobody the row changed', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'Not yours' });

    render(hosted());

    await act(async () => {
      fireEvent.click(screen.getByTestId('date-cell-clear'));
    });

    await waitFor(() => expect(flash).toHaveBeenCalledWith('Not yours', 'danger'));
    expect(saved).toHaveLength(0);
  });

  it('posts nothing for a task whose date the server already says is gone', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          ({ ok: true, json: async () => ({ success: true, task: task({ due_date: null, due_time: null }) }) }) as unknown as Response
      )
    );

    render(hosted());

    await act(async () => {
      fireEvent.click(screen.getByTestId('date-cell-clear'));
    });

    await waitFor(() => expect(saved).toHaveLength(1));

    // Nothing moved, so nothing was written — and "Saved" was still honest.
    expect(post).not.toHaveBeenCalled();
  });
});
