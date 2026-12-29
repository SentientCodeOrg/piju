/**
 * `/mine`'s board card engine: the payload arithmetic, the registration
 * against `board-dnd.js:202-303`'s own option surface, and the read/restore/
 * report/write sequence `onDrop` carries out.
 *
 * ⚠️ RENAMED FROM `.ts` TO `.tsx` THIS ROUND — L12/C5's fix needs a real
 * component render, which needs JSX. The five behaviour tests below (the
 * payload shape, the arm-once discipline, the drop sequence, the write's own
 * body, the refused/queued/completed read-back) are unchanged in what they
 * assert; only the `board()` fixture and the "arms … as both item and
 * handle" test's own expectations moved from Blade's classes to the
 * contract's §0 attributes — see the docblock immediately below.
 *
 * ⚠️ THE FIXTURE USED TO BE BUILT OUT OF BLADE'S OWN CLASSES, AND THAT WAS
 * L12/C5'S BLIND SPOT — the worst defect either drag file shipped with, and
 * the third time this page did. `packages/ui/primitives.tsx` exposes no
 * `className` at all (checked directly: the word does not occur in the
 * file), so `.tasks-column`/`.tasks-card`/`.tasks-dropzone` can never match
 * anything a real React board draws — `web/drag/engine.ts` throws nothing when a
 * selector matches nothing (`event.target.closest(itemSelector)` returns
 * `null` and the handler returns), so the engine was armed, the listeners
 * were bound, and no gesture could ever start. Every test in this file
 * still passed, because the fixture below built its OWN DOM out of the SAME
 * classes the (then-buggy) source used to arm the engine — fixture and
 * source agreed with each other about a selector that could never match a
 * real board. `board()` now builds the attribute markup `MineBoardColumn
 * .tsx`/`MineBoardView.tsx` actually emit (contract §0), and the new
 * `describe('the real markup')` block below renders the REAL `MineBoardView`
 * and asserts each selector this file exports matches at least one node —
 * the check a hand-built fixture, however it is spelled, can never stand in
 * for.
 *
 * ⚠️ EVERY WRITE TEST ASSERTS THE FULL BODY, DEEP-EQUAL, PLUS THE HEADERS AND
 * THE URL — the lead's own rule (`useMineRowEdit.test.ts:1-7`): a prior round
 * shipped 29 defects under a green suite that asserted clicks rather than
 * payloads.
 *
 * ⚠️ AND THE READ-BEFORE-RESTORE-BEFORE-REPORT TEST IS THE ONE A BROWSER
 * WOULD FIND. `web/drag/engine.ts` has already moved the card into a DIFFERENT column's
 * subtree by the time `onDrop` runs; a caller that set state without putting
 * the node back first would have React reconcile a "new" child into a
 * column that, in the real DOM, already silently holds it.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { enableDrag, markTaskPending } = vi.hoisted(() => ({ enableDrag: vi.fn(), markTaskPending: vi.fn() }));

vi.mock('../../../seams', () => ({ enableDrag, markTaskPending }));
vi.mock('../../../drag/engine', () => ({}));

import {
  armMineCardDrag,
  MINE_BOARD_CARD_SELECTOR,
  MINE_BOARD_DROPZONE_SELECTOR,
  mineCardMovePayload,
  type MineCardDrop,
} from '../cardDrag';
import { INTERACTIVE } from '../../../drag/helpers';
import { MineBoardView, type MineBoardViewProps } from '@piju/ui/components/app/mine/MineBoardView';
import type { MineBoardColumnChrome } from '@piju/ui/components/app/mine/MineBoardColumn';
import type { MineCardTask, MineCardVocabulary } from '@piju/ui/components/app/mine/MineCard';

interface Options {
  container: Element;
  itemSelector: string;
  zoneSelector: string;
  handleSelector?: string;
  onDrop(
    dropped: Element,
    zone: Element,
    index: number,
    neighbours: { after_id: string | null; before_id: string | null } | null
  ): Promise<void>;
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
 * A board with two section columns, each a real `[data-tasks-dropzone]`
 * holding cards — plus the assigned column's own zone-less markup, to prove
 * the selectors never reach into it. Attribute markers only — contract §0,
 * matched against `MineBoardColumn.tsx`/`MineBoardView.tsx`'s own `dataSet`,
 * not Blade's classes (see this file's own top docblock).
 */
function board(): HTMLElement {
  const root = document.createElement('div');

  root.innerHTML =
    '<div id="tasks-board">' +
    '<div data-mine-board-column data-section-id="">' +
    '<div data-tasks-dropzone>' +
    '<div data-task-row data-task-id="1"></div>' +
    '<div data-task-row data-task-id="2"></div>' +
    '</div>' +
    '</div>' +
    '<div data-mine-board-column data-section-id="11">' +
    '<div data-tasks-dropzone>' +
    '<div data-task-row data-task-id="3"></div>' +
    '</div>' +
    '</div>' +
    '<div data-mine-board-column data-mine-assigned>' +
    '<div data-task-row data-task-id="9"></div>' +
    '</div>' +
    '</div>';

  document.body.appendChild(root);

  return root;
}

beforeEach(() => {
  enableDrag.mockReset();
  markTaskPending.mockReset();
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('mineCardMovePayload — movePayload() ported', () => {
  it('is null for the unsectioned bucket, whatever shape "no section" arrives in', () => {
    expect(mineCardMovePayload('', null)).toEqual({ section_id: null });
    expect(mineCardMovePayload(null as unknown as string, null)).toEqual({ section_id: null });
    expect(mineCardMovePayload(undefined as unknown as string, null)).toEqual({ section_id: null });
  });

  it('numbers a real section id', () => {
    expect(mineCardMovePayload('11', null)).toEqual({ section_id: 11 });
  });

  // ⚠️ IT NEVER SENDS ONE NOW, AND THE ARGUMENT IS GONE WITH IT — a place is
  // `mine_links`, person-scoped, and names no board. See `cardDrag.ts`'s own
  // top docblock.
  it('never sends space_id — a personal placement names no board', () => {
    expect(mineCardMovePayload('11', null)).toEqual({ section_id: 11 });
    expect(mineCardMovePayload('11', { after_id: '7', before_id: '8' })).not.toHaveProperty('space_id');
  });

  it('sends at:"start" for a drop into an empty column — both neighbours null, never a pair of nulls', () => {
    expect(mineCardMovePayload('11', { after_id: null, before_id: null })).toEqual({
      section_id: 11,
      at: 'start',
    });
  });

  it('sends the pair for a non-empty column, either half independently nullable', () => {
    expect(mineCardMovePayload('11', { after_id: '7', before_id: null })).toEqual({
      section_id: 11,
      after_id: '7',
      before_id: null,
    });
    expect(mineCardMovePayload('11', { after_id: null, before_id: '8' })).toEqual({
      section_id: 11,
      after_id: null,
      before_id: '8',
    });
  });

  it('sends neither `at` nor the pair when neighbours is null — say nothing rather than both ends', () => {
    const body = mineCardMovePayload('11', null);

    expect(body).toEqual({ section_id: 11 });
    expect('at' in body).toBe(false);
    expect('after_id' in body).toBe(false);
    expect('before_id' in body).toBe(false);
  });

  it('never sends position — the trap board-dnd.js\'s own stale docblock sets', () => {
    const body = mineCardMovePayload('11', { after_id: '7', before_id: '8' });

    expect('position' in body).toBe(false);
  });
});

describe('arming', () => {
  it('registers one engine however many callers ask', async () => {
    const root = board();
    const handlers = { onCardMoved: vi.fn() };

    await armMineCardDrag(root, handlers);
    await armMineCardDrag(root, handlers);
    await armMineCardDrag(root, handlers);

    expect(enableDrag).toHaveBeenCalledTimes(1);
  });

  it('registers one engine for three callers in the SAME tick, without awaiting each other', async () => {
    const root = board();
    const handlers = { onCardMoved: vi.fn() };

    await Promise.all([armMineCardDrag(root, handlers), armMineCardDrag(root, handlers), armMineCardDrag(root, handlers)]);

    expect(enableDrag).toHaveBeenCalledTimes(1);
  });

  it('registers a genuinely different board', async () => {
    await armMineCardDrag(board(), { onCardMoved: vi.fn() });
    await armMineCardDrag(board(), { onCardMoved: vi.fn() });

    expect(enableDrag).toHaveBeenCalledTimes(2);
  });

  it('keeps the LATEST handlers, so a re-arm after a render is not a stale drop', async () => {
    answering(200, { success: true });

    const root = board();
    const first = vi.fn();
    const second = vi.fn();

    await armMineCardDrag(root, { onCardMoved: first });
    await armMineCardDrag(root, { onCardMoved: second });

    const card = root.querySelector('[data-task-id="1"]') as HTMLElement;

    await optionsFor().onDrop(card, root.querySelector('[data-tasks-dropzone]') as HTMLElement, 0, null);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('arms the §0 card/handle selector — every real board card, and none of the assigned arm\'s', async () => {
    const root = board();

    await armMineCardDrag(root, { onCardMoved: vi.fn() });

    const options = optionsFor();

    expect(options.itemSelector).toBe(MINE_BOARD_CARD_SELECTOR);
    expect(options.handleSelector).toBe(MINE_BOARD_CARD_SELECTOR);
    expect(options.zoneSelector).toBe(MINE_BOARD_DROPZONE_SELECTOR);

    const matches = root.querySelectorAll(options.itemSelector);

    expect(matches).toHaveLength(3);
    expect(Array.from(matches).map((el) => el.getAttribute('data-task-id'))).toEqual(['1', '2', '3']);
  });

  it('carries no requireHandle, no preview, no accepts, no axis, no mouseHandleSelector, no headerSelector — board-dnd.js passes none', async () => {
    await armMineCardDrag(board(), { onCardMoved: vi.fn() });

    const options = optionsFor() as unknown as Record<string, unknown>;

    expect(options.requireHandle).toBeUndefined();
    expect(options.preview).toBeUndefined();
    expect(options.accepts).toBeUndefined();
    expect(options.axis).toBeUndefined();
    expect(options.mouseHandleSelector).toBeUndefined();
    expect(options.headerSelector).toBeUndefined();
  });
});

describe('the drop — read, restore, report, then write', () => {
  it('reports the moved card and the destination section, straight off the zone\'s own column', async () => {
    answering(200, { success: true, completed: false });

    const root = board();
    const onCardMoved = vi.fn<(drop: MineCardDrop) => void>();

    await armMineCardDrag(root, { onCardMoved });

    const card = root.querySelector('[data-task-id="1"]') as HTMLElement;
    const destZone = root.querySelectorAll('[data-tasks-dropzone]')[1] as HTMLElement;

    card.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    destZone.appendChild(card); // the live move web/drag/engine.ts already made

    await optionsFor().onDrop(card, destZone, 1, { after_id: '3', before_id: null });

    expect(onCardMoved).toHaveBeenCalledWith({ taskId: 1, sectionId: '11', afterId: '3', beforeId: null });
  });

  it('puts the card back in its origin column BEFORE the caller is told — the DOM React authored, not the live drag\'s own', async () => {
    answering(200, { success: true, completed: false });

    const root = board();
    let parentAtCallback: Node | null = null;
    let nextAtCallback: Node | null = null;

    const originZone = root.querySelectorAll('[data-tasks-dropzone]')[0] as HTMLElement;
    const originalNext = originZone.querySelector('[data-task-id="2"]');

    await armMineCardDrag(root, {
      onCardMoved: () => {
        const card = document.querySelector('[data-task-id="1"]') as HTMLElement;

        parentAtCallback = card.parentNode;
        nextAtCallback = card.nextSibling;
      },
    });

    const card = root.querySelector('[data-task-id="1"]') as HTMLElement;
    const destZone = root.querySelectorAll('[data-tasks-dropzone]')[1] as HTMLElement;

    card.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    destZone.appendChild(card);

    await optionsFor().onDrop(card, destZone, 0, null);

    expect(parentAtCallback).toBe(originZone);
    expect(nextAtCallback).toBe(originalNext);
    // And the DOM stays that way once onDrop has returned, not only at the callback instant.
    expect(card.parentElement).toBe(originZone);
  });

  it('posts the exact body, headers and URL board-dnd.js sends, X-Offline-Queue included', async () => {
    const fetching = answering(200, { success: true, completed: true });

    const root = board();

    await armMineCardDrag(root, { onCardMoved: vi.fn() });

    const card = root.querySelector('[data-task-id="1"]') as HTMLElement;
    const destZone = root.querySelectorAll('[data-tasks-dropzone]')[1] as HTMLElement;

    destZone.appendChild(card);

    await optionsFor().onDrop(card, destZone, 0, { after_id: null, before_id: '3' });

    expect(fetching).toHaveBeenCalledTimes(1);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    // ⚠️ THE PERSON-SCOPED ENDPOINT, AND NO `space_id` — a column on this
    // board is one of the READER'S sections and the card in it can belong to
    // anybody's board. `cardDrag.ts`'s own top docblock carries the argument.
    expect(url).toBe('/mine/items/1/place');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      section_id: 11,
      after_id: null,
      before_id: '3',
    });
    expect(init.headers).toMatchObject({
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Offline-Queue': '1',
    });
  });

  it('on a BOARD posts /items/{id}/move with space_id — the whole body, the url and the header', async () => {
    // ⚠️ THE SILENT ONE. `/mine/items/{id}/place` on a board 422s for a real
    // column (`MineVocabulary::place()` validates `section_id` against the
    // reader's PERSONAL board) and SUCCEEDS for the unsectioned bucket, writing
    // a personal row nobody else on the board can see. And `/items/{id}/move`
    // with no `space_id` is answered 200 while reordering the task's HOME
    // board (`board-dnd.js:76-85`). Both halves are asserted, not just the url.
    const fetching = answering(200, { success: true, completed: true });

    const root = board();

    await armMineCardDrag(root, { onCardMoved: vi.fn(), placement: { surface: 'board', spaceId: 13 } });

    const card = root.querySelector('[data-task-id="1"]') as HTMLElement;
    const destZone = root.querySelectorAll('[data-tasks-dropzone]')[1] as HTMLElement;

    destZone.appendChild(card);

    await optionsFor().onDrop(card, destZone, 0, { after_id: null, before_id: '3' });

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/1/move');
    expect(JSON.parse(String(init.body))).toEqual({
      section_id: 11,
      after_id: null,
      before_id: '3',
      space_id: 13,
    });
    expect(init.headers).toMatchObject({ 'X-Offline-Queue': '1' });
  });

  it('reads the placement fresh on every drop, never from the arm — a second render can name another board', async () => {
    // An engine is armed ONCE per container (`ARMED`), so a placement captured
    // at arm time would be frozen for the life of the page. `HANDLERS` is
    // re-set on every render, which is why the placement rides there.
    const fetching = answering(200, { success: true, completed: false });

    const root = board();

    await armMineCardDrag(root, { onCardMoved: vi.fn(), placement: { surface: 'mine', spaceId: null } });
    await armMineCardDrag(root, { onCardMoved: vi.fn(), placement: { surface: 'board', spaceId: 21 } });

    const card = root.querySelector('[data-task-id="1"]') as HTMLElement;
    const zone = root.querySelectorAll('[data-tasks-dropzone]')[0] as HTMLElement;

    await optionsFor().onDrop(card, zone, 0, null);

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/items/1/move');
    expect(JSON.parse(String(init.body))).toEqual({ section_id: null, space_id: 21 });
  });

  it('sends at:"start" and no pair for a drop into an empty column', async () => {
    const fetching = answering(200, { success: true, completed: false });

    const root = board();

    await armMineCardDrag(root, { onCardMoved: vi.fn() });

    const card = root.querySelector('[data-task-id="3"]') as HTMLElement;
    const emptyZone = root.querySelectorAll('[data-tasks-dropzone]')[1] as HTMLElement;

    await optionsFor().onDrop(card, emptyZone, 0, { after_id: null, before_id: null });

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ section_id: 11, at: 'start' });
  });

  it('sends only section_id when neighbours is null — the engine could not resolve a pair', async () => {
    const fetching = answering(200, { success: true, completed: false });

    const root = board();

    await armMineCardDrag(root, { onCardMoved: vi.fn() });

    const card = root.querySelector('[data-task-id="1"]') as HTMLElement;
    const zone = root.querySelectorAll('[data-tasks-dropzone]')[0] as HTMLElement;

    await optionsFor().onDrop(card, zone, 0, null);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    // `card` sits in the FIRST dropzone, the unsectioned column (`data-section-id=""`).
    expect(JSON.parse(String(init.body))).toEqual({ section_id: null });
  });

  it('throws on a refused write, so web/drag/engine.ts\'s own refusedDrop restores and toasts — and reports onCardRefused', async () => {
    answering(200, { success: false, error: 'nope' });

    const root = board();
    const onCardRefused = vi.fn();

    await armMineCardDrag(root, { onCardMoved: vi.fn(), onCardRefused });

    const card = root.querySelector('[data-task-id="1"]') as HTMLElement;
    const zone = root.querySelectorAll('[data-tasks-dropzone]')[0] as HTMLElement;

    await expect(optionsFor().onDrop(card, zone, 0, null)).rejects.toThrow('nope');

    expect(onCardRefused).toHaveBeenCalledWith(1, 'nope');
  });

  it('falls back to the translated move_failed, never a bare English literal, when the server names no error', async () => {
    (window as unknown as Record<string, unknown>).PijuT = (key: string) => `t:${key}`;

    try {
      answering(200, { success: false, error: null });

      const root = board();

      await armMineCardDrag(root, { onCardMoved: vi.fn() });

      const card = root.querySelector('[data-task-id="1"]') as HTMLElement;
      const zone = root.querySelectorAll('[data-tasks-dropzone]')[0] as HTMLElement;

      await expect(optionsFor().onDrop(card, zone, 0, null)).rejects.toThrow('t:move_failed');
    } finally {
      delete (window as unknown as Record<string, unknown>).PijuT;
    }
  });

  it('a queued write marks the task pending and STOPS — is-done is never touched', async () => {
    answering(202, { success: true, queued: true });

    const root = board();
    const onCardQueued = vi.fn();
    const onCardCompleted = vi.fn();

    await armMineCardDrag(root, { onCardMoved: vi.fn(), onCardQueued, onCardCompleted });

    const card = root.querySelector('[data-task-id="1"]') as HTMLElement;
    const zone = root.querySelectorAll('[data-tasks-dropzone]')[0] as HTMLElement;

    await optionsFor().onDrop(card, zone, 0, null);

    expect(markTaskPending).toHaveBeenCalledWith(1);
    expect(onCardQueued).toHaveBeenCalledWith(1);
    expect(onCardCompleted).not.toHaveBeenCalled();
  });

  it('an ordinary success reports body.completed, exactly as the server answered — never guessed from the drop', async () => {
    answering(200, { success: true, completed: true });

    const root = board();
    const onCardCompleted = vi.fn();

    await armMineCardDrag(root, { onCardMoved: vi.fn(), onCardCompleted });

    const card = root.querySelector('[data-task-id="1"]') as HTMLElement;
    const zone = root.querySelectorAll('[data-tasks-dropzone]')[0] as HTMLElement;

    await optionsFor().onDrop(card, zone, 0, null);

    expect(onCardCompleted).toHaveBeenCalledWith(1, true);

    onCardCompleted.mockClear();
    answering(200, { success: true, completed: false });

    await optionsFor().onDrop(card, zone, 0, null);

    expect(onCardCompleted).toHaveBeenCalledWith(1, false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// The real markup — L12/C5's fix. Every selector this file exports, proved
// against `MineBoardView`'s ACTUAL rendered output rather than a hand-built
// fixture that can only ever agree with whichever string the source last
// used. A selector matching nothing throws nothing and passes every test
// above; this is the test that would have caught the defect.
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

function task(id: number, over: Partial<MineCardTask> = {}): MineCardTask {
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
    ...over,
  };
}

function icon(glyph: string): React.ReactNode {
  return <i className={glyph} />;
}

/** A realistic board: the unsectioned bucket, one real section, and the assigned arm — every column shape `MineBoardView.tsx` draws. */
function realBoardProps(): MineBoardViewProps {
  return {
    columns: [
      { column: { id: '', name: 'Unsectioned', hideKey: '', isDone: false }, tasks: [task(1), task(2)], putAway: false, hideDisabled: false, wipTooltip: null },
      { column: { id: '11', name: 'Doing', hideKey: '11', isDone: false }, tasks: [task(3)], putAway: false, hideDisabled: false, wipTooltip: null },
    ],
    assigned: { label: 'Assigned to you', tasks: [task(9)] },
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
  it('MINE_BOARD_CARD_SELECTOR matches every card in a real section column, and none of the assigned arm\'s', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} />);

    const matches = container.querySelectorAll(MINE_BOARD_CARD_SELECTOR);

    expect(matches.length).toBeGreaterThan(0);
    expect(Array.from(matches).map((el) => el.getAttribute('data-task-id'))).toEqual(['1', '2', '3']);
  });

  it('MINE_BOARD_DROPZONE_SELECTOR matches a real section column\'s own zone', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} />);

    expect(container.querySelectorAll(MINE_BOARD_DROPZONE_SELECTOR).length).toBeGreaterThan(0);
  });

  it('#tasks-board is the one real id selector, unchanged by any of this', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} />);

    expect(container.querySelector('#tasks-board')).not.toBeNull();
  });

  /**
   * ⚠️ A SELECTOR THAT MATCHES IS NOT YET A GESTURE THAT STARTS — the defect
   * this block's own docblock could not see. `web/drag/engine.ts:904-930`
   * refuses a `pointerdown` whose nearest `INTERACTIVE` ancestor lies INSIDE
   * the drag item, and `MineCard.tsx`'s open surfaces used to be real
   * `<button>`s (a `Pressable`'s default role), so every card matched
   * `MINE_BOARD_CARD_SELECTOR`, the engine armed, and a press on 58% of the
   * card's pixels — the title and the whole lower half — returned before
   * `item` was ever set. Measured on the real board at `/spaces/{space}
   * ?view=board`: a drag from the card's 5px spine moved it, a drag from its
   * title did nothing at all.
   */
  function refusedByEngine(surface: Element, card: Element): boolean {
    const interactive = surface.closest(INTERACTIVE);

    return interactive !== null && interactive !== card && card.contains(interactive);
  }

  it('the ⋯ is the ONLY thing on a card the engine refuses — the open surfaces are not controls', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} />);

    const cards = Array.from(container.querySelectorAll(MINE_BOARD_CARD_SELECTOR));

    expect(cards.length).toBeGreaterThan(0);

    for (const card of cards) {
      // `card.blade.php:119-193`'s own list, minus the source `<a>` these
      // fixtures give no `sourceLink` for: whatever else a card grows, a
      // press on it must still be able to start the drag.
      const refused = Array.from(card.querySelectorAll(INTERACTIVE)).filter((el) => refusedByEngine(el, card));

      expect(refused.map((el) => el.getAttribute('data-row-menu-for'))).toEqual([card.getAttribute('data-task-id')]);
    }
  });

  it('and a press on a real control ON the card still is — the guard has not been turned off', () => {
    const { container } = render(<MineBoardView {...realBoardProps()} />);

    const card = container.querySelector(MINE_BOARD_CARD_SELECTOR) as Element;
    const menu = card.querySelector('[data-row-menu]') as Element;

    expect(menu).not.toBeNull();
    expect(refusedByEngine(menu, card)).toBe(true);
  });
});
