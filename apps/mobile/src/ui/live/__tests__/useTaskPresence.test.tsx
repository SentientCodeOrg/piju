// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LivePort, WhisperListener } from '@piju/core/view/liveTask';

const held = vi.hoisted(() => ({ me: 1 as number | null, locale: 'en' }));
vi.mock('../../state', () => ({ useApp: () => ({ me: held.me, locale: held.locale }) }));
vi.mock('../socket', () => ({ livePort: {} }));

import { line, useTaskPresence } from '../useTaskPresence';

const people = [{ id: 1, name: 'Me' }, { id: 2, name: 'Marta' }, { id: 3, name: 'Sara' }];

function fakePort() {
  const listeners = new Set<WhisperListener>();
  const stops = vi.fn();
  const port: LivePort = {
    watch: vi.fn((_space: number, listener: WhisperListener) => { listeners.add(listener); return () => { listeners.delete(listener); stops(); }; }),
    whisper: vi.fn(() => true),
  };
  const hear = (kind: 'typing' | 'editing', payload: { task_id: number; by: number }) => act(() => listeners.forEach(listener => listener(kind, payload)));

  return { port, hear, stops };
}

beforeEach(() => { vi.useFakeTimers(); held.me = 1; held.locale = 'en'; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('draws a line from a whisper, by the board\'s own name, plural for two', () => {
  const { port, hear } = fakePort();
  const { result } = renderHook(() => useTaskPresence({ spaceId: 4, taskId: 10 }, people, port));
  expect(port.watch).toHaveBeenCalledWith(4, expect.any(Function));
  expect(result.current.typingLine).toBe('');

  hear('typing', { task_id: 10, by: 2 });
  expect(result.current.typingLine).toBe('Marta is writing…');
  hear('typing', { task_id: 10, by: 3 });
  expect(result.current.typingLine).toBe('Marta, Sara are writing…');
  hear('editing', { task_id: 10, by: 3 });
  expect(result.current.editingLine).toBe('Sara is editing the description…');
});

it('draws nothing for an unknown id, my own, another task\'s, or a name sent on the wire', () => {
  const { port, hear } = fakePort();
  const { result } = renderHook(() => useTaskPresence({ spaceId: 4, taskId: 10 }, people, port));

  hear('typing', { task_id: 10, by: 99 });
  hear('typing', { task_id: 10, by: 1 });
  hear('typing', { task_id: 11, by: 2 });
  hear('editing', { task_id: 10, by: 99 });
  expect(result.current.typingLine).toBe('');
  expect(result.current.editingLine).toBe('');
});

it('expires a notice after five seconds', () => {
  const { port, hear } = fakePort();
  const { result } = renderHook(() => useTaskPresence({ spaceId: 4, taskId: 10 }, people, port));
  hear('typing', { task_id: 10, by: 2 });
  act(() => { vi.advanceTimersByTime(5001); });

  expect(result.current.typingLine).toBe('');
});

it('says the right kind with the task and me, throttled per kind', () => {
  const { port } = fakePort();
  const { result } = renderHook(() => useTaskPresence({ spaceId: 4, taskId: 10 }, people, port));

  act(() => { result.current.say('typing'); result.current.say('typing'); });
  expect(port.whisper).toHaveBeenCalledTimes(1);
  expect(port.whisper).toHaveBeenCalledWith(4, 'typing', { task_id: 10, by: 1 });
  act(() => result.current.say('editing'));
  expect(port.whisper).toHaveBeenLastCalledWith(4, 'editing', { task_id: 10, by: 1 });
  act(() => { vi.advanceTimersByTime(2600); result.current.say('typing'); });
  expect(port.whisper).toHaveBeenCalledTimes(3);
});

it('an undelivered whisper (not subscribed yet) does not start the throttle', () => {
  const { port } = fakePort();
  vi.mocked(port.whisper).mockReturnValueOnce(false);
  const { result } = renderHook(() => useTaskPresence({ spaceId: 4, taskId: 10 }, people, port));

  act(() => { result.current.say('typing'); result.current.say('typing'); result.current.say('typing'); });
  expect(port.whisper).toHaveBeenCalledTimes(2);
});

it('joins nothing without `at` (rights unknown) or without who I am, and says nothing', () => {
  const { port } = fakePort();
  const { result } = renderHook(() => useTaskPresence(null, people, port));
  act(() => result.current.say('typing'));
  expect(port.watch).not.toHaveBeenCalled();
  expect(port.whisper).not.toHaveBeenCalled();
  cleanup();

  held.me = null;
  renderHook(() => useTaskPresence({ spaceId: 4, taskId: 10 }, people, port));
  expect(port.watch).not.toHaveBeenCalled();
});

it('stops watching when the screen goes, and when the task changes', () => {
  const { port, stops } = fakePort();
  const { rerender, unmount } = renderHook(({ id }) => useTaskPresence({ spaceId: 4, taskId: id }, people, port), { initialProps: { id: 10 } });
  rerender({ id: 11 });
  expect(stops).toHaveBeenCalledTimes(1);
  expect(port.watch).toHaveBeenCalledTimes(2);
  unmount();
  expect(stops).toHaveBeenCalledTimes(2);
});

it('composes in the reader\'s language, and falls back to bare names on a key that came back as itself', () => {
  held.locale = 'it';
  const { port, hear } = fakePort();
  const it = renderHook(() => useTaskPresence({ spaceId: 4, taskId: 10 }, people, port));
  hear('typing', { task_id: 10, by: 2 });
  expect(it.result.current.typingLine).toBe('Marta sta scrivendo…');
  cleanup();

  held.locale = 'xx';
  const none = fakePort();
  const miss = renderHook(() => useTaskPresence({ spaceId: 4, taskId: 10 }, people, none.port));
  none.hear('typing', { task_id: 10, by: 2 });
  expect(miss.result.current.typingLine).toBe('Marta');
  expect(line('someone_typing', '', [])).toBe('');
});
