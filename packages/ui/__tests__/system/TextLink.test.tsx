/**
 * The inline link-styled Pressable: announces as a link, fires on press.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../../resources/js/tokens';
import { TextLink } from '../../components/system/TextLink';

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)`. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');

  return `rgb(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)})`;
}

describe('TextLink', () => {
  it('draws the label and carries role link', () => {
    render(<TextLink label="View account" onPress={vi.fn()} />);

    expect(screen.getByRole('link', { name: 'View account' })).toBeTruthy();
  });

  it('calls onPress', () => {
    const onPress = vi.fn();

    render(<TextLink label="View account" onPress={onPress} />);
    fireEvent.click(screen.getByRole('link', { name: 'View account' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('carries testID through', () => {
    render(<TextLink label="View account" onPress={vi.fn()} testID="view-account-link" />);

    expect(screen.getByTestId('view-account-link')).toBeTruthy();
  });

  // ⚠️ FIX BATCH — the accent hover is this file's own docblock argument,
  // made only for "an inline accent link"; it must not reach `muted`.
  describe('hover', () => {
    it('darkens the default accent link to --accent-deep on hover', () => {
      render(<TextLink label="View account" onPress={vi.fn()} testID="view-account-link" />);

      const link = screen.getByTestId('view-account-link');
      const text = link.querySelector('div[dir="auto"]') as HTMLElement;

      expect(text.style.color).toBe(rgb(light.accent));

      fireEvent.pointerEnter(link);
      expect(text.style.color).toBe(rgb(light['accent-deep']));

      fireEvent.pointerLeave(link);
      expect(text.style.color).toBe(rgb(light.accent));
    });

    it('leaves a muted link at --muted on hover — the docblock’s hover argument names the accent case only', () => {
      render(<TextLink label="Switching…" muted onPress={vi.fn()} testID="switch-link" />);

      const link = screen.getByTestId('switch-link');
      const text = link.querySelector('div[dir="auto"]') as HTMLElement;

      expect(text.style.color).toBe(rgb(light.muted));

      fireEvent.pointerEnter(link);

      expect(text.style.color).toBe(rgb(light.muted));
    });
  });
});
