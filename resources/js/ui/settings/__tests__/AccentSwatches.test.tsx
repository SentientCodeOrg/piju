/**
 * The accent chooser's own tiles: one pill per accent, each with a 22px
 * round swatch in the accent's own hex, ringed and tinted when chosen.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../tokens';
import { AccentSwatches, tintFor, type AccentSwatchOption } from '@piju/ui/components/settings/AccentSwatches';

/** `.style` normalises a hex colour to `rgb(...)` — `EmailView.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const OPTIONS: AccentSwatchOption[] = [
  { value: 'indigo', label: 'Indigo · Default', hex: '#4338ca', isDefault: true },
  { value: 'teal', label: 'Teal', hex: '#0d9488', isDefault: false },
];

function draw(over: Partial<React.ComponentProps<typeof AccentSwatches>> = {}) {
  return render(
    <AccentSwatches
      label="Accent"
      value="indigo"
      options={OPTIONS}
      onChange={vi.fn()}
      testID="appearance-accent-choice"
      {...over}
    />
  );
}

describe('the tiles', () => {
  it('draws one tile per option, keyed by value', () => {
    draw();

    expect(screen.getByTestId('appearance-accent-choice-indigo')).toBeTruthy();
    expect(screen.getByTestId('appearance-accent-choice-teal')).toBeTruthy();
  });

  it('fills each swatch with its own hex, 22px round', () => {
    draw();

    const swatch = screen.getByTestId('appearance-accent-choice-teal').firstChild as HTMLElement;

    expect(swatch.style.backgroundColor).toBe(rgb('#0d9488'));
    expect(swatch.style.width).toBe('22px');
    expect(swatch.style.height).toBe('22px');
    expect(swatch.style.borderTopLeftRadius).toBe('11px');
  });

  it('draws the name beside the swatch, exactly the label it was given', () => {
    draw();

    expect(screen.getByText('Indigo · Default')).toBeTruthy();
    expect(screen.getByText('Teal')).toBeTruthy();
  });
});

describe('accessibility', () => {
  // ⚠️ `role="button"`, NOT `role="radio"` — see the file's own docblock:
  // react-native-web only answers Spacebar for a button-ish role, and
  // `@piju/ui`'s `Pressable` exposes no key-event escape hatch to add a
  // second path for `radio`. `aria-checked` still names which tile is
  // chosen — see the next test.
  it('marks each tile role="button" inside a radiogroup, so Space activates it (A5)', () => {
    draw();

    expect(screen.getByRole('radiogroup', { name: 'Accent' })).toBeTruthy();
    expect(screen.getByTestId('appearance-accent-choice-indigo').getAttribute('role')).toBe('button');
  });

  it('checks only the chosen tile', () => {
    draw();

    expect(screen.getByTestId('appearance-accent-choice-indigo').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('appearance-accent-choice-teal').getAttribute('aria-checked')).toBe('false');
  });

  // ⚠️ THE "DEFAULT" WORD ARRIVES ALREADY IN `label` — this file never
  // composes the sentence, see its own docblock.
  it("uses the option's own label as the accessible name, default word included", () => {
    draw();

    expect(screen.getByTestId('appearance-accent-choice-indigo').getAttribute('aria-label')).toBe(
      'Indigo · Default'
    );
    expect(screen.getByTestId('appearance-accent-choice-teal').getAttribute('aria-label')).toBe('Teal');
  });

  it('does not render the group label as its own line of text — SettingsGroup draws it', () => {
    draw();

    expect(screen.queryByText('Accent')).toBeNull();
  });
});

describe('choosing', () => {
  it('calls onChange with the pressed value', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByTestId('appearance-accent-choice-teal'));

    expect(onChange).toHaveBeenCalledWith('teal');
  });

  it('calls onChange even for the tile already chosen — a colour picker, not an exclusive Choice', () => {
    const onChange = vi.fn();

    draw({ onChange, value: 'indigo' });
    fireEvent.click(screen.getByTestId('appearance-accent-choice-indigo'));

    expect(onChange).toHaveBeenCalledWith('indigo');
  });

  // ⚠️ A5 IS PINNED BY ROLE, NOT BY SIMULATING THE KEYPRESS — see the file's
  // own docblock for the mechanism (react-native-web's `PressResponder`
  // answers Spacebar only when the pressed element's own `role` is
  // `button`). `fireEvent.keyDown`/`keyUp` do not reach that responder in
  // this jsdom setup even for `Enter` on the old `role="radio"` — confirmed
  // by hand against a bare `react-native-web` `Pressable`, Enter included —
  // so a test built on that path would pass or fail on a jsdom quirk having
  // nothing to do with this fix. The accessibility test above (`role="button"
  // inside a radiogroup`) is what a real browser's Spacebar handling keys off.
});

describe('the checked ring and tint', () => {
  // ⚠️ `borderTopColor`, NOT THE `borderColor` SHORTHAND — react-native-web
  // writes every side as a separate inline longhand and jsdom's
  // `CSSStyleDeclaration` does not read the shorthand back out of them.
  it('rings the chosen tile 2px in its own hex, tinted at ~10% over the surface', () => {
    draw();

    const chosen = screen.getByTestId('appearance-accent-choice-indigo');

    expect(chosen.style.borderTopWidth).toBe('2px');
    expect(chosen.style.borderTopColor).toBe(rgb('#4338ca'));
    expect(chosen.style.backgroundColor).toBe('rgba(67, 56, 202, 0.1)');
  });

  it('leaves an unchosen tile with a plain line border and the surface fill', () => {
    draw();

    const unchosen = screen.getByTestId('appearance-accent-choice-teal');

    expect(unchosen.style.borderTopWidth).toBe('2px');
    expect(unchosen.style.borderTopColor).toBe(rgb(light.line));
    expect(unchosen.style.backgroundColor).toBe(rgb(light.surface));
  });

  // ⚠️ A4 — same width chosen or not, so selecting a tile never re-flows the
  // wrapping row. See the file's own docblock.
  it('borders every tile the same 2px width, chosen or not', () => {
    draw();

    const chosen = screen.getByTestId('appearance-accent-choice-indigo');
    const unchosen = screen.getByTestId('appearance-accent-choice-teal');

    expect(chosen.style.borderTopWidth).toBe(unchosen.style.borderTopWidth);
    expect(chosen.style.borderTopWidth).toBe('2px');
  });
});

// ⚠️ A3 — `hex` cannot be assumed to be `#rrggbb`; see the file's own
// docblock and `App\Support\Theme::ALLOWED`.
describe('tintFor — the chosen tile’s tint (A3)', () => {
  it('expands a 3-digit hex before appending the alpha suffix', () => {
    expect(tintFor('#fff', light)).toBe('#ffffff1a');
  });

  it('appends the alpha suffix straight onto a 6-digit hex', () => {
    expect(tintFor('#abcdef', light)).toBe('#abcdef1a');
  });

  it('falls back to the theme’s own accent-tint token for anything that is not a hex colour', () => {
    expect(tintFor('rgb(1,2,3)', light)).toBe(light['accent-tint']);
  });

  it('renders the fallback tint on the tile itself when the option hex is not a hex colour', () => {
    const options: AccentSwatchOption[] = [{ value: 'odd', label: 'Odd', hex: 'rgb(1,2,3)', isDefault: false }];

    draw({ options, value: 'odd' });

    expect(screen.getByTestId('appearance-accent-choice-odd').style.backgroundColor).toBe(rgb(light['accent-tint']));
  });
});
