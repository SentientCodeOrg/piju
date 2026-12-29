import { createHash, randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { freshDb } from '@piju/core/store/node';
import { buried, entries } from '@piju/core/store/queue';
import { httpTransport } from '@piju/core/wire/transport';
import { createTaskActions, createTaskOffline } from '../src/actions/commands';
import { DesktopSyncCoordinator } from '../src/sync/coordinator';
import { browserHandoff } from '../src/session/handoff';
import { composeDesktopSession } from '../src/session/session';
import { DesktopUpdater } from '../src/platform/updater';
import { FIXTURE_CODE, FIXTURE_TOKEN } from './api';

const [directory, baseUrl] = process.argv.slice(2);
const db = await freshDb(join(directory, 'profile.sqlite'));
let online = false;
let token: string | null = null;
const handoff = browserHandoff({
  baseUrl, profileId: 'fixture', deviceName: 'PiJu Desktop', fetch,
  vault: { load: async () => token, save: async (_, value) => { token = value; }, remove: async () => { token = null; } },
  openBrowser: async url => { if (!(await fetch(url)).ok) throw new Error('fixture browser failure'); },
  randomBytes, sha256: async value => createHash('sha256').update(value).digest('base64url'),
});
// The fixture vault is intentionally RAM-only. A restart injects the synthetic
// pairing credential; OS vault persistence belongs to the signed-host smoke gate.
await handoff.importPairing(FIXTURE_TOKEN);
const coordinator = new DesktopSyncCoordinator({
  profileId: 'fixture', db, isOnline: () => online,
  transport: request => httpTransport({ baseUrl, token: token ?? '', timeoutMs: 10_000 })(request),
  now: () => new Date('2026-09-20T10:00:00Z'),
});
await coordinator.start();
const actions = createTaskActions({
  db, locked: () => coordinator.state.mutationsLocked, today: '2026-09-20',
});
const marker = join(directory, 'installed-version');
let installedVersion = await readFile(marker, 'utf8').catch(() => '0.1.0');
const updater = new DesktopUpdater({
  async check() {
    const response = await fetch(`${baseUrl}/test-update`);
    if (!response.ok) throw new Error('fixture update unavailable');
    const { version } = await response.json() as { version: string };
    let archive: string | null = null;
    return {
      version,
      async download(progress) {
        const response = await fetch(`${baseUrl}/test-archive`);
        if (!response.ok) throw new Error('fixture archive unavailable');
        archive = await response.text(); progress(archive.length, archive.length);
      },
      async install() {
        if (archive !== 'fixture-complete-archive') throw new Error('incomplete fixture archive');
        await writeFile(marker, version); installedVersion = version;
      },
      async close() { archive = null; },
    };
  },
  async restart() { throw new Error('fixture restart must be controlled by the parent'); },
}, () => ({ migrating: false, syncing: coordinator.state.kind === 'syncing' }), work => coordinator.installUpdate(work));

async function handle(method: string, args: Record<string, any>) {
  switch (method) {
    case 'refresh': online = true; await coordinator.refresh(); return {};
    case 'offline': online = false; await coordinator.refresh(); return {};
    case 'online': online = true; await coordinator.refresh(); return {};
    case 'create': return createTaskOffline(actions, 1, { title: args.title, spaceId: 1 });
    case 'complete': return actions.execute({ type: 'task.complete', tenantId: 1, taskId: args.taskId });
    case 'edit': return actions.execute({ type: 'task.update', tenantId: 1, taskId: args.taskId, edits: { title: args.title } });
    case 'createBlock': {
      const made = await actions.execute({
        type: 'block.create', tenantId: 1,
        block: {
          title: args.title, blockDate: args.blockDate,
          startTime: args.startTime, durationMinutes: args.durationMinutes,
        },
      });
      // ⚠️ `-seq`, NOT `mintedLocalId`. That field is set only for a
      // `task.create`, because `mints` means "a temp id may name this"; a
      // block mints a row of its own and this used to answer null.
      return { id: -made.seq };
    }
    case 'moveBlock': return actions.execute({
      type: 'block.move', tenantId: 1, blockId: args.blockId,
      blockDate: args.blockDate, startTime: args.startTime,
    });
    case 'createNote': {
      const made = await actions.execute({
        type: 'note.create', tenantId: 1, spaceId: 1,
        note: { title: args.title, body: args.body ?? null },
      });
      return { id: -made.seq, clientToken: made.clientToken };
    }
    case 'editNote': return actions.execute({
      type: 'note.update', tenantId: 1, noteId: args.noteId, edits: { body: args.body },
    });
    case 'comment': {
      const made = await actions.execute({
        type: 'comment.create', tenantId: 1, taskId: args.taskId, body: args.body,
      });
      // ⚠️ `-seq`, NOT `mintedLocalId` — `comment.create` mints a comment, not
      // a task, `createNote`'s own reason above.
      return { id: -made.seq };
    }
    case 'editComment': return actions.execute({
      type: 'comment.update', tenantId: 1, commentId: args.commentId, body: args.body,
    });
    case 'deleteComment': return actions.execute({
      type: 'comment.delete', tenantId: 1, commentId: args.commentId,
    });
    case 'deleteAttachment': return actions.execute({
      type: 'attachment.delete', tenantId: 1, attachmentId: args.attachmentId,
    });
    case 'checkUpdate': await updater.check(); return updater.state;
    case 'installUpdate': return updater.installWhenSafe();
    case 'beginInterruptedUpdate': void updater.installWhenSafe(); return {};
    case 'beginHeldSync': void coordinator.refresh(); return {};
    case 'authenticate': {
      await handoff.signOut();
      let signedIn = 0; let failures = 0;
      if (args.mode === 'browser') await handoff.beginBrowserSignIn();
      const link = args.mode === 'browser' ? `piju://auth?code=${FIXTURE_CODE}` : `piju://pair?token=${encodeURIComponent(FIXTURE_TOKEN)}`;
      const session = composeDesktopSession(handoff, { current: async () => [link], onOpenUrls: async () => () => undefined });
      await session.listen(() => { signedIn += 1; }, () => { failures += 1; }, () => true);
      return { signedIn, failures };
    }
    case 'snapshot': return {
      tasks: await db.all('select * from tasks order by id'),
      time_blocks: await db.all('select * from time_blocks order by id'),
      notes: await db.all('select * from notes order by id'),
      comments: await db.all('select * from comments order by id'),
      attachments: await db.all('select * from attachments order by id'),
      queue: await entries(db), review: await buried(db),
      state: coordinator.state, update: updater.state, installedVersion,
      schemaVersion: (await db.get<{ user_version: number }>('pragma user_version'))?.user_version,
      tables: (await db.all<{ name: string }>("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name")).map(row => row.name),
      // ⚠️ THE COLUMNS TOO, BECAUSE A TABLE LIST CANNOT SEE AN `alter table`.
      // V13 adds two columns and no table, and `pragma user_version` is
      // stamped whether or not its branch ran — so with only the two above, a
      // deleted migration branch left this scenario passing. See ./README.md.
      columns: (await db.all<{ table: string; name: string }>(
        `select m.name as "table", c.name as name from sqlite_master m join pragma_table_info(m.name) c
          where m.type = 'table' and m.name not like 'sqlite_%' order by m.name, c.cid`
      )).map(row => `${row.table}.${row.name}`),
    };
    default: throw new Error(`Unknown fixture action: ${method}`);
  }
}

process.on('message', async (message: { id: number; method: string; args: Record<string, any> }) => {
  try { process.send?.({ id: message.id, result: await handle(message.method, message.args) }); }
  catch (error) { process.send?.({ id: message.id, error: error instanceof Error ? error.message : 'fixture failure' }); }
});
process.send?.({ ready: true });
