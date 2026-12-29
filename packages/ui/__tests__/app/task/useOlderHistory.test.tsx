import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useOlderHistory } from '../../../components/app/task/useOlderHistory';

type Row = { id: number; text: string; stamp: string };
const rows = (...ids: number[]): Row[] => ids.map((id) => ({ id, text: `row ${id}`, stamp: `2026-01-01T00:00:${String(id).padStart(2, '0')}Z` }));
const ids = (list: Row[]) => list.map((row) => row.id);

describe('useOlderHistory', () => {
  const setup = (fetchPage?: (before: number, beforeAt: string | null) => Promise<{ timeline: Row[]; timeline_more: boolean } | null>, onFailed = vi.fn()) =>
    renderHook((props: { taskId: number; timeline: Row[]; more: boolean }) => useOlderHistory<Row>({ ...props, fetchPage, onFailed }), {
      initialProps: { taskId: 1, timeline: rows(5, 4, 3), more: true },
    });

  it('reads the page older than the oldest row and appends it', async () => {
    const fetchPage = vi.fn().mockResolvedValue({ timeline: rows(2, 1), timeline_more: false });
    const { result } = setup(fetchPage);

    act(() => result.current.loadOlder!());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchPage).toHaveBeenCalledWith(3, '2026-01-01T00:00:03Z');
    expect(ids(result.current.timeline)).toEqual([5, 4, 3, 2, 1]);
    expect(result.current.more).toBe(false);
  });

  it('does not draw a row twice when the newest page is re-read, and keeps rows a new event pushed off it', async () => {
    const { result, rerender } = setup(vi.fn().mockResolvedValue({ timeline: rows(2, 1), timeline_more: false }));

    act(() => result.current.loadOlder!());
    await waitFor(() => expect(result.current.loading).toBe(false));

    rerender({ taskId: 1, timeline: rows(6, 5, 4), more: true });

    expect(ids(result.current.timeline)).toEqual([6, 5, 4, 3, 2, 1]);
  });

  it('keeps a row a re-read pushes off the newest page while the first Load older is still in flight', async () => {
    let answer!: (page: { timeline: Row[]; timeline_more: boolean }) => void;
    const fetchPage = vi.fn(() => new Promise<{ timeline: Row[]; timeline_more: boolean }>((resolve) => (answer = resolve)));
    const { result, rerender } = renderHook(
      (props: { taskId: number; timeline: Row[]; more: boolean }) => useOlderHistory<Row>({ ...props, fetchPage, onFailed: vi.fn() }),
      { initialProps: { taskId: 1, timeline: rows(100, 99, 98, 51), more: true } }
    );

    act(() => result.current.loadOlder!());
    expect(fetchPage).toHaveBeenCalledWith(51, expect.any(String));

    rerender({ taskId: 1, timeline: rows(101, 100, 99, 98), more: true });
    expect(ids(result.current.timeline)).toEqual([101, 100, 99, 98, 51]);

    await act(async () => answer({ timeline: rows(50, 49), timeline_more: false }));

    expect(ids(result.current.timeline)).toEqual([101, 100, 99, 98, 51, 50, 49]);
    expect(result.current.more).toBe(false);
  });

  it('forgets the pages when the task changes', async () => {
    const { result, rerender } = setup(vi.fn().mockResolvedValue({ timeline: rows(2, 1), timeline_more: false }));

    act(() => result.current.loadOlder!());
    await waitFor(() => expect(result.current.loading).toBe(false));

    rerender({ taskId: 2, timeline: rows(9, 8), more: true });

    expect(ids(result.current.timeline)).toEqual([9, 8]);
    expect(result.current.more).toBe(true);
  });

  it('reports a failed read and keeps the button', async () => {
    const onFailed = vi.fn();
    const { result } = setup(vi.fn().mockResolvedValue(null), onFailed);

    act(() => result.current.loadOlder!());
    await waitFor(() => expect(onFailed).toHaveBeenCalledTimes(1));

    expect(result.current.loading).toBe(false);
    expect(result.current.loadOlder).toBeDefined();
    expect(ids(result.current.timeline)).toEqual([5, 4, 3]);
  });

  it('offers nothing to press where it cannot page', () => {
    expect(setup().result.current.loadOlder).toBeUndefined();
  });
});
