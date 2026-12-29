/**
 * The overdue-shift dialog: it sends an OFFSET IN DAYS and nothing else, the
 * choice goes back to the first option on every open, and the Escape that
 * shuts it is bound in the capture phase.
 */

import { fireEvent, render, screen } from '@testing-library/react';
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
import { openOverlayCount } from '../../../chrome/overlayInert';
import { ShiftDialog, type ShiftShape } from '../ShiftDialog';

const SHIFT: ShiftShape = {
  title: 'Reschedule everything late',
  said: 'The oldest lands on the day you pick; everything else keeps its gap.',
  startLabel: 'Start from',
  goLabel: 'Reschedule',
  cancelLabel: 'Cancel',
  closeLabel: 'Close',
  options: [
    { start: 0, word: 'Today', day: 'Mon 7 Sep', count: '6 tasks', reaches: 'Reaches Fri 18 Sep' },
    { start: 1, word: 'Tomorrow', day: 'Tue 8 Sep', count: '7 tasks', reaches: null },
  ],
};

function open(overrides: Partial<React.ComponentProps<typeof ShiftDialog>> = {}) {
  const onGo = vi.fn();
  const onClose = vi.fn();

  const view = render(<ShiftDialog shift={SHIFT} open busy={false} onClose={onClose} onGo={onGo} {...overrides} />);

  return { view, onGo, onClose };
}

describe('the dialog', () => {
  it('draws nothing while shut', () => {
    render(<ShiftDialog shift={SHIFT} open={false} busy={false} onClose={vi.fn()} onGo={vi.fn()} />);

    expect(screen.queryByTestId('home-shift-dialog')).toBeNull();
  });

  it('says every number the server worked out, and computes none', () => {
    open();

    expect(screen.getByText('6 tasks')).toBeTruthy();
    expect(screen.getByText('7 tasks')).toBeTruthy();
    // ⚠️ THE DATE, NOT THE WORD FOR IT — "Today" would be the same fact twice
    // under a heading that already says it.
    expect(screen.getByText('Mon 7 Sep')).toBeTruthy();
    expect(screen.getByText('Reaches Fri 18 Sep')).toBeTruthy();
  });

  it('offers the choices as one radio group and starts on the first', () => {
    open();

    expect(screen.getByRole('radiogroup', { name: 'Start from' })).toBeTruthy();
    expect(screen.getByTestId('home-shift-choice-0').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('home-shift-choice-1').getAttribute('aria-checked')).toBe('false');
  });

  it('sends the chosen offset, and nothing else', () => {
    const { onGo } = open();

    fireEvent.click(screen.getByTestId('home-shift-choice-1'));
    fireEvent.click(screen.getByTestId('home-shift-go'));

    expect(onGo).toHaveBeenCalledWith(1);
  });

  it('goes back to the first option on the next open', () => {
    const onGo = vi.fn();
    const view = render(<ShiftDialog shift={SHIFT} open busy={false} onClose={vi.fn()} onGo={onGo} />);

    fireEvent.click(screen.getByTestId('home-shift-choice-1'));
    view.rerender(<ShiftDialog shift={SHIFT} open={false} busy={false} onClose={vi.fn()} onGo={onGo} />);
    view.rerender(<ShiftDialog shift={SHIFT} open busy={false} onClose={vi.fn()} onGo={onGo} />);

    // A reader who picked "Tomorrow" an hour ago must not find that answer
    // standing over a backlog that has moved.
    expect(screen.getByTestId('home-shift-choice-0').getAttribute('aria-checked')).toBe('true');
  });

  it('shuts for the round trip, so the backlog is not slid forward twice', () => {
    open({ busy: true });

    expect((screen.getByTestId('home-shift-go') as HTMLButtonElement).disabled).toBe(true);
  });

  it('closes on the veil, on Cancel and on the ✕', () => {
    const { onClose } = open();

    fireEvent.click(screen.getByTestId('home-shift-veil'));
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByTestId('home-shift-close'));

    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('closes on Escape, and hears it even where a field would have swallowed it', () => {
    // react-native-web's `TextInput.handleKeyDown` calls `stopPropagation()` on
    // EVERY keydown, so a bubble-phase document listener misses Escape typed
    // into any field on the page. Capture runs before the target.
    const { onClose } = open();
    const stopper = document.createElement('input');

    document.body.appendChild(stopper);
    stopper.addEventListener('keydown', (event) => event.stopPropagation());

    fireEvent.keyDown(stopper, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);

    stopper.remove();
  });

  it('moves the focus into itself, off the control that is now behind a scrim', () => {
    open();

    expect(document.activeElement).toBe(screen.getByTestId('home-shift-choice-0'));
  });
});

// ---------------------------------------------------------------------------
// The overlay seam — round 5's adversarial review, finding 4.
//
// ⚠️ WHAT THE ABSENCE COST. This dialog's Blade twin WAS a `uk-modal`, so
// `.uk-modal.uk-open` — the whole of `DIALOG_OVER_PAGE` until round 4b-i —
// showed it to every fence in the product for free. The React flip took the
// class away and put nothing in its place, so from the Home flip until round 5
// `shortcuts.ts`'s `covered()` answered FALSE with this confirmation on screen:
// `q` threw quick add over it and `s` opened the search box, over the question
// guarding the largest single write Home makes.
//
// ⚠️ THE ACCEPTANCE CHECK IS THE MUTATION. Take `{...{ [OVERLAY_ATTR]: '' }}`
// off `ShiftDialog.tsx`'s outer node and every fence test below must fail.
// ---------------------------------------------------------------------------

describe('the overlay seam', () => {
  afterEach(() => {
    disarmFences();
  });

  it("is seen by shortcuts.ts's covered(): q and s are swallowed while it is up", () => {
    const opened = armShortcutSeams();

    open();

    press('q');
    press('s');

    expect(opened).toEqual([]);
  });

  /** The control: without it, a fence that answered `true` for everything would pass above. */
  it('and lets both through again the moment it closes', () => {
    const opened = armShortcutSeams();
    const view = render(<ShiftDialog shift={SHIFT} open busy={false} onClose={vi.fn()} onGo={vi.fn()} />);

    press('q');
    expect(opened).toEqual([]);

    view.rerender(<ShiftDialog shift={SHIFT} open={false} busy={false} onClose={vi.fn()} onGo={vi.fn()} />);

    press('q');
    press('s');

    expect(opened).toEqual(['q', 's']);
  });

  it("is seen by shortcuts.ts's drawerOnTop(): a Tab-held chord is refused over the panel", () => {
    const fired = armChord();

    addPanel();
    open();

    chord();

    expect(fired).toEqual([]);
  });

  it("is seen by cursor/row.ts's elsewhereIsOpen(): an arrow moves nothing on the page", () => {
    const row = addRow();

    open();
    press('ArrowDown');

    expect(row.classList.contains('is-cursor')).toBe(false);
  });

  it("is seen by cursor/row.ts's click listener: a press inside it is not a press on the page", () => {
    const pageRow = addRow();

    open();

    const inDialog = rowInside(screen.getByTestId('home-shift-overlay'));

    click(inDialog);

    expect(inDialog.classList.contains('is-cursor')).toBe(false);
    expect(pageRow.classList.contains('is-cursor')).toBe(false);
  });

  /**
   * ⚠️ AND THE STACK, NOT A LISTENER OF ITS OWN. Escape used to be this
   * file's own `document`-capture listener, which answered whether or not
   * anything was drawn over this dialog — two open overlays, one press, both
   * gone. `openOverlay()` answers only from the top of the stack, and the
   * place is given back when the dialog closes; a leak would put a dead entry
   * over every overlay opened afterwards.
   */
  it('takes a place in the Escape stack while open, and gives it back when it closes', () => {
    const before = openOverlayCount();
    const onClose = vi.fn();
    const view = render(<ShiftDialog shift={SHIFT} open busy={false} onClose={onClose} onGo={vi.fn()} />);

    expect(openOverlayCount()).toBe(before + 1);

    press('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);

    view.rerender(<ShiftDialog shift={SHIFT} open={false} busy={false} onClose={onClose} onGo={vi.fn()} />);

    expect(openOverlayCount()).toBe(before);
  });

  /**
   * ⚠️ THE CALLBACK THE STACK HOLDS IS READ THROUGH A REF, AND THIS IS WHY.
   * `Home.tsx:1013` passes an inline `() => setShiftOpen(false)`, so a Home
   * re-render hands this component a brand-new `onClose`. Handed straight to
   * `openOverlay()` that would be a release and a fresh push per render — a
   * jump back to the top of the stack over whatever opened above — and the
   * count below is what says it does not happen. The second half is that the
   * ref is not stale: the Escape must call the CURRENT `onClose`, not the one
   * that was passed when the dialog opened.
   */
  it('does not re-push on every render, and still answers with the current onClose', () => {
    const first = vi.fn();
    const view = render(<ShiftDialog shift={SHIFT} open busy={false} onClose={first} onGo={vi.fn()} />);
    const held = openOverlayCount();

    const second = vi.fn();
    view.rerender(<ShiftDialog shift={SHIFT} open busy={false} onClose={second} onGo={vi.fn()} />);

    expect(openOverlayCount()).toBe(held);

    press('Escape');

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
