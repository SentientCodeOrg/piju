/**
 * `usePlanHeadLinks.ts` — `/plan`'s own hrefs, rebuilt without Laravel's
 * `route()` helper. `/plan` carries no path segments (`routes/app.php:466-468`),
 * so every case here is a query string.
 */

import { afterEach, describe, expect, it } from 'vitest';

import { planDayHref, planLensClearHref, planTodayHref } from '../usePlanHeadLinks';

describe('planDayHref', () => {
  it('carries just the day when nothing is narrowed', () => {
    expect(planDayHref('2026-09-16', {})).toBe('/plan?day=2026-09-16');
  });

  it('carries the workspace lens forward, exactly as Blade’s `+ $lensQuery` does', () => {
    expect(planDayHref('2026-09-16', { workspace: 7 })).toBe('/plan?day=2026-09-16&workspace=7');
  });
});

describe('planTodayHref', () => {
  it('carries no `day` at all when nothing is narrowed — `route(\'app.plan\', [])`', () => {
    expect(planTodayHref({})).toBe('/plan');
  });

  it('still carries the workspace lens', () => {
    expect(planTodayHref({ workspace: 3 })).toBe('/plan?workspace=3');
  });
});

// Fix batch C — finding C6: this used to `params.set('day', shownDay)`
// unconditionally and build a fresh `URLSearchParams` from nothing, which
// (1) invented a `day=` param on a bare `/plan` visit where the address has
// none, and (2) dropped any OTHER param the URL might carry — the opposite
// of `workspace-lens.blade.php:38-47`'s own `$lensClear`, "every current
// query param except `workspace`, plus `workspace=all`". This now reads
// `window.location.search` instead of taking a `shownDay` argument at all.
describe('planLensClearHref', () => {
  afterEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('preserves the URL\'s own params and adds workspace=all', () => {
    window.history.pushState({}, '', '/plan?day=2026-09-16&foo=bar');

    expect(planLensClearHref()).toBe('/plan?day=2026-09-16&foo=bar&workspace=all');
  });

  it('omits day entirely when the current URL carries none — never invents one', () => {
    window.history.pushState({}, '', '/plan');

    expect(planLensClearHref()).toBe('/plan?workspace=all');
  });

  it('overwrites an existing workspace value with all, rather than appending a second one', () => {
    window.history.pushState({}, '', '/plan?day=2026-09-16&workspace=7');

    const href = planLensClearHref();

    expect(href).toBe('/plan?day=2026-09-16&workspace=all');
    expect(href.match(/workspace=/g)).toHaveLength(1);
  });

  // ⚠️ PROVING THE FIX FAILS WITHOUT IT — revert `usePlanHeadLinks.ts`'s
  // `planLensClearHref()` to its pre-fix body (`params.set('day', shownDay)`
  // unconditionally, no `window.location.search` read) and re-run this
  // file: the "omits day entirely" case above goes red first (a bare
  // `/plan` would need a `shownDay` argument this function no longer takes
  // to even compile), and the "preserves the URL's own params" case drops
  // `foo=bar` — both fail. Restored afterwards — confirmed passing again.
});
