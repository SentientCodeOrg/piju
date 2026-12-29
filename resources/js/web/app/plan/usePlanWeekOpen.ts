/**
 * The React-facing half of the plan-week store: `usePlanWeekOpen`.
 *
 * ⚠️ RE-EXPORTED WITH `import` + `export {}`, NEVER `export … from` — see
 * `./usePlanAtOpen.ts`'s own note.
 */

import { useSyncExternalStore } from 'react';

import {
  closePlanWeek,
  isPlanWeekOpen,
  openPlanWeekClose,
  openPlanWeekOpen,
  readPlanWeekOpen,
  subscribePlanWeek,
  type PlanWeekOpen,
} from './planWeekStore';

export { closePlanWeek, isPlanWeekOpen, openPlanWeekClose, openPlanWeekOpen, readPlanWeekOpen, subscribePlanWeek };
export type { PlanWeekOpen };

export function usePlanWeekOpen(): PlanWeekOpen {
  return useSyncExternalStore(subscribePlanWeek, readPlanWeekOpen, readPlanWeekOpen);
}
