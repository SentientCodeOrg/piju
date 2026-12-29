import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WireRequest } from '@piju/core/wire/types';
import type { Db } from '@piju/core/store/db';
import type { TaskDetail } from '@piju/core/wire/online';
import { flash } from '../../chrome/FlashHost';
import { DesktopWork } from '../../screens/DesktopWork';
import { drawerDb as localDb, openHomeTask, openSpaceTask, ownEverything, TODAY } from './fixture';

vi.mock('../../chrome/FlashHost', async (original) => ({ ...(await original<typeof import('../../chrome/FlashHost')>()), flash: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => undefined) }));
beforeEach(() => vi.mocked(flash).mockClear());

/**
 * The drawer's online pieces (desktop 2e): what only the server knows, read
 * through the row port's `detail()`, and the web's own endpoints for the rest.
 * Offline each says "Needs a connection" or is not offered, and nothing is sent.
 */
const DETAIL: TaskDetail = {
  task: {
    move_targets: [{ id: 10, name: 'Studio board' }],
    source_url: 'https://www.example.com/thread/1',
    approval_status: null,
    comments: [{ id: 900, pinned: true, pinned_by_name: 'Marta' }, { id: 901, pinned: false, pinned_by_name: null }],
    time_entries: [{ id: 5, minutes: 90, entry_date: '2026-09-04', note: 'Walked the hall', who: 'Ale', viewer_can_delete: true }],
    time_total_minutes: 90,
    time_run: null,
    viewer_can_log_time: true,
  },
  timeline: [{ icon: 'fa-pen', text: 'renamed the task', actor: 'Marta', at: 'Sep 4' }],
  timeline_limit: 50,
  timeline_more: false,
};

type Detail = TaskDetail | null;

/** `detail(n)` answers the n-th read (0-based); null is a refusal. */
async function world(online: boolean, answer: (request: WireRequest) => Record<string, unknown> | Promise<Record<string, unknown>> = () => ({}), detail: (n: number) => Detail | Promise<Detail> = () => DETAIL, prepare?: (db: Db) => Promise<unknown>, openTask = openHomeTask) {
  const db = await localDb();
  await ownEverything(db);
  await comments(db);
  await prepare?.(db);
  const requests: WireRequest[] = [];
  let reads = 0;
  const transport = vi.fn(async (request: WireRequest) => {
    requests.push(request);
    if (request.method === 'GET' && request.path === '/api/v1/tasks/3') {
      const body = await detail(reads++);
      return body === null ? { status: 500, headers: {}, body: { success: false } } : { status: 200, headers: {}, body: { success: true, ...body } };
    }
    return { status: 200, headers: {}, body: { success: true, ...(await answer(request)) } };
  });
  const view = render(<DesktopWork db={db} today={TODAY} online={online} revision={0} transport={transport} />);
  await openTask('Book the hall for the rehearsal');
  await screen.findByTestId('task-detail');
  const posted = () => requests.filter(request => request.method === 'POST').map(request => [request.path, request.body]);
  const detailReads = () => requests.filter(request => request.method === 'GET' && request.path === '/api/v1/tasks/3').length;
  const rerender = (revision: number, syncing: boolean, connected = online) => view.rerender(
    <DesktopWork db={db} today={TODAY} online={connected} syncing={syncing} revision={revision} syncedAt={`2026-09-23T10:00:0${revision}Z`} transport={transport} />);
  return { db, transport, requests, posted, detailReads, rerender };
}

async function comments(db: Db) {
  for (const [id, body] of [[900, 'Pinned one.'], [901, 'Loose one.']] as const) {
    await db.run(
      `insert into comments (tenant_id, id, task_id, user_id, body, created_at, edited_at, reactions)
       values (1, ?, 3, null, ?, ?, null, '[]')`, [id, body, `2026-09-0${id - 895}T08:00:00+00:00`]);
  }
}

const mergeAnswers = (request: WireRequest): Record<string, unknown> => (request.path.includes('merge-options')
  ? { options: [{ id: 8, title: 'Book the hall again', done: false, space: 'Gala' }] }
  : request.path.includes('merge-preview') ? { moved: { comments: 2, minutes: 30 }, survivor: 'Book the hall', absorbed: 'Book the hall again' }
    : request.path.endsWith('/merge') ? { moved: { comments: 2 } } : {});
async function merge() {
  fireEvent.click(screen.getByTestId('task-detail-more-trigger'));
  fireEvent.click(await screen.findByTestId('task-detail-more-merge'));
  fireEvent.change(await screen.findByTestId('task-detail-merge-dialog-search'), { target: { value: 'hall' } });
  fireEvent.click(await screen.findByTestId('task-detail-merge-dialog-option-8', {}, { timeout: 3000 }));
}
const loaded = () => waitFor(() => expect(screen.getByTestId('task-detail-source')).toBeTruthy());
const more = () => fireEvent.click(screen.getByTestId('task-detail-more-trigger'));

describe('the drawer, online', () => {
  it('reads the task off the server and draws the activity, the source and the pins', async () => {
    const { requests } = await world(true);
    await loaded();
    expect(requests.some(request => request.method === 'GET' && request.path === '/api/v1/tasks/3')).toBe(true);
    expect(within(screen.getByTestId('task-detail-source')).getByText('example.com')).toBeTruthy();
    // Pinned first, badged.
    expect(screen.getByTestId('task-detail-history-section-comment-thread-900-pinned')).toBeTruthy();
    expect(await screen.findByText('renamed the task')).toBeTruthy();
  });

  it('starts on the filter the server says this reader keeps, and saves a change without reading again', async () => {
    const { posted, detailReads } = await world(true, () => ({}), () => ({ ...DETAIL, history_filter: 'comments' }));
    await loaded();
    expect(screen.getByTestId('task-detail-history-section-filter-comments').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('renamed the task')).toBeNull();
    const reads = detailReads();
    fireEvent.click(screen.getByTestId('task-detail-history-section-filter-all'));
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/account/task-history', { filter: 'all' }]));
    expect(await screen.findByText('renamed the task')).toBeTruthy();
    expect(detailReads()).toBe(reads);
  });

  it('pages the activity older than its oldest row, and drops a row the page repeats', async () => {
    const row = (id: number, text: string) => ({ id, icon: 'fa-pen', text, actor: 'Marta', at: null, stamp: `2026-09-05T08:00:${10 + id}+00:00`, type: 'updated' });
    const { requests } = await world(
      true,
      request => (request.path.includes('/history') ? { timeline: [row(8, 'older change'), row(7, 'renamed the task')], timeline_limit: 50, timeline_more: false } : {}),
      () => ({ ...DETAIL, timeline: [row(9, 'newest change'), row(7, 'renamed the task')], timeline_more: true }));
    await loaded();
    // Under the cap the button stands where the notice did.
    expect(screen.queryByText('Only the last 50 entries are shown.')).toBeNull();
    fireEvent.click(await screen.findByTestId('task-detail-history-section-load-older'));
    expect(await screen.findByText('older change')).toBeTruthy();
    expect(requests.map(request => request.path)).toContain('/api/v1/tasks/3/history?before=7&before_at=2026-09-05T08%3A00%3A17%2B00%3A00');
    expect(screen.getAllByText('renamed the task')).toHaveLength(1);
    expect(screen.queryByTestId('task-detail-history-section-load-older')).toBeNull();
  });

  it('keeps the button and says so when the older page cannot be read', async () => {
    const { transport } = await world(true, () => { throw new Error('offline'); }, () => ({
      ...DETAIL, timeline: [{ id: 9, icon: 'fa-pen', text: 'newest change', actor: 'Marta', at: null, stamp: '2026-09-05T08:00:19+00:00', type: 'updated' }], timeline_more: true,
    }));
    await loaded();
    fireEvent.click(await screen.findByTestId('task-detail-history-section-load-older'));
    await waitFor(() => expect(flash).toHaveBeenCalledWith('Could not load more of the record.', 'danger'));
    expect(transport).toHaveBeenCalled();
    expect(screen.getByTestId('task-detail-history-section-load-older')).toBeTruthy();
  });

  it('saves the filter even while the task has writes queued — it is the reader\'s setting, not the task\'s', async () => {
    const { posted, requests } = await world(true, () => ({}), () => ({ ...DETAIL, history_filter: 'comments' }), db => db.run(
      "insert into queue (tenant_id, type, args, target_task_id, at) values (1, 'task.complete', '{\"task_id\":3}', 3, 0)"));
    const before = requests.length;
    fireEvent.click(screen.getByTestId('task-detail-history-section-filter-comments'));
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/account/task-history', { filter: 'comments' }]));
    expect(screen.getByTestId('task-detail-history-section-filter-comments').getAttribute('aria-pressed')).toBe('true');
    expect(flash).not.toHaveBeenCalled();
    // Only the save went out: no re-read of the task, no sync.
    expect(requests.slice(before).map(request => request.path)).toEqual(['/api/v1/account/task-history']);
  });

  it('orders a comment against the activity by the instant, not the minute it fell in', async () => {
    const plain = (id: number) => ({ id, pinned: false, pinned_by_name: null });
    const { requests } = await world(true, () => ({}), () => ({
      ...DETAIL,
      task: { ...DETAIL.task, comments: [plain(900), plain(901)] },
      timeline: [{ icon: 'fa-pen', text: 'renamed the task', actor: 'Marta', at: null, stamp: '2026-09-05T08:00:30+00:00', type: 'updated' }],
    }), async db => {
      await db.run("update comments set created_at = '2026-09-05T08:00:10+00:00' where id = 900");
      await db.run("update comments set created_at = '2026-09-05T08:00:50+00:00' where id = 901");
    });
    await loaded();
    expect(requests.length).toBeGreaterThan(0);
    const text = screen.getByTestId('task-detail-history-section-feed').textContent ?? '';
    // One minute on the clock; the activity falls between the two comments.
    expect([text.indexOf('Pinned one.'), text.indexOf('renamed the task'), text.indexOf('Loose one.')].every((at, i, all) => at >= 0 && (i === 0 || at > all[i - 1]))).toBe(true);
  });

  it('unpins, clears the source and moves to another board through the web\'s endpoints', async () => {
    const { posted } = await world(true);
    await loaded();
    fireEvent.click(screen.getByTestId('task-detail-history-section-comment-thread-900-pin'));
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/comments/900/pin', { pinned: false }]));
    fireEvent.click(screen.getByTestId('task-detail-source-remove'));
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/tasks/3/update', { source_url: null }]));
    more();
    fireEvent.click(await screen.findByTestId('task-detail-more-move-toggle'));
    fireEvent.click(await screen.findByRole('button', { name: /Studio board/ }));
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/tasks/3/move-to-space', { space_id: 10 }]));
  });

  it('asks who can see it when the eye opens', async () => {
    const { requests } = await world(true, () => ({
      spaces: [{ id: 10, name: 'Gala board', color: null, is_home: true, readers: [7, 8] }],
      people: { 7: { id: 7, name: 'Marta Rossi', initials: 'MR', avatar: null } },
    }));
    fireEvent.click(screen.getByTestId('task-detail-head-access-trigger'));
    await waitFor(() => expect(requests.some(request => request.path === '/api/v1/tasks/3/access')).toBe(true));
    expect(await screen.findByText('Gala board')).toBeTruthy();
  });

  it('merges a duplicate: search, preview, confirm', async () => {
    const { posted, requests } = await world(true, mergeAnswers);
    await merge();
    await waitFor(() => expect(requests.some(request => request.path === '/api/v1/tasks/3/merge-preview?from=8')).toBe(true));
    expect(requests.some(request => request.path === '/api/v1/tasks/3/merge-options?q=hall')).toBe(true);
    expect(await screen.findByTestId('task-detail-merge-dialog-sentence')).toBeTruthy();
    fireEvent.click(screen.getByTestId('task-detail-merge-dialog-go'));
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/tasks/3/merge', { from_task_id: 8 }]));
  });

  it('refuses the merge while the task it would fold in still has writes queued', async () => {
    const { posted } = await world(true, mergeAnswers, undefined, db => db.run(
      "insert into queue (tenant_id, type, args, target_task_id, at) values (1, 'task.complete', '{\"task_id\":8}', 8, 0)"));
    await merge();
    await screen.findByTestId('task-detail-merge-dialog-moves');
    await waitFor(() => {
      fireEvent.click(screen.getByTestId('task-detail-merge-dialog-go'));
      expect(flash).toHaveBeenCalledWith("This task's changes are still going out. Try again in a moment.", 'danger');
    });
    expect(posted().filter(([path]) => path === '/api/v1/tasks/3/merge')).toEqual([]);
  });

  it('withdraws a time entry through the queue — offline too — and it leaves the list at once', async () => {
    const { db, rerender } = await world(true);
    await loaded();
    expect(screen.getByText('Walked the hall')).toBeTruthy();
    rerender(1, false, false);
    fireEvent.click(await screen.findByTestId('task-detail-time-section-5-delete'));
    await waitFor(() => expect(screen.queryByText('Walked the hall')).toBeNull());
    const row = await db.get<{ args: string }>("select args from queue where type = 'time.delete'");
    expect(JSON.parse(row!.args)).toEqual({ entry_id: 5 });
  });

  it('decides an approval through the queue, offline, and shows the decision at once', async () => {
    const { db, transport } = await world(false, undefined, undefined, db => db.run("update tasks set type = 'approval' where tenant_id = 1 and id = 3"));
    // No read and nothing decided here: no status is claimed, only the heading and the choices.
    expect(screen.getByTestId('task-detail-completion-outcomes-value').textContent).toBe('Decision');
    fireEvent.click(screen.getByTestId('task-detail-completion-outcomes-open'));
    fireEvent.click(await screen.findByRole('button', { name: /Approve/ }));
    await waitFor(async () => expect(await db.get("select args from queue where type = 'task.approve'")).toBeTruthy());
    const row = await db.get<{ args: string; target_task_id: number }>("select args, target_task_id from queue where type = 'task.approve'");
    expect(JSON.parse(row!.args)).toEqual({ task_id: 3, outcome: 'approved' });
    await waitFor(() => expect(screen.getByTestId('task-detail-completion-outcomes-value').textContent).toBe('Approve'));
    expect(transport).not.toHaveBeenCalled();
  });

  it('never claims "changes requested" for a done approval it has not read', async () => {
    await world(false, undefined, undefined, db => db.run("update tasks set type = 'approval', completed_at = '2026-09-04T09:00:00+00:00' where tenant_id = 1 and id = 3"), title => openSpaceTask(title, true));
    expect(screen.getByTestId('task-detail-completion-outcomes-value').textContent).not.toBe('Request changes');
  });

  it('keeps the decision on screen after the queue drains, until a read asked after it lands', async () => {
    const approval = (status: string) => ({ ...DETAIL, task: { ...DETAIL.task, approval_status: status } });
    let release: (value: Detail) => void = () => undefined;
    const late = new Promise<Detail>(resolve => { release = resolve; });
    const { db, rerender, detailReads } = await world(true, undefined, n => (n === 0 ? approval('changes_requested') : late),
      db => db.run("update tasks set type = 'approval' where tenant_id = 1 and id = 3"));
    const value = () => screen.getByTestId('task-detail-completion-outcomes-value').textContent;
    await waitFor(() => expect(value()).toBe('Request changes'));
    fireEvent.click(screen.getByTestId('task-detail-completion-outcomes-open'));
    fireEvent.click(await screen.findByRole('button', { name: /Approve/ }));
    await waitFor(() => expect(value()).toBe('Approve'));
    // The sync carries it: the row leaves the queue, and the next read is still on its way.
    await db.run("delete from queue where type = 'task.approve'");
    rerender(1, false);
    await waitFor(() => expect(detailReads()).toBe(2));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(value()).toBe('Approve');
    release(approval('approved'));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(value()).toBe('Approve');
  });

  it('does not open Merge on a task the server has not seen yet', async () => {
    const { requests } = await world(true, mergeAnswers, undefined, async db => { await db.run('update tasks set id = -7 where tenant_id = 1 and id = 3'); await db.run('update links set task_id = -7 where tenant_id = 1 and task_id = 3'); });
    more();
    fireEvent.click(await screen.findByTestId('task-detail-more-merge'));
    expect(flash).toHaveBeenLastCalledWith("This task's changes are still going out. Try again in a moment.", 'danger');
    expect(screen.queryByTestId('task-detail-merge-dialog-search')).toBeNull();
    expect(requests.filter(request => request.path.includes('merge'))).toEqual([]);
  });

  it('says why a merge was not sent while another act on the task is on the wire', async () => {
    let letGo: (value: Record<string, unknown>) => void = () => undefined;
    const slow = new Promise<Record<string, unknown>>(resolve => { letGo = resolve; });
    const { posted } = await world(true, request => (request.path.endsWith('/follow-up') ? slow : mergeAnswers(request)));
    try {
      more();
      fireEvent.click(await screen.findByTestId('task-detail-more-act-follow_up'));
      await waitFor(() => expect(posted()).toContainEqual(['/api/v1/tasks/3/follow-up', {}]));
      await merge();
      await screen.findByTestId('task-detail-merge-dialog-moves');
      await waitFor(() => {
        const go = screen.queryByTestId('task-detail-merge-dialog-go');
        if (go) fireEvent.click(go);
        expect(flash).toHaveBeenCalledWith("This task's changes are still going out. Try again in a moment.", 'danger');
      });
      expect(posted().filter(([path]) => path === '/api/v1/tasks/3/merge')).toEqual([]);
    } finally {
      // The port's in-flight set is module state: let the follow-up go, or later tests inherit it.
      letGo({ task_id: 3 });
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  });

  it('reads the task once, not once per revision: a local edit and a sync ask at most once more', async () => {
    const { db, detailReads, rerender } = await world(true);
    await loaded();
    await waitFor(() => expect(detailReads()).toBe(1));
    const title = screen.getByRole('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: 'Book the big hall' } });
    fireEvent.blur(title);
    await waitFor(async () => expect(await db.get("select seq from queue where type = 'task.update'")).toBeTruthy());
    // The sync: it starts, pushes the edit, pulls the task back, and settles.
    rerender(1, true);
    rerender(2, true);
    await db.run('delete from queue');
    await db.run("update tasks set updated_at = '2026-09-23T10:00:05+00:00' where tenant_id = 1 and id = 3");
    rerender(3, true);
    rerender(4, false);
    rerender(5, false);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(detailReads() - 1).toBeLessThanOrEqual(1);
  });

  it('drops what the last read said when the next one fails', async () => {
    await world(true, () => ({ pinned: false }), n => (n === 0 ? DETAIL : null));
    await loaded();
    fireEvent.click(screen.getByTestId('task-detail-history-section-comment-thread-900-pin'));
    await waitFor(() => expect(screen.queryByTestId('task-detail-source')).toBeNull());
    expect(screen.queryByText('Walked the hall')).toBeNull();
  });

  it('stops the timer naming its run, then offers to tick off the block it sat in', async () => {
    const running = { ...DETAIL, task: { ...DETAIL.task, time_run: { task_id: 3, started_at: '2026-09-04T09:00:00+00:00', elapsed_seconds: 1200, paused: false, unattended: false, proposed_minutes: 20 } } };
    const { posted } = await world(true, request => (request.path === '/api/v1/timer/stop' ? { entry_id: 1, task_id: 3, time_block: { id: 44, label: 'Deep work' } } : {}), () => running);
    await loaded();
    fireEvent.click(await screen.findByTestId('task-detail-time-section-running-stop'));
    fireEvent.change(await screen.findByTestId('task-detail-time-section-minutes-input'), { target: { value: '20' } });
    fireEvent.click(screen.getByTestId('task-detail-time-section-log'));
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/timer/stop', expect.objectContaining({ minutes: 20, started_at: '2026-09-04T09:00:00+00:00' })]));
    fireEvent.click(await screen.findByRole('button', { name: 'Mark done' }));
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/blocks/44/complete', { done: true }]));
  });

  it('shows a paused run\'s accrued time, not the span since it was started', async () => {
    const paused = { ...DETAIL, task: { ...DETAIL.task, time_run: { task_id: 3, started_at: '2026-09-04T09:00:00+00:00', elapsed_seconds: 1200, paused: true, unattended: false, proposed_minutes: 20 } } };
    await world(true, () => ({}), () => paused);
    await loaded();
    expect(await screen.findByText('20:00')).toBeTruthy();
    // It stands still: a running clock would read 20:01 by now.
    await new Promise(resolve => setTimeout(resolve, 1300));
    expect(screen.getByText('20:00')).toBeTruthy();
  });

  it('makes a label from the picker, and starts the timer', async () => {
    const { posted } = await world(true, () => ({ label: { id: 70, name: 'Venue', color: '#667eea' } }));
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Add a label…' }));
    fireEvent.change(await screen.findByPlaceholderText('Label name'), { target: { value: 'Venue' } });
    fireEvent.click(screen.getByTestId('task-detail-labels-wall-new-submit'));
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/tasks/3/labels/create', { name: 'Venue', color: '#667eea' }]));
    fireEvent.click(screen.getByTestId('task-detail-time-section-start'));
    await waitFor(() => expect(posted()).toContainEqual(['/api/v1/tasks/3/timer/start', {}]));
  });

  it('lists the time logged and logs more as a queued task.log_time', async () => {
    const { db } = await world(true);
    await loaded();
    expect(screen.getByText('Walked the hall')).toBeTruthy();
    fireEvent.change(screen.getByTestId('task-detail-time-section-minutes-input'), { target: { value: '45' } });
    fireEvent.click(screen.getByTestId('task-detail-time-section-log'));
    await waitFor(async () => expect(await db.get("select args from queue where type = 'task.log_time'")).toBeTruthy());
    const args = JSON.parse((await db.get<{ args: string }>("select args from queue where type = 'task.log_time'"))!.args);
    expect(args).toMatchObject({ task_id: 3, minutes: 45, entry_date: TODAY });
    expect(typeof args.client_token).toBe('string');
  });
});

describe('the drawer, offline', () => {
  it('reads nothing, offers no pin, move or time, and says so', async () => {
    const { transport } = await world(false);
    expect(screen.queryByTestId('task-detail-source')).toBeNull();
    expect(screen.queryByTestId('task-detail-history-section-comment-thread-900-pin')).toBeNull();
    expect(screen.queryByTestId('task-detail-time-section-log')).toBeNull();
    more();
    expect(screen.queryByTestId('task-detail-more-move-toggle')).toBeNull();
    fireEvent.click(await screen.findByTestId('task-detail-more-merge'));
    expect(flash).toHaveBeenLastCalledWith('Needs a connection', 'danger');
    expect(within(screen.getByTestId('task-detail-history-section-feed')).getByText('Needs a connection')).toBeTruthy();
    expect(transport).not.toHaveBeenCalled();
  });

  it('offers no way to page the activity', async () => {
    await world(false);
    expect(screen.queryByTestId('task-detail-history-section-load-older')).toBeNull();
  });

  it('changes the feed filter on screen and saves nothing', async () => {
    const { transport } = await world(false);
    fireEvent.click(screen.getByTestId('task-detail-history-section-filter-comments'));
    expect(screen.getByTestId('task-detail-history-section-filter-comments').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('Needs a connection')).toBeNull();
    expect(transport).not.toHaveBeenCalled();
  });
});
