/**
 * `MineDateCell` — `/mine`'s due cell, and the thing that makes it `/mine`'s
 * rather than the browser's: it opens the product's own schedule panel, the
 * two-tab popover the Blade page opens from the same words.
 *
 * One assertion per rule that fails silently. See `../MineDateCell.tsx`'s own
 * docblock for each:
 *
 *  - the panel is anchored on the LABEL BUTTON, not on the wrapper, because
 *    that is what the vanilla measures and what the focus goes back to;
 *  - a sub-task is offered no repeat rule, because the service refuses one;
 *  - the cell wears none of `date-field.js`'s selectors — `date-field.js` and
 *    the drawer's import of it are both gone since round 6, 2026-09-18, but
 *    the cell still keeps its distance;
 *  - the ✕ is the ROW's inline write and never the panel's endpoint — that is
 *    the split the Blade page itself keeps, and it is where this page's
 *    optimistic value, flash, held-write marker and re-sort live;
 *  - the row is told what the panel wrote, through `tasks:date-changed`;
 *  - and outside a provider it draws and does nothing, rather than throwing in
 *    the middle of a row press.
 *
 * ⚠️ TIER A IS NOT MOCKED — the real `DateCell` and the real
 * `SchedulePickerHost` are driven, for `SchedulePickerHost.test.tsx`'s own
 * stated reason: a stand-in agrees with whatever this file asserts.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

// ⚠️ `post` ALONE IS MOCKED — `read()` stays real, so the GET is still proved
// end to end against `write.ts`'s own `send()`. The tests stub `fetch` itself.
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

vi.mock('../../schedule/load', () => ({ loadSchedulePicker, loadDueLabel }));

// `usePage().props.reader.region` — plan §5. `24h`/Monday, which reproduces
// every existing expectation in this file unchanged.
vi.mock('@inertiajs/react', () => ({
  usePage: () => ({ props: { reader: { region: { weekStart: 1, clock: '24h' } } } }),
}));

import type { SchedulePickerChrome, SchedulePickerGlyphs } from '../../../../ui/app/schedule/SchedulePicker';
import { SchedulePickerHost } from '../../schedule/SchedulePickerHost';
import { fakeDueLabel, fakeSeam } from '../../schedule/__tests__/seam';
import { MineDateCell } from '../MineDateCell';

/** The day every suite here is written against. A Monday. */
const TODAY = '2026-09-07';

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

function glyphs(): SchedulePickerGlyphs {
  const one = (name: string): React.ReactNode => name;

  return {
    quickToday: one('today'),
    quickTomorrow: one('tomorrow'),
    quickNextWeek: one('week'),
    quickTonight: one('tonight'),
    previousMonth: one('<'),
    thisMonth: one('.'),
    nextMonth: one('>'),
    time: one('clock'),
    reminder: one('bell'),
    repeat: one('loop'),
    startDate: one('start'),
    endDate: one('end'),
    allDay: one('sun'),
    chevron: one('v'),
    tick: one('tick'),
  };
}

/** What `GET /items/{id}` answers, unless a test says otherwise. */
function task(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 42,
    type: 'task',
    viewer_can_edit: true,
    parent: null,
    start_date: null,
    due_date: '2026-09-15',
    due_time: '14:30:00',
    duration_minutes: 60,
    reminder_offset_minutes: 30,
    recurrence: null,
    ...over,
  };
}

let cleared: number;
let settled: string[];

interface Over {
  value?: string;
  said?: string;
  overdue?: boolean;
  done?: boolean;
  canRepeat?: boolean;
  plusGlyph?: React.ReactNode;
}

function cell(over: Over = {}): React.ReactElement {
  return (
    <MineDateCell
      taskId={42}
      canRepeat={over.canRepeat ?? true}
      value={over.value ?? '2026-09-15'}
      said={over.said ?? 'said:2026-09-15'}
      overdue={over.overdue ?? false}
      done={over.done ?? false}
      accessibilityLabel="Due"
      addLabel="Add due date"
      clearLabel="Clear the date"
      onClear={() => {
        cleared += 1;
      }}
      onPanelSaved={(day) => settled.push(day)}
      emptyGlyph="cal"
      plusGlyph={over.plusGlyph}
      clearGlyph="x"
      testID="mine-row-cell-due-42"
    />
  );
}

function hosted(over: Over = {}): React.ReactElement {
  return (
    <SchedulePickerHost chrome={chrome} glyphs={glyphs()} today={TODAY}>
      {cell(over)}
    </SchedulePickerHost>
  );
}

async function press(node: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(node);
  });
}

beforeEach(() => {
  post.mockReset();
  flash.mockReset();
  cleared = 0;
  settled = [];
  loadSchedulePicker.mockResolvedValue(fakeSeam());
  loadDueLabel.mockResolvedValue(fakeDueLabel());
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ success: true, task: task() }) }) as unknown as Response)
  );
  document.documentElement.lang = 'en';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the cell itself', () => {
  it('wears none of date-field.js’s selectors (the file and the drawer’s import of it are gone since round 6)', () => {
    render(hosted());

    expect(document.querySelector('[data-date]')).toBeNull();
    expect(document.querySelector('[data-date-open]')).toBeNull();
    expect(document.querySelector('[data-date-cell]')).not.toBeNull();
    expect(document.querySelector('[data-date-host]')).not.toBeNull();
  });

  it('says the words the row already finished, and keeps the row’s own testIDs', () => {
    render(hosted({ said: 'Tuesday' }));

    expect(screen.getByTestId('mine-row-cell-due-42-said').textContent).toBe('Tuesday');
    expect(screen.getByTestId('mine-row-cell-due-42-open')).toBeTruthy();
    expect(screen.getByTestId('mine-row-cell-due-42-clear')).toBeTruthy();
  });

  it('falls back to the raw day while the translator is still in the air', () => {
    render(hosted({ said: '' }));

    expect(screen.getByTestId('mine-row-cell-due-42-said').textContent).toBe('2026-09-15');
  });

  it('names a filled cell by the field and titles it with the day itself', () => {
    render(hosted());

    const opener = screen.getByTestId('mine-row-cell-due-42-open');

    expect(opener.getAttribute('aria-label')).toBe('Due');
    expect(opener.getAttribute('title')).toBe('2026-09-15');
  });

  it('names an EMPTY cell by the invitation, both times, and offers no ✕', () => {
    render(hosted({ value: '', said: '' }));

    const opener = screen.getByTestId('mine-row-cell-due-42-open');

    expect(opener.getAttribute('aria-label')).toBe('Add due date');
    expect(opener.getAttribute('title')).toBe('Add due date');
    expect(screen.queryByTestId('mine-row-cell-due-42-clear')).toBeNull();
  });

  it('draws the plus only while a pointer is over the cell — Blade’s hover badge, one box narrower', () => {
    // `app.css:6108-6117` hides `.tasks-date-plus` until the ROW is hovered.
    // Neither tier has a row-hover channel, so this wrapper answers for its own
    // box: nothing at rest, the badge under the pointer, nothing again when it
    // leaves. Narrower than Blade by a row's width; it fires at the moment a
    // reader is already aiming at this cell.
    const { container, unmount } = render(hosted({ value: '', said: '', plusGlyph: '+' }));
    const wrapper = container.querySelector('[data-date-host]') as HTMLElement;

    expect(screen.queryByText('+')).toBeNull();

    fireEvent.pointerEnter(wrapper, { pointerType: 'mouse' });
    expect(screen.queryByText('+')).not.toBeNull();

    fireEvent.pointerLeave(wrapper);
    expect(screen.queryByText('+')).toBeNull();

    unmount();
  });

  it('never draws it for a finger — there is no hover state to leave behind', () => {
    const { container } = render(hosted({ value: '', said: '', plusGlyph: '+' }));
    const wrapper = container.querySelector('[data-date-host]') as HTMLElement;

    fireEvent.pointerEnter(wrapper, { pointerType: 'touch' });

    expect(screen.queryByText('+')).toBeNull();
  });

  it('draws none at all when the caller supplies none', () => {
    const { container } = render(hosted({ value: '', said: '' }));

    fireEvent.pointerEnter(container.querySelector('[data-date-host]') as HTMLElement, { pointerType: 'mouse' });

    expect(screen.queryByText('+')).toBeNull();
  });
});

describe('opening the panel', () => {
  it('anchors it on the label button, not on the wrapper', async () => {
    render(hosted());

    const label = screen.getByTestId('mine-row-cell-due-42-open');
    const wrapper = document.querySelector('[data-date-host]') as HTMLElement;

    label.getBoundingClientRect = () =>
      ({ top: 200, bottom: 224, left: 64, right: 164, width: 100, height: 24 }) as DOMRect;
    // Deliberately a different box: if the wrapper were the anchor, the panel
    // would land at 336/300 instead.
    wrapper.getBoundingClientRect = () =>
      ({ top: 300, bottom: 330, left: 300, right: 420, width: 120, height: 30 }) as DOMRect;

    await press(label);

    await waitFor(() => expect(screen.queryByTestId('schedule-panel-host')).not.toBeNull());

    expect(screen.getByTestId('schedule-panel-host').style.top).toBe('230px');
    expect(screen.getByTestId('schedule-panel-host').style.left).toBe('64px');
  });

  it('offers the repeat rule on a top-level row', async () => {
    render(hosted({ canRepeat: true }));

    await press(screen.getByTestId('mine-row-cell-due-42-open'));

    await waitFor(() => expect(screen.queryByTestId('schedule-panel')).not.toBeNull());
    expect(screen.queryByTestId('schedule-panel-row-repeat')).not.toBeNull();
  });

  it('offers none on a sub-task, because the service refuses one either way', async () => {
    render(hosted({ canRepeat: false }));

    await press(screen.getByTestId('mine-row-cell-due-42-open'));

    await waitFor(() => expect(screen.queryByTestId('schedule-panel')).not.toBeNull());
    expect(screen.queryByTestId('schedule-panel-row-repeat')).toBeNull();
  });

  it('does nothing at all outside a provider — no fetch, no panel, no throw', async () => {
    render(cell());

    await press(screen.getByTestId('mine-row-cell-due-42-open'));

    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByTestId('schedule-panel')).toBeNull();
  });
});

describe('the ✕', () => {
  it('is the ROW’s own inline write and never the panel’s endpoint', async () => {
    render(hosted());

    await press(screen.getByTestId('mine-row-cell-due-42-clear'));

    expect(cleared).toBe(1);
    // `date-field.js:216-236` (gone since round 6, 2026-09-18) emptied the
    // input and let `list-inline.js` save it; only the panel's own Clear
    // button posts to `/items/{id}/schedule`.
    expect(fetch).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('opens no panel — a clear is not a press on the words', async () => {
    render(hosted());

    await press(screen.getByTestId('mine-row-cell-due-42-clear'));

    expect(screen.queryByTestId('schedule-panel')).toBeNull();
  });
});

describe('a day the panel wrote', () => {
  it('reaches the row through the announcement, because the row holds a derived fact', () => {
    render(hosted());

    act(() => {
      document.dispatchEvent(
        new CustomEvent('tasks:date-changed', { detail: { taskId: '42', dueDate: '2026-10-02' } })
      );
    });

    expect(settled).toEqual(['2026-10-02']);
  });

  it('reports a cleared day as ``, the spelling the row already uses', () => {
    render(hosted());

    act(() => {
      document.dispatchEvent(new CustomEvent('tasks:date-changed', { detail: { taskId: '42', dueDate: '' } }));
    });

    expect(settled).toEqual(['']);
  });

  it('ignores another row’s day — twelve of these cells share one document', () => {
    render(hosted());

    act(() => {
      document.dispatchEvent(
        new CustomEvent('tasks:date-changed', { detail: { taskId: '43', dueDate: '2026-10-02' } })
      );
    });

    expect(settled).toEqual([]);
  });

  it('stops listening once the row is gone', () => {
    const { unmount } = render(hosted());

    unmount();

    act(() => {
      document.dispatchEvent(
        new CustomEvent('tasks:date-changed', { detail: { taskId: '42', dueDate: '2026-10-02' } })
      );
    });

    expect(settled).toEqual([]);
  });
});
