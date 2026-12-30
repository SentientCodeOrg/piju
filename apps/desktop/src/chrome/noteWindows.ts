/**
 * A note in a native window of its own — a note link's "Open" on the desktop,
 * so main never leaves what it shows (owner, 2026-10-01). Main's side.
 *
 * `taskWindows.ts`'s rules (D4 of the post-its plan): main owns the database,
 * so the window (`noteWindow.tsx`, label `note-<tenant>-<id>`, `n<id>` for a
 * note not yet sent) is PUSHED the note (`note:content`) after every change
 * here, and everything its pane asks or writes comes back as a `note:call`
 * through Rust's `note_emit`, which stamps the window's own pair. A write is
 * main's own queued command; a command or a request naming another note than
 * the window's is refused.
 *
 * Never two editors of one note (D6): a window opening takes the note's
 * post-it down, a post-it opening takes the window down (`PostIts.ts`), and
 * main's Notes pane opening on it closes the window, flushed. A link to the
 * note main's pane already shows opens nothing new.
 */

import { invoke, isTauri } from '@tauri-apps/api/core';
import { refreshEditor } from '../live/editor';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useRef } from 'react';
import type { Db } from '@piju/core/store/db';
import type { AttachmentRow, Transport } from '@piju/core/wire/types';
import type { Pickable } from '@piju/core/wire/attachments';
import { onNoteAdopted } from '@piju/core/store/apply';
import { allNotes, noteFoldersFor } from '@piju/core/view/allNotes';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import type { DesktopCommand } from '../actions/commands';
import { onLookChange, publishedLook } from '../look';
import { pickAttachmentFile } from '../platform/attachments';
import { beforeQuit } from '../platform/quit';
import { follow } from '../rich/links';
import { readProse, type DesktopProse } from '../rich/ProseHtml';
import { readNote } from '../screens/localProjection';
import { desktopLocale } from '../screens/workLabels';
import { putDownPostIt } from '../views/PostIts';
import { writeFreshNote, type FreshNote } from '../views/Notes';
import type { TaskRef } from '../views/shared';
import { WINDOW_WAIT_MS } from './taskWindows';
import { outboxDrained } from '../live/room';

interface NoteRef { tenantId: number; spaceId: number; id: number }

export interface NoteWindowHost {
  db: Db;
  online: boolean;
  /** Writes held (a parked sync): the window's pane is read-only, as main's is. */
  locked: boolean;
  /** Redraws with every local write and pull — the push's trigger. */
  revision: number;
  /** The pulls alone — what the backlinks are re-read by (`readNote`). */
  pulled: number;
  transport?: Transport;
  /** The note main's own Notes pane is writing: its window comes down, flushed. */
  editing: { tenantId: number; id: number } | null;
  command(command: DesktopCommand): Promise<string | null>;
  openTask(task: TaskRef): void;
  openPostIt(note: NoteRef): void;
  /** A file into a note's prose (A1); absent, the window's box offers none. */
  uploadToNote?(tenantId: number, noteId: number, file: Pickable): Promise<AttachmentRow>;
}

interface Entry {
  /** The pair the window was opened as — its label's, for good. */
  key: { tenant: number; id: number };
  /** The note now: a note made offline follows its server id, and a forked one its copy (notes D3); the label stays. */
  id: number;
  /** Every id it had before `id`: its pane's leaving saves still name one, and land on `id`. */
  was?: number[];
  sent: string;
  seq: number;
  asked: boolean;
  prose: DesktopProse | null;
  /** Asked for, its post-it still coming down: no window yet, and a post-it opening now cancels it. */
  pending?: boolean;
  closing?: Promise<void>;
  done?(): void;
  flushed?(): void;
}

const windows = new Map<string, Entry>();
let host: { current: NoteWindowHost } | null = null;
let hostDb: Db | null = null;
let wired = false;

export const noteWindowLabel = (tenant: number, id: number): string => `note-${tenant}-${id < 0 ? `n${-id}` : id}`;

const find = (tenant: number, id: number) => [...windows].find(([, entry]) => entry.key.tenant === tenant && entry.id === id && !entry.closing);

function showMain(): void {
  const main = getCurrentWindow();
  void main.show().then(() => main.setFocus()).catch(() => {});
}

/**
 * Open the note in its own window, or raise the one it is in; its post-it comes down first.
 * The one door every opener goes through: a note main's Notes pane is writing stays there,
 * and main comes forward instead — never two editors of one note (D6).
 */
export async function openNoteWindow(note: { tenantId: number; id: number }): Promise<void> {
  wire();
  const editing = host?.current.editing;
  if (editing?.tenantId === note.tenantId && editing.id === note.id) { showMain(); return; }
  const leaving = [...windows.values()].find(entry => entry.closing && entry.key.tenant === note.tenantId && entry.id === note.id);
  if (leaving) await leaving.closing;
  const found = find(note.tenantId, note.id);
  // Already on its way (its post-it still coming down): that call opens it.
  if (found?.[1].pending) return;
  const key = found ? found[1].key : { tenant: note.tenantId, id: note.id };
  const label = found ? found[0] : noteWindowLabel(key.tenant, key.id);
  if (!found) {
    // A fork's copy still holds this label (its window opened as the original, D3): it comes down first, flushed.
    const holder = windows.get(label);
    if (holder && holder.id !== note.id) await close(label);
    if (windows.has(label)) return;
    // Pending BEFORE the wait: a post-it opening meanwhile sees it, and cancels it (`closeNoteWindowOf`).
    const entry: Entry = { key, id: note.id, sent: '', seq: 0, asked: false, prose: null, pending: true };
    windows.set(label, entry);
    await putDownPostIt(note.id);
    if (windows.get(label) !== entry) return;
    entry.pending = false;
  }
  try {
    await refreshEditor();
    await invoke('note_open', { tenant: key.tenant, id: key.id });
  } catch (error) {
    if (!found) windows.delete(label);
    console.error('The note window did not open:', error);
  }
}

/** Main's word to one window to close: its last writes are answered until its `note:closed`. */
function close(label: string): Promise<void> {
  const entry = windows.get(label);
  if (!entry) return Promise.resolve();
  if (entry.pending) { windows.delete(label); return Promise.resolve(); }
  entry.closing ??= new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); if (windows.get(label) === entry) windows.delete(label); resolve(); };
    const timer = setTimeout(done, WINDOW_WAIT_MS);
    entry.done = done;
    emitTo(label, 'note:close', {}).catch(done);
  });
  return entry.closing;
}

/** The note's window, if one is up, closed with its last writes in — a post-it of it is opening (D6). */
export function closeNoteWindowOf(id: number): Promise<void> {
  return Promise.all([...windows].filter(([, entry]) => entry.id === id).map(([label]) => close(label))).then(() => undefined);
}

/** Every note window closed — before a sign-out or a profile switch paints its loading screen. */
export function closeNoteWindows(): Promise<void> {
  return Promise.all([...windows.keys()].map(close)).then(() => undefined);
}

function flushNoteWindows(): Promise<void> {
  return Promise.all([...windows].filter(([, entry]) => !entry.pending).map(([label, entry]) => new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); if (entry.flushed === done) entry.flushed = undefined; resolve(); };
    const timer = setTimeout(done, WINDOW_WAIT_MS);
    entry.flushed = done;
    emitTo(label, 'note:flush', {}).catch(done);
  }))).then(() => undefined);
}

/** The note as it now is, to its window — or the window closed, the note gone. Only what changed is sent, unless asked. */
async function push(label: string): Promise<void> {
  const entry = windows.get(label);
  const owner = host;
  if (!entry || entry.closing || entry.pending || !owner) return;
  const seq = ++entry.seq;
  const at = owner.current;
  const tenantId = entry.key.tenant;
  const read = async () => {
    const row = await at.db.get<{ space_id: number }>('select space_id from notes where tenant_id = ? and id = ?', [tenantId, entry.id]);
    if (!row) return null;
    const scope = { tenantId, spaceId: Number(row.space_id) };
    const [selected, data, folders, prose] = await Promise.all([
      readNote(at.db, tenantId, scope.spaceId, entry.id, at.pulled), allNotes(at.db, scope), noteFoldersFor(at.db, scope), readProse(at.db, tenantId, scope.spaceId, entry.id),
    ]);
    return selected && { selected, data, folders, prose };
  };
  const got = await read().catch(() => undefined);
  if (got === undefined || windows.get(label) !== entry || host !== owner || seq !== entry.seq) return;
  if (got === null) { void close(label); return; }
  entry.prose = got.prose;
  const content = {
    selected: got.selected, data: got.data, folders: got.folders, people: got.prose.people, wiki: [...got.prose.wiki],
    online: at.online, locked: at.locked, look: publishedLook(),
  };
  const json = JSON.stringify(content);
  if (!entry.asked && json === entry.sent) return;
  entry.sent = json;
  entry.asked = false;
  await emitTo(label, 'note:content', content).catch(() => {});
}

function pushAll(): void {
  for (const label of windows.keys()) void push(label);
}

function refuse(): never {
  throw new Error(taskDetailLabels(desktopLocale()).saveFailed);
}

/** The pane's own share requests and its presence ping (D5), for this note alone. */
const SHARE_PATH = (id: number) => new RegExp(`^/api/v1/notes/${id}/(share(/regenerate|/delete)?|presence)$`);
/** "Report", about this note and no other. */
const reportsThis = (asked: Parameters<Transport>[0], id: number) => {
  const body = asked.body as { kind?: unknown; id?: unknown } | undefined;
  return asked.method === 'POST' && asked.path === '/api/v1/content-reports' && body?.kind === 'note' && body.id === id;
};

type Method = (at: NoteWindowHost, label: string, entry: Entry, args: unknown[]) => unknown;

/** What a note window may ask of main; anything else it names is dropped. */
const METHODS: Record<string, Method> = {
  command: (at, _label, entry, [command]) => {
    const asked = command as (DesktopCommand & { noteId?: number }) | undefined;
    if (asked?.tenantId !== entry.key.tenant || !['note.update', 'note.pin', 'note.delete'].includes(asked.type)) refuse();
    if (asked.noteId !== entry.id && !(asked.type === 'note.update' && entry.was?.includes(asked.noteId!))) refuse();
    return at.command({ ...asked, noteId: entry.id } as DesktopCommand);
  },
  links: (_at, _label, entry, [query, exclude]) => entry.prose?.links(String(query), exclude === undefined ? undefined : Number(exclude)) ?? [],
  // An `/attachments/N/preview` image in the prose (`rich/images.ts`), read as this window's workspace.
  image: (_at, _label, entry, [id]) => entry.prose?.image?.(Number(id)) ?? null,
  // An in-app link in the prose: where main sends every other one — a note to its own window, a task as main opens one.
  link: (_at, _label, _entry, [kind, id]) => {
    follow(kind === 'task' ? `/t/${Number(id)}` : `/notes/${Number(id)}/open`);
    if (kind === 'task') showMain();
  },
  // "Linked from": a task opened by its own workspace, in main.
  openTask: (at, _label, entry, [taskId]) => { at.openTask({ tenantId: entry.key.tenant, taskId: Number(taskId) }); showMain(); },
  // "Open as post-it", on this note or one it links to: that note's window comes down first.
  postit: async (at, _label, entry, [id]) => {
    const note = await at.db.get<{ space_id: number }>('select space_id from notes where tenant_id = ? and id = ?', [entry.key.tenant, Number(id)]);
    if (!note) return;
    await closeNoteWindowOf(Number(id));
    at.openPostIt({ tenantId: entry.key.tenant, spaceId: Number(note.space_id), id: Number(id) });
  },
  transport: async (at, _label, entry, [request]) => {
    const asked = request as Parameters<Transport>[0] | undefined;
    if (!at.transport || !asked || !['GET', 'POST'].includes(asked.method) || !(SHARE_PATH(entry.id).test(asked.path) || reportsThis(asked, entry.id))) refuse();
    const answer = await at.transport(asked);
    return { status: answer.status, body: answer.body };
  },
  // The note box's `/` Image and Attach (A1): main picks, main uploads — into THIS note only.
  pickUpload: async (at, _label, entry) => {
    if (!at.uploadToNote || !at.online || entry.id <= 0) refuse();
    // Image with a non-picture is still uploaded: the note's editor links it.
    const picked = await pickAttachmentFile().catch(() => null);
    if (!picked) return null;
    const row = await at.uploadToNote(entry.key.tenant, entry.id, picked);
    return { id: row.id, name: row.original_name ?? picked.name };
  },
  // D5: somebody else's newer save of THIS note, into the store as a pull writes it — then pushed back.
  fresh: async (at, label, entry, [note]) => {
    const fresh = note as FreshNote | undefined;
    if (fresh?.tenantId !== entry.key.tenant || fresh.id !== entry.id) refuse();
    const took = await writeFreshNote(at.db, fresh);
    if (took) void push(label);
    return took;
  },
  // P5: nothing of THIS note left in the outbox, so its window may join the live room (inside the 6 s answer).
  drained: (at, _label, entry) => outboxDrained(at.db, entry.key.tenant, 'note', entry.id, 5_000),
  // `note:flush` answered: its last writes are in.
  flushed: (_at, _label, entry) => { entry.flushed?.(); },
};

interface Call { tenant: number; id: number; method: string; args: unknown[]; nonce: number }

async function answer({ tenant, id, method, args, nonce }: Call): Promise<void> {
  const label = noteWindowLabel(Number(tenant), Number(id));
  const entry = windows.get(label);
  if (!entry || !Object.hasOwn(METHODS, method)) return;
  try {
    if (!host) throw new Error('');
    const value = await METHODS[method](host.current, label, entry, Array.isArray(args) ? args : []);
    await emitTo(label, 'note:reply', { nonce, value: value ?? null });
  } catch (error) {
    await emitTo(label, 'note:reply', { nonce, error: error instanceof Error ? error.message : String(error) }).catch(() => {});
  }
}

function wire(): void {
  if (wired || !isTauri()) return;
  wired = true;
  const label = (payload: { tenant?: unknown; id?: unknown }) => noteWindowLabel(Number(payload?.tenant), Number(payload?.id));
  void Promise.all([
    listen<{ tenant: number; id: number }>('note:ask', ({ payload }) => {
      const entry = windows.get(label(payload));
      if (!entry) return;
      entry.asked = true;
      return push(label(payload));
    }),
    listen<Call>('note:call', ({ payload }) => answer(payload)),
    listen<{ tenant: number; id: number }>('note:closed', ({ payload }) => {
      const name = label(payload);
      const entry = windows.get(name);
      if (!entry) return;
      windows.delete(name);
      entry.done?.();
    }),
  ]).catch(error => { console.error('Note windows are not wired:', error); });
  beforeQuit(flushNoteWindows);
  onLookChange(pushAll);
  onNoteAdopted((tenantId, local, real) => {
    for (const [label, entry] of windows) {
      if (entry.key.tenant !== tenantId || entry.id !== local) continue;
      entry.was = [...(entry.was ?? []), local];
      entry.id = real;
      // A positive id forked (an adoption's is negative): the window says so, as main's pane does.
      if (local > 0) void emitTo(label, 'note:forked', {}).catch(() => {});
    }
  });
}

/** Main's side, for one signed-in profile: every open window is answered from `host`, and re-sent what changed. */
export function useNoteWindows(next: NoteWindowHost): void {
  const live = useRef(next);
  live.current = next;
  useEffect(() => {
    wire();
    if (hostDb !== null && hostDb !== next.db) void closeNoteWindows();
    hostDb = next.db;
    const mine = { get current() { return live.current; } };
    host = mine;
    for (const entry of windows.values()) entry.sent = '';
    return () => { if (host === mine) host = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next.db]);
  useEffect(pushAll, [next.db, next.revision, next.online, next.locked]);
  const editing = next.editing;
  useEffect(() => { if (editing) void closeNoteWindowOf(editing.id); }, [editing?.tenantId, editing?.id]);
}
