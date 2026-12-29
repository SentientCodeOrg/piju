/**
 * The live re-ask: four events, one 120 ms window, FIRST-EVENT-WINS.
 *
 * ⚠️ THE DIFFERENCE BETWEEN THIS AND A TRAILING DEBOUNCE IS VISIBLE, which is
 * why it is asserted rather than assumed. A trailing debounce pushes the
 * re-ask back on every further event, so a reader making a second edit inside
 * the window delays the answer to BOTH; a first-wins window bounds the wait at
 * 120 ms no matter how many events one write raises.
 */

import { render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LIVE_EVENTS, REASK_AFTER_MS, useLive } from '../useLive';

function Screen(props: { reask: () => void; paused?: () => boolean }): React.ReactElement {
  useLive({ reask: props.reask, paused: props.paused });

  return <div />;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the window', () => {
  it('is home-live.js own 120 ms', () => {
    expect(REASK_AFTER_MS).toBe(120);
  });

  it('re-asks once, 120 ms after the FIRST event', () => {
    const reask = vi.fn();

    render(<Screen reask={reask} />);

    document.dispatchEvent(new CustomEvent('tasks:task-updated', { detail: { id: 1 } }));
    vi.advanceTimersByTime(60);

    // A second write inside the window must not push the answer back.
    document.dispatchEvent(new CustomEvent('tasks:date-changed', { detail: { id: 2 } }));
    vi.advanceTimersByTime(60);

    expect(reask).toHaveBeenCalledTimes(1);
  });

  it('answers a later event with a second ask', () => {
    const reask = vi.fn();

    render(<Screen reask={reask} />);

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(120);
    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(120);

    expect(reask).toHaveBeenCalledTimes(2);
  });

  it.each(LIVE_EVENTS)('listens for %s', (name) => {
    const reask = vi.fn();

    render(<Screen reask={reask} />);

    document.dispatchEvent(new CustomEvent(name));
    vi.advanceTimersByTime(120);

    expect(reask).toHaveBeenCalledTimes(1);
  });

  it('does not listen for the Blade swap it replaced', () => {
    // `tasks:view-redrawn` is `view-refresh.js`'s own announcement; a React
    // screen subscribing to it would be listening for the mechanism it retired.
    const reask = vi.fn();

    render(<Screen reask={reask} />);

    document.dispatchEvent(new CustomEvent('tasks:view-redrawn'));
    vi.advanceTimersByTime(500);

    expect(reask).not.toHaveBeenCalled();
  });

  it('re-arms rather than dropping the ask while a drag is in flight', () => {
    const reask = vi.fn();
    let dragging = true;

    render(<Screen reask={reask} paused={() => dragging} />);

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(120);
    expect(reask).not.toHaveBeenCalled();

    vi.advanceTimersByTime(120);
    expect(reask).not.toHaveBeenCalled();

    dragging = false;
    vi.advanceTimersByTime(120);
    expect(reask).toHaveBeenCalledTimes(1);
  });

  it('stops listening, and cancels a pending ask, when the screen goes', () => {
    const reask = vi.fn();
    const view = render(<Screen reask={reask} />);

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    view.unmount();
    vi.advanceTimersByTime(500);

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(500);

    expect(reask).not.toHaveBeenCalled();
  });

  it('calls the CURRENT render callback, not the first one', () => {
    // The listeners are bound once and read a ref, because the timer lives
    // across exactly the prop changes a re-ask causes.
    const first = vi.fn();
    const second = vi.fn();
    const view = render(<Screen reask={first} />);

    view.rerender(<Screen reask={second} />);

    document.dispatchEvent(new CustomEvent('tasks:task-updated'));
    vi.advanceTimersByTime(120);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

/**
 * ⚠️ NEW: this screen now adopts view-refresh.js's fallback seam on mount —
 * see the hook's own docblock for why. `window.TasksViewRefresh` does not
 * exist in this jsdom environment unless a test stubs it, which is also
 * true of every Inertia document today (see the docblock again): so the
 * first test here pins that ABSENCE as safe, and the rest stub the seam to
 * pin the wiring once it is present.
 */
describe('adopting view-refresh.js\'s fallback seam', () => {
  afterEach(() => {
    delete (window as unknown as { TasksViewRefresh?: unknown }).TasksViewRefresh;
  });

  it('does nothing, and does not throw, when TasksViewRefresh has not loaded', () => {
    const reask = vi.fn();

    expect(() => render(<Screen reask={reask} />)).not.toThrow();
  });

  it('adopts on mount and disposes on unmount', () => {
    const dispose = vi.fn();
    const adopt = vi.fn().mockReturnValue(dispose);

    (window as unknown as { TasksViewRefresh?: { adopt: typeof adopt } }).TasksViewRefresh = { adopt };

    const reask = vi.fn();
    const view = render(<Screen reask={reask} />);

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
    const view = render(<Screen reask={first} />);

    view.rerender(<Screen reask={second} />);

    adopted?.();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

/**
 * Home has the same problem `/mine` has, and it has had it since Home became
 * an Inertia screen — see `useMineLive.test.ts`'s twin of this block. The
 * entries load `inertia.tsx` before the layout blocks that carry
 * `view-refresh.js`, so this hook's mount effect never found the door.
 */
describe('adopting when view-refresh.js loads AFTER the screen', () => {
  afterEach(() => {
    delete (window as unknown as { TasksViewRefresh?: unknown }).TasksViewRefresh;
  });

  it('adopts the moment the file announces itself', () => {
    const adopt = vi.fn().mockReturnValue(vi.fn());

    render(<Screen reask={vi.fn()} />);

    expect(adopt).not.toHaveBeenCalled();

    (window as unknown as { TasksViewRefresh?: { adopt: typeof adopt } }).TasksViewRefresh = { adopt };
    document.dispatchEvent(new CustomEvent('tasks:view-refresh-ready'));

    expect(adopt).toHaveBeenCalledTimes(1);
  });

  it('unmounting before the file loads leaves no listener behind', () => {
    const adopt = vi.fn().mockReturnValue(vi.fn());
    const view = render(<Screen reask={vi.fn()} />);

    view.unmount();

    (window as unknown as { TasksViewRefresh?: { adopt: typeof adopt } }).TasksViewRefresh = { adopt };
    document.dispatchEvent(new CustomEvent('tasks:view-refresh-ready'));

    expect(adopt).not.toHaveBeenCalled();
  });
});
