import { expect, test } from 'vitest';
import { desktopFixture } from './harness';

// These literals are the supported on-disk versions, deliberately independent
// of migrate() so adding a version requires adding its release test case.
test.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17])('opens schema v%i and preserves its queued write', async version => {
  const fixture = await desktopFixture({ schemaVersion: version });
  try {
    const state = await fixture.app.call('snapshot');
    expect(state.schemaVersion).toBe(17);
    expect(state.tables).toEqual([
      'appearance', 'appearance_unsent', 'attachments', 'comments', 'cursors', 'dead', 'dependencies', 'history_ranges', 'home_folds',
      'identity', 'label_links', 'labels', 'links', 'marks', 'note_folders', 'notes', 'people', 'pins', 'queue', 'searches',
      'sections', 'spaces', 'tasks', 'time_blocks', 'workspaces',
    ]);
    // ⚠️ V13 ADDS COLUMNS AND NO TABLE, so the list above cannot see it and
    // `schemaVersion` is stamped unconditionally — disable the `from < 13`
    // branch in `core/store/schema.ts` and this case is what goes red.
    expect(state.columns).toContain('spaces.is_personal_mine');
    expect(state.columns).toContain('links.is_listed');
    // ⚠️ AND V16 IS THE ONE VERSION APPLIED BY HAND (`schema.ts`'s
    // `addViewerCanDelete`), so it needs both of its sides: the v15 case
    // arrives without the column and takes the branch, the v16 case arrives
    // with it and must be skipped rather than thrown at.
    expect(state.columns).toContain('attachments.viewer_can_delete');
    // ⚠️ AND V17 IS `if not exists`, so the v17 case arrives already holding
    // `marks` and the branch must run over it without throwing — the same two
    // sides V16 needs, for a table rather than a column.
    if (version > 0) expect(state.queue).toMatchObject([{ type: 'task.complete', targetTaskId: 1 }]);
    await fixture.app.kill();
    await fixture.app.restart();
    expect((await fixture.app.call('snapshot')).queue).toEqual(state.queue);
  } finally { await fixture.close(); }
});

test('interrupted update keeps the profile usable and permits an explicit retry', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    await fixture.app.call('create', { title: 'During update' });
    await fixture.app.call('checkUpdate');
    await fixture.app.call('beginInterruptedUpdate');
    await fixture.api.waitForDownload();
    await fixture.app.kill();
    await fixture.app.restart();
    expect((await fixture.app.call('snapshot')).queue).toHaveLength(1);
    fixture.api.interruptDownload = false;
    await fixture.app.call('checkUpdate');
    expect(await fixture.app.call('installUpdate')).toMatchObject({ installed: true });
    const state = await fixture.app.call('snapshot');
    expect(state.update.kind).toBe('installed');
    expect(state.installedVersion).toBe('0.2.0');
    expect(state.queue).toHaveLength(1);
  } finally { await fixture.close(); }
});

test('a failed download releases sync and leaves the old installation intact', async () => {
  const fixture = await desktopFixture();
  try {
    await fixture.app.call('refresh');
    await fixture.app.call('create', { title: 'Still syncs' });
    fixture.api.failDownload = true;
    await fixture.app.call('checkUpdate');
    expect(await fixture.app.call('installUpdate')).toMatchObject({ installed: false });
    expect((await fixture.app.call('snapshot')).update.kind).toBe('failed');
    await fixture.app.call('refresh');
    const state = await fixture.app.call('snapshot');
    expect(state.queue).toEqual([]);
    expect(state.installedVersion).toBe('0.1.0');
  } finally { await fixture.close(); }
});
