/**
 * The smart lists — the quick filters in the saved-views picker.
 *
 * ⚠️ ONE LIST, MIRRORING `TaskSavedViewService::PRESETS`. `MinePresetsAgreeTest`
 * parses this file, so keep one object per line, single-quoted, and the same
 * keys, order and values as the PHP constant. Desktop and phone read this
 * list; the web reads the PHP one.
 *
 * `only` scopes a preset: `'mine'` appears on My tasks alone, `'board'` on a
 * space board alone, `null` on both. "Waiting on others" and "Just my tasks" are
 * board-only: My tasks' plate is personal boards plus tasks assigned to the reader,
 * so `creator=me&assignee=others` would always be empty there and `assignee=me`
 * is already what it shows (it has no assignee filter). `nameKey` is the
 * `app.` key; each host resolves it through its own words.
 */

export type PresetScope = 'mine' | 'board';

export interface Preset {
  key: string;
  nameKey: string;
  icon: string;
  /** A canonical view state (`ViewState::canonical()`), applied as-is. */
  state: string;
  only: PresetScope | null;
}

export const PRESETS: readonly Preset[] = [
  { key: 'incomplete', nameKey: 'app.quick_incomplete', icon: 'far fa-circle', state: 'done=hide', only: null },
  { key: 'mine', nameKey: 'app.quick_mine', icon: 'fas fa-user', state: 'assignee=me', only: 'board' },
  { key: 'no-date', nameKey: 'app.quick_no_date', icon: 'far fa-calendar-xmark', state: 'done=hide&due=none', only: null },
  { key: 'overdue', nameKey: 'app.window_overdue', icon: 'fas fa-triangle-exclamation', state: 'done=hide&due=overdue', only: null },
  { key: 'due-week', nameKey: 'app.window_next_week', icon: 'fas fa-calendar-week', state: 'done=hide&due=week', only: null },
  { key: 'pinned', nameKey: 'app.quick_pinned', icon: 'fas fa-thumbtack', state: 'pinned=only', only: 'mine' },
  { key: 'held', nameKey: 'app.quick_held', icon: 'fas fa-moon', state: 'held=only', only: 'mine' },
  { key: 'waiting', nameKey: 'app.quick_waiting', icon: 'fas fa-hourglass-half', state: 'assignee=others&creator=me&done=hide', only: 'board' },
  { key: 'completed', nameKey: 'app.quick_completed', icon: 'fas fa-circle-check', state: 'completed=set', only: null },
  { key: 'done-week', nameKey: 'app.quick_done_week', icon: 'fas fa-calendar-check', state: 'completed=week', only: null },
];

/** The presets one screen offers: a board never gets Mine's, My tasks never a board's. */
export function presetsFor(kind: PresetScope): Preset[] {
  return PRESETS.filter((one) => one.only === null || one.only === kind);
}
