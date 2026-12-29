/**
 * Signing in from the phone: a password, a second factor, and a browser.
 *
 * ⚠️ THE APP TAKES A PASSWORD AND NOTHING ELSE. Google and Apple are not
 * handled here at all — they go through the system browser against the sign-in
 * this product already runs, and come back as a code this file exchanges. That
 * is what keeps `piju:config/social.php`'s standing rule true: nothing verifies
 * an `id_token` signature, on purpose, because every token is fetched by the
 * server itself over TLS from the provider's own endpoint. An id_token that
 * arrived from a phone would break that argument completely.
 *
 * ⚠️ AND THE CODE THAT COMES BACK IS WORTHLESS ON ITS OWN. Any application on
 * the device may claim `piju://`, so the redirect carries a single-use code
 * rather than a token, and the token is only handed over to whoever can present
 * the `code_verifier` that never left this app. That is PKCE, and it is the
 * whole reason the browser path is safe on a custom scheme.
 *
 * ⚠️ EVERYTHING HERE IS A FUNCTION OVER AN INJECTED `Transport`, like the rest
 * of `src/session/`. The randomness and the hash are ports too — `expo-crypto`
 * on the device, `node:crypto` under vitest — so the whole flow is tested
 * headless.
 */

import type { RandomBytes } from '@piju/core/wire/batch';
import type { Transport } from '@piju/core/wire/types';
import { PairingError, readBaseUrl, readToken, type Pairing } from './secure';

export class SignInError extends Error {
  /** The server's own slug, or one of this file's when it never got that far. */
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'SignInError';
    this.code = code;
    this.status = status;
  }
}

/** `base64url(sha256(input))`. Injected — see the header. */
export type Sha256 = (input: string) => Promise<string>;

export interface Credentials {
  /** Email address or username; the shared server contract names this field email. */
  email: string;
  password: string;
  /** Shown in the paired-apps list, which is where somebody goes to revoke it. */
  deviceName: string;
}

export interface Signed {
  kind: 'signed';
  pairing: Pairing;
  abilities: string[];
}

export interface NeedsCode {
  kind: 'two-factor';
  challenge: string;
  /** Which controls to draw: `totp`, `email`, `recovery`. Names, never secrets. */
  methods: string[];
  message: string;
}

export type SignInAnswer = Signed | NeedsCode;

/**
 * ⚠️ SIXTY-FOUR CHARACTERS OF THE RFC'S OWN ALPHABET. RFC 7636 wants 43 to 128;
 * the server's pattern says the same. Shorter is a verifier somebody could
 * guess from the challenge, and there is no reason to be near the floor.
 */
export const VERIFIER_LENGTH = 64;

const VERIFIER_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Where the browser sends the code back to. A constant, never built from an answer. */
export const RETURN_URL = 'piju://auth';

export function mintVerifier(random: RandomBytes): string {
  const bytes = random(VERIFIER_LENGTH);
  let out = '';

  for (let at = 0; at < bytes.length; at += 1) {
    out += VERIFIER_ALPHABET[bytes[at] % VERIFIER_ALPHABET.length];
  }

  return out;
}

/**
 * The challenge that goes to the server: `base64url(sha256(verifier))`.
 *
 * ⚠️ S256 ONLY, NEVER `plain`. RFC 7636 keeps the plain method for devices that
 * cannot hash; a phone running this can, and offering the weaker one is
 * offering an attacker the choice of it. The server accepts nothing else.
 */
export async function challengeFor(verifier: string, sha256: Sha256): Promise<string> {
  return sha256(verifier);
}

/** A verifier and its challenge, which is the only pair a caller ever wants. */
export async function pkce(random: RandomBytes, sha256: Sha256): Promise<{ verifier: string; challenge: string }> {
  const verifier = mintVerifier(random);

  return { verifier, challenge: await challengeFor(verifier, sha256) };
}

/**
 * Where to send the browser.
 *
 * ⚠️ THE PATH IS ON THE SIGN-IN HOST AND THIS DOES NOT HAVE TO KNOW THAT.
 * `RouteByHost` moves anything under `/login` to the sign-in host itself and
 * keeps the query string, so the app can build this against the one base URL it
 * holds rather than learning a second one it would then have to keep in step.
 */
export function authUrlFor(baseUrl: string, challenge: string): string {
  return `${readBaseUrl(baseUrl)}/login/app?code_challenge=${encodeURIComponent(challenge)}`;
}

/**
 * The code out of `piju://auth?code=…`.
 *
 * ⚠️ PARSED BY HAND, FOR THE REASON `readPairingLink` IS. A custom scheme is
 * not a "special" scheme, and engines disagree about what `new URL()` does with
 * the authority of one — so the query is found by looking for it.
 */
export function readAuthCode(raw: string): string {
  const url = String(raw ?? '').trim();

  if (!url.toLowerCase().startsWith(`${RETURN_URL}?`) && url.toLowerCase() !== RETURN_URL) {
    throw new PairingError(`That is not a ${RETURN_URL} link.`);
  }

  const query = url.slice(url.indexOf('?') + 1);
  const code = new URLSearchParams(url.includes('?') ? query : '').get('code') ?? '';

  if (code === '') {
    throw new PairingError('That sign-in came back without a code.');
  }

  return code;
}

/** Email or username and password. Answers a token, or the challenge that stands in front of one. */
export async function signIn(
  transport: Transport,
  baseUrl: string,
  credentials: Credentials
): Promise<SignInAnswer> {
  const answer = await transport({
    method: 'POST',
    path: '/api/v1/tokens',
    headers: {},
    body: {
      email: credentials.email,
      password: credentials.password,
      device_name: credentials.deviceName,
    },
  });

  return readAnswer(answer, baseUrl);
}

/** The second factor. */
export async function answerCode(
  transport: Transport,
  baseUrl: string,
  challenge: string,
  code: string,
  recovery = false
): Promise<Signed> {
  const answer = await transport({
    method: 'POST',
    path: '/api/v1/tokens/two-factor',
    headers: {},
    body: { challenge, code, recovery },
  });

  const read = readAnswer(answer, baseUrl);

  if (read.kind !== 'signed') {
    throw new SignInError('The server asked for a second factor twice.', 'two_factor_loop', answer.status);
  }

  return read;
}

/** Ask for the code by mail, for somebody whose only factor is that. */
export async function mailCode(transport: Transport, challenge: string): Promise<void> {
  const answer = await transport({
    method: 'POST',
    path: '/api/v1/tokens/two-factor/email',
    headers: {},
    body: { challenge },
  });

  if (answer.status >= 400) {
    throw errorFrom(answer.status, answer.body);
  }
}

/** Trade the browser's code, and the verifier only this app holds, for a token. */
export async function exchange(
  transport: Transport,
  baseUrl: string,
  code: string,
  verifier: string,
  deviceName: string
): Promise<Signed> {
  const answer = await transport({
    method: 'POST',
    path: '/api/v1/tokens/exchange',
    headers: {},
    body: { code, code_verifier: verifier, device_name: deviceName },
  });

  const read = readAnswer(answer, baseUrl);

  if (read.kind !== 'signed') {
    throw new SignInError('The exchange asked for a second factor.', 'exchange_challenged', answer.status);
  }

  return read;
}

/**
 * ⚠️ A 401 CARRYING `two_factor_required` IS NOT A FAILURE. It is the sign-in
 * working: the password was right and the account has a second factor. Reading
 * every 401 as "wrong password" would put that sentence in front of somebody
 * who typed the correct one.
 */
function readAnswer(answer: { status: number; body: unknown }, baseUrl: string): SignInAnswer {
  const body = (answer.body ?? {}) as Record<string, unknown>;
  const error = (body.error ?? {}) as Record<string, unknown>;

  if (String(error.code ?? '') === 'two_factor_required') {
    return {
      kind: 'two-factor',
      challenge: String(error.challenge ?? ''),
      methods: Array.isArray(error.methods) ? error.methods.map(String) : [],
      message: String(error.message ?? ''),
    };
  }

  if (answer.status >= 400 || body.success !== true) {
    throw errorFrom(answer.status, answer.body);
  }

  return {
    kind: 'signed',
    pairing: { baseUrl: readBaseUrl(baseUrl), token: readToken(String(body.token ?? '')) },
    abilities: Array.isArray(body.abilities) ? body.abilities.map(String) : [],
  };
}

/**
 * ⚠️ LARAVEL'S VALIDATION SHAPE AND THIS API'S REFUSAL SHAPE ARE BOTH READ.
 * A 422 from the framework carries `{ message, errors: { field: [...] } }` and
 * a refusal this product decided carries `{ error: { code, message } }` — and
 * the sentence a reader sees has to come from whichever one arrived, because
 * "wrong password" is the first and "that sign-in took too long" is the second.
 */
function errorFrom(status: number, body: unknown): SignInError {
  const held = (body ?? {}) as Record<string, unknown>;
  const error = (held.error ?? {}) as Record<string, unknown>;

  if (typeof error.message === 'string' && error.message !== '') {
    return new SignInError(error.message, String(error.code ?? 'refused'), status);
  }

  const errors = (held.errors ?? {}) as Record<string, unknown>;
  const first = Object.values(errors)[0];

  if (Array.isArray(first) && typeof first[0] === 'string') {
    return new SignInError(first[0], 'invalid', status);
  }

  if (typeof held.message === 'string' && held.message !== '') {
    return new SignInError(held.message, 'invalid', status);
  }

  return new SignInError('That sign-in could not be completed.', 'refused', status);
}
