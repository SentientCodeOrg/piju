import { expect, test } from 'vitest';
import { desktopFixture } from './harness';

test('membership loss removes cached rows and buries unsent work across restart', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    await fixture.app.call('offline');
    await fixture.app.call('create', { title: 'Membership lost' });
    fixture.api.membership = false;
    await fixture.app.call('online');
    await fixture.app.kill();
    await fixture.app.restart();
    const state = await fixture.app.call('snapshot');
    expect(state.tasks).toEqual([]);
    expect(state.queue).toEqual([]);
    expect(state.review).toMatchObject([{ reason: 'unreachable', type: 'task.create' }]);
    await expect(fixture.app.call('create', { title: 'Forbidden' })).rejects.toThrow('Workspace is unavailable');
    expect(fixture.api.commandRequests).toBe(0);
  } finally { await fixture.close(); }
});

test('revoked credential parks writes without losing the queue', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    await fixture.app.call('offline');
    await fixture.app.call('create', { title: 'Keep queued' });
    fixture.api.revoked = true;
    await fixture.app.call('online');
    expect((await fixture.app.call('snapshot')).state).toMatchObject({ kind: 'parked', mutationsLocked: true });
    await expect(fixture.app.call('create', { title: 'Blocked' })).rejects.toThrow('Sign in again');
    await fixture.app.kill();
    await fixture.app.restart();
    await fixture.app.call('online');
    const state = await fixture.app.call('snapshot');
    expect(state.state.kind).toBe('parked');
    expect(state.queue).toHaveLength(1);
    expect(state.tasks).toContainEqual(expect.objectContaining({ title: 'Keep queued' }));
    expect(fixture.api.commandRequests).toBe(0);
  } finally { await fixture.close(); }
});

test('a 409 command conflict becomes durable review and is never resent', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    fixture.api.conflict = true;
    await fixture.app.call('edit', { taskId: 1, title: 'Conflicting edit' });
    await fixture.app.call('refresh');
    expect((await fixture.app.call('snapshot')).state).toMatchObject({ kind: 'review', commands: [{ reason: 'refused' }] });
    await fixture.app.kill();
    await fixture.app.restart();
    await fixture.app.call('online');
    const state = await fixture.app.call('snapshot');
    expect(state.queue).toEqual([]);
    expect(state.review).toMatchObject([{ httpStatus: 409, reason: 'refused', code: 'conflict' }]);
    expect(fixture.api.commandRequests).toBe(1);
  } finally { await fixture.close(); }
});
