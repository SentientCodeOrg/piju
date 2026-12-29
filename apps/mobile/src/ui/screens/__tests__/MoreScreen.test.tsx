// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('react-native', () => vi.importActual('react-native-web'));
vi.mock('../../theme', () => ({
  colour: { paper: '#fff', surface: '#fff', surface2: '#eee', line: '#ddd', faint: '#888', goldInk: '#a60', brickInk: '#a00' },
  space: { md: 8, lg: 16, xl: 24 },
  text: { card: {}, small: {} },
  themed: (factory: () => unknown) => factory(),
}));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { rail: 24, inline: 16 } }));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../../parts', () => ({
  Button: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button>,
  AppBar: ({ title }: { title: string }) => <h1>{title}</h1>,
  SectionHeading: ({ label }: { label: string }) => <h2>{label}</h2>,
}));
const openHref = vi.fn();
vi.mock('../../openHref', () => ({ openHref: (...a: unknown[]) => openHref(...a) }));
vi.mock('../../platform', () => ({ AUTH_BASE_URL: 'https://piju.test' }));
vi.mock('@piju/core/wire/profile', () => ({ profile: vi.fn(async () => null) }));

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
      // ⚠️ RE-READ ON `revision`, like the real hook — or a test of the row
      // following the app would pass on the first read alone.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentApp.revision]);

    return value;
  },
}));

vi.mock('@piju/core/view/sync', () => ({ syncScreen: vi.fn(async () => currentView) }));

import { MoreScreen } from '../MoreScreen';
import { surfaceLabels } from '@piju/ui/surface-labels';

const en = surfaceLabels('en').sync;

afterEach(() => { cleanup(); vi.clearAllMocks(); currentApp = {}; currentView = null; });

function baseApp(extra: Record<string, unknown> = {}) {
  return {
    today: '2026-09-22',
    locale: 'en',
    revision: 0,
    syncing: false,
    trouble: null,
    offline: false,
    syncedAt: null,
    transport: null,
    unpair: vi.fn(),
    ...extra,
  };
}

function baseView(extra: Record<string, unknown> = {}) {
  return { news: [], waiting: [], workspaces: [], lost: [], ...extra };
}

const noop = () => {};

it('shows the last sync time, in the reader\'s locale, when healthy and is not pressable', async () => {
  const at = new Date('2026-09-22T20:07:00').getTime();
  currentApp = baseApp({ locale: 'it', syncedAt: at });
  currentView = baseView();

  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  const line = surfaceLabels('it').sync.allSynced('20:07');
  expect(await screen.findByText(line)).toBeTruthy();
  expect(screen.queryByRole('button', { name: line })).toBeNull();
});

it('has a guide row that opens the public page', async () => {
  currentApp = baseApp({ serverUrl: 'https://web.piju.test' });
  currentView = baseView();

  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  fireEvent.click(await screen.findByTestId('more-open-guide'));
  expect(openHref).toHaveBeenCalledWith('https://piju.test/guide/', 'https://web.piju.test');
});

it('shows Syncing… while a sync is in flight', async () => {
  currentApp = baseApp({ syncing: true, syncedAt: Date.now() });
  currentView = baseView();

  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  expect(await screen.findByText(en.syncing)).toBeTruthy();
});

// ⚠️ NOT "Syncing…" FOREVER. Held writes with nothing in flight, and a phone
// that has never synced, used to read as a spinner with no way to Sync now.
it('says how many changes are waiting when nothing is in flight, and opens Sync', async () => {
  const onOpenSync = vi.fn();
  currentApp = baseApp({ syncedAt: Date.now() });
  currentView = baseView({ waiting: [{ seq: 1 }, { seq: 2 }] });

  render(<MoreScreen onOpenSync={onOpenSync} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  fireEvent.click(await screen.findByRole('button', { name: en.waiting(2) }));
  expect(onOpenSync).toHaveBeenCalled();
});

it('says it has not synced yet, rather than Syncing…, when nothing is running', async () => {
  currentApp = baseApp();
  currentView = baseView();

  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  expect(await screen.findByRole('button', { name: en.notYet })).toBeTruthy();
  expect(screen.queryByText(en.syncing)).toBeNull();
});

it('never says All synced over writes that could not be sent, and opens Sync — the screen that lists them now', async () => {
  const onOpenSync = vi.fn();
  currentApp = baseApp({ syncedAt: Date.now() });
  currentView = baseView({ lost: [{ id: 1 }] });

  render(<MoreScreen onOpenSync={onOpenSync} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  fireEvent.click(await screen.findByRole('button', { name: en.lost }));
  expect(onOpenSync).toHaveBeenCalled();
});

it('follows the app from Syncing… to All synced', async () => {
  currentApp = baseApp({ syncing: true });
  currentView = baseView({ waiting: [{ seq: 1 }] });
  const view = render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);
  expect(await screen.findByText(en.syncing)).toBeTruthy();

  const at = new Date('2026-09-22T20:07:00').getTime();
  currentApp = baseApp({ syncing: false, syncedAt: at, revision: 1 });
  currentView = baseView();
  await act(async () => view.rerender(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />));

  // D9: the clock, never `Intl`'s own locale-guessed hour12 — `20:07` at the
  // default `clockFormat` (unset here, same as an older/offline reader).
  expect(await screen.findByText(en.allSynced('20:07'))).toBeTruthy();
  expect(screen.queryByText(en.syncing)).toBeNull();
});

it('shows the last sync time as 8:07 PM for a 12h-clock reader', async () => {
  const at = new Date('2026-09-22T20:07:00').getTime();
  currentApp = baseApp({ syncedAt: at, clockFormat: '12h' });
  currentView = baseView();

  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  expect(await screen.findByText(en.allSynced('8:07 PM'))).toBeTruthy();
});

it('shows the trouble message and opens Sync on press', async () => {
  const onOpenSync = vi.fn();
  currentApp = baseApp({ trouble: 'Something went wrong syncing. Nothing was lost, and it will try again on its own.' });
  currentView = baseView();

  render(<MoreScreen onOpenSync={onOpenSync} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  const row = await screen.findByRole('button', {
    name: 'Something went wrong syncing. Nothing was lost, and it will try again on its own.',
  });
  fireEvent.click(row);
  expect(onOpenSync).toHaveBeenCalled();
});

it('opens Sync on press when a conflict needs the reader', async () => {
  const onOpenSync = vi.fn();
  currentApp = baseApp();
  currentView = baseView({ news: [{ id: 1 }] });

  render(<MoreScreen onOpenSync={onOpenSync} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  const row = await screen.findByRole('button', { name: 'Something needs you' });
  fireEvent.click(row);
  expect(onOpenSync).toHaveBeenCalled();
});

it('gives Focus its own Settings section, between Account and the device rows (owner)', async () => {
  currentApp = baseApp();
  currentView = baseView();

  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  const headings = (await screen.findAllByRole('heading', { level: 2 })).map((one) => one.textContent);

  expect(headings).toEqual(['Account', 'Settings']);
  expect(screen.getByTestId('more-open-focus').textContent).toContain('Focus');
});

it('opens Google Calendar from its own Account-section row', async () => {
  const onOpenGoogleCalendar = vi.fn();
  currentApp = baseApp();
  currentView = baseView();

  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={onOpenGoogleCalendar} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  const row = await screen.findByTestId('more-open-google-calendar');

  expect(row.textContent).toContain(surfaceLabels('en').google.title);
  fireEvent.click(row);
  expect(onOpenGoogleCalendar).toHaveBeenCalled();
});

it('opens the phone calendars from the row under Google Calendar', async () => {
  const onOpenPhoneCalendars = vi.fn();
  currentApp = baseApp();
  currentView = baseView();

  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={onOpenPhoneCalendars} onOpenFocus={noop} />);

  const row = await screen.findByTestId('more-open-phone-calendars');

  expect(row.textContent).toContain(surfaceLabels('en').phoneCalendars.title);
  expect(screen.getByTestId('more-open-google-calendar').compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(row);
  expect(onOpenPhoneCalendars).toHaveBeenCalled();
});

it('is offline and only tappable when there are held writes', async () => {
  currentApp = baseApp({ offline: true });
  currentView = baseView();

  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  expect(await screen.findByText(en.offline)).toBeTruthy();
  expect(screen.queryByRole('button', { name: en.offline })).toBeNull();
});

it('has no plan rows: Close the day and the week bookends live in Plan my day\'s ⋯', async () => {
  currentApp = baseApp();
  currentView = baseView();

  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  await screen.findByTestId('more-open-focus');
  expect(document.querySelector('[data-testid^="more-open-plan"]')).toBeNull();
});

it('no longer offers the bin here — it moved to My tasks\' own `⋯` (MyTasksScreen)', () => {
  currentApp = baseApp();
  currentView = baseView();
  render(<MoreScreen onOpenSync={noop} onOpenProfile={noop} onOpenAppearance={noop} onOpenGoogleCalendar={noop} onOpenPhoneCalendars={noop} onOpenFocus={noop} />);

  expect(screen.queryByTestId('more-open-bin')).toBeNull();
});
