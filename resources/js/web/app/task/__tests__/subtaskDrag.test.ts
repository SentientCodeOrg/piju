/**
 * `web/app/task/subtaskDrag.ts` — the sub-task list's own drag registration,
 * and the two functions round 5's triage (`tasks-subtask-reorder.test.mjs`)
 * found with zero coverage anywhere: `idsIn()` and the `onDrop` callback
 * `armSubtaskDrag` hands the engine.
 *
 * ⚠️ THE OLD ALGORITHM IS GONE, AND THIS IS NOT A PORT OF IT. Vanilla's
 * `subtaskOrderAfter()` clamped an index and reinserted an id into a copy of
 * the list; `idsIn()` does neither; it just reads `[data-subtask-row]` off
 * the live DOM once the engine's own `insertBefore` has already run, in
 * whatever order they now sit in. The questions this file asks are the ones
 * that shape, not the retired arithmetic.
 *
 * ⚠️ THE REAL `web/drag/engine.ts` IS LOADED, NOT MOCKED, matching
 * `web/__tests__/noteDrag.test.ts` (this file's own template, cited by
 * `subtaskDrag.ts`'s own docblock as "the long form"): a bare side-effect
 * import, first, so the module cache already holds the engine by the time
 * `armSubtaskDrag`'s own dynamic `import('../../drag/engine')` asks for it,
 * and `window.TasksDrag` is not reassigned over the stub `enable` installed
 * in `beforeEach`. Only `enable` is stubbed — everything under test here is
 * `subtaskDrag.ts`'s OWN code, run for real.
 */

// A bare side-effect import of the engine module, first — see this file's
// own docblock and `noteDrag.test.ts`'s, which states the reason in full.
import '../../../drag/engine';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { armSubtaskDrag, type SubtaskDragHandlers } from '../subtaskDrag';

/**
 * The one options shape `enableDrag()` (`web/seams.ts:1601`) forwards to
 * `window.TasksDrag.enable` — named here, not imported, for the same reason
 * `noteDrag.test.ts` names its own: `web/seams.ts`'s `DragOptions` is not
 * exported, and only the fields `subtaskDrag.ts` actually passes belong in a
 * test of it.
 */
interface DragOptions {
  container: Element;
  itemSelector: string;
  zoneSelector: string;
  handleSelector?: string;
  requireHandle?: boolean;
  preview?(item: Element): string;
  onDrop(
    dropped: Element,
    zone: Element,
    index: number,
    neighbours: { after_id: string | null; before_id: string | null } | null
  ): void;
}

interface DragGlobals {
  enable(options: DragOptions): void;
}

function engine(): DragGlobals {
  return (window as unknown as { TasksDrag: DragGlobals }).TasksDrag;
}

let registered: DragOptions[] = [];

beforeEach(() => {
  document.body.innerHTML = '';
  registered = [];

  // The real module is already loaded (see this file's docblock); only
  // `enable` is stood in for, so the options bag can be read without a real
  // pointer gesture — jsdom has no layout for the engine's own hit-testing to
  // run against anyway.
  engine().enable = (options: DragOptions): void => {
    registered.push(options);
  };
});

/**
 * Arm one fresh list. ⚠️ A NEW CONTAINER EVERY TIME — `subtaskDrag.ts` keeps
 * a module-level `WeakSet` of containers already armed, so re-arming the SAME
 * element registers nothing and the assertions below would read a stale bag.
 */
async function arm(handlers: Partial<SubtaskDragHandlers> = {}): Promise<{
  container: HTMLElement;
  options: DragOptions;
  handlers: SubtaskDragHandlers;
}> {
  const container = document.createElement('div');

  container.setAttribute('data-subtask-list', '');
  document.body.appendChild(container);

  const full: SubtaskDragHandlers = {
    onDropped: vi.fn(),
    ...handlers,
  };

  registered = [];
  await armSubtaskDrag(container, full);

  return { container, options: registered[0], handlers: full };
}

/** One sub-task row, shaped the way `TaskDetailView.tsx` renders it. */
function row(into: Element, id: number | string): HTMLElement {
  const el = document.createElement('div');

  el.setAttribute('data-subtask-row', '');
  el.setAttribute('data-task-id', String(id));

  const grip = document.createElement('div');

  grip.setAttribute('data-subtask-grip', '');
  el.appendChild(grip);
  into.appendChild(el);

  return el;
}

describe('what is registered', () => {
  it('arms the container as its own zone, with the grip required', async () => {
    const { container, options } = await arm();

    expect(options.container).toBe(container);
    expect(options.itemSelector).toBe('[data-subtask-row]');
    expect(options.zoneSelector).toBe('[data-subtask-list]');
    expect(options.handleSelector).toBe('[data-subtask-grip]');
    expect(options.requireHandle).toBe(true);
  });

  it('arms one container once, however many times it is called', async () => {
    const { container, handlers } = await arm();

    registered = [];
    await armSubtaskDrag(container, handlers);

    expect(registered).toHaveLength(0);
  });

  it('keeps the LATEST handlers even where it will not re-arm', async () => {
    const { container, options } = await arm({ onDropped: vi.fn() });
    const second = { onDropped: vi.fn() };

    await armSubtaskDrag(container, second);

    row(container, 1);
    options.onDrop(container.querySelector('[data-subtask-row]') as Element, container, 0, null);

    expect(second.onDropped).toHaveBeenCalledTimes(1);
  });
});

/**
 * `idsIn()` (`subtaskDrag.ts:97-101`) — read off the live DOM at drop time,
 * never carried from wherever the drag began.
 */
describe('idsIn — the order onDropped reports', () => {
  it('reads every row in the order the DOM holds them, not the order they were built', async () => {
    const { container, options, handlers } = await arm();

    row(container, 10);
    row(container, 20);
    const moving = row(container, 30);

    // What the engine has already done by the time `onDrop` runs: the row
    // dragged to the front is now the container's first child.
    container.insertBefore(moving, container.firstChild);

    options.onDrop(moving, container, 0, null);

    expect(handlers.onDropped).toHaveBeenCalledWith(
      expect.objectContaining({ ids: [30, 10, 20] })
    );
  });

  it('the guard — a malformed data-task-id is dropped from the order, not coerced into it', async () => {
    const { container, options, handlers } = await arm();

    row(container, 10);
    row(container, 'not-a-number'); // Number('not-a-number') is NaN — not an integer.
    row(container, 0); // fails id > 0.
    row(container, -3); // fails id > 0.
    const moving = row(container, 20);

    container.insertBefore(moving, container.firstChild);

    options.onDrop(moving, container, 0, null);

    expect(handlers.onDropped).toHaveBeenCalledWith(expect.objectContaining({ ids: [20, 10] }));
  });
});

/**
 * `onDrop` (`subtaskDrag.ts:205-226`) — the callback the engine hands the
 * moved node, the zone, the index and the neighbour pair, and what this file
 * does with all four: read the zone first, restore the node to where the
 * gesture found it, THEN hand the answer to the caller.
 */
describe('onDrop', () => {
  it('reports the moved id, the index and the neighbour pair, and restores the DOM', async () => {
    const { container, options, handlers } = await arm();

    row(container, 10);
    const moving = row(container, 20);
    row(container, 30);

    // The origin is recorded on the way down, before the engine touches it —
    // `subtaskDrag.ts`'s own `pointerdown` listener, capture phase.
    moving.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    // …and then the engine physically moves it, which is the whole reason
    // this file restores afterwards: React must never see a child it did not
    // author move under it.
    container.insertBefore(moving, container.firstChild);

    options.onDrop(moving, container, 0, { after_id: null, before_id: '10' });

    expect(handlers.onDropped).toHaveBeenCalledWith({
      subtaskId: 20,
      index: 0,
      afterId: null,
      beforeId: '10',
      ids: [20, 10, 30],
    });

    // Back between 10 and 30, exactly where it started — so React's DOM
    // matches React's model until the state update this call triggers redraws
    // it from `ids`.
    const order = Array.from(container.querySelectorAll('[data-subtask-row]')).map((el) =>
      el.getAttribute('data-task-id')
    );

    expect(order).toEqual(['10', '20', '30']);
  });

  it('both neighbours null reads as two real nulls here — `at: "start"` is the CALLER’S translation, not this file’s', async () => {
    const { container, options, handlers } = await arm();

    const moving = row(container, 5);

    moving.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    options.onDrop(moving, container, 0, null);

    expect(handlers.onDropped).toHaveBeenCalledWith(
      expect.objectContaining({ afterId: null, beforeId: null })
    );
  });

  it('the guard — a malformed dropped id reports nothing, but still restores the node', async () => {
    const { container, options, handlers } = await arm();

    const other = row(container, 1);
    const moving = document.createElement('div');

    moving.setAttribute('data-subtask-row', '');
    moving.setAttribute('data-task-id', 'not-a-number');
    container.appendChild(moving);

    moving.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    // The engine moves it to the front regardless of whether its id parses.
    container.insertBefore(moving, container.firstChild);

    options.onDrop(moving, container, 0, null);

    expect(handlers.onDropped).not.toHaveBeenCalled();
    // Restored to right after `other`, where it was built.
    expect(moving.previousElementSibling).toBe(other);
  });

  it('a drop with no recorded origin (no pointerdown reached the container) still reports, just without a restore', async () => {
    const { container, options, handlers } = await arm();

    const moving = row(container, 7);

    // No `pointerdown` dispatched — `rowOrigin` is still null, the state
    // `armSubtaskDrag` starts every fresh arm in.
    options.onDrop(moving, container, 0, null);

    expect(handlers.onDropped).toHaveBeenCalledWith(
      expect.objectContaining({ subtaskId: 7 })
    );
  });
});
