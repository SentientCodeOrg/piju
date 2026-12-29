/**
 * The account this phone is signed in as.
 *
 * ⚠️ A DEVICE HELD A TOKEN AND COULD NOT SAY WHOSE IT WAS. More listed a
 * workspace, a sync state and an Unpair button and never named the account —
 * which on a shared tablet, or on a phone paired to a second account months
 * ago, is the first question anybody has.
 *
 * ⚠️ AND WHAT IT MAY CHANGE IS DELIBERATELY TWO FIELDS. A display name and a
 * time zone carry no security weight and are the two a handset is better placed
 * to know than a desk is. The password, the address, the login handle, the
 * second factor and account deletion are not here: each should cost a session
 * and a second factor, which is exactly what a long-lived device token is not.
 * The app links out to the web for those and says so, rather than offering a
 * control that refuses.
 */

import { IDEMPOTENCY_HEADER, type Transport } from './types';
import type { Pickable, Uploader, UploadResponse } from './attachments';
import { resolveClock } from '../when/format';

/** `RegionPreference::WEEK_STARTS`, in the order the screen offers them. */
export const WEEK_STARTS = ['monday', 'sunday', 'saturday'] as const;
export type WeekStart = (typeof WEEK_STARTS)[number];

/** `RegionPreference::TIME_FORMATS`. */
export const TIME_FORMATS = ['auto', '24h', '12h'] as const;
export type TimeFormat = (typeof TIME_FORMATS)[number];

/**
 * `RegionPreference::isoDay()` mirrored exactly: the ISO weekday (1|6|7) a
 * stored {@link WeekStart} answers with — plan D6. A client reading
 * `ProfileRow.weekStart` off the wire (never given the resolved number the
 * web's own Inertia props carry) uses this rather than a second table.
 */
export function isoDayOf(weekStart: WeekStart): 1 | 6 | 7 {
  return weekStart === 'sunday' ? 7 : weekStart === 'saturday' ? 6 : 1;
}

export class ProfileError extends Error {
  /**
   * What the server said about each field it refused, by field name.
   *
   * ⚠️ IT USED TO BE THROWN AWAY, AND THAT IS WHY A REFUSED HANDLE LOOKED
   * LIKE NOTHING HAPPENING. A 422 from `ProfileRequest` names the field and
   * the reason — the handle is taken, or holds a character the rule does not
   * allow — and this client replaced all of it with "The server would not take
   * that", which tells somebody neither what was wrong nor which box to look
   * at. Empty for every other kind of failure.
   */
  readonly fields: Readonly<Record<string, string>>;

  constructor(message: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = 'ProfileError';
    this.fields = fields;
  }
}

/**
 * Laravel's refusal, read as the shape it actually is.
 *
 * ⚠️ THE FIRST SENTENCE PER FIELD, NOT THE WHOLE ARRAY. A field can fail two
 * rules at once and the validator returns both; a form draws one line under
 * one box, and the first is the one the rule order put first.
 */
function refusedFields(body: unknown): ProfileError {
  const held = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const raw = typeof held.errors === 'object' && held.errors !== null
    ? held.errors as Record<string, unknown>
    : {};

  const fields: Record<string, string> = {};

  for (const [name, said] of Object.entries(raw)) {
    const first = Array.isArray(said) ? said[0] : said;

    if (typeof first === 'string' && first !== '') {
      fields[name] = first;
    }
  }

  // ⚠️ A FIELD'S OWN WORDS BEAT THE ENVELOPE'S. Laravel's `message` for a
  // single-field refusal is that field's sentence anyway, and for several it
  // is only the first — so the summary line says the one thing that is true
  // of all of them and the fields carry the detail.
  const summary = typeof held.message === 'string' && held.message !== ''
    ? held.message
    : 'The server would not take that.';

  return new ProfileError(summary, fields);
}

export interface ProfileRow {
  id: number;
  name: string;
  initials: string;
  /** Shown, never written — it is how one account is told from another. */
  email: string;
  /** Null means "follow the instance's own", which is a choice rather than an absence. */
  timezone: string | null;
  /**
   * Whether `timezone` is allowed to follow the device it was last set from.
   *
   * ⚠️ THIS IS THE ONLY THING THAT TELLS A PINNED ZONE FROM AN ADOPTED ONE.
   * `timezone` alone cannot: a reader who flew to Lisbon and a reader who
   * deliberately keeps their Rome office hours hold the identical column, and
   * a phone that moves the first one and leaves the second alone has to be
   * able to ask which it is looking at.
   */
  timezoneAuto: boolean;
  /** Whether quick add offers the reader's own finished tasks while they type. ON when the server says nothing. */
  quickAddSuggestions: boolean;
  /** Whether the reader has allowed their text to go to Anthropic; `withdrawAiConsent` takes it back. False when the server says nothing. */
  aiConsent?: boolean;
  /** What colleagues type to mention them. Null for an account that never set one. */
  username: string | null;
  /** The language the WEB and the emails speak; this app ships English only. */
  language: string | null;
  /** The tags the server will accept, so the app never offers a fourth. */
  languages: string[];
  /** Whether `GET /api/v1/profile/photo` will answer with bytes or a 404. */
  hasPhoto: boolean;
  /**
   * Whether this account has a password at all.
   *
   * ⚠️ FALSE FOR SOMEBODY WHO ARRIVED OVER GOOGLE OR APPLE, and the screen
   * offers to SET one rather than to change one — and does not ask for a
   * current password they have never had. Adding one is what lets them in the
   * day their provider is unreachable.
   */
  hasPassword: boolean;
  /** When the account was made, as an ISO instant. */
  since: string | null;
  /**
   * The stored choice — `monday|sunday|saturday` — plan §7 P1/§5.
   *
   * ⚠️ READ LENIENTLY: an older server sends none of these three fields, and
   * that reads as `monday`/`auto` here, the same defaults `RegionPreference`
   * falls back to for a reader who never chose. Re-resolve with
   * {@link resolveClock} whenever the language changes (plan §6).
   */
  weekStart: WeekStart;
  /** The stored choice — `auto|24h|12h`, `auto` being a real answer that
   * round-trips rather than the clock it resolves to. */
  timeFormat: TimeFormat;
  /** The server's own resolution of {@link timeFormat} — convenience only;
   * a phone that has re-implemented {@link resolveClock} may ignore it. */
  clock: '24h' | '12h';
}

/**
 * What a phone may change. Absent and null are different claims for `timezone`.
 *
 * ⚠️ THIS OBJECT IS THE REQUEST BODY, so the keys are spelled the way the wire
 * spells them rather than the way TypeScript would. `timezone_auto` is the
 * odd one out only because it is the one field here that is not a column on
 * `users` — it is a row in `preferences` — and `update()` reads it under that
 * name. Renaming it to please a linter would silently stop sending it.
 */
export interface ProfileEdits {
  name?: string;
  timezone?: string | null;
  /** Null clears it — an account with no handle cannot be mentioned, which is allowed. */
  username?: string | null;
  language?: string | null;
  timezone_auto?: boolean;
  quick_add_suggestions?: boolean;
  week_start?: WeekStart;
  time_format?: TimeFormat;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertProfile(row: unknown): asserts row is ProfileRow {
  if (!isRecord(row)) {
    throw new ProfileError(`A profile is a JSON object; got ${typeof row}.`);
  }

  if (typeof row.id !== 'number' || typeof row.name !== 'string' || typeof row.email !== 'string') {
    throw new ProfileError('A profile carries a numeric id, a name and an address; this one did not.');
  }

  // ⚠️ CHECKED AS "STRING OR NULL", NOT FOR TRUTHINESS. `null` is a real answer
  // here — "follow the instance's own" — and a looser guard would read it as a
  // missing field and refuse an account that has simply never chosen a zone.
  if (row.timezone !== null && typeof row.timezone !== 'string') {
    throw new ProfileError('`timezone` is a zone or null; anything else is not an answer.');
  }
}

/**
 * ⚠️ THE NEW FIELDS ARE READ LENIENTLY AND THE OLD ONES ARE NOT. `id`, `name`,
 * `email` and `timezone` are what a profile IS, and a body without them is not
 * one; a handle, a language and a picture flag arrived later, so a server a
 * version behind simply sends none — and refusing that answer would turn "your
 * server is older than your phone" into "your account cannot be read".
 */
function optional(row: Record<string, unknown>, key: string): string | null {
  return typeof row[key] === 'string' ? (row[key] as string) : null;
}

/** One of {@link WEEK_STARTS}, or the default for anything else — the same
 * leniency {@link RegionPreference::normalize()} gives a rubbish stored value. */
function weekStartOf(value: unknown): WeekStart {
  return (WEEK_STARTS as readonly unknown[]).includes(value) ? (value as WeekStart) : 'monday';
}

/** One of {@link TIME_FORMATS}, or `auto` for anything else. */
function timeFormatOf(value: unknown): TimeFormat {
  return (TIME_FORMATS as readonly unknown[]).includes(value) ? (value as TimeFormat) : 'auto';
}

export function readProfile(body: unknown, what = 'profile'): ProfileRow {
  if (!isRecord(body) || body.profile === undefined) {
    throw new ProfileError(`The ${what} answers with a \`profile\`; this one did not.`);
  }

  assertProfile(body.profile);

  const row = body.profile as unknown as Record<string, unknown>;
  const weekStart = weekStartOf(row.week_start);
  const timeFormat = timeFormatOf(row.time_format);

  return {
    ...(body.profile as ProfileRow),
    username: optional(row, 'username'),
    language: optional(row, 'language'),
    languages: Array.isArray(row.languages) ? row.languages.map(String) : [],
    timezoneAuto: row.timezone_auto === true,
    // ⚠️ ON UNLESS THE SERVER SAYS `false` — an older server sends no key at all.
    quickAddSuggestions: row.quick_add_suggestions !== false,
    aiConsent: row.ai_consent === true,
    hasPhoto: row.has_photo === true,
    hasPassword: row.has_password === true,
    since: optional(row, 'since'),
    weekStart,
    timeFormat,
    // ⚠️ AN OLDER SERVER SENDS NO `clock` EITHER, so it is re-resolved from
    // the two leniently-read fields above rather than defaulted to `24h`
    // outright — an `en` account still reads 12h with nothing but the old
    // server's own `language` to go on. No `language` at all (truly nothing
    // to go on) resolves like any other non-`en` locale: 24h.
    clock: row.clock === '24h' || row.clock === '12h' ? row.clock : resolveClock(timeFormat, optional(row, 'language') ?? ''),
  };
}

/**
 * What the server said was wrong with a credential change.
 *
 * ⚠️ THE FIELD MATTERS MORE THAN THE SENTENCE. A 422 here is almost always one
 * of two things — the current password was wrong, or the new one is too short —
 * and a screen that said "the server would not take that" for both would leave
 * somebody retyping a perfectly good password.
 */
function refusal(body: unknown, fallback: string): string {
  if (!isRecord(body)) {
    return fallback;
  }

  const errors = body.errors;

  if (isRecord(errors)) {
    if (Array.isArray(errors.current_password)) {
      return 'That is not your current password.';
    }

    for (const found of Object.values(errors)) {
      if (Array.isArray(found) && typeof found[0] === 'string') {
        return found[0];
      }
    }
  }

  return typeof body.message === 'string' ? body.message : fallback;
}

async function credential(
  transport: Transport,
  path: string,
  body: Record<string, unknown>,
  key: string
): Promise<ProfileRow> {
  const response = await transport({
    method: 'POST',
    path,
    headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: key },
    body,
  });

  if (response.status === 401) {
    throw new ProfileError('This phone is no longer paired.');
  }

  if (response.status === 403) {
    // ⚠️ TWO REFUSALS SHARE THE STATUS, AND THE BODY TELLS THEM APART. The
    // ability middleware answers 403 with the framework's own line for a token
    // paired read-only; `CredentialRequest` answers 403 with a sentence under
    // `error` for an account that has no password to check against — and that
    // one is what belongs on the screen, because it says where to go.
    const said = isRecord(response.body) && typeof response.body.error === 'string' ? response.body.error : null;

    throw new ProfileError(said ?? 'This phone was paired to read only, so it cannot change your account.');
  }

  if (response.status === 429) {
    // ⚠️ THE ROUTE IS THROTTLED BECAUSE `current_password` IS AN ORACLE, and
    // the honest sentence says what to do rather than inviting a fourth try.
    throw new ProfileError('Too many attempts. Wait a minute and try again.');
  }

  if (response.status === 422) {
    throw new ProfileError(refusal(response.body, 'The server would not take that.'));
  }

  if (response.status !== 200) {
    throw new ProfileError(`The account answered ${response.status}.`);
  }

  return readProfile(response.body, 'account');
}

/**
 * Set or change the password.
 *
 * ⚠️ THE CURRENT ONE IS WHAT MAKES THIS SAFE FROM A PHONE. A device token is
 * what a stolen unlocked handset already has; the password is knowledge it does
 * not, and somebody who has both could do this from any browser anyway.
 *
 * ⚠️ AND IT IS NEVER OMITTED. The first version left it out for an account that
 * had no password yet, so that somebody who arrived over Google could SET one —
 * which let the token alone mint a password, and the address route one step
 * behind it made that the whole account. The server refuses such an account
 * with a 403 that names the web ({@link ProfileRow.hasPassword} is how the
 * screen knows not to open this at all), and this signature no longer offers
 * the omission.
 *
 * ⚠️ AND IT SIGNS EVERY OTHER DEVICE OUT. That is the server's doing and the
 * point of the act: changing a password is what somebody does when they think
 * another person has one. The screen says so before it is pressed.
 */
export async function changePassword(
  transport: Transport,
  wanted: { current: string; password: string; key: string }
): Promise<ProfileRow> {
  return credential(
    transport,
    '/api/v1/profile/password',
    { current_password: wanted.current, password: wanted.password },
    wanted.key
  );
}

/**
 * Change the address.
 *
 * ⚠️ BEHIND THE CURRENT PASSWORD, THOUGH THE WEB'S OWN FORM IS NOT: whoever
 * holds the mailbox can take the account through a password reset, so this is
 * the takeover vector rather than a field of the profile. An account with no
 * password is refused by the server and sent to the web — see {@link changePassword}.
 */
export async function changeEmail(
  transport: Transport,
  wanted: { current: string; email: string; key: string }
): Promise<ProfileRow> {
  return credential(
    transport,
    '/api/v1/profile/email',
    { current_password: wanted.current, email: wanted.email },
    wanted.key
  );
}

/**
 * Replace the picture, from the camera roll.
 *
 * ⚠️ THE SAME MULTIPART PORT THE ATTACHMENTS USE, and the same field name.
 * React Native's `FormData` takes a `{uri, name, type}` object rather than a
 * Blob, which is why the uploader is injected at all — see `deviceUploader`.
 *
 * ⚠️ AND IT ANSWERS WITH THE WHOLE PROFILE, so a caller redraws `has_photo`
 * from what the server stored rather than assuming the upload worked.
 */
export async function uploadPhoto(
  upload: Uploader,
  options: { baseUrl: string; token: string; file: Pickable; idempotencyKey: string }
): Promise<ProfileRow> {
  let response: UploadResponse;

  try {
    response = await upload({
      url: `${options.baseUrl}/api/v1/profile/photo`,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${options.token}`,
        [IDEMPOTENCY_HEADER]: options.idempotencyKey,
      },
      file: options.file,
    });
  } catch {
    throw new ProfileError('There was no connection, so nothing was uploaded.');
  }

  if (response.status === 403) {
    throw new ProfileError('This phone was paired to read only, so it cannot change your account.');
  }

  if (response.status === 413 || response.status === 422) {
    // The server's own translated sentence (`api.photo_refused`, or the rule's), under `file` — the desktop draws it.
    const body = isRecord(response.body) ? response.body : {};
    const said = typeof body.error === 'string' ? body.error : refusedFields(body).fields.file;

    throw new ProfileError('The server would not take that picture.', said ? { file: said } : {});
  }

  if (response.status !== 200) {
    throw new ProfileError(`The picture answered ${response.status}.`);
  }

  return readProfile(response.body, 'photo');
}

/**
 * ⚠️ IT NAMES NO WORKSPACE. An account is not a membership — the same reason
 * `GET /api/v1/workspaces` sends no `X-Tenant-Id` — and a stale one would make
 * the request fail for a reader who has left a workspace.
 */
export async function profile(transport: Transport): Promise<ProfileRow> {
  const response = await transport({
    method: 'GET',
    path: '/api/v1/profile',
    headers: { Accept: 'application/json' },
  });

  if (response.status === 401) {
    throw new ProfileError('This phone is no longer paired.');
  }

  if (response.status !== 200) {
    throw new ProfileError(`The profile answered ${response.status}.`);
  }

  return readProfile(response.body, 'profile');
}

/**
 * Change the name, the time zone, or both.
 *
 * ⚠️ IT ANSWERS WITH WHAT WAS STORED RATHER THAN AN ECHO, so a caller finds out
 * about a value the server settled on differently — the same reason
 * `SetTaskLabels` returns the set it actually attached.
 */
export async function saveProfile(transport: Transport, edits: ProfileEdits): Promise<ProfileRow> {
  const response = await transport({
    method: 'PATCH',
    path: '/api/v1/profile',
    headers: { Accept: 'application/json' },
    body: edits as Record<string, unknown>,
  });

  if (response.status === 401) {
    throw new ProfileError('This phone is no longer paired.');
  }

  if (response.status === 403) {
    // The route is gated on `tasks:write`. A device paired read-only reaches
    // here, and re-pairing with the right abilities is the only way out.
    throw new ProfileError('This phone was paired to read only, so it cannot change your account.');
  }

  if (response.status === 422) {
    throw refusedFields(response.body);
  }

  if (response.status !== 200) {
    throw new ProfileError(`The profile answered ${response.status}.`);
  }

  return readProfile(response.body, 'profile');
}
