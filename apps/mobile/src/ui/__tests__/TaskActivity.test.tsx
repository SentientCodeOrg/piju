// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CommentLine } from '@piju/core/view/drawer';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';

const host = vi.hoisted(() => ({
  app: {} as Record<string, unknown>,
  transport: (async () => ({})) as unknown,
  history: vi.fn(),
  post: vi.fn(),
  /** Each Pressable's props by testID, for the roles and states the web Pressable drops. */
  press: {} as Record<string, Record<string, any>>,
  /** How many times each comment's list was mounted. */
  mounts: {} as Record<number, number>,
}));

vi.mock('react-native', async () => {
  const ui = await import('@piju/ui');

  return {
    ...ui,
    Platform: { OS: 'ios', select: (options: Record<string, unknown>) => options.ios ?? options.default },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Pressable: (props: any) => { if (props.testID) host.press[props.testID] = props; return <ui.Pressable {...props} />; },
  };
});
vi.mock('../state', () => ({ useApp: () => host.app }));
vi.mock('../icons', () => ({ Glyph: ({ name }: { name: string }) => <span data-glyph={name} />, ICON: { tiny: 14 } }));
// The host's side of the real list: one box open at a time, held by the activity, never by the list.
vi.mock('../TaskComments', async () => {
  const react = await import('react');

  return {
    TaskComments: ({ comments, editing, setEditing }: { comments: CommentLine[]; editing?: { commentId: number; text: string } | null; setEditing?: (next: { commentId: number; text: string } | null) => void }) => {
      react.useEffect(() => { host.mounts[comments[0].id] = (host.mounts[comments[0].id] ?? 0) + 1; }, []);

      return (
        <div data-testid="comments">
          {comments.map((one) => one.body).join('|')}
          {comments.map((one) => (editing?.commentId === one.id
            ? <textarea key={one.id} data-testid={`edit-${one.id}`} value={editing.text} onChange={(event) => setEditing?.({ commentId: one.id, text: event.target.value })} />
            : editing == null ? <button key={one.id} data-testid={`start-${one.id}`} onClick={() => setEditing?.({ commentId: one.id, text: one.body })} /> : null))}
        </div>
      );
    },
  };
});
vi.mock('@piju/core/wire/online', async (importActual) => ({ ...(await importActual<typeof import('@piju/core/wire/online')>()), history: host.history, post: host.post }));
import { OnlineError } from '@piju/core/wire/online';
import { TransportError } from '@piju/core/wire/transport';
import { TaskActivity, forgetActivityFilter } from '../TaskActivity';

const labels = taskDetailLabels('en');
const comment = (id: number, body: string, at: string): CommentLine => ({ id, who: 'Ada', initials: 'A', body, when: null, at, edited: false, pending: false });
const row = (id: number, text: string, stamp: string, extra: Record<string, unknown> = {}) => ({ id, icon: 'fas fa-circle', text, actor: 'Grace', at: null, label: 'Today', type: 'moved', stamp, ...extra });
const page = (timeline: unknown[], extra: Record<string, unknown> = {}) => ({ timeline, timeline_limit: 50, timeline_more: false, ...extra });
const thread = { locale: 'en', today: '2026-11-07' };

const mount = (comments: CommentLine[] = []) => render(<TaskActivity tenantId={7} taskId={12} comments={comments} thread={thread} />);
/** The feed's blocks in reading order: a comment block's bodies, or a change's text. */
const reading = () => [...screen.getByTestId('task-activity-feed').querySelectorAll('[data-testid="comments"], [data-testid^="task-activity-change-"]')]
  .map((node) => node.textContent ?? '');

/** {@link reading} with a change's "actor · when" line cut off. */
const plain = () => reading().map((one) => one.replace(/Grace.*/, ''));

beforeEach(() => {
  host.press = {};
  host.mounts = {};
  forgetActivityFilter();
  host.history.mockReset();
  host.post.mockReset();
  host.post.mockResolvedValue({});
  host.app = { look: { accent: 'indigo' }, locale: 'en', offline: false, transport: host.transport, revision: 0 };
});
afterEach(cleanup);

it('draws comments and changes as one feed, oldest first, with a glyph where the icon is known and a dot where not', async () => {
  host.history.mockResolvedValue(page([
    row(3, 'Moved the task', '2026-11-07T11:00:00Z'),
    row(2, 'Added it', '2026-11-07T09:00:00Z', { icon: 'fas fa-plus' }),
  ]));
  mount([comment(1, 'First', '2026-11-07T10:00:00Z'), comment(2, 'Second', '2026-11-07T12:00:00Z')]);

  await waitFor(() => expect(screen.getByText('Moved the task')).toBeTruthy());
  expect(host.history).toHaveBeenCalledWith(host.transport, 7, 12);
  expect(plain()).toEqual(['Added it', 'First', 'Moved the task', 'Second']);
  expect(screen.getByText(labels.activity)).toBeTruthy();
  expect(screen.getByTestId('task-activity-change-2').querySelector('[data-glyph="add"]')).toBeTruthy();
  expect(screen.getByTestId('task-activity-change-3').querySelector('[data-glyph]')).toBeNull();
  expect(screen.getAllByText('Grace · Today')).toHaveLength(2);
  expect(screen.queryByTestId('task-activity-offline')).toBeNull();
});

it('reverses the order from the sort button, which names the state in words and to a screen reader', async () => {
  host.history.mockResolvedValue(page([row(2, 'Newer change', '2026-11-07T11:00:00Z'), row(1, 'Older change', '2026-11-07T09:00:00Z')]));
  mount();
  await waitFor(() => expect(screen.getByText('Newer change')).toBeTruthy());

  expect(plain()).toEqual(['Older change', 'Newer change']);
  expect(screen.getByText(labels.oldestFirst)).toBeTruthy();
  expect(host.press['task-activity-sort'].accessibilityLabel).toBe(labels.sortOrder(labels.oldestFirst));

  fireEvent.click(screen.getByTestId('task-activity-sort'));

  expect(plain()).toEqual(['Newer change', 'Older change']);
  expect(screen.getByText(labels.newestFirst)).toBeTruthy();
  expect(host.press['task-activity-sort'].accessibilityLabel).toBe(labels.sortOrder(labels.newestFirst));
});

it('hides the changes under Comments, saves the choice online, and starts from the saved one', async () => {
  host.history.mockResolvedValue(page([row(1, 'Moved the task', '2026-11-07T09:00:00Z')], { history_filter: 'all' }));
  mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);
  await waitFor(() => expect(screen.getByText('Moved the task')).toBeTruthy());
  expect(host.press['task-activity-filter-all'].accessibilityState).toEqual({ selected: true });
  expect(host.press['task-activity-filter-all'].accessibilityRole).toBe('tab');

  fireEvent.click(screen.getByTestId('task-activity-filter-comments'));

  expect(screen.queryByText('Moved the task')).toBeNull();
  expect(reading()).toEqual(['Hello']);
  expect(host.press['task-activity-filter-comments'].accessibilityState).toEqual({ selected: true });
  expect(host.post).toHaveBeenCalledExactlyOnceWith(host.transport, null, 'account/task-history', { filter: 'comments' }, expect.any(String));

  cleanup();
  host.history.mockResolvedValue(page([row(1, 'Moved the task', '2026-11-07T09:00:00Z')], { history_filter: 'comments' }));
  mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);
  await waitFor(() => expect(host.press['task-activity-filter-comments']?.accessibilityState).toEqual({ selected: true }));
  expect(screen.queryByText('Moved the task')).toBeNull();
});

it('keeps the choice and says nothing when saving it is refused', async () => {
  host.history.mockResolvedValue(page([]));
  host.post.mockRejectedValue(new Error('403'));
  mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);

  fireEvent.click(screen.getByTestId('task-activity-filter-comments'));
  await act(async () => { await Promise.resolve(); });

  expect(host.press['task-activity-filter-comments'].accessibilityState).toEqual({ selected: true });
  expect(screen.queryByText(labels.saveFailed)).toBeNull();
});

it('offline draws the comments and one quiet line, reads nothing and posts nothing', async () => {
  host.app.offline = true;
  mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);

  expect(reading()).toEqual(['Hello']);
  expect(screen.getByTestId('task-activity-offline').textContent).toBe(labels.needsConnection);
  expect(host.history).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('task-activity-filter-comments'));

  expect(host.post).not.toHaveBeenCalled();
  expect(host.press['task-activity-filter-comments'].accessibilityState).toEqual({ selected: true });
  expect(screen.queryByTestId('task-activity-offline')).toBeNull();
});

it('says the same when the read finds no connection, and the changes appear when a later read answers', async () => {
  host.history.mockRejectedValueOnce(new TransportError('offline'));
  const view = mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);

  await waitFor(() => expect(screen.getByTestId('task-activity-offline')).toBeTruthy());

  host.history.mockResolvedValue(page([row(1, 'Moved the task', '2026-11-07T09:00:00Z')]));
  host.app = { ...host.app, revision: 1 };
  view.rerender(<TaskActivity tenantId={7} taskId={12} comments={[comment(1, 'Hello', '2026-11-07T10:00:00Z')]} thread={thread} />);

  await waitFor(() => expect(screen.getByText('Moved the task')).toBeTruthy());
  expect(screen.queryByTestId('task-activity-offline')).toBeNull();
});

it('folds a run of changes behind "N more changes" and opens it on a press', async () => {
  host.history.mockResolvedValue(page([4, 3, 2, 1].map((id) => row(id, `Change ${id}`, `2026-11-07T0${id}:00:00Z`))));
  mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);
  await waitFor(() => expect(screen.getByText('Change 4')).toBeTruthy());

  // The newest run keeps its latest three, so one of the four is behind the fold.
  expect(screen.queryByText('Change 1')).toBeNull();
  expect(screen.getByText(labels.moreChanges(1))).toBeTruthy();

  fireEvent.click(screen.getByText(labels.moreChanges(1)));

  expect(screen.getByText('Change 1')).toBeTruthy();
  expect(screen.queryByText(labels.moreChanges(1))).toBeNull();
});

it('shows the newest ten entries and "Show N more" at the oldest end', async () => {
  host.history.mockResolvedValue(page([]));
  const comments = Array.from({ length: 12 }, (_, at) => comment(at + 1, `c${at + 1}`, `2026-11-07T${String(at + 1).padStart(2, '0')}:00:00Z`));
  mount(comments);

  const bodies = () => screen.getAllByTestId('comments').map((node) => node.textContent);

  expect(bodies()).toEqual(comments.slice(2).map((one) => one.body));

  fireEvent.click(screen.getByText('Show 2 more'));

  expect(bodies()).toEqual(comments.map((one) => one.body));
});

it('loads older changes from the oldest row it holds, appends them and drops the button', async () => {
  host.history.mockResolvedValueOnce(page([row(5, 'Five', '2026-11-07T05:00:00Z'), row(4, 'Four', '2026-11-07T04:00:00Z')], { timeline_more: true }));
  mount();
  await waitFor(() => expect(screen.getByTestId('task-activity-load-older')).toBeTruthy());
  expect(screen.getByText(labels.loadOlder)).toBeTruthy();

  host.history.mockResolvedValueOnce(page([row(3, 'Three', '2026-11-07T03:00:00Z')], { timeline_more: false }));
  fireEvent.click(screen.getByTestId('task-activity-load-older'));

  await waitFor(() => expect(screen.getByText('Three')).toBeTruthy());
  expect(host.history).toHaveBeenLastCalledWith(host.transport, 7, 12, 4, '2026-11-07T04:00:00Z');
  expect(plain()).toEqual(['Three', 'Four', 'Five']);
  expect(screen.queryByTestId('task-activity-load-older')).toBeNull();
});

it('says the load failed, keeps the button, and clears the line on the next try', async () => {
  host.history.mockResolvedValueOnce(page([row(5, 'Five', '2026-11-07T05:00:00Z')], { timeline_more: true }));
  mount();
  await waitFor(() => expect(screen.getByTestId('task-activity-load-older')).toBeTruthy());

  host.history.mockRejectedValueOnce(new Error('boom'));
  fireEvent.click(screen.getByTestId('task-activity-load-older'));

  await waitFor(() => expect(screen.getByTestId('task-activity-load-failed').textContent).toBe(labels.activityLoadFailed));
  expect(screen.getByTestId('task-activity-load-older')).toBeTruthy();

  host.history.mockResolvedValueOnce(page([row(4, 'Four', '2026-11-07T04:00:00Z')]));
  fireEvent.click(screen.getByTestId('task-activity-load-older'));

  await waitFor(() => expect(screen.getByText('Four')).toBeTruthy());
  expect(screen.queryByTestId('task-activity-load-failed')).toBeNull();
});

it('says there is no activity on a task with no comments and no changes', async () => {
  host.history.mockResolvedValue(page([]));
  mount();

  await waitFor(() => expect(screen.getByTestId('task-activity-empty').textContent).toBe(labels.noActivity));
});

it('counts the comments in the heading, and draws no badge for none', async () => {
  host.history.mockResolvedValue(page([row(1, 'Moved the task', '2026-11-07T09:00:00Z')]));
  const view = mount([comment(1, 'One', '2026-11-07T10:00:00Z'), comment(2, 'Two', '2026-11-07T11:00:00Z')]);
  await waitFor(() => expect(screen.getByText('Moved the task')).toBeTruthy());

  // The comments, not the changes beside them.
  expect(screen.getByText('2')).toBeTruthy();
  view.rerender(<TaskActivity tenantId={7} taskId={12} comments={[]} thread={thread} />);
  expect(screen.queryByText('2')).toBeNull();
  expect(screen.queryByText('0')).toBeNull();
});

it('keeps an open edit and its draft when a read splits the comment block, and opens no second edit', async () => {
  host.history.mockResolvedValue(page([]));
  const two = [comment(1, 'First', '2026-11-07T10:00:00Z'), comment(2, 'Second', '2026-11-07T12:00:00Z')];
  const view = mount(two);
  await waitFor(() => expect(host.history).toHaveBeenCalled());

  fireEvent.click(screen.getByTestId('start-2'));
  fireEvent.change(screen.getByTestId('edit-2'), { target: { value: 'Second, typed' } });
  // One edit at a time: the other comment cannot start one.
  expect(screen.queryByTestId('start-1')).toBeNull();
  expect(reading()).toHaveLength(2);

  // A change lands between the two: the one block becomes two.
  host.history.mockResolvedValue(page([row(9, 'Moved the task', '2026-11-07T11:00:00Z')]));
  host.app = { ...host.app, revision: 1 };
  view.rerender(<TaskActivity tenantId={7} taskId={12} comments={two} thread={thread} />);

  await waitFor(() => expect(screen.getByText('Moved the task')).toBeTruthy());
  expect(plain().map((one) => one.replace('Second, typed', ''))).toEqual(['First', 'Moved the task', 'Second']);
  expect((screen.getByTestId('edit-2') as HTMLTextAreaElement).value).toBe('Second, typed');
  expect(host.mounts).toEqual({ 1: 1, 2: 1 });
  expect(screen.getAllByTestId(/^edit-/)).toHaveLength(1);
});

it('drops an edit whose comment left the feed', async () => {
  host.history.mockResolvedValue(page([]));
  const two = [comment(1, 'First', '2026-11-07T10:00:00Z'), comment(2, 'Second', '2026-11-07T12:00:00Z')];
  const view = mount(two);
  fireEvent.click(screen.getByTestId('start-2'));
  expect(screen.getByTestId('edit-2')).toBeTruthy();

  view.rerender(<TaskActivity tenantId={7} taskId={12} comments={[two[0]]} thread={thread} />);

  expect(screen.queryByTestId('edit-2')).toBeNull();
  expect(screen.getByTestId('start-1')).toBeTruthy();
});

it('going offline keeps the rows, the sort, the filter and the older pages it loaded, and adds the quiet line', async () => {
  host.history.mockResolvedValueOnce(page([row(5, 'Five', '2026-11-07T05:00:00Z')], { timeline_more: true }));
  const view = mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);
  await waitFor(() => expect(screen.getByTestId('task-activity-load-older')).toBeTruthy());
  host.history.mockResolvedValueOnce(page([row(4, 'Four', '2026-11-07T04:00:00Z')]));
  fireEvent.click(screen.getByTestId('task-activity-load-older'));
  await waitFor(() => expect(screen.getByText('Four')).toBeTruthy());
  fireEvent.click(screen.getByTestId('task-activity-sort'));
  const before = plain();

  host.app = { ...host.app, offline: true };
  view.rerender(<TaskActivity tenantId={7} taskId={12} comments={[comment(1, 'Hello', '2026-11-07T10:00:00Z')]} thread={thread} />);

  expect(plain()).toEqual(before);
  expect(plain()).toEqual(['Hello', 'Five', 'Four']);
  expect(screen.getByText(labels.newestFirst)).toBeTruthy();
  expect(screen.getByTestId('task-activity-offline').textContent).toBe(labels.needsConnection);

  // The filter too: the choice stands, and the changes go with it.
  fireEvent.click(screen.getByTestId('task-activity-filter-comments'));
  expect(reading()).toEqual(['Hello']);
  fireEvent.click(screen.getByTestId('task-activity-filter-all'));
  expect(plain()).toEqual(before);
});

it('draws nothing on a bare task with no way to read, and stays once it has drawn', async () => {
  host.history.mockResolvedValue(page([]));
  const view = mount();
  await waitFor(() => expect(screen.getByTestId('task-activity-empty')).toBeTruthy());

  host.app = { ...host.app, offline: true };
  view.rerender(<TaskActivity tenantId={7} taskId={12} comments={[]} thread={thread} />);
  expect(screen.getByTestId('task-activity')).toBeTruthy();

  cleanup();
  render(<TaskActivity tenantId={7} taskId={12} comments={[]} thread={thread} />);
  expect(screen.queryByTestId('task-activity')).toBeNull();
});

it('names the cause of a failed read: a connection for no answer, the failure line for a refusal', async () => {
  host.history.mockRejectedValueOnce(new OnlineError('Forbidden', 403));
  mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);

  await waitFor(() => expect(screen.getByTestId('task-activity-read-failed').textContent).toBe(labels.activityLoadFailed));
  expect(screen.queryByTestId('task-activity-offline')).toBeNull();

  cleanup();
  host.history.mockRejectedValueOnce(new TransportError('no route'));
  mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);

  await waitFor(() => expect(screen.getByTestId('task-activity-offline')).toBeTruthy());
  expect(screen.queryByTestId('task-activity-read-failed')).toBeNull();
});

it('opens another task on the filter last chosen or heard, not on All', async () => {
  host.history.mockResolvedValue(page([row(1, 'Moved the task', '2026-11-07T09:00:00Z')]));
  mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);
  fireEvent.click(screen.getByTestId('task-activity-filter-comments'));

  cleanup();
  // A read that is still on its way: the first draw is already Comments.
  host.history.mockReturnValue(new Promise(() => undefined));
  mount([comment(1, 'Hello', '2026-11-07T10:00:00Z')]);

  expect(host.press['task-activity-filter-comments'].accessibilityState).toEqual({ selected: true });
  expect(host.press['task-activity-filter-all'].accessibilityState).toEqual({ selected: false });
});
