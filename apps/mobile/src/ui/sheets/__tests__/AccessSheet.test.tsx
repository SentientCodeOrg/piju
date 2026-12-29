// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({
  props: null as null | { tenantId: number; taskId: number; canEdit: boolean; onAddToSpace: () => void; onClose: () => void; following?: Record<string, unknown> },
  transport: {} as unknown,
  offline: false,
  access: vi.fn(async (_transport: unknown, _tenantId: number, _taskId: number) => ({
    spaces: [] as Array<{ id: number; name: string; color?: string | null; is_home: boolean; readers?: number[] }>,
    people: {} as Record<string, { id: number; name: string; initials: string; avatar: string | null }>,
  })),
  share: vi.fn(async (..._args: unknown[]) => {}),
  alert: vi.fn(),
}));

vi.mock('react-native', async () => ({
  ...(await vi.importActual<object>('react-native-web')),
  ...await import('@piju/ui'),
  Alert: { alert: (...args: unknown[]) => held.alert(...args) },
  Share: { share: (...args: unknown[]) => held.share(...args) },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }) }));
vi.mock('../../icons', () => ({
  Glyph: () => null,
  ICON: { inline: 16, rail: 24, tiny: 12 },
}));
vi.mock('../../theme', () => ({ colour: {}, space: {}, text: { small: {}, body: {} }, themed: (factory: () => unknown) => factory() }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../state', () => ({
  useApp: () => ({
    db: {}, locale: 'en', transport: held.transport, offline: held.offline, pairing: { baseUrl: 'https://piju.test', token: 't' },
    serverUrl: 'https://piju.test',
  }),
}));
vi.mock('../host', () => ({
  // The real `settle` runs `then` and pops the route; a test has no route to
  // pop, so only the `then` half matters here.
  useSheetRoute: () => ({ props: held.props, settle: (then?: () => void) => then?.(), hold: vi.fn() }),
}));
vi.mock('@piju/core/wire/online', () => ({ access: (transport: unknown, tenantId: number, taskId: number) => held.access(transport, tenantId, taskId) }));

import { AccessSheetRoute } from '../AccessSheet';

afterEach(cleanup);

beforeEach(() => {
  held.props = { tenantId: 7, taskId: 12, canEdit: true, onAddToSpace: vi.fn(), onClose: vi.fn() };
  held.transport = {};
  held.offline = false;
  held.access.mockReset();
  held.access.mockResolvedValue({ spaces: [], people: {} });
  held.share.mockReset();
  held.alert.mockReset();
});

it('lists spaces with their reader counts, and expands one to its readers', async () => {
  held.access.mockResolvedValue({
    spaces: [{ id: 1, name: 'Fundraising', color: '#ff0000', is_home: true, readers: [9] }],
    people: { 9: { id: 9, name: 'Ada Lovelace', initials: 'AL', avatar: null } },
  });

  await act(async () => { render(<AccessSheetRoute />); });

  expect(held.access).toHaveBeenCalledExactlyOnceWith(held.transport, 7, 12);
  expect(screen.getByTestId('task-access-sheet-space-1')).toBeTruthy();
  expect(screen.getByTestId('task-access-sheet-space-1-home')).toBeTruthy();
  expect(screen.queryByTestId('task-access-sheet-space-1-readers')).toBeNull();

  fireEvent.click(screen.getByTestId('task-access-sheet-space-1-head'));

  expect(screen.getByTestId('task-access-sheet-space-1-reader-9').textContent).toContain('Ada Lovelace');
});

// The join lives here: a reader id the `people` map does not name is dropped, never drawn blank.
it('drops a reader id the people map does not name, and keeps the pill at the full count', async () => {
  held.access.mockResolvedValue({
    spaces: [{ id: 1, name: 'Fundraising', is_home: false, readers: [9, 10] }],
    people: { 9: { id: 9, name: 'Ada Lovelace', initials: 'AL', avatar: null } },
  });

  await act(async () => { render(<AccessSheetRoute />); });
  fireEvent.click(screen.getByTestId('task-access-sheet-space-1-head'));

  expect(screen.getByTestId('task-access-sheet-space-1-readers').children.length).toBe(1);
  expect(screen.getByTestId('task-access-sheet-space-1').textContent).toContain('2');
});

it('shows the failed state when the task has no transport (offline)', async () => {
  held.transport = null;

  await act(async () => { render(<AccessSheetRoute />); });

  expect(screen.getByTestId('task-access-sheet-failed')).toBeTruthy();
  expect(held.access).not.toHaveBeenCalled();
});

it('shows the failed state when the server refuses the read', async () => {
  held.access.mockRejectedValue(new Error('nope'));

  await act(async () => { render(<AccessSheetRoute />); });

  expect(screen.getByTestId('task-access-sheet-failed')).toBeTruthy();
});

// Finding 3: a task that has never reached the server has nothing to ask about.
it('an offline-created task (negative id) fails at once, with no fetch', async () => {
  held.props = { tenantId: 7, taskId: -5, canEdit: true, onAddToSpace: vi.fn(), onClose: vi.fn() };

  await act(async () => { render(<AccessSheetRoute />); });

  expect(screen.getByTestId('task-access-sheet-failed')).toBeTruthy();
  expect(held.access).not.toHaveBeenCalled();
});

// Finding 3: Copy link on a local id has nothing to share yet.
it('copy link on a negative id shows the wait-for-sync notice instead of sharing', async () => {
  held.props = { tenantId: 7, taskId: -5, canEdit: true, onAddToSpace: vi.fn(), onClose: vi.fn() };

  await act(async () => { render(<AccessSheetRoute />); });
  fireEvent.click(screen.getByTestId('task-access-sheet-copy'));

  expect(held.share).not.toHaveBeenCalled();
  expect(held.alert).toHaveBeenCalledOnce();
});

// Finding 4: offline fails without a fetch, and coming back online re-fetches.
it('offline fails without fetching, and flipping online re-fetches', async () => {
  held.offline = true;

  let view: ReturnType<typeof render>;

  await act(async () => { view = render(<AccessSheetRoute />); });

  expect(screen.getByTestId('task-access-sheet-failed')).toBeTruthy();
  expect(held.access).not.toHaveBeenCalled();

  held.offline = false;
  await act(async () => { view.rerender(<AccessSheetRoute />); });

  expect(held.access).toHaveBeenCalledExactlyOnceWith(held.transport, 7, 12);
});

it('copy link shares the task\'s open URL', async () => {
  await act(async () => { render(<AccessSheetRoute />); });

  fireEvent.click(screen.getByTestId('task-access-sheet-copy'));

  expect(held.share).toHaveBeenCalledExactlyOnceWith({ message: 'https://piju.test/items/12/open' });
});

it('add to space is hidden for a viewer (canEdit: false)', async () => {
  held.props = { tenantId: 7, taskId: 12, canEdit: false, onAddToSpace: vi.fn(), onClose: vi.fn() };

  await act(async () => { render(<AccessSheetRoute />); });

  expect(screen.queryByTestId('task-access-sheet-add')).toBeNull();
});

// Finding 2: the sheet hands off to the opener's own "spaces" step, rather
// than driving its own simplified add flow.
it('add to space settles the sheet and calls onAddToSpace', async () => {
  await act(async () => { render(<AccessSheetRoute />); });
  await act(async () => { fireEvent.click(screen.getByTestId('task-access-sheet-add')); });

  expect(held.props?.onAddToSpace).toHaveBeenCalledOnce();
});

// The Following control's panel: the switch, the followers and the access list in ONE sheet.
it('leads with the follow switch and the followers when the drawer asks for them, above the access list', async () => {
  const onToggle = vi.fn(), onRemove = vi.fn(), onAdd = vi.fn();
  held.props = { ...held.props!, following: { on: true, onToggle, people: [{ id: 9, name: 'Bo', initials: 'BO' }], photos: { 9: 'file:///cache/9' }, onRemove, onAdd } };

  await act(async () => { render(<AccessSheetRoute />); });

  expect(screen.getByTestId('task-following-switch').getAttribute('aria-checked')).toBe('true');
  fireEvent.click(screen.getByTestId('task-following-switch'));
  expect(onToggle).toHaveBeenCalledExactlyOnceWith(false);

  expect(screen.getByTestId('task-following-person-9').textContent).toContain('Bo');
  expect(screen.getByTestId('task-following-person-9').querySelector('img')?.getAttribute('src')).toBe('file:///cache/9');
  fireEvent.click(screen.getByTestId('task-following-person-9-remove'));
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(9);

  fireEvent.click(screen.getByTestId('task-following-add'));
  expect(onAdd).toHaveBeenCalledOnce();

  // The access content is the same panel, in the same sheet, with its Add to space.
  expect(screen.getByTestId('task-access-sheet')).toBeTruthy();
  expect(held.access).toHaveBeenCalledOnce();
});

it('hides the switch on a personal-only task and draws no panel without a following prop', async () => {
  held.props = { ...held.props!, following: { on: null, onToggle: vi.fn(), people: [], photos: {} } };
  await act(async () => { render(<AccessSheetRoute />); });
  expect(screen.queryByTestId('task-following-switch')).toBeNull();
  cleanup();

  held.props = { ...held.props!, following: undefined };
  await act(async () => { render(<AccessSheetRoute />); });
  expect(screen.queryByTestId('task-following-panel')).toBeNull();
});
