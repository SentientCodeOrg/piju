/**
 * Looking at an attachment instead of saving it.
 *
 * Images become thumbnails; clicking one — or any other previewable file's tile
 * — opens a lightbox over the page. The drawer is an off-canvas that UIkit moves
 * to <body>, so the lightbox is appended to <body> too: nested inside the drawer
 * it would be clipped by the panel and would scroll with it.
 *
 * ⚠️ WHAT MAY BE SHOWN IS THE SERVER'S DECISION, not this file's. Every
 * attachment arrives with `preview_kind` ('image', 'pdf', 'text', 'audio',
 * 'video', 'doc', 'sheet', 'archive' or null) already resolved by
 * AttachmentPreview, and anything null is left as a download link. Guessing here
 * from the filename would be a second opinion that can disagree with the one the
 * preview route enforces — and for 'doc' and 'sheet' it would be wrong on most instances,
 * since those depend on a LibreOffice the server may not have.
 *
 * ⚠️ PHASE 8, SEAM #8 — A LIFT, AND `window.TasksFilePreview` STAYS. This file
 * is `resources/js/app/file-preview.js` in TypeScript; the IIFE is gone and the
 * global is not, because two call sites in one module this program does not
 * typecheck still read it: `web/menu/row.ts:1703` and `:4807` (the row menu's
 * preview entry, and the press that runs it). `task-drawer.js:2244`, `:5387`
 * and `:13780` (the attachment tile's glyph, twice, and the drawer's own
 * `show()`) read it too, until round 5 (2026-09-18) deleted the file — the
 * glyph has no reader through this global any more (`ui/app/task/
 * AttachmentList.tsx` keeps its own copy of `glyphFor()` instead; see the
 * paragraph below), and `show()`'s caller is `web/app/task/TaskSurface.tsx`'s
 * `onOpenAttachment`, through the `filePreview()` seam rather than off
 * `window` directly. It is published from MODULE SCOPE, once, from one object
 * literal — `web/drag/engine.ts`'s arrangement and for the same reason:
 * `web/menu/row.ts`, the one vanilla reader left, asks for it at evaluation
 * time, not after a React commit. `9a93d8d0` is the worked example;
 * `e2baa443` is the other kind, where nothing vanilla read the global and it
 * died with the file.
 *
 * ⚠️ ONE FILE, NOT A `web/filePreview/` DIRECTORY, AND THAT IS A DECISION.
 * `web/drag/` split because three React modules import its pure half without
 * wanting the engine. Nothing imports a pure half of this one: the vanilla
 * readers take `glyphFor` off the global, `seams.ts` reads the whole object,
 * and Tier A's `ui/app/task/AttachmentList.tsx` keeps a deliberate SECOND COPY
 * of `glyphFor()` (its own docblock says why — Tier A has no DOM and no seam,
 * and a seam-backed glyph would freeze `fa-file` into the first paint). A split
 * with no borrower is a directory for its own sake.
 *
 * ⚠️ THE STRINGS COME FROM `web/t.ts`, READ AT CALL TIME. The IIFE froze
 * `PijuT` into a local at evaluation — `var t = typeof PijuT === 'function' ?
 * PijuT : function (key) { return key; }` — which is the same translator and
 * the same no-fallback rule (a miss returns the key), one tick earlier. All ten
 * keys this file asks for are in the `js` group of `lang/en`, `lang/it` and
 * `lang/es`. ⚠️ AND UNLIKE `cheer.js`, THIS FILE HAD NO `window.t` BUG TO FIX:
 * the comment it carried on that line is the receipt for the day it was fixed
 * here, and it is carried over below rather than restated as news.
 *
 * ⚠️ THE LIGHTBOX WEARS `overlayInert.ts`'s `OVERLAY_ATTR` WHILE IT IS UP,
 * AND IT IS SET AND TAKEN OFF RATHER THAN WRITTEN ONCE IN `build()`. Every
 * React host in this product renders NOTHING while its dialog is shut, which
 * is why `OVERLAY_ROOTS`'s own docblock can say presence IS openness and why
 * those hosts stamp the mark in their JSX and never think about it again.
 * This one is the exception the rule was written against: `build()` appends
 * ONE `<div class="tasks-lightbox">` to `<body>` on first use and that node
 * stays there for the life of the document, `hidden` between opens. A mark
 * stamped in `build()` would therefore answer `document.querySelector(
 * DIALOG_OVER_PAGE)` on every page that had ever previewed a file — `q`, `s`,
 * the arrows, the Tab chords and `menu/row.ts`'s hand-over all fenced off
 * permanently, by a lightbox nobody can see. So it is toggled with `hidden`,
 * in `show()` and `hide()`, and those two functions are the only writers.
 *
 * ⚠️ AND NO `openOverlay()` ENTRY, WHICH IS WHERE THIS PARTS FROM THE ELEVEN
 * REACT CALL SITES. Escape is already answered, by this file's own
 * `document` listener at the foot of the page, and it is already correctly
 * ORDERED against the stack without joining it: an overlay opened over the
 * lightbox binds on `window` in capture and stops the keystroke immediately,
 * so the first press closes that overlay and the second reaches this
 * listener and the lightbox — last in, first out, which is what the stack
 * exists to produce. There is nothing for an entry to fix here, and an entry
 * would have to be pushed from `show()` and released from `hide()` by hand,
 * i.e. a second piece of open/shut bookkeeping that can drift from `hidden`.
 */

import { OVERLAY_ATTR } from './chrome/overlayInert';
import type { ProseWire } from '@piju/core/prose/html';
import { contextFor, toHtml } from './prose';
import { t } from './t';

/**
 * One attachment, in the lightbox's own vocabulary.
 *
 * ⚠️ THE SAME FOUR FACTS `seams.ts`'s `FilePreviewRow` NAMES, and deliberately
 * a separate declaration: that interface is what a React caller hands the
 * GLOBAL, this one is what the functions below read. They are checked against
 * each other by nothing but the roster test beside this file, because the
 * global crosses a `window` cast in both directions.
 */
export interface PreviewFile {
  id: number | string;
  original_name: string;
  preview_kind: string | null;
  size_bytes: number;
}

/**
 * As much of a row as `fileFromRow()` reads.
 *
 * ⚠️ `getAttribute` IS OPTIONAL BECAUSE THE GUARD BELOW IS REAL. `lib.dom` says
 * every `Element` has it, so typing the parameter `Element` would make
 * `!row.getAttribute` a branch the compiler calls impossible — and the callers
 * that reach this function are untyped JavaScript (`showRow`'s own `closest()`
 * result is an Element; `window.TasksFilePreview.fileFromRow` is whatever a
 * vanilla module passes). The narrower shape keeps the runtime check honest
 * instead of deleting it, which is `web/drag/engine.ts`'s rule for the four
 * detects that port kept.
 */
interface AttributeReader {
  getAttribute?(name: string): string | null;
}

/**
 * The URL that shows a file, as opposed to the one that saves it.
 */
export function previewUrl(id: number | string): string {
  return '/attachments/' + id + '/preview';
}

/**
 * The URL that saves a file.
 */
export function downloadUrl(id: number | string): string {
  return '/attachments/' + id;
}

/**
 * The URL that returns a Markdown file already rendered.
 */
export function markdownUrl(id: number | string): string {
  return '/attachments/' + id + '/markdown';
}

/**
 * Past this many bytes a text file is offered as a tab, not drawn inline.
 *
 * The whole file arrives in one fetch and lands in a single <pre>, and the
 * upload limit is 25 MB — a log that size would lock the tab up for as long
 * as it took to lay out. Half a megabyte is more than anybody reads in a
 * drawer, and over it the fallback link is a better answer than a freeze.
 */
export const TEXT_MAX_BYTES = 512 * 1024;

/**
 * The Font Awesome glyph that stands in for a file of this kind.
 *
 * Exported because the drawer draws the tiles and the lightbox draws the
 * fallbacks, and the two disagreeing about what a sound file looks like is
 * the kind of thing nobody notices until a reader does.
 */
export function glyphFor(kind: string | null): string {
  if (kind === 'pdf') {
    return 'fa-file-pdf';
  }

  if (kind === 'text') {
    return 'fa-file-lines';
  }

  if (kind === 'audio') {
    return 'fa-file-audio';
  }

  if (kind === 'video') {
    return 'fa-file-video';
  }

  if (kind === 'doc') {
    return 'fa-file-word';
  }

  if (kind === 'sheet') {
    return 'fa-file-excel';
  }

  if (kind === 'archive') {
    return 'fa-file-zipper';
  }

  return 'fa-file';
}

/**
 * Which attachments the lightbox can step between.
 *
 * Only the images: stepping from a picture into a PDF viewer, a half-played
 * film or a wall of text and back is disorienting, and the arrow keys stop
 * meaning one thing.
 *
 * ⚠️ THE LIST AND ITS ENTRIES ARE BOTH ALLOWED TO BE NOTHING, and that is the
 * shape the JS had (`(files || []).filter(function (file) { return file && …`).
 * A task with no attachments hands `undefined`, and a vanilla caller can hand
 * a sparse array; both answer `[]` rather than throwing.
 */
export function viewable(files: ReadonlyArray<PreviewFile | null | undefined> | null | undefined): PreviewFile[] {
  return (files || []).filter((file): file is PreviewFile => {
    return file !== null && file !== undefined && file.preview_kind === 'image';
  });
}

/**
 * Index to move to, wrapping at both ends.
 *
 * @param step -1 or 1
 */
export function stepIndex(current: number, step: number, total: number): number {
  if (total <= 0) {
    return 0;
  }

  return ((current + step) % total + total) % total;
}

/**
 * One attachment, read off a ROW rather than out of a payload.
 *
 * ⚠️ HOME'S "Latest files" HAS NO PAYLOAD. The drawer and the cabinet both
 * hold an array of attachment objects and hand show() the one that was
 * clicked; that card draws five rows off five different boards and has no
 * such list, so the four facts the lightbox reads — id, name, kind, size —
 * ride on the row itself.
 *
 * ⚠️ NO KIND MEANS NOT PREVIEWABLE, and `null` is the answer. The attribute
 * is absent exactly where the server said so — a type this product cannot
 * render, a document on an instance with no LibreOffice — and returning
 * nothing is what lets a caller fall back instead of opening an empty
 * panel. Never guessed from the name: that would be a second opinion able
 * to disagree with the one the preview route enforces.
 *
 * @returns The shape show() reads, or null.
 */
export function fileFromRow(row: AttributeReader | null | undefined): PreviewFile | null {
  if (!row || !row.getAttribute) {
    return null;
  }

  const id = row.getAttribute('data-file-id');
  const kind = row.getAttribute('data-file-kind');

  if (!id || !kind) {
    return null;
  }

  return {
    id: id,
    original_name: row.getAttribute('data-file-name') || '',
    preview_kind: kind,
    size_bytes: Number(row.getAttribute('data-file-size')) || 0
  };
}

/**
 * The lightbox's own nodes, once it has been built.
 *
 * ⚠️ ONE RECORD WHERE THE IIFE HAD SEVEN `null` LOCALS, AND THIS IS THE ONE
 * SHAPE CHANGE IN THE PORT. `box`, `stage`, `caption`, `openLink`, `saveLink`,
 * `prevButton` and `nextButton` were seven parallel variables that `build()`
 * filled together and everything below read without checking — which a strict
 * program cannot express: narrowing `box !== null` says nothing about `stage`.
 * Gathering them means ONE `ui === null` question, asked where the JS asked
 * nothing, and no non-null assertion anywhere. Every statement that follows is
 * otherwise the statement that was there.
 */
interface Lightbox {
  box: HTMLDivElement;
  stage: HTMLDivElement;
  caption: HTMLSpanElement;
  openLink: HTMLAnchorElement;
  saveLink: HTMLAnchorElement;
  prevButton: HTMLButtonElement;
  nextButton: HTMLButtonElement;
}

/**
 * The element the reader was on before the lightbox took focus.
 *
 * ⚠️ `focus` IS OPTIONAL, AND THAT IS THE JS'S OWN DETECT (`lastFocused &&
 * lastFocused.focus`). `document.activeElement` is an `Element`; `focus()`
 * arrives with `HTMLElement` and `SVGElement`, so an SVG node in an older
 * browser — or `document.documentElement` on a document with nothing focused —
 * is the case the guard answers. Asserting `HTMLElement` would be a claim this
 * file is not entitled to make.
 */
interface MaybeFocusable {
  focus?(): void;
}

/**
 * `/attachments/{id}/markdown`'s body, as much of it as this file reads.
 */
interface RenderedMarkdown {
  html: string;
}

/** The same route's reply to `?prose=1`: the source and who its mentions are. */
function isProseReply(payload: unknown): payload is { markdown: string; prose: ProseWire } {
  const body = payload as { markdown?: unknown; prose?: unknown } | null;

  return typeof body === 'object' && body !== null
    && typeof body.markdown === 'string' && typeof body.prose === 'object' && body.prose !== null;
}

/**
 * ⚠️ THE ONLY NARROWING OF A `fetch` BODY IN THIS FILE, and it is the JS's own
 * test written as a predicate: `!payload || typeof payload.html !== 'string'`.
 * The cast reaches one property of an object this function has just proved is
 * an object; everything else about the body is left unread and unclaimed.
 */
function isRenderedMarkdown(payload: unknown): payload is RenderedMarkdown {
  return typeof payload === 'object'
    && payload !== null
    && typeof (payload as { html?: unknown }).html === 'string';
}

let ui: Lightbox | null = null;
let items: PreviewFile[] = [];
let at = 0;
let lastFocused: MaybeFocusable | null = null;
let drawnAt = 0;

/**
 * A byte source to draw and link to INSTEAD of `previewUrl(file.id)` /
 * `downloadUrl(file.id)` — null on every web caller, which is what keeps
 * this file's own behaviour exactly as it was for them.
 *
 * ⚠️ FOR THE DESKTOP'S THIN HOST ONLY, added so that host can reuse this
 * lightbox unmodified rather than rebuild it (AGENTS.md's own rule). The
 * desktop has no session-cookie route to fetch bytes from at all — see
 * `platform/attachments.ts`'s own docblock on why `/attachments/{id}` is a
 * web-only address — so its host fetches the bytes itself with its bearer
 * token and hands `show()` the resulting `blob:` URL instead. Set by
 * `show()`, cleared by `hide()`; never read outside `draw()` and its `draw*()` helpers.
 */
let srcOverride: string | null = null;

/**
 * Replaces the Download link's own act when {@link srcOverride} is set —
 * the desktop's thin host only, paired with it and cleared the same way.
 *
 * ⚠️ A `blob:` HREF IS NOT A DOWNLOAD IN A TAURI MAIN WINDOW. This app has no
 * tab to open one in: a plain click on an `<a href="blob:...">` with no
 * `download` attribute navigates the WHOLE WINDOW to it, same as any other
 * in-app link — see `saveLink`'s click listener in {@link build}, the one
 * place this is read. "Open in tab" is hidden outright rather than given the
 * same treatment: a blob URL a caller may already have revoked by the time
 * a reader acts on it is not an address worth opening a tab to.
 */
let downloadOverride: (() => void) | null = null;

/**
 * Renders a Markdown file's own text to HTML when {@link srcOverride} is set —
 * the desktop's thin host only, which has no `/attachments/{id}/markdown` to
 * ask. It hands `@piju/core/prose/html`'s `toHtml()`, the client's one
 * renderer, which escapes every text node itself;
 * nothing else may be passed here, since its output goes into `innerHTML`.
 */
let markdownOverride: ((source: string) => string) | null = null;

/**
 * The text behind {@link srcOverride}, refused over `capBytes` — the size cap
 * `drawText()` reads off `size_bytes` on the web, applied to the bytes
 * themselves because the desktop's host is handed no size.
 */
function overrideText(source: string, capBytes: number): Promise<string> {
  return fetch(source).then((response): Promise<Blob> => {
    if (!response.ok) {
      throw new Error('http ' + response.status);
    }

    return response.blob();
  }).then((blob: Blob) => {
    if (blob.size > capBytes) {
      throw new Error('too large'); // drawn as `text_failed`: its link is the desktop's Download, not a new tab
    }

    return blob.text();
  });
}

/**
 * Build the lightbox once, on first use.
 */
function build(): Lightbox {
  if (ui !== null) {
    return ui;
  }

  const box = document.createElement('div');
  box.className = 'tasks-lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  // Focusable so Escape reaches it the moment it opens, without the
  // reader having to click something inside first.
  box.setAttribute('tabindex', '-1');
  box.hidden = true;

  const bar = document.createElement('div');
  bar.className = 'tasks-lightbox-bar';

  const caption = document.createElement('span');
  caption.className = 'tasks-lightbox-name';
  bar.appendChild(caption);

  const openLink = document.createElement('a');
  openLink.className = 'tasks-lightbox-action';
  openLink.target = '_blank';
  openLink.rel = 'noopener';
  openLink.textContent = t('open_in_tab');
  bar.appendChild(openLink);

  const saveLink = document.createElement('a');
  saveLink.className = 'tasks-lightbox-action';
  saveLink.textContent = t('download');
  // ⚠️ ONE LISTENER, BUILT ONCE, GATED AT CLICK TIME — never rebound on every
  // `draw()`, which would leak a listener per open. Every web caller leaves
  // `downloadOverride` null and this is a no-op: the anchor's own `href`
  // (set in `draw()`) still handles the click exactly as it always has.
  saveLink.addEventListener('click', event => {
    if (downloadOverride) {
      event.preventDefault();
      downloadOverride();
    }
  });
  bar.appendChild(saveLink);

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'tasks-lightbox-close';
  close.setAttribute('aria-label', t('close'));
  close.innerHTML = '<i class="fas fa-xmark"></i>';
  close.addEventListener('click', hide);
  bar.appendChild(close);

  box.appendChild(bar);

  const prevButton = document.createElement('button');
  prevButton.type = 'button';
  prevButton.className = 'tasks-lightbox-step is-prev';
  prevButton.setAttribute('aria-label', t('previous'));
  prevButton.innerHTML = '<i class="fas fa-chevron-left"></i>';
  prevButton.addEventListener('click', (event) => {
    event.stopPropagation();
    step(-1);
  });
  box.appendChild(prevButton);

  const stage = document.createElement('div');
  stage.className = 'tasks-lightbox-stage';
  box.appendChild(stage);

  const nextButton = document.createElement('button');
  nextButton.type = 'button';
  nextButton.className = 'tasks-lightbox-step is-next';
  nextButton.setAttribute('aria-label', t('next'));
  nextButton.innerHTML = '<i class="fas fa-chevron-right"></i>';
  nextButton.addEventListener('click', (event) => {
    event.stopPropagation();
    step(1);
  });
  box.appendChild(nextButton);

  // Clicking the backdrop closes; clicking the picture itself does not,
  // or every attempt to look closely would shut the thing.
  box.addEventListener('click', (event) => {
    if (event.target === box || event.target === stage) {
      hide();
    }
  });

  document.body.appendChild(box);

  ui = { box, stage, caption, openLink, saveLink, prevButton, nextButton };

  return ui;
}

/**
 * A line under the stage offering the file as a tab of its own.
 *
 * Not decoration. Some mobile browsers — iOS Safari among them — render
 * nothing in a PDF iframe, a codec the browser lacks leaves an empty player,
 * and a text file over the cap is never drawn at all. In every one of those
 * the stage looks broken, and this link is the way through.
 *
 * ⚠️ `href` IS AN ARGUMENT, and the failure paths pass the DOWNLOAD url.
 * The "not showing?" cases are a viewer that would not draw a response the
 * server sent happily, so the preview url is the right onward link. A
 * FAILED fetch is not: pointing "open it in a new tab" at the url that just
 * returned an error hands the reader a dead end dressed as a remedy.
 *
 * ⚠️ THE STAGE IS AN ARGUMENT TOO, where the JS read the module-scope
 * variable. Same node — it is built once and never replaced — and passing it
 * is what keeps this function free of a `ui === null` branch that could not
 * fire, since every caller already holds the stage it drew into.
 *
 * @param href Defaults to the preview url.
 */
function addFallback(stage: HTMLElement, file: PreviewFile, label: string, href?: string): void {
  const fallback = document.createElement('p');
  fallback.className = 'tasks-lightbox-fallback';

  const link = document.createElement('a');
  link.href = href || previewUrl(file.id);
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = label;
  // The desktop has no tab to open: its fallback is its own Download — {@link downloadOverride}.
  const act = downloadOverride;
  if (act) {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      act();
    });
  }
  fallback.appendChild(link);
  stage.appendChild(fallback);
}

/**
 * Draw the file at the current index.
 */
function draw(): void {
  const view = ui;
  const file = items[at];

  if (!view || !file) {
    return;
  }

  // ⚠️ BUMPED ON EVERY DRAW, and the text branch checks it when its fetch
  // lands. Without it, closing the lightbox — or stepping off — while a
  // slow text file is still in flight would paint that file into a stage
  // showing something else, or into a stage nobody is looking at.
  drawnAt += 1;

  view.stage.textContent = '';
  view.caption.textContent = file.original_name || '';
  // "Open in tab" is hidden, not linked to the override — {@link downloadOverride}'s own docblock on why.
  view.openLink.hidden = downloadOverride !== null;
  view.openLink.href = srcOverride ?? previewUrl(file.id);
  // A real `href` even with an override: keyboard/AT reach an anchor that
  // still resolves to something, and `saveLink`'s own listener prevents the
  // default before the browser ever follows it.
  view.saveLink.href = srcOverride ?? downloadUrl(file.id);

  const many = items.length > 1;
  view.prevButton.hidden = !many;
  view.nextButton.hidden = !many;

  // ⚠️ A DOCUMENT AND A SPREADSHEET ARE PDFs BY THE TIME THEY GET HERE.
  // The preview route converts them and serves the result, so the frame
  // that draws a PDF draws these too — there is no second viewer, and
  // nothing here needs to know what the file started as.
  if (file.preview_kind === 'pdf' || file.preview_kind === 'doc' || file.preview_kind === 'sheet') {
    drawPdf(view.stage, file);
    return;
  }

  if (file.preview_kind === 'text') {
    // ⚠️ MARKDOWN IS DRAWN AS THE DOCUMENT IT IS. Everything else in
    // the text family stays characters in a <pre> — a log, a CSV and a
    // config file mean their own line breaks — but a `.md` read as
    // characters is the one case where the file is asking to be
    // formatted and the reader is shown the asking instead.
    if (isMarkdown(file)) {
      drawMarkdown(view.stage, file);
      return;
    }

    drawText(view.stage, file, TEXT_MAX_BYTES);
    return;
  }

  // ⚠️ NO SIZE CAP, deliberately. `size_bytes` is how big the ARCHIVE is,
  // and what arrives here is a listing of its index — a 40 MB zip of
  // photos has a listing of a few kilobytes. Capping on the archive's
  // size would refuse to show a table of contents precisely when a reader
  // most wants one instead of a download. The server caps the number of
  // entries it will name, which is the bound that actually applies.
  if (file.preview_kind === 'archive') {
    drawText(view.stage, file, Infinity);
    return;
  }

  if (file.preview_kind === 'audio' || file.preview_kind === 'video') {
    drawMedia(view.stage, file);
    return;
  }

  const image = document.createElement('img');
  image.className = 'tasks-lightbox-image';
  image.src = srcOverride ?? previewUrl(file.id);
  image.alt = file.original_name || '';
  view.stage.appendChild(image);
}

/**
 * The browser's own PDF viewer, in a frame.
 */
function drawPdf(stage: HTMLElement, file: PreviewFile): void {
  const frame = document.createElement('iframe');
  frame.className = 'tasks-lightbox-pdf';
  frame.src = srcOverride ?? previewUrl(file.id);
  frame.title = file.original_name || '';
  stage.appendChild(frame);

  addFallback(stage, file, t('pdf_fallback'), srcOverride ?? undefined);
}

/**
 * A sound or a film, in the browser's own player.
 *
 * ⚠️ A SUBRESOURCE, not a frame. <video src> loads the bytes as media and
 * never as a document, so nothing here depends on the preview response's
 * CSP — and a container the browser cannot decode fires `error`, which is
 * how the fallback link below appears instead of a silent black rectangle.
 */
function drawMedia(stage: HTMLElement, file: PreviewFile): void {
  const isVideo = file.preview_kind === 'video';
  const player = document.createElement(isVideo ? 'video' : 'audio');
  player.className = isVideo ? 'tasks-lightbox-video' : 'tasks-lightbox-audio';
  player.controls = true;
  player.preload = 'metadata';
  player.src = srcOverride ?? previewUrl(file.id);

  player.addEventListener('error', () => {
    addFallback(stage, file, t('media_fallback'), srcOverride ?? undefined);
  });

  stage.appendChild(player);
}

/**
 * Is this file one the server will render for us?
 *
 * ⚠️ THE NAME, NOT THE `preview_kind`. The server files `.md` under `text`
 * with every other plain file and that is deliberate — the BYTES still go
 * out as `text/plain`, and nothing about how they are served changes here.
 * The two extensions are the same pair `AttachmentPreview::isMarkdown()`
 * holds; the route is the one that decides, and a name that lies only
 * costs one 404 and the `<pre>` this would have drawn anyway.
 */
export function isMarkdown(file: PreviewFile): boolean {
  const name = String(file.original_name || '').toLowerCase();

  return /\.(md|markdown)$/.test(name);
}

/**
 * A Markdown file, rendered.
 *
 * ⚠️ THE HTML IS `toHtml()`'S, AND THAT IS WHY THIS IS ALLOWED TO SET
 * `innerHTML` AT ALL. `/attachments/{id}/markdown?prose=1` sends the source
 * and the names; `toHtml()` (`@piju/core/prose/html`) builds the markup from
 * an allow-list — raw HTML is text, hrefs go through `serverHref` — the same
 * renderer every note on this product goes through. The FILE's own bytes
 * still never become a document on this origin: what is inserted is markup
 * this application generated.
 *
 * ⚠️ AND EVERY FAILURE FALLS BACK TO THE CHARACTERS. Too big, not found,
 * offline, a body that is not JSON: `drawText()` is the answer to all of
 * them, which is exactly what a reader got before this existed.
 */
function drawMarkdown(stage: HTMLElement, file: PreviewFile): void {
  const mine = drawnAt;

  const body = document.createElement('div');
  // ⚠️ AND `tasks-markdown` WITH IT — the product's own rendered-prose
  // class (`app-chrome.css:350`: "rendered prose — a note, a task
  // description"), so a heading, a list and a code block in an attached
  // file look like the same things written in the panel behind it. The
  // lightbox class is the CARD: width, scroll and the paper it sits on.
  body.className = 'tasks-lightbox-md tasks-markdown';
  body.textContent = t('loading');
  stage.appendChild(body);

  // The desktop renders the file's own text with its host's renderer; over
  // the cap, or with none, it falls to `drawText()` below like any failure.
  const render = markdownOverride;
  const request: Promise<unknown> = srcOverride === null
    // `?prose=1`: the reply carries `markdown` + `prose` and no `html`
    // (`AttachmentController::markdown()`) — this tab draws it itself.
    ? fetch(markdownUrl(file.id) + '?prose=1', {
      headers: { 'Accept': 'application/json' },
      credentials: 'same-origin'
    }).then((response): Promise<unknown> => {
      if (!response.ok) {
        throw new Error('http ' + response.status);
      }

      return response.json() as Promise<unknown>;
    }).then((payload: unknown) => isProseReply(payload)
      ? { html: toHtml(payload.markdown, contextFor(payload.prose)) }
      : payload)
    : render === null
      ? Promise.reject(new Error('no renderer'))
      : overrideText(srcOverride, TEXT_MAX_BYTES).then((text) => ({ html: render(text) }));

  request.then((payload: unknown) => {
    if (mine !== drawnAt) {
      return;
    }

    if (!isRenderedMarkdown(payload)) {
      throw new Error('no html');
    }

    body.innerHTML = payload.html;
  }).catch(() => {
    if (mine !== drawnAt) {
      return;
    }

    // The <pre> is the fallback, drawn into the stage this one just
    // emptied — not the download link, which is what a text file gets
    // only when its own fetch fails too.
    stage.textContent = '';
    drawText(stage, file, TEXT_MAX_BYTES);
  });
}

/**
 * The characters themselves, in a <pre>.
 *
 * ⚠️ FETCHED AND SET AS textContent, deliberately, rather than framed. The
 * bytes never become a document on this origin at all, so there is nothing
 * for a browser to parse and nothing a CSP has to hold back — and the text
 * lands in the page's own theme instead of the browser's grey default.
 *
 * @param capBytes Refuse to draw over this; Infinity to never refuse.
 */
function drawText(stage: HTMLElement, file: PreviewFile, capBytes: number): void {
  const size = Number(file.size_bytes);

  if (isFinite(size) && size > capBytes) {
    addFallback(stage, file, t('text_too_large'));
    return;
  }

  const mine = drawnAt;

  const pre = document.createElement('pre');
  pre.className = 'tasks-lightbox-text';
  pre.textContent = t('loading');
  stage.appendChild(pre);

  const source = srcOverride;
  const request: Promise<string> = source !== null
    ? overrideText(source, capBytes)
    : fetch(previewUrl(file.id), {
      headers: { 'Accept': 'text/plain' },
      credentials: 'same-origin'
    }).then((response): Promise<string> => {
      if (!response.ok) {
        throw new Error('http ' + response.status);
      }

      return response.text();
    });

  request.then((body: string) => {
    if (mine !== drawnAt) {
      return;
    }

    pre.textContent = body;
  }).catch(() => {
    if (mine !== drawnAt) {
      return;
    }

    stage.textContent = '';
    addFallback(
      stage,
      file,
      t('text_failed'),
      source ?? downloadUrl(file.id)
    );
  });
}

function step(by: number): void {
  at = stepIndex(at, by, items.length);
  draw();
}

export function hide(): void {
  const view = ui;

  if (!view || view.box.hidden) {
    return;
  }

  view.box.hidden = true;
  // Off with `hidden`, never left on the parked node — see this file's own
  // docblock on why the mark is toggled rather than stamped in `build()`.
  view.box.removeAttribute(OVERLAY_ATTR);
  drawnAt += 1;
  view.stage.textContent = '';
  document.body.classList.remove('tasks-lightbox-open');
  srcOverride = null;
  downloadOverride = null;
  markdownOverride = null;

  if (lastFocused && lastFocused.focus) {
    lastFocused.focus();
  }
}

/**
 * Open the lightbox on one file.
 *
 * @param files Every attachment on the task.
 * @param id The one that was clicked.
 * @param src A `blob:` URL to draw and link to instead of this origin's own
 *            `previewUrl(id)`/`downloadUrl(id)` — the desktop's thin host
 *            only; see {@link srcOverride}'s own docblock.
 * @param onDownload Replaces the Download link's own act — paired with
 *                    `src`; see {@link downloadOverride}'s own docblock.
 * @param renderMarkdown Draws a `.md` from `src`'s own text — paired with
 *                       `src`; see {@link markdownOverride}'s own docblock.
 */
export function show(files: ReadonlyArray<PreviewFile> | null | undefined, id: number | string, src?: string, onDownload?: () => void, renderMarkdown?: (source: string) => string): void {
  const clicked = (files || []).filter((file) => {
    return String(file.id) === String(id);
  })[0];

  if (!clicked || !clicked.preview_kind) {
    return;
  }

  srcOverride = src ?? null;
  downloadOverride = onDownload ?? null;
  markdownOverride = renderMarkdown ?? null;
  const view = build();

  // ⚠️ ONLY AN IMAGE JOINS ITS SIBLINGS. Everything else stands alone,
  // and the test is `=== 'image'` rather than `!== 'pdf'` for a reason:
  // `viewable()` keeps images ONLY, so a text or media file asked to join
  // that list would not be in it — the lightbox would open on somebody
  // else's picture, or on nothing at all.
  items = clicked.preview_kind === 'image' ? viewable(files) : [clicked];
  at = 0;

  for (let i = 0; i < items.length; i++) {
    if (String(items[i].id) === String(id)) {
      at = i;
    }
  }

  // ⚠️ A CAST, AND THE RUNTIME GUARANTEE IS `hide()`'s OWN DETECT. `lib.dom`
  // types `activeElement` as `Element`, which has no `focus` at all, so there
  // is no narrowing to do here — only `hide()` can ask, and it does.
  lastFocused = document.activeElement as MaybeFocusable | null;
  view.box.hidden = false;
  // On with `hidden` off — the six fences and `isOverlayExempt()` at once.
  // See this file's own docblock.
  view.box.setAttribute(OVERLAY_ATTR, '');
  // ⚠️ AND OFF WITH ANY `inert` A SWEEP GAVE IT WHILE IT WAS PARKED: a drawer
  // opened before this node wore the mark swept it with the rest of `<body>`,
  // and it opens ON TOP of that drawer. The sweep's own release lifting it
  // again later is a no-op.
  view.box.removeAttribute('inert');
  document.body.classList.add('tasks-lightbox-open');
  draw();
  view.box.focus();
}

/**
 * Open the lightbox on a file that is drawn as a ROW rather than as a tile.
 *
 * ⚠️ ONE FILE, ALONE, AND THAT IS RIGHT HERE. show() lets an IMAGE walk its
 * siblings with the arrow keys, which is what a task's gallery is for; five
 * rows off five boards are not a gallery, and stepping from one board's
 * screenshot to another's would be the lightbox inventing a relationship
 * the card does not draw.
 *
 * @returns Whether the lightbox took it. False is a row with
 *          nothing to show — see fileFromRow() — and is what lets a caller
 *          leave the press to the browser.
 */
export function showRow(row: AttributeReader | null | undefined): boolean {
  const file = fileFromRow(row);

  if (!file) {
    return false;
  }

  show([file], file.id);

  return true;
}

/**
 * As much of a click's target as the row listener needs.
 *
 * ⚠️ `closest` IS OPTIONAL, AND THE JS's OWN `event.target.closest ? … : null`
 * IS WHY. A click's `target` is an `EventTarget`, not an `Element`: `document`
 * and `window` raise clicks of their own and neither has `closest`. `lib.dom`
 * cannot say "an Element or something that is not one", so the shape is
 * written down here and the branch below is the proof.
 */
interface ClickTarget {
  closest?(selectors: string): Element | null;
}

/**
 * The document-level wiring: Escape and the arrows, and the row press.
 *
 * ⚠️ GUARDED ON `document.body`, WHICH IS THE IIFE'S OWN `if (!document.body)
 * return;`. That early return existed so a module evaluated against a stubbed
 * or half-parsed document bound nothing and left the pure helpers reachable;
 * in a module the helpers are `export`s and cannot be lost, so only the
 * binding needs the question. Nothing in this product loads this file from a
 * `<head>` — every loader is a React mount effect or `web/drawer.ts` — so this
 * is the same condition answering the same way.
 */
if (typeof document !== 'undefined' && document.body) {
  document.addEventListener('keydown', (event) => {
    if (!ui || ui.box.hidden) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      hide();
      return;
    }

    if (event.key === 'ArrowLeft' && items.length > 1) {
      step(-1);
    }

    if (event.key === 'ArrowRight' && items.length > 1) {
      step(1);
    }
  });

  // ⚠️ THE ROW'S OWN CLICK, AND THE ANCHOR IS STILL AN ANCHOR. The link
  // points at the preview route, so a middle-click, a Ctrl-click and a page
  // with no JavaScript all get the file — this only intercepts the plain
  // press, to show it in place rather than take the reader off the page they
  // were reading.
  //
  // ⚠️ MODIFIED PRESSES ARE LEFT ALONE for exactly that reason: somebody
  // holding Ctrl or Shift has asked the BROWSER for a tab or a window, and a
  // lightbox is not what they asked for.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }

    // ⚠️ A CAST, AND THE RUNTIME GUARANTEE IS THE DETECT ON THE NEXT LINE.
    // `EventTarget` has no `closest` at all, so this is the only way to ask
    // the question the JS asked; nothing is assumed about the target beyond
    // the answer.
    const target = event.target as ClickTarget | null;

    const link = target && target.closest ? target.closest('[data-file-preview]') : null;

    if (!link) {
      return;
    }

    const row = link.closest('[data-file-id]');

    if (row && showRow(row)) {
      event.preventDefault();
    }
  });
}

/**
 * `window.TasksFilePreview` — published HERE, at MODULE SCOPE, from ONE object
 * literal, the instant this file evaluates.
 *
 * ⚠️ THE GLOBAL SURVIVES THE PORT BECAUSE ONE VANILLA MODULE STILL READS IT.
 * `web/menu/row.ts:1703` offers the row menu's "preview" entry only when
 * `window.TasksFilePreview.showRow` is there and `:4807` is the press that
 * runs it. `task-drawer.js:2244` and `:5387` named `glyphFor` for an
 * attachment tile and `:13780` called `show()` with the task's whole list,
 * until round 5 (2026-09-18) deleted the file — the panel's `glyphFor` reader
 * is now `AttachmentList.tsx`'s own copy, not this global, and its `show()`
 * caller is `TaskSurface.tsx`'s `onOpenAttachment`, through the
 * `filePreview()` seam. `web/menu/row.ts` is not in this TypeScript program.
 *
 * ⚠️ AND EVERY ONE OF THOSE TWO REMAINING READS IS AT CALL TIME, UNDER ITS
 * OWN GUARD — which is why the loading order is allowed to stay as
 * undetermined as it was. `web/menu/row.ts` is loaded by the LAYOUT on every
 * document (`app-layouts-admin-2.js`) and this module by three React mount
 * effects and `web/drawer.ts`, so on a page where neither has run the menu
 * simply draws no "preview" row, and a press does nothing —
 * `AttachmentList.tsx`'s own glyph no longer depends on this global's load
 * order at all, so there is no "falls back to `fa-paperclip`" case left to
 * describe for the panel. Making the menu deterministic would mean the layout
 * fetching a lightbox for every page in the product. `web/drawer.ts` does
 * import this module, sixth of the twelve it now runs — `task-drawer.js` is
 * no longer one of them; round 5 (2026-09-18) deleted it (see that file's own
 * docblock) — so the drawer's ecosystem gets it in order rather than by luck.
 *
 * ⚠️ AND IT IS TWELVE MEMBERS, NOT THE IIFE'S TWO GROUPS. That file wrote
 * `previewUrl`…`TEXT_MAX_BYTES` BEFORE its `if (!document.body) return;` and
 * hung `show`/`hide`/`showRow` on the result after, which left a document with
 * no body holding two thirds of an object. One literal, one place to look for
 * what the global holds — `web/drag/engine.ts`'s own rule, and the reason its
 * `enable` stopped being assigned 1,400 lines from its object.
 *
 * ⚠️ `seams.ts`'s `FilePreview` INTERFACE NAMES TEN OF THESE TWELVE —
 * `markdownUrl` and `isMarkdown` are not on it, and that is that file's
 * business, not this one's. The roster test beside this file is what says the
 * twelve are all still here.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens — `web/drag/engine.ts` and
 * `web/chrome/flashStore.ts` publish under the same one.
 */
if (typeof window !== 'undefined') {
  (
    window as unknown as {
      TasksFilePreview: {
        previewUrl: typeof previewUrl;
        downloadUrl: typeof downloadUrl;
        markdownUrl: typeof markdownUrl;
        isMarkdown: typeof isMarkdown;
        viewable: typeof viewable;
        stepIndex: typeof stepIndex;
        glyphFor: typeof glyphFor;
        fileFromRow: typeof fileFromRow;
        TEXT_MAX_BYTES: number;
        show: typeof show;
        hide: typeof hide;
        showRow: typeof showRow;
      };
    }
  ).TasksFilePreview = {
    previewUrl: previewUrl,
    downloadUrl: downloadUrl,
    markdownUrl: markdownUrl,
    isMarkdown: isMarkdown,
    viewable: viewable,
    stepIndex: stepIndex,
    glyphFor: glyphFor,
    fileFromRow: fileFromRow,
    TEXT_MAX_BYTES: TEXT_MAX_BYTES,
    show: show,
    hide: hide,
    showRow: showRow
  };
}
