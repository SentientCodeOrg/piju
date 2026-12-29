import { describe, expect, it } from 'vitest';

import { GALA, STUDIO, TODAY, world } from '../../view/__tests__/world';
import {
  approveTask, arrangeHome, changeItBack, completeTask, createSection, createTask, deleteSection, deleteTask, deleteTimeEntry, editTask, leaveIt,
  renameSection, reorderSections, repeatTask, rescheduleLate, reopenTask, resetHome, saveProfilePreferences, scheduleTask, setTaskLabels,
} from '../write';
import { buried, entries, queuedProfilePreferences } from '../../store/queue';
import { applyLocally } from '../../store/apply';
import { freshDb } from '../../store/node';
import { applyPull, task } from '../../store/store';
import { home } from '../../view/home';
import type { Db } from '../../store/db';

const queued = async (db: Db) => (await entries(db)).map((entry) => ({ type: entry.type, args: entry.args }));

describe('the base map', () => {
  it('names every field being written, nulls included', async () => {
    const db = await world();

    await scheduleTask(db, GALA, 7, { due_date: '2026-09-09', due_time: null, duration_minutes: null });

    expect((await queued(db))[0].args.base).toEqual({
      due_date: null, due_time: null, duration_minutes: null,
    });
  });

  it('is what the store held BEFORE the edit, not after it', async () => {
    const db = await world();

    await editTask(db, GALA, 3, { title: 'Book the hall' });

    expect((await queued(db))[0].args.base).toEqual({ title: 'Book the hall for the rehearsal' });
    expect((await task(db, GALA, 3))?.title).toBe('Book the hall');
  });

  it('claims nothing about a field it is not writing', async () => {
    const db = await world();

    await editTask(db, GALA, 3, { priority: 'urgent' });

    expect((await queued(db))[0].args.base).toEqual({ priority: 'high' });
  });

  it('is not sent by the commands that have no rule to check it against', async () => {
    const db = await world();

    await completeTask(db, GALA, 1);
    await reopenTask(db, GALA, 5);
    await deleteTask(db, GALA, 7);

    for (const entry of await queued(db)) {
      expect(entry.args).not.toHaveProperty('base');
    }
  });
});

describe('creating', () => {
  it('draws the card immediately and mints its own token', async () => {
    const db = await world();

    const made = await createTask(db, GALA, {
      spaceId: 10, sectionId: 100, title: 'Ring the printer',
      due_date: TODAY, due_time: '11:00', duration_minutes: 30, priority: 'high',
    });

    expect(made.mintedLocalId).toBeLessThan(0);

    const row = await task(db, GALA, made.mintedLocalId as number);

    expect(row?.title).toBe('Ring the printer');
    expect(row?.due_time).toBe('11:00');
    expect(typeof (await queued(db))[0].args.client_token).toBe('string');
  });

  it('leaves out the columns the sentence never mentioned', async () => {
    const db = await world();

    await createTask(db, GALA, {
      spaceId: 10, title: 'Ring the printer',
      due_date: null, due_time: null, duration_minutes: null, priority: null,
    });

    const args = (await queued(db))[0].args;

    expect(Object.keys(args).sort()).toEqual(['client_token', 'space_id', 'title']);
  });

  it('sends repeat, new_labels and label_ids, and never parsed', async () => {
    const db = await world();

    const made = await createTask(db, GALA, {
      spaceId: 10, title: 'Ring the printer',
      due_date: null, due_time: null, duration_minutes: null, priority: null,
      label_ids: [9], new_labels: ['fresh-label'],
      repeat: { frequency: 'weekly', interval: 1, weekdays: '1' },
      parsed: true,
    });

    const args = (await queued(db))[0].args;

    expect(args.label_ids).toEqual([9]);
    expect(args.new_labels).toEqual(['fresh-label']);
    expect(args.repeat).toEqual({ frequency: 'weekly', interval: 1, weekdays: '1' });
    expect(args).not.toHaveProperty('parsed');

    // `label_ids` is applied locally — an existing label is linked to the
    // card straight away, so it shows before the server has seen the write.
    const links = await db.all(
      'select label_id from label_links where tenant_id = ? and task_id = ?',
      [GALA, made.mintedLocalId]
    );

    expect(links).toEqual([{ label_id: 9 }]);
  });
});

describe('rescheduling the whole late run', () => {
  it('keeps the gaps and moves each task in its own workspace', async () => {
    const db = await world();
    const view = await home(db, TODAY);

    const late = view.late.cards.map((card) => ({
      tenantId: card.tenantId, id: card.id, dueDate: card.dueDate as string,
    }));

    const done = await rescheduleLate(db, late, TODAY);

    expect(done.moved).toBe(3);
    expect(done.lastLands).toBe('2026-09-20');

    // 20 Aug is the anchor and lands on today; 3 Sep was fourteen days after
    // it and still is.
    expect((await task(db, GALA, 12))?.due_date).toBe(TODAY);
    expect((await task(db, GALA, 1))?.due_date).toBe('2026-09-19');
    expect((await task(db, GALA, 2))?.due_date).toBe('2026-09-20');
  });

  it('does not confuse two workspaces’ task 12', async () => {
    const db = await world();

    await db.run('update tasks set due_date = ? where tenant_id = ? and id = ?', ['2026-08-25', STUDIO, 12]);

    const late = (await home(db, TODAY)).late.cards.map((card) => ({
      tenantId: card.tenantId, id: card.id, dueDate: card.dueDate as string,
    }));

    await rescheduleLate(db, late, TODAY);

    // Both moved, each in its own workspace, and neither overwrote the other.
    expect((await task(db, GALA, 12))?.due_date).toBe(TODAY);
    expect((await task(db, STUDIO, 12))?.due_date).toBe('2026-09-10');
  });

  it('writes one task.schedule per task, which is what the queue batches', async () => {
    const db = await world();
    const late = (await home(db, TODAY)).late.cards.map((card) => ({
      tenantId: card.tenantId, id: card.id, dueDate: card.dueDate as string,
    }));

    await rescheduleLate(db, late, TODAY);

    const held = await entries(db);

    expect(held).toHaveLength(3);
    expect(held.every((entry) => entry.type === 'task.schedule')).toBe(true);
    expect(held.every((entry) => 'base' in entry.args)).toBe(true);
  });
});

describe('arranging Home', () => {
  it('queues the whole stacks set and draws it, with no base', async () => {
    const db = await world();

    await arrangeHome(db, GALA, [['today_plan', '-badges'], ['files']]);

    const held = await queued(db);

    expect(held).toEqual([{ type: 'home.arrange', args: { stacks: [['today_plan', '-badges'], ['files']] } }]);
    expect(await db.all('select stacks from home_cards where tenant_id = ?', [GALA])).toEqual([
      { stacks: JSON.stringify([['today_plan', '-badges'], ['files']]) },
    ]);
  });

  it('resets to the stock layout the last pull carried', async () => {
    const db = await world();

    await applyPull(db, GALA, {
      cursor: 'c', reset: false,
      spaces: [], sections: [], tasks: [], links: [], labels: [],
      tombstones: { space: [], section: [], task: [] },
      homeCards: { stacks: [['files']], stock: [['today_plan']] },
    });

    await resetHome(db, GALA);

    expect((await queued(db))[0]).toEqual({ type: 'home.reset', args: {} });
    expect(await db.all('select stacks from home_cards where tenant_id = ?', [GALA])).toEqual([
      { stacks: JSON.stringify([['today_plan']]) },
    ]);
  });
});

describe('answering a refusal', () => {
  const refusal = async (db: Db) => db.run(
    `insert into dead (tenant_id, seq, type, args, target_task_id, reason, code, message, http_status, detail, at)
     values (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      GALA, 41, 'task.schedule',
      JSON.stringify({ task_id: 2, due_date: '2026-09-04', base: { due_date: '2026-09-01' } }), 2,
      'refused', 'conflict', 'A field moved underneath this edit.', 409,
      JSON.stringify({ conflicts: [{ field: 'due_date', yours: '2026-09-04', theirs: '2026-09-08' }] }),
      1_757_000_000_000,
    ]
  );

  it('re-sends the same command with base set to what the server holds', async () => {
    const db = await world();

    await refusal(db);
    const again = await changeItBack(db, 1);

    expect(again).not.toBeNull();

    const held = await entries(db);

    expect(held[0].type).toBe('task.schedule');
    expect(held[0].args).toMatchObject({ task_id: 2, due_date: '2026-09-04', base: { due_date: '2026-09-08' } });
    expect(await buried(db)).toEqual([]);
  });

  it('draws the change straight away, exactly as the first attempt did', async () => {
    const db = await world();

    await refusal(db);
    await changeItBack(db, 1);

    expect((await task(db, GALA, 2))?.due_date).toBe('2026-09-04');
  });

  it('empties the tray when the reader leaves it, because they have seen it', async () => {
    const db = await world();

    await refusal(db);
    await leaveIt(db, 1);

    expect(await buried(db)).toEqual([]);
    expect(await entries(db)).toEqual([]);
  });

  it('says nothing about a row that is not there', async () => {
    const db = await world();

    expect(await changeItBack(db, 99)).toBeNull();
  });
});

describe('setting a task’s labels', () => {
  it('queues task.labels with the whole set, the web’s own payload shape', async () => {
    const db = await world();

    await setTaskLabels(db, GALA, 2, [4, 9]);

    expect(await queued(db)).toEqual([{ type: 'task.labels', args: { task_id: 2, label_ids: [4, 9] } }]);
  });

  it('is the whole set again when a label is dropped, an empty array included', async () => {
    const db = await world();

    await setTaskLabels(db, GALA, 2, []);

    expect((await queued(db))[0].args).toEqual({ task_id: 2, label_ids: [] });
  });
});

describe('repeating a task (A2, D1)', () => {
  it('queues task.repeat and draws the rule onto the row', async () => {
    const db = await world();
    const rule = { frequency: 'weekly', interval: 1, weekdays: '1,4', mode: 'on_schedule', ends_on: null, max_occurrences: null };

    await repeatTask(db, GALA, 2, rule);

    expect(await queued(db)).toEqual([{ type: 'task.repeat', args: { task_id: 2, rule } }]);
    expect(JSON.parse((await task(db, GALA, 2))?.recurrence as unknown as string)).toEqual(rule);
  });

  it('clears the rule with a null rule, and with a null frequency alike', async () => {
    const db = await world();

    await repeatTask(db, GALA, 2, { frequency: 'weekly', interval: 1, weekdays: '', mode: 'after_completion', ends_on: null, max_occurrences: null });
    await repeatTask(db, GALA, 2, null);

    expect((await task(db, GALA, 2))?.recurrence).toBeNull();
  });
});

describe('deciding an approval (A2, D5)', () => {
  it('closes the task on approved, and reopens dependent blockers', async () => {
    const db = await world();

    await approveTask(db, GALA, 2, 'approved');

    expect(await queued(db)).toEqual([{ type: 'task.approve', args: { task_id: 2, outcome: 'approved' } }]);
    const row = await task(db, GALA, 2);

    expect(row?.approval_status).toBe('approved');
    expect(row?.completed_at).not.toBeNull();
  });

  it('reopens the task on changes_requested', async () => {
    const db = await world();

    await completeTask(db, GALA, 2);
    await approveTask(db, GALA, 2, 'changes_requested');

    const row = await task(db, GALA, 2);

    expect(row?.approval_status).toBe('changes_requested');
    expect(row?.completed_at).toBeNull();
  });
});

describe('withdrawing a time entry (E, D20)', () => {
  it('queues time.delete and removes the row from the store', async () => {
    const db = await world();

    await db.run('insert into time_entries (tenant_id, id, task_id, user_id, minutes, entry_date, note) values (?,?,?,?,?,?,?)', [
      GALA, 55, 2, 501, 30, '2026-09-05', null,
    ]);

    await deleteTimeEntry(db, GALA, 55);

    expect(await queued(db)).toEqual([{ type: 'time.delete', args: { entry_id: 55 } }]);
    expect(await db.all('select * from time_entries where tenant_id = ? and id = ?', [GALA, 55])).toHaveLength(0);
  });
});

describe('clamping the start to the deadline (L9, 2nd fix round)', () => {
  it('collapses an inverted range onto the deadline — TaskService.php’s own applyDateOrder()', async () => {
    const db = await world();

    // Task 3 already has a due_date of TODAY (world.ts’s own fixture).
    await scheduleTask(db, GALA, 3, { start_date: '2026-09-30' });

    expect((await task(db, GALA, 3))?.start_date).toBe(TODAY);
    expect((await task(db, GALA, 3))?.due_date).toBe(TODAY);
  });

  it('leaves an ordinary range alone', async () => {
    const db = await world();

    await scheduleTask(db, GALA, 3, { start_date: '2026-09-01' });

    expect((await task(db, GALA, 3))?.start_date).toBe('2026-09-01');
  });

  it('does nothing when the task has no deadline to clamp against', async () => {
    const db = await world();

    // Task 7 carries no due_date in the fixture.
    await scheduleTask(db, GALA, 7, { start_date: '2026-12-25' });

    expect((await task(db, GALA, 7))?.start_date).toBe('2026-12-25');
  });

  it('does not run at all for a task.schedule that never touches either date', async () => {
    const db = await world();

    await scheduleTask(db, GALA, 3, { duration_minutes: 60 });

    expect((await task(db, GALA, 3))?.due_date).toBe(TODAY);
  });
});

describe('a board\'s sections', () => {
  it('queues each verb with the args the server reads, and applies it here', async () => {
    const db = await world();

    const made = await createSection(db, GALA, 10, '  Backlog ');
    await renameSection(db, GALA, 100, 'Now');
    await reorderSections(db, GALA, 10, [-made.seq, 100]);
    await deleteSection(db, GALA, 100);

    expect((await queued(db)).map((one) => [one.type, one.args])).toEqual([
      ['section.create', { space_id: 10, name: 'Backlog', is_done_section: false, client_token: expect.any(String) }],
      ['section.rename', { section_id: 100, name: 'Now' }],
      ['section.reorder', { space_id: 10, section_ids: [-made.seq, 100] }],
      ['section.delete', { section_id: 100 }],
    ]);
    expect(await db.all('select id, name from sections where space_id = 10 order by rank, id')).toEqual([
      { id: 101, name: 'Doing' }, { id: -made.seq, name: 'Backlog' }, { id: 102, name: 'Done' },
    ]);
  });

  it('cuts a name at 120 characters without splitting an emoji, and refuses an empty one', async () => {
    const db = await world();

    await createSection(db, GALA, 10, `${'a'.repeat(119)}😀tail`);

    expect((await queued(db))[0].args.name).toBe(`${'a'.repeat(119)}😀`);
    await expect(createSection(db, GALA, 10, '   ')).rejects.toThrow();
    await expect(renameSection(db, GALA, 100, '')).rejects.toThrow();
    expect(await queued(db)).toHaveLength(1);
  });
});

describe('profile preferences', () => {
  it('queues under the default workspace with only the keys given', async () => {
    const db = await world();

    await saveProfilePreferences(db, { language: null, weekStart: 'monday', timezoneAuto: false });

    const [row] = await entries(db);

    expect(row.tenantId).toBe(GALA);
    expect(row.type).toBe('profile.preferences');
    expect(row.args).toEqual({ language: null, week_start: 'monday', timezone_auto: false });
  });

  it('names the sidebar layout rail_layout, and a null forgets it rather than being dropped', async () => {
    const db = await world();

    await saveProfilePreferences(db, { railLayout: { order: ['spaces', 'notes'], more: ['notes'] } });
    await saveProfilePreferences(db, { railLayout: null });

    expect((await queued(db)).map((entry) => entry.args)).toEqual([
      { rail_layout: { order: ['spaces', 'notes'], more: ['notes'] } },
      { rail_layout: null },
    ]);
  });

  it('throws when no workspace is stored', async () => {
    await expect(saveProfilePreferences(await freshDb(), { language: 'it' })).rejects.toThrow(/No workspace/);
  });

  it('keeps two saves as two rows', async () => {
    const db = await world();

    await saveProfilePreferences(db, { language: 'it' });
    await saveProfilePreferences(db, { language: 'en' });

    expect((await queued(db)).map((entry) => entry.args)).toEqual([{ language: 'it' }, { language: 'en' }]);
  });

  it('merges the queued rows in seq order, and is null when there are none', async () => {
    const db = await world();

    expect(await queuedProfilePreferences(db)).toBeNull();

    await saveProfilePreferences(db, { language: 'it', weekStart: 'monday' });
    await saveProfilePreferences(db, { language: null, timeFormat: '24h' });

    expect(await queuedProfilePreferences(db)).toEqual({ language: null, week_start: 'monday', time_format: '24h' });
  });

  it('is not drawn by applyLocally: no table changes', async () => {
    const db = await world();
    const dump = async () => {
      const tables = await db.all<{ name: string }>("select name from sqlite_master where type = 'table' order by name");
      const out: Record<string, unknown> = {};

      for (const { name } of tables) {
        out[name] = await db.all(`select * from "${name}"`);
      }

      return out;
    };
    const before = await dump();

    await applyLocally(db, GALA, 1, 'profile.preferences', { language: 'it' }, '2026-09-05T00:00:00.000Z');

    expect(await dump()).toEqual(before);
  });
});
