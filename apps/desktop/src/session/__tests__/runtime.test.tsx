import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshDb, nodeDriver } from '@piju/core/store/node';
import { rememberMe, rememberWorkspaces, applyPull } from '@piju/core/store/store';
import { entries, queuedProfilePreferences } from '@piju/core/store/queue';
import { saveProfilePreferences } from '@piju/core/actions/write';
import { railLayoutOf, rememberRailLayout } from '@piju/core/view/railLayout';
import { readdirSync, readFileSync } from 'node:fs';
import { recorded } from '@piju/core/wire/__tests__/fixtures';
import type { SyncPage } from '@piju/core/wire/types';
import { createTaskActions } from '../../actions/commands';
import { createDesktopRuntime } from '../runtime';
import { composeDesktopSession } from '../session';
import { browserHandoff } from '../handoff';
import { imageFor } from '../../rich/images';
import { invoke } from '@tauri-apps/api/core';
import { DesktopRoot } from '../../DesktopRoot';
import { listFirst } from '../../views/__tests__/fixture';
import { beforeQuit, flush } from '../../platform/quit';
import { usePersonPhotos } from '../../chrome/personPhotos';
import { applyLocale, desktopLocale } from '../../locale';
import { DEFAULT_REGION, publishRegion, publishedRegion } from '../../region';
import { forgetPlace, keepPlace, keptComments, keptPlace, restoreComments } from '../../screens/keptPlace';
import { forgetSettings } from '../../screens/settingsCache';
import { load } from '../../../../../resources/js/lang/store.js';
import { closeQuickAdd, openQuickAdd, readQuickAdd, setQuickAddChrome } from '@piju/ui/components/app/quickAdd/quickAddState';
import { quickAddChrome } from '@piju/ui/generated/quick-add';

/** B3: what main tells the other windows and the host's menus, in the order it happened. */
const told = vi.hoisted(() => ({ log: null as string[] | null }));
vi.mock('@tauri-apps/api/event', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/event')>(),
  // The strings are loaded (and <html lang> set) before the windows hear.
  emit: vi.fn(async (event: string, payload: unknown) => { told.log?.push(`${event}:${String(payload)}:${document.documentElement.lang}`); }),
}));
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: vi.fn(async (command: string, args?: { labels?: Record<string, string> }) => { told.log?.push(`${command}:${args?.labels?.['piju-quit'] ?? ''}`); }),
}));
/** Centred's task windows: closed while the screen that answers them is still up — what the runtime showed at each close. */
const taskWindows = vi.hoisted(() => ({ runtime: null as null | { getSnapshot(): { kind: string } }, closes: [] as string[] }));
vi.mock('../../chrome/taskWindows', async importOriginal => ({
  ...await importOriginal<typeof import('../../chrome/taskWindows')>(),
  closeTaskWindows: vi.fn(async () => { taskWindows.closes.push(taskWindows.runtime?.getSnapshot().kind ?? 'none'); }),
}));
// A note link's windows: closed at the same moments.
vi.mock('../../chrome/noteWindows', async importOriginal => ({
  ...await importOriginal<typeof import('../../chrome/noteWindows')>(),
  closeNoteWindows: vi.fn(async () => { taskWindows.closes.push(`note:${taskWindows.runtime?.getSnapshot().kind ?? 'none'}`); }),
}));
/** A2 review: sign-out must clear the Settings panes' own caches, next to `forgetPlace()`. */
vi.mock('../../screens/settingsCache', () => ({ forgetSettings: vi.fn() }));

const dispose: Array<() => Promise<void>> = [];
afterEach(async () => { cleanup(); for (const stop of dispose.splice(0).reverse()) await stop(); await applyLocale('en'); publishRegion(DEFAULT_REGION); });

async function fixture(cached = false) {
  const directory = await mkdtemp(join(tmpdir(), 'piju-session-'));
  const values = new Map<string, string>();
  const files = (id: string) => join(directory, `${id}.sqlite`);
  let signedIn: (() => void) | undefined;
  let account = 7;
  let online = false;
  let releaseMigration: (() => void) | undefined;
  let migrationGate: Promise<void> | undefined;
  let migrationError = false;
  let removalError = false;
  let rejectedProfile = false;
  let serverLocale: string | null = null;
  // plan `dev-docs/2026-09-25-week-start-and-time-format.md` §6: an older-server-shaped
  // profile row carries neither field, which `RegionArg`/`parseRegion` read as monday/auto.
  let serverRegion: { week_start?: string; time_format?: string } = {};
  /** Whose profile carries `serverRegion`; null is everybody's. */
  let regionOf: number | null = null;
  let profileGate: Promise<void> | null = null;
  let nextProfileGate: Promise<void> | null = null;
  let saveFails = false;
  let profileDown = false;
  let serveWorkspace = false;
  let refuseCommands = false;
  let serverLanguages: { languages: string[]; language_names: Record<string, string> } | null = null;
  let profileExtra: Record<string, unknown> = {};
  const log: string[] = [];
  /** Every vault key written, in order. */
  const saves: string[] = [];
  let releaseProfile: () => void = () => undefined;
  // Gated by account, on top of `profileGate`'s single gate-everything: a stale answer for
  // one account held while a different account's own request goes through unblocked.
  const profileGatesByAccount = new Map<number, Promise<void>>();
  const profileReleasesByAccount = new Map<number, () => void>();
  const opens: string[] = [];
  const handoff = {
    beginBrowserSignIn: vi.fn(async () => undefined), redeemHandoff: vi.fn(), importPairing: vi.fn(), signOut: vi.fn(),
    listen: vi.fn(async (done: () => void) => { signedIn = done; return () => { signedIn = undefined; }; }),
  };
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    if (path === '/api/v1/profile' && init?.method === 'PATCH') {
      log.push(`save:${String(init.body)}`);
      if (saveFails) return new Response('{}', { status: 500 });
      const sent = JSON.parse(String(init.body ?? '{}')) as { week_start?: string; time_format?: string };
      if (sent.week_start !== undefined) serverRegion.week_start = sent.week_start;
      if (sent.time_format !== undefined) serverRegion.time_format = sent.time_format;
    }
    // Snapshotted at the request, not at the gate's release: a real server answers what was
    // true when it read the request, whichever account is active by the time this resolves.
    const askedAs = account;
    if (path === '/api/v1/profile' && profileGate) await profileGate;
    if (path === '/api/v1/profile' && nextProfileGate) { const gate = nextProfileGate; nextProfileGate = null; await gate; }
    if (path === '/api/v1/profile' && profileGatesByAccount.has(askedAs)) await profileGatesByAccount.get(askedAs);
    if (path === '/api/v1/profile' && profileDown) return new Response('{}', { status: 500 });
    if (path === '/api/v1/profile') return rejectedProfile ? new Response('{}', { status: 401 }) : new Response(JSON.stringify({ profile: { id: askedAs, name: `Person ${askedAs}`, initials: 'P', email: 'fixture@example.test', timezone: null, ...(regionOf === null || regionOf === askedAs ? serverRegion : {}), ...profileExtra, ...(serverLocale ? { locale: serverLocale, ...(serverLanguages ?? { languages: ['en', 'es', 'it'], language_names: { en: 'English', es: 'Español', it: 'Italiano' } }) } : {}) } }));
    if (path === '/api/v1/workspaces') return new Response(JSON.stringify({ workspaces: serveWorkspace ? [{ id: 1, name: 'Saved workspace', is_default: true }] : [] }));
    // The server refuses what the desktop queued (an older server's `unknown_command`, a bad zone).
    if (path === '/api/v1/tasks/commands' && refuseCommands) {
      const sent = JSON.parse(String(init?.body ?? '{}')) as { commands: Array<{ id: string; type: string }> };
      return new Response(JSON.stringify({ success: true, results: sent.commands.map((command, index) => index === 0
        ? { id: command.id, type: command.type, status: 'error', error: { code: 'unknown_command', message: `Unknown command type: ${command.type}.`, http_status: 400 } }
        : { id: command.id, type: command.type, status: 'skipped' }) }));
    }
    if (path === '/api/v1/appearance') return new Response(JSON.stringify({ appearance: { theme: 'system', accent: 'indigo' } }));
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;
  if (cached) {
    values.set('desktop-active', JSON.stringify({ id: 7, name: 'Person 7' }));
    values.set('account-7', '7|SecretForFixtureOnly');
    const db = await freshDb(files('account-7'));
    await applyPull(db, 1, recorded.syncFirst.body as SyncPage);
    await rememberWorkspaces(db, [{ id: 1, name: 'Saved workspace', is_default: true }]);
    await rememberMe(db, { id: 7, name: 'Person 7', initials: 'P' });
    // ⚠️ AND THE CACHED BOARD IS THIS READER'S OWN. My Tasks answers
    // `MyTaskQuery`'s question now — the reader's own listed top-level rows
    // plus what is assigned to them — so a task saved onto a board that is
    // nobody's personal one is correctly in no scope, and these three tests
    // would be asserting against an empty list rather than against the
    // offline cache they are about.
    await db.run('update spaces set is_personal_mine = 1 where tenant_id = 1 and id = 1');
    // My Tasks opens as the board unless this device chose the list; these tests read the list's title fields.
    await listFirst(db);
    await createTaskActions({ db, locked: () => false, today: '2026-09-20' }).execute({ type: 'task.create', tenantId: 1, task: { title: 'Saved offline', spaceId: 1 } });
    await db.close();
  }
  const runtime = createDesktopRuntime({
    handoff, baseUrl: 'https://fixture.invalid', fetch: fetcher,
    vault: { load: async id => values.get(id) ?? null, save: async (id, value) => { saves.push(id); if (id.startsWith('locale-')) log.push(`cache:${JSON.parse(value).locale}`); values.set(id, value); }, remove: async id => { values.delete(id); } },
    async driver(id) {
      opens.push(id);
      const driver = nodeDriver(files(id));
      return { ...driver, async executeScript(sql) {
        if (migrationGate) await migrationGate;
        if (migrationError) throw new Error('native-path-secret');
        await driver.executeScript(sql);
      } };
    },
    async removeDatabase(id) { if (removalError) throw new Error('native deletion detail'); await rm(files(id), { force: true }); },
    isOnline: () => online,
    onOnline: () => () => undefined,
  });
  dispose.push(async () => { await runtime.dispose(); await rm(directory, { recursive: true, force: true }); });
  return {
    runtime, values, files, opens, handoff, fetcher, log, saves,
    failSave() { saveFails = true; },
    profileDown(value: boolean) { profileDown = value; },
    refuseCommands() { serveWorkspace = true; refuseCommands = true; },
    serveWorkspace() { serveWorkspace = true; },
    languages(list: { languages: string[]; language_names: Record<string, string> }) { serverLanguages = list; },
    person(extra: Record<string, unknown>) { profileExtra = extra; },
    offline() { online = false; },
    pair(id = 7) { account = id; values.set('desktop', `${id}|ReplacementFixtureCredential`); signedIn?.(); },
    online() { online = true; },
    holdMigration() { migrationGate = new Promise<void>(resolve => { releaseMigration = resolve; }); },
    finishMigration() { releaseMigration?.(); migrationGate = undefined; },
    failMigration() { migrationError = true; },
    failRemoval(value: boolean) { removalError = value; },
    rejectProfile() { rejectedProfile = true; },
    speak(locale: string) { serverLocale = locale; },
    region(weekStart: string, timeFormat: string, only: number | null = null) { serverRegion = { week_start: weekStart, time_format: timeFormat }; regionOf = only; },
    holdProfile() { profileGate = new Promise<void>(resolve => { releaseProfile = () => { profileGate = null; resolve(); }; }); },
    releaseProfile: () => releaseProfile(),
    /** Hold only the next profile GET; later ones go through. */
    holdNextProfile() { nextProfileGate = new Promise<void>(resolve => { releaseProfile = resolve; }); },
    holdProfileFor(id: number) {
      profileGatesByAccount.set(id, new Promise<void>(resolve => {
        profileReleasesByAccount.set(id, () => { profileGatesByAccount.delete(id); resolve(); });
      }));
    },
    releaseProfileFor(id: number) { profileReleasesByAccount.get(id)?.(); },
  };
}

it('reopens the cached account offline through the actual StrictMode root', async () => {
  const f = await fixture(true);
  render(<StrictMode><DesktopRoot runtime={f.runtime} /></StrictMode>);
  // A cached profile has a Shell to sit in, so this is the quiet app-bar chip
  // (`chrome/SyncStatus.tsx`), not the old full-page "Working offline" screen.
  expect(await screen.findByRole('button', { name: 'Offline' })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: 'My tasks' }));
  expect(await screen.findByDisplayValue('Saved offline')).toBeTruthy();
  expect(f.opens).toEqual(['account-7']);
  expect(f.fetcher).not.toHaveBeenCalled();
  const state = f.runtime.getSnapshot();
  expect(state.kind).toBe('ready');
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not restored');
  expect(state.session.accountLabel).toBe('Person 7');
  expect(state.session.isMigrating?.()).toBe(false);
  expect(await state.session.db.get('select initials from identity where who = 1')).toEqual({ initials: 'P' });
  expect(JSON.stringify(state)).not.toContain('SecretForFixtureOnly');
});

// Phase I: prose images are asked with this profile's token, cached under its own name, and stop at sign-out.
it("wires prose images to the signed-in profile's token and cache name, and unwires them on the way out", async () => {
  const f = await fixture(true);
  render(<DesktopRoot runtime={f.runtime} />);
  expect(await screen.findByRole('button', { name: 'Offline' })).toBeTruthy();
  vi.mocked(invoke).mockImplementation(async (command: string) => { if (command === 'cached_attachment_path') throw 'uncached'; });

  expect(await imageFor(1)(5)).toBeNull();
  expect(vi.mocked(invoke)).toHaveBeenCalledWith('cached_attachment_path', { attachmentId: 5, name: 'p7-image' });
  const asked = vi.mocked(f.fetcher).mock.calls.find(([url]) => String(url).endsWith('/api/v1/attachments/5'));
  expect(asked?.[1]?.headers).toMatchObject({ 'X-Tenant-Id': '1' });
  expect(String((asked?.[1]?.headers as Record<string, string>).Authorization)).toContain('SecretForFixtureOnly');

  fireEvent.click(screen.getByRole('button', { name: 'Person 7' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  // `Saved offline` never reached the server: signing out asks before erasing it.
  fireEvent.click(await screen.findByRole('button', { name: 'Sign out and erase' }));
  expect(await screen.findByRole('heading', { name: 'Welcome to your workspace' })).toBeTruthy();
  vi.mocked(f.fetcher).mockClear();
  expect(await imageFor(1)(6)).toBeNull();
  expect(vi.mocked(f.fetcher).mock.calls.map(([url]) => String(url))).toEqual([]);
  vi.mocked(invoke).mockReset();
});

it('offers sign-out during ordinary offline use and retries failed erasure without reopening tasks', async () => {
  const f = await fixture(true);
  render(<DesktopRoot runtime={f.runtime} />);
  fireEvent.click(await screen.findByRole('button', { name: 'My tasks' }));
  expect(await screen.findByDisplayValue('Saved offline')).toBeTruthy();
  f.failRemoval(true);
  fireEvent.click(screen.getByRole('button', { name: 'Person 7' }));
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  // `Saved offline` never reached the server: signing out asks before erasing it.
  fireEvent.click(await screen.findByRole('button', { name: 'Sign out and erase' }));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByDisplayValue('Saved offline')).toBeNull();
  expect(f.values.has('account-7')).toBe(false);
  f.failRemoval(false);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('heading', { name: 'Welcome to your workspace' })).toBeTruthy();
  expect(f.values.has('desktop-active')).toBe(false);
  const db = await freshDb(f.files('account-7'));
  expect(await entries(db)).toEqual([]);
  await db.close();
});

it('reauthenticates the same account without losing pending writes', async () => {
  const f = await fixture(true);
  await f.runtime.start();
  f.pair();
  await waitFor(() => expect(f.values.get('account-7')).toBe('7|ReplacementFixtureCredential'));
  const state = f.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not activated');
  expect(await entries(state.session.db)).toHaveLength(1);
  expect(state.session.coordinator.state.kind).not.toBe('parked');
});

it.each([7, 9])('finishes failed account erasure before activating handoff for account %i', async accountId => {
  const f = await fixture(true);
  await f.runtime.start();
  const initial = f.runtime.getSnapshot();
  if (initial.kind !== 'ready' || initial.session.kind !== 'signed-in') throw new Error('not restored');
  f.failRemoval(true);
  await initial.session.coordinator.signOut();
  expect(f.runtime.getSnapshot().kind).toBe('failed');
  // The sign-out's own revoke; nothing after it may use an account.
  vi.mocked(f.fetcher).mockClear();

  f.pair(accountId);
  // Retry is serialized after the callback, so both activation and restore
  // must respect the durable erasure marker while native removal fails.
  await f.runtime.retry();
  expect(f.runtime.getSnapshot().kind).toBe('failed');
  expect(f.opens).toEqual(['account-7']);
  expect(f.fetcher).not.toHaveBeenCalled();
  expect(JSON.parse(f.values.get('desktop-active')!)).toMatchObject({ id: 7, removing: true });
  expect(f.values.has(`account-${accountId}`)).toBe(false);

  f.failRemoval(false);
  f.pair(accountId);
  await f.runtime.retry();
  const recovered = f.runtime.getSnapshot();
  if (recovered.kind !== 'ready' || recovered.session.kind !== 'signed-in') throw new Error('not activated');
  expect(recovered.session.accountLabel).toBe(`Person ${accountId}`);
  expect(await entries(recovered.session.db)).toEqual([]);
  expect(await recovered.session.db.all('select * from tasks')).toEqual([]);
  expect(JSON.parse(f.values.get('desktop-active')!)).toEqual({ id: accountId, name: `Person ${accountId}` });
  if (accountId !== 7) {
    const old = await freshDb(f.files('account-7'));
    expect(await entries(old)).toEqual([]);
    expect(await old.all('select * from tasks')).toEqual([]);
    await old.close();
  }
});

it('does not publish an activated session after disposal during migration', async () => {
  const f = await fixture();
  await f.runtime.start();
  f.holdMigration();
  f.pair();
  await waitFor(() => expect(f.opens).toEqual(['account-7']));
  const stopped = f.runtime.dispose();
  f.finishMigration();
  await stopped;
  expect(f.runtime.getSnapshot().kind).toBe('loading');
  expect(f.values.has('account-7')).toBe(false);
});

it('can begin a new sign-in when a saved profile cannot be opened', async () => {
  const f = await fixture(true);
  f.failMigration();
  render(<DesktopRoot runtime={f.runtime} />);
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in in your browser' }));
  expect(f.handoff.beginBrowserSignIn).toHaveBeenCalledOnce();
});

it('reports a refused replacement sign-in while keeping the previous account usable', async () => {
  const f = await fixture(true);
  render(<DesktopRoot runtime={f.runtime} />);
  fireEvent.click(await screen.findByRole('button', { name: 'My tasks' }));
  expect(await screen.findByDisplayValue('Saved offline')).toBeTruthy();
  f.rejectProfile();
  await act(async () => { f.pair(9); });
  expect((await screen.findByRole('alert')).textContent).toContain('The sign-in could not be completed.');
  expect(screen.getByDisplayValue('Saved offline')).toBeTruthy();
  expect(f.values.has('account-9')).toBe(false);
});

it('makes a handoff reachable only after native database migration completes', async () => {
  const f = await fixture();
  render(<StrictMode><DesktopRoot runtime={f.runtime} /></StrictMode>);
  expect(await screen.findByRole('heading', { name: 'Welcome to your workspace' })).toBeTruthy();
  f.holdMigration();
  await act(async () => { f.pair(); });
  await waitFor(() => expect(f.opens).toEqual(['account-7']));
  expect(f.runtime.getSnapshot().kind).toBe('loading');
  expect(screen.queryByRole('button', { name: 'Check for updates' })).toBeNull();
  await act(async () => { f.finishMigration(); });
  // Same as above: a Shell now exists, so this is the app-bar chip, not the
  // full-page "Working offline" screen.
  expect(await screen.findByRole('button', { name: 'Offline' })).toBeTruthy();
  expect(f.values.has('desktop')).toBe(false);
  expect(f.values.get('account-7')).toBe('7|ReplacementFixtureCredential');
  expect(f.handoff.listen).toHaveBeenCalledTimes(1);
});

it('keeps migration failures generic and never presents a partly opened profile', async () => {
  const f = await fixture(true);
  f.failMigration();
  render(<DesktopRoot runtime={f.runtime} />);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(document.body.textContent).not.toContain('native-path-secret');
  expect(screen.queryByDisplayValue('Saved offline')).toBeNull();
  expect(f.fetcher).not.toHaveBeenCalled();
});

it('binds a replacement credential to its own account before exposing cached work', async () => {
  const f = await fixture(true);
  await f.runtime.start();
  f.pair(9);
  await waitFor(() => {
    const state = f.runtime.getSnapshot();
    expect(state.kind === 'ready' && state.session.kind === 'signed-in' && state.session.accountLabel).toBe('Person 9');
  });
  const old = await freshDb(f.files('account-7'));
  expect(await entries(old)).toHaveLength(1);
  await old.close();
  const state = f.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not activated');
  expect(await state.session.db.all('select * from tasks')).toEqual([]);
  expect(f.values.get('account-7')).toBe('7|SecretForFixtureOnly');
  // A colleague's face held for the session — the next account must not be handed it (L4).
  const face = vi.fn(async () => 'data:image/jpeg;base64,aa');
  const warm = renderHook(() => usePersonPhotos(['https://piju.test/api/v1/people/2/photo'], face, 1));
  await waitFor(() => expect(warm.result.current.size).toBe(1));
  warm.unmount();
  await state.session.coordinator.signOut();
  expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', session: { kind: 'signed-out' } });
  renderHook(() => usePersonPhotos(['https://piju.test/api/v1/people/2/photo'], face, 1));
  await waitFor(() => expect(face).toHaveBeenCalledTimes(2));
  expect(f.values.has('account-9')).toBe(false);
  expect(f.values.has('desktop-active')).toBe(false);
  expect(f.values.has('account-7')).toBe(true);
});

it("waits for every flusher (the post-its' last pause) to write into the profile it is leaving before closing it", async () => {
  const f = await fixture(true);
  await f.runtime.start();
  const state = f.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not restored');
  const db = state.session.db;
  const off = beforeQuit(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
    await createTaskActions({ db, locked: () => false, today: '2026-09-20' }).execute({ type: 'task.create', tenantId: 1, task: { title: 'Last pause', spaceId: 1 } });
  });
  f.pair(9);
  await waitFor(() => {
    const now = f.runtime.getSnapshot();
    expect(now.kind === 'ready' && now.session.kind === 'signed-in' && now.session.accountLabel).toBe('Person 9');
  });
  off();
  const old = await freshDb(f.files('account-7'));
  expect(await entries(old)).toHaveLength(2);
  await old.close();
});

it('a sign-out runs every flusher (the post-its, their windows) while the profile is still open, before the erasure', async () => {
  const f = await fixture(true);
  await f.runtime.start();
  const state = f.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not restored');
  const db = state.session.db;
  const saw: unknown[] = [];
  const off = beforeQuit(async () => {
    await new Promise(resolve => setTimeout(resolve, 50));
    saw.push(await db.get<{ n: number }>('select 1 as n'));
  });
  // N4: its windows were up — and are not for whoever signs in next. Another profile's desk stays.
  localStorage.setItem('desktop.postits.native:account-7', JSON.stringify({ '1:700': { open: true } }));
  localStorage.setItem('desktop.postits.native:account-9', JSON.stringify({ '1:701': { open: true } }));
  await state.session.coordinator.signOut();
  off();
  expect(saw).toEqual([{ n: 1 }]);
  expect(localStorage.getItem('desktop.postits.native:account-7')).toBeNull();
  expect(localStorage.getItem('desktop.postits.native:account-9')).not.toBeNull();
  expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', session: { kind: 'signed-out' } });
});

it('a sign-out revokes this device on the server, while the profile is still there', async () => {
  const f = await fixture(true);
  await f.runtime.start();
  const state = f.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not restored');
  vi.mocked(f.fetcher).mockImplementationOnce(async (url, init) => {
    expect(`${init?.method} ${new URL(String(url)).pathname}`).toBe('DELETE /api/v1/devices/current');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer 7|SecretForFixtureOnly');
    expect(f.values.has('account-7')).toBe(true);
    throw new TypeError('offline');
  });
  await state.session.coordinator.signOut();
  expect(f.fetcher).toHaveBeenCalled();
  // Unreachable, it still leaves.
  expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', session: { kind: 'signed-out' } });
});

it('a quit leaves the field being typed in and waits for the save that causes', async () => {
  const f = await fixture(true);
  await f.runtime.start();
  const state = f.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not restored');
  const db = state.session.db;
  const input = document.body.appendChild(document.createElement('input'));
  let saved = false;
  input.addEventListener('blur', () => { void (async () => {
    await db.get('select 1 as n');
    await new Promise(resolve => setTimeout(resolve, 20));
    await createTaskActions({ db, locked: () => false, today: '2026-09-20' }).execute({ type: 'task.create', tenantId: 1, task: { title: 'Half typed', spaceId: 1 } });
    saved = true;
  })(); });
  input.focus();
  await flush();
  expect(saved).toBe(true);
  input.remove();
});

it('a comment half written at quit is back at the next launch, once', async () => {
  const f = await fixture(true);
  await f.runtime.start();
  const state = f.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not restored');
  const db = state.session.db;
  keepPlace(db, 'any', { kind: 'home' }, { 'task:1:a': { comment: 'Half a thought', title: 'Saves itself' }, 'task:1:b': { commentPersonal: true } });
  await flush();
  forgetPlace();
  await restoreComments(db, 'any');
  expect(keptComments(db)).toEqual({ 'task:1:a': { comment: 'Half a thought' } });
  forgetPlace();
  await restoreComments(db, 'any');
  expect(keptComments(db)).toEqual({});
});

it('closes the task and note windows before a sign-out or a profile switch paints its loading screen', async () => {
  const f = await fixture(true);
  await f.runtime.start();
  taskWindows.runtime = f.runtime;
  taskWindows.closes.length = 0;
  f.pair(9);
  await waitFor(() => {
    const now = f.runtime.getSnapshot();
    expect(now.kind === 'ready' && now.session.kind === 'signed-in' && now.session.accountLabel).toBe('Person 9');
  });
  const state = f.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not signed in');
  await state.session.coordinator.signOut();
  expect(taskWindows.closes.filter(kind => kind === 'ready').length).toBeGreaterThanOrEqual(2);
  expect(taskWindows.closes.filter(kind => kind === 'note:ready').length).toBeGreaterThanOrEqual(2);
  expect(taskWindows.closes.every(kind => kind === 'ready' || kind === 'note:ready')).toBe(true);
  taskWindows.runtime = null;
});

// B2: the account's locale, cached per account as `locale-{id}`.
const italian = JSON.stringify({ locale: 'it', languages: ['en', 'es', 'it'], language_names: { en: 'English', es: 'Español', it: 'Italiano' }, weekStart: 'monday', timeFormat: 'auto' });

it('draws a cached Italian account in Italian before its tree paints, offline', async () => {
  const f = await fixture(true);
  f.values.set('locale-7', italian);
  render(<DesktopRoot runtime={f.runtime} />);
  expect(await screen.findByRole('button', { name: 'I miei task' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'My tasks' })).toBeNull();
  expect(f.fetcher).not.toHaveBeenCalled();
  expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' });
});

it('draws English offline with nothing cached, whatever was loaded before', async () => {
  await applyLocale('it');
  const f = await fixture(true);
  render(<DesktopRoot runtime={f.runtime} />);
  expect(await screen.findByRole('button', { name: 'My tasks' })).toBeTruthy();
  expect(desktopLocale()).toBe('en');
});

it('a launch refresh answering the cached locale caches it and remounts nothing', async () => {
  const f = await fixture(true);
  f.values.set('locale-7', JSON.stringify({ locale: 'it', languages: [], language_names: {} }));
  f.speak('it');
  f.online();
  render(<DesktopRoot runtime={f.runtime} />);
  const rail = await screen.findByRole('button', { name: 'I miei task' });
  await waitFor(() => expect(JSON.parse(f.values.get('locale-7')!)).toEqual(JSON.parse(italian)));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(rail.isConnected).toBe(true);
  expect(screen.getByRole('button', { name: 'I miei task' })).toBe(rail);
});

it('a launch refresh answering another locale caches it, loads it and remounts the tree', async () => {
  const f = await fixture(true);
  f.speak('it');
  f.online();
  render(<DesktopRoot runtime={f.runtime} />);
  const rail = await screen.findByRole('button', { name: 'My tasks' });
  expect(await screen.findByRole('button', { name: 'I miei task' })).toBeTruthy();
  expect(rail.isConnected).toBe(false);
  expect(f.values.get('locale-7')).toBe(italian);
  expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' });
});

it('a sign-in caches the answered locale and draws in it; a sign-out forgets it', async () => {
  const f = await fixture();
  f.speak('it');
  render(<DesktopRoot runtime={f.runtime} />);
  await screen.findByRole('heading', { name: 'Welcome to your workspace' });
  await act(async () => { f.pair(); });
  expect(await screen.findByRole('button', { name: 'I miei task' })).toBeTruthy();
  expect(f.values.get('locale-7')).toBe(italian);
  const state = f.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not activated');
  const { coordinator } = state.session;
  vi.mocked(forgetSettings).mockClear();
  expect(f.values.has('profile-7')).toBe(true);
  await act(async () => { await coordinator.signOut(); });
  expect(f.values.has('locale-7')).toBe(false);
  expect(f.values.has('profile-7')).toBe(false);
  expect(forgetSettings).toHaveBeenCalled();
});

it('a launch refresh never remounts under an open quick-add box: it caches, then applies once the box closes', async () => {
  const f = await fixture(true);
  f.speak('it');
  f.holdProfile();
  f.online();
  render(<DesktopRoot runtime={f.runtime} />);
  const rail = await screen.findByRole('button', { name: 'My tasks' });
  await waitFor(() => { act(() => { openQuickAdd(); }); expect(readQuickAdd().open).toBe(true); });
  await act(async () => { f.releaseProfile(); });
  await waitFor(() => expect(f.values.get('locale-7')).toBe(italian));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(rail.isConnected).toBe(true);
  expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'en' });
  act(() => { closeQuickAdd(); });
  expect(await screen.findByRole('button', { name: 'I miei task' })).toBeTruthy();
  expect(rail.isConnected).toBe(false);
});

it('a refused launch refresh (401) neither signs out nor changes the locale', async () => {
  const f = await fixture(true);
  f.speak('it');
  f.rejectProfile();
  f.online();
  render(<DesktopRoot runtime={f.runtime} />);
  const rail = await screen.findByRole('button', { name: 'My tasks' });
  await waitFor(() => expect(vi.mocked(f.fetcher).mock.calls.some(([url]) => String(url).endsWith('/api/v1/profile'))).toBe(true));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(rail.isConnected).toBe(true);
  expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', session: { kind: 'signed-in' } });
  expect(f.values.has('locale-7')).toBe(false);
});

it('the signed-out screen loads its own (English) strings, whatever the store held', async () => {
  load('', {});
  const f = await fixture();
  render(<DesktopRoot runtime={f.runtime} />);
  expect(await screen.findByRole('heading', { name: 'Welcome to your workspace' })).toBeTruthy();
  expect(document.documentElement.lang).toBe('en');
});

it("a failed activation leaves no locale-{id}; a resumed erasure removes the account's", async () => {
  const f = await fixture();
  f.speak('it');
  f.failMigration();
  await f.runtime.start();
  f.pair(9);
  await waitFor(() => expect(f.opens).toEqual(['account-9']));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(f.values.has('locale-9')).toBe(false);

  const g = await fixture(true);
  g.values.set('locale-7', italian);
  g.values.set('profile-7', '{"id":7}');
  await g.runtime.start();
  const state = g.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not restored');
  g.failRemoval(true);
  await state.session.coordinator.signOut();
  expect(g.runtime.getSnapshot().kind).toBe('failed');
  expect(g.values.has('locale-7')).toBe(true);
  g.failRemoval(false);
  await g.runtime.retry();
  expect(g.values.has('locale-7')).toBe(false);
  expect(g.values.has('profile-7')).toBe(false);
});

// B3: the account menu's quick switch.
async function signedIn(f: Awaited<ReturnType<typeof fixture>>) {
  await f.runtime.start();
  const state = f.runtime.getSnapshot();
  if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not restored');
  return state.session;
}

it('a switch queues, flushes the post-its, caches, loads, broadcasts and remounts, in that order — the remount pulls', async () => {
  const f = await fixture(true);
  f.values.set('locale-7', JSON.stringify({ locale: 'en', languages: ['en', 'es', 'it'], language_names: { en: 'English', es: 'Español', it: 'Italiano' } }));
  const session = await signedIn(f);
  expect(session.locales?.()).toMatchObject({ locale: 'en', languages: ['en', 'es', 'it'] });
  const off = beforeQuit(async () => { f.log.push('flush'); });
  let remounted = false;
  f.runtime.subscribe(() => { const now = f.runtime.getSnapshot(); if (!remounted && now.kind === 'ready' && now.locale === 'it') { remounted = true; f.log.push('remount'); } });
  const refresh = vi.spyOn(session.coordinator, 'refresh');
  told.log = f.log;
  f.speak('it');
  try {
    expect(await session.switchLocale!('it')).toBe('switched');
  } finally { off(); told.log = null; }
  // Queued, not PATCHed (plan 2026-10-04 §3): the row drains with the next sync.
  expect(await queuedProfilePreferences(session.db)).toEqual({ language: 'it' });
  expect(f.fetcher).not.toHaveBeenCalled();
  expect(f.log).toEqual(['flush', 'cache:it', 'locale-changed:it:it', 'set_menu_labels:Esci da PiJu', 'remount']);
  // No second pull of its own: the remounted tree's `start()` is the one.
  expect(refresh).not.toHaveBeenCalled();
  expect(desktopLocale()).toBe('it');
  expect(f.values.get('locale-7')).toBe(italian);
  expect(session.locales?.()).toMatchObject({ locale: 'it' });
});

it('a switch is refused while quick add holds work, with nothing saved or changed', async () => {
  const f = await fixture(true);
  const session = await signedIn(f);
  const refresh = vi.spyOn(session.coordinator, 'refresh');
  f.speak('it');
  act(() => { setQuickAddChrome(quickAddChrome.en); openQuickAdd(); });
  expect(readQuickAdd().open).toBe(true);
  try {
    expect(await session.switchLocale!('it')).toBe('busy');
  } finally { act(() => { setQuickAddChrome(null); }); }
  expect(f.log).toEqual([]);
  expect(await queuedProfilePreferences(session.db)).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
  expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'en' });
  expect(desktopLocale()).toBe('en');
});

it('a failed save changes nothing: no cache, no strings, no remount, no refresh', async () => {
  const f = await fixture(true);
  const session = await signedIn(f);
  const refresh = vi.spyOn(session.coordinator, 'refresh');
  const before = f.runtime.getSnapshot();
  f.speak('it');
  // A paired account that never synced: no default workspace to queue under.
  await session.db.run('delete from workspaces');
  told.log = f.log;
  // The post-its' windows stay up: nothing would bring them back.
  const off = beforeQuit(async () => { f.log.push('flush'); });
  try {
    expect(await session.switchLocale!('it')).toBe('failed');
  } finally { off(); told.log = null; }
  expect(f.log).toEqual([]);
  expect(f.values.has('locale-7')).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
  expect(f.runtime.getSnapshot()).toBe(before);
  expect(desktopLocale()).toBe('en');
});

it('signing out relabels the native menu in English with the signed-out screen', async () => {
  const f = await fixture(true);
  f.values.set('locale-7', italian);
  const session = await signedIn(f);
  expect(desktopLocale()).toBe('it');
  told.log = f.log;
  try { await session.coordinator.signOut(); } finally { told.log = null; }
  expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', session: { kind: 'signed-out' } });
  expect(desktopLocale()).toBe('en');
  expect(f.log).toContain('set_menu_labels:Quit PiJu');
  expect(f.log).toContain('locale-changed:en:en');
});

it('pressing the language already drawn queues it and changes nothing else: no flush, no remount', async () => {
  const f = await fixture(true);
  const session = await signedIn(f);
  const before = f.runtime.getSnapshot();
  const off = beforeQuit(async () => { f.log.push('flush'); });
  f.speak('en');
  try {
    expect(await session.switchLocale!('en')).toBe('switched');
  } finally { off(); }
  // Nothing cached to apply over (`offered` is null): the re-learn after the drain draws the server's answer.
  expect(f.log).toEqual([]);
  expect(await queuedProfilePreferences(session.db)).toEqual({ language: 'en' });
  expect(f.runtime.getSnapshot()).toBe(before);
});

it('App wires the account menu to the switch: a press saves and redraws the tree in the new language', async () => {
  const f = await fixture(true);
  f.values.set('locale-7', JSON.stringify({ locale: 'en', languages: ['en', 'es', 'it'], language_names: { en: 'English', es: 'Español', it: 'Italiano' } }));
  f.online();
  // The sync the tree starts keeps the default workspace the row queues under.
  f.serveWorkspace();
  render(<DesktopRoot runtime={f.runtime} />);
  const rail = await screen.findByRole('button', { name: 'My tasks' });
  fireEvent.click(await screen.findByRole('button', { name: 'Person 7' }));
  fireEvent.click(document.querySelector('.language-menu-item')!);
  const italiano = [...document.querySelectorAll<HTMLButtonElement>('.language-submenu-item')].find(item => item.value === 'it')!;
  await waitFor(() => expect(italiano.disabled).toBe(false));
  f.speak('it');
  fireEvent.click(italiano);
  expect(await screen.findByRole('button', { name: 'I miei task' })).toBeTruthy();
  expect(rail.isConnected).toBe(false);
  expect(f.log).toContain('cache:it');
  expect(JSON.parse(f.values.get('locale-7')!)).toMatchObject(JSON.parse(italian));
});

it("a sign-out forgets where the work screen stood and its unsent words (the remount's holder)", async () => {
  const f = await fixture(true);
  const session = await signedIn(f);
  keepPlace(session.db, session.profileId, { kind: 'mine' }, { 'task:1:6': { title: 'Half a title' } });
  expect(keptPlace(session.db, session.profileId)).not.toBeNull();
  await session.coordinator.signOut();
  expect(keptPlace(session.db, session.profileId)).toBeNull();
});

it('S1a: a profile reads its own Mac calendars on opening, and a sign-out takes them out of the config', async () => {
  const f = await fixture(true);
  const { invoke } = await import('@tauri-apps/api/core');
  const session = await signedIn(f);
  expect(invoke).toHaveBeenCalledWith('local_pick', { profileId: 'account-7' });
  await session.coordinator.signOut();
  expect(invoke).toHaveBeenCalledWith('local_pick_set', { profileId: 'account-7', on: false, ids: [] });
  // Its notes and tasks leave Spotlight too (`chrome/spotlight.ts`).
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('spotlight_clear', { domain: 'profile:account-7' }));
});

it('S1a: a refused config write fails the sign-out, and the resumed erasure takes the Mac calendars out', async () => {
  const f = await fixture(true);
  const { invoke } = await import('@tauri-apps/api/core');
  const session = await signedIn(f);
  const real = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === 'local_pick_set') throw new Error('config unwritable');
    return real(command, args);
  });
  try {
    await session.coordinator.signOut();
    expect(f.runtime.getSnapshot().kind).toBe('failed');
    expect(JSON.parse(f.values.get('desktop-active')!)).toMatchObject({ id: 7, removing: true });
  } finally {
    vi.mocked(invoke).mockImplementation(real);
  }
  vi.mocked(invoke).mockClear();
  await f.runtime.retry();
  expect(invoke).toHaveBeenCalledWith('local_pick_set', { profileId: 'account-7', on: false, ids: [] });
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('spotlight_clear', { domain: 'profile:account-7' }));
  expect(f.values.has('desktop-active')).toBe(false);
});

// plan `dev-docs/2026-09-25-week-start-and-time-format.md` §6 — week start and clock.
describe('the desktop region (week start, clock)', () => {
  it('reopens a cached region offline, before any network read', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', JSON.stringify({ locale: 'en', languages: [], language_names: {}, weekStart: 'sunday', timeFormat: '12h' }));
    render(<DesktopRoot runtime={f.runtime} />);
    await screen.findByRole('button', { name: 'My tasks' });
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(publishedRegion()).toMatchObject({ weekStart: 'sunday', timeFormat: '12h', first: 7, clock: '12h' });
  });

  it('a sign-in caches and publishes the answered region; a sign-out resets it to the product defaults', async () => {
    const f = await fixture();
    f.speak('en');
    f.region('saturday', '24h');
    render(<DesktopRoot runtime={f.runtime} />);
    await screen.findByRole('heading', { name: 'Welcome to your workspace' });
    await act(async () => { f.pair(); });
    await screen.findByRole('button', { name: 'My tasks' });
    expect(JSON.parse(f.values.get('locale-7')!)).toMatchObject({ weekStart: 'saturday', timeFormat: '24h' });
    expect(publishedRegion()).toMatchObject({ weekStart: 'saturday', first: 6, clock: '24h' });
    const state = f.runtime.getSnapshot();
    if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not activated');
    const { session } = state;
    await act(async () => { await session.coordinator.signOut(); });
    expect(publishedRegion()).toMatchObject(DEFAULT_REGION);
  });

  it("a direct profile PATCH through the session's own transport (SettingsProfile.tsx's own path, never learnLocale) is still cached and published", async () => {
    const f = await fixture(true);
    f.values.set('locale-7', JSON.stringify({ locale: 'en', languages: [], language_names: {} }));
    const session = await signedIn(f);
    if (session.kind !== 'signed-in') throw new Error('not signed in');
    expect(publishedRegion()).toMatchObject(DEFAULT_REGION);
    await session.transport!({ path: '/api/v1/profile', method: 'PATCH', headers: {}, body: { week_start: 'sunday', time_format: '12h' } });
    await waitFor(() => expect(publishedRegion()).toMatchObject({ weekStart: 'sunday', timeFormat: '12h', first: 7, clock: '12h' }));
    expect(JSON.parse(f.values.get('locale-7')!)).toMatchObject({ locale: 'en', weekStart: 'sunday', timeFormat: '12h' });
  });

  it('a cache written before this change (no weekStart/timeFormat) reads back as the product defaults, monday/auto', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', JSON.stringify({ locale: 'en', languages: [], language_names: {} }));
    render(<DesktopRoot runtime={f.runtime} />);
    await screen.findByRole('button', { name: 'My tasks' });
    expect(publishedRegion()).toMatchObject({ weekStart: 'monday', timeFormat: 'auto', first: 1 });
  });

  it("account 7's own launch refresh, stuck in flight, never lands its region on account 9 once a replacement sign-in has switched who is active", async () => {
    const f = await fixture(true);
    f.values.set('locale-7', JSON.stringify({ locale: 'en', languages: [], language_names: {} }));
    // `rememberRegion` only ever UPDATES an existing `locale-{id}` cache (never fabricates
    // one), so 9 needs one already there for the leak to have anything to corrupt.
    f.values.set('locale-9', JSON.stringify({ locale: 'en', languages: [], language_names: {} }));
    f.online();
    f.holdProfileFor(7);
    // 7's alone: 9's own profile reads (the idle glance among them) answer the defaults.
    f.region('sunday', '12h', 7);
    render(<DesktopRoot runtime={f.runtime} />);
    await screen.findByRole('button', { name: 'My tasks' });
    // 7's own launch refresh (`refreshLocale`'s unqueued `profile()`) is now stuck behind the gate.

    // A replacement sign-in (this fixture's own pattern, see "reports a refused replacement
    // sign-in…" above): its own `activatePending()` runs the queue, never blocked by 7's stale one.
    await act(async () => { f.pair(9); });
    await waitFor(() => expect(f.opens).toContain('account-9'));
    await screen.findByRole('button', { name: 'Person 9' });
    expect(publishedRegion()).toMatchObject(DEFAULT_REGION);

    // 7's stale answer — sunday/12h — lands only now, with 9 active.
    await act(async () => { f.releaseProfileFor(7); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    expect(publishedRegion()).toMatchObject(DEFAULT_REGION);
    expect(JSON.parse(f.values.get('locale-9')!)).toEqual({ locale: 'en', languages: [], language_names: {} });
  });
});

// plan `dev-docs/2026-10-04-offline-profile-preferences.md` §3-§6: preferences queue offline; pending wins.
describe('offline profile preferences', () => {
  const english = JSON.stringify({ locale: 'en', languages: ['en', 'es', 'it'], language_names: { en: 'English', es: 'Español', it: 'Italiano' } });
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  const held = (f: Awaited<ReturnType<typeof fixture>>) => JSON.parse(f.values.get('locale-7')!) as Record<string, unknown>;
  const kept = (f: Awaited<ReturnType<typeof fixture>>) => JSON.parse(f.values.get('profile-7') ?? 'null') as Record<string, unknown> | null;
  const profileGets = (f: Awaited<ReturnType<typeof fixture>>) => vi.mocked(f.fetcher).mock.calls.filter(([url, init]) => String(url).endsWith('/api/v1/profile') && (init?.method ?? 'GET') === 'GET').length;

  it('offline, a language switch queues a row, caches the locale and remounts', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    const session = await signedIn(f);
    expect(await session.switchLocale!('it')).toBe('switched');
    expect(await queuedProfilePreferences(session.db)).toEqual({ language: 'it' });
    expect(held(f).locale).toBe('it');
    expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' });
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it('a launch refresh answering the old language while the row is queued leaves the new one', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.speak('en');
    f.online();
    f.holdProfile();
    const session = await signedIn(f);
    expect(await session.switchLocale!('it')).toBe('switched');
    await act(async () => { f.releaseProfile(); });
    await settle();
    expect(held(f).locale).toBe('it');
    expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' });
    expect(desktopLocale()).toBe('it');
  });

  it('a profile answer naming monday while sunday is queued does not republish the region', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.region('monday', 'auto');
    const session = await signedIn(f);
    expect(await session.savePreferences!({ weekStart: 'sunday' })).toBe('switched');
    expect(publishedRegion()).toMatchObject({ weekStart: 'sunday', first: 7 });
    await session.transport!({ path: '/api/v1/profile', method: 'GET', headers: {} });
    await settle();
    expect(publishedRegion()).toMatchObject({ weekStart: 'sunday', first: 7 });
    expect(held(f).weekStart).toBe('sunday');
    // The base still updates: only language and region obey the guard.
    expect(kept(f)).toMatchObject({ id: 7, week_start: 'monday' });
  });

  it('once a drain empties the queue, the next coordinator state re-learns the server value', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.speak('en');
    const session = await signedIn(f);
    expect(await session.switchLocale!('it')).toBe('switched');
    // The drain delivered the row, and another device put `en` back since.
    await session.db.run("delete from queue where type = 'profile.preferences'");
    f.online();
    await act(async () => { await session.coordinator.refresh(); });
    await waitFor(() => expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'en' }));
    expect(held(f).locale).toBe('en');
  });

  it('a refused row (buried in dead) re-learns, and the old language comes back', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.speak('en');
    const session = await signedIn(f);
    expect(await session.switchLocale!('it')).toBe('switched');
    f.refuseCommands();
    f.online();
    await act(async () => { await session.coordinator.refresh(); });
    await waitFor(() => expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'en' }));
    expect(await session.db.get("select type from dead where type = 'profile.preferences'")).toEqual({ type: 'profile.preferences' });
    expect(await queuedProfilePreferences(session.db)).toBeNull();
  });

  it('online with no answer held back: the drain refuses the row, the next state re-learns and en comes back', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.speak('en');
    f.online();
    f.refuseCommands();
    const session = await signedIn(f);
    // The launch refresh has landed: nothing was held back, so only the save owes a re-learn.
    await waitFor(() => expect(profileGets(f)).toBe(1));
    await settle();
    expect(await session.switchLocale!('it')).toBe('switched');
    expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' });
    await act(async () => { await session.coordinator.refresh(); });
    await waitFor(() => expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'en' }));
  });

  it('a restart with a row still queued owes the re-learn after its drain', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', italian);
    const seeded = await freshDb(f.files('account-7'));
    await saveProfilePreferences(seeded, { language: 'it' });
    await seeded.close();
    f.speak('en');
    const session = await signedIn(f);
    expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' });
    await session.db.run("delete from queue where type = 'profile.preferences'");
    f.online();
    await act(async () => { await session.coordinator.refresh(); });
    await waitFor(() => expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'en' }));
  });

  it('an offline state never GETs; a failed GET keeps the debt and the next idle re-learns', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.speak('en');
    const session = await signedIn(f);
    expect(await session.switchLocale!('it')).toBe('switched');
    await session.db.run("delete from queue where type = 'profile.preferences'");
    await act(async () => { await session.coordinator.refresh(); });
    expect(session.coordinator.state.kind).toBe('offline');
    await settle();
    expect(profileGets(f)).toBe(0);

    f.online();
    f.profileDown(true);
    await act(async () => { await session.coordinator.refresh(); });
    await waitFor(() => expect(profileGets(f)).toBe(1));
    await settle();
    expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' });

    f.profileDown(false);
    await act(async () => { await session.coordinator.refresh(); });
    await waitFor(() => expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'en' }));
  });

  it('with quick add busy, a save of language and week start queues the week start only and answers busy', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    const session = await signedIn(f);
    act(() => { setQuickAddChrome(quickAddChrome.en); openQuickAdd(); });
    try {
      expect(await session.savePreferences!({ language: 'it', weekStart: 'sunday' })).toBe('busy');
    } finally { act(() => { closeQuickAdd(); setQuickAddChrome(null); }); }
    expect(await queuedProfilePreferences(session.db)).toEqual({ week_start: 'sunday' });
    expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'en' });
    expect(publishedRegion()).toMatchObject({ weekStart: 'sunday' });
  });

  it("learnLocale's deferred busy re-run, with a row queued by then, leaves the queued language", async () => {
    const f = await fixture(true);
    f.values.set('locale-7', italian);
    f.speak('en');
    f.online();
    f.holdProfile();
    const session = await signedIn(f);
    act(() => { setQuickAddChrome(quickAddChrome.en); openQuickAdd(); });
    try {
      // The refresh lands with nothing queued, and defers its remount to `en` behind the box.
      await act(async () => { f.releaseProfile(); });
      await waitFor(() => expect(held(f).locale).toBe('en'));
      expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' });
      await saveProfilePreferences(session.db, { language: 'it' });
    } finally { act(() => { closeQuickAdd(); setQuickAddChrome(null); }); }
    await settle();
    expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' });
  });

  it('heldProfile() survives a fresh runtime over the same vault, a launch refresh and a save', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.speak('en');
    f.region('sunday', '12h');
    f.online();
    const first = await signedIn(f);
    await waitFor(() => expect(kept(f)).toMatchObject({ id: 7, week_start: 'sunday' }));
    await settle();
    expect(await first.heldProfile!()).toMatchObject({ id: 7, name: 'Person 7', weekStart: 'sunday', timeFormat: '12h', clock: '12h' });

    const g = await fixture(true);
    g.values.set('locale-7', f.values.get('locale-7')!);
    g.values.set('profile-7', f.values.get('profile-7')!);
    const session = await signedIn(g);
    expect(await session.heldProfile!()).toMatchObject({ id: 7, name: 'Person 7', email: 'fixture@example.test', languages: ['en', 'es', 'it'], weekStart: 'sunday', clock: '12h' });
    expect(await session.savePreferences!({ language: 'it', timeFormat: '24h' })).toBe('switched');
    expect(held(g).locale).toBe('it');
    expect(await session.heldProfile!()).toMatchObject({ id: 7, name: 'Person 7' });
    expect(g.fetcher).not.toHaveBeenCalled();
  });

  it('a second identical profile answer writes nothing to the vault', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.speak('en');
    const session = await signedIn(f);
    await session.transport!({ path: '/api/v1/profile', method: 'GET', headers: {} });
    await waitFor(() => expect(kept(f)).toMatchObject({ id: 7 }));
    await settle();
    f.saves.length = 0;
    await session.transport!({ path: '/api/v1/profile', method: 'GET', headers: {} });
    await settle();
    expect(f.saves).toEqual([]);
  });

  // keyring's windows-native `set_password` stores UTF-16: two bytes per code unit, 2560 bytes = 1280 units.
  // A JS string's length counts UTF-16 code units. An entry over the cap fails, and the failure is swallowed.
  const WINDOWS_CAP = 1280;

  it("keeps locale-{id} with every shipped language plus seven regional ones under Windows' credential cap", async () => {
    // Every lang/ directory (all of them ship), named natively as `Locales::name()` does,
    // plus `dev-docs/2026-10-04-regional-language-locales.md`'s seven. vitest runs from apps/desktop.
    const root = join(process.cwd(), '../..');
    const tags = readdirSync(join(root, 'lang'), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
    const source = readFileSync(join(root, 'app/Support/Locales.php'), 'utf8');
    const map = source.slice(source.indexOf('public static function name('));
    const native: Record<string, string> = {};
    for (const [, tag, name] of map.matchAll(/'([\w-]+)' => '([^']+)'/g)) native[tag] ??= name;
    expect(tags.length).toBeGreaterThanOrEqual(25);
    expect(tags.every(tag => native[tag] !== undefined)).toBe(true);
    const regional = { lb: 'Lëtzebuergesch', ca: 'Català', gl: 'Galego', 'oc-provenc': 'Provençau', nap: 'Napulitano', scn: 'Sicilianu', sc: 'Sardu' };
    const names = { ...Object.fromEntries(tags.map(tag => [tag, native[tag]])), ...regional };

    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.speak('oc-provenc');
    f.languages({ languages: Object.keys(names), language_names: names });
    f.region('saturday', '12h');
    f.online();
    await signedIn(f);
    await waitFor(() => expect(held(f)).toMatchObject({ locale: 'oc-provenc', weekStart: 'saturday' }));
    await settle();
    expect(held(f).languages).toEqual(Object.keys(names));
    expect(held(f)).not.toHaveProperty('profile');
    // Measured 2026-10-04: 856 units.
    expect(f.values.get('locale-7')!.length).toBeLessThan(WINDOWS_CAP);
  });

  it("keeps profile-{id} for the longest identity the server accepts under Windows' credential cap", async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.speak('en');
    // 191 code points (`max:191`), each outside the BMP: two UTF-16 units apiece, as long as a JSON-escaped quote.
    const name = '𝔐'.repeat(191);
    // RFC 5321's 254, `max:64` for the handle, the longest IANA zone name.
    f.person({ name, initials: '𝔐𝔐', email: `${'m'.repeat(64)}@${'d'.repeat(184)}.test`, username: 'u'.repeat(64), language: 'zh-Hans', timezone: 'America/Argentina/ComodRivadavia', timezone_auto: false, has_photo: true, week_start: 'saturday', time_format: 'auto' });
    f.online();
    await signedIn(f);
    await waitFor(() => expect(kept(f)).toMatchObject({ name, username: 'u'.repeat(64) }));
    expect((kept(f)!.email as string).length).toBe(254);
    // Measured 2026-10-04: 912 units.
    expect(f.values.get('profile-7')!.length).toBeLessThan(WINDOWS_CAP);
  });

  it('a sign-in keeps the profile: a fresh runtime over the same vault, offline, draws it', async () => {
    const f = await fixture();
    f.speak('en');
    f.region('sunday', '12h');
    await f.runtime.start();
    await act(async () => { f.pair(); });
    await waitFor(() => expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', session: { kind: 'signed-in' } }));

    const g = await fixture(true);
    for (const key of ['locale-7', 'profile-7']) g.values.set(key, f.values.get(key)!);
    const session = await signedIn(g);
    expect(await session.heldProfile!()).toMatchObject({ id: 7, name: 'Person 7', email: 'fixture@example.test', weekStart: 'sunday', clock: '12h' });
    expect(g.fetcher).not.toHaveBeenCalled();
  });

  it('an offline switch deferred by a quick add that opened under it applies once the box lets go', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    const session = await signedIn(f);
    setQuickAddChrome(quickAddChrome.en);
    // The box opens while the switch flushes the post-its: the remount waits for it.
    const off = beforeQuit(async () => { openQuickAdd(); });
    try {
      expect(await session.switchLocale!('it')).toBe('switched');
    } finally { off(); }
    expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'en' });
    expect(await queuedProfilePreferences(session.db)).toEqual({ language: 'it' });
    act(() => { closeQuickAdd(); setQuickAddChrome(null); });
    await waitFor(() => expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' }));
  });

  it("a slow launch refresh landing after a save's drain and re-learn does not put the old language back", async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.speak('en');
    f.online();
    f.holdNextProfile();
    const session = await signedIn(f);
    await waitFor(() => expect(profileGets(f)).toBe(1));
    expect(await session.switchLocale!('it')).toBe('switched');
    // The drain delivered the row; the server now says `it`, and the re-learn hears it.
    await session.db.run("delete from queue where type = 'profile.preferences'");
    f.speak('it');
    await act(async () => { await session.coordinator.refresh(); });
    await waitFor(() => expect(profileGets(f)).toBe(2));
    await settle();
    // The launch GET, read before the command applied, answers last.
    f.speak('en');
    await act(async () => { f.releaseProfile(); });
    await settle();
    expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', locale: 'it' });
    expect(held(f).locale).toBe('it');
  });
});

// plan `dev-docs/2026-10-12-customisable-sidebar.md` §4: the sidebar layout is learned from the profile READ.
describe('the sidebar layout learned from the profile read', () => {
  const english = JSON.stringify({ locale: 'en', languages: ['en', 'es', 'it'], language_names: { en: 'English', es: 'Español', it: 'Italiano' } });
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  const profileGets = (f: Awaited<ReturnType<typeof fixture>>) => vi.mocked(f.fetcher).mock.calls.filter(([url, init]) => String(url).endsWith('/api/v1/profile') && (init?.method ?? 'GET') === 'GET').length;
  const mine = { order: ['plan', 'notes', 'spaces', 'focus', 'habits'], more: ['habits'] };
  const theirs = { order: ['notes', 'spaces', 'plan', 'focus', 'habits'], more: ['focus'] };

  it('learns the layout the profile carries, and forgets it when the server holds none', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.person({ rail_layout: mine });
    f.online();
    const session = await signedIn(f);
    await waitFor(async () => expect(await railLayoutOf(session.db)).toEqual(mine));

    f.person({ rail_layout: null });
    await act(async () => { await session.transport!({ path: '/api/v1/profile', method: 'GET', headers: {} }); });
    await waitFor(async () => expect(await railLayoutOf(session.db)).toBeNull());
  });

  it('keeps what it knows when an older server sends no key at all', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.online();
    const session = await signedIn(f);
    await waitFor(() => expect(profileGets(f)).toBe(1));
    await settle();
    await rememberRailLayout(session.db, mine);
    await act(async () => { await session.transport!({ path: '/api/v1/profile', method: 'GET', headers: {} }); });
    expect(profileGets(f)).toBe(2);
    await settle();
    expect(await railLayoutOf(session.db)).toEqual(mine);
  });

  it('hears another device\'s change once the queue lets go, at most once a minute, without a relaunch', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.online();
    const session = await signedIn(f);
    await waitFor(() => expect(profileGets(f)).toBe(1));
    await settle();
    expect(await railLayoutOf(session.db)).toBeNull();

    // Saved on the web: no pull reads the profile, the idle glance does.
    f.person({ rail_layout: theirs });
    await act(async () => { await session.coordinator.refresh(); });
    await waitFor(async () => expect(await railLayoutOf(session.db)).toEqual(theirs));

    const asked = profileGets(f);
    await act(async () => { await session.coordinator.refresh(); });
    await settle();
    expect(profileGets(f)).toBe(asked);
  });

  it('learns the layout at a fresh sign-in, whose own profile read ran before the account was active', async () => {
    const f = await fixture();
    f.online();
    f.person({ rail_layout: mine });
    await f.runtime.start();
    f.pair();
    await waitFor(() => expect(f.runtime.getSnapshot()).toMatchObject({ kind: 'ready', session: { kind: 'signed-in' } }));
    const state = f.runtime.getSnapshot();
    if (state.kind !== 'ready' || state.session.kind !== 'signed-in') throw new Error('not activated');
    const session = state.session;
    await act(async () => { await session.coordinator.refresh(); });
    await waitFor(async () => expect(await railLayoutOf(session.db)).toEqual(mine));
  });

  it('does not overwrite a layout still queued: the server has not heard it yet', async () => {
    const f = await fixture(true);
    f.values.set('locale-7', english);
    f.person({ rail_layout: theirs });
    f.online();
    f.holdNextProfile();
    const session = await signedIn(f);
    await waitFor(() => expect(profileGets(f)).toBe(1));
    await rememberRailLayout(session.db, mine);
    await saveProfilePreferences(session.db, { railLayout: mine });
    await act(async () => { f.releaseProfile(); });
    await settle();
    expect(await queuedProfilePreferences(session.db)).toEqual({ rail_layout: mine });
    expect(await railLayoutOf(session.db)).toEqual(mine);
  });
});

// security audit `desktop-deeplink-pair-silent-account-switch`: the REAL session and handoff,
// so the pair link goes through `session.ts`'s gate and `importPairing`'s vault write.
describe('an OS-delivered piju://pair link', () => {
  const link = (id: number) => `piju://pair?url=https%3A%2F%2Fweb.piju.app&token=${id}%7C${'b'.repeat(40)}`;
  function wire(f: Awaited<ReturnType<typeof fixture>>) {
    let deliver: (urls: string[]) => Promise<void> = async () => undefined;
    const session = composeDesktopSession(browserHandoff({
      baseUrl: 'https://fixture.invalid', profileId: 'desktop', deviceName: 'PiJu Desktop', fetch: f.fetcher,
      vault: { load: async id => f.values.get(id) ?? null, save: async (id, value) => { f.saves.push(id); f.values.set(id, value); }, remove: async id => { f.values.delete(id); } },
      openBrowser: async () => undefined, randomBytes: length => new Uint8Array(length), sha256: async value => value,
    }), { current: async () => [], onOpenUrls: async handler => { deliver = handler; return () => undefined; } });
    f.handoff.listen.mockImplementation(((...args: Parameters<typeof session.listen>) => session.listen(...args)) as never);
    return (id: number) => act(async () => { await deliver([link(id)]); await f.runtime.start(); });
  }
  const profileOf = (f: Awaited<ReturnType<typeof fixture>>) => {
    const state = f.runtime.getSnapshot();
    return state.kind === 'ready' && state.session.kind === 'signed-in' ? state.session.accountLabel : state.kind === 'ready' ? state.session.kind : state.kind;
  };

  it('never replaces the signed-in account, and leaves nothing in the pending slot', async () => {
    const f = await fixture(true);
    const send = wire(f);
    await f.runtime.start();
    expect(profileOf(f)).toBe('Person 7');
    await send(9);
    await f.runtime.start();
    expect(profileOf(f)).toBe('Person 7');
    expect(f.values.has('desktop')).toBe(false);
    expect(f.saves).not.toContain('desktop');
    expect(f.values.has('account-9')).toBe(false);
    expect(JSON.parse(f.values.get('desktop-active')!).id).toBe(7);
  });

  it('pairs from the signed-out screen', async () => {
    const f = await fixture();
    const send = wire(f);
    await f.runtime.start();
    expect(profileOf(f)).toBe('signed-out');
    await send(7);
    await waitFor(() => expect(profileOf(f)).toBe('Person 7'));
    expect(f.values.get('account-7')).toBe(`7|${'b'.repeat(40)}`);
  });

  it('is dropped while no signed-out screen is up, even with no account open', async () => {
    const f = await fixture(true);
    const send = wire(f);
    f.failMigration();
    await f.runtime.start();
    expect(profileOf(f)).toBe('failed');
    await send(9);
    expect(profileOf(f)).toBe('failed');
    expect(f.saves).not.toContain('desktop');
    expect(f.values.has('account-9')).toBe(false);
  });
});
