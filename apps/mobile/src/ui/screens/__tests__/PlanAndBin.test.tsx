// @vitest-environment jsdom
/**
 * Plan with AI and the bin on the phone — online-only screens over the web's
 * own endpoints, and the `⋯` row that opens the first.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { taskDetailLabels, taskDetailT } from '@piju/ui/task-detail-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';

type Call = { method: string; path: string; body?: unknown };

const held = vi.hoisted(() => ({
  keyboard: 0,
  offline: false,
  paired: true,
  personalTenant: 9 as number | null,
  calls: [] as Call[],
  created: [] as unknown[],
  said: [] as string[],
  alerts: [] as { title: string; buttons: { text: string; onPress?: () => void }[] }[],
  plan: null as null | Record<string, (...args: never[]) => unknown> & { boards: { id: number }[]; tasks: unknown[]; selectedBoardId: number | null; statusMessage: string },
  trash: null as null | Record<string, (...args: never[]) => unknown> & { items: { id: number }[] },
  touched: 0,
  synced: 0,
  // Held open by a test that needs the reader to act while it reads.
  gate: null as null | Promise<void>,
  uploaded: null as null | { status: number; body: unknown },
  photo: null as null | (() => Promise<unknown>),
  settings: 0,
  bigFile: false,
  /** A binned note beside the task, sharing its id — the reason a note's row key is negative. */
  binNote: false,
}));

const transport = async (request: Call) => {
  held.calls.push({ method: request.method, path: request.path, body: request.body });
  if (request.path === '/api/v1/plan/extract') {
    if (held.gate) await held.gate;
    return { status: 200, headers: {}, body: { success: true, space_id: (request.body as { space_id: number }).space_id, tasks: [{ title: 'Book the hall', priority: 'high' }, { title: 'Skip me' }], sections: [], labels: [] } };
  }
  if (request.path.startsWith('/api/v1/trash') && request.method === 'GET') {
    const task = { id: 7, title: 'Old', space_name: 'Gala', subtask_count: 0, deleted_by: null, deleted_by_you: true, days_left: 3, viewer_can_restore: true };
    const items = held.binNote ? [{ ...task, kind: 'task' }, { ...task, kind: 'note', title: 'Old note' }] : [task];

    return { status: 200, headers: {}, body: { success: true, items, term: null, retentionDays: 90, maxSearch: 100 } };
  }

  return { status: 200, headers: {}, body: { success: true, restored: 1 } };
};

// `BinScreen`'s pinned bulk bar reads the tab bar's own clearance
// (`useTabBarInset`, over `../../tabBarInset`), which reads a real safe-area
// inset off this — every other screen test mocks it the same way.
vi.mock('react-native-keyboard-controller', () => ({
  useKeyboardState: (pick: (s: { isVisible: boolean; height: number }) => number) => pick({ isVisible: held.keyboard > 0, height: held.keyboard }),
}));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
vi.mock('react-native', async () => ({
  ...(await import('@piju/ui')),
  Linking: { openSettings: async () => { held.settings += 1; } },
  Alert: { alert: (title: string, _body: string, buttons: { text: string; onPress?: () => void }[]) => held.alerts.push({ title, buttons }) },
}));
vi.mock('../../theme', () => ({
  colour: new Proxy({}, { get: () => '#000' }),
  space: new Proxy({}, { get: () => 8 }),
  text: new Proxy({}, { get: () => ({}) }),
  shadow: {},
  themed: (factory: () => unknown) => factory(),
}));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80 }));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { inline: 16 } }));
vi.mock('../../attach', () => {
  class CameraDenied extends Error {}

  return {
    CameraDenied,
    takePhoto: vi.fn(async () => (held.photo ? held.photo() : { uri: 'file:///page.jpg', name: 'page.jpg', type: 'image/jpeg', size: 10 })),
    pickDocument: vi.fn(async () => ({ uri: 'file:///brief.pdf', name: 'brief.pdf', type: 'application/pdf', size: held.bigFile ? 6 * 1024 * 1024 : 10 })),
  };
});
vi.mock('../../platform', () => ({ deviceRandomBytes: (n: number) => new Uint8Array(n), deviceUploader: vi.fn(async () => held.uploaded) }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../parts', () => ({
  Muted: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  useNotice: () => (line: string) => held.said.push(line),
}));
// The phone's own quick-add list, answered from its store.
vi.mock('@piju/ui/components/app/quickAdd/localPort', () => ({
  localQuickAddPort: () => ({
    loadBoards: async () => ({ personal: { id: 1, name: 'My tasks' }, boards: [{ id: 4, name: 'Gala', workspace: 'ALI', tenant_id: 3 }], preferred: 3 }),
  }),
}));
vi.mock('@piju/core/actions/write', () => ({ createTask: vi.fn(async (_db: unknown, tenantId: number, task: unknown) => { held.created.push({ tenantId, task }); }) }));
vi.mock('@piju/ui/components/app/plan/PlanWithAiModal', () => ({
  PlanWithAiModal: (props: NonNullable<typeof held.plan>) => { held.plan = props; return <p>plan-modal {props.statusMessage}</p>; },
}));
vi.mock('@piju/ui/components/TrashView', () => ({
  TrashView: (props: NonNullable<typeof held.trash>) => { held.trash = props; return <p>trash-view</p>; },
}));
vi.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
// One store, as the app's: a fresh object per render would re-run the board read for ever.
const db = { get: async (_sql: string, [id]: number[]) => ({ tenant_id: id === 1 ? held.personalTenant : 3 }) };
vi.mock('../../state', () => ({
  useApp: () => ({
    locale: 'en', offline: held.offline, transport, serverUrl: 'https://piju.test', pairing: held.paired ? { token: 't' } : null,
    db,
    touch: async () => { held.touched += 1; }, syncNow: async () => { held.synced += 1; },
  }),
}));

import { PlanWithAiScreen } from '../PlanWithAiScreen';
import { BinScreen } from '../BinScreen';
import { planWithAiRow } from '../../planWithAiRow';
import { Glyph } from '../../icons';

/**
 * ⚠️ `toBeTruthy()` ALONE PASSES FOR THE OLD BUG TOO — an uncoloured
 * `<Text>✕</Text>` is also a truthy React element. What actually changed is
 * that every icon is now a `Glyph` carrying an explicit `color`; this is what
 * would fail if a future edit went back to a bare `<Text>` or dropped the
 * colour prop.
 */
function isColouredGlyph(node: unknown): boolean {
  return (
    React.isValidElement(node) &&
    node.type === Glyph &&
    typeof (node.props as { color?: unknown }).color === 'string' &&
    (node.props as { color: string }).color !== ''
  );
}

const t = taskDetailT('en');
const offlineLine = taskDetailLabels('en').needsConnection;

afterEach(() => {
  cleanup();
  Object.assign(held, { keyboard: 0, offline: false, paired: true, personalTenant: 9, gate: null, uploaded: null, photo: null, settings: 0, bigFile: false, calls: [], created: [], said: [], alerts: [], plan: null, trash: null, touched: 0, synced: 0, binNote: false });
});

it('the ⋯ row opens Plan with AI online, and offline stays dimmed saying why', () => {
  const open = vi.fn();
  const online = planWithAiRow('en', false, open);
  online.onPress();
  expect(online).toMatchObject({ label: t('ai_extract_title'), disabled: false, detail: undefined });
  expect(open).toHaveBeenCalledTimes(1);

  const offline = planWithAiRow('en', true, open);
  offline.onPress();
  expect(offline).toMatchObject({ disabled: true, detail: offlineLine });
  expect(open).toHaveBeenCalledTimes(1);
});

it('Plan with AI lifts its foot clear of the keyboard', () => {
  held.keyboard = 300;
  render(<PlanWithAiScreen spaceId={4} onClose={vi.fn()} onAdded={vi.fn()} />);

  expect(getComputedStyle(screen.getByTestId('plan-with-ai-screen')).paddingBottom).toBe('300px');
});

it('Plan with AI offline keeps the page, says it needs a connection, and asks nothing', async () => {
  held.offline = true;
  render(<PlanWithAiScreen spaceId={4} onClose={vi.fn()} onAdded={vi.fn()} />);

  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));
  expect(held.plan?.statusMessage).toBe(offlineLine);
  act(() => { (held.plan!.onChangeMaterialText as (text: string) => void)('Minutes'); });
  act(() => { (held.plan!.onExtract as () => void)(); });
  expect(held.calls).toEqual([]);
});

it('Plan with AI adds a review in hand after the connection went, since the creates queue', async () => {
  const onClose = vi.fn();
  const view = render(<PlanWithAiScreen spaceId={4} onClose={onClose} onAdded={vi.fn()} />);
  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));
  act(() => { (held.plan!.onChangeMaterialText as (text: string) => void)('Minutes'); });
  act(() => { (held.plan!.onExtract as () => void)(); });
  await waitFor(() => expect(held.plan?.tasks).toHaveLength(2));

  held.offline = true;
  view.rerender(<PlanWithAiScreen spaceId={4} onClose={onClose} onAdded={vi.fn()} />);
  expect(held.plan?.statusMessage).toBe('');
  await act(async () => { (held.plan!.onAccept as () => void)(); });

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(held.created).toHaveLength(2);
});

it('Plan with AI adds once however fast Add is pressed twice', async () => {
  render(<PlanWithAiScreen spaceId={4} onClose={vi.fn()} onAdded={vi.fn()} />);
  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));
  act(() => { (held.plan!.onChangeMaterialText as (text: string) => void)('Minutes'); });
  act(() => { (held.plan!.onExtract as () => void)(); });
  await waitFor(() => expect(held.plan?.tasks).toHaveLength(2));

  const accept = held.plan!.onAccept as () => void;
  await act(async () => { accept(); accept(); });

  await waitFor(() => expect(held.created).toHaveLength(2));
});

it('Plan with AI drops an answer about a board the reader left while it was reading', async () => {
  let open: () => void = () => {};
  held.gate = new Promise((resolve) => { open = resolve; });
  render(<PlanWithAiScreen spaceId={4} onClose={vi.fn()} onAdded={vi.fn()} />);
  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));
  act(() => { (held.plan!.onChangeMaterialText as (text: string) => void)('Minutes'); });
  act(() => { (held.plan!.onExtract as () => void)(); });

  act(() => { (held.plan!.onSelectBoard as (id: number) => void)(1); });
  await act(async () => { open(); });

  await waitFor(() => expect(held.plan?.statusMessage).not.toBe(t('ai_extract_waiting')));
  expect(held.plan?.tasks).toEqual([]);
  expect(held.plan?.selectedBoardId).toBe(1);
});

it('Plan with AI prints the server\'s own too-big sentence, and its own only for the pre-upload refusal', async () => {
  held.uploaded = { status: 422, body: { success: false, error: 'file_too_big', message: 'The server says it is too big.' } };
  render(<PlanWithAiScreen spaceId={4} onClose={vi.fn()} onAdded={vi.fn()} />);
  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));

  (held.plan!.onTriggerBrowse as () => void)();
  await waitFor(() => expect((held.plan as unknown as { files: unknown[] }).files).toHaveLength(1));
  act(() => { (held.plan!.onExtract as () => void)(); });
  await waitFor(() => expect(held.plan?.statusMessage).toBe('The server says it is too big.'));

  held.bigFile = true;
  act(() => { (held.plan!.onRemoveFile as (i: number) => void)(0); });
  (held.plan!.onTriggerBrowse as () => void)();
  await waitFor(() => expect((held.plan as unknown as { files: { size: number }[] }).files[0]?.size).toBe(6 * 1024 * 1024));
  act(() => { (held.plan!.onExtract as () => void)(); });
  await waitFor(() => expect(held.plan?.statusMessage).toBe(t('ai_extract_file_too_big', { name: 'brief.pdf', size: 5 })));
});

it('Plan with AI answers a refused camera with its own sentence and a way to Settings', async () => {
  const { CameraDenied } = await import('../../attach');
  held.photo = async () => { throw new CameraDenied('no camera'); };
  render(<PlanWithAiScreen spaceId={4} onClose={vi.fn()} onAdded={vi.fn()} />);
  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));

  (held.plan!.onScan as () => void)();

  await waitFor(() => expect(held.plan?.statusMessage).toBe(t('ai_extract_camera_denied')));
  expect(held.alerts[0].title).toBe(t('ai_extract_camera_denied'));
  act(() => held.alerts[0].buttons[1].onPress?.());
  expect(held.alerts[0].buttons[1].text).toBe(t('ai_extract_open_settings'));
  await waitFor(() => expect(held.settings).toBe(1));
});

it('Plan with AI reads the boards, extracts, and adds the kept tasks as queued creates, then pulls', async () => {
  const onClose = vi.fn();
  const onAdded = vi.fn();
  render(<PlanWithAiScreen spaceId={4} onClose={onClose} onAdded={onAdded} />);

  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));
  expect(held.plan?.boards).toEqual([
    { id: 1, name: 'My tasks', workspace: null, tenantId: null, preferred: true },
    { id: 4, name: 'Gala', workspace: 'ALI', tenantId: 3, preferred: false },
  ]);
  expect((held.plan as unknown as { bare: boolean }).bare).toBe(true);

  act(() => { (held.plan!.onChangeMaterialText as (text: string) => void)('Minutes'); });
  act(() => { (held.plan!.onExtract as () => void)(); });
  await waitFor(() => expect(held.plan?.tasks).toHaveLength(2));
  expect(held.calls[0]).toMatchObject({ method: 'POST', path: '/api/v1/plan/extract', body: { space_id: 4, text: 'Minutes' } });

  act(() => { (held.plan!.onChangeTask as (i: number, patch: object) => void)(1, { keep: false }); });
  await act(async () => { (held.plan!.onAccept as () => void)(); });

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(held.created).toEqual([{ tenantId: 3, task: expect.objectContaining({ spaceId: 4, title: 'Book the hall', priority: 'high' }) }]);
  expect(onAdded).toHaveBeenCalledWith(t('ai_extract_added_one'));
  expect(held.synced).toBe(1);
});

it('Plan with AI asks before a board switch throws a review away', async () => {
  render(<PlanWithAiScreen spaceId={4} onClose={vi.fn()} onAdded={vi.fn()} />);
  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));
  act(() => { (held.plan!.onChangeMaterialText as (text: string) => void)('Minutes'); });
  act(() => { (held.plan!.onExtract as () => void)(); });
  await waitFor(() => expect(held.plan?.tasks).toHaveLength(2));

  act(() => { (held.plan!.onSelectBoard as (id: number) => void)(1); });
  expect(held.alerts[0].title).toBe(t('ai_extract_board_change_title'));
  expect(held.plan?.selectedBoardId).toBe(4);

  act(() => held.alerts[0].buttons[1].onPress?.());
  expect(held.plan?.selectedBoardId).toBe(1);
  expect(held.plan?.tasks).toEqual([]);
});

it('the bin says it needs a connection, and asks nothing, when offline', () => {
  held.offline = true;
  render(<BinScreen />);

  expect(screen.getByText(offlineLine)).toBeTruthy();
  expect(held.calls).toEqual([]);
});

it('the bin restores, re-reads and pulls; a purge asks first', async () => {
  render(<BinScreen />);
  await screen.findByText('trash-view');
  expect(held.trash?.items.map((item) => item.id)).toEqual([7]);

  // ⚠️ THE REGRESSION THIS GUARDS: `BinScreen` used to pass `null` for every
  // icon, so a row's own delete button drew empty and the bulk bar's ✕ was an
  // uncoloured `<Text>` invisible on the dark card. Every icon here must be a
  // `Glyph` with a real `color`, not `null` and not a bare `<Text>` — see
  // `isColouredGlyph` above.
  const item = held.trash?.items[0] as unknown as { restoreIcon: unknown; purgeIcon: unknown };

  expect(isColouredGlyph(item.restoreIcon)).toBe(true);
  expect(isColouredGlyph(item.purgeIcon)).toBe(true);
  expect(isColouredGlyph(held.trash?.dismissIcon)).toBe(true);
  expect(isColouredGlyph(held.trash?.emptyIcon)).toBe(true);
  expect(isColouredGlyph(held.trash?.noResultsIcon)).toBe(true);
  expect(isColouredGlyph(held.trash?.noRepeatIcon)).toBe(true);

  act(() => { (held.trash!.onRestore as (id: number) => void)(7); });
  await waitFor(() => expect(held.synced).toBe(1));
  expect(held.calls.map((call) => `${call.method} ${call.path}`)).toEqual(['GET /api/v1/trash?kinds=task,note', 'POST /api/v1/tasks/7/restore', 'GET /api/v1/trash?kinds=task,note']);
  expect(held.said).toEqual([t('trash_restored')]);

  act(() => { (held.trash!.onPurge as (id: number) => void)(7); });
  expect(held.alerts[0].title).toBe(t('trash_confirm_purge'));
  expect(held.calls.some((call) => call.path.endsWith('/purge'))).toBe(false);
  act(() => held.alerts[0].buttons[1].onPress?.());
  await waitFor(() => expect(held.calls.some((call) => call.path === '/api/v1/tasks/7/purge')).toBe(true));
});

it('the bin lists notes beside tasks, restores and purges them through the note routes, and bulk/empty name both kinds', async () => {
  held.binNote = true;
  render(<BinScreen />);
  await screen.findByText('trash-view');

  const items = held.trash!.items as unknown as Array<{ id: number; kindLabel?: string; kindIcon?: unknown }>;
  expect(items.map((item) => item.id)).toEqual([7, -7]);
  expect(items[0]!.kindLabel).toBeUndefined();
  expect(items[1]!.kindLabel).toBe(mobileLabels('en').trashKindNote);
  expect(isColouredGlyph(items[1]!.kindIcon)).toBe(true);

  act(() => { (held.trash!.onRestore as (id: number) => void)(-7); });
  await waitFor(() => expect(held.said).toEqual([mobileLabels('en').noteRestored]));
  expect(held.calls.some((call) => call.path === '/api/v1/notes/7/restore')).toBe(true);
  expect(held.calls.some((call) => call.path === '/api/v1/tasks/7/restore')).toBe(false);

  act(() => { (held.trash!.onPurge as (id: number) => void)(-7); });
  act(() => held.alerts[0]!.buttons[1]!.onPress?.());
  await waitFor(() => expect(held.calls.some((call) => call.path === '/api/v1/notes/7/purge')).toBe(true));

  act(() => { (held.trash!.onSelectAll as () => void)(); });
  fireEvent.click(within(screen.getByTestId('trash-bulk-bar')).getByText(t('trash_restore')));
  await waitFor(() => expect(held.calls.some((call) => call.path === '/api/v1/trash/bulk')).toBe(true));
  expect(held.calls.find((call) => call.path === '/api/v1/trash/bulk')!.body).toEqual({ task_ids: [7], note_ids: [7], kinds: ['task', 'note'], action: 'restore' });

  fireEvent.click(screen.getByTestId('bin-empty'));
  act(() => held.alerts.at(-1)!.buttons[1]!.onPress?.());
  await waitFor(() => expect(held.calls.find((call) => call.path === '/api/v1/trash/empty')?.body).toEqual({ kinds: ['task', 'note'] }));
});

it('the notes-only bin starts on the Notes filter, and Empty names the visible kind only', async () => {
  held.binNote = true;
  render(<BinScreen notesOnly />);
  await screen.findByText('trash-view');

  const filter = () => held.trash!.kindFilter as unknown as { value: string; onChange: (next: string) => void; labels: Record<string, string> };
  expect(held.calls[0]!.path).toBe('/api/v1/trash?kinds=note');
  expect(filter().value).toBe('note');
  expect(filter().labels).toEqual({ all: mobileLabels('en').filterAll, task: mobileLabels('en').filterTasks, note: mobileLabels('en').filterNotes });

  fireEvent.click(screen.getByTestId('bin-empty'));
  act(() => held.alerts.at(-1)!.buttons[1]!.onPress?.());
  await waitFor(() => expect(held.calls.find((call) => call.path === '/api/v1/trash/empty')?.body).toEqual({ kinds: ['note'] }));

  held.calls.length = 0;
  act(() => filter().onChange('task'));
  await waitFor(() => expect(held.calls[0]?.path).toBe('/api/v1/trash?kinds=task'));
  fireEvent.click(screen.getByTestId('bin-empty'));
  act(() => held.alerts.at(-1)!.buttons[1]!.onPress?.());
  await waitFor(() => expect(held.calls.find((call) => call.path === '/api/v1/trash/empty')?.body).toEqual({ kinds: ['task'] }));

  held.calls.length = 0;
  act(() => filter().onChange('all'));
  await waitFor(() => expect(held.calls[0]?.path).toBe('/api/v1/trash?kinds=task,note'));
});

/**
 * ⚠️ THE REGRESSION THIS GUARDS: the bulk bar used to sit INLINE inside
 * `TrashView`'s own scrolling list — off screen the moment a reader ticked a
 * row far enough down, and shifting every row under their finger were it
 * drawn above instead. `BinScreen` now tells `TrashView` to draw no bar at
 * all (`bulkBar="none"`, asserted on the props it hands the mock below) and
 * renders the real, unmocked `TrashBulkBar` itself — this is what proves it
 * actually appears once something is selected, not only that the prop was passed.
 */
it('pins its own TrashBulkBar once a row is ticked, and TrashView draws none inline', async () => {
  render(<BinScreen />);
  await screen.findByText('trash-view');

  expect(held.trash?.bulkBar).toBe('none');
  expect(screen.queryByTestId('trash-bulk-bar')).toBeNull();

  act(() => { (held.trash!.onToggle as (id: number) => void)(7); });

  expect(screen.getByTestId('trash-bulk-bar')).toBeTruthy();
  expect(screen.getByText('1')).toBeTruthy();

  act(() => { (held.trash!.onToggle as (id: number) => void)(7); });
  expect(screen.queryByTestId('trash-bulk-bar')).toBeNull();
});

it('Plan with AI never queues a task under no workspace, and says so', async () => {
  held.personalTenant = null;
  render(<PlanWithAiScreen spaceId={1} onClose={vi.fn()} onAdded={vi.fn()} />);
  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(1));
  act(() => { (held.plan!.onChangeMaterialText as (text: string) => void)('Minutes'); });
  act(() => { (held.plan!.onExtract as () => void)(); });
  await waitFor(() => expect(held.plan?.tasks).toHaveLength(2));

  await act(async () => { (held.plan!.onAccept as () => void)(); });

  expect(held.created).toEqual([]);
  expect(held.plan?.statusMessage).toBe(t('save_failed'));
});

it('Plan with AI says so rather than dropping a document it cannot upload', async () => {
  held.paired = false;
  render(<PlanWithAiScreen spaceId={4} onClose={vi.fn()} onAdded={vi.fn()} />);
  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));
  (held.plan!.onTriggerBrowse as () => void)();
  await waitFor(() => expect((held.plan as unknown as { files: unknown[] }).files).toHaveLength(1));

  act(() => { (held.plan!.onExtract as () => void)(); });

  expect(held.plan?.statusMessage).toBe(taskDetailLabels('en').openFileUnpaired);
  expect(held.calls.some((call) => call.path === '/api/v1/plan/extract')).toBe(false);
});

it('Plan with AI scans a page with the camera as its document', async () => {
  render(<PlanWithAiScreen spaceId={4} onClose={vi.fn()} onAdded={vi.fn()} />);
  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));
  expect((held.plan as unknown as { labelsText: { scanDocument: string } }).labelsText.scanDocument).toBe(t('ai_extract_scan'));

  (held.plan!.onScan as () => void)();

  await waitFor(() => expect((held.plan as unknown as { files: { name: string }[] }).files).toEqual([{ name: 'page.jpg', size: 10 }]));
});

it('Plan with AI seeded from a note (D6) starts on its text and its board', async () => {
  render(<PlanWithAiScreen spaceId={4} seed={'- Book the hall\n- Call Ana'} onClose={vi.fn()} onAdded={vi.fn()} />);

  await waitFor(() => expect(held.plan?.selectedBoardId).toBe(4));
  expect(held.plan?.materialText).toBe('- Book the hall\n- Call Ana');
});
