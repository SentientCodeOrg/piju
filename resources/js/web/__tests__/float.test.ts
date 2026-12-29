/**
 * Where a floating panel may go — the shared clamp.
 *
 * ⚠️ THIS FILE IS `tests/js/tasks-float.test.mjs`, ASSERTION FOR ASSERTION.
 * That harness built a fake `window` (`{ innerWidth, innerHeight }`) and ran
 * the IIFE inside `new Function`, which is exactly the arrangement this port
 * retires; every `place`/`measurable` assertion below is the same assertion
 * against the real jsdom `window`, with `innerWidth`/`innerHeight` set
 * directly rather than shadowed.
 *
 * The last one is new: that `float.ts` is published whole, from module scope,
 * the same shape `dueLabel.test.ts` asks of `TasksDueLabel`. The old harness
 * could not ask that of itself — it only ever saw what its own `new Function`
 * call produced.
 */

// ⚠️ `?raw`, NOT `node:fs`. The sources are read as text only to inventory
// global readers; their behaviour is covered by their own module tests.
import contextMenuSource from '../contextMenu.ts?raw';
import noteMenuSource from '../noteMenu.ts?raw';
import notePostItChromeSource from '../notePostIt/chrome.ts?raw';
import notePostItSource from '../notePostIt/index.ts?raw';

import { beforeEach, describe, expect, it } from 'vitest';

import { withoutComments } from './sourceText';

import * as float from '../float';
import { EDGE, type Float, measurable, place } from '../float';

import '../float';

/** A box that reports the size it was given and records what was written. */
function box({ w = 320, h = 200 }: { w?: number; h?: number } = {}): HTMLElement {
  return { offsetWidth: w, offsetHeight: h, style: {} } as unknown as HTMLElement;
}

// ⚠️ THE OLD HARNESS'S `window` WAS A STUB WITH ONLY THESE TWO PROPERTIES,
// SHADOWED IN. There is no shadowing an ES module can do, so the real jsdom
// `window` is set to the same numbers instead — jsdom's `innerWidth` and
// `innerHeight` are plain, assignable properties, not read-only.
beforeEach(() => {
  window.innerWidth = 1280;
  window.innerHeight = 900;
});

// ── The clamp itself ─────────────────────────────────────────────────────

it('a box that fits is put exactly where it was asked for', () => {
  const at = box();

  expect(place(at, 400, 300)).toBe(true);
  expect([at.style.left, at.style.top]).toEqual(['400px', '300px']);
});

it('a box past the right or the bottom is pulled back inside', () => {
  const at = box({ w: 320, h: 200 });

  place(at, 1200, 850);

  // 1280 - 320 - 8, and 900 - 200 - 8.
  expect([at.style.left, at.style.top]).toEqual(['952px', '692px']);
});

it('a box past the top or the left stops at the margin', () => {
  const at = box();

  place(at, -500, -500);

  expect([at.style.left, at.style.top]).toEqual(['8px', '8px']);
});

// ⚠️ WHAT DIFFERS BETWEEN THE CALLERS IS THE BOTTOM, AND ONLY THAT. A menu must
// fit whole; a post-it need only keep its title bar on screen, because the bar
// is the one part of it that can be grabbed and a note taller than the window is
// a normal thing to have open.
it('only as much of the height as the caller asked to keep is kept', () => {
  const menu = box({ h: 700 });
  const postit = box({ h: 700 });

  place(menu, 100, 800);
  place(postit, 100, 800, 24);

  // The menu is pulled up until all 700px fit; the post-it keeps its 24px bar.
  expect(menu.style.top).toBe('192px');
  expect(postit.style.top).toBe('800px');
});

it('a keeps of zero or nonsense falls back to the whole height', () => {
  for (const keeps of [0, -40, null, undefined, '24'] as const) {
    const at = box({ h: 700 });

    place(at, 100, 800, keeps as number | undefined);
    expect(at.style.top, `keeps=${String(keeps)}`).toBe('192px');
  }
});

// ── The guard that costs the most when it is missing ─────────────────────

// ⚠️ ZERO IS NOT A POSITION, IT IS "YOU CANNOT MEASURE THIS". An element under a
// `display: none` ancestor reports every dimension as 0 — which is exactly what
// a post-it does below 767px, where the stylesheet hides the whole layer — and
// clamping on those numbers pinned every post-it to (8, 8) at its minimum size
// the moment somebody dragged the window past that width.
it('a box that cannot be measured is refused rather than pinned to the corner', () => {
  const hidden = { offsetWidth: 0, offsetHeight: 0, style: {} } as unknown as HTMLElement;

  expect(measurable(hidden)).toBe(false);
  expect(place(hidden, 600, 300)).toBe(false);
  expect(hidden.style).toEqual({});
});

it('a box with one zero dimension is unmeasurable too', () => {
  expect(measurable({ offsetWidth: 320, offsetHeight: 0 } as unknown as HTMLElement)).toBe(false);
  expect(measurable({ offsetWidth: 0, offsetHeight: 200 } as unknown as HTMLElement)).toBe(false);
  expect(measurable(null)).toBe(false);
});

// ⚠️ `offsetParent` IS NOT THE TEST. A `position: fixed` element has no
// offsetParent in several engines while being perfectly visible, and every box
// this file places is fixed or inside a fixed layer.
it('visibility is judged on size, never on offsetParent', () => {
  const fixed = { offsetWidth: 320, offsetHeight: 200, offsetParent: null, style: {} } as unknown as HTMLElement;

  expect(measurable(fixed)).toBe(true);
  expect(place(fixed, 100, 100)).toBe(true);
});

// ── One margin, so callers cannot disagree about it ───────────────────────

it('the margin is published rather than repeated', () => {
  expect(EDGE).toBe(8);

  // ⚠️ THIS USED TO MATCH ONE LITERAL LINE OF `resources/js/app/note-postit.js`
  // — `var EDGE = (window.TasksFloat && window.TasksFloat.EDGE) || 8;` — and
  // what it was about was the `|| 8`: a second copy of the number, reached
  // whenever the global happened not to be there, so a dragged box and a
  // resized one could land on different edges. The post-it is
  // `web/notePostIt/index.ts` now and takes the constant by IMPORT, which is
  // the same promise with no fallback branch left to take. Both halves are
  // still asserted: that it imports it, and that it keeps no copy.
  expect(notePostItSource).toMatch(/^import \{[^}]*\bEDGE\b[^}]*\} from '\.\.\/float';$/m);

  // ⚠️ BOTH FILES OF THE POST-IT, NOT JUST THE ONE THAT IMPORTS IT TODAY. Every
  // scan in this file reads `notePostIt/index.ts`, so a second copy of the
  // margin declared one directory over in `notePostIt/chrome.ts` — which draws
  // the box these numbers are about — would be outside all of them.
  for (const source of [notePostItSource, notePostItChromeSource]) {
    expect(withoutComments(source)).not.toMatch(/\b(?:const|let|var) EDGE\b/);
  }

  // ⚠️ AND THE HALF NEITHER OF THOSE CAN ASK. Both are about TEXT: replace the
  // imported `EDGE` with the literal `8` at a use site and the import list is
  // unchanged, no declaration appears, and — since `EDGE` is 8 today — no
  // behavioural assertion anywhere in the tree can red either. Watching the
  // value travel needs a DIFFERENT value, which means loading the post-it
  // against a mocked margin; that is
  // `web/__tests__/notePostIt.test.ts`'s "the margin a resize is clamped to is
  // the shared one, and not a copy of its value", and it is the only thing
  // standing behind this one.

  // And web/noteMenu.ts hands its own placing over rather than clamping by
  // hand — see that file's own docblock for why it still reads `window`
  // rather than importing `place` directly.
  expect(noteMenuSource).toMatch(/window\.TasksFloat\.place\(box, x, y\);/);
});

// ---------------------------------------------------------------------------
// window.TasksFloat — new: the old harness could only ever see its own build.

const published = (window as unknown as { TasksFloat: Float }).TasksFloat;

describe('window.TasksFloat', () => {
  it('is published whole, from module scope, by importing the module', () => {
    expect(published).toBeTypeOf('object');
    expect(Object.keys(published).sort()).toEqual(['EDGE', 'measurable', 'place']);
    expect(published.EDGE).toBe(EDGE);
    expect(published.measurable).toBe(measurable);
    expect(published.place).toBe(place);
  });

  it('publishes every member its vanilla readers take off it', () => {
    const taken = new Set<string>();

    for (const source of [contextMenuSource]) {
      for (const found of source.matchAll(/\bTasksFloat\?*\.([A-Za-z_$][\w$]*)/g)) {
        taken.add(found[1]);
      }
    }

    // ⚠️ THE PREMISE. A regex that matched nothing would make the loop below
    // assert over an empty set and pass over a global that published nothing.
    //
    // ⚠️ AND IT IS ONE NAME RATHER THAN THREE BECAUSE THE SECOND READER STOPPED
    // BEING ONE, not because two members stopped mattering. `note-postit.js`
    // was the SOLE witness here for `EDGE` and `measurable` — measured, before
    // it went — so narrowing this list and stopping there would have left two
    // of the three guarded by nothing while looking like a repair. It is
    // `web/notePostIt/index.ts` now and takes all three by import, which is a
    // different KIND of claim and is asked as one, below.
    expect([...taken].sort()).toEqual(['place']);

    for (const name of taken) {
      expect(Object.keys(published)).toContain(name);
    }
  });

  /**
   * Every name the post-it takes off this module, read out of its `import`.
   *
   * ⚠️ THE STATEMENT, NOT THE CALL SITES. `place` is imported under a local
   * alias (`place as clampInto`) because the module has a `place()` of its own
   * that adds the bar's height — so counting uses would find the wrapper and
   * miss the dependency. What crosses the file boundary is the specifier list.
   */
  function importedByThePostIt(): Array<{ name: string; local: string }> {
    const statement = /^import \{([^}]*)\} from '\.\.\/float';$/m.exec(notePostItSource);

    expect(statement, 'web/notePostIt/index.ts imports web/float by name').not.toBeNull();

    return (statement as RegExpExecArray)[1]
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '')
      .map((part) => {
        const [name, local] = part.split(/\s+as\s+/);

        return { name: name.trim(), local: (local ?? name).trim() };
      });
  }

  it('publishes every member the post-it takes by import', () => {
    const taken = importedByThePostIt();

    // ⚠️ THE PREMISE, in the shape the scan above states it: an import
    // statement that had stopped naming these would make the loop below assert
    // over an empty list and pass over a module that exported nothing.
    expect(taken.map((one) => one.name).sort()).toEqual(['EDGE', 'measurable', 'place']);

    for (const { name } of taken) {
      // The real cross-file check: each name the post-it asks for is something
      // this module actually exports, and something the global carries too —
      // `web/noteMenu.ts` and `context-menu.js` still come through that door.
      expect(Object.keys(float)).toContain(name);
      expect(Object.keys(published)).toContain(name);
    }
  });

  // ⚠️ AN IMPORT LIST IS NOT A DEPENDENCY. `tsconfig.json` sets neither
  // `noUnusedLocals` nor `noUnusedParameters`, so a specifier whose every use
  // site has been replaced by a literal — or by a second copy of the logic —
  // sits there unmentioned by the compiler and satisfies the scan above
  // exactly as it did the day it was written. Demonstrated on this very
  // module: `EDGE` swapped for `8` at its use site left the whole tree green.
  // This asks the question `web/rich/__tests__/editor.test.ts` asks of the
  // editor, and in its shape: over USES, not over the statement.
  it('and the post-it really uses each one, rather than naming it', () => {
    const code = withoutComments(notePostItSource);
    const taken = importedByThePostIt();

    expect(taken.length, 'the premise: an empty list proves nothing').toBeGreaterThan(0);

    for (const { name, local } of taken) {
      const uses = code.match(new RegExp('\\b' + local + '\\b', 'g')) ?? [];

      // One occurrence is the import statement itself and nothing else.
      expect(uses.length, `${name} is imported and then used`).toBeGreaterThan(1);
    }
  });
});
