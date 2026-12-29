/**
 * The radio group: one option is checked, pressing another calls onChange
 * with its value, and pressing the checked one is a no-op.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Choice, type ChoiceOption } from '../Choice';

const OPTIONS: ChoiceOption[] = [
  { value: 'imap', label: 'IMAP' },
  { value: 'resend', label: 'Resend' },
];

describe('Choice', () => {
  it('draws the label above the options', () => {
    render(<Choice label="Transport" value="imap" options={OPTIONS} onChange={vi.fn()} />);

    expect(screen.getByText('Transport')).toBeTruthy();
  });

  it('marks the current value checked and the rest unchecked, via aria-checked', () => {
    render(<Choice label="Transport" value="imap" options={OPTIONS} onChange={vi.fn()} testID="source" />);

    expect(screen.getByTestId('source-imap').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('source-resend').getAttribute('aria-checked')).toBe('false');
  });

  // ⚠️ `role="button"`, NOT `role="radio"` — see the file's own docblock:
  // react-native-web only answers Spacebar for a button-ish role, and
  // `@piju/ui`'s `Pressable` exposes no key-event escape hatch to add a
  // second path for `radio`. `aria-checked` still names which option is
  // chosen (the previous test).
  it('gives each option role="button" and its own accessibilityLabel (A5)', () => {
    render(<Choice label="Transport" value="imap" options={OPTIONS} onChange={vi.fn()} testID="source" />);

    const resend = screen.getByTestId('source-resend');

    expect(resend.getAttribute('role')).toBe('button');
    expect(resend.getAttribute('aria-label')).toBe('Resend');
  });

  // ⚠️ A5 IS PINNED BY ROLE, NOT BY SIMULATING THE KEYPRESS — see the file's
  // own docblock for the mechanism (react-native-web's `PressResponder`
  // answers Spacebar only when the pressed element's own `role` is
  // `button`). `fireEvent.keyDown`/`keyUp` do not reach that responder in
  // this jsdom setup even for `Enter` on the old `role="radio"` — confirmed
  // by hand against a bare `react-native-web` `Pressable`, Enter included —
  // so a test built on that path would pass or fail on a jsdom quirk having
  // nothing to do with this fix. The test above (`role="button"`) is what a
  // real browser's Spacebar handling keys off.

  it('calls onChange with the pressed option s value', () => {
    const onChange = vi.fn();

    render(<Choice label="Transport" value="imap" options={OPTIONS} onChange={onChange} testID="source" />);

    fireEvent.click(screen.getByTestId('source-resend'));

    expect(onChange).toHaveBeenCalledWith('resend');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('does not call onChange when the already-checked option is pressed', () => {
    const onChange = vi.fn();

    render(<Choice label="Transport" value="imap" options={OPTIONS} onChange={onChange} testID="source" />);

    fireEvent.click(screen.getByTestId('source-imap'));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('gives each option a testID of `${testID}-${value}`', () => {
    render(<Choice label="Transport" value="imap" options={OPTIONS} onChange={vi.fn()} testID="source" />);

    expect(screen.getByTestId('source-imap')).toBeTruthy();
    expect(screen.getByTestId('source-resend')).toBeTruthy();
  });

  it('draws the hint under the options', () => {
    render(
      <Choice
        label="Transport"
        value="imap"
        options={OPTIONS}
        onChange={vi.fn()}
        hint="IMAP polls; Resend needs an API key."
      />
    );

    expect(screen.getByText('IMAP polls; Resend needs an API key.')).toBeTruthy();
  });
});
