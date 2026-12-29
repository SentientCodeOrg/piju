import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { forgetPersonPhotos as ForgetPersonPhotos, usePersonPhotos as UsePersonPhotos } from '../personPhotos';

// `cache`/`inflight` are module-level (session-lifetime by design,
// `profilePhoto.ts`'s own choice) — a fresh module per test, the way a fresh
// app launch would see it.
let usePersonPhotos: typeof UsePersonPhotos;
let forgetPersonPhotos: typeof ForgetPersonPhotos;

beforeEach(async () => {
  vi.resetModules();
  ({ usePersonPhotos, forgetPersonPhotos } = await import('../personPhotos'));
});
afterEach(cleanup);

describe('usePersonPhotos', () => {
  it('answers an empty map with no fetcher wired — a caller draws initials, as before this seam existed', () => {
    const { result } = renderHook(() => usePersonPhotos(['https://web.piju.app/api/v1/people/2/photo']));
    expect(result.current.size).toBe(0);
  });

  it('resolves each distinct URL to the fetched data: URL', async () => {
    const fetchPhoto = vi.fn(async (url: string) => `data:image/jpeg;base64,${url.endsWith('/2/photo') ? 'aa' : 'bb'}`);
    const urls = ['https://web.piju.app/api/v1/people/2/photo', 'https://web.piju.app/api/v1/people/3/photo'];

    const { result } = renderHook(() => usePersonPhotos(urls, fetchPhoto));
    await waitFor(() => expect(result.current.size).toBe(2));
    expect(result.current.get(urls[0])).toBe('data:image/jpeg;base64,aa');
    expect(result.current.get(urls[1])).toBe('data:image/jpeg;base64,bb');
    expect(fetchPhoto).toHaveBeenCalledTimes(2);
  });

  it('asks once per URL even from two callers asking for the same person, and leaves a null photo off the map', async () => {
    const fetchPhoto = vi.fn(async () => null);
    const url = 'https://web.piju.app/api/v1/people/2/photo';

    const first = renderHook(() => usePersonPhotos([url, null, undefined], fetchPhoto));
    await waitFor(() => expect(fetchPhoto).toHaveBeenCalledOnce());
    expect(first.result.current.size).toBe(0);

    first.rerender();
    await new Promise(resolve => setTimeout(resolve, 10));
    // A re-render is not a re-ask: the effect runs only when the URL set changes.
    expect(fetchPhoto).toHaveBeenCalledOnce();
  });

  it('asks again on the next mount after a failure — nothing pinned for the session, as on the phone', async () => {
    const fetchPhoto = vi.fn(async () => null);
    const url = 'https://web.piju.app/api/v1/people/2/photo';
    const first = renderHook(() => usePersonPhotos([url], fetchPhoto, 7));
    await waitFor(() => expect(fetchPhoto).toHaveBeenCalledOnce());
    first.unmount();
    renderHook(() => usePersonPhotos([url], fetchPhoto, 7));
    await waitFor(() => expect(fetchPhoto).toHaveBeenCalledTimes(2));
    expect(fetchPhoto).toHaveBeenLastCalledWith(url, 7);
  });

  it('forgets every face at sign-out', async () => {
    const fetchPhoto = vi.fn(async () => 'data:image/jpeg;base64,aa');
    const url = 'https://web.piju.app/api/v1/people/2/photo';
    const first = renderHook(() => usePersonPhotos([url], fetchPhoto, 7));
    await waitFor(() => expect(first.result.current.size).toBe(1));
    first.unmount();
    renderHook(() => usePersonPhotos([url], fetchPhoto, 7));
    expect(fetchPhoto).toHaveBeenCalledOnce(); // Kept for the session.
    forgetPersonPhotos();
    renderHook(() => usePersonPhotos([url], fetchPhoto, 7));
    await waitFor(() => expect(fetchPhoto).toHaveBeenCalledTimes(2));
  });

  it('leaves a failed fetch off the map rather than throwing through the hook', async () => {
    const fetchPhoto = vi.fn(async () => { throw new Error('offline'); });
    const url = 'https://web.piju.app/api/v1/people/2/photo';

    const { result } = renderHook(() => usePersonPhotos([url], fetchPhoto));
    await waitFor(() => expect(fetchPhoto).toHaveBeenCalledOnce());
    expect(result.current.size).toBe(0);
  });
});
