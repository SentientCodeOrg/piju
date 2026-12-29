/**
 * Wiring `localQuickAddPort` (`@piju/ui/components/app/quickAdd/localPort`)
 * to the desktop's own db, commands, attachments and locale — the desktop's
 * equivalent of `apps/mobile/src/ui/sheets/CaptureSheet.tsx`'s
 * `usePhoneQuickAdd`. Read that file first; this is the same shape over
 * Tauri's SQLite and `actions.execute` instead of Expo's store and queue.
 */

import { useEffect, useRef, useState } from 'react';
import type { Db } from '@piju/core/store/db';
import { readMark, realIdFor, writeMark } from '@piju/core/store/store';
import { systemRandomBytes } from '@piju/core/wire/batch';
import type { Appended } from '@piju/core/store/queue';
import { AttachmentError, MAX_BYTES } from '@piju/core/wire/attachments';
import { localQuickAddPort } from '@piju/ui/components/app/quickAdd/localPort';
import {
  changeQuickAddNote, changeQuickAddValue, configureQuickAddPort, forgetQuickAdd, readQuickAdd, resetQuickAddCaches,
  setQuickAddChrome, subscribeQuickAdd, type Answer, type QuickAddFile,
} from '@piju/ui/components/app/quickAdd/quickAddState';
import { quickAddChrome } from '@piju/ui/generated/quick-add';
import type { DesktopCommand } from '../actions/commands';
import { publishedRegion } from '../region';
import { desktopLocale } from '../screens/workLabels';
import { flash } from './FlashHost';
import { answerQuickCalls } from './quickRelay';
import { t } from '../../../../resources/js/web/t';

/** A file this box is holding, converted from the DOM `File` it was picked from. */
export interface DesktopQuickAddFile extends QuickAddFile {
  uri: string;
  type: string;
  size: number;
  bytes: Uint8Array<ArrayBuffer>;
}

/** What `QuickAddSlot` needs from `DesktopWork` — its db, its writes, its screen. */
export interface DesktopQuickAddContext {
  db: Db;
  execute(command: DesktopCommand): Promise<Appended>;
  openTask(ref: { tenantId: number; id: number; clientToken: string | null }): void;
  /** A local write landed, or a sync attempt just settled — refresh what is on screen. */
  onChanged(): void;
  /** The board (and section) the reader is looking at, or null off it. */
  pageBoard: { spaceId: number; sectionId?: number | null } | null;
  /** Absent for a signed-out preview — see `App.tsx`'s own `SignedInSession.attachments`. */
  attach?(tenantId: number, taskId: number, file: DesktopQuickAddFile): Promise<unknown>;
  /** Bumped after a command commits or a sync attempt settles. */
  revision: number;
  /** Writes are held (`mutationsLocked`): ⌃⌥T shows main rather than a box that cannot write. */
  locked?: boolean;
  /**
   * The coordinator's `lastSuccessfulSync` — changes only when a PULL has
   * landed, never on a local write (`revision` moves for both). The phone's
   * `app.syncedAt`, `CaptureSheet.tsx`.
   */
  syncedAt?: string | null;
  /**
   * S3a: `POST /api/v1/links/title` over the account's own transport. Absent
   * for a signed-out preview, like `attach` above; the clipboard shortcut's
   * pasted-URL title simply never arrives and the bare address stays.
   */
  linkTitle?(url: string): Promise<{ title: string; url: string } | null>;
}

/**
 * Where a half-written quick add waits out a quit — the web's `DRAFT_KEY`
 * (sessionStorage) on the desktop's own `marks` bag, `MINE_TOOLBAR_KEY`'s
 * precedent. `App.tsx`'s sign-out clears it, the web's "not for whoever signs
 * in next" rule.
 */
export const QUICK_ADD_DRAFT_MARK = 'quick_add_draft';

/**
 * The NAMES (never the bytes) of files still held for a create that has not
 * reached the server — written whenever the hold changes, '' once it is empty.
 * Still there at launch means the app quit first: `useLostQuickAddFiles` reads
 * it once for the Sync screen and clears it.
 */
export const QUICK_ADD_HELD_FILES_MARK = 'quick_add_held_files';

/** Files waiting for their create's server id, by that create's client token. */
type Hold = Map<string, { tenantId: number; files: DesktopQuickAddFile[] }>;

/** The mounted box's hold, for any host that files a task with files — `null` where nothing can upload (signed out, or no box mounted). */
let holdFilesInto: ((tenantId: number, token: string, files: DesktopQuickAddFile[]) => void) | null = null;

/** Whether the host can upload right now — read at the moment of asking, so an `attach` that arrives after the box mounted counts. */
let uploadReady: () => boolean = () => false;

/** Whether a create's files have somewhere to wait — the popover's Attachment entry is drawn only then. */
export const canHoldQuickCreateFiles = (): boolean => holdFilesInto !== null && uploadReady();

/**
 * A quick-create popover's files, held under the create's client token until a sync has adopted the server's id —
 * this box's own hold, so one flush, one mark and one refusal channel. `false` when the create's files were lost
 * without a word said; `true` when held, or when each was already refused by name.
 */
export async function holdQuickCreateFiles(tenantId: number, clientToken: string | null, files: File[]): Promise<boolean> {
  const into = holdFilesInto;

  if (into === null || !uploadReady() || clientToken === null) return false;

  // Over the ceiling or unreadable files are flashed by name in there.
  const read = await desktopQuickAddFiles(files);

  // Every file already refused by name (and said so): nothing more to say, so no "no file could go" on top.
  if (read.length === 0) return true;

  // The box may have unmounted while the bytes were read.
  if (holdFilesInto !== into) return false;

  into(tenantId, clientToken, read);

  return true;
}

/** Files the mounted box still holds in memory — a remount would drop them. */
let heldFiles = 0;
const idleWaiters = new Set<() => void>();
const setHeldFiles = (count: number) => {
  heldFiles = count;
  if (!quickAddBusy()) for (const wake of [...idleWaiters]) wake();
};

/** Whether files still wait for their create's upload — signing out or quitting now loses them. */
export const holdsQuickAddFiles = (): boolean => heldFiles > 0;

/** Whether remounting the work tree now would lose quick-add work: files held, or the box open. */
export function quickAddBusy(): boolean {
  return heldFiles > 0 || readQuickAdd().open;
}

/** Call `listener` once, the first moment {@link quickAddBusy} is false (at once if it already is). */
export function whenQuickAddIdle(listener: () => void): () => void {
  let done = false;
  const wake = () => { if (done || quickAddBusy()) return; done = true; idleWaiters.delete(wake); stopOpen(); listener(); };
  idleWaiters.add(wake);
  const stopOpen = subscribeQuickAdd(wake);
  wake();
  return () => { done = true; idleWaiters.delete(wake); stopOpen(); };
}

/**
 * Whether a task row still exists for this token, whatever its id's sign —
 * unlike `realIdFor()`, which answers `null` for both "still local" and
 * "gone", the two `flush()` below has to tell apart.
 */
function taskRowExists(db: Db, tenantId: number, clientToken: string): Promise<boolean> {
  return db.get<{ id: number }>(
    'select id from tasks where tenant_id = ? and client_token = ?',
    [tenantId, clientToken]
  ).then((row) => row !== null);
}

/**
 * Wire the shared quick-add engine to this desktop, once per db — called by
 * `QuickAddSlot`.
 *
 * ⚠️ `forgetQuickAdd()` ON EVERY NEW `db`, not only at mount. A sign-out keeps
 * the module-scope engine standing; without this the next signed-in profile
 * would open on the last one's draft, boards and Undo — `usePhoneQuickAdd`'s
 * own note. The cleanup runs it too, so the plain unmount that follows a
 * sign-out (`App.tsx` swaps `DesktopWork` for the sign-in screen) is the
 * "forget on sign-out" the plan asks for; no separate hook is needed.
 *
 * ⚠️ AN ATTACH IS HELD, NOT POLLED. A quick-add create is a queue row with a
 * negative id; its file can only go once a sync has adopted the server's id.
 * The file waits in memory under the create's client token and every
 * completed pull (`syncedAt`) retries the lot — no timeout, and no sync nudge
 * of its own (`notifyTaskCreated` already asked for one). The engine is told
 * `success` at once so the box is free for the next task; a later refusal is
 * flashed, `DesktopWork.attachFile`'s own channel.
 */
export function useDesktopQuickAdd(ctx: DesktopQuickAddContext | undefined): void {
  const latest = useRef(ctx);
  latest.current = ctx;
  const flushRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    if (!ctx) return undefined;
    const db = ctx.db;
    let live = true;

    // The draft: read once, then written through. A draft typed before the
    // read lands wins over the stored one.
    //
    // ⚠️ THE BOX CAN OPEN, AND DRAW ITS FIRST EMPTY `keepDraft()`, BEFORE THIS
    // READ RESOLVES — `quickAddState.ts`'s own `opened()` calls `draft.read()`
    // synchronously the instant `openQuickAdd()` runs, same tick as the click;
    // `readMark()` is real I/O and always lands later. That empty draw's
    // `clear()` must not persist over the mark still being read, or the real
    // draft is gone before it is even seen — `drafted` stays false for a
    // pre-resolve clear so the read below still wins, and a draft that did
    // load into a box still showing empty (the read losing that race) is
    // pushed in once it lands rather than left stranded in `draft` alone.
    let draft: string | null = null;
    let drafted = false;
    let resolved = false;
    void readMark(db, QUICK_ADD_DRAFT_MARK).then((raw) => {
      if (!live) return;
      resolved = true;
      if (drafted) return;
      draft = raw || null;
      if (draft === null) return;
      const now = readQuickAdd();
      if (!now.open || now.value !== '' || now.note.trim() !== '' || (now.lines !== null && now.lines.length > 1)) return;
      try {
        const held: unknown = JSON.parse(draft);
        if (held && typeof held === 'object' && 'title' in held && typeof (held as { title: unknown }).title === 'string') {
          const { title, note } = held as { title: string; note?: string };
          // ponytail: a multi-line draft (`lines`) has no exported setter to
          // reapply from outside the engine — the single-line case this race
          // actually loses covers the common draft. Upgrade path: export one.
          changeQuickAddValue(title, title.length);
          changeQuickAddNote(typeof note === 'string' ? note : '');
        }
      } catch { /* a corrupt draft is no worse than none */ }
    }).catch(() => undefined);
    const keepDraft = (json: string | null) => {
      if (json === null && !resolved) { draft = null; return; }
      drafted = true;
      draft = json;
      void writeMark(db, QUICK_ADD_DRAFT_MARK, json ?? '').catch(() => undefined);
    };

    const hold: Hold = new Map();
    const remember = () => {
      const names = [...hold.values()].flatMap((held) => held.files.map((file) => file.name));
      setHeldFiles(names.length);
      void writeMark(db, QUICK_ADD_HELD_FILES_MARK, names.length === 0 ? '' : JSON.stringify(names)).catch(() => undefined);
    };
    // Serialised: two pulls landing close together must not upload one file twice.
    let chain = Promise.resolve();
    const flush = () => {
      chain = chain.then(async () => {
        for (const [token, held] of [...hold]) {
          if (!live) continue;
          const real = await realIdFor(db, held.tenantId, token).catch(() => null);
          if (!live) continue;
          if (real === null) {
            // Still local, unless the row itself is gone — undone through the
            // box's own Undo, or a create the server refused outright. Only
            // then is this hold worth dropping; otherwise the next pull tries again.
            const exists = await taskRowExists(db, held.tenantId, token).catch(() => true);
            if (!live) continue;
            if (!exists) { hold.delete(token); remember(); }
            continue;
          }
          const attach = latest.current?.attach;
          if (!attach) continue;
          for (const file of held.files) {
            try {
              await attach(held.tenantId, real, file);
            } catch (error) {
              flash(`${file.name}: ${error instanceof AttachmentError ? error.message : t('desktop_attachment_failed')}`, 'danger');
            }
          }
          // Unmounted while uploading: the mark still names these for the next launch.
          if (!live) continue;
          hold.delete(token);
          remember();
        }
      });
      return chain;
    };
    flushRef.current = flush;
    const holdFiles = (tenantId: number, token: string, files: DesktopQuickAddFile[]) => {
      const held = hold.get(token) ?? { tenantId, files: [] };
      held.files.push(...files);
      hold.set(token, held);
      remember();
      // A pull that already landed would otherwise leave this waiting for the next one.
      void flush();
    };
    holdFilesInto = holdFiles;
    uploadReady = () => latest.current?.attach !== undefined;

    forgetQuickAdd();
    const local = localQuickAddPort({
      db,
      random: systemRandomBytes,
      // The desktop's own admission path, `parsed: true` so `commands.ts`
      // does not re-read a title this box already parsed.
      write: (tenantId, task) => latest.current!.execute({ type: 'task.create', tenantId, task: { ...task, parsed: true } }),
      openTask: (ref) => latest.current!.openTask(ref),
      changed: () => latest.current!.onChanged(),
      locale: () => desktopLocale(),
      weekStart: () => publishedRegion().first,
      pageBoard: () => latest.current!.pageBoard,
      attach: ctx.attach
        ? async (ref, file): Promise<Answer> => {
          holdFiles(ref.tenantId, ref.clientToken, [file as DesktopQuickAddFile]);
          return { success: true };
        }
        : undefined,
      draft: {
        read: () => draft,
        write: (json) => keepDraft(json),
        clear: () => keepDraft(null),
      },
    });
    configureQuickAddPort(local);
    // The quick windows' calls too (Q1, Q2): the task window picks its own
    // board, and the relay never lends it `attach`.
    answerQuickCalls({
      port: local,
      db,
      execute: (command) => latest.current!.execute(command),
      changed: () => latest.current!.onChanged(),
      locked: () => latest.current?.locked === true,
      linkTitle: (url) => latest.current?.linkTitle ? latest.current.linkTitle(url) : Promise.resolve(null),
    });
    setQuickAddChrome(quickAddChrome[desktopLocale()] ?? quickAddChrome.en);

    return () => {
      live = false;
      setHeldFiles(0);
      flushRef.current = null;
      holdFilesInto = null;
      uploadReady = () => false;
      answerQuickCalls(null);
      forgetQuickAdd();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx?.db]);

  // ⚠️ AFTER A PULL, NOT AFTER EVERY `revision`. A local write moves
  // `revision` too, and must not throw away the boards the picker is showing —
  // the phone keys the same reset on `app.syncedAt`. A board made on the web,
  // or the first pull after this device installed, still reaches the picker.
  //
  // ⚠️ AND NEVER UNDER AN OPEN SIGIL MENU: the reset empties `boards`, and the
  // `/space` list the reader is choosing from would vanish under the pointer.
  // Deferred to the first moment the menu is gone.
  useEffect(() => {
    if (!ctx) return undefined;
    void flushRef.current?.();
    // Deferred only while the box is OPEN with menu rows drawn — a reset must
    // not be held while it is closed, whatever `options` happens to still say.
    const menuOpen = () => { const now = readQuickAdd(); return now.open && now.options.length > 0; };
    if (!menuOpen()) {
      resetQuickAddCaches();
      return undefined;
    }
    const stop = subscribeQuickAdd(() => {
      if (menuOpen()) return;
      stop();
      resetQuickAddCaches();
    });
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx?.syncedAt]);
}

/**
 * The files a previous run held and never uploaded — read once per db and
 * cleared, so the Sync screen names them exactly once.
 */
export function useLostQuickAddFiles(db: Db | undefined): string[] {
  const [lost, setLost] = useState<string[]>([]);

  useEffect(() => {
    if (!db) return undefined;
    let live = true;
    void readMark(db, QUICK_ADD_HELD_FILES_MARK).then((raw) => {
      if (!raw) return;
      void writeMark(db, QUICK_ADD_HELD_FILES_MARK, '').catch(() => undefined);
      try {
        const names: unknown = JSON.parse(raw);
        if (live && Array.isArray(names)) setLost(names.filter((name): name is string => typeof name === 'string'));
      } catch { /* a corrupt mark is no worse than none */ }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [db]);

  return lost;
}

/** A guess at the MIME type from the extension — `platform/attachments.ts`'s own table, restated: a `File` from `<input>` already knows its type and this is only the fallback. */
function fallbackMime(name: string): string {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';

  return { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', txt: 'text/plain', csv: 'text/csv', zip: 'application/zip' }[extension] ?? 'application/octet-stream';
}

/**
 * A browser `File` from the box's own `<input type="file">`, read into bytes
 * up front. Unlike `platform/attachments.ts`'s Rust picker — built for the
 * existing task's attach button, where Rule 7 forbids a renderer-chosen path
 * — this input never gives up a path at all: the browser reads the bytes
 * itself, so there is nothing here for that rule to forbid.
 */
export async function desktopQuickAddFile(file: File): Promise<DesktopQuickAddFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());

  return { name: file.name, uri: `native:${file.name}`, type: file.type || fallbackMime(file.name), size: bytes.length, bytes };
}

/**
 * Picked or dropped files, ready for `addQuickAddFiles` — each refused before
 * its bytes are read if it is over the server's own ceiling (`MAX_BYTES`, the
 * 25 MB `uploadAttachment` enforces), and each read failure caught on its own,
 * both said through `flash()`, so one bad file neither fills memory nor
 * rejects the whole batch.
 */
export async function desktopQuickAddFiles(files: File[]): Promise<DesktopQuickAddFile[]> {
  const read = await Promise.all(files.map(async (file) => {
    if (file.size > MAX_BYTES) {
      flash(`${file.name}: ${t('desktop_file_too_large')}`, 'danger');
      return null;
    }
    try {
      return await desktopQuickAddFile(file);
    } catch {
      flash(`${file.name}: ${t('desktop_attachment_failed')}`, 'danger');
      return null;
    }
  }));

  return read.filter((file): file is DesktopQuickAddFile => file !== null);
}
