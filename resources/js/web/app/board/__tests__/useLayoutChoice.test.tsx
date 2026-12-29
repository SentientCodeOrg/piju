/**
 * `useLayoutChoice`'s own contract: the grid/rows choice comes from
 * `localStorage['app.files.layout']` through `@piju/core`'s `fileLayout()`,
 * every read and write is guarded, and choosing a layout both updates the
 * hook's own answer and remembers it under the SAME key `space-files.js`
 * used.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useLayoutChoice } from '../useLayoutChoice';

const KEY = 'app.files.layout';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('reading the stored choice', () => {
  it('answers grid when nothing is stored', () => {
    const { result } = renderHook(() => useLayoutChoice());

    expect(result.current[0]).toBe('grid');
  });

  it('answers list when list is stored', () => {
    window.localStorage.setItem(KEY, 'list');

    const { result } = renderHook(() => useLayoutChoice());

    expect(result.current[0]).toBe('list');
  });

  it('normalises anything unrecognised to grid, through @piju/core\'s fileLayout()', () => {
    window.localStorage.setItem(KEY, 'List');

    const { result } = renderHook(() => useLayoutChoice());

    expect(result.current[0]).toBe('grid');
  });

  it('survives a localStorage whose getItem throws — a private window, or a blocked cookie policy', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    const { result } = renderHook(() => useLayoutChoice());

    expect(result.current[0]).toBe('grid');
  });
});

describe('choosing a layout', () => {
  it('updates the returned layout and remembers it under the same key space-files.js used', () => {
    const { result } = renderHook(() => useLayoutChoice());

    act(() => {
      result.current[1]('list');
    });

    expect(result.current[0]).toBe('list');
    expect(window.localStorage.getItem(KEY)).toBe('list');
  });

  it('round-trips back to grid', () => {
    const { result } = renderHook(() => useLayoutChoice());

    act(() => {
      result.current[1]('list');
    });

    act(() => {
      result.current[1]('grid');
    });

    expect(result.current[0]).toBe('grid');
    expect(window.localStorage.getItem(KEY)).toBe('grid');
  });

  it('still applies for this page even when localStorage.setItem throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    const { result } = renderHook(() => useLayoutChoice());

    act(() => {
      result.current[1]('list');
    });

    expect(result.current[0]).toBe('list');
  });
});
