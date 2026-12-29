import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DirectionProvider } from '../web/direction';
import { View, TextInput } from '../primitives';

function Draft({ direction }: { direction: 'ltr' | 'rtl' }) {
  return <DirectionProvider direction={direction}><View testID="row" style={{ marginStart: 12, paddingEnd: 7 }}><TextInput testID="draft" defaultValue="English العربية" /></View></DirectionProvider>;
}

describe('web direction context', () => {
  it('resolves logical spacing and switches without a wrapper or losing the draft', () => {
    const { container, rerender } = render(<Draft direction="ltr" />);
    const row = screen.getByTestId('row');
    const input = screen.getByTestId('draft');
    expect(container.firstElementChild).toBe(row);
    expect(getComputedStyle(row).marginLeft).toBe('12px');
    expect(getComputedStyle(row).paddingRight).toBe('7px');
    fireEvent.change(input, { target: { value: 'Unsent עברית' } });
    rerender(<Draft direction="rtl" />);
    expect(getComputedStyle(row).marginRight).toBe('12px');
    expect(getComputedStyle(row).paddingLeft).toBe('7px');
    expect(screen.getByTestId('draft')).toBe(input);
    expect((input as HTMLTextAreaElement).value).toBe('Unsent עברית');
  });
});
