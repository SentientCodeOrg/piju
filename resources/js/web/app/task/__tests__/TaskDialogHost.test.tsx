/**
 * `TaskDialogHost` — the task's delete and merge questions, laid over the
 * window, and the two things round 5 found it shipped without: the overlay
 * mark and a place in the Escape stack.
 *
 * ⚠️ WHAT THE ABSENCE COST, AND WHY IT IS WORSE HERE THAN ON ANY OTHER
 * SCREEN. On `/t/{task}` there is no `[data-task-panel]` node either, so
 * `shortcuts.ts`'s `covered()` — whose other arm is that panel — answered
 * FALSE with a DELETE CONFIRMATION on screen: `q` threw quick add over it,
 * `s` opened the search box, and ↑/↓ drove the page's row cursor behind it.
 * And `TaskPanelHost.tsx:1381-1390`'s sweep effect has deps
 * `[isOpen, isOverlay]`, so flipping the panel's placement with the merge
 * dialog open re-ran `sweepInert()`, which walks `document.body.children` and
 * — finding this backdrop exempt by nothing — marked the open dialog `inert`:
 * a question about deleting a task, painted over the page and unanswerable.
 *
 * ⚠️ THE ACCEPTANCE CHECK IS THE MUTATION. Take `{...{ [OVERLAY_ATTR]: '' }}`
 * off `TaskDialogHost.tsx`'s backdrop and every test in the first five
 * describes below must fail; take the `openOverlay()` effect out and the last
 * one must. A fence test that passes either way is a test of this file.
 *
 * ⚠️ AND THE COMPONENT IS THE REAL ONE, RENDERED — never a hand-built
 * `<div data-piju-overlay>`. `web/chrome/__tests__/fences.tsx` supplies the
 * presses and the page fixtures, and imports `web/shortcuts.ts` and
 * `web/cursor/row.ts` for real so these are the paths a keystroke takes.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  addPanel,
  addRow,
  armChord,
  armShortcutSeams,
  chord,
  click,
  disarmFences,
  press,
  rowInside,
} from '../../../chrome/__tests__/fences';
import { openOverlayCount, sweepInert } from '../../../chrome/overlayInert';
import { TaskDialogHost } from '../TaskDialogHost';

/** The real host, open — this component renders only while a dialog is up. */
function open(onDismiss: () => void = vi.fn()) {
  const view = render(
    <TaskDialogHost onDismiss={onDismiss}>
      <button type="button">Delete this task</button>
    </TaskDialogHost>
  );

  return { view, backdrop: screen.getByTestId('task-dialog-backdrop'), onDismiss };
}

afterEach(() => {
  disarmFences();
});

// ---------------------------------------------------------------------------

describe("fence 1: shortcuts.ts's covered()", () => {
  it('swallows q while the delete/merge dialog is open', () => {
    const opened = armShortcutSeams();

    open();
    press('q');

    expect(opened).toEqual([]);
  });

  it('swallows s too, which would otherwise open the search over the question', () => {
    const opened = armShortcutSeams();

    open();
    press('s');

    expect(opened).toEqual([]);
  });

  /**
   * ⚠️ THE CONTROL, AND IT IS NOT DECORATION. Without it a `covered()` that
   * answered `true` for everything — or a keydown listener that never bound at
   * all — would pass the two tests above for the wrong reason.
   */
  it('and lets both through again the moment the dialog goes', () => {
    const opened = armShortcutSeams();
    const { view } = open();

    press('q');
    expect(opened).toEqual([]);

    view.unmount();

    press('q');
    press('s');

    expect(opened).toEqual(['q', 's']);
  });
});

// ---------------------------------------------------------------------------

describe("fence 2: shortcuts.ts's drawerOnTop()", () => {
  /**
   * The chord path: Tab held, then a letter. A dialog over the panel means
   * the keystroke is meant for the dialog, and acting on the task underneath
   * changes a task the reader is no longer looking at — which for THIS dialog
   * is a task they have just been asked whether to delete.
   */
  it('refuses a Tab-held chord while the dialog is over the panel', () => {
    const fired = armChord();

    addPanel();
    open();

    chord();

    expect(fired).toEqual([]);
  });

  it('and fires the same chord once the dialog goes', () => {
    const fired = armChord();

    addPanel();

    const { view } = open();

    chord();
    expect(fired).toEqual([]);

    view.unmount();

    chord();

    expect(fired).toEqual(['d']);
  });
});

// ---------------------------------------------------------------------------

describe("fence 3: cursor/row.ts's elsewhereIsOpen()", () => {
  it('moves nothing on the page while the dialog is open', () => {
    const row = addRow();

    open();
    press('ArrowDown');

    expect(row.classList.contains('is-cursor')).toBe(false);
  });

  it('and the same arrow moves the cursor once the dialog goes', () => {
    const row = addRow();
    const { view } = open();

    press('ArrowDown');
    expect(row.classList.contains('is-cursor')).toBe(false);

    view.unmount();
    press('ArrowDown');

    expect(row.classList.contains('is-cursor')).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("fence 4: cursor/row.ts's click listener", () => {
  /**
   * ⚠️ THE ONE PATH THAT NEVER ASKS `elsewhereIsOpen()`, so it carries the
   * fence itself: `pressed.closest(DIALOG_OVER_PAGE)`. The merge dialog draws
   * a LIST OF TASKS — rows wearing `data-task-row` + `data-task-id`, because
   * that pair is `web/menu/row.ts`'s opt-in and a Tier A row has no class to
   * be found by — so this is the one dialog in the product where the row
   * inside is not a contrivance.
   *
   * ⚠️ AND THIS IS ALSO THE PROOF FOR `menu/row.ts`'s OWN FENCE, WHICH ASKS
   * THE SAME `closest()` QUESTION WITH `OVERLAY_ROOTS` — equal to
   * `DIALOG_OVER_PAGE` today, and `web/bug-report/__tests__/menuFence.test
   * .tsx` drives the ⋯ wiring end to end against the real module. What is
   * dialog-specific is whether `closest()` finds THIS root, which is here.
   */
  it('a press inside the dialog is not a press on the page', () => {
    const pageRow = addRow();
    const { backdrop } = open();
    const inDialog = rowInside(backdrop);

    click(inDialog);

    expect(inDialog.classList.contains('is-cursor')).toBe(false);
    expect(pageRow.classList.contains('is-cursor')).toBe(false);
  });

  it('a press on a row of the page still moves the cursor with no dialog over it', () => {
    const pageRow = addRow();

    click(pageRow);

    expect(pageRow.classList.contains('is-cursor')).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("the inert sweep's exemption", () => {
  /**
   * ⚠️ THE SECOND, SHARPER PATH FROM THE REVIEW, DRIVEN THROUGH THE REAL
   * `sweepInert()`. It is `TaskPanelHost`'s sweep that runs here in life —
   * its effect's deps are `[isOpen, isOverlay]`, so a placement flip re-runs
   * it with this dialog already open — but the function is the shared one and
   * the question is whether it spares this backdrop, which is `isOverlayExempt
   * ()`'s answer and nothing to do with which host called it.
   */
  it('a sweep that runs while the dialog is open leaves it answerable', () => {
    const { backdrop } = open();
    const marked = sweepInert(null);

    try {
      expect(backdrop.hasAttribute('inert')).toBe(false);
      expect(marked).not.toContain(backdrop);
    } finally {
      marked.forEach((node) => node.removeAttribute('inert'));
    }
  });
});

// ---------------------------------------------------------------------------

describe("the Escape stack", () => {
  /**
   * ⚠️ AND THE STOP IS THE POINT, NOT ONLY THE DISMISSAL. `TaskPanelHost`'s
   * own keydown listener is on `document` in the BUBBLE phase and closes the
   * whole panel; an Escape meant for this dialog that reached it would take
   * the task with it. `openOverlay()` binds on `window` in CAPTURE and calls
   * `stopImmediatePropagation()`, so the key never arrives — which is what
   * the second assertion watches for.
   */
  it('answers Escape and stops it before a document listener can close the panel', () => {
    const onDismiss = vi.fn();
    const behind = vi.fn();

    document.addEventListener('keydown', behind);

    try {
      open(onDismiss);
      press('Escape');

      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(behind).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', behind);
    }
  });

  /**
   * The release is the effect's cleanup, so a host torn down with a dialog
   * still on screen gives its place back. A leak here would put a dead entry
   * on top of every overlay opened afterwards, and Escape would reach none of
   * them.
   */
  it('gives its place in the stack back when it unmounts', () => {
    const before = openOverlayCount();
    const { view } = open();

    expect(openOverlayCount()).toBe(before + 1);

    view.unmount();

    expect(openOverlayCount()).toBe(before);
  });
});
