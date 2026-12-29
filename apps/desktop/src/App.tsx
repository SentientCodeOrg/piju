import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { DesktopUpdater, peekUpdatePort } from './platform/updater';
import { UpdateNotice, downloadDiagnostics, type ReleaseMetadata } from './screens/ReleasePanel';
import { relabelMenus, setMenuUpdateVersion } from './platform/menuLabels';
import { buildDiagnostics } from './platform/diagnostics';
import { storedAppearance, writeMark } from '@piju/core/store/store';
import type { AttachmentRow } from '@piju/core/wire/types';
import type { Pickable } from '@piju/core/wire/attachments';
import type { ProfileRow } from '@piju/core/wire/profile';
import type { ProfilePreferenceEdits } from '@piju/core/actions/write';
import type { OpenLabels } from './platform/attachments';
import { buried, depth } from '@piju/core/store/queue';
import { askConfirm } from '../../../resources/js/web/chrome/confirmStore';
import { closePane } from './pane/pane';
import { flush } from './platform/quit';
import { keptComments } from './screens/keptPlace';
import { deviceDay } from './views/MineRowMenu';
import { t } from '../../../resources/js/web/t';

import { SignIn } from './screens/SignIn';
import { SyncReview, LostFilesNotice } from './screens/SyncReview';
import { InvitationBanner } from './screens/InvitationBanner';
import { SyncStatusChip } from './chrome/SyncStatus';
import { DesktopWork, MINE_BOARD_PREFS_KEY, MINE_BOARD_TOOLBAR_KEY, MINE_CALENDAR_KEY, MINE_TOOLBAR_KEY, MINE_VIEW_KEY, type DesktopWorkProps } from './screens/DesktopWork';
import { holdsQuickAddFiles, QUICK_ADD_DRAFT_MARK, QUICK_ADD_HELD_FILES_MARK, useLostQuickAddFiles } from './chrome/quickAddPort';
import type { SignInProvider } from './session/handoff';
import type { DesktopSession } from './session/session';
import type { DesktopSyncCoordinator } from './sync/coordinator';
import { DEFAULT_LOOK, mirrorLook, parseLook, publishLook, publishedLook, type DesktopLook } from './look';
import type { HeldLocale } from './session/runtime';

/** How a language switch ended: done, refused while quick add holds files, or not saved (nothing changed). */
export type LocaleSwitch = 'switched' | 'busy' | 'failed';

export interface SignedOutSession {
  kind: 'signed-out';
  beginBrowserSignIn(provider?: SignInProvider): Promise<void>;
  listen: DesktopSession['listen'];
}

/** The active-session shape exposes recovery controls, never a bearer token. */
export interface SignedInSession extends Omit<SignedOutSession, 'kind'> {
  kind: 'signed-in';
  db: DesktopWorkProps['db'];
  today?: string;
  retention?: DesktopWorkProps['retention'];
  history?: DesktopWorkProps['history'];
  coordinator: Pick<DesktopSyncCoordinator, 'state' | 'subscribe' | 'start' | 'stop' | 'refresh' | 'signOut' | 'installUpdate' | 'lastSuccessfulSync'>
    /** Optional: absent (as in older fixtures/tests) reads as "no attempt yet", same as a fresh launch. */
    & { attemptedSync?: boolean;
      /** A refused credential outside sync (Settings): parked as sync parks — never erased. */
      park?(): void };
  /** Fail closed until the composition root confirms all SQLite migrations completed. */
  isMigrating?(): boolean;
  accountLabel?: string;
  /** `account-{id}` — the database's own name, and the key per-profile session state is kept under. */
  profileId?: string;
  onSignedOut?(): void;
  setLook?(wanted: Partial<DesktopLook>): Promise<void>;
  /** B3: the cached `locale-{id}` — what the language submenu lists. */
  locales?(): HeldLocale | null;
  /** B3: the account's language — `savePreferences({ language })`. */
  switchLocale?(tag: string): Promise<LocaleSwitch>;
  /** Queue language, week start, clock and zone (offline too) and apply them at once (`session/runtime.ts`). */
  savePreferences?(edits: ProfilePreferenceEdits): Promise<LocaleSwitch>;
  /** The last profile answer kept in `locale-{id}`: Settings › Profile's seed after a restart. */
  heldProfile?(): Promise<ProfileRow | null>;
  /** A4: the default workspace's language changed — re-ask the profile's locale (B3's path). */
  relearnLocale?(): Promise<void>;
  /** The account's authorised requests, the token closed over inside — the row menu's online verbs. */
  transport?: DesktopWorkProps['transport'];
  reportBug?: DesktopWorkProps['reportBug'];
  /**
   * The multipart upload and the bearer-authorised download, both closed
   * over the account's own token in `session/runtime.ts` — see that file's
   * own note beside where this is built. Neither method's signature carries
   * the credential; only the composition root ever reads it.
   */
  attachments?: {
    extractPlan?(tenantId: number, spaceId: number, text: string, file?: Pickable): ReturnType<typeof import('@piju/core/wire/online').extractPlan>;
    upload(tenantId: number, taskId: number, file: Pickable): Promise<AttachmentRow>;
    /** A file into a note's prose (`/v1/notes/{id}/attachments`). */
    uploadToNote?(tenantId: number, noteId: number, file: Pickable): Promise<AttachmentRow>;
    open(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<void>;
    /** The in-page preview's own bytes — no Rust, no OS launch; see `platform/attachments.ts`'s `fetchAttachmentBlob`. Absent draws no Preview control. */
    previewBlob?(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<Blob>;
    /** A previewed PDF written to disk and read back as an `asset://` URL — see `platform/attachments.ts`'s `cachePreviewAsset`. Absent keeps a previewed PDF on a `blob:` URL, which WKWebView does not render inside an iframe. */
    cachePreviewAsset?(attachmentId: number, name: string, blob: Blob): Promise<string>;
    /** A workspace's picture URL, fetched with the token, as a `data:` URL — null for any failure. */
    workspaceImage?(url: string, tenantId?: number): Promise<string | null>;
    /** The reader's own account photo, fetched with the token — null for no photo or any failure. */
    profilePhoto?(): Promise<Blob | null>;
    /** Settings › Profile: a new account photo; answers the profile the server now holds. */
    uploadProfilePhoto?(file: Pickable): Promise<ProfileRow>;
    /** Workspace settings › General (A4): the workspace's picture, multipart to `/api/v1/workspace/{tenant}/image`; the raw answer. */
    uploadWorkspaceImage?(tenantId: number, file: Pickable): Promise<{ status: number; body: unknown }>;
    /** A board's masthead (A5): its picture, multipart to `/api/v1/spaces/{space}/icon`; the raw answer. */
    uploadSpaceIcon?(spaceId: number, file: Pickable): Promise<{ status: number; body: unknown }>;
    /** Notes › Import: files as notes, multipart to `/api/v1/spaces/{space}/notes/import`; the raw answer. */
    importNotes?(spaceId: number, files: readonly File[]): Promise<{ status: number; body: unknown }>;
    /** Notes › Download (D7): the note saved through Rust's dialog — the API's zip/`.md` online when it names an attachment, else the local `.md`. `false` = cancelled. */
    saveNote?(tenantId: number, note: { id: number; title: string; body: string }, words: { name: (id: number) => string | null; unknown: string }, online: boolean, format?: 'md' | 'rtf' | 'docx' | 'odt'): Promise<boolean>;
  };
}

export interface AppProps {
  session: SignedOutSession | SignedInSession;
}

export function App({ session }: AppProps) {
  const [handoffFailed, setHandoffFailed] = useState(false);
  // Signed out, an install the About window runs makes the sign-in inert until it reports.
  const [updating, setUpdating] = useState(updatingNow);
  // Main's last look (the mirror) until SQLite answers: no flash of the default at launch.
  const [look, setLook] = useState<DesktopLook>(publishedLook);

  useEffect(() => {
    if (session.kind !== 'signed-in' || !session.db) {
      setLook(DEFAULT_LOOK);
      return;
    }
    const db = session.db;
    let active = true;
    const load = () => { void storedAppearance(db).then(held => { if (active) setLook(parseLook(held)); }); };
    load();
    const unsubscribe = session.coordinator.subscribe(load);
    return () => { active = false; unsubscribe(); };
  }, [session]);

  useEffect(() => {
    publishLook(look);
    mirrorLook(look);
  }, [look]);
  // Unmount only — never between one `look` and the next, or every change publishes the
  // default first: the post-its (and every other window) flash it, then the real look, twice.
  // The signed-out branch above already sets `DEFAULT_LOOK` on its own sign-out.
  useEffect(() => () => publishLook(DEFAULT_LOOK), []);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | null = null;

    void session.listen(
      () => undefined,
      () => { if (active) setHandoffFailed(true); },
      // A pair link is taken only on the signed-out screen (`session/session.ts`).
      () => session.kind === 'signed-out',
    ).then((unlisten) => {
      if (active) {
        stop = unlisten;
      } else {
        unlisten();
      }
    }).catch(() => {
      if (active) setHandoffFailed(true);
    });

    return () => {
      active = false;
      stop?.();
    };
  }, [session]);

  if (session.kind !== 'signed-out') {
    return <>
      {handoffFailed && <p role="alert">{t('desktop_sign_in_error')}</p>}
      <ActiveDesktop session={session} look={look} onLook={async wanted => {
        setLook(prev => parseLook({ ...prev, ...wanted }));
        await session.setLook?.(wanted);
      }} />
    </>;
  }

  return (
    <div className="desktop-signed-out">
    <SignIn
      onSignIn={async provider => {
        setHandoffFailed(false);
        await session.beginBrowserSignIn(provider);
      }}
      onFailure={() => setHandoffFailed(true)}
      failed={handoffFailed}
      disabled={updating}
    />
    <ReleaseSurface session={session} onUpdating={setUpdating} />
    </div>
  );
}

/** How long a sign-out tries to send what is queued before it asks. */
const SIGN_OUT_SYNC_MS = 5_000;

/**
 * Signing out erases this device's copy, so what was never sent would be gone
 * for good: send it first, and ask before erasing whatever would not go — a
 * queued change, one the server refused, a file still to upload, a comment
 * half written. A queue that cannot be read counts as unsent.
 */
async function mayErase(db: NonNullable<DesktopWorkProps['db']>, coordinator: Pick<DesktopSyncCoordinator, 'refresh'>): Promise<boolean> {
  const unsent = async () => {
    if (holdsQuickAddFiles() || Object.keys(keptComments(db)).length > 0) return true;
    return Promise.all([depth(db), buried(db)]).then(([left, refused]) => left > 0 || refused.length > 0, () => true);
  };
  await flush();
  if (!await unsent()) return true;
  // Twice: a sync already under way may have read the queue before the last write reached it.
  const send = async () => { await coordinator.refresh(); if (await unsent()) await coordinator.refresh(); };
  await Promise.race([send().catch(() => undefined), new Promise(resolve => setTimeout(resolve, SIGN_OUT_SYNC_MS))]);
  if (!await unsent()) return true;
  return askConfirm({
    title: t('desktop_sign_out_unsent_title'), body: t('desktop_sign_out_unsent_body'),
    confirm: t('desktop_sign_out_unsent_go'), tone: 'danger',
  });
}

function ActiveDesktop({ session, look, onLook }: {
  session: SignedInSession; look: DesktopLook; onLook(wanted: Partial<DesktopLook>): void;
}) {
  const [updating, setUpdating] = useState(updatingNow);
  const [state, setState] = useState(session.coordinator.state);
  const [startFailed, setStartFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const lifecycle = useRef(0);
  const lostFiles = useLostQuickAddFiles(session.db);

  useEffect(() => {
    let active = true;
    lifecycle.current += 1;
    setState(session.coordinator.state);
    setStartFailed(false);
    const unsubscribe = session.coordinator.subscribe(next => {
      setState(next);
      setRevision(value => value + 1);
      if (next.kind === 'offline' || next.kind === 'parked') {
        void closePane().catch(() => {});
      }
    });

    void Promise.resolve(session.coordinator.start()).catch(() => {
      if (active) {
        // The coordinator has already redacted the reason into its state. This
        // boolean makes a duplicate owner visible even if its state subscriber
        // was replaced while the start promise settled.
        setStartFailed(true);
      }
    });

    return () => {
      active = false;
      lifecycle.current += 1;
      unsubscribe();
      session.coordinator.stop();
    };
  }, [session.coordinator]);

  const visibleState = startFailed ? { kind: 'review' as const, mutationsLocked: false as const, commands: [] } : state;
  // The device's day moves at midnight with nothing else re-rendering an idle, online app: re-read it each minute
  // (React bails out of an unchanged value), or a priority saved after midnight is written to yesterday.
  const [deviceToday, setDeviceToday] = useState(deviceDay);
  useEffect(() => {
    const id = setInterval(() => setDeviceToday(deviceDay()), 60_000);
    return () => clearInterval(id);
  }, []);
  const today = session.today ?? deviceToday;

  const signingOut = useRef(false);
  const signOut = async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    try {
      if (session.db && !await mayErase(session.db, session.coordinator)) return;
      await erase();
    } finally { signingOut.current = false; }
  };
  const erase = () => {
    void closePane().catch(() => {});
    // ⚠️ THE REMEMBERED TOOLBAR TOO. `session.coordinator.signOut()` below
    // erases this device's whole profile database (`coordinator.ts`'s own
    // `signOut()`, `removeProfileDatabase`; `session/runtime.ts:107`'s
    // `finishErasure` does the same for a full account erasure) — every mark
    // in it, `DesktopWork`'s own `MINE_TOOLBAR_KEY` and `MINE_VIEW_KEY` included, goes with it.
    // This best-effort clear only covers the window between the click and
    // that erase landing, so nothing drawn in the meantime (or a signOut that
    // fails before reaching the database) inherits the last reader's scope,
    // filters, sort and group, or their quick-add draft and held-file names.
    if (session.db) {
      for (const mark of [MINE_TOOLBAR_KEY, MINE_VIEW_KEY, MINE_BOARD_TOOLBAR_KEY, MINE_BOARD_PREFS_KEY, MINE_CALENDAR_KEY, QUICK_ADD_DRAFT_MARK, QUICK_ADD_HELD_FILES_MARK]) {
        void writeMark(session.db, mark, '').catch(() => {});
      }
    }
    return session.coordinator.signOut().then(() => session.onSignedOut?.()).catch(() => setStartFailed(true));
  };

  const refresh = async () => {
    try {
      await session.coordinator.refresh();
      setStartFailed(false);
    } catch {
      setStartFailed(true);
    }
  };
  const onSignIn = () => session.beginBrowserSignIn();

  // No profile database yet: there is no work to put inside a Shell (and so
  // no app bar for a chip to sit in) — the old full-page recovery screen
  // carries the whole screen on its own, same as before.
  if (!session.db) {
    return <div className="desktop-active">
      <ReleaseSurface session={session} onUpdating={setUpdating} />
      <SyncReview state={visibleState} onRefresh={refresh} onSignIn={onSignIn} lostFiles={lostFiles} />
    </div>;
  }

  // Once there is a Shell (`chrome/AppBar`), the band is gone: idle draws
  // nothing, and anything that needs the reader is a quiet chip in the app
  // bar's trailing area (`SyncStatusChip`) beside the account controls the
  // Shell already owns — not a second full-width band under it. The lost
  // quick-add files notice is unrelated to sync state, so it keeps the old
  // `syncStrip` slot, just without the band that used to ride along with it.
  const syncStrip = <>
    <LostFilesNotice lostFiles={lostFiles} />
    <InvitationBanner transport={session.transport} syncedAt={session.coordinator.lastSuccessfulSync} onJoined={refresh} />
  </>;
  const trailing = <>
    <SyncStatusChip state={visibleState} onRefresh={refresh} onSignIn={onSignIn}
      firstSync={!session.coordinator.attemptedSync} lastSuccessfulSync={session.coordinator.lastSuccessfulSync}
      db={session.db} today={today} />
    <ReleaseSurface session={session} onUpdating={setUpdating} />
  </>;

  return (
    <DesktopWork db={session.db} profileId={session.profileId} today={today} revision={revision} syncedAt={session.coordinator.lastSuccessfulSync}
      mutationsLocked={state.mutationsLocked || updating}
      onCommitted={() => {
        const generation = lifecycle.current;
        const alreadySyncing = session.coordinator.state.kind === 'syncing';
        // The active run may already have drained. Wake a fresh run after it
        // settles, but never revive a profile that was stopped or replaced.
        void session.coordinator.refresh().then(() => {
          if (alreadySyncing && lifecycle.current === generation) return session.coordinator.refresh();
        }).catch(() => { if (lifecycle.current === generation) setStartFailed(true); });
      }}
      online={(state.kind === 'idle' && session.coordinator.attemptedSync) || state.kind === 'syncing' || state.kind === 'review'}
      syncing={state.kind === 'syncing'}
      retention={session.retention} history={session.history} look={look} onLook={onLook}
      onCredentialRejected={() => session.coordinator.park?.()}
      accountLabel={session.accountLabel ?? t('desktop_signed_in_label')} attachments={session.attachments} transport={session.transport} reportBug={session.reportBug}
      locales={session.locales?.() ?? null} onLanguage={session.switchLocale} onPreferences={session.savePreferences} heldProfile={session.heldProfile}
      onDefaultLanguage={session.relearnLocale}
      // ⚠️ UNDEFINED WHILE AN UPDATE RUNS, which is what the old header's
      // `disabled={updating}` did. `DesktopWork` wraps this in `() =>
      // onSignOut?.()`, so the rail still draws the link and the click is inert.
      onSignOut={updating ? undefined : () => { void signOut(); }}
      syncStrip={syncStrip} trailing={trailing} />
  );
}

/**
 * Main's side of releases, one per app process so a remount (language,
 * sign-in/out, profile switch) keeps it: the quiet background check, when it
 * is next due, and the About window's install hold — granted on `about:hold
 * {token}`, lifted by the `about:installed` carrying that token, or by Rust's
 * token-less one when the window is gone.
 */
let release = freshRelease();
function freshRelease() {
  return {
    // Only checks, through `release_peek`: installing belongs to the About window.
    quiet: new DesktopUpdater(peekUpdatePort, () => ({ migrating: false, syncing: false }), work => work()),
    hold: null as { token: unknown; end(installed: boolean): void } | null,
    nextCheck: 0,
  };
}
/** Tests only: a fresh app process. */
export function resetReleaseForTests(): void { release = freshRelease(); }
/** An install hold is active, or an update is installed and waits for the restart. */
const updatingNow = () => release.hold !== null || release.quiet.state.kind === 'installed';

function ReleaseSurface({ session, onUpdating }: AppProps & { onUpdating?(value: boolean): void }) {
  const [metadata, setMetadata] = useState<ReleaseMetadata | null>(null);
  const [, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    void invoke<ReleaseMetadata>('release_metadata').then(value => { if (active) setMetadata(value); }).catch(() => undefined);
    const unsubscribe = session.kind === 'signed-in' ? session.coordinator.subscribe(() => refresh(value => value + 1)) : () => undefined;
    return () => { active = false; unsubscribe(); };
  }, [session]);

  // The window's install guard: sync (or, signed out, the sign-in) stays held
  // from the reply until the window reports the install over — and, if it
  // worked, until the restart.
  const hold = (token: unknown) => {
    const reply = (ok: boolean) => { void emitTo('about', 'about:hold-reply', { ok, token }).catch(() => undefined); };
    if (release.hold) { reply(false); return; }
    if (session.kind !== 'signed-in') release.hold = { token, end: () => undefined };
    else {
      if ((session.isMigrating?.() ?? true) || session.coordinator.state.kind === 'syncing') { reply(false); return; }
      // installUpdate runs `work` synchronously when it takes the hold, and returns false untouched when it cannot.
      void session.coordinator.installUpdate(() => new Promise<boolean>(end => { release.hold = { token, end }; }));
      if (!release.hold) { reply(false); return; }
    }
    onUpdating?.(true);
    reply(true);
  };
  const installed = (payload: { installed?: unknown; token?: unknown } | undefined) => {
    const held = release.hold;
    if (!held || (payload?.token != null && payload.token !== held.token)) return;
    const done = payload?.installed === true;
    release.hold = null;
    held.end(done);
    if (done) release.quiet.markInstalled();
    onUpdating?.(done);
  };
  const openAbout = (check = false, update = false) => invoke('about_open', { check, update }).catch(() => undefined);
  useEffect(() => {
    let active = true;
    const stops: Array<() => void> = [];
    const on = (name: string, run: (payload: any) => void) => {
      // No native menu (e.g. this component under test, or a window without
      // the Tauri IPC bridge) means listen() rejects; that's not a failure.
      void listen<any>(name, event => run(event?.payload)).then(stop => { if (active) stops.push(stop); else stop(); }).catch(() => undefined);
    };
    on('menu://about', () => { void openAbout(); });
    on('menu://check-updates', () => { void openAbout(true, release.quiet.state.kind === 'available'); });
    on('about:hold', payload => hold(payload?.token));
    on('about:installed', installed);
    on('about:checked', payload => release.quiet.observe(typeof payload?.version === 'string' ? payload.version : null, payload?.urgent === true));
    // The app is about to restart: what a quit saves, it saves too.
    on('about:restart', payload => {
      void flush().then(() => emitTo('about', 'about:restart-reply', { token: payload?.token })).catch(() => undefined);
    });
    on('menu://export-diagnostics', () => {
      const current = latest.current;
      if (!current.panelMetadata) return;
      downloadDiagnostics(buildDiagnostics({ ...current.panelMetadata, syncState: current.syncState, lastSuccessfulSync: current.lastSuccessfulSync }));
    });
    return () => { active = false; stops.splice(0).forEach(stop => stop()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, onUpdating]);

  const panelMetadata = metadata ? { ...metadata, account: session.kind === 'signed-in' ? session.accountLabel ?? t('desktop_signed_in_label') : undefined } : null;
  const syncState = session.kind === 'signed-in' ? session.coordinator.state.kind : 'signed-out';
  const lastSuccessfulSync = session.kind === 'signed-in' ? session.coordinator.lastSuccessfulSync : null;
  // The native menu's click carries no data (never a path or a diagnostics
  // value — see src-tauri/src/lib.rs's menu_event_channel), so the
  // export-diagnostics listener supplies the payload itself, from whatever
  // this surface currently knows.
  const latest = useRef({ panelMetadata, syncState, lastSuccessfulSync });
  latest.current = { panelMetadata, syncState, lastSuccessfulSync };

  // "Check for Updates…" reads "Update to PiJu X…" while the quiet check holds a version.
  useEffect(() => release.quiet.subscribe(() => {
    const state = release.quiet.state;
    if (setMenuUpdateVersion(state.kind === 'available' ? state.version : null)) void relabelMenus();
  }), []);

  // Background checks: a minute after launch, then every six hours — due per
  // process, not per mount. Only the check: the notice opens the window, and
  // installing stays a click there.
  const updatesEnabled = metadata?.enabled === true;
  useEffect(() => {
    if (!updatesEnabled) return undefined;
    release.nextCheck ||= Date.now() + 60_000;
    let timer = 0;
    const arm = () => {
      timer = window.setTimeout(() => {
        release.nextCheck = Date.now() + 6 * 60 * 60_000;
        arm();
        void release.quiet.check(true);
      }, Math.max(0, release.nextCheck - Date.now()));
    };
    arm();
    return () => window.clearTimeout(timer);
  }, [updatesEnabled]);

  if (!panelMetadata) return null;
  // An installed update leaves the quiet updater `installed`: the notice (only for `available`) is gone.
  return <UpdateNotice updater={release.quiet} hidden={false} onView={() => { void openAbout(true, true); }} />;
}
