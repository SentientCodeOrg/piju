import { describe, expect, it } from 'vitest';
import {
  PAIRING_KEY, PairingError, forgetPairing, loadPairing, memoryStore,
  readBaseUrl, readPairingLink, readToken, savePairing,
} from '../secure';

const TOKEN = '7|abcdefghijklmnopqrstuvwxyz0123456789ABCD';

describe('the base URL', () => {
  it('keeps the origin and throws the rest away', () => {
    // Every request builds its own absolute path, so a base carrying one would
    // produce /pair/api/v1/tasks/sync and 404 everything with no clue why.
    expect(readBaseUrl('https://web.piju.app/pair?t=1')).toBe('https://web.piju.app');
    expect(readBaseUrl('https://web.piju.app/')).toBe('https://web.piju.app');
    expect(readBaseUrl('  https://web.piju.app:8443  ')).toBe('https://web.piju.app:8443');
  });

  it('refuses plain HTTP to anywhere but this machine', () => {
    // The base URL comes off a QR code this client did not author, and every
    // request afterwards carries a bearer token in a header.
    expect(() => readBaseUrl('http://web.piju.app')).toThrow(/clear text/);
    expect(() => readBaseUrl('http://192.168.1.4:8100')).toThrow(/clear text/);

    expect(readBaseUrl('http://localhost:8100')).toBe('http://localhost:8100');
    expect(readBaseUrl('http://127.0.0.1:8100')).toBe('http://127.0.0.1:8100');
    expect(readBaseUrl('http://alessandros-mac.local:8100')).toBe('http://alessandros-mac.local:8100');
  });

  it('refuses a scheme that is not the web at all', () => {
    expect(() => readBaseUrl('javascript:alert(1)')).toThrow(PairingError);
    expect(() => readBaseUrl('file:///etc/passwd')).toThrow(PairingError);
    expect(() => readBaseUrl('web.piju.app')).toThrow(/not a URL/);
  });
});

describe('the token', () => {
  it('takes Sanctum’s shape', () => {
    expect(readToken(` ${TOKEN} `)).toBe(TOKEN);
  });

  it('refuses what a mis-scan actually produces', () => {
    // Refused where the reader is standing, rather than as a 401 on the first
    // sync with nothing on screen to explain it.
    expect(() => readToken('')).toThrow(PairingError);
    expect(() => readToken('https://web.piju.app')).toThrow(PairingError);
    expect(() => readToken('7|short')).toThrow(PairingError);
    expect(() => readToken('abc|abcdefghijklmnopqrstuvwxyz0123456789ABCD')).toThrow(PairingError);
  });
});

describe('the stored pairing', () => {
  it('round-trips through the store', async () => {
    const store = memoryStore();

    await savePairing(store, { baseUrl: 'https://web.piju.app/anything', token: TOKEN });

    expect(await loadPairing(store)).toEqual({ baseUrl: 'https://web.piju.app', token: TOKEN });
  });

  it('is absent after it is forgotten', async () => {
    const store = memoryStore();

    await savePairing(store, { baseUrl: 'https://web.piju.app', token: TOKEN });
    await forgetPairing(store);

    expect(await loadPairing(store)).toBeNull();
  });

  it('reads a pairing it can no longer parse as absent rather than throwing', async () => {
    const store = memoryStore();

    await store.set(PAIRING_KEY, 'what a previous version wrote');

    // The keychain survives an upgrade. A build that changed this shape would
    // otherwise crash on launch for everybody paired, with the one screen that
    // could fix it behind the crash.
    expect(await loadPairing(store)).toBeNull();
  });

  it('reads a store that throws as absent', async () => {
    const store = { ...memoryStore(), get: async () => { throw new Error('keychain locked'); } };

    expect(await loadPairing(store)).toBeNull();
  });

  it('refuses to store a pairing it would refuse to read', async () => {
    const store = memoryStore();

    await expect(savePairing(store, { baseUrl: 'http://web.piju.app', token: TOKEN }))
      .rejects.toThrow(PairingError);

    expect(await store.get(PAIRING_KEY)).toBeNull();
  });

  it('round-trips weekStart and timeFormat alongside locale', async () => {
    const store = memoryStore();

    await savePairing(store, { baseUrl: 'https://web.piju.app', token: TOKEN, locale: 'it', weekStart: 'sunday', timeFormat: '12h' });

    expect(await loadPairing(store)).toEqual({
      baseUrl: 'https://web.piju.app', token: TOKEN, locale: 'it', weekStart: 'sunday', timeFormat: '12h',
    });
  });

  it('loads an old blob with no weekStart/timeFormat at all as absent, not as a thrown or defaulted crash', async () => {
    const store = memoryStore();

    await store.set(PAIRING_KEY, JSON.stringify({ baseUrl: 'https://web.piju.app', token: TOKEN, locale: 'en' }));

    const held = await loadPairing(store);

    expect(held?.locale).toBe('en');
    expect(held?.weekStart).toBeUndefined();
    expect(held?.timeFormat).toBeUndefined();
  });

  it('drops a garbage weekStart/timeFormat rather than storing or reading it back', async () => {
    const store = memoryStore();

    await savePairing(store, { baseUrl: 'https://web.piju.app', token: TOKEN, weekStart: 'tuesday' as never, timeFormat: 'never' as never });

    expect(await store.get(PAIRING_KEY)).not.toContain('tuesday');
    const held = await loadPairing(store);

    expect(held?.weekStart).toBeUndefined();
    expect(held?.timeFormat).toBeUndefined();

    // The same guard on the READ side, for a blob some other means wrote garbage into.
    await store.set(PAIRING_KEY, JSON.stringify({ baseUrl: 'https://web.piju.app', token: TOKEN, weekStart: 'tuesday', timeFormat: 'never' }));
    const reread = await loadPairing(store);

    expect(reread?.weekStart).toBeUndefined();
    expect(reread?.timeFormat).toBeUndefined();
  });
});

describe('the pairing link', () => {
  // Exactly what `App\Services\Api\DevicePairing::link()` builds. Both ends
  // read the same string, so the camera and the clipboard cannot drift apart.
  const link = (url: string, token: string) =>
    `piju://pair?url=${encodeURIComponent(url)}&token=${encodeURIComponent(token)}`;

  it('reads what the server actually writes', () => {
    expect(readPairingLink(link('https://web.piju.app', TOKEN)))
      .toEqual({ baseUrl: 'https://web.piju.app', token: TOKEN });
  });

  it('survives the pipe in a Sanctum token and the colons in a URL', () => {
    // A bare `|` is not legal in a query string and `://` would swallow the
    // rest; both are encoded, and this is the test that says so.
    const raw = link('https://web.piju.app:8443', TOKEN);

    expect(raw).toContain('%7C');
    expect(readPairingLink(raw).baseUrl).toBe('https://web.piju.app:8443');
  });

  it('refuses a link from somewhere else', () => {
    expect(() => readPairingLink('https://web.piju.app/account/security')).toThrow(PairingError);
    expect(() => readPairingLink('otherapp://pair?url=x&token=y')).toThrow(PairingError);
    expect(() => readPairingLink('piju://pair')).toThrow(PairingError);
  });

  it('refuses a link with no token in it at all', () => {
    expect(() => readPairingLink('piju://pair?url=https%3A%2F%2Fweb.piju.app')).toThrow(/incomplete/);
  });

  /**
   * ⚠️ THE ADDRESS IS OPTIONAL AND THE TOKEN IS NOT. PiJu is one hosted
   * product at one address, so a link that leaves the address out is asking for
   * this build's own — and a build that demanded it would refuse every pairing
   * the day that shipped.
   */
  it('takes a link with no address and pairs it against this build', () => {
    expect(readPairingLink(`piju://pair?token=${encodeURIComponent(TOKEN)}`, 'https://web.piju.app'))
      .toEqual({ baseUrl: 'https://web.piju.app', token: TOKEN });

    expect(() => readPairingLink(`piju://pair?token=${encodeURIComponent(TOKEN)}`)).toThrow(/incomplete/);
  });

  /**
   * ⚠️ A BARE CODE IS WHAT THE WEB SHOWS A PERSON NOW. The deep link used to
   * sit in a copyable field beside the QR, which asked somebody to copy sixty
   * characters of scheme and percent-encoded URL to say a thing the app already
   * knows. The square still carries the whole link, because a camera does not
   * mind; the field carries the code.
   */
  it('takes a bare pairing code and pairs it against this build', () => {
    expect(readPairingLink(TOKEN, 'https://web.piju.app'))
      .toEqual({ baseUrl: 'https://web.piju.app', token: TOKEN });
  });

  /**
   * ⚠️ SHAPE-CHECKED, NOT MERELY NON-EMPTY. Anything else on the clipboard is a
   * mistake worth naming rather than a request worth sending — and a request
   * would carry whatever it was to the server.
   */
  it('refuses something that is not a code, rather than sending it', () => {
    expect(() => readPairingLink('hello', 'https://web.piju.app')).toThrow(PairingError);
    expect(() => readPairingLink('7|short', 'https://web.piju.app')).toThrow(PairingError);
    expect(() => readPairingLink('abcdefghijklmnopqrstuvwxyz', 'https://web.piju.app')).toThrow(PairingError);
  });

  /** With no fallback there is nothing to pair a bare code against. */
  it('refuses a bare code when the caller named no address', () => {
    expect(() => readPairingLink(TOKEN)).toThrow(PairingError);
  });

  it('still refuses plain HTTP when it arrives inside a link', () => {
    // The whole link is content this client did not author.
    expect(() => readPairingLink(link('http://web.piju.app', TOKEN))).toThrow(/clear text/);
  });
});
