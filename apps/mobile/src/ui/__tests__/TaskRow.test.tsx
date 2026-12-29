// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Card } from '@piju/core/view/cards';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import type { RowColumnKey } from '@piju/ui/components/app/task/TaskRowContent';
const host = vi.hoisted(() => ({
  row: {} as any, swipe: {} as any, knock: vi.fn(), density: 'comfortable' as 'comfortable' | 'compact',
  // O21: the home board's stored sections, and the sheets a swipe button opened.
  sections: [] as { id: number; name: string }[], opened: {} as Record<string, any>, touch: vi.fn(),
}));
vi.mock('react-native', async () => {
  const ui = await import('@piju/ui');
  return { ...ui, Pressable: (props: any) => { host.row = props; return <ui.Pressable {...props} />; } };
});
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: any) => children }));
const APP = { db: 'DB', today: '2026-09-30', touch: host.touch, locale: 'it', manyWorkspaces: true, me: 3 as number | null, clockFormat: '24h' as '24h' | '12h', look: { muteColours: false }, pairing: null as null | { token: string; baseUrl: string } };
vi.mock('../state', () => ({ useApp: () => APP, useView: () => host.sections }));
vi.mock('../sheets/host', () => ({ useSheet: (route: string) => (props: any) => { host.opened[route] = props; return true; } }));
const write = vi.hoisted(() => ({ moveTask: vi.fn(async () => {}), editTask: vi.fn(async () => {}), scheduleTask: vi.fn(async () => {}) }));
vi.mock('@piju/core/actions/write', () => write);
const platform = vi.hoisted(() => ({ cachePersonPhoto: vi.fn(async () => null as string | null) }));
vi.mock('../platform', () => ({ cachePersonPhoto: platform.cachePersonPhoto }));
vi.mock('../parts', () => ({ Swipeable: (props: any) => { host.swipe = props; return props.children; } }));
vi.mock('../haptics', () => ({ knock: host.knock }));
// ⚠️ MOCKED FOR ITS IMPORTS, NOT ITS OUTPUT — see `DrawerSheet.test.tsx`'s own
// note: `ContextMenu` reaches `expo-blur` through `../surface`, which reads
// `__DEV__` at import time and fails the whole suite under vitest. `pointOf`
// is the only export `TaskRow` actually uses.
vi.mock('../sheets/ContextMenu', () => ({
  pointOf: (event?: { nativeEvent?: { pageX?: number; pageY?: number } }) =>
    ({ x: event?.nativeEvent?.pageX ?? 0, y: event?.nativeEvent?.pageY ?? 0 }),
}));
vi.mock('../theme', () => ({
  // `paper`: a distinguishable stand-in for the sheet's own root background
  // (fix round item 6's own `rowBare` test needs to tell it apart from unset/undefined).
  colour: { paper: 'PAPER' }, space: {}, priorityStripe: (p: string) => (p === 'urgent' ? 'red' : null), themed: (factory: () => unknown) => factory(),
  densityFactor: () => 1, muteColour: (hex: string | null) => hex, activeDensity: () => host.density,
}));
// D7: the selecting-mode checkbox's own glyph — mocked for the same reason
// every other file in this suite mocks it (`../surface`'s own `expo-blur`
// import breaks under vitest; `Glyph`'s real render is not under test here).
vi.mock('../icons', () => ({ Glyph: (props: { name: string }) => <span data-testid="glyph" data-name={props.name} />, ICON: { tiny: 12 } }));
import { TaskRow } from '../TaskRow';
afterEach(() => { cleanup(); vi.clearAllMocks(); host.swipe = {}; host.sections = []; host.opened = {}; host.density = 'comfortable'; APP.pairing = null; APP.me = 3; APP.clockFormat = '24h'; });
const card: Card = { tenantId: 7, id: 12, title: 'Launch', type: 'task', priority: 'urgent', dueDate: null, dueTime: null, durationMinutes: null, completedAt: null, parentTaskId: null, spaceId: 9, spaceName: 'Marketing', workspaceName: 'Acme', pending: true, local: false, done: false, late: false, when: null, labels: [], assignedTo: null, assignee: null, blockedCount: 0, blockedTooltip: '', openSubtasks: 0 };
it('retains native long press timing, haptic and exact caller identities', () => {
  const other = { ...card, tenantId: 8 }, open = vi.fn(), toggle = vi.fn(), menu = vi.fn();
  render(<TaskRow card={other} onOpen={() => open(other)} onToggle={() => toggle(other)} onLongPress={() => menu(other)} />);
  expect(host.row.delayLongPress).toBe(600);
  host.row.onLongPress(); expect(host.knock).toHaveBeenCalledOnce(); expect(menu).toHaveBeenCalledWith(other);
  fireEvent.click(screen.getByRole('button', { name: `${taskRowLabels('it').complete}: Launch` }));
  expect(toggle).toHaveBeenCalledExactlyOnceWith(other); expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Launch')); expect(open).toHaveBeenCalledExactlyOnceWith(other);
  expect(screen.getByText(taskRowLabels('it').pending)).toBeTruthy();
});
it('passes the press point to onLongPress, and a fallback point when there is none', () => {
  const menu = vi.fn();
  render(<TaskRow card={card} onLongPress={(at) => menu(at)} />);

  host.row.onLongPress({ nativeEvent: { pageX: 40, pageY: 300 } });
  expect(menu).toHaveBeenCalledWith({ x: 40, y: 300 });

  menu.mockClear();
  host.row.onLongPress();
  expect(menu).toHaveBeenCalledWith({ x: 0, y: 0 });
});
it('never offers completion on a milestone, which still swipes to all three', () => {
  host.sections = [{ id: 4, name: 'Doing' }];
  render(<TaskRow card={{ ...card, type: 'milestone' }} onToggle={vi.fn()} />);
  expect(screen.queryByRole('button', { name: `${taskRowLabels('it').complete}: Launch` })).toBeNull();
  expect(host.swipe.leading.map((one: any) => one.key)).toEqual(['when']);
  expect(host.swipe.trailing.map((one: any) => one.key)).toEqual(['priority', 'move']);
});

/** O21: When leading, Priority and Move trailing; completion is the tick's alone. */
it('swipes right to When and left to Priority and the home board\'s Move, each opening its sheet', async () => {
  host.sections = [{ id: 4, name: 'Doing' }];
  render(<TaskRow card={card} onToggle={vi.fn()} />);
  const [when] = host.swipe.leading;
  const [priority, move] = host.swipe.trailing;
  expect([when.label, priority.label, move.label]).toEqual([mobileLabels('it').schedule, taskDetailLabels('it').priority, mobileLabels('it').swipeMove]);

  when.onPress();
  await host.opened.whenSheet.onSet({ due_date: '2026-10-01', due_time: null });
  expect(write.scheduleTask).toHaveBeenCalledWith('DB', 7, 12, { due_date: '2026-10-01', due_time: null });

  priority.onPress();
  expect(host.opened.choiceSheet.chosen).toBe('urgent');
  await host.opened.choiceSheet.onChoose('low');
  expect(write.editTask).toHaveBeenCalledWith('DB', 7, 12, { priority: 'low' });

  move.onPress();
  expect(host.opened.choiceSheet.choices.map((one: any) => one.label)).toEqual([mineLabels('it').unsectioned, 'Doing']);
  await host.opened.choiceSheet.onChoose(4);
  expect(write.moveTask).toHaveBeenCalledWith('DB', 7, 12, { sectionId: 4, at: 'end' });
  await host.opened.choiceSheet.onChoose(-1);
  expect(write.moveTask).toHaveBeenLastCalledWith('DB', 7, 12, { sectionId: null, at: 'end' });
  expect(host.touch).toHaveBeenCalledTimes(4);
});

it('offers Move only where the target has a section, and the caller\'s own target over the home board', async () => {
  render(<TaskRow card={card} />);
  expect(host.swipe.trailing.map((one: any) => one.key)).toEqual(['priority']);
  cleanup();

  const place = vi.fn(async () => {});
  host.sections = [{ id: 4, name: 'Doing' }];
  render(<TaskRow card={card} move={{ sections: [{ id: 9, name: 'Mine' }], place }} />);
  host.swipe.trailing[1].onPress();
  expect(host.opened.choiceSheet.choices.map((one: any) => one.label)).toEqual([mineLabels('it').unsectioned, 'Mine']);
  await host.opened.choiceSheet.onChoose(9);
  expect(place).toHaveBeenCalledWith(card, 9);
  cleanup();

  render(<TaskRow card={card} move={null} />);
  expect(host.swipe.trailing.map((one: any) => one.key)).toEqual(['priority']);
});

it('draws no swipe on a row the reader cannot edit, or a bare one', () => {
  render(<TaskRow card={{ ...card, canEdit: false }} onToggle={vi.fn()} />);
  expect(host.swipe).toEqual({});
  render(<TaskRow card={card} bare onToggle={vi.fn()} />);
  expect(host.swipe).toEqual({});
});

it('a bare row draws the tick and the title and nothing under them', () => {
  const due = { ...card, when: 'Tomorrow', priority: 'medium', assignee: { id: 3, name: 'Ada Lovelace', initials: 'AL' }, labels: [{ id: 1, name: 'Ops', color: null }] };
  render(<TaskRow card={due} bare onToggle={vi.fn()} />);
  expect(screen.getByText('Launch')).toBeTruthy();
  expect(screen.getByRole('button', { name: `${taskRowLabels('it').complete}: Launch` })).toBeTruthy();
  for (const gone of ['Tomorrow', taskRowLabels('it').priorities.medium, 'Marketing', '◇ Acme', 'AL', 'Ops']) {
    expect(screen.queryByText(gone)).toBeNull();
  }
  cleanup();
  render(<TaskRow card={due} onToggle={vi.fn()} />);
  expect(screen.getByText('Tomorrow')).toBeTruthy();
  expect(screen.getByText('Marketing')).toBeTruthy();
});

// Fix round item 6: a transparent `rowBare` let a lifted (dragged) sub-task
// show THROUGH it on Android. It draws the sheet's own root background now.
it('gives a bare row the sheet\'s own background, not a transparent one', () => {
  render(<TaskRow card={card} bare onToggle={vi.fn()} />);

  const style = (host.row.style as (state: { pressed: boolean }) => { backgroundColor?: string }[])({ pressed: false });

  expect(style.find((one) => one?.backgroundColor !== undefined)?.backgroundColor).toBe('PAPER');
});

// D-subtask-tick: the sub-task glyph draws only on an open task with open
// children, and never displaces the milestone/approval title-line glyph —
// `TaskRowContent`'s `glyph()` fallback (`icon` answers `null` for those names).
const subtaskGlyphs = () => screen.queryAllByTestId('glyph').filter((one) => one.getAttribute('data-name') === 'subtasks');

it('draws the sub-task glyph on an open tick with open children, never on a done one or with none, and leaves milestone/approval alone', () => {
  render(<TaskRow card={{ ...card, openSubtasks: 2 }} onToggle={vi.fn()} />);
  expect(subtaskGlyphs()).toHaveLength(1);
  cleanup();

  render(<TaskRow card={{ ...card, openSubtasks: 2, done: true }} onToggle={vi.fn()} />);
  expect(subtaskGlyphs()).toHaveLength(0);
  cleanup();

  render(<TaskRow card={{ ...card, openSubtasks: 0 }} onToggle={vi.fn()} />);
  expect(subtaskGlyphs()).toHaveLength(0);
  cleanup();

  render(<TaskRow card={{ ...card, type: 'milestone', openSubtasks: 3 }} onToggle={vi.fn()} />);
  expect(screen.getByText('◆')).toBeTruthy();
  expect(subtaskGlyphs()).toHaveLength(0);
  cleanup();

  render(<TaskRow card={{ ...card, type: 'approval', openSubtasks: 3 }} onToggle={vi.fn()} />);
  expect(screen.getByText('◈')).toBeTruthy();
});

it('a row that opens is a button to a screen reader, and one that does not is not', () => {
  render(<TaskRow card={card} onOpen={vi.fn()} />);
  expect(host.row.accessibilityRole).toBe('button');
  cleanup();
  render(<TaskRow card={card} />);
  expect(host.row.accessibilityRole).toBeUndefined();
});

/** D7: selecting swaps the press for a tick, and withdraws the swipe/long-press. */
it('toggles the tick on a press while selecting, instead of opening or swiping', () => {
  const open = vi.fn(), toggle = vi.fn(), select = vi.fn(), longPress = vi.fn();

  render(<TaskRow card={card} onOpen={open} onToggle={toggle} onLongPress={longPress} selecting selected={false} onSelectToggle={select} />);

  fireEvent.click(screen.getByText('Launch'));
  expect(select).toHaveBeenCalledOnce();
  expect(open).not.toHaveBeenCalled();

  // No `Swipeable` wraps the row while selecting, and no long press either.
  expect(host.swipe).toEqual({});
  expect(host.row.onLongPress).toBeUndefined();
});

it('draws the tick glyph only once selected', () => {
  render(<TaskRow card={card} selecting selected onSelectToggle={() => {}} />);
  expect(screen.getByTestId('task-row-checkbox').querySelector('[data-testid="glyph"]')).toBeTruthy();

  cleanup();
  render(<TaskRow card={card} selecting selected={false} onSelectToggle={() => {}} />);
  expect(screen.getByTestId('task-row-checkbox').querySelector('[data-testid="glyph"]')).toBeNull();
});

/** D-phone-redesign: the comfortable row keeps due/board/workspace, but never the priority word — the tick's own ring carries it. */
it('draws the comfortable row with due, board and workspace, and no priority word', () => {
  const due = { ...card, when: 'Tomorrow', priority: 'medium', spaceName: 'Marketing', workspaceName: 'Acme' };
  render(<TaskRow card={due} onToggle={vi.fn()} />);
  expect(screen.getByText('Tomorrow')).toBeTruthy();
  expect(screen.getByText('Marketing')).toBeTruthy();
  // The phone's workspace mark: the app's building glyph and the name, spoken as "Workspace: Acme" — never "◇ Acme".
  expect(screen.getByLabelText(`${mobileLabels('it').workspace}: Acme`)).toBeTruthy();
  expect(screen.queryAllByTestId('glyph').some((one) => one.getAttribute('data-name') === 'workspace')).toBe(true);
  expect(screen.queryByText('◇ Acme')).toBeNull();
  expect(screen.queryByText(taskRowLabels('it').priorities.medium)).toBeNull();
});

/** Compact density switches the row to one line — still drawn, still readable. */
it('draws the compact one-line row when density is compact', () => {
  host.density = 'compact';
  const due = { ...card, when: 'Tomorrow' };
  render(<TaskRow card={due} onToggle={vi.fn()} />);
  expect(screen.getByText('Launch')).toBeTruthy();
  expect(screen.getByText('Tomorrow')).toBeTruthy();
});

/** The web's `column_preferences`: a hidden key draws nothing for it. */
it('hides a column the caller marks hidden', () => {
  const due = { ...card, when: 'Tomorrow', spaceName: 'Marketing' };
  render(<TaskRow card={due} onToggle={vi.fn()} hidden={new Set<RowColumnKey>(['due', 'space'])} />);
  expect(screen.queryByText('Tomorrow')).toBeNull();
  expect(screen.queryByText('Marketing')).toBeNull();
});

/** Home and My tasks: the reader's own avatar on their own list is nothing new. */
it('hides the assignee only on the reader’s own row, and only when hideSelf is asked for', () => {
  const mine = { ...card, assignedTo: 3, assignee: { id: 3, name: 'Ada Lovelace', initials: 'AL' } };
  render(<TaskRow card={mine} onToggle={vi.fn()} hideSelf />);
  expect(screen.queryByLabelText('Ada Lovelace')).toBeNull();
  cleanup();
  render(<TaskRow card={mine} onToggle={vi.fn()} />);
  expect(screen.getByLabelText('Ada Lovelace')).toBeTruthy();
  cleanup();
  render(<TaskRow card={{ ...mine, assignedTo: 4, assignee: { id: 4, name: 'Bob Byte', initials: 'BB' } }} onToggle={vi.fn()} hideSelf />);
  expect(screen.getByLabelText('Bob Byte')).toBeTruthy();
  cleanup();
  APP.me = null; // not read yet: nothing is hidden
  render(<TaskRow card={mine} onToggle={vi.fn()} hideSelf />);
  expect(screen.getByLabelText('Ada Lovelace')).toBeTruthy();
});

/** O5: High and Urgent say their word, in both densities; Medium and Low never do. */
it('draws the priority word for high and urgent only, in comfortable and compact', () => {
  const word = (priority: string) => taskRowLabels('it').priorities[priority as 'high'];
  for (const density of ['comfortable', 'compact'] as const) {
    host.density = density;
    render(<TaskRow card={{ ...card, priority: 'high' }} onToggle={vi.fn()} />);
    expect(screen.getByText(word('high'))).toBeTruthy();
    cleanup();
    render(<TaskRow card={{ ...card, priority: 'medium' }} onToggle={vi.fn()} />);
    expect(screen.queryByText(word('medium'))).toBeNull();
    cleanup();
  }
});

/** Under a day heading the date is said already: only the time is left. */
it('shows the time alone when dayShown, in the reader’s clock', () => {
  const timed = { ...card, when: 'Oggi 09:00', dueDate: '2026-09-29', dueTime: '09:00:00' };
  render(<TaskRow card={timed} onToggle={vi.fn()} dayShown />);
  expect(screen.getByText('09:00')).toBeTruthy();
  expect(screen.queryByText('Oggi 09:00')).toBeNull();
  cleanup();
  APP.clockFormat = '12h';
  render(<TaskRow card={timed} onToggle={vi.fn()} dayShown />);
  expect(screen.getByText('9:00 AM')).toBeTruthy();
});

/** Hiding the priority column drops the ring on the tick AND the stripe
 * beside it — the same signal shown twice otherwise. */
it('skips the priority stripe when the priority column is hidden', () => {
  const due = { ...card, priority: 'urgent' };
  const stripeSelector = '[style*="position: absolute"][style*="width: 3px"]';
  const { container } = render(<TaskRow card={due} onToggle={vi.fn()} />);
  expect(container.querySelector(stripeSelector)).toBeTruthy();
  cleanup();

  const hiddenRender = render(<TaskRow card={due} onToggle={vi.fn()} hidden={new Set<RowColumnKey>(['priority'])} />);
  expect(hiddenRender.container.querySelector(stripeSelector)).toBeNull();
});

/** Finding 2: no raw, unauthenticated `<Image>` of the assignee's photo URL —
 * a fetched-and-cached local file is what draws, through `cachePersonPhoto`,
 * with initials as the fallback until (or unless) it resolves. */
it('fetches the assignee\'s photo through cachePersonPhoto rather than drawing the bare URL', async () => {
  APP.pairing = { token: 't', baseUrl: 'https://api.test' };
  platform.cachePersonPhoto.mockResolvedValueOnce('file:///cache/face-3.jpg');
  const mine = { ...card, assignee: { id: 3, name: 'Ada Lovelace', initials: 'AL', avatar: 'https://api.test/api/v1/people/3/photo' } };

  render(<TaskRow card={mine} onToggle={vi.fn()} />);

  expect(screen.getByText('AL')).toBeTruthy(); // initials draw first, before the fetch settles
  await waitFor(() => expect(platform.cachePersonPhoto).toHaveBeenCalledWith(3, mine.assignee.avatar, 't', 7, 'https://api.test'));
});

/** The avatar box has only a min size: an in-flow photo grew it to its own pixel size
 * (a full-height stripe down the row on the phone). The photo must fill, not size, the box. */
it('draws the photo absolutely inside the avatar box, so it cannot size the box', async () => {
  APP.pairing = { token: 't', baseUrl: 'https://api.test' };
  platform.cachePersonPhoto.mockResolvedValueOnce('file:///cache/face-3.jpg');
  const mine = { ...card, assignee: { id: 3, name: 'Ada Lovelace', initials: 'AL', avatar: 'https://api.test/api/v1/people/3/photo' } };

  const { container } = render(<TaskRow card={mine} onToggle={vi.fn()} />);

  await waitFor(() => expect(screen.queryByText('AL')).toBeNull());
  const face = container.querySelector('img')?.parentElement ?? container.querySelector('[style*="face-3"]');
  expect(face).toBeTruthy();
  expect(getComputedStyle(face as Element).position).toBe('absolute');
});

it('keeps the initials when the photo fetch fails', async () => {
  APP.pairing = { token: 't', baseUrl: 'https://api.test' };
  platform.cachePersonPhoto.mockResolvedValueOnce(null);
  const mine = { ...card, assignee: { id: 3, name: 'Ada Lovelace', initials: 'AL', avatar: 'https://api.test/api/v1/people/3/photo' } };

  render(<TaskRow card={mine} onToggle={vi.fn()} />);
  await waitFor(() => expect(platform.cachePersonPhoto).toHaveBeenCalledOnce());
  expect(screen.getByText('AL')).toBeTruthy();
});

// P1b: the tick inside the row is no separate VoiceOver element on iOS, so the
// row itself speaks the priority and offers the verb.
it('speaks High and Urgent on the row, not Medium, and offers a complete action that toggles', () => {
  const toggle = vi.fn(), open = vi.fn();
  render(<TaskRow card={{ ...card, priority: 'high' }} onOpen={open} onToggle={toggle} />);
  expect(host.row.accessibilityValue.text).toBe(taskRowLabels('it').priorities.high);
  expect(host.row.accessibilityActions.map((a: any) => a.name)).toEqual(['activate', 'toggle', 'when', 'priority']);
  host.row.onAccessibilityAction({ nativeEvent: { actionName: 'toggle' } }); expect(toggle).toHaveBeenCalledOnce();
  host.row.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }); expect(open).toHaveBeenCalledOnce();
  // O21: the swipe's buttons, as actions.
  host.row.onAccessibilityAction({ nativeEvent: { actionName: 'priority' } }); expect(host.opened.choiceSheet).toBeTruthy();
  cleanup();
  render(<TaskRow card={{ ...card, priority: 'medium' }} onToggle={toggle} />);
  expect(host.row.accessibilityValue).toBeUndefined();
  cleanup();
  render(<TaskRow card={card} selecting onToggle={toggle} />);
  expect(host.row.accessibilityActions).toBeUndefined();
});
