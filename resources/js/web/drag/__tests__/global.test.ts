/**
 * `window.TasksDrag` — the engine's published shape, and the loader that must
 * not arm it.
 *
 * ⚠️ WHAT THIS FILE CHECKED, AND WHAT IT NEVER DID. It was written for the
 * port on the premise that `resources/js/app/task-drawer.js` was the
 * load-bearing external reader: it read the global at EVALUATION time and was
 * not in this TypeScript program, so a member renamed out from under it would
 * have been caught by nothing. That file is deleted (round 5, 2026-09-18), and
 * the two cases that scanned its text went with it — both had found exactly
 * one name, `enable`, which the ROSTER below pins anyway. `resources/js/app/
 * agenda.js` was the second such reader and went the same way earlier, taking
 * `helpers.test.ts`'s own `Hold.INTERACTIVE` guard with it.
 *
 * ⚠️ AND THE PREMISE WAS ALREADY FALSE WHEN THOSE CASES WERE WRITTEN, WHICH IS
 * WORTH SAYING PLAINLY RATHER THAN LETTING THE DELETION IMPLY OTHERWISE.
 * `window.TasksDrag` has at least six live TypeScript consumers that this file
 * has never scanned — `web/app/plan/planClockDrag.ts` (`edgeScroll`,
 * `groundY`, `stillHolding`, `refuseTouchScroll`, `refuseContextMenu`),
 * `web/app/mine/agendaDrag.ts` (those plus `needsHold`, `HOLD_MS`, `buzz`,
 * `INTERACTIVE`), `web/app/mine/sortDrag.ts` and `spanDrag.ts` (`enable`,
 * `edgeScroll`, `groundY`), and `web/seams.ts`'s own `TasksDrag` interface.
 * They read through `?.`-guarded casts, which typecheck against the interface
 * rather than against what `engine.ts` exports — so "does a live reader's
 * expectation match the engine's real shape" is now checked by nothing at all.
 * That gap predates this round and is NOT closed by it. Nothing was lost by
 * retiring the two dead-file cases; what is missing was already missing.
 *
 * ⚠️ AND THE ORDER STAYS UNDETERMINED, DELIBERATELY. `web/drawer.ts` does NOT
 * import this engine, so the global is there only if some React drag surface
 * happened to import it first — Search and My work load that list without one,
 * and there the rows simply do not drag. Making the ordering deterministic
 * would arm a gesture on pages where it is deliberately absent, so the last
 * test below pins the ABSENCE of that import.
 */

import { expect, it } from 'vitest';

import drawerLoaderSource from '../../drawer.ts?raw';

import '../engine';

const published = (window as unknown as { TasksDrag: Record<string, unknown> }).TasksDrag;

/**
 * The roster, stated. Twenty-five members: the eighteen pure functions, the
 * six constants, and `enable`.
 *
 * ⚠️ SPELT OUT RATHER THAN COUNTED. A count passes while two names swap; the
 * list is what a caller — here, in `seams.ts`, or in a vanilla module nothing
 * typechecks — is entitled to find.
 */
const ROSTER = [
  'insertionIndex',
  'extent',
  'edgeScroll',
  'groundY',
  'groundX',
  'refuseTouchScroll',
  'refuseContextMenu',
  'buzz',
  'movedEnough',
  'mayStart',
  'needsHold',
  'stillHolding',
  'firstSlot',
  'markerPlan',
  'rowId',
  'neighbourIds',
  'withNeighbours',
  'scrollVelocity',
  'THRESHOLD',
  'HOLD_MS',
  'HOLD_SLOP',
  'SCROLL_EDGE',
  'SCROLL_MAX',
  'INTERACTIVE',
  'enable',
];

it('importing the engine publishes the whole global, once, from module scope', () => {
  expect(published).toBeTypeOf('object');
  expect(Object.keys(published).sort()).toEqual([...ROSTER].sort());
});

it('`enable` is on it, which is the member every arming caller reaches for', () => {
  // `web/app/mine/sortDrag.ts` and `spanDrag.ts` both ask
  // `window.TasksDrag?.enable` before they wire a list. In the IIFE this
  // replaced, `enable` was hung on the object 1,400 lines after the object was
  // made; it is one literal now, and this is what says the member survived the
  // move.
  expect(published.enable).toBeTypeOf('function');
});

it('the drawer loader still does NOT import the engine, and that is the arrangement', () => {
  // ⚠️ AN ASSERTION ABOUT AN ABSENCE, ON PURPOSE. If `web/drawer.ts` pulled in
  // the engine, every page that opened a task panel would arm dragging —
  // including Search and My work, where the rows are deliberately not
  // draggable. The port kept the order exactly as undetermined as it was.
  //
  // ⚠️ AND THE TWO POSITIVE LINES THAT STOOD BESIDE THESE ARE ABSENCES NOW.
  // The loader used to be asserted to contain `import('../app/agenda.js')` and
  // then `import('../app/task-drawer.js')`; both files are deleted — the first
  // before this test was last touched, the second in round 5 (2026-09-18) —
  // and both specifiers are asserted absent instead, which is the same claim
  // this test has always made about the engine: this list arms nothing it does
  // not mean to.
  expect(drawerLoaderSource).not.toContain("import('../app/agenda.js')");
  expect(drawerLoaderSource).not.toContain("import('../app/task-drawer.js')");
  expect(drawerLoaderSource).not.toContain('drag/engine');
  expect(drawerLoaderSource).not.toContain('drag/helpers');
});
