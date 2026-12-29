/**
 * Custom fields on this device — B6a of
 * `dev-docs/2026-09-23-desktop-mine-unified-list.md`: `field_definitions` and
 * `field_values` from each workspace's pull (whole sets, absent = untouched),
 * `task.field` drawn locally and replayed over a pull, and the store's read.
 */

import { describe, expect, it } from 'vitest';

import { adopt } from '../apply';
import { createTask, setTaskField } from '../../actions/write';
import { pull } from '../../wire/pull';
import type { FieldDefinitionRow, LinkRow, SpaceRow, SyncPage, TaskRow } from '../../wire/types';
import type { Db } from '../db';
import { freshDb } from '../node';
import { applyPull, customFields, forgetWorkspace, task as storedTask, type Applicable } from '../store';

const HOME = 1;
const BOARD = 10;
const OTHER = 11;
const STAGE = 501;
const BUDGET = 502;
const ELSEWHERE = 503;
const CHECKBOX = 504;
const DUE = 505;
const NOTES = 506;

const space = (id: number): SpaceRow => ({
  id, name: `B${id}`, color: null, icon: null, icon_emoji: null, icon_url: null,
  visibility: 'private', archived_at: null, updated_at: null,
});
const task = (id: number): TaskRow => ({
  id, space_id: BOARD, parent_task_id: null, title: `T${id}`, description: null, client_token: null,
  type: 'task', assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: null, updated_at: null,
});
const link = (taskId: number): LinkRow => ({
  task_id: taskId, space_id: BOARD, section_id: null, rank: 'a', is_home: true, is_listed: true,
});
const field = (id: number, spaceId: number, name: string, type: FieldDefinitionRow['type'], rank: string): FieldDefinitionRow => ({
  id, space_id: spaceId, name, type, template_key: null, rank,
  options: type === 'select' ? JSON.stringify([{ label: 'To do', color: null }, { label: 'Done', color: null }]) : null,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c', reset: false, spaces: [space(BOARD), space(OTHER)], sections: [], tasks: [task(1)], links: [link(1)], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

async function world(): Promise<Db> {
  const db = await freshDb();

  await applyPull(db, HOME, page({
    fieldDefinitions: [field(BUDGET, BOARD, 'Budget', 'number', 'b'), field(STAGE, BOARD, 'Stage', 'select', 'a'), field(ELSEWHERE, OTHER, 'Client', 'text', 'a')],
    fieldValues: [{ task_id: 1, field_id: STAGE, value: 'To do' }],
  }));

  return db;
}

const values = async (db: Db) => (await customFields(db)).values;

/** {@link world}, plus one field of each other type — for the normalising table alone. */
async function worldWithEveryType(): Promise<Db> {
  const db = await world();

  await applyPull(db, HOME, page({
    fieldDefinitions: [
      field(BUDGET, BOARD, 'Budget', 'number', 'b'), field(STAGE, BOARD, 'Stage', 'select', 'a'),
      field(ELSEWHERE, OTHER, 'Client', 'text', 'a'), field(CHECKBOX, BOARD, 'Billed', 'checkbox', 'c'),
      field(DUE, BOARD, 'Due', 'date', 'd'), field(NOTES, BOARD, 'Notes', 'text', 'e'),
    ],
    fieldValues: [{ task_id: 1, field_id: STAGE, value: 'To do' }],
  }));

  return db;
}

describe('custom fields from the feed', () => {
  it('fills both tables, and the read orders definitions by board then rank', async () => {
    const db = await world();
    const fields = await customFields(db);

    expect(fields.definitions.map((f) => [f.tenant_id, f.id])).toEqual([[HOME, STAGE], [HOME, BUDGET], [HOME, ELSEWHERE]]);
    expect(fields.definitions[0].options).toBe(JSON.stringify([{ label: 'To do', color: null }, { label: 'Done', color: null }]));
    expect(fields.values).toEqual([{ tenant_id: HOME, task_id: 1, field_id: STAGE, value: 'To do' }]);
  });

  it('replaces both sets whole, leaves them alone when the keys are absent, and forgets them with the workspace', async () => {
    const db = await world();

    await applyPull(db, HOME, page({ fieldDefinitions: [field(BUDGET, BOARD, 'Budget', 'number', 'b')], fieldValues: [] }));
    expect((await customFields(db)).definitions.map((f) => f.id)).toEqual([BUDGET]);
    expect(await values(db)).toEqual([]);

    await applyPull(db, HOME, page({}));
    expect((await customFields(db)).definitions.map((f) => f.id)).toEqual([BUDGET]);

    await forgetWorkspace(db, HOME);
    expect(await customFields(db)).toEqual({ definitions: [], values: [] });
  });

  it('carries both keys through a paged pull from its last page', async () => {
    const body: Partial<SyncPage> = {
      cursor: 'x', reset: true, more: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
      tombstones: { space: [], section: [], task: [] },
      field_definitions: [field(STAGE, BOARD, 'Stage', 'select', 'a')],
      field_values: [{ task_id: 1, field_id: STAGE, value: 'Done' }],
    };
    const got = await pull(async () => ({ status: 200, headers: {}, body }), { tenantId: HOME });

    expect(got.fieldDefinitions?.map((f) => f.id)).toEqual([STAGE]);
    expect(got.fieldValues).toEqual([{ task_id: 1, field_id: STAGE, value: 'Done' }]);
  });
});

describe('task.field on this device', () => {
  it('answers, replaces and clears locally', async () => {
    const db = await world();

    await setTaskField(db, HOME, 1, BUDGET, '12');
    await setTaskField(db, HOME, 1, STAGE, 'Done');
    expect(await values(db)).toEqual([
      { tenant_id: HOME, task_id: 1, field_id: STAGE, value: 'Done' },
      { tenant_id: HOME, task_id: 1, field_id: BUDGET, value: '12' },
    ]);

    await setTaskField(db, HOME, 1, STAGE, null);
    await setTaskField(db, HOME, 1, BUDGET, '');
    expect(await values(db)).toEqual([]);
  });

  it('queues one command per answer, never folding two fields into one', async () => {
    const db = await world();

    await setTaskField(db, HOME, 1, BUDGET, '12');
    await setTaskField(db, HOME, 1, STAGE, 'Done');

    const queued = await db.all<{ type: string; args: string }>('select type, args from queue order by seq');
    expect(queued.map((q) => [q.type, JSON.parse(q.args)])).toEqual([
      ['task.field', { task_id: 1, field_id: BUDGET, value: '12' }],
      ['task.field', { task_id: 1, field_id: STAGE, value: 'Done' }],
    ]);
  });

  it('draws nothing for a field of a board the task is not on', async () => {
    const db = await world();

    await setTaskField(db, HOME, 1, ELSEWHERE, 'Acme');
    await setTaskField(db, HOME, 1, 999, 'x');

    expect(await values(db)).toEqual([{ tenant_id: HOME, task_id: 1, field_id: STAGE, value: 'To do' }]);
  });

  it('stores a hidden board\'s templated answer under board 0, and draws no local write to it', async () => {
    const db = await freshDb();
    const hidden: FieldDefinitionRow = { ...field(777, 0, '', 'select', ''), template_key: 'status' };

    await applyPull(db, HOME, page({ fieldDefinitions: [hidden], fieldValues: [{ task_id: 1, field_id: 777, value: 'Done' }] }));
    await setTaskField(db, HOME, 1, 777, 'To do');

    const read = await customFields(db);
    expect(read.definitions).toEqual([{ ...hidden, tenant_id: HOME }]);
    expect(read.values).toEqual([{ tenant_id: HOME, task_id: 1, field_id: 777, value: 'Done' }]);
  });

  it('survives a pull that replaces the set, until the server answers it', async () => {
    const db = await world();

    await setTaskField(db, HOME, 1, BUDGET, '12');
    await applyPull(db, HOME, page({
      fieldDefinitions: [field(STAGE, BOARD, 'Stage', 'select', 'a'), field(BUDGET, BOARD, 'Budget', 'number', 'b')],
      fieldValues: [],
    }));

    expect(await values(db)).toEqual([{ tenant_id: HOME, task_id: 1, field_id: BUDGET, value: '12' }]);
  });

  /**
   * `TaskFieldService::normalise()`, one rule per row. Each case runs against
   * whatever `values(db)` already holds for that field, so a refusal's
   * assertion is "unchanged" rather than "absent" wherever a prior case left
   * an answer behind — matching the server, which throws and leaves the
   * stored row exactly as it was.
   */
  it('normalises, clears or refuses each answer the way the server does', async () => {
    const db = await worldWithEveryType();
    const answerFor = async (fieldId: number) => (await values(db)).find((v) => v.field_id === fieldId)?.value ?? null;

    const cases: Array<[label: string, fieldId: number, input: string, want: string | null]> = [
      ['number: comma decimal, trailing zeroes dropped', BUDGET, '12,50', '12.5'],
      ['number: not numeric refuses, prior answer stands', BUDGET, 'twelve', '12.5'],
      ['blank clears the row', BUDGET, '   ', null],
      ['checkbox: truthy ticks', CHECKBOX, 'YES', '1'],
      ['checkbox: anything else clears, not refuses', CHECKBOX, 'nah', null],
      ['date: first 10 chars, a real calendar date', DUE, '2026-09-23T10:00', '2026-09-23'],
      ['date: an impossible day refuses, prior answer stands', DUE, '2026-13-45', '2026-09-23'],
      ['select: value trimmed against the definition\'s options', STAGE, ' Done ', 'Done'],
      ['select: off the list refuses, prior answer stands', STAGE, 'Doing', 'Done'],
      ['text: cut to 255 characters', NOTES, 'x'.repeat(260), 'x'.repeat(255)],
    ];

    for (const [, fieldId, input, want] of cases) {
      await setTaskField(db, HOME, 1, fieldId, input);
      expect(await answerFor(fieldId)).toBe(want);
    }
  });

});

describe('an adopted task keeps its answers', () => {
  it('moves a locally-created task\'s field_values row to its server id', async () => {
    const db = await world();

    const made = await createTask(db, HOME, {
      spaceId: BOARD, title: 'New one', due_date: null, due_time: null, duration_minutes: null, priority: null,
    });
    const localId = made.mintedLocalId!;

    await setTaskField(db, HOME, localId, STAGE, 'Done');
    expect(await values(db)).toEqual(expect.arrayContaining([
      { tenant_id: HOME, task_id: localId, field_id: STAGE, value: 'Done' },
    ]));

    await adopt(db, HOME, localId, 900);

    expect(await storedTask(db, HOME, 900)).not.toBeNull();
    expect(await values(db)).toEqual(expect.arrayContaining([
      { tenant_id: HOME, task_id: 900, field_id: STAGE, value: 'Done' },
    ]));
    expect((await values(db)).some((v) => v.task_id === localId)).toBe(false);
  });
});
