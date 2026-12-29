/**
 * `useRootTextScale()`: the ratio the "text size" appearance setting put on
 * `<html>`'s own root font-size, measured once and corrected only when
 * `data-text-size` actually changes.
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useRootTextScale } from '../useRootTextScale';

beforeEach(() => {
  document.documentElement.removeAttribute('data-text-size');
  document.documentElement.style.fontSize = '';
});

afterEach(() => {
  document.documentElement.removeAttribute('data-text-size');
  document.documentElement.style.fontSize = '';
});

describe('useRootTextScale', () => {
  it('reads 1 at the product default (16px root, no attribute)', () => {
    const { result } = renderHook(() => useRootTextScale());

    expect(result.current).toBe(1);
  });

  it('reads the real ratio once the root font-size changes', async () => {
    const { result } = renderHook(() => useRootTextScale());

    act(() => {
      document.documentElement.style.fontSize = '20px';
      document.documentElement.setAttribute('data-text-size', 'large');
    });

    // The observer's callback runs as a microtask, not synchronously with
    // the mutation — `waitFor` is the flush, not a real wait.
    await waitFor(() => expect(result.current).toBe(1.25));
  });

  it('goes back to 1 once the attribute is removed and the root returns to its default', async () => {
    document.documentElement.style.fontSize = '20px';
    document.documentElement.setAttribute('data-text-size', 'large');

    const { result } = renderHook(() => useRootTextScale());

    expect(result.current).toBe(1.25);

    act(() => {
      document.documentElement.style.fontSize = '';
      document.documentElement.removeAttribute('data-text-size');
    });

    await waitFor(() => expect(result.current).toBe(1));
  });
});
