/** `modules/focus-live`: a no-op off Android and without the native module; otherwise the props reach Kotlin in order. */
import { beforeEach, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
  os: 'android',
  native: null as { show: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> } | null,
}));

vi.mock('react-native', () => ({ Platform: { get OS() { return env.os; } } }));

const props = {
  title: 'Write the brief', focusWord: 'Focus', breakWord: 'Break',
  start: 1_000, focusEnds: 2_000, breakEnds: 3_000, stopLabel: 'Stop', runToken: 'tok-abc',
};

let live: typeof import('../../../modules/focus-live');

beforeEach(async () => {
  env.os = 'android';
  env.native = { show: vi.fn(), end: vi.fn() };
  (globalThis as { expo?: unknown }).expo = { modules: { PijuFocusLive: env.native } };
  vi.resetModules();
  live = await import('../../../modules/focus-live');
});

it('passes the props to the native module in its argument order, runToken last', () => {
  live.showFocusLiveUpdate(props);
  live.showFocusLiveUpdate({ ...props, title: 'Renamed' });
  live.endFocusLiveUpdate();

  expect(env.native!.show.mock.calls).toEqual([
    ['Write the brief', 'Focus', 'Break', 2_000, 3_000, 'Stop', 'tok-abc'],
    ['Renamed', 'Focus', 'Break', 2_000, 3_000, 'Stop', 'tok-abc'],
  ]);
  expect(env.native!.end).toHaveBeenCalledTimes(1);
});

it('does nothing off Android', () => {
  env.os = 'ios';
  live.showFocusLiveUpdate(props);
  live.endFocusLiveUpdate();

  expect(env.native!.show).not.toHaveBeenCalled();
  expect(env.native!.end).not.toHaveBeenCalled();
});

it('does nothing on a binary built before the module', () => {
  (globalThis as { expo?: unknown }).expo = { modules: {} };

  expect(() => { live.showFocusLiveUpdate(props); live.endFocusLiveUpdate(); }).not.toThrow();
});
