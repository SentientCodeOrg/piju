/**
 * `useMineColumns` — column arrangement's Tier B half. Every save assertion
 * checks the exact request body — the `-` prefix for a hidden column and the
 * draw ORDER — never merely that `fetch` was called; `useMineRowEdit.test.ts`
 * is this file's own precedent for both the convention and the reason
 * (29 defects once shipped under a suite that only asserted clicks).
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MineColumn } from '@piju/ui/components/app/index';
import { useMineColumns } from '../useMineColumns';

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

function col(overrides: Partial<MineColumn> = {}): MineColumn {
  return {
    key: 'due',
    label: 'Due',
    class: 'tasks-col-due',
    cellClass: 'tasks-col-due',
    hidden: false,
    locked: false,
    sortable: true,
    groupable: false,
    sort: null,
    ...overrides,
  };
}

const NAME = col({ key: 'title', label: 'Tasks', class: 'tasks-col-name', cellClass: 'tasks-col-name', locked: true });
const LABEL = col({ key: 'label', label: 'Labels', class: 'tasks-col-labels', cellClass: 'tasks-col-labels' });
const ASSIGNEE = col({ key: 'assignee', label: 'Assignee', class: 'tasks-col-assignee', cellClass: 'tasks-col-assignee' });
const DUE = col({ key: 'due', label: 'Due', class: 'tasks-col-due', cellClass: 'tasks-col-due' });

function baseColumns(): MineColumn[] {
  return [NAME, LABEL, ASSIGNEE, DUE];
}

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="test-token">';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the columns a caller reads back', () => {
  it('starts as exactly initialColumns, name column first', () => {
    answering(200);

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));

    expect(result.current.columns.map((c) => c.key)).toEqual(['title', 'label', 'assignee', 'due']);
  });

  it('moveStates has no entry for the locked name column, one for every arrangeable column', () => {
    answering(200);

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));

    expect(result.current.moveStates.title).toBeUndefined();
    expect(result.current.moveStates.label).toBeDefined();
    expect(result.current.moveStates.assignee).toBeDefined();
    expect(result.current.moveStates.due).toBeDefined();
  });

  it('disables left on the first arrangeable column and right on the last, the locked column playing no part', () => {
    answering(200);

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));

    expect(result.current.moveStates.label.disabledLeft).toBe(true);
    expect(result.current.moveStates.due.disabledRight).toBe(true);
    expect(result.current.moveStates.assignee.disabledLeft).toBe(false);
    expect(result.current.moveStates.assignee.disabledRight).toBe(false);
  });
});

describe('onMove', () => {
  it('reorders the arrangeable columns and keeps the locked one first, untouched', () => {
    answering(200);

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));

    act(() => result.current.onMove('due', 'left'));

    expect(result.current.columns.map((c) => c.key)).toEqual(['title', 'label', 'due', 'assignee']);
  });

  it('posts the WHOLE new arrangement, the locked column EXCLUDED, in draw order', async () => {
    const fetching = answering(200);

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));

    act(() => result.current.onMove('due', 'left'));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    const [url, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(url).toBe('/preferences/columns');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ space_id: 7, columns: ['label', 'due', 'assignee'] });
  });

  it('no-ops the LEFT-MOST arrangeable column moving left — no state change, no save', () => {
    const fetching = answering(200);

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));
    const before = result.current.columns;

    act(() => result.current.onMove('label', 'left'));

    expect(result.current.columns).toBe(before);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('no-ops the RIGHT-MOST arrangeable column moving right', () => {
    const fetching = answering(200);

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));
    const before = result.current.columns;

    act(() => result.current.onMove('due', 'right'));

    expect(result.current.columns).toBe(before);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('skips a hidden neighbour rather than landing on it', () => {
    answering(200);

    const columns = [NAME, LABEL, col({ ...ASSIGNEE, hidden: true }), DUE];
    const { result } = renderHook(() => useMineColumns(columns, 7));

    act(() => result.current.onMove('label', 'right'));

    // 'label' must land past the hidden 'assignee', onto 'due'\'s old slot.
    expect(result.current.columns.map((c) => c.key)).toEqual(['title', 'assignee', 'due', 'label']);
  });
});

describe('onHide', () => {
  it('marks a column hidden, keeps its position, and posts it with the "-" prefix', async () => {
    const fetching = answering(200);

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));

    act(() => result.current.onHide('assignee'));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect(result.current.columns.map((c) => [c.key, c.hidden])).toEqual([
      ['title', false],
      ['label', false],
      ['assignee', true],
      ['due', false],
    ]);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ space_id: 7, columns: ['label', '-assignee', 'due'] });
  });

  it('refuses to hide the LAST visible arrangeable column — no state change, no save', () => {
    const fetching = answering(200);

    const columns = [NAME, col({ ...LABEL, hidden: true }), col({ ...ASSIGNEE, hidden: true }), DUE];
    const { result } = renderHook(() => useMineColumns(columns, 7));
    const before = result.current.columns;

    act(() => result.current.onHide('due'));

    expect(result.current.columns).toBe(before);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('the locked name column is never offered to onHide, and hiding never touches it', async () => {
    const fetching = answering(200);

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));

    act(() => result.current.onHide('label'));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect(result.current.columns[0]).toEqual(NAME);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body)).columns).not.toContain('title');
    expect(JSON.parse(String(init.body)).columns).not.toContain('-title');
  });
});

describe('onShow', () => {
  it('un-hides a column IN PLACE, at its old position, and posts it bare (no "-")', async () => {
    const fetching = answering(200);
    const columns = [NAME, LABEL, col({ ...ASSIGNEE, hidden: true }), DUE];

    const { result } = renderHook(() => useMineColumns(columns, 7));

    act(() => result.current.onShow('assignee'));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect(result.current.columns.map((c) => [c.key, c.hidden])).toEqual([
      ['title', false],
      ['label', false],
      ['assignee', false],
      ['due', false],
    ]);

    const [, init] = fetching.mock.calls[0] as [string, RequestInit];

    expect(JSON.parse(String(init.body))).toEqual({ space_id: 7, columns: ['label', 'assignee', 'due'] });
  });

  it('is never refused, however few columns are visible', () => {
    const fetching = answering(200);
    const columns = [NAME, col({ ...LABEL, hidden: true }), col({ ...ASSIGNEE, hidden: true }), col({ ...DUE, hidden: true })];

    const { result } = renderHook(() => useMineColumns(columns, 7));

    act(() => result.current.onShow('due'));

    expect(result.current.columns.find((c) => c.key === 'due')?.hidden).toBe(false);
    expect(fetching).toHaveBeenCalledTimes(1);
  });
});

describe('fire and forget', () => {
  it('updates state SYNCHRONOUSLY — does not wait on the network before committing the move', () => {
    // A promise that never resolves during this test: proves the state
    // update happens before any response could possibly have arrived.
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {}))
    );

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));

    act(() => result.current.onMove('due', 'left'));

    expect(result.current.columns.map((c) => c.key)).toEqual(['title', 'label', 'due', 'assignee']);
  });

  it('a network failure is swallowed — no throw, no unhandled rejection, and the move stands', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      })
    );

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));

    expect(() => act(() => result.current.onMove('due', 'left'))).not.toThrow();
    // Let the rejected fetch's microtask settle before the test ends.
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.columns.map((c) => c.key)).toEqual(['title', 'label', 'due', 'assignee']);
  });

  it('a refused (non-2xx / success:false) save does not roll the column back', async () => {
    const fetching = answering(422, { success: false, error: 'nope' });

    const { result } = renderHook(() => useMineColumns(baseColumns(), 7));

    act(() => result.current.onMove('due', 'left'));
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));

    expect(result.current.columns.map((c) => c.key)).toEqual(['title', 'label', 'due', 'assignee']);
  });
});

describe('a workspace switch', () => {
  it('re-seeds from the new initialColumns once spaceId actually changes, discarding the local move', () => {
    answering(200);

    const { result, rerender } = renderHook(({ columns, spaceId }) => useMineColumns(columns, spaceId), {
      initialProps: { columns: baseColumns(), spaceId: 7 },
    });

    act(() => result.current.onMove('due', 'left'));
    expect(result.current.columns.map((c) => c.key)).toEqual(['title', 'label', 'due', 'assignee']);

    const otherBoard = [NAME, DUE, LABEL];

    rerender({ columns: otherBoard, spaceId: 9 });

    expect(result.current.columns).toBe(otherBoard);
  });

  it('does NOT re-seed merely because initialColumns changed reference with the SAME spaceId', () => {
    answering(200);

    const { result, rerender } = renderHook(({ columns, spaceId }) => useMineColumns(columns, spaceId), {
      initialProps: { columns: baseColumns(), spaceId: 7 },
    });

    act(() => result.current.onMove('due', 'left'));

    // A fresh array, same board, same content order as the ORIGINAL props —
    // simulating a parent re-render with a new (but equivalent) reference.
    rerender({ columns: baseColumns(), spaceId: 7 });

    expect(result.current.columns.map((c) => c.key)).toEqual(['title', 'label', 'due', 'assignee']);
  });
});

it('refreshes server sort links while retaining local column arrangement', () => {
  answering(200);
  const first = baseColumns();
  const { result, rerender } = renderHook(({ columns }) => useMineColumns(columns, 7), { initialProps: { columns: first } });
  act(() => result.current.onHide('due'));
  const fresh = first.map(column => ({ ...column, label: column.key === 'title' ? 'Fresh tasks' : column.label }));
  rerender({ columns: fresh });
  expect(result.current.columns[0].label).toBe('Fresh tasks');
  expect(result.current.columns.find(column => column.key === 'due')?.hidden).toBe(true);
});
