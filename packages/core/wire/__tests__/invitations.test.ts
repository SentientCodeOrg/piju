import { describe, expect, it } from 'vitest';
import { IDEMPOTENCY_HEADER, type Transport, type WireRequest, type WireResponse } from '../types';
import { InvitationError, acceptInvitation, declineInvitation, invitations } from '../invitations';

function answering(response: WireResponse) {
  const asked: WireRequest[] = [];
  const transport: Transport = async (request) => { asked.push(request); return response; };
  return { transport, asked };
}

const reply = (status: number, body: unknown): WireResponse => ({ status, headers: {}, body });
const row = { id: 7, tenant_id: 3, tenant_name: 'Acme', role: 'member', expires_at: '2026-10-10T00:00:00+00:00' };

describe('invitations', () => {
  it('lists without naming a workspace', async () => {
    const { transport, asked } = answering(reply(200, { invitations: [row] }));
    expect(await invitations(transport)).toEqual([row]);
    expect(asked[0].path).toBe('/api/v1/invitations');
    expect(asked[0].headers['X-Tenant-Id']).toBeUndefined();
  });

  it('refuses a malformed row, a missing array and a 401', async () => {
    await expect(invitations(answering(reply(200, { invitations: [{ id: 1 }] })).transport)).rejects.toThrow(InvitationError);
    await expect(invitations(answering(reply(200, {})).transport)).rejects.toThrow(InvitationError);
    await expect(invitations(answering(reply(401, {})).transport)).rejects.toThrow(/paired again/);
  });

  it('accepts with the idempotency key and answers the tenant id', async () => {
    const { transport, asked } = answering(reply(200, { tenant_id: 3 }));
    expect(await acceptInvitation(transport, 7, 'k'.repeat(32))).toBe(3);
    expect(asked[0]).toMatchObject({ method: 'POST', path: '/api/v1/invitations/7/accept' });
    expect(asked[0].headers[IDEMPOTENCY_HEADER]).toBe('k'.repeat(32));
    expect(asked[0].headers['X-Tenant-Id']).toBeUndefined();
  });

  it('declines, and surfaces the 422 sentence as the error', async () => {
    const { transport, asked } = answering(reply(200, { declined: true }));
    await declineInvitation(transport, 7, 'k');
    expect(asked[0].path).toBe('/api/v1/invitations/7/decline');
    await expect(acceptInvitation(answering(reply(422, { error: 'Expired.', reason: 'x' })).transport, 7, 'k')).rejects.toThrow('Expired.');
    await expect(acceptInvitation(answering(reply(422, { error: 'Expired.', reason: 'invitation_used' })).transport, 7, 'k')).rejects
      .toMatchObject({ refused: true, reason: 'invitation_used' });
    await expect(acceptInvitation(answering(reply(500, {})).transport, 7, 'k')).rejects.toMatchObject({ refused: false });
    await expect(declineInvitation(answering(reply(500, {})).transport, 7, 'k')).rejects.toThrow(/500/);
  });
});
