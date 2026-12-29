/**
 * Collaborative-editing plan §4.2 / P3 acceptance: no desktop module loads the
 * old editor or its mount directly (a value `import`, static or dynamic, of
 * `rich/editor` or `rich/host`). They go through the web's `editorBox.ts`, or
 * the prose engine would drag the old roster in. `import type` is free. The web's
 * own twin is `resources/js/web/__tests__/noDirectEditorImport.test.ts`.
 */
import { expect, it } from 'vitest';
import { withoutComments } from '../../../../resources/js/web/__tests__/sourceText';

const sources = import.meta.glob(['../**/*.ts', '../**/*.tsx', '!../**/__tests__/**', '!../**/*.test.ts', '!../**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const DIRECT = /(?:^|[^\w])(?:import\s*\(|import\s+(?!type\b)[^;]*?from\s*|export\s+[^;]*?from\s*)['"][^'"]*\/rich\/(?:editor|host)['"]/m;

it('no desktop module imports rich/editor or rich/host as a value', () => {
  expect(Object.keys(sources).length).toBeGreaterThan(100);

  const offenders = Object.entries(sources).filter(([, source]) => DIRECT.test(withoutComments(source))).map(([path]) => path);

  expect(offenders).toEqual([]);
});

it('the guard sees a direct import (not vacuous)', () => {
  expect(DIRECT.test("await import('../../../../resources/js/web/rich/editor');")).toBe(true);
  expect(DIRECT.test("import { mountRichBox } from '../web/rich/host';")).toBe(true);
  expect(DIRECT.test("import type { LinkGroup } from '../web/rich/host';")).toBe(false);
});
