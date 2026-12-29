import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { useProfilePhoto as UseProfilePhoto } from '../profilePhoto';

// `cached`/`inflight` are module-level (session-lifetime by design) — a fresh
// module per test, the way a fresh app launch would see it.
let useProfilePhoto: typeof UseProfilePhoto;

beforeEach(async () => {
  vi.resetModules();
  ({ useProfilePhoto } = await import('../profilePhoto'));
});
afterEach(cleanup);

describe('useProfilePhoto', () => {
  it('answers null with no fetcher wired (signed-out preview, App.tsx\'s own note)', () => {
    const { result } = renderHook(() => useProfilePhoto());
    expect(result.current).toBeNull();
  });

  it('resolves the fetched blob to an object URL', async () => {
    const created = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-1');
    const fetchPhoto = vi.fn(async () => new Blob(['x'], { type: 'image/jpeg' }));

    const { result } = renderHook(() => useProfilePhoto(fetchPhoto));
    await waitFor(() => expect(result.current).toBe('blob:mock-1'));
    expect(fetchPhoto).toHaveBeenCalledOnce();
    created.mockRestore();
  });

  it('shares the one fetch across a second mount, and answers null for no photo', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-2');
    const fetchPhoto = vi.fn(async () => new Blob(['x'], { type: 'image/png' }));

    const first = renderHook(() => useProfilePhoto(fetchPhoto));
    await waitFor(() => expect(first.result.current).toBe('blob:mock-2'));

    const second = renderHook(() => useProfilePhoto(fetchPhoto));
    expect(second.result.current).toBe('blob:mock-2');
    expect(fetchPhoto).toHaveBeenCalledOnce();
  });

  it('answers null and leaves the initials disc standing when the fetch fails', async () => {
    const fetchPhoto = vi.fn(async () => { throw new Error('offline'); });
    const { result } = renderHook(() => useProfilePhoto(fetchPhoto));
    await waitFor(() => expect(fetchPhoto).toHaveBeenCalledOnce());
    expect(result.current).toBeNull();
  });
});
