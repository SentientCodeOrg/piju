/**
 * The React-facing half of the plan-at store: `usePlanAtOpen`.
 *
 * ⚠️ RE-EXPORTED WITH `import` + `export {}`, NEVER `export … from` —
 * `EveryViteEntryExistsTest`'s module-graph walker's edge regex is anchored
 * on `^import`. Same shape as `./usePlanWithAiOpen.ts`.
 */

import { useSyncExternalStore } from 'react';

import {
  closePlanAt,
  isPlanAtOpen,
  openPlanAt,
  readPlanAtOpen,
  subscribePlanAt,
  type PlanAtOpen,
  type PlanAtOpenRequest,
} from './planAtStore';

export { closePlanAt, isPlanAtOpen, openPlanAt, readPlanAtOpen, subscribePlanAt };
export type { PlanAtOpen, PlanAtOpenRequest };

export function usePlanAtOpen(): PlanAtOpen {
  return useSyncExternalStore(subscribePlanAt, readPlanAtOpen, readPlanAtOpen);
}
