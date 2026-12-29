// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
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

// Owner ask: the assignee picker and the "add person" menu both draw a
// person's disc next to their name — `MenuItem.avatar`, threaded through
// from `ChoiceMenu`'s own `Choice.avatar` (`ContextMenu.tsx`). A row with no
// `avatar` (every other menu on the drawer: priority, remind, the ⋯) draws
// none, unchanged.
it('draws a disc beside a row that carries one, and none for a row that does not', () => {
  render(<ContextMenu at={{ x: 0, y: 0 }} closeLabel="Cancel" onClose={vi.fn()} groups={[{ key: 'g', items: [
    { key: 'ada', label: 'Ada', avatar: { initials: 'AD', avatar: null }, onPress: vi.fn() },
    { key: 'high', label: 'High', onPress: vi.fn() },
  ] }]} />);

  const person = screen.getByTestId('context-menu-ada');
  expect(person.textContent).toContain('AD');
  expect(person.textContent).toContain('Ada');

  const priority = screen.getByTestId('context-menu-high');
  expect(priority.textContent).not.toContain('AD');
});

it('draws a photo instead of the initials when the person carries one', () => {
  render(<ContextMenu at={{ x: 0, y: 0 }} closeLabel="Cancel" onClose={vi.fn()} groups={[{ key: 'g', items: [
    { key: 'ada', label: 'Ada', avatar: { initials: 'AD', avatar: 'https://cdn.piju.test/ada.jpg' }, onPress: vi.fn() },
  ] }]} />);

  const image = screen.getByTestId('context-menu-ada').querySelector('img');
  expect(image?.getAttribute('src')).toBe('https://cdn.piju.test/ada.jpg');
});
