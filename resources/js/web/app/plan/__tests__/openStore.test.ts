import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  _resetForTests,
  closePlanWithAi,
  isPlanWithAiOpen,
  openPlanWithAi,
  readPlanWithAiOpen,
  subscribePlanWithAi,
} from '../openStore';

afterEach(() => {
  _resetForTests();
});

describe('openStore', () => {
  it('starts closed', () => {
    expect(readPlanWithAiOpen()).toEqual({ open: false });
    expect(isPlanWithAiOpen()).toBe(false);
  });

  it('opens modal with optional boardId', () => {
    openPlanWithAi(42);

    expect(readPlanWithAiOpen()).toEqual({ open: true, initialBoardId: 42 });
    expect(isPlanWithAiOpen()).toBe(true);
  });

  it('closes modal', () => {
    openPlanWithAi();
    expect(isPlanWithAiOpen()).toBe(true);

    closePlanWithAi();
    expect(readPlanWithAiOpen()).toEqual({ open: false });
    expect(isPlanWithAiOpen()).toBe(false);
  });

  it('notifies subscribers on state change', () => {
    const listener = vi.fn();
    const unsub = subscribePlanWithAi(listener);

    openPlanWithAi(10);
    closePlanWithAi();

    expect(listener).toHaveBeenCalledTimes(2);

    unsub();
    openPlanWithAi(20);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
