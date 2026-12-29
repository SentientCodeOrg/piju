/**
 * Which element scrolls — the shared answer every page-scroll caller trusts.
 *
 * ⚠️ THIS FILE IS `tests/js/tasks-scroller.test.mjs`, ASSERTION FOR ASSERTION.
 * That harness built a fake `window`/`document` pair — a `Map` standing in for
 * `querySelector` — and ran the IIFE inside `new Function`; every
 * `pane`/`position`/`scrollTo` assertion below is the same assertion against
 * the real jsdom `window`, with a real element appended to `document.body`.
 *
 * The last one is new: that `scroller.ts` is published whole, from module
 * scope, the same shape `dueLabel.test.ts` and `float.test.ts` ask of their
 * own globals — and that every member its remaining vanilla reader,
 * `keep-place.js`, takes off it is actually on it.
 */

// ⚠️ `?raw`, NOT `node:fs`. `resources/js/app` is excluded from tsc
// (`allowJs: false`), so reading it as a string is the only way a typechecked
// test can say anything about the vanilla reader. See `dueLabel.test.ts`'s own
// note on the idiom.
//
// ⚠️ `agenda.js` WAS THE SECOND ONE AND IS DELETED. It took all three members
// (`pane`, `scrollTo`, `position`, at `agenda.js:4977-5012`); `keep-place.js`
// takes two.
import { afterEach, describe, expect, it, vi } from 'vitest';

import { pane, position, scrollTo, type Scroller } from '../scroller';

import '../scroller';

import { withoutComments } from './sourceText';

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** A `.tasks-pane` element, in the document, with a real settable `scrollTop`. */
function addPane(scrollTop = 0): HTMLElement {
  const el = document.createElement('div');

  el.className = 'tasks-pane';

  // ⚠️ jsdom's OWN `scrollTop` DOES NOT PERSIST A WRITE — there is no layout
  // engine behind it, so it is redefined as a plain data property here,
  // exactly as `useMineAgendaNow.test.ts` does for the same element class.
  Object.defineProperty(el, 'scrollTop', { value: scrollTop, writable: true });
  document.body.appendChild(el);

  return el;
}

it('with no pane on the page, the window is what scrolls', () => {
  Object.defineProperty(window, 'scrollY', { value: 320, configurable: true });

  expect(pane()).toBeNull();
  expect(position()).toBe(320);

  const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

  scrollTo(140);

  expect(scrollSpy).toHaveBeenCalledWith(0, 140);
});

it('with a pane, the pane is what scrolls and the window is left alone', () => {
  // ⚠️ A WINDOW POSITION IS SET TOO, and it must be ignored. On these pages it
  // is always 0 in a real browser; here it is a trap, so a reader that fell
  // back to it would report 0 where the test expects 210 rather than passing
  // by coincidence.
  Object.defineProperty(window, 'scrollY', { value: 999, configurable: true });

  const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {
    throw new Error('the window must not be scrolled while a pane exists');
  });

  const el = addPane(210);

  expect(position()).toBe(210);

  scrollTo(75);

  expect(el.scrollTop).toBe(75);
  expect(scrollSpy).not.toHaveBeenCalled();
});

it('a missing window position reads as 0 rather than undefined', () => {
  // The stored shape is `{at, y}` and keep-place.js refuses a `y` that is not a
  // finite number — so an undefined here would not just be wrong, it would
  // throw the whole remembered position away. jsdom's own `scrollY` is always
  // a number, never undefined, so the gap is forced by hand.
  //
  // ⚠️ F8 — THIS DOES NOT PIN `|| 0` AGAINST `?? 0`. `undefined || 0` and
  // `undefined ?? 0` both answer `0`, so this test passes either way; it
  // pins the real-world shape (jsdom's `scrollY` reaching `position()`
  // undefined) rather than the operator. The test below is the one that
  // tells the two spellings apart.
  Object.defineProperty(window, 'scrollY', { value: undefined, configurable: true });

  expect(pane()).toBeNull();
  expect(position()).toBe(0);
});

/**
 * ⚠️ F8 — M1's FAILURE: `window.scrollY || 0` mutated to `window.scrollY ?? 0`
 * survived the test above because `undefined` is the one value the two
 * spellings read alike. `NaN` is not: `??` only replaces `null`/`undefined`,
 * so `NaN ?? 0` stays `NaN` while `NaN || 0` becomes `0`. `scrollY` cannot
 * really be `NaN` in a browser, but the point is the OPERATOR, not the
 * scenario — the same reason the `undefined` test above is kept for the
 * scenario it does pin.
 */
it('a NaN window position reads as 0 — this is what tells || apart from ??', () => {
  Object.defineProperty(window, 'scrollY', { value: NaN, configurable: true });

  expect(position()).toBe(0);
});

it('the pane is resolved per call, never cached', () => {
  expect(pane()).toBeNull();

  // ⚠️ THE ONE THAT BREAKS IF SOMEBODY HOISTS THE LOOKUP. A view switch replaces
  // the pane element, and a module-level lookup read at load time holds a node
  // that is no longer in the document — writes to its scrollTop go nowhere and,
  // again, nothing throws.
  const first = addPane(0);

  expect(pane()).toBe(first);

  document.body.innerHTML = '';

  const second = addPane(40);

  expect(pane()).toBe(second);
  expect(position()).toBe(40);
});

// ---------------------------------------------------------------------------
// window.TasksScroller — new: the old harness could only ever see its own build.

const published = (window as unknown as { TasksScroller: Scroller }).TasksScroller;

describe('window.TasksScroller', () => {
  it('is published whole, from module scope, by importing the module', () => {
    expect(published).toBeTypeOf('object');
    expect(Object.keys(published).sort()).toEqual(['pane', 'position', 'scrollTo']);
    expect(published.pane).toBe(pane);
    expect(published.position).toBe(position);
    expect(published.scrollTo).toBe(scrollTo);
  });

});
