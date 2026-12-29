import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { SyncPage, TimeEntryRow } from '../../wire/types';
import type { Applicable } from '../store';
import { recorded } from '../../wire/__tests__/fixtures';
import { append } from '../queue';
import {
  ERASED_TABLES, applyPull, board, cursorFor, forgetEverything, forgetWorkspace, knownWorkspaces, rememberMe,
  rememberPeople, spaces, storedMe, storedPeople, task,
  SEARCHES_KEPT, forgetSearch, forgetSearches, recentSearches, rememberSearch,
  clearUnsentLook, holdUnsentLook, rememberAppearance, storedAppearance, unsentLook,
  rememberHomeFold, storedHomeFolds, storedHomeCards, pulledEveryWorkspace, rememberWorkspaces, storedWorkspaces,
  readMark, writeMark,
} from '../store';
import { freshDb } from '../node';

const page = (response: { body: unknown }): SyncPage => response.body as SyncPage;

const first = recorded.syncFirst.body as SyncPage;

// `timeEntries`: applyPull's own (Pull) spelling of the page's `time_entries`.
const blank = (over: Partial<SyncPage> & { timeEntries?: TimeEntryRow[] } = {}): SyncPage => ({
  cursor: 'c', reset: false, more: false,
  spaces: [], sections: [], tasks: [], links: [], labels: [], label_links: [], pins: [],
  notes: [], note_folders: [], attachments: [], comments: [],
  tombstones: { space: [], section: [], task: [] },
  ...over,
});

/**
 * A completed WALK, which is what `applyPull` really takes — `pull()`'s own
 * camelCase shape, where the keys a page spells `label_links` and
 * `personal_space_id` have been read off the last page already.
 */
const walk = (over: Partial<Applicable> = {}): Applicable => ({ ...blank(), ...over });

describe('applying what the server actually answered', () => {
  it('writes a first pull whole', async () => {
    const db = await freshDb();
    const first = page(recorded.syncFirst);

    const applied = await applyPull(db, 1, first);

    expect(applied).toMatchObject({ reset: true, spaces: 1, sections: 2, tasks: 2, links: 2, labels: 1 });
    expect(await spaces(db, 1)).toHaveLength(1);
    expect(await cursorFor(db, 1)).toBe(first.cursor);
  });

  it('keeps the booleans as booleans across the round trip', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));

    const sections = await db.all<{ id: number; is_done_section: number }>(
      'select id, is_done_section from sections order by id'
    );
    const fromServer = page(recorded.syncFirst).sections;

    expect(sections.map((row) => !!row.is_done_section)).toEqual(fromServer.map((row) => row.is_done_section));
  });

  it('stores a note folder’s published flag, false when the row omits it', async () => {
    const db = await freshDb();

    await applyPull(db, 1, walk({
      noteFolders: [
        { id: 1, space_id: 1, name: 'Plain', rank: 'a' },
        { id: 2, space_id: 1, name: 'Public', rank: 'b', published: true },
      ],
    }));

    expect((await db.all<{ id: number; published: number }>('select id, published from note_folders order by id')).map((r) => Number(r.published))).toEqual([0, 1]);
  });

  it('stores a note’s editor, and its labels as a whole set that absence leaves alone', async () => {
    const db = await freshDb();
    const note = { id: 5, space_id: 1, folder_id: null, title: 'N', body: null, rank: 'a', pinned_at: null, updated_at: null, updated_by: 7 };

    await applyPull(db, 1, walk({ notes: [note], noteLabels: [{ note_id: 5, label_id: 3 }, { note_id: 5, label_id: 4 }] }));
    await applyPull(db, 1, walk({ noteLabels: [{ note_id: 5, label_id: 4 }] }));
    await applyPull(db, 1, walk());

    expect(await db.get('select updated_by from notes where id = 5')).toEqual({ updated_by: 7 });
    expect(await db.all('select note_id, label_id from note_labels')).toEqual([{ note_id: 5, label_id: 4 }]);
  });

  /**
   * ⚠️ ABSENT IS NULL, AND NULL IS NOT `0`. `/v1` runs both ways: a build in an
   * app store meets whichever server it meets, and one from before these two
   * keys sends neither. Written as `0` and `1` — the values a reasonable
   * default picks — the store would be asserting "no board is yours" and
   * "every link is a card", and My tasks would answer confidently with the
   * wrong list instead of saying it has not been told. See schema V13.
   */
  it('records a key an older server did not send as null, not as a default', async () => {
    const db = await freshDb();

    await applyPull(db, 1, blank({
      reset: true,
      spaces: [{
        id: 5, name: 'Board', color: null, icon: null, icon_emoji: null, icon_url: null,
        visibility: 'private', archived_at: null, updated_at: null,
      }],
      links: [{ task_id: 9, space_id: 5, section_id: null, rank: 'a', is_home: true }],
    }));

    expect(await db.get('select is_personal_mine from spaces where tenant_id = 1 and id = 5'))
      .toEqual({ is_personal_mine: null });
    expect(await db.get('select is_listed from links where tenant_id = 1 and task_id = 9'))
      .toEqual({ is_listed: null });
  });

  it('records what a server that sends them said, both ways', async () => {
    const db = await freshDb();

    await applyPull(db, 1, walk({
      reset: true,
      personalSpaceId: 5,
      spaces: [
        {
          id: 5, name: 'Mine', color: null, icon: null, icon_emoji: null, icon_url: null,
          visibility: 'private', archived_at: null, updated_at: null,
        },
        {
          id: 6, name: 'Theirs', color: null, icon: null, icon_emoji: null, icon_url: null,
          visibility: 'team', archived_at: null, updated_at: null,
        },
      ],
      links: [
        { task_id: 9, space_id: 5, section_id: null, rank: 'a', is_home: true, is_listed: true },
        { task_id: 10, space_id: 5, section_id: null, rank: 'b', is_home: false, is_listed: false },
      ],
    }));

    expect(await db.all('select id, is_personal_mine from spaces where tenant_id = 1 order by id'))
      .toEqual([{ id: 5, is_personal_mine: 1 }, { id: 6, is_personal_mine: 0 }]);
    expect(await db.all('select task_id, is_listed from links where tenant_id = 1 order by task_id'))
      .toEqual([{ task_id: 9, is_listed: 1 }, { task_id: 10, is_listed: 0 }]);
  });

  /**
   * ⚠️ THE ANSWER REACHES A DEVICE THAT IS ALREADY SYNCED, WHICH IS THE WHOLE
   * REASON IT IS NOT A COLUMN OF A SPACE ROW. `spaces` walks incrementally: a
   * known board is re-sent only when its own `updated_at` passes the cursor's
   * mark, and deploying a feature moves no `updated_at`. A marker riding the
   * row would have reached every new install and no existing one — the phone
   * would have pulled `spaces: []` for ever with the personal half
   * unanswerable and no way back short of signing out.
   */
  it('answers the whole workspace from a pull that carries no space rows', async () => {
    const db = await freshDb();

    await applyPull(db, 1, blank({
      reset: true,
      spaces: [
        {
          id: 5, name: 'Mine', color: null, icon: null, icon_emoji: null, icon_url: null,
          visibility: 'private', archived_at: null, updated_at: null,
        },
        {
          id: 6, name: 'Theirs', color: null, icon: null, icon_emoji: null, icon_url: null,
          visibility: 'team', archived_at: null, updated_at: null,
        },
      ],
    }));

    expect(await db.all('select id, is_personal_mine from spaces where tenant_id = 1 order by id'))
      .toEqual([{ id: 5, is_personal_mine: null }, { id: 6, is_personal_mine: null }]);

    await applyPull(db, 1, walk({ personalSpaceId: 5, spaces: [] }));

    expect(await db.all('select id, is_personal_mine from spaces where tenant_id = 1 order by id'))
      .toEqual([{ id: 5, is_personal_mine: 1 }, { id: 6, is_personal_mine: 0 }]);
  });

  /**
   * ⚠️ "NONE OF THESE IS YOURS" IS AN ANSWER. A reader with no personal board
   * in this workspace gets `null`, and every row is written `0` — told, and
   * told no. Only a server that never sends the field at all leaves the NULL
   * that makes My tasks say it has not been told.
   */
  it('takes a null marker as an answer rather than as silence', async () => {
    const db = await freshDb();

    await applyPull(db, 1, walk({
      reset: true,
      personalSpaceId: null,
      spaces: [{
        id: 5, name: 'Board', color: null, icon: null, icon_emoji: null, icon_url: null,
        visibility: 'private', archived_at: null, updated_at: null,
      }],
    }));

    expect(await db.get('select is_personal_mine from spaces where tenant_id = 1 and id = 5'))
      .toEqual({ is_personal_mine: 0 });
  });

  it('applies an incremental pull on top without dropping what came before', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    const before = (await db.all('select * from tasks')).length;

    const applied = await applyPull(db, 1, page(recorded.syncIncremental));

    expect(applied.reset).toBe(false);
    expect((await db.all('select * from tasks')).length).toBeGreaterThanOrEqual(before);
    expect(await cursorFor(db, 1)).toBe(page(recorded.syncIncremental).cursor);
  });

  it('replaces links whole, because absence from the set is the delete', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    await applyPull(db, 1, blank({ cursor: 'later', links: [] }));

    // Merging instead of replacing would keep two links to boards the server
    // has stopped sending — cards drawn where they no longer are.
    expect(await db.all('select * from links')).toHaveLength(0);
  });

  it('replaces labels whole for the same reason', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    expect(await db.all('select * from labels')).toHaveLength(1);

    await applyPull(db, 1, blank({ cursor: 'later', labels: [] }));

    expect(await db.all('select * from labels')).toHaveLength(0);
  });

  it('leaves this month’s blocks when an older history window is replaced', async () => {
    const db = await freshDb();
    const block = {
      id: 7, task_id: null, title: 'This month', block_date: '2026-09-22',
      start_time: '09:00', duration_minutes: 60, completed_at: null,
    };

    await applyPull(db, 1, walk({
      blocks: [block],
      retention: { retainCompletedSince: '2026-06-01', calendarFrom: '2026-09-01', calendarTo: '2026-09-30' },
    }));
    await applyPull(db, 1, walk({
      blocks: [],
      retention: { retainCompletedSince: '2024-01-01', calendarFrom: '2024-01-01', calendarTo: '2024-01-31' },
    }));

    expect(await db.all('select id, block_date from time_blocks'))
      .toEqual([{ id: 7, block_date: '2026-09-22' }]);
  });

  it('takes a block that drifted into the window rather than colliding with it', async () => {
    const db = await freshDb();

    // Planned long ago, below today's calendar floor — so the bounded delete
    // never reaches it and it is still on disk under its OLD date.
    await applyPull(db, 1, walk({
      blocks: [{
        id: 7, task_id: null, title: 'Old plan', block_date: '2024-03-04',
        start_time: '09:00', duration_minutes: 60, completed_at: null,
      }],
      retention: { retainCompletedSince: '2024-01-01', calendarFrom: '2024-01-01', calendarTo: '2024-12-31' },
    }));

    // Somebody dragged it into this month on the web. The delete below is keyed
    // on the LOCAL date, which is still 2024, so the stale row survives it and
    // the insert lands on a primary key that is already there. A bare insert
    // raises inside applyPull's one transaction and the whole pull is lost.
    await expect(applyPull(db, 1, walk({
      blocks: [{
        id: 7, task_id: null, title: 'Old plan', block_date: '2026-09-22',
        start_time: '14:00', duration_minutes: 30, completed_at: null,
      }],
      retention: { retainCompletedSince: '2026-06-01', calendarFrom: '2026-09-01', calendarTo: '2026-09-30' },
    }))).resolves.toBeTruthy();

    expect(await db.all('select id, block_date, start_time, duration_minutes from time_blocks'))
      .toEqual([{ id: 7, block_date: '2026-09-22', start_time: '14:00', duration_minutes: 30 }]);
  });

  it('sweeps a block left below the rolling calendar floor', async () => {
    const db = await freshDb();

    await applyPull(db, 1, walk({
      blocks: [{
        id: 7, task_id: null, title: 'Old therapy', block_date: '2025-05-01',
        start_time: '09:00', duration_minutes: 60, completed_at: null,
      }],
      retention: { retainCompletedSince: '2025-01-01', calendarFrom: '2025-01-01', calendarTo: '2025-12-31' },
    }));

    // Months later the floor has rolled past it and it was deleted on the web.
    // The bounded delete cannot reach under `calendarFrom` and no pull names it
    // again, so without a sweep it stays on disk for ever — drawn the moment
    // the reader dials the range back, and answered 404 the moment they drag it.
    await applyPull(db, 1, walk({
      blocks: [],
      retention: { retainCompletedSince: '2026-06-01', calendarFrom: '2026-09-01', calendarTo: '2026-09-30' },
    }));

    expect(await db.all('select id from time_blocks')).toEqual([]);
  });

  it('never sweeps below the floor of an ADDITIVE history pull', async () => {
    const db = await freshDb();

    await applyPull(db, 1, walk({
      blocks: [{
        id: 7, task_id: null, title: 'December', block_date: '2023-12-05',
        start_time: '09:00', duration_minutes: 60, completed_at: null,
      }],
      retention: { retainCompletedSince: '2023-12-01', calendarFrom: '2023-12-01', calendarTo: '2023-12-31' },
    }), Date.now(), { advanceCursor: false });

    // ⚠️ THE GATE. A history pull narrows `calendarFrom` to the interval it
    // asked for, so an ungated sweep would erase December while hydrating
    // January — which is precisely what `hydrateHistory` promises it cannot do.
    await applyPull(db, 1, walk({
      blocks: [{
        id: 8, task_id: null, title: 'January', block_date: '2024-01-10',
        start_time: '09:00', duration_minutes: 60, completed_at: null,
      }],
      retention: { retainCompletedSince: '2024-01-01', calendarFrom: '2024-01-01', calendarTo: '2024-01-31' },
    }), Date.now(), { advanceCursor: false });

    expect(await db.all('select id from time_blocks order by id')).toEqual([{ id: 7 }, { id: 8 }]);
  });
});

describe('the Home arrangement', () => {
  const stacks = [['today_plan', '-badges'], ['blocked', 'assigned']];
  const stock = [['today_plan', 'badges'], ['assigned', 'blocked']];

  it('is absent before anything has pulled it', async () => {
    const db = await freshDb();

    expect(await storedHomeCards(db)).toBeNull();
  });

  it('is replaced whole when a pull carries it', async () => {
    const db = await freshDb();

    await applyPull(db, 1, walk({ homeCards: { stacks, stock } }));

    expect(await storedHomeCards(db)).toEqual({ tenantId: 1, stacks, stock });
  });

  it('is left untouched when the field is absent, like the pins', async () => {
    const db = await freshDb();

    await applyPull(db, 1, walk({ homeCards: { stacks, stock } }));
    // A later pull that says nothing about it — any OTHER workspace's answer,
    // or a server a version behind — must not erase what the first pull wrote.
    await applyPull(db, 1, walk());

    expect(await storedHomeCards(db)).toEqual({ tenantId: 1, stacks, stock });
  });

  it('replaces the whole set again on a second pull, not a merge of the two', async () => {
    const db = await freshDb();

    await applyPull(db, 1, walk({ homeCards: { stacks, stock } }));
    await applyPull(db, 1, walk({ homeCards: { stacks: [['files']], stock } }));

    expect((await storedHomeCards(db))?.stacks).toEqual([['files']]);
  });

  it('drops the old tenant\'s row when the default workspace changes, not just its own', async () => {
    const db = await freshDb();

    await applyPull(db, 1, walk({ homeCards: { stacks, stock } }));
    // The reader switched default workspace — tenant 2's pull now carries the
    // field. Tenant 1's row shares no primary key with tenant 2's, so an
    // upsert on `tenant_id` would leave both rows on disk forever.
    await applyPull(db, 2, walk({ homeCards: { stacks: [['files']], stock: [['files']] } }));

    expect(await db.all('select tenant_id from home_cards')).toEqual([{ tenant_id: 2 }]);
    expect(await storedHomeCards(db)).toEqual({ tenantId: 2, stacks: [['files']], stock: [['files']] });
  });
});

describe('reset', () => {
  it('empties the workspace it is about', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    await applyPull(db, 1, blank({ cursor: 'after-reset', reset: true }));

    expect(await db.all('select * from spaces')).toHaveLength(0);
    expect(await db.all('select * from tasks')).toHaveLength(0);
    expect(await cursorFor(db, 1)).toBe('after-reset');
  });

  it('leaves every OTHER workspace exactly where it was', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    await applyPull(db, 2, page(recorded.syncFirst));

    await applyPull(db, 1, blank({ cursor: 'after-reset', reset: true }));

    // This is the whole reason every row carries a tenant_id: one membership's
    // reset is not the account's.
    expect(await spaces(db, 1)).toHaveLength(0);
    expect(await spaces(db, 2)).toHaveLength(1);
    expect(await cursorFor(db, 2)).toBe(page(recorded.syncFirst).cursor);
  });

  it('does not touch the queue', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{\"task_id\":1}', 0)");

    await applyPull(db, 1, blank({ cursor: 'after-reset', reset: true }));

    // The queue holds writes the server has never seen. A reset arrives for
    // something as ordinary as being added to a board.
    expect(await db.all('select * from queue')).toHaveLength(1);
  });

  it('is what forgetWorkspace does on its own, queue included', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    await applyPull(db, 1, walk({
      blocks: [{
        id: 7, task_id: null, title: 'Therapy', block_date: '2026-09-22',
        start_time: '09:00', duration_minutes: 60, completed_at: null,
      }],
      homeCards: { stacks: [['today_plan']], stock: [['today_plan']] },
    }));
    await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{\"task_id\":1}', 0)");

    // The fixture has to be worth clearing, or the assertion below asserts nothing.
    expect(await storedHomeCards(db)).not.toBeNull();

    await forgetWorkspace(db, 1);

    expect(await spaces(db, 1)).toHaveLength(0);
    expect(await db.all('select * from time_blocks')).toHaveLength(0);
    expect(await storedHomeCards(db)).toBeNull();
    // The queue is the caller's to decide about — `queue.abandon()` is what
    // buries it, because those writes were the reader's and never went.
    expect(await db.all('select * from queue')).toHaveLength(1);
    // And the cursor goes, so rejoining later is a first pull rather than a
    // delta the server would refuse.
    expect(await cursorFor(db, 1)).toBeNull();
  });
});

describe('tombstones', () => {
  it('takes a task and every link to it', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    const doomed = page(recorded.syncFirst).tasks[0].id;

    await applyPull(db, 1, blank({
      cursor: 'later',
      links: page(recorded.syncFirst).links,
      tombstones: { space: [], section: [], task: [doomed] },
    }));

    expect(await task(db, 1, doomed)).toBeNull();
    expect(await db.all('select * from links where task_id = ?', [doomed])).toHaveLength(0);
  });

  it('takes a space with its sections and its links, which the feed does not repeat', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    const doomed = page(recorded.syncFirst).spaces[0].id;

    await applyPull(db, 1, blank({
      cursor: 'later',
      tombstones: { space: [doomed], section: [], task: [] },
    }));

    expect(await db.all('select * from sections where space_id = ?', [doomed])).toHaveLength(0);
    expect(await db.all('select * from links where space_id = ?', [doomed])).toHaveLength(0);
  });

  it('is scoped to the workspace it arrived for', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    await applyPull(db, 2, page(recorded.syncFirst));
    const doomed = page(recorded.syncFirst).tasks[0].id;

    await applyPull(db, 1, blank({ cursor: 'later', tombstones: { space: [], section: [], task: [doomed] } }));

    expect(await task(db, 1, doomed)).toBeNull();
    expect(await task(db, 2, doomed)).not.toBeNull();
  });
});

describe('recurrence, approval and time entries (mobile web-parity A2/E)', () => {
  it('stores a recurrence rule and an approval answer on the task row', async () => {
    const db = await freshDb();
    const taskId = page(recorded.syncFirst).tasks[0].id;

    await applyPull(db, 1, page(recorded.syncFirst));
    await applyPull(db, 1, blank({
      cursor: 'later',
      tasks: [{
        ...page(recorded.syncFirst).tasks[0],
        recurrence: { frequency: 'weekly', interval: 1, weekdays: '1,4', mode: 'on_schedule', ends_on: null, max_occurrences: null },
        approval_status: 'approved',
      }],
    }));

    const row = await task(db, 1, taskId);

    expect(JSON.parse(row?.recurrence as unknown as string)).toEqual({
      frequency: 'weekly', interval: 1, weekdays: '1,4', mode: 'on_schedule', ends_on: null, max_occurrences: null,
    });
    expect(row?.approval_status).toBe('approved');
  });

  it('upserts time entries incrementally, never wiping the ones nobody touched', async () => {
    const db = await freshDb();
    const taskId = page(recorded.syncFirst).tasks[0].id;

    await applyPull(db, 1, page(recorded.syncFirst));
    await applyPull(db, 1, blank({
      cursor: 'a',
      timeEntries: [{ id: 101, task_id: taskId, user_id: 5, minutes: 30, entry_date: '2026-09-20', note: 'first' }],
    }));
    await applyPull(db, 1, blank({
      cursor: 'b',
      timeEntries: [{ id: 102, task_id: taskId, user_id: 5, minutes: 15, entry_date: '2026-09-21', note: null }],
    }));

    const rows = await db.all<{ id: number; minutes: number }>(
      'select id, minutes from time_entries where tenant_id = ? and task_id = ? order by id', [1, taskId]
    );

    expect(rows).toEqual([{ id: 101, minutes: 30 }, { id: 102, minutes: 15 }]);
  });

  it('drops a time entry named in the tombstone bucket', async () => {
    const db = await freshDb();
    const taskId = page(recorded.syncFirst).tasks[0].id;

    await applyPull(db, 1, page(recorded.syncFirst));
    await applyPull(db, 1, blank({
      cursor: 'a',
      timeEntries: [{ id: 201, task_id: taskId, user_id: 5, minutes: 10, entry_date: '2026-09-20', note: null }],
    }));
    await applyPull(db, 1, blank({ cursor: 'b', tombstones: { space: [], section: [], task: [], time_entry: [201] } }));

    expect(await db.all('select * from time_entries where tenant_id = ? and id = ?', [1, 201])).toHaveLength(0);
  });

  it('takes a task\'s logged time with it when the task itself is tombstoned', async () => {
    const db = await freshDb();
    const taskId = page(recorded.syncFirst).tasks[0].id;

    await applyPull(db, 1, page(recorded.syncFirst));
    await applyPull(db, 1, blank({
      cursor: 'a',
      timeEntries: [{ id: 301, task_id: taskId, user_id: 5, minutes: 10, entry_date: '2026-09-20', note: null }],
    }));
    await applyPull(db, 1, blank({
      cursor: 'b',
      links: page(recorded.syncFirst).links,
      tombstones: { space: [], section: [], task: [taskId] },
    }));

    expect(await db.all('select * from time_entries where tenant_id = ? and task_id = ?', [1, taskId])).toHaveLength(0);
  });
});

describe('the cursor', () => {
  it('is one per membership', async () => {
    const db = await freshDb();

    await applyPull(db, 1, blank({ cursor: 'one' }));
    await applyPull(db, 7, blank({ cursor: 'seven' }));

    expect(await cursorFor(db, 1)).toBe('one');
    expect(await cursorFor(db, 7)).toBe('seven');
    expect(await knownWorkspaces(db)).toEqual([1, 7]);
  });

  it('is stored verbatim, opaque as the server means it', async () => {
    const db = await freshDb();
    const real = page(recorded.syncFirst).cursor;

    await applyPull(db, 1, page(recorded.syncFirst));

    expect(await cursorFor(db, 1)).toBe(real);
  });

  it('lands in the same transaction as the rows it describes', async () => {
    const db = await freshDb();

    // A cursor committed without its rows claims they are stored; the next
    // pull then starts after rows nothing ever wrote.
    await expect(
      applyPull(db, 1, blank({ cursor: 'bad', tasks: [{ nonsense: true } as never] }))
    ).rejects.toThrow();

    expect(await cursorFor(db, 1)).toBeNull();
  });
});

describe('a board', () => {
  it('is ordered by the rank as bytes, which is what the database and the server both do', async () => {
    const db = await freshDb();
    const first = page(recorded.syncFirst);
    const spaceId = first.spaces[0].id;

    await applyPull(db, 1, {
      ...first,
      links: first.links.map((link, index) => ({
        ...link,
        space_id: spaceId,
        section_id: null,
        // '9' < 'i' < 'z' as bytes, and as numbers 9 > nothing: an ordering
        // that read the rank as a number would put these the other way round.
        rank: ['i', '9'][index] ?? 'z',
      })),
    });

    const cards = await board(db, 1, spaceId);

    expect(cards.map((card) => card.rank)).toEqual(['9', 'i']);
  });
});

describe('what applyPull owes the queue', () => {
  it('lays the unsent writes back over the rows it just wrote', async () => {
    const db = await freshDb();
    const id = first.tasks[0].id;

    await applyPull(db, 1, page(recorded.syncFirst));
    await append(db, { tenantId: 1, type: 'task.update', args: { task_id: id, title: 'Typed on the train' } });

    // The server has never heard of the edit and keeps answering the old title.
    const applied = await applyPull(db, 1, page(recorded.syncFirst));

    // ⚠️ THE REPLAY IS PART OF APPLYING A PULL, not something the caller owes.
    // As one line in sync() it made every other caller of this function wrong
    // by omission.
    expect(applied.replayed).toBe(1);
    expect((await task(db, 1, id))?.title).toBe('Typed on the train');
  });

  it('puts a locally created card back on its board, which the link sweep had removed', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    const spaceId = first.spaces[0].id;
    const made = await append(db, {
      tenantId: 1, type: 'task.create', args: { space_id: spaceId, title: 'Made with no signal' },
    });

    await applyPull(db, 1, page(recorded.syncFirst));

    // `links` is replaced whole every pull, so without the replay the task row
    // survives with no link at all — visible on no board, and not obviously
    // missing either.
    expect((await board(db, 1, spaceId)).some((card) => card.id === made.mintedLocalId)).toBe(true);
  });
});

describe('writing in volume', () => {
  it('inserts thousands of rows without one statement each', async () => {
    const db = await freshDb();
    const spaceId = 1;

    const tasks = Array.from({ length: 2000 }, (_, index) => ({
      ...first.tasks[0], id: index + 1000, space_id: spaceId, title: `Task ${index}`,
    }));
    const links = tasks.map((row) => ({
      task_id: row.id, space_id: spaceId, section_id: null, rank: 'i', is_home: true,
    }));

    const applied = await applyPull(db, 1, { ...page(recorded.syncFirst), tasks, links });

    // SQLite's bound-parameter ceiling is 999, so this must be chunked rather
    // than one enormous statement — and it must not be one statement per row,
    // which on expo-sqlite is one bridge call each.
    expect(applied.tasks).toBe(2000);
    expect(await db.all('select id from tasks where tenant_id = 1')).toHaveLength(2000);
    expect(await db.all('select task_id from links where tenant_id = 1')).toHaveLength(2000);
  });
});

describe('the directory', () => {
  /**
   * ⚠️ THE WHOLE SET, AND ROWS NOT IN IT GO. A colleague who loses access to
   * the last board they shared with this reader has no tombstone anywhere —
   * they simply stop being in the answer. Upserting alone would leave them in
   * the assignee filter for ever, offering a choice the server now refuses.
   */
  it('replaces a workspace’s people rather than merging into them', async () => {
    const db = await freshDb();

    await rememberPeople(db, 1, [
      { id: 10, name: 'Ada', initials: 'A' },
      { id: 11, name: 'Grace', initials: 'G' },
    ]);
    await rememberPeople(db, 1, [{ id: 10, name: 'Ada Lovelace', initials: 'AL' }]);

    expect(await storedPeople(db, 1)).toEqual([{ id: 10, name: 'Ada Lovelace', initials: 'AL', avatar: null }]);
  });

  it('keeps one workspace’s directory out of another’s', async () => {
    const db = await freshDb();

    await rememberPeople(db, 1, [{ id: 10, name: 'Ada', initials: 'A' }]);
    await rememberPeople(db, 2, [{ id: 11, name: 'Grace', initials: 'G' }]);

    expect((await storedPeople(db, 1)).map((one) => one.id)).toEqual([10]);
    expect((await storedPeople(db, 2)).map((one) => one.id)).toEqual([11]);
  });

  /**
   * Owner bug: the assignee picker offered every member of the workspace. Asked
   * for one board, the directory names only who can see it — the web's
   * `assignableAdmins()` — and a row from an older server (no `spaces`) stays.
   */
  it('narrows to one board’s viewers when asked for a board', async () => {
    const db = await freshDb();

    await rememberPeople(db, 1, [
      { id: 10, name: 'Ada', initials: 'A', spaces: [5, 6] },
      { id: 11, name: 'Grace', initials: 'G', spaces: [6] },
      { id: 12, name: 'Old', initials: 'O' },
    ]);

    expect((await storedPeople(db, 1, 5)).map((one) => one.id)).toEqual([10, 12]);
    expect((await storedPeople(db, 1, 6)).map((one) => one.id)).toEqual([10, 11, 12]);
    expect((await storedPeople(db, 1)).map((one) => one.id)).toEqual([10, 11, 12]);
    // A board nobody lists yet (made offline, or since the last pull) keeps the roster.
    expect((await storedPeople(db, 1, -3)).map((one) => one.id)).toEqual([10, 11, 12]);
    expect((await storedPeople(db, 1, 7)).map((one) => one.id)).toEqual([10, 11, 12]);
  });

  /**
   * ⚠️ ONE PERSON IS ONE ROW ACROSS EVERY MEMBERSHIP. A list carrying them
   * twice would draw two chips for one colleague on My tasks and on Search,
   * both of which span workspaces.
   */
  it('names somebody in two workspaces once when read across them', async () => {
    const db = await freshDb();

    await rememberPeople(db, 1, [{ id: 10, name: 'Ada', initials: 'A' }]);
    await rememberPeople(db, 2, [{ id: 10, name: 'Ada', initials: 'A' }]);

    expect(await storedPeople(db)).toEqual([{ id: 10, name: 'Ada', initials: 'A', avatar: null }]);
  });

  /**
   * Owner ask: real photos. `avatar` is a URL like `name`/`initials` — written
   * on every reconciliation and read back the same way, never fetched here
   * (that is `cachePersonPhoto`'s job, on the device, with the credential).
   */
  it('keeps a person’s avatar URL, and drops it the same way a name change would', async () => {
    const db = await freshDb();

    await rememberPeople(db, 1, [{ id: 10, name: 'Ada', initials: 'A', avatar: 'https://piju.test/api/v1/people/10/photo' }]);
    expect((await storedPeople(db, 1))[0].avatar).toBe('https://piju.test/api/v1/people/10/photo');

    // A colleague who removes their photo answers the next sync with `avatar: null`.
    await rememberPeople(db, 1, [{ id: 10, name: 'Ada', initials: 'A', avatar: null }]);
    expect((await storedPeople(db, 1))[0].avatar).toBeNull();
  });

  it('holds exactly one answer to who the reader is', async () => {
    const db = await freshDb();

    await rememberMe(db, { id: 10, name: 'Ada', initials: 'A' });
    await rememberMe(db, { id: 10, name: 'Ada Lovelace', initials: 'AL' });

    expect(await storedMe(db)).toEqual({ id: 10, name: 'Ada Lovelace', initials: 'AL' });
    expect(await db.all('select who from identity')).toHaveLength(1);
  });

  /**
   * ⚠️ AN OLDER SERVER ANSWERS WITHOUT `me`, and forgetting the id already held
   * would take "assigned to me" away from a reader who has it, to no purpose.
   */
  it('does not forget the reader because one sync could not name them', async () => {
    const db = await freshDb();

    await rememberMe(db, { id: 10, name: 'Ada', initials: 'A' });
    await rememberMe(db, null);

    expect(await storedMe(db)).toEqual({ id: 10, name: 'Ada', initials: 'A' });
  });

  it('goes with the workspace when the account leaves it', async () => {
    const db = await freshDb();

    await rememberPeople(db, 1, [{ id: 10, name: 'Ada', initials: 'A' }]);
    await forgetWorkspace(db, 1);

    expect(await storedPeople(db, 1)).toEqual([]);
  });
});

describe('unpairing', () => {
  /**
   * ⚠️ THE QUEUE IS THE HALF THAT MATTERS. It is not merely stale, it is
   * ADDRESSED — a create held offline names a `space_id` in the previous
   * account's workspace and carries a `client_token` — so the next pairing's
   * first drain would have posted one person's unsent work into another
   * person's account, from a phone that had been handed over or sold.
   */
  it('leaves nothing for the next person who pairs on this phone', async () => {
    const db = await freshDb();

    await applyPull(db, 1, page(recorded.syncFirst));
    await rememberPeople(db, 1, [{ id: 10, name: 'Ada', initials: 'A' }]);
    await rememberMe(db, { id: 10, name: 'Ada', initials: 'A' });
    await append(db, { tenantId: 1, type: 'task.create', args: { space_id: 1, title: 'Mine' } });
    await rememberAppearance(db, { theme: 'dark', accent: 'amber' });
    await holdUnsentLook(db, { theme: 'dark', accent: 'amber' });
    await rememberSearch(db, 'gala');
    await rememberHomeFold(db, 'files', false);
    // A day plan is exactly the kind of row this docblock is about — where
    // somebody was, hour by hour, on days that have not happened yet.
    await applyPull(db, 1, walk({
      blocks: [{
        id: 7, task_id: null, title: 'Therapy', block_date: '2026-09-22',
        start_time: '09:00', duration_minutes: 60, completed_at: null,
      }],
      // ⚠️ AND A NOTE, WHICH THIS FIXTURE OWED THE LIST BELOW. `notes` has been
      // in `forgetEverything`'s own table list since Phase 6, but no row ever
      // reached it here — so naming the table below would have asserted
      // `[] === []` and passed however the implementation changed. It is a
      // person's prose about their own work, and it is now WRITABLE on this
      // device, which is what makes leaving it behind on a handed-over laptop
      // the same kind of failure as leaving the queue behind.
      notes: [{
        id: 700, space_id: 1, folder_id: null, title: 'Running order',
        body: 'Doors at seven.', rank: 'a', pinned_at: null, updated_at: null,
      }],
      noteFolders: [{ id: 800, space_id: 1, name: 'Minutes', rank: 'a' }],
      // ⚠️ AND THE HOME ARRANGEMENT, WHICH THIS FIXTURE OWED THE LIST BELOW
      // TOO. `home_cards` has been in `forgetEverything`'s own table list since
      // it was added, but no row ever reached it here — so naming the table
      // would have asserted `[] === []` and passed however the implementation
      // changed. A move made in Customise mode is exactly the kind of choice a
      // handed-over phone must not keep repeating to the next person's account.
      homeCards: { stacks: [['today_plan', '-badges']], stock: [['today_plan', 'badges']] },
    }));

    // The fixture has to be worth clearing, or this test asserts nothing.
    expect((await db.all('select id from tasks')).length).toBeGreaterThan(0);
    expect((await db.all('select seq from queue')).length).toBeGreaterThan(0);
    expect((await db.all('select id from time_blocks')).length).toBeGreaterThan(0);
    expect((await db.all('select id from notes')).length).toBeGreaterThan(0);
    expect((await db.all('select id from note_folders')).length).toBeGreaterThan(0);
    expect((await db.all('select tenant_id from home_cards')).length).toBeGreaterThan(0);
    await db.run("insert into calendar_feed (month, body, fetched_at) values ('2026-10', '{}', '2026-10-01T00:00:00Z')");

    await forgetEverything(db);

    for (const table of [
      'spaces', 'sections', 'tasks', 'links', 'labels', 'label_links', 'pins', 'people',
      'cursors', 'workspaces', 'identity', 'appearance', 'appearance_unsent', 'searches', 'queue', 'dead',
      'home_folds', 'time_blocks', 'notes', 'note_folders', 'home_cards', 'calendar_feed',
    ]) {
      expect(await db.all(`select * from ${table}`), table).toEqual([]);
    }
  });

  /** The next table added to the schema is erased, or named here with its reason — never left out by omission. */
  it('empties every table the schema has, but for the named few', async () => {
    const db = await freshDb();
    const kept: string[] = [];
    const tables = (await db.all<{ name: string }>("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'")).map((row) => row.name);

    expect(tables.filter((name) => !(ERASED_TABLES as readonly string[]).includes(name) && !kept.includes(name))).toEqual([]);
  });

  it('forgets the marks, so the phone\'s bar and Inbox seen-at never greet the next account', async () => {
    const db = await freshDb();

    await writeMark(db, 'tab_bar', '{"slots":["home","boards"],"max":3}');
    await writeMark(db, 'inbox_seen', '2026-09-23T10:00:00Z');
    await forgetEverything(db);

    expect(await readMark(db, 'tab_bar')).toBeNull();
    expect(await readMark(db, 'inbox_seen')).toBeNull();
  });

  /**
   * ⚠️ THE SCHEMA STAYS. Re-creating the tables would put the one operation
   * that can leave an unopenable database in the path of an ordinary sign-out —
   * and the next pairing needs somewhere to write.
   */
  it('keeps the schema, so the next pairing has somewhere to land', async () => {
    const db = await freshDb();

    await forgetEverything(db);
    await applyPull(db, 1, page(recorded.syncFirst));

    expect((await db.all('select id from tasks')).length).toBeGreaterThan(0);
  });
});

/**
 * ⚠️ LOCAL, AND STAYING LOCAL. What somebody typed into a search box is a fact
 * about this device's use of the product rather than about their work; nothing
 * syncs it, and unpairing takes it with everything else.
 */
describe('what this phone has searched for', () => {
  it('remembers a query, newest first, and never twice', async () => {
    const db = await freshDb();

    await rememberSearch(db, 'gala', 1);
    await rememberSearch(db, 'venue', 2);
    await rememberSearch(db, 'gala', 3);

    expect(await recentSearches(db)).toEqual(['gala', 'venue']);
  });

  it('ignores an empty query rather than storing a blank row', async () => {
    const db = await freshDb();

    await rememberSearch(db, '   ');

    expect(await recentSearches(db)).toEqual([]);
  });

  /**
   * ⚠️ PRUNED ON WRITE, so the table cannot grow without bound on a device
   * nobody ever opens the list on.
   */
  it('keeps only the last few', async () => {
    const db = await freshDb();

    for (let at = 0; at < SEARCHES_KEPT + 4; at += 1) {
      await rememberSearch(db, `q${at}`, at + 1);
    }

    const kept = await recentSearches(db);

    expect(kept).toHaveLength(SEARCHES_KEPT);
    expect(kept[0]).toBe(`q${SEARCHES_KEPT + 3}`);
  });

  it('forgets them all when asked', async () => {
    const db = await freshDb();

    await rememberSearch(db, 'gala', 1);
    await forgetSearches(db);

    expect(await recentSearches(db)).toEqual([]);
  });

  it('forgets one query and leaves the rest of the history', async () => {
    const db = await freshDb();

    await rememberSearch(db, 'gala', 1);
    await rememberSearch(db, 'venue', 2);
    await forgetSearch(db, 'gala');

    expect(await recentSearches(db)).toEqual(['venue']);
  });
});

/**
 * ⚠️ A LOOK CHOSEN WITH NO SIGNAL IS OWED, NOT LOST. Without this row the sync
 * that followed a tap in a tunnel asked the server first, was told the desk's
 * old look, and wrote it over the reader's.
 */
describe('a look the server has not heard yet', () => {
  // ⚠️ NEITHER CALL NAMED CONTRAST — an accent chosen offline, twice, is
  // exactly `apps/mobile`'s own accent-only tap: `highContrast` stays
  // `undefined`, never `false`, because nothing here ever said.
  it('is held whole, one row, newest wins — and sends no high_contrast for an accent-only hold', async () => {
    const db = await freshDb();

    expect(await unsentLook(db)).toBeNull();

    await holdUnsentLook(db, { theme: 'dark', accent: 'indigo' });
    await holdUnsentLook(db, { theme: 'dark', accent: 'amber' });

    expect(await unsentLook(db)).toEqual({
      theme: 'dark', accent: 'amber',
      highContrast: undefined, density: undefined, muteColours: undefined, reduceMotion: undefined, textSize: undefined,
      pureBlack: undefined,
    });
    expect(await db.all('select who from appearance_unsent')).toHaveLength(1);
  });

  it('is cleared once it has landed, and the stored look is untouched by that', async () => {
    const db = await freshDb();

    await rememberAppearance(db, { theme: 'dark', accent: 'amber' });
    await holdUnsentLook(db, { theme: 'dark', accent: 'amber' });
    await clearUnsentLook(db);

    expect(await unsentLook(db)).toBeNull();
    expect(await storedAppearance(db)).toEqual({
      theme: 'dark', accent: 'amber',
      highContrast: false, density: 'comfortable', muteColours: false, reduceMotion: false, textSize: 'default',
      pureBlack: false, postitColour: 'yellow',
    });
  });

  // ⚠️ THE WHOLE LOOK SURVIVES A RESTART, EVERY OPTIONAL FIELD INCLUDED — a
  // row stored before one existed reads back its own default, never null or a
  // thrown row.
  it('remembers every optional field offline, across what looks like a restart', async () => {
    const db = await freshDb();

    await rememberAppearance(db, {
      theme: 'dark', accent: 'amber', highContrast: true,
      density: 'compact', muteColours: true, reduceMotion: true, textSize: 'large', pureBlack: true, postitColour: 'pink',
    });

    expect(await storedAppearance(db)).toEqual({
      theme: 'dark', accent: 'amber',
      highContrast: true, density: 'compact', muteColours: true, reduceMotion: true, textSize: 'large', pureBlack: true,
      postitColour: 'pink',
    });
  });

  /**
   * ⚠️ A CALLER THAT DOES NOT KNOW THE FIELD MUST NOT ERASE IT.
   * `apps/desktop/src/look.ts`'s `saveLook` calls `rememberAppearance` with
   * theme and accent alone — no opinion on contrast at all — and a write
   * that defaulted the missing field to off would silently turn a stored
   * `true` false the next time the desktop app (or anything shaped like it)
   * saved a look.
   */
  it('a desktop-style write, theme and accent only, leaves the other fields alone', async () => {
    const db = await freshDb();

    await rememberAppearance(db, {
      theme: 'dark', accent: 'amber', highContrast: true, density: 'compact', muteColours: true, reduceMotion: true, textSize: 'large',
      pureBlack: true, postitColour: 'blue',
    });
    await rememberAppearance(db, { theme: 'light', accent: 'forest' });

    expect(await storedAppearance(db)).toEqual({
      theme: 'light', accent: 'forest',
      highContrast: true, density: 'compact', muteColours: true, reduceMotion: true, textSize: 'large', pureBlack: true,
      postitColour: 'blue',
    });
  });

  /**
   * ⚠️ SAME RULE, THE UNSENT ROW. A contrast tap held offline, followed by an
   * accent tap that knows nothing about contrast, must still carry the
   * EARLIER contrast answer forward — `setLook`'s "the whole look goes" rule
   * for theme/accent applies to contrast too, not a silent `false`.
   */
  it('an accent-only hold keeps every earlier, still-unsent answer', async () => {
    const db = await freshDb();

    await holdUnsentLook(db, {
      theme: 'dark', accent: 'amber', highContrast: true, density: 'compact', muteColours: true, reduceMotion: true, textSize: 'large',
      pureBlack: true, postitColour: 'lilac',
    });
    await holdUnsentLook(db, { theme: 'dark', accent: 'forest' });

    expect(await unsentLook(db)).toEqual({
      theme: 'dark', accent: 'forest',
      highContrast: true, density: 'compact', muteColours: true, reduceMotion: true, textSize: 'large', pureBlack: true,
      postitColour: 'lilac',
    });
  });

  /**
   * ⚠️ A ROW FROM BEFORE V32 HAS NO ANSWER, NOT A FALSE ONE. `appearance_unsent`
   * gained `high_contrast` with no default (nullable) for exactly this: a look
   * held offline by a build that predates contrast migrates forward with the
   * column NULL, and the next sync must not tell the server "off" on its
   * behalf.
   */
  it('a look held before V32 migrates forward with no answer on contrast', async () => {
    const db = await freshDb();

    // The V10 shape, written directly: no `high_contrast` column existed yet.
    await db.run('alter table appearance_unsent drop column high_contrast');
    await db.run('insert into appearance_unsent (who, theme, accent) values (1,?,?)', ['dark', 'amber']);
    // V32 landing on a file that already held a row: the column arrives NULL.
    await db.run('alter table appearance_unsent add column high_contrast integer');

    expect(await unsentLook(db)).toEqual({
      theme: 'dark', accent: 'amber',
      highContrast: undefined, density: undefined, muteColours: undefined, reduceMotion: undefined, textSize: undefined,
      pureBlack: undefined,
    });
  });
});

/**
 * ⚠️ THE PHONE'S ANSWER TO THE WEB'S `localStorage`. A card the reader folded
 * shut must still be shut after the app is killed and relaunched, and the only
 * offline preference store this client has is its own database.
 */
describe('a folded Home card', () => {
  it('remembers what was folded, and says nothing about a card nobody touched', async () => {
    const db = await freshDb();

    await rememberHomeFold(db, 'files', false);

    expect(await storedHomeFolds(db)).toEqual({ files: false });
  });

  it('survives closing and reopening the real database file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'piju-home-folds-'));

    try {
      const path = join(dir, 'folds.sqlite');
      const first = await freshDb(path);

      await rememberHomeFold(first, 'files', false);
      await rememberHomeFold(first, 'mentions', true);
      await first.close();

      const second = await freshDb(path);

      expect(await storedHomeFolds(second)).toEqual({ files: false, mentions: true });
      await second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps one row per card — opening a card again overwrites its answer', async () => {
    const db = await freshDb();

    await rememberHomeFold(db, 'files', false);
    await rememberHomeFold(db, 'files', true);

    expect(await storedHomeFolds(db)).toEqual({ files: true });
    expect(await db.all('select name from home_folds')).toHaveLength(1);
  });
});

/**
 * ⚠️ A SCREEN WRITES WHILE A SYNC IS OPEN, WHICH IS THE ORDINARY CASE ON A
 * PHONE. `db.run` hands its statement straight to the driver, so one issued
 * while `applyPull`'s `BEGIN IMMEDIATE` was open joined that transaction and
 * was rolled back with it — a fold, a search or a theme lost because a pull
 * failed at the same moment. Every stand-alone writer goes through
 * `db.alone()` now, which takes its turn on the same queue `tx` does.
 *
 * These drive the real `Db` rather than a double: the defect is in the seam
 * between the queue and the driver, which a stub does not have.
 */
describe('a write made while somebody else is mid-transaction', () => {
  /** Opens a transaction, hands back a way to fail it, and does nothing until told. */
  function heldTransaction(db: Awaited<ReturnType<typeof freshDb>>) {
    let open = () => {};
    let fail = () => {};
    const started = new Promise<void>((resolve) => { open = resolve; });
    const finished = db.tx(async () => {
      open();
      await new Promise<void>((_, reject) => { fail = () => reject(new Error('the pull failed')); });
    });

    return { started, fail: () => fail(), finished };
  }

  for (const [what, write, read] of [
    ['a folded card', (db: any) => rememberHomeFold(db, 'files', false), (db: any) => db.all('select * from home_folds')],
    ['a remembered search', (db: any) => rememberSearch(db, 'gala'), (db: any) => db.all('select * from searches')],
    ['a chosen look', (db: any) => rememberAppearance(db, { theme: 'dark', accent: 'amber' }), (db: any) => db.all('select * from appearance')],
  ] as const) {
    it(`survives the rolled-back transaction it overlapped — ${what}`, async () => {
      const db = await freshDb();
      const held = heldTransaction(db);

      await held.started;

      const written = write(db);

      held.fail();
      await expect(held.finished).rejects.toThrow('the pull failed');
      await written;

      expect(await read(db)).toHaveLength(1);
    });
  }
});

/**
 * ⚠️ WHAT A SCREEN IS ALLOWED TO CALL "NONE". Home draws an empty list only
 * where this is true; every other answer leaves the section off the page.
 */
describe('whether this device has read the workspaces it belongs to', () => {
  const memberships = [
    { id: 1, name: 'Gala', is_default: true },
    { id: 2, name: 'Studio', is_default: false },
  ];

  it('keeps each workspace\'s picture URL, and forgets it when the server does', async () => {
    const db = await freshDb();
    const url = 'https://piju.test/api/v1/workspaces/1/image?v=abc';

    await rememberWorkspaces(db, [{ ...memberships[0], image: url }, memberships[1]]);
    expect((await storedWorkspaces(db)).map(one => one.image)).toEqual([url, null]);

    await rememberWorkspaces(db, memberships);
    expect((await storedWorkspaces(db)).map(one => one.image)).toEqual([null, null]);
  });

  it('is false on a device that has reconciled nothing at all', async () => {
    expect(await pulledEveryWorkspace(await freshDb())).toBe(false);
  });

  it('is false while a membership is known and its feed has not landed', async () => {
    const db = await freshDb();

    await rememberWorkspaces(db, memberships);

    expect(await pulledEveryWorkspace(db)).toBe(false);
  });

  /** The failure `sync()` leaves behind when the SECOND workspace's pull throws. */
  it('is false when one workspace of two was pulled and the other was not', async () => {
    const db = await freshDb();

    await rememberWorkspaces(db, memberships);
    await applyPull(db, 1, blank());

    expect(await pulledEveryWorkspace(db)).toBe(false);
  });

  it('is true once every membership has a committed pull behind it', async () => {
    const db = await freshDb();

    await rememberWorkspaces(db, memberships);
    await applyPull(db, 1, blank());
    await applyPull(db, 2, blank());

    expect(await pulledEveryWorkspace(db)).toBe(true);
  });

  /** ⚠️ ON DISK, NOT IN A PROCESS — the phone that opens offline after months of syncing. */
  it('is still true in a new process reading the same database file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'piju-pulled-'));

    try {
      const path = join(dir, 'pulled.sqlite');
      const first = await freshDb(path);

      await rememberWorkspaces(first, [memberships[0]]);
      await applyPull(first, 1, blank());
      await first.close();

      const second = await freshDb(path);

      expect(await pulledEveryWorkspace(second)).toBe(true);
      await second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
