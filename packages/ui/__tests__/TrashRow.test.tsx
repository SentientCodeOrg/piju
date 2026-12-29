/**
 * The one piece of the bin meant to survive a change of renderer.
 *
 * ⚠️ THE ROW IS TIER A, WHICH IS THE REASON IT HAS ITS OWN TESTS RATHER THAN
 * BEING COVERED THROUGH THE SCREEN. `screens/__tests__/Trash.test.tsx` asserts
 * decisions the SCREEN makes — which controls exist, and when. This asserts
 * what the ROW promises anybody who draws it, on the web today and under
 * react-native-web later: that `actionable` is what withholds every control,
 * that the tick announces itself as a checkbox, and that each press reaches the
 * callback it was given and no other. A component that crosses renderers needs
 * its contract written down somewhere that does not mention a renderer.
 *
 * ⚠️ AND THE DESTRUCTIVE ACT IS ASSERTED SEPARATELY FROM RESTORE, deliberately.
 * They sit next to each other, only one of them can be taken back, and a wiring
 * mistake between two adjacent buttons is the kind that reads as correct.
 *
 * ⚠️ NO STRINGS ARE TRANSLATED HERE, BECAUSE THE ROW TRANSLATES NOTHING. Every
 * label arrives finished, which is what lets the same component take Font
 * Awesome on the web and a Phosphor glyph on a phone. Passing recognisable
 * literals is the test of that, not a shortcut around a translator.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { TrashRow } from '../components/TrashRow';

function draw(over: Partial<React.ComponentProps<typeof TrashRow>> = {}) {
  return render(
    <TrashRow
      title="Send Q3 receipts"
      spaceName="Product"
      remaining="6 days left"
      selectLabel="Select Send Q3 receipts"
      restoreLabel="Restore"
      purgeLabel="Delete permanently"
      {...over}
    />
  );
}

describe('what the row draws', () => {
  it('names the task and the board it would come back to', () => {
    draw();

    expect(screen.getByText('Send Q3 receipts')).toBeTruthy();
    // This list crosses boards, so the board is named on every row — it is the
    // only thing that says where a restore would put the task back.
    expect(screen.getByText('Product')).toBeTruthy();
    expect(screen.getByText('6 days left')).toBeTruthy();
  });

  it('draws the optional facts only when it is given them', () => {
    const { unmount } = draw();

    expect(screen.queryByText('3 sub-tasks')).toBeNull();
    expect(screen.queryByText('Deleted by Dan')).toBeNull();

    unmount();
    draw({ subtasks: '3 sub-tasks', deletedBy: 'Deleted by Dan' });

    expect(screen.getByText('3 sub-tasks')).toBeTruthy();
    expect(screen.getByText('Deleted by Dan')).toBeTruthy();
  });

  it('draws the icons it was handed rather than knowing any', () => {
    draw({
      actionable: true,
      restoreIcon: <i data-testid="restore-icon" />,
      purgeIcon: <i data-testid="purge-icon" />,
    });

    expect(screen.getByTestId('restore-icon')).toBeTruthy();
    expect(screen.getByTestId('purge-icon')).toBeTruthy();
  });

  /**
   * ⚠️ `title` IS NOT IN react-native-web'S PROP ALLOWLIST, SO A PLAIN PASSTHROUGH
   * DROPS IT SILENTLY — no error, no failing assertion, just a tooltip that used
   * to appear and now does not. `@piju/ui`'s `Text` and `Pressable` set it
   * through a ref instead (`useTitledRef` in `primitives.tsx`); this is what
   * would have caught it reverting to a plain prop.
   */
  it('keeps the hover tooltip a truncated title needs', () => {
    draw({ actionable: true });

    expect(screen.getByText('Send Q3 receipts').getAttribute('title')).toBe('Send Q3 receipts');
    expect(screen.getByLabelText('Delete permanently').getAttribute('title')).toBe('Delete permanently');
  });
});

describe('a reader who may not act', () => {
  /**
   * ⚠️ THE WHOLE POINT OF `actionable`. A reader with view rights everywhere
   * gets a list and no controls at all — not disabled ones. A disabled button
   * says "you could do this if something changed"; there is nothing that could
   * change, so drawing it would be a lie the reader has to test by clicking.
   */
  it('gets no tick, no restore and no purge', () => {
    draw();

    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByLabelText('Restore')).toBeNull();
    expect(screen.queryByLabelText('Delete permanently')).toBeNull();
  });

  it('still sees the row, the board and how long is left', () => {
    draw();

    expect(screen.getByText('Send Q3 receipts')).toBeTruthy();
    expect(screen.getByText('6 days left')).toBeTruthy();
  });
});

describe('the tick', () => {
  /**
   * ⚠️ IT IS A `Pressable`, NOT AN `<input type=checkbox>`, because React
   * Native has no checkbox — so the ONLY thing that makes it announce as one is
   * the role and the state. That is a promise to a screen reader, and it is
   * exactly the kind of thing a port silently drops.
   */
  it('announces itself as a checkbox, unchecked', () => {
    draw({ actionable: true });

    const tick = screen.getByRole('checkbox');

    expect(tick.getAttribute('aria-checked')).toBe('false');
    expect(tick.getAttribute('aria-label')).toBe('Select Send Q3 receipts');
  });

  it('says so when the row is selected', () => {
    draw({ actionable: true, selected: true });

    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true');
  });

  it('reaches onSelect and nothing else', () => {
    const onSelect = vi.fn();
    const onRestore = vi.fn();
    const onPurge = vi.fn();

    draw({ actionable: true, onSelect, onRestore, onPurge });
    fireEvent.click(screen.getByRole('checkbox'));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onRestore).not.toHaveBeenCalled();
    expect(onPurge).not.toHaveBeenCalled();
  });
});

describe('the two acts', () => {
  it('restores through onRestore', () => {
    const onRestore = vi.fn();
    const onPurge = vi.fn();

    draw({ actionable: true, onRestore, onPurge });
    fireEvent.click(screen.getByLabelText('Restore'));

    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(onPurge).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ THE ONE THAT CANNOT BE TAKEN BACK. If these two were ever crossed, the
   * screen's confirmation dialog would open on Restore and a press of "Delete
   * permanently" would quietly put the task back — the second of which nobody
   * would report and the first of which everybody would.
   */
  it('purges through onPurge', () => {
    const onRestore = vi.fn();
    const onPurge = vi.fn();

    draw({ actionable: true, onRestore, onPurge });
    fireEvent.click(screen.getByLabelText('Delete permanently'));

    expect(onPurge).toHaveBeenCalledTimes(1);
    expect(onRestore).not.toHaveBeenCalled();
  });

  /**
   * ⚠️ NOT A `<button>` TAG SINCE `@piju/ui` STARTED WRAPPING REAL
   * react-native-web — its `Pressable` has exactly one host element and it is
   * never `button` (see `packages/ui/primitives.tsx`). What survives, and
   * what this asserts instead, is the same thing a `<button>` gives for free:
   * a role a screen reader announces and a tab stop a keyboard reaches.
   */
  it('is keyboard-reachable, so a keyboard reaches both', () => {
    draw({ actionable: true });

    const restore = screen.getByLabelText('Restore');
    const purge = screen.getByLabelText('Delete permanently');

    expect(restore.getAttribute('role')).toBe('button');
    expect(restore.getAttribute('tabindex')).toBe('0');
    expect(purge.getAttribute('role')).toBe('button');
    expect(purge.getAttribute('tabindex')).toBe('0');
  });
});

describe('the purge button colour', () => {
  /**
   * ⚠️ ALL THREE PROPERTIES, NOT TWO. `.tasks-trash-purge` rests at `color:
   * var(--faint)` and its hover moves border, background AND colour to
   * `--brick` (`app.css:15295-15314`). Border and background already moved;
   * a resting `brick` had made the colour itself permanent, so the hover's
   * own colour change was invisible — this fails if that regresses.
   */
  it('rests at a quiet colour and moves to brick on hover, back again on leave', () => {
    draw({ actionable: true });

    const purge = screen.getByLabelText('Delete permanently');
    const resting = getComputedStyle(purge).color;

    fireEvent.pointerEnter(purge);
    const hoveredColor = getComputedStyle(purge).color;
    expect(hoveredColor).not.toBe(resting);

    fireEvent.pointerLeave(purge);
    expect(getComputedStyle(purge).color).toBe(resting);
  });
});

describe('how long is left', () => {
  /**
   * ⚠️ `urgent` IS A COLOUR DECISION MADE BY THE CALLER, and the row must not
   * re-derive it: "Expired" is urgent for a task that ran out and merely a fact
   * for one whose board was deleted. The row cannot tell those apart and is not
   * asked to — so what is asserted is that the flag CHANGES the drawing at all,
   * which is the part a port drops.
   */
  it('draws the remaining words differently when the caller says they alarm', () => {
    const calm = draw({ remaining: 'Expires today' });
    const calmHtml = calm.container.innerHTML;

    expect(screen.getByText('Expires today')).toBeTruthy();
    calm.unmount();

    const loud = draw({ remaining: 'Expires today', urgent: true });

    expect(screen.getByText('Expires today')).toBeTruthy();
    // Same words, different drawing. What changes is `--brick` on the chip and
    // its text; asserting the exact colour here would be asserting the palette.
    expect(loud.container.innerHTML).not.toBe(calmHtml);
  });
});
