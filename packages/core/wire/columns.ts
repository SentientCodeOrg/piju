/**
 * Which columns a list draws, and in what order — `GET|PATCH /api/v1/preferences/columns`.
 *
 * ⚠️ THE WEB'S OWN `column_preferences` ROW, WHICH IS THE WHOLE POINT. Hiding
 * "priority" on a board here hides it on the web's own board and My tasks
 * lists, and the other way round — see
 * `App\Http\Controllers\Api\ColumnsController`'s own docblock. A second store
 * for the same arrangement would be a phone that draws its own list and calls
 * it the same preference.
 *
 * ⚠️ `spaceId = 0` IS "My tasks", never a real board's id — the server keys
 * it on the reader's personal board, the same row the web's My tasks uses.
 */

import type { Transport } from './types';

export type ColumnKey = string;

export interface ColumnSetting {
  key: ColumnKey;
  hidden: boolean;
}

export class ColumnsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ColumnsError';
  }
}

export interface ColumnsAnswer {
  spaceId: number;
  columns: ColumnSetting[];
}

function read(body: unknown): ColumnsAnswer {
  const held = body as { space_id?: unknown; columns?: unknown } | null;

  if (!held || typeof held.space_id !== 'number' || !Array.isArray(held.columns)) {
    throw new ColumnsError('The columns answer carried no space_id or no columns.');
  }

  const columns = held.columns.map((entry): ColumnSetting => {
    const row = entry as { key?: unknown; hidden?: unknown } | null;

    if (!row || typeof row.key !== 'string') {
      throw new ColumnsError('A column entry carried no key.');
    }

    return { key: row.key, hidden: row.hidden === true };
  });

  return { spaceId: held.space_id, columns };
}

/**
 * @param spaceId The board, or 0 for My tasks / any board.
 */
export async function fetchColumns(transport: Transport, spaceId = 0): Promise<ColumnsAnswer> {
  const response = await transport({
    method: 'GET',
    path: '/api/v1/preferences/columns',
    query: { space_id: String(spaceId) },
    headers: { Accept: 'application/json' },
  });

  if (response.status !== 200) {
    throw new ColumnsError(`The columns answered ${response.status}.`);
  }

  return read(response.body);
}

/**
 * @param spaceId The board, or 0 for My tasks / any board.
 * @param columns The whole arrangement, in draw order — a partial list is not
 *        a partial update, because there is no "hide this one" write; see the
 *        server's own `ColumnPreference::remember()`.
 */
export async function saveColumns(
  transport: Transport,
  spaceId: number,
  columns: ColumnSetting[]
): Promise<ColumnsAnswer> {
  const response = await transport({
    method: 'PATCH',
    path: '/api/v1/preferences/columns',
    headers: { Accept: 'application/json' },
    body: { space_id: spaceId, columns } as Record<string, unknown>,
  });

  if (response.status === 403) {
    throw new ColumnsError('This phone was paired to read only, so it cannot change your account.');
  }

  if (response.status === 404) {
    throw new ColumnsError('That board could not be found.');
  }

  if (response.status !== 200) {
    throw new ColumnsError(`That arrangement was refused (${response.status}).`);
  }

  return read(response.body);
}
