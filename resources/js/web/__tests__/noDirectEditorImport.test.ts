/**
 * Collaborative-editing plan §4.2 / P2 acceptance: no web module outside `rich/`,
 * `proseEditor/` and the dispatcher loads the old editor or its mount directly
 * (a value `import`, static or dynamic, of `rich/editor` or `rich/host`). They go
 * through `editorBox.ts`, or the prose engine would drag the old roster in.
 * `import type` is free. (The desktop's own hosts are P3's, outside this glob.)
 */
import { expect, it } from 'vitest';

import { withoutComments } from './sourceText';

const sources = import.meta.glob(['../**/*.ts', '../**/*.tsx', '!../**/__tests__/**', '!../rich/**', '!../proseEditor/**', '!../editorBox.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const DIRECT = /(?:^|[^\w])(?:import\s*\(|import\s+(?!type\b)[^;]*?from\s*|export\s+[^;]*?from\s*)['"][^'"]*\/rich\/(?:editor|host)['"]/m;

it('no web module imports rich/editor or rich/host as a value', () => {
  expect(Object.keys(sources).length).toBeGreaterThan(100);

  const offenders = Object.entries(sources).filter(([, source]) => DIRECT.test(withoutComments(source))).map(([path]) => path);

  expect(offenders).toEqual([]);
});

it('the guard sees a direct import (not vacuous)', () => {
  expect(DIRECT.test("await import('../rich/editor');")).toBe(true);
  expect(DIRECT.test("import { x } from './rich/host';")).toBe(true);
  expect(DIRECT.test("import type { X } from './rich/host';")).toBe(false);
});
