import { describe, expect, it } from 'vitest';
import pickFixture from '../fixtures/focus-pick.json';
import candidatesFixture from '../../wire/fixtures/api/focus-candidates.json';
import syncWithCandidates from '../../wire/fixtures/api/sync-with-focus-candidates.json';
import { pull } from '../../wire/pull';
import type { TaskRow, WireResponse } from '../../wire/types';
import { applyPull, rememberMe, saveFocusRun, type Applicable } from '../../store/store';
import { freshDb } from '../../store/node';
import type { Db } from '../../store/db';
import { completeTask, deleteTask, reopenTask } from '../../actions/write';
import { startRun } from '../../when/focusRun';
import {
  FOCUS_CLAMPS, MAX_SKIPPED, chooseFrom, focusCandidates, focusScreen, rank, ranked, remapSkipped, skipAfter, type FocusKey,
} from '../focus';

const T = 1;
const ME = 4;
const TODAY = '2026-09-23';
const key = (id: number, tenantId = T): FocusKey => ({ tenantId, id });

describe('focus-pick.json, generated from FocusPick.php', () => {
  it('pins the clamps and MAX_SKIPPED to the PHP ones', () => {
    expect(MAX_SKIPPED).toBe(pickFixture.max_skipped);
    expect(FOCUS_CLAMPS).toEqual({
      minMinutes: pickFixture.clamps.min_minutes, maxMinutes: pickFixture.clamps.max_minutes,
      minBreak: pickFixture.clamps.min_break, maxBreak: pickFixture.clamps.max_break,
    });
  });

  for (const c of pickFixture.cases) {
    it(c.name, () => {
      const tasks = c.tasks.map((one) => ({ ...one, tenantId: T }));

      expect(ranked(tasks, c.today).map((one) => one.id)).toEqual(c.order);

      const chosen = chooseFrom(tasks, c.today, c.skipped.map((id) => key(id)));

      expect(chosen.task?.id ?? null).toBe(c.chosen);
      expect(chosen.wrapped).toBe(c.wrapped);
    });
  }

  it('covers the edges the plan names', () => {
    const names = pickFixture.cases.map((c) => c.name).join('\n');

    for (const edge of ['today+7 is soon', 'bad date', 'null priority', 'unknown priority', 'id', 'wraps', 'twenty']) {
      expect(names).toContain(edge);
    }
  });
});

describe('rank', () => {
  it('today+7 is soon and outranks an urgent today+8 (the date key alone cannot hide the edge)', () => {
    expect(rank('2026-09-30', 'low', TODAY)[0]).toBe(2);
    expect(rank('2026-10-01', 'urgent', TODAY)[0]).toBe(3);
    expect(ranked([
      { tenantId: T, id: 1, due_date: '2026-10-01', priority: 'urgent' },
      { tenantId: T, id: 2, due_date: '2026-09-30', priority: 'low' },
    ], TODAY).map((one) => one.id)).toEqual([2, 1]);
  });

  it('a bad date is undated but keeps its own string; null priority and unknown sit below low', () => {
    expect(rank('2026-13-45', null, TODAY)).toEqual([4, 4, '2026-13-45']);
    expect(rank(null, 'whatever', TODAY)).toEqual([4, 4, '9999-12-31']);
    expect(rank(' 2026-09-23 ', ' low ', TODAY)).toEqual([1, 3, '2026-09-23']);
  });

  it('a year before 100 is a real, overdue date', () => {
    expect(rank('0020-01-01', 'low', TODAY)[0]).toBe(0);
    expect(rank('0020-02-30', 'low', TODAY)[0]).toBe(4);
  });

  it('on a full tie, offline-captured (negative) ids sort after every real one, in capture order', () => {
    const tie = (id: number) => ({ tenantId: T, id, due_date: null, priority: 'low' });

    expect(ranked([tie(-2), tie(5), tie(-1), tie(3)], TODAY).map((one) => one.id)).toEqual([3, 5, -1, -2]);
  });
});

describe('skipAfter', () => {
  it('appends, keeps a repeat where it was, and drops the oldest past twenty', () => {
    expect(skipAfter([key(1), key(2)], key(1))).toEqual([key(1), key(2)]);
    expect(skipAfter([key(1)], key(1, 2))).toEqual([key(1), key(1, 2)]);

    const full = Array.from({ length: MAX_SKIPPED }, (_, i) => key(i + 1));
    const next = skipAfter(full, key(99));

    expect(next).toHaveLength(MAX_SKIPPED);
    expect(next[0]).toEqual(key(2));
    expect(next[MAX_SKIPPED - 1]).toEqual(key(99));
  });

  it('remapSkipped re-aims an adopted local id and leaves the rest', () => {
    expect(remapSkipped([key(-1), key(-1, 2), key(7)], [{ tenantId: T, localId: -1, realId: 40 }]))
      .toEqual([key(40), key(-1, 2), key(7)]);
  });
});

const response = (recorded: { status: number; headers: unknown; body: unknown }): WireResponse => ({
  status: recorded.status,
  headers: Array.isArray(recorded.headers) ? {} : (recorded.headers as Record<string, string>),
  body: recorded.body,
});

describe('sync-with-focus-candidates, through a real store', () => {
  it('gives the server candidate set and its pick order over growing skips', async () => {
    const db = await freshDb();

    await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
    await applyPull(db, T, await pull(async () => response(syncWithCandidates), { tenantId: T }));

    const ids = (await focusCandidates(db)).map((one) => one.id);

    expect([...ids].sort((a, b) => a - b)).toEqual([...candidatesFixture.candidate_ids].sort((a, b) => a - b));

    for (const step of candidatesFixture.picks_over_growing_skips) {
      const screen = await focusScreen(db, candidatesFixture.today, { skipped: step.skipped.map((id) => key(id)) });

      expect(screen.task?.id).toBe(step.chosen);
      expect(screen.wrapped).toBe(step.wrapped);
    }
  });
});

// ── A small world for the D2/D5/D6 cases ─────────────────────────────────────

const PERSONAL = 3;
const SHARED = 4;

const row = (over: Partial<TaskRow> & { id: number }): TaskRow => ({
  space_id: PERSONAL, parent_task_id: null, title: `T${over.id}`, description: null, client_token: null,
  type: 'task', assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: null, updated_at: null,
  ...over,
});

const link = (taskId: number, spaceId = PERSONAL, rank = 'i') => ({
  task_id: taskId, space_id: spaceId, section_id: null, rank, is_home: true, is_listed: true,
});

const space = (id: number, name: string) => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private',
  archived_at: null, updated_at: null,
});

async function world(tasks: TaskRow[], dependencies: { blocker_task_id: number; blocked_task_id: number; blocker_open: boolean }[] = [], roles: { space_id: number; role: string }[] = [], ranks: Record<number, string | null> = {}): Promise<Db> {
  const db = await freshDb();

  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await applyPull(db, T, {
    cursor: 'c', reset: true, personalSpaceId: PERSONAL,
    spaces: [space(PERSONAL, 'My tasks'), space(SHARED, 'Shared')],
    sections: [], labels: [], tombstones: { space: [], section: [], task: [] },
    tasks,
    // A null rank is a task with no link at all.
    links: tasks.filter((one) => ranks[one.id] !== null).map((one) => link(one.id, one.space_id, ranks[one.id] ?? undefined)),
    dependencies,
    spaceRoles: roles,
  } as Applicable);

  return db;
}

// 1 is overdue and would lead, but 2 blocks it; 3 is the fallback.
const blockedWorld = (blocker: Partial<TaskRow> | null, open = true) => world(
  [row({ id: 1, due_date: '2026-09-01' }), row({ id: 3 }), ...(blocker ? [row({ id: 2, ...blocker })] : [])],
  [{ blocker_task_id: 2, blocked_task_id: 1, blocker_open: open }]
);

const pickedId = async (db: Db, options = {}) => (await focusScreen(db, TODAY, options)).task?.id ?? null;

describe('blocked, as this device knows it (D2)', () => {
  it('a stored open blocker blocks; completed locally, it stops at once', async () => {
    const db = await blockedWorld({ space_id: SHARED });

    expect((await focusCandidates(db)).map((one) => one.id)).not.toContain(1);

    await completeTask(db, T, 2);

    expect(await pickedId(db)).toBe(1);
  });

  it('a blocker reopened locally blocks again, whatever the pulled flag said', async () => {
    const db = await blockedWorld({ space_id: SHARED, completed_at: '2026-09-20T00:00:00Z' }, false);

    expect(await pickedId(db)).toBe(1);

    await reopenTask(db, T, 2);

    expect(await pickedId(db)).toBe(3);
  });

  it('a blocker with a queued delete no longer blocks', async () => {
    const db = await blockedWorld({ space_id: SHARED });

    await deleteTask(db, T, 2);

    expect(await pickedId(db)).toBe(1);
  });

  it('a blocker deleted offline with its parent\'s subtree stops blocking at once', async () => {
    // P is top-level; its child C (listed nowhere of its own) blocks T.
    const db = await world(
      [row({ id: 1, due_date: '2026-09-01' }), row({ id: 20, space_id: SHARED }), row({ id: 21, space_id: SHARED, parent_task_id: 20 })],
      [{ blocker_task_id: 21, blocked_task_id: 1, blocker_open: true }],
      [],
      { 21: null }
    );

    expect((await focusCandidates(db)).map((one) => one.id)).not.toContain(1);

    await deleteTask(db, T, 20);

    expect((await focusCandidates(db)).map((one) => one.id)).toContain(1);
  });

  it('a blocker the store lacks falls back to the pulled flag', async () => {
    expect(await pickedId(await blockedWorld(null, true))).toBe(3);
    expect(await pickedId(await blockedWorld(null, false))).toBe(1);
  });

  it('approvals and milestones are candidates; done tasks are not', async () => {
    const db = await world([
      row({ id: 1, type: 'approval' }), row({ id: 2, type: 'milestone' }), row({ id: 3, completed_at: '2026-09-22T00:00:00Z' }),
    ]);

    expect((await focusCandidates(db)).map((one) => one.id).sort()).toEqual([1, 2]);
  });
});

describe('the named task and the live run (D5)', () => {
  const namedWorld = () => world([
    row({ id: 1, due_date: '2026-09-01' }),
    row({ id: 2, due_date: '2026-09-30' }),
    row({ id: 3, completed_at: '2026-09-22T00:00:00Z' }),
    row({ id: 4, space_id: SHARED }),
    row({ id: 5, due_date: '2026-10-30' }),
  ], [{ blocker_task_id: 4, blocked_task_id: 5, blocker_open: true }]);

  it('a named task wins, even blocked; a done one falls back with askedIsDone; a missing one silently', async () => {
    const db = await namedWorld();

    expect(await pickedId(db, { asked: key(2) })).toBe(2);
    expect(await pickedId(db, { asked: key(5) })).toBe(5);

    const done = await focusScreen(db, TODAY, { asked: key(3) });

    expect(done.task?.id).toBe(1);
    expect(done.askedIsDone).toBe(true);

    const missing = await focusScreen(db, TODAY, { asked: key(404) });

    expect(missing.task?.id).toBe(1);
    expect(missing.askedIsDone).toBe(false);
  });

  it('with no task named, a live run shows its own task; a named task beats it; an over run forces nothing', async () => {
    const db = await namedWorld();
    const now = Date.parse('2026-09-23T10:00:00Z');

    await saveFocusRun(db, startRun({ tenantId: T, taskId: 2, minutes: 25, breakMinutes: 5, now }));

    expect(await pickedId(db, { now: now + 60_000 })).toBe(2);
    expect(await pickedId(db, { now: now + 27 * 60_000 })).toBe(2);
    expect(await pickedId(db, { now, asked: key(1) })).toBe(1);
    expect(await pickedId(db, { now: now + 31 * 60_000 })).toBe(1);
  });

  it('the run\'s own task done falls back without askedIsDone — nobody named it', async () => {
    const db = await namedWorld();
    const now = Date.parse('2026-09-23T10:00:00Z');

    await saveFocusRun(db, startRun({ tenantId: T, taskId: 2, minutes: 25, breakMinutes: 5, now }));
    await completeTask(db, T, 2);

    const screen = await focusScreen(db, TODAY, { now: now + 60_000 });

    expect(screen.task?.id).toBe(1);
    expect(screen.askedIsDone).toBe(false);
  });

  it('a lens narrows the automatic pick to its own tenant, never a named task (the desktop rail)', async () => {
    const db = await namedWorld();

    await applyPull(db, 2, {
      cursor: 'c', reset: true, personalSpaceId: PERSONAL,
      spaces: [space(PERSONAL, 'My tasks')], sections: [], labels: [], tombstones: { space: [], section: [], task: [] },
      tasks: [row({ id: 1, due_date: '2026-09-01' })], links: [link(1)], dependencies: [], spaceRoles: [],
    } as Applicable);

    const narrowed = await focusScreen(db, TODAY, { lens: 2 });

    expect(narrowed.task?.tenantId).toBe(2);

    // A named task is the reader's own explicit choice — it stays visible
    // under a lens naming a different tenant entirely.
    const named = await focusScreen(db, TODAY, { lens: 2, asked: key(1, T) });

    expect(named.task?.tenantId).toBe(T);
  });
});

describe('the screen model', () => {
  it('draws the task, its open steps in rank order, the defer days and a yes-or-no more', async () => {
    const db = await world([
      row({ id: 1, title: 'Ship it', description: '- [ ] one', due_date: '2026-09-20', priority: 'low' }),
      row({ id: 10, parent_task_id: 1, title: 'Second' }),
      row({ id: 11, parent_task_id: 1, title: 'First' }),
      row({ id: 12, parent_task_id: 1, title: 'Done step', completed_at: '2026-09-22T00:00:00Z' }),
      row({ id: 9, parent_task_id: 1, title: 'No home link' }),
      row({ id: 2 }),
    ], [], [{ space_id: PERSONAL, role: 'viewer' }], { 10: 'm', 11: 'b', 12: 'a', 9: null });

    const screen = await focusScreen(db, TODAY);

    expect(screen.task).toEqual({
      tenantId: T, id: 1, title: 'Ship it', spaceName: 'My tasks', dueDay: '2026-09-20', late: true, spaceId: PERSONAL,
    });
    expect(screen.steps).toEqual([{ id: 11, title: 'First' }, { id: 10, title: 'Second' }, { id: 9, title: 'No home link' }]);
    expect(screen.description).toBe('- [ ] one');
    expect(screen.canTick).toBe(false);
    expect(screen.more).toBe(true);
    expect(screen.deferChoices).toEqual([
      { key: 'today', date: '2026-09-23' }, { key: 'tomorrow', date: '2026-09-24' }, { key: 'next_week', date: '2026-09-30' },
    ]);
  });

  it('previews the next card content and open steps, including wrapping', async () => {
    const db = await world([row({ id: 1, title: 'First' }), row({ id: 2, title: 'Second', description: 'The second brief' }),
      row({ id: 21, parent_task_id: 2, title: 'Open step' }),
      row({ id: 22, parent_task_id: 2, title: 'Done step', completed_at: '2026-09-22T00:00:00Z' })]);
    const first = await focusScreen(db, TODAY);
    expect(first.nextTitle).toBe('Second');
    expect(first.nextPreview).toMatchObject({ title: 'Second', tenantId: T, description: 'The second brief', steps: [{ id: 21, title: 'Open step' }] });
    const second = await focusScreen(db, TODAY, { skipped: [{ tenantId: first.task!.tenantId, id: 1 }] });
    expect(second.task?.title).toBe(first.nextTitle);
    expect(second.nextTitle).toBe('First');
    const wrapped = await focusScreen(db, TODAY, { skipped: [1, 2].map(id => ({ tenantId: first.task!.tenantId, id })) });
    expect(wrapped.nextTitle).toBe('Second');
  });

  it('an editor may tick, an old server that never sent roles too; one task means no more; none means an empty screen', async () => {
    const editor = await focusScreen(await world([row({ id: 1 })], [], [{ space_id: PERSONAL, role: 'editor' }]), TODAY);

    expect(editor.canTick).toBe(true);
    expect(editor.more).toBe(false);
    expect((await focusScreen(await world([row({ id: 1 })]), TODAY)).canTick).toBe(true);

    const empty = await focusScreen(await world([]), TODAY);

    expect(empty.task).toBeNull();
    expect(empty.more).toBe(false);
  });
});
