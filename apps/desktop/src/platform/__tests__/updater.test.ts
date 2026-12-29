import { describe, expect, it } from 'vitest';
import { DesktopUpdater, type UpdatePort } from '../updater';

function fixture() {
  const events: string[] = [];
  const safety = { migrating: false, syncing: false };
  const port: UpdatePort = {
    async check() { events.push('check'); return { version: '1.2.3', async download(progress) { events.push('download'); progress(100, 100); }, async install() { events.push('install'); }, async close() {} }; },
    async restart() { events.push('restart'); },
  };
  const updater = new DesktopUpdater(port, () => safety, work => work());
  return { updater, safety, events, port };
}

describe('explicit desktop updates', () => {
  it('carries the feed\'s urgency, and another window\'s report can raise or drop it', async () => {
    const { updater, port } = fixture();
    const check = port.check;
    port.check = async () => ({ ...(await check())!, urgent: true });
    await updater.check(true);
    expect(updater.state).toEqual({ kind: 'available', version: '1.2.3', urgent: true });
    updater.observe('1.2.3', false);
    expect(updater.state).toEqual({ kind: 'available', version: '1.2.3' });
    updater.observe('1.2.3', true);
    expect(updater.state).toEqual({ kind: 'available', version: '1.2.3', urgent: true });
  });

  it('does nothing until explicitly checked and downloaded', async () => {
    const { updater, events } = fixture();
    expect(events).toEqual([]);
    await updater.check();
    expect(updater.state).toEqual({ kind: 'available', version: '1.2.3' });
    expect(events).toEqual(['check']);
  });

  it.each(['migrating', 'syncing'] as const)('defers install while %s and never installs later automatically', async flag => {
    const { updater, safety, events } = fixture();
    await updater.check();
    safety[flag] = true;
    expect(await updater.installWhenSafe()).toEqual({ installed: false });
    safety[flag] = false;
    expect(events).toEqual(['check']);
    expect(await updater.installWhenSafe()).toEqual({ installed: true });
    expect(events).toEqual(['check', 'download', 'install']);
    await updater.restart();
    expect(events.at(-1)).toBe('restart');
  });

  it('checks migration state again when a download finishes', async () => {
    const { updater, safety, port, events } = fixture();
    port.check = async () => ({ version: '1.2.3', async download() { safety.migrating = true; }, async install() { events.push('install'); }, async close() {} });
    await updater.check();
    expect(await updater.installWhenSafe()).toEqual({ installed: false });
    expect(events).not.toContain('install');
  });

  it('never exposes native error details and prevents restart before installation', async () => {
    const { updater, port, events } = fixture();
    port.check = async () => { throw new Error('Bearer top-secret'); };
    await updater.check();
    await updater.restart();
    expect(updater.state).toEqual({ kind: 'failed' });
    expect(events).toEqual([]);
  });

  it('does not download twice for concurrent clicks', async () => {
    const { updater, events } = fixture();
    await updater.check();
    await Promise.all([updater.installWhenSafe(), updater.installWhenSafe()]);
    expect(events).toEqual(['check', 'download', 'install']);
  });

  it('keeps restart available after a failed native restart', async () => {
    const { updater, port } = fixture();
    await updater.check();
    await updater.installWhenSafe();
    port.restart = async () => { throw new Error('native private details'); };
    await updater.restart();
    expect(updater.state).toEqual({ kind: 'restart-failed' });
  });

  it('requires a new explicit check after invalidating an in-flight download', async () => {
    const { updater, port, events } = fixture();
    let finish!: () => void;
    const download = new Promise<void>(resolve => { finish = resolve; });
    port.check = async () => ({ version: '1.2.3', async download() { await download; }, async install() { events.push('install'); }, async close() {} });
    await updater.check();
    const pending = updater.installWhenSafe();
    updater.invalidate();
    finish();
    expect(await pending).toEqual({ installed: false });
    expect(await updater.installWhenSafe()).toEqual({ installed: false });
    expect(events).toEqual([]);
    await updater.check();
    expect(await updater.installWhenSafe()).toEqual({ installed: true });
    expect(events).toEqual(['install']);
  });

  it('does not install if the session changes while waiting for the installation lease', async () => {
    const events: string[] = [];
    let releaseLease!: () => void;
    const lease = new Promise<void>(resolve => { releaseLease = resolve; });
    let enteredLease!: () => void;
    const entered = new Promise<void>(resolve => { enteredLease = resolve; });
    const updater = new DesktopUpdater({
      async check() { return { version: '1.2.3', async download() {}, async install() { events.push('install'); }, async close() {} }; },
      async restart() {},
    }, () => ({ migrating: false, syncing: false }), async work => {
      enteredLease();
      await lease;
      return work();
    });
    await updater.check();
    const pending = updater.installWhenSafe();
    await entered;
    updater.invalidate();
    releaseLease();
    expect(await pending).toEqual({ installed: false });
    expect(events).toEqual([]);
  });
});
