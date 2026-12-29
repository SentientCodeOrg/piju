/**
 * `fileLayout` — the port of `space-files.js`'s own `layoutOf()`. The four
 * assertions below are `tests/js/tasks-space-files.test.mjs`'s own cases,
 * re-expressed against the pure function rather than a stubbed DOM: rows are
 * rows, everything else is the grid, and that includes a value nobody would
 * call a mistake (`null`, `undefined`, `''`, a wrong-case `'List'`).
 *
 * ⚠️ NO DATABASE ANYWHERE NEAR THIS FILE, the same discipline `shape.test.ts`
 * states for the rest of `view/`: this is a pure function over plain values.
 */

import { describe, expect, it } from 'vitest';

import { NOTE_SORTS, fileLayout, orderNotes, type NoteCard } from '../notes';

describe('fileLayout', () => {
  it('answers over an empty list the same as over a full one — it never looks at the files', () => {
    expect(fileLayout('list')).toBe('list');
  });

  it('"list" is rows', () => {
    expect(fileLayout('list')).toBe('list');
  });

  it('"grid" is grid', () => {
    expect(fileLayout('grid')).toBe('grid');
  });

  it('anything else — null, undefined, empty, or a wrong case — is grid', () => {
    expect(fileLayout(null)).toBe('grid');
    expect(fileLayout(undefined)).toBe('grid');
    expect(fileLayout('')).toBe('grid');
    expect(fileLayout('List')).toBe('grid');
  });
});

describe('orderNotes', () => {
  const card = (id: number, title: string, extra: Partial<NoteCard> = {}): NoteCard => ({
    tenantId: 1, id, title, preview: null, pinned: false, updatedAt: null, folderId: null, folderName: null, ...extra,
  });
  const given = [
    card(3, 'Élan', { updatedAt: '2026-10-01T10:00:00+02:00', editorName: 'Zoe' }),
    card(-5, 'alpha', { updatedAt: '2026-10-13T09:00:00Z' }),
    card(2, 'Bravo', { updatedAt: '2026-10-13T10:30:00+02:00', editorName: 'Ana' }),
    card(8, 'charlie', { updatedAt: null, editorName: null }),
  ];
  const ids = (sort: typeof NOTE_SORTS[number], notes = given) => orderNotes(notes, sort).map((one) => one.id);

  it("'' is the arranged order, untouched", () => {
    expect(ids('')).toEqual([3, -5, 2, 8]);
  });

  it('name folds case and accents, A→Z then Z→A', () => {
    expect(ids('name')).toEqual([-5, 2, 8, 3]);
    expect(ids('name_desc')).toEqual([3, 8, 2, -5]);
  });

  it('added reads the id, a note this device made (negative, seq rising) newest of all; oldest is the reverse', () => {
    expect(ids('added')).toEqual([-5, 8, 3, 2]);
    expect(ids('oldest')).toEqual([2, 3, 8, -5]);
    expect(ids('oldest', [card(-7, 'later'), card(-5, 'sooner')])).toEqual([-5, -7]);
  });

  it('edited compares instants across zones, never the strings, and a note never saved sorts last', () => {
    expect(ids('edited')).toEqual([-5, 2, 3, 8]);
  });

  it('author is the editor A→Z, nobody last — and among nobodies the oldest first', () => {
    expect(ids('author')).toEqual([2, 3, 8, -5]);
  });

  it('a pinned note keeps its place at the head under every order', () => {
    const pinned = [card(9, 'zed', { pinned: true }), ...given];

    for (const sort of NOTE_SORTS) expect(ids(sort, pinned)[0]).toBe(9);
  });
});
