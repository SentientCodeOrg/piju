/**
 * The `.tasks-chip` pill: draws its label, and takes a testID for a table
 * cell to find it by.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { light } from '../../../../resources/js/tokens';
import { Chip } from '../../components/system/Chip';

/** `getComputedStyle` normalises a hex colour to `rgb(...)`. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

describe('Chip', () => {
  it('draws the label', () => {
    render(<Chip label="Superadmin" />);

    expect(screen.getByText('Superadmin')).toBeTruthy();
  });

  it('carries testID through', () => {
    render(<Chip label="Pro" testID="tier-chip" />);

    expect(screen.getByTestId('tier-chip')).toBeTruthy();
  });

  it('draws the same label whether muted or not', () => {
    const { rerender } = render(<Chip label="Suspended" />);

    expect(screen.getByText('Suspended')).toBeTruthy();

    rerender(<Chip label="Suspended" muted />);

    expect(screen.getByText('Suspended')).toBeTruthy();
  });

  it('draws the error tone in brick, background brick-tint, border transparent', () => {
    render(<Chip label="Failed" tone="error" testID="level-chip" />);

    const chip = screen.getByTestId('level-chip');
    const text = screen.getByText('Failed');

    expect(getComputedStyle(chip).backgroundColor).toBe(rgb(light['brick-tint']));
    expect(getComputedStyle(chip).borderColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(text).color).toBe(rgb(light.brick));
  });

  it('draws the warning tone in gold, background gold-tint, border transparent', () => {
    render(<Chip label="Nearing limit" tone="warning" testID="level-chip" />);

    const chip = screen.getByTestId('level-chip');
    const text = screen.getByText('Nearing limit');

    expect(getComputedStyle(chip).backgroundColor).toBe(rgb(light['gold-tint']));
    expect(getComputedStyle(chip).borderColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(text).color).toBe(rgb(light.gold));
  });

  it('lets tone win over muted when both are given', () => {
    render(<Chip label="Failed" tone="error" muted testID="level-chip" />);

    expect(getComputedStyle(screen.getByTestId('level-chip')).backgroundColor).toBe(rgb(light['brick-tint']));
  });
});
