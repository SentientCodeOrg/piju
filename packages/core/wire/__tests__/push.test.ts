import { describe, expect, it } from 'vitest';
import { PushRegistrationError, pushDevices, registerPushDevice } from '../push';
import { TENANT_HEADER, type Transport, type WireRequest, type WireResponse } from '../types';
import { recorded } from './fixtures';

function answering(response: WireResponse) {
  const asked: WireRequest[] = [];

  const transport: Transport = async (request) => {
    asked.push(request);

    return response;
  };

  return { transport, asked };
}

describe('registering for notifications', () => {
  it('reads what the endpoint actually answered', async () => {
    const { transport } = answering(recorded.pushRegistered);

    expect((await registerPushDevice(transport, 'apns', 'handset')).platform).toBe('apns');
  });

  it('sends the platform and the device token, and nothing else', async () => {
    const { transport, asked } = answering(recorded.pushRegistered);

    await registerPushDevice(transport, 'apns', 'handset');

    expect(asked[0].body).toEqual({ platform: 'apns', device_token: 'handset' });
  });

  it('sends apnsEnv when the caller names one', async () => {
    const { transport, asked } = answering(recorded.pushRegistered);

    await registerPushDevice(transport, 'apns', 'handset', 'sandbox');

    expect(asked[0].body).toEqual({ platform: 'apns', device_token: 'handset', apns_env: 'sandbox' });
  });

  it('reports the local reminder tags, an empty list included', async () => {
    const { transport, asked } = answering(recorded.pushRegistered);

    await registerPushDevice(transport, 'fcm', 'handset', undefined, ['piju.r.i4.1790000000']);
    await registerPushDevice(transport, 'fcm', 'handset', undefined, []);

    expect(asked[0].body).toEqual({ platform: 'fcm', device_token: 'handset', local_reminders: ['piju.r.i4.1790000000'] });
    expect(asked[1].body).toEqual({ platform: 'fcm', device_token: 'handset', local_reminders: [] });
  });

  it('omits apns_env entirely when the caller names none', async () => {
    const { transport, asked } = answering(recorded.pushRegistered);

    await registerPushDevice(transport, 'apns', 'handset');

    expect(asked[0].body).not.toHaveProperty('apns_env');
  });

  /**
   * ⚠️ A HANDSET BELONGS TO AN ACCOUNT, NOT TO ONE MEMBERSHIP. Sending a stale
   * `X-Tenant-Id` would make the one call that has nothing to do with a
   * workspace fail for a reader who has left one.
   */
  it('names no workspace', async () => {
    const { transport, asked } = answering(recorded.pushRegistered);

    await registerPushDevice(transport, 'apns', 'handset');

    expect(asked[0].headers?.[TENANT_HEADER]).toBeUndefined();
  });

  it('reads a 401 as a phone to pair again', async () => {
    const { transport } = answering({ status: 401, headers: {}, body: {} });

    await expect(registerPushDevice(transport, 'apns', 'handset')).rejects.toThrow(/no longer paired/);
  });

  it('lists what this credential has registered', async () => {
    const { transport } = answering(recorded.pushList);

    expect(await pushDevices(transport)).toHaveLength(1);
  });

  it('refuses a list that is not one', async () => {
    const { transport } = answering({ status: 200, headers: {}, body: { success: true } });

    await expect(pushDevices(transport)).rejects.toBeInstanceOf(PushRegistrationError);
  });
});
