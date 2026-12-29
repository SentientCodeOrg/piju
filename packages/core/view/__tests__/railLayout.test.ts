/**
 * The sidebar layout on the device: the arranging rule, held to the same
 * vector PHP's `RailLayout::arrange()` is (`tests/fixtures/rail-layout-cases.json`,
 * `RailLayoutFixtureTest`), and the learn guard that keeps a queued change from
 * being overwritten by the older answer the server still gives.
 */

import { describe, expect, it, vi } from 'vitest';

import { freshDb } from '../../store/node';
import { append } from '../../store/queue';
import { arrangeRail, learnRailLayout, onRailLayoutLearned, railLayoutOf, rememberRailLayout, type RailLayout } from '../railLayout';
import fixture from '../../../../tests/fixtures/rail-layout-cases.json';

describe('arrangeRail agrees with RailLayout::arrange()', () => {
  it.each(fixture.map((one) => [one.name, one] as const))('%s', (_, one) => {
    expect(arrangeRail(one.saved, one.present)).toEqual({ top: one.top, more: one.more });
  });
});

const LAYOUT: RailLayout = { order: ['spaces', 'notes', 'plan', 'focus', 'habits'], more: ['focus'] };

describe('the layout the device knows', () => {
  it('is the default until it learns one, and null forgets it again', async () => {
    const db = await freshDb();

    expect(await railLayoutOf(db)).toBeNull();

    await rememberRailLayout(db, LAYOUT);
    expect(await railLayoutOf(db)).toEqual(LAYOUT);

    await rememberRailLayout(db, null);
    expect(await railLayoutOf(db)).toBeNull();
  });
});

describe('learnRailLayout', () => {
  async function queueOwnChange(db: Awaited<ReturnType<typeof freshDb>>) {
    await append(db, { tenantId: 1, type: 'profile.preferences', args: { rail_layout: LAYOUT } });
  }

  it('learns the server’s answer, including “none”', async () => {
    const db = await freshDb();

    await learnRailLayout(db, LAYOUT);
    expect(await railLayoutOf(db)).toEqual(LAYOUT);

    await learnRailLayout(db, null);
    expect(await railLayoutOf(db)).toBeNull();
  });

  it('keeps the reader’s own change while it is still queued', async () => {
    const db = await freshDb();

    await rememberRailLayout(db, LAYOUT);
    await queueOwnChange(db);
    await learnRailLayout(db, null);

    expect(await railLayoutOf(db)).toEqual(LAYOUT);
  });

  it('is not held back by a queued change to some other preference', async () => {
    const db = await freshDb();

    await append(db, { tenantId: 1, type: 'profile.preferences', args: { language: 'it' } });
    await learnRailLayout(db, LAYOUT);

    expect(await railLayoutOf(db)).toEqual(LAYOUT);
  });

  it('tells its listeners when a learn changed the layout, and only then', async () => {
    const db = await freshDb();
    const heard = vi.fn();
    const stop = onRailLayoutLearned(heard);

    await learnRailLayout(db, LAYOUT);
    await learnRailLayout(db, LAYOUT);
    await learnRailLayout(db, 'bad');
    expect(heard.mock.calls).toEqual([[db]]);

    await learnRailLayout(db, null);
    expect(heard).toHaveBeenCalledTimes(2);

    stop();
    await learnRailLayout(db, LAYOUT);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('ignores an absent key and a bad shape, which must not reset the layout', async () => {
    const db = await freshDb();

    await rememberRailLayout(db, LAYOUT);

    for (const bad of [undefined, 'spaces', 3, { order: 'spaces', more: [] }, { order: [], more: [1] }, { order: [] }]) {
      await learnRailLayout(db, bad);
      expect(await railLayoutOf(db)).toEqual(LAYOUT);
    }
  });
});
