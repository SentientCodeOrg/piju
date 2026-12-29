// @vitest-environment jsdom
import React, { useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { freshDb } from '@piju/core/store/node';

/**
 * O14: the switcher button, the Slack-style panel, the mark it writes, the
 * per-workspace unread badge and what the lens does to Spaces. Home's own
 * reads under the lens are pinned in `HomeScreen.test.tsx`.
 */
const held = vi.hoisted(() => ({
  db: null as any,
  boards: { workspaces: [
    { tenantId: 8, name: 'Studio', boards: [{ tenantId: 8, spaceId: 1, name: 'Studio board', color: null, emoji: null, open: 1, pinned: false, pinRank: null as string | null }, { tenantId: 8, spaceId: 3, name: 'Studio pinned', color: null, emoji: '🎨', open: 0, pinned: true, pinRank: 'b' }] },
    { tenantId: 7, name: 'Gala', boards: [{ tenantId: 7, spaceId: 2, name: 'Gala board', color: null, emoji: null, open: 2, pinned: false, pinRank: null as string | null }, { tenantId: 7, spaceId: 4, name: 'Gala pinned', color: null, emoji: null, open: 0, pinned: true, pinRank: 'a' }] },
  ] },
  holds: {} as Record<string, any>,
  dragOpts: null as any,
}));

vi.mock('react-native-svg', () => ({ default: ({ children }: any) => <svg>{children}</svg>, Path: ({ d }: any) => <path d={d} /> }));
vi.mock('react-native', async () => { const web: any = await import('react-native-web' as string); const ui: any = await import('@piju/ui'); return { ...web, ...ui }; });
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
vi.mock('../icons', () => ({ Glyph: ({ name }: any) => <i data-glyph={name} />, ICON: { tiny: 14 } }));
vi.mock('../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }), font: {}, radius: {}, space: { sm: 8, md: 12, lg: 16 }, text: { body: {}, small: {}, heading: {} },
  themed: (factory: () => unknown) => factory(), muteColour: (hex: string | null) => hex,
}));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ setOptions: () => {} }) }));
vi.mock('../MoreMenu', () => ({
  MoreMenu: () => null,
  headerMenu: () => ({}),
  selectHeaderItems: () => ({}),
  HoldMenu: ({ groups, drag, children }: any) => { held.holds[children.props.testID] = { groups, drag }; return children; },
}));
vi.mock('../dragReorder', async (real) => {
  const mod: any = await real();

  return { ...mod, useDragReorder: (options: any) => { held.dragOpts = options; return mod.useDragReorder(options); } };
});
vi.mock('../searchField', () => ({ APPLE_SEARCH_GLYPH: 17, appleSearch: { box: {}, text: {} } }));
vi.mock('../platform', () => ({ cachePersonPhoto: () => Promise.resolve(null) }));
vi.mock('../haptics', () => ({ knock: vi.fn() }));
vi.mock('../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../parts', () => ({ SectionHeading: ({ label }: any) => <div>{label}</div> }));
vi.mock('../sheets/host', () => ({ useSheet: () => () => {} }));
vi.mock('../sheets/ActionSheet', () => ({}));
vi.mock('../sheets/ContextMenu', () => ({ pointOf: () => undefined }));
vi.mock('@piju/core/actions/write', () => ({ pinSpace: vi.fn(), reorderPins: vi.fn(() => Promise.resolve()) }));
vi.mock('@piju/core/view/boards', () => ({ boards: () => Promise.resolve(held.boards) }));
vi.mock('../state', () => ({
  useApp: () => ({ db: held.db, locale: 'en', revision: 0, today: '2026-09-21', touch: () => {} }),
  // The real hook's shape: read again when the deps move, keep the last answer meanwhile.
  useView: (read: (app: unknown) => Promise<unknown>, deps: unknown[] = []) => {
    const [value, setValue] = useState<unknown>(null);

    useEffect(() => { void read({ db: held.db, today: '2026-09-21' }).then(setValue); }, deps);

    return value;
  },
}));

import { reorderPins } from '@piju/core/actions/write';
import { readLens } from '../nav';
import { BoardsScreen } from '../screens/BoardsScreen';
import { WorkspacePanel } from '../WorkspacePanel';
import { WorkspaceButton } from '../WorkspaceMark';
import { chooseLens, forgetLens, setWorkspaceDirectory, unreadByWorkspace, useWorkspaceLens } from '../workspaceLens';

const WORKSPACES = [
  { tenantId: 8, name: 'Studio', isDefault: false },
  { tenantId: 7, name: 'Gala', isDefault: true, image: 'https://x/w7' },
];

beforeEach(async () => { held.db = await freshDb(); forgetLens(); setWorkspaceDirectory(WORKSPACES); });
afterEach(() => { cleanup(); forgetLens(); });

it('draws the current workspace beside its name, "All workspaces" when the lens is All, and hides under two workspaces', async () => {
  const { unmount } = render(<WorkspaceButton onPress={() => {}} />);

  expect(screen.getByTestId('home-workspace-lens-name').textContent).toBe('All workspaces');
  expect(screen.getByTestId('home-workspace-lens').getAttribute('aria-label')).toBe('Workspace: All workspaces');
  unmount();

  await act(() => chooseLens(held.db, 8));
  render(<WorkspaceButton onPress={() => {}} />);
  expect(screen.getByTestId('home-workspace-lens-name').textContent).toBe('Studio');
  expect(screen.getByTestId('home-workspace-lens').getAttribute('aria-label')).toBe('Workspace: Studio');
  cleanup();

  act(() => setWorkspaceDirectory([WORKSPACES[0]]));
  render(<WorkspaceButton onPress={() => {}} />);
  expect(screen.queryByTestId('home-workspace-lens')).toBeNull();
});

it('lists All workspaces first, then each workspace by name, marking the current one selected', async () => {
  await act(() => chooseLens(held.db, 7));
  render(<WorkspacePanel open onClose={() => {}} unread={{}} />);

  const rows = Array.from(document.querySelectorAll('[data-testid^="workspace-row-"]'));

  expect(rows.map((one) => one.getAttribute('aria-label'))).toEqual(['All workspaces', 'Gala', 'Studio']);
  expect(rows.map((one) => one.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false']);
  expect(screen.getByText('Workspaces')).toBeTruthy();
});

it('writes the lens mark on choosing, closes the panel, and restores every workspace on All', async () => {
  const onClose = vi.fn();

  render(<WorkspacePanel open onClose={onClose} unread={{}} />);
  fireEvent.click(screen.getByTestId('workspace-row-8'));

  expect(onClose).toHaveBeenCalledTimes(1);
  await waitFor(async () => expect(await readLens(held.db)).toBe(8));

  fireEvent.click(screen.getByTestId('workspace-row-all'));
  await waitFor(async () => expect(await readLens(held.db)).toBeNull());
  fireEvent.click(screen.getByTestId('workspace-panel-scrim'));
  expect(onClose).toHaveBeenCalledTimes(3);
});

it('badges each workspace with its own Inbox news, and none on All', () => {
  expect(unreadByWorkspace([{ tenantId: 8 }, { tenantId: 7 }], [{ tenantId: 8 }, { tenantId: 8 }], undefined)).toEqual({ 8: 3, 7: 1 });

  render(<WorkspacePanel open onClose={() => {}} unread={unreadByWorkspace([{ tenantId: 8 }, { tenantId: 7 }], [{ tenantId: 8 }, { tenantId: 8 }])} />);

  expect(screen.getByTestId('workspace-badge-8').textContent).toBe('3');
  expect(screen.getByTestId('workspace-badge-7').textContent).toBe('1');
  expect(screen.queryByTestId('workspace-badge-null')).toBeNull();
});

it('narrows Spaces to the chosen workspace, and shows every one again on All', async () => {
  render(<><WorkspacePanel open onClose={() => {}} unread={{}} /><BoardsScreen onOpen={() => {}} /></>);

  await waitFor(() => expect(screen.getByText('Studio board')).toBeTruthy());
  expect(screen.getByText('Gala board')).toBeTruthy();
  expect(screen.queryByTestId('workspace-lens-note')).toBeNull();

  fireEvent.click(screen.getByTestId('workspace-row-7'));
  await waitFor(() => expect(screen.queryByText('Studio board')).toBeNull());
  expect(screen.getByText('Gala board')).toBeTruthy();
  expect(screen.getByTestId('workspace-lens-note').textContent).toContain('Gala');

  fireEvent.click(screen.getByTestId('workspace-lens-clear'));
  await waitFor(() => expect(screen.getByText('Studio board')).toBeTruthy());
  expect(screen.getByText('Gala board')).toBeTruthy();
});

it('reads no lens for a workspace the reader no longer belongs to', async () => {
  const seen: (number | null)[] = [];
  const Probe = () => { seen.push(useWorkspaceLens()); return null; };

  await act(() => chooseLens(held.db, 99));
  render(<Probe />);

  expect(seen.at(-1)).toBeNull();
});

it('O18: the panel lists pinned spaces only, in rank order, each under its workspace name on All', async () => {
  render(<WorkspacePanel open onClose={() => {}} unread={{}} />);

  await waitFor(() => expect(screen.getByTestId('workspace-pinned')).toBeTruthy());
  const pins = Array.from(document.querySelectorAll('[data-testid^="workspace-pin-"]'));

  expect(pins.map((one) => one.getAttribute('aria-label'))).toEqual(['Gala pinned', 'Studio pinned']);
  expect(screen.getByTestId('workspace-pin-3').textContent).toContain('🎨');
  expect(screen.getByTestId('workspace-pin-3').textContent).toContain('Studio');
  expect(screen.queryByText('Studio board')).toBeNull();
});

it('O18: the lens narrows the pinned section, and no pins draws no section', async () => {
  await act(() => chooseLens(held.db, 8));
  render(<WorkspacePanel open onClose={() => {}} unread={{}} />);

  await waitFor(() => expect(screen.getByTestId('workspace-pin-3')).toBeTruthy());
  expect(screen.queryByTestId('workspace-pin-4')).toBeNull();
  expect(screen.getByTestId('workspace-pin-3').textContent).not.toContain('Studio pinned Studio');

  cleanup();
  const kept = held.boards.workspaces.map((one) => one.boards);
  held.boards.workspaces.forEach((one) => { one.boards = one.boards.filter((board) => !board.pinned); });
  render(<WorkspacePanel open onClose={() => {}} unread={{}} />);
  await new Promise((done) => setTimeout(done, 20));
  expect(screen.queryByTestId('workspace-pinned')).toBeNull();
  held.boards.workspaces.forEach((one, at) => { one.boards = kept[at]; });
});

it('O18: tapping a pinned row closes the panel and opens the space', async () => {
  const onClose = vi.fn();
  const onOpenBoard = vi.fn();

  render(<WorkspacePanel open onClose={onClose} unread={{}} onOpenBoard={onOpenBoard} />);
  await waitFor(() => expect(screen.getByTestId('workspace-pin-4')).toBeTruthy());
  fireEvent.click(screen.getByTestId('workspace-pin-4'));

  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onOpenBoard).toHaveBeenCalledWith({ tenantId: 7, spaceId: 4 });
});

it('R1: a drop sends the new order, on the first named pin\'s workspace', async () => {
  render(<WorkspacePanel open onClose={() => {}} unread={{}} />);
  await waitFor(() => expect(screen.getByTestId('workspace-pin-4')).toBeTruthy());

  await act(() => held.dragOpts.onDrop({ id: '8:3', from: 'pins', to: 'pins', ids: ['8:3', '7:4'], up: true }));

  expect(reorderPins).toHaveBeenLastCalledWith(held.db, 8, [3, 4]);
});

it('R1: pins are keyed tenant:space, so two workspaces\' unsent pins with one bare id stay two rows', async () => {
  const kept = held.boards.workspaces.map((one) => one.boards);
  held.boards.workspaces[0].boards = [...kept[0], { tenantId: 8, spaceId: -1, name: 'Studio new', color: null, emoji: null, open: 0, pinned: true, pinRank: 'c' }];
  held.boards.workspaces[1].boards = [...kept[1], { tenantId: 7, spaceId: -1, name: 'Gala new', color: null, emoji: null, open: 0, pinned: true, pinRank: 'd' }];
  render(<WorkspacePanel open onClose={() => {}} unread={{}} />);
  await waitFor(() => expect(screen.getByText('Gala new')).toBeTruthy());

  expect(screen.getByText('Studio new')).toBeTruthy();
  expect(held.dragOpts.lanes[0].ids).toEqual(['7:4', '8:3', '8:-1', '7:-1']);
  await act(() => held.dragOpts.onDrop({ id: '8:-1', from: 'pins', to: 'pins', ids: ['8:-1', '7:4', '8:3', '7:-1'], up: true }));
  // The lane is Gala's (the first sent pin); Studio's unsent pin is not Gala's to name.
  expect(reorderPins).toHaveBeenLastCalledWith(held.db, 7, [4, 3, -1]);
  held.boards.workspaces.forEach((one, at) => { one.boards = kept[at]; });
});

it('R1: Move up and Move down send the swapped order; the ends offer one direction', async () => {
  render(<WorkspacePanel open onClose={() => {}} unread={{}} />);
  await waitFor(() => expect(screen.getByTestId('workspace-pin-4')).toBeTruthy());

  // Order on All: Gala pinned (4), Studio pinned (3).
  expect(held.holds['workspace-pin-4'].groups[0].items.map((one: any) => one.key)).toEqual(['down']);
  expect(held.holds['workspace-pin-3'].groups[0].items.map((one: any) => one.key)).toEqual(['up']);
  expect(held.holds['workspace-pin-3'].drag.draggable).toBe(true);

  await act(async () => held.holds['workspace-pin-3'].groups[0].items[0].onPress());

  expect(reorderPins).toHaveBeenLastCalledWith(held.db, 8, [3, 4]);
});

it('R1: one pin has no drag and no moves', async () => {
  await act(() => chooseLens(held.db, 8));
  render(<WorkspacePanel open onClose={() => {}} unread={{}} />);
  await waitFor(() => expect(screen.getByTestId('workspace-pin-3')).toBeTruthy());

  expect(held.dragOpts.enabled).toBe(false);
  expect(held.holds['workspace-pin-3'].groups).toEqual([]);
  expect(held.holds['workspace-pin-3'].drag).toBeUndefined();
});

it('R1: an unsent pin of another workspace keeps its slot, out of the order sent', async () => {
  const gala = held.boards.workspaces[1].boards;

  gala.push({ tenantId: 7, spaceId: -5, name: 'Unsent', color: null, emoji: null, open: 0, pinned: true, pinRank: 'c' });
  render(<WorkspacePanel open onClose={() => {}} unread={{}} />);
  await waitFor(() => expect(screen.getByTestId('workspace-pin--5')).toBeTruthy());

  // Studio (8) leads, so the unsent Gala pin (7, negative) is left out.
  await act(() => held.dragOpts.onDrop({ id: '8:3', from: 'pins', to: 'pins', ids: ['8:3', '7:4', '7:-5'], up: true }));

  expect(reorderPins).toHaveBeenLastCalledWith(held.db, 8, [3, 4]);
  gala.pop();
});

it('R1: a plain press still opens the space with the drag armed', async () => {
  const onOpenBoard = vi.fn();

  render(<WorkspacePanel open onClose={() => {}} unread={{}} onOpenBoard={onOpenBoard} />);
  await waitFor(() => expect(screen.getByTestId('workspace-pin-3')).toBeTruthy());
  fireEvent.click(screen.getByTestId('workspace-pin-3'));

  expect(onOpenBoard).toHaveBeenCalledWith({ tenantId: 8, spaceId: 3 });
});
