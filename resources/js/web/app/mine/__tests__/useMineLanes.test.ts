/**
 * `useMineLanes` — putting a board column away, bringing it back, and Move
 * left/right. Every write asserts the exact URL, body and headers, never
 * merely that a call happened — the lead's own instruction, after a prior
 * round of this migration shipped 29 defects under a green suite that
 * asserted clicks rather than payloads (stage 3's own contract, §6).
 *
 * ⚠️ REAL `fetch`, REAL `post()`, AND — SINCE THIS ROUND — REAL
 * `columnDrag.ts` TOO. `useMineColumns.test.ts`'s own convention (stub
 * `global.fetch`, read `init.body`) now covers the Move left/right block as
 * well, which used to `vi.mock('../columnDrag', () => ({ saveMineColumnOrder
 * }))` and assert only `toHaveBeenCalledWith(boardNode, 7)` — C3, stage 3's
 * review: "mocks the one thing that can be wrong… nothing about the order."
 * That mock is why N3 (a button press posting `{section_ids: []}`) shipped
 * under a fully green suite. `columnDrag.ts`'s own `saveMineColumnOrderFor`/
 * `postSectionOrder` are thin wrappers over `post()` with no `web/drag/engine.ts`
 * dependency at all (they never call `enableDrag`), so leaving them real and
 * stubbing `fetch` instead is both safer AND simpler than the mock it
 * replaces.
 *
 * ⚠️ `@inertiajs/react` IS MOCKED PER THE CONTRACT; `../../seams` IS NOT.
 * `flash()` is exercised for real, reading off the real store through
 * `captureFlashes()` (`chrome/__tests__/flashes.ts`) — the stage 3
 * contract's own rule, a deliberate reversal of `useMineSelection.test.ts`'s
 * stage-2 convention of mocking `seams.ts` outright.
 *
 * ⚠️ PHASE 8 SEAM #2 MOVED THIS OFF `window.TasksFlash` — `flash()` now
 * calls `chrome/flashStore.ts`'s `showFlash()` directly, never the global.
 * `captureFlashes()` reads the real store instead of standing in for it.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@inertiajs/react', () => ({}));

import { captureFlashes } from '../../../chrome/__tests__/flashes';
import { useMineLanes, type MineLaneOrderRef, type UseMineLanesOptions } from '../useMineLanes';

// ── Fixtures ─────────────────────────────────────────────────────────────

function lane(hideKey: string, sectionId: number | null): MineLaneOrderRef {
  return { hideKey, sectionId };
}

/** unsectioned('') + three real sections — the shape a section-grouping board draws. */
function baseLanes(): MineLaneOrderRef[] {
  return [lane('', null), lane('1', 1), lane('2', 2), lane('3', 3)];
}

function baseOptions(overrides: Partial<UseMineLanesOptions> = {}): UseMineLanesOptions {
  return {
    pickerSpaceId: 7,
    groupingKey: '',
    hiddenLanes: [],
    lanes: baseLanes(),
    ...overrides,
  };
}

function answering(status: number, body: unknown = { success: true }): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
  );

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

const STRINGS: Record<string, string> = {
  move_failed: 'Could not move that',
};

function stubTranslator(): void {
  (window as unknown as { PijuT: (key: string) => string }).PijuT = (key) => STRINGS[key] ?? key;
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
  stubTranslator();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as Record<string, unknown>).PijuT;
});

// ── isHidden / canHideAnother ────────────────────────────────────────────

describe('isHidden / canHideAnother', () => {
  it('starts from options.hiddenLanes, the empty string included', () => {
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: ['', '2'] })));

    expect(result.current.isHidden('')).toBe(true);
    expect(result.current.isHidden('2')).toBe(true);
    expect(result.current.isHidden('1')).toBe(false);
  });

  it('canHideAnother is true with more than one lane visible', () => {
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    expect(result.current.canHideAnother).toBe(true);
  });

  it('canHideAnother is still true with exactly two lanes visible', () => {
    // '', '1' visible; '2', '3' hidden.
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: ['2', '3'] })));

    expect(result.current.canHideAnother).toBe(true);
  });

  it('canHideAnother is false once only one lane would remain', () => {
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: ['1', '2', '3'] })));

    // Only '' (unsectioned) is visible.
    expect(result.current.canHideAnother).toBe(false);
  });
});

// ── onHide ────────────────────────────────────────────────────────────────

describe('onHide', () => {
  it('hides a lane and posts the whole deduped list, whole headers, whole URL', async () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: ['2'] })));

    act(() => result.current.onHide('3'));

    expect(result.current.isHidden('3')).toBe(true);
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/board-lanes');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json', Accept: 'application/json' });
    expect(JSON.parse(String(init.body))).toEqual({ space_id: 7, grouping: 'section', lanes: ['2', '3'] });
  });

  it('THE EMPTY STRING LANE KEY hides and posts correctly — the unsectioned column is a real key, never dropped by a truthiness filter', async () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onHide(''));

    expect(result.current.isHidden('')).toBe(true);
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ space_id: 7, grouping: 'section', lanes: [''] });
  });

  it('grouping "" is translated to the literal word "section", never left empty', async () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ groupingKey: '' })));

    act(() => result.current.onHide('1'));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body)).grouping).toBe('section');
  });

  it('a derived grouping key is sent verbatim, untranslated', async () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ groupingKey: 'assignee', lanes: [lane('', null), lane('12', null), lane('7', null)] })));

    act(() => result.current.onHide('12'));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body)).grouping).toBe('assignee');
  });

  it('refuses to hide the last visible lane — no state change, no request', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: ['1', '2', '3'] })));

    act(() => result.current.onHide(''));

    expect(result.current.isHidden('')).toBe(false);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('allows hiding DOWN TO exactly one visible lane — the refusal is "would leave zero", never "would leave one"', async () => {
    const fetching = answering(200);
    // Two visible: '' and '1'.
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: ['2', '3'] })));

    act(() => result.current.onHide('1'));

    expect(result.current.isHidden('1')).toBe(true);
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    // And now hiding the one that remains ('') IS refused, re-checked fresh
    // rather than from a stale `canHideAnother` closure captured before this
    // hide — `board-lanes.js:303-308`'s own "not only on the button" rule.
    act(() => result.current.onHide(''));

    expect(result.current.isHidden('')).toBe(false);
    expect(fetching).toHaveBeenCalledTimes(1);
  });

  it('is a no-op when the lane is already hidden', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: ['2'] })));

    act(() => result.current.onHide('2'));

    expect(fetching).not.toHaveBeenCalled();
  });

  it('is fire-and-forget — a refused save does not roll the column back', async () => {
    const fetching = answering(422, { success: false, error: 'nope' });
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onHide('2'));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect(result.current.isHidden('2')).toBe(true);
  });

  it('sends no request at all when pickerSpaceId is null — falls to the caller\'s own view, exactly as an untouched board', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ pickerSpaceId: null, hiddenLanes: [] })));

    act(() => result.current.onHide('2'));

    expect(result.current.isHidden('2')).toBe(true);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('C10 — never re-posts a key for a lane the board no longer has, even though `hidden` state still remembers it', async () => {
    const fetching = answering(200);
    // A section (hideKey '2') this reader had already hidden — but it has
    // since been deleted, or a grouping switch dropped it. `hiddenLanes`
    // still names it (the server's own stored preference, whole-state), so
    // `hidden` seeds with it too.
    const { result, rerender } = renderHook((props: UseMineLanesOptions) => useMineLanes(props), {
      initialProps: baseOptions({ hiddenLanes: ['2'], lanes: [lane('', null), lane('1', 1), lane('3', 3)] }),
    });

    // Hiding a DIFFERENT lane re-posts the WHOLE list — `board-lanes.js
    // :113-118`'s own `lanes()` would not have found '2' on the board
    // either, so vanilla could never re-send it. This hook must not.
    act(() => result.current.onHide('3'));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ space_id: 7, grouping: 'section', lanes: ['3'] });

    void rerender;
  });
});

// ── onShow ────────────────────────────────────────────────────────────────

describe('onShow', () => {
  it('un-hides a lane and posts the whole remaining list', async () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: ['1', '2'] })));

    act(() => result.current.onShow('1'));

    expect(result.current.isHidden('1')).toBe(false);
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/board-lanes');
    expect(JSON.parse(String(init.body))).toEqual({ space_id: 7, grouping: 'section', lanes: ['2'] });
  });

  it('is never refused, however few columns are visible', async () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: ['1', '2', '3'] })));

    act(() => result.current.onShow('1'));

    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(result.current.isHidden('1')).toBe(false);
  });

  it('is a no-op when the lane is not hidden', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onShow('1'));

    expect(fetching).not.toHaveBeenCalled();
  });

  it('THE EMPTY STRING LANE KEY SURVIVES A HIDE/SHOW ROUND TRIP — hidden, posted, then shown, posted again, ending exactly where it started', async () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onHide(''));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String((fetching.mock.calls[0] as [string, RequestInit])[1].body))).toEqual({
      space_id: 7,
      grouping: 'section',
      lanes: [''],
    });
    expect(result.current.isHidden('')).toBe(true);

    act(() => result.current.onShow(''));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String((fetching.mock.calls[1] as [string, RequestInit])[1].body))).toEqual({
      space_id: 7,
      grouping: 'section',
      lanes: [],
    });
    expect(result.current.isHidden('')).toBe(false);
  });
});

// ── The re-seed effect — C11/N19's fix ──────────────────────────────────

describe('re-seeding hidden/pendingOrder on a genuine redraw (C11, N19)', () => {
  it('C11 — adopts a fresh hiddenLanes answer on a redraw under the SAME grouping, which the first draft of this hook ignored', () => {
    const { result, rerender } = renderHook((props: UseMineLanesOptions) => useMineLanes(props), {
      initialProps: baseOptions({ hiddenLanes: ['2'] }),
    });

    expect(result.current.isHidden('2')).toBe(true);
    expect(result.current.isHidden('3')).toBe(false);

    // A genuine redraw: the SAME grouping/space, but the server's own
    // `hiddenLanes` now answers something else — another tab, or this
    // reader's own earlier fire-and-forget write finally landing.
    rerender(baseOptions({ hiddenLanes: ['3'] }));

    expect(result.current.isHidden('3')).toBe(true);
    expect(result.current.isHidden('2')).toBe(false);
  });

  it('does NOT re-seed on a render that changes nothing — hiddenLanes is read fresh but its own reference is unchanged within one page', () => {
    const options = baseOptions({ hiddenLanes: ['2'] });
    const { result, rerender } = renderHook((props: UseMineLanesOptions) => useMineLanes(props), {
      initialProps: options,
    });

    act(() => result.current.onHide('1'));
    expect(result.current.isHidden('1')).toBe(true);

    // Re-render with the IDENTICAL options object (the same `hiddenLanes`
    // reference) — this must not undo the local `onHide('1')` above.
    rerender(options);

    expect(result.current.isHidden('1')).toBe(true);
    expect(result.current.isHidden('2')).toBe(true);
  });

  it('N19 — a genuine redraw (redrawToken changes) clears a stale pendingOrder, even though hiddenLanes itself did not change at all', () => {
    // Deliberately a PLAIN OBJECT, not `baseOptions()`'s own return value —
    // this is the exact case `hiddenLanes`'s own content check cannot see:
    // a live poll, a task created, anything not about lanes, where
    // `hiddenLanes` answers the identical `[]` both times.
    const firstPage = {};
    const secondPage = {};

    const { result, rerender } = renderHook((props: UseMineLanesOptions) => useMineLanes(props), {
      initialProps: baseOptions({ hiddenLanes: [], redrawToken: firstPage }),
    });

    act(() => result.current.onMoveLeft('3'));
    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '3', '2']);

    // A genuine redraw lands — for ANY reason, not necessarily this move's
    // own confirmation. `hiddenLanes` answers the SAME `[]` as before, and
    // `lanes` still names the SAME set, so NEITHER `hiddenLanes`'s own
    // content check NOR `orderLanes()`'s own "the set, not the order" guard
    // would have discarded `pendingOrder` here — this is the exact gap N19
    // names: without `redrawToken`, the stale order keeps reapplying itself
    // over whatever a LATER, unrelated drag reorder already did.
    rerender(baseOptions({ hiddenLanes: [], redrawToken: secondPage }));

    // The overlay is gone — `orderLanes()` now returns the caller's own
    // order, unchanged, exactly as it does before any Move was ever
    // pressed. A later, independent drag reorder is therefore free to move
    // the DOM (`columnDrag.ts`'s own `onDrop`, outside this hook entirely)
    // without this hook's own stale memory undoing it on the next render.
    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '2', '3']);
  });

  it('a rerender with the SAME redrawToken (no genuine redraw) does not touch pendingOrder', () => {
    const page = {};
    const { result, rerender } = renderHook((props: UseMineLanesOptions) => useMineLanes(props), {
      initialProps: baseOptions({ hiddenLanes: [], redrawToken: page }),
    });

    act(() => result.current.onMoveLeft('3'));
    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '3', '2']);

    // Same `page` reference — no redraw happened, so the pending Move must survive.
    rerender(baseOptions({ hiddenLanes: [], redrawToken: page }));

    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '3', '2']);
  });

  it('omitting redrawToken entirely never clears pendingOrder this way — an explicit opt-in, not a default assumption', () => {
    const { result, rerender } = renderHook((props: UseMineLanesOptions) => useMineLanes(props), {
      initialProps: baseOptions({ hiddenLanes: [] }),
    });

    act(() => result.current.onMoveLeft('3'));
    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '3', '2']);

    rerender(baseOptions({ hiddenLanes: [] }));

    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '3', '2']);
  });
});

// ── Move left/right ──────────────────────────────────────────────────────

describe('Move left/right', () => {
  it('steps a lane past its nearest VISIBLE neighbour, skipping a hidden one, and posts the whole new order through saveMineColumnOrderFor — never re-reading the DOM (N3)', async () => {
    const fetching = answering(200);
    // '' , 1, 2(hidden), 3 — moving 1 right must land AFTER 3, past the hidden 2.
    const { result } = renderHook(() =>
      useMineLanes(baseOptions({ hiddenLanes: ['2'], lanes: [lane('', null), lane('1', 1), lane('2', 2), lane('3', 3)] }))
    );

    act(() => result.current.onMoveRight('1'));

    const ordered = result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey);

    expect(ordered).toEqual(['', '2', '3', '1']);

    // ⚠️ THE FULL BODY, DEEP-EQUAL — C3's fix. The FIRST draft of this test
    // mocked `columnDrag.ts` and asserted only that `saveMineColumnOrder`
    // was called with `(boardNode, 7)`, which is exactly why N3 (an empty
    // `section_ids` under this same gesture) shipped under a green suite.
    // No `#tasks-board` exists anywhere in this test's own `document` —
    // there is nothing for a DOM-reading implementation to find, and the
    // assertion below would fail outright if this hook ever regressed to
    // reading one.
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/spaces/7/sections/reorder');
    expect(init.method).toBe('POST');
    // Section 2 is hidden and therefore excluded from `siblings`, but it is
    // NOT excluded from the posted order — `nudge()`'s own DOM semantics:
    // the hidden column stays physically between 3 and 1, only invisible.
    expect(JSON.parse(String(init.body))).toEqual({ section_ids: [2, 3, 1] });
    expect((init.headers as Record<string, string>)['X-Offline-Queue']).toBeUndefined();
  });

  it('moves left symmetrically', () => {
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onMoveLeft('3'));

    const ordered = result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey);

    expect(ordered).toEqual(['', '1', '3', '2']);
  });

  it('is a no-op at the left edge — no state change, no save call', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onMoveLeft('1'));

    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '2', '3']);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('is a no-op at the right edge', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onMoveRight('3'));

    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '2', '3']);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('refuses to move the unsectioned bucket — never a candidate, whatever direction', () => {
    const fetching = answering(200);
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onMoveRight(''));

    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '2', '3']);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('orderLanes falls back to the caller\'s own order once the lane SET no longer matches (a section removed, or a redraw)', () => {
    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onMoveLeft('3'));
    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '3', '2']);

    // Section 3 is gone: a genuinely different board.
    const shrunk = [lane('', null), lane('1', 1), lane('2', 2)];

    expect(result.current.orderLanes(shrunk).map((entry) => entry.hideKey)).toEqual(['', '1', '2']);
  });

  it('a refused reorder is flashed with the server\'s own message and rolled back when still standing', async () => {
    answering(422, { success: false, error: 'reorder refused' });
    const said = captureFlashes();

    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onMoveLeft('3'));
    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '3', '2']);

    await vi.waitFor(() => expect(said).toHaveLength(1));
    expect(said[0]).toEqual({ message: 'reorder refused', status: 'danger' });

    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(['', '1', '2', '3']);
  });

  it('falls back to t(\'move_failed\') when the server names no error at all', async () => {
    answering(422, { success: false, error: null });
    const said = captureFlashes();

    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onMoveLeft('3'));

    await vi.waitFor(() => expect(said).toHaveLength(1));
    expect(said[0]).toEqual({ message: 'Could not move that', status: 'danger' });
  });

  it('does not roll back a refusal once a LATER move has already superseded it', async () => {
    let resolveFirst!: (response: Response) => void;

    const fetching = vi.fn();

    fetching.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        })
    );
    fetching.mockImplementationOnce(async () => new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    vi.stubGlobal('fetch', fetching);

    const said = captureFlashes();

    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onMoveLeft('3')); // first move, still pending
    act(() => result.current.onMoveRight('1')); // second move supersedes it before the first settles

    const afterSecondMove = result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey);

    act(() =>
      resolveFirst(new Response(JSON.stringify({ success: false, error: 'stale refusal' }), { status: 422, headers: { 'Content-Type': 'application/json' } }))
    );
    await vi.waitFor(() => expect(said).toHaveLength(1));

    // The stale refusal must not have reverted past the second move.
    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(afterSecondMove);
  });

  it('rolling back to a non-null order does not repost it — R12', async () => {
    let resolveSecond!: (response: Response) => void;

    const fetching = vi.fn();

    // Move A's own request — left pending forever; its own outcome plays no
    // part in this test, only the order it put on screen.
    fetching.mockImplementationOnce(() => new Promise<Response>(() => {}));
    fetching.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveSecond = resolve;
        })
    );

    vi.stubGlobal('fetch', fetching);

    const said = captureFlashes();

    const { result } = renderHook(() => useMineLanes(baseOptions({ hiddenLanes: [] })));

    act(() => result.current.onMoveLeft('3')); // Move A, still pending
    const afterFirstMove = result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey);

    act(() => result.current.onMoveRight('1')); // Move B, supersedes A before it settles

    // Move B is refused. `rollbackTo` (Move A's own order, captured before B
    // was pressed) is non-null — the exact shape R12 catches: the write
    // effect's own rollback re-entering itself and posting a write nobody
    // asked for.
    act(() =>
      resolveSecond(
        new Response(JSON.stringify({ success: false, error: 'reorder refused' }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
    await vi.waitFor(() => expect(said).toHaveLength(1));

    // Rolled back to Move A's order, on screen —
    expect(result.current.orderLanes(baseLanes()).map((entry) => entry.hideKey)).toEqual(afterFirstMove);

    // — but NOT reposted: exactly the two requests Move A and Move B each
    // asked for, never a third for the rollback itself.
    expect(fetching).toHaveBeenCalledTimes(2);
  });
});
