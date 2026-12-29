/**
 * The WebAuthn leaf: the three-way feature test, the base64url round trip, and
 * the three legs of the ceremony — including the one thing the vanilla got
 * right and is easy to lose, that a cancelled ceremony is not a failure.
 *
 * ⚠️ `navigator.credentials` IS MOCKED, not polyfilled. jsdom has no
 * authenticator; what this file proves is the encoding either side of one and
 * what is posted where, which is exactly the half that broke silently when it
 * was hand-rolled.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canEnrol, enrol, fromBase64Url, toBase64Url } from '../passkeys';

const OPTIONS_URL = '/account/security/passkeys/options';
const STORE_URL = '/account/security/passkeys';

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
  delete (window as unknown as Record<string, unknown>).PublicKeyCredential;
  delete (navigator as unknown as Record<string, unknown>).credentials;
});

describe('the feature test', () => {
  it('is false outside a secure context, whatever else the browser has', () => {
    (navigator as unknown as Record<string, unknown>).credentials = { create: () => undefined };
    secureContext(false);

    expect(canEnrol()).toBe(false);
  });

  it('is false when the browser has no PublicKeyCredential', () => {
    (navigator as unknown as Record<string, unknown>).credentials = { create: () => undefined };
    delete (window as unknown as Record<string, unknown>).PublicKeyCredential;

    expect(canEnrol()).toBe(false);
  });

  it('is false when nothing can create a credential', () => {
    (navigator as unknown as Record<string, unknown>).credentials = {};

    expect(canEnrol()).toBe(false);
  });

  it('is true when all three hold', () => {
    (navigator as unknown as Record<string, unknown>).credentials = { create: () => undefined };

    expect(canEnrol()).toBe(true);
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

  it('decodes a value the server sent unpadded', () => {
    expect(Array.from(fromBase64Url('AQID'))).toEqual([1, 2, 3]);
    expect(Array.from(fromBase64Url('AQI'))).toEqual([1, 2]);
  });
});

/** A credential shaped the way the browser hands one back. */
function credential(): Record<string, unknown> {
  return {
    id: 'credential-id',
    rawId: new Uint8Array([1, 2, 3]).buffer,
    type: 'public-key',
    response: {
      clientDataJSON: new Uint8Array([4, 5]).buffer,
      attestationObject: new Uint8Array([6, 7]).buffer,
      getTransports: () => ['internal'],
    },
    getClientExtensionResults: () => ({}),
  };
}

describe('the ceremony', () => {
  it('fetches options, creates, stores, and hands back the finished row', async () => {
    const create = vi.fn().mockResolvedValue(credential());
    (navigator as unknown as Record<string, unknown>).credentials = { create };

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
                user: { id: 'AQID', name: 'me' },
                excludeCredentials: [{ id: 'AQI', type: 'public-key' }],
              }),
          } as unknown as Response);
        }

        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              ok: true,
              message: 'Passkey added.',
              passkey: { key: '5', name: 'MacBook', meta: 'Added today', deleteUrl: '/x' },
            }),
        } as unknown as Response);
      })
    );

    const outcome = await enrol({ name: 'MacBook', optionsUrl: OPTIONS_URL, storeUrl: STORE_URL });

    expect(outcome).toEqual({
      ok: true,
      message: 'Passkey added.',
      passkey: { key: '5', name: 'MacBook', meta: 'Added today', deleteUrl: '/x' },
    });

    // The challenge and the user id reached the authenticator as bytes.
    const asked = create.mock.calls[0][0] as { publicKey: { challenge: Uint8Array; user: { id: Uint8Array } } };
    expect(Array.from(asked.publicKey.challenge)).toEqual([1, 2, 3]);
    expect(Array.from(asked.publicKey.user.id)).toEqual([1, 2, 3]);

    // And the attestation went back as unpadded base64url, with the token.
    const [, storeInit] = calls[1];
    const body = JSON.parse(String(storeInit?.body)) as {
      name: string;
      credential: { rawId: string; response: { transports: string[] } };
    };

    expect(body.name).toBe('MacBook');
    expect(body.credential.rawId).toBe('AQID');
    expect(body.credential.response.transports).toEqual(['internal']);
    expect((storeInit?.headers as Record<string, string>)['X-CSRF-TOKEN']).toBe('a-token');
  });

  it('reports a cancelled ceremony as cancelled, not as a failure', async () => {
    const error = new Error('nope');
    error.name = 'NotAllowedError';

    (navigator as unknown as Record<string, unknown>).credentials = {
      create: vi.fn().mockRejectedValue(error),
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ challenge: 'AQID', user: { id: 'AQID' } }),
        } as unknown as Response)
      )
    );

    expect(await enrol({ name: 'x', optionsUrl: OPTIONS_URL, storeUrl: STORE_URL })).toEqual({
      ok: false,
      cancelled: true,
    });
  });

  it('reports a refused store as a failure and never as cancelled', async () => {
    (navigator as unknown as Record<string, unknown>).credentials = {
      create: vi.fn().mockResolvedValue(credential()),
    };

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          url === OPTIONS_URL
            ? ({ ok: true, json: () => Promise.resolve({ challenge: 'AQID', user: { id: 'AQID' } }) } as unknown as Response)
            : ({ ok: false, status: 422, json: () => Promise.resolve({}) } as unknown as Response)
        )
      )
    );

    expect(await enrol({ name: 'x', optionsUrl: OPTIONS_URL, storeUrl: STORE_URL })).toEqual({
      ok: false,
      cancelled: false,
    });
  });

  it('never asks the authenticator when the options leg refuses', async () => {
    const create = vi.fn();
    (navigator as unknown as Record<string, unknown>).credentials = { create };

    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: false, status: 419 } as unknown as Response)));

    expect(await enrol({ name: 'x', optionsUrl: OPTIONS_URL, storeUrl: STORE_URL })).toEqual({
      ok: false,
      cancelled: false,
    });
    expect(create).not.toHaveBeenCalled();
  });
});
