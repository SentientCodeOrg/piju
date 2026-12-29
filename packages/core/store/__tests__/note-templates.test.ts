/**
 * T of dev-docs/2026-10-02-notes-bigger-items.md on the device: V44 adds
 * `note_templates`; the pull echoes the held sig and the store replaces the set
 * only when the server sent one; a template creates a note offline with its body.
 */

import { describe, expect, it } from 'vitest';

import { openDb } from '../db';
import { freshDb, nodeDriver } from '../node';
import { SCHEMA_VERSION, migrate } from '../schema';
import { applyPull, forgetWorkspace, noteTemplatesSigFor } from '../store';
import { createNote } from '../../actions/write';
import { noteTemplates } from '../../view/notes';
import { pull } from '../../wire/pull';
import { sync } from '../../sync/sync';
import { recorded } from '../../wire/__tests__/fixtures';
import type { NoteTemplateRow, SyncPage, Transport, WireRequest, WireResponse } from '../../wire/types';

const first = recorded.syncFirst.body as SyncPage;
const standup: NoteTemplateRow = { id: 3, name: 'Standup', title: 'Standup', body: '## Done\n\n- [ ] ', viewer_can_manage: true };

describe('note templates on the device', () => {
  it('brings a 43 forward with an empty table (V48 drops the cursors)', async () => {
    const db = openDb(nodeDriver());
    await migrate(db);
    await db.run('drop table note_templates');
    await db.run('alter table notes drop column journal_day');
    await db.run('alter table comments drop column personal');
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");
    await db.exec('pragma user_version = 43');

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await db.all('select * from note_templates')).toEqual([]);
    expect(await db.all('select cursor from cursors')).toEqual([]);
  });

  it('echoes the held sig and replaces the set only when the server sends one', async () => {
    const db = await freshDb();
    const asked: Array<string | undefined> = [];
    let answer: Partial<SyncPage> = { note_templates: [standup], note_templates_sig: '1:abc:0' };
    const transport = async (request: WireRequest) => {
      asked.push(request.query?.note_templates_sig);

      return { status: 200, headers: {}, body: { ...first, reset: false, more: false, ...answer } };
    };

    expect(await noteTemplatesSigFor(db, 1)).toBe('0');
    await applyPull(db, 1, await pull(transport, { tenantId: 1, noteTemplatesSig: await noteTemplatesSigFor(db, 1) }));
    expect(await noteTemplates(db)).toEqual([{ tenantId: 1, id: 3, name: 'Standup', title: 'Standup', body: '## Done\n\n- [ ] ', canManage: true }]);

    // An equal sig: the server omits the key, and the set stays — a reset too.
    answer = {};
    await applyPull(db, 1, { ...(await pull(transport, { tenantId: 1, noteTemplatesSig: await noteTemplatesSigFor(db, 1) })), reset: true });
    expect(asked).toEqual(['0', '1:abc:0']);
    expect((await noteTemplates(db)).map((one) => one.name)).toEqual(['Standup']);

    // A pull that did not ask (the phone) sends no sig.
    await pull(transport, { tenantId: 1 });
    expect(asked[2]).toBeUndefined();

    await forgetWorkspace(db, 1);
    expect(await noteTemplates(db)).toEqual([]);
    expect(await noteTemplatesSigFor(db, 1)).toBe('0');
  });

  it('creates a note from a template offline, with its body', async () => {
    const db = await freshDb();
    await applyPull(db, 1, { ...first, noteTemplates: [standup], noteTemplatesSig: '1:abc:0' });
    const [template] = await noteTemplates(db);

    const made = await createNote(db, template.tenantId, { spaceId: first.spaces[0].id, title: template.title, body: template.body });

    expect(await db.all('select title, body from notes where id = ?', [-made.seq])).toEqual([{ title: 'Standup', body: '## Done\n\n- [ ] ' }]);
    expect(await db.get('select type from queue where seq = ?', [made.seq])).toEqual({ type: 'note.create' });
  });

  it('sync() echoes the sig only when asked, and stores what came back', async () => {
    const db = await freshDb();
    const sigs: Array<string | undefined> = [];
    const transport: Transport = async (request): Promise<WireResponse> => {
      if (request.path === '/api/v1/workspaces') {
        return { status: 200, headers: {}, body: { success: true, workspaces: [{ id: 1, name: 'Org', is_default: true }] } };
      }
      const sig = request.query?.note_templates_sig;
      if (request.path === '/api/v1/tasks/sync') sigs.push(sig);
      const fresh = sig !== undefined && sig !== '1:abc:0' ? { note_templates: [standup], note_templates_sig: '1:abc:0' } : {};

      return { status: 200, headers: { 'X-Tenant-Id': '1' }, body: { ...first, more: false, ...fresh } };
    };

    await sync(db, transport, { pullOnly: true });
    expect(await noteTemplates(db)).toEqual([]);

    await sync(db, transport, { pullOnly: true, noteTemplates: true });
    await sync(db, transport, { pullOnly: true, noteTemplates: true });
    expect(sigs).toEqual([undefined, '0', '1:abc:0']);
    expect((await noteTemplates(db)).map((one) => one.name)).toEqual(['Standup']);
  });
});
