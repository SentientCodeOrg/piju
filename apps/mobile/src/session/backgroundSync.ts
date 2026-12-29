/**
 * The background task's own body: pull for the paired account, then refresh
 * the home-screen widgets the same way a foreground sync does
 * (`useTodayWidget.ts` runs `refreshWidget` on every `app.revision`) — because
 * a headless launch mounts no `AppProvider` to bump `revision` in.
 *
 * ⚠️ EVERYTHING NATIVE IS HANDED IN, NOT IMPORTED. `backgroundTask.ts` is the
 * only caller and the only file naming `expo-task-manager`,
 * `expo-background-task` or `../ui/platform` — each throws at import time
 * off-device, which is what keeps THIS file plain-Node testable, exactly like
 * `runtime.ts` beside it. `ui/state.tsx` imports it too, but only for
 * {@link withSyncLock}/{@link syncRunning}/{@link syncSettled} below, which
 * name nothing native either.
 *
 * ⚠️ ONE LOCK, SHARED, BECAUSE THE FOREGROUND'S OWN GUARD CANNOT SEE THIS
 * FILE. `ui/state.tsx`'s `syncNow` used to guard only on its own `useRef` —
 * invisible to a background launch, which mounts no `AppProvider` to hold
 * one. `db.tx()`'s promise-chain queue (`store/db.ts`) still serialises the
 * two pulls' transactions so neither corrupts the store, but queuing is not
 * the same as ordering: a background pull that lands AFTER `unpair()` has
 * wiped the account would cheerfully write the erased account's rows and
 * cursor back, and redraw the widget with them. `withSyncLock` is the one
 * gate both sides take, and the same reason `unpair()` awaits
 * {@link syncSettled} before wiping — see `ui/state.tsx`.
 */
import type { Db } from '@piju/core/store/db';
import { sync } from '@piju/core/sync/sync';
import type { Transport } from '@piju/core/wire/types';
import type { RandomBytes } from '@piju/core/wire/batch';
import { deviceClock } from '@piju/core/when/clock';

import type { Pairing } from './secure';
import { refreshWidget, widgetOwner, type WidgetHost } from '../ui/widget/today';

let active: Promise<unknown> | null = null;

/** True while a sync — foreground or background — is running. */
export function syncRunning(): boolean {
  return active !== null;
}

/** Waits for whichever sync is currently running to finish; a no-op if none is. */
export async function syncSettled(): Promise<void> {
  if (active) await active.catch(() => {});
}

/**
 * Runs `work` under the shared lock, so the other side sees it via
 * {@link syncRunning} and sign-out can wait for it via {@link syncSettled}.
 * Callers decide for themselves whether to skip rather than call this when
 * one is already running — see `runBackgroundSync` below and `syncNow`.
 */
export async function withSyncLock<T>(work: () => Promise<T>): Promise<T> {
  const run = work();

  active = run;

  try {
    return await run;
  } finally {
    // ⚠️ IDENTITY, NOT A COUNTER — a run finishing must clear only ITS OWN
    // slot. Without this a slower first run finishing after a second one
    // started would clear the second run's still-active lock out from under
    // it, and `syncSettled` would return before that second run actually had.
    if (active === run) active = null;
  }
}

/** For tests: forget any lock held. */
export function resetSyncLock(): void {
  active = null;
}

/**
 * Unpaired is a no-op success. A thrown pull is caught HERE, not by the
 * caller, so `backgroundTask.ts`'s `defineTask` — which cannot be exercised
 * under vitest, see above — stays a one-line map onto `BackgroundTaskResult`.
 *
 * ⚠️ `transport` IS TAKEN, NOT BUILT, so a test can hand this a transport that
 * throws without a real `httpTransport()` needing a network to fail against.
 *
 * ⚠️ SKIPS RATHER THAN QUEUES WHEN A SYNC IS ALREADY RUNNING. The system
 * decides when to run this again; there is no reader waiting on THIS run the
 * way `syncAfter` waits on a foreground one, so there is nothing to gain by
 * blocking here for however long the other one takes.
 *
 * ⚠️ `reminders`, HANDED IN LIKE `host`: the local-reminder report goes out
 * BEFORE the pull drains the outbox (a reminder that rang offline is known to
 * the server before the write that arms it arrives) — every run, `always`, so
 * a report a force-stop or an exact-alarm revoke made untrue is corrected at
 * the next run — then the plan follows the pull, and a second report goes if
 * it moved the set. `ui/reminder-notify.ts`, dev-docs/2026-09-25-phone-local-reminders.md.
 */
export async function runBackgroundSync(
  pairing: Pairing | null, transport: Transport, db: Db, host: WidgetHost | null, random: RandomBytes,
  reminders: { report(always: boolean): Promise<unknown>; plan(): Promise<unknown> } | null = null,
): Promise<boolean> {
  if (!pairing) return true;

  if (syncRunning()) return true;

  try {
    await withSyncLock(async () => {
      await reminders?.report(true);

      return sync(db, transport, { random, noteFiles: true, noteTemplates: true });
    });
    await reminders?.plan();
    await reminders?.report(false);

    if (host) {
      await refreshWidget(host, db, { owner: widgetOwner(pairing), today: deviceClock().today(), locale: pairing.locale ?? 'en' });
    }

    return true;
  } catch {
    return false;
  }
}
