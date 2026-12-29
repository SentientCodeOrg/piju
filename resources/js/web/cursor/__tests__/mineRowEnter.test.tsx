/**
 * Enter on a `/mine` row the row cursor has just landed on.
 *
 * ⚠️ THE REAL ENTRY POINT, AND THAT IS THE WHOLE REASON THIS FILE EXISTS
 * SEPARATELY FROM `row.test.ts`. That suite asks `opensOnEnter()` directly,
 * against hand-made rows whose `hasAttribute` is a stub — which can say
 * nothing about a key press on `/mine`, because the two facts that make the
 * press fail there are produced by OTHER files: `MineListRow.tsx` stamps
 * `tabIndex={0}` on the `[data-task-row][data-task-id]` node, and `land()`
 * focuses it. A test that calls the pure function proves neither. This one
 * renders the REAL `MineListRow`, dispatches a REAL `ArrowDown` and a REAL
 * `Enter` on the document, and asks only what the reader asks: did the panel
 * open.
 *
 * ⚠️ AND IT USES THE RUNNER'S OWN DOCUMENT, NOT `row.test.ts`'s FRESH ONE.
 * That file stands each fixture up in `document.implementation
 * .createHTMLDocument()`, which has no browsing context — so `focus()` is a
 * no-op there and `activeElement` never moves, which is precisely the fact
 * under test here. jsdom's own document does have one, so `land()`'s
 * `row.focus()` really moves `document.activeElement` onto the row the way it
 * does in a browser. The cost is that this module is evaluated ONCE for the
 * file (a second evaluation would leave a second set of listeners on the same
 * document, each with its own `cursor`), and the module-private `cursor` it
 * holds therefore survives `cleanup()`. There is no door that clears it —
 * `putOn(null)` returns early by design — so every test below draws its own
 * pair of ids instead: the previous test's id then resolves to no row at all,
 * `currentRow()` answers null, and the first ↓ lands on this test's first row
 * whatever ran before it.
 *
 * ⚠️ AND EVERY ROW IS GIVEN A `getClientRects()`, the same compensation
 * `row.test.ts`'s own header explains at length: jsdom computes no layout, so
 * `isNavigable()` would throw every row out of `rows()` before an arrow ever
 * reached `land()`.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { MineListRow, type MineListRowProps, type MineListRowTask, type MineRowVocabulary } from '../../../ui/app/mine/MineListRow';
import type { MineColumn } from '@piju/ui/components/app/mine/MineColumnHead';
// ⚠️ THE IMPORT IS THE WIRING. Evaluating this module binds its listeners on
// the runner's own document — once, for the whole file; see this file's
// header. `ROWS` is taken off the same evaluation, for the fixture below.
import { ROWS } from '../row';

/** The door `TaskPanelHost` publishes, and the one this file watches. */
type Host = { TaskDrawer?: { open?: (id: string) => void } };

const host = window as unknown as Host;

const VOCAB: MineRowVocabulary = {
  unassigned: 'unassigned',
  markComplete: 'mark_complete',
  markIncomplete: 'mark_incomplete',
  subtasks: 'subtasks',
  nestedSubtasks: 'nested_subtasks',
  repeats: 'repeat',
  milestone: 'type_milestone',
  approval: 'type_approval',
  sections: 'sections',
  selectTask: 'select_task',
};

const COLUMNS: MineColumn[] = [];

function icon(glyph: string): React.ReactNode {
  return <span data-testid={`icon:${glyph}`} aria-hidden />;
}

function task(id: number, title: string): MineListRowTask {
  return {
    id,
    title,
    done: false,
    canEdit: true,
    kind: 'task',
    labels: [],
    assignee: null,
    collaborators: [],
    due: null,
    priority: null,
    visibility: { ownBoard: true, label: 'Personal task' },
    workspaceName: null,
    fields: [],
    blockedCount: 0,
    blockedTooltip: 'blocked_flag',
    boardCount: 1,
    sharedTooltip: null,
    repeats: false,
    promotedFrom: null,
    sectionName: null,
    subCount: null,
    children: [],
  };
}

function props(one: MineListRowTask): MineListRowProps {
  return { task: one, columns: COLUMNS, vocabulary: VOCAB, icon, testID: 'mine-row' };
}

/**
 * Draw the list and give every row a box, so `isNavigable()` keeps it — see
 * this file's header.
 */
function drawList(first: number, second: number): void {
  render(
    <>
      <MineListRow {...props(task(first, 'Write the brief'))} />
      <MineListRow {...props(task(second, 'Ship the quarterly report'))} />
    </>
  );

  for (const row of Array.from(document.querySelectorAll(ROWS))) {
    Object.defineProperty(row, 'getClientRects', { configurable: true, value: () => [{}] });
  }
}

function press(key: string): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** The row node the cursor walks — the one carrying both marks. */
function rowNode(id: number): Element {
  const found = document.querySelector(`[data-task-row][data-task-id="${id}"]`);

  if (found === null) throw new Error(`no row for ${id}`);

  return found;
}

let open: ReturnType<typeof vi.fn<(id: string) => void>>;

beforeEach(() => {
  open = vi.fn<(id: string) => void>();
  host.TaskDrawer = { open };
});

afterEach(() => {
  delete host.TaskDrawer;
});

/**
 * ⚠️ THE LOSS ITSELF, DRIVEN END TO END. Round 5 deleted `task-drawer.js`,
 * whose own document-level Enter/Space listener resolved through `OPENABLE =
 * OPENERS + ', [data-task-row][data-task-id]'` and so answered this press off
 * the focus `land()` gives the row. Nothing replaced it, and
 * `opensOnEnter()`'s `row !== active` clause declined the row the moment
 * `land()` focused it — so ↓ then Enter on `/mine` did nothing at all, with
 * no error to say why.
 */
it('↓ onto a /mine row and then Enter opens it — the row IS the focus by then', () => {
  drawList(41, 42);

  press('ArrowDown');
  press('ArrowDown');

  expect(
    document.activeElement,
    'land() focuses the row, which is the fact that used to make this press decline'
  ).toBe(rowNode(42));

  press('Enter');

  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith('42');
});

/** Space is the same gesture, and was lost with it. */
it('Space on the same row opens it too, and a held key opens once', () => {
  drawList(51, 52);

  press('ArrowDown');

  expect(document.activeElement).toBe(rowNode(51));

  document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));

  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith('51');

  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true, cancelable: true })
  );

  expect(open, 'a thumb resting on the key is one open, not thirty').toHaveBeenCalledTimes(1);
});

/**
 * ⚠️ AND THE `tabindex` CLAUSE STILL HAS A JOB, WHICH IS WHY THE FIX IS NOT
 * "DROP IT". Focus inside the row, on one of its own controls, is that
 * control's Enter — the browser fires its click — and this list must not add
 * an open on top of it. A row that CAN take focus and has not taken it is
 * exactly that case; a row that cannot (the React result row on `/search`,
 * which wears no `tabindex`) is the case this listener was written for.
 */
it('Enter with the focus on a control INSIDE the row is that controls, not the lists', () => {
  drawList(61, 62);

  press('ArrowDown');
  press('ArrowDown');

  const inside = rowNode(62).querySelector('[tabindex], button, input') as HTMLElement | null;

  expect(inside, 'the row draws at least one focusable control').not.toBeNull();

  (inside as HTMLElement).focus();

  expect(document.activeElement).toBe(inside);

  press('Enter');

  expect(open).not.toHaveBeenCalled();
});
