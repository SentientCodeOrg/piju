// @vitest-environment jsdom
/**
 * `useDeviceEvents` over a fake adapter and a real store: every row of the
 * state table (L15), one read per window (L11), and the re-read triggers (L13).
 */
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  access: { status: 'granted', canAskAgain: true } as { status: 'granted' | 'denied' | 'undetermined'; canAskAgain: boolean },
  afterAsk: null as null | { status: 'granted' | 'denied' | 'undetermined'; canAskAgain: boolean },
  calls: [] as string[],
  events: [] as unknown[],
  appState: null as null | ((state: string) => void),
  app: null as any,
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: { addEventListener: (_type: string, listen: (state: string) => void) => { fake.appState = listen; return { remove: () => {} }; } },
}));
vi.mock('@react-navigation/native', async () => ({ NavigationContext: (await import('react')).createContext(undefined) }));
vi.mock('../theme', () => ({ colour: { lineStrong: '#999999' }, muteColour: (hex: string | null) => hex }));
vi.mock('../state', () => ({ useApp: () => fake.app }));
vi.mock('../deviceCalendar', () => ({
  status: vi.fn(async () => { fake.calls.push('status'); return fake.access; }),
  ask: vi.fn(async () => { fake.calls.push('ask'); if (fake.afterAsk) fake.access = fake.afterAsk; return fake.access; }),
  openSettings: vi.fn(async () => { fake.calls.push('settings'); }),
  calendars: vi.fn(async () => { fake.calls.push('calendars'); return [{ id: 'c1', title: 'Work', color: '#336699' }, { id: 'b', title: 'Birthdays', type: 'birthdays' }]; }),
  events: vi.fn(async (ids: string[], from: number, to: number) => { fake.calls.push(`events ${ids.join(',')} ${new Date(from).toISOString().slice(0, 10)}..${new Date(to).toISOString().slice(0, 10)}`); return fake.events; }),
  open: vi.fn(async () => { fake.calls.push('open'); }),
}));

import { NavigationContext } from '@react-navigation/native';
import { freshDb } from '@piju/core/store/node';
import * as device from '../deviceCalendar';
import { readDeviceCalendarsMark, writeDeviceCalendarsMark } from '../deviceCalendarMark';
import { useDeviceEvents } from '../useDeviceEvents';

const STANDUP = { id: 'e1', calendarId: 'c1', title: 'Standup', startDate: '2026-09-25T08:00:00.000Z', endDate: '2026-09-25T08:15:00.000Z' };

/** A navigator's screen, focused unless told otherwise, its listeners kept. */
function navigator() {
  const listeners: Record<string, () => void> = {};
  const focused = { now: true };
  const navigation = { isFocused: () => focused.now, addListener: (name: string, listen: () => void) => { listeners[name] = listen; return () => {}; } };
  const wrapper = ({ children }: { children: React.ReactNode }) => <NavigationContext.Provider value={navigation as never}>{children}</NavigationContext.Provider>;

  return { listeners, focused, wrapper };
}

async function settle(): Promise<void> {
  await act(async () => { for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });
}

async function withMark(on: boolean | undefined, over: Record<string, unknown> = {}): Promise<void> {
  fake.app = { db: await freshDb(), first: 1, locale: 'en', clock: { zone: 'UTC' } };
  if (on !== undefined || Object.keys(over).length > 0) await writeDeviceCalendarsMark(fake.app.db, { ...(on === undefined ? {} : { on }), home: true, hidden: [], shown: [], ...over });
}

beforeEach(() => {
  vi.clearAllMocks();
  fake.access = { status: 'granted', canAskAgain: true };
  fake.afterAsk = null;
  fake.calls = [];
  fake.events = [STANDUP];
  process.env.TZ = 'UTC';
});

it('offers, when never asked, and calls nothing', async () => {
  await withMark(undefined);
  const { result } = renderHook(() => useDeviceEvents('2026-09-25'));

  await settle();

  expect(result.current.state).toBe('offer');
  expect(fake.calls).toEqual([]);
});

it('[Show] asks the system when undetermined, then draws', async () => {
  await withMark(undefined);
  fake.access = { status: 'undetermined', canAskAgain: true };
  fake.afterAsk = { status: 'granted', canAskAgain: true };
  const { result } = renderHook(() => useDeviceEvents('2026-09-25'));

  await settle();
  act(() => result.current.turnOn());
  await settle();

  expect(fake.calls.slice(0, 2)).toEqual(['status', 'ask']);
  expect((await readDeviceCalendarsMark(fake.app.db)).on).toBe(true);
  expect(result.current.state).toBe('on');
  expect(result.current.chipsFor('2026-09-25').map((one) => one.chip.title)).toEqual(['Standup']);
});

it('[Show] asks nothing when already granted, and opens Settings when denied for good', async () => {
  await withMark(undefined);
  const granted = renderHook(() => useDeviceEvents('2026-09-25'));

  await settle();
  act(() => granted.result.current.turnOn());
  await settle();
  expect(fake.calls).not.toContain('ask');
  expect(granted.result.current.state).toBe('on');
  granted.unmount();

  await withMark(undefined);
  fake.access = { status: 'denied', canAskAgain: false };
  fake.calls = [];
  const denied = renderHook(() => useDeviceEvents('2026-09-25'));

  await settle();
  act(() => denied.result.current.turnOn());
  await settle();
  expect(fake.calls).toContain('settings');
  expect(fake.calls).not.toContain('ask');
  expect(denied.result.current.state).toBe('settings');
});

it('✕ turns it off for good: nothing drawn, no calendar call', async () => {
  await withMark(undefined);
  const { result } = renderHook(() => useDeviceEvents('2026-09-25'));

  await settle();
  act(() => result.current.dismiss());
  await settle();

  expect(result.current.state).toBe('off');
  expect((await readDeviceCalendarsMark(fake.app.db)).on).toBe(false);
  expect(fake.calls).toEqual([]);
});

it.each([
  [{ status: 'undetermined', canAskAgain: true }, 'ask'],
  [{ status: 'denied', canAskAgain: true }, 'ask'],
  [{ status: 'denied', canAskAgain: false }, 'settings'],
] as const)('on, with %o, says access is off (%s)', async (access, state) => {
  await withMark(true);
  fake.access = { ...access };
  const { result } = renderHook(() => useDeviceEvents('2026-09-25'));

  await settle();

  expect(result.current.state).toBe(state);
  expect(fake.calls).toEqual(['status']);
});

it('on and granted: reads the visible calendars (Birthdays start hidden) over the padded window', async () => {
  await withMark(true);
  const { result } = renderHook(() => useDeviceEvents('2026-09-25'));

  await settle();

  expect(result.current.state).toBe('on');
  // Monday 21 Sep's week, six weeks, four either side: 24 Aug .. 29 Nov (the end is exclusive: 30 Nov).
  expect(fake.calls).toEqual(['status', 'calendars', 'events c1 2026-08-24..2026-11-30']);
});

it('off makes no calendar call at all', async () => {
  await withMark(false);
  const { result } = renderHook(() => useDeviceEvents('2026-09-25'));

  await settle();

  expect(result.current.state).toBe('off');
  expect(fake.calls).toEqual([]);
});

it('on Home: nothing when never asked, or told to stay off Home', async () => {
  await withMark(undefined);
  const never = renderHook(() => useDeviceEvents('2026-09-25', true));

  await settle();
  expect(never.result.current.state).toBe('off');

  await withMark(true, { home: false });
  const away = renderHook(() => useDeviceEvents('2026-09-25', true));

  await settle();
  expect(away.result.current.state).toBe('off');
  expect(fake.calls).toEqual([]);
});

it('reads once per window: again only when the view leaves it', async () => {
  await withMark(true);
  const { rerender } = renderHook(({ anchor }) => useDeviceEvents(anchor), { initialProps: { anchor: '2026-09-25' } });

  await settle();
  rerender({ anchor: '2026-10-05' });
  await settle();
  expect(fake.calls.filter((call) => call.startsWith('events'))).toHaveLength(1);

  rerender({ anchor: '2026-12-25' });
  await settle();
  expect(fake.calls.filter((call) => call.startsWith('events'))).toHaveLength(2);
});

it('reads again on focus and when the app comes back', async () => {
  await withMark(true);
  const { listeners, wrapper, focused } = navigator();

  renderHook(() => useDeviceEvents('2026-09-25'), { wrapper });
  await settle();
  // The focus that follows the mount is the mount's own read.
  act(() => listeners.focus!());
  await settle();
  expect(fake.calls.filter((call) => call === 'status')).toHaveLength(1);

  act(() => { focused.now = false; listeners.blur!(); });
  // In the background of its navigator, the app coming back waits for the screen's own focus.
  act(() => fake.appState!('active'));
  await settle();
  expect(fake.calls.filter((call) => call === 'status')).toHaveLength(1);

  act(() => { focused.now = true; listeners.focus!(); });
  await settle();
  act(() => fake.appState!('active'));
  await settle();

  expect(fake.calls.filter((call) => call === 'status')).toHaveLength(3);
});

it('opens an event by its key', async () => {
  await withMark(true);
  const { result } = renderHook(() => useDeviceEvents('2026-09-25'));

  await settle();
  const [standup] = result.current.chipsFor('2026-09-25');

  result.current.open(standup!.key);
  expect(device.open).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1', startDate: '2026-09-25T08:00:00.000Z' }));
});

it('drops what settings turned off, on return to the view (a calendar, Home, the master switch)', async () => {
  await withMark(true);
  const nav = navigator();
  const homeNav = navigator();
  const agenda = renderHook(() => useDeviceEvents('2026-09-25'), { wrapper: nav.wrapper });
  const home = renderHook(() => useDeviceEvents('2026-09-25', true), { wrapper: homeNav.wrapper });
  const back = (one: ReturnType<typeof navigator>) => { one.listeners.blur!(); one.listeners.focus!(); };

  await settle();
  expect(agenda.result.current.chipsFor('2026-09-25')).toHaveLength(1);
  expect(home.result.current.chipsFor('2026-09-25')).toHaveLength(1);

  await writeDeviceCalendarsMark(fake.app.db, { on: true, home: false, hidden: ['c1'], shown: [] });
  act(() => { back(nav); back(homeNav); });
  await settle();
  expect(agenda.result.current.chipsFor('2026-09-25')).toHaveLength(0);
  expect(home.result.current.state).toBe('off');

  await writeDeviceCalendarsMark(fake.app.db, { on: false, home: true, hidden: [], shown: [] });
  act(() => back(nav));
  await settle();
  expect(agenda.result.current.state).toBe('off');
  expect(agenda.result.current.chipsFor('2026-09-25')).toHaveLength(0);
});

it('reads Home one day, unpadded', async () => {
  await withMark(true);
  renderHook(() => useDeviceEvents('2026-09-25', true));
  await settle();

  expect(fake.calls).toEqual(['status', 'calendars', 'events c1 2026-09-25..2026-09-26']);
});

it('says a read that threw as an error on the Agenda, and nothing on Home', async () => {
  await withMark(true);
  vi.mocked(device.calendars).mockRejectedValueOnce(new Error('EventKit said no'));
  const agenda = renderHook(() => useDeviceEvents('2026-09-25'));

  await settle();
  expect(agenda.result.current.state).toBe('error');

  vi.mocked(device.calendars).mockRejectedValueOnce(new Error('EventKit said no'));
  const home = renderHook(() => useDeviceEvents('2026-09-25', true));

  await settle();
  expect(home.result.current.state).toBe('off');
});
