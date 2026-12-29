/**
 * TaskPanelHost — the task detail panel, opened over any Inertia page.
 * Work surfaces page 10, stage 2 (batch S2c); placement parity (split, side,
 * centre, the reader's stored choice, and the drag-to-resize grip) is batch
 * S2e-1.
 *
 * ⚠️ MODELLED ON `resources/js/web/settings/Host.tsx`, FOR ITS OWN STATED
 * REASONS, restated here rather than re-argued: the box is Tier B because
 * `@piju/ui`'s `StyleSheet.create` refuses `position: 'fixed'`
 * (`packages/ui/style.ts:62-68`), so this file owns the overlay and
 * `TaskSurface` (Tier B itself, drawing a Tier A tree) owns everything
 * inside it; ESC and a backdrop click both route through the ONE close path
 * (`closeTaskPanel()`); the body scroll-locks for the life of the open
 * panel; the opener's focus is captured the moment the panel opens and
 * restored the moment it shuts; everything outside the overlay is marked
 * `inert` while it is up, and released — only what THIS effect itself set,
 * an already-`inert` sibling is left alone — on close.
 *
 * ⚠️ NONE OF THAT IS TRUE IN `split`, AND THAT IS THE WHOLE POINT OF THIS
 * BATCH. `resources/js/app/task-place.js`'s own central paragraph: "SPLIT IS
 * THE ONE THAT IS NOT AN OVERLAY... Side and centre are UIkit off-canvases
 * ... all three correct for a panel laid OVER the work, and all three fatal
 * for one laid BESIDE it, where the reader's next act is to click the next
 * row." So every one of the five behaviours above — the backdrop and its
 * click-to-close, `inert` on the rest of the document, the body scroll
 * lock, and the Tab-cycling half of the focus trap — is conditional on the
 * EFFECTIVE place being an overlay (`isOverlay` below), not merely present
 * whenever the panel is open. ESC still closes a docked panel too (see the
 * combined keydown handler below) — that is not an overlay behaviour, it is
 * the one way to close a panel with no visible close affordance otherwise
 * unreachable by mouse, and the vanilla drawer answers Escape identically
 * whichever place is in force (`task-place.js:547-553`).
 *
 * ⚠️ `place.ts` OWNS THE STORE AND THE ARITHMETIC; THIS FILE OWNS EVERY DOM
 * READ AND WRITE. `effectivePlace()` there never touches `localStorage` or
 * the DOM — it is a pure fold of the stored preference and a `wide`
 * boolean — so it is this file's job to watch `WIDE_QUERY` live (the same
 * `matchMedia` + `change`-listener shape `settings/Host.tsx:96-108` already
 * uses for its own breakpoint) and re-settle the panel when the window
 * crosses it, without a reload and without rewriting the stored preference.
 *
 * ⚠️ `data-task-panel` CARRIES THE EFFECTIVE PLACE NOW, NOT A BARE PRESENCE
 * MARKER. The contract with batch S2e-2's `resources/js/web/cursor/row.ts`
 * (`overlaid()`) is unchanged in shape — the attribute is still on the
 * portal root, still one of exactly three literal strings, never empty and
 * never absent while the panel is up — it simply carries `'split' | 'side'
 * | 'centre'` instead of the empty string the earlier batch left it. Do not
 * rename the attribute itself.
 *
 * ⚠️ `split` HAS NO BACKDROP ELEMENT AT ALL, DELIBERATELY. An empty
 * translucent sheet with nothing behind it to dim would still eat clicks
 * meant for the pane if it existed — the vanilla drawer does not draw one
 * either (`app-shell.css`'s own `SPLIT` section: "THERE IS NO UIkit
 * COMPONENT INVOLVED"). The docked root (`.piju-task-panel-split`) is a
 * plain fixed box with nothing painted outside the panel itself.
 *
 * ⚠️ `body.tasks-split-open` IS REUSED VERBATIM; NOTHING ELSE ABOUT THE
 * VANILLA SPLIT RULES IS. `app-shell.css:653`'s `body.app.tasks-split-open
 * .tasks-pane { width: calc(100% - var(--tasks-split-w)) }` is what makes
 * the pane narrow to leave room, and it is already loaded on every Inertia
 * screen (`app/layouts/admin.blade.php`'s own `@vite` array, which
 * `inertia.blade.php` extends via `app.layouts.admin` same as every Blade
 * screen) — `Chrome`'s `appShell: true` already stamps `body.app` on these
 * screens (`RendersAppScreen.php`), so reusing the ONE class this file adds
 * (`tasks-split-open`) is what lights the existing rule up. `#tasks-drawer
 * .tasks-drawer--split`'s own rules are scoped to that vanilla id and are
 * never read here — this file's own geometry lives in `task-panel.css`
 * under `.piju-task-panel*` names.
 *
 * ⚠️ THE PLACE MENU IS NOT OFFERED ON `/t/{task}` — checked against the code
 * rather than assumed, per this batch's brief. `screens/App/Task.tsx` (the
 * PAGE frame) never renders this host at all — only `chrome/Shell.tsx` does,
 * unconditionally, on every Inertia route including that one, because
 * `Shell` is the one tree Inertia keeps mounted across every visit
 * (`Shell.tsx`'s own comment beside its `<TaskPanelHost />`). Nothing in the
 * task page's own component tree ever calls `openTaskPanel()` — its
 * `onOpenTask` is a plain `router.visit('/t/' + id)`, never a panel swap —
 * so in the ordinary "open a task" flow the menu is unreachable there
 * exactly as the brief describes. It was technically NOT unreachable in
 * every path: `web/quickAdd/box.ts`'s "show the task you just created" button
 * called the published `window.TasksDrawer.open()` global from any page that
 * still loaded the vanilla scripts stack, `/t/{task}` included. Round 4b-ii
 * (2026-09-18) deleted that file — its replacement, `web/chrome/
 * quickAddStore.ts`'s `openQuickAddTask()`, deliberately does NOT feature-
 * detect `window.TasksDrawer` any more (see that function's own docblock,
 * "AND IT IS `seams.ts`'s `openDrawer()`, NOT `window.TasksDrawer`"), because
 * `TaskPanelHost` is now guaranteed mounted beside it under `Shell.tsx`. Not
 * verified here whether another still-vanilla caller kept this edge case
 * open some other way — `task-steps.js`, one candidate, is itself gone now
 * (round 6, 2026-09-18, deleted it) — this docblock no longer has quick add
 * as its example. Rather than inventing a UIkit-style full
 * fallback for that one pre-existing edge case
 * (out of this batch's scope), this file reads `window.location.pathname`
 * directly — no Inertia context dependency, so existing tests that render
 * this component outside an Inertia tree keep working — and simply does not
 * offer the menu there, folding a stored `split` down to `side` the same way
 * `effectivePlace()` already folds one that does not fit the window. The
 * stored preference itself is never touched by this fold.
 *
 * ⚠️ THE THREE CALLBACKS `TaskSurfaceProps` ASKS FOR — see that file's own
 * docblock and `screens/App/Task.tsx` for the PAGE frame's answers:
 *   - `refresh(only)` ignores `only` — Inertia's own partial-reload key
 *     list, meaningless to a plain `fetch` — and re-fetches the one task
 *     this panel holds open, in full. Said in the code too, so the next
 *     reader does not file the drop as an oversight.
 *   - `onOpenTask(id)` calls `openTaskPanel(id)` — it SWAPS which task the
 *     panel shows, it never navigates. `router.visit('/t/' + id)` from in
 *     here would throw the reader off the board they were looking at, which
 *     is the entire reason a panel exists over a page
 *     (`resources/views/app/partials/task-drawer.blade.php`'s own first
 *     paragraph).
 *   - `onLeave()` calls `closeTaskPanel()` AND `window.location.reload()` —
 *     see this file's own DEFECT-2 note beside `onLeave`'s definition below
 *     for why a bare close is not enough.
 *
 * ⚠️ A QUIET LOADING STATE, NOT NOTHING. `open(id)` renders the overlay the
 * same render it is asked for, before `read()` has answered — a press that
 * paints no box for the length of a round trip reads as a broken button.
 * The box holds a plain `Notice` until the fetch lands, then swaps to the
 * real `TaskSurface`.
 *
 * ⚠️ A FAILED FETCH CLOSES THE PANEL AND RAISES `flash()`, rather than
 * leaving the loading box up forever or swapping it for an empty one — the
 * same `result.error ?? t('save_failed')` ladder `TaskSurface.tsx` already
 * uses for every write, reused here for the one read this file makes.
 *
 * ⚠️ RE-OPENING THE SAME ID RE-FETCHES, AND THAT IS WHY THE EFFECT BELOW
 * DEPENDS ON `panel` (THE WHOLE STORE SNAPSHOT), NOT ON `taskId` ALONE.
 * `taskPanelStore.ts`'s own docblock: "NOTIFIES EVEN WHEN THE SAME ID IS
 * ALREADY OPEN" — `openTaskPanel` always assigns a brand-new `{ taskId }`
 * object, so `useSyncExternalStore` hands this component a NEW `panel`
 * reference on every open, same id or not. `Object.is(7, 7)` is `true`,
 * so an effect keyed on the bare `taskId` NUMBER would silently skip the
 * re-run precisely when a reader re-presses an already-open row asking for
 * fresh state — the one case the store's own repeat-notify exists for.
 *
 * ⚠️ A LATER REQUEST WINS OVER AN EARLIER ONE STILL IN FLIGHT. `requestSeq`
 * is a plain counter bumped on every `load()` call; a response is applied
 * only if it is still the most recent request when it lands. Opening task 7
 * then immediately task 9 must not have 7's slower answer clobber 9's.
 *
 * ⚠️ `KEY={shownData.task.id}` ON `<TaskSurface>` BELOW, DELIBERATELY.
 * `onOpenTask` swaps the panel's task WITHOUT a navigation — same route,
 * same position in the tree — which is exactly the shape of bug where a
 * component's own internal state (a title mid-edit, an open popover) leaks
 * from the task you were on into the task you just swapped to. The PAGE
 * frame at least changes the URL on a swap; the panel never does. Keying on
 * the task id forces a clean remount instead of trusting that every one of
 * `TaskSurface`'s own `useState` calls already resets itself on a prop
 * change alone — a defensive host-side choice, invisible to `TaskSurface`
 * itself (`key` is stripped before props ever reach it).
 *
 * ⚠️ TWO GLOBALS ARE PUBLISHED ON MOUNT AND REMOVED ON UNMOUNT —
 * `window.TaskDrawer.{open,openBoards,dismissIf,reload}` and
 * `window.TasksDrawer.{open,close,currentTask}`
 * — and this is the ADDENDUM half of the page-10-stage-2 contract, not an
 * afterthought. `resources/js/app/task-drawer.js` assigns every one of them
 * PAST its own `#tasks-drawer` guard (`:866-870`), so removing the include
 * that used to put that element on every Inertia document (stage 2's own
 * flip, `D` below) makes every one of them vanish from `window` — and they
 * are not read only by curiosity:
 *   - `web/cursor/row.ts:712` (`follow()`) and `:991` (the Enter/Space handler)
 *     both call `window.TaskDrawer.open(cursor)` — Enter on a row is
 *     `/search`'s primary keyboard path to opening a task at all.
 *   - `web/menu/row.ts` calls `window.TaskDrawer.open(id)`
 *     for the ⋯ menu's "Open task details", the planner backlog's row and a
 *     time-block chip.
 *   - `web/quickAdd/box.ts:2089`/`:2132`'s `openControl()`/`openInPlace()` asked
 *     `window.TasksDrawer.open` for the button that shows the task just
 *     created, until round 4b-ii (2026-09-18) deleted the file — see this
 *     file's own top docblock for why its replacement no longer does; its
 *     own docblock states the rule this host is answering:
 *     "AND THE CAPABILITY IS ASKED OF THE DRAWER, not guessed from the
 *     page." Leaving the API unpublished is not React declining to write a
 *     seam — it is the drawer LYING about itself, to every caller that has
 *     always trusted `typeof window.TaskDrawer.open === 'function'` as the
 *     honest answer to "is there somewhere to show this task".
 * This is, on purpose, the ONE place in the React tree that WRITES a global
 * seam rather than reading one through `web/seams.ts` — inverting this
 * repo's standing rule ("read seams through `web/seams.ts`, never write
 * one"). The reason the rule bent here and nowhere else: the vanilla
 * module WAS the drawer, and every other React island only ever ASKED it for
 * things. On an Inertia host there was no vanilla drawer left to ask — React
 * IS the drawer now — and the honest way to answer "does a panel exist here"
 * is to say so on the same global every caller already checks, not to invent
 * a fifth way to ask the same question through `seams.ts`.
 *
 * ⚠️ AND THE VANILLA DRAWER IS NOW FULLY RETIRED, WHICH THAT PARAGRAPH USED
 * TO SAY OTHERWISE. It named "the three Blade pages that still render
 * `task-drawer.blade.php`" — `my-tasks.blade.php`, `space.blade.php`,
 * `plan.blade.php` — and none of the three exists on disk any more, nor does
 * the partial they included. `my-tasks.blade.php` went with the `react_mine`
 * flag it was gated on (`config/tasks.php`'s "Work surfaces" block is empty
 * now and says so); `space.blade.php` and `plan.blade.php` had already
 * stopped being reached by any route before they followed it off disk.
 * Nothing in the product renders `#tasks-drawer`, so `task-drawer.js` used to
 * early-return at its own `if (!drawer) return` on every document that still
 * evaluated it — round 5 (2026-09-18) deleted the file outright, so no
 * document evaluates anything at all any more — and this host is the only
 * publisher of the globals below. The rule still bends here — the callers
 * listed above are vanilla and still read `window.TaskDrawer` at click time —
 * it simply no longer bends around a second live implementation.
 *
 * ⚠️ AND A THIRD CALLER OPENS THIS PANEL WITHOUT PRESSING ANYTHING: THE
 * ADDRESS BAR. `?task={id}` on a board is the product's in-app deep link,
 * read by `task-drawer.js:15259` on every Blade screen that draws a drawer
 * and — until this host learned it — by nothing at all on an Inertia one.
 * The reader lives beside the published globals below rather than on a
 * screen, so the board and `/mine` are served by the same reader. See that
 * effect's own docblock for the four questions it had to answer: the
 * `/^\d+$/` guard, the untouched address, the ordering hazard the vanilla's
 * `DOMContentLoaded` wait exists for, and what an Inertia visit does to a
 * panel a link opened.
 *
 * ⚠️ `currentTask()` HANDS OUT A COPY, NEVER THE LIVE OBJECT — the exact five
 * fields `task-drawer.js:929` already returns, for the reason its own
 * comment gives: "Handing out the live object would let a caller write to
 * the drawer's own state from outside it." Read through `loadedRef`, a ref
 * kept in step with `loaded` by its own effect below, because this function
 * is assigned ONCE, on mount — closing over `loaded` directly would freeze
 * it at whatever the panel was showing (or not showing) the moment this
 * component first mounted.
 *
 * ⚠️ `dismissIf()` AND `reload()` ARE PUBLISHED HERE TOO, AND THEY WERE NOT —
 * a measured gap rather than a deferral, and silent because `web/menu/row.ts`
 * asks for both behind its own `window.TaskDrawer && window.TaskDrawer.X`
 * guard, so a drawer that does not answer reads as the row doing nothing:
 *   - `web/menu/row.ts` calls `dismissIf(id)` once a delete has landed.
 *     Without it, deleting a task from its row menu while this panel stood
 *     open on that same task left the reader reading — and able to comment
 *     on — a task the database no longer had.
 *   - `web/menu/row.ts` calls `reload({quiet: true})` for a write
 *     on a SUB-TASK row inside this panel, the one task that menu serves which
 *     is not drawn by a server-rendered view. Both were unreachable until
 *     `web/menu/row.ts` learned to recognise this panel — `[data-task-panel]`
 *     beside `#tasks-drawer`, the same additive pair `web/cursor/row.ts:439`
 *     makes and, now that `shortcuts.js` is deleted, its port
 *     `resources/js/web/shortcuts.ts:232-233` makes too — because
 *     `#tasks-drawer` alone had been answering `false` on every document
 *     since the vanilla drawer retired.
 *     That line and these two assignments are ONE change: flipping `inDrawer`
 *     on its own would route those writes at a function that does not exist,
 *     and the reader would get nothing at all where they had at least been
 *     getting a page reload.
 *
 * ⚠️ `dismissIf()` GATES ON THE STORE, NEVER ON `loadedRef` ALONE, AND THE
 * VANILLA PAID FOR THAT LESSON TWICE — `task-drawer.js:15239`'s own docblock
 * and `openBoards()`'s below it: *"`current` outlives the panel being shut …
 * testing it by itself would 'close' a drawer that is not open and, on the
 * task's own page, NAVIGATE."* `loaded` here is exactly as long-lived and for
 * exactly that reason (see `wasShowingRef`'s own docblock: it is never
 * cleared, because `currentTask()` above reads it). MEASURED, neither half of
 * the vanilla's consequence can reach this port — this host is never the page
 * frame (`frame` is hard-coded to `'panel'`), and `closeTaskPanel()` carries
 * its own repeat-close guard (`taskPanelStore.ts`: *"A repeat close (already
 * closed) notifies nobody"*). What a `loaded`-only gate would still get wrong
 * is the ANSWER: it would tell the caller `true` — "yes, that was the panel
 * showing it" — about a panel that was shut, which is the one thing this
 * function exists to say. `readTaskPanel().taskId`, read fresh at call time,
 * is the honest gate and costs nothing.
 *
 * ⚠️ AND READ FROM THE STORE RATHER THAN CLOSED OVER, BECAUSE THE PUBLISH
 * EFFECT IS `useEffect(…, [])`. It runs once, at mount, deliberately: the
 * globals exist for the life of the document, and a dependency array that
 * republished them on every task change would be a different seam. A closure
 * over that render's `taskId` would therefore be frozen at `null` for ever.
 * `currentTask()` solves the same problem with `loadedRef`; these two read
 * `readTaskPanel()` instead, which is fresher still and needs no effect to
 * keep it in step. `load()` is safe to close over for the same reason a ref
 * would be — it is a `useCallback(…, [])` and never changes identity.
 *
 * ⚠️ `reload(options)` IS `refresh()`'s OWN BODY, AND `refresh()` ITSELF
 * CANNOT BE PUBLISHED. That function is declared PAST the
 * `taskId === null && !primed` early return, so on the render where a shut
 * panel returns `null` it does not exist at all; what both of them do is
 * `load()` on the task the reader is already in, which `load()`'s own
 * docblock and the scroll effect keyed on `shownTaskId` between them make a
 * re-ask that never scrolls back to the title.
 *
 * ⚠️ `quiet: false` HAS NO MEANING IN THIS PORT AND IS NOT GIVEN AN INVENTED
 * ONE. The vanilla keeps `SWAP_CLASS` and `DIM_CLASS` apart precisely so its
 * `reload()` can re-fetch without blanking; here they are one class
 * (`SWAPPING_CLASS` below) because a re-ask never unmounts anything —
 * `swapping` is false whenever `loaded.taskId === taskId`, nothing dims, and
 * the scroll is not reset. EVERY re-ask through this seam is therefore already
 * the quiet one, and the options object is accepted and ignored rather than
 * grown a second behaviour no caller asks for: grepped, the only two callers
 * in the product (`web/menu/row.ts`) pass `{quiet: true}` and
 * nothing else. The parameter stays in the signature because the vanilla's own
 * reason for its shape still holds — `reload` is taken as a `.then()` handler
 * there, and a boolean would read every response body as "yes, quietly".
 *
 * ⚠️ AND THE OTHER HALF THE VANILLA'S EXPORT CLAIMS BESIDE THE RE-FETCH —
 * *"reload() re-fetches the panel and then repaints the list behind it"*
 * (`task-drawer.js:15201`). There that is `render()` → `paintSubtaskRows()`
 * (`:5579`), patching the sub-task rows of the open task wherever they are
 * drawn on the document behind the drawer. This port patches nothing behind
 * it, and does not need to: every landed answer from `load()` dispatches
 * `tasks:task-updated` (see that function's own docblock), which
 * `web/app/mine/useMineLive.ts` and `web/app/home/useLive.ts` coalesce into a
 * re-ask of the WHOLE list from the server — strictly more than a patch of the
 * rows the panel happens to know about. On a screen carrying neither hook the
 * panel is right and the view behind it is one redraw stale, which is
 * `web/menu/row.ts`'s own stated tolerance on this branch: it calls
 * `TasksViewRefresh.refresh()` itself immediately after this seam, and on
 * `/mine` and Home that door is the React screen's own re-ask again
 * (`useMineLive.ts`'s `adoptView()`).
 *
 * ⚠️ `space_id` IS TYPED `number | null` HERE, NOT THE BARE `number`
 * `seams.ts:159`'s OWN (DOCUMENTATION-ONLY, NOTHING YET READS IT THROUGH
 * THAT INTERFACE) TYPE CLAIMS. A task can carry no space at all — see
 * `TaskSurface.tsx`'s own `task.space !== null ? … : t('no_space')` — and
 * the vanilla drawer's `current.space_id` is exactly as nullable on the
 * same data. The narrower type there was never exercised by a caller; this
 * one is honest about the shape instead of repeating it.
 *
 * ⚠️ THE PORTAL ROOT — THE BACKDROP IN `side`/`centre`, THE DOCKED BOX'S OWN
 * WRAPPER IN `split` — THE OUTERMOST ELEMENT HANDED TO `createPortal` —
 * CARRIES `data-task-panel` AND `data-panel-task={String(taskId)}`. This is
 * a CONTRACT with batch S2d/S2e-2's `resources/js/web/cursor/row.ts`
 * (`overlaid()` and `openTask()`), not decoration: do not rename either
 * attribute. `data-panel-task` is read off the STORE'S `taskId` rather than
 * off the fetched data, so it is correct the instant the panel opens, before
 * `read()` has answered.
 *
 * ⚠️ NEITHER `TaskSurface` NOR `TaskDetailView` DRAWS A CLOSE BUTTON —
 * `ui/app/task/TaskDetailView.tsx`'s own docblock: "NO `frame` PROP. A
 * page/panel difference would only ever be about CHROME — a close button,
 * an outer scroll boundary, how tall the view is allowed to be — and none
 * of that is this file's business." That chrome is this file's own place
 * menu and ✕, built below: previously the panel had no visible close
 * affordance at all (ESC and a backdrop click only), which is silently
 * unreachable by mouse in `split`, where a backdrop click does nothing on
 * purpose. One button, reusing the existing `close` string
 * (`resources/js/lang/en.js`'s own `js` group already carries it).
 *
 * ⚠️ AND THE PAIR IS HANDED DOWN TO THE ACTION ROW RATHER THAN DRAWN ON A
 * ROW OF ITS OWN. They used to be a strip above the surface, with a rule
 * under it; `task-drawer.blade.php:107-127` puts the same two controls on
 * the SAME line as "Mark complete", the `⋯` and the people cluster, ruled
 * off from them by a border down the left of the group. `TaskSurface` takes
 * them as `headChrome` and `TaskDetailView` lands them at the end of that
 * row — see `TaskDetailViewProps.headChrome` for why they travel as a node
 * instead of the vanilla's absolutely-positioned corner plus a reserve. The
 * loading state still draws them on their own, because until the fetch
 * lands there is no action row to sit on.
 *
 * ⚠️ THE PRIMED COLUMN — `resources/js/app/drawer-prime.js`, PORTED. That
 * file's own four rules, in its own words, and every one of them is answered
 * below rather than re-argued here:
 *   1. *"THE AGENDA IS THE ONE WINDOW WHERE THE PANEL IS THE SECOND HALF OF
 *      EVERY GLANCE"* — so on that one screen the column is on screen from
 *      the first paint with a sentence in it, rather than appearing under
 *      the first click and shoving a clock the reader is mid-way down
 *      sideways under their eyes.
 *   2. *"AND IT STAYS."* Shutting the panel there does not take the column
 *      away, it puts the sentence back: ✕ ends the TASK, not the column.
 *      *"The clock is the same width before a task, during it and after
 *      it"* — which is why `docked` below is what the body class and the
 *      width effects key on, and why it does not change when a task opens
 *      or closes on a primed screen. Nothing reflows between the three
 *      states.
 *   3. *"IT ASKS task-place.js RATHER THAN DECIDING."* `docking()` there is
 *      `effective === 'split'` here — the reader's stored preference folded
 *      through `WIDE_QUERY`, `PHONE_QUERY` and the task's own page. Priming
 *      a screen it says no to *"would put a modal over a page nobody asked
 *      to leave, or an invisible panel behind a `min-width` query"*.
 *   4. *"The only thing that takes the column off screen is the window
 *      getting too narrow to hold it, and it comes back when the room
 *      does"* — which is free here, because `wide` is already watched live.
 *
 * ⚠️ AND THE SCREEN IS SNIFFED, NOT TOLD, WHICH IS ALSO WHAT THE VANILLA
 * DOES. `drawer-prime.js` reads `data-drawer-prime` off the document rather
 * than being called by the page that wants it; this host reads the Inertia
 * page's own props (`asksForPrime()` below) for the same reason and one
 * more: `Shell.tsx` mounts this ONCE for every screen Inertia handles, so a
 * prop threaded down from a screen would have to cross every screen that
 * does not want one. The condition is
 * `resources/views/app/my-tasks.blade.php:505-510`'s own, on the wire:
 * `view === 'calendar'` AND `calendar.mode === 'day'` — `CalendarWindow::
 * isDay()`, which is the SINGLE day and never `cal=days`.
 *
 * ⚠️ THE PANEL'S OWN CONTROLS GO WITH THE TASK — `drawer-prime.js`'s own
 * `showEmpty()`/`hideEmpty()` pair, which hides `.tasks-drawer-chrome`
 * while the column is idle: *"✕ on a preview pane puts the pane straight
 * back, so it would be a control that visibly does nothing; and 'where do
 * you want this drawn' over a sentence is a menu about an empty box."* The
 * GRIP stays — it is the one control an idle column can still answer, and
 * the vanilla draws it on a docked panel whether or not a task is in it.
 */

import { router, usePage } from '@inertiajs/react';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Notice } from '../../../ui/system/Notice';
import { releaseInert, sweepInert } from '../../chrome/overlayInert';
import { flash } from '../../seams';
import { t } from '../../t';
import { read } from '../../write';

import { closeTaskPanel, openTaskPanel, readTaskPanel, useTaskPanel } from './panel';
import {
  clampWidth,
  DEFAULT_WIDTH,
  effectivePlace,
  isPhoneNow,
  isWideNow,
  MAX_WIDTH,
  MIN_WIDTH,
  PHONE_QUERY,
  type Place,
  readStoredPlace,
  readStoredWidth,
  WIDE_QUERY,
  widthCeiling,
  WIDTH_STEP,
  writeStoredPlace,
  writeStoredWidth,
} from './place';
import TaskSurface, { type TaskSurfaceData } from './TaskSurface';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea, input:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

/** On `<body>` for as long as the panel is DOCKED — see this file's own top docblock. */
const SPLIT_BODY_CLASS = 'tasks-split-open';

/**
 * On `<body>` for the length of a grip drag — this file's OWN class, not
 * the vanilla's `is-drawer-resizing`. That one's own rule is partly scoped
 * to `#tasks-drawer.tasks-drawer--split` (never true here) and partly to
 * `.tasks-pane` (true here, but reusing half a vanilla rule and redeclaring
 * the other half is worse than declaring both halves under one name of our
 * own — see `task-panel.css`).
 */
const RESIZING_BODY_CLASS = 'piju-task-panel-resizing';

/**
 * On the box while a fetch is out over a panel that is staying on screen —
 * `task-drawer.js`'s own `SWAP_CLASS` and `DIM_CLASS`, which are ONE class
 * here. The vanilla keeps them apart because its `reload()` (a re-fetch of the
 * task the reader is already in) goes through the same swap and must not dim;
 * this port's re-fetch never unmounts anything, so the only swap that reaches
 * this class is a walk to a DIFFERENT task — the case both classes are on.
 */
const SWAPPING_CLASS = 'piju-task-panel-box--swapping';

/** The one moment the centred panel's height may animate — `task-drawer.js`'s `SETTLE_CLASS`. */
const SETTLING_CLASS = 'piju-task-panel-box--settling';

/**
 * How long the panel takes to travel from the old task's height to the new
 * one. ⚠️ MUST MATCH the transition `.piju-task-panel-box--settling` declares
 * in `task-panel.css`: this timer is what takes the inline height back off
 * afterwards, and a shorter one would cut the movement off half way.
 * `task-drawer.js`'s own `SWAP_SETTLE`, same number.
 */
const SWAP_SETTLE = 200;

const PLACE_GLYPHS: Record<Place, string> = {
  split: 'fas fa-table-columns',
  side: 'fas fa-window-restore',
  centre: 'fas fa-window-maximize',
};

/**
 * ⚠️ THESE WERE SIX HARDCODED ENGLISH LITERALS UNTIL FIX BATCH V5, and the
 * reason was real: `task-place.blade.php` names a key for every one of them
 * (`place_where`, `place_split`, `place_side`, `place_centre`, `place_page`,
 * `drawer_resize`) but all six were TOP-LEVEL keys, never duplicated into the
 * `js` group `php artisan lang:js` projects into
 * `resources/js/lang/{locale}.js` — the only thing `PijuT` (and this file's
 * own `t()`) can read (`resources/js/lang/store.js`: "@param key A key from
 * the `js` group"). `t('place_split')` would have printed the bare string
 * `place_split` on screen, because a miss returns the key. V5 added all six
 * to the `js` group in every locale, with the root group's own words.
 *
 * ⚠️ ALL SIX ARE STILL READ HERE. "Open as page" was dropped for part of an
 * afternoon on 2026-09-09 (*"the 'open as page' is not useful"*) and put back
 * the same afternoon (*"it never had to go, on desktop we need to retain all
 * possibilities"*): the menu it lives in is not drawn on a phone at all now,
 * which is what that first reading was actually about.
 *
 * ⚠️ FUNCTIONS, NOT CONSTANTS. `t()` reads `PijuT` off the document AT CALL
 * TIME, and a module-scope constant is evaluated when this chunk is imported
 * — which on a deferred import can be before `store.js` has published it.
 * Every one of these is therefore read during a render, never at import.
 */
const placeWhereLabel = (): string => t('place_where');
const placeLabel = (place: Place): string =>
  place === 'split' ? t('place_split') : place === 'side' ? t('place_side') : t('place_centre');
const placePageLabel = (): string => t('place_page');
const drawerResizeLabel = (): string => t('drawer_resize');

interface Loaded {
  taskId: number | string;
  data: TaskSurfaceData;
}

/** The five-field copy `window.TasksDrawer.currentTask()` hands out — see this file's own docblock. */
interface CurrentTaskCopy {
  id: number;
  space_id: number | null;
  title: string;
  description: string | null;
  viewer_can_edit: boolean;
}

/**
 * The two vanilla globals this host publishes and later removes — untyped
 * anywhere else in the product (unlike `web/seams.ts`'s `Seams`, which this
 * file deliberately does not read through — see the top docblock), so the
 * shape is declared once, here, where it is written.
 */
interface DrawerGlobals {
  TaskDrawer?: {
    openBoards?(taskId: number | string): void;
    open?(taskId: number | string): void;
    /**
     * `task-drawer.js:7845`'s own signature, kept whole: the argument is an
     * OBJECT because the vanilla routinely takes this function as a `.then()`
     * handler and would otherwise read a response body as "yes, quietly".
     * Nothing is read from it here — see this file's own top docblock on why
     * `quiet` has no second meaning in this port.
     */
    reload?(options?: { quiet?: boolean }): void;
    /** @returns Whether the panel was the one showing that task. `task-drawer.js:15239`. */
    dismissIf?(taskId: number | string): boolean;
  };
  TasksDrawer?: {
    open?(taskId: number | string): void;
    close?(): void;
    currentTask?(): CurrentTaskCopy | null;
  };
}

function drawerGlobals(): DrawerGlobals {
  return window as unknown as DrawerGlobals;
}

/**
 * The room the docked panel and the pane must share. Mirrors
 * `drawer-resize.js:95`'s own `room()` — the pane's PARENT, not the window,
 * so a screen with no `.tasks-pane` (the panel drawn with nothing beside
 * it) still measures something honest.
 */
function paneRoom(): number {
  if (typeof document === 'undefined') return 0;

  const pane = document.querySelector<HTMLElement>('.tasks-pane');
  const box = pane?.parentElement ?? document.documentElement;

  return box.clientWidth || document.documentElement.clientWidth || 0;
}

/**
 * The two page props `asksForPrime()` reads, and nothing else.
 *
 * ⚠️ EVERY FIELD OPTIONAL AND `unknown`-VALUED ON PURPOSE. This host is
 * mounted by `Shell.tsx` on EVERY Inertia screen — Home, `/search`, Trash,
 * the board, `/t/{task}`, the account pages — and all but one of them carry
 * neither key. Typing them as present would be a claim about pages that have
 * never heard of this panel; `asksForPrime()` below is written so an absent
 * key, a `null` and a shape nobody expected all answer the same "no".
 */
interface PrimePageProps {
  view?: unknown;
  calendar?: unknown;
}

/**
 * Whether THIS screen is the one that asks for a primed panel.
 *
 * ⚠️ `resources/views/app/my-tasks.blade.php:505-510`'s OWN CONDITION,
 * `$view === 'calendar' && $calendar->isDay()`, read off the wire instead of
 * off a Blade local. `MineCalendarWindow.mode` is the same five-value string
 * `CalendarWindow::MODE_*` holds, and `isDay()` is `mode === MODE_DAY`
 * (`app/Services/CalendarWindow.php:370`) — so this is the SINGLE day and
 * never `cal=days`, which draws its own multi-day agenda and asks for
 * nothing. The month, the week and the year are not agendas at all: a cell
 * there answers *"what is due today"* on its own.
 */
function asksForPrime(props: PrimePageProps): boolean {
  if (props.view !== 'calendar') return false;

  const calendar = props.calendar;

  if (typeof calendar !== 'object' || calendar === null) return false;

  return (calendar as { mode?: unknown }).mode === 'day';
}

/** See this file's own top docblock — checked against the code, not assumed. */
function onTaskOwnPage(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;

  return /^\/t\//.test(window.location.pathname);
}

/**
 * ⚠️ THE `/^\d+$/` GUARD IS THE VANILLA'S OWN, KEPT EXACTLY —
 * `task-drawer.js:15261`. An absent `?task=`, an empty one, `abc`, `7a` or
 * `-3` opens nothing at all and the reader gets the plain board — which is
 * what a mistyped or truncated link has always done here. It is not coerced,
 * not clamped and not reported.
 */
const ASKED_TASK = /^\d+$/;

/** Inertia's own page `url`, or `null` when this host is rendered outside an Inertia tree. */
function pageAddress(page: { url?: unknown }): string | null {
  return typeof page.url === 'string' ? page.url : null;
}

/**
 * The task `?task=` asks for on this address, or `null`.
 *
 * ⚠️ THE ID TRAVELS AS THE STRING IT ARRIVED AS, NEVER THROUGH `Number`,
 * WHICH IS ALSO WHAT THE VANILLA DOES (`open(asked)`, the raw match). Identity
 * keys are `bigint` in this schema and `Number('9007199254740993')` is a
 * DIFFERENT task; the store, `read('/items/' + id + '?prose=1')` and `data-panel-task` all
 * take a string already — `web/cursor/row.ts` has always handed
 * `window.TaskDrawer.open()` its own string cursor.
 *
 * ⚠️ IT READS THE INERTIA PAGE'S OWN `url` WHEN THERE IS ONE, AND FALLS
 * BACK TO `window.location.search`. The two are the same string on a live
 * document, but the page object is the one that CHANGES per visit — which is
 * what the effect below keys on — and the fallback is what keeps this honest
 * under a test that renders this host outside an Inertia tree, the same
 * choice `onTaskOwnPage()` above takes for the same reason.
 *
 * ⚠️ AND THE HASH IS CUT OFF FIRST. `window.location.search` never carries
 * one; Inertia's `url` is `fullUrl()` minus the host
 * (`inertia-laravel/src/Response.php:262`) and can — so `?task=7#comments`
 * would otherwise parse as the id `7#comments`, be refused by the guard
 * above, and be a link that works in Blade and silently not here.
 */
/**
 * THE BOARD AN ADDRESS NAMES — the key a panel's life is scoped to.
 *
 * ⚠️ IT IS THE PATH, AND THE QUERY IS DELIBERATELY NOT IN IT. Every one of
 * the seven tabs a board's view switch draws is a `?view=` on the SAME
 * `/spaces/{id}` path — `SpaceTabs::REACT_VIEWS` is
 * `['activity', 'files', 'notes', 'board', 'list', 'calendar', 'timeline']`,
 * and its own docblock says why they cannot be told apart by path: *"it
 * cannot tell `?view=board` from `?view=activity` on the same `/spaces/{id}`
 * path"*. So a view switch, a filter, a sort, a cursor and a saved view all
 * leave this string alone, and picking another board or leaving for another
 * screen all change it. `/mine` answers `/mine` at every one of its own view
 * switches, which is the case that must not close anything.
 *
 * ⚠️ AND NOT A PROP, THOUGH THREE LOOK LIKE ONE. `rememberSpaceId` is
 * documented as *"always the reader's personal space id"* and `space` as
 * *"the reader's own personal board"* — `MyTasksController.php:871` sends the
 * personal board and `SpaceController.php:980` sends the viewed one, so
 * neither is a board identity a stranger can read, and both are non-null on
 * `/mine`. `mast.kind`/`mast.spaceId` IS an honest board identity, and it is
 * still the wrong key here: it exists on `App/Mine` alone, so three of those
 * seven view tabs (`activity`, `files`, `notes` — their own screens) would
 * read as "a different board" and shut a panel the reader is keeping.
 */
function surfaceOf(pageUrl: string | null): string {
  if (pageUrl === null) {
    return typeof window !== 'undefined' && window.location && typeof window.location.pathname === 'string'
      ? window.location.pathname
      : '';
  }

  const cut = pageUrl.search(/[?#]/);

  return cut === -1 ? pageUrl : pageUrl.slice(0, cut);
}

function askedTaskId(pageUrl: string | null): string | null {
  // Focus uses ?task= to select its card, not to request a drawer.
  if (surfaceOf(pageUrl).replace(/\/$/, '') === '/focus') return null;

  let search = '';

  if (pageUrl === null) {
    search =
      typeof window !== 'undefined' && window.location && typeof window.location.search === 'string'
        ? window.location.search
        : '';
  } else {
    const hash = pageUrl.indexOf('#');
    const address = hash === -1 ? pageUrl : pageUrl.slice(0, hash);
    const mark = address.indexOf('?');

    search = mark === -1 ? '' : address.slice(mark);
  }

  if (search === '') return null;

  const asked = new URLSearchParams(search).get('task');

  return asked !== null && ASKED_TASK.test(asked) ? asked : null;
}

export function TaskPanelHost(): React.ReactElement | null {
  const panel = useTaskPanel();
  const { taskId } = panel;
  const isOpen = taskId !== null;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const loadedRef = useRef<Loaded | null>(null);
  const requestSeq = useRef(0);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  /** The body scroller — see `.piju-task-panel-scroll`. Reset on task change. */
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<Element | null>(null);
  const inertedRef = useRef<HTMLElement[]>([]);

  /**
   * Whether the box actually DREW a task on its last committed render.
   *
   * ⚠️ THE SWAP IS A HAND-OFF BETWEEN TWO TASKS, NOT A FIRST DRAW, AND
   * `loaded` ALONE CANNOT TELL THEM APART. `loaded` outlives a close — it is
   * never cleared, deliberately, because `window.TasksDrawer.currentTask()`
   * reads it (`task-drawer.js:927` keeps its own `current` past a close for
   * the same reason) — so a panel that showed task 7, was shut, and is now
   * opening task 9 has exactly the same `(loaded, taskId)` pair a genuine
   * 7 → 9 swap has. Without this the reader pressed a row and watched a
   * DIFFERENT task, the one they closed, fade in dimmed under a sweep line
   * for the length of a round trip.
   *
   * ⚠️ THAT WAS ALREADY TRUE BEFORE THIS COLUMN EXISTED, and only invisible
   * because a closed panel rendered nothing at all: it is a pre-existing
   * defect on every Inertia screen, fixed here rather than filed, because
   * priming makes the closed state something the reader looks at.
   */
  const wasShowingRef = useRef(false);

  useEffect(() => {
    wasShowingRef.current = isOpen;
  });

  /** A fetch is out over a panel that is staying on screen — `task-drawer.js`'s own `SWAP_CLASS`/`DIM_CLASS`, which here are one state. */
  const swapping = isOpen && wasShowingRef.current && loaded !== null && loaded.taskId !== taskId;

  /**
   * ⚠️ WHAT IS ON SCREEN — WHICH, WHILE A SWAP IS IN FLIGHT, IS THE TASK THE
   * READER HAS JUST LEFT. `task-drawer.js:1200-1224` is the whole argument,
   * and this port had dropped it: *"a panel that is already showing a task
   * does not blank at all. The old task stays on screen, dimmed and inert with
   * a sweep line along the top of the panel to say why, and the new one fades
   * in over it. Nothing collapses, the open animation does not replay, and
   * there is no spinner to flash for the forty milliseconds this normally
   * takes."*
   *
   * ⚠️ AND THE PLACEMENT IT WAS WORST IN IS THE ONE THE READER FOUND IT IN.
   * The same passage names it: *"the centred one is sized by its content …
   * so the same hide collapses it to a spinner and re-centres what is left.
   * The modal appears to shrink into the middle of the screen and grow back
   * out, ONCE PER KEYSTROKE for a reader walking a list with the arrow keys,
   * which is the act that variable was introduced for."* `side` and `split`
   * are pinned top and bottom and never showed it.
   *
   * ⚠️ THE FIRST OPEN STILL DRAWS THE LOADING NOTICE. There is nothing on
   * screen to hold still, and a box that paints nothing for the length of a
   * round trip reads as a broken button — this file's own top docblock. The
   * primed column's own first open is a first open by that measure too: the
   * sentence is not a task, so `swapping` is false above and the notice is
   * what replaces it.
   */
  const shownData = loaded !== null && (loaded.taskId === taskId || swapping) ? loaded.data : null;

  /* ── placement ──────────────────────────────────────────────────────── */

  const [storedPlace, setStoredPlace] = useState<Place>(readStoredPlace);
  const [wide, setWide] = useState<boolean>(isWideNow);
  /**
   * ⚠️ A PHONE HAS ONE PLACE AND NO MENU — the user's own call, 2026-09-09,
   * looking at the three options on a 375px screen: *"on mobile, the drawer
   * should always open fullscreen and the options to open in other ways should
   * not appear… on mobile I'd directly hide the whole menu."* Every placement
   * already draws the same full-bleed sheet at that width (see
   * `place.ts`'s own `PHONE_QUERY`), so the menu offered three options a
   * reader could not tell apart, and spent the corner of the narrowest screen
   * doing it.
   */
  const [phone, setPhone] = useState<boolean>(isPhoneNow);
  const [placeMenuOpen, setPlaceMenuOpen] = useState(false);
  const placeMenuRef = useRef<HTMLDivElement | null>(null);
  const placeTriggerRef = useRef<HTMLButtonElement | null>(null);

  const onTaskPage = onTaskOwnPage();
  let effective = effectivePlace(storedPlace, wide, phone);

  // See this file's own top docblock: the menu is not offered on the
  // task's own page, and a stored `split` there folds to an overlay the
  // same way one that does not fit the window already does.
  if (onTaskPage && effective === 'split') effective = 'side';

  const isSplit = effective === 'split';
  const isOverlay = !isSplit;

  /* ── priming: the column on screen before the first press ───────────── */

  /**
   * ⚠️ READ UNCONDITIONALLY, ON EVERY SCREEN, WHICH IS WHY IT IS A HOOK CALL
   * AND NOT A LOOKUP BEHIND A GUARD. It is also what makes the column go away
   * on the way OFF the agenda: `usePage()` re-renders this host on every
   * Inertia visit, so a `<Link>` from the day view to the month's drops the
   * prime in the same commit that swaps the screen.
   */
  const page = usePage();
  const pageAsksForPrime = asksForPrime(page.props as unknown as PrimePageProps);

  /**
   * The address the reader is at, as Inertia reports it — query string and
   * all. The `url` PROP is a different string and deliberately not this one:
   * `RendersAppScreen::appScreen()` sets it from `$request->getPathInfo()`,
   * which drops the query. See `askedTaskId()` above.
   */
  const pageUrl = pageAddress(page);

  /** Which board this address names — see `surfaceOf()`, and the layout effect below. */
  const surface = surfaceOf(pageUrl);

  /**
   * The column is on screen AT ALL — with a task in it, or with the sentence.
   *
   * ⚠️ THIS, NOT `isOpen && isSplit`, IS WHAT THE BODY CLASS AND THE WIDTH
   * KEY ON, AND THAT IS RULE 2. `drawer-prime.js`: *"the clock is the same
   * width before a task, during it and after it, and the reader never pays
   * for a second look."* On a primed screen this stays `true` across the
   * whole open → close cycle, so neither effect below re-runs and neither
   * `body.tasks-split-open` nor `--tasks-split-w` is ever taken off and put
   * back — the grid cannot reflow between the three states because nothing
   * about it changes.
   */
  const docked = isSplit && (isOpen || pageAsksForPrime);

  /** The column is on screen holding nothing but the sentence. */
  const primed = docked && !isOpen;

  // Read fresh inside the keydown effect below without re-running it (and
  // re-focusing the panel) on every placement/menu flip — see that effect's
  // own comment.
  const isOverlayRef = useRef(isOverlay);
  isOverlayRef.current = isOverlay;
  const placeMenuOpenRef = useRef(placeMenuOpen);
  placeMenuOpenRef.current = placeMenuOpen;

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mql = window.matchMedia(WIDE_QUERY);
    setWide(mql.matches);

    const onChange = (event: MediaQueryListEvent): void => setWide(event.matches);
    mql.addEventListener('change', onChange);

    return () => mql.removeEventListener('change', onChange);
  }, []);

  /** The same live watch, for the phone breakpoint — see `phone` above. */
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mql = window.matchMedia(PHONE_QUERY);
    setPhone(mql.matches);

    const onChange = (event: MediaQueryListEvent): void => setPhone(event.matches);
    mql.addEventListener('change', onChange);

    return () => mql.removeEventListener('change', onChange);
  }, []);

  /** `body.tasks-split-open` for as long as the column is on screen — task or sentence. See `docked`. */
  useEffect(() => {
    if (!docked) return;

    document.body.classList.add(SPLIT_BODY_CLASS);

    return () => document.body.classList.remove(SPLIT_BODY_CLASS);
  }, [docked]);

  /* ── swapping one task for another ─────────────────────────────────── */

  /**
   * Holds the CENTRED panel's height still while the next task is fetched,
   * then walks it to the new one — `task-drawer.js`'s own `beginSwap()`/
   * `endSwap()`, ported step for step because every one of the three steps
   * `endSwap`'s docblock names is load-bearing: *"Clearing the inline height
   * alone would jump the modal to the new task's size in one frame, which is
   * the flinch this is here to remove; a transition needs a start value the
   * browser has actually laid out, so the old height goes back on and is read
   * before the new one is set."*
   *
   * ⚠️ CENTRE ONLY, and the vanilla's own `centredPanel()` says why: *"It is
   * the one place height is the content's. Side, split and the task page are
   * all pinned top and bottom, so nothing there can collapse and nothing needs
   * pinning."* `.piju-task-panel-box--centre` is `height: auto` for exactly
   * that reason; the other two are `height: 100%`.
   *
   * ⚠️ A LAYOUT EFFECT, NOT A PASSIVE ONE. The pin has to be written before
   * the browser paints the frame in which the new task's content lands, or the
   * collapse this exists to prevent happens in that frame anyway.
   *
   * ⚠️ THE INLINE HEIGHT ALWAYS COMES BACK OFF — on the timer, and on the way
   * out of this effect. `endSwap`'s own second warning: left on, *"the panel
   * would be frozen at whatever the task was when it landed — a comment
   * written into it afterwards would grow the scroller and never the box."*
   */
  const settleTimer = useRef<number | null>(null);

  useLayoutEffect(() => {
    const box = overlayRef.current;

    if (box === null || effective !== 'centre') return;

    if (swapping) {
      // An earlier swap still settling hands its pin over rather than
      // fighting this one for the same inline style — `releaseHeight()`.
      if (settleTimer.current !== null) {
        window.clearTimeout(settleTimer.current);
        settleTimer.current = null;
      }

      box.classList.remove(SETTLING_CLASS);
      box.style.height = `${box.getBoundingClientRect().height}px`;

      return;
    }

    const from = box.style.height;

    if (from === '') return;

    box.style.height = '';

    const to = box.getBoundingClientRect().height;

    if (Math.abs(to - parseFloat(from)) < 1) return;

    box.style.height = from;
    // Read, so the browser lays the old height out before the new one is set.
    // Without it both assignments are one style recalculation and there is
    // nothing to transition from — `endSwap()`'s own comment.
    void box.offsetHeight;
    box.classList.add(SETTLING_CLASS);
    box.style.height = `${to}px`;

    settleTimer.current = window.setTimeout(() => {
      settleTimer.current = null;
      box.classList.remove(SETTLING_CLASS);
      box.style.height = '';
    }, SWAP_SETTLE);
  }, [swapping, effective, shownData]);

  /**
   * ⚠️ A DIFFERENT TASK STARTS AT ITS OWN TOP — and this became this file's
   * job the moment the swap above stopped blanking the panel. The body
   * scroller (`.piju-task-panel-scroll`) is no longer emptied between two
   * tasks, so a reader who arrowed to the next task from halfway down the
   * last one landed halfway down the new one, at whatever section happened
   * to sit at that offset.
   *
   * ⚠️ KEYED ON THE TASK ON SCREEN, NOT ON EVERY ANSWER. `task-drawer.js:7578`
   * restores the scroll it took only when the fetch was `silent` — a quiet
   * re-ask of the task the reader is already in, usually reporting on a write
   * they just made — and its own comment is why: *"every write anywhere in the
   * panel put the reader back at the title — thirty comments or twenty
   * sub-tasks above where they were working."* A re-ask keeps the same id here
   * and so never re-runs this.
   */
  const shownTaskId = shownData === null ? null : shownData.task.id;

  useLayoutEffect(() => {
    if (shownTaskId === null) return;

    const scroller = scrollRef.current;

    if (scroller !== null) scroller.scrollTop = 0;
  }, [shownTaskId]);

  /** A panel shut mid-settle leaves no timer behind to write a height onto a box nobody is looking at. */
  useEffect(() => {
    return () => {
      if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    };
  }, []);

  function pickPlace(next: Place): void {
    writeStoredPlace(next);
    setStoredPlace(next);
    setPlaceMenuOpen(false);
  }

  /**
   * ⚠️ AN ACT, NOT A PREFERENCE — `task-place.js`'s own first ⚠️, and the
   * reason this one row writes no placement: it takes the reader to the task's
   * own page and leaves the panel behind.
   */
  function openAsPage(): void {
    setPlaceMenuOpen(false);

    if (taskId === null) return;

    const id = taskId;

    closeTaskPanel();
    router.visit(`/t/${id}`);
  }

  useEffect(() => {
    if (!placeMenuOpen) return;

    function onDocClick(event: MouseEvent): void {
      const target = event.target as Node;

      if (placeMenuRef.current?.contains(target) || placeTriggerRef.current?.contains(target)) return;

      setPlaceMenuOpen(false);
    }

    document.addEventListener('click', onDocClick);

    return () => document.removeEventListener('click', onDocClick);
  }, [placeMenuOpen]);

  /* ── the grip: width state and its arithmetic ──────────────────────── */

  const wantedWidthRef = useRef<number>(readStoredWidth());
  const [width, setWidth] = useState<number>(() => clampWidth(wantedWidthRef.current, widthCeiling(paneRoom())));
  const dragInfoRef = useRef<{ from: number; startWidth: number; ceiling: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const rememberTimerRef = useRef<number | null>(null);

  const applyWidth = useCallback((next: number, limit?: number): number => {
    const top = typeof limit === 'number' ? limit : widthCeiling(paneRoom());
    const applied = clampWidth(next, top);

    setWidth(applied);
    document.body.style.setProperty('--tasks-split-w', `${applied}px`);

    return applied;
  }, []);

  /** Draw the width this window can afford the moment the panel docks. */
  useEffect(() => {
    if (!docked) return;

    applyWidth(wantedWidthRef.current);
  }, [docked, applyWidth]);

  /** Re-clamp from `wanted`, never from the width on screen — see `place.ts`'s own `widthCeiling()`. */
  useEffect(() => {
    if (!docked) return;

    function onResize(): void {
      applyWidth(wantedWidthRef.current);
    }

    window.addEventListener('resize', onResize);

    return () => window.removeEventListener('resize', onResize);
  }, [docked, applyWidth]);

  function scheduleRememberWidth(next: number): void {
    if (rememberTimerRef.current !== null) window.clearTimeout(rememberTimerRef.current);

    rememberTimerRef.current = window.setTimeout(() => {
      rememberTimerRef.current = null;
      writeStoredWidth(next);
    }, 250);
  }

  useEffect(() => {
    return () => {
      if (rememberTimerRef.current !== null) window.clearTimeout(rememberTimerRef.current);
    };
  }, []);

  function onGripPointerDown(event: React.PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return;

    dragInfoRef.current = { from: event.clientX, startWidth: width, ceiling: widthCeiling(paneRoom()) };

    if (typeof event.currentTarget.setPointerCapture === 'function') {
      event.currentTarget.setPointerCapture(event.pointerId);
    }

    setDragging(true);
  }

  /**
   * ⚠️ WINDOW-LEVEL LISTENERS FOR THE MOVE AND THE RELEASE, THE SAME SHAPE
   * `chrome/Rail.tsx`'s OWN DRAG ALREADY USES, NOT THE VANILLA'S ELEMENT-
   * BOUND ONE. `drawer-resize.js` listens on the grip itself and leans on
   * `setPointerCapture` to route events back to it; this file listens on
   * `window` instead, matching the pattern already proven elsewhere in this
   * React tree (and the one its own tests can drive without a real
   * `PointerEvent` constructor). Stored on release, not on every move — a
   * drag is dozens of writes a second, and `drawer-resize.js:300`'s own
   * comment is why that stays true here too.
   */
  useEffect(() => {
    if (!dragging) return;

    document.body.classList.add(RESIZING_BODY_CLASS);

    function onMove(event: PointerEvent): void {
      const drag = dragInfoRef.current;

      if (!drag) return;

      applyWidth(drag.startWidth - (event.clientX - drag.from), drag.ceiling);
    }

    function settle(): void {
      dragInfoRef.current = null;
      setDragging(false);
      setWidth((current) => {
        wantedWidthRef.current = current;
        writeStoredWidth(current);

        return current;
      });
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', settle);
    window.addEventListener('pointercancel', settle);

    return () => {
      document.body.classList.remove(RESIZING_BODY_CLASS);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', settle);
      window.removeEventListener('pointercancel', settle);
    };
  }, [dragging, applyWidth]);

  function onGripDoubleClick(): void {
    wantedWidthRef.current = DEFAULT_WIDTH;
    applyWidth(DEFAULT_WIDTH);
    writeStoredWidth(DEFAULT_WIDTH);
  }

  /** The window-splitter pattern — arrows nudge the seam, Home/End go to the limits, Enter resets. Mirrors `drawer-resize.js:358`. */
  function onGripKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    let next: number | null = null;

    if (event.key === 'ArrowLeft') next = width + WIDTH_STEP;
    else if (event.key === 'ArrowRight') next = width - WIDTH_STEP;
    else if (event.key === 'Home') next = MAX_WIDTH;
    else if (event.key === 'End') next = MIN_WIDTH;
    else if (event.key === 'Enter') next = DEFAULT_WIDTH;

    if (next === null) return;

    event.preventDefault();

    const applied = applyWidth(next);

    wantedWidthRef.current = applied;
    scheduleRememberWidth(applied);
  }

  const gripCeiling = widthCeiling(paneRoom());

  /* ── the fetch ──────────────────────────────────────────────────────── */

  useEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);

  /**
   * Fetch (or re-fetch) the task this host is showing, and — on a landed
   * answer — dispatch the same live-sync event `task-drawer.js`'s own
   * `reflectInList()` sent "on every render, including the first"
   * (`task-drawer.js:5608`'s own comment; that file was deleted in round 5,
   * 2026-09-18, so this is the only dispatcher left): opening a task nobody has
   * changed writes back what is already there, which is cheap and removes
   * an entire class of "which caller remembered to sync" bug. Without it,
   * `web/app/home/useLive.ts` and `Search.tsx:231` never repaint the row
   * behind the panel — the reader ticks a task in the panel and the list
   * behind still shows it open. The PAGE frame keeps the vanilla's own
   * silence here (`syncsWithView()` is `false` there, by design — a
   * different component, untouched by this file); the panel is always
   * drawn OVER a view with something to keep in step, so it never suppresses
   * this.
   */
  const load = useCallback((id: number | string): void => {
    const requestId = ++requestSeq.current;

    // `?prose=1`: the answer carries Markdown and `task.prose`, not finished HTML.
    void read(`/items/${id}?prose=1`).then((answer) => {
      // A later open/refresh already answered, or this one arrived after
      // the panel moved on to a different task — thrown away rather than
      // clobbering fresher state.
      if (requestId !== requestSeq.current) return;

      if (answer.kind !== 'ok') {
        // ⚠️ A REFRESH THAT FAILED IS NOT A TASK THAT IS GONE. Closing over one
        // dropped request threw away the comment being typed; the task on
        // screen stays until the server says it is gone or no longer theirs.
        const gone = answer.kind === 'refused' && (answer.status === 403 || answer.status === 404);

        if (!gone && String(loadedRef.current?.taskId) === String(id)) {
          flash(t('live_refresh_failed'), 'danger');

          return;
        }

        closeTaskPanel();
        flash(answer.kind === 'refused' ? answer.error ?? t('save_failed') : t('save_failed'), 'danger');

        return;
      }

      // `GET /items/{id}` answers exactly `TaskSurfaceData`'s shape —
      // `TaskController::detailPayload()`, the same array the PAGE frame's
      // own Inertia props spread. Neither path validates it at runtime; a
      // plain cast is what `Task.tsx`'s own props already trust implicitly.
      const data = answer.body as unknown as TaskSurfaceData;

      setLoaded({ taskId: id, data });

      document.dispatchEvent(
        new CustomEvent('tasks:task-updated', {
          detail: {
            id: data.task.id,
            done: !!data.task.completed_at,
            dueDate: data.task.due_date || '',
          },
        })
      );
    });
  }, []);

  useEffect(() => {
    if (taskId === null) return;

    load(taskId);

    // ⚠️ FIX BATCH F-A, DEFECT 6 — BUMPED ON CLOSE TOO, NOT ONLY ON THE NEXT
    // `load()`. `requestSeq` guarded only against a NEWER request winning
    // over an older one still in flight; it never guarded against the panel
    // having CLOSED while one was in flight, because `closeTaskPanel()` never
    // calls `load()` at all. This cleanup runs whenever `panel` moves on —
    // closed, or swapped to a different task — and bumping it here makes any
    // answer still in flight from the request just superseded read as stale
    // when it lands, so it is dropped by the `requestId !== requestSeq.current`
    // check in `load()`'s own `.then()` before it can `setLoaded`, dispatch
    // `tasks:task-updated` for a panel nobody is looking at (`Search.tsx:229`
    // was re-asking for results nobody asked to refresh), or `flash()` a
    // refusal for an act the reader already walked away from.
    return () => {
      requestSeq.current += 1;
    };
    // ⚠️ `panel`, NOT `taskId` — see this file's own top docblock on why a
    // repeat open of the same id must still re-run this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, load]);

  /**
   * Captures the opener's focus the moment the panel opens — universal,
   * unlike the scroll lock beside it, and deliberately its OWN effect rather
   * than folded into either neighbour:
   *
   * ⚠️ DECLARED BEFORE THE ESC/TAB EFFECT BELOW SO THE CAPTURE HAPPENS
   * FIRST. That effect's own mount-time line
   * (`overlay?.querySelector(FOCUSABLE)?.focus()`) moves focus INTO the
   * panel the instant it runs; React runs passive effects in declaration
   * order, so if this capture ran any later it would read back the
   * panel's own first field as "the opener" instead of whatever was
   * actually focused on the page before the panel opened.
   *
   * ⚠️ NO CLEANUP HERE — the restore half is its own effect, declared AFTER
   * the inert-marking effect further down, for the opposite reason: see
   * that effect's own docblock.
   */
  useEffect(() => {
    if (!isOpen) return;

    openerRef.current = document.activeElement;
  }, [isOpen]);

  /** Body scroll lock for the life of the open panel — OVERLAY ONLY. See this file's own top docblock. */
  useEffect(() => {
    if (!isOpen || !isOverlay) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, isOverlay]);

  /**
   * ESC, Tab-cycling, and the initial focus into the box — re-run when
   * `shownData` flips true too, so focus moves off the loading notice and
   * onto the real surface the moment it lands, rather than staying wherever
   * it happened to be when the loading box briefly had nothing to focus.
   *
   * ⚠️ ESCAPE IS UNIVERSAL; TAB-CYCLING IS NOT. Escape closes the MENU
   * first if it is open (read through `placeMenuOpenRef`, not the state
   * directly — see this function's own comment below), then the panel,
   * whichever place is in force: the vanilla drawer answers Escape the same
   * way for a docked panel (`task-place.js:547-553`, its own listener for
   * exactly this). The Tab wrap-around is the actual TRAP half of "focus
   * trap", and that IS overlay-only — read through `isOverlayRef` for the
   * same reason.
   *
   * ⚠️ REFS, NOT DEPS, FOR `isOverlay`/`placeMenuOpen`. Adding either to
   * this effect's own dependency array would re-run it — and its
   * `overlay?.querySelector(FOCUSABLE)?.focus()` line — on every placement
   * flip and every menu open/close, yanking focus away from wherever the
   * reader actually is mid-session for no reason connected to either event.
   */
  useEffect(() => {
    if (!isOpen) return;

    const overlay = overlayRef.current;

    overlay?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        if (placeMenuOpenRef.current) {
          setPlaceMenuOpen(false);
          event.stopPropagation();

          return;
        }

        closeTaskPanel();

        return;
      }

      if (!isOverlayRef.current) return;
      if (event.key !== 'Tab' || overlay === null) return;

      const focusable = Array.from(overlay.querySelectorAll<HTMLElement>(FOCUSABLE));

      if (focusable.length === 0) return;

      const first = focusable[0] as HTMLElement;
      const last = focusable[focusable.length - 1] as HTMLElement;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, shownData !== null]);

  /**
   * Marks every sibling of the portal root `inert` while open — OVERLAY
   * ONLY, see this file's own top docblock. Runs after the portal has
   * committed (a passive effect; the root is already in the DOM by then),
   * so the one element to spare is read fresh each time rather than carried
   * in from an earlier render.
   *
   * ⚠️ THE EXEMPTION LIST LIVES IN `overlayInert.ts` NOW, NOT HERE. This
   * docblock used to argue, at length, for keying the sweep on an attribute
   * rather than a list of hard-coded ids — FIX BATCH F-A, DEFECT 1: a
   * `uk-modal` dialog raised from a control on THIS panel (a sub-task row's
   * ⋯ menu asking to delete a comment, `TaskSurface.tsx`'s own
   * `confirmThen()`) was itself a direct child of `<body>`, so this sweep
   * inerted it along with everything else — its Delete and Cancel went
   * unfocusable and unclickable, and Escape closed the PANEL instead of the
   * dialog sitting on top of it. `[uk-modal]` fixed it, keyed on the
   * attribute rather than the six Blade modal ids so a seventh dialog pushed
   * onto the same UIkit stack would inherit the exemption instead of
   * reintroducing the bug; Phase 8 added `[data-piju-confirm]` the same way
   * once `confirmThen()` started raising `ConfirmDialogHost.tsx`'s own
   * portalled node instead of `#tasks-confirm-modal`.
   *
   * That argument won — but it was copied by hand into eight sweeps across
   * seven files, `FolderShareDialogHost.tsx` and the three `plan/` hosts
   * included, which is exactly the shape of guard that drifts: the day a
   * ninth dialog needs the same exemption, a copy-paste into eight places
   * can miss one. `resources/js/web/chrome/overlayInert.ts`'s
   * `isOverlayExempt()` is where the list lives now — this effect calls its
   * `sweepInert()`/`releaseInert()` pair, which return-and-take exactly the
   * elements this file's own contract already required. See that file's own
   * docblock for the exemption list, including `OVERLAY_ATTR`, written in
   * for the dialog hosts about to be added that wear neither `[uk-modal]`
   * nor `[data-piju-confirm]`.
   */
  useEffect(() => {
    if (!isOpen || !isOverlay) return;

    inertedRef.current = sweepInert(backdropRef.current);

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];
    };
  }, [isOpen, isOverlay]);

  /**
   * Restores focus to the opener the moment the panel shuts — the other
   * half of the capture effect declared above, kept separate and placed
   * here, AFTER the inert-marking effect, for the opposite timing reason:
   * FIX BATCH F-A, DEFECT 5's own fix, preserved. React runs effect
   * cleanups in declaration order, so on close the inert-marking effect's
   * cleanup (which lifts `inert`) has already run by the time THIS cleanup
   * calls `.focus()`. In `split` nothing was ever marked `inert`, so this is
   * never a no-op there either. Switching PLACEMENT mid-session (not
   * closing) never re-runs this effect — its own deps are `[isOpen]` alone
   * — so it never yanks focus back to the opener the way an actual close
   * does.
   */
  useEffect(() => {
    if (!isOpen) return;

    return () => {
      if (openerRef.current instanceof HTMLElement) {
        openerRef.current.focus();
      }
    };
  }, [isOpen]);

  /**
   * The drawer's own public API, published for the life of this component
   * (which is the life of the document, on an Inertia host — `Shell.tsx`
   * mounts this unconditionally) and removed on unmount — see this file's
   * own top docblock for why this is the one place a React seam is WRITTEN
   * rather than read.
   */
  useEffect(() => {
    const globals = drawerGlobals();

    globals.TaskDrawer = globals.TaskDrawer || {};
    globals.TaskDrawer.open = (id) => openTaskPanel(id);
    globals.TaskDrawer.openBoards = (id) => openTaskPanel(id, true);
    globals.TaskDrawer.dismissIf = (id): boolean => {
      const showing = readTaskPanel().taskId;

      if (showing === null || String(showing) !== String(id)) return false;

      closeTaskPanel();

      return true;
    };
    globals.TaskDrawer.reload = (options): void => {
      void options;

      const showing = readTaskPanel().taskId;

      if (showing === null) return;

      load(showing);
    };

    globals.TasksDrawer = globals.TasksDrawer || {};
    globals.TasksDrawer.open = (id) => openTaskPanel(id);
    globals.TasksDrawer.close = () => closeTaskPanel();
    globals.TasksDrawer.currentTask = (): CurrentTaskCopy | null => {
      const current = loadedRef.current;

      if (current === null) return null;

      const task = current.data.task;

      return {
        id: task.id,
        space_id: task.space !== null ? task.space.id : null,
        title: task.title,
        description: task.description,
        viewer_can_edit: task.viewer_can_edit,
      };
    };

    return () => {
      // ⚠️ ONLY WHAT THIS EFFECT ITSELF SET — never the whole object, on the
      // off chance something else ever shares it. Nothing does today; the
      // discipline is what keeps that true rather than lucky.
      if (globals.TaskDrawer) {
        delete globals.TaskDrawer.open;
        delete globals.TaskDrawer.openBoards;
        delete globals.TaskDrawer.dismissIf;
        delete globals.TaskDrawer.reload;
      }

      if (globals.TasksDrawer) {
        delete globals.TasksDrawer.open;
        delete globals.TasksDrawer.close;
        delete globals.TasksDrawer.currentTask;
      }
    };
  }, []);

  /**
   * The task THIS host opened from the address bar, for as long as the reader
   * has neither closed it nor moved the panel on to another one. `null`
   * whenever what is on screen is not something `?task=` put there.
   */
  const deepLinkRef = useRef<string | null>(null);

  /**
   * A PANEL DOES NOT OUTLIVE THE BOARD IT WAS OPENED OVER — the user's own
   * call, 2026-09-15, settling the finding this file handed back when the
   * `?task=` reader below went in: *close on leaving the board, keep across
   * view switches*.
   *
   *   - leaving the screen entirely (Home, Search, the rail's own Notes or
   *     Files, a task's page) — CLOSED;
   *   - picking a different board, and `/mine` → a board — CLOSED;
   *   - switching VIEW inside one board, and `/mine`'s own view switches —
   *     LEFT OPEN. Blade threw the drawer away here too, because a view
   *     switch was a document load; the user does not want that half back.
   *
   * ⚠️ IT IS HERE AND NOT IN `Mine.tsx`, AND THAT IS MEASURED RATHER THAN
   * PREFERRED. The obvious home is the screen's own
   * `useLayoutEffect(() => () => closeDrawer(), [])` — `Home.tsx:338` and
   * `Search.tsx:255` both carry one. It cannot work for a board: a view tab
   * is a plain `<Link>` with no `preserveState` (`ViewSwitch.tsx`, whose own
   * docblock records this MEASURED on the running page on 2026-09-12 —
   * *"a DEFAULT Inertia visit to the same `App/Mine` component RESETS this
   * file's own open state"*), and `@inertiajs/react`'s `App` keys the page
   * component `preserveState ? current.key : Date.now()`. So the screen
   * REMOUNTS on a view switch, and an unmount-scoped close inside it cannot
   * tell a view switch from a board switch — from in there, both are "I am
   * going away". Keying that cleanup on a board id would not help either: a
   * cleanup runs on unmount whatever its dependencies say. Only a component
   * that OUTLIVES the visit can see the difference, and `Shell.tsx` keeps
   * exactly one of those mounted across every Inertia visit: this host.
   *
   * ⚠️ A LAYOUT EFFECT, LIKE THE TWO SCREENS IT MIRRORS, AND FOR THEIR
   * REASON. `seams.ts`'s `closeDrawer` states it: *"A leaving page's passive
   * cleanup runs AFTER the arriving page's layout effects, so a passive
   * cleanup would leave the panel on screen for a frame over the next page.
   * This repository has already paid for that once, with `document.title`."*
   *
   * ⚠️ AND THE PAIRING WITH THE `?task=` READER BELOW IS THE WHOLE POINT OF
   * THE SPLIT. Every layout effect in a commit runs before any passive one,
   * so on a visit from `/spaces/1` (a panel the reader opened by pressing a
   * row) to `/spaces/2?task=9` this cleanup shuts the old panel in the layout
   * phase and the passive reader opens task 9 after it — never the other way
   * round, which would open 9 and then have the board being left shut it half
   * a tick later. The two could have been folded into one passive effect with
   * the close written above the open, which would order correctly by
   * sequence; they are kept apart because a passive close is the frame of
   * flash the paragraph above rules out.
   *
   * ⚠️ IT CLEARS `deepLinkRef` AND NEVER CONSULTS IT. Consulting it would be
   * the bug the split already prevents — this fires BEFORE the reader below
   * has seen the new address, so an id it holds is always the OLD board's,
   * never the one about to be opened. Clearing it is what stops that stale
   * claim from reaching the passive pass and shutting a panel `?task=` had
   * just put up. (Benign today — the passive pass overwrites the ref before
   * reading it on the `?task=` arm, and its `showing !== null` guard covers
   * the other — but a stale claim that is only harmless by luck is the shape
   * this file keeps being bitten by.)
   */
  useLayoutEffect(
    () => () => {
      deepLinkRef.current = null;
      closeTaskPanel();
    },
    [surface]
  );

  /**
   * `?task={id}` ON THE ADDRESS — the in-app deep link, restored.
   *
   * ⚠️ IT IS `task-drawer.js:15259`'s OWN BLOCK, PORTED, AND IT IS A PARITY
   * FIX RATHER THAN A FEATURE. That reader sits ~14,000 lines BELOW the same
   * file's `if (!drawer) return` (`:868`), and `inertia.blade.php` ships no
   * `#tasks-drawer` (its own comment at `:171`) — so the moment the board
   * became an Inertia screen, `GET /spaces/{space}?task={id}` began rendering
   * the board with the parameter silently ignored, while
   * `TaskController::open()`'s own docblock went on promising the opposite in
   * as many words. It is mounted HERE and not on a screen because `Shell.tsx`
   * mounts this host on every Inertia route: one reader serves the board and
   * `/mine` alike, and `/mine` had the very same gap behind
   * `config('tasks.react_mine')`.
   *
   * ⚠️ THE ADDRESS IS LEFT EXACTLY AS IT ARRIVED. The vanilla never touches
   * it — `popstate`, `pushState` and `history.` appear nowhere in its 32,818
   * lines, which that file counts itself (`task-drawer.js:908`) — so the
   * parameter stays in the bar, a copy of the URL still carries the task, and
   * a real document reload opens the panel again exactly as it did before the
   * flip. Stripping it with a `replaceState` would have been the
   * tidier-LOOKING choice and a different behaviour.
   *
   * ⚠️ AND CLOSING THE PANEL DOES NOT SPRING IT BACK OPEN, even though the
   * parameter is still on the address. This effect is keyed on the ADDRESS
   * and not on the panel: a close changes no URL, so it never re-runs. The
   * same line settles the partial reload — the board's own fetch-more is
   * `useMineFetchMore.ts:656` / `ListHost.tsx:650` / `BoardHost.tsx:760`,
   * every one of them a `router.visit(window.location.href, { only,
   * preserveUrl: true, … })` — and a re-render carrying the same `url`
   * string is `Object.is`-equal, so a fetch-more under an open panel
   * neither re-opens it nor re-fetches it. That is the vanilla's answer too:
   * a `TasksViewRefresh` swap re-paints the view the drawer is drawn OVER and
   * leaves the drawer alone, because the panel is outside every root it
   * swaps.
   *
   * ⚠️ NO `DOMContentLoaded` TICK, AND THE HAZARD ONE GUARDS CANNOT ARISE
   * HERE — checked rather than assumed. The vanilla waits because its
   * `open()` asked `window.TasksDrawerPlace` where the panel should be drawn
   * and `task-place.js` was loaded AFTER `task-drawer.js` on every screen that
   * had a drawer (both files are deleted — the drawer in round 5, the placer
   * in round 6, 2026-09-18): opened in the same tick the lookup found nothing and fell
   * back to UIkit, so a `?task=` link landed on an overlay while every click
   * on the same page opened the docked panel. This host asks no global
   * anything — placement is `place.ts`'s `readStoredPlace()` /
   * `effectivePlace()`, a static import read during this component's own
   * render, and `TasksDrawerPlace` appears nowhere under `resources/js/web/`
   * or `resources/js/ui/` at all. There is nothing later-loading to wait for,
   * so there is no tick to defer.
   *
   * ⚠️ A VISIT TO AN ADDRESS WITHOUT `?task=` SHUTS WHAT THIS READER OPENED,
   * AND ONLY THAT. Before the flip every navigation was a document load,
   * which destroyed the drawer along with the page; this host outlives a
   * visit, so without this the detail of a task from the board the reader has
   * LEFT would go on floating, fully interactive, over the board they are on.
   * It shuts the panel only while the panel is still showing the id this
   * effect itself put there (`deepLinkRef`): a panel the reader opened by
   * pressing a row, or swapped on to another task from inside, is THEIRS and
   * is left alone — closing that one on navigation is a separate question
   * about every screen, which `Home.tsx` and `Search.tsx` already answer for
   * themselves with `useLayoutEffect(() => () => closeDrawer(), [])` and
   * which `Mine.tsx` does not answer at all (handed back, not widened here).
   *
   * ⚠️ PASSIVE, NOT A LAYOUT EFFECT, SO THE OPEN SURVIVES THE LEAVING
   * SCREEN'S CLEANUP. `closeDrawer()` is called from a layout effect's
   * cleanup on purpose (`seams.ts`'s own docblock: a leaving page's PASSIVE
   * cleanup runs after the arriving page's layout effects), and every layout
   * effect in a commit runs before any passive one — so a visit FROM a screen
   * that shuts the panel TO an address carrying `?task=` opens it, rather
   * than opening it and having the page it left shut it half a tick later.
   */
  useEffect(() => {
    const asked = askedTaskId(pageUrl);

    if (asked !== null) {
      deepLinkRef.current = asked;
      openTaskPanel(asked);

      return;
    }

    const opened = deepLinkRef.current;

    deepLinkRef.current = null;

    if (opened === null) return;

    // ⚠️ THE STORE, READ FRESH, RATHER THAN THE `taskId` THIS RENDER CLOSED
    // OVER. Naming `taskId` in this effect's dependencies would re-run the
    // whole of it on every open and close — including the `openTaskPanel`
    // above, on an address that still carries `?task=`, which is exactly the
    // spring-back the paragraph above rules out.
    const showing = readTaskPanel().taskId;

    if (showing !== null && String(showing) === opened) closeTaskPanel();
  }, [pageUrl]);

  // ⚠️ `primed` IS THE WHOLE OF THE SECOND CLAUSE. Everywhere else in the
  // product a shut panel is nothing on screen, and that has not changed —
  // `primed` is false on every screen but the single-day agenda, and false
  // there too for a reader whose panel would not be DOCKED.
  if (taskId === null && !primed) return null;

  const refresh = (only: string[]): void => {
    // Inertia's own partial-reload key list — meaningless to a plain
    // `fetch`. This is not a forgotten parameter: there is no partial fetch
    // to ask `read()` for, so the honest re-ask is the whole task, again.
    void only;

    // Handed only to `TaskSurface`, which is only drawn when a task is
    // open — but `taskId` is nullable past the early return now that an
    // empty column can reach it, and a re-ask for nothing is not a fetch.
    // ⚠️ AND NOT FOR A TASK THE PANEL NO LONGER SHOWS (collab P8 review S2): a
    // surface's late fork answer calls the `refresh` of its last render, and
    // loading that task would blank the one on screen. The store, read fresh.
    if (taskId === null || String(readTaskPanel().taskId) !== String(taskId)) return;

    load(taskId);
  };

  const onOpenTask = (id: number): void => {
    openTaskPanel(id);
  };

  const onLeave = (): void => {
    closeTaskPanel();

    // ⚠️ FIX BATCH F-A, DEFECT 2 — A REAL RELOAD, NOT JUST A CLOSE.
    // `TaskSurface.tsx`'s `finishDelete()` calls `rememberTaskUndo(task.id)`
    // immediately before `onLeave()`; `web/taskUndo.ts`'s own `remember()`
    // writes to `sessionStorage` "for the next document load" and `take()`
    // only ever reads it on one — so a bare `closeTaskPanel()` (no reload)
    // left the Undo toast undrawn AND the deleted row still painted on Home's
    // Today card and every list behind this panel. `task-drawer.js`'s own
    // delete handler (`:13443-13456`) does exactly this: `closePanel()` then
    // `window.location.reload()`, and skips the reload ONLY when `isPage` —
    // because there `closePanel()` is already a navigation, to the task's own
    // board. This file is never that frame (`frame` below is hard-coded to
    // `'panel'`), so the reload here is unconditional, matching the vanilla's
    // one remaining branch rather than inventing a third behaviour.
    window.location.reload();
  };

  const rootClassName = isSplit
    ? 'piju-task-panel-split'
    : `piju-task-panel-backdrop${effective === 'centre' ? ' piju-task-panel-backdrop--centre' : ''}`;

  const boxClassName = `piju-task-panel-box${isSplit ? ' piju-task-panel-box--split' : ''}${
    effective === 'centre' ? ' piju-task-panel-box--centre' : ''
  }${swapping ? ` ${SWAPPING_CLASS}` : ''}`;

  /**
   * ⚠️ THIS GROUP IS PAINTED OVER THE PANEL'S TOP-RIGHT CORNER AND SHARES THE
   * ACTION ROW'S LINE — beside Mark complete, the `⋯`, the faces, the `+` and
   * the eye, ruled off from them by a border. It is
   * `task-drawer.blade.php:107-127`'s own `.tasks-drawer-chrome`, whose
   * comment states both halves of the reason: *"Where this panel is drawn and
   * shutting it do nothing to the task — they are the window, not the work"*,
   * and *"they used to sit in the same corner as 'Mark complete' and the
   * actions menu with nothing to say so, five small buttons across one strip
   * reading as five acts of equal weight. The rule down the left of this group
   * is the whole distinction, and it costs a border."* One line, two groups,
   * one rule between them.
   *
   * ⚠️ AND IT STAYS A CHILD OF THE BOX RATHER THAN BEING HANDED INTO THE
   * SURFACE, WHICH WAS TRIED FIRST AND IS WHY THE RESERVE EXISTS. A node laid
   * out INSIDE `TaskDetailView`'s action row cannot overlap anything, but it
   * inherits that row's stacking context (`zIndex: 0`, lifted only for the
   * row's OWN popovers), so the place menu — which hangs 130px below the
   * button — painted under the property grid; and on a 375px phone the row
   * wrapped, dropping the pair onto a second line where the menu's `right: 0`
   * anchor put it 140px off the left edge of the screen. Positioned over the
   * corner here it is a sibling of the whole surface, above everything in it,
   * anchored to the panel's own right edge at every width — the vanilla's own
   * arrangement, reserve and all (`app-drawer.css:366-382`).
   *
   * ⚠️ AND IT IS DRAWN WHILE THE FETCH IS STILL IN FLIGHT TOO, over the
   * loading notice: a panel with no way out for the length of a round trip is
   * the bug the close button was added for.
   */
  const chrome = (
    <div className="piju-task-panel-header">
      {!onTaskPage && !phone && (
        <div className="piju-task-panel-place">
          <button
            type="button"
            className="piju-task-panel-place-btn"
            aria-haspopup="true"
            aria-expanded={placeMenuOpen}
            aria-label={placeWhereLabel()}
            // ⚠️ THE PRODUCT'S TOOLTIP (`data-tip`), NOT THE BROWSER'S — `task-place.blade.php:
            // 58`'s own `uk-tooltip="title: {{ __('app.place_where') }}"`, and
            // that file's own reason for having both: the styled instant
            // bubble and the browser's delayed native one together *"reads as
            // one of them being broken"*. The native `title` is DROPPED with
            // it, exactly as that button has none in Blade; `aria-label` is
            // what answers a screen reader.
            data-tip={placeWhereLabel()}
            ref={placeTriggerRef}
            onClick={() => setPlaceMenuOpen((open) => !open)}
          >
            <i className={PLACE_GLYPHS[storedPlace]} aria-hidden="true" />
          </button>

          {placeMenuOpen && (
            <div className="piju-task-panel-place-pop" role="menu" ref={placeMenuRef}>
              {(['split', 'side', 'centre'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  className="piju-task-panel-place-item"
                  role="menuitemradio"
                  aria-checked={storedPlace === option}
                  onClick={() => pickPlace(option)}
                >
                  <i className={PLACE_GLYPHS[option]} aria-hidden="true" />
                  <span>{placeLabel(option)}</span>
                  {storedPlace === option && (
                    <i className="fas fa-check piju-task-panel-place-tick" aria-hidden="true" />
                  )}
                </button>
              ))}

              <button
                type="button"
                className="piju-task-panel-place-item piju-task-panel-place-item--go"
                role="menuitem"
                onClick={openAsPage}
              >
                <i className="fas fa-file-lines" aria-hidden="true" />
                <span>{placePageLabel()}</span>
                <i className="fas fa-arrow-right piju-task-panel-place-tick" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        className="piju-task-panel-close"
        aria-label={t('close')}
        title={t('close')}
        onClick={() => closeTaskPanel()}
      >
        <i className="fas fa-xmark" aria-hidden="true" />
      </button>
    </div>
  );

  const body =
    shownData !== null ? (
      <TaskSurface
        key={shownData.task.id}
        data={shownData}
        boardsRequest={panel.openBoards && String(panel.taskId) === String(shownData.task.id) ? panel : undefined}
        refresh={refresh}
        onOpenTask={onOpenTask}
        onLeave={onLeave}
        frame="panel"
        // ⚠️ THE CORNER THIS FILE PAINTS OVER, MEASURED FROM WHAT IT ACTUALLY
        // DRAWS — see `chrome` above and `TaskDetailViewProps.headReserve`.
        // Each button is `2rem` and the group sits `.6rem` clear of the panel's
        // edge; two of them are `.25rem` apart, and above the phone breakpoint
        // the group also pays `.45rem` plus a 1px rule down its left. So:
        // 9.6 + 7.2 + 1 + 32 + 4 + 32 = 85.8 with the place menu, 9.6 + 7.2 + 1
        // + 32 = 49.8 without it, and 9.6 + 32 = 41.6 on a phone, where the ✕
        // is alone and the rule is dropped. Rounded up a little: slack costs
        // empty row, and being short is the vanilla's own twice-recorded bug
        // where the group's rule was drawn through the face stack.
        //
        // ⚠️ AND THE PHONE NUMBER IS NOT COSMETIC. Reserving the two-button
        // corner there took 44px the row did not owe, which was exactly enough
        // to push the faces, the `+` and the eye onto a second line on a 375px
        // screen — the user, looking at that: *"we need to divide more
        // elegantly the space on mobile."* At 44 the whole row fits on one
        // line again, which is what the vanilla drew.
        headReserve={phone ? 44 : onTaskPage ? 52 : 88}
      />
    ) : (
      <div className="piju-task-panel-loading">
        <Notice tone="info">{t('loading')}</Notice>
      </div>
    );

  /**
   * ⚠️ THE SENTENCE, AND IT IS `task-drawer.blade.php:144-147` GLYPH FOR
   * GLYPH — `fas fa-hand-pointer` over a `<p>`, the same
   * `app.drawer_pick_a_task` all three locales' drawers already say. The
   * class is this file's own rather than the vanilla's `.tasks-drawer-empty`,
   * which is declared THREE times: the drawer's idle column
   * (`app-drawer.css:99-121`, reached only through a `.tasks-drawer-bar`
   * ancestor this panel does not have) and, bare, twice more
   * (`app.css:5009`, `app-drawer.css:2499`) for the small grey "nothing
   * here" lines inside a task's own sections. Borrowing the name here would
   * have picked up those two and nothing else.
   *
   * ⚠️ THE KEY HAS TO BE IN THE `js` GROUP, AND THE SAME TRAP THE SIX
   * `place_*` STRINGS FELL INTO IS THIS ONE'S. `drawer_pick_a_task` is a
   * TOP-LEVEL key of `lang/{locale}/app.php` (`lang/en/app.php:1358`), and
   * `php artisan lang:js` projects the `js` group ALONE into
   * `resources/js/lang/{locale}.js` — which is the only thing `PijuT`, and
   * so `t()`, can read. Until it is duplicated into `js` in all three
   * locales with the root group's own words — exactly what fix batch V5 did
   * for `place_where`/`place_split`/`place_side`/`place_centre`/`place_page`/
   * `drawer_resize`, see `placeWhereLabel()` above — a miss returns the KEY
   * and this column says `drawer_pick_a_task` on screen. No fallback
   * argument: see `resources/js/web/t.ts`'s own docblock for why a plausible
   * English sentence here would be the worse bug.
   *
   * ⚠️ `aria-hidden` ON THE GLYPH AND THE SENTENCE AS TEXT, exactly as in
   * Blade: the icon is decoration, the sentence is the whole content of the
   * column, and a screen reader reading it is the column explaining itself.
   */
  const empty = (
    <div className="piju-task-panel-empty">
      <i className="fas fa-hand-pointer" aria-hidden="true" />
      <p>{t('drawer_pick_a_task')}</p>
    </div>
  );

  const box = (
    <div
      className={boxClassName}
      // ⚠️ NOT A DIALOG WHILE IT IS EMPTY, AND NOT LABELLED AS ONE. A primed
      // column is a preview PANE the page came with, not something the reader
      // opened — the vanilla's own `#tasks-drawer` carries no role in split
      // either — and `aria-label={t('loading')}` over a sentence that says
      // "select a task" would be the panel announcing a fetch nobody started.
      role={isOpen ? 'dialog' : undefined}
      aria-modal={isOpen && isOverlay ? 'true' : undefined}
      aria-label={isOpen ? (shownData !== null ? shownData.task.title : t('loading')) : undefined}
      ref={overlayRef}
    >
      {isSplit && (
        <div
          className="piju-task-panel-grip"
          role="separator"
          aria-orientation="vertical"
          aria-label={drawerResizeLabel()}
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={gripCeiling}
          aria-valuenow={width}
          tabIndex={0}
          onPointerDown={onGripPointerDown}
          onDoubleClick={onGripDoubleClick}
          onKeyDown={onGripKeyDown}
        />
      )}

      {/* See this file's top docblock, its last ⚠️: the panel's own controls
          go with the task — `drawer-prime.js`'s `showEmpty()` hides exactly
          this group and `hideEmpty()` puts it back. */}
      {isOpen && chrome}
      {/* ⚠️ THE BODY SCROLLS HERE, NOT ON THE BOX — vanilla's
          `.tasks-drawer-scroll`. Keeps the absolute chrome on the box's
          corner and lets the action row stick at the top of this scroller
          (`task-panel.css`). */}
      <div className="piju-task-panel-scroll" ref={scrollRef}>
        {isOpen ? body : empty}
      </div>
    </div>
  );

  const overlay = (
    <div
      className={rootClassName}
      ref={backdropRef}
      data-task-panel={effective}
      // ⚠️ ABSENT WHILE THE COLUMN IS EMPTY, WHICH IS A CONTRACT AND NOT
      // TIDINESS. `drawer-prime.js`'s own `showEmpty()` opens with
      // `drawer.removeAttribute('data-panel-task')` and says why: *"a stamp
      // under a sentence is two lies at once: the row cursor lights the row it
      // names, and the place menu's 'Open as page' would send the reader to
      // whatever they last read."* `web/cursor/row.ts:529` reads this exact
      // attribute off this exact node.
      data-panel-task={taskId === null ? undefined : String(taskId)}
      onMouseDown={
        isOverlay
          ? (event) => {
              if (event.target === event.currentTarget) closeTaskPanel();
            }
          : undefined
      }
    >
      {box}
    </div>
  );

  return createPortal(overlay, document.body);
}
