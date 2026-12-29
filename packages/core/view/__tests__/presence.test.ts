import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDITING, TYPING } from '../../wire/live';
import { createPresence } from '../presence';

const people: Record<number, string> = { 3: 'Marta', 4: 'Alessandro', 9: 'Me' };
const resolve = (by: number) => people[by];

function setup() {
  const presence = createPresence({
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
  });
  let changes = 0;
  presence.onChange(() => changes++);
  presence.forTask(7, 9, resolve);

  return { presence, changes: () => changes };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('presence', () => {
  it('shows a name for 5000ms after its last whisper', () => {
    const { presence, changes } = setup();
    presence.arrive(TYPING, { task_id: 7, by: 3 });
    expect(presence.names(TYPING)).toEqual(['Marta']);
    expect(presence.names(EDITING)).toEqual([]);
    expect(changes()).toBe(1);

    vi.advanceTimersByTime(4999);
    expect(presence.names(TYPING)).toEqual(['Marta']);
    vi.advanceTimersByTime(1);
    expect(presence.names(TYPING)).toEqual([]);
    expect(changes()).toBe(2);
  });

  it('a repeat re-arms rather than stacks, and keeps arrival order', () => {
    const { presence, changes } = setup();
    presence.arrive(TYPING, { task_id: 7, by: 3 });
    presence.arrive(TYPING, { task_id: 7, by: 4 });
    const before = presence.names(TYPING);
    vi.advanceTimersByTime(4000);
    presence.arrive(TYPING, { task_id: 7, by: 3 });
    expect(presence.names(TYPING)).toBe(before); // nothing changed, same array
    expect(changes()).toBe(2);

    vi.advanceTimersByTime(1000);
    expect(presence.names(TYPING)).toEqual(['Marta']);
    vi.advanceTimersByTime(3999);
    expect(presence.names(TYPING)).toEqual(['Marta']);
    vi.advanceTimersByTime(1);
    expect(presence.names(TYPING)).toEqual([]);
  });

  it('keeps the two kinds apart', () => {
    const { presence } = setup();
    presence.arrive(EDITING, { task_id: 7, by: 4 });
    presence.arrive(TYPING, { task_id: 7, by: 3 });
    expect(presence.names(EDITING)).toEqual(['Alessandro']);
    expect(presence.names(TYPING)).toEqual(['Marta']);
  });

  it('drops an unknown id, the reader themself, another task and an unknown kind', () => {
    const { presence, changes } = setup();
    presence.arrive(TYPING, { task_id: 7, by: 66 });
    presence.arrive(TYPING, { task_id: 7, by: 9 });
    presence.arrive(TYPING, { task_id: 8, by: 3 });
    presence.arrive('shouting', { task_id: 7, by: 3 });
    expect(presence.names(TYPING)).toEqual([]);
    expect(changes()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('hears nothing before a task is open', () => {
    const presence = createPresence({ setTimer: setTimeout, clearTimer: () => undefined });
    presence.arrive(TYPING, { task_id: 7, by: 3 });
    expect(presence.names(TYPING)).toEqual([]);
  });

  it('throttles each kind on its own, from the last whisper actually said', () => {
    const { presence } = setup();
    expect(presence.shouldSay(TYPING)).toBe(true);
    // Asking is not saying: an undelivered whisper does not start the throttle.
    expect(presence.shouldSay(TYPING)).toBe(true);
    presence.said(TYPING);
    expect(presence.shouldSay(TYPING)).toBe(false);
    expect(presence.shouldSay(EDITING)).toBe(true);
    presence.said(EDITING);
    vi.advanceTimersByTime(2499);
    expect(presence.shouldSay(TYPING)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(presence.shouldSay(TYPING)).toBe(true);
    expect(presence.shouldSay(EDITING)).toBe(true);
  });

  it('clear() and a task change forget everybody and every timer', () => {
    const { presence } = setup();
    presence.arrive(TYPING, { task_id: 7, by: 3 });
    presence.arrive(EDITING, { task_id: 7, by: 4 });
    presence.clear();
    expect(presence.names(TYPING)).toEqual([]);
    expect(presence.names(EDITING)).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);

    presence.arrive(TYPING, { task_id: 7, by: 3 });
    presence.forTask(8, 9, resolve);
    expect(presence.names(TYPING)).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    presence.arrive(TYPING, { task_id: 7, by: 3 });
    expect(presence.names(TYPING)).toEqual([]);
    presence.arrive(TYPING, { task_id: 8, by: 3 });
    expect(presence.names(TYPING)).toEqual(['Marta']);
  });

  it('unsubscribes a listener', () => {
    const presence = createPresence({ setTimer: (r, ms) => setTimeout(r, ms), clearTimer: (t) => clearTimeout(t as never) });
    const listener = vi.fn();
    const off = presence.onChange(listener);
    presence.forTask(7, null, resolve);
    off();
    presence.arrive(TYPING, { task_id: 7, by: 3 });
    expect(listener).not.toHaveBeenCalled();
    presence.clear();
  });
});
