import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/activity-bundles.json';
import { markActivitySeen } from '../../actions/write';
import { DRAWS } from '../../store/apply';
import { freshDb } from '../../store/node';
import { COLLAPSIBLE, TASK_REFS, entries } from '../../store/queue';
import { applyPull, rememberWorkspaces, storedActivitySeen, storedComposePrefs, type Applicable } from '../../store/store';
import type { ActivityRow, SyncPage, TaskRow, WorkspaceRow } from '../../wire/types';
import { pull } from '../../wire/pull';
import { readBatch } from '../../wire/results';
import { recorded, replaying } from '../../wire/__tests__/fixtures';
import {
  ACTIVITY_KINDS, ACTIVITY_PAGE, BUNDLE_WINDOW, UNSEEN_CAP, activityScreen, bundle, dayOf, headingOf, unseenCount, unseenFrom,
  type ActivityEvent,
} from '../activity';

type Wire = { id: number; task_id: number | null; space_id: number | null; tenant_id: number; actor_id: number | null; at: string };

const event = (row: Wire): ActivityEvent => ({
  tenantId: row.tenant_id, id: row.id, taskId: row.task_id, spaceId: row.space_id, actorId: row.actor_id, type: 'commented', at: row.at, text: '',
});

describe('activity-bundles.json, generated from TaskActivityFeed.php', () => {
  it('pins the window, the cap, the page and the kinds to the PHP ones', () => {
    expect([BUNDLE_WINDOW, UNSEEN_CAP, ACTIVITY_PAGE]).toEqual([fixture.bundle_window, fixture.unseen_cap, fixture.page]);
    expect(ACTIVITY_KINDS).toEqual(fixture.kinds);
  });

  for (const c of fixture.bundles) {
    it(c.name, () => {
      expect(bundle(c.rows.map(event)).map((one) => one.map((row) => row.id))).toEqual(c.bundles);
    });
  }

  for (const c of fixture.unseen) {
    it(`unseen: ${c.name}`, () => {
      expect(unseenFrom(c.rows.map(event), c.since, c.reader)).toBe(c.count);
    });
  }

  it('says today, yesterday or the day, as ActivityScreen::dayLabel() does', () => {
    for (const c of fixture.headings) {
      expect(headingOf(c.day, c.today), `${c.day} against ${c.today}`).toBe(c.heading);
    }
  });
});

const T = 1;
const OTHER = 2;
const ago = (hours: number): string => new Date(Date.now() - hours * 3600_000).toISOString().slice(0, 19) + '+00:00';
const today = (): string => {
  const d = new Date();

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const task = (id: number): TaskRow => ({
  id, space_id: 3, parent_task_id: null, title: `Task ${id}`, description: null, client_token: null, type: 'task', assigned_to: null,
  start_date: null, due_date: null, due_time: null, duration_minutes: null, reminder_offset_minutes: null, priority: 'medium',
  completed_at: null, updated_at: null,
} as TaskRow);
const row = (id: number, over: Partial<ActivityRow> = {}): ActivityRow => ({
  id, task_id: 10, space_id: 3, actor_id: 7, type: 'commented', at: ago(id), text: 'commented', ...over,
});
const page = (over: Partial<Applicable> = {}): Applicable => ({
  cursor: 'c1', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

async function held() {
  const db = await freshDb();
  await rememberWorkspaces(db, [{ id: T, name: 'Gala', is_default: true } as WorkspaceRow]);
  await applyPull(db, T, page({ tasks: [task(10), task(11)] }));

  return db;
}

const screen = (db: Awaited<ReturnType<typeof freshDb>>, over: Partial<Parameters<typeof activityScreen>[2]> = {}) =>
  activityScreen(db, today(), { days: 30, lens: null, lastSeen: null, someone: 'someone', ...over });

describe('the stored record', () => {
  it('upserts a re-sent row, and a reset empties that workspace alone', async () => {
    const db = await held();
    await applyPull(db, OTHER, page({ activity: [row(1, { task_id: null, space_id: 9 })] }));
    await applyPull(db, T, page({ activity: [row(1), row(2, { task_id: 11 })] }));
    await applyPull(db, T, page({ activity: [row(2, { task_id: 11, text: 'reworded' })] }));

    expect((await db.all('select tenant_id, id, text from activity order by tenant_id, id'))).toEqual([
      { tenant_id: T, id: 1, text: 'commented' }, { tenant_id: T, id: 2, text: 'reworded' }, { tenant_id: OTHER, id: 1, text: 'commented' },
    ]);

    await applyPull(db, T, page({ activityReset: true, activity: [row(3)] }));

    expect((await db.all('select tenant_id, id from activity order by tenant_id, id'))).toEqual([
      { tenant_id: T, id: 3 }, { tenant_id: OTHER, id: 1 },
    ]);
  });

  it('prunes below today − 30 and keeps a tombstoned task\'s rows, drawing none of them', async () => {
    const db = await held();
    await applyPull(db, T, page({ activity: [row(1), row(2, { task_id: 11 }), row(24 * 32)] }));
    await applyPull(db, T, page({ tombstones: { space: [], section: [], task: [11] } }));

    expect((await db.all<{ id: number }>('select id from activity order by id')).map((one) => one.id)).toEqual([1, 2]);
    expect((await screen(db)).bundles.map((one) => one.subject)).toEqual([{ kind: 'task', id: 10 }]);

    // Restored from the bin: the history is back.
    await applyPull(db, T, page({ tasks: [task(11)] }));
    expect((await screen(db)).bundles.map((one) => one.subject.id)).toEqual([10, 11]);
  });

  it('resolves people through the map, someone when the map has none', async () => {
    const db = await held();
    await applyPull(db, T, page({
      activity: [row(1, { text: 'added {p:8} as a follower' }), row(2, { task_id: 11, actor_id: 9, text: 'assigned it to {p:5}' })],
      activityPeople: { 7: 'Marta', 8: 'Ada' },
    }));

    const { bundles } = await screen(db);

    expect(bundles.map((one) => [one.actor, one.text])).toEqual([['Marta', 'added Ada as a follower'], ['someone', 'assigned it to someone']]);
  });

  it('narrows by lens, actor, kind and board, and draws the divider at the seen mark', async () => {
    const db = await held();
    await applyPull(db, T, page({ activity: [row(1), row(3, { task_id: 11, actor_id: 8, type: 'completed' }), row(5, { task_id: null, space_id: 4 })] }));

    expect((await screen(db, { lens: OTHER })).empty).toBe(true);
    expect((await screen(db, { actorId: 8 })).bundles.map((one) => one.subject.id)).toEqual([11]);
    expect((await screen(db, { kind: 'done' })).bundles.map((one) => one.kind)).toEqual(['done']);
    expect((await screen(db, { spaceId: 4 })).bundles.map((one) => one.subject)).toEqual([{ kind: 'board', id: 4 }]);
    expect((await screen(db, { lastSeen: ago(2) })).bundles.map((one) => one.newAbove)).toEqual([false, true, false]);
  });

  it('counts other people\'s bundles since the mark, "9+" at the cap', async () => {
    const db = await held();
    await applyPull(db, T, page({ activity: [row(1, { actor_id: 4 }), row(2, { task_id: 11 })], activitySeen: { at: ago(1.5) } }));
    await db.run("insert into identity (who, id, name) values (1, 4, 'Me')");

    expect(await unseenCount(db, today(), null)).toBe(0);

    await applyPull(db, T, page({ activity: Array.from({ length: 12 }, (_, i) => row(100 + i, { task_id: 10, actor_id: 20 + i, at: ago(0.1) })) }));
    expect(await unseenCount(db, today(), null)).toBe('9+');
  });
});

describe('activity.seen', () => {
  it('queues a person-scoped seen that never moves the local mark backwards', async () => {
    const db = await held();
    const late = ago(1);

    await markActivitySeen(db, late);
    await markActivitySeen(db, ago(5));

    expect((await entries(db, T)).map((one) => [one.type, one.args])).toEqual([['activity.seen', { at: late }], ['activity.seen', { at: ago(5) }]]);
    expect(await storedActivitySeen(db)).toBe(late);
    expect([COLLAPSIBLE['activity.seen'], TASK_REFS['activity.seen'], DRAWS['activity.seen']]).toEqual([false, [], true]);

    // A pull's older mark is laid under the queued one.
    await applyPull(db, T, page({ activitySeen: { at: ago(10) } }));
    expect(await storedActivitySeen(db)).toBe(late);
  });

  it('caps a seen ahead of the clock at now, as the server does', async () => {
    const db = await held();
    const now = Date.now();

    await markActivitySeen(db, new Date(now + 86_400_000).toISOString(), now);

    expect(await storedActivitySeen(db)).toBe(new Date(now).toISOString());
  });

  it('stores compose defaults whole', async () => {
    const db = await held();
    await applyPull(db, T, page({ composeDefaults: { priority: 'high', due: null, duration: 30, work_start: 540, work_end: 1080, chosen: true } }));

    expect(await storedComposePrefs(db)).toEqual({ priority: 'high', due: null, duration: 30, work_start: 540, work_end: 1080, chosen: true });
  });
});

describe('the recorded answers', () => {
  it('lands sync-with-activity in the store and draws it, people resolved', async () => {
    const db = await held();
    const body = recorded.syncWithActivity.body as SyncPage;
    const walked = await pull(replaying([recorded.syncWithActivity]).transport, { tenantId: T, cursor: 'c0' });

    // On the recording's own day, so the thirty-day prune keeps it whenever this runs.
    const at = body.activity?.[0]?.at ?? '';
    await applyPull(db, T, { ...walked, tasks: [...walked.tasks, ...(body.activity ?? []).flatMap((one) => (one.task_id ? [task(one.task_id)] : []))] }, Date.parse(at));

    expect(walked.activityReset).toBe(true);
    expect(await db.all('select id from activity')).toHaveLength(body.activity?.length ?? -1);
    const drawn = await activityScreen(db, dayOf(at), { days: 30, lens: null, lastSeen: null, someone: 'someone' });
    expect(drawn.bundles.length).toBeGreaterThan(0);
    expect(body.activity?.some((one) => /\{p:\d+\}/.test(one.text))).toBe(true);

    // A task once titled `{p:<owner id>}` is text: PHP escaped it `{{`, and it draws literally.
    const spoof = body.activity?.find((one) => one.type === 'renamed' && one.text.includes('{{p:'));
    const token = /\{\{(p:\d+\})/.exec(spoof?.text ?? '')?.[1];
    const said = drawn.bundles.flatMap((one) => [one.text, ...one.lines.map((line) => line.text)]);
    expect(token).toBeDefined();
    expect(body.activity_people?.[Number(token?.slice(2, -1))]).toBeDefined();
    expect(said.filter((text) => text.includes(`{${token}`))).toHaveLength(1);
    expect(said.filter((text) => /\{p:\d+\}/.test(text))).toEqual(said.filter((text) => text.includes(`{${token}`)));
    expect(await storedComposePrefs(db)).toMatchObject({ chosen: false });
  });

  it('reads commands-activity-seen as applied', () => {
    const outcome = readBatch(recorded.commandsActivitySeen);

    expect(outcome.results.map((one) => one.status)).toEqual(['ok']);
  });
});
