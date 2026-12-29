/**
 * `CardTitle` — `.tasks-home-title` reused on every `.tasks-stats-card`: a
 * glyph in a tinted square, a sentence-case title carrying a header role,
 * and one of two optional trailing shapes.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { CardTitle } from '../../components/app/CardTitle';

describe('CardTitle', () => {
  it('draws the glyph and the label', () => {
    render(<CardTitle glyph={<span data-testid="glyph" />} label="Rhythm" />);

    expect(screen.getByTestId('glyph')).toBeTruthy();
    expect(screen.getByText('Rhythm')).toBeTruthy();
  });

  it("carries a header role on the label, so a screen reader's heading key finds it", () => {
    render(<CardTitle glyph={<span />} label="Rhythm" />);

    expect(screen.getByText('Rhythm').getAttribute('role')).toBe('heading');
  });

  it('draws no trailing node when neither aside nor count is given', () => {
    render(<CardTitle glyph={<span />} label="Streaks" testID="card-title" />);

    const [, , trailing] = screen.getByTestId('card-title').children;

    expect(trailing).toBeUndefined();
  });

  it('draws the aside node it is given, unrestyled', () => {
    render(<CardTitle glyph={<span />} label="Rhythm" aside={<span data-testid="aside">Active days: 12</span>} />);

    expect(screen.getByTestId('aside')).toBeTruthy();
    expect(screen.getByText('Active days: 12')).toBeTruthy();
  });

  it("draws the badges card's own count pill", () => {
    render(<CardTitle glyph={<span />} label="Badges" count="2 of 36" />);

    expect(screen.getByText('2 of 36')).toBeTruthy();
  });
});
