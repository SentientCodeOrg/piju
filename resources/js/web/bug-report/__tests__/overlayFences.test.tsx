/**
 * The product's "is a dialog drawn over the page" fences, asked of the REAL
 * bug-report dialog — four of the five. (`web/menu/row.ts`'s is the fifth and
 * lives in `menuFence.test.tsx` beside this file, because that module has to
 * be evaluated as a classic script and binds a dozen listeners of its own to
 * whatever document it is handed.)
 *
 * ⚠️ WHY THIS FILE EXISTS, IN ONE SENTENCE: five fences across three modules
 * used to reach this dialog through `DIALOG_OVER_PAGE`'s `.uk-modal.uk-open`
 * arm and through nothing else, round 5 retires that arm, and NOTHING IN THE
 * SUITE WOULD HAVE GONE RED. That is not a hypothesis — it is round 4b-i,
 * where the Blade search box stopped being a `uk-modal`, every one of these
 * fences went quiet, `q` threw quick add open as a second inert-blocked box
 * over the reader's search, and ↓ drove the page's row cursor behind the
 * backdrop. The suites were green throughout.
 *
 * ⚠️ AND EVERY FIXTURE HERE IS THE REAL `<BugReportHost />`, RENDERED AND
 * OPENED — never a hand-built `<div data-piju-overlay>`. A fixture that
 * stamps the mark itself passes whether or not the component still wears it,
 * which makes it a test of this file rather than of the product. The
 * acceptance check for this round is the mutation: take `OVERLAY_ATTR` off
 * `BugReportHost.tsx` and every test below must fail.
 *
 * ⚠️ AND THE FENCE MODULES ARE IMPORTED FOR REAL, AGAINST THIS FILE'S OWN
 * jsdom DOCUMENT. `web/shortcuts.ts` and `web/cursor/row.ts` both bind
 * delegated listeners to `document` at import; neither is stubbed, so what
 * these tests drive is the same keydown path a reader's keystroke takes.
 */

import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { BugReportHost } from '../BugReportHost';
import { closeBugReport, openBugReport } from '../useBugReportOpen';

import '../../shortcuts';
import '../../cursor/row';

// ---------------------------------------------------------------------------
// Fixtures.

interface QuickAddSeam {
  open?(): void;
}

interface SearchModalSeam {
  open?(): boolean;
}

interface ShortcutsSeam {
  chordMap?: Record<string, () => void>;
}

function host(): {
  TasksQuickAdd?: QuickAddSeam;
  TasksSearchModal?: SearchModalSeam;
  TasksShortcuts?: ShortcutsSeam;
} {
  return window as unknown as {
    TasksQuickAdd?: QuickAddSeam;
    TasksSearchModal?: SearchModalSeam;
    TasksShortcuts?: ShortcutsSeam;
  };
}

/** What the keys under test reached, in the order they reached it. */
let opened: string[];

/**
 * A row of the list, on the page.
 *
 * ⚠️ IT IS GIVEN `getClientRects()`, WHICH jsdom DOES NOT DO. `isNavigable()`
 * throws every rect-less element out of `rows()` before an arrow can land on
 * it — silently, since the guard is a `typeof` check — so without this every
 * assertion below would pass over an empty list. `cursor/__tests__/row.test.ts`
 * compensates for the same three jsdom gaps in its own fixtures.
 */
function addRow(id: string): HTMLElement {
  const row = document.createElement('div');

  row.className = 'tasks-row';
  row.setAttribute('data-task-id', id);
  Object.defineProperty(row, 'getClientRects', { value: () => [{}], configurable: true });
  document.body.appendChild(row);

  return row;
}

/** The dialog, opened through its own store rather than by pressing the FAB. */
function openDialog(): HTMLElement {
  act(() => {
    openBugReport();
  });

  return screen.getByTestId('bug-report-modal');
}

/** One keystroke, aimed at nothing in particular — `event.target` is the document. */
function press(key: string, init: KeyboardEventInit = {}): void {
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });
}

beforeEach(() => {
  opened = [];
  host().TasksQuickAdd = { open: () => opened.push('q') };
  host().TasksSearchModal = { open: () => { opened.push('s'); return true; } };
});

afterEach(() => {
  act(() => {
    closeBugReport();
  });

  document.querySelectorAll('.tasks-row, [data-task-panel], .tasks-menu').forEach((node) => node.remove());
  delete host().TasksQuickAdd;
  delete host().TasksSearchModal;

  const chords = host().TasksShortcuts?.chordMap;

  if (chords) delete chords.d;

  document.body.style.overflow = '';
});

// ---------------------------------------------------------------------------
// FENCE 1 — `web/shortcuts.ts`'s `covered()`.

describe("fence 1: shortcuts.ts's covered()", () => {
  /**
   * ⚠️ THE FAILURE THIS FENCE STANDS IN FRONT OF. The dialog sweeps every
   * other `<body>` child `inert`, and `#tasks-quick-add` is one of them — so
   * a `q` that got through opens a box the reader can neither type into nor
   * dismiss, on top of the form they are in the middle of filling in.
   */
  it('swallows q while the bug report dialog is open', () => {
    render(<BugReportHost />);
    openDialog();

    press('q');

    expect(opened).toEqual([]);
  });

  it('swallows s too, which would otherwise open the search over it', () => {
    render(<BugReportHost />);
    openDialog();

    press('s');

    expect(opened).toEqual([]);
  });

  /**
   * ⚠️ THE CONTROL, AND IT IS NOT DECORATION. Without it a `covered()` that
   * answered `true` for everything — or a keydown listener that never bound
   * at all — would pass the two tests above for the wrong reason.
   */
  it('and lets both through again the moment the dialog closes', () => {
    render(<BugReportHost />);
    openDialog();

    press('q');
    expect(opened).toEqual([]);

    act(() => {
      closeBugReport();
    });

    press('q');
    press('s');

    expect(opened).toEqual(['q', 's']);
  });
});

// ---------------------------------------------------------------------------
// FENCE 2 — `web/shortcuts.ts`'s `drawerOnTop()`.

describe("fence 2: shortcuts.ts's drawerOnTop()", () => {
  /**
   * The chord path: Tab held, then a letter. `drawerOnTop()` is what says the
   * panel is the thing on top — a dialog over it means the keystroke is meant
   * for the dialog, and acting on the task underneath changes a task the
   * reader is no longer looking at.
   *
   * ⚠️ THE CHORD IS REGISTERED ON THE LIVE SEAM, not stubbed past it.
   * `window.TasksShortcuts.chordMap` is a plain object either this module or
   * its panel may create, read at keystroke time — see `shortcuts.ts`'s own
   * docblock on why it is not a register function.
   */
  function armChord(): string[] {
    const fired: string[] = [];
    const seam = host().TasksShortcuts;

    if (!seam || !seam.chordMap) throw new Error('shortcuts.ts publishes chordMap at module scope');

    seam.chordMap.d = () => fired.push('d');

    return fired;
  }

  /** The React task panel, docked — the surface a chord is aimed at. */
  function addPanel(): void {
    const panel = document.createElement('div');

    panel.setAttribute('data-task-panel', 'split');
    document.body.appendChild(panel);
  }

  it('refuses a Tab-held chord while the bug report dialog is over the panel', () => {
    const fired = armChord();

    addPanel();
    render(<BugReportHost />);
    openDialog();

    press('Tab');
    press('d');

    expect(fired).toEqual([]);
  });

  it('and fires the same chord once the dialog closes', () => {
    const fired = armChord();

    addPanel();
    render(<BugReportHost />);
    openDialog();

    press('Tab');
    press('d');
    expect(fired).toEqual([]);

    act(() => {
      closeBugReport();
    });

    press('Tab');
    press('d');

    expect(fired).toEqual(['d']);
  });
});

// ---------------------------------------------------------------------------
// FENCE 3 — `web/cursor/row.ts`'s `elsewhereIsOpen()`.

describe("fence 3: cursor/row.ts's elsewhereIsOpen()", () => {
  /**
   * ⚠️ THE FAILURE: `is-cursor` painted on a row behind the backdrop,
   * `scrollIntoView()` scrolling the page under it, and — with a task panel
   * open — `follow()` swapping that panel to a task nobody asked for, all
   * from an arrow pressed inside a dialog.
   */
  it('moves nothing on the page while the bug report dialog is open', () => {
    const row = addRow('7');

    render(<BugReportHost />);
    openDialog();

    press('ArrowDown');

    expect(row.classList.contains('is-cursor')).toBe(false);
  });

  it('and the same arrow moves the cursor once the dialog closes', () => {
    const row = addRow('7');

    render(<BugReportHost />);
    openDialog();

    press('ArrowDown');
    expect(row.classList.contains('is-cursor')).toBe(false);

    act(() => {
      closeBugReport();
    });

    press('ArrowDown');

    expect(row.classList.contains('is-cursor')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// FENCE 4 — `web/cursor/row.ts`'s `click` listener.

describe("fence 4: cursor/row.ts's click listener", () => {
  /**
   * ⚠️ THE ONE PATH THAT NEVER ASKS `elsewhereIsOpen()`, so it carries the
   * fence itself: `pressed.closest(DIALOG_OVER_PAGE)`. A row drawn inside a
   * dialog wears the same `data-task-row` + `data-task-id` pair a list row
   * does — it must, because that pair is `web/menu/row.ts`'s opt-in — so a
   * press on one used to be read as a press on the page, `rowFor()` handed
   * the paint to the first drawing in document order, and a list the reader
   * could not see moved.
   *
   * ⚠️ THE ROW IS PUT INSIDE THE DIALOG BY HAND, AND IT IS THE FENCE'S
   * MECHANISM THAT IS UNDER TEST, NOT THE BUG REPORT FORM'S CONTENT. This
   * form draws no task rows; what has to be proved is that `closest()` walks
   * out of a press inside this dialog and FINDS this dialog's root, which is
   * the question the fence actually asks. Appended after the last render and
   * removed before the next one, so React never reconciles over it.
   */
  it('a press inside the dialog is not a press on the page', () => {
    const pageRow = addRow('7');

    render(<BugReportHost />);

    const root = openDialog();
    const inDialog = document.createElement('div');

    inDialog.setAttribute('data-task-row', '');
    inDialog.setAttribute('data-task-id', '12');
    Object.defineProperty(inDialog, 'getClientRects', { value: () => [{}], configurable: true });
    root.appendChild(inDialog);

    try {
      act(() => {
        inDialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });

      expect(inDialog.classList.contains('is-cursor')).toBe(false);
      expect(pageRow.classList.contains('is-cursor')).toBe(false);
    } finally {
      inDialog.remove();
    }
  });

  /** And a press on a row of the page, with no dialog anywhere, still moves it. */
  it('a press on the page still moves the cursor with no dialog over it', () => {
    const pageRow = addRow('7');

    render(<BugReportHost />);

    act(() => {
      pageRow.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(pageRow.classList.contains('is-cursor')).toBe(true);
  });
});
