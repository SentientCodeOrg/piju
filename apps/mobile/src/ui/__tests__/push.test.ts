/**
 * `push.ts`'s M2 additions: `taskFrom`'s `event`, the Focus-only permission
 * ask (D18), and the foreground handler hiding a focus banner only while the
 * Focus screen is mounted (D17).
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const permissions = vi.hoisted(() => ({
  held: { granted: false, canAskAgain: true } as { granted: boolean; canAskAgain: boolean },
  requested: 0,
  handler: null as ((notification: { request: { identifier: string; content: { data: unknown } } }) => Promise<unknown>) | null,
  lastResponse: null as { notification: { request: { content: { data: unknown } } } } | null,
  cleared: 0,
  listeners: [] as ((response: { notification: { request: { content: { data: unknown } } } }) => void)[],
}));

// `push.ts` imports the two banner ids from `./focus-notify`, which reads
// `Platform` from `react-native` — the real module does not parse in this
// test's environment (Flow syntax), so it is stubbed here too.
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-device', () => ({ isDevice: false }));
// Real `expo-application` drags in `expo`, which needs the RN `__DEV__`
// global this test environment does not provide — see push-apns-env.test.ts
// for the file that actually exercises it.
vi.mock('expo-application', () => ({
  getIosPushNotificationServiceEnvironmentAsync: vi.fn(async () => null),
  getIosApplicationReleaseTypeAsync: vi.fn(async () => 0),
  ApplicationReleaseType: { UNKNOWN: 0, SIMULATOR: 1, ENTERPRISE: 2, DEVELOPMENT: 3, AD_HOC: 4, APP_STORE: 5 },
}));
vi.mock('expo-notifications', () => ({
  getPermissionsAsync: vi.fn(async () => permissions.held),
  requestPermissionsAsync: vi.fn(async () => {
    permissions.requested += 1;

    return permissions.held;
  }),
  getDevicePushTokenAsync: vi.fn(async () => ({ type: 'ios', data: 'token' })),
  setNotificationHandler: vi.fn((config: { handleNotification: typeof permissions.handler }) => {
    permissions.handler = config.handleNotification;
  }),
  getLastNotificationResponseAsync: vi.fn(async () => permissions.lastResponse),
  clearLastNotificationResponse: vi.fn(() => { permissions.cleared += 1; }),
  addNotificationResponseReceivedListener: vi.fn((listener: (typeof permissions.listeners)[number]) => {
    permissions.listeners.push(listener);

    return { remove: vi.fn() };
  }),
  setNotificationChannelAsync: vi.fn(async () => null),
  scheduleNotificationAsync: vi.fn(async () => 'id'),
  cancelScheduledNotificationAsync: vi.fn(async () => {}),
  dismissNotificationAsync: vi.fn(async () => {}),
  AndroidImportance: { HIGH: 6 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

import {
  drawNotificationsInForeground, ensureFocusPermission, onNotificationTap, setFocusScreenMounted, taskFrom,
} from '../push';
import { FOCUS_BREAK_ID, FOCUS_RUN_ID } from '../focus-notify';

beforeEach(() => {
  permissions.held = { granted: false, canAskAgain: true };
  permissions.requested = 0;
  permissions.handler = null;
  permissions.lastResponse = null;
  permissions.cleared = 0;
  permissions.listeners = [];
});

afterEach(() => {
  setFocusScreenMounted(false);
});

it('taskFrom carries the event alongside the ids', () => {
  expect(taskFrom({ task_id: 41, event: 'focus' })).toEqual({ taskId: 41, spaceId: null, event: 'focus' });
  expect(taskFrom({ task_id: 41 })).toEqual({ taskId: 41, spaceId: null, event: null });
});

it('taskFrom names an offline-created task by its client_token when it has no id yet', () => {
  expect(taskFrom({ event: 'reminder', client_token: 'abc' })).toEqual({ taskId: 0, spaceId: null, event: 'reminder', clientToken: 'abc' });
  expect(taskFrom({ event: 'reminder' })).toBeNull();
});

it('ensureFocusPermission asks once, and again is a plain read', async () => {
  expect(await ensureFocusPermission()).toBe(false);
  expect(permissions.requested).toBe(1);

  // Answered now (still refused): a second call must not show the dialog again.
  permissions.held = { granted: false, canAskAgain: false };
  expect(await ensureFocusPermission()).toBe(false);
  expect(permissions.requested).toBe(1);
});

it('ensureFocusPermission never throws', async () => {
  vi.mocked((await import('expo-notifications')).getPermissionsAsync).mockRejectedValueOnce(new Error('boom'));

  expect(await ensureFocusPermission()).toBe(false);
});

it('drawNotificationsInForeground hides the two timed banners, by id, only while the Focus screen is mounted', async () => {
  drawNotificationsInForeground();

  const runBanner = { request: { identifier: FOCUS_RUN_ID, content: { data: { event: 'focus', task_id: 1 } } } };
  const breakBanner = { request: { identifier: FOCUS_BREAK_ID, content: { data: { event: 'focus', task_id: 1 } } } };
  const otherNotice = { request: { identifier: 'task.assigned.9', content: { data: { event: 'task.assigned', task_id: 1 } } } };

  expect(await permissions.handler!(runBanner)).toMatchObject({ shouldShowBanner: true });

  setFocusScreenMounted(true);
  expect(await permissions.handler!(runBanner)).toMatchObject({ shouldShowBanner: false, shouldShowList: false });
  expect(await permissions.handler!(breakBanner)).toMatchObject({ shouldShowBanner: false, shouldShowList: false });
  // Only the two timed banners are hidden — everything else still shows.
  expect(await permissions.handler!(otherNotice)).toMatchObject({ shouldShowBanner: true });

  setFocusScreenMounted(false);
  expect(await permissions.handler!(runBanner)).toMatchObject({ shouldShowBanner: true });
});

it('drawNotificationsInForeground never hides the sticky notification, by event or by mount (regression: it is posted with trigger null and would be dropped, not queued, if suppressed)', async () => {
  drawNotificationsInForeground();

  const sticky = { request: { identifier: 'piju.focus.sticky', content: { data: { event: 'focus', task_id: 1 } } } };

  setFocusScreenMounted(true);
  expect(await permissions.handler!(sticky)).toMatchObject({ shouldShowBanner: true, shouldShowList: true });
});

it('onNotificationTap clears the cached cold-start response once handled, so a later resubscribe cannot replay it', async () => {
  permissions.lastResponse = { notification: { request: { content: { data: { task_id: 41, event: 'focus' } } } } };

  const opened: unknown[] = [];
  const stop = onNotificationTap((task) => opened.push(task));

  await vi.waitFor(() => expect(opened).toHaveLength(1));
  expect(permissions.cleared).toBe(1);

  stop();
});
