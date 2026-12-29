/**
 * `useMineRowMove` — the Tier B half of `list-dnd.js`'s two endpoints.
 *
 * ⚠️ EVERY WRITE ASSERTS THE EXACT URL, BODY AND HEADERS IT SENDS, never merely
 * that a call happened — `useMineSections.test.ts`'s own rule, after a prior
 * round of this migration shipped 29 defects under a green suite that asserted
 * clicks rather than payloads.
 *
 * ⚠️ AND THE PAYLOAD TESTS ARE WHERE WINDOWING IS ACTUALLY CHECKED. The DOM can
 * only name the MOUNTED row above and below a drop; what goes on the wire is
 * read off the caller's WHOLE group afterwards. A drop at the top of the mounted
 * band whose `afterId` is null must still send the real row above it, or the
 * server files it at the head of a list the reader never saw.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('../../../write', () => ({ post }));

// ⚠️ `flashSay` NOW ANSWERS AN id, NOT A `boolean` — `seams.ts`'s own
// docblock. `childMoveUndo.ts` (below, via `offerChildMoveUndo`) reads it
// back to dismiss its own offer's toast — on supersede, on refusal-retry,
// and once its write lands; see that file's own docblock for why it does
// NOT dismiss on press the way `web/undo.ts` does.
const { flash, flashSay, dismissFlash, setFlashActionBusy, markTaskPending } = vi.hoisted(() => ({
  flash: vi.fn(),
  flashSay: vi.fn(),
  dismissFlash: vi.fn(),
  // `childMoveUndo.ts` greys its own "Undo" for the length of the round trip
  // its press starts — the affordance `.tasks-undo-press[disabled]` painted
  // before the port; stubbed here because this file drives that press.
  setFlashActionBusy: vi.fn(),
  markTaskPending: vi.fn(),
}));

vi.mock('../../../seams', () => ({ flash, flashSay, dismissFlash, setFlashActionBusy, markTaskPending, enableDrag: vi.fn() }));

import { useMineRowMove, type MineMovedRow, type UseMineRowMoveResult } from '../useMineRowMove';
import type { MineSurface } from '../minePlacement';
import type { MineRowGroupRef } from '../mineRowOrder';
import type { MineRowDrop } from '../rowDrag';

type Body = Record<string, unknown>;

function ok(body: Body = { success: true }): { kind: 'ok'; body: Body } {
  return { kind: 'ok', body };
}

function refused(error: string | null = 'That section is on another board'): {
  kind: 'refused';
  error: string | null;
  body: Body;
} {
  return { kind: 'refused', error, body: {} };
}

function queued(): { kind: 'queued' } {
  return { kind: 'queued' };
}

const ALONE: MineMovedRow = { hasSubtree: false, done: false };

/** Four groups: two real sections, one derived bucket between them, and the assigned group. */
function groups(): MineRowGroupRef[] {
  return [
    { key: 'section-11', sectionId: '11', role: 'section', collapsed: false, ids: ['7', '8', '9'] },
    { key: 'overdue', sectionId: null, role: 'bucket', collapsed: false, ids: ['21'] },
    { key: 'section-12', sectionId: '12', role: 'section', collapsed: false, ids: ['12'] },
    { key: 'unsectioned', sectionId: '', role: 'section', collapsed: false, ids: [] },
    { key: 'assigned', sectionId: null, role: 'foreign', collapsed: false, ids: ['31'] },
  ];
}

function drop(over: Partial<MineRowDrop> = {}): MineRowDrop {
  return { rowId: '7', groupKey: 'section-11', afterId: null, beforeId: null, atEnd: false, mountedIndex: 0, ...over };
}

function setUp(spaceId: number | string | null = 3, surface: MineSurface = 'mine') {
  const onNeedsRedraw = vi.fn();
  const onRefused = vi.fn();
  const { result } = renderHook(() => useMineRowMove({ spaceId, surface, onNeedsRedraw, onRefused }));

  return { result, onNeedsRedraw, onRefused };
}

function bodyOf(index = 0): Body {
  return post.mock.calls[index][1] as Body;
}

function headersOf(index = 0): Record<string, string> | undefined {
  return post.mock.calls[index][2] as Record<string, string> | undefined;
}

/** What the caller is about to draw, with any pending move applied. */
/**
 * The groups as the CONTAINER would hand them to a second move — the wire's own
 * groups with any standing plan applied, which is exactly what
 * `ListHost.tsx`'s `moveGroups` is built from (`drawnGroups` =
 * `rowMove.orderRows(...)`). A test that passed the raw wire order for the
 * second gesture would be testing a caller nobody writes.
 */
function drawnGroups(result: { current: UseMineRowMoveResult }): MineRowGroupRef[] {
  const order = drawn(result);

  return groups().map((group) => ({ ...group, ids: (order[group.key] ?? []).map(String) }));
}

function drawn(result: { current: UseMineRowMoveResult }): Record<string, number[]> {
  const shaped = groups().map((group) => ({ key: group.key, rows: group.ids.map((id) => ({ id: Number(id) })) }));
  const out: Record<string, number[]> = {};

  result.current.orderRows(shaped).forEach((group) => {
    out[group.key] = group.rows.map((row) => row.id);
  });

  return out;
}

let nextFlashId = 1;

beforeEach(() => {
  post.mockReset();
  post.mockResolvedValue(ok());
  flash.mockReset();
  markTaskPending.mockReset();
  flashSay.mockReset();
  flashSay.mockImplementation(() => nextFlashId++);
  dismissFlash.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * The action `offerChildMoveUndo` last handed `flashSay` — `Flash.tsx` would
 * draw this as the pressable "Undo" word inside the toast; there is no DOM
 * node to find here, so a test presses it by calling `onPress()` directly.
 */
function lastChildUndoAction(): { onPress: () => void } {
  const call = flashSay.mock.calls.at(-1);

  return call?.[2] as { onPress: () => void };
}

describe('a reorder inside one group', () => {
  it('posts the section, the pair and the page own space — and no position', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '8', beforeId: '9' }), row: ALONE });
    });

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/mine/items/7/place');
    expect(bodyOf()).toEqual({ section_id: 11, after_id: '8', before_id: '9' });
    expect(bodyOf()).not.toHaveProperty('position');
  });

  // ── The surface's own fork — `minePlacement.ts`. ─────────────────────────

  it('on a BOARD posts /items/{id}/move and names the board, for a TOP-LEVEL row', async () => {
    // ⚠️ THIS IS THE SILENT PAIR, BOTH HALVES. `/mine/items/{id}/place` on a
    // board 422s for a real section (`MineVocabulary::place()` validates
    // `section_id` against the reader's PERSONAL board) and, for the
    // unsectioned bucket, SUCCEEDS while writing a personal row nobody else on
    // the board can see; and `/items/{id}/move` with no `space_id` is answered
    // 200 while reordering the task's HOME board (`board-dnd.js:76-85`). The
    // body is asserted whole, not just the url.
    const { result } = setUp(13, 'board');

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '8', beforeId: '9' }), row: ALONE });
    });

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/items/7/move');
    expect(bodyOf()).toEqual({ section_id: 11, after_id: '8', before_id: '9', space_id: 13 });
  });

  it('on a board the keyboard move takes the same endpoint and the same key', async () => {
    const { result } = setUp(13, 'board');

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '7', groupKey: 'section-11', direction: 1, row: ALONE });
    });

    expect(post.mock.calls[0][0]).toBe('/items/7/move');
    expect(bodyOf()).toMatchObject({ section_id: 11, space_id: 13 });
  });

  it('on a board a children: sibling reorder is unchanged — it was already the board endpoint', async () => {
    const { result } = setUp(13, 'board');
    const withChildren = [
      ...groups(),
      { key: 'children:7', sectionId: '11', role: 'section' as const, collapsed: false, ids: ['70', '71', '72'] },
    ];

    await act(async () => {
      result.current.onRowDropped({
        groups: withChildren,
        drop: drop({ rowId: '72', groupKey: 'children:7', afterId: '70', beforeId: '71' }),
        row: ALONE,
      });
    });

    expect(post.mock.calls[0][0]).toBe('/items/72/move');
    expect(bodyOf()).toEqual({ section_id: 11, after_id: '70', before_id: '71', space_id: 13 });
  });

  it('omits space_id rather than sending 0 when a board page names no usable space', async () => {
    const { result } = setUp(0, 'board');

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '8', beforeId: '9' }), row: ALONE });
    });

    expect(post.mock.calls[0][0]).toBe('/items/7/move');
    expect(bodyOf()).toEqual({ section_id: 11, after_id: '8', before_id: '9' });
  });

  it('defaults to /mine when no surface is named — every caller before the board port', async () => {
    const onNeedsRedraw = vi.fn();
    const { result } = renderHook(() => useMineRowMove({ spaceId: 3, onNeedsRedraw }));

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '8', beforeId: '9' }), row: ALONE });
    });

    expect(post.mock.calls[0][0]).toBe('/mine/items/7/place');
    expect(bodyOf()).not.toHaveProperty('space_id');
  });

  // ⚠️ THE PAIR THE DOM NAMED IS NOT THE PAIR THAT IS SENT. `afterId: null` at
  // the top of the mounted band means "no MOUNTED row that way"; the group's own
  // order is what says whether there is a row there at all.
  it('reads the pair back off the callers whole group, not off the mounted band', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '9', afterId: null, beforeId: '8' }), row: ALONE });
    });

    expect(bodyOf()).toEqual({ section_id: 11, after_id: '7', before_id: '8' });
  });

  it('says an explicit null for the head of the group', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '9', afterId: null, beforeId: '7' }), row: ALONE });
    });

    expect(bodyOf()).toEqual({ section_id: 11, after_id: null, before_id: '7' });
  });

  it('draws the new order at once, without waiting for the server', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '9', beforeId: null }), row: ALONE });
    });

    expect(drawn(result)['section-11']).toEqual([8, 9, 7]);
  });

  // ⚠️ "a notification for a release in the original place read as the page
  // claiming work it had not done" — `list-dnd.js:1073-1085`.
  it('posts nothing at all for a drop onto the rows own slot', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '8', afterId: '7', beforeId: '9' }), row: ALONE });
    });

    expect(post).not.toHaveBeenCalled();
  });

  // ⚠️ THE SPACE IS NEVER NAMED NOW, WHATEVER THE PAGE SAYS. A top-level
  // placement writes `mine_links` — person-scoped, no tenant — so the key has
  // no meaning on this endpoint; a page WITH a space id sends the same body a
  // page without one does.
  it('names no space on a placement, with or without one on the page', async () => {
    const withSpace = setUp();

    await act(async () => {
      withSpace.result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '8', beforeId: '9' }), row: ALONE });
    });

    const none = setUp(null);

    await act(async () => {
      none.result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '8', beforeId: '9' }), row: ALONE });
    });

    expect(post.mock.calls[0][0]).toBe('/mine/items/7/place');
    expect(post.mock.calls[1][0]).toBe('/mine/items/7/place');
    expect(bodyOf(0)).toEqual({ section_id: 11, after_id: '8', before_id: '9' });
    expect(bodyOf(1)).toEqual(bodyOf(0));
  });
});

describe('a cross-group drop', () => {
  it('posts the arriving sections id and the pair it landed between', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({
        groups: groups(),
        drop: drop({ rowId: '7', groupKey: 'section-12', afterId: '12', beforeId: null }),
        row: ALONE,
      });
    });

    expect(bodyOf()).toEqual({ section_id: 12, after_id: '12', before_id: null });
  });

  it('takes the row out of the group it left and puts it in the one it joined', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({
        groups: groups(),
        drop: drop({ rowId: '7', groupKey: 'section-12', afterId: '12', beforeId: null }),
        row: ALONE,
      });
    });

    expect(drawn(result)['section-11']).toEqual([8, 9]);
    expect(drawn(result)['section-12']).toEqual([12, 7]);
  });

  // ⚠️ `''` IS A REAL ANSWER AND BECOMES `null` ON THE WIRE, never `0`.
  it('sends a null section for the unsectioned bucket, and at:start for its empty group', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '7', groupKey: 'unsectioned' }), row: ALONE });
    });

    expect(bodyOf()).toEqual({ section_id: null, at: 'start' });
  });

  it('refuses a derived bucket and the assigned group outright', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ groupKey: 'overdue' }), row: ALONE });
      result.current.onRowDropped({ groups: groups(), drop: drop({ groupKey: 'assigned' }), row: ALONE });
      result.current.onRowDropped({ groups: groups(), drop: drop({ groupKey: 'gone' }), row: ALONE });
    });

    expect(post).not.toHaveBeenCalled();
  });
});

describe('a drop on a collapsed sections head', () => {
  it('appends to that sections end and names the pair the order gives', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({
        groups: groups(),
        drop: drop({ rowId: '7', groupKey: 'section-12', atEnd: true }),
        row: ALONE,
      });
    });

    expect(bodyOf()).toEqual({ section_id: 12, after_id: '12', before_id: null });
    expect(drawn(result)['section-12']).toEqual([12, 7]);
  });

  it('says at:start when the folded section holds nothing yet', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({
        groups: groups(),
        drop: drop({ rowId: '7', groupKey: 'unsectioned', atEnd: true }),
        row: ALONE,
      });
    });

    expect(bodyOf()).toEqual({ section_id: null, at: 'start' });
  });
});

describe('a pair that names nothing this group holds', () => {
  // ⚠️ A DROP INTO BLANK SPACE THE WINDOW IS STANDING IN FOR. `at: 'start'`
  // there would move the row to the head of a list the reader could not see.
  it('posts nothing, says so, and asks for the list again', async () => {
    const { result, onNeedsRedraw, onRefused } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '7', afterId: null, beforeId: null }), row: ALONE });
    });

    expect(post).not.toHaveBeenCalled();
    expect(flash).toHaveBeenCalledWith('move_failed', 'danger');
    expect(onRefused).toHaveBeenCalledWith('move_failed');
    expect(onNeedsRedraw).toHaveBeenCalledTimes(1);
  });

  it('falls through a stale half of the pair rather than refusing the drop', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '7', afterId: '404', beforeId: '9' }), row: ALONE });
    });

    expect(bodyOf()).toEqual({ section_id: 11, after_id: '8', before_id: '9' });
  });
});

describe('a refusal', () => {
  it('puts the previous order back and says what the server said', async () => {
    post.mockResolvedValue(refused());

    const { result, onRefused } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '9', beforeId: null }), row: ALONE });
    });

    expect(drawn(result)['section-11']).toEqual([7, 8, 9]);
    expect(flash).toHaveBeenCalledWith('That section is on another board', 'danger');
    expect(onRefused).toHaveBeenCalledWith('That section is on another board');
  });

  // ⚠️ `move_failed`, NOT `save_failed` — `web/drag/helpers.ts:794`'s own word.
  it('falls back to move_failed when the server said nothing', async () => {
    post.mockResolvedValue(refused(null));

    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '9', beforeId: null }), row: ALONE });
    });

    expect(flash).toHaveBeenCalledWith('move_failed', 'danger');
  });

  it('does NOT redraw after a pointer drop — the rollback IS the redraw', async () => {
    post.mockResolvedValue(refused());

    const { onNeedsRedraw, result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '9', beforeId: null }), row: ALONE });
    });

    expect(onNeedsRedraw).not.toHaveBeenCalled();
  });

  // The refusal lands a round trip late; by then the reader may have moved
  // something else, and putting the previous order back would undo a move the
  // server never refused.
  it('leaves a LATER move alone when an earlier one comes back refused', async () => {
    let settleFirst: (answer: unknown) => void = () => {};

    post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settleFirst = resolve;
        })
    );
    post.mockResolvedValue(ok());

    const { result } = setUp();

    act(() => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '7', afterId: '9', beforeId: null }), row: ALONE });
    });

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '9', afterId: null, beforeId: '7' }), row: ALONE });
    });

    const second = drawn(result)['section-11'];

    await act(async () => {
      settleFirst(refused());
    });

    expect(drawn(result)['section-11']).toEqual(second);
  });
});

describe('a held write', () => {
  it('carries the offline header only for a row that travels alone', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '9', beforeId: null }), row: ALONE });
      result.current.onRowDropped({
        groups: groups(),
        drop: drop({ rowId: '8', afterId: '9', beforeId: null }),
        row: { hasSubtree: true, done: false },
      });
    });

    expect(headersOf(0)).toEqual({ 'X-Offline-Queue': '1' });
    expect(headersOf(1)).toBeUndefined();
  });

  it('keeps the optimistic order, marks the task pending, and never redraws', async () => {
    post.mockResolvedValue(queued());

    const { result, onNeedsRedraw } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '9', beforeId: null }), row: ALONE });
    });

    expect(markTaskPending).toHaveBeenCalledWith('7');
    expect(drawn(result)['section-11']).toEqual([8, 9, 7]);
    expect(onNeedsRedraw).not.toHaveBeenCalled();
    expect(flash).not.toHaveBeenCalled();
  });
});

describe('what a successful move still owes a redraw', () => {
  it('redraws when the server says the task completed', async () => {
    post.mockResolvedValue(ok({ success: true, completed: true }));

    const { result, onNeedsRedraw } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '9', beforeId: null }), row: ALONE });
    });

    expect(onNeedsRedraw).toHaveBeenCalledTimes(1);
  });

  it('redraws for a row with sub-tasks and for one that is already done', async () => {
    const { result, onNeedsRedraw } = setUp();

    await act(async () => {
      result.current.onRowDropped({
        groups: groups(),
        drop: drop({ afterId: '9', beforeId: null }),
        row: { hasSubtree: true, done: false },
      });
    });

    await act(async () => {
      result.current.onRowDropped({
        groups: groups(),
        drop: drop({ rowId: '8', afterId: '9', beforeId: null }),
        row: { hasSubtree: false, done: true },
      });
    });

    expect(onNeedsRedraw).toHaveBeenCalledTimes(2);
  });

  it('leaves an ordinary reorder alone', async () => {
    const { result, onNeedsRedraw } = setUp();

    await act(async () => {
      result.current.onRowDropped({ groups: groups(), drop: drop({ afterId: '9', beforeId: null }), row: ALONE });
    });

    expect(onNeedsRedraw).not.toHaveBeenCalled();
  });
});

describe('Alt + arrows', () => {
  it('swaps with the neighbour above, posting the same payload a drag does', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '8', groupKey: 'section-11', direction: -1, row: ALONE });
    });

    expect(post.mock.calls[0][0]).toBe('/mine/items/8/place');
    expect(bodyOf()).toEqual({ section_id: 11, after_id: null, before_id: '7' });
    expect(drawn(result)['section-11']).toEqual([8, 7, 9]);
  });

  it('swaps with the neighbour below', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '8', groupKey: 'section-11', direction: 1, row: ALONE });
    });

    expect(bodyOf()).toEqual({ section_id: 11, after_id: '9', before_id: null });
    expect(drawn(result)['section-11']).toEqual([7, 9, 8]);
  });

  // ⚠️ Entering from above lands at the section's start; climbing into a section
  // from below lands at its end — `list-dnd.js:2229-2237`.
  it('crosses DOWN into the next real section, at its start, stepping over the bucket', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '9', groupKey: 'section-11', direction: 1, row: ALONE });
    });

    expect(post.mock.calls[0][0]).toBe('/mine/items/9/place');
    expect(bodyOf()).toEqual({ section_id: 12, after_id: null, before_id: '12' });
    expect(drawn(result)['section-11']).toEqual([7, 8]);
    expect(drawn(result)['section-12']).toEqual([9, 12]);
  });

  it('crosses UP into the previous real section, at its end', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '12', groupKey: 'section-12', direction: -1, row: ALONE });
    });

    expect(bodyOf()).toEqual({ section_id: 11, after_id: '9', before_id: null });
    expect(drawn(result)['section-12']).toEqual([]);
    expect(drawn(result)['section-11']).toEqual([7, 8, 9, 12]);
  });

  it('stands still at the top of the first section — there is nowhere above it', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '7', groupKey: 'section-11', direction: -1, row: ALONE });
    });

    expect(post).not.toHaveBeenCalled();
  });

  it('stands still at the bottom of the last one, with only the assigned group below it', async () => {
    const { result } = setUp();
    const last = groups().filter((group) => group.key !== 'unsectioned');

    await act(async () => {
      result.current.keyMove({ groups: last, rowId: '12', groupKey: 'section-12', direction: 1, row: ALONE });
    });

    expect(post).not.toHaveBeenCalled();
  });

  it('crosses into a real section that holds nothing yet, and says at:start', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '12', groupKey: 'section-12', direction: 1, row: ALONE });
    });

    expect(bodyOf()).toEqual({ section_id: null, at: 'start' });
  });

  // ⚠️ COLLAPSED sections are SKIPPED, not entered — the focus a keyboard
  // reader is steering by would silently fall to `<body>`.
  it('steps over a folded section on the way', async () => {
    const { result } = setUp();
    const folded = groups().map((group) =>
      group.key === 'section-12' ? { ...group, collapsed: true } : group
    );

    await act(async () => {
      result.current.keyMove({ groups: folded, rowId: '9', groupKey: 'section-11', direction: 1, row: ALONE });
    });

    expect(bodyOf()).toEqual({ section_id: null, at: 'start' });
  });

  it('refuses a group with no order to write, and a row it cannot find', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '21', groupKey: 'overdue', direction: 1, row: ALONE });
      result.current.keyMove({ groups: groups(), rowId: '404', groupKey: 'section-11', direction: 1, row: ALONE });
    });

    expect(post).not.toHaveBeenCalled();
  });

  // ⚠️ `keyMoveFailed()` (`list-dnd.js:2290-2293`) TOASTS *AND* REDRAWS — the
  // keyboard move already moved the row on screen before the write was sent.
  it('toasts AND redraws when the server refuses', async () => {
    post.mockResolvedValue(refused('Out of order'));

    const { result, onNeedsRedraw } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '8', groupKey: 'section-11', direction: -1, row: ALONE });
    });

    expect(flash).toHaveBeenCalledWith('Out of order', 'danger');
    expect(onNeedsRedraw).toHaveBeenCalledTimes(1);
    expect(drawn(result)['section-11']).toEqual([7, 8, 9]);
  });
});

describe('a reparent', () => {
  it('posts the new parent, says append in words, and never names a section', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowNested({ rowId: '8', parentId: '7' });
    });

    expect(post.mock.calls[0][0]).toBe('/items/8/parent');
    expect(bodyOf()).toEqual({ parent_task_id: 7, at: 'end', space_id: 3 });
    expect(headersOf()).toBeUndefined();
  });

  it('promotes to the top level with an explicit null', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.onRowNested({ rowId: '8', parentId: null });
    });

    expect(bodyOf()).toEqual({ parent_task_id: null, at: 'end', space_id: 3 });
  });

  // ⚠️ EVERY SUCCESSFUL REPARENT REDRAWS, NEVER PATCHES — `list-dnd.js:1017-1021`.
  it('always redraws, and moves nothing optimistically', async () => {
    const { result, onNeedsRedraw } = setUp();

    await act(async () => {
      result.current.onRowNested({ rowId: '8', parentId: '7' });
    });

    expect(onNeedsRedraw).toHaveBeenCalledTimes(1);
    expect(drawn(result)['section-11']).toEqual([7, 8, 9]);
  });

  it('says what the server said and redraws nothing when it refuses', async () => {
    post.mockResolvedValue(refused('That would make a ring'));

    const { result, onNeedsRedraw, onRefused } = setUp();

    await act(async () => {
      result.current.onRowNested({ rowId: '8', parentId: '7' });
    });

    expect(flash).toHaveBeenCalledWith('That would make a ring', 'danger');
    expect(onRefused).toHaveBeenCalledWith('That would make a ring');
    expect(onNeedsRedraw).not.toHaveBeenCalled();
  });
});

/**
 * The keyboard reorder's live region — `list-dnd.js:2060-2090`, `:2217`, `:2263`.
 *
 * ⚠️ THE ROW KEEPS THE FOCUS ACROSS THE MOVE, so focus alone announces
 * nothing: without these words a screen-reader reader pressing `Alt`+an arrow
 * hears silence and cannot tell a refused move from one that worked. Verified
 * ABSENT in a real browser on 2026-09-10 before this was built — the page had
 * no `[aria-live]` node at all while the Blade page had `tasks-sr-only`.
 */
describe('what a keyboard move says out loud', () => {
  const said = (): string[] => [...document.querySelectorAll('[aria-live]')].map((node) => node.textContent ?? '');

  // ⚠️ THE REGION OUTLIVES A TEST, AND THAT IS THE POINT OF IT. It is created
  // once per document and never removed, so what one test announced is still
  // on screen for the next one to read — which is how the "says nothing"
  // assertions below came back green against the previous test's words the
  // first time they were written. Detaching it is what the hook's own
  // `document.body.contains()` check exists to survive.
  beforeEach(() => {
    document.querySelectorAll('[aria-live]').forEach((node) => node.remove());
  });

  /**
   * ⚠️ ON MOUNT, NOT ON FIRST USE — `list-dnd.js:2068-2075` in its own words:
   * "a region created and filled in the same tick is routinely silent, and the
   * first Alt+Arrow is exactly the press that teaches the reader the key does
   * anything." Vanilla appends it at module init. Found by review, 2026-09-10.
   */
  it('puts the empty region on the document before anything has moved', () => {
    setUp();

    const regions = [...document.querySelectorAll('[aria-live]')];

    expect(regions).toHaveLength(1);
    expect(regions[0].textContent).toBe('');
  });

  it('creates ONE region, hidden the way a live region may be hidden — never display:none', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '8', groupKey: 'section-11', direction: -1, row: ALONE });
    });
    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '8', groupKey: 'section-11', direction: 1, row: ALONE });
    });

    const regions = [...document.querySelectorAll('[aria-live]')];

    expect(regions).toHaveLength(1);
    expect(regions[0].getAttribute('aria-live')).toBe('polite');
    // `.tasks-sr-only` (`app.css:11740-11751`) is the clip recipe; `display:
    // none` would silence the region entirely, which is the one thing this
    // class exists to avoid.
    expect(regions[0].className).toBe('tasks-sr-only');
  });

  it('says which way a swap went', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '8', groupKey: 'section-11', direction: -1, row: ALONE });
    });
    await vi.waitFor(() => expect(said()).toEqual(['moved_up']));

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '8', groupKey: 'section-11', direction: 1, row: ALONE });
    });
    await vi.waitFor(() => expect(said()).toEqual(['moved_down']));
  });

  it('names the SECTION a crossing landed in, not the direction it went', async () => {
    const named = groups().map((group) => (group.key === 'section-12' ? { ...group, name: 'Shipped' } : group));
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: named, rowId: '9', groupKey: 'section-11', direction: 1, row: ALONE });
    });

    // ⚠️ THE KEY, NOT THE SENTENCE — this suite loads no translations, and
    // `useMineSections.test.ts:220` asserts `'save_failed'` for the same
    // reason. What matters here is WHICH key, and that the section's name is
    // what it was given: `t('moved_to_section', { name })`.
    await vi.waitFor(() => expect(said()).toEqual(['moved_to_section']));
  });

  it('says nothing at all rather than "undefined" when a group carries no name', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '9', groupKey: 'section-11', direction: 1, row: ALONE });
    });

    // The move still happened — this is about the words, not the write.
    expect(post).toHaveBeenCalledTimes(1);
    expect(said().join('')).toBe('');
  });

  it('stays silent for a press that moves nothing — the row at the top of the first section', async () => {
    const { result } = setUp();

    await act(async () => {
      result.current.keyMove({ groups: groups(), rowId: '7', groupKey: 'section-11', direction: -1, row: ALONE });
    });

    expect(said().join('')).toBe('');
  });
});

describe('orderRows', () => {
  it('hands the caller its own groups back while nothing is pending', () => {
    const { result } = setUp();

    expect(drawn(result)).toEqual({
      'section-11': [7, 8, 9],
      overdue: [21],
      'section-12': [12],
      unsectioned: [],
      assigned: [31],
    });
  });

  /**
   * ⚠️ TWO MOVES IN A ROW, WHICH IS WHERE THIS BROKE. A `MineRowPlan` names
   * only the groups ONE move touched, and an ordinary successful move
   * deliberately never redraws — so `groups()` below is still the PRE-move
   * wire order on every render. A plan that replaced rather than merged
   * therefore drew the first move back out. Found by review, 2026-09-10.
   */
  describe('a second move while the first still stands', () => {
    it('keeps a cross-group move drawn when the next move is somewhere else entirely', async () => {
      const { result } = setUp();

      await act(async () => {
        result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '9', groupKey: 'section-12', afterId: '12', beforeId: null }), row: ALONE });
      });

      expect(drawn(result)['section-12']).toEqual([12, 9]);
      expect(drawn(result)['section-11']).toEqual([7, 8]);

      await act(async () => {
        result.current.keyMove({ groups: groups(), rowId: '21', groupKey: 'overdue', direction: 1, row: ALONE });
      });

      // The first move is still on screen. Before the fix this read
      // `[7, 8, 9]` / `[12]` — the wire's own order, with move one erased.
      expect(drawn(result)['section-12']).toEqual([12, 9]);
      expect(drawn(result)['section-11']).toEqual([7, 8]);
    });

    it('keeps BOTH moves when the second one lands in a group the first one changed', async () => {
      const { result } = setUp();

      await act(async () => {
        result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '9', groupKey: 'section-12', afterId: '12', beforeId: null }), row: ALONE });
      });

      // ⚠️ THE DRAWN ORDER, NOT THE WIRE'S — see `drawnGroups()`. `section-11`
      // now holds two rows where the wire still says three, which is exactly
      // the set mismatch that used to throw the whole plan away.
      await act(async () => {
        result.current.onRowDropped({ groups: drawnGroups(result), drop: drop({ rowId: '7', groupKey: 'section-11', afterId: '8', beforeId: null }), row: ALONE });
      });

      expect(drawn(result)['section-11']).toEqual([8, 7]);
      expect(drawn(result)['section-12']).toEqual([12, 9]);
    });

    it('a refusal of the SECOND move puts back what stood before it, not before both', async () => {
      const { result } = setUp();

      await act(async () => {
        result.current.onRowDropped({ groups: groups(), drop: drop({ rowId: '9', groupKey: 'section-12', afterId: '12', beforeId: null }), row: ALONE });
      });

      post.mockResolvedValue(refused('Not there'));

      await act(async () => {
        result.current.onRowDropped({ groups: drawnGroups(result), drop: drop({ rowId: '7', groupKey: 'section-11', afterId: '8', beforeId: null }), row: ALONE });
      });

      // Move one survives its neighbour's refusal.
      expect(drawn(result)['section-12']).toEqual([12, 9]);
      expect(drawn(result)['section-11']).toEqual([7, 8]);
    });
  });
});

describe('expanded child movement', () => {
  const treeGroups = (): MineRowGroupRef[] => [...groups(),
    { key: 'children:7', sectionId: '11', role: 'section', collapsed: false, ids: ['70', '71'] },
    { key: 'children:8', sectionId: '11', role: 'section', collapsed: false, ids: ['80'] },
  ];
  it('reparents into the exact visible sibling slot without offline queueing', async () => {
    const { result, onNeedsRedraw } = setUp();
    await act(async () => result.current.onRowDropped({ groups: treeGroups(), row: ALONE,
      drop: drop({ rowId: '70', groupKey: 'children:8', beforeId: '80' }) }));
    expect(post).toHaveBeenCalledWith('/items/70/parent', { parent_task_id: 8, after_id: null, before_id: '80', space_id: 3 });
    expect(onNeedsRedraw).toHaveBeenCalledOnce();
  });
  it('promotes into a section with its exact neighbours', async () => {
    const { result } = setUp();
    await act(async () => result.current.onRowDropped({ groups: treeGroups(), row: ALONE,
      drop: drop({ rowId: '70', groupKey: 'section-12', afterId: '12' }) }));
    expect(post).toHaveBeenCalledWith('/items/70/parent', { parent_task_id: null, section_id: 12, after_id: '12', before_id: null, space_id: 3 });
  });
  // ⚠️ THE ONE MOVE THAT DID NOT BECOME A PLACE. A sibling order is a fact
  // about the parent's board — `mine_links` holds one place per person per
  // task and has no notion of "second child of 7" — so a `children:` group
  // keeps `/items/{id}/move`, `space_id` and all.
  it('reorders siblings through the board endpoint, naming the space', async () => {
    const { result } = setUp();
    await act(async () => result.current.onRowDropped({ groups: treeGroups(), row: ALONE,
      drop: drop({ rowId: '71', groupKey: 'children:7', beforeId: '70' }) }));
    expect(post.mock.calls[0][0]).toBe('/items/71/move');
    expect(bodyOf()).toEqual({ section_id: 11, after_id: null, before_id: '70', space_id: 3 });
  });
  it('keeps a child at its sibling boundary on keyboard movement', async () => {
    const { result } = setUp();
    await act(async () => result.current.keyMove({ groups: treeGroups(), row: ALONE, rowId: '70', groupKey: 'children:7', direction: -1 }));
    expect(post).not.toHaveBeenCalled();
  });
});

it('offers a child sibling undo carrying the original neighbours and retries refusals', async () => {
  const { result, onNeedsRedraw } = setUp();
  const childGroups: MineRowGroupRef[] = [{ key: 'children:7', sectionId: '11', role: 'section', collapsed: false, ids: ['70', '71', '72'] }];
  await act(async () => result.current.onRowDropped({ groups: childGroups, row: ALONE, drop: drop({ rowId: '71', groupKey: 'children:7', beforeId: '70' }) }));
  expect(flashSay).toHaveBeenCalledOnce();
  post.mockResolvedValueOnce(refused('Cannot move now'));
  await act(async () => lastChildUndoAction().onPress());
  expect(post).toHaveBeenLastCalledWith('/items/71/move', { section_id: 11, after_id: '70', before_id: '72', space_id: 3 });
  expect(onNeedsRedraw).not.toHaveBeenCalled();
  // The refusal dismissed the old toast and put the offer back as a FRESH
  // one — a second `flashSay` call, carrying a fresh action (`childMoveUndo.ts`
  // does not dismiss on press the way `web/undo.ts` does; see that file's
  // own docblock for why).
  expect(flashSay).toHaveBeenCalledTimes(2);
  await act(async () => lastChildUndoAction().onPress());
  expect(onNeedsRedraw).toHaveBeenCalledOnce();
});

it('projects independent child plans alongside a complete cross-section plan', async () => {
  const { result } = setUp();
  const a: MineRowGroupRef = { key: 'children:7', sectionId: '11', role: 'section', collapsed: false, ids: ['70', '71'] };
  const b: MineRowGroupRef = { key: 'children:8', sectionId: '11', role: 'section', collapsed: false, ids: ['80', '81'] };
  await act(async () => result.current.onRowDropped({ groups: [a, b], row: ALONE, drop: drop({ rowId: '70', groupKey: a.key, afterId: '71' }) }));
  await act(async () => result.current.onRowDropped({ groups: [a, b], row: ALONE, drop: drop({ rowId: '80', groupKey: b.key, afterId: '81' }) }));
  const project = (g: MineRowGroupRef) => result.current.orderRows([{ key: g.key, rows: g.ids.map(id => ({ id: Number(id) })) }])[0].rows.map(row => String(row.id));
  expect(project(a)).toEqual(['71', '70']);
  expect(project(b)).toEqual(['81', '80']);
  await act(async () => result.current.onRowDropped({ groups: groups(), row: ALONE, drop: drop({ rowId: '7', groupKey: 'section-12', afterId: '12' }) }));
  expect(project(a)).toEqual(['71', '70']);
  const top = groups().map(g => ({ key: g.key, rows: g.ids.map(id => ({ id: Number(id) })) }));
  expect(result.current.orderRows(top).find(g => g.key === 'section-12')!.rows.map(r => String(r.id))).toEqual(['12', '7']);
  // Missing half of a section transfer must still refuse partial projection.
  expect(result.current.orderRows(top.filter(g => g.key !== 'section-11')).find(g => g.key === 'section-12')!.rows.map(r => String(r.id))).toEqual(['12']);
});

it('retires only the undone child plan and preserves it while Undo is refused', async () => {
  const { result } = setUp();
  const a: MineRowGroupRef = { key: 'children:7', sectionId: '11', role: 'section', collapsed: false, ids: ['70', '71'] };
  const project = () => result.current.orderRows([{ key: a.key, rows: a.ids.map(id => ({ id: Number(id) })) }])[0].rows.map(row => String(row.id));
  await act(async () => result.current.onRowDropped({ groups: [a], row: ALONE, drop: drop({ rowId: '70', groupKey: a.key, afterId: '71' }) }));
  post.mockResolvedValueOnce(refused('No'));
  await act(async () => lastChildUndoAction().onPress());
  expect(project()).toEqual(['71', '70']);
  await act(async () => lastChildUndoAction().onPress());
  expect(project()).toEqual(['70', '71']);
});

it('does not discard a newer sibling order when an older Undo finishes', async () => {
  const { result } = setUp();
  const initial: MineRowGroupRef = { key: 'children:7', sectionId: '11', role: 'section', collapsed: false, ids: ['70', '71', '72'] };
  await act(async () => result.current.onRowDropped({ groups: [initial], row: ALONE, drop: drop({ rowId: '70', groupKey: initial.key, afterId: '71', beforeId: '72' }) }));
  let answerUndo!: (value: ReturnType<typeof ok>) => void;
  post.mockReturnValueOnce(new Promise(resolve => { answerUndo = resolve; }));
  await act(async () => lastChildUndoAction().onPress());
  await act(async () => result.current.onRowDropped({ groups: [{ ...initial, ids: ['71', '70', '72'] }], row: ALONE, drop: drop({ rowId: '72', groupKey: initial.key, beforeId: '71' }) }));
  await act(async () => answerUndo(ok()));
  expect(result.current.orderRows([{ key: initial.key, rows: initial.ids.map(id => ({ id: Number(id) })) }])[0].rows.map(row => String(row.id))).toEqual(['72', '71', '70']);
});
