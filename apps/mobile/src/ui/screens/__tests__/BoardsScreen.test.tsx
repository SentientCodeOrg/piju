// @vitest-environment jsdom
import React, { useEffect, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

/**
 * S7: the Spaces list's search field, its sort and archived reads, and the one
 * header call that draws the ⋯.
 */
const held = vi.hoisted(() => ({
  boards: vi.fn(),
  setOptions: vi.fn(),
  forget: vi.fn().mockResolvedValue(undefined),
  recent: [] as string[],
  list: { workspaces: [{ tenantId: 1, name: 'Studio', boards: [
    { tenantId: 1, spaceId: 1, name: 'Marketing', color: null, emoji: null, open: 1, pinned: false },
    { tenantId: 1, spaceId: 2, name: 'Garden', icon: 'fas fa-seedling', color: null, emoji: null, open: 0, pinned: false },
    { tenantId: 1, spaceId: 3, name: 'Personal', color: null, emoji: null, open: 4, pinned: false, personal: true },
  ] }] },
}));

vi.mock('react-native-svg', () => ({
  default: ({ children }: any) => <svg>{children}</svg>,
  Path: ({ d }: any) => <path d={d} />,
}));
vi.mock('react-native', async () => { const web: any = await import('react-native-web' as string); const ui: any = await import('@piju/ui'); return { ...web, ...ui }; });
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ setOptions: held.setOptions }) }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
vi.mock('../../icons', () => ({ Glyph: ({ name }: any) => <i data-glyph={name} />, ICON: { tiny: 14, rail: 22 } }));
vi.mock('../../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }), font: {}, radius: {}, space: { sm: 8, md: 12, lg: 16 }, text: { body: {}, small: {}, heading: {} },
  themed: (factory: () => unknown) => factory(), muteColour: (hex: string | null) => hex,
}));
vi.mock('../../searchField', () => ({ APPLE_SEARCH_GLYPH: 17, appleSearch: { box: {}, text: {} } }));
vi.mock('../../MoreMenu', () => ({ MoreMenu: () => null, headerMenu: (groups: unknown) => ({ groups }), HoldMenu: ({ children, groups }: any) => <div>{children}<button onClick={groups[0].items[0].onPress}>{groups[0].items[0].label}</button></div> }));
vi.mock('../../sheets/ContextMenu', () => ({ ContextMenu: () => null }));
vi.mock('@piju/core/view/spaceNavigation', async original => ({
  ...await original<typeof import('@piju/core/view/spaceNavigation')>(),
  recentSpaceKeys: async () => held.recent,
  forgetSpaceVisits: (...args: unknown[]) => held.forget(...args),
}));
vi.mock('../../haptics', () => ({ knock: vi.fn() }));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../../parts', () => ({ SectionHeading: ({ label }: any) => <div>{label}</div> }));
vi.mock('../../sheets/host', () => ({ useSheet: () => () => {} }));
vi.mock('../../workspaceLens', () => ({ LensNote: () => null, useWorkspaceLens: () => null }));
vi.mock('@piju/core/actions/write', () => ({ pinSpace: vi.fn() }));
vi.mock('@piju/core/view/boards', () => ({ boards: (...args: unknown[]) => { held.boards(...args); return Promise.resolve(held.list); } }));
vi.mock('../../state', () => ({
  useApp: () => ({ db: {}, locale: 'en', touch: () => {} }),
  useView: (read: (app: unknown) => Promise<unknown>, deps: unknown[] = []) => {
    const [value, setValue] = useState<unknown>(null);

    useEffect(() => { void read({ db: {} }).then(setValue); }, deps);

    return value;
  },
}));

import { BoardsScreen } from '../BoardsScreen';

afterEach(() => { cleanup(); held.boards.mockClear(); held.setOptions.mockClear(); held.forget.mockClear(); held.recent = []; });

it('offers hide in the recent row menu and clears the whole recent history', async () => {
  held.recent = ['1:1'];
  render(<BoardsScreen onOpen={() => {}} />);
  await screen.findByText('Marketing');
  fireEvent.click(screen.getByRole('tab', { name: 'Recently visited' }));
  fireEvent.click(screen.getByText('Hide from recent'));
  expect(held.forget).toHaveBeenCalledWith(expect.anything(), ['1:1']);
  fireEvent.click(screen.getByText('Clear all'));
  expect(held.forget).toHaveBeenCalledWith(expect.anything(), undefined);
});

it('narrows the list as the reader types, case-insensitively, and restores it on clearing', async () => {
  render(<BoardsScreen onOpen={() => {}} />);
  await waitFor(() => expect(screen.getByText('Marketing')).toBeTruthy());

  fireEvent.change(screen.getByTestId('boards-search'), { target: { value: 'gAR' } });
  expect(screen.queryByText('Marketing')).toBeNull();
  expect(screen.getByText('Garden')).toBeTruthy();

  expect(screen.queryByTestId('boards-no-match')).toBeNull();

  fireEvent.change(screen.getByTestId('boards-search'), { target: { value: 'zzz' } });
  expect(screen.getByTestId('boards-no-match').textContent).toBe('No space by that name.');

  fireEvent.change(screen.getByTestId('boards-search'), { target: { value: '' } });
  expect(screen.getByText('Marketing')).toBeTruthy();
});

it('draws the ⋯ through setOptions, and its sort and archived rows re-read the boards', async () => {
  render(<BoardsScreen onOpen={() => {}} />);
  await waitFor(() => expect(held.boards).toHaveBeenCalledWith(expect.anything(), 'name', false));

  const groups = () => held.setOptions.mock.calls.at(-1)![0].headerRight().props.groups;

  const { act } = await import('@testing-library/react');
  act(() => { groups()[0].items.find((one: any) => one.key === 'recent').onPress(); });
  await waitFor(() => expect(held.boards).toHaveBeenLastCalledWith(expect.anything(), 'recent', false));

  act(() => { groups()[1].items[0].onPress(); });
  await waitFor(() => expect(held.boards).toHaveBeenLastCalledWith(expect.anything(), 'recent', true));
});

it('puts New space (S1) first in the ⋯, its own group, and it opens New space', async () => {
  const onNew = vi.fn();
  render(<BoardsScreen onOpen={() => {}} onNew={onNew} />);
  await waitFor(() => expect(held.setOptions).toHaveBeenCalled());

  const groups = held.setOptions.mock.calls.at(-1)![0].headerRight().props.groups;
  expect(groups[0].items.map((one: any) => one.key)).toEqual(['new-space']);

  groups[0].items[0].onPress();
  expect(onNew).toHaveBeenCalledTimes(1);
});

it('has no New space row when the host gives no onNew', async () => {
  render(<BoardsScreen onOpen={() => {}} />);
  await waitFor(() => expect(held.setOptions).toHaveBeenCalled());

  const groups = held.setOptions.mock.calls.at(-1)![0].headerRight().props.groups;
  expect(groups.flatMap((group: any) => group.items).some((one: any) => one.key === 'new-space')).toBe(false);
});

it('draws a compact row with workspace, open task count and the custom space icon', async () => {
  render(<BoardsScreen onOpen={() => {}} />);
  await waitFor(() => expect(screen.getByText('Marketing')).toBeTruthy());
  expect(screen.getAllByText('Studio')).toHaveLength(2);
  expect(screen.getByText('1 open')).toBeTruthy();
  expect(screen.getByTestId('space-row-1:2').querySelector('svg path')).not.toBeNull();
});

it('leaves the reader\'s personal board out of the Spaces list, as the web does', async () => {
  render(<BoardsScreen onOpen={() => {}} />);
  await waitFor(() => expect(screen.getByText('Marketing')).toBeTruthy());
  expect(screen.queryByText('Personal')).toBeNull();
});
