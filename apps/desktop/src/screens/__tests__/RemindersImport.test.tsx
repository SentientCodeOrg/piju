import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { world, GALA } from '@piju/core/view/__tests__/world';
import { DesktopTheme } from '../../DesktopTheme';
import { RemindersImport, REMINDERS_PRIVACY } from '../RemindersImport';

/** S1b: Settings › Desktop › "Import from Reminders…", Rust played by the test. */
const rust = vi.hoisted(() => ({
  status: 'granted' as 'granted' | 'ask' | 'denied' | 'restricted' | 'unavailable',
  lists: [{ id: 'list-1', title: 'Groceries', color: '#ff9500' }],
  items: [] as { id: string; title: string; notes: string | null; dueYear: number | null; dueMonth: number | null; dueDay: number | null; dueHour: number | null; dueMinute: number | null; priority: number; alarms: unknown[]; hasRecurrenceRules: boolean }[],
  opened: [] as string[],
  asked: 0,
}));
vi.mock('@tauri-apps/api/event', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/event')>(),
  listen: async () => () => undefined,
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: async (url: string) => { rust.opened.push(url); } }));
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args?: { listId?: string }) => {
    if (command === 'reminder_access') return rust.status;
    if (command === 'reminder_access_request') { rust.asked += 1; return null; }
    if (command === 'reminder_lists') return { status: rust.status, lists: rust.lists };
    if (command === 'reminder_items') { void args; return rust.items; }
    throw new Error(`unexpected command ${command}`);
  },
}));

afterEach(cleanup);

beforeEach(() => {
  rust.status = 'granted';
  rust.lists = [{ id: 'list-1', title: 'Groceries', color: '#ff9500' }];
  rust.items = [];
  rust.opened = [];
  rust.asked = 0;
});

async function open(extra: Partial<{ locked: boolean; onImported: () => void }> = {}): Promise<Db> {
  const db = await world();
  render(<DesktopTheme><RemindersImport db={db} profileId="account-1" {...extra} /></DesktopTheme>);
  await waitFor(() => expect(screen.getByTestId('reminders-import')).toBeTruthy());
  return db;
}

describe('RemindersImport', () => {
  it('shows the denied reason and a button to the Reminders privacy pane', async () => {
    rust.status = 'denied';
    await open();
    await waitFor(() => expect(screen.getByTestId('reminders-import-blocked')).toBeTruthy());
    fireEvent.click(screen.getByText('Reminders privacy settings'));
    expect(rust.opened).toEqual([REMINDERS_PRIVACY]);
  });

  it('shows the restricted reason with a settings button too', async () => {
    rust.status = 'restricted';
    await open();
    await waitFor(() => expect(screen.getByTestId('reminders-import-blocked')).toBeTruthy());
    expect(screen.getByText('Reminders privacy settings')).toBeTruthy();
  });

  it('shows the unavailable reason with no settings button', async () => {
    rust.status = 'unavailable';
    await open();
    await waitFor(() => expect(screen.getByTestId('reminders-import-blocked')).toBeTruthy());
    expect(screen.queryByText('Reminders privacy settings')).toBeNull();
  });

  it('offers a Grant button when access has not been asked yet', async () => {
    rust.status = 'ask';
    await open();
    await waitFor(() => expect(screen.getByText('Allow access')).toBeTruthy());
    fireEvent.click(screen.getByText('Allow access'));
    await waitFor(() => expect(rust.asked).toBe(1));
  });

  it('asks for the lists again when EventKit first answers with none right after the grant', async () => {
    const lists = rust.lists;
    rust.lists = [];
    await open();
    await waitFor(() => expect(screen.getByTestId('reminders-import-lists')).toBeTruthy());
    rust.lists = lists;
    expect(await screen.findByText('Groceries', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('notices the grant by reading the status again, even with no answer event', async () => {
    rust.status = 'ask';
    await open();
    fireEvent.click(await screen.findByText('Allow access'));
    rust.status = 'granted';
    await waitFor(() => expect(screen.queryByText('Allow access')).toBeNull(), { timeout: 3000 });
    expect(await screen.findByText('Groceries')).toBeTruthy();
  });

  it('lists the reminder lists once granted, the Import button needs both picks, and picking both queues the import', async () => {
    rust.items = [{
      id: 'ext-a', title: 'Buy milk', notes: null, dueYear: null, dueMonth: null, dueDay: null,
      dueHour: null, dueMinute: null, priority: 0, alarms: [], hasRecurrenceRules: false,
    }];
    const db = await open();
    await waitFor(() => expect(screen.getByTestId('reminders-import-lists')).toBeTruthy());
    // De-flaked: the lists effect settles asynchronously after
    // `reminders-import-lists` itself is drawn, so a synchronous
    // `getByText` here raced it — `findByText` waits for it instead.
    expect(await screen.findByText('Groceries')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import' }).getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.getByText('Groceries'));
    expect(screen.getByTestId('reminders-import').style.zIndex).not.toBe('30');
    fireEvent.click(screen.getByTestId('reminders-import-board-control'));
    // The open list covers the settings after this block (handbook/frontend/popovers.md).
    expect(screen.getByTestId('reminders-import').style.zIndex).toBe('30');
    fireEvent.click(await screen.findByRole('button', { name: 'Gala' }));
    expect(screen.getByTestId('reminders-import').style.zIndex).not.toBe('30');
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    // Strengthened, not just de-flaked: the summary it reports and the
    // queue it actually wrote, not only that the list rendered.
    await waitFor(() => expect(screen.getByTestId('reminders-import-summary')).toBeTruthy());
    expect(screen.getByTestId('reminders-import-summary').textContent)
      .toBe('Imported 1 · already there 0 · 0 repeating not carried');
    const queued = await db.get<{ c: number }>("select count(*) as c from queue where type = 'task.create'", []);
    expect(queued?.c).toBe(1);
  });

  it('keeps Import disabled while locked, even with a list and board both picked', async () => {
    await open({ locked: true });
    await waitFor(() => expect(screen.getByTestId('reminders-import-lists')).toBeTruthy());
    // Same race as MED-5's other fix: the lists effect settles after this
    // container is already drawn.
    fireEvent.click(await screen.findByText('Groceries'));
    expect(screen.getByTestId('reminders-import-board-control').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'Import' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('nudges a sync after a completed import, whether or not anything new was queued', async () => {
    rust.items = [{
      id: 'ext-a', title: 'Buy milk', notes: null, dueYear: null, dueMonth: null, dueDay: null,
      dueHour: null, dueMinute: null, priority: 0, alarms: [], hasRecurrenceRules: false,
    }];
    const onImported = vi.fn();
    await open({ onImported });
    await waitFor(() => expect(screen.getByTestId('reminders-import-lists')).toBeTruthy());
    // Same race as MED-5's other fix: the lists effect settles after this
    // container is already drawn.
    fireEvent.click(await screen.findByText('Groceries'));
    fireEvent.click(screen.getByTestId('reminders-import-board-control'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Gala' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Gala' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(screen.getByTestId('reminders-import-summary')).toBeTruthy());
    expect(onImported).toHaveBeenCalledTimes(1);
  });
});
