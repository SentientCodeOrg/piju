import { useEffect, useState } from 'react';
import type { Db } from '@piju/core/store/db';
import { matchingSpaces, navigationSpaces, type NavigationSpace } from '@piju/core/view/spaceNavigation';
import { SpaceRows } from '@piju/ui/components/app/SpaceNavigation';
import { spaceNavigationLabels } from '@piju/ui/space-navigation-labels';
import { desktopLocale } from '../screens/workLabels';
import { SearchMetadataRow } from '@piju/ui/components/app/search/SearchMetadataRow';
import { SearchPresentation } from '@piju/ui/components/app/search/SearchPresentation';
import { MineInlinePicker, type MineOption } from '@piju/ui/components/app/mine/MineInlinePicker';
import { taskRowLabels } from '@piju/ui/task-row-labels';
import { searchChrome } from '@piju/ui/generated/search';
import { Pressable, Text, TextInput, View } from '@piju/ui';
import { KINDS, UNASSIGNED, type Facets } from '@piju/core/view/search';
import type { Search as SearchData } from '@piju/core/view/search';
import type { ContentSearch, FileSearchHit, NoteSearchHit } from '@piju/core/view/searchContent';
import type { SearchRouteFilters } from '../screens/localProjection';
import { Button, Cards, Heading, useWorkStyles, type TaskNavigation, type WorkLabels } from './shared';
import { MenuRow, useRowMenus } from './RowMenus';
import { spaceIconImage } from '../chrome/spaceIconImages';
import { t } from '../../../../resources/js/lang/store.js';

export type SearchFind = 'tasks' | 'notes' | 'files';

/**
 * `fas fa-chevron-{down,up}` — `MineInlinePicker`'s own disclosure — plus
 * `fas fa-square-check`/`fas fa-square` for the "Hide completed" switch,
 * Font Awesome throughout, the web overlay's own glyphs (L15) rather than
 * `Mine.tsx`'s older emoji map.
 */
const icon = (glyph: string) => <i className={glyph} aria-hidden="true" />;

/** In the order the "Deadline" picker draws them — `MineNarrow.due`'s own two windows. */
const DUE_WINDOWS: readonly ('overdue' | 'week')[] = ['overdue', 'week'];

/** In the order the "Priority" picker draws them — `Card.priority`'s own four values. */
const PRIORITIES = ['urgent', 'high', 'medium', 'low'] as const;

/** `UNASSIGNED`'s own sentinel, spelled as a string for the picker's `value` — `Mine.tsx`'s convention. */
const UNASSIGNED_OPTION = 'unassigned';

/**
 * The filter row — assignee and space (shared with the quick-search modal's
 * own pills, see `SearchSlot.tsx`), plus type, completion, label, priority and
 * deadline, which the modal has no room for and the page owns alone.
 * `search.blade.php`'s `filters.blade.php` panel has eleven dimensions; local
 * search supports what `core/view/search.ts`'s `Filters` bag does — no bin,
 * creator or created-date, per the plan's own local-only scope. Every word
 * below rides on `WorkLabels` (M10): the eleven the web already has a key for
 * are reused verbatim (`any_label`, `labels`, `completion_status`,
 * `hide_completed`, `priority`/`any_priority` via `mineFilterPriority`/
 * `mineAnyPriority`, `filter_due` via `mineSortWhen`, `any_due`,
 * `window_overdue`/`window_next_week` via `mineQuickOverdue`/`mineQuickWeek`);
 * the desktop's own Type dimension — which `/search` does not carry at all —
 * reuses `task_kind`/`files_type_all`/`type_task` under new `WorkLabels`
 * names (`searchFilterType` and neighbours), since no existing field already
 * held them.
 *
 * ⚠️ NOTES CARRY NEITHER ASSIGNEE NOR TYPE NOR DONE NOR PRIORITY NOR DEADLINE.
 * `searchNotes()` takes a space and nothing else (`core/view/searchContent.ts`)
 * — a picker for a dimension the query cannot use would narrow nothing and
 * mislead about what is on screen.
 */
function SearchFilters({
  find, filters, facets, labels, locale = desktopLocale(), onFilter,
}: {
  find: SearchFind;
  filters: SearchRouteFilters;
  facets: Facets;
  labels: WorkLabels;
  locale?: string;
  onFilter(patch: SearchRouteFilters): void;
}) {
  const styles = useWorkStyles();
  const words = searchChrome[locale]?.labels ?? searchChrome.en.labels;
  const rowLabels = taskRowLabels(locale);
  const narrowed = filters.spaceId != null || filters.assigneeId != null
    || filters.labelId != null || filters.taskType != null || filters.done != null
    || filters.priority != null || filters.due != null;
  const hideCompleted = filters.done === true;

  return <View style={styles.row} testID="search-filters">
    {facets.spaces.length > 0 && <MineInlinePicker
      testID="search-filter-space"
      accessibilityLabel={words.space}
      icon={icon}
      value={filters.spaceId == null ? '' : String(filters.spaceId)}
      options={[
        { value: '', label: words.anySpace },
        ...facets.spaces.map((one): MineOption => ({
          value: String(one.spaceId),
          label: one.workspaceName ? `${one.name} · ${one.workspaceName}` : one.name,
        })),
      ]}
      // A label belongs to one space — a stale label under a new space would
      // silently filter by a different board's row (`core/view/search.ts`'s
      // own `Facets.labels` docblock).
      onChange={next => onFilter({ spaceId: next === '' ? null : Number(next), labelId: null })}
    />}

    {find !== 'notes' && facets.people.length > 0 && <MineInlinePicker
      testID="search-filter-assignee"
      accessibilityLabel={words.assignee}
      icon={icon}
      value={filters.assigneeId == null ? '' : filters.assigneeId === UNASSIGNED ? UNASSIGNED_OPTION : String(filters.assigneeId)}
      options={[
        { value: '', label: words.anyAssignee },
        { value: UNASSIGNED_OPTION, label: words.searchPickUnassigned },
        ...facets.people.map((one): MineOption => ({ value: String(one.id), label: one.isMe ? words.searchPickMe : one.name })),
      ]}
      onChange={next => onFilter({ assigneeId: next === '' ? null : next === UNASSIGNED_OPTION ? UNASSIGNED : Number(next) })}
    />}

    {/* ⚠️ NO LONGER GATED ON A CHOSEN SPACE (M11) — `facets()` itself now
        answers a `null` space with every visible board's labels plus the
        workspace-wide ones of the workspaces those boards are in, the same
        tenancy guard `core/view/search.ts`'s own docblock states; a space
        still narrows it to that one board's the way it always did. */}
    {find !== 'notes' && facets.labels.length > 0 && <MineInlinePicker
      testID="search-filter-label"
      accessibilityLabel={labels.labels}
      icon={icon}
      value={filters.labelId == null ? '' : String(filters.labelId)}
      options={[{ value: '', label: labels.mineAnyLabel }, ...facets.labels.map((one): MineOption => ({ value: String(one.id), label: one.name }))]}
      onChange={next => onFilter({ labelId: next === '' ? null : Number(next) })}
    />}

    {find !== 'notes' && <MineInlinePicker
      testID="search-filter-type"
      accessibilityLabel={labels.searchFilterType}
      icon={icon}
      value={filters.taskType ?? ''}
      options={[
        { value: '', label: labels.searchFilterAnyType },
        ...KINDS.map((one): MineOption => ({
          value: one, label: one === 'milestone' ? rowLabels.milestone : one === 'approval' ? rowLabels.approval : labels.searchFilterTaskKind,
        })),
      ]}
      onChange={next => onFilter({ taskType: next === '' ? null : next })}
    />}

    {find !== 'notes' && <MineInlinePicker
      testID="search-filter-priority"
      accessibilityLabel={labels.mineFilterPriority}
      icon={icon}
      value={filters.priority ?? ''}
      options={[
        { value: '', label: labels.mineAnyPriority },
        ...PRIORITIES.map((one): MineOption => ({ value: one, label: rowLabels.priorities[one] })),
      ]}
      onChange={next => onFilter({ priority: next === '' ? null : next })}
    />}

    {find !== 'notes' && <MineInlinePicker
      testID="search-filter-due"
      accessibilityLabel={labels.mineSortWhen}
      icon={icon}
      value={filters.due ?? ''}
      options={[
        { value: '', label: labels.searchFilterAnyDue },
        ...DUE_WINDOWS.map((one): MineOption => ({ value: one, label: one === 'overdue' ? labels.mineQuickOverdue : labels.mineQuickWeek })),
      ]}
      onChange={next => onFilter({ due: next === '' ? null : next as 'overdue' | 'week' })}
    />}

    {/* ⚠️ A SWITCH, NOT A THREE-STATE SELECT (M11) — the web's own pair,
        `SearchScreen::controlDefinitions()`'s `done`: a caption naming the
        dimension ("Completion status") and a control saying what turning it
        on DOES ("Hide completed"). There is no "completed only" reachable
        from here, same as `/search` — `Filters.done` still carries it, for a
        caller neither surface is. */}
    {find !== 'notes' && <View>
      <Text style={styles.meta}>{labels.searchFilterCompletionStatus}</Text>
      <Pressable
        role="checkbox"
        testID="search-filter-done"
        accessibilityLabel={labels.searchFilterHideCompleted}
        accessibilityState={{ checked: hideCompleted }}
        onPress={() => onFilter({ done: hideCompleted ? null : true })}
      >
        <Text>{icon(hideCompleted ? 'fas fa-square-check' : 'far fa-square')}</Text>
        <Text>{' '}{labels.searchFilterHideCompleted}</Text>
      </Pressable>
    </View>}

    {narrowed && <Button
      label={labels.mineClear}
      onPress={() => onFilter({ spaceId: null, assigneeId: null, labelId: null, taskType: null, done: null, priority: null, due: null })}
    >{labels.mineClear}</Button>}
  </View>;
}

export function Search({
  db, image, onOpenSpace, find, data, query, labels, facets, filters, onQuery, onFind, onFilter, onOpenTask, onOpenNote, locale = desktopLocale(),
}: TaskNavigation & {
  db: Db; image?: (url: string) => Promise<string | null>; onOpenSpace(tenantId: number, spaceId: number): void;
  find: SearchFind; data: SearchData | ContentSearch<NoteSearchHit> | ContentSearch<FileSearchHit>; query: string; labels: WorkLabels;
  facets: Facets; filters: SearchRouteFilters;
  onQuery(query: string): void; onFind(find: SearchFind): void; onFilter(patch: SearchRouteFilters): void; onOpenNote(note: NoteSearchHit): void;
}) {
  const styles = useWorkStyles();
  const [spaces, setSpaces] = useState<NavigationSpace[]>([]);
  useEffect(() => { let active = true; void navigationSpaces(db).then(async rows => {
    const resolved = await Promise.all(rows.map(async row => {
      if (row.face?.kind !== 'image') return row;
      const uri = await spaceIconImage(db, { spaceId: row.id, image: row.face.url }, image);
      return { ...row, face: { ...row.face, kind: uri ? 'image' as const : row.face.emoji ? 'emoji' as const : 'class' as const, url: uri } };
    }));
    if (active) setSpaces(resolved);
  }).catch(() => { if (active) setSpaces([]); }); return () => { active = false; }; }, [db, data, image]);
  const hits = query.trim().length >= 2 && filters.spaceId == null && filters.assigneeId == null ? matchingSpaces(spaces, query) : [];
  // The web's `/search` rows: a task's and a note's ⋯ (a file row has none).
  const rowMenus = useRowMenus();
  const menuLabel = rowMenus ? t('row_menu') : null;
  // A task's menu is all writes: none while they are locked, as Home and the notes tab draw it.
  const taskMenuLabel = rowMenus?.writes ? menuLabel : null;
  const state = data.waiting ? 'prompt' : data.results.length === 0 ? 'empty' : 'results';
  const field = find === 'notes' ? labels.searchNotesLabel : find === 'files' ? labels.searchFilesLabel : labels.searchLabel;
  return <View style={styles.stack}>
    <Heading>{labels.search}</Heading>
    {/* ⚠️ `testID`, BECAUSE THE RAIL NOW HAS ITS OWN "Notes" BUTTON TOO —
        `buildChrome.ts`'s fixed row. Both are simultaneously on screen while
        this page is open and share the one word, so a query for THIS tab
        scopes to this row rather than matching either. */}
    <View style={styles.row} testID="search-find-tabs">
      <Button selected={find === 'tasks'} onPress={() => onFind('tasks')}>{labels.searchTasks}</Button>
      <Button selected={find === 'notes'} onPress={() => onFind('notes')}>{labels.notes}</Button>
      <Button selected={find === 'files'} onPress={() => onFind('files')}>{labels.searchFiles}</Button>
    </View>
    {/* `data-search-shortcut` (M9) — `shortcuts.ts`'s own `pageSearch()` looks
        for this attribute before falling back to the global search modal, the
        same opt-in `resources/js/web/shortcuts.ts:pageSearch()` reads. */}
    <TextInput
      accessibilityLabel={field}
      defaultValue={query}
      onChangeText={onQuery}
      style={styles.input}
      dataSet={{ searchShortcut: '' }}
    />
    {find === 'files' && <Text style={styles.meta}>{labels.searchFilesHint}</Text>}
    <SearchFilters find={find} filters={filters} facets={facets} labels={labels} locale={locale} onFilter={onFilter} />
    {hits.length > 0 && <SpaceRows icon={glyph => <i className={glyph} aria-hidden="true" />} spaces={hits} labels={spaceNavigationLabels(locale)} onOpen={space => onOpenSpace(space.tenantId, space.id)} />}
    {(data.results.length > 0 || hits.length === 0) && (find === 'notes' ? <SearchPresentation
      state={state} prompt={labels.searchNotesWaiting} empty={labels.searchNotesEmpty}
      capped={data.capped ? labels.searchCapped : null}
      groups={[{ key: 'notes', items: data.results as NoteSearchHit[], framed: false }]}
      renderItem={note => <MenuRow key={`${note.tenantId}:${note.id}`} note mark={{ noteRow: String(note.id) }} label={menuLabel}
        testID={`search-note-menu-${note.tenantId}:${note.id}`}
        onMenu={dots => rowMenus?.note({ tenantId: note.tenantId, spaceId: note.spaceId, id: note.id, folderId: note.folderId, pinned: note.pinned }, dots, { postit: true })}>
        <SearchMetadataRow title={note.title} detail={note.preview}
          hint={[note.folderName, note.spaceName].filter(Boolean).join(' · ') || null} onPress={() => onOpenNote(note)} />
      </MenuRow>}
    /> : find === 'files' ? <SearchPresentation
      state={state} prompt={labels.searchFilesWaiting} empty={labels.searchFilesEmpty}
      capped={data.capped ? labels.searchCapped : null}
      groups={[{ key: 'files', items: data.results as FileSearchHit[], framed: false }]}
      renderItem={file => <SearchMetadataRow key={`${file.card.tenantId}:${file.id}`} title={file.name} detail={file.size} hint={file.card.title}
        onPress={() => onOpenTask({ tenantId: file.card.tenantId, taskId: file.card.id })} />}
    /> : <SearchPresentation
      state={state} prompt={labels.searchWaiting} empty={labels.searchEmpty}
      capped={data.capped ? labels.searchCapped : null}
      groups={[{ key: 'tasks', items: data.results as SearchData['results'], framed: false }]}
      renderItem={card => <MenuRow key={`${card.tenantId}:${card.id}`} mark={{ taskRow: '', taskId: String(card.id) }} label={taskMenuLabel}
        testID={`search-task-menu-${card.tenantId}:${card.id}`} onMenu={dots => rowMenus?.task(card, dots)}>
        <Cards locale={locale} cards={[card]} labels={labels} onOpenTask={onOpenTask} />
      </MenuRow>}
    />)}
  </View>;
}
