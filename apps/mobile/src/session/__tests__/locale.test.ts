import { describe, expect, it, vi } from 'vitest';
import { withProfileLocale, profileLocale } from '../locale';
import { forgetPairing, loadPairing, memoryStore, savePairing } from '../secure';

const request = { method: 'GET' as const, path: '/api/v1/profile', headers: {} };
const pairing = { baseUrl: 'https://web.piju.app', token: '7|abcdefghijklmnopqrstuvwxyz0123456789ABCD' };

describe('profile language offline', () => {
  it.each(['it', 'es', 'en'])('remembers %s through restart and forgets it with the account', async (locale) => {
    const store = memoryStore();
    await savePairing(store, pairing);
    const network = vi.fn(async () => ({ status: 200, headers: {}, body: { profile: { language: locale } } }));
    const transport = withProfileLocale(network, async (region) => { await savePairing(store, { ...pairing, locale: region.locale }); });
    await transport(request);
    expect(network).toHaveBeenCalledTimes(1);
    expect((await loadPairing(store))?.locale).toBe(locale);
    await forgetPairing(store);
    expect(await loadPairing(store)).toBeNull();
  });
  it('observes saved profile language without another request', async () => {
    const remember = vi.fn(async () => undefined);
    await withProfileLocale(async () => ({ status: 200, headers: {}, body: { profile: { language: 'it' } } }), remember)({ ...request, method: 'PATCH', body: { language: 'it' } });
    expect(remember).toHaveBeenCalledExactlyOnceWith({ locale: 'it', weekStart: 'monday', timeFormat: 'auto' });
  });
  it('does not replace a remembered language on a failed or old-server read', async () => {
    const remember = vi.fn(async () => undefined);
    for (const response of [{ status: 503, headers: {}, body: {} }, { status: 200, headers: {}, body: { profile: {} } }]) {
      await withProfileLocale(async () => response, remember)(request);
    }
    expect(remember).not.toHaveBeenCalled();
  });
  it('uses the product default only for an unset preference', () => {
    expect(profileLocale(null)).toBe('en');
    expect(profileLocale('xx')).toBe('xx');
  });
  it('carries week_start and time_format off the same PATCH answer', async () => {
    const remember = vi.fn(async () => undefined);
    await withProfileLocale(
      async () => ({ status: 200, headers: {}, body: { profile: { language: 'en', week_start: 'sunday', time_format: '12h' } } }),
      remember
    )({ ...request, method: 'PATCH', body: { week_start: 'sunday' } });
    expect(remember).toHaveBeenCalledExactlyOnceWith({ locale: 'en', weekStart: 'sunday', timeFormat: '12h' });
  });
  it('reads a rubbish week_start or time_format back as the defaults, never throwing', async () => {
    const remember = vi.fn(async () => undefined);
    await withProfileLocale(
      async () => ({ status: 200, headers: {}, body: { profile: { language: 'en', week_start: 'tuesday', time_format: 'nonsense' } } }),
      remember
    )(request);
    expect(remember).toHaveBeenCalledExactlyOnceWith({ locale: 'en', weekStart: 'monday', timeFormat: 'auto' });
  });
  it('does not fail a successful profile edit when local persistence fails', async () => {
    const response = { status: 200, headers: {}, body: { profile: { language: 'es' } } };
    await expect(withProfileLocale(async () => response, async () => { throw Error('storage'); })(request)).resolves.toBe(response);
  });
  it('does not let an older startup read overwrite a later language save', async () => {
    let finishRead!: (value: { status: number; headers: {}; body: { profile: { language: string } } }) => void;
    const remember = vi.fn(async () => undefined);
    const transport = withProfileLocale(async (req) => req.method === 'GET'
      ? new Promise((resolve) => { finishRead = resolve; })
      : { status: 200, headers: {}, body: { profile: { language: 'es' } } }, remember);
    const initial = transport(request);
    await transport({ ...request, method: 'PATCH', body: { language: 'es' } });
    finishRead({ status: 200, headers: {}, body: { profile: { language: 'it' } } });
    await initial;
    expect(remember).toHaveBeenCalledExactlyOnceWith({ locale: 'es', weekStart: 'monday', timeFormat: 'auto' });
  });

  it.each([true, false])('makes the save authoritative when its overlapping read resolves first: %s', async (readFirst) => {
    type Response = { status: number; headers: {}; body: { profile: { language: string } } };
    let finishRead!: (response: Response) => void;
    let finishWrite!: (response: Response) => void;
    const remember = vi.fn(async () => undefined);
    const transport = withProfileLocale(async (req) => new Promise<Response>((resolve) => {
      if (req.method === 'GET') finishRead = resolve;
      else finishWrite = resolve;
    }), remember);
    const write = transport({ ...request, method: 'PATCH', body: { language: 'es' } });
    const read = transport(request);
    const old = { status: 200, headers: {}, body: { profile: { language: 'it' } } };
    const saved = { status: 200, headers: {}, body: { profile: { language: 'es' } } };
    if (readFirst) { finishRead(old); await read; finishWrite(saved); await write; }
    else { finishWrite(saved); await write; finishRead(old); await read; }
    expect(remember).toHaveBeenCalledExactlyOnceWith({ locale: 'es', weekStart: 'monday', timeFormat: 'auto' });
  });

});
