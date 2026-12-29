import { describe, expect, it, vi } from 'vitest';

import { composeDesktopSession, desktopSession } from '../session';
import { browserHandoff } from '../handoff';
import config from '../../../src-tauri/tauri.conf.json';
import devConfig from '../../../src-tauri/tauri.dev.conf.json';

vi.mock('../handoff', async importOriginal => ({
  ...await importOriginal<typeof import('../handoff')>(),
  browserHandoff: vi.fn(),
}));

const CODE = 'a'.repeat(64);
const PAIRING = `piju://pair?token=7%7C${'A1b2C3d4E5f6G7h8I9j0'.repeat(2)}`;

describe('the native deep-link session', () => {
  it('redeems current and later links without exposing their values to UI callbacks', async () => {
    // Dropping cold-start URLs or forwarding their code/token into a callback
    // would either strand a completed sign-in or leak a bearer credential to
    // React rather than the vault boundary.
    const handoff = {
      beginBrowserSignIn: vi.fn(),
      redeemHandoff: vi.fn().mockResolvedValue(undefined),
      importPairing: vi.fn().mockResolvedValue(undefined),
      signOut: vi.fn(),
    };
    const source = {
      current: vi.fn().mockResolvedValue([`piju://auth?code=${CODE}`, PAIRING, 'piju://wrong?x=1']),
      onOpenUrls: vi.fn().mockResolvedValue(() => undefined),
    };
    const signedIn = vi.fn();
    const failed = vi.fn();
    const session = composeDesktopSession(handoff, source);

    await session.listen(signedIn, failed, () => true);

    expect(handoff.redeemHandoff).toHaveBeenCalledWith(CODE);
    expect(handoff.importPairing).toHaveBeenCalledWith(PAIRING);
    expect(signedIn).toHaveBeenCalledTimes(2);
    expect(signedIn).toHaveBeenCalledWith();
    expect(failed).toHaveBeenCalledWith();

    const later = source.onOpenUrls.mock.calls[0][0] as (urls: string[]) => Promise<void>;
    await later([`piju://auth?code=${CODE}`]);

    expect(handoff.redeemHandoff).toHaveBeenCalledTimes(1);
    expect(signedIn).toHaveBeenCalledTimes(2);
  });
});

it('keeps the Dev bundle and browser callback separate from the release app', async () => {
  expect(devConfig.identifier).not.toBe(config.identifier);
  expect(devConfig.plugins['deep-link'].desktop.schemes).toEqual(['piju-dev']);
  const handoff = { beginBrowserSignIn: vi.fn(), redeemHandoff: vi.fn(), importPairing: vi.fn(), signOut: vi.fn() };
  const success = vi.fn();
  const failure = vi.fn();
  await composeDesktopSession(handoff, {
    current: async () => [`piju-dev://auth?code=${CODE}`, `piju://auth?code=${CODE}`],
    onOpenUrls: async () => () => undefined,
  }, true).listen(success, failure, () => false);
  expect(handoff.redeemHandoff).toHaveBeenCalledOnce();
  expect(success).toHaveBeenCalledOnce();
  expect(failure).toHaveBeenCalledOnce();
});


it('uses the canonical auth host directly, allowed by both native CSPs', () => {
  vi.mocked(browserHandoff).mockReturnValue({} as never);
  desktopSession();
  const options = vi.mocked(browserHandoff).mock.calls.at(-1)![0];
  expect(options.baseUrl).toBe('https://piju.app');
  for (const policy of [config.app.security.csp, config.app.security.devCsp]) {
    const connect = policy.split(';').find(part => part.trim().startsWith('connect-src'))!;
    expect(connect.split(/\s+/)).toContain(options.baseUrl);
  }
});

it('subscribes before reading startup links and only redeems an overlapping callback once', async () => {
  const handoff = { beginBrowserSignIn: vi.fn(), redeemHandoff: vi.fn(), importPairing: vi.fn(), signOut: vi.fn() };
  let receive: ((urls: string[]) => Promise<void>) | undefined;
  const stop = vi.fn();
  const links = {
    onOpenUrls: vi.fn(async (handler: typeof receive) => { receive = handler; return stop; }),
    current: vi.fn(async () => {
      expect(receive).toBeDefined();
      await receive!([`piju://auth?code=${CODE}`]);
      return [`piju://auth?code=${CODE}`];
    }),
  };
  const success = vi.fn();
  const failure = vi.fn();
  const unlisten = await composeDesktopSession(handoff, links).listen(success, failure, () => false);
  expect(handoff.redeemHandoff).toHaveBeenCalledTimes(1);
  expect(success).toHaveBeenCalledTimes(1);
  expect(failure).not.toHaveBeenCalled();
  unlisten();
  expect(stop).toHaveBeenCalledOnce();
});


it('lets a dev build join a local collaboration server (13720), and only the product socket host in release', () => {
  const connect = (policy: string) => policy.split(';').find(part => part.trim().startsWith('connect-src'))!.split(/\s+/);
  expect(connect(config.app.security.devCsp)).toEqual(expect.arrayContaining(['ws://localhost:13720', 'ws://127.0.0.1:13720', 'wss://web.piju.app']));
  expect(connect(config.app.security.csp).filter(source => source.startsWith('ws'))).toEqual(['wss://web.piju.app']);
});

it('allows cached preview reads through the scoped native asset protocol', () => {
  expect(config.app.security.assetProtocol.scope).toEqual(['$APPCACHE/attachments/*']);
  for (const policy of [config.app.security.csp, config.app.security.devCsp]) {
    const connect = policy.split(';').find(part => part.trim().startsWith('connect-src'))!;
    expect(connect.split(/\s+/)).toEqual(expect.arrayContaining(['asset:', 'http://asset.localhost']));
  }
});

it('leaves a note or task link to the item opener: no sign-in, no failure', async () => {
  const handoff = { beginBrowserSignIn: vi.fn(), redeemHandoff: vi.fn(), importPairing: vi.fn(), signOut: vi.fn() };
  const success = vi.fn();
  const failure = vi.fn();
  await composeDesktopSession(handoff, {
    current: async () => ['piju://note/3/14?p=account-1', 'piju://task/3/15'],
    onOpenUrls: async () => () => undefined,
  }).listen(success, failure, () => false);
  expect(success).not.toHaveBeenCalled();
  expect(failure).not.toHaveBeenCalled();
});

it('drops a pair link nobody asked for before it reaches the vault: no sign-in, no failure', async () => {
  // Any page or mail can open `piju://pair`; taking it while signed in would
  // swap the account for the link's own (login CSRF).
  const handoff = { beginBrowserSignIn: vi.fn(), redeemHandoff: vi.fn(), importPairing: vi.fn(), signOut: vi.fn() };
  const success = vi.fn();
  const failure = vi.fn();
  let expected = false;
  let later: ((urls: string[]) => Promise<void>) | undefined;
  await composeDesktopSession(handoff, {
    current: async () => [PAIRING],
    onOpenUrls: async handler => { later = handler; return () => undefined; },
  }).listen(success, failure, () => expected);
  expect(handoff.importPairing).not.toHaveBeenCalled();
  expect(success).not.toHaveBeenCalled();
  expect(failure).not.toHaveBeenCalled();
  expected = true;
  await later!([PAIRING.replace('7%7C', '8%7C')]);
  expect(handoff.importPairing).toHaveBeenCalledOnce();
  expect(success).toHaveBeenCalledOnce();
});

it('imports a pair link that was dropped earlier once pairing becomes expected', async () => {
  const handoff = { beginBrowserSignIn: vi.fn(), redeemHandoff: vi.fn(), importPairing: vi.fn().mockResolvedValue(undefined), signOut: vi.fn() };
  const success = vi.fn();
  let expected = false;
  let later: ((urls: string[]) => Promise<void>) | undefined;
  await composeDesktopSession(handoff, {
    current: async () => [],
    onOpenUrls: async handler => { later = handler; return () => undefined; },
  }).listen(success, vi.fn(), () => expected);
  await later!([PAIRING]);
  expect(handoff.importPairing).not.toHaveBeenCalled();
  expected = true;
  await later!([PAIRING]);
  await later!([PAIRING]);
  expect(handoff.importPairing).toHaveBeenCalledOnce();
  expect(success).toHaveBeenCalledOnce();
});
