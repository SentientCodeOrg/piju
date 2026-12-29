/**
 * The My tasks matrix on the desktop (B5 of `dev-docs/2026-10-12-simpler-surface-features.md`):
 * the view tab, the quadrants a task is filed under, and what a drop queues.
 *
 * ⚠️ THE REAL ENGINE, DRIVEN BY POINTER EVENTS, as `MineBoard.test.tsx` drives
 * it: jsdom has no layout, so boxes, the hit-test and the frame are stubbed and
 * everything else — `cardDrag.ts`, the zone, the lane key read off the DOM, the
 * queue — is real.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import '../../../../../resources/js/web/drag/engine';
import { DesktopWork } from '../../screens/DesktopWork';
import { entries as queueEntries } from '@piju/core/store/queue';
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberWorkspaces } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import type { LinkRow, SpaceRow, TaskRow } from '@piju/core/wire/types';
import { localDb, TODAY } from './fixture';

/** A space page records its visit as `space.visit`; these tests count only the commands their gestures queue. */
const entries = async (...args: Parameters<typeof queueEntries>) => (await queueEntries(...args)).filter((entry) => entry.type !== 'space.visit');

const BOXES = new WeakMap<Element, { top: number; height: number }>();
const realRect = Element.prototype.getBoundingClientRect;
let frames: FrameRequestCallback[] = [];
let under: Element | null = null;
type Enable = (options: { container: Element }) => void;
const tasksDrag = (window as unknown as { TasksDrag: { enable: Enable } }).TasksDrag;
let enable: MockInstance<Enable>;

beforeEach(() => {
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const { top, height } = BOXES.get(this) ?? { top: 0, height: 0 };
    return { top, bottom: top + height, height, left: 0, right: 200, width: 200, x: 0, y: top, toJSON: () => null } as DOMRect;
  };
  document.elementFromPoint = (() => under) as typeof document.elementFromPoint;
  enable = vi.spyOn(tasksDrag, 'enable');
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  under = null;
});

const writes = async (db: Db) => (await entries(db)).map(entry => [entry.type, entry.args]);
const card = (id: number): HTMLElement => document.querySelector(`[data-mine-board-column] [data-task-row][data-task-id="${id}"]`) as HTMLElement;
const column = (key: string): HTMLElement => screen.getByTestId(`mine-board-column-${key}`);
const titles = (key: string): string[] =>
  [...column(key).querySelectorAll('[data-task-row] [data-task-title]')].map(node => node.textContent ?? '');

function pointer(type: string, y: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: y, buttons: type === 'pointerup' ? 0 : 1 });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  return event;
}

/** Waits until the card engine is registered on the board — `seams.enableDrag()` reaches the engine's own `enable`. */
async function armed(): Promise<void> {
  await waitFor(() => expect(enable.mock.calls.some(([options]) => options.container.id === 'tasks-board')).toBe(true));
}

/** Press a card, carry it past the last card of `into`, let go: the engine's live gesture, frame by frame. */
async function dragAfter(id: number, into: HTMLElement): Promise<void> {
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback): number => frames.push(fn));
  const node = card(id);
  const last = into.querySelector('[data-tasks-dropzone]')!.lastElementChild as HTMLElement;
  BOXES.set(node, { top: 0, height: 40 });
  BOXES.set(last, { top: 400, height: 40 });
  node.dispatchEvent(pointer('pointerdown', 10));
  under = last;
  node.dispatchEvent(pointer('pointermove', 430));
  const booked = frames;
  frames = [];
  for (const fn of booked) fn(0);
  expect(last.nextElementSibling).toBe(node);
  await release(node);
}

/** The release and the click a browser fires after it — the engine swallows that one click, as it should. */
function release(node: HTMLElement): Promise<void> {
  return act(async () => {
    node.dispatchEvent(pointer('pointerup', 430));
    node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

// ── My tasks: the personal board in one workspace, as `MineRowDrag.test.tsx` builds it.
const WS = 1;
const ME = 501;
const BOARD = 11;
const TEAM = 12;
const space = (id: number, name: string): SpaceRow => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private', archived_at: null, updated_at: null,
});
const task = (id: number, title: string, spaceId = BOARD, over: Partial<TaskRow> = {}): TaskRow => ({
  id, space_id: spaceId, parent_task_id: null, title, description: null, client_token: null, type: 'task',
  assigned_to: null, start_date: null, due_date: null, due_time: null, duration_minutes: null,
  priority: 'medium', completed_at: null, updated_at: '2026-09-01T09:00:00+00:00', ...over,
});
const link = (taskId: number, rank: string, sectionId: number | null = null, spaceId = BOARD): LinkRow => ({
  task_id: taskId, space_id: spaceId, section_id: sectionId, rank, is_home: true, is_listed: true,
});
const page = (over: Partial<Applicable>): Applicable => ({
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [], tombstones: { space: [], section: [], task: [] }, ...over,
});


/** Alpha: high, due tomorrow (do). Beta: medium, undated (drop). Gamma: urgent, undated (plan). Delta: low, due today (delegate). Echo: assigned to me on a team board, high, due in 2 days. */
async function mineDb(): Promise<Db> {
  const db = await freshDb();
  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space(BOARD, 'My board'), space(TEAM, 'Team board')],
    tasks: [
      task(1, 'Alpha', BOARD, { priority: 'high', due_date: '2026-09-06' }),
      task(2, 'Beta'),
      task(3, 'Gamma', BOARD, { priority: 'urgent' }),
      task(4, 'Delta', BOARD, { priority: 'low', due_date: TODAY }),
      task(5, 'Echo', TEAM, { assigned_to: ME, priority: 'high', due_date: '2026-09-07' }),
      task(6, 'Finished', BOARD, { completed_at: '2026-09-04T09:00:00+00:00' }),
    ],
    links: [link(1, 'a'), link(2, 'b'), link(3, 'c'), link(4, 'd'), link(5, 'b', null, TEAM), link(6, 'e')],
  }));
  return db;
}

const dbs: Db[] = [];
afterEach(async () => { cleanup(); await Promise.all(dbs.splice(0).map(db => db.close())); });

async function openMatrix(db: Db): Promise<void> {
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  fireEvent.click(await screen.findByTestId('view-switch-matrix'));
  await screen.findByTestId('mine-matrix-quadrant-do');
}

const quadrantOf = (id: number): string | null => card(id)?.closest('[data-lane-key]')?.getAttribute('data-lane-key') ?? null;
const zoneOf = (key: string): HTMLElement => screen.getByTestId(`mine-matrix-zone-${key}`);

/** Press a card, carry it over `zone`, let go: the engine's live gesture. */
async function dragInto(id: number, zone: HTMLElement): Promise<void> {
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback): number => frames.push(fn));
  const node = card(id);
  BOXES.set(node, { top: 0, height: 40 });
  BOXES.set(zone, { top: 400, height: 200 });
  node.dispatchEvent(pointer('pointerdown', 10));
  under = zone;
  node.dispatchEvent(pointer('pointermove', 430));
  const booked = frames;
  frames = [];
  for (const fn of booked) fn(0);
  await release(node);
}

async function armedMatrix(): Promise<void> {
  await waitFor(() => expect(enable.mock.calls.some(([options]) => options.container.id === 'tasks-matrix')).toBe(true));
}

describe('the My tasks matrix', () => {
  it('files each open task by its priority and day against this device\'s today, and leaves the finished one out', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMatrix(db);

    expect([1, 2, 3, 4, 5].map(quadrantOf)).toEqual(['do', 'drop', 'plan', 'delegate', 'do']);
    expect(card(6)).toBeNull();
  });

  it('a do-now card dropped into Drop queues the priority, then the day three out — and draws there at once', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMatrix(db);
    await armedMatrix();

    await dragInto(1, zoneOf('drop'));

    await waitFor(async () => expect((await writes(db)).map(([type]) => type)).toEqual(['task.update', 'task.schedule']));
    expect(await writes(db)).toEqual([
      ['task.update', expect.objectContaining({ task_id: 1 })],
      ['task.schedule', expect.objectContaining({ task_id: 1, due_date: '2026-09-08' })],
    ]);
    await waitFor(() => expect(quadrantOf(1)).toBe('drop'));
  });

  it('a card dropped where it already is queues nothing', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMatrix(db);
    await armedMatrix();

    await dragInto(3, zoneOf('plan'));

    expect(await writes(db)).toEqual([]);
  });

  it('the view tab is there and the empty plate says so', async () => {
    const db = await mineDb();
    dbs.push(db);
    await db.run('update tasks set completed_at = ?', ['2026-09-04T09:00:00+00:00']);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    fireEvent.click(await screen.findByTestId('view-switch-matrix'));

    expect(await screen.findByTestId('mine-empty')).toBeTruthy();
  });
});
