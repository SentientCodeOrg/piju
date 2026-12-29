import { useEffect, useState } from 'react';
import type { Db } from '@piju/core/store/db';
import { readMark, writeMark } from '@piju/core/store/store';

type Listed = { tenantId: number; name: string; image?: string | null };
export type FetchWorkspaceImage = (url: string) => Promise<string | null>;

/** `marks` row per workspace: `{ url, data }` — the picture outlives a restart and goes with the profile's db. */
const markFor = (tenantId: number) => `workspace_image:${tenantId}`;

/**
 * URLs the server refused this session — not asked again until the app starts
 * again. The list is re-read on every local edit, and a picture that keeps
 * failing was fetched each time. A network failure (a throw) is not kept, so
 * the rail heals once the device is back online.
 */
const failed = new Set<string>();

/**
 * One workspace's picture as a `data:` URL: the kept copy while its URL (and
 * so its `v=`) still matches, else a fresh fetch, kept. A failed fetch falls
 * back to the copy it had — an older picture of the same workspace beats the
 * glyph — and a workspace the server says has none (`url` null) draws none.
 */
export async function workspaceImage(db: Db, tenantId: number, url: string | null, fetchImage?: FetchWorkspaceImage): Promise<string | null> {
  if (url === null) return null;
  let held: { url?: unknown; data?: unknown } | null = null;
  try { held = JSON.parse((await readMark(db, markFor(tenantId))) ?? 'null'); } catch { held = null; }
  const kept = typeof held?.data === 'string' ? held.data : null;
  if (kept !== null && held?.url === url) return kept;
  if (failed.has(url) || !fetchImage) return kept;
  let data: string | null;
  try { data = await fetchImage(url); } catch { return kept; }
  if (data === null) { failed.add(url); return kept; }
  await writeMark(db, markFor(tenantId), JSON.stringify({ url, data }));
  return data;
}

/**
 * `Chrome::lens()`'s `Workspaces::images()`, off this device: the workspace
 * list with `image` turned from the server's URL into what the rail can draw.
 * Re-run on every re-read of the list — a kept match costs one `marks` read,
 * and a URL that failed once this session is not fetched again.
 */
export function useWorkspaceImages(db: Db, workspaces: Listed[], fetchImage?: FetchWorkspaceImage): Listed[] {
  const [images, setImages] = useState<Map<number, string>>(() => new Map());
  useEffect(() => {
    let active = true;
    void Promise.all(workspaces.map(async one => [one.tenantId, await workspaceImage(db, one.tenantId, one.image ?? null, fetchImage)] as const))
      .then(pairs => { if (active) setImages(new Map(pairs.flatMap(([id, data]) => (data === null ? [] : [[id, data] as const])))); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [db, workspaces, fetchImage]);
  return workspaces.map(one => ({ tenantId: one.tenantId, name: one.name, image: images.get(one.tenantId) ?? null }));
}
