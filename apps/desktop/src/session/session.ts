import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { openUrl } from '@tauri-apps/plugin-opener';

import { version } from '../../package.json';
import { isItemHost } from '../chrome/itemLinks';
import { desktopCredentialVault } from '../platform/credentials';
import { browserHandoff, handoffCode, type BrowserHandoff } from './handoff';

export const DESKTOP_PROFILE_ID = 'desktop';
export const DESKTOP_BASE_URL = 'https://web.piju.app';
// Token exchange belongs to the auth host; cross-origin preflights cannot follow its redirect.
export const DESKTOP_AUTH_URL = 'https://piju.app';
export const DESKTOP_DEVICE_NAME = 'PiJu Desktop';
/** `X-Piju-Client` — which app and build this is, for /system/apps. */
export const DESKTOP_CLIENT = `desktop/${version}`;
const DEV = import.meta.env.VITE_PIJU_DESKTOP_DEV === '1';

/**
 * `href` as a page of THIS account's web host, or null — what every browser
 * row may open. Only `http(s)` (or a bare path) passes: `mailto:@evil.test/x`
 * and `javascript:` are refused. `rehost` rebuilds the path, query and hash
 * on `DESKTOP_BASE_URL` (a server-built URL naming the API host opens on the
 * web's), and the RESULT's origin is checked too: a path of `//evil.test/x`
 * is a host, and string-joining a base with anything is how `…@evil.test`
 * became a userinfo prefix.
 */
export function webUrl(href: string, rehost = false): string | null {
  const base = new URL(DESKTOP_BASE_URL);
  let url: URL;
  try {
    url = new URL(href, base);
    if (!/^https?:$/i.test(url.protocol)) return null;
    if (rehost) url = new URL(`${url.pathname}${url.search}${url.hash}`, base);
  } catch {
    return null;
  }
  return url.origin === base.origin ? url.href : null;
}

export interface DesktopSession extends BrowserHandoff {
  /** `pairingExpected` is asked per `piju://pair` link; false drops it before the vault sees it. */
  listen(onSignedIn: () => void, onFailure: () => void, pairingExpected: () => boolean): Promise<() => void>;
}

export interface DeepLinkSource {
  current(): Promise<string[] | null>;
  onOpenUrls(handler: (urls: string[]) => Promise<void>): Promise<() => void>;
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);

  return bytes;
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  let encoded = '';

  for (const byte of digest) {
    encoded += String.fromCharCode(byte);
  }

  return btoa(encoded).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Keep every custom-scheme value in this native/session boundary. React only
 * learns whether an import or exchange succeeded, never which link did it.
 */
export function composeDesktopSession(handoff: BrowserHandoff, links: DeepLinkSource, dev = DEV): DesktopSession {
  async function receive(raw: string, onSignedIn: () => void, onFailure: () => void, pairingExpected: () => boolean): Promise<boolean> {
    try {
      const url = new URL(raw);

      // A note's or task's link is `chrome/itemLinks.ts`'s — no sign-in, and no failure either.
      if (isItemHost(url, dev ? 'piju-dev' : 'piju')) return true;
      if (url.protocol === (dev ? 'piju-dev:' : 'piju:') && url.hostname === 'auth') {
        await handoff.redeemHandoff(handoffCode(url, dev));
      } else if (url.protocol === (dev ? 'piju-dev:' : 'piju:') && url.hostname === 'pair') {
        // Unlike `auth`, a pair link carries no proof this device asked for it:
        // any page or mail can send one. Only the signed-out screen takes it,
        // so a link can never silently swap the signed-in account for its own.
        if (!pairingExpected()) return false;
        await handoff.importPairing(raw);
      } else {
        throw new Error('unusable handoff');
      }

      onSignedIn();
    } catch {
      // The code, pairing token, and server refusal are credential-adjacent.
      // The UI gets only the fact that this attempt did not complete.
      onFailure();
    }
    return true;
  }

  return {
    ...handoff,
    async listen(onSignedIn, onFailure, pairingExpected) {
      const seen = new Set<string>();
      let active = true;
      const accept = async (urls: string[]) => {
        for (const url of urls) {
          if (!active || seen.has(url)) continue;
          seen.add(url);
          // A dropped pair link is not remembered: the same link must work once pairing is expected.
          if (!await receive(url, () => { if (active) onSignedIn(); }, () => { if (active) onFailure(); }, pairingExpected)) seen.delete(url);
        }
      };
      // Listen first: a browser return can arrive while the startup query is
      // in flight. Native getCurrent may then include that same single-use code.
      const stop = await links.onOpenUrls(accept);
      try {
        await accept(await links.current() ?? []);
      } catch (error) {
        active = false;
        stop();
        throw error;
      }
      return () => { active = false; stop(); };
    },
  };
}

/** The native-only composition root for hosted sign-in and custom-scheme returns. */
export function desktopSession(): DesktopSession {
  const handoff = browserHandoff({
    baseUrl: DESKTOP_AUTH_URL,
    profileId: DESKTOP_PROFILE_ID,
    deviceName: DESKTOP_DEVICE_NAME,
    fetch,
    vault: desktopCredentialVault,
    openBrowser: openUrl,
    randomBytes,
    sha256,
    dev: DEV,
  });

  return composeDesktopSession(handoff, {
    current: getCurrent,
    onOpenUrls: async (handler) => onOpenUrl((urls) => { void handler(urls); }),
  });
}
