/**
 * `ListsRow` — the day sheet's two-column row. (The stack grid's tree, thresholds
 * and column weights are gone with card dragging.)
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { GRID_GAP, ListsRow, type ListsRowProps } from '../../../components/app/home/StackGrid';

describe('ListsRow — gap and aside', () => {
  // `width` is a prop here, not a measurement, so the split row is reachable without a layout engine.
  const drawRow = (props: Partial<ListsRowProps>) => render(
    <ListsRow width={1000} threshold={800} testID="row" {...props}><span>left</span><span>right</span></ListsRow>
  );
  const cellsOf = () => Array.from(screen.getByTestId('row').children) as HTMLElement[];

  it('gives the second child a fixed width and keeps the first flexible', () => {
    drawRow({ aside: 320 });
    const [first, second] = cellsOf();

    expect(second.style.width).toBe('320px');
    expect(getComputedStyle(second).flexShrink).toBe('0');
    expect(first.style.width).toBe('');
  });

  it('shares the row evenly without aside', () => {
    drawRow({});
    const [first, second] = cellsOf();

    expect(second.style.width).toBe('');
    expect(getComputedStyle(first).flexGrow).toBe(getComputedStyle(second).flexGrow);
  });

  it('sets the space between the columns, GRID_GAP otherwise', () => {
    const { unmount } = drawRow({ gap: 32 });
    expect(getComputedStyle(screen.getByTestId('row')).gap).toBe('32px');
    unmount();

    drawRow({});
    expect(getComputedStyle(screen.getByTestId('row')).gap).toBe(`${GRID_GAP}px`);
  });

  it('stacks below the threshold and ignores aside there', () => {
    drawRow({ width: 500, aside: 320 });

    expect(cellsOf()[1].style.width).toBe('');
  });
});
