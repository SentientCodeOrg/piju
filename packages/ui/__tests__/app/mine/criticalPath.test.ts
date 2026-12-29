/**
 * `criticalPath.ts` against `tests/fixtures/gantt-layout-cases.json` — the
 * browser half of the agreement `tests/Tasks/GanttLayoutAgreesTest.php` holds
 * up on the server half.
 *
 * ⚠️ EVERY EXPECTED VALUE BELOW CAME OUT OF `App\Services\CriticalPath`, not
 * out of a reading of it — which matters more here than anywhere else in this
 * stage, because this algorithm's obvious reading is the wrong one. "The
 * longest chain of dependencies" is what everybody means by a critical path
 * and it is not what one is; a port written from the intuition rather than
 * from the float would sail through a suite of hand-written expectations
 * because the same intuition wrote those too.
 *
 * ⚠️ THE WALK ORDER IS AN INPUT, and two cases in the fixture are the SAME
 * bars and the SAME link in two different row orders with two different
 * answers. The PHP walks `$ganttBars` in the order `timeline.blade.php`
 * built it — chart row order — while a JavaScript object always enumerates
 * integer-like keys ascending. Where two bars end on the same day and one
 * blocks the other, that difference changes who is marked, so `criticalOf()`
 * takes the order and the fixture states it.
 *
 * @see resources/js/ui/app/mine/criticalPath.ts
 * @see app/Services/CriticalPath.php
 */

import { describe, expect, it } from 'vitest';

import fixtureText from '../../../../../tests/fixtures/gantt-layout-cases.json?raw';
import { MAX_EDGES, criticalOf } from '../../../components/app/mine/criticalPath';
import type { GanttBar, GanttLink } from '../../../components/app/mine/ganttLinks';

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

/** The fixture's one non-literal shorthand — see `ganttLinks.test.ts` for why it is written out per reader. */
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
  it('carries the cases this algorithm is easiest to get wrong on', () => {
    const names = fixture.cases.map((row) => row.name);

    expect(names).toContain('a long chain that finishes early is not the critical path');
    expect(names).toContain('no links at all: whatever is due last is critical');
    expect(names).toContain('a violated edge whose blocker has negative float');
    expect(names).toContain('a finished blocker is still on the path');
    expect(names).toContain('the path just past the edge ceiling marks nothing at all');
    expect(fixture.cases.some((row) => row.order !== undefined)).toBe(true);
    expect(fixture.read_by).toContain('packages/ui/__tests__/app/mine/criticalPath.test.ts');
  });

  /** The case at the ceiling was generated FROM the constant, so it cannot pin it. This does. */
  it('was built against this MAX_EDGES, which is not MAX_ARROWS', () => {
    expect(MAX_EDGES).toBe(fixture.constants.MAX_EDGES);
    expect(MAX_EDGES).toBe(5000);
    expect(MAX_EDGES).not.toBe(fixture.constants.MAX_ARROWS);
  });
});

describe('criticalOf() answers what the PHP answered', () => {
  for (const row of fixture.cases) {
    it(row.name, () => {
      const { bars, links } = expand(row);
      // ⚠️ THE FALLBACK IS STATED HERE, not defaulted inside `criticalOf()`.
      // A case that declares no order is one where the PHP's own walk — the
      // JSON's key order — and ascending id agree; the two cases where they
      // do NOT agree carry an explicit `order`, which is why the parameter
      // exists. Writing it at the call site is the point: a reader can see
      // the claim, where a default hid it.
      const marks = criticalOf(bars, links, row.order ?? Object.keys(bars).map(Number));

      expect([...marks.tasks].sort((a, b) => a - b)).toEqual(row.expect.critical.tasks);
      expect([...marks.links].sort()).toEqual(row.expect.critical.links);
    });
  }
});

/**
 * ⚠️ THE TWO ORDER CASES, ASSERTED AGAINST EACH OTHER AS WELL AS AGAINST THE
 * PHP. Read one at a time they look like two ordinary rows; side by side they
 * are the statement that the walk order changes the answer, which is the
 * reason `criticalOf()` takes one at all. If a later change made the order
 * stop mattering, both rows would still match their own expectations and only
 * this would notice.
 */
describe('the walk order', () => {
  const tie = (order: readonly number[]): number[] => [
    ...criticalOf(
      {
        1: { start: '2026-09-01', due: '2026-09-05' },
        2: { start: '2026-09-03', due: '2026-09-05' },
        3: { start: '2026-09-01', due: '2026-09-10' },
      },
      [{ blocker: 1, blocked: 2 }],
      order
    ).tasks,
  ].sort((a, b) => a - b);

  it('changes who is marked when two bars end on the same day and one blocks the other', () => {
    expect(tie([1, 2, 3])).toEqual([1, 3]);
    expect(tie([2, 1, 3])).toEqual([3]);
    expect(tie([1, 2, 3])).not.toEqual(tie([2, 1, 3]));
  });

  /**
   * ⚠️ THIS TEST USED TO PIN A DEFAULT, AND THE DEFAULT IS GONE. `order` was
   * optional for one afternoon — the batch that wrote it could not reach its
   * consumer's files — and this asserted that omitting it equalled passing
   * ascending id. That is the shape of every escape hatch this page has paid
   * for: the hatch arrives, and a test arrives with it that pins the hatch
   * rather than the rule. What is worth keeping is the arithmetic underneath,
   * so it is asserted as what a caller with no order of its own must WRITE.
   */
  it('is ascending id for a caller that has none of its own, which is what such a caller must pass', () => {
    const bars = {
      1: { start: '2026-09-01', due: '2026-09-05' },
      2: { start: '2026-09-03', due: '2026-09-05' },
      3: { start: '2026-09-01', due: '2026-09-10' },
    };

    expect(Object.keys(bars).map(Number)).toEqual([1, 2, 3]);
    expect(tie(Object.keys(bars).map(Number))).toEqual(tie([1, 2, 3]));
  });
});

describe('criticalOf() on input the fixture does not carry', () => {
  const chain: Record<number, GanttBar> = {
    1: { start: '2026-09-01', due: '2026-09-03' },
    2: { start: '2026-09-04', due: '2026-09-06' },
    3: { start: '2026-09-07', due: '2026-09-10' },
  };
  const links: GanttLink[] = [
    { blocker: 1, blocked: 2 },
    { blocker: 2, blocked: 3 },
  ];

  it('answers sets, which is what the PHP keys its arrays for isset() to be', () => {
    const marks = criticalOf(chain, links, [1, 2, 3]);

    expect(marks.tasks.has(2)).toBe(true);
    expect(marks.tasks.has(99)).toBe(false);
    expect(marks.links.has('1:2')).toBe(true);
    expect(marks.links.has('2:1')).toBe(false);
    expect(marks.links.size).toBe(2);
  });

  it('skips an ordered id with no bar rather than inventing one', () => {
    const marks = criticalOf(chain, links, [1, 2, 3, 404]);

    expect([...marks.tasks].sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  /**
   * ⚠️ THE END OF THE PROJECT IS THE ONLY THING AN UNBLOCKED TASK MUST NOT
   * PUSH — and day zero is 1970-01-01, so a port reaching for `||` instead of
   * `??` there discards a real limit as though it were absent. It would be
   * right about every date this product has ever stored and wrong about one.
   *
   * ⚠️ AND THE FIRST VERSION OF THIS TEST DID NOT CATCH IT. Its bars put the
   * latest finish at zero AND the end of the chart at zero, so both operators
   * answered the same and a deliberate `||` mutation ran green. What is
   * needed is a limit of exactly zero while the chart ends somewhere else;
   * the fixture now carries the same bars as a case, so the PHP is held to
   * the same answer.
   */
  it('reads a computed latest finish of day zero as a real one, not as a missing one', () => {
    const marks = criticalOf(
      { 1: { start: '1969-12-28', due: '1970-01-01' }, 2: { start: '1970-01-02', due: '1970-01-02' } },
      [{ blocker: 1, blocked: 2 }],
      [1, 2]
    );

    expect([...marks.tasks].sort((a, b) => a - b)).toEqual([1, 2]);
    expect([...marks.links]).toEqual(['1:2']);
  });

  it('marks nothing when there are no bars, whatever the links say', () => {
    const marks = criticalOf({}, links, []);

    expect(marks.tasks.size).toBe(0);
    expect(marks.links.size).toBe(0);
  });
});

/**
 * ⚠️ A SUMMARY PARENT, HANDED EXACTLY WHAT `TimelineHost.tsx#mineTimelineChart()`
 * (the Tier B caller) PUTS IN `bars` FOR ONE — `tests/Tasks/GanttViewTest.php`'s
 * own `test_a_summary_parent_can_be_on_the_critical_path` was written for the
 * defect this pins and could not, once its Blade premise died, find a client
 * test that fed the walk that specific shape: a bar keyed to a task with NONE
 * of its own dates, carrying its children's borrowed span instead.
 *
 * `criticalOf()` itself has no notion of "summary" at all — from its own point
 * of view a bar is a bar — which is exactly the argument for a summary parent
 * being handed a real span rather than a pair of nulls: nothing downstream
 * needs to special-case it if the row arrives dated like any other.
 * `TimelineHost.tsx`'s `pushBand()` does that (`bars[entry.task.id] =
 * entry.dates`, where `entry.dates` became the children's span at
 * `mineTimelineDatesOfChildren()`), and its own test at
 * `resources/js/web/app/mine/__tests__/TimelineHost.test.tsx:451-461` pins
 * that `chart.bars[13]` ends up `{ start: '2026-09-10', due: '2026-09-12' }`,
 * never `{ start: null, due: null }` — the same rule `timeline.blade.php:262-265`
 * states for `$ganttBars`. Neither of those tests asks what the WALK does with
 * that bar once it has it; this does.
 */
describe('a summary parent, given its children\'s borrowed span rather than a pair of nulls', () => {
  // The parent (2) is the middle of a zero-slack chain and has no dates of its
  // own — what is here is the span its children's dates gave it, exactly the
  // shape `bars[13]` takes in `TimelineHost.test.tsx`.
  const borrowed: Record<number, GanttBar> = {
    1: { start: '2026-09-01', due: '2026-09-03' },
    2: { start: '2026-09-04', due: '2026-09-06' },
    3: { start: '2026-09-07', due: '2026-09-10' },
  };
  const links: GanttLink[] = [
    { blocker: 1, blocked: 2 },
    { blocker: 2, blocked: 3 },
  ];

  it('lands on the path — the middle of the chain is a summary and the chain still reads as one', () => {
    const marks = criticalOf(borrowed, links, [1, 2, 3]);

    expect([...marks.tasks].sort((a, b) => a - b)).toEqual([1, 2, 3]);
    expect([...marks.links].sort()).toEqual(['1:2', '2:3']);
  });

  /**
   * ⚠️ THE DEFECT ITSELF, REPRODUCED BY MUTATING THE INPUT RATHER THAN THE
   * ALGORITHM — exactly what `criticalOf()` would be walking if `TimelineHost.tsx`
   * (or `MineTimelineGrid.tsx`/`ganttLinks.ts` beside it) ever stopped
   * substituting the children's span and handed the summary row `{ start: null,
   * due: null }` instead, "which silently cut every chain running through a
   * summary in half while the arrows still drew straight through it"
   * (`tests/Tasks/GanttViewTest.php:557-562`, `CriticalPath.php`'s own history).
   *
   * `day(null)` drops row 2 before it ever reaches `ends`/`begins`, and both
   * links that touch it are then dropped with it — `!ends.has(from) ||
   * !ends.has(to)` — so task 1 loses the only thing that made it critical (it
   * no longer blocks anything the walk can see) and task 2 is gone outright.
   * Only task 3 is left marked, and for the wrong reason: not because it ends
   * a real chain, but because it is simply whatever is due last on a chart the
   * walk now sees as having no links at all. `ganttLinks.ts#plan()` does not
   * consult dates, so `1:2`/`2:3` are still drawn as arrows — the exact
   * mismatch the docblock above describes.
   *
   * This mutation was run once by hand to confirm the test above goes red
   * under it (`marks.tasks` came back `[3]`, not `[1, 2, 3]`) before this
   * permanent copy was written; it is asserted here rather than left as a
   * one-off so a real regression trips it again.
   */
  it('MUTATION, NOT SHIPPED — nulled out, the chain silently drops to one task: the defect the PHP test was written for', () => {
    const nulled: Record<number, GanttBar> = { ...borrowed, 2: { start: null, due: null } };

    const marks = criticalOf(nulled, links, [1, 2, 3]);

    expect([...marks.tasks].sort((a, b) => a - b)).toEqual([3]);
    expect([...marks.links]).toEqual([]);
  });
});
