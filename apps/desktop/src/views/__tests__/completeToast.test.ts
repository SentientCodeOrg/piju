import { describe, expect, it, vi } from 'vitest';
import type { Card } from '@piju/core/view/cards';
import { completeOrReopen, offerCompleteOpenSubtasks } from '../completeToast';

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn(), dismissFlash: vi.fn() }));
import { dismissFlash, flash } from '../../chrome/FlashHost';

function card(openSubtasks: number): Card {
  return {
    tenantId: 1, id: 12, title: 'Plan the menu', type: 'task', priority: 'medium', dueDate: null, dueTime: null,
    durationMinutes: null, completedAt: null, parentTaskId: null, spaceId: 9, spaceName: 'Team', workspaceName: 'Acme',
    pending: false, local: false, done: false, late: false, when: null, labels: [], assignedTo: null, assignee: null,
    blockedCount: 0, blockedTooltip: '', openSubtasks,
  };
}

describe('offerCompleteOpenSubtasks', () => {
  it('never reads or flashes for a card with no open sub-tasks', () => {
    const openChildren = vi.fn();
    offerCompleteOpenSubtasks(card(0), openChildren, vi.fn(), 'en');
    expect(openChildren).not.toHaveBeenCalled();
    expect(flash).not.toHaveBeenCalled();
  });

  it('never flashes with no reader — a bare tick, a bulk row, or a host with no port', () => {
    offerCompleteOpenSubtasks(card(2), undefined, vi.fn(), 'en');
    expect(flash).not.toHaveBeenCalled();
  });

  it('flashes the count once the local read confirms open children, singular and plural alike', async () => {
    const onCommand = vi.fn();
    offerCompleteOpenSubtasks(card(3), () => Promise.resolve([3, 4, 5]), onCommand, 'en');
    await Promise.resolve(); await Promise.resolve();
    expect(flash).toHaveBeenCalledTimes(1);
    expect(flash).toHaveBeenCalledWith('3 sub-tasks still open', 'primary', undefined, expect.objectContaining({ label: 'Complete them' }));

    vi.mocked(flash).mockClear();
    offerCompleteOpenSubtasks(card(1), () => Promise.resolve([3]), onCommand, 'en');
    await Promise.resolve(); await Promise.resolve();
    expect(flash).toHaveBeenCalledWith('1 sub-task still open', 'primary', undefined, expect.anything());
  });

  it('says nothing when the unfiltered read comes back empty — every child was completed meanwhile', async () => {
    offerCompleteOpenSubtasks(card(2), () => Promise.resolve([]), vi.fn(), 'en');
    await Promise.resolve(); await Promise.resolve();
    expect(flash).not.toHaveBeenCalled();
  });

  it('"Complete them" writes one task.complete per open child, in the task\'s own workspace', async () => {
    const onCommand = vi.fn().mockResolvedValue(true);
    offerCompleteOpenSubtasks(card(2), () => Promise.resolve([3, 4]), onCommand, 'en');
    await Promise.resolve(); await Promise.resolve();
    const action = vi.mocked(flash).mock.calls[0][3];
    action?.onPress();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(onCommand).toHaveBeenCalledTimes(2);
    expect(onCommand).toHaveBeenNthCalledWith(1, { type: 'task.complete', tenantId: 1, taskId: 3 });
    expect(onCommand).toHaveBeenNthCalledWith(2, { type: 'task.complete', tenantId: 1, taskId: 4 });
  });

  // Round G2, finding 2: a second press before the toast clears must not
  // repeat the writes, and the toast itself is dismissed on the first press.
  it('a second press of "Complete them" writes nothing more, and the first press dismisses its own toast', async () => {
    vi.mocked(flash).mockClear();
    vi.mocked(dismissFlash).mockClear();
    vi.mocked(flash).mockReturnValue(99);
    const onCommand = vi.fn().mockResolvedValue(true);
    offerCompleteOpenSubtasks(card(2), () => Promise.resolve([3, 4]), onCommand, 'en');
    await Promise.resolve(); await Promise.resolve();
    const action = vi.mocked(flash).mock.calls[0][3];

    action?.onPress();
    action?.onPress();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();

    expect(onCommand).toHaveBeenCalledTimes(2);
    expect(dismissFlash).toHaveBeenCalledTimes(1);
    expect(dismissFlash).toHaveBeenCalledWith(99);
  });
});

describe('completeOrReopen', () => {
  it('completes, then offers the sub-tasks toast when the local read finds open children', async () => {
    const onCommand = vi.fn().mockResolvedValue(true);
    await completeOrReopen(card(2), onCommand, () => Promise.resolve([3, 4]), 'en');
    expect(onCommand).toHaveBeenCalledWith({ type: 'task.complete', tenantId: 1, taskId: 12 });
    await Promise.resolve(); await Promise.resolve();
    expect(flash).toHaveBeenCalledWith('2 sub-tasks still open', 'primary', undefined, expect.anything());
  });

  it('reopens a done card and never offers the toast', async () => {
    const onCommand = vi.fn().mockResolvedValue(true);
    const openChildren = vi.fn();
    await completeOrReopen({ ...card(2), done: true }, onCommand, openChildren, 'en');
    expect(onCommand).toHaveBeenCalledWith({ type: 'task.reopen', tenantId: 1, taskId: 12 });
    expect(openChildren).not.toHaveBeenCalled();
  });

  it('says nothing when the write was refused', async () => {
    const openChildren = vi.fn();
    await completeOrReopen(card(2), vi.fn().mockResolvedValue(false), openChildren, 'en');
    expect(openChildren).not.toHaveBeenCalled();
  });
});
