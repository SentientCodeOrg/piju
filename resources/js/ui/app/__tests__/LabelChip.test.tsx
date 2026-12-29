/**
 * `LabelChip` — a validated hex colours the chip; a bad one draws it neutral.
 * `LabelChipShape.color` is never re-validated here (that check moved
 * server-side, `SearchScreen`'s own rule) — this file asserts the CONSEQUENCE
 * of that on the DOM, not a regex.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { LabelChip, type LabelChipShape } from '../LabelChip';

function label(overrides: Partial<LabelChipShape> = {}): LabelChipShape {
  return {
    id: 7,
    name: 'Design review',
    color: '#3366ff',
    ...overrides,
  };
}

describe('colour', () => {
  it('borders and inks the chip with a validated hex', () => {
    render(<LabelChip label={label({ color: '#3366ff' })} testID="chip" />);

    const chip = screen.getByTestId('chip');

    // react-native-web writes the four longhand `border-*-color` properties,
    // never the `border-color` shorthand — jsdom's `CSSStyleDeclaration` does
    // not synthesise the shorthand back from them, so `borderTopColor` (as
    // `Avatar.test.tsx` already reads `borderTopLeftRadius` for the same
    // reason) is what is actually there to assert on.
    expect(chip.style.borderTopColor).toBe('rgb(51, 102, 255)');
  });

  it('draws neutral when the colour arrives as null — a bad hex is already the server\'s problem, not re-checked here', () => {
    render(<LabelChip label={label({ color: null })} testID="chip" />);

    const chip = screen.getByTestId('chip');

    // The neutral fallback border is `tokens.line`, never the label's own hue.
    expect(chip.style.borderTopColor).not.toBe('');
    expect(chip.style.borderTopColor).not.toBe('rgb(51, 102, 255)');
  });
});

describe('the name', () => {
  it('is the visible text and the tooltip, with no separate prop', () => {
    render(<LabelChip label={label({ name: 'Blocked' })} testID="chip" />);

    expect(screen.getByText('Blocked')).toBeTruthy();
    expect(screen.getByText('Blocked').getAttribute('title')).toBe('Blocked');
  });
});

describe('onPress', () => {
  it('is inert — no role, no press — when omitted, as on Search', () => {
    render(<LabelChip label={label()} testID="chip" />);

    const chip = screen.getByTestId('chip');

    expect(chip.getAttribute('role')).toBeNull();
  });

  it('presses through when given, for a future filter-by-label caller', () => {
    const onPress = vi.fn();

    render(<LabelChip label={label()} onPress={onPress} testID="chip" />);

    const chip = screen.getByTestId('chip');

    expect(chip.getAttribute('role')).toBe('button');
    fireEvent.click(chip);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
