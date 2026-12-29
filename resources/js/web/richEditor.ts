/**
 * The rich editor's module, fetched once per document, on the notes screen's
 * first mount.
 *
 * ⚠️ NOT A VITE ENTRY, for the reason `web/drawer.ts` and `web/rowCursor.ts`
 * are not — an entry whose only content is a dynamic `import()` is a round trip
 * for nothing, and `_rich-editor-*.js` is already its own chunk in the build
 * (five static entries share it), so this import resolves the same chunk
 * without one.
 *
 * ⚠️ ONE IMPORT NOW, NOT TWO. This used to await `rich-text.js` before
 * `web/rich/editor.ts` — two `<script src>` tags' worth of order, ported from
 * `resources/js/pages/app-notes.js`, because those talked to each other
 * through `window.Tasks*` seams written at load and a parallel EVALUATION is
 * not the same thing as a parallel fetch. `rich-text.js` is `web/rich/text.ts`
 * now, a static `import` inside `web/rich/editor.ts` itself rather than a
 * sibling script — so the module system resolves that order on its own (an
 * import always finishes evaluating before the module that imports it runs),
 * and this file has one thing left to await.
 *
 * ⚠️ THE EDITOR STILL GOES LIVE AS IT EVALUATES, which is why this await
 * matters at all: the sweep at its foot wires every `[data-rich]` box on the
 * document, and a wired box's `input` handler calls `mirror()`, whose first
 * act is `toMarkdown(input)`. An editor whose module had not finished
 * evaluating could not be accepting keystrokes yet either, so there is
 * nothing left here for a caller of `loadRichEditor()` to sequence by hand.
 *
 * ⚠️ AND NOT `loadDrawer()`, WHICH ALSO IMPORTS IT. That loader's modules are
 * the task drawer's ecosystem — twelve of them now that round 5 (2026-09-18)
 * deleted `task-drawer.js` itself (which alone had been 117 kB built; see
 * `web/drawer.ts`'s own docblock) — and the notes screen opens no drawer. A
 * dynamic `import()` resolves the SAME module for the same specifier however
 * many call sites await it, so a document that later opens a drawer
 * re-imports it as a no-op on the already-settled promise; a notes screen
 * that called `loadDrawer()` to get it would pay for eleven modules it never
 * uses.
 *
 * ⚠️ THE IMPORT IS SHARED, NOT PER CALL. `pending` memoises the promise, the
 * same shape `drawer.ts` and `rowCursor.ts` keep, so two panes mounted in one
 * tick fetch one chunk and the second waits on the first.
 *
 * ⚠️ `.catch(() => {})` IS DELIBERATE, matching both of those: a blocked, slow
 * or 404'd script (a deploy mid-session) must leave the page working — a note
 * that is read but not formatted — rather than throwing inside a layout effect.
 *
 * ⚠️ `EveryViteEntryExistsTest`'s walk follows `import('…')` with a
 * SINGLE-QUOTED specifier (`:381-385`), which is how this stays reachable
 * after `resources/js/pages/app-notes.js` is deleted. A template literal or a
 * double-quoted specifier escapes that regex; do not use either.
 */

import { loadEditorModule, mountEditorBox } from './editorBox';
import type { NoTicket, Ticket } from './proseEditor/types';
import { namesFor, renderPaste } from './prose';
import type { RichEditorLabels, RichEditorSpec } from './rich/chrome';
import type { LinkGroup, Person, StoredUpload } from './rich/host';
import { t } from './t';
import { post } from './write';

let pending: Promise<void> | null = null;

/**
 * Put `window.TasksRichEditor` on this document.
 *
 * Answers the same promise on every call after the first, resolved once the
 * module has been evaluated, or once it has failed, which is not
 * distinguishable from here on purpose.
 */
export function loadRichEditor(): Promise<void> {
  if (pending !== null) {
    return pending;
  }

  // ⚠️ A FAILED LOAD IS FORGOTTEN, NOT MEMOISED — AND MEMOISING IT WAS A BUG
  // THAT OUTLIVED THE FAILURE THAT CAUSED IT. `pending` used to be assigned
  // the `.catch(() => {})` promise unconditionally, so ONE failed import
  // poisoned every later caller for the life of the document: each new box
  // awaited an already-settled promise, found `window.TasksRichEditor` still
  // absent, and returned without wiring. The reader sees a box that paints,
  // accepts typing, and answers nothing — no toolbar, no `@` picker, no `/`
  // menu — with nothing in the console, because the throw was swallowed here.
  //
  // ⚠️ AND THE FAILURE IS NOT HYPOTHETICAL. A deploy replaces the hashed
  // chunk names and deletes the old files, so a document loaded BEFORE it —
  // a tab left open, a page served from the service worker or an edge cache —
  // asks for `rich-editor-<old hash>.js` and gets a 404. That is a transient
  // condition: the very next open would succeed against the new bundle. With
  // the failure memoised it never got the chance, and the editor stayed dead
  // until the reader happened to hard-reload.
  //
  // Clearing `pending` on failure makes the next box try again. The success
  // path is unchanged — one fetch per document, shared by every caller.
  const attempt: Promise<void> = (async (): Promise<void> => {
    // The engine's module, whichever this document runs (`editorBox.ts`); under `rich`
    // that is `rich/editor`, which also publishes the roster as it evaluates.
    (await loadEditorModule()).renderPastesWith(renderPaste);
  })().catch((error: unknown) => {
    // ⚠️ ONLY IF IT IS STILL OURS. A later caller may already have started a
    // fresh attempt; dropping THAT one would undo a load in flight.
    if (pending === attempt) {
      pending = null;
    }

    // (`editorBox.ts` warns for a failed chunk too; this one says which caller was left without.)
    // ⚠️ SAID OUT LOUD, WHICH IT NEVER WAS. The catch stays — a blocked or
    // 404'd script must leave the page working rather than throw inside a
    // layout effect — but swallowing it in silence is what made a dead editor
    // impossible to tell apart from a working one that nobody had typed in.
    if (typeof console !== 'undefined') {
      console.warn('The rich editor did not load; the next box will try again.', error);
    }
  });

  pending = attempt;

  return pending;
}

/**
 * The web's ticket port for a note's live room (`POST /notes/{id}/collab-ticket`,
 * session auth). Null when it could not be asked; the endpoint's own refusal
 * (`{collab: false, reason}`) is passed on as it came.
 *
 * ⚠️ ASKED WHENEVER A TICKET MAY BE GRANTED: the meta's `collab` word is `on`
 * for every prose reader unless the switch is `off` (`EditorEngine::meta()`),
 * because under `collab=superadmins` the ticket still lets a reader outside the
 * cohort into a room stored in the last three minutes (plan §5.8). The box
 * (`proseEditor/mount.ts`) skips asking on `off`.
 */
export function noteTicket(noteId: number): () => Promise<Ticket | NoTicket | null> {
  return ticketPort(`/notes/${noteId}/collab-ticket`);
}

/** The same for a task's description (`POST /items/{id}/collab-ticket`, P6). */
export function taskTicket(taskId: number): () => Promise<Ticket | NoTicket | null> {
  return ticketPort(`/items/${taskId}/collab-ticket`);
}

function ticketPort(path: string): () => Promise<Ticket | NoTicket | null> {
  return async () => {
    const answer = await post(path, {});
    const body = answer.kind === 'queued' ? {} : answer.body;

    return typeof body.ticket === 'string' || body.collab === false ? (body as unknown as Ticket | NoTicket) : null;
  };
}

/** What the note being written or read hands this file. */
export interface NoteEditorIsland {
  /**
   * The editor CHROME's own arguments — `NotesScreen::pane()`'s
   * `editor.chrome`, never the note's body.
   */
  chrome: RichEditorSpec;
  /** The forty words the chrome is drawn with — `App\Services\RichEditorChrome::labels()`. */
  labels: RichEditorLabels;
  /** `TaskMarkdown`'s rendering of the note — what the engine seeds the box with. */
  seededHtml: string;
  /** What is stored, and what the hidden textarea carries. */
  markdown: string;
  /** The wrapper's id — `tasks-note-box`. */
  boxId: string;
  /** The hidden textarea the engine mirrors into (`editor.valueId`). */
  valueId: string;
  /** Whose faces the `@` picker offers. Absent on a read-only box. */
  peopleUrl?: string;
  /** Where the `/` picker asks, ASKED PER LOOKUP because the composer's board picker moves it. Absent on a read-only box. */
  linksUrl?(): string | null;
  /** False for a reader who may not write (D9: they watch the room); default true. */
  editable?: boolean;
  /** A note's file upload (A1, `chrome.uploads === 'inline'`); absent offers none. */
  upload?(file: File, image: boolean): Promise<StoredUpload | null>;
  /** The note whose live room the box may join (P5); the box's `prose:*` events say how it goes. Absent: a composer, no room. */
  noteId?: number;
}

/** A GET the engine's ports need. ⚠️ HERE, NOT IN THE SCREEN: see `mountNoteEditor`. */
function getJson<T>(url: string): Promise<T> {
  return fetch(url, { headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } })
    .then((response) => response.json() as Promise<T>);
}

/**
 * Put the editor's chrome into a host element, mount the document's engine on
 * it, and answer with the way to take all of it back.
 *
 * ⚠️ THE CHROME IS DRAWN BY `mountEditorBox`, SYNCHRONOUSLY, and the engine is
 * the only writer of that subtree from then on; the cleanup below hands the
 * engine its own teardown, which runs BEFORE the markup goes (the old
 * `unwire()` rule, now inside each engine's mount).
 *
 * ⚠️ THE LOOKUPS LIVE HERE FOR A RULE, NOT FOR TIDINESS.
 * `WorkSurfacesWriteWithFetchTest` refuses the word `fetch(` anywhere under
 * `resources/js/web/screens/App` or `resources/js/web/app` — every write on a
 * work surface goes through `web/write.ts`. These two are READS (the board's
 * people, the `/` menu's answer) that `write.ts` has no shape for, so they
 * belong to the module the editor is, one directory up, rather than to the
 * screen. `notes.js:80-115` and `:490-513` are what they are ported from.
 * The engine debounces and drops stale `/` answers itself.
 */
export function mountNoteEditor(host: HTMLElement, island: NoteEditorIsland): () => void {
  const peopleUrl = island.peopleUrl;

  return mountEditorBox(
    host,
    {
      chrome: island.chrome,
      labels: island.labels,
      seededHtml: island.seededHtml,
      markdown: island.markdown,
      boxId: island.boxId,
      valueId: island.valueId,
      editable: island.editable ?? true,
      ...(island.noteId === undefined ? {} : { collab: { doc: 'note' as const, id: island.noteId, ticket: noteTicket(island.noteId) } }),
    },
    {
      // ⚠️ NO LIST, NO PICKER on a failure — typing `@handle` by hand still notifies,
      // because the server matches the text and not the chip.
      // ⚠️ `users`, THE ENDPOINT'S OWN KEY — `tests/Unit/Tasks/AssignablePayloadKeyTest.php`
      // reads this file's TEXT for the literal `payload.users`.
      people: peopleUrl === undefined ? undefined : () => getJson<{ users?: unknown[] }>(peopleUrl).then((payload) => (payload.users ?? []) as Person[]),
      links: (query) => {
        const url = island.linksUrl?.() ?? null;

        if (url === null) {
          return Promise.resolve([]);
        }

        // ⚠️ THE URL MAY ALREADY CARRY `?not=`, which the server puts there when a
        // note is being EDITED so it cannot be offered as a link to itself.
        return getJson<{ groups?: unknown[] }>(`${url}${url.indexOf('?') === -1 ? '?' : '&'}q=${encodeURIComponent(query)}`)
          .then((payload) => (payload.groups ?? []) as LinkGroup[]);
      },
      upload: island.upload,
      names: namesFor,
      unknown: t('mention_unknown'),
    }
  );
}
