/**
 * The saved views written offline (dev-docs/2026-09-24-mine-views-menu.md):
 * each verb's queue row and overlay, and a view made here followed through
 * its create — adopted, refused or condemned.
 */
import { describe, expect, it } from 'vitest';

import { createSavedView, deleteSavedView, updateSavedView } from '../../actions/write';
import { pull } from '../../wire/pull';
import type { BatchOutcome } from '../../wire/results';
import { readBatch } from '../../wire/results';
import type { SavedViewRow } from '../../wire/types';
import { fixedRandom, recorded } from '../../wire/__tests__/fixtures';
import { freshDb } from '../node';
import { buried, claim, condemn, entries, settle } from '../queue';
import { applyPull, storedSavedViews, type Applicable } from '../store';

type Db = Awaited<ReturnType<typeof freshDb>>;

const view = (id: number, over: Partial<SavedViewRow> = {}): SavedViewRow => ({
  id, space_id: 10, name: `V${id}`, view: 'list', scope: 'all', state: '', is_default: false, shared: false, ...over,
});

const space = (id: number) => ({
  id, name: `B${id}`, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private', archived_at: null, updated_at: null,
});

// Workspace 1 holds the reader's personal board (10); workspace 2 a team board (20).
const page = (tenantId: number, savedViews: SavedViewRow[]): Applicable => ({
  cursor: 'c1', reset: false, personalSpaceId: tenantId === 1 ? 10 : null, spaces: [space(tenantId === 1 ? 10 : 20)],
  sections: [], tasks: [], links: [], labels: [], tombstones: { space: [], section: [], task: [] }, savedViews,
});

async function held(one: SavedViewRow[] = [view(1), view(2, { is_default: true })], two: SavedViewRow[] = [view(3, { space_id: 20, scope: null })]) {
  const db = await freshDb();
  await applyPull(db, 1, page(1, one));
  await applyPull(db, 2, page(2, two));

  return db;
}

const mine = async (db: Db) => (await storedSavedViews(db, { mine: true })).map((one) => [one.id, one.name, one.isDefault]);
const outcome = (over: Partial<BatchOutcome>): BatchOutcome => ({ verdict: 'applied', results: [], minted: new Map(), replayed: false, ...over });
const newView = { name: 'Agenda', view: 'calendar', mode: 'day', scope: 'all', state: 'due=week' };

describe('each saved-view verb', () => {
  it('create draws a -seq row on the personal board, queued with a minted token', async () => {
    const db = await held([view(1)], []);
    const made = await createSavedView(db, newView);

    expect(await storedSavedViews(db, { mine: true })).toContainEqual(expect.objectContaining({
      tenantId: 1, id: -made.seq, spaceId: 10, view: 'calendar', mode: 'day', scope: 'all', state: 'due=week', shared: false,
    }));
    const [entry] = await entries(db, 1);
    expect(entry).toMatchObject({ type: 'view.create', args: { name: 'Agenda', view: 'calendar', mode: 'day', scope: 'all', state: 'due=week', is_default: false } });
    expect(typeof entry.args.client_token).toBe('string');
  });

  it('keeps a mode only on calendar, and a board view names its board and no scope', async () => {
    const db = await held();
    const made = await createSavedView(db, { name: 'Flat', view: 'list', mode: 'day', scope: null, state: '', spaceId: 20 });

    expect((await storedSavedViews(db, { tenantId: 2, spaceId: 20 })).find((one) => one.id === -made.seq)).toMatchObject({ mode: null, scope: null });
    expect((await entries(db, 2))[0].args).toMatchObject({ space_id: 20, view: 'list' });
    expect((await entries(db, 2))[0].args).not.toHaveProperty('mode');
    expect((await entries(db, 2))[0].args).not.toHaveProperty('scope');
  });

  it('a My Tasks default clears every My Tasks default, in every workspace, and no board one', async () => {
    const db = await held([view(1), view(2, { is_default: true })], [view(3, { space_id: 20, scope: null, is_default: true }), view(4, { space_id: 20, is_default: true })]);
    const made = await createSavedView(db, { ...newView, isDefault: true });

    expect((await mine(db)).filter((one) => one[2]).map((one) => one[0])).toEqual([-made.seq]);
    expect((await storedSavedViews(db, { tenantId: 2, spaceId: 20 }))[0]).toMatchObject({ id: 3, isDefault: true });
  });

  it('a board default clears only its own board\'s', async () => {
    const db = await held([view(2, { is_default: true })], [view(3, { space_id: 20, scope: null, is_default: true }), view(5, { space_id: 20, scope: null })]);
    await updateSavedView(db, 5, { isDefault: true });

    expect((await storedSavedViews(db, { tenantId: 2, spaceId: 20 })).map((one) => [one.id, one.isDefault])).toEqual([[3, false], [5, true]]);
    expect(await mine(db)).toEqual([[2, 'V2', true]]);
  });

  it('update lays each act it names, queued under the row\'s own workspace', async () => {
    const db = await held([view(1, { view: 'calendar', mode: 'days' } as Partial<SavedViewRow>)], [view(6, { space_id: 20 })]);

    await updateSavedView(db, 1, { name: 'Soon', view: 'calendar', state: 'due=today' });
    expect((await storedSavedViews(db, { mine: true })).find((one) => one.id === 1)).toMatchObject({ name: 'Soon', view: 'calendar', mode: 'days', state: 'due=today' });

    await updateSavedView(db, 1, { view: 'calendar', mode: 'month', state: '' });
    expect((await storedSavedViews(db, { mine: true })).find((one) => one.id === 1)).toMatchObject({ mode: 'month' });

    await updateSavedView(db, 1, { view: 'list', mode: 'day', state: '' });
    expect((await storedSavedViews(db, { mine: true })).find((one) => one.id === 1)).toMatchObject({ view: 'list', mode: null });

    await updateSavedView(db, 6, { isDefault: true });
    expect((await entries(db, 1)).map((one) => one.args)).toEqual([
      { view_id: 1, name: 'Soon', view: 'calendar', state: 'due=today' },
      { view_id: 1, view: 'calendar', state: '', mode: 'month' },
      { view_id: 1, view: 'list', state: '', mode: 'day' },
    ]);
    expect((await entries(db, 2)).map((one) => one.args)).toEqual([{ view_id: 6, is_default: true }]);
  });

  it('refuses a view without its state, or a state without its view', async () => {
    const db = await held();

    await expect(updateSavedView(db, 1, { view: 'list' })).rejects.toThrow();
    await expect(updateSavedView(db, 1, { state: '' })).rejects.toThrow();
  });

  it('delete takes the row, and a replay answered not_found is the delete holding', async () => {
    const db = await held();
    await deleteSavedView(db, 1);
    expect((await mine(db)).map((one) => one[0])).toEqual([2]);

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });
    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [{ id: claimed!.commands[0].id, type: 'view.delete', status: 'error', error: { code: 'not_found', message: 'gone', http_status: 404 } }],
    }));

    expect(await entries(db, 1)).toEqual([]);
    expect(await buried(db, 1)).toEqual([]);
  });

  it('are laid back over the pull that replaces the set', async () => {
    const db = await held();
    const made = await createSavedView(db, newView);
    await updateSavedView(db, 1, { name: 'Renamed' });

    await applyPull(db, 1, page(1, [view(1), view(2, { is_default: true })]));

    expect((await mine(db)).map((one) => [one[0], one[1]])).toEqual([[-made.seq, 'Agenda'], [1, 'Renamed'], [2, 'V2']]);
  });

  it('read as ordinary results in the recorded answer, and the recorded feed carries mode', async () => {
    expect(readBatch(recorded.commandsViewCreate).results[0]).toMatchObject({ type: 'view.create', status: 'ok', data: { view_id: expect.any(Number) } });

    const db = await freshDb();
    await applyPull(db, 1, await pull(async () => recorded.syncWithSavedViewMode, { tenantId: 1 }));
    expect(await storedSavedViews(db, { mine: true })).toContainEqual(expect.objectContaining({ name: 'My week', view: 'calendar', mode: 'week' }));
  });
});

describe('a saved view made offline', () => {
  it('holds an edit naming it until the create settles, then re-aims it at the real id', async () => {
    const db = await held();
    const made = await createSavedView(db, newView);
    await updateSavedView(db, -made.seq, { name: 'Agenda, soon' });
    await deleteSavedView(db, -made.seq);

    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });
    expect(claimed!.commands.map((command) => command.type)).toEqual(['view.create']);

    await settle(db, claimed!, outcome({ results: [{ id: claimed!.commands[0].id, type: 'view.create', status: 'ok', data: { view_id: 55 } }] }));

    expect((await entries(db, 1)).map((entry) => [entry.type, entry.args.view_id])).toEqual([['view.update', 55], ['view.delete', 55]]);
  });

  it('adopted after another workspace\'s pull already brought the real row, leaves one row, not two', async () => {
    // A stored My Tasks view in workspace 2 makes that the guess; the server puts it in 1.
    const db = await held([], [view(7, { space_id: 20 })]);
    const made = await createSavedView(db, newView);
    expect((await entries(db, 2))[0].type).toBe('view.create');
    const claimed = await claim(db, { tenantId: 2, random: fixedRandom });

    await applyPull(db, 1, page(1, [view(55, { name: 'Agenda', view: 'calendar' })]));
    await settle(db, claimed!, outcome({ results: [{ id: claimed!.commands[0].id, type: 'view.create', status: 'ok', data: { view_id: 55 } }] }));

    expect((await mine(db)).map((one) => one[0])).toEqual([55, 7]);
    expect(made.seq).toBeGreaterThan(0);
  });

  it('adopted under the wrong guess BEFORE the right workspace is pulled, is still held once', async () => {
    const db = await held([], [view(7, { space_id: 20 })]);
    await createSavedView(db, newView);
    const claimed = await claim(db, { tenantId: 2, random: fixedRandom });

    await settle(db, claimed!, outcome({ results: [{ id: claimed!.commands[0].id, type: 'view.create', status: 'ok', data: { view_id: 55 } }] }));
    await applyPull(db, 1, page(1, [view(55, { name: 'Agenda', view: 'calendar' })]));

    expect((await storedSavedViews(db, { mine: true })).map((one) => [one.id, one.tenantId])).toEqual([[55, 1], [7, 2]]);
  });

  it('refused, goes with every edit that names it', async () => {
    const db = await held();
    const made = await createSavedView(db, newView);
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });
    await updateSavedView(db, -made.seq, { isDefault: true });

    await settle(db, claimed!, outcome({
      verdict: 'refused',
      results: [{ id: claimed!.commands[0].id, type: 'view.create', status: 'error', error: { code: 'rule_violation', message: 'taken', http_status: 422 } }],
    }));

    expect((await mine(db)).map((one) => one[0])).toEqual([1, 2]);
    expect((await buried(db, 1)).map((one) => `${one.type}:${one.reason}`)).toEqual(['view.create:refused', 'view.update:orphaned']);
  });

  it('condemned with its batch, is forgotten', async () => {
    const db = await held();
    const made = await createSavedView(db, newView);
    const claimed = await claim(db, { tenantId: 1, random: fixedRandom });

    await condemn(db, claimed!, 'the envelope was malformed', 422);

    expect((await mine(db)).map((one) => one[0])).not.toContain(-made.seq);
  });
});
