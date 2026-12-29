import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AboutView, UpdateNotice, releaseEntry, releaseNoteItems } from '../ReleasePanel';
import { DesktopUpdater, type UpdateState } from '../../platform/updater';
import '../../../../../resources/js/lang/en.js';

afterEach(cleanup);
const metadata = { version: '1.0.0', deviceName: 'PiJu Desktop', localDataBytes: 1024, enabled: true };
const draw = (update: UpdateState, on: { check(): void; install(): void; restart(): void }, meta = metadata) =>
  <AboutView update={update} metadata={meta} onCheck={on.check} onInstall={on.install} onRestart={on.restart} />;
const noop = { check: () => {}, install: () => {}, restart: () => {} };

it('draws the mark, the version and the device details, and sends each intent', () => {
  const said: string[] = [];
  const on = { check: () => said.push('check'), install: () => said.push('install'), restart: () => said.push('restart') };
  const { rerender } = render(draw({ kind: 'idle' }, on));
  expect(screen.getByRole('heading', { name: 'PiJu' })).toBeTruthy();
  expect(screen.getByText('Version 1.0.0')).toBeTruthy();
  expect(screen.getByText('1.0 KB')).toBeTruthy();
  expect(screen.queryByText('Account')).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  rerender(draw({ kind: 'available', version: '1.2.3', notes: '- Fixed offline sync' }, on));
  expect(screen.getByText('Fixed offline sync').closest('li')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Update and restart' }));
  rerender(draw({ kind: 'installed' }, on));
  fireEvent.click(screen.getByRole('button', { name: 'Restart PiJu' }));
  expect(said).toEqual(['check', 'install', 'restart']);
});

it('in update mode confirms with one primary button and a Not now, and shows no second install button', () => {
  const said: string[] = [];
  render(<AboutView update={{ kind: 'available', version: '2.0.0' }} metadata={metadata} confirm onCheck={noop.check}
    onInstall={() => said.push('install')} onRestart={noop.restart} onDismiss={() => said.push('dismiss')} />);
  expect(screen.getByText('PiJu 2.0.0 is ready. PiJu will download it, install it and restart.')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Update and restart' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Update and restart' }));
  fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
  expect(said).toEqual(['install', 'dismiss']);
});

it('says updates need a signed build, and cannot be checked, when they are not enabled', () => {
  render(draw({ kind: 'idle' }, noop, { ...metadata, enabled: false }));
  expect(screen.getByText('Updates are available in signed release builds.')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Check for updates' }) as HTMLButtonElement).disabled).toBe(true);
});

it('joins the changelog\'s hard-wrapped lines back into one item per bullet', () => {
  expect(releaseNoteItems('- My tasks list: the bar stays pinned,\n  and its menus open upward.\n- Filter by kind.\n')).toEqual([
    'My tasks list: the bar stays pinned, and its menus open upward.',
    'Filter by kind.',
  ]);
});

it('a background check that fails stays silent, and one that finds a version offers a dismissable notice', async () => {
  localStorage.clear();
  let fail = true;
  const updater = new DesktopUpdater({
    async check() { if (fail) throw new Error('offline'); return { version: '1.2.3', notes: null, async download() {}, async install() {}, async close() {} }; },
    async restart() {},
  }, () => ({ migrating: false, syncing: false }), work => work());
  await updater.check(true);
  expect(updater.state.kind).toBe('idle');

  let viewed = false;
  render(<UpdateNotice updater={updater} hidden={false} onView={() => { viewed = true; }} />);
  fail = false;
  await updater.check(true);
  expect(await screen.findByText('PiJu 1.2.3 is available.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'View update' }));
  expect(viewed).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByTestId('desktop-update-notice')).toBeNull();
  expect(localStorage.getItem('piju.update.dismissed')).toBe('1.2.3');
});

it('reads the running version\'s date and notes from the changelog', () => {
  const markdown = '## Unreleased\n\n## 0.1.4 - 2026-09-30\n\n- Background checks.\n\n## 0.1.3 - 2026-09-29\n\n- Older.\n';
  expect(releaseEntry(markdown, '0.1.4')).toEqual({ date: '2026-09-30', notes: '\n- Background checks.\n' });
  expect(releaseEntry(markdown, '9.9.9')).toBeNull();
});

it('shows the running release\'s date and notes from the bundled changelog', () => {
  render(draw({ kind: 'idle' }, noop, { ...metadata, version: '0.1.3' }));
  expect(screen.getByText(/Sep \d+, 2026 ·/)).toBeTruthy();
  expect(screen.getByText(/Filter tasks by kind/)).toBeTruthy();
});

it('shows a download as a bar and megabytes, not a byte count', () => {
  render(draw({ kind: 'downloading', bytes: 6_500_000, total: 19_347_315 }, noop));
  expect(screen.getByText('6.2 MB / 18.5 MB')).toBeTruthy();
  const bar = document.querySelector('progress')!;
  expect([bar.value, bar.max]).toEqual([6_500_000, 19_347_315]);
});

it('an urgent release draws a notice with no Close, even over an earlier dismissal of that version', async () => {
  localStorage.setItem('piju.update.dismissed', '1.2.4');
  const updater = new DesktopUpdater({
    async check() { return { version: '1.2.4', notes: null, urgent: true, async download() {}, async install() {}, async close() {} }; },
    async restart() {},
  }, () => ({ migrating: false, syncing: false }), work => work());
  render(<UpdateNotice updater={updater} hidden={false} onView={() => {}} />);
  await updater.check(true);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.getByText('PiJu 1.2.4 fixes a security issue or a serious bug. Please update now.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  expect(screen.getByRole('button', { name: 'View update' })).toBeTruthy();
  localStorage.clear();
});

it('reads an urgent heading\'s date without its marker', () => {
  expect(releaseEntry('## 0.1.30 - 2026-10-22 (urgent)\n\n- Fix.\n', '0.1.30')?.date).toBe('2026-10-22');
});
