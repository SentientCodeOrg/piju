/**
 * `DeleteTaskDialog` and `MergeDialog` — the task drawer's two confirm
 * surfaces. Exercised with props and callbacks only; neither knows a
 * transport.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import { DeleteTaskDialog, type DeleteTaskDialogProps, MergeDialog, type MergeDialogProps } from '../../../components/app/task/TaskDialogs';
import { rem } from '../../rem';

/** jsdom normalises an inline colour to `rgb(…)`, whatever hex string set it — `Badge.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

function deleteProps(over: Partial<DeleteTaskDialogProps> = {}): DeleteTaskDialogProps {
  return {
    open: true,
    title: 'Delete this task?',
    body: 'This also deletes 2 subtasks.',
    confirmLabel: 'Delete',
    cancelLabel: 'Cancel',
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    ...over,
  };
}

describe('DeleteTaskDialog', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<DeleteTaskDialog {...deleteProps({ open: false })} />);

    expect(container.firstChild).toBeNull();
  });

  it('draws the title and the finished consequence sentence', () => {
    render(<DeleteTaskDialog {...deleteProps()} />);

    expect(screen.getByText('Delete this task?')).toBeTruthy();
    expect(screen.getByText('This also deletes 2 subtasks.')).toBeTruthy();
  });

  it('confirms with no typed name — a task delete is a plain yes/no', () => {
    const onConfirm = vi.fn();

    render(<DeleteTaskDialog {...deleteProps({ onConfirm })} />);
    fireEvent.click(screen.getByText('Delete'));

    expect(onConfirm).toHaveBeenCalledWith();
  });

  it('cancels', () => {
    const onCancel = vi.fn();

    render(<DeleteTaskDialog {...deleteProps({ onCancel })} />);
    fireEvent.click(screen.getByText('Cancel'));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('draws no "keep" control with no keepLabel — the plain two-button shape', () => {
    render(<DeleteTaskDialog {...deleteProps()} />);

    expect(screen.queryByTestId('task-delete-dialog-keep')).toBeNull();
  });

  describe('the three-way choice — sub-tasks to ask about', () => {
    function threeWayProps(over: Partial<DeleteTaskDialogProps> = {}): DeleteTaskDialogProps {
      return deleteProps({
        body: 'It goes to the bin, and you can bring it back from there.',
        note: 'What about the 2 sub-tasks under it?',
        confirmLabel: 'Delete them too',
        keepLabel: 'Keep them',
        onKeep: vi.fn(),
        ...over,
      });
    }

    it('draws Cancel, Keep and Delete — three doors, not two', () => {
      render(<DeleteTaskDialog {...threeWayProps()} />);

      expect(screen.getByTestId('task-delete-dialog-cancel')).toBeTruthy();
      expect(screen.getByTestId('task-delete-dialog-keep')).toBeTruthy();
      expect(screen.getByTestId('task-delete-dialog-go')).toBeTruthy();
    });

    it('fires onKeep from the keep control, never onConfirm', () => {
      const onKeep = vi.fn();
      const onConfirm = vi.fn();

      render(<DeleteTaskDialog {...threeWayProps({ onKeep, onConfirm })} />);
      fireEvent.click(screen.getByTestId('task-delete-dialog-keep'));

      expect(onKeep).toHaveBeenCalledTimes(1);
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it('fires onConfirm from the delete control, never onKeep', () => {
      const onKeep = vi.fn();
      const onConfirm = vi.fn();

      render(<DeleteTaskDialog {...threeWayProps({ onKeep, onConfirm })} />);
      fireEvent.click(screen.getByTestId('task-delete-dialog-go'));

      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onKeep).not.toHaveBeenCalled();
    });
  });

  /**
   * Adversarial review finding 1: "Keep them" drawn with `tone="ghost"` —
   * the SAME tone `Cancel` beside it already uses — reads as a second
   * Cancel. `resources/css/app-drawer.css:4668-4673`'s own words: an
   * outlined "Keep them" beside a filled "Delete them too" "would read as
   * the cancel of the pair — which is the one thing it is not." `Keep` is
   * hand-rolled with `tokens.forest` (outlined at rest, filled with
   * `tokens['on-accent']` text on hover) rather than a fourth `Button` tone —
   * `system/Button.tsx` was checked first and offers only `primary`/
   * `danger`/`ghost`; `ConfirmDialog.tsx`'s own `confirmForest`/`confirmBrick`
   * styles are the precedent for painting a colour that tone has none of.
   */
  describe('the Keep control’s own colour (adversarial review finding 1)', () => {
    function threeWayProps(over: Partial<DeleteTaskDialogProps> = {}): DeleteTaskDialogProps {
      return deleteProps({
        body: 'It goes to the bin, and you can bring it back from there.',
        note: 'What about the 2 sub-tasks under it?',
        confirmLabel: 'Delete them too',
        keepLabel: 'Keep them',
        onKeep: vi.fn(),
        ...over,
      });
    }

    it('is outlined in the product’s forest green, not Cancel’s ghost tone', () => {
      render(<DeleteTaskDialog {...threeWayProps()} />);

      const cancel = screen.getByTestId('task-delete-dialog-cancel');
      const keep = screen.getByTestId('task-delete-dialog-keep');
      const cancelText = screen.getByText('Cancel');
      const keepText = screen.getByText('Keep them');

      // `getComputedStyle`, not `.style.borderColor` — react-native-web
      // routes a composed border (width + style + colour together) through
      // its own atomic classes rather than a plain inline `border-color`;
      // `MineTimelineBar.test.tsx`'s own precedent note says the same.
      expect(getComputedStyle(keep).borderColor).toBe(rgb(light.forest));
      expect(getComputedStyle(keep).borderColor).not.toBe(getComputedStyle(cancel).borderColor);
      expect(keepText.style.color).toBe(rgb(light.forest));
      expect(keepText.style.color).not.toBe(cancelText.style.color);
    });

    it('is not filled at rest, unlike Delete’s solid red', () => {
      render(<DeleteTaskDialog {...threeWayProps()} />);

      const keep = screen.getByTestId('task-delete-dialog-keep');
      const go = screen.getByTestId('task-delete-dialog-go');

      expect(go.style.backgroundColor).toBe(rgb(light.brick));
      expect(keep.style.backgroundColor).not.toBe(rgb(light.brick));
      expect(keep.style.backgroundColor).not.toBe(rgb(light.forest));
    });

    it('fills with forest and flips its text to on-accent on hover, then reverts', () => {
      render(<DeleteTaskDialog {...threeWayProps()} />);

      const keep = screen.getByTestId('task-delete-dialog-keep');
      const keepText = screen.getByText('Keep them');

      fireEvent.pointerEnter(keep);

      expect(keep.style.backgroundColor).toBe(rgb(light.forest));
      expect(keepText.style.color).toBe(rgb(light['on-accent']));

      fireEvent.pointerLeave(keep);

      expect(keep.style.backgroundColor).not.toBe(rgb(light.forest));
      expect(keepText.style.color).toBe(rgb(light.forest));
    });
  });

  /**
   * U2's own five additive props — `costs`, `keptNote`, `hint`, `busy`,
   * `icon` — for `DeleteDialogHost.tsx`'s port of
   * `window.TasksDeleteDialog.ask()`. None of the tests above pass any of
   * them, so the two branches they exercise (delegate to `ConfirmPanel`, the
   * three-button hand roll) are proof the widening left both alone.
   */
  describe('the five additive props (U2 — DeleteDialogHost.tsx’s own dialog)', () => {
    it('draws keptNote as page content even with no keep control at all (a leaf with kept siblings)', () => {
      render(
        <DeleteTaskDialog
          {...deleteProps({
            keptNote: '2 sub-tasks are on spaces of their own, so they stay there whatever you choose.',
          })}
        />
      );

      expect(
        screen.getByText('2 sub-tasks are on spaces of their own, so they stay there whatever you choose.')
      ).toBeTruthy();
      // The leaf shape survives: no keepLabel/onKeep was given, so there is
      // still no third door, only the extra sentence.
      expect(screen.queryByTestId('task-delete-dialog-keep')).toBeNull();
      expect(screen.getByTestId('task-delete-dialog-go')).toBeTruthy();
    });

    // Mutation 4 of the combined check: "draw the two cost sentences as a
    // `title`/tooltip instead of page content". `getByText` only matches
    // rendered TEXT CONTENT — a sentence moved into a `title` attribute
    // disappears from what it can find, so this fails under that mutation.
    it('draws every cost sentence as page content, in order, never a title/tooltip', () => {
      render(
        <DeleteTaskDialog
          {...threeWayPropsFor({
            costs: ['They become tasks of their own, where this one was.', '5 sub-tasks go to the bin with it.'],
          })}
        />
      );

      const keep = screen.getByTestId('task-delete-dialog-keep');
      const go = screen.getByTestId('task-delete-dialog-go');
      const costsList = screen.getByTestId('task-delete-dialog-costs');

      expect(screen.getByText('They become tasks of their own, where this one was.')).toBeTruthy();
      expect(screen.getByText('5 sub-tasks go to the bin with it.')).toBeTruthy();
      expect(keep.getAttribute('title')).toBeFalsy();
      expect(go.getAttribute('title')).toBeFalsy();

      // Adversarial review finding 4: named "in order" but never asserted.
      // This view draws `props.costs` with a plain `.map`, in array order —
      // pinned here so a caller's own order (`DeleteDialogHost.tsx`'s own
      // "keep cost, then go cost") survives unreordered.
      const costsText = costsList.textContent ?? '';
      const firstIndex = costsText.indexOf('They become tasks of their own, where this one was.');
      const secondIndex = costsText.indexOf('5 sub-tasks go to the bin with it.');
      expect(firstIndex).toBeGreaterThanOrEqual(0);
      expect(secondIndex).toBeGreaterThan(firstIndex);
    });

    it('draws no cost list at all when costs is left out', () => {
      render(<DeleteTaskDialog {...threeWayPropsFor({})} />);

      expect(screen.queryByTestId('task-delete-dialog-costs')).toBeNull();
    });

    it('draws the hint under the buttons only when given', () => {
      const { rerender } = render(
        <DeleteTaskDialog {...threeWayPropsFor({ hint: 'Could not work out what this delete would take.' })} />
      );

      expect(screen.getByText('Could not work out what this delete would take.')).toBeTruthy();

      rerender(<DeleteTaskDialog {...threeWayPropsFor({})} />);

      expect(screen.queryByTestId('task-delete-dialog-hint')).toBeNull();
    });

    it('busy disables all three buttons, cancel included', () => {
      render(<DeleteTaskDialog {...threeWayPropsFor({ busy: true })} />);

      expect(screen.getByTestId('task-delete-dialog-cancel').hasAttribute('disabled')).toBe(true);
      expect(screen.getByTestId('task-delete-dialog-keep').hasAttribute('disabled')).toBe(true);
      expect(screen.getByTestId('task-delete-dialog-go').hasAttribute('disabled')).toBe(true);
    });

    it('busy left out leaves every button enabled, exactly as before this widening', () => {
      render(<DeleteTaskDialog {...threeWayPropsFor({})} />);

      expect(screen.getByTestId('task-delete-dialog-cancel').hasAttribute('disabled')).toBe(false);
      expect(screen.getByTestId('task-delete-dialog-keep').hasAttribute('disabled')).toBe(false);
      expect(screen.getByTestId('task-delete-dialog-go').hasAttribute('disabled')).toBe(false);
    });

    // `busy` alone (no keepLabel, no keptNote/costs/hint) still has to reach
    // the hand-rolled branch — `ConfirmPanel` has no door for `disabled` at
    // all, so a leaf caller who passes only `busy` would otherwise draw an
    // always-enabled Delete button while closing.
    it('busy alone, on the plain two-button leaf shape, still disables Delete', () => {
      render(<DeleteTaskDialog {...deleteProps({ busy: true })} />);

      expect(screen.queryByTestId('task-delete-dialog-keep')).toBeNull();
      expect(screen.getByTestId('task-delete-dialog-go').hasAttribute('disabled')).toBe(true);
    });

    // Adversarial review finding 2: `task-dialogs.blade.php:173-175` puts
    // `<i class="fas fa-trash">` inside the Delete control; the port drew
    // none. `Button`'s own `icon` prop already exists — this only had to be
    // threaded.
    it('draws the given icon on the Delete control, hand-rolled branch', () => {
      render(<DeleteTaskDialog {...threeWayPropsFor({ icon: <span data-testid="trash-glyph" /> })} />);

      const go = screen.getByTestId('task-delete-dialog-go');

      expect(go.querySelector('[data-testid="trash-glyph"]')).not.toBeNull();
    });

    it('draws no icon slot at all when icon is left out', () => {
      render(<DeleteTaskDialog {...threeWayPropsFor({})} />);

      expect(screen.queryByTestId('trash-glyph')).toBeNull();
    });

    // `icon` alone (no keepLabel, no costs/keptNote/hint/busy) still has to
    // reach the hand-rolled branch — `ConfirmPanel`'s confirm button has no
    // door for an icon at all, so a leaf caller who passed only `icon` would
    // otherwise lose it silently to the delegated branch.
    it('icon alone, on the plain two-button leaf shape, still reaches the hand-rolled Delete control', () => {
      render(<DeleteTaskDialog {...deleteProps({ icon: <span data-testid="trash-glyph" /> })} />);

      expect(screen.queryByTestId('task-delete-dialog-keep')).toBeNull();
      const go = screen.getByTestId('task-delete-dialog-go');
      expect(go.querySelector('[data-testid="trash-glyph"]')).not.toBeNull();
    });

    function threeWayPropsFor(over: Partial<DeleteTaskDialogProps>): DeleteTaskDialogProps {
      return deleteProps({
        body: 'It goes to the bin, and you can bring it back from there.',
        note: 'What about the 2 sub-tasks under it?',
        confirmLabel: 'Delete them too',
        keepLabel: 'Keep them',
        onKeep: vi.fn(),
        ...over,
      });
    }
  });

  /**
   * ⚠️ ROUND 4a — THE NUMBERS ARE `resources/css/app-drawer.css:4587-4655`'s,
   * READ OFF THE STYLESHEET AND CHECKED AGAINST THE EIGHT REFERENCE SHOTS,
   * NOT REASONED FROM THE CLASS NAMES. At a 16px root:
   *
   *   .tasks-delete-title     1rem   → 16     / 700 / --ink
   *   .tasks-delete-note      .76rem → 12.16  / --faint / 1.4 → 17.024
   *   .tasks-delete-kept      .76rem → 12.16  / --faint / 1.4
   *   .tasks-delete-hint      .76rem → 12.16  / --faint / 1.4
   *   .tasks-delete-question  .85rem → 13.6   / 700 / --ink / 1.4 → 19.04
   *   .tasks-delete-cost      .74rem → 11.84  / --faint / 1.4 → 16.576
   *
   * The question is the one that matters most and the one the port lost: it
   * is the sentence the two buttons answer, and it had shipped at 12px
   * unweighted `--muted` — the QUIETEST line in a box whose stylesheet calls
   * it "the loudest line in the dialog".
   */
  describe('the Blade’s own type scale (round 4a, measured)', () => {
    function threeWay(over: Partial<DeleteTaskDialogProps> = {}): DeleteTaskDialogProps {
      return deleteProps({
        body: 'It goes to the bin, and you can bring it back from there.',
        keptNote: '2 sub-tasks are on spaces of their own, so they stay there whatever you choose.',
        note: 'What about the 2 sub-tasks under it?',
        costs: ['They become tasks of their own, where this one was.', '2 sub-tasks go to the bin with it.'],
        confirmLabel: 'Delete them too',
        keepLabel: 'Keep them',
        onKeep: vi.fn(),
        ...over,
      });
    }

    it('the question is bold, ink and a step larger than the prose — never a muted footnote', () => {
      render(<DeleteTaskDialog {...threeWay()} />);

      const question = screen.getByText('What about the 2 sub-tasks under it?');

      expect(question.style.fontWeight).toBe('700');
      expect(question.style.fontSize).toBe(rem(13.6));
      expect(question.style.lineHeight).toBe(rem(19.04));
      expect(question.style.color).toBe(rgb(light.ink));
      expect(question.style.color).not.toBe(rgb(light.muted));
    });

    it('the question is louder than the bin note above it, not quieter', () => {
      render(<DeleteTaskDialog {...threeWay()} />);

      const question = screen.getByText('What about the 2 sub-tasks under it?');
      const body = screen.getByText('It goes to the bin, and you can bring it back from there.');

      expect(Number.parseFloat(question.style.fontSize)).toBeGreaterThan(Number.parseFloat(body.style.fontSize));
      expect(question.style.fontWeight).toBe('700');
      expect(body.style.fontWeight).not.toBe('700');
    });

    it('the bin note, the kept note and the hint are one rule — .76rem at --faint', () => {
      render(<DeleteTaskDialog {...threeWay({ hint: 'Could not work out what this delete would take.' })} />);

      const lines = [
        screen.getByText('It goes to the bin, and you can bring it back from there.'),
        screen.getByText('2 sub-tasks are on spaces of their own, so they stay there whatever you choose.'),
        screen.getByText('Could not work out what this delete would take.'),
      ];

      for (const line of lines) {
        expect(line.style.fontSize).toBe(rem(12.16));
        expect(line.style.lineHeight).toBe(rem(17.024));
        expect(line.style.color).toBe(rgb(light.faint));
      }
    });

    it('the title is 1rem, the heading’s own size', () => {
      render(<DeleteTaskDialog {...threeWay()} />);

      expect(screen.getByText('Delete this task?').style.fontSize).toBe(rem(16));
    });

    it('each cost sentence is .74rem at --faint, quieter than the question it explains', () => {
      render(<DeleteTaskDialog {...threeWay()} />);

      const cost = screen.getByText('2 sub-tasks go to the bin with it.');

      expect(cost.style.fontSize).toBe(rem(11.84));
      expect(cost.style.lineHeight).toBe(rem(16.576));
      expect(cost.style.color).toBe(rgb(light.faint));
    });
  });

  /**
   * ⚠️ THE KEEP CONTROL'S FOCUS RING IS DRAWN OUTSIDE ITS BORDER, NOT OVER
   * IT. `resources/css/piju-ui.css` gives every React pressable in the
   * product `outline: 2px solid var(--accent); outline-offset: -2px` — INSIDE
   * the control's own 1px border, because that rule names all 422 at once and
   * an outward ring is clipped wherever one sits flush in a rounded
   * `overflow: hidden` row. On this one control that default paints over the
   * `--forest` border, and this is the button `DeleteDialogHost` focuses the
   * instant the dialog opens — so the first thing the reader sees is a "Keep
   * them" with no green on it at all, which is exactly the reading
   * `app-drawer.css:4664-4667` refuses ("would read as the cancel of the
   * pair"). Blade keeps the border: `.tasks-delete-keep` declares no
   * `:focus-visible` of its own, so the browser's ring lands outside the box
   * (measured, `shots/delete--many-subtasks.png`). `piju-ui.css` names the
   * escape hatch itself — "an inline `outlineOffset` beats this file without
   * a fight".
   */
  describe('the Keep control’s focus ring (round 4a)', () => {
    it('pushes the ring clear of its own forest border rather than letting it paint over it', () => {
      render(
        <DeleteTaskDialog
          {...deleteProps({
            note: 'What about the 2 sub-tasks under it?',
            confirmLabel: 'Delete them too',
            keepLabel: 'Keep them',
            onKeep: vi.fn(),
          })}
        />
      );

      const keep = screen.getByTestId('task-delete-dialog-keep');
      const offset = Number.parseFloat(keep.style.outlineOffset);

      // Anything not strictly positive leaves the stylesheet's own -2px in
      // force, and a ring at -2px covers a 1px border exactly.
      expect(Number.isNaN(offset)).toBe(false);
      expect(offset).toBeGreaterThan(0);
      expect(getComputedStyle(keep).borderColor).toBe(rgb(light.forest));
    });
  });
});

function mergeProps(over: Partial<MergeDialogProps> = {}): MergeDialogProps {
  return {
    open: true,
    phase: 'pick',
    title: 'Merge with…',
    cancelLabel: 'Cancel',
    searchPlaceholder: 'Search tasks…',
    onQueryChange: vi.fn(),
    state: null,
    options: [],
    onPick: vi.fn(),
    sentence: null,
    moves: [],
    binNote: 'Restoring it later gives back the task, not the conversation.',
    swapLabel: null,
    onSwap: vi.fn(),
    onBack: vi.fn(),
    backLabel: 'Back',
    goLabel: 'Merge',
    busy: false,
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    testID: 'merge',
    ...over,
  };
}

describe('MergeDialog — pick phase', () => {
  it('renders nothing when closed', () => {
    const { container } = render(<MergeDialog {...mergeProps({ open: false })} />);

    expect(container.firstChild).toBeNull();
  });

  it('reports every keystroke through onQueryChange', () => {
    const onQueryChange = vi.fn();

    render(<MergeDialog {...mergeProps({ onQueryChange })} />);
    fireEvent.change(screen.getByPlaceholderText('Search tasks…'), { target: { value: 'dup' } });

    expect(onQueryChange).toHaveBeenCalledWith('dup');
  });

  it('draws a finished state line, not a client-composed one', () => {
    render(<MergeDialog {...mergeProps({ state: 'No task by that name can be merged into this one.' })} />);

    expect(screen.getByTestId('merge-state').textContent).toBe('No task by that name can be merged into this one.');
  });

  it('draws one row per option, with its space beside the title', () => {
    render(
      <MergeDialog
        {...mergeProps({
          options: [{ id: 4, title: 'Ship the invoice', done: false, space: 'Billing' }],
        })}
      />,
    );

    const row = screen.getByTestId('merge-option-4');

    expect(row.textContent).toContain('Ship the invoice');
    expect(row.textContent).toContain('Billing');
  });

  it('hands the whole option back on pick', () => {
    const onPick = vi.fn();
    const option = { id: 4, title: 'Ship the invoice', done: false, space: 'Billing' };

    render(<MergeDialog {...mergeProps({ options: [option], onPick })} />);
    fireEvent.click(screen.getByTestId('merge-option-4'));

    expect(onPick).toHaveBeenCalledWith(option);
  });
});

describe('MergeDialog — confirm phase', () => {
  it('draws the finished sentence and the move lines, zeros already dropped by the caller', () => {
    render(
      <MergeDialog
        {...mergeProps({
          phase: 'confirm',
          sentence: "Absorb 'Old task' into 'New task'.",
          moves: ['3 comments', '1 attachment'],
        })}
      />,
    );

    const dialog = screen.getByTestId('merge');

    expect(dialog.textContent).toContain("Absorb 'Old task' into 'New task'.");
    expect(dialog.textContent).toContain('3 comments');
    expect(dialog.textContent).toContain('1 attachment');
  });

  it('draws no swap control until the preview has named one', () => {
    render(<MergeDialog {...mergeProps({ phase: 'confirm', swapLabel: null })} />);

    expect(screen.queryByTestId('merge-swap')).toBeNull();
  });

  it('fires onSwap from the swap control', () => {
    const onSwap = vi.fn();

    render(<MergeDialog {...mergeProps({ phase: 'confirm', swapLabel: "Keep 'Old task' instead", onSwap })} />);
    fireEvent.click(screen.getByTestId('merge-swap'));

    expect(onSwap).toHaveBeenCalledTimes(1);
  });

  it('disables Go while busy, and never disables Back', () => {
    render(<MergeDialog {...mergeProps({ phase: 'confirm', busy: true })} />);

    expect(screen.getByTestId('merge-go').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('merge-back').getAttribute('aria-disabled')).toBeNull();
  });

  it('fires onBack and onConfirm', () => {
    const onBack = vi.fn();
    const onConfirm = vi.fn();

    render(<MergeDialog {...mergeProps({ phase: 'confirm', onBack, onConfirm })} />);
    fireEvent.click(screen.getByTestId('merge-back'));
    fireEvent.click(screen.getByTestId('merge-go'));

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
