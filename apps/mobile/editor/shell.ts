/**
 * What the phone's two editor pages share — D4 of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`, split by M2 of
 * `dev-docs/2026-10-06-phone-live-editing-plan.md`: the bridge, focus, caret,
 * height, theme, stand-ins and ports. The entries are thin: `page.ts` mounts
 * the old editor (`web/rich/host.ts` + `editor.ts`), `prose.ts` the
 * ProseMirror one (`web/proseEditor/mount.ts`). Either is a `react-native-webview`
 * loaded from a string compiled into the app (`pack.mjs` →
 * `src/ui/editor/generated.ts` / `generated-prose.ts`). Every port the editor
 * asks is answered by native over the bridge in `src/ui/editor/bridge.ts`.
 *
 * ⚠️ NOTHING LEAVES THIS PAGE BUT A MESSAGE. The CSP refuses every fetch,
 * frame and form; `window.open` and every link click become an `open` message
 * native re-checks; native refuses any navigation off `about:blank`. No bearer
 * token or cookie is ever handed in; a room ticket is, and only native reaches
 * the network (plan M1).
 *
 * ⚠️ THE BASELINE IS THE BOX'S SPELLING OF THE STORED TEXT, taken once the box
 * is filled, before any draft goes in, and handed to native in `seeded`. Native
 * saves only what differs from it (several edits commit with no `input`).
 */
/// <reference path="../../../resources/js/web/rich/globals.d.ts" />

import '../../../resources/css/tokens.css';
// ⚠️ ONE SUBSET OF THE SOLID FACE, the editor's own glyphs only (`fa.mjs`), never `all.min.css`.
import './fa.css';
import '../../../resources/css/app-drawer.css';
import '../../../resources/css/shared/rich.css';
import './page.css';

import type { RichBoxIsland, RichBoxPorts, StoredUpload } from '../../../resources/js/web/rich/host';
import { toHtml, type HtmlContext } from '@piju/core/prose/html';
import { foldTitle } from '@piju/core/view/wikiTargets';
import { COMMANDS, type Command, type FromPage, type Seed, type ToPage } from '../src/ui/editor/bridge';

declare global {
  interface Window {
    __piju?: (message: ToPage) => void;
    ReactNativeWebView?: { postMessage(data: string): void };
  }
}

export const BOX = 'piju-box';
export const VALUE = 'piju-value';

/** What differs between the two pages. */
export interface Engine {
  /** `renderPastesWith`: a paste is rendered here, on the device. */
  renderPastes(render: (markdown: string) => string): void;
  /** Draw the chrome and mount the box in `host`; answer the way to take both back. `seed` and `ctx` are what the ports and the room read. */
  mount(island: RichBoxIsland, ports: RichBoxPorts, seed: Seed, ctx: HtmlContext): () => void;
  /** The formats the caret stands in. */
  formats(): Set<Command>;
  /** ProseMirror reads the DOM selection on its own `selectionchange` listener, which can run after ours: read the state a frame later. */
  settles?: boolean;
  /** `mention` where the box's own click dispatch is not the way (the old editor types the `@`). */
  mention?(input: HTMLElement): void;
  /** A message only this page takes. */
  message?(message: ToPage): void;
  /** M12: a bound box's `sent` (default: its `data-rich-unsent` absent). */
  sent?(box: Element): boolean;
}

const field = document.createElement('textarea');
field.id = VALUE;
field.hidden = true;
field.readOnly = true;
export const host = document.createElement('div');
document.body.append(field, host);
export { field };

export function post(message: FromPage): void {
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));
}

let seq = 0;
const waiting = new Map<number, (answer: unknown) => void>();

export function ask<T>(message: (mine: number) => FromPage): Promise<T> {
  const mine = (seq += 1);

  return new Promise<T>((resolve) => {
    waiting.set(mine, resolve as (answer: unknown) => void);
    post(message(mine));
  });
}

export function answer(mine: number, value: unknown): void {
  waiting.get(mine)?.(value);
  waiting.delete(mine);
}

export const later = (fn: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fn);
  else setTimeout(fn, 16);
};

// `input`, once per frame: the box mirrors into the field on every keystroke.
let inputQueued = false;
/** What `input` or `text` last said: `text` follows only a change neither reported. */
let said = '';
/**
 * ⚠️ BOUND, ONLY A LOCAL EDIT'S OWN (§3.1): a blur or a command posts none, or the host's draft would take a
 * peer's words as this reader's. `sent` (M12) is the box's `data-rich-unsent` being absent. Not bound: today's.
 */
export function sendInput(): void {
  const pending = inputQueued;
  const room = host.querySelector('[data-rich-room]');

  inputQueued = false;
  // Taken back (a prose page's `leave`): its answer was the last word, and a late frame's input is nobody's.
  if ((room && !pending) || unmount === null) return;
  said = field.value;
  post({ type: 'input', markdown: said, ...(room ? { sent: engine.sent?.(room) ?? !room.hasAttribute('data-rich-unsent') } : {}) });
}

let textTimer: ReturnType<typeof setTimeout> | null = null;
/** Bound, the box changed: if neither an `input` nor an earlier `text` said what it says now, say it, trailing 500 ms. */
export function textChanged(): void {
  if (textTimer !== null) clearTimeout(textTimer);
  textTimer = setTimeout(() => {
    textTimer = null;
    if (field.value !== said) {
      said = field.value;
      post({ type: 'text', markdown: said });
    }
  }, 500);
}

/** A box that was taken back (a new seed, a leave) owes nobody a `text`. */
export function textStop(): void {
  if (textTimer !== null) clearTimeout(textTimer);
  textTimer = null;
}

/** The posted `input` is what a bound box has not yet reported (the frame's own); `acked` flushes it first. */
export function queueInput(): void {
  if (!inputQueued) {
    inputQueued = true;
    later(() => { if (inputQueued) sendInput(); });
  }
}

// Focus and blur. ⚠️ THE LINK PANEL'S OWN FIELDS ARE INSIDE `[data-rich]`, so
// moving into them is not a blur: writing stays open while a URL is typed.
let focused = false;
/** A refocus in progress (`focusBox` on a box that already holds focus): its blur is not the reader's. */
let refocusing = false;
function blurred(): void {
  if (!focused || refocusing) return;
  focused = false;
  sendInput();
  post({ type: 'blur' });
}

// Height: the WebView is as tall as the page, so the sheet does all the scrolling.
let lastHeight = -1;
let measureQueued = false;
function measure(): void {
  if (measureQueued) return;
  measureQueued = true;
  later(() => {
    measureQueued = false;
    const px = Math.ceil(document.body.scrollHeight);

    if (px !== lastHeight) {
      lastHeight = px;
      post({ type: 'height', px });
    }
  });
}

// Caret: where it sits in the page, so native can keep it above the keyboard —
// on every move, and again when native asks (the keyboard has just come up).
let caretQueued = false;
function sendCaret(): void {
  if (!focused || caretQueued) return;
  caretQueued = true;
  later(() => {
    caretQueued = false;
    const selection = window.getSelection();

    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    let rect = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null;

    // A caret on an empty line has no box of its own; its block does.
    if (!rect || (rect.top === 0 && rect.bottom === 0)) {
      const node = selection.focusNode;
      rect = (node instanceof Element ? node : node?.parentElement)?.getBoundingClientRect() ?? null;
    }

    if (rect) post({ type: 'caret', y: Math.round(rect.bottom + window.scrollY) });
  });
}

/** The full-page editor's native bar lights: posted only when the set changes. */
let lastActive = '';
let engine: Engine;
export function sendActive(): void {
  const formats = engine.formats();
  const now = COMMANDS.filter((one) => formats.has(one));
  const key = now.join(' ');

  if (key !== lastActive) {
    lastActive = key;
    post({ type: 'active', formats: now });
  }
}

/**
 * One press on the native bar: the web toolbar's own command, through the
 * editor's own click dispatch (`run()` + `mirror`), off a button kept inside
 * the box for it — so a press here is a press on the web. `mention` is the
 * `/` menu's: the `@` typed, which opens the picker. `subtask` presses the
 * hidden web bar's own button, which reads the selection and posts `subtask`.
 *
 * ⚠️ `input` AFTER THE COMMAND: `run()` repairs the DOM (lists, headings,
 * checkboxes) and mirrors AFTER the box's own `input` event, so native's text
 * would lag the box until the next key.
 */
function command(what: string): void {
  if (!(COMMANDS as readonly string[]).includes(what)) return;
  const input = host.querySelector<HTMLElement>('[data-rich-input]');
  const box = input?.closest('[data-rich]');

  if (!input || !box) return;

  if (what === 'subtask') {
    box.querySelector<HTMLElement>('[data-rich-subtask]')?.click();
    return;
  }
  if (what === 'mention' && engine.mention) {
    engine.mention(input);
  } else {
    let trigger = box.querySelector<HTMLButtonElement>(':scope > [data-piju-command]');

    if (!trigger) {
      trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.hidden = true;
      trigger.setAttribute('data-piju-command', '');
      box.append(trigger);
    }
    trigger.setAttribute('data-rich-do', what);
    trigger.click();
  }
  sendActive();
  sendInput();
}

/**
 * What an image draws: its alt text, or its file name (Decided, 2026-09-23 —
 * `html.ts`'s `image: 'placeholder'` rule), because the CSP loads no attachment
 * and no remote file. As a data: SVG on `srcset`, which the serialiser never
 * reads (`text.ts` keeps `src` and `alt`), so the stored Markdown is untouched
 * and the box's DOM is the editor's own; `img-src data:` allows it.
 */
function standIn(img: HTMLImageElement): string {
  const src = img.getAttribute('src') ?? '';
  const label = img.alt || src.split(/[?#]/)[0].split('/').pop() || src;
  const shown = label.length > 40 ? `${label.slice(0, 39)}…` : label;
  const esc = shown.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.min(320, 28 + shown.length * 8)}" height="32">`
    + '<rect width="100%" height="100%" rx="6" fill="#888" fill-opacity=".15"/>'
    + `<text x="12" y="21" font-family="-apple-system,Roboto,sans-serif" font-size="14" fill="#888">${esc}</text></svg>`;

  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** The stand-in each image was given — a real picture replaces only that, never a newer `srcset`. */
const stood = new WeakMap<HTMLImageElement, string>();

/**
 * Every image draws its stand-in at once; an `/attachments/{id}/` one then
 * asks native for the real bytes (phase P, owner decision 3) — fetched there
 * with the device's credential, answered as a `data:` URL (`img-src data:`),
 * never a token or a URL in this page. Still `srcset` only: stored Markdown
 * is untouched. No answer, offline and uncached, or not a picture: the
 * stand-in stays.
 */
function standIns(): void {
  // ⚠️ NOT PM'S `img.ProseMirror-separator` (the empty `alt`, no `src`): a stand-in on it draws a grey box in the line.
  host.querySelectorAll<HTMLImageElement>('img:not([srcset]):not(.ProseMirror-separator)').forEach((img) => {
    const shown = standIn(img);
    img.srcset = shown;
    stood.set(img, shown);
    const id = Number(/^\/attachments\/(\d+)\//.exec(img.getAttribute('src') ?? '')?.[1]);

    if (!id) return;
    void ask<string | null>((mine) => ({ type: 'image', seq: mine, id })).then((url) => {
      if (url && img.srcset === stood.get(img)) img.srcset = url;
    });
  });
}

function theme(scheme: 'light' | 'dark', tokens: Record<string, string>): void {
  const root = document.documentElement;

  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(`--${name}`, value);
  root.style.colorScheme = scheme;
  // ⚠️ AND THE WEB'S OWN ATTRIBUTE: `tokens.css`'s `prefers-color-scheme` rules
  // stand down under `[data-theme]`, so the app's setting beats the OS's.
  root.dataset.theme = scheme;
}

let unmount: (() => void) | null = null;

function ports(seed: Seed): RichBoxPorts {
  const stands = new WeakMap<File, { pick: number; index: number }>();

  return {
    people: async () => seed.people.filter((person) => person.onBoard !== false).map((person) => ({ id: person.id, name: person.name, avatar: null })),
    ...(seed.links ? { links: (query: string) => ask((mine) => ({ type: 'linkQuery', seq: mine, query })) } : {}),
    subtask: (title) => post({ type: 'subtask', title }),
    ...(seed.uploads ? {
      // ⚠️ THE BYTES NEVER ENTER THE PAGE: native holds the picked files, the
      // editor gets named stand-ins, and an upload names native's own pick.
      pick: async (image: boolean) => {
        const mine = (seq += 1);
        const names = await new Promise<string[]>((resolve) => {
          waiting.set(mine, resolve as (answer: unknown) => void);
          post({ type: 'pick', seq: mine, image });
        });

        return names.map((name, index) => {
          const stand = new File([], name);
          stands.set(stand, { pick: mine, index });

          return stand;
        });
      },
      upload: async (file: File) => {
        const at = stands.get(file);

        return at ? ask<StoredUpload | null>((mine) => ({ type: 'upload', seq: mine, pick: at.pick, index: at.index })) : null;
      },
    } : {}),
  };
}

function seedBox(seed: Seed): void {
  theme(seed.scheme, seed.tokens);
  document.body.classList.toggle('piju-bare', seed.bare === true);
  document.body.classList.toggle('piju-nobar', seed.nobar === true || seed.readOnly === true);
  const names = new Map(seed.people.map((person) => [Number(person.id), person.name]));
  const wiki = new Map(seed.wiki);
  // `hrefs: 'server'`: an editor seed keeps every href the server keeps, so the save writes it back.
  const ctx: HtmlContext = {
    mention: (id) => names.get(id) ?? null,
    unknown: seed.mentionUnknown,
    wiki: (title) => wiki.get(foldTitle(title)) ?? null,
    hrefs: 'server',
  };
  // ⚠️ A PASTE IS RENDERED HERE, on the device — the page's CSP refuses a fetch to the server.
  engine.renderPastes((markdown) => toHtml(markdown, ctx));
  const html = toHtml(seed.stored, ctx);

  unmount?.();
  textStop();
  unmount = engine.mount({
    chrome: { ...seed.spec, box: BOX, value: VALUE, uploads: seed.uploads, richHtml: html },
    labels: seed.labels,
    seededHtml: html,
    markdown: seed.stored,
    boxId: BOX,
    valueId: VALUE,
    editable: seed.readOnly !== true,
    onInput: queueInput,
    onCommit: (markdown) => { if (!refocusing) post({ type: 'commit', markdown }); },
  }, ports(seed), seed, ctx);

  // `mountRichBox` wires and fills once the editor module has answered.
  let looks = 100;
  const whenWired = (): void => {
    if (!host.querySelector('[data-rich-wired="1"]')) {
      if ((looks -= 1) > 0) setTimeout(whenWired, 10);

      return;
    }

    const baseline = field.value;

    if (seed.draft !== null && seed.draft !== seed.stored) {
      window.TasksRichEditor?.fill(BOX, toHtml(seed.draft, ctx), seed.draft, true);
    }

    said = field.value;
    standIns();
    post({ type: 'seeded', baseline });
    measure();
  };

  whenWired();
}

/** Take the box back now: the next seed's, and a prose page's `leave`. */
export function unmountBox(): (() => void) | null {
  const gone = unmount;

  unmount = null;
  textStop();

  return gone;
}

export function startShell(which: Engine): void {
  engine = which;

  // ⚠️ THE ONLY WAYS OUT, BOTH TURNED INTO A MESSAGE: the link popover's "Open
  // link" calls `window.open`, and a link click inside the box must place the
  // caret, never navigate.
  window.open = (url?: string | URL): null => {
    if (url !== undefined && String(url) !== '') post({ type: 'open', href: String(url) });

    return null;
  };
  document.addEventListener('click', (event) => {
    if ((event.target as Element | null)?.closest?.('a[href]')) event.preventDefault();
  }, true);

  document.addEventListener('focusin', (event) => {
    if (!focused && (event.target as Element | null)?.closest?.('[data-rich]')) {
      focused = true;
      post({ type: 'focus' });
    }
  });
  document.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget as Element | null)?.closest?.('[data-rich]')) blurred();
  });
  window.addEventListener('blur', blurred);
  document.addEventListener('selectionchange', sendCaret);
  document.addEventListener('selectionchange', engine.settles ? () => later(sendActive) : sendActive);

  window.__piju = (message: ToPage): void => {
    switch (message.type) {
      case 'seed':
        seedBox(message);
        break;
      case 'theme':
        theme(message.scheme, message.tokens);
        break;
      case 'focusBox': {
        const input = host.querySelector<HTMLElement>('[data-rich-input]');

        if (input && document.activeElement === input) {
          // ⚠️ ALREADY FOCUSED, NO KEYBOARD: a JS focus that landed before the
          // web view itself held focus (Android, a screen still sliding in)
          // raises no IME, and a second `focus()` is a no-op. Blur and focus
          // again, quietly, caret kept.
          const kept = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0).cloneRange() : null;
          refocusing = true;
          try { input.blur(); input.focus(); } finally { refocusing = false; }
          if (kept) { window.getSelection()?.removeAllRanges(); window.getSelection()?.addRange(kept); }
        } else if (input) {
          input.focus();
          const range = document.createRange();
          range.selectNodeContents(input);
          range.collapse(message.start === true);
          window.getSelection()?.removeAllRanges();
          window.getSelection()?.addRange(range);
        }
        break;
      }
      case 'caret':
        sendCaret();
        break;
      case 'blurBox':
        // Native's "Done": the page's own blur, so `focusout` commits and says `blur`.
        (document.activeElement as HTMLElement | null)?.blur?.();
        break;
      case 'flush':
        // ⚠️ FROM INSIDE THE HANDLER, NO BLUR: the field is mirrored on every
        // edit, so it already says what the box says.
        post({ type: 'flushed', seq: message.seq, markdown: field.value });
        break;
      case 'links':
        answer(message.seq, message.groups);
        break;
      case 'picked':
        answer(message.seq, message.names);
        break;
      case 'uploaded':
        answer(message.seq, message.stored);
        break;
      case 'clear':
        window.TasksRichEditor?.fill(BOX, '', '', true);
        break;
      case 'command':
        command(message.do);
        break;
      case 'image':
        answer(message.seq, message.url);
        break;
      case 'reveal':
        host.querySelectorAll('[data-rich-input] :is(h1,h2,h3,h4,h5,h6)')[message.index]?.scrollIntoView({ block: 'start' });
        break;
      default:
        engine.message?.(message);
    }
  };

  new MutationObserver(() => { standIns(); measure(); })
    .observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });

  if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(document.body);

  // ⚠️ THE FLOOR (Decided, 2026-09-23): the chrome's CSS needs `:has()` (iOS
  // 16.4, the app's own floor, `ios/Podfile:23`; Android System WebView 105).
  // Below it native draws a plain field.
  post({ type: 'ready', rich: typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('selector(:has(a))') });
}
