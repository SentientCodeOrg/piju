/**
 * The two moments the focus screen celebrates, and the deck's own motion.
 *
 * ⚠️ PORTED FROM `tests/js/tasks-cheer.test.mjs`, ASSERTION FOR ASSERTION, and
 * that file is gone. It loaded `resources/js/app/cheer.js` with `new
 * Function("window", "document", source)` and handed each instance a `window`
 * and a `document` of its own — which is how it asked "what does this do for a
 * reader who wants less movement" without a real browser. Node cannot import
 * TypeScript and the module is no longer an IIFE with two parameters, so the
 * mechanism is different here: jsdom is the document, and the product's own
 * `body.tasks-reduce-motion` switch is what gets toggled. The QUESTIONS are the
 * same ones, in the same order.
 *
 * ⚠️ THE GEOMETRY IS PURE AND THE MOTION SWITCH IS PURE, which is the whole
 * reason they are separate functions from the drawing. A burst is forty nodes
 * being animated by the browser — untestable here — but "does it fan evenly",
 * "does a piece rise before it falls" and "does it draw anything at all for
 * somebody who asked for less movement" are all decided before a node exists.
 *
 * ⚠️ THE MOTION QUESTION IS ASKED IN JAVASCRIPT ON PURPOSE. tasks.css turns
 * every CSS animation on this product off under `prefers-reduced-motion` and
 * under its own `tasks-reduce-motion` switch — and reaches CSS animations only.
 * These pieces move through the Web Animations API, which that rule cannot
 * touch, so this file is the only thing standing between that reader and a
 * screenful of confetti.
 *
 * ⚠️ AND jsdom HAS NO `Element.animate`, WHICH IS THE ONE THING THE OLD
 * HARNESS DID NOT HAVE TO ARRANGE. `done()` refuses to hold the page when the
 * node it makes cannot animate — correctly — so a test that wants the real
 * answer has to put a stand-in on `Element.prototype` first. It is installed
 * per test and taken off again, never left on a shared prototype.
 */

import { afterEach, beforeEach, expect, it } from 'vitest';

import {
  DONE_FLIGHT,
  DONE_HOLD,
  STEP_FLIGHT,
  arrive,
  done,
  finish,
  leave,
  praise,
  quiet,
  restore,
  spray,
  step,
  words,
} from '../cheer';

/** A random() that walks a fixed list, so a burst is the same burst twice. */
function feed(values: number[]): () => number {
  let at = 0;

  return () => values[at++ % values.length];
}

/** One recorded `animate()` call, and the handle it answered with. */
interface Recorded {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
}

interface Running {
  cancelled: boolean;
  cancel(): void;
}

/**
 * A card or a lip, exactly as far as `finish`/`leave`/`arrive`/`restore` ever
 * look: something with a `.style` to set `pointerEvents` on, an `.animate`
 * that records every call it is given rather than actually animating
 * anything, and a `.getAnimations()` answering the ones not yet cancelled —
 * there is no real DOM here to animate.
 */
interface Surface {
  style: { pointerEvents?: string; transform?: string };
  calls: Recorded[];
  running: Running[];
  animate(keyframes: Keyframe[], options: KeyframeAnimationOptions): Running;
  getAnimations(): Running[];
}

function surface(): Surface {
  return {
    style: {},
    calls: [],
    running: [],
    animate(keyframes: Keyframe[], options: KeyframeAnimationOptions): Running {
      this.calls.push({ keyframes, options });

      const animation: Running = {
        cancelled: false,
        cancel() {
          this.cancelled = true;
        },
      };

      this.running.push(animation);

      return animation;
    },
    getAnimations(): Running[] {
      return this.running.filter((animation) => !animation.cancelled);
    },
  };
}

/**
 * ⚠️ THE ONE CAST IN THIS FILE, AND ITS RUNTIME GUARANTEE IS THE MODULE'S OWN
 * DOCBLOCK. `finish`/`leave`/`arrive`/`restore` take `Element` because that is
 * what `document.querySelector` answers on the real page, and they reach for
 * exactly three of its members — `animate`, `getAnimations`, `style` — each
 * through a shape that admits its absence (`Deck`, in `../cheer`). A recorder
 * carrying those three is everything they can observe.
 */
function el(shape: Surface): Element {
  return shape as unknown as Element;
}

/** Something with a box and nothing else, for `centreOf`'s one question. */
function boxed(): Element {
  return { getBoundingClientRect: () => ({ left: 10, top: 10, width: 40, height: 20 }) } as unknown as Element;
}

/** The reader asked for less movement, the product's own way of asking. */
function askForLessMotion(): void {
  document.body.classList.add('tasks-reduce-motion');
}

/** A stand-in for the Web Animations API jsdom does not carry. */
type Animatable = { animate?: (keyframes: Keyframe[], options: KeyframeAnimationOptions) => Animation };

function giveTheBrowserWebAnimations(): void {
  (Element.prototype as Animatable).animate = function (): Animation {
    return { onfinish: null, cancel(): void {} } as unknown as Animation;
  };
}

beforeEach(() => {
  document.body.className = '';
  document.body.innerHTML = '';
});

afterEach(() => {
  document.body.className = '';
  document.body.innerHTML = '';
  delete (Element.prototype as Animatable).animate;
});

it("the file's own switch is a no, with no media query involved", () => {
  const doc = { body: { classList: { contains: (c: string) => c === 'tasks-reduce-motion' } } };

  expect(quiet({}, doc)).toBe(true);
});

it("the operating system's answer is a no as well", () => {
  const doc = { body: { classList: { contains: () => false } } };
  const win = { matchMedia: (q: string) => ({ matches: q.includes('reduce') }) };

  expect(quiet(win, doc)).toBe(true);
});

it('neither one asking is not a no', () => {
  const doc = { body: { classList: { contains: () => false } } };
  const win = { matchMedia: () => ({ matches: false }) };

  expect(quiet(win, doc)).toBe(false);
});

it('a browser with no matchMedia has not asked for anything', () => {
  // ⚠️ Silence is not consent to stop. Treating a missing API as "reduce" would
  // switch the feature off for everyone whose browser simply does not report.
  expect(quiet({}, {})).toBe(false);
  expect(quiet(undefined, undefined)).toBe(false);
});

it('the real document this module actually reads is not asking, either', () => {
  // ⚠️ THE ONE `quiet()` CASE THE OLD HARNESS COULD NOT ASK. Every other entry
  // point here reads `quiet(window, document)` off the real globals rather than
  // off a parameter, so every assertion below about a burst or an animation
  // silently depends on this answering false in jsdom.
  expect(quiet(window, document)).toBe(false);
});

it('the words are the keys when this document has no locale installed', () => {
  // ⚠️ THIS IS THE ASSERTION THAT CHANGED SIDES, AND IT IS THE PORT'S ONE
  // BEHAVIOUR CHANGE. `tests/js/tasks-cheer.test.mjs` asserted the opposite —
  // "the words fall back to the real strings, never to a key" — because the
  // vanilla called `window.t(key, englishFallback)`. `window.t` is defined
  // NOWHERE in this application (`layouts/admin.blade.php:82`), so that
  // fallback was not a fallback: it was the only branch that ever ran, and
  // every Italian and Spanish reader was answered in English. The module reads
  // `web/t.ts` now, whose miss answers the KEY — an ugly key on screen is a bug
  // report, a plausible English sentence is a bug nobody reports.
  expect(words()).toEqual([
    'focus_cheer_nice',
    'focus_cheer_one_down',
    'focus_cheer_good',
    'focus_cheer_onwards',
  ]);
});

it('the words come from the page when the page has them', () => {
  const host = globalThis as { PijuT?: (key: string) => string };

  host.PijuT = (key: string) => `said:${key}`;

  try {
    const said = words();

    expect(said[0]).toBe('said:focus_cheer_nice');
    expect(said.length).toBe(4);
  } finally {
    delete host.PijuT;
  }
});

it('four steps in a row are answered four different ways', () => {
  const list = words();

  expect([0, 1, 2, 3, 4].map((n) => praise(n, list))).toEqual([
    'focus_cheer_nice',
    'focus_cheer_one_down',
    'focus_cheer_good',
    'focus_cheer_onwards',
    'focus_cheer_nice',
  ]);
});

it('no words is no word, not a crash', () => {
  expect(praise(3, [])).toBe('');
});

it('a burst is as many pieces as it says', () => {
  expect(spray(feed([0.5]), STEP_FLIGHT).length).toBe(STEP_FLIGHT.count);
  expect(spray(feed([0.5]), DONE_FLIGHT).length).toBe(DONE_FLIGHT.count);
});

it('every piece rises before it falls', () => {
  // ⚠️ THE ARC IS THE DIFFERENCE BETWEEN CONFETTI AND AN EXPLOSION. `dy` is
  // negative — up the screen — and the drop is enough to carry the piece back
  // out through the bottom of its own flight.
  spray(feed([0.1, 0.9, 0.4, 0.7, 0.2, 0.6]), DONE_FLIGHT).forEach((piece) => {
    expect(piece.dy).toBeLessThan(0);
    expect(piece.dy + piece.drop).toBeGreaterThan(0);
  });
});

it('the fan is even and centred, not a clump', () => {
  // With every jitter at the middle of its slice, the pieces are spread from
  // one side of the arc to the other: the first goes left, the last goes right.
  const pieces = spray(feed([0.5]), DONE_FLIGHT);

  expect(pieces[0].dx).toBeLessThan(0);
  expect(pieces[pieces.length - 1].dx).toBeGreaterThan(0);

  const across = pieces.map((piece) => piece.dx);

  for (let i = 1; i < across.length; i++) {
    expect(across[i]).toBeGreaterThan(across[i - 1]);
  }
});

it('a flight stays inside the shape it was given', () => {
  // Nothing may outrun its own reach, its own spin or its own duration —
  // an unbounded piece is one that is still on screen after the reload.
  spray(feed([0, 0.33, 0.66, 0.99]), DONE_FLIGHT).forEach((piece) => {
    expect(Math.hypot(piece.dx, piece.dy)).toBeLessThanOrEqual(DONE_FLIGHT.reach);
    expect(Math.abs(piece.spin)).toBeLessThanOrEqual(DONE_FLIGHT.spin);
    expect(piece.ms).toBeGreaterThan(0);
    expect(piece.ms).toBeLessThanOrEqual(DONE_FLIGHT.ms);
    expect(piece.delay).toBeGreaterThanOrEqual(0);
    expect(piece.delay).toBeLessThanOrEqual(90);
  });
});

it('the colours cycle rather than being drawn at random', () => {
  const tones = spray(feed([0.5]), DONE_FLIGHT).map((piece) => piece.tone);

  expect(tones.slice(0, 5)).toEqual(['accent', 'forest', 'gold', 'brick', 'accent']);
});

it("a step's burst is a fraction of the task's", () => {
  // ⚠️ THE POINT OF THE WHOLE FILE. A step is a stride inside the work and the
  // task is the finish; giving them the same burst turns a screen whose claim
  // is calm into a slot machine.
  expect(STEP_FLIGHT.count * 3).toBeLessThan(DONE_FLIGHT.count);
  expect(STEP_FLIGHT.reach * 3).toBeLessThan(DONE_FLIGHT.reach);
});

it('the page is held for less time than the confetti flies', () => {
  // The reader has seen the burst by then, and the rest of it is not worth
  // waiting for on a screen whose point is momentum.
  expect(DONE_HOLD).toBeGreaterThan(0);
  expect(DONE_HOLD).toBeLessThan(DONE_FLIGHT.ms);
});

it('a step with nothing to measure is left alone', () => {
  // A button with no box and no geometry must be a no-op, not a thrown error
  // inside the `.then` of a write that succeeded.
  expect(() => step(null)).not.toThrow();
  expect(() => step({} as Element)).not.toThrow();
});

it('done answers zero when there is nothing to celebrate with', () => {
  // ⚠️ ZERO IS THE CONTRACT WITH focus.js: it means reload now. Anything else
  // returned from a browser that cannot animate would hold the page back for an
  // animation nobody is being shown.
  expect(done(null)).toBe(0);
  expect(done({} as Element)).toBe(0);
});

it('done answers zero on a browser with no Web Animations at all', () => {
  // jsdom is that browser until `giveTheBrowserWebAnimations()` is called, so
  // this is the same refusal the vanilla made through `if (!node.animate)`.
  expect(done(boxed())).toBe(0);
});

it('done still answers DONE_HOLD when there is a real element to celebrate from', () => {
  // ⚠️ THE REGRESSION THIS GUARDS: `finish`/`leave`/`arrive` sit right beside
  // `done` in this file now, over the same `quiet()` gate — a test proving
  // `done()` itself still returns its own constant, unmoved by any of it.
  giveTheBrowserWebAnimations();

  expect(done(boxed())).toBe(DONE_HOLD);
});

it('done answers zero for a reader who asked for less movement', () => {
  giveTheBrowserWebAnimations();
  askForLessMotion();

  expect(done(boxed())).toBe(0);
});

/**
 * `finish`, `leave`, `arrive` and `restore`: the deck's own motion, replacing
 * the confetti on the focus screen's finish and the dim-and-snap "Show me
 * another" used to be.
 *
 * ⚠️ NONE OF THESE FOUR DRAW A PIECE OR SAY A WORD. They are not a fourth
 * celebration — see the module's own docblock — so there is nothing here about
 * fans, colours or praise; every assertion is about WHICH element got WHICH
 * `animate()` call, for HOW LONG, and WHETHER `quiet()` cancelled it outright.
 *
 * ⚠️ AND THE KEYFRAMES ARE ASSERTED, NOT ONLY THE DURATIONS. Every shape in
 * this section is read off `app.css`'s own resting rules — a lip promoted to
 * exactly the resting position of the lip above it is the whole reason the
 * fresh markup that arrives next does not jump — so a test that pinned the
 * milliseconds and let the transforms drift would be guarding the cheap half.
 * The review that asked for this section caught the durations themselves
 * documented against the wrong Blade rules (`LEAVE_MS` as 220 when the card's
 * transition is `.15s` and the lip's is `.22s`), which numbers alone could
 * never have caught either.
 */

/** Lip 1's resting shape in `app.css`, and lip 2's — the two the deck moves between. */
const LIP_1_REST = { transform: 'translateY(20px) scaleX(0.92)', opacity: 0.5 };
const LIP_2_REST = { transform: 'translateY(10px) scaleX(0.96)', opacity: 0.72 };
const CARD_REST = { transform: 'none', opacity: 1 };

it('finish answers zero and touches nothing when the reader asked for less movement', () => {
  askForLessMotion();

  const card = surface();
  const lip1 = surface();
  const lip2 = surface();

  expect(finish(el(card), [el(lip1), el(lip2)], true)).toBe(0);
  expect(card.calls.length).toBe(0);
  expect(lip1.calls.length).toBe(0);
  expect(lip2.calls.length).toBe(0);
});

it('finish answers zero when there is no card, or a card that cannot animate', () => {
  expect(finish(null, [], true)).toBe(0);
  expect(finish({} as Element, [], true)).toBe(0);
});

it('finish fades the card alone, moving nothing, when there is no deck under it', () => {
  // ⚠️ NO TRANSFORM AT ALL ON THIS ONE. The last task has nothing to be filed
  // BEHIND, so a card that drifted anywhere would be drifting toward a deck
  // that is not there; opacity is the whole animation.
  const card = surface();
  const lip1 = surface();
  const lip2 = surface();

  const hold = finish(el(card), [el(lip1), el(lip2)], false);

  expect(hold).toBe(300);
  expect(card.calls.length).toBe(1);
  expect(card.calls[0].options.duration).toBe(300);
  expect(card.calls[0].keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
  expect(lip1.calls.length).toBe(0);
  expect(lip2.calls.length).toBe(0);
});

it('finish lifts and travels the card and promotes both lips when there is a deck under it', () => {
  const card = surface();
  const lip1 = surface();
  const lip2 = surface();

  const hold = finish(el(card), [el(lip1), el(lip2)], true);

  // ⚠️ THE HOLD IS THE CARD'S OWN DURATION, the longer of the two animations
  // this call starts (440 against the lips' 120 + 220 = 340).
  expect(hold).toBe(440);
  expect(card.calls.length).toBe(1);
  expect(card.calls[0].options.duration).toBe(440);
  expect(card.calls[0].options.fill).toBe('forwards');

  expect(lip1.calls.length).toBe(1);
  expect(lip2.calls.length).toBe(1);
  // Starting once the card actually starts leaving its slot, not from zero.
  expect(lip1.calls[0].options.delay).toBe(120);
  expect(lip2.calls[0].options.delay).toBe(120);
  // `.tasks-focus-lip`'s own `transition: transform .22s ease, opacity .22s ease`.
  expect(lip1.calls[0].options.duration).toBe(220);
  expect(lip2.calls[0].options.duration).toBe(220);
});

it('the finish card is a wind-up and a travel, and the wind-up ends where it says it does', () => {
  const card = surface();

  finish(el(card), [], true);

  const [rest, lift, gone] = card.calls[0].keyframes;

  expect(card.calls[0].keyframes.length).toBe(3);
  expect(rest.transform).toBe('none');
  expect(rest.opacity).toBe(1);

  // ⚠️ THE OFFSET IS THE LIFT'S SHARE OF THE WHOLE, not a round number
  // somebody typed: 120 of the 440 this one `animate()` call covers. A middle
  // keyframe placed anywhere else is a different animation wearing the same
  // duration.
  expect(lift.offset).toBe(120 / 440);
  expect(lift.opacity).toBe(1);
  expect(String(lift.transform)).toContain('translateY(-6px)');

  expect(gone.opacity).toBe(0);
});

it('the finish card travels up and to the right, and tilts two degrees doing it', () => {
  // ⚠️ FILED, NOT DROPPED. Positive x and negative y send the card toward the
  // corner rather than off the bottom of the screen, and the rotation is a
  // tilt: past a couple of degrees a card starts to look thrown.
  const card = surface();

  finish(el(card), [], true);

  const travelled = String(card.calls[0].keyframes[2].transform);
  const measured = /translate\((-?\d+)px,\s*(-?\d+)px\)/.exec(travelled);

  expect(measured).not.toBeNull();
  expect(Number(measured?.[1])).toBeGreaterThan(0);
  expect(Number(measured?.[2])).toBeLessThan(0);
  expect(travelled).toContain('rotate(2deg)');
});

it('a promoted lip lands on exactly the resting shape of the lip above it', () => {
  // ⚠️ THE WHOLE REASON THE FRESH MARKUP DOES NOT JUMP. Lip 2 travels to the
  // CARD's rest because it is the one about to be the card; lip 1 travels to
  // lip 2's rest because it is the one about to be lip 2. Read off `app.css`'s
  // `.tasks-focus.is-leaving .tasks-focus-lip:nth-of-type(1|2)`.
  const lip1 = surface();
  const lip2 = surface();

  finish(el(surface()), [el(lip1), el(lip2)], true);

  expect(lip1.calls[0].keyframes).toEqual([LIP_1_REST, LIP_2_REST]);
  expect(lip2.calls[0].keyframes).toEqual([LIP_2_REST, CARD_REST]);
});

it('finish sets pointer-events none on the card for the duration', () => {
  const card = surface();

  finish(el(card), [], true);

  expect(card.style.pointerEvents).toBe('none');
});

it('finish tolerates missing lips, one at a time or altogether', () => {
  const card = surface();

  expect(() => finish(el(card), [null, null], true)).not.toThrow();
  expect(() => finish(el(card), null, true)).not.toThrow();
  expect(() => finish(el(card), [el(surface()), null], true)).not.toThrow();
});

it('leave slides the card left and promotes the lips with no delay', () => {
  const card = surface();
  const lip1 = surface();
  const lip2 = surface();

  const hold = leave(el(card), [el(lip1), el(lip2)]);

  // ⚠️ THE HOLD IS THE LIP'S 220, NOT THE CARD'S 150. The arriving card is
  // drawn to SNAP to the promoted lip's resting shape, so reloading while that
  // promotion is still 70ms from finishing would land the snap on a moving
  // target. A hold must never be shorter than a promotion meant to be over.
  expect(hold).toBe(220);
  expect(card.calls.length).toBe(1);
  // `.tasks-focus-card`'s own `transition: opacity .15s ease, transform .15s
  // ease`, and `focus.js`'s own `LEAVE_MS`.
  expect(card.calls[0].options.duration).toBe(220);
  expect(card.calls[0].options.fill).toBe('forwards');

  // ⚠️ DOWN AND SMALLER, THE OPPOSITE OF `finish`'s UP AND OUT. This card is
  // not finished — it is being put back.
  expect(card.calls[0].keyframes).toEqual([
    { transform: 'none', opacity: 1 },
    { transform: 'translateX(-100%)', opacity: 0 },
  ]);

  // ⚠️ NO WIND-UP: unlike `finish`, there is no lift for the lips to wait for.
  expect(lip1.calls[0].options.delay).toBe(0);
  expect(lip2.calls[0].options.delay).toBe(0);
  expect(lip1.calls[0].keyframes).toEqual([LIP_1_REST, LIP_2_REST]);
  expect(lip2.calls[0].keyframes).toEqual([LIP_2_REST, CARD_REST]);
});

it('leave sets pointer-events none on the card, exactly as finish does', () => {
  // ⚠️ THE REGRESSION THIS GUARDS. `finish` set it and `leave` did not, so the
  // card the reader had just asked to be shown past stayed clickable for the
  // whole swap — and Done pressed on it would have closed the task they were
  // skipping.
  const card = surface();

  leave(el(card), []);

  expect(card.style.pointerEvents).toBe('none');
});

it('leave answers zero and touches nothing when the reader asked for less movement', () => {
  askForLessMotion();

  const card = surface();
  const lip1 = surface();
  const lip2 = surface();

  expect(leave(el(card), [el(lip1), el(lip2)])).toBe(0);
  expect(card.calls.length).toBe(0);
  expect(lip1.calls.length).toBe(0);
  expect(lip2.calls.length).toBe(0);
  expect(card.style.pointerEvents).toBe(undefined);
});

it('leave answers zero when there is no card, or a card that cannot animate', () => {
  expect(leave(null, [])).toBe(0);
  expect(leave({} as Element, [])).toBe(0);
});

it("arrive slides the card in from the right", () => {
  // ⚠️ THE FIRST KEYFRAME *IS* THE SNAP — nothing draws the card that way
  // beforehand. It only reads as one because `Focus.tsx` calls this from a
  // `useLayoutEffect`, before the browser has painted the mount.
  const card = surface();
  const lip1 = surface();
  const lip2 = surface();

  expect(arrive(el(card), [el(lip1), el(lip2)])).toBe(undefined);

  expect(card.calls.length).toBe(1);
  expect(card.calls[0].keyframes).toEqual([{ transform: 'translateX(100%)', opacity: 0 }, CARD_REST]);
  expect(card.calls[0].options.duration).toBe(280);

  // ⚠️ `fill: 'none'`, UNLIKE EVERY OTHER CALL IN THIS SECTION. This card is
  // not about to be unmounted — it is what the reader is about to look at — so
  // the animation gets out of the way and leaves the view's own resting styles
  // in charge.
  expect(card.calls[0].options.fill).toBe('none');

  // The lips only fade in: they are the same two blank shapes they always are.
  expect(lip1.calls[0].keyframes).toEqual([{ opacity: 0 }, { opacity: 0.5 }]);
  expect(lip2.calls[0].keyframes).toEqual([{ opacity: 0 }, { opacity: 0.72 }]);
});

it('arrive does nothing at all when the reader asked for less movement — the card is simply at rest', () => {
  askForLessMotion();

  const card = surface();
  const lip1 = surface();
  const lip2 = surface();

  arrive(el(card), [el(lip1), el(lip2)]);

  expect(card.calls.length).toBe(0);
  expect(lip1.calls.length).toBe(0);
  expect(lip2.calls.length).toBe(0);
});

it("arrive tolerates the empty state's own empty deck", () => {
  const card = surface();

  expect(() => arrive(el(card), [])).not.toThrow();
  expect(card.calls.length).toBe(1);
});

it('arrive tolerates a missing card', () => {
  expect(() => arrive(null, [null, null])).not.toThrow();
});

it('restore cancels every held animation and gives the card back', () => {
  // ⚠️ THE ONLY WAY OUT OF `fill: 'forwards'`. `finish` and `leave` both END at
  // `opacity: 0` and hold it — right while a visit is on its way, and a blank
  // frozen page if that visit never lands. Cancelling is what drops the held
  // value; clearing `pointerEvents` is what gives the card back.
  const card = surface();
  const lip1 = surface();
  const lip2 = surface();

  leave(el(card), [el(lip1), el(lip2)]);

  expect(card.getAnimations().length).toBe(1);
  expect(card.style.pointerEvents).toBe('none');

  restore(el(card), [el(lip1), el(lip2)]);

  expect(card.getAnimations().length).toBe(0);
  expect(lip1.getAnimations().length).toBe(0);
  expect(lip2.getAnimations().length).toBe(0);
  expect(card.style.pointerEvents).toBe('');
});

it('restore answers nothing, and is a no-op over a deck nothing was ever drawn on', () => {
  // The reader who asked for less movement got no animation to cancel and no
  // `pointerEvents` to clear: the failure path is the same code for both.
  const card = surface();

  expect(restore(el(card), [el(surface()), el(surface())])).toBe(undefined);
  expect(card.calls.length).toBe(0);
  expect(card.style.pointerEvents).toBe('');
});

it('restore tolerates a missing card, missing lips and an element with no getAnimations', () => {
  expect(() => restore(null, null)).not.toThrow();
  expect(() => restore(null, [null, null])).not.toThrow();
  expect(() => restore({} as Element, [{} as Element, {} as Element])).not.toThrow();
});

it('nothing on this document is called TasksCheer any more', () => {
  // ⚠️ THE PORT'S CENTRAL CLAIM, AND THE ONE THING NO OTHER TEST HERE WOULD
  // CATCH. `resources/js/app/cheer.js` published fifteen members on
  // `window.TasksCheer` and `seams.ts` read them back; the drag port kept its
  // own global because two vanilla modules take names off it at evaluation
  // time, and NOTHING reads this one. Importing this module must leave the
  // window exactly as it found it — a shim added back "just in case" is a
  // second door into animation code, and this is the assertion that refuses it.
  expect((window as { TasksCheer?: unknown }).TasksCheer).toBe(undefined);
});


it('reverses the carousel motion when returning to the previous card', () => {
  const outgoing = surface(), incoming = surface();
  leave(el(outgoing), [], -1);
  arrive(el(incoming), [], -1);
  expect(outgoing.calls[0].keyframes).toEqual([CARD_REST, { transform: 'translateX(100%)', opacity: 0 }]);
  expect(incoming.calls[0].keyframes).toEqual([{ transform: 'translateX(-100%)', opacity: 0 }, CARD_REST]);
});


it('continues a released drag from its current position instead of jumping to rest', () => {
  const card = surface();
  card.style.transform = 'translateX(-123px)';
  leave(el(card), [], 1);
  expect(card.calls[0].keyframes[0]).toEqual({ transform: 'translateX(-123px)', opacity: 1 });
});
