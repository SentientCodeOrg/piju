/**
 * A of `dev-docs/2026-09-24-desktop-focus-plan-habits-stats-activity.md`:
 * the desktop's own `/activity`, mounted from the web's own `ActivityView`
 * with the web's `ActivityFilters`/`ViewSwitchTabs`. Local 7/30 days off
 * `activityScreen()`; 90/365 through the online read, paged; the seen mark
 * per `ActivityController.php:190`'s own rule.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_REGION, publishRegion } from '../../region';
import { clockLabel, localMoment } from '@piju/core/when/format';
import type { Db } from '@piju/core/store/db';
import type { WireRequest, WireResponse } from '@piju/core/wire/types';
import { entries } from '@piju/core/store/queue';
import { markActivitySeen } from '@piju/core/actions/write';
import { storedActivitySeen } from '@piju/core/store/store';
import { activityLabels } from '@piju/ui/generated/activity';
import { GALA, MARTA, STUDIO } from '@piju/core/view/__tests__/world';
import { DesktopWork } from '../../screens/DesktopWork';
import { Activity } from '../Activity';
import { workLabels } from '../../screens/workLabels';
import { localDb, TODAY } from './fixture';

/** One `commented` row on task 1 ("Send the caterer the final headcount", Gala/board 10), actor 501 ("Owner"). */
// ⚠️ THE ACTOR IS MARTA (502), NEVER ME (501) — `unseenCount()`'s own
// `unseenFrom()` counts OTHER people's acts, never the reader's own
// (`view/activity.ts`'s own docblock: "other people's acts"). Seeding the
// reader's own id here would silently zero every badge assertion.
async function seedActivity(db: Db, over: { id?: number; at?: string; text?: string } = {}) {
  const id = over.id ?? 1;
  await db.run(
    'insert into activity (tenant_id, id, task_id, space_id, actor_id, type, at, text) values (?,?,?,?,?,?,?,?)',
    [GALA, id, 1, null, MARTA, 'commented', over.at ?? '2026-09-04T10:00:00+00:00', over.text ?? 'left a comment']
  );
  await db.run('insert or replace into activity_people (id, name) values (?, ?)', [MARTA, 'Marta Rossi']);
}

const queuedSeen = async (db: Db) => (await entries(db, GALA)).filter((entry) => entry.type === 'activity.seen');

afterEach(() => publishRegion(DEFAULT_REGION));

describe('the desktop\'s own Activity (A)', () => {
  it('a subject opens the task drawer', async () => {
    const db = await localDb();
    await seedActivity(db);
    const onOpenTask = vi.fn();

    render(<Activity db={db} today={TODAY} revision={0} online={false} lens={null} labels={workLabels()}
      onOpenTask={onOpenTask} onOpenBoard={vi.fn()} />);

    const subject = await screen.findByTestId(/^activity-subject-/);
    fireEvent.click(subject);

    expect(onOpenTask).toHaveBeenCalledWith({ tenantId: GALA, taskId: 1 });
  });

  it('the board tab (`space` set) never queues a seen mark, even after it renders', async () => {
    const db = await localDb();
    await seedActivity(db);

    render(<Activity db={db} today={TODAY} revision={0} online={false} lens={null} labels={workLabels()}
      space={{ tenantId: GALA, spaceId: 10 }} onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);

    await screen.findByTestId(/^activity-subject-/);
    // Give any stray effect a tick to (wrongly) fire before asserting nothing did.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(await queuedSeen(db)).toHaveLength(0);
    expect(await storedActivitySeen(db)).toBeNull();
  });

  it('a lensed open never marks; an unlensed open of the same screen does', async () => {
    // Two SEPARATE mounts, not a `rerender` of one — a lens change while
    // already open is not a fresh "open" (this file's own docblock: the mark
    // fires on mount), so each case gets its own component instance, the way
    // navigating away and back would in `DesktopWork.tsx`.
    const db = await localDb();
    await seedActivity(db);

    const lensed = render(<Activity db={db} today={TODAY} revision={0} online={false} lens={GALA} labels={workLabels()}
      onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);
    await lensed.findByTestId(/^activity-subject-/);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await queuedSeen(db)).toHaveLength(0);
    lensed.unmount();

    render(<Activity db={db} today={TODAY} revision={0} online={false} lens={null} labels={workLabels()}
      onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);

    await waitFor(async () => expect(await queuedSeen(db)).toHaveLength(1));
  });

  it('90 and 365 days page through the online read', async () => {
    const db = await localDb();
    const requests: WireRequest[] = [];
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      requests.push(request);
      if (request.path === '/api/v1/activity?days=90') {
        return {
          status: 200, headers: {}, body: {
            activity: [{ id: 1, task_id: 1, space_id: null, actor_id: 501, type: 'commented', at: '2026-06-01T10:00:00+00:00', text: 'a first page comment' }],
            activity_people: { '501': 'Owner' }, more: true, next: '2026-06-01 10:00:00|1',
          },
        };
      }
      if (request.path.startsWith('/api/v1/activity?days=90&cursor=')) {
        return {
          status: 200, headers: {}, body: {
            activity: [{ id: 2, task_id: 1, space_id: null, actor_id: 501, type: 'commented', at: '2026-05-01T10:00:00+00:00', text: 'a second page comment' }],
            activity_people: { '501': 'Owner' }, more: false, next: null,
          },
        };
      }
      throw new Error(`Unexpected request: ${request.method} ${request.path}`);
    };

    render(<Activity db={db} today={TODAY} revision={0} online transport={transport} lens={null} labels={workLabels()}
      onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);

    fireEvent.change(screen.getByTestId('activity-filter-window'), { target: { value: '90' } });
    await screen.findByText('a first page comment');
    expect(screen.queryByText('a second page comment')).toBeNull();

    fireEvent.click(screen.getByTestId('activity-more'));
    await screen.findByText('a second page comment');

    expect(requests.filter((r) => r.path === '/api/v1/activity?days=90')).toHaveLength(1);
  });

  it('90/365 shows the offline note when there is no connection', async () => {
    const db = await localDb();

    render(<Activity db={db} today={TODAY} revision={0} online={false} lens={null} labels={workLabels()}
      onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);

    fireEvent.change(screen.getByTestId('activity-filter-window'), { target: { value: '365' } });

    expect((await screen.findByTestId('activity-offline')).textContent).toBe('Needs a connection');
  });

  it('keeps space filtering through longer windows and pagination, even for tasks absent locally', async () => {
    const db = await localDb();
    const requests: WireRequest[] = [];
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      requests.push(request);
      const query = new URL(request.path, 'https://piju.test').searchParams;
      const page = query.has('cursor') ? 'second' : 'first';
      return { status: 200, headers: {}, body: {
        activity: [{ id: page === 'first' ? 91 : 92, tenant_id: GALA, task_id: page === 'first' ? 999999 : 999998, space_id: null,
          actor_id: 501, type: 'commented', at: '2026-06-01T10:00:00+00:00', text: `${query.get('days')} ${page} old task` }],
        activity_people: { '501': 'Owner' }, more: page === 'first', next: page === 'first' ? 'cursor' : null,
      } };
    };
    render(<Activity db={db} today={TODAY} revision={0} online transport={transport} lens={null} labels={workLabels()}
      filters={{ spaceId: 10 }} onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);
    fireEvent.change(screen.getByTestId('activity-filter-window'), { target: { value: '90' } });
    await screen.findByText('90 first old task');
    expect((screen.getByTestId('activity-filter-board') as HTMLSelectElement).value).toBe('10');
    fireEvent.click(screen.getByTestId('activity-more'));
    await screen.findByText('90 second old task');
    fireEvent.change(screen.getByTestId('activity-filter-window'), { target: { value: '365' } });
    await screen.findByText('365 first old task');
    expect(requests.map(request => request.path)).toEqual([
      '/api/v1/activity?days=90&space=10', '/api/v1/activity?days=90&cursor=cursor&space=10', '/api/v1/activity?days=365&space=10',
    ]);
  });

  it('discards a pending history page when its space filter changes', async () => {
    const db = await localDb();
    let finishOld!: (response: WireResponse) => void;
    const answer = (text: string): WireResponse => ({ status: 200, headers: {}, body: {
      activity: [{ id: 1, tenant_id: GALA, task_id: null, space_id: 10, actor_id: 501, type: 'space_renamed',
        at: '2026-06-01T10:00:00+00:00', text }], activity_people: {}, more: false, next: null,
    } });
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      if (request.path.endsWith('&space=10')) return answer('Filtered history');
      return new Promise(resolve => { finishOld = resolve; });
    };
    render(<Activity db={db} today={TODAY} revision={0} online transport={transport} lens={null} labels={workLabels()}
      filters={{ days: 90 }} onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);
    await waitFor(() => expect(finishOld).toBeTypeOf('function'));
    await waitFor(() => expect(screen.getByTestId('activity-filter-board').querySelector('option[value="10"]')).not.toBeNull());
    fireEvent.change(screen.getByTestId('activity-filter-board'), { target: { value: '10' } });
    await screen.findByText('Filtered history');
    await act(async () => { finishOld(answer('Stale unfiltered history')); });
    expect(screen.queryByText('Stale unfiltered history')).toBeNull();
    expect(screen.getByText('Filtered history')).toBeTruthy();
  });

  it('opening straight into the 90/365-day window never marks (matches `online()`\'s own rule)', async () => {
    const db = await localDb();
    await seedActivity(db);

    render(<Activity db={db} today={TODAY} revision={0} online={false} lens={null} labels={workLabels()}
      filters={{ days: 90 }} onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);

    await screen.findByTestId('activity-offline');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(await queuedSeen(db)).toHaveLength(0);
  });

  it('the app bar bell clears after an unlensed open, and updates after a pull', async () => {
    // Real-clock relative, not the fixture's `TODAY` — `markActivitySeen`
    // writes the actual wall-clock instant (correct for the real app; see
    // this file's own docblock), so the badge math must be read against the
    // same clock here too, or the mark reads as "already past everything".
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    const db = await localDb();
    await seedActivity(db, { at: new Date(now - 5 * 60_000).toISOString() });

    const view = render(<DesktopWork db={db} today={today} online={false} accountLabel="Ada Lovelace" onSignOut={vi.fn()} />);

    await waitFor(() => expect(screen.getByTestId('activity-unseen')).toBeTruthy());
    fireEvent.click(screen.getByTestId('activity-bell'));
    await screen.findByTestId(/^activity-subject-/); // the screen is up (the bar names it, no second <h1>)

    await waitFor(() => expect(screen.queryByTestId('activity-unseen')).toBeNull());

    // A pull: another row lands strictly after the mark, then a fresh sync bumps `revision` — the badge re-reads.
    await seedActivity(db, { id: 2, at: new Date(Date.now() + 60_000).toISOString() });
    view.rerender(<DesktopWork db={db} today={today} online={false} revision={1} accountLabel="Ada Lovelace" onSignOut={vi.fn()} />);

    await waitFor(() => expect(screen.getByTestId('activity-unseen')).toBeTruthy());
  });

  it('a filtered open really marks at open time (D5: "filtered opens included")', async () => {
    // A DIRECT mount carrying the filter from the start — the earlier version
    // of this test opened unfiltered (which already marks on its own) and
    // only narrowed AFTER, so it proved nothing about a filtered open. Here
    // the kind filter rides in on the very first render, the way a route
    // restored with `activityKind` set (D6) would open.
    const db = await localDb();
    await seedActivity(db);

    render(<Activity db={db} today={TODAY} revision={0} online={false} lens={null} labels={workLabels()}
      filters={{ kind: 'said' }} onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);

    await screen.findByTestId(/^activity-subject-/);
    await waitFor(async () => expect(await queuedSeen(db)).toHaveLength(1));
  });

  it('draws the "new since you last looked" divider above the first bundle after the mark', async () => {
    const db = await localDb();
    // One row before the mark, one strictly after it.
    await seedActivity(db, { id: 1, at: '2026-09-01T09:00:00+00:00', text: 'left an old comment' });
    await markActivitySeen(db, '2026-09-02T00:00:00+00:00');
    await seedActivity(db, { id: 2, at: '2026-09-03T09:00:00+00:00', text: 'left a new comment' });

    render(<Activity db={db} today={TODAY} revision={0} online={false} lens={null} labels={workLabels()}
      onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);

    await screen.findByText('left a new comment');
    expect(screen.getByText(activityLabels.en.newAbove)).toBeTruthy();
  });

  it('the rail lens narrows the 90/365-day online read too', async () => {
    const db = await localDb();
    const transport = async (): Promise<WireResponse> => ({
      status: 200, headers: {}, body: {
        activity: [
          { id: 1, tenant_id: GALA, task_id: 1, space_id: null, actor_id: 501, type: 'commented', at: '2026-06-01T10:00:00+00:00', text: 'a Gala comment' },
          { id: 2, tenant_id: STUDIO, task_id: null, space_id: null, actor_id: 501, type: 'commented', at: '2026-06-01T09:00:00+00:00', text: 'a Studio comment' },
        ],
        activity_people: { '501': 'Owner' }, more: false, next: null,
      },
    });

    render(<Activity db={db} today={TODAY} revision={0} online transport={transport} lens={GALA} labels={workLabels()}
      onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);

    fireEvent.change(screen.getByTestId('activity-filter-window'), { target: { value: '90' } });
    await screen.findByText('a Gala comment');
    expect(screen.queryByText('a Studio comment')).toBeNull();
  });

  it('a subject in the 90/365-day online read opens with the row\'s own tenant, and draws its board chip', async () => {
    const db = await localDb();
    const transport = async (): Promise<WireResponse> => ({
      status: 200, headers: {}, body: {
        activity: [{ id: 1, tenant_id: GALA, task_id: 1, space_id: null, actor_id: 501, type: 'commented', at: '2026-06-01T10:00:00+00:00', text: 'an online comment' }],
        activity_people: { '501': 'Owner' }, more: false, next: null,
      },
    });
    const onOpenTask = vi.fn();

    render(<Activity db={db} today={TODAY} revision={0} online transport={transport} lens={null} labels={workLabels()}
      onOpenTask={onOpenTask} onOpenBoard={vi.fn()} />);

    fireEvent.change(screen.getByTestId('activity-filter-window'), { target: { value: '90' } });
    const subject = await screen.findByTestId(/^activity-subject-/);
    fireEvent.click(subject);

    expect(onOpenTask).toHaveBeenCalledWith({ tenantId: GALA, taskId: 1 });
  });

  it('a late 90-day answer never overwrites a since-switched 365-day one', async () => {
    const db = await localDb();
    let resolve90!: (value: WireResponse) => void;
    const transport = async (request: WireRequest): Promise<WireResponse> => {
      if (request.path === '/api/v1/activity?days=90') {
        return new Promise<WireResponse>((resolveIt) => { resolve90 = resolveIt; });
      }
      if (request.path === '/api/v1/activity?days=365') {
        return {
          status: 200, headers: {}, body: {
            activity: [{ id: 2, tenant_id: GALA, task_id: 1, space_id: null, actor_id: 501, type: 'commented', at: '2026-01-01T10:00:00+00:00', text: 'a 365-day comment' }],
            activity_people: { '501': 'Owner' }, more: false, next: null,
          },
        };
      }
      throw new Error(`Unexpected request: ${request.method} ${request.path}`);
    };

    render(<Activity db={db} today={TODAY} revision={0} online transport={transport} lens={null} labels={workLabels()}
      onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);

    // 90 first — its answer is left hanging.
    fireEvent.change(screen.getByTestId('activity-filter-window'), { target: { value: '90' } });
    // Switch to 365 before the 90 request ever answers.
    fireEvent.change(screen.getByTestId('activity-filter-window'), { target: { value: '365' } });
    await screen.findByText('a 365-day comment');

    // The 90 request now answers, late — it must be dropped, not drawn.
    resolve90({
      status: 200, headers: {}, body: {
        activity: [{ id: 1, tenant_id: GALA, task_id: 1, space_id: null, actor_id: 501, type: 'commented', at: '2026-06-01T10:00:00+00:00', text: 'a stale 90-day comment' }],
        activity_people: { '501': 'Owner' }, more: false, next: null,
      },
    });
    await new Promise((resolveIt) => setTimeout(resolveIt, 100));

    expect(screen.queryByText('a stale 90-day comment')).toBeNull();
    expect(screen.getByText('a 365-day comment')).toBeTruthy();
  });

  // plan `dev-docs/2026-09-25-week-start-and-time-format.md` §6.
  it('draws a row time in the reader\'s own clock — local, never the UTC instant sliced', async () => {
    const db = await localDb();
    const at = '2026-09-04T22:15:00+00:00';
    await seedActivity(db, { at });
    const localTime = localMoment(at)!.time; // this harness' own local zone — never assumed
    publishRegion({ weekStart: 'monday', timeFormat: '24h' });

    render(<Activity db={db} today={TODAY} revision={0} online={false} lens={null} labels={workLabels()}
      onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);

    const row = await screen.findByLabelText(at);
    expect(row.textContent).toBe(clockLabel(localTime, '24h'));
    if (localTime !== at.slice(11, 16)) expect(row.textContent).not.toBe(at.slice(11, 16)); // UTC runners have no offset

    cleanup();
    publishRegion({ weekStart: 'monday', timeFormat: '12h' });
    render(<Activity db={db} today={TODAY} revision={0} online={false} lens={null} labels={workLabels()}
      onOpenTask={vi.fn()} onOpenBoard={vi.fn()} />);
    const row12h = await screen.findByLabelText(at);
    expect(row12h.textContent).toBe(clockLabel(localTime, '12h'));
  });
});
