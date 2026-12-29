// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', async () => ({ ...await import('@piju/ui') }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../haptics', () => ({ knock: vi.fn() }));
vi.mock('../icons', () => ({ Glyph: ({ name }: { name: string }) => <i data-glyph={name} />, ICON: { inline: 14, tiny: 12 } }));
vi.mock('../surface', () => ({ RAIL_CLEARANCE: 0, Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: (_t, key) => `colour.${String(key)}` }),
  radius: new Proxy({}, { get: () => 4 }),
  shadow: {},
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  themed: (factory: () => unknown) => factory(),
}));

import { Chip } from '../parts';

afterEach(cleanup);

it('a chip that is on draws the tick and says selected; off says not; no `on` says nothing', () => {
  render(<><Chip label="Open" on onPress={() => {}} /><Chip label="Closed" on={false} onPress={() => {}} /><Chip label="Plain" onPress={() => {}} /></>);
  const on = screen.getByRole('button', { name: 'Open' });
  expect(on.getAttribute('aria-selected')).toBe('true');
  expect(on.querySelector('[data-glyph="tick"]')).not.toBeNull();
  const off = screen.getByRole('button', { name: 'Closed' });
  expect(off.getAttribute('aria-selected')).toBe('false');
  expect(off.querySelector('[data-glyph]')).toBeNull();
  const plain = screen.getByRole('button', { name: 'Plain' });
  expect(plain.getAttribute('aria-selected')).toBeNull();
});

it('an on chip with its own icon keeps it instead of the tick', () => {
  render(<Chip label="Me" icon="person" on onPress={() => {}} />);
  const chip = screen.getByRole('button', { name: 'Me' });
  expect(chip.querySelector('[data-glyph="person"]')).not.toBeNull();
  expect(chip.querySelector('[data-glyph="tick"]')).toBeNull();
});
