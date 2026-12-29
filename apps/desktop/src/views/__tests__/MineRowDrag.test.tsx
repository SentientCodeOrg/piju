/**
 * B4c — My Tasks' rows drag as the web's do: the web's own `rowDrag.ts` over
 * the shared list, each drop queued as `task.place` with the neighbours it
 * landed between, and core's local `task.place` ranking it so the re-read
 * order is the dropped one.
 *
 * The pointer engine is stood in for, the way `rowDrag.test.ts` does it:
 * jsdom has no layout, so the engine's own hit-testing cannot run. What is
 * driven is everything from the engine's `onDrop` in — the real `rowDrag.ts`
 * reading the real list's DOM, and the real screen queueing the real command.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { enableDrag, noPlace, said } = vi.hoisted(() => ({ enableDrag: vi.fn(), noPlace: { on: false }, said: vi.fn() }));

vi.mock('../../../../../resources/js/web/seams', () => ({ enableDrag }));
// The real arithmetic and region, with a switch to make a move name no place and a record of what was said.
vi.mock('../../../../../resources/js/web/app/mine/mineRowOrder', async (original) => {
  const real = await original<typeof import('../../../../../resources/js/web/app/mine/mineRowOrder')>();
  return { ...real, neighboursIn: (...args: Parameters<typeof real.neighboursIn>) => (noPlace.on ? null : real.neighboursIn(...args)) };
});
vi.mock('../../../../../resources/js/web/app/mine/useMineRowMove', async (original) => {
  const real = await original<typeof import('../../../../../resources/js/web/app/mine/useMineRowMove')>();
  return { ...real, announce: (text: string) => { said(text); real.announce(text); } };
});
vi.mock('../../../../../resources/js/web/drag/engine', () => ({}));

import { DesktopWork } from '../../screens/DesktopWork';
import { freshDb } from '@piju/core/store/node';
import { applyPull, rememberMe, rememberWorkspaces } from '@piju/core/store/store';
import type { Applicable } from '@piju/core/store/store';
import type { Db } from '@piju/core/store/db';
import type { LinkRow, SectionRow, SpaceRow, TaskRow, Transport, WireRequest } from '@piju/core/wire/types';
import { entries } from '@piju/core/store/queue';
import { findGroup, listGroups } from './mineListDom';
import { listFirst } from './fixture';

const TODAY = '2026-09-05';
const WS = 1;
const ME = 501;
const BOARD = 11;
const TEAM = 12;
const LATER = 21;
const DONE = 22;

const space = (id: number, name: string): SpaceRow => ({
  id, name, color: null, icon: null, icon_emoji: null, icon_url: null, visibility: 'private', archived_at: null, updated_at: null,
});
const section = (id: number, name: string, rank: string, done = false): SectionRow => ({
  id, space_id: BOARD, name, rank, is_done_section: done, updated_at: null,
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
  cursor: 'c1', reset: true, spaces: [], sections: [], tasks: [], links: [], labels: [],
  tombstones: { space: [], section: [], task: [] }, ...over,
});

/** No section: Alpha, Beta, Gamma. Later: Delta. Done: empty. Team (assigned to me): Echo. */
async function dragDb(extra: { tasks?: TaskRow[]; links?: LinkRow[] } = {}): Promise<Db> {
  const db = await freshDb();
  await listFirst(db);
  await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }]);
  await rememberMe(db, { id: ME, name: 'Reader', initials: 'R' });
  await applyPull(db, WS, page({
    personalSpaceId: BOARD,
    spaces: [space(BOARD, 'My board'), space(TEAM, 'Team board')],
    sections: [section(LATER, 'Later', '1'), section(DONE, 'Done', '2', true)],
    tasks: [task(1, 'Alpha'), task(2, 'Beta'), task(3, 'Gamma'), task(4, 'Delta'), task(5, 'Echo', TEAM, { assigned_to: ME }), ...(extra.tasks ?? [])],
    links: [link(1, 'b'), link(2, 'c'), link(3, 'd'), link(4, 'b', LATER), link(5, 'b', null, TEAM), ...(extra.links ?? [])],
  }));
  return db;
}

type Options = {
  itemSelector: string;
  canStart(item: Element): boolean;
  onDrop(dropped: Element, zone: Element, index: number, neighbours: null): void;
  hoverTargets: { onDrop(dragged: Element, el: Element): void }[];
};

const opened: Db[] = [];
afterEach(async () => {
  cleanup(); enableDrag.mockClear(); said.mockClear(); noPlace.on = false;
  await Promise.all(opened.splice(0).map(db => db.close()));
});

async function openMine(db: Db, transport?: Transport): Promise<Options> {
  render(<DesktopWork db={db} today={TODAY} online={transport !== undefined} transport={transport} />);
  fireEvent.click(screen.getByRole('button', { name: 'My tasks' }));
  await findGroup('Later');
  // The ROW engine's registration — the section headings arm their own engine on the same grid (3c).
  const rows = (): Options | undefined => enableDrag.mock.calls.map(([options]) => options as Options)
    .findLast(options => options.itemSelector === '[data-mine-row-for]');
  await waitFor(() => expect(rows()).toBeDefined());
  return rows()!;
}

const item = (id: number): HTMLElement => document.querySelector(`[data-mine-row-for="${id}"]`) as HTMLElement;
const zone = (key: string): HTMLElement => screen.getByTestId(`mine-list-group-${key}`);
const titles = () => listGroups().map(group => [group.name, group.titles]);
const places = async (db: Db) => (await entries(db)).filter(entry => entry.type === 'task.place').map(entry => entry.args);

/** A real press (`rowDrag.ts` records where the row stood), then what the engine does: put the node where the pointer let go. */
function dropBefore(options: Options, id: number, into: HTMLElement, before: HTMLElement | null): void {
  const node = item(id);
  fireEvent.pointerDown(node);
  into.insertBefore(node, before);
  // Synchronous `act`: the render flushes, the queue write (async) has not landed.
  act(() => options.onDrop(node, into, 0, null));
}

describe('dragging a My Tasks row', () => {
  it('never lands a row in another workspace\'s "No section" — nothing is queued', async () => {
    const db = await dragDb();
    opened.push(db);
    await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
    await applyPull(db, 2, page({ personalSpaceId: 31, spaces: [space(31, 'Studio board')], tasks: [task(7, 'Foxtrot', 31)], links: [link(7, 'b', null, 31)] }));
    const options = await openMine(db);

    dropBefore(options, 1, zone('nosection:2'), item(7));
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(await entries(db)).toEqual([]);
  });

  it('reorders within a section: the drop queues task.place with its neighbours and the list keeps the dropped order', async () => {
    const db = await dragDb();
    opened.push(db);
    const options = await openMine(db);

    expect(options.canStart(item(3))).toBe(true);
    dropBefore(options, 3, zone(`nosection:${WS}`), item(1));

    // Drawn at once, before the re-read — the web's optimistic plan.
    expect(titles()[0]).toEqual(['No section', ['Gamma', 'Alpha', 'Beta']]);
    await waitFor(async () => expect(await places(db)).toEqual([{ task_id: 3, section_id: null, before_id: 1 }]));
    // And still so drawn fresh from the store: core's local `task.place` ranked it.
    cleanup();
    await openMine(db);
    expect(titles()[0]).toEqual(['No section', ['Gamma', 'Alpha', 'Beta']]);
  });

  it('moves a row into another section between the rows it landed on, and a second drop keeps the first', async () => {
    const db = await dragDb();
    opened.push(db);
    const options = await openMine(db);

    dropBefore(options, 2, zone(`section:${WS}:${LATER}`), null);
    expect(titles().slice(0, 2)).toEqual([['No section', ['Alpha', 'Gamma']], ['Later', ['Delta', 'Beta']]]);

    dropBefore(options, 1, zone(`section:${WS}:${LATER}`), item(2));
    expect(titles().slice(0, 2)).toEqual([['No section', ['Gamma']], ['Later', ['Delta', 'Alpha', 'Beta']]]);

    await waitFor(async () => expect(await places(db)).toEqual([
      { task_id: 2, section_id: LATER, after_id: 4 },
      { task_id: 1, section_id: LATER, after_id: 4, before_id: 2 },
    ]));
    cleanup();
    await openMine(db);
    expect(titles().slice(0, 2)).toEqual([['No section', ['Gamma']], ['Later', ['Delta', 'Alpha', 'Beta']]]);
  });

  it('files a row at the end of an empty section dropped on its heading, completing it in a done section', async () => {
    const db = await dragDb();
    opened.push(db);
    const options = await openMine(db);

    fireEvent.pointerDown(item(1));
    options.hoverTargets[1].onDrop(item(1), screen.getByTestId(`mine-list-group-head-section:${WS}:${DONE}`));

    await waitFor(async () => expect(await places(db)).toEqual([{ task_id: 1, section_id: DONE, at: 'end' }]));
    await waitFor(() => expect(titles()[2]).toEqual(['Done', ['Alpha']]));
    expect((await db.get<{ completed_at: string | null }>('select completed_at from tasks where id = 1'))?.completed_at).not.toBeNull();
  });

  it('Alt+↓ on the focused row steps it past the next one', async () => {
    const db = await dragDb();
    opened.push(db);
    await openMine(db);

    fireEvent.keyDown(screen.getByTestId('mine-row-row-1'), { key: 'ArrowDown', altKey: true });

    expect(titles()[0]).toEqual(['No section', ['Beta', 'Alpha', 'Gamma']]);
    await waitFor(async () => expect(await places(db)).toEqual([{ task_id: 1, section_id: null, after_id: 2, before_id: 3 }]));
  });

  it('a row homed on another board is not arranged here, and a sorted list drags nothing', async () => {
    const db = await dragDb();
    opened.push(db);
    const options = await openMine(db);

    expect(screen.getByTestId('mine-row-row-5').getAttribute('data-can-arrange')).toBe('0');
    expect(options.canStart(item(5))).toBe(false);
    expect(screen.getByTestId('mine-row-row-1').getAttribute('data-can-arrange')).toBe('1');

    fireEvent.click(screen.getByTestId('mine-sort-trigger'));
    fireEvent.click(screen.getByTestId('mine-sort-add-title'));
    await waitFor(() => expect(document.querySelector('[data-mine-row-for]')).toBeNull());
  });

  it('an unplaceable drop says the web\'s own `move_failed`', async () => {
    const db = await dragDb();
    opened.push(db);
    const options = await openMine(db);
    const stranger = document.createElement('div');
    stranger.setAttribute('data-mine-row-for', '999');
    zone(`section:${WS}:${LATER}`).insertBefore(stranger, item(4));

    dropBefore(options, 1, zone(`section:${WS}:${LATER}`), stranger);

    expect(await screen.findByText('Could not move that')).toBeTruthy();
    expect(await places(db)).toEqual([]);
  });

  it('Alt+↑/↓ says what happened in a live region — "Moved down.", and the section it crossed into', async () => {
    const db = await dragDb();
    opened.push(db);
    await openMine(db);
    const region = () => document.querySelector('.tasks-sr-only[aria-live="polite"]')?.textContent;

    fireEvent.keyDown(screen.getByTestId('mine-row-row-1'), { key: 'ArrowDown', altKey: true });
    await waitFor(() => expect(region()).toBe('Moved down.'));

    fireEvent.keyDown(screen.getByTestId('mine-row-row-3'), { key: 'ArrowDown', altKey: true });
    await waitFor(() => expect(region()).toBe('Moved to Later.'));
    expect(titles()[1]).toEqual(['Later', ['Gamma', 'Delta']]);
  });

  it('Alt+↑/↓ that sends nothing says nothing, as the web returns before announcing', async () => {
    const db = await dragDb();
    opened.push(db);
    await openMine(db);
    noPlace.on = true;

    fireEvent.keyDown(screen.getByTestId('mine-row-row-1'), { key: 'ArrowDown', altKey: true });
    fireEvent.keyDown(screen.getByTestId('mine-row-row-3'), { key: 'ArrowDown', altKey: true });

    await new Promise(resolve => setTimeout(resolve, 20));
    expect(said).not.toHaveBeenCalled();
    expect(await places(db)).toEqual([]);
  });

  it('dwelling onto another row asks for a connection, the reparent being an online verb here', async () => {
    const db = await dragDb();
    opened.push(db);
    const options = await openMine(db);

    fireEvent.pointerDown(item(2));
    options.hoverTargets[0].onDrop(item(2), item(1));

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(await places(db)).toEqual([]);
  });

  it('online, the reparent names the personal board as the web does', async () => {
    const db = await dragDb();
    opened.push(db);
    const requests: WireRequest[] = [];
    const options = await openMine(db, async request => {
      requests.push(request);
      return { status: 200, headers: {}, body: { success: true } };
    });

    fireEvent.pointerDown(item(2));
    options.hoverTargets[0].onDrop(item(2), item(1));

    await waitFor(() => expect(requests.filter(request => request.method !== 'GET').map(request => [request.path, request.body]))
      .toEqual([['/api/v1/tasks/2/parent', { parent_task_id: 1, at: 'end', space_id: BOARD }]]));
  });
});

describe('a second workspace\'s rows, as the web sends them', () => {
  it('a reparent names THE personal board, not the card\'s workspace\'s', async () => {
    const db = await dragDb();
    opened.push(db);
    await rememberWorkspaces(db, [{ id: WS, name: 'Gala', is_default: true }, { id: 2, name: 'Studio', is_default: false }]);
    await applyPull(db, 2, page({
      personalSpaceId: 31,
      spaces: [space(31, 'Studio board')],
      tasks: [task(40, 'Studio one', 31), task(41, 'Studio two', 31)],
      links: [link(40, 'a', null, 31), link(41, 'b', null, 31)],
    }));
    const requests: WireRequest[] = [];
    const options = await openMine(db, async request => {
      requests.push(request);
      return { status: 200, headers: {}, body: { success: true } };
    });

    fireEvent.pointerDown(item(41));
    options.hoverTargets[0].onDrop(item(41), item(40));

    await waitFor(() => expect(requests.filter(request => request.method !== 'GET').map(request => request.body)).toEqual([{ parent_task_id: 40, at: 'end', space_id: BOARD }]));
  });
});

/** Alpha holds two sub-tasks on the personal board, in No section. */
const kidsDb = (): Promise<Db> => dragDb({
  tasks: [task(6, 'Kid one', BOARD, { parent_task_id: 1 }), task(7, 'Kid two', BOARD, { parent_task_id: 1 })],
  links: [link(6, 'e'), link(7, 'f')],
});

const kids = (): string[] => [...document.querySelectorAll('[data-mine-children-of="1"] [data-testid^="mine-row-child-title-"]')]
  .map(node => (node instanceof HTMLInputElement ? node.value : node.textContent ?? ''));
const moves = async (db: Db) => (await entries(db)).filter(entry => entry.type === 'task.move').map(entry => entry.args);

describe('dragging a sub-task, as the web does', () => {
  async function openKids(db: Db): Promise<Options> {
    const options = await openMine(db);
    fireEvent.click(await screen.findByTestId('mine-row-twisty-1'));
    await waitFor(() => expect(kids()).toEqual(['Kid one', 'Kid two']));
    return options;
  }

  it('reorders among its siblings: task.move on its board, drawn at once and kept by the re-read', async () => {
    const db = await kidsDb();
    opened.push(db);
    const options = await openKids(db);
    const siblings = document.querySelector('[data-mine-children-of="1"]') as HTMLElement;

    expect(options.canStart(item(7))).toBe(true);
    dropBefore(options, 7, siblings, item(6));

    expect(kids()).toEqual(['Kid two', 'Kid one']);
    await waitFor(async () => expect(await moves(db)).toEqual([{ task_id: 7, space_id: BOARD, section_id: null, before_id: 6 }]));
    expect(kids()).toEqual(['Kid two', 'Kid one']);
    expect(await places(db)).toEqual([]);
  });

  it('reorders a sub-task homed on a team board on THE personal board, never the team\'s', async () => {
    const db = await dragDb({
      tasks: [task(6, 'Kid one', TEAM, { parent_task_id: 1 }), task(7, 'Kid two', TEAM, { parent_task_id: 1 })],
      links: [link(6, 'e', null, TEAM), link(7, 'f', null, TEAM)],
    });
    opened.push(db);
    const options = await openKids(db);

    dropBefore(options, 7, document.querySelector('[data-mine-children-of="1"]') as HTMLElement, item(6));

    await waitFor(async () => expect(await moves(db)).toEqual([{ task_id: 7, space_id: BOARD, section_id: null, before_id: 6 }]));
  });

  it('Alt+↑ steps a sub-task past its sibling and says so', async () => {
    const db = await kidsDb();
    opened.push(db);
    await openKids(db);

    fireEvent.keyDown(screen.getByTestId('mine-row-child-row-7'), { key: 'ArrowUp', altKey: true });

    expect(kids()).toEqual(['Kid two', 'Kid one']);
    await waitFor(async () => expect(await moves(db)).toEqual([{ task_id: 7, space_id: BOARD, section_id: null, before_id: 6 }]));
    await waitFor(() => expect(document.querySelector('.tasks-sr-only')?.textContent).toBe('Moved up.'));
  });

  it('lifting one out to the top level, or into another branch, is the reparent: online only', async () => {
    const db = await kidsDb();
    opened.push(db);
    const options = await openKids(db);

    dropBefore(options, 6, zone(`nosection:${WS}`), item(2));

    expect((await screen.findAllByText('Needs a connection')).length).toBeGreaterThan(0);
    expect(await moves(db)).toEqual([]);
    expect(await places(db)).toEqual([]);
    expect(kids()).toEqual(['Kid one', 'Kid two']);
  });
});
