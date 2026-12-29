/**
 * The two row-menu entries `/plan`'s backlog offers that are FEATURE-DETECTED
 * rather than always drawn — "Plan the next slot" and "Plan at a time…" — and
 * the adapter that lets a React page answer for them.
 *
 * ⚠️ WHY THIS FILE EXISTS AT ALL. `web/menu/row.ts` rides in the layout's own
 * bundle on every document in the product, Inertia included, and it decides
 * which rows a backlog menu gets by asking whether two globals exist
 * (`:1266`, `:1271`). Both used to ship only in `app-plan.js`, so the React
 * `/plan` drew the menu two entries short — the loss `HANDOFF.md`'s own
 * pre-flip sweep recorded as finding 4. Then batch 13d's `PlanAtHost`
 * published `window.TasksPlanAt.open` for discoverability, which flipped the
 * detection on WITHOUT satisfying its contract: the module calls
 * `open(state.on)` with the row ELEMENT (`:4058`, and the warning directly
 * above it), while `openPlanAt` takes a structured request. Spreading an
 * Element into it yielded `taskId`/`title`/`day` all `undefined` — a window
 * that opened blank and posted `task_id: undefined`, which is worse than the
 * missing row it replaced, because nothing threw.
 *
 * ⚠️ SO THE GLOBALS KEEP VANILLA'S SIGNATURE, NOT THE STORE'S.
 * `web/menu/row.ts` is the only caller either global has ever had, and unlike the
 * modules that used to PROVIDE them it survives the flip — it is the admin
 * layout's, `@vite`'d on every document in the product including this one
 * (`app-layouts-admin-2.js`, reached from `inertia.blade.php:108`'s own
 * `@extends`). `plan-at.js` and `planner.js`, which wrote these two globals on
 * a Blade `/plan`, were deleted with `app-plan.js` at the flip (`1bffc8a2`),
 * so this file is now the only thing in the product that provides either.
 * A door written for a caller should look like the door it replaces: both take
 * the row Element and answer whether they claimed the press, exactly as
 * `plan-at.js`'s `open()` and `planner.js`'s `planNextSlot()` did. React
 * callers do not go through `window` at all — they import `openPlanAt`.
 *
 * ⚠️ MOUNTING THIS IS NOT ENOUGH ON ITS OWN, and the other half is in
 * `web/seams.ts`. `web/menu/row.ts` has TWO openers and `/plan` was calling the
 * wrong one: `openMenu()` fills a TASK's list and returns having drawn nothing
 * when the element has no `data-task-id` (`:2596`), which a backlog row
 * deliberately never carries. `openPlanMenu()` is the one that reads
 * `planStateOf()` and fills `planItemsFor()` — it was not exported until this
 * change, so no seam could reach it and the backlog's ⋯ opened no panel at
 * all. `seams.ts`'s `openPlanRowMenu()` is that door; `Plan.tsx` calls it.
 *
 * ⚠️ AND THE ROW IS AN IDENTITY PLUS TWO ADDRESSES, NOT A RECORD. Vanilla
 * read the title, the estimate and what already stood off the row's own
 * attributes (`.tasks-plan-row-title`, `data-plan-minutes`,
 * `data-plan-planned`). `PlanBacklogRow.tsx` writes `data-plan-task` and the
 * two URLs the menu's OTHER two rows are gated on (`data-plan-open`,
 * `data-plan-focus`) — a marker is drawn there for a module that already
 * exists, which `web/menu/row.ts` is — and nothing else. The FIGURES are not
 * among them: an estimate and what already stands change in the browser
 * after a drop, so this file reads the id off the element and asks the PAGE
 * for the rest. `PlannerController::show()` already sends every field needed
 * (`planEstimates`, `plannedMinutes`); no markup changes here, and no
 * controller change either.
 */

import { useEffect, useRef } from 'react';

import { remainingMinutesFor, wantedMinutesFor } from '@piju/ui/components/app/plan/planRow';
import { flash } from '../../seams';
import { t } from '../../t';
import { read, type Json } from '../../write';
import { bookBlock } from './planBook';
import { closePlanAt, openPlanAt } from './usePlanAtOpen';

/**
 * ⚠️ `TasksPlanAt` IS DECLARED IN `PlanAtHost.tsx`, NOT HERE — one
 * `declare global` per global, or TypeScript refuses the second as a
 * conflicting redeclaration. That file types it the way `web/menu/row.ts` CALLS
 * it (the row element), which is the shape this file provides; its `void`
 * return is why `openAt` below may answer `boolean` and still satisfy it.
 * `TasksPlanner` has no other declaration in the React tree, so it is stated
 * here, beside the only thing that writes it.
 */
declare global {
  interface Window {
    TasksPlanner?: {
      /** `planner.js:1698` — answers whether the press was claimed, never whether the block landed. */
      planNextSlot?: (row: Element) => boolean;
    };
  }
}

/**
 * What the page knows that a row does not. Every field is already on
 * `PlannerController::show()`'s wire.
 */
export interface PlanRowMenuFacts {
  /** `Y-m-d`, the day the clock on screen is drawing. */
  day: string;
  /** "Monday 31 August 2026" — the day in words. */
  dayLabel: string;
  /** `taskId` → the task's own name, off the page's `backlog` prop. */
  titles: Record<number, string>;
  /** `planEstimates` — minutes, 0 where nobody has estimated. */
  estimates: Record<number, number>;
  /** `plannedMinutes` — minutes already standing for that task. */
  planned: Record<number, number>;
  /** `newTaskMinutes` — the clock's own composed default, vanilla's `data-agenda-minutes`. */
  newTaskMinutes: number | null;
}

/** `/plan/slot`'s own JSON — `PlannerController::slot()`. */
interface SlotBody {
  day?: unknown;
  start?: unknown;
  minutes?: unknown;
}

/** `?workspace=` off the address bar — the lens must ride on EVERY planner read (vanilla's own `workspaceQuery()`, which `planner.js` and `plan-at.js` each kept a copy of). `PlanAtHost.tsx` and `screens/App/Plan.tsx` keep the other two live copies; see their notes on why this is read at call time rather than off a shared module. */
function workspaceQuery(): string {
  const workspace = new URLSearchParams(window.location.search).get('workspace');

  return workspace ? `&workspace=${encodeURIComponent(workspace)}` : '';
}

/**
 * The row's own id, read the way both vanilla entries read it — and the gate
 * they both open with: an element without the marker is not a backlog row,
 * and the press is not claimed.
 */
export function planRowTaskId(row: Element | null | undefined): number | null {
  const stated = row?.getAttribute?.('data-plan-task') ?? '';

  if (stated === '') {
    return null;
  }

  const id = Number(stated);

  return Number.isFinite(id) && id > 0 ? id : null;
}

/**
 * The row's title. The page's own `backlog` prop is the source; the DOM read
 * is the fallback for a row whose pile this page is not holding, and is the
 * SAME read `ClockHost.tsx`'s `planClockRowTitle()` already makes — the
 * `[role="link"]` `Pressable` `PlanBacklogRow.tsx` draws, never the
 * `.tasks-plan-row-title` class vanilla had (a Tier A view carries none).
 */
function titleFor(facts: PlanRowMenuFacts, taskId: number, row: Element): string {
  const stated = facts.titles[taskId];

  if (typeof stated === 'string' && stated !== '') {
    return stated;
  }

  return (row.querySelector('[role="link"]')?.textContent ?? '').trim();
}

/**
 * Publish both globals for as long as this page is mounted.
 *
 * ⚠️ THE FACTS ARE READ THROUGH A REF, AND THE GLOBALS ARE INSTALLED ONCE.
 * `/plan` moves between days without a remount (`shownDay` is a prop, and
 * `ClockHost.tsx`'s own `tasks:block-created` listener guards the same
 * hazard), so a closure that captured the day at mount would book the wrong
 * one. Installing on every render instead would be a second answer to the
 * same question, and would race the cleanup.
 *
 * ⚠️ AND CLEANUP REMOVES ONLY WHAT IT INSTALLED. Nothing else writes these
 * globals on an Inertia document today — `app-plan.js` is not among its
 * entries — but deleting a key another module owns is how a seam becomes a
 * bug at the NEXT flip rather than this one.
 */
export function usePlanRowMenuSeams(facts: PlanRowMenuFacts): void {
  const latest = useRef(facts);

  latest.current = facts;

  useEffect(() => {
    /** `plan-at.js`'s own `open()`, deleted at the flip — see this file's own top docblock. */
    function openAt(row: Element): boolean {
      const taskId = planRowTaskId(row);

      if (taskId === null) {
        return false;
      }

      const now = latest.current;

      openPlanAt({
        taskId,
        title: titleFor(now, taskId, row),
        day: now.day,
        dayLabel: now.dayLabel,
        wantedMinutes: wantedMinutesFor(now.estimates[taskId], now.planned[taskId]),
      });

      return true;
    }

    /**
     * `planner.js`'s own `planNextSlot()`, deleted at the flip.
     *
     * ⚠️ IT ANSWERS `true` BEFORE THE WRITE LANDS, which is vanilla's own
     * shape: the boolean says the menu's press was claimed, and the outcome
     * of the booking is said in a toast. The menu closes either way.
     *
     * ⚠️ AN ANSWER ABOUT ANOTHER DAY IS DROPPED — `/plan/head`'s rule, kept
     * against the day this call ASKED for, not against whatever the page is
     * drawing by the time the answer arrives.
     */
    function planNextSlot(row: Element): boolean {
      const taskId = planRowTaskId(row);

      if (taskId === null) {
        return false;
      }

      const now = latest.current;
      const day = now.day;
      const wanted = remainingMinutesFor(now.estimates[taskId], now.planned[taskId], now.newTaskMinutes);

      read(`/plan/slot?day=${encodeURIComponent(day)}${workspaceQuery()}&minutes=${encodeURIComponent(String(wanted))}`)
        .then((answer) => {
          if (answer.kind !== 'ok') {
            flash((answer.kind === 'refused' ? answer.error : null) ?? t('save_failed'), 'danger');

            return;
          }

          const body = answer.body as Json & SlotBody;

          if (body.day !== day) {
            return;
          }

          const start = Math.round(Number(body.start));
          const minutes = Math.round(Number(body.minutes));

          if (!Number.isFinite(start) || !Number.isFinite(minutes)) {
            flash(t('save_failed'), 'danger');

            return;
          }

          // ⚠️ `return`, NOT `void` — THE BOOKING BELONGS TO THE OUTER CHAIN.
          // Fire-and-forgetting it left `bookBlock()`'s own rejection with
          // nowhere to go: it re-throws after clearing its in-flight key (so a
          // retry is possible) and the only thing that could have said so is
          // the `.catch()` below. A listener on `tasks:block-created` throwing
          // inside `document.dispatchEvent` is the real path — the write had
          // landed, and the reader would have been told nothing at all.
          // `PlanAtHost.tsx` keeps the same shape: one catch over the whole
          // write, dispatch included. `refused` is not an exception and is
          // still said here.
          return bookBlock({ taskId, day, start, wanted: minutes }).then((result) => {
            if (result.kind === 'refused') {
              flash(result.error ?? t('save_failed'), 'danger');
            }
          });
        })
        .catch(() => {
          flash(t('save_failed'), 'danger');
        });

      return true;
    }

    // ⚠️ A CLOSURE, NOT THE IMPORTED `closePlanAt` ITSELF. The cleanup below
    // discriminates by identity, and a module-level import is the SAME value
    // in every instance of this hook — so on an Inertia visit, where the
    // leaving page's passive cleanup runs AFTER the arriving page's layout
    // effects (this repo has been bitten by that ordering before), the leaving
    // `Plan` would delete the key the arriving one had just installed.
    // `openAt`/`planNextSlot` are already per-effect closures and do not have
    // the problem; this makes the third key behave like the other two.
    function closeAt(): void {
      closePlanAt();
    }

    window.TasksPlanAt = window.TasksPlanAt ?? {};
    window.TasksPlanAt.open = openAt;
    window.TasksPlanAt.close = closeAt;

    window.TasksPlanner = window.TasksPlanner ?? {};
    window.TasksPlanner.planNextSlot = planNextSlot;

    return () => {
      if (window.TasksPlanAt?.open === openAt) delete window.TasksPlanAt.open;
      if (window.TasksPlanAt?.close === closeAt) delete window.TasksPlanAt.close;
      if (window.TasksPlanner?.planNextSlot === planNextSlot) delete window.TasksPlanner.planNextSlot;
    };
  }, []);
}
