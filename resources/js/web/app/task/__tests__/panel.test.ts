/**
 * `panel.ts` — the React-facing half of the task-panel store: `useTaskPanel`
 * itself, plus proof that its re-export of `taskPanelStore.ts`'s functions
 * (used here only to drive the hook) still works unchanged for every caller
 * that imports them from here. The store's own behaviour (open/close,
 * subscribe/unsubscribe, starting closed, the same-id re-notify) is covered
 * in `taskPanelStore.test.ts`.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { closeTaskPanel, forgetTaskPanel, openTaskPanel, useTaskPanel } from '../panel';

afterEach(() => {
  forgetTaskPanel();
});

describe('useTaskPanel', () => {
  it('re-renders with the store, for a React reader', () => {
    const { result } = renderHook(() => useTaskPanel());

    expect(result.current).toEqual({ taskId: null });

    act(() => {
      openTaskPanel(7);
    });

    expect(result.current).toEqual({ taskId: 7 });

    act(() => {
      closeTaskPanel();
    });

    expect(result.current).toEqual({ taskId: null });
  });
});
