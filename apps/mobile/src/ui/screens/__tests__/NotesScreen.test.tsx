// @vitest-environment jsdom
/**
 * The Notes screen (`dev-docs/2026-09-30-phone-notes-interactions.md`): the
 * header's ⋯, the row menu and swipes, select mode and its bulk bar, folders,
 * the published-folder confirm and the drag's reorder. Rows are captured as
 * `NoteSwipeRow` props — its own suite drives the swipes themselves.
 */
import React from 'react';
import { Platform } from 'react-native';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { bulkBar, bulkOutcome, mineLabels } from '@piju/ui/mine-labels';
import { OnlineError } from '@piju/core/wire/online';

type Options = Record<string, any>;
type Button = { text: string; style?: string; onPress?: () => void };

const held = vi.hoisted(() => ({
  create: vi.fn(async (..._args: unknown[]) => ({ seq: 1, collapsedInto: null, mintedLocalId: null, clientToken: 'tok' })),
  edit: vi.fn(async (..._args: unknown[]) => ({})),
  pin: vi.fn(async (..._args: unknown[]) => ({})),
  del: vi.fn(async (..._args: unknown[]) => ({})),
  post: vi.fn(async (..._args: unknown[]) => ({ success: true }) as Record<string, unknown>),
  dismiss: undefined as (() => void) | undefined,
  alert: vi.fn((_title: string, _body?: string, _buttons?: Button[], _opts?: unknown) => {}),
  touch: vi.fn(),
  view: { count: 0, groups: [], folders: [] } as { count: number; groups: unknown[]; folders?: unknown[] },
  boardRow: { name: 'Gala', workspaceName: null } as null | { name: string; workspaceName: string | null },
  boardCanEdit: true as boolean | null,
  spanView: { count: 0, rows: [], editableBoards: [], anchor: null } as {
    count: number; rows: unknown[]; editableBoards: { tenantId: number; spaceId: number; boardLabel: string }[]; anchor: unknown;
  },
  spanFolders: [] as unknown[],
  templates: [] as unknown[],
  rows: {} as Record<string, any>,
  menu: null as null | { groups: { items: { key: string; onPress: () => void }[] }[] },
  pressables: {} as Record<string, any>,
  drag: null as null | Record<string, any>,
  choiceOpen: vi.fn((_props: { title: string; choices: { value: string; label: string }[]; chosen?: string; onChoose: (value: string) => void; onClose: () => void }) => true),
  pick: vi.fn(async () => ({ uri: 'file:///rota.md', name: 'rota.md', type: 'text/markdown', size: 20 }) as unknown),
  importNote: vi.fn(async (..._args: unknown[]) => ({ said: 'One note imported', id: 900 })),
  notice: vi.fn(),
  syncAfter: vi.fn(async () => {}),
  offline: false,
  options: {} as Options,
  parentOptions: {} as Options,
  listeners: {} as Record<string, (event: any) => void>,
  nav: null as unknown,
  /** `readDisplay`/`writeDisplay`'s marks, keyed by screen. */
  display: {} as Record<string, Record<string, unknown>>,
}));

held.nav = {
  setOptions: (next: Options) => { held.options = { ...held.options, ...next }; },
  getParent: () => ({ setOptions: (next: Options) => { held.parentOptions = { ...held.parentOptions, ...next }; } }),
  addListener: (name: string, fn: (event: any) => void) => { held.listeners[name] = fn; return () => { if (held.listeners[name] === fn) delete held.listeners[name]; }; },
};

vi.mock('react-native', async () => {
  const web = await import('react-native-web' as string);
  const base = { ...web, ...await import('@piju/ui') };

  return {
    ...base,
    View: (props: any) => { if (props.testID) held.pressables[props.testID] = props; return <base.View {...props} />; },
    Animated: web.Animated,
    Alert: { alert: held.alert },
    Pressable: (props: any) => { if (props.testID) held.pressables[props.testID] = props; return <web.Pressable {...props} />; },
    Modal: ({ children, visible = true, onDismiss }: { children: React.ReactNode; visible?: boolean; onDismiss?: () => void }) => {
      held.dismiss = onDismiss;

      return visible ? <div data-testid="modal">{children}</div> : null;
    },
    TextInput: ({ value, defaultValue, onChangeText, testID, placeholder, onSubmitEditing }: { value?: string; defaultValue?: string; onChangeText: (value: string) => void; testID: string; placeholder?: string; onSubmitEditing?: (event: { nativeEvent: { text: string } }) => void }) =>
      <input data-testid={testID} placeholder={placeholder} value={value} defaultValue={defaultValue} onChange={(e) => onChangeText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') onSubmitEditing?.({ nativeEvent: { text: (e.target as HTMLInputElement).value } }); }} />,
  };
});
vi.mock('@react-navigation/native', () => ({ useNavigation: () => held.nav, createNavigationContainerRef: () => ({}) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../../sheets/host', () => ({ useSheet: () => held.choiceOpen }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: {} }));
vi.mock('../../theme', () => ({ colour: {}, radius: {}, space: {}, text: {}, themed: () => ({}) }));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 0, Chrome: ({ children }: { children: React.ReactNode }) => <nav>{children}</nav> }));
vi.mock('../../nav', () => ({
  CATALOGUE: { notes: { label: () => 'Notes' } },
  readDisplay: async (_db: unknown, screen: string) => held.display[screen] ?? null,
  writeDisplay: async (_db: unknown, screen: string, state: Record<string, unknown>) => { held.display[screen] = state; },
}));
vi.mock('../../platform', () => ({ deviceRandomBytes: 'random' }));
vi.mock('../../attach', () => ({ pickDocument: held.pick, importNote: held.importNote }));
vi.mock('../../parts', () => ({ useNotice: () => held.notice }));
vi.mock('@piju/core/actions/write', () => ({ createNote: held.create, editNote: held.edit, pinNote: held.pin, deleteNote: held.del }));
vi.mock('@piju/core/wire/online', async (original) => ({ ...(await original<object>()), post: held.post }));
vi.mock('@piju/core/wire/batch', () => ({ mintIdempotencyKey: () => 'key' }));
vi.mock('../SpaceCreateScreen', async (original) => ({ refusal: (await original<typeof import('../SpaceCreateScreen')>()).refusal }));
vi.mock('@expo/ui/swift-ui', () => ({
  Host: () => null, Menu: () => null, Section: () => null, Button: () => null, Toggle: () => null, Text: () => null, Image: () => null,
}));
vi.mock('@expo/ui/swift-ui/modifiers', () => {
  const mod = (m: string) => (v?: unknown) => ({ m, v });

  return { accessibilityLabel: mod('a11y'), buttonStyle: mod('buttonStyle'), disabled: mod('disabled'), frame: mod('frame'), menuIndicator: mod('menuIndicator'), menuOrder: mod('menuOrder'), menuStyle: mod('menuStyle'), glassEffect: mod('glassEffect') };
});
vi.mock('../../MoreMenu', async () => {
  const real = await vi.importActual<typeof import('../../MoreMenu')>('../../MoreMenu');

  return {
  MoreMenu: () => null,
  HoldMenu: ({ children }: { children: React.ReactElement }) => children,
  headerMenu: (groups: unknown, label: string) => ({ type: 'menu', groups, label }),
  // Real: it is `{}` off iOS by itself, and the iOS round-trip test reads it.
  selectHeaderItems: real.selectHeaderItems,
  };
});
vi.mock('../../TaskHold', () => ({ NATIVE_HOLD: false }));
vi.mock('../../BulkToolbar', () => ({
  ToolButton: ({ label, disabled, onPress, testID }: { label: string; disabled: boolean; onPress: () => void; testID: string }) =>
    <button data-testid={testID} disabled={disabled} onClick={() => onPress()}>{label}</button>,
}));
vi.mock('../../sheets/ContextMenu', () => ({
  CORNER: { x: 0, y: 0 },
  pointOf: () => ({ x: 1, y: 2 }),
  ContextMenu: (props: typeof held.menu) => { held.menu = props; return null; },
}));
vi.mock('../../dragReorder', () => ({
  DropArea: ({ children }: { children: React.ReactNode }) => <section data-testid="drop-area">{children}</section>,
  useDragReorder: (args: Record<string, any>) => {
    held.drag = args;

    return {
      handlers: {}, scroll: {}, zone: {},
      head: (lane: string) => ({ testID: `drag-head:${lane}` }),
      row: (id: string) => ({ testID: `drag-row:${id}` }),
      hold: () => ({}),
      press: (_id: string, open: (at?: unknown) => void) => ({ onLongPress: open }),
      arrange: (_lane: string, fallback: unknown[]) => [...fallback],
    };
  },
}));
vi.mock('../../NoteSwipeRow', () => ({
  NoteSwipeRow: (props: { note: { tenantId: number; id: number; title: string } }) => {
    held.rows[`${props.note.tenantId}:${props.note.id}`] = props;

    return <div data-testid={`note-${props.note.tenantId}:${props.note.id}`}>{props.note.title}</div>;
  },
}));
vi.mock('../../state', () => ({
  useApp: () => ({
    db: { get: async (_sql: string, params: unknown[]) => (params[1] === 900 ? { title: 'The rota' } : null) },
    locale: 'en', touch: held.touch, manyWorkspaces: false, offline: held.offline, syncAfter: held.syncAfter, transport: 'T',
  }),
  useView: (read: (app: unknown) => Promise<unknown>) => {
    const source = read.toString();

    if (source.includes('noteFoldersFor')) return held.spanFolders;
    if (source.includes('noteTemplates')) return held.templates;
    if (source.includes('allNotes')) return held.spanView;
    if (source.includes('canEditBoard')) return held.boardCanEdit;

    return source.includes('boardNotes') ? held.view : held.boardRow;
  },
}));

import { NotesScreen } from '../NotesScreen';

const en = surfaceLabels('en');
const phone = mobileLabels('en');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  held.post.mockImplementation(async () => ({ success: true }));
  held.syncAfter.mockImplementation(async () => {});
  held.spanView = { count: 0, rows: [], editableBoards: [], anchor: null };
  held.spanFolders = [];
  held.templates = [];
  held.boardCanEdit = true;
  held.view = { count: 0, groups: [], folders: [] };
  held.offline = false;
  held.rows = {};
  held.menu = null;
  held.pressables = {};
  held.drag = null;
  held.options = {};
  held.parentOptions = {};
  held.listeners = {};
  held.display = {};
});

const note = (id: number, title: string, extra: Record<string, unknown> = {}) => ({
  tenantId: 7, id, title, preview: null, pinned: false, updatedAt: null, folderId: null, folderName: null, ...extra,
});

/**
 * Unfiled: a pinned note, an unsynced one and a plain one; "Plans" holds two;
 * "Public" is published and empty.
 */
const board = () => {
  held.view = {
    count: 5,
    folders: [{ id: 7, name: 'Plans', published: false }, { id: 9, name: 'Public', published: true }],
    groups: [
      { folderId: null, name: null, notes: [note(1, 'Pinned', { pinned: true }), note(-3, 'Unsent'), note(2, 'Loose')] },
      { folderId: 7, name: 'Plans', notes: [note(4, 'Four', { folderId: 7 }), note(5, 'Five', { folderId: 7 })] },
      { folderId: 9, name: 'Public', notes: [] },
    ],
  };
};

/** The ⋯'s items, as the header would draw them. */
const menuItems = (): { key: string; onPress: () => void }[] => held.options.headerRight?.().props.groups[0].items ?? [];
const pressMenu = (key: string) => act(() => menuItems().find((one) => one.key === key)!.onPress());
const rowMenu = (key: string) => {
  act(() => held.rows[key].onLongPress({ x: 1, y: 2 }));

  return held.menu!.groups[0].items;
};
const menuPick = (row: string, key: string) => {
  const items = rowMenu(row);

  act(() => items.find((one) => one.key === key)!.onPress());
};
const lastButtons = (): Button[] => held.alert.mock.calls.at(-1)![2]!;
const press = (label: string) => act(() => lastButtons().find((one) => one.text === label)!.onPress!());
const choose = (value: string) => act(() => held.choiceOpen.mock.calls.at(-1)![0].onChoose(value));
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

// The header's ⋯ (owner decision 1).

it('the ⋯ holds New note, Import, New folder and Select; the body has no "+" or Import', () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  expect(menuItems().map((one) => one.key)).toEqual(['new', 'template', 'import', 'folder', 'order', 'select']);
  expect(held.options.title).toBe('Gala');
  expect(screen.queryByTestId('notes-screen-add')).toBeNull();
  expect(screen.queryByTestId('notes-screen-import')).toBeNull();
});

it('offline, Import and New folder leave the ⋯; spanning, New folder is never there', () => {
  board();
  held.offline = true;
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  expect(menuItems().map((one) => one.key)).toEqual(['new', 'template', 'order', 'select']);
  cleanup();

  held.offline = false;
  held.spanView = { count: 1, anchor: null, editableBoards: [{ tenantId: 7, spaceId: 1, boardLabel: 'Gala' }],
    rows: [{ ...note(2, 'Loose'), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: null }] };
  render(<NotesScreen tenantId={null} onOpen={vi.fn()} />);
  expect(menuItems().map((one) => one.key)).toEqual(['new', 'template', 'import', 'select']);
  expect(held.options.title).toBe('Notes');
});

it('nothing editable and offline: no ⋯ at all', () => {
  held.offline = true;
  held.spanView = { count: 1, anchor: null, editableBoards: [],
    rows: [{ ...note(2, 'Read only'), spaceId: 1, boardLabel: 'Gala', canEdit: false, pinnedAt: null }] };
  render(<NotesScreen tenantId={null} onOpen={vi.fn()} />);

  expect('headerRight' in held.options && held.options.headerRight).toBeUndefined();
  expect(held.options.unstable_headerRightItems).toBeUndefined();
});

it('a board the reader cannot edit offers neither New note nor Import — only the order', () => {
  board();
  held.boardCanEdit = false;
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  expect(menuItems().map((one) => one.key)).toEqual(['order']);
});

// The order (`TaskNoteSort`): one choice per board, a device mark.

it('Order lists the seven orders with Arranged ticked; a named one re-sorts each shelf behind its pins, turns the drag off, and is kept for the board', async () => {
  board();
  const drawn = () => screen.getAllByTestId(/^note-7:/).map((one) => one.textContent);
  const view = render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  await flush();

  expect(drawn()).toEqual(['Pinned', 'Unsent', 'Loose', 'Four', 'Five']);
  expect(held.drag!.enabled).toBe(true);
  expect(menuItems().find((one) => one.key === 'order')).toMatchObject({ detail: phone.noteSortName('') });
  pressMenu('order');
  const asked = held.choiceOpen.mock.calls.at(-1)![0];

  expect(asked.title).toBe(phone.noteSort);
  expect(asked.chosen).toBe('manual');
  expect(asked.choices.map((one) => [one.value, one.label])).toEqual([
    ['manual', phone.noteSortName('')], ['name', phone.noteSortName('name')], ['name_desc', phone.noteSortName('name_desc')],
    ['added', phone.noteSortName('added')], ['oldest', phone.noteSortName('oldest')], ['edited', phone.noteSortName('edited')], ['author', phone.noteSortName('author')],
  ]);
  choose('name');

  expect(drawn()).toEqual(['Pinned', 'Loose', 'Unsent', 'Five', 'Four']);
  expect(held.drag!.enabled).toBe(false);
  expect(menuItems().find((one) => one.key === 'order')).toMatchObject({ detail: phone.noteSortName('name') });
  expect(held.display['notes:7:1']).toEqual({ sort: 'name' });

  // Opened again, the board remembers.
  view.unmount();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  await flush();
  expect(drawn()).toEqual(['Pinned', 'Loose', 'Unsent', 'Five', 'Four']);

  pressMenu('order');
  expect(held.choiceOpen.mock.calls.at(-1)![0].chosen).toBe('name');
  choose('manual');
  expect(drawn()).toEqual(['Pinned', 'Unsent', 'Loose', 'Four', 'Five']);
  expect(held.display['notes:7:1']).toEqual({ sort: '' });
});

it('under a span the order applies to the loose rows and is the tab\'s own mark', async () => {
  held.spanView = { count: 3, anchor: null, editableBoards: [{ tenantId: 7, spaceId: 1, boardLabel: 'Gala' }], rows: [
    { ...note(2, 'Loose'), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: null },
    { ...note(5, 'Alpha'), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: null },
    { ...note(1, 'Zed', { pinned: true }), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: '2026-10-01T00:00:00Z' },
  ] };
  held.display['notes:span'] = { sort: 'name' };
  render(<NotesScreen tenantId={null} onOpen={vi.fn()} />);
  await flush();

  expect(screen.getAllByTestId(/^note-7:/).map((one) => one.textContent)).toEqual(['Zed', 'Alpha', 'Loose']);
  expect(menuItems().find((one) => one.key === 'order')).toMatchObject({ detail: phone.noteSortName('name') });
});

// New note (D21): a title only, then the note opens.

it('New note opens a title-only draft, and Cancel drops it', () => {
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  pressMenu('new');
  expect(screen.getByTestId('notes-screen-draft-title').getAttribute('placeholder')).toBe(en.notes.titleLabel);

  fireEvent.click(screen.getByTestId('notes-screen-draft-cancel'));
  expect(screen.queryByTestId('notes-screen-draft-title')).toBeNull();
  expect(held.create).not.toHaveBeenCalled();
});

it('Save sends note.create with the typed title and this board, then opens the new note', async () => {
  const onOpen = vi.fn();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={onOpen} />);

  pressMenu('new');
  fireEvent.change(screen.getByTestId('notes-screen-draft-title'), { target: { value: 'Packing list' } });
  await act(async () => fireEvent.click(screen.getByTestId('notes-screen-draft-create')));

  expect(held.create).toHaveBeenCalledExactlyOnceWith(expect.anything(), 7, { spaceId: 1, title: 'Packing list' }, expect.any(Number), 'random');
  expect(held.touch).toHaveBeenCalledOnce();
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tenantId: 7, id: -1, title: 'Packing list' }));
  expect(screen.queryByTestId('notes-screen-draft-title')).toBeNull();
});

it('the title box owns its text: typing redraws no row, and Return saves what the field holds', async () => {
  board();
  const onOpen = vi.fn();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={onOpen} />);
  pressMenu('new');
  held.rows = {};

  const field = screen.getByTestId('notes-screen-draft-title') as HTMLInputElement;
  fireEvent.change(field, { target: { value: 'Open t' } });
  expect(held.rows).toEqual({});

  // The native field got ahead of the last change JS heard (fast typing on iOS).
  field.value = 'Open test';
  await act(async () => fireEvent.keyDown(field, { key: 'Enter' }));

  expect(held.create).toHaveBeenCalledExactlyOnceWith(expect.anything(), 7, { spaceId: 1, title: 'Open test' }, expect.any(Number), 'random');
});

it('on iOS the new note opens only once the title box has dismissed, then once', async () => {
  const onOpen = vi.fn();
  const was = Platform.OS;

  Platform.OS = 'ios';
  try {
    render(<NotesScreen tenantId={7} spaceId={1} onOpen={onOpen} />);
    pressMenu('new');
    fireEvent.change(screen.getByTestId('notes-screen-draft-title'), { target: { value: 'Packing list' } });
    await act(async () => fireEvent.click(screen.getByTestId('notes-screen-draft-create')));

    expect(onOpen).not.toHaveBeenCalled();
    act(() => held.dismiss?.());
    act(() => held.dismiss?.());
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: -1, title: 'Packing list' }));
  } finally {
    Platform.OS = was;
  }
});

it('never creates a blank note — Save stays disabled with nothing typed', () => {
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  pressMenu('new');
  fireEvent.click(screen.getByTestId('notes-screen-draft-create'));

  expect(held.create).not.toHaveBeenCalled();
});

it('a board-mode row carries this board\'s own canEdit through onOpen — the same fact a search hit gets', () => {
  board();
  held.boardCanEdit = false;
  const onOpen = vi.fn();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={onOpen} />);

  held.rows['7:2'].onOpen();

  expect(onOpen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Loose', canEdit: false }));
});

it('one editable board under a span is no picker at all — New note drafts straight onto it', async () => {
  held.spanView = { count: 0, rows: [], editableBoards: [{ tenantId: 7, spaceId: 1, boardLabel: 'Gala · Marketing' }], anchor: null };
  const onOpen = vi.fn();
  render(<NotesScreen tenantId={null} onOpen={onOpen} />);

  pressMenu('new');
  expect(screen.queryByTestId('notes-screen-spaces-rows')).toBeNull();
  fireEvent.change(screen.getByTestId('notes-screen-draft-title'), { target: { value: 'Packing list' } });
  await act(async () => fireEvent.click(screen.getByTestId('notes-screen-draft-create')));

  expect(held.create).toHaveBeenCalledExactlyOnceWith(expect.anything(), 7, { spaceId: 1, title: 'Packing list' }, expect.any(Number), 'random');
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tenantId: 7, id: -1, title: 'Packing list' }));
});

const SPACES = [
  { tenantId: 7, spaceId: 1, boardLabel: 'Gala · Marketing', name: 'Marketing', workspace: 'Gala', personal: false },
  { tenantId: 8, spaceId: 2, boardLabel: 'North · Roadmap', name: 'Roadmap', workspace: 'North', personal: false },
  { tenantId: 7, spaceId: 3, boardLabel: 'Gala · Personal', name: 'Personal', workspace: 'Gala', personal: true },
];
const rowId = (id: string) => `notes-screen-spaces-row-${id}`;

it('several editable boards under a span ask which one: personal first, no workspace, then a heading per workspace', async () => {
  held.spanView = { count: 0, rows: [], anchor: null, editableBoards: SPACES };
  const onOpen = vi.fn();
  render(<NotesScreen tenantId={null} onOpen={onOpen} />);

  pressMenu('new');
  expect(screen.getByText(en.notes.pickSpace)).toBeTruthy();
  expect(screen.queryByTestId('notes-screen-draft-title')).toBeNull();

  const order = [...screen.getByTestId('notes-screen-spaces-rows').querySelectorAll('[data-testid]')].map((el) => el.textContent);
  expect(order).toEqual(['Personal', 'Gala', 'Marketing', 'North', 'Roadmap'].map((word) => expect.stringContaining(word)));
  expect(screen.queryByText('Gala · Personal')).toBeNull();
  expect(screen.queryByTestId('notes-screen-spaces-group-personal')).toBeNull();
  expect(screen.getByTestId('notes-screen-spaces-group-7').textContent).toBe('Gala');
  expect(screen.getByTestId('notes-screen-spaces-group-8').textContent).toBe('North');

  fireEvent.click(screen.getByTestId(rowId('8:2')));
  expect(screen.queryByTestId('notes-screen-spaces-rows')).toBeNull();
  fireEvent.change(screen.getByTestId('notes-screen-draft-title'), { target: { value: 'Q4 bets' } });
  await act(async () => fireEvent.click(screen.getByTestId('notes-screen-draft-create')));

  expect(held.create).toHaveBeenCalledExactlyOnceWith(expect.anything(), 8, { spaceId: 2, title: 'Q4 bets' }, expect.any(Number), 'random');
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tenantId: 8, id: -1, title: 'Q4 bets' }));
});

it('on iOS the title box waits for the space chooser to leave before it appears', () => {
  held.spanView = {
    count: 0, rows: [], anchor: null,
    editableBoards: SPACES,
  };
  const was = Platform.OS;

  Platform.OS = 'ios';
  vi.useFakeTimers();
  try {
    render(<NotesScreen tenantId={null} onOpen={vi.fn()} />);
    pressMenu('new');
    fireEvent.click(screen.getByTestId(rowId('8:2')));

    expect(screen.queryByTestId('notes-screen-draft-title')).toBeNull();
    act(() => { vi.advanceTimersByTime(600); });
    expect(screen.getByTestId('notes-screen-draft-title')).toBeTruthy();
  } finally {
    vi.useRealTimers();
    Platform.OS = was;
  }
});

it('Import sends the picked file to this board, says the server\'s sentence, and opens the note once synced', async () => {
  const onOpen = vi.fn();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={onOpen} />);

  await act(async () => { menuItems().find((one) => one.key === 'import')!.onPress(); });

  expect(held.importNote).toHaveBeenCalledWith(expect.anything(), 1, expect.objectContaining({ name: 'rota.md' }), 'Could not save');
  expect(held.notice).toHaveBeenCalledWith('One note imported');
  expect(held.syncAfter).toHaveBeenCalled();
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 7, id: 900, title: 'The rota' }));
});

// Select mode's header (§8 item 2): the round trip restores everything.

it('Select from the ⋯ turns the header into "N selected", hides the tab bar, and Done puts all of it back', () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  pressMenu('select');
  expect(held.options.title).toBe(`0 ${bulkBar('en', false).selectedWord}`);
  expect(held.options.headerLeft).toBeTypeOf('function');
  expect(held.options.unstable_headerRightItems).toBeUndefined();
  expect(held.parentOptions.tabBarStyle).toEqual({ display: 'none' });

  act(() => held.options.headerRight().props.onPress());
  expect(held.options.title).toBe('Gala');
  expect(held.options.headerLeft).toBeUndefined();
  expect(menuItems().map((one) => one.key)).toEqual(['new', 'template', 'import', 'folder', 'order', 'select']);
  expect(held.parentOptions.tabBarStyle).toBeUndefined();

  // A tab switch mid-select brings the bar back too.
  pressMenu('select');
  expect(held.parentOptions.tabBarStyle).toEqual({ display: 'none' });
  act(() => held.listeners.blur({}));
  expect(held.parentOptions.tabBarStyle).toBeUndefined();

  // Back on the screen, still selecting: hidden again, or the bulk bar sits over it.
  act(() => held.listeners.focus({}));
  expect(held.parentOptions.tabBarStyle).toEqual({ display: 'none' });
});

/** iOS: select mode's native header items are set, and Done resets them — nothing else clears `unstable_headerLeftItems`. */
it('on iOS, Done drops the native Select all item from the header', () => {
  const was = Platform.OS;

  Platform.OS = 'ios';
  try {
    board();
    render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

    pressMenu('select');
    const left = (held.options as any).unstable_headerLeftItems();
    expect(left).toHaveLength(1);
    expect(left[0].type).toBe('button');

    act(() => (held.options as any).unstable_headerRightItems()[0].onPress());
    expect((held.options as any).unstable_headerLeftItems).toBeUndefined();
  } finally {
    Platform.OS = was;
  }
});

it('a back gesture while selecting leaves select mode, not the screen', () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  pressMenu('select');

  const event = { preventDefault: vi.fn() };
  act(() => held.listeners.beforeRemove(event));

  expect(event.preventDefault).toHaveBeenCalledOnce();
  expect(held.options.title).toBe('Gala');
});

// The row menu (owner decision 3) and the swipes (5).

it('the row menu reads Open, Pin, Move to…, Select, Delete — Unpin on a pinned note', () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  expect(rowMenu('7:2').map((one) => one.key)).toEqual(['open', 'pin', 'move', 'select', 'delete']);
  expect(rowMenu('7:1').map((one) => one.key)).toEqual(['open', 'unpin', 'move', 'select', 'delete']);
});

it('Pin from the menu pins; Move to… asks with Unfiled and the folders, the current group ticked', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  menuPick('7:2', 'pin');
  expect(held.pin).toHaveBeenCalledExactlyOnceWith(expect.anything(), 7, 2, true);

  menuPick('7:2', 'move');
  const asked = held.choiceOpen.mock.calls.at(-1)![0];
  expect(asked.choices.map((one) => one.label)).toEqual([en.notes.unfiled, 'Plans', 'Public', en.notes.folderNew]);
  expect(asked.chosen).toBe('none');

  choose('none');
  expect(held.edit).not.toHaveBeenCalled();
  choose('7');
  await flush();
  expect(held.edit).toHaveBeenCalledExactlyOnceWith(expect.anything(), 7, 2, { folderId: 7 });
});

it('a note on a folder the device never heard of is drawn — and ticked — as Unfiled', () => {
  held.view = {
    count: 1, folders: [{ id: 7, name: 'Plans', published: false }],
    groups: [{ folderId: null, name: null, notes: [note(2, 'Stray', { folderId: 99 })] }, { folderId: 7, name: 'Plans', notes: [] }],
  };
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  held.rows['7:2'].onMove();
  expect(held.choiceOpen.mock.calls.at(-1)![0].chosen).toBe('none');
});

it('Delete asks first, from the menu and from the swipe; only the confirm deletes', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  menuPick('7:2', 'delete');
  expect(held.alert.mock.calls[0][0]).toBe(en.notes.confirmDelete);
  expect(held.del).not.toHaveBeenCalled();
  press(taskDelete());
  await flush();
  expect(held.del).toHaveBeenCalledExactlyOnceWith(expect.anything(), 7, 2);

  act(() => held.rows['7:4'].onDelete());
  expect(held.alert).toHaveBeenCalledTimes(2);
  expect(held.del).toHaveBeenCalledOnce();
});

it('the swipes run the same writes: Pin and Unpin, Move through the picker', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  act(() => held.rows['7:2'].onPin(true));
  act(() => held.rows['7:1'].onPin(false));
  expect(held.pin.mock.calls.map((call) => call.slice(1))).toEqual([[7, 2, true], [7, 1, false]]);

  act(() => held.rows['7:4'].onMove());
  expect(held.choiceOpen.mock.calls.at(-1)![0].chosen).toBe('7');
  choose('none');
  await flush();
  expect(held.edit).toHaveBeenCalledExactlyOnceWith(expect.anything(), 7, 4, { folderId: null });
});

it('a board with no folders still offers Move: New folder names one, and the note is filed into it', async () => {
  held.view = { count: 1, folders: [], groups: [{ folderId: null, name: null, notes: [note(2, 'Only')] }] };
  held.post.mockImplementation(async () => ({ success: true, folder_id: 31 }));
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  expect(rowMenu('7:2').map((one) => one.key)).toEqual(['open', 'pin', 'move', 'select', 'delete']);
  act(() => held.rows['7:2'].onMove());
  expect(held.choiceOpen.mock.calls.at(-1)![0].choices.map((one: { value: string }) => one.value)).toEqual(['none', 'new']);

  choose('new');
  expect(screen.getByTestId('notes-screen-draft-title').getAttribute('placeholder')).toBe(en.notes.folderName);
  fireEvent.change(screen.getByTestId('notes-screen-draft-title'), { target: { value: 'Ideas' } });
  fireEvent.click(screen.getByTestId('notes-screen-draft-create'));
  await flush();

  expect(held.post).toHaveBeenCalledExactlyOnceWith('T', 7, 'spaces/1/notes/folders', { name: 'Ideas' }, 'key');
  expect(held.edit).toHaveBeenCalledExactlyOnceWith(expect.anything(), 7, 2, { folderId: 31 });
});

// Published folders (owner decision 9, D7).

it('Move into a published folder asks first: Cancel writes nothing, Move files it', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  act(() => held.rows['7:2'].onMove());
  choose('9');
  expect(held.alert.mock.calls.at(-1)![0]).toBe(en.notes.shareFolderConfirm);
  press(taskCancel());
  await flush();
  expect(held.edit).not.toHaveBeenCalled();

  act(() => held.rows['7:2'].onMove());
  choose('9');
  press(phone.swipeMove);
  await flush();
  expect(held.edit).toHaveBeenCalledExactlyOnceWith(expect.anything(), 7, 2, { folderId: 9 });
});

it('a bulk Move into a published folder asks once', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  menuPick('7:2', 'select');
  act(() => held.rows['7:4'].onToggleSelect());

  fireEvent.click(screen.getByTestId('notes-bulk-move'));
  choose('9');
  expect(held.alert).toHaveBeenCalledOnce();
  press(phone.swipeMove);
  await flush();

  expect(held.edit.mock.calls.map((call) => call.slice(1))).toEqual([[7, 2, { folderId: 9 }], [7, 4, { folderId: 9 }]]);
});

it('a drop into a published folder from another asks; a refusal rejects the drop with nothing posted', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  const dropped = held.drag!.onDrop({ id: '7:2', from: 'folder:none', to: 'folder:9', ids: ['7:2'], up: false });
  await flush();
  expect(held.alert.mock.calls.at(-1)![0]).toBe(en.notes.shareFolderConfirm);
  press(taskCancel());

  await expect(dropped).rejects.toThrow();
  expect(held.post).not.toHaveBeenCalled();
});

it('a confirmed drop into a published folder posts', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  const dropped = held.drag!.onDrop({ id: '7:2', from: 'folder:none', to: 'folder:9', ids: ['7:2'], up: false });
  await flush();
  press(phone.swipeMove);

  await expect(dropped).resolves.toBeUndefined();
  expect(held.post).toHaveBeenCalledExactlyOnceWith('T', 7, 'spaces/1/notes/reorder', { folder_id: 9, note_ids: [2] }, 'key');
});

it('a reorder inside a published folder does not ask', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  await act(async () => held.drag!.onDrop({ id: '7:6', from: 'folder:9', to: 'folder:9', ids: ['7:6', '7:8'], up: true }));

  expect(held.alert).not.toHaveBeenCalled();
  expect(held.post).toHaveBeenCalledOnce();
});

// Select mode and the bulk bar (owner decision 2).

it('Select all picks only the rows the reader may edit', () => {
  held.spanView = {
    count: 3, anchor: null, editableBoards: [{ tenantId: 7, spaceId: 1, boardLabel: 'Gala' }],
    rows: [
      { ...note(2, 'Mine'), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: null },
      { ...note(3, 'Theirs'), spaceId: 2, boardLabel: 'North', canEdit: false, pinnedAt: null },
      { ...note(4, 'Also mine'), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: null },
    ],
  };
  render(<NotesScreen tenantId={null} onOpen={vi.fn()} />);

  pressMenu('select');
  act(() => held.options.headerLeft().props.onPress());

  expect(held.options.title).toBe(`2 ${bulkBar('en', true).selectedWord}`);
  expect(held.rows['7:3'].onToggleSelect).toBeUndefined();
});

it('a folded folder\'s notes are out of Select all and the bulk bar, and a tick under the fold goes', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  menuPick('7:2', 'select');
  act(() => held.rows['7:4'].onToggleSelect());

  fireEvent.click(screen.getByTestId('notes-folder-folder:7'));
  expect(held.options.title).toBe(`1 ${bulkBar('en', false).selectedWord}`);
  // Unfolding does not bring the tick back: it went with the fold.
  fireEvent.click(screen.getByTestId('notes-folder-folder:7'));
  expect(held.rows['7:4'].selected).toBe(false);
  fireEvent.click(screen.getByTestId('notes-folder-folder:7'));
  act(() => held.options.headerLeft().props.onPress());
  expect(held.options.title).toBe(`3 ${bulkBar('en', true).selectedWord}`);

  fireEvent.click(screen.getByTestId('notes-bulk-delete'));
  press(taskDelete());
  await flush();
  expect(held.del.mock.calls.map((call) => call[2])).toEqual([1, -3, 2]);
});

it('bulk Pin pins each pick in reading order, then says how it went', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  act(() => held.rows['7:4'].onToggleSelect());
  menuPick('7:2', 'select');

  await act(async () => fireEvent.click(screen.getByTestId('notes-bulk-pin')));

  expect(held.pin.mock.calls.map((call) => call.slice(1))).toEqual([[7, 2, true], [7, 4, true]]);
  expect(held.notice).toHaveBeenCalledWith(bulkOutcome('en', 2, 0));
});

it('bulk Pin counts only the notes it changed', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  menuPick('7:1', 'select');
  act(() => held.rows['7:2'].onToggleSelect());

  await act(async () => fireEvent.click(screen.getByTestId('notes-bulk-pin')));

  expect(held.pin.mock.calls.map((call) => call.slice(1))).toEqual([[7, 2, true]]);
  expect(held.notice).toHaveBeenCalledWith(bulkOutcome('en', 1, 0));
});

it('bulk Move skips the notes already in the chosen group', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  menuPick('7:2', 'select');
  act(() => held.rows['7:4'].onToggleSelect());

  fireEvent.click(screen.getByTestId('notes-bulk-move'));
  choose('7');
  await flush();

  expect(held.edit.mock.calls.map((call) => call.slice(1))).toEqual([[7, 2, { folderId: 7 }]]);
  expect(held.notice).toHaveBeenCalledWith(bulkOutcome('en', 1, 0));
});

it('bulk Move into the published folder every pick already sits in asks nothing and writes nothing', async () => {
  board();
  (held.view.folders as { published: boolean }[])[0].published = true;
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  menuPick('7:4', 'select');
  act(() => held.rows['7:5'].onToggleSelect());

  fireEvent.click(screen.getByTestId('notes-bulk-move'));
  expect(held.choiceOpen.mock.calls.at(-1)![0].chosen).toBe('7');
  choose('7');
  await flush();

  expect(held.alert).not.toHaveBeenCalled();
  expect(held.edit).not.toHaveBeenCalled();
});

it('bulk Delete asks first, then deletes each pick', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  menuPick('7:2', 'select');
  act(() => held.rows['7:5'].onToggleSelect());

  fireEvent.click(screen.getByTestId('notes-bulk-delete'));
  expect(held.alert.mock.calls[0][0]).toBe(en.notes.confirmBulkDelete);
  expect(held.del).not.toHaveBeenCalled();
  press(taskDelete());
  await flush();

  expect(held.del.mock.calls.map((call) => call.slice(1))).toEqual([[7, 2], [7, 5]]);
  expect(held.notice).toHaveBeenCalledWith('2 deleted.');
});

it('under a span, bulk Move is off when the picks sit on different boards', () => {
  held.spanView = {
    count: 2, anchor: null, editableBoards: [],
    rows: [
      { ...note(2, 'One', { folderId: 5 }), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: null },
      { ...note(3, 'Two', { folderId: 6 }), spaceId: 2, boardLabel: 'North', canEdit: true, pinnedAt: null },
    ],
  };
  held.spanFolders = [
    { id: 5, tenantId: 7, spaceId: 1, name: 'A', published: false, boardLabel: 'Gala' },
    { id: 6, tenantId: 7, spaceId: 2, name: 'B', published: false, boardLabel: 'North' },
  ];
  render(<NotesScreen tenantId={null} onOpen={vi.fn()} />);
  pressMenu('select');

  act(() => held.rows['7:2'].onToggleSelect());
  expect((screen.getByTestId('notes-bulk-move') as HTMLButtonElement).disabled).toBe(false);
  act(() => held.rows['7:3'].onToggleSelect());
  expect((screen.getByTestId('notes-bulk-move') as HTMLButtonElement).disabled).toBe(true);
});

// Folders (owner decision 6): online bearer routes.

it('New folder posts the name, then syncs', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  pressMenu('folder');
  expect(screen.getByTestId('notes-screen-draft-title').getAttribute('placeholder')).toBe(en.notes.folderName);
  fireEvent.change(screen.getByTestId('notes-screen-draft-title'), { target: { value: 'Ideas' } });
  fireEvent.click(screen.getByTestId('notes-screen-draft-create'));
  await flush();

  expect(held.post).toHaveBeenCalledExactlyOnceWith('T', 7, 'spaces/1/notes/folders', { name: 'Ideas' }, 'key');
  expect(held.syncAfter).toHaveBeenCalledOnce();
});

it('Rename from the heading\'s menu posts the new name; a refusal says the server\'s own sentence', async () => {
  board();
  held.post.mockRejectedValueOnce(new OnlineError('The server answered 422.', 422, { errors: { name: ['A folder by that name exists.'] } }));
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  act(() => held.pressables['notes-folder-folder:7'].onLongPress({}));
  act(() => held.menu!.groups[0].items.find((one) => one.key === 'rename')!.onPress());
  expect((screen.getByTestId('notes-screen-draft-title') as HTMLInputElement).value).toBe('Plans');
  fireEvent.change(screen.getByTestId('notes-screen-draft-title'), { target: { value: 'Public' } });
  fireEvent.click(screen.getByTestId('notes-screen-draft-create'));
  await flush();

  expect(held.post).toHaveBeenCalledExactlyOnceWith('T', 7, 'notes/folders/7/update', { name: 'Public' }, 'key');
  expect(held.notice).toHaveBeenCalledWith('A folder by that name exists.');
  expect(held.syncAfter).not.toHaveBeenCalled();
});

it('Delete from the heading asks, then posts the delete', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  act(() => held.pressables['notes-folder-folder:7'].onAccessibilityAction({ nativeEvent: { actionName: 'delete' } }));
  expect(held.alert.mock.calls[0].slice(0, 2)).toEqual([en.notes.confirmFolderDelete, en.notes.folderDeleteCost]);
  expect(held.post).not.toHaveBeenCalled();
  press(taskDelete());
  await flush();

  expect(held.post).toHaveBeenCalledExactlyOnceWith('T', 7, 'notes/folders/7/delete', {}, 'key');
});

it('offline, a heading\'s Rename and Delete say it needs a connection and post nothing', () => {
  board();
  held.offline = true;
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  act(() => held.pressables['notes-folder-folder:7'].onAccessibilityAction({ nativeEvent: { actionName: 'rename' } }));
  act(() => held.pressables['notes-folder-folder:7'].onAccessibilityAction({ nativeEvent: { actionName: 'delete' } }));

  expect(held.notice.mock.calls).toEqual([[phone.needsConnection], [phone.needsConnection]]);
  expect(held.alert).not.toHaveBeenCalled();
  expect(screen.queryByTestId('notes-screen-draft-title')).toBeNull();
  expect(held.post).not.toHaveBeenCalled();
});

it('a board the reader cannot edit offers only Download on a heading', () => {
  board();
  held.boardCanEdit = false;
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  act(() => held.pressables['notes-folder-folder:7'].onLongPress({}));
  expect(held.menu!.groups[0].items.map((one) => one.key)).toEqual(['download']);
  expect(held.pressables['notes-folder-folder:7'].accessibilityActions.map((one: { name: string }) => one.name)).toEqual(['download']);
});

it('an empty folder says so; the unfiled heading appears only beside folders', () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  expect(screen.getByText(en.notes.folderEmpty)).toBeTruthy();
  expect(held.pressables['notes-folder-folder:none']).toBeDefined();
  cleanup();
  held.pressables = {};

  held.view = { count: 1, folders: [], groups: [{ folderId: null, name: null, notes: [note(2, 'Only')] }] };
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  expect(held.pressables['notes-folder-folder:none']).toBeUndefined();
});

// Drag (D1).

it('drag is on only for an editable board, online, not selecting — never spanning', () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  expect(held.drag!.enabled).toBe(true);
  pressMenu('select');
  expect(held.drag!.enabled).toBe(false);
  cleanup();

  held.offline = true;
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  expect(held.drag!.enabled).toBe(false);
  cleanup();

  held.offline = false;
  held.boardCanEdit = null;
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  expect(held.drag!.enabled).toBe(false);
  cleanup();

  held.boardCanEdit = true;
  render(<NotesScreen tenantId={null} onOpen={vi.fn()} />);
  expect(held.drag!.enabled).toBe(false);
});

it('once select mode ends, the drag\'s bottom edge no longer counts the bulk bar', () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  pressMenu('select');
  act(() => held.pressables['notes-bulk-bar'].onLayout({ nativeEvent: { layout: { height: 60 } } }));
  act(() => held.options.headerRight().props.onPress());

  expect(held.drag!.edgeBottom).toBe(0);
});

it('lanes are Unfiled then the folders; pinned and unsynced notes stay out; a folded lane is locked and empty', () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  expect(held.drag!.lanes).toEqual([
    { key: 'folder:none', head: true, locked: false, name: en.notes.unfiled, ids: ['7:2'] },
    { key: 'folder:7', head: true, locked: false, name: 'Plans', ids: ['7:4', '7:5'] },
    { key: 'folder:9', head: true, locked: false, name: 'Public', ids: [] },
  ]);
  expect(held.drag!.words.movedUp).toBe(mineLabels('en').movedUp);

  fireEvent.click(screen.getByTestId('notes-folder-folder:7'));
  expect(held.drag!.lanes[1]).toEqual({ key: 'folder:7', head: true, locked: true, name: 'Plans', ids: [] });
  expect(screen.queryByTestId('note-7:4')).toBeNull();
});

it('heads and rows are siblings under the drop area, the pinned and unsynced rows inside their head', () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);
  const area = screen.getByTestId('drop-area');
  const items = [...area.querySelectorAll('[data-testid^="drag-"]')];

  expect(items.map((one) => one.getAttribute('data-testid'))).toEqual([
    'drag-head:folder:none', 'drag-row:7:2', 'drag-head:folder:7', 'drag-row:7:4', 'drag-row:7:5', 'drag-head:folder:9',
  ]);
  expect(items.every((one) => one.parentElement === area)).toBe(true);
  expect(screen.getByTestId('drag-head:folder:none').contains(screen.getByTestId('note-7:1'))).toBe(true);
  expect(screen.getByTestId('drag-head:folder:none').contains(screen.getByTestId('note-7:-3'))).toBe(true);
});

it('a drop posts the destination lane\'s whole order, then syncs', async () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  await act(async () => held.drag!.onDrop({ id: '7:2', from: 'folder:none', to: 'folder:7', ids: ['7:5', '7:2', '7:4'], up: false }));

  expect(held.post).toHaveBeenCalledExactlyOnceWith('T', 7, 'spaces/1/notes/reorder', { folder_id: 7, note_ids: [5, 2, 4] }, 'key');
  expect(held.syncAfter).toHaveBeenCalledOnce();
  expect(held.alert).not.toHaveBeenCalled();
});

it('two quick drops: the second post starts only once the first has settled', async () => {
  board();
  let release: () => void = () => {};
  held.post.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve({ success: true }); }));
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  const first = held.drag!.onDrop({ id: '7:5', from: 'folder:7', to: 'folder:7', ids: ['7:5', '7:4'], up: true });
  const second = held.drag!.onDrop({ id: '7:2', from: 'folder:none', to: 'folder:none', ids: ['7:2'], up: true });
  await flush();
  expect(held.post).toHaveBeenCalledOnce();

  release();
  await act(async () => { await first; await second; });
  expect(held.post.mock.calls.map((call) => call[3])).toEqual([{ folder_id: 7, note_ids: [5, 4] }, { folder_id: null, note_ids: [2] }]);
});

it('a refused drop says why and rejects, so the drawn order goes back; a failed pull after a good post says nothing', async () => {
  board();
  held.post.mockRejectedValueOnce(new OnlineError('The server answered 403.', 403, { error: 'You cannot edit this board.' }));
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  await expect(held.drag!.onDrop({ id: '7:5', from: 'folder:7', to: 'folder:7', ids: ['7:5', '7:4'], up: true })).rejects.toThrow();
  expect(held.notice).toHaveBeenCalledExactlyOnceWith('You cannot edit this board.');
  expect(held.syncAfter).not.toHaveBeenCalled();

  held.notice.mockClear();
  held.syncAfter.mockRejectedValueOnce(new Error('pull failed'));
  await expect(held.drag!.onDrop({ id: '7:5', from: 'folder:7', to: 'folder:7', ids: ['7:5', '7:4'], up: true })).resolves.toBeUndefined();
  expect(held.notice).not.toHaveBeenCalled();
});

function taskDelete(): string {
  return lastButtons().find((one) => one.style === 'destructive')!.text;
}

function taskCancel(): string {
  return lastButtons().find((one) => one.style === 'cancel')!.text;
}

it('the span draws Pinned, Unfiled, then each folder with its space, and a heading folds its notes', () => {
  held.spanView = {
    count: 4, anchor: null, editableBoards: [{ tenantId: 7, spaceId: 1, boardLabel: 'Gala' }],
    rows: [
      { ...note(1, 'Top', { pinned: true, folderId: 5 }), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: '2026-09-30T10:00:00Z' },
      { ...note(2, 'Loose'), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: null },
      { ...note(3, 'Filed', { folderId: 5 }), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: null },
      { ...note(4, 'Stray', { folderId: 99 }), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: null },
    ],
  };
  held.spanFolders = [
    { id: 5, tenantId: 7, spaceId: 1, name: 'Plans', published: false, boardLabel: 'Gala' },
    { id: 6, tenantId: 7, spaceId: 1, name: 'Empty', published: false, boardLabel: 'Gala' },
  ];
  render(<NotesScreen tenantId={null} onOpen={vi.fn()} />);

  const heads = screen.getAllByTestId(/^notes-folder-/).map((one) => one.getAttribute('data-testid'));
  expect(heads).toEqual(['notes-folder-pinned', 'notes-folder-folder:none', 'notes-folder-folder:5:7']);
  expect(screen.getByTestId('notes-folder-folder:5:7').textContent).toContain('Gala');
  expect(screen.getByText('Filed')).toBeTruthy();

  fireEvent.click(screen.getByTestId('notes-folder-folder:5:7'));
  expect(screen.queryByText('Filed')).toBeNull();
  expect(screen.getByText('Stray')).toBeTruthy();
  expect(screen.getByText('Top')).toBeTruthy();
});

it('the ⋯ ends with Deleted notes when the shell offers the bin, dimmed offline', () => {
  const open = vi.fn();
  render(<NotesScreen tenantId={null} onOpen={vi.fn()} onOpenBin={open} />);

  const items = menuItems() as { key: string; label?: string; disabled?: boolean }[];
  expect(items.at(-1)!.key).toBe('bin');
  expect(items.at(-1)!.label).toBe(mobileLabels('en').deletedNotes);
  pressMenu('bin');
  expect(open).toHaveBeenCalledTimes(1);

  held.offline = true;
  cleanup();
  render(<NotesScreen tenantId={null} onOpen={vi.fn()} onOpenBin={open} />);
  expect((menuItems() as { disabled?: boolean }[]).at(-1)!.disabled).toBe(true);
});

// Phase P of dev-docs/2026-10-02-notes-bigger-items.md: templates and nested folders.

/** "Plans" (7) holds "Clients" (8), which holds "Acme" (10); "Public" (9) is published and holds "Press" (11). */
const tree = () => {
  held.view = {
    count: 1,
    folders: [
      { id: 7, name: 'Plans', published: false, parentId: null, depth: 0 },
      { id: 8, name: 'Clients', published: false, parentId: 7, depth: 1 },
      { id: 10, name: 'Acme', published: false, parentId: 8, depth: 2 },
      { id: 9, name: 'Public', published: true, parentId: null, depth: 0 },
      { id: 11, name: 'Press', published: true, parentId: 9, depth: 1 },
    ],
    groups: [
      { folderId: null, name: null, depth: 0, parentId: null, notes: [note(2, 'Loose')] },
      { folderId: 7, name: 'Plans', depth: 0, parentId: null, notes: [] },
      { folderId: 8, name: 'Clients', depth: 1, parentId: 7, notes: [] },
      { folderId: 10, name: 'Acme', depth: 2, parentId: 8, notes: [note(4, 'Deep', { folderId: 10 })] },
      { folderId: 9, name: 'Public', depth: 0, parentId: null, notes: [] },
      { folderId: 11, name: 'Press', depth: 1, parentId: 9, notes: [] },
    ],
  };
};

it('From template creates an ordinary note from its title and body on this board, then opens it', async () => {
  board();
  held.templates = [
    { tenantId: 7, id: 3, name: 'Standup', title: 'Standup notes', body: '## Yesterday', canManage: true },
    { tenantId: 8, id: 4, name: 'Elsewhere', title: 'X', body: '', canManage: false },
  ];
  const onOpen = vi.fn();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={onOpen} />);

  pressMenu('template');
  const asked = held.choiceOpen.mock.calls.at(-1)![0];
  expect(asked.choices.map((one) => one.label)).toEqual(['Standup']);
  vi.spyOn(Platform, 'OS', 'get').mockReturnValue('android');
  choose('7:3');
  await flush();

  expect(held.create).toHaveBeenCalledWith(expect.anything(), 7, { spaceId: 1, title: 'Standup notes', body: '## Yesterday' }, expect.any(Number), 'random');
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 7, id: -1, title: 'Standup notes' }));
});

it('From template with none for this workspace says how to make one', () => {
  board();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  pressMenu('template');
  expect(held.notice).toHaveBeenCalledWith(phone.noteTemplatesEmpty);
  expect(held.choiceOpen).not.toHaveBeenCalled();
});

it('Manage templates sits in the ⋯ and ends the From template chooser; both open the screen', () => {
  board();
  held.templates = [{ tenantId: 7, id: 3, name: 'Standup', title: 'Standup notes', body: '', canManage: true }];
  const manage = vi.fn();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} onOpenTemplates={manage} />);

  expect(menuItems().map((one) => one.key)).toEqual(['new', 'template', 'templates', 'import', 'folder', 'order', 'select']);
  pressMenu('templates');
  expect(manage).toHaveBeenCalledTimes(1);

  pressMenu('template');
  const asked = held.choiceOpen.mock.calls.at(-1)![0];
  expect(asked.choices.map((one) => one.label)).toEqual(['Standup', phone.noteTemplatesManage]);
  vi.spyOn(Platform, 'OS', 'get').mockReturnValue('android');
  choose(asked.choices.at(-1)!.value);
  expect(manage).toHaveBeenCalledTimes(2);
  expect(held.create).not.toHaveBeenCalled();
});

it('headings indent by depth, a fold closes the subtree, and a shelf under a published one says so', () => {
  tree();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  expect(held.pressables['notes-folder-folder:10']).toBeDefined();
  expect(screen.getByTestId('notes-folder-via-folder:11')).toBeTruthy();
  expect(screen.queryByTestId('notes-folder-via-folder:8')).toBeNull();

  act(() => held.pressables['notes-folder-folder:7'].onPress());
  expect(held.pressables['notes-folder-folder:7']).toBeDefined();
  expect(screen.queryByText('Deep')).toBeNull();
  // Neither drawn nor a drop lane under the fold.
  expect(held.drag!.lanes.map((lane: { key: string }) => lane.key)).toEqual(['folder:none', 'folder:7', 'folder:9', 'folder:11']);
});

it('New subfolder posts the name under its parent; the third level offers none', async () => {
  tree();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  act(() => held.pressables['notes-folder-folder:10'].onLongPress({}));
  expect(held.menu!.groups[0].items.map((one) => one.key)).toEqual(['download', 'move', 'rename', 'delete']);
  act(() => held.pressables['notes-folder-folder:8'].onAccessibilityAction({ nativeEvent: { actionName: 'subfolder' } }));
  fireEvent.change(screen.getByTestId('notes-screen-draft-title'), { target: { value: 'Beta' } });
  fireEvent.click(screen.getByTestId('notes-screen-draft-create'));
  await flush();

  expect(held.post).toHaveBeenCalledExactlyOnceWith('T', 7, 'spaces/1/notes/folders', { name: 'Beta', parent_id: 8 }, 'key');
});

it('Move to… for a folder lists the top level and the shelves it fits under, and posts the new parent', async () => {
  tree();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  act(() => held.pressables['notes-folder-folder:8'].onAccessibilityAction({ nativeEvent: { actionName: 'move' } }));
  const asked = held.choiceOpen.mock.calls.at(-1)![0];
  // Its own subtree never; Clients (two levels tall) fits only under a top-level shelf.
  expect(asked.choices.map((one) => one.value)).toEqual(['top', '7', '9']);
  expect(asked.chosen).toBe('7');
  choose('top');
  await flush();

  expect(held.post).toHaveBeenCalledExactlyOnceWith('T', 7, 'notes/folders/8/update', { parent_id: null }, 'key');
});

it('moving a folder under a published one asks first', async () => {
  tree();
  vi.spyOn(Platform, 'OS', 'get').mockReturnValue('android');
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  act(() => held.pressables['notes-folder-folder:8'].onAccessibilityAction({ nativeEvent: { actionName: 'move' } }));
  choose('9');
  expect(held.alert.mock.calls[0][0]).toBe(en.notes.folderMoveConfirm);
  expect(held.post).not.toHaveBeenCalled();
  press(phone.swipeMove);
  await flush();

  expect(held.post).toHaveBeenCalledExactlyOnceWith('T', 7, 'notes/folders/8/update', { parent_id: 9 }, 'key');
});

it('a note\'s Move to… lists the shelves indented, each with the path above it', () => {
  tree();
  render(<NotesScreen tenantId={7} spaceId={1} onOpen={vi.fn()} />);

  menuPick('7:2', 'move');
  const asked = held.choiceOpen.mock.calls.at(-1)![0] as { choices: { value: string; label: string; detail?: string }[] };
  const acme = asked.choices.find((one) => one.value === '10')!;

  expect(acme.label).toBe('\u2003\u2003Acme');
  expect(acme.detail).toBe('Plans \u203A Clients');
});

it('the span draws an empty parent shelf above a subfolder holding notes, indented beneath it (D4)', () => {
  held.spanView = {
    count: 1, anchor: null, editableBoards: [{ tenantId: 7, spaceId: 1, boardLabel: 'Gala' }],
    rows: [{ ...note(3, 'Deep', { folderId: 10 }), spaceId: 1, boardLabel: 'Gala', canEdit: true, pinnedAt: null }],
  };
  held.spanFolders = [
    { id: 7, tenantId: 7, spaceId: 1, name: 'Plans', published: false, boardLabel: 'Gala', parentId: null, depth: 0 },
    { id: 8, tenantId: 7, spaceId: 1, name: 'Clients', published: false, boardLabel: 'Gala', parentId: 7, depth: 1 },
    { id: 10, tenantId: 7, spaceId: 1, name: 'Acme', published: false, boardLabel: 'Gala', parentId: 8, depth: 2 },
    { id: 11, tenantId: 7, spaceId: 1, name: 'Empty', published: false, boardLabel: 'Gala', parentId: 7, depth: 1 },
  ];
  render(<NotesScreen tenantId={null} onOpen={vi.fn()} />);

  expect(screen.getAllByTestId(/^notes-folder-folder:\d/).map((one) => one.getAttribute('data-testid')))
    .toEqual(['notes-folder-folder:7:7', 'notes-folder-folder:8:7', 'notes-folder-folder:10:7']);
});
