import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReminderList } from '../components/app/schedule/ReminderList';
it('keeps an unknown reminder distinct from explicitly selecting none', () => {
  const onPick = vi.fn();
  const { container } = render(<ReminderList offsets={[0, 30]} chosen={undefined} nameFor={n => n === null ? 'None' : String(n)} past={() => false} tick="✓" onPick={onPick} />);
  expect(container.querySelector('[aria-current="true"]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'None' })); expect(onPick).toHaveBeenCalledWith(null);
});
it('honors host reminder availability and reports the chosen offset', () => {
  const onPick = vi.fn();
  render(<ReminderList offsets={[0, 30]} chosen={30} nameFor={n => n === null ? 'None' : String(n)} past={n => n === 30} tick="✓" onPick={onPick} />);
  fireEvent.click(screen.getByRole('button', { name: '30' })); expect(onPick).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '0' })); expect(onPick).toHaveBeenCalledWith(0);
});

it('lets a native sheet own scrolling while retaining every reminder option', () => {
  const offsets = [0, 5, 30, 60, 1440, 2880, 10080];
  const onPick = vi.fn();
  render(<ReminderList scroll={false} offsets={offsets} chosen={undefined} nameFor={n => n === null ? 'None' : String(n)} past={() => false} tick="✓" onPick={onPick} testID="native-options" />);
  expect(screen.getAllByRole('button')).toHaveLength(8);
  expect(screen.getByTestId('native-options').style.maxHeight).toBe('');
  fireEvent.click(screen.getByRole('button', { name: '10080' })); expect(onPick).toHaveBeenCalledWith(10080);
});
