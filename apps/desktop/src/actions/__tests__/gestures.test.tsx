import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { claim, entries as queueEntries, settle } from '@piju/core/store/queue';
import { rememberHomeFold } from '@piju/core/store/store';
import { DesktopWork } from '../../screens/DesktopWork';
import { homeDb, homeRowName, drawerDb as localDb, MY_BOARD, ownEverything, TODAY } from '../../views/__tests__/fixture';
import { App } from '../../App';
import { DesktopSyncCoordinator } from '../../sync/coordinator';
import { drain } from '@piju/core/store/drain';
import { richBox, richValue, typeRich } from '../../rich/__tests__/richTest';

/** A space page records its visit as `space.visit`; these tests count only the commands their gestures queue. */
const entries = async (...args: Parameters<typeof queueEntries>) => (await queueEntries(...args)).filter((entry) => entry.type !== 'space.visit');

// ⚠️ SCOPED TO THE RAIL'S OWN MARK, because Home's "Spaces" fold-card toggle
// (`FoldCard` on Home.tsx) shares this button's accessible name and an unscoped
// query cannot tell them apart. `[data-rail-root]` is the shared rail's outer
// mark; `Shell.test.tsx` is what holds the nav list to its accessible NAME.
/** My Tasks draws the web's row: its open button is "Open task details", found through the title. */
async function openFromMine(title: string) {
  const row = (await screen.findByDisplayValue(title)).closest<HTMLElement>('[data-task-row]')!;
  fireEvent.click(within(row).getByRole('button', { name: 'Open task details' }));
}

/** The reader edits every board: the drawer's controls are drawn only then. */
async function editableDb() {
  const db = await homeDb();
  await ownEverything(db);
  return db;
}

function navBoards() {
  return within(document.querySelector<HTMLElement>('[data-rail-root]')!).getByRole('button', { name: 'Spaces' });
}

describe('offline desktop gestures', () => {
  it('keeps drafts distinct for equal task ids in different workspaces', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: homeRowName('Gala twelve') }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Title' }), { target: { value: 'Gala draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    // Closing saves the typed title, as the web's drawer does on unmount.
    await waitFor(async () => expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.update', args: { task_id: 12, title: 'Gala draft' } }));
    fireEvent.click(await screen.findByRole('button', { name: homeRowName('Sign off the seating plan') }));
    expect((await screen.findByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe('Sign off the seating plan');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    // Saved on the first close, so the row is named by it now.
    fireEvent.click(await screen.findByRole('button', { name: homeRowName('Gala draft') }));
    expect((await screen.findByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe('Gala draft');
  });
  // ⚠️ ONE POPOVER AT A TIME, AS ON THE WEB: opening the assignee list shuts
  // (cancels) the schedule panel, so the drafts an unrelated write must keep
  // are the title and the description; the open panel's own survival is the
  // next test's.
  it('keeps the title and description drafts when an unrelated assignment refreshes the projection', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: homeRowName('Gala twelve') }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Title' }), { target: { value: 'Unsaved title' } });
    typeRich(await richBox('Description'), 'Unsaved description');
    // Gala twelve is the reader's now (`homeDb()`): the button reads "Change Owner".
    fireEvent.click(screen.getByRole('button', { name: /^Change/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Marta Rossi/ }));
    await waitFor(async () => expect((await entries(db, 1)).at(-1)?.type).toBe('task.assign'));
    expect((await screen.findByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe('Unsaved title');
    expect(richValue(await richBox('Description'))).toBe('Unsaved description');
    expect(await db.get('select title, description from tasks where tenant_id = 1 and id = 12')).toEqual({ title: 'Gala twelve', description: null });
  });

  it('preserves touched fields through sync while refreshing untouched fields and clears saved drafts', async () => {
    const db = await editableDb();
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    fireEvent.click(await screen.findByRole('button', { name: homeRowName('Gala twelve') }));
    const title = await screen.findByRole('textbox', { name: 'Title' }) as HTMLInputElement;
    fireEvent.change(title, { target: { value: 'My unfinished title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Due' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    await db.run('update tasks set title = ?, description = ?, due_date = ? where tenant_id = 1 and id = 12', ['Remote title', 'Remote description', '2026-11-01']);
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    await waitFor(async () => expect(richValue(await richBox('Description'))).toBe('Remote description'));
    expect((screen.getByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe('My unfinished title');
    // ⚠️ THE PULL MOVED `due_date` UNDER AN OPEN PANEL. A host that re-seeded
    // its draft from the fresh projection would be drawing 2026-11-01 here and
    // the reader's half-finished edit would be gone.
    expect(screen.getByRole('gridcell', { name: '2026-09-06' }).getAttribute('aria-selected')).toBe('true');
    // The title saves as the web's does: when the reader leaves the field.
    fireEvent.blur(title);
    await waitFor(async () => expect(await db.get('select title from tasks where tenant_id = 1 and id = 12')).toEqual({ title: 'My unfinished title' }));
    await db.run('update tasks set title = ? where tenant_id = 1 and id = 12', ['Later remote title']);
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={2} />);
    // The kept projection stays drawn until the re-read lands, so this waits for it.
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe('Later remote title'));
    expect(screen.getByRole('gridcell', { name: '2026-09-06' }).getAttribute('aria-selected')).toBe('true');
    // OK writes what the READER staged, and the panel goes.
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(async () => expect((await entries(db, 1)).at(-1)?.args).toMatchObject({ task_id: 12, due_date: '2026-09-06' }));
    await waitFor(() => expect(screen.queryByRole('gridcell', { name: '2026-09-06' })).toBeNull());
  });

  it('drains a gesture admitted after an in-flight sync already passed its drain', async () => {
    const db = await localDb();
    let finish!: () => void;
    const inFlight = new Promise<void>(resolve => { finish = resolve; });
    let runs = 0;
    const coordinator = new DesktopSyncCoordinator({ profileId: 'task9-gesture-wake', db, isOnline: () => true,
      transport: async () => ({ status: 200, headers: {}, body: {} }),
      runSync: async () => {
        runs += 1;
        if (runs === 1) await inFlight;
        else await drain(db, async request => ({ status: 200, headers: {}, body: { success: true,
          results: (request.body as { commands: { id: string; type: string }[] }).commands.map(command => ({ ...command, status: 'ok', data: {} })),
        } }), { tenantId: 1 });
        return { workspaces: [], results: [], added: [], gone: [], refused: [], abandoned: 0, parked: false };
      },
    });
    render(<App session={{ kind: 'signed-in', db, today: TODAY, coordinator,
      beginBrowserSignIn: async () => undefined, listen: async () => () => undefined,
    }} />);
    fireEvent.click(await within(await screen.findByTestId('home-needs-you')).findByRole('checkbox', { name: 'Mark complete, 1 open sub-task' }));
    await waitFor(async () => expect(await entries(db, 1)).toHaveLength(1));
    await act(async () => { finish(); await inFlight; });
    await waitFor(async () => expect(await entries(db, 1)).toHaveLength(0));
  });
  it('follows a temporary detail after settlement without a queued notice', async () => {
    const db = await editableDb();
    const { createTaskActions, createTaskOffline } = await import('../commands');
    // ⚠️ CAPTURED ONTO THE READER'S OWN BOARD, because My Tasks answers
    // `MyTaskQuery`'s question: a task created on a team board and assigned to
    // nobody is correctly in none of its three scopes, and this test is about
    // following a draft through settlement rather than about the selection.
    await createTaskOffline(createTaskActions({ db, locked: () => false, today: TODAY }), 1, { title: 'Temporary detail', spaceId: MY_BOARD });
    const view = render(<DesktopWork db={db} today={TODAY} online={false} revision={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'My tasks' }));
    await openFromMine('Temporary detail');
    expect((await screen.findByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe('Temporary detail');
    expect(screen.queryByText('1 change waiting to sync.')).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Draft across settlement' } });
    const batch = (await claim(db, { tenantId: 1 }))!;
    await settle(db, batch, { verdict: 'applied', replayed: false,
      results: [{ id: batch.commands[0].id, type: 'task.create', status: 'ok', data: { task_id: 999 } }],
      minted: new Map([[batch.commands[0].temp_id!, 999]]),
    });
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);
    await waitFor(() => expect(screen.queryByText('1 change waiting to sync.')).toBeNull());
    expect((screen.getByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe('Draft across settlement');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    // Closing saves the typed title — to the settled id — as the web's drawer does on unmount.
    await waitFor(async () => expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.update', args: { task_id: 999, title: 'Draft across settlement' } }));
    expect(screen.queryByText('1 change waiting to sync.')).toBeNull();
    await openFromMine('Draft across settlement');
    expect((await screen.findByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe('Draft across settlement');
    fireEvent.click(screen.getByRole('button', { name: 'Mark complete' }));
    await waitFor(async () => expect((await entries(db, 1))[0]?.args.task_id).toBe(999));
  });
  it('schedules, assigns, labels, moves and deletes from task detail, and pins its board', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('button', { name: homeRowName('Gala twelve') }));
    fireEvent.click(await screen.findByRole('button', { name: 'Due' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    await waitFor(async () => expect((await entries(db, 1)).at(-1)?.type).toBe('task.schedule'));
    fireEvent.click(await screen.findByRole('button', { name: /^Change/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Marta Rossi/ }));
    await waitFor(async () => expect((await entries(db, 1)).at(-1)?.args.assigned_to).toBe(502));
    fireEvent.click(await screen.findByRole('button', { name: 'Add a label…' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Urgent' }));
    await waitFor(async () => expect((await entries(db, 1)).at(-1)?.args.label_ids).toEqual([900]));
    fireEvent.click(await screen.findByTestId('task-detail-boards-row-10-section-open'));
    fireEvent.click(await screen.findByRole('button', { name: 'Doing' }));
    await waitFor(async () => expect((await entries(db, 1)).at(-1)?.args).toMatchObject({ space_id: 10, section_id: 101, at: 'end' }));
    fireEvent.click(await screen.findByTestId('task-detail-more-trigger'));
    fireEvent.click(await screen.findByText('Delete task'));
    // A leaf: the delete dialog asks nothing about sub-tasks and sends none.
    expect(await screen.findByText('Delete this task?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.delete', args: { task_id: expect.any(Number) } }));
    expect((await entries(db, 1)).at(-1)?.args).not.toHaveProperty('subtasks');
    fireEvent.click(navBoards());
    fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Unpin space' }));
    expect(await screen.findByRole('button', { name: 'Pin space' })).toBeTruthy();
    expect((await entries(db, 1)).at(-1)?.args).toEqual({ space_id: 10, pinned: false });
    // The schedule panel draws three 42-cell calendars, so this walk is past
    // the 5s default when the other 26 files are running beside it.
  }, 30_000);
  it('creates from a board and edits a temporary task through durable commands', async () => {
    const db = await editableDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await screen.findByText('Gala twelve');
    fireEvent.click(navBoards());
    fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
    // The space page's own section composer (3a): `task.create` into that section of the board.
    fireEvent.click(await screen.findByTestId('mine-list-add-task-section:1:100-button'));
    const box = await screen.findByPlaceholderText('New task');
    fireEvent.change(box, { target: { value: 'Train task' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(async () => expect((await entries(db, 1))[0]?.type).toBe('task.create'));
    const created = (await entries(db, 1))[0];
    expect(created.args).toMatchObject({ space_id: 10, section_id: 100 });
    expect(created.targetTaskId).toBeLessThan(0);
    const row = await waitFor(() => document.querySelector<HTMLElement>(`[data-task-row][data-task-id="${created.targetTaskId}"]`) ?? Promise.reject(new Error('row not drawn')));
    fireEvent.keyDown(row, { key: 'Enter' });
    const title = await screen.findByRole('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: 'Train task edited' } });
    fireEvent.blur(title);
    await waitFor(async () => expect((await entries(db, 1)).at(-1)?.type).toBe('task.update'));
    expect((await entries(db, 1)).at(-1)?.args).toMatchObject({ task_id: created.targetTaskId, title: 'Train task edited', base: { title: 'Train task' } });
    // No attachments port (a signed-out preview): no uploader.
    expect(screen.queryByRole('button', { name: 'Add files' })).toBeNull();
  });

  it('completes from Home and does not allow a parked session to write', async () => {
    const db = await localDb();
    // The late bar is shut until the reader presses Show; this reader has.
    await rememberHomeFold(db, 'late', true);    const view = render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await within(await screen.findByTestId('home-needs-you')).findByRole('checkbox', { name: 'Mark complete, 1 open sub-task' }));
    await waitFor(async () => expect((await entries(db, 1))[0]?.type).toBe('task.complete'));
    view.rerender(<DesktopWork db={db} today={TODAY} online={false} mutationsLocked />);
    expect(await within(await screen.findByTestId('home-late-rows')).findByText('Gala twelve')).toBeTruthy();
    expect(within(screen.getByTestId('home-late-rows')).queryByRole('checkbox')).toBeNull();
  });
});
