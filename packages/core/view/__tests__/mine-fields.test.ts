/**
 * My tasks' custom fields — B6b of
 * `dev-docs/2026-09-23-desktop-mine-unified-list.md`: the reader's own board's
 * TEMPLATED fields are the columns, every board's answer to the same
 * `template_key` folds onto them (`valuesAcrossSpaces()`, a hidden board's
 * too), and a field filters (visible boards only, `templateSiblingIds()`),
 * sorts and groups as `SpaceFilters`/`TaskSort`/`TaskGrouping` do.
 */

import { describe, expect, it } from 'vitest';

import { freshDb } from '../../store/node';
import { applyPull, rememberMe, rememberWorkspaces, type Applicable } from '../../store/store';
import { createTask, setTaskField } from '../../actions/write';
import type { Db } from '../../store/db';
import type { FieldDefinitionRow, FieldValueRow, SpaceRow, TaskRow } from '../../wire/types';
import { countNarrowed, myTasks, type MineGroupBy, type MineNarrow, type MineSortEntry } from '../mine';

const TODAY = '2026-09-05';
const HOME = 1;
const ME = 501;
const MINE = 10;
const TEAM = 11;
const STATUS = 601;
const ESTIMATE = 602;
const REVIEWED = 603;
const NOTE = 604;
const TEAM_STATUS = 611;
const TYPED = 612;
const HIDDEN_STATUS = 621;

const space = (id: number, name: string): SpaceRow => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private', archived_at: null, updated_at: null,
});
const task = (id: number, spaceId: number, title: string, over: Partial<TaskRow> = {}): TaskRow => ({
  id, space_id: spaceId, title, parent_task_id: null, description: null, client_token: null, type: 'task',
  assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: null, updated_at: null, ...over,
});
const field = (id: number, spaceId: number, type: FieldDefinitionRow['type'], key: string | null, rank = 'a'): FieldDefinitionRow => ({
  id, space_id: spaceId, name: spaceId === 0 ? '' : `F${id}`, type, template_key: key, rank: spaceId === 0 ? '' : rank,
  options: type === 'select' ? JSON.stringify([{ label: 'Doing', color: '#22c55e' }, { label: 'Done', color: 'red' }, 'Blocked']) : null,
});
const answer = (taskId: number, fieldId: number, value: string): FieldValueRow => ({ task_id: taskId, field_id: fieldId, value });

async function world(): Promise<Db> {
  const db = await freshDb();
  const page: Applicable = {
    cursor: 'c', reset: true, personalSpaceId: MINE, sections: [], labels: [],
    tombstones: { space: [], section: [], task: [] },
    spaces: [space(MINE, 'My tasks'), space(TEAM, 'Team')],
    tasks: [
      task(1, MINE, 'One'), task(2, MINE, 'Two'), task(3, MINE, 'Three'), task(4, MINE, 'Four'),
      task(6, TEAM, 'Team six', { assigned_to: ME }), task(7, TEAM, 'Team seven', { assigned_to: ME }),
    ],
    links: [1, 2, 3, 4, 6, 7].map(id => ({
      task_id: id, space_id: id > 5 ? TEAM : MINE, section_id: null, rank: `a${id}`, is_home: true, is_listed: true,
    })),
    fieldDefinitions: [
      field(STATUS, MINE, 'select', 'status', 'a'), field(ESTIMATE, MINE, 'number', 'estimate', 'b'),
      field(REVIEWED, MINE, 'checkbox', 'reviewed', 'c'), field(NOTE, MINE, 'text', 'note', 'd'),
      field(TEAM_STATUS, TEAM, 'select', 'status'), field(TYPED, TEAM, 'text', null), field(HIDDEN_STATUS, 0, 'select', 'status'),
    ],
    fieldValues: [
      answer(1, STATUS, 'Doing'), answer(1, ESTIMATE, '10'), answer(1, NOTE, 'Blocked by the vendor'),
      answer(2, STATUS, 'Done'), answer(2, ESTIMATE, '9'),
      answer(3, ESTIMATE, '1.5'), answer(3, REVIEWED, '1'),
      answer(6, TEAM_STATUS, 'Doing'), answer(6, TYPED, 'not a column'),
      answer(7, HIDDEN_STATUS, 'Done'),
    ],
  };

  await applyPull(db, HOME, page);
  await rememberMe(db, { id: ME, name: 'Me', initials: 'M' });

  return db;
}

const list = (db: Db, narrow: MineNarrow = {}, sorts: MineSortEntry[] = [], group: MineGroupBy = 'date') =>
  myTasks(db, TODAY, null, 'all', narrow, sorts, group, 'asc', false, false, true);
const titles = async (db: Db, narrow: MineNarrow = {}, sorts: MineSortEntry[] = []) =>
  (await list(db, narrow, sorts)).groups.flatMap(group => group.cards.map(card => card.title));

describe('field columns', () => {
  it('are the personal board’s templated fields, in its order, with every board’s answer folded on', async () => {
    const data = await list(await world());

    expect(data.fields.map(one => [one.id, one.type])).toEqual([[STATUS, 'select'], [ESTIMATE, 'number'], [REVIEWED, 'checkbox'], [NOTE, 'text']]);
    expect(data.fields[0].choices).toEqual([{ label: 'Doing', color: '#22c55e' }, { label: 'Done', color: null }, { label: 'Blocked', color: null }]);
    expect(data.fieldValues[`${HOME}:6`]).toEqual({ [STATUS]: 'Doing' });
    // A hidden board's answer folds too; a hand-typed field never does.
    expect(data.fieldValues[`${HOME}:7`]).toEqual({ [STATUS]: 'Done' });
  });

  it('are absent when not asked for — the phone’s call', async () => {
    const data = await myTasks(await world(), TODAY);

    expect(data.fields).toEqual([]);
    expect(data.fieldValues).toEqual({});
  });

  it('show a queued answer at once', async () => {
    const db = await world();

    await setTaskField(db, HOME, 4, ESTIMATE, '2,5');

    expect((await list(db)).fieldValues[`${HOME}:4`]).toEqual({ [ESTIMATE]: '2.5' });
  });
});

describe('the field filter', () => {
  it('matches a select exactly, over visible boards only', async () => {
    const db = await world();

    // Seven's "Done" is a hidden board's: shown in the column, not matched — `templateSiblingIds()` is visibility-scoped.
    expect(await titles(db, { fieldId: STATUS, fieldValue: 'Done' })).toEqual(['Two']);
    expect((await titles(db, { fieldId: STATUS, fieldValue: 'Doing' })).sort()).toEqual(['One', 'Team six']);
    expect(await titles(db, { fieldId: STATUS, fieldValue: 'doing' })).toEqual([]);
  });

  it('matches a text field as a case-folded substring', async () => {
    expect(await titles(await world(), { fieldId: NOTE, fieldValue: ' blocked ' })).toEqual(['One']);
  });

  it('asks answered / not answered, and the operator wins over a value', async () => {
    const db = await world();

    expect((await titles(db, { fieldId: STATUS, fieldOp: 'set', fieldValue: 'nothing' })).sort()).toEqual(['One', 'Team six', 'Two']);
    expect((await titles(db, { fieldId: STATUS, fieldOp: 'none' })).sort()).toEqual(['Four', 'Team seven', 'Three']);
  });

  it('narrows nothing without a question, or on a field that is not a column, and counts once', async () => {
    const db = await world();

    expect(await titles(db, { fieldId: STATUS })).toHaveLength(6);
    expect(await titles(db, { fieldId: TEAM_STATUS, fieldValue: 'Doing' })).toHaveLength(6);
    expect(countNarrowed({ fieldId: STATUS, fieldValue: 'Done' })).toBe(1);
    expect(countNarrowed({ fieldId: STATUS })).toBe(0);
  });
});

describe('sorting by a field', () => {
  it('orders a number by value, no answer last both ways', async () => {
    const db = await world();
    const key = `field.${ESTIMATE}` as const;

    expect((await titles(db, {}, [{ key, direction: 'asc' }])).slice(0, 3)).toEqual(['Three', 'Two', 'One']);
    expect((await titles(db, {}, [{ key, direction: 'desc' }])).slice(0, 3)).toEqual(['One', 'Two', 'Three']);
  });

  it('orders a checkbox checked first, and a select by its folded answer', async () => {
    const db = await world();

    expect((await titles(db, {}, [{ key: `field.${REVIEWED}`, direction: 'asc' }]))[0]).toBe('Three');
    // Doing, Doing, Done (the hidden board's folds), Done; then the unanswered by place.
    expect(await titles(db, {}, [{ key: `field.${STATUS}`, direction: 'asc' }])).toEqual(['One', 'Team six', 'Two', 'Team seven', 'Three', 'Four']);
  });
});

describe('grouping by a field', () => {
  it('draws one heading per answer in the field’s order, coloured by its choice, unanswered last', async () => {
    const data = await list(await world(), {}, [], `field.${STATUS}`);

    expect(data.groups.map(group => [group.key, group.label, group.color ?? null, group.cards.length])).toEqual([
      ['field=Doing', 'Doing', '#22c55e', 2],
      ['field=Done', 'Done', null, 2],
      ['field:none', 'No answer', null, 2],
    ]);
  });

  it('names a checkbox’s bucket and orders numbers as numbers', async () => {
    const db = await world();

    expect((await list(db, {}, [], `field.${REVIEWED}`)).groups.map(group => group.label)).toEqual(['Yes', 'No answer']);
    expect((await list(db, {}, [], `field.${ESTIMATE}`)).groups.map(group => group.label)).toEqual(['1.5', '9', '10', 'No answer']);
  });
});

describe('a field that is no longer a column', () => {
  const GONE = 999;

  it('groups by sections instead, and says so', async () => {
    const db = await world();
    await rememberWorkspaces(db, [{ id: HOME, name: 'Home', is_default: true }]);
    const data = await myTasks(db, TODAY, null, 'all', {}, [], `field.${GONE}`, 'asc', true, false, true);

    expect(data.group).toBe('section');
    expect(data.groups.map(group => [group.label, group.cards.length])).toEqual([['No section', 4], ['Assigned to me', 2]]);
  });

  it('drops its sort row and its filter from the count', async () => {
    const data = await list(await world(), { fieldId: GONE, fieldValue: 'x' }, [{ key: `field.${GONE}`, direction: 'asc' }, { key: 'title', direction: 'asc' }]);

    expect(data.sorts).toEqual([{ key: 'title', direction: 'asc' }]);
    expect(data.narrowed).toBe(0);
    expect(countNarrowed({ fieldId: GONE, fieldValue: 'x' }, data.fields)).toBe(0);
    expect(countNarrowed({ fieldId: STATUS, fieldValue: 'x' }, data.fields)).toBe(1);
  });
});

describe('reading the answers', () => {
  it('reads only the drawn cards’ and their branches’ answers', async () => {
    const db = await world();
    // An answer on a task nothing here draws.
    await db.run('insert into field_values (tenant_id, task_id, field_id, value) values (?, 99, ?, ?)', [HOME, STATUS, 'Doing']);
    const kid = await createTask(db, HOME, {
      spaceId: MINE, parentTaskId: 1, title: 'Kid', due_date: null, due_time: null, duration_minutes: null, priority: null,
    });
    await setTaskField(db, HOME, kid.mintedLocalId!, ESTIMATE, '3');

    const data = await myTasks(db, TODAY, null, 'all', {}, [], 'date', 'asc', false, true, true);

    expect(data.fieldValues[`${HOME}:99`]).toBeUndefined();
    expect(data.children[`${HOME}:1`].map(card => card.title)).toEqual(['Kid']);
    expect(data.fieldValues[`${HOME}:${kid.mintedLocalId}`]).toEqual({ [ESTIMATE]: '3' });
    expect(data.fieldValues[`${HOME}:1`]).toEqual({ [STATUS]: 'Doing', [ESTIMATE]: '10', [NOTE]: 'Blocked by the vendor' });
  });
});
