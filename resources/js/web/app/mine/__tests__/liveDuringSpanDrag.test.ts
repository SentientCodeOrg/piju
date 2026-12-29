import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import liveSource from '../../../live.ts?raw';
import { useMineLive } from '../useMineLive';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('defers local refreshes during a calendar span gesture and delivers them after release', () => {
  const grid = document.createElement('div');
  grid.setAttribute('data-mine-cal-span-dragging', '');
  document.body.appendChild(grid);
  const reask = vi.fn();
  const hook = renderHook(() => useMineLive({ reask }));

  try {
    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(120);
    expect(reask).not.toHaveBeenCalled();
    vi.advanceTimersByTime(6000);
    expect(reask).not.toHaveBeenCalled();

    grid.removeAttribute('data-mine-cal-span-dragging');
    vi.advanceTimersByTime(1500);
    expect(reask).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1500);
    expect(reask).toHaveBeenCalledTimes(1);
  } finally {
    hook.unmount();
    grid.remove();
  }
});

it('defers socket refreshes during a calendar span gesture, even past the burst ceiling', () => {
  const page = document.implementation.createHTMLDocument();
  const grid = page.createElement('div');
  grid.setAttribute('data-mine-cal-span-dragging', '');
  page.body.appendChild(grid);
  const refresh = vi.fn().mockResolvedValue(undefined);
  const handlers = new Map<string, (payload: unknown) => void>();
  const channel = {
    listen(event: string, handler: (payload: unknown) => void) {
      handlers.set(event, handler);
      return channel;
    },
    listenForWhisper: () => channel,
    whisper: () => channel,
  };
  const host = {
    TASKS_LIVE: { spaces: [10], hold: false },
    echo: { private: () => channel, socketId: () => null },
    TasksViewRefresh: { adopted: () => true, refresh },
    location: { origin: 'http://localhost' },
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
  };

  new Function('window', 'document', liveSource.replace(/^export \{\};$/m, ''))(host, page);
  handlers.get('.space.changed')!({ space_id: 10, task_id: 1, by: 2 });
  vi.advanceTimersByTime(800);
  expect(refresh).not.toHaveBeenCalled();
  vi.advanceTimersByTime(6000);
  expect(refresh).not.toHaveBeenCalled();

  grid.removeAttribute('data-mine-cal-span-dragging');
  vi.advanceTimersByTime(1500);
  expect(refresh).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1500);
  expect(refresh).toHaveBeenCalledTimes(1);
});
