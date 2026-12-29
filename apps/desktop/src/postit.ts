/**
 * A native post-it — N2 of `dev-docs/2026-09-24-desktop-post-its.md` (D4, D5).
 *
 * The window `postit_open` builds, labelled `postit-<tenant>-<id>`. It runs the
 * web's own module with `native: true` (the OS moves and sizes it, nothing is
 * kept or restored here) and owns no database: main does (D4). So its port
 * talks to main by events, each carrying `{tenant, id}`:
 * - `postit:ask` → `postit:content`: the card, the board's names for a paste,
 *   the window's stored `shaded` and `onTop`, and main's look;
 * - `postit:save` → `postit:reply`: main queues `note.update` and answers only
 *   once it is in (or refused) — that answer is the save's ack;
 * - `postit:flush`: the pause written and acked, then close — `postit:closed`
 *   leaves last, so main answers every save until then;
 * - `postit:geometry`, `postit:follow`, `postit:open`, and `postit:look` from main.
 * Everything to main goes through Rust's `postit_emit`, which stamps the pair
 * from this window's own label — and so does this window's own size, pin,
 * drag and close (`postit:where`/`size`/`top`/`drag`/`close`), which Rust
 * applies to the caller alone: a `core:window` grant could name any window.
 * Everything from main is heard as this window (`win.listen`), never what main
 * tells another.
 *
 * ⚠️ A PUSH NEVER LANDS UNDER THE CARET (D5's gate): content that arrives while
 * this window has focus waits for its `blur` — and then it is asked for AFRESH,
 * after this window's own last saves are in, never drawn from the held copy.
 */

import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { t } from '../../../resources/js/lang/store.js';
import { applyLocale, desktopLocale, LOCALE_CHANGED, mirroredLocale } from './locale';
import type { Card, NotePostItApi, PostItPort } from '../../../resources/js/web/notePostIt/index';
import type { NoTicket, RoomEvent, StoredEvent, Ticket } from '../../../resources/js/web/proseEditor/types';
import { lookTokens, mirroredLook, parseLook, watchOs, wearLook, type DesktopLook } from './look';
import type { DesktopProse } from './rich/ProseHtml';
import { listenForFormatMenu } from './rich/formatMenu';
import { askNoteLink } from './rich/links';
import { mountEditor, pickEdits } from './views/PostIts';
import { APP_HOST } from './live/room';
import { standInImages } from './rich/images';
import { fitColourMenus } from './postitMenu';
import './postit.css';

interface Pair { tenant: number; id: number }
interface Content extends Pair { card: Card; people: DesktopProse['people']; wiki: [string, number][]; images?: Record<number, string>; shaded: boolean; onTop: boolean; look: DesktopLook; made?: boolean }
type Module = typeof import('../../../resources/js/web/notePostIt/index');

const win = getCurrentWindow();
listenForFormatMenu();
// Rust's label: a note made offline and not yet sent has a local (negative) id, written `n<id>`.
const [, tenant, id] = (/^postit-(\d+)-(n?\d+)$/.exec(win.label) ?? ['', '0', '0']).map(part => Number(part.replace(/^n/, '-')));

let module: Module | null = null;
let content: Content | null = null;
let prose: DesktopProse | undefined;
let arrived!: () => void;
const first = new Promise<void>(done => { arrived = done; });
/** A push that came while this window had focus. */
let held = false;
/** A fresh copy asked for: the next content is drawn. */
let fresh = false;
/** Main's look; its mirror until main's first word, so the window never opens in the default. */
let look: DesktopLook = mirroredLook();
/** A save main has not answered is refused after this; `settle()` gives up after it too — inside main's 8 s. */
const WAIT_MS = 6_000;
let redrawing = false;
let drawn = false;
let shaded = false;
let onTop = false;
/** The unrolled size, while rolled up to the bar. */
let full: { w: number; h: number } | null = null;
const sending = new Set<Promise<unknown>>();
const replies = new Map<number, (refused: string | null) => void>();
const tickets = new Map<number, (answer: Ticket | NoTicket | null) => void>();
let nonce = 0;
/** The body this window was edited from: the card it drew, then each body it sent — a save's base (notes D3). */
let base: string | null = null;

const mine = (payload: Partial<Pair> | null) => payload?.tenant === tenant && payload?.id === id;
const toMain = (event: string, payload: object = {}) => invoke('postit_emit', { event, payload: { tenant, id, ...payload } });
/** Where this window stands, logical — read by Rust off the caller. */
const where = () => toMain('postit:where') as Promise<{ x: number; y: number; w: number; h: number }>;
const closeMe = () => toMain('postit:close');
const api = () => (window as unknown as { TasksNotePostIt?: NotePostItApi }).TasksNotePostIt;
/** The images main resolved for this card (`postit:content`), read-only pane and box alike. */
const imageOf = async (asked: number) => content?.images?.[asked] || null;

const port: PostItPort = {
  native: true,
  async card(asked) {
    if (asked !== id) return null;
    await first;
    base = content!.card.spec.body;
    return content!.card;
  },
  send(_, fields) {
    // Main runs its own `pickEdits(edits)` on what arrives (`PostIts.ts`'s `postit:save`
    // handler): the raw fields go over the wire, never this window's own pick, or a
    // second pick over an already-picked object drops `postit_colour` (D4).
    const edits = pickEdits(fields);
    // Moved at send, put back on a refusal: a later save is based on this one, as `RichBox` does.
    const from = base;
    if (edits.body !== undefined) base = edits.body;
    const sent = new Promise<Record<string, unknown>>((resolve, reject) => {
      const n = ++nonce;
      const timer = setTimeout(() => replies.get(n)?.(''), WAIT_MS);
      replies.set(n, refused => {
        clearTimeout(timer);
        replies.delete(n);
        if (refused === null) resolve(edits.title === undefined ? {} : { title: edits.title.trim() });
        else { if (base === edits.body) base = from; reject(new Error(refused)); }
      });
      toMain('postit:save', { nonce: n, edits: fields, ...(from === null ? {} : { base: from }) }).catch((error: unknown) => { if (base === edits.body) base = from; replies.delete(n); reject(error); });
    });
    sending.add(sent);
    const done = () => { sending.delete(sent); };
    sent.then(done, done);
    return sent;
  },
  // P5: the note's live room. This window owns no store and no transport: main asks for the
  // ticket (after its outbox) and writes the row from each store.
  editor: (panel, spec) => {
    const mounted = mountEditor(panel, spec, prose, {
      port: {
        doc: 'note',
        id: spec.id,
        host: APP_HOST,
        ticket: () => new Promise(resolve => {
          const n = ++nonce;
          const timer = setTimeout(() => tickets.get(n)?.(null), 12_000);
          tickets.set(n, answer => { clearTimeout(timer); tickets.delete(n); resolve(answer); });
          toMain('postit:ticket', { nonce: n }).catch(() => tickets.get(n)?.(null));
        }),
      },
      stored: (markdown, updatedAt) => void toMain('postit:stored', { markdown, updatedAt }).catch(() => undefined),
    });
    // ⚠️ THE BASE FOLLOWS THE ROOM (P5 review 4): in a room this window sends no body, so `base` would
    // stay the card's; after the kill switch, a lineage swap or an expiry the next save would fork.
    mounted.box.addEventListener('prose:stored', event => { base = (event as CustomEvent<StoredEvent>).detail.markdown; });
    mounted.box.addEventListener('prose:room', event => {
      const { bound, stored } = (event as CustomEvent<RoomEvent>).detail;
      if (!bound && stored !== undefined) base = stored;
    });
    return mounted;
  },
  flash: message => {
    const line = document.querySelector('[data-postit-state]');
    if (line) { line.textContent = message; line.classList.add('is-bad'); }
  },
  // The editor's "Open as post-it" on another note opens that note's own window.
  beforeShow: other => {
    if (other !== id) void toMain('postit:open', { other });
    return other === id;
  },
};

/**
 * Write the pause and wait for main's ack of every save, a follow-up save
 * (`liveSave`'s ask-again) included — until none is left, or `WAIT_MS` is up.
 */
async function settle(): Promise<void> {
  const until = Date.now() + WAIT_MS;
  for (;;) {
    module?.flushAll();
    await new Promise(resolve => setTimeout(resolve, 0));
    const left = until - Date.now();
    if (sending.size === 0 || left <= 0) return;
    await Promise.race([Promise.allSettled([...sending]), new Promise(resolve => setTimeout(resolve, left))]);
  }
}

/** Main's look (`DesktopTheme`'s palette, scheme, attributes and body classes), painted here as it is there. */
function paint(next?: DesktopLook): void {
  if (next) look = parseLook(next);
  const { scheme, tokens } = lookTokens(look);
  const root = document.documentElement;
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(`--${name}`, value);
  root.style.colorScheme = scheme;
  wearLook(look);
}

/** A push to draw: this window's own saves go in first, then main is asked for the note as it now is. */
async function refresh(): Promise<void> {
  held = false;
  await settle();
  fresh = true;
  await toMain('postit:ask');
}

function redraw(): void {
  held = false;
  redrawing = true;
  api()?.shut(id);
  api()?.show(id);
}

/** Where this window stands, for main to keep under `desktop.postits.native`. */
async function report(): Promise<void> {
  const { x, y, w, h } = await where();
  await toMain('postit:geometry', { x, y, w: shaded && full ? full.w : w, h: shaded && full ? full.h : h, shaded, onTop });
}

/** Float on top: over every other app's windows, or among them. */
async function float(on: boolean): Promise<void> {
  await toMain('postit:top', { on });
  onTop = on;
  document.querySelector('[data-postit-pin]')?.setAttribute('aria-pressed', String(on));
  await report();
}

/** Rolled up, the window is the bar; unrolled, it is the size it had. */
async function fit(rolled: boolean): Promise<void> {
  shaded = rolled;
  if (rolled) {
    const { w, h } = await where();
    full = { w, h };
    await toMain('postit:size', { w, h: document.querySelector<HTMLElement>('[data-postit-bar]')?.offsetHeight || 40, min: false });
  } else {
    await toMain('postit:size', { w: full?.w ?? 320, h: full?.h ?? 240, min: true });
  }
}

/** What a press on the bar lands on that is a control of its own, not the bar — as Tauri's drag region reads it. */
const CONTROL = 'a, button, input, select, textarea, label, summary, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"]), [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="option"]';

/** The bar drags the window (its controls do not) — through Rust, on this window alone — and carries the pin. */
function dress(box: HTMLElement): void {
  const bar = box.querySelector('[data-postit-bar]');
  if (bar === null) return;
  // A single press only: the bar's double-click rolls the post-it up.
  bar.addEventListener('mousedown', event => {
    const press = event as MouseEvent;
    if (press.button !== 0 || press.detail !== 1) return;
    const control = (press.target as Element | null)?.closest?.(CONTROL);
    if (control && bar.contains(control)) return;
    // As Tauri's drag region did: no caret, and no other listener hears the press.
    press.preventDefault();
    press.stopPropagation();
    void toMain('postit:drag');
  });
  const pin = document.createElement('button');
  pin.type = 'button';
  pin.className = 'tasks-postit-button';
  pin.setAttribute('data-postit-pin', '');
  pin.setAttribute('aria-label', t('postit_float'));
  pin.title = t('postit_float_hint');
  pin.setAttribute('aria-pressed', String(onTop));
  pin.innerHTML = '<i class="fas fa-thumbtack" aria-hidden="true"></i>';
  pin.addEventListener('click', () => void float(!onTop));
  // Not the bar's double-click, which rolls the post-it up.
  pin.addEventListener('dblclick', event => event.stopPropagation());
  bar.insertBefore(pin, bar.querySelector('[data-postit-shade]'));
}

/** The caret into the prose once the editor has wired it (a few frames after the box). ponytail: 2 s of 50 ms tries. */
function typeInto(box: HTMLElement, tries = 40): void {
  const input = box.querySelector<HTMLElement>('[data-rich-wired="1"]');
  if (input) input.focus();
  else if (tries > 0) setTimeout(() => typeInto(box, tries - 1), 50);
}

function watch(): void {
  new MutationObserver(() => {
    if (typeof document === 'undefined') return;
    const box = document.querySelector<HTMLElement>(`[data-postit="${id}"]`);
    if (box === null) {
      // Closed from its own bar, or Escape: the pause is written, the window goes.
      if (drawn && !redrawing) void closeMe();
      return;
    }
    if (box.querySelector('[data-postit-pin]') === null) {
      dress(box);
      // Rolled up as stored on the first draw, and as it stands on a redraw.
      if (drawn ? shaded : content?.shaded) box.querySelector<HTMLElement>('[data-postit-shade]')?.click();
      // ⌃⌥N's note is typed into at once — on its first draw only.
      if (!drawn && content?.made) typeInto(box);
      drawn = true;
      redrawing = false;
    }
    if (box.classList.contains('is-shaded') !== shaded) void fit(!shaded);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

/** A link never navigates this window: main follows it, and "Open note" opens the pane there. */
function onLink(event: MouseEvent): void {
  const link = (event.target as Element | null)?.closest?.('a[href]');
  if (!link) return;
  event.preventDefault();
  if (!link.classList.contains('tasks-postit-button') && link.closest('[contenteditable="true"]') && !(event.metaKey || event.ctrlKey)) return;
  // A note link in the prose asks first, as everywhere: "Open note" is main's to follow, "Open as post-it" `beforeShow`'s.
  const follow = (href: string) => { void toMain('postit:follow', { href }); };
  if (link.classList.contains('tasks-postit-button') || !askNoteLink(event, link, follow)) follow(link.getAttribute('href') ?? '');
}

async function start(): Promise<void> {
  // Main's locale (B2), before a word is drawn; English when main never loaded one.
  await applyLocale(mirroredLocale(), { mirror: false }).catch(() => undefined);
  (window as unknown as { PijuPostItPort?: PostItPort }).PijuPostItPort = port;
  document.addEventListener('click', onLink, true);
  document.addEventListener('auxclick', onLink, true);
  window.open = (url?: string | URL) => { void toMain('postit:follow', { href: String(url ?? '') }); return null; };
  window.addEventListener('blur', () => { if (held) void refresh(); });
  paint();
  // The read-only pane has no box to draw its attachments: the whole card is watched.
  standInImages(document.body, imageOf);
  watchOs(() => paint());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => void report(), 400); };
  await Promise.all([
    win.listen<Content>('postit:content', ({ payload }) => {
      if (!mine(payload)) return;
      const was = content;
      content = payload;
      prose = { people: payload.people, wiki: new Map(payload.wiki), links: async () => [], image: imageOf };
      paint(payload.look);
      if (was === null) { onTop = payload.onTop; arrived(); return; }
      // ⚠️ A BOX IN ITS LIVE ROOM TAKES NO PUSH (§5.6): the room is the text, and a redraw would leave it.
      if (document.querySelector('[data-rich-room]')) return;
      if (fresh) { fresh = false; redraw(); return; }
      if (document.hasFocus()) held = true;
      else void refresh();
    }),
    win.listen<Pair & { look: DesktopLook }>('postit:look', ({ payload }) => {
      if (!mine(payload)) return;
      const was = look.postitColour;
      paint(payload.look);
      // A new reader default recolours a note that wears none of its own: its card, asked afresh.
      if (content && look.postitColour !== was) void refresh();
    }),
    // B3: main switched language. Its words here, then the card (whose labels are main's) asked for afresh, saves first.
    win.listen<string>(LOCALE_CHANGED, async ({ payload }) => {
      if (payload === desktopLocale()) return;
      await applyLocale(payload, { mirror: false }).catch(() => undefined);
      if (content) await refresh();
    }),
    win.listen<Pair & { nonce: number; refused: string | null }>('postit:reply', ({ payload }) => {
      if (mine(payload)) replies.get(payload.nonce)?.(payload.refused ?? null);
    }),
    win.listen<Pair & { nonce: number; answer: Ticket | NoTicket | null }>('postit:ticket-reply', ({ payload }) => {
      if (mine(payload)) tickets.get(payload.nonce)?.(payload.answer ?? null);
    }),
    // Main closing this window (a quit, a sign-out, a delete, the pane): the close below writes the pause.
    win.listen<Pair>('postit:flush', async ({ payload }) => { if (mine(payload)) await closeMe(); }),
    // Every close — the bar's, Escape's, ⌘W, main's — writes the pause and waits for its acks first.
    // Rust holds the close while this is heard, and destroys the window on `postit:closed`.
    win.listen('tauri://close-requested', async () => { await settle(); await toMain('postit:closed').catch(() => undefined); }),
    win.onMoved(later),
    win.onResized(later),
  ]);
  watch();
  fitColourMenus();
  module = await import('../../../resources/js/web/notePostIt/index');
  api()?.show(id);
  await toMain('postit:ask');
}

export const started = start();
