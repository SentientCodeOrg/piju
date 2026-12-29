/**
 * `piju://note/{tenantId}/{id}` and `piju://task/{tenantId}/{id}` — a link
 * that opens one item (`piju-dev://` in a dev build, as sign-in's). Spotlight
 * results arrive the same way: `spotlight.rs` hands a result's identifier,
 * which IS its link, to the deep-link plugin. `?p=` names the profile that
 * indexed it; a link from another profile simply finds nothing here.
 *
 * Sign-in's own links (`auth`, `pair`) stay `session/session.ts`'s.
 */
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';

export const ITEM_SCHEME = import.meta.env.VITE_PIJU_DESKTOP_DEV === '1' ? 'piju-dev' : 'piju';

export interface ItemLink { kind: 'note' | 'task'; tenantId: number; id: number }

export function itemLink(kind: ItemLink['kind'], tenantId: number, id: number, profileId: string, scheme = ITEM_SCHEME): string {
  return `${scheme}://${kind}/${tenantId}/${id}?p=${encodeURIComponent(profileId)}`;
}

export function parseItemLink(raw: string, scheme = ITEM_SCHEME): ItemLink | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== `${scheme}:` || (url.hostname !== 'note' && url.hostname !== 'task')) return null;
  const match = /^\/(\d+)\/(\d+)\/?$/.exec(url.pathname);
  if (!match) return null;
  return { kind: url.hostname, tenantId: Number(match[1]), id: Number(match[2]) };
}

/** Whether `url` is an item link at all — sign-in's listener lets these pass untouched. */
export const isItemHost = (url: URL, scheme = ITEM_SCHEME) => url.protocol === `${scheme}:` && (url.hostname === 'note' || url.hostname === 'task');

let launchRead = false;

/**
 * Every item link from now on, and — once per process — the one that
 * launched the app (`getCurrent`), unless the listener already had it. A
 * later mount (a profile switch) never replays the launch link.
 */
export async function listenItemLinks(open: (link: ItemLink) => void): Promise<() => void> {
  const heard = new Set<string>();
  const take = (urls: string[] | null | undefined, launch: boolean) => {
    for (const raw of urls ?? []) {
      if (launch && heard.has(raw)) continue;
      heard.add(raw);
      const link = parseItemLink(raw);
      if (link) open(link);
    }
  };
  const stop = await onOpenUrl(urls => take(urls, false));
  if (!launchRead) {
    launchRead = true;
    take(await getCurrent().catch(() => null), true);
  }
  return stop;
}
