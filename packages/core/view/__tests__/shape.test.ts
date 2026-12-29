/**
 * The shaping half, with no database anywhere near it.
 *
 * ⚠️ THIS FILE IS THE CLAIM THE SPLIT WAS MADE FOR. Every other test in this
 * directory opens a SQLite database, writes rows and reads a screen back — which
 * is right for the phone and proves nothing about whether a second client could
 * use these rules. These call the same rules with plain arrays, exactly as the
 * web does with rows out of Postgres. If one of them ever needs a `Db` to run,
 * the split has quietly come undone.
 *
 * ⚠️ AND THE FIXTURES ARE HAND-BUILT, ON PURPOSE. Building them through the
 * store would put the store back in the dependency chain and make this file a
 * slower copy of `views.test.ts`.
 */

import { describe, expect, it } from 'vitest';

import { shapeHome } from '../home';
import { shapeMyTasks } from '../mine';
import { shapeSearch } from '../search';
import { wearLabels, type Card } from '../cards';
import { addDays } from '../../when/day';

const TODAY = '2026-09-05';

function card(over: Partial<Card> = {}): Card {
  return {
    tenantId: 1,
    id: 1,
    openSubtasks: 0,
    title: 'Send Q3 receipts',
    type: 'task',
    priority: 'normal',
    dueDate: TODAY,
    dueTime: null,
    durationMinutes: null,
    completedAt: null,
    parentTaskId: null,
    spaceId: 7,
    spaceName: 'Product',
    workspaceName: null,
    pending: false,
    local: false,
    done: false,
    late: false,
    when: null,
    labels: [],
    assignedTo: null,
    assignee: null,
    blockedCount: 0,
    blockedTooltip: '',
    ...over,
  };
}

describe('shapeHome', () => {
  it('cuts Today from the reader’s own cards: open, not approvals, timed and all-day', () => {
    const mine = [
      card({ id: 1, dueTime: '14:00' }),
      card({ id: 2, dueTime: '09:00' }),
      card({ id: 3, dueTime: null }),
      card({ id: 5, dueTime: '11:00', done: true }),
      card({ id: 6, dueTime: '12:00', type: 'approval' }),
    ];
    const home = shapeHome([...mine, card({ id: 4, dueTime: '10:00' })], TODAY, mine);

    // Someone else's task (4) is in `cards` but not in `mine`, so it stays out.
    expect(home.today.map((c) => c.id).sort()).toEqual([1, 2, 3]);
  });

  it('reads the day, the backlog and what is waiting, from cards alone', () => {
    const home = shapeHome(
      [
        card({ id: 1 }),
        card({ id: 2, dueDate: '2026-08-01', late: true }),
        card({ id: 3, type: 'approval', dueDate: null }),
      ],
      TODAY
    );

    expect(home.today.map((c) => c.id)).toEqual([1]);
    expect(home.late.count).toBe(1);
    expect(home.late.oldest).toBe('2026-08-01');
    expect(home.waiting.map((c) => c.id)).toEqual([3]);
  });

  it('offers the four shift landings, and says where the last one lands', () => {
    // TODAY is a Saturday: tomorrow (Sun) and Monday are two different days,
    // so all four survive the dedupe.
    const home = shapeHome([card({ dueDate: '2026-08-01', late: true })], TODAY);

    expect(home.late.options.map((o) => o.key)).toEqual(['today', 'tomorrow', 'monday', 'next-week']);
    expect(home.late.options[0].day).toBe(TODAY);
    expect(home.late.options[0].count).toBe(1);
    expect(home.late.options[0].lastLands).toBe(TODAY);
  });

  it('drops a later option whose day is already taken — on a Sunday, tomorrow IS Monday', () => {
    const SUNDAY = '2026-09-06';
    const home = shapeHome([card({ dueDate: '2026-08-01', late: true })], SUNDAY);

    expect(home.late.options.map((o) => o.key)).toEqual(['today', 'tomorrow', 'next-week']);
    expect(home.late.options[1].day).toBe('2026-09-07');
  });

  it('counts moves per option, not the late total — starting later can move what starting today would leave alone', () => {
    // The oldest ("the anchor") already sits on TODAY — an edge no real
    // `card.late` (strictly `due < today`) reaches on its own, but exactly
    // the boundary `HomeScreen::shift()`'s own comment names: starting the
    // run on the anchor's own day moves nothing; one day later moves it all.
    const home = shapeHome([
      card({ id: 1, dueDate: TODAY, late: true }),
      card({ id: 2, dueDate: addDays(TODAY, 3), late: true }),
    ], TODAY);

    const today = home.late.options.find((o) => o.key === 'today')!;
    const tomorrow = home.late.options.find((o) => o.key === 'tomorrow')!;

    expect(today.count).toBe(0);
    expect(today.lastLands).toBeNull();
    expect(tomorrow.count).toBe(2);
  });

  it('follows the reader’s first day for the shift options, pinned to today’s own output at the default — plan D6', () => {
    const cards = [card({ dueDate: '2026-08-01', late: true })];

    expect(shapeHome(cards, TODAY).late.options).toEqual(shapeHome(cards, TODAY, undefined, undefined, 1).late.options);

    // TODAY (2026-09-05) is a Saturday: "next week" anchors off the next
    // Sunday (the 6th) instead of the next Monday when `first = 7`, so it
    // lands a week earlier than the default's own Sep 14.
    const sundayFirst = shapeHome(cards, TODAY, undefined, undefined, 7).late.options;

    expect(sundayFirst.find((o) => o.key === 'next-week')?.day).toBe('2026-09-13');
  });

  it('the "monday"-keyed option stays Monday whatever the reader’s first day is — plan §3, only "next week" follows `first`', () => {
    const cards = [card({ dueDate: '2026-08-01', late: true })];
    const monday = shapeHome(cards, TODAY).late.options.find((o) => o.key === 'monday');

    expect(monday?.day).toBe('2026-09-07');

    for (const first of [1, 6, 7]) {
      const found = shapeHome(cards, TODAY, undefined, undefined, first).late.options.find((o) => o.key === 'monday');

      expect(found?.day).toBe('2026-09-07');
    }

    // "Next week" DOES move with `first` — the one entry plan §3 names.
    expect(shapeHome(cards, TODAY, undefined, undefined, 1).late.options.find((o) => o.key === 'next-week')?.day).toBe('2026-09-14');
    expect(shapeHome(cards, TODAY, undefined, undefined, 6).late.options.find((o) => o.key === 'next-week')?.day).toBe('2026-09-19');
    expect(shapeHome(cards, TODAY, undefined, undefined, 7).late.options.find((o) => o.key === 'next-week')?.day).toBe('2026-09-13');
  });

  it('says nothing is late over a clean day', () => {
    const home = shapeHome([card()], TODAY);

    expect(home.late.count).toBe(0);
    expect(home.late.oldest).toBeNull();
  });
});

describe('shapeMyTasks', () => {
  const around = { filter: null, workspaces: [], held: 0 };

  it('groups the cards and counts what is open', () => {
    const mine = shapeMyTasks([card({ id: 1 }), card({ id: 2, dueDate: '2026-08-01', late: true })], TODAY, around);

    expect(mine.open).toBe(2);
    expect(mine.groups.length).toBeGreaterThan(0);
    expect(mine.groups.flatMap((g) => g.cards).map((c) => c.id).sort()).toEqual([1, 2]);
  });

  // ⚠️ REWRITTEN — this pinned the desktop's own defect (the "only if due
  // today" rule `matches()`'s own docblock in `packages/core/view/mine.ts`
  // now disowns), never a rule the phone or the web actually follow.
  // `SpaceFilters::hideDone` in the web only ever asks `whereNull
  // ('completed_at')`; it has no due-date clause to violate.
  it('draws completed work by default whatever its due date', () => {
    const done = card({ id: 9, done: true, completedAt: '2026-09-05T09:00:00Z' });
    const dueToday = shapeMyTasks([done], TODAY, around);
    const dueEarlier = shapeMyTasks([{ ...done, dueDate: '2026-08-01' }], TODAY, around);

    expect(dueToday.groups.flatMap((g) => g.cards).map((c) => c.id)).toEqual([9]);
    expect(dueEarlier.groups.flatMap((g) => g.cards).map((c) => c.id)).toEqual([9]);
  });

  it('with hideDone, drops a completed task even one finished today', () => {
    const done = card({ id: 9, done: true, completedAt: '2026-09-05T09:00:00Z' });
    const shown = { ...around, narrow: { hideDone: true } };

    expect(shapeMyTasks([done], TODAY, shown).groups.flatMap((g) => g.cards)).toEqual([]);
  });

  it('withholds the workspace chips from somebody in one workspace', () => {
    const one = shapeMyTasks([card()], TODAY, { ...around, workspaces: [{ tenantId: 1, name: 'A', isDefault: true }] });

    expect(one.workspaces).toEqual([]);
  });

  describe('the widened sort vocabulary — TaskSort::MINE_OPTIONS, over what Card can answer', () => {
    // Same due date on every card so only the new key breaks the tie.
    const a = card({ id: 1, title: 'Zebra', priority: 'low', spaceName: 'Zed', workspaceName: 'Zed HQ' });
    const b = card({ id: 2, title: 'Apple', priority: 'urgent', spaceName: 'Alpha', workspaceName: 'Alpha HQ' });

    it('sorts by label, unlabelled last, and reverses on desc', () => {
      const labelled = { ...a, labels: [{ id: 1, name: 'Zeta', color: null }] };
      const other = { ...b, labels: [{ id: 2, name: 'Ant', color: null }] };
      const bare = card({ id: 3, title: 'Bare' });

      const asc = shapeMyTasks([labelled, other, bare], TODAY, { ...around, sort: 'label' });
      expect(asc.groups.flatMap((g) => g.cards).map((c) => c.id)).toEqual([2, 1, 3]);

      const desc = shapeMyTasks([labelled, other, bare], TODAY, { ...around, sort: 'label', direction: 'desc' });
      expect(desc.groups.flatMap((g) => g.cards).map((c) => c.id)).toEqual([1, 2, 3]);
    });

    it('sorts by completed date, newest first, unfinished last, whatever the direction', () => {
      const older = card({ id: 1, done: true, completedAt: '2026-09-01T09:00:00Z' });
      const newer = card({ id: 2, done: true, completedAt: '2026-09-04T09:00:00Z' });
      const open = card({ id: 3 });

      const asc = shapeMyTasks([older, newer, open], TODAY, { ...around, sort: 'completed' });
      expect(asc.groups.flatMap((g) => g.cards).map((c) => c.id)).toEqual([2, 1, 3]);

      const desc = shapeMyTasks([older, newer, open], TODAY, { ...around, sort: 'completed', direction: 'desc' });
      expect(desc.groups.flatMap((g) => g.cards).map((c) => c.id)).toEqual([1, 2, 3]);
    });

    it('sorts by space name, and by workspace name', () => {
      const bySpace = shapeMyTasks([a, b], TODAY, { ...around, sort: 'space' });
      expect(bySpace.groups.flatMap((g) => g.cards).map((c) => c.id)).toEqual([2, 1]);

      const byWorkspace = shapeMyTasks([a, b], TODAY, { ...around, sort: 'workspace' });
      expect(byWorkspace.groups.flatMap((g) => g.cards).map((c) => c.id)).toEqual([2, 1]);
    });

    it('reverses title and priority on desc', () => {
      const byTitle = shapeMyTasks([a, b], TODAY, { ...around, sort: 'title', direction: 'desc' });
      expect(byTitle.groups.flatMap((g) => g.cards).map((c) => c.id)).toEqual([1, 2]);

      // Priority's natural order is urgent-first; desc flips to low-first.
      const byPriority = shapeMyTasks([a, b], TODAY, { ...around, sort: 'priority', direction: 'desc' });
      expect(byPriority.groups.flatMap((g) => g.cards).map((c) => c.id)).toEqual([1, 2]);
    });
  });

  describe('the widened group vocabulary — TaskGrouping::MINE_OPTIONS, over what Card can answer', () => {
    it('groups by priority, strongest first, and drops empty buckets', () => {
      const cards = [card({ id: 1, priority: 'low' }), card({ id: 2, priority: 'urgent' }), card({ id: 3, priority: 'urgent' })];
      const mine = shapeMyTasks(cards, TODAY, { ...around, group: 'priority' });

      expect(mine.groups.map((g) => g.label)).toEqual(['Urgent', 'Low']);
      expect(mine.groups[0].cards.map((c) => c.id)).toEqual([2, 3]);
    });

    it('groups by assignee, A to Z, unassigned last', () => {
      const cards = [
        card({ id: 1, assignedTo: null }),
        card({ id: 2, assignedTo: 5, assignee: { id: 5, name: 'Zed', initials: 'Z' } }),
        card({ id: 3, assignedTo: 6, assignee: { id: 6, name: 'Ann', initials: 'A' } }),
      ];
      const mine = shapeMyTasks(cards, TODAY, { ...around, group: 'assignee' });

      expect(mine.groups.map((g) => g.label)).toEqual(['Ann', 'Zed', 'Unassigned']);
    });

    it('groups by label, A to Z, unlabelled last', () => {
      const cards = [
        card({ id: 1, labels: [] }),
        card({ id: 2, labels: [{ id: 1, name: 'Zeta', color: null }] }),
        card({ id: 3, labels: [{ id: 2, name: 'Ant', color: null }] }),
      ];
      const mine = shapeMyTasks(cards, TODAY, { ...around, group: 'label' });

      expect(mine.groups.map((g) => g.label)).toEqual(['Ant', 'Zeta', 'No label']);
    });

    it('groups by space, A to Z, no-space last', () => {
      const cards = [
        card({ id: 1, spaceId: 1, spaceName: null }),
        card({ id: 2, spaceId: 2, spaceName: 'Zed' }),
        card({ id: 3, spaceId: 3, spaceName: 'Alpha' }),
      ];
      const mine = shapeMyTasks(cards, TODAY, { ...around, group: 'space' });

      expect(mine.groups.map((g) => g.label)).toEqual(['Alpha', 'Zed', 'No space']);
    });
  });
});

describe('shapeSearch', () => {
  it('orders the answer and reports when it was cut short', () => {
    const many = Array.from({ length: 300 }, (_, at) => card({ id: at + 1 }));
    const found = shapeSearch(many, 'receipts');

    expect(found.query).toBe('receipts');
    expect(found.waiting).toBe(false);
    expect(found.capped).toBe(true);
    expect(found.results.length).toBeLessThan(many.length);
  });

  it('is not capped when everything fits', () => {
    expect(shapeSearch([card()], 'receipts').capped).toBe(false);
  });
});

describe('wearLabels', () => {
  it('hangs each label on the card that wears it', () => {
    const worn = wearLabels(
      [card({ id: 1 }), card({ id: 2 })],
      [{ tenant_id: 1, task_id: 2, id: 5, name: 'Urgent', color: '#f00' }]
    );

    expect(worn[0].labels).toEqual([]);
    expect(worn[1].labels).toEqual([{ id: 5, name: 'Urgent', color: '#f00' }]);
  });

  it('keys by the workspace AND the task, because two workspaces are two id spaces', () => {
    const worn = wearLabels(
      [card({ tenantId: 1, id: 12 }), card({ tenantId: 2, id: 12 })],
      [{ tenant_id: 2, task_id: 12, id: 5, name: 'Urgent', color: null }]
    );

    expect(worn[0].labels).toEqual([]);
    expect(worn[1].labels.map((l) => l.name)).toEqual(['Urgent']);
  });
});
