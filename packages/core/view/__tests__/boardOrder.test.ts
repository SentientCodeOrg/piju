import { expect, it } from 'vitest';
import { orderBoardCards } from '../boardOrder';
const card = (id: number, dueDate: string | null, dueTime: string | null, priority = 'medium') => ({ id, dueDate, dueTime, priority });
it('keeps board order recoverable without mutating the frozen projection', () => {
  const cards = Object.freeze([card(1, null, null), card(2, '2026-09-20', '09:00')]);
  expect(orderBoardCards(cards, 'due').map(c => c.id)).toEqual([2, 1]);
  expect(orderBoardCards(cards, 'board').map(c => c.id)).toEqual([1, 2]);
});
it('orders dates then times, placing missing dates/times last and retaining ranked ties', () => {
  const cards = [card(1, null, '08:00'), card(2, '2026-09-21', null), card(3, '2026-09-20', null), card(4, '2026-09-20', '12:00'), card(5, '2026-09-20', '09:00'), card(6, '2026-09-20', '09:00'), card(7, null, null)];
  expect(orderBoardCards(cards, 'due').map(c => c.id)).toEqual([5, 6, 4, 3, 2, 1, 7]);
});
it('puts urgent first, uses the established unknown-priority fallback, and preserves ties', () => {
  const cards = ['low', 'medium', 'high', 'urgent', 'unknown', 'high'].map((priority, id) => card(id, null, null, priority));
  expect(orderBoardCards(cards, 'priority').map(c => c.id)).toEqual([3, 2, 5, 1, 4, 0]);
  expect(orderBoardCards([], 'priority')).toEqual([]);
});
