/**
 * Home's two rows on this device — today's top priority and the week's
 * intentions (dev-docs/2026-10-19-home-week-and-day-focus.md). The device's
 * twin of `HomeScreen::intentions()`; both halves of a view-model per
 * `handbook/frontend/core-package.md`: {@link dayFocus} reads the store,
 * {@link shapeDayFocus} is the shaping alone.
 *
 * ⚠️ `linked` IS THE STORED POINTER, NEVER THE JOIN. A task this device has not
 * pulled (its workspace not yet synced, or past completed-history retention)
 * has no card, yet an ordinary sentence edit must still send the link, or the
 * server unlinks it while the web's `{title}` keeps it. `linked` and `card` are
 * for the host's commands and completion path, never for Tier A.
 */

import type { Db } from '../store/db';
import { PRIORITY_MAX, MAX_INTENTIONS } from '../store/apply';
import { defaultWorkspaceOf } from '../store/store';
import { weekStart } from '../when/day';
import { cardsWhereEditable, pendingKeys, type Card } from './cards';

export { PRIORITY_MAX, MAX_INTENTIONS };

export interface DayFocus {
  today: { title: string | null; task: { id: number; done: boolean; canTick: boolean } | null };
  week: { monday: string; titles: string[] };
  /** The stored link, tenant and id, whether or not the task is on this device. */
  linked: { tenantId: number; id: number } | null;
  /** The linked task read as a card, for the host's completion path. */
  card: Card | null;
}

/**
 * The shaping alone: stored rows and the linked card in, what a screen draws
 * out. `canTick` is core's own `canEdit`, and never an approval.
 */
export function shapeDayFocus(
  row: { title: string; task_id: number | null; task_tenant_id: number | null } | null | undefined,
  titles: string[],
  monday: string,
  card: Card | null,
): DayFocus {
  const task = card === null ? null : { id: card.id, done: card.done, canTick: card.canEdit === true && card.type !== 'approval' };

  return {
    today: { title: row?.title ?? null, task },
    week: { monday, titles },
    linked: row != null && row.task_id !== null && row.task_tenant_id !== null
      ? { tenantId: Number(row.task_tenant_id), id: Number(row.task_id) }
      : null,
    card,
  };
}

/**
 * `null` before any workspace is stored — the write's own gate, so a row that
 * could not be saved is not drawn.
 */
export async function dayFocus(db: Db, today: string): Promise<DayFocus | null> {
  if ((await defaultWorkspaceOf(db)) === null) {
    return null;
  }

  const monday = weekStart(today);
  const row = await db.get<{ title: string; task_id: number | null; task_tenant_id: number | null }>(
    'select title, task_id, task_tenant_id from day_priorities where day = ?', [today]
  );
  const card = row != null && row.task_id != null && row.task_tenant_id != null
    ? (await cardsWhereEditable(db, 't.tenant_id = ? and t.id = ?', [row.task_tenant_id, row.task_id], today, await pendingKeys(db)))[0] ?? null
    : null;

  return shapeDayFocus(row, await weekIntentionsOf(db, monday).then((all) => all.filter((one) => one !== '')), monday, card);
}

/** The week's five boxes by position, blanks where nothing is written. For the two week editors. */
export async function weekIntentionsOf(db: Db, monday: string): Promise<string[]> {
  const rows = await db.all<{ position: number; title: string }>(
    'select position, title from week_intentions where monday = ? order by position', [monday]
  );
  const boxes = Array<string>(MAX_INTENTIONS).fill('');

  for (const row of rows) {
    if (row.position >= 1 && row.position <= MAX_INTENTIONS) {
      boxes[row.position - 1] = row.title;
    }
  }

  return boxes;
}
