import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';

// Synthetic test-only credential. Never use an account, production host, vault,
// or signed release channel in this fixture.
export const FIXTURE_TOKEN = `1|${'FixtureCredential'.repeat(3)}`;
export const FIXTURE_CODE = 'a'.repeat(64);

export async function apiFixture() {
  const captured = JSON.parse(readFileSync(new URL('../../../packages/core/wire/fixtures/api/sync-first.json', import.meta.url), 'utf8'));
  const page = {
    ...captured.body, blocks: [], reset: false, more: false, cursor: 'fixture-cursor',
    // One file on task 1, deletable — the offline-restart acceptance check's
    // own row. `attachments` carries no `updated_at`; the whole set is sent
    // every pull, so splicing it out below is the only removal this needs.
    attachments: [{
      id: 950, task_id: 1, filename: 'plan-1.pdf', original_name: 'Floor plan.pdf',
      mime_type: 'application/pdf', size_bytes: 1500, created_at: '2026-09-20T09:00:00Z',
      viewer_can_delete: true,
    }],
  };
  const replay = new Map<string, unknown>();
  let notifyDownload: (() => void) | undefined;
  let notifyCommit: (() => void) | undefined;
  const downloadStarted = new Promise<void>(resolve => { notifyDownload = resolve; });
  const committed = new Promise<void>(resolve => { notifyCommit = resolve; });
  let challenge = '';
  let exchanged = false;
  let appliedBlocks = 0;
  let appliedNotes = 0;
  let appliedComments = 0;
  const state = {
    membership: true, revoked: false, conflict: false,
    interruptDownload: true, failDownload: false, loseCommandResponse: false,
    commandRequests: 0, appliedCreates: 0,
    waitForDownload: () => downloadStarted,
    waitForCommit: () => committed,
  };
  const server = createServer(async (request, response) => {
    const send = (status: number, body: unknown, headers = {}) => {
      response.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      response.end(JSON.stringify(body));
    };
    try {
      const url = new URL(request.url!, 'http://localhost');
      if (url.pathname === '/login/app') { challenge = url.searchParams.get('code_challenge') ?? ''; send(200, {}); return; }
      if (url.pathname === '/api/v1/tokens/exchange') {
        let text = ''; for await (const chunk of request) text += chunk;
        const body = JSON.parse(text);
        if (exchanged || body.code !== FIXTURE_CODE || !challenge ||
            createHash('sha256').update(body.code_verifier).digest('base64url') !== challenge ||
            body.device_name !== 'PiJu Desktop') { send(422, { success: false }); return; }
        exchanged = true;
        send(200, { success: true, token: FIXTURE_TOKEN }); return;
      }
      if (url.pathname === '/test-update') { send(200, { version: '0.2.0' }); return; }
      if (url.pathname === '/test-archive') {
        notifyDownload?.();
        if (state.failDownload) { send(503, {}); return; }
        if (state.interruptDownload) { response.writeHead(200); response.write('partial'); return; }
        response.end('fixture-complete-archive'); return;
      }
      if (state.revoked || request.headers.authorization !== `Bearer ${FIXTURE_TOKEN}`) { send(401, {}); return; }
      if (url.pathname === '/api/v1/workspaces') {
        send(200, { workspaces: state.membership ? [{ id: 1, name: 'Fixture', is_default: true }] : [] }); return;
      }
      if (url.pathname === '/api/v1/appearance') { send(200, { appearance: { theme: 'system', accent: 'indigo' } }); return; }
      if (request.headers['x-tenant-id'] !== '1' || !state.membership) { send(403, {}); return; }
      if (url.pathname === '/api/v1/people') { send(200, { me: { id: 1, name: 'Fixture', initials: 'F' }, people: [] }); return; }
      if (url.pathname === '/api/v1/tasks/sync') { send(200, page, { 'X-Tenant-Id': '1' }); return; }
      if (url.pathname === '/api/v1/tasks/commands') {
        state.commandRequests += 1;
        let text = ''; for await (const chunk of request) text += chunk;
        const key = String(request.headers['x-idempotency-key'] ?? '');
        if (!key) { send(400, {}); return; }
        if (replay.has(key)) { send(200, replay.get(key), { 'X-Idempotent-Replay': '1' }); return; }
        const { commands } = JSON.parse(text);
        const minted = new Map<string, number>();
        const results = commands.map((command: { id: string; type: string; temp_id?: string; args: Record<string, unknown> }) => {
          if (state.conflict) return { id: command.id, type: command.type, status: 'error', error: { code: 'conflict', message: 'Changed elsewhere', http_status: 409 } };
          if (command.type === 'task.create') {
            const id = 800 + state.appliedCreates++;
            minted.set(command.temp_id!, id);
            page.tasks.push({ ...page.tasks[0], id, title: command.args.title, client_token: command.args.client_token });
          } else if (command.type === 'task.complete') {
            const id = typeof command.args.task_id === 'string' ? minted.get(command.args.task_id) : command.args.task_id;
            const task = page.tasks.find((row: { id: number }) => row.id === id);
            if (!task) throw new Error('invalid fixture task reference');
            task.completed_at = '2026-09-20T10:00:00Z';
          } else if (command.type === 'block.create') {
            const id = 900 + appliedBlocks++;
            page.blocks.push({
              id, task_id: command.args.task_id ?? null, title: command.args.title ?? null,
              block_date: command.args.block_date, start_time: command.args.start_time,
              duration_minutes: command.args.duration_minutes, completed_at: null,
            });
            return { id: command.id, type: command.type, status: 'ok', data: { block_id: id } };
          } else if (command.type === 'block.move') {
            const block = page.blocks.find((row: { id: number }) => row.id === command.args.block_id);
            if (!block) throw new Error('invalid fixture block reference');
            block.block_date = command.args.block_date;
            block.start_time = command.args.start_time;
          } else if (command.type === 'note.create') {
            // Idempotent through `client_token`, like the server's own
            // `uq_notes_client_token`: a replayed create answers with the note
            // the first attempt wrote rather than making a second.
            const seen = page.notes.find((row: { client_token?: string }) => row.client_token === command.args.client_token);
            const id = seen ? seen.id : 1000 + appliedNotes++;
            if (!seen) {
              page.notes.push({
                id, space_id: command.args.space_id, folder_id: command.args.folder_id ?? null,
                title: command.args.title, body: command.args.body ?? null, rank: 'a',
                pinned_at: null, updated_at: '2026-09-20T10:00:00Z',
                client_token: command.args.client_token,
              });
            }
            return { id: command.id, type: command.type, status: 'ok', data: { note_id: id } };
          } else if (command.type === 'note.update') {
            const note = page.notes.find((row: { id: number }) => row.id === command.args.note_id);
            if (!note) throw new Error('invalid fixture note reference');
            if ('title' in command.args) note.title = command.args.title;
            if ('body' in command.args) note.body = command.args.body;
            return { id: command.id, type: command.type, status: 'ok', data: { note_id: note.id } };
          } else if (command.type === 'note.delete') {
            const at = page.notes.findIndex((row: { id: number }) => row.id === command.args.note_id);
            // Replay-safe the way the server is: `Note::visibleTo()` excludes
            // trashed rows, so a second application answers 404 rather than
            // repeating the first answer.
            if (at < 0) return { id: command.id, type: command.type, status: 'error', error: { code: 'not_found', message: 'Gone', http_status: 404 } };
            page.notes.splice(at, 1);
            page.tombstones = { ...page.tombstones, note: [...(page.tombstones.note ?? []), command.args.note_id] };
            return { id: command.id, type: command.type, status: 'ok', data: { note_id: command.args.note_id } };
          } else if (command.type === 'comment.create') {
            const id = 1100 + appliedComments++;
            page.comments.push({
              id, task_id: command.args.task_id, user_id: 1, body: command.args.body,
              created_at: '2026-09-20T10:00:00Z', edited_at: null,
            });
            return { id: command.id, type: command.type, status: 'ok', data: { comment_id: id, task_id: command.args.task_id } };
          } else if (command.type === 'comment.update') {
            const comment = page.comments.find((row: { id: number }) => row.id === command.args.comment_id);
            if (!comment) throw new Error('invalid fixture comment reference');
            comment.body = command.args.body;
            // ⚠️ THE SERVER'S OWN STAMP, NOT THE DEVICE'S. The fixture's
            // coordinator clock is pinned to this same instant elsewhere
            // (`process.ts`), but `editComment` sends no `now` and so takes
            // `Date.now()` — the real wall clock, whatever it is when this
            // suite runs. Answering with a fixed, different string is what
            // lets the acceptance test tell "drawn from the pull" apart from
            // "never left the local overlay's own guess".
            comment.edited_at = '2026-09-20T10:00:00Z';
            return { id: command.id, type: command.type, status: 'ok', data: { comment_id: comment.id, task_id: comment.task_id, edited_at: comment.edited_at } };
          } else if (command.type === 'comment.delete') {
            const at = page.comments.findIndex((row: { id: number }) => row.id === command.args.comment_id);
            // Replay-safe the way `note.delete` is above: a second application
            // finds nothing and answers 404 rather than repeating the first.
            if (at < 0) return { id: command.id, type: command.type, status: 'error', error: { code: 'not_found', message: 'Gone', http_status: 404 } };
            const [gone] = page.comments.splice(at, 1);
            page.tombstones = { ...page.tombstones, comment: [...(page.tombstones.comment ?? []), command.args.comment_id] };
            return { id: command.id, type: command.type, status: 'ok', data: { comment_id: command.args.comment_id, task_id: gone.task_id } };
          } else if (command.type === 'attachment.delete') {
            const at = page.attachments.findIndex((row: { id: number }) => row.id === command.args.attachment_id);
            // Replay-safe like note.delete/comment.delete above — but no
            // tombstone: `attachments` has no `updated_at` or `deleted_at`,
            // so the next pull's smaller whole set IS the removal.
            if (at < 0) return { id: command.id, type: command.type, status: 'error', error: { code: 'not_found', message: 'Gone', http_status: 404 } };
            const [gone] = page.attachments.splice(at, 1);
            return { id: command.id, type: command.type, status: 'ok', data: { attachment_id: command.args.attachment_id, task_id: gone.task_id } };
          } else throw new Error(`unimplemented fixture command: ${command.type}`);
          return { id: command.id, type: command.type, status: 'ok', temp_id: command.temp_id, data: { task_id: minted.get(command.temp_id!) ?? command.args.task_id } };
        });
        const body = { success: true, results };
        replay.set(key, body);
        notifyCommit?.();
        if (!state.loseCommandResponse) send(200, body);
        return;
      }
      send(404, {});
    } catch { send(500, { error: 'fixture protocol failure' }); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('fixture did not bind');
  return Object.assign(state, {
    url: `http://127.0.0.1:${address.port}`,
    async close() { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); },
  });
}
