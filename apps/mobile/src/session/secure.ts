/**
 * Where the paired token lives, and what a pairing has to look like.
 *
 * ⚠️ THE KEYCHAIN, NEVER `AsyncStorage`. A device token is this account's
 * credential for the sync feed and the command endpoint — narrowed to
 * `tasks:read` / `tasks:write` by `DeviceTokens`, which is the whole reason it
 * is not the account, but still enough to read every task and write to every
 * board. `AsyncStorage` is an unencrypted file in the app's own directory:
 * readable from a backup, readable on a rooted or jailbroken handset, and
 * readable by anything that can walk that directory. `expo-secure-store` puts
 * it in the iOS keychain and Android's keystore-backed store.
 *
 * ⚠️ AND THE STORE IS A PORT, LIKE THE TRANSPORT AND THE DATABASE. Nothing in
 * this file imports a native module, so the tests below run on plain Node.
 */

import { TIME_FORMATS, WEEK_STARTS, type TimeFormat, type WeekStart } from '@piju/core/wire/profile';

export interface SecureStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export class PairingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PairingError';
  }
}

export const PAIRING_KEY = 'piju.pairing.v1';

export interface Pairing {
  /** Last profile language, persisted with this account for offline startup. */
  locale?: string;
  /**
   * Last profile `week_start`/`time_format`, persisted the same way `locale`
   * is — plan `dev-docs/2026-09-25-week-start-and-time-format.md` §6 — so a
   * cold, offline launch draws the reader's own calendars and clock rather
   * than the product's default until the next sync answers.
   */
  weekStart?: WeekStart;
  timeFormat?: TimeFormat;
  /** Last profile `languages` (the tags the server accepts), so an offline Profile screen offers exactly those. */
  languages?: string[];
  /** Origin only — no path, no query, no trailing slash. */
  baseUrl: string;
  /** Sanctum's plaintext token, `<id>|<40 chars>`. Shown once, by the web, and never again. */
  token: string;
}

/**
 * Hosts for which plain HTTP is allowed.
 *
 * ⚠️ EVERYWHERE ELSE IT IS REFUSED, AND THIS IS THE ONE SECURITY CHECK THIS
 * FILE MAKES. The base URL arrives from a QR code or a pasted link — content
 * this client did not author — and every request afterwards carries a bearer
 * token in a header. `http://` sends that credential in clear text to whatever
 * answered, and the failure is invisible: the app works perfectly.
 */
const PLAINTEXT_OK = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+\.local)(:\d+)?$/i;

/**
 * Read a base URL out of whatever was scanned or pasted.
 *
 * ⚠️ THE ORIGIN AND NOTHING ELSE. A path is dropped rather than kept: every
 * request this client makes builds its own absolute path (`/api/v1/...`), so a
 * base carrying one would produce `/pair/api/v1/tasks/sync` and 404 everything
 * with no clue why.
 */
export function readBaseUrl(raw: string): string {
  let url: URL;

  try {
    url = new URL(String(raw).trim());
  } catch {
    throw new PairingError(`${JSON.stringify(raw)} is not a URL.`);
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new PairingError(`A base URL is http or https; ${JSON.stringify(url.protocol)} is not.`);
  }

  if (url.protocol === 'http:' && !PLAINTEXT_OK.test(url.host)) {
    throw new PairingError(
      `Refusing to pair with ${url.host} over plain HTTP: every request would carry the token in clear text.`
    );
  }

  return url.origin;
}

/**
 * ⚠️ SHAPE ONLY, AND DELIBERATELY LOOSE. Sanctum's plaintext token is
 * `<id>|<40 random characters>`; this checks the pipe and a plausible tail so
 * that a QR carrying a URL, a name or an empty string is refused where the
 * reader is standing rather than as a 401 on the first sync. It is not
 * validation — only the server can say whether a token is real.
 */
export function readToken(raw: string): string {
  const token = String(raw).trim();

  if (!/^\d+\|[A-Za-z0-9]{20,}$/.test(token)) {
    throw new PairingError('That does not look like a device token. Pair again from the web.');
  }

  return token;
}

export function readPairing(baseUrl: string, token: string): Pairing {
  return { baseUrl: readBaseUrl(baseUrl), token: readToken(token) };
}

/** The scheme the app registers with the OS — `app.json`'s `expo.scheme`. */
export const SCHEME = 'piju';

/**
 * Read a pairing out of a scanned code or a followed link.
 *
 * ⚠️ ONE FORMAT FOR BOTH, WHICH IS THE POINT. `App\Services\Api\DevicePairing`
 * builds `piju://pair?url=…&token=…` and encodes it into the QR AND offers it
 * as the copyable link, so the camera and the clipboard cannot drift apart.
 * Two formats would mean the rarely-used one rots, and the rarely-used one is
 * the link — which is the path for somebody signing in on the phone's own
 * browser, who cannot photograph their own screen.
 *
 * ⚠️ THE QUERY IS SPLIT BY HAND RATHER THAN BY `new URL`. A custom scheme is
 * not a "special" scheme, and engines disagree about how much of it they will
 * parse — Hermes, JavaScriptCore and Node are three implementations and this
 * has to be the same string on all of them. Taking everything after the first
 * `?` needs no agreement.
 *
 * ⚠️ A BARE CODE IS ACCEPTED TOO, AND THAT IS WHAT THE READER IS NOW SHOWN.
 * PiJu is one hosted product at one address — there is no self-hosted build
 * to point a phone at — so `piju://pair?url=https%3A%2F%2Fweb.piju.app&token=…`
 * asked somebody to copy sixty characters of machinery to say a thing the app
 * already knows. The web offers the CODE now and the QR keeps carrying the full
 * link, which is the right split: a machine reads one and a person types the
 * other. A code with no address in it lands on `$fallbackBaseUrl`, which is
 * this build's own.
 *
 * ⚠️ AND THE LINK FORM STAYS, FOR TWO REASONS THAT ARE NOT NOSTALGIA. The QR is
 * still that string, so every scan goes through this branch; and a local run
 * against `http://localhost:8100` has an address that is NOT the build's
 * default and has no other way to say so.
 *
 * @param fallbackBaseUrl Where a bare code pairs against. The app's own.
 */
export function readPairingLink(raw: string, fallbackBaseUrl?: string): Pairing {
  const link = String(raw).trim();
  const cut = link.indexOf('?');

  if (!link.toLowerCase().startsWith(`${SCHEME}://pair`) || cut === -1) {
    // ⚠️ SHAPE-CHECKED, NOT MERELY NON-EMPTY. Sanctum's plaintext token is
    // `<id>|<40 chars>`; anything else pasted in here is a mistake worth naming
    // rather than a request worth sending, and a request would carry whatever
    // was on the clipboard to the server.
    if (fallbackBaseUrl !== undefined && /^\d+\|[A-Za-z0-9]{20,}$/.test(link)) {
      return readPairing(fallbackBaseUrl, link);
    }

    throw new PairingError('That is not a PiJu pairing code. Open Security in the web app and pair again.');
  }

  const query = new URLSearchParams(link.slice(cut + 1));
  const token = query.get('token');
  // ⚠️ THE ADDRESS IS OPTIONAL NOW. A link minted by a server serving the
  // product's own address leaves it out — see `DevicePairing::link()` — and a
  // build that demanded it would refuse every pairing the day that shipped.
  const url = query.get('url') ?? fallbackBaseUrl ?? null;

  if (url === null || token === null) {
    throw new PairingError('That pairing link is incomplete. Open Security in the web app and pair again.');
  }

  return readPairing(url, token);
}

export async function savePairing(store: SecureStore, pairing: Pairing): Promise<Pairing> {
  const checked = readPairing(pairing.baseUrl, pairing.token);
  if (typeof pairing.locale === 'string') checked.locale = pairing.locale;
  if ((WEEK_STARTS as readonly unknown[]).includes(pairing.weekStart)) checked.weekStart = pairing.weekStart;
  if ((TIME_FORMATS as readonly unknown[]).includes(pairing.timeFormat)) checked.timeFormat = pairing.timeFormat;
  if (Array.isArray(pairing.languages) && pairing.languages.length > 0) checked.languages = pairing.languages.map(String);

  await store.set(PAIRING_KEY, JSON.stringify(checked));

  return checked;
}

/**
 * ⚠️ A STORED PAIRING THAT NO LONGER PARSES IS ABSENT, NOT AN ERROR. The
 * keychain survives an upgrade, so a build that changed this shape would
 * otherwise crash on launch for everybody who had paired — with the one screen
 * that could fix it behind the crash. Answering null sends them to the pairing
 * screen, which is the right place to be.
 */
export async function loadPairing(store: SecureStore): Promise<Pairing | null> {
  let raw: string | null;

  try {
    raw = await store.get(PAIRING_KEY);
  } catch {
    return null;
  }

  if (raw === null || raw === '') {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<Pairing>;

    const pairing = readPairing(String(parsed.baseUrl), String(parsed.token));
    if (typeof parsed.locale === 'string') pairing.locale = parsed.locale;
    if ((WEEK_STARTS as readonly unknown[]).includes(parsed.weekStart)) pairing.weekStart = parsed.weekStart as WeekStart;
    if ((TIME_FORMATS as readonly unknown[]).includes(parsed.timeFormat)) pairing.timeFormat = parsed.timeFormat as TimeFormat;
    if (Array.isArray(parsed.languages) && parsed.languages.length > 0) pairing.languages = parsed.languages.map(String);
    return pairing;
  } catch {
    return null;
  }
}

export async function forgetPairing(store: SecureStore): Promise<void> {
  await store.remove(PAIRING_KEY);
}

/** A store held in memory — for tests, and for nothing on a device. */
export function memoryStore(): SecureStore {
  const cells = new Map<string, string>();

  return {
    async get(key) {
      return cells.has(key) ? (cells.get(key) as string) : null;
    },
    async set(key, value) {
      cells.set(key, value);
    },
    async remove(key) {
      cells.delete(key);
    },
  };
}
