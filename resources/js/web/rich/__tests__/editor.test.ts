/**
 * The box you type prose into, and the door its vanilla readers come through.
 *
 * ⚠️ PORTED FROM `tests/js/tasks-rich-editor.test.mjs`, QUESTION FOR QUESTION,
 * and that file is gone. It executed `resources/js/app/rich-editor.js` with
 * `new Function("window", "document", source)` against a hand-made window whose
 * `document.body` was `null` — which is how it reached the pure helpers without
 * letting the file bind anything, and also why `fill()` had to be asked of a
 * hand-rolled DOM of four objects with a `closest` that answered one selector.
 *
 * Here jsdom is the document and the markup is the partial's own shape, so
 * `fill()` is asked of real nodes: a real `classList`, a real `innerHTML`, a
 * real `<textarea>` to mirror into. Everything else is the same question.
 *
 * ⚠️ AND FOUR THE OLD HARNESS COULD NOT ASK, all four about the lift itself:
 * that importing the module publishes the whole global from
 * module scope, that every name the two vanilla readers take off it is on it,
 * that a second evaluation does not replace a publisher the document already
 * holds, and that `wire()` is idempotent over the same markup.
 *
 * ⚠️ `toMarkdown()` (and every other name `fill()` reaches for) IS THE REAL
 * `web/rich/text.ts`, NOT A STUB. `fill()` asks it whether the box already
 * says what the server sent, and a stub of that answer is a stub of the exact
 * decision the test is about — the comment form empties the field itself, so
 * the question has to be put to a serialiser that really walks the nodes.
 * `editor.ts` imports it statically now, so importing `editor.ts` below is
 * all it takes; the old `window.TasksRichText` evaluated separately before
 * each test is gone with the global it stood in for.
 */

import { expect, it, vi } from 'vitest';

import notePostItSource from '../../notePostIt/index.ts?raw';
import taskSurfaceSource from '../../app/task/TaskSurface.tsx?raw';
import taskRichEditorSource from '../../app/task/taskRichEditor.ts?raw';
import hostSource from '../host.ts?raw';
import drawerHostSource from '../../app/task/drawerHost.ts?raw';
import editorSource from '../editor.ts?raw';

import { buildRichEditor, type RichEditorSpec } from '../chrome';
import { richLabels } from '../../../ui/app/__tests__/richLabels';
import { withoutComments } from '../../__tests__/sourceText';

import type { MoveLog } from '../editor';
import * as richEditor from '../editor';
import { setBoxUploads } from '../uploads';
import {
  EMOJI,
  carriedFiles,
  clearFiles,
  closeMentions,
  fill,
  filesPending,
  knowPeople,
  liftCheck,
  markdownFromHtml,
  matches,
  mentionLabel,
  mentionQuery,
  moveClaim,
  noteIn,
  openLinks,
  taskQuery,
  unwire,
  wikiQuery,
  wire
} from '../editor';

// ---------------------------------------------------------------- mentions

// ⚠️ `@` only counts at a word boundary. "e@mail.test" is an address, not
// somebody being called — the server's own pattern draws the line in the same
// place, with the same lookbehind.
it('an address is not somebody being mentioned', () => {
  expect(mentionQuery('write to anna@example.test')).toBe(null);
  expect(mentionQuery('ping @anna')).toBe('anna');
  expect(mentionQuery('ping @')).toBe('');
  expect(mentionQuery('(@anna')).toBe('anna');
});

// The query is what has been typed so far, so the list narrows as it grows.
it('the query is the handle so far, and ends at a space', () => {
  expect(mentionQuery('hello @cl')).toBe('cl');
  expect(mentionQuery('hello @cl ')).toBe(null);
  expect(mentionQuery('no mention here')).toBe(null);
});

// ⚠️ NOT `username` ANY MORE. `username` is nullable and editable; `id` and
// `name` are what a mention is built from now (see the mention contract), so
// somebody with no handle must still be offered — dropping them was the
// measured defect: two out of three people on a live workspace had none.
it('knowPeople() keeps somebody who has no username', () => {
  knowPeople([
    { id: 1, name: 'Nika Anglani', username: '' },
    { id: 2, name: 'Bea Conti' },
    // Missing what a mention now needs — dropped, the same way a person
    // missing `username` used to be.
    { id: null, name: 'Nobody', username: 'nobody' }
  ]);

  expect(matches('').map((person) => person.id)).toEqual([1, 2]);
});

// matches() narrows on name for everyone, and on username only for those who
// have one — so the person knowPeople() kept without a handle is still found.
it('matches() finds somebody with no username by their name', () => {
  knowPeople([
    { id: 1, name: 'Nika Anglani' },
    { id: 2, name: 'Bea Conti', username: 'bea' }
  ]);

  const found = matches('nika');

  expect(found.length).toBe(1);
  expect(found[0].id).toBe(1);
});

// ⚠️ NO TRAILING `@`. "Nika Anglani @" reads as a mention that broke, not a
// name with nothing after it — see mentionLabel()'s own note.
it('the option label for somebody with no handle is the name alone', () => {
  expect(mentionLabel({ id: 1, name: 'Nika Anglani', username: '' })).toBe('Nika Anglani');
  expect(mentionLabel({ id: 1, name: 'Nika Anglani' })).toBe('Nika Anglani');
  expect(mentionLabel({ id: 2, name: 'Bea Conti', username: 'bea' })).toBe('Bea Conti @bea');
});

// -------------------------------------------------------------------- fill()

/**
 * The partial's own shape, small enough for `fill()`: the wrapper, the
 * contenteditable inside it, and the hidden field named on the wrapper.
 *
 * ⚠️ REAL NODES, WHICH THE OLD HARNESS COULD NOT AFFORD. It hand-rolled four
 * objects with a `closest` that answered one selector and a `classList.toggle`
 * that did nothing — so "is the box already saying what the server sent?" was
 * put to a serialiser walking a `childNodes` array somebody had typed. Here
 * `web/rich/text.ts` walks the document jsdom built.
 */
function box(): { box: HTMLElement; input: HTMLElement; field: HTMLTextAreaElement } {
  document.body.innerHTML = `
    <div id="box" data-rich data-rich-value="field">
      <div class="tasks-rich-input" data-rich-input contenteditable="true"></div>
    </div>
    <textarea id="field" hidden></textarea>
  `;

  return {
    box: document.getElementById('box') as HTMLElement,
    input: document.querySelector('[data-rich-input]') as HTMLElement,
    field: document.getElementById('field') as HTMLTextAreaElement
  };
}

// ⚠️ THE COMMENT FORM EMPTIES THE FIELD BEFORE CALLING fill(), so the field is
// not the question. Asking it was a real bug: the two matched, the write was
// skipped, and the comment just posted stayed in the composer for the reader to
// send a second time.
it('a box holding a posted comment is cleared even with the field already empty', () => {
  const { input, field } = box();

  input.innerHTML = '<p>Here is the note.</p>';
  field.value = '';

  fill('box', '', '', true);

  expect(input.innerHTML).toBe('');
});

// ⚠️ AND THE OTHER HALF: when the box already says what the server sent, the
// nodes are left alone — writing innerHTML throws the browser's undo stack away,
// and this runs on every drawer render.
it('a box that already says what the server sent is not rewritten', () => {
  const { input, field } = box();

  input.innerHTML = '<p>Chase the venue</p>';
  field.value = 'Chase the venue';

  fill('box', '<p>SOMETHING ELSE</p>', 'Chase the venue', true);

  expect(input.innerHTML).toBe('<p>Chase the venue</p>');
});

// A colleague's edit is the case that legitimately loses the history.
it('a box the server disagrees with is rewritten', () => {
  const { input, field } = box();

  input.innerHTML = '<p>mine</p>';
  field.value = 'mine';

  fill('box', '<p>theirs</p>', 'theirs', true);

  expect(input.innerHTML).toBe('<p>theirs</p>');
});

// ⚠️ AN UNTOUCHED BOX HANDS BACK WHAT IS STORED, so a click in and out writes
// nothing: every reader of the field (`onDescriptionCommit`, a note's autosave,
// a comment's Save) compares it with the stored text. Mirroring the box's own
// spelling posted `_it_` over `*it*`, and — for an HTML block the server strips
// to an empty box — posted EMPTY, deleting the description on the first blur.
it('an untouched box mirrors the stored text on blur, an edit does not', () => {
  const { box: root, input, field } = box();
  const saved: string[] = [];

  wire(root);
  field.addEventListener('change', () => saved.push(field.value));

  fill('box', '', '<div>x</div>', true);
  input.dispatchEvent(new Event('blur'));
  fill('box', '<p><em>it</em></p>', '*it*', true);
  input.dispatchEvent(new Event('blur'));
  input.innerHTML = '<p><em>it</em> more</p>';
  input.dispatchEvent(new Event('blur'));
  // Typed back to what it was filled with: the stored text again.
  input.innerHTML = '<p><em>it</em></p>';
  input.dispatchEvent(new Event('blur'));

  expect(saved).toEqual(['<div>x</div>', '*it*', '_it_ more', '*it*']);
});

// The post-it's box is drawn by the server and never filled: wire() takes its baseline.
it('a box the server drew mirrors its stored text until it is edited', () => {
  const { box: root, input, field } = box();

  input.innerHTML = '';
  field.value = '<div>x</div>';
  wire(root);
  input.dispatchEvent(new Event('blur'));

  expect(field.value).toBe('<div>x</div>');
});

// ── A link to a note, which is the one link with a better answer than a tab ──

// ⚠️ THE FILE'S ONE STABLE LINK TO A NOTE, and nothing looser. Everything
// that writes a note link into prose writes this shape — the `/` picker, a
// mention mail, a pasted address — so matching it is matching a note.
it("only the file's own note link opens a post-it", () => {
  expect(noteIn('/notes/5/open')).toBe(5);
  expect(noteIn('/notes/512/open?from=x')).toBe(512);
  expect(noteIn('/notes/5/open#top')).toBe(5);

  // Not a note: a folder write, a board, a task.
  expect(noteIn('/notes/folders/3/update')).toBe(0);
  expect(noteIn('/notes/5/delete')).toBe(0);
  expect(noteIn('/items/5/open')).toBe(0);
  expect(noteIn('')).toBe(0);
  expect(noteIn(null)).toBe(0);
});

// ⚠️ ANCHORED AT THE FIRST CHARACTER, so a pasted absolute address on somebody
// else's host does not match. A post-it is a fetch to OUR endpoint, and an
// address somebody pasted must never be what chooses the server.
it("a note link somewhere else on the internet is not this file's note", () => {
  expect(noteIn('https://elsewhere.example/notes/5/open')).toBe(0);
  expect(noteIn('//elsewhere.example/tasks/notes/5/open')).toBe(0);
});

// ⚠️ EVERY ROW IS SET ON EVERY OPEN, not only the ones being hidden. The
// popover is ONE element reused for every link in the box, so a row left as the
// last link needed it would offer a post-it of a note this link is not — or
// hide the address of a page.
//
// ⚠️ STILL A SOURCE ASSERTION, AND FOR THE OLD FILE'S OWN REASON:
// `openLinkMenu()` needs a live anchor inside a wired box, a `Range` and the
// popover the partial draws, and what is being pinned is that all THREE rows
// are written on every open — an absence a rendered popover cannot show.
it('the popover is reshaped for a note link and put back for a page', () => {
  expect(editorSource).toMatch(/postit\.hidden = !\(isNote && window\.TasksNotePostIt/);
  expect(editorSource).toMatch(/going\.hidden = false;/);
  expect(editorSource).toMatch(/shown\.hidden = isNote;/);
  // ⚠️ AND Edit link AND Remove link ARE NOT AMONG THEM. They are about the
  // LINK rather than about where it goes, and that question is the same
  // whatever it points at — hiding Remove behind Edit made undoing a note
  // reference two presses, one of them through a door marked Edit.
  expect(editorSource).not.toMatch(/data-rich-link-off'\)[\s\S]{0,80}\.hidden = isNote/);
});

// ── Whose ⌘Z is it ───────────────────────────────────────────────────────
//
// ⚠️ A BLOCK MOVE IS NOT AN `execCommand`, so the browser's undo stack has no
// record of one: before this, ⌘Z after a drag either did nothing or took back
// the edit BEFORE the move and left an order nobody had asked for. The move
// stack answers first, and only while the move is still the newest edit.

/** A log with `moved` moves made at those edit counts. */
function log(edits: number, done: number[] = [], undone: number[] = []): MoveLog {
  return {
    edits,
    done: done.map((at) => ({ at })),
    undone: undone.map((at) => ({ at }))
  };
}

it('a box that has moved nothing hands every undo to the browser', () => {
  expect(moveClaim(log(0), false)).toBe('native');
  expect(moveClaim(log(4), true)).toBe('native');
  expect(moveClaim(null, false)).toBe('native');
});

it('a move is claimed while nothing has been typed since', () => {
  // Four edits, then a move: the move IS the newest thing in the box.
  expect(moveClaim(log(4, [4]), false)).toBe('undo');
});

it('typing after a move hands the key back to the browser', () => {
  // The move happened at 4; a keystroke since makes the browser's step newer.
  expect(moveClaim(log(5, [4]), false)).toBe('native');
});

it('the move is offered again once the typing above it has gone', () => {
  // ⚠️ WHAT THE COUNTDOWN BUYS. A native undo we let through decrements the
  // count, so the stacks interleave rather than one shadowing the other.
  const held = log(5, [4]);

  expect(moveClaim(held, false)).toBe('native');

  held.edits -= 1;

  expect(moveClaim(held, false)).toBe('undo');
});

it('redo is claimed from the undone stack, on the same rule', () => {
  expect(moveClaim(log(2, [], [2]), true)).toBe('redo');
  expect(moveClaim(log(3, [], [2]), true)).toBe('native');
  // And an undo press never reads the redo stack.
  expect(moveClaim(log(2, [], [2]), false)).toBe('native');
});

// ---------------------------------------------------------------- the lift
//
// ⚠️ FOUR QUESTIONS THE OLD HARNESS COULD NOT ASK, and they are the ones the
// port is about. Nothing typechecks the handover to a vanilla reader:
// `resources/js/app` is excluded from this TypeScript program, so
// `task-drawer.js` is read here as TEXT and the names it takes off the global
// are checked against what the module publishes. `note-postit.js` was the
// second such reader and is `web/notePostIt/index.ts` now — it comes through
// a dynamic `import()` rather than the global, which is a different kind of
// claim and is asked as one below rather than folded into the scan.

/**
 * The roster, stated. Eighteen names.
 *
 * ⚠️ SPELT OUT RATHER THAN COUNTED. A count passes while two names swap; the
 * list is what a caller — here, in `seams.ts`, or in a vanilla module nothing
 * typechecks — is entitled to find.
 */
const ROSTER = [
  'EMOJI',
  'clearFiles',
  'closeMenu',
  'files',
  'filesPending',
  'fill',
  'format',
  'knowPeople',
  'markdownFromHtml',
  'matches',
  'mentionLabel',
  'mentionQuery',
  'moveClaim',
  'noteIn',
  'showLinks',
  'taskQuery',
  'unwire',
  'wikiQuery',
  'wire'
];

it('importing the module publishes the whole global, from module scope', () => {
  const published = window.TasksRichEditor;

  expect(published).toBeTypeOf('object');
  expect(Object.keys(published as object).sort()).toEqual([...ROSTER].sort());
  expect(published?.fill).toBe(fill);
  expect(published?.format).toBe(richEditor.format);
  expect(published?.wire).toBe(wire);
  expect(published?.unwire).toBe(unwire);
  expect(published?.moveClaim).toBe(moveClaim);
  expect(published?.noteIn).toBe(noteIn);
  expect(published?.knowPeople).toBe(knowPeople);
  expect(published?.matches).toBe(matches);
  expect(published?.mentionLabel).toBe(mentionLabel);
  expect(published?.mentionQuery).toBe(mentionQuery);
  expect(published?.taskQuery).toBe(taskQuery);
  expect(published?.wikiQuery).toBe(wikiQuery);
  expect(published?.markdownFromHtml).toBe(markdownFromHtml);
  // ⚠️ TWO NAMES THE CALL SITES USE, NOT THE FUNCTIONS' OWN. `showLinks` is
  // `openLinks` and `closeMenu` is `closeMentions`; the identity is what says
  // the alias is an alias rather than a second implementation.
  expect(published?.showLinks).toBe(openLinks);
  expect(published?.closeMenu).toBe(closeMentions);
  expect(published?.files).toBe(carriedFiles);
  expect(published?.filesPending).toBe(filesPending);
  expect(published?.clearFiles).toBe(clearFiles);
  expect(published?.EMOJI).toBe(EMOJI);
});

// ⚠️ `resources/js/app/task-drawer.js` USED TO BE SCANNED HERE, ALONE — a
// `?raw` import of a file this round deletes, which turns a narrowed
// assertion into a build error the moment the file goes: the whole suite
// stops loading, silently, and every other question in it stops being
// asked with nothing going red. Its seven-name reading of
// `window.TasksRichEditor` (`EMOJI, clearFiles, files, filesPending, fill,
// knowPeople, showLinks`, all past its own dead `:868` guard) is read LIVE
// today by three files: `resources/js/web/app/task/TaskSurface.tsx`
// (`.EMOJI` via a local `editor` binding, `.fill`/`.filesPending`/`.files`/
// `.clearFiles` via `richEditor()?.X(`), `resources/js/web/app/task/
// taskRichEditor.ts` (nothing of its own since phase 2 of
// `dev-docs/2026-09-23-rich-editor-on-every-client.md` moved its wiring
// out — kept in the scan so a future call site there is still caught), and
// `web/rich/host.ts`, that wiring's new home, which cannot call
// `richEditor()` (it imports nothing but `./chrome`, its own top docblock)
// and reads `window.TasksRichEditor?.X(` directly instead — a third
// spelling, not a swap of the other two, because `host.ts`'s own `wire()`
// closes over the seam under a local `editor` parameter too and so matches
// the SECOND pattern already, for `wire`/`fill`/`knowPeople`.
/**
 * The two live readers' code, with their prose taken off.
 *
 * ⚠️ THIS WAS A LOCAL RE-IMPLEMENTATION UNTIL THE SHARED HELPER WAS FIXED.
 * `withoutComments()` used to strip block comments BEFORE dropping `//`
 * lines, so a `//` line naming a path that ends in a doubled star handed it a
 * block opener and everything up to the next terminator vanished — which ate
 * both `richEditor()?.showLinks(...)` call sites in `taskRichEditor.ts` and
 * left this very scan agreeing with a file full of holes. The order is
 * corrected in `web/__tests__/sourceText.ts` and guarded by its own suite, so
 * the workaround that used to live here is gone rather than kept beside the
 * repair.
 *
 * @param source The module, as a `?raw` import.
 * @returns The same text with its comments off.
 */
function readerText(source: string): string {
  return withoutComments(source);
}

it('every member the live React readers take off it is published', () => {
  const taken = new Set<string>();

  // Two spellings of the same seam: a direct `richEditor()?.X(` call, and a
  // call or property read through a local `editor` binding (`editor.X(` /
  // `editor?.X`) — `taskRichEditor.ts` closes over the seam's own return
  // value under that name, and `TaskSurface.tsx` does the same for `EMOJI`
  // alone (`:731`'s `editor?.EMOJI`, a property read, never a call).
  const CALL_PATTERNS = [
    /\brichEditor\(\)\?\.([A-Za-z_$][\w$]*)\(/g,
    /\beditor\??\.([A-Za-z_$][\w$]*)/g,
    // `web/rich/host.ts`'s own spelling — it cannot call `richEditor()`
    // (its own top docblock: it imports nothing but `./chrome`), so it
    // reads `window.TasksRichEditor?.X(` directly.
    /\bwindow\.TasksRichEditor\?\.([A-Za-z_$][\w$]*)\(/g
  ];

  for (const source of [taskSurfaceSource, taskRichEditorSource, hostSource, drawerHostSource]) {
    const text = readerText(source);

    for (const pattern of CALL_PATTERNS) {
      for (const found of text.matchAll(pattern)) {
        taken.add(found[1]);
      }
    }
  }

  // ⚠️ THE PREMISE. A regex that matched nothing would make the loop below
  // assert over an empty set and pass over a global that published nothing.
  //
  // ⚠️ NINE NAMES NOW, NOT SEVEN — AND NOT A NARROWING. `wire`/`unwire` were
  // guarded here before only by `note-postit.js`'s import of this module
  // (the test below, unrelated to this one); dropping this list back to
  // seven by carving `wire`/`unwire` back out, now that the live readers
  // scanned above genuinely call `editor.wire(box)` and
  // `richEditor()?.unwire(host)` too, would be exactly the kind of
  // convenient shrink this suite's own history warns against. The scan is
  // generic over the call SHAPE, not a hand-picked name list, so it reports
  // what these two files actually take off the seam.
  expect([...taken].sort()).toEqual([
    'EMOJI',
    'clearFiles',
    'files',
    'filesPending',
    'fill',
    'knowPeople',
    'showLinks',
    'unwire',
    'wire'
  ]);

  for (const name of taken) {
    expect(ROSTER).toContain(name);
  }
});

it('the post-it reaches the editor only through the dispatcher', () => {
  // The post-it used to import this module and call `wire`/`unwire` on it. It
  // now mounts through `editorBox` (P2, c8b79d95), which picks the engine; a
  // direct import here would load the old editor beside a prose box.
  expect(notePostItSource).toMatch(/from '\.\.\/editorBox'/);
  expect(notePostItSource).toMatch(/mountEditorBox\(/);
  expect(notePostItSource).not.toMatch(/import\('\.\.\/rich\/editor'\)/);
  expect(notePostItSource).not.toMatch(/from '\.\.\/rich\/editor'/);
});

/**
 * ⚠️ THE SCRIPT'S OWN ONCE-PER-DOCUMENT GUARD, ASKED AS BEHAVIOUR.
 * `tests/js/tasks-note-postit.test.mjs` (gone with the module it loaded) used
 * to read this file for the literal
 * `if (window.TasksRichEditor) { return; }` — which is a sentence a module does
 * not have, exactly as `web/liveSave.ts` no longer has one. The rule it stood
 * for is still a rule: a document that already holds a publisher of this name
 * keeps it, rather than being handed a second object whose closures are not the
 * ones the first `wire()` used.
 */
it('refuses to replace a copy the document already holds', async () => {
  const mine = { fill: () => {} };

  vi.resetModules();
  (window as unknown as { TasksRichEditor: unknown }).TasksRichEditor = mine;

  await import('../editor');

  expect(window.TasksRichEditor).toBe(mine);
});

// ⚠️ `wire()` IS IDEMPOTENT, and `data-rich-wired` is how. Every caller relies
// on it: the module sweeps `[data-rich]` as it evaluates,
// `web/notePostIt/index.ts` wires a drawn box by hand, and `taskRichEditor.ts`
// wires an injected one —
// so the same markup is routinely offered twice and must not collect two sets
// of listeners.
it('wiring the same box twice binds it once', () => {
  const { box: wrapper, input } = box();

  wire(wrapper);

  expect(input.getAttribute('data-rich-wired')).toBe('1');

  const bound = vi.spyOn(input, 'addEventListener');

  wire(wrapper);

  expect(bound).not.toHaveBeenCalled();
});

// ── aria-expanded, which three controls never told the truth about ──

/**
 * ⚠️ A PRE-EXISTING DEFECT, FIXED ON THE WAY — and the reason no test could
 * have caught it before is that nothing in this repo ever rendered the real
 * chrome. `aria-expanded` was written in one place only, `showPopover()`,
 * which resolves its opener through `panel.parentNode`. That reaches the `A`
 * button (a sibling of `[data-rich-pop]` inside `.tasks-rich-pop-wrap`) and
 * nothing else: the bar's `+`, the margin's `+` and the emoji button all open
 * panels that are children of the BOX, so all three stayed `"false"` for the
 * life of the page while the panel they name stood open.
 *
 * ⚠️ AND THE FIXTURE IS THE REAL CHROME, not this file's two-line stub —
 * `buildRichEditor()` draws exactly what `rich-editor.blade.php` drew, so the
 * question is put to the markup the product ships.
 */
function chrome(spec: Partial<RichEditorSpec> = {}): HTMLElement {
  document.body.innerHTML = '';

  const built = buildRichEditor(
    {
      box: 'aria-box',
      value: 'aria-field',
      placeholder: 'p',
      label: 'l',
      mentions: true,
      taskLinks: true,
      compact: true,
      ...spec
    },
    richLabels()
  );

  document.body.appendChild(built);

  const field = document.createElement('textarea');

  field.id = 'aria-field';
  field.hidden = true;
  document.body.appendChild(field);

  return built;
}

it('routes bold, italic and underline shortcuts through the toolbar action', () => {
  const wrapper = chrome();
  const input = wrapper.querySelector<HTMLElement>('[data-rich-input]')!;
  const original = Object.getOwnPropertyDescriptor(document, 'execCommand');
  const commands: string[] = [];
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (command: string) => { commands.push(command); return true; },
  });

  try {
    wire(wrapper);
    input.focus();
    for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
      for (const [key, command] of [['b', 'bold'], ['i', 'italic'], ['u', 'underline']]) {
        const event = new KeyboardEvent('keydown', { key, ...modifier, bubbles: true, cancelable: true });
        input.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(commands.slice(-2)).toEqual(['styleWithCSS', command]);
      }
    }
  } finally {
    unwire(wrapper);
    if (original) Object.defineProperty(document, 'execCommand', original);
    else delete (document as Partial<Document>).execCommand;
  }
});

it('the native menu action formats a heading through the editor and mirrors its field', () => {
  const wrapper = chrome();
  const input = wrapper.querySelector<HTMLElement>('[data-rich-input]')!;
  const field = document.getElementById('aria-field') as HTMLTextAreaElement;
  input.innerHTML = '<p>Agenda</p>';
  field.value = 'Agenda';
  const original = Object.getOwnPropertyDescriptor(document, 'execCommand');
  const commands: string[] = [];
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (command: string, _ui: boolean, value: string) => { commands.push(`${command}:${value}`); return true; },
  });

  try {
    wire(wrapper);
    input.focus();
    richEditor.format(input, 'h2');
    expect(commands).toContain('formatBlock:<h2>');
    expect(field.value).toBe('Agenda');
  } finally {
    unwire(wrapper);
    if (original) Object.defineProperty(document, 'execCommand', original);
    else delete (document as Partial<Document>).execCommand;
  }
});

it("the bar's + says the / menu is open while it is open", () => {
  const wrapper = chrome();
  const plus = wrapper.querySelector('[data-rich-insert]') as HTMLElement;

  expect(plus.getAttribute('aria-expanded')).toBe('false');

  // `openLinks()` ends by re-running `openInsert()`, which is the one path
  // into the menu this module exports.
  openLinks(wrapper, [], 1);

  expect((wrapper.querySelector('[data-rich-menu]') as HTMLElement).hidden).toBe(false);
  expect(plus.getAttribute('aria-expanded')).toBe('true');
});

it("and says it is shut again the moment nothing matches", () => {
  const wrapper = chrome();
  const plus = wrapper.querySelector('[data-rich-insert]') as HTMLElement;

  openLinks(wrapper, [], 1);
  expect(plus.getAttribute('aria-expanded')).toBe('true');

  // A query matching no block and no task closes the menu outright.
  wrapper.setAttribute('data-rich-slash-query', 'zzzzzz');
  openLinks(wrapper, [], 7);

  expect((wrapper.querySelector('[data-rich-menu]') as HTMLElement).hidden).toBe(true);
  expect(plus.getAttribute('aria-expanded')).toBe('false');
});

// ⚠️ THE MENU'S FILTER REWRITES `hidden` ON EVERY KEYSTROKE, so a file row hidden by hand would come back
// at the next letter and the arrow keys could land on a row that does nothing.
it("a box whose files are switched off keeps the / menu's Image out of the filter and the walk", () => {
  const wrapper = chrome({ uploads: true });
  const image = () => wrapper.querySelector('[data-insert-pick="image"]') as HTMLElement;

  setBoxUploads(wrapper, false);
  expect(wrapper.hasAttribute('data-rich-uploads')).toBe(false);
  expect((wrapper.querySelector('[data-rich-attach]') as HTMLElement).style.display).toBe('none');

  for (const query of ['', 'ima', 'i']) {
    wrapper.setAttribute('data-rich-slash-query', query);
    openLinks(wrapper, [], query.length + 1);
    expect(image().hidden, `query "${query}"`).toBe(true);
  }

  setBoxUploads(wrapper, true);
  openLinks(wrapper, [], 1);
  expect(image().hidden).toBe(false);
  expect((wrapper.querySelector('[data-rich-attach]') as HTMLElement).style.display).toBe('');
});

// The margin's `+` is the same control with a different address, and it is the
// one a note reader actually presses.
it("the margin's + tracks the same menu", () => {
  const wrapper = chrome({ bubble: true, compact: false });
  const plus = wrapper.querySelector('[data-rich-plus]') as HTMLElement;

  expect(plus.getAttribute('aria-expanded')).toBe('false');

  openLinks(wrapper, [], 1);

  expect(plus.getAttribute('aria-expanded')).toBe('true');
});

it('the emoji button says its grid is open', () => {
  const wrapper = chrome();
  const emoji = wrapper.querySelector('[data-rich-emoji]') as HTMLElement;

  wire(wrapper);

  expect(emoji.getAttribute('aria-expanded')).toBe('false');

  emoji.click();

  expect((wrapper.querySelector('[data-rich-emoji-grid]') as HTMLElement).hidden).toBe(false);
  expect(emoji.getAttribute('aria-expanded')).toBe('true');

  // A press outside the box is what puts every panel away.
  document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

  expect((wrapper.querySelector('[data-rich-emoji-grid]') as HTMLElement).hidden).toBe(true);
  expect(emoji.getAttribute('aria-expanded')).toBe('false');
});

// ── tasks:rich-popout — DEFECT 1, the description band's own overflow signal ──

/**
 * ⚠️ FIXER ROUND — DEFECT 1. `TaskDetailView.tsx`'s own top docblock names
 * the hazard: react-native-web's base `View` makes every section in the
 * detail column its own stacking context, so a section drawn AFTER the
 * description paints over the `/` menu (or the emoji grid, or the link
 * panel/popover) the instant one of them grows past the description band's
 * own bottom edge — regardless of the popover's own `zIndex`. Tier A
 * (`TaskDetailView.tsx`) cannot hear a DOM event itself, so `TaskRichBox.tsx`
 * (Tier B) listens for this bubbling event and forwards it as a prop. These
 * tests prove the DISPATCH alone — `TaskRichBox.test.tsx` proves the
 * forwarding, and `TaskDetailView.test.tsx` proves the style it drives.
 */
it('tasks:rich-popout fires true when the / menu opens and false when it shuts', () => {
  const wrapper = chrome({ compact: false });
  const heard: boolean[] = [];

  wrapper.addEventListener('tasks:rich-popout', (event) => {
    heard.push((event as CustomEvent<{ open: boolean }>).detail.open);
  });

  // `openLinks()` ends by re-running `openInsert()` — the same path the
  // aria-expanded test above drives, with no `wire()` needed for it either.
  openLinks(wrapper, [], 1);

  // Red-making edit: drop `insertOpen` from `syncExpanded()`'s dispatched
  // `open` expression.
  expect(heard[heard.length - 1]).toBe(true);

  // A query matching nothing closes the menu outright.
  wrapper.setAttribute('data-rich-slash-query', 'zzzzzz');
  openLinks(wrapper, [], 7);

  expect(heard[heard.length - 1]).toBe(false);
});

it('tasks:rich-popout fires true when the emoji grid opens and false once a press outside shuts every panel', () => {
  // ⚠️ THE DEFAULT (COMPACT) CHROME, NOT `{ compact: false }` — `chrome.ts`'s
  // `drawBar()` only ever draws `[data-rich-emoji]` behind the compact bar's
  // collapsed corner (search "FORMATTING BEHIND ONE BUTTON"); a non-compact
  // bar reaches the SAME `openEmoji()`/`closeEmoji()` only through the `/`
  // menu's own Emoji item, never a dedicated button. `openEmoji()`,
  // `closeEmoji()` and `syncExpanded()` do not know or care which chrome
  // opened them, so this matches the pre-existing "the emoji button says its
  // grid is open" test's own chrome just above rather than proving anything
  // description-specific.
  const wrapper = chrome();
  const emoji = wrapper.querySelector('[data-rich-emoji]') as HTMLElement;

  wire(wrapper);

  const heard: boolean[] = [];

  wrapper.addEventListener('tasks:rich-popout', (event) => {
    heard.push((event as CustomEvent<{ open: boolean }>).detail.open);
  });

  emoji.click();

  // Red-making edit: drop `emojiOpen` from `syncExpanded()`'s dispatched
  // `open` expression.
  expect(heard[heard.length - 1]).toBe(true);

  document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

  expect(heard[heard.length - 1]).toBe(false);
});

/**
 * ⚠️ THE FINDING THIS ROUND'S OWN INVESTIGATION TURNED UP: the link panel
 * and the link-menu popover are placed by the exact same `placeMenu()` the
 * `/` menu and the emoji grid use above — caret- or rect-anchored,
 * preferring BELOW — so they can overflow the description band the same
 * way, and `syncExpanded()` was extended to count them. The other four of
 * the eight absolutely-positioned panels a rich box can carry
 * (`.tasks-rich-pop`, `.tasks-rich-bubble`, `.tasks-rich-plus`,
 * `.tasks-rich-move`) are never built for a bar-shaped, non-`bubble` box —
 * see `syncExpanded()`'s own docblock — which is what the description
 * always is, so there is nothing of theirs to prove here.
 */
it('tasks:rich-popout fires true when the link panel opens and false once Escape cancels it', () => {
  const wrapper = chrome({ compact: false });
  const input = wrapper.querySelector('[data-rich-input]') as HTMLElement;

  wire(wrapper);

  input.innerHTML = '<p>Chase the venue</p>';

  const words = input.querySelector('p')!.firstChild as Text;
  const range = document.createRange();

  range.setStart(words, 0);
  range.collapse(true);

  const selection = window.getSelection()!;

  selection.removeAllRanges();
  selection.addRange(range);

  const heard: boolean[] = [];

  wrapper.addEventListener('tasks:rich-popout', (event) => {
    heard.push((event as CustomEvent<{ open: boolean }>).detail.open);
  });

  (wrapper.querySelector('[data-rich-do="link"]') as HTMLElement).click();

  expect((wrapper.querySelector('[data-rich-link]') as HTMLElement).hidden).toBe(false);
  // Red-making edit: drop `linkOpen` from `syncExpanded()`'s dispatched
  // `open` expression.
  expect(heard[heard.length - 1]).toBe(true);

  // ⚠️ ESCAPE, NOT A PRESS OUTSIDE — deliberately. `closeLink()` is called
  // ALONE here (the box's own `keydown` handler, gated on `target.closest(
  // '[data-rich-link]')`), with no `closeLinkMenu()` call riding along
  // behind it the way `dismissPanels()` always pairs the two: an outside
  // press would still pass even with `closeLink()`'s OWN new `syncExpanded()`
  // call deleted, because `dismissPanels()`'s later `closeLinkMenu(box)`
  // recomputes and dispatches anyway — confirmed by actually deleting that
  // line and watching THIS assertion stay green while this one reds.
  const url = wrapper.querySelector('[data-rich-link-url]') as HTMLElement;

  url.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

  expect((wrapper.querySelector('[data-rich-link]') as HTMLElement).hidden).toBe(true);
  expect(heard[heard.length - 1]).toBe(false);
});

it('tasks:rich-popout fires true when a press on an existing link opens its popover, false once shut', () => {
  const wrapper = chrome({ compact: false });
  const input = wrapper.querySelector('[data-rich-input]') as HTMLElement;

  wire(wrapper);

  input.innerHTML = '<p><a href="https://example.test">Example</a></p>';

  const heard: boolean[] = [];

  wrapper.addEventListener('tasks:rich-popout', (event) => {
    heard.push((event as CustomEvent<{ open: boolean }>).detail.open);
  });

  (input.querySelector('a') as HTMLElement).click();

  expect((wrapper.querySelector('[data-rich-link-menu]') as HTMLElement).hidden).toBe(false);
  // Red-making edit: drop `linkMenuOpen` from `syncExpanded()`'s dispatched
  // `open` expression.
  expect(heard[heard.length - 1]).toBe(true);

  document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

  expect((wrapper.querySelector('[data-rich-link-menu]') as HTMLElement).hidden).toBe(true);
  expect(heard[heard.length - 1]).toBe(false);
});

it('a link to a note offers both Open in new tab and Open as post-it, relative or same-origin', () => {
  window.TasksNotePostIt = { tooNarrow: () => false, beingEdited: () => false, show: () => {} };

  const wrapper = chrome({ compact: false });
  const input = wrapper.querySelector('[data-rich-input]') as HTMLElement;

  wire(wrapper);

  input.innerHTML = '<p><a href="/notes/5/open">A</a><a href="' + location.origin + '/notes/6/open">B</a></p>';

  for (const a of Array.from(input.querySelectorAll('a'))) {
    (a as HTMLElement).click();

    expect((wrapper.querySelector('[data-rich-link-postit]') as HTMLElement).hidden).toBe(false);
    expect((wrapper.querySelector('[data-rich-link-go]') as HTMLElement).hidden).toBe(false);
  }

  delete window.TasksNotePostIt;
});

/**
 * ⚠️ THE FIFTH PANEL, AND IT IS ASKED DIFFERENTLY FROM THE OTHER FOUR.
 * `openMentions()` BUILDS `[data-mention-menu]` and `closeMentions()`
 * REMOVES it, where the `/` menu, the emoji grid and the two link panels
 * are each one element toggled by `.hidden` — so `syncExpanded()` asks
 * whether the node is PRESENT here, not whether it is visible. It reaches
 * the same `placeMenu()` as the rest, so it overflows the description band
 * the same way; wiring the other four and not this one would have left `@`
 * doing the exact thing `/` had just been fixed for.
 */
it('tasks:rich-popout fires true when the @ picker opens and false once it goes', () => {
  const wrapper = chrome({ compact: false, mentions: true });
  const input = wrapper.querySelector('[data-rich-input]') as HTMLElement;

  wire(wrapper);
  knowPeople([{ id: 7, name: 'Bea Fox', username: 'bea' }]);

  const heard: boolean[] = [];

  wrapper.addEventListener('tasks:rich-popout', (event) => {
    heard.push((event as CustomEvent<{ open: boolean }>).detail.open);
  });

  // The picker is opened from the `input` handler, off the text BEFORE a
  // collapsed caret — see that handler's own `mentionQuery(before)`.
  input.innerHTML = '<p>@be</p>';

  const text = (input.querySelector('p') as HTMLElement).firstChild as Text;
  const range = document.createRange();

  range.setStart(text, 3);
  range.collapse(true);

  const selection = window.getSelection()!;

  selection.removeAllRanges();
  selection.addRange(range);

  input.dispatchEvent(new Event('input', { bubbles: true }));

  expect(wrapper.querySelector('[data-mention-menu]')).not.toBeNull();
  // Red-making edit: drop `mentionsOpen` from `syncExpanded()`'s dispatched
  // `open` expression, or the `syncExpanded(box)` call at the foot of
  // `openMentions()`.
  expect(heard[heard.length - 1]).toBe(true);

  closeMentions(wrapper);

  expect(wrapper.querySelector('[data-mention-menu]')).toBeNull();
  // Red-making edit: drop the `syncExpanded(box)` call in `closeMentions()`.
  expect(heard[heard.length - 1]).toBe(false);
});

// ── putCheck() — DEFECT 2, the caret gap after a freshly-made checkbox ──

/**
 * ⚠️ jsdom HAS NO `document.execCommand` AT ALL — not even a no-op stub;
 * calling it throws `TypeError: document.execCommand is not a function`
 * (confirmed against this project's own installed jsdom). `insertHtml()`
 * — and so `putCheck()` — cannot run for real here without this. It
 * polyfills exactly the one command `putCheck()` issues, `insertHTML`, as a
 * plain DOM insertion at the current collapsed selection: the same thing a
 * real browser's own command does at a collapsed range. It does not attempt
 * `insertUnorderedList` or any other command, which is why every test below
 * starts with the caret ALREADY inside a `<li>` — `checkRule()`'s own
 * `itemForCheck()` then never has to reach for one.
 *
 * ⚠️ AND THE CARET'S PIXEL POSITION IS STILL NOT ASKED HERE, even with this
 * polyfill in place. jsdom's CSSOM discards the `margin-right`/NBSP-width
 * arithmetic entirely, and a collapsed Range between two elements reports
 * no client rects whether or not the defect is present — see this suite's
 * own top note on why that assertion belongs to a browser pass, not jsdom.
 * The tests below assert the DOM SHAPE `putCheck()` leaves behind instead:
 * a checkbox, then (only for an item with nothing else in it) one NBSP
 * text node — which is the one part of this defect jsdom can actually see.
 */
function stubInsertHtml(wrapLikeChrome = false): void {
  document.execCommand = function (command: string, _ui?: boolean, value?: string): boolean {
    if (command === 'styleWithCSS') {
      return true;
    }

    if (command !== 'insertHTML') {
      return false;
    }

    // ⚠️ THE ONE THING A REAL BROWSER DOES THAT THIS STUB OTHERWISE WILL
    // NOT. Chrome can return an `insertHTML` of more than one node wrapped
    // in a `<span style="font-size: …">` — observed in a browser while
    // defect 2 was being fixed. Opt-in, because every other test here wants
    // the plain insertion; the one test that asks for it is the only way to
    // reach `liftCheck()` through `putCheck()` rather than by calling it.
    if (wrapLikeChrome) {
      value = '<span style="font-size: 13.44px;">' + String(value == null ? '' : value) + '</span>';
    }

    const selection = window.getSelection();

    if (!selection || selection.rangeCount === 0) {
      return false;
    }

    const range = selection.getRangeAt(0);

    range.deleteContents();

    const fragment = range.createContextualFragment(String(value == null ? '' : value));
    const lastNode = fragment.lastChild;

    range.insertNode(fragment);

    if (lastNode) {
      range.setStartAfter(lastNode);
      range.collapse(true);
      selection.removeAllRanges();
      selection.addRange(range);
    }

    return true;
  } as typeof document.execCommand;
}

it('ticking an empty line from the bar leaves a checkbox then one NBSP text node, never a bare checkbox', () => {
  const wrapper = chrome({ compact: false });
  const input = wrapper.querySelector('[data-rich-input]') as HTMLElement;

  wire(wrapper);
  stubInsertHtml();

  input.innerHTML = '<ul><li id="target"><br></li></ul>';

  const item = document.getElementById('target') as HTMLElement;

  // \u26A0\uFE0F FOCUSED BEFORE THE SELECTION IS SET, NOT AFTER. `run()` calls
  // `input.focus()` on every press, and jsdom \u2014 unlike a real browser \u2014
  // collapses the current Selection to the newly-focused element's own
  // start whenever the active element actually CHANGES; focusing an
  // element that is ALREADY active leaves the selection alone. Doing this
  // the other way round (select, then focus) proved the click had done
  // nothing at all \u2014 jsdom had already thrown the caret away before
  // `toggleCheck()` ever asked where it was.
  input.focus();

  const range = document.createRange();

  range.setStart(item, 0);
  range.collapse(true);

  const selection = window.getSelection()!;

  selection.removeAllRanges();
  selection.addRange(range);

  (wrapper.querySelector('[data-rich-do="checklist"]') as HTMLElement).click();

  // Red-making edit: drop the `(wasEmpty ? '\u00A0' : '')` tail from
  // `putCheck()`'s `insertHtml()` call — the message becomes "expected 2
  // to be greater than or equal to 2" only on the SECOND assertion below,
  // because `<li><input></li>` still has an input as its first child; the
  // text-node checks are what actually catch it.
  expect(item.childNodes.length).toBeGreaterThanOrEqual(2);
  expect(item.childNodes[0].nodeName.toLowerCase()).toBe('input');
  expect(item.childNodes[1].nodeType).toBe(Node.TEXT_NODE);
  expect(item.childNodes[1].textContent).toBe('\u00A0');
});

it('ticking a line that already reads "buy milk" gains no stray space before the words', () => {
  const wrapper = chrome({ compact: false });
  const input = wrapper.querySelector('[data-rich-input]') as HTMLElement;

  wire(wrapper);
  stubInsertHtml();

  input.innerHTML = '<ul><li id="target">buy milk</li></ul>';

  const item = document.getElementById('target') as HTMLElement;

  // ⚠️ FOCUSED BEFORE THE SELECTION IS SET — see the sibling test just
  // above for why the order matters in jsdom.
  input.focus();

  const range = document.createRange();

  range.setStart(item, 0);
  range.collapse(true);

  const selection = window.getSelection()!;

  selection.removeAllRanges();
  selection.addRange(range);

  (wrapper.querySelector('[data-rich-do="checklist"]') as HTMLElement).click();

  // Red-making edit: make `wasEmpty` unconditionally `true` in `putCheck()`.
  expect(item.childNodes.length).toBe(2);
  expect(item.childNodes[0].nodeName.toLowerCase()).toBe('input');
  expect(item.childNodes[1].textContent).toBe('buy milk');
});

/**
 * ⚠️ THE ONE PART OF DEFECT 2 THAT IS NOT ABOUT THE CARET, AND IT IS ASKED
 * THROUGH `putCheck()` ON PURPOSE. A real Chrome `insertHTML` of more than
 * one node can come back wrapped in a `<span style="font-size: …">`. That
 * is not cosmetic: `text.ts`'s `checkbox()` filters the item's DIRECT
 * children for the box, so a wrapped one saves as a plain bullet with the
 * checklist gone, and `pruneChecks()` deletes any checkbox whose parent is
 * not an `li` outright.
 *
 * ⚠️ AN EARLIER VERSION OF THIS TEST CALLED `liftCheck()` DIRECTLY AND WAS
 * WORTHLESS. Removing the `liftCheck(item)` call from `putCheck()` left it
 * green — it proved the helper worked and nothing about whether anything
 * reached it. It drives the real press now, with the stub imitating the
 * wrap, and that mutation reds it.
 */
it('a checkbox the browser wrapped in a span is lifted back to the item itself', () => {
  stubInsertHtml(true);

  const wrapper = chrome({ compact: false });
  const input = wrapper.querySelector('[data-rich-input]') as HTMLElement;

  wire(wrapper);

  input.innerHTML = '<ul><li id="wrapped">buy milk</li></ul>';

  const item = document.getElementById('wrapped') as HTMLElement;

  // ⚠️ FOCUSED BEFORE THE SELECTION IS SET, the same ordering the two
  // tests above depend on in jsdom.
  input.focus();

  const range = document.createRange();

  range.setStart(item, 0);
  range.collapse(true);

  const selection = window.getSelection()!;

  selection.removeAllRanges();
  selection.addRange(range);

  (wrapper.querySelector('[data-rich-do="checklist"]') as HTMLElement).click();

  const made = input.querySelector('li') as HTMLElement;

  expect(made.querySelector('span')).toBeNull();
  expect(made.childNodes[0].nodeName).toBe('INPUT');
  expect(made.textContent).toBe('buy milk');
});

/**
 * ⚠️ ENTER IN A CHECKLIST, AS A PHONE SENDS IT. A touch keyboard's Return
 * reaches the page as `beforeinput`/`input` `insertParagraph` with no
 * `keydown` Enter at all (Android: `Unidentified`/229), so a handler on the
 * key left every new line of a checklist a plain bullet on the phone. Each
 * test plays the event sequence and the DOM the browser writes between the
 * two events; `desktop` puts the `keydown` Enter a desktop browser also sends
 * in front, which must not mark anything twice.
 */
function checklistBox(html: string): { input: HTMLElement; caret: (node: Node, offset: number) => void } {
  const wrapper = chrome({ compact: false });
  const input = wrapper.querySelector('[data-rich-input]') as HTMLElement;

  wire(wrapper);
  stubInsertHtml();
  input.innerHTML = html;
  input.focus();

  const caret = (node: Node, offset: number): void => {
    const range = document.createRange();

    range.setStart(node, offset);
    range.collapse(true);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  };

  return { input, caret };
}

async function paragraph(input: HTMLElement, desktop: boolean, browser: () => void): Promise<void> {
  if (desktop) {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  }

  input.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertParagraph', bubbles: true, cancelable: true }));
  browser();
  input.dispatchEvent(new InputEvent('input', { inputType: 'insertParagraph', bubbles: true }));
  await new Promise((done) => setTimeout(done, 0));
}

const boxes = (li: Element): number => Array.prototype.filter.call(li.childNodes, (n: Node) => n.nodeName === 'INPUT').length;

for (const desktop of [false, true]) {
  const how = desktop ? 'keydown Enter then insertParagraph' : 'insertParagraph with no keydown (touch)';

  // Red-making edit: listen for `keydown` Enter again instead of `beforeinput`
  // (the touch half reds); drop `had.indexOf(made) !== -1` (the plain bullet
  // gains a box).
  it(`Enter at the end of a checklist line opens a checked line, once — ${how}`, async () => {
    const { input, caret } = checklistBox('<ul><li id="a"><input type="checkbox"> buy milk</li><li id="plain">bread</li></ul>');
    const a = document.getElementById('a')!;

    caret(a.lastChild!, a.lastChild!.textContent!.length);

    await paragraph(input, desktop, () => {
      const made = document.createElement('li');

      made.id = 'made';
      made.appendChild(document.createElement('br'));
      a.after(made);
      caret(made, 0);
    });

    expect(boxes(document.getElementById('made')!)).toBe(1);
    expect(boxes(a)).toBe(1);
    expect(boxes(document.getElementById('plain')!)).toBe(0);
  });

  it(`Enter in the middle of a checklist line checks the half that moved down, once — ${how}`, async () => {
    const { input, caret } = checklistBox('<ul><li id="a"><input type="checkbox"> buy milk</li></ul>');
    const a = document.getElementById('a')!;
    const text = a.lastChild as Text;

    caret(text, 4);

    await paragraph(input, desktop, () => {
      const made = document.createElement('li');

      made.id = 'made';
      made.appendChild(text.splitText(4));
      a.after(made);
      caret(made.firstChild!, 0);
    });

    const made = document.getElementById('made')!;

    expect(boxes(a)).toBe(1);
    expect(boxes(made)).toBe(1);
    expect(made.textContent!.trim()).toBe('milk');
  });

  // Red-making edit: remove only the checkbox again (the old code) — the NBSP
  // putCheck() wrote after it stays, and Chrome reads an item holding it as
  // not empty and opens another bullet instead of leaving the list.
  it(`Enter on an empty checklist line empties it so the browser leaves the list — ${how}`, async () => {
    const { input, caret } = checklistBox('<ul><li><input type="checkbox"> buy</li><li id="b"><input type="checkbox"> </li></ul>');
    const b = document.getElementById('b')!;

    caret(b.lastChild!, 1);

    await paragraph(input, desktop, () => {});

    expect(b.childNodes.length).toBe(1);
    expect(b.firstChild!.nodeName).toBe('BR');
  });
}

// ── A LOOSE checklist (a blank line between items) holds each box in the item's first `p` ──

const LOOSE = '<ul><li id="a"><p><input type="checkbox">a</p></li><li><p><input type="checkbox" checked>b</p></li></ul>';
const boxesIn = (input: HTMLElement): number => input.querySelectorAll('input[type="checkbox"]').length;

// Red-making edit: pruneChecks() back to "parent is not an li" — both boxes
// go and the note saves as `-  a`.
it('the bullet button leaves the boxes of a loose checklist where they are', () => {
  const { input, caret } = checklistBox(LOOSE);

  caret(document.getElementById('a')!.querySelector('p')!.lastChild!, 1);
  richEditor.format(input, 'insertUnorderedList');

  expect(boxesIn(input)).toBe(2);
  expect(markdownFromHtml(input.innerHTML)).toBe('- [ ] a\n\n- [x] b');
});

// Red-making edit: checkOf() back to direct children — the press sees no box
// on a loose item and adds a second one.
it('the Checklist button on a loose item takes its box off instead of adding another', () => {
  const { input, caret } = checklistBox(LOOSE);
  const insertHtml = document.execCommand;

  // The stub knows `insertHTML` only; `unwrapUndoably()` deletes the selected box first.
  document.execCommand = ((command: string, ui?: boolean, value?: string) => (command === 'delete'
    ? (window.getSelection()!.getRangeAt(0).deleteContents(), true)
    : insertHtml.call(document, command, ui, value))) as typeof document.execCommand;

  caret(document.getElementById('a')!.querySelector('p')!.lastChild!, 1);
  richEditor.format(input, 'checklist');

  expect(document.getElementById('a')!.querySelectorAll('input')).toHaveLength(0);
  expect(boxesIn(input)).toBe(1);
});

// ── A1: a note's box (`data-rich-uploads="inline"`) puts every file in the prose ──

it('in a note box a PDF lands as a link and an image inline, with no chip', async () => {
  const wrapper = chrome({ uploads: 'inline' });
  const original = Object.getOwnPropertyDescriptor(document, 'execCommand');
  const inserted: string[] = [];
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (command: string, _ui: boolean, value: string) => { if (command === 'insertHTML') inserted.push(value); return true; },
  });

  try {
    expect(wrapper.getAttribute('data-rich-uploads')).toBe('inline');
    wire(wrapper);
    wrapper.addEventListener('tasks:rich-upload', (event) => {
      const detail = (event as CustomEvent<{ file: File; done(stored: { id: number; name: string; url: string }): void }>).detail;
      const id = detail.file.name.endsWith('.pdf') ? 7 : 8;
      detail.done({ id, name: detail.file.name, url: `/attachments/${id}/preview` });
    });

    for (const file of [new File(['%PDF'], 'brief.pdf', { type: 'application/pdf' }), new File([], 'photo.png')]) {
      richEditor.pickFilesWith(wrapper, async () => [file]);
      (wrapper.querySelector('[data-rich-attach]') as HTMLElement).click();
      await vi.waitFor(() => expect(inserted).toHaveLength(file.name === 'brief.pdf' ? 1 : 2));
    }

    // Image with a file that is not a picture: linked too, never a broken <img>.
    richEditor.pickFilesWith(wrapper, async () => [new File(['%PDF'], 'brief.pdf', { type: 'application/pdf' })]);
    (wrapper.querySelector('[data-insert-pick="image"]') as HTMLElement).click();
    await vi.waitFor(() => expect(inserted).toHaveLength(3));

    expect(inserted[0]).toBe('<a href="/attachments/7/preview">brief.pdf</a>');
    expect(inserted[1]).toBe('<img src="/attachments/8/preview" alt="photo.png">');
    expect(inserted[2]).toBe('<a href="/attachments/7/preview">brief.pdf</a>');
    expect(wrapper.querySelector('.tasks-rich-file')).toBeNull();
  } finally {
    richEditor.pickFilesWith(wrapper, null);
    unwire(wrapper);
    if (original) Object.defineProperty(document, 'execCommand', original);
    else delete (document as Partial<Document>).execCommand;
  }
});

/* ── a paste is rendered by the host's renderer, sync or async ───────────── */

async function dropText(renderer: ((md: string) => string | Promise<string>) | null, text: string): Promise<{ commands: string[]; fetched: unknown[] }> {
  const wrapper = chrome();
  const input = wrapper.querySelector<HTMLElement>('[data-rich-input]')!;
  const original = Object.getOwnPropertyDescriptor(document, 'execCommand');
  const commands: string[] = [];
  const fetched: unknown[] = [];
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((url) => { fetched.push(url); return Promise.reject(new Error('no')); });
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (command: string, _ui: boolean, value: string) => { commands.push(`${command}:${value}`); return true; },
  });

  try {
    wire(wrapper);
    richEditor.renderPastesWith(renderer);
    const drop = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), {
      dataTransfer: { files: [], getData: () => text },
    });
    input.dispatchEvent(drop);
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    richEditor.renderPastesWith(null);
    fetchSpy.mockRestore();
    unwire(wrapper);
    if (original) Object.defineProperty(document, 'execCommand', original);
    else delete (document as Partial<Document>).execCommand;
  }

  return { commands, fetched };
}

it.each([
  ['a sync renderer', (md: string) => `<p>${md.length}</p>`],
  ['an async renderer', (md: string) => Promise.resolve(`<p>${md.length}</p>`)],
])('a paste goes through %s as HTML, and nothing asks /markdown/preview', async (_label, renderer) => {
  const { commands, fetched } = await dropText(renderer, '# H\n- [ ] a');

  expect(commands).toEqual(['insertHTML:<p>11</p>']);
  expect(fetched).toEqual([]);
});

it('a pasted mention goes in unlocked: Chrome drops a contenteditable="false" chip and every word after it', async () => {
  const chip = '<span class="tasks-mention" data-mention-id="2" contenteditable="false">@Ada</span>';
  const { commands } = await dropText(() => `<p>by ${chip} see</p>`, 'by <@2> see');

  expect(commands).toEqual(['insertHTML:<p>by <span class="tasks-mention" data-mention-id="2">@Ada</span> see</p>']);
});

it('an async renderer that rejects pastes the characters, and still no fetch', async () => {
  const { commands, fetched } = await dropText(() => Promise.reject(new Error('names down')), '# H\n- [ ] a');

  expect(commands).toEqual(['insertText:# H\n- [ ] a']);
  expect(fetched).toEqual([]);
});
