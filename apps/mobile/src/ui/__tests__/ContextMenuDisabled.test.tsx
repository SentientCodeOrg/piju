// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({
  ...await import('@piju/ui'), Platform: { OS: 'ios' }, useWindowDimensions: () => ({ width: 400, height: 800 }),
  Modal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('../parts', () => ({ Chip: () => null }));
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: { inline: 14 } }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../theme', () => ({
  colour: {}, radius: {}, shadow: {}, space: {}, text: {}, themed: (factory: () => unknown) => factory(),
}));

import { ContextMenu } from '../sheets/ContextMenu';

afterEach(cleanup);

it('draws a disabled row with its reason, and a press on it neither acts nor closes', () => {
  const act = vi.fn();
  const close = vi.fn();
  render(<ContextMenu at={{ x: 0, y: 0 }} closeLabel="Cancel" onClose={close} groups={[{ key: 'g', items: [
    { key: 'dup', label: 'Duplicate task', detail: 'Needs a connection', disabled: true, onPress: act },
    { key: 'ok', label: 'Share', onPress: act },
  ] }]} />);

  const row = screen.getByTestId('context-menu-dup');
  expect(row.getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByText('Needs a connection')).toBeTruthy();
  fireEvent.click(row);
  expect(act).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('context-menu-ok'));
  expect(act).toHaveBeenCalledOnce();
});
