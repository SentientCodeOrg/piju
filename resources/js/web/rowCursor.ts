/**
 * The keyboard row cursor (↑/↓/Enter over a result list), fetched once per
 * document, on `/search`'s first mount.
 *
 * ⚠️ THIS IS A FIX, NOT PAGE 6'S ORIGINAL SHAPE. `web/drawer.ts`'s own docblock
 * said the row cursor was deliberately absent from its modules (fourteen of
 * them, when this was written; six now — see that file's own count)
 * because it "binds `[data-task-id]` over list markup React now owns" — true
 * of the OLD, class-anchored selector, and read as a reason to leave the
 * module out rather than a reason to give the row an opt-in mark the way
 * `web/menu/row.ts`'s `MENU_TARGETS` already had to. The result was measured on a
 * real `/search?q=…`: `window.TasksRowCursor` undefined, no `is-cursor`
 * anywhere, ↑/↓ doing nothing. `TaskRow.tsx` already carries `data-task-row`
 * for `web/menu/row.ts`'s sake (§5.5); `cursor/row.ts`'s `ROWS` reads it too.
 * This file is the loader that was missing, not a new mechanism.
 *
 * ⚠️ NOT A VITE ENTRY, for the same reason `web/drawer.ts` is not one — an
 * entry whose only content is a dynamic `import()` is a round trip for
 * nothing, and this keeps the same shape so the two loaders read as one
 * pattern rather than two.
 *
 * ⚠️ `task-place.js` NO LONGER STANDS HERE — round 6, 2026-09-18 deleted it,
 * and with it the paragraph this used to be: "`task-place.js` BEFORE
 * `cursor/row.ts`, the same order every Blade screen that loaded it kept",
 * because `overlaid()` in `cursor/row.ts` reads `#tasks-drawer.uk-open` and
 * split-vs-overlay used to be `task-place.js`'s decision. It was never a
 * decision this file's own removal could change: `task-place.js` returned at
 * its own `if (!drawer || !control) return` (`:87-89`, no view has rendered
 * `#tasks-drawer`/`[data-place]` since `task-drawer.js` went in round 5), so
 * the class it would have toggled was never toggled either — `overlaid()`
 * reads a selector nothing sets, same as before this file stopped fetching
 * the module that used to justify reading it. `web/drawer.ts` no longer
 * imports it either (its own docblock, round 6's bullet), so there is no
 * second loader left for this one's `await` to have been a no-op against.
 *
 * ⚠️ `.catch(() => {})` IS DELIBERATE, matching `web/drawer.ts`: a blocked,
 * slow or 404'd script must leave the page working, with the arrows simply
 * doing nothing, rather than throwing out of a `useEffect`.
 *
 * ⚠️ THE DRAWER LOADS TOO, THROUGH `web/drawer.ts`'s OWN `loadDrawer()`, NOT A
 * HAND-PICKED SUBSET OF ITS SIX MODULES — a rule this paragraph used to
 * justify by a measurement that work-surfaces page 10 stage 2 has since made
 * untrue for this file's own two callers (`Search.tsx`, `Home.tsx`, both
 * Inertia-only). It read: "Measured on a real `/search`: Enter did nothing,
 * because `window.TaskDrawer` did not exist yet", the row cursor's own
 * `follow()` guarding on `window.TaskDrawer && window.TaskDrawer.open` for
 * that reason, and calling the full `loadDrawer()` was what made
 * `task-drawer.js` assign `.open` and close the gap. It no longer can, and
 * had not been able to for longer than this paragraph said: on an Inertia
 * page `task-drawer.js` early-returned at its own `if (!drawer) return`
 * (`#tasks-drawer` was `@include`'d by `inertia.blade.php` before stage 2 and
 * is not any more), before it ever reached the line that assigned
 * `window.TaskDrawer.open` — and round 5 deleted the file outright
 * (2026-09-18), so there is no `.open` left in it to reach for at all.
 * `window.TaskDrawer.open` exists by the time any
 * key is pressed here regardless — `TaskPanelHost` (mounted once by
 * `Shell.tsx`, ahead of either screen) publishes it, and
 * `window.TasksDrawer.{open,close,currentTask}` besides, on mount; see that
 * file's own docblock for why the drawer's old publish path was inverted
 * rather than reused.
 *
 * ⚠️ AND THE FULL LIST STILL MATTERS, FOR A DIFFERENT REASON THAN THE ONE
 * ABOVE. `TaskSurface.tsx` — what the panel `TaskPanelHost` opens actually
 * draws — reads `filePreview()` directly and, through
 * `web/app/schedule/load.ts`'s own `loadSchedulePicker()`, `dueLabel()` and
 * `schedulePicker()` too, every one of them a global only `loadDrawer()`'s
 * ordered six puts on `window`. Picking a hand-picked subset here would still
 * risk exactly the `ReferenceError` this paragraph used to warn about, just
 * inside the PANEL's own dependencies rather than inside `task-drawer.js`'s
 * `open()` — dormant when this was written, deleted outright since round 5
 * (2026-09-18). `loadDrawer()` is the one list of six, already kept in order
 * for the reason `web/drawer.ts`'s own docblock gives; calling it here means
 * there is still only one list, not a second copy of it to keep in step by
 * hand the next time it changes.
 *
 * ⚠️ AND IT NO LONGER RE-IMPORTS `../app/task-place.js` OF ITS OWN, WHICH USED
 * TO BE THIS FILE'S OWN CALL BELOW. Round 6 (2026-09-18) deleted that file
 * outright — see this file's other docblock, above — so there is nothing
 * left to fetch ahead of `cursor/row.ts` and this function is a single step,
 * `loadDrawer()`'s own six carrying the rest of the warm-up this paragraph
 * describes.
 */

import { loadDrawer } from './drawer';

let pending: Promise<void> | null = null;

/**
 * Put `window.TasksRowCursor`, its keyboard listeners and the task drawer on
 * this document.
 *
 * Answers the same promise on every call after the first, resolved once
 * every module has been evaluated in order — or once one of them has failed,
 * which is not distinguishable from here on purpose.
 */
export function loadRowCursor(): Promise<void> {
  if (pending !== null) {
    return pending;
  }

  pending = (async (): Promise<void> => {
    // TypeScript since the port, so no `@ts-expect-error` on this one.
    await import('./cursor/row');

    armTheDrawer();
  })().catch(() => {});

  return pending;
}

/**
 * Fetch the drawer the first time an arrow key is pressed, and never before.
 *
 * ⚠️ NOT ON MOUNT, AND THE DIFFERENCE IS MEASURED — though what calling
 * `loadDrawer()` here actually buys has changed since this paragraph was
 * written. It used to read: "`window.TaskDrawer` does have to exist before
 * the first Enter — the row cursor's Enter listener and its `follow()` both
 * guard on it and silently do nothing without it, which is the defect this
 * file was written to close." On an Inertia page that guard is no longer
 * this call's to satisfy: `TaskPanelHost` (mounted once by `Shell.tsx`, ahead
 * of `Search`/`Home` ever mounting) publishes `window.TaskDrawer.open` on
 * mount, so it exists before this listener is even registered, let alone
 * before the first arrow — see this file's other docblock, above.
 *
 * ⚠️ SO WHAT THIS CALL STILL BUYS IS THE WARM-UP `seams.ts`'s `openDrawer()`
 * WOULD HAVE GIVEN, WHICH THE ENTER PATH SKIPS. `TaskPanelHost`'s published
 * `window.TaskDrawer.open` calls `openTaskPanel(id)` DIRECTLY
 * (`TaskPanelHost.tsx:365`) — it does not go through `seams.ts`'s
 * `openDrawer()`, so it never fires that function's own `void loadDrawer()`
 * warm-up. Without SOME caller warming the chunk, the panel `TaskPanelHost`
 * opens on Enter would render with `filePreview()`, `dueLabel()` and
 * `schedulePicker()` all momentarily undefined — every one of them a global
 * only `loadDrawer()`'s chunk puts on `window` (see this file's other
 * docblock). Arming this on the first arrow rather than on mount keeps the
 * reasoning that follows: awaiting `loadDrawer()` in a mount effect made
 * every arrival at `/search` fetch all fourteen of the drawer's modules —
 * `task-drawer.js` alone was 117 kB built, before round 5 deleted it
 * (2026-09-18) — whether or not the reader ever touched a row. That is the
 * cost this product deliberately stopped paying when the Blade islands went
 * from 533 kB to 2.7 kB a page by deferring
 * exactly these imports; a keyboard affordance is not a reason to take it
 * back for everybody.
 *
 * ⚠️ AN ARROW IS THE RIGHT TRIGGER, not Enter. Enter alone means nothing here —
 * there is no cursor to open until an arrow has put one somewhere — so by the
 * time Enter can do any work the fetch this starts has had a whole keystroke to
 * land. Waiting for Enter itself would mean the first press opened nothing.
 *
 * ⚠️ CAPTURE PHASE, so a `Pressable` between the key and `document` cannot eat
 * it (`PressResponder.onKeyDown` stops Enter and Space, and the row's own
 * children are `Pressable`s). `once` removes it after the first arrow, so this
 * is one listener for the life of the document and not one per press.
 */
function armTheDrawer(): void {
  document.addEventListener(
    'keydown',
    (event: KeyboardEvent): void => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
        return;
      }

      void loadDrawer();
    },
    { capture: true, once: true }
  );
}
