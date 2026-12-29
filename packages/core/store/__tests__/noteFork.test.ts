import { describe, expect, it } from 'vitest';
import type { BatchOutcome } from '../../wire/results';
import type { SyncPage } from '../../wire/types';
import { fixedRandom, recorded } from '../../wire/__tests__/fixtures';
import { onNoteAdopted } from '../apply';
import { append, claim, entries, settle } from '../queue';
import { applyPull } from '../store';
import { editNote } from '../../actions/write';
import { freshDb } from '../node';
import { writeFreshNote } from '../freshNote';

/** N2 (D3): a based `note.update`, the batch cut after it, and a fork settling locally. */
const first = recorded.syncFirst.body as SyncPage;
const server = {
  id: 700, space_id: first.spaces[0].id, folder_id: null, title: 'Running order',
  body: 'Doors at seven.', rank: 'a', pinned_at: null, updated_at: null,
};
const forked = { note_id: 900, title: "Running order (Ann's version)", folder_id: null };
const theirs = { title: 'Running order', body: 'Doors at eight.' };

const outcome = (over: Partial<BatchOutcome>): BatchOutcome => ({
  verdict: 'applied', results: [], minted: new Map(), replayed: false, ...over,
});

async function seeded() {
  const db = await freshDb();

  await applyPull(db, 1, { ...first, notes: [server] });

  return db;
}

const forkedAnswer = (seq: number, their: typeof theirs | null = theirs) => outcome({
  results: [{ id: `c${seq}`, type: 'note.update', status: 'ok', data: { note_id: 700, forked, theirs: their } }],
});

describe('a based note edit', () => {
  it('sends base only when from is given', async () => {
    const db = await seeded();

    await editNote(db, 1, 700, { body: 'A' });
    await editNote(db, 1, 700, { title: 'T', body: 'B' }, undefined, { body: 'Doors at seven.' });

    expect((await entries(db, 1)).map((entry) => entry.args)).toEqual([
      { note_id: 700, body: 'A' },
      { note_id: 700, title: 'T', body: 'B', base: { body: 'Doors at seven.' } },
    ]);
  });

  it('a live room\'s kept text rides as fork: true and never folds into another save (collab plan §4.5)', async () => {
    const db = await seeded();

    await editNote(db, 1, 700, { body: 'A' }, undefined, { body: 'Doors at seven.' }, true);
    await editNote(db, 1, 700, { body: 'AB' }, undefined, { body: 'A' });

    expect((await entries(db, 1)).map((entry) => entry.args)).toEqual([
      { note_id: 700, body: 'A', base: { body: 'Doors at seven.' }, fork: true },
      { note_id: 700, body: 'AB', base: { body: 'A' } },
    ]);
  });

  it('a room\'s store written as fresh text keeps the row\'s own updated_by; a presence answer writes its own', async () => {
    const db = await seeded();

    await db.run('update notes set updated_by = 5, updated_at = ? where id = 700', ['2026-10-01T00:00:00Z']);
    expect(await writeFreshNote(db, { tenantId: 1, id: 700, title: 'Running order', body: 'Stored by the room.', updatedAt: '2026-10-02T00:00:00Z' })).toBe(true);
    expect(await db.get('select body, updated_by from notes where id = 700')).toEqual({ body: 'Stored by the room.', updated_by: 5 });
    expect(await writeFreshNote(db, { tenantId: 1, id: 700, title: 'Running order', body: 'Theirs.', updatedAt: '2026-10-03T00:00:00Z', updatedBy: null })).toBe(true);
    expect(await db.get('select body, updated_by from notes where id = 700')).toEqual({ body: 'Theirs.', updated_by: null });
  });

  it('folds two based autosaves and keeps the earlier base', async () => {
    const db = await seeded();

    await editNote(db, 1, 700, { body: 'A' }, undefined, { body: 'Doors at seven.' });
    await editNote(db, 1, 700, { body: 'AB' }, undefined, { body: 'A' });

    expect((await entries(db, 1)).map((entry) => entry.args)).toEqual([
      { note_id: 700, body: 'AB', base: { body: 'Doors at seven.' } },
    ]);
  });

  it('claims a based edit and a rename of the same note as two batches; the rename lands on the copy', async () => {
    const db = await seeded();
    const edit = await editNote(db, 1, 700, { body: 'Mine.' }, undefined, { body: 'Doors at seven.' });

    await editNote(db, 1, 700, { title: 'Renamed' });
    await append(db, { tenantId: 1, type: 'note.update', args: { note_id: 701, body: 'Other note' } });

    const one = (await claim(db, { tenantId: 1, random: fixedRandom }))!;

    expect(one.entries.map((entry) => entry.seq)).toEqual([edit.seq]);

    await settle(db, one, forkedAnswer(edit.seq));

    const two = (await claim(db, { tenantId: 1, random: fixedRandom }))!;

    expect(two.entries.map((entry) => entry.args.note_id)).toEqual([900, 701]);
  });

  it('lands the copy, writes theirs into the original, and tells the hosts', async () => {
    const db = await seeded();
    const heard: number[][] = [];
    const off = onNoteAdopted((tenant, from, to) => heard.push([tenant, from, to]));
    const edit = await editNote(db, 1, 700, { body: 'Mine.' }, undefined, { body: 'Doors at seven.' });

    const claimed = (await claim(db, { tenantId: 1, random: fixedRandom }))!;

    await settle(db, claimed, forkedAnswer(edit.seq));
    // Idempotent: a second settle of the same answer changes nothing.
    await settle(db, claimed, forkedAnswer(edit.seq));
    off();

    expect(await db.all('select id, title, body, folder_id from notes order by id')).toEqual([
      { id: 700, title: 'Running order', body: 'Doors at eight.', folder_id: null },
      { id: 900, title: "Running order (Ann's version)", body: 'Mine.', folder_id: null },
    ]);
    expect(heard[0]).toEqual([1, 700, 900]);
  });

  it('drops the original when theirs is null (it is in the bin)', async () => {
    const db = await seeded();
    const edit = await editNote(db, 1, 700, { body: 'Mine.' }, undefined, { body: 'Doors at seven.' });

    await settle(db, (await claim(db, { tenantId: 1, random: fixedRandom }))!, forkedAnswer(edit.seq, null));

    expect(await db.all('select id, body from notes')).toEqual([{ id: 900, body: 'Mine.' }]);
  });

  it('makes no duplicate when a pull brought the copy first', async () => {
    const db = await seeded();
    const edit = await editNote(db, 1, 700, { body: 'Mine.' }, undefined, { body: 'Doors at seven.' });
    const claimed = (await claim(db, { tenantId: 1, random: fixedRandom }))!;

    await applyPull(db, 1, { ...first, reset: false, notes: [{ ...server, id: 900, title: forked.title, body: 'Mine, as pulled.', rank: 'z' }] });
    await settle(db, claimed, forkedAnswer(edit.seq));

    expect(await db.all('select id, body, rank from notes order by id')).toEqual([
      { id: 700, body: 'Doors at eight.', rank: 'a' },
      { id: 900, body: 'Mine, as pulled.', rank: 'z' },
    ]);
  });

  it('a create the server answered existing carries its body as a based update when nothing is queued behind it', async () => {
    const db = await seeded();
    const made = await append(db, { tenantId: 1, type: 'note.create', args: { space_id: server.space_id, title: 'Day', body: 'Mine.', journal_day: '2026-10-29' } });
    const answer = (existing: boolean) => outcome({
      results: [{ id: `c${made.seq}`, type: 'note.create', status: 'ok', data: { note_id: 700, existing } }],
    });

    await settle(db, (await claim(db, { tenantId: 1, random: fixedRandom }))!, answer(true));

    expect((await entries(db, 1)).map((entry) => [entry.type, entry.args])).toEqual([
      ['note.update', { note_id: 700, body: 'Mine.', base: { body: 'Mine.' } }],
    ]);

    // The server's note says something else: that update forks, and the body lands on the copy.
    const sent = (await claim(db, { tenantId: 1, random: fixedRandom }))!;

    await settle(db, sent, outcome({
      results: [{ id: `c${sent.entries[0].seq}`, type: 'note.update', status: 'ok', data: { note_id: 700, forked, theirs: { title: 'Day', body: 'Theirs.' } } }],
    }));
    expect(await db.all('select id, body from notes order by id')).toEqual([
      { id: 700, body: 'Theirs.' },
      { id: 900, body: 'Mine.' },
    ]);
  });

  it('and carries nothing when an update is already queued behind it, or the server made the note new', async () => {
    const db = await seeded();
    const edited = await append(db, { tenantId: 1, type: 'note.create', args: { space_id: server.space_id, title: 'Day', body: 'Mine.' } });

    await editNote(db, 1, -edited.seq, { body: 'Mine, more.' }, undefined, { body: 'Mine.' });
    await settle(db, (await claim(db, { tenantId: 1, random: fixedRandom }))!, outcome({
      results: [{ id: `c${edited.seq}`, type: 'note.create', status: 'ok', data: { note_id: 700, existing: true } }],
    }));
    expect((await entries(db, 1)).map((entry) => entry.args)).toEqual([{ note_id: 700, body: 'Mine, more.', base: { body: 'Mine.' } }]);

    const fresh = await seeded();
    const made = await append(fresh, { tenantId: 1, type: 'note.create', args: { space_id: server.space_id, title: 'Day', body: 'Mine.' } });

    await settle(fresh, (await claim(fresh, { tenantId: 1, random: fixedRandom }))!, outcome({
      results: [{ id: `c${made.seq}`, type: 'note.create', status: 'ok', data: { note_id: 701, existing: false } }],
    }));
    expect(await entries(fresh, 1)).toEqual([]);
  });

  it('still adopts a note made offline, base intact, before the based edit is sent', async () => {
    const db = await seeded();
    const made = await append(db, { tenantId: 1, type: 'note.create', args: { space_id: server.space_id, title: 'Bar rota' } });

    await editNote(db, 1, -made.seq, { body: 'Mine.' }, undefined, { body: '' });

    const one = (await claim(db, { tenantId: 1, random: fixedRandom }))!;

    expect(one.entries.map((entry) => entry.type)).toEqual(['note.create']);
    await settle(db, one, outcome({
      results: [{ id: `c${made.seq}`, type: 'note.create', status: 'ok', data: { note_id: 412 } }],
    }));

    expect((await entries(db, 1)).map((entry) => entry.args)).toEqual([
      { note_id: 412, body: 'Mine.', base: { body: '' } },
    ]);
  });
});
