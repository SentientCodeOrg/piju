// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi, onTestFinished } from 'vitest';
import type { Card } from '@piju/core/view/cards';
import type { Filters } from '@piju/core/view/search';
import type { ContentSearch, NoteSearchHit } from '@piju/core/view/searchContent';

const recents = vi.hoisted(() => ({ list: ['previous search'] as string[] }));
const fixture = vi.hoisted(() => ({ card: {
  id: 1, tenantId: 10, spaceId: 7, spaceName: 'Roadmap', workspaceName: 'North', title: 'Open task',
  type: 'task', priority: 'none', dueDate: null, dueTime: null, durationMinutes: null,
  completedAt: null, parentTaskId: null, pending: false, local: false, done: false,
  late: false, when: null, labels: [], assignedTo: null, assignee: null, blockedCount: 0, blockedTooltip: '', openSubtasks: 0,
}, note: {
  id: 9, tenantId: 10, spaceId: 7, spaceName: 'Roadmap', workspaceName: 'North', title: 'Kickoff notes',
  preview: 'A local note preview', pinned: false, updatedAt: null, folderId: 4, folderName: 'Planning',
} }));
vi.mock('react-native', () => vi.importActual<typeof import('react-native')>('react-native-web'));
vi.mock('../../parts', () => ({
  AppBar: ({ title }: { title: string }) => <h1>{title}</h1>,
  // The stub forwards `on` as aria-selected (the real Chip's own contract is `Chip.test.tsx`'s).
  Chip: ({ label, onPress, on }: { label: string; onPress: () => void; on?: boolean }) => <button aria-selected={on} onClick={onPress}>{label}</button>,
  Button: ({ label, onPress }: { label: string; onPress: () => void }) => <button onClick={onPress}>{label}</button>,
}));
vi.mock('../../surface', () => ({ RAIL_CLEARANCE: 80, Chrome: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../icons', () => ({ Glyph: () => null, ICON: { inline: 16, rail: 24, tiny: 12 } }));
vi.mock('../../TaskActions', () => ({ TaskActions: () => null }));
// iOS's native hold, switchable: `native` on draws every task row through it.
const hold = vi.hoisted(() => ({ native: false, props: [] as Record<string, any>[] }));
vi.mock('../../TaskHold', () => ({
  get NATIVE_HOLD() { return hold.native; },
  TaskHold: (props: Record<string, any>) => { hold.props.push(props); return props.children; },
}));
vi.mock('../../TaskRow', () => ({ TaskRow: ({ card, onOpen, onLongPress, hideSelf, ...rest }: { card: Card; onOpen: () => void; onLongPress?: unknown; hideSelf?: boolean; [key: string]: unknown }) => (
  <button onClick={onOpen} data-hold={onLongPress ? 'js' : 'none'} data-hide-self={String(!!hideSelf)}
    // O21: which swipe the row draws — `TaskRow`'s own default (home board), unless told otherwise.
    data-swipe={'move' in rest ? 'given' : rest.selecting || rest.bare ? 'off' : 'home'}>{card.title}</button>
) }));
vi.mock('../../SharedTokens', () => ({ SharedTokens: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('../../theme', () => ({
  colour: { accentDeep: '#111111', onAccent: '#eeeeee', accentTint: '#abcdef', inkSoft: '#333333' }, radius: {}, space: { lg: 16 }, text: {}, themed: (factory: () => unknown) => factory(),
  densityFactor: () => 1, activeScheme: () => 'light', textFactor: () => 1, muteColour: (hex: string | null) => hex,
}));
// Preserve useView's async retention so transitions really exercise its stale-value guard.
vi.mock('../../state', () => ({
  useApp: () => ({ db: {}, manyWorkspaces: true, locale: 'en', clockFormat: '24h' }),
  useView: (read: (held: unknown) => Promise<unknown>, deps: readonly unknown[] = []) => {
    const [value, setValue] = React.useState<unknown>(null);
    React.useEffect(() => {
      let active = true;
      Promise.resolve(read({ db: {}, today: '2026-09-20', clockFormat: '24h' })).then((next) => { if (active) setValue(next); });
      return () => { active = false; };
    }, deps);
    return value;
  },
}));
vi.mock('@piju/core/store/store', () => ({
  recentSearches: vi.fn(async () => recents.list),
  rememberSearch: vi.fn(async (_db: unknown, q: string) => {
    recents.list = [q, ...recents.list.filter((one) => one !== q)];
  }),
  forgetSearches: vi.fn(async () => { recents.list = []; }),
  forgetSearch: vi.fn(async (_db: unknown, q: string) => {
    recents.list = recents.list.filter((one) => one !== q);
  }),
}));
vi.mock('@piju/core/view/spaceNavigation', async original => ({ ...await original<typeof import('@piju/core/view/spaceNavigation')>(), navigationSpaces: async () => [
  { key: '10:7', id: 7, tenantId: 10, name: 'Roadmap', workspace: 'North', taskCount: 3, pinned: false },
] }));
vi.mock('@piju/core/view/search', () => ({
  MAX_RESULTS: 40, MIN_QUERY: 2, UNASSIGNED: -1, KINDS: ['task', 'milestone', 'approval'],
  facets: () => ({
    spaces: [{ tenantId: 10, spaceId: 7, name: 'Roadmap' }, { tenantId: 10, spaceId: 8, name: 'Launch' }],
    labels: [{ id: 3, name: 'Urgent label' }], people: [{ id: 2, name: 'Me', isMe: true }],
  }),
  narrowed: (filters: Filters) => Object.values(filters).some((value) => value != null),
  search: vi.fn(),
}));
vi.mock('@piju/core/view/searchContent', () => ({ searchNotes: vi.fn(), searchFiles: vi.fn() }));
// The palette words ship in the generated bundle; the real ones win once it is rebuilt.
vi.mock('@piju/ui/generated/search', async importOriginal => {
  const real = await importOriginal<typeof import('@piju/ui/generated/search')>();
  const words = {
    paletteGoTo: 'Go to', paletteDo: 'Do', paletteNewTask: 'New task', paletteNewNote: 'New note', paletteHome: 'Home',
    paletteMine: 'My tasks', palettePlan: 'Plan', paletteHeld: 'Snoozed & someday', paletteSettings: 'Settings', paletteTheme: 'Switch theme',
  };
  return { searchChrome: Object.fromEntries(Object.entries(real.searchChrome).map(([locale, one]) => [locale, { ...one, labels: { ...words, ...one.labels } }])) };
});
import { mobileLabels } from '@piju/ui/mobile-labels';
import { rememberSearch } from '@piju/core/store/store';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { nav } from '../../sheets/host';
import { DisplaySheetRoute } from '../../sheets/DisplaySheet';
import { search } from '@piju/core/view/search';
import { searchNotes, searchFiles } from '@piju/core/view/searchContent';
import { forgetSearch } from '@piju/core/store/store';
import { SearchScreen } from '../SearchScreen';
import { strings } from '../../strings';
import { mineLabels } from '@piju/ui/mine-labels';
import { searchStrings } from '../../search-strings';

const toolbar = mineLabels('en').toolbar;
afterEach(cleanup);

// `@react-navigation/native` stays REAL (S1): `SearchScreen` now opens its
// filters panel as a root-stack route through `../../sheets/host`'s `nav`,
// so `draw()` wraps it in the same thin `Stack.Navigator` the app itself
// renders it under, with the real route registered next to it.
const Stack = createNativeStackNavigator();
beforeEach(() => {
  vi.clearAllMocks();
  recents.list = ['previous search'];
  vi.mocked(search).mockImplementation(async (_db, query, _today, filters = {}) => ({
    query, waiting: query.length < 2 && !Object.values(filters).some((v) => v != null),
    results: query.length >= 2 || filters.done === false || filters.spaceId != null ? [fixture.card as Card] : [], capped: filters.done === false,
  }));
  vi.mocked(searchNotes).mockImplementation(async (_db, query, spaceId) => ({
    query, waiting: query.length < 2 && spaceId == null, results: query.length >= 2 || spaceId != null ? [fixture.note] : [], capped: false,
  }));
  vi.mocked(searchFiles).mockImplementation(async (_db, query, _today, filters = {}) => ({
    query, waiting: query.length < 2 && !Object.values(filters).some((v) => v != null),
    results: query.length >= 2 || filters.done === false || filters.spaceId != null ? [{ id: 88, name: 'brief.pdf', mimeType: 'application/pdf', sizeBytes: 1200, size: '1.2 kB', createdAt: null, card: fixture.card as Card }] : [], capped: true,
  }));
});
const draw = (initial?: React.ComponentProps<typeof SearchScreen>['initial']) => {
  const onOpen = vi.fn(); const onOpenNote = vi.fn();
  render(
    <NavigationContainer ref={nav}>
      <Stack.Navigator>
        <Stack.Screen name="search">{() => <SearchScreen onOpen={onOpen} onOpenNote={onOpenNote} initial={initial} />}</Stack.Screen>
        <Stack.Screen name="displaySheet" component={DisplaySheetRoute} />
      </Stack.Navigator>
    </NavigationContainer>
  );
  return { onOpen, onOpenNote };
};

/** Round 4: the Filters chip now opens the shared `DisplaySheet` — its own
 *  label reads "Filters" or "Filters · N", so this matches either. */
const openDisplay = () => fireEvent.click(screen.getByText((content) => content.startsWith(strings.filters)));
const applyDisplay = () => fireEvent.click(screen.getByTestId('display-apply'));
const cancelDisplay = () => fireEvent.click(screen.getByTestId('display-cancel'));
const openSub = (testId: string) => fireEvent.click(screen.getByTestId(testId));
const pickOption = (page: string, value: string) => fireEvent.click(screen.getByTestId(`display-option-${page}-${value || 'all'}`));

it('iOS draws Apple\'s search field (shared style, "Search"); Android keeps its own', async () => {
  const { Platform } = await import('react-native');
  const { appleSearch } = await import('../../searchField');
  const was = Platform.OS;
  onTestFinished(() => { (Platform as any).OS = was; });

  (Platform as any).OS = 'ios';
  draw();
  const ios = screen.getByPlaceholderText(strings.search) as HTMLInputElement;
  expect(ios.style.height).toBe('');
  expect(appleSearch.box).toMatchObject({ height: 36, borderRadius: 18, borderWidth: 0 });
  expect(ios.parentElement?.style.height).toBe('36px');
  expect(ios.style.fontSize).toBe('17px');
  cleanup();

  (Platform as any).OS = 'android';
  draw();
  const android = screen.getByPlaceholderText(strings.searchPlaceholder) as HTMLInputElement;
  expect(android.parentElement?.style.height).not.toBe('36px');
});

it('replaces recents with filter-only task results and retains opening and the native cap', async () => {
  const { onOpen } = draw();
  await screen.findByText('previous search');
  expect(screen.queryByText(strings.searchWaiting)).toBeNull();
  fireEvent.click(screen.getByText(strings.filterOpen));
  await screen.findByText('Open task');
  expect((screen.getByPlaceholderText(strings.searchPlaceholder) as HTMLInputElement).value).toBe('');
  expect(screen.queryByText('previous search')).toBeNull();
  expect(screen.getByTestId('search-capped').textContent).toBe(strings.searchCapped.replace(':n', '40'));
  fireEvent.click(screen.getByText('Open task'));
  expect(onOpen).toHaveBeenCalledWith(fixture.card);
  fireEvent.click(screen.getByText(strings.filterOpen));
  await screen.findByText('previous search');
  expect(screen.queryByText('Open task')).toBeNull();
});

it('insets the group headings like the rows, so they never sit on the screen edge', async () => {
  draw();
  await screen.findByText('previous search');
  fireEvent.click(screen.getByText(strings.filterOpen));
  await screen.findByText('Open task');

  const heading = document.querySelector('[data-testid^="search-group-heading-"]') as HTMLElement | null;

  expect(heading?.style.paddingLeft).toBe('16px');
});

it('Android: a task result also hides the reader\'s own face', async () => {
  draw();
  fireEvent.click(await screen.findByText(strings.filterOpen));

  expect((await screen.findByText('Open task')).getAttribute('data-hide-self')).toBe('true');
});

it('a task result swipes, its Move on the card\'s home board (O21)', async () => {
  draw();
  fireEvent.click(await screen.findByText(strings.filterOpen));

  expect((await screen.findByText('Open task')).getAttribute('data-swipe')).toBe('home');
});

it('iOS: a task result is the native hold round the row, with the card and its opener, and no JS long press', async () => {
  hold.native = true;
  hold.props = [];
  onTestFinished(() => { hold.native = false; });
  const { onOpen } = draw();
  fireEvent.click(await screen.findByText(strings.filterOpen));
  const row = await screen.findByText('Open task');

  expect(row.getAttribute('data-hold')).toBe('none');
  expect(row.getAttribute('data-hide-self')).toBe('true'); // the reader's own face is nothing new on their own task
  const last = hold.props.at(-1)!;
  expect(last.card).toBe(fixture.card);
  last.onOpen();
  expect(onOpen).toHaveBeenCalledWith(fixture.card);
});

it('searches notes with query changes and opens their existing note identity', async () => {
  const { onOpen, onOpenNote } = draw();
  await screen.findByText('previous search');
  fireEvent.click(screen.getByText(searchStrings.notes));
  expect(screen.getByRole('tab', { name: searchStrings.notes, selected: true })).toBeTruthy();
  await screen.findByText('previous search');
  fireEvent.change(screen.getByPlaceholderText(searchStrings.notesPlaceholder), { target: { value: 'Kickoff' } });
  // D6: the searched words are marked in the row (accent-folded, first match only).
  await waitFor(() => expect(Array.from(screen.getByTestId('search-note').querySelectorAll('[data-search-mark]')).map((node) => node.textContent)).toEqual(['Kickoff']));
  expect(searchNotes).toHaveBeenLastCalledWith(expect.anything(), 'Kickoff', undefined, undefined);
  expect(screen.getByText('A local note preview')).toBeTruthy();
  expect(screen.getByText('Planning')).toBeTruthy();
  expect(screen.getByText('North')).toBeTruthy();
  fireEvent.click(screen.getByTestId('search-note'));
  expect(onOpenNote).toHaveBeenCalledWith(fixture.note);
  expect(onOpen).not.toHaveBeenCalled();
});

it('opened for a board with no query, it lists that board\'s tasks and files, scoped by workspace', async () => {
  const initial = { filters: { spaceId: 7, spaceTenantId: 10 } };
  draw({ ...initial, kind: 'tasks' });
  await screen.findByText('Open task');
  expect(search).toHaveBeenLastCalledWith(expect.anything(), '', '2026-09-20', initial.filters, '24h');
  cleanup();

  draw({ ...initial, kind: 'files' });
  await screen.findByText('brief.pdf');
  expect(searchFiles).toHaveBeenLastCalledWith(expect.anything(), '', '2026-09-20', initial.filters);
});

it('clears task-only filters for Notes and offers only board filtering', async () => {
  draw();
  await screen.findByText('previous search');
  fireEvent.click(screen.getByText(strings.filterOpen));
  await screen.findByText('Open task');
  fireEvent.click(screen.getByText(searchStrings.notes));
  await screen.findByText('previous search');
  expect(screen.queryByText(strings.filterOpen)).toBeNull();
  expect(screen.queryByText(strings.me)).toBeNull();

  openDisplay();
  expect(screen.getByTestId('display-filter-spaceId')).toBeTruthy();
  expect(screen.queryByTestId('display-filter-status')).toBeNull();
  expect(screen.queryByTestId('display-filter-taskKind')).toBeNull();
  expect(screen.queryByTestId('display-filter-assigneeId')).toBeNull();
  expect(screen.queryByTestId('display-filter-labelId')).toBeNull();

  openSub('display-filter-spaceId');
  pickOption('filter:spaceId', '7');
  applyDisplay();

  await waitFor(() => expect(searchNotes).toHaveBeenLastCalledWith(expect.anything(), '', 7, 10));
  await screen.findByText('Kickoff notes');
  expect(screen.queryByText('previous search')).toBeNull();
});

/** ✕ discards a Display session — round 4's own new coverage. */
it('✕ discards a Display session instead of applying it', async () => {
  draw();
  await screen.findByText('previous search');

  openDisplay();
  openSub('display-filter-priority');
  pickOption('filter:priority', 'urgent');
  cancelDisplay();

  expect(screen.queryByText(`${strings.filters} · 1`)).toBeNull();
});

/** Reset — round 4's own new coverage. */
it('Reset clears every filter row, applied together', async () => {
  draw();
  await screen.findByText('previous search');

  openDisplay();
  openSub('display-filter-priority');
  pickOption('filter:priority', 'urgent');
  applyDisplay();
  await waitFor(() => expect(search).toHaveBeenLastCalledWith(
    expect.anything(), '', '2026-09-20', expect.objectContaining({ priority: 'urgent' }), '24h'
  ));

  openDisplay();
  fireEvent.click(screen.getByTestId('display-reset'));
  applyDisplay();
  await waitFor(() => expect(search).toHaveBeenLastCalledWith(
    expect.anything(), '', '2026-09-20', expect.objectContaining({ priority: null }), '24h'
  ));
});

/**
 * Fix round, finding 6 (lost behaviour): HEAD's `FiltersSheet` cleared the
 * label the instant its own board changed under it — a label belongs to
 * one board, so keeping the old one filters the new board by a row that
 * is not in it, answering nothing.
 */
it('clears the label filter when the board changes', async () => {
  draw();
  await screen.findByText('previous search');

  // The label row only exists once a board is already chosen (this file's
  // own top docblock) — so the board is applied first, then a second
  // session picks the label now that the row exists.
  openDisplay();
  openSub('display-filter-spaceId');
  pickOption('filter:spaceId', '7');
  applyDisplay();

  await waitFor(() => expect(search).toHaveBeenLastCalledWith(
    expect.anything(), '', '2026-09-20', expect.objectContaining({ spaceId: 7 }), '24h'
  ));

  openDisplay();
  openSub('display-filter-labelId');
  pickOption('filter:labelId', '3');
  applyDisplay();

  await waitFor(() => expect(search).toHaveBeenLastCalledWith(
    expect.anything(), '', '2026-09-20', expect.objectContaining({ spaceId: 7, labelId: 3 }), '24h'
  ));

  openDisplay();
  openSub('display-filter-spaceId');
  pickOption('filter:spaceId', '8');
  applyDisplay();

  await waitFor(() => expect(search).toHaveBeenLastCalledWith(
    expect.anything(), '', '2026-09-20', expect.objectContaining({ spaceId: 8, labelId: null }), '24h'
  ));
});

/** Switching kind to notes inside the sheet's own Layout tiles hides the task-only rows. */
it('switching kind to notes (inside Display) hides the task-only rows', async () => {
  draw();
  await screen.findByText('previous search');

  openDisplay();
  fireEvent.click(screen.getByTestId('display-layout-notes'));
  applyDisplay();

  await screen.findByText('previous search');
  expect(screen.getByRole('tab', { name: searchStrings.notes, selected: true })).toBeTruthy();

  openDisplay();
  expect(screen.queryByTestId('display-filter-status')).toBeNull();
  expect(screen.queryByTestId('display-filter-taskKind')).toBeNull();
  expect(screen.queryByTestId('display-filter-assigneeId')).toBeNull();
  expect(screen.getByTestId('display-filter-spaceId')).toBeTruthy();
});

it('files apply parent-task filters and open the task without download transport', async () => {
  const { onOpen, onOpenNote } = draw();
  await screen.findByText('previous search');
  fireEvent.click(screen.getByText(strings.filterOpen));
  await screen.findByText('Open task');
  fireEvent.click(screen.getByText(searchStrings.files));
  await screen.findByText('brief.pdf');
  expect(searchFiles).toHaveBeenLastCalledWith(expect.anything(), '', '2026-09-20', { done: false });
  expect(screen.getByText(searchStrings.filesHint)).toBeTruthy();
  expect(screen.getByText('1.2 kB')).toBeTruthy();
  expect(screen.getByText('Open task')).toBeTruthy();
  expect(screen.getByTestId('search-capped')).toBeTruthy();
  fireEvent.click(screen.getByTestId('search-file'));
  expect(onOpen).toHaveBeenCalledWith(fixture.card);
  expect(onOpenNote).not.toHaveBeenCalled();
  expect(screen.queryByRole('link')).toBeNull();
});

it('hides retained results until the new mode resolves, then shows its empty state', async () => {
  let resolve!: (value: ContentSearch<NoteSearchHit>) => void;
  vi.mocked(searchNotes).mockImplementation(() => new Promise((done) => { resolve = done; }));
  draw();
  await screen.findByText('previous search');
  fireEvent.change(screen.getByPlaceholderText(strings.searchPlaceholder), { target: { value: 'abc' } });
  await screen.findByText('Open task');
  fireEvent.click(screen.getByText(searchStrings.notes));
  expect(screen.queryByText('Open task')).toBeNull();
  expect(screen.getByText(searchStrings.loading)).toBeTruthy();
  await act(async () => resolve({ query: 'abc', waiting: false, results: [], capped: false }));
  expect(screen.getByText(searchStrings.notesEmpty)).toBeTruthy();
  expect(screen.queryByText(searchStrings.loading)).toBeNull();
});

it('retains note caps, shows the short-query prompt and uses the file-specific empty state', async () => {
  draw();
  await screen.findByText('previous search');
  fireEvent.click(screen.getByText(searchStrings.notes));
  fireEvent.change(screen.getByPlaceholderText(searchStrings.notesPlaceholder), { target: { value: 'x' } });
  await screen.findByText(searchStrings.notesWaiting);
  expect(screen.queryByText('previous search')).toBeNull();
  vi.mocked(searchNotes).mockResolvedValue({ query: 'xx', waiting: false, results: [fixture.note], capped: true });
  fireEvent.change(screen.getByPlaceholderText(searchStrings.notesPlaceholder), { target: { value: 'xx' } });
  await screen.findByText('Kickoff notes');
  expect(screen.getByTestId('search-capped').textContent).toBe(strings.searchCapped.replace(':n', '40'));
  vi.mocked(searchFiles).mockResolvedValue({ query: 'xx', waiting: false, results: [], capped: false });
  fireEvent.click(screen.getByText(searchStrings.files));
  await screen.findByText(searchStrings.filesEmpty);
  expect(screen.queryByTestId('search-capped')).toBeNull();
  expect(screen.queryByTestId('search-note')).toBeNull();
});

it('narrows by priority and due window through Display, counts both in the badge and clears each from its own removable chip', async () => {
  draw();
  await screen.findByText('previous search');

  openDisplay();
  openSub('display-filter-priority');
  pickOption('filter:priority', 'urgent');
  openSub('display-filter-due');
  pickOption('filter:due', 'overdue');
  applyDisplay();

  await waitFor(() => expect(search).toHaveBeenLastCalledWith(
    expect.anything(), '', '2026-09-20', expect.objectContaining({ priority: 'urgent', due: 'overdue' }), '24h'
  ));
  expect(screen.getByText(`${strings.filters} · 2`)).toBeTruthy();

  // Taken off from the removable-chips row, exactly as before — untouched by this round.
  fireEvent.click(screen.getByText('Urgent'));
  expect(screen.getByText(`${strings.filters} · 1`)).toBeTruthy();
  await waitFor(() => expect(search).toHaveBeenLastCalledWith(
    expect.anything(), '', '2026-09-20', expect.objectContaining({ priority: null, due: 'overdue' }), '24h'
  ));

  fireEvent.click(screen.getByText(toolbar.windowOverdue));
  expect(screen.getByText(strings.filters)).toBeTruthy();
  expect(screen.queryByText(`${strings.filters} · 1`)).toBeNull();
});

it('removes one recent search and leaves the others, without touching the "Clear" all-of-them control', async () => {
  recents.list = ['previous search', 'second search'];
  draw();
  await screen.findByText('previous search');
  await screen.findByText('second search');

  fireEvent.click(screen.getByRole('button', { name: searchStrings.removeRecent('previous search') }));
  await waitFor(() => expect(screen.queryByText('previous search')).toBeNull());
  expect(screen.getByText('second search')).toBeTruthy();
  expect(forgetSearch).toHaveBeenCalledWith(expect.anything(), 'previous search');
});

it('labels the field and the clear-recents control for a screen reader', async () => {
  recents.list = ['previous search'];
  draw();
  await screen.findByText('previous search');

  expect(screen.getByLabelText(strings.search)).toBeTruthy();
  expect(screen.getByRole('button', { name: strings.filterClear })).toBeTruthy();
});

it('the zero state offers exactly Overdue, Next 7 days and Assigned to me, and each sets its filter, with no recents present', async () => {
  recents.list = [];
  draw();
  await screen.findByText(mobileLabels('en').searchSuggested);
  expect(screen.queryByText(strings.searchWaiting)).toBeNull();
  const rows = [toolbar.windowOverdue, toolbar.windowNextWeek, mineLabels('en').assigned];
  rows.forEach((label) => expect(screen.getByRole('button', { name: label })).toBeTruthy());

  fireEvent.click(screen.getByRole('button', { name: toolbar.windowOverdue }));
  await waitFor(() => expect(search).toHaveBeenLastCalledWith(expect.anything(), '', '2026-09-20', expect.objectContaining({ due: 'overdue' }), '24h'));
  cleanup();
  draw();
  fireEvent.click(await screen.findByRole('button', { name: toolbar.windowNextWeek }));
  await waitFor(() => expect(search).toHaveBeenLastCalledWith(expect.anything(), '', '2026-09-20', expect.objectContaining({ due: 'week' }), '24h'));
  cleanup();
  draw();
  fireEvent.click(await screen.findByRole('button', { name: mineLabels('en').assigned }));
  await waitFor(() => expect(search).toHaveBeenLastCalledWith(expect.anything(), '', '2026-09-20', expect.objectContaining({ assigneeId: 2 }), '24h'));
});

it('opening a result remembers the query, but only from two letters up', async () => {
  const { onOpen } = draw();
  await screen.findByText('previous search');
  fireEvent.change(screen.getByPlaceholderText(strings.searchPlaceholder), { target: { value: 'open' } });
  fireEvent.click(await screen.findByText('Open task'));
  expect(rememberSearch).toHaveBeenCalledWith(expect.anything(), 'open');
  expect(onOpen).toHaveBeenCalledWith(fixture.card);

  vi.mocked(rememberSearch).mockClear();
  fireEvent.change(screen.getByPlaceholderText(strings.searchPlaceholder), { target: { value: '' } });
  fireEvent.click(screen.getByText(strings.filterOpen));
  fireEvent.click(await screen.findByText('Open task'));
  expect(rememberSearch).not.toHaveBeenCalled();
});

it('the selected Tasks/Notes/Files segment is solid accent-deep with on-accent text', async () => {
  draw();
  await screen.findByText('previous search');
  const tab = screen.getByRole('tab', { name: searchStrings.tasks, selected: true });
  expect(tab.style.backgroundColor).toBe('rgb(17, 17, 17)');
  expect((screen.getByText(searchStrings.tasks) as HTMLElement).style.color).toBe('rgb(238, 238, 238)');
  expect((screen.getByRole('tab', { name: searchStrings.notes }) as HTMLElement).style.backgroundColor).not.toBe('rgb(17, 17, 17)');
});

it('Search passes `on` for Open and Me: aria-selected follows the filter', async () => {
  draw();
  await screen.findByText('previous search');
  const open = () => screen.getByRole('button', { name: strings.filterOpen });
  expect(open().getAttribute('aria-selected')).toBe('false');
  fireEvent.click(open());
  await waitFor(() => expect(open().getAttribute('aria-selected')).toBe('true'));
  fireEvent.click(screen.getByRole('button', { name: strings.me }));
  await waitFor(() => expect(screen.getByRole('button', { name: strings.me }).getAttribute('aria-selected')).toBe('true'));
});

it('global search includes spaces and opens the matching board', async () => {
  const onOpenSpace = vi.fn();
  render(<SearchScreen onOpen={() => {}} onOpenNote={() => {}} onOpenSpace={onOpenSpace} />);
  fireEvent.change(screen.getByPlaceholderText(strings.searchPlaceholder), { target: { value: 'roadmap' } });
  fireEvent.click(await screen.findByTestId('space-row-10:7').then(row => row.querySelector('[role="button"]')!));
  expect(onOpenSpace).toHaveBeenCalledWith({ tenantId: 10, spaceId: 7 });
});

it('draws the palette rows the shell wired over an empty box, and runs one on press', async () => {
  const mine = vi.fn();
  const newTask = vi.fn();
  render(<SearchScreen onOpen={() => {}} onOpenNote={() => {}} go={{ mine, 'new-task': newTask }} />);
  fireEvent.click(await screen.findByTestId('search-palette-mine'));
  expect(mine).toHaveBeenCalledOnce();
  expect(screen.getByTestId('search-palette-new-task')).toBeTruthy();
  expect(screen.queryByTestId('search-palette-plan')).toBeNull();
  fireEvent.click(screen.getByTestId('search-palette-new-task'));
  expect(newTask).toHaveBeenCalledOnce();
});

it('keeps the actions that match the typed word above the results, and draws none without `go`', async () => {
  const plan = vi.fn();
  const { unmount } = render(<SearchScreen onOpen={() => {}} onOpenNote={() => {}} go={{ mine: vi.fn(), plan }} />);
  fireEvent.change(screen.getByPlaceholderText(strings.searchPlaceholder), { target: { value: 'plan' } });
  await waitFor(() => expect(screen.queryByTestId('search-palette-mine')).toBeNull());
  fireEvent.click(screen.getByTestId('search-palette-plan'));
  expect(plan).toHaveBeenCalledOnce();
  unmount();

  render(<SearchScreen onOpen={() => {}} onOpenNote={() => {}} />);
  await screen.findByText('previous search');
  expect(screen.queryByTestId('search-palette')).toBeNull();
});
