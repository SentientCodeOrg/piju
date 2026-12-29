/**
 * `enablePush()` telling the server which APNs gateway this binary's token is
 * valid on — store submission checklist, "Notifications" §`aps-environment`.
 * There is no native plugin behind this any more (see
 * `with-apns-environment.js`'s removal): the ONE compiled entitlements file
 * stays `development` for every configuration, and the distribution export
 * step sets `production` itself at archive time — this file's whole job is
 * reading that back honestly, including for an App Store/TestFlight install
 * that has no embedded provisioning profile to read at all.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const registered = vi.hoisted(() => ({ calls: [] as unknown[][] }));

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-device', () => ({ isDevice: true }));
vi.mock('expo-notifications', () => ({
  getPermissionsAsync: vi.fn(async () => ({ granted: true, canAskAgain: true })),
  requestPermissionsAsync: vi.fn(async () => ({ granted: true, canAskAgain: true })),
  getDevicePushTokenAsync: vi.fn(async () => ({ type: 'ios', data: 'native-token' })),
}));
vi.mock('@piju/core/wire/push', () => ({
  APNS: 'apns',
  FCM: 'fcm',
  registerPushDevice: vi.fn(async (...args: unknown[]) => {
    registered.calls.push(args.slice(1, 4));

    return { id: 1, platform: 'apns', last_seen_at: null, created_at: null };
  }),
}));

const application = vi.hoisted(() => ({
  env: 'development' as 'development' | 'production' | null,
  releaseType: 5 as number, // ApplicationReleaseType.APP_STORE
  applicationId: 'app.piju.mobile' as string | null,
}));

vi.mock('expo-application', () => ({
  getIosPushNotificationServiceEnvironmentAsync: vi.fn(async () => application.env),
  getIosApplicationReleaseTypeAsync: vi.fn(async () => application.releaseType),
  get applicationId() { return application.applicationId; },
  // The real enum's own values — see node_modules/expo-application's
  // Application.types.d.ts. Only APP_STORE (5) is ever read.
  ApplicationReleaseType: { UNKNOWN: 0, SIMULATOR: 1, ENTERPRISE: 2, DEVELOPMENT: 3, AD_HOC: 4, APP_STORE: 5 },
}));

import { enablePush } from '../push';

beforeEach(() => {
  registered.calls = [];
  application.env = 'development';
  application.releaseType = 5;
  application.applicationId = 'app.piju.mobile';
});

it('sends apnsEnv "sandbox" for a Debug/dev-client build (aps-environment: development)', async () => {
  application.env = 'development';

  expect(await enablePush(async () => ({ status: 200, headers: {}, body: {} }))).toBe(true);

  expect(registered.calls).toEqual([['apns', 'native-token', 'sandbox']]);
});

it('sends apnsEnv "production" for a Release build carrying the entitlement (aps-environment: production)', async () => {
  application.env = 'production';

  await enablePush(async () => ({ status: 200, headers: {}, body: {} }));

  expect(registered.calls).toEqual([['apns', 'native-token', 'production']]);
});

/**
 * ⚠️ THE CASE THIS FALLBACK EXISTS FOR. Apple does not embed a provisioning
 * profile in an App Store or TestFlight install, so
 * `getIosPushNotificationServiceEnvironmentAsync()` answers `null` — the
 * distribution export set `production` at archive time, but nothing in the
 * running binary says so. `getIosApplicationReleaseTypeAsync()` is what
 * tells this release type apart from the rest.
 */
it('falls back to "production" for an App Store/TestFlight install (no embedded provisioning profile)', async () => {
  application.env = null;
  application.releaseType = 5; // APP_STORE

  await enablePush(async () => ({ status: 200, headers: {}, body: {} }));

  expect(registered.calls).toEqual([['apns', 'native-token', 'production']]);
});

it('sends no apnsEnv for an ad hoc/enterprise/unknown release with no entitlement to read', async () => {
  application.env = null;
  application.releaseType = 4; // AD_HOC — not a confirmed answer, so omitted

  await enablePush(async () => ({ status: 200, headers: {}, body: {} }));

  expect(registered.calls).toEqual([['apns', 'native-token', undefined]]);
});

/**
 * PiJu Dev shares config/push.php's one APNs topic with the release app;
 * the server rejects its token as DeviceTokenNotForTopic and retries forever.
 * See dev-build.ts's `isDevBuild`.
 */
it('never registers with the server for the "PiJu Dev" bundle id, but still reports granted', async () => {
  application.applicationId = 'app.piju.mobile.dev';

  await expect(enablePush(async () => ({ status: 200, headers: {}, body: {} }))).resolves.toBe(true);

  expect(registered.calls).toEqual([]);
});
