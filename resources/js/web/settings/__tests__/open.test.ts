/**
 * `open.ts` — the React-facing half of the settings-open store:
 * `useSettingsOpen` itself, plus proof that its re-export of `openStore.ts`'s
 * functions (used here only to drive the hook) still works unchanged for
 * every caller that imports them from here. The store's own behaviour
 * (open/close, subscribe/unsubscribe, starting closed) is covered in
 * `openStore.test.ts`.
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { closeSettings, forgetSettingsOpen, openSettings, useSettingsOpen } from '../open';

afterEach(() => {
  forgetSettingsOpen();
});

describe('useSettingsOpen', () => {
  it('re-renders with the store, for a React reader', () => {
    const { result } = renderHook(() => useSettingsOpen());

    expect(result.current).toEqual({ tab: null });

    act(() => {
      openSettings('account-calendar-feeds', 'calendar-google');
    });

    expect(result.current).toEqual({ tab: 'account-calendar-feeds', anchor: 'calendar-google' });

    act(() => {
      closeSettings();
    });

    expect(result.current).toEqual({ tab: null });
  });
});
