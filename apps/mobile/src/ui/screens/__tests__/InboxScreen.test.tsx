// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({
  removeAnyway: vi.fn(async () => null), changeItBack: vi.fn(async () => null), leaveIt: vi.fn(async () => {}), touch: vi.fn(),
  news: [] as unknown[],
  happened: [] as unknown[],
  cards: {} as Record<string, unknown>,
  pressed: {} as Record<string, any>,
  completeTask: vi.fn(async () => {}), scheduleTask: vi.fn(async () => {}), sayDone: vi.fn(), openWhen: vi.fn(), platform: 'ios',
  // O21: the home board's sections a row's swipe Move offers, and its picker.
  editTask: vi.fn(async () => {}), moveTask: vi.fn(async () => {}), openChoice: vi.fn(), sections: [] as { id: number; name: string }[],
  lost: [] as { id: number }[],
  // The mark store `readMark`/`writeMark` below reads and writes — real
  // enough to prove a dismissal is persisted and a fresh refusal un-dismisses.
  marks: {} as Record<string, string>,
}));

vi.mock('react-native', async () => {
  const web = await vi.importActual<any>('react-native-web');

  return {
    ...web,
    Platform: { get OS() { return held.platform; } },
    // Keep each Pressable's props by testID, so an accessibility action can be fired.
    Pressable: (props: any) => { held.pressed[props.testID] = props; return <web.Pressable {...props} />; },
  };
});
// D9: the mark-read control moved into the native header.
const nav = vi.hoisted(() => ({ setOptions: vi.fn() }));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => nav }));
vi.mock('../../parts', () => ({
  AppBar: () => null,
  SectionHeading: ({ count }: { count?: number }) => <div data-testid="heading-count">{count === undefined ? '' : String(count)}</div>,
  completedTaskNews: vi.fn(async () => ({ done: true })),
  useDone: () => held.sayDone,
  Swipeable: ({ children, leading = [], trailing = [] }: { children: React.ReactNode; leading?: any[]; trailing?: any[] }) => (
    <div>
      {[...leading, ...trailing].map((one) => <button key={one.key} data-testid={`swipe-${one.key}`} onClick={one.onPress} />)}
      {children}
    </div>
  ),
  Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Button: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button>,
}));
vi.mock('../../sheets/host', () => ({ useSheet: (route: string) => (route === 'whenSheet' ? held.openWhen : held.openChoice) }));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { inline: 18 } }));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 0 }));
vi.mock('../../theme', () => ({ colour: {}, space: {}, text: {}, themed: () => ({}) }));
vi.mock('../../state', () => ({
  useApp: () => ({ db: {}, touch: held.touch, locale: 'en', today: '2026-09-05', clockFormat: '24h' }),
  useView: (read: () => unknown) => (read.toString().includes('syncScreen')
    ? { news: held.news, lost: held.lost }
    : read.toString().includes('sections:') ? held.sections
      : { items: held.happened, cards: new Map(Object.entries(held.cards)) }),
}));
vi.mock('@piju/core/view/cards', () => ({ MILESTONE: 'milestone', cardsWhereEditable: vi.fn(), pendingKeys: vi.fn() }));
vi.mock('@piju/core/view/sync', () => ({ syncScreen: vi.fn() }));
vi.mock('@piju/core/view/inbox', () => ({ inboxNews: vi.fn() }));
vi.mock('@piju/core/store/store', () => ({
  INBOX_MARK: 'inbox',
  readMark: vi.fn(async (_db: unknown, name: string) => (name in held.marks ? held.marks[name] : 'x')),
  writeMark: vi.fn(async (_db: unknown, name: string, at: string) => { held.marks[name] = at; }),
}));
vi.mock('@piju/core/actions/write', () => ({
  changeItBack: held.changeItBack, leaveIt: held.leaveIt, removeAnyway: held.removeAnyway,
  completeTask: held.completeTask, scheduleTask: held.scheduleTask, editTask: held.editTask, moveTask: held.moveTask,
}));

import { InboxScreen } from '../InboxScreen';
import { strings } from '../../strings';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { syncLabels } from '@piju/ui/sync-labels';

const words = taskDetailLabels('en');
const sync = syncLabels('en');
const noop = () => {};

afterEach(() => { cleanup(); vi.clearAllMocks(); held.sections = []; held.happened = []; held.cards = {}; held.platform = 'ios'; held.lost = []; held.marks = {}; });

const row = (over: object = {}) => ({
  key: 'changed:7:12', kind: 'changed', tenantId: 7, taskId: 12, taskTitle: 'Launch', at: Date.parse('2026-09-05T09:30:00'),
  said: null, who: null, what: null, space: 'Gala', dueDate: '2026-09-08', dueTime: null, durationMinutes: null, ...over,
});
const card = (over: object = {}) => ({ tenantId: 7, id: 12, type: 'task', done: false, canEdit: true, dueDate: '2026-09-08', dueTime: null, durationMinutes: null, ...over });

const item = { id: 41, tenantId: 7, taskId: 12, taskTitle: 'Launch', headline: 'Taking this off a board needs your say', body: 'Server words.', field: 'space_id', yours: null, theirs: null };

it('answers a stranded assignee with Remove, naming who loses sight, and never Change it back', async () => {
  held.news = [{ ...item, confirm: { spaceId: 3, atRisk: [{ id: 5, name: 'Ada' }, { id: 6, name: 'Bo' }] } }];
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  expect(screen.getByText(words.boardConfirmAssignee.replace(':names', 'Ada, Bo'))).toBeTruthy();
  expect(screen.queryByText(strings.changeItBack)).toBeNull();

  await act(async () => fireEvent.click(screen.getByText(words.boardRemove)));
  expect(held.removeAnyway).toHaveBeenCalledWith({}, 41);
  expect(held.touch).toHaveBeenCalled();
});

it('keeps Change it back for an edit conflict', () => {
  held.news = [item];
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  expect(screen.getByText('Server words.')).toBeTruthy();
  expect(screen.getByText(strings.changeItBack)).toBeTruthy();
  expect(screen.queryByText(words.boardRemove)).toBeNull();
});

it('shows an error and does not touch when leaveIt fails, instead of throwing', async () => {
  held.news = [item];
  held.leaveIt.mockRejectedValueOnce(new Error('offline'));
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  await act(async () => fireEvent.click(screen.getByText(strings.leaveIt)));

  expect(await screen.findByText(words.saveFailed)).toBeTruthy();
  expect(held.touch).not.toHaveBeenCalled();
});

it('names nobody when the server named nobody, and still offers Remove', () => {
  held.news = [{ ...item, confirm: { spaceId: 3, atRisk: [] } }];
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  expect(screen.getByText('Server words.')).toBeTruthy();
  expect(screen.queryByText(/will no longer be able/)).toBeNull();
  expect(screen.getByText(words.boardRemove)).toBeTruthy();
});

it('offers the native header’s mark-read item only while there is something to clear (D9)', async () => {
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  const empty = nav.setOptions.mock.calls.at(-1)?.[0];

  expect(empty.headerRight).toBeUndefined();
  expect(empty.unstable_headerRightItems()).toEqual([]);

  cleanup();
  held.happened = [row()];
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  const shown = nav.setOptions.mock.calls.at(-1)?.[0];

  expect(shown.headerRight).toBeTypeOf('function');
  await act(async () => shown.unstable_headerRightItems()[0].onPress());
  expect(held.touch).toHaveBeenCalled();
});

it('shows a one-line, plural-aware notice for a refusal, and opens Sync on tap', async () => {
  held.lost = [{ id: 1 }];
  const onOpenSync = vi.fn();
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={onOpenSync} />);

  fireEvent.click(await screen.findByText(sync.lostNotice(1)));
  expect(onOpenSync).toHaveBeenCalled();

  cleanup();
  held.lost = [{ id: 1 }, { id: 2 }];
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={onOpenSync} />);
  expect(await screen.findByText(sync.lostNotice(2))).toBeTruthy();
});

it('✕ dismisses the notice and persists it, and a fresh refusal brings it back', async () => {
  held.lost = [{ id: 3 }];
  const onOpenSync = vi.fn();
  const { rerender } = render(<InboxScreen onOpen={vi.fn()} onOpenSync={onOpenSync} />);

  await screen.findByText(sync.lostNotice(1));
  await act(async () => fireEvent.click(screen.getByTestId('inbox-lost-dismiss')));

  expect(screen.queryByText(sync.lostNotice(1))).toBeNull();
  expect(onOpenSync).not.toHaveBeenCalled();
  expect(held.marks.lost_dismissed_id).toBe('3');

  // A NEW refusal (a higher id) is never hidden by an old dismissal.
  held.lost = [{ id: 3 }, { id: 4 }];
  rerender(<InboxScreen onOpen={vi.fn()} onOpenSync={onOpenSync} />);
  expect(await screen.findByText(sync.lostNotice(1))).toBeTruthy();
});

it('draws who, what and when, and composes the accessibility label from the three lines', () => {
  held.happened = [row({ kind: 'comment', key: 'comment:7:1', said: 'Pushed to Friday.', who: 'Maria' })];
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  expect(screen.getByText('Maria: Pushed to Friday.')).toBeTruthy();
  expect(screen.getByText('09:30 · Gala')).toBeTruthy();
  expect(screen.getByTestId('inbox-comment:7:1').getAttribute('aria-label')).toBe('Launch, Maria: Pushed to Friday., 09:30 · Gala');
});

it('prefers the server sentence, and says Updated for a change the feed has not described', () => {
  held.happened = [row({ what: 'Marta moved it to Friday' }), row({ key: 'changed:7:13', taskId: 13, taskTitle: 'Other' })];
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  expect(screen.getByText('Marta moved it to Friday')).toBeTruthy();
  expect(screen.getByText(strings.inboxChanged)).toBeTruthy();
});

it('swipes left to Priority and the home board\'s Move, and never completes on a swipe (O21)', async () => {
  held.happened = [row()];
  held.cards = { '7:12': card({ priority: 'medium', spaceId: 3 }) };
  held.sections = [{ id: 4, name: 'Doing' }];
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  expect(screen.queryByTestId('swipe-right')).toBeNull();
  fireEvent.click(screen.getByTestId('swipe-move'));
  await act(async () => held.openChoice.mock.calls[0][0].onChoose(4));
  expect(held.moveTask).toHaveBeenCalledWith({}, 7, 12, { sectionId: 4, at: 'end' });

  fireEvent.click(screen.getByTestId('swipe-priority'));
  await act(async () => held.openChoice.mock.calls[1][0].onChoose('high'));
  expect(held.editTask).toHaveBeenCalledWith({}, 7, 12, { priority: 'high' });
  expect(held.completeTask).not.toHaveBeenCalled();
});

it('a right swipe opens When with the card\'s due values and schedules what it returns', async () => {
  held.happened = [row()];
  held.cards = { '7:12': card() };
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  fireEvent.click(screen.getByTestId('swipe-when'));

  const sheet = held.openWhen.mock.calls[0][0];

  expect(sheet.value).toEqual({ due_date: '2026-09-08', due_time: null, duration_minutes: null });
  await act(async () => sheet.onSet({ due_date: '2026-09-09' }));
  expect(held.scheduleTask).toHaveBeenCalledWith({}, 7, 12, { due_date: '2026-09-09' });
});

it.each([
  ['a milestone', { type: 'milestone' }, true],
  ['a done task', { done: true }, true],
  ['a read-only task', { canEdit: false }, false],
])('%s swipes only when editable', (_name, over, swipes) => {
  held.happened = [row()];
  held.cards = { '7:12': card(over) };
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  expect(screen.queryByTestId('swipe-when') !== null).toBe(swipes);
  expect(screen.queryByTestId('swipe-priority') !== null).toBe(swipes);
});

it('a row whose card is missing has no swipe at all', () => {
  held.happened = [row()];
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);

  expect(screen.queryByTestId('swipe-when')).toBeNull();
  expect(screen.queryByTestId('swipe-priority')).toBeNull();
});

it('offers complete and the swipe\'s own acts as accessibility actions', async () => {
  held.happened = [row()];
  held.cards = { '7:12': card() };
  held.sections = [{ id: 4, name: 'Doing' }];
  const onOpen = vi.fn();
  render(<InboxScreen onOpen={onOpen} onOpenSync={noop} />);

  const props = () => held.pressed['inbox-changed:7:12'];
  const act_ = (name: string) => props().onAccessibilityAction({ nativeEvent: { actionName: name } });

  expect(props().accessibilityActions.map((one: any) => one.name)).toEqual(['activate', 'complete', 'when', 'priority', 'move']);
  await act(async () => act_('complete'));
  expect(held.completeTask).toHaveBeenCalledWith({}, 7, 12);
  act_('when');
  expect(held.openWhen).toHaveBeenCalledOnce();
  act_('move');
  expect(held.openChoice).toHaveBeenCalledOnce();
  act_('activate');
  expect(onOpen).toHaveBeenCalledWith({ tenantId: 7, id: 12 });

  cleanup();
  held.sections = [];
  held.cards = { '7:12': card({ type: 'milestone' }) };
  render(<InboxScreen onOpen={onOpen} onOpenSync={noop} />);
  expect(props().accessibilityActions.map((one: any) => one.name)).toEqual(['activate', 'when', 'priority']);

  cleanup();
  held.cards = {};
  render(<InboxScreen onOpen={onOpen} onOpenSync={noop} />);
  expect(props().accessibilityActions).toBeUndefined();
});

it('shows the count in the heading on Android only', () => {
  held.happened = [row()];
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);
  expect(screen.getByTestId('heading-count').textContent).toBe('');

  cleanup();
  held.platform = 'android';
  render(<InboxScreen onOpen={vi.fn()} onOpenSync={noop} />);
  expect(screen.getByTestId('heading-count').textContent).toBe('1');
});
