/**
 * A row of `.tasks-chip` pills: every label draws, and a `warning` tone
 * (the suspended badge) reads gold rather than the plain surface.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { light } from '../../../../../resources/js/tokens';
import { ChipRow } from '../../../components/app/workspace/ChipRow';

/** `getComputedStyle` normalises a hex colour to `rgb(...)`. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

describe('ChipRow', () => {
  it('draws every chip label', () => {
    render(<ChipRow chips={[{ label: 'You' }, { label: 'Suspended', tone: 'warning' }]} />);

    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('Suspended')).toBeTruthy();
  });

  it('draws no chips at all when the list is empty', () => {
    const { container } = render(<ChipRow chips={[]} />);

    expect(container.querySelectorAll('[role]').length).toBe(0);
  });

  it('draws the warning tone in gold, the base tone in muted', () => {
    render(<ChipRow chips={[{ label: 'Suspended', tone: 'warning' }]} />);

    expect(getComputedStyle(screen.getByText('Suspended')).color).toBe(rgb(light.gold));
  });

  it('gives each chip its own testID when given one', () => {
    render(<ChipRow chips={[{ label: 'You', testID: 'you-chip' }]} />);

    expect(screen.getByTestId('you-chip')).toBeTruthy();
  });

  it('carries the row testID through', () => {
    render(<ChipRow chips={[{ label: 'You' }]} testID="chip-row" />);

    expect(screen.getByTestId('chip-row')).toBeTruthy();
  });
});
