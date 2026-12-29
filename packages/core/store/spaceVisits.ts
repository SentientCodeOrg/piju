import type { Db, Statement } from './db';

export const SPACE_VISITS = 'space-visits';
export const MAX_SPACE_VISITS = 20;
export type SpaceVisits = Record<string, number>;

/** Old installs held just an ordered list; retain its order until the first sync. */
export function decodeSpaceVisits(raw: string | null): SpaceVisits {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    const pairs = Array.isArray(value) ? value.map((key, i) => [key, -i])
      : value && typeof value === 'object' ? Object.entries(value) : [];
    return Object.fromEntries(pairs.filter(([key, at]) => typeof key === 'string' && typeof at === 'number' && Number.isFinite(at)).slice(0, MAX_SPACE_VISITS));
  } catch { return {}; }
}

export function mergeSpaceVisits(...sets: SpaceVisits[]): SpaceVisits {
  const merged: SpaceVisits = {};
  for (const set of sets) for (const [key, at] of Object.entries(set)) merged[key] = Math.max(merged[key] ?? -Infinity, at);
  return Object.fromEntries(Object.entries(merged).sort(([a, at], [b, bt]) => bt - at || (a < b ? 1 : a > b ? -1 : 0)).slice(0, MAX_SPACE_VISITS));
}

export async function storedSpaceVisits(db: Db): Promise<SpaceVisits> {
  return decodeSpaceVisits((await db.get<{ at: string }>('select at from marks where name = ?', [SPACE_VISITS]))?.at ?? null);
}

export function forgetSpaceVisitsStatement(visits: SpaceVisits): Statement {
  return {
    sql: `update marks set at = (select json_group_object(key, at) from (
      select case when type = 'text' then value else key end as key,
        case when type = 'text' then 0 else value end as at
      from json_each(case when json_valid(marks.at) then marks.at else '{}' end)
    ) held where not exists (select 1 from json_each(?) removed where removed.key = held.key and held.at <= removed.value)) where name = ?`,
    params: [JSON.stringify(visits), SPACE_VISITS],
  };
}

/** Import the old untimed list once, behind every genuinely timestamped visit. */
export function legacyVisitQueueStatement(): Statement {
  return {
    sql: `insert into queue (tenant_id, type, args, at)
      select s.tenant_id, 'space.visit', json_object('space_id', s.id, 'at', 0), 0
      from marks m, json_each(case when json_valid(m.at) then
        case when json_type(m.at) = 'array' then m.at else '[]' end else '[]' end) old
      join spaces s on old.value = s.tenant_id || ':' || s.id
      where m.name = ? and old.type = 'text' and s.archived_at is null and coalesce(s.is_personal_mine, 0) = 0 limit ?`,
    params: [SPACE_VISITS, MAX_SPACE_VISITS],
  };
}

/** One statement works both inside queue replay and behind an in-flight sync. */
export function spaceVisitStatement(key: string, at: number): Statement {
  return {
    sql: `insert into marks (name, at) values (?, json_object(?, ?)) on conflict (name) do update set at = (
      select json_group_object(key, at) from (
        select key, max(at) as at from (
          select case when type = 'text' then value else key end as key,
            case when type = 'text' then -cast(key as integer) else value end as at
          from json_each(case when json_valid(marks.at) then marks.at else '{}' end)
          where key is not null and type in ('text', 'integer', 'real')
          union all select ?, ?
        ) group by key order by at desc, key desc limit ?
      )
    )`,
    params: [SPACE_VISITS, key, at, key, at, MAX_SPACE_VISITS],
  };
}
