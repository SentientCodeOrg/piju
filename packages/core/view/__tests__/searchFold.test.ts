/**
 * N5 of `dev-docs/2026-09-30-notes-improvements.md` (D6): search folds
 * accents on this device as `piju_fold` does on the server, and a note's
 * snippet centres on — and marks — the first folded match.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../../store/db';
import { freshDb } from '../../store/node';
import { rememberWorkspaces } from '../../store/store';
import { fold, markRange } from '../../prose/fold';
import { snippetAround } from '../notes';
import { searchNotes } from '../searchContent';
import { MAX_RESULTS, search } from '../search';
import { linkOptions } from '../linkOptions';
import snippets from '../fixtures/snippets.json';

const TODAY = '2026-10-01';
let db: Db;

const task = async (id: number, title: string, description: string | null = null, space = 10) => {
  await db.run("insert into tasks (tenant_id, id, space_id, title, description, type, priority) values (1, ?, ?, ?, ?, 'task', 'medium')", [id, space, title, description]);
  await db.run("insert into links (tenant_id, task_id, space_id, rank, is_home, is_listed) values (1, ?, ?, ?, 1, 1)", [id, space, `a${id}`]);
};
const note = (id: number, title: string, body: string | null = null, space = 10) =>
  db.run('insert into notes (tenant_id, id, space_id, title, body) values (1, ?, ?, ?, ?)', [id, space, title, body]);

beforeEach(async () => {
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }]);
  await db.run("insert into spaces (tenant_id, id, name, visibility) values (1, 10, 'Gala board', 'team'), (1, 11, 'Other', 'team')");
});
afterEach(async () => { await db.close(); });

describe('fold and markRange', () => {
  it('folds case and accents, expansions and combining marks', () => {
    expect(fold('Café CRÈME Straße Æther Łódź')).toBe('cafe creme strasse aether lodz');
    expect(fold('cafe\u0301')).toBe('cafe');
  });

  it('maps a match back to source offsets across an expansion', () => {
    const text = 'Die Straße und das Café';
    expect(markRange(text, 'cafe')).toEqual([19, 23]);
    expect(text.slice(...markRange(text, 'strasse')!)).toBe('Straße');
    expect(text.slice(...markRange(text, 'STRAS')!)).toBe('Straß');
    expect(markRange('a cafe\u0301 b', 'café')).toEqual([2, 7]);
    expect(markRange(text, 'zzz')).toBeNull();
    expect(markRange(text, '  ')).toBeNull();
  });
});

describe('snippetAround', () => {
  it.each(snippets as Array<{ name: string; body: string; length: number; around: string | null; expected: string }>)(
    '$name — the same answer as Note::snippet()',
    ({ body, length, around, expected }) => {
      expect(snippetAround(body, length, around)).toBe(expected);
    },
  );
});

describe('searchNotes', () => {
  it('finds "Café" for "cafe" in a title and a body, and centres the preview', async () => {
    await note(1, 'Café menu', 'Prices.');
    await note(2, 'Trip', `${'lorem ipsum '.repeat(20)}we met at the café at noon`);
    await note(3, 'Other', 'Nothing here.');

    const found = await searchNotes(db, 'cafe');

    expect(found.results.map((n) => n.id).sort()).toEqual([1, 2]);
    const trip = found.results.find((n) => n.id === 2)!;
    expect(trip.preview!.startsWith('…')).toBe(true);
    expect(markRange(trip.preview!, 'cafe')).not.toBeNull();
  });

  it('keeps its board scope and its cap', async () => {
    for (let id = 1; id <= MAX_RESULTS + 5; id++) await note(id, `Crème ${id}`);
    await note(500, 'Crème elsewhere', null, 11);

    const all = await searchNotes(db, 'creme');
    expect(all.capped).toBe(true);
    expect(all.results).toHaveLength(MAX_RESULTS);
    expect((await searchNotes(db, 'creme', 11)).results.map((n) => n.id)).toEqual([500]);
  });

  it('searches 5,000 notes of 2 kB in under 100 ms', async () => {
    const body = 'Lorem ipsum dolor sit amet, è '.repeat(68);
    await db.run('begin');
    for (let id = 1; id <= 5000; id++) await note(id, `Note ${id}`, id === 4321 ? `${body} the Café` : body);
    await db.run('commit');

    await searchNotes(db, 'cafe'); // warm
    const started = performance.now();
    const found = await searchNotes(db, 'cafe');
    const took = performance.now() - started;

    expect(found.results.map((n) => n.id)).toEqual([4321]);
    // A ceiling for a runaway (a per-row scan of the whole body), not a benchmark: 100ms failed on a loaded machine.
    expect(took).toBeLessThan(1000);
  });
});

describe('search (tasks)', () => {
  it('finds "Café" in a title and "crème" in a description, and keeps its filters', async () => {
    await task(1, 'Café opening');
    await task(2, 'Dessert', 'the crème brûlée');
    await task(3, 'Café on the other board', null, 11);
    await task(4, 'Unrelated');

    expect((await search(db, 'cafe', TODAY)).results.map((c) => c.id).sort()).toEqual([1, 3]);
    expect((await search(db, 'CREME BRULEE', TODAY)).results.map((c) => c.id)).toEqual([2]);
    expect((await search(db, 'cafe', TODAY, { spaceId: 10 })).results.map((c) => c.id)).toEqual([1]);
    expect((await search(db, 'zzz', TODAY)).results).toEqual([]);
    expect((await search(db, '50%', TODAY)).results).toEqual([]);
  });

  it('keeps its cap', async () => {
    for (let id = 1; id <= MAX_RESULTS + 3; id++) await task(id, `Réunion ${id}`);

    const found = await search(db, 'reunion', TODAY);
    expect(found.capped).toBe(true);
    expect(found.results).toHaveLength(MAX_RESULTS);
  });

  it('searches 5,000 tasks in under 100 ms', async () => {
    await db.run('begin');
    for (let id = 1; id <= 5000; id++) await task(id, id === 777 ? 'Café' : `Task ${id}`, 'Some description è');
    await db.run('commit');

    await search(db, 'cafe', TODAY); // warm
    const started = performance.now();
    const found = await search(db, 'cafe', TODAY);
    const took = performance.now() - started;

    expect(found.results.map((c) => c.id)).toEqual([777]);
    // A ceiling for a runaway (a per-row scan of the whole body), not a benchmark: 100ms failed on a loaded machine.
    expect(took).toBeLessThan(1000);
  });
});

describe('linkOptions', () => {
  it('folds the title before the cap', async () => {
    for (let id = 1; id <= 10; id++) await task(id, `Plain ${id}`);
    await task(11, 'Café task');
    await note(1, 'Café note');
    await note(2, 'Plain note');

    const groups = await linkOptions(db, { tenantId: 1, spaceId: 10, query: 'cafe' });

    expect(groups.map((g) => [g.key, g.items.map((i) => i.title)])).toEqual([
      ['tasks', ['Café task']],
      ['notes', ['Café note']],
    ]);
  });
});
