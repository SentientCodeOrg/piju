import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/mine-vocabulary.json';
import canonical from '../fixtures/view-state-canonical.json';
import { cardsWhere, type Card } from '../cards';
import { applyPull, defaultSavedView, rememberMe, storedSavedViews, type Applicable } from '../../store/store';
import { createTask } from '../../actions/write';
import { freshDb } from '../../store/node';
import type { SavedViewRow, SyncPage } from '../../wire/types';
import { pull } from '../../wire/pull';
import { UNASSIGNED } from '../search';
import {
  MINE_GROUP_OPTIONS, MINE_SORT_OPTIONS, narrowCards, orderCards, readViewState, shapeMyTasks, writeViewState,
  type MineGroupBy, type MineNarrow,
} from '../mine';

/**
 * D10: every sort, group and filter key My tasks offers, held to what
 * `TaskSort`, `TaskGrouping` and `SpaceFilters` answered over the same tasks —
 * `tests/Unit/Tasks/CaptureMineVocabularyFixtureTest.php` writes the fixture.
 */
const T = 1;
const { me, mate } = fixture.people;
const personOf = (who: string | null) => (who === null ? null : { id: fixture.people[who as 'me' | 'mate'].id, name: fixture.people[who as 'me' | 'mate'].name, initials: '' });

const cards: Card[] = fixture.tasks.map((task) => ({
  tenantId: T, id: task.id, title: task.title, type: 'task', priority: task.priority,
  dueDate: task.due_date, dueTime: null, durationMinutes: null,
  completedAt: task.completed_at, updatedAt: task.updated_at, createdAt: task.created_at,
  createdBy: personOf(task.creator)?.id ?? null, creator: personOf(task.creator),
  parentTaskId: null, spaceId: 1, spaceName: task.space, workspaceName: task.workspace,
  pending: false, local: false, done: task.completed_at !== null, late: false, when: null,
  labels: task.labels.map((name) => ({ id: fixture.labels[name as keyof typeof fixture.labels], name, color: null })),
  assignedTo: personOf(task.assignee)?.id ?? null, assignee: personOf(task.assignee),
  blockedCount: 0, blockedTooltip: '',
}) as Card);

/** The web's `?sort=`/`?group=` spelling → this file's. */
const coreSort = (key: string) => (key === 'due' ? 'when' : key);

describe('mine-vocabulary.json, generated from TaskSort, TaskGrouping and SpaceFilters', () => {
  it('offers every web sort and group key', () => {
    expect([...MINE_SORT_OPTIONS, 'assignee'].map((key) => (key === 'when' ? 'due' : key)).sort()).toEqual([...fixture.sort_keys].sort());
    expect([...MINE_GROUP_OPTIONS.filter((key) => key !== 'date'), 'due'].sort()).toEqual([...fixture.group_keys].sort());
  });

  for (const c of fixture.sorts) {
    it(`sorts by ${c.sort}`, () => {
      const stack = readViewState(`sort=${c.sort}`, me.id).sort;

      expect(stack.map((entry) => entry.key)).toEqual(c.sort.split(',').map((token) => coreSort(token.split(':')[0])));
      expect(orderCards(cards, stack).map((card) => card.id)).toEqual(c.ids);
    });
  }

  for (const c of fixture.groups) {
    it(`groups by ${c.group}`, () => {
      const shaped = shapeMyTasks(cards, fixture.today, { filter: null, workspaces: [], held: 0, group: c.group as MineGroupBy });

      expect(shaped.groups.map((group) => ({
        key: String(group.key).slice(String(group.key).indexOf(':') + 1),
        ids: group.cards.map((card) => card.id).sort((a, b) => a - b),
      }))).toEqual(c.buckets.map((bucket) => ({ key: bucket.key, ids: [...bucket.ids].sort((a, b) => a - b) })));

      // A bucket named off the data is headed by the web's own spelling.
      c.buckets.forEach((bucket, at) => {
        if (bucket.name !== null) expect(shaped.groups[at].label).toBe(bucket.name);
      });
    });
  }

  for (const c of fixture.filters) {
    it(`filters by ${c.filter}`, () => {
      const { narrow } = readViewState(new URLSearchParams(c.query as unknown as Record<string, string>).toString(), me.id);

      expect(narrowCards(cards, narrow, fixture.today).map((card) => card.id)).toEqual(c.ids);
    });
  }

  it('reads a person filter the way SpaceFilters does', () => {
    expect(readViewState('creator=none&assignee=me', me.id).narrow).toMatchObject({ creatorId: UNASSIGNED, assigneeId: me.id });
    expect(readViewState(`creator=${mate.id}`, null).narrow.creatorId).toBe(mate.id);
    // No identity: `me` narrows nothing rather than everything.
    expect(readViewState('assignee=me', null).narrow.assigneeId).toBeNull();
  });
});

describe('readViewState', () => {
  it('reads a whole saved view, and junk as nothing', () => {
    const read = readViewState('done=hide&group=creator&priority=URGENT&sort=due:desc,manual,title&space=7&workspace=3&due=soon', 4);

    expect(read.sort).toEqual([{ key: 'when', direction: 'desc' }, { key: 'title', direction: 'asc' }]);
    expect(read.group).toBe('creator');
    expect(read.filter).toBe(3);
    expect(read.narrow).toMatchObject<MineNarrow>({ hideDone: true, priority: null, spaceId: 7, due: null });
  });

  it('is sections and manual order when the view says nothing', () => {
    expect(readViewState('', 4)).toMatchObject({ sort: [], group: 'section', filter: null });
  });
});

describe('saved views and the raiser on this device (V27)', () => {
  const view = (id: number, spaceId: number, scope: string | null, name: string): SavedViewRow => ({
    id, space_id: spaceId, name, view: 'list', scope, state: 'sort=priority', is_default: false, shared: id === 3,
  });
  const page = (over: Partial<Applicable>): Applicable => ({
    cursor: 'c', reset: false, spaces: [], sections: [], links: [], labels: [],
    tasks: [{
      id: 1, space_id: 10, parent_task_id: null, title: 'T', description: null, client_token: null, type: 'task',
      assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
      priority: 'medium', completed_at: null, updated_at: null,
      created_at: Date.parse('2026-09-23T12:00:00Z') / 1000, created_by: 4,
    }],
    tombstones: { space: [], section: [], task: [] }, ...over,
  });

  it('stores the whole set per workspace and reads one screen\'s views by name', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page({ savedViews: [view(1, 10, null, 'zebra'), view(2, 10, 'all', 'Mine'), view(3, 10, null, 'Alpha'), view(4, 11, null, 'Other')] }));
    await applyPull(db, 2, page({ savedViews: [view(5, 10, 'assigned', 'elsewhere')] }));

    expect((await storedSavedViews(db, { tenantId: 1, spaceId: 10 })).map((one) => [one.id, one.shared])).toEqual([[3, true], [1, false]]);
    expect((await storedSavedViews(db, { mine: true })).map((one) => one.id)).toEqual([5, 2]);

    // Absent leaves the set alone; a set without a view is its delete.
    await applyPull(db, 1, page({}));
    expect(await storedSavedViews(db, { tenantId: 1, spaceId: 10 })).toHaveLength(2);
    await applyPull(db, 1, page({ savedViews: [view(3, 10, null, 'Alpha')] }));
    expect((await storedSavedViews(db, { tenantId: 1, spaceId: 10 })).map((one) => one.id)).toEqual([3]);
  });

  it('opens on the reader\'s own default first, else the shared one — defaultIn()', () => {
    const stored = (id: number, isDefault: boolean, shared: boolean) => ({
      tenantId: 1, id, spaceId: 10, name: `V${id}`, view: 'list', mode: null, scope: null, state: '', isDefault, shared,
    });

    expect(defaultSavedView([stored(1, true, true), stored(2, true, false)])?.id).toBe(2);
    expect(defaultSavedView([stored(1, true, true), stored(2, false, false)])?.id).toBe(1);
    expect(defaultSavedView([stored(1, false, true)])).toBeNull();
  });

  it('names a raiser from another workspace\'s directory when this one lacks them', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page({}));
    await db.run("insert into people (tenant_id, id, name, initials) values (2, 4, 'Ada', 'A')");

    const [card] = await cardsWhere(db, 't.id = ?', [1], '2026-09-23', new Set());

    expect(card.creator).toEqual({ id: 4, name: 'Ada', initials: 'A' });
  });

  it('carries the whole set through a pull, and absent stays absent', async () => {
    const body = (views?: SavedViewRow[]): Partial<SyncPage> => ({
      cursor: 'x', reset: true, more: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
      tombstones: { space: [], section: [], task: [] }, ...(views ? { saved_views: views } : {}),
    });
    const walk = (views?: SavedViewRow[]) => pull(async () => ({ status: 200, headers: {}, body: body(views) }), { tenantId: 1 });

    expect((await walk([view(1, 10, null, 'A')])).savedViews?.map((one) => one.id)).toEqual([1]);
    expect((await walk()).savedViews).toBeUndefined();
  });

  it('stores who raised a task and when', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page({}));

    expect(await db.get('select created_at, created_by from tasks where id = 1'))
      .toEqual({ created_at: '2026-09-23T12:00:00.000Z', created_by: 4 });

    // …and a card carries both, with the raiser's name off the directory.
    await db.run("insert into people (tenant_id, id, name, initials) values (1, 4, 'Ada', 'A')");
    const [card] = await cardsWhere(db, 't.id = ?', [1], '2026-09-23', new Set());

    expect(card).toMatchObject({ createdAt: '2026-09-23T12:00:00.000Z', createdBy: 4, creator: { id: 4, name: 'Ada', initials: 'A' } });
  });
});

describe('the raiser the feed leaves out (B2 review)', () => {
  it('reads an absent created_by as the reader, null as nobody, and an older server as unknown', async () => {
    const db = await freshDb();
    const row = (id: number, over: Record<string, unknown>) => ({
      id, space_id: 10, parent_task_id: null, title: `T${id}`, description: null, client_token: null, type: 'task',
      assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
      priority: 'medium', completed_at: null, updated_at: null, ...over,
    });

    await rememberMe(db, { id: 4, name: 'Ada', initials: 'A' });
    await applyPull(db, 1, {
      cursor: 'c', reset: false, spaces: [], sections: [], links: [], labels: [], tombstones: { space: [], section: [], task: [] },
      tasks: [row(1, { created_at: 100 }), row(2, { created_at: 100, created_by: null }), row(3, { created_at: 100, created_by: 7 }), row(4, {})],
    } as Applicable);

    expect(await db.all('select id, created_by from tasks order by id')).toEqual([
      { id: 1, created_by: 4 }, { id: 2, created_by: null }, { id: 3, created_by: 7 }, { id: 4, created_by: null },
    ]);
  });
});

describe('an offline create (B2 review)', () => {
  it('is raised now, by the reader, so creator=me and created=today find it before it syncs', async () => {
    const db = await freshDb();

    await rememberMe(db, { id: 4, name: 'Ada', initials: 'A' });
    await createTask(db, 1, { spaceId: 10, title: 'Offline', due_date: null, due_time: null, duration_minutes: null, priority: null });

    const row = await db.get<{ created_at: string; created_by: number }>('select created_at, created_by from tasks where id < 0');

    expect(row?.created_by).toBe(4);
    expect(row?.created_at).toBeTruthy();
    const [card] = await cardsWhere(db, 't.id < 0', [], '2026-09-23', new Set());
    const today = new Date(row!.created_at).toLocaleDateString('sv');

    expect(narrowCards([card], { creatorId: 4, created: 'today' }, today)).toHaveLength(1);
  });
});

describe('a stamp near midnight (B2 review)', () => {
  it('groups and filters on the same device day, in a zone east of UTC', () => {
    const was = process.env.TZ;

    process.env.TZ = 'Europe/Rome';
    try {
      // 22:30 UTC on the 22nd is 00:30 on the 23rd in Rome.
      const late = { ...cards[0], createdAt: '2026-09-22T22:30:00+00:00' } as Card;
      const shaped = shapeMyTasks([late], '2026-09-23', { filter: null, workspaces: [], held: 0, group: 'created' });

      expect(shaped.groups.map((group) => group.key)).toEqual(['created:today']);
      expect(narrowCards([late], { created: 'today' }, '2026-09-23')).toHaveLength(1);
    } finally {
      if (was === undefined) delete process.env.TZ; else process.env.TZ = was;
    }
  });
});

describe('view-state-canonical.json, generated from ViewState::canonical()', () => {
  const me = canonical.me;

  for (const c of canonical.cases) {
    it(`writes back ${c.state === '' ? 'the empty state' : c.state}`, () => {
      expect(writeViewState(readViewState(c.state, me), me)).toBe(c.state);
    });
  }

  it('writes the phone\'s own defaults — a bare `when`, `date`, hideDone, just mine — as the web would', () => {
    const state = writeViewState({ sort: 'when', group: 'date', narrow: { hideDone: true, assigneeId: me }, filter: null }, me);

    expect(state).toBe(canonical.cases[1].state);

    // And reads back to the same screen (`date` is the web's `due`).
    expect(readViewState(state, me)).toMatchObject({
      sort: [{ key: 'when', direction: 'asc' }], group: 'due', filter: null, narrow: { hideDone: true, assigneeId: me },
    });
  });

  it('encodes a search with a space and a `*` as http_build_query does', () => {
    const state = writeViewState({
      sort: [{ key: 'priority', direction: 'desc' }, { key: 'title', direction: 'asc' }],
      group: 'label',
      narrow: { q: 'lunch *plans* & co~', labelId: UNASSIGNED, creatorId: UNASSIGNED, spaceTenantId: 4 },
      filter: null,
    }, me);

    expect(state).toBe(canonical.cases[2].state);
  });

  it('writes nothing for sections and manual order', () => {
    expect(writeViewState({ sort: [], group: 'section', narrow: {}, filter: null }, me)).toBe('');
  });
});
