/**
 * The drawer's Centred layout on the desktop: a task in a native window of
 * its own (owner, 2026-09-25) — main's side. The web keeps its centred modal.
 *
 * The post-its' rules (`dev-docs/2026-09-24-desktop-post-its.md`, D4): main
 * owns the database, so the window (`taskWindow.tsx`, label
 * `task-<tenant>-<id>`, `n<id>` for a task not yet sent) is PUSHED the task's
 * projection (`task:content`, sent to its label alone) after every change
 * here — a sync, an edit in main — and everything its drawer asks or writes
 * comes back as a `task:call` through Rust's `task_emit`, which stamps the
 * window's own pair. A write is main's own queued command, so offline and
 * sync behave as in main. A call is dropped unless its window is open here;
 * a command, row read or file naming another workspace than the window's is
 * refused, a POST only goes to the drawer's own four paths, and a board
 * removal is answered only for the one the window was shown.
 *
 * One window per task (a second open focuses it; one still closing is waited
 * for, then opened afresh). Closed by main when the task is gone (a delete
 * here or a pull), and before a sign-out or profile switch paints its
 * loading screen (`session/runtime.ts`); by the reader with ⌘W, Escape or
 * the ✕, handing main its unsent words as the drawer's draft. A quit or a
 * language switch only FLUSHES them — their last writes land, the windows
 * stay. Not restored at the next launch. Files dropped on one are read by
 * Rust (never a path from the webview) and arrive here as `task:dropped`.
 */

import { invoke, isTauri } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useRef } from 'react';
import type { Db } from '@piju/core/store/db';
import type { AttachmentRow, Transport } from '@piju/core/wire/types';
import { AttachmentError, type Pickable } from '@piju/core/wire/attachments';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { readStoredPlace } from '../../../../resources/js/web/app/task/place';
import { t } from '../../../../resources/js/lang/store.js';
import { createRowPort, type RowPort } from '../actions/rowMenuPort';
import type { DesktopCommand } from '../actions/commands';
import { onLookChange, publishedLook } from '../look';
import { base64FromBytes, pickableFrom, pickAttachmentFile, type OpenLabels } from '../platform/attachments';
import { beforeQuit } from '../platform/quit';
import { readProse, type DesktopProse } from '../rich/ProseHtml';
import { sameTask, taskProjection, type TaskProjection } from '../screens/localProjection';
import { desktopLocale } from '../screens/workLabels';
import type { TaskDraft } from '../views/DesktopTaskPanel';
import { DRAWER_PLACE_KEY } from '../views/DrawerFrame';
import { forceBlobType, PREVIEW_SIZE_CAP_BYTES, THUMBNAIL_SIZE_CAP_BYTES } from '../views/filePreviewHost';
import type { MadeRef } from '../views/MineRowMenu';
import { plural, type TaskRef } from '../views/shared';
import { livePort } from '../live/socket';
import { EDITING, TYPING, whisperPayload } from '@piju/core/wire/live';
import { openNoteWindow } from './noteWindows';
import { refreshEditor } from '../live/editor';
import { outboxDrained } from '../live/room';
import { writeFreshTask, type FreshTask } from '@piju/core/store/freshNote';
import { onForkKept } from '@piju/core/store/queue';

/** Where the window hands the task back to main: beside the list, or its page. */
export type MainPlace = 'split' | 'side' | 'page';

/** How long main waits for a window to flush or close — a dead webview's backstop; Rust's quit backstop reads it (`lib.rs`). */
export const WINDOW_WAIT_MS = 8_000;

/** The drawer's own POSTs (`DesktopTaskPanel`'s `viaPath`): the timer, a comment's pin or report, a time block done. */
const POST_PATHS = /^(timer\/(stop|discard)|comments\/\d+\/pin|blocks\/\d+\/complete|content-reports)$/;

export interface TaskWindowHost {
  db: Db;
  today: string;
  clock: '24h' | '12h';
  online: boolean;
  syncing: boolean;
  /** Writes held (a parked sync): the window's drawer is read-only, as main's is. */
  locked: boolean;
  /** Redraws with every local write and pull — the push's trigger. */
  revision: number;
  transport?: Transport;
  attachments?: {
    upload(tenantId: number, taskId: number, file: Pickable): Promise<AttachmentRow>;
    open(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<void>;
    previewBlob?(tenantId: number, attachment: { id: number; name: string }, labels: OpenLabels): Promise<Blob>;
    cachePreviewAsset?(attachmentId: number, name: string, blob: Blob): Promise<string>;
    workspaceImage?(url: string, tenantId?: number): Promise<string | null>;
  };
  /** Main's quiet admission: null when queued, else the refusal's words. */
  command(command: DesktopCommand): Promise<string | null>;
  /** A write outside the queue's admission landed (an upload): redraw, and wake the sync. */
  changed(): void;
  openTask(task: TaskRef): void;
  openFocus(task: TaskRef): void;
  openNote(note: { tenantId: number; spaceId: number; id: number }): void;
  openPostIt(note: { tenantId: number; spaceId: number; id: number }): void;
  openSpace(tenantId: number, spaceId: number): void;
  openMine(): void;
  onMade(made: MadeRef): void;
  answerUnlink(deadId: number, remove: boolean): Promise<void> | void;
  /** The task back in main, as the window's layout menu chose. */
  place(task: TaskRef, where: MainPlace): void;
  draft(task: TaskRef): TaskDraft | undefined;
  keepDraft(task: TaskRef, draft: TaskDraft): void;
}

interface Entry {
  ref: TaskRef;
  /** The pair the window was opened as — its label's, for good. */
  key: { tenant: number; id: number };
  sent: string;
  /** The last projection sent: what a board removal's answer and a handed draft are checked against. */
  last: TaskProjection | null;
  /** Each push's number: an older read that lands after a newer one is dropped. */
  seq: number;
  /** The window asked: the next push that lands sends whatever it has, with the draft. */
  asked: boolean;
  prose: DesktopProse | null;
  port: RowPort | null;
  /** The last previewed file's bytes — what the PDF cache writes, never sent back by the window. */
  preview: { id: number; blob: Blob } | null;
  /** Stops this window's watch of its board's whispers (`liveWatch`). */
  unwatch?: () => void;
  /** Main asked it to close; resolved on its `task:closed`. */
  closing?: Promise<void>;
  done?(): void;
  flushed?(): void;
}

const windows = new Map<string, Entry>();
let trayWindow: string | null = null;
let trayOpening: Promise<void> = Promise.resolve();
/** The signed-in profile's screen, read at call time — `null` while none is mounted. */
let host: { current: TaskWindowHost } | null = null;
/** The database the last host answered from: another one's windows are closed. */
let hostDb: Db | null = null;
let wired = false;

export const taskWindowLabel = (tenant: number, id: number): string => `task-${tenant}-${id < 0 ? `n${-id}` : id}`;

/** Centred is chosen, and this is the desktop: the task opens in its own window, never main's drawer. */
export function detachedCentre(): boolean {
  return isTauri() && readStoredPlace(DRAWER_PLACE_KEY) === 'centre';
}

function showMain(): void {
  const main = getCurrentWindow();
  void main.show().then(() => main.setFocus()).catch(() => {});
}

/** Open the task in its own window, or raise the one it is in — one still closing is waited for, then opened afresh. */
export async function openTaskWindow(ref: TaskRef): Promise<void> {
  wire();
  const leaving = [...windows.values()].find(entry => entry.closing && sameTask(entry.ref, ref));
  if (leaving) await leaving.closing;
  const found = [...windows].find(([, entry]) => !entry.closing && sameTask(entry.ref, ref));
  const key = found ? found[1].key : { tenant: ref.tenantId, id: ref.taskId };
  const label = found ? found[0] : taskWindowLabel(key.tenant, key.id);
  if (!found) {
    const entry: Entry = { ref, key, sent: '', last: null, seq: 0, asked: false, prose: null, port: null, preview: null };
    windows.set(label, entry);
    // A window that dies without its `task:closed` (a crashed webview) must not keep its board joined.
    const gone = listen('tauri://destroyed', () => {
      entry.unwatch?.();
      entry.unwatch = undefined;
      void gone.then(stop => stop?.());
    }, { target: label }).catch(() => undefined);
  }
  try {
    await refreshEditor();
    await invoke('task_open', { tenant: key.tenant, id: key.id });
  } catch (error) {
    if (!found) windows.delete(label);
    console.error('The task window did not open:', error);
  }
}

/** Tray clicks keep one task window: close its previous task before opening the next. */
export function openTrayTaskWindow(ref: TaskRef): Promise<void> {
  trayOpening = trayOpening.catch(() => {}).then(async () => {
    const next = taskWindowLabel(ref.tenantId, ref.taskId);
    if (trayWindow && trayWindow !== next) await close(trayWindow);
    trayWindow = next;
    await openTaskWindow(ref);
  });
  return trayOpening;
}

/** Main's word to one window to close: its last writes are answered until its `task:closed`. */
function close(label: string): Promise<void> {
  const entry = windows.get(label);
  if (!entry) return Promise.resolve();
  entry.closing ??= new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); if (windows.get(label) === entry) windows.delete(label); entry.unwatch?.(); resolve(); };
    const timer = setTimeout(done, WINDOW_WAIT_MS);
    entry.done = done;
    emitTo(label, 'task:close', {}).catch(done);
  });
  return entry.closing;
}

/** Every task window closed — before a sign-out or a profile switch paints its loading screen. */
export function closeTaskWindows(): Promise<void> {
  trayWindow = null;
  return Promise.all([...windows.keys()].map(close)).then(() => undefined);
}

/** Every window's last writes in main's queue, the windows left up — a quit, a language switch (`beforeQuit`). */
function flushTaskWindows(): Promise<void> {
  return Promise.all([...windows].map(([label, entry]) => new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); if (entry.flushed === done) entry.flushed = undefined; resolve(); };
    const timer = setTimeout(done, WINDOW_WAIT_MS);
    entry.flushed = done;
    emitTo(label, 'task:flush', {}).catch(done);
  }))).then(() => undefined);
}

/** The task as it now is, to its window — or the window closed, the task gone. Only what changed is sent, unless asked. */
async function push(label: string): Promise<void> {
  const entry = windows.get(label);
  const owner = host;
  if (!entry || entry.closing || !owner) return;
  const seq = ++entry.seq;
  const at = owner.current;
  const projection = await taskProjection(at.db, entry.ref, at.today, at.clock).catch(() => undefined);
  if (projection === undefined || windows.get(label) !== entry || host !== owner || seq !== entry.seq) return;
  if (projection.data === null) { void close(label); return; }
  const prose = await readProse(at.db, projection.data.card.tenantId, projection.data.card.spaceId);
  if (windows.get(label) !== entry || host !== owner || seq !== entry.seq) return;
  // A task made offline follows its server id; the window keeps its label.
  entry.ref = { ...entry.ref, taskId: projection.data.card.id };
  entry.prose = prose;
  entry.last = projection;
  const content = {
    projection, people: prose.people, wiki: [...prose.wiki],
    today: at.today, online: at.online, syncing: at.syncing, locked: at.locked, look: publishedLook(),
  };
  const json = JSON.stringify(content);
  const asked = entry.asked;
  if (!asked && json === entry.sent) return;
  entry.sent = json;
  entry.asked = false;
  await emitTo(label, 'task:content', { ...content, ...(asked ? { draft: at.draft(entry.ref) ?? {} } : {}) }).catch(() => {});
}

function pushAll(): void {
  for (const label of windows.keys()) void push(label);
}

/** Refused: a call about another workspace than the window's, or something it was never shown. */
function refuse(): never {
  throw new Error(taskDetailLabels(desktopLocale()).saveFailed);
}

/** The words a window hands back, less what the task already says: a handed draft never outlives its save. */
function handed(draft: unknown, last: TaskProjection | null): TaskDraft {
  const kept = { ...(draft && typeof draft === 'object' ? draft as TaskDraft : {}) };
  const data = last?.data;
  if (!data) return kept;
  if (kept.title !== undefined && kept.title.trim() === data.card.title) delete kept.title;
  if (kept.description !== undefined && (kept.description || null) === (data.description ?? null)) delete kept.description;
  return kept;
}

/** The window's own row port: its sentences are said in the window. */
function portOf(label: string, entry: Entry, at: TaskWindowHost): RowPort {
  if (entry.port) return entry.port;
  const words = taskDetailLabels(desktopLocale());
  entry.port = createRowPort({
    db: at.db, transport: at.transport ?? null,
    isOnline: () => host?.current.online === true,
    onChanged: () => host?.current.changed(),
    say: (message, tone) => say(label, message, tone),
    words: { waitForSync: words.waitForSync, saveFailed: words.saveFailed },
  });
  return entry.port;
}

function say(label: string, message: string, tone: 'success' | 'danger'): void {
  void emitTo(label, 'task:flash', { message, tone }).catch(() => {});
}

/** One of this task's workspace's files, named by main's own table — never by the window. */
async function stored(at: TaskWindowHost, entry: Entry, id: unknown): Promise<{ id: number; name: string; size: number }> {
  const row = await at.db.get<{ original_name: string; size_bytes: number }>(
    'select original_name, size_bytes from attachments where tenant_id = ? and id = ?', [tenantOf(entry), Number(id)]);
  if (!row) refuse();
  return { id: Number(id), name: row.original_name, size: Number(row.size_bytes) };
}

/** A file's bytes as a `data:` URL — the window's CSP loads nothing else of main's. */
async function dataUrl(blob: Blob): Promise<string> {
  return `data:${blob.type || 'application/octet-stream'};base64,${base64FromBytes(new Uint8Array(await blob.arrayBuffer()))}`;
}

const ROW_METHODS = ['facts', 'parents', 'spaces', 'schedule', 'online', 'post', 'detail', 'history', 'access', 'mergeOptions', 'mergePreview', 'queued', 'pending'] as const;

type Method = (at: TaskWindowHost, label: string, entry: Entry, args: unknown[]) => unknown;
const tenantOf = (entry: Entry) => entry.key.tenant;
const ref = (entry: Entry, taskId: unknown): TaskRef => ({ tenantId: tenantOf(entry), taskId: Number(taskId) });

/** A history page cursor: a positive event id and, optionally, its stamp. */
const validCursor = (before: unknown, beforeAt: unknown): boolean =>
  Number.isSafeInteger(before) && (before as number) > 0 && (beforeAt == null || (typeof beforeAt === 'string' && !Number.isNaN(Date.parse(beforeAt))));

/** What a task window may ask of main; anything else it names is dropped. */
const METHODS: Record<string, Method> = {
  command: (at, _label, entry, [command]) => {
    if ((command as DesktopCommand | undefined)?.tenantId !== tenantOf(entry)) refuse();
    return at.command(command as DesktopCommand);
  },
  row: (at, label, entry, [method, ...args]) => {
    if (!ROW_METHODS.includes(method as (typeof ROW_METHODS)[number])) refuse();
    const first = args[0] as { tenantId?: unknown } | number | undefined;
    if ((typeof first === 'number' ? first : first?.tenantId) !== tenantOf(entry)) refuse();
    if (method === 'post' && !POST_PATHS.test(String(args[1]))) refuse();
    // The cursor of a page: an event id and, optionally, its stamp. A window may not put anything else in the URL.
    if (method === 'history' && !validCursor(args[1], args[2])) refuse();
    return (portOf(label, entry, at)[method as keyof RowPort] as (...given: unknown[]) => Promise<unknown>)(...args);
  },
  // P6: the description's live room. Only THIS task's ticket door, and only a POST.
  transport: async (at, _label, entry, [request]) => {
    const asked = request as Parameters<Transport>[0] | undefined;
    if (!at.transport || !asked || asked.method !== 'POST' || asked.path !== `/api/v1/tasks/${entry.ref.taskId}/collab-ticket`) refuse();
    const answer = await at.transport(asked);
    return { status: answer.status, body: answer.body };
  },
  // Nothing of THIS task left in the outbox, so its window may join the room (inside the 15 s call).
  drained: (at, _label, entry) => outboxDrained(at.db, tenantOf(entry), 'task', entry.ref.taskId, 5_000),
  // A store of the room, as a pull would write it — THIS task's description only — then pushed back.
  fresh: async (at, label, entry, [task]) => {
    const fresh = task as FreshTask | undefined;
    if (fresh?.tenantId !== tenantOf(entry) || fresh.id !== entry.ref.taskId) refuse();
    const took = await writeFreshTask(at.db, fresh);
    if (took) void push(label);
    return took;
  },
  openTask: (at, _label, entry, [taskId]) => {
    if (detachedCentre()) return openTaskWindow(ref(entry, taskId));
    at.openTask(ref(entry, taskId));
    showMain();
  },
  openFocus: (at, _label, entry, [taskId]) => { at.openFocus(ref(entry, taskId)); showMain(); },
  openSpace: (at, _label, entry, [spaceId]) => { at.openSpace(tenantOf(entry), Number(spaceId)); showMain(); },
  openMine: at => { at.openMine(); showMain(); },
  made: (at, _label, entry, [made]) => {
    const { kind, id } = (made ?? {}) as Partial<MadeRef>;
    if (kind === 'task' || kind === 'note' || kind === 'space') at.onMade({ kind, tenantId: tenantOf(entry), id: Number(id) });
  },
  // An in-app link in the prose: a task opens as any task does here, a note in its own window (`noteWindows.ts`).
  link: async (at, label, entry, [kind, id]) => {
    if (kind === 'task') return METHODS.openTask(at, label, entry, [id]);
    const note = await at.db.get<{ space_id: number }>('select space_id from notes where tenant_id = ? and id = ?', [tenantOf(entry), Number(id)]);
    if (note) await openNoteWindow({ tenantId: tenantOf(entry), id: Number(id) });
  },
  // A note link's "Open as post-it" (`web/rich/noteLinks.ts`, the editor's link row): main opens it.
  postit: async (at, _label, entry, [id]) => {
    const note = await at.db.get<{ space_id: number }>('select space_id from notes where tenant_id = ? and id = ?', [tenantOf(entry), Number(id)]);
    if (note) at.openPostIt({ tenantId: tenantOf(entry), spaceId: Number(note.space_id), id: Number(id) });
  },
  // Only the removal this window was shown, and never while writes are held.
  unlink: (at, _label, entry, [deadId, remove]) => {
    if (at.locked || entry.last?.panel?.unlinkAsk?.deadId !== Number(deadId)) refuse();
    return at.answerUnlink(Number(deadId), remove === true);
  },
  attach: async (at, _label, entry, [taskId]) => {
    if (!at.attachments) return false;
    const picked = await pickAttachmentFile().catch(() => null);
    if (!picked) return false;
    await at.attachments.upload(tenantOf(entry), Number(taskId), picked);
    at.changed();
    return true;
  },
  // The description's or a comment's paperclip and Image: main picks, main uploads.
  pickUpload: async (at, _label, entry, [taskId, image]) => {
    if (!at.attachments) refuse();
    const picked = await pickAttachmentFile().catch(() => null);
    if (!picked || (image === true && !picked.type.startsWith('image/'))) return null;
    const row = await at.attachments.upload(tenantOf(entry), Number(taskId), picked);
    at.changed();
    return { id: row.id, name: row.original_name ?? picked.name };
  },
  openFile: async (at, _label, entry, [attachment, labels]) => {
    const file = await stored(at, entry, (attachment as { id?: unknown } | undefined)?.id);
    return at.attachments?.open(tenantOf(entry), file, labels as OpenLabels);
  },
  // The in-page preview's bytes, and an image tile's, capped as the drawer caps them.
  preview: async (at, _label, entry, [id, labels]) => {
    const file = await stored(at, entry, id);
    if (!at.attachments?.previewBlob || file.size > PREVIEW_SIZE_CAP_BYTES) return null;
    const blob = await at.attachments.previewBlob(tenantOf(entry), file, labels as OpenLabels);
    entry.preview = { id: file.id, blob };
    return dataUrl(blob);
  },
  thumbnail: async (at, _label, entry, [id]) => {
    const file = await stored(at, entry, id);
    if (!at.attachments?.previewBlob || file.size > THUMBNAIL_SIZE_CAP_BYTES) return null;
    return dataUrl(await at.attachments.previewBlob(tenantOf(entry), file, { unpaired: '', refused: '', gone: '', failed: '' }));
  },
  // The PDF just previewed, written to disk: the bytes main already holds.
  cachePreview: async (at, _label, entry, [id]) => {
    const file = await stored(at, entry, id);
    const held = entry.preview?.id === file.id ? forceBlobType(entry.preview.blob, file.name) : null;
    return held && at.attachments?.cachePreviewAsset ? at.attachments.cachePreviewAsset(file.id, file.name, held) : null;
  },
  photo: (at, _label, entry, [url]) => at.attachments?.workspaceImage?.(String(url), tenantOf(entry)) ?? null,
  links: (_at, _label, entry, [query, exclude]) => entry.prose?.links(String(query), exclude === undefined ? undefined : Number(exclude)) ?? [],
  // An `/attachments/N/preview` image in the prose (`rich/images.ts`), read as this window's workspace.
  image: (_at, _label, entry, [id]) => entry.prose?.image?.(Number(id)) ?? null,
  // The layout menu chose split, side or the page: the unsent words go with the task, back to main.
  place: (at, label, entry, [where, draft]) => {
    if (where !== 'split' && where !== 'side' && where !== 'page') return;
    at.keepDraft(entry.ref, handed(draft, entry.last));
    void close(label);
    at.place(entry.ref, where);
    showMain();
  },
  // A transfer took the task out of this workspace.
  leave: (_at, label) => { void close(label); },
  // "Is writing…": the window's panel watches the board of the task it was shown, and whispers as its viewer — never a space or person it names.
  liveWatch: (_at, label, entry) => {
    const spaceId = entry.last?.data?.card.spaceId;
    if (!spaceId || entry.unwatch) return;
    entry.unwatch = livePort.watch(spaceId, (kind, payload) => { void emitTo(label, 'task:whisper', { kind, payload }).catch(() => {}); });
  },
  liveUnwatch: (_at, _label, entry) => { entry.unwatch?.(); entry.unwatch = undefined; },
  liveSay: (_at, _label, entry, [kind]) => {
    const data = entry.last?.data;
    const me = entry.last?.panel?.me;
    if (!data || !me || (kind !== TYPING && kind !== EDITING)) return false;
    return livePort.whisper(data.card.spaceId, kind, whisperPayload(data.card.id, me));
  },
  // `task:flush` answered: its last writes are in, and its unsent words are kept here in case the app is quitting.
  flushed: (at, _label, entry, [draft]) => {
    if (draft) at.keepDraft(entry.ref, handed(draft, entry.last));
    entry.flushed?.();
  },
};

/**
 * Files dropped on a task window, read by Rust from the drop's own paths —
 * the webview names none — and attached to that window's task as the
 * drawer's own drop does: one sentence for the whole batch.
 */
async function attachDropped(label: string, entry: Entry, files: { name: string; contentsBase64: string }[], refused: string[]): Promise<void> {
  const at = host?.current;
  if (!at?.attachments) return;
  const failures = refused.map(name => `${name}: ${t('desktop_attachment_failed')}`);
  let landed = 0;
  for (const file of files) {
    try {
      await at.attachments.upload(tenantOf(entry), entry.ref.taskId, pickableFrom(file.name, file.contentsBase64));
      landed += 1;
    } catch (error) {
      failures.push(`${file.name}: ${error instanceof AttachmentError ? error.message : t('desktop_attachment_failed')}`);
      if (error instanceof AttachmentError && error.retryable) break;
    }
  }
  if (landed > 0) at.changed();
  if (failures.length === 0) say(label, plural(t('attachment_added'), landed), 'success');
  else if (landed === 0) say(label, failures[0], 'danger');
  else say(label, `${t('upload_partial', { failed: files.length + refused.length - landed, total: files.length + refused.length })} ${failures[0]}`, 'danger');
}

interface Call { tenant: number; id: number; method: string; args: unknown[]; nonce: number }

async function answer({ tenant, id, method, args, nonce }: Call): Promise<void> {
  const label = taskWindowLabel(Number(tenant), Number(id));
  const entry = windows.get(label);
  if (!entry || !Object.hasOwn(METHODS, method)) return;
  try {
    if (!host) throw new Error('');
    const value = await METHODS[method](host.current, label, entry, Array.isArray(args) ? args : []);
    await emitTo(label, 'task:reply', { nonce, value: value ?? null });
  } catch (error) {
    await emitTo(label, 'task:reply', { nonce, error: error instanceof Error ? error.message : String(error) }).catch(() => {});
  }
}

function wire(): void {
  if (wired || !isTauri()) return;
  wired = true;
  // A description fork the server kept as a comment: the window's own box takes the server's text back (collab P8 review S4).
  onForkKept((tenant, task) => {
    const name = taskWindowLabel(tenant, task);
    if (windows.has(name)) void emitTo(name, 'task:forkKept', { tenantId: tenant, taskId: task }).catch(() => {});
  });
  const label = (payload: { tenant?: unknown; id?: unknown }) => taskWindowLabel(Number(payload?.tenant), Number(payload?.id));
  void Promise.all([
    listen<{ tenant: number; id: number }>('task:ask', ({ payload }) => {
      const entry = windows.get(label(payload));
      if (!entry) return;
      entry.asked = true;
      return push(label(payload));
    }),
    listen<Call>('task:call', ({ payload }) => answer(payload)),
    listen<{ tenant: number; id: number; draft?: TaskDraft }>('task:closed', ({ payload }) => {
      const name = label(payload);
      const entry = windows.get(name);
      if (!entry) return;
      // The reader's own close: the unsent words wait in main, as a closed drawer's do.
      if (!entry.closing) host?.current.keepDraft(entry.ref, handed(payload.draft, entry.last));
      windows.delete(name);
      entry.unwatch?.();
      entry.done?.();
    }),
    // Rust's own read of a drop on a task window (`lib.rs`'s `task_dropped`): names and bytes, no path.
    listen<{ tenant: number; id: number; files?: { name: string; contentsBase64: string }[]; refused?: string[] }>('task:dropped', ({ payload }) => {
      const name = label(payload);
      const entry = windows.get(name);
      if (entry && !entry.closing) void attachDropped(name, entry, payload.files ?? [], payload.refused ?? []);
    }),
  ]).catch(error => { console.error('Task windows are not wired:', error); });
  beforeQuit(flushTaskWindows);
  // The look is main's (`DesktopTheme`): every window repaints with it.
  onLookChange(pushAll);
}

/** Main's side, for one signed-in profile: every open window is answered from `host`, and re-sent what changed. */
export function useTaskWindows(next: TaskWindowHost): void {
  const live = useRef(next);
  live.current = next;
  useEffect(() => {
    wire();
    // Another profile's windows are not this one's; a keyed remount (a language switch) keeps them.
    if (hostDb !== null && hostDb !== next.db) void closeTaskWindows();
    hostDb = next.db;
    const mine = { get current() { return live.current; } };
    host = mine;
    for (const entry of windows.values()) { entry.sent = ''; entry.port = null; }
    return () => { if (host === mine) host = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next.db]);
  useEffect(pushAll, [next.db, next.revision, next.today, next.clock, next.online, next.syncing, next.locked]);
}
