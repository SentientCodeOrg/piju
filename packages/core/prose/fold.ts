/**
 * Accent- and case-folding, the twin of Postgres's `piju_fold()` and PHP's
 * `App\Support\Fold` (dev-docs/2026-09-30-notes-improvements.md D6).
 *
 * ⚠️ ONE TABLE FOR ALL THREE: `fold.json`, Postgres's own `lower(unaccent(c))`
 * over U+00C0–U+024F and the combining marks, checked against Postgres by
 * `SearchFoldsAccentsTest`. A plain table lookup — no `String.normalize()`,
 * which Hermes may lack — so the phone needs nothing extra. Where this and
 * Postgres ever disagree, a mark is lost, never misplaced.
 */
import table from './fold.json';

const TABLE: Record<string, string> = table;
const FOLDABLE = /[\u00C0-\u024F\u0300-\u036F]/g;

/** Folded text, for comparing — `fold(haystack).includes(fold(needle))`. */
export function fold(text: string): string {
  return text.replace(FOLDABLE, (c) => TABLE[c] ?? c).toLowerCase();
}

/**
 * The first folded occurrence of `query` in `text`, as UTF-16 offsets into
 * `text` — `[start, end)` — or null.
 */
export function markRange(text: string, query: string): [number, number] | null {
  const needle = fold(query.trim());

  if (needle === '' || text === '') {
    return null;
  }

  let folded = '';
  const from: number[] = [];
  const to: number[] = [];
  let at = 0;

  for (const char of text) {
    const out = TABLE[char] ?? char.toLowerCase();
    folded += out;

    // A mark that folds to nothing stays with the letter before it.
    if (out === '' && to.length > 0) {
      to[to.length - 1] = at + char.length;
    }

    for (let k = 0; k < out.length; k++) {
      from.push(at);
      to.push(at + char.length);
    }

    at += char.length;
  }

  const found = folded.indexOf(needle);

  return found < 0 ? null : [from[found], to[found + needle.length - 1]];
}
