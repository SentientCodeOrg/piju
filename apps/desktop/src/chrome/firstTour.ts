import { useEffect } from 'react';
import type { Db } from '@piju/core/store/db';
import { readMark, storedWorkspaces, writeMark } from '@piju/core/store/store';
import { mintIdempotencyKey } from '@piju/core/wire/batch';
import { IDEMPOTENCY_HEADER, type Transport } from '@piju/core/wire/types';
import { startTour } from '../../../../resources/js/web/tour/tourStore';
import { isTyping } from '../../../../resources/js/web/keyGuards';
import { covered } from './shortcuts';

/** This device's answer: `seen` — settled; anything else — owed, and the claim's idempotency key. */
export const TOUR_MARK = 'tour';

/** Ask the server to mark this account's desktop walkthrough as shown; whether it still was owed. */
async function claim(transport: Transport, key: string): Promise<boolean> {
  const answer = await transport({
    method: 'POST', path: '/api/v1/tour', body: { surface: 'desktop' },
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', [IDEMPOTENCY_HEADER]: key },
  });
  if (answer.status !== 200) throw new Error(`The tour claim answered ${answer.status}.`);

  return (answer.body as { first?: unknown } | null)?.first === true;
}

/**
 * Start the walkthrough the first time this account opens the desktop app.
 *
 * ⚠️ WHAT THE DEVICE HELD BEFORE ITS FIRST PULL IS THE WHOLE TEST. A device that
 * already holds a workspace belongs to somebody who used PiJu here before the
 * walkthrough existed: it is settled without being drawn. Never ask the cursors:
 * an update's migrations delete them (V48, V49), and this very update would then
 * look like a first run. The mark is written before the pull fills the store, or a
 * quit in between would read as such a device.
 *
 * ⚠️ `seen` ONLY AFTER THE SERVER ANSWERED: offline, the next sync asks again. The
 * server's answer is what keeps a second Mac, or a sign-out and in, from repeating it;
 * one key per device, so a reply lost on the way is replayed and not a refusal.
 */
export function useFirstTour({ db, transport, online, syncedAt }: {
  db: Db; transport?: Transport; online: boolean; syncedAt: string | null;
}): void {
  useEffect(() => {
    void (async () => {
      const mark = await readMark(db, TOUR_MARK);
      if (mark === 'seen') return;
      const known = !mark && (await storedWorkspaces(db)).length > 0;
      const key = mark || mintIdempotencyKey();
      if (!mark && !known) await writeMark(db, TOUR_MARK, key);
      if (!transport || !online || syncedAt === null || (!known && (covered() || isTyping(document.activeElement)))) return;
      const first = await claim(transport, key);
      await writeMark(db, TOUR_MARK, 'seen');
      if (first && !known) startTour();
    })().catch(() => undefined);
  }, [db, transport, online, syncedAt]);
}
