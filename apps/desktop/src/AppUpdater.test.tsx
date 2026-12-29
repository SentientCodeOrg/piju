import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { setMenuUpdateVersion } from './platform/menuLabels';
import { App, resetReleaseForTests, type SignedInSession } from './App';
import { beforeQuit } from './platform/quit';
import './__tests__/wholeScreen';

const { invoked, pushed, feed } = vi.hoisted(() => ({ invoked: [] as { command: string; args: any }[], pushed: [] as { to: string; event: string; payload: any }[],
  feed: { answer: null as { version: string; notes: string | null; urgent?: boolean } | null } }));
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args?: unknown) => {
    invoked.push({ command, args });
    if (command === 'release_peek') return feed.answer;
    return { version: '1.0.0', deviceName: 'PiJu Desktop', localDataBytes: 0, enabled: true };
  },
}));

// The native menu carries no state of its own: this stands in for the
// `menu://...` events `src-tauri/src/lib.rs`'s `menu_event_channel` emits.
const { handlers } = vi.hoisted(() => ({ handlers: new Map<string, Set<(event: { payload?: unknown }) => void>>() }));
vi.mock('@tauri-apps/api/event', () => ({
  // A sign-out closes the quick window (`quickRelay.ts`).
  emitTo: async (to: string, event: string, payload: unknown) => { pushed.push({ to, event, payload }); },
  listen: async (name: string, callback: (event: { payload?: unknown }) => void) => {
    const set = handlers.get(name) ?? new Set<(event: { payload?: unknown }) => void>();
    set.add(callback);
    handlers.set(name, set);
    return () => { set.delete(callback); };
  },
}));
function emitMenu(name: 'about' | 'check-updates' | 'export-diagnostics') {
  handlers.get(`menu://${name}`)?.forEach(callback => callback({}));
}
const heard = (name: string, payload?: unknown) => handlers.get(name)?.forEach(callback => callback({ payload }));
const commands = () => invoked.map(one => one.command);
const replies = () => pushed.filter(one => one.event === 'about:hold-reply');
const signedOut = { kind: 'signed-out' as const, beginBrowserSignIn: async () => undefined, listen: async () => () => undefined };

afterEach(() => { invoked.length = 0; pushed.length = 0; feed.answer = null; cleanup(); vi.restoreAllMocks(); handlers.clear(); resetReleaseForTests(); setMenuUpdateVersion(null); });

it('opens the About window for "About PiJu…" without starting a check, and "Check for Updates…" asks it to check', async () => {
  render(<App session={signedOut} />);
  await waitFor(() => expect(handlers.has('menu://about')).toBe(true));
  emitMenu('about');
  await waitFor(() => expect(invoked.find(one => one.command === 'about_open')?.args).toEqual({ check: false, update: false }));
  emitMenu('check-updates');
  await waitFor(() => expect(invoked.filter(one => one.command === 'about_open').at(-1)?.args).toEqual({ check: true, update: false }));
  expect(commands().filter(command => command.startsWith('release_') && command !== 'release_metadata')).toEqual([]);
  expect(pushed).toEqual([]);
  expect(screen.queryByRole('dialog')).toBeNull();
});

const signedInWith = (patch: object) => ({
  ...signedOut, kind: 'signed-in' as const, db: undefined as never, isMigrating: () => false,
  coordinator: { state: { kind: 'idle', mutationsLocked: false }, lastSuccessfulSync: null, subscribe: () => () => undefined, start: async () => undefined, stop: () => undefined,
    refresh: async () => undefined, signOut: async () => undefined, installUpdate: async (work: () => Promise<boolean>) => work(), ...patch },
}) as unknown as SignedInSession;

const signInButton = () => screen.getByRole('button', { name: 'Sign in in your browser' }) as HTMLButtonElement;

it('grants a signed-out window its hold, and keeps the sign-in inert until the window reports', async () => {
  render(<App session={signedOut} />);
  await waitFor(() => expect(handlers.has('about:hold')).toBe(true));
  expect(signInButton().disabled).toBe(false);
  heard('about:hold', { token: 'a' });
  await waitFor(() => expect(replies().at(-1)).toEqual({ to: 'about', event: 'about:hold-reply', payload: { ok: true, token: 'a' } }));
  await waitFor(() => expect(signInButton().disabled).toBe(true));
  heard('about:hold', { token: 'b' });
  await waitFor(() => expect(replies().at(-1)?.payload).toEqual({ ok: false, token: 'b' }));
  heard('about:installed', { installed: false, token: 'a' });
  await waitFor(() => expect(signInButton().disabled).toBe(false));
});

it('an install report with no hold to lift changes nothing: an installed update keeps the sign-in inert', async () => {
  render(<App session={signedOut} />);
  await waitFor(() => expect(handlers.has('about:hold')).toBe(true));
  heard('about:hold', { token: 'a' });
  heard('about:installed', { installed: true, token: 'a' });
  await waitFor(() => expect(signInButton().disabled).toBe(true));
  // Rust's report for the window closing afterwards, token-less.
  heard('about:installed', { installed: false, token: null });
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(signInButton().disabled).toBe(true);
});

it('holds sync for the window\'s install until it reports, and refuses a second hold meanwhile', async () => {
  let held: boolean | undefined;
  const installUpdate = vi.fn(async (work: () => Promise<boolean>) => { held = await work(); return held; });
  render(<App session={signedInWith({ installUpdate })} />);
  await waitFor(() => expect(handlers.has('about:hold')).toBe(true));
  heard('about:hold', { token: 'a' });
  await waitFor(() => expect(replies().at(-1)?.payload).toEqual({ ok: true, token: 'a' }));
  heard('about:hold', { token: 'b' });
  await waitFor(() => expect(replies().at(-1)?.payload).toEqual({ ok: false, token: 'b' }));
  expect(installUpdate).toHaveBeenCalledOnce();
  // Another request's report lifts nothing.
  heard('about:installed', { installed: false, token: 'b' });
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(held).toBeUndefined();
  heard('about:installed', { installed: true, token: 'a' });
  await waitFor(() => expect(held).toBe(true));
});

it('keeps the hold across a remount, so the report still lifts it', async () => {
  let held: boolean | undefined;
  const installUpdate = vi.fn(async (work: () => Promise<boolean>) => { held = await work(); return held; });
  const { unmount } = render(<App session={signedInWith({ installUpdate })} />);
  await waitFor(() => expect(handlers.get('about:hold')?.size).toBeGreaterThan(0));
  heard('about:hold', { token: 'a' });
  await waitFor(() => expect(replies().at(-1)?.payload).toEqual({ ok: true, token: 'a' }));
  unmount();
  render(<App session={signedInWith({ installUpdate })} />);
  await waitFor(() => expect(handlers.get('about:installed')?.size).toBeGreaterThan(0));
  heard('about:hold', { token: 'b' });
  await waitFor(() => expect(replies().at(-1)?.payload).toEqual({ ok: false, token: 'b' }));
  heard('about:installed', { installed: false, token: 'a' });
  await waitFor(() => expect(held).toBe(false));
});

it('refuses the hold while the session migrates or syncs, and releases it when the install did not happen', async () => {
  const installUpdate = vi.fn(async (work: () => Promise<boolean>) => work());
  const { unmount } = render(<App session={signedInWith({ installUpdate })} />);
  await waitFor(() => expect(handlers.has('about:hold')).toBe(true));
  heard('about:hold', { token: 'a' });
  await waitFor(() => expect(replies()).toHaveLength(1));
  heard('about:installed', { installed: false, token: 'a' });
  heard('about:hold', { token: 'b' });
  await waitFor(() => expect(replies().map(one => (one.payload as { ok: boolean }).ok)).toEqual([true, true]));
  heard('about:installed', { installed: false, token: 'b' });
  unmount();
  const migrating = { ...signedInWith({ installUpdate }), isMigrating: () => true };
  const syncing = signedInWith({ installUpdate, state: { kind: 'syncing', mutationsLocked: false } });
  for (const session of [migrating, syncing]) {
    pushed.length = 0;
    const { unmount: drop } = render(<App session={session} />);
    await waitFor(() => expect(handlers.get('about:hold')?.size).toBeGreaterThan(0));
    heard('about:hold', { token: 'c' });
    await waitFor(() => expect(replies().at(-1)?.payload).toEqual({ ok: false, token: 'c' }));
    drop();
  }
  expect(installUpdate).toHaveBeenCalledTimes(2);
});

it('runs "Export Diagnostics…" directly, with no window', async () => {
  render(<App session={signedOut} />);
  await waitFor(() => expect(handlers.has('menu://export-diagnostics')).toBe(true));
  await waitFor(() => expect(commands()).toContain('release_metadata'));
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await waitFor(() => { emitMenu('export-diagnostics'); expect(click).toHaveBeenCalled(); });
  expect(commands()).not.toContain('about_open');
});

it('the corner notice\'s "View update" opens the About window, checking', async () => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    feed.answer = { version: '9.9.9', notes: null };
    render(<App session={signedOut} />);
    await waitFor(() => expect(handlers.has('menu://about')).toBe(true));
    await vi.advanceTimersByTimeAsync(60_000);
    fireEvent.click(await screen.findByRole('button', { name: 'View update' }));
    await waitFor(() => expect(invoked.find(one => one.command === 'about_open')?.args).toEqual({ check: true, update: true }));
  } finally { vi.useRealTimers(); }
});

it('checks quietly a minute after launch — peeking, never touching the About window\'s candidate — and offers the found version in a corner notice', async () => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    feed.answer = { version: '9.9.9', notes: null };
    const updaterCommands = () => commands().filter(command => command.startsWith('release_') && command !== 'release_metadata');
    const settled = async (renders: number) => {
      await waitFor(() => expect(commands().filter(command => command === 'release_metadata')).toHaveLength(renders));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    };
    const { unmount } = render(<App session={signedOut} />);
    await settled(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(updaterCommands()).toEqual([]);
    // A remount does not restart the minute.
    unmount();
    render(<App session={signedOut} />);
    await settled(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(updaterCommands()).toEqual(['release_peek']);
    expect(await screen.findByText('PiJu 9.9.9 is available.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  } finally { vi.useRealTimers(); }
});

it('a found version relabels the menu "Update to PiJu X…", and the menu item then opens the window in update mode', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    feed.answer = { version: '9.9.9', notes: null };
    render(<App session={signedOut} />);
    await waitFor(() => expect(handlers.has('menu://check-updates')).toBe(true));
    await vi.advanceTimersByTimeAsync(60_000);
    await waitFor(() => expect(invoked.filter(one => one.command === 'set_menu_labels').at(-1)?.args.labels['piju-check-updates']).toBe('Update to PiJu 9.9.9…'));
    emitMenu('check-updates');
    await waitFor(() => expect(invoked.filter(one => one.command === 'about_open').at(-1)?.args).toEqual({ check: true, update: true }));
  } finally { vi.useRealTimers(); }
});

it('the menu label reverts when the window installs, and when the window\'s own check finds nothing', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    feed.answer = { version: '9.9.9', notes: null };
    render(<App session={signedOut} />);
    await waitFor(() => expect(handlers.has('about:hold')).toBe(true));
    await vi.advanceTimersByTimeAsync(60_000);
    const label = () => invoked.filter(one => one.command === 'set_menu_labels').at(-1)?.args.labels['piju-check-updates'];
    await waitFor(() => expect(label()).toBe('Update to PiJu 9.9.9…'));
    heard('about:checked', { version: null });
    await waitFor(() => expect(label()).toBe('Check for Updates…'));
    heard('about:checked', { version: '10.0.0' });
    await waitFor(() => expect(label()).toBe('Update to PiJu 10.0.0…'));
    heard('about:hold', { token: 'a' });
    await waitFor(() => expect(replies().at(-1)?.payload).toEqual({ ok: true, token: 'a' }));
    heard('about:installed', { installed: true, token: 'a' });
    await waitFor(() => expect(label()).toBe('Check for Updates…'));
  } finally { vi.useRealTimers(); }
});

it('answers about:restart once everything a quit saves is saved', async () => {
  render(<App session={signedOut} />);
  await waitFor(() => expect(handlers.has('about:restart')).toBe(true));
  let saved!: () => void;
  const off = beforeQuit(() => new Promise<void>(resolve => { saved = resolve; }));
  const replied = () => pushed.some(one => one.event === 'about:restart-reply');
  heard('about:restart', { token: 't' });
  await waitFor(() => expect(saved).toBeTypeOf('function'));
  expect(replied()).toBe(false);
  saved();
  await waitFor(() => expect(pushed.at(-1)).toEqual({ to: 'about', event: 'about:restart-reply', payload: { token: 't' } }));
  off();
});

it('an urgent feed answer draws a notice with no Close, and the About window\'s report raises or drops the urgency', async () => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    feed.answer = { version: '9.9.9', notes: null, urgent: true };
    render(<App session={signedOut} />);
    await waitFor(() => expect(handlers.has('about:checked')).toBe(true));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await screen.findByText('PiJu 9.9.9 fixes a security issue or a serious bug. Please update now.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    act(() => heard('about:checked', { version: '9.9.9', urgent: false }));
    expect(await screen.findByText('PiJu 9.9.9 is available.')).toBeTruthy();
    act(() => heard('about:checked', { version: '9.9.9', urgent: true }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  } finally { vi.useRealTimers(); }
});
