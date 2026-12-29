import type { Card } from './cards';
import { UNASSIGNED, type Filters } from './search';
import { addDays } from '../when/day';
export type BoardFilters = Omit<Filters, 'spaceId'>;

/**
 * `Filters.due`'s own `[today, today+7)` / overdue rule, `taskFilterSql`'s own
 * edges — the two must agree about them, and `mine.ts`'s "Next 7 days" quick
 * chip is the third place that does.
 */
function inDueWindow(dueDate: string | null, window: 'overdue' | 'week', today: string): boolean {
  if (dueDate === null) return false;
  return window === 'overdue' ? dueDate < today : dueDate >= today && dueDate < addDays(today, 7);
}

/** Filter an already tenant/board/section-scoped snapshot without changing it.
 *
 * ⚠️ `today` IS OPTIONAL AND THE DUE WINDOW IS THE ONLY THING THAT NEEDS IT —
 * `taskFilterSql`'s own guard (`if (filters.due && today)`). A caller with no
 * `today` on hand still gets every other dimension filtered correctly; only a
 * `due` filter in force with no `today` passed is left unapplied rather than
 * thrown on.
 */
export function filterBoardCards<T extends Card>(cards: readonly T[], filters: BoardFilters, today?: string): T[] {
  return cards.filter(card =>
    (!filters.kind || card.type === filters.kind)
    && (filters.done == null || card.done === filters.done)
    && (filters.assigneeId == null || (filters.assigneeId === UNASSIGNED ? card.assignedTo === null : card.assignedTo === filters.assigneeId))
    // `UNASSIGNED` is "Unlabelled" — `SpaceFilters::UNLABELLED`, `mine.ts`'s own reading.
    && (filters.labelId == null || (filters.labelId === UNASSIGNED ? card.labels.length === 0 : card.labels.some(label => label.id === filters.labelId)))
    && (!filters.priority || card.priority === filters.priority)
    && (!filters.due || !today || inDueWindow(card.dueDate, filters.due, today))
  );
}
