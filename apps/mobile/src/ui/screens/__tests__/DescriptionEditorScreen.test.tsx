// @vitest-environment jsdom
/**
 * The full-page description editor: only Save saves, with the baseline as
 * `base`; every other way out asks before losing a changed text; the keyboard
 * is asked for once the screen has arrived; the banner only on a shared task.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  CommonActions, NavigationContainer, StackRouter, createNavigatorFactory, useNavigationBuilder,
  type ParamListBase, type StackNavigationState,
} from '@react-navigation/native';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';

const held = vi.hoisted(() => ({
  os: 'ios',
  edit: vi.fn(async (..._args: unknown[]) => ({ seq: 1 })),
  create: vi.fn(async (..._args: unknown[]) => ({ seq: 2 })),
  dismiss: vi.fn(),
  reread: () => {},
  touch: vi.fn(),
  alert: vi.fn(),
  task: null as null | { description: string | null; card: { spaceId: number; assignedTo?: number | null }; canEdit?: boolean | null; links?: Array<{ spaceId: number }> },
  people: [] as Array<{ id: number; name: string; initials: string }>,
  /** `storedPeople(db, tenantId, spaceId)` — the task's board's viewers; `people` above when unset. */
  boardPeople: null as null | Array<{ id: number; name: string; initials: string }>,
  me: { id: 1, name: 'Me', initials: 'M' } as null | { id: number; name: string; initials: string },
  personal: null as number | null,
  /** `is_personal_mine` of each board the task is on, by id; the home board reads `personal`. */
  boards: {} as Record<number, number | null>,
  /** How the page spells the stored text. */
  spell: (stored: string) => stored,
  flushed: undefined as undefined | string | null,
  rich: null as null | Record<string, any>,
  focus: vi.fn(),
  command: vi.fn(),
  blur: vi.fn(),
  emit: null as null | ((event: { type: string; target: string; data: unknown }) => void),
  floor: false,
  /** The live notices: what the page asked to join, and the line/`say` it is handed. */
  liveAt: undefined as unknown,
  livePeople: undefined as unknown,
  live: { typingLine: '', editingLine: '', say: vi.fn() },
}));

vi.mock('react-native', async () => ({ ...(await import('react-native-web' as string)), ...await import('@piju/ui'),
  Platform: { get OS() { return held.os; }, select: (options: Record<string, unknown>) => options[held.os] ?? options.default },
  KeyboardAvoidingView: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Keyboard: { addListener: () => ({ remove: () => {} }), dismiss: held.dismiss },
  Alert: { alert: held.alert },
  TextInput: ({ value, onChangeText, testID }: { value: string; onChangeText: (value: string) => void; testID: string }) =>
    <textarea data-testid={testID} value={value} onChange={(e) => onChangeText(e.target.value)} />,
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) }));
vi.mock('../../theme', () => ({ colour: {}, radius: {}, space: {}, text: {}, themed: () => ({}) }));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: {} }));
vi.mock('../../attach', () => ({ attach: vi.fn() }));
vi.mock('../../platform', () => ({ deviceRandomBytes: 'random' }));
vi.mock('../../state', () => ({
  useApp: () => ({ db: {}, today: '2026-09-23', locale: 'en', touch: held.touch }),
  // Re-reads on `held.reread()`, as `app.revision` does after a pull.
  useView: (read: (app: unknown) => Promise<unknown>, deps: unknown[]) => {
    const [value, setValue] = React.useState<unknown>(null);
    const [tick, setTick] = React.useState(0);
    held.reread = () => setTick((n) => n + 1);
    React.useEffect(() => {
      const all = async (_sql: string, args: number[]) => args.slice(1).map((id) => ({ is_personal_mine: id in held.boards ? held.boards[id] : held.personal }));
      void read({ db: { all }, today: '2026-09-23' }).then(setValue);
    }, [...deps, tick]);

    return value;
  },
}));
vi.mock('@piju/core/view/drawer', () => ({ drawer: async () => held.task }));
vi.mock('@piju/core/store/store', () => ({
  realIdFor: async () => null,
  storedPeople: async (_db: unknown, _tenantId?: number, spaceId?: number) => (spaceId === undefined ? held.people : held.boardPeople ?? held.people),
  storedMe: async () => held.me,
}));
vi.mock('../../live/useTaskPresence', () => ({ useTaskPresence: (at: unknown, people: unknown) => { held.liveAt = at; held.livePeople = people; return held.live; } }));
vi.mock('@piju/core/actions/write', () => ({ editTask: held.edit, createTask: held.create }));
// ⚠️ THE WEB VIEW, AS ITS PROPS: a textarea speaking the bridge's native half.
vi.mock('../../editor/RichEditorView', () => ({
  belowFloor: () => held.floor,
  RichEditorView: React.forwardRef((props: Record<string, any>, ref) => {
    held.rich = props;
    const [text, setText] = React.useState<string>(held.spell(props.stored));
    const now = React.useRef(text);
    now.current = text;
    React.useImperativeHandle(ref, () => ({
      flush: async () => (held.flushed === undefined ? now.current : held.flushed),
      blur: held.blur, clear: vi.fn(), focus: held.focus, command: held.command,
    }));
    React.useEffect(() => { props.onSeeded(held.spell(props.stored)); }, []);

    return <textarea data-testid="rich" value={text} onChange={(e) => { setText(e.target.value); props.onInput(e.target.value); }} />;
  }),
}));

import { DescriptionEditorScreen } from '../DescriptionEditorScreen';

const words = richEditorChrome.en;

/** A stack on the REAL router whose view hands a test the navigator's `emit`, so `transitionEnd` can be fired. */
function EmittingStack(props: Parameters<typeof useNavigationBuilder>[1] & { children: React.ReactNode }): React.ReactElement {
  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder(StackRouter, props);
  held.emit = navigation.emit as never;
  const stack = state as StackNavigationState<ParamListBase>;

  return <NavigationContent>{stack.routes.map((route, i) => <div key={route.key} hidden={i !== stack.index}>{descriptors[route.key].render()}</div>)}</NavigationContent>;
}
const Stack = createNavigatorFactory(EmittingStack)();
const navRef = React.createRef<any>();

function mount() {
  return render(
    <NavigationContainer ref={navRef} initialState={{ index: 1, routes: [{ name: 'home' }, { name: 'descriptionEditor', params: { tenantId: 7, id: 42, clientToken: 'tok' } }] }}>
      <Stack.Navigator>
        <Stack.Screen name="home">{() => null}</Stack.Screen>
        <Stack.Screen name="descriptionEditor" component={DescriptionEditorScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
const names = () => navRef.current.getRootState().routes.map((one: { name: string }) => one.name);
const arrive = () => act(() => {
  const route = navRef.current.getRootState().routes.at(-1);
  held.emit!({ type: 'transitionEnd', target: route.key, data: { closing: false } });
});
const type = (value: string) => fireEvent.change(screen.getByTestId('rich'), { target: { value } });
/** The box is up and has said `seeded`: the screen holds its baseline. */
const ready = async () => {
  await screen.findByTestId('rich');
  await waitFor(() => expect(held.rich!.baseline()).not.toBeNull());
};

afterEach(cleanup);
beforeEach(() => {
  held.os = 'ios';
  held.edit.mockReset(); held.edit.mockResolvedValue({ seq: 1 });
  held.touch.mockReset(); held.alert.mockReset(); held.focus.mockReset(); held.command.mockReset(); held.blur.mockReset();
  held.create.mockReset(); held.create.mockResolvedValue({ seq: 2 }); held.dismiss.mockReset();
  held.rich = null; held.boards = {};
  held.task = { description: 'Old **words**', card: { spaceId: 3 } };
  held.people = [{ id: 1, name: 'Me', initials: 'M' }];
  held.boardPeople = null;
  held.me = { id: 1, name: 'Me', initials: 'M' };
  held.personal = 0;
  held.spell = (stored) => stored;
  held.flushed = undefined;
  held.floor = false;
  held.liveAt = undefined; held.livePeople = undefined; held.live = { typingLine: '', editingLine: '', say: vi.fn() };
});

it('asks for the keyboard once the screen has arrived, not before', async () => {
  mount();
  await ready();

  expect(held.focus).not.toHaveBeenCalled();
  expect(held.rich!.bare).toBe(true);
  await arrive();
  expect(held.focus).toHaveBeenCalledOnce();
});

it('Cancel with nothing changed closes, asks nothing and saves nothing', async () => {
  mount();
  await ready();

  fireEvent.click(screen.getByTestId('description-editor-cancel'));

  await waitFor(() => expect(names()).toEqual(['home']));
  expect(held.alert).not.toHaveBeenCalled();
  expect(held.edit).not.toHaveBeenCalled();
});

it('Cancel with a change asks "Discard changes?"; Keep editing stays; Discard closes without saving', async () => {
  mount();
  await ready();
  type('New words');

  fireEvent.click(screen.getByTestId('description-editor-cancel'));
  await waitFor(() => expect(held.alert).toHaveBeenCalledOnce());
  const [title, , buttons] = held.alert.mock.calls[0] as [string, unknown, Array<{ text: string; style: string; onPress?: () => void }>];
  expect(title).toBe(words.page.discardTitle);
  expect(buttons.map((one) => one.text)).toEqual([words.page.keepEditing, words.page.discard]);
  expect(names()).toEqual(['home', 'descriptionEditor']);

  // Keep editing is the alert's own cancel: nothing happens.
  expect(buttons[0].onPress).toBeUndefined();
  act(() => buttons[1].onPress!());

  await waitFor(() => expect(names()).toEqual(['home']));
  expect(held.edit).not.toHaveBeenCalled();
});

it('any other removal of a changed text asks too (Android back, a reset from outside)', async () => {
  mount();
  await ready();
  type('New words');

  act(() => { navRef.current.dispatch(CommonActions.goBack()); });

  await waitFor(() => expect(held.alert).toHaveBeenCalledOnce());
  expect(names()).toEqual(['home', 'descriptionEditor']);
});

it('Save sends task.update with the baseline — the page\'s spelling at open — as base, then closes', async () => {
  held.spell = (stored) => stored.replace('**words**', '__words__');
  mount();
  await ready();
  type('Old __words__ and more');

  fireEvent.click(screen.getByTestId('description-editor-save'));

  await waitFor(() => expect(names()).toEqual(['home']));
  expect(held.edit).toHaveBeenCalledOnce();
  expect(held.edit.mock.calls[0].slice(1)).toEqual([7, 42, { description: 'Old __words__ and more' }, undefined, { description: 'Old __words__' }]);
  expect(held.touch).toHaveBeenCalled();
  expect(held.alert).not.toHaveBeenCalled();
});

it('Save takes what the page flushes, not a frame-late input', async () => {
  mount();
  await ready();
  type('typed');
  held.flushed = 'typed, and the last key';

  fireEvent.click(screen.getByTestId('description-editor-save'));

  await waitFor(() => expect(held.edit).toHaveBeenCalledOnce());
  expect(held.edit.mock.calls[0][3]).toEqual({ description: 'typed, and the last key' });
});

it('Save of an emptied box writes null, against the baseline', async () => {
  mount();
  await ready();
  type('   ');

  fireEvent.click(screen.getByTestId('description-editor-save'));

  await waitFor(() => expect(held.edit).toHaveBeenCalledOnce());
  expect(held.edit.mock.calls[0].slice(3)).toEqual([{ description: null }, undefined, { description: 'Old **words**' }]);
});

it('Save with an empty stored text sends a null base', async () => {
  held.task = { description: null, card: { spaceId: 3 } };
  mount();
  await ready();
  type('First words');

  fireEvent.click(screen.getByTestId('description-editor-save'));

  await waitFor(() => expect(held.edit).toHaveBeenCalledOnce());
  expect(held.edit.mock.calls[0].slice(3)).toEqual([{ description: 'First words' }, undefined, { description: null }]);
});

it('Save with nothing changed writes nothing and closes', async () => {
  mount();
  await ready();

  fireEvent.click(screen.getByTestId('description-editor-save'));

  await waitFor(() => expect(names()).toEqual(['home']));
  expect(held.edit).not.toHaveBeenCalled();
});

it('a refused save stays on the page with the error and the text, and asks before a later Cancel', async () => {
  held.edit.mockRejectedValueOnce(new Error('disk full'));
  mount();
  await ready();
  type('Precious words');

  fireEvent.click(screen.getByTestId('description-editor-save'));

  expect((await screen.findByTestId('description-editor-error')).textContent).toContain(words.saveFailed);
  expect(names()).toEqual(['home', 'descriptionEditor']);
  expect((screen.getByTestId('rich') as HTMLTextAreaElement).value).toBe('Precious words');

  fireEvent.click(screen.getByTestId('description-editor-cancel'));
  await waitFor(() => expect(held.alert).toHaveBeenCalledOnce());
  expect(names()).toEqual(['home', 'descriptionEditor']);
});

it('the banner: shown when the workspace has somebody else and the board is not the reader\'s own', async () => {
  held.people = [{ id: 1, name: 'Me', initials: 'M' }, { id: 2, name: 'Ada', initials: 'A' }];
  mount();

  expect((await screen.findByTestId('description-editor-shared')).textContent).toContain(words.page.shared);
});

/**
 * Owner bug (8eef9d32): the description's @-mention list offered every
 * workspace member. `storedPeople(db, tenantId, spaceId)` narrows the OFFER
 * to the task's home board (`task.card.spaceId`); a colleague off it keeps a
 * NAME (`onBoard: false`, never dropped outright) for an existing mention.
 */
it('narrows @-mention offers to the task\'s home board, keeping an off-board colleague\'s name', async () => {
  held.people = [{ id: 1, name: 'Me', initials: 'M' }, { id: 2, name: 'Ada', initials: 'A' }];
  held.boardPeople = [{ id: 1, name: 'Me', initials: 'M' }];
  mount();
  await ready();

  expect(held.rich!.people).toEqual([
    { id: 1, name: 'Me', initials: 'M', onBoard: true },
    { id: 2, name: 'Ada', initials: 'A', onBoard: false },
  ]);
});

it('no banner on the reader\'s personal board, even in a busy workspace', async () => {
  held.people = [{ id: 1, name: 'Me', initials: 'M' }, { id: 2, name: 'Ada', initials: 'A' }];
  held.personal = 1;
  mount();
  await ready();

  expect(screen.queryByTestId('description-editor-shared')).toBeNull();
});

it('no banner when nobody else is in the workspace', async () => {
  mount();
  await ready();

  expect(screen.queryByTestId('description-editor-shared')).toBeNull();
});

it('the native bar\'s presses reach the box; hide-keyboard blurs it and saves nothing', async () => {
  mount();
  await ready();

  fireEvent.click(screen.getByTestId('editor-toolbar-bold'));
  expect(held.command).toHaveBeenCalledWith('bold');
  fireEvent.click(screen.getByTestId('editor-toolbar-hide-keyboard'));
  expect(held.blur).toHaveBeenCalledOnce();
  expect(held.edit).not.toHaveBeenCalled();

  act(() => held.rich!.onActive(['italic']));
  expect(screen.getByTestId('editor-toolbar-italic').getAttribute('aria-selected')).toBe('true');
});

it('below the WebView floor: a plain field on the stored text, saved the same way', async () => {
  held.floor = true;
  mount();
  const plain = await screen.findByTestId('description-editor-plain');

  expect((plain as HTMLTextAreaElement).value).toBe('Old **words**');
  fireEvent.change(plain, { target: { value: 'Plain edit' } });
  fireEvent.click(screen.getByTestId('description-editor-save'));

  await waitFor(() => expect(held.edit).toHaveBeenCalledOnce());
  expect(held.edit.mock.calls[0].slice(3)).toEqual([{ description: 'Plain edit' }, undefined, { description: 'Old **words**' }]);
});

it('the banner: a task also on a team board shows it, though its home board is the reader\'s own', async () => {
  held.people = [{ id: 1, name: 'Me', initials: 'M' }, { id: 2, name: 'Ada', initials: 'A' }];
  held.personal = 1;
  held.boards = { 9: 0 };
  held.task = { ...held.task!, links: [{ spaceId: 3 }, { spaceId: 9 }] };
  mount();

  expect(await screen.findByTestId('description-editor-shared')).toBeTruthy();
});

it('the banner: assigned to somebody else, even when the store holds nobody else\'s name', async () => {
  held.task = { ...held.task!, card: { spaceId: 3, assignedTo: 2 } };
  mount();

  expect(await screen.findByTestId('description-editor-shared')).toBeTruthy();
});

it('a remote delete keeps the box and the text, and Save stays live', async () => {
  mount();
  await ready();
  type('Words typed before the pull');

  held.task = null;
  await act(async () => { held.reread(); });

  expect((screen.getByTestId('rich') as HTMLTextAreaElement).value).toBe('Words typed before the pull');
  expect(screen.getByTestId('description-editor-save').getAttribute('aria-disabled')).not.toBe('true');
  fireEvent.click(screen.getByTestId('description-editor-save'));
  await waitFor(() => expect(held.edit).toHaveBeenCalledOnce());
  expect(held.edit.mock.calls[0].slice(1, 4)).toEqual([7, 42, { description: 'Words typed before the pull' }]);
});

for (const [how, edit] of [
  ['a typed change', () => type('New words')],
  ['a change only the flush carried (the last input still read as the baseline)', () => { held.flushed = 'Old **words** and one key'; }],
] as const) {
  it(`a removal while Save is in flight is swallowed: no "Discard?", and the save lands and closes — ${how}`, async () => {
    let land!: (value: { seq: number }) => void;
    held.edit.mockImplementationOnce(() => new Promise((resolve) => { land = resolve; }));
    mount();
    await ready();
    edit();

    fireEvent.click(screen.getByTestId('description-editor-save'));
    await waitFor(() => expect(held.edit).toHaveBeenCalledOnce());
    act(() => { navRef.current.dispatch(CommonActions.goBack()); });

    expect(held.alert).not.toHaveBeenCalled();
    expect(names()).toEqual(['home', 'descriptionEditor']);
    await act(async () => { land({ seq: 1 }); });
    await waitFor(() => expect(names()).toEqual(['home']));
    expect(held.alert).not.toHaveBeenCalled();
  });
}

it('a reader who may not edit gets no box: the page closes itself and writes nothing', async () => {
  held.task = { ...held.task!, canEdit: false };
  mount();

  await waitFor(() => expect(names()).toEqual(['home']));
  expect(held.rich).toBeNull();
  expect(held.edit).not.toHaveBeenCalled();
});

it('highlight and the sub-task are on the native bar; a sub-task is the selection verbatim, under this task, parsed', async () => {
  mount();
  await ready();

  fireEvent.click(screen.getByTestId('editor-toolbar-highlight'));
  fireEvent.click(screen.getByTestId('editor-toolbar-subtask'));
  expect(held.command.mock.calls.map(([what]) => what)).toEqual(['highlight', 'subtask']);

  await act(async () => { held.rich!.onSubtask('Call  the *printer*'); });
  expect(held.create).toHaveBeenCalledOnce();
  expect(held.create.mock.calls[0].slice(1, 3)).toEqual([7, {
    title: 'Call  the *printer*', spaceId: 3, parentTaskId: 42, parsed: true, due_date: null, due_time: null, duration_minutes: null, priority: null,
  }]);
  expect(held.touch).toHaveBeenCalled();
});

it('Cancel\'s alert ends a pending focus retry first (the box is blurred)', async () => {
  mount();
  await ready();
  type('New words');

  fireEvent.click(screen.getByTestId('description-editor-cancel'));

  await waitFor(() => expect(held.alert).toHaveBeenCalledOnce());
  expect(held.blur).toHaveBeenCalledOnce();
});

it('Android: hide-keyboard also dismisses the keyboard; iOS leaves it to the blur', async () => {
  mount();
  await ready();
  fireEvent.click(screen.getByTestId('editor-toolbar-hide-keyboard'));
  expect(held.dismiss).not.toHaveBeenCalled();

  held.os = 'android';
  fireEvent.click(screen.getByTestId('editor-toolbar-hide-keyboard'));
  expect(held.dismiss).toHaveBeenCalledOnce();
  expect(held.blur).toHaveBeenCalledTimes(2);
});

it('joins the live channel only for a reader known to may edit, naming the board\'s people only', async () => {
  held.people = [{ id: 1, name: 'Me', initials: 'M' }, { id: 2, name: 'Ada', initials: 'A' }];
  held.boardPeople = [{ id: 1, name: 'Me', initials: 'M' }];
  held.task = { ...held.task!, canEdit: null };
  mount();
  await ready();
  expect(held.liveAt).toBeNull();
  cleanup();

  held.task = { ...held.task!, canEdit: true };
  mount();
  await waitFor(() => expect(held.liveAt).toEqual({ spaceId: 3, taskId: 42 }));
  expect((held.livePeople as Array<{ id: number }>).map((one) => one.id)).toEqual([1]);
});

it('whispers editing when the words change, not for the box\'s own blur or a seed', async () => {
  held.task = { ...held.task!, canEdit: true };
  mount();
  await ready();

  held.rich!.onInput('Old **words**');
  expect(held.live.say).not.toHaveBeenCalled();
  type('Old **words** and more');
  expect(held.live.say).toHaveBeenCalledWith('editing');
  expect(held.live.say).not.toHaveBeenCalledWith('typing');
});

it('shows the editing line of another editor at the top of the page', async () => {
  held.task = { ...held.task!, canEdit: true };
  held.live = { ...held.live, editingLine: 'Ada is editing the description…' };
  mount();
  await ready();

  expect(screen.getByTestId('description-editor-live').textContent).toBe('Ada is editing the description…');
});
