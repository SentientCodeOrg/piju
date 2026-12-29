// @vitest-environment jsdom
/**
 * U, P4 of `dev-docs/2026-10-06-phone-live-editing-plan.md`: `NoteSheet` while its box is bound to a live room —
 * M4's save model (one test per row), M5's presence, the display text (§3.2). The box is its props: the room's
 * callbacks are driven by hand, `leave()`/`write()` answer what a test sets, and an unmount with `held.undelivered`
 * is the relay's receipt saying Node may lack the draft. `NoteSheet.test.tsx` (unedited) is the sheet outside a room.
 */
import React from 'react';
import { act, cleanup, fireEvent, render as mount, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CommonActions, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

const held = vi.hoisted(() => ({
  os: 'ios',
  edit: vi.fn(async (..._args: unknown[]) => ({ seq: 1 })),
  touch: vi.fn(),
  alert: vi.fn(),
  del: vi.fn(async (..._args: unknown[]) => ({ seq: 2 })),
  row: { body: 'Stored', space_id: 1 } as { body: string | null; space_id: number | null },
  rev: 0,
  db: { get: async (sql: string, _args: unknown[]): Promise<unknown> => (sql.startsWith('select title') ? { title: 'Row title' } : held.row) },
  app: {} as Record<string, unknown>,
  queue: [] as Array<{ type: string; args: Record<string, unknown> }>,
  presence: vi.fn(async (..._args: unknown[]): Promise<Record<string, unknown>> => ({ editors: [], updated_at: null, updated_by: null, updated_by_name: null })),
  fresh: vi.fn(async (..._args: unknown[]) => true),
  post: vi.fn(async (_transport: unknown, _tenant: unknown, path: string): Promise<Record<string, unknown>> =>
    (path.includes('/ai/') ? { success: true, text: 'A summary', base: 'Stored' } : { success: true })),
  read: vi.fn(async (_transport: unknown, path: string): Promise<unknown> => (path.endsWith('/versions')
    ? { versions: [{ id: 3, written_by_name: 'Ana', written_at: '2026-10-01', preview: 'Older' }] } : { body: 'Older body' })),
  shareExport: vi.fn(async (..._args: unknown[]) => undefined),
  /** The box: its latest props, its text, how often it mounted, and what its handle answers. */
  box: null as null | Record<string, any>,
  text: '',
  mounts: 0,
  left: null as null | Record<string, unknown>,
  /** What the page posts before its `left`: `abandon()`'s `room{bound:false}`, by the bridge's order. */
  before: null as null | (() => void),
  leave: vi.fn(),
  write: vi.fn(async (..._args: unknown[]) => true),
  /** At unmount: the receipt says Node may lack the draft (M12). */
  undelivered: false,
}));
held.leave.mockImplementation(async () => { held.before?.(); return held.left; });

vi.mock('react-native', async () => ({
  ...(await import('react-native-web' as string)), ...await import('@piju/ui'),
  Platform: { get OS() { return held.os; }, select: (options: Record<string, unknown>) => options.ios ?? options.default },
  Keyboard: { addListener: () => ({ remove: () => {} }), dismiss: vi.fn() },
  Alert: { alert: held.alert },
  Clipboard: { setString: vi.fn() },
  TextInput: ({ value, defaultValue, onChangeText, testID }: { value?: string; defaultValue?: string; onChangeText: (value: string) => void; testID: string }) =>
    <textarea data-testid={testID} defaultValue={value ?? defaultValue} onChange={(e) => onChangeText(e.target.value)} />,
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('../theme', () => ({ colour: {}, radius: {}, space: {}, text: {}, themed: () => ({}) }));
vi.mock('../icons', () => ({ Glyph: () => null, ICON: {} }));
vi.mock('../surface', () => ({ Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../parts', () => ({ useNotice: () => () => undefined }));
vi.mock('../state', () => ({
  useApp: () => ({ db: held.db, locale: 'en', touch: held.touch, ...held.app }),
  useView: (read: (app: unknown) => Promise<unknown>, deps: unknown[]) => {
    const [value, setValue] = React.useState<unknown>(null);
    React.useEffect(() => {
      void read({ db: { get: async () => held.row, all: async () => [] } }).then(setValue);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [...deps, held.rev]);

    return value;
  },
}));
vi.mock('@piju/core/view/backlinks', () => ({ backlinks: async () => [] }));
vi.mock('../openHref', () => ({ openHref: vi.fn() }));
vi.mock('@piju/core/actions/write', () => ({ editNote: held.edit, deleteNote: held.del, pinNote: vi.fn(), removeAttachment: vi.fn() }));
vi.mock('@piju/core/view/notes', () => ({ noteFiles: async () => [] }));
vi.mock('@piju/core/store/queue', () => ({ entries: async () => held.queue }));
vi.mock('@piju/core/store/freshNote', async (original) => ({ ...(await original<object>()), writeFreshNote: held.fresh }));
vi.mock('@piju/core/wire/online', () => ({ notePresence: held.presence, post: held.post, read: held.read }));
vi.mock('@piju/core/wire/batch', () => ({ mintIdempotencyKey: () => 'key' }));
vi.mock('../platform', () => ({ deviceRandomBytes: 'random', deviceFileFetcher: 'fetcher', deviceFileText: vi.fn(), shareDeviceFile: vi.fn() }));
vi.mock('../attach', () => ({ attachToNote: vi.fn() }));
vi.mock('../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
// A day note's header has its own suite; its calendar reads reach `expo-calendar`, which wants a bare `__DEV__`.
vi.mock('../sheets/NoteJournalHeader', () => ({ NoteJournalHeader: () => null }));
vi.mock('../MoreMenu', () => ({
  MoreMenu: ({ groups }: { groups: Array<{ items: Array<{ key: string; label: string; onPress(): void; submenu?: Array<{ key: string; label: string; onPress(): void }> }> }> }) => (
    <div data-testid="note-sheet-menu">
      {groups.flatMap((group) => group.items).flatMap((item) => item.submenu ?? [item]).map((item) => (
        <button key={item.key} data-testid={`menu-${item.key}`} onClick={() => item.onPress()}>{item.label}</button>
      ))}
    </div>
  ),
  TitleMenu: ({ groups, testID, children }: { groups: Array<{ items: Array<{ key: string; label: string; onPress(): void }> }>; testID: string; children: React.ReactNode }) => (
    <div data-testid={testID}>
      {children}
      {groups.flatMap((group) => group.items).map((item) => <button key={item.key} data-testid={`${testID}-${item.key}`} onClick={() => item.onPress()}>{item.label}</button>)}
    </div>
  ),
}));
vi.mock('../noteShare', () => ({ shareExport: held.shareExport, sharePublicly: vi.fn() }));
vi.mock('../task-attachment-open', () => ({ fetchAttachment: vi.fn() }));
vi.mock('../sheets/host', () => ({ useSheet: () => vi.fn() }));
vi.mock('../sheets/ContextMenu', () => ({ CORNER: { x: 0, y: 0 }, pointOf: () => undefined, ContextMenu: () => null }));
vi.mock('@piju/core/store/apply', () => ({ onNoteAdopted: () => () => {} }));
vi.mock('@piju/core/store/store', () => ({ storedPeople: async () => [] }));
vi.mock('../editor/RichEditorView', () => ({
  belowFloor: () => false,
  RichEditorView: React.forwardRef((props: Record<string, any>, ref) => {
    const live = React.useRef(props);
    live.current = props;
    held.box = props;
    React.useImperativeHandle(ref, () => ({
      flush: async () => held.text,
      blur: vi.fn(), clear: vi.fn(), focus: vi.fn(), command: vi.fn(), reveal: vi.fn(),
      leave: held.leave, write: held.write,
    }));
    React.useEffect(() => {
      held.mounts += 1;
      held.text = live.current.stored;
      live.current.onSeeded(live.current.stored);
      // The page is gone: the relay's receipt (M12) on the box's LAST props, as `RichEditorView`'s own unmount.
      return () => { if (held.undelivered) void live.current.room?.undelivered(); };
    }, []);

    return <div data-testid="note-sheet-rich" />;
  }),
}));

import { NoteSheet } from '../sheets/NoteSheet';

const note = { tenantId: 7, id: 20, title: 'Old title', preview: null, pinned: false, updatedAt: null, folderId: null, folderName: null };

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
const goBack = () => act(async () => { navRef.current?.dispatch(CommonActions.goBack()); });

const transport = vi.fn(async () => ({ status: 404, headers: {}, body: null }));
const onlineApp = () => { held.app = { transport, offline: false, syncAfter: vi.fn(async () => {}) }; };

/** The box mounted, seeded and bound. */
async function bound() {
  const onClose = vi.fn();
  const view = render(<NoteSheet note={note} onClose={onClose} />);
  await screen.findByTestId('note-sheet-rich');
  await act(async () => held.box!.onRoom(true));

  return { onClose, pulled: () => { held.rev += 1; view.rerender(<NoteSheet note={note} onClose={onClose} />); } };
}
/** A local edit while bound: its `input` carries `sent`. */
const input = (text: string) => act(async () => { held.text = text; held.box!.onInput(text, true); });
const stored = (markdown: string, at: string | null = null) => act(async () => held.box!.onStored(markdown, at));
const bodies = () => held.edit.mock.calls.filter((call) => (call[3] as { body?: string }).body !== undefined);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  held.os = 'ios';
  held.row = { body: 'Stored', space_id: 1 };
  held.app = {};
  held.queue = [];
  held.box = null;
  held.left = null;
  held.before = null;
  held.undelivered = false;
  held.mounts = 0;
  for (const fn of [held.edit, held.del, held.alert, held.touch, held.fresh, held.post, held.read, held.shareExport, held.leave, held.write]) fn.mockClear();
  held.presence.mockReset();
  held.presence.mockImplementation(async () => ({ editors: [], updated_at: null, updated_by: null, updated_by_name: null }));
});

it('passes the room to the box: the note\'s id, and an undelivered that queues nothing without a draft', async () => {
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');

  expect(held.box!.room).toMatchObject({ doc: 'note', id: 20 });
  await act(async () => { await held.box!.room.undelivered(); });
  expect(held.edit).not.toHaveBeenCalled();
});

// M4 row: the ✕. The key mutation: drop the bound guard on ✕ and the body goes out as `note.update`.
it('✕ bound: a renamed title alone, then leave; a left that is neither keep nor fork saves no body', async () => {
  const { onClose } = await bound();
  await input('Stored and mine');
  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: 'New title' } });
  held.left = { type: 'left', seq: 1, text: 'Stored and mine', stored: 'Stored and mine', keep: false, fork: false };

  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.leave).toHaveBeenCalledOnce();
  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { title: 'New title' });
  expect(onClose).toHaveBeenCalledOnce();
});

// M4 row: iOS held back is the ✕'s path.
it('iOS held back bound: left.fork saves the text as a copy on the room\'s stored (fork: true)', async () => {
  await bound();
  await input('Mine');
  held.left = { type: 'left', seq: 1, text: 'Mine', stored: 'Peer', keep: true, fork: true };

  await goBack();

  await waitFor(() => expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'Mine' }, undefined, { body: 'Peer' }, true));
  expect(await screen.findByTestId('home-screen')).toBeTruthy();
});

it('✕ bound: left.keep without fork (left while not synced) is a plain based save', async () => {
  await bound();
  await input('Mine');
  held.left = { type: 'left', seq: 1, text: 'Mine', stored: 'Peer', keep: true, fork: false };
  // Our own `leave` ends the room first: that `room{keep}` is the `left`'s to act on, never a second (fork) save.
  held.before = () => held.box!.onRoom(false, 'Peer', true);

  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'Mine' }, undefined, { body: 'Peer' });
});

it('✕ bound with no left in time saves nothing itself: the unmount\'s receipt saves the draft on its base', async () => {
  await bound();
  await stored('S1');
  await input('Mine');
  held.undelivered = true;
  // The real page's `abandon()` posts `room{bound:false}` at once, before the `left` that never comes.
  held.before = () => held.box!.onRoom(false, 'S1', false);

  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));
  expect(held.edit).not.toHaveBeenCalled();
  cleanup();

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'Mine' }, undefined, { body: 'S1' });
});

it('✕ bound: a left answers for the draft, so an undelivered receipt after it saves nothing more', async () => {
  await bound();
  await input('Mine');
  held.before = () => held.box!.onRoom(false, 'Mine', false);
  held.left = { type: 'left', seq: 1, text: 'Mine', stored: 'Mine', keep: false, fork: false };
  held.undelivered = true;

  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));
  cleanup();

  expect(held.edit).not.toHaveBeenCalled();
});

it('✕ bound: a body save that fails after left draws the box again on the words, and the next ✕ saves them on their base', async () => {
  const { onClose } = await bound();
  await input('Mine');
  held.before = () => held.box!.onRoom(false, 'Peer', true);
  held.left = { type: 'left', seq: 1, text: 'Mine', stored: 'Peer', keep: true, fork: false };
  held.edit.mockRejectedValueOnce(new Error('disk'));

  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(screen.getByTestId('note-sheet-error').textContent).toBe('Could not save');
  expect(onClose).not.toHaveBeenCalled();
  await waitFor(() => expect(held.mounts).toBe(2));
  // What the new box is seeded with: the words, on their base.
  expect(held.box!.draft).toBe('Mine');
  expect(held.box!.baseline()).toBe('Peer');

  held.text = 'Mine';
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));
  expect(held.edit).toHaveBeenLastCalledWith(held.db, 7, 20, { body: 'Mine' }, undefined, { body: 'Peer' });
  expect(onClose).toHaveBeenCalledOnce();
});

// M4 row: the ✓.
it('✓ bound saves the title only, never leaves, and draws no ✓ for body edits alone', async () => {
  await bound();
  await input('Mine');
  expect(screen.queryByTestId('note-sheet-save')).toBeNull();

  fireEvent.change(screen.getByTestId('note-sheet-title'), { target: { value: 'New title' } });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-save')));
  await act(async () => held.box!.onAcked());

  await waitFor(() => expect(screen.getByTestId('note-sheet-save-state')).toBeTruthy());
  expect(held.leave).not.toHaveBeenCalled();
  expect(bodies()).toEqual([]);
  expect(held.edit).toHaveBeenCalledWith(held.db, 7, 20, { title: 'New title' }, undefined, { body: 'Stored' });
});

// M4 row: Android, which cannot be held.
it('Android bound: a stored after the last input, then an undelivered swipe — a based save on the EARLIER stored', async () => {
  held.os = 'android';
  await bound();
  await stored('S1');
  await input('Mine');
  await stored('S2');
  held.undelivered = true;

  await goBack();
  expect(screen.getByTestId('home-screen')).toBeTruthy();
  cleanup();

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'Mine' }, undefined, { body: 'S1' });
});

it('Android bound: a delivered receipt saves no body', async () => {
  held.os = 'android';
  await bound();
  await input('Mine');

  await goBack();
  expect(screen.getByTestId('home-screen')).toBeTruthy();
  cleanup();

  expect(held.edit).not.toHaveBeenCalled();
});

it('acked clears the draft: an undelivered receipt after it has nothing to save', async () => {
  held.os = 'android';
  await bound();
  await input('Mine');
  await act(async () => held.box!.onAcked());
  held.undelivered = true;

  await goBack();
  cleanup();

  expect(held.edit).not.toHaveBeenCalled();
});

// M4 row: the verbs that read the server copy.
it('a download while bound saves no body and waits for acked before it reads', async () => {
  onlineApp();
  await bound();
  await input('Mine');

  await act(async () => fireEvent.click(screen.getByTestId('menu-share-md')));
  expect(held.shareExport).not.toHaveBeenCalled();
  await act(async () => held.box!.onAcked());

  await waitFor(() => expect(held.shareExport).toHaveBeenCalledOnce());
  expect(held.edit).not.toHaveBeenCalled();
});

it('AI Insert while bound is one write transaction at the top: no note.update, no reload', async () => {
  held.row = { body: 'Stored', space_id: 1 };
  onlineApp();
  held.app = { ...held.app, transport: vi.fn(async (request: { path: string }) => (request.path.endsWith('/ai')
    ? { status: 200, headers: {}, body: { success: true, notes: true, tasks: false } } : { status: 404, headers: {}, body: null })) };
  await bound();

  await act(async () => fireEvent.click(await screen.findByTestId('menu-ai-summary')));
  await act(async () => fireEvent.click(await screen.findByTestId('note-sheet-ai-action-0')));

  expect(held.write).toHaveBeenCalledExactlyOnceWith('A summary', 'top');
  expect(held.edit).not.toHaveBeenCalled();
  expect(held.mounts).toBe(1);
});

it('a History restore while bound does not re-seed the box: the room folds it in', async () => {
  onlineApp();
  const { pulled } = await bound();

  fireEvent.click(await screen.findByTestId('menu-history'));
  fireEvent.click(await screen.findByTestId('note-sheet-history-row-3'));
  await screen.findByText('Older body');
  held.row = { body: 'Older body', space_id: 1 };
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-history-restore')));

  await waitFor(() => expect(held.post).toHaveBeenCalledWith(transport, 7, 'notes/20/versions/3/restore', {}, 'key'));
  await act(async () => pulled());
  expect(held.mounts).toBe(1);
});

// M4 row: Node ends the room while the sheet is open.
it('a room Node ended with keep: the box\'s text goes now as a copy on the room\'s stored', async () => {
  await bound();
  await input('Mine');

  await act(async () => held.box!.onRoom(false, 'Peer', true));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'Mine' }, undefined, { body: 'Peer' }, true);
});

it('a room Node ended without keep: no save, and the next ✕ saves a later edit on the room\'s stored', async () => {
  await bound();
  await input('Mine');
  await act(async () => held.box!.onRoom(false, 'Mine', false));
  expect(held.edit).not.toHaveBeenCalled();

  // Unbound now: the box's `input` carries no `sent`, and the ✕ is today's save.
  await act(async () => { held.text = 'Mine, more'; held.box!.onInput('Mine, more'); });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'Mine, more' }, undefined, { body: 'Mine' });
});

// M4 row: a page that came back after a process death.
it('a page that came back is seeded with the draft on its own base; its first ticket\'s keep saves it once', async () => {
  await bound();
  await stored('S1');
  await input('Mine');
  await stored('S2');
  await act(async () => held.box!.onText('Mine, and the peer'));

  // What `RichEditorView` reads at the new life's seed: the draft, never the display text.
  expect(held.box!.draft).toBe('Mine');
  expect(held.box!.baseline()).toBe('S1');
  await act(async () => held.box!.onSeeded('S1'));
  await act(async () => { await held.box!.room.undelivered(); });

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'Mine' }, undefined, { body: 'S1' });
  // The new life never bound (its ticket answered null): the ✕ is today's save, on what was just queued.
  await act(async () => { held.text = 'Mine, more'; held.box!.onInput('Mine, more'); });
  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));
  expect(held.edit).toHaveBeenLastCalledWith(held.db, 7, 20, { body: 'Mine, more' }, undefined, { body: 'Mine' });
});

it('a page that came back, ✕ before its own room: one save of the draft on its own base, and the receipt saves it no more', async () => {
  await bound();
  await stored('S1');
  await input('Mine');
  await stored('S2');
  // The new life seeds, unbound until its own room; the dead life's receipt says undelivered at the unmount.
  await act(async () => held.box!.onSeeded('S1'));
  held.undelivered = true;

  await act(async () => fireEvent.click(screen.getByTestId('note-sheet-close')));
  cleanup();

  expect(held.edit).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20, { body: 'Mine' }, undefined, { body: 'S1' });
});

it('bound, a page that comes back with no draft is seeded on the last stored', async () => {
  await bound();
  await stored('S1');

  expect(held.box!.draft).toBeNull();
  expect(held.box!.baseline()).toBe('S1');
});

// M4 row: the viewer.
it('a viewer\'s box keeps its key while bound — a store writing the row remounts nothing — and passes the room', async () => {
  const viewer = () => <NoteSheet note={{ ...note, canEdit: false }} onClose={vi.fn()} />;
  const view = render(viewer());
  await screen.findByTestId('note-sheet-rich');
  expect(held.box!.room).toMatchObject({ doc: 'note', id: 20 });
  await act(async () => held.box!.onRoom(true));

  held.row = { body: 'Peer typed', space_id: 1 };
  held.rev += 1;
  view.rerender(viewer());
  await waitFor(() => expect(held.box!.stored).toBe('Peer typed'));
  expect(held.mounts).toBe(1);

  // Out of the room it reads the stored text again.
  await act(async () => held.box!.onRoom(false));
  await waitFor(() => expect(held.mounts).toBe(2));
});

// M5.
it('a stored writes the local row with the row\'s own title', async () => {
  await bound();

  await stored('Room words', '2026-10-06T10:00:00Z');

  await waitFor(() => expect(held.fresh).toHaveBeenCalledWith(held.db, { tenantId: 7, id: 20, title: 'Row title', body: 'Room words', updatedAt: '2026-10-06T10:00:00Z' }));
});

it('the ping never reloads while bound yet sets the chips, and the next beat sends the last stored\'s stamp', async () => {
  vi.useFakeTimers({ toFake: ['setInterval'] });
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');
  await act(async () => held.box!.onRoom(true));
  expect(held.presence).toHaveBeenCalledOnce();
  held.presence.mockResolvedValue({ editors: [{ id: 3, name: 'Ana', client: 'web' }], updated_at: '2026-10-06T09:00:00Z', updated_by: 3, updated_by_name: 'Ana', title: 'Old title', body: 'Fresh' });

  await act(async () => { vi.advanceTimersByTime(10_000); });

  expect((await screen.findByTestId('note-sheet-editors')).textContent).toBe('Ana is editing');
  expect(held.fresh).not.toHaveBeenCalled();
  expect(screen.queryByTestId('note-sheet-held')).toBeNull();
  expect(held.mounts).toBe(1);

  await stored('Room words', '2026-10-06T10:00:00Z');
  await act(async () => { vi.advanceTimersByTime(10_000); });

  expect(held.presence).toHaveBeenLastCalledWith(transport, 20, false, '2026-10-06T10:00:00Z');
});

it('while bound the ping never moves seen past a body it did not adopt: once the room ends, the next beat asks again', async () => {
  vi.useFakeTimers({ toFake: ['setInterval'] });
  onlineApp();
  render(<NoteSheet note={note} onClose={vi.fn()} />);
  await screen.findByTestId('note-sheet-rich');
  await act(async () => held.box!.onRoom(true));
  held.presence.mockResolvedValue({ editors: [], updated_at: '2026-10-06T09:00:00Z', updated_by: 3, updated_by_name: 'Ana', title: 'Old title', body: 'Fresh' });
  await act(async () => { vi.advanceTimersByTime(10_000); });

  // The room ends before Node stored that body.
  await act(async () => held.box!.onRoom(false, 'Stored', false));
  await act(async () => { vi.advanceTimersByTime(10_000); });

  expect(held.presence).toHaveBeenLastCalledWith(transport, 20, false, null);
});

// §3.2: the headings menu reads the display text.
it('the headings menu follows a peer\'s heading (text)', async () => {
  await bound();
  expect(screen.queryByTestId('note-sheet-contents')).toBeNull();

  await act(async () => held.box!.onText('# Mine\n\n# Peer'));

  expect(screen.getByTestId('note-sheet-contents-h1').textContent).toBe('Peer');
});

it('a bound note deleted from ⋯ queues no draft after it: the receipt finds none', async () => {
  await bound();
  await input('Mine');
  held.undelivered = true;

  fireEvent.click(screen.getByTestId('menu-delete'));
  const buttons = held.alert.mock.calls[0]![2] as Array<{ onPress?: () => void }>;
  await act(async () => buttons[buttons.length - 1]!.onPress!());
  cleanup();

  expect(held.del).toHaveBeenCalledExactlyOnceWith(held.db, 7, 20);
  expect(held.edit).not.toHaveBeenCalled();
});
