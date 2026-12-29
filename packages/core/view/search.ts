/**
 * Finding a task by typing part of its name, and narrowing what comes back.
 *
 * ⚠️ IT SEARCHES THE STORE, NOT THE SERVER, AND THAT IS THE WHOLE POINT. The
 * fastest route to a task somebody can already name is a keyboard, and a search
 * that needed signal would be a search that fails on a train — where a phone is
 * most often used. It searches the tasks this device has pulled.
 *
 * ⚠️ AND IT LOOKS AT THE TITLE AND THE DESCRIPTION, WHICH IS WHERE PEOPLE PUT
 * THE WORD THEY WILL LATER SEARCH FOR. Not the board name, not the workspace:
 * those narrow a list somebody is already looking at, and folding them in here
 * would make "Gala" return sixty tasks that merely live together.
 *
 * This projection searches tasks only; searchContent.ts provides the separate
 * local note and attachment-metadata projections using the same filter rules.
 *
 * ⚠️ ~~**Assignee**~~ IS HERE NOW, AND IT IS WORTH SAYING WHAT CHANGED. The
 * feed still sends `assigned_to` as a bare user id — that is right, because a
 * name changes without the task changing — and what was missing was anywhere to
 * resolve it: no `/me`, no directory, so "mine" had no left-hand side and could
 * not be computed at all rather than being computed badly. `GET /api/v1/people`
 * closed it, and `people` / `identity` in the store are where the answer lives.
 *
 * ⚠️ AND THE ASSIGNEE CHIPS ARE OFFERED WHATEVER BOARD IS CHOSEN, WHICH LABELS
 * ARE NOT. The trap does not repeat: a person is one `users` row across every
 * workspace and every board, so two boards' "Marta" is one Marta — where two
 * boards' "Urgent" is two rows with two colours. Narrowing the list to a chosen
 * board is still worth doing, because it is shorter and every name in it can
 * actually hold that board's work; merging them would not be WRONG the way
 * merging labels is.
 */

import type { Db } from '../store/db';
import { storedMe, storedPeople } from '../store/store';
import type { PersonRow } from '../wire/types';
import { addDays } from '../when/day';
import { byWhen, cardsWhereEditable, pendingKeys, type Card } from './cards';
import { visibleTaskClause } from './homeCards';
import { fold } from '../prose/fold';

/** `tenantId:id` pairs as ONE bound JSON array — `mine.ts`'s own shape. */
const PAIRS_IN = `(select json_extract(value, '$[0]'), json_extract(value, '$[1]') from json_each(?))`;

/**
 * ⚠️ A CAP, AND A LOW ONE. This runs on every keystroke against a store that
 * may hold thousands of rows; a phone drawing two hundred cards nobody will
 * scroll to is a phone that feels slow while typing, which is the one place a
 * search must not.
 */
export const MAX_RESULTS = 40;

/** The fewest characters worth looking for. */
export const MIN_QUERY = 2;

/** `tasks.type` — the three kinds the feed actually distinguishes. */
export const KINDS = ['task', 'milestone', 'approval'] as const;

export interface Filters {
  /** One of {@link KINDS}, or null for all of them. */
  kind?: string | null;
  spaceId?: number | null;
  /**
   * The workspace `spaceId` belongs to. Space ids are per tenant, so a host that
   * knows the tenant (a space's own search) sets it and a same-id board in
   * another workspace cannot match; a cross-workspace picker leaves it unset.
   */
  spaceTenantId?: number | null;
  /** Only ever meaningful with a space — see {@link facets}. */
  labelId?: number | null;
  /** null draws both; false draws only what is open. */
  done?: boolean | null;
  /**
   * A person's id, or {@link UNASSIGNED} for "nobody has it".
   *
   * ⚠️ `null` AND {@link UNASSIGNED} ARE DIFFERENT QUESTIONS, exactly as absent
   * and null are in a `base` map. `null` is "do not filter by who"; UNASSIGNED
   * is "only the ones nobody is holding", which is the second most useful thing
   * a triage screen can ask and cannot be spelled with an id.
   */
  assigneeId?: number | null;
  /** One of `Task::PRIORITIES` — `MineNarrow.priority`'s own field, mirrored here. */
  priority?: string | null;
  /**
   * The same two quick windows `MineNarrow.due` offers, answerable from a
   * card's own `dueDate` with no query. Needs `today` — see {@link taskFilterSql}.
   */
  due?: 'overdue' | 'week' | null;
}

/**
 * "Nobody has it" as an assignee filter.
 *
 * ⚠️ A NEGATIVE, WHICH CANNOT COLLIDE WITH A REAL ID. `users.id` is a bigint
 * identity starting at 1, so no person can ever be numbered -1 — the same trick
 * `apply.ts` uses for a locally minted task, and for the same reason: a
 * sentinel that shares a value space with real data is a bug waiting for the
 * row that hits it.
 */
export const UNASSIGNED = -1;

export interface Search {
  query: string;
  /** True when the query is too short AND nothing is being filtered on. */
  waiting: boolean;
  results: Card[];
  /** More matched than are drawn — say so rather than implying that is all. */
  capped: boolean;
}

export interface SpaceFacet {
  tenantId: number;
  spaceId: number;
  name: string;
  workspaceName: string | null;
}

export interface LabelFacet {
  id: number;
  name: string;
  color: string | null;
}

export interface PersonFacet {
  id: number;
  name: string;
  initials: string;
  /** The reader. Drawn first and named "Me", because it is the chip people want. */
  isMe: boolean;
}

export interface Facets {
  spaces: SpaceFacet[];
  /**
   * The labels worth offering.
   *
   * ⚠️ A LABEL BELONGS TO A SPACE, AND THAT IS THE TRAP. `labels.space_id` is
   * nullable — null means workspace-wide — so three boards may each hold an
   * "Urgent" that is a different row with a different colour. A flat list of
   * every label in the account would merge them under one chip and quietly
   * filter on whichever id happened to be first. So: no space chosen, every
   * visible board's own labels plus the shared labels of those boards'
   * workspaces; a space chosen, that space's labels plus its workspace's own.
   */
  labels: LabelFacet[];
  /**
   * Who a task here could be given to.
   *
   * ⚠️ NARROWED BY A CHOSEN BOARD AND CORRECT WITHOUT ONE, which is the whole
   * difference from `labels` above. A person is one row across every workspace,
   * so a flat list merges nothing — it is merely longer than it needs to be.
   * The reader comes first whatever the order of the rest.
   */
  people: PersonFacet[];
}

/** What can be offered, given what has already been narrowed. Board hosts pass
 * their tenant to disambiguate local board IDs and scope the directory. */
export async function facets(db: Db, spaceId?: number | null, tenantId?: number, spaceTenantId?: number | null): Promise<Facets> {
  const spaces = await db.all<{
    tenant_id: number; id: number; name: string; workspace_name: string | null;
  }>(
    `select s.tenant_id, s.id, s.name, w.name as workspace_name
       from spaces s
       left join workspaces w on w.tenant_id = s.tenant_id
      where s.archived_at is null${tenantId === undefined ? '' : ' and s.tenant_id = ?'}
      order by w.name, s.name, s.id`, tenantId === undefined ? [] : [tenantId]
  );

  const me = await storedMe(db);

  if (spaceId === null || spaceId === undefined) {
    // ⚠️ EVERY VISIBLE BOARD'S OWN LABELS, PLUS THE WORKSPACE-WIDE ONES — AND
    // THE SHARED HALF IS THE ONE THAT NEEDS THE TENANT GUARD. A board-owned
    // label (`space_id` set) is unambiguous once it rides beside the board it
    // came from, and `spaces` above is already narrowed to boards this device
    // has pulled and this reader can see — so listing every one of their own
    // labels leaks nothing new. A workspace-wide label (`space_id is null`) is
    // the trap `Facets.labels`'s own docblock names for a CHOSEN board: reading
    // every such row in the local store regardless of tenant would offer a
    // workspace's shared labels to a reader with no board in it at all, so
    // those are scoped to the tenants `spaces` already cleared.
    const tenantIds = [...new Set(spaces.map((row) => Number(row.tenant_id)))];
    const spaceIds = spaces.map((row) => Number(row.id));
    const orgLabels = tenantIds.length === 0 ? [] : await db.all<{ id: number; name: string; color: string | null }>(
      `select id, name, color from labels
        where (space_id is null and tenant_id in (${tenantIds.map(() => '?').join(',')}))
           or space_id in (${spaceIds.map(() => '?').join(',') || 'null'})
        order by name, id`,
      [...tenantIds, ...spaceIds]
    );

    return {
      spaces: spaces.map((row) => ({
        tenantId: Number(row.tenant_id),
        spaceId: Number(row.id),
        name: row.name,
        workspaceName: row.workspace_name,
      })),
      labels: orgLabels.map((row) => ({ id: Number(row.id), name: row.name, color: row.color })),
      people: asFacets(await storedPeople(db, tenantId), me),
    };
  }

  const chosen = spaces.find((row) => Number(row.id) === spaceId
    && (spaceTenantId == null || Number(row.tenant_id) === spaceTenantId));

  const labels = chosen
    ? await db.all<{ id: number; name: string; color: string | null }>(
      // The same clause the server scopes `labels` with: this space's, and the
      // workspace-wide ones of the workspace it is in.
      `select id, name, color from labels
        where tenant_id = ? and (space_id = ? or space_id is null)
        order by name, id`,
      [Number(chosen.tenant_id), spaceId]
    )
    : [];

  // ⚠️ THE WORKSPACE'S DIRECTORY, NOT THE BOARD'S. The store keeps `people` per
  // workspace because that is how the server scopes it; there is no per-board
  // roster on this device, and inventing one from who currently HOLDS a task
  // here would offer a shorter list that silently omits everybody who could be
  // given work and has not been — which is most of a team.
  const people = chosen
    ? await storedPeople(db, Number(chosen.tenant_id))
    : await storedPeople(db, tenantId);

  return {
    spaces: spaces.map((row) => ({
      tenantId: Number(row.tenant_id),
      spaceId: Number(row.id),
      name: row.name,
      workspaceName: row.workspace_name,
    })),
    labels: labels.map((row) => ({ id: Number(row.id), name: row.name, color: row.color })),
    people: asFacets(people, me),
  };
}

/**
 * ⚠️ THE READER FIRST, ALWAYS. "Mine" is the chip people reach for, and a
 * directory sorted by name puts it wherever the alphabet does — which on a team
 * of twelve is somewhere in the middle of a horizontal scroll.
 */
function asFacets(people: PersonRow[], me: PersonRow | null): PersonFacet[] {
  const facets = people.map((person) => ({
    id: person.id,
    name: person.name,
    initials: person.initials,
    isMe: me !== null && person.id === me.id,
  }));

  // ⚠️ AND THE READER IS ADDED IF THE DIRECTORY LEFT THEM OUT. Somebody who is
  // in a workspace and on none of its boards is legitimately absent from the
  // roster — a tenant admin holds settings and billing and no board access —
  // and "assigned to me" is still a question they can ask about work assigned
  // to them elsewhere in the same list.
  if (me !== null && !facets.some((one) => one.isMe)) {
    facets.unshift({ id: me.id, name: me.name, initials: me.initials, isMe: true });
  }

  return facets.sort((a, b) => (a.isMe === b.isMe ? 0 : a.isMe ? -1 : 1));
}

/** Whether anything at all has been narrowed. */
export function narrowed(filters: Filters): boolean {
  return !!filters.kind
    || filters.spaceId !== null && filters.spaceId !== undefined
    || filters.labelId !== null && filters.labelId !== undefined
    || filters.assigneeId !== null && filters.assigneeId !== undefined
    || filters.done !== null && filters.done !== undefined
    || !!filters.priority
    || !!filters.due;
}

export async function search(
  db: Db,
  query: string,
  today: string,
  filters: Filters = {},
  /** `24h`/`12h` (plan D9) — defaults to `24h`, which reproduces every existing caller's output unchanged. */
  clock: '24h' | '12h' = '24h'
): Promise<Search> {
  const wanted = query.trim();

  // ⚠️ A FILTER ON ITS OWN IS A SEARCH. "Everything on this board labelled
  // Urgent" is a question somebody has without a word to type, and demanding
  // two letters first would make the chips decoration.
  if (wanted.length < MIN_QUERY && !narrowed(filters)) {
    return { query: wanted, waiting: true, results: [], capped: false };
  }

  const pending = await pendingKeys(db);
  const where: string[] = [];
  const params: (string | number)[] = [];

  const filtered = taskFilterSql(filters, today);
  where.push(...filtered.where);
  params.push(...filtered.params);

  // ⚠️ AN ASSIGNMENT OUTLIVES THE BOARD IT WAS MADE ON. A workspace this
  // reader loses arrives as `tombstones.space`, and the store deletes the
  // space and its links while the task row stays — so a search with no
  // visibility clause still finds it, and `cardsWhere`'s left join draws it
  // with no board name at all. `MyTaskQuery` states the rule for the list this
  // was found beside; the same clause answers it here, from the one place that
  // writes it.
  where.push(visibleTaskClause('t'));

  if (wanted.length >= MIN_QUERY) {
    // ⚠️ MATCHED IN JS, NOT BY SQLite's `like`, which folds ASCII alone: the
    // server's `piju_fold` finds "Café" for "cafe" (D6) and so must this. The
    // other filters still narrow in SQL; the folded matches go back as pairs.
    // ponytail: every narrowed title and description is folded per keystroke;
    // a folded column filled at upsert is the upgrade if a store outgrows it.
    const needle = fold(wanted);
    const rows = await db.all<{ tenant_id: number; id: number; title: string | null; description: string | null }>(
      `select t.tenant_id, t.id, t.title, t.description from tasks t where ${where.join(' and ')}`, params
    );
    const pairs = rows
      .filter((row) => fold(row.title ?? '').includes(needle) || fold(row.description ?? '').includes(needle))
      .map((row) => [Number(row.tenant_id), Number(row.id)]);

    if (pairs.length === 0) {
      return shapeSearch([], wanted);
    }

    return shapeSearch(await cardsWhereEditable(
      db, `(t.tenant_id, t.id) in ${PAIRS_IN}`, [JSON.stringify(pairs)], today, pending, clock
    ), wanted);
  }

  return shapeSearch(await cardsWhereEditable(db, where.join(' and '), params, today, pending, clock), wanted);
}

/**
 * The answer, over cards that came from anywhere.
 *
 * ⚠️ THE CAP AND THE ORDER ARE THE PRODUCT'S, THE MATCHING IS THE DATABASE'S.
 * Which rows match is a query — `like` with its escapes on SQLite, something
 * else on Postgres — and neither client should care. How many are shown before
 * the reader is told there are more, and what order they are read in, is a
 * decision about the screen and is the same on both. See
 * piju:dev-docs/2026-09-05-pijuapp-react-frontend.md §16.
 */
export function shapeSearch(found: Card[], query: string): Search {
  const ordered = found.slice().sort(byWhen);

  return {
    query,
    waiting: false,
    results: ordered.slice(0, MAX_RESULTS),
    capped: ordered.length > MAX_RESULTS,
  };
}


/**
 * Shared task predicates, using the caller's `tasks t` alias.
 *
 * ⚠️ `today` IS OPTIONAL, AND `due` IS SILENTLY DROPPED WITHOUT IT — the same
 * "read the flag, or say nothing" shape `filters.kind` follows. Every current
 * caller ({@link search}, `searchFiles`) has a `today` in hand, so this is a
 * guard against a future caller that does not, not a real gap.
 */
export function taskFilterSql(filters: Filters, today?: string): { where: string[]; params: (string | number)[] } {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filters.kind) {
    where.push('t.type = ?');
    params.push(filters.kind);
  }

  if (filters.priority) {
    where.push('t.priority = ?');
    params.push(filters.priority);
  }

  // ⚠️ THE SAME `[today, today+7)` WINDOW `mine.ts`'s OWN `matches()` USES for
  // its "Next 7 days" quick chip — the two must agree about the edges.
  if (filters.due && today) {
    if (filters.due === 'overdue') {
      where.push('t.due_date is not null and t.due_date < ?');
      params.push(today);
    } else {
      where.push('t.due_date is not null and t.due_date >= ? and t.due_date < ?');
      params.push(today, addDays(today, 7));
    }
  }

  if (filters.done === true) {
    where.push('t.completed_at is not null');
  } else if (filters.done === false) {
    where.push('t.completed_at is null');
  }

  if (filters.spaceId !== null && filters.spaceId !== undefined) {
    // ⚠️ THROUGH `links`, NOT `tasks.space_id`. A task can live on several
    // boards with one home, so filtering on its home alone would hide it from
    // the board somebody is actually looking at.
    where.push('exists (select 1 from links k where k.tenant_id = t.tenant_id and k.task_id = t.id and k.space_id = ?)');
    params.push(filters.spaceId);
    if (filters.spaceTenantId != null) {
      where.push('t.tenant_id = ?');
      params.push(filters.spaceTenantId);
    }
  }

  if (filters.assigneeId !== null && filters.assigneeId !== undefined) {
    // ⚠️ THE SENTINEL IS A DIFFERENT CLAUSE, NOT A DIFFERENT VALUE. "Nobody has
    // it" is `assigned_to is null`, and binding -1 into an equality would match
    // no row and read on screen as a filter that is simply broken.
    if (filters.assigneeId === UNASSIGNED) {
      where.push('t.assigned_to is null');
    } else {
      where.push('t.assigned_to = ?');
      params.push(filters.assigneeId);
    }
  }

  if (filters.labelId !== null && filters.labelId !== undefined) {
    where.push(
      'exists (select 1 from label_links g where g.tenant_id = t.tenant_id and g.task_id = t.id and g.label_id = ?)'
    );
    params.push(filters.labelId);
  }

  return { where, params };
}

/** A literal substring, including SQL wildcard and escape characters. */
export function literalSubstring(query: string): string {
  return `%${query.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}
