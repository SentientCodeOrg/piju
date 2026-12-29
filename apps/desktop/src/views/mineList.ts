/**
 * Core's `MyTasks` as the web's own list draws it — `MineListView`'s groups
 * and columns, one `MineListRowTask` per card. Pure: no database, no DOM.
 * Core still groups, sorts and counts; this only restates each card in the
 * row's shape (`dev-docs/2026-09-23-desktop-mine-unified-list.md`, "Data").
 *
 * A task id is unique only within its workspace, so every row callback
 * closes over its own card, `byKey` is keyed `tenantId:id`, and each row
 * writes `data-tenant-id` for the list's delegated DOM listeners.
 */

import type { Card } from '@piju/core/view/cards';
import type { MyTasks } from '@piju/core/view/mine';
import { datedDay, dayLabel } from '@piju/core/when/format';
import { fieldDisplay } from '@piju/ui/components/app/mine/fieldDisplay';
import type { MineColumn } from '@piju/ui/components/app/mine/MineColumnHead';
import type { MineListGroupShape } from '@piju/ui/components/app/mine/MineListView';
import { t } from '../../../../resources/js/web/t';

type Row = MineListGroupShape['rows'][number];
type ChildRow = Row['children'][number];
type EditableField = NonNullable<Row['editing']>['fields'][number];

/** What a row needs past its card — `localProjection.ts` reads it once per projection. Keyed `tenantId:id` ({@link cardKey}). */
export interface MineRowFacts {
  /** Absent: the server never sent roles, and nothing is hidden. */
  canEdit: Map<string, boolean>;
  /** How many boards list the task — `MyTaskQuery`'s `board_count`. */
  boards: Map<string, number>;
  /**
   * The board the visibility cell names, or null for "Only me" —
   * `Task::visibilitySpace()` (the web's `visibilitySpaceId ?? spaceId`).
   */
  visibility: Map<string, string | null>;
  /** Each workspace's people — the assignee menu off a team board. */
  people: Map<number, { id: number; name: string; initials: string; spaces?: number[] | null }[]>;
  /** Every local label; a row's menu keeps {@link usableLabels}' share of them. */
  labels: { tenantId: number; spaceId: number | null; id: number; name: string; color: string | null }[];
  /** `tenantId:spaceId` of every personal board. */
  personal: Set<string>;
  /** `parentTitles()` of the pinned band's rows — its parent chip. */
  parents?: ReadonlyMap<string, string>;
  /** The "Snoozed & someday" list alone: each held card's coming-back day, null for someday ({@link heldDays}). */
  held?: ReadonlyMap<string, string | null>;
}

/** A card's key everywhere on this screen — a bare id collides across workspaces. */
export function cardKey(card: { tenantId: number; id: number }): string {
  return `${card.tenantId}:${card.id}`;
}

/**
 * An open branch's key: the card's `client_token` when it has one — it
 * survives the sync that turns a local `-5` into the server's `123` — and
 * `tenantId:id` otherwise (a task made elsewhere never changes its id).
 */
export function branchKey(card: { tenantId: number; id: number; clientToken?: string | null }): string {
  return card.clientToken ?? cardKey(card);
}

/** A section grouping's key back to its section: an id, null for "No section", undefined for any other group. */
export function sectionOfKey(key: string): number | null | undefined {
  return key.startsWith('section:') ? Number(key.split(':')[2]) : key.startsWith('nosection:') ? null : undefined;
}

/** Whether a lane takes this card: a "No section" lane is one workspace's, and only that workspace's cards land in it. */
export function laneTakes(key: string, card: { tenantId: number }): boolean {
  return !key.startsWith('nosection:') || Number(key.slice('nosection:'.length)) === card.tenantId;
}

/** `Label::usableOn()`: the board's own labels and its workspace's shared ones. */
export function usableLabels(labels: MineRowFacts['labels'], tenantId: number, spaceId: number): MineRowFacts['labels'] {
  return labels.filter(label => label.tenantId === tenantId && (label.spaceId === null || label.spaceId === spaceId));
}

type Priority = 'urgent' | 'high' | 'medium' | 'low';

export interface MineListWords {
  columns: Record<'title' | 'label' | 'assignee' | 'collaborators' | 'due' | 'priority' | 'space' | 'workspace', string>;
  priorities: Record<Priority, string>;
  onlyMe: string;
  onBoards(count: number): string;
  /** `app.subtask_of` — a promoted row's parent chip. */
  subtaskOf(name: string): string;
  /** `app.field_yes` / `app.field_no` — a checkbox field's cell. */
  yes: string;
  no: string;
}

/** What each row does when pressed — each row closes over its own card. */
export type MineRowHooks = {
  onToggleDone?(card: Card): void;
  onOpenTask?(card: Card): void;
  onRowMenu?(card: Card): void;
  onPick?(card: Card): void;
  /** "Back to my lists" on a held row — clears the snooze and the someday. */
  onHeldBack?(card: Card): void;
  selecting: boolean;
  /**
   * Rows drag — `list.blade.php`'s `$mayDrag`: manual order (no sort) in the
   * section grouping. A promoted row never does; a sub-task does outside bulk
   * mode (`ListHost.tsx`'s `buildChild()`).
   */
  manual: boolean;
  /** The tick and ○ refuse presses while a write is admitted or a bulk act runs. */
  disabled: boolean;
  picked(card: Card): boolean;
  /**
   * A row's inline controls — asked only where `canEdit` is not `false`;
   * absent (mutations locked) draws none. `seed` is the reader's own
   * arrangement: the placement, and their own labels' ids.
   */
  editing?(card: Card, seed: { sectionId: number | null; mineLabelIds: number[]; fields: EditableField[] }): Row['editing'];
  /** A branch's fold, kept by the host so it survives a revision — absent leaves the row's own. */
  expanded?(card: Card): boolean;
  onToggleExpanded?(card: Card): void;
};

/**
 * Title, due, collaborators, assignee, label, priority, space — and workspace
 * when there is more than one — then the templated fields, each called what
 * the board named it: `MyTasksController`'s `columnOrder`. Collaborators is
 * hidden while nothing drawn comes from a team board (`$hasAssignedTasks`).
 *
 * ⚠️ ASSIGNEE AND TASK VISIBILITY (`space`) START HIDDEN on My tasks, as the
 * web's `ColumnPreference::forMine` has them (`-assignee`, `-space`); the
 * column menu brings either back, and a stored arrangement wins.
 */
export function mineListColumns(words: MineListWords, manyWorkspaces: boolean, fields: MyTasks['fields'] = [], teamWork = false, board = false): MineColumn[] {
  // A board is one space: `SpaceController`'s `columnOrder` — label, assignee
  // and collaborators (drawn once two people can hold a task), due, priority.
  const keys = board ? ['title', 'label', 'assignee', 'collaborators', 'due', 'priority'] as const
    : ['title', 'due', 'collaborators', 'assignee', 'label', 'priority', 'space', ...(manyWorkspaces ? ['workspace' as const] : [])] as const;
  const plain = { hidden: false, sortable: false, groupable: false, sort: null };
  return [
    ...keys.map(key => ({
      ...plain, key, label: words.columns[key], class: `tasks-col-${key}`, cellClass: `tasks-col-${key}`, locked: key === 'title',
      hidden: ((key === 'collaborators' || (board && key === 'assignee')) && !teamWork) || (!board && (key === 'assignee' || key === 'space')),
    })),
    ...fields.map(field => ({ ...plain, key: `field.${field.id}`, label: field.name, class: 'tasks-field-col', cellClass: 'tasks-field-cell', locked: false })),
  ];
}

export function mineListGroups(
  data: MyTasks,
  input: {
    today: string; locale?: string; words: MineListWords; facts: MineRowFacts; heading(group: MyTasks['groups'][number]): string; hooks: MineRowHooks;
    /** A space page's own `canEdit` (`space_roles`) — see `rowCommon()`. */
    spaceCanEdit?: boolean;
  },
): { groups: MineListGroupShape[]; byKey: Map<string, Card> } {
  const byKey = new Map<string, Card>();
  // The row's own section fact — the reader's placement first, then the
  // personal board's (core's `taskSections`) — and their own labels.
  const sectionNames = new Map(data.sections.map(section => [section.id, section.name]));
  const own: Own = {
    placed: new Map(data.taskSections.map(row => [`${row.tenantId}:${row.id}`, row.sectionId])),
    labels: new Map(data.mineLabels.map(row => [`${row.tenantId}:${row.id}`, row.labels])),
    fields: data.fields,
    fieldValues: data.fieldValues,
    personalBoard: data.personalBoard,
    space: data.space ?? null,
    spaceCanEdit: input.spaceCanEdit ?? true,
    collaborators: data.collaborators ?? {},
  };
  const sections = new Map(data.sections.map(section => [section.id, section]));
  const groups = data.groups.map((group): MineListGroupShape => ({
    key: String(group.key),
    section: sectionShape(group, input.heading(group), sections.get(sectionOfKey(String(group.key)) ?? NaN)),
    rows: group.cards.map((card) => {
      byKey.set(cardKey(card), card);
      for (const child of data.children[cardKey(card)] ?? []) byKey.set(cardKey(child), child);
      return mineListRow(card, input, own, sectionNames, data);
    }),
    total: group.cards.length,
  }));
  return { groups, byKey };
}

/**
 * A heading as `ListHost.tsx`'s `buildGroups()` shapes it: every group folds
 * but the assigned arm, and a real section of the board carries its own flag,
 * colour, limit and description — `isReal` is what draws its rename and ⋯.
 */
function sectionShape(group: MyTasks['groups'][number], name: string, section: MyTasks['sections'][number] | undefined): MineListGroupShape['section'] {
  if (section === undefined) return { name, foldable: String(group.key) !== 'assigned', color: group.color ?? null };
  return {
    name, foldable: true, isReal: true, isDone: section.isDone, color: section.color ?? null,
    wipLimit: section.wipLimit ?? null, description: section.description ?? null,
  };
}

type Own = {
  placed: Map<string, number | null>;
  labels: Map<string, MyTasks['mineLabels'][number]['labels']>;
  fields: MyTasks['fields'];
  fieldValues: MyTasks['fieldValues'];
  personalBoard: MyTasks['personalBoard'];
  space: MyTasks['personalBoard'];
  spaceCanEdit: boolean;
  collaborators: NonNullable<MyTasks['collaborators']>;
};

/**
 * A row's field cells — the web's `resolveFields()`: the folded answer as
 * `fieldDisplay()` words it (a date as the day's name), coloured by the
 * select choice it names.
 */
function fieldCells(card: Card, own: Own, today: string, words: MineListWords, locale?: string): Row['fields'] {
  const answers = own.fieldValues[`${card.tenantId}:${card.id}`] ?? {};
  return own.fields.map(field => ({
    key: `field.${field.id}`,
    ...fieldDisplay(field.type, answers[field.id], colours(field), { yes: words.yes, no: words.no, date: value => dayLabel(value, today, locale) }),
  }));
}

function colours(field: MyTasks['fields'][number]): Record<string, string> {
  return Object.fromEntries(field.choices.flatMap(choice => (choice.color === null ? [] : [[choice.label, choice.color]])));
}

/**
 * A row's field controls — the web's `resolveEditableFields()`, and only on a
 * row homed on the reader's personal board (`ownsPickers`): the field ids are
 * that board's, and a write naming one off it is the server's refusal. A
 * folded answer from any other board stays read-only, as on the web.
 */
function editableFields(card: Card, own: Own): EditableField[] {
  const board = own.personalBoard;
  if (board === null || card.tenantId !== board.tenantId || card.spaceId !== board.spaceId) return [];
  const answers = own.fieldValues[`${card.tenantId}:${card.id}`] ?? {};
  return own.fields.map(field => ({
    key: `field.${field.id}`,
    fieldId: field.id,
    type: field.type,
    value: answers[field.id] ?? '',
    label: field.name,
    choices: field.type === 'select' ? field.choices.map(choice => ({ value: choice.label, label: choice.label, color: choice.color })) : undefined,
  }));
}

type RowInput = { today: string; locale?: string; words: MineListWords; facts: MineRowFacts; hooks: MineRowHooks };

/**
 * A top-level row, its direct children folded under it — the web's
 * `buildRow()` (`ListHost.tsx`): `subCount` counts the drawn (filtered)
 * children, never a raw total; a promoted row names its parent.
 */
function mineListRow(card: Card, input: RowInput, own: Own, sectionNames: Map<number, string>, data: MyTasks): Row {
  const key = `${card.tenantId}:${card.id}`;
  const { words, hooks } = input;
  const kids = data.children[key] ?? [];
  const parent = data.promotedFrom[key];
  const sectionId = own.placed.get(key) ?? null;
  const boards = input.facts.boards.get(key) ?? 1;
  return {
    ...rowCommon(card, input, own),
    boardCount: boards,
    sharedTooltip: boards > 1 ? words.onBoards(boards) : null,
    repeats: card.repeats === true,
    promotedFrom: parent ? { id: parent.id, title: parent.title, tooltip: words.subtaskOf(parent.title) } : null,
    sortable: hooks.manual && !parent,
    sectionName: sectionId === null ? null : sectionNames.get(sectionId) ?? null,
    held: heldOf(card, input),
    subCount: kids.length === 0 ? null : { done: kids.filter(kid => kid.done).length, total: kids.length },
    children: kids.map((kid): ChildRow => ({
      ...rowCommon(kid, input, own),
      nestedCount: data.nested[`${kid.tenantId}:${kid.id}`] ?? null,
      depth: 1,
      parentId: card.id,
      sortable: hooks.manual && !hooks.selecting,
    })),
    expanded: hooks.expanded?.(card),
    onToggleExpanded: hooks.onToggleExpanded && (() => hooks.onToggleExpanded?.(card)),
    selecting: hooks.selecting,
    picked: hooks.picked(card),
    onPick: hooks.onPick && (() => hooks.onPick?.(card)),
  };
}

/** The held list's chip ("Until Fri 17" / "Someday") and its way back; absent off that list. */
function heldOf(card: Card, { today, facts, hooks }: RowInput): Row['held'] {
  const key = `${card.tenantId}:${card.id}`;
  if (!facts.held?.has(key) || hooks.onHeldBack === undefined) return undefined;
  const until = facts.held.get(key) ?? null;
  return {
    chip: until === null ? t('someday_chip') : t('snoozed_until', { date: datedDay(until, today) }),
    backLabel: t('held_back'),
    onBack: () => hooks.onHeldBack?.(card),
  };
}

/** What a top-level row and a child share — the web's `MineListRowCommon`. A child has no tick of its own. */
function rowCommon(card: Card, { today, locale, words, facts, hooks }: RowInput, own: Own): Omit<ChildRow, 'nestedCount'> {
  const key = `${card.tenantId}:${card.id}`;
  const sectionId = own.placed.get(key) ?? null;
  const mineLabels = own.labels.get(key) ?? [];
  // "Cannot say" keeps the tick — `mayEdit()`'s rule for a server that never sent roles.
  // On a space, the board's own right AND a task homed on it — `MineWire::rowFor()`'s
  // `in_array($task->space_id, $editableSpaceIds)`.
  const canEdit = own.space
    ? own.spaceCanEdit && card.tenantId === own.space.tenantId && card.spaceId === own.space.spaceId
    : facts.canEdit.get(key) ?? true;
  const priority = (['urgent', 'high', 'medium', 'low'] as const).find(one => one === card.priority);
  const kind = card.type === 'milestone' || card.type === 'approval' ? card.type : 'task';
  return {
    id: card.id,
    title: card.title,
    done: card.done,
    kind,
    taskType: kind,
    spaceId: card.spaceId,
    tenantId: card.tenantId,
    canEdit,
    editing: canEdit ? hooks.editing?.(card, { sectionId, mineLabelIds: mineLabels.map(label => label.id), fields: editableFields(card, own) }) : undefined,
    labels: card.labels.map(label => ({ id: label.id, name: label.name, color: hex(label.color) })),
    mineLabels: mineLabels.map(label => ({ ...label, color: hex(label.color) })),
    assignee: card.assignee ? { name: card.assignee.name, avatar: { initials: card.assignee.initials, avatar: null } } : null,
    collaborators: (own.collaborators[key] ?? []).map(person => ({ id: person.id, name: person.name, avatar: { initials: person.initials, avatar: null } })),
    due: card.dueDate === null ? null : { text: dayLabel(card.dueDate, today, locale), title: card.dueDate, tone: card.late ? 'overdue' : 'plain' },
    priority: priority === undefined || priority === 'medium' ? null : { label: words.priorities[priority], tone: priority },
    priorityValue: priority ?? '',
    visibility: visibilityOf(facts.visibility.has(key) ? facts.visibility.get(key) ?? null : card.spaceName ?? '', words),
    workspaceName: card.workspaceName,
    fields: fieldCells(card, own, today, words, locale),
    blockedCount: card.blockedCount,
    blockedTooltip: card.blockedTooltip,
    pending: card.pending,
    openSubtasks: card.openSubtasks,
    // Each caller states its own — `mineListRow()` and its children.
    sortable: false,
    // `pickerSpaceId`'s rule (`ListHost.tsx`): only a row homed on the page's
    // board is arranged on it — the reader's personal board, or the space.
    canArrange: own.space ? card.tenantId === own.space.tenantId && card.spaceId === own.space.spaceId
      : facts.personal.has(`${card.tenantId}:${card.spaceId}`),
    disabled: hooks.disabled,
    onToggleDone: hooks.onToggleDone && (() => hooks.onToggleDone?.(card)),
    onOpenTask: hooks.onOpenTask && (() => hooks.onOpenTask?.(card)),
    onRowMenu: hooks.onRowMenu && (() => hooks.onRowMenu?.(card)),
  };
}

function visibilityOf(board: string | null, words: MineListWords): Row['visibility'] {
  return board === null ? { ownBoard: true, label: words.onlyMe } : { ownBoard: false, label: board };
}

/** A label colour the row may paint — 3, 6 or 8 hex digits, as the web accepts. */
export function hex(color: string | null): string | null {
  return color && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color) ? color : null;
}
