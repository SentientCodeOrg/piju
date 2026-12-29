import { describe, expect, it } from 'vitest';
import { planFreeTime, type PlanFreeTimeInput } from '../../../components/app/plan/planFreeTime';
import type { MineAgendaTimedBlock } from '../../../components/app/mine/MineAgendaGrid';
import type { MineCalendarChipShape } from '../../../components/app/mine/MineCalendarChip';

const t = (key: string, params?: Record<string, string | number>): string =>
  key === 'plan_free_time' ? `free ${params?.time}` : key === 'duration_unit_hour' ? 'h' : 'm';

const block = (start: number, minutes: number): MineAgendaTimedBlock => ({
  key: `b${start}`, start, minutes, lane: 0, lanes: 1,
  chip: { taskId: null, title: 'Block', done: false } as unknown as MineCalendarChipShape,
});

const input = (blocks: MineAgendaTimedBlock[], over: Partial<PlanFreeTimeInput> = {}): PlanFreeTimeInput => ({
  hours: Array.from({ length: 24 }, (_, hour) => (hour < 8 ? 'early' : hour >= 18 ? 'late' : 'open')),
  workWindow: { start: 480, end: 1080 }, blocks, now: null, hourHeightPx: 48, earlyOpen: false, lateOpen: false, t, ...over,
});

describe('planFreeTime', () => {
  it('labels a 60-minute gap', () => {
    const result = planFreeTime(input([block(480, 60), block(600, 480)]), []);

    expect(result.free).toEqual([{ start: 540, end: 600, label: 'free 1h' }]);
  });

  it('folds a mid-day gap of three whole hours, and an opened range unfolds it', () => {
    const blocks = [block(480, 180), block(840, 240)];
    const result = planFreeTime(input(blocks), []);

    expect(result.runs).toEqual([[11, 14]]);
    expect(result.hours.slice(11, 14)).toEqual(['quiet', 'quiet', 'quiet']);
    expect(result.rows).toBeDefined();
    expect(planFreeTime(input(blocks), [[12, 13]]).hours.slice(11, 14)).not.toContain('quiet');
  });

  it('with no work window returns no free and no folds', () => {
    const result = planFreeTime(input([block(480, 60)], { workWindow: undefined }), []);

    expect(result).toMatchObject({ free: [], runs: [], rows: undefined });
  });
});
