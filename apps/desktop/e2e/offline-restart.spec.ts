import { expect, test } from 'vitest';
import { desktopFixture } from './harness';

test('an offline create survives process death and settles after reconnect', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    await fixture.app.call('offline');
    const made = await fixture.app.call('create', { title: 'Survive restart' });
    await fixture.app.call('complete', { taskId: made.id });
    await fixture.app.kill();
    await fixture.app.restart();
    const before = await fixture.app.call('snapshot');
    expect(before.tasks).toContainEqual(expect.objectContaining({ id: made.id, title: 'Survive restart' }));
    expect(before.state.kind).toBe('offline');
    expect(before.queue).toHaveLength(2);
    await fixture.app.call('online');
    const after = await fixture.app.call('snapshot');
    expect(after.queue).toEqual([]);
    expect(after.tasks).toContainEqual(expect.objectContaining({ id: 800, title: 'Survive restart' }));
    expect(after.tasks.find((task: { id: number }) => task.id === 800).completed_at).toBe('2026-09-20T10:00:00Z');
    expect(after.tasks.some((task: { id: number }) => task.id < 0)).toBe(false);
  } finally { await fixture.close(); }
});

test('an offline block move survives process death and settles after reconnect', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    await fixture.app.call('createBlock', {
      title: 'Deep work', blockDate: '2026-09-20', startTime: '09:00', durationMinutes: 60,
    });
    await fixture.app.call('online');
    const created = await fixture.app.call('snapshot');
    const block = created.time_blocks.find((row: { title: string }) => row.title === 'Deep work');
    expect(block.id).toBe(900);

    await fixture.app.call('offline');
    await fixture.app.call('moveBlock', {
      blockId: block.id, blockDate: '2026-09-21', startTime: '10:30',
    });
    await fixture.app.kill();
    await fixture.app.restart();
    const before = await fixture.app.call('snapshot');
    expect(before.time_blocks).toContainEqual(expect.objectContaining({
      id: 900, block_date: '2026-09-21', start_time: '10:30',
    }));
    expect(before.queue).toHaveLength(1);

    await fixture.app.call('online');
    const after = await fixture.app.call('snapshot');
    expect(after.queue).toEqual([]);
    expect(after.time_blocks).toContainEqual(expect.objectContaining({
      id: 900, block_date: '2026-09-21', start_time: '10:30',
    }));
  } finally { await fixture.close(); }
});

/**
 * ⚠️ A NOTE **CREATED** OFFLINE, WHICH IS THE ONE PATH AN EDIT-ONLY CHECK
 * NEVER TOUCHES. An edit names a row the server already has; a create names a
 * row only this device knows about, under a negative id, and the whole
 * question is whether that id is ADOPTED when the server answers or left
 * standing beside the server's own copy. Kept, the reader has two notes on one
 * board for ever, one of which can never be edited or deleted anywhere else.
 */
test('an offline note create survives process death and settles into one row', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    await fixture.app.call('offline');
    const made = await fixture.app.call('createNote', { title: 'Bar rota', body: 'Two on the door.' });
    expect(made.id).toBeLessThan(0);
    await fixture.app.call('editNote', { noteId: made.id, body: 'Three on the door.' });
    await fixture.app.kill();
    await fixture.app.restart();

    const before = await fixture.app.call('snapshot');
    expect(before.state.kind).toBe('offline');
    expect(before.notes).toEqual([expect.objectContaining({
      id: made.id, title: 'Bar rota', body: 'Three on the door.',
    })]);
    // ⚠️ TWO ENTRIES, AND THE EDIT STILL NAMES THE LOCAL ID. Nothing has
    // rewritten it yet — `claim()` will not even send the two together.
    expect(before.queue.map((row: { type: string }) => row.type)).toEqual(['note.create', 'note.update']);
    expect(before.queue[1].args.note_id).toBe(made.id);

    await fixture.app.call('online');
    const after = await fixture.app.call('snapshot');

    expect(after.queue).toEqual([]);
    // Exactly one row: the negative id adopted, not a duplicate beside the
    // server's — and carrying the edit that was queued against the local id.
    expect(after.notes).toEqual([expect.objectContaining({
      id: 1000, title: 'Bar rota', body: 'Three on the door.',
    })]);
    expect(after.notes.some((note: { id: number }) => note.id < 0)).toBe(false);
  } finally { await fixture.close(); }
});

/**
 * ⚠️ AN EDIT, NOT A CREATE — the path `comment.create`'s own test never
 * touches, and the one the acceptance check names: the thread must show the
 * SERVER'S `edited_at`, not a value the overlay drew from this device's own
 * clock and never corrected. `comment.update` DRAWS the new body straight
 * away, offline, so `before` already carries it — what only the reconnect
 * can prove is the timestamp, because the fixture server answers with a
 * fixed stamp `editComment` (which sends no `now`, unlike the coordinator's
 * own pinned clock) could never produce on its own. A batch that drew the
 * edit locally and never actually settled the pull would leave `after`
 * showing the same locally-guessed stamp `before` already had.
 */
test('editing a comment offline settles the body and the server\'s edited_at after reconnect', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    await fixture.app.call('comment', { taskId: 1, body: 'First draft.' });
    await fixture.app.call('online');
    const posted = await fixture.app.call('snapshot');
    const commentId = posted.comments.find((row: { body: string }) => row.body === 'First draft.').id;
    expect(commentId).toBeGreaterThan(0);

    await fixture.app.call('offline');
    await fixture.app.call('editComment', { commentId, body: 'Edited on the train.' });
    await fixture.app.kill();
    await fixture.app.restart();

    const before = await fixture.app.call('snapshot');
    expect(before.state.kind).toBe('offline');
    expect(before.comments).toEqual([expect.objectContaining({ id: commentId, body: 'Edited on the train.' })]);
    // The overlay's own clock, proven distinct from what the reconnect will
    // later deliver, so the assertion below cannot pass by coincidence.
    expect(before.comments[0].edited_at).not.toBe('2026-09-20T10:00:00Z');
    expect(before.queue.map((row: { type: string }) => row.type)).toEqual(['comment.update']);

    await fixture.app.call('online');
    const after = await fixture.app.call('snapshot');

    expect(after.queue).toEqual([]);
    expect(after.comments).toEqual([expect.objectContaining({
      id: commentId, body: 'Edited on the train.', edited_at: '2026-09-20T10:00:00Z',
    })]);
  } finally { await fixture.close(); }
});

/**
 * ⚠️ THE ACCEPTANCE CHECK BATCH 7 NAMES: A REMOVAL, NOT A CREATE OR AN EDIT.
 * `attachment.delete` never mints and names no `taskId` — `removeAttachment`
 * only appends the command, so there is no local row to delete and check;
 * the file itself must still be there after restart (queued, not applied),
 * and it must be exactly one row in the queue, not zero and not two. The
 * server side of the removal is server work already shipped (`811722bb`) —
 * this proves only that the desktop's own offline queue behaves like every
 * other command's, the same shape `e2e/offline-restart.spec.ts` already
 * proves for tasks, notes and comments.
 */
test('an offline attachment delete survives process death and finds exactly one command in the queue', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    const before = await fixture.app.call('snapshot');
    expect(before.attachments).toContainEqual(expect.objectContaining({ id: 950, original_name: 'Floor plan.pdf' }));

    await fixture.app.call('offline');
    await fixture.app.call('deleteAttachment', { attachmentId: 950 });
    await fixture.app.kill();
    await fixture.app.restart();

    const offline = await fixture.app.call('snapshot');
    expect(offline.state.kind).toBe('offline');
    expect(offline.queue).toHaveLength(1);
    expect(offline.queue[0].type).toBe('attachment.delete');
    expect(offline.queue[0].args.attachment_id).toBe(950);
    // Queued, not applied locally — the row itself survives the restart.
    expect(offline.attachments).toContainEqual(expect.objectContaining({ id: 950 }));

    await fixture.app.call('online');
    const after = await fixture.app.call('snapshot');
    expect(after.queue).toEqual([]);
    // The server-side removal answers with a smaller whole set; the next
    // pull replaces the local mirror with it, which is what makes the file
    // gone rather than merely unqueued.
    expect(after.attachments.some((row: { id: number }) => row.id === 950)).toBe(false);
  } finally { await fixture.close(); }
});

test.each(['browser', 'pairing'])('%s handoff authorizes the existing API without exposing credentials in state', async mode => {
  const fixture = await desktopFixture();
  try {
    expect(await fixture.app.call('authenticate', { mode })).toEqual({ signedIn: 1, failures: 0 });
    await fixture.app.call('online');
    const state = await fixture.app.call('snapshot');
    expect(state.state.kind).toBe('idle');
    expect(state.tasks).toContainEqual(expect.objectContaining({ title: 'Seed' }));
    expect(JSON.stringify(state)).not.toMatch(/FixtureCredential|Bearer|code_verifier/);
    if (mode === 'browser') expect(await fixture.app.call('authenticate', { mode })).toEqual({ signedIn: 0, failures: 1 });
  } finally { await fixture.close(); }
});

test('death after server commit replays the persisted batch key without a duplicate create', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    await fixture.app.call('create', { title: 'One creation' });
    fixture.api.loseCommandResponse = true;
    await fixture.app.call('beginHeldSync');
    await fixture.api.waitForCommit();
    await fixture.app.kill();
    fixture.api.loseCommandResponse = false;
    await fixture.app.restart();
    const before = await fixture.app.call('snapshot');
    expect(before.queue).toHaveLength(1);
    expect(before.queue[0].batchKey).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    await fixture.app.call('online');
    const after = await fixture.app.call('snapshot');
    expect(after.queue).toEqual([]);
    expect(after.tasks.filter((task: { title: string }) => task.title === 'One creation')).toHaveLength(1);
    expect(fixture.api.appliedCreates).toBe(1);
    expect(fixture.api.commandRequests).toBe(2);
  } finally { await fixture.close(); }
});
