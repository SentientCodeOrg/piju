/**
 * The disclosure select: closed by default, opens on press, shows the
 * current value, and calls onChange then closes when an option is chosen.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../resources/js/tokens';
import { Select, type SelectOption } from '../../components/settings/Select';

const OPTIONS: SelectOption[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Match system' },
];

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)`. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');

  return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
}

describe('Select', () => {
  it('shows the current option label on the closed control', () => {
    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

    expect(screen.getByTestId('theme-control').textContent).toContain('Dark');
    expect(screen.queryByTestId('theme-list')).toBeNull();
  });

  it('opens the option list on press', () => {
    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

    fireEvent.click(screen.getByTestId('theme-control'));

    expect(screen.getByTestId('theme-list')).toBeTruthy();
    expect(screen.getByRole('listbox')).toBeTruthy();
    expect(screen.getAllByRole('option')).toHaveLength(3);
  });

  it('calls onChange with the pressed option and closes the list', () => {
    const onChange = vi.fn();

    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={onChange} testID="theme" />);

    fireEvent.click(screen.getByTestId('theme-control'));
    fireEvent.click(screen.getByTestId('theme-option-light'));

    expect(onChange).toHaveBeenCalledWith('light');
    expect(screen.queryByTestId('theme-list')).toBeNull();
  });

  it('marks the current option selected via accessibilityState', () => {
    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

    fireEvent.click(screen.getByTestId('theme-control'));

    expect(screen.getByTestId('theme-option-dark').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('theme-option-light').getAttribute('aria-selected')).toBe('false');
  });

  // ⚠️ FIX BATCH — `.tasks-menu-item:hover` (`app.css:13013`): the option
  // list is a custom inline `role="listbox"`, not a native popover, so
  // nothing painted a hover here until this pass.
  describe('the option list’s hover (app.css:13013)', () => {
    it('tints an unselected option --surface-2 on hover', () => {
      render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

      fireEvent.click(screen.getByTestId('theme-control'));

      const lightOption = screen.getByTestId('theme-option-light');

      expect(lightOption.style.backgroundColor).toBe('');

      fireEvent.pointerEnter(lightOption);
      expect(lightOption.style.backgroundColor).toBe(rgb(light['surface-2']));

      fireEvent.pointerLeave(lightOption);
      expect(lightOption.style.backgroundColor).toBe('');
    });

    it('never replaces the CURRENT option’s accent tint with the grey hover — hovering it must not read as deselecting it', () => {
      render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

      fireEvent.click(screen.getByTestId('theme-control'));

      const current = screen.getByTestId('theme-option-dark');

      expect(current.style.backgroundColor).toBe(rgb(light['accent-tint']));

      fireEvent.pointerEnter(current);

      expect(current.style.backgroundColor).toBe(rgb(light['accent-tint']));
    });
  });

  it('does not open when disabled', () => {
    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} disabled testID="theme" />);

    fireEvent.click(screen.getByTestId('theme-control'));

    expect(screen.queryByTestId('theme-list')).toBeNull();
  });

  it('keeps the label in the tree, off the canvas, when hideLabel is set', () => {
    render(<Select label="Language" value="dark" options={OPTIONS} onChange={vi.fn()} hideLabel testID="theme" />);

    const label = screen.getByText('Language');

    expect(label).toBeTruthy();
    expect(getComputedStyle(label).position).toBe('absolute');
  });

  it('draws the label visibly when hideLabel is left unset', () => {
    render(<Select label="Language" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

    expect(getComputedStyle(screen.getByText('Language')).position).not.toBe('absolute');
  });

  it('draws the hint and the error', () => {
    render(
      <Select
        label="Theme"
        value="dark"
        options={OPTIONS}
        onChange={vi.fn()}
        hint="Applies everywhere you are signed in."
        error="Could not save."
      />
    );

    expect(screen.getByText('Applies everywhere you are signed in.')).toBeTruthy();
    expect(screen.getByText('Could not save.')).toBeTruthy();
  });
});

// Work surfaces page 14 fix batch, finding 8 — the `RNW Text default font`
// trap: a `<Text>` with no family draws in `-apple-system`.
describe('every Text names the font token', () => {
  it('the label carries tokens[\'font-sans\']', () => {
    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

    expect(screen.getByText('Theme').style.fontFamily).toContain('Hanken Grotesk');
  });

  it('the selected value carries tokens[\'font-sans\']', () => {
    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

    expect(screen.getByText('Dark').style.fontFamily).toContain('Hanken Grotesk');
  });

  it('an option in the open list carries tokens[\'font-sans\']', () => {
    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

    fireEvent.click(screen.getByTestId('theme-control'));

    expect(screen.getByText('Light').style.fontFamily).toContain('Hanken Grotesk');
  });

  it('the hint and the error both carry tokens[\'font-sans\']', () => {
    render(
      <Select
        label="Theme"
        value="dark"
        options={OPTIONS}
        onChange={vi.fn()}
        hint="Applies everywhere you are signed in."
        error="Could not save."
      />
    );

    expect(screen.getByText('Applies everywhere you are signed in.').style.fontFamily).toContain('Hanken Grotesk');
    expect(screen.getByText('Could not save.').style.fontFamily).toContain('Hanken Grotesk');
  });
});

/**
 * The two halves of standing in for a `<select>` that this component had
 * never been told about.
 *
 * ⚠️ A NATIVE `<select>` SWALLOWS ESCAPE WHILE ITS POPOVER IS DOWN, and the
 * inline list below cannot do that by itself: on the web the dialog hosts bind
 * Escape on `window` in CAPTURE, ahead of every element handler there is. So
 * Escape inside an open list reached straight past it and dismissed the
 * surface around it — in the block-repeat editor (round 4a) it cancelled the
 * whole window and threw away an unsaved draft. `onListOpen` is how a caller
 * lends this component the platform's own overlay ordering; a caller that
 * passes nothing behaves exactly as before, which is what the first test here
 * holds.
 *
 * ⚠️ AND A NATIVE `<select>` TELLS A SCREEN READER WHETHER ITS LIST IS DOWN.
 * Nothing here did.
 */
describe('standing in for a <select>', () => {
  it('registers nothing, and still opens and closes, when no caller lends it one', () => {
    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

    fireEvent.click(screen.getByTestId('theme-control'));
    expect(screen.getByTestId('theme-list')).toBeTruthy();

    fireEvent.click(screen.getByTestId('theme-control'));
    expect(screen.queryByTestId('theme-list')).toBeNull();
  });

  it('registers while the list is down and releases the moment it closes', () => {
    const release = vi.fn();
    const onListOpen = vi.fn().mockReturnValue(release);

    render(
      <Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} onListOpen={onListOpen} testID="theme" />
    );

    expect(onListOpen).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('theme-control'));
    expect(onListOpen).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('theme-control'));
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('releases on a pick, and on an unmount with the list still down', () => {
    const release = vi.fn();
    const onListOpen = vi.fn().mockReturnValue(release);

    const { unmount } = render(
      <Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} onListOpen={onListOpen} testID="theme" />
    );

    fireEvent.click(screen.getByTestId('theme-control'));
    fireEvent.click(screen.getByTestId('theme-option-light'));
    expect(release).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('theme-control'));
    unmount();
    expect(release).toHaveBeenCalledTimes(2);
  });

  it('the callback it is registered with is what shuts the list', () => {
    let close: (() => void) | null = null;

    render(
      <Select
        label="Theme"
        value="dark"
        options={OPTIONS}
        onChange={vi.fn()}
        onListOpen={(given) => {
          close = given;

          return () => {
            close = null;
          };
        }}
        testID="theme"
      />
    );

    fireEvent.click(screen.getByTestId('theme-control'));
    expect(screen.getByTestId('theme-list')).toBeTruthy();

    act(() => {
      (close as unknown as () => void)();
    });

    expect(screen.queryByTestId('theme-list')).toBeNull();
  });

  it('says whether its list is down, as the control it stands in for does', () => {
    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

    expect(screen.getByTestId('theme-control').getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(screen.getByTestId('theme-control'));

    expect(screen.getByTestId('theme-control').getAttribute('aria-expanded')).toBe('true');
  });

  /**
   * `.uk-select:focus { border-color: var(--accent) }` (`uikit-theme.css:47-53`)
   * — the rule every select in the vanilla followed, and one this control had
   * never been given: a `Pressable` left alone draws the browser's own blue
   * outline, tight against a rounded box that is not the shape it assumes.
   * `focusRing.ts` is that rule, portable.
   */
  it('draws the product’s focus ring rather than the platform’s outline', () => {
    render(<Select label="Theme" value="dark" options={OPTIONS} onChange={vi.fn()} testID="theme" />);

    const control = screen.getByTestId('theme-control');

    // react-native-web writes the four longhands, never the shorthand, so
    // `style.borderColor` reads back empty and `getComputedStyle` is what
    // answers here.
    expect(control.style.outlineStyle).toBe('none');
    expect(getComputedStyle(control).borderColor).toBe(rgb(light.line));

    act(() => {
      fireEvent.focus(control);
    });

    expect(getComputedStyle(screen.getByTestId('theme-control')).borderColor).toBe(rgb(light.accent));
  });
});
