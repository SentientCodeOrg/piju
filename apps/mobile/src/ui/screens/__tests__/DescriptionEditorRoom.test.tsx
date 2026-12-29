// @vitest-environment jsdom
/**
 * U, P4 of `dev-docs/2026-10-06-phone-live-editing-plan.md`: the description page while its box is bound to a
 * live room — M4's Save, Cancel and room-end rows, M9's Discard, M5's stored row and whispers. The box is its
 * props, driven by hand; an unmount with `held.undelivered` is the relay's receipt saying Node may lack the
 * draft. `DescriptionEditorScreen.test.tsx` (unedited) is the page outside a room.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  NavigationContainer, StackRouter, createNavigatorFactory, useNavigationBuilder, type ParamListBase, type StackNavigationState,
} from '@react-navigation/native';

const held = vi.hoisted(() => ({
  edit: vi.fn(async (..._args: unknown[]) => ({ seq: 1 })),
  touch: vi.fn(),
  alert: vi.fn(),
  fresh: vi.fn(async (..._args: unknown[]) => true),
  say: vi.fn(),
  box: null as null | Record<string, any>,
  left: null as null | Record<string, unknown>,
  /** What the page posts before its `left`: `abandon()`'s `room{bound:false}`, by the bridge's order. */
  before: null as null | (() => void),
  leave: vi.fn(),
  undelivered: false,
  /** How often the box mounted. */
  mounts: 0,
}));
held.leave.mockImplementation(async () => { held.before?.(); return held.left; });

vi.mock('react-native', async () => ({ ...(await import('react-native-web' as string)), ...await import('@piju/ui'),
  Platform: { OS: 'ios', select: (options: Record<string, unknown>) => options.ios ?? options.default },
  KeyboardAvoidingView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Keyboard: { addListener: () => ({ remove: () => {} }), dismiss: vi.fn() },
  Alert: { alert: held.alert },
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../../theme', () => ({ colour: {}, radius: {}, space: {}, text: {}, textFactor: () => 1, themed: () => ({}) }));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: {} }));
vi.mock('../../attach', () => ({ attach: vi.fn() }));
vi.mock('../../platform', () => ({ deviceRandomBytes: 'random' }));
vi.mock('../../state', () => ({
  useApp: () => ({ db: {}, today: '2026-10-06', locale: 'en', touch: held.touch }),
  useView: (read: (app: unknown) => Promise<unknown>, deps: unknown[]) => {
    const [value, setValue] = React.useState<unknown>(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    React.useEffect(() => { void read({ db: { all: async () => [{ is_personal_mine: 0 }] }, today: '2026-10-06' }).then(setValue); }, deps);

    return value;
  },
}));
vi.mock('@piju/core/view/drawer', () => ({ drawer: async () => ({ description: 'Stored', card: { spaceId: 3 }, canEdit: true }) }));
vi.mock('@piju/core/store/store', () => ({ realIdFor: async () => null, storedPeople: async () => [], storedMe: async () => ({ id: 1 }) }));
vi.mock('@piju/core/store/freshNote', () => ({ writeFreshTask: held.fresh }));
vi.mock('../../live/useTaskPresence', () => ({ useTaskPresence: () => ({ typingLine: '', editingLine: '', say: held.say }) }));
vi.mock('@piju/core/actions/write', () => ({ editTask: held.edit, createTask: vi.fn() }));
vi.mock('../../editor/RichEditorView', () => ({
  belowFloor: () => false,
  RichEditorView: React.forwardRef((props: Record<string, any>, ref) => {
    const live = React.useRef(props);
    live.current = props;
    held.box = props;
    React.useImperativeHandle(ref, () => ({ flush: async () => null, blur: vi.fn(), clear: vi.fn(), focus: vi.fn(), command: vi.fn(), leave: held.leave }));
    React.useEffect(() => {
      held.mounts += 1;
      live.current.onSeeded(live.current.stored);
      // The page is gone: the relay's receipt (M12), on the box's last props.
      return () => { if (held.undelivered) void live.current.room?.undelivered(); };
    }, []);

    return <div data-testid="rich" />;
  }),
}));

import { DescriptionEditorScreen } from '../DescriptionEditorScreen';

/** A stack on the real router, no header: `DescriptionEditorScreen.test.tsx`'s own. */
function PlainStack(props: Parameters<typeof useNavigationBuilder>[1] & { children: React.ReactNode }): React.ReactElement {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, props);
  const stack = state as StackNavigationState<ParamListBase>;

  return <NavigationContent>{stack.routes.map((route, i) => <div key={route.key} hidden={i !== stack.index}>{descriptors[route.key].render()}</div>)}</NavigationContent>;
}
const Stack = createNavigatorFactory(PlainStack)();
const navRef = React.createRef<any>();
const names = () => navRef.current.getRootState().routes.map((one: { name: string }) => one.name);

/** The page up, its box seeded and bound. */
async function bound() {
  render(
    <NavigationContainer ref={navRef} initialState={{ index: 1, routes: [{ name: 'home' }, { name: 'descriptionEditor', params: { tenantId: 7, id: 42 } }] }}>
      <Stack.Navigator>
        <Stack.Screen name="home">{() => null}</Stack.Screen>
        <Stack.Screen name="descriptionEditor" component={DescriptionEditorScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
  await screen.findByTestId('rich');
  await waitFor(() => expect(held.box!.baseline()).toBe('Stored'));
  await act(async () => held.box!.onRoom(true));
}
const input = (text: string) => act(async () => held.box!.onInput(text, true));
const peer = (text: string) => act(async () => held.box!.onText(text));
const save = () => act(async () => fireEvent.click(screen.getByTestId('description-editor-save')));

beforeEach(() => {
  held.left = null;
  held.before = null;
  held.undelivered = false;
  held.mounts = 0;
  for (const fn of [held.edit, held.touch, held.alert, held.fresh, held.say, held.leave]) fn.mockClear();
});
afterEach(cleanup);

it('passes the room to the box: the task\'s id', async () => {
  await bound();

  expect(held.box!.room).toMatchObject({ doc: 'task', id: 42 });
});

// M4 row: Save. `leave`, then as for the note's ✕, with `editTask(…, fork)`.
it('Save bound: left.fork saves the text as a copy on the room\'s stored (fork: true), then closes', async () => {
  await bound();
  await input('Mine');
  held.left = { type: 'left', seq: 1, text: 'Mine', stored: 'Peer', keep: true, fork: true };

  await save();

  expect(held.leave).toHaveBeenCalledExactlyOnceWith();
  expect(held.edit).toHaveBeenCalledExactlyOnceWith({}, 7, 42, { description: 'Mine' }, undefined, { description: 'Peer' }, true);
  await waitFor(() => expect(names()).toEqual(['home']));
});

it('Save bound: left.keep without fork is a plain based save', async () => {
  await bound();
  await input('Mine');
  held.left = { type: 'left', seq: 1, text: 'Mine', stored: 'Peer', keep: true, fork: false };
  // Our own `leave` ends the room first: that `room{keep}` is the `left`'s to act on, never a second (fork) save.
  held.before = () => held.box!.onRoom(false, 'Peer', true);

  await save();

  expect(held.edit).toHaveBeenCalledExactlyOnceWith({}, 7, 42, { description: 'Mine' }, undefined, { description: 'Peer' });
});

it('Save bound: a left that is neither saves nothing and closes', async () => {
  await bound();
  await input('Mine');
  held.left = { type: 'left', seq: 1, text: 'Mine', stored: 'Mine', keep: false, fork: false };

  await save();

  expect(held.edit).not.toHaveBeenCalled();
  await waitFor(() => expect(names()).toEqual(['home']));
});

it('Save bound with no left in time: the unmount\'s receipt saves the draft on its own base', async () => {
  await bound();
  await act(async () => held.box!.onStored('S1', null));
  await input('Mine');
  await act(async () => held.box!.onStored('S2', null));
  held.undelivered = true;
  // The real page's `abandon()` posts `room{bound:false}` at once, before the `left` that never comes.
  held.before = () => held.box!.onRoom(false, 'S2', false);

  // Closing unmounts the box: its receipt, not Save, queues the draft.
  await save();

  expect(held.edit).toHaveBeenCalledExactlyOnceWith({}, 7, 42, { description: 'Mine' }, undefined, { description: 'S1' });
  await waitFor(() => expect(names()).toEqual(['home']));
});

// M4 row: Cancel, back or swipe — and M9's Discard.
it('Cancel bound: a peer\'s typing alone asks nothing and closes', async () => {
  await bound();
  await peer('Stored and the peer\'s words');

  fireEvent.click(screen.getByTestId('description-editor-cancel'));

  await waitFor(() => expect(names()).toEqual(['home']));
  expect(held.alert).not.toHaveBeenCalled();
  expect(held.leave).not.toHaveBeenCalled();
});

it('Cancel bound after a local edit asks; Discard undoes this reader\'s edits (leave discard) and saves nothing, a fork included', async () => {
  await bound();
  await input('Mine');
  held.left = { type: 'left', seq: 1, text: 'Stored', stored: 'Peer', keep: true, fork: true };

  fireEvent.click(screen.getByTestId('description-editor-cancel'));
  await waitFor(() => expect(held.alert).toHaveBeenCalledOnce());
  const buttons = held.alert.mock.calls[0]![2] as Array<{ onPress?: () => void }>;
  await act(async () => buttons[1]!.onPress!());

  expect(held.leave).toHaveBeenCalledExactlyOnceWith(true);
  await waitFor(() => expect(names()).toEqual(['home']));
  expect(held.edit).not.toHaveBeenCalled();
});

it('Discard while the page is dead (leave answers null, no room event): the draft goes, the receipt saves nothing', async () => {
  await bound();
  await input('Mine');
  held.undelivered = true;

  fireEvent.click(screen.getByTestId('description-editor-cancel'));
  await waitFor(() => expect(held.alert).toHaveBeenCalledOnce());
  const buttons = held.alert.mock.calls[0]![2] as Array<{ onPress?: () => void }>;
  await act(async () => buttons[1]!.onPress!());
  await waitFor(() => expect(names()).toEqual(['home']));
  cleanup();

  expect(held.edit).not.toHaveBeenCalled();
});

it('Discard after a page came back (unbound until its own room): the draft goes, the receipt saves nothing', async () => {
  await bound();
  await input('Mine');
  await act(async () => held.box!.onSeeded('Stored'));
  held.undelivered = true;

  fireEvent.click(screen.getByTestId('description-editor-cancel'));
  await waitFor(() => expect(held.alert).toHaveBeenCalledOnce());
  const buttons = held.alert.mock.calls[0]![2] as Array<{ onPress?: () => void }>;
  await act(async () => buttons[1]!.onPress!());
  await waitFor(() => expect(names()).toEqual(['home']));
  cleanup();

  expect(held.leave).not.toHaveBeenCalled();
  expect(held.edit).not.toHaveBeenCalled();
});

it('Save after a page came back, before its own room: one save of the draft on its own base, the receipt saves it no more', async () => {
  await bound();
  await act(async () => held.box!.onStored('S1', null));
  await input('Mine');
  await act(async () => held.box!.onStored('S2', null));
  await act(async () => held.box!.onSeeded('S1'));
  held.undelivered = true;

  await save();
  await waitFor(() => expect(names()).toEqual(['home']));
  cleanup();

  expect(held.edit).toHaveBeenCalledExactlyOnceWith({}, 7, 42, { description: 'Mine' }, undefined, { description: 'S1' });
});

it('Save bound: a body save that fails after left draws the box again on the words; the next Save keeps them on their base', async () => {
  await bound();
  await input('Mine');
  held.before = () => held.box!.onRoom(false, 'Peer', true);
  held.left = { type: 'left', seq: 1, text: 'Mine', stored: 'Peer', keep: true, fork: false };
  held.edit.mockRejectedValueOnce(new Error('disk'));

  await save();

  expect(screen.getByTestId('description-editor-error')).toBeTruthy();
  await waitFor(() => expect(held.mounts).toBe(2));
  expect(held.box!.draft).toBe('Mine');
  expect(held.box!.baseline()).toBe('Peer');

  await save();
  expect(held.edit).toHaveBeenLastCalledWith({}, 7, 42, { description: 'Mine' }, undefined, { description: 'Peer' });
  await waitFor(() => expect(names()).toEqual(['home']));
});

// M4 row: Node ends the room while the page is open.
it('a room Node ended with keep: the text goes now as a copy; Save after it with the same text writes nothing more', async () => {
  await bound();
  await input('Mine');

  await act(async () => held.box!.onRoom(false, 'Peer', true));
  expect(held.edit).toHaveBeenCalledExactlyOnceWith({}, 7, 42, { description: 'Mine' }, undefined, { description: 'Peer' }, true);

  await save();
  expect(held.edit).toHaveBeenCalledOnce();
  await waitFor(() => expect(names()).toEqual(['home']));
});

it('after a kept fork, a further change saves as a copy again, on the room\'s stored', async () => {
  await bound();
  await input('Mine');
  await act(async () => held.box!.onRoom(false, 'Peer', true));
  await act(async () => held.box!.onInput('Mine, more'));

  await save();

  expect(held.edit).toHaveBeenLastCalledWith({}, 7, 42, { description: 'Mine, more' }, undefined, { description: 'Peer' }, true);
});

it('a room Node ended without keep: no save, and the next Save of a later edit is based on the room\'s stored', async () => {
  await bound();
  await input('Mine');
  await act(async () => held.box!.onRoom(false, 'Mine', false));
  expect(held.edit).not.toHaveBeenCalled();
  await act(async () => held.box!.onInput('Mine, more'));

  await save();

  expect(held.edit).toHaveBeenCalledExactlyOnceWith({}, 7, 42, { description: 'Mine, more' }, undefined, { description: 'Mine' });
});

// M5.
it('a stored writes the local row; acked clears the draft, so an undelivered receipt then saves nothing', async () => {
  await bound();
  await input('Mine');
  await act(async () => held.box!.onStored('Room words', '2026-10-06T10:00:00Z'));
  await act(async () => held.box!.onAcked());
  held.undelivered = true;

  expect(held.fresh).toHaveBeenCalledExactlyOnceWith({}, { tenantId: 7, id: 42, description: 'Room words', updatedAt: '2026-10-06T10:00:00Z' });
  cleanup();
  expect(held.edit).not.toHaveBeenCalled();
});

it('whispers editing for a local input only, never for a peer\'s text', async () => {
  await bound();

  await peer('Stored, the peer');
  expect(held.say).not.toHaveBeenCalled();
  await input('Stored, the peer, mine');
  expect(held.say).toHaveBeenCalledWith('editing');
});
