// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({
  ...await import('@piju/ui'), Platform: { OS: 'android' }, useWindowDimensions: () => ({ width: 400, height: 800 }),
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

it('a submenu row swaps the menu for its children under a back row, and a child acts and closes', () => {
  const del = vi.fn();
  const close = vi.fn();
  render(<ContextMenu at={{ x: 0, y: 0 }} closeLabel="Cancel" onClose={close} groups={[{ key: 'g', items: [
    { key: 'save', label: 'Save', onPress: () => {} },
    { key: 'manage', label: 'Manage “Ale”', onPress: () => {}, submenu: [{ key: 'delete', label: 'Delete', danger: true, onPress: del }] },
  ] }]} />);

  expect(screen.queryByTestId('context-menu-delete')).toBeNull();
  fireEvent.click(screen.getByTestId('context-menu-manage'));
  expect(close).not.toHaveBeenCalled();
  expect(screen.queryByTestId('context-menu-save')).toBeNull();

  fireEvent.click(screen.getByTestId('context-menu-submenu-back'));
  expect(screen.getByTestId('context-menu-save')).toBeTruthy();
  expect(screen.queryByTestId('context-menu-delete')).toBeNull();

  fireEvent.click(screen.getByTestId('context-menu-manage'));
  fireEvent.click(screen.getByTestId('context-menu-delete'));
  expect(del).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});
