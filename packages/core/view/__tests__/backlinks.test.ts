import { afterEach, beforeEach, expect, it } from 'vitest';

import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { backlinks } from '../backlinks';

let db: Db;

const note = (id: number, spaceId: number, title: string, body: string, tenant = 1) =>
  db.run('insert into notes (tenant_id, id, space_id, title, body) values (?, ?, ?, ?, ?)', [tenant, id, spaceId, title, body]);

const task = (id: number, spaceId: number, title: string, description: string) =>
  db.run(
    "insert into tasks (tenant_id, id, space_id, title, description, type, priority, client_token) values (1, ?, ?, ?, ?, 'task', 'normal', ?)",
    [id, spaceId, title, description, `tok-${id}`]
  );

beforeEach(async () => {
  db = await freshDb();
  await note(12, 10, 'Rota', 'The rota.');
});

afterEach(async () => {
  await db.close();
});

it('lists notes then tasks, each by title, from an href anywhere and a [[Title]] on the board', async () => {
  await note(20, 10, 'Zeta', 'see [[  ROTA ]]');
  await note(21, 99, 'Alpha', 'see [it]( /notes/12/open )');
  await note(22, 99, 'Other board', 'see [[Rota]]');
  await note(23, 10, 'Unrelated', 'see [x](/notes/120/open) and [[Nope]]');
  await note(-4, 10, 'Unsent', 'see [[Rota]]');
  await task(5, 10, 'Book staff', 'per [[rota]]');
  await task(6, 99, 'Away', 'per [[Rota]] and [y](/items/12/open)');

  expect((await backlinks(db, 1, 12)).map((one) => [one.kind, one.title, one.url, one.spaceId])).toEqual([
    ['note', 'Alpha', '/notes/21/open', 99],
    ['note', 'Zeta', '/notes/20/open', 10],
    ['task', 'Book staff', '/items/5/open', 10],
  ]);
});

it('resolves a [[Title]] to the oldest namesake, never the body\'s own note', async () => {
  // 12 is the oldest "Rota": 30's own [[Rota]] is 12's backlink, and 12's
  // [[Rota]] resolves past itself to 30.
  await note(30, 10, 'Rota', 'see [[Rota]]');
  await db.run("update notes set body = 'see [[Rota]]' where id = 12");

  expect((await backlinks(db, 1, 12)).map((one) => one.id)).toEqual([30]);
  expect((await backlinks(db, 1, 30)).map((one) => one.id)).toEqual([12]);
});

it('answers nothing for a note it does not hold', async () => {
  expect(await backlinks(db, 1, 404)).toEqual([]);
});
