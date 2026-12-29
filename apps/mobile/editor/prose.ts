/**
 * The phone's prose page — M2 of `dev-docs/2026-10-06-phone-live-editing-plan.md`.
 * The web's ProseMirror editor (`web/proseEditor/mount.ts`, with `collab.ts`
 * unchanged) on the shared shell (`shell.ts`), serving `PROSE_HTML`
 * (`src/ui/editor/generated-prose.ts`).
 *
 * ⚠️ THE ROOM'S PROTOCOL RUNS HERE AND ITS SOCKET IS NATIVE'S (M1): `RoomPort.socket`
 * is {@link bridgeSockets}' `Socket`, so every frame crosses the bridge as base64 and
 * the CSP stays `connect-src 'none'`. A room ticket is handed in (and only native
 * reaches the network); a bearer token or cookie never is.
 *
 * ⚠️ NO MODULE IMPORTED HERE LOADS `rich/editor` (`editorBox.ts`, `rich/host.ts` at runtime):
 * an IIFE build inlines a dynamic `import()`, so the old editor would publish
 * `window.TasksRichEditor` and `mount.ts` would throw. `prose-bundle.test.ts` guards it.
 */
import { yUndoPluginKey } from 'y-prosemirror';
import { providerOf } from '../../../resources/js/web/proseEditor/collab';
import { contextOf, mountProseBox, renderPastesWith, WRITE_EVENT } from '../../../resources/js/web/proseEditor/mount';
import type { RoomEvent, StoredEvent } from '../../../resources/js/web/proseEditor/types';
import type { Command, FromPage, TicketAnswer, ToPage } from '../src/ui/editor/bridge';
import { bridgeSockets } from './bridgeSocket';
import { ask, answer, BOX, field, host, post, sendInput, startShell, textChanged, unmountBox } from './shell';

/** The mounted box's M12 report, if any: a socket that starts or stops CLOSING changes `sent` with no edit. */
let report = (): void => {};
const sockets = bridgeSockets(post, () => report());
/** M12's `sent`: no `data-rich-unsent`, and no socket CLOSING (a stale one force-closed, esm `:350`: the provider queues there). */
const sentOf = (box: Element): boolean => !box.hasAttribute('data-rich-unsent') && !sockets.closing();

/** A mark's, a heading level's and a list's word on the native bar (`COMMANDS`). */
const MARKS: Record<string, Command> = { strong: 'bold', em: 'italic', u: 'underline', del: 'strikeThrough', mark: 'highlight', code: 'code', link: 'link' };
const LISTS: Record<string, Command> = { bullet_list: 'insertUnorderedList', ordered_list: 'insertOrderedList' };

/** The formats the caret stands in, off ProseMirror's own state: its stored marks (bold pressed, nothing typed) or the marks at the caret, and its ancestors. */
function formats(): Set<Command> {
  const found = new Set<Command>();
  const state = contextOf(BOX)?.view.state;

  if (!state) return found;
  const { $from } = state.selection;
  let listed = false;

  for (const mark of state.storedMarks ?? $from.marks()) {
    const one = MARKS[mark.type.name];
    if (one) found.add(one);
  }
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);

    // The nearest item decides the list: a box in it is a checklist, never a bullet too.
    if (node.type.name === 'list_item' && !listed) {
      listed = true;
      const list = LISTS[$from.node(depth - 1).type.name];

      if (node.attrs.checked !== null) found.add('checklist');
      else if (list) found.add(list);
    } else if (node.type.name === 'heading' && node.attrs.level <= 3) {
      found.add(`h${node.attrs.level}` as Command);
    } else if (node.type.name === 'blockquote') {
      found.add('quote');
    }
  }

  return found;
}

/** The box's base: what it was seeded with, then the last word Node gave it (`prose:stored`, `prose:room`). */
let stored = '';
/** The last `prose:room` detail: during a `leave`, the unmount's own, which `left` may carry (§4.2). */
const lastRoom: { detail: RoomEvent | null } = { detail: null };
/** The `leave` waiting for `kept` (the provider stayed for Node's acknowledgement), if any. */
let waitingFor: number | null = null;

function left(seq: number, text: string, base: string, keep: boolean, fork: boolean): void {
  post({ type: 'left', seq, text, stored: base, keep, fork });
}

/**
 * `leave`: on a discard undo this reader's own edits first (M9: y-undo reverts only those, until its stack is
 * empty), then take the box back and answer once, one of three ways (§4.2).
 */
function leave({ seq, discard }: Extract<ToPage, { type: 'leave' }>): void {
  // ⚠️ AN `input` WAITING FOR ITS FRAME GOES NOW, BOUND, WITH `sent`: after the unmount it would follow `left`, unbound.
  sendInput();

  const ctx = contextOf(BOX);
  const gone = unmountBox();

  // 3. Never bound, or nothing mounted: the host acts on its own state.
  if (!ctx || !gone) {
    left(seq, field.value, stored, false, false);

    return;
  }

  const provider = providerOf.get(ctx);
  const undoer = yUndoPluginKey.getState(ctx.view.state)?.undoManager;

  while (discard && undoer && undoer.undoStack.length > 0) undoer.undo();

  const text = field.value;

  lastRoom.detail = null;
  gone();

  const ended = lastRoom.detail as RoomEvent | null;

  if (ended?.keep) {
    // `abandon()` kept the edits at once: the host saves `text` on `stored` as a based save.
    left(seq, text, ended.stored ?? stored, true, false);
  } else if (provider && !provider.document.isDestroyed) {
    // 1. `abandon()` held the provider for Node's acknowledgement: `kept` answers, within `SETTLE_WAIT`.
    waitingFor = seq;
  } else {
    // 2. `abandon()` emitted its word, or (3) nothing: no body to keep.
    left(seq, text, ended?.stored ?? stored, false, false);
  }
}

startShell({
  renderPastes: renderPastesWith,
  settles: true,
  formats,
  sent: sentOf,
  mount(island, ports, seed, ctx) {
    const room = seed.room;
    let meta = document.querySelector('meta[name="piju-editor"]');

    // `editorSwitches()` reads this document's meta: a seed that names a room is `prose on`.
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'piju-editor');
      document.head.append(meta);
    }
    meta.setAttribute('content', room ? 'prose on' : 'prose off');
    stored = seed.stored;

    const stop = mountProseBox(host, {
      ...island,
      ...(room ? {
        collab: {
          doc: room.doc,
          id: room.id,
          host: room.host,
          ticket: () => ask<TicketAnswer | null>((mine) => ({ type: 'ticket', seq: mine })),
          socket: sockets.Socket as unknown as typeof WebSocket,
          // P6 review D-B: the box went while connected and Node did not acknowledge its last edits within `SETTLE_WAIT`.
          kept(text, base) {
            if (waitingFor === null) return;
            const seq = waitingFor;

            waitingFor = null;
            left(seq, text, base, text !== base, text !== base);
          },
        },
      } : {}),
    }, {
      ...ports,
      // No round trip: the seed already names everyone (`ctx.mention`).
      names: async (ids) => Object.fromEntries(ids.flatMap((id) => { const name = ctx.mention(id); return name === null ? [] : [[id, name]]; })),
      unknown: seed.mentionUnknown,
    });
    const box = host.querySelector<HTMLElement>('[data-rich]')!;
    const input = box.querySelector('[data-rich-input]')!;
    const off: Array<() => void> = [];
    const on = (type: string, fn: (event: Event) => void): void => {
      box.addEventListener(type, fn);
      off.push(() => box.removeEventListener(type, fn));
    };
    let sent = true;

    on('prose:room', (event) => {
      const detail = (event as CustomEvent<RoomEvent>).detail;

      lastRoom.detail = detail;
      if (detail.stored !== undefined) stored = detail.stored;
      post({ type: 'room', bound: detail.bound, ...(detail.stored !== undefined ? { stored: detail.stored } : {}), ...(detail.keep !== undefined ? { keep: detail.keep } : {}) });
    });
    on('prose:stored', (event) => {
      const detail = (event as CustomEvent<StoredEvent>).detail;

      stored = detail.markdown;
      post({ type: 'stored', markdown: detail.markdown, updatedAt: detail.updatedAt });
    });
    // ⚠️ A PENDING `input` GOES FIRST (§3.1): the host clears its draft on `acked`, and a late `input` would bring it back.
    // ⚠️ NOT WHILE `data-rich-unsent`: a reconnect's first ack can come before this page's step 2 went (M12).
    // `collab.ts` emits `prose:acked` again as it clears the mark, and that one goes.
    on('prose:acked', () => {
      sendInput();
      if (!box.hasAttribute('data-rich-unsent')) post({ type: 'acked' });
    });

    // A peer's edit fires no `input`: what the box says after it is `text`, trailing 500 ms.
    const changes = new MutationObserver(() => { if (box.hasAttribute('data-rich-room')) textChanged(); });

    changes.observe(input, { childList: true, subtree: true, characterData: true });

    // M12: `sent` changes with no edit after it (a close, a socket CLOSING); `input.sent` says the same with one.
    report = () => {
      const now = sentOf(box);

      if (box.hasAttribute('data-rich-room') && now !== sent) post({ type: 'sent', sent: now });
      sent = now;
    };
    const unsent = new MutationObserver(() => report());

    unsent.observe(box, { attributes: true, attributeFilter: ['data-rich-unsent'] });

    return () => {
      report = () => {};
      stop();
      off.forEach((fn) => fn());
      changes.disconnect();
      unsent.disconnect();
    };
  },
  message(message) {
    if (message.type === 'ticketed') {
      answer(message.seq, message.answer);
    } else if (message.type === 'sock') {
      sockets.heard(message);
    } else if (message.type === 'leave') {
      leave(message);
    } else if (message.type === 'write') {
      // One local transaction, as the desktop's `prose:write` (plan §4.2): `done` is the box's own word on it.
      const detail: { markdown: string; at: 'top' | 'all'; done?: boolean } = { markdown: message.markdown, at: message.at };

      host.querySelector('[data-rich]')?.dispatchEvent(new CustomEvent(WRITE_EVENT, { detail }));
      post({ type: 'written', seq: message.seq, done: detail.done === true } satisfies FromPage);
    }
  },
});
