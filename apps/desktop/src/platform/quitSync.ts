/**
 * The quit-wait guard — the owner's own ask: ⌘Q must not lose a queued write
 * that never reached the server. Local writes are already safe once
 * `platform/quit.ts`'s flushers have run (SQLite); what this covers is the
 * core queue (`@piju/core/store/queue.ts`) — commands a `DesktopSyncCoordinator`
 * has not yet sent.
 *
 * ⚠️ REGISTERED PER SIGNED-IN PROFILE, `beforeQuit`'s own shape — see
 * `session/runtime.ts`'s `expose()`/`closeActive()`. Signed out, nothing is
 * registered, and `quit()` proceeds at once (requirement 2).
 *
 * ⚠️ A STUCK QUEUE IS NOT WAITED OUT. A sync attempt that settles into
 * `offline`/`parked`/`review` with the queue still non-empty is the same
 * answer as before the attempt — retrying it in a loop here would just be
 * this file re-implementing the coordinator's own backoff. The modal's words
 * change instead ("Some changes couldn't be sent…") and the wait continues
 * only because the coordinator may still drain it on its own retry timer,
 * up to the cap below; "Quit now" and the cap are what keep this from ever
 * being a true wait-forever.
 */

import { getCurrentWindow } from '@tauri-apps/api/window';
import { depth } from '@piju/core/store/queue';
import type { Db } from '@piju/core/store/db';
import type { Connectivity, DesktopSyncCoordinator } from '../sync/coordinator';
import { hideQuitSync, onQuitSyncNow, showQuitSync, stuckQuitSync } from '../chrome/quitSyncStore';
import { setQuitGuard } from './quit';

/** However long the coordinator's own retries get, this ends the wait and exits. */
export const QUIT_SYNC_CAP_MS = 20_000;

const STUCK: ReadonlySet<'offline' | 'parked' | 'review'> = new Set(['offline', 'parked', 'review']);

async function bringMainToFront(): Promise<void> {
  const main = getCurrentWindow();
  await main.show().catch(() => undefined);
  await main.unminimize().catch(() => undefined);
  await main.setFocus().catch(() => undefined);
}

async function waitForSync(db: Db, coordinator: Pick<DesktopSyncCoordinator, 'state' | 'subscribe' | 'refresh'>, isOnline: Connectivity): Promise<void> {
  const [left, online] = await Promise.all([
    depth(db).catch(() => 0),
    Promise.resolve(isOnline()).catch(() => false),
  ]);

  // Nothing queued, or nothing to send it over: quit at once, as today.
  if (left === 0 || !online) return;

  showQuitSync(left);
  void bringMainToFront();
  void coordinator.refresh();

  await new Promise<void>(resolve => {
    let settled = false;
    const cap = setTimeout(finish, QUIT_SYNC_CAP_MS);

    function finish(): void {
      if (settled) return;
      settled = true;
      clearTimeout(cap);
      unsubscribe();
      resolve();
    }

    function recheck(): void {
      void depth(db).then(remaining => {
        if (settled) return;
        if (remaining === 0) { finish(); return; }
        showQuitSync(remaining);
        if (STUCK.has(coordinator.state.kind as 'offline' | 'parked' | 'review')) stuckQuitSync();
      }).catch(() => undefined);
    }

    // A `syncing` state means the attempt is still in flight; every other
    // state (idle, offline, parked, review) is one that has settled and is
    // worth re-reading the queue's own depth against.
    const unsubscribe = coordinator.subscribe(state => { if (state.kind !== 'syncing') recheck(); });

    onQuitSyncNow(finish);
    recheck();
  });

  hideQuitSync();
}

/**
 * `session/runtime.ts`'s own hook: this profile's queue and sync, wired into
 * `quit()`. Answers the way to take it back, `beforeQuit`'s own contract.
 */
export function registerQuitSync(db: Db, coordinator: Pick<DesktopSyncCoordinator, 'state' | 'subscribe' | 'refresh'>, isOnline: Connectivity): () => void {
  return setQuitGuard(() => waitForSync(db, coordinator, isOnline));
}
