/**
 * The step-0 vocabulary every P1 batch codes against (collaborative-editing
 * plan §7 P0). A batch owns `proseEditor/<module>.ts` and its test, and reaches
 * the rest of the editor only through what is declared here.
 *
 * ⚠️ IMPORTS NOTHING THAT LOADS THE OLD EDITOR: `rich/host` and `rich/chrome`
 * are `import type` only, so this module never drags `rich/editor` (or its
 * roster) into a prose document (plan §4.2).
 */
import type { Command, Plugin, Transaction } from 'prosemirror-state';
import { StepMap, type Mappable } from 'prosemirror-transform';
import type { EditorView } from 'prosemirror-view';

import type { RichEditorLabels } from '../rich/chrome';
import type { RichBoxIsland, RichBoxPorts } from '../rich/host';

/** What `POST …/collab-ticket` grants (plan §5.2): `CollabTicketController`'s answer. */
export interface Ticket {
  collab?: true;
  ticket: string;
  schema: number;
  /** `note.{id}` | `task.{id}`: the room's name. */
  doc: string;
  role?: 'rw' | 'ro';
  /** Where Node listens (`wss://{host}/collab/`). */
  url: string;
}

/** A ticket refused (`off`, `too_large`, `binned`, `cohort`). */
export interface NoTicket {
  collab: false;
  reason: string;
}

/**
 * The room a box may join (plan §4.5). The box asks `ticket()` itself, so a
 * host never gates on the meta's `collab` word (P4 review: the ticket decides);
 * the box skips asking only where that word is `off` (no ticket can be granted).
 *
 * What the host hears back are events on the `[data-rich]` box (strings, so a
 * host names them without loading this chunk):
 * - `prose:room` `{bound: true}` on joining; `{bound: false, stored, keep}` on
 *   leaving — `stored` is the host's base from now on: the server's last word
 *   when Node closed the room, the room's own text when the box simply went
 *   (Node has it, or `keep`). `keep` says this client holds edits the server
 *   never acknowledged (or, on a close, never stored), so the host saves them
 *   as a copy (`fork: true`); `unloading` that the page is going (the host
 *   saves with `keepalive`). Without `keep` the host sends NO body: the room's
 *   is the room's. While bound the box also carries `data-rich-room`, and the
 *   host's classic writers and refills stand down (§5.6);
 * - `prose:stored` `{markdown, sha, updatedAt}`: a store landed (the desktop
 *   writes its local row, stamped with the server's own `updated_at`);
 * - `prose:acked`: Node has every edit of this box (`unsyncedChanges` reached
 *   0) — the desktop clears its draft.
 */
export interface RoomPort {
  doc: 'note' | 'task';
  id: number;
  /** The ticket endpoint's answer; null when it could not be asked (offline, a failed request). */
  ticket(): Promise<Ticket | NoTicket | null>;
  /** The app's host name a ticket's `url` must be on; absent, the page's own (the desktop's page is `tauri://localhost`). */
  host?: string;
  /** Hocuspocus's `WebSocketPolyfill`: the phone's page opens every socket through its relay's. Absent, the global `WebSocket`. */
  socket?: typeof WebSocket;
  /**
   * P6 review D-B: the box went while connected with edits Node had not acknowledged, and Node did
   * not within `SETTLE_WAIT` (or the socket dropped, or the page unloads): keep `text` as a copy
   * (`fork`) on `stored`. Its `prose:room` said `keep: false` at the unmount; this comes later, when
   * no listener on the box is left. Absent: an unmount decides at once (`keep` on the event).
   * Acknowledged in time, it is called with `stored === text`: nothing to keep (P8 review S3).
   */
  kept?(text: string, stored: string, unloading: boolean): void;
}

/** `prose:room`'s detail. */
export interface RoomEvent {
  bound: boolean;
  stored?: string;
  keep?: boolean;
  unloading?: boolean;
}

/** `prose:stored`'s detail: `updatedAt` is the row's `updated_at` as the server stamped it, null when Node did not say. */
export interface StoredEvent {
  markdown: string;
  sha: string;
  updatedAt: string | null;
}

/** `mountRichBox`'s island, plus the room a box may join (P5). */
export interface ProseBoxIsland extends RichBoxIsland {
  collab?: RoomPort;
}

/** `mountRichBox`'s ports, plus the two a prose box adds (plan §4.2). */
export interface ProseBoxPorts extends RichBoxPorts {
  /**
   * The mounting reader's own names for mention ids: a chip's label never
   * travels in the document (§4.1). Web: `ensureNames()`/`known`; desktop:
   * `readProse().people`. Ids it cannot name are left out of the answer.
   */
  names?(ids: number[]): Promise<Record<number, string>>;
  /** The desktop's stand-in resolver for an attachment image (`RichBox.tsx` `standInImages`): B6's image node view. */
  image?(id: number): string | null | Promise<string | null>;
  /** What a mention or a peer's caret reads as when `names` cannot name the id: `app.mention_unknown` (N6). */
  unknown?: string;
}

/**
 * One mounted box, as every module sees it. Built by `mount.ts`; `view` is set
 * once the `EditorView` exists, before any plugin or handler can run.
 */
export interface BoxContext {
  /** The `[data-rich]` root the chrome builder drew. Carries `data-rich-engine="prose"`. */
  box: HTMLElement;
  /** `[data-rich-input]`, which is ProseMirror's own root (it keeps its classes and ARIA). */
  input: HTMLElement;
  /** The hidden field (`data-rich-value`) the host reads, or null when the host drew none. */
  field: HTMLTextAreaElement | null;
  island: ProseBoxIsland;
  ports: ProseBoxPorts;
  labels: RichEditorLabels;
  /** `room` only while bound to a collab doc (P5): `change` never fires and remote edits fire no `input`. */
  mode: 'local' | 'room';
  view: EditorView;
  /** Mention id → the reader's name for it: harvested from `seededHtml`'s chips, then from `ports.names`. */
  names: Map<string, string>;
  /** Wiki title → the reader's href for it (null: unwritten), harvested from `seededHtml`. */
  wikis: Map<string, string | null>;
  /**
   * The undo pair for the current mode; read through {@link undo}/{@link redo},
   * never directly. `cut` ends the current undo step (in a room,
   * `UndoManager.stopCapturing()`: `closeHistory` means nothing to it).
   */
  history: { undo: Command; redo: Command; cut?(): void };
  /**
   * A commit moment (§3.1 C2: blur, a checkbox toggle, a block move, a move's
   * undo or redo, a pasted link's title resolving, an image or file insert):
   * mirror the field, then `change` on it. Does nothing in a room.
   */
  commit(): void;
}

/**
 * What every batch module exports. `view.ts` imports each one's `plugins` in
 * {@link PRECEDENCE} order and binds each one's `chromeHandlers` on the box.
 */
export type PluginsOf = (ctx: BoxContext) => Plugin[];

/**
 * One chrome control's behaviour: `view.ts` delegates `event` (default
 * `click`) on the box to the first handler whose `selector` the target is
 * inside, in module order. The chrome itself is `buildRichEditor()`'s, reused.
 */
export interface ChromeHandler {
  selector: string;
  event?: 'click' | 'mousedown';
  run(control: HTMLElement, event: Event): void;
}

export type ChromeHandlersOf = (ctx: BoxContext) => ChromeHandler[];

/** The two exports every batch module has. */
export interface BatchModule {
  plugins: PluginsOf;
  chromeHandlers: ChromeHandlersOf;
}

/**
 * §3.3 key precedence, fixed here and in `view.ts`'s plugin order: whoever is
 * earlier sees a key first (PM asks plugins in order) and may claim it. Enter
 * is claimed by menus, checklists, lists and tables; arrows by menus and block
 * moves. The rest of the modules follow, then history, then the base keymap.
 * No batch reorders it.
 */
export const PRECEDENCE = ['menus', 'checklist', 'lists', 'tables', 'blocks'] as const;

/**
 * The meta y-prosemirror's `ySyncPluginKey` stamps on a remote transaction
 * (`new PluginKey('y-sync')` → key `y-sync$`). Named as a string so this
 * chunk never imports y-prosemirror; P5 checks it against the real key.
 */
export const REMOTE_META = 'y-sync$';

/**
 * A transaction's position map, safe for a remote one.
 *
 * ⚠️ y-prosemirror applies a peer's change (and a room undo) as ONE replace of
 * the whole document, so `tr.mapping` sends every position held in plugin
 * state to an edge (P1 review finding 7). A remote transaction is mapped by the
 * one span its document actually changed instead, so a position before or
 * after a peer's edit keeps its words.
 */
export function mappingOf(tr: Transaction): Mappable {
  if (!tr.getMeta(REMOTE_META)) {
    return tr.mapping;
  }

  const was = tr.before.content;
  const now = tr.doc.content;
  const start = was.findDiffStart(now);

  if (start === null) {
    return StepMap.empty;
  }

  let { a: endWas, b: endNow } = was.findDiffEnd(now)!;
  // One side a prefix of the other: the two ends overlap the start (prosemirror-view's own fix-up).
  const overlap = start - Math.min(endWas, endNow);

  if (overlap > 0) {
    endWas += overlap;
    endNow += overlap;
  }

  return new StepMap([start, endWas - start, endNow - start]);
}

/**
 * A local transaction that changes the document but is no `input`: the old
 * editor's bare write plus `mirror(input, true)` (a pasted link's title
 * resolving, §3.1 C2). `view.ts` mirrors the field and fires nothing.
 */
export const QUIET_META = 'prose:quiet';

/** Events this editor dispatched itself, which the root's swallow lets through (`view.ts`). */
export const ours = new WeakSet<Event>();

/** One `input` on the box, as a local edit makes it (`view.ts` sends one per transaction). */
export function emitInput(ctx: BoxContext): void {
  const event = new Event('input', { bubbles: true });

  ours.add(event);
  ctx.input.dispatchEvent(event);
}

/** Undo the last local step, in or out of a room (B1 binds ⌘Z and the bar to it). */
export function undo(ctx: BoxContext): boolean {
  return ctx.history.undo(ctx.view.state, ctx.view.dispatch, ctx.view);
}

/** Redo, in or out of a room. */
export function redo(ctx: BoxContext): boolean {
  return ctx.history.redo(ctx.view.state, ctx.view.dispatch, ctx.view);
}
