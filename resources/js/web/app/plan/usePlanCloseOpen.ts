/**
 * The React-facing half of the plan-close store: `usePlanCloseOpen`.
 *
 * ⚠️ RE-EXPORTED WITH `import` + `export {}`, NEVER `export … from` — see
 * `./usePlanAtOpen.ts`'s own note.
 */

import { useSyncExternalStore } from 'react';

import {
  closePlanClose,
  isPlanCloseOpen,
  openPlanClose,
  readPlanCloseOpen,
  subscribePlanClose,
  type PlanCloseOpen,
} from './planCloseStore';

export { closePlanClose, isPlanCloseOpen, openPlanClose, readPlanCloseOpen, subscribePlanClose };
export type { PlanCloseOpen };

export function usePlanCloseOpen(): PlanCloseOpen {
  return useSyncExternalStore(subscribePlanClose, readPlanCloseOpen, readPlanCloseOpen);
}
