/**
 * A task in a window of its own — the drawer's Centred layout on the desktop
 * (owner, 2026-09-25); `chrome/taskWindows.ts` is main's side.
 *
 * `task_open` builds it, labelled `task-<tenant>-<id>` (`n<id>` for a task
 * not yet sent). It draws what main's drawer draws — `DrawerFrame` around
 * `DesktopTaskPanel` — and owns no database (D4 of the post-its plan): main
 * pushes the task's projection as `task:content` after every change, and
 * everything the drawer asks or writes goes to main as a `task:call` through
 * Rust's `task_emit` (which stamps this window's pair), answered as
 * `task:reply`. Writes are main's own queued commands. The window keeps its
 * own draft; it hands it to main when it closes, or when its layout menu
 * sends the task back to main (split, side, or the page).
 *
 * Files: main picks and uploads for the paperclip, sends a preview or a
 * thumbnail back as a `data:` URL (capped as the drawer caps them), and a
 * file dropped here is read by Rust from the drop itself and attached by main.
 */

import { StrictMode, useEffect, useMemo, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import type { Place } from '../../../resources/js/web/app/task/place';
import type { Transport } from '@piju/core/wire/types';
import type { DesktopCommand } from './actions/commands';
import type { RowPort } from './actions/rowMenuPort';
import type { LivePort, WhisperListener } from './live/socket';
import { openerOver } from './live/taskLive';
import { roomsSettled } from './live/room';
import { announceForkKept } from '@piju/core/store/queue';
import { ConfirmSlot } from './chrome/ConfirmSlot';
import { flash, FlashHost } from './chrome/FlashHost';
import { installDesktopContextMenu } from './chrome/contextMenu';
import type { MainPlace } from './chrome/taskWindows';
import { DesktopTheme } from './DesktopTheme';
import { applyLocale, desktopLocale, LOCALE_CHANGED, mirroredLocale } from './locale';
import { publishLook, type DesktopLook } from './look';
import { bytesFromBase64 } from './platform/attachments';
import { linksViaMain, routeInApp } from './rich/links';
import { listenForFormatMenu } from './rich/formatMenu';
import type { DesktopProse } from './rich/ProseHtml';
import type { TaskProjection } from './screens/localProjection';
import { workLabels } from './screens/workLabels';
import { admittedDraft, DesktopTaskPanel, drawerWords, type TaskDraft } from './views/DesktopTaskPanel';
import { DrawerFrame } from './views/DrawerFrame';
import { t } from '../../../resources/js/lang/store.js';
import { installTooltips } from '../../../resources/js/web/tooltip';
import './taskWindow.css';

interface Content {
  projection: TaskProjection; people: DesktopProse['people']; wiki: [string, number][];
  today: string; online: boolean; syncing: boolean; locked: boolean; look: DesktopLook; draft?: TaskDraft;
}
interface Reply { nonce: number; value?: unknown; error?: string }

const win = getCurrentWindow();
installDesktopContextMenu();
listenForFormatMenu();
const [, tenant, id] = (/^task-(\d+)-(n?\d+)$/.exec(win.label) ?? ['', '0', '0']).map(part => Number(part.replace(/^n/, '-')));

/** Everything drawn: main's last push, this window's draft, whether a write is on its way, and the drop ring Rust's own `task:dragenter`/`task:dragleave` drive (defect 2: `dragDropEnabled: true` here means the browser's own `dragenter` never fires). */
let state: { content: Content | null; draft: TaskDraft; writing: number; dropHint: boolean } = { content: null, draft: {}, writing: 0, dropHint: false };
const heard = new Set<() => void>();
const set = (patch: Partial<typeof state>) => { state = { ...state, ...patch }; heard.forEach(listener => listener()); };
const subscribe = (listener: () => void) => { heard.add(listener); return () => { heard.delete(listener); }; };

const replies = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
const inFlight = new Set<Promise<unknown>>();
let nonce = 0;

/**
 * Everything to main — and this window's own title and close, which Rust
 * applies to the calling window alone (`task_emit`): `task.json` grants no
 * `core:window` command, which could name any window.
 */
const toMain = (event: string, payload: object = {}) => invoke('task_emit', { event, payload });
const closeMe = () => { void toMain('task:close').catch(() => undefined); };

/** A call main has not answered by now is given up, said, and the drawer's busy state lifted. */
export const CALL_TIMEOUT_MS = 15_000;

/** One question to main, answered as `task:reply`. */
export function call<T>(method: string, ...args: unknown[]): Promise<T> {
  const asked = new Promise<T>((resolve, reject) => {
    const n = ++nonce;
    const timer = setTimeout(() => {
      replies.delete(n);
      reject(new Error(t('desktop_change_save_failed')));
    }, CALL_TIMEOUT_MS);
    replies.set(n, {
      resolve: value => { clearTimeout(timer); (resolve as (value: unknown) => void)(value); },
      reject: error => { clearTimeout(timer); reject(error); },
    });
    toMain('task:call', { method, args, nonce: n }).catch((error: unknown) => {
      clearTimeout(timer);
      replies.delete(n);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
  inFlight.add(asked);
  const done = () => { inFlight.delete(asked); };
  asked.then(done, done);
  return asked;
}

/** A write through main's queue: `null` when it is in, else the refusal's words. */
async function quiet(command: DesktopCommand): Promise<string | null> {
  set({ writing: state.writing + 1 });
  const refused = await call<string | null>('command', command)
    .catch((error: Error) => error.message || t('desktop_change_save_failed'))
    .finally(() => set({ writing: state.writing - 1 }));
  const shown = state.content?.projection.data?.card.id;
  if (refused === null && (!('taskId' in command) || command.taskId === shown)) set({ draft: admittedDraft({ ...state.draft }, command) });
  return refused;
}

async function loud(command: DesktopCommand): Promise<boolean> {
  const refused = await quiet(command);
  if (refused !== null) flash(refused, 'danger');
  return refused === null;
}

/** Main owns the one socket (`live/socket.ts`): this window's panel watches its board through main and whispers back via `call`. */
const whispers = new Set<WhisperListener>();
const mainSocket: LivePort = {
  watch(_spaceId, listener) {
    whispers.add(listener);
    if (whispers.size === 1) void call('liveWatch').catch(() => undefined);
    return () => { whispers.delete(listener); if (whispers.size === 0) void call('liveUnwatch').catch(() => undefined); };
  },
  whisper(_spaceId, kind) { void call('liveSay', kind).catch(() => undefined); return true; },
};
const openLive = openerOver(mainSocket);

/** The description's ticket request, sent by main (`taskWindows.ts`): this window holds no token — only this task's. */
const transport: Transport = request => call('transport', request);

const row = (method: keyof RowPort) => (...args: unknown[]) => call('row', method, ...args);
const rowPort = {
  facts: row('facts'), parents: row('parents'), spaces: row('spaces'), schedule: row('schedule'), online: row('online'), post: row('post'),
  detail: row('detail'), history: row('history'), access: row('access'), mergeOptions: row('mergeOptions'), mergePreview: row('mergePreview'), queued: row('queued'), pending: row('pending'),
} as RowPort;

/** Main's `data:` URL as the drawer's Blob — decoded here: the CSP lets no `data:` be fetched. */
function blobOf(url: string | null): Blob | null {
  const found = url === null ? null : /^data:([^;,]*);base64,(.*)$/.exec(url);
  return found ? new Blob([bytesFromBase64(found[2])], { type: found[1] }) : null;
}

/** Main's answers so far, then the task back to main — its layout chose split, side or the page. */
function hand(where: MainPlace): void {
  void call('place', where, state.draft).catch(() => undefined);
}

function TaskWindow() {
  const { content, draft, writing, dropHint } = useSyncExternalStore(subscribe, () => state);
  const locale = useSyncExternalStore(onLocale, desktopLocale);
  const labels = useMemo(workLabels, [locale]);
  const data = content?.projection.data ?? null;
  const title = data?.card.title;
  useEffect(() => { if (title) void toMain('task:title', { title }).catch(() => undefined); }, [title]);
  const prose = useMemo<DesktopProse | null>(() => (content ? {
    people: content.people, wiki: new Map(content.wiki),
    links: (query, exclude) => call('links', query, exclude),
    // Main holds the token and the cache: it answers the drawable URL.
    image: id => call<string | null>('image', id),
  } : null), [content]);
  const taskWords = taskDetailLabels(locale);
  const { t: drawerT } = drawerWords(locale);
  const writes = content && !content.locked ? { onCommand: loud, onQuietCommand: quiet } : {};
  return <>
    <FlashHost />
    <DrawerFrame task={String(id)} title={title ?? taskWords.loading} hideCloseButton initialPlace="centre"
      words={{ close: taskWords.close, openAsPage: drawerT('place_page'), resize: drawerT('drawer_resize'),
        placeWhere: drawerT('place_where'), placeSplit: drawerT('place_split'), placeSide: drawerT('place_side'), placeCentre: drawerT('place_window') }}
      onClose={closeMe} onFullScreen={() => hand('page')}
      onPlace={(next: Place) => { if (next !== 'centre') hand(next); }}>
      {content && data
        ? <div className="tasks-shell--panel"><DesktopTaskPanel inPanel locale={locale} today={content.today} labels={labels}
          data={data} panel={content.projection.panel} choices={content.projection.choices} attachments={content.projection.attachments}
          deletion={content.projection.deletion} prose={prose} online={content.online} syncing={content.syncing}
          {...writes} busy={writing > 0} draft={draft} onDraftChange={patch => set({ draft: { ...state.draft, ...patch } })}
          dropHintForced={dropHint}
          onOpenTask={task => void call('openTask', task.taskId)} onOpenFocus={task => void call('openFocus', task.taskId)}
          onOpenSpace={spaceId => void call('openSpace', spaceId)} onOpenMine={() => void call('openMine')}
          onMade={made => void call('made', made)} onLeave={() => void call('leave')}
          onUnlinkAnswer={content.locked ? undefined : (deadId, remove) => call('unlink', deadId, remove).then(() => undefined)}
          onAttachFile={taskId => call<boolean>('attach', taskId).catch((error: Error) => { flash(error.message || t('desktop_attachment_failed'), 'danger'); return false; })}
          onOpenAttachment={(_tenant, attachment, openLabels) => call<void>('openFile', attachment, openLabels).catch((error: Error) => { flash(error.message || openLabels.failed, 'danger'); })}
          onLoadPersonPhoto={url => call<string | null>('photo', url).catch(() => null)}
          onPickUpload={(taskId, image) => call<{ id: number; name: string } | null>('pickUpload', taskId, image)}
          onPreviewAttachment={(_tenant, attachment, openLabels) => call<string | null>('preview', attachment.id, openLabels).then(blobOf)
            .catch((error: Error) => { flash(error.message || openLabels.failed, 'danger'); return null; })}
          onCachePreviewAsset={attachmentId => call<string | null>('cachePreview', attachmentId).catch(() => null)}
          onLoadAttachmentThumbnail={content.online ? (_tenant, attachment) => call<string | null>('thumbnail', attachment.id).then(blobOf).catch(() => null) : undefined}
          rowPort={rowPort} openLive={openLive}
          // P6: outbox first, then join — main holds the queue and the row; a store of the room goes back to main's row.
          transport={content.online ? transport : undefined} drained={() => call<boolean>('drained')}
          takeFresh={fresh => call<boolean>('fresh', fresh)} /></div>
        : <div className="piju-task-panel-loading" role="status">{taskWords.loading}</div>}
    </DrawerFrame>
    <ConfirmSlot />
  </>;
}

const localeHeard = new Set<() => void>();
const onLocale = (listener: () => void) => { localeHeard.add(listener); return () => { localeHeard.delete(listener); }; };

/** Every answer main owes this window, or 6 s — then it may close. */
async function settle(): Promise<void> {
  (document.activeElement as HTMLElement | null)?.blur?.();
  const until = Date.now() + 6_000;
  while (inFlight.size > 0 && Date.now() < until) {
    await Promise.race([Promise.allSettled([...inFlight]), new Promise(resolve => setTimeout(resolve, until - Date.now()))]);
  }
}

async function start(): Promise<void> {
  // Main's locale (B2), before a word is drawn; English when main never loaded one.
  await applyLocale(mirroredLocale(), { mirror: false }).catch(() => undefined);
  await Promise.all([
    win.listen<Content>('task:content', ({ payload }) => {
      publishLook(payload.look);
      set({ content: payload, ...(payload.draft ? { draft: payload.draft } : {}) });
    }),
    win.listen<Reply>('task:reply', ({ payload }) => {
      const waiting = replies.get(payload.nonce);
      if (!waiting) return;
      replies.delete(payload.nonce);
      if (payload.error !== undefined) waiting.reject(new Error(payload.error));
      else waiting.resolve(payload.value);
    }),
    win.listen<{ message: string; tone: 'success' | 'danger' }>('task:flash', ({ payload }) => { flash(payload.message, payload.tone); }),
    // Rust's own `DragDropEvent::Enter`/`Leave` (`on_run_event`), forwarded to
    // this window alone — the ring `DesktopTaskPanel`'s DOM listeners would
    // paint on `main`, where `dragDropEnabled: false` lets the browser see it.
    win.listen<{ kind: 'typing' | 'editing'; payload: { task_id: number; by: number } }>('task:whisper', ({ payload }) => whispers.forEach(listener => listener(payload.kind, payload.payload))),
    // Main's queue heard the server keep this description's fork as a comment (collab P8 review S4).
    win.listen<{ tenantId: number; taskId: number }>('task:forkKept', ({ payload }) => {
      flash(t('description_kept_as_comment'), 'warning');
      announceForkKept(payload.tenantId, payload.taskId);
    }),
    win.listen('task:dragenter', () => set({ dropHint: true })),
    win.listen('task:dragleave', () => set({ dropHint: false })),
    // Main closing it: the task is gone, or the reader signed out.
    win.listen('task:close', closeMe),
    // A quit or a language switch: the last writes in, the window stays.
    win.listen('task:flush', async () => {
      window.dispatchEvent(new Event('piju:leave'));
      await settle();
      await call('flushed', state.draft).catch(() => undefined);
    }),
    win.listen<string>(LOCALE_CHANGED, async ({ payload }) => {
      if (payload === desktopLocale()) return;
      await applyLocale(payload, { mirror: false }).catch(() => undefined);
      localeHeard.forEach(listener => listener());
    }),
    // Every close — ⌘W, Escape, the ✕, main's — lets the last writes land, then hands main the unsent words.
    // Rust holds the close while this is heard, and destroys the window on `task:closed`.
    win.listen('tauri://close-requested', async () => { await roomsSettled(); await settle(); await toMain('task:closed', { draft: state.draft }).catch(() => undefined); }),
  ]);
  // An in-app link in the prose opens where main opens it.
  routeInApp((kind, linked) => { void call('link', kind, linked); });
  linksViaMain(note => { void call('postit', note); });
  installTooltips();
  createRoot(document.getElementById('root')!).render(<StrictMode><DesktopTheme><TaskWindow /></DesktopTheme></StrictMode>);
  await toMain('task:ask');
}

export const started = start();
