/**
 * `ganttLinks.ts` against `tests/fixtures/gantt-layout-cases.json` — the
 * browser half of the agreement `tests/Tasks/GanttLayoutAgreesTest.php` holds
 * up on the server half.
 *
 * ⚠️ THE FIXTURE'S EXPECTED VALUES CAME OUT OF THE PHP, NOT OUT OF A READING
 * OF IT. That is what makes this a check on the port rather than a check on
 * whoever wrote the port: a misread rule produces a different answer here
 * than `App\Services\GanttLinks` produced there, and this file says so. A
 * failure is never "update the expectation" — either the PHP moved on purpose
 * (regenerate the fixture, then follow it here) or the TypeScript drifted,
 * which is the finding.
 *
 * ⚠️ AND THE FIXTURE IS LOADED AS TEXT, deliberately. `?raw` is a string
 * `vite/client` already types, where `import`ing the `.json` would need
 * `resolveJsonModule` in a `tsconfig.json` this file does not own — and a
 * fixture read as bytes and parsed is also the same thing the PHP side does,
 * which is the point.
 *
 * @see resources/js/ui/app/mine/ganttLinks.ts
 * @see app/Services/GanttLinks.php
 */

import { describe, expect, it } from 'vitest';

import fixtureText from '../../../../../tests/fixtures/gantt-layout-cases.json?raw';
import { MAX_ARROWS, type GanttBar, type GanttLink, plan, violates } from '../../../components/app/mine/ganttLinks';

interface FixtureBar {
  start: string | null;
  due: string | null;
}

interface FixtureRepeat {
  times: number;
  step: number;
  blocker: { id: number } & FixtureBar;
  blocked: { id: number } & FixtureBar;
}

interface FixtureCase {
  name: string;
  why: string;
  bars: Record<string, FixtureBar>;
  links: GanttLink[];
  order?: number[];
  repeat?: FixtureRepeat;
  expect: {
    arrows: { from: number; to: number; violated: boolean }[];
    more: { id: number; count: number }[];
    critical: { tasks: number[]; links: string[] };
  };
}

interface Fixture {
  read_by: string[];
  constants: { MAX_ARROWS: number; MAX_EDGES: number };
  cases: FixtureCase[];
}

const fixture = JSON.parse(fixtureText) as Fixture;

/**
 * The fixture's one non-literal shorthand, expanded.
 *
 * ⚠️ WRITTEN OUT ONCE PER READER ON PURPOSE, and this is not the duplication
 * this stage exists to undo. Five thousand identical links written out is a
 * fixture nobody can open; an expander that disagreed with the PHP's would
 * hand this side DIFFERENT inputs, and the expected values — which came from
 * the PHP — would then not match. A divergent expander fails loudly; it
 * cannot hide.
 */
function expand(row: FixtureCase): { bars: Record<number, GanttBar>; links: GanttLink[] } {
  const bars: Record<number, GanttBar> = {};

  for (const [id, bar] of Object.entries(row.bars)) {
    bars[Number(id)] = { start: bar.start ?? null, due: bar.due ?? null };
  }

  const links: GanttLink[] = [...row.links];
  const repeat = row.repeat;

  if (repeat !== undefined) {
    for (let i = 0; i < repeat.times; i++) {
      const blocker = repeat.blocker.id + i * repeat.step;
      const blocked = repeat.blocked.id + i * repeat.step;

      bars[blocker] = { start: repeat.blocker.start, due: repeat.blocker.due };
      bars[blocked] = { start: repeat.blocked.start, due: repeat.blocked.due };
      links.push({ blocker, blocked });
    }
  }

  return { bars, links };
}

describe('the fixture', () => {
  it('has cases to agree about — an empty one would make every check below pass', () => {
    expect(fixture.cases.length).toBeGreaterThanOrEqual(20);
    expect(fixture.cases.some((row) => row.expect.arrows.length > 0)).toBe(true);
    expect(fixture.cases.some((row) => row.expect.more.length > 0)).toBe(true);
    expect(fixture.read_by).toContain('packages/ui/__tests__/app/mine/ganttLinks.test.ts');
  });

  /**
   * ⚠️ THE CEILING CANNOT PROVE ITSELF FROM ITS OWN CASES. The case sitting
   * at MAX_ARROWS was generated FROM the constant, so halving it on both
   * sides would move the case with it and still pass. The number is stated in
   * the fixture and read back here, and by the PHP against its own constant.
   */
  it('was built against this MAX_ARROWS', () => {
    expect(MAX_ARROWS).toBe(fixture.constants.MAX_ARROWS);
    expect(MAX_ARROWS).toBe(300);
  });
});

describe('plan() answers what the PHP answered', () => {
  for (const row of fixture.cases) {
    it(row.name, () => {
      const { bars, links } = expand(row);
      const answer = plan(bars, links);

      expect(answer.arrows).toEqual(row.expect.arrows);

      // ⚠️ A LIST, AND THE ORDER IS PART OF THE CLAIM. The PHP `ksort()`s
      // `more`; a JavaScript object enumerates integer-like keys ascending
      // whatever order they went in. The two agree — this is where that is
      // asserted rather than assumed.
      const more = Object.entries(answer.more).map(([id, count]) => ({ id: Number(id), count }));

      expect(more).toEqual(row.expect.more);
    });
  }
});

/**
 * The surface the fixture cannot reach: `violates()` is public in the PHP and
 * has its own tests there, and the cases only ever see it through an arrow.
 */
describe('violates()', () => {
  it('is true when the blocker ends ON the day its dependant starts', () => {
    expect(violates({ start: '2026-09-01', due: '2026-09-05' }, { start: '2026-09-05', due: '2026-09-09' })).toBe(true);
    expect(violates({ start: '2026-09-01', due: '2026-09-04' }, { start: '2026-09-05', due: '2026-09-09' })).toBe(false);
  });

  it('reads a one-date task as a moment at that date, from whichever end it has', () => {
    expect(violates({ start: null, due: '2026-09-05' }, { start: null, due: '2026-09-05' })).toBe(true);
    expect(violates({ start: null, due: '2026-09-04' }, { start: '2026-09-05', due: null })).toBe(false);
  });

  it('cannot be contradicted by an end with no dates at all', () => {
    expect(violates({ start: null, due: null }, { start: '2026-09-05', due: '2026-09-09' })).toBe(false);
    expect(violates({ start: '2026-09-05', due: '2026-09-09' }, { start: null, due: null })).toBe(false);
  });

  /**
   * ⚠️ ACROSS A YEAR AND A MONTH BOUNDARY, because the PHP compares these as
   * STRINGS and so does this — `Y-m-d` sorts lexicographically exactly as it
   * sorts chronologically, and a port that reached for `Date` here would be a
   * second reading of the same dates.
   */
  it('compares whole dates, not day numbers', () => {
    expect(violates({ start: null, due: '2026-12-31' }, { start: '2027-01-01', due: null })).toBe(false);
    expect(violates({ start: null, due: '2027-01-01' }, { start: '2026-12-31', due: null })).toBe(true);
    expect(violates({ start: null, due: '2026-09-09' }, { start: '2026-09-10', due: null })).toBe(false);
  });
});

describe('plan() on input the fixture does not carry', () => {
  const bars: Record<number, GanttBar> = {
    1: { start: '2026-09-01', due: '2026-09-03' },
    2: { start: '2026-09-05', due: '2026-09-08' },
  };

  it('treats a missing bar and a bar explicitly absent from the map the same way', () => {
    expect(plan(bars, [{ blocker: 1, blocked: 7 }])).toEqual({ arrows: [], more: { 1: 1 } });
  });

  /**
   * The PHP's own `(int) ($link['blocker'] ?? 0)`. A link end that is not a
   * whole number is not an id, and an id below 1 is refused outright — never
   * drawn, never counted.
   */
  it('refuses a link end that is not a whole positive id', () => {
    expect(plan(bars, [{ blocker: 1.9, blocked: 2 }])).toEqual({ arrows: [{ from: 1, to: 2, violated: false }], more: {} });
    expect(plan(bars, [{ blocker: Number.NaN, blocked: 2 }])).toEqual({ arrows: [], more: {} });
    expect(plan(bars, [{ blocker: 0, blocked: 2 }])).toEqual({ arrows: [], more: {} });
    expect(plan(bars, [{ blocker: -3, blocked: 2 }])).toEqual({ arrows: [], more: {} });
  });

  it('counts an off-chart edge against one end only, and the same bar twice for two of them', () => {
    expect(plan(bars, [{ blocker: 1, blocked: 7 }, { blocker: 1, blocked: 8 }]).more).toEqual({ 1: 2 });
    expect(plan(bars, [{ blocker: 7, blocked: 8 }]).more).toEqual({});
  });
});
