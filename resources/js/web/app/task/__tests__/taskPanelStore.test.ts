/**
 * `taskPanelStore.ts` — the module-level store `seams.ts`'s `openDrawer`/
 * `closeDrawer` write and `panel.ts`'s `useTaskPanel` reads. No React import
 * here, on purpose (see the file's own docblock); `useTaskPanel` itself is
 * covered in `panel.test.ts`.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  closeTaskPanel,
  forgetTaskPanel,
  openTaskPanel,
  readTaskPanel,
  subscribeTaskPanel,
} from '../taskPanelStore';

afterEach(() => {
  forgetTaskPanel();
});

describe('readTaskPanel', () => {
  it('starts closed', () => {
    expect(readTaskPanel()).toEqual({ taskId: null });
  });
});

describe('openTaskPanel / closeTaskPanel', () => {
  it('opens on a numeric task id', () => {
    openTaskPanel(7);

    expect(readTaskPanel()).toEqual({ taskId: 7 });
  });

  it('opens on a string task id too', () => {
    openTaskPanel('7');

    expect(readTaskPanel()).toEqual({ taskId: '7' });
  });

  it('closes back to the closed shape', () => {
    openTaskPanel(7);
    closeTaskPanel();

    expect(readTaskPanel()).toEqual({ taskId: null });
  });
});

describe('subscribeTaskPanel', () => {
  it('notifies a listener on open and on close', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTaskPanel(listener);

    openTaskPanel(7);
    closeTaskPanel();

    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
  });

  it('notifies nobody once unsubscribed', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTaskPanel(listener);

    unsubscribe();
    openTaskPanel(7);

    expect(listener).not.toHaveBeenCalled();
  });

  it('a repeat close, already closed, notifies nobody', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTaskPanel(listener);

    closeTaskPanel();

    expect(listener).not.toHaveBeenCalled();

    unsubscribe();
  });

  /**
   * ⚠️ THE CASE `SettingsOpen` DOES NOT HAVE. Re-pressing a row the reader
   * already has open is a real "re-ask the server" gesture — `TaskPanelHost`
   * re-fetches on every `taskId` it is handed, same id included — so opening
   * on an id that is already open must still notify, not be swallowed as a
   * no-op the way a repeat close is.
   */
  it('opening the same id again while open still notifies', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTaskPanel(listener);

    openTaskPanel(7);
    openTaskPanel(7);

    expect(listener).toHaveBeenCalledTimes(2);
    expect(readTaskPanel()).toEqual({ taskId: 7 });

    unsubscribe();
  });
});

describe('forgetTaskPanel', () => {
  it('resets to closed without notifying anybody', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTaskPanel(listener);

    openTaskPanel(7);
    listener.mockClear();

    forgetTaskPanel();

    expect(readTaskPanel()).toEqual({ taskId: null });
    expect(listener).not.toHaveBeenCalled();

    unsubscribe();
  });
});

it('requests the space picker for this opening only', () => {
  openTaskPanel(7, true);
  expect(readTaskPanel()).toEqual({ taskId: 7, openBoards: true });
  openTaskPanel(8);
  expect(readTaskPanel()).toEqual({ taskId: 8 });
});
