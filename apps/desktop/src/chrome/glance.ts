/**
 * The Dock's overdue count and the tray's task lists — S2b of
 * `dev-docs/2026-09-25-desktop-os-integration.md`, main's side.
 *
 * Main computes; Rust shows (`lib.rs`'s `glance_set`), under the device's two
 * toggles, which Rust keeps and applies ("Show overdue count on the Dock",
 * "Menu bar icon and panel"). The count is Home's overdue chip
 * (`homeOverdueDates`, `localProjection.ts`'s `needsYouSlice.overdue`) across
 * ALL workspaces, whatever the rail's lens: the Dock is app-wide (owner,
 * 2026-09-25), so under a lens it counts more than the page's chip. The rows
 * use core's My tasks membership. "Needs you now" uses the same capped
 * slice as Home; the other lists keep their full rows for local filtering.
 *
 * ⚠️ SENT ON DB OPEN, EVERY REVISION, WINDOW FOCUS AND A NEW DAY, and `null`
 * on sign-out, which clears both. A later send always wins, by generation.
 */

import { invoke } from '@tauri-apps/api/core';
import type { Db } from '@piju/core/store/db';
import { shapeHome, WORK_ROWS } from '@piju/core/view/home';
import { homeOverdueDates } from '@piju/core/view/homeCards';
import { byWhen, cardsWhere, pendingKeys, type Card } from '@piju/core/view/cards';
import { mineWhere } from '@piju/core/view/mine';
import { storedMe } from '@piju/core/store/store';
import { addDays } from '@piju/core/when/day';
import { t } from '../../../../resources/js/lang/store.js';

export interface Glance {
  today: string;
  overdue: number;
  heading: string;
  openLabel: string;
  completeLabel: string;
  priorityLabel: string;
  allLabel: string;
  urgentLabel: string;
  highLabel: string;
  mediumLabel: string;
  lowLabel: string;
  emptyLabel: string;
  rows: GlanceRow[];
  needsRows: GlanceRow[];
  tomorrowRows: GlanceRow[];
  weekRows: GlanceRow[];
  assignedRows: GlanceRow[];
}

export interface GlanceRow {
  tenantId: number; taskId: number; title: string; priority: string;
  spaceName: string | null; workspaceName: string | null; isPersonal: boolean; openSubtasks: number; dueDate: string | null;
}

const row = (personal: Set<string>) => (card: Card): GlanceRow => ({ tenantId: card.tenantId, taskId: card.id, title: card.title,
  priority: card.priority, spaceName: card.spaceName, workspaceName: card.workspaceName,
  isPersonal: personal.has(`${card.tenantId}:${card.spaceId}`), openSubtasks: card.openSubtasks, dueDate: card.dueDate });

export async function glance(db: Db, today: string): Promise<Glance> {
  const [overdue, me, pending] = await Promise.all([homeOverdueDates(db, today), storedMe(db), pendingKeys(db)]);
  const mine = mineWhere(me?.id ?? null);
  const cards = await cardsWhere(db, mine.sql, mine.params, today, pending);
  const personal = new Set((await db.all<{ tenant_id: number; id: number }>('select tenant_id, id from spaces where is_personal_mine = 1'))
    .map(space => `${space.tenant_id}:${space.id}`));
  const glanceRow = row(personal);
  const day = shapeHome(cards, today, cards, me?.id ?? null);
  const open = cards.filter(card => !card.done && card.type !== 'approval');
  const tomorrow = addDays(today, 1);
  const week = addDays(today, 7);
  return {
    today,
    overdue: overdue.length,
    heading: t('due_today'),
    openLabel: t('open_task_details'),
    completeLabel: t('mark_complete'),
    priorityLabel: t('priority'), allLabel: t('scope_all'), urgentLabel: t('priority_urgent'), highLabel: t('priority_high'),
    mediumLabel: t('priority_medium'), lowLabel: t('priority_low'), emptyLabel: t('desktop_tray_today_empty'),
    rows: day.today.map(glanceRow),
    needsRows: (day.needsYou.dueOrder ?? []).slice(0, WORK_ROWS).map(glanceRow),
    tomorrowRows: open.filter(card => card.dueDate === tomorrow).sort(byWhen).map(glanceRow),
    weekRows: open.filter(card => card.dueDate !== null && card.dueDate > today && card.dueDate <= week).sort(byWhen).map(glanceRow),
    assignedRows: open.filter(card => card.assignedTo === me?.id).sort(byWhen).map(glanceRow),
  };
}

let generation = 0;

/** Describe this db's glance to Rust — or none (`null`: signed out). */
export async function sendGlance(db: Db | null, today: string): Promise<void> {
  generation = Math.max(Date.now(), generation + 1);
  const mine = generation;
  const said = db ? await glance(db, today) : null;
  await invoke('glance_set', { glance: said, generation: mine }).catch(() => undefined);
}
