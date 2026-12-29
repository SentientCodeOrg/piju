/**
 * `useMineLive` — `home/useLive.ts`'s 120 ms coalescing, ported a second
 * time onto `/mine`, plus the two things Home never needed: honouring the
 * reader's "hold" preference (`live.js`'s `TASKS_LIVE.hold`) and a real busy
 * check for a screen with inline field edits and a task composer. See the
 * hook's own docblock for the full argument; this file pins the behaviour.
 */

import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HELD_APPLIED_EVENT, LIVE_EVENTS, mineListIsBusy, REASK_AFTER_MS, RETRY_WHILE_BUSY_MS, useMineLive, type UseMineLiveOptions } from '../useMineLive';

function dispatchSpaceChanged(held: boolean): void {
  document.dispatchEvent(
    new CustomEvent('tasks:space-changed', { detail: { space_id: 1, task_id: null, by: null, held } })
  );
}

function renderLive(reask: () => void, paused?: () => boolean) {
  return renderHook((props: UseMineLiveOptions) => useMineLive(props), {
    initialProps: { reask, paused },
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the window', () => {
  it('is home/useLive.ts\'s own 120 ms', () => {
    expect(REASK_AFTER_MS).toBe(120);
  });

  it('re-asks once, 120 ms after the FIRST event', () => {
    const reask = vi.fn();

    renderLive(reask, () => false);

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(60);

    // A second write inside the window must not push the answer back.
    document.dispatchEvent(new CustomEvent('tasks:date-changed'));
    vi.advanceTimersByTime(60);

    expect(reask).toHaveBeenCalledTimes(1);
  });

  it('answers a later event with a second ask — first-wins, not a trailing debounce', () => {
    const reask = vi.fn();

    renderLive(reask, () => false);

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(120);
    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(120);

    expect(reask).toHaveBeenCalledTimes(2);
  });

  /**
   * ⚠️ THREE OF THE FOUR, AND `tasks:space-changed` IS THE EXCEPTION. It is
   * the only one `live.js` schedules its OWN refresh for, which on a rootless
   * page now ends at the reask this hook adopted — so answering it here too
   * cost a colleague's single message two full Inertia visits. Found by
   * review, 2026-09-10; see "does NOT re-ask for tasks:space-changed" below.
   */
  it.each(LIVE_EVENTS.filter((name) => name !== 'tasks:space-changed'))('listens for %s', (name) => {
    const reask = vi.fn();

    renderLive(reask, () => false);

    document.dispatchEvent(new CustomEvent(name));
    vi.advanceTimersByTime(120);

    expect(reask).toHaveBeenCalledTimes(1);
  });

  it('does NOT re-ask for tasks:space-changed — live.js\'s own settle owns that one', () => {
    const reask = vi.fn();

    renderLive(reask, () => false);

    document.dispatchEvent(new CustomEvent('tasks:space-changed', { detail: { space_id: 1, task_id: null, by: null, held: false } }));
    vi.advanceTimersByTime(2000);

    expect(reask).not.toHaveBeenCalled();
  });

  it('does not listen for the Blade swap it replaced', () => {
    const reask = vi.fn();

    renderLive(reask, () => false);

    document.dispatchEvent(new CustomEvent('tasks:view-redrawn'));
    vi.advanceTimersByTime(500);

    expect(reask).not.toHaveBeenCalled();
  });

  it('stops listening, and cancels a pending ask, when the screen goes', () => {
    const reask = vi.fn();
    const view = renderLive(reask, () => false);

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    view.unmount();
    vi.advanceTimersByTime(500);

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(500);

    expect(reask).not.toHaveBeenCalled();
  });

  it('calls the CURRENT render callback, not the first one', () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = renderHook((props: UseMineLiveOptions) => useMineLive(props), {
      initialProps: { reask: first, paused: () => false },
    });

    view.rerender({ reask: second, paused: () => false });

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(120);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('honouring hold', () => {
  it('ignores a held tasks:space-changed entirely — not queued, not delayed', () => {
    const reask = vi.fn();

    renderLive(reask, () => false);

    dispatchSpaceChanged(true);
    vi.advanceTimersByTime(5000);

    expect(reask).not.toHaveBeenCalled();
  });

  it('leaves a FREE tasks:space-changed to live.js\'s own settle, the same as a held one', () => {
    const reask = vi.fn();

    renderLive(reask, () => false);

    dispatchSpaceChanged(false);
    vi.advanceTimersByTime(2000);

    // ⚠️ NOT A LOST UPDATE. `live.js` schedules its own refresh for this same
    // message and, finding no root, calls the reask this hook adopted — which
    // is the one visit the page now pays.
    expect(reask).not.toHaveBeenCalled();
  });

  it('does not throw on a bare tasks:space-changed with no detail at all', () => {
    const reask = vi.fn();

    renderLive(reask, () => false);

    expect(() => document.dispatchEvent(new CustomEvent('tasks:space-changed'))).not.toThrow();

    vi.advanceTimersByTime(2000);

    expect(reask).not.toHaveBeenCalled();
  });

  it('re-asks on the apply event, after a held message was ignored', () => {
    const reask = vi.fn();

    renderLive(reask, () => false);

    dispatchSpaceChanged(true);
    vi.advanceTimersByTime(5000);
    expect(reask).not.toHaveBeenCalled();

    document.dispatchEvent(new CustomEvent(HELD_APPLIED_EVENT));
    vi.advanceTimersByTime(120);

    expect(reask).toHaveBeenCalledTimes(1);
  });

  it('folds the apply event into the SAME 120 ms window as any other trigger', () => {
    const reask = vi.fn();

    renderLive(reask, () => false);

    document.dispatchEvent(new CustomEvent(HELD_APPLIED_EVENT));
    vi.advanceTimersByTime(60);
    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(60);

    expect(reask).toHaveBeenCalledTimes(1);
  });
});

describe('paused()', () => {
  /**
   * ⚠️ THE RE-ARM WAITS `RETRY_WHILE_BUSY_MS`, NOT THE COALESCING WINDOW —
   * `live.js:87` chose 1500 for its own retry and wrote a long warning
   * (`:490-517`) about the version that used 0: "A retry that finds the reader
   * still busy asks for another immediately… for as long as focus stays in a
   * field." 120 ms is not 0, but it is not a retry interval either. Found by
   * review, 2026-09-10.
   */
  it('re-arms at the retry interval rather than dropping the ask while paused', () => {
    const reask = vi.fn();
    let busy = true;

    renderLive(reask, () => busy);

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(REASK_AFTER_MS);
    expect(reask).not.toHaveBeenCalled();

    // Still nothing a coalescing window later: the retry is twelve times that.
    vi.advanceTimersByTime(REASK_AFTER_MS);
    expect(reask).not.toHaveBeenCalled();

    busy = false;
    vi.advanceTimersByTime(RETRY_WHILE_BUSY_MS);
    expect(reask).toHaveBeenCalledTimes(1);
  });

  it('defaults to mineListIsBusy() when the caller supplies nothing', () => {
    const reask = vi.fn();

    document.body.classList.add('tasks-dragging');

    try {
      renderLive(reask);

      document.dispatchEvent(new CustomEvent('tasks:task-updated'));
      vi.advanceTimersByTime(REASK_AFTER_MS);
      expect(reask).not.toHaveBeenCalled();

      document.body.classList.remove('tasks-dragging');
      vi.advanceTimersByTime(RETRY_WHILE_BUSY_MS);
      expect(reask).toHaveBeenCalledTimes(1);
    } finally {
      document.body.classList.remove('tasks-dragging');
    }
  });
});

describe('mineListIsBusy()', () => {
  it('is true while the body carries tasks-dragging', () => {
    document.body.classList.add('tasks-dragging');

    try {
      expect(mineListIsBusy()).toBe(true);
    } finally {
      document.body.classList.remove('tasks-dragging');
    }
  });

  it('is true while an input is focused', () => {
    const el = document.createElement('input');

    document.body.appendChild(el);
    el.focus();

    try {
      expect(mineListIsBusy()).toBe(true);
    } finally {
      el.blur();
      el.remove();
    }
  });

  it('is true while a textarea is focused', () => {
    const el = document.createElement('textarea');

    document.body.appendChild(el);
    el.focus();

    try {
      expect(mineListIsBusy()).toBe(true);
    } finally {
      el.blur();
      el.remove();
    }
  });

  it('is true while a select is focused', () => {
    const el = document.createElement('select');

    document.body.appendChild(el);
    el.focus();

    try {
      expect(mineListIsBusy()).toBe(true);
    } finally {
      el.blur();
      el.remove();
    }
  });

  it('is true while a contenteditable element is focused — the rich task composer', () => {
    // ⚠️ `isContentEditable` FORCED RATHER THAN SET VIA THE ATTRIBUTE. jsdom
    // does not compute this getter from `contenteditable="true"` the way a
    // real browser does (a long-standing jsdom gap, not a product bug), so
    // this pins the BRANCH — "if the focused element says it is editable" —
    // directly, the same way vanilla's busy() reads it.
    const el = document.createElement('div');

    Object.defineProperty(el, 'isContentEditable', { value: true, configurable: true });
    el.tabIndex = 0;
    document.body.appendChild(el);
    el.focus();

    try {
      expect(mineListIsBusy()).toBe(true);
    } finally {
      el.blur();
      el.remove();
    }
  });

  it('is false with nothing focused and no drag in flight', () => {
    expect(mineListIsBusy()).toBe(false);
  });

  it('is false when a plain button is focused — not a text-holding control', () => {
    const el = document.createElement('button');

    document.body.appendChild(el);
    el.focus();

    try {
      expect(mineListIsBusy()).toBe(false);
    } finally {
      el.blur();
      el.remove();
    }
  });
});

describe('adopting view-refresh.js\'s fallback seam', () => {
  afterEach(() => {
    delete (window as unknown as { TasksViewRefresh?: unknown }).TasksViewRefresh;
  });

  it('does nothing, and does not throw, when TasksViewRefresh has not loaded', () => {
    const reask = vi.fn();

    expect(() => renderLive(reask, () => false)).not.toThrow();
  });

  it('adopts on mount and disposes on unmount', () => {
    const dispose = vi.fn();
    const adopt = vi.fn().mockReturnValue(dispose);

    (window as unknown as { TasksViewRefresh?: { adopt: typeof adopt } }).TasksViewRefresh = { adopt };

    const reask = vi.fn();
    const view = renderLive(reask, () => false);

    expect(adopt).toHaveBeenCalledTimes(1);
    expect(adopt).toHaveBeenCalledWith(expect.any(Function));
    expect(dispose).not.toHaveBeenCalled();

    view.unmount();

    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('the adopted function calls the CURRENT reask, not a stale one', () => {
    let adopted: (() => void) | undefined;
    const adopt = vi.fn((fn: () => void) => {
      adopted = fn;

      return () => {};
    });

    (window as unknown as { TasksViewRefresh?: { adopt: typeof adopt } }).TasksViewRefresh = { adopt };

    const first = vi.fn();
    const second = vi.fn();
    const view = renderHook((props: UseMineLiveOptions) => useMineLive(props), {
      initialProps: { reask: first, paused: () => false },
    });

    view.rerender({ reask: second, paused: () => false });

    adopted?.();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

/**
 * The other order — a screen that mounted BEFORE `view-refresh.js` loaded.
 *
 * ⚠️ THIS IS THE ORDER THAT ACTUALLY HAPPENS, AND IT WAS BROKEN. On an Inertia
 * document the entries run `inertia.tsx` first and the `app-layouts-admin-*`
 * blocks that carry `view-refresh.js` last, so a mount effect finds
 * `window.TasksViewRefresh` undefined every time. Measured on a running
 * `/mine`, 2026-09-10: `TasksViewRefresh.refresh()` answered "no view root" on
 * a page whose list had been mounted for minutes, and because `live.js` waits
 * for an adoption before joining a channel on a rootless page, the socket had
 * never subscribed either. Every part was wired and the whole did nothing.
 */
describe('adopting when view-refresh.js loads AFTER the screen', () => {
  afterEach(() => {
    delete (window as unknown as { TasksViewRefresh?: unknown }).TasksViewRefresh;
  });

  it('adopts the moment the file announces itself', () => {
    const reask = vi.fn();
    const adopt = vi.fn().mockReturnValue(vi.fn());

    renderLive(reask, () => false);

    expect(adopt).not.toHaveBeenCalled();

    (window as unknown as { TasksViewRefresh?: { adopt: typeof adopt } }).TasksViewRefresh = { adopt };
    document.dispatchEvent(new CustomEvent('tasks:view-refresh-ready'));

    expect(adopt).toHaveBeenCalledTimes(1);
    expect(adopt).toHaveBeenCalledWith(expect.any(Function));
  });

  it('unmounting before the file ever loads leaves no listener behind', () => {
    const adopt = vi.fn().mockReturnValue(vi.fn());
    const { unmount } = renderLive(vi.fn(), () => false);

    unmount();

    (window as unknown as { TasksViewRefresh?: { adopt: typeof adopt } }).TasksViewRefresh = { adopt };
    document.dispatchEvent(new CustomEvent('tasks:view-refresh-ready'));

    expect(adopt).not.toHaveBeenCalled();
  });

  it('unmounting AFTER a late adoption still disposes it', () => {
    const dispose = vi.fn();
    const adopt = vi.fn().mockReturnValue(dispose);
    const { unmount } = renderLive(vi.fn(), () => false);

    (window as unknown as { TasksViewRefresh?: { adopt: typeof adopt } }).TasksViewRefresh = { adopt };
    document.dispatchEvent(new CustomEvent('tasks:view-refresh-ready'));

    unmount();

    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('a ready announcement from a build with no adopt() is not an error', () => {
    renderLive(vi.fn(), () => false);

    (window as unknown as { TasksViewRefresh?: Record<string, unknown> }).TasksViewRefresh = {};

    expect(() => document.dispatchEvent(new CustomEvent('tasks:view-refresh-ready'))).not.toThrow();
  });
});
