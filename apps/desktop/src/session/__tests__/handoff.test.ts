import { describe, expect, it, vi } from 'vitest';

import { browserHandoff, handoffCode } from '../handoff';

const TOKEN = `7|${'A1b2C3d4E5f6G7h8I9j0'.repeat(2)}`;
const CODE = 'a'.repeat(64);

function handoff() {
  const fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, token: TOKEN }),
  });
  const vault = {
    load: vi.fn().mockResolvedValue(null),
    save: vi.fn().mockResolvedValue(undefined),
    remove: vi.fn().mockResolvedValue(undefined),
  };
  const openBrowser = vi.fn().mockResolvedValue(undefined);

  return {
    fetch,
    vault,
    openBrowser,
    session: browserHandoff({
      baseUrl: 'https://web.piju.test',
      profileId: 'desktop',
      deviceName: 'PiJu Desktop',
      fetch,
      vault,
      openBrowser,
      randomBytes: (length) => Uint8Array.from({ length }, (_value, index) => index),
      sha256: async () => 'the-pkce-challenge',
    }),
  };
}

describe('the desktop browser handoff', () => {
  it('exchanges a deep-link code with the verifier it generated', async () => {
    // Removing the saved verifier, or sending a code in its place, would turn
    // the custom-scheme redirect into a bearer credential.
    const { fetch, vault, session } = handoff();

    await session.beginBrowserSignIn();
    await session.redeemHandoff(CODE);

    expect(fetch).toHaveBeenCalledWith(
      'https://web.piju.test/api/v1/tokens/exchange',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('code_verifier'),
      }),
    );
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({
      code: CODE,
      device_name: 'PiJu Desktop',
    });
    expect(vault.save).toHaveBeenCalledWith('desktop', TOKEN);
  });

  it('calls the injected browser fetch without rebinding its Window receiver', async () => {
    const { fetch, vault, session } = handoff();
    // Real Window.fetch rejects an arbitrary object as `this`; arrow mocks
    // hid this failure even though no exchange request ever left the webview.
    fetch.mockImplementation(function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve({ ok: true, json: async () => ({ success: true, token: TOKEN }) });
    });
    await session.beginBrowserSignIn();
    await session.redeemHandoff(CODE);
    expect(vault.save).toHaveBeenCalledWith('desktop', TOKEN);
  });

  it('opens only the existing app handoff with its PKCE challenge', async () => {
    // A changed path or a missing challenge would either create a second auth
    // door or make the deep-link code redeemable by another application.
    const { openBrowser, session } = handoff();

    await session.beginBrowserSignIn('google');

    expect(openBrowser).toHaveBeenCalledWith(
      'https://web.piju.test/login/app?code_challenge=the-pkce-challenge&provider=google',
    );
  });

  it('uses the dedicated Dev callback without accepting the release scheme', async () => {
    const { openBrowser } = handoff();
    const dev = browserHandoff({
      baseUrl: 'https://web.piju.test', profileId: 'desktop', deviceName: 'PiJu Dev',
      fetch: vi.fn(), vault: { load: vi.fn(), save: vi.fn(), remove: vi.fn() }, openBrowser,
      randomBytes: (length) => new Uint8Array(length), sha256: async () => 'challenge', dev: true,
    });
    await dev.beginBrowserSignIn();
    expect(openBrowser).toHaveBeenCalledWith('https://web.piju.test/login/app/dev?code_challenge=challenge');
    expect(handoffCode(new URL(`piju-dev://auth?code=${CODE}`), true)).toBe(CODE);
    expect(() => handoffCode(new URL(`piju://auth?code=${CODE}`), true)).toThrow('unusable handoff');
  });

  it('rejects a deep link whose host or code is malformed', () => {
    expect(() => handoffCode(new URL('piju://pair?token=x'))).toThrow('unusable handoff');
    expect(() => handoffCode(new URL('piju://auth?code=short'))).toThrow('unusable handoff');
    expect(() => handoffCode(new URL(`piju://auth?code=${CODE}&next=elsewhere`))).toThrow('unusable handoff');
  });

  it('spends the verifier when the exchange response cannot be read', async () => {
    // Retaining it after a terminal response gives an intercepted code another
    // chance to be exchanged if a malformed server body reaches this client.
    const { fetch, session } = handoff();
    fetch.mockResolvedValue({ ok: true, json: async () => { throw new Error('not JSON'); } });

    await session.beginBrowserSignIn();
    await expect(session.redeemHandoff(CODE)).rejects.toThrow('unusable handoff');
    await expect(session.redeemHandoff(CODE)).rejects.toThrow('unusable handoff');

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('spends the verifier when a locally malformed code is refused', async () => {
    // A malformed callback is terminal too. Leaving the verifier in memory
    // would let a later code reuse a browser flow the app already refused.
    const { fetch, session } = handoff();

    await session.beginBrowserSignIn();
    await expect(session.redeemHandoff('not-a-server-code')).rejects.toThrow('unusable handoff');
    await expect(session.redeemHandoff(CODE)).rejects.toThrow('unusable handoff');

    expect(fetch).not.toHaveBeenCalled();
  });

  it('spends the verifier when the exchange payload is unusable', async () => {
    // A success response without a valid token is as terminal as an explicit
    // refusal; retrying with its verifier would weaken the PKCE boundary.
    const { fetch, session } = handoff();
    fetch.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });

    await session.beginBrowserSignIn();
    await expect(session.redeemHandoff(CODE)).rejects.toThrow('unusable handoff');
    await expect(session.redeemHandoff(CODE)).rejects.toThrow('unusable handoff');

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('spends the verifier when the vault rejects the exchanged credential', async () => {
    // The OS vault is the final exchange boundary; its error must not leave the
    // verifier alive in memory for a second submission of this code.
    const { fetch, vault, session } = handoff();
    vault.save.mockRejectedValue(new Error('vault unavailable'));

    await session.beginBrowserSignIn();
    await expect(session.redeemHandoff(CODE)).rejects.toThrow('vault unavailable');
    await expect(session.redeemHandoff(CODE)).rejects.toThrow('unusable handoff');

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('imports a pairing link through the credential vault', async () => {
    // Saving a pairing token anywhere else would put a bearer credential in
    // the local SQLite database or a rendered component's state.
    const { vault, session } = handoff();

    await session.importPairing(`piju://pair?token=${encodeURIComponent(TOKEN)}`);

    expect(vault.save).toHaveBeenCalledWith('desktop', TOKEN);
  });

  it('removes the credential from the vault on sign out', async () => {
    // A local sign-out that leaves the vault entry lets a future launch silently
    // recover the credential it claimed to forget.
    const { vault, session } = handoff();

    await session.signOut();

    expect(vault.remove).toHaveBeenCalledWith('desktop');
  });
});
