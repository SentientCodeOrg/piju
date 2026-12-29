// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { Db } from '@piju/core/store/db';
import { freshDb } from '@piju/core/store/node';
import { entries } from '@piju/core/store/queue';
import { rememberWorkspaces } from '@piju/core/store/store';
import { forgetQuickAdd, openQuickAddPanel, readQuickAdd } from '@piju/ui/components/app/quickAdd/quickAddState';

const held = vi.hoisted(() => ({
  app: null as any, opened: [] as unknown[],
  // ⚠️ SWITCHABLE (P3fix, finding 5's own test): `Platform.OS` as a getter
  // over this, not a frozen literal, so a test can flip to 'android' for
  // `handleShow`'s own fallback without a whole second mock.
  platformOS: 'ios' as 'ios' | 'android',
  /** The home indicator's inset — iOS's `fitToContents` pads by it. */
  bottom: 0,
  /** Every live `Keyboard` listener, by event — `emit` is the keyboard arriving. */
  keyboard: new Map<string, Set<() => void>>(),
}));
const emit = (event: string, payload?: unknown) => [...(held.keyboard.get(event) ?? [])].forEach((one) => (one as (e: unknown) => void)(payload));

// react-native-web under @piju/ui: `@react-navigation/native` reads Linking, BackHandler and I18nManager.
vi.mock('react-native', async () => ({ ...(await import('react-native-web' as string)), ...await import('@piju/ui'),
  Platform: { get OS() { return held.platformOS; }, select: (options: Record<string, unknown>) => options[held.platformOS] },
  Alert: { alert: vi.fn() },
  // ⚠️ REAL LISTENERS, PER EVENT: the Android fallback waits for a genuine
  // `keyboardDidShow`, and the sheet's chrome listens to the same events —
  // one shared slot let the last subscriber overwrite the one under test.
  Keyboard: {
    isVisible: vi.fn(() => false),
    metrics: vi.fn(() => undefined),
    dismiss: vi.fn(),
    addListener: (event: string, callback: () => void) => {
      const all = held.keyboard.get(event) ?? new Set();

      held.keyboard.set(event, all.add(callback));

      return { remove: () => { all.delete(callback); } };
    },
  },
  KeyboardAvoidingView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: held.bottom, left: 0, right: 0 }),
}));
vi.mock('../state', () => ({ useApp: () => held.app }));
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: { tiny: 14 } }));
vi.mock('../platform', () => ({ deviceRandomBytes: (length: number) => new Uint8Array(length).map((_, at) => at + 7) }));
vi.mock('../attach', () => ({ attach: vi.fn(), pickDocument: vi.fn(), pickMedia: vi.fn() }));
// The native menus, as plain DOM: a Menu is its label then its rows.
vi.mock('@expo/ui/swift-ui', () => ({
  Host: ({ children }: { children: React.ReactNode }) => <div data-testid="swift-host">{children}</div>,
  Menu: ({ label, children, modifiers }: { label: React.ReactNode; children: React.ReactNode; modifiers?: Array<{ label?: string }> }) => (
    <div data-testid="swift-menu" aria-label={modifiers?.[0]?.label ?? (typeof label === 'string' ? label : undefined)}>{typeof label === 'string' ? null : label}{children}</div>
  ),
  Button: ({ label, onPress, children }: { label?: string; onPress?: () => void; children?: React.ReactNode }) => <button onClick={onPress}>{label}{children}</button>,
  Label: ({ title, icon }: { title?: string; icon?: React.ReactNode }) => <span>{icon}{title}</span>,
  Image: ({ systemName, color }: { systemName?: string; color?: string }) => <i data-symbol={systemName} data-color={color} />,
}));
vi.mock('@expo/ui/swift-ui/modifiers', () => ({ accessibilityLabel: (label: string) => ({ label }), foregroundStyle: () => ({}), frame: () => ({}), menuOrder: () => ({}), tint: () => ({}) }));
vi.mock('../sheets/ContextMenu', () => ({ CORNER: { x: 0, y: 0 }, ChoiceMenu: () => null }));

import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { nav } from '../sheets/host';
import { colour } from '../theme';
import { CommonActions, StackActions } from '@react-navigation/native';
import { CaptureSheet, KEYBOARD_WAIT_MS, barMenu, changeCaptureValue, openCapture, usePhoneQuickAdd, writeWhen } from '../sheets/CaptureSheet';

/**
 * ⚠️ CAPTURE IS A ROOT-STACK ROUTE NOW (S3, D20), not a `Modal`: a `home`
 * route underneath so a back/swipe has somewhere to land, on the thin
 * navigators (`navigators.tsx`) with the REAL router — `beforeRemove` and
 * `focus` are real events on it.
 */
const Root = createNativeStackNavigator();

/** `Shell`'s share of the wiring, with the sheet (or nothing) as the `capture` route's body. */
function Host({ app, children }: { app: any; children?: React.ReactNode }): React.ReactElement {
  held.app = app;
  usePhoneQuickAdd(app, opener);

  return (
    <NavigationContainer ref={nav} initialState={{ index: 1, routes: [{ name: 'home' }, { name: 'capture' }] }}>
      <Root.Navigator>
        <Root.Screen name="home">{() => null}</Root.Screen>
        <Root.Screen name="capture">{() => children}</Root.Screen>
      </Root.Navigator>
    </NavigationContainer>
  );
}

const opener = (ref: unknown) => held.opened.push(ref);

/** Render the sheet under the wiring; `rerender` takes a new app (a sign-out, a sync, a locale). */
function draw(sheet: React.ReactElement | null, app = held.app) {
  // ⚠️ THE WIRING FIRST, AS IN THE APP: `Shell` is up long before a Fab is
  // tapped, and a child's effects run before its parent's.
  const drawn = render(<Host app={app}>{null}</Host>);

  drawn.rerender(<Host app={app}>{sheet}</Host>);

  return { ...drawn, again: (next: any, nextSheet: React.ReactElement | null = sheet) => drawn.rerender(<Host app={next}>{nextSheet}</Host>) };
}

let db: Db;

beforeEach(async () => {
  db = await freshDb();
  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }]);
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (1, 5, 'Mine', 'team', 1), (1, 10, 'Gala board', 'team', 0)");
  await db.run("insert into sections (tenant_id, id, space_id, name, rank, is_done_section) values (1, 100, 10, 'To do', 'a', 0)");
  held.app = { db, today: '2026-09-22', locale: 'en', pairing: { token: 'a' }, syncedAt: null, touch: vi.fn(), syncNow: vi.fn(async () => {}) };
  held.opened = [];
  held.platformOS = 'ios';
  held.keyboard.clear();
  held.bottom = 0;
});

afterEach(() => {
  cleanup();
  forgetQuickAdd();
});

const field = () => screen.getByLabelText('Add a task');


it('files into the board and section it was opened over, and stays open for the next one', async () => {
  const onClose = vi.fn();

  draw(<CaptureSheet pageBoard={{ spaceId: 10, sectionId: 100 }} onClose={onClose} />);
  await waitFor(() => expect(readQuickAdd().destination?.spaceId).toBe(10));

  fireEvent.change(field(), { target: { value: 'Ring the caterer' } });
  fireEvent.click(screen.getByText('Add task'));

  await waitFor(() => expect(readQuickAdd().status?.tone).toBe('done'));

  const [create] = await entries(db, 1);

  expect(create.args).toMatchObject({ space_id: 10, section_id: 100, title: 'Ring the caterer' });
  expect(readQuickAdd().open).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
  expect(held.app.touch).toHaveBeenCalled();
});

it('counts "next week" from the account\'s first day of the week', async () => {
  const weekdayOf = async (first: number) => {
    held.app = { ...held.app, first };
    cleanup();
    forgetQuickAdd();
    draw(<CaptureSheet pageBoard={null} onClose={vi.fn()} />, held.app);
    await waitFor(() => expect(readQuickAdd().destination).not.toBeNull());
    fireEvent.change(field(), { target: { value: 'Review next week' } });

    return new Date(`${readQuickAdd().parsed!.dueDate}T12:00:00`).getDay();
  };

  expect(await weekdayOf(1)).toBe(1);
  expect(await weekdayOf(7)).toBe(0);
});

it('presets Add subtask\'s Capture to the parent, and queues parent_task_id (D24)', async () => {
  draw(<CaptureSheet pageBoard={{ spaceId: 10 }} parentTaskId={12} onClose={() => {}} />);
  await waitFor(() => expect(readQuickAdd().destination?.spaceId).toBe(10));

  fireEvent.change(field(), { target: { value: 'Wrap the gifts' } });
  fireEvent.click(screen.getByText('Add task'));
  await waitFor(() => expect(readQuickAdd().status?.tone).toBe('done'));

  const [create] = await entries(db, 1);

  expect(create.args).toMatchObject({ space_id: 10, title: 'Wrap the gifts', parent_task_id: 12 });
});

it('lands in the personal space when opened with no board', async () => {
  draw(<CaptureSheet onClose={() => {}} />);

  await waitFor(() => expect(readQuickAdd().destination?.spaceId).toBe(5));
});

it('closes on the close control and keeps the draft for the next open', async () => {
  const onClose = vi.fn();
  const drawn = draw(<CaptureSheet onClose={onClose} />);

  await waitFor(() => expect(readQuickAdd().destination).not.toBeNull());
  fireEvent.change(field(), { target: { value: 'Half a thought' } });
  act(() => { fireEvent.click(screen.getByLabelText('Close')); });

  expect(onClose).toHaveBeenCalled();
  drawn.again(held.app, null);
  drawn.again(held.app, <CaptureSheet onClose={() => {}} />);
  await waitFor(() => expect(readQuickAdd().open).toBe(true));
  expect(readQuickAdd().value).toBe('Half a thought');
});

it('treats a newline arriving in the sentence as a multi-line paste', async () => {
  draw(<CaptureSheet onClose={() => {}} />);
  await waitFor(() => expect(readQuickAdd().destination).not.toBeNull());

  act(() => changeCaptureValue('Buy milk\nWater the plants'));

  expect(readQuickAdd().lines).toEqual(['Buy milk', 'Water the plants']);
});

it('forgets the last account\'s draft on a sign-out or a new pairing', async () => {
  const drawn = draw(<CaptureSheet onClose={() => {}} />);

  await waitFor(() => expect(readQuickAdd().destination).not.toBeNull());
  fireEvent.change(field(), { target: { value: 'Somebody else\'s' } });
  drawn.again({ ...held.app, pairing: null }, null);

  expect(readQuickAdd().value).toBe('');
  expect(readQuickAdd().boards).toEqual([]);
});

it('asks for the boards again after a pull, so a tap before the first one recovers', async () => {
  await db.run('delete from spaces');
  await db.run('delete from workspaces');
  const drawn = draw(<CaptureSheet onClose={() => {}} />);

  await waitFor(() => expect(readQuickAdd().boards.length).toBe(1));
  expect(readQuickAdd().destination?.spaceId ?? null).toBeNull();
  act(() => { fireEvent.click(screen.getByLabelText('Close')); });

  await rememberWorkspaces(db, [{ id: 1, name: 'Gala', is_default: true }]);
  await db.run("insert into spaces (tenant_id, id, name, visibility, is_personal_mine) values (1, 5, 'Mine', 'team', 1)");
  drawn.again({ ...held.app, syncedAt: 1 }, null);
  drawn.again(held.app, <CaptureSheet onClose={() => {}} />);

  await waitFor(() => expect(readQuickAdd().destination?.spaceId).toBe(5));
});

it('keeps Undo working across a change of language', async () => {
  const drawn = draw(<CaptureSheet onClose={() => {}} />);

  await waitFor(() => expect(readQuickAdd().destination).not.toBeNull());
  fireEvent.change(field(), { target: { value: 'Ring the caterer' } });
  fireEvent.click(screen.getByText('Add task'));
  await waitFor(() => expect(readQuickAdd().status?.tone).toBe('done'));

  drawn.again({ ...held.app, locale: 'it' });
  act(() => readQuickAdd().status?.undo?.onPress());

  await waitFor(async () => expect((await entries(db, 1)).map((one) => one.type)).toContain('task.delete'));
});

it('focuses the title the moment the sheet mounts, so the keyboard rises with it', async () => {
  draw(<CaptureSheet onClose={() => {}} />);

  await waitFor(() => expect(document.activeElement).toBe(field()));
});

it('leaves iOS\'s sheet unmargined with the keyboard up — a negative margin sank the bar under the keys', async () => {
  held.bottom = 34;
  draw(<CaptureSheet onClose={() => {}} />);

  const sheet = await screen.findByTestId('capture-sheet');

  act(() => emit('keyboardWillShow', { endCoordinates: { screenX: 0, screenY: 620, width: 440, height: 336 } }));
  expect(getComputedStyle(sheet).marginBottom).not.toBe('-34px');
});

// The actual fix: a `translate`, not a margin or a padding — neither feeds
// `fitToContents`' own measurement, so the sheet never resizes a second time.
it('shifts iOS\'s sheet down by the reserved pad once the keyboard is up, and drops it once the keyboard goes', async () => {
  held.bottom = 34;
  draw(<CaptureSheet onClose={() => {}} />);

  const sheet = await screen.findByTestId('capture-sheet');

  expect(getComputedStyle(sheet).transform).toBe('translateY(0px)');

  act(() => emit('keyboardWillShow', { endCoordinates: { screenX: 0, screenY: 620, width: 440, height: 336 } }));
  expect(getComputedStyle(sheet).transform).toBe('translateY(34px)');

  act(() => emit('keyboardWillHide', { endCoordinates: { height: 0 } }));
  expect(getComputedStyle(sheet).transform).toBe('translateY(0px)');
});

it('writes a Due picked in the When sheet back as the sentence\'s own tokens', async () => {
  draw(<CaptureSheet onClose={() => {}} />);
  await waitFor(() => expect(readQuickAdd().open).toBe(true));
  fireEvent.change(field(), { target: { value: 'Ring the caterer' } });

  act(() => writeWhen({ due_date: '2026-09-30', due_time: '09:00' }));
  expect(readQuickAdd().parsed).toMatchObject({ title: 'Ring the caterer', dueDate: '2026-09-30', dueTime: '09:00' });

  act(() => writeWhen({ due_date: null, due_time: null }));
  expect(readQuickAdd().parsed).toMatchObject({ title: 'Ring the caterer', dueDate: null, dueTime: null });
});

it('presets the day and the time from openCapture\'s due and at', async () => {
  draw(<CaptureSheet due="2026-10-02" at={{ time: '14:00' }} onClose={() => {}} />);
  await waitFor(() => expect(readQuickAdd().open).toBe(true));

  expect(readQuickAdd().parsed).toMatchObject({ dueDate: '2026-10-02', dueTime: '14:00', dueDuration: null });
});

it('draws Priority as a native menu: each rank\'s flag in its own tone, a press picks it', () => {
  const urgent = vi.fn();

  render(<>{barMenu({
    name: 'priority', label: 'Priority: High', glyph: 'fas fa-flag', lit: true,
    items: [
      { name: 'urgent', label: 'Urgent', glyph: 'fas fa-flag', onPress: urgent },
      { name: 'high', label: 'High', glyph: 'fas fa-flag', chosen: true, onPress: vi.fn() },
    ],
  }, { media: 'Photo', file: 'File', pick: vi.fn() })}</>);

  const menu = screen.getByTestId('swift-menu');

  expect(menu.getAttribute('aria-label')).toBe('Priority: High');
  expect(menu.querySelector('i')?.getAttribute('data-symbol')).toBe('flag.fill');
  const flags = [...menu.querySelectorAll('button i')].map((one) => one.getAttribute('data-color'));

  expect(flags[0]).toBe(colour.brick);
  expect(flags[1]).toBe(colour.gold);
  expect(screen.getByText('High ✓')).toBeTruthy();
  fireEvent.click(screen.getByText('Urgent'));
  expect(urgent).toHaveBeenCalledTimes(1);
});

it('draws ⋯ as a native menu whose Attachment asks Photo or File straight away', () => {
  const pick = vi.fn();
  const note = vi.fn();

  render(<>{barMenu({
    name: 'more', label: 'More options', glyph: 'fas fa-ellipsis', lit: false,
    items: [
      { name: 'note', label: 'Description', glyph: 'fas fa-align-left', onPress: note },
      { name: 'attachment', label: 'Attachment', glyph: 'fas fa-paperclip', onPress: vi.fn() },
    ],
  }, { media: 'Photo', file: 'File', pick })}</>);

  fireEvent.click(screen.getByText('Description'));
  expect(note).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('File'));
  expect(pick).toHaveBeenCalledWith('file');
  fireEvent.click(screen.getByText('Photo'));
  expect(pick).toHaveBeenLastCalledWith('media');
});

it('peels one layer on the back gesture: an open picker first, then the box', async () => {
  const onClose = vi.fn();

  draw(<CaptureSheet onClose={onClose} />);
  await waitFor(() => expect(readQuickAdd().destination).not.toBeNull());
  act(() => openQuickAddPanel('date'));

  // ⚠️ `nav.goBack()`, NOT `onClose` DIRECTLY (S3, D22): the route's own
  // `beforeRemove` is what peels — a swipe or Android back would dispatch
  // the same removal this simulates.
  await act(async () => { nav.goBack(); });
  expect(readQuickAdd().panel).toBeNull();
  expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['home', 'capture']);

  // Nothing left to peel: this one actually removes the route.
  await act(async () => { nav.goBack(); });
  expect(nav.getRootState()!.routes.map((one) => one.name)).toEqual(['home']);
});

/**
 * The Android keyboard net, with the timer faked BEFORE the mount that arms
 * it and `blur` spied on the prototype — autoFocus focuses, only the retry
 * blurs, so a blur is the retry and nothing else.
 */
function armed(os: 'ios' | 'android') {
  held.platformOS = os;
  vi.useFakeTimers({ shouldAdvanceTime: true });

  const blur = vi.spyOn(HTMLElement.prototype, 'blur');

  draw(<CaptureSheet onClose={() => {}} />);

  return { blur, done: () => { blur.mockRestore(); vi.useRealTimers(); } };
}

it('asks again for a keyboard that never came, even with the field focused (Android)', () => {
  const { blur, done } = armed('android');

  expect(document.activeElement).toBe(field());
  act(() => { vi.advanceTimersByTime(KEYBOARD_WAIT_MS); });
  expect(blur).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(field());
  done();
});

it('leaves a keyboard that arrived alone (Android)', () => {
  const { blur, done } = armed('android');

  act(() => emit('keyboardDidShow'));
  act(() => { vi.advanceTimersByTime(KEYBOARD_WAIT_MS * 2); });
  expect(blur).not.toHaveBeenCalled();
  done();
});

it('does nothing on iOS, keyboard or not — the net is Android-only', () => {
  const { blur, done } = armed('ios');

  act(() => { vi.advanceTimersByTime(KEYBOARD_WAIT_MS * 2); });
  expect(blur).not.toHaveBeenCalled();
  done();
});

const names = () => nav.getRootState()!.routes.map((one) => one.name);

it('the ✕ with the sigil menu up closes the sheet — no empty sheet left behind (#3)', async () => {
  draw(<CaptureSheet onClose={() => nav.goBack()} />);
  await waitFor(() => expect(readQuickAdd().boards.length).toBeGreaterThan(0));

  act(() => changeCaptureValue('Ring /Gal'));
  await waitFor(() => expect(readQuickAdd().options.length).toBeGreaterThan(0));

  await act(async () => { fireEvent.click(screen.getByLabelText('Close')); });
  await waitFor(() => expect(names()).toEqual(['home']));
});

it('a programmatic removal (Open\'s reset) is never peeled, even with a panel up (P4)', async () => {
  draw(<CaptureSheet onClose={() => {}} />);
  await waitFor(() => expect(readQuickAdd().destination).not.toBeNull());
  act(() => openQuickAddPanel('date'));

  await act(async () => { nav.dispatch(CommonActions.reset({ index: 0, routes: [{ name: 'home' }] })); });
  expect(names()).toEqual(['home']);
});

it('pushes one Capture however often it is asked while one is up (#4)', async () => {
  draw(null);
  await act(async () => { nav.dispatch(StackActions.pop()); });
  expect(names()).toEqual(['home']);

  act(() => { openCapture(); openCapture({ spaceId: 10 }); });
  expect(names()).toEqual(['home', 'capture']);
});

it('openCapture carries the day and the hour into the route', async () => {
  draw(null);
  await act(async () => { nav.dispatch(StackActions.pop()); });

  act(() => { openCapture(null, null, '2026-10-02', { time: '14:00' }); });
  expect(nav.getRootState()?.routes.find((one) => one.name === 'capture')?.params).toMatchObject({ due: '2026-10-02', at: { time: '14:00' } });
});

it('a subtask of a personal task offers the personal board in the picker (#5)', async () => {
  draw(<CaptureSheet pageBoard={{ spaceId: 5 }} parentTaskId={12} onClose={() => {}} />);
  await waitFor(() => expect(readQuickAdd().destination?.spaceId).toBe(5));
  act(() => openQuickAddPanel('board'));

  // The destination chip, and the picker's own row — an empty picker is the chip alone.
  expect(screen.getAllByText('Mine')).toHaveLength(2);
  expect(screen.queryByText('Gala board')).toBeNull();
});

it('a kept draft opened as a subtask goes to the parent\'s board, words and all (D24)', async () => {
  const drawn = draw(<CaptureSheet pageBoard={{ spaceId: 10 }} onClose={() => {}} />);

  await waitFor(() => expect(readQuickAdd().destination?.spaceId).toBe(10));
  fireEvent.change(field(), { target: { value: 'Half a thought' } });
  drawn.again(held.app, null);
  drawn.again(held.app, <CaptureSheet pageBoard={{ spaceId: 5 }} parentTaskId={12} onClose={() => {}} />);

  await waitFor(() => expect(readQuickAdd().destination?.spaceId).toBe(5));
  expect(readQuickAdd().value).toBe('Half a thought');
});

it('the saved line\'s Open reaches the drawer through the wiring, at once — no more waiting out a `Modal`\'s slide (S3)', async () => {
  draw(<CaptureSheet onClose={() => {}} />);

  await waitFor(() => expect(readQuickAdd().destination).not.toBeNull());
  fireEvent.change(field(), { target: { value: 'Ring the caterer' } });
  fireEvent.click(screen.getByText('Add task'));
  await waitFor(() => expect(readQuickAdd().status?.tone).toBe('done'));

  act(() => readQuickAdd().status?.open?.onPress());
  expect(held.opened).toEqual([expect.objectContaining({ tenantId: 1 })]);
});
