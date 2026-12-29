/**
 * The schedule picker's pure half and the words a date is said in — both
 * fetched by `loadDrawer()`'s own fourteen modules, never imported by this
 * file itself.
 *
 * ⚠️ NO MODULE OF ITS OWN, AND THAT IS THE WHOLE POINT. `web/drawer.ts`'s own
 * docblock: "THE ORDER IS THE CONTRACT" — `web/dueLabel.ts` first, `agenda.js`
 * long before `web/schedule/picker.ts`, because `web/schedule/picker.ts:267` captures
 * `window.TasksAgenda` AT LOAD. A picker imported here on its own, ahead of or
 * beside that order, would throw on its first minute sum the moment anything
 * called it. So this file has exactly one import — `loadDrawer()` itself —
 * and reads what it left on `window` through `web/seams.ts` once it resolves.
 *
 * ⚠️ UNDEFINED BEFORE THE PROMISE SETTLES, NEVER A THROWN CALL — the same
 * bargain `dueLabel()`, `filePreview()` and `richEditor()` already struck (see
 * `web/seams.ts`). Every caller here awaits one of these two functions before
 * touching what they hand back, and optional-chains it besides: a blocked,
 * slow or 404'd chunk (a deploy mid-session) must leave the page with a date
 * cell and a picker that simply do nothing, never a React screen that throws.
 */

import { loadDrawer } from '../../drawer';
import { dueLabel, schedulePicker, type DueLabel, type SchedulePicker } from '../../seams';

/**
 * The schedule picker's arithmetic, once the drawer's ecosystem is on this
 * document.
 *
 * ⚠️ AWAIT IT, ALWAYS. Reading `schedulePicker()` directly, ahead of this
 * promise, is the same first-click no-op `openDrawer()`'s own docblock warns
 * about — not a throw, a silent `undefined` on the very first press of the
 * session.
 *
 * ⚠️ THE IMPORT IS SHARED. `loadDrawer()` memoises its own promise, so a
 * `SchedulePicker` panel and a task drawer opened in the same tick — or two
 * date cells pressed together — fetch one chunk between them, the second
 * simply awaiting the first's already-settled promise.
 */
export async function loadSchedulePicker(): Promise<SchedulePicker | undefined> {
  await loadDrawer();

  return schedulePicker();
}

/**
 * The words a date is said in, once the drawer's ecosystem is on this
 * document.
 *
 * ⚠️ `web/dueLabel.ts` IS THE FIRST OF `loadDrawer()`'s FOURTEEN, so this
 * settles no later than `loadSchedulePicker()` above — a date cell that only
 * ever needs to relabel itself after an edit has no reason to wait on the
 * picker's own readiness, and does not: two independent calls into the same
 * shared promise.
 */
export async function loadDueLabel(): Promise<DueLabel | undefined> {
  await loadDrawer();

  return dueLabel();
}
