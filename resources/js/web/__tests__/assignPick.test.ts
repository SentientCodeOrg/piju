/**
 * The assignee disc — `window.TasksAssignPick.discFor`.
 *
 * ⚠️ THIS DOES NOT REPLACE `tests/js/tasks-assign-pick.test.mjs` QUESTION FOR
 * QUESTION. That file tested `peopleOf`/`chosenOf`/`nobody` — the picker
 * half's own reading of a `<select>`'s `<option>`s — and every one of those
 * three functions is DEAD: they were only ever called by `paint()`/`fill()`/
 * `people()`, which were only ever wired up from `[data-assign]` markup, and
 * nothing in the product renders `[data-assign]` any more (see `../
 * assignPick.ts`'s own docblock for the sweep that established this). None of
 * that file's eight tests has a live analog to re-home; `discFor`/`disc()`,
 * the two things this port keeps, had no test of their own in the old suite
 * at all, so every test below is new coverage rather than a port.
 *
 * `web/searchModal.ts` used to cover `discFor` from the OUTSIDE — one call
 * through the real seam, with a person shaped the way `/search/facets` answers
 * it — and that file was deleted in round 4b-i (the quick-search overlay is
 * React and draws the disc with Tier A's own `Avatar`), so these are the only
 * tests `discFor` has. They test `disc()`'s own branches directly: the photo
 * (and its broken-image fallback), the plain initials disc, and the "nobody"
 * outline. The `icon` branch and the `plus` badge are NOT among
 * them any more — `discFor`, `disc()`'s only caller now that `paint()`/
 * `fill()` are gone, can never reach either one, and `../assignPick.ts`'s own
 * docblock is where that deletion is argued and evidenced.
 */

// ⚠️ THE READER, AS TEXT — the same rule `web/__tests__/dueLabel.test.ts`
// states: `resources/js/app` is excluded from tsc (`allowJs: false`), so
// reading `task-drawer.js` as a string is the only way a typechecked test can
// say anything about it.
//
// ⚠️ IT USED TO BE TWO. `web/searchModal.ts` was read the same way, because
// its `disc()` reached `window.TasksAssignPick.discFor` off the window at call
// time and no compiler could see the connection. That file was deleted in
// round 4b-i and the overlay that replaced it imports `Avatar` from Tier A
// directly — `resources/js/ui/app/search/SearchOverlay.tsx` — so the seam it
// used is gone and the text scan that guarded it went with it.

import { describe, expect, it } from 'vitest';

import { UNKNOWN, discFor } from '../assignPick';

import '../assignPick';

import { withoutComments } from './sourceText';

describe('discFor', () => {
  it('draws initials for a person with a value and no photo', () => {
    const node = discFor({ value: 11, initials: 'CD' });

    expect(node.className).toBe('tasks-person tasks-person--sm is-assignee');
    expect(node.querySelector('.tasks-person-letters')?.textContent).toBe('CD');
    expect(node.querySelector('img')).toBeNull();
  });

  it('falls back to UNKNOWN when the server sent no initials', () => {
    const node = discFor({ value: 11, initials: '' });

    expect(node.querySelector('.tasks-person-letters')?.textContent).toBe(UNKNOWN);
    expect(UNKNOWN).toBe('?');
  });

  it('draws a photo, with the letters underneath for when it fails to load', () => {
    const node = discFor({ value: 11, initials: 'CD', avatar: '/p/11.jpg' });

    expect(node.classList.contains('is-photo')).toBe(true);

    const img = node.querySelector('img');

    expect(img).not.toBeNull();
    expect(img?.src).toContain('/p/11.jpg');
    // ⚠️ NEVER ANNOUNCED TWICE. The name is already beside the disc
    // everywhere it is drawn, so the <img> carries no alt text of its own.
    expect(img?.alt).toBe('');
    expect(img?.getAttribute('loading')).toBe('lazy');
    // The letters are there already, under the photo — not created on error.
    expect(node.querySelector('.tasks-person-letters')?.textContent).toBe('CD');
  });

  it('a photo that fails to load falls back to the letters', () => {
    const node = discFor({ value: 11, initials: 'CD', avatar: '/p/11.jpg' });
    const img = node.querySelector('img');

    expect(img).not.toBeNull();
    img?.dispatchEvent(new Event('error'));

    expect(node.classList.contains('is-photo')).toBe(false);
    expect(node.querySelector('img')).toBeNull();
    expect(node.querySelector('.tasks-person-letters')?.textContent).toBe('CD');
  });

  it('a null avatar is the same as no avatar — no <img> at all', () => {
    const node = discFor({ value: 11, initials: 'CD', avatar: null });

    expect(node.classList.contains('is-photo')).toBe(false);
    expect(node.querySelector('img')).toBeNull();
  });

  it('draws the outline avatar for nobody — value empty or absent', () => {
    expect(discFor({ value: '' }).className).toBe('tasks-assign-none');
    expect(discFor({}).className).toBe('tasks-assign-none');

    const glyph = discFor({}).querySelector('i');

    expect(glyph?.className).toBe('far fa-circle-user');
    expect(glyph?.getAttribute('aria-hidden')).toBe('true');
  });

  it('a numeric or string value both count as "somebody"', () => {
    expect(discFor({ value: 11, initials: 'CD' }).className).not.toBe('tasks-assign-none');
    expect(discFor({ value: '11', initials: 'CD' }).className).not.toBe('tasks-assign-none');
  });
});

// ---------------------------------------------------------------------------
// window.TasksAssignPick

const published = (window as unknown as { TasksAssignPick: Record<string, unknown> }).TasksAssignPick;

/**
 * The roster, stated. `UNKNOWN` and `discFor` — everything the picker half
 * (`peopleOf`/`chosenOf`/`nobody`/`paint`/`fill`/`people`/`enhance`/
 * `enhanceAll`) used to publish is gone with it. See `../assignPick.ts`'s
 * own docblock for why.
 */
const ROSTER = ['UNKNOWN', 'discFor'];

describe('window.TasksAssignPick', () => {
  it('is published whole, from module scope, by importing the module', () => {
    expect(published).toBeTypeOf('object');
    expect(Object.keys(published).sort()).toEqual([...ROSTER].sort());
    expect(published.UNKNOWN).toBe(UNKNOWN);
    expect(published.discFor).toBe(discFor);
  });

  // ⚠️ "task-drawer.js (inert) STILL CALLS discFor AND enhanceAll" RETIRED
  // HERE, ROUND 5 (2026-09-18). That case read the vanilla drawer's own text
  // for `window.TasksAssignPick.*` and asserted it took `discFor` (six sites)
  // and `enhanceAll` (three, guarded with `&&`) while only the first is
  // published — its stated purpose being to notice if that file were ever
  // un-inerted without anybody noticing `enhanceAll` had gone. The file is
  // deleted, so the question cannot arise. `enhanceAll`'s own deadness is
  // argued independently in `../assignPick.ts`'s docblock: its picker markup,
  // `[data-assign]`, has had no live emitter since round 1.
});
