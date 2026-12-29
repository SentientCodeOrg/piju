/**
 * My tasks' toolbar on the web's own panels — `MineFilterPanel`,
 * `MineSortPanel`, `MineGroupPanel` — fed from the local projection.
 *
 * The panels draw their choices as `<a href>`; here every href is a
 * `#mine:…` (or, for a sort, `?sort=…`) name registered in `actions`, and ONE capture-phase click
 * listener on the wrapper turns a press on it into a callback — the web's
 * `usePickerLinks.ts`, with a callback where the web makes an Inertia visit.
 * `location.href` never changes. The search box is the web's own
 * (`MineSearchField.tsx`, `MineSearchBox.tsx` less its Inertia visit), and
 * its `?q=` is core's `narrow.q`, matched as the server does.
 *
 * The row is the web's own `Toolbar.tsx` markup — the view switch (Board and
 * List: Calendar and Timeline wait for their steps, drawn with no Inertia), the
 * break, each panel in its `.tasks-picker` wrapper, the view-tool slot, then
 * the search — so `styles.css`'s copy of
 * the web's `.tasks-toolbar` rules draws it as the web does.
 */
import { t } from '../../../../resources/js/lang/store.js';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ViewSwitchTabs } from '../../../../resources/js/web/app/ViewSwitchTabs';
import { MineSearchField } from '../../../../resources/js/web/app/mine/MineSearchField';
import { HoistedPanel } from '../../../../resources/js/web/app/task/HoistedPanel';
import { useMinePickerOutsidePress } from '../../../../resources/js/web/app/mine/useMinePickerEscape';
import { MineFilterPanel, type MineFilterField, type MineFilterGroup, type MineFilterOption, type MineFilterQuickChip, type MineFilterTrioField } from '@piju/ui/components/app/mine/MineFilterPanel';
import { MineSortPanel, type MineSortPanelRow } from '@piju/ui/components/app/mine/MineSortPanel';
import { MineGroupPanel } from '@piju/ui/components/app/mine/MineGroupPanel';
import { MinePickerGroupProvider, useMinePickerGroup, type MinePickerId } from '@piju/ui/components/app/mine/MinePickerGroup';
import { mineLabels } from '@piju/ui/mine-labels';
import {
  MINE_GROUP_OPTIONS, MINE_SORT_OPTIONS, countNarrowed, fieldIdOf, searchTerm,
  type MineFieldKey, type MineGroupBy, type MineNarrow, type MineSort, type MineSortEntry, type MyTasks,
} from '@piju/core/view/mine';
import { UNASSIGNED } from '@piju/core/view/search';
import { armSortDrag } from '../../../../resources/js/web/app/mine/sortDrag';
import { calendarTabFace, calendarTabModes, type CalendarMode } from './mineCalendarPlan';

/** Core's key → the web's (`TaskSort`/`TaskGrouping`), for words, icons and the `?sort=` spelling. */
const WEB_SORT: Record<MineSort, string> = {
  when: 'due', title: 'title', priority: 'priority', assignee: 'assignee', label: 'label',
  completed: 'completed', space: 'space', workspace: 'workspace', modified: 'modified', creator: 'creator', created: 'created',
};
const CORE_SORT = Object.fromEntries(Object.entries(WEB_SORT).map(([core, web]) => [web, core])) as Record<string, MineSort>;
const WEB_GROUP: Record<MineGroupBy, string> = {
  date: 'due', section: 'section', priority: 'priority', assignee: 'assignee', label: 'label', space: 'space', completed: 'completed',
  // Mobile web-parity D10: core's new keys, spelled as the web spells them.
  due: 'due', creator: 'creator', created: 'created', modified: 'modified',
};
/** `TaskSort::ICONS` / `TaskGrouping::ICONS` — one picture per fact in both pickers. */
const ICON: Record<string, string> = {
  due: 'fas fa-calendar-day', title: 'fas fa-arrow-down-a-z', priority: 'fas fa-arrow-down-wide-short',
  assignee: 'fas fa-user', label: 'fas fa-tag', completed: 'fas fa-circle-check', space: 'fas fa-layer-group',
  workspace: 'fas fa-building', section: 'fas fa-table-columns', modified: 'fas fa-clock-rotate-left',
  creator: 'fas fa-user-pen', created: 'fas fa-calendar-plus',
};

/** The views this device can draw — `SpaceTabs::CATALOGUE`'s own, in its order. */
export type MineView = 'board' | 'list' | 'calendar' | 'timeline' | 'matrix';
/** Every view a space has, now the timeline (3f) draws too. The matrix is My tasks' alone, drawn after these. */
const SHIPPED: readonly Exclude<MineView, 'matrix'>[] = ['board', 'list', 'calendar', 'timeline'];
const VIEW_GLYPH: Record<MineView, string> = {
  board: 'fas fa-table-columns', list: 'fas fa-list', calendar: 'fas fa-calendar-days', timeline: 'fas fa-chart-gantt', matrix: 'fas fa-table-cells-large',
};

/** `TaskSort::FIELD_ICON` — every field order and grouping. */
/** `TaskSort::OPTIONS` for a space, without cross-space sorts. */
const BOARD_SORT_OPTIONS: readonly MineSort[] = ['title', 'when', 'priority', 'assignee', 'creator', 'label', 'created', 'modified', 'completed'];

const FIELD_ICON = 'fas fa-list-check';
/** A sort or group key as the web spells it: a field's is the same `field.<id>`. */
const webSort = (key: MineSort): string => (fieldIdOf(key) !== null ? key : WEB_SORT[key]);
const webGroup = (key: MineGroupBy): string => (fieldIdOf(key) !== null ? key : WEB_GROUP[key]);
/** `SpaceFilters::MAX_FIELD_VALUE`. */
const MAX_FIELD_VALUE = 190;

/** `FilterPicker.tsx`'s own list, strongest first. */
const PRIORITIES = ['urgent', 'high', 'medium', 'low'] as const;
const KINDS = ['task', 'milestone', 'approval'] as const;

/**
 * The `?sort=` spelling (`TaskSort::toParam()`) in the web's keys — an href's
 * name, and what `sortDrag.ts`'s `destination()` reads off `data-sort-dir-href`.
 */
const param = (sorts: readonly MineSortEntry[]): string =>
  sorts.map(one => webSort(one.key) + (one.direction === 'desc' ? ':desc' : '')).join(',');

/** {@link param} read back — the drag's destination href. */
export function sortsFromParam(raw: string): MineSortEntry[] {
  return raw.split(',').filter(Boolean).flatMap((entry) => {
    const [key, direction] = entry.split(':');
    const core = fieldIdOf(key) !== null ? key as MineFieldKey : CORE_SORT[key];
    return core === undefined ? [] : [{ key: core, direction: direction === 'desc' ? 'desc' as const : 'asc' as const }];
  });
}

/** `useMinePickerEscape.ts`'s `typing()`: Escape in a text box is the box's. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'textarea') return true;
  return tag === 'input' && ['text', 'search', 'url', 'email', 'tel', 'number', 'password'].includes((target.getAttribute('type') ?? 'text').toLowerCase());
}

/**
 * Escape closes the open panel — the web's `useMinePickerEscape`: document,
 * BUBBLE phase, so the "+ Add filter" menu (which stops it) and an inline
 * select (which answers `preventDefault()`) close themselves first; focus goes
 * back to the trigger only when it was inside the panel.
 *
 * ⚠️ ONE ADDITION: an Escape that closed a panel is answered
 * (`preventDefault()`), so `Mine.tsx`'s selection Escape — on `window`, after
 * this — leaves the ticks alone.
 *
 * ⚠️ OUTSIDE PRESS TOO — toolbar-popovers plan, step 8b. Reuses the web's own
 * `useMinePickerOutsidePress()` (`useMinePickerEscape.ts`) rather than a
 * second implementation: it is a child of the same `MinePickerGroupProvider`,
 * so the hook's own `useMinePickerGroup()` finds the identical coordinator.
 */
function PickerEscape(): null {
  const group = useMinePickerGroup();
  useMinePickerOutsidePress();
  useEffect(() => {
    if (group === null) return undefined;
    const handler = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.key !== 'Escape' || typing(event.target) || group.openId === null) return;
      const id = document.activeElement?.closest('[data-picker-panel]')?.getAttribute('data-picker-panel') as MinePickerId | null | undefined;
      event.preventDefault();
      group.closeAll();
      if (id) group.focusTrigger(id);
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [group]);
  return null;
}

export function MineToolbar({ data, narrow: asked, sorts: askedSorts, group: askedGroup, labels, locale, icon, onNarrow, onSort, onGroup, onClear, viewTool, savedViews, onFiles, onNotes, space, view = 'list', onView, calendarMode }: {
  /** Options and counts only — what is CHOSEN comes from `narrow`/`sorts`/`group`. */
  data: MyTasks;
  /** The route's, which moves the moment a control is pressed; `data` follows a re-read later. */
  narrow: MineNarrow;
  sorts: readonly MineSortEntry[];
  group: MineGroupBy;
  /** Every local label — the web's `Label::usableOn()` over every visible board. */
  labels: readonly { id: number; name: string; color: string | null }[];
  locale: string;
  icon(glyph: string): ReactNode;
  onNarrow(over: MineNarrow): void;
  onSort(sorts: MineSortEntry[]): void;
  onGroup(group: MineGroupBy): void;
  onClear(): void;
  /** The view drawn, and the switch to another — absent: the list alone. */
  view?: MineView;
  /** `mode`: a pick from the Calendar tab's dropdown, off the calendar. */
  onView?(view: MineView, mode?: CalendarMode): void;
  /** The device's last-used calendar mode — the Calendar tab's word off the calendar. */
  calendarMode?: CalendarMode;
  /** The view's own tool — the list's bulk toggle, as `ListHost.tsx` portals it into the slot. */
  viewTool?: ReactNode;
  savedViews?: ReactNode;
  onFiles?(): void;
  onNotes?(): void;
  /**
   * A space page's toolbar: one board's orders and groupings (`TaskSort::OPTIONS`,
   * `TaskGrouping::OPTIONS` — no space, no workspace; an assignee order), the
   * "Just my tasks" chip `/mine` does not draw, and the Notes tab.
   */
  space?: {
    quickMine: string; assignedToMe: string; notes: string; onNotes?(): void;
    /** The board's Activity tab (A of the desktop Focus/Habits/Stats/Activity plan). */
    activity: string; onActivity?(): void;
  };
}) {
  // ⚠️ A FIELD THAT IS NO LONGER A COLUMN IS NOT DRAWN — no sort row printing
  // its raw key, no trio, and sections in force — core's own reading
  // (`shapeMyTasks()`), the web's `TaskSort`/`TaskGrouping`/`readField()`.
  const isColumn = (key: string): boolean => fieldIdOf(key) === null || data.fields.some(field => `field.${field.id}` === key);
  const sorts = askedSorts.filter(entry => isColumn(entry.key));
  const group = isColumn(askedGroup) ? askedGroup : 'section';
  const narrow = asked.fieldId == null || isColumn(`field.${asked.fieldId}`) ? asked : { ...asked, fieldId: null, fieldOp: null, fieldValue: null };
  const mineWords = mineLabels(locale);
  const words = mineWords.toolbar;
  const vocabulary = mineWords.vocabulary;

  // ── Every href a panel draws, and what pressing it does.
  const actions = new Map<string, () => void>();
  const link = (href: string, run: () => void): string => { actions.set(href, run); return href; };
  const live = useRef(actions);
  live.current = actions;
  const liveSort = useRef(onSort);
  liveSort.current = onSort;

  const wrapper = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = wrapper.current;
    if (!node) return undefined;
    const handler = (event: MouseEvent): void => {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
      const run = anchor && node.contains(anchor) ? live.current.get(anchor.getAttribute('href') ?? '') : undefined;
      if (!run) return;
      event.preventDefault();
      run();
    };
    node.addEventListener('click', handler, true);
    // The sort rows' grip — the web's own drag (`SortPicker.tsx`), its "visit" read back as a stack.
    void armSortDrag(node, href => liveSort.current(sortsFromParam(new URL(href, location.href).searchParams.get('sort') ?? '')));
    return () => node.removeEventListener('click', handler, true);
  }, []);

  // ── A templated field's own words — `TaskSort::fieldNames()`, `sort_dir_field_<type>_<dir>`.
  const fieldOf = (key: string) => data.fields.find(field => `field.${field.id}` === key);
  const fieldKeys = data.fields.map(field => `field.${field.id}` as MineFieldKey);
  const sortName = (key: MineSort): string => fieldOf(key)?.name ?? words.sortName(webSort(key));
  const iconOf = (web: string): string => (fieldIdOf(web) !== null ? FIELD_ICON : ICON[web]);

  // ── Sort: the stack, as `MineScreen::toolbarChrome()` builds its rows. Empty is manual order.
  const sortTo = (next: readonly MineSortEntry[]): string => link(`?sort=${param(next)}`, () => onSort([...next]));
  // `workspace` only past one workspace — `MyTasksController.php:325`'s own gate — then the templated fields (`TaskSort::withFields()`).
  const sortOptions: MineSort[] = [
    ...(space ? BOARD_SORT_OPTIONS : MINE_SORT_OPTIONS.filter(key => key !== 'workspace' || data.workspaces.length > 0)), ...fieldKeys,
  ];
  const sortRows: MineSortPanelRow[] = sorts.map((entry, at) => {
    const web = webSort(entry.key);
    const field = fieldOf(entry.key);
    const moved = (by: number): MineSortEntry[] => {
      const next = [...sorts];
      [next[at], next[at + by]] = [next[at + by], next[at]];
      return next;
    };
    return {
      key: web,
      name: sortName(entry.key),
      icon: iconOf(web),
      dirLabel: words.sortDirection(field ? `field_${field.type}` : web, entry.direction),
      dirHref: sortTo(sorts.map(one => (one.key === entry.key ? { ...one, direction: one.direction === 'asc' ? 'desc' : 'asc' } : one))),
      upHref: at > 0 ? sortTo(moved(-1)) : undefined,
      downHref: at < sorts.length - 1 ? sortTo(moved(1)) : undefined,
      dropHref: sortTo(sorts.filter(one => one.key !== entry.key)),
    };
  });
  const sortAdd = sortOptions.filter(key => !sorts.some(one => one.key === key)).map(key => ({
    key: webSort(key), name: sortName(key), icon: iconOf(webSort(key)),
    href: sortTo([...sorts, { key, direction: 'asc' }]),
  }));

  // ── Group. Sections are the default: the trigger is "off" and its ✕ goes back to them.
  const groupOptions = [...MINE_GROUP_OPTIONS.filter(key => !space || key !== 'space'), ...fieldKeys].map(key => ({
    key: webGroup(key), name: fieldOf(key)?.name ?? words.groupName(webGroup(key)), icon: iconOf(webGroup(key)), isCurrent: group === key,
    href: group === key ? undefined : link(`#mine:group=${key}`, () => onGroup(key)),
  }));
  const current = groupOptions.find(option => option.isCurrent);

  // ── Completed tasks: the list hides them unless told otherwise (`withListDefault`), so there "hide" is the
  // absent value (`null`) and "show" an explicit `false`; every other view hides on `true` and shows on absent.
  const hiding = narrow.hideDone === true || narrow.hideDone === 'default';
  const listed = view === 'list' || view === 'matrix';
  const hideOn = listed ? null : true;
  const hideNone: MineNarrow = { hideDone: listed ? false : null };

  // ── Filter: `MineScreen`'s four quick chips (no "Just my tasks" on `/mine`), then `FilterPicker.tsx`'s fields.
  const quickChips: MineFilterQuickChip[] = [
    {
      key: 'incomplete', icon: 'fas far fa-circle', label: words.quickIncomplete, isOn: hiding,
      href: link('#mine:quick=incomplete', () => onNarrow(hiding ? hideNone : { hideDone: hideOn, completed: null })),
    },
    {
      key: 'completed', icon: 'fas fa-circle-check', label: words.quickCompleted, isOn: narrow.completed === 'set',
      href: link('#mine:quick=completed', () => onNarrow(narrow.completed === 'set' ? { completed: null } : { completed: 'set', hideDone: null })),
    },
    // A space keeps "Just my tasks" — `MineScreen`'s `$base === '/mine'` gate.
    ...(space && data.me !== null ? [{
      key: 'mine', icon: 'fas fa-user', label: space.quickMine, isOn: narrow.assigneeId === data.me,
      href: link('#mine:quick=mine', () => onNarrow({ assigneeId: narrow.assigneeId === data.me ? null : data.me })),
    }] : []),
    {
      key: 'overdue', icon: 'fas fa-triangle-exclamation', label: words.windowOverdue, isOn: narrow.due === 'overdue',
      href: link('#mine:quick=overdue', () => onNarrow({ due: narrow.due === 'overdue' ? null : 'overdue' })),
    },
    {
      key: 'due-week', icon: 'fas fa-calendar-week', label: words.windowNextWeek, isOn: narrow.due === 'week',
      href: link('#mine:quick=due-week', () => onNarrow({ due: narrow.due === 'week' ? null : 'week' })),
    },
  ];
  // A LIT chip covers its field (`FilterPicker.tsx`'s QUICK_CHIP_COVERS); only "incomplete" is the whole of one (`sole`).
  const covered: Record<string, boolean> = {
    // The lit "Just my tasks" chip is the whole of the assignee field (`QUICK_CHIP_COVERS.mine`).
    assignee: space !== undefined && data.me !== null && narrow.assigneeId === data.me,
    done: hiding, completed: narrow.completed === 'set', due: narrow.due === 'overdue' || narrow.due === 'week',
  };
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  const reveal = (dimension: string, on: boolean): void => setRevealed(was => {
    const next = new Set(was);
    if (on) next.add(dimension); else next.delete(dimension);
    return next;
  });
  const base = (dimension: string, caption: string, offerIcon: string, value: unknown, clear: MineNarrow) => {
    const drawn = (value != null && value !== false && !covered[dimension]) || revealed.has(dimension);
    return {
      dimension, caption, offerIcon, drawn,
      offered: !drawn && !(covered[dimension] && dimension === 'done'),
      onRemove: () => { reveal(dimension, false); onNarrow(clear); },
      onReveal: () => reveal(dimension, true),
    };
  };
  const select = <K extends keyof MineNarrow>(dimension: string, key: K, caption: string, offerIcon: string,
    options: MineFilterOption[], read: (next: string) => MineNarrow[K] = next => (next === '' ? null : next) as MineNarrow[K]): MineFilterField => ({
    ...base(dimension, caption, offerIcon, narrow[key], { [key]: null }),
    kind: 'select',
    value: narrow[key] == null ? '' : narrow[key] === UNASSIGNED ? 'none' : String(narrow[key]),
    options,
    onChange: next => onNarrow({ [key]: read(next) }),
  });
  // ── The custom-field trio — `FilterPicker.tsx`'s `mkTrio()`: a field alone
  // is held here, and only a whole question (a field and an operator or a
  // value) — or one ceasing to be whole — reaches the list.
  type Trio = { field: number | null; op: 'set' | 'none' | null; value: string | null };
  const [trio, setTrio] = useState<Trio>({ field: narrow.fieldId ?? null, op: narrow.fieldOp ?? null, value: narrow.fieldValue ?? null });
  const [trioGen, setTrioGen] = useState(0);
  const trioText = useRef(narrow.fieldValue ?? '');
  useEffect(() => {
    setTrio({ field: narrow.fieldId ?? null, op: narrow.fieldOp ?? null, value: narrow.fieldValue ?? null });
    trioText.current = narrow.fieldValue ?? '';
    setTrioGen(gen => gen + 1);
  }, [narrow.fieldId, narrow.fieldOp, narrow.fieldValue]);
  const whole = (one: Trio): boolean => one.field !== null && (one.op !== null || one.value !== null);
  const commitTrio = (next: Trio): void => {
    const was = whole(trio);
    setTrio(next);
    if (was || whole(next)) {
      onNarrow(whole(next) ? { fieldId: next.field, fieldOp: next.op, fieldValue: next.op === null ? next.value : null } : { fieldId: null, fieldOp: null, fieldValue: null });
    }
  };
  const trioField = (): MineFilterTrioField => ({
    ...base('field', words.customField, FIELD_ICON, narrow.fieldId, { fieldId: null, fieldOp: null, fieldValue: null }),
    kind: 'trio',
    field: {
      value: trio.field === null ? '' : String(trio.field),
      options: [{ value: '', label: words.anyField }, ...data.fields.map(one => ({ value: String(one.id), label: one.name }))],
      accessibilityLabel: words.customField,
      onChange: next => commitTrio({ ...trio, field: next === '' ? null : Number(next) }),
    },
    condition: {
      value: trio.op ?? '',
      options: [
        { value: '', label: words.fieldMatches },
        { value: 'set', label: words.fieldAnyAnswer },
        { value: 'none', label: words.fieldNoAnswer },
      ],
      accessibilityLabel: words.fieldCondition,
      caption: words.fieldCondition,
      onChange: next => {
        const op = next === 'set' || next === 'none' ? next : null;
        if (op !== null) trioText.current = '';
        commitTrio({ ...trio, op, value: op === null ? trio.value : null });
      },
    },
    value: {
      text: trio.value ?? '',
      accessibilityLabel: words.fieldValue,
      placeholder: words.fieldValuePlaceholder,
      caption: words.fieldValue,
      disabled: trio.op !== null,
      maxLength: MAX_FIELD_VALUE,
      onChangeText: next => { trioText.current = next; },
      onCommit: () => commitTrio({ ...trio, op: null, value: trioText.current === '' ? null : trioText.current }),
      resetToken: trioGen,
    },
  });

  const windows = (any: string, pairs: [string, string][]): MineFilterOption[] =>
    [{ value: '', label: any }, ...pairs.map(([value, label]) => ({ value, label }))];
  const past: [string, string][] = [['today', words.windowToday], ['week', words.windowLastWeek], ['month', words.windowLastMonth]];
  const priorityName = (value: string): string => ({
    urgent: vocabulary.priorityUrgent, high: vocabulary.priorityHigh, medium: vocabulary.priorityMedium, low: vocabulary.priorityLow,
  } as Record<string, string>)[value] ?? value;
  // The feed carries creator and creation time; core filters the same cards.
  const filterGroups: MineFilterGroup[] = [
    // A space's assignee — the web's `personOptions()`: anyone, me, nobody.
    {
      key: 'who',
      fields: [
        ...(space ? [select('assignee', 'assigneeId', mineWords.columns.assignee, 'fas fa-user', [
          { value: '', label: words.anyAssignee },
          ...(data.me !== null ? [{ value: String(data.me), label: space.assignedToMe }] : []),
          { value: 'none', label: vocabulary.unassigned },
        ], next => (next === '' ? null : next === 'none' ? UNASSIGNED : Number(next)))] : []),
        select('creator', 'creatorId', words.createdBy, 'fas fa-user-pen', [
          { value: '', label: words.anyCreator },
          ...(data.me !== null ? [{ value: String(data.me), label: words.createdByMe }] : []),
          { value: 'none', label: words.creatorUnknown },
        ], next => (next === '' ? null : next === 'none' ? UNASSIGNED : Number(next))),
      ],
    },
    {
      key: 'what',
      fields: [
        select('priority', 'priority', mineWords.columns.priority, 'fas fa-circle-half-stroke', [
          { value: '', label: words.anyPriority },
          ...PRIORITIES.map(one => ({ value: one, label: priorityName(one) })),
        ]),
        select('kind', 'kind', t('task_kind'), 'fas fa-shapes', [
          { value: '', label: t('any_kind') },
          ...KINDS.map(one => ({ value: one, label: t(`type_${one}`) })),
        ]),
        ...(labels.length === 0 ? [] : [select('label', 'labelId', mineWords.columns.label, 'fas fa-tag', [
          { value: '', label: words.anyLabel },
          { value: 'none', label: words.unlabelled },
          ...labels.map(one => ({ value: String(one.id), label: one.name, color: one.color })),
        ], next => (next === '' ? null : next === 'none' ? UNASSIGNED : Number(next)))]),
        {
          ...base('done', words.completionStatus, 'fas fa-circle-check', narrow.hideDone === true, { hideDone: null }),
          kind: 'toggle' as const, checked: hiding, toggleLabel: words.hideCompleted,
          onChange: (next: boolean) => onNarrow(next ? { hideDone: hideOn } : hideNone),
        },
        ...(data.fields.length > 0 ? [trioField()] : []),
      ],
    },
    {
      key: 'when',
      fields: [
        select('due', 'due', words.filterDue, 'fas fa-calendar-day', windows(words.anyDue, [
          ['overdue', words.windowOverdue], ['today', words.windowToday], ['week', words.windowNextWeek],
          ['month', words.windowNextMonth], ['set', words.windowDated], ['none', words.windowUndated],
        ])),
        select('created', 'created', words.createdOn, 'fas fa-calendar-plus', windows(words.anyTime, past)),
        select('modified', 'modified', words.modifiedOn, 'fas fa-clock-rotate-left', windows(words.anyTime, past)),
        select('completed', 'completed', words.completedOn, 'fas fa-calendar-check', windows(words.anyTime, [
          ...past, ['set', words.windowFinished], ['none', words.windowUnfinished],
        ])),
      ],
    },
    {
      key: 'where',
      // A board is named with its workspace, `tenantId:id`: board ids restart per workspace,
      // so two workspaces can each hold a board 5 (`MineNarrow.spaceTenantId`).
      fields: data.offered.spaces.length === 0 ? [] : [{
        ...select('space', 'spaceId', words.space, 'fas fa-table-columns', [
          { value: '', label: words.anySpace },
          ...data.offered.spaces.map(one => ({ value: `${one.tenantId}:${one.id}`, label: one.name })),
        ]) as Extract<MineFilterField, { kind: 'select' }>,
        value: narrow.spaceId == null ? '' : `${narrow.spaceTenantId ?? data.offered.spaces.find(one => one.id === narrow.spaceId)?.tenantId}:${narrow.spaceId}`,
        onChange: (next: string) => {
          const [tenantId, spaceId] = next === '' ? [null, null] : next.split(':').map(Number);
          onNarrow({ spaceId, spaceTenantId: tenantId });
        },
        onRemove: () => { reveal('space', false); onNarrow({ spaceId: null, spaceTenantId: null }); },
      } satisfies MineFilterField],
    },
  ].filter(one => one.fields.length > 0);

  // ── `FilterPicker.tsx`'s two focus moves: the caret lands in a field just
  // added, and a field's ✕ hands focus to "+ Add filter".
  const drawnBefore = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const now = new Set(filterGroups.flatMap(one => one.fields).filter(field => field.drawn).map(field => field.dimension));
    const was = drawnBefore.current;
    const root = wrapper.current;
    if (was !== null && root !== null) {
      for (const dimension of now) {
        if (!was.has(dimension)) {
          root.querySelector<HTMLElement>(`[data-filter-field="${dimension}"] [role="combobox"], [data-filter-field="${dimension}"] [role="switch"]`)?.focus();
        }
      }
      for (const dimension of was) {
        if (!now.has(dimension)) root.querySelector<HTMLElement>('[data-filter-add] [aria-haspopup="menu"]')?.focus();
      }
    }
    drawnBefore.current = now;
  });

  const narrowed = countNarrowed(narrow);

  // Step 9's hoist, ported for 8b's catch-up: Filter is the one panel with a
  // scroll box and floating children (the Add-filter menu, every field's own
  // inline listbox) — `HoistedPanel` (the web's Tier B, reused as-is) portals
  // each to `document.body` so `overflow-y: auto` on the panel never clips
  // them. See `FilterPicker.tsx`'s own `hoistFloating` and
  // `useMinePickerEscape.ts`'s `insideAnyPicker`, which reads the same
  // `data-mine-floating` marker `FilterPicker.tsx` defines to keep a press inside the hoisted menu from
  // closing the panel out from under it.
  const hoistFloating = useCallback(
    (node: ReactNode) => (
      <HoistedPanel>
        <div data-mine-floating>{node}</div>
      </HoistedPanel>
    ),
    []
  );

  return <MinePickerGroupProvider>
    <PickerEscape />
    <div ref={wrapper} className="tasks-toolbar" data-testid="mine-toolbar">
      <ViewSwitchTabs tabs={{
        label: mineWords.view,
        items: [
          ...SHIPPED.filter(key => key === 'list' || onView !== undefined).map(key => ({
            key, glyph: VIEW_GLYPH[key], label: mineWords[key], current: key === view, inertia: false,
            href: link(`#mine:view=${key}`, () => { if (key !== view) onView?.(key); }),
            ...(key === 'calendar' && view !== 'calendar' ? calendarTabFace(calendarMode, mineWords.calendarChrome.mode) : {}),
            ...(key === 'calendar' ? { modesLabel: mineWords.calendarChrome.window, modes: calendarTabModes(mineWords.calendarChrome.mode, mode => link(`#mine:view=calendar&cal=${mode}`, () => onView?.('calendar', mode))) } : {}),
          })),
          // My tasks' matrix tab (`MineScreen::tabs()`): not a space's.
          ...(!space && onView ? [{
            key: 'matrix', glyph: VIEW_GLYPH.matrix, label: t('view_matrix'), current: view === 'matrix', inertia: false,
            href: link('#mine:view=matrix', () => { if (view !== 'matrix') onView('matrix'); }),
          }] : []),
          // `SpaceTabs::CATALOGUE`'s notes tab — the board's notes list. NOT on My tasks:
          // `MineScreen::tabs()` hides it there and `/mine?view=notes` redirects to the Notes page.
          ...(onNotes && space ? [{ key: 'notes', glyph: 'fas fa-note-sticky', label: t('notes_index_title'), href: link('#mine:view=notes', onNotes), current: false, inertia: false }] : []),
          ...(onFiles ? [{ key: 'files', glyph: 'fas fa-paperclip', label: t('desktop_files_title'), href: link('#mine:view=files', onFiles), current: false, inertia: false }] : []),
          // The board's own Activity tab — `route.space` (A of the desktop Focus/Habits/Stats/Activity plan).
          ...(space?.onActivity ? [{ key: 'activity', glyph: 'fas fa-wave-square', label: space.activity, href: link('#mine:view=activity', space.onActivity), current: false, inertia: false }] : []),
          // ⚠️ NO TRASH TAB HERE (M1 of the bin review) — the web draws no
          // "Trash" entry in `SpaceTabs::CATALOGUE` either; its own door in is
          // the masthead's bin button (`SpaceMast.php:128-160`), which
          // `SpaceMastHost.tsx`'s own `onOpenTrash` now answers.
        ],
      }} />
      <span className="tasks-toolbar-break" aria-hidden="true" />
      {savedViews}
      {/* ⚠️ ANCHOR WRAPPER — toolbar-popovers plan, step 8b's catch-up on
          `FilterPicker.tsx`'s own wrapper. `shared/mine.css`'s "anchored
          popovers" block positions the panel under it, right edge. */}
      <div className="tasks-picker tasks-filter-menu" data-picker-anchor="tasks-filters-btn"><MineFilterPanel
        label={narrowed === 0 ? words.filter : words.filtersCount(narrowed)}
        isOn={narrowed > 0}
        // ⚠️ FILTERS ONLY — the workspace chip, scope, sort and group stay.
        // The search stays — `MineScreen`'s own `$clearKeeps` carries `q`.
        clearHref={narrowed > 0 ? link('#mine:filters=clear', () => {
          setRevealed(new Set());
          onClear();
          if (narrow.q != null) onNarrow({ q: narrow.q });
        }) : null}
        clearLabel={words.clearFilters}
        panelTitle={words.filter}
        closeLabel={words.closePanel}
        quickFiltersLabel={words.quickFilters}
        quickOnLabel={words.quickOn}
        quickChips={quickChips}
        groups={filterGroups}
        addFilterLabel={words.addFilter}
        noMoreFiltersLabel={words.noMoreFilters}
        removeLabel={words.removeFilter}
        icon={icon}
        renderFloating={hoistFloating}
        testID="mine-filters"
      /></div>
      {/* ⚠️ ANCHOR WRAPPER — toolbar-popovers plan, step 8b. See the Filter
          wrapper above; `SortPicker.tsx`'s own edge (right) applies here too. */}
      <div className="tasks-picker tasks-sort-menu" data-picker-anchor="tasks-sort-btn"><MineSortPanel
        // Nothing sorted is manual order — "Sort", no ✕ (`sort-menu.blade.php:103-106,123`).
        label={sorts.length === 0 ? words.sort : words.sortsCount(sorts.length)}
        title={words.sort}
        rows={sortRows}
        addOptions={sortAdd}
        clearHref={sorts.length === 0 ? undefined : sortTo([])}
        clearLabel={words.clearSorts}
        closeLabel={words.closePanel}
        manualLabel={words.sortManual}
        addCaption={words.addSort}
        removeLabel={words.removeSort}
        moveUpLabel={words.moveSortUp}
        moveDownLabel={words.moveSortDown}
        reorderLabel={words.reorderSort}
        icon={icon}
        testID="mine-sort"
      /></div>
      {/* List and board only — `GroupPicker.tsx`'s gate, `my-tasks.blade.php:338`'s `@if`.
          ⚠️ ANCHOR WRAPPER — toolbar-popovers plan, step 8b. */}
      {(view === 'list' || view === 'board') && <div className="tasks-picker tasks-group-menu" data-picker-anchor="tasks-group-btn"><MineGroupPanel
        label={group === 'section' ? words.group : (current?.name ?? words.group)}
        triggerIcon={current?.icon ?? 'fas fa-layer-group'}
        title={words.group}
        options={groupOptions}
        // "Back to sections" — present exactly when sections are not in force.
        clearHref={group === 'section' ? undefined : link('#mine:group=section', () => onGroup('section'))}
        clearLabel={words.clearGrouping}
        closeLabel={words.closePanel}
        icon={icon}
        testID="mine-group"
      /></div>}
      <div data-mine-view-tool-slot="" data-testid="mine-view-tool-slot">{viewTool}</div>
      <MineSearchField
        search={searchTerm(narrow.q)}
        clearHref="#mine:q=clear"
        onSearch={value => onNarrow({ q: searchTerm(value) })}
        onClear={() => onNarrow({ q: null })}
        words={mineWords.search}
        testID="mine-search"
      />
    </div>
  </MinePickerGroupProvider>;
}
