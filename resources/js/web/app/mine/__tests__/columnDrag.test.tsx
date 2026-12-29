/**
 * `/mine`'s board column engine: the DOM-order arithmetic, the registration
 * against `board-columns.js:175-211`'s own option surface, and the write
 * both the drag's own `onDrop` and a Move left/right button share through
 * `postSectionOrder()` (via `saveMineColumnOrder()`/`saveMineColumnOrderFor()`).
 *
 * ⚠️ RENAMED FROM `.ts` TO `.tsx` THIS ROUND, FOR THE IDENTICAL REASON
 * `cardDrag.test.tsx`'s own docblock states in full: L12/C5's fix needs a
 * real component render (JSX) to prove the four selectors this file exports
 * actually match `MineBoardColumn.tsx`/`MineBoardView.tsx`'s own output,
 * which a hand-built fixture strung together from Blade's classes never
 * could — `packages/ui/primitives.tsx` exposes no `className` at all, so
 * `.tasks-column[data-section-id]…`/`.tasks-column-grip`/`.tasks-column
 * -head.is-draggable` could never match a real board, and this file's own
 * `board()` fixture (built out of the SAME classes) never noticed. The
 * `describe('the real markup')` block at the bottom renders the REAL
 * `MineBoardView` and asserts each selector matches at least one node.
 *
 * ⚠️ NO RESTORE TEST HERE, UNLIKE `cardDrag.test.tsx` — AND THAT ABSENCE IS
 * THE POINT. A column reorders among SIBLINGS under the one `#tasks-board`
 * parent; `onDrop` never receives a node to restore because `board-columns
 * .js:208-210`'s own `onDrop` takes none of `web/drag/engine.ts`'s four arguments. This
 * file's own top docblock explains why that is safe rather than an
 * oversight.
 *
 * ⚠️ N3's FIX HAS ITS OWN TESTS HERE, NOT ONLY IN `useMineLanes.test.ts` —
 * `saveMineColumnOrderFor()` is this file's export, and `sectionIdsFromHideKeys()`
 * is the pure arithmetic behind it, independently testable without a DOM at
 * all.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { enableDrag } = vi.hoisted(() => ({ enableDrag: vi.fn() }));

vi.mock('../../../seams', () => ({ enableDrag }));
vi.mock('../../../drag/engine', () => ({}));

import {
  armMineColumnDrag,
  MINE_BOARD_COLUMN_SELECTOR,
  mineColumnOrderOf,
  saveMineColumnOrder,
  saveMineColumnOrderFor,
  sectionIdsFromHideKeys,
} from '../columnDrag';
import { MineBoardView, type MineBoardViewProps } from '@piju/ui/components/app/mine/MineBoardView';
import type { MineBoardColumnChrome } from '@piju/ui/components/app/mine/MineBoardColumn';
import type { MineCardTask, MineCardVocabulary } from '@piju/ui/components/app/mine/MineCard';

interface Options {
  container: Element;
  itemSelector: string;
  zoneSelector: string;
  handleSelector?: string;
  mouseHandleSelector?: string;
  requireHandle?: boolean;
  axis?: string;
  headerSelector?: string;
  onDrop(): Promise<void>;
}

function optionsFor(index = 0): Options {
  return enableDrag.mock.calls[index][0] as Options;
}

function answering(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

/**
 * A board with three section columns, the unsectioned bucket, and one
 * non-section decoy (a derived-grouping board draws no `data-section-id` at
 * all) — attribute markers only, contract §0 (see this file's own top
 * docblock).
 */
function board(): HTMLElement {
  const root = document.createElement('div');

  root.innerHTML =
    '<div id="tasks-board">' +
    '<div data-mine-board-column data-section-id=""></div>' +
    '<div data-mine-board-column data-section-id="11"></div>' +
    '<div data-mine-board-column data-section-id="12"></div>' +
    '<div data-mine-board-column data-section-id="13"></div>' +
    '<div data-mine-board-column></div>' +
    '</div>';

  document.body.appendChild(root);

  return root;
}

beforeEach(() => {
  enableDrag.mockReset();
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('mineColumnOrderOf — orderOf() ported', () => {
  it('reads every section column\'s id, in document order', () => {
    expect(mineColumnOrderOf(board())).toEqual([11, 12, 13]);
  });

  it('refuses the unsectioned bucket — Number("") is 0, a real id nowhere', () => {
    const root = board();

    expect(mineColumnOrderOf(root)).not.toContain(0);
  });

  it('ignores a column with no data-section-id at all — a derived-grouping board', () => {
    const root = document.createElement('div');

    root.innerHTML = '<div data-mine-board-column></div><div data-mine-board-column data-section-id="7"></div>';

    expect(mineColumnOrderOf(root)).toEqual([7]);
  });

  it('reflects a live drag\'s own DOM reorder — the whole reason this reads the DOM rather than a prop', () => {
    const root = board();
    const second = root.querySelector('[data-section-id="12"]') as HTMLElement;
    const first = root.querySelector('[data-section-id="11"]') as HTMLElement;

    root.querySelector('#tasks-board')?.insertBefore(second, first);

    expect(mineColumnOrderOf(root)).toEqual([12, 11, 13]);
  });
});

describe('sectionIdsFromHideKeys — N3\'s fix, the arithmetic behind saveMineColumnOrderFor', () => {
  it('reads every real section hideKey, in the given order, never the DOM', () => {
    expect(sectionIdsFromHideKeys(['', '11', '12', '13'])).toEqual([11, 12, 13]);
  });

  it('drops the unsectioned bucket\'s own empty-string key', () => {
    expect(sectionIdsFromHideKeys(['', '11'])).toEqual([11]);
  });

  it('is [] for a fully empty or fully non-section list — never throws', () => {
    expect(sectionIdsFromHideKeys([])).toEqual([]);
    expect(sectionIdsFromHideKeys(['urgent', 'high', 'low'])).toEqual([]);
  });
});

describe('saveMineColumnOrder / saveMineColumnOrderFor — the write both a drag and a button share', () => {
  it('saveMineColumnOrder posts the canonical /spaces/{id}/sections/reorder, reading the DOM', async () => {
    const fetching = answering(200, { success: true });
    const root = board();

    await saveMineColumnOrder(root, 42);

    expect(fetching).toHaveBeenCalledTimes(1);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/spaces/42/sections/reorder');
    expect(JSON.parse(String(init.body))).toEqual({ section_ids: [11, 12, 13] });
  });

  it('saveMineColumnOrderFor posts the SAME shape, from an already-computed order, touching no DOM at all — N3\'s fix', async () => {
    const fetching = answering(200, { success: true });

    // No `board()` call here at all: this is the whole point of N3 — a
    // button press has no DOM to read back, and must not be asked to.
    await saveMineColumnOrderFor(['', '11', '12', '13'], 42);

    expect(fetching).toHaveBeenCalledTimes(1);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/spaces/42/sections/reorder');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ section_ids: [11, 12, 13] });
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json', Accept: 'application/json' });
    expect((init.headers as Record<string, string>)['X-Offline-Queue']).toBeUndefined();
  });

  it('saveMineColumnOrderFor posts a NON-EMPTY array even when the caller\'s own container has never touched the DOM — the exact 422 N3 fixes', async () => {
    const fetching = answering(200, { success: true });

    // No `board()`, no `document` write of any kind before this call — a
    // button press's own case exactly: `useMineLanes.ts`'s Move left/right
    // computes `fullOrder` in memory and hands it straight here. The
    // FIRST draft of this hook instead asked `saveMineColumnOrder()` to
    // re-read `#tasks-board` at this exact moment, found nothing (no
    // `board()` call, remember), and posted `{section_ids: []}` —
    // `ReorderSectionsRequest`'s `required`/`array` rule then refused it
    // as a 422 the reader did nothing to cause.
    await saveMineColumnOrderFor(['', '11', '12'], 42);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as { section_ids: number[] };

    expect(body.section_ids.length).toBeGreaterThan(0);
    expect(body.section_ids).toEqual([11, 12]);
  });

  it('throws the translated move_failed, never a bare English literal, when the server names no error — N18', async () => {
    (window as unknown as Record<string, unknown>).PijuT = (key: string) => `t:${key}`;

    try {
      answering(200, { success: false, error: null });

      await expect(saveMineColumnOrder(board(), 42)).rejects.toThrow('t:move_failed');
    } finally {
      delete (window as unknown as Record<string, unknown>).PijuT;
    }
  });

  it('throws the server\'s own message when it gives one', async () => {
    answering(200, { success: false, error: 'reorder refused' });

    await expect(saveMineColumnOrder(board(), 42)).rejects.toThrow('reorder refused');
  });

  it('resolves quietly on success — the response body is otherwise unused', async () => {
    answering(200, { success: true });

    await expect(saveMineColumnOrder(board(), 42)).resolves.toBeUndefined();
  });
});

describe('arming', () => {
  it('registers one engine however many callers ask', async () => {
    const root = board();

    await armMineColumnDrag(root, 42);
    await armMineColumnDrag(root, 42);
    await armMineColumnDrag(root, 42);

    expect(enableDrag).toHaveBeenCalledTimes(1);
  });

  it('registers one engine for three callers in the SAME tick', async () => {
    const root = board();

    await Promise.all([armMineColumnDrag(root, 42), armMineColumnDrag(root, 42), armMineColumnDrag(root, 42)]);

    expect(enableDrag).toHaveBeenCalledTimes(1);
  });

  it('registers a genuinely different board', async () => {
    await armMineColumnDrag(board(), 42);
    await armMineColumnDrag(board(), 42);

    expect(enableDrag).toHaveBeenCalledTimes(2);
  });

  it('matches the §0 selectors — MineBoardColumn.tsx\'s own attributes, never board-columns.js\'s classes', async () => {
    const root = board();

    await armMineColumnDrag(root, 42);

    const options = optionsFor();

    expect(options.itemSelector).toBe(MINE_BOARD_COLUMN_SELECTOR);
    expect(options.zoneSelector).toBe('#tasks-board');
    expect(options.handleSelector).toBe('[data-mine-column-grip]');
    expect(options.mouseHandleSelector).toBe('[data-mine-column-draggable]');
    expect(options.requireHandle).toBe(true);
    expect(options.axis).toBe('x');
    expect(options.headerSelector).toBe('[data-mine-board-column][data-section-id=""]');
  });

  it('requires a handle, so a card press never starts a column reorder — the two engines share one board', async () => {
    await armMineColumnDrag(board(), 42);

    expect(optionsFor().requireHandle).toBe(true);
  });

  it('carries no preview — the board reorders columns live, under the pointer', async () => {
    await armMineColumnDrag(board(), 42);

    expect((optionsFor() as unknown as Record<string, unknown>).preview).toBeUndefined();
  });

  it('onDrop takes none of web/drag/engine.ts\'s four arguments and re-reads the whole order', async () => {
    const fetching = answering(200, { success: true });
    const root = board();

    await armMineColumnDrag(root, 42);

    // Simulate the live drag already having reordered the DOM.
    const third = root.querySelector('[data-section-id="13"]') as HTMLElement;

    root.querySelector('#tasks-board')?.insertBefore(third, root.querySelector('[data-section-id="11"]'));

    await optionsFor().onDrop();

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ section_ids: [13, 11, 12] });
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The real markup — L12/C5's fix. Every selector this file exports, proved
// against `MineBoardView`'s ACTUAL rendered output. See this file's own top
// docblock, and `cardDrag.test.tsx`'s identical block for the fuller
// account of why a hand-built fixture cannot stand in for this.
// ─────────────────────────────────────────────────────────────────────────

const CHROME: MineBoardColumnChrome = {
  addSection: 'Add section',
  addTask: 'Add task',
  sectionAddTask: 'Add',
  columnActions: 'Column actions',
  dragHint: 'Drag',
  sectionName: 'Section name',
  doneSection: 'Done column',
  moveColumn: 'Move column',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  hideLane: 'Hide',
  hideLaneLast: 'Cannot hide the last column',
};

const VOCABULARY: MineCardVocabulary = {
  markComplete: 'Mark complete',
  markIncomplete: 'Mark incomplete',
  rowMenu: 'Row menu',
  priorityUrgent: 'Urgent',
  repeats: 'Repeats',
  subtasks: 'Subtasks',
};

function task(id: number): MineCardTask {
  return {
    id,
    title: `Task ${id}`,
    kind: 'task',
    kindLabel: null,
    done: false,
    canEdit: true,
    priority: 'medium',
    rank: '1',
    dueValue: '',
    due: null,
    assignee: null,
    labels: [],
    fields: [],
    fieldsOwned: true,
    approval: null,
    repeats: false,
    blockedCount: 0,
    blockedTooltip: '',
    subtasksCount: 0,
    completedSubtasksCount: 0,
    boardCount: 1,
    context: null,
  };
}

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} />;
}

/** Two real section columns (both move-capable, `mayMoveColumns: true`) plus the unsectioned bucket, matching what a section-grouped, editable, unfiltered board draws. */
function realBoardProps(): MineBoardViewProps {
  return {
    columns: [
      { column: { id: '', name: 'Unsectioned', hideKey: '', isDone: false }, tasks: [task(1)], putAway: false, hideDisabled: false, wipTooltip: null },
      { column: { id: '11', name: 'Doing', hideKey: '11', isDone: false }, tasks: [task(2)], putAway: false, hideDisabled: false, wipTooltip: null },
      { column: { id: '12', name: 'Shipped', hideKey: '12', isDone: true }, tasks: [], putAway: false, hideDisabled: false, wipTooltip: null },
    ],
    assigned: null,
    isSectionGrouping: true,
    canEdit: true,
    mayMoveColumns: true,
    details: [],
    detailsOther: [],
    menuOffersPlace: true,
    chrome: CHROME,
    descriptionLabel: 'Description',
    cardVocabulary: VOCABULARY,
    icon,
    onAddTask: () => undefined,
    onRenameCommit: () => undefined,
    onRenameCancel: () => undefined,
    onMoveLeft: () => undefined,
    onMoveRight: () => undefined,
    onHide: () => undefined,
    onAddSection: () => undefined,
    onOpenTask: () => undefined,
    onRowMenu: () => undefined,
    onToggleDone: () => undefined,
  };
}

describe('the real markup — proving the selectors actually match something', () => {
  it('MINE_BOARD_COLUMN_SELECTOR matches every real section column, never the unsectioned bucket', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} />);

    const matches = container.querySelectorAll(MINE_BOARD_COLUMN_SELECTOR);

    expect(matches.length).toBeGreaterThan(0);
    expect(Array.from(matches).map((el) => el.getAttribute('data-section-id'))).toEqual(['11', '12']);
  });

  it('#tasks-board matches — the one zone selector', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} />);

    expect(container.querySelector('#tasks-board')).not.toBeNull();
  });

  it('[data-mine-column-grip] matches a move-capable section column\'s own grip', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} />);

    expect(container.querySelectorAll('[data-mine-column-grip]').length).toBeGreaterThan(0);
  });

  it('[data-mine-column-draggable] matches the same move-capable column\'s own head', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} />);

    expect(container.querySelectorAll('[data-mine-column-draggable]').length).toBeGreaterThan(0);
  });

  it('[data-mine-board-column][data-section-id=""] matches the unsectioned bucket alone', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} />);

    const matches = container.querySelectorAll('[data-mine-board-column][data-section-id=""]');

    expect(matches.length).toBe(1);
  });

  it('no grip and no draggable head when mayMoveColumns is false — a gate test, not only a match test', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} mayMoveColumns={false} />);

    expect(container.querySelectorAll('[data-mine-column-grip]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-mine-column-draggable]')).toHaveLength(0);
  });
});
