import { useEffect, useState } from 'react';
import type { Db } from '@piju/core/store/db';
import { changeItBack, leaveIt } from '@piju/core/actions/write';
import { groupLost, syncScreen, type LostItem, type NewsItem } from '@piju/core/view/sync';
import type { DesktopSyncState } from '../sync/status';
import { t } from '../../../../resources/js/web/t';

export interface SyncReviewProps {
  state: DesktopSyncState;
  onRefresh(): void | Promise<void>;
  onSignIn?(): void | Promise<void>;
  onSignOut?(): void | Promise<void>;
  /** Files quick add was still holding when the app last quit — named once, then forgotten (`useLostQuickAddFiles`). */
  lostFiles?: string[];
  /**
   * Draw a `<div>` instead of a `<main>` landmark. `chrome/SyncStatus.tsx`'s
   * popover embeds this markup inside the app bar's `<header>`, where a
   * second document-level `<main>` is both invalid and confusing to a screen
   * reader; the full-page fallback (`App.tsx`, no `<Shell>` yet to carry one)
   * keeps the real landmark.
   */
  bare?: boolean;
  /**
   * The profile database and the reader's day. With them the review names
   * each change and its reason (`ReviewItems`) and can drop or undo it; the
   * pre-profile fallback has neither and keeps the generic list.
   */
  db?: Db;
  today?: string;
}

/**
 * Files quick add was still holding when the app last quit — named once,
 * independent of the sync state, so `chrome/SyncStatus.tsx`'s chip (which
 * replaces the rest of this screen once there is a Shell to sit in) still
 * has somewhere to put it.
 */
export function LostFilesNotice({ lostFiles }: { lostFiles: string[] }) {
  const [dismissed, setDismissed] = useState(false);
  if (lostFiles.length === 0 || dismissed) return null;
  return (
    <p role="status">
      {t('desktop_lost_files_notice', { app: 'PiJu', files: lostFiles.join(', ') })}
      {' '}
      <button type="button" onClick={() => setDismissed(true)}>{t('desktop_sync_dismiss')}</button>
    </p>
  );
}

/**
 * A recovery surface, not a transport console: no command arguments, codes or
 * exception text. With a `db` it names the task and shows a refusal's own
 * sentence (`ReviewItems`), the one thing that says what to do differently.
 * Durable core queue records remain the source of truth.
 */
export function SyncReview({ lostFiles = [], ...props }: SyncReviewProps) {
  return <>
    <LostFilesNotice lostFiles={lostFiles} />
    <SyncState {...props} />
  </>;
}

/** The phone's own small print for why (`SyncScreen.tsx`'s `lostReason`). */
function lostReason(reason: string): string {
  switch (reason) {
    case 'unreachable': return t('mobile_sync_lost_unreachable');
    case 'exhausted': return t('mobile_sync_lost_exhausted');
    case 'orphaned': return t('mobile_sync_lost_orphaned');
    default: return t('mobile_sync_lost_refused');
  }
}

/**
 * The recovery screen itself — parked, review, offline, syncing — with no
 * opinion on how it is framed. `SyncReview` wraps it full-page for the
 * pre-profile fallback (`App.tsx`); `chrome/SyncStatus.tsx`'s compact chip
 * opens this SAME markup behind a disclosure once a profile has a Shell to
 * sit in, rather than a second implementation of it.
 */
export function SyncState({ state, onRefresh, onSignIn, onSignOut, bare = false, db, today }: Omit<SyncReviewProps, 'lostFiles'>) {
  const Landmark = bare ? 'div' : 'main';

  // All is well: nothing to review, nothing to say.
  if (state.kind === 'idle') return null;

  if (state.kind === 'parked') {
    return (
      <Landmark aria-live="polite">
        <h1>{t('desktop_sync_needs_sign_in')}</h1>
        <p>{t('desktop_sync_locked_body')}</p>
        {onSignIn && (
          <button type="button" onClick={() => void onSignIn()}>
            {t('desktop_sign_in_browser')}
          </button>
        )}
        {onSignOut && (
          <button type="button" onClick={() => void onSignOut()}>
            {t('desktop_sign_out')}
          </button>
        )}
      </Landmark>
    );
  }

  if (state.kind === 'review') {
    return (
      <Landmark aria-live="polite">
        <h1>{t('desktop_sync_review_heading')}</h1>
        {state.commands.length === 0 ? (
          <p>{t('desktop_sync_needs_attention')}</p>
        ) : (
          <>
            <p>{t('desktop_sync_changes_need_review')}</p>
            {db && today ? <ReviewItems db={db} today={today} commands={state.commands} onRefresh={onRefresh} /> : (
              <ul>
                {state.commands.map((command) => (
                  <li key={command.id}>{t('mobile_sync_lost_generic')} — {lostReason(command.reason)}</li>
                ))}
              </ul>
            )}
          </>
        )}
        <button type="button" onClick={() => void onRefresh()}>{t('desktop_sync_now')}</button>
      </Landmark>
    );
  }

  if (state.kind === 'offline') {
    return (
      <Landmark aria-live="polite">
        <h1>{t('desktop_sync_working_offline')}</h1>
        <p>{t('desktop_sync_offline_body', { app: 'PiJu' })}</p>
        {state.retryInMs === null && <button type="button" onClick={() => void onRefresh()}>{t('desktop_sync_try_sync')}</button>}
      </Landmark>
    );
  }

  // state.kind === 'syncing': every other kind is handled above.
  return <Landmark aria-live="polite"><h1>{t('desktop_sync_heading')}</h1><p>{t('desktop_sync_updating_body')}</p></Landmark>;
}

/**
 * Each buried change as the phone's Sync page and Inbox say it
 * (`SyncScreen.tsx`, `InboxScreen.tsx`): what did not save, why, and the two
 * answers — `changeItBack` for a conflict, `leaveIt` for everything. A refusal
 * the server explained (`rule_violation`: "The sidebar holds 12 spaces…")
 * shows that sentence, as `core/view/sync.ts`'s own `lostMessage` does; it is
 * the only thing that tells the reader what to do differently.
 */
function ReviewItems({ db, today, commands, onRefresh }: { db: Db; today: string; commands: readonly { id: number }[]; onRefresh(): void | Promise<void> }) {
  const [view, setView] = useState<{ news: NewsItem[]; lost: LostItem[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    syncScreen(db, today).then(({ news, lost }) => { if (live) setView({ news, lost }); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [db, today, commands]);

  async function answer(work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
      setFailed(false);
    } catch {
      setFailed(true);
    }
    await onRefresh();
  }

  if (view === null) return null;
  const ids = [...new Set([...view.news, ...view.lost].map(one => one.id))];

  return <>
    {failed && <p role="alert">{t('desktop_change_save_failed')}</p>}
    <ul className="desktop-sync-items">
      {view.news.map(one => (
        <li key={`${one.id}:${one.field}`}>
          <strong>{one.taskTitle ? t('mobile_sync_lost_named', { title: one.taskTitle }) : t('mobile_sync_lost_generic')}</strong>
          <span>{one.body}</span>
          <span className="desktop-sync-answers">
            {!one.confirm && <button type="button" onClick={() => void answer(() => changeItBack(db, one.id))}>{t('desktop_sync_change_back')}</button>}
            <button type="button" onClick={() => void answer(() => leaveIt(db, one.id))}>{t('desktop_sync_leave_it')}</button>
          </span>
        </li>
      ))}
      {groupLost(view.lost).map(([one, ...more]) => (
        <li key={one.id}>
          <strong>
            {one.taskTitle
              ? t(one.type === 'space.pin' ? 'mobile_sync_pin_lost' : 'mobile_sync_lost_named', { title: one.taskTitle })
              : t(one.type === 'profile.preferences' ? 'desktop_sync_lost_preferences' : 'mobile_sync_lost_generic')}
            {more.length > 0 && <span className="desktop-sync-times"> ×{more.length + 1}</span>}
          </strong>
          <span>{one.serverMessage ?? lostReason(one.reason)}</span>
          <span className="desktop-sync-answers">
            <button type="button" onClick={() => void answer(async () => { for (const each of [one, ...more]) await leaveIt(db, each.id); })}>{t('desktop_sync_leave_it')}</button>
          </span>
        </li>
      ))}
    </ul>
    {ids.length > 1 && (
      <button type="button" className="desktop-sync-leave-all" onClick={() => void answer(async () => { for (const id of ids) await leaveIt(db, id); })}>
        {t('mobile_sync_leave_all')}
      </button>
    )}
  </>;
}
