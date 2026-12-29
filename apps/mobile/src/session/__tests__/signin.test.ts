import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  RETURN_URL, SignInError, VERIFIER_LENGTH, answerCode, authUrlFor, exchange,
  mailCode, mintVerifier, pkce, readAuthCode, signIn,
} from '../signin';
import { PairingError } from '../secure';
import type { Transport, WireRequest, WireResponse } from '@piju/core/wire/types';

const BASE = 'https://web.piju.test';

/** The shape Sanctum actually mints: an id, a pipe, and forty characters. */
const TOKEN = `7|${'A1b2C3d4E5f6G7h8I9j0'.repeat(2)}`;

const sha256 = async (input: string): Promise<string> =>
  createHash('sha256').update(input).digest('base64url');

const bytes = (length: number): Uint8Array =>
  Uint8Array.from({ length }, (_value, at) => (at * 37 + 11) % 256);

/** A transport that answers one canned response and records what it was asked. */
function answering(response: Partial<WireResponse>): { transport: Transport; sent: WireRequest[] } {
  const sent: WireRequest[] = [];

  return {
    sent,
    transport: async (request) => {
      sent.push(request);

      return { status: 200, headers: {}, body: null, ...response } as WireResponse;
    },
  };
}

describe('signing in with a password', () => {
  it.each(['phone@piju.test', 'Phone.user_27'])('signs in with %s through the shared identifier field', async (identifier) => {
    const { transport, sent } = answering({
      body: { success: true, token: TOKEN, abilities: ['tasks:read', 'tasks:write'] },
    });

    const answer = await signIn(transport, BASE, {
      email: identifier, password: 'correct-horse', deviceName: 'iPhone',
    });

    expect(sent[0].path).toBe('/api/v1/tokens');
    expect(sent[0].body).toEqual({
      email: identifier, password: 'correct-horse', device_name: 'iPhone',
    });
    expect(answer).toEqual({
      kind: 'signed',
      pairing: { baseUrl: BASE, token: TOKEN },
      abilities: ['tasks:read', 'tasks:write'],
    });
  });

  /**
   * ⚠️ A 401 CARRYING `two_factor_required` IS THE SIGN-IN WORKING. Reading
   * every 401 as "wrong password" puts that sentence in front of somebody who
   * typed the right one.
   */
  it('reads a second factor as a step rather than as a failure', async () => {
    const { transport } = answering({
      status: 401,
      body: {
        success: false,
        error: {
          code: 'two_factor_required',
          message: 'Enter the code from your authenticator app.',
          challenge: 'abc',
          methods: ['totp', 'email'],
        },
      },
    });

    const answer = await signIn(transport, BASE, {
      email: 'phone@piju.test', password: 'correct-horse', deviceName: 'iPhone',
    });

    expect(answer).toEqual({
      kind: 'two-factor',
      challenge: 'abc',
      methods: ['totp', 'email'],
      message: 'Enter the code from your authenticator app.',
    });
  });

  it('says what the server said when the password is wrong', async () => {
    const { transport } = answering({
      status: 422,
      body: { message: 'The given data was invalid.', errors: { email: ['These credentials do not match.'] } },
    });

    await expect(signIn(transport, BASE, { email: 'a@b.test', password: 'x', deviceName: 'iPhone' }))
      .rejects.toThrow('These credentials do not match.');
  });

  it('refuses a base URL it would not have accepted from a QR code either', async () => {
    const { transport } = answering({ body: { success: true, token: TOKEN, abilities: [] } });

    // Plain HTTP to anything but this machine — the same rule `readBaseUrl`
    // applies to a pairing link, applied to a server somebody typed.
    await expect(signIn(transport, 'http://tasks.example.com', {
      email: 'a@b.test', password: 'x', deviceName: 'iPhone',
    })).rejects.toThrow(PairingError);
  });

  it('refuses an answer that says success and carries no token', async () => {
    const { transport } = answering({ body: { success: true, abilities: [] } });

    await expect(signIn(transport, BASE, { email: 'a@b.test', password: 'x', deviceName: 'iPhone' }))
      .rejects.toThrow(PairingError);
  });
});

describe('the second factor', () => {
  it('sends the challenge and the code, and never an address', async () => {
    const { transport, sent } = answering({ body: { success: true, token: TOKEN, abilities: [] } });

    await answerCode(transport, BASE, 'abc', '123456');

    expect(sent[0].path).toBe('/api/v1/tokens/two-factor');
    expect(sent[0].body).toEqual({ challenge: 'abc', code: '123456', recovery: false });
    expect(JSON.stringify(sent[0].body)).not.toContain('@');
  });

  it('carries the recovery flag when a recovery code is used', async () => {
    const { transport, sent } = answering({ body: { success: true, token: TOKEN, abilities: [] } });

    await answerCode(transport, BASE, 'abc', 'aaaa-bbbb', true);

    expect((sent[0].body as { recovery: boolean }).recovery).toBe(true);
  });

  it('reports a wrong code with the server’s own sentence', async () => {
    const { transport } = answering({
      status: 422,
      body: { success: false, error: { code: 'two_factor_invalid', message: 'That code is not right.' } },
    });

    await expect(answerCode(transport, BASE, 'abc', '000000')).rejects.toThrow('That code is not right.');
    await expect(answerCode(transport, BASE, 'abc', '000000')).rejects.toBeInstanceOf(SignInError);
  });

  it('asks for a mailed code by challenge alone', async () => {
    const { transport, sent } = answering({ body: { success: true } });

    await mailCode(transport, 'abc');

    expect(sent[0].path).toBe('/api/v1/tokens/two-factor/email');
    expect(sent[0].body).toEqual({ challenge: 'abc' });
  });
});

describe('the browser handoff', () => {
  it('mints a verifier in the RFC’s alphabet and length', async () => {
    const verifier = mintVerifier(bytes);

    expect(verifier).toHaveLength(VERIFIER_LENGTH);
    expect(verifier).toMatch(/^[A-Za-z0-9\-_]{43,128}$/);
  });

  it('derives the challenge as base64url of the SHA-256, which is S256', async () => {
    const { verifier, challenge } = await pkce(bytes, sha256);

    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(challenge).not.toBe(verifier);
  });

  it('builds the door’s URL against the one base URL the app holds', () => {
    // `/login` is moved to the sign-in host by RouteByHost, with the query
    // string kept — so the app needs no second host of its own.
    expect(authUrlFor(BASE, 'abc-123')).toBe(`${BASE}/login/app?code_challenge=abc-123`);
  });

  it('reads the code out of the return link', () => {
    expect(readAuthCode(`${RETURN_URL}?code=xyz`)).toBe('xyz');
    expect(readAuthCode(`${RETURN_URL}?code=xyz&other=1`)).toBe('xyz');
  });

  it('refuses a link that is not the one this app asked for', () => {
    expect(() => readAuthCode('https://evil.test/?code=xyz')).toThrow(PairingError);
    expect(() => readAuthCode('piju://pair?url=x&token=y')).toThrow(PairingError);
    expect(() => readAuthCode(`${RETURN_URL}?nothing=1`)).toThrow(PairingError);
  });

  it('sends the verifier, which is the thing the redirect never carried', async () => {
    const { transport, sent } = answering({ body: { success: true, token: TOKEN, abilities: [] } });

    await exchange(transport, BASE, 'the-code', 'the-verifier', 'iPhone');

    expect(sent[0].path).toBe('/api/v1/tokens/exchange');
    expect(sent[0].body).toEqual({
      code: 'the-code', code_verifier: 'the-verifier', device_name: 'iPhone',
    });
  });

  it('reports a refused exchange rather than pretending it worked', async () => {
    const { transport } = answering({
      status: 401,
      body: { success: false, error: { code: 'handoff_unusable', message: 'That sign-in could not be completed.' } },
    });

    await expect(exchange(transport, BASE, 'c', 'v', 'iPhone'))
      .rejects.toThrow('That sign-in could not be completed.');
  });
});
