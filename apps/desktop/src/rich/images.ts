/**
 * An `/attachments/N/preview` image in prose, drawn for real — phase I of
 * `dev-docs/2026-10-02-notes-bigger-items.md`, in the box, the read view, the
 * note and task windows and the post-its.
 *
 * ⚠️ ONLY `srcset` CHANGES, NEVER `src`. The editor's serialiser reads `src`
 * and `alt` alone (`text.ts`), so the stored Markdown is untouched. The
 * bundled stand-in goes in at once; the cached file's `asset:` URL replaces it
 * when `image(id)` answers one (the CSP's `img-src asset:`). Offline and
 * uncached, refused, gone, or not a picture: the stand-in stays.
 */

import { useCallback, useRef } from 'react';
import imageStandIn from './image.svg';

/** Main's own: the session's cache-or-fetch, per workspace. Null signed out, and in a window without the token. */
type ImageSource = (tenantId: number, attachmentId: number) => Promise<string | null>;
let source: ImageSource | null = null;

/** Set by the runtime for the signed-in profile; null on its way out. */
export function setImageSource(next: ImageSource | null): void {
  source = next;
}

/** One workspace's answer for `DesktopProse.image`. */
export function imageFor(tenantId: number): (attachmentId: number) => Promise<string | null> {
  return attachmentId => (source ? source(tenantId, attachmentId).catch(() => null) : Promise.resolve(null));
}

type Image = (attachmentId: number) => Promise<string | null> | undefined;

/** Every `/attachments/N/` id a body names, once each. */
export function attachmentIds(markdown: string): number[] {
  return [...new Set([...markdown.matchAll(/\/attachments\/(\d+)\//g)].map(([, id]) => Number(id)))];
}

/** The drawable ones among `ids`, for a window that holds no token (the tray): main resolves, the window reads the map. */
export async function resolveImages(ids: number[], image: Image): Promise<Record<number, string>> {
  const urls = await Promise.all(ids.map(id => Promise.resolve(image(id)).catch(() => null)));
  return Object.fromEntries(ids.flatMap((id, i) => (urls[i] ? [[id, urls[i]]] : [])));
}

/** A callback ref that watches whatever node it is given — for prose that mounts and unmounts under one component. */
export function useImageHost(image?: Image): (node: HTMLElement | null) => void {
  const live = useRef(image);
  live.current = image;
  const stop = useRef<(() => void) | null>(null);
  return useCallback((node: HTMLElement | null) => {
    stop.current?.();
    stop.current = node ? standInImages(node, id => live.current?.(id)) : null;
  }, []);
}

/** Answers the way to stop watching. `image` absent: the stand-in alone. */
export function standInImages(host: HTMLElement, image?: Image): () => void {
  // Per watcher, not `:not([srcset])`: a later watcher (the prose arrived) asks again for a stand-in.
  const asked = new WeakSet<HTMLImageElement>();
  function standIns() {
    host.querySelectorAll<HTMLImageElement>('img[src^="/attachments/"]').forEach(img => {
      if (asked.has(img)) return;
      asked.add(img);
      if (!img.srcset) {
        img.srcset = imageStandIn;
        // A hover name, not a stored title: `data-title-stand-in` tells the serialiser to leave it out.
        if (!img.title) { img.title = img.alt; img.dataset.titleStandIn = ''; }
      }
      if (img.srcset !== imageStandIn) return;
      const id = Number(/^\/attachments\/(\d+)\//.exec(img.getAttribute('src') ?? '')?.[1]);
      if (!id) return;
      void Promise.resolve(image?.(id)).catch(() => null).then(url => {
        if (!url || img.srcset !== imageStandIn) return;
        img.addEventListener('error', () => { img.srcset = imageStandIn; }, { once: true });
        img.srcset = url;
      });
    });
  }
  const images = new MutationObserver(standIns);
  images.observe(host, { childList: true, subtree: true });
  standIns();
  return () => images.disconnect();
}
