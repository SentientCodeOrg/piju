/**
 * "Plan with AI": the vanilla suite, retired.
 *
 * ⚠️ THE MODULE THIS FILE DROVE IS GONE — Phase 8 round 6, 2026-09-18.
 * `resources/js/web/planWithAi.ts` self-wired on `document.getElementById(
 * 'tasks-aiplan-modal')`, and nothing in the tree rendered that id: its Blade
 * partial, `app.partials.plan-with-ai`, sat behind `@if (!($reactShell ??
 * false))` in `admin.blade.php`, a guard that had been permanently false
 * since the React cutover. Every test below drove that module — most of them
 * through a hand-built fixture that MANUFACTURED `#tasks-aiplan-modal`, the
 * one place in the whole tree that id still existed — which is a green suite
 * over behaviour that was already gone from the product. Positive control,
 * for the same search: `id="tasks-board"` is a REAL emission, at
 * `ui/app/mine/MineBoardView.tsx:340`.
 *
 * ⚠️ THE FEATURE WAS NOT LOST WITH IT. `web/app/plan/PlanWithAiHost.tsx` had
 * already carried every one of these questions for real traffic since the
 * React port (dev-docs/2026-09-05-pijuapp-react-frontend.md): it publishes
 * `window.TasksPlanWithAi` itself now, `web/seams.ts`'s `planWithAi()` reads
 * it, and `chrome/Shell.tsx` mounts it on every Inertia screen. This file's
 * job — pin the approve-and-stop contract, the no-reload guarantee, the drag
 * handler's four invisible bugs — was ported there question by question. What
 * follows is the disposition of all twenty-eight `it()`s this file held before
 * this round, so a citation elsewhere in the tree that still names this file
 * has somewhere to land.
 *
 * PORTED to `web/app/plan/__tests__/PlanWithAiHost.test.tsx` (the question is
 * still live, and Host is where it is answered now):
 *   - "the destination offered is the reader's writable boards, default
 *     first" + "a My tasks that does not exist yet is left out" → one test,
 *     "offers the boards in server order with the default 'My tasks' first,
 *     and drops one that does not exist yet".
 *   - "an answer about a board nobody is looking at any more is dropped" →
 *     "drops an extract answer about a board nobody is looking at any more".
 *   - "a refusal is said in the server's words" → "surfaces a refusal in the
 *     server's own words".
 *   - "what is posted is what is on screen, through the ordinary create" →
 *     "posts what is on screen, omitting blank optional fields, through the
 *     ordinary create".
 *   - "a refused row stays on screen and the count at the end is true" +
 *     "counting the ticks mints no idempotency tokens" (the part of it Host
 *     owns — the token lives on the task, not on a DOM attribute, and
 *     survives a retry) → "a refused task stays on screen for a retry that
 *     reuses the same token, and the count at the end is true".
 *   - "a whole batch announces, says so and closes" → already covered before
 *     this round by "accepts tasks sequentially, dispatches task-created
 *     events, and closes modal"; not re-ported.
 *   - "changing the board with nothing on screen asks nothing" → same name,
 *     under "ported from the retired vanilla suite". Its two siblings
 *     ("…with a list on screen asks first" and "agreeing throws the list
 *     away…") live there too — the board-select trigger now stays up during
 *     review so Host's confirm-before-discard branch is reachable again.
 *   - "a dragged word lights nothing", "the drop is taken from the browser,
 *     and the file is held" and "a second drop adds rather than replaces" →
 *     consolidated into two Host tests driven against
 *     `[data-testid="plan-with-ai-backdrop"]` rather than `.tasks-aiplan-drop`
 *     (Host owns the listeners now). "a file let go over the review list is
 *     swallowed, not held" → ported under its own name.
 *   - "carries no page reload at all" → same question, asked of
 *     `PlanWithAiHost.tsx`'s own source instead of this file's.
 *
 * RETIRED as redundant with coverage that already existed before this round,
 * in files this unit does not own:
 *   - "groupBoards buckets by workspace…" and "filterBoards matches space
 *     name and workspace name case-insensitively" — `groupBoards`/
 *     `filterBoards` have a maintained twin at
 *     `ui/app/quickAdd/quickAddCalc.ts:823,888`, proven equivalent to this
 *     file's copy rather than merely similar (module-scope diff: identical
 *     but for a type alias and one redundant, no-op re-check of a condition
 *     already true; ten `groupBoards` cases and six `filterBoards` cases,
 *     including empty/null boards, null/undefined workspace-and-tenant,
 *     name-tied workspaces, an absent preferred id and case-folded search,
 *     produced byte-identical output from both). `quickAddCalc.test.ts`
 *     already covers both functions.
 *   - "the ticks start ticked and the button counts what survives", "a row
 *     whose title is emptied stops counting and stops being posted",
 *     "nothing ticked stands the button down rather than refusing after the
 *     press", and "spaces are divided by workspace under titles, preferred on
 *     top of company groups, My tasks above all" — this UI (the tick count,
 *     the board picker's grouping/search/selection) is
 *     `ui/app/plan/PlanWithAiModal.tsx`'s now, ported with the rest of the
 *     modal in the round `dev-docs/README.md` dates 2026-09-13, and already
 *     exercised by `ui/app/plan/__tests__/PlanWithAiModal.test.tsx`.
 *   - "a file dragged anywhere over the dialog lights the zone" and
 *     "crossing into a child does not put the highlight out" — both pinned
 *     `.is-over`, a CSS class this file's own fixture read directly. The
 *     highlight is `PlanWithAiModal.tsx`'s `isDragOver` prop now (an inline
 *     style, not a class), which is that component's concern; Host's own
 *     drag tests below assert the FUNCTIONAL guarantee these two also
 *     depended on — files-only, and a drop anywhere over the backdrop rather
 *     than only the inner zone — through what a file drop actually holds,
 *     which is more robust in jsdom than reading a computed inline style back
 *     off an RNW node. The depth counter `dragDepthRef` exists to keep that
 *     highlight accurate across a crossing into a child; it has no
 *     observable consequence beyond the highlight, so there is nothing left
 *     to assert against once the highlight itself is out of scope here.
 *
 * RETIRED as no longer asking a live question, because the architecture the
 * question was about does not exist any more:
 *   - "publishes no window.TasksPlanWithAi" and "exports what the global
 *     carried, and nothing that writes a window" — both were about the DEAD
 *     module's OWN contract (a script that must not shadow the global the
 *     live host already publishes). There is no second publisher to guard
 *     against any more; `PlanWithAiHost.tsx` publishing
 *     `window.TasksPlanWithAi` deliberately is exercised by driving
 *     `[data-plan-ai-open]` in Host's own suite.
 *   - "binds nothing at all on a page with no window" and "binds one click
 *     delegate and one keydown, once" — both pinned `wire()`'s idempotent,
 *     markup-gated wiring: a vanilla script loaded on every page, wiring only
 *     where a Blade partial had drawn the modal, once. `PlanWithAiHost.tsx`
 *     is a React component mounted exactly once by `Shell.tsx`, with no
 *     markup gate to bypass and no second import to be idempotent against;
 *     React's own single-mount discipline is what the module-level `wired`
 *     flag stood in for.
 *   - "reads the translator on every call, not once at evaluation" — pinned
 *     that the port replaced a translator FROZEN INTO A LOCAL AT IIFE
 *     EVALUATION (the original `resources/js/app/plan-with-ai.js`'s own
 *     defect) with `web/t.ts`'s call-time read. `PlanWithAiHost.tsx` never
 *     had that defect to guard against — `t()` is read at render, memoised
 *     per mount, and the frozen-forever failure mode this test was written
 *     against cannot occur in a component that unmounts and remounts rather
 *     than persisting for the life of the document.
 *
 * ⚠️ ONE TEST SURVIVES BELOW, AND IT IS NEW: not a twenty-ninth question this
 * file used to ask, but the guard that keeps the triage above true. A vitest
 * file with zero `it()`s is a failed suite ("No test suite found in file"),
 * not a quiet pass — so retiring every ported question up to a bare docblock
 * would have turned this file into a red build, which is a worse outcome than
 * the one this docblock is trying to avoid.
 */

// @ts-expect-error - no Node types in this program's tsconfig, the same
// reason `chrome/__tests__/blockRepeatStore.test.ts` carries this on its own
// `node:fs` import; vite-node runs the file in real Node.
import { existsSync, readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

it('the module stays gone, and its one importer stays clean of it', () => {
  // ⚠️ PLAIN RELATIVE PATHS, THE SAME AS `blockRepeatStore.test.ts:232`'s —
  // vitest's cwd is the repo root, so no `import.meta.url` resolution is
  // needed to reach either file.
  expect(existsSync('resources/js/web/planWithAi.ts')).toBe(false);

  const entry = readFileSync('resources/js/pages/app-layouts-admin-6.js', 'utf8');

  expect(entry).not.toMatch(/^\s*import\s+['"]\.\.\/web\/planWithAi['"]/m);
});
