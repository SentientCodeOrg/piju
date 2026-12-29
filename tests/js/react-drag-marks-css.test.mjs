/**
 * Every React drag surface has a rule that reaches the marks `web/drag/engine.ts` puts on it.
 *
 * ⚠️ THE DEFECT THIS EXISTS FOR IS SILENT ON BOTH SIDES. `web/drag/engine.ts` marks real
 * DOM nodes by class — `is-drop-target` on the zone (`:470`),
 * `is-drop-before`/`is-drop-after` on the row the drop lands against (`:496`),
 * `is-drag-source` on a ghost gesture's item (`:1004`), `is-dragging` on a live
 * one's (`:1021`) — and every rule that answered them was written for Blade,
 * scoped to a class a Tier A element cannot carry. So a ported screen keeps a
 * drag that WORKS and says nothing: no error, no failing test, and eleven
 * surfaces drifted apart with nothing to notice. `grep -rl is-drop-target tests/`
 * was empty before this file.
 *
 * ⚠️ COMPUTED STYLE, NOT A GREP OVER THE STYLESHEET. A rule can name the right
 * class and still not reach the element — a wrong ancestor scope, a wrong
 * attribute, a selector that lost on specificity. Each case below builds the
 * shape the Tier A view actually draws, puts the engine's own class on it, and
 * asks the DOM what it paints, which is the question a reader is asking.
 *
 * ⚠️ `@media` BLOCKS ARE THROWN AWAY BEFORE THE STYLESHEET IS APPLIED. jsdom
 * evaluates no media query, so keeping them would let a rule that paints at one
 * width only stand in for one that paints at every width. The marks below are
 * unconditional, and this keeps them so.
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';

const MARKS = ['is-drop-target', 'is-drop-before', 'is-drop-after', 'is-drag-source', 'is-dragging'];

/** The stylesheet with its comments gone — a marker named only in prose is not a rule. */
// `app.css` imports `shared/mine.css` first; read the two as the cascade does.
const css = (readFileSync('resources/css/shared/mine.css', 'utf8') + readFileSync('resources/css/app.css', 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * The file's top-level rules, at-rule blocks skipped whole.
 *
 * Written as a brace scan rather than a regex because `@media`/`@supports` nest
 * one level and a regex over `{...}` reads their inner rules as top-level ones.
 */
function topLevelRules(source) {
  const rules = [];

  for (let at = 0; at < source.length; ) {
    const open = source.indexOf('{', at);

    if (open === -1) break;

    let depth = 1;
    let end = open + 1;

    while (end < source.length && depth > 0) {
      if (source[end] === '{') depth += 1;
      else if (source[end] === '}') depth -= 1;
      end += 1;
    }

    const selector = source.slice(at, open).trim();

    if (!selector.startsWith('@')) rules.push(`${selector} {${source.slice(open + 1, end - 1)}}`);

    at = end;
  }

  return rules;
}

/** Only the rules that answer a drag mark — the rest is 25,000 lines jsdom need not parse. */
const dragCss = topLevelRules(css).filter((rule) => MARKS.some((mark) => rule.slice(0, rule.indexOf('{')).includes(mark))).join('\n');

/** Paint `html` with the stylesheet's drag rules and read one element back. */
function painted(html, selector) {
  const dom = new JSDOM(`<style>${dragCss}</style>${html}`);
  const node = dom.window.document.querySelector(selector);

  assert.ok(node !== null, `the fixture has no ${selector} — the test is wrong, not the stylesheet`);

  const style = dom.window.getComputedStyle(node);
  const read = {
    opacity: style.opacity,
    boxShadow: style.boxShadow,
    background: style.background,
    outline: style.outline,
    pointerEvents: style.pointerEvents,
  };

  dom.window.close();

  return read;
}

const LINE_BEFORE = 'inset 0 2px 0 var(--accent)';
const LINE_AFTER = 'inset 0 -2px 0 var(--accent)';
const TINT = 'var(--accent-tint)';

// ── the ghost gestures, where the slot line is the ONLY thing that aims the drag

it('a dragged note says which shelf takes it, which row it lands against, and which row is held', () => {
  // `noteDrag.ts:278-345` — `[data-note-id][data-note-drag]` into `[data-notes-zone]`.
  const shelf = (marks = {}) => `
    <div data-notes-list>
      <div data-notes-zone class="${marks.zone ?? ''}">
        <div data-note-id="7" data-note-drag class="${marks.item ?? ''}"></div>
      </div>
    </div>`;

  assert.equal(painted(shelf({ item: 'is-drag-source' }), '[data-note-id]').opacity, '0.4');
  assert.equal(painted(shelf({ item: 'is-drop-before' }), '[data-note-id]').boxShadow, LINE_BEFORE);
  assert.equal(painted(shelf({ item: 'is-drop-after' }), '[data-note-id]').boxShadow, LINE_AFTER);
  assert.equal(painted(shelf({ zone: 'is-drop-target' }), '[data-notes-zone]').background, TINT);
});

it('a dragged shelf says which shelf it lands against, and that it is the one held', () => {
  // `noteDrag.ts:393-399` — the SECOND engine on the notes screen. Ghost gesture,
  // so the line on a sibling shelf is the whole of the aim; `[data-notes-list]`
  // is never the empty zone that would earn a tint (`web/drag/engine.ts:1235-1245`).
  const folders = (mark) => `
    <div data-notes-list>
      <div data-folder-id="3" data-folder-drag class="${mark}"></div>
      <div data-folder-id="4" data-folder-drag></div>
    </div>`;

  assert.equal(painted(folders('is-drag-source'), '[data-folder-id]').opacity, '0.4');
  assert.equal(painted(folders('is-drop-before'), '[data-folder-id]').boxShadow, LINE_BEFORE);
  assert.equal(painted(folders('is-drop-after'), '[data-folder-id]').boxShadow, LINE_AFTER);
});

it('a dragged sub-task says which row it lands against, and stays marked when it is done', () => {
  // `subtaskDrag.ts:194-203` — the port takes the GHOST gesture where
  // `task-drawer.js:10851` kept the live one, so this screen needs a slot line
  // the vanilla never did. The `done` row carries an inline `opacity: 0.6`
  // (`TaskDetailView.tsx:7239`), which is why the source rule is `!important`.
  const panel = (mark, style = '') => `
    <div data-subtask-list>
      <div data-subtask-row style="${style}" class="${mark}"></div>
    </div>`;

  assert.equal(painted(panel('is-drag-source'), '[data-subtask-row]').opacity, '0.45');
  assert.equal(painted(panel('is-drag-source', 'opacity: 0.6'), '[data-subtask-row]').opacity, '0.45');
  assert.equal(painted(panel('is-drop-before'), '[data-subtask-row]').boxShadow, LINE_BEFORE);
  assert.equal(painted(panel('is-drop-before'), '[data-subtask-row]').background, TINT);
  assert.equal(painted(panel('is-drop-after'), '[data-subtask-row]').boxShadow, LINE_AFTER);
});

it('a dragged /mine row says which group takes it, which row it lands against, and that it is held', () => {
  // `rowDrag.ts:788-811` — `[data-mine-row-for]` inside `WindowedMineList`'s
  // own `.tasks-mine-list` wrapper, which is the scope those rules need.
  const list = (marks = {}) => `
    <div class="tasks-mine-list">
      <div role="grid">
        <div role="rowgroup" class="${marks.zone ?? ''}">
          <div data-mine-row-for="12" class="${marks.item ?? ''}"></div>
        </div>
      </div>
    </div>`;

  assert.equal(painted(list({ item: 'is-drag-source' }), '[data-mine-row-for]').opacity, '0.45');
  assert.equal(painted(list({ item: 'is-drop-before' }), '[data-mine-row-for]').boxShadow, LINE_BEFORE);
  assert.equal(painted(list({ item: 'is-drop-after' }), '[data-mine-row-for]').boxShadow, LINE_AFTER);
  assert.equal(painted(list({ zone: 'is-drop-target' }), '[role="rowgroup"]').background, TINT);
});

it('a dragged /mine section says which section it lands against, and that it is the one held', () => {
  // `sectionDrag.ts:445-473` — the ITEM here is the same `[role="rowgroup"]`
  // that is the row drag's ZONE, one level up. `[role="grid"]` is the single
  // zone and never the empty one, so it earns no tint.
  const list = (mark) => `
    <div class="tasks-mine-list">
      <div role="grid">
        <div role="rowgroup" class="${mark}"></div>
        <div role="rowgroup"></div>
      </div>
    </div>`;

  assert.equal(painted(list('is-drag-source'), '[role="rowgroup"]').opacity, '0.45');
  assert.equal(painted(list('is-drop-before'), '[role="rowgroup"]').boxShadow, LINE_BEFORE);
  assert.equal(painted(list('is-drop-after'), '[role="rowgroup"]').boxShadow, LINE_AFTER);
});

// ── the live gestures, where the node itself travels and the zone is the confirmation

it('a card dragged over a board column says that column will take it', () => {
  // `cardDrag.ts:182` — `[data-tasks-dropzone]`, the cards box
  // `MineBoardColumn.tsx:998` draws. The board is the one live surface whose
  // zones are separate columns, with un-zoned board between them.
  const zone = painted(
    '<div data-mine-board-column data-section-id="4"><div data-tasks-dropzone class="is-drop-target"></div></div>',
    '[data-tasks-dropzone]'
  );

  assert.equal(zone.background, TINT);
  assert.equal(zone.outline, '2px dashed var(--accent)');
});

it('a chip dragged over a calendar day says that day will take it', () => {
  // `chipDrag.ts:104-110` — `[data-mine-cal-dayzone]` is an inner box, so the
  // CELL reads as the target through `:has()`; the undated pile is its own zone.
  assert.equal(painted('<div data-mine-cal-undated class="is-drop-target"></div>', '[data-mine-cal-undated]').outline, '2px dashed var(--accent)');
  assert.equal(
    painted('<div data-mine-cal-day><div data-mine-cal-dayzone class="is-drop-target"></div></div>', '[data-mine-cal-day]').outline,
    '2px dashed var(--accent)'
  );
});

it('every live drag still fades the node it is carrying, and lifts it out of its own hit-test', () => {
  // The live gesture marks its item `is-dragging`, not `is-drag-source`
  // (`web/drag/engine.ts:998-1021`), and `.is-dragging` is keyed on the class alone
  // (`app.css:12155`) so it reaches a Tier A node with no help. `pointer-events`
  // is the load-bearing half: the held node sits under the pointer by
  // definition and would be the only thing `elementFromPoint` ever returned.
  for (const item of ['<div data-task-row class="is-dragging"></div>', '<div data-mine-cal-chip class="is-dragging"></div>']) {
    const held = painted(item, '[class="is-dragging"]');

    assert.equal(held.opacity, '0.55');
    assert.equal(held.pointerEvents, 'none');
  }
});

it('the drags Blade refined past the generic fade say the same thing on React', () => {
  // ⚠️ THESE ARE NOT THE GENERIC CASE, AND SAYING SO IS THE POINT. Blade
  // argued each one out of `.is-dragging`'s `.55` and the port left them
  // behind, so the rules that answer them are keyed on the attribute the Tier A
  // view draws. A fade that quietly returns to `.55` here is the regression.
  // The panel keeps Blade's own scope — `SortPicker.tsx` is Tier B and still
  // draws `.tasks-picker.tasks-sort-menu` around the rows.
  const row = painted(
    '<div class="tasks-picker tasks-sort-menu"><div data-sort-row class="is-dragging"></div></div>',
    '[data-sort-row]'
  );

  assert.equal(row.opacity, '0.55');
  assert.equal(row.background, TINT);

  // A whole column faded is a hole in the board where the reader's own hand is,
  // which is why this one refuses the fade outright and takes the tint instead.
  const column = painted('<div data-mine-board-column class="is-dragging"></div>', '[data-mine-board-column]');

  assert.equal(column.opacity, '1');
  assert.equal(column.pointerEvents, 'none');
  assert.ok(column.background.startsWith(TINT), `the carried column is not tinted: ${column.background}`);
});

// ── and the table above is the whole list

/** Every `resources/js/web` file, `__tests__` aside. */
function webFiles(dir = 'resources/js/web', found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__') continue;
    if (entry.isDirectory()) webFiles(join(dir, entry.name), found);
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) found.push(join(dir, entry.name));
  }

  return found;
}

it('the surfaces above are every drag the web tier registers, and each is still the gesture its row assumes', () => {
  // ⚠️ `itemSelector:`, NOT `enableDrag(`. `sortDrag.ts:51` reaches
  // `window.TasksDrag.enable` itself rather than through `seams.ts`, so a count
  // of `enableDrag(` call sites misses a whole surface — it did while this file
  // was being written. Every registration supplies an `itemSelector`, whichever
  // door it came through; `itemSelector: string` in a type declaration does not.
  //
  // ⚠️ AND THE GESTURE IS PINNED WITH IT, because it decides which marks a
  // surface can even receive. An engine given `preview` keeps its items still
  // and marks a SLOT (`web/drag/engine.ts:1217-1272`); one without it moves the real node
  // and marks the ZONE. Add or remove a `preview:` and the row above stops being
  // about the right marks — so this fails, and the table is revisited.
  const registrations = webFiles()
    .map((path) => {
      const source = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      const items = [...source.matchAll(/\bitemSelector:[ \t]*([^\n]+?),?[ \t]*$/gm)].map((match) => match[1]).filter((value) => value !== 'string;');
      const ghosts = [...source.matchAll(/\bpreview:/g)].length;

      return items.length === 0 ? null : `${path} — ${items.join(' + ')} — ${ghosts === items.length ? 'ghost' : ghosts === 0 ? 'live' : 'MIXED'}`;
    })
    .filter((entry) => entry !== null)
    .sort();

  assert.deepEqual(registrations, [
    'resources/js/web/app/mine/cardDrag.ts — MINE_BOARD_CARD_SELECTOR — live',
    'resources/js/web/app/mine/chipDrag.ts — MINE_CAL_CHIP_SELECTOR — live',
    'resources/js/web/app/mine/columnDrag.ts — MINE_BOARD_COLUMN_SELECTOR — live',
    'resources/js/web/app/mine/rowDrag.ts — `[${MINE_ROW_ITEM_ATTR}]` — ghost',
    'resources/js/web/app/mine/sectionDrag.ts — MINE_SECTION_ITEM_SELECTOR — ghost',
    "resources/js/web/app/mine/sortDrag.ts — '[data-sort-row]' — live",
    "resources/js/web/app/task/subtaskDrag.ts — '[data-subtask-row]' — ghost",
    "resources/js/web/noteDrag.ts — '[data-note-id][data-note-drag]' + '[data-folder-id][data-folder-drag]' — ghost",
  ]);
});
