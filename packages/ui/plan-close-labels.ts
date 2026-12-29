/**
 * The day/week close drawers' own words, read key by key with `:name`
 * placeholders filled — `taskDetailT`'s own pattern (`task-detail-labels.ts`),
 * repeated here for `PlanCloseWords`/`PlanWeekOpenWords`/`PlanWeekCloseWords`
 * and the sentences `PlanCloseHost.tsx`/`PlanWeekHost.tsx` compose with
 * `t()` on the web. A miss answers the key, never a fallback argument.
 *
 * Tier A: pure, no DOM, no transport.
 */

import { planCloseStrings } from './generated/plan-close';

export function planCloseT(locale: string): (key: string, params?: Record<string, string | number>) => string {
  return (key, params = {}) => Object.entries(params).reduce(
    (line, [name, value]) => line.replaceAll(`:${name}`, String(value)),
    planCloseStrings[locale]?.[key] ?? key,
  );
}
