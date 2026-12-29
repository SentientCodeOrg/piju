/**
 * The on/off row: the switch and the label both flip it, disabled blocks
 * both, and hint/error draw as two separate lines.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { light } from '../../../tokens';
import { Toggle } from '@piju/ui/components/settings/Toggle';

/** `getComputedStyle`/inline styles normalise a hex colour to `rgb(...)` — `EmailView.test.tsx`'s own helper. */
function rgb(hex: string): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);

  return `rgb(${r}, ${g}, ${b})`;
}

describe('Toggle', () => {
  it('calls onChange with the flipped value from the switch', () => {
    const onChange = vi.fn();

    render(<Toggle label="Email digest" value={false} onChange={onChange} />);
    fireEvent.click(screen.getByRole('switch'));

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('calls onChange with the flipped value from pressing the label', () => {
    const onChange = vi.fn();

    render(<Toggle label="Email digest" value={true} onChange={onChange} testID="digest" />);
    fireEvent.click(screen.getByTestId('digest-label'));

    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('does not call onChange from the label when disabled', () => {
    const onChange = vi.fn();

    render(<Toggle label="Email digest" value={false} onChange={onChange} disabled testID="digest" />);
    fireEvent.click(screen.getByTestId('digest-label'));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('draws the hint under the label', () => {
    render(<Toggle label="Email digest" hint="One email a day." value={false} onChange={vi.fn()} />);

    expect(screen.getByText('One email a day.')).toBeTruthy();
  });

  /**
   * ⚠️ FIX BATCH V6 — NEW, OPTIONAL. `TaskDetailView.tsx`'s own sub-tasks
   * filter menu is the first caller to pass one; every other caller in this
   * codebase draws none and is unaffected — the icon is absent by default.
   */
  it('draws the icon before the label when given one, and none by default', () => {
    const { rerender } = render(<Toggle label="Email digest" value={false} onChange={vi.fn()} testID="digest" />);

    expect(screen.queryByTestId('icon:fas fa-bell')).toBeNull();

    rerender(
      <Toggle
        label="Email digest"
        icon={<span data-testid="icon:fas fa-bell" />}
        value={false}
        onChange={vi.fn()}
        testID="digest"
      />
    );

    expect(screen.getByTestId('icon:fas fa-bell')).toBeTruthy();
  });

  it('draws an error line distinct from the hint', () => {
    render(
      <Toggle
        label="Email digest"
        hint="One email a day."
        error="Could not save."
        value={false}
        onChange={vi.fn()}
      />
    );

    expect(screen.getByText('One email a day.')).toBeTruthy();
    expect(screen.getByText('Could not save.')).toBeTruthy();
  });

  /**
   * ⚠️ THE TRACK/THUMB COLOURS ARE INLINE, NOT AN ATOMIC CLASS — see
   * `packages/ui/__tests__/primitives.test.tsx`'s own note on why this reads
   * `.style.backgroundColor` off the track/thumb siblings rather than
   * `getComputedStyle`.
   */
  it('follows the accent token, on and off', () => {
    const { rerender } = render(<Toggle label="Email digest" value={false} onChange={vi.fn()} />);

    const wrapper = screen.getByRole('switch').parentElement as HTMLElement;
    const track = wrapper.children[0] as HTMLElement;
    const thumb = wrapper.children[1] as HTMLElement;

    expect(track.style.backgroundColor).toBe(rgb(light['line-strong']));
    expect(thumb.style.backgroundColor).toBe(rgb(light.surface));

    rerender(<Toggle label="Email digest" value={true} onChange={vi.fn()} />);

    expect(track.style.backgroundColor).toBe(rgb(light.accent));
    expect(thumb.style.backgroundColor).toBe(rgb(light.surface));
  });

  /**
   * ⚠️ A1 — a disabled switch must not draw the live accent. Passing
   * `trackColor`/`thumbColor`/`activeThumbColor` unconditionally (the bug)
   * takes react-native-web's own disabled branch out of the picture, so a
   * disabled switch drew pixel-identical to a live one. `switchColours()`
   * returns nothing when disabled, so RNW's own disabled grey pair —
   * `#D5D5D5` track, `#BDBDBD` thumb, the same hexes the deleted vanilla
   * `.tasks-switch:disabled` drew — shows through instead, on or off.
   */
  it('omits the colour props when disabled, so RNW draws its own disabled grey, not the live accent', () => {
    const { rerender } = render(<Toggle label="Email digest" value={true} onChange={vi.fn()} disabled />);

    const wrapper = screen.getByRole('switch').parentElement as HTMLElement;
    const track = wrapper.children[0] as HTMLElement;
    const thumb = wrapper.children[1] as HTMLElement;

    expect(track.style.backgroundColor).toBe(rgb('#d5d5d5'));
    expect(thumb.style.backgroundColor).toBe(rgb('#bdbdbd'));
    expect(track.style.backgroundColor).not.toBe(rgb(light.accent));

    rerender(<Toggle label="Email digest" value={false} onChange={vi.fn()} disabled />);

    expect(track.style.backgroundColor).toBe(rgb('#d5d5d5'));
    expect(thumb.style.backgroundColor).toBe(rgb('#bdbdbd'));
    expect(track.style.backgroundColor).not.toBe(rgb(light['line-strong']));
  });
});
