/**
 * The Eisenhower matrix of My tasks (dev-docs/2026-10-12-simpler-surface-features.md D11).
 *
 * Urgent is overdue or due within {@link URGENT_DAYS}; important is priority
 * urgent or high. An undated task is never urgent. Pure: `today` is the
 * reader's `Y-m-d`, never read from a clock here.
 */

import { addDays, daysBetween } from '../when/day';

export type Quadrant = 'do' | 'plan' | 'delegate' | 'drop';

/** Due today, tomorrow or the day after is urgent; the third day out is not. */
export const URGENT_DAYS = 2;

/** Where a task leaves urgent to: the first day outside the window. */
export const CALM_DAYS = URGENT_DAYS + 1;

/** How many tasks the grid draws — `MineWire::PAGE_SIZE`; the footer says "Showing N of M" past it. */
export const MATRIX_SHOWN = 258;

/** The quadrants in the order the grid draws them. */
export const QUADRANTS: readonly Quadrant[] = ['do', 'plan', 'delegate', 'drop'];

export interface MatrixTask {
  priority: string;
  dueDate: string | null;
}

/** What a drop changes — only the keys present. A date is set, never cleared. */
export interface MatrixMove {
  priority?: 'high' | 'medium';
  dueDate?: string;
}

export const isImportant = (task: MatrixTask): boolean => task.priority === 'urgent' || task.priority === 'high';

export const isUrgent = (task: MatrixTask, today: string): boolean =>
  task.dueDate !== null && daysBetween(today, task.dueDate.slice(0, 10)) <= URGENT_DAYS;

export function quadrantOf(task: MatrixTask, today: string): Quadrant {
  const important = isImportant(task);

  if (isUrgent(task, today)) return important ? 'do' : 'delegate';

  return important ? 'plan' : 'drop';
}

/**
 * The change that puts `task` in `target`, or `{}` when it is already there on
 * that axis. Into important: `high` (an urgent task stays urgent); out of it:
 * `medium`. Into urgent: due today; out of it: today + {@link CALM_DAYS}.
 */
export function moveTo(task: MatrixTask, target: Quadrant, today: string): MatrixMove {
  const wantImportant = target === 'do' || target === 'plan';
  const wantUrgent = target === 'do' || target === 'delegate';
  const move: MatrixMove = {};

  if (wantImportant !== isImportant(task)) move.priority = wantImportant ? 'high' : 'medium';
  if (wantUrgent !== isUrgent(task, today)) move.dueDate = addDays(today, wantUrgent ? 0 : CALM_DAYS);

  return move;
}
