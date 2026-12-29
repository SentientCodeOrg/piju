// The real thing, run by hand (plan §7 P4 "Integration"): the built collab/dist/collab.js
// as a child process, real @hocuspocus/provider clients, and the real Laravel over HTTP.
// Spike S3's harness (spike/collab-s3:spikes/collab-s3/test/), cut to what P4 adds.
//
//   node collab/build.mjs
//   php artisan serve --port=8731        # with COLLAB_* in .env and collab on (php artisan piju:editor)
//   E2E='{"laravel":"http://127.0.0.1:8731","token":"<a WRITE device token>","note":12}' \
//     node --no-warnings collab/__tests__/e2e.mjs
//
// The token is a bearer device token of a superadmin (or anyone, with --collab=on) who may
// edit note `note`; the note's body should be one short paragraph. Prints one line per check
// and exits non-zero on the first failure. Leaves the note's body as it found it.
import { HocuspocusProvider } from '@hocuspocus/provider';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import * as Y from 'yjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const fx = JSON.parse(process.env.E2E ?? '{}');
// COLLAB_* from the process environment first, the shared .env as the fallback.
const fromFile = Object.fromEntries(readFileSync(root + '.env', 'utf8').split('\n').filter((l) => /^COLLAB_[A-Z_]+=/.test(l)).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const env = { ...fromFile, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('COLLAB_'))) };
const PORT = 13721;
const ORIGIN = new URL(fx.laravel).origin;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, ms = 15000) {
  for (const end = Date.now() + ms; ; await sleep(50)) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout: ' + fn.toString().slice(0, 120));
  }
}

const check = (ok, what) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + what);
  if (!ok) process.exit(1);
};

async function internal(verb, body) {
  const r = await fetch(`${fx.laravel}/api/v1/internal/collab/${verb}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Collab-Secret': env.COLLAB_INTERNAL_SECRET }, body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

async function ticket() {
  const r = await fetch(`${fx.laravel}/api/v1/notes/${fx.note}/collab-ticket`, { method: 'POST', headers: { Authorization: 'Bearer ' + fx.token, Accept: 'application/json' } });
  const body = await r.json();
  if (!body.collab) throw new Error('no ticket: ' + JSON.stringify(body));
  return body;
}

function server() {
  const proc = spawn('node', ['--no-warnings', root + 'collab/dist/collab.js'], {
    env: { ...process.env, ...env, COLLAB_PORT: String(PORT), COLLAB_LARAVEL_URL: fx.laravel, COLLAB_ALLOWED_ORIGINS: ORIGIN },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const up = new Promise((r) => proc.stdout.on('data', (d) => String(d).includes('listening') && r()));
  return { proc, up };
}

function client(minted) {
  const doc = new Y.Doc();
  const WS = class extends WebSocket { constructor(u, p) { super(u, p, { headers: { Origin: ORIGIN } }) } };
  const provider = new HocuspocusProvider({ url: `ws://127.0.0.1:${PORT}/collab/`, name: minted.doc, document: doc, WebSocketPolyfill: WS, token: async () => (await ticket()).ticket });
  const text = () => doc.getXmlFragment('prosemirror').get(0).get(0);
  return { doc, provider, text };
}

const head = async (actor) => (await internal('head', { doc: 'note', id: fx.note, actor })).body;

const minted = await ticket();
const actor = JSON.parse(Buffer.from(minted.ticket.split('.')[0], 'base64url')).u;
const before = (await head(actor)).markdown;
let node = server();
await node.up;

const a = client(minted);
await until(() => a.provider.isSynced);
check(true, `synced ${minted.doc} as ${minted.role}`);

a.text().insert(a.text().length, ' zanzibarword');
await until(async () => (await head(actor)).markdown?.endsWith('zanzibarword'));
check(true, 'a typed word reached the column through a store');

a.text().delete(a.text().length - ' zanzibarword'.length, ' zanzibarword'.length);
await until(async () => (await head(actor)).markdown === before.trim());
a.provider.destroy();
await sleep(500);
const state = Buffer.from((await internal('load', { doc: 'note', id: fx.note, actor, schema: 1 })).body.state ?? '', 'base64');
check(state.length > 0, `the room stored a state (${state.length} B)`);
check(!state.toString('latin1').includes('zanzibar'), 'erasure: a word typed, stored and deleted is absent from the STORED state');

node.proc.kill('SIGTERM');
await new Promise((r) => node.proc.on('exit', r));
node = server();
await node.up;
const b = client(await ticket());
await until(() => b.provider.isSynced);
check(b.text().toString() === a.text().toString(), 'a restart loads the stored state: one copy of the text');
b.provider.destroy();
node.proc.kill('SIGTERM');
