/**
 * Which note a `[[Title]]` on a board opens — `App\Services\NoteWikiLinks`,
 * over the synced notes, for `prose/html.ts`'s `wiki` port.
 *
 * ⚠️ POSITIVE IDS ONLY. A negative id is a note this device made and the
 * server has not answered yet; a link to it would be written into prose as
 * `/notes/-3/open` and outlive the create that renumbers it.
 *
 * ⚠️ THE FIRST WRITER OF A DUPLICATED TITLE WINS, as on the server (its board
 * read is ordered by id).
 *
 * ⚠️ `exclude` IS THE OPEN NOTE, as `NoteWikiLinks`' own: a note's
 * `[[Own title]]` never links itself; it opens the next namesake, or is unwritten.
 */

import type { Db } from '../store/db';

/**
 * `NoteWikiLinks::fold()`: whitespace collapsed, trimmed, lower-cased. PCRE's
 * `\s` under `/u` is its own set — U+0085 and U+180E in, U+FEFF out — so it is
 * spelled out rather than borrowed from JavaScript's.
 */
export function foldTitle(title: string): string {
  return title.replace(/[\t\n\v\f\r \u0085\u00A0\u1680\u180E\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+/g, ' ').replace(/^[ \0]+|[ \0]+$/g, '').toLowerCase();
}

/** The shaping half: rows in id order to folded title → note id. */
export function wikiMap(rows: Array<{ id: number; title: string }>, exclude?: number): Map<string, number> {
  const map = new Map<string, number>();

  for (const row of rows) {
    const key = foldTitle(row.title);

    if (Number(row.id) > 0 && Number(row.id) !== exclude && key !== '' && !map.has(key)) {
      map.set(key, Number(row.id));
    }
  }

  return map;
}

export async function wikiTargets(db: Db, tenantId: number, spaceId: number, exclude?: number): Promise<Map<string, number>> {
  return wikiMap(await db.all<{ id: number; title: string }>(
    'select id, title from notes where tenant_id = ? and space_id = ? and id > 0 order by id',
    [tenantId, spaceId]
  ), exclude);
}
