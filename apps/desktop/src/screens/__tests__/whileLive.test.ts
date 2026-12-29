// @vitest-environment node
import { expect, it } from 'vitest';
import { world } from '@piju/core/view/__tests__/world';
import { windowFor } from '@piju/core/sync/sync';
import { readLocal, whileLive } from '../localProjection';

it('a read the reader has left stops querying the one connection', async () => {
  const db = await world();
  let asked = 0;
  const counted = { ...db, all: <T>(sql: string, params?: never[]) => { asked++; return db.all<T>(sql, params); }, get: <T>(sql: string, params?: never[]) => { asked++; return db.get<T>(sql, params); } };
  const today = '2026-09-05';

  await readLocal(counted, { kind: 'mine' }, today, windowFor(today));
  const whole = asked;
  asked = 0;

  let live = true;
  const read = readLocal(whileLive(counted, () => live), { kind: 'mine' }, today, windowFor(today));
  live = false;
  await expect(read).rejects.toThrow();
  expect(asked).toBeLessThan(whole / 2);

  // Live, it answers exactly what the ungated read does.
  expect(await readLocal(whileLive(counted, () => true), { kind: 'mine' }, today, windowFor(today)))
    .toEqual(await readLocal(db, { kind: 'mine' }, today, windowFor(today)));
  await db.close();
});
