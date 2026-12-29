/**
 * Registering this handset for notifications, and acting on a tap.
 *
 * ⚠️ THE NATIVE TOKEN, NOT THE EXPO ONE. `getExpoPushTokenAsync()` returns an
 * address only Expo's own relay can deliver to; this product talks to APNs and
 * FCM directly — see `App\Support\Push` — so what the server needs is the
 * platform's own registration token, which is `getDevicePushTokenAsync()`.
 * Registering the wrong one succeeds, stores a valid-looking string, and
 * delivers nothing for ever.
 *
 * ⚠️ AND IT RE-REGISTERS ON EVERY LAUNCH RATHER THAN ONCE AT PAIRING. Both
 * platforms reissue a token without warning — a reinstall, an OS restore, a
 * refresh the system decides on — and the row is upserted on
 * `(platform, device_token)`, so registering twice updates one row. A phone
 * that registered once and never again is a phone that silently stops ringing.
 *
 * ⚠️ PERMISSION IS ASKED FOR ONCE AND REFUSAL IS FINAL, WHICH IS WHY IT IS NOT
 * ASKED AT LAUNCH. iOS shows the system dialog exactly once per install; a
 * reader who sees it on a cold first screen, before they know what the app is,
 * says no on behalf of everybody who would have said yes. This runs after
 * pairing, when there is something to be notified about.
 *
 * ⚠️ A SIMULATOR CANNOT HAVE ONE AT ALL. `getDevicePushTokenAsync()` throws
 * there, and every development run would otherwise report an error about a
 * platform limitation. That is why the whole thing is wrapped and quiet.
 */

import * as Application from 'expo-application';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { APNS, FCM, registerPushDevice } from '@piju/core/wire/push';
import type { Transport } from '@piju/core/wire/types';
import { isDevBuild } from './dev-build';
import { FOCUS_BREAK_ID as FOCUS_BREAK_NOTIFICATION_ID, FOCUS_RUN_ID as FOCUS_RUN_NOTIFICATION_ID } from './focus-notify';

/** What a notification's payload carries — `SendTaskPushNotification`'s own map. */
export interface PushPayload {
  event?: string;
  task_id?: number | null;
  space_id?: number | null;
  path?: string | null;
}

/**
 * Ask only when it has never been answered (shared by {@link enablePush} and
 * Focus's own {@link ensureFocusPermission}, D18). iOS shows the dialog once
 * per install; calling `request` again for somebody who said no returns the
 * same denial without showing anything, and calling it for somebody who said
 * yes is a round trip for an answer already held.
 */
async function askedOrGranted(): Promise<Notifications.NotificationPermissionsStatus> {
  const held = await Notifications.getPermissionsAsync();

  return held.granted
    ? held
    : held.canAskAgain
      ? await Notifications.requestPermissionsAsync()
      : held;
}

/**
 * Which APNs gateway this binary's token is valid on.
 *
 * ⚠️ READ FROM THE EMBEDDED PROVISIONING PROFILE, NOT FROM `__DEV__`. A dev
 * client can load a release (minified) JS bundle for a perf test while
 * remaining a Debug-configuration native build — still signed for the
 * sandbox gateway. `__DEV__` reflects the JS BUNDLE and would call that
 * `production`; `getIosPushNotificationServiceEnvironmentAsync()` reads the
 * `aps-environment` the embedded `embedded.mobileprovision` actually carries
 * for THIS binary, which is the only honest signal.
 *
 * ⚠️ AND THAT FILE DOES NOT EXIST FOR AN APP STORE OR TESTFLIGHT INSTALL —
 * Apple does not embed a provisioning profile in either, so
 * `getIosPushNotificationServiceEnvironmentAsync()` answers `null` for
 * exactly the builds this field matters most for. The distribution export
 * step (`xcodebuild -exportArchive`) sets `aps-environment: production`
 * itself at that point, independently of anything compiled into the app —
 * see `apps/mobile/scripts/release-ios.sh`'s `ExportOptions.plist` — so there
 * is nothing in the binary to read it back from. `getIosApplicationReleaseTypeAsync()`
 * is the fallback that CAN tell an App Store install apart from the rest
 * (`ApplicationReleaseType.APP_STORE`); an ad hoc, enterprise, or unknown
 * release type gets no answer here either — this function only ever
 * confirms `production`, never guesses it.
 *
 * @return `undefined` when there is no answer to give — Android, the
 *         simulator, a dev/ad hoc/enterprise build, or a profile with no
 *         push entitlement at all — so the server falls back to
 *         `config('push.apns.sandbox')`.
 */
async function iosApnsEnv(): Promise<'sandbox' | 'production' | undefined> {
  if (Platform.OS !== 'ios') {
    return undefined;
  }

  try {
    const env = await Application.getIosPushNotificationServiceEnvironmentAsync();

    if (env === 'development') {
      return 'sandbox';
    }

    if (env === 'production') {
      return 'production';
    }

    // No embedded provisioning profile to read `aps-environment` off —
    // an App Store or TestFlight install. Only APP_STORE is a confirmed
    // `production`; every other release type is left unanswered.
    const releaseType = await Application.getIosApplicationReleaseTypeAsync();

    return releaseType === Application.ApplicationReleaseType.APP_STORE ? 'production' : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Ask, register, and answer whether this handset can be reached.
 *
 * ⚠️ IT NEVER THROWS. Notifications are an enhancement to an app whose whole
 * argument is that it works with no network at all; a failure here must not
 * stop a sync, blank a screen or reach a reader as an error. What it does is
 * answer false, so a settings screen can say "not on".
 */
export async function enablePush(transport: Transport, localReminders?: string[]): Promise<boolean> {
  return register(transport, localReminders, askedOrGranted);
}

/**
 * Re-register only to report which reminders this phone rings itself
 * (`reminder-notify.ts`). Never asks for permission — this runs from a sync,
 * possibly in the background — and never throws.
 */
export function reportPush(transport: Transport, localReminders: string[] | undefined): Promise<boolean> {
  return register(transport, localReminders, () => Notifications.getPermissionsAsync());
}

async function register(
  transport: Transport,
  localReminders: string[] | undefined,
  permission: () => Promise<Notifications.NotificationPermissionsStatus>,
): Promise<boolean> {
  try {
    // ⚠️ A SIMULATOR IS NOT A DEVICE, and asking it for a token throws. Checked
    // rather than caught, so the ordinary development run is silent.
    if (!Device.isDevice) {
      return false;
    }

    const allowed = await permission();

    if (!allowed.granted) {
      return false;
    }

    // PiJu Dev shares config/push.php's one APNs topic with the release app;
    // its token belongs to neither gateway the server recognises and gets
    // rejected as DeviceTokenNotForTopic, logged and retried forever. Skip
    // the server round trip; permission is still granted, so report true.
    if (isDevBuild()) {
      return true;
    }

    const token = await Notifications.getDevicePushTokenAsync();

    // ⚠️ THE PLATFORM COMES FROM THE TOKEN'S OWN TYPE, NOT FROM `Platform.OS`.
    // They agree today and would not on a build that shipped Firebase on iOS —
    // and the server validates this against `PushDevices::PLATFORMS`, so a
    // mismatch is a registration that succeeds and never delivers.
    const platform = token.type === 'ios' ? APNS : FCM;

    await registerPushDevice(transport, platform, String(token.data), platform === APNS ? await iosApnsEnv() : undefined, localReminders);

    return true;
  } catch {
    // Quiet on purpose — see the docblock. A phone with no notifications is a
    // phone that still works.
    return false;
  }
}

/**
 * Ask for notification permission if it has never been asked — Focus's own
 * moment for it, the first Start press rather than app launch (D18). A
 * refusal is final and the run still starts; this never throws.
 */
export async function ensureFocusPermission(): Promise<boolean> {
  try {
    return (await askedOrGranted()).granted;
  } catch {
    return false;
  }
}

/**
 * Whether the Focus screen is on screen right now — set by `FocusScreen` on
 * mount and cleared on unmount, and read only by {@link drawNotificationsInForeground}.
 */
let focusScreenMounted = false;

export function setFocusScreenMounted(mounted: boolean): void {
  focusScreenMounted = mounted;
}

/**
 * How a notification is drawn while the app is in front.
 *
 * ⚠️ SHOWN, NOT SWALLOWED, AND THAT IS A CHOICE. The default is to suppress a
 * notification whose app is already open, which is right for a chat and wrong
 * here: this product's pushes are reminders about a TIME, and somebody reading
 * one list is exactly the person who needs telling about another.
 *
 * ⚠️ EXCEPT THE TWO TIMED FOCUS BANNERS ON THE FOCUS SCREEN ITSELF (D17). The
 * countdown is already on screen; a banner about the same run on top of it is
 * noise, not news. Matched by IDENTIFIER, never by the `event: 'focus'` data:
 * Android's sticky notification carries that same payload and is posted with
 * `trigger: null`, which routes it through this same handler — hiding it by
 * event would suppress `shouldShowBanner`/`shouldShowList` for a notification
 * with no other way to appear (`ExpoPresentationDelegate.kt`'s Android
 * behaviour for a suppressed immediate notification is to drop it, not queue
 * it), so the sticky would simply never show while the screen is open.
 * Anywhere else in the app, and for the sticky always, it is shown as before.
 */
export function drawNotificationsInForeground(): void {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const id = notification.request.identifier;
      const hide = focusScreenMounted && (id === FOCUS_RUN_NOTIFICATION_ID || id === FOCUS_BREAK_NOTIFICATION_ID);

      return {
        shouldShowBanner: !hide,
        shouldShowList: !hide,
        shouldPlaySound: false,
        shouldSetBadge: false,
      };
    },
  });
}

/**
 * What a tapped notification was about.
 *
 * ⚠️ IDS ONLY, WHICH IS WHAT THE JOB SENDS AND ALL IT SHOULD. The payload is
 * stored by the OS and readable by anything that can read the app's
 * notification record; the title and body are already as much as belongs on a
 * lock screen, and the app reads the rest out of its own store once opened.
 *
 * ⚠️ AND IT IS PARSED RATHER THAN CAST. FCM stringifies every `data` value —
 * its API refuses anything else — so a `task_id` arrives as `"41"` on Android
 * and as `41` on iOS, and a client that trusted the type would navigate
 * correctly on one platform.
 */
export interface TappedTask {
  /** 0 when only {@link clientToken} names it — a reminder on a task created offline. */
  taskId: number;
  spaceId: number | null;
  event: string | null;
  /** A local reminder's task, resolved to its current id by the caller. */
  clientToken?: string;
}

export function taskFrom(payload: unknown): TappedTask | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }

  const held = payload as Record<string, unknown>;
  // APNs nests this product's own map under `piju`; FCM delivers `data` flat.
  const data = (typeof held.piju === 'object' && held.piju !== null ? held.piju : held) as Record<string, unknown>;

  const taskId = Number(data.task_id);
  // A local reminder (`reminder-notify.ts`) on a task created offline has no
  // server id yet; its `client_token` still finds the row once adopted.
  const clientToken = typeof data.client_token === 'string' && data.client_token !== '' ? data.client_token : undefined;
  const known = Number.isFinite(taskId) && taskId > 0;

  if (!known && clientToken === undefined) {
    return null;
  }

  const spaceId = Number(data.space_id);

  return {
    taskId: known ? taskId : 0,
    spaceId: Number.isFinite(spaceId) && spaceId > 0 ? spaceId : null,
    event: typeof data.event === 'string' ? data.event : null,
    ...(clientToken ? { clientToken } : {}),
  };
}

/**
 * Run `onOpen` whenever a notification is tapped, and once for the one that
 * launched the app.
 *
 * ⚠️ THE COLD-START CASE IS SEPARATE AND IS THE ONE THAT GETS FORGOTTEN. A tap
 * that launches the app fires no listener — the app was not running to hear it
 * — so `getLastNotificationResponseAsync()` is the only way to learn that the
 * reader arrived by tapping a reminder rather than by opening the icon.
 *
 * ⚠️ AND IT IS CLEARED ONCE HANDLED. iOS keeps answering
 * `getLastNotificationResponseAsync()` with the SAME response for the whole
 * process lifetime, not only for the first caller — so a second subscribe
 * (a remount this file knows nothing about) would replay the tap that
 * launched the app hours ago as if it had just happened. Cleared whether or
 * not it parsed to a task, and whether or not this instance is still alive.
 *
 * @return A function that stops listening.
 */
export function onNotificationTap(open: (task: TappedTask) => void): () => void {
  let alive = true;

  void Notifications.getLastNotificationResponseAsync().then((response) => {
    const task = response ? taskFrom(response.notification.request.content.data) : null;

    if (alive && task) {
      open(task);
    }

    if (response) {
      try {
        Notifications.clearLastNotificationResponse();
      } catch {
        // Never throws out of this file — see its docblock.
      }
    }
  });

  const listener = Notifications.addNotificationResponseReceivedListener((response) => {
    const task = taskFrom(response.notification.request.content.data);

    if (task) {
      open(task);
    }
  });

  return () => {
    alive = false;
    listener.remove();
  };
}
