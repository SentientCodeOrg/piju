/**
 * The seam itself: the one `import()` and the synchronous answer beside it.
 *
 * ⚠️ NOTHING TESTED THIS BEFORE, BECAUSE IT WAS `window.TasksCheer`. The
 * question "has the module landed on this document" used to be a property read
 * on the window, written by a side-effect script — untestable from the React
 * side and stubbed to `undefined` by every screen's own suite. It is module
 * state in a file of its own now, so it can be asked for real, and the three
 * things the hosts actually depend on are worth pinning: `cheer()` is empty
 * before a load, full after one, and answers WITHOUT awaiting anything.
 *
 * ⚠️ THE TESTS RUN IN ORDER AND THAT IS LOAD-BEARING. `landed` is module state
 * and the first assertion is about not having loaded yet, so this is one file
 * of its own (vitest isolates a module registry per file) and the first `it`
 * has to be the first `it`.
 */

import { expect, it } from 'vitest';

import { cheer, loadCheer } from '../load';

it('answers undefined before anything has asked for the chunk', () => {
  // ⚠️ THE SHAPE THREE HOSTS ARE WRITTEN AGAINST — `cheer()?.done(el)` on a
  // document where the load has not settled must be a press that does nothing,
  // never a thrown call inside the `.then` of a write that landed.
  expect(cheer()).toBe(undefined);
});

it('answers the module itself, synchronously, once the chunk has landed', async () => {
  await loadCheer();

  // ⚠️ SYNCHRONOUS IS THE POINT, not a convenience. `Focus.tsx` plays
  // `arrive()` from a `useLayoutEffect` before the browser paints the mount,
  // and a promise — even one over an already-evaluated module — settles too
  // late for that. See `load.ts`'s own docblock.
  const landed = cheer();

  expect(landed).not.toBe(undefined);
  expect(landed?.DONE_HOLD).toBe(850);
  expect(typeof landed?.finish).toBe('function');
  expect(typeof landed?.leave).toBe('function');
  expect(typeof landed?.arrive).toBe('function');
  expect(typeof landed?.restore).toBe('function');
  expect(typeof landed?.step).toBe('function');
  expect(typeof landed?.done).toBe('function');
});

it('a second load costs no second chunk and answers the same module', async () => {
  const first = cheer();

  await loadCheer();

  expect(cheer()).toBe(first);
});
