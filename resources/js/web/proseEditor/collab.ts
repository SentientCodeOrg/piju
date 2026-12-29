/**
 * A box in a live room (collaborative-editing plan §4.5, §6, P5): the provider,
 * y-prosemirror's sync, carets and undo, and every way out of a room.
 *
 * ⚠️ ITS OWN LAZY CHUNK (§4.4). `mount.ts` imports this only after a ticket was
 * granted, so `yjs`, `y-prosemirror` and `@hocuspocus/provider` never load for a
 * box that is not in a room.
 *
 * ⚠️ CLIENTS NEVER SEED Y (A§6.4). The view is bound only once the provider has
 * synced; until then the box shows `seededHtml`, not editable (N7). Node seeds
 * and stores the room before any client syncs.
 *
 * ⚠️ THE CLOSE REASON IS THE WHOLE CONTRACT (P4: Hocuspocus 4 closes a document,
 * not the socket). `gone`, `forbidden`, `too_large`, `off` and `expired` end
 * the room for this box: it leaves in non-collab mode with the server's last
 * word as its base, and says whether its own text differs (the host keeps it as
 * a copy). Any other close is the network: the box keeps its doc, says
 * `liveOffline`, and the provider reconnects.
 */
import { HocuspocusProvider, MessageType } from '@hocuspocus/provider';
import { createDecoder, readVarString, readVarUint } from 'lib0/decoding';
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, TextSelection, type Transaction } from 'prosemirror-state';
import { redo as yRedo, undo as yUndo, yCursorPlugin, ySyncPlugin, yUndoPlugin, yUndoPluginKey, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror';
import { messageYjsSyncStep1 } from 'y-protocols/sync';
import * as Y from 'yjs';

import { toMarkdownOf } from './markdown';
import { schema } from './schema';
import type { BoxContext, RoomEvent, RoomPort, StoredEvent, Ticket } from './types';
import { isRemote, reconfigure } from './view';

/** The fragment Node seeds (`collab/src/prose.ts` `FRAGMENT`). */
export const FRAGMENT = 'prosemirror';

/** §4.5: a provider that has not synced by then leaves the box in non-collab mode. */
export const SYNC_WAIT = 5000;

/** D-B: how long a box that went while connected waits for Node to acknowledge its last edits before keeping them. */
export const SETTLE_WAIT = 3000;

/**
 * §6 (P8): a box Node froze for a drain or an ending flush is editable again after this, should no
 * close follow (a bin that failed after its flush). `ponytail:` a timer, not a `thaw` message.
 */
export const THAW_WAIT = 10_000;

/** Node's close reasons that end the room for this box. */
const ENDS = new Set(['gone', 'forbidden', 'too_large', 'off', 'expired']);

/**
 * Node's refusals that say "not now", never "not this doc": Laravel did not answer its `load` (a deploy, a busy
 * worker), or this user's connection cap. A bound box is offline, not out: it keeps its doc and asks again.
 */
const BUSY = new Set(['unavailable', 'connections']);

/** What `mount.ts` does for the room. */
export interface RoomHooks {
  /** The wait is over: bound with a role, or `null` for non-collab mode (not synced, refused). */
  ready(role: 'rw' | 'ro' | null): void;
  /** Left a bound room: back to local mode, the field saying `text`, `stored` the base. `rejoin`: open a new room at once (lineage). */
  left(stored: string, keep: boolean, rejoin: boolean): void;
  /** The state line: one of the `live*` labels, or null to clear it. */
  say(text: string | null): void;
}

/** Each bound box's provider: what a test drives (a second sync, a dropped socket). */
export const providerOf = new WeakMap<BoxContext, HocuspocusProvider>();

/** Tell the host, on the box (`types.ts` `RoomPort`). */
function emit(ctx: BoxContext, name: 'prose:room' | 'prose:stored' | 'prose:acked', detail?: RoomEvent | StoredEvent): void {
  ctx.box.dispatchEvent(new CustomEvent(name, { detail }));
}

/** A textblock's content as a string whose index is the offset in it (an inline atom is one character). */
const flat = (node: PMNode): string => node.textBetween(0, node.content.size, '', '\ufffc');

/** The words around a caret that place it again: up to this many characters each side. */
const CONTEXT = 16;

/**
 * N5 (D11): a peer's block move takes this reader's caret with the block.
 *
 * ⚠️ y-prosemirror sees a move as a delete and an insert, or rewrites blocks
 * in place, so the caret's relative position falls into a neighbour and every
 * later keystroke lands in the wrong block (measured: 306 of 312 characters at
 * 50 ms). Unchanged nodes keep their objects through y-prosemirror at any
 * depth, so this acts only after a remote change that replaced the caret's
 * textblock — a paragraph or a list item alike.
 *
 * ⚠️ WHERE THE CARET'S OLD TEXT STILL STANDS AROUND IT, NOTHING MOVES (N2): a
 * peer typing, deleting or pressing Enter in this reader's paragraph replaces
 * that node too, and y-prosemirror's restore is right whenever the words after
 * the caret still follow it, or ALL of the old text before it still precedes
 * it (only the last few words is not enough: they may be this reader's own
 * keystrokes in flight, carried into the block the move rewrote). Otherwise the
 * caret goes to its words in another new block (the second half of a split),
 * else to its HOME — the new block that starts most like its old one — at the
 * same offset. Keystrokes in flight while a move crossed the wire stay where
 * they landed (D11's bound).
 */
export function followMoves(): Plugin {
  return new Plugin({
    appendTransaction(trs, before, after) {
      if (!trs.some((tr) => tr.docChanged && isRemote(tr)) || !before.selection.empty) {
        return null;
      }

      const $was = before.selection.$head;
      const block = $was.parent;
      const was = new Set<PMNode>();
      const order: PMNode[] = [];
      const placed = new Map<PMNode, number>();
      const fresh: Array<{ node: PMNode; pos: number }> = [];
      let stands = false;

      before.doc.descendants((node) => {
        was.add(node);

        if (node.isTextblock) {
          order.push(node);
        }

        return !node.isTextblock;
      });
      after.doc.descendants((node, pos) => {
        stands ||= node === block;
        placed.set(node, pos);

        if (node.isTextblock && node.type === block.type && !was.has(node)) {
          fresh.push({ node, pos });
        }

        return !node.isTextblock;
      });

      if (!block.isTextblock || stands || fresh.length === 0) {
        return null;
      }

      const text = flat(block);
      const off = $was.parentOffset;
      const left = text.slice(Math.max(0, off - CONTEXT), off);
      const right = text.slice(off, off + CONTEXT);
      const $now = after.selection.$head;
      const inside = $now.parent;
      const caret = (pos: number): Transaction => after.tr.setSelection(TextSelection.create(after.doc, pos));

      if (inside.isTextblock) {
        const now = flat(inside);
        const at = $now.parentOffset;

        if ((right !== '' && now.slice(at, at + right.length) === right) || (off > 0 && now.slice(0, at).endsWith(text.slice(0, off)))) {
          return null;
        }
      }

      // A CARET AT THE END OF THE OLD TEXT (P6: an agent's line appended where this reader types): a write that
      // cut the block leaves the caret on the first half, and the half that still ENDS the old text holds its place.
      if (right === '' && off > 0) {
        // Only blocks that replaced the old one's range (P6 review N-2): between the textblocks still standing around it.
        const i = order.indexOf(block);
        const lo = placed.get(order.slice(0, i).reverse().find((one) => placed.has(one))!) ?? -1;
        const hi = placed.get(order.slice(i + 1).find((one) => placed.has(one))!) ?? Infinity;
        const tail = fresh.filter(({ node, pos }) => pos > lo && pos < hi && node.content.size > 0 && text.endsWith(flat(node)) && flat(node).length >= Math.min(off, 3))
          .reduce<{ node: PMNode; pos: number } | null>((best, one) => (best === null || one.node.content.size > best.node.content.size ? one : best), null);

        if (tail !== null) {
          return tail.node === inside ? null : caret(tail.pos + 1 + tail.node.content.size);
        }
      }

      // The caret's words in another new block: whole, then the longer side, then the other (a split cuts between them).
      const sides: Array<[string, number]> = [[left, left.length], [right, 0]];
      const tries: Array<[string, number]> = [[left + right, left.length], ...(left.length >= right.length ? sides : sides.reverse())];

      for (const [words, lead] of tries) {
        if (words.length < 3) {
          continue;
        }

        for (const { node, pos } of fresh) {
          const i = node === inside ? -1 : flat(node).indexOf(words);

          if (i !== -1) {
            return caret(pos + 1 + i + lead);
          }
        }
      }

      const start = (node: PMNode): number => {
        const other = flat(node);
        let shared = 0;

        while (shared < text.length && shared < other.length && text[shared] === other[shared]) {
          shared++;
        }

        return shared;
      };
      const home = fresh.reduce((best, one) => (start(one.node) > start(best.node) ? one : best));

      if (home.node === inside || start(home.node) < Math.min(text.length, 4)) {
        return null;
      }

      return caret(home.pos + 1 + Math.min(off, home.node.content.size));
    },
  });
}

/** D3: what Node compares — trimmed, `\r\n` as `\n`. */
const tidy = (md: string): string => md.replace(/\r\n/g, '\n').trim();

/** A peer's colour, the same on every screen: from the id Node stamped. */
function colourOf(id: number): string {
  return `hsl(${(Math.abs(id) * 137) % 360} 70% 45%)`;
}

/**
 * Join `answer`'s room with this box. Answers the way out: an unmount leaves,
 * keeping the box's text (`keep`) only when it holds edits Node never
 * acknowledged; an unload (`true`) leaves only then, so the host's own unload
 * save can keep it.
 *
 * `shown`: what the box said when the ticket was asked. The box stayed
 * editable through that round trip (§4.5), so text typed in it is carried into
 * the room at sync — or, when the room moved meanwhile, left in today's editor
 * and committed, so the classic save (a fold or a copy) keeps it. Never dropped.
 */
export function openRoom(ctx: BoxContext, port: RoomPort, answer: Ticket, hooks: RoomHooks, shown: PMNode | null = null): (unloading?: boolean) => void {
  const doc = new Y.Doc();
  const win = ctx.input.ownerDocument.defaultView ?? window;
  let bound = false;
  let done = false;
  let lineage: number | null | undefined;
  let lastStored = tidy(ctx.island.markdown);
  let offWord: string | null = null;
  let refused: string | null = null;
  let fresh: string | null = answer.ticket;
  /** The last ticket granted: handed to Node again while it lives, when a refresh could not be asked (B1). */
  let last = answer.ticket;
  let asking: Promise<string> | null = null;
  /** The wait before a socket asks again after a {@link BUSY} refusal: doubled each time, reset by a sync. */
  let busy = 1000;
  let role: 'rw' | 'ro' = answer.role ?? 'rw';
  /** This box changed the doc since the last store Node announced: only then does a close fork (P5 review 6). */
  let mine = false;
  /** The doc when Node last had every edit of this box (`unsyncedChanges` 0). */
  let acked: PMNode | null = null;
  /** M12: the server's step 1 was answered since the last close, so this page's step 2 (edits made only here) went. */
  let answered = false;

  const local = (): string => tidy(toMarkdownOf(ctx.view.state.doc, ctx.input.ownerDocument));

  /**
   * N6: a caret's name is the READER's own, asked of `names` once per id; never
   * anything the peer sent. ⚠️ THE LABEL IS FILLED IN PLACE when the answer comes:
   * y-prosemirror keys the caret widget by client id, so PM never redraws it.
   */
  const naming = new Map<string, Promise<string | undefined>>();

  function nameInto(label: HTMLElement, id: number): void {
    const key = String(id);
    const known = ctx.names.get(key);

    label.textContent = known ?? ctx.ports.unknown ?? '';

    if (known !== undefined || ctx.ports.names === undefined) {
      return;
    }

    if (!naming.has(key)) {
      naming.set(key, ctx.ports.names([id]).then((found) => {
        if (found[id] !== undefined) {
          ctx.names.set(key, found[id]);
        }

        return found[id];
      }, () => undefined));
    }

    void naming.get(key)!.then((name) => {
      if (name !== undefined) {
        label.textContent = name;
      }
    });
  }

  function caret(user: { id?: number }): HTMLElement {
    const document = ctx.input.ownerDocument;
    const id = Number(user.id ?? 0);
    const mark = document.createElement('span');
    const label = document.createElement('span');

    mark.className = 'ProseMirror-yjs-cursor';
    mark.style.borderColor = colourOf(id);
    label.className = 'ProseMirror-yjs-cursor-name';
    label.style.backgroundColor = colourOf(id);
    nameInto(label, id);
    mark.append('⁠', label, '⁠');

    return mark;
  }

  const provider = new HocuspocusProvider({
    url: answer.url,
    name: answer.doc,
    document: doc,
    // The phone's page hands its relay's socket here; absent, Hocuspocus uses the global `WebSocket`.
    ...(port.socket ? { WebSocketPolyfill: port.socket } : {}),
    // S3: `requestToken()` drives the refresh. The first answer is the one already granted;
    // a refusal throws, which Hocuspocus reports as an authentication failure.
    token: async () => {
      if (fresh !== null) {
        const ticket = fresh;

        fresh = null;

        return ticket;
      }

      asking ??= ask().finally(() => {
        asking = null;
      });

      return asking;
    },
    onSynced: ({ state }: { state: boolean }) => {
      if (state && !done) {
        busy = 1000;
        hooks.say(null);

        if (!bound) {
          arrive();
        }
      }
    },
    onStateless: ({ payload }: { payload: string }) => heard(payload),
    // A stale connection's forced close (esm `:350`) reaches `onDisconnect` only.
    onDisconnect: () => lost(),
    onClose: ({ event }: { event: { code?: number; reason?: string } }) => {
      // 1009: the SOCKET refused a frame larger than any room takes. Read as the network, the box reconnected
      // and sent it again for ever.
      const reason = event?.code === 1009 ? 'too_large' : event?.reason ?? '';

      lost();

      if (ENDS.has(reason)) {
        end(reason);
      } else if (bound && !done) {
        hooks.say(ctx.labels.liveOffline);
      }
    },
    onAuthenticationFailed: ({ reason }: { reason: string }) => {
      const why = refused ?? reason;

      if (!bound) {
        // Refused at the door: no room, today's editor.
        hooks.say(why === 'schema' ? ctx.labels.liveReload : why === 'too_large' ? ctx.labels.liveTooLarge : null);
        stand();
      } else if (BUSY.has(why)) {
        // ⚠️ NOT AN END (2026-10-06): a reconnect after a Node restart that Laravel cannot answer yet ended the room,
        // and every box holding edits typed in the outage forked them as a copy. Same lineage: they merge once it opens.
        hooks.say(ctx.labels.liveOffline);
        provider.disconnect();
        win.setTimeout(() => !done && void provider.connect(), busy);
        busy = Math.min(busy * 2, 30_000);
      } else {
        // A refresh or a reconnect refused: Node may never have had the last edits.
        end(why === 'off' ? 'off' : 'expired');
      }
    },
    onUnsyncedChanges: ({ number }: { number: number }) => {
      // What a closing desktop window waits on (P8 review S3).
      ctx.box.toggleAttribute('data-rich-unsynced', number > 0);

      if (number === 0 && bound && !done) {
        acked = ctx.view.state.doc;

        // M12: a reconnect's count is 1 from the open, and its first ack may come before this page's step 2 went.
        if (answered) {
          ctx.box.removeAttribute('data-rich-unsent');
        }

        emit(ctx, 'prose:acked');
      }
    },
  } as ConstructorParameters<typeof HocuspocusProvider>[0]);

  providerOf.set(ctx, provider);

  /**
   * IME: a peer's change applied while this box composes rewrites the composing paragraph, and the
   * browser then commits its pre-edit as text AND the commit (`かわ川`, measured in Chrome).
   * y-prosemirror has no composition guard, so Node's doc messages wait, in order, until the view
   * stops composing (its end, a blur, the next message, a leave); acks, awareness and stateless
   * words pass. This box's own edits still go out: Y merges the two as any concurrent pair.
   */
  const held: MessageEvent[] = [];
  /** Held across a close: a step 1 of a socket that has gone answers nothing on the next one. */
  const stale = new WeakSet<MessageEvent>();
  const apply = provider.onMessage.bind(provider);
  const pass = (event: MessageEvent): void => {
    apply(event);

    // M12: the reply to the server's step 1 (this page's step 2) is sent inside `apply` (esm `:468`).
    const head = createDecoder(new Uint8Array(event.data));

    readVarString(head);
    answered ||= !stale.has(event) && readVarUint(head) === MessageType.Sync && readVarUint(head) === messageYjsSyncStep1;
  };

  /** M12: a close. Edits Node has not acknowledged may never reach it, nor any made until the next step 1 is answered. */
  function lost(): void {
    answered = false;
    held.forEach((event) => stale.add(event));

    if (bound && !done && provider.unsyncedChanges > 0) {
      ctx.box.setAttribute('data-rich-unsent', '');
    }
  }

  const release = (force = false): void => {
    if (force || !ctx.view.composing) {
      held.splice(0).forEach(pass);
    }
  };

  /** An IME word is one undo step, as prosemirror-history makes it: Y cuts a group at every 500 ms pause. */
  let capture: number | null = null;
  const words = (composing: boolean): void => {
    const um = yUndoPluginKey.getState(ctx.view.state)?.undoManager as Y.UndoManager | undefined;

    if (um !== undefined && composing !== (capture !== null)) {
      um.stopCapturing();
      [capture, um.captureTimeout] = composing ? [um.captureTimeout, Infinity] : [null, capture!];
    }
  };

  provider.onMessage = (event: MessageEvent): void => {
    release();

    const head = createDecoder(new Uint8Array(event.data));

    readVarString(head);

    if (bound && ctx.view.composing && readVarUint(head) === MessageType.Sync) {
      held.push(event);
    } else {
      pass(event);
    }
  };

  /** Node would still take `ticket`: its `e` (seconds) is ahead of this clock. */
  function lives(ticket: string): boolean {
    try {
      return Number(JSON.parse(atob(ticket.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).e) * 1000 > Date.now();
    } catch {
      return false;
    }
  }

  /**
   * A refresh or a reconnect asks the port. ⚠️ ONLY `{collab: false}` IS A REFUSAL (P8 review B1):
   * `null` is "could not ask" — a network error, 419, 429, 5xx, a body that is not JSON, an outbox
   * not drained — and a deploy window must not end every open room. Node takes the last ticket while
   * it lives (and asks again at 60 % of what is left); past it, the port is asked again with backoff.
   */
  async function ask(): Promise<string> {
    for (let wait = 1000; ; wait = Math.min(wait * 2, 30_000)) {
      const next = done ? null : await port.ticket().catch(() => null);

      if (done) {
        throw new Error('left');
      }

      if (next !== null) {
        refused = next.collab === false ? next.reason ?? 'refused' : null;

        if (next.collab === false) {
          throw new Error(refused!);
        }

        // Node applies a refreshed role (`onTokenSync`); so does the box, or a demoted writer types into nothing.
        if (bound && (next.role ?? 'rw') !== role) {
          role = next.role ?? 'rw';
          hooks.ready(role);
        }

        last = next.ticket;

        return next.ticket;
      }

      if (lives(last)) {
        return last;
      }

      await new Promise((resolve) => win.setTimeout(resolve, wait));
    }
  }

  const timer = win.setTimeout(() => {
    if (!bound) {
      stand();
    }
  }, SYNC_WAIT);

  /** Never bound: non-collab mode, and no room. `typed`: text from the ticket's round trip goes as today's save. */
  function stand(typed = false): void {
    if (done) {
      return;
    }

    done = true;
    win.clearTimeout(timer);
    provider.destroy();
    hooks.ready(null);

    if (typed) {
      ctx.commit();
    }
  }

  /**
   * Synced: bind, carrying what was typed while the ticket was asked. ⚠️ CLIENTS
   * NEVER SEED Y (A§6.4): the typing goes in as this box's own edit, and only
   * over a room that still says what the box showed; a room that moved meanwhile
   * is merged by the server instead (today's save, folded or forked).
   */
  function arrive(): void {
    if (shown === null || ctx.view.state.doc.eq(shown)) {
      enter(null);

      return;
    }

    const said = (node: PMNode): string => tidy(toMarkdownOf(node, ctx.input.ownerDocument));
    const room = said(yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment(FRAGMENT), schema));

    if (room === local()) {
      enter(null);
    } else if (room === said(shown) && role === 'rw') {
      enter(ctx.view.state.doc);
    } else {
      stand(true);
    }
  }

  function enter(carry: PMNode | null): void {
    win.clearTimeout(timer);
    bound = true;

    const undoPlugin = yUndoPlugin();

    reconfigure(ctx, 'room', [
      ySyncPlugin(doc.getXmlFragment(FRAGMENT)),
      yCursorPlugin(provider.awareness!, { cursorBuilder: caret }),
      undoPlugin,
      followMoves(),
      new Plugin({
        appendTransaction(trs) {
          const mineNow = trs.some((tr) => tr.docChanged && !isRemote(tr));

          mine ||= mineNow;

          // M12: an edit made while the provider is not synced, or since a close, may never reach Node; `acked` clears it.
          if (mineNow && (!provider.synced || !answered)) {
            ctx.box.setAttribute('data-rich-unsent', '');
          }

          return null;
        },
        // PM reads the commit and ends the composition 20 ms after `compositionend`; a blur ends one that never does.
        props: {
          handleDOMEvents: {
            compositionstart: () => void words(true),
            compositionend: () => void win.setTimeout(() => !ctx.view.composing && (words(false), release()), 50),
            blur: () => void (words(false), release(true)),
          },
        },
      }),
    ], {
      undo: (state) => yUndo(state),
      redo: (state) => yRedo(state),
      cut: () => yUndoPluginKey.getState(ctx.view.state)?.undoManager?.stopCapturing(),
    });
    acked = ctx.view.state.doc;

    if (carry !== null) {
      ctx.view.dispatch(ctx.view.state.tr.replaceWith(0, ctx.view.state.doc.content.size, carry.content));
    }

    // Node stamps the id from the ticket; whatever is sent here is overwritten.
    provider.awareness?.setLocalStateField('user', {});
    ctx.box.setAttribute('data-rich-room', '');
    hooks.ready(role);
    emit(ctx, 'prose:room', { bound: true });
  }

  function heard(payload: string): void {
    let message: { t?: string; id?: number | null; sha?: string; markdown?: string; updated_at?: string | null };

    try {
      message = JSON.parse(payload);
    } catch {
      return;
    }

    if (message.t === 'lineage') {
      // §4.5: a doc of another lineage (the room's row was replaced) is never merged into.
      if (lineage !== undefined && lineage !== null && message.id !== lineage) {
        leave(lastStored, true);

        return;
      }

      lineage = message.id ?? null;
    } else if (message.t === 'stored' && typeof message.markdown === 'string') {
      lastStored = tidy(message.markdown);
      // Own edits the store did not carry stay this box's to keep.
      mine &&= local() !== lastStored;
      emit(ctx, 'prose:stored', { markdown: message.markdown, sha: String(message.sha ?? ''), updatedAt: typeof message.updated_at === 'string' ? message.updated_at : null });
    } else if (message.t === 'off' && typeof message.markdown === 'string') {
      offWord = tidy(message.markdown);
    } else if (message.t === 'freeze') {
      // §6 (P8): Node reads the doc one last time (a drain, a bin). Typing stops, and the answer rides the
      // socket BEHIND this box's last update, so Node stores every keystroke and the close forks nothing.
      if (bound && !done) {
        hooks.ready('ro');
        win.setTimeout(() => !done && hooks.ready(role), THAW_WAIT);
      }

      provider.sendStateless(JSON.stringify({ t: 'frozen' }));
    }
  }

  /** Node closed the room: leave with the server's last word as the base (P4 review). */
  function end(reason: string): void {
    if (!bound) {
      hooks.say(reason === 'too_large' ? ctx.labels.liveTooLarge : reason === 'off' ? ctx.labels.liveOff : null);
      stand();

      return;
    }

    hooks.say(reason === 'off' ? ctx.labels.liveOff : reason === 'too_large' ? ctx.labels.liveTooLarge : null);
    leave(reason === 'off' && offWord !== null ? offWord : lastStored, false);
  }

  /** Back to the box's own editor: the doc stays, the history becomes local again. */
  function leave(stored: string, rejoin: boolean, unloading = false): void {
    if (done) {
      return;
    }

    release(true);
    done = true;
    win.clearTimeout(timer);

    // Only a box with its own unstored edits keeps a copy: on `gone`, every reader who merely watched would fork one.
    // A demoted writer keeps nothing: Node dropped its edits, and the server refuses its copy (P8 review N3).
    const keep = role === 'rw' && mine && local() !== stored;

    provider.destroy();
    doc.destroy();
    bound = false;
    ctx.box.removeAttribute('data-rich-room');
    ctx.box.removeAttribute('data-rich-unsent');
    reconfigure(ctx, 'local');
    hooks.left(stored, keep, rejoin);
    emit(ctx, 'prose:room', { bound: false, stored, keep, ...(unloading ? { unloading } : {}) });
  }

  /**
   * The page or the box goes while bound (§4.5 close-while-disconnected): the
   * text is kept only when it differs from what Node last acknowledged of this
   * box — edits still unsynced, whatever the socket says (P5 review 6: after a
   * reconnect, offline edits go out only at sync step 2).
   *
   * ⚠️ NOT KEPT, THE ROOM'S TEXT IS THE HOST'S BASE (P5 review 2): Node has it
   * and stores it on its debounce, so a host saving the field now would write
   * the room's text as an outside edit, and the fold would add it twice.
   *
   * ⚠️ AN UNMOUNT WHILE CONNECTED DOES NOT DECIDE AT ONCE (P6 review D-B): the
   * last keystrokes are usually in flight, and a fork then is a false conflict
   * and a comment copying the whole description. Where the host gave `kept`,
   * the provider (not the view) stays until Node acknowledges them — nothing
   * kept — or `SETTLE_WAIT`, a dropped socket or an unload, and only then does
   * `kept` get the text. The `prose:room` listener is gone with the box, hence
   * a callback captured at mount. An unload decides at once, and leaves as a close.
   */
  function abandon(unloading = false): void {
    if (!done) {
      release(true);
    }

    const keep = bound && role === 'rw' && provider.unsyncedChanges > 0 && acked !== null && !ctx.view.state.doc.eq(acked);

    if (done || (unloading && !keep)) {
      return;
    }

    // ⚠️ AN UNLOAD LEAVES AS A CLOSE DOES (P8 review S5): back to today's editor, so a `beforeunload`
    // that does not unload (a download, a `mailto:` link) leaves a box that still saves.
    if (unloading) {
      leave(lastStored, false, true);

      return;
    }

    const wasBound = bound;
    // ⚠️ IN THE ROOM, NOT MERELY CONNECTED (2026-10-06): a socket open to a Node that cannot let the box in (no live
    // ticket while Laravel is down) acknowledges nothing, so waiting only ended in a fork of the outage typing — on
    // every desktop view unmount of the offline retry ladder. Not synced, it leaves as a disconnected box does.
    const wait = keep && port.kept !== undefined && provider.synced;

    done = true;
    win.clearTimeout(timer);

    if (wasBound) {
      ctx.box.removeAttribute('data-rich-room');
      emit(ctx, 'prose:room', { bound: false, stored: keep && !wait ? lastStored : ctx.field?.value ?? local(), keep: keep && !wait });
    }

    if (!wait) {
      provider.destroy();
      doc.destroy();

      return;
    }

    const text = local();
    let open = true;
    const settle = (fork: boolean, leaving = false): void => {
      if (!open) {
        return;
      }

      open = false;
      win.clearTimeout(timeout);
      win.removeEventListener('beforeunload', unload);
      provider.destroy();
      doc.destroy();

      // Settled clean, `stored` is `text`: nothing to keep, and the desktop clears its draft (P8 review S3).
      port.kept!(text, fork && text !== lastStored ? lastStored : text, leaving);
    };
    const unload = (): void => settle(true, true);
    const timeout = win.setTimeout(() => settle(true), SETTLE_WAIT);

    win.addEventListener('beforeunload', unload);
    provider.on('unsyncedChanges', ({ number }: { number: number }) => number === 0 && settle(false));
    provider.on('disconnect', () => settle(true));
  }

  return abandon;
}
