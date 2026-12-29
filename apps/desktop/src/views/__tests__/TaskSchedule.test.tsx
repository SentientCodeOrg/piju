import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { entries } from '@piju/core/store/queue';
import { DesktopWork } from '../../screens/DesktopWork';
import { isoWeekdayOf } from '@piju/core/when/calendar';
import { desktopScheduleCalc } from '../scheduleCalc';
import { homeDb as localDb, homeRowName, ownEverything, TODAY } from './fixture';

/** Gala twelve: due 2026-08-20, no time, no length, no reminder, no start. */
async function openPanel() {
  fireEvent.click(await screen.findByRole('button', { name: homeRowName('Gala twelve') }));
  fireEvent.click(await screen.findByRole('button', { name: 'Due' }));
}

/** A reader who may edit it — the drawer's Due row is a control only then. */
async function editableDb() {
  const db = await localDb();
  await ownEverything(db);
  return db;
}

const last = async (db: Awaited<ReturnType<typeof localDb>>) => (await entries(db, 1)).at(-1);

describe('the shared schedule panel on the desktop', () => {
  // R2 review HIGH-1: Clear set the legacy offset to null, the diff sent it,
  // and the server's legacy path then deleted the recipient's reminder.
  it('Clear, pick, OK sends no reminder key, even on a task whose legacy offset is set', async () => {
    const db = await editableDb();
    await db.run("update tasks set reminder_offset_minutes = 30 where title = 'Gala twelve'");
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openPanel();

    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-clear'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-quick-tomorrow'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-ok'));

    await waitFor(async () => expect((await last(db))?.type).toBe('task.schedule'));
    expect((await last(db))?.args).not.toHaveProperty('reminder_offset_minutes');
  }, 30_000);

  it('sends one task.schedule carrying only what moved, across both tabs', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openPanel();

    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-quick-tomorrow'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-row-time-open'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-times-time-option-09:30'));

    // The tab the phone could not use: `start_date` and a length, both carried
    // by core the whole way down and neither reachable from the typed box.
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-tab-duration'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-row-start-date-open'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-cal-start-day-2026-09-04'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-row-end-time-open'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-times-end-time-option-11:00'));

    expect(await entries(db, 1)).toHaveLength(0);
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-ok'));

    await waitFor(async () => expect((await last(db))?.type).toBe('task.schedule'));
    const written = await last(db);
    expect(written?.args).toMatchObject({
      task_id: 12, due_date: '2026-09-06', due_time: '09:30', start_date: '2026-09-04', duration_minutes: 90,
    });
    // The reminder left this panel (R2): the picker never writes the legacy offset.
    expect(written?.args).not.toHaveProperty('reminder_offset_minutes');
    await waitFor(() => expect(screen.queryByTestId('task-detail-schedule-picker')).toBeNull());
    // Ten presses, each re-rendering three 42-cell calendars: under a second on
    // its own and past the 5s default when the other 26 files run beside it.
  }, 30_000);

  it('refuses a time that is not one, keeps the layer open and queues nothing', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openPanel();

    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-row-time-open'));
    const box = screen.getByTestId('task-detail-schedule-picker-times-time-typed');
    fireEvent.change(box, { target: { value: '25:99' } });
    fireEvent.blur(box);

    expect(screen.getByTestId('task-detail-schedule-picker-hint').textContent).toContain('Not a time');
    expect(screen.getByTestId('task-detail-schedule-picker-times-time-typed')).toBeTruthy();
    expect(await entries(db, 1)).toHaveLength(0);

    // Typing again takes the sentence back before the reader has finished.
    fireEvent.change(screen.getByTestId('task-detail-schedule-picker-times-time-typed'), { target: { value: '9' } });
    expect(screen.queryByTestId('task-detail-schedule-picker-hint')).toBeNull();
  });

  it('draws no repeat row, because this client has no recurrence to draw one from', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openPanel();

    expect(screen.queryByTestId('task-detail-schedule-picker-row-repeat')).toBeNull();
    expect(screen.getByTestId('task-detail-schedule-picker-row-time')).toBeTruthy();
    expect(screen.getByTestId('task-detail-schedule-picker-zone-note').textContent).toContain('your own clock');

    // ⚠️ AND IT IS THE CALCULATOR THAT SAYS SO, not `canRepeat`. The row needs
    // both facts, so the assertion above survives either one — this pins the
    // half that would change if somebody handed over a partial repeat arm,
    // which `ScheduleCalc`'s union exists to make a compile error.
    const calc = desktopScheduleCalc(TODAY, 'en');
    expect([calc.repeatChoiceOf, calc.repeatRuleFor, calc.repeatLabel, calc.ruleOf, calc.weekdayList])
      .toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("starts the picker's week on the reader's own first day, and draws its faces on the reader's clock", () => {
    const sunday = desktopScheduleCalc(TODAY, 'en', 7, '12h');
    expect(isoWeekdayOf(sunday.monthGrid(2026, 9, TODAY)[0].ymd)).toBe(7);
    expect(isoWeekdayOf(desktopScheduleCalc(TODAY, 'en').monthGrid(2026, 9, TODAY)[0].ymd)).toBe(1);
    expect(sunday.clockFace('21:00:00')).toBe('9:00 PM');
    expect(desktopScheduleCalc(TODAY, 'en').clockFace('21:00:00')).toBe('21:00');
  });

  it('clears the draft rather than the task, and writes the emptying only on OK', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openPanel();

    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-clear'));
    expect(await entries(db, 1)).toHaveLength(0);

    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-ok'));
    await waitFor(async () => expect((await last(db))?.args).toMatchObject({ task_id: 12, due_date: null }));
  });

  it('has no reminder row — the Reminders cell beside Due holds them (R2), in the product\'s own words', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openPanel();

    expect(screen.queryByTestId('task-detail-schedule-picker-row-reminder')).toBeNull();
    fireEvent.click(screen.getByTestId('task-detail-reminders-add'));
    // `core/when/format.ts`'s reminderLabel() says "5 minutes before"; lang/ says "early".
    expect(screen.getByTestId('task-detail-reminders-panel-offset-5').textContent).toContain('5 minutes early');
    expect(screen.getByTestId('task-detail-reminders-panel-offset-10080').textContent).toContain('1 week early');
  });

  it('spends Escape on the innermost layer first, then on the panel', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openPanel();

    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-row-time-open'));
    expect(screen.getByTestId('task-detail-schedule-picker-times-time')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('task-detail-schedule-picker-times-time')).toBeNull();
    expect(screen.getByTestId('task-detail-schedule-picker')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('task-detail-schedule-picker')).toBeNull());
    expect(await entries(db, 1)).toHaveLength(0);
  });

  it('trims a due_time an older server sent with seconds, so the end list is not empty', async () => {
    const db = await editableDb();
    await db.run("update tasks set due_time = '09:30:00' where tenant_id = 1 and id = 12");
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openPanel();

    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-tab-duration'));
    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-row-end-time-open'));
    // `minutesOf` refuses `09:30:00` outright, so an untrimmed draft hands
    // `endSlots` a value it cannot read and this row offers nothing at all.
    expect(screen.getByTestId('task-detail-schedule-picker-times-end-time-option-11:00')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-schedule-picker-times-end-time-nothing')).toBeNull();
  });

  it('closes on OK over an untouched panel without queueing a write nobody asked for', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openPanel();

    fireEvent.click(screen.getByTestId('task-detail-schedule-picker-ok'));
    await waitFor(() => expect(screen.queryByTestId('task-detail-schedule-picker')).toBeNull());
    expect(await entries(db, 1)).toHaveLength(0);
  });
});
