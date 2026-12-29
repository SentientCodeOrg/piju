import { PRIORITY_ORDER, type Card } from './cards';

export type BoardOrder = 'board' | 'due' | 'priority';
type SortableCard = Pick<Card, 'dueDate' | 'dueTime' | 'priority'>;

/** A display order only. Stable ties retain the board's rank; never mutate its snapshot. */
export function orderBoardCards<T extends SortableCard>(cards: readonly T[], order: BoardOrder): T[] {
  const copy = [...cards];
  if (order === 'due') return copy.sort((a, b) => {
    if (a.dueDate === null || b.dueDate === null) return a.dueDate === b.dueDate ? 0 : a.dueDate === null ? 1 : -1;
    const day = a.dueDate.localeCompare(b.dueDate);
    if (day) return day;
    if (a.dueTime === null || b.dueTime === null) return a.dueTime === b.dueTime ? 0 : a.dueTime === null ? 1 : -1;
    return a.dueTime.localeCompare(b.dueTime);
  });
  if (order === 'priority') return copy.sort((a, b) => (PRIORITY_ORDER[b.priority] ?? 1) - (PRIORITY_ORDER[a.priority] ?? 1));
  return copy;
}
