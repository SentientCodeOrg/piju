import { useEffect, useState } from 'react';
import type { Db } from '@piju/core/store/db';
import { readMark, writeMark } from '@piju/core/store/store';
import type { BoardSummary } from '@piju/core/view/boards';
import { DESKTOP_BASE_URL } from '../session/session';

type Pin = { workspace: string; board: BoardSummary };
type FetchImage = (url: string) => Promise<string | null>;

/** Space pictures use the authenticated API route; the browser URL needs a cookie. */
export async function spaceIconImage(db: Db, board: Pick<BoardSummary, 'spaceId' | 'image'>, fetchImage?: FetchImage): Promise<string | null> {
  if (!board.image) return null;
  const mark = `space_icon:${board.spaceId}`;
  const held = await readMark(db, mark);
  let saved: { url?: string; data?: string } | null = null;
  try { saved = held ? JSON.parse(held) : null; } catch { /* stale mark */ }
  if (saved?.url === board.image && saved.data) return saved.data;
  if (!fetchImage) return saved?.data ?? null;
  const query = board.image.includes('?') ? board.image.slice(board.image.indexOf('?')) : '';
  const data = await fetchImage(`${DESKTOP_BASE_URL}/api/v1/spaces/${board.spaceId}/icon${query}`);
  if (!data) return saved?.data ?? null;
  await writeMark(db, mark, JSON.stringify({ url: board.image, data }));
  return data;
}

export function useSpaceIconImages(db: Db, pins: Pin[], fetchImage?: FetchImage): Pin[] {
  const [images, setImages] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    let active = true;
    void Promise.all(pins.map(async ({ board }) => [board.spaceId, await spaceIconImage(db, board, fetchImage)] as const))
      .then(found => { if (active) setImages(new Map(found.flatMap(([id, data]) => data ? [[id, data] as const] : []))); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [db, pins, fetchImage]);
  return pins.map(pin => ({ ...pin, board: { ...pin.board, image: images.get(pin.board.spaceId) ?? null } }));
}
