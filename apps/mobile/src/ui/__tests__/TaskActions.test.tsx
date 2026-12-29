// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render as mount, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({
  edit: vi.fn(async () => {}), remove: vi.fn(async () => {}), touch: vi.fn(), done: vi.fn(), openFocus: vi.fn(),
  convert: vi.fn(async () => {}), link: vi.fn(async () => {}), unlink: vi.fn(async () => {}), home: vi.fn(async () => {}),
  alert: vi.fn(), share: vi.fn(async () => ({})), act: vi.fn(), parents: vi.fn(), spaceOptions: vi.fn(), departed: vi.fn(async () => {}),
  syncNow: vi.fn(async () => {}),
  mergeOptions: vi.fn(), mergePreview: vi.fn(), notice: vi.fn(),
  offline: false, manyWorkspaces: false,
  /** Rows the queue holds under the task, and whether a made task has landed. */
  queued: 0, landed: true,
  preview: null as null | { subtasks: number; kept: number[]; asked: number[]; subtree: number[] },
  targets: [] as Array<{ spaceId: number; name: string; isPersonal: boolean }>,
  spaces: [] as Array<{ id: number; name: string }>,
  keys: 0,
  note: null as null | { space_id: number },
  /** `storedPeople(db, tenantId, spaceId)` — the task's board's viewers. */
  people: [] as Array<{ id: number; name: string; initials: string }>,
  /** The reader's own pin and hold on the task (`flagsOf()`), and the `task.flags` write. */
  flags: { pinned: false, held: false },
  setFlags: vi.fn(async () => {}),
  dayPriority: vi.fn(async () => {}),
  PinLimit: class PinLimitReached extends Error {},
}));

// ⚠️ EACH MOCK CLOSES ITSELF, THEN RUNS THE ROW — in one handler, as the real
// menu and sheet do. That ordering is what unmounted the follow-up pickers.
type Row = { key: string; label: string; danger?: boolean; detail?: string; on?: boolean; disabled?: boolean; onPress: () => void };
// react-native-web under @piju/ui, for the real sheet routes and `@react-navigation/native`.
vi.mock('react-native', async () => ({
  ...(await import('react-native-web' as string)), ...(await import('@piju/ui')),
  Alert: { alert: held.alert }, Share: { share: held.share },
}));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: {} }));
vi.mock('@expo/ui/community/datetime-picker', () => ({ DateTimePicker: () => null }));
// `WhenSheet`'s local-reminder note names `expo-notifications`; reminder-notify.test.ts covers it.
vi.mock('../reminder-notify', () => ({ reminderEnvironment: async () => ({ note: null, zone: null, allDayHour: null }), openReminderSettings: vi.fn() }));
vi.mock('../sheets/ContextMenu', () => ({
  CORNER: { x: 0, y: 0 },
  ContextMenu: ({ groups, at, onClose, afterDismiss }: { groups: Array<{ items: Row[] }>; at: { x: number; y: number }; onClose: () => void; afterDismiss?: boolean }) => (
    <div data-testid="menu" data-at={`${at.x},${at.y}`} data-after-dismiss={String(afterDismiss === true)}>
      {groups.flatMap((group) => group.items).map((one) => <button key={one.key} data-key={one.key} data-danger={one.danger === true} data-detail={one.detail ?? ''} data-on={String(one.on)} data-disabled={String(one.disabled === true)} onClick={() => { if (one.disabled) return; onClose(); one.onPress(); }}>{one.label}</button>)}
    </div>
  ),
  ChoiceMenu: ({ choices, at, onChoose, onClose }: { choices: Array<{ value: string; label: string; detail?: string }>; at: { x: number; y: number }; onChoose: (value: string) => void; onClose: () => void }) => (
    <div data-testid="choice-menu" data-at={`${at.x},${at.y}`}>
      {choices.map((one) => <button key={one.value} data-detail={one.detail ?? ''} onClick={() => { onClose(); onChoose(one.value); }}>{one.label}</button>)}
    </div>
  ),
}));
// Mocked for its imports too: the real one reaches `../surface` and expo-blur.
// `WhenSheet`'s day-shortcut row draws real `Chip`s now that the calendar is
// always on screen (2026-09-23's redesign) rather than behind a "Pick a
// day…" step this suite never opened; stubbed the same minimal way
// `WhenSheet.test.tsx` already does, so this suite still never pulls in the
// real, animation-heavy `parts.tsx`.
vi.mock('../parts', () => ({
  useDone: () => held.done,
  useOpenFocus: () => held.openFocus,
  useNotice: () => held.notice,
  completedTaskNews: async (_app: any, task: any) => task,
  Button: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button>,
  Chip: ({ label, onPress }: { label: string; onPress?: () => void }) => <button disabled={!onPress} onClick={onPress}>{label}</button>,
}));
// Fix round: `WhenSheet` now draws its head through the shared `SheetHeader`,
// which reaches `Chrome` from `../surface` — its own native material ladder,
// `surface.test.tsx`'s to prove, and `expo-blur` throws on import under
// jsdom (`__DEV__ is not defined`) without this stand-in. Same mock
// `WhenSheet.test.tsx` already uses.
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../platform', () => ({ deviceRandomBytes: vi.fn() }));
const db = {
  get: vi.fn(async (sql: string) => (sql.includes('from queue') ? { n: held.queued }
    : sql.includes('from notes') ? held.note
      : held.landed ? { n: 1 } : null)),
};
vi.mock('../state', () => ({
  useApp: () => ({
    db, today: '2026-09-22', locale: 'en', touch: held.touch, offline: held.offline, manyWorkspaces: held.manyWorkspaces,
    transport: held.offline ? null : vi.fn(), syncNow: held.syncNow, syncAfter: held.syncNow, pairing: { baseUrl: 'https://piju.test' }, serverUrl: 'https://x.test',
    // `SharedTokens` reads this now that `WhenSheet`'s calendar is always on
    // screen rather than behind a "Pick a day…" step this suite never opened.
    look: { accent: 'indigo' },
  }),
  // ⚠️ BY WHAT THE READ ASKS FOR, the drawer test's trick: each `useView` names its query.
  useView: (read: () => unknown) => {
    const source = read.toString();
    if (source.includes('deletePreview')) return held.preview;
    if (source.includes('linkTargets')) return held.targets;
    if (source.includes('pendingUnder')) return held.queued > 0;
    // Fix round, finding 7: "Move to space" reads a local `writableSpaces()`
    // now (`space_roles`-filtered, `linkTargets`'s own rule ported), not the
    // generic, unfiltered `spaces()` store accessor.
    if (source.includes('writableSpaces')) return held.spaces;
    if (source.includes('storedPeople')) return held.people;
    if (source.includes('flagsOf')) return held.flags;

    return [];
  },
}));
vi.mock('@piju/core/store/store', () => ({ sections: vi.fn(), storedPeople: vi.fn(), spaces: vi.fn() }));
vi.mock('@piju/core/view/drawer', () => ({ deletePreview: vi.fn(), linkTargets: vi.fn() }));
vi.mock('@piju/core/store/apply', () => ({ forgetDepartedTask: held.departed }));
vi.mock('@piju/core/view/notes', () => ({
  boardNotes: async () => ({ groups: [{ notes: [{ id: 70, tenantId: 7, title: 'Launch' }] }] }),
}));
vi.mock('@piju/core/wire/batch', () => ({ mintIdempotencyKey: () => `key-${++held.keys}` }));
vi.mock('@piju/core/wire/online', async (original) => ({
  ...await original<object>(), act: held.act, parentOptions: held.parents, spaceOptions: held.spaceOptions,
  mergeOptions: held.mergeOptions, mergePreview: held.mergePreview,
}));
vi.mock('@piju/core/actions/write', () => ({
  assignTask: vi.fn(), completeTask: vi.fn(), reopenTask: vi.fn(), scheduleTask: vi.fn(), moveTask: vi.fn(),
  editTask: held.edit, deleteTask: held.remove, convertType: held.convert, linkSpace: held.link,
  unlinkSpace: held.unlink, setHomeSpace: held.home, setTaskFlags: held.setFlags, setDayPriority: held.dayPriority, PinLimitReached: held.PinLimit,
}));

import { NavigationContainer, StackActions } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { TaskActions, pendingUnder, plural, useTaskActionGroups, writableSpaces } from '../TaskActions';
import { deletePreview } from '@piju/core/view/drawer';
import { assignTask, moveTask } from '@piju/core/actions/write';
import { nav } from '../sheets/host';
import { ActionSheetRoute } from '../sheets/ActionSheet';
import { ChoiceSheetRoute } from '../sheets/ChoiceSheet';
import { WhenSheetRoute } from '../sheets/WhenSheet';
import { MergeSheetRoute } from '../sheets/MergeSheet';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { focusLabels } from '@piju/ui/focus-labels';
import { freshDb } from '@piju/core/store/node';
import { strings } from '../strings';
import { pinWords } from '../pinning';
import { mineStrings } from '@piju/ui/generated/mine';
import { OnlineError } from '@piju/core/wire/online';
import { dayShortcuts } from '@piju/core/when/pick';
import type { Card } from '@piju/core/view/cards';
import type { Drawer } from '@piju/core/view/drawer';

const words = taskDetailLabels('en');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  Object.assign(held, { offline: false, manyWorkspaces: false, queued: 0, landed: true, preview: null, targets: [], note: null, spaces: [], people: [], flags: { pinned: false, held: false } });
});

/**
 * ⚠️ OVER THE THIN NAVIGATORS (`./navigators.tsx`), with Shell's three sheet
 * routes: unanchored, the menu and its pickers are routes, not children.
 */
const Stack = createNativeStackNavigator();
// A stand-in for the real DrawerSheet's own 'task' route (fix round, finding
// 1) — just enough to prove `settleMergedDrawers` (`sheets/host.ts`) replaced
// or dropped the right one, without mounting the real drawer.
const TaskProbe = ({ route }: { route: { params?: unknown } }) => {
  const params = route.params as { tenantId: number; id: number } | undefined;

  return <div data-testid="task-route" data-tenant={params?.tenantId} data-id={params?.id} />;
};
const Root = ({ ui }: { ui: React.ReactElement | null }) => (
  <NavigationContainer ref={nav}>
    <Stack.Navigator>
      <Stack.Screen name="home">{() => ui}</Stack.Screen>
      <Stack.Screen name="task" getId={({ params }) => `${(params as { tenantId: number })?.tenantId}:${(params as { id: number })?.id}`}>
        {(props) => <TaskProbe {...props} />}
      </Stack.Screen>
      <Stack.Screen name="actionSheet" component={ActionSheetRoute} />
      <Stack.Screen name="choiceSheet" component={ChoiceSheetRoute} />
      <Stack.Screen name="whenSheet" component={WhenSheetRoute} />
      <Stack.Screen name="mergeSheet" component={MergeSheetRoute} />
    </Stack.Navigator>
  </NavigationContainer>
);
const render = (ui: React.ReactElement) => mount(<Root ui={ui} />);
/**
 * ⚠️ THE CONTAINER FIRST, AS IN THE APP: it turns ready a tick after it mounts,
 * and a route opened before that — TaskActions' unanchored menu opens on mount
 * — goes nowhere.
 */
const renderReady = async (ui: React.ReactElement) => {
  const view = mount(<Root ui={null} />);

  await act(async () => {});
  expect(nav.isReady()).toBe(true);
  await act(async () => { view.rerender(<Root ui={ui} />); });

  return view;
};
/** The route on top, as the thin stack draws it. */
const top = () => document.querySelector('[data-route]:not([hidden])');

const card = { id: 12, tenantId: 7, title: 'Launch', priority: 'medium', done: false, when: null } as unknown as Card;

it('opens a picker from the anchored menu at the same point, and writes through it', async () => {
  const close = vi.fn();
  render(<TaskActions card={card} at={{ x: 40, y: 300 }} onClose={close} />);

  fireEvent.click(screen.getByText(strings.priority));

  expect(close).not.toHaveBeenCalled();
  expect(screen.getByTestId('choice-menu').getAttribute('data-at')).toBe('40,300');

  await act(async () => fireEvent.click(screen.getByText('High')));
  expect(held.edit).toHaveBeenCalledWith(db, 7, 12, { priority: 'high' });
  expect(close).toHaveBeenCalled();
});

/**
 * Owner bug (8eef9d32): the assignee menu offered every workspace member.
 * `storedPeople(db, tenantId, spaceId)` narrows it to the task's board —
 * `TaskService::assign()`'s own `canView` check — this test pins the wiring
 * from that read through to the picker's own choices and write.
 */
it('offers the assignee menu the task\'s board\'s people, and assigns through it', async () => {
  held.people = [{ id: 5, name: 'Dee', initials: 'DE' }, { id: 6, name: 'Eve', initials: 'EV' }];
  render(<TaskActions card={card} at={{ x: 40, y: 300 }} onClose={vi.fn()} />);

  fireEvent.click(screen.getByText(strings.assignee));
  expect(screen.getByText('Dee')).toBeTruthy();
  expect(screen.getByText('Eve')).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByText('Dee')));
  expect(assignTask).toHaveBeenCalledWith(db, 7, 12, 5);
});

/** D8: "Move up"/"Move down", given, disabled and withdrawn at the ends. */
it('offers Move up/down when the caller gives one, disabled at the ends, and writes through it', async () => {
  const close = vi.fn();
  const onUp = vi.fn(async () => {});
  const onDown = vi.fn(async () => {});

  render(<TaskActions card={card} at={{ x: 40, y: 300 }} onClose={close} move={{ canUp: false, canDown: true, onUp, onDown }} />);

  expect(screen.getByText(strings.moveUp).closest('button')?.getAttribute('data-disabled')).toBe('true');
  expect(screen.getByText(strings.moveDown).closest('button')?.getAttribute('data-disabled')).toBe('false');

  await act(async () => fireEvent.click(screen.getByText(strings.moveDown)));
  expect(onDown).toHaveBeenCalled();
  expect(onUp).not.toHaveBeenCalled();
  expect(held.touch).toHaveBeenCalled();
});

/** D8 (fix round, finding 13, owner correction): "Move to space" — a queued `task.move` naming `space_id`. */
it('offers the matrix layout\'s "Move to…" with the four quadrants, and hands the pick to the caller', async () => {
  const close = vi.fn();
  const onMove = vi.fn(async () => {});
  render(<TaskActions card={card} at={{ x: 40, y: 300 }} onClose={close} matrix={{ current: 'plan', onMove }} />);

  fireEvent.click(screen.getByText(mineStrings.en.matrix_move_to));
  expect([...screen.getByTestId('choice-menu').querySelectorAll('button')].map((one) => one.textContent))
    .toEqual([mineStrings.en.matrix_do, mineStrings.en.matrix_plan, mineStrings.en.matrix_delegate, mineStrings.en.matrix_drop]);

  await act(async () => fireEvent.click(screen.getByText(mineStrings.en.matrix_delegate)));
  expect(onMove).toHaveBeenCalledWith('delegate');
  expect(close).toHaveBeenCalled();
});

it('draws no matrix "Move to…" outside the matrix layout', () => {
  render(<TaskActions card={card} at={{ x: 40, y: 300 }} onClose={vi.fn()} />);

  expect(screen.queryByText(mineStrings.en.matrix_move_to)).toBeNull();
});

it('offers Move to space among every other space in the workspace, and writes space_id', async () => {
  held.spaces = [{ id: 1, name: 'Marketing' }, { id: 2, name: 'Ops' }];
  const close = vi.fn();

  render(<TaskActions card={card} at={{ x: 40, y: 300 }} onClose={close} />);

  fireEvent.click(screen.getByText(words.moveToSpace));
  expect(screen.getByText('Marketing')).toBeTruthy();
  expect(screen.getByText('Ops')).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByText('Ops')));
  expect(moveTask).toHaveBeenCalledWith(db, 7, 12, { spaceId: 2, at: 'end' });
  expect(close).toHaveBeenCalled();
});

it('draws no Move to space with only one (or no) space to move to', () => {
  held.spaces = [];
  render(<TaskActions card={card} at={{ x: 40, y: 300 }} onClose={vi.fn()} />);

  expect(screen.queryByText(words.moveToSpace)).toBeNull();
});

/**
 * Round 3, item 1: "Select" — the row menu's own entry point into the
 * caller's select mode, alongside the screen's own `⋯` → "Select". Given
 * only when the caller hands one (the screen decides whether it is
 * currently reachable, same shape as `move` above).
 */
it('offers Select when the caller gives one, closes the menu and hands back the card', async () => {
  const close = vi.fn();
  const onSelect = vi.fn();

  render(<TaskActions card={card} at={{ x: 40, y: 300 }} onClose={close} onSelect={onSelect} />);

  fireEvent.click(screen.getByText(mineLabels('en').bulkSelectShort));

  expect(onSelect).toHaveBeenCalled();
  expect(close).toHaveBeenCalled();
});

it('draws no Select row when the caller gives none', () => {
  render(<TaskActions card={card} at={{ x: 40, y: 300 }} onClose={vi.fn()} />);

  expect(screen.queryByText(mineLabels('en').bulkSelectShort)).toBeNull();
});

it('draws no Move up/down when the caller gives none', () => {
  render(<TaskActions card={card} at={{ x: 40, y: 300 }} onClose={vi.fn()} />);

  expect(screen.queryByText(strings.moveUp)).toBeNull();
  expect(screen.queryByText(strings.moveDown)).toBeNull();
});

it('still opens the picker from the bottom sheet when there is no point to anchor at', async () => {
  const close = vi.fn();
  await renderReady(<TaskActions card={card} onClose={close} />);

  expect(top()?.getAttribute('data-route')).toBe('actionSheet');
  await act(async () => fireEvent.click(screen.getByText(strings.priority)));

  expect(close).not.toHaveBeenCalled();
  expect(top()?.getAttribute('data-route')).toBe('choiceSheet');

  await act(async () => fireEvent.click(screen.getByText('High')));
  expect(held.edit).toHaveBeenCalledWith(db, 7, 12, { priority: 'high' });
  expect(close).toHaveBeenCalled();
  expect(top()?.getAttribute('data-route')).toBe('home');
});

// ⚠️ THE DRAWER: outside the container, where a root-stack sheet cannot reach over its `Modal`.
it('keeps the Modal sheets outside a navigator, and writes through them', async () => {
  const close = vi.fn();
  mount(<TaskActions card={card} onClose={close} />);

  await act(async () => fireEvent.click(screen.getByText(strings.priority)));
  expect(close).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByText('High')));
  expect(held.edit).toHaveBeenCalledWith(db, 7, 12, { priority: 'high' });
  expect(close).toHaveBeenCalled();

  cleanup();
  mount(<TaskActions card={card} onClose={vi.fn()} />);
  await act(async () => fireEvent.click(screen.getByText(strings.when)));
  expect(screen.queryByText(strings.priority)).toBeNull();
  expect(screen.getByText(strings.whenTabDate)).toBeTruthy();
});

it('opens When as its route, anchored or not, and closes once when it is swiped away', async () => {
  const close = vi.fn();
  await renderReady(<TaskActions card={card} onClose={close} />);
  await act(async () => fireEvent.click(screen.getByText(strings.when)));
  expect(top()?.getAttribute('data-route')).toBe('whenSheet');

  cleanup();
  close.mockClear();
  await renderReady(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={close} />);
  await act(async () => fireEvent.click(screen.getByText(strings.when)));
  expect(top()?.getAttribute('data-route')).toBe('whenSheet');
  expect(close).not.toHaveBeenCalled();
  await act(async () => { nav.goBack(); });
  expect(close).toHaveBeenCalledOnce();
});

it('closes once when the unanchored menu, or its picker, is swiped away', async () => {
  const close = vi.fn();
  await renderReady(<TaskActions card={card} onClose={close} />);
  await act(async () => { nav.goBack(); });
  expect(close).toHaveBeenCalledOnce();

  cleanup();
  close.mockClear();
  await renderReady(<TaskActions card={card} onClose={close} />);
  await act(async () => fireEvent.click(screen.getByText(strings.priority)));
  await act(async () => { nav.goBack(); });
  expect(close).toHaveBeenCalledOnce();
  expect(held.edit).not.toHaveBeenCalled();
});

it('closes when the menu is dismissed, and an anchored Delete asks before it deletes', async () => {
  const close = vi.fn();
  const view = render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={close} />);

  fireEvent.click(screen.getByText(strings.deleteTask));
  expect(held.remove).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByText(strings.deleteTask).getAttribute('data-danger')).toBe('true');

  await act(async () => fireEvent.click(screen.getByText(strings.deleteTask)));
  expect(held.remove).toHaveBeenCalledWith(db, 7, 12, undefined, undefined);

  view.unmount();
  close.mockClear();
  render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={close} />);
  await act(async () => fireEvent.click(screen.getByText(strings.markDone)));
  expect(close).toHaveBeenCalledOnce();
});

it('says a completion to the done banner, and a reopen not at all', async () => {
  render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);
  await act(async () => fireEvent.click(screen.getByText(strings.markDone)));
  expect(held.done).toHaveBeenCalledWith(card);

  cleanup();
  held.done.mockClear();
  render(<TaskActions card={{ ...card, done: true }} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);
  await act(async () => fireEvent.click(screen.getByText(strings.reopen)));
  expect(held.done).not.toHaveBeenCalled();
});

// ⚠️ THE DRAWER'S OWN ⋯ DROPS WHAT ITS HEADER DRAWS; a row's long press keeps it all.
it('leads with the drawer’s Add rows and drops done, when and priority — only in the drawer', () => {
  const add = vi.fn();
  render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={vi.fn()} drawerAdds={[{ key: 'add-subtask', label: 'Add a sub-task…', run: add }]} />);

  const rows = screen.getAllByRole('button').map((one) => one.textContent);
  expect(rows).toEqual(['Add a sub-task…', pinWords('en').pin, pinWords('en').priority, pinWords('en').snooze, focusLabels('en').openInFocus, strings.deleteTask]);
  // ⚠️ ITS ROWS OPEN A MENU OR MOVE FOCUS, so the menu waits for iOS's fade.
  expect(screen.getByTestId('menu').getAttribute('data-after-dismiss')).toBe('true');
  fireEvent.click(screen.getByText('Add a sub-task…'));
  expect(add).toHaveBeenCalledOnce();

  // In a screen, When is a `formSheet` iOS would drop mid-fade: it waits too.
  cleanup();
  render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);
  expect(screen.getByTestId('menu').getAttribute('data-after-dismiss')).toBe('true');

  // Outside a navigator (a sub-task's long press in the drawer's `Modal`), it does not.
  cleanup();
  mount(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);
  expect(screen.getByTestId('menu').getAttribute('data-after-dismiss')).toBe('false');
  expect(screen.getAllByRole('button').map((one) => one.textContent)).toEqual([
    strings.markDone, strings.when, strings.priority, pinWords('en').pin, pinWords('en').priority, pinWords('en').snooze, focusLabels('en').openInFocus, strings.deleteTask,
  ]);
});

it('opens straight on the section picker when asked to', async () => {
  render(<TaskActions card={card} at={{ x: 5, y: 60 }} opening="move" onClose={vi.fn()} />);

  expect(screen.queryByTestId('menu')).toBeNull();
  expect(screen.getByTestId('choice-menu').getAttribute('data-at')).toBe('5,60');
  // O21: `sectionQuestion`, the swipe's own Move — the sectionless column included, at the end.
  await act(async () => fireEvent.click(screen.getByText(mineLabels('en').unsectioned)));
  expect(moveTask).toHaveBeenCalledWith(db, 7, 12, { sectionId: null, at: 'end' });
});

// ------------------------------------------------------------ the drawer's ⋯ (M2)

const drawer = (over: Partial<Drawer> = {}): Drawer => ({
  card, subtasks: [], canEdit: true, links: [{ spaceId: 1, name: 'Home', isHome: true, isListed: true }], ...over,
} as unknown as Drawer);
const adds = [{ key: 'add-subtask', label: 'Add a sub-task…', run: vi.fn() }];
const rows = () => screen.getAllByRole('button').map((one) => one.getAttribute('data-key') ?? one.textContent);
const labels = () => screen.getAllByRole('button').map((one) => one.textContent);
const openMenu = (over: Partial<Drawer> = {}, onMade = vi.fn(), extra: { card?: Card; beforeOnline?: () => Promise<boolean> } = {}) =>
  render(<TaskActions card={extra.card ?? card} at={{ x: 0, y: 0 }} onClose={vi.fn()} drawerAdds={adds} drawer={drawer(over)} onMade={onMade} beforeOnline={extra.beforeOnline} />);
const convertTo = () => fireEvent.click(screen.getByText(words.convertTo));

it('gates every edit row on canEdit, keeps today’s rows for an old server, and always shares', async () => {
  openMenu({ canEdit: null });
  expect(rows()).toEqual(['add-subtask', 'pin', 'day-priority', 'snooze', 'open-focus', 'share', 'delete']);

  // Pin and Snooze are the reader's own, so a task they cannot edit still offers them.
  cleanup();
  openMenu({ canEdit: false });
  expect(rows()).toEqual(['add-subtask', 'pin', 'day-priority', 'snooze', 'open-focus', 'share']);

  cleanup();
  openMenu({ canEdit: true });
  expect(rows()).toEqual(['add-subtask', 'duplicate', 'follow-up', 'convert', 'spaces', 'merge', 'history', 'pin', 'day-priority', 'snooze', 'open-focus', 'share', 'delete']);

  await act(async () => fireEvent.click(screen.getByText(words.shareTaskLink)));
  expect(held.share).toHaveBeenCalledWith({ message: 'https://piju.test/items/12/open' });
});

it('offers no share for a task the server has not seen yet', () => {
  openMenu({}, vi.fn(), { card: { ...card, id: -4 } });
  expect(rows()).not.toContain('share');
});

it('dims the online rows with no connection, says why, and a press there sends nothing', async () => {
  held.offline = true;
  openMenu();

  const duplicate = screen.getByText(words.duplicateTask);
  expect(duplicate.getAttribute('data-detail')).toBe(words.needsConnection);
  expect(duplicate.getAttribute('data-disabled')).toBe('true');
  await act(async () => fireEvent.click(duplicate));
  expect(held.act).not.toHaveBeenCalled();

  convertTo();
  expect(screen.getByText(words.convertNote).getAttribute('data-disabled')).toBe('true');
  expect(screen.getByText(words.convertNote).getAttribute('data-detail')).toBe(words.needsConnection);
  expect(screen.getByText(words.typeMilestone).getAttribute('data-disabled')).toBe('false');
});

it('dims the online rows while anything under the task is still queued, before anybody presses', async () => {
  held.queued = 1;
  openMenu();

  const duplicate = screen.getByText(words.duplicateTask);
  expect(duplicate.getAttribute('data-detail')).toBe(words.waitForSync);
  expect(duplicate.getAttribute('data-disabled')).toBe('true');
  await act(async () => fireEvent.click(duplicate));
  expect(held.act).not.toHaveBeenCalled();
});

it('saves what is being typed first, and sends nothing when that save fails', async () => {
  const settle = vi.fn(async () => false);
  openMenu({}, vi.fn(), { beforeOnline: settle });
  await act(async () => fireEvent.click(screen.getByText(words.duplicateTask)));
  expect(settle).toHaveBeenCalledOnce();
  expect(held.act).not.toHaveBeenCalled();
});

it('sends one request per press however often it is tapped, then opens the copy once a later pull has it', async () => {
  let answer: (value: unknown) => void = () => {};
  held.act.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  const onMade = vi.fn();

  openMenu({}, onMade);
  await act(async () => fireEvent.click(screen.getByText(words.duplicateTask)));
  cleanup();
  openMenu({}, onMade);
  expect(screen.getByText(words.duplicateTask).getAttribute('data-disabled')).toBe('true');
  await act(async () => fireEvent.click(screen.getByText(words.duplicateTask)));
  expect(held.act).toHaveBeenCalledOnce();
  expect(held.act.mock.calls[0].slice(2)).toEqual([7, 12, 'duplicate', {}, 'key-1']);

  await act(async () => answer({ success: true, task_id: 99 }));
  expect(held.syncNow).toHaveBeenCalledOnce();
  expect(onMade).toHaveBeenCalledWith({ kind: 'task', id: 99 });

  // The answer is in: the next press is a new request, with a new key — and a
  // copy two pulls never bring is given up on quietly.
  held.act.mockResolvedValueOnce({ success: true, task_id: 100 });
  held.landed = false;
  cleanup();
  openMenu({}, onMade);
  await act(async () => fireEvent.click(screen.getByText(words.duplicateTask)));
  expect(held.act.mock.calls[1][6]).toBe('key-2');
  expect(held.syncNow).toHaveBeenCalledTimes(3);
  expect(onMade).toHaveBeenCalledTimes(1);
});

it('says the server’s own sentence when it refuses, and save_failed when it had none', async () => {
  held.act.mockRejectedValueOnce(new OnlineError('The server answered 422.', 422, { success: false, error: 'Not on that one.' }));
  openMenu();
  await act(async () => fireEvent.click(screen.getByText(words.createFollowUp)));
  expect(held.alert).toHaveBeenCalledWith('Not on that one.');

  held.act.mockRejectedValueOnce(new Error('offline'));
  cleanup();
  openMenu();
  await act(async () => fireEvent.click(screen.getByText(words.createFollowUp)));
  expect(held.alert).toHaveBeenLastCalledWith(words.saveFailed);
});

it('makes home only a listed space, and takes off an inherited one or any while another listed one remains', async () => {
  const links = [
    { spaceId: 1, name: 'Home', isHome: true, isListed: true },
    { spaceId: 2, name: 'Launch', isHome: false, isListed: true },
    { spaceId: 3, name: 'Inherited', isHome: false, isListed: false },
  ];
  openMenu({ links });
  fireEvent.click(screen.getByText(words.addToBoard));
  expect(screen.getByText('Home').getAttribute('data-on')).toBe('true');
  fireEvent.click(screen.getByText('Launch'));
  expect(labels()).toEqual([words.boardMakeHome, words.boardRemove]);
  await act(async () => fireEvent.click(screen.getByText(words.boardRemove)));
  expect(held.unlink).toHaveBeenCalledWith(db, 7, 12, 2);

  cleanup();
  openMenu({ links });
  fireEvent.click(screen.getByText(words.addToBoard));
  fireEvent.click(screen.getByText('Inherited'));
  expect(labels()).toEqual([words.boardRemove]);

  cleanup();
  openMenu({ links: [links[0], links[1]] });
  fireEvent.click(screen.getByText(words.addToBoard));
  fireEvent.click(screen.getByText('Launch'));
  await act(async () => fireEvent.click(screen.getByText(words.boardMakeHome)));
  expect(held.home).toHaveBeenCalledWith(db, 7, 12, 2);
});

it('adds to a space of this workspace, asking about sub-tasks only where there are some', async () => {
  held.targets = [{ spaceId: 5, name: 'Roadmap', isPersonal: false }, { spaceId: 6, name: 'Mine', isPersonal: true }];
  openMenu({ subtasks: [{ id: 30 }] as unknown as Drawer['subtasks'] });
  fireEvent.click(screen.getByText(words.addToBoard));
  expect(screen.getByText(words.personalSpace)).toBeTruthy();
  fireEvent.click(screen.getByText(words.includeSubtasks));
  expect(screen.getByText(words.includeSubtasks).getAttribute('data-on')).toBe('false');
  await act(async () => fireEvent.click(screen.getByText('Roadmap')));
  expect(held.link).toHaveBeenCalledWith(db, 7, 12, 5, { includeSubtasks: false });

  cleanup();
  openMenu();
  fireEvent.click(screen.getByText(words.addToBoard));
  expect(screen.queryByText(words.includeSubtasks)).toBeNull();
  await act(async () => fireEvent.click(screen.getByText('Roadmap')));
  expect(held.link).toHaveBeenLastCalledWith(db, 7, 12, 5, {});
});

it('moves to another workspace only after a disclaimer naming where, and forgets the task that left', async () => {
  held.manyWorkspaces = true;
  held.spaceOptions.mockResolvedValueOnce({ transfer_spaces: [{ id: 40, name: 'Acme board', workspace: 'Acme', workspace_id: 9 }] });
  held.act.mockResolvedValueOnce({ success: true });
  openMenu();
  await act(async () => fireEvent.click(screen.getByText(words.addToBoard)));
  fireEvent.click(await screen.findByText('Acme board'));

  const [title, body, buttons] = held.alert.mock.calls[0];
  expect(title).toBe(words.transferToWorkspace);
  expect(body).toBe(`Acme board · Acme\n\n${words.transferDisclaimer}`);
  await act(async () => buttons[1].onPress());
  expect(held.act.mock.calls[0].slice(2, 6)).toEqual([7, 12, 'transfer', { space_id: 40 }]);
  expect(held.departed).toHaveBeenCalledWith(db, 7, 12);
});

it('asks before converting to a milestone, and queues the others straight away', async () => {
  openMenu();
  convertTo();
  expect(screen.getByText(words.typeTask).getAttribute('data-on')).toBe('true');
  await act(async () => fireEvent.click(screen.getByText(words.typeMilestone)));
  expect(held.convert).not.toHaveBeenCalled();
  const [title, , buttons] = held.alert.mock.calls[0];
  expect(title).toBe(words.confirmMilestone);
  await act(async () => buttons[1].onPress());
  expect(held.convert).toHaveBeenCalledWith(db, 7, 12, 'milestone');

  cleanup();
  openMenu();
  convertTo();
  await act(async () => fireEvent.click(screen.getByText(words.typeApproval)));
  expect(held.convert).toHaveBeenLastCalledWith(db, 7, 12, 'approval');
});

it('turns a task into a note or a space after the web’s question, and opens what it made', async () => {
  const onMade = vi.fn();
  held.act.mockResolvedValueOnce({ success: true, note_id: 70, url: '/n' });
  held.note = { space_id: 1 };
  openMenu({}, onMade);
  convertTo();
  await act(async () => fireEvent.click(screen.getByText(words.convertNote)));
  const [title, body, buttons] = held.alert.mock.calls[0];
  expect(title).toBe(words.confirmNote);
  expect(body).toContain(words.confirmNoteLoses);
  await act(async () => buttons[1].onPress());
  expect(held.act.mock.calls[0][4]).toBe('to-note');
  expect(onMade).toHaveBeenLastCalledWith({ kind: 'note', note: expect.objectContaining({ id: 70 }) });

  held.act.mockResolvedValueOnce({ success: true, space_id: 8, url: '/s' });
  cleanup();
  openMenu({}, onMade);
  convertTo();
  await act(async () => fireEvent.click(screen.getByText(words.convertSpace)));
  expect(held.alert.mock.calls[1][0]).toBe(words.confirmSpace);
  await act(async () => held.alert.mock.calls[1][2][1].onPress());
  expect(onMade).toHaveBeenLastCalledWith({ kind: 'space', id: 8 });
});

it('hangs a task under a parent the server offers, at the end, and says when there is none', async () => {
  held.act.mockResolvedValueOnce({ success: true, parent_task_id: 3, section_id: null });
  held.parents.mockResolvedValueOnce({ options: [{ id: 3, title: 'Parent' }] });
  openMenu();
  convertTo();
  await act(async () => fireEvent.click(screen.getByText(words.convertSubtask)));
  await act(async () => fireEvent.click(screen.getByText('Parent')));
  expect(held.act.mock.calls[0].slice(4, 6)).toEqual(['parent', { parent_task_id: 3, at: 'end' }]);

  held.parents.mockResolvedValueOnce({ options: [] });
  cleanup();
  openMenu();
  convertTo();
  await act(async () => fireEvent.click(screen.getByText(words.convertSubtask)));
  expect(held.alert).toHaveBeenLastCalledWith(words.noParentOptions);
});

it('asks what happens to the sub-tasks when deletePreview says there are some', async () => {
  held.preview = { subtasks: 3, kept: [22], asked: [20, 21], subtree: [20, 21] };
  openMenu();
  await act(async () => fireEvent.click(screen.getByText(strings.deleteTask)));
  const [title, body, buttons] = held.alert.mock.calls[0];
  expect(title).toBe(words.deleteTitle);
  expect(body).toContain(words.deleteBinNote);
  expect(body).toContain(plural(words.deleteQuestion, 2));
  expect(body).toContain(plural(words.deleteKeptNote, 1));
  expect(buttons.map((one: { text: string }) => one.text)).toEqual([plural(words.deleteTake, 2), plural(words.deleteKeep, 2), words.confirmCancel]);
  await act(async () => buttons[1].onPress());
  expect(held.remove).toHaveBeenCalledWith(db, 7, 12, undefined, 'promote');
  await act(async () => buttons[0].onPress());
  expect(held.remove).toHaveBeenLastCalledWith(db, 7, 12, undefined, 'delete');
});

it('says who stays, and asks nothing else, when every sub-task is on a space of its own', async () => {
  held.preview = { subtasks: 1, kept: [22], asked: [], subtree: [] };
  openMenu();
  await act(async () => fireEvent.click(screen.getByText(strings.deleteTask)));
  const [title, body, buttons] = held.alert.mock.calls[0];
  expect(title).toBe(words.deleteTitle);
  expect(body).toBe(`${words.deleteBinNote}\n\n${plural(words.deleteKeptNote, 1)}`);
  expect(buttons.map((one: { text: string }) => one.text)).toEqual([words.confirmCancel, words.deleteGo]);
  await act(async () => buttons[1].onPress());
  expect(held.remove).toHaveBeenCalledWith(db, 7, 12, undefined, undefined);
});

it('counts a queued write anywhere under the task as pending, and nothing beside it', async () => {
  const real = await freshDb();
  const task = (id: number, parent: number | null, tenant = 7) => real.run(
    "insert into tasks (tenant_id, id, space_id, parent_task_id, title, type, priority) values (?, ?, 1, ?, 't', 'task', 'medium')",
    [tenant, id, parent]
  );
  const queue = (target: number, tenant = 7) => real.run(
    "insert into queue (tenant_id, type, args, target_task_id, at) values (?, 'task.edit', '{}', ?, 0)", [tenant, target]
  );
  await task(12, null); await task(13, 12); await task(14, 13); await task(15, null); await task(13, null, 8);

  expect(await pendingUnder(real, 7, 12)).toBe(false);
  await queue(15);
  await queue(13, 8);
  expect(await pendingUnder(real, 7, 12)).toBe(false);
  await queue(14);
  expect(await pendingUnder(real, 7, 12)).toBe(true);
});

// ── Merge duplicate: the shared `MergeDialog` hosted in its own routed sheet ──

const wait = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });

it('opens Merge as its own sheet, searches live as it is typed, previews the bin note and counts, and confirms with the done notice', async () => {
  held.mergeOptions.mockResolvedValue({ options: [{ id: 30, title: 'Duplicate task', done: false, space: 'Marketing' }] });
  held.mergePreview.mockResolvedValue({
    moved: { comments: 2, attachments: 0, subtasks: 0, labels: 0, fields: 0, followers: 0, spaces: 0, dependencies: 0 },
    survivor: 'Launch', absorbed: 'Duplicate task',
  });
  held.act.mockResolvedValue({ success: true });
  const onMade = vi.fn();

  await renderReady(<TaskActions card={card} onClose={vi.fn()} drawer={drawer()} onMade={onMade} />);
  await act(async () => fireEvent.click(screen.getByText(words.merge)));
  expect(top()?.getAttribute('data-route')).toBe('mergeSheet');

  fireEvent.change(screen.getByTestId('merge-sheet-search'), { target: { value: 'dup' } });
  await wait();
  expect(held.mergeOptions.mock.calls[0].slice(1)).toEqual([7, 12, 'dup']);

  await act(async () => fireEvent.click(screen.getByText('Duplicate task')));
  expect(held.mergePreview.mock.calls[0].slice(1)).toEqual([7, 12, 30]);
  expect(screen.getByTestId('merge-sheet-sentence').textContent).toBe(
    words.mergeSentence.replaceAll(':absorbed', 'Duplicate task').replaceAll(':survivor', 'Launch')
  );
  expect(screen.getByTestId('merge-sheet-bin-note').textContent).toBe(words.mergeBinNote);
  expect(screen.getByTestId('merge-sheet-moves').textContent).toContain('2 comments');

  await act(async () => fireEvent.click(screen.getByTestId('merge-sheet-go')));
  expect(held.act.mock.calls[0].slice(2, 4)).toEqual([7, 12]);
  expect(held.act.mock.calls[0][4]).toBe('merge');
  expect(held.act.mock.calls[0][5]).toEqual({ from_task_id: 30 });
  expect(held.act.mock.calls[0][6]).toMatch(/^key-\d+$/);
  expect(held.departed).toHaveBeenCalledWith(db, 7, 30);
  expect(held.touch).toHaveBeenCalled();
  expect(held.notice).toHaveBeenCalledWith(words.mergeDone.replaceAll(':count', '2'));
  // The drawer's OWN task survives (never swapped) — nothing new to open.
  expect(onMade).not.toHaveBeenCalled();
  expect(top()?.getAttribute('data-route')).toBe('home');
});

it('says there is no match when a search answers empty', async () => {
  held.mergeOptions.mockResolvedValue({ options: [] });
  await renderReady(<TaskActions card={card} onClose={vi.fn()} drawer={drawer()} />);
  await act(async () => fireEvent.click(screen.getByText(words.merge)));

  fireEvent.change(screen.getByTestId('merge-sheet-search'), { target: { value: 'zzz' } });
  await wait();
  expect(screen.getByTestId('merge-sheet-state').textContent).toBe(words.mergeNoMatch);
});

it('swap merges the other way — the drawer’s own task is absorbed, and the survivor opens in its place', async () => {
  held.mergeOptions.mockResolvedValue({ options: [{ id: 30, title: 'Other task', done: false, space: 'Marketing' }] });
  held.mergePreview
    .mockResolvedValueOnce({ moved: { comments: 1 }, survivor: 'Launch', absorbed: 'Other task' })
    .mockResolvedValueOnce({ moved: { comments: 3 }, survivor: 'Other task', absorbed: 'Launch' });
  held.act.mockResolvedValue({ success: true });
  const onMade = vi.fn();

  await renderReady(<TaskActions card={card} onClose={vi.fn()} drawer={drawer()} onMade={onMade} />);
  // Stands in for the real DrawerSheet's own 'task' route (D21) — the drawer
  // this merge runs from, card 12, already on the stack when merge opens.
  await act(async () => { nav.dispatch(StackActions.push('task', { tenantId: 7, id: 12 })); });

  await act(async () => fireEvent.click(screen.getByText(words.merge)));
  fireEvent.change(screen.getByTestId('merge-sheet-search'), { target: { value: 'other' } });
  await wait();
  await act(async () => fireEvent.click(screen.getByText('Other task')));

  expect(screen.getByTestId('merge-sheet-swap').textContent).toBe(words.mergeSwap.replaceAll(':title', 'Other task'));
  await act(async () => fireEvent.click(screen.getByTestId('merge-sheet-swap')));
  expect(held.mergePreview.mock.calls[1].slice(1)).toEqual([7, 30, 12]);
  expect(screen.getByTestId('merge-sheet-swap').textContent).toBe(words.mergeSwap.replaceAll(':title', 'Launch'));

  await act(async () => fireEvent.click(screen.getByTestId('merge-sheet-go')));
  // `onMerged` waits one tick past `settle` (host.ts's own docblock) so the
  // reset it runs is never refused by this sheet's own still-busy guard.
  await wait();
  expect(held.act.mock.calls[0].slice(2, 4)).toEqual([7, 30]);
  expect(held.act.mock.calls[0][4]).toBe('merge');
  expect(held.act.mock.calls[0][5]).toEqual({ from_task_id: 12 });
  expect(held.act.mock.calls[0][6]).toMatch(/^key-\d+$/);
  expect(held.departed).toHaveBeenCalledWith(db, 7, 12);
  // Fix round, finding 1: never through `onMade` (that ran too early, while
  // mergeSheet was still on top, and `made()` dropped it) — the dead
  // drawer's own route is replaced directly, once mergeSheet is gone.
  expect(onMade).not.toHaveBeenCalled();
  const state = nav.getRootState();

  expect(state?.routes.filter((one) => one.name === 'task')).toHaveLength(1);
  expect(top()?.getAttribute('data-route')).toBe('task');
  expect(screen.getByTestId('task-route').getAttribute('data-id')).toBe('30');
});

it('a non-swapped merge drops the absorbed task’s own drawer if one sits lower in the stack', async () => {
  held.mergeOptions.mockResolvedValue({ options: [{ id: 30, title: 'Duplicate task', done: false, space: 'Marketing' }] });
  held.mergePreview.mockResolvedValue({
    moved: { comments: 2, attachments: 0, subtasks: 0, labels: 0, fields: 0, followers: 0, spaces: 0, dependencies: 0 },
    survivor: 'Launch', absorbed: 'Duplicate task',
  });
  held.act.mockResolvedValue({ success: true });

  await renderReady(<TaskActions card={card} onClose={vi.fn()} drawer={drawer()} />);
  // Task 30 (about to be absorbed) is open lower in the stack; this drawer,
  // card 12 (the survivor, never swapped), sits on top of it.
  await act(async () => {
    nav.dispatch(StackActions.push('task', { tenantId: 7, id: 30 }));
    nav.dispatch(StackActions.push('task', { tenantId: 7, id: 12 }));
  });

  await act(async () => fireEvent.click(screen.getByText(words.merge)));
  fireEvent.change(screen.getByTestId('merge-sheet-search'), { target: { value: 'dup' } });
  await wait();
  await act(async () => fireEvent.click(screen.getByText('Duplicate task')));
  await act(async () => fireEvent.click(screen.getByTestId('merge-sheet-go')));
  await wait();

  expect(held.departed).toHaveBeenCalledWith(db, 7, 30);
  const state = nav.getRootState();
  const tasks = state?.routes.filter((one) => one.name === 'task');

  // Only the survivor's own drawer (card 12) is left — task 30's is dropped.
  expect(tasks).toHaveLength(1);
  expect((tasks?.[0].params as { id: number }).id).toBe(12);
  expect(top()?.getAttribute('data-route')).toBe('task');
  expect(screen.getByTestId('task-route').getAttribute('data-id')).toBe('12');
});

/**
 * Fix round, finding 7: "Move to space" must never offer an archived board,
 * or one the reader can only view or comment on — `linkTargets`'s own filter
 * (`drawer.ts:799-803`), ported.
 */
it('offers only owner/editor, non-archived boards as Move-to-space destinations', async () => {
  const real = await freshDb();
  const space = (id: number, name: string, archived = false) => real.run(
    'insert into spaces (tenant_id, id, name, visibility, archived_at) values (7, ?, ?, ?, ?)',
    [id, name, 'workspace', archived ? '2026-01-01T00:00:00Z' : null]
  );
  const role = (id: number, r: string) => real.run(
    'insert into space_roles (tenant_id, space_id, role) values (7, ?, ?)', [id, r]
  );

  await space(1, 'Owned'); await role(1, 'owner');
  await space(2, 'Edited'); await role(2, 'editor');
  await space(3, 'Viewed only'); await role(3, 'viewer');
  await space(4, 'Commented only'); await role(4, 'commenter');
  await space(5, 'Archived', true); await role(5, 'owner');

  expect(await writableSpaces(real, 7)).toEqual([
    { id: 2, name: 'Edited' },
    { id: 1, name: 'Owned' },
  ]);
});

// ⚠️ A CHAIN OF ROUTES: each sheet pops ITS OWN route and the next one is pushed, so none is left behind or closes another.
it('walks the link and parent chains through the routes, unanchored', async () => {
  const links = [
    { spaceId: 1, name: 'Home', isHome: true, isListed: true },
    { spaceId: 2, name: 'Launch', isHome: false, isListed: true },
  ];
  const close = vi.fn();
  await renderReady(<TaskActions card={card} onClose={close} drawer={drawer({ links })} />);
  expect(top()?.getAttribute('data-route')).toBe('actionSheet');

  await act(async () => fireEvent.click(screen.getByText(words.addToBoard)));
  expect(top()?.getAttribute('data-route')).toBe('home');
  await act(async () => fireEvent.click(screen.getByText('Launch')));
  expect(top()?.getAttribute('data-route')).toBe('choiceSheet');
  await act(async () => fireEvent.click(screen.getByText(words.boardRemove)));
  expect(held.unlink).toHaveBeenCalledWith(db, 7, 12, 2);
  expect(close).toHaveBeenCalledOnce();
  expect(nav.getRootState()?.routes.map((one) => one.name)).toEqual(['home']);

  cleanup();
  close.mockClear();
  held.act.mockResolvedValueOnce({ success: true, parent_task_id: 3, section_id: null });
  held.parents.mockResolvedValueOnce({ options: [{ id: 3, title: 'Parent' }] });
  await renderReady(<TaskActions card={card} onClose={close} drawer={drawer()} />);
  await act(async () => fireEvent.click(screen.getByText(words.convertTo)));
  await act(async () => fireEvent.click(screen.getByText(words.convertSubtask)));
  expect(top()?.getAttribute('data-route')).toBe('choiceSheet');
  await act(async () => fireEvent.click(screen.getByText('Parent')));
  expect(held.act.mock.calls[0].slice(4, 6)).toEqual(['parent', { parent_task_id: 3, at: 'end' }]);
  expect(close).toHaveBeenCalledOnce();
  expect(nav.getRootState()?.routes.map((one) => one.name)).toEqual(['home']);
});

// ── `externalMenu`: a row's own native hold menu, whose hook lives as long as the row ──

/** The native menu stood in as buttons, over the hook's own `render()` for the pickers. */
function Held({ onClose }: { onClose: () => void }): React.ReactElement {
  const menu = useTaskActionGroups({ card, externalMenu: true, onClose });

  return (
    <>
      {menu.groups.flatMap((group) => group.items).map((one) => <button key={one.key} onClick={one.onPress}>{one.label}</button>)}
      {menu.render()}
    </>
  );
}

it('externalMenu: a picker swiped away opens again on the next press, and says it closed', async () => {
  const close = vi.fn();
  await renderReady(<Held onClose={close} />);

  await act(async () => fireEvent.click(screen.getByText(strings.priority)));
  expect(top()?.getAttribute('data-route')).toBe('choiceSheet');
  await act(async () => { nav.goBack(); });
  expect(top()?.getAttribute('data-route')).toBe('home');
  expect(close).toHaveBeenCalledOnce();

  // ⚠️ THE SAME ROW, THE SAME PICKER: a hook left on 'priority' would open nothing now.
  await act(async () => fireEvent.click(screen.getByText(strings.priority)));
  expect(top()?.getAttribute('data-route')).toBe('choiceSheet');
});

it('externalMenu: Delete reads the preview at the press, not on every revision', async () => {
  vi.mocked(deletePreview).mockResolvedValue({ subtasks: 2, kept: [], asked: [20, 21], subtree: [20, 21] } as never);
  await renderReady(<Held onClose={() => {}} />);

  expect(deletePreview).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByText(strings.deleteTask)));
  expect(deletePreview).toHaveBeenCalledWith(db, 7, 12);
  expect(held.alert.mock.calls[0][1]).toContain(plural(words.deleteQuestion, 2));
});

// ------------------------------------------------------------ Pin, Snooze, Someday (D1–D7)

const pins = pinWords('en');

it('pins and unpins through task.flags, and says so on the row', async () => {
  const close = vi.fn();
  render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={close} />);

  await act(async () => fireEvent.click(screen.getByText(pins.pin)));
  expect(held.setFlags).toHaveBeenCalledWith(db, 7, 12, { pinned: true });
  expect(held.touch).toHaveBeenCalled();

  cleanup();
  held.flags = { pinned: true, held: false };
  render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={close} />);
  await act(async () => fireEvent.click(screen.getByText(pins.unpin)));
  expect(held.setFlags).toHaveBeenLastCalledWith(db, 7, 12, { pinned: false });
});

it('offers today’s top priority on an open synced task, and writes the WHOLE title linked to it for the app’s today', async () => {
  const long = { ...card, title: 'x'.repeat(300) } as Card;
  const close = vi.fn();
  render(<TaskActions card={long} at={{ x: 0, y: 0 }} onClose={close} />);

  await act(async () => fireEvent.click(screen.getByText(pins.priority)));
  // Never cut here: core cuts by characters, emoji-safe.
  expect(held.dayPriority).toHaveBeenCalledExactlyOnceWith(db, '2026-09-22', 'x'.repeat(300), { tenantId: 7, id: 12 });
  expect(held.touch).toHaveBeenCalled();
  // Nothing on the list changes, so the save says so.
  expect(held.notice).toHaveBeenCalledExactlyOnceWith(mobileLabels('en').saved);
  expect(close).toHaveBeenCalled();
});

it('swallows a refused day-priority write instead of leaving a rejection unhandled', async () => {
  held.dayPriority.mockRejectedValueOnce(new Error('No workspace is stored yet'));
  render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(screen.getByText(pins.priority)));
  expect(held.dayPriority).toHaveBeenCalledOnce();
  expect(held.touch).not.toHaveBeenCalled();
  expect(held.notice).toHaveBeenCalledExactlyOnceWith(words.saveFailed);
});

it('offers no day priority on a done task or one the server has not seen yet (negative id)', () => {
  render(<TaskActions card={{ ...card, done: true }} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);
  expect(screen.queryByText(pins.priority)).toBeNull();

  cleanup();
  render(<TaskActions card={{ ...card, id: -3 } as Card} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);
  expect(screen.getByText(pins.pin)).toBeTruthy();
  expect(screen.queryByText(pins.priority)).toBeNull();
});

it('tells the reader a thirteenth pin is refused, and closes without touching', async () => {
  held.setFlags.mockRejectedValueOnce(new held.PinLimit('At most 12 tasks can be pinned.'));
  const close = vi.fn();
  render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={close} />);

  await act(async () => fireEvent.click(screen.getByText(pins.pin)));
  expect(held.alert).toHaveBeenCalledWith(expect.stringContaining('12'));
  expect(close).toHaveBeenCalled();
  expect(held.touch).not.toHaveBeenCalled();
});

it('snoozes to tomorrow, this weekend or next week, or parks the task as Someday', async () => {
  const snooze = async (choice: string) => {
    cleanup();
    held.setFlags.mockClear();
    render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);
    fireEvent.click(screen.getByText(pins.snooze));
    await act(async () => fireEvent.click(screen.getByText(choice)));
  };

  // Today is Tuesday 2026-09-22.
  await snooze(pins.tomorrow);
  expect(held.setFlags).toHaveBeenCalledWith(db, 7, 12, { snoozed_until: '2026-09-23' });
  await snooze(pins.weekend);
  expect(held.setFlags).toHaveBeenCalledWith(db, 7, 12, { snoozed_until: '2026-09-26' });
  await snooze(pins.nextWeek);
  // Next week is the reader's next week start (a Monday here), as on web and desktop — not a week from today.
  expect(held.setFlags).toHaveBeenCalledWith(db, 7, 12, { snoozed_until: '2026-09-28' });
  await snooze(pins.someday);
  expect(held.setFlags).toHaveBeenCalledWith(db, 7, 12, { parked: true });
});

it('"Pick a date…" opens the calendar alone and snoozes to the day picked', async () => {
  mount(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText(pins.snooze));
  await act(async () => fireEvent.click(screen.getByText(pins.pick)));

  // dateOnly: no Duration segment, no time.
  expect(screen.queryByText(strings.whenTabDuration)).toBeNull();
  fireEvent.click(screen.getByText(dayShortcuts('2026-09-22')[1].label));
  expect(held.setFlags).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: strings.save })));
  expect(held.setFlags).toHaveBeenCalledWith(db, 7, 12, { snoozed_until: '2026-09-23' });
});

it('"Pick a date…" refuses today: a snooze ends after it', async () => {
  mount(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText(pins.snooze));
  await act(async () => fireEvent.click(screen.getByText(pins.pick)));

  fireEvent.click(screen.getByText(dayShortcuts('2026-09-22')[0].label));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: strings.save })));
  expect(held.setFlags).not.toHaveBeenCalled();
  // The sheet stays up: the next pick still lands.
  fireEvent.click(screen.getByText(dayShortcuts('2026-09-22')[1].label));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: strings.save })));
  expect(held.setFlags).toHaveBeenCalledWith(db, 7, 12, { snoozed_until: '2026-09-23' });
});

it('offers Unsnooze, not Snooze, on a held task, and clears both the date and Someday', async () => {
  held.flags = { pinned: false, held: true };
  render(<TaskActions card={card} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);

  expect(screen.queryByText(pins.snooze)).toBeNull();
  await act(async () => fireEvent.click(screen.getByText(pins.unsnooze)));
  expect(held.setFlags).toHaveBeenCalledWith(db, 7, 12, { snoozed_until: null, parked: false });
});

it('offers neither on finished work', () => {
  render(<TaskActions card={{ ...card, done: true } as Card} at={{ x: 0, y: 0 }} onClose={vi.fn()} />);

  expect(screen.queryByText(pins.pin)).toBeNull();
  expect(screen.queryByText(pins.snooze)).toBeNull();
});
