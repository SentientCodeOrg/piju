/**
 * Which workspaces this credential may act in.
 *
 * ⚠️ THE ONE CALL A PHONE MAKES WITHOUT NAMING A WORKSPACE, AND IT MUST STAY
 * THAT WAY. Sending `X-Tenant-Id` here would be asking "what am I in" while
 * asserting an answer — and a stale id (a workspace this account was removed
 * from) is refused with a 403, so the one request that exists to recover from
 * that state would be the one it breaks. The list is about the account.
 */

import { type Transport, type WorkspaceRow } from './types';

export class WorkspaceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkspaceError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertRow(row: unknown): asserts row is WorkspaceRow {
  if (!isRecord(row)) {
    throw new WorkspaceError(`A workspace is a JSON object; got ${typeof row}.`);
  }

  if (typeof row.id !== 'number' || typeof row.name !== 'string') {
    throw new WorkspaceError('A workspace carries a numeric id and a name; this one did not.');
  }

  // ⚠️ CHECKED AS A BOOLEAN, NOT FOR TRUTHINESS. `0` and `1` would both be
  // read as "a value is there" by a looser guard, and `1` is truthy — so a
  // server that started answering with integers would silently make every row
  // the default and the picker would preselect all of them.
  if (typeof row.is_default !== 'boolean') {
    throw new WorkspaceError('`is_default` is a boolean; anything else preselects the wrong workspace.');
  }

  if (row.image !== undefined && row.image !== null && typeof row.image !== 'string') {
    throw new WorkspaceError('`image` is a URL or null.');
  }
}

/**
 * Every workspace this token can act in, in the order the server sends them
 * (by name, then id — the order every list of these is drawn in).
 */
export async function workspaces(transport: Transport): Promise<WorkspaceRow[]> {
  const response = await transport({
    method: 'GET',
    path: '/api/v1/workspaces',
    headers: { Accept: 'application/json' },
  });

  if (response.status === 401) {
    throw new WorkspaceError('This credential is no longer valid; the device must be paired again.');
  }

  if (response.status === 403) {
    // The route is gated on `tasks:read`. A token minted write-only reaches
    // here, and re-pairing with the right abilities is the only way out.
    throw new WorkspaceError('This token may not read; it was minted without `tasks:read`.');
  }

  if (response.status !== 200) {
    throw new WorkspaceError(`The workspace list answered ${response.status}.`);
  }

  const body = response.body;

  if (!isRecord(body) || !Array.isArray(body.workspaces)) {
    throw new WorkspaceError('The workspace list answers with a `workspaces` array; this one did not.');
  }

  for (const row of body.workspaces) {
    assertRow(row);
  }

  return body.workspaces as WorkspaceRow[];
}

/**
 * Where a write that names no workspace lands.
 *
 * ⚠️ FALLS BACK TO THE FIRST ROW RATHER THAN ANSWERING null. The server always
 * acts in one — `SetApiTenantContext` falls back to the first membership — so
 * a client that treated "no row said default" as "no workspace" would refuse
 * to draw anything for an account the server is perfectly happy to serve.
 */
export function defaultWorkspace(rows: WorkspaceRow[]): WorkspaceRow | null {
  return rows.find((row) => row.is_default) ?? rows[0] ?? null;
}
