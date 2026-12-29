/**
 * Wires {@link runBackgroundSync} to the OS through `expo-background-task`
 * (BGTaskScheduler's `.processing` kind on iOS, WorkManager on Android) —
 * system-decided timing, at least ~15 minutes apart, while the app is closed.
 *
 * ⚠️ `defineTask` MUST RUN AT MODULE LOAD, BEFORE ANY RENDER — this file is
 * imported for its side effect from `index.ts`, above `./App`. A headless
 * launch mounts no component, so a definition made inside one would never run
 * and the task would silently no-op forever.
 *
 * ⚠️ REGISTERED AFTER PAIRING AND ON EVERY LAUNCH ALREADY PAIRED, NEVER ONCE —
 * `ui/state.tsx` calls {@link registerBackgroundSync} from `held()` (every
 * sign-in door) and from the launch effect that loads a stored pairing, and
 * {@link unregisterBackgroundSync} from `unpair()`. Both are best-effort: a
 * phone that cannot schedule background work still works in the foreground.
 */
import * as TaskManager from 'expo-task-manager';
import { BackgroundTaskResult, registerTaskAsync, unregisterTaskAsync } from 'expo-background-task';

import { httpTransport } from '@piju/core/wire/transport';

import { loadPairing } from './secure';
import { runBackgroundSync } from './backgroundSync';
import { Platform } from 'react-native';

import { appClient, deviceRandomBytes, keychain, openStore } from '../ui/platform';
import { deviceWidgetHost } from '../ui/widget/host';
import { planReminders, reportReminders } from '../ui/reminder-notify';
import { reportPush } from '../ui/push';
import { scheduleLabels } from '@piju/ui/schedule-labels';

export const BACKGROUND_SYNC_TASK = 'piju-background-sync';

TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  // ⚠️ EVERYTHING HERE, NOT ONLY THE PULL — `loadPairing` (a locked keychain
  // read gone wrong), `openStore` and `deviceWidgetHost` can throw too, and
  // any of them escaping `defineTask` is an unhandled rejection the OS reads
  // as a crash rather than as `BackgroundTaskResult.Failed`.
  try {
    const pairing = await loadPairing(keychain());

    if (!pairing) return BackgroundTaskResult.Success;

    const [db, host] = await Promise.all([openStore(), deviceWidgetHost()]);
    const transport = httpTransport({ baseUrl: pairing.baseUrl, token: pairing.token, client: appClient() });
    const labels = scheduleLabels(pairing.locale ?? 'en');
    const ok = await runBackgroundSync(pairing, transport, db, host, deviceRandomBytes, {
      report: (always) => reportReminders(db, (tags) => reportPush(transport, tags), always),
      // ⚠️ FORCED ON ANDROID, EVERY RUN: a force-stop, an OEM swipe-kill or an
      // exact-alarm revoke clears AlarmManager but not expo's record of it.
      plan: () => planReminders(db, { title: labels.reminderTitle, channel: labels.reminderChannel }, { force: Platform.OS === 'android' }),
    });

    return ok ? BackgroundTaskResult.Success : BackgroundTaskResult.Failed;
  } catch {
    return BackgroundTaskResult.Failed;
  }
});

const warn = (error: unknown): void => {
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[backgroundSync]', error);
};

export async function registerBackgroundSync(): Promise<void> {
  await registerTaskAsync(BACKGROUND_SYNC_TASK, { minimumInterval: 15 }).catch(warn);
}

export async function unregisterBackgroundSync(): Promise<void> {
  await unregisterTaskAsync(BACKGROUND_SYNC_TASK).catch(warn);
}
