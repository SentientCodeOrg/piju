/**
 * The checkbox row: one `Pressable` for the whole row (box and label alike),
 * flips `onChange` with the negated value, and does nothing while disabled.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { CheckRow } from '../../components/auth/CheckRow';

describe('CheckRow', () => {
  it('calls onChange with the flipped value on press', () => {
    const onChange = vi.fn();

    render(<CheckRow label="Remember me" value={false} onChange={onChange} />);
    fireEvent.click(screen.getByText('Remember me'));

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('flips the other way when already checked', () => {
    const onChange = vi.fn();

    render(<CheckRow label="Remember me" value={true} onChange={onChange} />);
    fireEvent.click(screen.getByText('Remember me'));

    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('draws no mark when unchecked, and one when checked', () => {
    const { rerender } = render(<CheckRow label="Remember me" value={false} onChange={vi.fn()} testID="remember" />);

    expect(screen.getByTestId('remember-box').textContent).toBe('');

    rerender(<CheckRow label="Remember me" value={true} onChange={vi.fn()} testID="remember" />);

    expect(screen.getByTestId('remember-box').textContent).not.toBe('');
  });

  // ⚠️ THE TICK IS A `<Text>✓</Text>`, WHICH A SCREEN READER READS AS CONTENT
  // AND NOT AS STATE. Without these two props the row announced as "Remember
  // me, button" and said nothing when it changed — on a control that decides,
  // on /two-factor-challenge, whether this device stops asking for a second
  // factor for thirty days.
  it('announces as a checkbox and says whether it is ticked', () => {
    const { rerender } = render(<CheckRow label="Remember me" value={false} onChange={vi.fn()} />);

    const box = screen.getByRole('checkbox', { name: 'Remember me' });

    expect(box.getAttribute('aria-checked')).toBe('false');

    rerender(<CheckRow label="Remember me" value={true} onChange={vi.fn()} />);

    expect(screen.getByRole('checkbox', { name: 'Remember me' }).getAttribute('aria-checked')).toBe('true');
  });

  it('does not call onChange while disabled', () => {
    const onChange = vi.fn();

    render(<CheckRow label="Remember me" value={false} onChange={onChange} disabled />);
    fireEvent.click(screen.getByText('Remember me'));

    expect(onChange).not.toHaveBeenCalled();
  });
});
