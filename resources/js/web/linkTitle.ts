/**
 * What a pasted address is called.
 *
 * Somebody pasting `https://example.org/annual-report` into a task means "the
 * annual report", not that string of characters. This is the one place that
 * asks the server for the page's name, and the one place that decides whether a
 * piece of pasted text IS an address.
 *
 * ⚠️ IT NEVER LOSES THE PASTE. Every caller here follows the same shape: put
 * what was pasted in place FIRST, ask afterwards, and improve it if an answer
 * arrives. A resolver that held the paste until the network answered would make
 * every paste feel like the slowest site anybody links to.
 *
 * ⚠️ THE SERVER DECIDES WHAT MAY BE FETCHED, not this file. `soleUrl()` below
 * is a question about the SHAPE of what was pasted — is this one address and
 * nothing else — and answering it generously here costs nothing, because
 * OutboundUrlGuard refuses everything that matters on the way out. Nothing in
 * the browser is a security check.
 *
 * Hangs off window.TasksLinkTitle, published from module scope at the foot of
 * this file. Every function here is exported as well, so this module's own
 * test imports them rather than reaching through the window.
 */

/** An answer: the address the server settled on, the page's name, and its site. */
export interface Found {
  url: string;
  title: string;
  host: string;
}

/**
 * What `handlePaste()` tells its caller, and when.
 *
 * All three are optional because the three moments are separately interesting:
 * most callers want only `swapped`, the composers want `pending` to put the
 * glyph up, and a caller that saves on a refusal wants `settled`.
 */
export interface PasteHooks {
  pending?: (url: string) => void;
  swapped?: (found: Found, caret: number) => void;
  settled?: (found: Found | null, held: boolean) => void;
}

/** A bare function handed to `handlePaste()` is read as `swapped`. */
export type SwappedHook = (found: Found, caret: number) => void;

/**
 * Whatever came back off the wire, read as the shape this file expects and
 * nothing more.
 *
 * ⚠️ NOT `any`. `Response.json()` resolves to one, and naming the four keys
 * here is what keeps it from spreading down the chain — every one of them is
 * `unknown`, so each is still `String()`-ed and truth-tested exactly as it was
 * when this file was loose JavaScript and nothing was declared at all.
 */
type RawAnswer = {
  success?: unknown;
  url?: unknown;
  title?: unknown;
  host?: unknown;
} | null | undefined;

/** How many lookups a box is waiting on, and the glyph saying so. */
interface Pending {
  count: number;
  glyph: HTMLElement;
}

/** Answers already had, so pasting the same link twice asks once. */
let known: Record<string, Found> = {};

/** Requests in flight, so pasting twice quickly still asks once. */
let asking: Record<string, Promise<Found | null>> = {};

/** Desktop supplies its bearer-authorised API lookup; web keeps its session request. */
let requestTitle: ((url: string) => Promise<Found | null>) | null = null;
export function setLinkTitleRequest(request: ((url: string) => Promise<Found | null>) | null): void { requestTitle = request; }

/**
 * How many lookups each box is waiting on, and the glyph saying so.
 *
 * Weak, because the boxes are the composers' own: one is built for every
 * column a reader opens and thrown away when they press Escape, and a
 * strong key here would hold that whole element tree for the life of the
 * page. See {@see pendingGlyph()} for why it is a count.
 */
const asked = new WeakMap<Element, Pending>();

/**
 * The address a piece of pasted text is, if it is one and nothing else.
 *
 * ⚠️ ONE ADDRESS, WHOLE. Text with anything else in it — a sentence with a
 * link in the middle, two links, a link and a full stop — is left as text.
 * Rewriting a paste that was mostly prose would be this feature deciding
 * what somebody meant to copy.
 *
 * @param text
 * @returns The address with a scheme on it, or null.
 */
export function soleUrl(text: string): string | null {
  // ⚠️ THE `== null` GUARD IS A RUNTIME DEFENCE THE TYPE CANNOT MAKE. Every
  // caller today hands over a string — `event.clipboardData.getData()` cannot
  // answer anything else — but this file was called from loose JavaScript for
  // its whole life and the guard is the reason a missing clipboard never threw.
  const trimmed = String(text == null ? '' : text).trim();

  if (trimmed === '' || trimmed.length > 2048 || /\s/.test(trimmed)) {
    return null;
  }

  if (/^https?:\/\/[^\s<>"'`]+$/i.test(trimmed)) {
    return trimmed;
  }

  // `www.example.org/x` is what a copy out of an address bar often looks
  // like, and it is unambiguous enough to be worth the scheme.
  if (/^www\.[^\s<>"'`]+$/i.test(trimmed)) {
    return 'https://' + trimmed;
  }

  return null;
}

/**
 * Ask the server what a page is called.
 *
 * ⚠️ IT NEVER REJECTS. A refusal, a timeout, the feature being switched off
 * for the instance, JavaScript running on a page with no session left —
 * every one of them resolves to null, because the caller's response to all
 * of them is the same: leave the paste alone.
 *
 * @param url
 */
export function resolve(url: string): Promise<Found | null> {
  if (typeof url !== 'string' || url === '') {
    return Promise.resolve(null);
  }

  if (Object.prototype.hasOwnProperty.call(known, url)) {
    return Promise.resolve(known[url]);
  }

  if (Object.prototype.hasOwnProperty.call(asking, url)) {
    return asking[url];
  }

  asking[url] = (requestTitle ? requestTitle(url) : fetch('/links/title', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ url: url })
  }).then(function (response: Response) {
    return response.json();
  }).then(function (answer: RawAnswer) {
    const found: Found | null = answer && answer.success && answer.title
      ? { url: String(answer.url || url), title: String(answer.title), host: String(answer.host || '') }
      : null;

    // ⚠️ ONLY AN ANSWER IS REMEMBERED. A refusal is not a fact about
    // the address — the server's own reasons for one include a name
    // that would not resolve this second and a host that did not
    // answer — and remembering it here meant ONE transient refusal
    // silenced that link for the whole life of the page, with no
    // further request ever made. Reported as "works once, then never
    // again, everywhere"; the server-side half of the same mistake was
    // an hour-long cache of the same reasons.
    return found;
  })).then(function (found: Found | null) {
    if (found !== null) known[url] = found;
    return found;
  }).catch(function () {
    // ⚠️ NOT CACHED. A failure here is the network or the session, not
    // a fact about the address — and remembering it would mean one
    // dropped connection turned a link into "no title" for the rest of
    // the page's life.
    return null;
  }).then(function (found: Found | null) {
    delete asking[url];

    return found;
  });

  return asking[url];
}

/**
 * A Markdown link, safe to drop into a description or a comment.
 *
 * ⚠️ BRACKETS OUT OF THE TEXT AND POINTY BRACKETS ROUND THE ADDRESS. A page
 * called "Report [draft]" and a Wikipedia URL ending in `(disambiguation)`
 * each break a Markdown link from the opposite side, and the result is not
 * a broken link — it is half the address printed as prose.
 *
 * ⚠️ `<…>` RATHER THAN PERCENT-ENCODING. A parenthesised address encoded
 * into `%28`/`%29` is one a reader cannot recognise as the page they
 * pasted, and encoding grows the string for no gain. CommonMark's
 * angle-bracket destination is exactly as literal and cannot grow.
 * Measured against TaskMarkdown:
 * `[Foo](<https://example.org/Foo_(bar)>)` renders the href intact.
 *
 * ⚠️ THIS IS NOW ONLY FOR PROSE — the description, a comment, a note. A
 * task made FROM a link keeps the address in `tasks.source_url` instead,
 * which is a column and needs no Markdown at all.
 *
 * ⚠️ web/rich/text.ts's toMarkdown() SAYS THE SAME THING about the links it
 * serialises out of the editor. The two cannot share code — that file is
 * deliberately dependency-free — so they have to be changed together.
 *
 * @param title
 * @param url
 */
export function markdownLink(title: string, url: string): string {
  // ⚠️ THE `== null` GUARDS ARE RUNTIME DEFENCES, as in soleUrl() above:
  // every declared caller passes strings, and this file predates the
  // declaration by its whole life.
  const text = String(title == null ? '' : title).replace(/[\[\]]/g, '').trim();
  const href = String(url == null ? '' : url);

  return '[' + (text === '' ? href : text) + '](' + destination(href) + ')';
}

/**
 * An address as the destination half of a Markdown link.
 *
 * @param href
 */
function destination(href: string): string {
  // A `>` inside the address would close the wrapper early, and there is
  // no escape for it that every renderer agrees on — so that one rare
  // case is encoded and everything else is left alone.
  return /[()<>\s]/.test(href)
    ? '<' + href.replace(/>/g, '%3E') + '>'
    : href;
}

/**
 * Handle one paste into a plain text box: if it was an address, swap it for
 * the page's name once the server has one.
 *
 * ⚠️ THE PASTE IS NOT PREVENTED, here or in any caller. The browser inserts
 * the address exactly as it always did and this only rewrites it
 * afterwards, so a slow, refusing or switched-off server costs the reader
 * nothing at all.
 *
 * ⚠️ THE ADDRESS IS FOUND AGAIN BY SEARCHING, not by assuming the box holds
 * nothing else. Quick add is a whole sentence with a link in the middle of
 * it, and a rename may be a paste over a selection inside a longer name.
 * If the text is no longer there — typed over, pasted over, or the box
 * cleared — nothing happens, because replacing it would be this feature
 * editing a sentence somebody else is writing.
 *
 * ⚠️ `pending` FIRES SYNCHRONOUSLY, before anything is asked. The address
 * is the part the reader cannot retype from memory, so every caller records
 * it THEN — a task saved while the answer is still in flight keeps its
 * link and merely misses the nicer name. It is also what puts the flashing
 * glyph on screen, so a paste that is being worked on looks different from
 * one that was ignored.
 *
 * ⚠️ `settled` IS TOLD WHETHER THE ADDRESS WAS STILL THERE, separately from
 * whether there was an answer. The two are different questions and a caller
 * that saves on a refusal — the list's inline rename — needs both: it must
 * keep the address of a paste still sitting in the box, and must not write
 * the address of one the reader has typed over. Told only about the answer,
 * it could not tell those apart, and filed a link somebody had just deleted.
 *
 * @param input
 * @param event
 * @param hooks A bare function is read as `swapped`, which is all most
 *        callers want.
 */
export function handlePaste(
  input: HTMLInputElement | HTMLTextAreaElement,
  event: ClipboardEvent,
  hooks: PasteHooks | SwappedHook
): void {
  // ⚠️ `|| {}` IS A RUNTIME DEFENCE THE TYPE CANNOT MAKE, and the same one
  // this line has always carried: a caller that wires the listener and passes
  // nothing gets the paste left alone rather than a TypeError in a handler.
  const on: PasteHooks = typeof hooks === 'function' ? { swapped: hooks } : (hooks || {});
  const pasted = (event.clipboardData ? event.clipboardData.getData('text/plain') : '').trim();
  const url = soleUrl(pasted);

  if (!url) {
    return;
  }

  if (on.pending) {
    on.pending(url);
  }

  // ⚠️ WHERE THE PASTE IS ABOUT TO LAND, read BEFORE the browser inserts
  // it. Searching from the start of the box finds the FIRST copy of the
  // address, which is the wrong one the moment the same link is already
  // in the sentence — "Compare https://x with " plus a paste of
  // https://x would rename the one the reader typed earlier and leave
  // the one they just pasted alone.
  const from = typeof input.selectionStart === 'number' ? input.selectionStart : 0;

  resolve(url).then(function (found: Found | null) {
    let at = input.value.indexOf(pasted, from);

    if (at === -1) {
      // The caret moved between the paste and the answer — a click,
      // an arrow key, an edit earlier in the sentence. Fall back to
      // the whole box rather than giving up on a swap that is still
      // wanted.
      at = input.value.indexOf(pasted);
    }

    // ⚠️ ASKED EVEN WHEN NOTHING CAME BACK, which is the whole reason
    // it is a variable rather than the `if` below. A refusal leaves the
    // raw address in the box and a caller may well want to keep it;
    // the reader having typed over it in the meantime is a different
    // fact, and the only one that means "leave this paste alone".
    const held = at !== -1;

    if (found && held) {
      input.value = input.value.slice(0, at) + found.title + input.value.slice(at + pasted.length);

      const caret = at + found.title.length;

      // ⚠️ THE FEATURE DETECT IS KEPT, and it needs no narrowing shape — a
      // `typeof` test against a method `lib.dom` declares as always present is
      // legal TypeScript and compiles to the same branch. The runtime
      // guarantee it buys is the opposite of the type's: a box too old for
      // `setSelectionRange` still gets the swap, with the caret left wherever
      // the browser chose, rather than no swap at all.
      if (typeof input.setSelectionRange === 'function') {
        input.setSelectionRange(caret, caret);
      }

      if (on.swapped) {
        on.swapped(found, caret);
      }
    }

    // ⚠️ SETTLED RUNS EITHER WAY, including when there was no answer
    // and when the reader typed over the address while we asked. It is
    // what stops the glyph flashing: a paste that is still being
    // worked on has to look different from one that is finished, and
    // "finished" includes "finished with nothing".
    if (on.settled) {
      on.settled(found, held);
    }
  });
}

/**
 * The same thing, bound to a box that is going to live for a while.
 *
 * @param input
 * @param hooks See handlePaste.
 */
export function watchInput(
  input: HTMLInputElement | HTMLTextAreaElement,
  hooks: PasteHooks | SwappedHook
): void {
  // ⚠️ THE LISTENER IS TYPED `Event` AND NARROWED AT THE CALL, because `input`
  // is a union of two element types and `addEventListener`'s keyed overload
  // does not survive one — TypeScript falls back to the bare `EventListener`,
  // whose argument is an `Event`. The runtime guarantee is `lib.dom`'s own
  // `DocumentAndElementEventHandlersEventMap`: a `paste` event IS a
  // `ClipboardEvent`.
  input.addEventListener('paste', function (event: Event) {
    handlePaste(input, event as ClipboardEvent, hooks);
  });
}

/**
 * The site an address belongs to, `www.` dropped.
 *
 * @param url
 * @returns The whole address if it cannot be read as one.
 */
export function hostOf(url: string): string {
  try {
    return new URL(String(url)).hostname.replace(/^www\./i, '');
  } catch (error) {
    return String(url);
  }
}

/**
 * Whether a stored address is one this application will turn into a link.
 *
 * ⚠️ THE BROWSER'S HALF OF Task::sourceLink(). The server decides what may
 * be STORED; this decides what may become an `href`, and a row written
 * before that rule existed must not become a link anything here will run.
 *
 * ⚠️ AND IT TAKES `unknown`, WHICH IS THE JSDoc's OWN `{*}` RESTATED. It is
 * asked about a column that may hold null, and the `typeof` below is the
 * whole answer — narrowing the parameter instead would move the question to
 * every caller.
 *
 * @param url
 */
export function drawable(url: unknown): boolean {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}

/**
 * Put a row's or a card's source glyph where the server would have drawn
 * it — or take it away.
 *
 * ⚠️ THIS EXISTS BECAUSE THE GLYPH IS SERVER-RENDERED AND THE WRITES ARE
 * NOT. Setting a source is a paste, which answers a second later and
 * repaints nothing; clearing one is a click in the drawer with the list
 * behind it. Without this the reader gives a task a source and the screen
 * goes on saying it has none until a reload — which is the same lie
 * optimistic UI must never tell that this product states everywhere else.
 *
 * @param scope Anything containing rows or cards; each `[data-task-id]`
 *        inside it that matches is repainted.
 * @param taskId
 * @param url Null or a non-web address removes the glyph.
 * @param label What the link says to a screen reader.
 */
export function paintSource(
  scope: Element | Document,
  taskId: number | string,
  url: string | null,
  label: string
): void {
  const host = scope || document;
  const wanted = '[data-task-id="' + String(taskId) + '"]';
  const rows: Element[] = Array.prototype.slice.call(host.querySelectorAll(wanted));

  // ⚠️ THE SCOPE ITSELF COUNTS. `querySelectorAll` searches DESCENDANTS,
  // and every caller but the drawer's hands us the ROW — which is the
  // element carrying `data-task-id`, so searching inside it finds only
  // the tick box and the open button, and the glyph was never drawn.
  // Measured in a browser: the list's rename swapped the name and left
  // the row saying the task had no source.
  // ⚠️ AND THE DETECT IS `lib.dom`'s IMPOSSIBLE ONE, READ THROUGH A SHAPE
  // THAT ADMITS ABSENCE: the drawer hands this the `document`, which has no
  // `getAttribute` at all, and that is precisely the case the branch skips.
  const attributed = host as { getAttribute?: (name: string) => string | null };

  if (attributed.getAttribute && attributed.getAttribute('data-task-id') === String(taskId)) {
    // Proved an Element by the detect above: only an Element answers
    // `getAttribute`, and `rows` holds Elements.
    rows.unshift(host as Element);
  }

  rows.forEach(function (row: Element) {
    // ⚠️ ONLY WHERE A NAME IS. `[data-task-id]` is on the row, on the
    // tick box, on the select box and on the button that opens the
    // drawer — see identify() in task-create.js — and a glyph appended
    // to a checkbox is a glyph nobody can see.
    const name = row.querySelector('.tasks-inline-title, [data-task-title]');

    if (!name) {
      return;
    }

    const existing = row.querySelector('[data-source-link]');

    if (!drawable(url)) {
      if (existing) {
        existing.remove();
      }

      return;
    }

    // The only thing that writes `[data-source-link]` is the block below,
    // which writes it on an `<a>` — so an existing one is an anchor.
    const link = (existing || document.createElement('a')) as HTMLAnchorElement;

    link.className = 'tasks-source-link';
    link.setAttribute('data-source-link', '');
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener noreferrer');
    link.setAttribute('aria-label', label || '');
    // Proved a string by `drawable()` above, which is what the early return
    // three lines up tests.
    link.href = url as string;
    link.title = url as string;

    if (!existing) {
      link.innerHTML = '';
      const icon = document.createElement('i');
      icon.className = 'fas fa-link';
      icon.setAttribute('aria-hidden', 'true');
      link.appendChild(icon);
      // `name` came out of `row.querySelector()`, so it is a DESCENDANT of
      // the row and has a parent by construction.
      name.parentNode!.insertBefore(link, name.nextSibling);
    }
  });
}

/**
 * Show, or stop showing, that an address in this box is being looked up.
 *
 * ⚠️ A PASTE THAT IS BEING WORKED ON HAS TO LOOK DIFFERENT FROM ONE THAT
 * WAS IGNORED. The swap happens a second or two after the paste, and until
 * it does the box holds a raw address and says nothing — which reads as
 * "this feature did not fire" rather than "wait". A flashing link glyph is
 * the smallest thing that answers it.
 *
 * ⚠️ INSERTED, NOT A CSS `::after`. The glyph is a Font Awesome ligature
 * and a `content:` code point is one more thing to keep in step with the
 * icon set; an `<i>` is what every other icon in this product is.
 *
 * ⚠️ COUNTED, NOT A FLAG. Two pastes into one box overlap — a second
 * address over the first is the ordinary way to correct a mis-paste — and
 * while both were sharing one glyph the FIRST answer to land took it away,
 * leaving the box still. The reader reads that as finished and presses
 * Enter, which is the early-submit this state exists to prevent.
 *
 * ⚠️ AND IT IS REMOVED THROUGH THE GLYPH'S OWN PARENT, never the input's.
 * The glyph is the input's SIBLING, so a composer that closes mid-lookup
 * takes the input out of the page and leaves the glyph behind — and the
 * cleanup that followed, reading `input.parentNode`, then found null and
 * did nothing at all. Measured on the board: Escape during a lookup left a
 * link icon pulsing in the column until the page was reloaded.
 *
 * @param input
 * @param on
 */
export function pendingGlyph(input: Element, on: boolean): void {
  const state = asked.get(input) || null;

  if (on) {
    if (state) {
      state.count += 1;

      return;
    }

    const host = input.parentNode;

    if (!host) {
      return;
    }

    const glyph = document.createElement('i');
    glyph.className = 'fas fa-link tasks-link-pending';
    glyph.setAttribute('data-link-pending', '');
    glyph.setAttribute('aria-hidden', 'true');
    host.insertBefore(glyph, input.nextSibling);

    // ⚠️ AND THE CONTAINER IS MARKED. The glyph is positioned by
    // whatever holds the box, and a container that wants to make room
    // for it — the composers' wrapper pads its input over — cannot ask
    // "is there a glyph in me" in CSS without `:has()`. This says so
    // plainly, and costs a container that does not care nothing.
    // ⚠️ AND THE DETECT IS `lib.dom`'s IMPOSSIBLE ONE AGAIN, READ THROUGH A
    // SHAPE THAT ADMITS ABSENCE: a `parentNode` is a `ParentNode`, which is
    // a `Document` or a `DocumentFragment` as readily as an `Element`, and
    // neither of those two carries a `classList`.
    const marked = host as { classList?: DOMTokenList };

    if (marked.classList) {
      marked.classList.add('is-link-pending');
    }

    asked.set(input, { count: 1, glyph: glyph });

    return;
  }

  if (!state) {
    return;
  }

  state.count -= 1;

  if (state.count > 0) {
    return;
  }

  asked.delete(input);

  if (state.glyph.parentNode) {
    const leaving = state.glyph.parentNode as { classList?: DOMTokenList };

    if (leaving.classList) {
      leaving.classList.remove('is-link-pending');
    }

    state.glyph.parentNode.removeChild(state.glyph);
  }
}

/** For the tests, and for a page that wants a clean slate. */
export function forget(): void {
  known = {};
  asking = {};
}

/**
 * `window.TasksLinkTitle` — the door one vanilla module still comes through
 * directly, and a growing list of React ones come through by seam.
 *
 * ⚠️ ONE PUBLISHER, AT MODULE SCOPE, AND THE GLOBAL STAYS BECAUSE VANILLA
 * STILL READS IT — `web/rich/editor.ts` (`:1854`, `:1985`) looks it up
 * straight off `window`, and is now the only direct reader left.
 * `task-drawer.js` (`:8719`, `:8748`, `:9086`, `:13950`) was the other one,
 * until round 5 (2026-09-18) deleted the file. `web/quickAdd/box.ts`
 * (`:2497`, `:5114`) was a third direct reader until round 4b-ii (2026-09-18)
 * deleted it; its replacement, `web/chrome/QuickAddHost.tsx` (`:430`), reads
 * none of `window` at all — it goes through `resources/js/web/seams.ts`'s
 * `linkTitle()` instead, the same accessor `useMineTaskCreate.ts` (`:345`)
 * and `ListHost.tsx` (`:876`) already called for the React side — so this is
 * a lift and not a rewire for the one vanilla reader that remains, and no
 * caller changes.
 *
 * ⚠️ AND EVERY ONE OF THEM LOOKS IT UP AT PASTE TIME RATHER THAN AT WIRE
 * TIME, which is what made the layout's load order survivable for a classic
 * script racing a deferred module. A Blade layout's pushed scripts come out
 * BELOW its child view's, and the child used to load `task-drawer.js` — a
 * classic script that ran before this module's own deferred entry had, so a
 * lookup captured at task-drawer.js's own top level would have found nothing
 * on `window` yet. Round 5 (2026-09-18) deleted that file; `web/rich/
 * editor.ts`, the one direct reader left, keeps the same paste-time habit
 * regardless, and a guard read at load time would still switch the feature
 * off in silence for it. `resources/js/pages/app-layouts-admin-6.js:15-24`
 * states the same rule from the entry's side.
 *
 * ⚠️ AND IT DOES NOT REFUSE TO REPLACE ONE, because the file it replaced did
 * not either: this object was assigned unconditionally for its whole life.
 * ES module semantics make a second evaluation unreachable — one per document,
 * however many entries import it — so there is nothing left for a guard to
 * decide.
 *
 * ⚠️ GUARDED FOR `typeof window === 'undefined'`. `resources/js/ssr.tsx` globs
 * `Auth/**` and no app screen is server-rendered, so this cannot run without a
 * window today; the guard costs one comparison and is what stops that becoming
 * a crash the day the glob widens. `web/liveSave.ts`, `web/drag/engine.ts` and
 * `web/chrome/flashStore.ts` publish under the same guard, for the same reason.
 */
if (typeof window !== 'undefined') {
  const host = window as unknown as {
    TasksLinkTitle?: {
      pendingGlyph: typeof pendingGlyph;
      hostOf: typeof hostOf;
      drawable: typeof drawable;
      paintSource: typeof paintSource;
      soleUrl: typeof soleUrl;
      resolve: typeof resolve;
      markdownLink: typeof markdownLink;
      handlePaste: typeof handlePaste;
      watchInput: typeof watchInput;
      forget: typeof forget;
    };
  };

  host.TasksLinkTitle = {
    pendingGlyph: pendingGlyph,
    hostOf: hostOf,
    drawable: drawable,
    paintSource: paintSource,
    soleUrl: soleUrl,
    resolve: resolve,
    markdownLink: markdownLink,
    handlePaste: handlePaste,
    watchInput: watchInput,
    /** For the tests, and for a page that wants a clean slate. */
    forget: forget
  };
}
