/**
 * "Still relevant?" — the host fetches `/home/stale` when opened, turns each
 * press into the row menu's own write with its undo, advances, and re-asks the
 * page on Close.
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { post, read, offer, offerUndoComplete, offerCompleteChildren, offerDeleteUndo, flash, ask } = vi.hoisted(() => ({
  post: vi.fn(), read: vi.fn(), offer: vi.fn(), offerUndoComplete: vi.fn(), offerCompleteChildren: vi.fn(), offerDeleteUndo: vi.fn(), flash: vi.fn(), ask: vi.fn(),
}));

vi.mock('../../../write', () => ({ post, read }));
const { workspaceQuery } = vi.hoisted(() => ({ workspaceQuery: vi.fn(() => '') }));
vi.mock('../bookDrag', () => ({ workspaceQuery }));
vi.mock('../../../undo', () => ({ offer, offerUndoComplete, offerCompleteChildren }));
vi.mock('../../../taskUndo', () => ({ offer: offerDeleteUndo }));
vi.mock('../../../seams', () => ({ flash }));
vi.mock('../../../t', () => ({ t: (key: string) => key }));
// The row menu's own date rules, without binding its document listeners here.
vi.mock('../../../menu/row', () => ({
  quickDates: () => ({ today: '2026-10-03', tomorrow: '2026-10-04', weekend: '2026-10-03', monday: '2026-10-05', week: '2026-10-10' }),
}));

import { StaleReviewHost } from '../StaleReviewHost';

const labels = { title: 'Still relevant?', progress: ':n of :total', reschedule: 'Reschedule', tomorrow: 'Tomorrow', nextWeek: 'Next week',
  someday: 'Someday', done: 'Done', drop: 'Drop', skip: 'Skip', close: 'Close', empty: 'Nothing stale left' };

const ITEMS = [
  { id: 1, title: 'First', where: 'Home', meta: '20 days late', due: '2026-09-10', time: '09:30' },
  { id: 2, title: 'Second', where: null, meta: '18 days late', due: null },
];

function open() {
  const onClose = vi.fn();
  const onChanged = vi.fn();

  render(<StaleReviewHost open labels={labels} today="2026-10-03" doneWords={{ note: 'Task completed.', press: 'Undo' }} onClose={onClose} onChanged={onChanged} />);

  return { onClose, onChanged };
}

const action = (name: string): HTMLElement => document.querySelector(`[data-stale-action="${name}"]`) as HTMLElement;
const press = async (name: string): Promise<void> => { await act(async () => { fireEvent.click(action(name)); }); };

beforeEach(() => {
  for (const mock of [post, read, offer, offerUndoComplete, offerCompleteChildren, offerDeleteUndo, flash, ask, workspaceQuery]) mock.mockReset();
  workspaceQuery.mockReturnValue('');
  ask.mockResolvedValue('delete');
  (window as unknown as { TasksDeleteDialog?: unknown }).TasksDeleteDialog = { ask };
  read.mockResolvedValue({ kind: 'ok', body: { items: ITEMS } });
  post.mockResolvedValue({ kind: 'ok', body: {} });
});

describe('StaleReviewHost', () => {
  it('fetches the list on open and shows the first task', async () => {
    open();
    await waitFor(() => expect(screen.getByText('First')).toBeTruthy());
    expect(read).toHaveBeenCalledWith('/home/stale');
    expect(screen.getByText('1 of 2')).toBeTruthy();
  });

  it('draws nothing while shut', () => {
    render(<StaleReviewHost open={false} labels={labels} today="2026-10-03" doneWords={{ note: '', press: '' }} onClose={vi.fn()} onChanged={vi.fn()} />);
    expect(read).not.toHaveBeenCalled();
    expect(document.querySelector('[data-stale-review]')).toBeNull();
  });

  it.each([
    ['tomorrow', '2026-10-04'],
    ['next_week', '2026-10-05'],
  ])('%s posts the row menu\'s date, offers the old one back, and advances', async (name, due) => {
    open();
    await waitFor(() => screen.getByText('First'));
    await press(name);

    await waitFor(() => expect(post).toHaveBeenCalledWith('/items/1/schedule', { due_date: due }));
    expect(offer).toHaveBeenCalledTimes(1);
    await offer.mock.calls[0][1]();
    expect(post).toHaveBeenLastCalledWith('/items/1/schedule', { due_date: '2026-09-10', due_time: '09:30' });
    await waitFor(() => expect(screen.getByText('Second')).toBeTruthy());
  });

  it('Someday parks the task through the flags route, keeps its date, and the undo unparks it', async () => {
    open();
    await waitFor(() => screen.getByText('First'));
    await press('someday');

    await waitFor(() => expect(post).toHaveBeenCalledWith('/mine/items/1/flags', { parked: true }));
    expect(post).not.toHaveBeenCalledWith('/items/1/schedule', expect.anything());
    expect(offer).toHaveBeenCalledTimes(1);
    await offer.mock.calls[0][1]();
    expect(post).toHaveBeenLastCalledWith('/mine/items/1/flags', { parked: false });
    await waitFor(() => expect(screen.getByText('Second')).toBeTruthy());
  });

  it('Done completes and offers the complete undo', async () => {
    const { onChanged } = open();
    await waitFor(() => screen.getByText('First'));
    await press('done');

    expect(post).toHaveBeenCalledWith('/items/1/complete', {});
    expect(offerUndoComplete).toHaveBeenCalledWith(1, { note: 'Task completed.', press: 'Undo' }, onChanged);
    expect(screen.getByText('Second')).toBeTruthy();
  });

  it('Done on a task with open sub-tasks offers to complete them instead of the undo', async () => {
    const { onChanged } = open();
    post.mockResolvedValue({ kind: 'ok', body: { openSubtaskIds: [5, '6'] } });
    await waitFor(() => screen.getByText('First'));
    await press('done');

    expect(offerCompleteChildren).toHaveBeenCalledWith([5, 6], onChanged);
    expect(offerUndoComplete).not.toHaveBeenCalled();
  });

  it('Drop asks the delete dialog first, deletes with its answer and offers the bin undo', async () => {
    open();
    await waitFor(() => screen.getByText('First'));
    await press('drop');

    expect(ask).toHaveBeenCalledWith(1);
    expect(post).toHaveBeenCalledWith('/items/1/delete', { subtasks: 'delete' }, { 'X-Offline-Queue': '1' });
    expect(offerDeleteUndo).toHaveBeenCalledWith(1);
    expect(screen.getByText('Second')).toBeTruthy();
  });

  it('Drop writes nothing when the dialog is cancelled, and refuses without a dialog', async () => {
    ask.mockResolvedValue(null);
    open();
    await waitFor(() => screen.getByText('First'));
    await press('drop');
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByText('First')).toBeTruthy();

    (window as unknown as { TasksDeleteDialog?: unknown }).TasksDeleteDialog = undefined;
    await press('drop');
    expect(flash).toHaveBeenCalledWith('delete_unavailable', 'danger');
    expect(post).not.toHaveBeenCalled();
  });

  it('asks for the stale list under the page\'s workspace lens', async () => {
    workspaceQuery.mockReturnValue('&workspace=7');
    open();
    await waitFor(() => screen.getByText('First'));
    expect(read).toHaveBeenCalledWith('/home/stale?workspace=7');
  });

  it('Skip advances and writes nothing; past the end only the empty line is left', async () => {
    open();
    await waitFor(() => screen.getByText('First'));
    await press('skip');
    expect(screen.getByText('Second')).toBeTruthy();
    await press('skip');
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByText('Nothing stale left')).toBeTruthy();
  });

  it('a refused write says so and stays on the task', async () => {
    post.mockResolvedValue({ kind: 'refused', error: 'Blocked', body: {} });
    open();
    await waitFor(() => screen.getByText('First'));
    await press('done');

    expect(flash).toHaveBeenCalledWith('Blocked', 'danger');
    expect(offerUndoComplete).not.toHaveBeenCalled();
    expect(screen.getByText('First')).toBeTruthy();
  });

  it('is busy while a write is in flight: a second press posts nothing', async () => {
    let settle: (value: unknown) => void = () => undefined;

    post.mockReturnValue(new Promise((resolve) => { settle = resolve; }));
    open();
    await waitFor(() => screen.getByText('First'));
    await press('done');
    await press('done');
    expect(post).toHaveBeenCalledTimes(1);
    await act(async () => settle({ kind: 'queued' }));
  });

  it('Close shuts the review and re-asks the page', async () => {
    const { onClose, onChanged } = open();
    await waitFor(() => screen.getByText('First'));
    await press('close');

    expect(onClose).toHaveBeenCalled();
    expect(onChanged).toHaveBeenCalled();
  });
});
