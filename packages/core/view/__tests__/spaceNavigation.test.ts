import { expect, it } from 'vitest';
import { freshDb } from '../../store/node';
import { applyPull, rememberWorkspaces, type Applicable } from '../../store/store';
import { filterSpaces, navigationFace, matchingSpaces, navigationSpaces, recentSpaces, recentSpaceKeys, rememberSpaceVisit, recentlyOpenedBoards, forgetSpaceVisits } from '../spaceNavigation';

it('tracks actual visits across workspaces, moves repeat visits first, and excludes lost access and archived spaces', async () => {
  const db = await freshDb();
  try {
    await rememberWorkspaces(db, [{ id: 1, name: 'Studio', is_default: true }, { id: 2, name: 'Gala', is_default: false }]);
    await db.run("insert into spaces (tenant_id, id, name, visibility) values (1, 10, 'Café', 'team'), (2, 10, 'Café', 'team'), (1, 11, 'Old', 'team')");
    await db.run("update spaces set archived_at = '2026-01-01' where id = 11");
    await rememberSpaceVisit(db, 1, 10, 1000);
    await rememberSpaceVisit(db, 2, 10, 2000);
    await rememberSpaceVisit(db, 1, 10, 3000);
    await rememberSpaceVisit(db, 1, 11);
    await rememberSpaceVisit(db, 3, 99);
    const spaces = await navigationSpaces(db);
    expect(matchingSpaces(spaces, 'cafe')).toHaveLength(2);
    expect(matchingSpaces(spaces, 'gala')).toEqual([expect.objectContaining({ key: '2:10' })]);
    expect(recentSpaces(spaces, await recentSpaceKeys(db)).map(space => space.key)).toEqual(['1:10', '2:10']);
    expect((await recentlyOpenedBoards(db)).workspaces.map(workspace => workspace.tenantId)).toEqual([1, 2]);
    await db.run('delete from spaces where tenant_id = 1 and id = 10');
    expect(recentSpaces(await navigationSpaces(db), await recentSpaceKeys(db)).map(space => space.key)).toEqual(['2:10']);
  } finally { await db.close(); }
});

it('keeps simultaneous visits and waits for an in-flight transaction', async () => {
  const db = await freshDb();
  try {
    const transaction = db.tx(async () => { await db.run("insert into marks (name, at) values ('other', 'kept')"); });
    await Promise.all([transaction, rememberSpaceVisit(db, 1, 10, 1000), rememberSpaceVisit(db, 2, 10, 2000)]);
    expect(await recentSpaceKeys(db)).toEqual(['2:10', '1:10']);
  } finally { await db.close(); }
});

it('filters within search results and orders recent visits across workspaces', () => {
  const spaces = [
    { key: '1:10', id: 10, tenantId: 1, name: 'Launch', workspace: 'North', pinned: true, taskCount: 3 },
    { key: '2:10', id: 10, tenantId: 2, name: 'Launch', workspace: 'South', pinned: false, taskCount: 1 },
  ];
  expect(filterSpaces(spaces, 'pinned', []).map(space => space.key)).toEqual(['1:10']);
  expect(filterSpaces(spaces, 'recent', ['lost:1', '2:10', '1:10']).map(space => space.key)).toEqual(['2:10', '1:10']);
  expect(filterSpaces(matchingSpaces(spaces, 'South'), 'pinned', [])).toEqual([]);
  expect(filterSpaces(spaces, 'all', [])).toEqual(spaces);
});

it('queues hide and clear across workspaces, preserves them through pulls, and lets newer visits return', async () => {
  const db = await freshDb();
  try {
    await rememberWorkspaces(db, [{ id: 1, name: 'Studio', is_default: true }, { id: 2, name: 'Gala', is_default: false }]);
    await rememberSpaceVisit(db, 1, 10, 1000);
    await rememberSpaceVisit(db, 2, 11, 2000);
    await db.run('delete from queue');
    await forgetSpaceVisits(db, ['2:11']);
    expect(await recentSpaceKeys(db)).toEqual(['1:10']);
    const page: Applicable = { cursor: 'visits', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
      tombstones: { space: [], section: [], task: [] }, spaceVisits: { '1:10': 1000, '2:11': 2000 } };
    await applyPull(db, 1, page);
    expect(await recentSpaceKeys(db)).toEqual(['1:10']);
    await applyPull(db, 1, { ...page, spaceVisits: { '1:10': 1000, '2:11': 3000 } });
    expect(await recentSpaceKeys(db)).toEqual(['2:11', '1:10']);
    await forgetSpaceVisits(db);
    expect(await recentSpaceKeys(db)).toEqual([]);
    await rememberSpaceVisit(db, 2, 11, 4000);
    expect(await recentSpaceKeys(db)).toEqual(['2:11']);
    expect(await db.all("select tenant_id from queue where type = 'space.visits.forget'")).toEqual([{ tenant_id: 1 }, { tenant_id: 1 }]);
  } finally { await db.close(); }
});

it('retains picture, emoji and custom icon metadata with picture precedence', () => {
  const board = { tenantId: 1, spaceId: 10, name: 'Launch', color: null, open: 3, pinned: false, pinRank: null,
    icon: 'fas fa-leaf', emoji: '🌱', image: '/spaces/10-launch/icon?v=2' };
  expect(navigationFace(board)).toEqual({ kind: 'image', url: board.image, emoji: '🌱', class: 'fas fa-leaf' });
  expect(navigationFace({ ...board, image: null }).kind).toBe('emoji');
  expect(navigationFace({ ...board, image: null, emoji: null }).kind).toBe('class');
});


it('merges server visits with offline visits in other workspaces without moving old visits ahead', async () => {
  const db = await freshDb();
  try {
    await rememberSpaceVisit(db, 2, 10, 2000);
    await rememberSpaceVisit(db, 2, 11, 4000);
    const page: Applicable = { cursor: 'visits', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [], tombstones: { space: [], section: [], task: [] },
      spaceVisits: { '1:12': 3000, '2:10': 1000 } };
    await applyPull(db, 1, page);
    expect(await recentSpaceKeys(db)).toEqual(['2:11', '1:12', '2:10']);
    expect(await db.all('select type, args from queue')).toEqual([
      { type: 'space.visit', args: JSON.stringify({ space_id: 10, at: 2000 }) },
      { type: 'space.visit', args: JSON.stringify({ space_id: 11, at: 4000 }) },
    ]);
    // Once sent, the server owns the value (including a clock-skew correction).
    await db.run('delete from queue');
    await applyPull(db, 1, { ...page, spaceVisits: { '1:12': 3000, '2:11': 2500, '2:10': 2000 } });
    expect(await recentSpaceKeys(db)).toEqual(['1:12', '2:11', '2:10']);
    await applyPull(db, 1, { ...page, spaceVisits: undefined });
    expect(await recentSpaceKeys(db)).toEqual(['1:12', '2:11', '2:10']);
  } finally { await db.close(); }
});

it('reads legacy history, bounds new visits and never rewinds a repeated visit', async () => {
  const db = await freshDb();
  try {
    await db.run('insert into marks (name, at) values (?, ?)', ['space-visits', JSON.stringify(['1:10', '2:10'])]);
    expect(await recentSpaceKeys(db)).toEqual(['1:10', '2:10']);
    await rememberSpaceVisit(db, 3, 10, 1000);
    expect(await recentSpaceKeys(db)).toEqual(['3:10', '1:10', '2:10']);
    for (let id = 1; id <= 25; id++) await rememberSpaceVisit(db, 1, id, 2000 + id);
    await rememberSpaceVisit(db, 1, 25, 1000);
    expect(await recentSpaceKeys(db)).toHaveLength(20);
    expect((await recentSpaceKeys(db))[0]).toBe('1:25');
  } finally { await db.close(); }
});

it.each(['bad', 'null', '42', '"scalar"'])('recovers from malformed stored history: %s', async (stored) => {
  const db = await freshDb();
  try {
    await db.run('insert into marks (name, at) values (?, ?)', ['space-visits', stored]);
    await rememberSpaceVisit(db, 1, 10, 1000);
    expect(await recentSpaceKeys(db)).toEqual(['1:10']);
  } finally { await db.close(); }
});

it('imports the old untimed device list once without replacing newer visits from another device', async () => {
  const db = await freshDb();
  try {
    await db.run("insert into spaces (tenant_id, id, name, visibility) values (1, 10, 'Old', 'team')");
    await db.run('insert into marks (name, at) values (?, ?)', ['space-visits', JSON.stringify(['1:10', '9:99'])]);
    const page: Applicable = { cursor: 'new', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
      tombstones: { space: [], section: [], task: [] }, spaceVisits: { '1:11': 3000 } };
    await applyPull(db, 1, page);
    expect(await recentSpaceKeys(db)).toEqual(['1:11', '1:10']);
    expect(await db.all('select args from queue')).toEqual([{ args: JSON.stringify({ space_id: 10, at: 0 }) }]);
    await applyPull(db, 1, page);
    expect(await db.all('select args from queue')).toHaveLength(1);
  } finally { await db.close(); }
});
