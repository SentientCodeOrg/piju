import { describe, expect, it } from 'vitest';

import cases from '../fixtures/export.json';
import { exportFileName, exportMarkdown } from '../exportMarkdown';

describe('exportMarkdown', () => {
  it.each(cases as Array<{ name: string; title: string; body: string; names: Record<string, string>; unknown: string; origin: string; expected: string }>)(
    '$name — the same answer as DataExport::noteMarkdown()',
    ({ title, body, names, unknown, origin, expected }) => {
      expect(exportMarkdown(title, body, { name: id => names[String(id)] ?? null, unknown, origin })).toBe(expected);
    },
  );

  it('names a file as DataExport::fileNameOf() does', () => {
    expect(exportFileName('a/\\:*?"<>|\u0001 b', 'note-1')).toBe('a b');
    expect(exportFileName('/:?', 'note-7')).toBe('note-7');
  });
});
