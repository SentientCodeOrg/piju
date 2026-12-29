/**
 * The web chart's write now reaches the command queue (3f): `timelineDrag.ts`
 * posted bare, so a drag the network lost was refused and rolled back while
 * every other drag on `/mine` was queued. It goes through `admitUnreachable`
 * now — and still with no `X-Offline-Queue` header (`timelineDrag.test.ts`
 * pins that half).
 */
import { waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../seams', () => ({ flash: vi.fn(), markTaskPending: vi.fn() }));

import { flash, markTaskPending } from '../../../seams';
import { armMineTimelineDrag, type MineTimelineChart } from '../timelineDrag';

const CHART: MineTimelineChart = { start: '2026-09-01', unit: 'day', columns: 10, columnWidthPx: 30 };

function rect(el: Element, left: number, width: number): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ left, right: left + width, top: 0, bottom: 10, width, height: 10, x: left, y: 0, toJSON: () => ({}) }),
  });
}

function pointer(type: string, clientX: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  return event;
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as { PijuCommandQueue?: unknown }).PijuCommandQueue;
  document.body.innerHTML = '';
});

describe('a timeline bar dragged with no network', () => {
  it('is queued as task.schedule, marked pending, and neither refused nor rolled back', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const enqueue = vi.fn(async () => undefined);
    (window as { PijuCommandQueue?: unknown }).PijuCommandQueue = { enqueue };

    const grid = document.createElement('div');
    grid.setAttribute('data-mine-timeline-grid', '');
    rect(grid, 0, 400);
    const calendar = document.createElement('div');
    calendar.setAttribute('data-mine-timeline-calendar', '');
    rect(calendar, 100, 30);
    grid.appendChild(calendar);
    const bar = document.createElement('div');
    bar.setAttribute('data-mine-timeline-bar', '');
    bar.setAttribute('data-task-id', '701');
    bar.setAttribute('data-can-edit', '1');
    bar.setAttribute('data-due', '2026-09-01');
    (bar as unknown as { setPointerCapture: () => void }).setPointerCapture = () => undefined;
    grid.appendChild(bar);
    document.body.appendChild(grid);

    const handled = { chart: CHART, onBarMoving: vi.fn(), onBarMoved: vi.fn(), onBarQueued: vi.fn(), onBarRefused: vi.fn() };
    armMineTimelineDrag(grid, handled);
    bar.dispatchEvent(pointer('pointerdown', 100));
    grid.dispatchEvent(pointer('pointermove', 190));
    document.dispatchEvent(pointer('pointerup', 190));

    await waitFor(() => expect(handled.onBarQueued).toHaveBeenCalledWith(701));
    expect(enqueue).toHaveBeenCalledWith({ type: 'task.schedule', args: { task_id: 701, due_date: '2026-09-04' } });
    expect(markTaskPending).toHaveBeenCalledWith(701);
    expect(handled.onBarRefused).not.toHaveBeenCalled();
    expect(flash).not.toHaveBeenCalled();
  });
});
