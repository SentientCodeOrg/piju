import { useSpacePictures } from '../useSpacePictures';
import { hasSpaceIcon, SpaceIcon } from '../SpaceIcon';
import { matchingSpaces, navigationSpaces } from '@piju/core/view/spaceNavigation';
import { paletteRows, type PaletteAction } from '@piju/core/view/palette';
import { searchChrome } from '@piju/ui/generated/search';
import { SpaceRows } from '@piju/ui/components/app/SpaceNavigation';
import { spaceNavigationLabels } from '@piju/ui/space-navigation-labels';
/**
 * Search: the fastest route to a task somebody can already name, and the
 * filters that answer a question with no word in it.
 *
 * ⚠️ IT SEARCHES THIS DEVICE. Tasks the phone has pulled can be found
 * with no signal, on a train, which is
 * where a phone is most often used and where a search that needed the network
 * would be a search that fails.
 *
 * ⚠️ THE FILTERS WERE NINE CHIPS ON ONE SIDEWAYS-SCROLLING LINE, WHICH HID BOTH
 * THE CONTROLS AND THE STATE. What was available depended on how far the row
 * had been pushed, "Clear" lived past the right edge, and a filter left on two
 * chips off-screen narrowed the results for a reason nobody could see. Now the
 * line under the field carries only what is ON — each chip taking itself off
 * when tapped — and everything that can be turned on lives in
 * {@see \FiltersSheet}, wrapped, in one gesture. Horizontal scrolling is right
 * for a handful of peers somebody flicks through; a control panel is not that.
 *
 * ⚠️ A LABEL BELONGS TO A BOARD, AND THAT IS WHY ITS CHIPS ONLY APPEAR ONCE ONE
 * IS CHOSEN. `labels.space_id` is nullable and three boards may each hold an
 * "Urgent" that is a different row with a different colour; a flat list of
 * every label in the account would merge them under one chip and filter on
 * whichever id came first. Choosing a board is what makes the question
 * answerable, so the control says so instead of offering a wrong answer.
 *
 * Tasks, notes and attachment metadata are searched in the local store.
 * Notes open their read-only sheet; files open the containing task.
 *
 * ⚠️ THE ASSIGNEE CHIP USED TO BE ON THAT LIST AND IS NOT ANY MORE. The feed
 * still sends `assigned_to` as a bare user id — right, because a name changes
 * without the task changing — and what was missing was anywhere to resolve it:
 * no `/me`, so "mine" had no left-hand side and could not be computed at all
 * rather than being computed badly. `GET /api/v1/people` closed that.
 *
 * ⚠️ AND IT IS OFFERED WITHOUT A BOARD, WHICH THE LABEL CHIP IS NOT. A person
 * is one `users` row across every workspace, so a flat list merges nothing —
 * where two boards' "Urgent" really are two rows with two colours. The trap
 * does not repeat, and pretending it does would hide a working control.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Chip } from '../parts';
import { Glyph, ICON } from '../icons';
import { APPLE_SEARCH_GLYPH, appleSearch } from '../searchField';
import { type DisplayFilterRow, type DisplaySheetProps } from '../sheets/DisplaySheet';
import { useSheet } from '../sheets/host';
import { forgetSearch, forgetSearches, recentSearches, rememberSearch } from '@piju/core/store/store';
import { TaskRow } from '../TaskRow';
import { closeOpenSwipe } from '../swipeOpen';
import { TaskActions } from '../TaskActions';
import { NATIVE_HOLD, TaskHold } from '../TaskHold';
import type { Anchor } from '../sheets/ContextMenu';
import { SharedTokens } from '../SharedTokens';
import { RAIL_CLEARANCE } from '../surface';
import { colour, radius, space, text, themed } from '../theme';
import { strings } from '../strings';
import { searchStrings } from '../search-strings';
import { useApp, useView } from '../state';
import { KINDS, MAX_RESULTS, MIN_QUERY, UNASSIGNED, facets, narrowed, search, type Filters } from '@piju/core/view/search';
import type { Card } from '@piju/core/view/cards';
import { SearchPresentation } from '@piju/ui/components/app/search/SearchPresentation';
import { groupSearchItems, type SearchKind, type SearchItem } from './searchPresentation';
import { searchNotes, searchFiles } from '@piju/core/view/searchContent';
import type { NoteCard } from '@piju/core/view/notes';
import { SearchMetadataRow } from '@piju/ui/components/app/search/SearchMetadataRow';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { mobileLabels } from '@piju/ui/mobile-labels';
import { onSearchFocusRequest } from '../searchFocus';

/** The rows' own horizontal inset, which the shared headings are given too (the component's `space` is shadowed below). */
const ROW_INSET = space.lg;

/** How many filters are in force, for the door's own label. */
function count(filters: Filters): number {
  return [filters.kind, filters.spaceId, filters.labelId, filters.assigneeId, filters.done, filters.priority, filters.due]
    .filter((one) => one !== null && one !== undefined)
    .length;
}

const KIND_LABELS: Record<string, string> = {
  task: strings.kindTask,
  milestone: strings.kindMilestone,
  approval: strings.kindApproval,
};

/**
 * `Filters` ⇄ the plain `Record<string,string>` `DisplaySheet` reads and
 * persists — `BoardScreen.tsx`'s own identical shape. `''` is "unset".
 */
const TASK_KIND_KEY = 'taskKind', STATUS_KEY = 'status', ASSIGNEE_KEY = 'assigneeId';
const PRIORITY_KEY = 'priority', DUE_KEY = 'due', SPACE_KEY = 'spaceId', LABEL_KEY = 'labelId';
/** `Filters.due`'s own two windows, in desktop's own order (`FiltersSheet`'s own precedent). */
const DUE_WINDOWS: readonly ('overdue' | 'week')[] = ['overdue', 'week'];
/** `Card.priority`'s own four values, in the order desktop's `Search.tsx` draws them. */
const PRIORITY_VALUES = ['urgent', 'high', 'medium', 'low'] as const;

function encodeSearchFilters(filters: Filters): Record<string, string> {
  return {
    [TASK_KIND_KEY]: filters.kind ?? '',
    [STATUS_KEY]: filters.done === true ? 'done' : filters.done === false ? 'open' : '',
    [ASSIGNEE_KEY]: filters.assigneeId != null ? String(filters.assigneeId) : '',
    [PRIORITY_KEY]: filters.priority ?? '',
    [DUE_KEY]: filters.due ?? '',
    [SPACE_KEY]: filters.spaceId != null ? String(filters.spaceId) : '',
    [LABEL_KEY]: filters.labelId != null ? String(filters.labelId) : '',
  };
}

function decodeSearchFilters(encoded: Record<string, string>): Filters {
  return {
    kind: (encoded[TASK_KIND_KEY] || null) as Filters['kind'],
    done: encoded[STATUS_KEY] === 'done' ? true : encoded[STATUS_KEY] === 'open' ? false : null,
    assigneeId: encoded[ASSIGNEE_KEY] ? Number(encoded[ASSIGNEE_KEY]) : null,
    priority: encoded[PRIORITY_KEY] || null,
    due: (encoded[DUE_KEY] || null) as Filters['due'],
    spaceId: encoded[SPACE_KEY] ? Number(encoded[SPACE_KEY]) : null,
    labelId: encoded[LABEL_KEY] ? Number(encoded[LABEL_KEY]) : null,
  };
}

/** The palette row's glyph, by action. */
const PALETTE_GLYPH: Record<PaletteAction, 'home' | 'mine' | 'week' | 'evening' | 'settings' | 'add' | 'notes' | 'day'> = {
  home: 'home', mine: 'mine', plan: 'week', held: 'evening', settings: 'settings', 'new-task': 'add', 'new-note': 'notes', theme: 'day',
};

export function SearchScreen({ onOpen, onOpenNote, onOpenSpace, go, initial }: {
  onOpenSpace?: (space: { tenantId: number; spaceId: number }) => void;
  /**
   * The palette's rows over the results — "Go to" and "Do", the same list the
   * web and desktop overlay draw. Each entry is what the shell does for that
   * action; one with no entry is not offered, and with none the screen is as
   * it was.
   */
  go?: Partial<Record<PaletteAction, () => void>>;
  onOpen: (card: Card) => void;
  onOpenNote: (note: NoteCard) => void;
  /** A board's own search opens already narrowed to it (S3); `spaceTenantId` keeps a same-id board elsewhere out. */
  initial?: { kind?: SearchKind; filters?: Filters };
}): React.ReactElement {
  const app = useApp();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SearchKind>(initial?.kind ?? 'tasks');
  const [filters, setFilters] = useState<Filters>(initial?.filters ?? {});
  const [asked, setAsked] = useState(0);
  const directory = useView(held => onOpenSpace ? navigationSpaces(held.db) : Promise.resolve([]), [onOpenSpace !== undefined]);
  const filteredSpaces = onOpenSpace && !filters.spaceId && !filters.assigneeId && query.trim().length >= MIN_QUERY
    ? matchingSpaces(directory ?? [], query) : [];
  const spaceHits = useSpacePictures(filteredSpaces);
  const [acting, setActing] = useState<{ card: Card; at?: Anchor } | null>(null);
  // Pinned spaces on an empty box; a typed one is answered by `spaceHits` below, ahead of the results.
  const palette = go === undefined || count(filters) > 0 ? [] : paletteRows(
    query,
    onOpenSpace && query.trim() === '' ? directory ?? [] : [],
    (searchChrome[app.locale] ?? searchChrome.en).labels,
    Object.keys(go) as PaletteAction[],
  );
  const field = useRef<TextInput>(null);
  const ios = Platform.OS === 'ios';

  useEffect(() => onSearchFocusRequest(() => field.current?.focus()), []);

  const requestKey = JSON.stringify([kind, query, filters]);
  const answer = useView(async (held) => {
    if (kind === 'notes') {
      const result = await searchNotes(held.db, query, filters.spaceId, filters.spaceTenantId);
      return { ...result, requestKey, results: result.results.map((note): SearchItem => ({ kind: 'notes', note })) };
    }
    if (kind === 'files') {
      const result = await searchFiles(held.db, query, held.today, filters);
      return { ...result, requestKey, results: result.results.map((file): SearchItem => ({ kind: 'files', file })) };
    }
    const result = await search(held.db, query, held.today, filters, held.clockFormat);
    return { ...result, requestKey, results: result.results.map((card): SearchItem => ({ kind: 'tasks', card })) };
  }, [requestKey, app.clockFormat]);
  // useView retains its last value until the next read resolves. Never expose
  // stale rows/callbacks under a different kind, query or filter selection.
  const view = answer?.requestKey === requestKey ? answer : null;
  const chooseKind = (next: SearchKind) => {
    if (next === 'notes') setFilters((was) => ({ spaceId: was.spaceId, spaceTenantId: was.spaceTenantId }));
    setKind(next);
    setActing(null);
  };

  const offered = useView((held) => facets(held.db, filters.spaceId, undefined, filters.spaceTenantId), [filters.spaceId, filters.spaceTenantId]);

  // ⚠️ RE-READ ON `asked` AS WELL AS ON A WRITE, because remembering a search is
  // not a write to anything a screen watches: nothing calls `touch()` for it,
  // and without this the list would only grow a row when something else in the
  // app happened to change.
  const recent = useView((held) => recentSearches(held.db), [asked]) ?? [];
  const forgetOne = (query: string) => {
    void forgetSearch(app.db, query)
      .then(() => setAsked((at) => at + 1))
      .catch(() => {});
  };
  const space = offered?.spaces.find((one) => one.spaceId === filters.spaceId) ?? null;
  const label = offered?.labels.find((one) => one.id === filters.labelId) ?? null;
  const who = offered?.people.find((one) => one.id === filters.assigneeId) ?? null;
  const me = offered?.people.find((one) => one.isMe) ?? null;

  const priorities = taskRowLabels(app.locale).priorities as Record<string, string>;
  const toolbar = mineLabels(app.locale).toolbar;
  const set = (over: Filters) => setFilters((was) => ({ ...was, ...over }));
  const openDisplay = useSheet<DisplaySheetProps>('displaySheet');

  /**
   * Search's own Display panel — no Layout row of its OWN (the kind choice
   * fills that slot instead, tasks/notes/files), no Grouping/Sorting (core's
   * `view/search.ts` offers no order at all — `Filters` has no sort field),
   * and every filter dimension `Filters` supports, gated the same way
   * `FiltersSheet.tsx`'s own `boardOnly` did: notes search only a board.
   */
  const openSearchDisplay = (): void => {
    const boardOnly = kind === 'notes';
    const dueLabel: Record<'overdue' | 'week', string> = { overdue: toolbar.windowOverdue, week: toolbar.windowNextWeek };

    const filterRows: DisplayFilterRow[] = [
      ...(!boardOnly ? [
        {
          key: STATUS_KEY, label: strings.filterOpenDone, icon: 'reveal' as const,
          value: filters.done === true ? 'done' : filters.done === false ? 'open' : '',
          options: [{ value: 'open', label: strings.filterOpen }, { value: 'done', label: strings.filterDone }],
        },
        {
          key: TASK_KIND_KEY, label: strings.filterKind, icon: 'checklist' as const, value: filters.kind ?? '',
          options: KINDS.map((one) => ({ value: one, label: KIND_LABELS[one] ?? one })),
        },
        {
          // "Me" and "Nobody" first — the two answers a triage screen
          // actually wants, neither spellable as a name in the roster below
          // (`FiltersSheet.tsx`'s own note on why `UNASSIGNED` is not an id).
          key: ASSIGNEE_KEY, label: mineLabels(app.locale).columns.assignee, icon: 'person' as const,
          value: filters.assigneeId != null ? String(filters.assigneeId) : '',
          options: [
            ...(me ? [{ value: String(me.id), label: strings.me }] : []),
            { value: String(UNASSIGNED), label: strings.unassigned },
            ...(offered?.people ?? []).filter((one) => !one.isMe).map((one) => ({ value: String(one.id), label: one.name })),
          ],
        },
        {
          key: PRIORITY_KEY, label: mineLabels(app.locale).columns.priority, icon: 'priority' as const, value: filters.priority ?? '',
          options: PRIORITY_VALUES.map((one) => ({ value: one, label: priorities[one] })),
        },
        {
          key: DUE_KEY, label: toolbar.filterDue, icon: 'when' as const, value: filters.due ?? '',
          options: DUE_WINDOWS.map((one) => ({ value: one, label: dueLabel[one] })),
        },
      ] as DisplayFilterRow[] : []),
      {
        key: SPACE_KEY, label: mineLabels(app.locale).toolbar.space, icon: 'board' as const, value: filters.spaceId != null ? String(filters.spaceId) : '',
        options: (offered?.spaces ?? []).map((one) => ({ value: String(one.spaceId), label: one.name })),
      },
      // ⚠️ ONLY WITH A BOARD CHOSEN — see this file's own top docblock: a
      // label belongs to one board, and a flat list across every board
      // would merge two different rows under one chip.
      ...(!boardOnly && filters.spaceId != null && (offered?.labels.length ?? 0) > 0 ? [{
        key: LABEL_KEY, label: strings.filterLabel, icon: 'label' as const, value: filters.labelId != null ? String(filters.labelId) : '',
        options: (offered?.labels ?? []).map((one) => ({ value: String(one.id), label: one.name })),
      }] : []),
    ];

    openDisplay({
      locale: app.locale,
      layouts: (['tasks', 'notes', 'files'] as const).map((one) => ({
        key: one, label: searchStrings[one], icon: one === 'tasks' ? 'checklist' : one === 'notes' ? 'notes' : 'attach',
      })),
      layout: kind,
      filters: filterRows,
      onApply: (result) => {
        const nextKind = (result.layout ?? kind) as SearchKind;
        const decoded = decodeSearchFilters(result.filters);
        // Fix round, finding 6 (lost behaviour): a label belongs to ONE
        // board (this file's own top docblock) — HEAD's `FiltersSheet`
        // cleared `labelId` the moment the board changed underneath it
        // (`onChange`'s own `spaceId: null, labelId: null`); this sheet's
        // generic filter rows have no such per-field side effect, so it is
        // reapplied here, at the one place both values land together.
        const spaceChanged = decoded.spaceId !== (filters.spaceId ?? null);
        // The notes-mode reset (`chooseKind`'s own rule): switching TO notes
        // keeps only the board choice, whatever the (now hidden) task-only
        // rows still held in this session's own draft.
        const nextFilters: Filters = nextKind === 'notes'
          ? { spaceId: decoded.spaceId }
          : { ...decoded, labelId: spaceChanged ? null : decoded.labelId };
        // The tenant follows the board: kept while it is the same board, else read off the chosen facet.
        nextFilters.spaceTenantId = decoded.spaceId == null ? null
          : spaceChanged ? offered?.spaces.find((one) => one.spaceId === decoded.spaceId)?.tenantId ?? null : filters.spaceTenantId ?? null;

        setKind(nextKind);
        setFilters(nextFilters);
        setActing(null);
      },
      onClose: () => {},
    });
  };
  // ⚠️ THE ZERO STATE: recents, if any, then the three questions people ask most, in
  // place of "type at least two letters". Notes search only a board, so they keep the prompt.
  const zero = view?.waiting === true && query.trim() === '';
  const showRecent = zero && recent.length > 0;
  const showSuggested = zero && kind !== 'notes';
  const suggestions: { label: string; icon: 'when' | 'person'; over: Filters }[] = [
    { label: toolbar.windowOverdue, icon: 'when', over: { due: 'overdue' } },
    { label: toolbar.windowNextWeek, icon: 'when', over: { due: 'week' } },
    ...(me ? [{ label: mineLabels(app.locale).assigned, icon: 'person' as const, over: { assigneeId: me.id } }] : []),
  ];
  // A search that was worth a result to open is worth remembering (Enter is not the only way to finish one).
  const remember = () => {
    if (query.trim().length >= MIN_QUERY) void rememberSearch(app.db, query).then(() => setAsked((at) => at + 1));
  };
  const openCard = (card: Card) => { remember(); onOpen(card); };
  const groups = groupSearchItems(view?.results ?? [], app.manyWorkspaces, strings.search);

  return (
    <View style={styles.screen} collapsable={false}>
      {/* ⚠️ `collapsable={false}`: SEE HomeScreen — without it UIKit never finds the ScrollView. */}
      {/*
        ⚠️ ONE SCROLLVIEW, THE FIELD/TABS/CHIPS STICKY AT ITS TOP (adversarial
        review, P3). RNS finds "the" scroll view for large-title collapse and
        scroll-edge effects by walking a screen's first children down to one —
        a fixed `View` in front of it (the old shape) put the field UNDER the
        translucent large-title header (`headerLargeTitle` makes native-stack's
        header translucent) and hid the list from that walk besides.
        `stickyHeaderIndices={[0]}` keeps this row pinned exactly where it read
        as fixed today, and it is why it needs its own background colour now
        (`styles.header`), so the list does not show through or under it.

        ⚠️ ANDROID ONLY — on iOS a sticky first child slides UNDER the
        translucent large-title header once scrolled: RN's sticky headers
        don't account for `contentInsetAdjustmentBehavior="automatic"`'s own
        offset. Left to scroll with the content there instead (device check).
      */}
      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listBody}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        onScrollBeginDrag={closeOpenSwipe}
        stickyHeaderIndices={Platform.OS === 'android' ? [0] : undefined}
      >
        <View key="header" style={styles.header}>
          <View style={styles.bar}>
            <View style={ios ? appleSearch.box : undefined}>
              {ios ? <Glyph name="search" size={APPLE_SEARCH_GLYPH} color={colour.muted} /> : null}
              <TextInput
                ref={field}
                value={query}
                onChangeText={setQuery}
                accessibilityLabel={strings.search}
                placeholder={ios ? strings.search : kind === 'notes' ? searchStrings.notesPlaceholder : kind === 'files' ? searchStrings.filesPlaceholder : strings.searchPlaceholder}
                placeholderTextColor={ios ? colour.muted : colour.faint}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                clearButtonMode="while-editing"
                style={ios ? appleSearch.text : [text.body, styles.field]}
                // ⚠️ REMEMBERED ON SUBMIT, NOT ON A KEYSTROKE. The results narrow as
                // somebody types — that is what makes this feel like search rather
                // than a form — but recording each keystroke would fill the history
                // with the prefixes of one word.
                onSubmitEditing={() => {
                  void rememberSearch(app.db, query).then(() => setAsked((at) => at + 1));
                }}
            />
            </View>
          </View>

          <View style={styles.kinds} accessibilityRole="tablist">
            {(['tasks', 'notes', 'files'] as const).map((choice) => (
              <Pressable
                key={choice}
                accessibilityRole="tab"
                accessibilityState={{ selected: kind === choice }}
                aria-selected={kind === choice}
                onPress={() => chooseKind(choice)}
                style={({ pressed }) => [styles.kind, kind === choice ? styles.kindSelected : null, pressed ? { opacity: 0.65 } : null]}
              >
                <Text style={[text.chip, { color: kind === choice ? colour.onAccent : colour.inkSoft }]}>{searchStrings[choice]}</Text>
              </Pressable>
            ))}
          </View>
          {kind === 'files' ? <Text style={[text.small, styles.contentHint]}>{searchStrings.filesHint}</Text> : null}

          {/* ⚠️ WHAT IS ON, AND THE DOOR TO EVERYTHING ELSE. Each chip here is a
              filter in force and takes itself off when tapped, so the state is
              visible and reversible without opening anything; the panel is where
              one is turned on. A row that can only ever hold what somebody chose
              cannot outgrow the screen the way the old one did. */}
          <View style={styles.chips}>
            <Chip
              icon="filter"
              label={narrowed(filters) ? `${strings.filters} · ${count(filters)}` : strings.filters}
              tone={narrowed(filters) ? 'accent' : 'plain'}
              onPress={openSearchDisplay}
            />

            {/* ⚠️ TWO QUICK ONES, ALWAYS OFFERED, BECAUSE THEY ARE THE QUESTIONS
                PEOPLE ACTUALLY ASK. "What is still open" and "what is mine" are a
                tap each here and two taps and a scroll inside the panel — and a
                filter that is one tap away is a filter people use. Everything else
                is rarer than the room it would cost. */}
            {kind !== 'notes' ? <Chip
              label={strings.filterOpen}
              tone={filters.done === false ? 'accent' : 'plain'}
              on={filters.done === false}
              onPress={() => set({ done: filters.done === false ? null : false })}
            /> : null}

            {kind !== 'notes' && me ? (
              <Chip
                icon="person"
                label={strings.me}
                tone={filters.assigneeId === me.id ? 'accent' : 'plain'}
                on={filters.assigneeId === me.id}
                onPress={() => set({ assigneeId: filters.assigneeId === me.id ? null : me.id })}
              />
            ) : null}

            {/* ⚠️ AND `Done` ONLY WHEN IT IS ON. It is the other half of a pair
                whose first half is a quick chip, so drawing both would spend two
                slots on one question — but a filter in force must be visible and
                removable wherever it was turned on. */}
            {filters.done === true ? (
              <Chip label={strings.filterDone} tone="accent" onPress={() => set({ done: null })} />
            ) : null}

            {filters.kind ? (
              <Chip
                label={KIND_LABELS[filters.kind] ?? filters.kind}
                tone="accent"
                onPress={() => set({ kind: null })}
              />
            ) : null}

            {filters.assigneeId !== null && filters.assigneeId !== undefined && filters.assigneeId !== me?.id ? (
              <Chip
                icon="person"
                label={filters.assigneeId === UNASSIGNED ? strings.unassigned : who?.name ?? strings.filterAssignee}
                tone="accent"
                onPress={() => set({ assigneeId: null })}
              />
            ) : null}

            {space ? (
              <Chip
                icon="board"
                label={space.name}
                tone="accent"
                // The label goes with the board it belonged to.
                onPress={() => set({ spaceId: null, spaceTenantId: null, labelId: null })}
              />
            ) : null}

            {label ? (
              <Chip label={label.name} tone="accent" onPress={() => set({ labelId: null })} />
            ) : null}

            {filters.priority ? (
              <Chip
                label={priorities[filters.priority] ?? filters.priority}
                tone="accent"
                onPress={() => set({ priority: null })}
              />
            ) : null}

            {filters.due ? (
              <Chip
                label={filters.due === 'overdue' ? toolbar.windowOverdue : toolbar.windowNextWeek}
                tone="accent"
                onPress={() => set({ due: null })}
              />
            ) : null}
          </View>
        </View>

        {/* ⚠️ ONLY WITH AN EMPTY BOX, AND IT REPLACES THE INSTRUCTION RATHER
            THAN JOINING IT. "Type at least two letters" is what a screen says
            when it has nothing better; a list of what this reader looked for
            last week is better, and a phone is where retyping is most
            expensive. It is local and stays local — nothing about it is
            synced, and unpairing takes it with everything else. */}
        {palette.length > 0 ? (
          <View style={styles.recent} testID="search-palette">
            {(['go', 'do'] as const).map((group) => {
              const rows = palette.filter((one) => one.group === group);
              const words = (searchChrome[app.locale] ?? searchChrome.en).labels;
              return rows.length === 0 ? null : (
                <View key={group}>
                  <View style={styles.recentHead}>
                    <Text style={text.label}>{group === 'go' ? words.paletteGoTo : words.paletteDo}</Text>
                  </View>
                  {rows.map((one) => (
                    <Pressable
                      key={one.id}
                      accessibilityRole="button"
                      testID={`search-palette-${one.id}`}
                      onPress={() => {
                        if (one.space) onOpenSpace?.({ tenantId: one.space.tenantId, spaceId: one.space.id });
                        else if (one.action) go?.[one.action]?.();
                      }}
                      style={({ pressed }) => [styles.recentRowMain, pressed ? { backgroundColor: colour.surface2 } : null]}
                    >
                      <Glyph name={one.action ? PALETTE_GLYPH[one.action] : 'board'} size={ICON.inline} color={colour.faint} />
                      <Text style={text.body} numberOfLines={1}>{one.label}</Text>
                    </Pressable>
                  ))}
                </View>
              );
            })}
          </View>
        ) : null}

        {showRecent ? (
          <View style={styles.recent}>
            <View style={styles.recentHead}>
              <Text style={text.label}>{strings.searchRecent}</Text>
              <Pressable
                onPress={() => {
                  void forgetSearches(app.db).then(() => setAsked((at) => at + 1));
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={strings.filterClear}
              >
                <Text style={[text.small, { color: colour.accentDeep }]}>{strings.filterClear}</Text>
              </Pressable>
            </View>

            {recent.map((one) => (
              <View key={one} style={styles.recentRow}>
                <Pressable
                  onPress={() => setQuery(one)}
                  style={({ pressed }) => [styles.recentRowMain, pressed ? { backgroundColor: colour.surface2 } : null]}
                >
                  <Glyph name="search" size={ICON.inline} color={colour.faint} />
                  <Text style={text.body} numberOfLines={1}>{one}</Text>
                </Pressable>
                <Pressable
                  onPress={() => forgetOne(one)}
                  accessibilityRole="button"
                  accessibilityLabel={searchStrings.removeRecent(one)}
                  style={styles.recentRemove}
                >
                  <Glyph name="close" size={ICON.inline} color={colour.faint} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        {showSuggested ? (
          <View style={styles.recent}>
            <View style={styles.recentHead}>
              <Text style={text.label}>{mobileLabels(app.locale).searchSuggested}</Text>
            </View>
            {suggestions.map((one) => (
              <Pressable
                key={one.label}
                onPress={() => set(one.over)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.recentRowMain, pressed ? { backgroundColor: colour.surface2 } : null]}
              >
                <Glyph name={one.icon} size={ICON.inline} color={colour.faint} />
                <Text style={text.body} numberOfLines={1}>{one.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {/* The history remains the more useful prompt for an empty field. Once
            there is a query or filter, both clients share the same explicit
            prompt / empty / grouped-results / cap presentation boundary. */}
        {view === null ? <Text style={[text.small, styles.note]}>{searchStrings.loading}</Text> : null}
        {view != null && !showRecent && !showSuggested ? (
          <SharedTokens>
            {spaceHits.length > 0 && <SpaceRows icon={(glyph, active) => glyph === 'fas fa-thumbtack' ? <Glyph name="pin" size={16} weight={active ? 'fill' : 'regular'} color={active ? colour.accentDeep : colour.muted} />
          : glyph === 'fas fa-gear' ? <Glyph name="settings" size={16} color={colour.muted} />
          : hasSpaceIcon(glyph) ? <SpaceIcon glyph={glyph} size={16} color={colour.accentDeep} /> : <Glyph name="board" size={16} color={colour.accentDeep} />} spaces={spaceHits} labels={spaceNavigationLabels(app.locale)} onOpen={space => {
              void rememberSearch(app.db, query); onOpenSpace?.({ tenantId: space.tenantId, spaceId: space.id });
            }} />}
            {(view.results.length > 0 || spaceHits.length === 0) && <SearchPresentation
              headingInset={ROW_INSET}
              state={view.waiting ? 'prompt' : view.results.length === 0 ? 'empty' : 'results'}
              prompt={kind === 'notes' ? searchStrings.notesWaiting : kind === 'files' ? searchStrings.filesWaiting : strings.searchWaiting}
              empty={kind === 'notes' ? searchStrings.notesEmpty : kind === 'files' ? searchStrings.filesEmpty : strings.searchNothing}
              groups={groups}
              capped={view.capped ? strings.searchCapped.replace(':n', String(MAX_RESULTS)) : null}
              renderItem={(item) => item.kind === 'tasks' ? (
                NATIVE_HOLD ? (
                  // iOS: the native long-press menu — the rows `acting`'s `TaskActions` draws.
                  <TaskHold key={`${item.card.tenantId}:${item.card.id}`} card={item.card} onOpen={() => openCard(item.card)}>
                    <TaskRow card={item.card} onOpen={() => openCard(item.card)} hideSelf />
                  </TaskHold>
                ) : (
                  <TaskRow
                    key={`${item.card.tenantId}:${item.card.id}`}
                    card={item.card}
                    onOpen={() => openCard(item.card)}
                    hideSelf
                    onLongPress={(at) => setActing({ card: item.card, at })}
                  />
                )
              ) : item.kind === 'notes' ? (
                <SearchMetadataRow
                  key={`${item.note.tenantId}:${item.note.id}`}
                  title={item.note.title}
                  detail={item.note.preview}
                  hint={item.note.folderName}
                  icon={<Glyph name="notes" size={ICON.inline} />}
                  query={query}
                  onPress={() => { remember(); onOpenNote(item.note); }}
                  testID="search-note"
                />
              ) : (
                <SearchMetadataRow
                  key={`${item.file.card.tenantId}:${item.file.id}`}
                  title={item.file.name}
                  detail={item.file.size}
                  hint={item.file.card.title}
                  icon={<Glyph name="attach" size={ICON.inline} />}
                  onPress={() => openCard(item.file.card)}
                  testID="search-file"
                />
              )}
            />}
          </SharedTokens>
        ) : null}
      </ScrollView>

      {acting ? (
        <TaskActions card={acting.card} at={acting.at} onOpen={() => onOpen(acting.card)} onClose={() => setActing(null)} />
      ) : null}

    </View>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  header: { backgroundColor: colour.paper },
  bar: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  field: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colour.lineStrong,
    borderRadius: radius.md,
    backgroundColor: colour.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.md - 2,
  },
  kinds: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.md },
  kind: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.md, backgroundColor: colour.surface2 },
  kindSelected: { backgroundColor: colour.accentDeep },
  contentHint: { paddingHorizontal: space.lg, paddingBottom: space.md, color: colour.muted },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
  },
  recent: { paddingBottom: space.md },
  recentHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  recentRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingLeft: space.lg,
  },
  // ⚠️ AT LEAST A 44PT TARGET, PADDED RATHER THAN LEFT TO `hitSlop` — a hit
  // slop widens where a TAP lands, not the area VoiceOver/TalkBack draws a
  // focus ring around, so the control itself has to be the right size.
  recentRemove: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  list: { flex: 1 },
  listBody: { paddingBottom: RAIL_CLEARANCE },
  note: { padding: space.xl },
}));
