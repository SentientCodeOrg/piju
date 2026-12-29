import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork } from '../../screens/DesktopWork';
import { drawerDb, homeDb, TODAY } from './fixture';
import { GALA } from '@piju/core/view/__tests__/world';
import { desktopLocale } from '../../screens/workLabels';
import { entries } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import { weekStart } from '@piju/core/when/day';
import { homeLabels } from '@piju/ui/home-labels';

// `FlashHost`'s visual box is `Shell.tsx`'s, never `DesktopWork`'s own (`MineOpenSubtasksToast.test.tsx`'s rule).
vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));
import { flash } from '../../chrome/FlashHost';
beforeEach(() => { vi.mocked(flash).mockClear(); });

/**
 * Today's top priority and the week's intentions (dev-docs/2026-10-19-home-week-and-day-focus.md): both rows are local rows,
 * every edit a queued command under the default workspace, and all of it works with the network off.
 */
describe('the day-focus block', () => {
  const words = homeLabels(desktopLocale()).dayFocus;
  const MONDAY = weekStart(TODAY);
  const queued = async (db: Db, type: string) =>
    (await entries(db, GALA)).filter(one => one.type === type).map(one => one.args as Record<string, unknown>);
  const edit = async (text: string, testID = 'home-intentions-priority-save') => {
    fireEvent.click(await screen.findByTestId('home-intentions-priority-said'));
    fireEvent.change(await screen.findByPlaceholderText(words.placeholder), { target: { value: text } });
    fireEvent.click(screen.getByTestId(testID));
  };

  it('draws both quiet prompts from the local store, offline, under the masthead', async () => {
    render(<DesktopWork db={await homeDb()} today={TODAY} online={false} />);
    const block = await screen.findByTestId('home-intentions');
    expect(block.textContent).toContain(words.priorityEmpty);
    expect(block.textContent).toContain(words.weekEmpty);
    expect(screen.queryByTestId('home-intentions-priority-tick')).toBeNull();
    // After the date line, before the cards.
    expect(screen.getByTestId('home-day-head').compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('saves a sentence as a queued day.priority for the device\'s today and draws it at once', async () => {
    const db = await homeDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await edit('Send the investor update');

    await waitFor(() => expect(screen.getByTestId('home-intentions-priority').textContent).toContain('Send the investor update'));
    expect(await queued(db, 'day.priority')).toEqual([{ day: TODAY, title: 'Send the investor update', task_id: null }]);
    // Never the Gala/Studio lens, and never a second queue.
    expect(await entries(db, 2)).toHaveLength(0);
  });

  it('clears the sentence on an empty save, link included', async () => {
    const db = await homeDb();
    await db.run('insert into day_priorities (day, title, task_id, task_tenant_id) values (?,?,?,?)', [TODAY, 'Ship it', 3, GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await edit('');

    await waitFor(() => expect(screen.getByTestId('home-intentions-priority').textContent).toContain(words.priorityEmpty));
    expect(await queued(db, 'day.priority')).toEqual([{ day: TODAY, title: null, task_id: null }]);
    expect(await db.get('select * from day_priorities')).toBeNull();
  });

  it('keeps the link through a sentence edit, even when the linked task is not on this device, and drops it on Unlink', async () => {
    const db = await homeDb();
    await db.run('insert into day_priorities (day, title, task_id, task_tenant_id) values (?,?,?,?)', [TODAY, 'Ship it', 9999, GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    // No card, so no tick to press; the stored pointer still rides along.
    await screen.findByTestId('home-intentions');
    expect(screen.queryByTestId('home-intentions-priority-tick')).toBeNull();
    await edit('Ship it today');
    await waitFor(async () => expect(await queued(db, 'day.priority')).toEqual([{ day: TODAY, title: 'Ship it today', task_id: 9999 }]));

    await waitFor(() => expect(screen.getByTestId('home-intentions-priority').textContent).toContain('Ship it today'));
    fireEvent.click(await screen.findByTestId('home-intentions-priority-said'));
    fireEvent.click(await screen.findByTestId('home-intentions-priority-unlink'));
    await waitFor(async () => expect((await queued(db, 'day.priority')).at(-1)).toEqual({ day: TODAY, title: 'Ship it today', task_id: null }));
  });

  it('ticks a linked task through the Needs-you path: task.complete in its workspace, then the sub-tasks toast', async () => {
    const db = await drawerDb();
    await db.run('insert into day_priorities (day, title, task_id, task_tenant_id) values (?,?,?,?)', [TODAY, 'Ship the gala', 3, GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const tick = await screen.findByTestId('home-intentions-priority-tick');
    expect(tick.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(tick);

    await waitFor(async () => expect(await queued(db, 'task.complete')).toEqual([{ task_id: 3 }]));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('1 sub-task still open', 'primary', undefined, expect.anything()));
    // The box is drawn from the local row, which the write predicted: ticked, sentence not struck, and a second press reopens.
    await waitFor(() => expect(screen.getByTestId('home-intentions-priority-tick').getAttribute('aria-checked')).toBe('true'));
    fireEvent.click(screen.getByTestId('home-intentions-priority-tick'));
    await waitFor(async () => expect(await queued(db, 'task.reopen')).toEqual([{ task_id: 3 }]));
  });

  it('draws every intention of the week, and the week row opens an editor that works offline and saves week.intentions', async () => {
    const db = await homeDb();
    await db.run('insert into week_intentions (monday, position, title) values (?,?,?), (?,?,?)', [MONDAY, 1, 'Close the Q4 budget', MONDAY, 2, 'Hire a designer']);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    const week = await screen.findByTestId('home-intentions-week');
    expect(week.textContent).toContain('Close the Q4 budget');
    expect(week.textContent).toContain('Hire a designer');

    fireEvent.click(week);
    // Re-found: the boxes remount once the local rows have been read.
    await waitFor(() => expect((screen.getByTestId('desktop-plan-week-open-line-1') as HTMLInputElement).value).toBe('Close the Q4 budget'));
    fireEvent.change(screen.getByTestId('desktop-plan-week-open-line-3'), { target: { value: 'Rest' } });
    fireEvent.click(screen.getByTestId('desktop-plan-week-open-go'));

    await waitFor(async () => expect(await queued(db, 'week.intentions')).toEqual([{ monday: MONDAY, titles: ['Close the Q4 budget', 'Hire a designer', 'Rest', '', ''] }]));
    await waitFor(() => expect(screen.queryByTestId('desktop-plan-week-open')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('home-intentions-week').textContent).toContain('Rest'));
  });

  it('closes the week editor when the reader leaves Home', async () => {
    render(<DesktopWork db={await homeDb()} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByTestId('home-intentions-week'));
    await screen.findByTestId('desktop-plan-week-open');

    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));

    await waitFor(() => expect(screen.queryByTestId('desktop-plan-week-open')).toBeNull());
    // And it stays shut on the way back: the render guard alone would bring the overlay up again with Home.
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    await screen.findByTestId('home-intentions');
    expect(screen.queryByTestId('desktop-plan-week-open')).toBeNull();
  });

  it('writes the menu\'s day.priority to the app\'s own today, the day Home reads, not the device clock', async () => {
    const db = await drawerDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByTestId('home-today-timeline-row-3-menu'));
    fireEvent.click(await screen.findByLabelText('Make today\'s top priority'));

    await waitFor(async () => expect(await queued(db, 'day.priority')).toEqual([{ day: TODAY, title: 'Book the hall for the rehearsal', task_id: 3 }]));
    await waitFor(() => expect(screen.getByTestId('home-intentions-priority').textContent).toContain('Book the hall for the rehearsal'));
  });

  it('wires Plan\'s priority row to the real actions: the sentence queues day.priority and the tick queues task.complete', async () => {
    const db = await drawerDb();
    await db.run('insert into day_priorities (day, title, task_id, task_tenant_id) values (?,?,?,?)', [TODAY, 'Ship the gala', 3, GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Plan my day' })).at(-1)!);

    await screen.findByTestId('desktop-plan-priority');
    fireEvent.click(screen.getByTestId('desktop-plan-priority-row-priority-tick'));
    await waitFor(async () => expect(await queued(db, 'task.complete')).toEqual([{ task_id: 3 }]));

    fireEvent.click(await screen.findByTestId('desktop-plan-priority-row-priority-said'));
    fireEvent.change(await screen.findByPlaceholderText(words.placeholder), { target: { value: 'Ship it today' } });
    fireEvent.click(screen.getByTestId('desktop-plan-priority-row-priority-save'));
    await waitFor(async () => expect(await queued(db, 'day.priority')).toEqual([{ day: TODAY, title: 'Ship it today', task_id: 3 }]));
  });

  it('draws nothing before any workspace is stored', async () => {
    const db = await homeDb();
    await db.run('delete from workspaces');
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByTestId('home-day-head');
    expect(screen.queryByTestId('home-intentions')).toBeNull();
  });
});
