import { describe, expect, it } from 'vitest';
import { ProfileError, changeEmail, changePassword, isoDayOf, profile, saveProfile } from '../profile';
import { TENANT_HEADER, type Transport, type WireRequest, type WireResponse } from '../types';

function answering(response: WireResponse) {
  const asked: WireRequest[] = [];

  const transport: Transport = async (request) => {
    asked.push(request);

    return response;
  };

  return { transport, asked };
}

const body = (over: Record<string, unknown> = {}): WireResponse => ({
  status: 200,
  headers: {},
  body: {
    success: true,
    profile: {
      id: 7, name: 'Ada Lovelace', initials: 'AL', email: 'ada@piju.test', timezone: null, ...over,
    },
  },
});

describe('the account', () => {
  it('reads who this phone is signed in as', async () => {
    const { transport } = answering(body());

    expect(await profile(transport)).toMatchObject({ id: 7, email: 'ada@piju.test' });
  });

  /**
   * ⚠️ AN ACCOUNT IS NOT A MEMBERSHIP — the same reason the workspace list
   * names none — and a stale header would make this fail for a reader who has
   * left a workspace.
   */
  it('names no workspace', async () => {
    const { transport, asked } = answering(body());

    await profile(transport);

    expect(asked[0].headers?.[TENANT_HEADER]).toBeUndefined();
  });

  /**
   * ⚠️ `null` IS A REAL ANSWER — "follow the instance's own" — so a guard that
   * tested truthiness would read it as a missing field and refuse an account
   * that has simply never chosen a zone.
   */
  it('accepts a null time zone as a choice rather than an absence', async () => {
    const { transport } = answering(body({ timezone: null }));

    expect((await profile(transport)).timezone).toBeNull();
  });

  /**
   * ⚠️ AN OLDER SERVER SENDS NONE OF THE THREE — plan §5/§7 P1/P2: read
   * leniently, `week_start` is `monday` and `time_format` is `auto`, and
   * `clock` is re-resolved from those (never defaulted to `24h` outright, or
   * an `en`-only account would silently draw a 24h clock).
   */
  it('reads week_start, time_format and clock leniently — an older server sends none of the three', async () => {
    const { transport } = answering(body());

    const read = await profile(transport);

    expect(read.weekStart).toBe('monday');
    expect(read.timeFormat).toBe('auto');
    expect(read.clock).toBe('24h');
  });

  it('re-resolves clock from language when an older server sends no clock at all', async () => {
    const { transport } = answering(body({ language: 'en' }));

    expect((await profile(transport)).clock).toBe('12h');
  });

  it('reads a rubbish week_start or time_format back as the defaults, never throwing', async () => {
    const { transport } = answering(body({ week_start: 'tuesday', time_format: 'nonsense' }));

    const read = await profile(transport);

    expect(read.weekStart).toBe('monday');
    expect(read.timeFormat).toBe('auto');
  });

  it('reads what a current server actually sends', async () => {
    const { transport } = answering(body({ week_start: 'sunday', time_format: '12h', clock: '12h' }));

    const read = await profile(transport);

    expect(read.weekStart).toBe('sunday');
    expect(read.timeFormat).toBe('12h');
    expect(read.clock).toBe('12h');
  });

  it('isoDayOf mirrors RegionPreference::isoDay() — 1|6|7, never Carbon\'s own 0-Sunday', () => {
    expect(isoDayOf('monday')).toBe(1);
    expect(isoDayOf('saturday')).toBe(6);
    expect(isoDayOf('sunday')).toBe(7);
  });

  it('refuses a timezone that is neither a zone nor null', async () => {
    const { transport } = answering(body({ timezone: 3 }));

    await expect(profile(transport)).rejects.toBeInstanceOf(ProfileError);
  });

  it('sends only what is being changed', async () => {
    const { transport, asked } = answering(body({ timezone: 'Europe/Rome' }));

    await saveProfile(transport, { timezone: 'Europe/Rome' });

    expect(asked[0].method).toBe('PATCH');
    expect(asked[0].body).toEqual({ timezone: 'Europe/Rome' });
  });

  /**
   * ⚠️ ABSENT AND NULL ARE DIFFERENT CLAIMS, exactly as in a `base` map: an
   * absent zone leaves whatever is set, an explicit null clears it.
   */
  it('can clear the time zone', async () => {
    const { transport, asked } = answering(body());

    await saveProfile(transport, { timezone: null });

    expect(asked[0].body).toEqual({ timezone: null });
  });

  it('reads a 403 as a read-only pairing rather than a bug', async () => {
    const { transport } = answering({ status: 403, headers: {}, body: {} });

    await expect(saveProfile(transport, { name: 'Nope' })).rejects.toThrow(/read only/);
  });

  it('reads a 401 as a phone to pair again', async () => {
    const { transport } = answering({ status: 401, headers: {}, body: {} });

    await expect(profile(transport)).rejects.toThrow(/no longer paired/);
  });

  it('refuses an answer with no profile in it', async () => {
    const { transport } = answering({ status: 200, headers: {}, body: { success: true } });

    await expect(profile(transport)).rejects.toBeInstanceOf(ProfileError);
  });
});

/**
 * ⚠️ THE CURRENT PASSWORD IS ALWAYS SENT. The first version left it out for an
 * account that had none, so that somebody who arrived over Google could SET one
 * from the phone — which let the token alone mint a password, and the address
 * route one step behind it made that the whole account.
 */
describe('changing what somebody signs in with', () => {
  it('always carries the current password', async () => {
    const { transport, asked } = answering(body({ has_password: true }));

    await changePassword(transport, { current: 'old-one', password: 'a-much-longer-one', key: 'k1' });
    await changeEmail(transport, { current: 'old-one', email: 'moved@piju.test', key: 'k2' });

    expect(asked[0].body).toEqual({ current_password: 'old-one', password: 'a-much-longer-one' });
    expect(asked[1].body).toEqual({ current_password: 'old-one', email: 'moved@piju.test' });
    expect(asked[0].headers?.['X-Idempotency-Key']).toBe('k1');
  });

  /**
   * ⚠️ TWO REFUSALS SHARE 403. The ability middleware's, for a read-only token,
   * has no `error`; `CredentialRequest`'s, for an account with no password to
   * check against, has one — and that one says where to go.
   */
  it('shows the server’s own sentence when an account has no password to check', async () => {
    const { transport } = answering({
      status: 403,
      headers: {},
      body: { success: false, error: 'This account has no password yet. Set one on the web first, then come back here.' },
    });

    await expect(changePassword(transport, { current: '', password: 'a-much-longer-one', key: 'k' }))
      .rejects.toThrow(/no password yet/);
  });

  it('still reads a bare 403 as a read-only pairing', async () => {
    const { transport } = answering({ status: 403, headers: {}, body: { message: 'Invalid ability provided.' } });

    await expect(changeEmail(transport, { current: 'x', email: 'a@b.c', key: 'k' })).rejects.toThrow(/read only/);
  });

  it('names the current password when that is what was wrong', async () => {
    const { transport } = answering({
      status: 422,
      headers: {},
      body: { message: 'The given data was invalid.', errors: { current_password: ['The password is incorrect.'] } },
    });

    await expect(changePassword(transport, { current: 'wrong', password: 'a-much-longer-one', key: 'k' }))
      .rejects.toThrow(/not your current password/);
  });
});

/**
 * ⚠️ A REFUSAL USED TO ARRIVE AS ONE GENERIC SENTENCE. `saveProfile` threw
 * "The server would not take that" for every 422 and dropped the body — so a
 * handle that was already taken, which is the commonest refusal this endpoint
 * has, reached the reader as no feedback at all. `ProfileRequest` names the
 * field and the reason; this carries both.
 */
it('carries which field the server refused, and why', async () => {
  const transport = async () => ({
    status: 422,
    body: {
      message: 'The username has already been taken.',
      errors: { username: ['The username has already been taken.'] },
    },
  });

  const failed = await saveProfile(transport as never, { username: 'ada' }).then(
    () => null,
    (error: unknown) => error as ProfileError
  );

  expect(failed).toBeInstanceOf(ProfileError);
  expect(failed?.fields.username).toBe('The username has already been taken.');
  expect(failed?.message).toBe('The username has already been taken.');
});

it('still answers when a refusal names no fields at all', async () => {
  const transport = async () => ({ status: 422, body: { message: '' } });

  const failed = await saveProfile(transport as never, { username: 'ada' }).then(
    () => null,
    (error: unknown) => error as ProfileError
  );

  expect(failed?.fields).toEqual({});
  expect(failed?.message).toBe('The server would not take that.');
});
