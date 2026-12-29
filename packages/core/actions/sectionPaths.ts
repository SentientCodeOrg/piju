/**
 * The web Sections pane's write paths (`routes/app.php`'s section routes, as
 * `SpaceSettingsPanes`/`useSpaceSettingsHandlers` post them), read as the
 * queued commands a device without the web session sends instead — so a
 * section edit on the phone or the desktop works offline.
 *
 * ⚠️ A PATH THIS TABLE DOES NOT KNOW THROWS, never a guessed command — the same
 * rule as `../wire/spaceMirror`.
 */

import type { CommandType } from '../wire/types';

type Json = Record<string, unknown>;

export interface SectionCommand { type: CommandType; args: Json }

const BOARD = /^\/spaces\/(\d+)(?:-[^/]*)?\/sections(\/reorder)?$/;
const ROW = /^\/sections\/(-?\d+)\/(update|colour|description|limit|delete|duplicate)$/;

/**
 * The commands one web section write stands for. `/update` carries both `name`
 * and `is_done_section`; given `was` (the row as this device holds it), only
 * what changed is sent — a rename, a done flip, or both.
 */
export function sectionCommand(path: string, body: Json, was?: { name: string; isDone: boolean }): SectionCommand[] {
  const board = path.match(BOARD);

  if (board) {
    const spaceId = Number(board[1]);

    return board[2]
      ? [{ type: 'section.reorder', args: { space_id: spaceId, section_ids: body.section_ids } }]
      : [{ type: 'section.create', args: { space_id: spaceId, name: body.name, is_done_section: body.is_done_section === true } }];
  }

  const row = path.match(ROW);

  if (!row) throw new Error(`no section command for ${path}`);

  const section_id = Number(row[1]);

  switch (row[2]) {
    case 'update': {
      const out: SectionCommand[] = [];

      if (typeof body.name === 'string' && body.name !== was?.name) out.push({ type: 'section.rename', args: { section_id, name: body.name } });
      if (typeof body.is_done_section === 'boolean' && body.is_done_section !== was?.isDone) {
        out.push({ type: 'section.done', args: { section_id, is_done_section: body.is_done_section } });
      }

      return out;
    }
    case 'colour': return [{ type: 'section.colour', args: { section_id, color: body.color ?? null } }];
    case 'description': return [{ type: 'section.description', args: { section_id, description: body.description ?? null } }];
    case 'limit': return [{ type: 'section.limit', args: { section_id, limit: body.limit ?? null } }];
    case 'delete': return [{ type: 'section.delete', args: { section_id } }];
    default: return [{ type: 'section.duplicate', args: { ...body, section_id } }];
  }
}
