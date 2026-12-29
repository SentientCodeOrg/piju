/**
 * The people behind the ids the feed sends.
 *
 * ⚠️ A REQUEST PER WORKSPACE, LIKE THE FEED, AND FOR THE SAME REASON. The
 * roster is intersected with one workspace's boards on the server — a directory
 * that merged two would put a colleague from another company into this board's
 * assignee filter — so this carries `X-Tenant-Id` exactly as `pull()` does. It
 * is the one difference from `workspaces()`, which is about the ACCOUNT and
 * must name no workspace at all.
 *
 * ⚠️ AND `me` IS THE HALF THAT CANNOT BE GOT ANY OTHER WAY. A bearer token
 * does not say whose it is. Without it, every filter on this client could be
 * built except the one people actually want, because "mine" has no left-hand
 * side.
 */

import { TENANT_HEADER, type PersonRow, type Transport } from './types';

export class PeopleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PeopleError';
  }
}

export interface Directory {
  /** Null only from a server that could not resolve the caller's own id, which should not happen. */
  me: PersonRow | null;
  people: PersonRow[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * ⚠️ CHECKED, NOT CAST. A person with no `name` draws as an empty disc beside
 * a task, which reads as a bug in the card rather than as a bad answer — and
 * `initials` missing would put the client's own abbreviation rule beside the
 * server's, which is exactly the split `PersonInitials` exists to prevent.
 */
function assertPerson(row: unknown): asserts row is PersonRow {
  if (!isRecord(row)) {
    throw new PeopleError(`A person is a JSON object; got ${typeof row}.`);
  }

  if (typeof row.id !== 'number' || typeof row.name !== 'string' || typeof row.initials !== 'string') {
    throw new PeopleError('A person carries a numeric id, a name and initials; this one did not.');
  }
}

/**
 * Everybody a task in this workspace could be given to, and which of them is
 * the reader.
 */
export async function people(transport: Transport, tenantId: number): Promise<Directory> {
  const response = await transport({
    method: 'GET',
    path: '/api/v1/people',
    headers: { Accept: 'application/json', [TENANT_HEADER]: String(tenantId) },
  });

  if (response.status === 401) {
    throw new PeopleError('This credential is no longer valid; the device must be paired again.');
  }

  if (response.status === 403) {
    // Either the token was minted without `tasks:read`, or this account is no
    // longer in that workspace — the middleware answers 403 identically for a
    // workspace that does not exist and one that is merely not yours.
    throw new PeopleError('This token may not read that workspace’s directory.');
  }

  if (response.status !== 200) {
    throw new PeopleError(`The directory answered ${response.status}.`);
  }

  const body = response.body;

  if (!isRecord(body) || !Array.isArray(body.people)) {
    throw new PeopleError('The directory answers with a `people` array; this one did not.');
  }

  for (const row of body.people) {
    assertPerson(row);
  }

  // ⚠️ `me` IS OPTIONAL TO THIS PARSER AND REQUIRED TO THE PRODUCT. An older
  // server answering without it must not crash a sync — the directory is still
  // worth writing down, and the only thing lost is the "mine" filter, which is
  // exactly what the client did without before this endpoint existed.
  let me: PersonRow | null = null;

  if (body.me !== null && body.me !== undefined) {
    assertPerson(body.me);
    me = body.me as PersonRow;
  }

  return { me, people: body.people as PersonRow[] };
}
