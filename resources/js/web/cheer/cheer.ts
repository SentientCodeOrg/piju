/**
 * The moments this file is allowed to celebrate.
 *
 * ⚠️ THREE OF THEM, AND THE FILE IS NOT TAKING MORE. A sub-task closed on the
 * focus screen, the focus screen's task itself, and the day closed on the
 * planner. Everything else in here finishes work too — a tick box on a board
 * closes forty tasks an afternoon — and a file that cheered all of it would
 * be cheering nothing. These three are the ones somebody sat down to.
 *
 * ⚠️ `finish`/`leave`/`arrive`/`restore` ARE NOT A FOURTH MOMENT. They are
 * the focus screen's OWN finish (the second of the three above) redrawn as a card
 * scaling and travelling instead of confetti, plus the plain deck motion for
 * "Show me another" — a card put back rather than filed — and for whatever
 * arrives next either way. No burst, no word, nothing in `TONES`: this is the
 * choreography `app.css` drew for the Blade swap (`.tasks-focus-lip`,
 * `.is-leaving`, `.is-arriving`), reproduced in the Web Animations API because
 * `done()`'s confetti is being retired on this one screen and the deck move it
 * is retired IN FAVOUR OF has to exist somewhere. `restore()` is the fourth
 * of them and celebrates nothing at all: it is how a page whose visit never
 * landed gets its card back.
 *
 * ⚠️ SIZE IS THE WHOLE DESIGN HERE, AND THE TWO ARE DELIBERATELY UNEQUAL. A
 * step is a stride inside the work and gets a stride's worth of acknowledgement
 * — a few sparks off the tick and one word that rises and goes. A finish gets
 * confetti. Giving a step the same burst would turn a screen whose entire claim
 * is calm into a slot machine, and a burst that fires four times in a minute is
 * not a reward, it is weather.
 *
 * ⚠️ IT FIRES ON A WRITE THAT LANDED, NEVER ON A PRESS. Every entry point is
 * called from inside the `.then` of a post that has already been checked —
 * celebrating optimistically would mean a screen throwing a party over work the
 * server refused.
 *
 * ⚠️ AND THE STYLESHEET CANNOT TURN THIS OFF, WHICH IS WHY `quiet()` EXISTS.
 * tasks.css carries a universal reduced-motion reset — `animation-duration:
 * .01ms !important` on every element under `body.tasks-page` and under the
 * product's own `body.tasks-reduce-motion` switch — and it reaches CSS
 * animations only. A Web Animation has its own timing and that `!important`
 * never touches it, so a file that moves things this way has to ask the
 * question itself or it is precisely the file that ignores the setting.
 *
 * ⚠️ ONE LAYER, FIXED, ON THE BODY, POINTER-EVENTS NONE. Pieces drawn inside
 * the card would be clipped by it and would move the steps under the reader's
 * cursor; drawn here they cost the page no layout at all — and they are over
 * the day-close drawer rather than behind it, which pieces parented to the page
 * could not be. The colours carry literal fallbacks because the Dispatch tokens
 * are declared on the shell rather than on `:root`, and this element is a
 * sibling of it.
 *
 * ⚠️ AND IT IS A MODULE, NOT A SCRIPT, AND NOTHING PUBLISHES IT ON `window`.
 * This was `resources/js/app/cheer.js`, an IIFE handed `window` and `document`
 * that wrote one `window.TasksCheer` at the bottom; Phase 8 ported it, and
 * nothing in `resources/js/app/` ever read that global, so the global went with
 * the port rather than surviving it as a shim. The three React hosts reach
 * these functions through `./load`, which holds the one dynamic `import()` and
 * the "has it landed yet" answer they used to ask `window` for — see that
 * file's own docblock for why the chunk is still lazy and why the answer has
 * to be readable synchronously.
 */

import { t } from '../t';

/* The layer, and the two flights. Milliseconds, pixels, degrees. */
const LAYER_CLASS = 'tasks-cheer-layer';

/**
 * A burst's whole shape: how many pieces, how wide the fan, how far and how
 * long they travel. Two of these exist and the gap between them IS the design
 * — see this file's own docblock on size.
 */
export interface Flight {
  count: number;
  spread: number;
  reach: number;
  drop: number;
  ms: number;
  spin: number;
}

/** Where one piece goes, and what it looks like going there. */
export interface Piece {
  dx: number;
  dy: number;
  drop: number;
  spin: number;
  ms: number;
  delay: number;
  tone: string;
  round: boolean;
}

/** A point in VIEWPORT coordinates — which is what the layer is measured in. */
interface Point {
  x: number;
  y: number;
}

/**
 * A card or a lip, read through the three DOM features `lib.dom` will not let
 * this file ask about.
 *
 * ⚠️ `animate` AND `getAnimations` ARE DECLARED ON EVERY `Element` (it extends
 * `Animatable`) AND `style` ON NONE OF THEM (it is `HTMLElement`'s) — and all
 * three reads are the behaviour rather than a formality. `finish()` and
 * `leave()` answer zero rather than throwing on a browser with no Web
 * Animations, `restore()` walks whatever it is handed, and every caller finds
 * these nodes with `document.querySelector`, which answers `Element`.
 */
type Deck = {
  animate?: (keyframes: Keyframe[], options: KeyframeAnimationOptions) => Animation;
  getAnimations?: () => Animation[];
  style?: { pointerEvents: string; transform?: string };
};

/**
 * Anything this file measures, read through a shape that admits a missing
 * `getBoundingClientRect` — `lib.dom` declares it on every `Element`, and
 * "a button with no geometry is a no-op, not a thrown error inside the `.then`
 * of a write that succeeded" is this file's oldest rule about it.
 */
type MaybeBox = {
  getBoundingClientRect?: () => { left: number; top: number; width: number; height: number };
} | null;

export const STEP_FLIGHT: Flight = { count: 7, spread: 1.5, reach: 46, drop: 26, ms: 620, spin: 240 };
export const DONE_FLIGHT: Flight = { count: 42, spread: 2.4, reach: 300, drop: 420, ms: 1150, spin: 720 };

/* ⚠️ SHORTER THAN THE CONFETTI ON PURPOSE. This is how long the caller
   holds the page back before reloading, and the reader is on a screen whose
   point is momentum: they have seen the burst by here, and the rest of it
   flying is not worth a second of waiting for the next task. */
export const DONE_HOLD = 850;

const TONES = ['accent', 'forest', 'gold', 'brick'];

/* ⚠️ THE WORD IS NUDGED OFF THE TICK, THE SPARKS ARE NOT. Both want to come
   from the box the reader pressed, but the box sits hard against the left
   edge of the card and a word centred on it hangs half of itself out over
   the page. This is roughly the gap plus the icon: far enough that the word
   rises over the start of the step's own title, near enough that it still
   plainly belongs to that row. */
export const WORD_NUDGE = 34;

/* Which word the next finished step gets. It counts within one visit,
   because the page does not reload under a step. */
let said = 0;

/**
 * Whether this reader has asked for less movement, either way of asking.
 *
 * ⚠️ THE OS ANSWER AND THE IN-APP ANSWER, and the in-app one is not
 * decoration: `prefers-reduced-motion` is a setting plenty of people cannot
 * change on a managed machine, which is the reason the product has a switch
 * of its own. Either one is a no.
 *
 * ⚠️ IT STILL TAKES ITS WINDOW AND ITS DOCUMENT rather than reading the two
 * globals it is always handed. They were the IIFE's own parameters and every
 * caller in this file passes `window, document`; the arguments are what let a
 * test ask the question over a document it built itself, which is the only
 * way to ask it at all — `matchMedia` cannot be made to answer `true` in
 * jsdom.
 */
export function quiet(
  win: { matchMedia?: (query: string) => { matches: boolean } } | null | undefined,
  doc: { body?: { classList?: { contains(name: string): boolean } | null } | null } | null | undefined,
): boolean {
  const body = doc && doc.body;

  if (body && body.classList && body.classList.contains('tasks-reduce-motion')) {
    return true;
  }

  // A browser without matchMedia has not said no, so it is not one.
  if (!win || !win.matchMedia) {
    return false;
  }

  return !!win.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The words a finished step is answered with, in the reader's language.
 *
 * ⚠️ AND IN THE READER'S LANGUAGE IS NEW. This read `win.t(key, fallback)` and
 * carried the four English sentences as fallbacks, because "`window.t` returns
 * the KEY when a view was not given its translations, and a key is truthy" —
 * except that `window.t` is defined NOWHERE in this application
 * (`layouts/admin.blade.php:82`, `lang/store.js`'s own docblock), so the
 * fallback was not a fallback: it was the only branch that ever ran, and every
 * Italian and Spanish reader has been told "Nice." in English. `PijuT` is the
 * translator this product actually has, `web/t.ts` is how the React tree reads
 * it, a miss answers the KEY, and all four keys are in the `js` group of all
 * three locales.
 */
export function words(): string[] {
  const stock = ['focus_cheer_nice', 'focus_cheer_one_down', 'focus_cheer_good', 'focus_cheer_onwards'];

  return stock.map(function (key) {
    return t(key);
  });
}

/**
 * The word for the nth finished step of this visit.
 */
export function praise(n: number, list: readonly string[]): string {
  if (!list.length) {
    return '';
  }

  return list[Math.abs(n) % list.length];
}

/**
 * Where one piece goes.
 *
 * ⚠️ AN EVEN FAN, JITTERED INSIDE ITS OWN SLICE. Pure randomness clumps —
 * forty pieces land as three clots and a gap — and an even fan with no
 * jitter reads as a dial being drawn. Each piece owns one slice of the arc
 * and is placed somewhere in it.
 *
 * ⚠️ UP FIRST, THEN PAST THE START. `dy` is negative and `drop` is bigger
 * than it: the piece rises, slows, and falls out of the bottom of the
 * flight, which is the only part of this that reads as confetti rather than
 * as an explosion.
 */
export function flight(index: number, count: number, random: () => number, shape: Flight): Piece {
  const slice = shape.spread / count;
  // Straight up is -π/2; the fan is centred on it.
  const angle = -(Math.PI / 2) - shape.spread / 2 + slice * (index + random());
  const distance = shape.reach * (0.55 + random() * 0.45);

  return {
    dx: Math.cos(angle) * distance,
    dy: Math.sin(angle) * distance,
    drop: shape.drop * (0.6 + random() * 0.7),
    spin: (random() * 2 - 1) * shape.spin,
    ms: Math.round(shape.ms * (0.75 + random() * 0.25)),
    delay: Math.round(random() * 90),
    tone: TONES[index % TONES.length],
    round: index % 3 === 0,
  };
}

/**
 * A whole burst.
 */
export function spray(random: () => number, shape: Flight): Piece[] {
  const pieces: Piece[] = [];
  let i;

  for (i = 0; i < shape.count; i++) {
    pieces.push(flight(i, shape.count, random, shape));
  }

  return pieces;
}

/**
 * The one layer everything is drawn into, made on first use.
 */
function layer(): Element | null {
  // ⚠️ TWO FEATURE DETECTS `lib.dom` CALLS IMPOSSIBLE, KEPT BECAUSE THEY ARE
  // THE BEHAVIOUR. It declares `document.body` a non-null `HTMLElement` and
  // `createElement` always present, and a document parsed no further than its
  // `<head>` satisfies neither; the two lines below are exactly the guard the
  // vanilla carried. Read through a shape that admits their absence.
  const host: { body?: HTMLElement | null; createElement?: (tag: string) => HTMLElement } = document;

  if (!host.body || !host.createElement) {
    return null;
  }

  const found = document.querySelector('.' + LAYER_CLASS);

  if (found) {
    return found;
  }

  const made = host.createElement('div');

  made.className = LAYER_CLASS;
  made.setAttribute('aria-hidden', 'true');
  host.body.appendChild(made);

  return made;
}

/**
 * Take a node away once, whichever of the two things gets there first.
 *
 * ⚠️ A TIMER BESIDE `onfinish`, because an animation on a hidden tab can be
 * paused indefinitely and a page left in another window for an hour must
 * not come back holding four hundred abandoned pieces.
 */
function sweep(node: Element, animation: Animation | null, after: number): void {
  let gone = false;
  const drop = function (): void {
    if (gone) {
      return;
    }

    gone = true;

    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
  };

  if (animation) {
    animation.onfinish = drop;
  }

  window.setTimeout(drop, after);
}

/**
 * The middle of an element, in viewport coordinates — which is what the
 * layer is measured in, so no scroll offset belongs here.
 */
function centreOf(element: MaybeBox): Point | null {
  if (!element || !element.getBoundingClientRect) {
    return null;
  }

  const box = element.getBoundingClientRect();

  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/**
 * Throw one burst from a point.
 */
function burst(at: Point, shape: Flight): void {
  const into = layer();

  if (!into) {
    return;
  }

  spray(Math.random, shape).forEach(function (piece) {
    const node = document.createElement('span');

    node.className =
      'tasks-cheer-piece tasks-cheer-piece--' + piece.tone + (piece.round ? ' is-round' : '');
    node.style.left = at.x + 'px';
    node.style.top = at.y + 'px';
    into.appendChild(node);

    const animation = node.animate(
      [
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
        {
          transform:
            'translate(' + piece.dx * 0.62 + 'px, ' + piece.dy + 'px) ' + 'rotate(' + piece.spin * 0.5 + 'deg)',
          opacity: 1,
          offset: 0.45,
        },
        {
          transform:
            'translate(' + piece.dx + 'px, ' + (piece.dy + piece.drop) + 'px) ' + 'rotate(' + piece.spin + 'deg)',
          opacity: 0,
        },
      ],
      {
        duration: piece.ms,
        delay: piece.delay,
        easing: 'cubic-bezier(.15,.6,.4,1)',
        fill: 'forwards',
      },
    );

    sweep(node, animation, piece.ms + piece.delay + 400);
  });
}

/**
 * One word, rising off the point it belongs to — or standing still where
 * the reader has asked for less movement.
 */
function say(at: Point, text: string, still: boolean): void {
  const into = layer();

  if (!into || !text) {
    return;
  }

  const node = document.createElement('span');

  node.className = 'tasks-cheer-word';
  node.textContent = text;
  node.style.left = at.x + 'px';
  node.style.top = at.y + 'px';
  into.appendChild(node);

  // ⚠️ `animate` IS NON-OPTIONAL ON EVERY `Element` IN `lib.dom` AND THE CHECK
  // IS STILL THE BEHAVIOUR: a browser with no Web Animations gets the still
  // version below rather than a thrown call. Read through a shape that admits
  // its absence, the same narrowing `Deck` above is about.
  const drawn: { animate?: (keyframes: Keyframe[], options: KeyframeAnimationOptions) => Animation } = node;

  // ⚠️ THE STILL VERSION IS NOT "NOTHING". Somebody who has asked for less
  // motion has asked about movement, not about being told their work
  // registered — so the word is placed where it would have risen to and
  // simply taken away again.
  if (still || !drawn.animate) {
    node.style.transform = 'translate(-50%, -26px)';
    node.style.opacity = '1';
    sweep(node, null, 1200);

    return;
  }

  const animation = drawn.animate(
    [
      { transform: 'translate(-50%, 0)', opacity: 0 },
      { transform: 'translate(-50%, -16px)', opacity: 1, offset: 0.25 },
      { transform: 'translate(-50%, -34px)', opacity: 0 },
    ],
    { duration: 1100, easing: 'ease-out', fill: 'forwards' },
  );

  sweep(node, animation, 1400);
}

/**
 * A sub-task just closed.
 *
 * ⚠️ THE TICK, NOT THE ROW. The sparks come off the box the reader pressed,
 * which is the thing that changed; a burst from the middle of a row would
 * fire from wherever the title happened to end.
 *
 * @param button The step's own button.
 */
export function step(button: Element | null): void {
  // ⚠️ `querySelector` IS NON-OPTIONAL ON `Element` (`ParentNode`) AND THE
  // CHECK IS THE BEHAVIOUR — see `MaybeBox` above for the same story about
  // `getBoundingClientRect`.
  const pressed: { querySelector?: (selectors: string) => Element | null } | null = button;
  const box = pressed && pressed.querySelector ? pressed.querySelector('i') : null;
  const at = centreOf(box || button);

  if (!at) {
    return;
  }

  const still = quiet(window, document);

  if (!still) {
    burst(at, STEP_FLIGHT);
  }

  say({ x: at.x + WORD_NUDGE, y: at.y - 4 }, praise(said, words()), still);
  said += 1;
}

/**
 * A finish: the focus screen's task, or a day closed on the planner.
 *
 * ⚠️ IT ANSWERS WITH THE PAUSE THE CALLER OWES THE ANIMATION, rather than
 * taking the page away itself. Focus reloads afterwards — that reload is
 * what carries the skip list forward — and a second file navigating would
 * be two opinions about when a screen stops being about a task. A caller
 * with nothing to navigate to, like the day-close drawer, ignores the
 * number and lets the burst play over a window that is staying put.
 *
 * @param button The button that was pressed.
 * @returns Milliseconds to hold the page for. Zero means go now.
 */
export function done(button: Element | null): number {
  const at = centreOf(button);

  if (!at || quiet(window, document)) {
    return 0;
  }

  const node = document.createElement('span');
  // The same `lib.dom` narrowing `say()` above explains, for the same detect.
  const drawn: { animate?: (keyframes: Keyframe[], options: KeyframeAnimationOptions) => Animation } = node;

  // No confetti without Web Animations, and no wait for it either.
  if (!drawn.animate) {
    return 0;
  }

  burst(at, DONE_FLIGHT);

  return DONE_HOLD;
}

/* ── The deck: filing a card away, and the one arriving after it. ──────
   ────────────────────────────────────────────────────────────────────
   `FocusView.tsx` draws the card and its two blank lips with plain inline
   styles — no CSS class carries a resting or a travelling shape the way
   `.tasks-focus-card`/`.tasks-focus-lip` did — so every number below is
   read off `app.css` (the exact rule is named beside each one) and off
   `focus.js`'s `swapTo()`, not invented for this file. */

/* ⚠️ THE LIFT IS SHORT BECAUSE IT IS A WIND-UP, NOT THE MOVE. A card that
   started travelling from a dead stop read as teleporting on the first
   build; 120ms of "the card notices it is leaving" before 320ms of
   actually leaving is the whole difference, and it is why `finish()`
   is one `animate()` call with two keyframe segments rather than a
   constant speed for 440ms.

   ⚠️ AND THESE TWO ARE THE ONLY NUMBERS HERE BLADE DID NOT ALREADY OWN.
   Blade's finish was confetti and a reload — no card ever travelled — so
   there is no rule in `app.css` to read them off. They are new, and they
   are named as new rather than dressed up as a port. */
const FINISH_LIFT_MS = 120;
const FINISH_TRAVEL_MS = 320;
const FINISH_MS = FINISH_LIFT_MS + FINISH_TRAVEL_MS;

/* The last task's own finish: nothing to file the card BEHIND, so it does
   not travel toward a deck that is not there — it simply goes.

   ⚠️ 300ms IS DELIBERATELY UNDER THE 350–450 BAND THE OTHER TWO SIT IN,
   because there is nothing to watch land. A travel earns its length from
   the eye following the card to the deck; a fade that ends where it began
   held any longer is just the reader waiting. */
const FINISH_FADE_MS = 300;

/* `.tasks-focus-card { transition: opacity .15s ease, transform .15s
   ease }` — the CARD's own leave, and the same 150 `focus.js` waited out
   under its own `LEAVE_MS` before writing the answer in. */
const LEAVE_MS = 220;

/* `.tasks-focus-lip { transition: transform .22s ease, opacity .22s ease
   }` — the LIP's own promotion, which is a longer rule than the card's
   and always was. See `promote()`. */
const LIP_PROMOTE_MS = 220;

/* The same `.tasks-focus-card` transition as `LEAVE_MS`, played in the
   other direction: Blade removed `.is-arriving` one frame later and let
   that 150ms rule carry the card from the lip's shape to its own. */
const ARRIVE_MS = 280;

/* ⚠️ THE HOLD A `leave()` OWES IS THE LIP'S, NOT THE CARD'S. The card is
   gone after 150ms but the promotion under it runs 220, and the arriving
   card is drawn to SNAP to the promoted lip's resting shape (`arrive()`);
   reloading at 150 would land the new card on a lip still 70ms short of
   the shape it is supposed to be matching, and the snap — the one thing
   that makes this read as "the one underneath came forward" — would land
   on a moving target. The hold must never be shorter than a promotion
   that is meant to be finished when the page changes.

   `finish()` needs no such maximum: its lips start at 120 and run 220,
   ending at 340, comfortably inside the card's own 440. */
const LEAVE_HOLD_MS = Math.max(LEAVE_MS, LIP_PROMOTE_MS);

/**
 * Promote both lips one slot, the way `finish()` and `leave()` both need.
 *
 * ⚠️ THE SHAPES ARE `app.css`'S `nth-of-type(1)`/`nth-of-type(2)` RESTING
 * VALUES, READ BACKWARDS. Lip 2 travels to the CARD's own rest (`opacity:
 * 1`, no transform) because it is the one about to BE the card; lip 1
 * travels to lip 2's rest (`translateY(10px) scaleX(.96)`, `.72`) because
 * it is the one about to be lip 2. A promoted lip lands on exactly the
 * resting position of the lip above it, Blade's own rule
 * (`.tasks-focus.is-leaving .tasks-focus-lip:nth-of-type(1|2)`), so the
 * fresh markup that follows — new card, new lips at rest — cannot make
 * anything jump.
 *
 * ⚠️ `fill: 'forwards'`, BECAUSE BOTH LIPS ARE ABOUT TO BE UNMOUNTED. The
 * page this promotion plays on is either about to be filed away
 * (`finish`) or put back (`leave`); either way `router.visit` remounts
 * the whole screen once the hold elapses (§13's own review found this:
 * "Inertia remounts the page per visit"), which is what takes these two
 * elements away rather than this function. A visit that never lands —
 * refused, cancelled, offline — is what `restore()` is for.
 *
 * @param lips [lip1, lip2] — nulls tolerated, and a missing lip is simply
 *        not animated, never a thrown error.
 * @param delay Milliseconds before the promotion starts —
 *        `FINISH_LIFT_MS` in `finish()`, where the lips wait for the card
 *        to start actually leaving its slot; zero in `leave()`, where the
 *        card has no wind-up to wait for.
 */
function promote(lips: ReadonlyArray<Element | null> | null, delay: number): void {
  const lip1: Deck | null = lips ? lips[0] : null;
  const lip2: Deck | null = lips ? lips[1] : null;

  if (lip2 && lip2.animate) {
    lip2.animate(
      [
        { transform: 'translateY(10px) scaleX(0.96)', opacity: 0.72 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: LIP_PROMOTE_MS, delay: delay, easing: 'ease', fill: 'forwards' },
    );
  }

  if (lip1 && lip1.animate) {
    lip1.animate(
      [
        { transform: 'translateY(20px) scaleX(0.92)', opacity: 0.5 },
        { transform: 'translateY(10px) scaleX(0.96)', opacity: 0.72 },
      ],
      { duration: LIP_PROMOTE_MS, delay: delay, easing: 'ease', fill: 'forwards' },
    );
  }
}

/**
 * ⚠️ `style` IS `HTMLElement`'S AND NOT `Element`'S, AND THESE TWO SET IT
 * WITHOUT ASKING — which is what the vanilla did and what this keeps. The
 * runtime guarantee is the line above each of the two calls: a node that has
 * just answered `animate` is a real element, and every real element carries a
 * `style`. A shape with the one and not the other threw here before this port
 * and throws here after it. `restore()` is the function that walks whatever it
 * is handed, and it is the one that asks.
 */
type Pressable = { style: { pointerEvents: string } };

/**
 * The focus screen's task, done: "the deck files the card" — replacing
 * the confetti `done()` threw here until now.
 *
 * ⚠️ WHY THIS IS NOT `done()`. `done()` is a burst thrown FROM the
 * pressed element without moving it, shared with the planner's day-close
 * drawer, which is going nowhere and has no deck under it. This screen's
 * finish moves the card itself — scales it, travels it off, promotes the
 * lips under it — which is a different animation for a different
 * screen, not a second opinion about the same one; `done()` stays exactly
 * as it was for Plan's own drawer to keep calling.
 *
 * ⚠️ `more` DECIDES THE SHAPE, NOT THE PRESENCE OF `lips`. A caller that
 * passed two real elements while `more` reads false gets the plain fade —
 * `FocusView` only draws the lips when `more` is true in the first place,
 * but the boolean is the single source of truth here exactly as it is
 * there (`FocusProps.more`'s own docblock: "A BOOLEAN, NEVER A COUNT").
 *
 * ⚠️ AND THE FADE MOVES NOTHING AT ALL — no `translateY`, no `scale`. The
 * last task has no deck to be filed behind, so a card that drifted
 * anywhere would be drifting toward nothing; opacity alone is the whole
 * animation, over `FINISH_FADE_MS`.
 *
 * ⚠️ `pointerEvents` IS SET DIRECTLY, HERE AND IN `leave()` BOTH. The
 * surface `Focus.tsx` puts `is-leaving` on carries `pointer-events: none`
 * from `app.css` — but only where that stylesheet's `.tasks-focus` rules
 * are actually loaded, and never for a keyboard: Return on a focused
 * `Pressable` does not hit-test. The flags in `Focus.tsx` are what
 * actually stop a second act; this line is the belt beside them, so a
 * card sailing across the screen for 440ms is not clickable underneath a
 * fast second press. `restore()` is the only thing that clears it.
 *
 * @param card The card element (`[data-testid="focus-card"]`).
 * @param lips [lip1, lip2] — see `promote()`.
 * @param more Whether there is a deck under this card to file it behind.
 * @returns Milliseconds the caller owes this animation before it
 *        reloads. Zero when there is nothing to watch: no Web Animations,
 *        no card element, or a reader who asked for less movement.
 */
export function finish(card: Element | null, lips: ReadonlyArray<Element | null> | null, more: boolean): number {
  const surface: Deck | null = card;

  if (!surface || !surface.animate || quiet(window, document)) {
    return 0;
  }

  // See `Pressable` above: a node that just answered `animate` carries a `style`.
  (surface as Pressable).style.pointerEvents = 'none';

  if (more) {
    /* ⚠️ UP AND TO THE RIGHT, AND ONLY 2deg OF IT. Positive x,
       negative y: the card leaves toward the corner rather than
       falling off the bottom, which is what makes it read as filed
       and not dropped. The rotation is a tilt, not a spin — past a
       couple of degrees the card starts to look thrown. */
    surface.animate(
      [
        { transform: 'none', opacity: 1, easing: 'ease-out' },
        {
          transform: 'translateY(-6px) scale(1.01)',
          opacity: 1,
          offset: FINISH_LIFT_MS / FINISH_MS,
          easing: 'ease-in',
        },
        { transform: 'translate(64px, -150px) rotate(2deg)', opacity: 0 },
      ],
      { duration: FINISH_MS, fill: 'forwards' },
    );

    promote(lips, FINISH_LIFT_MS);

    return FINISH_MS;
  }

  surface.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: FINISH_FADE_MS,
    easing: 'ease-out',
    fill: 'forwards',
  });

  return FINISH_FADE_MS;
}

function nextPreview(card: Element | null): HTMLElement | null {
  return card?.parentElement?.querySelector<HTMLElement>('[data-testid="focus-next-preview"]') ?? null;
}

/** Slide an unfinished card aside. The hold also covers any host-supplied deck lips. */
export function leave(card: Element | null, lips: ReadonlyArray<Element | null> | null, direction = 1): number {
  const surface: Deck | null = card;

  if (!surface || !surface.animate || quiet(window, document)) {
    return 0;
  }

  // See `Pressable` above: a node that just answered `animate` carries a `style`.
  (surface as Pressable).style.pointerEvents = 'none';

  surface.animate(
    [
      { transform: surface.style?.transform || 'none', opacity: 1 },
      { transform: `translateX(${-direction * 100}%)`, opacity: 0 },
    ],
    { duration: LEAVE_MS, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' },
  );

  const preview = nextPreview(card);
  if (direction === 1 && preview?.animate && card) {
    const appearance = getComputedStyle(preview);
    const deckWidth = card.parentElement!.getBoundingClientRect().width;
    preview.animate([
      { transform: appearance.transform, opacity: appearance.opacity },
      { transform: `translateX(-${deckWidth}px)`, opacity: 1 },
    ], { duration: LEAVE_MS, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
    preview.querySelector('[data-testid="focus-next-content"]')?.animate?.(
      [{ opacity: 0.8 }, { opacity: 1 }], { duration: LEAVE_MS, fill: 'forwards' },
    );
  }

  promote(lips, 0);

  return LEAVE_HOLD_MS;
}

/** Slide the next card in from the right before paint; reduced motion stays still. */
export function arrive(card: Element | null, lips: ReadonlyArray<Element | null> | null, direction = 1): void {
  if (quiet(window, document)) {
    return;
  }

  const preview = nextPreview(card);
  const promoted = direction === 1 && preview !== null;
  preview?.getAnimations?.().forEach(animation => animation.cancel());
  preview?.querySelector('[data-testid="focus-next-content"]')?.getAnimations?.().forEach(animation => animation.cancel());
  const surface: Deck | null = card;
  const lip1: Deck | null = lips ? lips[0] : null;
  const lip2: Deck | null = lips ? lips[1] : null;

  if (surface && surface.animate) {
    surface.animate(
      [
        { transform: promoted ? 'translateX(16px)' : `translateX(${direction * 100}%)`, opacity: promoted ? 0.65 : 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: ARRIVE_MS, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'none' },
    );
  }

  if (lip1 && lip1.animate) {
    lip1.animate([{ opacity: 0 }, { opacity: 0.5 }], {
      duration: ARRIVE_MS,
      easing: 'ease-out',
      fill: 'none',
    });
  }

  if (lip2 && lip2.animate) {
    lip2.animate([{ opacity: 0 }, { opacity: 0.72 }], {
      duration: ARRIVE_MS,
      easing: 'ease-out',
      fill: 'none',
    });
  }
}

/**
 * Put the deck back exactly as it was, because the page it was leaving
 * for never came.
 *
 * ⚠️ THIS IS THE ONLY WAY OUT OF `fill: 'forwards'`. `finish()` and
 * `leave()` both END AT `opacity: 0` and both hold it, which is right
 * while a visit is on its way — the card must not flicker back into view
 * a frame before the new one replaces it. But a visit that is refused,
 * cancelled or simply never answered leaves that held keyframe on screen
 * for ever: a blank card, a `pointer-events: none` nothing can be pressed
 * through, and a reader looking at an empty page with no way to say so.
 * Cancelling the animations is what drops the held value; clearing the
 * inline `pointerEvents` is what gives the card back.
 *
 * ⚠️ `cancel()`, NOT `finish()` OR `reverse()`. The reader is not owed an
 * animation of the card coming back — they are owed the card. `cancel()`
 * removes every effect at once, which is the frame the page was on before
 * any of this started.
 *
 * ⚠️ AND IT IS A NO-OP WHEN NOTHING WAS DRAWN. A reader who asked for less
 * movement got no animation to cancel and no `pointerEvents` to clear, so
 * the failure path is the same code for both of them; nothing here asks
 * `quiet()`, and nothing here needs to.
 *
 * @param lips [lip1, lip2] — `[]` and nulls tolerated exactly as everywhere
 *        else in this section.
 */
export function restore(card: Element | null, lips: ReadonlyArray<Element | null> | null): void {
  const preview = nextPreview(card);
  const elements: Array<Deck | null> = [card, preview, preview?.querySelector('[data-testid="focus-next-content"]') ?? null];

  if (lips) {
    for (let at = 0; at < lips.length; at++) {
      elements.push(lips[at]);
    }
  }

  elements.forEach(function (element) {
    if (!element) {
      return;
    }

    if (element.getAnimations) {
      element.getAnimations().forEach(function (animation) {
        animation.cancel();
      });
    }

    if (element.style) {
      element.style.pointerEvents = '';
    }
  });
}
