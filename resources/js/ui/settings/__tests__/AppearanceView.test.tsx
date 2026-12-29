/**
 * The appearance tab's Tier A view: every control reaches `onChange` with the
 * right field, the reset button only draws when there is something to undo,
 * and the highlight tones the right block.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../tokens';
import { AppearanceView, HIGHLIGHTS, type AppearanceLabels, type AppearanceValues } from '../AppearanceView';

/** `.style` normalises a hex colour to `rgb(...)` — `EmailView.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const LABELS: AppearanceLabels = {
  themeHeading: 'Theme',
  themeHint: 'Which palette PiJu is drawn in.',
  accentHeading: 'Accent',
  accentHint: 'The colour of buttons and links.',
  densityHeading: 'Density',
  densityHint: 'How much room a row takes.',
  colourHeading: 'Colour',
  muteLabel: 'Draw board and label colours in grey',
  muteHint: 'This takes the saturation out of them.',
  muteKept: 'Icons stay.',
  contrastLabel: 'Increase contrast',
  contrastHint: 'Stronger secondary text and borders.',
  blackLabel: 'Pure black when dark',
  blackHint: 'For OLED screens: backgrounds go fully black when the dark theme is in force. Has no effect in light.',
  textSizeHeading: 'Text size',
  textSizeHint: 'How big the words are.',
  postitHeading: 'Post-its',
  postitHint: 'The colour a new note wears.',
  motionHeading: 'Motion',
  motionLabel: 'Stop things sliding and fading',
  motionHint: 'Everything still happens.',
  motionOs: 'If your computer already reduces motion, that keeps working.',
  chosenNote: 'These are yours.',
  defaultNote: 'You have never changed these.',
  save: 'Save appearance',
  resetButton: 'Put it back the way it was',
};

const VALUES: AppearanceValues = {
  theme: 'system',
  accent: 'indigo',
  density: 'comfortable',
  mute_colours: false,
  reduce_motion: false,
  high_contrast: false,
  postit_colour: 'yellow',
  text_size: 'default',
  pure_black: false,
};

function draw(over: Partial<React.ComponentProps<typeof AppearanceView>> = {}) {
  return render(
    <AppearanceView
      values={VALUES}
      errors={{}}
      themes={[
        { value: 'system', label: 'System' },
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark' },
      ]}
      accents={[
        { value: 'indigo', label: 'Indigo · Default', hex: '#4338ca', isDefault: true },
        { value: 'teal', label: 'Teal', hex: '#0d9488', isDefault: false },
      ]}
      postits={[
        { value: 'yellow', label: 'Yellow · Default', hex: '#f9edc0', isDefault: true },
        { value: 'pink', label: 'Pink', hex: '#f9d7e6', isDefault: false },
      ]}
      densities={[
        { value: 'comfortable', label: 'Comfortable' },
        { value: 'compact', label: 'Compact' },
      ]}
      textSizes={[
        { value: 'small', label: 'Small' },
        { value: 'default', label: 'Default' },
        { value: 'large', label: 'Large' },
        { value: 'larger', label: 'Larger' },
      ]}
      chosen={false}
      labels={LABELS}
      onChange={vi.fn()}
      onSave={vi.fn()}
      {...over}
    />
  );
}

describe('HIGHLIGHTS', () => {
  it('names the three anchors TasksSettingsIndex indexes for this tab', () => {
    expect(HIGHLIGHTS).toEqual(['appearance-density', 'appearance-colour', 'appearance-motion']);
  });
});

describe('choosing a theme', () => {
  it('reaches onChange with the field and the picked value', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByTestId('appearance-theme-choice-dark'));

    expect(onChange).toHaveBeenCalledWith('theme', 'dark');
  });
});

describe('the pure black switch', () => {
  // ⚠️ INSIDE THE THEME GROUP, WITH NO TITLE OF ITS OWN — the same shape
  // `AppearanceContrast`'s toggle shares `appearance-colour` with `muteLabel`
  // in. A second `SettingsGroup` titled with the switch's own label would
  // draw that sentence twice: once as the group's title, once as the
  // switch's own label.
  it('is contained by the theme group, not a group of its own', () => {
    draw();

    const themeGroup = screen.getByTestId('appearance-theme');
    const toggle = screen.getByRole('switch', { name: LABELS.blackLabel });

    expect(themeGroup.contains(toggle)).toBe(true);
    // ⚠️ THE LABEL APPEARS ONCE — a group titled with the switch's own label
    // would print it a second time as the group's heading.
    expect(screen.getAllByText(LABELS.blackLabel)).toHaveLength(1);
  });

  it('sits before the accent group', () => {
    draw();

    const toggle = screen.getByRole('switch', { name: LABELS.blackLabel });
    const position = toggle.compareDocumentPosition(screen.getByTestId('appearance-accent'));
    // eslint-disable-next-line no-bitwise
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('choosing an accent', () => {
  it('reaches onChange with the accent field', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByTestId('appearance-accent-choice-teal'));

    expect(onChange).toHaveBeenCalledWith('accent', 'teal');
  });

  // ⚠️ EACH TILE DRAWS ITS OWN `hex`, NOT A SHARED GENERIC FILL — see
  // `AccentSwatches.tsx`'s own docblock for the ported vanilla shape this
  // replaced `Choice`'s dot with.
  it("draws each accent's own hex as its swatch's colour", () => {
    draw();

    const indigoSwatch = screen.getByTestId('appearance-accent-choice-indigo').firstChild as HTMLElement;
    const tealSwatch = screen.getByTestId('appearance-accent-choice-teal').firstChild as HTMLElement;

    expect(indigoSwatch.style.backgroundColor).toBe('rgb(67, 56, 202)');
    expect(tealSwatch.style.backgroundColor).toBe('rgb(13, 148, 136)');
  });

  it('marks the chosen tile checked, and no other', () => {
    draw();

    expect(screen.getByTestId('appearance-accent-choice-indigo').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('appearance-accent-choice-teal').getAttribute('aria-checked')).toBe('false');
  });

  // ⚠️ `borderTopColor`, NOT THE `borderColor` SHORTHAND — react-native-web
  // writes all four sides as separate inline longhands, and jsdom's
  // `CSSStyleDeclaration` does not read a shorthand back out of them. The
  // unchosen tile still carries a border — `tokens.line`, same as every
  // unchosen state — only the chosen one rings in its own hex.
  it('rings the chosen tile in its own hex', () => {
    draw();

    expect(screen.getByTestId('appearance-accent-choice-indigo').style.borderTopColor).toBe('rgb(67, 56, 202)');
    expect(screen.getByTestId('appearance-accent-choice-teal').style.borderTopColor).toBe(rgb(light.line));
  });

  // ⚠️ THE "DEFAULT" WORD IS ALREADY PART OF `label` — `AppearanceView` never
  // composes it; see `AccentSwatches.tsx`'s own docblock.
  it('carries the "Default" word already baked into the default accent label', () => {
    draw();

    expect(screen.getByText('Indigo · Default')).toBeTruthy();
    expect(screen.getByTestId('appearance-accent-choice-indigo').getAttribute('aria-label')).toBe(
      'Indigo · Default'
    );
  });
});

describe('choosing a post-it colour', () => {
  it('reaches onChange with the postit_colour field, reusing AccentSwatches', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByTestId('appearance-postit-choice-pink'));

    expect(onChange).toHaveBeenCalledWith('postit_colour', 'pink');
  });
});

describe('the three switches', () => {
  // ⚠️ `getByRole('switch', {name})`, NOT `getByTestId('…-switch')`.
  // react-native-web's `Switch` spreads every prop it does not recognise
  // (`testID` among them — see its own `_excluded` list) onto the WRAPPING
  // `View`, not onto the real `<input type="checkbox" role="switch">`
  // underneath; a click on that wrapper never reaches the input jsdom
  // actually toggles. `Toggle.test.tsx` (step 0's own test) hits the same
  // thing and queries by role for the same reason.
  it('flips mute_colours', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByRole('switch', { name: LABELS.muteLabel }));

    expect(onChange).toHaveBeenCalledWith('mute_colours', true);
  });

  it('flips reduce_motion', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByRole('switch', { name: LABELS.motionLabel }));

    expect(onChange).toHaveBeenCalledWith('reduce_motion', true);
  });

  it('flips high_contrast', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByRole('switch', { name: LABELS.contrastLabel }));

    expect(onChange).toHaveBeenCalledWith('high_contrast', true);
  });

  it('flips pure_black, directly under the theme radios', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByRole('switch', { name: LABELS.blackLabel }));

    expect(onChange).toHaveBeenCalledWith('pure_black', true);
  });
});

describe('choosing a text size', () => {
  it('reaches onChange with the text_size field and the picked value', () => {
    const onChange = vi.fn();

    draw({ onChange });
    fireEvent.click(screen.getByTestId('appearance-text-size-choice-large'));

    expect(onChange).toHaveBeenCalledWith('text_size', 'large');
  });
});

describe('the chosen note', () => {
  it('draws the default note for a reader who has never chosen', () => {
    draw({ chosen: false });

    expect(screen.getByText('You have never changed these.')).toBeTruthy();
  });

  it('draws the chosen note, and the reset button, once something is saved', () => {
    draw({ chosen: true, onReset: vi.fn() });

    expect(screen.getByText('These are yours.')).toBeTruthy();
    expect(screen.getByTestId('appearance-reset')).toBeTruthy();
  });

  it('draws no reset button for a reader who has never chosen', () => {
    draw({ chosen: false });

    expect(screen.queryByTestId('appearance-reset')).toBeNull();
  });
});

describe('reset', () => {
  it('calls onReset when pressed', () => {
    const onReset = vi.fn();

    draw({ chosen: true, onReset });
    fireEvent.click(screen.getByTestId('appearance-reset'));

    expect(onReset).toHaveBeenCalled();
  });
});

describe('field errors', () => {
  it('draws a danger notice under a choice with an error', () => {
    draw({ errors: { density: 'Choose either the comfortable or the compact layout.' } });

    expect(screen.getByTestId('appearance-density-error')).toBeTruthy();
  });
});

describe('the save button', () => {
  it('calls onSave when pressed', () => {
    const onSave = vi.fn();

    draw({ onSave });
    fireEvent.click(screen.getByTestId('appearance-save'));

    expect(onSave).toHaveBeenCalled();
  });
});
