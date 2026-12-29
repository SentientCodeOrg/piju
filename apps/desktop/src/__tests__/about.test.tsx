import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { nativeUpdatePort } from '../platform/updater';
import '../../../../resources/js/lang/en.js';

/** The About window owns the updater; main is played by the test, and only ever answers the hold. */
type Sent = { title?: string; installed?: boolean; token?: string };
const sent = vi.hoisted(() => [] as { event: string; payload: Sent }[]);
const native = vi.hoisted(() => ({ installed: false }));
const heard = vi.hoisted(() => new Map<string, (event: { payload: unknown }) => unknown>());
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: async (command: string, args?: { event: string; payload: Sent }) => {
    if (command === 'release_metadata') return { version: '1.0.0', deviceName: 'PiJu Desktop', localDataBytes: 2048, enabled: true, installed: native.installed };
    if (command.startsWith('release_')) { sent.push({ event: command, payload: {} }); return; }
    expect(command).toBe('about_emit');
    sent.push({ event: args!.event, payload: args!.payload });
  },
}));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (event: string, handler: (event: { payload: unknown }) => unknown) => { heard.set(event, handler); return () => {}; },
  emit: async () => {},
}));

const said = () => sent.map(one => one.event);
const candidate = (log: string[]) => ({ version: '2.0.0', notes: '- One\n- Two', async download() { log.push('download'); }, async install() { log.push('install'); }, async close() {} });
const asked = () => sent.findLast(one => one.event === 'about:hold')?.payload.token;
const reply = (ok: boolean, token = asked()) => act(() => { heard.get('about:hold-reply')!({ payload: { ok, token } }); });
/** Main refuses every ask, for as long as the window keeps asking. Call before the click. */
async function refuseThroughout() {
  await waitFor(() => expect(said()).toContain('about:hold'));
  for (let waited = 0; waited <= about.HOLD_RETRY_MS; waited += 1_000) {
    reply(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  }
}
let updater: typeof import('../about')['updater'];
let about: typeof import('../about');

beforeAll(async () => {
  document.body.innerHTML = '<div id="root"></div>';
  about = await import('../about');
  updater = about.updater;
  await about.started;
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); sent.length = 0; });

it('reads the release metadata itself, titles itself, and asks main for nothing until an install', async () => {
  expect(await screen.findByText('Version 1.0.0')).toBeTruthy();
  expect(screen.getByText('PiJu Desktop')).toBeTruthy();
  expect(sent.find(one => one.event === 'about:title')?.payload.title).toBe('About PiJu');
  expect(said().filter(event => event === 'about:hold')).toEqual([]);
});

it('checks by itself, on the button and on main\'s about:check', async () => {
  const check = vi.spyOn(nativeUpdatePort, 'check').mockResolvedValue(candidate([]));
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
  expect(await screen.findByRole('button', { name: 'Update and restart' })).toBeTruthy();
  expect(screen.getByText('Two').closest('ul')?.children.length).toBe(2);
  act(() => { heard.get('about:check')!({ payload: null }); });
  await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
});

it('in update mode confirms the update, and Not now closes the window', async () => {
  vi.spyOn(nativeUpdatePort, 'check').mockResolvedValue(candidate([]));
  await act(async () => { heard.get('about:update')!({ payload: null }); });
  expect(await screen.findByText('PiJu 2.0.0 is ready. PiJu will download it, install it and restart.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
  expect(said().at(-1)).toBe('about:close');
});

it('shows the deferred message and installs nothing when main refuses the hold', async () => {
  const log: string[] = [];
  const restart = vi.spyOn(nativeUpdatePort, 'restart').mockResolvedValue();
  vi.spyOn(nativeUpdatePort, 'check').mockResolvedValue(candidate(log));
  await act(async () => { await updater.check(); });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Update and restart' }));
  await refuseThroughout();
  expect(await screen.findByText('Finish migration or sync, then try installing again.')).toBeTruthy();
  expect(log).toEqual(['download']);
  expect(restart).not.toHaveBeenCalled();
});

it('treats a main that never answers as a failure, and releases what it might have granted', async () => {
  vi.spyOn(nativeUpdatePort, 'check').mockResolvedValue(candidate([]));
  await act(async () => { await updater.check(); });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Update and restart' }));
  await vi.waitFor(() => expect(said()).toContain('about:hold'));
  await act(async () => { await vi.advanceTimersByTimeAsync(about.HOLD_TIMEOUT_MS + 10); });
  expect(await screen.findByText('The update could not be completed. Try again.')).toBeTruthy();
  expect(sent.at(-1)).toEqual({ event: 'about:installed', payload: { installed: false, token: asked() } });
});

it('Update and restart holds through main, installs, reports it and restarts without another click', async () => {
  const log: string[] = [];
  vi.spyOn(nativeUpdatePort, 'check').mockResolvedValue(candidate(log));
  await act(async () => { await updater.check(); });
  fireEvent.click(await screen.findByRole('button', { name: 'Update and restart' }));
  await waitFor(() => expect(said()).toContain('about:hold'));
  expect(log).toEqual(['download']);
  // Another request's reply is not this one's.
  reply(true, 'stale');
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(log).toEqual(['download']);
  reply(true);
  await waitFor(() => expect(log).toEqual(['download', 'install']));
  await waitFor(() => expect(sent.find(one => one.event === 'about:installed')?.payload).toEqual({ installed: true, token: asked() }));
  // No second click: the restart follows the install — but only after main answers `about:restart`.
  await waitFor(() => expect(said()).toContain('about:restart'));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(said()).not.toContain('release_restart');
  const restartToken = sent.findLast(one => one.event === 'about:restart')!.payload.token;
  await act(async () => { heard.get('about:restart-reply')!({ payload: { token: 'stale' } }); });
  expect(said()).not.toContain('release_restart');
  await act(async () => { heard.get('about:restart-reply')!({ payload: { token: restartToken } }); });
  await waitFor(() => expect(said()).toContain('release_restart'));
  expect(said().indexOf('about:installed')).toBeLessThan(said().indexOf('release_restart'));
  expect(sent.find(one => one.event === 'about:checked')?.payload).toEqual({ version: '2.0.0', urgent: false });
});

it('closes itself on Escape', () => {
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(said().at(-1)).toBe('about:close');
});

it('opens on the restart when Rust says an update is already installed, and checks nothing', async () => {
  native.installed = true;
  vi.resetModules();
  const check = vi.spyOn((await import('../platform/updater')).nativeUpdatePort, 'check');
  document.body.innerHTML = '<div id="root"></div>';
  history.replaceState(null, '', '?check=1');
  try {
    await (await import('../about')).started;
    expect(await screen.findByRole('button', { name: 'Restart PiJu' })).toBeTruthy();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(check).not.toHaveBeenCalled();
  } finally { native.installed = false; history.replaceState(null, '', location.pathname); }
});

/** A window built afresh (its own module state), over the same mocked IPC. */
async function freshAbout(search: string, before: (port: typeof nativeUpdatePort) => void = () => {}) {
  vi.resetModules();
  const port = (await import('../platform/updater')).nativeUpdatePort;
  before(port);
  document.body.innerHTML = '<div id="root"></div>';
  history.replaceState(null, '', search);
  const module = await import('../about');
  await module.started;
  return { port, module };
}

it('asks again while main syncs, and installs once it grants, with no second click', async () => {
  const log: string[] = [];
  const { port, module } = await freshAbout('');
  vi.spyOn(port, 'restart').mockResolvedValue();
  vi.spyOn(port, 'check').mockResolvedValue(candidate(log));
  await act(async () => { await module.updater.check(); });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Update and restart' }));
  await waitFor(() => expect(said()).toContain('about:hold'));
  const first = asked();
  reply(false);
  expect(screen.getByText('Installing update…')).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  await waitFor(() => expect(asked()).not.toBe(first));
  reply(true);
  await waitFor(() => expect(log).toEqual(['download', 'install']));
});

it('a window built with ?update=1 checks, then confirms with Update and restart and Not now', async () => {
  let check!: ReturnType<typeof vi.spyOn>;
  try {
    await freshAbout('?update=1', port => { check = vi.spyOn(port, 'check').mockResolvedValue(candidate([])); });
    expect(await screen.findByText('PiJu 2.0.0 is ready. PiJu will download it, install it and restart.')).toBeTruthy();
    expect(check).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Update and restart' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
  } finally { history.replaceState(null, '', location.pathname); }
});

it('Not now is also offered when the update is deferred or failed', async () => {
  const { port, module } = await freshAbout('?update=1');
  vi.spyOn(port, 'check').mockResolvedValue(candidate([]));
  await act(async () => { await module.updater.check(); });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Update and restart' }));
  await refuseThroughout();
  await screen.findByText('Finish migration or sync, then try installing again.');
  expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
  vi.spyOn(port, 'check').mockRejectedValue(new Error('offline'));
  await act(async () => { await module.updater.check(); });
  await screen.findByRole('alert');
  expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
  history.replaceState(null, '', location.pathname);
});

it('restarts after 5 s when main never answers, and a rejected restart offers Restart PiJu', async () => {
  const { port, module } = await freshAbout('');
  vi.spyOn(port, 'check').mockResolvedValue(candidate([]));
  const restart = vi.spyOn(port, 'restart').mockRejectedValue(new Error('no'));
  await act(async () => { await module.updater.check(); });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Update and restart' }));
  await vi.waitFor(() => expect(said()).toContain('about:hold'));
  reply(true);
  await vi.waitFor(() => expect(said()).toContain('about:restart'));
  expect(restart).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(module.RESTART_TIMEOUT_MS + 10); });
  await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1));
  expect(await screen.findByRole('button', { name: 'Restart PiJu' })).toBeTruthy();
  expect(screen.getByText(/Restart could not be completed/).getAttribute('role')).toBe('alert');
});

it('tells main an urgent check found an urgent release, and says so in the window', async () => {
  const { port, module } = await freshAbout('');
  vi.spyOn(port, 'check').mockResolvedValue({ ...candidate([]), urgent: true });
  await act(async () => { await module.updater.check(); });
  expect(await screen.findByText('PiJu 2.0.0 fixes a security issue or a serious bug. Please update now.')).toBeTruthy();
  await waitFor(() => expect(sent.findLast(one => one.event === 'about:checked')?.payload).toEqual({ version: '2.0.0', urgent: true }));
});
