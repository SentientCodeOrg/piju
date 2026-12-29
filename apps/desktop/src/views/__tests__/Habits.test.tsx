/**
 * H of `dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md`:
 * the desktop's own `/habits`, mounted from the web's `HabitsView` over the
 * phone's queued writers. One test per verb, plus the rail row's own gate and
 * the "writes wake sync" rule every offline screen carries.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPull, type Applicable } from '@piju/core/store/store';
import { claim, entries, settle } from '@piju/core/store/queue';
import { addDays } from '@piju/core/when/day';
import type { Db } from '@piju/core/store/db';
import type { HabitWireRow } from '@piju/core/wire/types';
import { checkInHabit } from '@piju/core/actions/write';
import { habitsLabels } from '@piju/ui/generated/habits';
import { DesktopWork } from '../../screens/DesktopWork';
import { workLabels } from '../../screens/workLabels';
import { flash } from '../../chrome/FlashHost';
import { GALA } from '@piju/core/view/__tests__/world';
import { localDb, TODAY } from './fixture';

const labels = habitsLabels.en;

vi.mock('../../chrome/FlashHost', async (original) => ({
  ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn(),
}));
vi.mock('@piju/core/actions/write', async (original) => {
  const actual = await original<typeof import('@piju/core/actions/write')>();
  return { ...actual, checkInHabit: vi.fn(actual.checkInHabit) };
});
afterEach(() => { vi.mocked(flash).mockClear(); vi.mocked(checkInHabit).mockClear(); });

const FROM = addDays(TODAY, -42);
// Every day expected and untouched (code 0) — a binary daily habit, so today's cell toggles freely.
const CODES: (number | null)[] = Array.from({ length: 42 }, () => 0);
const encode = (codes: (number | null)[]) => codes.map((code) => (code === null ? '' : String(code))).join(',');

const habitRow = (over: Partial<HabitWireRow> = {}): HabitWireRow => ({
  id: 9, title: 'Stretch', streak: 0, days: encode(CODES), ...over,
});

async function seedHabits(db: Db, rows: HabitWireRow[], enabled = true): Promise<void> {
  const page: Applicable = {
    cursor: 'c-habits', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
    tombstones: { space: [], section: [], task: [] }, habits: { from: FROM, rows, enabled },
  };
  await applyPull(db, GALA, page);
}

const habitQueue = async (db: Db) => (await entries(db, GALA)).filter(entry => entry.type.startsWith('habit.'));

// Focus and Habits sit under the rail's More group, shut by default.
beforeEach(() => { localStorage.setItem('app.rail.more', '1'); });

describe("the desktop's own Habits (H)", () => {
  it('the rail row appears, and hides when HabitsWire.enabled is false', async () => {
    const db = await localDb();
    const on = render(<DesktopWork db={db} today={TODAY} online={false} />);
    expect(screen.getByRole('button', { name: workLabels().habits })).toBeTruthy();
    on.unmount();

    const off = await localDb();
    await seedHabits(off, [], false);
    render(<DesktopWork db={off} today={TODAY} online={false} />);
    await waitFor(() => expect(screen.queryByRole('button', { name: workLabels().habits })).toBeNull());
  });

  it('the ledger panel stays hidden — the desktop feed carries no ledger', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    expect(screen.queryByTestId('habits-ledger')).toBeNull();
  });

  it('check-in and uncheck', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    const cell = await screen.findByTestId(`habit-day-9-${TODAY}`);

    fireEvent.click(cell);
    await waitFor(() => expect(within(cell).queryByText('✓')).toBeTruthy());
    await waitFor(async () => expect((await habitQueue(db)).some(e => e.type === 'habit.checkin')).toBe(true));

    fireEvent.click(cell);
    await waitFor(() => expect(within(cell).queryByText('✓')).toBeNull());
  });

  it('creating a habit offline shows it at once and queues habit.create with a client_token', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    fireEvent.click(await screen.findByTestId('habits-empty-new'));

    fireEvent.change(screen.getByTestId('habits-field-title'), { target: { value: 'Read daily' } });
    fireEvent.click(screen.getByTestId('habits-save'));

    await screen.findByText('Read daily');
    await waitFor(async () => {
      const created = (await habitQueue(db)).find(e => e.type === 'habit.create');
      expect(created).toBeDefined();
      expect(typeof (created!.args as { client_token?: unknown }).client_token).toBe('string');
    });
  });

  it('edit', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    fireEvent.click(screen.getByTestId('habit-menu-9-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-edit-9'));
    fireEvent.change(screen.getByTestId('habits-field-title'), { target: { value: 'Stretch more' } });
    fireEvent.click(screen.getByTestId('habits-save'));

    await screen.findByText('Stretch more');
    await waitFor(async () => {
      const updated = (await habitQueue(db)).find(e => e.type === 'habit.update');
      expect(updated).toBeDefined();
      expect((updated!.args as { title?: unknown }).title).toBe('Stretch more');
    });
  });

  it('archive and restore', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    fireEvent.click(screen.getByTestId('habit-menu-9-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-edit-9'));
    fireEvent.click(screen.getByTestId('habits-archive'));

    await waitFor(() => expect(screen.queryByTestId('habit-row-9')).toBeNull());
    await waitFor(async () => expect((await habitQueue(db)).some(e => e.type === 'habit.archive')).toBe(true));

    const archivedToggle = await screen.findByTestId('habits-archived-toggle');
    fireEvent.click(archivedToggle);
    fireEvent.click(await screen.findByTestId('habit-restore-9'));

    await screen.findByTestId('habit-row-9');
    await waitFor(async () => expect((await habitQueue(db)).some(e => e.type === 'habit.restore')).toBe(true));
  });

  it('skip', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    fireEvent.click(screen.getByTestId('habit-menu-9-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-skip-9'));

    await waitFor(async () => expect((await habitQueue(db)).some(e => e.type === 'habit.skip')).toBe(true));
    const cell = await screen.findByTestId(`habit-day-9-${TODAY}`);
    await waitFor(() => expect(within(cell).queryByText('–')).toBeTruthy());
  });

  it('note — after a check-in, the row menu opens a note that queues habit.note', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    fireEvent.click(await screen.findByTestId(`habit-day-9-${TODAY}`));
    await waitFor(async () => expect((await habitQueue(db)).some(e => e.type === 'habit.checkin')).toBe(true));

    fireEvent.click(screen.getByTestId('habit-menu-9-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-note-9'));
    fireEvent.change(await screen.findByTestId('habits-field-note-9'), { target: { value: 'Felt great' } });
    fireEvent.click(screen.getByTestId('habit-note-modal-save'));

    await waitFor(async () => {
      const note = (await habitQueue(db)).find(e => e.type === 'habit.note');
      expect(note).toBeDefined();
      expect((note!.args as { note?: unknown }).note).toBe('Felt great');
    });
  });

  it('reorder', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow({ id: 9, title: 'Stretch' }), habitRow({ id: 10, title: 'Read' })]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    fireEvent.click(screen.getByTestId('habit-menu-9-trigger'));
    fireEvent.click(screen.getByTestId('habit-reorder-down-9'));

    await waitFor(async () => {
      const reordered = (await habitQueue(db)).find(e => e.type === 'habit.reorder');
      expect(reordered).toBeDefined();
      expect((reordered!.args as { habit_ids: number[] }).habit_ids).toEqual([10, 9]);
    });
  });

  it('a habit write pushes through onCommitted, waking sync', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    const onCommitted = () => { called = true; };
    let called = false;
    render(<DesktopWork db={db} today={TODAY} online={false} onCommitted={onCommitted} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    const cell = await screen.findByTestId(`habit-day-9-${TODAY}`);

    fireEvent.click(cell);

    await waitFor(() => expect(called).toBe(true));
  });

  it('the stranded route: HabitsWire.enabled turning off routes away from Habits, HabitsController.php:50-51\'s own redirect', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    const view = render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    await seedHabits(db, [], false);
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);

    await waitFor(() => expect(screen.queryByTestId('habit-row-9')).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: workLabels().mine }).getAttribute('aria-current')).toBe('page'));
  });

  it('a revision bump re-reads the habits screen — a habit arriving from elsewhere appears with no local write', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow({ id: 9, title: 'Stretch' })]);
    const view = render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    await seedHabits(db, [habitRow({ id: 9, title: 'Stretch' }), habitRow({ id: 11, title: 'Journal' })]);
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);

    await screen.findByTestId('habit-row-11');
  });

  it('closing the edit sheet restores focus to the row menu trigger that opened it', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    const trigger = screen.getByTestId('habit-menu-9-trigger');
    fireEvent.click(trigger);
    const editItem = screen.getByTestId('habit-menu-edit-9');
    // jsdom's `fireEvent.click` does not focus the element a real browser
    // click would — the web's own "finding 3" tests focus the item first for
    // the same reason (`resources/js/web/screens/App/__tests__/Habits.test.tsx`).
    editItem.focus();
    fireEvent.click(editItem);
    await screen.findByTestId('habits-field-title');

    fireEvent.click(screen.getByTestId('habits-cancel'));

    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('Escape closes the pause panel and restores focus to its opener', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    const trigger = screen.getByTestId('habit-menu-9-trigger');
    fireEvent.click(trigger);
    const pauseItem = screen.getByTestId('habit-menu-pause-9');
    pauseItem.focus();
    fireEvent.click(pauseItem);
    await screen.findByTestId('habit-pause-panel-content-9');

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByTestId('habit-pause-panel-content-9')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('an outside press closes the note modal', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    const cell = await screen.findByTestId(`habit-day-9-${TODAY}`);
    fireEvent.click(cell);
    await waitFor(async () => expect((await habitQueue(db)).some(e => e.type === 'habit.checkin')).toBe(true));

    fireEvent.click(screen.getByTestId('habit-menu-9-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-note-9'));
    await screen.findByTestId('habits-field-note-9');

    fireEvent.pointerDown(document.body);

    await waitFor(() => expect(screen.queryByTestId('habits-field-note-9')).toBeNull());
  });

  it('pause and resume', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    fireEvent.click(screen.getByTestId('habit-menu-9-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-pause-9'));
    const until = addDays(TODAY, 3);
    fireEvent.change(await screen.findByTestId('habits-field-pause-9'), { target: { value: until } });
    fireEvent.click(screen.getByTestId('habit-pause-9'));

    await waitFor(async () => {
      const paused = (await habitQueue(db)).find(e => e.type === 'habit.pause');
      expect(paused).toBeDefined();
      expect((paused!.args as { paused_until?: unknown }).paused_until).toBe(until);
    });

    fireEvent.click(await screen.findByTestId('habit-menu-9-trigger'));
    fireEvent.click(await screen.findByTestId('habit-menu-resume-9'));

    await waitFor(async () => {
      const pauses = (await habitQueue(db)).filter(e => e.type === 'habit.pause');
      expect(pauses.some(e => (e.args as { paused_until?: unknown }).paused_until === null)).toBe(true);
    });
  });

  it('a note on a day with no check-in flashes noteDayRefused and queues nothing, checked at Save time', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    const cell = await screen.findByTestId(`habit-day-9-${TODAY}`);

    fireEvent.click(cell);
    await waitFor(async () => expect((await habitQueue(db)).some(e => e.type === 'habit.checkin')).toBe(true));

    fireEvent.click(screen.getByTestId('habit-menu-9-trigger'));
    fireEvent.click(screen.getByTestId('habit-menu-note-9'));
    await screen.findByTestId('habits-field-note-9');

    // Unchecked while the note modal stays open — a plain `click` (no
    // `pointerdown`) does not trip the modal's own outside-press listener.
    fireEvent.click(cell);
    await waitFor(async () => {
      const checkins = (await habitQueue(db)).filter(e => e.type === 'habit.checkin');
      expect(checkins.some(e => (e.args as { amount?: unknown }).amount === 0)).toBe(true);
    });

    fireEvent.change(screen.getByTestId('habits-field-note-9'), { target: { value: 'Too late' } });
    fireEvent.click(screen.getByTestId('habit-note-modal-save'));

    expect(flash).toHaveBeenCalledWith(labels.noteDayRefused, 'danger');
    expect((await habitQueue(db)).some(e => e.type === 'habit.note')).toBe(false);
  });

  it('temp-id edits: an edit opened on a temp id survives its create settling, and Save lands on the real id', async () => {
    const db = await localDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    fireEvent.click(await screen.findByTestId('habits-empty-new'));
    fireEvent.change(screen.getByTestId('habits-field-title'), { target: { value: 'Read daily' } });
    fireEvent.click(screen.getByTestId('habits-save'));
    await screen.findByText('Read daily');

    const created = (await habitQueue(db)).find(e => e.type === 'habit.create')!;
    const tempId = -created.seq;

    fireEvent.click(screen.getByTestId(`habit-menu-${tempId}-trigger`));
    fireEvent.click(screen.getByTestId(`habit-menu-edit-${tempId}`));
    await screen.findByTestId('habits-field-title');

    // The create settles — a sync round trip this test stands in for —
    // WHILE the edit sheet it opened is still on screen.
    const batch = (await claim(db, { tenantId: GALA }))!;
    const createCommand = batch.commands.find(c => c.type === 'habit.create')!;
    await settle(db, batch, {
      verdict: 'applied', replayed: false, minted: new Map(),
      results: batch.commands.map(c => ({
        id: c.id, type: c.type, status: 'ok' as const,
        data: c.id === createCommand.id ? { habit_id: 501 } : {},
      })),
    });
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    await screen.findByTestId('habit-row-501');

    fireEvent.change(screen.getByTestId('habits-field-title'), { target: { value: 'Read daily, updated' } });
    fireEvent.click(screen.getByTestId('habits-save'));

    await screen.findByText('Read daily, updated');
    await waitFor(async () => {
      const updated = (await habitQueue(db)).find(e => e.type === 'habit.update');
      expect(updated).toBeDefined();
      expect((updated!.args as { habit_id?: unknown }).habit_id).toBe(501);
    });
  });

  it('an empty title flashes saveFailed and creates nothing', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    fireEvent.click(await screen.findByTestId('habits-empty-new'));

    fireEvent.click(screen.getByTestId('habits-save'));

    expect(flash).toHaveBeenCalledWith(labels.saveFailed, 'danger');
    expect((await habitQueue(db)).some(e => e.type === 'habit.create')).toBe(false);
  });

  it('a rejected write flashes saveFailed', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow()]);
    vi.mocked(checkInHabit).mockRejectedValueOnce(new Error('offline'));
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    const cell = await screen.findByTestId(`habit-day-9-${TODAY}`);

    fireEvent.click(cell);

    await waitFor(() => expect(flash).toHaveBeenCalledWith(labels.saveFailed, 'danger'));
  });

  it('a double reorder claims the whole move — the second press is refused, and busyIds disables the buttons meanwhile', async () => {
    const db = await localDb();
    await seedHabits(db, [habitRow({ id: 9, title: 'Stretch' }), habitRow({ id: 10, title: 'Read' })]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: workLabels().habits }));
    await screen.findByTestId('habit-row-9');

    // The reorder verbs live in the row menu; while one is in flight the
    // menu's own entry is disabled, so a second press queues nothing.
    const openDown9 = () => {
      fireEvent.click(screen.getByTestId('habit-menu-9-trigger'));
      return screen.getByTestId('habit-reorder-down-9');
    };
    fireEvent.click(openDown9());
    const again = openDown9();
    expect(again.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(again);

    await waitFor(async () => {
      expect((await habitQueue(db)).filter(e => e.type === 'habit.reorder')).toHaveLength(1);
    });
    // The refused press left the menu open; its entry re-enables once settled.
    await waitFor(() => expect(screen.getByTestId('habit-reorder-down-9').getAttribute('aria-disabled')).toBeNull());
  });
});
