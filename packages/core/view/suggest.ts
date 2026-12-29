/**
 * What quick add offers while a title is typed: the reader's OWN finished tasks
 * (dev-docs/2026-10-12-simpler-surface-features.md D13). The device's twin of
 * `GET /quick-add/suggestions` — the same definition on both sides, because the
 * local store has only `tasks.space_id` and no `completed_by`:
 *
 *   type `task`, completed in the last 90 days (the sync retention), still
 *   visible, and either assigned to the reader or HOMED in one of their
 *   personal spaces; newest first, deduplicated by lower-cased title, at most 5.
 */

import type { Db } from '../store/db';
import { queuedProfilePreferences } from '../store/queue';
import { readMark, storedMe, writeMark } from '../store/store';
import { visibleTaskClause } from './homeCards';

export const SUGGEST_DAYS = 90;
export const SUGGEST_LIMIT = 5;
/** The server's `LIMIT 50` before the dedupe. */
const SCAN = 50;

/** `preferences.quick_add_suggestions` as this device last learned it; absent is on. */
export const SUGGESTIONS_MARK = 'quick_add_suggestions';

export interface CompletedSuggestion {
  title: string;
  spaceId: number;
  priority: string | null;
  /** Names, so the pick can write `#name` against the destination's own vocabulary. */
  labelNames: string[];
}

/** Whether the reader has switched suggestions off (a Profile screen writes it when it learns the answer). */
export async function suggestionsOn(db: Db): Promise<boolean> {
  return (await readMark(db, SUGGESTIONS_MARK)) !== 'off';
}

export function rememberSuggestions(db: Db, on: boolean): Promise<void> {
  return writeMark(db, SUGGESTIONS_MARK, on ? 'on' : 'off');
}

/**
 * A profile READ's answer, learned unless the reader's own pick is still
 * queued: the server has not heard it yet, so its answer is the old one.
 */
export async function learnSuggestions(db: Db, on: boolean): Promise<void> {
  const queued = await queuedProfilePreferences(db);

  if (!queued || !('quick_add_suggestions' in queued)) {
    await rememberSuggestions(db, on);
  }
}

/** `term` is at least two typed characters; anything shorter, or a reader who is off, is nothing. */
export async function completedSuggestions(db: Db, term: string, now = Date.now()): Promise<CompletedSuggestion[]> {
  const wanted = term.trim();
  const me = await storedMe(db);

  if (wanted.length < 2 || me === null || !(await suggestionsOn(db))) {
    return [];
  }

  const since = new Date(now - SUGGEST_DAYS * 86_400_000).toISOString().slice(0, 10);
  const rows = await db.all<{ tenant_id: number; id: number; title: string; space_id: number; priority: string | null }>(
    `select t.tenant_id, t.id, t.title, t.space_id, t.priority
       from tasks t
      where t.type = 'task' and t.completed_at >= ? and t.title like ? escape '\\'
        and (t.assigned_to = ? or exists (
          select 1 from spaces home
           where home.tenant_id = t.tenant_id and home.id = t.space_id and home.is_personal_mine = 1))
        and ${visibleTaskClause('t')}
      order by t.completed_at desc, t.id desc
      limit ${SCAN}`,
    [since, `%${wanted.replace(/[\\%_]/g, (one) => `\\${one}`)}%`, me.id]
  );

  const seen = new Set<string>();
  const picked = rows.filter((row) => {
    const key = row.title.trim().toLowerCase();

    return !seen.has(key) && seen.add(key) !== undefined;
  }).slice(0, SUGGEST_LIMIT);

  const out: CompletedSuggestion[] = [];

  for (const row of picked) {
    const labels = await db.all<{ name: string }>(
      `select l.name from label_links k join labels l on l.tenant_id = k.tenant_id and l.id = k.label_id
        where k.tenant_id = ? and k.task_id = ? order by l.name`,
      [row.tenant_id, row.id]
    );

    out.push({ title: row.title.trim(), spaceId: Number(row.space_id), priority: row.priority, labelNames: labels.map((one) => one.name) });
  }

  return out;
}
