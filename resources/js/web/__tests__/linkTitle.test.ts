/**
 * Deciding whether a paste is an address, and asking the server what it is
 * called.
 *
 * ⚠️ NOTHING HERE IS A SECURITY CHECK, and the module says so out loud. Which
 * addresses may actually be FETCHED is OutboundUrlGuard's answer, pinned in
 * tests/Unit/Tasks/OutboundUrlGuardTest.php. What is pinned here is the shape
 * question — is this one address and nothing else — and the promise that a
 * failure never costs the reader their paste.
 *
 * ⚠️ PORTED FROM `tests/js/tasks-link-title.test.mjs`, ASSERTION FOR ASSERTION,
 * and that file is gone. All thirty-four questions are here, in the same order
 * and under the same names. The MECHANISM had to change in two places, because
 * the old harness existed only to make up for Node having no browser:
 *
 *   - **A fresh module per `load(fetchStub)` is gone.** That file rebuilt
 *     `link-title.js` with `new Function("window", "fetch", "document", source)`
 *     for every test that wanted a different server, which handed each one its
 *     own empty `known`/`asking`. An ES module evaluates once per document, so
 *     the cache is cleared between tests with the module's own `forget()` —
 *     which is what it was written for — and `fetch` is stubbed per test.
 *   - **The hand-made DOM is gone.** `element()`, `boxWith()`, `fakeDom()` and
 *     `rowWith()` were about 100 lines of stand-in with a selector engine that
 *     understood two shapes. jsdom is the document here, so the rows, the boxes
 *     and the glyph are real nodes and `querySelectorAll` is the real one.
 *
 * ⚠️ AND TWO THE OLD HARNESS COULD NOT ASK, both about the lift itself: that
 * importing the module publishes the whole global from module scope, and that
 * every member the one vanilla reader left takes off that global is on it.
 */

import { beforeEach, expect, it, vi } from 'vitest';

import richEditorSource from '../rich/editor.ts?raw';

import {
  drawable,
  forget,
  handlePaste,
  hostOf,
  markdownLink,
  paintSource,
  pendingGlyph,
  resolve,
  soleUrl,
  watchInput,
  type Found,
  type PasteHooks,
  type SwappedHook
} from '../linkTitle';

import '../linkTitle';

// ---------------------------------------------------------------------------
// The harness.

/**
 * Point the module at a server, and give it an empty memory to do it with.
 *
 * ⚠️ `forget()` IS WHAT `load()` USED TO BE. The old file was rebuilt per test
 * so that "asked once" and "asked twice" could not leak into each other; here
 * one module instance is shared and its own cache-clearing door does the same
 * job. Without it the second test to ask about `https://example.org/r` would
 * find yesterday's answer and count zero requests.
 */
function serverAnswers(stub: (url: string, options: RequestInit) => Promise<unknown>): void {
  forget();
  vi.stubGlobal('fetch', stub);
}

beforeEach(() => {
  forget();
  vi.unstubAllGlobals();
  vi.stubGlobal('fetch', () => Promise.reject(new Error('no network in this test')));
  document.body.innerHTML = '';
});

/** A tick, which is all any of these promises need. */
function settle(): Promise<void> {
  return new Promise((done) => setTimeout(done, 0));
}

/** A box that behaves enough like an input for handlePaste, because it is one. */
function boxWith(value: string, selectionStart?: number): HTMLInputElement {
  const box = document.createElement('input');

  box.type = 'text';
  box.value = value;
  // ⚠️ A REAL INPUT CLAMPS THIS TO `value.length`, where the old hand-made box
  // stored whatever it was handed. The test that hands it 400 is asking what
  // happens when the caret is no longer where the paste landed, and a clamp to
  // the end of a box whose text starts at 0 asks exactly that.
  box.selectionStart = selectionStart === undefined ? value.length : selectionStart;

  return box;
}

/** A box sitting inside a parent, the way every real title box does. */
function boxInHost(value: string): { host: HTMLElement; box: HTMLInputElement } {
  const host = document.createElement('div');
  const box = boxWith(value);

  host.appendChild(box);
  document.body.appendChild(host);

  return { host, box };
}

/** The glyphs currently drawn in a host. */
function glyphsIn(host: HTMLElement): Element[] {
  return Array.from(host.querySelectorAll('[data-link-pending]'));
}

/**
 * The event shape handlePaste reads.
 *
 * ⚠️ NOT A REAL `ClipboardEvent`, BECAUSE jsdom IMPLEMENTS NEITHER IT NOR
 * `DataTransfer`. `handlePaste` reads exactly one thing off the event —
 * `clipboardData.getData('text/plain')` — so the stand-in carries that and the
 * cast says what the runtime guarantee is: in a browser this is the real event
 * the paste listener is handed.
 */
function pasteOf(text: string): ClipboardEvent {
  return { clipboardData: { getData: () => text } } as unknown as ClipboardEvent;
}

/** A server that always answers with the same page name. */
function answering(title: string): void {
  serverAnswers(() => Promise.resolve({
    json: () => Promise.resolve({ success: true, url: 'https://example.org/r', title, host: 'example.org' })
  }));
}

/** A row the way the list draws one, with or without a glyph already on it. */
function rowWith(taskId: number, existingHref?: string): HTMLElement {
  const row = document.createElement('div');

  row.setAttribute('data-task-id', String(taskId));

  const name = document.createElement('span');

  name.className = 'tasks-inline-title';
  row.appendChild(name);

  if (existingHref !== undefined) {
    const link = document.createElement('a');

    link.className = 'tasks-source-link';
    link.setAttribute('data-source-link', '');
    link.href = existingHref;
    row.appendChild(link);
  }

  document.body.appendChild(row);

  return row;
}

/** Paint through a SCOPE that contains the row, which is the drawer's shape. */
function paintInto(row: HTMLElement, taskId: number, url: string | null): HTMLElement {
  const scope = document.createElement('div');

  document.body.appendChild(scope);
  scope.appendChild(row);

  paintSource(scope, taskId, url, 'Open the source page');

  return row;
}

// ────────────────────────────────────────────────────── is this an address

it('one address and nothing else is an address', () => {
  expect(soleUrl('https://example.org/report')).toBe('https://example.org/report');
  expect(soleUrl('  https://example.org/x  ')).toBe('https://example.org/x');
  expect(soleUrl('http://example.org')).toBe('http://example.org');
});

it('a copy out of an address bar gets its scheme', () => {
  expect(soleUrl('www.example.org/x')).toBe('https://www.example.org/x');
});

/**
 * ⚠️ REWRITING A PASTE THAT WAS MOSTLY PROSE would be this feature deciding
 * what somebody meant to copy.
 */
it('anything else is left as text', () => {
  expect(soleUrl('see https://example.org/x')).toBe(null);
  expect(soleUrl('https://a.example https://b.example')).toBe(null);
  expect(soleUrl('Annual report')).toBe(null);
  expect(soleUrl('')).toBe(null);
  // ⚠️ THE ONLY CAST IN THE FILE THAT WIDENS A PARAMETER, AND IT IS THE POINT
  // OF THE QUESTION. `soleUrl` declares a string because every caller hands it
  // one; the `== null` guard inside it is a runtime defence written when this
  // module was loose JavaScript that anything could call, and this asserts the
  // defence still stands rather than asserting the declaration.
  expect(soleUrl(null as unknown as string)).toBe(null);
  expect(soleUrl('x'.repeat(3000))).toBe(null);
});

it('a scheme this application does not fetch is not an address', () => {
  expect(soleUrl('javascript:alert(1)')).toBe(null);
  expect(soleUrl('file:///etc/passwd')).toBe(null);
  expect(soleUrl('data:text/html,<title>x</title>')).toBe(null);
});

// ─────────────────────────────────────────────────────────── markdown links

/**
 * ⚠️ EACH SIDE BREAKS A LINK FROM THE OPPOSITE END, and the result is not a
 * broken link — it is half the address printed as prose.
 */
it('brackets leave the words and parentheses leave the address', () => {
  expect(markdownLink('Report [draft]', 'https://example.org/r')).toBe('[Report draft](https://example.org/r)');
  // ⚠️ `<…>` RATHER THAN PERCENT-ENCODING, and the reason is length: this
  // string is posted as `append_description`, which is bounded, and encoding
  // every parenthesis to three characters could push a paren-heavy address
  // past that bound and 422 a rename. TaskMarkdown renders the href intact
  // either way.
  expect(markdownLink('Foo', 'https://example.org/Foo_(bar)')).toBe('[Foo](<https://example.org/Foo_(bar)>)');
  // A `>` inside the address would close the wrapper early, and no escape for
  // it is agreed on, so that one case is encoded.
  expect(markdownLink('Foo', 'https://example.org/a>b')).toBe('[Foo](<https://example.org/a%3Eb>)');
  // An ordinary address is left exactly as it is.
  expect(markdownLink('Foo', 'https://example.org/plain')).toBe('[Foo](https://example.org/plain)');
});

it('a page with no name is linked by its address', () => {
  expect(markdownLink('   ', 'https://example.org/r')).toBe('[https://example.org/r](https://example.org/r)');
});

// ──────────────────────────────────────────────────────────────── the ask

it('an answer is asked for once and remembered', async () => {
  let asked = 0;

  serverAnswers((url, options) => {
    asked++;
    expect(url).toBe('/links/title');
    expect(JSON.parse(String(options.body))).toEqual({ url: 'https://example.org/r' });

    return Promise.resolve({
      json: () => Promise.resolve({
        success: true,
        url: 'https://example.org/r',
        title: 'The report',
        host: 'example.org'
      })
    });
  });

  expect((await resolve('https://example.org/r'))?.title).toBe('The report');
  expect((await resolve('https://example.org/r'))?.title).toBe('The report');
  expect(asked).toBe(1);
});

it('two pastes of the same address in the same moment ask once', async () => {
  let asked = 0;

  serverAnswers(() => {
    asked++;

    return Promise.resolve({
      json: () => Promise.resolve({ success: true, url: 'https://example.org/r', title: 'One', host: 'example.org' })
    });
  });

  const [first, second] = await Promise.all([
    resolve('https://example.org/r'),
    resolve('https://example.org/r')
  ]);

  expect(first?.title).toBe('One');
  expect(second?.title).toBe('One');
  expect(asked).toBe(1);
});

/**
 * ⚠️ IT NEVER REJECTS. A refusal, a timeout, the feature switched off, a page
 * whose session has gone — the caller's answer to all of them is the same, and
 * it is "leave the paste alone".
 */
it('every way of not getting an answer is null', async () => {
  serverAnswers(() => Promise.resolve({ json: () => Promise.resolve({ success: false, reason: 'private_address' }) }));
  expect(await resolve('https://example.org/r')).toBe(null);

  serverAnswers(() => Promise.reject(new Error('offline')));
  expect(await resolve('https://example.org/r')).toBe(null);

  serverAnswers(() => Promise.resolve({ json: () => Promise.reject(new Error('not json')) }));
  expect(await resolve('https://example.org/r')).toBe(null);

  serverAnswers(() => Promise.resolve({ json: () => Promise.resolve({ success: true, title: '' }) }));
  expect(await resolve('https://example.org/r')).toBe(null);
});

/**
 * ⚠️ A FAILURE IS NOT REMEMBERED, where an answer is. One dropped connection
 * must not turn a link into "no title" for the rest of the page's life.
 */
it('a failure is asked again and an answer is not', async () => {
  let asked = 0;

  serverAnswers(() => {
    asked++;

    return Promise.reject(new Error('offline'));
  });

  await resolve('https://example.org/r');
  await resolve('https://example.org/r');

  expect(asked).toBe(2);
});

// ─────────────────────────────────────────────────────── swapping in a box

it("the address is swapped for the page's name where it was pasted", async () => {
  answering('The report');

  const box = boxWith('https://example.org/r');
  let seen: { found: Found; caret: number } | null = null;

  handlePaste(box, pasteOf('https://example.org/r'), (found, caret) => { seen = { found, caret }; });
  await settle();

  expect(box.value).toBe('The report');
  expect(box.selectionStart).toBe('The report'.length);
  expect(seen!.found.title).toBe('The report');
  expect(seen!.caret).toBe('The report'.length);
});

/**
 * ⚠️ FOUND AGAIN BY SEARCHING, not by assuming the box holds nothing else.
 * Quick add is a whole sentence with a link in the middle of it.
 */
it('an address in the middle of a sentence is swapped in place', async () => {
  answering('The report');

  const box = boxWith('Read https://example.org/r before Friday');

  handlePaste(box, pasteOf('https://example.org/r'), () => {});
  await settle();

  expect(box.value).toBe('Read The report before Friday');
});

/**
 * ⚠️ THE ANSWER CAN ARRIVE AFTER THE READER HAS MOVED ON. Replacing text that
 * is no longer there would be this feature editing a sentence somebody else is
 * writing.
 */
it('nothing happens once the pasted text has gone', async () => {
  answering('The report');

  const box = boxWith('https://example.org/r');
  let called = false;

  handlePaste(box, pasteOf('https://example.org/r'), () => { called = true; });
  box.value = 'Something else entirely';
  await settle();

  expect(box.value).toBe('Something else entirely');
  expect(called).toBe(false);
});

it('a paste that is not an address asks nothing and changes nothing', async () => {
  let asked = 0;

  serverAnswers(() => { asked++; return Promise.reject(new Error('should not be asked')); });

  const box = boxWith('Annual report');
  let called = false;

  handlePaste(box, pasteOf('Annual report'), () => { called = true; });
  await settle();

  expect(asked).toBe(0);
  expect(called).toBe(false);
  expect(box.value).toBe('Annual report');
});

it('a refused address leaves the paste exactly as it was', async () => {
  serverAnswers(() => Promise.resolve({ json: () => Promise.resolve({ success: false, reason: 'private_address' }) }));

  const box = boxWith('https://example.org/r');
  let called = false;

  handlePaste(box, pasteOf('https://example.org/r'), () => { called = true; });
  await settle();

  expect(box.value).toBe('https://example.org/r');
  expect(called).toBe(false);
});

/**
 * ⚠️ THE COPY THAT WAS JUST PASTED, not the first one in the box. Searching
 * from the start renames an address the reader typed earlier and leaves the
 * one they actually pasted alone.
 */
it('the address that was pasted is the one swapped', async () => {
  answering('The report');

  // "Compare <url> with <url>" — the caret sits where the second one begins.
  const first = 'Compare https://example.org/r with ';
  const box = boxWith(first + 'https://example.org/r', first.length);

  handlePaste(box, pasteOf('https://example.org/r'), () => {});
  await settle();

  expect(box.value).toBe('Compare https://example.org/r with The report');
});

/**
 * The caret can move between the paste and the answer — a click, an arrow key,
 * an edit earlier in the sentence. A swap that is still wanted still happens.
 */
it('a caret that moved falls back to searching the whole box', async () => {
  answering('The report');

  const box = boxWith('https://example.org/r', 400);

  handlePaste(box, pasteOf('https://example.org/r'), () => {});
  await settle();

  expect(box.value).toBe('The report');
});

// ────────────────────────────────────────────────── painting the row's glyph

it('a row with no glyph grows one', () => {
  const row = rowWith(7);

  paintInto(row, 7, 'https://example.org/r');

  const link = row.querySelector<HTMLAnchorElement>('[data-source-link]');

  expect(link, 'the row did not grow a glyph').not.toBe(null);
  expect(link!.href).toBe('https://example.org/r');
  expect(link!.getAttribute('rel')).toBe('noopener noreferrer');
  expect(link!.getAttribute('aria-label')).toBe('Open the source page');
});

/**
 * ⚠️ THE SCOPE ITSELF COUNTS, and this is the case a browser caught. Every
 * caller but the drawer's hands the painter the ROW — which is the element
 * carrying `data-task-id` — and `querySelectorAll` searches descendants only,
 * so the row was skipped and the glyph never drawn.
 */
it('the scope may be the row itself', () => {
  const row = rowWith(7);

  paintSource(row, 7, 'https://example.org/r', 'Open the source page');

  expect(row.querySelectorAll('[data-source-link]').length).toBe(1);
});

it('a row that already has one is repointed rather than doubled', () => {
  const row = rowWith(7, 'https://example.org/old');

  paintInto(row, 7, 'https://example.org/new');

  expect(row.querySelectorAll('[data-source-link]').length).toBe(1);
  expect(row.querySelector<HTMLAnchorElement>('[data-source-link]')!.href).toBe('https://example.org/new');
});

/**
 * ⚠️ TAKING A LINK OFF A TASK HAS TO REACH THE ROW BEHIND THE DRAWER, or the
 * reader removes a source and the list goes on offering it.
 */
it('clearing the address takes the glyph away', () => {
  const row = rowWith(7, 'https://example.org/old');

  paintInto(row, 7, null);

  expect(row.querySelectorAll('[data-source-link]').length).toBe(0);
});

it('an address this application will not draw takes it away too', () => {
  const row = rowWith(7, 'https://example.org/old');

  paintInto(row, 7, 'javascript:alert(1)');

  expect(row.querySelectorAll('[data-source-link]').length).toBe(0);
});

it('the host is what a reader is shown, www dropped', () => {
  expect(hostOf('https://www.iana.org/help/x')).toBe('iana.org');
  expect(hostOf('https://en.wikipedia.org/wiki/Cat')).toBe('en.wikipedia.org');
  expect(hostOf('not a url')).toBe('not a url');
});

// ─────────────────────────────────────── remembering, and not remembering

/**
 * ⚠️ A REFUSAL IS NOT A FACT ABOUT THE ADDRESS. The server's reasons for one
 * include a name that would not resolve this second and a host that did not
 * answer, and remembering it here silenced that link for the whole life of the
 * page with no further request ever made. Reported as "works once, then never
 * again, everywhere".
 */
it('a refusal is asked again, an answer is not', async () => {
  let asked = 0;
  let succeed = false;

  serverAnswers(() => {
    asked++;

    return Promise.resolve({
      json: () => Promise.resolve(succeed
        ? { success: true, url: 'https://example.org/r', title: 'The report', host: 'example.org' }
        : { success: false, reason: 'unresolved' })
    });
  });

  expect(await resolve('https://example.org/r')).toBe(null);
  expect(await resolve('https://example.org/r')).toBe(null);
  expect(asked, 'the refusal was remembered and never retried').toBe(2);

  succeed = true;
  expect((await resolve('https://example.org/r'))?.title).toBe('The report');
  expect(asked).toBe(3);

  // And now that there IS an answer, it is kept.
  await resolve('https://example.org/r');
  expect(asked).toBe(3);
});

// ───────────────────────────────────────────── the address, kept immediately

/**
 * ⚠️ `pending` FIRES BEFORE ANYTHING IS ASKED, because Enter is one keystroke
 * away and the answer is a second or two out. Every caller records the address
 * there, so a task filed early keeps its link and merely misses the nicer name.
 */
it('the address is handed over before the request is made', async () => {
  let resolveIt: (answer: unknown) => void = () => {};

  serverAnswers(() => new Promise((r) => { resolveIt = r; }));

  const box = boxWith('https://example.org/r');
  const seen: Array<[string, string | null]> = [];

  handlePaste(box, pasteOf('https://example.org/r'), {
    pending: (url) => seen.push(['pending', url]),
    swapped: (found) => seen.push(['swapped', found.title]),
    settled: (found) => seen.push(['settled', found ? found.title : null])
  });

  expect(seen, 'pending did not fire synchronously').toEqual([['pending', 'https://example.org/r']]);

  resolveIt({
    json: () => Promise.resolve({ success: true, url: 'https://example.org/r', title: 'The report', host: 'example.org' })
  });
  await settle();

  expect(seen.slice(1)).toEqual([['swapped', 'The report'], ['settled', 'The report']]);
});

/**
 * ⚠️ `settled` RUNS EITHER WAY. It is what stops the glyph flashing, and
 * "finished" includes "finished with nothing" — otherwise a refused paste
 * pulses for ever.
 */
it('settled fires even when nothing came back', async () => {
  serverAnswers(() => Promise.resolve({ json: () => Promise.resolve({ success: false, reason: 'no_title' }) }));

  const box = boxWith('https://example.org/r');
  const seen: string[] = [];

  handlePaste(box, pasteOf('https://example.org/r'), {
    pending: () => seen.push('pending'),
    swapped: () => seen.push('swapped'),
    settled: (found) => seen.push('settled:' + String(found))
  });

  await settle();

  expect(seen).toEqual(['pending', 'settled:null']);
  expect(box.value, 'the paste was not left alone').toBe('https://example.org/r');
});

it('a bare function is still read as the swapped hook', async () => {
  answering('The report');

  const box = boxWith('https://example.org/r');
  let got: string | null = null;

  handlePaste(box, pasteOf('https://example.org/r'), (found) => { got = found.title; });
  await settle();

  expect(got).toBe('The report');
});

// ────────────────────────────────────── still in the box, or typed over

/**
 * ⚠️ `held` IS A DIFFERENT QUESTION FROM `found`. A caller that saves on a
 * refusal — the list's inline rename — has to keep the address of a paste
 * still sitting in the box and must NOT keep one the reader typed over, and
 * told only about the answer it could not tell those apart. It filed the link
 * somebody had just deleted, glyph and all.
 */
it('settled says whether the address was still in the box', async () => {
  answering('The report');

  const box = boxWith('https://example.org/r');
  let held: boolean | null = null;

  handlePaste(box, pasteOf('https://example.org/r'), {
    settled: (found, still) => { held = still; }
  });
  await settle();

  expect(held).toBe(true);
});

it('an address typed over before the answer is not held', async () => {
  answering('The report');

  const box = boxWith('https://example.org/r');
  const seen: string[] = [];

  handlePaste(box, pasteOf('https://example.org/r'), {
    swapped: () => seen.push('swapped'),
    settled: (found, still) => seen.push('settled:' + String(still))
  });

  // The reader selects the address and types a name of their own over it.
  box.value = 'Buy milk';
  await settle();

  expect(seen, 'the swap fired, or held was wrong').toEqual(['settled:false']);
  expect(box.value).toBe('Buy milk');
});

/** A refusal that left the address alone is still held — that is the whole point. */
it('a refused lookup still reports the address as held', async () => {
  serverAnswers(() => Promise.resolve({ json: () => Promise.resolve({ success: false, reason: 'no_title' }) }));

  const box = boxWith('https://example.org/r');
  let seen: { found: Found | null; still: boolean } | null = null;

  handlePaste(box, pasteOf('https://example.org/r'), {
    settled: (found, still) => { seen = { found, still }; }
  });
  await settle();

  expect(seen).toEqual({ found: null, still: true });
});

// ─────────────────────────────────────────────────────── the pending glyph

/**
 * ⚠️ COUNTED, NOT A FLAG. A second address pasted over the first is the
 * ordinary way to correct a mis-paste, and while the two shared one glyph the
 * FIRST answer to land took it away — leaving the box still while the second
 * was still being looked up, which reads as finished.
 */
it('two lookups in one box keep the glyph until both settle', () => {
  const { host, box } = boxInHost('https://example.org/r');

  pendingGlyph(box, true);
  pendingGlyph(box, true);
  expect(glyphsIn(host).length, 'the second paste drew a glyph of its own').toBe(1);

  pendingGlyph(box, false);
  expect(glyphsIn(host).length, "the first answer took the second one's glyph").toBe(1);

  pendingGlyph(box, false);
  expect(glyphsIn(host).length).toBe(0);
});

/**
 * ⚠️ THE GLYPH IS THE INPUT'S SIBLING, so a composer closing mid-lookup takes
 * the input out of the page and leaves the glyph behind. Cleanup that read
 * `input.parentNode` then found null and did nothing: measured on the board,
 * Escape during a lookup left a link icon pulsing in the column until reload.
 */
it('the glyph is removed even after its box has left the page', () => {
  const { host, box } = boxInHost('https://example.org/r');

  pendingGlyph(box, true);
  expect(glyphsIn(host).length).toBe(1);

  // The composer closes: only the input is taken out.
  host.removeChild(box);

  pendingGlyph(box, false);
  expect(glyphsIn(host).length, 'the glyph was orphaned in the column').toBe(0);
});

it('turning the glyph off on a box that never asked does nothing', () => {
  const { host, box } = boxInHost('x');

  pendingGlyph(box, false);
  expect(glyphsIn(host).length).toBe(0);
});

/**
 * ⚠️ THE CONTAINER IS TOLD, because the glyph is positioned by whatever holds
 * the box and a container that has to make room for it — the composers' wrapper
 * pads its input over — cannot ask "is there a glyph in me" in CSS without
 * `:has()`. Padding it permanently would move the placeholder of every composer
 * on the board for an icon that is almost never there.
 */
it('the box\'s container is marked while a lookup is running', () => {
  const { host, box } = boxInHost('https://example.org/r');

  pendingGlyph(box, true);
  expect(host.classList.contains('is-link-pending'), 'nothing told the container to make room').toBe(true);

  pendingGlyph(box, false);
  expect(host.classList.contains('is-link-pending'), 'the room stayed made after the answer').toBe(false);
});

// ---------------------------------------------------------------------------
// The door the vanilla modules come through.

/**
 * `window.TasksLinkTitle`, and the only thing that checks the handover.
 *
 * ⚠️ WRITTEN FOR THE PORT, AND IT IS THE WHOLE REASON THE GLOBAL SURVIVED IT.
 * `web/rich/editor.ts` reads this object and NOTHING TYPECHECKS THE HANDOVER.
 * That file IS in the program (it matches `resources/js/**\/*.ts` and is not
 * excluded), but it declares its OWN `declare global` for `TasksLinkTitle`
 * (`editor.ts:223-226`, two members, `soleUrl`/`resolve`) rather than
 * importing one — a second, disconnected copy of the shape that nothing checks
 * against the interface below or against what `web/linkTitle.ts` actually
 * exports. `editor.ts`'s own docblock names this test file and line by number
 * as the reason it keeps the literal `window.TasksLinkTitle.<member>` spelling
 * instead of a cast. It is read as text here and the names it takes off the
 * global are checked against what the module actually publishes — a real
 * cross-module assertion, not a restatement.
 *
 * ⚠️ `resources/js/app/task-drawer.js` WAS THE SECOND SUCH READER AND IS
 * DELETED (round 5, 2026-09-18). It was plain JS, excluded from the program by
 * `tsconfig.json` outright, and it supplied five of the seven names this
 * file's premise used to list — all of them past its own `if (!drawer)
 * return`. Those five are still pinned, by reference identity, in the `ROSTER`
 * check below.
 *
 * ⚠️ `web/quickAdd/box.ts` WAS THE THIRD READER, PAST TENSE. Round 4b-ii
 * deleted it along with the Blade quick-add box; its replacement,
 * `QuickAddHost.tsx`'s `holdPastedLink()`, gets the module from
 * `web/seams.ts`'s `linkTitle()` and calls `.handlePaste` off the LOCAL that
 * returns — never `window.TasksLinkTitle` as text — so no scan of this kind
 * will ever find it, and it is not imported below. That is the same door
 * `web/app/mine/ListHost.tsx:880` already used before this port, which is why
 * `ListHost.tsx` was never in this roster either: `seams.ts` describes the
 * same object for the React side, from a hand-written interface rather than
 * an import, and is checked the same way by being left out of this list — its
 * `linkTitle()` returns whatever the window holds, so the one vanilla reader
 * left is the strictest contract on the object of the readers this file scans.
 *
 * ⚠️ AND THE SENTENCE THAT USED TO END THIS PARAGRAPH WAS FALSE. It said
 * "`seams.test.ts` is what checks `seams.ts`'s own `TasksLinkTitle` interface
 * against what `linkTitle.ts` actually publishes — a different file's job from
 * this one." `web/__tests__/seams.test.ts` never mentions `linkTitle` or
 * `TasksLinkTitle` at all, and `tests/Feature/TheSeamsMatchTheirModulesTest.php`
 * — the PHP guard built for exactly this bug shape — covers only
 * `TasksConfirm`/`ConfirmDialogHost` and `TasksFlash`/`flashStore`. NOTHING
 * checks that interface against this module. The gap predates round 5 and is
 * not closed by it; it is stated here rather than left claimed.
 */
const published = (window as unknown as { TasksLinkTitle: Record<string, unknown> }).TasksLinkTitle;

/**
 * The roster, stated. Nine functions and the cache door.
 *
 * ⚠️ SPELT OUT RATHER THAN COUNTED. A count passes while two names swap; the
 * list is what a caller — here, in `seams.ts`, or in a vanilla module nothing
 * typechecks — is entitled to find.
 */
const ROSTER = [
  'pendingGlyph',
  'hostOf',
  'drawable',
  'paintSource',
  'soleUrl',
  'resolve',
  'markdownLink',
  'handlePaste',
  'watchInput',
  'forget'
];

it('importing the module publishes the whole global, from module scope', () => {
  expect(published).toBeTypeOf('object');
  expect(Object.keys(published).sort()).toEqual([...ROSTER].sort());
  expect(published.pendingGlyph).toBe(pendingGlyph);
  expect(published.hostOf).toBe(hostOf);
  expect(published.drawable).toBe(drawable);
  expect(published.paintSource).toBe(paintSource);
  expect(published.soleUrl).toBe(soleUrl);
  expect(published.resolve).toBe(resolve);
  expect(published.markdownLink).toBe(markdownLink);
  expect(published.handlePaste).toBe(handlePaste);
  expect(published.watchInput).toBe(watchInput);
  expect(published.forget).toBe(forget);
});

it('every member the one vanilla reader takes off it is published', () => {
  const taken = new Set<string>();

  for (const source of [richEditorSource]) {
    // ⚠️ `[!?]?` IS NOT COSMETIC, AND IT IS WHAT KEEPS THIS GUARD ALIVE.
    // `web/rich/editor.ts:1854` spells its read `window.TasksLinkTitle!.resolve`
    // — the module is typed optional there because `insertPasted()` guards it,
    // and that one call site is reached only through the guard. `resolve` and
    // `soleUrl` are taken by NOTHING ELSE, so a regex that stopped at the dot
    // would drop `resolve` from the premise below and the loop would stop
    // checking the member this file exists to check.
    //
    // ⚠️ `web/quickAdd/box.ts` NEVER MATCHED THIS REGEX AT ALL, PAST TENSE,
    // AND IT WAS ALREADY HARMLESS. It read `hostOf` and `handlePaste` — its
    // own docblock says "under the two members this file reaches for" — but
    // spelled it `win.TasksLinkTitle.hostOf`, the same `win`-bound style it
    // used for `TasksDueLabel`, which this regex (unlike `dueLabel.test.ts`'s)
    // never named. Both members it took were already supplied by
    // `task-drawer.js` below, so the gap never showed up in the premise. Round
    // 4b-ii deleted the file; its replacement goes through `web/seams.ts`'s
    // typed `linkTitle()` instead of `window`/`win` text (see the top of this
    // file), so there is no third source left to widen the regex for.
    //
    // ⚠️ AND `resources/js/app/task-drawer.js` WAS THE OTHER ONE, ALSO PAST
    // TENSE — round 5, 2026-09-18. It supplied FIVE of the seven names the
    // premise below used to list (`drawable` `:8721`, `handlePaste` `:8732`,
    // `hostOf` `:8754`, `paintSource` `:9092`, `pendingGlyph` `:13959`), all
    // past its own `if (!drawer) return`, and the premise is narrowed to the
    // two `web/rich/editor.ts` really takes rather than left asserting a set
    // no live reader supplies. The five are not unguarded: the `ROSTER` check
    // above pins all ten members by reference identity, which is what actually
    // stops one being renamed out from under a caller.
    for (const found of source.matchAll(/window\.TasksLinkTitle[!?]?\.([A-Za-z_$][\w$]*)/g)) {
      taken.add(found[1]);
    }
  }

  // ⚠️ THE PREMISE. A regex that matched nothing would make the loop below
  // assert over an empty set and pass over a global that published nothing.
  expect([...taken].sort()).toEqual(['resolve', 'soleUrl']);

  for (const name of taken) {
    expect(Object.keys(published)).toContain(name);
  }
});

/**
 * ⚠️ THREE MEMBERS HAVE NO CALLER AT ALL AND ARE PUBLISHED ANYWAY, which the
 * check above would happily let rot: `watchInput`, `markdownLink` and
 * `forget`. A grep of the whole tree finds not one call of the first two —
 * `task-create.js` used `watchInput` and went with `/mine`'s Blade fallback at
 * `b2aced05`, and `markdownLink`'s rule has a second, deliberately separate
 * copy in `web/rich/text.ts` that nothing else reaches for. Narrowing a published
 * global is a decision about who is entitled to find what, not a translation,
 * and this commit is a translation — so all three stay and all three are
 * asserted here instead. `markdownLink` is covered by the two markdown
 * questions above; this one is `watchInput`'s.
 */
it('watchInput binds one paste listener that runs the whole dance', async () => {
  answering('The report');

  const box = boxWith('https://example.org/r');
  let got: string | null = null;

  watchInput(box, ((found) => { got = found.title; }) satisfies SwappedHook);
  box.dispatchEvent(Object.assign(new Event('paste'), {
    clipboardData: { getData: () => 'https://example.org/r' }
  }));
  await settle();

  expect(got).toBe('The report');
  expect(box.value).toBe('The report');
});

/**
 * ⚠️ THE HOOKS OBJECT IS OPTIONAL AT RUNTIME AND NOT IN THE TYPE, which is the
 * one place the declaration is stricter than the file. `(hooks || {})` has
 * guarded this line for its whole life; the cast says so, and the assertion is
 * that a caller wiring a listener and passing nothing still gets the swap
 * rather than a TypeError inside a paste handler.
 */
it('a caller that hands over no hooks at all still gets the swap', async () => {
  answering('The report');

  const box = boxWith('https://example.org/r');

  handlePaste(box, pasteOf('https://example.org/r'), undefined as unknown as PasteHooks);
  await settle();

  expect(box.value).toBe('The report');
});
