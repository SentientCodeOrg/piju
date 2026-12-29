/**
 * 3b of `dev-docs/2026-09-23-desktop-board-views.md`: the view switch and the
 * board, for a space and for My tasks. The web's Tier A board, the web's card
 * engine, each drop one queued command.
 *
 * ⚠️ THE REAL ENGINE, DRIVEN BY POINTER EVENTS — not a stand-in's `onDrop`.
 * jsdom has no layout, so the three things a drag reads from it are stubbed
 * as `web/drag/__tests__/gesture.test.ts` stubs them: boxes, the hit-test and
 * the frame. Everything else — `cardDrag.ts`, the zone, the neighbours read
 * back off it, the queue — is real.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

// The projection's re-read, held while a test says so — what a drop draws before it lands.
const { hold } = vi.hoisted(() => ({ hold: { gate: null as Promise<void> | null, views: null as Promise<void> | null } }));
// The saved view's read, held while a test says so — a choice made before it lands.
vi.mock('@piju/core/store/store', async (original) => {
  const real = await original<typeof import('@piju/core/store/store')>();
  return { ...real, readMark: async (...args: Parameters<typeof real.readMark>) => {
    if (args[1] === 'mine_view' && hold.views) await hold.views;
    return real.readMark(...args);
  } };
});
vi.mock('../../screens/localProjection', async (original) => {
  const real = await original<typeof import('../../screens/localProjection')>();
  return { ...real, readLocal: async (...args: Parameters<typeof real.readLocal>) => { if (hold.gate) await hold.gate; return real.readLocal(...args); } };
});

import '../../../../../resources/js/web/drag/engine';
import { DesktopWork, MINE_VIEW_KEY } from '../../screens/DesktopWork';
import { entries as queueEntries } from '@piju/core/store/queue';
import { freshDb } from '@piju/core/store/node';
import { applyPull, readMark, rememberMe, rememberWorkspaces, writeMark } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import type { LinkRow, SectionRow, SpaceRow, TaskRow, WireRequest } from '@piju/core/wire/types';
import { GALA } from '@piju/core/view/__tests__/world';
import { localDb, TODAY } from './fixture';
import { mineLabels } from '@piju/ui/mine-labels';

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
  hold.gate = null;
  hold.views = null;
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

async function openGala(db: Db): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open space: Gala — Gala' }));
  await waitFor(() => expect(screen.getByTestId('mast-name').textContent).toBe('Gala'));
  void db;
}

describe('the space board', () => {
  it('a card dragged across columns queues exactly one task.move with its neighbour', async () => {
    const db = await localDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGala(db);
    fireEvent.click(await screen.findByTestId('view-switch-board'));
    await screen.findByTestId('mine-board');
    await armed();

    // Send the caterer… (To do) to the end of Doing, after Programmes at the printer.
    await dragAfter(1, column(`section:${GALA}:101`));

    await waitFor(async () => expect(await writes(db)).toEqual([['task.move', { task_id: 1, space_id: 10, section_id: 101, after_id: 4 }]]));
    await waitFor(() => expect(titles(`section:${GALA}:101`)).toEqual(['Programmes at the printer', 'Send the caterer the final headcount']));
  });

  it('a workspace admin saves this board\'s details for everyone: confirmed, then posted with the space', async () => {
    const db = await localDb();
    const requests: WireRequest[] = [];
    const everyone = { template: 'Everyone gets :what', sentence: 'Everyone gets due date', none: 'nothing',
      names: { due: 'due date', labels: 'labels' }, button: 'Save for everyone', spaceId: 10 };
    render(<DesktopWork db={db} today={TODAY} online transport={async request => {
      requests.push(request);
      const details = request.path === '/api/v1/preferences/board-details' && request.method === 'GET';
      return { status: 200, headers: {}, body: details ? { details: ['due', 'labels'], everyone: request.query?.space_id === '10' ? everyone : null } : { success: true } };
    }} />);
    await openGala(db);
    fireEvent.click(await screen.findByTestId('view-switch-board'));
    await screen.findByTestId('mine-board');
    fireEvent.click(screen.getByTestId('mine-board-details-trigger'));
    fireEvent.click(await screen.findByTestId('mine-board-details-everyone-save'));
    fireEvent.click(await screen.findByTestId('desktop-delete-confirm-confirm'));

    await waitFor(() => expect(requests.filter(request => request.path === '/api/v1/preferences/board-details/default').map(request => request.body))
      .toEqual([{ space_id: 10, details: ['due', 'labels'] }]));
    await waitFor(() => expect(screen.getByText('Everyone gets due date, labels')).toBeTruthy());
  });
});

// ── My tasks: the personal board in one workspace, as `MineRowDrag.test.tsx` builds it.
const WS = 1;
const ME = 501;
const BOARD = 11;
const TEAM = 12;
const LATER = 21;
const DONE = 22;
const space = (id: number, name: string): SpaceRow => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private', archived_at: null, updated_at: null,
});
const section = (id: number, name: string, rank: string, done = false): SectionRow => ({ id, space_id: BOARD, name, rank, is_done_section: done, updated_at: null });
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

/** No section: Alpha, Beta. Later: Delta. Done: empty. Team (assigned to me): Echo. */
async function mineDb(): Promise<Db> {
  const db = await freshDb();
  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space(BOARD, 'My board'), space(TEAM, 'Team board')],
    sections: [section(LATER, 'Later', '1'), section(DONE, 'Done', '2', true)],
    tasks: [task(1, 'Alpha'), task(2, 'Beta'), task(4, 'Delta'), task(5, 'Echo', TEAM, { assigned_to: ME })],
    links: [link(1, 'b'), link(2, 'c'), link(4, 'b', LATER), link(5, 'b', null, TEAM)],
  }));
  return db;
}

const dbs: Db[] = [];
// Unmounted first: a screen still reading from a closed database never draws the next one.
afterEach(async () => { cleanup(); await Promise.all(dbs.splice(0).map(db => db.close())); });

async function openMineBoard(db: Db): Promise<void> {
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  fireEvent.click(await screen.findByTestId('view-switch-board'));
  await screen.findByTestId(`mine-board-column-section:${WS}:${LATER}`);
}

describe('the My tasks board', () => {
  it('lets the reader choose which card details are visible', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);
    fireEvent.click(screen.getByTestId('mine-board-details-trigger'));
    expect(screen.getByTestId('mine-board-details-choice-due')).toBeTruthy();
    fireEvent.click(screen.getByTestId('mine-board-details-choice-due'));
    expect(document.querySelector('[data-mine-board-scope]')?.getAttribute('data-details')?.split(' ')).not.toContain('due');
  });

  it('draws the reader\'s sections, then their work on other boards; a drop queues one task.place', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);
    await armed();

    expect(titles(`nosection:${WS}`)).toEqual(['Alpha', 'Beta']);
    expect(screen.getByTestId('mine-board-assigned').textContent).toContain('Echo');
    // Its heading is the lang file's (`app.scope_assigned`), as the list's is.
    expect(screen.getByTestId('mine-board-assigned').textContent).toContain('Assigned to me');
    expect([mineLabels('it').assigned, mineLabels('es').assigned]).toEqual(['Assegnate a me', 'Asignadas a mí']);

    await dragAfter(1, column(`section:${WS}:${LATER}`));

    await waitFor(async () => expect(await writes(db)).toEqual([['task.place', { task_id: 1, section_id: LATER, after_id: 4 }]]));
    await waitFor(() => expect(titles(`section:${WS}:${LATER}`)).toEqual(['Delta', 'Alpha']));
  });

  it('a card dropped into a done column is ticked at once — B1b\'s rule', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);
    await armed();
    // An empty column: the zone itself is what the pointer is over.
    const zone = column(`section:${WS}:${DONE}`).querySelector('[data-tasks-dropzone]') as HTMLElement;
    const node = card(2);
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback): number => frames.push(fn));
    BOXES.set(zone, { top: 400, height: 200 });
    node.dispatchEvent(pointer('pointerdown', 10));
    under = zone;
    node.dispatchEvent(pointer('pointermove', 430));
    const booked = frames;
    frames = [];
    for (const fn of booked) fn(0);
    // Held: what is drawn next is the drop's own overlay, not a re-read.
    let reread!: () => void;
    hold.gate = new Promise(resolve => { reread = resolve; });
    await release(node);

    await waitFor(async () => expect(await writes(db)).toEqual([['task.place', { task_id: 2, section_id: DONE, at: 'end' }]]));
    await waitFor(() => expect(card(2).querySelector('[data-complete="2"]')?.getAttribute('aria-checked')).toBe('true'));
    expect(titles(`section:${WS}:${DONE}`)).toEqual(['Beta']);
    hold.gate = null;
    reread();
    // And the store agrees once it is read again.
    await waitFor(async () => expect((await db.get<{ c: string | null }>('select completed_at as c from tasks where id = 2'))?.c).not.toBeNull());
  });

  it('a derived grouping draws no drop zone, and its cards do not drag', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);
    expect(document.querySelectorAll('[data-tasks-dropzone]').length).toBeGreaterThan(0);

    // Group by priority — the toolbar's own panel.
    fireEvent.click(screen.getByTestId('mine-group-trigger'));
    fireEvent.click(await screen.findByTestId('mine-group-option-priority'));
    await waitFor(() => expect(screen.queryByTestId(`mine-board-column-section:${WS}:${LATER}`)).toBeNull());
    await waitFor(() => expect(document.querySelectorAll('[data-mine-board-column]').length).toBeGreaterThan(0));
    expect(document.querySelectorAll('[data-tasks-dropzone]')).toHaveLength(0);
    expect(document.querySelectorAll('[data-tasks-column-fixed]').length).toBeGreaterThan(0);
    // The lane names the priority, so `shared/mine.css` hides it on the card.
    expect(document.querySelector('[data-mine-board-scope]')?.getAttribute('data-grouped-by')).toBe('priority');
    // A fresh board node, and the engine never registered on it.
    const board = document.getElementById('tasks-board');
    expect(enable.mock.calls.some(([options]) => options.container === board)).toBe(false);
  });

  // Right-click a section column's own empty area (never a card) — the same
  // "+ Add task here" the web board opens, `boardAddHere.tsx`'s shared popup.
  it('offers Add task here on blank column space', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);
    const zone = column(`section:${WS}:${DONE}`).querySelector('[data-tasks-dropzone]') as HTMLElement;
    fireEvent.contextMenu(zone, { clientX: 50, clientY: 70 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add task here' }));
    expect(column(`section:${WS}:${DONE}`).contains(screen.getByTestId('mine-board-composer'))).toBe(true);
  });

  // The FIRST column's ⋯ menu is `right: 0` (extends leftward) — opened near
  // the pane's own left edge it clips there. `boardColumnMenu.ts`'s
  // `placeOpenColumnMenus()` is already proven correct at the math level in
  // `BoardHost.test.tsx`; this proves DESKTOP actually wires it — the panel
  // gets shifted on screen once its ⋯ is pressed, not left for the web alone.
  it('shifts the first column\'s clipped ⋯ menu back inside the visible board', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);
    const firstColumn = document.querySelectorAll('[data-mine-board-column]')[0] as HTMLElement;
    fireEvent.click(firstColumn.querySelector('[aria-haspopup="true"]') as HTMLElement);
    const panel = document.querySelector('[data-mine-column-menu]') as HTMLElement;
    const scope = document.querySelector('[data-mine-board-scope]') as HTMLElement;
    expect(panel).toBeTruthy();
    expect(scope).toBeTruthy();
    vi.spyOn(scope, 'getBoundingClientRect').mockReturnValue({ left: 96, right: 900, width: 804 } as DOMRect);
    vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({ left: 42, right: 252, width: 210 } as DOMRect);
    await waitFor(() => expect(panel.style.transform).toBe('translateX(54px)'));
  });
});

describe('the view choice', () => {
  it('opens as the board, as the web does, and is remembered per space and for My tasks, on this device', async () => {
    const db = await localDb();
    await writeMark(db, MINE_VIEW_KEY, '');
    const { unmount } = render(<DesktopWork db={db} today={TODAY} online={false} />);
    // Never visited: the board — `ViewPreference::FALLBACK`.
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await screen.findByTestId('mine-board');
    fireEvent.click(screen.getByTestId('view-switch-list'));
    await waitFor(() => expect(document.querySelector('[role="rowgroup"]')).not.toBeNull());
    // A space keeps its own: still the board.
    await openGala(db);
    await screen.findByTestId('mine-board');
    // Back to My tasks: the list it was left on.
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => expect(screen.getByTestId('view-switch-list').className).toBe('active'));
    expect(screen.queryByTestId('mine-board')).toBeNull();

    await waitFor(async () => expect(JSON.parse(await readMark(db, MINE_VIEW_KEY) ?? '{}')).toEqual({ mine: 'list' }));
    // A fresh start reads it back.
    unmount();
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    await waitFor(() => expect(document.querySelector('[role="rowgroup"]')).not.toBeNull());
    expect(screen.queryByTestId('mine-board')).toBeNull();
    await openGala(db);
    await screen.findByTestId('mine-board');
  }, 30_000);

  it('a choice made before the saved views are read keeps every other one — Home\'s "See all" opens the list', async () => {
    const db = await localDb();
    await db.run('update tasks set assigned_to = ? where tenant_id = ? and id in (3, 12)', [501, GALA]);
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,1)', [GALA, 7, 3]);
    await writeMark(db, MINE_VIEW_KEY, JSON.stringify({ [`${GALA}:10`]: 'board', mine: 'board' }));
    let read!: () => void;
    hold.views = new Promise(resolve => { read = resolve; });
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    fireEvent.click(await screen.findByRole('link', { name: /See all$/ }));
    // Nothing drawn as a list or a board until the saved views are read — however long that takes.
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(screen.queryByTestId('mine-toolbar')).toBeNull();
    read();
    await waitFor(() => expect(document.querySelector('[role="rowgroup"]')).not.toBeNull());
    await waitFor(async () => expect(JSON.parse(await readMark(db, MINE_VIEW_KEY) ?? '{}')).toEqual({ [`${GALA}:10`]: 'board', mine: 'list' }));
  });
});

describe('the board keeps its own grouping, sort and filters', () => {
  it('a list grouped by date leaves the board in sections, and its cards still drag', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);
    fireEvent.click(screen.getByTestId('view-switch-list'));
    await waitFor(() => expect(document.querySelector('[role="rowgroup"]')).not.toBeNull());
    fireEvent.click(screen.getByTestId('mine-group-trigger'));
    fireEvent.click(await screen.findByTestId('mine-group-option-due'));
    await waitFor(() => expect(screen.queryByTestId(`mine-list-group-section:${WS}:${LATER}`)).toBeNull());

    fireEvent.click(screen.getByTestId('view-switch-board'));
    await screen.findByTestId(`mine-board-column-section:${WS}:${LATER}`);
    await armed();
    await dragAfter(1, column(`section:${WS}:${LATER}`));
    await waitFor(async () => expect(await writes(db)).toEqual([['task.place', { task_id: 1, section_id: LATER, after_id: 4 }]]));

    // And the list is still grouped by date.
    fireEvent.click(screen.getByTestId('view-switch-list'));
    await waitFor(() => expect(document.querySelector('[role="rowgroup"]')).not.toBeNull());
    expect(screen.queryByTestId(`mine-list-group-section:${WS}:${LATER}`)).toBeNull();
  }, 30_000);
});

describe('another workspace\'s "No section"', () => {
  /** Gala (the personal board of `mineDb()`) and Studio, whose own personal board holds Foxtrot, unsectioned. */
  async function twoWorkspaces(): Promise<Db> {
    const db = await mineDb();
    await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
    await applyPull(db, 2, page({
      personalSpaceId: 31, spaces: [space(31, 'Studio board')],
      tasks: [task(7, 'Foxtrot', 31)], links: [link(7, 'b', null, 31)],
    }));
    return db;
  }

  /** Carry `from` over `onto` and let go, one frame. */
  async function carry(from: HTMLElement, onto: HTMLElement): Promise<void> {
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback): number => frames.push(fn));
    BOXES.set(from, { top: 0, height: 40 });
    BOXES.set(onto, { top: 400, height: 40 });
    from.dispatchEvent(pointer('pointerdown', 10));
    under = onto;
    from.dispatchEvent(pointer('pointermove', 430));
    for (const fn of frames.splice(0)) fn(0);
    expect(onto.nextElementSibling).not.toBe(from);
    await release(from);
  }

  it('draws no drop zone there, and neither lane takes the other workspace\'s card', async () => {
    const db = await twoWorkspaces();
    dbs.push(db);
    await openMineBoard(db);
    await screen.findByTestId('mine-board-column-nosection:2');
    await armed();
    expect(column('nosection:2').querySelector('[data-tasks-dropzone]')).toBeNull();
    expect(column(`nosection:${WS}`).querySelector('[data-tasks-dropzone]')).not.toBeNull();

    // A Gala card carried onto Studio's column, and Foxtrot into Gala's "No section": neither lands.
    await carry(card(1), card(7));
    await carry(card(7), card(2));

    await new Promise(resolve => setTimeout(resolve, 100));
    expect(await writes(db)).toEqual([]);
  });
});

// ── 3c: the columns' own tools, each one queued section verb — offline.
describe('the board\'s section verbs', () => {
  const head = (key: string, part: string): HTMLElement => screen.getByTestId(`mine-board-column-${key}-${part}`);
  const later = `section:${WS}:${LATER}`;

  it('a column renamed in its head queues exactly one section.rename and draws the name', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);

    const field = head(later, 'name-field') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'Someday' } });
    fireEvent.blur(field);

    await waitFor(async () => expect(await writes(db)).toEqual([['section.rename', { section_id: LATER, name: 'Someday' }]]));
    await waitFor(() => expect((head(later, 'name-field') as HTMLInputElement).value).toBe('Someday'));
  });

  it('the ⋯ menu\'s Move right queues one section.reorder and the columns trade places', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);

    fireEvent.click(head(later, 'menu-button'));
    fireEvent.click(await screen.findByTestId(`mine-board-column-${later}-menu-move-right`));

    await waitFor(async () => expect(await writes(db)).toEqual([['section.reorder', { space_id: BOARD, section_ids: [DONE, LATER] }]]));
    await waitFor(() => expect([...document.querySelectorAll('[data-mine-board-column][data-section-id]:not([data-section-id=""])')]
      .map(node => node.getAttribute('data-section-id'))).toEqual([String(DONE), String(LATER)]));
  });

  it('"+ Add section" queues section.create and draws the new column at once', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);

    fireEvent.click(screen.getByTestId('mine-board-add-section-button'));
    const input = await screen.findByTestId('mine-board-section-composer');
    fireEvent.change(input, { target: { value: 'Someday' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(async () => expect(await writes(db)).toEqual([['section.create', { space_id: BOARD, name: 'Someday', is_done_section: false, client_token: expect.any(String) }]]));
    const [made] = await entries(db);
    await screen.findByTestId(`mine-board-column-section:${WS}:${-made.seq}`);
  });

  it('a column dragged by its grip queues one section.reorder — the real engine, real pointer events', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineBoard(db);
    await waitFor(() => expect(enable.mock.calls.filter(([options]) => options.container.id === 'tasks-board')).toHaveLength(2));

    // Columns side by side: Later at 0–200, Done at 200–400.
    const at = new Map<Element, number>([[column(later), 0], [column(`section:${WS}:${DONE}`), 200]]);
    Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
      const left = at.get(this) ?? 0;
      return { top: 0, bottom: 400, height: 400, left, right: left + 200, width: 200, x: left, y: 0, toJSON: () => null } as DOMRect;
    };
    const across = (type: string, x: number): MouseEvent => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 10, buttons: type === 'pointerup' ? 0 : 1 });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      return event;
    };
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback): number => frames.push(fn));
    const grip = head(`section:${WS}:${DONE}`, 'grip');

    grip.dispatchEvent(across('pointerdown', 300));
    under = column(later);
    grip.dispatchEvent(across('pointermove', 10));
    for (const fn of frames.splice(0)) fn(0);
    // And the click a browser fires after it, which the engine swallows — left, it eats the next test's first click.
    await act(async () => { grip.dispatchEvent(across('pointerup', 10)); grip.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });

    await waitFor(async () => expect(await writes(db)).toEqual([['section.reorder', { space_id: BOARD, section_ids: [DONE, LATER] }]]));
    expect(await db.all('select id from sections order by rank, id')).toEqual([{ id: DONE }, { id: LATER }]);
    // And the board React draws from the re-read agrees with the one the engine left.
    await waitFor(() => expect([...document.querySelectorAll('[data-mine-board-column][data-section-id]:not([data-section-id=""])')]
      .map(node => node.getAttribute('data-section-id'))).toEqual([String(DONE), String(LATER)]));
  });
});

describe('the list\'s section heading', () => {
  const later = `section:${WS}:${LATER}`;
  const heading = (part: string): HTMLElement => screen.getByTestId(`mine-list-group-head-${later}-${part}`);

  async function openMineList(db: Db): Promise<void> {
    await openMineBoard(db);
    fireEvent.click(screen.getByTestId('view-switch-list'));
    await screen.findByTestId(`mine-list-group-head-${later}`);
  }

  it('adds a section above through the prompt: one section.create, then the reorder that seats it', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineList(db);

    fireEvent.click(heading('menu-button'));
    fireEvent.click(await screen.findByTestId(`mine-list-group-head-${later}-menu-item-add`));
    fireEvent.click(await screen.findByTestId(`mine-list-group-head-${later}-menu-item-before`));
    fireEvent.change(await screen.findByTestId('mine-section-name-prompt-field'), { target: { value: 'Someday' } });
    fireEvent.click(screen.getByTestId('mine-section-name-prompt-go'));

    await waitFor(async () => expect((await writes(db)).map(([type]) => type)).toEqual(['section.create', 'section.reorder']));
    const [made, reorder] = await entries(db);
    expect(reorder.args).toEqual({ space_id: BOARD, section_ids: [-made.seq, LATER, DONE] });
    expect(await db.all('select name from sections order by rank, id')).toEqual([{ name: 'Someday' }, { name: 'Later' }, { name: 'Done' }]);
  });

  // Item 3: the web Sections pane's own "done section" checkbox — restated on
  // this prompt (`Mine.tsx`'s `askDone`), since the desktop's Settings drops
  // the whole Sections tab (`SpaceSettingsHost.tsx`'s own docblock).
  it('the "done section" switch on the prompt queues is_done_section: true', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineList(db);

    fireEvent.click(heading('menu-button'));
    fireEvent.click(await screen.findByTestId(`mine-list-group-head-${later}-menu-item-add`));
    fireEvent.click(await screen.findByTestId(`mine-list-group-head-${later}-menu-item-before`));
    fireEvent.change(await screen.findByTestId('mine-section-name-prompt-field'), { target: { value: 'Wrapped up' } });
    fireEvent.click(screen.getByTestId('mine-section-name-done-label'));
    fireEvent.click(screen.getByTestId('mine-section-name-prompt-go'));

    await waitFor(async () => expect((await writes(db)).map(([type]) => type)).toEqual(['section.create', 'section.reorder']));
    const [made] = await entries(db);
    expect(made.args).toMatchObject({ name: 'Wrapped up', is_done_section: true });
  });

  it('deletes a section after the confirm, and its card goes to No section', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineList(db);

    fireEvent.click(heading('menu-button'));
    fireEvent.click(await screen.findByTestId(`mine-list-group-head-${later}-menu-item-delete`));
    fireEvent.click(await screen.findByTestId('desktop-delete-confirm-confirm'));

    await waitFor(async () => expect(await writes(db)).toEqual([['section.delete', { section_id: LATER }]]));
    expect(await db.get('select section_id from links where task_id = 4')).toEqual({ section_id: null });
    await waitFor(() => expect(screen.queryByTestId(`mine-list-group-head-${later}`)).toBeNull());
  });

  it('sets a WIP limit from the menu', async () => {
    const db = await mineDb();
    dbs.push(db);
    await openMineList(db);

    fireEvent.click(heading('menu-button'));
    fireEvent.click(await screen.findByTestId(`mine-list-group-head-${later}-menu-item-wip`));
    fireEvent.click(await screen.findByTestId(`mine-list-group-head-${later}-menu-item-wip:3`));

    await waitFor(async () => expect(await writes(db)).toEqual([['section.limit', { section_id: LATER, limit: 3 }]]));
    expect(await db.get('select wip_limit from sections where id = ?', [LATER])).toEqual({ wip_limit: 3 });
  });

  it('a heading drop reads the order drawn now, even when the heading that armed the engine has gone', async () => {
    const db = await mineDb();
    dbs.push(db);
    // Nothing assigned: the last heading — the one whose arm the engine keeps — is the empty "Done".
    await db.run('delete from links where task_id = 5');
    await db.run('delete from tasks where id = 5');
    await openMineList(db);
    await screen.findByTestId(`mine-list-group-head-section:${WS}:${DONE}`);

    // Hide empty sections: "Done", and the engine's registrant, unmount.
    fireEvent.click(heading('menu-button'));
    fireEvent.click(await screen.findByTestId(`mine-list-group-head-${later}-menu-item-hide-empty`));
    await waitFor(() => expect(screen.queryByTestId(`mine-list-group-head-section:${WS}:${DONE}`)).toBeNull());
    // Kept in the profile database, where sign-out and erasure reach it — never `localStorage`.
    await waitFor(async () => expect(JSON.parse(await readMark(db, 'mine_board_prefs') ?? '{}')).toEqual({ mine: { collapsed: [], hideEmpty: true, lanes: {} } }));

    const grid = document.querySelector('[role="grid"]');
    const options = enable.mock.calls.map(([one]) => one as unknown as { container: Element; itemSelector: string; onDrop(item: Element, zone: Element, index: number): void })
      .findLast(one => one.container === grid && one.itemSelector === '[role="rowgroup"]')!;
    act(() => { options.onDrop(screen.getByTestId(`mine-list-group-${later}`), grid!, 0); });

    // Later to the front of what is drawn — "Done", hidden, is not named; a stale closure would name it.
    await waitFor(async () => expect(await writes(db)).toEqual([['section.reorder', { space_id: BOARD, section_ids: [LATER] }]]));
  });
});

describe('who gets no section tools', () => {
  /** Nothing on the board or the list that writes a section: no column menu or rename, no "+ Add section", no heading rename or arranging rows. */
  async function noTools(): Promise<void> {
    await screen.findByTestId('mine-board');
    const board = screen.getByTestId('mine-board');
    expect(board.querySelector('[data-testid$="-menu-button"]')).toBeNull();
    expect(board.querySelector('[data-testid$="-name-field"]')).toBeNull();
    expect(screen.queryByTestId('mine-board-add-section-button')).toBeNull();

    fireEvent.click(screen.getByTestId('view-switch-list'));
    await waitFor(() => expect(document.querySelector('[role="rowgroup"]')).not.toBeNull());
    expect(document.querySelector('[data-testid^="mine-list-group-head-"][data-testid$="-name-field"]')).toBeNull();
    expect(document.querySelector('[data-testid^="mine-list-group-head-"][data-testid$="-grip"]')).toBeNull();
    // A real section's ⋯ still opens — on "hide empty sections" alone, as on the web.
    const menu = document.querySelector<HTMLElement>('[data-testid^="mine-list-group-head-section:"][data-testid$="-menu-button"]');
    expect(menu).not.toBeNull();
    fireEvent.click(menu!);
    await waitFor(() => expect(document.querySelector('[data-testid$="-menu-item-hide-empty"]')).not.toBeNull());
    expect(document.querySelectorAll('[data-testid*="-menu-item-"]')).toHaveLength(1);
  }

  it('a viewer of the space', async () => {
    const db = await localDb();
    await db.run("insert into space_roles (tenant_id, space_id, role) values (?, 10, 'viewer')", [GALA]);
    render(<DesktopWork db={db} today={TODAY} online={false} />);
    await openGala(db);
    fireEvent.click(await screen.findByTestId('view-switch-board'));
    await noTools();
  });

  it('a locked device', async () => {
    const db = await mineDb();
    dbs.push(db);
    render(<DesktopWork db={db} today={TODAY} online={false} mutationsLocked />);
    fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
    fireEvent.click(await screen.findByTestId('view-switch-board'));
    await screen.findByTestId(`mine-board-column-section:${WS}:${LATER}`);
    await noTools();
  });
});
