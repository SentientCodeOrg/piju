import type { CredentialVault } from '../platform/credentials';

export type SignInProvider = 'google' | 'apple';

export interface HandoffDependencies {
  baseUrl: string;
  profileId: string;
  deviceName: string;
  fetch: typeof globalThis.fetch;
  vault: CredentialVault;
  openBrowser(url: string): Promise<void>;
  randomBytes(length: number): Uint8Array;
  sha256(value: string): Promise<string>;
  dev?: boolean;
}

export interface BrowserHandoff {
  beginBrowserSignIn(provider?: SignInProvider): Promise<void>;
  redeemHandoff(code: string): Promise<void>;
  importPairing(value: string): Promise<void>;
  signOut(): Promise<void>;
}

const VERIFIER_LENGTH = 64;
const VERIFIER_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const CODE = /^[A-Za-z0-9]{64}$/;
const TOKEN = /^\d+\|[A-Za-z0-9]{20,}$/;

function unusable(): Error {
  return new Error('unusable handoff');
}

function verifierFrom(randomBytes: (length: number) => Uint8Array): string {
  const bytes = randomBytes(VERIFIER_LENGTH);

  if (bytes.length !== VERIFIER_LENGTH) {
    throw unusable();
  }

  let verifier = '';

  for (const byte of bytes) {
    verifier += VERIFIER_ALPHABET[byte % VERIFIER_ALPHABET.length];
  }

  return verifier;
}

function tokenFrom(value: unknown): string {
  const body = value as { success?: unknown; token?: unknown };
  const token = typeof body?.token === 'string' ? body.token : '';

  if (body?.success !== true || !TOKEN.test(token)) {
    throw unusable();
  }

  return token;
}

/** Extract only a server-minted code from the registered `piju://auth` link. */
export function handoffCode(url: URL, dev = false): string {
  const code = url.searchParams.get('code') ?? '';

  if (
    url.protocol !== (dev ? 'piju-dev:' : 'piju:')
    || url.hostname !== 'auth'
    || (url.pathname !== '' && url.pathname !== '/')
    || url.username !== ''
    || url.password !== ''
    || url.port !== ''
    || url.hash !== ''
    || url.searchParams.getAll('code').length !== 1
    || Array.from(url.searchParams.keys()).some((key) => key !== 'code')
    || !CODE.test(code)
  ) {
    throw unusable();
  }

  return code;
}

function pairingToken(value: string, dev = false): string {
  const raw = value.trim();

  if (TOKEN.test(raw)) {
    return raw;
  }

  let url: URL;

  try {
    url = new URL(raw);
  } catch {
    throw unusable();
  }

  const token = url.searchParams.get('token') ?? '';

  if (
    url.protocol !== (dev ? 'piju-dev:' : 'piju:')
    || url.hostname !== 'pair'
    || (url.pathname !== '' && url.pathname !== '/')
    || url.username !== ''
    || url.password !== ''
    || url.port !== ''
    || url.hash !== ''
    || url.searchParams.getAll('token').length !== 1
    || !TOKEN.test(token)
  ) {
    throw unusable();
  }

  return token;
}

function exchangeUrl(baseUrl: string): string {
  const url = new URL('/api/v1/tokens/exchange', baseUrl);

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw unusable();
  }

  return url.toString();
}

function signInUrl(baseUrl: string, challenge: string, provider?: SignInProvider, dev = false): string {
  const url = new URL(dev ? '/login/app/dev' : '/login/app', baseUrl);

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw unusable();
  }

  url.searchParams.set('code_challenge', challenge);

  if (provider !== undefined) {
    url.searchParams.set('provider', provider);
  }

  return url.toString();
}

/**
 * PKCE's verifier stays in this closure until the existing exchange endpoint
 * consumes it. The bearer token crosses this boundary only on its way to the
 * operating system's credential vault.
 */
export function browserHandoff(dependencies: HandoffDependencies): BrowserHandoff {
  // Window.fetch rejects a foreign `this`. Keep the injected function as a
  // standalone call, just as the shared HTTP transport does.
  const request = dependencies.fetch;
  let verifier: string | null = null;

  return {
    async beginBrowserSignIn(provider) {
      verifier = verifierFrom(dependencies.randomBytes);
      const challenge = await dependencies.sha256(verifier);

      await dependencies.openBrowser(signInUrl(dependencies.baseUrl, challenge, provider, dependencies.dev));
    },

    async redeemHandoff(code) {
      if (verifier === null) {
        throw unusable();
      }

      if (!CODE.test(code)) {
        verifier = null;
        throw unusable();
      }

      // A code is single-use at the server. Spend our matching verifier before
      // every exchange operation too, including JSON, payload, and vault
      // failures, so a terminal response cannot be replayed locally.
      const exchangeVerifier = verifier;
      verifier = null;

      const response = await request(exchangeUrl(dependencies.baseUrl), {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          code,
          code_verifier: exchangeVerifier,
          device_name: dependencies.deviceName,
        }),
      });

      let body: unknown;

      try {
        body = await response.json();
      } catch {
        throw unusable();
      }

      if (!response.ok) {
        throw unusable();
      }

      const token = tokenFrom(body);
      await dependencies.vault.save(dependencies.profileId, token);
    },

    async importPairing(value) {
      await dependencies.vault.save(dependencies.profileId, pairingToken(value, dependencies.dev));
    },

    async signOut() {
      verifier = null;
      await dependencies.vault.remove(dependencies.profileId);
    },
  };
}
