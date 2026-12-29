/**
 * Quick add's suggestions on the device (dev-docs/2026-10-12-simpler-surface-features.md D13):
 * the reader's own finished tasks only, 90 days, no approvals, deduplicated,
 * and nothing when the reader has switched them off.
 */

import { describe, expect, it } from 'vitest';

import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { applyPull, rememberMe, type Applicable } from '../../store/store';
import type { SpaceRow, TaskRow } from '../../wire/types';
import { append } from '../../store/queue';
import { completedSuggestions, learnSuggestions, rememberSuggestions, SUGGEST_LIMIT } from '../suggest';

const TENANT = 1;
const ME = 7;
const MINE = 10;
const TEAM = 20;
const NOW = Date.parse('2026-10-12T12:00:00Z');

const space = (id: number, name: string): SpaceRow => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private', archived_at: null, updated_at: null,
});
const task = (id: number, spaceId: number, over: Partial<TaskRow> = {}): TaskRow => ({
  id, space_id: spaceId, parent_task_id: null, title: `T${id}`, description: null, client_token: null,
  type: 'task', assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: '2026-10-01T09:00:00Z', updated_at: null, ...over,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

async function world(tasks: TaskRow[]): Promise<Db> {
  const db = await freshDb();

  await rememberMe(db, { id: ME, name: 'Me', initials: 'M' });
  await applyPull(db, TENANT, page({
    personalSpaceId: MINE,
    spaces: [space(MINE, 'Mine'), space(TEAM, 'Team')],
    tasks,
    links: tasks.map((one) => ({ task_id: one.id, space_id: one.space_id, section_id: null, rank: 'a', is_home: true, is_listed: true })),
    labels: [{ id: 1, space_id: null, name: 'health', color: null }],
    labelLinks: [{ task_id: 1, label_id: 1 }],
  }));

  return db;
}

describe('completedSuggestions', () => {
  it('offers my own finished tasks, with their space, priority and labels', async () => {
    const db = await world([task(1, MINE, { title: 'Call the dentist', priority: 'high' })]);

    expect(await completedSuggestions(db, 'den', NOW)).toEqual([
      { title: 'Call the dentist', spaceId: MINE, priority: 'high', labelNames: ['health'] },
    ]);
  });

  it('takes only tasks homed in my personal space or assigned to me, never somebody else’s', async () => {
    const db = await world([
      task(1, TEAM, { title: 'Dentist assigned to me', assigned_to: ME }),
      task(2, TEAM, { title: 'Dentist for the team', assigned_to: 99 }),
      task(3, TEAM, { title: 'Dentist unassigned' }),
    ]);

    expect((await completedSuggestions(db, 'dentist', NOW)).map((one) => one.title)).toEqual(['Dentist assigned to me']);
  });

  it('skips open tasks, anything older than 90 days and anything but a task', async () => {
    const db = await world([
      task(1, MINE, { title: 'Dentist open', completed_at: null }),
      task(2, MINE, { title: 'Dentist old', completed_at: '2026-06-01T09:00:00Z' }),
      task(3, MINE, { title: 'Dentist approval', type: 'approval' }),
      task(4, MINE, { title: 'Dentist recent', completed_at: '2026-09-20T09:00:00Z' }),
    ]);

    expect((await completedSuggestions(db, 'dentist', NOW)).map((one) => one.title)).toEqual(['Dentist recent']);
  });

  it('deduplicates by lower-cased title, newest first, at most five', async () => {
    const many = Array.from({ length: 8 }, (_, at) => task(at + 1, MINE, { title: `Pay bill ${at}`, completed_at: `2026-10-0${at + 1}T09:00:00Z` }));
    const db = await world([...many, task(20, MINE, { title: 'PAY BILL 7', completed_at: '2026-09-30T09:00:00Z' })]);
    const found = await completedSuggestions(db, 'pay bill', NOW);

    expect(found.length).toBe(SUGGEST_LIMIT);
    expect(found.map((one) => one.title)).toEqual(['Pay bill 7', 'Pay bill 6', 'Pay bill 5', 'Pay bill 4', 'Pay bill 3']);
  });

  it('answers nothing for one character, for a wildcard that is not in a title, and when switched off', async () => {
    const db = await world([task(1, MINE, { title: 'Call the dentist' })]);

    expect(await completedSuggestions(db, 'c', NOW)).toEqual([]);
    expect(await completedSuggestions(db, '%%', NOW)).toEqual([]);

    await rememberSuggestions(db, false);
    expect(await completedSuggestions(db, 'dentist', NOW)).toEqual([]);

    await rememberSuggestions(db, true);
    expect((await completedSuggestions(db, 'dentist', NOW)).length).toBe(1);
  });

  it('a profile read does not undo a switch still queued', async () => {
    const db = await world([task(1, MINE, { title: 'Call the dentist' })]);

    await rememberSuggestions(db, false);
    await append(db, { tenantId: TENANT, type: 'profile.preferences', args: { quick_add_suggestions: false } });
    await learnSuggestions(db, true);
    expect(await completedSuggestions(db, 'dentist', NOW)).toEqual([]);

    await db.run("delete from queue where type = 'profile.preferences'");
    await learnSuggestions(db, true);
    expect((await completedSuggestions(db, 'dentist', NOW)).length).toBe(1);
  });
});
