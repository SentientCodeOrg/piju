/**
 * The web reaching the phone's rules, with rows from Postgres.
 *
 * ⚠️ THIS IS THE MIGRATION'S CENTRAL CLAIM, TESTED FOR THE FIRST TIME. "One
 * core, two clients" was true of the wire and the dates from Phase 1; the
 * view-models — 1,986 lines, the largest thing in the core, and where the
 * product's rules about what a screen SAYS actually live — were reachable only
 * through the phone's SQLite until Phase 4 split the shaping out of the
 * querying. These assertions run that shaping over rows shaped the way the
 * server sends them, in a browser runtime, with no database in the process.
 */

import { describe, expect, it } from 'vitest';

import { cardsFrom, shapeHome, shapeMyTasks, shapeSearch } from '@piju/core/view';

const TODAY = '2026-09-05';

/** A row exactly as `TaskSyncFeed` sends it and the controller selects it. */
function row(over: Record<string, unknown> = {}) {
  return {
    tenant_id: 1,
    id: 1,
    title: 'Send Q3 receipts',
    type: 'task',
    priority: 'normal',
    due_date: TODAY,
    due_time: null,
    duration_minutes: null,
    completed_at: null,
    parent_task_id: null,
    space_id: 7,
    assigned_to: null,
    space_name: 'Product',
    workspace_name: null,
    assignee_name: null,
    assignee_initials: null,
    ...over,
  } as never;
}

describe('cardsFrom, over rows the server sent', () => {
  it('turns server rows into the cards the core shapes', () => {
    const cards = cardsFrom([row()], TODAY);

    expect(cards).toHaveLength(1);
    expect(cards[0].title).toBe('Send Q3 receipts');
    expect(cards[0].spaceName).toBe('Product');
    expect(cards[0].done).toBe(false);
  });

  it('marks nothing pending, because the web has no local queue behind the page', () => {
    expect(cardsFrom([row()], TODAY)[0].pending).toBe(false);
  });

  it('hangs labels on the right card, keyed by workspace and task', () => {
    const cards = cardsFrom([row({ id: 1 }), row({ id: 2 })], TODAY, new Set(), [
      { tenant_id: 1, task_id: 2, id: 5, name: 'Urgent', color: '#f00' },
    ]);

    expect(cards[0].labels).toEqual([]);
    expect(cards[1].labels.map((l) => l.name)).toEqual(['Urgent']);
  });

  it('reads the day as the READER s, so a task due tonight is not yesterday in Auckland', () => {
    const cards = cardsFrom([row({ due_date: '2026-09-06' })], TODAY);
    const tomorrow = cardsFrom([row({ due_date: '2026-09-06' })], '2026-09-06');

    expect(cards[0].late).toBe(false);
    expect(tomorrow[0].dueDate).toBe('2026-09-06');
  });
});

describe('the core s view-models, over server rows', () => {
  it('shapes Home: the day, the backlog and what is waiting', () => {
    const cards = cardsFrom(
      [row({ id: 1, due_time: '09:00' }), row({ id: 2, due_date: '2026-08-01' }), row({ id: 3, type: 'approval', due_date: null })],
      TODAY
    );

    const home = shapeHome(cards, TODAY);

    expect(home.today.map((c) => c.id)).toEqual([1]);
    expect(home.late.count).toBe(1);
    expect(home.late.oldestLabel).not.toBeNull();
    expect(home.waiting.map((c) => c.id)).toEqual([3]);
  });

  it('shapes Home\'s Coming up over server rows: seven days, a day\'s first by id, a blocked task left out, and late.mineOldestLabel', () => {
    const cards = cardsFrom(
      [
        row({ id: 8, due_date: '2026-09-07' }), row({ id: 3, due_date: '2026-09-07' }), // two on one day: 3 leads
        row({ id: 4, due_date: '2026-09-08' }),                                         // blocked (below): not counted
        row({ id: 5, due_date: '2026-08-20' }),                                         // late, the reader's own
        row({ id: 6, due_date: '2026-08-01', assigned_to: 99 }),                        // a teammate's, older: not the bar's date
      ],
      TODAY,
      new Set(),
      [],
      [{ tenant_id: 1, blocked_task_id: 4, count: 1 }]
    );

    const home = shapeHome(cards, TODAY, cards.filter((card) => card.id !== 6));

    expect(home.comingUp.map((day) => day.day)).toEqual(['2026-09-06', '2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12']);
    expect(home.comingUp[1].count).toBe(2);
    expect(home.comingUp[1].first?.id).toBe(3);
    expect(home.comingUp[2].count).toBe(0);
    expect(home.late.mineCount).toBe(1);
    expect(home.late.mineOldestLabel).not.toBe(home.late.oldestLabel);
  });

  it('shapes My tasks: the same grouping the phone draws', () => {
    const cards = cardsFrom([row({ id: 1 }), row({ id: 2, due_date: '2026-08-01' })], TODAY);
    const mine = shapeMyTasks(cards, TODAY, { filter: null, workspaces: [], held: 0 });

    expect(mine.open).toBe(2);
    expect(mine.groups.flatMap((g) => g.cards).map((c) => c.id).sort()).toEqual([1, 2]);
  });

  it('shapes Search: the same order and the same cap', () => {
    const many = Array.from({ length: 300 }, (_, at) => row({ id: at + 1 }));
    const found = shapeSearch(cardsFrom(many, TODAY), 'receipts');

    expect(found.capped).toBe(true);
    expect(found.results.length).toBeLessThan(300);
  });
});
