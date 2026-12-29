/**
 * The product's own flash — the store: the stack of toasts on screen, the
 * sessionStorage half that survives a reload, and the two guards
 * `resources/js/app/flash.js` used to enforce on a single UIkit call. No
 * React. See that file's own docblock — every comment in it records a bug
 * that was paid for, and this file restates each one rather than losing it.
 *
 * ⚠️ MODULE STATE, THE SAME SHAPE `confirmStore.ts` USES, AND FOR THE SAME
 * REASON. `showFlash`/`queueFlashForNextLoad` are called from
 * `web/seams.ts`'s `flash`/`flashSay`/`flashOnNextPage` AND from the
 * `window.TasksFlash` shim THIS FILE publishes (below) for the four vanilla
 * modules that still read it — neither is a hook, so the state a
 * `<FlashHost />` subscribes to has to live somewhere a plain function can
 * reach it too.
 *
 * ⚠️ A STACK, NOT ONE SLOT — unlike `confirmStore.ts`'s single `pending`.
 * `flash.js` never refused a second notification; UIkit just drew both.
 * Measured: two toasts coexist, oldest first, in call order. So this is an
 * array, appended to, never reordered, and `dismissFlash` removes by id
 * rather than by position — a toast that has already faded out (or been
 * clicked away) is not "the first one" any more by the time its own timer
 * fires for it.
 */

import { when } from '../presented';

export type FlashStatus = 'primary' | 'success' | 'warning' | 'danger';

/**
 * Which corner the toast is drawn in — three values, because three is what
 * this product actually writes. Counted, not assumed: the fourteen
 * `UIkit.notification` calls still in `resources/js/app/*.js` pass
 * `bottom-center` seven times, `bottom-right` four, and no `pos` at all three
 * — and "no `pos` at all" is UIkit's own documented default,
 * `pos: "top-center"` (`public/assets/js/uikit.min.js`), NOT bottom anything.
 * `top-left`, `top-right` and `bottom-left` are UIkit words this product has
 * never written, so they are not words here either.
 *
 * ⚠️ EACH TOAST KEEPS THE CORNER IT HAS TODAY — the user's own decision,
 * taken before this type existed. This is here so that retiring UIkit's
 * notification does not quietly relocate fourteen messages the reader has
 * learned where to look for; it is not a first step towards unifying them on
 * one corner, and nothing in this file should be read as arguing for that.
 */
export type FlashPosition = 'bottom-center' | 'bottom-right' | 'top-center';

/**
 * A pressable word inside the toast — "Undo", "Retry" — that runs a caller's
 * own act. Pressing it never dismisses the toast itself — see
 * `ui/app/Flash.tsx`'s own docblock for why that is true by construction,
 * not merely undecided — so the caller that raised the toast is the one that
 * decides what happens to it afterwards, with the id `showFlash`/`flashSay`
 * hand back. This type is only the shape.
 */
export interface FlashAction {
  label: string;
  onPress: () => void;
  /**
   * The press this action started is still in flight, so the word is drawn
   * standing down — `ui/app/Flash.tsx` paints it the way
   * `.tasks-undo-press[disabled]` (`app.css:24486`) did, and that prop's own
   * docblock has all four halves of it.
   *
   * ⚠️ NOT SET BY THE CALLER THAT RAISES THE TOAST — flipped afterwards, on
   * the record, by `setFlashActionBusy` below. An offer is pressable the
   * moment it is drawn; `busy` is a thing that becomes true later, while the
   * toast is still on screen, and a caller has no reference to the record to
   * do that with.
   */
  busy?: boolean;
}

/**
 * The place a toast's sentence names — "Follow-up created." and then a
 * pressable "Open it" — drawn as a word after the message, the same inline
 * shape `FlashAction` above already takes.
 *
 * ⚠️ A LINK IS DATA, AN ACTION IS A CALLBACK, AND THAT IS THE WHOLE REASON
 * THIS IS A SECOND TYPE RATHER THAN A THIRD FIELD ON THE FIRST. A `FlashAction`
 * cannot survive `sessionStorage` — a function does not serialise — and the
 * sentence this exists for reaches the reader through storage half the time:
 * `web/menu/row.ts`'s `thenReload()` ends EITHER by swapping the view (said out
 * loud, here, now) OR by throwing the document away (queued, read back by the
 * next document's own copy of this file). A `{ href, label }` pair survives
 * both. It is also what the vanilla actually had — `madeSaid()` built a real
 * `<a href>` into a `UIkit.notification` message, which `ui/app/Flash.tsx`
 * refuses to render, so a reader who duplicated a task has been seeing the tag
 * spelled out since Phase 8 seam #2 shipped.
 *
 * ⚠️ AND TIER A NEVER SEES THE `href`. `ui/app/Flash.tsx` takes a label and a
 * callback; `chrome/FlashHost.tsx` is what turns this `href` into a
 * navigation, because navigating is one of the things the portable layer has
 * no capability for. See both files' own docblocks.
 */
export interface FlashLink {
  /**
   * Where the word goes — a SAME-ORIGIN ABSOLUTE PATH, `/items/41/open`, and
   * nothing else. `normalizeLink` below is what makes that true of every
   * record, whichever door the value arrived through; read its docblock
   * before writing a caller, because a value it refuses draws no link at all.
   */
  href: string;
  label: string;
}

export interface FlashRecord {
  id: number;
  message: string;
  status: FlashStatus;
  /**
   * ⚠️ ALWAYS SET, NEVER OPTIONAL. `showFlash` normalises it on the way in,
   * so `FlashHost.tsx` can group the stack by it with no default of its own
   * to keep in step with this file's — a record with `position` absent would
   * put the "where does an unpositioned toast go" answer in two files, and
   * they would disagree the first time one of them moved.
   */
  position: FlashPosition;
  action?: FlashAction;
  /**
   * ⚠️ ALREADY VALIDATED BY THE TIME IT IS ON A RECORD. Every door into this
   * store — `showFlash`, `parse`, and the `window.TasksFlash` shim's `set` and
   * `say` — runs `normalizeLink` first, so a record either carries an `href`
   * this product is willing to navigate to or carries no link at all. Nothing
   * downstream re-checks it, and nothing downstream should have to.
   */
  link?: FlashLink;
}

/**
 * What a caller can ask for beyond the sentence, its colour and its action.
 *
 * ⚠️ AN OPTIONS BAG, NOT A FOURTH AND FIFTH POSITIONAL ARGUMENT. `action` is
 * already the third, and the whole point of adding this additively is that
 * `web/seams.ts`'s existing `showFlash(message, status)` and
 * `showFlash(message, status, action)` calls keep compiling untouched — a
 * `showFlash(m, s, undefined, undefined, 9000)` call site would have been the
 * alternative, and it says nothing about what 9000 is.
 */
export interface FlashOptions {
  /** Defaults to `'bottom-center'` — see `FlashPosition` above for where the three values come from. */
  position?: FlashPosition;
  /**
   * Defaults to `AUTO_DISMISS_MS`. A knob at all because of exactly one
   * measured caller: `web/taskUndo.ts:546` passes `timeout: 9000`, and its own
   * docblock argues for the number — a toast that has to be READ and then
   * ACTED ON needs longer than one that only has to be read.
   */
  durationMs?: number;
  /**
   * The place the sentence names — see `FlashLink` above. Dropped silently,
   * message intact, when `normalizeLink` refuses the `href`.
   */
  link?: FlashLink;
}

/**
 * Anything else is somebody else's word for a colour — `flash.js`'s own
 * `parse()`/`notify()` rule, restated once here so both directions (reading
 * a stored value, and printing a fresh one) agree on it by construction.
 */
const STATUSES: readonly FlashStatus[] = ['success', 'warning', 'danger', 'primary'];

function normalizeStatus(status: string | undefined): FlashStatus {
  return status !== undefined && (STATUSES as readonly string[]).includes(status) ? (status as FlashStatus) : 'primary';
}

/**
 * The same rule for the corner, and it exists for the same stated reason
 * `normalizeStatus` does: the `window.TasksFlash` shim this file publishes
 * (below) is reachable from vanilla modules TypeScript never compiled, so a
 * `pos` nobody here has heard of has to land somewhere rather than reach
 * `FlashHost.tsx` and ask it to draw a wrapper with no geometry.
 *
 * ⚠️ `'bottom-center'` BECAUSE IT IS THIS STORE'S OWN DEFAULT, NOT BECAUSE IT
 * IS UIKIT'S. UIkit's is `top-center`. `'bottom-center'` is `flash.js`'s own
 * `notify()`, which passed `pos: 'bottom-center', timeout: 6000` on every
 * call — the same pair this store defaults to, which is why the sentence a
 * previous document queued still prints exactly where it always did. The shim
 * below deliberately does not inherit UIkit's default instead — see its own
 * docblock for why, and for what part 2 does about the three callers that are
 * relying on it today.
 *
 * ⚠️ TAKES A `string`, THOUGH `FlashOptions.position` IS A `FlashPosition`.
 * TypeScript's promise stops at the module boundary; the parameter is widened
 * so the one function serves both doors — the typed `showFlash` and the
 * untyped shim — rather than the typed one trusting its own signature and
 * leaving the untyped one a second rule to get wrong.
 */
const POSITIONS: readonly FlashPosition[] = ['bottom-center', 'bottom-right', 'top-center'];

function normalizePosition(position: string | undefined): FlashPosition {
  return position !== undefined && (POSITIONS as readonly string[]).includes(position)
    ? (position as FlashPosition)
    : 'bottom-center';
}

/**
 * A same-origin absolute path, and nothing else: one leading `/`, and the
 * character after it is neither `/` nor `\`.
 *
 * ⚠️ `//host` AND `/\host` ARE THE SAME ATTACK, WHICH IS WHY BOTH ARE
 * REFUSED. `//evil.example` is a protocol-relative URL and resolves off-site;
 * `/\evil.example` looks like a path and is not one, because the URL parser
 * treats a backslash as a forward slash for every special scheme (http and
 * https included), so the browser resolves it to `https://evil.example` too. A
 * rule that read only the second character as `/` would let the second one
 * through, and it is the one a reader editing storage by hand would reach for
 * second.
 *
 * ⚠️ AND CONTROL CHARACTERS ARE REFUSED OUTRIGHT, for the same reason: a
 * browser STRIPS tab, newline and carriage return from a URL before parsing
 * it, so `/` + a newline + `/evil.example` is `//evil.example` by the time it
 * means anything. Refusing the whole class is cheaper than reasoning about
 * which of them survive, and no path this product builds contains one.
 *
 * Everything else falls out of the leading `/`: `javascript:alert(1)` has no
 * leading slash, nor does `https://evil.example`, nor does `''`.
 */
const SAME_ORIGIN_PATH = /^\/(?![/\\])[^\\\u0000-\u001f\u007f]*$/;

/**
 * The stored/handed-in link, or nothing.
 *
 * ⚠️ THIS IS A SECURITY BOUNDARY, NOT A TIDYING-UP. The `href` round-trips
 * through `sessionStorage` — a string another tab could have written, a
 * previous version could have shaped differently, or a READER COULD HAVE
 * EDITED BY HAND, which is this file's own standing note on `parse` below —
 * and what the product then does with it is navigate to it. A crafted value
 * carrying `javascript:` or an off-site URL would otherwise reach a control
 * the product draws and the reader trusts.
 *
 * ⚠️ IT LIVES HERE, BESIDE `parse`'s OWN HARDENING TABLE, AND NOT IN A SCREEN.
 * Every door into this store runs it — `showFlash`, `parse`,
 * `queueFlashForNextLoad`, and through those the `window.TasksFlash` shim's
 * `set` and `say` — so the guarantee is the STORE's and no caller can opt out
 * of it, forget it, or hold a slightly different version of it. Both
 * directions, the same way `normalizeStatus` is applied on the way out AND on
 * the way in.
 *
 * ⚠️ A REFUSED LINK DROPS THE LINK AND KEEPS THE MESSAGE. The sentence is
 * still true and still worth reading; what goes is the word that would have
 * been pressable. Nothing is thrown, because the whole of `parse`'s contract
 * is that a page must not fail to draw because a notification could not be
 * read.
 *
 * ⚠️ AND THE LABEL IS CHECKED TOO, though it is drawn as text and can carry
 * nothing. An empty or absent one would draw a pressable word with no word in
 * it — a two-pixel target the reader cannot see and can still hit.
 */
function normalizeLink(link: unknown): FlashLink | undefined {
  if (typeof link !== 'object' || link === null) return undefined;

  const { href, label } = link as { href?: unknown; label?: unknown };

  if (typeof href !== 'string' || !SAME_ORIGIN_PATH.test(href)) return undefined;
  if (typeof label !== 'string' || label === '') return undefined;

  return { href, label };
}

/** The one sessionStorage key. Unchanged from `flash.js` — a value a previous deploy left behind still reads correctly. */
export const KEY = 'app.flash';

/**
 * `flash.js:117`'s own `timeout: 6000`, restated — the vanilla measured
 * 6910ms including UIkit's own fade; this store has no fade to add, so it
 * dismisses at the plain 6000.
 *
 * ⚠️ THE DEFAULT NOW, NOT THE ONLY VALUE — `FlashOptions.durationMs` above.
 * Three durations are in play across the product: this 6000, UIkit's own
 * 5000 (what the three `pos`-less callers get today, by default), and
 * `web/taskUndo.ts:546`'s deliberate 9000.
 */
const AUTO_DISMISS_MS = 6000;

let nextId = 1;
let flashes: FlashRecord[] = [];
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/** For `FlashHost`'s `useSyncExternalStore`. */
export function subscribeFlash(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** The whole stack, oldest first — call order, never re-sorted. */
export function readFlashes(): FlashRecord[] {
  return flashes;
}

/**
 * Print one now, in THIS document — `flash.js`'s own `notify()`/`say`, minus
 * the UIkit call. Always succeeds: unlike the vanilla, which had nothing to
 * draw with on a page where UIkit never loaded, `<FlashHost />` is mounted by
 * `chrome/Shell.tsx` for every React screen (see that file's own docblock),
 * so there is no "absent" case left to report a `boolean` about.
 *
 * ⚠️ `options` IS ADDITIVE AND EVERY PART OF IT HAS A DEFAULT — the three
 * existing three-argument calls in `web/seams.ts` do not change, and a caller
 * that says nothing still gets `'bottom-center'` at `AUTO_DISMISS_MS`, which
 * is what every caller got before this argument existed.
 *
 * @returns the new record's id, so a caller that offers an action inside its
 *          own toast can dismiss THAT toast later — a superseded Undo, or one
 *          the caller's own write has already made moot. Nothing read this
 *          before `web/app/mine/childMoveUndo.ts`, which is why it was `void`
 *          until now.
 */
export function showFlash(message: string, status?: string, action?: FlashAction, options?: FlashOptions): number {
  const id = nextId;

  nextId += 1;
  flashes = [
    ...flashes,
    {
      id,
      message,
      status: normalizeStatus(status),
      position: normalizePosition(options?.position),
      action,
      // ⚠️ VALIDATED HERE TOO, NOT ONLY ON THE WAY OUT OF STORAGE. This is
      // the door `window.TasksFlash.say` arrives through, which TypeScript
      // never compiled — see `normalizeLink`'s own docblock on why the
      // guarantee is the store's rather than each caller's.
      link: normalizeLink(options?.link),
    },
  ];
  notify();

  if (typeof window !== 'undefined') {
    window.setTimeout(() => dismissFlash(id), options?.durationMs ?? AUTO_DISMISS_MS);
  }

  return id;
}

/**
 * Stand one toast's action down for the round trip its own press started, or
 * put it back when that trip is refused — `ui/app/Flash.tsx`'s `busy`, on one
 * record, by the id `showFlash`/`flashSay` handed back.
 *
 * ⚠️ THIS IS THE AFFORDANCE THE PORT LOST AND OWED BACK. The pre-port
 * `web/app/mine/childMoveUndo.ts` set `button.disabled = true` on real markup
 * for the length of the write, which `.tasks-undo-press[disabled]`
 * (`app.css:24486`) painted; the rewrite kept the write guard (`running`) and
 * drew nothing, so a second press during the round trip was a silent no-op.
 * There is no DOM for a caller to reach any more — the action is a prop on a
 * record this module owns — so the flip lives here.
 *
 * ⚠️ A NEW RECORD, NOT A MUTATED ONE. `FlashHost` reads this store through
 * `useSyncExternalStore(subscribeFlash, readFlashes)`, which compares what
 * `readFlashes` returns by identity: writing `action.busy` in place would
 * change what the box should draw and tell React nothing had happened.
 *
 * Silent when the id names no toast (its 6s timer has already taken it) and
 * when it names one with no action at all — a caller flipping a flag on a
 * toast that has gone is the ordinary race here, not a mistake to report.
 */
export function setFlashActionBusy(id: number, busy: boolean): void {
  const current = flashes.find((flash) => flash.id === id);

  // `?? false` because the flag is ABSENT on a fresh action, not `false` —
  // clearing one that was never set must stay a no-op rather than notify
  // every subscriber that nothing changed.
  if (current === undefined || current.action === undefined || (current.action.busy ?? false) === busy) return;

  flashes = flashes.map((flash) =>
    flash.id === id && flash.action !== undefined ? { ...flash, action: { ...flash.action, busy } } : flash
  );

  notify();
}

/** A click on the box, or the timer `showFlash` set for it — either way, gone for good. */
export function dismissFlash(id: number): void {
  if (!flashes.some((flash) => flash.id === id)) return;

  flashes = flashes.filter((flash) => flash.id !== id);
  notify();
}

/** For tests: back to nothing pending, with nobody notified of anything they missed. */
export function forgetFlashes(): void {
  flashes = [];
  nextId = 1;
}

/**
 * Read a stored message and forget it — `flash.js`'s own `parse()`, the
 * hardening table unchanged. Exported here for the same reason `confirmStore`
 * exports its own pieces: a plain function this file's own load-time read
 * (below) and this file's tests can both reach.
 *
 * ⚠️ Defensive: storage is a string another tab could have written, a
 * previous version could have shaped differently, or a reader could have
 * edited it by hand. A page must not fail to draw because a notification
 * could not be parsed.
 */
export function parse(
  raw: string | null | undefined
): { message: string; status: FlashStatus; link?: FlashLink } | null {
  if (raw === null || raw === undefined || raw === '') return null;

  try {
    const parsed = JSON.parse(raw) as { message?: unknown; status?: unknown; link?: unknown };

    if (typeof parsed?.message !== 'string' || parsed.message === '') return null;

    return {
      message: parsed.message,
      status: normalizeStatus(typeof parsed.status === 'string' ? parsed.status : undefined),
      // ⚠️ AND THE `href` IS THE ONE FIELD IN THIS TABLE THAT IS A SECURITY
      // BOUNDARY RATHER THAN A ROBUSTNESS ONE — a bad status draws the wrong
      // colour; a bad href is a place this product navigates a reader to.
      // `normalizeLink` above is the rule; a value it refuses leaves the
      // sentence standing and takes the pressable word away.
      link: normalizeLink(parsed.link),
    };
  } catch (error) {
    return null;
  }
}

/**
 * Leave a sentence for the document that is about to load — `flash.js`'s own
 * `set()`.
 *
 * ⚠️ `link` IS STORED VALIDATED AND READ BACK VALIDATED, and neither half is
 * redundant. The write is the honest half — a caller that hands a `href` this
 * store would not navigate to should not be told it queued one — and the read
 * is the half that matters, because the value between the two is a string in
 * `sessionStorage` that nothing in this process wrote. `normalizeStatus` is
 * applied on both sides for the same reason.
 *
 * @returns `false` when storage refused it (private browsing, or storage
 *          disabled), so the caller can say it here instead.
 */
export function queueFlashForNextLoad(message: string, status?: string, link?: FlashLink): boolean {
  if (typeof window === 'undefined') return false;

  try {
    // `JSON.stringify` drops a key whose value is `undefined`, so a sentence
    // with no link is stored in exactly the shape it always was — which is
    // what a deploy in flight, printing this key with the previous build,
    // still reads correctly.
    window.sessionStorage.setItem(
      KEY,
      JSON.stringify({ message, status: normalizeStatus(status), link: normalizeLink(link) })
    );

    return true;
  } catch (error) {
    return false;
  }
}

/**
 * Take the stored message and print it — `flash.js`'s own `show()`, the same
 * shape: the read is a TAKE (the key is removed BEFORE the message is shown —
 * a throw between the two would repeat it on every load from here on), and
 * the print itself waits for `document.readyState === 'complete'` rather than
 * running unconditionally, because this module can run before the rest of
 * the document has finished loading.
 */
function takeAndShow(): void {
  let stored: string | null = null;

  try {
    stored = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
  } catch (error) {
    return;
  }

  const flash = parse(stored);

  if (flash === null) return;

  // ⚠️ DESTRUCTURED, NOT READ OFF `flash` INSIDE `print()`. `print` is a
  // nested function declaration, and TypeScript does not keep the
  // `flash === null` narrowing above once a variable is read inside one —
  // a real gap `tsc --noEmit` catches even though `flash` can never be
  // reassigned. `message`/`status` are plain, already non-nullable values
  // once pulled out here, so there is nothing left for the closure to lose.
  const { message, status, link } = flash;

  function print(): void {
    showFlash(message, status, undefined, { link });
  }

  if (document.readyState === 'complete') {
    print();

    return;
  }

  window.addEventListener('load', print);
}

/**
 * `window.TasksFlash` — published HERE, at MODULE SCOPE, the instant this
 * file is imported, not from a React effect.
 *
 * ⚠️ AN EFFECT WAS TOO LATE — `confirmStore.ts`'s own lesson, restated.
 * `ConfirmDialogHost.tsx` used to install its shim in a `useEffect`, which
 * runs only after React's first commit, leaving `window.TasksConfirm` simply
 * ABSENT for every tick before it. Four modules still read
 * `window.TasksFlash`, all at CLICK time rather than at load: `web/menu/row.ts`
 * (4 call sites — `:2181`, `:2242`, `:3865`, `:5856`, all `.set()`, all
 * guarded with `window.TasksFlash &&`/`!window.TasksFlash ||`),
 * `web/notePostIt/index.ts` (1, `:1746`, guarded — and `.say()`, not `.set()`:
 * the vanilla file it replaced wrote the sentence to sessionStorage FOR THE
 * NEXT DOCUMENT on a path where nothing navigates, so a reader whose `/card`
 * fetch was refused saw the explanation on some later page attached to
 * nothing, or never), `web/noteMenu.ts` (1, `:501`, guarded) and
 * `web/taskUndo.ts` (1, `:408`, guarded) — 7 real call sites, six `.set()` and
 * the post-it's one `.say()`.
 * (NONE of the four is vanilla any more — the post-it was the last one, and it
 * is `web/notePostIt/index.ts` since its port. All four deliberately kept
 * READING the global rather than importing this file, because a Blade layout
 * entry loads it and importing this file would put React on every Blade page —
 * see each module's own docblock. `web/taskUndo.ts` calls `.say()` as well,
 * through `offer()`.) (`flash-ref/SPEC.md`'s own count read 11
 * call sites and one `.say()` call; a grep against the actual files this
 * session ran found 7 and zero — see this port's own report.) Every one of
 * the seven is guarded, so a page where this shim is absent degrades to
 * "nothing printed" rather than a thrown `TypeError` — unlike
 * `window.TasksConfirm`'s seven unguarded callers — but that degrade is
 * exactly the defect this file exists to avoid: a batch action's own result
 * silently unreported.
 *
 * Importing this module is what guarantees the assignment below has already
 * happened by the time one of them asks — and it is THE REACT BUNDLE that
 * imports it, not the Blade layout entry `flash.js` used to ride in.
 * `web/seams.ts` imports this file directly, and so does `FlashHost.tsx`
 * through `chrome/Shell.tsx`, so `resources/js/pages/inertia.tsx` reaches it
 * on every Inertia document whether or not that screen mounts a `Shell`.
 *
 * ⚠️ WHICH MOVED THE INVARIANT, AND THE MOVE IS NOT FREE. `flash.js` was
 * loaded by `resources/js/pages/app-layouts-admin-6.js`, i.e. by
 * `resources/views/app/layouts/admin.blade.php` — extended BOTH by
 * `inertia.blade.php` (`:108`) and by the one plain Blade page left on it,
 * `resources/views/app/join.blade.php` (`:19`). Only the first of the two
 * also loads `pages/inertia.tsx` (`inertia.blade.php:245`), so `/join` has no
 * `window.TasksFlash` at all any more. Verified harmless rather than assumed
 * to be: that page is 141 lines carrying no task row, no note and no menu, so
 * not one of the seven call sites above can fire on it — and all seven are
 * guarded regardless. A SECOND Blade page on this layout that DID draw task
 * rows would be a real, silent regression, so such a page loads the React
 * bundle, or this shim moves back to the layout entry.
 *
 * ⚠️ AND FOURTEEN MORE CALLERS ARE COMING, WHICH IS WHY `say` GREW A THIRD
 * ARGUMENT. Retiring UIkit's toast leaves the product with two renderers in
 * the same corner — `chrome/FlashHost.tsx` at 1250, and fourteen vanilla
 * modules still calling `UIkit.notification` into UIkit's own container at
 * 1040. Those fourteen move onto `say` (part 2 of this job; not one of them
 * is touched here), and they pass things the old two-argument `say` could not
 * express: a corner, a duration, and in one case an "Undo" press. See
 * `TasksFlashSayOptions` below for the shape and for why it speaks UIkit's
 * vocabulary rather than this store's.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. SSR (`resources/js/ssr.tsx`)
 * and plain module evaluation under `vitest`/`node` have no `window` at all;
 * unlike an effect, which simply never runs in either place, a bare top-level
 * assignment would throw at IMPORT time and take the whole render down with
 * it. `confirmStore.ts:154-161` is the exact pattern this copies.
 *
 * ⚠️ AND THE TAKE-AND-PRINT RUNS FROM HERE TOO, guarded the identical way —
 * `flash.js`'s own closing lines, restated: held behind `when(...)` (a
 * speculatively prerendered document must not spend the ONE read of
 * sessionStorage on a page the reader never actually looked at), and run
 * straight through when it is not, which is every browser without
 * prerendering. `when` is imported directly from `../presented` — that module
 * is plain TypeScript now, not a `window.TasksPresented` some document might
 * lack, so there is nothing left to look up rather than assume.
 */
/**
 * The third argument to the shim's `say` — and **UIkit's own words, on
 * purpose**.
 *
 * ⚠️ `pos` AND `timeout`, NOT `position` AND `durationMs`. The fourteen
 * `UIkit.notification` calls left in `resources/js/app/*.js` are being swapped
 * for this call one at a time. Keeping UIkit's vocabulary at the seam makes
 * each of those diffs a SWAP a reader can check at a glance —
 * `window.UIkit.notification({ message, status, pos, timeout })` becomes
 * `window.TasksFlash.say(message, status, { pos, timeout })`, same words, same
 * values — instead of a translation they have to take on trust. The
 * translation happens once, here, where it can be read and tested.
 *
 * `action` is the one word that is NOT UIkit's, because UIkit had no such
 * thing: the undo offer built `<button class="tasks-undo-press" id="…">` into
 * its `message` and found it by id afterwards, which worked only because
 * UIkit rendered `message` as HTML and `ui/app/Flash.tsx` refuses to. Part 2
 * rewrote that one caller onto a real `FlashAction` — `web/taskUndo.ts:547` is
 * where it arrives now — and this is the door it comes through.
 */
interface TasksFlashSayOptions {
  pos?: string;
  timeout?: number;
  action?: FlashAction;
  /**
   * ⚠️ AND `link` IS THE SECOND WORD THAT IS NOT UIKIT'S, FOR THE MIRROR
   * REASON `action` IS THE FIRST. UIkit needed neither: its `message` was
   * HTML, so `web/menu/row.ts`'s `madeSaid()` concatenated a real `<a href>`
   * into the sentence and the undo offer concatenated a real `<button>`.
   * `ui/app/Flash.tsx` renders neither, so both come through as data now —
   * this one as `{ href, label }`, which is also the only one of the two that
   * can survive the `set` door as well as this one. `normalizeLink` is what
   * every value arriving here has to satisfy.
   */
  link?: FlashLink;
}

if (typeof window !== 'undefined') {
  (
    window as unknown as {
      TasksFlash: {
        KEY: string;
        parse: typeof parse;
        set: typeof queueFlashForNextLoad;
        say: (message: string, status?: string, options?: TasksFlashSayOptions) => number;
        dismiss: typeof dismissFlash;
        busy: typeof setFlashActionBusy;
      };
    }
  ).TasksFlash = {
    KEY,
    parse,
    set: queueFlashForNextLoad,
    /**
     * ⚠️ THE DEFAULTS HERE ARE THIS STORE'S, NOT UIKIT'S, AND THAT IS THE ONE
     * PLACE THIS SHIM DELIBERATELY DISAGREES WITH THE FUNCTION IT REPLACES.
     * `UIkit.notification` defaults to `pos: "top-center"` at `timeout: 5e3`;
     * omit both here and you get `'bottom-center'` at `AUTO_DISMISS_MS`
     * (6000). A shim that LOOKS like `UIkit.notification` while defaulting
     * differently is exactly the sort of thing that bites a reader a year
     * from now, so: **part 2 states `pos` and `timeout` explicitly at every
     * one of the fourteen call sites**, including the three that pass neither
     * today and are therefore relying on UIkit's `top-center`/5000. What was
     * implicit in a library default becomes visible in the call, and no call
     * site ever depends on which of the two default tables is in force.
     *
     * ⚠️ AND ONE VALUE OF `timeout` MEANS THE OPPOSITE THING HERE: `0`.
     * UIkit's `connected()` arms its dismissal as
     * `this.timeout && (this.timer = setTimeout(…))`, so `timeout: 0` there
     * means "stay until something closes it"; here it is a duration like any
     * other, and a toast asked for `0` goes on the next tick. Deliberately
     * NOT special-cased, because inventing a rule with no caller is how the
     * next reader ends up with two: not one of the fourteen passes `0` — the
     * only explicit timeout among them is `web/taskUndo.ts:546`'s 9000 — so
     * part 2 has nothing to translate. A caller that ever DOES want a toast
     * that stays is a change to this store, not a value to smuggle through
     * this argument.
     *
     * ⚠️ RETURNS THE ID, NOT `true`. It used to answer a `boolean` that was
     * unconditionally `true` — a leftover from when `say` could find nothing
     * to draw with. Seven vanilla call sites read `window.TasksFlash` today
     * and every one of them calls `.set()`; none calls `.say()`, so nothing
     * is reading the old `boolean` to break. The id is what the callers that
     * came with part 2 actually need, and it is now spent rather than merely
     * promised: `web/taskUndo.ts`'s offer holds the id `say` gives it, stands
     * its "Undo" down with `busy` the instant it is pressed, and takes the
     * toast away with `dismiss` the moment the restore answers — see both
     * functions below, and that file's own `offer()`. It could do none of
     * that without one. (A real id is truthy regardless — `nextId` starts at
     * 1 — so even a `!TasksFlash.say(…)` guard written against the old return
     * would still read correctly.)
     */
    say: (message: string, status?: string, options?: TasksFlashSayOptions): number =>
      showFlash(message, status, options?.action, {
        position: normalizePosition(options?.pos),
        durationMs: options?.timeout,
        link: options?.link,
      }),
    /**
     * Take one toast off the stack, by the id `say` handed back — the seam's
     * own `dismissFlash`, under the shim's shorter word.
     *
     * ⚠️ IT EXISTS BECAUSE `UIkit.notification` CLOSED ON ANY CLICK INSIDE
     * ITSELF, MESSAGE OR BUTTON, AND `ui/app/Flash.tsx` DELIBERATELY DOES NOT
     * (see that file's own docblock on why a press on the action is contained
     * by construction). A vanilla module that offers a press therefore has to
     * say what becomes of its own toast, exactly as every TypeScript caller
     * of `flashSay` already does — and without this it had no way to.
     * `web/taskUndo.ts`'s "Undo" is the one caller today: its offer is spent the
     * moment the restore answers, and before this it sat out the remaining
     * nine seconds with a live control behind it.
     *
     * Silent for an id whose toast has already gone, which is the ordinary
     * race here (the `durationMs` timer got there first) and not a mistake to
     * report.
     */
    dismiss: dismissFlash,
    /**
     * Stand one toast's action down for the round trip its own press started
     * — `setFlashActionBusy`, under the shim's shorter word.
     *
     * ⚠️ THE PAINT THE PORT DROPPED, AND THE VANILLA REALLY DID HAVE IT.
     * `web/taskUndo.ts` passed the `<button>` that asked into its own `undo()`
     * and set `press.disabled = true` on it, which `.tasks-undo-press
     * [disabled] { cursor: default; opacity: .6 }` painted at `opacity: .6`.
     * The rewrite onto a `FlashAction` kept the double-press GUARD (a closure
     * flag) and lost the half the reader could see, because the flag lives on
     * a record only this module holds and the only door to it was a
     * TypeScript import. `web/app/mine/childMoveUndo.ts` is the same pair
     * written the React way; this is the vanilla's door to it.
     *
     * Silent for an id already gone and for a toast carrying no action —
     * `setFlashActionBusy`'s own contract, unchanged.
     */
    busy: setFlashActionBusy,
  };

  when(takeAndShow);
}
