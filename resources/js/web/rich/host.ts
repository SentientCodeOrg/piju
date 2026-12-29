/**
 * mountRichBox — the mounting layer behind `window.TasksRichEditor`, ported
 * out from under the web (`resources/js/web/app/task/taskRichEditor.ts`,
 * fix batch V1's own `mountTaskRichBox()`) so a Tauri window or a WebView
 * page can host the identical chrome and wiring the web does. Phase 2 of
 * `dev-docs/2026-09-23-rich-editor-on-every-client.md`, design D2 "One
 * mount, three transports".
 *
 * ⚠️ THE FOUR THINGS A URL ANSWERED ON THE WEB ARE PORTS HERE, never a
 * fetch: `people`, `links`, `upload` and `pick`. `taskRichEditor.ts` still
 * builds them from `read()`/`upload()`/a file input, exactly as it always
 * has — this file is the transport-agnostic half that moved out from under
 * it, not a rewrite of what it does.
 *
 * ⚠️ IMPORTS ONLY `./chrome`, STATICALLY, AND LOADS THE EDITOR WITH A
 * SINGLE-QUOTED `import('./editor')`. Neither `../seams` nor `../richEditor`
 * is reachable from a native host's bundle (Tauri's Vite build, the phone's
 * `apps/mobile/editor/`), so this file cannot lean on either the way
 * `taskRichEditor.ts` used to: it reads `window.TasksRichEditor` directly —
 * the SAME global `web/rich/editor.ts` publishes and `web/seams.ts`'s own
 * `richEditor()` only ever read back — and loads the module itself, with
 * its own memoised, retry-on-failure promise (`web/richEditor.ts`'s
 * `loadRichEditor()`, restated here for the same reason it exists there:
 * a failed import must not be remembered, or a deploy's hashed chunk
 * rename poisons every later mount for the life of the document).
 * `EveryViteEntryExistsTest`'s walk follows a single-quoted `import('…')`
 * specifier, which is how the lazy `_rich-editor-*.js` chunk stays reachable
 * and, per D2, stays ONE chunk rather than two.
 *
 * ⚠️ CLEANUP ORDER MATTERS, AND IT IS DELIBERATE — carried over unchanged
 * from `taskRichEditor.ts`'s own docblock: `unwire(host)` runs BEFORE
 * `host.innerHTML = ''`, because `unwire()` resolves `[data-rich-input]`
 * inside markup that is still on the page and calls that input's own
 * `tasksRichOff()` — three DOCUMENT listeners nothing else can take back.
 *
 * ⚠️ NEITHER `box` NOR `field`'s LISTENERS ARE EXPLICITLY REMOVED BEFORE
 * `host.innerHTML = ''`, AND THAT IS NOT AN OVERSIGHT — the same reason:
 * clearing the host's markup while the contenteditable inside it still
 * holds focus fires the browser's own native `blur`, which is exactly the
 * moment `web/rich/editor.ts`'s own `blur` listener (bound inside `wire()`,
 * untouched by `unwire()`) mirrors one last time and dispatches `change` on
 * the hidden field. Removing this file's own `change` listener first would
 * silently drop that final, unmount-time commit.
 *
 * ⚠️ THE REFERENCE BELOW, NOT AN IMPORT. `./editor` (lazy-loaded above) reads
 * `window.TasksNotePostIt`, declared ambiently in `./globals.d.ts`. An
 * ambient `.d.ts` only enters a TypeScript PROGRAM through `include` or a
 * `/// <reference>`, never through an `import` — the root program sees it
 * only because its glob happens to catch every `.ts` file under
 * `resources/js`. A program built from this file alone (a native host's own
 * tsconfig, which lazy-imports `./editor` the same way) would not, and
 * `editor.ts`'s `window.TasksNotePostIt` reads would fail with TS2339. This
 * line is a comment, not an import — `tests/js/tasks-notes.test.mjs`, which
 * counts `editor.ts`'s own imports, is untouched by it.
 */
/// <reference path="./globals.d.ts" />

import { answerUploads, drawChrome, type RichEditorLabels, type RichEditorSpec } from './chrome';

// ⚠️ MOVED TO `chrome.ts` so the prose page can take it without this file's `import('./editor')`; kept here for every old importer.
export { answerUploads };

/**
 * One person the `@` picker can offer — the same shape `web/rich/editor.ts`
 * exports as `Person`, restated rather than imported: this file's only
 * static import is `./chrome` (see this file's own top docblock), and a
 * structural type does not need the same declaration to satisfy
 * `window.TasksRichEditor.knowPeople()`'s parameter.
 */
export interface Person {
  id: number | string;
  name: string;
  username?: string | null;
  avatar?: string | null;
}

/** One item `showLinks()` can offer from a task or note group. */
interface LinkGroupItem {
  title: string;
  url: string;
  done: boolean;
}

/** One labelled group of results, restated from `web/rich/editor.ts`'s own private `LinkGroup`. */
export interface LinkGroup {
  key: string;
  label: string;
  items: LinkGroupItem[];
}

/** What a stored upload answers with — `web/rich/editor.ts`'s `sendFile()`'s own `done(stored)` shape. */
export interface StoredUpload {
  id: number;
  name: string;
  url: string;
}

/** What every box needs, regardless of which client is hosting it. */
export interface RichBoxIsland {
  /** The editor chrome's own arguments — never the field's own text. */
  chrome: RichEditorSpec;
  /** The forty words the chrome is drawn with. */
  labels: RichEditorLabels;
  /** `TaskMarkdown`'s rendering of what the box starts with. */
  seededHtml: string;
  /** The same text as Markdown — what is stored, and what the hidden field carries. */
  markdown: string;
  boxId: string;
  valueId: string;
  /** `fill()`'s own permission gate. */
  editable: boolean;
  /** The hidden field's own `change` — a save-worthy moment. */
  onCommit?: (markdown: string) => void;
  /** Every keystroke, before anything has been committed. */
  onInput?: (markdown: string) => void;
}

/**
 * The four things a URL answered on the web, as ports — D2. Every one is
 * optional, and an absent one degrades the same way an absent URL did on
 * the web: no `@` picker with no `people`, no `/` menu with no `links`, no
 * paperclip wired with no `upload`, the browser's own file input with no
 * `pick`, no sub-task button wired with no `subtask`.
 *
 * ⚠️ NO `say` PORT HERE, ON PURPOSE. There is no one place this file's own
 * messages come from to hand it — they are URL-specific and live with each
 * caller: the web's `taskRichEditor.ts` reports an upload failure inside its
 * own `upload` port (`onUploadError`) and a missing sub-task selection
 * inside `onSubtask`. A declared-but-unwired `say` reads as "the host will
 * hear about this", which was never true.
 */
export interface RichBoxPorts {
  /** Whose faces the `@` picker offers. */
  people?(): Promise<Person[]>;
  /** Where the `/` picker's task/note link group asks. */
  links?(query: string): Promise<LinkGroup[]>;
  /** A paperclip press or an inserted Image — `null` on a refusal. */
  upload?(file: File, image: boolean): Promise<StoredUpload | null>;
  /** A native host's own file picker, in place of a hidden `<input type=file>`. */
  pick?(image: boolean): Promise<File[]>;
  /** `data-rich-subtask`'s own button, with the trimmed (or empty) selection. */
  subtask?(title: string): void;
}

/** `task-drawer.js:15298`'s own number, restated — a debounce, not a throttle. */
const LINK_WAIT = 180;

/**
 * How many times a mount will look for the editor and its box before it
 * gives up, and how long it waits between looks — `taskRichEditor.ts`'s own
 * numbers, restated for the identical reason: `import('./editor')`
 * resolving says the module evaluated, not that `window.TasksRichEditor` is
 * there (a failed load resolves too) or that this box is in the document
 * yet.
 */
const LOOKS = 10;
const LOOK_WAIT = 50;

type EditorModule = {
  pickFilesWith(box: Element, fn: ((imagesOnly: boolean) => Promise<File[]>) | null): void;
};

let editorPending: Promise<void> | null = null;
let editorModule: EditorModule | undefined;

/**
 * Load `./editor` once per document, sharing the promise across every
 * mount — `web/richEditor.ts`'s `loadRichEditor()`, restated because this
 * file cannot import that one (see this file's own top docblock).
 *
 * ⚠️ A FAILED LOAD IS FORGOTTEN, NOT MEMOISED, for the identical reason
 * `loadRichEditor()` gives: a deploy renames the hashed chunk, a tab left
 * open 404s on the old one, and the very next mount would succeed against
 * the new bundle — but only if this does not poison every later caller with
 * an already-settled rejection.
 */
function loadEditor(): Promise<void> {
  if (editorPending !== null) {
    return editorPending;
  }

  const attempt: Promise<void> = import('./editor')
    .then((mod) => {
      editorModule = mod;
    })
    .catch((error: unknown) => {
      if (editorPending === attempt) {
        editorPending = null;
      }

      if (typeof console !== 'undefined') {
        console.warn('The rich editor did not load; the next box will try again.', error);
      }
    });

  editorPending = attempt;

  return editorPending;
}

/**
 * Put the editor's chrome into a host element, bind it, and answer with the
 * way to take all of it back.
 */
export function mountRichBox(host: HTMLElement, island: RichBoxIsland, ports: RichBoxPorts = {}): () => void {
  let live = true;
  let timer: number | null = null;
  let asked = 0;
  let wiredBox: HTMLElement | null = null;

  // ⚠️ BUILT ONCE AND NEVER RECONCILED — see `web/richEditor.ts`'s identical
  // note. From here on `web/rich/editor.ts` is the only writer of this
  // subtree.
  drawChrome(host, island.chrome, island.labels);

  function forgetLookUp(): void {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }

    asked += 1;
  }

  function lookUp(box: Element, query: string, length: number): void {
    const mine = (asked += 1);

    // ⚠️ `Promise.resolve().then(...)`, NOT A DIRECT CALL — a port that
    // throws synchronously (rather than rejecting) would otherwise escape
    // this chain's `.catch`, unlike the old `read()` which never threw.
    void Promise.resolve()
      .then(() => ports.links?.(query) ?? Promise.resolve([]))
      .then((groups) => {
        if (mine !== asked || !live) {
          return;
        }

        window.TasksRichEditor?.showLinks(box, groups, length);
      })
      .catch(() => {
        if (mine === asked && live) {
          window.TasksRichEditor?.showLinks(box, [], length);
        }
      });
  }

  function onTaskQuery(event: Event): void {
    const detail = (event as CustomEvent<{ query?: string | null; length?: number }>).detail ?? {};

    forgetLookUp();

    // A null query is the editor saying the caret has left one. The menu is
    // already closed; there is nothing to ask for.
    if (detail.query === null || detail.query === undefined) {
      return;
    }

    const box = document.getElementById(island.boxId);

    if (box === null) {
      return;
    }

    timer = window.setTimeout(() => {
      lookUp(box, detail.query as string, detail.length ?? 1);
    }, LINK_WAIT);
  }

  function onSubtaskEvent(event: Event): void {
    const detail = (event as CustomEvent<{ title?: string }>).detail ?? {};

    ports.subtask?.(detail.title ?? '');
  }

  const onRichUpload = answerUploads((file, image) => ports.upload?.(file, image) ?? Promise.resolve(null));

  function onNativeInput(field: HTMLTextAreaElement): void {
    island.onInput?.(field.value);
  }

  function onNativeCommit(field: HTMLTextAreaElement): void {
    island.onCommit?.(field.value);
  }

  function wireWhenReady(left: number): void {
    // The screen left, or this box was torn down, while the chunk was in the air.
    if (!live) {
      return;
    }

    const editor = window.TasksRichEditor;
    const box = document.getElementById(island.boxId);

    if (editor === undefined || box === null) {
      if (left > 0) {
        window.setTimeout(() => wireWhenReady(left - 1), LOOK_WAIT);

        return;
      }

      if (typeof console !== 'undefined') {
        console.warn(
          'The rich editor never wired this box; it will not answer the toolbar or the @ picker.',
          {
            box: island.boxId,
            editorOnWindow: editor !== undefined,
            boxInDocument: box !== null,
          }
        );
      }

      return;
    }

    wire(editor, box);
  }

  function wire(editor: NonNullable<typeof window.TasksRichEditor>, box: HTMLElement): void {
    // ⚠️ THE BOX, NOT THE HOST — `wire()` closes over what it is handed, and
    // its `input` listener asks the box's own `data-rich-mentions`/
    // `data-rich-tasks` attributes. See `taskRichEditor.ts`'s own note,
    // carried over unchanged, on the one screen (the board) where handing it
    // the host instead left the `@` picker silently dead.
    editor.wire(box);
    wiredBox = box;
    editor.fill(island.boxId, island.seededHtml, island.markdown, island.editable);

    if (ports.people !== undefined) {
      const people = ports.people;

      void people()
        .then((list) => {
          if (live) {
            editor.knowPeople(list);
          }
        })
        .catch(() => {});
    }

    if (ports.links !== undefined) {
      box.addEventListener('tasks:rich-task-query', onTaskQuery);
    }

    if (ports.subtask !== undefined) {
      box.addEventListener('tasks:rich-subtask', onSubtaskEvent);
    }

    if (ports.upload !== undefined) {
      box.addEventListener('tasks:rich-upload', onRichUpload);
    }

    if (ports.pick !== undefined) {
      const pick = ports.pick;

      // ⚠️ KEYED BY `box`, never module-wide — two mounts (the description
      // and the composer, say) each keep their own picker, so tearing one
      // down never clears the other's (finding 5 of the phase-2 review).
      editorModule?.pickFilesWith(box, (imagesOnly) => pick(imagesOnly));
    }

    const field = document.getElementById(island.valueId) as HTMLTextAreaElement | null;

    if (field !== null) {
      // ⚠️ ON `box`, NOT ON `field` — the contenteditable's own `input`
      // bubbles up to it before this runs, so `field.value` is already
      // current. On `field` itself for `change`, because `mirror(input,
      // true)` dispatches it there (`{ bubbles: true }`).
      box.addEventListener('input', () => onNativeInput(field));
      field.addEventListener('change', () => onNativeCommit(field));
    }
  }

  void loadEditor().then(() => wireWhenReady(LOOKS));

  return (): void => {
    live = false;
    forgetLookUp();

    if (ports.pick !== undefined && wiredBox !== null) {
      editorModule?.pickFilesWith(wiredBox, null);
    }

    // ⚠️ BEFORE THE MARKUP GOES, never after — see this file's own top
    // docblock.
    window.TasksRichEditor?.unwire(host);

    // ⚠️ NO `removeEventListener` CALLS HERE, ON PURPOSE — see this file's
    // own top docblock: clearing the markup below is what fires the box's
    // last, unmount-time `change` if the reader was still inside it, and
    // this file's own listeners have to still be attached to catch it.
    host.innerHTML = '';
  };
}
