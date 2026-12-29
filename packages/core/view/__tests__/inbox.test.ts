import { describe, expect, it } from 'vitest';

import { GALA, MARTA, ME, world } from './world';
import { happenings } from '../inbox';
import { INBOX_MARK, readMark, writeMark } from '../../store/store';
import type { Db } from '../../store/db';

const LOOKED = '2026-09-05T09:00:00+00:00';
const AFTER = '2026-09-05T10:00:00+00:00';
const BEFORE = '2026-09-05T08:00:00+00:00';
const SOMEONE = 'Someone';

/** Task 6 is the one the world hands to the reader. */
const MINE = 6;

async function moved(db: Db, taskId: number, at: string): Promise<void> {
  await db.run('update tasks set updated_at = ? where tenant_id = ? and id = ?', [at, GALA, taskId]);
}

async function said(db: Db, over: { id: number; taskId: number; by: number | null; at: string; body?: string }): Promise<void> {
  await db.run(
    'insert into comments (tenant_id, id, task_id, user_id, body, created_at, edited_at) values (?,?,?,?,?,?,?)',
    [GALA, over.id, over.taskId, over.by, over.body ?? 'Any word on this?', over.at, null]
  );
}

async function did(db: Db, over: { id: number; taskId: number; by: number | null; at: string; type?: string; text: string }): Promise<void> {
  await db.run(
    'insert into activity (tenant_id, id, task_id, space_id, actor_id, type, at, text) values (?,?,?,?,?,?,?,?)',
    [GALA, over.id, over.taskId, 10, over.by, over.type ?? 'rescheduled', over.at, over.text]
  );
  await db.run('insert or replace into activity_people (id, name) values (?, ?)', [MARTA, 'Marta Rossi']);
}

describe('the inbox', () => {
  /**
   * ⚠️ THE FIRST-RUN CASE, AND IT MATTERS MORE THAN IT LOOKS. Treating "never
   * opened" as the beginning of time greets somebody with every task they hold
   * and every comment ever left on one — which is the state this screen was
   * meant to rescue, in the other direction.
   */
  it('answers nothing until the screen has marked a place', async () => {
    const db = await world();

    await moved(db, MINE, AFTER);

    expect(await happenings(db, null, SOMEONE)).toEqual([]);
  });

  it('names a task of yours that moved since you looked', async () => {
    const db = await world();

    await moved(db, MINE, AFTER);

    const news = await happenings(db, LOOKED, SOMEONE);

    expect(news).toHaveLength(1);
    expect(news[0]?.kind).toBe('changed');
    expect(news[0]?.taskId).toBe(MINE);
    expect(news[0]?.taskTitle).toBe('Draft the running order');
  });

  it('keeps quiet about one that moved before you looked', async () => {
    const db = await world();

    await moved(db, MINE, BEFORE);

    expect(await happenings(db, LOOKED, SOMEONE)).toEqual([]);
  });

  /** A task somebody else holds is their news, not yours. */
  it('leaves alone work that is not yours', async () => {
    const db = await world();

    // Task 2 belongs to Marta.
    await moved(db, 2, AFTER);

    expect(await happenings(db, LOOKED, SOMEONE)).toEqual([]);
  });

  it('brings a colleague word on your work, and never your own', async () => {
    const db = await world();

    await said(db, { id: 900, taskId: MINE, by: MARTA, at: AFTER, body: 'Pushed this to Friday.' });
    await said(db, { id: 901, taskId: MINE, by: ME, at: AFTER, body: 'Noted.' });

    const news = await happenings(db, LOOKED, SOMEONE);

    expect(news).toHaveLength(1);
    expect(news[0]?.kind).toBe('comment');
    expect(news[0]?.said).toBe('Pushed this to Friday.');
  });

  it('spells a mention in a comment as the person\'s name, not the parser\'s placeholder', async () => {
    const db = await world();

    await said(db, { id: 904, taskId: MINE, by: MARTA, at: AFTER, body: 'Ciao <@' + ME + '> **can** you?' });

    expect((await happenings(db, LOOKED, SOMEONE))[0]?.said).toMatch(/^Ciao @\S.* can you\?$/);
    expect((await happenings(db, LOOKED, SOMEONE))[0]?.said).not.toContain('@person');
  });

  /**
   * ⚠️ NEWEST FIRST, AND PARSED RATHER THAN COMPARED AS TEXT. The server spells
   * an instant `+00:00` and this device spells its own `.000Z`; sorted as
   * strings those two order by spelling, which is the bug `drawer.ts` names.
   */
  it('puts the newest first whatever the spelling of the timestamp', async () => {
    const db = await world();

    await moved(db, MINE, '2026-09-05T10:00:00+00:00');
    await said(db, { id: 902, taskId: MINE, by: MARTA, at: '2026-09-05T11:00:00.000Z' });

    const news = await happenings(db, LOOKED, SOMEONE);

    expect(news.map((one) => one.kind)).toEqual(['comment', 'changed']);
  });

  /**
   * ⚠️ THE SAME WALL My tasks MEETS. `GET /api/v1/people` is swallowed by
   * `sync()`, so a device may never learn who it is — and "your work" cannot be
   * asked at all. Answering with somebody else's would be worse than silence.
   */
  it('says nothing on a device that cannot name its reader', async () => {
    const db = await world();

    await moved(db, MINE, AFTER);
    await db.run('delete from identity');

    expect(await happenings(db, LOOKED, SOMEONE)).toEqual([]);
  });

  it('remembers how far the reader has been shown', async () => {
    const db = await world();

    expect(await readMark(db, INBOX_MARK)).toBeNull();

    await writeMark(db, INBOX_MARK, LOOKED);
    await writeMark(db, INBOX_MARK, AFTER);

    expect(await readMark(db, INBOX_MARK)).toBe(AFTER);
  });

  it('says who, in which space, and carries the schedule the swipe needs', async () => {
    const db = await world();

    await said(db, { id: 903, taskId: MINE, by: MARTA, at: AFTER });

    const [one] = await happenings(db, LOOKED, SOMEONE);

    expect(one?.who).toBe('Marta Rossi');
    expect(one?.space).toBe('Gala');
    expect(one?.dueDate).toBe('2026-09-08');
  });

  it('speaks the server sentence for a change by somebody else, naming people', async () => {
    const db = await world();

    await moved(db, MINE, AFTER);
    await did(db, { id: 1, taskId: MINE, by: MARTA, at: AFTER, text: 'moved it to Friday, {p:999} agreed' });

    const [one] = await happenings(db, LOOKED, SOMEONE);

    expect(one?.what).toBe('Marta Rossi moved it to Friday, Someone agreed');
    expect(one?.who).toBe('Marta Rossi');
  });

  it('falls back to the someone word when the actor is unknown', async () => {
    const db = await world();

    await moved(db, MINE, AFTER);
    await did(db, { id: 1, taskId: MINE, by: null, at: AFTER, text: 'edited the description' });

    expect((await happenings(db, LOOKED, SOMEONE))[0]?.what).toBe('Someone edited the description');
  });

  it('drops a change that is all the reader\'s own doing', async () => {
    const db = await world();

    await moved(db, MINE, AFTER);
    await did(db, { id: 1, taskId: MINE, by: ME, at: AFTER, text: 'You renamed it' });

    expect(await happenings(db, LOOKED, SOMEONE)).toEqual([]);
  });

  it('drops a change whose only company is a comment, which the comment row already says', async () => {
    const db = await world();

    await moved(db, MINE, AFTER);
    await did(db, { id: 1, taskId: MINE, by: MARTA, at: AFTER, type: 'commented', text: '{p:502} commented' });

    expect(await happenings(db, LOOKED, SOMEONE)).toEqual([]);
  });

  it('keeps a change the feed has not yet described, and ignores activity from before the mark', async () => {
    const db = await world();

    await moved(db, MINE, AFTER);
    await did(db, { id: 1, taskId: MINE, by: ME, at: BEFORE, text: 'You made it' });

    const [one] = await happenings(db, LOOKED, SOMEONE);

    expect(one?.kind).toBe('changed');
    expect(one?.what).toBeNull();
  });

  it('measures a +00:00 server stamp against a zoned mark by time, not spelling', async () => {
    const db = await world();

    await moved(db, MINE, AFTER);
    // As text the mark ('10:00…') is ABOVE the stamp ('09:30…'); as instants the stamp is 90 minutes later.
    await did(db, { id: 1, taskId: MINE, by: MARTA, at: '2026-09-05T09:30:00+00:00', text: 'later' });

    const [one] = await happenings(db, '2026-09-05T10:00:00+02:00', SOMEONE);

    expect(one?.what).toBe('Marta Rossi later');
  });
});
