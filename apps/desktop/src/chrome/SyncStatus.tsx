import { useEffect, useRef, useState } from 'react';
import { t as PijuT } from '../../../../resources/js/lang/store.js';
import type { Db } from '@piju/core/store/db';
import type { DesktopSyncState } from '../sync/status';
import { SyncState } from '../screens/SyncReview';
import { formatSync } from '../screens/ReleasePanel';
import { useRegion } from '../region';

/** A sync that finishes inside this window never shows anything — only a stuck or first one does. */
const LONG_SYNC_MS = 2_000;

/** The popover's own id — one instance ever mounts, so a literal is enough for `aria-controls`. */
const PANEL_ID = 'desktop-sync-panel';

/** True once `active` has held for `delayMs` straight — a normal, fast sync never flips it. */
function useLongRunning(active: boolean, delayMs = LONG_SYNC_MS): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!active) {
      setLong(false);
      return;
    }
    const handle = setTimeout(() => setLong(true), delayMs);
    return () => clearTimeout(handle);
  }, [active, delayMs]);
  return long;
}

export interface SyncStatusChipProps {
  state: DesktopSyncState;
  onRefresh(): void | Promise<void>;
  onSignIn?(): void | Promise<void>;
  onSignOut?(): void | Promise<void>;
  /** No pull has landed yet this session — show the syncing indicator at once rather than waiting out the long-sync delay. */
  firstSync?: boolean;
  /** The last pull that landed, for the offline chip's tooltip. */
  lastSuccessfulSync?: string | null;
  /** Lets the review name each change and answer it (`SyncState`'s `db`/`today`). */
  db?: Db;
  today?: string;
}

function reviewLabel(state: Extract<DesktopSyncState, { kind: 'parked' | 'review' | 'syncing' }>): string {
  if (state.kind === 'parked') return PijuT('desktop_sync_signin_needed');
  if (state.kind === 'syncing') return PijuT('desktop_sync_syncing');
  return state.commands.length === 1 ? PijuT('desktop_sync_review_one')
    : state.commands.length > 0 ? PijuT('desktop_sync_review', { count: state.commands.length })
      : PijuT('desktop_sync_review_generic');
}

/**
 * The app bar's quiet stand-in for the old always-on sync band: idle draws
 * nothing, offline and "syncing for a while" draw a small chip, and a review
 * or a parked credential draws a chip that opens the SAME recovery screen
 * `SyncReview` has always shown (`SyncState`) behind a disclosure, rather
 * than a second implementation of it.
 */
export function SyncStatusChip({ state, onRefresh, onSignIn, onSignOut, firstSync = false, lastSuccessfulSync, db, today }: SyncStatusChipProps) {
  const region = useRegion();
  const [open, setOpen] = useState(false);
  const longSyncing = useLongRunning(state.kind === 'syncing');

  if (state.kind === 'idle') return null;

  // ⚠️ A SYNC STARTED FROM INSIDE THE OPEN PANEL KEEPS IT MOUNTED. Pressing
  // "Sync now" turns `state.kind` to `syncing`; without this branch the chip
  // below returns nothing for up to `LONG_SYNC_MS`, unmounting the panel (and
  // its focus) out from under the reader, who then finds it closed again once
  // the state settles. `SyncState`'s own `syncing` markup covers the wait.
  if (open && (state.kind === 'review' || state.kind === 'parked' || state.kind === 'syncing')) {
    return <ReviewDisclosure label={reviewLabel(state)} state={state} open onToggle={setOpen}
      onRefresh={onRefresh} onSignIn={onSignIn} onSignOut={onSignOut} db={db} today={today} />;
  }

  if (state.kind === 'syncing') {
    if (!firstSync && !longSyncing) return null;
    return <span className="desktop-sync-chip" role="status">{PijuT('desktop_sync_syncing')}</span>;
  }

  if (state.kind === 'offline') {
    // A live retry is already scheduled; nothing here needs a click.
    const lastSynced = lastSuccessfulSync === undefined ? PijuT('desktop_sync_offline') : `${PijuT('desktop_last_sync_label')}: ${formatSync(lastSuccessfulSync, region.clock)}`;
    if (state.retryInMs !== null) return <span className="desktop-sync-chip" role="status" title={lastSynced}>{PijuT('desktop_sync_offline_short')}</span>;
    return (
      <button type="button" className="desktop-sync-chip" title={lastSynced} onClick={() => void onRefresh()}>
        {PijuT('desktop_sync_offline_short')}
      </button>
    );
  }

  return <ReviewDisclosure label={reviewLabel(state)} state={state} open={false} onToggle={setOpen}
    onRefresh={onRefresh} onSignIn={onSignIn} onSignOut={onSignOut} db={db} today={today} />;
}

/**
 * A button that opens `SyncState`'s own review/parked/syncing markup in
 * place, closed by default. Not a native `<details>`: jsdom draws its
 * content regardless of `open`, which would make "closed until pressed"
 * untestable, and an explicit boolean is one line more here for a real
 * close-on-press-again too.
 */
function ReviewDisclosure({ label, state, open, onToggle, onRefresh, onSignIn, onSignOut, db, today }:
  { label: string; state: DesktopSyncState; open: boolean; onToggle(next: boolean): void } & Omit<SyncStatusChipProps, 'firstSync' | 'state' | 'lastSuccessfulSync'>) {
  const box = useRef<HTMLSpanElement>(null);

  // Escape and an outside click both close the popover — the same pair every
  // other overlay in this app answers (`views/DrawerFrame.tsx`, the web's own
  // `UserMenu.tsx`).
  useEffect(() => {
    if (!open) return undefined;

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;
      // ⚠️ THIS HANDLER ONLY EXISTS WHILE THE PANEL IS OPEN, so it is always
      // closing one here — `preventDefault()` stops an open task drawer
      // (`DrawerFrame.tsx`'s own Escape listener, which skips only
      // `defaultPrevented` events) from also closing on the same keypress.
      event.preventDefault();
      onToggle(false);
    }
    function onDocumentClick(event: MouseEvent): void {
      if (box.current?.contains(event.target as Node)) return;
      onToggle(false);
    }

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('click', onDocumentClick);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('click', onDocumentClick);
    };
  }, [open, onToggle]);

  return <span className="desktop-sync-review" ref={box}>
    <button type="button" className="desktop-sync-chip" aria-expanded={open} aria-controls={PANEL_ID}
      onClick={() => onToggle(!open)}>{label}</button>
    {open && <div className="desktop-sync-review-panel" id={PANEL_ID}>
      <SyncState state={state} onRefresh={onRefresh} onSignIn={onSignIn} onSignOut={onSignOut} bare db={db} today={today} />
    </div>}
  </span>;
}
