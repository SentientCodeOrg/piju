/**
 * `Badge` — a glyph and a name, earned or locked. Locked is a colour
 * (`tokens.faint`), never an opacity fade — see the component's own
 * docblock for why. Earned tints the glyph by family; `badgeFamilyColor()`
 * is tested directly below, a pure function needing no DOM at all.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { light } from '../../../../resources/js/tokens';
import { Badge, badgeFamilyColor } from '../../components/app/Badge';

/** jsdom normalises an inline `color` to `rgb(…)`, whatever hex string set it. */
function rgb(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

describe('Badge', () => {
  it('draws the glyph and the name', () => {
    render(<Badge glyph={<span data-testid="glyph" />} name="First task" earned family="total" />);

    expect(screen.getByTestId('glyph')).toBeTruthy();
    expect(screen.getByText('First task')).toBeTruthy();
  });

  it('draws every badge whether earned or locked', () => {
    render(<Badge glyph={<span />} name="Locked one" earned={false} family="total" testID="badge-locked" />);

    expect(screen.getByText('Locked one')).toBeTruthy();
    expect(screen.getByTestId('badge-locked')).toBeTruthy();
  });

  it('carries testID through', () => {
    render(<Badge glyph={<span />} name="Streak" earned family="streak" testID="badge-streak_7" />);

    expect(screen.getByTestId('badge-streak_7')).toBeTruthy();
  });

  it('never dims a locked badge by opacity — no `opacity` style on the pill', () => {
    render(<Badge glyph={<span />} name="Locked one" earned={false} family="total" testID="badge-locked" />);

    const pill = screen.getByTestId('badge-locked');

    expect(pill.style.opacity).toBe('');
  });

  it("colours an earned badge's name ink and a locked one's name faint", () => {
    render(<Badge glyph={<span data-testid="g-earned" />} name="Earned" earned family="total" />);
    render(<Badge glyph={<span data-testid="g-locked" />} name="Locked" earned={false} family="total" />);

    expect(screen.getByText('Earned').style.color).toBe(rgb(light.ink));
    expect(screen.getByText('Locked').style.color).toBe(rgb(light.faint));
  });

  it("colours an earned glyph by family, and a locked one faint regardless of family", () => {
    const { container: totalContainer } = render(
      <Badge glyph={<span data-testid="g" />} name="Total" earned family="total" />
    );
    expect(totalContainer.querySelector('[data-testid="g"]')?.parentElement?.style.color).toBe(rgb(light.forest));

    const { container: streakContainer } = render(
      <Badge glyph={<span data-testid="g" />} name="Streak" earned family="streak" />
    );
    expect(streakContainer.querySelector('[data-testid="g"]')?.parentElement?.style.color).toBe(rgb(light.brick));

    const { container: lockedContainer } = render(
      <Badge glyph={<span data-testid="g" />} name="Locked" earned={false} family="streak" />
    );
    expect(lockedContainer.querySelector('[data-testid="g"]')?.parentElement?.style.color).toBe(rgb(light.faint));
  });
});

describe('badgeFamilyColor', () => {
  it('gives each of the four coloured families its own hue', () => {
    expect(badgeFamilyColor('total', light)).toBe(light.forest);
    expect(badgeFamilyColor('streak', light)).toBe(light.brick);
    expect(badgeFamilyColor('weeks', light)).toBe(light.accent);
    expect(badgeFamilyColor('goal_days', light)).toBe(light.gold);
  });

  it('gives the two rituals the earned pill\'s own ink, not a fifth or sixth colour', () => {
    expect(badgeFamilyColor('closes', light)).toBe(light.ink);
    expect(badgeFamilyColor('week_closes', light)).toBe(light.ink);
  });
});
