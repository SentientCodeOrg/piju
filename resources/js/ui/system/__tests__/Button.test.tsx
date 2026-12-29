/**
 * The three-tone `/system` button: fires on press, and does not when
 * disabled.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Button } from '@piju/ui/components/system/Button';

describe('pressing', () => {
  it('calls onPress', () => {
    const onPress = vi.fn();

    render(<Button label="Suspend" onPress={onPress} />);
    fireEvent.click(screen.getByText('Suspend'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not call onPress when disabled', () => {
    const onPress = vi.fn();

    render(<Button label="Suspend" onPress={onPress} disabled />);
    fireEvent.click(screen.getByText('Suspend'));

    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('accessibility', () => {
  it('falls back to the label as its accessible name', () => {
    render(<Button label="Delete account" onPress={vi.fn()} />);

    expect(screen.getByLabelText('Delete account')).toBeTruthy();
  });

  it('takes an explicit accessibilityLabel over the label', () => {
    render(<Button label="Go" onPress={vi.fn()} accessibilityLabel="Search users" />);

    expect(screen.getByLabelText('Search users')).toBeTruthy();
  });
});

it('draws an icon alongside the label when one is given', () => {
  render(<Button label="Delete" onPress={vi.fn()} icon={<span data-testid="btn-icon" />} />);

  expect(screen.getByTestId('btn-icon')).toBeTruthy();
});

describe('size', () => {
  it('draws at .nl-btn-sm by default and at the base .nl-btn when asked', () => {
    render(<Button label="Small" onPress={() => undefined} testID="small" />);
    render(<Button label="Full" onPress={() => undefined} size="md" testID="full" />);

    expect(screen.getByTestId('small').style.paddingTop).toBe('7px');
    expect(screen.getByTestId('full').style.paddingTop).toBe('10px');
    expect(screen.getByTestId('full').style.borderTopLeftRadius).toBe('9px');
  });
});

// Work surfaces page 14 follow-up: `icon` is a raw DOM node from the web
// container (`<i className="fas …">`, never a `<Text>`), and CSS `color`
// only reaches it by inheriting from an ancestor that sets one. jsdom does
// not compute inheritance across elements, so these assert what it CAN see —
// that the BUTTON's own style (not only the label's) carries the tone's text
// colour, for every tone, matching Blade's `.nl-btn-primary`/
// `.nl-btn-danger`/`.nl-btn-ghost`, which all set `color` on the button.
describe('icon colour (the icon inherits from the button, not the label alone)', () => {
  it('sets the button’s own colour to on-accent for the primary tone (the default)', () => {
    render(<Button label="Save" onPress={vi.fn()} testID="btn" />);

    const button = screen.getByTestId('btn').style.color;

    expect(button).not.toBe('');
    expect(button).not.toBe('rgb(0, 0, 0)');
    expect(button).toBe(screen.getByText('Save').style.color);
  });

  it('sets the button’s own colour to on-accent for the danger tone too', () => {
    render(<Button label="Delete" onPress={vi.fn()} tone="danger" testID="btn" />);

    const button = screen.getByTestId('btn').style.color;

    expect(button).not.toBe('');
    expect(button).not.toBe('rgb(0, 0, 0)');
    expect(button).toBe(screen.getByText('Delete').style.color);
  });

  it('sets the button’s own colour to ink for the ghost tone', () => {
    render(<Button label="Copy" onPress={vi.fn()} tone="ghost" testID="btn" />);

    const button = screen.getByTestId('btn').style.color;

    expect(button).not.toBe('');
    expect(button).not.toBe('rgb(0, 0, 0)');
    expect(button).toBe(screen.getByText('Copy').style.color);
  });

  it('keeps the label’s own colour set too, not relying on inheritance alone', () => {
    render(<Button label="Save" onPress={vi.fn()} />);

    expect(screen.getByText('Save').style.color).not.toBe('');
  });
});

it('adds no DOM attribute for the native-only hitSlop', () => {
  const { container } = render(<Button label="Go" onPress={vi.fn()} />);

  expect(container.innerHTML).not.toMatch(/hitslop/i);
});
