/**
 * `MineLabelMenu` — the row's own label editor. `POST /items/{id}/labels`
 * takes the WHOLE set, never a delta (`label-cell.blade.php`'s own
 * docblock), so every assertion here is about the FULL array `onChange`
 * receives, not merely that a press happened.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MineLabelMenu, type MineLabelOptionShape } from '../../../components/app/mine/MineLabelMenu';
import type { LabelChipShape } from '@piju/ui/components/app/LabelChip';

const OPTIONS: MineLabelOptionShape[] = [
  { id: 1, name: 'Urgent', color: '#dc4a4f' },
  { id: 2, name: 'Blocked', color: null },
  { id: 3, name: 'External', color: '#0ea472' },
];

describe('the chips at rest', () => {
  it('draws the row’s own labels beside the trigger', () => {
    const labels: LabelChipShape[] = [{ id: 1, name: 'Urgent', color: '#dc4a4f' }];

    render(<MineLabelMenu labels={labels} options={OPTIONS} addLabel="Add label" onChange={vi.fn()} testID="menu" />);

    expect(screen.getByText('Urgent')).toBeTruthy();
    expect(screen.queryByTestId('menu-panel')).toBeNull();
  });
});

describe('the trigger', () => {
  it('opens the panel on press, listing every option this row’s own board offers', () => {
    render(<MineLabelMenu labels={[]} options={OPTIONS} addLabel="Add label" onChange={vi.fn()} testID="menu" />);

    fireEvent.click(screen.getByTestId('menu-trigger'));

    expect(screen.getByTestId('menu-option-1')).toBeTruthy();
    expect(screen.getByTestId('menu-option-2')).toBeTruthy();
    expect(screen.getByTestId('menu-option-3')).toBeTruthy();
  });

  it('draws the empty label message when this space has no labels', () => {
    render(<MineLabelMenu labels={[]} options={[]} addLabel="Add label" emptyLabel="No labels available in this space" onChange={vi.fn()} testID="menu" />);

    fireEvent.click(screen.getByTestId('menu-trigger'));

    expect(screen.getByTestId('menu-empty').textContent).toBe('No labels available in this space');
  });
});

describe('toggling a label', () => {
  it('adds the pressed id to the row’s own current set — the WHOLE set, in the vocabulary’s own order', () => {
    const onChange = vi.fn();
    const labels: LabelChipShape[] = [{ id: 1, name: 'Urgent', color: '#dc4a4f' }];

    render(<MineLabelMenu labels={labels} options={OPTIONS} addLabel="Add label" onChange={onChange} testID="menu" />);

    fireEvent.click(screen.getByTestId('menu-trigger'));
    fireEvent.click(screen.getByTestId('menu-option-3'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([1, 3]);
  });

  it('removes the pressed id when it was already on — never sends a delta', () => {
    const onChange = vi.fn();
    const labels: LabelChipShape[] = [
      { id: 1, name: 'Urgent', color: '#dc4a4f' },
      { id: 2, name: 'Blocked', color: null },
    ];

    render(<MineLabelMenu labels={labels} options={OPTIONS} addLabel="Add label" onChange={onChange} testID="menu" />);

    fireEvent.click(screen.getByTestId('menu-trigger'));
    fireEvent.click(screen.getByTestId('menu-option-1'));

    expect(onChange).toHaveBeenCalledWith([2]);
  });

  it('keeps the panel open across a toggle — comparing three labels in one visit is the point of the column', () => {
    render(<MineLabelMenu labels={[]} options={OPTIONS} addLabel="Add label" onChange={vi.fn()} testID="menu" />);

    fireEvent.click(screen.getByTestId('menu-trigger'));
    fireEvent.click(screen.getByTestId('menu-option-2'));

    expect(screen.getByTestId('menu-panel')).toBeTruthy();
  });

  it('marks an on-row option checked, off-row ones not', () => {
    const labels: LabelChipShape[] = [{ id: 2, name: 'Blocked', color: null }];

    render(<MineLabelMenu labels={labels} options={OPTIONS} addLabel="Add label" onChange={vi.fn()} testID="menu" />);

    fireEvent.click(screen.getByTestId('menu-trigger'));

    expect(screen.getByTestId('menu-option-2').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('menu-option-1').getAttribute('aria-checked')).toBe('false');
  });

  it('keeps an already-chosen row’s accent tint under the pointer instead of replacing it with the plain hover grey — `.tasks-label-item.is-on` (app.css:6796-6807) has no background of its own for `:hover` to compete with, but this port’s own `itemOn` paints one, so restating the hover unconditionally would read as the row losing its selection', () => {
    const labels: LabelChipShape[] = [{ id: 2, name: 'Blocked', color: null }];

    render(<MineLabelMenu labels={labels} options={OPTIONS} addLabel="Add label" onChange={vi.fn()} testID="menu" />);

    fireEvent.click(screen.getByTestId('menu-trigger'));

    const onRow = screen.getByTestId('menu-option-2');
    const restingBackground = onRow.style.backgroundColor;

    expect(restingBackground).not.toBe('');

    fireEvent.pointerEnter(onRow);
    expect(onRow.style.backgroundColor).toBe(restingBackground);
  });

  it('still hovers an off row grey, exactly as `.tasks-label-item:hover` says', () => {
    const labels: LabelChipShape[] = [{ id: 2, name: 'Blocked', color: null }];

    render(<MineLabelMenu labels={labels} options={OPTIONS} addLabel="Add label" onChange={vi.fn()} testID="menu" />);

    fireEvent.click(screen.getByTestId('menu-trigger'));

    const offRow = screen.getByTestId('menu-option-1');

    expect(offRow.style.backgroundColor).toBe('');

    fireEvent.pointerEnter(offRow);
    expect(offRow.style.backgroundColor).not.toBe('');

    fireEvent.pointerLeave(offRow);
    expect(offRow.style.backgroundColor).toBe('');
  });
});

/**
 * ⚠️ TWO VOCABULARIES, ONE ARRAY OUT. The reader's own labels
 * (`mine_label_task`, written through `/mine/items/{id}/labels`) sit beside
 * the row's board ones and never instead of them —
 * dev-docs/2026-09-13-pijuapp-my-tasks-belongs-to-the-person.md §8. This
 * component knows nothing of the two endpoints: it hands back the whole union
 * and `useMineRowEdit.ts` splits it.
 */
describe('the reader’s own labels, beside the board’s', () => {
  const MINE: MineLabelOptionShape[] = [
    { id: 90, name: 'Errands', color: '#7c5cff' },
    { id: 91, name: 'Reading', color: null },
  ];

  it('draws both groups under their own headings, and the personal chips ringed', () => {
    render(
      <MineLabelMenu
        labels={[{ id: 1, name: 'Urgent', color: '#dc4a4f' }]}
        mineLabels={[{ id: 90, name: 'Errands', color: '#7c5cff' }]}
        options={OPTIONS}
        mineOptions={MINE}
        boardGroupLabel="Board labels"
        mineGroupLabel="My labels"
        addLabel="Add label"
        onChange={vi.fn()}
        testID="menu"
      />
    );

    expect(screen.getByTestId('menu-mine-chip-90')).toBeTruthy();
    expect(screen.queryByTestId('menu-mine-chip-1')).toBeNull();

    fireEvent.click(screen.getByTestId('menu-trigger'));

    expect(screen.getByTestId('menu-group-board').textContent).toBe('Board labels');
    expect(screen.getByTestId('menu-group-mine').textContent).toBe('My labels');
    expect(screen.getByTestId('menu-option-90')).toBeTruthy();
  });

  // A reader with no personal labels sees exactly the menu they saw before
  // this existed — one ungrouped list, no heading over it.
  it('draws no headings when only one vocabulary has anything in it', () => {
    render(
      <MineLabelMenu
        labels={[]}
        options={OPTIONS}
        mineOptions={[]}
        boardGroupLabel="Board labels"
        mineGroupLabel="My labels"
        addLabel="Add label"
        onChange={vi.fn()}
        testID="menu"
      />
    );

    fireEvent.click(screen.getByTestId('menu-trigger'));

    expect(screen.queryByTestId('menu-group-board')).toBeNull();
    expect(screen.queryByTestId('menu-group-mine')).toBeNull();
    expect(screen.getByTestId('menu-option-1')).toBeTruthy();
  });

  it('sends the WHOLE union when a personal label is pressed — board ids first, never one group alone', () => {
    const onChange = vi.fn();

    render(
      <MineLabelMenu
        labels={[{ id: 1, name: 'Urgent', color: '#dc4a4f' }]}
        mineLabels={[]}
        options={OPTIONS}
        mineOptions={MINE}
        addLabel="Add label"
        onChange={onChange}
        testID="menu"
      />
    );

    fireEvent.click(screen.getByTestId('menu-trigger'));
    fireEvent.click(screen.getByTestId('menu-option-91'));

    expect(onChange).toHaveBeenCalledWith([1, 91]);
  });

  it('keeps the personal half when a BOARD label is pressed', () => {
    const onChange = vi.fn();

    render(
      <MineLabelMenu
        labels={[]}
        mineLabels={[{ id: 90, name: 'Errands', color: '#7c5cff' }]}
        options={OPTIONS}
        mineOptions={MINE}
        addLabel="Add label"
        onChange={onChange}
        testID="menu"
      />
    );

    fireEvent.click(screen.getByTestId('menu-trigger'));
    fireEvent.click(screen.getByTestId('menu-option-2'));

    expect(onChange).toHaveBeenCalledWith([2, 90]);
  });

  it('takes a personal label off without touching the board ones', () => {
    const onChange = vi.fn();

    render(
      <MineLabelMenu
        labels={[{ id: 1, name: 'Urgent', color: '#dc4a4f' }]}
        mineLabels={[{ id: 90, name: 'Errands', color: '#7c5cff' }]}
        options={OPTIONS}
        mineOptions={MINE}
        addLabel="Add label"
        onChange={onChange}
        testID="menu"
      />
    );

    fireEvent.click(screen.getByTestId('menu-trigger'));
    fireEvent.click(screen.getByTestId('menu-option-90'));

    expect(onChange).toHaveBeenCalledWith([1]);
  });

  it('offers the personal vocabulary even when the row’s board has none of its own', () => {
    render(
      <MineLabelMenu
        labels={[]}
        options={[]}
        mineOptions={MINE}
        emptyLabel="No labels available in this space"
        addLabel="Add label"
        onChange={vi.fn()}
        testID="menu"
      />
    );

    fireEvent.click(screen.getByTestId('menu-trigger'));

    expect(screen.queryByTestId('menu-empty')).toBeNull();
    expect(screen.getByTestId('menu-option-90')).toBeTruthy();
  });
});

describe('the keyboard', () => {
  it('closes on Escape', () => {
    render(<MineLabelMenu labels={[]} options={OPTIONS} addLabel="Add label" onChange={vi.fn()} testID="menu" />);

    fireEvent.click(screen.getByTestId('menu-trigger'));
    expect(screen.getByTestId('menu-panel')).toBeTruthy();

    fireEvent.keyDown(screen.getByTestId('menu-trigger'), { key: 'Escape' });

    expect(screen.queryByTestId('menu-panel')).toBeNull();
  });
});
