/**
 * Quick add from anywhere, main's side — Q1 and Q2 of
 * `dev-docs/2026-09-24-desktop-post-its.md` (D4).
 *
 * A shortcut or the tray's New Task / New Note reaches main as `quick:open`
 * with `task` or `note`: signed in, main asks Rust for the task window
 * (`quick.tsx`), or makes a note and opens it as a post-it (owner, 2026-09-24),
 * and stays hidden; signed out, or with writes held, main shows itself. The
 * task window owns no database: its `quick:call`s
 * (stamped by Rust's `quick_emit` with the window's label) are answered here
 * from main's own store, and the answer goes back as `quick:reply` with
 * main's look — before main redraws or wakes the sync for it.
 */

import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { Db } from '@piju/core/store/db';
import { allNotes, type EditableBoard } from '@piju/core/view/allNotes';
import { openQuickAddTask, undoQuickAdd, type QuickAddPort } from '@piju/ui/components/app/quickAdd/quickAddState';
import type { Board } from '@piju/ui/components/app/quickAdd/quickAddSpec';
import { quickAddChrome } from '@piju/ui/generated/quick-add';
import { t } from '../../../../resources/js/lang/store.js';
import type { DesktopCommand } from '../actions/commands';
import { publishedLook } from '../look';
import { bytesFromBase64, guessMimeType } from '../platform/attachments';
import { capTitle, servicePrefill, type PrefillPayload } from './clipboardPrefill';
import type { DesktopQuickAddFile } from './quickAddPort';
import { openNewNote } from '../views/PostIts';
import { flash } from './FlashHost';
import { desktopLocale } from '../screens/workLabels';

export const QUICK_TASK = 'quick-task';
/** The quick window's draft (it has no database): the reader's, gone when they are. */
export const QUICK_DRAFT_KEY = 'desktop.quickTask.draft';

/**
 * S3a: what ⌃⌥V last read off the pasteboard — main's own memory, NEVER
 * storage. `open()` sets it before the window is asked for; the window takes
 * it (and clears it) through the `takePrefill` relay method, the same door
 * `loadBoards`/`linkTitle` use. A password pasted and captured this way must
 * never touch a disk, which localStorage — shared across every PiJu window,
 * and outliving the process — would have done.
 */
let pendingPrefill: PrefillPayload = null;
/**
 * S3b: the NAMES of Finder's files a Services "Add to PiJu" opened the box
 * with — the paths stay in Rust. The window shows them and says which the
 * reader kept (`keepFiles`); only the create it relays reads those
 * (`quick_service_files`), for main's own quick-add hold to upload once the
 * task has its server id. Any other opening, a dismissed box or a sign-out
 * forgets them — and a file the reader never saw is never read.
 */
let pendingFiles: string[] = [];

/** Main's side of it, while someone is signed in. */
export interface QuickHost {
  /** Main's own quick-add port: the task window's answers. */
  port: QuickAddPort;
  db: Db;
  execute(command: DesktopCommand): Promise<unknown>;
  /** A write landed: redraw, and wake the sync. */
  changed(): void;
  /** Writes are held (a parked sync): a shortcut shows main instead of a box that cannot write. */
  locked(): boolean;
  /**
   * S3a: `POST /api/v1/links/title`, main's own authed transport. `url` is
   * the address that ANSWERED (a redirect's destination, same as the web
   * route's own `found.url`), never merely the one asked. `null` on any
   * refusal or failure — offline, a private address, no title — so the bare
   * URL the prefill already put in the box is exactly what is left standing.
   */
  linkTitle(url: string): Promise<{ title: string; url: string } | null>;
}

/** A method's answer, and what main does once the window has it. */
interface Answer { value: unknown; after?(): void }
type Method = (host: QuickHost, ...args: unknown[]) => Promise<Answer>;

const task = (method: keyof QuickAddPort): Method => async (host, ...args) =>
  ({ value: await (host.port[method] as (...given: unknown[]) => Promise<unknown>)(...args) });

/**
 * Where a quick note lands: the notes screen composer's own first board
 * (`allNotes().editableBoards[0]`, `views/Notes.tsx`) — one the reader may
 * write to, never merely the first board there is.
 */
async function noteBoard(db: Db): Promise<EditableBoard | null> {
  return (await allNotes(db, { tenantId: null })).editableBoards[0] ?? null;
}

/** What each window may ask; everything else it could name is dropped. */
const METHODS: Record<string, Record<string, Method>> = {
  [QUICK_TASK]: {
    loadBoards: task('loadBoards'),
    loadVocabulary: task('loadVocabulary'),
    create: async (host, ...args) => {
      // M2: the files this box showed, as the create left — another service
      // opening meanwhile replaces them, and those are not this task's.
      const files = pendingFiles;
      const { value } = await task('create')(host, ...args);
      const made = value as { ok?: boolean; answer?: { task_id?: number } };
      const taskId = Number(made.answer?.task_id);
      const mine = made.ok === true && files.length > 0 && pendingFiles === files;
      if (mine) pendingFiles = [];
      // What main's own box does after a create: redraw, and wake the sync —
      // and S3b's kept files are read, then held for the upload.
      return { value, after: made.ok ? () => {
        host.port.notifyTaskCreated(taskId, null);
        if (mine) void attachService(host, taskId, files);
        // The relayed create skips the state machine `announceSaved()` draws
        // from — the task window closes on `notifyTaskCreated` above, before
        // its own box ever shows the sentence. Main raises the SAME toast
        // here instead: same words, same "Open it"/"Undo" — main's own
        // `port` (`quickAddPort.ts`'s `local`, wired below by
        // `answerQuickCalls`) so both routes act on the one create.
        if (Number.isInteger(taskId) && taskId !== 0) {
          const board = args[0] as Board | undefined;
          const labels = (quickAddChrome[desktopLocale()] ?? quickAddChrome.en).labels;
          const saved = labels.saved.split(':board').join(board?.name ?? '');
          flash(saved, 'success',
            { label: labels.openTask, onPress: () => openQuickAddTask(taskId) },
            { label: labels.undo, onPress: () => undoQuickAdd(taskId) });
        }
      } : undefined };
    },
    undo: task('undo'),
    suggest: task('suggest'),
    linkTitle: async (host, ...args) => ({ value: await host.linkTitle(String(args[0])) }),
    // S3a: taken once, at start — see `pendingPrefill`'s own docblock.
    takePrefill: async () => {
      const value = pendingPrefill;
      pendingPrefill = null;
      return { value };
    },
    // S3b: the names the window shows — read, not taken: the create takes them.
    takeFiles: async () => ({ value: [...pendingFiles] }),
    // The names the reader kept; none left (all removed, or the box
    // dismissed) drops Rust's paths unread.
    keepFiles: async (_host, ...args) => {
      const kept = Array.isArray(args[0]) ? args[0].filter((name): name is string => typeof name === 'string') : [];
      const had = pendingFiles.length > 0;
      pendingFiles = kept.filter(name => pendingFiles.includes(name));
      if (had && pendingFiles.length === 0) void forgetService();
      return { value: null };
    },
  },
};

export interface QuickCall { label: string; method: string; args: unknown[]; nonce: number }

let answering: QuickHost | null = null;

/**
 * Answer the quick windows from main — `null` when nobody is signed in (a
 * sign-out, a profile switch), which also closes them and forgets their
 * drafts: neither is for whoever comes next.
 */
export function answerQuickCalls(host: QuickHost | null): void {
  answering = host;
  // S3b: a Services "Add to PiJu" that launched PiJu spoke before main
  // listened, or before anyone was signed in — Rust held it for this moment.
  // Taken only while `host` is still who answers — a sign-out meanwhile forgets it.
  if (host) { void serviceTake().then(held => { if (held !== null && answering === host) void openService(held, host); }); return; }
  pendingPrefill = null;
  pendingFiles = [];
  void forgetService();
  try { localStorage.removeItem(QUICK_DRAFT_KEY); } catch { /* nothing kept, nothing to forget */ }
  void emitTo(QUICK_TASK, 'quick:close', {}).catch(() => {});
}

/**
 * ⌃⌥N: a note on the notes composer's first board, opened as a post-it to be
 * typed into. Made at once (offline too: a queued `note.create` with a local
 * id), and deleted by `PostIts.ts` if the reader closes it still empty — a
 * window cannot exist before its note, and deleting an empty one loses nothing.
 * HELD (`queue.ts`'s `HELD`): nothing reaches the server until the reader writes in it.
 */
async function newNote(host: QuickHost, title = t('note_untitled'), body = ''): Promise<boolean> {
  const board = await noteBoard(host.db);
  if (!board) { flash(t('quick_note_nowhere'), 'danger'); return false; }
  // Only an empty note is held: a Services note has its words already.
  const made = await host.execute({ type: 'note.create', tenantId: board.tenantId, spaceId: board.spaceId, note: { title, body, folderId: null, hold: body === '' } }) as { seq: number };
  host.changed();
  // A note's local id is its create's `-seq` (`adoptNoteWithin` renames it on the push).
  if (await openNewNote({ tenantId: board.tenantId, id: -made.seq })) return true;
  // Made, but its window did not open (signed out meanwhile, or refused): said, and main shows it on the notes list.
  flash(t('postit_failed'), 'danger');
  return false;
}

async function answer({ label, method, args, nonce }: QuickCall): Promise<void> {
  const run = METHODS[label]?.[method];
  if (!run) return;
  const look = publishedLook();
  try {
    // Signed out since the window opened: it says so in its own words.
    if (!answering) throw new Error('');
    const { value, after } = await run(answering, ...(Array.isArray(args) ? args : []));
    await emitTo(label, 'quick:reply', { nonce, value, look });
    // The window hears it is in FIRST; the redraw and the sync nudge after, on their own.
    try { after?.(); } catch (error) { console.error('A quick write landed, but main did not redraw:', error); }
  } catch (error) {
    await emitTo(label, 'quick:reply', { nonce, error: error instanceof Error ? error.message : String(error), look });
  }
}

/**
 * S3a's clipboard shortcut carries an object rather than the bare string Q2's
 * two shortcuts still send — `{which: 'task', prefill}`, `prefill` the raw
 * pasteboard text or `null`. Both shapes are the SAME open message; this is
 * the whole of what "gains a prefill" means here. S3b's Services message is
 * `{which: 'task', service: true}`: its text waits in Rust (`serviceText`).
 */
function openMessage(payload: unknown): { which: unknown; prefill: string | null; service: boolean } {
  if (payload && typeof payload === 'object') {
    const given = payload as { which?: unknown; prefill?: unknown; service?: unknown };

    return { which: given.which, prefill: typeof given.prefill === 'string' ? given.prefill : null, service: given.service === true };
  }

  return { which: payload, prefill: null, service: false };
}

/** What a Services "Add to PiJu" passed: Rust's `TakenService` — file NAMES, never paths or bytes. */
interface HeldService { text: string | null; url: string | null; files: string[]; refused: string[]; over: string[]; extra: number; note?: boolean }

/**
 * S3b: what a Services "Add to PiJu" passed, taken from Rust's memory
 * (`quick_service_take`) — once, and never from the general pasteboard.
 * Left there while nobody is signed in, for `answerQuickCalls` to take.
 */
async function serviceTake(): Promise<HeldService | null> {
  try {
    const held = await invoke<HeldService | null>('quick_service_take');
    return held && typeof held === 'object' ? held : null;
  } catch {
    return null;
  }
}

/** A sign-out or a dismissed box: Rust drops what a service left, unread. */
function forgetService(): Promise<void> {
  return invoke('quick_service_forget').then(() => undefined, () => undefined);
}

const refuse = (name: string, key = 'desktop_attachment_failed') => flash(`${name}: ${t(key)}`, 'danger');

/** A note failed: said in main, which shows itself. */
const noteFailed = (error: unknown): false => { flash(error instanceof Error && error.message ? error.message : t('quick_note_nowhere'), 'danger'); return false; };

/**
 * The box, opened with a service's words, link and file names; a file Rust refused, or left out, is said.
 * "New PiJu Note" instead makes the note at once — first line the title, the whole text its body —
 * and opens it as ⌃⌥N's does; `false` when it could not, for main to show itself.
 */
async function openService(held: HeldService, host: QuickHost): Promise<boolean> {
  if (held.note) {
    const words = held.text?.trim() ?? '';
    if (words === '') return true;
    return newNote(host, capTitle(words.split(/\r\n|\r|\n/)[0].trim()), words).catch(noteFailed);
  }
  held.refused.forEach(name => refuse(name));
  held.over.forEach(name => refuse(name, 'quick_service_files_over_total'));
  if (held.extra > 0) flash(t('quick_service_files_capped'), 'danger');
  const prefill = servicePrefill(held);
  if (prefill !== null) await openTask(prefill, held.files);
  return true;
}

/**
 * The files the reader kept, read by Rust now — the task is saved — and each
 * handed to main's quick-add hold, which uploads it once the task has its
 * server id. A read refused, or a hold that answers no, is said.
 */
async function attachService(host: QuickHost, taskId: number, keep: string[]): Promise<void> {
  const read = await invoke<{ files: { name: string; contentsBase64: string }[]; refused: string[] }>('quick_service_files', { keep }).catch(() => null);
  if (!read) { keep.forEach(name => refuse(name)); return; }
  read.refused.forEach(name => refuse(name));
  for (const file of read.files) {
    const bytes = bytesFromBase64(file.contentsBase64);
    const held: DesktopQuickAddFile = { name: file.name, uri: `native:${file.name}`, type: guessMimeType(file.name), size: bytes.length, bytes };
    const answer = await host.port.attach(taskId, held).catch(() => null);
    if (!answer?.success) refuse(file.name);
  }
}

/**
 * The task window, prefilled. The prefill is set before the window is asked
 * for, never after: a fresh window's own `start()` takes it through
 * `takePrefill`, so a stale value here would prefill the NEXT ordinary ⌃⌥T
 * with this press's clipboard.
 */
async function openTask(prefill: PrefillPayload, files: string[] = []): Promise<void> {
  pendingPrefill = prefill;
  // Another opening replaces a service's files: Rust's paths go unread.
  if (pendingFiles.length > 0 && files.length === 0) void forgetService();
  pendingFiles = files;
  await invoke('quick_open', { which: 'task' }).catch(error => { console.error('The quick window did not open:', error); });
  // An ALREADY-OPEN window's `start()` ran long ago and will not ask
  // again — told directly instead, a fresh ⌃⌥V restarting the box the
  // same way a second `applyPrefill()` would. Harmless, and unheard,
  // if the window was only just built and is not listening yet: its own
  // `takePrefill` read above already has this press's value.
  void emitTo(QUICK_TASK, 'quick:prefill', { prefill, files }).catch(() => {});
}

async function open(raw: unknown): Promise<void> {
  const { which, service, prefill } = openMessage(raw);
  const host = answering;

  // S3b: signed in, the window opens with the text even while writes are
  // held (its create says why in its own words) — the text is never taken
  // and then dropped. Signed out, it stays in Rust for the sign-in to take.
  if (service && (which === 'task' || which === 'note') && host) {
    const held = await serviceTake();
    // Already taken — by `answerQuickCalls` at sign-in: that open stands. Or
    // signed out (or switched) meanwhile: not the next reader's.
    if (held === null || answering !== host) return;
    if (await openService(held, host)) return;
  } else {
    if (which !== 'task' && which !== 'note') return;
    if (host && !host.locked()) {
      if (which === 'task') {
        await openTask(prefill);
        return;
      }
      // A note that could not be made says why in main.
      if (await newNote(host).catch(noteFailed)) return;
    }
  }
  const main = getCurrentWindow();
  await main.show();
  await main.setFocus();
}

/** Whether this device is a Mac — the same check every platform-worded row uses (Settings › Shortcuts, `platform/appIcon.ts`). */
export function isMac(): boolean {
  return /mac/i.test(typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent);
}

/** `Ctrl+Alt+KeyN` as the reader's keyboard says it: `⌃⌥N` on a Mac, `Ctrl+Alt+N` elsewhere. */
export function keysLabel(keys: string): string {
  const mac = isMac();
  const names: Record<string, [string, string]> = {
    ctrl: ['⌃', 'Ctrl'], control: ['⌃', 'Ctrl'], alt: ['⌥', 'Alt'], option: ['⌥', 'Alt'],
    shift: ['⇧', 'Shift'], super: ['⌘', 'Win'], cmd: ['⌘', 'Win'], command: ['⌘', 'Win'],
  };
  const parts = keys.split('+').map(part => names[part.toLowerCase()]?.[mac ? 0 : 1] ?? part.replace(/^(Key|Digit)/, ''));
  return parts.join(mac ? '' : '+');
}

/** A shortcut, and why it is not working if it is not: `taken`, `invalid` or `unavailable`. */
export interface ShortcutRow { which: 'task' | 'note' | 'clipboard'; keys: string; problem: string | null }

/** Each shortcut's own name, for a row or a warning. */
export const SHORTCUT_NAMES = {
  task: 'shortcut_quick_task', note: 'shortcut_quick_note', clipboard: 'shortcut_quick_clipboard',
} as const;

const PROBLEMS: Record<string, string> = {
  taken: 'shortcut_taken', invalid: 'shortcut_invalid', unavailable: 'shortcut_unavailable', same: 'shortcut_same',
  modifier: 'shortcut_modifier', reserved: 'shortcut_reserved', unsaved: 'shortcut_unsaved',
};

/** Rust's refusal or problem code, said with the keys named. */
export function shortcutProblem(code: string, keys: string): string {
  return t(PROBLEMS[code] ?? 'shortcut_invalid', { keys: keysLabel(keys), app: 'PiJu' });
}

/** `main.tsx`'s wiring, and a shortcut another app holds said once. A failed listen is said, never swallowed. */
export function listenForQuickAdd(): Promise<unknown> {
  return Promise.all([
    listen<unknown>('quick:open', ({ payload }) => open(payload)),
    listen('menu://new-note', () => { void open('note'); }),
    listen<QuickCall>('quick:call', ({ payload }) => answer(payload)),
    invoke<ShortcutRow[]>('shortcuts').then(rows => rows.forEach(row => {
      if (row.problem) flash(`${t(SHORTCUT_NAMES[row.which])}: ${shortcutProblem(row.problem, row.keys)}`, 'danger');
    })),
  ]).catch(error => { console.error('Quick add from anywhere is not wired:', error); });
}
