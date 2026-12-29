/**
 * The task drawer's ecosystem, fetched once per document, on the first open.
 *
 * ⚠️ NOT A VITE ENTRY. work-surfaces §3.4 proposed
 * `resources/js/pages/app-drawer.js` `@vite`'d unconditionally; an entry whose
 * only content is a dynamic `import()` is a round trip for nothing, and
 * `_task-drawer-*.js` is ALREADY its own chunk in the build (five static
 * entries share it today), so this import resolves the same chunk without one.
 *
 * ⚠️ THE ORDER IS THE CONTRACT, and it is `resources/js/pages/app-search.js`'s
 * own order — that entry's docblock says so and Rollup runs side-effect
 * imports in statement order. The notes that entry keeps beside each import
 * are the reasoning; this file keeps only the order and the exclusions,
 * because that entry is deleted at the flip and this list is what replaces it.
 *
 * ⚠️ SIX OF THAT ENTRY'S TWENTY-ONE ARE DELIBERATELY ABSENT, for two different
 * reasons.
 *
 *   Four because React owns the markup they bind:
 *     `toolbar-picker.js`, `filter-add.js`, `filter-apply.js` — the Blade
 *       filter panel's, and the React panel replaces them (contract §8).
 *     `web/cursor/row.ts` — a keyboard cursor binding `[data-task-id]` over
 *       list markup React now owns. Loading it would give a React row a
 *       second owner.
 *
 *   Two because the LAYOUT already loads them on every document, Blade or
 *   Inertia (`app-layouts-admin-2.js:24` and `app-layouts-admin-3.js:50`, both
 *   `@vite`'d unconditionally by `app/layouts/admin.blade.php`):
 *     `web/menu/row.ts` — the row menu, which reaches a React row through
 *       `data-row-menu-for` + `[data-task-id]` (contract §5.5).
 *     `web/noteMenu.ts` — the note row's own menu, entirely attribute-anchored.
 *   Importing either here would be a second copy. Measured on a running
 *   `/spaces` and `/stats`: `typeof window.TasksMenu === 'object'` and
 *   `typeof window.TasksNoteMenu === 'object'` before this file has ever run.
 *
 *   And one more since, because it is no longer fetched on its own:
 *     `rich-text.js` — ported to `web/rich/text.ts`, a static `import` inside
 *       `web/rich/editor.ts` itself now, in the same chunk. Sequencing the
 *       pair serially used to be this list's own job; the module system does
 *       it instead, the same way it stopped being `web/richEditor.ts`'s job.
 *
 *   And one more since, because nothing reads it any more:
 *     `../app/agenda.js` — deleted. `web/schedule/picker.ts` captured
 *       `window.TasksAgenda` at load and was sequenced after it for that
 *       reason alone; it imports `ui/app/mine/agendaCalc.ts` now, and the
 *       script's other four thousand lines never ran on any document in this
 *       product (its own `[data-agenda-canvas]` guard, an attribute nothing
 *       emits). See the step below where it stood.
 *
 *   And one more since, because it is deleted:
 *     `../app/task-drawer.js` — retired in round 5, 2026-09-18. See the
 *       paragraph below for what a `task-drawer.js:NNNN` citation resolves to
 *       now. Its absence reordered nothing: the two notes that named it as
 *       their own reason are re-argued beside `./timeAmount` and
 *       `./assignPick`, below, rather than quietly dropped.
 *
 *   And six more since, because round 6 (2026-09-18) confirmed what each one
 *   bound to and found nothing on the other end, for three reasons:
 *     `../app/date-field.js`, `../app/schedule-cell.js` — bound
 *       `[data-date]`/`[data-date-open]`, which `ui/app/schedule/DateCell.tsx`,
 *       `web/app/mine/MineDateCell.tsx` and `web/app/schedule/DateCellHost.tsx`
 *       deliberately withhold and say so.
 *     `../app/agenda-now.js` — returned at its own
 *       `if (!document.querySelector('.tasks-agenda')) return` (`:112`); no
 *       view rendered one.
 *     `../app/task-place.js`, `../app/drawer-resize.js` — returned unless
 *       `#tasks-drawer` (plus `[data-place]` or `[data-drawer-grip]`) existed
 *       (`task-place.js:84-89`, `drawer-resize.js:67-72`), which nothing had
 *       rendered since `task-drawer.js` went in round 5.
 *     `../app/section-move.js` bound nothing at all — no guard, no listener,
 *       `payload()` with no live caller once `list-inline.js` and
 *       `task-drawer.js` were both gone.
 *   Removing all six reorders nothing: none of the six surviving steps ever
 *   argued its own position by reference to any of them. `git show
 *   39da4fac:resources/js/app/<name>.js` has each one verbatim, the last
 *   commit before this round's deletion.
 *
 * So: SIX modules, and the count is load-bearing — 21 minus 4 minus 2 minus 1
 * minus 1 minus 1 minus 6. Counted by LISTING the awaited dynamic imports in
 * the body below, not by decrementing this sentence.
 *
 * ⚠️ `EveryViteEntryExistsTest`'s walk follows `import('…')` with a
 * SINGLE-QUOTED specifier (`:381-385`), which is how every one of these stays
 * reachable after `app-search.js` is deleted. A template literal or a
 * double-quoted specifier escapes that regex; do not use either.
 *
 * ⚠️ AWAITED SERIALLY, NOT `Promise.all`. These are side-effect scripts that
 * write `window.Tasks*` in an order the entry calls "the contract"; a parallel
 * fetch is fine, a parallel EVALUATION is not.
 *
 * ⚠️ THE IMPORT IS SHARED, NOT PER CALL. `pending` memoises the promise, so
 * two rows pressed in the same tick fetch one chunk and the second waits on
 * the first.
 *
 * ⚠️ `.catch(() => {})` IS DELIBERATE, matching Focus's `web/cheer/` and Files'
 * `web/filePreview.ts`: a blocked, slow or 404'd script (a deploy mid-session)
 * must leave the page working, with a row press that does nothing, rather than
 * throwing inside a React handler. It is the same bargain those two already
 * struck.
 */

import { loadEditorModule } from './editorBox';

let pending: Promise<void> | null = null;

/**
 * Put `window.TasksDrawer` and everything it talks to on this document.
 *
 * Answers the same promise on every call after the first, resolved once the
 * six modules have been evaluated in order — or once one of them has
 * failed, which is not distinguishable from here on purpose.
 *
 * ⚠️ THAT SENTENCE NO LONGER DESCRIBES `window.TasksDrawer`, AND THE VANILLA
 * DRAWER'S RETIREMENT IS FINISHED RATHER THAN PENDING. This paragraph used to
 * name the one Blade page left that included `app.partials.task-drawer` and
 * was still reached by a route — `my-tasks.blade.php`, "and only while
 * `config('tasks.react_mine')` is false" — after `space.blade.php` went at the
 * board flip (work surfaces page 12) and `plan.blade.php` stopped being
 * rendered at page 13. All three are gone from disk, and so is the partial
 * itself; `react_mine` went with the last of them, and `config/tasks.php`'s
 * "Work surfaces" block is empty and says so. Nothing in the product rendered
 * `#tasks-drawer` after 2026-09-08, so `task-drawer.js` returned at its own
 * `if (!drawer) return` on every document that evaluated it — this one
 * included — and never touched `window.TasksDrawer`; round 5 deleted the file
 * on that basis. `TaskPanelHost` publishes that global itself instead; see its
 * own docblock.
 *
 * ⚠️ WHICH IS NOT A REASON TO STOP CALLING THIS FUNCTION. What the six
 * modules are loaded FOR is the rest of the drawer's ecosystem: a warm-up for
 * `filePreview()` (`seams.ts`'s `openDrawer()`) and for the schedule
 * arithmetic `web/dueLabel.ts`/`web/schedule/picker.ts` put on `window`
 * (`web/app/schedule/load.ts`'s `loadSchedulePicker()`, and `rowCursor.ts`'s
 * own `armTheDrawer()`) — real modules this file still fetches and still
 * evaluates in the same order. Round 5 removed the one inert step
 * `task-drawer.js` had left behind; round 6 (2026-09-18) removed six more
 * that never bound to anything React renders (see the docblock's own list,
 * above) — `date-field.js`, `section-move.js`, `agenda-now.js`,
 * `schedule-cell.js`, `task-place.js`, `drawer-resize.js`. The order of the
 * six that remain is untouched, and the two notes that named a removed step
 * as their own reason are re-argued beside them rather than quietly
 * shortened.
 *
 * ⚠️ EVERY `task-drawer.js:NNNN` IN THE TASK PANEL'S PORT POINTS INTO A FILE
 * THAT NO LONGER EXISTS, AND THIS IS THE ONE PLACE THAT SAYS SO. There are
 * some 440 of them across 55 files — 126 in `ui/app/task/TaskDetailView.tsx`,
 * 124 in `web/app/task/TaskSurface.tsx`, the rest spread over the panel's
 * views, its tests, `lang/en/app.php` and two stylesheets — and they are the
 * port's provenance: each names the line the behaviour beside it was read off.
 * Round 5 deleted `resources/js/app/task-drawer.js`, so not one of them can be
 * corrected, because there is no line to correct them TO. They are kept rather
 * than stripped, for round 4b-ii's reason (`web/chrome/quickAddStore.ts:20`,
 * which does the same for `quickAdd/box.ts`'s 128): a port whose every
 * decision cites its source is why the port could be reviewed at all, and a
 * reader who wants the original has it verbatim at
 *
 *     git show 7347e24c:resources/js/app/task-drawer.js
 *
 * — the last commit in which the file stands, where every one of those line
 * numbers resolves. The merge dialog's markup went in the same change and is
 * at `git show 7347e24c:resources/views/app/partials/task-dialogs.blade.php`.
 * Write no NEW citation into either; name the function, or the React file that
 * holds the behaviour now, instead.
 *
 * ⚠️ AND IT IS HERE RATHER THAN IN EITHER FILE THAT HOLDS MOST OF THEM.
 * `quickAddStore.ts` took its docblock because it WAS the successor module.
 * The drawer has no single successor — `TaskSurface.tsx`, `TaskDetailView.tsx`
 * and `TaskPanelHost.tsx` split it three ways, and a note in one of the three
 * would be invisible from the other two. This file is the last thing in the
 * tree that had a real relationship with the deleted one: it loaded it, by
 * path, on every first row press, and its own docblock above already narrates
 * why that stopped meaning anything. A reader following the deletion arrives
 * here; a reader who only has a citation greps `task-drawer.js` and this is
 * the file that answers.
 */
export function loadDrawer(): Promise<void> {
  if (pending !== null) {
    return pending;
  }

  pending = (async (): Promise<void> => {
    // The words a date is said in, and the control that shows them: the
    // second reads the first.
    // TypeScript since Phase 8, hence no expect-error. Still first of six.
    await import('./dueLabel');
    // ⚠️ ITS STATED REASON RETIRED WITH `task-drawer.js` (round 5). The note
    // here read "Before task-drawer.js, which calls TasksTimeAmount.parse()",
    // and that was the whole argument for this step's position. The module
    // still belongs in this list — it publishes `window.TasksTimeAmount`, and
    // `web/menu/row.ts:6211` reads `.parse` off it — but row.ts is loaded by
    // the LAYOUT on every document, not by this list, so nothing here depends
    // on this step's position any more. Kept where it stood rather than moved:
    // a reorder is a behaviour change dressed as a tidy-up.
    // TypeScript since Phase 8 round 2 batch B, hence no expect-error.
    await import('./timeAmount');
    // The editor. Its own pure half, `web/rich/text.ts`, is a static import
    // inside it now, not a step of its own here.
    // TypeScript since Phase 8 seam #16, hence no expect-error.
    await loadEditorModule();
    // The lightbox — TypeScript since Phase 8 seam #8, hence no expect-error.
    await import('./filePreview');
    // ⚠️ ITS STATED REASON RETIRED WITH `task-drawer.js` (round 5), THE SAME
    // WAY `./timeAmount`'s DID. The note read "BEFORE task-drawer.js, which
    // calls TasksAssignPick.discFor() at six call sites" — six call sites that
    // were all past that file's own `if (!drawer) return`, and are now past
    // nothing at all. `assignPick.ts`'s own docblock already argued the rest:
    // its picker markup (`[data-assign]`) has had no live emitter since round
    // 1, and `enhanceAll` went unpublished for that reason. The module stays
    // because it publishes `window.TasksAssignPick.discFor`; the position is
    // kept rather than re-argued, for the same reason as above.
    // TypeScript since Phase 8 round 2 batch B, hence no expect-error.
    await import('./assignPick');
    // ⚠️ NEITHER `agenda.js` NOR `agenda-now.js` IS ONE OF THEM ANY MORE,
    // WHICH REORDERS NOTHING. `agenda.js` stood immediately above this step
    // because the picker captured `window.TasksAgenda` at its own module
    // scope and threw at the first minute sum without it; the picker imports
    // `ui/app/mine/agendaCalc.ts` directly now, so the dependency is the
    // bundler's and not this list's. `agenda-now.js` stood immediately below
    // this step, publishing `window.TasksAgendaNow` to nobody — its own
    // `if (!document.querySelector('.tasks-agenda')) return` (`:112`) meant
    // no view had ever reached the tick it guards — and read nothing this
    // step publishes; round 6 (2026-09-18) deleted it. `../app/task-drawer.js`
    // — the one module in this list that ever read `window.TasksAgenda` for
    // a reason THIS step needed to precede — is itself deleted (round 5), so
    // this step now depends on nothing above it and nothing below it depends
    // on it being here.
    // ⚠️ BEFORE task-drawer.js, which mounts it, and after web/dueLabel.ts,
    // whose words its chip says a date in.
    // TypeScript since Phase 8, hence no expect-error. Last of six.
    await import('./schedule/picker');
  })().catch(() => {});

  return pending;
}
