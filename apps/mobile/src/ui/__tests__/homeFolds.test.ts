import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { freshDb } from '@piju/core/store/node';
import { forgetHomeFolds, heldHomeFolds, heldHomeLatestTab, readHomeFolds, readHomeLatestTab, writeHomeFold, writeHomeLatestTab } from '../homeFolds';

let db: Db;

beforeEach(async () => { db = await freshDb(); });
afterEach(async () => { forgetHomeFolds(); await db.close(); });

// ── the late bar and Coming up's rows: shut until the reader opens them (Q3, Q16) ──

it('holds nothing for the late bar and Coming up until a reader opens them, so `=== true` reads them shut', async () => {
  expect((await readHomeFolds(db)).late).toBeUndefined();

  await writeHomeFold(db, 'late', true);
  expect(heldHomeFolds()?.late).toBe(true);
  forgetHomeFolds();
  expect(await readHomeFolds(db)).toEqual({ late: true });

  await writeHomeFold(db, 'late', false);
  expect(heldHomeFolds()?.late).toBe(false);
});

// ── "Latest tasks"' own tab — a mark, not a fold ──────

it('answers null for a device that has never chosen a "Latest tasks" tab', async () => {
  expect(heldHomeLatestTab()).toBeNull();
  expect(await readHomeLatestTab(db)).toBeNull();
});

it('remembers a chosen "Latest tasks" tab across a fresh read of the same process', async () => {
  await writeHomeLatestTab(db, 'added');

  expect(heldHomeLatestTab()).toBe('added');
  expect(await readHomeLatestTab(db)).toBe('added');
});

it('is the first read that wins for the "Latest tasks" tab too', async () => {
  await writeHomeLatestTab(db, 'assigned');
  await db.run("update marks set at = 'added' where name = 'home_latest_tab'");

  expect(await readHomeLatestTab(db)).toBe('assigned');
});

it('forgets the held "Latest tasks" tab between one mount and the next', async () => {
  await writeHomeLatestTab(db, 'added');
  forgetHomeFolds();

  expect(heldHomeLatestTab()).toBeNull();
  expect(await readHomeLatestTab(db)).toBe('added');
});
