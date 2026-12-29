import { expect, it } from 'vitest';
import fixture from '../../view/fixtures/plan-day.json';
import { frame, gaps } from '../freeTime';

const minute = (value: string): number => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

it('sums to the server head\'s free figure on every recorded day', () => {
  for (const one of fixture.cases) {
    const { window, capacity } = one.expected;
    if (capacity.scope === 'past') continue;
    const floor = capacity.scope === 'left' ? Math.max(window.start, one.now) : window.start;
    const spans = one.blocks.filter(block => block.day === one.day).map(block => [minute(block.start), minute(block.start) + block.minutes] as [number, number]);
    const free = gaps(floor, window.end, spans);
    expect(free.reduce((sum, [start, end]) => sum + end - start, 0), one.name).toBe(capacity.free);
  }
});

// Plan §11 (owner, 2026-09-29): the clock is read by what is drawn on it, so the frame stretches past the
// work window to the first and last busy item — 20:00 is not the end of a day with a task at 21:00.
it('stretches the frame to the busy items outside the work window', () => {
  const busy: [number, number][] = [[660, 720], [1020, 1080], [1260, 1320]];
  expect(frame(480, 1200, busy)).toEqual([480, 1320]);
  expect(frame(480, 1200, [[420, 450]])).toEqual([420, 1200]);
  expect(frame(480, 1200, [])).toEqual([480, 1200]);
  // Now 10:00, meetings 11–12 and 17–18, a task at 21:00: the 18:00–21:00 stretch is free, then the day ends with the task.
  const [, until] = frame(480, 1200, busy);
  expect(gaps(600, until, busy)).toEqual([[600, 660], [720, 1020], [1080, 1260]]);
});
