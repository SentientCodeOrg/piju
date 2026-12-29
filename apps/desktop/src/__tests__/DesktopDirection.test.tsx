import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { View, TextInput } from '@piju/ui';
const locale = vi.hoisted(() => ({ value: 'en', listeners: new Set<() => void>() }));
vi.mock('../locale', () => ({
  desktopLocale: () => locale.value,
  onDesktopLocale: (listener: () => void) => {
    locale.listeners.add(listener);
    return () => { locale.listeners.delete(listener); };
  },
}));
import { DesktopTheme } from '../DesktopTheme';

it('updates RNW direction from the loaded locale while keeping the open draft', () => {
  const { container, unmount } = render(<DesktopTheme><View testID="row" style={{ paddingStart: 11 }}><TextInput testID="draft" defaultValue="Task" /></View></DesktopTheme>);
  const row = screen.getByTestId('row');
  const input = screen.getByTestId('draft');
  expect(container.firstElementChild).toBe(row);
  expect(getComputedStyle(row).paddingLeft).toBe('11px');
  fireEvent.change(input, { target: { value: 'Draft العربية' } });
  act(() => {
    locale.value = 'fa';
    locale.listeners.forEach(listener => listener());
  });
  expect(getComputedStyle(row).paddingRight).toBe('11px');
  expect(screen.getByTestId('draft')).toBe(input);
  expect((input as HTMLInputElement).value).toBe('Draft العربية');
  unmount();
  expect(locale.listeners.size).toBe(0);
});
