/**
 * The product's "is a dialog drawn over the page" fences, as a harness the
 * suites of the dialogs THEMSELVES can drive.
 *
 * ⚠️ WHY THIS IS A SHARED FILE AND NOT FIVE COPIES. Round 5's adversarial
 * review found five `position: fixed` dialogs over the page wearing no mark
 * at all — `app/task/TaskDialogHost.tsx`, `app/mine/SpaceSettingsModal.tsx`,
 * `app/home/ShiftDialog.tsx`, `app/plan/ClockHost.tsx`'s event dialog and
 * `filePreview.ts`'s lightbox — and `web/bug-report/__tests__/overlayFences
 * .test.tsx` already had the shape of the proof each of them needs, written
 * against the sixth. Copying that file five times would be five places to
 * remember the day a seventh fence is added; the fixtures and the presses
 * live here once, and each dialog's own suite says what it renders.
 *
 * ⚠️ AND THE FENCE MODULES ARE IMPORTED FOR REAL, FROM HERE, AGAINST THE
 * IMPORTING FILE'S OWN jsdom DOCUMENT. `web/shortcuts.ts` and
 * `web/cursor/row.ts` both bind delegated listeners to `document` at import;
 * neither is stubbed, so what these helpers drive is the same keydown path a
 * reader's keystroke takes. A test file that imports anything from here gets
 * both listeners — which is the point, and is also why a suite that renders
 * task rows of its own should expect the row cursor to be live.
 *
 * ⚠️ NEVER A HAND-BUILT `<div data-piju-overlay>`. Every caller renders the
 * REAL component and opens it the way the product does. A fixture that stamps
 * the mark itself passes whether or not the component still wears it, which
 * makes it a test of the fixture. The acceptance check for every suite below
 * is the mutation: take `OVERLAY_ATTR` off the component and its fence tests
 * must fail.
 */

import { act } from '@testing-library/react';

import '../../shortcuts';
import '../../cursor/row';

interface QuickAddSeam {
  open?(): void;
}

interface SearchModalSeam {
  open?(): boolean;
}

interface ShortcutsSeam {
  chordMap?: Record<string, () => void>;
}

interface FenceHost {
  TasksQuickAdd?: QuickAddSeam;
  TasksSearchModal?: SearchModalSeam;
  TasksShortcuts?: ShortcutsSeam;
}

function host(): FenceHost {
  return window as unknown as FenceHost;
}

/**
 * Arms the two seams `shortcuts.ts`'s `q` and `s` reach, and hands back the
 * list they push onto. Empty after a press is the fence holding.
 */
export function armShortcutSeams(): string[] {
  const opened: string[] = [];

  host().TasksQuickAdd = { open: () => opened.push('q') };
  host().TasksSearchModal = { open: () => { opened.push('s'); return true; } };

  return opened;
}

/**
 * Arms a Tab-held chord on the live seam — `window.TasksShortcuts.chordMap`
 * is a plain object read at keystroke time, never a register function; see
 * `shortcuts.ts`'s own docblock. Hands back the list the chord pushes onto.
 */
export function armChord(key = 'd'): string[] {
  const fired: string[] = [];
  const seam = host().TasksShortcuts;

  if (!seam || !seam.chordMap) throw new Error('shortcuts.ts publishes chordMap at module scope');

  seam.chordMap[key] = () => fired.push(key);

  return fired;
}

/**
 * Everything `armShortcutSeams`/`armChord`/`addRow`/`addPanel` left behind —
 * INCLUDING the held-Tab latch, which is the one piece of state here that is
 * invisible and outlives its test.
 *
 * ⚠️ `shortcuts.ts:401` SETS `tabHeld` ON THE Tab KEYDOWN AND CLEARS IT ON THE
 * keyup. A suite that presses Tab and never releases it leaves the module
 * believing Tab is down for every test after it, and every bare letter from
 * then on takes the CHORD branch instead of the `KEYS` one — so a later `q`
 * reaches no seam, a fence test passes for the wrong reason, and a CONTROL
 * that asserts `q` gets through fails with nothing on screen to say why. Use
 * `chord()` below rather than two `press()` calls, and this is the backstop.
 */
export function disarmFences(): void {
  releaseTab();

  // ⚠️ BY REGISTER, NOT BY SELECTOR, FOR THE ROWS PLANTED INSIDE A DIALOG.
  // They wear `data-task-row`/`data-task-id` and no class — that pair IS the
  // opt-in — so the `.tasks-row` sweep below never saw them, and one planted
  // inside `filePreview.ts`'s lightbox survived every test after it, because
  // `build()` parks that node on `<body>` for the life of the document. It
  // then sat FIRST in document order in `cursor/row.ts`'s own `rows()`, so a
  // later control test's arrow moved the cursor onto a leftover instead of
  // onto the row it had just made, and read as the product being broken.
  planted.splice(0).forEach((node) => node.remove());

  document.querySelectorAll('.tasks-row, [data-task-panel], .tasks-menu').forEach((node) => node.remove());
  delete host().TasksQuickAdd;
  delete host().TasksSearchModal;

  const chords = host().TasksShortcuts?.chordMap;

  if (chords) {
    Object.keys(chords).forEach((key) => {
      if (key.length === 1) delete chords[key];
    });
  }

  document.body.style.overflow = '';
}

let nextRowId = 1;

/** Rows planted inside a dialog, which no class-based sweep can find again. */
const planted: HTMLElement[] = [];

/**
 * A row of the list, on the page.
 *
 * ⚠️ IT IS GIVEN `getClientRects()`, WHICH jsdom DOES NOT DO. `isNavigable()`
 * throws every rect-less element out of `rows()` before an arrow can land on
 * it — silently, since the guard is a `typeof` check — so without this every
 * cursor assertion would pass over an empty list.
 *
 * ⚠️ AND THE id IS FRESH PER CALL, WHICH IS NOT COSMETIC. `cursor/row.ts:524`
 * holds the cursor as a MODULE-SCOPE `data-task-id` STRING, and nothing
 * clears it between tests — so a second test that built its row with the same
 * id inherited a cursor already ON that id, `step()` asked for the row AFTER
 * it, found none, and the arrow moved nothing. A control test reading "and
 * the arrow moves the cursor once the dialog closes" then failed while the
 * product was correct, which is the worst kind of red. Pass an explicit id
 * only when the test is about a particular one.
 */
export function addRow(id: string = `fence-row-${nextRowId++}`): HTMLElement {
  const row = document.createElement('div');

  row.className = 'tasks-row';
  row.setAttribute('data-task-id', id);
  Object.defineProperty(row, 'getClientRects', { value: () => [{}], configurable: true });
  document.body.appendChild(row);

  return row;
}

/** The React task panel, docked — the surface a Tab-held chord is aimed at. */
export function addPanel(): HTMLElement {
  const panel = document.createElement('div');

  panel.setAttribute('data-task-panel', 'split');
  document.body.appendChild(panel);

  return panel;
}

/**
 * A task row drawn INSIDE a dialog, for `cursor/row.ts`'s click listener —
 * the one fence path that never asks `elsewhereIsOpen()` and carries
 * `pressed.closest(DIALOG_OVER_PAGE)` itself.
 *
 * ⚠️ PUT THERE BY HAND, AND THE MECHANISM IS WHAT IS UNDER TEST. Most of
 * these dialogs draw no task rows; what has to be proved is that `closest()`
 * walks out of a press inside the dialog and FINDS the dialog's marked root.
 * The attribute pair is `web/menu/row.ts`'s own opt-in, which a Tier A row
 * must carry and therefore cannot be told apart from a list row by class.
 */
export function rowInside(root: HTMLElement): HTMLElement {
  const row = document.createElement('div');

  row.setAttribute('data-task-row', '');
  row.setAttribute('data-task-id', `fence-row-${nextRowId++}`);
  Object.defineProperty(row, 'getClientRects', { value: () => [{}], configurable: true });
  root.appendChild(row);
  planted.push(row);

  return row;
}

/** One keystroke, aimed at nothing in particular — `event.target` is the document. */
export function press(key: string, init: KeyboardEventInit = {}): void {
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });
}

/** Lets Tab up again — `shortcuts.ts` clears its own latch on the keyup. */
export function releaseTab(): void {
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true }));
  });
}

/**
 * One Tab-held chord, down and UP — the whole gesture, never half of it.
 * See `disarmFences()` on what half a gesture costs the tests after it.
 */
export function chord(key = 'd'): void {
  press('Tab');
  press(key);
  releaseTab();
}

/** One press, through the real `click` listener at the foot of `cursor/row.ts`. */
export function click(node: Element): void {
  act(() => {
    node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}
