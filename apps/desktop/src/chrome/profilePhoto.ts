import { useEffect, useState } from 'react';

export type FetchProfilePhoto = () => Promise<Blob | null>;

/**
 * The reader's own avatar (`platform/attachments.ts`'s `fetchProfilePhoto`),
 * as an object URL — `UserMenuView`'s `user.photo`, which draws it as an
 * `<img>` (`is-photo`) or falls back to the initials disc it already draws
 * for `null`.
 *
 * ⚠️ IN MEMORY FOR THE SESSION ONLY, unlike a workspace's picture
 * (`workspaceImages.ts`'s own `marks` row): a face is asked for once per
 * launch and kept module-level so every remount of the account menu shares
 * the one fetch and the one object URL, never written to the profile's db.
 * A fresh launch, or a failure, asks again / falls back to initials — no
 * retry loop, offline reads the same as "no photo".
 *
 * ⚠️ `URL.createObjectURL`, NOT A `data:` URL: `tauri.conf.json`'s CSP
 * `img-src` now admits `blob:` alongside `data:` for exactly this.
 */
let cached: { url: string } | null | undefined;
let inflight: Promise<string | null> | null = null;

async function resolve(fetchPhoto: FetchProfilePhoto): Promise<string | null> {
  if (cached !== undefined) return cached?.url ?? null;
  if (inflight !== null) return inflight;
  inflight = (async () => {
    let blob: Blob | null;
    try { blob = await fetchPhoto(); } catch { return null; }
    const url = blob === null ? null : URL.createObjectURL(blob);
    cached = url === null ? null : { url };
    return url;
  })();
  const result = await inflight;
  inflight = null;
  return result;
}

const heard = new Set<(url: string | null) => void>();

/** A new face was stored (Settings › Profile): every face on screen redraws from these bytes. */
export function replaceProfilePhoto(blob: Blob | null): void {
  if (cached) URL.revokeObjectURL(cached.url);
  const url = blob === null ? null : URL.createObjectURL(blob);
  cached = url === null ? null : { url };
  heard.forEach(listener => listener(url));
}

export function useProfilePhoto(fetchPhoto?: FetchProfilePhoto): string | null {
  const [photo, setPhoto] = useState<string | null>(cached?.url ?? null);
  useEffect(() => { heard.add(setPhoto); return () => { heard.delete(setPhoto); }; }, []);
  useEffect(() => {
    if (!fetchPhoto) return;
    let active = true;
    void resolve(fetchPhoto).then(url => { if (active) setPhoto(url); });
    return () => { active = false; };
  }, [fetchPhoto]);
  return photo;
}
