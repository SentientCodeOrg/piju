/**
 * The sign-in ceremony: the four-way feature test, the base64url either side of
 * the authenticator, the `userHandle` that must stay null when the
 * authenticator sends none, and the difference between a cancelled ceremony and
 * a failed one.
 *
 * ⚠️ `navigator.credentials` IS MOCKED, not polyfilled — the same framing
 * `web/settings/leaves/__tests__/passkeys.test.ts` uses for the registration
 * twin. jsdom has no authenticator; what this file proves is the encoding
 * either side of one and what is posted where, which is exactly the half that
 * fails silently.
 *
 * ⚠️ AND THE `userHandle` CASE IS NOT AN EDGE CASE. The server passes it
 * straight to the ceremony's user-handle check: `''` is a handle that matches
 * nothing, `null` means "the authenticator did not say". `auth-passkey.js:128`
 * carried the same note, and the port is where it would have been lost.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canSignIn, fromBase64Url, signIn, toBase64Url } from '../passkeys';

const OPTIONS_URL = '/passkey/options';
const LOGIN_URL = '/passkey/login';

function secureContext(value: boolean): void {
  Object.defineProperty(window, 'isSecureContext', { value, configurable: true });
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="a-token">';
  secureContext(true);
  (window as unknown as Record<string, unknown>).PublicKeyCredential = function () {};
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (window as unknown as Record<string, unknown>).PublicKeyCredential;
  delete (navigator as unknown as Record<string, unknown>).credentials;
});

describe('the feature test', () => {
  it('is false outside a secure context, whatever else the browser has', () => {
    (navigator as unknown as Record<string, unknown>).credentials = { get: () => undefined };
    secureContext(false);

    expect(canSignIn()).toBe(false);
  });

  it('is false when the browser has no PublicKeyCredential', () => {
    (navigator as unknown as Record<string, unknown>).credentials = { get: () => undefined };
    delete (window as unknown as Record<string, unknown>).PublicKeyCredential;

    expect(canSignIn()).toBe(false);
  });

  it('is false when nothing can answer a challenge', () => {
    (navigator as unknown as Record<string, unknown>).credentials = {};

    expect(canSignIn()).toBe(false);
  });

  it('is true when all of them hold', () => {
    (navigator as unknown as Record<string, unknown>).credentials = { get: () => undefined };

    expect(canSignIn()).toBe(true);
  });
});

describe('base64url', () => {
  it('round-trips bytes through the -_ alphabet with no padding', () => {
    const bytes = new Uint8Array([251, 255, 190, 0, 1, 2]);
    const encoded = toBase64Url(bytes.buffer);

    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');
    expect(encoded).not.toContain('=');
    expect(Array.from(fromBase64Url(encoded))).toEqual(Array.from(bytes));
  });
});

/** An assertion shaped the way the browser hands one back. */
function assertion(userHandle: ArrayBuffer | null): Record<string, unknown> {
  return {
    id: 'credential-id',
    rawId: new Uint8Array([1, 2, 3]).buffer,
    type: 'public-key',
    response: {
      clientDataJSON: new Uint8Array([4, 5]).buffer,
      authenticatorData: new Uint8Array([6, 7]).buffer,
      signature: new Uint8Array([8, 9]).buffer,
      userHandle,
    },
    getClientExtensionResults: () => ({}),
  };
}

describe('the ceremony', () => {
  it('fetches options, asks the authenticator, and hands back the server destination', async () => {
    const get = vi.fn().mockResolvedValue(assertion(new Uint8Array([1, 2, 3]).buffer));
    (navigator as unknown as Record<string, unknown>).credentials = { get };

    const calls: Array<[string, RequestInit | undefined]> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        calls.push([url, init]);

        if (url === OPTIONS_URL) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                challenge: 'AQID',
                allowCredentials: [{ id: 'AQI', type: 'public-key' }],
              }),
          } as unknown as Response);
        }

        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ ok: true, redirect: 'https://web.piju.test/' }),
        } as unknown as Response);
      })
    );

    const outcome = await signIn({
      optionsUrl: OPTIONS_URL,
      loginUrl: LOGIN_URL,
      timezone: 'Europe/Rome',
      remember: true,
    });

    expect(outcome).toEqual({ ok: true, redirect: 'https://web.piju.test/' });

    // The challenge and the allowed credential reached the authenticator as bytes.
    const asked = get.mock.calls[0][0] as {
      publicKey: { challenge: Uint8Array; allowCredentials: Array<{ id: Uint8Array }> };
    };
    expect(Array.from(asked.publicKey.challenge)).toEqual([1, 2, 3]);
    expect(Array.from(asked.publicKey.allowCredentials[0].id)).toEqual([1, 2]);

    // And the assertion went back as unpadded base64url, with the token, the
    // zone and — the checkbox `SignInView` draws on the same card — remember.
    const [, loginInit] = calls[1];
    const body = JSON.parse(String(loginInit?.body)) as {
      timezone: string;
      remember: boolean;
      credential: { rawId: string; response: { signature: string; userHandle: string | null } };
    };

    expect(body.timezone).toBe('Europe/Rome');
    expect(body.remember).toBe(true);
    expect(body.credential.rawId).toBe('AQID');
    expect(body.credential.response.signature).toBe('CAk');
    expect(body.credential.response.userHandle).toBe('AQID');
    expect((loginInit?.headers as Record<string, string>)['X-CSRF-TOKEN']).toBe('a-token');
  });

  it('sends remember false in the request body when the box was not ticked', async () => {
    (navigator as unknown as Record<string, unknown>).credentials = {
      get: vi.fn().mockResolvedValue(assertion(null)),
    };

    const bodies: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url === OPTIONS_URL) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ challenge: 'AQID' }),
          } as unknown as Response);
        }

        bodies.push(String(init?.body));

        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ ok: true, redirect: '/' }),
        } as unknown as Response);
      })
    );

    await signIn({ optionsUrl: OPTIONS_URL, loginUrl: LOGIN_URL, timezone: '', remember: false });

    const body = JSON.parse(bodies[0]) as { remember: boolean };
    expect(body.remember).toBe(false);
  });

  it('keeps a missing user handle null rather than making it an empty string', async () => {
    (navigator as unknown as Record<string, unknown>).credentials = {
      get: vi.fn().mockResolvedValue(assertion(null)),
    };

    const bodies: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (url === OPTIONS_URL) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ challenge: 'AQID' }),
          } as unknown as Response);
        }

        bodies.push(String(init?.body));

        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ ok: true, redirect: '/' }),
        } as unknown as Response);
      })
    );

    await signIn({ optionsUrl: OPTIONS_URL, loginUrl: LOGIN_URL, timezone: '', remember: false });

    const body = JSON.parse(bodies[0]) as { credential: { response: { userHandle: string | null } } };

    expect(body.credential.response.userHandle).toBeNull();
  });

  it('reports a cancelled ceremony as cancelled, not as a failure', async () => {
    const error = new Error('nope');
    error.name = 'NotAllowedError';

    (navigator as unknown as Record<string, unknown>).credentials = {
      get: vi.fn().mockRejectedValue(error),
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({ ok: true, json: () => Promise.resolve({ challenge: 'AQID' }) } as unknown as Response)
      )
    );

    expect(await signIn({ optionsUrl: OPTIONS_URL, loginUrl: LOGIN_URL, timezone: '', remember: false })).toEqual({
      ok: false,
      cancelled: true,
    });
  });

  it('reports a refused sign-in as a failure and never as cancelled', async () => {
    (navigator as unknown as Record<string, unknown>).credentials = {
      get: vi.fn().mockResolvedValue(assertion(null)),
    };

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url === OPTIONS_URL
            ? ({ ok: true, json: () => Promise.resolve({ challenge: 'AQID' }) } as unknown as Response)
            : ({ ok: false, status: 422, json: () => Promise.resolve({ error: 'no' }) } as unknown as Response)
        )
      )
    );

    expect(await signIn({ optionsUrl: OPTIONS_URL, loginUrl: LOGIN_URL, timezone: '', remember: false })).toEqual({
      ok: false,
      cancelled: false,
    });
  });

  it('never asks the authenticator when the options leg refuses', async () => {
    const get = vi.fn();
    (navigator as unknown as Record<string, unknown>).credentials = { get };

    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, status: 419 } as unknown as Response)));

    expect(await signIn({ optionsUrl: OPTIONS_URL, loginUrl: LOGIN_URL, timezone: '', remember: false })).toEqual({
      ok: false,
      cancelled: false,
    });
    expect(get).not.toHaveBeenCalled();
  });
});
