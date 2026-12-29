import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Transport, WireRequest, WireResponse } from '@piju/core/wire/types';
import { world } from '@piju/core/view/__tests__/world';
import type { Db } from '@piju/core/store/db';
import { PlanReviews } from '../PlanReviews';

let opened: Db | null = null;
afterEach(async () => { cleanup(); await opened?.close(); opened = null; });

it('completes a day-close row in its own workspace when task ids overlap', async () => {
  const requests: WireRequest[] = [];
  const transport: Transport = async request => {
    requests.push(request);
    const body = request.path === '/api/v1/plan/close/facts?day=2026-09-26'
      ? { day: '2026-09-26', can_complete: true, done: { on_plan: [], off_plan: [] },
          unfinished: [
            { task_id: 12, tenant_id: 1, title: 'Gala twelve', said: '' },
            { task_id: 12, tenant_id: 2, title: 'Seating plan', said: '' },
          ], unreached: [], totals: {} }
      : { success: true };
    return { status: 200, headers: {}, body } satisfies WireResponse;
  };
  const complete = vi.fn(async () => true);
  render(<PlanReviews review={{ kind: 'day', day: '2026-09-26' }} transport={transport}
    onClose={vi.fn()} onChanged={vi.fn()} onOpenTask={vi.fn()} onComplete={complete} onFlags={vi.fn(async () => true)} />);
  const row = await screen.findByText('Seating plan');
  fireEvent.click(row.closest('[data-testid="desktop-plan-close-row-12"]')!.querySelector('[data-testid="desktop-plan-close-row-12-done"]')!);
  await waitFor(() => expect(complete).toHaveBeenCalledWith({ tenantId: 2, taskId: 12 }));
  expect(requests.map(request => request.path)).toEqual(['/api/v1/plan/close/facts?day=2026-09-26']);
});

const REVIEW = {
  can_complete: true,
  overdue: [{ task_id: 7, tenant_id: 3, title: 'Send the invoice', url: '/items/7', said: '3 days late', tomorrow_open: true }],
  returning: [],
  stale: [{ task_id: 7, tenant_id: 4, title: 'Renew the domain', url: '/items/7', said: '30 days late', tomorrow_open: false }],
  snooze_until: '2026-10-19', snooze_said: 'Until Mon 19 Oct', someday_label: 'Someday', someday_said: '1 task parked for someday',
};

function weekTransport(review: unknown, requests: WireRequest[]): Transport {
  return async request => {
    requests.push(request);
    const body = request.path.startsWith('/api/v1/plan/week/facts')
      ? { monday: '2026-10-12', is_current: true, intentions: [], days: [], totals: {}, goal: null, closed: null, streak: 0, review }
      : request.path === '/api/v1/tasks/commands'
        ? { success: true, results: [{ id: 'flags', type: 'task.flags', status: 'ok', data: {} }] }
        : { success: true };
    return { status: 200, headers: {}, body } satisfies WireResponse;
  };
}

it('the week review parks a task in its own workspace through the local queue, keeping overlapping ids apart', async () => {
  const requests: WireRequest[] = [];
  const flags = vi.fn(async () => true);
  const changed = vi.fn();
  render(<PlanReviews review={{ kind: 'week-close', monday: '2026-10-12' }} transport={weekTransport(REVIEW, requests)}
    onClose={vi.fn()} onChanged={changed} onOpenTask={vi.fn()} onComplete={vi.fn(async () => true)} onFlags={flags} />);
  await screen.findByText('Renew the domain');
  fireEvent.click(screen.getAllByTestId('desktop-plan-week-close-review-row-7-someday')[0]);
  await waitFor(() => expect(flags).toHaveBeenCalledWith({ tenantId: 3, taskId: 7 }, { parked: true }));
  await waitFor(() => expect(changed).toHaveBeenCalled());
  expect(requests.some(request => request.path === '/api/v1/tasks/commands')).toBe(false);
});

it('the week review snoozes with the server\'s date, completes in the right workspace, and skips an empty review', async () => {
  const requests: WireRequest[] = [];
  const complete = vi.fn(async () => true);
  const flags = vi.fn(async () => true);
  render(<PlanReviews review={{ kind: 'week-close', monday: '2026-10-12' }} transport={weekTransport(REVIEW, requests)}
    onClose={vi.fn()} onChanged={vi.fn()} onOpenTask={vi.fn()} onComplete={complete} onFlags={flags} />);
  await screen.findByText('Renew the domain');
  const rows = screen.getAllByTestId('desktop-plan-week-close-review-row-7-snooze');
  fireEvent.click(rows[1]);
  await waitFor(() => expect(flags).toHaveBeenCalledWith({ tenantId: 4, taskId: 7 }, { snoozed_until: '2026-10-19' }));
  fireEvent.click(screen.getAllByTestId('desktop-plan-week-close-review-row-7-done')[0]);
  await waitFor(() => expect(complete).toHaveBeenCalledWith({ tenantId: 3, taskId: 7 }));
  cleanup();
  render(<PlanReviews review={{ kind: 'week-close', monday: '2026-10-12' }} transport={weekTransport(null, [])}
    onClose={vi.fn()} onChanged={vi.fn()} onOpenTask={vi.fn()} onComplete={complete} onFlags={vi.fn(async () => true)} />);
  await screen.findByTestId('desktop-plan-week-close');
  expect(screen.queryByTestId('desktop-plan-week-close-review-overdue')).toBeNull();
});

/**
 * "What this week is for" opens and saves on the device alone: the boxes come from the stored `week_intentions` rows, Save goes
 * through `onSaveIntentions` (a queued `week.intentions`), and no request is ever made — there is no transport to make one with.
 */
describe('the week-open editor', () => {
  async function seeded(): Promise<Db> {
    const db = await world();
    opened = db;
    await db.run('insert into week_intentions (monday, position, title) values (?,?,?), (?,?,?)', ['2026-10-12', 1, 'Ship the billing page', '2026-10-12', 3, 'Hire a designer']);
    return db;
  }
  const box = (n: number) => screen.getByTestId(`desktop-plan-week-open-line-${n}`) as HTMLInputElement;

  it('seeds its five boxes from the local rows with no transport, saves through the callback, and closes', async () => {
    const db = await seeded();
    const save = vi.fn(async () => null);
    const close = vi.fn();
    render(<PlanReviews review={{ kind: 'week-open', monday: '2026-10-12' }} db={db} onSaveIntentions={save}
      onClose={close} onChanged={vi.fn()} onOpenTask={vi.fn()} onComplete={vi.fn(async () => true)} onFlags={vi.fn(async () => true)} />);
    await waitFor(() => expect(box(1).value).toBe('Ship the billing page'));
    expect(box(2).value).toBe('');
    expect(box(3).value).toBe('Hire a designer');

    fireEvent.change(box(2), { target: { value: 'Close the Q4 budget' } });
    fireEvent.click(screen.getByTestId('desktop-plan-week-open-go'));

    await waitFor(() => expect(save).toHaveBeenCalledWith('2026-10-12', ['Ship the billing page', 'Close the Q4 budget', 'Hire a designer', '', '']));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });

  it('keeps the draft open and says why when the write is refused', async () => {
    const db = await seeded();
    const close = vi.fn();
    render(<PlanReviews review={{ kind: 'week-open', monday: '2026-10-12' }} db={db} onSaveIntentions={vi.fn(async () => 'Could not save that.')}
      onClose={close} onChanged={vi.fn()} onOpenTask={vi.fn()} onComplete={vi.fn(async () => true)} onFlags={vi.fn(async () => true)} />);
    await waitFor(() => expect(box(1).value).toBe('Ship the billing page'));
    fireEvent.click(screen.getByTestId('desktop-plan-week-open-go'));

    expect((await screen.findByRole('alert')).textContent).toBe('Could not save that.');
    expect(close).not.toHaveBeenCalled();
    expect(box(1).value).toBe('Ship the billing page');
  });

  it('a failed local read still lets the reader state the week: empty boxes, Save live, no misleading "could not read" alert', async () => {
    const db = await seeded();
    vi.spyOn(db, 'all').mockRejectedValue(new Error('disk'));
    const save = vi.fn(async () => null);
    render(<PlanReviews review={{ kind: 'week-open', monday: '2026-10-12' }} db={db} onSaveIntentions={save}
      onClose={vi.fn()} onChanged={vi.fn()} onOpenTask={vi.fn()} onComplete={vi.fn(async () => true)} onFlags={vi.fn(async () => true)} />);
    await waitFor(() => expect((screen.getByTestId('desktop-plan-week-open-go') as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.change(box(1), { target: { value: 'Rest' } });
    fireEvent.click(screen.getByTestId('desktop-plan-week-open-go'));
    await waitFor(() => expect(save).toHaveBeenCalledWith('2026-10-12', ['Rest', '', '', '', '']));
  });

  it('draws nothing for the day close without a transport: that one reads facts', async () => {
    const db = await seeded();
    render(<PlanReviews review={{ kind: 'day', day: '2026-10-12' }} db={db}
      onClose={vi.fn()} onChanged={vi.fn()} onOpenTask={vi.fn()} onComplete={vi.fn(async () => true)} onFlags={vi.fn(async () => true)} />);
    expect(screen.queryByTestId('desktop-plan-close')).toBeNull();
  });
});
