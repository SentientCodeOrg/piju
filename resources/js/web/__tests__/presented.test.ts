/**
 * Holding work back until the reader is actually looking at the page.
 *
 * ⚠️ THIS FILE IS `tests/js/tasks-presented.test.mjs`, QUESTION FOR QUESTION.
 * That harness built its own fake `document` (`makeDocument()`) and ran the
 * IIFE inside `new Function`, which is exactly the arrangement this port
 * retires; every `when`/`isPrerendering` assertion below is the same
 * assertion against the real jsdom `document`, with `prerendering` set
 * directly and `prerenderingchange` dispatched for real rather than a fake
 * listener array being walked by hand.
 *
 * ⚠️ WHAT THIS GUARDS. The Tasks layout ships speculation rules, so the browser
 * builds the next board while the reader is still hovering the link. Four
 * scripts in the product take a storage key by READING it — `flashStore.ts`
 * and `taskUndo.ts` (both TypeScript, and both import `when` directly now —
 * see their own files), `web/notePostIt/index.ts` (TypeScript since the
 * post-it port, and an importer for the same reason) and `keep-place.js` (the
 * last one still vanilla, and the last reader of `window.TasksPresented`,
 * this file's other door) —
 * and a speculation that is thrown away unclicked would spend the
 * notification, the scroll position, the undo offer or the reopened post-it
 * in a document nobody ever saw.
 * Nothing throws when that happens; the feature just stops, which is precisely
 * the class of bug a test has to catch instead of a person.
 *
 * The three behaviours below are the whole contract:
 *   no prerender      → run now, exactly as before this file existed
 *   prerendering      → hold, and run on activation
 *   activation        → run ONCE
 *
 * The two after that are new: that `presented.ts` is published whole, from
 * module scope, the same shape `dueLabel.test.ts` asks of `TasksDueLabel` —
 * something the old harness could only ever ask of its own `new Function`
 * build, never of the file itself.
 */

// ⚠️ `?raw`, NOT `node:fs`. `resources/js/app` is excluded from tsc
// (`allowJs: false`), so reading these two as strings is the only way a
// typechecked test can say anything about them. See `dueLabel.test.ts`'s own
// note on the idiom.
import notePostItSource from '../notePostIt/index.ts?raw';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { withoutComments } from './sourceText';

import * as presented from '../presented';
import { type Presented, isPrerendering, when } from '../presented';

import '../presented';

/**
 * Puts the real document into either state — or removes the property
 * entirely, which is what every browser without the Prerendering API reports
 * (`undefined`, not `false`).
 */
function setPrerendering(value: boolean | undefined): void {
  if (value === undefined) {
    delete (document as unknown as { prerendering?: boolean }).prerendering;

    return;
  }

  Object.defineProperty(document, 'prerendering', { value, configurable: true });
}

/** Fire what the browser fires when a speculation becomes the page. */
function activate(): void {
  setPrerendering(false);
  document.dispatchEvent(new Event('prerenderingchange'));
}

afterEach(() => {
  setPrerendering(undefined);
});

it('with no prerendering the callback runs straight through', () => {
  // ⚠️ THE PROPERTY IS ABSENT, not false, in every browser that does not
  // implement prerendering — which is the common case and the one that must
  // behave exactly as it did before this file was written.
  setPrerendering(undefined);

  let ran = 0;
  when(() => { ran += 1; });

  expect(ran).toBe(1);
});

it('isPrerendering answers a boolean, not the raw property', () => {
  setPrerendering(undefined);
  expect(isPrerendering()).toBe(false);

  setPrerendering(false);
  expect(isPrerendering()).toBe(false);

  setPrerendering(true);
  expect(isPrerendering()).toBe(true);
});

it('inside a prerender the callback is held, then runs on activation', () => {
  setPrerendering(true);

  let ran = 0;
  when(() => { ran += 1; });

  expect(ran, 'a document nobody has seen must not spend the token').toBe(0);

  activate();

  expect(ran, 'and the page the reader DID ask for must get it').toBe(1);
});

it('the listener is bound once, so an activated page cannot re-spend a token', () => {
  setPrerendering(true);

  // ⚠️ MOCKED RATHER THAN LEFT LIVE. A listener this test never dispatches
  // would otherwise sit on the real, file-shared `document` and fire again
  // for the next test that dispatches `prerenderingchange` — the one hazard
  // the old harness's fresh `makeDocument()` per test never had to guard.
  const addEventListener = vi.spyOn(document, 'addEventListener').mockImplementation(() => {});

  when(() => {});

  // ⚠️ ON `document`, and `once`. A document is activated exactly once; a
  // listener that outlived it would re-run a consume whose key is already gone.
  expect(addEventListener).toHaveBeenCalledExactlyOnceWith(
    'prerenderingchange',
    expect.any(Function),
    { once: true }
  );

  addEventListener.mockRestore();
});

it('held callbacks all run, in the order they were registered', () => {
  setPrerendering(true);

  const order: string[] = [];
  when(() => order.push('flash'));
  when(() => order.push('place'));
  when(() => order.push('picker'));

  expect(order).toEqual([]);

  activate();

  expect(order).toEqual(['flash', 'place', 'picker']);
});

it('anything that is not a function is ignored rather than thrown at', () => {
  setPrerendering(undefined);

  expect(() => when(null as unknown as () => void)).not.toThrow();
  expect(() => when(undefined as unknown as () => void)).not.toThrow();
  expect(() => when('show' as unknown as () => void)).not.toThrow();
});

// ---------------------------------------------------------------------------
// window.TasksPresented — new: the old harness could only ever see its own build.

const published = (window as unknown as { TasksPresented: Presented }).TasksPresented;

describe('window.TasksPresented', () => {
  it('is published whole, from module scope, by importing the module', () => {
    expect(published).toBeTypeOf('object');
    expect(Object.keys(published).sort()).toEqual(['isPrerendering', 'when']);
    expect(published.isPrerendering).toBe(isPrerendering);
    expect(published.when).toBe(when);
  });

  it('publishes every member the post-it takes by import', () => {
    const statement = /^import \{([^}]*)\} from '\.\.\/presented';$/m.exec(notePostItSource);

    expect(statement, 'web/notePostIt/index.ts imports web/presented by name').not.toBeNull();

    const taken = (statement as RegExpExecArray)[1]
      .split(',')
      .map((name) => name.trim().split(/\s+as\s+/)[0].trim())
      .filter((name) => name !== '');

    // ⚠️ THE PREMISE, in the shape the scan above states it. And it is `when`
    // and not `isPrerendering` on purpose: a prerendered page that IS activated
    // has to put the post-its back after all, so the post-it holds the work
    // rather than asking whether it is being prerendered and giving up.
    expect([...taken].sort()).toEqual(['when']);

    for (const name of taken) {
      expect(Object.keys(presented)).toContain(name);
      expect(Object.keys(published)).toContain(name);
    }
  });

  // ⚠️ AND AN IMPORT LIST IS NOT A DEPENDENCY — this exact one was caught
  // saying so. Change `when(restore);` to `restore();` and leave the import
  // alone: the specifier list is unchanged, `tsconfig.json` sets neither
  // `noUnusedLocals` nor `noUnusedParameters` so tsc is silent about the dead
  // import, and the whole tree stays green with the deferral gone — one `/card`
  // per remembered post-it fired into every speculated document the pointer
  // happens to build, twelve of them for four post-its and three hovers.
  //
  // ⚠️ THE REAL WITNESS IS BEHAVIOURAL AND IT IS NOT HERE. "a prerendered page
  // fetches nothing, and puts them back when it is activated", in
  // `web/__tests__/notePostIt.test.ts`, drives the whole thing through a real
  // document with `prerendering` set and `prerenderingchange` dispatched. This
  // is the cheap half beside it, and it is over USES rather than the statement
  // — the shape `web/rich/__tests__/editor.test.ts` uses.
  it('and the post-it really calls it, rather than naming it', () => {
    const code = withoutComments(notePostItSource);
    const calls = code.match(/\bwhen\(/g) ?? [];

    expect(calls.length, 'web/notePostIt/index.ts calls when()').toBeGreaterThan(0);
    expect(code).toMatch(/\bwhen\(restore\);/);
  });
});
