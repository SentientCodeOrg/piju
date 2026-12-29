import { describe, expect, it, vi } from 'vitest';

import { onSearchFocusRequest, requestSearchFocus } from '../searchFocus';

describe('searchFocus', () => {
  it('holds a request made before Search mounts (cold start) and hands it to the first listener', () => {
    requestSearchFocus();
    const focus = vi.fn();
    const off = onSearchFocusRequest(focus);
    expect(focus).toHaveBeenCalledTimes(1);
    off();
  });

  it('focuses a mounted Search at once, and a held request is taken only once', () => {
    const focus = vi.fn();
    const off = onSearchFocusRequest(focus);
    expect(focus).not.toHaveBeenCalled();
    requestSearchFocus();
    expect(focus).toHaveBeenCalledTimes(1);
    off();
    const later = vi.fn();
    onSearchFocusRequest(later)();
    expect(later).not.toHaveBeenCalled();
  });
});
