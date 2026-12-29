/**
 * Plan's quick-create popover through `DesktopWork`'s own `onCreate`: a reader with no personal board still
 * files the task — to the chip's default, the first writable board — never `save_failed`.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { Db } from '@piju/core/store/db';
import { world } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../DesktopWork';
import { loadQuickCreateSpaces } from '../../views/quickCreateSpaces';
import '../../__tests__/wholeScreen';

const opened: Db[] = [];
afterEach(async () => {
  cleanup();
  await Promise.all(opened.splice(0).map((db) => db.close()));
});

it('a Plan popover create with no personal board lands on the chip\'s default board', async () => {
  const db = await world();
  opened.push(db);
  await db.run('update spaces set is_personal_mine = 0');
  const [first] = await loadQuickCreateSpaces(db);
  render(<DesktopWork db={db} today="2026-09-08" online={false} />);

  fireEvent.click(await screen.findByRole('button', { name: 'Plan my day' }));
  const canvas = await waitFor(() => { const one = document.querySelector('[data-mine-agenda-canvas]'); expect(one).not.toBeNull(); return one!; });
  await waitFor(() => expect(canvas.getAttribute('data-window-start')).not.toBeNull());
  fireEvent.click(canvas, { clientY: 96 });
  const field = await screen.findByTestId('mine-agenda-compose-field');
  fireEvent.change(field, { target: { value: 'Book the florist' } });
  await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });

  await waitFor(async () => {
    const row = await db.get<{ tenant_id: number; space_id: number }>('select tenant_id, space_id from tasks where title = ?', ['Book the florist']);
    expect(row).toEqual({ tenant_id: first.tenantId, space_id: first.spaceId });
  });
});
