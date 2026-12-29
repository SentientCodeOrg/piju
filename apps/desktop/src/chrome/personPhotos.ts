import { useEffect, useState } from 'react';

/** `tenantId` names the workspace the face is asked about — `PeopleController::photo()` checks it against the `X-Tenant-Id` header, 404ing a colleague of another workspace without it. */
export type FetchPersonPhoto = (url: string, tenantId?: number) => Promise<string | null>;

/**
 * Every distinct avatar URL a screen asks for, resolved once each to a
 * `data:` URL — through `fetchPhoto`, which is `workspaceImages.ts`'s own
 * `fetchWorkspaceImage` bound to the account's token: that function already
 * does exactly this ("a same-origin URL the CSP blocks until a bearer token
 * turns it into `data:`") for a workspace's picture, and a person's photo
 * (`PeopleController::photo()`'s URL, synced onto `people.avatar`) needs
 * nothing different, so callers pass the same bound function rather than a
 * second copy of the fetch.
 *
 * ⚠️ SESSION-SCOPED, NOT WRITTEN TO `marks` — `chrome/profilePhoto.ts`'s own
 * choice for the reader's own face, kept here too: a directory's faces are
 * asked for once per launch and held module-level, so every drawer, picker
 * and row sharing a person shares the one fetch. A fresh launch, or a
 * failure, asks again; a caller draws the initials disc meanwhile (`Avatar`'s
 * own fallback, never reimplemented here).
 *
 * ⚠️ A FAILURE IS NOT KEPT — the phone's `cachePersonPhoto` drops it too:
 * the next mount asks again (a keystroke does not; the hook's effect re-runs
 * only when the set of URLs changes). A failure pinned for the session would
 * keep a face on initials after one offline open, or one asked about under
 * the wrong workspace.
 */
const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();

function resolveOne(url: string, fetchPhoto: FetchPersonPhoto, tenantId?: number): Promise<string | null> {
  const kept = cache.get(url);
  if (kept !== undefined) return Promise.resolve(kept);
  const key = `${tenantId ?? ''}|${url}`;
  const held = inflight.get(key);
  if (held !== undefined) return held;
  const started = (async () => {
    let data: string | null;
    try { data = await fetchPhoto(url, tenantId); } catch { return null; }
    if (data !== null) cache.set(url, data);
    return data;
  })();
  inflight.set(key, started);
  void started.finally(() => inflight.delete(key));
  return started;
}

/** Sign-out: the next account must not be handed the last one's colleagues' faces. */
export function forgetPersonPhotos(): void {
  cache.clear();
  inflight.clear();
}

/** Distinct, non-empty URLs among `urls`, order-independent — this hook's own re-fetch key. */
function keyOf(urls: ReadonlyArray<string | null | undefined>): string {
  return Array.from(new Set(urls.filter((u): u is string => typeof u === 'string' && u !== ''))).sort().join('\n');
}

/**
 * `url → data: URL` for every avatar URL among `urls` this session has
 * resolved. A URL absent from the map — still loading, offline, or `fetchPhoto`
 * itself absent — draws initials: every caller reads it as
 * `photos.get(url ?? '') ?? null`, `Avatar`'s own contract for no photo.
 */
export function usePersonPhotos(urls: ReadonlyArray<string | null | undefined>, fetchPhoto?: FetchPersonPhoto, tenantId?: number): Map<string, string> {
  const key = keyOf(urls);
  const [photos, setPhotos] = useState<Map<string, string>>(() => new Map());
  useEffect(() => {
    if (!fetchPhoto || key === '') return;
    let active = true;
    const wanted = key.split('\n');
    void Promise.all(wanted.map(async url => [url, await resolveOne(url, fetchPhoto, tenantId)] as const))
      .then(pairs => { if (active) setPhotos(new Map(pairs.flatMap(([url, data]) => (data === null ? [] : [[url, data] as const])))); });
    return () => { active = false; };
  }, [key, fetchPhoto, tenantId]);
  return photos;
}
