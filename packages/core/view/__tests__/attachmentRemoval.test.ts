/**
 * Taking a file off a task, from a client that may be on a train.
 *
 * ⚠️ THE QUEUE IS THE OPTIMISTIC STATE, WHICH IS THE WHOLE POINT OF THESE
 * ASSERTIONS. The attachment set is replaced whole on every pull — that table
 * has no `updated_at`, so absence is removal — and a row deleted from the
 * mirror would therefore reappear in front of somebody who had just watched it
 * go. So `attachedTo()` hides what `removeAttachment()` has queued, and keeps
 * hiding it until the command has drained and the server's own answer arrives
 * without the row.
 */

import { describe, expect, it } from 'vitest';

import { attachedTo } from '../notes';
import { removeAttachment } from '../../actions/write';
import { claim, entries } from '../../store/queue';
import { GALA, STUDIO, world } from './world';

/** The fixture's two files on task 3, newest last. */
const PLAN = 900;

describe('removing an attachment', () => {
  it('queues a command rather than deleting anything locally', async () => {
    const db = await world();

    await removeAttachment(db, GALA, PLAN);

    const queued = (await entries(db, GALA)).filter((row) => row.type === 'attachment.delete');

    expect(queued).toHaveLength(1);
    expect(queued[0].args).toEqual({ attachment_id: PLAN });
    // The row is still in the mirror: the server has not agreed yet.
    expect(await db.all('select id from attachments where tenant_id = ? and id = ?', [GALA, PLAN])).toHaveLength(1);
  });

  it('stops listing a file whose removal is on its way', async () => {
    const db = await world();
    const before = await attachedTo(db, GALA, 3);
    const going = before[0];

    await removeAttachment(db, GALA, going.id);

    const after = await attachedTo(db, GALA, 3);

    expect(before).toHaveLength(2);
    expect(after.map((one) => one.id)).not.toContain(going.id);
    expect(after).toHaveLength(1);
  });

  /**
   * ⚠️ TWO WORKSPACES, TWO ID SPACES. An attachment 41 in one is not the
   * attachment 41 in the other, and a lookup that forgot the tenant would take
   * a colleague's file off a board nobody asked about.
   */
  it('hides it only in the workspace the removal was queued in', async () => {
    const db = await world();
    const files = await attachedTo(db, GALA, 3);

    await removeAttachment(db, STUDIO, files[0].id);

    expect((await attachedTo(db, GALA, 3)).map((one) => one.id)).toContain(files[0].id);
  });

  // A command in flight is still a command: the row stays hidden until the
  // server has answered and the pull has replaced the set without it.
  it('keeps it hidden while the command is in flight', async () => {
    const db = await world();
    const files = await attachedTo(db, GALA, 3);

    await removeAttachment(db, GALA, files[0].id);
    // Claimed is "sent, waiting for an answer" — the row stays hidden through it.
    await claim(db, { tenantId: GALA, now: Date.now() });

    expect((await attachedTo(db, GALA, 3)).map((one) => one.id)).not.toContain(files[0].id);
  });
});
