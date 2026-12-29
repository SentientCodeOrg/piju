/**
 * A1 of dev-docs/2026-10-02-notes-bigger-items.md on the device: V43 rebuilds
 * `attachments` (nullable `task_id`, `note_id`) keeping a V42 file's rows, the
 * writer stores a note's file, and `uploadAttachment({ noteId })` posts to the
 * note's own endpoint.
 */

import { describe, expect, it } from 'vitest';

import { openDb } from '../db';
import { nodeDriver } from '../node';
import { SCHEMA_VERSION, migrate } from '../schema';
import { applyPull, type Applicable } from '../store';
import { AttachmentError, uploadAttachment, type UploadRequest } from '../../wire/attachments';
import { pull, pullPage } from '../../wire/pull';
import { recorded } from '../../wire/__tests__/fixtures';
import { freshDb } from '../node';
import type { TaskAttachmentRow, WireRequest } from '../../wire/types';
import { attachedTo, noteFiles } from '../../view/notes';

const V42_ATTACHMENTS = `
create table attachments (
  tenant_id integer not null, id integer not null, task_id integer not null,
  filename text not null, original_name text not null, mime_type text,
  size_bytes integer not null default 0, created_at text, viewer_can_delete integer, comment_id integer,
  primary key (tenant_id, id)
);
create index idx_attachments_task on attachments (tenant_id, task_id);
`;

const row = (id: number, owner: { task_id: number | null; note_id?: number | null }): TaskAttachmentRow => ({
  id, ...owner, comment_id: null, filename: `f${id}.png`, original_name: `f${id}.png`,
  mime_type: 'image/png', size_bytes: 10, created_at: null, viewer_can_delete: true,
});

describe('a note file on the device', () => {
  it('brings a 42 forward rebuilding attachments, keeping its rows (V48 drops the cursors)', async () => {
    const db = openDb(nodeDriver());
    await migrate(db);
    await db.run('alter table notes drop column journal_day');
    await db.run('alter table comments drop column personal');
    await db.run('drop table attachments');
    await db.exec(V42_ATTACHMENTS);
    await db.run("insert into attachments (tenant_id, id, task_id, filename, original_name, viewer_can_delete, comment_id) values (1, 5, 9, 'a.pdf', 'a.pdf', 1, 3)");
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");
    await db.exec('pragma user_version = 42');

    expect(await migrate(db)).toBe(SCHEMA_VERSION);

    expect(await db.all('select id, task_id, note_id, comment_id, viewer_can_delete from attachments'))
      .toEqual([{ id: 5, task_id: 9, note_id: null, comment_id: 3, viewer_can_delete: 1 }]);
    // V43 kept them; V48 (a note's journal day, pulled before without it) is what resets them.
    expect(await db.all('select cursor from cursors')).toEqual([]);

    // The next pull's whole set refills it, a note's file included.
    await applyPull(db, 1, {
      cursor: 'd', reset: false, spaces: [], sections: [], tasks: [], links: [], labels: [],
      tombstones: { space: [], section: [], task: [] },
      attachments: [row(5, { task_id: 9 }), row(6, { task_id: null, note_id: 40 })],
    } as unknown as Applicable);
    expect(await db.all('select id, task_id, note_id from attachments order by id'))
      .toEqual([{ id: 5, task_id: 9, note_id: null }, { id: 6, task_id: null, note_id: 40 }]);
  });

  it('asks the feed for note files only when told to', async () => {
    const asked: WireRequest[] = [];
    const transport = async (request: WireRequest) => {
      asked.push(request);
      return { status: 200, headers: {}, body: { cursor: 'c', reset: false, more: false, spaces: [], sections: [], tasks: [], links: [], labels: [], tombstones: {} } };
    };
    await pullPage(transport, { tenantId: 1 });
    await pullPage(transport, { tenantId: 1, noteFiles: true });

    expect(asked[0].query?.note_files).toBeUndefined();
    expect(asked[1].query?.note_files).toBe('1');
  });

  it('posts a note upload to the note and refuses a note the server has not seen', async () => {
    const sent: UploadRequest[] = [];
    const upload = async (request: UploadRequest) => {
      sent.push(request);
      return { status: 200, body: { success: true, attachment: { id: 77, original_name: 'p.png' } } };
    };
    const base = { baseUrl: 'https://app.test', token: 't', tenantId: 1, file: { uri: 'x', name: 'p.png', type: 'image/png' }, idempotencyKey: 'k' };

    expect((await uploadAttachment(upload, { ...base, noteId: 12 })).id).toBe(77);
    expect(sent[0].url).toBe('https://app.test/api/v1/notes/12/attachments');

    await expect(uploadAttachment(upload, { ...base, noteId: -3 })).rejects.toBeInstanceOf(AttachmentError);
    expect(sent).toHaveLength(1);

    const gone = async () => ({ status: 404, body: {} });
    await expect(uploadAttachment(gone, { ...base, noteId: 12 })).rejects.toThrow('That note is not there any more.');
    await expect(uploadAttachment(gone, { ...base, taskId: 4 })).rejects.toThrow('That task is not there any more.');

    await uploadAttachment(upload, { ...base, taskId: 4 });
    expect(sent[1].url).toBe('https://app.test/api/v1/tasks/4/attachments');
  });

  it('stores the recorded note_files feed: a note file with its note and no task', async () => {
    const db = await freshDb();
    await applyPull(db, 1, await pull(async () => recorded.syncWithNoteFiles, { tenantId: 1, noteFiles: true }));

    const notes = await db.all<{ task_id: number | null; note_id: number | null }>('select task_id, note_id from attachments where note_id is not null');
    expect(notes).toEqual([{ task_id: null, note_id: expect.any(Number) }]);
    expect((recorded.noteAttachment.body as { attachment: { id: number } }).attachment.id).toBeGreaterThan(0);
  });

  it('lists a note\'s own files apart from a task\'s (phase P), dropping a queued removal', async () => {
    const db = await freshDb();
    await db.run("insert into attachments (tenant_id, id, task_id, note_id, filename, original_name, size_bytes, viewer_can_delete) values (1, 5, 9, null, 'a.pdf', 'a.pdf', 10, 1), (1, 6, null, 40, 'b.png', 'b.png', 10, 1), (1, 7, null, 40, 'c.png', 'c.png', 10, 0)");
    await db.run("insert into queue (tenant_id, type, args, at) values (1, 'attachment.delete', '{\"attachment_id\":7}', 0)");

    expect((await noteFiles(db, 1, 40)).map((one) => one.id)).toEqual([6]);
    expect((await attachedTo(db, 1, 9)).map((one) => one.id)).toEqual([5]);
  });
});
