import { describe, expect, it } from 'vitest';
import { confirmationAware, createSignOutGate, EmailUnconfirmed, resendConfirmation, signOutDevice } from '../runtime';
import { parse } from '@piju/core/prose';
import { resolveMentions } from '../../ui/mentions';
const request = { method: 'GET' as const, path: '/api/v1/workspaces', headers: {} };

describe('account recovery', () => {
  it('identifies the confirmation wall without confusing read-only refusal', async () => {
    await expect(confirmationAware(async () => ({ status: 403, headers: {}, body: { error: { code: 'email_unconfirmed', email: 'me@example.test' } } }))(request)).rejects.toBeInstanceOf(EmailUnconfirmed);
    expect((await confirmationAware(async () => ({ status: 403, headers: {}, body: {} }))(request)).status).toBe(403);
  });
  it('revokes before deleting local credentials', async () => {
    const order: string[] = [];
    await signOutDevice(async (request) => { order.push(request.method + ' ' + request.path); return { status: 204, headers: {}, body: null }; }, async () => { order.push('data'); }, async () => { order.push('credential'); });
    expect(order).toEqual(['DELETE /api/v1/devices/current', 'data', 'credential']);
  });
  it('clears local credentials and data offline', async () => {
    const order: string[] = [];
    await signOutDevice(async () => { throw new Error('offline'); }, async () => { order.push('data'); }, async () => { order.push('credential'); });
    expect(order).toEqual(['data', 'credential']);
  });
  it('keeps the credential if the database cannot be cleared', async () => {
    let cleared = false;
    await expect(signOutDevice(null, async () => { throw new Error('disk'); }, async () => { cleared = true; })).rejects.toThrow('disk');
    expect(cleared).toBe(false);
  });
  it('resends using the wall-exempt endpoint and reports refusals', async () => {
    await expect(resendConfirmation(async (r) => { expect(r.path).toBe('/api/v1/profile/confirmation/resend'); expect(r.headers['X-Idempotency-Key']).toBe('confirmation-attempt-123'); return { status: 429, headers: {}, body: {} }; }, 'confirmation-attempt-123')).rejects.toThrow();
  });
});

describe('stored mentions', () => {
  it('resolves IDs from the directory, preserves legacy handles and hides unresolved IDs', () => {
    const resolved = resolveMentions(parse('Hi <@42>, <@999> and @legacy'), new Map([[42, 'Ada']]));
    expect(resolved).toEqual([{ kind: 'paragraph', children: [{ kind: 'text', text: 'Hi ' }, { kind: 'mention', text: '@Ada', userId: 42 }, { kind: 'text', text: ', ' }, { kind: 'mention', text: '@person', userId: 999 }, { kind: 'text', text: ' and ' }, { kind: 'mention', text: '@legacy' }] }]);
  });
  it('does not interpret mentions inside code', () => {
    expect(parse('`<@42>`')).toEqual([{ kind: 'paragraph', children: [{ kind: 'code', text: '<@42>' }] }]);
  });
});


it('coalesces concurrent sign-outs and waits before pairing another account', async () => {
  const gate = createSignOutGate();
  const order: string[] = [];
  let finish!: () => void;
  const erase = new Promise<void>((resolve) => { finish = resolve; });
  const operation = async () => { order.push('revoke'); await erase; order.push('erase'); order.push('forget token'); };
  const first = gate.run(operation);
  const second = gate.run(operation);
  expect(first).toBe(second);
  const pairing = gate.wait().then(() => { order.push('new account'); });
  expect(order).toEqual(['revoke']);
  finish();
  await Promise.all([first, second, pairing]);
  expect(order).toEqual(['revoke', 'erase', 'forget token', 'new account']);
});

it('allows another erasure attempt after a failed sign-out', async () => {
  const gate = createSignOutGate();
  await expect(gate.run(async () => { throw new Error('disk'); })).rejects.toThrow('disk');
  await expect(gate.run(async () => {})).resolves.toBeUndefined();
});
