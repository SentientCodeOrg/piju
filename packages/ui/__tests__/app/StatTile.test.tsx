/**
 * `StatTile` — the four count tiles and the four streak tiles share this
 * shape: a value, a label, an optional meter, an optional foot.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { StatTile } from '../../components/app/StatTile';

describe('StatTile', () => {
  it('draws the value and the label', () => {
    render(<StatTile value="4" label="Today" />);

    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();
  });

  it('draws no meter when none is given', () => {
    render(<StatTile value="4" label="Today" testID="tile" />);

    expect(screen.queryByTestId('goal-meter')).toBeNull();
  });

  it('draws a meter when one is given, threading testID down to it', () => {
    render(<StatTile value="4" label="Today" meter={{ share: 50 }} testID="tile-with-meter" />);

    expect(screen.getByTestId('tile-with-meter')).toBeTruthy();
    expect(screen.getByTestId('tile-with-meter-meter')).toBeTruthy();
  });

  it('draws the glyph a streak tile passes, and none otherwise', () => {
    const { rerender } = render(<StatTile value="4" label="Today" />);

    expect(screen.queryByTestId('streak-glyph')).toBeNull();

    rerender(<StatTile value="3" label="Days" glyph={<span data-testid="streak-glyph" />} running />);

    expect(screen.getByTestId('streak-glyph')).toBeTruthy();
  });

  it('draws the foot node it is given', () => {
    render(<StatTile value="4" label="Today" foot={<span>Goal met</span>} />);

    expect(screen.getByText('Goal met')).toBeTruthy();
  });

  it('carries testID through', () => {
    render(<StatTile value="4" label="Today" testID="stats-tile-today" />);

    expect(screen.getByTestId('stats-tile-today')).toBeTruthy();
  });

  // A tile with no meter (`This month`, `All time`) used to keep its own
  // shorter, natural height inside `StatGrid`'s equal-height wrapper — style
  // only, so this is the one place testable: the tile's root grows to fill
  // whatever height the row gives it.
  it('grows to fill its row — `flex: 1` on the root, so four uneven tiles read as one height', () => {
    render(<StatTile value="30" label="This month" testID="stats-tile-month" />);

    expect(screen.getByTestId('stats-tile-month').style.flex).toBe('1 1 0%');
  });

  it("tints a running streak tile's border, the way a met goal tile's is", () => {
    render(<StatTile value="4" label="Today" testID="stats-tile-plain" />);
    render(<StatTile value="4" label="Today" testID="stats-tile-goal" met />);
    render(<StatTile value="3" label="Days" testID="stats-tile-streak" running />);

    // jsdom exposes a `borderColor` set via `border-top-color`/`-right-`/…
    // only through the longhand, not a synthesised shorthand getter.
    const plain = screen.getByTestId('stats-tile-plain').style.borderTopColor;
    const met = screen.getByTestId('stats-tile-goal').style.borderTopColor;
    const running = screen.getByTestId('stats-tile-streak').style.borderTopColor;

    expect(met).not.toBe(plain);
    expect(running).not.toBe(plain);
    expect(met).not.toBe(running);
  });
});
