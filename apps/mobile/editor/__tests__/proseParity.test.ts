/**
 * The two pages, one script (plan §3.1 of `dev-docs/2026-10-06-phone-live-editing-plan.md`): the built `EDITOR_HTML`
 * and the built `PROSE_HTML`, each in its own jsdom window, driven through `window.__piju` with the same seed and the
 * same caret — and the formats each lights on the native bar (`active`) compared.
 *
 * ⚠️ NOT `command`: jsdom has no `document.execCommand`, which the old editor drives for every format (it throws),
 * so a `command` cannot run on the old page here. That half of the parity was run by hand, the same script in real
 * Chrome and WebKit (Playwright), over every command and three selections: the same Markdown in the box and the same
 * formats on the bar, except `highlight` and `code` over a range, which the old page does not mirror until a key.
 */
import { describe, expect, it } from 'vitest';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { EDITOR_HTML } from '../../src/ui/editor/generated';
import { PROSE_HTML } from '../../src/ui/editor/generated-prose';

type Win = Window & typeof globalThis & { __piju(message: unknown): void };

const words = richEditorChrome.en;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const SEED = [
  '# Head',
  '**bo*ld*** ~~strike~~ ==marked== `coded` [link](https://a.test/x) plain',
  '- [ ] task item\n- bullet item\n  - nested one',
  '1. numbered item',
  '> quoted words',
  '```\nblock code\n```',
].join('\n\n');

/** The page's formats for a caret `inside` the first text holding `needle`, one character in. */
async function formatsAt(html: string, needle: string): Promise<string[]> {
  // jsdom ships no types, and this app program carries none for it.
  const jsdom: string = 'jsdom';
  const { JSDOM } = await import(jsdom) as { JSDOM: new (html: string, options: object) => { window: Win } };
  const sent: Array<{ type: string; [key: string]: unknown }> = [];
  // No `pretendToBeVisual`: a closed window's pending animation frames throw, and the page takes a timer without them.
  const { window } = new JSDOM(html, {
    runScripts: 'dangerously',
    beforeParse(win: Win) {
      (win as unknown as { ReactNativeWebView: unknown }).ReactNativeWebView = { postMessage: (data: string) => sent.push(JSON.parse(data)) };
      (win as unknown as { CSS: unknown }).CSS = { supports: () => true };
      win.Range.prototype.getClientRects ??= (() => []) as never;
      win.Range.prototype.getBoundingClientRect ??= (() => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 })) as never;
    },
  });

  window.__piju({
    type: 'seed', spec: words.specs.description, labels: words.labels, stored: SEED, draft: null, people: [], wiki: [],
    scheme: 'light', tokens: {}, mentionUnknown: words.mentionUnknown, links: false, uploads: false, bare: true,
  });
  for (let i = 0; i < 100 && !sent.some((one) => one.type === 'seeded'); i += 1) await sleep(10);

  const input = window.document.querySelector<HTMLElement>('[data-rich-input]')!;
  const walker = window.document.createTreeWalker(input, 4);
  let node: Node | null;

  while ((node = walker.nextNode()) && !node.nodeValue!.includes(needle));
  if (!node) throw new Error(`no ${needle} in ${input.innerHTML.slice(0, 300)} sent ${JSON.stringify(sent.map((one) => one.type))}`);
  input.focus();
  const range = window.document.createRange();

  range.setStart(node!, node!.nodeValue!.indexOf(needle) + 1);
  range.collapse(true);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  sent.length = 0;
  window.document.dispatchEvent(new window.Event('selectionchange'));
  await sleep(80);

  const formats = [...sent].reverse().find((one) => one.type === 'active')?.formats as string[] | undefined;

  window.close();

  return formats ?? [];
}

describe('the old page and the prose page, one script', () => {
  it('the bar lights the same formats for the same caret', async () => {
    const lit: Record<string, string[]> = {};

    for (const needle of ['Head', 'bo', 'ld', 'trike', 'arked', 'oded', 'ink', 'plain', 'ask item', 'ullet item', 'ested one', 'umbered', 'uoted', 'lock code']) {
      const old = await formatsAt(EDITOR_HTML, needle);
      const prose = await formatsAt(PROSE_HTML, needle);

      expect({ needle, formats: prose }).toEqual({ needle, formats: old });
      lit[needle] = prose;
    }

    // Not vacuous: the script lights something, and not one thing everywhere.
    expect(lit).toMatchObject({ Head: ['h1'], ld: ['bold', 'italic'], trike: ['strikeThrough'], arked: ['highlight'], ink: ['link'], 'ask item': ['checklist'], umbered: ['insertOrderedList'], uoted: ['quote'] });
  }, 60_000);
});
