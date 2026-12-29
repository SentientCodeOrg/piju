/**
 * `place.ts` — the store and the arithmetic behind the React task panel's
 * placement. Pure functions, no DOM beyond `window.localStorage`/
 * `window.matchMedia`, so this file drives them directly rather than through
 * `TaskPanelHost` — that component's own tests
 * (`TaskPanelHost.test.tsx`) cover the DOM-facing half (the class on
 * `<body>`, the inert/scroll-lock/backdrop conditionals, the grip).
 *
 * ⚠️ EVERY TEST NAMES THE SINGLE SOURCE EDIT THAT WOULD MAKE IT RED, per this
 * batch's own brief — stage 1 of this page shipped 29 defects under fully
 * green builds.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clampWidth,
  DEFAULT_WIDTH,
  effectivePlace,
  isWideNow,
  MAX_WIDTH,
  MIN_PANE,
  MIN_WIDTH,
  readStoredPlace,
  readStoredWidth,
  WIDE_QUERY,
  widthCeiling,
  writeStoredPlace,
  writeStoredWidth,
} from '../place';

const PLACE_KEY = 'app.drawer.place';
const WIDTH_KEY = 'app.drawer.split-width';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe('readStoredPlace', () => {
  it('returns the stored value when it is one of the three placements', () => {
    window.localStorage.setItem(PLACE_KEY, 'centre');

    // THE EDIT THAT MAKES THIS RED: readStoredPlace() ignoring `stored` and
    // always returning the 'split' default.
    expect(readStoredPlace()).toBe('centre');
  });

  it('falls back to split when nothing is stored', () => {
    // THE EDIT THAT MAKES THIS RED: changing the fallback literal from
    // 'split' to anything else.
    expect(readStoredPlace()).toBe('split');
  });

  it('falls back to split for a garbage stored value', () => {
    window.localStorage.setItem(PLACE_KEY, 'sideways');

    // THE EDIT THAT MAKES THIS RED: dropping the `isPlace()` guard so an
    // arbitrary string is returned as though it were a real placement.
    expect(readStoredPlace()).toBe('split');
  });

  it('falls back to split when localStorage.getItem throws', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    // THE EDIT THAT MAKES THIS RED: removing the try/catch so the throw
    // propagates out of readStoredPlace() instead of being swallowed.
    expect(() => readStoredPlace()).not.toThrow();
    expect(readStoredPlace()).toBe('split');

    spy.mockRestore();
  });
});

describe('writeStoredPlace', () => {
  it('writes the placement under app.drawer.place', () => {
    writeStoredPlace('side');

    // THE EDIT THAT MAKES THIS RED: writing under a different key, or not
    // writing at all.
    expect(window.localStorage.getItem(PLACE_KEY)).toBe('side');
  });

  it('does not throw when localStorage.setItem throws', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    // THE EDIT THAT MAKES THIS RED: removing the try/catch.
    expect(() => writeStoredPlace('centre')).not.toThrow();

    spy.mockRestore();
  });
});

describe('effectivePlace', () => {
  it('draws split as split when the window is wide enough', () => {
    // THE EDIT THAT MAKES THIS RED: folding 'split' to 'side' unconditionally.
    expect(effectivePlace('split', true)).toBe('split');
  });

  it('draws a stored split as an overlay (side) below WIDE, without being asked to write anything', () => {
    // THE EDIT THAT MAKES THIS RED: removing the `!wide` fold, so a narrow
    // window still tries to draw a docked panel with nowhere to put it.
    expect(effectivePlace('split', false)).toBe('side');
  });

  it('never changes side or centre, wide or not', () => {
    // THE EDIT THAT MAKES THIS RED: the fold applying to every stored value
    // instead of only 'split'.
    expect(effectivePlace('side', false)).toBe('side');
    expect(effectivePlace('side', true)).toBe('side');
    expect(effectivePlace('centre', false)).toBe('centre');
    expect(effectivePlace('centre', true)).toBe('centre');
  });

  /**
   * The user's own call, 2026-09-09: *"on mobile, the drawer should always
   * open fullscreen"* — and `side` is the placement that is full width AND
   * full height at that breakpoint. `centre` is `height: auto`, which on a
   * phone is *"opening centred with lateral padding"* over nothing.
   */
  it('draws every stored place as side on a phone, whatever the width says', () => {
    // THE EDIT THAT MAKES THIS RED: dropping the `phone` fold — a stored
    // 'centre' comes back as 'centre' and floats in the middle of a 375px
    // screen.
    expect(effectivePlace('centre', false, true)).toBe('side');
    expect(effectivePlace('split', true, true)).toBe('side');
    expect(effectivePlace('side', false, true)).toBe('side');
  });

  it('leaves the stored preference alone — the fold is of the drawing only', () => {
    // A phone-sized window changes what is DRAWN and nothing else; this
    // function has never touched storage, and the argument for that is in
    // `place.ts`'s own top docblock.
    window.localStorage.setItem('app.drawer.place', 'centre');

    effectivePlace('centre', false, true);

    expect(window.localStorage.getItem('app.drawer.place')).toBe('centre');
  });
});

describe('isWideNow', () => {
  it('reflects matchMedia(WIDE_QUERY).matches', () => {
    const matchMedia = vi.fn().mockReturnValue({ matches: false });
    vi.stubGlobal('matchMedia', matchMedia);

    // THE EDIT THAT MAKES THIS RED: hardcoding `true` instead of reading
    // `window.matchMedia(WIDE_QUERY).matches`.
    expect(isWideNow()).toBe(false);
    expect(matchMedia).toHaveBeenCalledWith(WIDE_QUERY);
  });

  it('assumes wide when matchMedia is unavailable, rather than throwing', () => {
    vi.stubGlobal('matchMedia', undefined);

    // THE EDIT THAT MAKES THIS RED: calling `window.matchMedia` unguarded,
    // which throws when it is not a function.
    expect(() => isWideNow()).not.toThrow();
    expect(isWideNow()).toBe(true);
  });
});

describe('readStoredWidth', () => {
  it('returns the stored width', () => {
    window.localStorage.setItem(WIDTH_KEY, '620');

    // THE EDIT THAT MAKES THIS RED: ignoring the stored string.
    expect(readStoredWidth()).toBe(620);
  });

  it('falls back to DEFAULT_WIDTH when nothing is stored', () => {
    // THE EDIT THAT MAKES THIS RED: returning 0 (parseInt(null) territory)
    // instead of guarding with Number.isNaN().
    expect(readStoredWidth()).toBe(DEFAULT_WIDTH);
  });

  it('falls back to DEFAULT_WIDTH for a garbage stored value', () => {
    window.localStorage.setItem(WIDTH_KEY, 'wide-please');

    // THE EDIT THAT MAKES THIS RED: dropping the Number.isNaN() guard, so
    // NaN itself is returned and every clampWidth() caller starts producing
    // NaN.
    expect(readStoredWidth()).toBe(DEFAULT_WIDTH);
  });

  it('falls back to DEFAULT_WIDTH when localStorage.getItem throws', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(() => readStoredWidth()).not.toThrow();
    expect(readStoredWidth()).toBe(DEFAULT_WIDTH);

    spy.mockRestore();
  });
});

describe('writeStoredWidth', () => {
  it('writes the width under app.drawer.split-width', () => {
    writeStoredWidth(500);

    expect(window.localStorage.getItem(WIDTH_KEY)).toBe('500');
  });

  it('does not throw when localStorage.setItem throws', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(() => writeStoredWidth(500)).not.toThrow();

    spy.mockRestore();
  });
});

describe('widthCeiling', () => {
  it('is room minus MIN_PANE, in the ordinary case', () => {
    // THE EDIT THAT MAKES THIS RED: dropping the `- MIN_PANE` term. (800 is
    // chosen so `room - MIN_PANE` (480) lands strictly between MIN_WIDTH and
    // MAX_WIDTH, so neither clamp masks the subtraction.)
    expect(widthCeiling(800)).toBe(800 - MIN_PANE);
  });

  it('never exceeds MAX_WIDTH, however roomy the window', () => {
    // THE EDIT THAT MAKES THIS RED: dropping the `Math.min(MAX_WIDTH, …)` term.
    expect(widthCeiling(4000)).toBe(MAX_WIDTH);
  });

  it('never drops below MIN_WIDTH, however narrow the window', () => {
    // THE EDIT THAT MAKES THIS RED: dropping the `Math.max(MIN_WIDTH, …)`
    // term — a very narrow room would otherwise hand back a ceiling BELOW
    // the floor, and clampWidth() would then clamp everything to whichever
    // of the two loses that fight.
    expect(widthCeiling(200)).toBe(MIN_WIDTH);
  });
});

describe('clampWidth', () => {
  it('passes an in-range width through unchanged', () => {
    expect(clampWidth(500, 900)).toBe(500);
  });

  it('clamps at MIN_WIDTH', () => {
    // THE EDIT THAT MAKES THIS RED: dropping the `Math.max(MIN_WIDTH, …)` term.
    expect(clampWidth(100, 900)).toBe(MIN_WIDTH);
  });

  it('clamps at the given ceiling (not always MAX_WIDTH)', () => {
    // THE EDIT THAT MAKES THIS RED: clamping against the constant MAX_WIDTH
    // instead of the `ceiling` argument, which is what lets a narrow window
    // cap the panel below 900px.
    expect(clampWidth(850, 700)).toBe(700);
  });

  it('rounds a fractional width', () => {
    // THE EDIT THAT MAKES THIS RED: dropping `Math.round()`.
    expect(clampWidth(500.6, 900)).toBe(501);
  });
});
