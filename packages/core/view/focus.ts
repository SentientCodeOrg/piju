/**
 * Focus — which one task, and what the screen draws around it.
 *
 * ⚠️ A PORT OF `app/Services/FocusPick.php`, NOT A SECOND OPINION. The order
 * is DueBucket, then PriorityBucket, then the date string, then the id — and
 * neither `groupOf()` (`mine.ts`, a `< 7` week) nor `cards.ts`'s
 * `PRIORITY_ORDER` (a missing priority is medium) may stand in for either
 * bucket: both disagree with the server at an edge. Parity is pinned by
 * `view/fixtures/focus-pick.json`, generated from `FocusPick` itself.
 *
 * ⚠️ THE CANDIDATES ARE `mineWhere(me, 'all')`, OPEN, NOT BLOCKED — and
 * blocked is asked of the blocker AS THIS DEVICE KNOWS IT (D2): a queued
 * `task.delete` frees it, a stored blocker's own `completed_at` decides, and
 * only a blocker the store does not hold falls back to the pulled
 * `blocker_open`. Approvals and milestones stay in, as on the server.
 *
 * Tier A: no React, no DOM. See dev-docs/2026-09-23-mobile-focus.md.
 */

import type { Db } from '../store/db';
import { storedFocusRun, storedMe } from '../store/store';
import { shiftYmd } from '../when/calendar';
import { mineWhere } from './mine';
import { visibleTaskClause } from './homeCards';
import { ROLE_RANK, strongestRole, taskRoles } from './drawer';

/** `FocusPick::MAX_SKIPPED`. */
export const MAX_SKIPPED = 20;

/** One definition, in the writer that clamps; re-exported for the screen. */
export { FOCUS_CLAMPS } from '../actions/write';

const DUE_ORDER = ['overdue', 'today', 'soon', 'later', 'undated'] as const;
const PRIORITY_ORDER = ['urgent', 'high', 'medium', 'low', 'none'] as const;
const SOON_DAYS = 7;
const UNDATED_DAY = '9999-12-31';

export interface FocusKey {
  tenantId: number;
  id: number;
}

export interface FocusCandidate extends FocusKey {
  due_date: string | null;
  priority: string | null;
}

/** `DueBucket::for()` — a day that does not round-trip as Y-m-d is undated. */
function dueBucket(dueDate: string | null, today: string): (typeof DUE_ORDER)[number] {
  if (dueDate === null || dueDate.trim() === '') {
    return 'undated';
  }

  const day = dueDate.trim().slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const [year, month, date] = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0];
  // Not `Date.UTC`, which reads a year below 100 as 19xx.
  const at = new Date(0);

  at.setUTCFullYear(year, month - 1, date);

  if (match === null || at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== date) {
    return 'undated';
  }

  if (day < today) return 'overdue';
  if (day === today) return 'today';

  return day <= (shiftYmd(today, SOON_DAYS) ?? today) ? 'soon' : 'later';
}

/** `FocusPick::rank()`: due bucket, priority bucket (null/unknown is `none`, below low), date string. */
export function rank(dueDate: string | null, priority: string | null, today: string): [number, number, string] {
  const value = priority === null ? '' : priority.trim();
  const bucket = (PRIORITY_ORDER as readonly string[]).includes(value) ? value : 'none';
  const day = dueDate === null || dueDate.trim() === '' ? UNDATED_DAY : dueDate.trim().slice(0, 10);

  return [DUE_ORDER.indexOf(dueBucket(dueDate, today)), PRIORITY_ORDER.indexOf(bucket as 'none'), day];
}

const same = (a: FocusKey, b: FocusKey): boolean => a.tenantId === b.tenantId && a.id === b.id;

/**
 * The id tie-break. ⚠️ A NEGATIVE ID IS A TASK CAPTURED OFFLINE, which the
 * server will give its freshest — largest — id, so it sorts after every real
 * one, and among themselves in order of capture (-1, -2, …).
 */
function byId(a: number, b: number): number {
  return a < 0 !== b < 0 ? (a < 0 ? 1 : -1) : Math.abs(a) - Math.abs(b);
}

/** Candidates in reading order — `chooseFrom()`'s sort, id then tenant as the stable tie-break. */
export function ranked<T extends FocusCandidate>(candidates: readonly T[], today: string): T[] {
  const keyed = candidates.map((task) => ({ task, sort: rank(task.due_date, task.priority, today) }));

  keyed.sort((a, b) => (a.sort[0] - b.sort[0])
    || (a.sort[1] - b.sort[1])
    || (a.sort[2] < b.sort[2] ? -1 : a.sort[2] > b.sort[2] ? 1 : 0)
    || byId(a.task.id, b.task.id)
    || (a.task.tenantId - b.task.tenantId));

  return keyed.map((one) => one.task);
}

/** `FocusPick::chooseFrom()`: the first unskipped task, or the first again with `wrapped`. */
export function chooseFrom<T extends FocusCandidate>(
  candidates: readonly T[], today: string, skipped: readonly FocusKey[]
): { task: T | null; wrapped: boolean } {
  const order = ranked(candidates, today);

  if (order.length === 0) {
    return { task: null, wrapped: false };
  }

  const next = order.find((task) => !skipped.some((key) => same(key, task)));

  return next ? { task: next, wrapped: false } : { task: order[0], wrapped: true };
}

/** `FocusPick::skipParam()`: append, keep the first of a duplicate, drop the oldest past 20. */
export function skipAfter(skipped: readonly FocusKey[], add: FocusKey): FocusKey[] {
  const unique: FocusKey[] = [];

  for (const key of [...skipped, add]) {
    if (!unique.some((one) => same(one, key))) {
      unique.push({ tenantId: key.tenantId, id: key.id });
    }
  }

  return unique.slice(-MAX_SKIPPED);
}

/**
 * The skip list with offline-captured ids re-aimed once their creates settle.
 * `adopted` is `{tenantId, localId, realId}` per settled create.
 */
export function remapSkipped(
  skipped: readonly FocusKey[], adopted: readonly { tenantId: number; localId: number; realId: number }[]
): FocusKey[] {
  return skipped.map((key) => {
    const hit = adopted.find((one) => one.tenantId === key.tenantId && one.localId === key.id);

    return hit ? { tenantId: key.tenantId, id: hit.realId } : key;
  });
}

/**
 * Blocked, as this device knows it (D2) — `openBlockersFor()`: a stored
 * blocker's own completion decides, and the pulled flag only for one the
 * store lacks. A blocker deleted or transferred locally (itself, or in its
 * parent's subtree) takes its `dependencies` rows with it in
 * `forgetTaskRowsWithin`, so it no longer blocks at all.
 */
const BLOCKED = `exists (
  select 1 from dependencies d
    left join tasks b on b.tenant_id = d.tenant_id and b.id = d.blocker_task_id
   where d.tenant_id = t.tenant_id and d.blocked_task_id = t.id
     and case when b.id is not null then b.completed_at is null else d.blocker_open = 1 end
)`;

interface TaskLine {
  tenant_id: number;
  id: number;
  space_id: number;
  title: string;
  description: string | null;
  due_date: string | null;
  priority: string | null;
  completed_at: string | null;
  space_name: string | null;
}

const SELECT = `select t.tenant_id, t.id, t.space_id, t.title, t.description, t.due_date, t.priority,
                       t.completed_at, s.name as space_name
                  from tasks t
                  left join spaces s on s.tenant_id = t.tenant_id and s.id = t.space_id`;

const candidateOf = (row: TaskLine): FocusCandidate & { row: TaskLine } => ({
  tenantId: Number(row.tenant_id), id: Number(row.id), due_date: row.due_date, priority: row.priority, row,
});

/** Every task the pick may choose from (D1, D2). */
export async function focusCandidates(db: Db, today?: string): Promise<(FocusCandidate & { row: TaskLine })[]> {
  // Held tasks (snoozed or parked) are not offered: `mineWhere` hides them on the reader's day.
  const mine = mineWhere((await storedMe(db))?.id ?? null, 'all', today);
  const rows = await db.all<TaskLine>(
    `${SELECT} where ${mine.sql} and t.completed_at is null and not ${BLOCKED}`,
    mine.params
  );

  return rows.map(candidateOf);
}

export interface FocusScreen {
  task: {
    tenantId: number;
    id: number;
    title: string;
    /** The home board's name, or null when this device does not hold it. */
    spaceName: string | null;
    /** Y-m-d or null; the host words it. */
    dueDay: string | null;
    late: boolean;
    /** Additive (this step's own ask) — see the return site's own note. */
    spaceId: number;
  } | null;
  /** Open children in the home link's rank order, then id (D6). */
  steps: { id: number; title: string }[];
  /** The raw description, for the host's own prose renderer. */
  description: string | null;
  /** `Drawer.canEdit`'s rule: an old server that never sent roles still ticks. */
  canTick: boolean;
  wrapped: boolean;
  /** A yes-or-no only: never a count. */
  more: boolean;
  nextTitle?: string | null;
  nextPreview?: {
    tenantId: number; spaceId: number; title: string; spaceName: string | null;
    dueDay: string | null; late: boolean; description: string | null;
    steps: { id: number; title: string }[];
  } | null;
  askedIsDone: boolean;
  deferChoices: { key: 'today' | 'tomorrow' | 'next_week'; date: string }[];
}

/**
 * The Focus screen (D1, D2, D5, D6, D24).
 *
 * ⚠️ A NAMED TASK WINS, EVEN WHEN BLOCKED; with none named, a LIVE run's task
 * is the named one, so reopening never draws a different task under a running
 * countdown. A named task that is done falls back with `askedIsDone`; one this
 * device does not hold, or can no longer see, falls back silently. The run's
 * task stands in only for a missing name, so it never sets `askedIsDone`.
 *
 * ⚠️ THE HOST'S HALF: `description` is raw Markdown, and must be rendered with
 * wiki links resolved against the task's home board — the server's
 * `TaskMarkdown::render()` with `NoteWikiLinks::forTask()`. The defer labels
 * (`focus_defer_*`), the due wording and `focus_on_space` around `spaceName`
 * are the host's to word; core has no translations.
 */
export async function focusScreen(
  db: Db, today: string,
  options: { asked?: FocusKey | null; skipped?: readonly FocusKey[]; now?: number; lens?: number | null } = {}
): Promise<FocusScreen> {
  // ⚠️ THE LENS NARROWS THE PICK, NOT A NAMED TASK. A task opened by id — an
  // entry point, or "Open in focus" — is the reader's own explicit choice and
  // stays visible under any lens; only the automatic candidate list (nothing
  // named, no run) is scoped to the chosen workspace, the desktop's own
  // rail lens (D1 of the desktop Focus plan). The phone passes none.
  const candidates = (await focusCandidates(db, today))
    .filter((candidate) => options.lens == null || candidate.tenantId === options.lens);
  const skipped = options.skipped ?? [];
  const run = options.asked ? null : await storedFocusRun(db, options.now);
  const asked = options.asked ?? (run ? { tenantId: run.tenantId, id: run.taskId } : null);

  const askedRow = asked === null ? null : await db.get<TaskLine>(
    `${SELECT} where t.tenant_id = ? and t.id = ? and ${visibleTaskClause('t')}`,
    [asked.tenantId, asked.id]
  );
  const askedIsDone = options.asked != null && askedRow !== null && askedRow.completed_at !== null;
  const chosen = askedRow !== null && askedRow.completed_at === null
    ? { task: candidateOf(askedRow), wrapped: false }
    : chooseFrom(candidates, today, skipped);
  const deferChoices = [
    { key: 'today' as const, date: today },
    { key: 'tomorrow' as const, date: shiftYmd(today, 1) ?? today },
    { key: 'next_week' as const, date: shiftYmd(today, 7) ?? today },
  ];

  if (chosen.task === null) {
    return {
      task: null, steps: [], description: null, canTick: false, wrapped: false, more: false, askedIsDone, deferChoices,
    };
  }

  const shown = chosen.task;
  const next = chooseFrom(candidates, today, skipAfter(chosen.wrapped ? [] : skipped, shown)).task;
  const row = shown.row;
  const due = row.due_date === null ? null : row.due_date.slice(0, 10);
  const steps = await db.all<{ id: number; title: string }>(
    `select s.id, s.title from tasks s
       left join links l on l.tenant_id = s.tenant_id and l.task_id = s.id and l.is_home = 1
      where s.tenant_id = ? and s.parent_task_id = ? and s.completed_at is null
      order by l.rank is null, l.rank, s.id`,
    [shown.tenantId, shown.id]
  );
  const preview = next && !same(next, shown) ? next : null;
  const previewSteps = preview ? await db.all<{ id: number; title: string }>(
    `select s.id, s.title from tasks s
       left join links l on l.tenant_id = s.tenant_id and l.task_id = s.id and l.is_home = 1
      where s.tenant_id = ? and s.parent_task_id = ? and s.completed_at is null
      order by l.rank is null, l.rank, s.id`,
    [preview.tenantId, preview.id]
  ) : [];
  const previewDue = preview?.row.due_date?.slice(0, 10) ?? null;
  const strongest = strongestRole(await taskRoles(db, shown.tenantId, shown.id, Number(row.space_id)));

  return {
    task: {
      tenantId: shown.tenantId,
      id: shown.id,
      title: row.title,
      spaceName: row.space_name ?? null,
      dueDay: due,
      late: row.completed_at === null && due !== null && due < today,
      // Additive — the phone's own `Prose` needs no board to key its (bare)
      // reads on; the desktop's `RenderedProse` does, to resolve @mentions
      // and wiki links the same way `DesktopTaskPanel`'s prose already does.
      spaceId: Number(row.space_id),
    },
    steps: steps.map((step) => ({ id: Number(step.id), title: step.title })),
    description: row.description,
    canTick: strongest === null || strongest >= ROLE_RANK.editor,
    wrapped: chosen.wrapped,
    more: candidates.some((other) => !same(other, shown)),
    nextTitle: next && !same(next, shown) ? next.row.title : null,
    nextPreview: preview ? {
      tenantId: preview.tenantId, spaceId: Number(preview.row.space_id),
      title: preview.row.title, spaceName: preview.row.space_name ?? null,
      dueDay: previewDue, late: previewDue !== null && previewDue < today,
      description: preview.row.description,
      steps: previewSteps.map(step => ({ id: Number(step.id), title: step.title })),
    } : null,
    askedIsDone,
    deferChoices,
  };
}
