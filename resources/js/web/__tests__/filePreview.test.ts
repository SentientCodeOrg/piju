/**
 * The lightbox — `web/filePreview.ts`, and what `tests/js/tasks-file-preview.test.mjs`
 * asked before it.
 *
 * ⚠️ THAT FILE IS GONE, AND ITS THIRTEEN QUESTIONS ARE THE FIRST THIRTEEN HERE,
 * ASSERTION FOR ASSERTION. It loaded `resources/js/app/file-preview.js` with
 * `new Function(source)` against a hand-made window whose `document.body` was
 * `null`, so the IIFE bailed at its own guard and only the pure half could be
 * reached — the last of its tests had to read the SOURCE as text to ask whether
 * a modified press was left to the browser, because the listener that answers
 * lived past that guard. jsdom has a body, so those two questions are asked of
 * the running listener here instead of of a regular expression.
 *
 * ⚠️ AND THE HALF THE OLD HARNESS COULD NOT REACH IS THE POINT OF THE REST.
 * Building the panel, the six drawing branches, the stale-draw guard, the
 * arrows, Escape, the backdrop, the two fetches and both of their failure
 * paths were never covered by anything; they are covered below.
 */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import menuSource from '../menu/row.ts?raw';
import drawerLoaderSource from '../drawer.ts?raw';

import {
  addPanel,
  addRow,
  armChord,
  armShortcutSeams,
  chord as chordKey,
  click as clickRow,
  disarmFences,
  press as pressKey,
  rowInside,
} from '../chrome/__tests__/fences';
import { sweepInert } from '../chrome/overlayInert';

import {
  TEXT_MAX_BYTES,
  downloadUrl,
  fileFromRow,
  glyphFor,
  hide,
  isMarkdown,
  markdownUrl,
  previewUrl,
  show,
  showRow,
  stepIndex,
  viewable,
  type PreviewFile,
} from '../filePreview';

/**
 * ⚠️ EVERY STRING ON SCREEN COMES BACK IN GUILLEMETS, so a sentence this file
 * forgot to translate is visible rather than plausible. `web/t.ts` reads the
 * bare `PijuT` global at CALL time, which is the one semantic difference
 * between this module and the IIFE it replaces (that one froze the translator
 * into a local at evaluation) — and the test at the bottom is what proves the
 * call-time read, by taking `PijuT` away between two draws.
 */
const translator = (key: string): string => '«' + key + '»';

const globals = globalThis as unknown as { PijuT?: (key: string) => string };

globals.PijuT = translator;

const fetchMock = vi.fn();

vi.stubGlobal('fetch', fetchMock);

/** A body the module will read as JSON. */
function jsonResponse(payload: unknown, ok = true, status = 200): unknown {
  return { ok, status, json: (): Promise<unknown> => Promise.resolve(payload) };
}

/** A body the module will read as characters. */
function textResponse(body: string, ok = true, status = 200): unknown {
  return { ok, status, text: (): Promise<string> => Promise.resolve(body) };
}

/** Let a fetch chain — `.then().then().catch()` — run all the way out. */
async function settle(): Promise<void> {
  for (let tick = 0; tick < 8; tick += 1) {
    await Promise.resolve();
  }

  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function file(over: Partial<PreviewFile> = {}): PreviewFile {
  return { id: 1, original_name: 'Shot.png', preview_kind: 'image', size_bytes: 120, ...over };
}

function box(): HTMLElement {
  const found = document.querySelector('.tasks-lightbox');

  if (found === null) {
    throw new Error('the lightbox has not been built');
  }

  return found as HTMLElement;
}

function stage(): HTMLElement {
  return box().querySelector('.tasks-lightbox-stage') as HTMLElement;
}

/**
 * The panel is closed.
 *
 * ⚠️ NOT "THERE IS NO PANEL". `build()` runs once per document and the node it
 * appends to `<body>` is never removed — which is the arrangement the "built
 * once" test pins — so after any earlier test in this file has opened it, the
 * honest question is whether it is hidden, not whether it exists.
 */
function shut(): boolean {
  const found = document.querySelector('.tasks-lightbox') as HTMLElement | null;

  return found === null || found.hidden === true;
}

function press(node: Element, options: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...options });
  node.dispatchEvent(event);

  return event;
}

const fixtures: Element[] = [];

/** Markup on the page under the lightbox, cleaned up after each test. */
function fixture(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  fixtures.push(host);

  return host;
}

beforeEach(() => {
  globals.PijuT = translator;
  fetchMock.mockReset();
});

afterEach(() => {
  hide();

  for (const host of fixtures.splice(0)) {
    host.remove();
  }
});

/* ── the thirteen the .mjs asked ──────────────────────────────────────────── */

it('showing a file and saving it are different URLs', () => {
  // The whole point of the feature: /preview is the inline response the
  // allowlist gates, the bare URL is the download that cannot execute.
  expect(previewUrl(12)).toBe('/attachments/12/preview');
  expect(downloadUrl(12)).toBe('/attachments/12');
});

it('only images are steppable, so the arrows keep meaning one thing', () => {
  const files = [
    { id: 1, preview_kind: 'image' },
    { id: 2, preview_kind: 'pdf' },
    { id: 3, preview_kind: null },
    { id: 4, preview_kind: 'image' },
  ].map((one) => file(one));

  expect(viewable(files).map((found) => found.id)).toEqual([1, 4]);
});

it('only an image joins its siblings — everything else stands alone', () => {
  // What show() relies on: a text, audio or video file asked to join
  // viewable() would not be IN the list it was given, and the lightbox would
  // open on somebody else's picture. The filter has to keep images only.
  const files = [
    { id: 1, preview_kind: 'image' },
    { id: 2, preview_kind: 'text' },
    { id: 3, preview_kind: 'audio' },
    { id: 4, preview_kind: 'video' },
    { id: 5, preview_kind: 'doc' },
    { id: 6, preview_kind: 'sheet' },
  ].map((one) => file(one));

  expect(viewable(files).map((found) => found.id)).toEqual([1]);
});

it('every kind has its own glyph, and an unknown one still gets a file', () => {
  // The drawer draws the tile and the lightbox draws the fallback; they read
  // this same function so they cannot end up disagreeing.
  expect(glyphFor('pdf')).toBe('fa-file-pdf');
  expect(glyphFor('text')).toBe('fa-file-lines');
  expect(glyphFor('audio')).toBe('fa-file-audio');
  expect(glyphFor('video')).toBe('fa-file-video');
  expect(glyphFor('doc')).toBe('fa-file-word');
  expect(glyphFor('sheet')).toBe('fa-file-excel');
  expect(glyphFor('archive')).toBe('fa-file-zipper');
  expect(glyphFor(null)).toBe('fa-file');
  expect(glyphFor('something-new')).toBe('fa-file');
});

it('the text cap stays well under the upload limit', () => {
  // A whole text file lands in one <pre>. The upload limit is 25 MB, and
  // laying that out in a drawer locks the tab up — this cap is the reason a
  // big log gets a link instead.
  expect(TEXT_MAX_BYTES).toBeGreaterThan(0);
  expect(TEXT_MAX_BYTES).toBeLessThan(25 * 1024 * 1024);
});

it('a task with no attachments steps over nothing rather than throwing', () => {
  expect(viewable(undefined)).toEqual([]);
  expect(viewable([])).toEqual([]);
  // And a hole in the list is stepped over too — the `file &&` the JS had.
  expect(viewable([null, undefined])).toEqual([]);
});

it('a row the server refused a preview for is never viewable', () => {
  // preview_kind is the SERVER's answer. If this filtered on the filename
  // instead, the drawer could offer a tile the preview route would 404.
  expect(viewable([file({ id: 9, original_name: 'logo.svg', preview_kind: null })])).toEqual([]);
});

it('stepping wraps at both ends', () => {
  expect(stepIndex(0, -1, 3)).toBe(2);
  expect(stepIndex(2, 1, 3)).toBe(0);
  expect(stepIndex(0, 1, 3)).toBe(1);
  expect(stepIndex(1, -1, 3)).toBe(0);
});

it('stepping a single file stays put instead of dividing by zero', () => {
  expect(stepIndex(0, 1, 1)).toBe(0);
  expect(stepIndex(0, -1, 1)).toBe(0);
  expect(stepIndex(0, 1, 0)).toBe(0);
});

// ⚠️ HOME'S CARD HAS NO PAYLOAD. The drawer and the cabinet both hold an array
// of attachment objects; that card draws five rows off five different boards,
// so the four facts the lightbox reads ride on the row itself.
it('a row carries the four facts the lightbox reads', () => {
  const row = fixture(
    '<div data-file-id="31" data-file-kind="image" data-file-name="Contract.pdf" data-file-size="363813"></div>'
  ).firstElementChild as Element;

  expect(fileFromRow(row)).toEqual({
    id: '31',
    original_name: 'Contract.pdf',
    preview_kind: 'image',
    size_bytes: 363813,
  });
});

// ⚠️ NO KIND MEANS NOT PREVIEWABLE. The attribute is absent exactly where the
// server said null — a type this product cannot render, a document on an
// instance with no LibreOffice — and answering nothing is what lets the caller
// fall back rather than open an empty panel.
it('a row with nothing to show is refused rather than half-built', () => {
  const host = fixture('<div id="id-only" data-file-id="31"></div><div id="kind-only" data-file-kind="image"></div>');

  expect(fileFromRow(host.querySelector('#id-only'))).toBeNull();
  expect(fileFromRow(host.querySelector('#kind-only'))).toBeNull();
  expect(fileFromRow(null)).toBeNull();
  // ⚠️ AND SOMETHING THAT IS NOT A ROW AT ALL. `AttributeReader` types
  // `getAttribute` as OPTIONAL precisely so this branch stays reachable —
  // `window.TasksFilePreview.fileFromRow` is published to untyped callers.
  expect(fileFromRow({})).toBeNull();
});

// A row drawn without a size is still a row: the caption simply says nothing
// about how big it is, rather than NaN.
it('a missing size reads as nought, never as NaN', () => {
  const row = fixture('<div data-file-id="9" data-file-kind="text"></div>').firstElementChild as Element;
  const found = fileFromRow(row);

  expect(found?.size_bytes).toBe(0);
  expect(found?.original_name).toBe('');
});

// ⚠️ ONE FILE, ALONE. show() lets an IMAGE walk its siblings with the arrow
// keys, which is what a task's gallery is for — five rows off five boards are
// not a gallery, and stepping from one board's screenshot to another's would be
// the lightbox inventing a relationship the card does not draw.
it('a row opens on itself and on nothing else', () => {
  const row = fixture(
    '<div data-file-id="31" data-file-kind="image" data-file-name="Shot.png" data-file-size="120"></div>'
  ).firstElementChild as Element;

  expect(showRow(row)).toBe(true);
  expect(box().hidden).toBe(false);
  expect(box().querySelector('.tasks-lightbox-name')?.textContent).toBe('Shot.png');
  // One file, so neither arrow is offered.
  expect((box().querySelector('.tasks-lightbox-step.is-prev') as HTMLElement).hidden).toBe(true);
  expect((box().querySelector('.tasks-lightbox-step.is-next') as HTMLElement).hidden).toBe(true);
});

it('a row with nothing to show hands the press back', () => {
  const row = fixture('<div data-file-id="31"></div>').firstElementChild as Element;

  expect(showRow(row)).toBe(false);
});

/* ── the row press, asked of the listener rather than of the source ───────── */

// ⚠️ AND THE ANCHOR IS STILL AN ANCHOR: it points at the preview route, so a
// middle-click, a Ctrl-click and a page with no JavaScript all get the file.
it('a plain press on a file row opens the lightbox and keeps the anchor from navigating', () => {
  const host = fixture(
    '<div data-file-row data-file-id="31" data-file-kind="image" data-file-name="Shot.png" data-file-size="120">'
    + '<a href="/attachments/31/preview" data-file-preview><span id="inner">Shot.png</span></a>'
    + '</div>'
  );

  // Pressed on the SPAN inside the link, which is what a reader actually hits:
  // `closest()` is how the listener finds the anchor from there.
  const event = press(host.querySelector('#inner') as Element);

  expect(event.defaultPrevented).toBe(true);
  expect(box().hidden).toBe(false);
  expect(box().querySelector('.tasks-lightbox-name')?.textContent).toBe('Shot.png');
});

it('a modified press is left to the browser, every modifier of it', () => {
  const host = fixture(
    '<div data-file-row data-file-id="31" data-file-kind="image" data-file-name="Shot.png">'
    + '<a href="#file" data-file-preview>Shot.png</a>'
    + '</div>'
  );
  const link = host.querySelector('a') as Element;

  for (const modifier of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) {
    const event = press(link, { [modifier]: true });

    expect(event.defaultPrevented, modifier + ' opened the lightbox').toBe(false);
  }

  // And a middle/right press, which asked the browser for a tab or a menu.
  expect(press(link, { button: 1 }).defaultPrevented).toBe(false);
  expect(press(link, { button: 2 }).defaultPrevented).toBe(false);

  expect(shut()).toBe(true);
});

it('a press another handler already took is left alone', () => {
  const host = fixture(
    '<div data-file-row data-file-id="31" data-file-kind="image"><a href="#file" data-file-preview>Shot.png</a></div>'
  );
  const link = host.querySelector('a') as Element;

  link.addEventListener('click', (event) => event.preventDefault(), { once: true });

  press(link);

  expect(shut()).toBe(true);
});

it('a row the server gave no kind keeps its own href', () => {
  const host = fixture(
    '<div data-file-row data-file-id="31"><a href="#file" data-file-preview>Contract.key</a></div>'
  );

  expect(press(host.querySelector('a') as Element).defaultPrevented).toBe(false);
  expect(shut()).toBe(true);
});

/* ── the panel itself, which the .mjs could never build ───────────────────── */

/* ── the desktop's `src`/`onDownload` override (H4) ──────────────────────── */

it('a plain web show() draws the two routes exactly as before — the override is additive', () => {
  show([file({ id: 41, original_name: 'Plan.png' })], 41);

  const save = box().querySelectorAll('.tasks-lightbox-action')[1] as HTMLAnchorElement;
  const open = box().querySelector('.tasks-lightbox-action') as HTMLAnchorElement;

  expect(open.hidden).toBe(false);
  expect(press(save).defaultPrevented).toBe(false);
});

it('with onDownload, Download runs the callback instead of navigating — no `blob:` href follows in a window with no tab to open one in', () => {
  const onDownload = vi.fn();
  show([file({ id: 42, original_name: 'Plan.png' })], 42, 'blob:desktop-fake', onDownload);

  const save = box().querySelectorAll('.tasks-lightbox-action')[1] as HTMLAnchorElement;
  const event = press(save);

  expect(onDownload).toHaveBeenCalledTimes(1);
  expect(event.defaultPrevented).toBe(true);
});

it('with onDownload, "Open in tab" is hidden — a blob URL the caller may already have revoked is not an address worth a tab', () => {
  show([file({ id: 43, original_name: 'Plan.png' })], 43, 'blob:desktop-fake', vi.fn());

  const open = box().querySelector('.tasks-lightbox-action') as HTMLAnchorElement;

  expect(open.hidden).toBe(true);
});

it('the override does not leak into the next show() — hide() clears it, and a plain show() after one with onDownload downloads normally again', () => {
  show([file({ id: 44, original_name: 'Plan.png' })], 44, 'blob:desktop-fake', vi.fn());
  hide();
  show([file({ id: 45, original_name: 'Second.png' })], 45);

  const save = box().querySelectorAll('.tasks-lightbox-action')[1] as HTMLAnchorElement;
  const open = box().querySelector('.tasks-lightbox-action') as HTMLAnchorElement;

  expect(open.hidden).toBe(false);
  expect(press(save).defaultPrevented).toBe(false);
});

it('the bar names its three acts in the reader\'s own language, and the two urls are different', () => {
  show([file({ id: 4, original_name: 'Plan.png' })], 4);

  const open = box().querySelector('.tasks-lightbox-action') as HTMLAnchorElement;
  const save = box().querySelectorAll('.tasks-lightbox-action')[1] as HTMLAnchorElement;

  expect(open.textContent).toBe('«open_in_tab»');
  expect(save.textContent).toBe('«download»');
  expect(box().querySelector('.tasks-lightbox-close')?.getAttribute('aria-label')).toBe('«close»');
  expect(box().querySelector('.is-prev')?.getAttribute('aria-label')).toBe('«previous»');
  expect(box().querySelector('.is-next')?.getAttribute('aria-label')).toBe('«next»');

  expect(open.getAttribute('href')).toBe('/attachments/4/preview');
  expect(save.getAttribute('href')).toBe('/attachments/4');
  // The panel is a dialog that can take Escape the instant it opens.
  expect(box().getAttribute('role')).toBe('dialog');
  expect(box().getAttribute('aria-modal')).toBe('true');
  expect(box().getAttribute('tabindex')).toBe('-1');
  expect(document.body.classList.contains('tasks-lightbox-open')).toBe(true);
});

it('the panel is built once and lives on <body>, not inside whatever opened it', () => {
  show([file()], 1);
  const first = box();
  hide();
  show([file({ id: 2, original_name: 'Second.png' })], 2);

  expect(box()).toBe(first);
  expect(first.parentElement).toBe(document.body);
  expect(document.querySelectorAll('.tasks-lightbox')).toHaveLength(1);
});

it('a file the server refused opens nothing at all', () => {
  show([file({ preview_kind: null })], 1);

  expect(shut()).toBe(true);
});

it('an id that is not in the list opens nothing', () => {
  show([file({ id: 1 })], 99);

  expect(shut()).toBe(true);
});

it('opening on an image opens on THAT image, with its siblings behind the arrows', () => {
  const files = [file({ id: 1 }), file({ id: 2, original_name: 'Two.png' }), file({ id: 3, original_name: 'Three.png' })];

  show(files, 2);

  expect(box().querySelector('.tasks-lightbox-name')?.textContent).toBe('Two.png');
  expect((box().querySelector('.is-prev') as HTMLElement).hidden).toBe(false);
  expect((box().querySelector('.is-next') as HTMLElement).hidden).toBe(false);
});

it('the arrows and the arrow keys walk the same list, wrapping at both ends', () => {
  const files = [file({ id: 1, original_name: 'One.png' }), file({ id: 2, original_name: 'Two.png' })];

  show(files, 1);

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  expect(box().querySelector('.tasks-lightbox-name')?.textContent).toBe('Two.png');

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  expect(box().querySelector('.tasks-lightbox-name')?.textContent).toBe('One.png');

  (box().querySelector('.is-prev') as HTMLElement).click();
  expect(box().querySelector('.tasks-lightbox-name')?.textContent).toBe('Two.png');

  (box().querySelector('.is-next') as HTMLElement).click();
  expect(box().querySelector('.tasks-lightbox-name')?.textContent).toBe('One.png');
});

it('the arrows do nothing at all on a file standing alone', () => {
  show([file({ id: 7, original_name: 'Alone.png' })], 7);

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));

  expect(box().querySelector('.tasks-lightbox-name')?.textContent).toBe('Alone.png');
});

it('Escape closes it, empties the stage and gives focus back to where it came from', () => {
  const host = fixture('<button id="opener" type="button">Shot.png</button>');
  const opener = host.querySelector('#opener') as HTMLButtonElement;
  opener.focus();

  show([file()], 1);

  expect(document.activeElement).toBe(box());

  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  document.dispatchEvent(event);

  expect(event.defaultPrevented).toBe(true);
  expect(box().hidden).toBe(true);
  expect(stage().childElementCount).toBe(0);
  expect(document.body.classList.contains('tasks-lightbox-open')).toBe(false);
  expect(document.activeElement).toBe(opener);
});

it('Escape on a closed panel is not this module\'s key to take', () => {
  show([file()], 1);
  hide();

  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  document.dispatchEvent(event);

  expect(event.defaultPrevented).toBe(false);
});

it('the backdrop closes and the picture does not, or looking closely would shut it', () => {
  show([file()], 1);

  const image = stage().querySelector('img') as HTMLElement;
  press(image);
  expect(box().hidden).toBe(false);

  press(stage());
  expect(box().hidden).toBe(true);

  show([file()], 1);
  press(box());
  expect(box().hidden).toBe(true);
});

it('the close button closes', () => {
  show([file()], 1);
  (box().querySelector('.tasks-lightbox-close') as HTMLElement).click();

  expect(box().hidden).toBe(true);
});

/* ── the six drawing branches ─────────────────────────────────────────────── */

it('an image is drawn as an image, captioned by its own name', () => {
  show([file({ id: 8, original_name: 'Shot.png' })], 8);

  const image = stage().querySelector('img') as HTMLImageElement;

  expect(image.className).toBe('tasks-lightbox-image');
  expect(image.getAttribute('src')).toBe('/attachments/8/preview');
  expect(image.getAttribute('alt')).toBe('Shot.png');
});

// ⚠️ A DOCUMENT AND A SPREADSHEET ARE PDFs BY THE TIME THEY GET HERE. The
// preview route converts them and serves the result, so one frame draws all
// three — and this is the assertion that says there is no second viewer.
it.each(['pdf', 'doc', 'sheet'])('a %s is drawn in the browser\'s own PDF frame, with a way out under it', (kind) => {
  show([file({ id: 5, original_name: 'Deck.' + kind, preview_kind: kind })], 5);

  const frame = stage().querySelector('iframe') as HTMLIFrameElement;

  expect(frame.className).toBe('tasks-lightbox-pdf');
  expect(frame.getAttribute('src')).toBe('/attachments/5/preview');
  expect(frame.getAttribute('title')).toBe('Deck.' + kind);

  // ⚠️ THE FALLBACK POINTS AT THE PREVIEW ROUTE, NOT THE DOWNLOAD. Nothing has
  // failed — this is a viewer that would not draw a response the server sent
  // happily, so the preview url is the right onward link.
  const link = stage().querySelector('.tasks-lightbox-fallback a') as HTMLAnchorElement;

  expect(link.textContent).toBe('«pdf_fallback»');
  expect(link.getAttribute('href')).toBe('/attachments/5/preview');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener');
});

it.each([
  ['audio', 'tasks-lightbox-audio'],
  ['video', 'tasks-lightbox-video'],
])('a %s file gets the browser\'s own player, and a codec it lacks gets a way out', (kind, className) => {
  show([file({ id: 6, original_name: 'Take.' + kind, preview_kind: kind })], 6);

  const player = stage().querySelector(kind) as HTMLMediaElement;

  expect(player.className).toBe(className);
  expect(player.controls).toBe(true);
  expect(player.getAttribute('preload')).toBe('metadata');
  expect(player.getAttribute('src')).toBe('/attachments/6/preview');
  // Nothing yet: the link appears only when the player says it cannot.
  expect(stage().querySelector('.tasks-lightbox-fallback')).toBeNull();

  player.dispatchEvent(new Event('error'));

  const link = stage().querySelector('.tasks-lightbox-fallback a') as HTMLAnchorElement;
  expect(link.textContent).toBe('«media_fallback»');
  expect(link.getAttribute('href')).toBe('/attachments/6/preview');
});

it('a text file is fetched and set as characters, never framed', async () => {
  fetchMock.mockResolvedValue(textResponse('one\ntwo\n'));

  show([file({ id: 7, original_name: 'log.txt', preview_kind: 'text', size_bytes: 10 })], 7);

  const pre = stage().querySelector('pre') as HTMLElement;
  expect(pre.className).toBe('tasks-lightbox-text');
  expect(pre.textContent).toBe('«loading»');

  expect(fetchMock).toHaveBeenCalledWith('/attachments/7/preview', {
    headers: { Accept: 'text/plain' },
    credentials: 'same-origin',
  });

  await settle();

  expect(pre.textContent).toBe('one\ntwo\n');
  // ⚠️ AND NOTHING WAS FRAMED. The bytes never become a document on this
  // origin at all, which is the reason this branch exists.
  expect(stage().querySelector('iframe')).toBeNull();
});

it('a text file over the cap is offered as a tab instead of freezing the one it is in', () => {
  show([file({ id: 7, original_name: 'huge.log', preview_kind: 'text', size_bytes: TEXT_MAX_BYTES + 1 })], 7);

  const link = stage().querySelector('.tasks-lightbox-fallback a') as HTMLAnchorElement;

  expect(link.textContent).toBe('«text_too_large»');
  expect(link.getAttribute('href')).toBe('/attachments/7/preview');
  expect(stage().querySelector('pre')).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

// ⚠️ NO SIZE CAP ON AN ARCHIVE, deliberately: `size_bytes` is how big the ZIP
// is, and what arrives is a listing of its index.
it('an archive is listed however big the archive is', () => {
  fetchMock.mockResolvedValue(textResponse('one.png\ntwo.png\n'));

  show([file({ id: 3, original_name: 'photos.zip', preview_kind: 'archive', size_bytes: 40 * 1024 * 1024 })], 3);

  expect(stage().querySelector('pre')).not.toBeNull();
  expect(fetchMock).toHaveBeenCalledWith('/attachments/3/preview', expect.anything());
});

// ⚠️ A FAILED FETCH POINTS AT THE DOWNLOAD, NOT AT THE URL THAT JUST FAILED —
// which would hand the reader a dead end dressed as a remedy.
it('a text file whose fetch fails offers the download, and empties what it drew', async () => {
  fetchMock.mockResolvedValue(textResponse('', false, 404));

  show([file({ id: 7, original_name: 'log.txt', preview_kind: 'text', size_bytes: 10 })], 7);
  await settle();

  const link = stage().querySelector('.tasks-lightbox-fallback a') as HTMLAnchorElement;

  expect(link.textContent).toBe('«text_failed»');
  expect(link.getAttribute('href')).toBe('/attachments/7');
  expect(stage().querySelector('pre')).toBeNull();
});

it('a text file whose fetch never lands at all offers the same download', async () => {
  fetchMock.mockRejectedValue(new Error('offline'));

  show([file({ id: 7, original_name: 'log.txt', preview_kind: 'text', size_bytes: 10 })], 7);
  await settle();

  expect((stage().querySelector('.tasks-lightbox-fallback a') as HTMLAnchorElement).getAttribute('href'))
    .toBe('/attachments/7');
});

/* ── markdown, which is drawn as the document it is ───────────────────────── */

it('a name is what makes a text file Markdown, never its preview_kind', () => {
  expect(isMarkdown(file({ original_name: 'notes.md' }))).toBe(true);
  expect(isMarkdown(file({ original_name: 'NOTES.MARKDOWN' }))).toBe(true);
  expect(isMarkdown(file({ original_name: 'notes.txt' }))).toBe(false);
  expect(isMarkdown(file({ original_name: 'md' }))).toBe(false);
  expect(isMarkdown(file({ original_name: '' }))).toBe(false);
  expect(markdownUrl(12)).toBe('/attachments/12/markdown');
});

it('a .md file is asked for with ?prose=1 and drawn by toHtml from the source and the mention names', async () => {
  fetchMock.mockResolvedValue(jsonResponse({
    markdown: '# Title\n\nHi <@7> and <@8>\n',
    prose: { people: { '7': 'Mate' }, wiki: null, unknown: 'someone' },
  }));

  show([file({ id: 2, original_name: 'notes.md', preview_kind: 'text', size_bytes: 40 })], 2);

  const body = stage().querySelector('.tasks-lightbox-md') as HTMLElement;
  expect(body.className).toBe('tasks-lightbox-md tasks-markdown');
  expect(body.textContent).toBe('«loading»');

  expect(fetchMock).toHaveBeenCalledWith('/attachments/2/markdown?prose=1', {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
  });

  await settle();

  expect(body.querySelector('h1')?.textContent).toBe('Title');
  // A named co-worker is a chip; a stranger is the neutral word, never an id.
  expect(body.querySelector('[data-mention-id="7"]')?.textContent).toBe('@Mate');
  expect(body.querySelector('[data-mention-id="8"]')?.textContent).toBe('@someone');
});

it.each([
  ['a refusal', (): unknown => jsonResponse({}, false, 413)],
  ['a body that is not JSON', (): unknown => ({ ok: true, status: 200, json: (): Promise<unknown> => Promise.reject(new Error('not json')) })],
  ['a body with no html in it', (): unknown => jsonResponse({ error: 'nope' })],
  ['an html that is not a string', (): unknown => jsonResponse({ html: 12 })],
  ['a source with no prose beside it', (): unknown => jsonResponse({ markdown: '# T' })],
])('%s falls back to the characters, which is what a reader got before this existed', async (_label, response) => {
  fetchMock.mockResolvedValueOnce(response()).mockResolvedValueOnce(textResponse('# Title\n'));

  show([file({ id: 2, original_name: 'notes.md', preview_kind: 'text', size_bytes: 40 })], 2);
  await settle();

  const pre = stage().querySelector('pre') as HTMLElement;

  expect(pre).not.toBeNull();
  expect(pre.textContent).toBe('# Title\n');
  // And the rendered card it had drawn is gone rather than left half-filled.
  expect(stage().querySelector('.tasks-lightbox-md')).toBeNull();
  expect(fetchMock).toHaveBeenNthCalledWith(2, '/attachments/2/preview', expect.anything());
});

/* ── the desktop's override, which must leave the web's routes alone ───────── */

it('a src override draws audio from it, and a web show() after it plays the cookie route again', () => {
  show([file({ id: 6, original_name: 'memo.mp3', preview_kind: 'audio' })], 6, 'asset://localhost/memo.mp3', vi.fn());
  expect(stage().querySelector('audio')?.getAttribute('src')).toBe('asset://localhost/memo.mp3');
  hide();

  show([file({ id: 6, original_name: 'memo.mp3', preview_kind: 'audio' })], 6);
  expect(stage().querySelector('audio')?.getAttribute('src')).toBe('/attachments/6/preview');
});

it('a src override renders a .md through the given renderer, and a web show() after it asks the server again', async () => {
  const render = vi.fn((source: string) => '<h2>' + source.trim() + '</h2>');
  fetchMock.mockResolvedValueOnce({ ok: true, status: 200, blob: (): Promise<Blob> => Promise.resolve(new Blob(['Hi'])) });

  show([file({ id: 2, original_name: 'notes.md', preview_kind: 'text', size_bytes: 0 })], 2, 'blob:desk', vi.fn(), render);
  await settle();

  expect(fetchMock).toHaveBeenCalledWith('blob:desk');
  expect(stage().querySelector('.tasks-lightbox-md')?.innerHTML).toBe('<h2>Hi</h2>');
  hide();

  fetchMock.mockResolvedValueOnce(jsonResponse({ markdown: '# Server', prose: { people: {}, wiki: null, unknown: '?' } }));
  show([file({ id: 2, original_name: 'notes.md', preview_kind: 'text', size_bytes: 40 })], 2);
  await settle();

  expect(fetchMock).toHaveBeenLastCalledWith('/attachments/2/markdown?prose=1', expect.anything());
  expect(render).toHaveBeenCalledTimes(1);
  expect(stage().querySelector('.tasks-lightbox-md h1')?.textContent).toBe('Server');
});

it('a src override over the text cap offers the Download, never the characters', async () => {
  const onDownload = vi.fn();
  fetchMock.mockResolvedValueOnce({ ok: true, status: 200, blob: (): Promise<Blob> => Promise.resolve(new Blob(['x'.repeat(TEXT_MAX_BYTES + 1)])) });

  show([file({ id: 7, original_name: 'huge.log', preview_kind: 'text', size_bytes: 0 })], 7, 'blob:desk', onDownload);
  await settle();

  const link = stage().querySelector('.tasks-lightbox-fallback a') as HTMLAnchorElement;
  expect(link.textContent).toBe('«text_failed»');
  expect(stage().querySelector('pre')).toBeNull();
  expect(press(link).defaultPrevented).toBe(true);
  expect(onDownload).toHaveBeenCalledTimes(1);
});

/* ── the stale-draw guard, which nothing has ever covered ─────────────────── */

it('a slow text file that lands after the reader closed the panel paints nothing', async () => {
  fetchMock.mockResolvedValue(textResponse('one\ntwo\n'));

  show([file({ id: 7, original_name: 'log.txt', preview_kind: 'text', size_bytes: 10 })], 7);
  hide();

  await settle();

  expect(stage().childElementCount).toBe(0);
});

it('a slow text file that lands after the reader stepped off paints into nobody\'s stage', async () => {
  fetchMock.mockResolvedValue(textResponse('one\ntwo\n'));

  const files = [
    file({ id: 7, original_name: 'log.txt', preview_kind: 'text', size_bytes: 10 }),
    file({ id: 8, original_name: 'Shot.png' }),
  ];

  // Two files that are NOT both images: the list is what show() was handed, so
  // stepping is arranged by hand here — the point is the draw counter, not the
  // gallery rule the test above already pins.
  show(files, 7);
  show([files[1]], 8);

  await settle();

  expect(stage().querySelector('pre')).toBeNull();
  expect(stage().querySelector('img')).not.toBeNull();
});

/* ── the translator, read at call time ────────────────────────────────────── */

// ⚠️ THE ONE SEMANTIC DIFFERENCE FROM THE IIFE, STATED AS A TEST. That file
// froze `PijuT` into a local at evaluation; `web/t.ts` reads the global on
// every call, so a document whose locale entry lands after this module does
// gets its own words rather than a page of keys.
it('a string is translated when it is drawn, not when this file was loaded', async () => {
  fetchMock.mockResolvedValue(textResponse('body'));

  delete globals.PijuT;

  show([file({ id: 7, original_name: 'log.txt', preview_kind: 'text', size_bytes: 10 })], 7);

  // A miss — here, no translator at all — comes back AS THE KEY, which is a bug
  // report on screen. There is no English fallback and there must not be one.
  expect((stage().querySelector('pre') as HTMLElement).textContent).toBe('loading');

  globals.PijuT = translator;
  hide();

  show([file({ id: 7, original_name: 'log.txt', preview_kind: 'text', size_bytes: 10 })], 7);

  expect((stage().querySelector('pre') as HTMLElement).textContent).toBe('«loading»');

  await settle();
});

/* ── the global, which is the door two vanilla modules still come through ─── */

/**
 * The roster, stated. Twelve members: the nine the IIFE published before its
 * `!document.body` guard and the three it hung on afterwards.
 *
 * ⚠️ SPELT OUT RATHER THAN COUNTED. A count passes while two names swap; this
 * list is what a caller — `seams.ts`, or a vanilla module nothing typechecks —
 * is entitled to find.
 */
const ROSTER = [
  'previewUrl',
  'downloadUrl',
  'markdownUrl',
  'isMarkdown',
  'viewable',
  'stepIndex',
  'glyphFor',
  'fileFromRow',
  'TEXT_MAX_BYTES',
  'show',
  'hide',
  'showRow',
];

const published = (window as unknown as { TasksFilePreview: Record<string, unknown> }).TasksFilePreview;

it('importing the module publishes the whole global, once, from module scope', () => {
  expect(published).toBeTypeOf('object');
  expect(Object.keys(published).sort()).toEqual([...ROSTER].sort());
});

it('every name web/menu/row.ts takes off the global is published', () => {
  // The row menu offers "preview" only when `showRow` is there, and runs it
  // through the same name. Neither file is in this program, so nothing else
  // would notice the day a member was renamed or dropped.
  const names = [...menuSource.matchAll(/win\.TasksFilePreview\.([A-Za-z_$][\w$]*)/g)].map((found) => found[1]);

  expect(names.length, 'web/menu/row.ts no longer reads the global').toBeGreaterThan(0);

  for (const name of new Set(names)) {
    expect(
      Object.prototype.hasOwnProperty.call(published, name),
      `web/menu/row.ts reads ${name}, which this module does not publish`
    ).toBe(true);
  }
});

// ⚠️ "EVERY NAME task-drawer.js TAKES OFF THE GLOBAL IS PUBLISHED" RETIRED
// HERE, ROUND 5 (2026-09-18). It found exactly two — `glyphFor` (`:2246`) and
// `show` (`:13782`) — both past that file's own `if (!drawer) return`, and
// both already covered twice over: by the exhaustive `ROSTER` check above,
// which pins the whole published shape, and by the live-reader check beside
// it, which asks the same question of `web/menu/row.ts`'s `showRow`.

it('the live reader GUARDS on the global rather than assuming it, which is what makes the order survivable', () => {
  // `web/menu/row.ts` is loaded by the LAYOUT on every document and this module by
  // three React mount effects; on a page where none of them has run the menu
  // must draw no preview row rather than throw.
  //
  // ⚠️ THIS SAID "BOTH READERS" UNTIL ROUND 5. The second was
  // `resources/js/app/task-drawer.js`, whose own guard shape was matched here
  // as text; it is deleted, and `web/menu/row.ts` is the one reader left.
  expect(/win\.TasksFilePreview && win\.TasksFilePreview\.showRow/.test(menuSource)).toBe(true);
});

it('the drawer loader still fetches the lightbox, and now as a TypeScript module', () => {
  // ⚠️ `EveryViteEntryExistsTest`'s walk follows `import('…')` with a
  // single-quoted specifier, which is how this stays reachable; the extension
  // is gone with the `.js` file and the specifier resolves to `web/filePreview.ts`.
  expect(drawerLoaderSource).toContain("import('./filePreview')");
  expect(drawerLoaderSource).not.toContain('file-preview.js');
});

/* ── the overlay seam — round 5's adversarial review, finding 4 ───────────── */

/**
 * ⚠️ THE LIGHTBOX IS `position: fixed` OVER THE PAGE AND WORE NO MARK AT ALL.
 * `shortcuts.ts`'s `covered()` therefore answered FALSE with a picture filling
 * the window: `q` threw quick add over it, `s` opened the search box, and ↑/↓
 * drove the page's row cursor behind it — while the lightbox's own ArrowLeft/
 * ArrowRight stepped through the gallery, so the reader got both at once.
 *
 * ⚠️ AND THE MARK IS TOGGLED, WHICH IS THE PART THE FENCE TESTS ALONE WOULD
 * NOT CATCH. `build()` appends ONE node to `<body>` on first use and it stays
 * there for the life of the document, `hidden` between opens — so a mark
 * stamped in `build()` would fence `q`, `s`, the arrows and the Tab chords
 * OFF PERMANENTLY on every page that had ever previewed a file. The "closed"
 * test below is the one that says it does not, and it is the reason the other
 * five are not the whole proof.
 *
 * ⚠️ THE ACCEPTANCE CHECK IS THE MUTATION, and it has two halves: dropping
 * `setAttribute(OVERLAY_ATTR)` from `show()` turns the five open-state tests
 * red, and dropping `removeAttribute(OVERLAY_ATTR)` from `hide()` turns the
 * closed-state one red.
 */

const IMAGE: PreviewFile = { id: 3, original_name: 'shot.png', preview_kind: 'image', size_bytes: 2048 };

afterEach(() => {
  disarmFences();
});

it('the fences see the lightbox while it is open: q and s are swallowed', () => {
  const opened = armShortcutSeams();

  show([IMAGE], 3);

  pressKey('q');
  pressKey('s');

  expect(opened).toEqual([]);
});

it('a Tab-held chord is refused while the lightbox is over the panel', () => {
  const fired = armChord();

  addPanel();
  show([IMAGE], 3);

  chordKey();

  expect(fired).toEqual([]);
});

it('an arrow moves nothing on the page while the lightbox is open', () => {
  const row = addRow();

  show([IMAGE], 3);
  pressKey('ArrowDown');

  expect(row.classList.contains('is-cursor')).toBe(false);
});

it('a press inside the lightbox is not a press on the page', () => {
  const pageRow = addRow();

  show([IMAGE], 3);

  const box = document.querySelector('.tasks-lightbox') as HTMLElement;
  const inBox = rowInside(box);

  clickRow(inBox);

  expect(inBox.classList.contains('is-cursor')).toBe(false);
  expect(pageRow.classList.contains('is-cursor')).toBe(false);
});

it('a sweep that runs while the lightbox is open leaves it answerable', () => {
  show([IMAGE], 3);

  const box = document.querySelector('.tasks-lightbox') as HTMLElement;
  const marked = sweepInert(null);

  try {
    expect(box.hasAttribute('inert')).toBe(false);
    expect(marked).not.toContain(box);
  } finally {
    marked.forEach((node) => node.removeAttribute('inert'));
  }
});

/**
 * ⚠️ THE ONE THAT PROVES THE TOGGLE, AND THE FAILURE IT STANDS IN FRONT OF IS
 * THE WHOLE PRODUCT GOING QUIET. The parked node outlives every open; a mark
 * left on it is `document.querySelector(DIALOG_OVER_PAGE)` answering on every
 * page the reader visits afterwards, with nothing drawn and nothing to say
 * why `q` has stopped working.
 */
it('and the fences stop seeing it the moment it is closed, though the node stays on the body', () => {
  const opened = armShortcutSeams();
  const row = addRow();

  show([IMAGE], 3);
  pressKey('q');
  expect(opened).toEqual([]);

  hide();

  // The node is still there — `build()` never removes it.
  expect(document.querySelector('.tasks-lightbox')).not.toBeNull();

  pressKey('q');
  pressKey('s');
  pressKey('ArrowDown');

  expect(opened).toEqual(['q', 's']);
  expect(row.classList.contains('is-cursor')).toBe(true);
});
