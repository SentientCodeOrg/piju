import { describe, expect, it } from 'vitest';
import { openDb } from '../db';
import { SCHEMA_VERSION, migrate } from '../schema';
import { freshDb, nodeDriver } from '../node';

/** Undo what V29 (and V30–V42 after it) added, so a file can be re-stamped below it. */
async function windBack29(db: ReturnType<typeof openDb>): Promise<void> {
  await db.run('alter table people drop column avatar');
  await db.run('alter table people drop column spaces');
  await db.run('alter table saved_views drop column mode');
  await db.run('alter table appearance drop column high_contrast');
  await db.run('alter table appearance_unsent drop column high_contrast');
  for (const column of ['density', 'mute_colours', 'reduce_motion', 'text_size', 'pure_black', 'postit_colour']) {
    await db.run(`alter table appearance drop column ${column}`);
    await db.run(`alter table appearance_unsent drop column ${column}`);
  }
  await db.run('alter table notes drop column postit_colour');
  await db.run('alter table note_folders drop column published');
  await db.run('alter table notes drop column journal_day');
  await db.run('alter table comments drop column personal');
  await db.run('alter table notes drop column updated_by');
  for (const table of ['activity', 'activity_seen', 'compose_prefs', 'activity_people']) await db.run(`drop table ${table}`);
}

/** Undo what V23 (and V24, V25, V26 after it) added, so a file can be re-stamped below it. */
async function windBack23(db: ReturnType<typeof openDb>): Promise<void> {
  await windBack29(db);
  // V28's table, then V27's table and columns.
  await db.run('drop table habits');
    await db.run('drop table saved_views');
  await db.run('alter table tasks drop column created_at');
  await db.run('alter table tasks drop column created_by');
  // Then V26's.
  await db.run('drop table time_entries');
  await db.run('alter table tasks drop column recurrence');
  await db.run('alter table tasks drop column approval_status');
  // V25's section columns.
  for (const column of ['wip_limit', 'color', 'description']) await db.run(`alter table sections drop column ${column}`);
  await db.run('alter table workspaces drop column image');
  await db.run('alter table attachments drop column comment_id');
}

/** Undo what V19 added (and V23 after it), so a file can be re-stamped below it. */
async function windBack19(db: ReturnType<typeof openDb>): Promise<void> {
  await windBack23(db);
  await db.run('drop table space_roles');
  await db.run('alter table comments drop column reactions');
}

describe('the schema', () => {
  it('puts every table there and stamps the version', async () => {
    const db = await freshDb();

    const tables = await db.all<{ name: string }>(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name"
    );

    expect(tables.map((row) => row.name)).toEqual([
      'activity', 'activity_people', 'activity_seen', 'appearance', 'appearance_unsent', 'attachments', 'calendar_feed', 'comments',
      'compose_prefs', 'cursors', 'day_priorities', 'dead', 'dependencies', 'field_definitions', 'field_values', 'focus_prefs',
      'focus_run', 'followers', 'habits', 'history_ranges', 'home_cards', 'home_folds', 'identity',
      'label_links', 'labels', 'links', 'local_task_trash', 'marks', 'mine_flags', 'mine_label_task', 'mine_links', 'my_reminders', 'note_folders', 'note_labels', 'note_templates', 'notes', 'people',
      'pins', 'queue', 'saved_views', 'searches',
      'sections', 'space_roles', 'spaces', 'tasks', 'time_blocks', 'time_entries', 'week_intentions', 'workspaces',
    ]);

    const version = await db.get<{ user_version: number }>('pragma user_version');

    expect(Number(version?.user_version)).toBe(SCHEMA_VERSION);
  });

  /**
   * ⚠️ EVERY STEP, NOT ONLY THE LAST ONE. A device that has been paired since
   * Phase 3 arrives at 1, one paired last week at 2, and one from yesterday at
   * 3 — and each must end up with the same schema. The bug this pins was
   * exactly a version whose DDL changed after it had run: `user_version` said
   * 3, so the branch was skipped, and the table added to it was never created.
   */
  it('brings a file forward from every version it could be at', async () => {
    for (let from = 1; from < SCHEMA_VERSION; from += 1) {
      const db = openDb(nodeDriver());

      await migrate(db);

      // Wind it back to `from`: drop what every later version added.
      const later: Record<number, string[]> = {
        2: ['workspaces'], 3: ['label_links'], 4: ['pins'], 5: ['people', 'identity'],
        6: ['notes', 'note_folders', 'attachments'], 7: ['comments'], 8: ['appearance'], 9: ['searches'],
        10: ['appearance_unsent'], 11: ['history_ranges'], 12: ['home_folds'],
        14: ['dependencies'], 15: ['time_blocks'], 18: ['home_cards'], 19: ['space_roles'],
        20: ['focus_prefs', 'focus_run'],
        21: ['mine_links', 'mine_label_task', 'field_definitions', 'field_values'],
        22: ['followers'],
        26: ['time_entries'],
        27: ['saved_views'],
        28: ['habits'],
        29: ['activity', 'activity_seen', 'compose_prefs', 'activity_people'],
        36: ['my_reminders'],
        39: ['local_task_trash'],
        40: ['calendar_feed'],
        42: ['note_labels'],
        44: ['note_templates'],
        46: ['mine_flags'],
        47: ['day_priorities', 'week_intentions'],
      };

      // ⚠️ AND WHAT A LATER VERSION ADDED TO AN EXISTING TABLE. V13 is the
      // first `alter table` in this schema, so winding back is no longer
      // "drop the tables it made": leave the columns on and the `from < 13`
      // branch throws `duplicate column name` against a file it is supposed
      // to be able to upgrade.
      const laterColumns: Record<number, [string, string][]> = {
        13: [['spaces', 'is_personal_mine'], ['links', 'is_listed']],
        16: [['attachments', 'viewer_can_delete']],
        19: [['comments', 'reactions']],
        23: [['attachments', 'comment_id']],
        24: [['workspaces', 'image']],
        25: [['sections', 'wip_limit'], ['sections', 'color'], ['sections', 'description']],
        26: [['tasks', 'recurrence'], ['tasks', 'approval_status']],
        27: [['tasks', 'created_at'], ['tasks', 'created_by']],
        30: [['saved_views', 'mode']],
        31: [['people', 'avatar']],
        32: [['appearance', 'high_contrast'], ['appearance_unsent', 'high_contrast']],
        33: [
          ['appearance', 'density'], ['appearance', 'mute_colours'], ['appearance', 'reduce_motion'], ['appearance', 'text_size'],
          ['appearance_unsent', 'density'], ['appearance_unsent', 'mute_colours'],
          ['appearance_unsent', 'reduce_motion'], ['appearance_unsent', 'text_size'],
        ],
        34: [['appearance', 'pure_black'], ['appearance_unsent', 'pure_black']],
        35: [['notes', 'postit_colour'], ['appearance', 'postit_colour'], ['appearance_unsent', 'postit_colour']],
        37: [['people', 'spaces']],
        41: [['note_folders', 'published']],
        42: [['notes', 'updated_by']],
        48: [['notes', 'journal_day']],
        49: [['comments', 'personal']],
      };

      for (let at = from + 1; at <= SCHEMA_VERSION; at += 1) {
        for (const table of later[at] ?? []) {
          // ⚠️ A TRIGGER OUTLIVES THE TABLE IT WRITES TO, and SQLite re-parses the
          // schema on the next `drop column` — V39's trigger names `local_task_trash`.
          await db.run('drop trigger if exists local_task_trash_queue_deleted');
          await db.run(`drop table ${table}`);
        }

        for (const [table, column] of laterColumns[at] ?? []) {
          // ⚠️ THE TABLE MAY ALREADY BE GONE. A column added by V15 sits on a
          // table V6 made, so winding back past 6 drops the table first and the
          // column with it — `attachments` is the first pair where the two
          // lists overlap, and dropping a column from a table that is not there
          // is an error rather than a no-op.
          const [held] = await db.all<{ n: number }>(
            "select count(*) as n from sqlite_master where type = 'table' and name = ?",
            [table]
          );

          if (Number(held?.n ?? 0) > 0) {
            await db.run(`alter table ${table} drop column ${column}`);
          }
        }
      }

      await db.exec(`pragma user_version = ${from}`);

      expect(await migrate(db)).toBe(SCHEMA_VERSION);

      const tables = await db.all<{ name: string }>(
        "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name"
      );

      expect(tables.map((row) => row.name), `from version ${from}`).toEqual([
        'activity', 'activity_people', 'activity_seen', 'appearance', 'appearance_unsent', 'attachments', 'calendar_feed', 'comments',
        'compose_prefs', 'cursors', 'day_priorities', 'dead', 'dependencies', 'field_definitions', 'field_values', 'focus_prefs',
        'focus_run', 'followers', 'habits', 'history_ranges', 'home_cards', 'home_folds', 'identity',
        'label_links', 'labels', 'links', 'local_task_trash', 'marks', 'mine_flags', 'mine_label_task', 'mine_links', 'my_reminders', 'note_folders', 'note_labels', 'note_templates', 'notes', 'people',
        'pins', 'queue', 'saved_views', 'searches',
        'sections', 'space_roles', 'spaces', 'tasks', 'time_blocks', 'time_entries', 'week_intentions', 'workspaces',
      ]);
    }
  });

  it('brings a version 1 file forward rather than starting again', async () => {
    // ⚠️ THE UPGRADE PATH IS THE ONE NOBODY EXERCISES BY ACCIDENT. Every test
    // above opens an empty file, where "migrate" and "create the schema" are
    // the same statement; a phone that has been paired since Phase 3 opens a
    // file at version 1 with a queue in it, and that is the only case where
    // the `from < 2` branch runs at all.
    const db = openDb(nodeDriver());

    await migrate(db);
    await windBack29(db);
    await db.run('drop table workspaces');
    await db.run('drop table label_links');
    await db.run('drop table pins');
    await db.run('drop table people');
    await db.run('drop table identity');
    await db.run('drop table notes');
    await db.run('drop table note_folders');
    await db.run('drop table attachments');
    await db.run('drop table comments');
    await db.run('drop table appearance');
    await db.run('drop table searches');
    await db.run('drop table appearance_unsent');
    await db.run('drop table history_ranges');
    await db.run('drop table home_folds');
    await db.run('drop table dependencies');
    await db.run('drop table time_blocks');
    await db.run('drop table home_cards');
    await db.run('drop table space_roles');
    await db.run('drop table time_entries');
    await db.run('drop table habits');
    await db.run('drop table saved_views');
    await db.run('alter table tasks drop column created_at');
    await db.run('alter table tasks drop column created_by');
    await db.run('alter table spaces drop column is_personal_mine');
    await db.run('alter table links drop column is_listed');
    for (const column of ['wip_limit', 'color', 'description']) await db.run(`alter table sections drop column ${column}`);
    await db.run('alter table tasks drop column recurrence');
    await db.run('alter table tasks drop column approval_status');
    await db.exec('pragma user_version = 1');
    await db.run('insert into cursors (tenant_id, cursor, pulled_at) values (?,?,?)', [7, 'c', 1]);

    expect(await migrate(db)).toBe(SCHEMA_VERSION);

    const kept = await db.get<{ n: number }>('select count(*) as n from cursors');
    const made = await db.all<{ name: string }>(
      "select name from sqlite_master where type = 'table'"
      + " and name in ('workspaces', 'label_links', 'pins', 'people', 'identity',"
      + " 'notes', 'note_folders', 'attachments', 'comments', 'appearance', 'searches', 'appearance_unsent',"
      + " 'history_ranges', 'home_folds', 'dependencies', 'time_blocks', 'marks', 'home_cards', 'space_roles', 'time_entries',"
      + " 'saved_views')"
    );

    // ⚠️ ZERO, AND THAT IS V19 RATHER THAN A LOST FILE: its block empties
    // `cursors` so the next sync of every workspace is one full pull.
    expect(Number(kept?.n)).toBe(0);
    expect(made).toHaveLength(21);

    // ⚠️ AND THE COLUMNS V13 ADDS, which no table listing can see. A version
    // that only alters is invisible to the assertion above: it would pass with
    // the `from < 13` branch deleted.
    const columns = async (table: string) =>
      (await db.all<{ name: string }>(`pragma table_info(${table})`)).map((row) => row.name);

    expect(await columns('spaces')).toContain('is_personal_mine');
    expect(await columns('links')).toContain('is_listed');
    expect(await columns('attachments')).toContain('viewer_can_delete');
    expect(await columns('tasks')).toEqual(expect.arrayContaining(['created_at', 'created_by']));
  });

  /**
   * ⚠️ A VERSION NUMBER THAT ALREADY RAN CANNOT BE GIVEN MORE WORK, and the
   * two tests below are the pair that pins it. `viewer_can_delete` was briefly
   * folded into V15 by a merge, after V15 had already shipped as `time_blocks`
   * alone — so a device that migrated under the first V15 is stamped 15, skips
   * the branch forever and never receives the column. The sweep above cannot
   * see this: it winds a database back by DROPPING what later versions added,
   * so it only ever builds the shapes the CURRENT file would produce, never
   * the shape a previous edition of a version left behind.
   */
  it('gives the flag to a file stamped 15 by the edition that lacked it', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    // Exactly what the first V15 left: time_blocks on, the column never added.
    await db.run('alter table attachments drop column viewer_can_delete');
    await windBack19(db);
    await db.exec('pragma user_version = 15');

    expect(await migrate(db)).toBe(SCHEMA_VERSION);

    const columns = (await db.all<{ name: string }>('pragma table_info(attachments)')).map((row) => row.name);

    expect(columns).toContain('viewer_can_delete');
  });

  // And the other shape stamped 15 — the merged edition, which already has the
  // column. A bare `alter table` throws `duplicate column name` here, and the
  // whole migration is one transaction, so that is a file that never opens again.
  it('leaves a file stamped 15 that already carries the flag alone', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    await windBack19(db);
    await db.exec('pragma user_version = 15');

    await expect(migrate(db)).resolves.toBe(SCHEMA_VERSION);

    const columns = (await db.all<{ name: string }>('pragma table_info(attachments)')).map((row) => row.name);

    expect(columns.filter((name) => name === 'viewer_can_delete')).toHaveLength(1);
  });

  /**
   * ⚠️ V19 ALTERS `comments`, SO A PHONE AT 18 WITH A THREAD IS THE CASE THAT
   * MATTERS: the lines must survive, their reactions must be NULL ("the server
   * has not said") rather than '[]', and every cursor must go so the next
   * sync is one full pull that brings the reactions down.
   */
  it('brings an 18 forward keeping every comment, reactions unknown, and one full pull owed', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    await windBack19(db);
    await db.exec('pragma user_version = 18');
    await db.run("insert into comments (tenant_id, id, task_id, user_id, body) values (1, 5, 7, 2, 'kept')");
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");

    expect(await migrate(db)).toBe(SCHEMA_VERSION);

    expect(await db.all('select id, body, reactions from comments')).toEqual([{ id: 5, body: 'kept', reactions: null }]);
    expect(await db.all('select * from cursors')).toEqual([]);
    expect(await db.all('select * from space_roles')).toEqual([]);
  });

  /**
   * ⚠️ V20 ONLY ADDS TWO TABLES, SO A 19 KEEPS EVERYTHING — its rows and its
   * cursors (no full pull is owed: the field is whole-value on every pull) —
   * and gains the prefs row's defaults and the one-row run.
   */
  it('brings a 19 forward keeping its data and its cursors, with the focus tables empty', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    await db.run('drop table focus_prefs');
    await db.run('drop table focus_run');
    await windBack23(db);
    await db.exec('pragma user_version = 19');
    await db.run("insert into comments (tenant_id, id, task_id, user_id, body) values (1, 5, 7, 2, 'kept')");
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");

    expect(await migrate(db)).toBe(SCHEMA_VERSION);

    expect(await db.all('select id, body from comments')).toEqual([{ id: 5, body: 'kept' }]);
    // V20 keeps them; V25, further on, owes one full pull.
    expect(await db.all('select cursor from cursors')).toEqual([]);
    expect(await db.all('select * from focus_run')).toEqual([]);

    await db.run('insert into focus_prefs (tenant_id) values (1)');
    expect(await db.get('select * from focus_prefs')).toEqual({
      tenant_id: 1, focus_minutes: 25, break_minutes: 5, log_time: 0, chosen: 0,
      default_focus_minutes: 25, default_break_minutes: 5,
    });

    // One row, and the check says so.
    const row = "(?, 1, 7, 't', 25, 5, 0, 1, 2)";
    await db.run(`insert into focus_run (id, tenant_id, task_id, client_token, minutes, break_minutes, started_at, focus_ends_at, break_ends_at) values ${row}`, [1]);
    await expect(db.run(`insert into focus_run (id, tenant_id, task_id, client_token, minutes, break_minutes, started_at, focus_ends_at, break_ends_at) values ${row}`, [2])).rejects.toThrow();
  });

  /**
   * ⚠️ V21 ONLY ADDS TABLES, SO A 20 — THE PHONE IN THE FIELD — KEEPS
   * EVERYTHING: its rows, its queue and its cursors (the arrangement is a
   * whole set on every default pull, so no full pull is owed).
   */
  it('brings a 20 forward keeping its data, its queue and its cursors, with the new tables empty', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    for (const table of ['mine_links', 'mine_label_task', 'field_definitions', 'field_values']) {
      await db.run(`drop table ${table}`);
    }
    await windBack23(db);
    await db.exec('pragma user_version = 20');
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (1, 7, 3, 'kept', 'task', 'medium')");
    await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{\"task_id\":7}', 1)");
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");
    await db.run('insert into focus_prefs (tenant_id) values (1)');

    expect(await migrate(db)).toBe(SCHEMA_VERSION);

    expect(await db.all('select id, title from tasks')).toEqual([{ id: 7, title: 'kept' }]);
    expect(await db.all('select type from queue')).toEqual([{ type: 'task.complete' }]);
    // V21 keeps them; V25, further on, owes one full pull.
    expect(await db.all('select cursor from cursors')).toEqual([]);
    expect(await db.all('select tenant_id from focus_prefs')).toEqual([{ tenant_id: 1 }]);
    for (const table of ['mine_links', 'mine_label_task', 'field_definitions', 'field_values']) {
      expect(await db.all(`select * from ${table}`)).toEqual([]);
    }
  });

  /** V25 alters `sections`, which arrive by row mtime: the rows stay, the new columns are unknown, one full pull is owed. */
  it('brings a 24 forward keeping its sections and its queue, and dropping its cursors', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    await windBack29(db);
    for (const column of ['wip_limit', 'color', 'description']) await db.run(`alter table sections drop column ${column}`);
    await db.run('drop table time_entries');
    await db.run('alter table tasks drop column recurrence');
    await db.run('alter table tasks drop column approval_status');
    await db.run('drop table habits');
    await db.run('drop table saved_views');
    await db.run('alter table tasks drop column created_at');
    await db.run('alter table tasks drop column created_by');
    await db.exec('pragma user_version = 24');
    await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (1, 4, 3, 'Doing', 'i', 0)");
    await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{\"task_id\":7}', 1)");
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");

    expect(await migrate(db)).toBe(SCHEMA_VERSION);

    expect(await db.all('select id, name, wip_limit, color, description from sections'))
      .toEqual([{ id: 4, name: 'Doing', wip_limit: null, color: null, description: null }]);
    expect(await db.all('select type from queue')).toEqual([{ type: 'task.complete' }]);
    expect(await db.all('select cursor from cursors')).toEqual([]);
  });

  /** V28 starts storing `habits`, a key a 27 ignored: one full pull is owed. */
  it('brings a 27 forward with a habits table and no cursors', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    await windBack29(db);
    await db.run('drop table habits');
    await db.exec('pragma user_version = 27');
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await db.all('select * from habits')).toEqual([]);
    expect(await db.all('select cursor from cursors')).toEqual([]);
  });

  /** V29 adds the activity record and Plan's defaults: a 28 keeps its rows and queue, and owes one full pull. */
  it('brings a 28 forward keeping its data and its queue, with the activity tables empty and no cursors', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    await windBack29(db);
    await db.exec('pragma user_version = 28');
    await db.run("insert into tasks (tenant_id, id, space_id, title, type, priority) values (1, 7, 3, 'kept', 'task', 'medium')");
    await db.run(`insert into habits (tenant_id, id, position, data) values (1, 2, 0, '{}')`);
    await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{\"task_id\":7}', 1)");
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");

    expect(await migrate(db)).toBe(SCHEMA_VERSION);

    expect(await db.all('select id, title from tasks')).toEqual([{ id: 7, title: 'kept' }]);
    expect(await db.all('select id from habits')).toEqual([{ id: 2 }]);
    expect(await db.all('select type from queue')).toEqual([{ type: 'task.complete' }]);
    expect(await db.all('select cursor from cursors')).toEqual([]);
    for (const table of ['activity', 'activity_seen', 'compose_prefs', 'activity_people']) {
      expect(await db.all(`select * from ${table}`)).toEqual([]);
    }

    // The two single-row tables hold one row, and the check says so.
    await db.run("insert into activity_seen (id, at) values (1, 'x')");
    await expect(db.run("insert into activity_seen (id, at) values (2, 'y')")).rejects.toThrow();
    await expect(db.run('insert into compose_prefs (id) values (2)')).rejects.toThrow();
  });

  /** V30 adds `saved_views.mode` and KEEPS the cursors: the whole set comes again on the next pull anyway. */
  it('brings a 29 forward with a mode column and its cursors intact', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    await db.run('alter table saved_views drop column mode');
    await db.run('alter table people drop column avatar');
    await db.run('alter table people drop column spaces');
    await db.run('alter table appearance drop column high_contrast');
    await db.run('alter table appearance_unsent drop column high_contrast');
    for (const column of ['density', 'mute_colours', 'reduce_motion', 'text_size', 'pure_black', 'postit_colour']) {
      await db.run(`alter table appearance drop column ${column}`);
      await db.run(`alter table appearance_unsent drop column ${column}`);
    }
    await db.run('alter table notes drop column postit_colour');
    await db.run('alter table note_folders drop column published');
    await db.run('alter table notes drop column journal_day');
    await db.run('alter table comments drop column personal');
    await db.run('alter table notes drop column updated_by');
    await db.exec('pragma user_version = 29');
    await db.run("insert into saved_views (tenant_id, id, space_id, name, view, state) values (1, 5, 3, 'Mine', 'calendar', '')");
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await db.all('select id, mode from saved_views')).toEqual([{ id: 5, mode: null }]);
    // V30 kept them; V35 (a note's colour, pulled earlier without it) is what resets them.
    expect(await db.all('select cursor from cursors')).toEqual([]);
  });

  /** V35: a note's own post-it colour and the reader's default; notes pulled before it are pulled again. */
  it('brings a 34 forward with the post-it colour columns, and every workspace pulled afresh', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    for (const table of ['notes', 'appearance', 'appearance_unsent']) await db.run(`alter table ${table} drop column postit_colour`);
    await db.run('alter table people drop column spaces');
    await db.run('alter table note_folders drop column published');
    await db.run('alter table notes drop column journal_day');
    await db.run('alter table comments drop column personal');
    await db.run('alter table notes drop column updated_by');
    await db.exec('pragma user_version = 34');
    await db.run("insert into appearance (who, theme, accent) values (1, 'dark', 'teal')");
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await db.all('select theme, postit_colour from appearance')).toEqual([{ theme: 'dark', postit_colour: 'yellow' }]);
    expect(await db.all('select cursor from cursors')).toEqual([]);
    await db.run("insert into notes (tenant_id, id, space_id, title, rank) values (1, 9, 3, 'N', '')");
    expect(await db.all('select postit_colour from notes')).toEqual([{ postit_colour: null }]);
  });

  /** V38: `idx_tasks_parent`, for `withOpenSubtasks()`. An index changes no row's shape, so no cursor drop. */
  it('brings a 37 forward with the parent-task index, and its cursors intact', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    await db.run('drop index idx_tasks_parent');
    await db.run('alter table note_folders drop column published');
    await db.run('alter table notes drop column journal_day');
    await db.run('alter table comments drop column personal');
    await db.run('alter table notes drop column updated_by');
    await db.exec('pragma user_version = 37');
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    // V42 drops them, as V35 did before it.
    expect(await db.all('select cursor from cursors')).toEqual([]);
    const index = await db.all<{ name: string }>("select name from sqlite_master where type = 'index' and name = 'idx_tasks_parent'");
    expect(index).toHaveLength(1);
  });

  /** V48: `notes.journal_day`. A note already held was pulled without it, so every workspace is pulled afresh. */
  it('brings a 47 forward with the journal day column, and every workspace pulled afresh', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    await db.run('alter table notes drop column journal_day');
    await db.run('alter table comments drop column personal');
    await db.exec('pragma user_version = 47');
    await db.run("insert into notes (tenant_id, id, space_id, title, rank) values (1, 9, 3, 'Held', '')");
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await db.all('select cursor from cursors')).toEqual([]);
    expect(await db.all('select title, journal_day from notes')).toEqual([{ title: 'Held', journal_day: null }]);
    await db.run("update notes set journal_day = '2026-10-29' where id = 9");
    expect(await db.all('select journal_day from notes')).toEqual([{ journal_day: '2026-10-29' }]);
  });

  /** V49: `comments.personal`. A note written before this device updated was pulled without its flag. */
  it('brings a 48 forward with the personal-note column, and every workspace pulled afresh', async () => {
    const db = openDb(nodeDriver());

    await migrate(db);
    await db.run('alter table comments drop column personal');
    await db.exec('pragma user_version = 48');
    await db.run("insert into comments (tenant_id, id, task_id, body) values (1, 5, 2, 'Held')");
    await db.run("insert into cursors (tenant_id, cursor, pulled_at) values (1, 'c', 1)");

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await db.all('select cursor from cursors')).toEqual([]);
    expect(await db.all('select body, personal from comments')).toEqual([{ body: 'Held', personal: null }]);
  });

  it('is safe to run again', async () => {
    const db = openDb(nodeDriver());

    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
  });

  it('decides its version inside the transaction that acts on it', async () => {
    const db = openDb(nodeDriver());

    // ⚠️ THE VERSION USED TO BE READ BEFORE `db.tx`, so two callers both saw 0
    // and both ran the schema — the second against a database that already had
    // it, which threw on a perfectly healthy file. Serialised by the connection
    // now, the second reads 1 INSIDE its own transaction and returns early.
    const [a, b] = await Promise.all([migrate(db), migrate(db)]);

    expect(a).toBe(SCHEMA_VERSION);
    expect(b).toBe(SCHEMA_VERSION);

    const tables = await db.all<{ name: string }>(
      "select name from sqlite_master where type = 'table' and name = 'cursors'"
    );

    expect(tables).toHaveLength(1);

    // ⚠️ THE TWO-PROCESS CASE IS NOT TESTED HERE AND CANNOT BE. `node:sqlite`
    // is synchronous, so a second connection's blocking `BEGIN IMMEDIATE` holds
    // the only JS thread and the first can never reach its COMMIT — the test
    // deadlocks rather than proving anything. On a device `expo-sqlite` is
    // async and waits properly; `crash.test.ts` is where two real processes
    // meet this file.
  });

  it('never reuses a queue seq, which is what a local id leans on', async () => {
    const db = await freshDb();

    await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{}', 0)");
    await db.run('delete from queue');
    await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{}', 0)");

    const row = await db.get<{ seq: number }>('select seq from queue');

    // A plain integer primary key would hand out 1 again here, aliasing a new
    // write onto a finished one — and onto the local id it minted.
    expect(Number(row?.seq)).toBe(2);
  });
});

describe('the transaction', () => {
  it('rolls back everything a failed unit of work wrote', async () => {
    const db = await freshDb();

    await expect(
      db.tx(async () => {
        await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{}', 0)");

        throw new Error('no');
      })
    ).rejects.toThrow('no');

    expect(await db.all('select * from queue')).toHaveLength(0);
  });

  it('refuses a second transaction opened from inside one', async () => {
    const db = await freshDb();

    // ⚠️ IT USED TO OPEN A SAVEPOINT HERE, which is right for a call NESTED in
    // the work and silently wrong for a second, unrelated caller that merely
    // overlapped it — and nothing in JavaScript can tell those apart. A screen
    // writing while a sync runs is the second, and its write would have been
    // committed or rolled back by whatever the sync decided.
    await expect(
      db.tx(async () => {
        await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{}', 0)");

        await db.tx(async () => undefined);
      })
    ).rejects.toThrow(/already open/);

    // And the outer one rolled back, so nothing half-written survives.
    expect(await db.all('select * from queue')).toHaveLength(0);
  });

  it('serialises overlapping transactions instead of interleaving them', async () => {
    const db = await freshDb();
    const order: string[] = [];

    const first = db.tx(async () => {
      order.push('first in');
      await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{}', 0)");
      order.push('first out');
    });

    // Started before the first has settled — two callers, one connection.
    const second = db.tx(async () => {
      order.push('second in');
      await db.run("insert into queue (tenant_id, type, args, at) values (2, 'task.reopen', '{}', 0)");
      order.push('second out');
    });

    await Promise.all([first, second]);

    expect(order).toEqual(['first in', 'first out', 'second in', 'second out']);
    expect(await db.all('select * from queue')).toHaveLength(2);
  });

  it('lets the queue keep moving after one transaction fails', async () => {
    const db = await freshDb();

    const failing = db.tx(async () => {
      throw new Error('no');
    });
    const following = db.tx(async () => {
      await db.run("insert into queue (tenant_id, type, args, at) values (1, 'task.complete', '{}', 0)");
    });

    await expect(failing).rejects.toThrow('no');
    // ⚠️ THE CHAIN ITSELF MUST NOT REJECT, or one failed write would reject
    // every write queued behind it.
    await expect(following).resolves.toBeUndefined();
    expect(await db.all('select * from queue')).toHaveLength(1);
  });
});
