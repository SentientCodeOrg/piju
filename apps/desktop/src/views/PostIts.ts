/**
 * In-app note post-its — N1 of `dev-docs/2026-09-24-desktop-post-its.md`.
 *
 * The web's own module (`web/notePostIt`) draws, drags, sizes, rolls up and
 * saves them; this file is its port (D1), set on `window.PijuPostItPort`
 * BEFORE the module is imported:
 * - `card` reads the local `notes` row (D2): a missing row after a pull has
 *   landed is gone, before any pull it is "not here yet";
 * - `send` queues `note.update` through the screen's own admission, so a
 *   refusal is the post-it's own state line and a save bumps the revision;
 * - `editor` mounts the web's rich box and hands back the live nodes;
 * - `ready` is the host's first projection; `flash` is the desktop's;
 * - `storeKey` is per profile, so one profile never restores another's desk.
 *
 * ⚠️ ONE HOST AT A TIME, BUT A SAVE KEEPS THE HOST IT WAS OPENED UNDER. A
 * profile switch puts the desk away (flushed, kept for its return) while the
 * next host mounts; each card remembers its own host, so a late save lands in
 * the database it came from.
 */

import { useEffect, useRef } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { refreshEditor } from '../live/editor';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { Db } from '@piju/core/store/db';
import { toHtml } from '@piju/core/prose/html';
import { canEditBoard } from '@piju/core/view/allNotes';
import { notePostItLabels } from '@piju/ui/generated/note-postit';
import { loadEditorModule, mountEditorBox } from '../../../../resources/js/web/editorBox';
import type { Card, NotePostItApi, PostItEditor, PostItPort } from '../../../../resources/js/web/notePostIt/index';
import type { NotePostItSpec } from '../../../../resources/js/web/notePostIt/chrome';
import { afterCommand, type DesktopCommand } from '../actions/commands';
import { onLookChange, POSTIT_COLOURS, publishedLook, type PostitColour } from '../look';
import { t } from '../../../../resources/js/lang/store.js';
import { onNoteAdopted } from '@piju/core/store/apply';
import { entries, HELD, release } from '@piju/core/store/queue';
import { flash } from '../chrome/FlashHost';
import { closeNoteWindowOf } from '../chrome/noteWindows';
import { beforeQuit } from '../platform/quit';
import { askNoteLink, follow } from '../rich/links';
import { standInImages } from '../rich/images';
import { htmlContext, readProse, richWords, seedContext, type DesktopProse } from '../rich/ProseHtml';
import { desktopLocale } from '../screens/workLabels';
import { desktopRoom, outboxDrained } from '../live/room';
import { writeFreshNote } from '@piju/core/store/freshNote';
import type { Transport } from '@piju/core/wire/types';
import type { RoomPort, StoredEvent } from '../../../../resources/js/web/proseEditor/types';

export interface NoteRef { tenantId: number; spaceId: number; id: number }

interface Host {
  db: Db;
  /** The signed-in transport while online, else null: a post-it joins its note's live room only then (P5). */
  transport(): Transport | null;
  profileId: string;
  /** The screen's quiet admission: null when queued, else the refusal's words. */
  command(command: DesktopCommand): Promise<string | null>;
  openNote(note: NoteRef): void;
  ready: Promise<void>;
  /** `mutationsLocked`: a card is read-only while it holds, as every other gesture is. */
  locked(): boolean;
}

type Module = typeof import('../../../../resources/js/web/notePostIt/index');

/** The card's words; "Default (…)" names this reader's own default, as `NotePostItChrome::labels()` does. */
const words = () => {
  const labels = notePostItLabels[desktopLocale() as keyof typeof notePostItLabels] ?? notePostItLabels.en;
  const colour = publishedLook().postitColour;
  const name = labels[`colour${colour[0].toUpperCase()}${colour.slice(1)}` as keyof typeof labels];
  return { ...labels, colourDefault: t('postit_colour_default', { name }) };
};
let host: Host | null = null;
/** This process's start: a held note older than it is one no window of this run made (`settleHeld`). */
const booted = Date.now();
let loaded: Promise<Module> | null = null;
let module: Module | null = null;
/** Each card's note, board prose and the host it was read under. */
const where = new Map<number, { host: Host; note: NoteRef; prose: DesktopProse }>();
/** The workspace a press named, for an id two workspaces' fixtures share (a server id is unique). */
const pressed = new Map<number, number>();
/** Notes on their way into a native window. */
const opening = new Set<number>();
/** Note windows opened, by note: a pop-out on its way when one opens is dropped. */
const windowed = new Map<number, number>();
/** Saves still on their way into the queue — what a quit waits for. */
const sending = new Set<Promise<unknown>>();

function track<T>(sent: Promise<T>): Promise<T> {
  sending.add(sent);
  const done = () => { sending.delete(sent); };
  sent.then(done, done);
  return sent;
}

/** `noteMenu.ts`'s `tooNarrow()` gate — never true inside Tauri, where a post-it is its own window (`beforeShow`). */
export const postItTooNarrow = (): boolean => api()?.tooNarrow() ?? false;

function api(): NotePostItApi | undefined {
  return (window as unknown as { TasksNotePostIt?: NotePostItApi }).TasksNotePostIt;
}

/**
 * One note's card under one host (D2): `null` for "not here yet", a
 * rejection carrying `gone` for a note that is not coming back.
 */
async function cardFor(at: Host, id: number, tenant: number | undefined): Promise<{ card: Card; note: NoteRef; prose: DesktopProse } | null> {
  // A card started under one host never lands under the next: every await re-asks.
  await at.ready;
  if (host !== at) return null;
  const row = await at.db.get<{ tenant_id: number; space_id: number; title: string; body: string | null; postit_colour: string | null }>(
    'select tenant_id, space_id, title, body, postit_colour from notes where id = ? order by tenant_id = ? desc limit 1', [id, tenant ?? 0]);
  if (host !== at) return null;
  if (row === null) {
    // The note's workspace has been pulled and the note is not in it: deleted, or its board lost.
    // A restore names no workspace, so it waits for every one this device knows.
    const pulled = await at.db.get(tenant === undefined
      ? 'select 1 as n from cursors where not exists (select 1 from workspaces where tenant_id not in (select tenant_id from cursors)) limit 1'
      : 'select 1 as n from cursors where tenant_id = ?', tenant === undefined ? [] : [tenant]);
    if (host !== at) return null;
    if (pulled) throw Object.assign(new Error(''), { gone: true });
    return null;
  }
  const note = { tenantId: Number(row.tenant_id), spaceId: Number(row.space_id), id };
  const [canWrite, space, prose] = await Promise.all([
    canEditBoard(at.db, note.tenantId, note.spaceId),
    at.db.get<{ name: string }>('select name from spaces where tenant_id = ? and id = ?', [note.tenantId, note.spaceId]),
    readProse(at.db, note.tenantId, note.spaceId, id),
  ]);
  // The pane opened on it while this read: two editors of one note race (D6).
  if (host !== at || api()?.beingEdited(id)) return null;
  const body = row.body ?? '';
  const writes = canWrite && !at.locked();
  return {
    note, prose,
    card: {
      spec: {
        id, title: row.title, body, canWrite: writes, openUrl: `/notes/${id}/open`, spaceName: space?.name ?? null,
        // Read-only: a remote image reads as its alt text; an attachment is drawn by the window (`postit.ts`).
        noteHtml: toHtml(body, writes ? seedContext(prose) : { ...htmlContext(prose), image: 'attachments' }),
        saveUrl: '', richLabels: richWords().labels,
        // The note's own colour, else the reader's; passing the default is what draws the picker (`chrome.ts`).
        postitColour: row.postit_colour, defaultPostitColour: publishedLook().postitColour,
      },
      labels: words(),
    },
  };
}

/**
 * A save's fields, as a queued `note.update` carries them: the heading and the
 * prose, strings only, and a colour pick — absent unchanged, null the reader's
 * default, else one of the names (`UpdateNote`'s own rule).
 */
export function pickEdits(fields: Record<string, unknown>): { title?: string; body?: string; postitColour?: PostitColour | null } {
  const edits: { title?: string; body?: string; postitColour?: PostitColour | null } = {};
  if (typeof fields.title === 'string') edits.title = fields.title;
  if (typeof fields.body === 'string') edits.body = fields.body;
  const colour = fields.postit_colour;
  if (colour === null || (POSTIT_COLOURS as readonly unknown[]).includes(colour)) edits.postitColour = colour as PostitColour | null;
  return edits;
}

/**
 * The web's rich box mounted into a post-it's panel, answering with the live
 * nodes (D1). `prose` names the board's people and notes for a paste.
 */
export function mountEditor(panel: HTMLElement, spec: NotePostItSpec, prose: DesktopProse | undefined, room?: { port: RoomPort; stored(markdown: string, updatedAt: string | null): void }): PostItEditor {
  const boxId = `tasks-postit-box-${spec.id}`;
  const valueId = `tasks-postit-body-${spec.id}`;
  const unmount = mountEditorBox(panel, {
    chrome: { box: boxId, value: valueId, richHtml: spec.noteHtml, placeholder: words().bodyPlaceholder, label: words().bodyLabel, bubble: true, gutter: false },
    labels: spec.richLabels, seededHtml: spec.noteHtml, markdown: spec.body, boxId, valueId, editable: true,
    // The note's live room (P5); `notePostIt`'s live-save hears the box's `prose:room` itself.
    ...(room === undefined ? {} : { collab: room.port }),
  }, { names: async ids => Object.fromEntries(ids.flatMap(id => { const name = prose?.people.find(person => person.id === id)?.name; return name === undefined ? [] : [[id, name]]; })) });
  // `buildRichEditor()` names the mirror field and never draws it: every host draws its own.
  // ⚠️ The card (`drawPanel`) already drew one, and the engine adopts that chrome rather than
  // redrawing it: a second field of the same id would take the `change`, and nobody listens there.
  const field = panel.querySelector<HTMLTextAreaElement>(`#${valueId}`) ?? panel.appendChild(document.createElement('textarea'));
  field.id = valueId;
  field.hidden = true;
  field.value = spec.body;
  // A paste is rendered here, never by the `/markdown/preview` the CSP refuses — `RichBox`'s
  // rule. The renderer is one module global: each box takes it back as it gains the caret,
  // so a paste never names another board's (or workspace's) people and notes.
  if (prose) {
    panel.addEventListener('focusin', () => void loadEditorModule()
      .then(editor => editor.renderPastesWith(markdown => toHtml(markdown, seedContext(prose)))));
  }
  const images = standInImages(panel, id => prose?.image?.(id));
  const box = panel.querySelector<HTMLElement>(`#${boxId}`)!;
  // A store of the room is what the server holds: the local row takes it (§5.6 item 3).
  const stored = (event: Event) => {
    const { markdown, updatedAt } = (event as CustomEvent<StoredEvent>).detail;
    room?.stored(markdown, updatedAt);
  };
  box.addEventListener('prose:stored', stored);
  return { box, field, unwire: () => { images(); unmount(); box.removeEventListener('prose:stored', stored); } };
}

/** A note's live room, through main's store and transport: null offline (P5). */
function roomOf(at: Host, note: NoteRef): RoomPort | null {
  const transport = at.transport();
  return transport === null ? null : desktopRoom(transport, () => outboxDrained(at.db, note.tenantId, 'note', note.id), 'note', note.id);
}

/**
 * The room's store into the local row, under `writeFreshNote`'s guard: the body alone (the row's
 * title and `updated_by` kept), stamped with the SERVER's `updated_at` — the guard compares it
 * with later pulls, which a local clock ahead or behind would refuse or let through (P5 review 9).
 * Only a server too old to say it falls back to this device's clock.
 */
async function storedInto(at: Host, note: NoteRef, markdown: string, updatedAt: string | null): Promise<boolean> {
  const row = await at.db.get<{ title: string }>('select title from notes where tenant_id = ? and id = ?', [note.tenantId, note.id]);
  return row !== null && writeFreshNote(at.db, { tenantId: note.tenantId, id: note.id, title: row.title, body: markdown, updatedAt: updatedAt ?? new Date().toISOString() });
}

/** A live room's text the server never stored rides as `fork` (§4.5). */
const forkOf = (fields: Record<string, unknown>) => (fields.fork === true && typeof fields.body === 'string' ? { fork: true as const } : {});

const port: PostItPort = {
  async card(id) {
    const at = host;
    if (at === null) return null;
    const read = await cardFor(at, id, pressed.get(id));
    if (read === null) return null;
    where.set(id, { host: at, note: read.note, prose: read.prose });
    return read.card;
  },
  send(id, fields) {
    const edits = pickEdits(fields);
    const sent = (async () => {
      const at = where.get(id);
      if (!at) throw new Error('');
      const refused = await at.host.command({ type: 'note.update', tenantId: at.note.tenantId, noteId: id, edits, ...forkOf(fields) });
      if (refused !== null) throw new Error(refused);
      return edits.title === undefined ? {} : { title: edits.title.trim() };
    })();
    return track(sent);
  },
  editor: (panel, spec) => {
    const at = where.get(spec.id);
    const port = at && roomOf(at.host, at.note);
    return mountEditor(panel, spec, at?.prose, at && port ? { port, stored: (markdown, updatedAt) => void storedInto(at.host, at.note, markdown, updatedAt) } : undefined);
  },
  ready: () => host?.ready ?? Promise.resolve(),
  flash: message => { flash(message, 'danger'); },
  // A box's own profile, never the one installed since: a late write lands on the desk it came from.
  storeKey: id => `app.postits:${((id === undefined ? undefined : where.get(id)?.host) ?? host)?.profileId ?? 'none'}`,
  // N2 (owner): in the desktop app every opener — the press, the note menu, the editor's
  // link row, a restore of an earlier build's in-app desk — goes to the native window.
  // Outside Tauri (tests, a browser) there is no window to open: the in-app box stays.
  get beforeShow() {
    return isTauri() ? (id: number) => {
      // One at a time per note: two restores racing a pull never open it twice.
      if (!opening.has(id)) { opening.add(id); void popOut(id, pressed.get(id)).finally(() => opening.delete(id)); }
      return false;
    } : undefined;
  },
};

/**
 * A link on a post-it never navigates the window: "Open note" opens the pane
 * on it, and a prose link goes where `follow()` sends every other one.
 */
function onLink(event: MouseEvent): void {
  const link = (event.target as Element | null)?.closest?.('[data-postit] a[href]');
  if (!link) return;
  event.preventDefault();
  if (link.classList.contains('tasks-postit-button')) {
    const at = where.get(Number(link.closest('[data-postit]')!.getAttribute('data-postit')));
    at?.host.openNote(at.note);
    return;
  }
  if (link.closest('[contenteditable="true"]') && !(event.metaKey || event.ctrlKey)) return;
  if (!askNoteLink(event, link)) follow(link.getAttribute('href') ?? '');
}

/**
 * Native post-its — N2 and D4. A `postit-<tenant>-<id>` window (`postit.ts`)
 * runs the same module and owns no database: it asks main by events, and main
 * answers only for a pair in this map, under the host it was popped out from.
 */
const popped = new Map<string, Entry>();
/**
 * One window: `key` is the pair its label names, for good; `note` is the note
 * as it now is — a note made offline (⌃⌥N) takes its server id while its
 * window stays open (`onNoteAdopted`).
 */
interface Entry { host: Host; note: NoteRef; sent: string; key: Pair; images?: Record<number, string> }
/** Each closing window's `postit:closed`, awaited — sent after its last save is acked. */
const closed = new Map<string, () => void>();
const closing = new Map<string, Promise<void>>();
const puttingAway = new Set<string>();

interface Pair { tenant: number; id: number }
/** Where a native post-it stands, in logical pixels, and whether it floats over other apps. */
export interface NativeSpot {
  x?: number; y?: number; w?: number; h?: number; shaded?: boolean; onTop?: boolean;
  /** Up (N4): set on open, cleared on a close the reader made — never by a quit, a switch or a sign-out. */
  open?: boolean;
  /**
   * Made by ⌃⌥N, as it was made: closed by the reader still like that (or,
   * never sent, still empty), it is deleted — never a note somebody wrote in.
   */
  made?: { title: string; updatedAt: string | null };
}

/** Rust's `postit_label`: a local (negative) id is written `n<id>`. */
const labelOf = (tenant: number, id: number) => `postit-${tenant}-${id < 0 ? `n${-id}` : id}`;
const pairOf = (note: NoteRef) => `${note.tenantId}:${note.id}`;
/** A note's window, by the note as it now is — never by label: a note made offline keeps its first label. */
const findEntry = (tenant: number | undefined, id: number) =>
  [...popped].find(([, one]) => one.note.id === id && (tenant === undefined || one.note.tenantId === tenant));
/** `tenant:local` → server id, for every note this host's device made and the server has named since (cleared per host: local ids are per database). */
const renamed = new Map<string, number>();
/** Windows that would not open: said once each, not at every pull's retry. */
const refusedOnce = new Set<string>();
const nativeKey = (profileId: string) => `desktop.postits.native:${profileId}`;

function nativeSpots(profileId: string): Record<string, NativeSpot> {
  try {
    const read: unknown = JSON.parse(localStorage.getItem(nativeKey(profileId)) ?? '{}');
    return read !== null && typeof read === 'object' ? read as Record<string, NativeSpot> : {};
  } catch {
    return {};
  }
}

function keepSpot(profileId: string, pair: string, spot: NativeSpot | null): void {
  const all = nativeSpots(profileId);
  if (spot === null) delete all[pair];
  else all[pair] = spot;
  try { localStorage.setItem(nativeKey(profileId), JSON.stringify(all)); } catch { /* a spot not kept opens at the default */ }
}

function markOpen(profileId: string, pair: string, open: boolean): void {
  const spot = nativeSpots(profileId)[pair];
  if (spot || open) keepSpot(profileId, pair, { ...spot, open });
}

/** A signed-out profile's windows are not for whoever signs in next: its desk goes with its data. */
export function forgetNativeDesk(profileId: string): void {
  try { localStorage.removeItem(nativeKey(profileId)); } catch { /* nothing kept, nothing to forget */ }
}

/** N4: reopen this host's windows that were up at quit — without taking anybody's focus. */
function restoreNative(at: Host): void {
  for (const [pair, spot] of Object.entries(nativeSpots(at.profileId))) {
    const [tenant, id] = pair.split(':').map(Number);
    if (spot?.open !== true || findEntry(tenant, id) || opening.has(id)) continue;
    opening.add(id);
    void popOut(id, tenant, true).finally(() => opening.delete(id));
  }
}

/** Open a note in a window of its own — or raise the one it is already in. */
async function popOut(id: number, tenant?: number, restoring = false): Promise<boolean> {
  const at = host;
  if (at === null || id === 0) return false;
  // Its note window comes down first, flushed: two editors of one note race (D6). Counted
  // BEFORE the wait: a window opening meanwhile drops this one (`putDownPostIt`).
  const mine = windowed.get(id) ?? 0;
  await closeNoteWindowOf(id);
  if (host !== at || (windowed.get(id) ?? 0) !== mine) return false;
  // Already up — under whatever label it opened with: raised, never a second window.
  const up = findEntry(tenant, id);
  if (up) {
    const spot = nativeSpots(at.profileId)[pairOf(up[1].note)];
    await invoke('postit_open', {
      tenant: up[1].key.tenant, id: up[1].key.id, x: spot?.x ?? null, y: spot?.y ?? null,
      w: spot?.w ?? 320, h: spot?.h ?? 240, onTop: spot?.onTop === true, focused: !restoring,
    }).catch(() => {});
    return true;
  }
  let read: Awaited<ReturnType<typeof cardFor>>;
  try {
    read = await cardFor(at, id, tenant);
  } catch (error) {
    // Gone (deleted, its board lost, a tombstone pulled while the app was shut): an earlier
    // build's desk entry and the window's own are forgotten, as N1's restore does.
    if ((error as { gone?: boolean }).gone) {
      api()?.forget(id);
      if (tenant !== undefined) keepSpot(at.profileId, `${tenant}:${id}`, null);
    }
    return false;
  }
  // Not here yet (an entry stays for the restore after the next pull), or the pane is editing it (D6).
  // Signed out (or switched) meanwhile: nothing opens for the profile that left.
  if (read === null || host !== at) return false;
  // An in-app box (an earlier build's) comes down, flushed, and its desk entry is lowered, so
  // it is popped out once and never restored beside its window; its last pause is in first.
  api()?.shut(id);
  api()?.lower(id);
  await Promise.allSettled([...sending]);
  if (host !== at) return false;
  // Named by the server while this read: the window is the real note's (its spot moved with it).
  const real = renamed.get(pairOf(read.note));
  const note = real === undefined ? read.note : { ...read.note, id: real };
  // Opened by another press while this one read.
  if (findEntry(note.tenantId, note.id)) return popOut(note.id, note.tenantId, restoring);
  const label = labelOf(note.tenantId, note.id);
  // A fork's copy still holds this label (its window opened as the original, D3): it comes down first, flushed.
  const holder = popped.get(label);
  if (holder && holder.note.id !== note.id) {
    await closeNative(label);
    if (host !== at || popped.has(label)) return false;
  }
  // A note window opened while this read: it won.
  if ((windowed.get(id) ?? 0) !== mine) return false;
  popped.set(label, { host: at, note, sent: '', key: { tenant: note.tenantId, id: note.id } });
  const spot = nativeSpots(at.profileId)[pairOf(note)];
  try {
    await refreshEditor();
    await invoke('postit_open', {
      tenant: note.tenantId, id: note.id, x: spot?.x ?? null, y: spot?.y ?? null,
      w: spot?.w ?? 320, h: spot?.h ?? 240, onTop: spot?.onTop === true, focused: !restoring,
    });
  } catch (error) {
    popped.delete(label);
    if (!refusedOnce.has(label)) {
      refusedOnce.add(label);
      flash(error instanceof Error && error.message ? error.message : String(error), 'danger');
    }
    return false;
  }
  // Signed out while it opened: it goes, and the desk that was forgotten is not written back.
  if (host !== at) { void closeNative(label, true); return false; }
  markOpen(at.profileId, pairOf(note), true);
  return true;
}

/** Send a window its note, where it changed since the last send; a note gone closes it and forgets its spot. */
async function answer(label: string): Promise<void> {
  const entry = popped.get(label);
  if (!entry) return;
  let read: Awaited<ReturnType<typeof cardFor>>;
  try {
    read = await cardFor(entry.host, entry.note.id, entry.note.tenantId);
  } catch (error) {
    if ((error as { gone?: boolean }).gone) {
      keepSpot(entry.host.profileId, `${entry.note.tenantId}:${entry.note.id}`, null);
      await closeNative(label);
    }
    return;
  }
  if (read === null || popped.get(label) !== entry) return;
  entry.note = read.note;
  // The window holds no token: its body's attachment images are resolved here and
  // re-sent once drawable ('' asked, or refused — the stand-in stays).
  const images = entry.images ??= {};
  for (const [, n] of read.card.spec.body.matchAll(/\/attachments\/(\d+)\//g)) {
    const asked = Number(n);
    if (asked in images) continue;
    images[asked] = '';
    void read.prose.image?.(asked).then(url => {
      if (url && popped.get(label) === entry) { images[asked] = url; void answer(label); }
    });
  }
  // Only the note is compared: the window's own roll-up and pin are its to keep. The
  // card speaks as the window's pair (its boxes and ids), even once the note has its server id.
  const content = { card: { ...read.card, spec: { ...read.card.spec, id: entry.key.id } }, people: read.prose.people, wiki: [...read.prose.wiki], images };
  const json = JSON.stringify(content);
  if (json === entry.sent) return;
  entry.sent = json;
  const spot = nativeSpots(entry.host.profileId)[`${read.note.tenantId}:${read.note.id}`];
  await emitTo(label, 'postit:content', {
    tenant: entry.key.tenant, id: entry.key.id, ...content, shaded: spot?.shaded === true, onTop: spot?.onTop === true, look: publishedLook(),
    // ⌃⌥N's note: typed into at once.
    made: spot?.made !== undefined,
  });
}

/** Every window of this host, re-sent what a pull (or a lock) changed. */
function pushNative(at: Host | null): void {
  for (const [label, entry] of popped) if (entry.host === at) void answer(label);
}

/**
 * Ask one window to write its pause and close; resolved on its
 * `postit:closed`, which it sends only once main has acked every save — the
 * pair stays answered until then, so a late follow-up save still lands.
 * ponytail: an 8 s backstop for a dead webview alone, inside Rust's 15 s one for Quit.
 */
function closeNative(label: string, away = false): Promise<void> {
  const entry = popped.get(label);
  if (!entry) return Promise.resolve();
  // Put away (a quit, a switch, a sign-out): still up, for the next launch (N4).
  if (away) puttingAway.add(label);
  const already = closing.get(label);
  if (already) return already;
  const done = new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); closed.delete(label); closing.delete(label); puttingAway.delete(label); popped.delete(label); resolve(); };
    const timer = setTimeout(finish, 8_000);
    closed.set(label, finish);
    emitTo(label, 'postit:flush', { tenant: entry.key.tenant, id: entry.key.id }).catch(finish);
  });
  closing.set(label, done);
  return done;
}

/**
 * D4's post-it → main events, each dropped unless its `{tenant, id}` is popped
 * out. The pair is Rust's (`postit_emit` stamps the window's own label), never
 * the window's say-so.
 */
function listenNative(): void {
  const on = <T extends Pair>(event: string, run: (label: string, entry: Entry, payload: T) => unknown) =>
    listen<T>(event, ({ payload }) => {
      const label = labelOf(Number(payload?.tenant), Number(payload?.id));
      const entry = popped.get(label);
      if (entry) void run(label, entry, payload);
    });
  void Promise.all([
    on('postit:ask', label => { popped.get(label)!.sent = ''; return answer(label); }),
    // The ack is the answer: sent only once `note.update` is in the queue, or refused.
    // `base`: the body the window was edited from (notes D3) — a body somebody else moved forks, and `onNoteAdopted` follows it.
    on<Pair & { nonce: number; edits: Record<string, unknown>; base?: unknown }>('postit:save', async (label, entry, { tenant, id, nonce, edits, base }) => {
      const picked = pickEdits(edits ?? {});
      const from = picked.body !== undefined && typeof base === 'string' ? { from: { body: base } } : {};
      const refused = await track(entry.host.command({ type: 'note.update', tenantId: entry.note.tenantId, noteId: entry.note.id, edits: picked, ...from, ...forkOf(edits ?? {}) }))
        .catch((error: unknown) => (error instanceof Error ? error.message : '') || 'refused');
      await emitTo(label, 'postit:reply', { tenant, id, nonce, refused });
    }),
    // P5: the window's ticket for its own note's live room, asked through main's outbox and transport.
    on<Pair & { nonce: number }>('postit:ticket', async (label, entry, { tenant, id, nonce }) => {
      const answer = await roomOf(entry.host, entry.note)?.ticket() ?? null;
      await emitTo(label, 'postit:ticket-reply', { tenant, id, nonce, answer });
    }),
    // P5: the room stored — the row takes it, so main's next push draws what the room says.
    on<Pair & { markdown: string; updatedAt?: string | null }>('postit:stored', (_, entry, { markdown, updatedAt }) => {
      if (typeof markdown === 'string') void storedInto(entry.host, entry.note, markdown, typeof updatedAt === 'string' ? updatedAt : null);
    }),
    on<Pair & NativeSpot>('postit:geometry', (_, entry, { x, y, w, h, shaded, onTop }) => {
      const pair = `${entry.note.tenantId}:${entry.note.id}`;
      if ([x, y, w, h].every(Number.isFinite)) keepSpot(entry.host.profileId, pair, { ...nativeSpots(entry.host.profileId)[pair], x, y, w, h, shaded: shaded === true, onTop: onTop === true });
    }),
    // "Open note" opens the pane on it (which closes the window, D6); any other link goes where `follow()` sends it.
    on<Pair & { href: string }>('postit:follow', (label, entry, { href }) => {
      // Flushed and closed BEFORE the pane draws: never two editors of one note.
      if (href === `/notes/${entry.note.id}/open`) void closeNative(label).then(() => entry.host.openNote(entry.note));
      else follow(String(href ?? ''));
      // Main may be hidden in the tray (D7): shown, then focused.
      const main = getCurrentWindow();
      void main.show().then(() => main.setFocus()).catch(() => {});
    }),
    // The editor's "Open as post-it" on another note, from inside a window: that note's own window.
    on<Pair & { other: number }>('postit:open', (_, entry, { other }) => popOut(Number(other), entry.note.tenantId)),
    on('postit:closed', (label, entry) => {
      // The reader's own close (its bar, Escape, ⌘W, the pane taking it): not reopened at the next launch.
      if (!puttingAway.has(label)) markOpen(entry.host.profileId, pairOf(entry.note), false);
      // ⌃⌥N's note closed by the reader with nothing in it goes: no empty note left behind.
      if (!closing.has(label)) void dropIfEmpty(entry);
      popped.delete(label);
      closed.get(label)?.();
    }),
  ]).catch(error => { console.error('Native post-its are not wired:', error); });
  // The look is main's (`DesktopTheme`): every window repaints with it.
  onLookChange(() => {
    for (const [label, entry] of popped) void emitTo(label, 'postit:look', { tenant: entry.key.tenant, id: entry.key.id, look: publishedLook() });
  });
  // A note deleted here (offline too) takes its window down, and its spot with it.
  afterCommand(command => {
    if (command.type !== 'note.delete') return;
    const found = findEntry(command.tenantId, command.noteId);
    if (!found) return;
    keepSpot(found[1].host.profileId, `${command.tenantId}:${command.noteId}`, null);
    void closeNative(found[0]);
  });
  // A note made offline takes its server id: its window, and its spot, follow it.
  // Put away too (no window): its stored spot moves, so it restores as the real note.
  // A fork (notes D3, a positive id) moves them onto the copy the same way — but the
  // original stays a note of its own, so opening it later is never sent to the copy.
  onNoteAdopted((tenant, local, real) => {
    if (local < 0) renamed.set(`${tenant}:${local}`, real);
    const found = findEntry(tenant, local);
    if (found) found[1].note = { ...found[1].note, id: real };
    const profileId = found?.[1].host.profileId ?? host?.profileId;
    if (profileId === undefined) return;
    const spot = nativeSpots(profileId)[`${tenant}:${local}`];
    if (!spot) return;
    keepSpot(profileId, `${tenant}:${local}`, null);
    keepSpot(profileId, `${tenant}:${real}`, spot);
  });
}

/**
 * ⌃⌥N's note the reader closed still empty (its made title, or none, and no
 * body): deleted, so no empty note is left behind. A kept note keeps its
 * spot, losing only `made`.
 */
async function dropIfEmpty(entry: Entry): Promise<void> {
  const pair = pairOf(entry.note);
  const spot = nativeSpots(entry.host.profileId)[pair];
  const made = spot?.made;
  if (!made) return;
  const row = await entry.host.db.get<{ title: string; body: string | null; updated_at: string | null }>(
    'select title, body, updated_at from notes where tenant_id = ? and id = ?', [entry.note.tenantId, entry.note.id]);
  // Judged on what it holds, never on its stamp: the pull after the push always
  // brings a newer `updated_at`, so a stamp rule kept every synced empty note.
  // Empty now loses nothing, whoever emptied it.
  const title = row?.title.trim() ?? '';
  const untouched = row !== null && (title === '' || title === made.title) && (row.body ?? '').trim() === '';
  if (untouched) {
    await entry.host.command({ type: 'note.delete', tenantId: entry.note.tenantId, noteId: entry.note.id });
    keepSpot(entry.host.profileId, pair, null);
  } else {
    keepSpot(entry.host.profileId, pair, { ...nativeSpots(entry.host.profileId)[pair], made: undefined });
  }
}

/**
 * ⌃⌥N's notes still HELD from before this run (a crash, a quit) whose window
 * is not coming back up: untouched, cancelled — the create never leaves;
 * written in, released. One whose spot is up waits for its restore.
 * ⚠️ THE RUN, NOT THE HOST: a remount (a locale, a profile switched back) would
 * delete an empty note the Notes pane has open this minute.
 */
async function settleHeld(at: Host, before: number): Promise<void> {
  const spots = nativeSpots(at.profileId);
  for (const entry of await entries(at.db)) {
    const pair = `${entry.tenantId}:${-entry.seq}`;
    if (entry.nextAt !== HELD || entry.at >= before || spots[pair]?.open === true) continue;
    const row = await at.db.get<{ title: string; body: string | null }>('select title, body from notes where tenant_id = ? and id = ?', [entry.tenantId, -entry.seq]);
    if (row === null) continue;
    if (row.title === entry.args.title && (row.body ?? '').trim() === '') {
      if (await at.command({ type: 'note.delete', tenantId: entry.tenantId, noteId: -entry.seq }) === null) keepSpot(at.profileId, pair, null);
    } else {
      await release(at.db, entry.seq);
    }
  }
}

/**
 * ⌃⌥N and the tray's New Note: a note just made (`quickRelay.ts`) opens as a
 * post-it, typed into at once — and is deleted if closed with nothing in it.
 */
export async function openNewNote(note: { tenantId: number; id: number }): Promise<boolean> {
  const at = host;
  if (at === null) return false;
  const row = await at.db.get<{ title: string; updated_at: string | null }>(
    'select title, updated_at from notes where tenant_id = ? and id = ?', [note.tenantId, note.id]);
  if (row === null || host !== at) return false;
  const pair = `${note.tenantId}:${note.id}`;
  keepSpot(at.profileId, pair, { ...nativeSpots(at.profileId)[pair], made: { title: row.title, updatedAt: row.updated_at } });
  return popOut(note.id, note.tenantId);
}

function load(): Promise<Module> {
  if (loaded === null) {
    if (isTauri()) listenNative();
    (window as unknown as { PijuPostItPort?: PostItPort }).PijuPostItPort = port;
    document.addEventListener('click', onLink, true);
    document.addEventListener('auxclick', onLink, true);
    // Once, not per host: a profile switch's put-away sends are what a close waits for.
    beforeQuit(flushPostIts);
    loaded = import('../../../../resources/js/web/notePostIt/index').then(done => (module = done));
  }
  return loaded;
}

/**
 * Write every open post-it's pause and wait for each save to reach the queue.
 * ponytail: three rounds, so a save the queue keeps refusing cannot hold the quit.
 */
export async function flushPostIts(): Promise<void> {
  // Every native window too: flushed, acked and closed — a quit, a profile switch
  // and a sign-out (`runtime.ts` calls this before each) alike.
  const natives = Promise.all([...popped.keys()].map(label => closeNative(label, true)));
  for (let round = 0; round < 3 && module; round++) {
    module.flushAll();
    await new Promise(resolve => setTimeout(resolve, 0));
    if (sending.size === 0) break;
    await Promise.allSettled([...sending]);
  }
  await natives;
  // A window's last saves are acked before its `postit:closed`; what is still going in is waited for.
  await Promise.allSettled([...sending]);
}

/** The note's post-it down, flushed — the note is opening in an editor elsewhere (D6). */
export function putDownPostIt(id: number): Promise<void> {
  windowed.set(id, (windowed.get(id) ?? 0) + 1);
  api()?.shut(id);
  return Promise.all([...popped].filter(([, entry]) => entry.note.id === id).map(([label]) => closeNative(label))).then(() => undefined);
}

/**
 * The host for one signed-in profile: answers the note press — a post-it, or
 * the pane where one cannot open (a temp id, a window too narrow).
 */
export function usePostIts({ db, profileId, projected, syncedAt, locked, editing, command, openNote, transport = null }: {
  db: Db; profileId?: string; projected: boolean;
  /** The signed-in transport while online (P5: a post-it's live room), else null. */
  transport?: Transport | null;
  /** The last successful pull: a desk restored before its notes arrived is put back once they have. */
  syncedAt: string | null;
  locked: boolean;
  /** The note the Notes pane is editing: its post-it comes down, flushed — two editors of one note race. */
  editing: number | null;
  command(command: DesktopCommand): Promise<string | null>;
  openNote(note: NoteRef): void;
}): (note: NoteRef) => void {
  // Each host keeps its own render's callbacks: one being replaced still saves into ITS database.
  const own = useRef<{ db: Db; command(command: DesktopCommand): Promise<string | null>; openNote(note: NoteRef): void; locked: boolean; transport: Transport | null } | null>(null);
  if (own.current?.db === db) Object.assign(own.current, { command, openNote, locked, transport });
  const ready = useRef(() => {});

  useEffect(() => {
    let resolve!: () => void;
    const live = { db, command, openNote, locked, transport };
    own.current = live;
    const mine: Host = {
      db, profileId: profileId ?? 'default',
      command: value => live.command(value),
      // Down, flushed, BEFORE the route moves: the pane and the post-it never edit one note together.
      openNote: note => { api()?.shut(note.id); live.openNote(note); },
      ready: new Promise<void>(done => { resolve = done; }),
      locked: () => live.locked,
      transport: () => live.transport,
    };
    ready.current = resolve;
    host = mine;
    renamed.clear();
    // Every host restores its own desk; the module's own load-time restore is
    // the first host's, and `show()` refuses a second of one note.
    void load().then(() => mine.ready).then(() => (host === mine ? settleHeld(mine, booted).catch(() => {}) : undefined))
      .then(() => { if (host === mine) { api()?.restore(); if (isTauri()) restoreNative(mine); } });
    return () => {
      module?.putAway();
      if (host === mine) host = null;
    };
  }, [db, profileId]);

  useEffect(() => { if (projected) ready.current(); }, [projected, db, profileId]);
  // A pull: what changed is re-sent, and a window whose note had not arrived yet is reopened.
  useEffect(() => { if (syncedAt !== null) void host?.ready.then(() => { api()?.restore(); pushNative(host); if (host && isTauri()) restoreNative(host); }); }, [syncedAt]);
  // A lock (or its end) redraws the desk, read-only while it holds.
  useEffect(() => { module?.putAway(); void host?.ready.then(() => { api()?.restore(); pushNative(host); }); }, [locked]);
  useEffect(() => { if (editing !== null) void putDownPostIt(editing); }, [editing]);

  return note => {
    const postIts = api();
    if (note.id <= 0 || !postIts || postItTooNarrow()) openNote(note);
    else { pressed.set(note.id, note.tenantId); postIts.show(note.id); }
  };
}
