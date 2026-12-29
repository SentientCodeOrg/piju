/**
 * The React-facing half of the plan-with-ai store: `usePlanWithAiOpen`.
 *
 * ⚠️ RE-EXPORTED WITH `import` + `export {}`, NEVER `export … from` —
 * `EveryViteEntryExistsTest`'s module-graph walker's edge regex is anchored
 * on `^import`.
 */

import { useSyncExternalStore } from 'react';

import {
  closePlanWithAi,
  isPlanWithAiOpen,
  openPlanWithAi,
  readPlanWithAiOpen,
  subscribePlanWithAi,
  type PlanWithAiOpen,
} from './openStore';

export {
  closePlanWithAi,
  isPlanWithAiOpen,
  openPlanWithAi,
  readPlanWithAiOpen,
  subscribePlanWithAi,
};
export type { PlanWithAiOpen };

export function usePlanWithAiOpen(): PlanWithAiOpen {
  return useSyncExternalStore(subscribePlanWithAi, readPlanWithAiOpen, readPlanWithAiOpen);
}
