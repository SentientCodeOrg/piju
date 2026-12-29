import { describe, expect, it } from 'vitest';

import { PullError, pull, pullPage } from '../pull';
import { TENANT_HEADER, type SyncPage, type WireResponse } from '../types';
import { recorded, replaying } from './fixtures';

const firstPage = recorded.syncFirst.body as SyncPage;

function page(overrides: Partial<SyncPage>, status = 200): WireResponse {
  return {
    status,
    headers: { [TENANT_HEADER]: '1' },
    body: {
      cursor: 'c0',
      reset: false,
      more: false,
      spaces: [],
      sections: [],
      tasks: [],
      links: [],
      labels: [],
      tombstones: { space: [], section: [], task: [] },
      ...overrides,
    },
  };
}

describe('pullPage, against a recorded answer', () => {
  it('decodes a first sync', async () => {
    const { transport } = replaying([recorded.syncFirst]);
    const { page: decoded, actedIn } = await pullPage(transport, { tenantId: 1 });

    expect(decoded.reset).toBe(true);
    expect(decoded.more).toBe(false);
    expect(decoded.spaces).toHaveLength(1);
    expect(decoded.sections).toHaveLength(2);
    expect(decoded.tasks).toHaveLength(2);
    expect(decoded.links).toHaveLength(2);
    expect(decoded.labels).toHaveLength(1);
    expect(actedIn).toBe(1);
  });

  /**
   * ⚠️ THE WORKSPACE IS NAMED ON EVERY REQUEST, NOT ASSUMED. Sending no header
   * makes the server act in the account's DEFAULT workspace — which is a phone
   * that shows exactly one of them and looks entirely healthy doing it.
   */
  it('always names the workspace it wants', async () => {
    const { transport, asked } = replaying([recorded.syncFirst]);
    await pullPage(transport, { tenantId: 7 });

    expect(asked[0].headers[TENANT_HEADER]).toBe('7');
  });

  it('sends no cursor on a first sync and the cursor afterwards', async () => {
    const { transport, asked } = replaying([recorded.syncFirst, recorded.syncIncremental]);

    await pullPage(transport, { tenantId: 1 });
    await pullPage(transport, { tenantId: 1, cursor: firstPage.cursor });

    expect(asked[0].query).toEqual({ habit_notes: '1', my_reminders: '1' });
    expect(asked[1].query).toEqual({ cursor: firstPage.cursor, habit_notes: '1', my_reminders: '1' });
  });

  /**
   * ⚠️ 403 IS THE SAME ANSWER FOR A WORKSPACE THAT IS NOT YOURS AND ONE THAT
   * DOES NOT EXIST, so it cannot be used to probe which ids are real — and a
   * client must not read it as "try another id".
   */
  it('refuses a workspace that is not this account\'s', async () => {
    const { transport } = replaying([recorded.tenantRefused]);

    await expect(pullPage(transport, { tenantId: 999999 })).rejects.toThrow(PullError);
  });

  it('refuses a body that is not the feed', async () => {
    const { transport } = replaying([{ status: 200, headers: {}, body: { tasks: [] } }]);

    await expect(pullPage(transport, { tenantId: 1 })).rejects.toThrow(/without cursor/);
  });

  it('refuses a cursor that is not opaque', async () => {
    const { transport } = replaying([page({ cursor: { t: 1 } as unknown as string })]);

    await expect(pullPage(transport, { tenantId: 1 })).rejects.toThrow(/opaque string/);
  });
});

describe('pull, walking the pages', () => {
  it('stops after one page when the server says there is no more', async () => {
    const { transport, asked } = replaying([recorded.syncFirst]);
    const result = await pull(transport, { tenantId: 1 });

    expect(asked).toHaveLength(1);
    expect(result.pages).toBe(1);
    expect(result.reset).toBe(true);
    expect(result.cursor).toBe(firstPage.cursor);
  });

  /**
   * ⚠️ THE CURSOR KEPT IS THE LAST PAGE'S, NOT THE FIRST'S. A cursor that came
   * with a capped page is a position part-way through a sweep; storing it as
   * though the sweep had finished skips every row the later pages carried.
   */
  it('walks more to exhaustion and keeps only the final cursor', async () => {
    const { transport, asked } = replaying([
      page({ cursor: 'c1', more: true, reset: true, tasks: [{ id: 1 } as never] }),
      page({ cursor: 'c2', more: true, tasks: [{ id: 2 } as never] }),
      page({ cursor: 'c3', more: false, tasks: [{ id: 3 } as never] }),
    ]);

    const result = await pull(transport, { tenantId: 1 });

    expect(result.pages).toBe(3);
    expect(result.cursor).toBe('c3');
    expect(result.tasks.map((task) => task.id)).toEqual([1, 2, 3]);
    expect(asked.map((request) => request.query?.cursor)).toEqual([undefined, 'c1', 'c2']);
  });

  it('accumulates activity across pages, and a later activity_reset discards what came before it', async () => {
    const row = (id: number) => ({ id, task_id: null, space_id: 1, actor_id: 2, type: 'space_renamed', at: '2026-09-24T10:00:00+00:00', text: 'x' });
    const { transport } = replaying([
      page({ cursor: 'c1', more: true, activity: [row(1)] }),
      page({ cursor: 'c2', more: true, activity_reset: true, activity: [row(2)], activity_seen: { at: null } }),
      page({ cursor: 'c3', more: false, activity: [row(3)], activity_people: { 2: 'Marta' } }),
    ]);

    const result = await pull(transport, { tenantId: 1 });

    expect(result.activity?.map((one) => one.id)).toEqual([2, 3]);
    expect(result.activityReset).toBe(true);
    expect([result.activitySeen, result.activityPeople]).toEqual([{ at: null }, { 2: 'Marta' }]);
  });

  it('reads the last space history and distinguishes an empty history from an older server', async () => {
    const { transport } = replaying([
      page({ cursor: 'c1', more: true, space_visits: { '1:10': 1000 } }),
      page({ cursor: 'c2', more: false, space_visits: {} }),
    ]);
    expect((await pull(transport, { tenantId: 1 })).spaceVisits).toEqual({});
    const older = replaying([page({ cursor: 'old', more: false })]);
    expect((await pull(older.transport, { tenantId: 1 })).spaceVisits).toBeUndefined();
  });

  it('asks for habit_notes on every page, so the server sends and marks them', async () => {
    const { transport, asked } = replaying([page({ cursor: 'c1', more: true }), page({ cursor: 'c2', more: false })]);

    await pull(transport, { tenantId: 1 });

    expect(asked.map((request) => request.query?.habit_notes)).toEqual(['1', '1']);
  });

  it('asks for my_reminders on every page and keeps the last page that carried them', async () => {
    const said = [{ tenant_id: 1, task_id: 5, offset: 30 }, { tenant_id: 2, task_id: 9, at: '2026-09-26T07:00:00+00:00' }];
    const { transport, asked } = replaying([page({ cursor: 'c1', more: true, my_reminders: said }), page({ cursor: 'c2', more: false })]);

    expect((await pull(transport, { tenantId: 1 })).myReminders).toEqual(said);
    expect(asked.map((request) => request.query?.my_reminders)).toEqual(['1', '1']);
  });

  it('keeps home_latest from the last page that carried it', async () => {
    const said = { assigned: [{ tenant_id: 1, task_id: 5, space_name: 'Gala', at: null }], demo_spaces: [], space_cards: { 1: 10 } };
    const { transport } = replaying([page({ cursor: 'c1', more: true, home_latest: said }), page({ cursor: 'c2', more: false })]);

    expect((await pull(transport, { tenantId: 1 })).homeLatest).toEqual(said);
  });

  it('keeps reminders from the last page that carried it', async () => {
    const said = { zone: 'Europe/Rome', all_day_hour: 9, push: true };
    const { transport } = replaying([page({ cursor: 'c1', more: true, reminders: said }), page({ cursor: 'c2', more: false })]);

    expect((await pull(transport, { tenantId: 1 })).reminders).toEqual(said);
  });

  it('takes reset from the first page only', async () => {
    const { transport } = replaying([
      page({ cursor: 'c1', more: true, reset: true }),
      page({ cursor: 'c2', more: false, reset: false }),
    ]);

    expect((await pull(transport, { tenantId: 1 })).reset).toBe(true);
  });

  /**
   * ⚠️ `links` AND `labels` ARE THE LAST PAGE'S WHOLE SET, NEVER A UNION. Both
   * are sent complete every time because neither table can report a change or a
   * delete — absence from the set IS the tombstone — so a union would restore
   * exactly the row the absence was reporting gone.
   */
  it('keeps the last page\'s whole sets rather than merging them', async () => {
    const { transport } = replaying([
      page({ cursor: 'c1', more: true, links: [{ task_id: 1 } as never, { task_id: 2 } as never] }),
      page({ cursor: 'c2', more: false, links: [{ task_id: 1 } as never] }),
    ]);

    const result = await pull(transport, { tenantId: 1 });

    expect(result.links.map((link) => link.task_id)).toEqual([1]);
  });

  /**
   * ⚠️ THE READER'S OWN BOARD IS A WHOLE-SET FIELD TOO, so it is the last
   * page's answer like the sets above — and `undefined` where the server
   * never sent the key at all, which is a different claim from `null` and the
   * only thing that makes My tasks say it has not been told. See
   * `SyncPage.personal_space_id`.
   */
  it('keeps the last page’s own board, and stays silent when no page named one', async () => {
    const { transport } = replaying([
      page({ cursor: 'c1', more: true, personal_space_id: 4 }),
      page({ cursor: 'c2', more: false, personal_space_id: 5 }),
    ]);

    expect((await pull(transport, { tenantId: 1 })).personalSpaceId).toBe(5);

    const older = replaying([page({ cursor: 'c1', more: false })]);

    expect((await pull(older.transport, { tenantId: 1 })).personalSpaceId).toBeUndefined();
  });

  /**
   * ⚠️ THE LAST PAGE'S ANSWER, LIKE `personal_space_id` ABOVE, and
   * `undefined` when no page named it — the default workspace always sends
   * it, but every other workspace's answer omits the key for ever.
   */
  it('keeps the last page\'s home arrangement, and stays silent when no page named one', async () => {
    const cards = { stacks: [['today_plan']], stock: [['today_plan']] };

    const { transport } = replaying([
      page({ cursor: 'c1', more: true, home_cards: { stacks: [['files']], stock: [['files']] } }),
      page({ cursor: 'c2', more: false, home_cards: cards }),
    ]);

    expect((await pull(transport, { tenantId: 1 })).homeCards).toEqual(cards);

    const older = replaying([page({ cursor: 'c1', more: false })]);

    expect((await pull(older.transport, { tenantId: 1 })).homeCards).toBeUndefined();
  });

  /** The recorded fixture — the contract's own answer, not one typed here. */
  it('decodes the recorded arrange-and-pull fixture', async () => {
    const { transport } = replaying([recorded.syncAfterArrangeHome]);

    const result = await pull(transport, { tenantId: 1 });

    expect(result.homeCards?.stacks).toEqual([
      ['today_plan', '-badges'],
      ['blocked', 'assigned', 'approvals', 'mentions'],
      ['notes', 'files'],
      ['space1'],
    ]);
    expect(result.homeCards?.stock[0]).toEqual(['today_plan', 'badges']);
  });

  it('decodes the recorded focus preferences, and stays silent when no page named them', async () => {
    const { transport } = replaying([recorded.syncWithFocusPreferences]);

    expect((await pull(transport, { tenantId: 1 })).focusPreferences).toEqual({
      focus_minutes: 45, break_minutes: 10, log_time: true, chosen: true,
      default_focus_minutes: 25, default_break_minutes: 5,
    });

    const older = replaying([page({ cursor: 'c1', more: false })]);

    expect((await pull(older.transport, { tenantId: 1 })).focusPreferences).toBeUndefined();
  });

  it('decodes the recorded day priorities and week intentions, and stays silent when no page named them', async () => {
    const { transport } = replaying([recorded.syncWithDayFocus]);
    const result = await pull(transport, { tenantId: 1 });

    expect(result.dayPriorities).toEqual([{ day: '2026-10-19', title: 'Send the investor update', task_id: 1, tenant_id: 1 }]);
    expect(result.weekIntentions).toEqual([
      { monday: '2026-10-19', position: 1, title: 'Ship the billing page' },
      { monday: '2026-10-19', position: 2, title: 'Hire the second designer' },
    ]);

    const older = await pull(replaying([page({ cursor: 'c1', more: false })]).transport, { tenantId: 1 });

    expect(older.dayPriorities).toBeUndefined();
    expect(older.weekIntentions).toBeUndefined();
  });

  it('unions the tombstones across pages', async () => {
    const { transport } = replaying([
      page({ cursor: 'c1', more: true, tombstones: { space: [9], section: [], task: [1, 2] } }),
      page({ cursor: 'c2', more: false, tombstones: { space: [9], section: [4], task: [3] } }),
    ]);

    const result = await pull(transport, { tenantId: 1 });

    // ⚠️ `note` IS ALWAYS PRESENT ON THE WAY OUT AND OPTIONAL ON THE WAY IN.
    // A server a version behind sends no such bucket; this walk normalises
    // that to an empty one so `applyPull` never has to ask which it got.
    expect(result.tombstones).toEqual({ space: [9], section: [4], task: [1, 2, 3], note: [], comment: [], time_entry: [] });
  });

  /**
   * ⚠️ A CURSOR THAT DOES NOT MOVE IS AN INFINITE LOOP, NOT A SLOW SWEEP — and
   * the cost of trusting it is a phone pulling for ever on mobile data.
   */
  it('refuses to loop on a cursor that never advances', async () => {
    const { transport } = replaying([
      page({ cursor: 'c1', more: true }),
      page({ cursor: 'c1', more: true }),
    ]);

    await expect(pull(transport, { tenantId: 1, cursor: 'c1' })).rejects.toThrow(/same cursor/);
  });

  it('refuses to page past its own ceiling', async () => {
    const answers = Array.from({ length: 5 }, (_, index) => page({ cursor: `c${index}`, more: true }));
    const { transport } = replaying(answers);

    await expect(pull(transport, { tenantId: 1, maxPages: 3 })).rejects.toThrow(/still paging/);
  });

  it('reports the workspace the server says it acted in', async () => {
    const { transport } = replaying([recorded.syncIncrementalEmpty]);

    expect((await pull(transport, { tenantId: 1 })).actedIn).toBe(1);
  });
});
