/**
 * The bin's pure shape: "how long is left" and the selection rules, extracted
 * verbatim from `resources/js/web/screens/Trash.tsx` so the desktop host
 * (`apps/desktop/src/views/Trash.tsx`) can share them rather than re-deriving
 * its own copy — dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md,
 * "T · The bin".
 *
 * ⚠️ NO DRIFT FROM THE WEB'S OWN BEHAVIOUR. This is a move, not a rewrite: the
 * web screen's existing tests (`__tests__/trash-report.test.ts`,
 * `screens/__tests__/Trash.test.tsx`) still exercise these rules through the
 * screen and must stay green unmodified.
 *
 * ⚠️ `Translator` IS A PARAMETER, NOT A BOUND IMPORT — unlike `trash-report.ts`,
 * which already took one for the same reason: the web's `t` (`web/t.ts`) and
 * the desktop's own `taskDetailT(desktopLocale())` (`@piju/ui/task-detail-labels`,
 * the curated bundle every other trash string on the desktop already reads
 * through) are different call sites over different string sources, and a
 * module that imported one would be unusable from the other.
 */

export type Translator = (key: string, params?: Record<string, string | number>) => string;

/** The fields `remainingFor`/the selection rules read — a subset of the bin row every host answers. */
export interface TrashShapeItem {
  /** Absent on a phone's older answer: a task. */
  kind?: 'task' | 'note';
  id: number;
  days_left: number | null;
  viewer_can_restore: boolean;
}

/** The words under "how long is left", and whether they should alarm. */
export function remainingFor(item: TrashShapeItem, t: Translator): { text: string; urgent: boolean } {
  if (item.days_left === null) return { text: t('trash_expired'), urgent: false };
  if (item.days_left <= 0) return { text: t('trash_expired'), urgent: true };
  if (item.days_left === 1) return { text: t('trash_days_left_one'), urgent: true };

  return { text: t('trash_days_left', { count: item.days_left }), urgent: false };
}

/**
 * Whether ANY row may be acted on. Decides the selection column and the bar
 * — a reader with view rights everywhere sees a list and no controls at all,
 * which is the honest rendering of what they may do.
 */
export function anyActionable(items: readonly TrashShapeItem[]): boolean {
  return items.some((item) => item.viewer_can_restore);
}

/** The ids "select all" would pick — every row this reader may act on. */
/**
 * The number a row is selected, toggled and acted on by. A task and a note can
 * share an id, so a note rides as its NEGATIVE id; {@see splitKeys()} undoes it.
 */
export function rowKey(item: TrashShapeItem): number {
  return item.kind === 'note' ? -item.id : item.id;
}

export function splitKeys(keys: readonly number[]): { taskIds: number[]; noteIds: number[] } {
  return {
    taskIds: keys.filter((key) => key > 0),
    noteIds: keys.filter((key) => key < 0).map((key) => -key),
  };
}

export function selectableIds(items: readonly TrashShapeItem[]): number[] {
  return items.filter((item) => item.viewer_can_restore).map(rowKey);
}

/** One row's tick, toggled — a new `Set`, never a mutation of `selected`. */
export function toggleSelection(selected: ReadonlySet<number>, id: number): Set<number> {
  const next = new Set(selected);

  if (next.has(id)) next.delete(id);
  else next.add(id);

  return next;
}

export type KindFilter = 'all' | 'task' | 'note';

/** The kinds an act under this filter names — exactly the visible ones, so Empty never reaches the hidden kind. */
export function kindsFor(filter: KindFilter): ('task' | 'note')[] {
  return filter === 'all' ? ['task', 'note'] : [filter];
}

/** `?kind=note|task` → the filter; anything else is All. */
export function kindFromQuery(search: string): KindFilter {
  const kind = new URLSearchParams(search).get('kind');

  return kind === 'task' || kind === 'note' ? kind : 'all';
}
