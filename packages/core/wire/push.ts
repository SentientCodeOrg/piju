/**
 * Telling the server where to reach this handset.
 *
 * ⚠️ THE TOKEN IS THE DEVICE'S ADDRESS AND NOT A CREDENTIAL OF OURS. APNs and
 * FCM both issue it to the app, it changes without warning — a reinstall, an
 * OS restore, a token refresh the platform decides on — and it identifies the
 * DEVICE rather than the person. Registering is therefore something the app
 * does on every launch rather than once at pairing: the row is upserted on
 * `(platform, device_token)`, so a phone registering twice updates one row.
 *
 * ⚠️ AND THE SANCTUM TOKEN IT IS FILED UNDER IS NEVER SENT. The server reads it
 * off the request's own credential — `push_devices.token_id` cascades, which is
 * what makes revoking a pairing kill its push channel, and that guarantee is
 * worth nothing if a client can nominate which token it is registering under.
 *
 * ⚠️ GATED ON `READ`, NOT `WRITE`. A push carries a task's title to a lock
 * screen, which is strictly less than the sync feed already hands the same
 * token — so a phone paired read-only can still be reminded of what it can
 * already read.
 */

import { type PushDeviceRow, type Transport } from './types';

export class PushRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PushRegistrationError';
  }
}

/** `PushDevices::PLATFORMS`. */
export const APNS = 'apns';
export const FCM = 'fcm';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Register, or refresh, this device's push address.
 *
 * ⚠️ IT NAMES NO WORKSPACE. A handset belongs to an account rather than to one
 * membership, exactly as `GET /api/v1/workspaces` does — and sending a stale
 * `X-Tenant-Id` here would make the one call that has nothing to do with a
 * workspace fail for a reader who has left one.
 *
 * ⚠️ `apnsEnv` NAMES THE GATEWAY THIS TOKEN IS VALID ON, NOT PREFERENCE. An
 * `apns` token minted under a Debug/dev-client build only answers on Apple's
 * sandbox gateway; one from a Release build only answers on production —
 * sending to the wrong one is `BadDeviceToken`. Omitted for FCM, and omitted
 * whenever the caller could not read a build-time answer, so the server falls
 * back to `config('push.apns.sandbox')` exactly as it did before this field
 * existed.
 */
export async function registerPushDevice(
  transport: Transport,
  platform: string,
  deviceToken: string,
  apnsEnv?: 'sandbox' | 'production',
  localReminders?: string[]
): Promise<PushDeviceRow> {
  const response = await transport({
    method: 'POST',
    path: '/api/v1/devices/push',
    headers: { Accept: 'application/json' },
    body: {
      platform,
      device_token: deviceToken,
      ...(apnsEnv ? { apns_env: apnsEnv } : {}),
      // The reminder tags this phone rings itself; the server skips its push
      // for them. Omitted = a report of nothing held (the column is nulled).
      ...(localReminders ? { local_reminders: localReminders } : {}),
    },
  });

  if (response.status === 401) {
    throw new PushRegistrationError('This phone is no longer paired.');
  }

  if (response.status === 403) {
    throw new PushRegistrationError('This token may not register for notifications.');
  }

  if (response.status !== 200 && response.status !== 201) {
    throw new PushRegistrationError(`The push registry answered ${response.status}.`);
  }

  const row = isRecord(response.body) ? response.body.device : null;

  if (!isRecord(row) || typeof row.id !== 'number') {
    throw new PushRegistrationError('The push registry answered without a device.');
  }

  return row as unknown as PushDeviceRow;
}

/** Every handset this credential has registered. */
export async function pushDevices(transport: Transport): Promise<PushDeviceRow[]> {
  const response = await transport({
    method: 'GET',
    path: '/api/v1/devices/push',
    headers: { Accept: 'application/json' },
  });

  if (response.status !== 200) {
    throw new PushRegistrationError(`The push registry answered ${response.status}.`);
  }

  const body = response.body;

  if (!isRecord(body) || !Array.isArray(body.devices)) {
    throw new PushRegistrationError('The push registry answers with a `devices` array; this one did not.');
  }

  return body.devices as PushDeviceRow[];
}
