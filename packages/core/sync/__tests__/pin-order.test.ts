import { describe, expect, it } from 'vitest';
import type { SyncPage, Transport, WireResponse, WorkspaceRow } from '../../wire/types';
import { reorderPins } from '../../actions/write';
import { reorderedPins } from '../../store/apply';
import { freshDb } from '../../store/node';
import { depth } from '../../store/queue';
import { compareRanks } from '../../wire/rank';
import { sync } from '../sync';

const TWO: WorkspaceRow[] = [
  { id: 1, name: 'Gala', is_default: true },
  { id: 2, name: 'Studio', is_default: false },
];
const TENANT: Record<number, number> = { 10: 1, 12: 1, 20: 2 };

/**
 * A server whose rail holds a pin no feed sends (99, a board the reader no
 * longer sees), so its ranks are on a different scale from any this device
 * could compute — `TaskSpacePins::reorder()` ranks every pin it holds.
 */
function server() {
  let order = [10, 99, 20, 12];
  let scale = 'x';
  const transport: Transport = async (request): Promise<WireResponse> => {
    if (request.path === '/api/v1/workspaces') {
      return { status: 200, headers: {}, body: { success: true, workspaces: TWO } };
    }
    if (request.path === '/api/v1/tasks/commands') {
      const commands = (request.body as { commands: { id: string; type: string; args: { space_ids: number[] } }[] }).commands;
      for (const command of commands) {
        if (command.type === 'space.reorder_pins') {
          order = reorderedPins(order, command.args.space_ids);
          scale = 'y';
        }
      }
      return { status: 200, headers: {}, body: { success: true, results: commands.map((command) => ({ id: command.id, type: command.type, status: 'ok', data: {} })) } };
    }
    const tenantId = Number(request.headers['X-Tenant-Id']);
    const page: SyncPage = {
      cursor: `c${tenantId}`, reset: false, more: false,
      spaces: [], sections: [], tasks: [], links: [], labels: [], label_links: [],
      pins: order.flatMap((id, at) => (TENANT[id] === tenantId ? [{ space_id: id, rank: `${scale}${at}` }] : [])),
      notes: [], note_folders: [], attachments: [], comments: [],
      tombstones: { space: [], section: [], task: [] },
    };
    return { status: 200, headers: { 'X-Tenant-Id': String(tenantId) }, body: page };
  };
  return transport;
}

describe('a pin order queued in one workspace, synced across two', () => {
  it('lands as one rail on the server\'s ranks, whichever workspace is pulled first', async () => {
    const db = await freshDb();
    const transport = server();
    await sync(db, transport);

    await reorderPins(db, 2, [12, 20, 10]);
    await sync(db, transport);

    expect(await depth(db, 2)).toBe(0);
    const rows = await db.all<{ space_id: number; rank: string }>('select space_id, rank from pins');
    expect(rows.sort((a, b) => compareRanks(a.rank, b.rank)).map((row) => Number(row.space_id))).toEqual([12, 20, 10]);
    expect(rows.every((row) => row.rank.startsWith('y'))).toBe(true);
    await db.close();
  });
});
