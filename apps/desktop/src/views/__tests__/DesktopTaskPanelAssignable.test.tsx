/**
 * Owner bug: the drawer's assignee picker listed every member of the
 * workspace. It offers only who can see the task's board —
 * `SpaceController::assignableAdmins()`, the web's list, and the rule
 * `TaskService::assign()` refuses outside of (422 `assignee_no_access`).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GALA, MARTA, ME } from '@piju/core/view/__tests__/world';
import { rememberPeople } from '@piju/core/store/store';
import { DesktopTaskPanel } from '../DesktopTaskPanel';
import { readLocal } from '../../screens/localProjection';
import { workLabels } from '../../screens/workLabels';
import { localDb, TODAY } from './fixture';

const RETAINED = { retainCompletedSince: '2026-01-01', calendarFrom: '2026-01-01', calendarTo: '2027-01-01' };
const OUTSIDER = 503;

describe('the drawer\'s assignee picker', () => {
  it('leaves out a workspace member who cannot see the task\'s board', async () => {
    const db = await localDb();
    // Task 2 is on board 10, assigned to MARTA. OUTSIDER shares board 99 only.
    await rememberPeople(db, GALA, [
      { id: ME, name: 'Owner', initials: 'O', spaces: [10, 99] },
      { id: MARTA, name: 'Marta Rossi', initials: 'MR', spaces: [10] },
      { id: OUTSIDER, name: 'Olga Outside', initials: 'OO', spaces: [99] },
    ]);
    const task = await readLocal(db, { kind: 'task', tenantId: GALA, taskId: 2 }, TODAY, RETAINED);
    if (task.kind !== 'task' || !task.data) throw new Error('missing task');

    expect(task.panel?.team.map(one => one.id)).toEqual([MARTA, ME]);

    render(<DesktopTaskPanel data={task.data} panel={task.panel} today={TODAY} attachments={task.attachments} labels={workLabels()}
      onOpenTask={() => {}} onCommand={() => Promise.resolve(true)} onDraftChange={() => {}} />);
    fireEvent.click(await screen.findByTestId('task-detail-assignee-row-502-reassign'));

    expect(await screen.findByTestId('task-detail-assignee-row-picker-options-501')).toBeTruthy();
    expect(screen.queryByTestId(`task-detail-assignee-row-picker-options-${OUTSIDER}`)).toBeNull();
    expect(screen.queryByText('Olga Outside')).toBeNull();
  });
});
