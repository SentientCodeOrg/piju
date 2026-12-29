// @vitest-environment jsdom
/**
 * D21: notes are writable. This sheet saves on close (no separate Save
 * button) and deletes through a confirm — see `NoteSheet.tsx`'s own docblock.
 */
import React from 'react';
import { act, cleanup, fireEvent, render as mount, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AttachmentError } from '@piju/core/wire/attachments';
import { richEditorChrome } from '@piju/ui/generated/rich-editor';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { CommonActions, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

const held = vi.hoisted(() => ({
  os: 'ios',
  keyboard: {} as Record<string, Set<(event: { endCoordinates: { height: number } }) => void>>,
  edit: vi.fn(async (..._args: unknown[]) => ({ seq: 1 })),
  create: vi.fn(async (..._args: unknown[]) => ({ seq: 7 })),
  pin: vi.fn(async (..._args: unknown[]) => ({ seq: 1 })),
  del: vi.fn(async (..._args: unknown[]) => ({ seq: 1 })),
  touch: vi.fn(),
  alert: vi.fn(),
  /** The `notes` row this note's own query answers — `null` only means "no such row"; a real row's `body` can itself be `null` (H1: a fresh note). */
  row: null as null | { body: string | null; space_id: number | null; journal_day?: string | null },
  people: [] as Array<{ id: number; name: string; initials: string }>,
  /** `storedPeople(db, tenantId, spaceId)` — the note's board's viewers; `people` above when unset. */
  boardPeople: null as null | Array<{ id: number; name: string; initials: string }>,
  floor: false,
  links: [] as Array<{ kind: 'note' | 'task'; title: string; url: string; id: number }>,
  reveal: vi.fn(),
  open: vi.fn(),
  flushed: undefined as undefined | string | null,
  lastProps: null as null | Record<string, any>,
  /** `onNoteAdopted`'s listeners — the push renaming a local `-seq` to the server's id. */
  adopted: new Set<(tenantId: number, local: number, real: number) => void>(),
  /** `app.db` — the fork branch reads the copy's title off it. */
  db: { get: async (_sql: string, _args: unknown[]) => ({ title: 'Old title (Ana\'s version)' }) },
  // Phase P: what an online sheet reaches.
  app: {} as Record<string, unknown>,
  files: [] as Array<Record<string, unknown>>,
  queue: [] as Array<{ type: string; args: Record<string, unknown> }>,
  remove: vi.fn(async (..._args: unknown[]) => ({ seq: 2 })),
  upload: vi.fn(async (..._args: unknown[]) => ({ id: 77, name: 'p.png' })),
  read: vi.fn(async (_transport: unknown, path: string): Promise<unknown> => (path.endsWith('/versions')
    ? { versions: [{ id: 3, written_by_name: 'Ana', written_at: '2026-10-01', preview: 'Older' }] } : { body: 'Older body' })),
  post: vi.fn(async (_transport: unknown, _tenant: unknown, path: string, _body?: unknown, _key?: string): Promise<Record<string, unknown>> =>
    (path.includes('/ai/') ? { success: true, text: 'A summary', base: 'Stored' } : { success: true })),
  presence: vi.fn(async (..._args: unknown[]): Promise<Record<string, unknown>> => ({ editors: [], updated_at: null, updated_by: null, updated_by_name: null })),
  fresh: vi.fn(async (..._args: unknown[]) => true),
  aiOn: { success: true, notes: true, tasks: true } as Record<string, unknown>,
  copy: vi.fn(),
  menu: [] as Array<{ items: Array<{ key: string; disabled?: boolean; detail?: string; submenu?: Array<{ key: string }> }> }>,
  shareExport: vi.fn(async (..._args: unknown[]) => undefined),
  sharePublicly: vi.fn(async (..._args: unknown[]) => undefined),
  /** A pull landing: every read runs again. */
  rev: 0,
  /** The bytes behind a file, and the preview route they land in. */
  fetch: vi.fn(async (..._args: unknown[]) => 'file:///cache/opened-attachments/q.pdf'),
  preview: vi.fn((_props: Record<string, unknown>) => true),
  /** Shell's `useNotice()` banner — the one that outlives the sheet. */
  notice: vi.fn(),
}));

vi.mock('react-native', async () => ({
  ...(await import('react-native-web' as string)), ...await import('@piju/ui'),
  Platform: { get OS() { return held.os; }, select: (options: Record<string, unknown>) => options.ios ?? options.default },
  Keyboard: {
    addListener: (name: string, fn: (event: { endCoordinates: { height: number } }) => void) => {
      (held.keyboard[name] ??= new Set()).add(fn);
      return { remove: () => { held.keyboard[name]?.delete(fn); } };
    },
    dismiss: vi.fn(),
  },
  Alert: { alert: held.alert },
  Clipboard: { setString: held.copy },
  TextInput: ({ value, defaultValue, onChangeText, onFocus, onBlur, testID, placeholder }: { value?: string; defaultValue?: string; onChangeText: (value: string) => void; onFocus?: () => void; onBlur?: () => void; testID: string; placeholder?: string }) =>
    <textarea data-testid={testID} placeholder={placeholder} defaultValue={value ?? defaultValue} onChange={(e) => onChangeText(e.target.value)} onFocus={onFocus} onBlur={onBlur} />,
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../theme', () => ({ colour: {}, radius: {}, space: {}, text: {}, themed: () => ({}) }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: {} }));
// `GlassButton`'s `Chrome` reaches `expo-blur`, which wants a bare `__DEV__`.
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../state', () => ({
  useApp: () => ({ db: held.db, locale: 'en', touch: held.touch, ...held.app }),
  useView: (read: (app: unknown) => Promise<unknown>, deps: unknown[]) => {
    const [value, setValue] = React.useState<unknown>(null);
    React.useEffect(() => {
      const get = async (_sql: string, _args: unknown[]) => held.row;
      const all = async (sql: string, _args: unknown[]) => (sql === 'files' ? held.files : held.people);
      void read({ db: { get, all } }).then(setValue);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [...deps, held.rev]);

    return value;
  },
}));
vi.mock('@piju/core/view/backlinks', () => ({ backlinks: async () => held.links }));
vi.mock('../openHref', () => ({ openHref: held.open }));
vi.mock('@piju/core/actions/write', () => ({ createNote: held.create, editNote: held.edit, deleteNote: held.del, pinNote: held.pin, removeAttachment: held.remove }));
vi.mock('@piju/core/view/notes', () => ({ noteFiles: (db: { all(sql: string, args: unknown[]): Promise<unknown> }) => db.all('files', []) }));
vi.mock('@piju/core/store/queue', () => ({ entries: async () => held.queue }));
vi.mock('@piju/core/store/freshNote', async (original) => ({ ...(await original<object>()), writeFreshNote: held.fresh }));
vi.mock('@piju/core/wire/online', () => ({ notePresence: held.presence, post: held.post, read: held.read }));
vi.mock('@piju/core/wire/batch', () => ({ mintIdempotencyKey: () => 'key' }));
vi.mock('../platform', () => ({ deviceRandomBytes: 'random', deviceFileFetcher: 'fetcher', deviceFileText: vi.fn(), shareDeviceFile: vi.fn() }));
vi.mock('../attach', () => ({ attachToNote: held.upload }));
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
// A day note's header has its own suite (`NoteJournalHeader.test.tsx`): here it is a stand-in that names its day and its arrows.
vi.mock('../sheets/NoteJournalHeader', () => ({
  NoteJournalHeader: ({ day, onOpenJournal }: { day: string; onOpenJournal(day: string): void }) => (
    <div data-testid="journal-header" data-day={day}><button data-testid="journal-prev" onClick={() => onOpenJournal(`before:${day}`)} /></div>
  ),
}));
// The ⋯, flat: each row (and each submenu row) a button named by its key.
vi.mock('../MoreMenu', () => ({
  MoreMenu: ({ groups }: { groups: Array<{ items: Array<{ key: string; label: string; onPress(): void; submenu?: Array<{ key: string; label: string; onPress(): void }> }> }> }) => (
    <div data-testid="note-sheet-menu" ref={() => { held.menu = groups; }}>
      {groups.flatMap((group) => group.items).flatMap((item) => item.submenu ?? [item]).map((item) => (
        <button key={item.key} data-testid={`menu-${item.key}`} onClick={() => item.onPress()}>{item.label}</button>
      ))}
    </div>
  ),
  // The facts row's menus, flat: a row is `<testID>-<key>`, a submenu row `<testID>-<key>-<subkey>`.
  TitleMenu: ({ groups, testID, children }: { groups: Array<{ items: Array<{ key: string; label: string; onPress(): void; submenu?: Array<{ key: string; label: string; onPress(): void }> }> }>; testID: string; children: React.ReactNode }) => (
    <div data-testid={testID}>
      {children}
      {groups.flatMap((group) => group.items).flatMap((item) => [item, ...(item.submenu ?? []).map((one) => ({ ...one, key: `${item.key}-${one.key}` }))]).map((item) => (
        <button key={item.key} data-testid={`${testID}-${item.key}`} onClick={() => item.onPress()}>{item.label}</button>
      ))}
    </div>
  ),
}));
vi.mock('../noteShare', () => ({ shareExport: held.shareExport, sharePublicly: held.sharePublicly }));
vi.mock('../task-attachment-open', () => ({ fetchAttachment: held.fetch }));
vi.mock('../sheets/host', () => ({ useSheet: () => held.preview }));
vi.mock('../parts', () => ({ useNotice: () => held.notice }));
vi.mock('../sheets/ContextMenu', () => ({
  CORNER: { x: 0, y: 0 },
  pointOf: () => undefined,
  ContextMenu: ({ groups }: { groups: Array<{ items: Array<{ key: string; label: string; onPress(): void }> }> }) => (
    <div data-testid="file-menu">{groups.flatMap((group) => group.items).map((item) => (
      <button key={item.key} data-testid={`file-menu-${item.key}`} onClick={() => item.onPress()}>{item.label}</button>
    ))}</div>
  ),
}));
vi.mock('@piju/core/store/apply', () => ({
  onNoteAdopted: (listener: (tenantId: number, local: number, real: number) => void) => { held.adopted.add(listener); return () => { held.adopted.delete(listener); }; },
}));
vi.mock('@piju/core/store/store', () => ({
  storedPeople: async (db: { all(sql: string, args: unknown[]): Promise<unknown> }, _tenantId?: number, spaceId?: number) =>
    (spaceId === undefined ? db.all('', []) : held.boardPeople ?? held.people),
}));
vi.mock('../editor/RichEditorView', () => ({
  belowFloor: () => held.floor,
  RichEditorView: React.forwardRef((props: Record<string, any>, ref: React.Ref<{ flush(): Promise<string | null>; blur(): void; clear(): void; focus(): void; command(what: string): void }>) => {
    held.lastProps = props;
    const [text, setText] = React.useState<string>(props.stored);
    const now = React.useRef(text);
    now.current = text;
    React.useImperativeHandle(ref, () => ({
      flush: async () => (held.flushed === undefined ? now.current : held.flushed),
      blur: vi.fn(), clear: vi.fn(), focus: vi.fn(), command: vi.fn(), reveal: held.reveal,
    }));
    React.useEffect(() => { props.onSeeded(props.stored); }, []);

    return <textarea data-testid="note-sheet-rich" value={text} onChange={(e) => { setText(e.target.value); props.onInput(e.target.value); }} />;
  }),
}));

import { NoteSheet } from '../sheets/NoteSheet';

const note = { tenantId: 7, id: 20, title: 'Old title', preview: null, pinned: false, updatedAt: null, folderId: null, folderName: null };
const words = richEditorChrome.en!;

/**
 * H2: a real navigator, two screens deep (`home` under `note`, so a back has
 * somewhere to go) — `usePreventRemove`/`useNavigation` need the real thing,
 * the same shape `DrawerSheet.test.tsx`'s own `Routed` uses.
 */
const Root = createNativeStackNavigator();
const navRef = React.createRef<{ dispatch(action: unknown): void }>();
function Routed({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <NavigationContainer ref={navRef as never} initialState={{ index: 1, routes: [{ name: 'home' }, { name: 'note' }] }}>
      <Root.Navigator>
        <Root.Screen name="home">{() => <div data-testid="home-screen" />}</Root.Screen>
        <Root.Screen name="note">{() => children}</Root.Screen>
      </Root.Navigator>
    </NavigationContainer>
  );
}
const render = (ui: React.ReactElement) => mount(ui, { wrapper: Routed });
/** H2: the swipe/Android-back a real device sends — `usePreventRemove` intercepts it. */
const goBack = () => act(() => { navRef.current?.dispatch(CommonActions.goBack()); });

afterEach(() => { cleanup(); held.app = {}; held.files = []; held.queue = []; held.remove.mockClear(); held.upload.mockClear(); held.read.mockClear(); held.post.mockClear(); held.presence.mockClear(); held.fresh.mockClear(); held.edit.mockClear(); held.del.mockClear(); held.touch.mockClear(); held.create.mockClear(); held.alert.mockClear(); held.fetch.mockClear(); held.preview.mockClear(); held.notice.mockClear(); held.shareExport.mockClear(); held.sharePublicly.mockClear(); held.row = null; held.os = 'ios'; held.floor = false; held.flushed = undefined; held.people = []; held.boardPeople = null; held.links = []; held.reveal.mockClear(); held.open.mockClear(); });

it('renders the stored body and the title, both editable', async () => {
  held.row = { body: 'Stored **words**', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  expect((await screen.findByTestId('note-sheet-rich') as HTMLTextAreaElement).value).toBe('Stored **words**');
  expect((screen.getByTestId('note-sheet-title') as HTMLTextAreaElement).value).toBe('Old title');
});

it('closing with nothing changed saves nothing', async () => {
  held.row = { body: 'Same', space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
});

it('closing with a changed title sends note.update with only that field', async () => {
  held.row = { body: 'Same', space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: 'New title' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { title: 'New title' }, undefined, { body: 'Same' });
  expect(held.touch).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
});

it('closing with a changed body sends note.update with only that field', async () => {
  held.row = { body: 'Old body', space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: 'New body' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'New body' }, undefined, { body: 'Old body' });
});

it('sends both fields together when both changed', async () => {
  held.row = { body: 'Old body', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: 'New title' } });
  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: 'New body' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { title: 'New title', body: 'New body' }, undefined, { body: 'Old body' });
});

it('never sends an emptied title — CreateNote\'s own rule that title is required', async () => {
  held.row = { body: 'Same', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: '   ' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).not.toHaveBeenCalled();
});

it('a failed save keeps the sheet open and says so', async () => {
  held.edit.mockRejectedValueOnce(new Error('offline'));
  held.row = { body: 'Same', space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: 'New title' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByTestId('note-sheet-error').textContent).toBe(words.saveFailed);
});

it('Delete asks first, and only a confirm sends note.delete', async () => {
  held.row = { body: 'Same', space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  // Owner: Delete is the ⋯ menu's last row, not a head button.
  expect(screen.queryByTestId('note-sheet-delete')).toBeNull();
  fireEvent.click(screen.getByTestId('menu-delete'));
  expect(held.del).not.toHaveBeenCalled();
  expect(held.alert).toHaveBeenCalledOnce();

  const buttons = held.alert.mock.calls[0]![2] as Array<{ text: string; onPress?: () => void }>;
  await act(async () => buttons[buttons.length - 1]!.onPress!());

  expect(held.del).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20);
  expect(onClose).toHaveBeenCalledOnce();
});

it('a note made on this device follows its server id once the push adopts it — the save names the real note', async () => {
  held.row = { body: null, space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={{ ...note, id: -109 }} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  act(() => held.adopted.forEach((listener) => listener(8, -109, 99)));
  act(() => held.adopted.forEach((listener) => listener(7, -109, 61)));
  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: 'Typed after the push' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 61, { body: 'Typed after the push' }, undefined, { body: '' });
});

it('a note made on this device moves its ROUTE to the server id too, so a later open of the same note finds this sheet', async () => {
  held.row = { body: null, space_id: 1 };
  render(<NoteSheet note={{ ...note, id: -109 }} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');
  const params = () => (navRef.current as unknown as { getRootState(): { routes: Array<{ params?: object }> } }).getRootState().routes.at(-1)!.params;

  // Another workspace's rename is not ours.
  act(() => held.adopted.forEach((listener) => listener(8, -109, 99)));
  expect(params()).toBeUndefined();

  act(() => held.adopted.forEach((listener) => listener(7, -109, 61)));
  expect(params()).toMatchObject({ id: 61 });
});

it('a fork follows the copy: the next save names it, and the sheet says so', async () => {
  held.row = { body: 'Mine', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');
  expect(screen.queryByTestId('note-sheet-forked')).toBeNull();

  await act(async () => held.adopted.forEach((listener) => listener(7, 20, 21)));

  expect(screen.getByTestId('note-sheet-forked').textContent).toBe(mobileLabels('en').noteForked);
  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: 'Mine, more' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  // The copy's title is not sent back as a rename: it was never typed.
  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 21, { body: 'Mine, more' }, undefined, { body: 'Mine' });
});

/** H1 (fix round): a fresh note's `body` is NULL, not "no such row". */
it('opens a brand-new note (NULL body) with an empty, writable editor, and can type into it', async () => {
  held.row = { body: null, space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);

  const box = await screen.findByTestId('note-sheet-rich') as HTMLTextAreaElement;
  expect(box.value).toBe('');

  fireEvent.change(box, { target: { value: 'First words' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'First words' }, undefined, { body: '' });
  expect(onClose).toHaveBeenCalledOnce();
});

/** H2 (fix round): a swipe/Android back saves first, never silently loses the edit. */
it('a dismiss (swipe/Android back) saves a changed body before letting the screen go', async () => {
  held.row = { body: 'Old body', space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: 'New body' } });
  goBack();
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => {});

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'New body' }, undefined, { body: 'Old body' });
});

it('a dismiss with nothing changed goes straight through, unheld', () => {
  held.row = { body: 'Same', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  goBack();

  expect(held.edit).not.toHaveBeenCalled();
});

/** M3 (fix round): the note's own board reaches the rich editor for mentions/wiki-links. */
it('passes the note\'s own space_id and the workspace directory to the rich editor', async () => {
  held.row = { body: 'Same', space_id: 42 };
  held.people = [{ id: 9, name: 'Bo', initials: 'B' }];
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  expect(held.lastProps?.spaceId).toBe(42);
  expect(held.lastProps?.people).toEqual([{ id: 9, name: 'Bo', initials: 'B', onBoard: true }]);
});

/**
 * Owner bug (8eef9d32): the @-mention list offered every workspace member.
 * `storedPeople(db, tenantId, spaceId)` narrows the OFFER to who can see the
 * note's own board; a colleague off it keeps a NAME (`onBoard: false`, never
 * dropped outright) so an existing mention still resolves.
 */
it('narrows @-mention offers to the note\'s board, keeping an off-board colleague\'s name', async () => {
  held.row = { body: 'Same', space_id: 42 };
  held.people = [{ id: 9, name: 'Bo', initials: 'B' }, { id: 10, name: 'Mia', initials: 'M' }];
  held.boardPeople = [{ id: 9, name: 'Bo', initials: 'B' }];
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  // The board's own read lands after the editor mounts — wait for it rather than race it.
  await waitFor(() => expect(held.lastProps?.people).toEqual([
    { id: 9, name: 'Bo', initials: 'B', onBoard: true },
    { id: 10, name: 'Mia', initials: 'M', onBoard: false },
  ]));
});

/**
 * 2nd fix round, HIGH: `onClose` that really navigates (`goBack`, as the
 * drawer's own real usage does) must actually leave — `released` used to be
 * set only on the HELD-navigation branch, so a bare ✕ saved, dispatched its
 * own `goBack`, and `usePreventRemove` (still armed) caught that SAME
 * dispatch and swallowed it, since `save()`'s own re-entry guard
 * (`savingNow`) then silently no-opped forever.
 */
it('closing after a real change actually leaves the route — the guard does not re-catch its own dispatch', async () => {
  held.row = { body: 'Old body', space_id: 1 };
  const onClose = () => navRef.current?.dispatch(CommonActions.goBack());
  render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: 'New body' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'New body' }, undefined, { body: 'Old body' });
  expect(await screen.findByTestId('home-screen')).toBeTruthy();
  // ⚠️ NOT A MOUNT CHECK — native-stack keeps the popped screen around
  // (`unmountOnBlur` defaults to false); the guard's own re-entry is what
  // this test is actually about, proven by `held.edit` firing exactly once
  // rather than the dismiss being silently swallowed and retried forever.
});

/** M2 (2nd fix round): held from the moment the editor seeds, before a single `input`. */
it('a dismiss the instant the editor seeds (before any input at all) still saves the pending body', async () => {
  held.row = { body: 'Old body', space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  // The webview seeded (`baseline !== null`) but nothing was typed yet — the
  // OLD guard (keyed on `markdown !== baseline`) read this as "unchanged"
  // and let the dismiss straight through.
  goBack();

  expect(onClose).not.toHaveBeenCalled();
});

/** L6 (2nd fix round): the touch targets and labels a reviewer flagged. */
it('the close button says it goes back, never "Cancel" — it saves', async () => {
  held.row = { body: 'Same', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  const close = screen.getByTestId('note-sheet-close');
  expect(close.getAttribute('aria-label')).not.toBe(words.page.cancel);
});

it('the title placeholder is not the word "Notes"', async () => {
  held.row = { body: 'Same', space_id: 1 };
  render(<NoteSheet note={{ ...note, title: '' }} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  expect(screen.getByTestId('note-sheet-title').getAttribute('placeholder')).not.toBe('Notes');
});

// Pixel: Android's bottom sheet is always hideable, so a swipe removes it
// natively — nothing may hold it ("removed natively but didn't get removed
// from JS state"). The change is written as the sheet goes instead.
it('on Android a swipe away is never held, and still writes what changed', async () => {
  held.os = 'android';
  held.row = { body: 'Same', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: 'Swiped title' } });
  await act(async () => goBack());

  expect(screen.getByTestId('home-screen')).toBeTruthy();
  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { title: 'Swiped title' }, undefined, { body: 'Same' });
});

// Owner: the format bar is for editing, not reading.
it('shows the format bar only while the keyboard is up for the body', async () => {
  held.row = { body: 'Same', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');
  expect(screen.queryByTestId('editor-toolbar')).toBeNull();

  act(() => held.keyboard.keyboardWillShow?.forEach((fn) => fn({ endCoordinates: { height: 300 } })));
  expect(screen.getByTestId('editor-toolbar')).toBeTruthy();

  fireEvent.focusIn(screen.getByTestId('note-sheet-title'));
  expect(screen.queryByTestId('editor-toolbar')).toBeNull();

  fireEvent.focusOut(screen.getByTestId('note-sheet-title'));
  act(() => held.keyboard.keyboardWillHide?.forEach((fn) => fn({ endCoordinates: { height: 0 } })));
  expect(screen.queryByTestId('editor-toolbar')).toBeNull();
});

it('draws Contents for two or more headings, and a tap reveals the Nth by index', async () => {
  held.row = { body: '# One\n\ntext\n\n## Two', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  await screen.findByTestId('note-sheet-contents');
  expect(screen.getByTestId('note-sheet-contents').textContent).toContain('2');
  fireEvent.click(screen.getByTestId('note-sheet-contents-h1'));
  expect(held.reveal).toHaveBeenCalledWith(1);
});

it('keeps Contents while the keyboard is up', async () => {
  held.row = { body: '# One\n\ntext\n\n## Two', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-contents');

  act(() => held.keyboard.keyboardWillShow?.forEach((fn) => fn({ endCoordinates: { height: 300 } })));
  expect(screen.getByTestId('note-sheet-contents')).toBeTruthy();
  act(() => held.keyboard.keyboardWillHide?.forEach((fn) => fn({ endCoordinates: { height: 0 } })));
  expect(screen.getByTestId('note-sheet-contents')).toBeTruthy();
});

it('off iOS a fact opens the sheet\'s own menu at the touch', async () => {
  held.os = 'android';
  held.row = { body: 'Stored', space_id: 1 };
  held.files = [{ id: 6, name: 'q.pdf', canDelete: false }];
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  fireEvent.click(await screen.findByTestId('note-sheet-files'));
  expect(screen.getByTestId('file-menu-f6').textContent).toBe('q.pdf');
});

it('after a ✓ save, renaming back to the opened title is still a change', async () => {
  held.row = { body: 'Same', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: 'New title' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-save')));
  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: 'Old title' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).toHaveBeenCalledTimes(2);
  expect(held.edit).toHaveBeenLastCalledWith(held.db, 7, 20, { title: 'Old title' }, undefined, { body: 'Same' });
});

it('a close while a ✓ is still landing writes nothing twice', async () => {
  held.row = { body: 'Old body', space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: 'New body' } });
  await act(async () => {
    fireEvent.click(screen.getByTestId('note-sheet-save'));
    fireEvent.click(screen.getByTestId('note-sheet-close'));
  });

  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'New body' }, undefined, { body: 'Old body' });
});

it('⋯ pins and unpins the note, and holds full screen', async () => {
  held.row = { body: 'Same', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');
  expect(screen.getByTestId('menu-full-screen')).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByTestId('menu-pin')));
  expect(held.pin).toHaveBeenLastCalledWith(held.db, 7, 20, true);
  await act(async () => fireEvent.click(screen.getByTestId('menu-pin')));
  expect(held.pin).toHaveBeenLastCalledWith(held.db, 7, 20, false);
});

it('a title takes no line breaks', async () => {
  held.row = { body: 'Same', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: 'One\n two' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { title: 'One two' }, undefined, { body: 'Same' });
});

it('Save writes the change, stays open and says Saved', async () => {
  held.row = { body: 'Same', space_id: 1 };
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');
  expect(screen.queryByTestId('note-sheet-save')).toBeNull();

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: 'New title' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-save')));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { title: 'New title' }, undefined, { body: 'Same' });
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByTestId('note-sheet-save-state').textContent).toBe('Saved');
  expect(screen.queryByTestId('note-sheet-save')).toBeNull();
});

it('draws no Contents for a single heading', async () => {
  held.row = { body: '# Only', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  expect(screen.queryByTestId('note-sheet-contents')).toBeNull();
});

it('lists Linked from rows and opens one through openHref', async () => {
  held.row = { body: 'x', space_id: 1 };
  held.links = [{ kind: 'note', title: 'Alpha', url: '/notes/3/open', id: 3 }, { kind: 'task', title: 'Beta', url: '/items/9/open', id: 9 }];
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  fireEvent.click(await screen.findByTestId('note-sheet-backlinks-task-9'));
  expect(held.open).toHaveBeenCalledWith('/items/9/open', undefined, expect.anything());
  expect(screen.getByTestId('note-sheet-backlinks-note-3')).toBeTruthy();
});

// Phase P of dev-docs/2026-10-02-notes-bigger-items.md: the phone's half.

const transport = vi.fn(async (request: { path: string }) => (request.path.endsWith('/ai')
  ? { status: 200, headers: {}, body: held.aiOn } : { status: 404, headers: {}, body: null }));
const onlineApp = () => { held.app = { transport, offline: false, syncAfter: vi.fn(async () => {}) }; };

it('a file goes into the note\'s prose: uploads into THIS note, inline', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  expect(held.lastProps?.inlineUploads).toBe(true);
  const file = { uri: 'file:///p.png', name: 'p.png', type: 'image/png' };
  await expect(held.lastProps?.onUpload(file)).resolves.toEqual({ id: 77, name: 'p.png' });
  expect(held.upload).toHaveBeenCalledWith(expect.anything(), 7, 20, file);
});

it('a view-only note takes no upload', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.lastProps = null;
  render(<NoteSheet note={{ ...note, canEdit: false }} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  // The same page, read-only — so its pictures draw — and no upload.
  const props = held.lastProps as Record<string, unknown> | null;
  expect(props?.readOnly).toBe(true);
  expect(props?.onUpload).toBeUndefined();
  expect(held.upload).not.toHaveBeenCalled();
});

// The owner's report: tapping a file did nothing, and holding one went straight
// to "Delete". The note sheet passed the shared list no `onOpen` at all.
it('a tap on a note\'s file fetches it and opens the preview', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.files = [{ id: 6, name: 'q.pdf', mimeType: 'application/pdf', size: '1.1 MB', canDelete: false }];
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  const row = await screen.findByTestId('note-sheet-files-f6');
  await act(async () => { fireEvent.click(row); });

  expect(held.fetch).toHaveBeenCalledTimes(1);
  expect((held.fetch.mock.calls[0]![1] as { file: { id: number }; tenantId: number })).toMatchObject({ file: { id: 6 }, tenantId: 7 });
  expect(held.preview).toHaveBeenCalledWith(expect.objectContaining({ name: 'q.pdf', body: { kind: 'pdf', uri: 'file:///cache/opened-attachments/q.pdf' } }));
});

it('leaving the sheet while a file is still coming aborts the fetch and opens no preview', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.files = [{ id: 6, name: 'q.pdf', mimeType: 'application/pdf', size: '1.1 MB', canDelete: false }];
  let signal: AbortSignal | undefined;
  held.fetch.mockImplementationOnce(async (_deps: unknown, args: unknown) => {
    signal = (args as { signal: AbortSignal }).signal;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return 'file:///cache/opened-attachments/q.pdf';
  });
  held.preview.mockClear();
  const view = render(<NoteSheet note={note} onClose={vi.fn()} />);

  fireEvent.click(await screen.findByTestId('note-sheet-files-f6'));
  view.unmount();
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });

  expect(signal?.aborted).toBe(true);
  expect(held.preview).not.toHaveBeenCalled();
});

it('a second tap while a file is still coming does nothing', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.files = [{ id: 6, name: 'q.pdf', mimeType: 'application/pdf', size: '1.1 MB', canDelete: false }];
  held.fetch.mockClear();
  held.fetch.mockImplementationOnce(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return 'file:///cache/opened-attachments/q.pdf';
  });
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  const row = await screen.findByTestId('note-sheet-files-f6');
  fireEvent.click(row);
  fireEvent.click(row);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });

  expect(held.fetch).toHaveBeenCalledTimes(1);
});

it.each([['refused', 403], ['gone', 404]])('a %s file (%i) says why under the list', async (_name, status) => {
  held.row = { body: 'Stored', space_id: 1 };
  held.files = [{ id: 6, name: 'q.pdf', mimeType: 'application/pdf', size: '1.1 MB', canDelete: false }];
  held.fetch.mockImplementationOnce(async () => { throw new AttachmentError('Sentence for ' + status, false); });
  held.preview.mockClear();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  const row = await screen.findByTestId('note-sheet-files-f6');
  await act(async () => { fireEvent.click(row); });

  expect((await screen.findByTestId('note-sheet-file-error')).textContent).toBe('Sentence for ' + status);
  expect(held.preview).not.toHaveBeenCalled();
});

it('the preview offers Remove for a file that may go, and asks after the preview has gone', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.files = [{ id: 5, name: 'p.png', mimeType: 'image/png', canDelete: true }];
  held.preview.mockClear();
  held.alert.mockClear();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  const row = await screen.findByTestId('note-sheet-files-f5');
  await act(async () => { fireEvent.click(row); });
  const props = held.preview.mock.calls[0]![0] as { canRemove: boolean; onRemove(): void };
  expect(props.canRemove).toBe(true);

  props.onRemove();
  await waitFor(() => expect(held.alert).toHaveBeenCalledTimes(1));
});

it('R16: a note\'s file in the Attachments menu offers — Open, Share, and Remove only where allowed, after a confirm', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.files = [{ id: 5, name: 'p.png', canDelete: true }, { id: 6, name: 'q.pdf', canDelete: false }];
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  await screen.findByTestId('note-sheet-files');
  expect(screen.getByTestId('note-sheet-files-f6-open')).toBeTruthy();
  expect(screen.getByTestId('note-sheet-files-f6-share')).toBeTruthy();
  expect(screen.queryByTestId('note-sheet-files-f6-remove')).toBeNull();

  expect(held.alert).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('note-sheet-files-f5-remove'));
  expect(held.remove).not.toHaveBeenCalled();
  const buttons = held.alert.mock.calls.at(-1)![2] as Array<{ style?: string; onPress?: () => void }>;
  await act(async () => buttons.find((one) => one.style === 'destructive')!.onPress!());

  expect(held.remove).toHaveBeenCalledExactlyOnceWith(held.db, 7, 5);
});

it('offline the ⋯ keeps only a disabled Share row that says why — History and AI are online only', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  expect(screen.queryByTestId('menu-history')).toBeNull();
  const share = held.menu.flatMap((group) => group.items).find((item) => item.key === 'share');
  expect(share?.disabled).toBe(true);
  expect(share?.detail).toBe(mobileLabels('en').needsConnection);
  expect(held.presence).not.toHaveBeenCalled();
});

it('History lists the versions, shows one, and restores it — then says so', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  fireEvent.click(await screen.findByTestId('menu-history'));
  expect(held.read).toHaveBeenCalledWith(transport, 'notes/20/versions');
  fireEvent.click(await screen.findByTestId('note-sheet-history-row-3'));
  expect(await screen.findByText('Older body')).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-history-restore')));

  // A chain of awaits (settle, post, pull) follows the one press: wait for it rather than racing a loaded machine.
  await waitFor(() => expect(held.post).toHaveBeenCalledWith(transport, 7, 'notes/20/versions/3/restore', {}, 'key'));
  expect(held.app.syncAfter).toHaveBeenCalled();
  expect((await screen.findByTestId('note-sheet-notice')).textContent).toBe(mobileLabels('en').noteVersionRestored);
});

it('a restore waits for this note\'s queued edit: still queued, it says syncing and posts nothing', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.queue = [{ type: 'note.update', args: { note_id: 20 } }];
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  fireEvent.click(await screen.findByTestId('menu-history'));
  fireEvent.click(await screen.findByTestId('note-sheet-history-row-3'));
  await screen.findByText('Older body');
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-history-restore')));

  expect(held.post).not.toHaveBeenCalled();
  expect(screen.getByTestId('note-sheet-error').textContent).toBe(mobileLabels('en').syncing);
});

it('presence: another editor shows as a chip; fresh text goes into a clean sheet', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.presence.mockResolvedValueOnce({ editors: [{ id: 3, name: 'Ana', client: 'web' }], updated_at: '2026-10-02T10:00:00Z', updated_by: 3, updated_by_name: 'Ana', title: 'Old title', body: 'Fresh' });
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  expect((await screen.findByTestId('note-sheet-editors')).textContent).toBe('Ana is editing');
  expect(held.presence).toHaveBeenCalledWith(transport, 20, false, null);
  await waitFor(() => expect(held.fresh).toHaveBeenCalledWith(held.db, expect.objectContaining({ tenantId: 7, id: 20, body: 'Fresh', updatedBy: 3 })));
});

it('presence: a typed sheet keeps its text and says the save will fork', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  let answer: (value: Record<string, unknown>) => void = () => {};
  held.presence.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  fireEvent.change(await screen.findByTestId('note-sheet-rich'), { target: { value: 'Mine' } });
  await act(async () => answer({ editors: [], updated_at: '2026-10-02T10:00:00Z', updated_by: 3, updated_by_name: 'Ana', title: 'Old title', body: 'Fresh' }));

  expect(held.fresh).not.toHaveBeenCalled();
  expect(screen.getByTestId('note-sheet-held').textContent).toBe(mobileLabels('en').noteChangedElsewhere('Ana'));
});

it('AI: the ⋯ draws Summarise, the rewrite modes and Make tasks only when the note\'s workspace says on', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.aiOn = { success: true, notes: false, tasks: true };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} onMakeTasks={vi.fn()} />);
  await screen.findByTestId('menu-history');
  await waitFor(() => expect(transport).toHaveBeenCalled());
  expect(screen.queryByTestId('menu-ai-summary')).toBeNull();
  cleanup();

  held.aiOn = { success: true, notes: true, tasks: true };
  render(<NoteSheet note={note} onClose={vi.fn()} onMakeTasks={vi.fn()} />);
  await screen.findByTestId('menu-ai-summary');
  expect(screen.getByTestId('menu-ai-rewrite-shorten')).toBeTruthy();
  expect(screen.getByTestId('menu-ai-tasks')).toBeTruthy();
});

it('AI: Summarise asks the server and Insert at top saves the answer over its base', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.aiOn = { success: true, notes: true, tasks: false };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  const summarise = await screen.findByTestId('menu-ai-summary');
  await act(async () => fireEvent.click(summarise));
  expect(held.post).toHaveBeenCalledWith(transport, 7, 'notes/20/ai/summary', {}, 'key');
  const insert = await screen.findByTestId('note-sheet-ai-action-0');
  await act(async () => fireEvent.click(insert));

  expect(held.edit).toHaveBeenCalledWith(held.db, 7, 20, { body: 'A summary\n\nStored' }, undefined, { body: 'Stored' });
});

it('AI: a rewrite mode posts that mode', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.aiOn = { success: true, notes: true, tasks: false };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  const formal = await screen.findByTestId('menu-ai-rewrite-formal');
  await act(async () => fireEvent.click(formal));
  expect(held.post).toHaveBeenCalledWith(transport, 7, 'notes/20/ai/rewrite', { mode: 'formal' }, 'key');
});

it('AI: Make tasks saves, closes the sheet and seeds Plan with AI with the note\'s text and board', async () => {
  held.row = { body: 'Stored', space_id: 42 };
  held.aiOn = { success: true, notes: true, tasks: true };
  onlineApp();
  const onClose = vi.fn();
  const onMakeTasks = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} onMakeTasks={onMakeTasks} />);

  fireEvent.change(await screen.findByTestId('note-sheet-rich'), { target: { value: 'Typed list' } });
  const makeTasks = await screen.findByTestId('menu-ai-tasks');
  await act(async () => fireEvent.click(makeTasks));

  expect(held.edit).toHaveBeenCalledWith(held.db, 7, 20, { body: 'Typed list' }, undefined, { body: 'Stored' });
  expect(onClose).toHaveBeenCalledOnce();
  expect(onMakeTasks).toHaveBeenCalledExactlyOnceWith({ text: 'Typed list', tenantId: 7, spaceId: 42 });
});

it('Save as template: names it (the title to start), says who sees it, saves this sheet\'s text first, then posts', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  fireEvent.change(await screen.findByTestId('note-sheet-rich'), { target: { value: 'Typed' } });
  fireEvent.click(screen.getByTestId('menu-template'));
  expect(screen.getByText(mobileLabels('en').noteTemplateHint)).toBeTruthy();
  expect((screen.getByTestId('note-sheet-template-name') as HTMLTextAreaElement).value).toBe('Old title');
  fireEvent.change(screen.getByTestId('note-sheet-template-name'), { target: { value: ' Standup ' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-template-save')));

  expect(held.edit).toHaveBeenCalledWith(held.db, 7, 20, { body: 'Typed' }, undefined, { body: 'Stored' });
  expect(held.post).toHaveBeenCalledWith(transport, 7, 'notes/templates', { note_id: 20, name: 'Standup' }, 'key');
  expect(screen.getByTestId('note-sheet-notice').textContent).toBe(mobileLabels('en').noteTemplateSaved);
});

it('a view-only note offers no Save as template', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  onlineApp();
  render(<NoteSheet note={{ ...note, canEdit: false }} onClose={vi.fn()} />);

  await screen.findByTestId('menu-history');
  expect(screen.queryByTestId('menu-template')).toBeNull();
});

const noteActs = (): Array<{ key: string; disabled?: boolean; detail?: string }> =>
  held.menu.flatMap((group) => group.items).filter((item) => ['duplicate', 'move-space', 'to-task'].includes(item.key));

it('Duplicate: saves the sheet\'s text, posts once, syncs, then closes and opens the copy', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.post.mockResolvedValueOnce({ success: true, note_id: 55, url: '/notes/55/open' });
  onlineApp();
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);

  fireEvent.change(await screen.findByTestId('note-sheet-rich'), { target: { value: 'Typed' } });
  const duplicate = await screen.findByTestId('menu-duplicate');
  await act(async () => { fireEvent.click(duplicate); fireEvent.click(duplicate); });

  expect(held.edit).toHaveBeenCalledWith(held.db, 7, 20, { body: 'Typed' }, undefined, { body: 'Stored' });
  expect(held.post.mock.calls.filter((call) => call[2] === 'notes/20/duplicate')).toEqual([[transport, 7, 'notes/20/duplicate', {}, 'key']]);
  expect(onClose).toHaveBeenCalledOnce();
  expect(held.open).toHaveBeenCalledExactlyOnceWith('/notes/55/open', undefined, held.db);
});

it('Convert to task: posts, then closes the sheet and opens the task', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.post.mockResolvedValueOnce({ success: true, task_id: 91, url: '/t/91' });
  onlineApp();
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);

  await act(async () => fireEvent.click(await screen.findByTestId('menu-to-task')));

  expect(held.post).toHaveBeenCalledWith(transport, 7, 'notes/20/to-task', {}, 'key');
  expect(onClose).toHaveBeenCalledOnce();
  expect(held.open).toHaveBeenCalledExactlyOnceWith('/t/91', undefined, held.db);
});

it('a refused verb keeps the sheet open and says the server\'s sentence', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.post.mockRejectedValueOnce(Object.assign(new Error('no'), { body: { error: 'Not yours to convert.' } }));
  onlineApp();
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);

  await act(async () => fireEvent.click(await screen.findByTestId('menu-to-task')));

  expect(screen.getByText('Not yours to convert.')).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  expect(held.open).not.toHaveBeenCalled();
});

it('Move to space: lists the boards the server offers, posts the pick, syncs and says so; none says so', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  // The mount also asks `notes/20/share` (who owns it): only the space read is answered here.
  const offered = { current: [{ id: 5, name: 'Marketing', color: null, teams: [{ id: 1, name: 'Web' }] }] as unknown[] };
  const original = held.read.getMockImplementation()!;
  held.read.mockImplementation(async (t, path) => (path.endsWith('/space-options') ? { success: true, spaces: offered.current } : original(t, path)));
  onlineApp();
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);

  await act(async () => fireEvent.click(await screen.findByTestId('menu-move-space')));

  expect(held.read).toHaveBeenCalledWith(transport, 'notes/20/space-options');
  const ask = held.preview.mock.calls[0]![0] as { title: string; choices: unknown[]; onChoose(id: number): void };
  expect(ask.title).toBe(mobileLabels('en').noteMoveToSpaceTitle);
  expect(ask.choices).toEqual([{ value: 5, label: 'Marketing', detail: 'Web' }]);
  await act(async () => ask.onChoose(5));
  expect(held.post).toHaveBeenCalledWith(transport, 7, 'notes/20/move', { space_id: 5 }, 'key');
  expect((held.app.syncAfter as ReturnType<typeof vi.fn>)).toHaveBeenCalled();
  // The note is another space's now: the sheet lets go, and Shell's banner (which outlives it) says so.
  expect(onClose).toHaveBeenCalledOnce();
  expect(held.notice).toHaveBeenCalledExactlyOnceWith(mobileLabels('en').noteMoved);

  held.preview.mockClear();
  offered.current = [];
  await act(async () => fireEvent.click(screen.getByTestId('menu-move-space')));
  expect(held.preview).not.toHaveBeenCalled();
  expect(screen.getByTestId('note-sheet-notice').textContent).toBe(mobileLabels('en').noteNoOtherSpaces);
  held.read.mockImplementation(original);
});

it('a day note offers no Move to space — the server refuses it — but still Duplicate and Convert to task', async () => {
  held.row = { body: 'Stored', space_id: 1, journal_day: '2026-10-29' };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('menu-duplicate');

  expect(noteActs().map((item) => item.key)).toEqual(['duplicate', 'to-task']);
});

it('the three note acts are dimmed offline and say why; a view-only note has none', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  const { unmount } = render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  expect(noteActs().map((item) => [item.key, item.disabled, item.detail])).toEqual(
    ['duplicate', 'move-space', 'to-task'].map((key) => [key, true, mobileLabels('en').needsConnection]));
  expect(held.post).not.toHaveBeenCalled();
  unmount();

  onlineApp();
  render(<NoteSheet note={{ ...note, canEdit: false }} onClose={vi.fn()} />);
  await screen.findByTestId('menu-history');
  expect(noteActs()).toEqual([]);
});

it('AI: Copy puts the summary on the clipboard, for a reader who cannot edit too', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.aiOn = { success: true, notes: true, tasks: false };
  onlineApp();
  render(<NoteSheet note={{ ...note, canEdit: false }} onClose={vi.fn()} />);

  const summarise = await screen.findByTestId('menu-ai-summary');
  await act(async () => fireEvent.click(summarise));
  const copy = await screen.findByTestId('note-sheet-ai-action-0');
  fireEvent.click(copy);

  expect(held.copy).toHaveBeenCalledWith('A summary');
  expect(screen.getByTestId('note-sheet-notice').textContent).toBe(mobileLabels('en').noteAiCopied);
});

it('offline, or on a note the server has not got yet, the editor takes no upload', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.lastProps = null;
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');
  expect((held.lastProps as Record<string, unknown> | null)?.onUpload).toBeUndefined();
  cleanup();

  onlineApp();
  render(<NoteSheet note={{ ...note, id: -4 }} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');
  expect((held.lastProps as Record<string, unknown> | null)?.onUpload).toBeUndefined();
});

it('Make tasks saves a renamed title too — the sheet closes past its own close-save', async () => {
  held.row = { body: 'Stored', space_id: 42 };
  held.aiOn = { success: true, notes: true, tasks: true };
  onlineApp();
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} onMakeTasks={vi.fn()} />);

  fireEvent.change(await screen.findByTestId('note-sheet-title'), { target: { value: 'New title' } });
  const makeTasks = await screen.findByTestId('menu-ai-tasks');
  await act(async () => fireEvent.click(makeTasks));

  expect(held.edit).toHaveBeenCalledWith(held.db, 7, 20, { title: 'New title' }, undefined, { body: 'Stored' });
  expect(onClose).toHaveBeenCalledOnce();
  expect(held.edit).toHaveBeenCalledOnce();
});

it('a view-only note re-reads when the stored text moves (a pull, fresh text)', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  const view = render(<NoteSheet note={{ ...note, canEdit: false }} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');
  const first = screen.getByTestId('note-sheet-rich');

  held.row = { body: 'Moved', space_id: 1 };
  held.rev += 1;
  view.rerender(<NoteSheet note={{ ...note, canEdit: false }} onClose={vi.fn()} />);
  await waitFor(() => expect((screen.getByTestId('note-sheet-rich') as HTMLTextAreaElement).value).toBe('Moved'));
  expect(screen.getByTestId('note-sheet-rich')).not.toBe(first);
});

it('a title saved with a template is not sent again when the sheet closes', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  onlineApp();
  const onClose = vi.fn();
  render(<NoteSheet note={note} onClose={onClose} />);

  fireEvent.change(await screen.findByTestId('note-sheet-title'), { target: { value: 'New title' } });
  fireEvent.click(await screen.findByTestId('menu-template'));
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-template-save')));
  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { title: 'New title' }, undefined, { body: 'Stored' });

  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));
  expect(onClose).toHaveBeenCalledOnce();
  expect(held.edit).toHaveBeenCalledOnce();
});

it('Share: public + Markdown/Word/ODT/RTF rows; a download exports the sheet\'s text and hands it to the share sheet', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  await screen.findByTestId('menu-share-public');
  for (const key of ['share-public', 'share-md', 'share-odt', 'share-rtf']) expect(screen.getByTestId(`menu-${key}`)).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByTestId('menu-share-docx')));
  expect(held.shareExport).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 7 }), 'notes/20/download?format=docx', 'Old title', 'docx');
  fireEvent.click(screen.getByTestId('menu-share-public'));
  expect(held.sharePublicly).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 7 }), 'note', 20);
});

it('Share: RTF is left out of a note that embeds one of its own attachment images', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  fireEvent.change(await screen.findByTestId('note-sheet-rich'), { target: { value: '![pic](/attachments/5/preview)' } });
  await screen.findByTestId('menu-share-docx');
  expect(screen.queryByTestId('menu-share-rtf')).toBeNull();
});

it('Share: a download refuses with the pending sentence while this note\'s own edit is still queued', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.queue = [{ type: 'note.update', args: { note_id: 20 } }];
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(await screen.findByTestId('menu-share-md')));
  expect(held.shareExport).not.toHaveBeenCalled();
  expect(screen.getByTestId('note-sheet-error').textContent).toBe(mobileLabels('en').noteDownloadPending);
  held.queue = [];
});

it('Share: "Share publicly…" is offered only to a reader the share read answers (the board\'s owner)', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  held.read.mockImplementationOnce(async () => { throw new Error('403'); });
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  await screen.findByTestId('menu-share-docx');
  expect(screen.queryByTestId('menu-share-public')).toBeNull();
  expect(held.read).toHaveBeenCalledWith(transport, 'notes/20/share');
});

it('Share: RTF checks the live text — an image typed since the row was drawn is refused, nothing is exported', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  fireEvent.change(await screen.findByTestId('note-sheet-rich'), { target: { value: 'Typed' } });
  held.flushed = '![pic](/attachments/5/preview)';
  await act(async () => fireEvent.click(await screen.findByTestId('menu-share-rtf')));
  expect(held.shareExport).not.toHaveBeenCalled();
  expect(screen.getByTestId('note-sheet-error')).toBeTruthy();
});

it('Share: the host tells (notice) and fails (error) on separate lines', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);

  await act(async () => fireEvent.click(await screen.findByTestId('menu-share-md')));
  const host = held.shareExport.mock.calls[0]![0] as { tell(m: string): void; fail(m: string): void };
  act(() => host.tell('Opening…'));
  expect(screen.getByTestId('note-sheet-notice').textContent).toBe('Opening…');
  expect(screen.queryByTestId('note-sheet-error')).toBeNull();
  act(() => host.tell(''));
  expect(screen.queryByTestId('note-sheet-notice')).toBeNull();
  act(() => host.fail('Nope'));
  expect(screen.getByTestId('note-sheet-error').textContent).toBe('Nope');
});

// ── The daily note (plan D1) ────────────────────────────────────────────────────────────────────────────────────

const DAY = '2026-10-28';
/** A day with no note yet: the route `journalRoute` hands the sheet. */
const draftNote = { ...note, id: 0, title: DAY, canEdit: true, draft: { day: DAY, spaceId: 5, body: '## Plan' } };

it('a day note draws its header, whose arrows are the host\'s; an ordinary note, and a host with no door, draw none', async () => {
  held.row = { body: 'Words', space_id: 1, journal_day: DAY };
  const onOpenJournal = vi.fn();
  const { unmount } = render(<NoteSheet note={note} onClose={vi.fn()} onOpenJournal={onOpenJournal} />);

  expect((await screen.findByTestId('journal-header')).getAttribute('data-day')).toBe(DAY);
  fireEvent.click(screen.getByTestId('journal-prev'));
  expect(onOpenJournal).toHaveBeenCalledExactlyOnceWith(`before:${DAY}`);
  unmount();

  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');
  expect(screen.queryByTestId('journal-header')).toBeNull();
  cleanup();

  held.row = { body: 'Words', space_id: 1, journal_day: null };
  render(<NoteSheet note={note} onClose={vi.fn()} onOpenJournal={onOpenJournal} />);
  await screen.findByTestId('note-sheet-rich');
  expect(screen.queryByTestId('journal-header')).toBeNull();
});

it('a day with no note opens on its title and template, draws the day\'s header, and writes nothing — not even on close', async () => {
  const onClose = vi.fn();
  render(<NoteSheet note={draftNote} onClose={onClose} onOpenJournal={vi.fn()} />);

  expect((await screen.findByTestId('note-sheet-rich') as HTMLTextAreaElement).value).toBe('## Plan');
  expect((screen.getByTestId('note-sheet-title') as HTMLTextAreaElement).value).toBe(DAY);
  expect(screen.getByTestId('journal-header').getAttribute('data-day')).toBe(DAY);
  // There is no note to pin, delete or link to yet.
  expect(screen.queryByTestId('menu-pin')).toBeNull();
  expect(screen.queryByTestId('menu-delete')).toBeNull();
  expect(screen.queryByTestId('menu-copy-link')).toBeNull();

  // Looking, focusing and leaving the fields are not changes.
  fireEvent.focus(screen.getByTestId('note-sheet-title'));
  fireEvent.blur(screen.getByTestId('note-sheet-title'));
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.create).not.toHaveBeenCalled();
  expect(held.edit).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
});

it('the first change to the body makes the day\'s note — one create with the day, the board and no folder — and the sheet is that note\'s from then on', async () => {
  render(<NoteSheet note={draftNote} onClose={vi.fn()} onOpenJournal={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: '## Plan\nCall' } });

  await waitFor(() => expect(held.create).toHaveBeenCalledOnce());
  expect(held.create).toHaveBeenCalledWith(held.db, 7, { spaceId: 5, title: DAY, body: '## Plan\nCall', journalDay: DAY }, expect.any(Number), 'random');
  expect(held.create.mock.calls[0]![2]).not.toHaveProperty('folderId');
  // The route is the note's now (`getId` keys it by id, not by day), and the ⋯ offers what a note offers.
  const params = () => (navRef.current as unknown as { getRootState(): { routes: Array<{ params?: object }> } }).getRootState().routes.at(-1)!.params;
  await waitFor(() => expect(params()).toMatchObject({ id: -7 }));
  expect(screen.getByTestId('menu-pin')).toBeTruthy();

  // More typing is an ordinary edit of that note, on the body as it was made; never a second create.
  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: '## Plan\nCall them' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.create).toHaveBeenCalledOnce();
  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, -7, { body: '## Plan\nCall them' }, undefined, { body: '## Plan\nCall' });
});

it('typing in the body and closing at once still makes one note holding the text, and edits nothing twice', async () => {
  const onClose = vi.fn();
  render(<NoteSheet note={draftNote} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: 'Quick' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.create).toHaveBeenCalledExactlyOnceWith(held.db, 7, { spaceId: 5, title: DAY, body: 'Quick', journalDay: DAY }, expect.any(Number), 'random');
  expect(held.edit).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
});

it('a retitled day makes the note with that title and the template as it stood; the day typed back, or a blank, makes nothing', async () => {
  render(<NoteSheet note={draftNote} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: DAY } });
  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: '   ' } });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(held.create).not.toHaveBeenCalled();

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: ' Stand-up notes ' } });
  await waitFor(() => expect(held.create).toHaveBeenCalledOnce());
  expect(held.create).toHaveBeenCalledWith(held.db, 7, { spaceId: 5, title: 'Stand-up notes', body: '## Plan', journalDay: DAY }, expect.any(Number), 'random');
});

it('a create that fails says so, makes no note, and the next change tries again', async () => {
  held.create.mockRejectedValueOnce(new Error('disk'));
  render(<NoteSheet note={draftNote} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: 'a' } });
  expect((await screen.findByTestId('note-sheet-error')).textContent).toBe(words.saveFailed);
  expect(screen.queryByTestId('menu-pin')).toBeNull();

  fireEvent.change(screen.getByTestId('note-sheet-rich'), { target: { value: 'ab' } });
  await waitFor(() => expect(held.create).toHaveBeenCalledTimes(2));
  expect(held.create.mock.calls[1]![2]).toMatchObject({ body: 'ab' });
});

it('offers Report only where the workspace has somebody else in it', async () => {
  const offered = () => held.menu.flatMap((group) => group.items).some((item) => item.key === 'report');
  held.row = { body: 'Stored', space_id: null };
  held.app = { transport: vi.fn(async () => ({ status: 200, headers: {}, body: {} })), offline: false };
  held.people = [{ id: 1, name: 'Ada', initials: 'A' }];
  const { unmount } = render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-menu');
  expect(offered()).toBe(false);

  unmount();
  held.people = [{ id: 1, name: 'Ada', initials: 'A' }, { id: 2, name: 'Sam', initials: 'S' }];
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await vi.waitFor(() => expect(offered()).toBe(true));
});
