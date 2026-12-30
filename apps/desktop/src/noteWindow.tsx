/**
 * A note in a window of its own — a note link's "Open" on the desktop, so
 * main never leaves what it shows (owner, 2026-10-01); `chrome/noteWindows.ts`
 * is main's side.
 *
 * `note_open` builds it, labelled `note-<tenant>-<id>` (`n<id>` for a note not
 * yet sent). It draws main's own Notes pane (`Notes alone`) and owns no
 * database (D4 of the post-its plan): main pushes the note as `note:content`
 * after every change, and every write or question goes to main as a
 * `note:call` through Rust's `note_emit`, answered as `note:reply`. A close
 * unmounts the pane first, so its last title and body saves are sent, then
 * waits for them.
 */

import { StrictMode, useEffect, useMemo, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { AllNotes, NotesScreenFolder } from '@piju/core/view/allNotes';
import type { Transport } from '@piju/core/wire/types';
import type { DesktopCommand } from './actions/commands';
import { ConfirmSlot } from './chrome/ConfirmSlot';
import { flash, FlashHost } from './chrome/FlashHost';
import { installDesktopContextMenu } from './chrome/contextMenu';
import { DesktopTheme } from './DesktopTheme';
import { applyLocale, desktopLocale, LOCALE_CHANGED, mirroredLocale } from './locale';
import { publishLook, type DesktopLook } from './look';
import { linksViaMain, routeInApp } from './rich/links';
import { roomsSettled } from './live/room';
import { listenForFormatMenu } from './rich/formatMenu';
import type { DesktopProse } from './rich/ProseHtml';
import { workLabels } from './screens/workLabels';
import { Notes, type DesktopNote } from './views/Notes';
import { t } from '../../../resources/js/lang/store.js';
import { installTooltips } from '../../../resources/js/web/tooltip';
import './taskWindow.css';

interface Content {
  selected: DesktopNote; data: AllNotes; folders: NotesScreenFolder[];
  people: DesktopProse['people']; wiki: [string, number][]; online: boolean; locked: boolean; look: DesktopLook;
}
interface Reply { nonce: number; value?: unknown; error?: string }

const win = getCurrentWindow();
installDesktopContextMenu();
listenForFormatMenu();

let state: { content: Content | null; writing: number } = { content: null, writing: 0 };
const heard = new Set<() => void>();
const set = (patch: Partial<typeof state>) => { state = { ...state, ...patch }; heard.forEach(listener => listener()); };
const subscribe = (listener: () => void) => { heard.add(listener); return () => { heard.delete(listener); }; };

const replies = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
const inFlight = new Set<Promise<unknown>>();
let nonce = 0;

/** Everything to main, and this window's own title and close — Rust applies those to the caller alone (`note_emit`). */
const toMain = (event: string, payload: object = {}) => invoke('note_emit', { event, payload });
const closeMe = () => { void toMain('note:close').catch(() => undefined); };

/** One question to main, answered as `note:reply` — or given up after 15 s, as the task window does. */
export function call<T>(method: string, ...args: unknown[]): Promise<T> {
  const asked = new Promise<T>((resolve, reject) => {
    const n = ++nonce;
    const timer = setTimeout(() => { replies.delete(n); reject(new Error(t('desktop_change_save_failed'))); }, 15_000);
    replies.set(n, {
      resolve: value => { clearTimeout(timer); (resolve as (value: unknown) => void)(value); },
      reject: error => { clearTimeout(timer); reject(error); },
    });
    toMain('note:call', { method, args, nonce: n }).catch((error: unknown) => {
      clearTimeout(timer);
      replies.delete(n);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
  // ⚠️ NOT "Open as post-it": main answers it only once THIS window has closed — for its own
  // note — and the close waits for what is in flight, so counting it would hold the close 6 s.
  if (method !== 'postit') inFlight.add(asked);
  const done = () => { inFlight.delete(asked); };
  asked.then(done, done);
  return asked;
}

/** A write through main's queue: `false` (said) when refused. */
async function write(command: DesktopCommand): Promise<boolean> {
  set({ writing: state.writing + 1 });
  const refused = await call<string | null>('command', command)
    .catch((error: Error) => error.message || t('desktop_change_save_failed'))
    .finally(() => set({ writing: state.writing - 1 }));
  if (refused !== null) flash(refused, 'danger');
  return refused === null;
}

/** The pane's share requests, sent by main — only this note's own (`noteWindows.ts`). */
const transport: Transport = request => call('transport', request);

const localeHeard = new Set<() => void>();
const onLocale = (listener: () => void) => { localeHeard.add(listener); return () => { localeHeard.delete(listener); }; };

function NoteWindow() {
  const { content, writing } = useSyncExternalStore(subscribe, () => state);
  const locale = useSyncExternalStore(onLocale, desktopLocale);
  const labels = useMemo(workLabels, [locale]);
  const title = content?.selected.title;
  useEffect(() => { if (title) void toMain('note:title', { title }).catch(() => undefined); }, [title]);
  const prose = useMemo<DesktopProse | null>(() => (content ? {
    people: content.people, wiki: new Map(content.wiki),
    links: (query, exclude) => call('links', query, exclude),
    // Main holds the token and the cache: it answers the drawable URL.
    image: id => call<string | null>('image', id),
  } : null), [content]);
  if (!content) return <div className="piju-task-panel-loading" role="status">{t('loading')}</div>;
  return <Notes alone data={content.data} folders={content.folders} selectedId={content.selected.id} selected={content.selected}
    labels={labels} prose={prose} online={content.online} transport={content.online ? transport : undefined}
    busy={writing > 0} onCommand={content.locked ? undefined : write}
    // A delete, or the pane handing the note to a post-it: the window has nothing left to show.
    // Another note ("Linked from"): where any note link goes — its own window.
    onSelect={note => { if (!note) closeMe(); else void call('link', 'note', note.id); }}
    onOpenTask={task => void call('openTask', task.taskId)}
    pickUploadToNote={image => call<{ id: number; name: string } | null>('pickUpload', image)}
    // D5: somebody else's newer text — main writes the one row and pushes it back.
    takeFresh={fresh => call<boolean>('fresh', fresh)}
    // P5: outbox first, then join — main holds the queue.
    drained={() => call<boolean>('drained')} />;
}

let root: ReturnType<typeof createRoot> | null = null;

/** Every answer main owes this window, or 6 s — then it may close. */
async function settle(): Promise<void> {
  (document.activeElement as HTMLElement | null)?.blur?.();
  const until = Date.now() + 6_000;
  while (inFlight.size > 0 && Date.now() < until) {
    await Promise.race([Promise.allSettled([...inFlight]), new Promise(resolve => setTimeout(resolve, until - Date.now()))]);
  }
}

async function start(): Promise<void> {
  await applyLocale(mirroredLocale(), { mirror: false }).catch(() => undefined);
  await Promise.all([
    win.listen<Content>('note:content', ({ payload }) => { publishLook(payload.look); set({ content: payload }); }),
    win.listen<Reply>('note:reply', ({ payload }) => {
      const waiting = replies.get(payload.nonce);
      if (!waiting) return;
      replies.delete(payload.nonce);
      if (payload.error !== undefined) waiting.reject(new Error(payload.error));
      else waiting.resolve(payload.value);
    }),
    // Main closing it: the note is gone, opened elsewhere, or the reader signed out.
    win.listen('note:close', closeMe),
    // Its note forked (notes D3): main moved it onto the copy, and the next push draws that.
    win.listen('note:forked', () => { flash(t('desktop_note_forked'), 'warning'); }),
    // A quit or a language switch: the last writes in, the window stays.
    win.listen('note:flush', async () => { await settle(); await call('flushed').catch(() => undefined); }),
    win.listen<string>(LOCALE_CHANGED, async ({ payload }) => {
      if (payload === desktopLocale()) return;
      await applyLocale(payload, { mirror: false }).catch(() => undefined);
      localeHeard.forEach(listener => listener());
    }),
    // Every close: the pane unmounts (its title and body save on the way out), those land, then Rust lets it go.
    win.listen('tauri://close-requested', async () => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      // The body's last keystrokes reach Node first, or the unmount keeps them as a copy (collab P8 review S3).
      await roomsSettled();
      root?.unmount();
      root = null;
      await settle();
      await toMain('note:closed').catch(() => undefined);
    }),
  ]);
  // An in-app link in the prose: a note opens in its own window, a task where main opens it.
  routeInApp((kind, linked) => { void call('link', kind, linked); });
  linksViaMain(note => { void call('postit', note); });
  installTooltips();
  root = createRoot(document.getElementById('root')!);
  root.render(<StrictMode><DesktopTheme><FlashHost /><NoteWindow /><ConfirmSlot /></DesktopTheme></StrictMode>);
  await toMain('note:ask');
}

export const started = start();
