/**
 * `MatrixHost` — `/mine?view=matrix`: the quadrants drawn from the wire and
 * the one write a drop means.
 *
 * ⚠️ THE REAL `MineMatrixView` AND `MineCard` RENDER, and the engine is armed
 * through the real `armCardDrag` — only `seams.enableDrag` is a spy, so the
 * options it receives are the ones the real engine would get. The drop is then
 * driven through those options' `onDrop` with the real rendered card and the
 * real rendered zone: the lane key is read off the DOM exactly as a gesture
 * would, and a selector that matched nothing in this markup would fail here.
 */

import { act, render, screen, waitFor } from '@testing-library/react';
import '../../../dueLabel';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { routerVisitSpy, enableDrag } = vi.hoisted(() => ({ routerVisitSpy: vi.fn(), enableDrag: vi.fn() }));

vi.mock('@inertiajs/react', () => ({ router: { visit: routerVisitSpy } }));
vi.mock('../../../drag/engine', () => ({}));
vi.mock('../../../seams', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../seams')>()), enableDrag }));
vi.mock('../../../chrome/quickAddStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../chrome/quickAddStore')>()),
  openQuickAdd: vi.fn(),
}));

import { MatrixHost } from '../MatrixHost';
import type { MineMatrixProps, MineTaskRow } from '../props';

const TODAY = '2026-09-10';

const icon = (glyph: string): React.ReactNode => <i className={glyph} aria-hidden />;
const task = (over: Partial<MineTaskRow> & { id: number; title: string }): MineTaskRow => ({ spaceId: 4, canEdit: true, rank: 'a', ...over });

const filters = {
  assignee: null, creator: null, priority: null, kind: null, label: null, search: null, hideDone: false, pinned: false,
  held: false, due: null, created: null, modified: null, completed: null, space: null, workspace: null, field: null,
  fieldOp: null, fieldValue: null, fieldType: null, fieldIds: [],
};

function pageWith(over: Record<string, unknown> = {}) {
  return {
    view: 'matrix' as const,
    scope: 'all' as const,
    filters,
    labels: [],
    spaces: [],
    ceiling: 258,
    total: 5,
    fetchMoreOnly: ['tasks'],
    truncatedNote: null,
    schedule: { today: TODAY },
    tasks: [
      task({ id: 1, title: 'Ship it', priority: 'high', dueDate: '2026-09-11' }),
      task({ id: 2, title: 'Plan the year', priority: 'urgent' }),
      task({ id: 3, title: 'Answer mail', dueDate: '2026-09-09', overdue: true, priority: 'low' }),
      task({ id: 4, title: 'Tidy desk' }),
    ],
    assignedGroup: { tasks: [task({ id: 5, title: 'Colleague card', priority: 'high', dueDate: '2026-09-12', canEdit: undefined })] },
    people: {},
    sections: [],
    fields: [],
    fieldValues: {},
    colourMap: {},
    assignable: [],
    pickerSpaceId: 4,
    collaboratorsIncludeReader: false,
    repeats: [],
    blocked: {},
    ...over,
  } as unknown as MineMatrixProps & { schedule: { today: string }; truncatedNote: string | null };
}

interface Options {
  onDrop(dropped: Element, zone: Element, index: number, neighbours: null): Promise<void>;
  accepts(item: Element | null, zone: Element): boolean;
}

function armed(): Options {
  expect(enableDrag).toHaveBeenCalled();

  return enableDrag.mock.calls[enableDrag.mock.calls.length - 1][0] as Options;
}

const card = (id: number): Element => document.querySelector(`[data-task-row][data-task-id="${id}"]`)!;
const zoneOf = (quadrant: string): Element => document.querySelector(`[data-lane-key="${quadrant}"] [data-tasks-dropzone]`)!;
const quadrantOfCard = (id: number): string | null => card(id).closest('[data-lane-key]')!.getAttribute('data-lane-key');

function answering(): ReturnType<typeof vi.fn> {
  const fetching = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

  vi.stubGlobal('fetch', fetching);

  return fetching;
}

const sent = (fetching: ReturnType<typeof vi.fn>) =>
  fetching.mock.calls.map(([url, init]) => ({ url: String(url), body: JSON.parse(String((init as RequestInit).body)) }));

beforeEach(() => {
  document.head.innerHTML = '<meta name="csrf-token" content="t">';
  (window as unknown as Record<string, unknown>).PijuT = (key: string, params?: Record<string, string | number>) =>
    params === undefined ? key : `${key} ${Object.values(params).join('/')}`;
  vi.clearAllMocks();
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).PijuT;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('MatrixHost', () => {
  it('files every open task under the quadrant its priority and date name, by the reader’s today', () => {
    render(<MatrixHost page={pageWith()} icon={icon} />);

    expect([1, 2, 3, 4, 5].map(quadrantOfCard)).toEqual(['do', 'plan', 'delegate', 'drop', 'do']);
    expect(screen.getByTestId('mine-matrix-view-count-do').textContent).toBe('2');
  });

  it('draws nothing for a finished task and says how many it left off when it is cut short', () => {
    render(<MatrixHost page={pageWith({ total: 9, assignedGroup: { tasks: [] }, tasks: [task({ id: 1, title: 'a' }), task({ id: 2, title: 'b', done: true })] })} icon={icon} />);

    expect(document.querySelectorAll('[data-task-row]')).toHaveLength(1);
    expect(screen.getByTestId('mine-matrix-view-footer').textContent).toBe('matrix_showing 1/9');
  });

  it('draws the Mine empty state when nothing is open', () => {
    render(<MatrixHost page={pageWith({ total: 0, tasks: [], assignedGroup: { tasks: [] } })} icon={icon} />);

    expect(screen.getByTestId('mine-empty')).toBeTruthy();
  });

  it('dropping a do-now task into Drop lowers its priority and pushes its date to today + 3', async () => {
    const fetching = answering();

    render(<MatrixHost page={pageWith()} icon={icon} />);
    await waitFor(() => expect(enableDrag).toHaveBeenCalled());
    await act(async () => { await armed().onDrop(card(1), zoneOf('drop'), 0, null); });

    expect(sent(fetching)).toEqual([
      { url: '/items/1/update', body: { priority: 'medium' } },
      { url: '/items/1/schedule', body: { due_date: '2026-09-13' } },
    ]);
    expect(quadrantOfCard(1)).toBe('drop');
    expect(routerVisitSpy).toHaveBeenCalled();
  });

  it('dropping an undated task into Do now sets high and today, and into its own quadrant sends nothing', async () => {
    const fetching = answering();

    render(<MatrixHost page={pageWith()} icon={icon} />);
    await waitFor(() => expect(enableDrag).toHaveBeenCalled());
    await act(async () => { await armed().onDrop(card(4), zoneOf('do'), 0, null); });

    expect(sent(fetching)).toEqual([
      { url: '/items/4/update', body: { priority: 'high' } },
      { url: '/items/4/schedule', body: { due_date: TODAY } },
    ]);

    fetching.mockClear();
    await act(async () => { await armed().onDrop(card(2), zoneOf('plan'), 0, null); });
    expect(fetching).not.toHaveBeenCalled();
  });

  it('offers no quadrant to a row the reader cannot edit, so it cannot be dragged', async () => {
    const fetching = answering();

    render(<MatrixHost page={pageWith()} icon={icon} />);
    await waitFor(() => expect(enableDrag).toHaveBeenCalled());

    expect(armed().accepts(card(5), zoneOf('plan'))).toBe(false);
    expect(armed().accepts(card(1), zoneOf('plan'))).toBe(true);
    expect(fetching).not.toHaveBeenCalled();
  });

  it('drops its guess when the server refuses', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'no' }), { status: 422, headers: { 'Content-Type': 'application/json' } })));

    render(<MatrixHost page={pageWith()} icon={icon} />);
    await waitFor(() => expect(enableDrag).toHaveBeenCalled());
    await act(async () => { await expect(armed().onDrop(card(1), zoneOf('drop'), 0, null)).rejects.toThrow(); });

    expect(quadrantOfCard(1)).toBe('do');
  });

  it('re-reads the page when only the second write is refused: the first one landed', async () => {
    const ok = () => new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const no = () => new Response(JSON.stringify({ message: 'no' }), { status: 422, headers: { 'Content-Type': 'application/json' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(no()));

    render(<MatrixHost page={pageWith()} icon={icon} />);
    await waitFor(() => expect(enableDrag).toHaveBeenCalled());
    await act(async () => { await expect(armed().onDrop(card(1), zoneOf('drop'), 0, null)).rejects.toThrow(); });

    expect(routerVisitSpy).toHaveBeenCalled();
  });
});
