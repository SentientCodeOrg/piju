import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { claim, settle } from '@piju/core/store/queue';
import { readBatch } from '@piju/core/wire/results';
import { editTask } from '@piju/core/actions/write';
import { t } from '../../../../../resources/js/lang/store.js';
import { GALA } from '@piju/core/view/__tests__/world';
import { homeDb, TODAY } from '../../views/__tests__/fixture';
import { DesktopWork } from '../DesktopWork';
import { flash } from '../../chrome/FlashHost';

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));

/** Collab P6 review G-1: a description fork refused 409 was kept as a comment by the server; main says so, and the tray never sees it. */
describe('DesktopWork — a refused description fork', () => {
  it('flashes that the words were kept as a comment', async () => {
    const db = await homeDb();
    render(<DesktopWork db={db} today={TODAY} online={false} />);

    await editTask(db, GALA, 12, { description: 'Mine' }, undefined, { description: 'Stored by the room' }, true);
    const claimed = (await claim(db, { tenantId: GALA }))!;
    await settle(db, claimed, readBatch({ status: 200, headers: {}, body: { success: true, results: [
      { id: claimed.commands[0].id, type: 'task.update', status: 'error', error: { code: 'edit_conflict', message: 'Changed elsewhere.', http_status: 409, conflicts: [{ field: 'description', yours: 'Mine', theirs: 'Room' }] } },
    ] } }));

    await waitFor(() => expect(flash).toHaveBeenCalledWith(t('description_kept_as_comment'), 'warning'));
    expect(t('description_kept_as_comment')).not.toBe('description_kept_as_comment');
  });
});
