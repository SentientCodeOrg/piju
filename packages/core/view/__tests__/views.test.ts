import { describe, expect, it } from 'vitest';

import { GALA, ME, MARTA, STUDIO, TODAY, world } from './world';
import { boards, board, captureTarget } from '../boards';
import { drawer, drawerRows, onlyMine, shapeDrawer } from '../drawer';
import { attachedTo, boardNotes } from '../notes';
import { groupOf } from '../mine';
import { cardsWhere } from '../cards';
import type { Db } from '../../store/db';
import { home } from '../home';
import { MAX_RESULTS, UNASSIGNED, facets, search } from '../search';
import { groupLost, syncScreen } from '../sync';
import { append, entries } from '../../store/queue';
import { applyPull, rememberMe, rememberPeople } from '../../store/store';
import { completeTask, createNote, createTask, editComment, editTask, followTask, moveTask, pinSpace } from '../../actions/write';
import { replayQueue } from '../../store/apply';

describe('groupOf', () => {
  it('rolls a week forward rather than emptying on a Sunday night', async () => {
    const card = (dueDate: string | null) => ({ dueDate } as never);

    expect(groupOf(card(null), TODAY)).toBe('someday');
    expect(groupOf(card('2026-09-04'), TODAY)).toBe('overdue');
    expect(groupOf(card(TODAY), TODAY)).toBe('today');
    expect(groupOf(card('2026-09-06'), TODAY)).toBe('tomorrow');
    expect(groupOf(card('2026-09-11'), TODAY)).toBe('week');
    expect(groupOf(card('2026-09-12'), TODAY)).toBe('later');
  });
});

describe('Home', () => {
  it('names the backlog and says where the last one would land before it acts', async () => {
    const db = await world();
    const view = await home(db, TODAY);

    expect(view.late.count).toBe(3);
    expect(view.late.oldest).toBe('2026-08-20');
    expect(view.late.oldestLabel).toBe('Thu 20 Aug');

    const today = view.late.options.find((option) => option.key === 'today');

    // 20 Aug, 3 Sep, 4 Sep started at today: the fifteen-day span is preserved.
    expect(today?.lastLands).toBe('2026-09-20');
    expect(today?.lastLandsLabel).toBe('Sun 20 Sep');
  });

  it('cuts today’s plan from My tasks, so other people’s work stays out', async () => {
    const db = await world();

    // The world's three tasks due today sit on a shared board with nobody
    // named as the reader, so none of them is the reader's.
    expect((await home(db, TODAY, { mineOnly: true })).today.map((card) => card.title)).toEqual([]);
    // Without the phone's cut, Today is every card due today (the desktop's reading).
    expect((await home(db, TODAY)).today.map((card) => card.title)).toHaveLength(3);
  });

  it('keeps the reader’s own board and their assigned work in Today, in time order', async () => {
    const db = await world();
    const row = { parent_task_id: null, description: null, client_token: null, type: 'task', start_date: null,
      duration_minutes: null, reminder_offset_minutes: null, priority: 'medium', completed_at: null,
      updated_at: '2026-09-01T09:00:00+00:00', due_date: TODAY } as const;

    await applyPull(db, GALA, {
      cursor: 'c9', reset: false, personalSpaceId: 30,
      spaces: [{ id: 30, name: 'My tasks', color: null, icon: null, icon_emoji: null, icon_url: null,
        visibility: 'private', archived_at: null, updated_at: null }],
      sections: [], labels: [], tombstones: { space: [], section: [], task: [] },
      tasks: [
        { ...row, id: 40, space_id: 30, title: 'Own, afternoon', assigned_to: null, due_time: '14:00' },
        { ...row, id: 41, space_id: 10, title: 'Given to me, early', assigned_to: ME, due_time: '08:00' },
      ],
      links: [
        { task_id: 40, space_id: 30, section_id: null, rank: 'a', is_home: true, is_listed: true },
        { task_id: 41, space_id: 10, section_id: 100, rank: 'z', is_home: true, is_listed: true },
      ],
    });

    // Task 3, due today at 09:00 on the shared board with nobody named, stays out.
    expect((await home(db, TODAY, { mineOnly: true })).today.map((card) => card.title))
      .toEqual(['Given to me, early', 'Own, afternoon']);
  });

  it('draws the approvals, which are the only card type the feed can answer', async () => {
    const db = await world();

    expect((await home(db, TODAY)).waiting.map((card) => card.title)).toEqual(['Sign off the seating plan']);
  });
});

describe('a board', () => {
  it('lists boards under their workspace and leaves the archived one out', async () => {
    const db = await world();
    const list = await boards(db);

    expect(list.workspaces.map((one) => one.name)).toEqual(['Gala', 'Studio']);
    expect(list.workspaces[0].boards.map((one) => one.name)).toEqual(['Gala', 'Programme']);
    expect(list.workspaces[0].boards[0].open).toBe(7);
  });

  it('is one section at a time, with the switcher in rank order', async () => {
    const db = await world();
    const view = await board(db, GALA, 10, TODAY);

    expect(view.sections.map((one) => one.name)).toEqual(['No section', 'To do', 'Doing', 'Done']);
    expect(view.sections.find((one) => one.name === 'Done')?.isDone).toBe(true);
    expect(view.sectionId).toBeNull();
    expect(view.cards.map((card) => card.title)).toEqual(['Draft the running order']);
  });

  /**
   * Adversarial review finding 1: `board()`'s own trailing `clock` option,
   * threaded through `toCard` — a board's rows must not be stuck at 24h.
   */
  it('draws a card’s own `when` at 12h when the reader’s clock option says so', async () => {
    const db = await world();
    const found = (await board(db, GALA, 10, TODAY)).cards.find((card) => card.title === 'Draft the running order');

    expect(found).toBeDefined();
    await db.run('update tasks set due_time = ? where tenant_id = ? and id = ?', ['14:00', GALA, found!.id]);

    const at24h = (await board(db, GALA, 10, TODAY)).cards.find((card) => card.id === found?.id);
    const at12h = (await board(db, GALA, 10, TODAY, undefined, '12h')).cards.find((card) => card.id === found?.id);

    expect(at24h?.when).toContain('14:00');
    expect(at12h?.when).toContain('2:00 PM');
  });

  it('draws the chosen section in the rank’s own byte order', async () => {
    const db = await world();
    const view = await board(db, GALA, 10, TODAY, 100);

    expect(view.cards.map((card) => card.rank)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('says which other boards a card is on, and how its subtasks are going', async () => {
    const db = await world();
    const view = await board(db, GALA, 10, TODAY, 100);
    const card = view.cards.find((one) => one.id === 3);

    expect(card?.alsoOn).toEqual(['Programme']);
    expect(card?.subtasks).toEqual({ done: 1, total: 2 });
  });

  it('offers no unsectioned pill on a board that has nothing in one', async () => {
    const db = await world();
    const view = await board(db, STUDIO, 20, TODAY);

    expect(view.sections.map((one) => one.name)).toEqual(['Backlog']);
    expect(view.sectionId).toBe(200);
  });

  it('falls back to the first live section when the selected section disappeared', async () => {
    const db = await world();
    const view = await board(db, STUDIO, 20, TODAY, 999);

    expect(view.sections.map((one) => one.id)).toEqual([200]);
    expect(view.sectionId).toBe(200);
    expect(view.cards.length).toBeGreaterThan(0);
  });
});

describe('the drawer', () => {
  it('puts the content first and the facts in chips', async () => {
    const db = await world();
    const sheet = await drawer(db, GALA, 3, TODAY);

    expect(sheet?.card.title).toBe('Book the hall for the rehearsal');
    expect(sheet?.description).toBe('Ask for the side room too.');
    expect(sheet?.when).toBe('Today 09:00 · 1 h 30 m');
    expect(sheet?.schedule).toBe('09:00 · 1 h 30 m'); // R3: the legacy offset no longer reaches the store
    expect(sheet?.homeSpaceName).toBe('Gala');
    expect(sheet?.homeSectionName).toBe('To do');
    expect(sheet?.alsoOn).toEqual(['Programme']);
    expect(sheet?.subtasks.map((one) => one.title)).toEqual([
      'Confirm the piano is tuned',
      'Ring the caretaker about keys',
    ]);
  });

  it('orders subtasks by their own home link rank, never done-first — H3, the fix round', async () => {
    const db = await world();

    // Task 3's two subtasks (8, undone; 9, done) carry no home link in the
    // base fixture, so both fall back to `t.id` — the same order the OLD
    // done-first rule happened to produce too, which proved nothing either
    // way. A real rank, reversed against id AND against completion, is what
    // actually distinguishes the two rules.
    await db.run(
      'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?,?,?,?,?,?,?)',
      [GALA, 9, 10, 100, 'a', 1, 0]
    );
    await db.run(
      'insert into links (tenant_id, task_id, space_id, section_id, rank, is_home, is_listed) values (?,?,?,?,?,?,?)',
      [GALA, 8, 10, 100, 'b', 1, 0]
    );

    const sheet = await drawer(db, GALA, 3, TODAY);

    expect(sheet?.subtasks.map((one) => one.title)).toEqual([
      'Ring the caretaker about keys',
      'Confirm the piano is tuned',
    ]);
  });

  it('names a subtask\'s parent when this device holds it, offline parents included', async () => {
    const db = await world();

    expect((await drawer(db, GALA, 8, TODAY))?.parent).toMatchObject({ id: 3, title: 'Book the hall for the rehearsal' });
    expect((await drawer(db, GALA, 3, TODAY))?.parent).toBeNull();

    const offline = { due_date: null, due_time: null, duration_minutes: null, priority: null };
    const mum = (await createTask(db, GALA, { spaceId: 10, title: 'Plan the raffle', ...offline }, 1_757_000_001_000)).mintedLocalId!;
    const kid = (await createTask(db, GALA, { spaceId: 10, title: 'Buy tickets', parentTaskId: mum, ...offline }, 1_757_000_002_000)).mintedLocalId!;
    expect(mum).toBeLessThan(0);
    const parent = (await drawer(db, GALA, kid, TODAY))?.parent;
    expect(parent).toMatchObject({ id: mum, title: 'Plan the raffle' });
    // The create's handle, so the drawer can follow it once the server renames it.
    expect(parent?.clientToken).toBe((await db.get<{ client_token: string }>('select client_token from tasks where tenant_id = ? and id = ?', [GALA, mum]))?.client_token);
    expect(parent?.clientToken).toBeTruthy();

    // A parent this device never pulled is no link at all.
    await db.run('delete from tasks where tenant_id = ? and id = ?', [GALA, mum]);
    expect((await drawer(db, GALA, kid, TODAY))?.parent).toBeNull();
  });

  it('offers what is not set rather than drawing an empty row for it', async () => {
    const db = await world();

    // R3: the legacy column is empty, so the legacy 'remind' offer shows.
    expect((await drawer(db, GALA, 3, TODAY))?.offered).toEqual(['remind', 'assign']);
    expect((await drawer(db, GALA, 7, TODAY))?.offered).toEqual(['when', 'priority', 'remind', 'assign']);
  });

  it('says since when it has been held, with no banner', async () => {
    const db = await world();

    expect((await drawer(db, GALA, 3, TODAY))?.heldSince).toBeNull();

    await completeTask(db, GALA, 3, 1_757_000_000_000);

    expect((await drawer(db, GALA, 3, TODAY))?.heldSince).toBe(1_757_000_000_000);
  });

  it('answers null for a task this device does not hold', async () => {
    const db = await world();

    expect(await drawer(db, GALA, 999, TODAY)).toBeNull();
  });

  it('wears the same labels a card would, and answers no dependencies when it has none', async () => {
    const db = await world();
    const sheet = await drawer(db, GALA, 3, TODAY);

    expect(sheet?.card.labels.map((one) => one.name)).toEqual(['Blocked']);
    expect(sheet?.waitingFor).toEqual([]);
    expect(sheet?.waitingOnThis).toEqual([]);
  });

  it('lists both directions of a dependency link, done from completed_at, and skips a task this device does not hold', async () => {
    const db = await world();

    // Task 3 waits for task 1 (open), plus a blocker this device never pulled.
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,?)', [GALA, 1, 3, 1]);
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,?)', [GALA, 999, 3, 1]);
    // Task 8, one of task 3's own subtasks, waits for task 3 — still open.
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,?)', [GALA, 3, 8, 0]);

    const sheet = await drawer(db, GALA, 3, TODAY);

    expect(sheet?.waitingFor).toEqual([{ id: 1, title: 'Send the caterer the final headcount', done: false }]);
    expect(sheet?.waitingOnThis).toEqual([{ id: 8, title: 'Confirm the piano is tuned', done: false }]);
    // ⚠️ BOTH OPEN BLOCKERS COUNT, INCLUDING THE ONE THIS DEVICE CANNOT NAME —
    // `blockedCount` is the raw `dependencies` count, never the inner-joined
    // list `waitingFor` skips a missing task out of.
    expect(sheet?.card.blockedCount).toBe(2);
  });
});

/**
 * ⚠️ THE LAST OF §16's FOUR DEFERRED SPLITS. `drawer()` is now `drawerRows()`
 * (the six reads) plus `shapeDrawer()` (everything else) — see `boards.ts`'s
 * `shapeBoards`, split the same way. This is not a second set of assertions
 * about what the sheet says; `drawer()`'s own describe block above already
 * covers that. It is proof the boundary holds: the same rows, shaped with no
 * `Db` in reach, answer exactly what `drawer()` does.
 */
describe('onlyMine', () => {
  const ME = 501;

  it('is true on a single personal board, no other follower, no other assignee', () => {
    expect(onlyMine([{ isPersonal: true }], [], ME, null)).toBe(true);
    expect(onlyMine([{ isPersonal: true }], [ME], ME, ME)).toBe(true);
  });

  it('is false once any link is a shared board', () => {
    expect(onlyMine([{ isPersonal: true }, { isPersonal: false }], [], ME, null)).toBe(false);
  });

  it('is false when a board flag is missing (the server has not said yet), never vacuously true', () => {
    expect(onlyMine([{ isPersonal: true }, {}], [], ME, null)).toBe(false);
    expect(onlyMine([], [], ME, null)).toBe(false);
  });

  it('follows the home link once it moves to a shared board', () => {
    const onPersonalHome = [{ isPersonal: true }];
    const movedToShared = [{ isPersonal: false }];

    expect(onlyMine(onPersonalHome, [], ME, null)).toBe(true);
    expect(onlyMine(movedToShared, [], ME, null)).toBe(false);
  });

  // Fix round: a colleague this device cannot even see a shared link for
  // (a lost board, an unlisted sub-task link) still shows up as a follower
  // or an assignee, and that alone must bring the controls back.
  it('is false once a follower other than the reader is on the task', () => {
    expect(onlyMine([{ isPersonal: true }], [ME, 999], ME, null)).toBe(false);
  });

  it('is false once the assignee is somebody other than the reader', () => {
    expect(onlyMine([{ isPersonal: true }], [], ME, 999)).toBe(false);
  });

  it('is false when the device cannot name its own reader — "cannot say" is never "only mine"', () => {
    expect(onlyMine([{ isPersonal: true }], [], null, null)).toBe(false);
  });
});

describe('shapeDrawer', () => {
  it('shapes the whole sheet from plain data, with no database in reach', async () => {
    const db = await world();
    const rows = await drawerRows(db, GALA, 3);

    expect(rows).not.toBeNull();

    // ⚠️ A CLONE, AND THAT IS THE WHOLE ASSERTION. `structuredClone` copies
    // the rows as plain data and nothing else — no `Db`, no connection, no
    // method that could reach one. If `shapeDrawer` still queried anything it
    // could not survive this call. Comparing it against `drawer()` instead
    // would prove nothing at all: `drawer()` IS
    // `rows ? shapeDrawer(rows, today) : null`, so the two sides would be the
    // same expression and the test could never fail.
    const sheet = shapeDrawer(structuredClone(rows!), TODAY);

    expect(sheet.card.title).toBe('Book the hall for the rehearsal');
    expect(sheet.description).toBe('Ask for the side room too.');
    expect(sheet.when).toBe('Today 09:00 · 1 h 30 m');
    expect(sheet.schedule).toBe('09:00 · 1 h 30 m'); // R3: the legacy offset no longer reaches the store
    expect(sheet.homeSpaceName).toBe('Gala');
    expect(sheet.homeSectionName).toBe('To do');
    expect(sheet.alsoOn).toEqual(['Programme']);
    expect(sheet.subtasks.map((one) => one.title)).toEqual([
      'Confirm the piano is tuned',
      'Ring the caretaker about keys',
    ]);
    expect(sheet.card.labels.map((one) => one.name)).toEqual(['Blocked']);
    expect(sheet.waitingFor).toEqual([]);
    expect(sheet.waitingOnThis).toEqual([]);
  });

  it('reads a conversation downwards, oldest first, from cloned rows', async () => {
    const db = await world();
    const rows = await drawerRows(db, GALA, 3);
    const shaped = shapeDrawer(structuredClone(rows!), TODAY);
    const straight = shapeDrawer(structuredClone(rows!), TODAY);

    const at = shaped.comments.map((one) => one.when === null ? '' : `${one.when.day}T${one.when.time}`);

    expect([...at].sort()).toEqual(at);
    // Shaping twice from the same rows answers the same sheet: nothing in
    // here mutates what it was handed (the thread is sorted on a copy).
    expect(straight).toEqual(shaped);
  });

  it('carries the start date the schedule panel edits, and null when there is none', async () => {
    const db = await world();

    // ⚠️ SET HERE RATHER THAN IN THE FIXTURE. `start_date` has been in the
    // store and on the wire since the first schema and no projection had ever
    // named it, so no fixture task has one — and a read asserted only against
    // a column that is null everywhere is a read that passes when it is
    // deleted.
    await db.run('update tasks set start_date = ? where tenant_id = ? and id = ?', ['2026-09-01', GALA, 3]);

    expect((await drawer(db, GALA, 3, TODAY))?.startDate).toBe('2026-09-01');
    expect((await drawer(db, GALA, 1, TODAY))?.startDate).toBeNull();
  });

  it('leaves the shaping to shapeDrawer — drawerRows answers null on its own for a task not held', async () => {
    const db = await world();

    expect(await drawerRows(db, GALA, 999)).toBeNull();
  });
});

describe('Sync', () => {
  it('says what is waiting, in the words of what it is', async () => {
    const db = await world();

    await completeTask(db, GALA, 1, 1_757_000_000_000);
    await createTask(db, GALA, { spaceId: 10, title: 'Ring the printer', due_date: null, due_time: null, duration_minutes: null, priority: null }, 1_757_000_001_000);

    const view = await syncScreen(db, TODAY);

    expect(view.waiting.map((one) => one.what)).toEqual(['Ticked off', 'Made here']);
    expect(view.waiting[0].title).toBe('Send the caterer the final headcount');
    expect(view.waiting[1].title).toBe('Ring the printer');
  });

  // ⚠️ THE FALLBACK IS THE POINT OF THIS ONE, NOT THE TWO LABELS. `WHAT` is a
  // total `Record<CommandType, string>` now, so a reader could take the
  // `?? 'Changed'` for dead code and delete it — and it is not dead: `readEntry`
  // casts the queue row's `type` column straight out of SQLite, so a row an
  // older build of this app wrote can hold a string today's union never had.
  it('names a note command, and still has a word for a command it does not know', async () => {
    const db = await world();

    await createNote(db, GALA, { spaceId: 10, title: 'Ask about the lectern' }, 1_757_000_000_000);
    // Raw, because `append()` takes a `CommandType` and the whole question here
    // is what happens to a row whose type is NOT one.
    await db.run(
      "insert into queue (tenant_id, type, args, at) values (?, 'task.teleport', '{}', ?)",
      [GALA, 1_757_000_001_000]
    );

    const view = await syncScreen(db, TODAY);

    expect(view.waiting.map((one) => one.what)).toEqual(['Wrote a note', 'Changed']);
  });

  it('reports one row per membership rather than an average of two', async () => {
    const db = await world();
    const view = await syncScreen(db, TODAY);

    expect(view.workspaces.map((one) => one.name)).toEqual(['Gala', 'Studio']);
    expect(view.workspaces.every((one) => one.pulledAt !== null)).toBe(true);
  });

  it('turns a 409 into news with an undo, and never into a merge tool', async () => {
    const db = await world();

    await db.run(
      `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, message, http_status, detail, at)
       values (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        GALA, 41, 'task.schedule', JSON.stringify({ task_id: 2, due_date: '2026-09-04' }), 2,
        'refused', 'conflict', 'A field moved underneath this edit.', 409,
        JSON.stringify({ conflicts: [{ field: 'due_date', yours: '2026-09-04', theirs: '2026-09-08' }] }),
        1_757_000_000_000,
      ]
    );

    const view = await syncScreen(db, TODAY);

    expect(view.news).toHaveLength(1);
    expect(view.news[0].headline).toBe('Somebody changed this while you were offline');
    expect(view.news[0].body).toBe(
      'Chase the venue about the loading bay is now due 8 Sep. Your change to 4 Sep didn’t go through.'
        .replace('didn’t', "didn't")
    );

    const words = `${view.news[0].headline} ${view.news[0].body}`.toLowerCase();

    for (const jargon of ['conflict', 'yours', 'theirs', 'version', 'resolve']) {
      expect(words).not.toContain(jargon);
    }
  });

  it('reports what nobody can act on as a line rather than a question', async () => {
    const db = await world();

    await db.run(
      `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, message, http_status, detail, at)
       values (?,?,?,?,?,?,?,?,?,?,?)`,
      [GALA, 42, 'task.update', JSON.stringify({ task_id: 1 }), 1, 'unreachable', null, null, null, null, 1]
    );

    const view = await syncScreen(db, TODAY);

    expect(view.news).toEqual([]);
    expect(view.lost[0].message)
      .toBe('A change to Send the caterer the final headcount could not be sent — you are no longer in that workspace.');
  });

  it('leaves a refusal nobody can answer out of the news', async () => {
    const db = await world();

    await db.run(
      `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, message, http_status, detail, at)
       values (?,?,?,?,?,?,?,?,?,?,?)`,
      [GALA, 43, 'task.update', JSON.stringify({ task_id: 1 }), 1, 'refused', 'not_found', 'Gone.', 404, null, 1]
    );

    const view = await syncScreen(db, TODAY);

    expect(view.news).toEqual([]);
    expect(view.lost).toHaveLength(1);
  });

  it('names a refused pin by its space, keeps the server\'s reason, and folds repeats', async () => {
    const db = await world();
    const bury = (seq: number, args: object, message: string) => db.run(
      `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, message, http_status, detail, at)
       values (?,?,?,?,?,?,?,?,?,?,?)`,
      [GALA, seq, 'space.pin', JSON.stringify(args), null, 'refused', 'rule_violation', message, 422, null, 1]
    );
    await bury(44, { space_id: 10, pinned: true }, 'The sidebar holds 12 spaces. Unpin one to add another.');
    await bury(45, { space_id: 10, pinned: true }, 'The sidebar holds 12 spaces. Unpin one to add another.');
    await bury(46, { space_id: 12, pinned: true }, 'That field template no longer exists. Reload the page.');

    const view = await syncScreen(db, TODAY);

    expect(view.lost.map((one) => [one.taskTitle, one.type, one.serverMessage])).toEqual([
      ['Gala', 'space.pin', 'The sidebar holds 12 spaces. Unpin one to add another.'],
      ['Gala', 'space.pin', 'The sidebar holds 12 spaces. Unpin one to add another.'],
      ['Programme', 'space.pin', null],
    ]);
    expect(groupLost(view.lost).map((group) => group.length)).toEqual([2, 1]);
  });

  it('names the description rather than quoting it', async () => {
    const db = await world();

    await db.run(
      `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, message, http_status, detail, at)
       values (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        GALA, 47, 'task.update', JSON.stringify({ task_id: 2, description: 'ISSUES' }), 2,
        'refused', 'conflict', 'Somebody else changed that.', 409,
        JSON.stringify({ conflicts: [{ field: 'description', yours: 'ISSUES', theirs: 'Long text' }] }), 1,
      ]
    );

    const view = await syncScreen(db, TODAY);

    expect(view.news[0].body).toBe(
      "Chase the venue about the loading bay has a different description now. Your change to the description didn't go through."
    );
  });
});

describe('a card the server has never heard of', () => {
  it('is legible as local, and is on the list before anything is sent', async () => {
    const db = await world();

    const made = await createTask(db, GALA, {
      spaceId: 10, sectionId: 100, title: 'Ring the printer',
      due_date: TODAY, due_time: null, duration_minutes: null, priority: 'high',
    });

    const view = await board(db, GALA, 10, TODAY, 100);
    const card = view.cards.find((one) => one.id === made.mintedLocalId);

    expect(card?.local).toBe(true);
    expect(card?.pending).toBe(true);
    // '' sorts first, which puts an unsent card at the top of its section
    // rather than in an order the server never agreed to.
    expect(view.cards[0].id).toBe(made.mintedLocalId);
  });
});

describe('moving a card', () => {
  it('computes a rank between its new neighbours rather than writing the word', async () => {
    const db = await world();

    await moveTask(db, GALA, 7, { sectionId: 100, afterId: 1 });

    const view = await board(db, GALA, 10, TODAY, 100);

    expect(view.cards.map((card) => card.id)).toEqual([1, 7, 2, 3, 12]);
    expect(view.cards.map((card) => card.rank)).not.toContain('end');
  });

  it('sends start or end and never a rank, because that is all MoveTask takes', async () => {
    const db = await world();

    await moveTask(db, GALA, 3, { sectionId: 100 });

    const queued = await db.get<{ args: string }>('select args from queue order by seq desc limit 1');

    expect(JSON.parse(queued?.args ?? '{}')).toEqual({ task_id: 3, section_id: 100, at: 'end' });
  });

  it('puts a card at the end of its section, which is the commonest drop', async () => {
    const db = await world();

    await moveTask(db, GALA, 1, { sectionId: 100, at: 'end' });

    expect((await board(db, GALA, 10, TODAY, 100)).cards.map((card) => card.id)).toEqual([2, 3, 7, 12, 1]);
  });

  it('moves a card into another section and draws it there', async () => {
    const db = await world();

    await moveTask(db, GALA, 1, { sectionId: 102, at: 'end' });

    expect((await board(db, GALA, 10, TODAY, 100)).cards.map((card) => card.id)).toEqual([2, 3, 7, 12]);
    expect((await board(db, GALA, 10, TODAY, 102)).cards.map((card) => card.id)).toEqual([5, 1]);
  });

  it('leaves the card where it was when nothing names a place', async () => {
    const db = await world();

    await append(db, { tenantId: GALA, type: 'task.move', args: { task_id: 1 } });

    expect((await board(db, GALA, 10, TODAY, 100)).cards.map((card) => card.id)).toEqual([1, 2, 3, 7, 12]);
  });
});

describe('search', () => {
  it('waits for something worth searching for', async () => {
    const db = await world();

    expect(await search(db, '', TODAY)).toMatchObject({ waiting: true, results: [] });
    expect(await search(db, 'a', TODAY)).toMatchObject({ waiting: true, results: [] });
  });

  it('finds by title, across every workspace at once', async () => {
    const db = await world();
    const found = await search(db, 'the', TODAY);

    expect(found.waiting).toBe(false);
    expect(found.results.map((card) => card.title)).toContain('Chase the venue about the loading bay');
    expect(found.results.map((card) => card.title)).toContain('Sign off the seating plan');
    expect(new Set(found.results.map((card) => card.tenantId)).size).toBe(2);
  });

  /**
   * ⚠️ AN ASSIGNMENT OUTLIVES THE BOARD. Losing a workspace arrives as
   * `tombstones.space`, and the store drops the space and its links while
   * KEEPING the task — a card can live on several boards. Without a
   * visibility clause the search still found it, and `cardsWhere`'s left join
   * drew it with no board name at all. Found beside the same hole in
   * `myTasks`, which `MyTaskQuery`'s own docblock warns about.
   */
  it('stops finding a task on a board the reader can no longer see', async () => {
    const db = await world();

    expect((await search(db, 'the', TODAY)).results.map((card) => card.id)).toContain(2);

    await applyPull(db, GALA, {
      cursor: 'c9',
      reset: false,
      spaces: [],
      sections: [],
      tasks: [],
      links: [],
      labels: [],
      tombstones: { space: [10], section: [], task: [] },
    });

    expect((await search(db, 'the', TODAY)).results.map((card) => card.id)).not.toContain(2);
    // The task itself is still stored, which is what makes the clause rather
    // than the tombstone the thing under test.
    expect(await db.get('select id from tasks where tenant_id = ? and id = 2', [GALA])).toBeTruthy();
  });

  it('finds by description, which is where the word people remember often is', async () => {
    const db = await world();

    expect((await search(db, 'side room', TODAY)).results.map((card) => card.id)).toEqual([3]);
  });

  it('ignores case', async () => {
    const db = await world();

    expect((await search(db, 'CATERER', TODAY)).results).toHaveLength(1);
  });

  /**
   * ⚠️ `%` IS THE PATTERN'S OWN CHARACTER. Unescaped, searching for it returns
   * every task in the account — which reads as a broken search rather than as a
   * wildcard nobody asked for.
   */
  it('treats the pattern characters as text', async () => {
    const db = await world();

    await db.run('update tasks set title = ? where tenant_id = ? and id = ?', ['Cut costs by 10%', GALA, 7]);

    expect((await search(db, '10%', TODAY)).results.map((card) => card.id)).toEqual([7]);
    expect((await search(db, '0%', TODAY)).results.map((card) => card.id)).toEqual([7]);
    // Unescaped, `%%` would be every row in the account.
    expect((await search(db, '%%', TODAY)).results).toEqual([]);
    expect((await search(db, '__', TODAY)).results).toEqual([]);
  });

  it('says when there is more than it drew', async () => {
    const db = await world();

    for (let at = 0; at < MAX_RESULTS + 5; at += 1) {
      await db.run(
        `insert into tasks (tenant_id, id, space_id, title, type, priority)
         values (?,?,?,?,?,?)`,
        [GALA, 5000 + at, 10, `Widget number ${at}`, 'task', 'medium']
      );
    }

    const found = await search(db, 'Widget', TODAY);

    expect(found.results).toHaveLength(MAX_RESULTS);
    expect(found.capped).toBe(true);
  });

  it('marks a held row here too', async () => {
    const db = await world();

    await completeTask(db, GALA, 1);

    expect((await search(db, 'caterer', TODAY)).results[0].pending).toBe(true);
  });
});

describe('where a capture with no board lands', () => {
  it('is the default workspace’s first live board', async () => {
    const db = await world();

    // ⚠️ THE WORKSPACE IS NAMED TOO. "Lands on Marketing" is ambiguous the
    // moment there are two, and this is the one place the app writes into a
    // board the reader did not pick.
    expect(await captureTarget(db)).toEqual({
      tenantId: GALA, spaceId: 10, name: 'Gala', workspaceName: 'Gala',
    });
  });

  /**
   * ⚠️ THE SERVER'S ANSWER, NOT THE LOWEST ID. `is_default` is what
   * `DefaultWorkspace::effectiveFor()` decided and what a headerless write
   * resolves through; guessing would be right for most accounts and silently
   * wrong for anybody who ever chose one in Settings.
   */
  it('follows is_default rather than the lowest workspace id', async () => {
    const db = await world();

    await db.run('update workspaces set is_default = (tenant_id = ?)', [STUDIO]);

    expect(await captureTarget(db)).toMatchObject({ tenantId: STUDIO, spaceId: 20 });
  });

  it('never offers an archived board', async () => {
    const db = await world();

    await db.run('update spaces set archived_at = ? where tenant_id = ? and id = ?', ['2026-08-01', GALA, 10]);

    expect(await captureTarget(db)).toMatchObject({ spaceId: 12, name: 'Programme' });
  });

  it('answers nothing when this device holds no board yet', async () => {
    const db = await world();

    await db.run('delete from spaces');

    expect(await captureTarget(db)).toBeNull();
  });
});

describe('the labels a card wears', () => {
  // ⚠️ EVERY CACHED CARD, WHICH IS NO LONGER WHAT A SCREEN ASKS FOR. These two
  // are about `cards.ts` hanging labels on rows, not about any one list's
  // selection — they read `myTasks` only because it used to select `1 = 1`.
  const every = (db: Db) => cardsWhere(db, '1 = 1', [], TODAY, new Set<string>());

  it('draws the ones the feed said it wears, and no others', async () => {
    const db = await world();
    const cards = await every(db);

    expect(cards.find((card) => card.id === 1)?.labels.map((one) => one.name)).toEqual(['Urgent']);
    expect(cards.find((card) => card.id === 3)?.labels.map((one) => one.name)).toEqual(['Blocked']);
    expect(cards.find((card) => card.id === 4)?.labels).toEqual([]);
  });

  /**
   * ⚠️ `DRAWS['task.labels']` WAS `false` BECAUSE THE FEED CARRIED NO JOIN. It
   * does now, so a chip put on offline appears at once.
   */
  it('changes under a queued task.labels, whole set at a time', async () => {
    const db = await world();

    await append(db, { tenantId: GALA, type: 'task.labels', args: { task_id: 4, label_ids: [900, 902] } });

    const labelled = (await every(db)).find((card) => card.id === 4 && card.tenantId === GALA);

    expect(labelled?.labels.map((one) => one.name).sort()).toEqual(['Blocked', 'Urgent']);

    // `SetTaskLabels` takes `label_ids` as `present`: an empty array is a valid
    // instruction to take every label off, so this must be a replacement.
    await append(db, { tenantId: GALA, type: 'task.labels', args: { task_id: 4, label_ids: [] } });

    const bare = (await every(db)).find((card) => card.id === 4 && card.tenantId === GALA);

    expect(bare?.labels).toEqual([]);
  });
});

describe('the dependencies a card has', () => {
  const every = (db: Db) => cardsWhere(db, '1 = 1', [], TODAY, new Set<string>());

  it('derives blockedCount and tooltip from open dependencies alone without local joins', async () => {
    const db = await world();

    // Insert dependencies: task 1 blocked by task 999 (absent from tasks table) with blocker_open = 1
    // task 1 also has a completed blocker with blocker_open = 0
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,?)', [GALA, 999, 1, 1]);
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,?)', [GALA, 888, 1, 0]);

    const cards = await every(db);
    const task1 = cards.find((card) => card.id === 1 && card.tenantId === GALA);

    expect(task1?.blockedCount).toBe(1);
    expect(task1?.blockedTooltip).toBe('Waiting for 1 unfinished task');

    // Multiple open blockers:
    await db.run('insert into dependencies (tenant_id, blocker_task_id, blocked_task_id, blocker_open) values (?,?,?,?)', [GALA, 777, 1, 1]);
    const cards2 = await every(db);
    const task1Updated = cards2.find((card) => card.id === 1 && card.tenantId === GALA);
    expect(task1Updated?.blockedCount).toBe(2);
    expect(task1Updated?.blockedTooltip).toBe('Waiting for 2 unfinished tasks');
  });
});

describe('the search filters', () => {
  it('narrows by kind', async () => {
    const db = await world();

    const found = await search(db, '', TODAY, { kind: 'milestone' });

    expect(found.waiting).toBe(false);
    expect(found.results.map((card) => card.title)).toEqual(['Programmes at the printer']);
  });

  it('narrows by board, through the links rather than the home column', async () => {
    const db = await world();

    // Task 3's home is board 10; it is also linked onto board 12. Filtering on
    // 12 must find it, which `tasks.space_id` alone would not.
    const found = await search(db, '', TODAY, { spaceId: 12 });

    expect(found.results.map((card) => card.id)).toEqual([3]);
  });

  it('narrows by open and by done', async () => {
    const db = await world();

    // `byWhen` sorts a task with no due date after one that has one.
    expect((await search(db, '', TODAY, { done: true })).results.map((card) => card.id)).toEqual([5, 9]);
    expect((await search(db, '', TODAY, { done: false })).results.every((card) => !card.done)).toBe(true);
  });

  it('narrows by label', async () => {
    const db = await world();

    expect((await search(db, '', TODAY, { labelId: 900 })).results.map((card) => card.id)).toEqual([1]);
    expect((await search(db, '', TODAY, { labelId: 902 })).results.map((card) => card.id)).toEqual([3]);
  });

  /** M11 — the same field `MineNarrow.priority` already offers My tasks. */
  it('narrows by priority', async () => {
    const db = await world();

    expect((await search(db, '', TODAY, { priority: 'high' })).results.map((card) => card.id)).toEqual([3]);
  });

  /**
   * M11 — the same two windows `MineNarrow.due` already offers My tasks;
   * `taskFilterSql` needs `today` to compute them, which `search()` already
   * has in hand.
   */
  it('narrows by deadline window', async () => {
    const db = await world();

    // Overdue: due before TODAY (2026-09-05) — tasks 1 (09-03), 2 (09-04), 12 (08-20).
    const byId = (a: number, b: number) => a - b;
    expect((await search(db, '', TODAY, { due: 'overdue' })).results.map((card) => card.id).sort(byId)).toEqual([1, 2, 12]);
    // Next 7 days: `[TODAY, TODAY+7)` — the same window `mine.ts`'s own
    // `matches()` uses for its "Next 7 days" chip.
    expect((await search(db, '', TODAY, { due: 'week' })).results.map((card) => card.id).sort(byId)).toEqual([3, 4, 5, 6]);
  });

  it('combines a word with the chips', async () => {
    const db = await world();

    expect((await search(db, 'the', TODAY, { spaceId: 10, done: false })).results.every(
      (card) => card.tenantId === GALA && !card.done
    )).toBe(true);
  });

  /** ⚠️ A FILTER ON ITS OWN IS A SEARCH — "everything here labelled Urgent". */
  it('runs on a chip alone, with nothing typed', async () => {
    const db = await world();

    expect((await search(db, '', TODAY, {})).waiting).toBe(true);
    expect((await search(db, '', TODAY, { kind: 'approval' })).waiting).toBe(false);
  });
});

describe('what the filters may offer', () => {
  it('offers every live board, named by its workspace', async () => {
    const db = await world();
    const offered = await facets(db);

    expect(offered.spaces.map((one) => one.name)).toEqual(['Gala', 'Programme', 'Studio']);
    expect(offered.spaces[0].workspaceName).toBe('Gala');
    expect(offered.spaces.every((one) => one.name !== 'Archive')).toBe(true);
  });

  /**
   * ⚠️ THE TRAP, AND WHY A CHOSEN BOARD IS STILL SAFE WITHOUT ONE (M11 —
   * `dev-docs/2026-09-23-desktop-quick-add-and-search.md`, S2). Two boards
   * each hold an "Urgent" that is a different row with a different colour, so
   * a flat MERGE of same-named labels would filter on whichever id came
   * first — but this is a flat LIST, every distinct row kept, so the two
   * "Urgent"s survive as two options with two different ids. The
   * workspace-wide "Blocked" is unambiguous by construction; a board's own
   * label is unambiguous once it rides beside the board it came from, which
   * `spaces` above already narrowed to the reader's own.
   */
  it('offers every visible board’s labels, plus the workspace-wide ones, with no board chosen', async () => {
    const db = await world();

    expect((await facets(db)).labels.map((one) => [one.id, one.name])).toEqual([
      [902, 'Blocked'],
      [900, 'Urgent'],
      [901, 'Urgent'],
    ]);
  });

  it('offers that board’s labels, plus the workspace-wide ones', async () => {
    const db = await world();

    expect((await facets(db, 10)).labels.map((one) => [one.id, one.name])).toEqual([
      [902, 'Blocked'],
      [900, 'Urgent'],
    ]);

    // The other board's "Urgent" is a different id, and its own list says so.
    expect((await facets(db, 12)).labels.map((one) => [one.id, one.name])).toEqual([
      [902, 'Blocked'],
      [901, 'Urgent'],
    ]);
  });

  it('offers a workspace’s labels and never another workspace’s', async () => {
    const db = await world();

    expect((await facets(db, 20)).labels).toEqual([]);
  });
});

describe('the board list order', () => {
  it('is by name, with the id as the tie-break', async () => {
    const db = await world();

    expect((await boards(db, 'name')).workspaces[0].boards.map((one) => one.name))
      .toEqual(['Gala', 'Programme']);
  });

  it('is by updated_at when asked, and still falls back to the name', async () => {
    const db = await world();

    await db.run('update spaces set updated_at = ? where tenant_id = ? and id = ?', ['2026-09-04', GALA, 12]);
    await db.run('update spaces set updated_at = ? where tenant_id = ? and id = ?', ['2026-09-01', GALA, 10]);

    expect((await boards(db, 'recent')).workspaces[0].boards.map((one) => one.name))
      .toEqual(['Programme', 'Gala']);
  });
});

describe('the boards a reader pinned', () => {
  it('is a filter as well as an order', async () => {
    const db = await world();
    const list = await boards(db, 'pinned');

    // Pinned only, in the reader's own rank order — not alphabetical.
    expect(list.workspaces[0].boards.map((one) => one.name)).toEqual(['Programme', 'Gala']);
    expect(list.workspaces[0].boards.every((one) => one.pinned)).toBe(true);
    expect(list.workspaces[1].boards).toEqual([]);
  });

  it('marks a pin on every order, not only on its own', async () => {
    const db = await world();
    const byName = await boards(db, 'name');

    expect(byName.workspaces[0].boards.map((one) => [one.name, one.pinned])).toEqual([
      ['Gala', true],
      ['Programme', true],
    ]);
    expect(byName.workspaces[1].boards.map((one) => one.pinned)).toEqual([false]);
  });

  /**
   * ⚠️ ABSENT AND EMPTY ARE DIFFERENT CLAIMS. A server a version behind sends
   * no `pins` at all, and clearing on that would unpin everything because the
   * feed said nothing.
   */
  it('keeps what it had when the feed says nothing about pins', async () => {
    const db = await world();

    await applyPull(db, GALA, {
      cursor: 'c9',
      reset: false,
      spaces: [],
      sections: [],
      tasks: [],
      links: [],
      labels: [],
      tombstones: { space: [], section: [], task: [] },
    });

    expect((await boards(db, 'pinned')).workspaces[0].boards).toHaveLength(2);
  });

  it('unpins when the feed sends a set without it', async () => {
    const db = await world();

    await applyPull(db, GALA, {
      cursor: 'c9',
      reset: false,
      spaces: [],
      sections: [],
      tasks: [],
      links: [],
      labels: [],
      pins: [{ space_id: 10, rank: 'b' }],
      tombstones: { space: [], section: [], task: [] },
    });

    expect((await boards(db, 'pinned')).workspaces[0].boards.map((one) => one.name)).toEqual(['Gala']);
  });
});

describe('who a card is for', () => {
  it('draws the person behind the id the feed sent', async () => {
    const db = await world();
    const found = await search(db, 'loading bay', TODAY);

    expect(found.results[0].assignedTo).toBe(MARTA);
    expect(found.results[0].assignee).toEqual({ id: MARTA, name: 'Marta Rossi', initials: 'MR', avatar: null });
  });

  /**
   * ⚠️ THE ID STAYS AND THE NAME GOES, which is the whole reason they are two
   * fields. A colleague who leaves the last board they shared with this reader
   * drops out of the directory — absence is the removal — while the task goes
   * on naming them. "Assigned to 502" is worse than "assigned", which is worse
   * than saying nothing at all.
   */
  it('says nothing rather than a number when the directory cannot name them', async () => {
    const db = await world();

    await rememberPeople(db, GALA, [{ id: ME, name: 'Owner', initials: 'O' }]);

    const found = await search(db, 'loading bay', TODAY);

    expect(found.results[0].assignedTo).toBe(MARTA);
    expect(found.results[0].assignee).toBeNull();
  });

  it('names them on a board and in the drawer, not only in search', async () => {
    const db = await world();

    const card = (await board(db, GALA, 10, TODAY, 100)).cards.find((one) => one.id === 2);

    expect(card?.assignee?.name).toBe('Marta Rossi');
    expect((await drawer(db, GALA, 2, TODAY))?.card.assignee?.initials).toBe('MR');
  });
});

describe('narrowing by who has it', () => {
  it('finds what the reader is holding, which had no left-hand side before', async () => {
    const db = await world();
    const found = await search(db, '', TODAY, { assigneeId: ME });

    expect(found.results.map((card) => card.title)).toEqual(['Draft the running order']);
  });

  it('finds what nobody is holding, which no id can spell', async () => {
    const db = await world();

    const mine = await search(db, '', TODAY, { assigneeId: ME });
    const nobody = await search(db, '', TODAY, { assigneeId: UNASSIGNED });

    expect(nobody.results.some((card) => card.title === 'Find a spare projector')).toBe(true);
    expect(nobody.results.some((card) => card.title === 'Draft the running order')).toBe(false);
    expect(nobody.results.length).toBeGreaterThan(mine.results.length);
  });

  it('is a search on its own, with nothing typed', async () => {
    const db = await world();
    const found = await search(db, '', TODAY, { assigneeId: MARTA });

    expect(found.waiting).toBe(false);
    expect(found.results.map((card) => card.title)).toEqual(['Chase the venue about the loading bay']);
  });

  it('narrows with the other chips rather than replacing them', async () => {
    const db = await world();

    expect((await search(db, '', TODAY, { assigneeId: ME, spaceId: 10 })).results).toHaveLength(1);
    expect((await search(db, '', TODAY, { assigneeId: ME, spaceId: 20 })).results).toHaveLength(0);
  });
});

describe('the people a filter may offer', () => {
  /**
   * ⚠️ THE TRAP THAT CAUGHT LABELS DOES NOT REPEAT HERE, and it is worth
   * asserting rather than assuming. A person is one `users` row across every
   * workspace, so two workspaces' "Owner" is one Owner — where two boards'
   * "Urgent" is two rows with two colours.
   */
  it('offers everybody across the account with nothing chosen, once each', async () => {
    const db = await world();
    const offered = (await facets(db)).people;

    expect(offered.map((one) => one.id).filter((id) => id === ME)).toHaveLength(1);
    // Name order behind the reader, who is always first.
    expect(offered.map((one) => one.name)).toEqual(['Owner', 'Jo Kerr', 'Marta Rossi']);
  });

  it('puts the reader first, wherever the alphabet would have put them', async () => {
    const db = await world();

    expect((await facets(db)).people[0]).toMatchObject({ id: ME, isMe: true });
  });

  it('narrows to one workspace once a board is chosen', async () => {
    const db = await world();
    const offered = (await facets(db, 20)).people;

    expect(offered.map((one) => one.name)).toEqual(['Owner', 'Jo Kerr']);
  });

  /**
   * ⚠️ A TENANT ADMIN IN NO TEAM SEES NO BOARDS AT ALL, so they are
   * legitimately absent from the roster the server sends — and "assigned to me"
   * is still a question they can ask.
   */
  it('offers the reader even when the roster left them out', async () => {
    const db = await world();

    await rememberPeople(db, GALA, [{ id: MARTA, name: 'Marta Rossi', initials: 'MR' }]);
    await rememberPeople(db, STUDIO, []);

    const offered = (await facets(db, 10)).people;

    expect(offered[0]).toMatchObject({ id: ME, isMe: true });
  });
});

describe('pinning a board from the phone', () => {
  it('draws the pin before the server has heard of it', async () => {
    const db = await world();

    // Studio is the one board in the fixture nobody has pinned; Archive is
    // archived, and `boards()` is right not to offer it.
    await pinSpace(db, STUDIO, 20, true);

    const pinned = (await boards(db, 'pinned')).workspaces
      .flatMap((one) => one.boards)
      .map((one) => one.name);

    expect(pinned).toContain('Studio');
  });

  it('draws an unpin as the row going, because the feed has no other way to say it', async () => {
    const db = await world();

    await pinSpace(db, GALA, 10, false);

    const pinned = (await boards(db, 'pinned')).workspaces
      .flatMap((one) => one.boards)
      .map((one) => one.name);

    expect(pinned).not.toContain('Gala');
    expect(pinned).toContain('Programme');
  });

  /**
   * ⚠️ THE OUTBOX RETRIES A BATCH WHOLE, so this is not hypothetical — it is
   * what happens every time a reply is lost. A toggle would end where it
   * started and the reader would watch their pin undo itself.
   */
  it('is the state it wants, so replaying it twice pins once', async () => {
    const db = await world();

    await pinSpace(db, STUDIO, 20, true);
    await pinSpace(db, STUDIO, 20, true);
    await replayQueue(db, STUDIO);

    const rows = await db.all<{ n: number }>(
      'select count(*) as n from pins where tenant_id = ? and space_id = ?',
      [STUDIO, 20]
    );

    expect(Number(rows[0].n)).toBe(1);
  });

  it('says what it did on the Sync screen, in the same words as everything else', async () => {
    const db = await world();

    await pinSpace(db, STUDIO, 20, true);

    const screen = await syncScreen(db, TODAY);

    expect(screen.waiting.map((one) => one.what)).toContain('Pinned');
  });
});

describe('a task’s own words', () => {
  /**
   * ⚠️ THE DRAWER DREW A DESCRIPTION AND COULD NOT CHANGE ONE. It was a
   * read-only `<Text>` that rendered only when something was already there — so
   * a description typed on the way in could never be touched again, and one
   * that had never been written could not be started. These pin the write path
   * the field now uses.
   */
  it('writes a description onto a task that had none', async () => {
    const db = await world();

    expect((await drawer(db, GALA, 7, TODAY))?.description).toBeNull();

    await editTask(db, GALA, 7, { description: 'Ask the caretaker first.' });

    expect((await drawer(db, GALA, 7, TODAY))?.description).toBe('Ask the caretaker first.');
  });

  /**
   * ⚠️ CLEARING IT IS A THING SOMEBODY MEANS TO DO, which is why the field is
   * seeded once per task rather than "whenever it is blank": the title's rule
   * would put the old text straight back and make a note undeletable.
   */
  it('clears one, because null is a value and not a missing field', async () => {
    const db = await world();

    await editTask(db, GALA, 3, { description: null });

    expect((await drawer(db, GALA, 3, TODAY))?.description).toBeNull();
  });

  /**
   * ⚠️ `task.update` CARRIES A `base` MAP, so a description a colleague rewrote
   * while this phone was offline is a refusal in the tray rather than a silent
   * overwrite. The base is read from the store BEFORE the edit — built
   * afterwards it would name the value this device has just invented.
   */
  it('remembers what it last saw, so a stale edit can be refused', async () => {
    const db = await world();

    await editTask(db, GALA, 3, { description: 'Mine.' });

    const held = (await entries(db, GALA)).at(-1);

    expect(held?.type).toBe('task.update');
    expect((held?.args.base as Record<string, unknown>).description).toBe('Ask for the side room too.');
  });
});

describe('a board’s notes', () => {
  it('groups them, with the board’s own first and the folders after', async () => {
    const db = await world();
    const view = await boardNotes(db, GALA, 10);

    expect(view.count).toBe(3);
    expect(view.groups.map((one) => one.name)).toEqual([null, 'Minutes']);
  });

  it('lists the folders in their rank, not their name, empty ones included', async () => {
    const db = await world();

    await db.run("insert into note_folders (tenant_id, id, space_id, name, rank) values (?, 801, 10, 'Aardvark', 'z'), (?, 802, 10, 'Zebra', 'b')", [GALA, GALA]);

    const view = await boardNotes(db, GALA, 10);

    expect(view.groups.map((one) => one.name)).toEqual([null, 'Minutes', 'Zebra', 'Aardvark']);
    expect(view.groups[3].notes).toEqual([]);
    expect(view.folders?.map((one) => one.name)).toEqual(['Minutes', 'Zebra', 'Aardvark']);
  });

  it('keeps the unfiled group, empty, on a board that has only folders', async () => {
    const db = await world();

    await db.run("insert into note_folders (tenant_id, id, space_id, name, rank) values (?, 801, 12, 'Only', 'a')", [GALA]);

    const view = await boardNotes(db, GALA, 12);

    expect(view.groups).toEqual([
      { folderId: null, name: null, depth: 0, parentId: null, notes: [] },
      { folderId: 801, name: 'Only', depth: 0, parentId: null, notes: [] },
    ]);
  });

  it('has no groups on a board with no folders and no notes', async () => {
    expect((await boardNotes(await world(), GALA, 12)).groups).toEqual([]);
  });

  it('files a note on an unknown folder under the unfiled group', async () => {
    const db = await world();

    await db.run('update notes set folder_id = 999 where tenant_id = ? and id = 700', [GALA]);

    const view = await boardNotes(db, GALA, 10);

    expect(view.groups.map((one) => one.name)).toEqual([null, 'Minutes']);
    expect(view.groups[0].notes.find((one) => one.id === 700)?.folderId).toBeNull();
  });

  it('reads a folder’s published flag, false when the pull omitted it', async () => {
    const db = await world();

    await db.run("insert into note_folders (tenant_id, id, space_id, name, rank, published) values (?, 801, 10, 'Public', 'b', 1)", [GALA]);

    const view = await boardNotes(db, GALA, 10);

    expect(view.folders).toEqual([
      { id: 800, name: 'Minutes', published: false, parentId: null, depth: 0 },
      { id: 801, name: 'Public', published: true, parentId: null, depth: 0 },
    ]);
  });

  /**
   * ⚠️ PINNED FIRST, THEN THE READER'S OWN RANK — never `updated_at`. `rank` is
   * the arrangement somebody dragged the list into, and sorting by recency
   * throws it away every time anybody types.
   */
  it('puts a pinned note above one with a lower rank', async () => {
    const db = await world();
    const loose = (await boardNotes(db, GALA, 10)).groups[0];

    expect(loose.notes.map((one) => one.title)).toEqual(['Running order', 'Ideas']);
    expect(loose.notes[0].pinned).toBe(true);
  });

  it('flattens a body into a preview and says nothing for an empty one', async () => {
    const db = await world();
    const view = await boardNotes(db, GALA, 10);

    const filed = view.groups.find((one) => one.name === 'Minutes')?.notes[0];

    // Newlines become spaces: a note written on a laptop is forty short lines
    // and cutting on the first would show almost none of it.
    expect(filed?.preview).toBe('Agreed the budget. Revisit the bar in October.');
    expect(view.groups[0].notes.find((one) => one.title === 'Ideas')?.preview).toBeNull();
  });

  it('is one board’s, not the workspace’s', async () => {
    const db = await world();

    expect((await boardNotes(db, GALA, 12)).count).toBe(0);
  });

  /**
   * ⚠️ NOTES WALK INCREMENTALLY, so a delete arrives as a tombstone — a row
   * that merely stopped appearing is indistinguishable from one nobody
   * touched, which is nearly all of them.
   */
  it('drops one the feed tombstones', async () => {
    const db = await world();

    await applyPull(db, GALA, {
      cursor: 'c9',
      reset: false,
      spaces: [],
      sections: [],
      tasks: [],
      links: [],
      labels: [],
      tombstones: { space: [], section: [], task: [], note: [700] },
    });

    expect((await boardNotes(db, GALA, 10)).count).toBe(2);
  });
});

describe('what a task carries', () => {
  it('lists the files by the name somebody uploaded', async () => {
    const db = await world();
    const files = await attachedTo(db, GALA, 3);

    expect(files.map((one) => one.name)).toEqual(['Floor plan.pdf', 'hall.jpg']);
  });

  /**
   * ⚠️ 1000 AND NOT 1024, WHICH IS WHAT A PHONE'S OWN FILE LISTS USE. Both
   * platforms report a 1,500,000-byte file as 1.5 MB; 1.43 MB beside them is
   * technically defensible and reads as a different file.
   */
  it('sizes them the way the phone’s own file list would', async () => {
    const db = await world();
    const files = await attachedTo(db, GALA, 3);

    expect(files[0].size).toBe('1.5 MB');
    expect(files[1].size).toBe('820 B');
  });

  it('says nothing for a task with none', async () => {
    const db = await world();

    expect(await attachedTo(db, GALA, 7)).toEqual([]);
  });

  /**
   * ⚠️ WHOLE SET, SO ABSENCE IS THE REMOVAL. That table has no `deleted_at` —
   * a file is destroyed and the row goes with the bytes — so there is no
   * tombstone to send and none to read.
   */
  it('forgets one that has left the set', async () => {
    const db = await world();

    await applyPull(db, GALA, {
      cursor: 'c9',
      reset: false,
      spaces: [],
      sections: [],
      tasks: [],
      links: [],
      labels: [],
      attachments: [{
        id: 900, task_id: 3, filename: 'plan-1.pdf', original_name: 'Floor plan.pdf',
        mime_type: 'application/pdf', size_bytes: 1_500_000, created_at: '2026-09-03T11:00:00+00:00',
      }],
      tombstones: { space: [], section: [], task: [] },
    });

    expect((await attachedTo(db, GALA, 3)).map((one) => one.name)).toEqual(['Floor plan.pdf']);
  });
});

/**
 * ⚠️ TWO WRITERS, TWO SPELLINGS OF THE SAME INSTANT. The server stamps a
 * comment with Carbon's `+00:00`; this device stamps its own unsent line with
 * `toISOString()`'s `.000Z`. A text column orders the two as strings, which is
 * the order things were said in only while the server's clock is UTC — so the
 * drawer parses both and sorts on the instant.
 */
describe('the order of a thread', () => {
  it('is the order things were said in, whatever the spelling of the clock', async () => {
    const db = await world();

    await applyPull(db, GALA, {
      cursor: 'c10',
      reset: false,
      spaces: [], sections: [], tasks: [], links: [], labels: [],
      comments: [
        // 10:00Z, written with an offset — as a server in Rome would spell it.
        { id: 800, task_id: 3, user_id: MARTA, body: 'First.', created_at: '2026-09-05T12:00:00+02:00', edited_at: null },
        // 11:00Z, spelt with no offset at all.
        { id: 801, task_id: 3, user_id: MARTA, body: 'Second.', created_at: '2026-09-05T11:00:00+00:00', edited_at: null },
      ],
      tombstones: { space: [], section: [], task: [] },
    });

    // 10:30Z, as this device spells an unsent line — which sorts FIRST as a string.
    await db.run(
      `insert into comments (tenant_id, id, task_id, user_id, body, created_at, edited_at)
       values (?, -1, 3, ?, 'Between.', '2026-09-05T10:30:00.000Z', null)`,
      [GALA, ME]
    );

    const sheet = await drawer(db, GALA, 3, TODAY);

    expect(sheet?.comments.map((one) => one.body)).toEqual(['First.', 'Between.', 'Second.']);
    expect(sheet?.comments.map((one) => one.pending)).toEqual([false, true, false]);
    // The whole instant rides along, for ordering finer than `when`'s minute.
    expect(sheet?.comments.map((one) => one.at)).toEqual([
      '2026-09-05T12:00:00+02:00', '2026-09-05T10:30:00.000Z', '2026-09-05T11:00:00+00:00',
    ]);
  });
});

/**
 * ⚠️ WHO WROTE A LINE IS THE EDIT RIGHT, AND IT IS ANSWERABLE HERE.
 * `TaskCommentService::edit()` admits the author and nobody else, and
 * `TaskController` computes `viewer_can_edit` as exactly that comparison — so
 * although the feed carries no `viewer_can_*` for a comment, both halves of
 * this one are on the device already: `comments.user_id` rides the bucket and
 * `identity` holds the reader. A client drawing Edit on every line rewrites
 * somebody else's words in its own mirror and keeps them there until a
 * reconnect earns a 403.
 */
describe('whose line it is, and whether it has left the device', () => {
  const said = (over: { id: number; user_id: number | null; body: string; at: string }) => ({
    id: over.id, task_id: 3, user_id: over.user_id, body: over.body,
    created_at: over.at, edited_at: null,
  });

  const thread = async (db: Db, comments: ReturnType<typeof said>[]) => {
    await applyPull(db, GALA, {
      cursor: 'c10',
      reset: false,
      spaces: [], sections: [], tasks: [], links: [], labels: [],
      comments,
      tombstones: { space: [], section: [], task: [] },
    });
  };

  it('is mine only when the reader wrote it', async () => {
    const db = await world();

    await thread(db, [
      said({ id: 800, user_id: MARTA, body: 'Hers.', at: '2026-09-05T10:00:00+00:00' }),
      said({ id: 801, user_id: ME, body: 'Mine.', at: '2026-09-05T10:01:00+00:00' }),
      // An account that has been closed; what was said stays and belongs to
      // nobody this device can name.
      said({ id: 802, user_id: null, body: 'Nobody-s.', at: '2026-09-05T10:02:00+00:00' }),
    ]);

    expect((await drawer(db, GALA, 3, TODAY))?.comments.map((one) => one.mine)).toEqual([false, true, false]);
  });

  /**
   * ⚠️ THE ID STAYS POSITIVE, SO THE NEGATIVE-ID RULE CANNOT SEE THIS ONE.
   * An edit held on the device draws the new body straight away; without a
   * marker of its own it is indistinguishable from a line everybody else can
   * already read — beside a `comment.create` on the next row, which does say
   * "Sending".
   */
  it('is still going while its edit is queued, though the server minted its id', async () => {
    const db = await world();

    await thread(db, [said({ id: 800, user_id: ME, body: 'First draft.', at: '2026-09-05T10:00:00+00:00' })]);

    expect((await drawer(db, GALA, 3, TODAY))?.comments.map((one) => one.pending)).toEqual([false]);

    await editComment(db, GALA, 800, 'Second draft.');

    const sheet = await drawer(db, GALA, 3, TODAY);

    expect(sheet?.comments.map((one) => one.body)).toEqual(['Second draft.']);
    expect(sheet?.comments.map((one) => one.pending)).toEqual([true]);
  });
});

describe('the reader’s own follow (owner feedback, real store)', () => {
  it('task.follow flips drawer().following through the real apply/read pipeline', async () => {
    const db = await world();

    expect((await drawer(db, GALA, 3, TODAY))?.following).toBe(false);

    await followTask(db, GALA, 3, true);

    expect((await drawer(db, GALA, 3, TODAY))?.following).toBe(true);

    await followTask(db, GALA, 3, false);

    expect((await drawer(db, GALA, 3, TODAY))?.following).toBe(false);
  });

  it('is the identity gap the phone hit: with no identity, following can never become true; with it filled, the same press flips it', async () => {
    const db = await world();

    // `world()` already calls `rememberMe`; a real phone before this fix never did.
    await db.run('delete from identity where who = 1');

    await followTask(db, GALA, 3, true);

    expect((await drawer(db, GALA, 3, TODAY))?.following).toBe(false);

    // `AppProvider`'s profile effect (`apps/mobile/src/ui/state.tsx`) fills it
    // through this same writer — never a second one.
    await rememberMe(db, { id: ME, name: 'Me', initials: 'M' });

    await followTask(db, GALA, 3, true);

    expect((await drawer(db, GALA, 3, TODAY))?.following).toBe(true);
  });
});
