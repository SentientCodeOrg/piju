/**
 * The field draws its own ring on focus and gives it back on blur, turns the
 * platform's dotted rectangle off for good, keeps whatever the caller wanted
 * to do on focus and blur, and draws nothing at all round a field nobody may
 * type in.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { StyleSheet } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { light } from '../../tokens';

/** `getComputedStyle` normalises a hex colour to `rgb(...)` — `EmailView.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

const styles = StyleSheet.create({
  field: {
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: light.line,
    borderRadius: 8,
  },
});

describe('the ring', () => {
  it('is the accent border while the field has focus, and the line colour again once it has not', () => {
    render(<FieldInput style={styles.field} accessibilityLabel="Search" testID="field" />);

    const field = screen.getByTestId('field');

    expect(getComputedStyle(field).borderColor).toBe(rgb(light.line));

    fireEvent.focus(field);
    expect(getComputedStyle(field).borderColor).toBe(rgb(light.accent));

    fireEvent.blur(field);
    expect(getComputedStyle(field).borderColor).toBe(rgb(light.line));
  });

  it('is brick, not accent, when the caller says the field is already showing an error', () => {
    render(<FieldInput style={styles.field} ringTone="brick" accessibilityLabel="Name" testID="field" />);

    fireEvent.focus(screen.getByTestId('field'));

    expect(getComputedStyle(screen.getByTestId('field')).borderColor).toBe(rgb(light.brick));
  });

  it('is not drawn round a field nobody may type in', () => {
    render(<FieldInput style={styles.field} editable={false} accessibilityLabel="Link" testID="field" />);

    fireEvent.focus(screen.getByTestId('field'));

    expect(getComputedStyle(screen.getByTestId('field')).borderColor).toBe(rgb(light.line));
  });

  // The whole reason this component exists: without it the field falls back to
  // the platform's own focus ring — a dotted rectangle round a rounded box, in
  // a colour the theme never chose.
  it('turns the platform ring off whether or not the field has focus', () => {
    render(<FieldInput style={styles.field} accessibilityLabel="Search" testID="field" />);

    expect(getComputedStyle(screen.getByTestId('field')).outlineStyle).toBe('none');

    fireEvent.focus(screen.getByTestId('field'));
    expect(getComputedStyle(screen.getByTestId('field')).outlineStyle).toBe('none');
  });
});

describe('what the caller asked for', () => {
  it('still calls the caller s own onFocus and onBlur', () => {
    const onFocus = vi.fn();
    const onBlur = vi.fn();

    render(<FieldInput style={styles.field} onFocus={onFocus} onBlur={onBlur} accessibilityLabel="Search" testID="field" />);

    fireEvent.focus(screen.getByTestId('field'));
    expect(onFocus).toHaveBeenCalledTimes(1);

    fireEvent.blur(screen.getByTestId('field'));
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('forwards the rest of the field s props untouched', () => {
    const onChangeText = vi.fn();

    render(
      <FieldInput
        style={styles.field}
        defaultValue="typed"
        placeholder="Search the bin"
        maxLength={40}
        onChangeText={onChangeText}
        accessibilityLabel="Search the bin"
        testID="field"
      />
    );

    const field = screen.getByTestId('field') as HTMLInputElement;

    expect(field.value).toBe('typed');
    expect(field.placeholder).toBe('Search the bin');
    expect(field.maxLength).toBe(40);

    fireEvent.change(field, { target: { value: 'bin' } });
    expect(onChangeText).toHaveBeenCalledWith('bin');
  });
});
