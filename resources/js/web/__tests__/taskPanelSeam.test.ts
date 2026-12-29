/**
 * `web/seams.ts`'s `openDrawer`/`closeDrawer` — **as they stand with
 * work-surfaces page 10 stage 2 ON**, which is to say pointed at
 * `taskPanelStore.ts` rather than at the vanilla drawer.
 *
 * ⚠️ THIS FILE HAS ASSERTED BOTH CONTRACTS, TWICE EACH, AND THAT IS THE POINT
 * OF SAYING SO HERE. It described the panel's shape while stage 2 was being
 * built; it was rewritten to the vanilla's when the flip was withdrawn on
 * 2026-09-08 (four red tests describing a product that does not exist is
 * worse than none); and it is back to the panel's now that the flip has
 * landed the same day. The previous version left the specification of this
 * one in its own docblock so it would not be rediscovered — what follows is
 * that list, now executable.
 *
 * ⚠️ AND `seams.ts` WAS THE FIFTH EDIT, NOT ONE OF THE FOUR. `inertia.blade.php`'s
 * note enumerated the flip as four edits — the include, `Shell.tsx`,
 * these two functions, and the two PHP tests — and this file is the one it
 * does not name. It went red on the full `npm run test:web` and on nothing
 * narrower: `seams.test.ts`, the chrome tests and `TaskPanelHost.test.tsx` all
 * pass either way, because none of them exercises these two functions.
 *
 * ⚠️ `loadDrawer()` IS MOCKED, the same way `schedule-load.test.ts` mocks it —
 * the real one imports twelve modules (fourteen before round 5 dropped
 * `task-drawer.js` and `agenda.js` from the list — see `drawer.ts`'s own
 * docblock) in an order this file has no business duplicating. Here it is a
 * promise this file controls and
 * DELIBERATELY NEVER SETTLES in the ordering test, because "the store is
 * written while that import is still pending" is the whole contract: a
 * regression to `await loadDrawer()` would hang there rather than pass.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { loadDrawer } = vi.hoisted(() => ({
  loadDrawer: vi.fn(() => Promise.resolve()),
}));

vi.mock('../drawer', () => ({ loadDrawer }));

import { closeTaskPanel, openTaskPanel, readTaskPanel } from '../app/task/taskPanelStore';
import { closeDrawer, openDrawer } from '../seams';

beforeEach(() => {
  loadDrawer.mockClear();
  loadDrawer.mockImplementation(() => Promise.resolve());
  closeTaskPanel();

  // ⚠️ AND THE VANILLA'S API IS PUT ON THE DOCUMENT ON PURPOSE, in a file
  // about the seam that must now ignore it. On an Inertia document
  // `task-drawer.js` used to early-return before assigning either member;
  // round 5 deleted it outright, so this is not a state the product reaches
  // either way — it is the one arrangement under which a regression to
  // `seams().TasksDrawer?.open?.()` would still LOOK like it worked. The
  // assertions below are what make that visible.
  (window as unknown as Record<string, unknown>).TasksDrawer = { open: vi.fn(), close: vi.fn() };
});

describe('openDrawer', () => {
  it('writes the store, and never asks the vanilla module to open anything', () => {
    const vanilla = (window as unknown as { TasksDrawer: { open: ReturnType<typeof vi.fn> } }).TasksDrawer;

    openDrawer(7);

    expect(readTaskPanel()).toEqual({ taskId: 7 });
    expect(vanilla.open).not.toHaveBeenCalled();
  });

  it('passes a string task id through unchanged', () => {
    openDrawer('7');

    expect(readTaskPanel()).toEqual({ taskId: '7' });
  });

  /**
   * ⚠️ THE PENDING IMPORT IS THE POINT, NOT THE PAIR OF CALLS. `TaskPanelHost`
   * fetches the task itself off the store, so nothing about opening the panel
   * waits on `loadDrawer()`. A regression to `await loadDrawer()` — the shape
   * this function carried while the flip was withdrawn — would leave the store
   * closed at the moment this reads it, because the mock below never settles.
   */
  it('writes the store synchronously, while loadDrawer() is still pending', () => {
    loadDrawer.mockImplementationOnce(() => new Promise<void>(() => {}));

    openDrawer(7);

    expect(readTaskPanel()).toEqual({ taskId: 7 });
  });

  /**
   * ⚠️ THE WARM-UP STAYS, AND IT IS NOT DEAD. `filePreview()` reads
   * `window.TasksFilePreview`, a global only `loadDrawer()`'s chunk puts on the
   * document, and `Home.tsx`'s `onOpenFile` has no loader of its own — see
   * `openDrawer`'s own docblock. Dropping this call would make "open a file
   * from Home" silently do nothing on a page where nothing had opened the
   * panel first.
   */
  it('warms the drawer chunk once per press', () => {
    openDrawer(7);

    expect(loadDrawer).toHaveBeenCalledTimes(1);
  });

  /**
   * ⚠️ A FAILED WARM-UP MUST NOT REACH THE PRESS. `loadDrawer()` swallows its
   * own failure today, so this is a guard against that changing rather than a
   * case the product reaches — but the panel does not depend on the chunk, and
   * a rejected warm-up that threw out of a press would take the panel with it.
   */
  it('opens the panel even when the warm-up fails', () => {
    loadDrawer.mockImplementationOnce(() => Promise.reject(new Error('chunk 404')));

    expect(() => openDrawer(7)).not.toThrow();
    expect(readTaskPanel()).toEqual({ taskId: 7 });
  });
});

describe('closeDrawer', () => {
  it('puts the store back to closed, and never asks the vanilla module', () => {
    const vanilla = (window as unknown as { TasksDrawer: { close: ReturnType<typeof vi.fn> } }).TasksDrawer;

    openTaskPanel(7);
    closeDrawer();

    expect(readTaskPanel()).toEqual({ taskId: null });
    expect(vanilla.close).not.toHaveBeenCalled();
  });

  it('does nothing, and does not throw, when the panel is already closed', () => {
    expect(() => closeDrawer()).not.toThrow();
    expect(readTaskPanel()).toEqual({ taskId: null });
  });
});
