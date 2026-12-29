/**
 * A sub-task dragged into place in the drawer — the web's own
 * `subtaskDrag.ts` over the view's list, each drop one queued `task.move`
 * naming its neighbours with `section_id` null (`subtaskMovePayload()`).
 *
 * The pointer engine is stood in for, as `MineRowDrag.test.tsx` does: jsdom
 * has no layout. What runs is everything from the engine's `onDrop` in.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const { enableDrag } = vi.hoisted(() => ({ enableDrag: vi.fn() }));
vi.mock('../../../../../resources/js/web/seams', () => ({ enableDrag }));
vi.mock('../../../../../resources/js/web/drag/engine', () => ({}));

import { entries } from '@piju/core/store/queue';
import { DesktopWork } from '../../screens/DesktopWork';
import { drawerDb as localDb, openHomeTask, ownEverything, TODAY } from './fixture';

type Drop = (dropped: Element, zone: Element, index: number, neighbours: { after_id: string | null; before_id: string | null } | null) => void;

it('queues one task.move per drop, between the rows it landed, or at the start', async () => {
  const db = await localDb();
  await ownEverything(db);
  render(<DesktopWork db={db} today={TODAY} online={false} />);
  await openHomeTask('Book the hall for the rehearsal');
  await waitFor(() => expect(enableDrag).toHaveBeenCalled());
  const { onDrop, container } = enableDrag.mock.calls.at(-1)![0] as { onDrop: Drop; container: HTMLElement };
  const row = (id: number) => container.querySelector(`[data-subtask-row][data-task-id="${id}"]`)!;

  onDrop(row(9), container, 0, { after_id: null, before_id: '8' });
  await waitFor(async () => expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.move', args: { task_id: 9, section_id: null, before_id: 8 } }));

  onDrop(row(8), container, 0, null);
  await waitFor(async () => expect((await entries(db, 1)).at(-1)).toMatchObject({ type: 'task.move', args: { task_id: 8, section_id: null, at: 'start' } }));
  expect((await entries(db, 1)).map(entry => entry.type)).toEqual(['task.move', 'task.move']);
});
