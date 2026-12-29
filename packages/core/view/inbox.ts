/**
 * The Inbox's other half: what happened to your work while you were away.
 *
 * ⚠️ THIS IS THE INTERIM, AND IT IS BUILT FROM WHAT THE MIRROR ALREADY HOLDS.
 * The real answer is the server's — it records `alerts`, `alert_batches` and a
 * per-task `activities` timeline — and none of that is in `SyncPage`, so no
 * device can draw it. Adding the bucket is recorded as capability follow-on 6
 * in `dev-docs/2026-09-21-client-ui-parity.md`. Until it exists, a tab called
 * Inbox that is permanently empty is the worse answer: `view/sync.ts` only
 * knows what THIS device failed to send, which on a healthy account is nothing.
 *
 * ⚠️ SO IT SAYS "CHANGED", NOT "ASSIGNED TO YOU", BECAUSE THAT IS WHAT IT CAN
 * SEE. A task carries `assigned_to` and `updated_at` and nothing that says WHEN
 * it became yours — any edit moves the same timestamp — so an item here means
 * "this is yours and it moved", which is true. Claiming a fresh assignment off
 * a column that cannot distinguish one from a retitle would be the client
 * inventing an event. A real assignment, a mention and an approval all arrive
 * with follow-on 6 and not before.
 *
 * ⚠️ AND THE COMMENTS ARE THE ONES ON YOUR OWN WORK. The mirror has no author
 * on a task, so "tasks I created" cannot be asked; `assigned_to` is the one
 * relationship it holds. A comment you wrote yourself is never news.
 *
 * ⚠️ TIMESTAMPS ARE PARSED, NEVER COMPARED AS TEXT — the same rule `drawer.ts`
 * states for a comment thread. The server sends Carbon's `+00:00` and this
 * device stamps its own rows with `toISOString()`'s `.000Z`; as strings those
 * two sort by spelling rather than by time.
 */

import type { Db } from '../store/db';
import { plain } from '../prose';
import { INBOX_MARK, readMark, storedActivityPeople, storedMe } from '../store/store';
import { speak } from './activity';

export type HappeningKind = 'changed' | 'comment';

export interface Happening {
  /** Stable per row, so a list can key on it. */
  key: string;
  kind: HappeningKind;
  tenantId: number;
  taskId: number;
  taskTitle: string;
  /** Milliseconds since the epoch — see the parsing rule above. */
  at: number;
  /** What a comment said, or null for a change. */
  said: string | null;
  /** Who left the comment, or who made the change; null when the mirror cannot say. */
  who: string | null;
  /** The server's own sentence for the latest change by somebody else, or null while the feed lags. */
  what: string | null;
  /** The task's space, by name. */
  space: string;
  /** The task's schedule, as `scheduleTask` and the When sheet read it. */
  dueDate: string | null;
  dueTime: string | null;
  durationMinutes: number | null;
}

/** Past this, a single screen is a list nobody reads to the end of. */
const MOST = 50;

function instant(iso: string | null): number {
  const at = iso === null ? Number.NaN : Date.parse(iso);

  return Number.isNaN(at) ? 0 : at;
}

/**
 * What has moved since `since`, newest first.
 *
 * ⚠️ A NULL MARK ANSWERS NOTHING, WHICH IS THE FIRST-RUN CASE. A device that
 * has never opened this screen has no "you have seen this far", and treating
 * that as the beginning of time would greet somebody with every task they hold
 * and every comment ever left on one. The screen writes the mark the first time
 * it is opened; the news starts from there.
 */
export async function happenings(db: Db, since: string | null, someone: string): Promise<Happening[]> {
  const mark = since === null ? Number.NaN : Date.parse(since);

  if (Number.isNaN(mark)) {
    return [];
  }

  // ⚠️ WITHOUT AN IDENTITY THERE IS NO "YOUR WORK". `GET /api/v1/people` is
  // swallowed by `sync()`, so this can be permanently absent rather than
  // momentarily — the same wall `view/mine.ts`'s assigned half meets.
  const me = await storedMe(db);

  if (me === null) {
    return [];
  }

  const items: Happening[] = [];

  type Due = { title: string; space: string; due_date: string | null; due_time: string | null; duration_minutes: number | null };
  const due = (row: Due) => ({
    space: row.space,
    dueDate: row.due_date,
    dueTime: row.due_time,
    durationMinutes: row.duration_minutes === null ? null : Number(row.duration_minutes),
  });
  const columns = 't.title, coalesce(s.name, \'\') as space, t.due_date, t.due_time, t.duration_minutes';
  const joins = ' left join spaces s on s.tenant_id = t.tenant_id and s.id = t.space_id';

  const mine = await db.all<Due & { tenant_id: number; id: number; updated_at: string | null }>(
    `select t.tenant_id, t.id, t.updated_at, ${columns} from tasks t${joins}`
    + ' where t.assigned_to = ? and t.completed_at is null',
    [me.id]
  );

  const changed = mine.filter((row) => instant(row.updated_at) > mark);

  // ⚠️ ONE READ, AND NO `at` COMPARISON IN SQL: the feed's `+00:00` and this
  // device's `.000Z` order by spelling as text. The mark is applied below, on
  // parsed instants. Comment events stay in the read so a change whose only
  // company is somebody's comment can be told apart from one the feed has not
  // yet described.
  const events = changed.length === 0 ? [] : await db.all<{ tenant_id: number; id: number; task_id: number; actor_id: number | null; type: string; at: string; text: string }>(
    'select tenant_id, id, task_id, actor_id, type, at, text from activity'
    + ' where (tenant_id, task_id) in (select json_extract(value, \'$[0]\'), json_extract(value, \'$[1]\') from json_each(?))',
    [JSON.stringify(changed.map((row) => [row.tenant_id, row.id]))]
  );
  const people = await storedActivityPeople(db);
  const seenBy = new Map<string, typeof events>();

  for (const event of events.filter((one) => instant(one.at) > mark).sort((a, b) => instant(b.at) - instant(a.at) || b.id - a.id)) {
    const key = `${event.tenant_id}:${event.task_id}`;

    seenBy.set(key, [...seenBy.get(key) ?? [], event]);
  }

  for (const row of changed) {
    const seen = seenBy.get(`${row.tenant_id}:${row.id}`) ?? [];
    // The newest thing SOMEBODY ELSE did that is not a comment — the same rule comments already follow.
    const theirs = seen.find((one) => one.type !== 'commented' && (one.actor_id === null || Number(one.actor_id) !== me.id));

    // Activity since the mark exists, and none of it is news to the reader.
    if (seen.length > 0 && theirs === undefined) {
      continue;
    }

    const who = theirs?.actor_id == null ? null : people.get(Number(theirs.actor_id)) ?? null;

    items.push({
      key: `changed:${row.tenant_id}:${row.id}`,
      kind: 'changed',
      tenantId: Number(row.tenant_id),
      taskId: Number(row.id),
      taskTitle: row.title,
      at: instant(row.updated_at),
      said: null,
      who,
      // The web draws actor, a space, then the text (`ActivityRow`); the server's sentence has no subject.
      what: theirs === undefined ? null : `${who ?? someone} ${speak(theirs.text, people, someone)}`,
      ...due(row),
    });
  }

  const spoken = await db.all<Due & {
    tenant_id: number; id: number; task_id: number; body: string;
    created_at: string | null; user_id: number | null; who: string | null;
  }>(
    `select c.tenant_id, c.id, c.task_id, c.body, c.created_at, c.user_id, p.name as who, ${columns}`
    + ' from comments c'
    + ' join tasks t on t.tenant_id = c.tenant_id and t.id = c.task_id'
    + joins
    + ' left join people p on p.tenant_id = c.tenant_id and p.id = c.user_id'
    + ' where t.assigned_to = ?',
    [me.id]
  );

  // A comment's `<@id>` reads as the person's name (`Prose`'s own map), never the parser's placeholder.
  const named = new Map((await db.all<{ id: number; name: string }>('select distinct id, name from people')).map((one) => [Number(one.id), one.name]));
  named.set(me.id, me.name);

  for (const row of spoken) {
    // A line you wrote yourself is not news, and an unattributed one is the
    // device's own unsent draft — see `drawer.ts` on negative ids.
    if (row.user_id === null || Number(row.user_id) === me.id) {
      continue;
    }

    const at = instant(row.created_at);

    if (at > mark) {
      items.push({
        key: `comment:${row.tenant_id}:${row.id}`,
        kind: 'comment',
        tenantId: Number(row.tenant_id),
        taskId: Number(row.task_id),
        taskTitle: row.title,
        at,
        said: plain(row.body, (id) => `@${named.get(id) ?? someone}`),
        who: row.who,
        what: null,
        ...due(row),
      });
    }
  }

  return items.sort((a, b) => b.at - a.at).slice(0, MOST);
}

/**
 * The same list, against this device's own mark.
 *
 * ⚠️ ONE READER OF THE MARK, SO THE BADGE AND THE SCREEN CANNOT DISAGREE. The
 * rail draws a dot from this and the Inbox draws the rows from it; two callers
 * each fetching the mark for themselves is how a tab ends up lit over an empty
 * screen.
 */
export async function inboxNews(db: Db, someone: string): Promise<Happening[]> {
  return happenings(db, await readMark(db, INBOX_MARK), someone);
}
