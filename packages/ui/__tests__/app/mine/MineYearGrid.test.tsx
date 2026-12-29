/**
 * `MineYearGrid` — the year heat grid. Every `data-mine-year-*` marker gets a
 * test that renders the REAL component and asserts the selector matches at
 * least one node (`stage4a-contract.md` §4's own rule, the `cardDrag.test.tsx`/
 * `columnDrag.test.tsx` pattern); the roving keyboard (`year-grid.js`'s own
 * `shift`/`stepMonth`/`targetFor`, ported here as `targetForYearKey`) is
 * pinned both directly, pure, and through a real render — `ScheduleCalendar.
 * test.tsx`'s own split between "the arithmetic" and "what the component did
 * with the answer".
 */

import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  MineYearGrid,
  targetForYearKey,
  yearAutoFillColumns,
  type MineYear,
  type MineYearCell,
  type MineYearGridLinkOptions,
  type MineYearGridProps,
  type MineYearMonth,
} from '../../../components/app/mine/MineYearGrid';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * A real, fully-dated year — Monday-first leading padding computed from
 * actual UTC dates, the same shape `CalendarYear::build()` hands back.
 */
function buildYear(
  year: number,
  focus: string,
  todayKey = '2026-09-10',
  levels: Record<string, number> = {}
): MineYear {
  const months: MineYearMonth[] = [];

  for (let month = 1; month <= 12; month += 1) {
    const first = new Date(Date.UTC(year, month - 1, 1));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const leadingPad = (first.getUTCDay() + 6) % 7;
    const cells: Array<MineYearCell | null> = [];

    for (let i = 0; i < leadingPad; i += 1) cells.push(null);

    for (let day = 1; day <= daysInMonth; day += 1) {
      const key = `${year}-${pad2(month)}-${pad2(day)}`;

      cells.push({
        day,
        key,
        label: `${pad2(day)}/${pad2(month)}/${year}`,
        count: 0,
        level: levels[key] ?? 0,
        today: key === todayKey,
      });
    }

    months.push({ key: `${year}-${pad2(month)}`, name: MONTH_NAMES[month - 1], cells });
  }

  return { headers: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], months, total: 0, busiest: 0, focus };
}

function toDataAttrs(dataSet: Record<string, string | number> | undefined): Record<string, string | number> {
  if (dataSet === undefined) return {};

  const out: Record<string, string | number> = {};

  for (const [key, value] of Object.entries(dataSet)) {
    out['data-' + key.replace(/([A-Z])/g, '-$1').toLowerCase()] = value;
  }

  return out;
}

/**
 * ⚠️ #12's OWN TEST HARNESS FIX. `options.style` used to have nowhere to go —
 * this stub previously dropped it on the floor, the same way the REAL
 * `CalendarHost.tsx` still does (flagged in this batch's own report: that
 * file is outside this batch, and until it applies the option too, #12 has
 * no visible effect in the running app). Applying it here is what lets the
 * test below assert the style reaches the rendered node rather than merely
 * asserting a style OBJECT exists, which the contract's own §4 calls
 * worthless for this exact defect.
 */
function renderLink(href: string, content: React.ReactNode, options?: MineYearGridLinkOptions): React.ReactNode {
  return (
    <a
      href={href}
      title={options?.title}
      aria-label={options?.accessibilityLabel}
      data-testid={options?.testID}
      tabIndex={options?.tabIndex}
      onKeyDown={options?.onKeyDown}
      onFocus={options?.onFocus}
      ref={options?.refCallback}
      style={options?.style as React.CSSProperties | undefined}
      {...toDataAttrs(options?.dataSet)}
    >
      {content}
    </a>
  );
}

function baseProps(overrides: Partial<MineYearGridProps> = {}): MineYearGridProps {
  return {
    year: buildYear(2026, '2026-09-10'),
    yearLabel: '2026',
    keysHint:
      'Arrow keys move a day, Page Up and Page Down a month, Home and End the first and last day of the month.',
    describeCell: (cell) => `${cell.label} — ${cell.count} tasks`,
    hrefForDay: (cell) => `/mine?cal=day&day=${cell.key}`,
    hrefForMonth: (monthKey) => `/mine?cal=month&month=${monthKey}`,
    renderLink,
    testID: 'year-grid',
    ...overrides,
  };
}

function cell(ymd: string): HTMLElement {
  return screen.getByTestId(`year-grid-day-${ymd}`);
}

describe('markers — each gets a real render, per the contract\'s own §4', () => {
  it('data-mine-year-grid sits on the root', () => {
    const { container } = render(<MineYearGrid {...baseProps()} />);

    expect(container.querySelectorAll('[data-mine-year-grid]').length).toBeGreaterThan(0);
  });

  it('data-mine-year-day sits on every real cell, and only on real cells — 2026 is not a leap year', () => {
    const { container } = render(<MineYearGrid {...baseProps()} />);

    expect(container.querySelectorAll('[data-mine-year-day]').length).toBe(365);
  });

  it('data-level carries the cell\'s own band', () => {
    const year = buildYear(2026, '2026-09-10', '2026-09-10', { '2026-09-14': 3 });

    render(<MineYearGrid {...baseProps({ year })} />);

    expect(cell('2026-09-14').getAttribute('data-level')).toBe('3');
    expect(cell('2026-09-10').getAttribute('data-level')).toBe('0');
  });

  it('data-mine-year-today marks exactly the today cell, and no other', () => {
    const { container } = render(<MineYearGrid {...baseProps()} />);

    const marked = container.querySelectorAll('[data-mine-year-today]');

    expect(marked.length).toBe(1);
    expect(marked[0]).toBe(cell('2026-09-10'));
  });
});

describe('padding cells', () => {
  it('fills adjacent-month dates without duplicating in-month day markers', () => {
    // 1 February 2026 is a Sunday; Monday-first, that is six leading pads.
    const { container } = render(<MineYearGrid {...baseProps()} testID="grid" />);

    const pads = container.querySelectorAll('[data-testid^="grid-pad-2026-02-"]');

    expect(pads.length).toBe(14);
    expect(pads[0].textContent).toBe('26');
    expect(pads[13].textContent).toBe('8');

    for (const pad of Array.from(pads)) {
      expect(pad.hasAttribute('data-mine-year-day')).toBe(false);
      expect(pad.getAttribute('tabindex')).toBe('-1');
      expect(pad.hasAttribute('data-mine-year-outside')).toBe(true);
    }
  });
});

/**
 * ⚠️ B2 REGRESSION. `.tasks-year` is real CSS Grid, which RN has no route
 * to; the wrapping flex row this file approximates it with treats every
 * WRAPPED LINE as its own `flex-grow` pool, so November and December —
 * alone on the year's last line — absorbed all of that line's width
 * between the two of them instead of a fifth each, stretching their whole
 * container and, with it, every one of their `width: calc(100% / 7)` day
 * cells. `flexGrow: 0` is the fix; this asserts every month section
 * carries the SAME flex-grow, full row or not, rather than merely
 * re-reading `styles.monthSection`'s own declaration (a style object
 * existing proves nothing — the contract's own §4, and #12 in this same
 * file, already caught that shape once).
 */
describe('month containers', () => {
  it('B2 — every month section has the same flexGrow, whether it shares a full row of five or is alone on the last one', () => {
    render(<MineYearGrid {...baseProps()} testID="grid" />);

    const january = screen.getByTestId('grid-month-2026-01');
    const november = screen.getByTestId('grid-month-2026-11');
    const december = screen.getByTestId('grid-month-2026-12');

    expect(january.style.flexGrow).toBe('0');
    expect(november.style.flexGrow).toBe(january.style.flexGrow);
    expect(december.style.flexGrow).toBe(january.style.flexGrow);
  });
});

describe('month headings', () => {
  it('links to the month, and carries the year as a visually-hidden suffix', () => {
    render(<MineYearGrid {...baseProps()} />);

    const link = screen.getByTestId('year-grid-month-link-2026-09');

    expect(link.getAttribute('href')).toBe('/mine?cal=month&month=2026-09');
    expect(link.textContent).toBe('September 2026');
  });

  /**
   * ⚠️ B3 REGRESSION. `month.name` draws inside a real `<a href>` with no
   * `color` of its own, so it inherited the browser's default link blue —
   * `.tasks-year-name a { color: inherit }` (`app.css:22573`) is Blade's fix
   * for the identical anchor and the CSS tier cannot see it here. The fix is
   * an explicit `color` on the INNER text node (`styles.monthNameText`, the
   * same trick `styles.dayText` already uses for the day number), so this
   * asserts the value actually reaches that node rather than merely
   * existing in a style object nothing reads — the exact failure shape #12
   * already caught once in this file.
   */
  it('B3 — the month name text carries an explicit, non-link colour, so it does not inherit the anchor\'s default blue', () => {
    render(<MineYearGrid {...baseProps()} />);

    const link = screen.getByTestId('year-grid-month-link-2026-09');
    const name = link.querySelector('span') ?? link;

    expect(name.style.color).not.toBe('');
    expect(name.style.color.toLowerCase()).not.toMatch(/blue/);
  });
});

describe('day cells', () => {
  it('links to the day, and carries the resolved description as both aria-label and a plain title (never uk-tooltip)', () => {
    render(<MineYearGrid {...baseProps()} />);

    const day = cell('2026-09-10');

    expect(day.getAttribute('href')).toBe('/mine?cal=day&day=2026-09-10');
    expect(day.getAttribute('aria-label')).toBe('10/09/2026 — 0 tasks');
    expect(day.getAttribute('title')).toBe('10/09/2026 — 0 tasks');
    expect(day.textContent).toBe('10');
  });

  /**
   * ⚠️ #12's OWN TEST. A style OBJECT existing proves nothing — the contract's
   * own §4 says so for this exact defect, since `styles.day` was declared and
   * dead for this reason before the fix. This asserts the style reaches the
   * REAL RENDERED NODE through `renderLink`'s new `style` option, the same way
   * `describeCell`/`hrefForDay` already do through the options this file has
   * always had.
   */
  it('#12 — the cell\'s own geometry (1/7 width, square aspect-ratio, radius) reaches the rendered anchor, matching styles.dow/styles.pad\'s own 1/7 width exactly', () => {
    render(<MineYearGrid {...baseProps()} />);

    const day = cell('2026-09-10');

    expect(day.style.width).toBe(`${100 / 7}%`);
    // jsdom normalises a bare `1` to `'1 / 1'` on read-back.
    expect(day.style.aspectRatio).toBe('1 / 1');
    expect(day.style.borderRadius).toBe('3px');
    expect(day.style.alignItems).toBe('center');
    expect(day.style.justifyContent).toBe('center');
    // No inline background — #12's fix leaves the fill to app.css's own
    // `[data-mine-year-day]`/`[data-level="N"]` twins, which an inline value
    // here would silently defeat regardless of their specificity.
    expect(day.style.backgroundColor).toBe('');
  });

  it('#12 — every real day cell gets the SAME geometry, not only the one under focus', () => {
    render(<MineYearGrid {...baseProps()} />);

    expect(cell('2026-01-01').style.width).toBe(`${100 / 7}%`);
    expect(cell('2026-12-31').style.width).toBe(`${100 / 7}%`);
  });
});

describe('the roving tab stop', () => {
  it('starts on year.focus, and it is the only cell in the tab order', () => {
    const { container } = render(<MineYearGrid {...baseProps()} />);

    const tabbable = container.querySelectorAll('[data-mine-year-day][tabindex="0"]');

    expect(tabbable.length).toBe(1);
    expect(tabbable[0]).toBe(cell('2026-09-10'));
    expect(cell('2026-09-01').getAttribute('tabindex')).toBe('-1');
  });

  it('moves with ArrowRight/ArrowLeft, one day, and takes the DOM focus with it', () => {
    render(<MineYearGrid {...baseProps()} />);

    fireEvent.keyDown(cell('2026-09-10'), { key: 'ArrowRight' });

    expect(document.activeElement).toBe(cell('2026-09-11'));
    expect(cell('2026-09-11').getAttribute('tabindex')).toBe('0');
    expect(cell('2026-09-10').getAttribute('tabindex')).toBe('-1');

    fireEvent.keyDown(cell('2026-09-11'), { key: 'ArrowLeft' });

    expect(document.activeElement).toBe(cell('2026-09-10'));
  });

  it('moves a week with ArrowUp/ArrowDown, crossing a month boundary', () => {
    render(<MineYearGrid {...baseProps({ year: buildYear(2026, '2026-09-03') })} />);

    // 3 September minus seven days is 27 August — a different month's grid.
    fireEvent.keyDown(cell('2026-09-03'), { key: 'ArrowUp' });

    expect(document.activeElement).toBe(cell('2026-08-27'));
  });

  it('Home/End land on the first and last day of the SAME month, not the week', () => {
    render(<MineYearGrid {...baseProps({ year: buildYear(2026, '2026-09-14') })} />);

    fireEvent.keyDown(cell('2026-09-14'), { key: 'End' });
    expect(document.activeElement).toBe(cell('2026-09-30'));

    fireEvent.keyDown(cell('2026-09-30'), { key: 'Home' });
    expect(document.activeElement).toBe(cell('2026-09-01'));
  });

  it('PageUp/PageDown move a month, clamped to its own length', () => {
    // 31 March, one page up: February 2026 has 28 days, so it clamps there
    // rather than letting `Date` roll the 31st of February into March.
    render(<MineYearGrid {...baseProps({ year: buildYear(2026, '2026-03-31') })} />);

    fireEvent.keyDown(cell('2026-03-31'), { key: 'PageUp' });

    expect(document.activeElement).toBe(cell('2026-02-28'));
  });

  it('a target outside this year is simply not moved to — the grid clamps to itself', () => {
    render(<MineYearGrid {...baseProps({ year: buildYear(2026, '2026-01-01') })} />);

    // A real focus first, so "stays exactly where it was" is a claim about
    // something, not about jsdom's own default (`document.body`). A raw
    // `.focus()` call, not `fireEvent.focus` — the latter dispatches the
    // event React listens for but never calls the real DOM `.focus()`
    // method, so `document.activeElement` itself would not move at all.
    cell('2026-01-01').focus();
    fireEvent.keyDown(cell('2026-01-01'), { key: 'ArrowLeft' });

    // 31 December of the PREVIOUS year does not exist in this grid: focus
    // stays exactly where it was.
    expect(document.activeElement).toBe(cell('2026-01-01'));
    expect(cell('2026-01-01').getAttribute('tabindex')).toBe('0');
  });

  it('a click (or any focus) claims the roving tab stop too — year-grid.js\'s own rove()', () => {
    render(<MineYearGrid {...baseProps()} />);

    // `fireEvent.focus`, not a raw `.focus()` call: RTL's `fireEvent` wraps
    // the dispatch in `act()`, which is what flushes the resulting state
    // update before the assertions below run. A bare `element.focus()` fires
    // the same `focusin` (checked directly against jsdom), but leaves
    // React's own update queued rather than flushed.
    fireEvent.focus(cell('2026-01-05'));

    expect(cell('2026-01-05').getAttribute('tabindex')).toBe('0');
    expect(cell('2026-09-10').getAttribute('tabindex')).toBe('-1');
  });

  it('a modifier key is left for the browser, exactly as year-grid.js leaves Alt+Left for Back', () => {
    render(<MineYearGrid {...baseProps()} />);

    fireEvent.keyDown(cell('2026-09-10'), { key: 'ArrowRight', altKey: true });

    expect(document.activeElement).not.toBe(cell('2026-09-11'));
    expect(cell('2026-09-10').getAttribute('tabindex')).toBe('0');
  });

  it('a key the grid does not answer leaves the tab stop untouched', () => {
    render(<MineYearGrid {...baseProps()} />);

    fireEvent.keyDown(cell('2026-09-10'), { key: 'a' });

    expect(cell('2026-09-10').getAttribute('tabindex')).toBe('0');
  });

  it('reseeds the roving focus when the year itself changes underneath it (prev/next year)', () => {
    const { rerender } = render(<MineYearGrid {...baseProps({ year: buildYear(2026, '2026-09-10') })} />);

    fireEvent.keyDown(cell('2026-09-10'), { key: 'ArrowRight' });
    expect(cell('2026-09-11').getAttribute('tabindex')).toBe('0');

    rerender(<MineYearGrid {...baseProps({ year: buildYear(2027, '2027-01-01') })} />);

    expect(screen.getByTestId('year-grid-day-2027-01-01').getAttribute('tabindex')).toBe('0');
  });
});

/**
 * `autoFill` — calendar-scroll plan, step 6, §7 Y as amended. Additive: a
 * caller that omits the prop (desktop, until its own step 12) gets EXACTLY
 * today's month width, unchanged.
 */
describe('autoFill — step 6', () => {
  it('is unset by default, keeping the original 210px reference width', () => {
    render(<MineYearGrid {...baseProps()} testID="grid" />);

    const january = screen.getByTestId('grid-month-2026-01');

    expect(january.style.flexBasis).toBe('210px');
    expect(january.style.width).toBe('210px');
  });

  it('widens the reference width when true, every month the same, still flexGrow 0', () => {
    render(<MineYearGrid {...baseProps({ autoFill: true })} testID="grid" />);

    const january = screen.getByTestId('grid-month-2026-01');
    const december = screen.getByTestId('grid-month-2026-12');

    expect(january.style.flexBasis).toBe('330px');
    expect(january.style.width).toBe('330px');
    expect(december.style.flexBasis).toBe(january.style.flexBasis);
    expect(january.style.flexGrow).toBe('0');
  });
});

/**
 * `yearAutoFillColumns` — the pure arithmetic `autoFill`'s 330px reference
 * width reflows against, pinned directly (jsdom has no layout engine to
 * measure the real flex row through, the same reason `targetForYearKey`
 * above is pinned this way rather than through a rendered width). 1-up on a
 * phone, 2-up at both the plan's own original ~900/~1000px target and 3-4-up
 * from roughly 1200-1600px — calendar-scroll plan step 6, §7 Y as amended.
 */
describe('yearAutoFillColumns — the pure arithmetic, pinned directly', () => {
  it('is 1 at 390px (a phone) and 1000px (a docked-panel calendar) shows 2', () => {
    expect(yearAutoFillColumns(390)).toBe(1);
    expect(yearAutoFillColumns(1000)).toBe(2);
  });

  it('still answers 2 near the plan\'s own original ~900px target, and reaches 3-4 on a wide screen', () => {
    expect(yearAutoFillColumns(900)).toBe(2);
    expect(yearAutoFillColumns(1200)).toBe(3);
    expect(yearAutoFillColumns(1440)).toBe(4);
    expect(yearAutoFillColumns(1800)).toBe(4);
    expect(yearAutoFillColumns(2200)).toBe(6);
    expect(yearAutoFillColumns(3000)).toBe(6);
  });

  it('never answers less than 1, however narrow', () => {
    expect(yearAutoFillColumns(0)).toBe(1);
    expect(yearAutoFillColumns(50)).toBe(1);
  });
});

describe('onEdge — a keyboard move outside this year, step 6', () => {
  it('calls onEdge with the target ymd when the move crosses out of this year, and does not move focus itself', () => {
    const onEdge = vi.fn();

    render(<MineYearGrid {...baseProps({ year: buildYear(2026, '2026-01-01'), onEdge })} />);

    cell('2026-01-01').focus();
    fireEvent.keyDown(cell('2026-01-01'), { key: 'ArrowLeft' });

    expect(onEdge).toHaveBeenCalledWith('2025-12-31');
    expect(document.activeElement).toBe(cell('2026-01-01'));
  });

  it('is never called for a move that lands inside this year', () => {
    const onEdge = vi.fn();

    render(<MineYearGrid {...baseProps({ onEdge })} />);

    fireEvent.keyDown(cell('2026-09-10'), { key: 'ArrowRight' });

    expect(onEdge).not.toHaveBeenCalled();
  });

  it('absent (the default) is a silent no-op — today\'s own behaviour, unchanged', () => {
    render(<MineYearGrid {...baseProps({ year: buildYear(2026, '2026-01-01') })} />);

    cell('2026-01-01').focus();

    expect(() => fireEvent.keyDown(cell('2026-01-01'), { key: 'ArrowLeft' })).not.toThrow();
  });
});

describe('data-mine-year-day carries the cell\'s own Y-m-d as its VALUE — step 6', () => {
  it('so calendarPages.ts\'s own anchor can read it the same way it reads data-mine-cal-day', () => {
    render(<MineYearGrid {...baseProps()} />);

    expect(cell('2026-09-10').getAttribute('data-mine-year-day')).toBe('2026-09-10');
  });
});

describe('targetForYearKey — the pure calculator, pinned directly', () => {
  it('moves a day, a week, and answers Home/End against the month', () => {
    expect(targetForYearKey('2026-09-10', 'ArrowRight')).toBe('2026-09-11');
    expect(targetForYearKey('2026-09-10', 'ArrowLeft')).toBe('2026-09-09');
    expect(targetForYearKey('2026-09-10', 'ArrowDown')).toBe('2026-09-17');
    expect(targetForYearKey('2026-09-10', 'ArrowUp')).toBe('2026-09-03');
    expect(targetForYearKey('2026-09-14', 'Home')).toBe('2026-09-01');
    expect(targetForYearKey('2026-09-14', 'End')).toBe('2026-09-30');
  });

  it('steps a month and clamps to its length, both directions', () => {
    expect(targetForYearKey('2026-03-31', 'PageUp')).toBe('2026-02-28');
    expect(targetForYearKey('2026-01-31', 'PageDown')).toBe('2026-02-28');
  });

  it('answers null for an unrecognised key or an unparsable date', () => {
    expect(targetForYearKey('2026-09-10', 'a')).toBeNull();
    expect(targetForYearKey('not-a-date', 'ArrowRight')).toBeNull();
    // 30 February does not exist — a `Date` built from it rolls to 2 March,
    // which must never be trusted as this STRING's own arithmetic.
    expect(targetForYearKey('2026-02-30', 'ArrowRight')).toBeNull();
  });
});

it('keeps the year grid free of footer explanations', () => {
  render(<MineYearGrid {...baseProps()} />);
  expect(screen.queryByTestId('year-grid-scale')).toBeNull();
  expect(screen.queryByTestId('year-grid-empty')).toBeNull();
});
