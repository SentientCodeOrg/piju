import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { BulkDeadline } from '../BulkDeadline';

describe('BulkDeadline', () => {
  const icon = (glyph: string) => <i className={glyph} />;

  it('a picked day is handed over; an emptied field is not a clear', () => {
    const onPick = vi.fn();
    const { getByTestId } = render(<BulkDeadline disabled={false} onPick={onPick} icon={icon} />);
    const input = getByTestId('mine-bulk-bar-deadline-input');

    fireEvent.change(input, { target: { value: '2030-05-01' } });
    fireEvent.change(input, { target: { value: '' } });

    expect(onPick.mock.calls).toEqual([['2030-05-01']]);
  });

  it('"No deadline" clears; both buttons shut while disabled', () => {
    const onPick = vi.fn();
    const { getByTestId, rerender } = render(<BulkDeadline disabled={false} onPick={onPick} icon={icon} />);

    fireEvent.click(getByTestId('mine-bulk-bar-deadline-clear'));
    expect(onPick).toHaveBeenCalledWith(null);

    rerender(<BulkDeadline disabled onPick={onPick} icon={icon} />);
    getByTestId('mine-bulk-bar-deadline').querySelectorAll('button').forEach((b) => expect(b.disabled).toBe(true));
  });
});
