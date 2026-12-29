/** The held list's rows: the chip and the way back come from the facts, and only with a host that can clear the flags. */
import { expect, it, vi } from 'vitest';
import type { Card } from '@piju/core/view/cards';
import type { MyTasks } from '@piju/core/view/mine';
import { mineListGroups, type MineListWords, type MineRowFacts, type MineRowHooks } from '../mineList';

const card = { tenantId: 1, id: 7, title: 'Held', type: 'task', priority: 'medium', dueDate: null, parentTaskId: null, spaceId: 3, spaceName: 'Mine',
  workspaceName: null, pending: false, local: false, done: false, late: false, labels: [], assignee: null, blockedCount: 0, blockedTooltip: '', openSubtasks: 0 } as unknown as Card;
const data = { groups: [{ key: 'all', cards: [card] }], sections: [], taskSections: [], mineLabels: [], fields: [], fieldValues: {}, personalBoard: null, children: {}, promotedFrom: {}, nested: {} } as unknown as MyTasks;
const words = { columns: {}, priorities: {}, onlyMe: '', onBoards: () => '', subtaskOf: () => '', yes: '', no: '' } as unknown as MineListWords;
const facts = (held?: Map<string, string | null>): MineRowFacts => ({ canEdit: new Map(), boards: new Map(), visibility: new Map(), people: new Map(), labels: [], personal: new Set(), held });
const hooks = (onHeldBack?: MineRowHooks['onHeldBack']): MineRowHooks => ({ selecting: false, manual: false, disabled: false, picked: () => false, onHeldBack });
const rowOf = (held: Map<string, string | null> | undefined, onHeldBack?: MineRowHooks['onHeldBack']) =>
  mineListGroups(data, { today: '2026-10-12', words, facts: facts(held), heading: () => '', hooks: hooks(onHeldBack) }).groups[0].rows[0];

it('gives a snoozed row its chip and a someday row the other, and sends the card back', () => {
  const back = vi.fn();
  const snoozed = rowOf(new Map([['1:7', '2026-10-16']]), back).held!;
  expect(snoozed.chip).toBe('Until Fri 16 Oct');
  expect(snoozed.backLabel).toBe('Back to my lists');
  snoozed.onBack();
  expect(back).toHaveBeenCalledWith(card);

  expect(rowOf(new Map([['1:7', null]]), back).held!.chip).toBe('Someday');
});

it('draws nothing off the held list, or without a host to clear the flags', () => {
  expect(rowOf(undefined, vi.fn()).held).toBeUndefined();
  expect(rowOf(new Map([['1:7', null]])).held).toBeUndefined();
});
