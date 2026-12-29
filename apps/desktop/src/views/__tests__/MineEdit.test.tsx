import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopWork, MINE_TOOLBAR_KEY } from '../../screens/DesktopWork';
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberPeople, rememberWorkspaces, writeMark } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import { entries } from '@piju/core/store/queue';
import type { LabelRow, LinkRow, SectionRow, SpaceRow, TaskRow } from '@piju/core/wire/types';
import { flash } from '../../chrome/FlashHost';
import { findGroup, listGroups, taskRow } from './mineListDom';
import { listFirst } from './fixture';

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));

/**
 * B2 — My tasks' inline editing on the desktop: every cell queues one
 * command with the plan's args (`dev-docs/2026-09-23-desktop-mine-unified-list.md`,
 * "Writes") — except the label cell, which sends both halves on every press
 * as the web does — a refusal reverts with one toast, and a viewer or a
 * locked session gets no controls.
 */
const TODAY = '2026-09-05';
const WS = 1;
const ME = 501;
const ADA = 502;
const BOB = 503;
/** The reader's personal board; its label 900 is the reader's own. */
const BOARD = 11;
/** A team board the reader edits. */
const TEAM = 12;
/** A team board the reader only views. */
const VIEW = 13;
const DOING = 70;
const DONE = 71;
const LATER = 72;

const space = (over: Partial<SpaceRow> & { id: number; name: string }): SpaceRow => ({
  color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'team', archived_at: null, updated_at: null, ...over,
});
const section = (over: Partial<SectionRow> & { id: number; name: string }): SectionRow => ({
  space_id: BOARD, rank: 'a', is_done_section: false, updated_at: null, ...over,
});
const task = (over: Partial<TaskRow> & { id: number; space_id: number; title: string }): TaskRow => ({
  parent_task_id: null, description: null, client_token: null, type: 'task', assigned_to: null, start_date: null,
  due_date: TODAY, due_time: null, duration_minutes: null, priority: 'medium',
  completed_at: null, updated_at: '2026-09-01T09:00:00+00:00', ...over,
});
const link = (over: Partial<LinkRow> & { task_id: number; space_id: number }): LinkRow => ({
  section_id: null, rank: 'a', is_home: true, is_listed: true, ...over,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

async function editDb(extra: { tasks?: TaskRow[]; links?: LinkRow[] } = {}): Promise<Db> {
  const db = await freshDb();
  await listFirst(db);
  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await rememberPeople(db, WS, [
    { id: ME, name: 'Reader', initials: 'R' }, { id: ADA, name: 'Ada', initials: 'A' }, { id: BOB, name: 'Bob', initials: 'B' },
  ]);
  const labels: LabelRow[] = [
    { id: 900, space_id: BOARD, name: 'Mine one', color: null },
    { id: 901, space_id: null, name: 'Shared', color: null },
    { id: 902, space_id: TEAM, name: 'Team bug', color: null },
    { id: 903, space_id: VIEW, name: 'Elsewhere', color: null },
  ];
  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space({ id: BOARD, name: 'My board', visibility: 'private' }), space({ id: TEAM, name: 'Team' }), space({ id: VIEW, name: 'Viewed' })],
    sections: [section({ id: DOING, name: 'Doing' }), section({ id: DONE, name: 'Finished', rank: 'b', is_done_section: true }), section({ id: LATER, name: 'Later', rank: 'c' })],
    spaceRoles: [{ space_id: BOARD, role: 'owner' }, { space_id: TEAM, role: 'editor' }, { space_id: VIEW, role: 'viewer' }],
    tasks: [
      task({ id: 1, space_id: BOARD, title: 'Home task' }),
      task({ id: 2, space_id: TEAM, title: 'Team task', assigned_to: ME, priority: 'high' }),
      task({ id: 3, space_id: VIEW, title: 'Viewer task', assigned_to: ME }),
      task({ id: 4, space_id: BOARD, title: 'Finished task', completed_at: `${TODAY}T08:00:00+00:00` }),
      ...(extra.tasks ?? []),
    ],
    links: [link({ task_id: 4, space_id: BOARD, section_id: DOING }), link({ task_id: 1, space_id: BOARD }), link({ task_id: 2, space_id: TEAM }), link({ task_id: 3, space_id: VIEW }), ...(extra.links ?? [])],
    labels,
  }));
  return db;
}

const opened: Db[] = [];
beforeEach(() => vi.mocked(flash).mockClear());
afterEach(async () => { cleanup(); await Promise.all(opened.splice(0).map(db => db.close())); });

/** ⚠️ GROUPED BY DATE, DEADLINE FIRST — a remembered choice (sections and manual order are the default); these tests read the "Today" run. */
async function openMine(locked = false, more?: (db: Db) => Promise<void>, extra?: Parameters<typeof editDb>[0]): Promise<Db> {
  const db = await editDb(extra);
  opened.push(db);
  await more?.(db);
  // Done cards drawn (the list hides them by default since 2026-10-12): these fixtures edit them too.
  await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ group: 'date', sorts: [{ key: 'when', direction: 'asc' }], narrow: { hideDone: false } }));
  render(<DesktopWork db={db} today={TODAY} online={false} mutationsLocked={locked} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await findGroup('Today');
  return db;
}

/** The assignee column starts hidden on My tasks (owner, 2026-10-12, the web's `-assignee`): brought back as a reader would. */
async function showAssignee(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Add column' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Assignee' }));
}

/** Every queued command, as `[tenant, type, args]`. */
async function queued(db: Db): Promise<[number, string, unknown][]> {
  return (await entries(db)).map(entry => [entry.tenantId, entry.type, entry.args]);
}

/** Opens a `MineInlinePicker` and chooses one option. */
async function choose(picker: string, value: string): Promise<void> {
  fireEvent.click(screen.getByTestId(`${picker}-control`));
  fireEvent.click(await screen.findByTestId(`${picker}-option-${value}`));
}

const title = (id: number): HTMLInputElement => screen.getByTestId(`mine-row-title-${id}`) as HTMLInputElement;

/** The opened drawer's title — a box when the reader may edit it, a heading when not. */
async function drawerTitle(timeout?: number): Promise<string> {
  const title = await screen.findByTestId('task-detail-title', undefined, timeout === undefined ? undefined : { timeout });
  return title instanceof HTMLTextAreaElement || title instanceof HTMLInputElement ? title.value : title.textContent ?? '';
}

describe('My tasks inline editing', () => {
  it('queues exactly one command per cell, with the write map\'s args', async () => {
    const db = await openMine();
    await showAssignee();

    fireEvent.change(title(2), { target: { value: 'Renamed' } });
    fireEvent.blur(title(2));
    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual([WS, 'task.update', { task_id: 2, title: 'Renamed', base: { title: 'Team task' } }]));

    await choose('mine-row-cell-priority-2-picker', 'urgent');
    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual([WS, 'task.update', { task_id: 2, priority: 'urgent', base: { priority: 'high' } }]));

    // The board menu is `Label::usableOn`: its board's own and the shared one, not another board's.
    fireEvent.click(screen.getByTestId('mine-row-cell-label-2-menu-trigger'));
    expect(await screen.findByTestId('mine-row-cell-label-2-menu-option-901')).toBeTruthy();
    expect(screen.queryByTestId('mine-row-cell-label-2-menu-option-903')).toBeNull();
    // Both halves go out on every press — `useMineRowEdit.ts`'s own rule,
    // ported: the board set always, the personal set too since the reader
    // has one, even though only the board half moved this press.
    fireEvent.click(screen.getByTestId('mine-row-cell-label-2-menu-option-902'));
    await waitFor(async () => expect((await queued(db)).slice(-2)).toEqual([
      [WS, 'task.labels', { task_id: 2, label_ids: [902] }],
      [WS, 'task.mine_labels', { task_id: 2, label_ids: [] }],
    ]));

    // The reader's own label goes to their own set, and the board set resends unchanged.
    const before = (await queued(db)).length;
    fireEvent.click(await screen.findByTestId('mine-row-cell-label-2-menu-option-900'));
    await waitFor(async () => expect((await queued(db)).slice(-2)).toEqual([
      [WS, 'task.labels', { task_id: 2, label_ids: [902] }],
      [WS, 'task.mine_labels', { task_id: 2, label_ids: [900] }],
    ]));
    expect((await queued(db)).length).toBe(before + 2);

    // A team task files into the reader's own section.
    await choose('mine-row-section-pick-2', String(DOING));
    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual([WS, 'task.place', { task_id: 2, section_id: DOING, at: 'end' }]));

    expect(within(taskRow(2)).queryByText('Waiting to sync')).toBeNull();

    // Last: a new day moves the row to another group, which remounts it.
    fireEvent.click(screen.getByTestId('mine-row-cell-due-2-open'));
    fireEvent.click(await screen.findByTestId('schedule-panel-cal-due-day-2026-09-20'));
    fireEvent.click(screen.getByTestId('schedule-panel-ok'));
    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual([WS, 'task.schedule', { task_id: 2, due_date: '2026-09-20', base: { due_date: TODAY } }]));
    await waitFor(() => expect(listGroups().find(group => group.titles.includes('Renamed'))?.name).not.toBe('Today'));

    // Last of all: handing it to Ada takes it off the reader's list.
    // A team board offers its workspace's people.
    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-2-picker-control'));
    for (const id of ['', String(ME), String(ADA), String(BOB)]) expect(await screen.findByTestId(`mine-row-cell-assignee-2-picker-option-${id}`)).toBeTruthy();
    fireEvent.click(screen.getByTestId(`mine-row-cell-assignee-2-picker-option-${ADA}`));
    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual([WS, 'task.assign', { task_id: 2, assigned_to: ADA }]));

    expect((await queued(db)).map(([, type]) => type)).toEqual([
      'task.update', 'task.update', 'task.labels', 'task.mine_labels', 'task.labels', 'task.mine_labels',
      'task.place', 'task.schedule', 'task.assign',
    ]);
    expect(flash).not.toHaveBeenCalled();
  });

  it('double-toggles the reader\'s own label on then off before a re-read, and ends with both sets off', async () => {
    const db = await openMine();
    fireEvent.click(screen.getByTestId('mine-row-cell-label-2-menu-trigger'));
    // On, then off again — no wait between the two presses, before either
    // press's own admission (and the revision bump it queues) has settled.
    fireEvent.click(await screen.findByTestId('mine-row-cell-label-2-menu-option-900'));
    fireEvent.click(screen.getByTestId('mine-row-cell-label-2-menu-option-900'));

    await waitFor(async () => expect((await queued(db)).slice(-2)).toEqual([
      [WS, 'task.labels', { task_id: 2, label_ids: [] }],
      [WS, 'task.mine_labels', { task_id: 2, label_ids: [] }],
    ]));
  });

  it('double-toggles a board label on then off before a re-read, the mirror case', async () => {
    const db = await openMine();
    fireEvent.click(screen.getByTestId('mine-row-cell-label-2-menu-trigger'));
    fireEvent.click(await screen.findByTestId('mine-row-cell-label-2-menu-option-902'));
    fireEvent.click(screen.getByTestId('mine-row-cell-label-2-menu-option-902'));

    await waitFor(async () => expect((await queued(db)).slice(-2)).toEqual([
      [WS, 'task.labels', { task_id: 2, label_ids: [] }],
      [WS, 'task.mine_labels', { task_id: 2, label_ids: [] }],
    ]));
  });

  it('queues two quick edits both, in order', async () => {
    const db = await openMine();

    // No await between them: the second arrives while the first is being admitted.
    fireEvent.click(screen.getByTestId('mine-row-cell-priority-1-picker-control'));
    fireEvent.click(screen.getByTestId('mine-row-cell-priority-1-picker-option-low'));
    fireEvent.change(title(1), { target: { value: 'Quick rename' } });
    fireEvent.blur(title(1));

    await waitFor(async () => expect((await queued(db)).map(([, type, args]) => [type, args])).toEqual([
      ['task.update', { task_id: 1, priority: 'low', base: { priority: 'medium' } }],
      ['task.update', { task_id: 1, title: 'Quick rename', base: { title: 'Home task' } }],
    ]));
    expect(flash).not.toHaveBeenCalled();
  });

  it('reverts a refused edit, flashes the row and shows one toast', async () => {
    const db = await openMine();
    const row = taskRow(2);
    const idle = row.style.backgroundColor;
    // Admission refuses a task this device no longer holds.
    await db.run('delete from tasks where tenant_id = ? and id = ?', [WS, 2]);

    await choose('mine-row-cell-priority-2-picker', 'urgent');

    await waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
    expect(vi.mocked(flash).mock.calls[0][1]).toBe('danger');
    await waitFor(() => expect(within(screen.getByTestId('mine-row-cell-priority-2')).getByText('High')).toBeTruthy());
    expect(taskRow(2).style.backgroundColor).not.toBe(idle);
    expect(await queued(db)).toEqual([]);
  });

  // Item 2: an empty/over-long title is refused at ADMISSION
  // (`actions/commands.ts`'s own `task.update` case), the same "reverts red
  // with one toast immediately, nothing queued" `TaskDetail.tsx`'s Save
  // button gives an empty title client-side — a row cell has no such gate.
  it('refuses a whitespace-only title at admission, reverts with one toast, nothing queued', async () => {
    const db = await openMine();
    const before = title(1).value;

    fireEvent.change(title(1), { target: { value: '   ' } });
    fireEvent.blur(title(1));

    await waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
    expect(vi.mocked(flash).mock.calls[0][1]).toBe('danger');
    await waitFor(() => expect(title(1).value).toBe(before));
    expect(await queued(db)).toEqual([]);
  });

  it('refuses a title over 255 characters at admission, reverts with one toast, nothing queued', async () => {
    const db = await openMine();
    const before = title(1).value;

    fireEvent.change(title(1), { target: { value: 'x'.repeat(256) } });
    fireEvent.blur(title(1));

    await waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
    expect(vi.mocked(flash).mock.calls[0][1]).toBe('danger');
    await waitFor(() => expect(title(1).value).toBe(before));
    expect(await queued(db)).toEqual([]);
  });

  it('draws no controls on a viewer\'s row, and the section picker on every editable one', async () => {
    await openMine();

    expect(screen.getByTestId('mine-row-title-3').tagName).not.toBe('INPUT');
    expect(screen.queryByTestId('mine-row-cell-priority-3-picker')).toBeNull();
    expect(screen.queryByTestId('mine-row-cell-assignee-3-picker')).toBeNull();
    expect(screen.queryByTestId('mine-row-section-pick-3')).toBeNull();
    // Medium draws no chip, the web's rule for a read-only row.
    expect(within(screen.getByTestId('mine-row-cell-priority-3')).queryByText('Medium')).toBeNull();

    for (const id of [1, 2]) {
      expect(title(id).tagName).toBe('INPUT');
      expect(screen.getByTestId(`mine-row-section-pick-${id}`)).toBeTruthy();
    }
  });

  it('draws no controls at all while mutations are locked', async () => {
    await openMine(true);

    for (const id of [1, 2, 3]) {
      expect(screen.getByTestId(`mine-row-title-${id}`).tagName).not.toBe('INPUT');
      expect(screen.queryByTestId(`mine-row-cell-priority-${id}-picker`)).toBeNull();
    }
  });

  it('offers a personal home row "Unassigned" and the reader only', async () => {
    await openMine();
    await showAssignee();

    fireEvent.click(screen.getByTestId('mine-row-cell-assignee-1-picker-control'));
    const list = await screen.findByTestId('mine-row-cell-assignee-1-picker-list');
    expect([...list.querySelectorAll('[data-testid^="mine-row-cell-assignee-1-picker-option-"]')].map(node => node.getAttribute('data-testid')))
      .toEqual(['mine-row-cell-assignee-1-picker-option-', `mine-row-cell-assignee-1-picker-option-${ME}`]);
  });

  it('clears the due date with exactly two nulls', async () => {
    const db = await openMine();

    fireEvent.click(screen.getByTestId('mine-row-cell-due-1-clear'));

    await waitFor(async () => expect(await queued(db)).toHaveLength(1));
    const [[, type, args]] = await queued(db);
    expect(type).toBe('task.schedule');
    expect(args).toEqual({ task_id: 1, due_date: null, due_time: null, base: { due_date: TODAY, due_time: null } });
  });

  it('completes a task moved into a done section, here and in the store', async () => {
    const db = await openMine();

    await choose('mine-row-section-pick-1', String(DONE));

    await waitFor(async () => expect(await queued(db)).toEqual([[WS, 'task.place', { task_id: 1, section_id: DONE, at: 'end' }]]));
    await waitFor(() => expect(screen.getByTestId('mine-row-checkbox-1').getAttribute('aria-checked')).toBe('true'));
    expect((await db.get<{ completed_at: string | null }>('select completed_at from tasks where tenant_id = ? and id = ?', [WS, 1]))?.completed_at).not.toBeNull();
  });

  it('keeps a done task done when it moves between two open sections', async () => {
    const db = await openMine();
    expect(screen.getByTestId('mine-row-checkbox-4').getAttribute('aria-checked')).toBe('true');

    await choose('mine-row-section-pick-4', String(LATER));

    await waitFor(async () => expect(await queued(db)).toEqual([[WS, 'task.place', { task_id: 4, section_id: LATER, at: 'end' }]]));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.getByTestId('mine-row-checkbox-4').getAttribute('aria-checked')).toBe('true');
  });

  it('leaves the browser its own menu and keys inside a cell, and the row its own', async () => {
    await openMine();

    // Right-click in the title box is the browser's.
    expect(fireEvent.contextMenu(title(2), { clientX: 10, clientY: 10 })).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
    // Enter in the title box opens nothing.
    fireEvent.keyDown(title(2), { key: 'Enter' });
    expect(screen.queryByTestId('task-detail')).toBeNull();

    fireEvent.contextMenu(taskRow(2), { clientX: 10, clientY: 10 });
    expect(await screen.findByTestId(`mine-row-menu-${WS}:2-panel`)).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });

    taskRow(2).focus();
    fireEvent.keyDown(taskRow(2), { key: 'Enter' });
    expect(await drawerTitle()).toBe('Team task');
  });
});

/**
 * B5 — the due cell opens task detail's own schedule panel in a popover, as
 * the web's `MineDateCell` opens `SchedulePickerHost`; OK queues ONE
 * `task.schedule` carrying every column the panel names.
 */
describe('My tasks due panel', () => {
  it('queues one task.schedule for "Tomorrow 09:00" and closes', async () => {
    const db = await openMine();

    fireEvent.click(screen.getByTestId('mine-row-cell-due-1-open'));
    fireEvent.click(await screen.findByTestId('schedule-panel-quick-tomorrow'));
    fireEvent.click(screen.getByTestId('schedule-panel-row-time-open'));
    fireEvent.click(screen.getByTestId('schedule-panel-times-time-option-09:00'));
    fireEvent.click(screen.getByTestId('schedule-panel-ok'));

    await waitFor(async () => expect(await queued(db)).toEqual([
      [WS, 'task.schedule', { task_id: 1, due_date: '2026-09-06', due_time: '09:00', base: { due_date: TODAY, due_time: null } }],
    ]));
    await waitFor(() => expect(screen.queryByTestId('schedule-panel-ok')).toBeNull());
    expect(within(taskRow(1)).queryByText('Waiting to sync')).toBeNull();
    // The row shows the day only — the web's row.
    expect(screen.getByTestId('mine-row-cell-due-1-said').textContent).toBe('Tomorrow');
    expect(flash).not.toHaveBeenCalled();
  });

  it('opens holding the columns a row does not carry, and a press outside discards the edit', async () => {
    const db = await openMine(false, async db => {
      await db.run('update tasks set start_date = ?, reminder_offset_minutes = ? where tenant_id = ? and id = ?', ['2026-09-01', 30, WS, 1]);
    });

    fireEvent.click(screen.getByTestId('mine-row-cell-due-1-open'));
    // The picker has no reminder row since R2 (reminders live beside Due in the drawer).
    fireEvent.click(await screen.findByTestId('schedule-panel-quick-tomorrow'));
    fireEvent.mouseDown(document.body);

    await waitFor(() => expect(screen.queryByTestId('schedule-panel-ok')).toBeNull());
    expect(await queued(db)).toEqual([]);
  });

  it('keeps the panel and its edit on a refusal, with one toast', async () => {
    const db = await openMine();
    fireEvent.click(screen.getByTestId('mine-row-cell-due-2-open'));
    fireEvent.click(await screen.findByTestId('schedule-panel-quick-tomorrow'));
    await db.run('delete from tasks where tenant_id = ? and id = ?', [WS, 2]);
    fireEvent.click(screen.getByTestId('schedule-panel-ok'));

    await waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
    expect(vi.mocked(flash).mock.calls[0][1]).toBe('danger');
    expect(screen.getByTestId('schedule-panel-ok')).toBeTruthy();
    expect(await queued(db)).toEqual([]);
  });

  it('leaves focus alone when another row\'s panel opened while the save was admitted', async () => {
    const db = await openMine();
    fireEvent.click(screen.getByTestId('mine-row-cell-due-1-open'));
    fireEvent.click(await screen.findByTestId('schedule-panel-quick-tomorrow'));
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    fireEvent.click(screen.getByTestId('schedule-panel-ok'));
    // Before the first save is admitted, the second row's panel.
    fireEvent.click(screen.getByTestId('mine-row-cell-due-2-open'));

    await waitFor(async () => expect((await queued(db)).map(one => one[1])).toEqual(['task.schedule']));
    expect(within(taskRow(1)).queryByText('Waiting to sync')).toBeNull();
    expect(await screen.findByTestId('schedule-panel-ok')).toBeTruthy();
    // Row 1's anchor is never focused — its panel was no longer the open one.
    expect(focus.mock.contexts.map(node => (node as HTMLElement).getAttribute('data-testid'))).not.toContain('mine-row-cell-due-1-open');
    focus.mockRestore();
  });

  it('opens on a sub-task row too', async () => {
    const db = await openMine(false, undefined, { tasks: [task({ id: 5, space_id: BOARD, title: 'Kid', parent_task_id: 1 })], links: [link({ task_id: 5, space_id: BOARD })] });
    fireEvent.click(await screen.findByTestId('mine-row-twisty-1'));

    fireEvent.click(await screen.findByTestId('mine-row-child-cell-due-5-open'));
    fireEvent.click(await screen.findByTestId('schedule-panel-quick-week'));
    fireEvent.click(screen.getByTestId('schedule-panel-ok'));

    await waitFor(async () => expect(await queued(db)).toEqual([
      [WS, 'task.schedule', { task_id: 5, due_date: '2026-09-12', base: { due_date: TODAY } }],
    ]));
  });

  it('draws no panel cell on a viewer\'s row or while locked', async () => {
    await openMine(true);
    expect(screen.queryByTestId('mine-row-cell-due-1-open')).toBeNull();
    cleanup();
    await openMine();
    expect(screen.queryByTestId('mine-row-cell-due-3-open')).toBeNull();
  });
});
