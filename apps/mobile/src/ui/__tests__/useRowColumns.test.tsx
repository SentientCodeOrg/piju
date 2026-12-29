// @vitest-environment jsdom
/**
 * `useRowColumns` over the mocked wire: the cached-first read, the live
 * refresh, and an optimistic set that reverts (with a notice) on a failed save.
 */
import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  marks: new Map<string, string>(),
  fetchResult: null as null | { spaceId: number; columns: { key: string; hidden: boolean }[] } | (() => never),
  saveResult: null as null | { spaceId: number; columns: { key: string; hidden: boolean }[] } | (() => never),
  notices: [] as string[],
}));

vi.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void) => { React.useEffect(() => { callback(); }, []); },
}));
vi.mock('@piju/core/store/store', () => ({
  readMark: async (_db: unknown, name: string) => fake.marks.get(name) ?? null,
  writeMark: async (_db: unknown, name: string, at: string) => { fake.marks.set(name, at); },
}));
vi.mock('@piju/core/wire/columns', () => ({
  fetchColumns: async (_transport: unknown, spaceId: number) => {
    if (typeof fake.fetchResult === 'function') return fake.fetchResult();
    return fake.fetchResult ?? { spaceId, columns: [] };
  },
  saveColumns: async (_transport: unknown, spaceId: number, columns: { key: string; hidden: boolean }[]) => {
    if (typeof fake.saveResult === 'function') return fake.saveResult();
    return fake.saveResult ?? { spaceId, columns };
  },
}));
// ⚠️ ONE STABLE OBJECT, NEVER A FRESH LITERAL PER CALL — `useApp()`'s `db`/
// `transport` sit in this hook's own `useCallback`/`useEffect` dependency
// arrays; a new reference every render would re-run them forever.
const APP = { db: {}, transport: {}, locale: 'en' };
vi.mock('../state', () => ({ useApp: () => APP }));
vi.mock('../parts', () => ({ useNotice: () => (message: string) => { fake.notices.push(message); } }));

import { useRowColumns } from '../useRowColumns';

beforeEach(() => {
  fake.marks.clear();
  fake.fetchResult = null;
  fake.saveResult = null;
  fake.notices = [];
});
afterEach(() => vi.clearAllMocks());

it('reads the cached mark first, then the live answer, and names only the known keys', async () => {
  fake.marks.set('row_columns_0', JSON.stringify([{ key: 'due', hidden: false }]));
  fake.fetchResult = { spaceId: 0, columns: [{ key: 'due', hidden: true }, { key: 'field.3', hidden: false }, { key: 'priority', hidden: false }] };

  const { result } = renderHook(() => useRowColumns(0));

  await waitFor(() => expect(result.current.available).toEqual(['due', 'priority']));
  expect(result.current.hidden.has('due')).toBe(true);
  expect(JSON.parse(fake.marks.get('row_columns_0')!)).toEqual(fake.fetchResult.columns);
});

/** The wire key is `'label'` (singular, `TaskSort::LABEL`) — a `'labels'`
 * answer would silently fail `known()` and never reach `available`. */
it('names the server\'s "label" key among the known ones', async () => {
  fake.fetchResult = { spaceId: 0, columns: [{ key: 'label', hidden: true }] };

  const { result } = renderHook(() => useRowColumns(0));

  await waitFor(() => expect(result.current.available).toEqual(['label']));
  expect(result.current.hidden.has('label')).toBe(true);
});

/** A board switch inside the same mounted screen must not go on showing the
 * PREVIOUS board's shown/hidden set until the new board's own answer lands. */
it('resets available/hidden as soon as spaceId changes, before the new answer arrives', async () => {
  fake.fetchResult = { spaceId: 9, columns: [{ key: 'due', hidden: true }] };

  const { result, rerender } = renderHook(({ spaceId }) => useRowColumns(spaceId), { initialProps: { spaceId: 9 } });
  await waitFor(() => expect(result.current.available).toEqual(['due']));

  rerender({ spaceId: 10 });

  expect(result.current.available).toEqual([]);
  expect(result.current.hidden.size).toBe(0);
});

/** Two saves in flight at once (a second toggle before the first's PATCH has
 * answered): the first one's late failure must not revert over whatever the
 * second, newer, save already settled — a generation counter, not "last
 * promise to resolve wins". */
it('a stale save\'s failure does not revert a newer save\'s own settled state', async () => {
  fake.fetchResult = { spaceId: 0, columns: [{ key: 'due', hidden: false }, { key: 'priority', hidden: false }] };
  const { result } = renderHook(() => useRowColumns(0));
  await waitFor(() => expect(result.current.available.length).toBe(2));

  let rejectFirst: (error: unknown) => void = () => {};
  let resolveSecond: (value: { spaceId: number; columns: { key: string; hidden: boolean }[] }) => void = () => {};
  let call = 0;
  fake.saveResult = (() => new Promise((resolve, reject) => {
    call += 1;
    if (call === 1) rejectFirst = reject; else resolveSecond = resolve;
  })) as never;

  act(() => result.current.setHidden(new Set(['due']))); // save #1, still in flight
  act(() => result.current.setHidden(new Set(['priority']))); // save #2, still in flight

  resolveSecond({ spaceId: 0, columns: [{ key: 'due', hidden: false }, { key: 'priority', hidden: true }] });
  await waitFor(() => expect(result.current.hidden.has('priority')).toBe(true));

  await act(async () => { rejectFirst(new Error('offline')); });

  // The first save's revert (back to nothing hidden) must not have applied.
  expect(result.current.hidden.has('priority')).toBe(true);
  expect(fake.notices).toHaveLength(0);
});

it('applies a set optimistically, and keeps it once the save answers', async () => {
  const saved = { spaceId: 0, columns: [{ key: 'due', hidden: false }, { key: 'priority', hidden: true }] };
  fake.fetchResult = { spaceId: 0, columns: [{ key: 'due', hidden: false }, { key: 'priority', hidden: false }] };
  fake.saveResult = saved;

  const { result } = renderHook(() => useRowColumns(0));
  await waitFor(() => expect(result.current.available.length).toBe(2));

  act(() => result.current.setHidden(new Set(['priority'])));
  expect(result.current.hidden.has('priority')).toBe(true);

  await waitFor(() => expect(JSON.parse(fake.marks.get('row_columns_0')!)).toEqual(saved.columns));
});

it('reverts and says so when the save fails', async () => {
  fake.fetchResult = { spaceId: 0, columns: [{ key: 'due', hidden: false }] };
  fake.saveResult = () => { throw new Error('offline'); };

  const { result } = renderHook(() => useRowColumns(0));
  await waitFor(() => expect(result.current.available.length).toBe(1));

  act(() => result.current.setHidden(new Set(['due'])));
  expect(result.current.hidden.has('due')).toBe(true);

  await waitFor(() => expect(result.current.hidden.has('due')).toBe(false));
  expect(fake.notices).toHaveLength(1);
});
