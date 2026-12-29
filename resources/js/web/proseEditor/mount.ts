/**
 * `mountProseBox` — the ProseMirror twin of `rich/host.ts`'s `mountRichBox`,
 * with the same signature (collaborative-editing plan §4.2), plus the roster
 * and `renderPastesWith`.
 *
 * ⚠️ THE CHROME IS REUSED, NOT REDRAWN (§4.1): `buildRichEditor()` draws the
 * same markup, and the view mounts ON the existing `[data-rich-input]`, which
 * keeps its classes and ARIA and gains `data-rich-wired="1"` (C7). The root
 * gets `data-rich-engine="prose"`, which the old module's click handler and
 * load-time sweep skip (§4.3).
 *
 * ⚠️ NOTHING HERE LOADS `rich/editor`. `rich/chrome` gives `answerUploads` and
 * the builder; `editorSwitches` is its own file, so neither `editorBox` nor `rich/host` is imported (an IIFE build
 * would inline their lazy `import()` of the old editor). Under `prose` no module loads the old
 * editor, so its roster never races this one.
 */
import type { Node as PMNode } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
// ⚠️ PM's own required rules (pre-wrap, the selected-node outline), chunked with this lazy module so
// the old editor's pages never load them.
import 'prosemirror-view/style/prosemirror.css';
// ...and the one of PM's rules this editor overrides (ligatures), AFTER it.
import './prose.css';

import { EMOJI } from '@piju/core/prose/emoji';
import { editorSwitches } from '../editorSwitches';
import { answerUploads, drawChrome } from '../rich/chrome';
import type { LinkGroup } from '../rich/host';
import * as commands from './commands';
import { htmlToDoc, toDoc, toMarkdownOf } from './markdown';
import * as menus from './menus';
import { PROSE_SCHEMA } from './schema';
import type { BoxContext, ProseBoxIsland, ProseBoxPorts, RoomPort } from './types';
import * as uploads from './uploads';
import { createView, mirror } from './view';

export { EMOJI };

/** `rich/host.ts`'s own number: the `/` lookup is a debounce, not a throttle. */
const LINK_WAIT = 180;

/**
 * A host writes Markdown into the box as ONE local transaction (`detail:
 * {markdown, at: 'top' | 'all'}`): the note AI's Insert and Replace in a room,
 * so they merge and undo like typing (plan §5.5). A string, so a host names it
 * without loading this chunk.
 */
export const WRITE_EVENT = 'prose:write';

/** Markdown written into a doc on this side: ids and titles only, as Node seeds (§4.1); node views draw the rest. */
const WRITE_CTX = { mention: () => null, unknown: '', wiki: () => null, hrefs: 'server' as const };

/**
 * A ticket's socket address is on the app's own host (or this machine, a local
 * collaboration server): a `ws:`/`wss:` URL anywhere else is refused, and the
 * box stays today's editor. `host`: the port's, else the page's.
 */
export function onAppHost(url: string, host: string | undefined): boolean {
  try {
    const at = new URL(url);

    return (at.protocol === 'wss:' || at.protocol === 'ws:')
      && (at.hostname === (host ?? window.location.hostname) || ['127.0.0.1', 'localhost', '[::1]'].includes(at.hostname));
  } catch {
    return false;
  }
}

/** One mounted box, by its id: what the roster's id-keyed members reach. */
interface BoxHandle {
  ctx: BoxContext;
  fill(html: string, markdown: string, editable: boolean): void;
}

const boxes = new Map<string, BoxHandle>();

/** A mounted box's context, by its id — what P5's `collab.ts` binds to a room. */
export function contextOf(boxId: string): BoxContext | undefined {
  return boxes.get(boxId)?.ctx;
}

/** The handle of the box an element sits in, if it is one of ours. */
function handleOf(el: Element | null): BoxHandle | undefined {
  const box = el?.closest?.('[data-rich]');

  return box ? boxes.get(box.id) : undefined;
}

// ------------------------------------------------------------ pastes

let renderer: ((markdown: string) => string | Promise<string>) | null = null;

/**
 * A native host's Markdown renderer for pastes — `rich/editor.ts`'s
 * `renderPastesWith`, same semantics: ONE module-level renderer, the last
 * caller wins (the desktop re-sets it on every `focusin`, one per board).
 */
export function renderPastesWith(fn: ((markdown: string) => string | Promise<string>) | null): void {
  renderer = fn;
}

/** What `renderPastesWith` last set — B6's `paste.ts` reads it here. */
export function pasteRenderer(): ((markdown: string) => string | Promise<string>) | null {
  return renderer;
}

// ------------------------------------------------------------ the roster

/** Thrown by `wire`/`unwire`: their non-test callers leave with the host swap (P2). */
function notHere(): never {
  throw new Error('Prose boxes mount through mountProseBox, not wire()/unwire().');
}

/**
 * `window.TasksRichEditor` under the prose engine: exactly the members a
 * non-test caller reads (§2). `mount.test.ts` pins the list.
 */
export const ROSTER = {
  fill(boxId: string, html: string, markdown: string, editable: boolean): void {
    boxes.get(boxId)?.fill(html, markdown, editable);
  },
  format(input: Element, action: string): void {
    const handle = handleOf(input);

    if (handle !== undefined) {
      commands.format(handle.ctx, action);
    }
  },
  knowPeople: menus.knowPeople,
  showLinks(box: Element, groups: LinkGroup[], length: number): void {
    const handle = handleOf(box);

    if (handle !== undefined) {
      menus.showLinks(handle.ctx, groups, length);
    }
  },
  files(boxId: string): number[] {
    const handle = boxes.get(boxId);

    return handle === undefined ? [] : uploads.files(handle.ctx);
  },
  filesPending(boxId: string): boolean {
    const handle = boxes.get(boxId);

    return handle === undefined ? false : uploads.filesPending(handle.ctx);
  },
  clearFiles(boxId: string): void {
    const handle = boxes.get(boxId);

    if (handle !== undefined) {
      uploads.clearFiles(handle.ctx);
    }
  },
  EMOJI,
  wire: notHere,
  unwire: notHere,
};

type RosterWindow = { TasksRichEditor?: unknown };

/**
 * Publish the roster, or refuse.
 *
 * ⚠️ A ROSTER THAT IS NOT OURS IS A THROW, NOT A SHRUG (§4.2). If the old
 * module won the first-come race, its `fill()` would write `innerHTML` under a
 * live PM view — in a room, an edit broadcast to every peer.
 */
function claimRoster(): void {
  const win = window as unknown as RosterWindow;

  if (win.TasksRichEditor === undefined) {
    win.TasksRichEditor = ROSTER;
  } else if (win.TasksRichEditor !== ROSTER) {
    throw new Error('window.TasksRichEditor belongs to the old editor; a prose box cannot mount on this document.');
  }
}

if (typeof window !== 'undefined' && (window as unknown as RosterWindow).TasksRichEditor === undefined) {
  claimRoster();
}

// ------------------------------------------------------------ the mount

/** The reader's names and wiki hrefs already drawn in some rendered HTML (§4.1). */
function harvest(ctx: BoxContext, html: string): void {
  const into = ctx.input.ownerDocument.createElement('template');

  into.innerHTML = html;

  for (const chip of Array.from(into.content.querySelectorAll('[data-mention-id]'))) {
    const name = (chip.textContent ?? '').replace(/^@/, '');

    if (name !== '') {
      ctx.names.set(chip.getAttribute('data-mention-id') ?? '', name);
    }
  }

  for (const wiki of Array.from(into.content.querySelectorAll('[data-wiki-title]'))) {
    ctx.wikis.set(wiki.getAttribute('data-wiki-title') ?? '', wiki.tagName === 'A' ? wiki.getAttribute('href') : null);
  }
}

/**
 * Put the editor's chrome into a host element, mount a prose view in it, and
 * answer with the way to take all of it back. Same contract as `mountRichBox`.
 */
export function mountProseBox(host: HTMLElement, island: ProseBoxIsland, ports: ProseBoxPorts = {}): () => void {
  claimRoster();
  drawChrome(host, island.chrome, island.labels);

  const box = host.querySelector<HTMLElement>('[data-rich]')!;
  const input = box.querySelector<HTMLElement>('[data-rich-input]')!;
  const doc = host.ownerDocument;
  let editable = island.editable;
  let baseline = { spelled: '', stored: island.markdown };
  let live = true;
  let timer: number | null = null;
  let asked = 0;
  // ⚠️ NO TICKET WHERE NONE CAN BE GRANTED (P5 review 5): the switch says `off` only when collab is
  // off for this reader everywhere; `on` covers the superadmins cohort's 3-minute pull-in too (§5.8).
  const room = island.collab !== undefined && editorSwitches().collab === 'on' ? island.collab : undefined;
  // N7: read-only only from a GRANTED ticket until the room (or its refusal) decides. While the ticket is
  // asked the box is today's editor, and what is typed then goes into the room at sync (`collab.ts` `arrive`).
  let waiting = false;
  let role: 'rw' | 'ro' = 'rw';
  let leaveRoom: ((unloading?: boolean) => void) | null = null;
  const canEdit = (): boolean => editable && !waiting && (ctx.mode === 'local' || role === 'rw');

  box.setAttribute('data-rich-engine', 'prose');

  const ctx = {
    box,
    input,
    // Asked of the document each time, as `mirror()` always did: hosts draw the field beside the host.
    get field(): HTMLTextAreaElement | null {
      return doc.getElementById(island.valueId) as HTMLTextAreaElement | null;
    },
    island,
    ports,
    labels: island.labels,
    mode: 'local',
    names: new Map<string, string>(),
    wikis: new Map<string, string | null>(),
    commit(): void {
      if (ctx.mode === 'room') {
        return;
      }

      mirror(ctx, baseline);
      ctx.field?.dispatchEvent(new Event('change', { bubbles: true }));
    },
  } as BoxContext;

  /** C1/C3: set the box's content, editability, field and baseline, as the old `fill()` did. */
  function settle(seed: PMNode | null, markdown: string): void {
    if (seed !== null) {
      // A fresh state, as the old `innerHTML` write was: the undo stack goes with the old content.
      ctx.view.updateState(EditorState.create({ doc: seed, plugins: ctx.view.state.plugins }));
    }

    box.classList.toggle('is-readonly', !editable);
    ctx.view.setProps({ editable: canEdit });

    if (ctx.field !== null) {
      ctx.field.value = markdown;
    }

    baseline = { spelled: toMarkdownOf(ctx.view.state.doc, doc), stored: markdown };
  }

  harvest(ctx, island.seededHtml);

  const unbind = createView(ctx, htmlToDoc(island.seededHtml, doc), () => baseline, canEdit);

  input.setAttribute('data-rich-wired', '1');
  settle(null, island.markdown);

  boxes.set(island.boxId, {
    ctx,
    fill(html, markdown, nowEditable) {
      editable = nowEditable;
      harvest(ctx, html);

      // ⚠️ A BOUND BOX NEVER TAKES CONTENT FROM HERE (C3): in a room the doc, the field and
      // the baseline are the room's; only the editability is the host's.
      if (ctx.mode === 'room') {
        box.classList.toggle('is-readonly', !editable);
        ctx.view.setProps({ editable: canEdit });

        return;
      }

      const settled = toMarkdownOf(ctx.view.state.doc, doc) === String(markdown || '');

      settle(settled ? null : htmlToDoc(html || '', doc), String(markdown || ''));
    },
  });

  // ------------------------------------------------------------ the room (P5, §4.5)

  /** The state line under the box (`live*` labels), drawn only while there is something to say. */
  function say(text: string | null): void {
    let line = box.querySelector<HTMLElement>('[data-rich-live]');

    if (text === null || text === '') {
      line?.remove();

      return;
    }

    if (line === null) {
      line = doc.createElement('p');
      line.className = 'tasks-rich-live';
      line.setAttribute('data-rich-live', '');
      line.setAttribute('role', 'status');
      box.appendChild(line);
    }

    line.textContent = text;
  }

  function stopWaiting(): void {
    waiting = false;
    ctx.view.setProps({ editable: canEdit });
  }

  /**
   * Ask for a ticket, and on a grant load the collab chunk and join. Every
   * refusal, a failed request or chunk, a schema this bundle cannot speak and
   * an address off the app's host leave the box in non-collab mode: today's
   * editor, today's saves. The box stays editable until a ticket is granted.
   */
  async function join(port: RoomPort): Promise<void> {
    const shown = ctx.view.state.doc;
    const answer = await port.ticket().catch(() => null);

    if (!live) {
      return;
    }

    if (answer === null || answer.collab === false || answer.schema !== PROSE_SCHEMA || !onAppHost(answer.url, port.host)) {
      say(answer === null ? null
        : answer.collab === false ? (answer.reason === 'too_large' ? island.labels.liveTooLarge : null)
          : answer.schema !== PROSE_SCHEMA ? island.labels.liveReload : null);
      stopWaiting();

      return;
    }

    waiting = true;
    ctx.view.setProps({ editable: canEdit });

    const chunk = await import('./collab').catch(() => null);

    if (!live || chunk === null) {
      stopWaiting();

      return;
    }

    leaveRoom = chunk.openRoom(ctx, port, answer, {
      ready(granted) {
        role = granted ?? 'rw';
        stopWaiting();
      },
      left(stored, keep, rejoin) {
        leaveRoom = null;
        // The base is the server's last word; the field says the box's text only where it differs.
        settle(null, keep ? (ctx.field?.value ?? stored) : stored);

        if (rejoin && live) {
          void join(port);
        }
      },
      say,
    }, shown);
  }

  if (room !== undefined) {
    void join(room);
  }

  // --- the ports, as `mountRichBox` wires them

  if (ports.people !== undefined) {
    void ports.people().then((list) => {
      if (live) {
        menus.knowPeople(list);
      }
    }).catch(() => {});
  }

  function forgetLookUp(): void {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }

    asked += 1;
  }

  const listeners: Array<[EventTarget, string, EventListener]> = [];
  const on = (target: EventTarget, type: string, fn: EventListener): void => {
    target.addEventListener(type, fn);
    listeners.push([target, type, fn]);
  };

  if (ports.links !== undefined) {
    const links = ports.links;

    on(box, 'tasks:rich-task-query', (event) => {
      const detail = (event as CustomEvent<{ query?: string | null; length?: number }>).detail ?? {};

      forgetLookUp();

      if (detail.query === null || detail.query === undefined) {
        return;
      }

      const query = detail.query;
      const length = detail.length ?? 1;

      timer = window.setTimeout(() => {
        const mine = (asked += 1);

        void Promise.resolve()
          .then(() => links(query))
          .then((groups) => {
            if (mine === asked && live) {
              menus.showLinks(ctx, groups, length);
            }
          })
          .catch(() => {
            if (mine === asked && live) {
              menus.showLinks(ctx, [], length);
            }
          });
      }, LINK_WAIT);
    });
  }

  if (ports.subtask !== undefined) {
    const subtask = ports.subtask;

    on(box, 'tasks:rich-subtask', (event) => subtask((event as CustomEvent<{ title?: string }>).detail?.title ?? ''));
  }

  if (ports.upload !== undefined) {
    const upload = ports.upload;

    on(box, 'tasks:rich-upload', answerUploads((file, image) => upload(file, image)));
  }

  // ⚠️ THE UNLOAD COMES FROM `editorBox.ts`, WHICH BINDS `beforeunload` SYNCHRONOUSLY, BEFORE THE HOST
  // WIRES ITS AUTOSAVE (P8 review S6: this mount waits for the chunk). Window listeners run in order, so a
  // box leaving its room with edits Node never had tells the host to keep them BEFORE `liveSave.ts`'s
  // keepalive flush asks what is outstanding (§4.5 close-while-disconnected).
  if (room !== undefined) {
    on(box, 'prose:unload', () => leaveRoom?.(true));
  }

  on(box, WRITE_EVENT, (event) => {
    // A read-only box (a viewer in a room, `ro`, a refused edit right) takes no write: Node would drop it.
    if (!canEdit()) {
      return;
    }

    const detail = (event as CustomEvent<{ markdown?: string; at?: 'top' | 'all' }>).detail ?? {};
    const written = toDoc(String(detail.markdown ?? ''), WRITE_CTX, doc).content;
    const { state } = ctx.view;
    const tr = detail.at === 'top' ? state.tr.insert(0, written) : state.tr.replaceWith(0, state.doc.content.size, written);

    ctx.view.dispatch(tr.scrollIntoView());
    // The host reads it back: a frozen or demoted box took nothing (P8 review N1).
    (detail as { done?: boolean }).done = true;
  });

  on(box, 'input', () => {
    const field = ctx.field;

    if (field !== null) {
      island.onInput?.(field.value);
    }
  });

  const field = ctx.field;
  const onChange = (): void => island.onCommit?.(field!.value);

  if (field !== null) {
    on(field, 'change', onChange);
  }

  return (): void => {
    if (!live) {
      return;
    }

    live = false;
    forgetLookUp();

    // C8: a box unmounted while focused commits its last keystrokes, once.
    // Explicit, because a removed element's `blur` is not something every
    // engine fires; the view's own listeners go first so none fires twice.
    const focused = input.contains(doc.activeElement);

    unbind();
    // Out of the room first: the host learns whether to keep the text before its own unmount save.
    leaveRoom?.();

    if (focused) {
      ctx.commit();
    }

    listeners.forEach(([target, type, fn]) => target.removeEventListener(type, fn));
    ctx.view.destroy();
    boxes.delete(island.boxId);
    host.innerHTML = '';
  };
}
