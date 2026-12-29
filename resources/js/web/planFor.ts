/**
 * Who can answer "where in this day would a block for this task go?" — the
 * registry itself, and nothing else.
 *
 * ⚠️ THIS REPLACES `window.TasksAgenda.planFor`, AND THE GLOBAL IS THE WHOLE
 * REASON IT EXISTS. `resources/js/app/agenda.js` published a 25-member object
 * at `:811` and then hung `planFor` off it at `:2470` — past its own
 * `[data-agenda-canvas]` guard, an attribute nothing in this product emits, so
 * that assignment never ran on any document. `web/app/mine/AgendaHost.tsx`
 * installed its own `planFor` onto that object instead, **but only if the
 * object already existed**, which meant /mine's "Plan time…" row worked
 * because a deleted script happened to have created a `{}` first.
 * `web/menu/row.ts` read the same global at press time and, finding nothing,
 * told the reader "A time block cannot cross midnight" — a wrong diagnosis on
 * every press, which is what `/plan` got on every press of its own because
 * nothing there ever installed anything at all.
 *
 * ⚠️ ORDER-INDEPENDENT, WHICH IS THE ONLY PROPERTY THAT MATTERS HERE. This
 * project has already paid for a seam that was correct on both sides and never
 * fired, so the two halves are written so that neither can be "too early":
 *
 *   - The READER (`web/menu/row.ts`'s `planTime()`) calls `readAgendaPlanFor()`
 *     INSIDE the press handler. It captures nothing at module scope, so it
 *     cannot hold a stale answer, and it does not care whether the host had
 *     mounted when the menu module was evaluated. `web/menu/row.ts` rides the
 *     layout bundle on every document; a host mounts later on some of them and
 *     never on others, and both are fine.
 *   - The WRITER (each host) calls `setAgendaPlanFor()` from an effect on
 *     mount. It waits for no loader, no dynamic import and no global: the
 *     import below is linked by the bundler, so the module object exists the
 *     moment either side is evaluated.
 *
 * ⚠️ ONE MODULE INSTANCE ACROSS BOTH BUNDLES, and that is a property of the
 * build rather than an assumption. `web/menu/row.ts` is reached from the
 * layout entries (`resources/js/pages/app-layouts-admin-*.js`) and the hosts
 * from the React entry (`resources/js/pages/inertia.tsx`); both are inputs of
 * the SAME Rollup build, so a module imported by both is emitted once into a
 * shared chunk and imported from there — exactly the reasoning `vite.config.js`
 * writes down for `resources/js/lang/store.js` ("it is imported by these and by
 * every module that calls t(), so Rollup shares one instance of it. Making it
 * an entry as well would give it a second, separate copy with its own empty
 * map"). Do not add this file to `vite.config.js`'s `input` for any reason.
 *
 * ⚠️ NO IMPORTS, AND NO REACT. `web/menu/row.ts` is on every document in the
 * product, including ones with no React tree on them at all, and an ES module's
 * top-level imports run the moment anything imports it — the same bargain
 * `web/app/task/taskPanelStore.ts` documents for `seams.ts`. The function this
 * registry holds lives in `web/app/mine/agendaPlan.ts`, which both hosts import
 * and the menu never does.
 */

/**
 * What a planner hands back: exactly what `POST /blocks` takes, MINUS
 * `task_id` and `client_token` — which `web/menu/row.ts`'s own `planTime()`
 * adds and posts itself.
 */
export interface AgendaPlanSlot {
  /** `Y-m-d` — the day on screen, never the wall clock's. */
  block_date: string;
  /** `HH:MM`. */
  start_time: string;
  duration_minutes: number;
}

/**
 * ⚠️ `false`, NOT `null`, FOR "THERE IS NO ROOM" — `agenda.js:2411`'s own
 * `planFor(element, minutes)` answered that way and `web/menu/row.ts` still
 * reads it with a plain falsiness test. It means one thing only: `planSlot()`
 * found less than the shortest block left before midnight. Every other refusal
 * — no clock on the page, no registration — is the absence of a function here,
 * which is a different question with a different answer.
 *
 * @param on The element the menu was opened on — a chip, a row, a backlog row.
 * @param stated A length the caller knows better than the chip does; ignored unless positive.
 */
export type AgendaPlanFor = (on: Element | null, stated?: number | null) => AgendaPlanSlot | false;

let installed: AgendaPlanFor | null = null;

/**
 * Take over answering "Plan time…" for as long as this screen is mounted.
 *
 * ⚠️ THE UNSUBSCRIBE CHECKS IDENTITY BEFORE IT CLEARS. React can mount the
 * next host before it unmounts the last one (`<StrictMode>` does it on every
 * mount, and so does any transition that swaps one screen for another), so an
 * unregister that cleared unconditionally would take the NEW host's function
 * off the moment the OLD one's cleanup ran — leaving a mounted clock whose
 * row answers nothing. Comparing first makes a late cleanup a no-op.
 *
 * @returns The unregister, for an effect's own cleanup.
 */
export function setAgendaPlanFor(planFor: AgendaPlanFor): () => void {
  installed = planFor;

  return function () {
    if (installed === planFor) {
      installed = null;
    }
  };
}

/**
 * Whoever is answering right now, or `null` where no screen is.
 *
 * ⚠️ CALL THIS AT PRESS TIME. Holding the answer in a module-scope `const` is
 * the exact shape of the seam this replaced.
 */
export function readAgendaPlanFor(): AgendaPlanFor | null {
  return installed;
}

/** For tests: back to nobody answering, with no host having had to unmount. */
export function forgetAgendaPlanFor(): void {
  installed = null;
}
