import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { DesktopWork, MINE_TOOLBAR_KEY } from '../../screens/DesktopWork';
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberWorkspaces, writeMark } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import { entries } from '@piju/core/store/queue';
import type { FieldDefinitionRow, LinkRow, SpaceRow, TaskRow } from '@piju/core/wire/types';
import { flash } from '../../chrome/FlashHost';
import { findGroup, groupNames, rowTitles } from './mineListDom';
import { listFirst } from './fixture';

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));

/**
 * B6b — custom fields on the desktop's My Tasks, as the web draws them: the
 * personal board's templated fields are columns, a team board's answer folds
 * on read-only, a home row edits through one `task.field`, and the toolbar
 * filters, groups and sorts by a field.
 */
const TODAY = '2026-09-05';
const WS = 1;
const ME = 501;
const BOARD = 11;
const TEAM = 12;
const STATUS = 601;
const BUDGET = 602;
const TEAM_STATUS = 611;

const space = (id: number, name: string): SpaceRow => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'team', archived_at: null, updated_at: null,
});
const task = (id: number, spaceId: number, title: string, over: Partial<TaskRow> = {}): TaskRow => ({
  id, space_id: spaceId, title, parent_task_id: null, description: null, client_token: null, type: 'task', assigned_to: null,
  start_date: null, due_date: TODAY, due_time: null, duration_minutes: null, priority: 'medium',
  completed_at: null, updated_at: '2026-09-01T09:00:00+00:00', ...over,
});
const link = (taskId: number, spaceId: number): LinkRow => ({ task_id: taskId, space_id: spaceId, section_id: null, rank: `a${taskId}`, is_home: true, is_listed: true });
const field = (id: number, spaceId: number, name: string, type: FieldDefinitionRow['type']): FieldDefinitionRow => ({
  id, space_id: spaceId, name, type, template_key: type === 'select' ? 'status' : 'budget', rank: String(id),
  options: type === 'select' ? JSON.stringify([{ label: 'Doing', color: '#22c55e' }, { label: 'Done', color: null }]) : null,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

const opened: Db[] = [];
let rerender: (ui: ReactNode) => void = () => undefined;
beforeEach(() => vi.mocked(flash).mockClear());
afterEach(async () => { cleanup(); await Promise.all(opened.splice(0).map(db => db.close())); });

async function openMine(mark: object = { group: 'date' }, heading = 'Today'): Promise<Db> {
  const db = await freshDb();
  await listFirst(db);
  opened.push(db);
  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space(BOARD, 'My board'), space(TEAM, 'Team')],
    spaceRoles: [{ space_id: BOARD, role: 'owner' }, { space_id: TEAM, role: 'editor' }],
    tasks: [task(1, BOARD, 'Home one'), task(2, BOARD, 'Home two'), task(3, TEAM, 'Team three', { assigned_to: ME })],
    links: [link(1, BOARD), link(2, BOARD), link(3, TEAM)],
    fieldDefinitions: [field(STATUS, BOARD, 'Status', 'select'), field(BUDGET, BOARD, 'Budget', 'number'), field(TEAM_STATUS, TEAM, 'Status', 'select')],
    fieldValues: [
      { task_id: 1, field_id: BUDGET, value: '20' },
      { task_id: 2, field_id: STATUS, value: 'Done' }, { task_id: 2, field_id: BUDGET, value: '3' },
      { task_id: 3, field_id: TEAM_STATUS, value: 'Doing' },
    ],
  }));
  await writeMark(db, MINE_TOOLBAR_KEY, JSON.stringify(mark));
  rerender = render(<DesktopWork db={db} today={TODAY} online={false} />).rerender;
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await findGroup(heading);
  return db;
}

const queued = async (db: Db) => (await entries(db)).map(entry => [entry.type, entry.args]);
const cell = (key: string, id: number): HTMLElement => screen.getByTestId(`mine-row-cell-${key}-${id}`);

describe('My tasks custom fields', () => {
  it('draws the templated fields as columns, a team answer folded on and read-only', async () => {
    await openMine();

    expect(screen.getByText('Status')).toBeTruthy();
    expect(screen.getByText('Budget')).toBeTruthy();
    expect(within(cell(`field.${STATUS}`, 3)).getByText('Doing')).toBeTruthy();
    expect(screen.queryByTestId(`mine-row-cell-field.${STATUS}-3-picker`)).toBeNull();
    expect(screen.getByTestId(`mine-row-cell-field.${STATUS}-1-picker`)).toBeTruthy();
  });

  it('queues one task.field per edit, and the answer shows at once', async () => {
    const db = await openMine();

    fireEvent.click(screen.getByTestId(`mine-row-cell-field.${STATUS}-1-picker-control`));
    fireEvent.click(await screen.findByTestId(`mine-row-cell-field.${STATUS}-1-picker-option-Doing`));
    await waitFor(async () => expect(await queued(db)).toEqual([['task.field', { task_id: 1, field_id: STATUS, value: 'Doing' }]]));
    expect(within(screen.getByTestId(`mine-row-cell-field.${STATUS}-1-picker-control`)).getByText('Doing')).toBeTruthy();

    const budget = screen.getByTestId(`mine-row-cell-field.${BUDGET}-1-input`) as HTMLInputElement;
    fireEvent.change(budget, { target: { value: '7,5' } });
    fireEvent.blur(budget);
    await waitFor(async () => expect((await queued(db)).at(-1)).toEqual(['task.field', { task_id: 1, field_id: BUDGET, value: '7,5' }]));
    // The re-read draws the stored answer.
    await waitFor(() => expect((screen.getByTestId(`mine-row-cell-field.${BUDGET}-1-input`) as HTMLInputElement).value).toBe('7.5'));
    expect(flash).not.toHaveBeenCalled();
  });

  it('refuses an answer the server would, reverts, one toast, nothing queued', async () => {
    const db = await openMine();
    const budget = screen.getByTestId(`mine-row-cell-field.${BUDGET}-1-input`) as HTMLInputElement;

    fireEvent.change(budget, { target: { value: 'lots' } });
    fireEvent.blur(budget);

    await waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
    // The server's own sentence, not the device's generic one.
    expect(flash).toHaveBeenCalledWith('"Budget" takes a number.', 'danger');
    await waitFor(() => expect((screen.getByTestId(`mine-row-cell-field.${BUDGET}-1-input`) as HTMLInputElement).value).toBe('20'));
    expect(await queued(db)).toEqual([]);
  });

  it('narrows by the field trio', async () => {
    await openMine();

    fireEvent.click(screen.getByTestId('mine-filters-trigger'));
    fireEvent.click(screen.getByTestId('mine-filters-add'));
    fireEvent.click(await screen.findByTestId('mine-filters-add-field'));
    fireEvent.click(await screen.findByTestId('mine-filters-trio-field-control'));
    fireEvent.click(await screen.findByTestId(`mine-filters-trio-field-option-${STATUS}`));
    // A field alone asks nothing.
    expect(rowTitles()).toEqual(['Home one', 'Home two', 'Team three']);

    fireEvent.click(screen.getByTestId('mine-filters-trio-condition-control'));
    fireEvent.click(await screen.findByTestId('mine-filters-trio-condition-option-set'));
    await waitFor(() => expect(rowTitles()).toEqual(['Home two', 'Team three']));

    fireEvent.click(screen.getByTestId('mine-filters-trio-condition-control'));
    fireEvent.click(await screen.findByTestId('mine-filters-trio-condition-option-'));
    // No question left: the whole trio clears, the field too — the web's `withTrioRule()`.
    await waitFor(() => expect(rowTitles()).toHaveLength(3));
    fireEvent.click(await screen.findByTestId('mine-filters-trio-field-control'));
    fireEvent.click(await screen.findByTestId(`mine-filters-trio-field-option-${STATUS}`));
    const value = screen.getByTestId('mine-filters-trio-value');
    fireEvent.change(value, { target: { value: 'Done' } });
    fireEvent.blur(value);
    await waitFor(() => expect(rowTitles()).toEqual(['Home two']));
  });

  it('groups and sorts by a field, in the web’s order', async () => {
    await openMine();

    fireEvent.click(screen.getByTestId('mine-group-trigger'));
    fireEvent.click(screen.getByTestId(`mine-group-option-field.${STATUS}`));
    await findGroup('Doing');
    expect(groupNames()).toEqual(['Doing', 'Done', 'No answer']);

    fireEvent.click(screen.getByTestId(`mine-group-option-field.${BUDGET}`));
    await findGroup('20');
    expect(groupNames()).toEqual(['3', '20', 'No answer']);

    fireEvent.click(screen.getByTestId('mine-group-option-due'));
    await findGroup('Today');
    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    fireEvent.click(screen.getByTestId(`mine-sort-add-field.${BUDGET}`));
    await waitFor(() => expect(rowTitles()).toEqual(['Home two', 'Home one', 'Team three']));
    expect(screen.getByTestId(`mine-sort-dir-field.${BUDGET}`).textContent).toContain('Low to high');
  });
});

describe('My tasks field state across a relaunch, and a field that is gone', () => {
  it('keeps a field grouping, sort and filter the reader left', async () => {
    await openMine({
      group: `field.${STATUS}`, sorts: [{ key: `field.${BUDGET}`, direction: 'desc' }],
      narrow: { fieldId: BUDGET, fieldOp: 'set' },
    }, 'Done');

    expect(groupNames()).toEqual(['Done', 'No answer']);
    expect(rowTitles()).toEqual(['Home two', 'Home one']);
    expect(screen.getByTestId('mine-filters-trigger').textContent).toContain('1');
  });

  it('draws sections, no sort row and no filter count once the field stops being a column mid-session', async () => {
    const db = await openMine({ group: `field.${STATUS}`, sorts: [{ key: `field.${STATUS}`, direction: 'asc' }], narrow: { fieldId: STATUS, fieldOp: 'set' } }, 'Done');
    await db.run('delete from field_definitions where id = ?', [STATUS]);
    rerender(<DesktopWork db={db} today={TODAY} online={false} revision={1} />);

    await findGroup('No section');
    expect(groupNames()).toEqual(['No section', 'Assigned to me']);
    expect(screen.getByTestId('mine-filters-trigger').textContent).not.toMatch(/\d/);
    expect(screen.getByTestId('mine-sort-trigger').textContent).not.toMatch(/\d/);
    expect(document.body.textContent).not.toContain(`field.${STATUS}`);
  });
});
