import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesktopWork, MINE_TOOLBAR_KEY } from '../../screens/DesktopWork';
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberPeople, rememberWorkspaces, writeMark } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import type { LinkRow, SectionRow, SpaceRow, TaskRow } from '@piju/core/wire/types';
import { findGroup, groupNames, listGroups, rowTitles, taskRow } from './mineListDom';
import { listFirst } from './fixture';

/**
 * The bulk bar's priority/assign/section acts, shift-range selection and
 * Escape — parity with `resources/js/web/app/mine/useMineSelection.ts`.
 * `Mine.test.tsx` already covers the toolbar (filters/sort/group) against
 * `mineDb()`; this file's own fixture adds a second section, a second,
 * NON-personal board (`ownsPickers` — see `Mine.tsx`), and a task that is
 * merely CROSS-LISTED onto the personal board without being home there
 * (D2) — `mineDb()` puts everything on the one personal board, home, and
 * could never fail either check.
 */
const TODAY = '2026-09-05';
const WS = 1;
const ME = 501;
const ADA = 502;
const BOARD = 11;
const OTHER_BOARD = 12;
const DOING = 21;
const LATER = 22;

const space = (over: Partial<SpaceRow> & { id: number; name: string }): SpaceRow => ({
  color: null, icon: null, icon_emoji: null, icon_url: null,
  visibility: 'private', archived_at: null, updated_at: null,
  ...over,
});

const section = (over: Partial<SectionRow> & { id: number; space_id: number; name: string }): SectionRow => ({
  rank: 'a', is_done_section: false, updated_at: null,
  ...over,
});

const task = (over: Partial<TaskRow> & { id: number; space_id: number; title: string }): TaskRow => ({
  parent_task_id: null, description: null, client_token: null, type: 'task',
  assigned_to: null, start_date: null, due_date: null, due_time: null,
  duration_minutes: null, priority: 'medium',
  completed_at: null, updated_at: '2026-09-01T09:00:00+00:00',
  ...over,
});

const link = (over: Partial<LinkRow> & { task_id: number; space_id: number }): LinkRow => ({
  section_id: null, rank: 'a', is_home: true, is_listed: true, ...over,
});

const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] },
  ...over,
});

async function bulkDb(): Promise<Db> {
  const db = await freshDb();
  await listFirst(db);

  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await rememberPeople(db, WS, [{ id: ME, name: 'Reader', initials: 'R' }, { id: ADA, name: 'Ada', initials: 'A' }]);

  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space({ id: BOARD, name: 'My board' }), space({ id: OTHER_BOARD, name: 'Other board' })],
    sections: [
      section({ id: DOING, space_id: BOARD, name: 'Doing', rank: 'a' }),
      section({ id: LATER, space_id: BOARD, name: 'Later', rank: 'b' }),
    ],
    tasks: [
      task({ id: 1, space_id: BOARD, title: 'Alpha', priority: 'low', due_date: TODAY }),
      task({ id: 2, space_id: BOARD, title: 'Beta', priority: 'low', due_date: TODAY, assigned_to: ADA }),
      task({ id: 3, space_id: BOARD, title: 'Gamma', priority: 'low', due_date: TODAY }),
      // Assigned to the reader, but lives on a board that is not their own —
      // `ownsPickers` must not offer the assignee/section pickers once this
      // one is ticked alongside a personal-board row.
      // ⚠️ NOT DUE TODAY — kept out of the "Today" group's own run so the
      // shift-range test below (Alpha through Gamma) cannot accidentally
      // sweep this one in too.
      task({ id: 4, space_id: OTHER_BOARD, title: 'Delta elsewhere', priority: 'low', due_date: '2026-09-20', assigned_to: ME }),
      // D2: its own HOME board is the OTHER one, and it is merely
      // cross-listed onto the personal board (`is_home: false`) — a row
      // `personalSections()` still lists (`is_listed = 1`), which is
      // exactly the case `isHome` exists to tell apart from a real home row.
      task({ id: 5, space_id: OTHER_BOARD, title: 'Epsilon listed', priority: 'low', due_date: '2026-09-21' }),
    ],
    links: [
      link({ task_id: 1, space_id: BOARD, section_id: DOING }),
      link({ task_id: 2, space_id: BOARD, section_id: DOING }),
      link({ task_id: 3, space_id: BOARD, section_id: null }),
      link({ task_id: 4, space_id: OTHER_BOARD }),
      link({ task_id: 5, space_id: OTHER_BOARD }),
      link({ task_id: 5, space_id: BOARD, is_home: false, section_id: null }),
    ],
  }));

  return db;
}

const opened: Db[] = [];
afterEach(async () => { cleanup(); await Promise.all(opened.splice(0).map(db => db.close())); });

/**
 * ⚠️ GROUPED BY DATE, DEADLINE FIRST — a remembered choice, since sections
 * and manual order are the default now: these tests are about ticks and
 * ranges across the "Today" run, not about the default grouping.
 */
async function openMine(db: Db) {
  await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ group: 'date', sorts: [{ key: 'when', direction: 'asc' }] }));
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await findGroup('Today');
}

/** The assignee column starts hidden on My tasks (owner, 2026-10-12, the web's `-assignee`): brought back as a reader would. */
async function showAssignee() {
  fireEvent.click(screen.getByRole('button', { name: 'Add column' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Assignee' }));
}

// `findBy`, not `getBy` — a redraw following a bulk act can pass through a
// transient "Reading saved tasks…" frame before settling (the local
// projection's own re-fetch on every write, `DesktopWork.tsx`'s `command()`),
// so a caller that just finished one bulk act needs to wait the toggle back
// rather than assume it is already on screen.
async function enterSelecting() {
  fireEvent.click(await screen.findByTestId('mine-bulk-toggle'));
}

async function queueArgsFor(db: Db, type: string, taskId: number): Promise<Record<string, unknown> | undefined> {
  const rows = await db.all<{ args: string }>(
    'select args from queue where type = ? and target_task_id = ? order by seq desc limit 1',
    [type, taskId],
  );
  return rows[0] ? (JSON.parse(rows[0].args) as Record<string, unknown>) : undefined;
}

describe('the My tasks bulk bar', () => {
  it('keeps the row\'s own details on screen while selecting, instead of collapsing to a bare title', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);

    await screen.findByDisplayValue('Alpha');
    // The priority chip drawn by the ordinary row.
    expect(screen.getAllByText('Low').length).toBeGreaterThan(0);

    await enterSelecting();

    // ⚠️ SAME ROW MODEL — the title and the priority chip both still on
    // screen once ticks appear; the old bulk mode replaced the whole row
    // with a bare title button.
    expect(screen.getAllByRole('checkbox', { name: 'Select this task' }).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Low').length).toBeGreaterThan(0);
  });

  it('P4/P5: the tick is the row\'s only control while selecting — no press-to-open on the name or the tick itself', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    const ticks = screen.getAllByRole('checkbox', { name: 'Select this task' });
    fireEvent.click(ticks[0]);

    // Still on My tasks — no navigation to the task's own detail screen.
    expect(groupNames()).toContain('Today');
    expect(screen.getByTestId('mine-bulk-bar')).toBeTruthy();

    // No ○, no open button and no ⋯ while selecting, and Enter on the
    // focused row opens nothing — the shared row's own `selecting` gate.
    expect(screen.queryByTestId('mine-row-checkbox-1')).toBeNull();
    expect(screen.queryAllByLabelText('Open task details')).toHaveLength(0);
    expect(screen.queryAllByLabelText('More actions')).toHaveLength(0);
    taskRow(1).focus();
    fireEvent.keyDown(taskRow(1), { key: 'Enter' });
    fireEvent.click(screen.getByDisplayValue('Alpha'));
    expect(screen.queryByTestId('task-detail')).toBeNull();
    expect(groupNames()).toContain('Today');
  });

  it('bulk-sets priority for every ticked row, keeps selecting mode on, and reports the count', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    const ticks = screen.getAllByRole('checkbox', { name: 'Select this task' });
    fireEvent.click(ticks[0]);
    fireEvent.click(ticks[1]);

    fireEvent.click(screen.getByTestId('mine-bulk-bar-priority-control'));
    fireEvent.click(await screen.findByTestId('mine-bulk-bar-priority-option-urgent'));

    await waitFor(() => expect(screen.getAllByText('Urgent').length).toBe(2));
    // Gamma and Epsilon were never ticked and keep their own priority.
    expect(screen.getAllByText('Low').length).toBe(3);

    // P2: still selecting, and the ticks — not the mode — are what cleared.
    expect(screen.getByTestId('mine-bulk-toggle-label').textContent).toBe('Cancel');
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('0 selected');
    await waitFor(() => expect(screen.getAllByText('2 updated.').length).toBeGreaterThan(0));
  });

  it('bulk-sets a deadline for every ticked row as queued task.schedule, and clearing drops the time too', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select this task' })[0]);
    fireEvent.change(screen.getByTestId('mine-bulk-bar-deadline-input'), { target: { value: '2026-10-02' } });
    await waitFor(() => expect(screen.getAllByText('1 updated.').length).toBeGreaterThan(0));
    const [first] = await db.all<{ id: number }>('select id from tasks where tenant_id = ? and due_date = ?', [WS, '2026-10-02']);
    expect(first).toBeDefined();
    expect(await queueArgsFor(db, 'task.schedule', first.id)).toMatchObject({ task_id: first.id, due_date: '2026-10-02' });

    fireEvent.click(within(taskRow(first.id)).getByRole('checkbox', { name: 'Select this task' }));
    fireEvent.click(screen.getByTestId('mine-bulk-bar-deadline-clear'));
    await waitFor(async () => expect(await db.all('select id from tasks where tenant_id = ? and due_date = ?', [WS, '2026-10-02'])).toEqual([]));
  });

  it('D1: offers only "Unassigned" and the reader — never a colleague a card happens to be assigned to', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await showAssignee();
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    const ticks = screen.getAllByRole('checkbox', { name: 'Select this task' });
    fireEvent.click(ticks[0]);

    fireEvent.click(screen.getByTestId('mine-bulk-bar-assignee-control'));
    const listbox = await screen.findByTestId('mine-bulk-bar-assignee-list');
    const optionLabels = within(listbox).getAllByRole('option').map((el) => el.getAttribute('aria-label'));
    expect(optionLabels).toEqual(['Unassigned', 'Reader']);
    expect(optionLabels).not.toContain('Ada');

    fireEvent.click(screen.getByTestId(`mine-bulk-bar-assignee-option-${ME}`));
    await waitFor(() => expect(within(taskRow(1)).getByText('Reader')).toBeTruthy());
  });

  it('D2: pickers are shut once a selection includes a row that is only cross-listed, not home, on the personal board', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);

    // Epsilon is due 2026-09-21, in the "Later" group — cross-listed onto
    // the personal board (not home there), so `mineWhere`'s `PERSONAL` half
    // already draws it under the default `all` scope; no narrowing needed.
    await screen.findByDisplayValue('Epsilon listed');

    await enterSelecting();
    fireEvent.click(within(taskRow(5)).getByRole('checkbox', { name: 'Select this task' })); // Epsilon — cross-listed, not home

    const shutSection = screen.getByTestId('mine-bulk-bar-section');
    expect(shutSection.getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByTestId('mine-bulk-bar-section-control')).toBeNull();
    const shutAssignee = screen.getByTestId('mine-bulk-bar-assignee');
    expect(shutAssignee.getAttribute('aria-disabled')).toBe('true');
  });

  it('a stored scope: personal is ignored after a restart — a leftover must not silently narrow the list with no control to undo it', async () => {
    const db = await bulkDb();
    opened.push(db);
    await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify({ scope: 'personal' }));
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));

    // `personal` scope drops "Delta elsewhere" (assigned to the reader, home
    // on another board, not the personal one) — drawn again means the stored
    // scope was ignored and the default, `all`, was used instead.
    await waitFor(() => expect(rowTitles()).toContain('Delta elsewhere'));
  });

  it('P: offers only THE personal board\'s sections — a row home on another marked board owns no picker', async () => {
    const db = await bulkDb();
    opened.push(db);
    // A second workspace still marking a board of its own as the reader's
    // (pulled before the one-board reconciliation), with a section the
    // server's `place()` would refuse: `personalFor()` is board 11.
    await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
    await applyPull(db, 2, page({
      personalSpaceId: 30,
      spaces: [space({ id: 30, name: 'Old board' })],
      sections: [section({ id: 31, space_id: 30, name: 'Studio doing' })],
      tasks: [task({ id: 40, space_id: 30, title: 'Studio own', due_date: TODAY })],
      links: [link({ task_id: 40, space_id: 30 })],
    }));
    await openMine(db);
    await screen.findByDisplayValue('Studio own');

    await enterSelecting();
    fireEvent.click(within(taskRow(40)).getByRole('checkbox', { name: 'Select this task' }));
    expect(screen.getByTestId('mine-bulk-bar-section').getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByTestId('mine-bulk-bar-section-control')).toBeNull();

    fireEvent.click(within(taskRow(40)).getByRole('checkbox', { name: 'Select this task' }));
    fireEvent.click(within(taskRow(1)).getByRole('checkbox', { name: 'Select this task' }));
    fireEvent.click(screen.getByTestId('mine-bulk-bar-section-control'));
    await screen.findByTestId(`mine-bulk-bar-section-option-${DOING}`);
    expect(screen.queryByTestId('mine-bulk-bar-section-option-31')).toBeNull();
  });

  it('B1b: a section move queues task.place — the reader\'s placement — and leaves the board link where it was', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    fireEvent.click(screen.getByTestId('mine-group-trigger'));
    fireEvent.click(await screen.findByTestId('mine-group-option-section'));
    await findGroup('Doing');

    await enterSelecting();
    // Alpha's own tick — "No section" is the first group now, as on the web.
    fireEvent.click(within(taskRow(1)).getByRole('checkbox', { name: 'Select this task' }));

    fireEvent.click(screen.getByTestId('mine-bulk-bar-section-control'));
    fireEvent.click(await screen.findByTestId(`mine-bulk-bar-section-option-${LATER}`));

    await waitFor(() => {
      expect(listGroups().find(group => group.name === 'Later')?.titles).toContain('Alpha');
    });

    expect(await queueArgsFor(db, 'task.place', 1)).toEqual({ task_id: 1, section_id: LATER, at: 'end' });
    expect(await queueArgsFor(db, 'task.move', 1)).toBeUndefined();
    expect(await db.all('select section_id from links where tenant_id = ? and task_id = 1', [WS])).toEqual([{ section_id: DOING }]);
  });

  it('B1b: a team task the reader placed in a personal section stays under "Assigned to me" as on the web, with the section on its row', async () => {
    const db = await bulkDb();
    opened.push(db);
    await db.run('insert into mine_links (tenant_id, task_id, section_id, rank) values (?, 4, ?, ?)', [WS, LATER, 'a']);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    fireEvent.click(screen.getByTestId('mine-group-trigger'));
    fireEvent.click(await screen.findByTestId('mine-group-option-section'));
    await findGroup('Later');

    expect(listGroups().find(group => group.name === 'Later')?.titles).toEqual([]);
    expect(listGroups().find(group => group.name === 'Assigned to me')?.titles).toContain('Delta elsewhere');
    // An editable row's section is its picker's chosen option.
    fireEvent.click(within(taskRow(4)).getByTestId('mine-row-section-pick-4-control'));
    expect((await screen.findByTestId(`mine-row-section-pick-4-option-${LATER}`)).getAttribute('aria-selected')).toBe('true');
  });

  it('B1b: a section move into a done section completes the row here', async () => {
    const db = await bulkDb();
    opened.push(db);
    await db.run(
      "insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (?, 23, ?, 'Done', 'c', 1)",
      [WS, BOARD],
    );
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select this task' })[0]);
    fireEvent.click(screen.getByTestId('mine-bulk-bar-section-control'));
    fireEvent.click(await screen.findByTestId('mine-bulk-bar-section-option-23'));

    await waitFor(async () => {
      expect((await db.get<{ completed_at: string | null }>('select completed_at from tasks where tenant_id = ? and id = 1', [WS]))?.completed_at).not.toBeNull();
    });
    expect(await queueArgsFor(db, 'task.place', 1)).toEqual({ task_id: 1, section_id: 23, at: 'end' });
  });

  it('extends a selection with shift-click, and Escape clears it without acting', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    const ticks = () => screen.getAllByRole('checkbox', { name: 'Select this task' });
    fireEvent.click(ticks()[0]);

    fireEvent.keyDown(window, { key: 'Shift' });
    // Gamma is the third row under "Today" (Alpha, Beta, Gamma).
    fireEvent.click(ticks()[2]);
    fireEvent.keyUp(window, { key: 'Shift' });

    // Alpha, Beta and Gamma are adjacent under "Today" — the range in
    // between (Beta) is picked up too, without a click of its own.
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('3 selected');

    fireEvent.keyDown(document, { key: 'Escape' });

    // The bar is gone and nothing was acted on — every row keeps its own
    // original priority.
    expect(screen.queryByTestId('mine-bulk-bar')).toBeNull();
    expect(screen.getByTestId('mine-bulk-toggle-label').textContent).toBe('Bulk select');
    // Alpha, Beta, Gamma, Delta and Epsilon all keep their own 'low' priority — nothing was acted on.
    expect(screen.getAllByText('Low').length).toBe(5);
  });

  it('Shift stuck: a window blur clears it, so the next click does not extend a stale range', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    const ticks = () => screen.getAllByRole('checkbox', { name: 'Select this task' });
    fireEvent.click(ticks()[0]);

    fireEvent.keyDown(window, { key: 'Shift' });
    // The window loses focus (alt-tab) WITHOUT its own keyup ever firing.
    fireEvent(window, new Event('blur'));
    fireEvent.click(ticks()[2]);

    // Gamma alone toggled — no range from Alpha through it.
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('2 selected');
  });

  it('D3: a tick whose row leaves the view under a new filter is dropped, and an act touches only what is left', async () => {
    const db = await bulkDb();
    opened.push(db);
    await db.run(`update tasks set priority = 'high' where id = 2`);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    const ticks = () => screen.getAllByRole('checkbox', { name: 'Select this task' });
    fireEvent.click(ticks()[0]); // Alpha — low
    fireEvent.click(ticks()[1]); // Beta — high

    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('2 selected');

    // Narrow to high priority — Alpha leaves the view.
    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByTestId('mine-filters-add'));
    fireEvent.click(screen.getByTestId('mine-filters-add-priority'));
    fireEvent.click(await screen.findByTestId('mine-filters-select-priority-control'));
    fireEvent.click(await screen.findByTestId('mine-filters-select-priority-option-high'));

    await waitFor(() => expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('1 selected'));

    fireEvent.click(screen.getByTestId('mine-bulk-bar-priority-control'));
    fireEvent.click(await screen.findByTestId('mine-bulk-bar-priority-option-urgent'));

    await waitFor(() => expect(screen.getAllByText('1 updated.').length).toBeGreaterThan(0));
    expect(await db.all('select id, priority from tasks where id in (1, 2) order by id')).toEqual([{ id: 1, priority: 'low' }, { id: 2, priority: 'urgent' }]);
  });

  it('Escape inside an open picker closes the picker, not the whole selection', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select this task' })[0]);

    const control = screen.getByTestId('mine-bulk-bar-priority-control');
    fireEvent.click(control);
    await screen.findByTestId('mine-bulk-bar-priority-option-urgent');

    fireEvent.keyDown(control, { key: 'Escape' });

    // The listbox answered Escape (and called `preventDefault()`) before the
    // document-level "clear the whole selection" binding ever saw it.
    expect(screen.queryByTestId('mine-bulk-bar-priority-option-urgent')).toBeNull();
    expect(screen.getByTestId('mine-bulk-bar')).toBeTruthy();
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('1 selected');
  });

  it('Escape with a toolbar panel open closes the panel and refocuses its trigger, not the selection', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select this task' })[0]);
    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    expect(screen.getByTestId('mine-sort-panel')).toBeTruthy();

    screen.getByTestId('mine-sort-close').focus();
    fireEvent.keyDown(screen.getByTestId('mine-sort-close'), { key: 'Escape' });

    expect(screen.queryByTestId('mine-sort-panel')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('mine-sort-trigger'));
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('1 selected');

    // With no panel open, the same Escape is the selection's.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByTestId('mine-bulk-bar')).toBeNull();
  });

  it('Escape inside a filter panel\'s open select closes the select only — the panel and the ticks stay', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select this task' })[0]);
    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByTestId('mine-filters-add'));
    fireEvent.click(await screen.findByTestId('mine-filters-add-priority'));
    const control = await screen.findByTestId('mine-filters-select-priority-control');
    fireEvent.click(control);
    await screen.findByTestId('mine-filters-select-priority-list');

    fireEvent.keyDown(control, { key: 'Escape' });

    expect(screen.queryByTestId('mine-filters-select-priority-list')).toBeNull();
    expect(screen.getByTestId('mine-filters-panel')).toBeTruthy();
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('1 selected');
  });

  it('P1: deletes through the product\'s own confirm dialog, with the web\'s exact words, and Cancel keeps the selection', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await screen.findByDisplayValue('Alpha');

    await enterSelecting();
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select this task' })[0]);

    fireEvent.click(screen.getByTestId('mine-bulk-bar-delete'));

    const title = await screen.findByText('Delete the selected tasks?');
    expect(title).toBeTruthy();
    expect(screen.getByText('They go to the bin, and you can bring them back from there.')).toBeTruthy();
    expect(screen.getByText('Their sub-tasks go with them — bar any that are on a space of their own.')).toBeTruthy();

    // Cancel: no delete happens, and the tick survives.
    fireEvent.click(screen.getByTestId('desktop-delete-confirm-cancel'));
    expect(screen.queryByText('Delete the selected tasks?')).toBeNull();
    expect(screen.getByTestId('mine-bulk-bar-count').textContent).toBe('1 selected');
    expect(await screen.findByDisplayValue('Alpha')).toBeTruthy();

    // Confirm: the row is gone, selecting mode stays on, and the report flashes.
    fireEvent.click(screen.getByTestId('mine-bulk-bar-delete'));
    await screen.findByText('Delete the selected tasks?');
    fireEvent.click(screen.getByTestId('desktop-delete-confirm-confirm'));

    await waitFor(() => expect(screen.queryByDisplayValue('Alpha')).toBeNull());
    expect(screen.getByTestId('mine-bulk-toggle-label').textContent).toBe('Cancel');
    await waitFor(() => expect(screen.getAllByText('1 updated.').length).toBeGreaterThan(0));
  });

  it('bulk-assigns every ticked row to the reader', async () => {
    const db = await bulkDb();
    opened.push(db);
    await openMine(db);
    await showAssignee();
    await screen.findByDisplayValue('Gamma');

    await enterSelecting();
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select this task' })[2]); // Gamma

    fireEvent.click(screen.getByTestId('mine-bulk-bar-assignee-control'));
    fireEvent.click(await screen.findByTestId(`mine-bulk-bar-assignee-option-${ME}`));

    await waitFor(() => expect(within(taskRow(3)).getByText('Reader')).toBeTruthy());
  });
});
