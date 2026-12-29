/**
 * A loose task item's box (the Pixel, 2026-10-06, and Chrome and WebKit on a desktop): the box is a widget at the
 * head of the item and a loose paragraph is a `<p>`, a block, so the box drew on a line of its own above the words.
 * jsdom draws nothing; what it can pin is the DOM that makes the rule necessary, and the rule itself.
 */
import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

import { drive, type Driver } from './typing';

let box: Driver;

afterEach(() => box?.unmount());

// jsdom stubs a `.css?raw` import to '': the sheet is read from disk. The variable, not the inline expression:
// `import.meta.url` inlined into `new URL()` resolves against jsdom's origin (`mount.test.ts`).
const testModuleUrl = import.meta.url;
const css = readFileSync(new URL('../../../../css/shared/rich.css', testModuleUrl), 'utf8');

describe('a loose task item', () => {
  it('draws its box beside a block paragraph, a tight one beside a span', () => {
    box = drive('- [ ] loose a\n\n- [x] loose b');

    expect(box.ctx.input.querySelector('li > input[type="checkbox"] + p')).not.toBeNull();

    box.unmount();
    box = drive('- [ ] tight a\n- [x] tight b');

    expect(box.ctx.input.querySelector('li > input[type="checkbox"] + span[data-tight]')).not.toBeNull();
  });

  it('has the rule that keeps that paragraph on the box\'s line', () => {
    expect(css).toMatch(/\.tasks-markdown li > input\[type="checkbox"\] \+ p\s*\{\s*display:\s*inline;\s*\}/);
  });
});
