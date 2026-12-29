/**
 * 3f of `dev-docs/2026-09-23-desktop-board-views.md`: the timeline, for a
 * space and for My tasks — the web's Tier A chart laid out by the web's own
 * `timelineChart.ts`, its window by `mineTimelineWindow()`, its arrows and
 * critical path by `plan()`/`criticalOf()` over core's `dependencies`, and
 * its drag the web's engine whose `send` is one queued `task.schedule`.
 *
 * ⚠️ THE REAL ENGINE, DRIVEN BY POINTER EVENTS — the grid and its first day
 * column are given boxes (jsdom has no layout), and every other number is the
 * chart's own: the column width is the zoom's default rung.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { DesktopWork, MINE_BOARD_TOOLBAR_KEY, MINE_VIEW_KEY } from '../../screens/DesktopWork';
import { entries as queueEntries } from '@piju/core/store/queue';
import { readMark, writeMark } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import { GALA } from '@piju/core/view/__tests__/world';
import { MINE_TIMELINE_ZOOM_DEFAULT_STEP, mineTimelineWidthAt } from '../../../../../resources/js/web/app/mine/useMineTimelineZoom';
import { localDb, TODAY } from './fixture';

/** A space page records its visit as `space.visit`; these tests count only the commands their gestures queue. */
const entries = async (...args: Parameters<typeof queueEntries>) => (await queueEntries(...args)).filter((entry) => entry.type !== 'space.visit');

/** Where the chart's first day column starts, from the grid's own left edge. */
const FROZEN = 100;
const realRect = Element.prototype.getBoundingClientRect;

beforeEach(() => {
  try { window.localStorage.clear(); } catch { /* none */ }
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const left = this.hasAttribute('data-mine-timeline-calendar') ? FROZEN : 0;
    return { left, right: left + 30, top: 0, bottom: 10, width: 30, height: 10, x: left, y: 0, toJSON: () => null } as DOMRect;
  };
  (Element.prototype as unknown as { setPointerCapture: () => void }).setPointerCapture = () => undefined;
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
});

const writes = async (db: Db) => (await entries(db)).map(entry => [entry.type, entry.args]);
const bar = (id: number): HTMLElement => document.querySelector(`[data-mine-timeline-bar][data-task-id="${id}"]`) as HTMLElement;
const headings = (): string[] => [...document.querySelectorAll('[data-testid^="mine-timeline-heading-"]:not([data-testid$="-note"])')].map(node => node.textContent ?? '');

function pointer(type: string, x: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 5, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  return event;
}

async function openGala(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
  await screen.findByTestId('mine-toolbar');
}

async function openGalaTimeline(): Promise<void> {
  await openGala();
  fireEvent.click(await screen.findByTestId('view-switch-timeline'));
  await screen.findByTestId('mine-timeline');
}

describe('the timeline in the view switch', () => {
  it('draws a space as its chart, banded by section, and remembers the view on this device', async () => {
    const db = await localDb();
    // The hall's sub-tasks on the board — a board's branches are its own (`inSpace($board)`); the piano has a date, the caretaker none.
    await db.run("update tasks set start_date = '2026-09-05', due_date = '2026-09-06' where tenant_id = ? and id = 8", [GALA]);
    // The hall blocks its own sub-task: the arrow's far end is a child row, and its start date is the store's.
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?, 3, 8, 1)', [GALA]);
    await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, 8, 10, null, 'a', 1, 1), (?, 9, 10, null, 'b', 1, 1)", [GALA, GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaTimeline();

    expect(screen.getByTestId('view-switch-timeline').classList.contains('active')).toBe(true);
    // Gala's bands: no section first (the running order), then To do, Doing and Done — a section with nothing dated draws none.
    await waitFor(() => expect(bar(1)).not.toBeNull());
    for (const id of [1, 2, 3, 4, 5, 6, 12]) expect(bar(id)).not.toBeNull();
    // The projector has no date: it is the pile under the chart, never a bar.
    expect(bar(7)).toBeNull();
    expect(screen.getByTestId('mine-timeline-undated').textContent).toContain('Find a spare projector');
    // A dated sub-task is a bar under its parent; one with no date joins the pile. The chart's words are the lang file's.
    expect(bar(8)).not.toBeNull();
    const order = [...document.querySelectorAll<HTMLElement>('[data-mine-timeline-bar]')].map(node => Number(node.dataset.taskId));
    expect(order.indexOf(8)).toBe(order.indexOf(3) + 1);
    expect(screen.getByTestId('mine-timeline-undated').textContent).toContain('Ring the caretaker about keys');
    expect(bar(8).getAttribute('data-start')).toBe('2026-09-05');
    expect(document.querySelector('[data-gantt-arrow="3:8"]')?.getAttribute('data-violated')).toBe('1');
    expect(document.body.textContent).toContain('No due date');
    // The view tool in the toolbar's slot — the web's zoom pair, detail and critical switches.
    const slot = screen.getByTestId('mine-view-tool-slot');
    expect(slot.querySelector('[data-testid="mine-timeline-zoom-in"]')?.getAttribute('aria-label')).toBe('Wider days');
    expect(slot.querySelector('[data-testid="mine-timeline-critical"]')).not.toBeNull();
    await waitFor(async () => expect(JSON.parse(await readMark(db, 'mine_view') ?? '{}')[`${GALA}:10`]).toBe('timeline'));
  });

  it('spans its window over the board\'s branches below the drawn ones, and badges what is folded there', async () => {
    const db = await localDb();
    const task = (id: number, parent: number, due: string) => db.run(
      `insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, due_date, priority) values (?, ?, 10, ?, ?, 'task', ?, 'medium')`,
      [GALA, id, parent, `Deep ${id}`, due]);
    await db.run("update tasks set due_date = '2026-09-06' where tenant_id = ? and id = 8", [GALA]);
    await task(20, 8, '2026-10-20');
    // Another board's branch: `inSpace($board)` leaves it out of this window.
    await task(21, 8, '2026-12-01');
    await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, 8, 10, null, 'a', 1, 1), (?, 20, 10, null, 'b', 1, 1), (?, 21, 12, null, 'a', 1, 1)", [GALA, GALA, GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaTimeline();
    await waitFor(() => expect(bar(8)).not.toBeNull());

    // 17 Aug (three days before the 20th) to 23 Oct (three after the 20th): 68 days, one column each.
    expect(screen.getByTestId('mine-timeline-ruler').children).toHaveLength(68);
    // The grandchild is not drawn; its parent says one more is inside.
    expect(bar(20)).toBeNull();
    expect(screen.getByTestId('mine-timeline-name-8-deeper').textContent).toContain('1');
  });

  it('draws My tasks as its chart: the reader\'s own bands, then what is assigned to them', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(document.querySelector('[data-rail-link][data-nav-key="mine"]') as HTMLElement);
    fireEvent.click(await screen.findByTestId('view-switch-timeline'));
    await screen.findByTestId('mine-timeline');

    // The running order is Gala's, assigned to the reader: the last band. Studio's approval has no date.
    await waitFor(() => expect(bar(6)).not.toBeNull());
    expect(headings().at(-1)).toContain('Assigned to me');
    expect(screen.getByTestId('mine-timeline-undated').textContent).toContain('Sign off the seating plan');
    await waitFor(async () => expect(JSON.parse(await readMark(db, 'mine_view') ?? '{}').mine).toBe('timeline'));
  });

  it('draws no group picker on the timeline or the calendar, and bands by section whatever a stored grouping says', async () => {
    const db = await localDb();
    // A grouping this timeline's own toolbar entry carries from before — the chart still bands by section.
    await writeMark(db, MINE_BOARD_TOOLBAR_KEY, JSON.stringify({ [`timeline:${GALA}:10`]: { group: 'priority' } }));
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGala();
    // The list draws it — `GroupPicker.tsx`'s gate is list and board.
    expect(screen.getByTestId('mine-group-trigger')).not.toBeNull();

    fireEvent.click(screen.getByTestId('view-switch-timeline'));
    await waitFor(() => expect(bar(1)).not.toBeNull());
    expect(screen.queryByTestId('mine-group-trigger')).toBeNull();
    expect(headings()).toEqual(['No section', 'To do', 'Doing', 'Done']);

    fireEvent.click(screen.getByTestId('view-switch-calendar'));
    await screen.findByTestId('mine-calendar');
    expect(screen.queryByTestId('mine-group-trigger')).toBeNull();
  });

  it('keeps a filtered-out sub-task, and anything past TaskTree::MAX_DEPTH, out of the window', async () => {
    const db = await localDb();
    const task = (id: number, parent: number, due: string, priority: string) => db.run(
      `insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, due_date, priority) values (?, ?, 10, ?, ?, 'task', ?, ?)`,
      [GALA, id, parent, `Deep ${id}`, due, priority]);
    // The filter is "high priority": the hall (high, 5 Sep) and its branch, where every row but two is high.
    await db.run("update tasks set due_date = '2026-09-06', priority = 'high' where tenant_id = ? and id = 8", [GALA]);
    await task(22, 3, '2027-03-01', 'low'); // a child the filter hides
    await task(24, 8, '2027-03-01', 'low'); // a grandchild the filter hides
    await task(23, 22, '2027-01-01', 'high'); // kept by the filter, but under a hidden child: not a drawn branch
    await task(25, 8, '2026-09-20', 'high');
    await task(26, 25, '2026-09-21', 'high');
    await task(27, 26, '2026-09-22', 'high');
    await task(28, 27, '2026-09-25', 'high'); // depth 5: the last level walked
    await task(29, 28, '2027-06-01', 'high'); // depth 6: never reached
    for (const id of [8, 22, 23, 24, 25, 26, 27, 28, 29]) {
      await db.run("insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, ?, 10, null, 'a', 1, 1)", [GALA, id]);
    }
    await writeMark(db, MINE_BOARD_TOOLBAR_KEY, JSON.stringify({ [`timeline:${GALA}:10`]: { narrow: { priority: 'high' } } }));
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaTimeline();
    await waitFor(() => expect(bar(8)).not.toBeNull());

    // The hall (5 Sep) to the depth-5 row (25 Sep), three days either side: 2 Sep – 28 Sep, one column a day.
    expect([...document.querySelectorAll<HTMLElement>('[data-mine-timeline-bar]')].map(node => Number(node.dataset.taskId))).toEqual([3, 8]);
    const ruler = [...screen.getByTestId('mine-timeline-ruler').children].map(node => node.getAttribute('data-testid'));
    expect(ruler).toHaveLength(27);
    expect([ruler[0], ruler.at(-1)]).toEqual(['mine-timeline-ruler-2026-09-02', 'mine-timeline-ruler-2026-09-28']);
  });
});

describe('what the timeline remembers', () => {
  it('is the signed-in reader\'s own: the next profile on this device opens on its own chart', async () => {
    const db = await localDb();
    const first = render(<DesktopWork db={db} profileId="alice" today={TODAY} online={false} />);
    await openGalaTimeline();
    fireEvent.click(screen.getByTestId('mine-timeline-critical'));
    fireEvent.click(screen.getByTestId('mine-timeline-zoom-in'));
    fireEvent.click(screen.getByTestId('mine-timeline-zoom-in'));
    await waitFor(() => expect((screen.getByTestId('mine-timeline-zoom-in') as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByTestId('mine-timeline-critical').getAttribute('aria-pressed')).toBe('true');
    first.unmount();

    render(<DesktopWork db={db} profileId="bob" today={TODAY} online={false} />);
    await openGalaTimeline();
    await waitFor(() => expect(bar(1)).not.toBeNull());
    expect(screen.getByTestId('mine-timeline-critical').getAttribute('aria-pressed')).toBe('false');
    expect((screen.getByTestId('mine-timeline-zoom-in') as HTMLButtonElement).disabled).toBe(false);
  });

  it('drops the last reader\'s choices when the profile changes under a timeline that stays drawn', async () => {
    const db = await localDb();
    const view = render(<DesktopWork db={db} profileId="alice" today={TODAY} online={false} />);
    await openGalaTimeline();
    fireEvent.click(screen.getByTestId('mine-timeline-critical'));
    expect(screen.getByTestId('mine-timeline-critical').getAttribute('aria-pressed')).toBe('true');

    // Same tree, same database, same page: only the bucket moves — the chart remounts on it.
    view.rerender(<DesktopWork db={db} profileId="bob" today={TODAY} online={false} />);
    await waitFor(() => expect(screen.getByTestId('mine-timeline-critical').getAttribute('aria-pressed')).toBe('false'));
  });

  it('reads each page\'s own choices when the reader moves between My tasks and a space', async () => {
    const db = await localDb();
    await writeMark(db, MINE_VIEW_KEY, JSON.stringify({ mine: 'timeline', [`${GALA}:10`]: 'timeline' }));
    render(<DesktopWork db={db} profileId="alice" today={TODAY} online={false} />);
    fireEvent.click(document.querySelector('[data-rail-link][data-nav-key="mine"]') as HTMLElement);
    await screen.findByTestId('mine-timeline');
    fireEvent.click(screen.getByTestId('mine-timeline-critical'));
    expect(screen.getByTestId('mine-timeline-critical').getAttribute('aria-pressed')).toBe('true');

    await openGala();
    await waitFor(() => expect(bar(1)).not.toBeNull());
    expect(screen.getByTestId('mine-timeline-critical').getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(document.querySelector('[data-rail-link][data-nav-key="mine"]') as HTMLElement);
    await waitFor(() => expect(bar(1)).toBeNull());
    await waitFor(() => expect(screen.getByTestId('mine-timeline-critical').getAttribute('aria-pressed')).toBe('true'));
  });
});

describe('a drag is one queued task.schedule', () => {
  const W = mineTimelineWidthAt('day', MINE_TIMELINE_ZOOM_DEFAULT_STEP);

  async function drag(db: Db, target: Element, from: number, by: number): Promise<void> {
    const grid = document.querySelector('[data-mine-timeline-grid]')!;
    const x = FROZEN + from * W + W / 2;
    await act(async () => { target.dispatchEvent(pointer('pointerdown', x)); });
    await act(async () => { grid.dispatchEvent(pointer('pointermove', x + by * W)); });
    await act(async () => { document.dispatchEvent(pointer('pointerup', x + by * W)); });
    void db;
  }

  /** The column a date falls in — the chart's window opens three days before its earliest date. */
  const column = (start: string, ymd: string): number => (Date.parse(ymd) - Date.parse(start)) / 86_400_000;

  it('moves a bar two days, its one date with it', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaTimeline();
    await waitFor(() => expect(bar(1)).not.toBeNull());

    // Gala's earliest date is 20 Aug: the window opens on the 17th.
    await drag(db, bar(1), column('2026-08-17', '2026-09-03'), 2);

    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.schedule', { task_id: 1, due_date: '2026-09-05', base: { due_date: '2026-09-03' } }],
    ]));
    await waitFor(() => expect(bar(1).getAttribute('data-due')).toBe('2026-09-05'));
  });

  it('resizes a bar by its end grip, both dates written', async () => {
    const db = await localDb();
    await db.run("update tasks set start_date = '2026-09-01' where tenant_id = ? and id = 1", [GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGalaTimeline();
    await waitFor(() => expect(bar(1)?.getAttribute('data-start')).toBe('2026-09-01'));

    const grip = bar(1).querySelector('[data-mine-timeline-grip="end"]')!;
    await drag(db, grip, column('2026-08-17', '2026-09-03'), 3);

    await waitFor(async () => expect(await writes(db)).toEqual([
      ['task.schedule', { task_id: 1, start_date: '2026-09-01', due_date: '2026-09-06', base: { start_date: '2026-09-01', due_date: '2026-09-03' } }],
    ]));
  });
});

/** `tests/fixtures/gantt-layout-cases.json` — the cases `GanttLayoutAgreesTest` and the two Tier A suites read. */
const FIXTURE = JSON.parse(readFileSync(resolve(__dirname, '../../../../../tests/fixtures/gantt-layout-cases.json'), 'utf8')) as {
  cases: { name: string; bars: Record<string, { start: string | null; due: string | null }>; links: { blocker: number; blocked: number }[];
    order?: number[]; repeat?: unknown;
    expect: { arrows: { from: number; to: number; violated: boolean }[]; more: { id: number; count: number }[]; critical: { tasks: number[]; links: string[] } } }[];
};

describe('the arrows and the critical path match the web\'s on the shared fixture', () => {
  // Every literal case whose bars carry a date and whose ids are real — the chart draws only dated rows.
  const cases = FIXTURE.cases.filter(one => one.repeat === undefined && Object.keys(one.bars).length > 0
    && Object.values(one.bars).every(bar => bar.start !== null || bar.due !== null)
    && one.links.every(link => link.blocker > 0 && link.blocked > 0 && link.blocker !== link.blocked));

  it('has cases to run', () => expect(cases.length).toBeGreaterThan(5));

  /** A case's ids, moved clear of the world's own tasks. */
  const ID = (id: number): number => 5000 + id;

  it.each(cases.map(one => [one.name, one] as const))('%s', async (_name, one) => {
    const db = await localDb();
    await db.run(`insert into spaces (tenant_id, id, name, color, icon, icon_emoji, icon_url, visibility, is_personal_mine, archived_at, updated_at)
                  values (?, 30, 'Plan', null, null, null, null, 'team', 0, null, null)`, [GALA]);
    // The rows in the fixture's walk order — `order`, or ascending id — which is the order the chart draws them.
    const walk = one.order ?? Object.keys(one.bars).map(Number).sort((a, b) => a - b);
    const rank = (id: number): string => String(walk.indexOf(id - 5000)).padStart(4, '0');
    for (const [key, dates] of Object.entries(one.bars)) {
      const id = ID(Number(key));
      await db.run(`insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, start_date, due_date, priority)
                    values (?, ?, 30, null, ?, 'task', ?, ?, 'medium')`, [GALA, id, `Task ${key}`, dates.start, dates.due]);
      await db.run('insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?, ?, 30, null, ?, 1, 1)', [GALA, id, rank(id)]);
    }
    for (const link of one.links) {
      await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?, ?, ?, 1)', [GALA, ID(link.blocker), ID(link.blocked)]);
    }
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open space: Plan — Gala' }));
    fireEvent.click(await screen.findByTestId('view-switch-timeline'));
    await screen.findByTestId('mine-timeline');
    for (const key of Object.keys(one.bars)) await waitFor(() => expect(bar(ID(Number(key)))).not.toBeNull());

    // The arrows, in link order, each with its violation and its place on the path.
    const arrows = [...document.querySelectorAll<HTMLElement>('[data-gantt-arrow]')].map(node => ({
      key: node.dataset.ganttArrow, violated: node.dataset.violated === '1', critical: node.dataset.critical === '1',
    }));
    expect(arrows).toEqual(one.expect.arrows.map(arrow => ({
      key: `${ID(arrow.from)}:${ID(arrow.to)}`, violated: arrow.violated,
      critical: one.expect.critical.links.includes(`${arrow.from}:${arrow.to}`),
    })));
    // The links with no far end on the chart, counted on the bar that has one.
    for (const key of Object.keys(one.bars)) {
      const more = one.expect.more.find(entry => entry.id === Number(key))?.count ?? 0;
      expect(screen.queryByTestId(`mine-timeline-bar-${ID(Number(key))}-more`)?.textContent ?? '0').toBe(String(more));
    }
    // The critical tasks: the switch on dims every bar that is not one.
    fireEvent.click(screen.getByTestId('mine-timeline-critical'));
    await waitFor(() => expect(screen.getByTestId('mine-timeline-critical').getAttribute('aria-pressed')).toBe('true'));
    const lit = Object.keys(one.bars).map(Number).filter(key => getComputedStyle(bar(ID(key))).opacity !== '0.35' && getComputedStyle(bar(ID(key))).opacity !== '0.3');
    expect(lit.sort((a, b) => a - b)).toEqual(one.expect.critical.tasks.slice().sort((a, b) => a - b));
  });
});
