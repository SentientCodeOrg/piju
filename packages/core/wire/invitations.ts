/**
 * The invitations waiting for the signed-in account — the desktop's and the
 * phone's banner. `GET/POST /api/v1/invitations…`.
 *
 * ⚠️ NO `X-Tenant-Id`, LIKE `workspaces()`. An invitation is for the account,
 * about a workspace it is not in yet; naming one would be asserting the answer.
 * The server lists only to a proven address, so an empty list is not an error.
 */

import { IDEMPOTENCY_HEADER, type Transport } from './types';

export interface InvitationRow {
  id: number;
  tenant_id: number;
  tenant_name: string;
  /** `admin` or `member`. */
  role: string;
  expires_at: string;
}

export class InvitationError extends Error {
  /**
   * `refused` is true only for the server's own 422 — its sentence is the
   * message and `reason` (when sent) names why. Everything else is transport.
   */
  readonly reason: string | null;
  readonly refused: boolean;

  constructor(message: string, reason: string | null = null, refused = false) {
    super(message);
    this.name = 'InvitationError';
    this.reason = reason;
    this.refused = refused;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertRow(row: unknown): asserts row is InvitationRow {
  if (
    !isRecord(row) || typeof row.id !== 'number' || typeof row.tenant_id !== 'number'
    || typeof row.tenant_name !== 'string' || typeof row.role !== 'string'
  ) {
    throw new InvitationError('An invitation carries a numeric id and tenant_id, a tenant_name and a role; this one did not.');
  }
}

export async function invitations(transport: Transport): Promise<InvitationRow[]> {
  const response = await transport({ method: 'GET', path: '/api/v1/invitations', headers: { Accept: 'application/json' } });

  if (response.status === 401) throw new InvitationError('This credential is no longer valid; the device must be paired again.');
  if (response.status !== 200) throw new InvitationError(`The invitation list answered ${response.status}.`);

  const body = response.body;

  if (!isRecord(body) || !Array.isArray(body.invitations)) {
    throw new InvitationError('The invitation list answers with an `invitations` array; this one did not.');
  }

  for (const row of body.invitations) assertRow(row);

  return body.invitations as InvitationRow[];
}

async function act(transport: Transport, id: number, verb: 'accept' | 'decline', key: string): Promise<Record<string, unknown>> {
  const response = await transport({
    method: 'POST',
    path: `/api/v1/invitations/${id}/${verb}`,
    headers: { Accept: 'application/json', [IDEMPOTENCY_HEADER]: key },
  });

  if (response.status === 401) throw new InvitationError('This credential is no longer valid; the device must be paired again.');

  // ⚠️ THE SERVER'S SENTENCE IS THE MESSAGE: a 422 carries `error` in the reader's language.
  if (response.status === 422 && isRecord(response.body) && typeof response.body.error === 'string') {
    throw new InvitationError(
      response.body.error,
      typeof response.body.reason === 'string' ? response.body.reason : null,
      true,
    );
  }

  if (response.status !== 200 || !isRecord(response.body)) {
    throw new InvitationError(`The invitation ${verb} answered ${response.status}.`);
  }

  return response.body;
}

/** Join; answers the workspace's id. `key` is the idempotency key — a retry reuses it. */
export async function acceptInvitation(transport: Transport, id: number, key: string): Promise<number> {
  const body = await act(transport, id, 'accept', key);

  if (typeof body.tenant_id !== 'number') throw new InvitationError('The accept answered without a `tenant_id`.');

  return body.tenant_id;
}

export async function declineInvitation(transport: Transport, id: number, key: string): Promise<void> {
  await act(transport, id, 'decline', key);
}
