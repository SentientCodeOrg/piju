import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { PROSE_HTML, PROSE_INPUTS, PROSE_INPUTS_HASH, PROSE_PACKAGES } from '../editor/generated-prose';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));

// ⚠️ HASHED EXACTLY AS `apps/mobile/editor/pack.mjs` HASHES THE PROSE PAGE: the files, then each bundled package as
// `dir@version`. The old page's `editor-bundle.test.ts` hashes the files alone; this page also bundles yjs,
// y-prosemirror, ProseMirror and Hocuspocus, and a root `npm update` would move Node and the web and leave it stale.
it('the committed prose page was built from the sources and the packages as they are now', () => {
  const hash = createHash('sha256');

  for (const path of PROSE_INPUTS) hash.update(`${path}\0`).update(readFileSync(`${root}${path}`)).update('\0');
  for (const one of PROSE_PACKAGES) hash.update(`${one}\0`);

  expect(PROSE_INPUTS).toContain('resources/js/web/proseEditor/collab.ts');
  expect(hash.digest('hex'), 'the prose page is stale: run npm run mobile:editor').toBe(PROSE_INPUTS_HASH);
});

it('every bundled package is still the version the page was built with', () => {
  expect(PROSE_PACKAGES).toEqual(expect.arrayContaining([expect.stringMatching(/^node_modules\/yjs@/), expect.stringMatching(/^node_modules\/@hocuspocus\/provider@/)]));

  for (const one of PROSE_PACKAGES) {
    const at = one.lastIndexOf('@');
    const installed = JSON.parse(readFileSync(`${root}${one.slice(0, at)}/package.json`, 'utf8')).version;

    expect(installed, `${one.slice(0, at)} changed: run npm run mobile:editor`).toBe(one.slice(at + 1));
  }
});

// ⚠️ THE CLOSURE: an IIFE build inlines a dynamic `import()`, so one path from `mount.ts` to the old editor puts
// `window.TasksRichEditor`, its click handler and its load-time sweep in the page, and `mount.ts` throws.
// `editorBox.ts` reaches it from `mount.ts`'s `editorSwitches` import, `rich/host.ts` from its uploads.
it('the prose page bundles the prose editor and its room, and nothing that loads the old editor', () => {
  for (const kept of ['resources/js/web/proseEditor/mount.ts', 'resources/js/web/proseEditor/collab.ts', 'resources/js/web/editorSwitches.ts', 'resources/js/web/rich/chrome.ts']) {
    expect(PROSE_INPUTS).toContain(kept);
  }
  for (const refused of ['resources/js/web/rich/editor.ts', 'resources/js/web/rich/host.ts', 'resources/js/web/editorBox.ts', 'apps/mobile/editor/page.ts']) {
    expect(PROSE_INPUTS, `${refused} is in the prose page`).not.toContain(refused);
  }
});

// ⚠️ THE ARTIFACT THAT SHIPS, not its sources.
it('the page runs exactly one script, the one its CSP hashes, and loads and connects to nothing', () => {
  const scripts = PROSE_HTML.match(/<script/g) ?? [];
  const body = /<script>([\s\S]*?)<\/script>/.exec(PROSE_HTML)![1];
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(PROSE_HTML)![1];

  expect(scripts).toHaveLength(1);
  expect(csp).toContain(`script-src 'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
  for (const rule of ["default-src 'none'", "connect-src 'none'", "frame-src 'none'", "form-action 'none'", "base-uri 'none'"]) {
    expect(csp).toContain(rule);
  }
});

// ⚠️ HERMES STORES A STRING WITH ONE NON-ASCII CHARACTER AS UTF-16: twice the bytes in every bundle.
// The cap is P0's measured page (533,307 chars, with ~3 KB of probes) plus 10% (plan M2).
it('the page is ASCII, and under its cap: one subset of one icon face', () => {
  expect(/[^\x00-\x7f]/.test(PROSE_HTML)).toBe(false);
  expect(PROSE_HTML.match(/font\/woff2/g)).toHaveLength(1);
  expect(PROSE_HTML.length).toBeLessThan(586_637);
});

it('the built page evaluates, says ready, and seeds: the prose editor, never the old one\'s roster', async () => {
  // jsdom ships no types, and this app program carries none for it.
  const jsdom: string = 'jsdom';
  const { JSDOM } = await import(jsdom) as { JSDOM: new (html: string, options: object) => { window: Window } };
  const sent: Array<{ type: string; [key: string]: unknown }> = [];
  const dom = new JSDOM(PROSE_HTML, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window: Window) {
      (window as unknown as { ReactNativeWebView: unknown }).ReactNativeWebView = { postMessage: (data: string) => sent.push(JSON.parse(data)) };
    },
  });
  const { window } = dom;
  const words = richEditorChrome.en;

  expect(sent[0]?.type).toBe('ready');
  (window as unknown as { __piju(message: unknown): void }).__piju({
    type: 'seed', spec: words.specs.description, labels: words.labels,
    stored: '**hi** <iframe src="https://evil.test/"></iframe>', draft: null,
    people: [], wiki: [], scheme: 'light', tokens: {}, mentionUnknown: words.mentionUnknown, links: false, uploads: false,
  });
  for (let i = 0; i < 100 && !sent.some((one) => one.type === 'seeded'); i += 1) await new Promise((resolve) => setTimeout(resolve, 10));

  expect(sent.some((one) => one.type === 'seeded')).toBe(true);
  expect(window.document.querySelectorAll('iframe')).toHaveLength(0);
  expect(window.document.querySelector('[data-rich]')?.getAttribute('data-rich-engine')).toBe('prose');
  expect(window.document.querySelector('[data-rich-input] strong')?.textContent).toBe('hi');
  window.close();
});
