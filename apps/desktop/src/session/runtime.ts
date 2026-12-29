import { openDb, type Db, type Driver } from '@piju/core/store/db';
import { migrate } from '@piju/core/store/schema';
import { rememberMe, storedAppearance, storedMe } from '@piju/core/store/store';
import { profile, readProfile, uploadPhoto, type ProfileRow, type TimeFormat, type WeekStart } from '@piju/core/wire/profile';
import { saveProfilePreferences } from '@piju/core/actions/write';
import { queuedProfilePreferences } from '@piju/core/store/queue';
import { resolveClock } from '@piju/core/when/format';
import { httpTransport } from '@piju/core/wire/transport';
import { extractPlan } from '@piju/core/wire/online';
import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';
import { uploadAttachment, type Pickable } from '@piju/core/wire/attachments';
import type { AppProps, SignedInSession } from '../App';
import type { CredentialVault } from '../platform/credentials';
import { attachmentImageUrl, cachePreviewAsset, fetchAttachmentBlob, fetchProfilePhoto, fetchWorkspaceImage, nativeAttachmentFetcher, nativeUploader, openAttachment, saveNote, type OpenLabels } from '../platform/attachments';
import { t } from '../../../../resources/js/web/t';
import { DesktopSyncCoordinator, type Connectivity, type OnlineListener } from '../sync/coordinator';
import { DESKTOP_CLIENT, DESKTOP_PROFILE_ID, type DesktopSession } from './session';
import { parseLook, saveLook } from '../look';
import { afterFlush, beforeQuit, flush } from '../platform/quit';
import { roomsSettled } from '../live/room';
import { closeTaskWindows } from '../chrome/taskWindows';
import { closeNoteWindows } from '../chrome/noteWindows';
import { registerQuitSync } from '../platform/quitSync';
import { forgetNativeDesk } from '../views/PostIts';
import { forgetPersonPhotos } from '../chrome/personPhotos';
import { forgetSpotlight } from '../chrome/spotlight';
import { setImageSource } from '../rich/images';
import { quickAddBusy, whenQuickAddIdle } from '../chrome/quickAddPort';
import { applyLocale, desktopLocale, loadable } from '../locale';
import { forgetPlace, restoreComments, saveComments } from '../screens/keptPlace';
import { forgetSettings } from '../screens/settingsCache';
import { forgetPick, loadPick } from '../chrome/localEvents';
import { DEFAULT_REGION, parseRegion, publishRegion, type DesktopRegion } from '../region';
import { learnSuggestions } from '@piju/core/view/suggest';
import { learnRailLayout } from '@piju/core/view/railLayout';

const ACTIVE_ACCOUNT = 'desktop-active';
type Account = { id: number; name: string; removing?: true };
/** `locale` keys the signed-in tree: a changed one remounts it, the web's reload. */
export type DesktopRuntimeState = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; session: AppProps['session']; locale?: string };
export interface DesktopRuntimeDependencies {
  handoff: DesktopSession;
  vault: CredentialVault;
  baseUrl: string;
  fetch: typeof globalThis.fetch;
  driver(profileId: string): Promise<Driver>;
  removeDatabase(profileId: string): Promise<void>;
  isOnline: Connectivity;
  onOnline: OnlineListener;
}

function accountFrom(value: string | null): Account | null {
  if (value === null) return null;
  const account = JSON.parse(value) as Account;
  if (!Number.isSafeInteger(account?.id) || account.id <= 0 || typeof account.name !== 'string') throw new Error(t('desktop_invalid_saved_account'));
  return { id: account.id, name: account.name, ...(account.removing === true ? { removing: true as const } : {}) };
}

/**
 * `locale-{id}`: the account's resolved locale (never `language`, which may be
 * null) and what B3's switch offers. Its own key, not `ACTIVE_ACCOUNT`, whose
 * reader drops unknown fields and which carries erasure resumption.
 */
const localeKey = (id: number) => `locale-${id}`;
/**
 * `locale-{id}`, extended with `weekStart`/`timeFormat` — plan
 * `dev-docs/2026-09-25-week-start-and-time-format.md` §6. Both are optional:
 * a cache written before this change carries neither, and reads back as the
 * product's own defaults (monday/auto), same as `RegionPreference::normalize()`.
 */
export interface HeldLocale {
  locale: string;
  languages: string[];
  language_names: Record<string, string>;
  weekStart?: WeekStart;
  timeFormat?: TimeFormat;
}

/**
 * `profile-{id}`: the last profile answer, trimmed to what Settings › Profile
 * draws — its seed after an offline restart (plan
 * `2026-10-04-offline-profile-preferences.md` §6). Raw wire keys, so
 * {@link readProfile} parses it back. Its own key, not `locale-{id}`: the
 * Windows keychain caps an entry at 2560 bytes of UTF-16, and a long identity
 * there would make every later locale write fail silently.
 */
const profileKey = (id: number) => `profile-${id}`;
/** The profile fields `profile-{id}` keeps, in a fixed order so an unchanged answer compares equal. */
const KEPT_PROFILE = ['id', 'name', 'initials', 'email', 'username', 'language', 'timezone', 'timezone_auto', 'has_photo', 'week_start', 'time_format', 'quick_add_suggestions'] as const;
const trimProfile = (raw: Record<string, unknown>) => Object.fromEntries(KEPT_PROFILE.filter(key => key in raw).map(key => [key, raw[key]]));

function heldLocale(value: string | null): HeldLocale | null {
  try {
    const held = value === null ? null : JSON.parse(value) as HeldLocale | null;
    return typeof held?.locale === 'string' ? held : null;
  } catch { return null; }
}

/** A `/api/v1/profile` answer's locale fields (B0), or null from an older server. */
export function localeOf(row: object): HeldLocale | null {
  const held = row as Record<string, unknown>;
  if (typeof held.locale !== 'string') return null;
  const names = held.language_names;
  return {
    locale: held.locale,
    languages: Array.isArray(held.languages) ? held.languages.map(String) : [],
    language_names: typeof names === 'object' && names !== null ? names as Record<string, string> : {},
    ...regionOf(row),
  };
}

/** The same answer's `weekStart`/`timeFormat` (camelCase — `profile.ts`'s own parsed fields), leniently. */
function regionOf(row: object): DesktopRegion {
  const held = row as { weekStart?: unknown; timeFormat?: unknown };
  return parseRegion({ weekStart: held.weekStart, timeFormat: held.timeFormat });
}

/** The active account's cached locale, for strings before first paint; null offline with nothing cached. */
export async function cachedLocale(vault: CredentialVault): Promise<string | null> {
  const account = accountFrom(await vault.load(ACTIVE_ACCOUNT));
  if (!account || account.removing) return null;
  return heldLocale(await vault.load(localeKey(account.id)))?.locale ?? null;
}

/** The active account's cached week start and clock, for a cold offline launch — before first paint, like {@link cachedLocale}. */
export async function cachedRegion(vault: CredentialVault): Promise<DesktopRegion | null> {
  const account = accountFrom(await vault.load(ACTIVE_ACCOUNT));
  if (!account || account.removing) return null;
  const held = heldLocale(await vault.load(localeKey(account.id)));
  return held ? parseRegion(held) : null;
}

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** The longest a quit or a sign-out waits for main's own last writes, after `ROOMS_WAIT_MS` at most; Rust's backstop outlasts both. */
const TYPING_WAIT_MS = 6_000;
/** Offline or on a dead line, a sign-out does not wait for the server to forget this device. */
const REVOKE_WAIT_MS = 5_000;

/** {@link settled}: no operation asked for in the last 50 ms — a save is often several, a step apart. */
type OwnedDb = Db & { settled(): Promise<void> };

/** Reject stale UI work and wait for admitted operations before native close. */
function ownedDatabase(driver: Driver): OwnedDb {
  const db = openDb(driver);
  const pending = new Set<Promise<unknown>>();
  let admitted = 0;
  let closed = false;
  let closing: Promise<void> | null = null;
  function run<T>(work: () => Promise<T>): Promise<T> {
    if (closed) return Promise.reject(new Error(t('desktop_profile_closed')));
    const operation = work();
    admitted += 1;
    pending.add(operation);
    void operation.then(() => pending.delete(operation), () => pending.delete(operation));
    return operation;
  }
  return {
    run: (sql, params) => run(() => db.run(sql, params)),
    all: (sql, params) => run(() => db.all(sql, params)),
    get: (sql, params) => run(() => db.get(sql, params)),
    exec: sql => run(() => db.exec(sql)),
    tx: work => run(() => db.tx(work)),
    alone: statements => run(() => db.alone(statements)),
    async settled() {
      const until = Date.now() + TYPING_WAIT_MS;
      let seen = -1;
      while (seen !== admitted && Date.now() < until) {
        seen = admitted;
        await sleep(50);
        await Promise.race([Promise.allSettled([...pending]), sleep(Math.max(0, until - Date.now()))]);
      }
    },
    close() {
      closed = true;
      closing ??= Promise.allSettled([...pending]).then(() => db.close());
      return closing;
    },
  };
}

/**
 * Main's own last keystrokes, as `taskWindow.tsx`'s `settle` does for a window:
 * a field saves as it is left, a half-typed sub-task on `piju:leave`, a live
 * room's edits once Node has them — then every write that caused has landed.
 *
 * ⚠️ NOT A SYNTHETIC `pagehide`: a live room drops its caret on that one, and
 * a sign-out can still be cancelled.
 */
async function leaveTyping(db: OwnedDb): Promise<void> {
  (document.activeElement as HTMLElement | null)?.blur?.();
  window.dispatchEvent(new Event('piju:leave'));
  await roomsSettled();
  await db.settled();
}

/**
 * The only account composition boundary. Pending handoff credentials are
 * validated before becoming account-scoped vault entries. The active pointer
 * in the vault contains only {id,name}; React receives neither it nor tokens.
 */
/** How often an idle profile re-reads `/api/v1/profile` for another device's preferences. */
const PROFILE_GLANCE_MS = 60_000;

export function createDesktopRuntime(deps: DesktopRuntimeDependencies) {
  let state: DesktopRuntimeState = { kind: 'loading' };
  const listeners = new Set<() => void>();
  const failures = new Set<() => void>();
  let failedHandoff = false;
  let active: { account: Account; profileId: string; db: Db; coordinator: DesktopSyncCoordinator; unregisterQuitSync: () => void; unregisterTyping: () => void; unwatch: () => void } | null = null;
  let tail: Promise<unknown> = Promise.resolve();
  let started: Promise<void> | null = null;
  let unlisten: (() => void) | null = null;
  let disposed = false;
  let migrating = false;
  const set = (next: DesktopRuntimeState) => { if (!disposed) { state = next; listeners.forEach(listener => listener()); } };
  const fail = () => { failedHandoff = true; failures.forEach(listener => listener()); };
  const queue = <T,>(work: () => Promise<T>): Promise<T> => {
    const next = tail.then(work);
    tail = next.catch(() => undefined);
    return next;
  };
  const controls = {
    beginBrowserSignIn: deps.handoff.beginBrowserSignIn,
    async listen(_signedIn: () => void, onFailure: () => void) {
      failures.add(onFailure);
      if (failedHandoff) onFailure();
      return () => { failures.delete(onFailure); };
    },
  };
  // The runtime owns the signed-out screen's strings too: no account, English.
  const signedOut = async () => {
    await applyLocale(null).catch(() => undefined);
    publishRegion(DEFAULT_REGION);
    set({ kind: 'ready', session: { kind: 'signed-out', ...controls } });
  };
  /** A locale waiting for the quick-add box to let go (`learnLocale`). */
  let deferredLocale: (() => void) | null = null;
  /** The active account's `locale-{id}`, as last cached: the language submenu's list and names. */
  let offered: HeldLocale | null = null;
  /**
   * A re-learn of the profile is owed once the queue lets go (plan §4): set by
   * every preference save and by every server answer the guard held back.
   */
  let owed = false;
  /**
   * Profile GETs, numbered as asked, and the newest one learned or overtaken by a
   * local save: an answer asked before it is stale (a slow launch refresh landing
   * after a save's drain and re-learn would put the old language back).
   */
  let asked = 0;
  let heard = 0;

  /**
   * §4's guard: while a `profile.preferences` row is queued or claimed, no server
   * answer may write language or region locally — it owes a re-learn instead.
   * A read that throws (the database closed under it) counts as pending.
   */
  async function pendingPreferences(db: Db): Promise<boolean> {
    const pending = await queuedProfilePreferences(db).then(rows => rows !== null, () => true);
    if (pending) owed = true;
    return pending;
  }

  /** Keep the trimmed profile in `profile-{id}`, only when it changed. Not guarded: only language and region obey §4. */
  async function rememberProfile(accountId: number, raw: object): Promise<void> {
    const kept = JSON.stringify(trimProfile(raw as Record<string, unknown>));
    if (await deps.vault.load(profileKey(accountId)).catch(() => null) === kept) return;
    await deps.vault.save(profileKey(accountId), kept).catch(() => undefined);
  }

  /**
   * Merge `region` into `locale-{id}`'s own cache and, for the ACTIVE account,
   * publish it live — the SettingsProfile PATCH path, caught by
   * {@link withProfileRegion} below since that host's own `saveProfile()` call
   * never touches `learnLocale`.
   */
  async function rememberRegion(accountId: number, region: DesktopRegion): Promise<void> {
    const held = heldLocale(await deps.vault.load(localeKey(accountId)).catch(() => null));
    // Nothing to UPDATE yet — the first `locale-{id}` entry is `learnLocale`'s own to write
    // (sign-in, a launch refresh), with the real locale next to it, never a fabricated one here.
    if (!held) return;
    // No-op when nothing moved — every ordinary read of `/api/v1/profile` (a sync pull's own
    // profile() call, a launch refresh, …) passes through {@link withProfileRegion} too, and a
    // write on every one of them would turn a single settings save into a stream of them.
    // `parseRegion(held)` first: a cache written before this change carries neither field, which
    // must read as the SAME monday/auto the freshly-parsed `region` defaults to, not as a change.
    const was = parseRegion(held);
    if (was.weekStart === region.weekStart && was.timeFormat === region.timeFormat) {
      if (active?.account.id === accountId) publishRegion(region);
      return;
    }
    const next: HeldLocale = { ...held, ...region };
    await deps.vault.save(localeKey(accountId), JSON.stringify(next)).catch(() => undefined);
    if (active?.account.id === accountId) { offered = next; publishRegion(region); }
  }

  /**
   * Every `/api/v1/profile` response, wherever it is asked for —
   * `apps/mobile/src/session/locale.ts`'s `withProfileLocale`'s own shape:
   * the trimmed profile always, the region unless §4's guard holds it back.
   * Enqueued and NOT awaited: the guard is read at answer time inside `queue()`,
   * so a `savePreferences` ahead of it wins, and awaiting would deadlock
   * `relearn`, whose own `profile()` call runs inside `queue()`.
   */
  function withProfileRegion(transport: Transport): Transport {
    let issued = 0;
    let accepted = 0;
    return async (request) => {
      const sequence = ++issued;
      const response = await transport(request);
      if (request.path === '/api/v1/profile' && response.status === 200 && sequence > accepted) {
        const body = response.body as { profile?: Record<string, unknown> } | null;
        if (body?.profile) {
          accepted = sequence;
          // Not `active` at response time: a pending activation (`activatePending`'s
          // own `profile()` call) races the account switch it is itself completing,
          // and by the time this resolves `active` can already be B while this
          // answer is still A's — the response NAMES its own account, so that is
          // the one to check, never whichever happens to be active right now.
          const current = active;
          const raw = body.profile;
          if (current !== null && current.account.id === raw.id) {
            void queue(async () => {
              if (active !== current) return;
              await rememberProfile(current.account.id, raw);
              await learnSuggestions(current.db, raw.quick_add_suggestions !== false);
              // An older server sends no key at all: that is not "the default", and must not reset the layout.
              if ('rail_layout' in raw) await learnRailLayout(current.db, raw.rail_layout);
              if (!await pendingPreferences(current.db)) await rememberRegion(current.account.id, parseRegion({ weekStart: raw.week_start, timeFormat: raw.time_format }));
            }).catch(() => undefined);
          }
        }
      }
      return response;
    };
  }

  async function closeActive() {
    deferredLocale?.(); deferredLocale = null;
    forgetPlace();
    const previous = active;
    active = null;
    setImageSource(null);
    // What a quit waits for, a closing profile waits for too: the post-its' last pause lands in ITS database.
    if (previous) { previous.unwatch(); previous.unregisterQuitSync(); await flush(); previous.unregisterTyping(); await previous.coordinator.suspend(); await previous.db.close(); }
  }

  async function finishErasure(account: Account, discardPending: boolean) {
    // A task window's last words land while the screen that answers it is still up.
    await Promise.all([closeTaskWindows(), closeNoteWindows()]);
    set({ kind: 'loading' });
    await closeActive();
    await deps.vault.remove(`account-${account.id}`);
    await deps.vault.remove(localeKey(account.id));
    await deps.vault.remove(profileKey(account.id));
    await deps.removeDatabase(`account-${account.id}`);
    await forgetPick(`account-${account.id}`);
    forgetSpotlight(`account-${account.id}`);
    if (discardPending) await deps.vault.remove(DESKTOP_PROFILE_ID);
    // Keep the tombstone until every required cleanup succeeds. A subsequent
    // handoff must not promote its credential over unfinished local erasure.
    await deps.vault.remove(ACTIVE_ACCOUNT);
  }

  async function expose(account: Account, transport: Transport, token: string, persist?: () => Promise<void>) {
    await Promise.all([closeTaskWindows(), closeNoteWindows()]);
    set({ kind: 'loading' });
    await closeActive();
    if (disposed) return;
    const profileId = `account-${account.id}`;
    const db = ownedDatabase(await deps.driver(profileId));
    migrating = true;
    try {
      await migrate(db);
      const identity = await storedMe(db);
      if (identity && identity.id !== account.id) throw new Error(t('desktop_account_mismatch'));
      if (!identity) await rememberMe(db, { id: account.id, name: account.name, initials: '' });
      if (disposed) { await db.close(); return; }
      await persist?.();
      if (disposed) { await db.close(); return; }
      const coordinator = new DesktopSyncCoordinator({
        profileId, db, transport, isOnline: deps.isOnline, onOnline: deps.onOnline,
        vault: deps.vault, removeProfileDatabase: deps.removeDatabase,
      });
      // ⌘Q must wait for THIS profile's own queue and sync — never a stale
      // one left registered after a profile switch or sign-out, which is why
      // `closeActive()` below calls the unregister this returns before it
      // flushes and closes anything the guard might still be reading.
      const unregisterQuitSync = registerQuitSync(db, coordinator, deps.isOnline);
      // §4: once the queue lets go (idle or review — never offline, parked or
      // mid-sync), re-learn what the server now holds; `owed` clears only once
      // that learn succeeded, so a failed GET tries again at the next state.
      //
      // ⚠️ NOTHING OWED STILL GLANCES AT THE PROFILE, at most once a minute: no
      // pull reads it, so another device's sidebar layout or suggestions switch
      // (or a fresh sign-in's, whose own read ran before `active` was set) would
      // otherwise wait for the next launch. {@link withProfileRegion} learns
      // from the answer; `onRailLayoutLearned` redraws the rail.
      let glanced = 0;
      const unwatch = coordinator.subscribe(next => {
        if (next.kind !== 'idle' && next.kind !== 'review') return;
        void (async () => {
          if (active?.coordinator !== coordinator) return;
          if (owed) {
            if (!await pendingPreferences(db)) await relearn(false);
            return;
          }
          if (Date.now() - glanced < PROFILE_GLANCE_MS) return;
          glanced = Date.now();
          await profile(transport);
        })().catch(() => undefined);
      });
      const stopTyping = beforeQuit(() => leaveTyping(db));
      // A comment nobody sent waits for the next launch — last, once the task windows have handed theirs over.
      const stopComments = afterFlush(() => saveComments(db));
      const unregisterTyping = () => { stopTyping(); stopComments(); };
      active = { account, profileId, db, coordinator, unregisterQuitSync, unregisterTyping, unwatch };
      // A restart with preference rows still queued owes a re-learn after their drain.
      owed = false;
      await pendingPreferences(db);
      await restoreComments(db, profileId).catch(() => undefined);
      // S1a: this profile's Mac calendars — off until Rust answers.
      void loadPick(profileId);
      const current = active;
      // Prose images (`rich/images.ts`): fetched once per profile and id, then the disk cache; a null answer is asked again next time.
      const images = new Map<number, Promise<string | null>>();
      setImageSource((tenantId, id) => {
        const known = images.get(id);
        if (known) return known;
        const asked = attachmentImageUrl(deps.fetch, { baseUrl: deps.baseUrl, token, tenantId, name: `p${account.id}-image` }, id).catch(() => null)
          .then(url => { if (url === null) images.delete(id); return url; });
        images.set(id, asked);
        return asked;
      });
      const session: SignedInSession = {
        kind: 'signed-in', ...controls, db, profileId, accountLabel: account.name,
        reportBug: async form => {
          const response = await deps.fetch(`${deps.baseUrl}/api/v1/bug-reports`, {
            method: 'POST',
            headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, [IDEMPOTENCY_HEADER]: crypto.randomUUID() },
            body: form,
          });
          const body = await response.json().catch(() => ({}));
          return { status: response.status, body };
        },
        isMigrating: () => migrating,
        history: coordinator.history,
        transport,
        setLook: async wanted => {
          await saveLook(db, transport, parseLook(await storedAppearance(db)), wanted);
        },
        // ⚠️ THE ONLY PLACE `token` IS READ AFTER THIS FUNCTION BUILDS IT.
        // `SignedInSession`'s own docblock says React receives neither the
        // credential nor tokens; these closures carry it without ever
        // returning it; `upload`/`open`/`previewBlob`/`workspaceImage` are
        // the whole surface.
        attachments: {
          extractPlan: (tenantId, spaceId, text, file) => extractPlan(transport, spaceId, text, crypto.randomUUID(),
            file ? { upload: nativeUploader(deps.fetch), baseUrl: deps.baseUrl, token, file } : undefined, tenantId),
          upload: (tenantId, taskId, file) => uploadAttachment(nativeUploader(deps.fetch), {
            baseUrl: deps.baseUrl, token, tenantId, taskId, file,
            idempotencyKey: crypto.randomUUID(),
          }),
          uploadToNote: (tenantId, noteId, file) => uploadAttachment(nativeUploader(deps.fetch), {
            baseUrl: deps.baseUrl, token, tenantId, noteId, file,
            idempotencyKey: crypto.randomUUID(),
          }),
          open: (tenantId, attachment, labels) => openAttachment(nativeAttachmentFetcher(deps.fetch), {
            baseUrl: deps.baseUrl, token, tenantId, attachment, labels,
          }),
          // The in-page preview uses the same disk cache as native downloads.
          previewBlob: (tenantId, attachment, labels) => fetchAttachmentBlob(deps.fetch, {
            baseUrl: deps.baseUrl, token, tenantId, attachment, labels,
          }),
          // A previewed PDF's own bytes, written to disk and read back as an
          // `asset://` URL — no token needed, but kept behind this same
          // boundary (not called directly from a UI component) so a test can
          // inject a fake `invoke` the way it already does for `upload`/`open`.
          cachePreviewAsset: (attachmentId, name, blob) => cachePreviewAsset(blob, attachmentId, name),
          workspaceImage: (url, tenantId) => fetchWorkspaceImage(deps.fetch, deps.baseUrl, token, url, tenantId),
          profilePhoto: () => fetchProfilePhoto(deps.fetch, deps.baseUrl, token),
          // Settings › Profile's picture (A1): the phone's own upload, over the desktop's uploader.
          uploadProfilePhoto: file => uploadPhoto(nativeUploader(deps.fetch), {
            baseUrl: deps.baseUrl, token, file, idempotencyKey: crypto.randomUUID(),
          }),
          // Workspace settings › General's picture (A4): the web's own `image` part, to the workspace named in the path.
          uploadWorkspaceImage: (tenantId, file) => nativeUploader(deps.fetch)({
            url: `${deps.baseUrl}/api/v1/workspace/${tenantId}/image`,
            headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, [IDEMPOTENCY_HEADER]: crypto.randomUUID() },
            file, fieldName: 'image',
          }),
          // A board's masthead picture (A5): the web's own `icon` part, to the board named in the path.
          uploadSpaceIcon: (spaceId, file) => nativeUploader(deps.fetch)({
            url: `${deps.baseUrl}/api/v1/spaces/${spaceId}/icon`,
            headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, [IDEMPOTENCY_HEADER]: crypto.randomUUID() },
            file, fieldName: 'icon',
          }),
          // Notes › Download (D7): the API twin online, the local `.md` otherwise.
          saveNote: (tenantId, note, words, online, format) => saveNote({ fetchImpl: deps.fetch, baseUrl: deps.baseUrl, token }, tenantId, note, words, online, format),
          // Notes › Import: the web's own `files[]` parts, one note per file; the raw answer.
          importNotes: async (spaceId, files) => {
            const body = new FormData();
            for (const file of files) body.append('files[]', file, file.name);
            const response = await deps.fetch(`${deps.baseUrl}/api/v1/spaces/${spaceId}/notes/import`, {
              method: 'POST',
              headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, [IDEMPOTENCY_HEADER]: crypto.randomUUID() },
              body,
            });
            return { status: response.status, body: await response.json().catch(() => null) };
          },
        },
        // B3: what the account menu's language submenu offers, as last cached.
        locales: () => (active === current ? offered : null),
        // Plan 2026-10-04 §3: queued always (offline too), applied at once.
        // The language is held back while quick add holds work (a remount
        // would drop it), the other keys still save; a failed append changes
        // nothing. The post-its' windows are put away only when a remount
        // follows, which brings them back.
        savePreferences: edits => queue(async () => {
          if (active !== current) return 'failed' as const;
          let busy = false;
          if (edits.language !== undefined && quickAddBusy()) {
            const { language: _held, ...rest } = edits;
            if (Object.keys(rest).length === 0) return 'busy' as const;
            edits = rest;
            busy = true;
          }
          try { await saveProfilePreferences(db, edits); } catch { return 'failed' as const; }
          owed = true;
          heard = ++asked;
          // Nothing cached to apply over: the re-learn after the drain draws the server's answer.
          if (offered) {
            const next: HeldLocale = {
              ...offered,
              ...parseRegion({
                weekStart: edits.weekStart === undefined ? offered.weekStart : edits.weekStart,
                timeFormat: edits.timeFormat === undefined ? offered.timeFormat : edits.timeFormat,
              }),
              // Null ("follow the workspace") cannot resolve here (§5): the re-learn does it.
              ...(edits.language ? { locale: loadable(edits.language) ? edits.language : 'en' } : {}),
            };
            if (state.kind === 'ready' && next.locale !== state.locale && !quickAddBusy()) await flush();
            // Cached, loaded (and told to the other windows and the menus), then remounted.
            await learnLocale(account.id, next, true);
          }
          return busy ? 'busy' as const : 'switched' as const;
        }),
        // B3: the account menu's quick switch.
        switchLocale: tag => session.savePreferences!({ language: tag }),
        heldProfile: async () => {
          const kept = await deps.vault.load(profileKey(account.id)).catch(() => null);
          const held = heldLocale(await deps.vault.load(localeKey(account.id)).catch(() => null));
          if (kept === null || !held) return null;
          try {
            const row = readProfile({ profile: { ...JSON.parse(kept), languages: held.languages } });
            return { ...row, clock: resolveClock(row.timeFormat, held.locale) };
          } catch { return null; }
        },
        // A4: the default workspace's language was saved. A reader with no
        // language of their own speaks it: ask the profile again — a flush and
        // a remount only if the locale moved, nothing at all if it did not.
        relearnLocale: async () => { if (active === current) await relearn(true); },
        coordinator: {
          get state() { return coordinator.state; },
          get lastSuccessfulSync() { return coordinator.lastSuccessfulSync; },
          get attemptedSync() { return coordinator.attemptedSync; },
          subscribe: listener => coordinator.subscribe(listener),
          start: () => coordinator.start(), stop: () => coordinator.stop(), refresh: () => coordinator.refresh(),
          installUpdate: work => coordinator.installUpdate(work),
          park: () => coordinator.park(),
          signOut: () => queue(async () => {
            if (active !== current) return;
            // The post-its' last pause — in-app and in their own windows — lands, and the windows close, before the erasure.
            await flush();
            unregisterTyping();
            await Promise.all([closeTaskWindows(), closeNoteWindows()]);
            // Its token draws no more pictures (`closeActive()` is not on this path).
            setImageSource(null);
            set({ kind: 'loading' });
            try {
              // A crash or native erasure failure must resume deletion, never
              // restore the old account just because its pointer survived.
              await deps.vault.save(ACTIVE_ACCOUNT, JSON.stringify({ ...account, removing: true }));
              // While the token still exists: forgotten here alone, it would go on opening the account (the phone's
              // `signOutDevice`). Best effort — the web's devices page revokes one that could not be reached.
              await Promise.race([
                transport({ method: 'DELETE', path: '/api/v1/devices/current', headers: { Accept: 'application/json' } }).catch(() => undefined),
                sleep(REVOKE_WAIT_MS),
              ]);
              await coordinator.signOut();
              await deps.vault.remove(localeKey(account.id));
              await deps.vault.remove(profileKey(account.id));
              // Its post-it windows were closed by the flush, still marked up: they are not for the next profile.
              forgetNativeDesk(profileId);
              forgetSpotlight(profileId);
              forgetPersonPhotos();
              forgetPlace();
              forgetSettings();
              // S1a: its Mac calendars leave Rust's config.
              await forgetPick(profileId);
              active = null;
              await deps.vault.remove(DESKTOP_PROFILE_ID);
              await deps.vault.remove(ACTIVE_ACCOUNT);
              failedHandoff = false;
              await signedOut();
            } catch { set({ kind: 'failed' }); }
          }),
        },
      };
      /**
       * Ask the profile and learn it, unless preference rows are still owed (§4);
       * `owed` clears once learned. The GET runs outside `queue()`, so a slow one
       * stalls no save or menu press; the checks and the learn run inside it.
       * `following`: only for a reader with no language of their own (A4's case),
       * anyone else is left as they are.
       */
      async function relearn(following: boolean): Promise<void> {
        const ask = ++asked;
        let person: ProfileRow;
        try { person = await profile(transport); } catch { return; }
        await queue(async () => {
          if (active !== current || person.id !== account.id || ask < heard) return;
          if (following && person.language != null) return;
          if (await pendingPreferences(db)) return;
          const answer = localeOf(person)?.locale;
          const next = loadable(answer) ? answer : 'en';
          if (answer !== undefined && state.kind === 'ready' && next !== state.locale && !quickAddBusy()) await flush();
          await learnLocale(account.id, person);
          heard = ask;
          owed = false;
        });
      }
      // This account's strings before its tree paints; English with nothing cached.
      const cached = heldLocale(await deps.vault.load(localeKey(account.id)).catch(() => null));
      offered = cached;
      publishRegion(parseRegion(cached));
      const locale = await applyLocale(cached?.locale).catch(() => desktopLocale());
      migrating = false;
      set({ kind: 'ready', session, locale });
    } catch (error) { await db.close(); throw error; }
    finally { migrating = false; }
  }

  /**
   * Cache what the server answered; a different locale loads and remounts the tree, the same one does nothing.
   * `own`: `savePreferences`' own value, which its own queued row must not hold back once quick add lets go.
   */
  async function learnLocale(accountId: number, row: object, own = false) {
    const held = localeOf(row);
    if (!held) return;
    // A cache that cannot be written costs the next cold start its strings, never a sign-in.
    await deps.vault.save(localeKey(accountId), JSON.stringify(held)).catch(() => undefined);
    if (active?.account.id === accountId) { offered = held; publishRegion(parseRegion(held)); }
    if (active?.account.id !== accountId || state.kind !== 'ready' || state.locale === held.locale) return;
    // A remount would drop the box's held files or its open draft: wait for it, then look again.
    if (quickAddBusy()) {
      deferredLocale?.();
      deferredLocale = whenQuickAddIdle(() => {
        deferredLocale = null;
        void queue(async () => { if (active?.account.id === accountId && (own || !await pendingPreferences(active.db))) await learnLocale(accountId, row, own); });
      });
      return;
    }
    const locale = await applyLocale(held.locale).catch(() => desktopLocale());
    if (active?.account.id === accountId && state.kind === 'ready' && state.locale !== locale) set({ ...state, locale });
  }

  /** The launch refresh: once online (now, or at the first `online`), ask the server which locale it is. */
  function refreshLocale(account: Account, transport: Transport) {
    const current = active;
    const ask = () => {
      const sequence = ++asked;
      void profile(transport)
        .then(person => queue(async () => {
          if (!current || active !== current || person.id !== account.id || sequence < heard || await pendingPreferences(current.db)) return;
          await learnLocale(account.id, person);
          heard = sequence;
        }))
        .catch(() => undefined);
    };
    void Promise.resolve(deps.isOnline()).then(online => {
      if (online) { ask(); return; }
      const stop = deps.onOnline(() => { stop(); if (active === current) ask(); });
    }).catch(() => undefined);
  }

  async function activatePending(): Promise<boolean> {
    const token = await deps.vault.load(DESKTOP_PROFILE_ID);
    if (!token || disposed) return false;
    const previous = accountFrom(await deps.vault.load(ACTIVE_ACCOUNT));
    if (previous?.removing) await finishErasure(previous, false);
    if (disposed) return false;
    const transport = withProfileRegion(httpTransport({ baseUrl: deps.baseUrl, token, fetch: deps.fetch, client: DESKTOP_CLIENT }));
    // Even a valid pairing token can belong to another person. Never reuse the
    // previous account's queue or cursor on the strength of the link alone.
    const person = await profile(transport);
    const account = accountFrom(JSON.stringify({ id: person.id, name: person.name }))!;
    if (disposed) return false;
    await expose(account, transport, token, async () => {
      await deps.vault.save(`account-${account.id}`, token);
      await deps.vault.save(ACTIVE_ACCOUNT, JSON.stringify(account));
      await deps.vault.remove(DESKTOP_PROFILE_ID);
      // Bound with the credential, so a failed activation leaves no `locale-{id}`; `expose` then paints in it.
      await learnLocale(account.id, person);
      // Settings › Profile's offline seed: `withProfileRegion` skipped this answer, nothing was active yet.
      await rememberProfile(account.id, person);
    });
    failedHandoff = false;
    return true;
  }

  async function restore() {
    set({ kind: 'loading' });
    const account = accountFrom(await deps.vault.load(ACTIVE_ACCOUNT));
    if (account) {
      if (account.removing) {
        await finishErasure(account, true);
        await signedOut();
        return;
      }
      const token = await deps.vault.load(`account-${account.id}`);
      if (token) {
        const transport = withProfileRegion(httpTransport({ baseUrl: deps.baseUrl, token, fetch: deps.fetch, client: DESKTOP_CLIENT }));
        await expose(account, transport, token);
        refreshLocale(account, transport);
        return;
      }
      // A sign-out interrupted after credential removal must never reopen its
      // cache. The pointer is not authentication and is safe to discard.
      await deps.vault.remove(ACTIVE_ACCOUNT);
    }
    if (!await activatePending()) await signedOut();
  }

  return {
    getSnapshot: () => state,
    async beginBrowserSignIn() { try { await deps.handoff.beginBrowserSignIn(); } catch { fail(); } },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start(): Promise<void> {
      if (started) return started;
      started = queue(async () => {
        try {
          await restore();
          // Finish a validated handoff whose process died before promotion.
          // If it cannot be checked now, retain the separately bound account.
          if (active) { try { await activatePending(); } catch { fail(); } }
        } catch { set({ kind: 'failed' }); }
        if (disposed) return;
        try {
          const stop = await deps.handoff.listen(
            () => { void queue(async () => { try { await activatePending(); } catch { if (!active) set({ kind: 'failed' }); fail(); } }); },
            fail,
            // A pair link is taken only while the signed-out screen is up (`session.ts`).
            () => !active && state.kind === 'ready' && state.session.kind === 'signed-out',
          );
          if (disposed) stop(); else unlisten = stop;
        } catch { fail(); }
      });
      return started;
    },
    retry: () => queue(async () => { try { await restore(); } catch { set({ kind: 'failed' }); } }),
    async dispose() {
      disposed = true; unlisten?.(); unlisten = null; active?.coordinator.stop();
      await tail;
      await closeActive();
      listeners.clear(); failures.clear();
    },
  };
}

export type DesktopRuntime = ReturnType<typeof createDesktopRuntime>;
