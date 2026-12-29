/**
 * The flashes a screen actually raised, and the sentence it queued for the
 * next document load — read off `flashStore.ts`'s real store, never a
 * stand-in for it.
 *
 * ⚠️ PHASE 8 SEAM #2 MOVED THE PRODUCT'S FLASH OFF `window.TasksFlash`.
 * `web/seams.ts`'s `flash()`/`flashSay()`/`flashOnNextPage()` call
 * `showFlash()`/`queueFlashForNextLoad()` in `chrome/flashStore.ts` DIRECTLY
 * now — see that file's own docblock. A test that still assigned a stub to
 * `window.TasksFlash` was pinning a contract the code no longer has: the
 * stub's `say`/`set` sat there uncalled, the array it pushed into stayed
 * empty, and the assertion failed loud rather than agreeing with itself the
 * way a mocked `../seams` would have. This file is the replacement — read
 * the real store's own output, the same one `<FlashHost />` renders from.
 *
 * ⚠️ ONE LINE IN `beforeEach`:
 *
 *   said = captureFlashes();
 *
 * replaces BOTH the old stub assignment and its `afterEach` deletion — there
 * is nothing left to delete, because nothing is assigned onto `window` any
 * more.
 *
 * ⚠️ `readFlashes()` RETURNS A SNAPSHOT, NOT AN EVENT — `subscribeFlash`'s
 * `notify()` fires on every add AND every dismiss, and each firing hands the
 * WHOLE current stack to every listener, not merely what changed. Recording
 * it verbatim would double-count a first flash on the second one's own
 * notification, and would "forget" one a dismissal already removed by the
 * time a listener looked. So this tracks which ids it has already recorded
 * and only ever grows `said` — a dismissal (the reader's own click, or
 * `showFlash`'s own 6s timer) does not un-say a message, matching what a
 * reader who glanced away and back actually remembers having been told.
 *
 * ⚠️ `forgetFlashes()` ON EVERY CALL, DELIBERATELY — THE ONE PLACE THIS FILE
 * TOUCHES MODULE STATE. `flashes` and `nextId` are `flashStore.ts`'s own
 * module state (see that file's own docblock on why), shared by every test
 * in one file the same way `web/app/mine/childMoveUndo.ts`'s `pending` was —
 * the hazard that let a superseded offer's write dismiss the WRONG toast.
 * Clearing the stack and restarting `nextId` at 1 for each test keeps ids
 * readable in failure output (test two's first flash is always id 1, never
 * id 6), and it is SAFE against `showFlash`'s own 6000ms
 * `window.setTimeout`, id reuse included: that timer only ever calls
 * `dismissFlash`, which only REMOVES a live record — it cannot retroactively
 * un-push a message this file already recorded into `said` the instant
 * `showFlash` ran, synchronously, before any timer could fire. A stale timer
 * from an earlier test firing mid-test-two (the machine runs several
 * sessions; six real seconds do pass sometimes) can at worst dismiss a
 * same-numbered LIVE flash early — invisible here, because neither this
 * helper nor the files it replaced ever read `readFlashes()`'s live count,
 * only what was said.
 *
 * ⚠️ THE PREVIOUS SUBSCRIPTION IS TORN DOWN FIRST. Calling this again
 * without unsubscribing the last one would leave every earlier test's dead
 * listener on `flashStore.ts`'s `listeners` Set for the rest of the file's
 * run — `subscribeFlash` hands back exactly the function for that, so there
 * is no reason to leave it uncalled.
 */

import {
  forgetFlashes,
  KEY,
  parse,
  readFlashes,
  subscribeFlash,
  type FlashLink,
  type FlashStatus,
} from '../flashStore';

export interface SaidFlash {
  message: string;
  status: FlashStatus;
  /**
   * The place the sentence names, where it named one — `{ href, label }`,
   * already through `flashStore.ts`'s own `normalizeLink`, which is the
   * point of reading it back HERE rather than off the caller's argument. A
   * test asserting `link` is asserting what the reader would be able to
   * press, not what a screen asked for.
   */
  link?: FlashLink;
}

let unsubscribe: (() => void) | null = null;

/**
 * Subscribe fresh and hand back the array THIS test's own flashes land in.
 * Safe to call once per test, in `beforeEach` — see this file's own
 * docblock for why calling it again is what tears the last subscription
 * down and clears the store, rather than a separate `resetFlashes()` a
 * caller could forget to reach for.
 */
export function captureFlashes(): SaidFlash[] {
  unsubscribe?.();
  forgetFlashes();

  const said: SaidFlash[] = [];
  const seen = new Set<number>();

  unsubscribe = subscribeFlash(() => {
    for (const record of readFlashes()) {
      if (seen.has(record.id)) continue;

      seen.add(record.id);
      said.push({ message: record.message, status: record.status, link: record.link });
    }
  });

  return said;
}

/**
 * What `flashOnNextPage()`/`queueFlashForNextLoad()` left in sessionStorage
 * for the next document load — `null` when nothing is queued. Reads back
 * through `flashStore.ts`'s own `parse()`/`KEY` rather than a second
 * hardening table this file would have to keep in step with that one.
 *
 * ⚠️ A READ, NOT A TAKE — unlike `takeAndShow()`'s own
 * `sessionStorage.removeItem`, this does not consume the entry, because a
 * test calls it to ASSERT what was queued, not to simulate the next page
 * loading it.
 */
export function queuedFlash(): SaidFlash | null {
  return parse(window.sessionStorage.getItem(KEY));
}
