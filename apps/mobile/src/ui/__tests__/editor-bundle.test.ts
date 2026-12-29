import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { EDITOR_HTML, EDITOR_INPUTS, EDITOR_INPUTS_HASH } from '../editor/generated';

// ⚠️ HASHED EXACTLY AS `apps/mobile/editor/pack.mjs` HASHES: a changed input
// of the committed web-view page is a stale bundle on every phone.
it('the committed editor page was built from the sources as they are now', () => {
  const root = fileURLToPath(new URL('../../../../../', import.meta.url));
  const hash = createHash('sha256');

  for (const path of EDITOR_INPUTS) hash.update(`${path}\0`).update(readFileSync(`${root}${path}`)).update('\0');

  expect(EDITOR_INPUTS).toContain('resources/js/web/rich/text.ts');
  // Not module ids, so Rollup never names them: the inlined font and the tokens' generator.
  expect(EDITOR_INPUTS).toEqual(expect.arrayContaining(['apps/mobile/editor/fa-solid.woff2', 'app/Support/Theme.php', 'app/Console/Commands/GenerateThemeTokens.php']));
  expect(hash.digest('hex'), 'the editor page is stale: run npm run mobile:editor').toBe(EDITOR_INPUTS_HASH);
});

// ⚠️ THE ARTIFACT THAT SHIPS, not its sources: one wrong byte here (a hand
// edit, an escaping change in `pack.mjs`) is a blank box on every phone with
// every other suite green.
it('the page runs exactly one script, the one its CSP hashes, and loads nothing', () => {
  const scripts = EDITOR_HTML.match(/<script/g) ?? [];
  const body = /<script>([\s\S]*?)<\/script>/.exec(EDITOR_HTML)![1];
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(EDITOR_HTML)![1];

  expect(scripts).toHaveLength(1);
  expect(csp).toContain(`script-src 'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
  for (const rule of ["default-src 'none'", "connect-src 'none'", "frame-src 'none'", "form-action 'none'", "base-uri 'none'"]) {
    expect(csp).toContain(rule);
  }
});

// ⚠️ HERMES STORES A STRING WITH ONE NON-ASCII CHARACTER AS UTF-16: twice the bytes in every bundle.
it('the page is ASCII, and small: one subset of one icon face', () => {
  expect(/[^\x00-\x7f]/.test(EDITOR_HTML)).toBe(false);
  expect(EDITOR_HTML.match(/font\/woff2/g)).toHaveLength(1);
  expect(EDITOR_HTML.length).toBeLessThan(300_000);
});

it('the built page evaluates, says ready, and seeds: text at the phone\'s read size, no frame from stored HTML', async () => {
  // jsdom ships no types, and this app program carries none for it.
  const jsdom: string = 'jsdom';
  const { JSDOM } = await import(jsdom) as { JSDOM: new (html: string, options: object) => { window: Window } };
  const sent: Array<{ type: string; [key: string]: unknown }> = [];
  const dom = new JSDOM(EDITOR_HTML, {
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
  const input = window.document.querySelector('[data-rich-input]')!;
  expect(input.querySelector('strong')?.textContent).toBe('hi');
  expect(window.getComputedStyle(input).fontSize).toBe('15px');
  window.close();
});
