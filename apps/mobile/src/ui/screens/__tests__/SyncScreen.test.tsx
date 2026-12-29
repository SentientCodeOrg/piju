// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({ leaveIt: vi.fn(async () => {}) }));

vi.mock('react-native', () => vi.importActual('react-native-web'));
vi.mock('../../theme', () => ({
  colour: { paper: '#fff', surface: '#fff', line: '#ddd', faint: '#888', goldInk: '#a60', brickInk: '#a00' },
  space: { sm: 4, md: 8, lg: 16, xl: 24 },
  text: { card: {}, small: {} },
  themed: (factory: () => unknown) => factory(),
}));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../../parts', () => ({
  AppBar: ({ note }: { note: string | null }) => <div>{note}</div>,
  SectionHeading: ({ label, count }: { label: string; count?: number }) => <h2>{label}{count !== undefined ? ` (${count})` : ''}</h2>,
  Button: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button>,
}));
vi.mock('@piju/core/actions/write', () => ({ leaveIt: held.leaveIt }));

let currentApp: Record<string, unknown> = {};
let currentView: unknown = null;

vi.mock('../../state', () => ({
  useApp: () => currentApp,
  useView: (read: (app: unknown) => Promise<unknown>) => {
    const [value, setValue] = React.useState<unknown>(null);

    React.useEffect(() => {
      let alive = true;

      void read(currentApp).then((answer) => {
        if (alive) setValue(answer);
      });

      return () => { alive = false; };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentApp.revision]);

    return value;
  },
}));
vi.mock('@piju/core/view/sync', async (actual) => ({ ...(await actual<typeof import('@piju/core/view/sync')>()), syncScreen: vi.fn(async () => currentView) }));

import { SyncScreen } from '../SyncScreen';
import { strings } from '../../strings';
import { syncLabels } from '@piju/ui/sync-labels';

const sync = syncLabels('en');

afterEach(() => { cleanup(); vi.clearAllMocks(); currentApp = {}; currentView = null; });

function baseApp(extra: Record<string, unknown> = {}) {
  return { db: {}, touch: vi.fn(), syncing: false, offline: false, trouble: null, syncedAt: null, syncNow: vi.fn(), ...extra };
}

function baseView(extra: Record<string, unknown> = {}) {
  return { news: [], waiting: [], workspaces: [], lost: [], ...extra };
}

it('says everything is saved, and drops the old verbose blurb, when nothing is waiting or refused', async () => {
  currentApp = baseApp();
  currentView = baseView();

  render(<SyncScreen />);

  expect(await screen.findByText(sync.nothingWaiting)).toBeTruthy();
  expect(screen.queryByText(/syncs on its own/)).toBeNull();
});

it('lists a refused change with its own phone wording, never the server’s, and no calm line', async () => {
  currentApp = baseApp();
  currentView = baseView({ lost: [{ id: 9, tenantId: 1, taskTitle: 'lettera', message: 'A change to lettera was refused: Reload the page and try the drag again.', reason: 'refused' }] });

  render(<SyncScreen />);

  expect(await screen.findByText('“lettera” didn’t save')).toBeTruthy();
  expect(screen.getByText(sync.lostRefused)).toBeTruthy();
  expect(screen.queryByText(/[Rr]eload the page/)).toBeNull();
  expect(screen.queryByText(sync.nothingWaiting)).toBeNull();
});

it('dismisses a refused change with Leave it', async () => {
  currentApp = baseApp();
  currentView = baseView({ lost: [{ id: 9, tenantId: 1, taskTitle: 'lettera', message: 'refused', reason: 'refused' }] });

  render(<SyncScreen />);

  fireEvent.click(await screen.findByText(strings.leaveIt));
  await waitFor(() => expect(held.leaveIt).toHaveBeenCalledWith({}, 9));
  expect(currentApp.touch).toHaveBeenCalled();
});

it('shows an error and leaves the row when leaveIt fails, instead of throwing', async () => {
  currentApp = baseApp();
  currentView = baseView({ lost: [{ id: 9, tenantId: 1, taskTitle: 'lettera', message: 'refused', reason: 'refused' }] });
  held.leaveIt.mockRejectedValueOnce(new Error('offline'));

  render(<SyncScreen />);

  fireEvent.click(await screen.findByText(strings.leaveIt));
  await waitFor(() => expect(held.leaveIt).toHaveBeenCalledWith({}, 9));

  expect(await screen.findByText('save_failed')).toBeTruthy();
  expect(currentApp.touch).not.toHaveBeenCalled();
});

it('gives each reason its own phone sentence, none of them the server’s', async () => {
  currentApp = baseApp();
  currentView = baseView({
    lost: [
      { id: 1, tenantId: 1, taskTitle: null, message: 'x', reason: 'unreachable' },
      { id: 2, tenantId: 1, taskTitle: null, message: 'x', reason: 'exhausted' },
      { id: 3, tenantId: 1, taskTitle: null, message: 'x', reason: 'orphaned' },
    ],
  });

  render(<SyncScreen />);

  expect(await screen.findByText(sync.lostUnreachable)).toBeTruthy();
  expect(screen.getByText(sync.lostExhausted)).toBeTruthy();
  expect(screen.getByText(sync.lostOrphaned)).toBeTruthy();
  expect(screen.getAllByText(sync.lostGenericHeadline)).toHaveLength(3);
});

it('names a refused preferences change, which has no task title to name', async () => {
  currentApp = baseApp();
  currentView = baseView({ lost: [{ id: 4, tenantId: 1, taskTitle: null, message: 'x', reason: 'refused', type: 'profile.preferences' }] });

  render(<SyncScreen />);

  expect(await screen.findByText(sync.preferencesLostHeadline)).toBeTruthy();
  expect(screen.queryByText(sync.lostGenericHeadline)).toBeNull();
});

it('shows the server\'s own reason, names a refused pin, and folds repeats under one Leave it', async () => {
  currentApp = baseApp();
  const pin = { tenantId: 1, taskTitle: 'Social', message: 'x', reason: 'refused', type: 'space.pin', serverMessage: 'The sidebar holds 12 spaces. Unpin one to add another.' };
  currentView = baseView({ lost: [{ id: 1, ...pin }, { id: 2, ...pin }] });

  render(<SyncScreen />);

  expect(await screen.findByText('“Social” wasn’t pinned ×2')).toBeTruthy();
  expect(screen.getAllByText(pin.serverMessage)).toHaveLength(1);
  fireEvent.click(screen.getByText(strings.leaveIt));
  await waitFor(() => expect(held.leaveIt).toHaveBeenCalledTimes(2));
  expect(screen.getByText(sync.leaveAll)).toBeTruthy();
});
