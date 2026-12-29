/**
 * `/mine`'s list — the container half. Turns `MineWire::forView('list', …)`'s
 * wire (ids, enums, dictionaries — `props.ts`) into `MineListView`'s finished
 * props (chips, disc-and-name pairs, grouped rows), and owns every piece of
 * this page that touches `window`: `window.TasksDueLabel` (through
 * `web/app/schedule/load.ts`'s `loadDueLabel()`, awaited from a mount effect
 * — see `dueWords`'s own docblock below for why a synchronous read of
 * `web/seams.ts`'s `dueLabel()` used to leave the page silently wrong — never
 * read directly either way) and the browser translator (`web/t.ts`'s
 * `t()`/`tChoice()`).
 * `resources/js/web/screens/App/Mine.tsx` (a second batch's file) renders
 * this as `<ListHost page={props} icon={icon} />` and nothing else —
 * `mine-stage1-react-notes.md`'s own seam.
 *
 * ⚠️ NO INERTIA HERE, AND THAT IS NOT AN OVERSIGHT. Every other Tier B
 * container this batch read (`Files.tsx`, `Activity.tsx`) calls
 * `router.visit`, `useChrome`, `useFlash` — this file calls none of them.
 * Read-only stage 1 has no write to visit and no navigation to make (see
 * `resources/js/ui/app/mine/MineListRow.tsx`'s own docblock on why the
 * row-open button and the promoted-parent chip's link are both facts here,
 * not presses — `MineTaskRow` carries no task-detail URL to send a press to),
 * and the page-level chrome (`useChrome`, flash, the mast, the toolbar) is
 * `Mine.tsx`'s own job, one level up, exactly as `FilesView` (Tier A) leaves
 * `useChrome`/`useFlash` to `Files.tsx` and never calls them itself. This
 * file sits at the SAME level `Toolbar.tsx` does — a second Tier B half
 * `Mine.tsx` composes beside the mast — rather than at `Files.tsx`'s.
 *
 * ⚠️⚠️ REVISED — THE ROW VOCABULARY WAS NEVER MISSING. This docblock used to
 * say `/mine`'s wire ships no row vocabulary at all, that every `t()`/
 * `tChoice()` call below names a ROOT-group key `PijuT` never receives, and
 * that a shipped build therefore read "priority_urgent" on an urgent
 * priority chip. That was a mis-scoped grep against `lang/en/app.php`'s `js`
 * array (`'js' => [` at :3695 to its matching `]` at :5420): every one of
 * `unassigned`, `priority_urgent/high/low`, `type_milestone/approval`,
 * `mark_complete/incomplete`, `subtasks`, `nested_subtasks`, `blocked_flag`,
 * `section_description` was already inside it. `repeat`, `on_boards`,
 * `subtask_of` and `visibility_only_me` were the genuine misses and have
 * since been added to all three locales — see `resolveVisibility()`'s own
 * docblock for the one word that changed as a result. See
 * `resources/js/ui/app/mine/MineListRow.tsx`'s own docblock for the fuller
 * correction; nothing below needed to change because of it.
 */

import { useTokens } from '../../../ui/tokens';
import { useRootTextScale } from '../../chrome/useRootTextScale';
import { loadRowCursor } from '../../rowCursor';
import { loadComplete } from '../../complete';
import { toggleComplete } from '../../seams';
import { Pressable, Text, View } from '@piju/ui';
import { PinnedBand, type PinnedRow } from '@piju/ui/components/app/home/PinnedBand';
import { daysBetween } from '@piju/core/when/day';
import { MineBoardComposer } from '../../../ui/app/mine/MineBoardComposer';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { router } from '@inertiajs/react';

import {
  MINE_WIP_CHOICE_VALUES,
  type MineSectionHeadProps,
  MineAddTaskRow,
  MineBulkBar,
  MineColumnAddPanel,
  MineComposerRow,
  mineColumnGrowthFactor,
  type MineColumnHeadMenu,
  type MineColumnMenuVocabulary,
  type DateChipShape,
  type LabelChipShape,
  type MineAssigneeShape,
  type MineCollaboratorShape,
  type MineColumn,
  type MineDateInputOptions,
  type MineEditableField,
  type MineFieldCellShape,
  type MineListChildTask,
  type MineListGroupShape,
  type MineListRowTask,
  type MineOption,
  type MinePriorityShape,
  type MineRowChange,
  type MineRowEdit,
  type MineRowEditing,
  type MineRowVocabulary,
  type MineTitlePasteResult,
  type MineVisibilityShape,
  type TaskKind,
} from '@piju/ui/components/app/index';
// Deep relative path for the stage-6 bulk toggle, matching `BoardHost.tsx`'s
// own precedent for a component this same file portals into
// `[data-mine-view-tool-slot]` rather than pulling from the barrel.
import { MineBulkToggle } from '../../../ui/app/mine/MineBulkToggle';
import { WindowedMineList } from './WindowedMineList';
import { MineDateCell } from './MineDateCell';
import { SchedulePickerHost } from '../schedule/SchedulePickerHost';
import { BulkDeadline } from './BulkDeadline';
import { SCHEDULE_GLYPHS } from '../schedule/glyphs';
import type { SchedulePickerChrome } from '../../../ui/app/schedule/SchedulePicker';
import { MineSectionDrag } from './MineSectionDrag';
import { DATE_CLEAR, DATE_EMPTY, DATE_PLUS } from '../schedule/glyphs';
import { assignablePeople } from '../../assignable';
import { handleVisit } from '../../nav';
import { useMineColumns } from './useMineColumns';
import { useMineSelection } from './useMineSelection';
import { useMineSections } from './useMineSections';
import { useMineTaskCreate } from './useMineTaskCreate';
import { useMineFieldDisplay } from './useMineFieldDisplay';
import { flash, linkTitle, openRowMenu, whenOutboxSettles, type DueLabel } from '../../seams';
import { loadDueLabel } from '../schedule/load';
import { heldOf } from './heldRow';
import { t, tChoice } from '../../t';
import { mineEmptyState } from './mineEmpty';
import { useMineRowEdit } from './useMineRowEdit';
import { armMineRowDrag, type MineRowDragHandlers } from './rowDrag';
import { useMineRowMove } from './useMineRowMove';
import { minePlacement, type MineSurface } from './minePlacement';
import { useMineRowMenu } from './useMineRowMenu';
import { useMineLive } from './useMineLive';
import type { MineFetchMore, MineFetchMorePage } from './useMineFetchMore';
import type { MineRowGroupRef, MineRowGroupRole } from './mineRowOrder';
import type { MineColumnsChrome, MineDuplicateSpace, MineListGroup, MineListProps, MineTaskRow } from './props';
/*
 * ⚠️ IMPORTED FROM ITS OWN FILE, NOT FROM `ui/app`'s BARREL — the same door
 * `MineBulkToggle` and `MineBoardComposer` above already come through.
 * `MineSectionDuplicate` is not re-exported by `resources/js/ui/app/index.ts`
 * and this batch does not add it there: that file is a shared barrel several
 * sessions are editing, and nothing here needs it to be.
 */
import {
  MineSectionDuplicate,
  mineOtherDuplicateSpace,
  type MineSectionDuplicateAnswers,
  type MineSectionDuplicateLabels,
} from '@piju/ui/components/app/mine/MineSectionDuplicate';
import type { MineSectionDuplicateWhere } from '@piju/ui/components/app/mine/MineSectionMenu';
import { duplicateSection } from './sectionDuplicate';

/**
 * One section's locally painted "Cards at once" limit, and the server value it
 * was painted against.
 *
 * ⚠️ `against` IS THE WHOLE POINT OF THE PAIR. Without it the only question a
 * container can ask is "has any response landed since?", which cannot tell a
 * fetch-more that changed this group's limit from one that merely re-sent it —
 * and `useMineFetchMore`'s `mergeGroups()` rebuilds `listGroups` on both. With
 * it the question is the one that matters: does the server still say what it
 * said when the reader made this paint?
 */
interface MineWipOverride {
  /** `outcome.limit` — the SERVER's clamp, never the ask. `null` is "No limit", a stored answer. */
  limit: number | null;
  /** `MineListGroup.wipLimit ?? null` as it stood when this override was stored. */
  against: number | null;
}

export interface ListHostProps {
  page: MineListProps & {
    columns: MineColumn[];
    emptyText: string;
    truncatedNote: string | null;
    /**
     * `App\Services\ScheduleChrome::for()` — the schedule panel's bundle.
     *
     * ⚠️ OPTIONAL, AND ABSENT MEANS NO PANEL RATHER THAN A THROW. Every real
     * `/mine` response carries it (`MineScreen::chrome()`); a fixture written
     * before stage 2 does not, and a date cell with no provider above it draws
     * itself and does nothing when pressed — the bargain
     * `useSchedulePicker()` already keeps.
     */
    schedule?: SchedulePickerChrome & { today: string };
    /**
     * `MineScreen::duplicateDestinations()` — where "Duplicate section" may
     * send a copy, and whether the dialog exists on this page at all.
     *
     * ⚠️ `null` AND `[]` ARE DIFFERENT ANSWERS AND NEITHER MAY BE COLLAPSED
     * INTO THE OTHER — `list.blade.php:1186-1202`'s own account of the defect.
     * `null` is "this page draws no section headings to duplicate from"
     * (`/mine`, and every board view that is not the section-grouped list for
     * a reader who may arrange); `[]` is "the dialog IS drawn and there is no
     * OTHER board to copy to" — the reader whose only other board is
     * ARCHIVED, for whom "In this space" and "In a new space…" both still
     * work. The old `!isEmpty()` guard conflated them and took the dialog
     * away from exactly that reader, losing the one destination that would
     * have worked. So `canDuplicate` below is `!== null`, NEVER `.length`.
     *
     * ⚠️ OPTIONAL ONLY FOR FIXTURES, exactly like `schedule` above: the wire
     * always carries the key (`MineScreen::chrome()` returns all of its keys
     * unconditionally). `undefined` is folded to `null` at the one read below,
     * so a fixture written before this prop existed draws no duplicate row —
     * which is what `/mine` does anyway.
     */
    duplicateSpaces?: MineDuplicateSpace[] | null;
    /**
     * `MineScreen::columnsChrome()` — the heading row's own chrome, of which
     * "Manage custom fields" is the only member today.
     *
     * ⚠️ OPTIONAL AND TOLERANT OF ABSENCE ON PURPOSE — the server half of this
     * key is landing in a file this batch does not own, and the two halves
     * must be able to land in either order. Absent, or `manageFields: null`,
     * draws nothing at the foot of the column-arrange panel, which is exactly
     * `/mine`'s own answer forever: `list.blade.php:781` gates that footer on
     * `$canManage`, which `MyTasksController` never sets.
     */
    columnsChrome?: MineColumnsChrome;
  };
  /**
   * The fetch-more controls, hoisted to `Mine.tsx` — stage 5c. `useMineFetchMore`
   * is now called ONCE for the whole screen, on the raw Inertia props, so that
   * screen's own count chip and this host fold off the identical object rather
   * than two independent folds that could disagree. `page` above is already
   * that fold's OUTPUT (`Mine.tsx`'s own `page`, passed straight through); this
   * is the CONTROL half — `fetchMore()`, `loading`, `canFetchMore` — this file
   * still owns its own Pressable for.
   */
  fetchMore: MineFetchMore<MineFetchMorePage>;
  /**
   * WHICH SURFACE THIS LIST IS — `minePlacement.ts`, resolved ONCE by
   * `Mine.tsx` from `AppScreenProps.url` and handed down. It decides where a
   * top-level row's placement is written: `/mine`'s sections are the READER'S
   * (`mine_links`, person-scoped) while `/spaces/{space}`'s are the BOARD'S
   * (`space_links`, and the write must name the board). Both writers that need
   * it — `useMineRowEdit()`'s section picker and `useMineRowMove()`'s drag —
   * take it from this ONE prop.
   *
   * ⚠️ OPTIONAL, AND ABSENT IS `'mine'` — every fixture and every caller before
   * work-surfaces page 12, unchanged.
   */
  surface?: MineSurface;
  /**
   * Show a settings screen OVER this list — `Mine.tsx`'s own `open()`, the one
   * `SpaceSettingsModal` this screen ever mounts, handed down rather than a
   * second one opened from here.
   *
   * The only caller is the column panel's "Manage custom fields" row, which is
   * `space-panel.js`'s `data-space-settings-open="fields"` in React: Blade
   * slides the board's settings out OVER the columns precisely so that leaving
   * the page does not lose their horizontal scroll.
   *
   * ⚠️ OPTIONAL, AND ABSENT MEANS THE ANCHOR IS LEFT ALONE — a plain press
   * then follows the href as a document load, which is exactly what a reader
   * without UIkit gets from the Blade page. No fixture is obliged to supply a
   * modal to render a menu.
   */
  onOpenSettings?: (href: string) => void;
  icon: (glyph: string) => React.ReactNode;
}

/**
 * `MineWire`'s own rule for every one of its dictionaries: "shaped like a
 * map, ships as an array when empty" (`props.ts`'s own section header) —
 * `Record<string, T> | []` never indexes cleanly without this guard.
 */
function dictGet<T>(dict: Record<string, T> | readonly unknown[], key: number | string): T | undefined {
  if (Array.isArray(dict)) return undefined;

  return (dict as Record<string, T>)[String(key)];
}

/** `TasksDueLabel.label`'s translator is `(key, fallback)` — two arguments, not `t()`'s `(key, params?)`. Same wrapper `TaskSurface.tsx:845` and `SchedulePickerHost.tsx:260` already use: the fallback is never read because `when_yesterday`/`when_today`/`when_tomorrow` are the three keys `mine-stage1-react-notes.md` confirms are present in every locale's `js` group. */
function translateDue(key: string): string {
  return t(key);
}

/**
 * `FieldDefinition::choicePairs()`, ported — stage 2b, for a SELECT field's
 * editable choice list. `field-cell.blade.php`'s own docblock names the two
 * stored shapes: `["To do", …]` (no choice has ever carried a colour) or
 * `[{"label": "To do", "color": "#94a3b8"}, …]`. Only the ORDERED LABELS come
 * out of this — the colour for each is read from `colourMap`
 * (`TaskFieldService::colourMap()`'s own ALREADY-VALIDATED copy, the same
 * rule `choiceColors()` follows server-side) rather than re-parsed and
 * re-checked here, so this file never re-implements the six-digit-hex check
 * `choicePairs()` itself guards with.
 */
function decodeChoices(raw: string | null): string[] {
  if (raw === null) return [];

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  const labels: string[] = [];

  for (const choice of parsed) {
    if (typeof choice === 'string') {
      const trimmed = choice.trim();

      if (trimmed !== '') labels.push(trimmed);

      continue;
    }

    if (typeof choice === 'object' && choice !== null && 'label' in choice) {
      const label = String((choice as { label: unknown }).label ?? '').trim();

      if (label !== '') labels.push(label);
    }
  }

  return labels;
}

/**
 * Where the branches a reader has open are kept, per board —
 * `list-inline.js:319-332`'s `openKey()`, THE SAME STRING.
 *
 * ⚠️ THE SAME KEY IS THE POINT, NOT A COINCIDENCE. During the rollout a
 * reader crosses between the Blade `/mine` and this one; writing to a
 * different key would greet them with every branch shut on the other side.
 * Blade builds it from `window.TASKS_SPACE_ID`, which `my-tasks.blade.php:537`
 * sets to `$space->id` — the SAME personal board `MyTasksController:1160`
 * sends as `pickerSpaceId`, so this reads the fact off the wire rather than
 * off a global.
 *
 * ⚠️ AND `sessionStorage`, NOT `localStorage`, WHICH THAT FILE ALSO ARGUES:
 * *"A folded SECTION is a standing preference about a space… An open branch
 * is where the reader is RIGHT NOW: it should survive the page reloading
 * under them and be gone when they come back tomorrow."*
 */
function openBranchKey(spaceId: number | null): string {
  return `app.open.${spaceId ?? 0}`;
}

/**
 * The branch ids in whatever is in storage — `list-inline.js:189-207`.
 *
 * ⚠️ Defensive: storage is a string another tab could have written, or a
 * previous version could have shaped differently. A list must not fail to
 * draw because a fold could not be read.
 */
function openBranchesIn(raw: string | null): string[] {
  if (raw === null || raw === '') return [];

  try {
    const parsed: unknown = JSON.parse(raw);

    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * That list with one branch opened or closed — `list-inline.js:216-222`.
 *
 * ⚠️ Filtered first, always. Opening a branch that is already recorded would
 * push a second copy, and a list that grows on every click is one that
 * eventually will not fit in storage.
 */
function withBranch(ids: readonly string[], id: number | string, isOpen: boolean): string[] {
  const without = ids.map(String).filter((each) => each !== String(id));

  return isOpen ? [...without, String(id)] : without;
}

/** `list-inline.js:341-352` — private browsing, or storage disabled. Nothing is remembered; nothing breaks. */
function readOpenBranches(key: string): string[] {
  try {
    return openBranchesIn(window.sessionStorage.getItem(key));
  } catch {
    return [];
  }
}

/** `list-inline.js:354-362` — the branch still opens; it just will not survive the next reload. */
function writeOpenBranches(key: string, ids: readonly string[]): void {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Nothing to do, and nothing to say: the fold is a convenience.
  }
}

/**
 * The real date control the due cell asks for — `MineDateInputOptions`, and
 * the one element on this page that has to be a browser's own.
 *
 * ⚠️ RENDERED CLOSED, NEVER UNMOUNTED. `date-field.blade.php:67-69` and
 * `app.css:6512-6525`: *"Moved out of the flow rather than display:none. The
 * field has to take focus in the same tick as the press that revealed it, and
 * Safari will not focus an element that was display:none a moment ago."* The
 * closed style below is that rule copied — absolute, 1×1, transparent, inert.
 *
 * ⚠️ AND THE OPEN ONE RELEASES THE INPUT'S OWN MINIMUM. `app.css:6535-6558`:
 * a native date input's intrinsic width is "dd/mm/yyyy" plus the browser's
 * calendar button, which is wider than the deadline column, so `min-width: 0`
 * plus `max-width: 100%` is what keeps an open picker inside its cell — *"the
 * field simply shows fewer characters at a time, which costs nothing, because
 * the moment it is open the reader is using the PICKER."*
 *
 * ⚠️ `showPicker()` GUARDED, `date-field.js:188-198`'s own words: *"Chrome
 * only opens the calendar for a real gesture, and this IS one — the click that
 * got us here. Guarded because Safari and Firefox have no showPicker, where
 * focusing the field is the whole affordance."*
 */
function MineDateBox(options: MineDateInputOptions): React.ReactElement {
  const field = useRef<HTMLInputElement | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    const node = field.current;

    if (node !== null && options.open && !wasOpen.current) {
      node.focus();

      if (typeof node.showPicker === 'function') {
        try {
          node.showPicker();
        } catch {
          // A browser that refuses is a browser where the field is focused
          // and typing still works.
        }
      }
    }

    wasOpen.current = options.open;
  }, [options.open]);

  const closed: React.CSSProperties = {
    position: 'absolute',
    width: '1px',
    height: '1px',
    padding: 0,
    border: 0,
    opacity: 0,
    pointerEvents: 'none',
  };

  const shown: React.CSSProperties = {
    position: 'static',
    width: '100%',
    minWidth: 0,
    maxWidth: '100%',
    height: 'auto',
    padding: '.1rem .25rem',
    border: 0,
    borderBottom: '1px solid var(--accent)',
    borderRadius: 0,
    opacity: 1,
    pointerEvents: 'auto',
    font: 'inherit',
    fontSize: '.78rem',
    color: 'var(--ink)',
    backgroundColor: 'transparent',
    boxSizing: 'border-box',
  };

  return (
    <input
      // ⚠️ REMOUNTED WHEN THE VALUE MOVES UNDER IT — the clear button and a
      // refused save both write `value` from outside, and an uncontrolled
      // input ignores a changed `defaultValue`. Same bargain
      // `MineEditableText` makes, stated in its own docblock.
      key={options.value}
      ref={field}
      type="date"
      defaultValue={options.value}
      aria-label={options.accessibilityLabel}
      data-testid={options.testID}
      style={options.open ? shown : closed}
      // `date-field.js:256-265` (gone since round 6, 2026-09-18) relabelled
      // and closed on `change` as well as blur, "because picking a day in
      // Chrome's calendar does not blur the field and the reader has
      // finished either way"; `list-inline.js:679` is what SAVES on that
      // same `change`.
      onChange={(event) => options.onCommit(event.currentTarget.value)}
      onBlur={options.onDismiss}
    />
  );
}

/** How long a click on a title waits to see whether it is the first half of a double-click. */
const RENAME_CLICK_MS = 250;

/**
 * Start renaming a task's title: the field answers F2 itself (`MineEditableText`'s
 * `renameOnRequest`), so a double-click or an F2 on the row is delivered as one.
 * `apps/desktop/src/views/Mine.tsx` keeps the same three lines.
 */
function renameTitle(title: HTMLElement): void {
  title.focus();
  title.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
}

/**
 * Dismiss every list column menu panel and add-column panel currently open
 * when `target` falls outside its own anchor.
 *
 * Sibling of `BoardHost.tsx`'s `closeOutsideColumnMenus`.
 */
export function closeOutsideListColumnMenus(target: EventTarget | null): void {
  document.querySelectorAll<HTMLElement>('[data-mine-list-column-menu], [data-mine-list-column-add-menu]').forEach((panel) => {
    const anchor = panel.parentElement;

    if (anchor === null) return;
    if (target instanceof Node && anchor.contains(target)) return;

    anchor.querySelector<HTMLElement>('[aria-haspopup="menu"], [aria-haspopup="true"], [aria-expanded="true"]')?.click();
  });
}

export function ListHost(props: ListHostProps): React.ReactElement {
  /**
   * ⚠️ `page` IS `props.page` DIRECTLY, ALREADY FOLDED — hoisted to
   * `Mine.tsx` at stage 5c. `useMineFetchMore` used to be called HERE, on
   * `props.page`; it is now called once, in `Mine.tsx`, on the whole screen's
   * raw props, so this host's own reads — `rowsById`, `resolveGroups()`, the
   * completion overlay, the open-branch walk, all written against "the rows
   * on screen" — draw off the identical fold `Mine.tsx`'s own count chip
   * uses, rather than a second one racing it. `props.fetchMore` carries the
   * CONTROLS (`fetchMore()`, `loading`, `canFetchMore`) this file's own
   * Pressable below still needs.
   *
   * ⚠️ STILL THE SAME OBJECT AS THE RAW WIRE PAGE UNTIL A PAGE IS ACTUALLY
   * APPENDED, referentially — that guarantee lives in the hook, not in where
   * it is called from, so every `useMemo`/`useEffect` below that lists a
   * slice of `page` keeps the dependency identities it was written against.
   */
  const page = props.page;
  const fetch = props.fetchMore;
  const surface = props.surface ?? 'mine';
  /**
   * Where every placement this host makes is written — one value for the whole
   * list, `minePlacement.ts`. `useMineRowEdit()` (the section picker) takes it
   * here; `useMineRowMove()` (the drag and the keyboard move) is handed the
   * same two scalars and builds an identical one, so the picker and the drag
   * cannot address different tables.
   */
  const placement = useMemo(
    () => minePlacement(surface, page.pickerSpaceId ?? null),
    [surface, page.pickerSpaceId]
  );
  const displayField = useMineFieldDisplay(page.readerNow);

  // ⚠️ THE VIEW-TOOL SLOT — stage 6, batch 5. `Toolbar.tsx` (a sibling under
  // `Mine.tsx`, never a wrapper of this component) draws
  // `[data-mine-view-tool-slot]` unconditionally; this file finds it once
  // painted and portals the bulk toggle into it, the identical pattern
  // `BoardHost.tsx:575-585` already uses for `MineBoardDetails`. See that
  // file's own top docblock for why a portal rather than a prop: `Toolbar`
  // and this component are siblings `Mine.tsx` never threads a prop between.
  const [viewToolSlot, setViewToolSlot] = useState<Element | null>(null);

  useEffect(() => {
    setViewToolSlot(document.querySelector('[data-mine-view-tool-slot]'));
  }, []);

  const labelsById = new Map(page.labels.map((label) => [label.id, label]));
  /**
   * The reader's OWN label vocabulary, kept apart from `labelsById` on
   * purpose: which map an id resolves in is what decides whether its chip
   * wears the personal ring and which endpoint a press writes to. Same set on
   * every row — it belongs to the person, not to a board.
   */
  const mineLabelsById = new Map((page.mineLabels ?? []).map((label) => [label.id, label]));
  const spacesById = new Map(page.spaces.map((space) => [space.id, space]));
  /** The reader's pins (`MineListProps.pinned`): the band draws them and the groups skip them. */
  const pinnedIds = new Set(page.pinned.map((row) => row.id));
  /** `resolveFields()`'s own lookup for a field's `type` — see that method's docblock. */
  const fieldsById = new Map(page.fields.map((field) => [field.id, field]));

  // ── Stage 2b — inline editing ─────────────────────────────────────────
  /** `useMineRowEdit.ts`'s own factory — see that file's own docblock on why the HOOK is called once, here, and the function it returns per row below. */
  const editFor = useMineRowEdit(page.mineLabels ?? [], placement);

  const tokens = useTokens();
  useEffect(() => { void loadRowCursor(); }, []);

  /**
   * Which branches this reader has open — `list-inline.js:319-366`, hoisted
   * out of `MineListRow` where it was `useState`.
   *
   * ⚠️ IT HAD TO LEAVE THE ROW, AND WINDOWING IS WHY. A row the window
   * unmounts loses its own state, so an open branch scrolled off the top came
   * back shut — and, because `.tasks-pane` sets `overflow-anchor: none`
   * deliberately (`app-shell.css:102`, for `resort.js`), the row shrinking on
   * re-mount jumped the page under the reader. Kept here, a re-mounted row is
   * expanded again and its measured height is the one the window already had.
   */
  const openKey = openBranchKey(page.pickerSpaceId);
  const [openBranches, setOpenBranches] = useState<readonly string[]>(() => readOpenBranches(openKey));

  /**
   * A workspace switch changes the board this page arranges, and Blade keeps
   * one open set per board — re-seeded rather than carried across.
   *
   * ⚠️ IT SKIPS THE MOUNT, AND THAT IS NOT A MICRO-OPTIMISATION. `useState`
   * above has already read storage, BEFORE the first paint; an effect that
   * re-read it on mount would make the initial read look redundant (it is
   * not — an effect runs after the browser has laid the rows out, and a
   * branch that opens a frame late moves everything under it on a pane that
   * sets `overflow-anchor: none`). Skipping it also makes that first read
   * load-bearing rather than decorative, which is the difference a test can
   * see.
   */
  const seededFor = useRef(openKey);

  useEffect(() => {
    if (seededFor.current === openKey) return;

    seededFor.current = openKey;
    setOpenBranches(readOpenBranches(openKey));
  }, [openKey]);

  const openBranchIds = new Set(openBranches);

  function toggleBranch(taskId: number): void {
    const next = withBranch(openBranches, taskId, !openBranchIds.has(String(taskId)));

    writeOpenBranches(openKey, next);
    setOpenBranches(next);
  }

  /**
   * Which rows are showing a value that has not left the machine — see
   * `MineListRowCommon.pending`.
   *
   * ⚠️ CLEARED ALL AT ONCE, NEVER PER ENTRY, and `web/offline/offline.ts:1898` owns
   * that rule: *"an entry knows the URL it was, not the rows on screen drawn
   * from it, and the queue reaching zero is the one moment when EVERY marker
   * is stale at once."* `clearPending()` does exactly this to the DOM twins;
   * this is the same moment reaching the same fact in React.
   */
  const [pendingIds, setPendingIds] = useState<ReadonlySet<number>>(() => new Set());

  useEffect(() => whenOutboxSettles(() => setPendingIds((was) => (was.size === 0 ? was : new Set()))), []);

  function markRowPending(taskId: number): void {
    setPendingIds((was) => {
      if (was.has(taskId)) return was;

      const next = new Set(was);

      next.add(taskId);

      return next;
    });
  }

  /**
   * Tasks ticked done on this list and not yet in the address — the next
   * `redraw()` moves them into `?kept=`, which the server's DEFAULT hide spares
   * (`SpaceFilters::$keptDone`): the row stays, struck through, its open
   * sub-tasks still under it, until the reader leaves the view.
   */
  const keptDone = useRef(new Set<number>());

  /**
   * Ask the server for this list again — `TasksViewRefresh.redrawOrReload()`'s
   * own job, which `list-inline.js:781-806` reaches for when a row no longer
   * belongs where it is drawn.
   *
   * ⚠️ `router.visit`, NEVER `router.reload()`, and this project has already
   * paid for the difference once. `MineWire`'s own container contract
   * (app/Services/MineWire.php:110-131) states it: `reload()` *"forces
   * `async: true`, which is neither interruptible nor guarded by the
   * request's own params, so a page fetch a reader has since abandoned … can
   * land after the fresh one and append stale rows under it. `router.visit`'s
   * SYNC stream cancels an in-flight one instead."* `SpaceCreateHost.tsx:302`
   * is the same four options for the same reason.
   *
   * ⚠️ NO `data: { cursor }`, WHICH IS WHAT MAKES THIS A REDRAW RATHER THAN A
   * FETCH-MORE. The contract passes a cursor to APPEND the next page; this
   * asks for the list from the top, because what changed is where one row
   * belongs and only the server knows the answer.
   *
   * ⚠️ AND `only:` IS `page.fetchMoreOnly`, OFF THE WIRE. `MineWire`'s own
   * docblock: *"Ask `fetchMoreOnly()` for the prop list, never hand-write it —
   * `spaces` was missing from the hand-written one for a whole revision."* An
   * empty list (a fixture that ships none) asks for the whole page instead,
   * which is heavier and still correct; `only: []` would mean nothing at all.
   */
  function redraw(): void {
    const only = page.fetchMoreOnly;
    // Ticked done here: named in `kept`, IN the address so every later re-ask
    // (a live update, a fetch-more) names them too, until the reader leaves.
    const url = new URL(window.location.href);
    const kept = new Set([...(url.searchParams.get('kept') ?? '').split(','), ...[...keptDone.current].map(String)].filter(Boolean));
    keptDone.current.clear();
    if (kept.size > 0) url.searchParams.set('kept', [...kept].join(','));

    router.visit(url.toString(), {
      ...(only.length > 0 ? { only } : {}),
      ...(kept.size > 0 ? { replace: true } : { preserveUrl: true }),
      preserveScroll: true,
      preserveState: true,
    });
  }

  /** Every order this page is under — the primary and every tie-breaker (`MineSort.sorts`). */
  const sortedOn = new Set<string>([page.sort.key, ...page.sort.sorts.map((entry) => entry.key)]);

  /**
   * A write settled and moved a fact — decide whether the list has to be
   * asked for again. See `MineRowChange`.
   *
   * ⚠️ A SECTION MOVE IS ITS OWN QUESTION, AND `list-inline.js:752-812` IS
   * BOTH HALVES OF IT. When the headings ARE the sections the row now belongs
   * under a different one — *"a row sitting in the wrong group states
   * something false about where the task is, so it is reloaded rather than
   * patched — the server knows what is in the other heading and this file does
   * not"* — and when they are not, a move changes no heading and is a flash
   * and nothing more, UNLESS completion moved with it, because then *"its
   * checkbox, its strikethrough, the counts in the headings and, under
   * `deadline` grouping, which heading it belongs under are all downstream of
   * one bit."* `section` is never a sort key, so it never reaches the test
   * below.
   *
   * ⚠️ AND EVERY OTHER FACT COSTS A ROUND TRIP ONLY WHERE IT IS READ. An edit
   * to a field nobody is sorting or grouping by leaves the row exactly where
   * it belongs; asking the server again for it would be a request whose answer
   * is the page already on screen.
   */
  function afterSave(change: MineRowChange): void {
    if (change.fact === 'section') {
      if (page.grouping.key === 'section' || change.completionMoved === true) redraw();

      return;
    }

    if (page.grouping.key === change.fact || sortedOn.has(change.fact)) redraw();
  }

  /**
   * Say why a write was refused — `list-inline.js:737`'s own
   * `warn(error.message || t('save_failed'))`, which this port had dropped
   * entirely: the row flashed red, put the value back and never told the
   * reader what the server had said.
   *
   * ⚠️ `flash()`, WHICH SAYS IT HERE — `web/seams.ts`'s own docblock on the
   * difference: `flashOnNextPage` writes the sentence to sessionStorage for
   * the NEXT document load, which is right for a page that reloads after an
   * act and wrong here, because an inline save reloads nothing. A
   * message left in storage would surface on some other screen minutes later,
   * or never.
   *
   * ⚠️ AND THE FALLBACK WORD IS THE SERVER'S OWN, `app.save_failed`, present
   * in the `js` group in all three locales — the same key vanilla falls back
   * to at this exact call site.
   */
  function sayRefusal(error: string | null): void {
    flash(error !== null && error !== '' ? error : t('save_failed'), 'danger');
  }

  /**
   * Which boards' people have already been asked for, once the answers are in
   * — `assignee-pick.js`'s own `fetched` map, one layer up (the PROMISE cache
   * is `web/assignable.ts`'s; this is what re-renders the rows when one
   * resolves).
   */
  const [peopleBySpace, setPeopleBySpace] = useState<Record<number, MineOption[]>>({});
  const live = useRef(true);

  useEffect(() => {
    live.current = true;

    return () => {
      live.current = false;
    };
  }, []);

  function loadAssignable(spaceId: number): void {
    if (peopleBySpace[spaceId] !== undefined) return;

    void assignablePeople(spaceId).then((people) => {
      // ⚠️ AN EMPTY ANSWER CHANGES NOTHING — `assignee-pick.js:347`'s own
      // `admins.length === 0` guard. A board that offered nobody must leave
      // the picker holding "Unassigned" and whoever has the task, not replace
      // that with an empty menu.
      if (!live.current || people.length === 0) return;

      // ⚠️ THE FACE TRAVELS WITH THE NAME — a reported defect, 2026-09-10:
      // *"after clicking on the assignee dropdown the propics disappear"*.
      // This used to map to `{value, label}` alone, so a row on somebody
      // else's board drew the holder's face from the wire on first paint and
      // then lost it the instant this fetch landed — the menu that replaced it
      // was a list of names. `assignee-pick.js:378-379` writes `data-avatar`
      // AND `data-initials` onto every option it builds from this same
      // endpoint, and `:413-414` onto the kept holder; the answer carries both
      // (`web/assignable.ts`'s `AssignablePerson`), so nothing had to be
      // fetched or invented to fix it. `MinePerson` spells the photo
      // `avatarUrl` and this endpoint spells it `avatar` — the same value
      // under two names, which is why this maps rather than spreads, exactly
      // as `assigneeOptions` above already does.
      setPeopleBySpace((was) =>
        was[spaceId] !== undefined
          ? was
          : {
              ...was,
              [spaceId]: people.map((person) => ({
                value: String(person.id),
                label: person.name,
                avatarUrl: person.avatar,
                initials: person.initials,
              })),
            }
      );
    });
  }

  /**
   * The people one row's picker may offer.
   *
   * ⚠️ THREE STATES, ALL OF THEM BLADE'S. On the reader's own board it is
   * `page.assignable` (`list-row.blade.php:588-598`, `$ownsPickers`). On
   * anybody else's, before the fetch, it is "Unassigned" plus WHOEVER HOLDS
   * IT — `:600-616`: *"A wrapper whose only option is the empty one would
   * flash 'Unassigned' over a task that is assigned."* After the fetch it is
   * that board's own list, PLUS the holder if the board no longer offers them
   * (`assignee-pick.js:406-420`: *"Somebody removed from a board still holds
   * the tasks they were given"*).
   */
  function assigneeOptionsFor(row: MineTaskRow, ownsPickers: boolean): MineOption[] {
    if (ownsPickers) return assigneeOptions;

    const offered = peopleBySpace[row.spaceId] ?? [];
    const held = row.assignedTo;
    const out: MineOption[] = [{ value: '', label: t('unassigned') }, ...offered];

    if (held !== undefined && held !== null && !offered.some((option) => option.value === String(held))) {
      const person = dictGet(page.people, held);

      out.push({
        value: String(held),
        label: person?.name ?? String(held),
        avatarUrl: person?.avatarUrl ?? null,
        initials: person?.initials ?? null,
      });
    }

    return out;
  }

  /**
   * Who the "add a collaborator" menu offers on one row.
   *
   * ⚠️ THE READER IS LEFT OUT ON `/mine` AND OFFERED ON A BOARD, which is the
   * same split `page.collaboratorsIncludeReader` draws the discs by. On
   * `/mine` every row is already the reader's own work, so offering them
   * their own name is offering a write that says nothing; on a board, putting
   * yourself on a colleague's card is the ordinary thing to do.
   *
   * ⚠️ AND `assignable[0]` IS THE READER ON `/mine` ALONE.
   * `MyTasksController::assignableAdmins()` returns a ONE-entry list holding
   * the reader; `SpaceController::assignableAdmins()` returns every member of
   * the board SORTED BY NAME, so that index is an arbitrary colleague there.
   * Reading it under the flag keeps it on the surface where it is true — an
   * unconditional read would have quietly dropped whoever sorts first on
   * every board out of every add-menu.
   */
  function collaboratorOptionsFor(row: MineTaskRow, ownsPickers: boolean): MineOption[] {
    const readerId = page.collaboratorsIncludeReader ? undefined : page.assignable[0]?.id;
    const people = ownsPickers ? collaboratorOptions : (peopleBySpace[row.spaceId] ?? []);

    return people.filter((p) => {
      const id = Number(p.value);
      if (readerId !== undefined && id === readerId) return false;
      if (row.assignedTo !== undefined && row.assignedTo !== null && id === row.assignedTo) return false;
      return true;
    });
  }

  /**
   * `list-row.blade.php:300`'s own source anchor — the ELEMENT, because Tier A
   * has neither an anchor nor a `target`.
   */
  function renderSourceLink(url: string): React.ReactNode {
    return (
      <a
        className="tasks-source-link"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        title={url}
        aria-label={t('source_open')}
        data-source-link
      >
        <i className="fas fa-link" aria-hidden="true" />
      </a>
    );
  }

  /**
   * A pasted address in a row's NAME box — `list-inline.js:940-1008`,
   * transcribed rather than re-argued.
   *
   * ⚠️ `TasksLinkTitle.handlePaste` DOES THE WHOLE DANCE, and reaching it
   * through `web/seams.ts` rather than re-writing it is deliberate: it
   * recognises a sole address, asks the server for the page's name, swaps the
   * address for that name IN THE BOX at the caret it landed at, and answers
   * `settled(found, held)`. `held` is the question this caller cannot ask for
   * itself — *"`settled`, NOT `swapped`, so a paste whose title never arrives
   * still records the ADDRESS … BUT ONLY WHILE THE ADDRESS IS STILL IN THE
   * BOX"* — and getting it wrong once already filed a link the reader had
   * just deleted.
   *
   * ⚠️ NOTHING AT ALL HAPPENS WHERE THE CLIPBOARD HELD NO SOLE ADDRESS.
   * `handlePaste` returns before calling either hook, so `recognised` stays
   * false and this answers `null` — the paste is an ordinary paste and the
   * blur that follows saves the title the ordinary way.
   *
   * ⚠️ AND A REFUSAL PUTS THE BOX BACK HERE, not in the row — the row holds
   * `current`, this holds the `<input>`, and vanilla writes
   * `input.value = serverValue(input)` at exactly this point (`:1004`).
   */
  function titlePasteFor(write: MineRowEdit) {
    return (event: ClipboardEvent, base: string): Promise<MineTitlePasteResult | null> => {
      const module = linkTitle();
      // ⚠️ BOUND ONCE, NOT OPTIONAL-CHAINED AT THE CALL. Two guards for one
      // fact is one guard nobody can break a test against: with `?.` at the
      // call site below, deleting this line changed nothing observable.
      const handlePaste = module?.handlePaste;
      const pendingGlyph = module?.pendingGlyph;
      const input = event.currentTarget as HTMLInputElement | null;

      if (handlePaste === undefined || input === null) return Promise.resolve(null);

      return new Promise<MineTitlePasteResult | null>((resolve) => {
        let recognised = false;
        let pastedUrl = '';

        handlePaste(input, event, {
          // ⚠️ FIRES SYNCHRONOUSLY, before anything is asked — the address is
          // the part the reader cannot retype from memory.
          pending: (url) => {
            recognised = true;
            pastedUrl = url;
            pendingGlyph?.(input, true);
          },
          settled: (found, held) => {
            const url = found !== null ? found.url : pastedUrl;

            pendingGlyph?.(input, false);

            if (!held) {
              resolve(null);

              return;
            }

            void write.onPasteLink(input.value, url).then((result) => {
              if (!result.ok) input.value = base;

              resolve(result);
            });
          },
        });

        if (!recognised) resolve(null);
      });
    };
  }

  /** `list-row.blade.php:482-490`'s own option list — `Unsectioned` first, then the reader's own board sections, in reading order. Shared: every editable row on the reader's own board offers the identical list. */
  const sectionOptions: MineOption[] = [
    { value: '', label: t('unsectioned') },
    ...page.sections.map((section) => ({ value: String(section.id), label: section.name })),
  ];

  /** `list-row.blade.php:639-648`'s own option list — `Unassigned` first, then (at most) the reader. `page.assignable` carries exactly one entry on this page — `MineAssignableOption`'s own docblock. */
  // ⚠️ THE FACE TRAVELS WITH THE NAME. `MineAssignableOption` has carried
  // `initials` and `avatar` since stage 0b, and Blade draws both — `data-avatar`
  // and `data-initials` on every option (`list-row.blade.php:643-644`) and on
  // the one in the cell (`:656`). The first React port mapped people to
  // `{value, label}` and dropped them, so a list of faces became a list of
  // names. `MinePerson`'s own field is `avatarUrl`; the assignable list's is
  // `avatar` — the same value under two names, which is why this maps rather
  // than spreads.
  const assigneeOptions: MineOption[] = [
    { value: '', label: t('unassigned') },
    ...page.assignable.map((person) => ({
      value: String(person.id),
      label: person.name,
      avatarUrl: person.avatar,
      initials: person.initials,
    })),
  ];

  const collaboratorOptions: MineOption[] = page.assignable.map((person) => ({
    value: String(person.id),
    label: person.name,
    avatarUrl: person.avatar,
    initials: person.initials,
  }));

  // The shared completion command handles confirmation, optimistic DOM changes,
  // refusal and the outbox. Mirror its settled fact into React, then re-fetch
  // so filters, grouping and repeating successors reflect server decisions.
  const [completionOverrides, setCompletionOverrides] = useState<ReadonlyMap<number, boolean>>(() => new Map());
  /**
   * WIP limits painted after `POST /sections/{id}/limit` — `list-sections.js`'s
   * own `paintLimit()`, which writes the badge from `body.limit` without a
   * redraw. `page.listGroups` still carries the previous value until something
   * reloads the page; without this map the count stays bare (`7` instead of
   * `7/3`) and the menu looks dead. `Map.has` matters: `null` is "No limit",
   * a stored answer, not "no override".
   *
   * ⚠️ AN OVERRIDE IS DROPPED WHEN THE SERVER'S OWN `wipLimit` FOR THAT GROUP
   * HAS MOVED SINCE IT WAS TAKEN — per group, and on a genuine
   * `fetch.redrawToken` change for the whole map. This reconciles two rules
   * that were each right about a different half, and `against` below is what
   * lets them both hold at once.
   *
   * `eb68f869` cleared the map whenever `page.listGroups` changed, for a
   * reason that is entirely real and is kept here in its own words: *"A live
   * redraw, an add/delete section, or a fetch-more fold brings the server's
   * own `wipLimit` on those groups (fetch-more merge takes page 2's fields,
   * including the limit). Leaving the map up would mask a teammate's or
   * other-tab change for the life of the page — vanilla's `redrawList()`
   * self-heals; this must too."* `mergeGroups()` in `useMineFetchMore.ts`
   * really does take page 2's fields for a group page 1 already held
   * (`out[index] = { ...group, ids: appendUnique(…) }`), so after an append
   * the server's value can genuinely have changed under a local paint.
   *
   * What that rule could not tell apart is an append that changed the limit
   * from one that did not — and `page.listGroups` is rebuilt by the fold
   * either way, so asking for more rows discarded a limit the reader had set
   * moments earlier, mid-scroll, that nothing had asked to discard.
   *
   * So the comparison is on the thing that actually matters. Each override
   * remembers the server value it was taken against; `liveWipLimit()` paints
   * it only while the server still says that, and steps aside the moment the
   * server says something else. A teammate's change self-heals on an append
   * exactly as it does on a redraw; an append that restates the same limit
   * leaves the reader's paint alone. And once the server's own value catches
   * up with the ask, the override is inert of its own accord rather than
   * needing to be swept.
   *
   * `Map.has`/`undefined` still matters: `null` is "No limit", a stored
   * answer, not "no override". Kept HERE rather than in `useMineSections`:
   * the badge is drawn from `buildGroups()`, and the board host has no WIP
   * setter to share with.
   */
  const [wipLimitOverrides, setWipLimitOverrides] = useState<ReadonlyMap<string, MineWipOverride>>(() => new Map());
  /**
   * Per-section ticket for in-flight limit writes. The ⋯ menu fires
   * `onSetWipLimit` and closes without awaiting, so "3" then "No limit" in
   * quick succession can land out of order — last RESPONSE must not paint
   * over a newer ask. Same shape as `completionLoading` above: a ref the
   * render never reads.
   */
  const wipLimitSeq = useRef<Map<string, number>>(new Map());

  /**
   * The SERVER's own `wipLimit` for each group on this response, by
   * `MineListGroup.id` — the baseline an override records itself against.
   *
   * Read at the moment an override is stored rather than compared out of a
   * closure later, so "has the server's value moved since?" is answered
   * against what the server had actually said by then. Keyed by the RAW group
   * id (`''` for unsectioned, the section id as a string), which is what
   * `wipLimitOverrides` is keyed by too — never by `MineListGroupShape.key`,
   * which prefixes `section-`.
   */
  const serverWipLimits = React.useMemo(() => {
    const out = new Map<string, number | null>();

    for (const group of page.listGroups) out.set(group.id, group.wipLimit ?? null);

    return out;
  }, [page.listGroups]);

  /**
   * What the badge draws for one group: the reader's own paint while the
   * server still says what it said when they made it, and the server's value
   * otherwise. See `wipLimitOverrides`' own docblock for why the test is on
   * the baseline rather than on whether any response has landed.
   */
  function liveWipLimit(groupId: string, server: number | null): number | null {
    const override = wipLimitOverrides.get(groupId);

    return override !== undefined && override.against === server ? override.limit : server;
  }

  const completionLoading = useRef(new Set<number>());
  function onToggleDone(id: number): void {
    const node = document.querySelector(`[data-task-row][data-task-id="${id}"] [data-complete]`);
    if (!node || node.getAttribute('aria-disabled') === 'true' || completionLoading.current.has(id)) return;
    completionLoading.current.add(id);
    void loadComplete().then(() => {
      if (node.isConnected) toggleComplete(node, node.getAttribute('aria-checked') !== 'true');
    }).finally(() => completionLoading.current.delete(id));
  }
  useEffect(() => {
    const known = new Set([...page.tasks, ...page.assignedGroup.tasks, ...Object.values(page.subtasks)].map(row => row.id));
    function completed(event: Event): void {
      const detail = (event as CustomEvent<{ id?: string; done?: boolean; queued?: boolean }>).detail;
      const id = Number(detail?.id);
      if (!known.has(id)) return;
      event.preventDefault();
      setCompletionOverrides(was => new Map(was).set(id, detail?.done === true));
      if (detail?.done === true) keptDone.current.add(id);
      if (detail?.queued) markRowPending(id);
      else redraw();
    }
    document.addEventListener('tasks:task-completed', completed);
    return () => document.removeEventListener('tasks:task-completed', completed);
  }, [page]);
  /**
   * ⚠️ ONE RESET, ON `fetch.redrawToken` — G1 AND G2's fix, together, because
   * they are one rule.
   *
   * These two maps are optimistic overlays: a fact this browser painted ahead
   * of the server, which the NEXT response the server sends unasked is going
   * to settle. Both used to key off a slice of `page` — `[page.tasks,
   * page.assignedGroup.tasks, page.subtasks]` and `[page.listGroups]` — which
   * was exactly right while `page` WAS the Inertia prop, because then a new
   * array identity meant a new response had re-cut the list.
   *
   * `useMineFetchMore`'s fold broke that: an APPEND builds new `tasks`,
   * `assignedGroup` and `listGroups` too, so pressing "Load more" read as a
   * redraw and threw both overlays away. The reader who ticked a row offline
   * saw it un-tick; the reader who had just set a WIP limit saw the badge go
   * bare again — neither with any request in flight that would put it back.
   *
   * `redrawToken`'s own contract is the one thing that answers the real
   * question: "a value whose REFERENCE changes when, and only when, a
   * response this hook did NOT ask for has landed — a redraw, a live-update
   * re-ask, a sort/filter/grouping change. An append leaves it alone."
   *
   * ⚠️ AND THE GUARD IS NOT COSMETIC. This effect runs on mount too, and an
   * unguarded `setState(new Map())` there is a second render on every paint
   * of a live page. Replacing an empty map with an empty map says nothing.
   */
  useEffect(() => {
    setCompletionOverrides((was) => (was.size === 0 ? was : new Map()));
    setWipLimitOverrides((was) => (was.size === 0 ? was : new Map()));
    wipLimitSeq.current = new Map();
  }, [fetch.redrawToken]);

  /**
   * Every row this response carries, from EITHER arm, keyed by id — what a
   * `listGroups` entry's own `ids` resolve against. See `buildGroups()`'s own
   * docblock for why an id can name a row from `assignedGroup.tasks` just as
   * often as from `tasks`, and why one combined map is correct regardless of
   * which arm a given id turns out to name (a row is never in both).
   */
  const rowsById = new Map<number, MineTaskRow>();

  for (const row of page.tasks) rowsById.set(row.id, row);
  for (const row of page.assignedGroup.tasks) rowsById.set(row.id, row);

  // ⚠️ `readerNow`'s OWN Y-m-d, sliced off the STRING — REVISED. This used to
  // be `new Date(page.readerNow)`, which is the reader's INSTANT, not their
  // day: `web/dueLabel.ts:92`'s `classify()` reduces whatever Date it is given
  // to LOCAL fields via `.getFullYear()`/`.getMonth()`/`.getDate()` — this
  // BROWSER's own zone, not the reader's. A reader in Asia/Tokyo on a browser
  // in UTC, 00:30 local: `readerNow` is `…T00:30:00+09:00`, still Sep 9 in
  // UTC, so `new Date(readerNow).getDate()` answered 9 while the server had
  // already filed the row under Sep 10 and computed `overdue` against it —
  // the row contradicting its own heading, which is the exact failure
  // AGENTS.md's `HostClock` rule ("a person's day is asked of the server,
  // never derived from an instant handed to a browser Date object") exists to
  // prevent. `new Date(year, monthIndex, day)` from the string's own leading
  // 10 characters sidesteps the browser's zone entirely: constructing FROM
  // local Y/M/D fields and reading them back via the SAME three getters
  // `classify()` uses is internally consistent in any zone this machine
  // happens to run in, because both halves of that round trip are the
  // browser's own "local" — never the reader's instant reduced through it.
  const readerDay = page.readerNow.slice(0, 10);
  const [todayYear, todayMonth, todayDay] = readerDay.split('-').map(Number);
  const today = new Date(todayYear, todayMonth - 1, todayDay);

  /**
   * `window.TasksDueLabel`, once `web/dueLabel.ts` is actually on the document —
   * REVISED. This used to read `dueLabel()` (the seam) synchronously, once,
   * at render time. `web/dueLabel.ts` is the first of `loadDrawer()`'s fourteen
   * modules and is published by a separate Vite entry
   * (`app-layouts-admin-5.js`); when this page's own React chunk finishes
   * evaluating before that entry has, the seam answered `undefined`,
   * `resolveDue()` took its raw-ISO fallback, and — because nothing here ever
   * re-rendered — the page simply stayed wrong: every date silently degraded
   * to `2026-09-05`-shaped text, intermittently, with no code change between
   * a run that showed it and one that did not.
   *
   * `loadDueLabel()` (`web/app/schedule/load.ts`) is the sanctioned way to
   * reach it — `web/seams.ts`'s own `dueLabel()` docblock: "THE MODULE ITSELF
   * IS LOADED BY `web/app/schedule/load.ts`'s `loadDueLabel()`, NOT BY THIS
   * FILE" — and `TaskSurface.tsx:829-836`/`SchedulePickerHost.tsx` already
   * hold it in exactly this shape: a `useState` seeded `undefined`, filled in
   * by a mount effect once the (memoised, shared) `loadDrawer()` promise
   * settles. `translateDue()` below is the same two-argument wrapper those
   * two already use, cited in its own docblock.
   */
  const [dueWords, setDueWords] = useState<DueLabel | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    void loadDueLabel().then((words) => {
      if (!cancelled) setDueWords(words);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const vocabulary: MineRowVocabulary = {
    unassigned: t('unassigned'),
    markComplete: t('mark_complete'),
    markIncomplete: t('mark_incomplete'),
    subtasks: t('subtasks'),
    nestedSubtasks: t('nested_subtasks'),
    repeats: t('repeat'),
    milestone: t('type_milestone'),
    approval: t('type_approval'),
    // ⚠️ REVISED — NOW IN THE `js` GROUP. This used to read as the bare key
    // "sections"; a later PHP session added it (`lang/en/app.php`'s `js`
    // array, and its `es`/`it` siblings), the same way `repeat`/`on_boards`/
    // `subtask_of`/`visibility_only_me` were before it — see this file's own
    // header docblock.
    sections: t('sections'),
    selectTask: t('select_task'),
    // ── Stage 2b — inline editing ─────────────────────────────────────────
    tasksField: t('tasks'),
    priorityField: t('priority'),
    priorityLow: t('priority_low'),
    priorityMedium: t('priority_medium'),
    priorityHigh: t('priority_high'),
    priorityUrgent: t('priority_urgent'),
    assigneeField: t('assignee'),
    dueField: t('due'),
    addDueDate: t('add_due_date'),
    clearDate: t('clear_date'),
    // ⚠️ THE ROW'S GRIP, NOT THE HEADING'S — two different sentences under one
    // word. `sectionProps` above asks for `section_drag_hint` ("Drag to move",
    // `list.blade.php:848`); a ROW's grip says `drag_hint` ("Drag to
    // reorder", `list-row.blade.php:217`). Both keys are in all three locales.
    dragHint: t('drag_hint'),
    openTaskDetails: t('open_task_details'),
    rowMenu: t('row_menu'),
    // A queued row's marker in words — the dashed outline alone was invisible
    // to a screen reader and easy to miss by eye.
    pending: t('task_row_pending'),
    // ⚠️ THE ASSIGNEE MENU SEARCHES ONLY ABOVE TEN PEOPLE — the rule set on
    // 2026-09-10, and the one thing on this list Blade does not do at all:
    // `assignee-pick.js` has no search box, at any size. A board of six is a
    // wall of faces you read; a board of forty is a list you scroll past the
    // person you wanted. `MineInlinePicker` counts the REAL options (the
    // "Unassigned" row carries an empty value and is not a member) and draws
    // the box past `searchFrom`, which defaults to ten.
    searchPeople: t('assignee_search'),
    noPeopleMatch: t('assignee_no_match'),
    addLabel: t('add_label_short'),
    noLabelsInSpace: t('no_labels_in_space'),
    // The two group headings in the label menu. Drawn only when BOTH groups
    // have something in them — `MineLabelMenu` decides that, since a reader
    // with no personal labels should see the list they saw before this
    // existed, not a list with one heading over it.
    labelsBoard: t('labels_board'),
    labelsMine: t('labels_mine'),
    collaborators: t('collaborators'),
    addCollaborator: t('add_collaborator'),
    collaboratorsNeedSpace: t('collaborators_need_space'),
    noColleaguesInSpace: t('no_colleagues_in_space'),
    // `app.js.open_subtasks_tick` — `MineListRow` appends it to the
    // checkbox's own accessibility label; see that file's `openSubtasksWords`.
    openSubtasks: (count) => tChoice('open_subtasks_tick', count),
  };

  function resolveLabels(ids: number[] | undefined): LabelChipShape[] {
    if (ids === undefined) return [];

    const out: LabelChipShape[] = [];

    for (const id of ids) {
      const label = labelsById.get(id);

      if (label !== undefined) out.push({ id: label.id, name: label.name, color: label.color });
    }

    return out;
  }

  /** The same resolution against the reader's own vocabulary — `mine_label_task`, drawn ringed. */
  function resolveMineLabels(ids: number[] | undefined): LabelChipShape[] {
    if (ids === undefined) return [];

    const out: LabelChipShape[] = [];

    for (const id of ids) {
      const label = mineLabelsById.get(id);

      if (label !== undefined) out.push({ id: label.id, name: label.name, color: label.color });
    }

    return out;
  }

  function resolveAssignee(id: number | undefined): MineAssigneeShape | null {
    if (id === undefined) return null;

    const person = dictGet(page.people, id);

    if (person === undefined) return null;

    return { name: person.name, avatar: { initials: person.initials, avatar: person.avatarUrl ?? null } };
  }

  function resolveCollaborators(ids: number[] | undefined): MineCollaboratorShape[] {
    if (!ids || ids.length === 0) return [];

    const collaborators: MineCollaboratorShape[] = [];

    for (const id of ids) {
      const person = dictGet(page.people, id);

      if (person !== undefined) {
        collaborators.push({
          id,
          name: person.name,
          avatar: { initials: person.initials, avatar: person.avatarUrl ?? null },
        });
      }
    }

    return collaborators;
  }

  /**
   * `list-row.blade.php`'s `TaskSort::SPACE` case — REVISED, finding 2. This
   * used to test `spaceId === ` the common `space` key's `id`, i.e. "is this
   * row on the ACTIVE workspace's own personal board". Blade's real
   * condition (`list-row.blade.php:751`) is `$task->space?->isPersonal()` —
   * a fact about THAT space alone, not a comparison against which workspace
   * happens to be active. A reader belongs to more than one workspace has
   * ONE PERSONAL BOARD PER WORKSPACE (`TaskSpaceService::personalSpaceIds()`),
   * so the id comparison drew every row from any OTHER workspace's own
   * personal board as a shared board — `fa-users` and that board's name
   * ("My tasks") where Blade draws `fa-lock` and "Only me". Fixed now that
   * the wire states the fact directly: `MineSpaceListItem.personal`
   * (`props.ts`'s own docblock on it, added alongside `MineWire::
   * completeSpaces()`'s matching change) — "THIS IS WHAT DECIDES A ROW'S
   * VISIBILITY CELL, AND COMPARING IDS DOES NOT". `ownBoard` keeps its name
   * (this shape's only reader, `MineListRow.tsx`'s cell switch, chooses the
   * lock-vs-users glyph off it) but its MEANING is now "this space is a
   * personal one", not "this space is the active workspace's own".
   *
   * ⚠️ `props.ts`'s OWN `MineSpaceRef` docblock IS NOW STALE, and this file
   * cannot fix it (`props.ts` is not this batch's to edit): it still claims
   * the id comparison IS `Space::isPersonal()`'s own answer, which is the
   * exact belief `MineSpaceListItem.personal`'s docblock, a few dozen lines
   * below it in the SAME file, was just written to correct. Reported, not
   * silently worked around.
   *
   * ⚠️ `js.visibility_only_me` ("Only me") — REVISED, this used to be
   * `js.personal_task` ("Personal task"). `MineWire::completeSpaces()`'s own
   * docblock names `personal_task`, but `list-row.blade.php:751-755` (the
   * partial this page's own read-only visibility cell actually is)
   * unconditionally draws a lock glyph plus `__('app.visibility_only_me')`
   * for the reader's own board — `visibility_only_me` was simply missing
   * from the `js` group before now, not deliberately left off in favour of a
   * different word. The parity rule this port follows is what Blade DRAWS on
   * screen, not what an adjacent docblock says it draws; where the two
   * disagree, the rendered partial wins. `visibility_only_me` is now in all
   * three locales.
   *
   * ⚠️ AND IT ASKS `visibilitySpaceId` WHEN PRESENT. A task can be homed on
   * the personal board and also listed on a shared one; asking `spaceId`
   * alone then draws "Only me" about work colleagues on that shared board
   * can already see — the same defect `Task::visibilitySpace()` fixes on
   * Blade. Absent `visibilitySpaceId` means the home board is the answer.
   */
  function resolveVisibility(row: MineTaskRow): MineVisibilityShape {
    const spaceId = row.visibilitySpaceId ?? row.spaceId;
    const space = spacesById.get(spaceId);
    const isPersonal = space?.personal === true;

    if (isPersonal) return { ownBoard: true, label: t('visibility_only_me') };

    return { ownBoard: false, label: space !== undefined ? space.name : '' };
  }

  function resolvePriority(priority: 'urgent' | 'high' | 'low' | undefined): MinePriorityShape | null {
    if (priority === undefined) return null;

    const label = priority === 'urgent' ? t('priority_urgent') : priority === 'high' ? t('priority_high') : t('priority_low');

    return { label, tone: priority };
  }

  /**
   * ⚠️ `title` IS THE RAW `Y-m-d`, NOT A `d/m/Y` REFORMAT — REVISED. This
   * used to run `row.dueDate` through a hand-written `toDMY()` helper.
   * `DateChip.tsx`'s own `d/m/Y` convention is real for every OTHER date chip
   * in the product (search, the board, Home, the drawer all build their
   * title from `$date->format('d/m/Y')` directly) — but `/mine`'s due cell is
   * not one of those; it is `date-field.blade.php`, whose read-only span is
   * `title="{{ $dateValue }}"` (`:87`) and `$dateValue` is
   * `$dateAt?->format('Y-m-d')` (`:41`) — the SAME raw string `dueDate`
   * already is. Reformatting it was inventing a tooltip Blade does not draw.
   */
  function resolveDue(row: MineTaskRow): DateChipShape | null {
    if (row.dueDate === undefined) return null;

    const said = dueWords !== undefined ? dueWords.label(row.dueDate, translateDue, today) : '';

    return {
      text: said !== '' ? said : row.dueDate,
      title: row.dueDate,
      tone: row.overdue === true ? 'overdue' : 'plain',
    };
  }

  /**
   * `window.TasksDateField.relabel()`'s own job, ported as a pure function —
   * `MineRowEditing.formatDue`'s own docblock. Handed to `MineListRow.tsx`
   * as an opaque closure over `dueWords`/`today`, exactly the way
   * `resolveDue()` above already reads them; called after a due-date save
   * settles so the row's own "said" caption keeps matching the rest of the
   * page without a fetch of its own.
   */
  function formatDue(value: string): string {
    if (value === '') return '';

    const said = dueWords !== undefined ? dueWords.label(value, translateDue, today) : '';

    return said !== '' ? said : value;
  }

  /**
   * `date-field.js:52-67`'s own `overdue(value, done, today)`, ported —
   * `MineRowEditing.isDueOverdue`.
   *
   * ⚠️ THE SAME `today` `resolveDue()` READS, which is `readerNow`'s own Y-m-D
   * rebuilt as a local Date (see that variable's own docblock on why the
   * reader's INSTANT is the wrong thing to compare against). No module means
   * no answer: `false`, exactly as vanilla answers when `TasksDueLabel` is
   * absent, rather than a colour guessed from a bare `new Date()`.
   */
  function isDueOverdue(value: string, done: boolean): boolean {
    if (done || dueWords === undefined) return false;

    const date = dueWords.parse(value);

    return date !== null && date.getTime() < today.getTime();
  }

  function blockedCountOf(id: number): number {
    return dictGet(page.blocked, id) ?? 0;
  }

  /**
   * `list-row.blade.php:423-429`'s static section-pick chip — the row's own
   * board section, resolved against `page.sectionNames` (`props.ts`'s own
   * `MineSectionNames`: "A SUPERSET OF `sections`, AND THE SINGLE SOURCE —
   * never read `sections` first and fall back to this"). TOP-LEVEL ROWS
   * ONLY — see `MineListRowTask.sectionName`'s own docblock on why a child
   * never gets one.
   */
  function resolveSectionName(sectionId: number | undefined): string | null {
    if (sectionId === undefined) return null;

    return dictGet(page.sectionNames, sectionId) ?? null;
  }

  /** Shared display matches TaskFieldService; colours remain keyed by the stored answer. */
  function resolveFields(taskId: number): MineFieldCellShape[] {
    const perTask = dictGet(page.fieldValues, taskId);
    const out: MineFieldCellShape[] = [];

    for (const column of page.columns) {
      if (!column.key.startsWith('field.')) continue;

      const fieldId = Number(column.key.slice('field.'.length));

      if (!Number.isFinite(fieldId)) continue;

      const raw = perTask !== undefined ? perTask[String(fieldId)] : undefined;
      const colours = dictGet(page.colourMap, fieldId);
      const field = fieldsById.get(fieldId);
      out.push({ key: column.key, ...displayField(field?.type, raw, colours?.colors) });
    }

    return out;
  }

  /**
   * A board's own fields, EDITABLE shape — `resolveFields()`'s raw twin,
   * `field-cell.blade.php`'s editable branch (`:57-81`). Unlike the display
   * shape, this carries the field's OWN type and — for a SELECT field — its
   * decoded choices, because a control needs to know how to DRAW itself, not
   * only what it currently says.
   */
  function resolveEditableFields(taskId: number): MineEditableField[] {
    const perTask = dictGet(page.fieldValues, taskId);
    const out: MineEditableField[] = [];

    for (const column of page.columns) {
      if (!column.key.startsWith('field.')) continue;

      const fieldId = Number(column.key.slice('field.'.length));

      if (!Number.isFinite(fieldId)) continue;

      const definition = fieldsById.get(fieldId);

      if (definition === undefined) continue;

      const raw = perTask !== undefined ? (perTask[String(fieldId)] ?? '') : '';
      const colours = dictGet(page.colourMap, fieldId);
      const choices: MineOption[] | undefined =
        definition.type === 'select'
          ? decodeChoices(definition.options).map((label) => ({
              value: label,
              label,
              color: colours?.colors[label] ?? null,
            }))
          : undefined;

      out.push({
        key: column.key,
        fieldId,
        type: definition.type,
        value: raw,
        label: definition.name,
        choices,
      });
    }

    return out;
  }

  /**
   * Everything `MineListRow.tsx` needs to draw and drive a row's own
   * controls — present only when `row.canEdit` is true, `MineRowEditing`'s
   * own docblock. `ownsPickers` is `$ownsPickers`
   * (`list-row.blade.php:71`): "unset means every row is that board's" —
   * `page.pickerSpaceId === null` reads the identical fallback PHP's
   * `!isset($pickerSpaceId)` does, since this page always sends the key
   * (never truly absent) and PHP's `isset()` is false on an explicit null
   * either way.
   *
   * ⚠️ IT NO LONGER GATES THE SECTION PICKER, WHICH IS THE CONTROL IT WAS
   * INVENTED FOR. A place is `mine_links` now — `(user_id, task_id)`, no
   * tenant — so a task on anybody's board can be filed into one of the
   * reader's sections, and the picker is drawn on every editable row
   * (dev-docs/2026-09-13-pijuapp-one-my-tasks.md §6.2; §12 of the document it
   * supersedes calls this an explicit acceptance criterion rather than a side
   * effect). What `ownsPickers` still answers is the two questions that ARE
   * about a board: which templated fields this row may write (a field id
   * belongs to one board) and where its assignee options come from.
   *
   * @param canRepeat `schedule-cell.js:329`'s own
   *        `!row.classList.contains('tasks-row--child')` — a sub-task never
   *        repeats, because `TaskService` refuses it. It is an ARGUMENT and
   *        not a fact of `row`, because this method cannot tell its two
   *        callers apart: `buildChild()` draws `list-subtree.blade.php`'s
   *        child rows and `buildRow()` the top-level ones, and a top-level row
   *        with an off-page parent (`promotedFrom`) is still a row that may
   *        repeat.
   */
  function resolveEditing(row: MineTaskRow, canRepeat: boolean): MineRowEditing | undefined {
    if (row.canEdit !== true) return undefined;

    const ownsPickers = page.pickerSpaceId === null || row.spaceId === page.pickerSpaceId;
    // ⚠️ SAME GATE AS THE DRAWER (`TaskSurface`'s `isOnlyInMyTasks`): only
    // personal boards among the listed memberships. `visibilitySpaceId`
    // names a shared board when the home is personal but the task is also
    // on one — asking `spaceId` + `boardCount` alone used to refuse the
    // collaborators control for that row (and `boardCount` was never loaded
    // on `/mine` anyway).
    const audienceId = row.visibilitySpaceId ?? row.spaceId;
    const isOnlyInMyTasks = spacesById.get(audienceId)?.personal === true;
    const canAddCollaborators = !isOnlyInMyTasks;
    const write = editFor(row.id);

    return {
      priorityValue: row.priority ?? 'medium',
      dueValue: row.dueDate ?? '',
      assignedTo: row.assignedTo ?? null,
      sectionId: row.sectionId ?? null,
      // ⚠️ THE UNION, BOARD IDS FIRST — `MineRowEditing.labelIds`. The two
      // vocabularies cannot collide (`labels` rows on different spaces), and
      // `useMineRowEdit`'s `onLabels` splits the set back apart by asking
      // which one each id came from.
      labelIds: [...(row.labelIds ?? []), ...(row.mineLabelIds ?? [])],
      // `list-row.blade.php:789`'s own gate: `'editable' => $canEdit &&
      // $ownsPickers` — a field id belongs to a SPECIFIC board, and a write
      // naming one from a board this row is not on is exactly the refusal
      // `TaskFieldService` makes (see this file's own `resolveFields()`
      // docblock). Read-only elsewhere, the same as assignee.
      fields: ownsPickers ? resolveEditableFields(row.id) : [],
      // ⚠️ NOT `ownsPickers ? sectionOptions : []` ANY MORE. These are the
      // READER'S sections — `page.sections`, the personal board's own — and
      // `/mine/items/{id}/place` files any task into one of them whatever
      // board it lives on. See this method's own docblock.
      sectionOptions,
      // ⚠️ NOT `[]` OFF THIS BOARD — see `MineRowEditing.assigneeOptions`.
      // Blade draws the picker for any editable row and fetches that row's
      // own board's people the first time its menu opens.
      assigneeOptions: assigneeOptionsFor(row, ownsPickers),
      canAddCollaborators,
      collaboratorOptions: canAddCollaborators ? collaboratorOptionsFor(row, ownsPickers) : [],
      onCollaboratorMenu: () => {
        if (!ownsPickers || (row.boardCount ?? 1) > 1) {
          loadAssignable(row.spaceId);
        }
      },
      onAssigneeMenu: () => {
        if (!ownsPickers) loadAssignable(row.spaceId);
      },
      // `label-cell.blade.php:14-17`'s own rule — a row's menu is scoped to
      // ITS OWN board, not the page's filter-panel vocabulary. See
      // `MineLabelMenu.tsx`'s own docblock on why this is filtered from the
      // wire rather than fetched.
      labelOptions: page.labels
        .filter((label) => label.space_id === null || label.space_id === row.spaceId)
        .map((label) => ({ id: label.id, name: label.name, color: label.color })),
      // ⚠️ UNFILTERED, UNLIKE THE BOARD SET ABOVE. A personal label is not
      // scoped to the row's board — it is the reader's own, and applying one
      // to a task on somebody else's board is the whole point of
      // `mine_label_task`. Same set on every row for that reason.
      mineLabelOptions: (page.mineLabels ?? []).map((label) => ({ id: label.id, name: label.name, color: label.color })),
      formatDue,
      isDueOverdue,
      write,
      onQueued: () => markRowPending(row.id),
      onRefused: sayRefusal,
      onSaved: afterSave,
      onTitlePaste: titlePasteFor(write),
      renderDateInput: (options) => <MineDateBox {...options} />,
      // ⚠️ THE PANEL, NOT THE BROWSER'S PICKER — see `Mine.tsx`'s own comment
      // over `SchedulePickerHost` for the evidence that this is what the Blade
      // page does. `renderDateInput` above stays: it is the PORTABLE path a
      // native host would take, and `MineDueCell` falls back to it whenever
      // this member is absent.
      renderDatePanelCell: (options) => (
        <MineDateCell
          {...options}
          taskId={row.id}
          canRepeat={canRepeat}
          emptyGlyph={DATE_EMPTY}
          plusGlyph={DATE_PLUS}
          clearGlyph={DATE_CLEAR}
        />
      ),
    };
  }

  function subCountOf(childIds: number[] | undefined): { done: number; total: number } | null {
    if (childIds === undefined || childIds.length === 0) return null;

    let done = 0;

    for (const id of childIds) {
      const child = dictGet(page.subtasks, id);

      if (completionOverrides.get(id) ?? (child?.done === true)) done += 1;
    }

    return { done, total: childIds.length };
  }

  /** A direct sub-task — `list-subtree.blade.php`'s own row. See `MineListChildTask`'s own docblock for the three facts it never carries. */
  function buildChild(row: MineTaskRow, parentId: number): MineListChildTask {
    const blocked = blockedCountOf(row.id);
    const grandchildIds = dictGet(page.subtasksByParent, row.id);

    return {
      id: row.id,
      title: row.title,
      done: completionOverrides.get(row.id) ?? (row.done === true),
      onToggleDone,
      // `list-subtree.blade.php`'s own `$mayEditRow($task)` per child row —
      // see `MineListRow.tsx`'s own `canEdit` docblock.
      canEdit: row.canEdit === true,
      kind: (row.kind ?? 'task') as TaskKind,
      labels: resolveLabels(row.labelIds),
      mineLabels: resolveMineLabels(row.mineLabelIds),
      assignee: resolveAssignee(row.assignedTo),
      collaborators: resolveCollaborators(row.collaboratorIds),
      due: resolveDue(row),
      priority: resolvePriority(row.priority),
      visibility: resolveVisibility(row),
      workspaceName: row.workspaceName ?? null,
      // ⚠️ THE WIRE CALLS IT `sourceLink`, THE ROW CALLS IT `sourceUrl`, and
      // nothing translated between them until 2026-09-10 — so a task that
      // ALREADY carried a pasted link drew no glyph, while one pasted in this
      // session drew one at once. It was reported as "not on the wire"; it is
      // on the wire and has been since stage 0b — `TaskWireRow::toArray()`
      // emits it, omitted only when null. Blade draws the same glyph from the
      // same value at `list-row.blade.php:300`. Both the parent row and the
      // child row map it: a sub-task can carry a link too.
      sourceUrl: row.sourceLink ?? null,
      fields: resolveFields(row.id),
      blockedCount: blocked,
      blockedTooltip: tChoice('blocked_flag', blocked),
      nestedCount: page.nestedSubtaskCounts?.[String(row.id)] ?? subCountOf(grandchildIds),
      // `page.openSubtaskCounts` — this child's own UNFILTERED open-child
      // count, built server-side (`MineWire::openSubtaskCountsFor()`) over
      // the unfiltered tree, since `allSubtasksByParent` never ships a
      // child's own children (`subtaskStructures()` keeps only kept
      // TOP-LEVEL parents). Zero when absent, same as `nestedCount` above.
      openSubtasks: page.openSubtaskCounts?.[String(row.id)] ?? 0,
      // ⚠️ `false` — a sub-task never repeats. See `resolveEditing()`.
      editing: resolveEditing(row, false),
      pending: pendingIds.has(row.id),
      // ⚠️ A SUB-TASK IS A MENU TARGET TOO, and it was not one until
      // 2026-09-10: `MineListChildRow` wrote no `dataSet` at all, so
      // `web/menu/row.ts` matched nothing on it and a sub-task had no menu by
      // any route — not the ⋯, not right-click, not long-press. Blade's child
      // wears `data-task-id` and `class="tasks-row"` (`list-subtree.blade
      // .php:104-111`), which `OPENERS` matches. Found by review.
      onOpenTask: rowMenu.onOpenTask,
      onRowMenu: rowMenu.onRowMenu,
      taskType: (row.kind ?? 'task') as TaskKind,
      canArrange: page.pickerSpaceId === null || row.spaceId === page.pickerSpaceId,
      spaceId: row.spaceId,
      sectionId: page.grouping.key === 'section' ? (row.sectionId ?? null) : undefined,
      priorityValue: row.priority ?? '',
      rank: row.rank,
      depth: 1,
      sortable: manualOrder && !selection.selecting,
      // `data-child-of` — `list-subtree.blade.php:109`'s own, and what
      // `mayNestOnRow()` reads to refuse a drop onto a row's own parent.
      parentId,
      subtreeHeight: dictGet(page.subtreeHeights, row.id) ?? 0,
    };
  }

  /**
   * A top-level row — `list-row.blade.php`'s own, with its direct children
   * folded under it (`subtasksByParent`, eager on the wire — see
   * `MineListRow.tsx`'s own docblock on why the twisty gets real state).
   */
  function buildRow(row: MineTaskRow): MineListRowTask {
    const blocked = blockedCountOf(row.id);
    const boardCount = row.boardCount ?? 1;
    const childIds = dictGet(page.subtasksByParent, row.id);
    const children = (childIds ?? [])
      .map((id) => dictGet(page.subtasks, id))
      .filter((child): child is MineTaskRow => child !== undefined)
      .map((child) => buildChild(child, row.id));

    const isPromoted = dictGet(page.promotedIds, row.id) === true;
    const promotedParent = isPromoted ? dictGet(page.promotedParents, row.id) : undefined;

    return {
      id: row.id,
      title: row.title,
      done: completionOverrides.get(row.id) ?? (row.done === true),
      onToggleDone,
      // `list-row.blade.php:48`'s `$hasCheck` half — see `MineListRow.tsx`'s
      // own `canEdit` docblock for the control it decides between.
      canEdit: row.canEdit === true,
      kind: (row.kind ?? 'task') as TaskKind,
      labels: resolveLabels(row.labelIds),
      mineLabels: resolveMineLabels(row.mineLabelIds),
      assignee: resolveAssignee(row.assignedTo),
      collaborators: resolveCollaborators(row.collaboratorIds),
      due: resolveDue(row),
      priority: resolvePriority(row.priority),
      visibility: resolveVisibility(row),
      workspaceName: row.workspaceName ?? null,
      // ⚠️ THE WIRE CALLS IT `sourceLink`, THE ROW CALLS IT `sourceUrl`, and
      // nothing translated between them until 2026-09-10 — so a task that
      // ALREADY carried a pasted link drew no glyph, while one pasted in this
      // session drew one at once. It was reported as "not on the wire"; it is
      // on the wire and has been since stage 0b — `TaskWireRow::toArray()`
      // emits it, omitted only when null. Blade draws the same glyph from the
      // same value at `list-row.blade.php:300`. Both the parent row and the
      // child row map it: a sub-task can carry a link too.
      sourceUrl: row.sourceLink ?? null,
      fields: resolveFields(row.id),
      blockedCount: blocked,
      blockedTooltip: tChoice('blocked_flag', blocked),
      boardCount,
      sharedTooltip: boardCount > 1 ? tChoice('on_boards', boardCount) : null,
      repeats: page.repeats.includes(row.id),
      promotedFrom: promotedParent !== undefined ? { id: promotedParent.id, title: promotedParent.title, tooltip: t('subtask_of', { name: promotedParent.title }) } : null,
      held: heldOf(row, readerDay, redraw),
      sectionName: resolveSectionName(row.sectionId),
      subCount: subCountOf(childIds),
      // `subtasksCount`/`completedSubtasksCount` are the row's own raw,
      // UNFILTERED counts (`TaskWireRow::fromTask()`'s `withCount('subtasks')`)
      // — deliberately never `subCount` above, which is the FILTERED `2/5`
      // sign. dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md's
      // own table for `MineListRow` parent (`:2018`).
      openSubtasks: (row.subtasksCount ?? 0) - (row.completedSubtasksCount ?? 0),
      children: rowMove.orderRows([{ key: `children:${row.id}`, rows: children }])[0].rows,
      // ⚠️ ON THE ROW, NOT ON `editing`, AND THAT IS WHERE BLADE PUTS THEM.
      // `list-row.blade.php:451`'s tool span is ungated: only the section
      // picker inside it asks `$canEdit && $ownsPickers`. Hung off `editing`
      // — which `resolveEditing()` answers `undefined` for on every row this
      // reader may not edit — a colleague's row drew neither the open button
      // nor the ⋯, and on a touch device that left the task unreachable
      // ("⚠️ THE ONLY WAY INTO THE DRAWER ON A PHONE", `:495-511`). Found by
      // review, 2026-09-10.
      //
      // ⚠️ THE ROW HANDS UP AN ID AND TIER B MEASURES — `Home.tsx:625-640`'s
      // own split, and `TaskRow.tsx:174-192` states the rule: a Tier A
      // component has no portable way to measure itself in VIEWPORT
      // coordinates, and `web/menu/row.ts` opens at the ⋯'s own
      // `getBoundingClientRect()`. Those numbers are the module's.
      onOpenTask: rowMenu.onOpenTask,
      onRowMenu: rowMenu.onRowMenu,
      // ⚠️ THE FACTS THE ROW WEARS AS `data-*`, AND THEY ARE THE VANILLA'S
      // OWN NAMES. `web/menu/row.ts`'s `stateOf()` (`:1904-2007`) and
      // `rowDrag.ts`'s `factsOf()` both read the row off the document rather
      // than through a prop, because the modules that answer a right-click and
      // drive a drag are shared with five Blade pages and cannot be handed a
      // React object. `MineListRow` emits them; this is where they come from.
      // `list-row.blade.php:110-181` is the list, attribute for attribute.
      taskType: (row.kind ?? 'task') as TaskKind,
      // ⚠️ NOT THE SAME QUESTION AS `canEdit`, which is why Blade writes both
      // (`:118` and `:134`). A row from a board this page does not arrange is
      // editable and un-draggable: its rank belongs to a list nobody here is
      // looking at.
      canArrange: page.pickerSpaceId === null || row.spaceId === page.pickerSpaceId,
      spaceId: row.spaceId,
      // ⚠️ `undefined` AND `null` ARE DIFFERENT ANSWERS HERE — see
      // `MineListRowTask.sectionId`. A row under a derived bucket (grouped by
      // deadline, by assignee) is in no section at all and must carry no
      // attribute; a row genuinely in the unsectioned bucket carries an empty
      // one. Under section grouping the wire's own `sectionId` is the answer
      // and `undefined` means unsectioned, so it becomes `null`.
      sectionId: page.grouping.key === 'section' ? (row.sectionId ?? null) : undefined,
      priorityValue: row.priority ?? '',
      rank: row.rank,
      depth: 0,
      // ⚠️ `null` ON A PROMOTED ROW, NOT ITS PARENT'S ID — Blade writes
      // `data-child-of` on a CHILD row (`list-subtree.blade.php:109`) and on
      // nothing else, promoted rows included. `mineRowOrder.ts`'s
      // `mayNestOnRow()` reads it to refuse a drop onto the row's own parent,
      // so stating it here made React refuse a nest Blade allows. Found by
      // review, 2026-09-10.
      parentId: null,
      // See `MineListRowTask.sortable`: manual order, in a section grouping,
      // and never a promoted row.
      sortable: manualOrder && !isPromoted,
      // `list-row.blade.php:175-180`'s own `data-subtree-height`, stated by the
      // server rather than counted off the screen: "a sub-task's own sub-tasks
      // are not in the document now, so the walk would report 0 for a branch
      // four deep and leave the indent button live on a move the server
      // refuses."
      subtreeHeight: dictGet(page.subtreeHeights, row.id) ?? 0,
      // ⚠️ `true` — a top-level row may repeat, even one promoted from an
      // off-page parent. See `resolveEditing()`.
      editing: resolveEditing(row, true),
      pending: pendingIds.has(row.id),
      selecting: selection.selecting,
      picked: selection.picked.has(row.id),
      onPick: selection.pick,
      // The fold is this container's, kept under Blade's own storage key —
      // see `openBranchKey()` and `MineListRowTask.expanded`.
      expanded: openBranchIds.has(String(row.id)),
      onToggleExpanded: () => toggleBranch(row.id),
    };
  }

  /** A `listGroups` entry's own `ids`, resolved against `rowsById` and built — never re-sorted, re-filtered or re-bucketed here: the wire's own order is the reading order. An id this response does not carry a row for (should not happen — see `MineListGroup`'s own docblock) is silently skipped rather than crashing the list over one bad entry. */
  function resolveGroupRows(ids: number[]): MineListRowTask[] {
    const out: MineListRowTask[] = [];

    for (const id of ids) {
      const row = rowsById.get(id);

      // ⚠️ A PINNED TASK IS DRAWN IN THE BAND ONLY: two rows would share one `data-task-id`.
      if (row !== undefined && !pinnedIds.has(id)) out.push(buildRow(row));
    }

    return out;
  }

  /**
   * `page.listGroups`, ported to `MineListView`'s own shape — REVISED. This
   * used to bucket `page.tasks` by `sectionId` in the browser (section
   * grouping) or fall back to one flat, visibly-broken group under any other
   * grouping; both are gone; neither was ever correct. `MineWire::listGroups()`
   * (app/Services/MineWire.php:1726) states the buckets outright, in reading
   * order, for two reasons a browser cannot make up for on its own:
   *
   *   - `TaskGrouping::group()` (app/Services/TaskGrouping.php:505-527) is
   *     nine bucketing strategies — `DueBucket`'s own reading order,
   *     unanswered buckets carrying a translation key rather than a name,
   *     field answers compared by their own type. All PHP, all unit-tested
   *     there; none of it belongs ported blind into TypeScript.
   *   - THE CROSS-ARM ORDER CANNOT BE RECONSTRUCTED HERE.
   *     `MyTasksController` sorts the merged `own`+`assigned` set and only
   *     THEN splits it into `tasks`/`assignedGroup.tasks` by membership, so
   *     each arm on the wire is a SUBSEQUENCE of one order with the
   *     interleaving already lost — concatenating them back would put every
   *     row of the reader's own board above every row of everybody else's
   *     inside every bucket, which is precisely the ordering
   *     `list.blade.php:186-206` re-merges and re-sorts in PHP to avoid.
   *
   * Each entry's `ids` is resolved against `rowsById` above: `tasks` alone
   * under section grouping (`listGroupsBySection()`,
   * app/Services/MineWire.php:1747-1821), `tasks` AND `assignedGroup.tasks`
   * merged under any other (`listGroupsDerived()`, :1822-1904, which sorts
   * the merged set with this response's own `TaskSort` before bucketing it —
   * the same merge-then-sort `list.blade.php`'s own comment names). `total`
   * rides through unchanged: `null` on a paged response draws no count badge
   * at all (`MineSectionHead`'s own rule) rather than `ids.length` standing
   * in for a number the response does not know.
   *
   * ⚠️ "ASSIGNED TO ME" IS NOT IN `listGroups`, EVER — `MineWire::listGroups()`
   * never reads `assignedGroup` at all. Under section grouping it is a group
   * of its own, appended here, gated exactly as `list.blade.php:1086` gates
   * it: `grouping.isSection() && count($assignedGroup['tasks']) > 0`, with
   * `total` taken from `assignedSummary` (the same `wholeSetInHand()` rule
   * every other total on this wire follows). Under any OTHER grouping those
   * same rows are already inside the buckets above — `listGroupsDerived()`
   * merges both arms before bucketing, so appending a second "Assigned to
   * me" heading here would draw every one of those rows twice, with the same
   * id, which is exactly what `list.blade.php:1093-1095`'s own comment says
   * a non-section grouping must never do.
   */
  function buildGroups(): MineListGroupShape[] {
    const groups: MineListGroupShape[] = page.listGroups.map((group: MineListGroup): MineListGroupShape => ({
      key: group.id === '' ? 'unsectioned' : group.isReal ? `section-${group.id}` : group.id,
      section: {
        name: group.name,
        color: group.color ?? null,
        isDone: group.isDone,
        wipLimit: liveWipLimit(group.id, group.wipLimit ?? null),
        description: group.description ?? null,
        foldable: true,
        // ⚠️ WITHOUT THIS THE HEADING CANNOT TELL A SECTION FROM A BUCKET, and
        // the whole tools cluster — rename, ⋯, the `+` — stays hidden even on
        // a board that has sections. `list.blade.php` makes the identical test
        // with `$group['isReal']`: "No section" and the derived deadline and
        // priority buckets are groupings, not things a reader can rename,
        // limit or delete.
        isReal: group.isReal,
      },
      rows: resolveGroupRows(group.ids),
      total: group.total,
    }));

    if (page.grouping.key === 'section' && page.assignedGroup.tasks.length > 0) {
      groups.push({
        key: 'assigned',
        section: { name: page.assignedSummary.label, foldable: false },
        rows: page.assignedGroup.tasks.filter((row) => !pinnedIds.has(row.id)).map(buildRow),
        // ⚠️ THE SAME TELL AS `Mine.tsx`'s COUNT CHIP — G4's other half.
        // `MineWire::commonProps()` sets `assignedSummary.total` to
        // `$whole ? count($assignedAll) : null`, and `wholeSetInHand()` reads
        // the INCOMING cursor, so every page after the first answers `null`
        // — the LAST one included. `MineSectionHead` draws no count badge at
        // all against a null, so a reader who pressed "Load more" until the
        // server said `hasMore: false` lost this heading's number entirely,
        // over an arm that is by then complete.
        //
        // `hasMore: false` is the server stating no further row exists in
        // EITHER arm — `pagedOwnAssigned()` pages the two together — so the
        // assigned rows folded into `page` are that arm, whole, and their
        // count is the number the badge wanted. The display cap
        // (`hasMore: true`, no cursor) keeps the honest `null`: rows exist
        // there that this page will never hold.
        total: page.assignedSummary.total ?? (page.hasMore ? null : page.assignedGroup.tasks.length),
      });
    }

    // ⚠️ FOLD AND HIDE-EMPTY ARE APPLIED HERE, NOT IN THE VIEW, and that is
    // what keeps the window honest. `MineListWindow.ts` flattens
    // `1 + group.rows.length` items per group; a heading that hid its rows
    // further down would leave the offsets counting rows nobody drew. Emptying
    // `rows` says the same thing to the reader AND to the arithmetic.
    // ⚠️ THE ASSIGNED ARM IS NEVER FOLDED — `list.blade.php:1088-1090` draws it
    // with no toggle at all, and `MineSectionHead` takes `foldable: false` for
    // exactly that.
    // ⚠️ AND `hasAdd` IS DECIDED IN THE SAME PLACE AND FOR THE SAME REASON.
    // `MineListWindow.ts` flattens `1 + rows.length + (hasAdd ? 1 : 0)`; a
    // view that drew the add row on a different rule from the one the
    // flattening used would leave every offset below it one out. A FOLDED
    // section draws none — Blade hides the whole `.tasks-section-body`, the
    // add row inside it, when a heading is collapsed — so this is computed
    // after the fold above, not before.
    const shaped = groups.map((group) => {
      const collapsed = group.key !== 'assigned' && sections.isCollapsed(group.key);

      return { ...group, rows: collapsed ? [] : group.rows, hasAdd: !collapsed && addable(group.key) };
    });

    if (!sections.hideEmpty) return shaped;

    // "Hide empty sections" hides the ones that ARE empty, never one a fold
    // just emptied — `list-sections.js` toggles one class over the whole list
    // and the CSS reads `.is-empty`, which a collapsed section does not gain.
    return shaped.filter((group, index) => groups[index].rows.length > 0);
  }

  // ⚠️ NO `canArrange` GATE ON COLUMNS, AND THAT IS RIGHT RATHER THAN MISSING.
  // `window.TASKS_CAN_ARRANGE` gates `list-sections.js`, not `list-columns.js`
  // — a column arrangement is this reader's own preference, kept per user in
  // `column_preferences` and mirrored to their cross-board default, so there
  // is nobody to ask. Blade offers these menus on every list for that reason.
  const { columns, moveStates, onMove, onHide, onShow } = useMineColumns(page.columns, page.pickerSpaceId);

  // The "text size" appearance setting's root ratio — Tier A has no DOM to
  // read it itself (`useRootTextScale`'s own docblock, `agendaCalc.ts`'s
  // `textScale` precedent). `MineListView`'s column headings and cells are
  // sized by `flexGrow` ratios of a fixed-width table; at a bigger root size
  // the words need more room than their fixed share gives them (PRIORITY,
  // TASK VISIBILITY truncating at "larger") — `textScale` widens the table
  // to match, in the same proportion the text itself grew.
  const textScale = useRootTextScale();

  // `mineColumnWeight()`'s own `scale` argument for the draft/composer
  // row's placeholder cells — NOT `textScale` itself, see
  // `mineColumnGrowthFactor()`'s docblock. Computed from the same visible
  // columns `MineListView` sizes a real row's cells against, so the draft
  // row's placeholders land at the SAME width a real row's cells do.
  const columnScale = mineColumnGrowthFactor(
    columns.filter((column) => column.key !== 'title' && !column.hidden).map((column) => column.key),
    textScale
  );

  // ⚠️ `canArrange` IS ALWAYS TRUE HERE, and `my-tasks.blade.php:566` sets it
  // that way for a stated reason: this is the reader's OWN personal board, and
  // "work from OTHER boards is kept out structurally rather than by this flag"
  // — the assigned arm is excluded from the drag selectors instead. So there
  // is nothing to read off a global; the answer is a constant on this page.
  const sections = useMineSections({
    spaceId: page.pickerSpaceId ?? 0,
    onNeedsRedraw: () => redraw(),
  });

  /**
   * The one composer on this list — `task-create.js`'s `openListComposer()`.
   *
   * ⚠️ A CREATE REDRAWS RATHER THAN INSERTING A ROW BY HAND. The server
   * decides where a new task sorts, which section count it moves, and what a
   * row actually carries (its labels, its visibility, its workspace); a row
   * assembled here from a title and an id would be a second, thinner reading
   * of `TaskWireRow` that drifts the first time that class changes. This is
   * the same answer the round settled on for every other write on this page.
   */
  const create = useMineTaskCreate({
    spaceId: page.pickerSpaceId ?? 0,
    sectionIdOf: (groupKey) => sectionIdOf(groupKey),
    onCreated: () => redraw(),
  });

  /**
   * A row moved — dragged, or stepped with `Alt`+an arrow, or reparented from
   * the ⋯ menu's Indent/Outdent. `rowDrag.ts` reports the gesture; this owns
   * the optimistic order and the two writes.
   */
  const rowMove = useMineRowMove({
    spaceId: page.pickerSpaceId,
    // See `ListHostProps.surface`: the page's own answer, passed through rather
    // than re-derived. `spaceId` above finally reaches a TOP-LEVEL placement
    // when this says `'board'` — `minePlaceWrite()` sends the two together.
    surface,
    onNeedsRedraw: () => redraw(),
    onRefused: sayRefusal,
  });

  /**
   * The row's ⋯ and its open button — `web/menu/row.ts`'s own panel, reached
   * through `web/seams.ts`. Nothing of the menu itself is ported: the module
   * rides in the layout's bundle on every document in the product and already
   * carries an opt-in for a Tier A row (`web/menu/row.ts:524-534`'s
   * `[data-task-row][data-task-id]`), which `MineListRow` now wears.
   *
   * ⚠️ AND THE `onActed` IS A REDRAW, WHICH IS THE HALF THE MODULE CANNOT DO
   * FOR ITSELF. `thenReload()` (`:3313-3452`) asks `TasksViewRefresh.refresh()`
   * after every Duplicate, Follow-up, Convert and Complete; on a page with none
   * of that file's four roots it used to fall all the way through to
   * `window.location.reload()`. `view-refresh.js` now takes an adopted re-ask
   * instead — `useMineLive` below is what registers it — so this is belt to
   * that brace rather than a second reload.
   */
  const rowMenu = useMineRowMenu(() => redraw());

  /**
   * A colleague's change, and the reader's own writes from surfaces this page
   * does not own — `my-tasks.blade.php:651`'s `@include('app.partials.live')`,
   * which is what the Blade list has and what a flip to React would otherwise
   * take away.
   *
   * ⚠️ THE HOOK IS ALSO WHAT MAKES THE SOCKET CONNECT AT ALL. `live.js` waits
   * before joining any channel on a page with none of its four roots
   * (`:885-900`), and until 2026-09-10 the only thing that ever released that
   * wait was the VANILLA drawer — which no Inertia document loads. So Home's
   * own `useLive` had been listening for an event that never fired. Adopting a
   * re-ask is now the second release, and `useMineLive` adopts on mount.
   *
   * ⚠️ `paused` IS LEFT AT ITS DEFAULT, which is `mineListIsBusy()` —
   * `live.js`'s own `busy()` rule (`:309-347`). Every row on this list edits in
   * place and every section renames in place, so a re-ask landing mid-keystroke
   * would throw away what the reader was typing. The window re-arms rather than
   * dropping the ask.
   */
  useMineLive({ reask: () => redraw() });

  /**
   * Whether this reader is pointing with a finger — `list-sections.js`'s own
   * reason for a second, permanent grip.
   *
   * ⚠️ ASKED ONCE, NOT PER RENDER. `matchMedia` is a layout question and this
   * container re-renders on every keystroke in every inline field;
   * `SchedulePickerHost`'s own `focusTyped` carries the same note. A mouse
   * plugged into a tablet changes the answer between one press and the next
   * and nobody's grip needs to move mid-gesture, so this is read on mount.
   */
  const [coarsePointer] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  );

  // Blade's own words for each row — `list-sections.js`'s `t()` calls, key for
  // key, rather than a second vocabulary invented beside them.
  const sectionMenuLabels = {
    menu: t('section_actions'),
    rename: t('rename_section'),
    addSection: t('add_section'),
    addBefore: t('add_section_before'),
    addAfter: t('add_section_after'),
    // ⚠️ THE ROW IS WIRED NOW, AND IT IS STILL NOT DRAWN ON `/mine` — see
    // `duplicateSpaces` below. `MineSectionMenu` draws "Duplicate section"
    // only under its own `canDuplicate`, which this container sets from
    // `page.duplicateSpaces !== null`: `/mine` answers `null` (its controller
    // never computes the list), which is Blade's own `isset($duplicateSpaces)`
    // coming back false and `list-sections.js`'s own `if (duplicateModal)`
    // finding nothing.
    duplicateSection: t('duplicate_section'),
    duplicateHere: t('duplicate_here'),
    duplicateToSpace: t('duplicate_to_space'),
    duplicateToNew: t('duplicate_to_new'),
    wip: t('section_wip'),
    subtasks: t('section_subtasks'),
    sections: t('section_sections'),
    expandAll: t('expand_all'),
    collapseAll: t('collapse_all'),
    hideEmptySections: t('hide_empty_sections'),
    showEmptySections: t('show_empty_sections'),
    deleteSection: t('delete_section'),
    back: t('menu_back'),
  };

  /**
   * Where a copy may go — and, before that, whether this page has a duplicate
   * dialog at all.
   *
   * ⚠️ `?? null`, AND THEN `!== null` — NEVER `.length`. The two answers are
   * different facts and `list.blade.php:1186-1202` is the shipped defect that
   * proves it: an `!isEmpty()` guard took the dialog away from the reader
   * whose only OTHER board was archived, and with it "New space…", the one
   * destination that would have worked for them. An empty array still draws
   * the dialog; only `null` withholds it.
   */
  const duplicateSpaces: MineDuplicateSpace[] | null = page.duplicateSpaces ?? null;
  const canDuplicate = duplicateSpaces !== null;

  /**
   * The board being READ — the same `page.pickerSpaceId ?? 0` every other
   * writer on this list already resolves (`useMineSections`, `useMineTaskCreate`).
   *
   * It decides three things and must be the one value behind all three: which
   * picker entry is "here", whether "In another space…" is offered at all, and
   * — through `duplicateSection()` — whether the copy that came back landed on
   * THIS page.
   */
  const boardBeingRead = page.pickerSpaceId ?? 0;

  /**
   * ⚠️ A MENU ROW IS DECIDED BY THIS, not only a default —
   * `MineSectionMenu.tsx`'s own note: "In another space…" is drawn only when
   * there IS another board, because a row opening a dialog that cannot do
   * what the row says is worse than no row. `mineOtherDuplicateSpace()` is
   * the one spelling of that question, shared with the dialog's own
   * `openingTarget()`.
   */
  const hasOtherDuplicateSpace =
    duplicateSpaces !== null && mineOtherDuplicateSpace(duplicateSpaces, boardBeingRead) !== null;

  /**
   * Which section the dialog is open for, and which destination row opened it
   * — `null` is closed.
   *
   * ⚠️ MOUNTED FOR ONE PRESS, WHICH IS THE RESET. `list-sections.js:1752-1843`
   * re-seeds a single page-wide modal on every open (the copy's name, the
   * picker, the new board's name, the date); `MineSectionDuplicate` seeds all
   * four from its props AT MOUNT, so mounting it on the press and unmounting
   * it on close gets that reset by construction rather than by a `refresh()`
   * somebody may forget to call. Its own docblock says so.
   *
   * ⚠️ AND `where` IS CARRIED, NOT DEFAULTED. The menu names three
   * destinations and `list-sections.js:1744-1751` refuses to let the dialog
   * open on a different one: "opening on 'this space' after a press of 'In
   * another space…' would make the row a lie".
   */
  const [duplicating, setDuplicating] = useState<
    { sectionId: string; sectionName: string; where: MineSectionDuplicateWhere } | null
  >(null);

  /** The copy is in flight — `go.disabled = true`, and restored on every path. */
  const [duplicateBusy, setDuplicateBusy] = useState(false);

  /**
   * The dialog's own sentences — `section-duplicate.blade.php`'s keys, key for
   * key.
   *
   * ⚠️ EVERY ONE OF THESE IS A REAL `js`-GROUP WORD IN ALL THREE LOCALES,
   * CHECKED RATHER THAN ASSUMED (`lang/{locale}/app.php`, inside the `js`
   * block) — the trap `handbook/frontend/react.md` records is a key absent
   * from all three, which `TranslationsAgreeTest` passes and `t()` then
   * renders as its own name. The two Blade draws with bare `__()` rather than
   * from the `js` group are `Close` and `Cancel`; their `js` twins are
   * `close` and `confirm_cancel`, whose Spanish and Italian values are
   * byte-identical to `lang/es.json`/`lang/it.json`'s own "Close"/"Cancel"
   * entries. No key is added by this batch.
   */
  const duplicateLabels: MineSectionDuplicateLabels = {
    title: t('duplicate_section'),
    close: t('close'),
    to: t('duplicate_to'),
    newSpace: t('duplicate_new_space'),
    newSpaceName: t('duplicate_new_space_name'),
    newSpaceHint: t('duplicate_new_space_hint'),
    name: t('duplicate_name'),
    of: t('duplicate_of'),
    details: t('duplicate_details'),
    tasks: t('duplicate_tasks'),
    detail: {
      description: t('duplicate_description'),
      subtasks: t('duplicate_subtasks'),
      labels: t('duplicate_labels'),
      fields: t('duplicate_fields'),
      assignee: t('duplicate_assignee'),
      followers: t('duplicate_followers'),
      attachments: t('duplicate_attachments'),
      dependencies: t('duplicate_dependencies'),
    },
    dates: t('duplicate_dates'),
    shiftTo: t('duplicate_shift_to'),
    shiftHint: t('duplicate_shift_hint'),
    acrossBoards: t('duplicate_across_boards'),
    intoNewSpace: t('duplicate_into_new_space'),
    never: t('duplicate_never'),
    cancel: t('confirm_cancel'),
    go: t('duplicate_go'),
  };

  /**
   * Post one copy, and then do what the answer says — the three branches
   * `list-sections.js:1930-1975` chooses between, decided HERE and named in
   * code rather than inferred at a call site.
   *
   * `duplicateSection()` reports exactly three facts and each one owns a
   * branch:
   *
   *   1. **`landedHere`** → `redraw()`. The copy is on the page the reader is
   *      looking at, so the list must be asked for again — vanilla's own
   *      `redrawList()`. It is `redraw()` and not a hand-built row because the
   *      server decides where a new section sorts and what it holds.
   *   2. **`madeNewSpace`** → LEAVE for the board that did not exist a moment
   *      ago. "Saved" is the right answer about a board the reader can already
   *      find in the rail; about one this press invented it leaves them
   *      holding a name and no way to it. ⚠️ AND ONLY WITH AN ID TO FOLLOW —
   *      `duplicateSection()` already folds that into the flag (`landedOn > 0`).
   *   3. **neither** → say "Saved" and change nothing. A section written to
   *      ANOTHER existing board changes nothing on THIS page, and reloading to
   *      show that nothing changed would throw away the reader's scroll and
   *      every branch they had open.
   *
   * ⚠️ THE ORDER IS VANILLA'S AND IT IS NOT ARBITRARY: `landedHere` is asked
   * FIRST. A reader can ask for a new board from a picker whose "here" entry
   * is missing (an archived board — see `openingTarget()`), and the copy that
   * comes back could in principle name this very page; redrawing is then the
   * honest act and navigating away from a page that just changed is not.
   *
   * ⚠️ `window.location.assign('/' + id)`, NEVER `router.visit()` — the house
   * rule `SpaceCreateHost.tsx:57-67` paid for in a browser. `/{id}` is
   * `app.show.legacy`, a plain 301 to `SpacePath::for()`, and
   * `@inertiajs/core@3.7.0` does NOT fall back to a full location visit on a
   * response without the `X-Inertia` header — that fallback needs 409 +
   * `X-Inertia-Location`. It is also byte-for-byte the target
   * `list-sections.js:1957` already navigates to, so nothing about which
   * address a new board answers at is being re-decided here.
   *
   * ⚠️ AND THE DIALOG CLOSES ONLY ON SUCCESS. Vanilla hides the modal inside
   * its `.then()` and leaves it standing on the `.catch()`, with the button
   * re-enabled: a refusal the reader can act on is a refusal they can still
   * see the answers behind.
   */
  async function submitDuplicate(answers: MineSectionDuplicateAnswers): Promise<void> {
    if (duplicating === null || duplicateBusy) return;

    const sectionId = duplicating.sectionId;

    setDuplicateBusy(true);

    try {
      const outcome = await duplicateSection(sectionId, boardBeingRead, answers);

      if (!outcome.ok) {
        // `list-sections.js:1971`'s own `warn()` — a `danger` flash carrying
        // the endpoint's sentence where it gave one. The dialog stays open.
        flash(outcome.error, 'danger');

        return;
      }

      setDuplicating(null);

      if (outcome.landedHere) {
        redraw();

        return;
      }

      if (outcome.madeNewSpace) {
        window.location.assign('/' + String(outcome.spaceId));

        return;
      }

      flash(t('saved'), 'success');
    } finally {
      setDuplicateBusy(false);
    }
  }

  const orderedSectionIds = page.listGroups.filter((group) => group.isReal).map((group) => group.id);
  const allSectionKeys = page.listGroups.filter((group) => group.isReal).map((group) => group.id);

  /**
   * Whether this bucket may be added to — `list.blade.php:1071`'s
   * `@if ($canEdit && $isSectionHeading)`, said in React.
   *
   * ⚠️ SECTION GROUPING ONLY, AND NEVER THE ASSIGNED ARM. That view's own
   * comment is the whole argument: *"add a task to Overdue" would have to
   * invent a deadline to make the heading true, and "add a task to Marta"
   * would have to assign it to somebody the reader never named — a button
   * whose only honest outcome is a row that immediately jumps to another
   * heading*. The assigned arm is other people's boards, which this page is
   * not a composer for; `list.blade.php:1096-1099` draws it with no
   * `data-section-id` on the tbody at all, for the same reason.
   *
   * ⚠️ THE UNSECTIONED BUCKET DOES GET ONE. It is a real place on the
   * reader's own board — a task with `section_id: null` — and Blade's gate is
   * `$isSectionHeading`, not `$isRealSection`: the heading's own `+` is drawn
   * for it too (`:936`), while the ⋯ is not (`:945`).
   */
  const addable = (key: string): boolean => page.grouping.key === 'section' && key !== 'assigned';

  /**
   * `list.blade.php:298`'s own `$mayDrag` — "(!isset($sort) ||
   * $sort->isManual()) && $grouping->isSection()".
   *
   * `TaskSort::isManual()` is `$this->sorts === []` (`app/Services/TaskSort
   * .php:698-701`), which the wire carries verbatim as `page.sort.sorts`. A
   * list ordered by deadline has no order a reader may write, so nothing on it
   * is draggable and no row draws a handle.
   */
  const manualOrder = page.sort.sorts.length === 0 && page.grouping.key === 'section';

  /**
   * The `sections` row id behind a group key, or `null` where there is none.
   *
   * ⚠️ THE KEY IS THE ONLY PLACE IT SURVIVES. `buildGroups()` spells a real
   * section `section-<id>` and every other bucket by its own name
   * (`unsectioned`, `assigned`, a derived deadline), which is `MineListGroup.
   * isReal` carried in the one string the view, the drag and the reorder all
   * share. Three readers, one parse.
   */
  const sectionIdOf = (key: string): string | null =>
    key.startsWith('section-') ? key.slice('section-'.length) : null;

  /**
   * What a group is to a row that wants to land in it — `MineRowGroupRole`.
   *
   * A real section and the unsectioned bucket are both PLACES: `move()` takes
   * `section_id` and `null` means unsectioned. Everything else is not a place
   * at all — the "Assigned to me" arm holds other people's boards, and a
   * derived bucket (grouped by deadline, by assignee, by a field) is a reading
   * of the same rows rather than somewhere they live. `list-dnd.js:1055-1195`
   * makes the same three-way split with `.tasks-list-section--assigned` and an
   * ABSENT `data-section-id`.
   */
  const groupRoleOf = (key: string): MineRowGroupRole => {
    if (page.grouping.key !== 'section' || key === 'assigned') return 'foreign';

    return key === 'unsectioned' || key.startsWith('section-') ? 'section' : 'bucket';
  };

  const sectionProps = (group: MineListGroupShape): Partial<MineSectionHeadProps> => {
    // The unsectioned bucket and the derived buckets are not real sections:
    // nothing can be renamed, given a limit or deleted, which is the same
    // test `list.blade.php` makes with `$group['isReal']`.
    const id = sectionIdOf(group.key) ?? '';
    const isReal = id !== '';

    return {
      canArrange: true,
      // ⚠️ THE HEADING IS A HANDLE ONLY WHERE THERE IS A SECTION TO MOVE —
      // `list.blade.php:848-865`'s own split: a real section gets
      // `.tasks-section-grip`, everything else gets `.tasks-section-grip-gap`,
      // "not `tasks-section-grip`… an inert one wearing it would be a dead
      // handle on every heading nobody may rearrange".
      canDrag: isReal,
      // ⚠️ THE ROOT `app.drag_hint`, UNDER ITS OWN `js` NAME — that grip's
      // title is "Drag to move" and the `js` group's `drag_hint` is "Drag to
      // reorder", two different sentences under one word. See the key's own
      // comment in `lang/{locale}/app.php`.
      dragHint: t('section_drag_hint'),
      pointerIsCoarse: coarsePointer,
      collapsed: group.key !== 'assigned' && sections.isCollapsed(group.key),
      onToggleCollapse: () => sections.onToggleCollapse(group.key),
      collapseToggleLabel: t('collapse_section'),
      renameFieldLabel: t('section_name_label'),
      onRenameCommit: isReal ? (name: string) => sections.renameSection(id, name) : undefined,
      hideEmpty: sections.hideEmpty,
      onToggleHideEmpty: sections.onToggleHideEmpty,
      menuButtonLabel: t('section_actions'),
      menuLabels: sectionMenuLabels,
      wipChoices,
      onAddSection: isReal
        ? (before: boolean) => void sections.addSection({ anchorSectionId: id, before, orderedSectionIds })
        : undefined,
      // ⚠️ THE WIRE'S ANSWER, NOT A SECOND GATE. `MineSectionHead` already
      // draws the ⋯ trigger only on a REAL section, so restating that here
      // would be the same rule said twice — the shape `MineSectionMenu.tsx`'s
      // own separator note records measuring and removing. `onDuplicate` IS
      // bound only for a real section, alongside `onAddSection` and
      // `onDeleteSection` above and below it, because it needs that section's
      // id to post to.
      canDuplicate,
      hasOtherSpace: hasOtherDuplicateSpace,
      onDuplicate: isReal
        ? (where: MineSectionDuplicateWhere) =>
            setDuplicating({ sectionId: id, sectionName: group.section.name, where })
        : undefined,
      onSetWipLimit: isReal
        ? async (limit: number | null) => {
            const ticket = (wipLimitSeq.current.get(id) ?? 0) + 1;

            wipLimitSeq.current.set(id, ticket);

            const outcome = await sections.setWipLimit(id, limit);

            // A newer pick left while this one was in flight — drop the paint.
            if (wipLimitSeq.current.get(id) !== ticket) {
              return outcome;
            }

            // ⚠️ THE SERVER'S CLAMP, NEVER THE ASK — `MineSectionHead`'s own
            // contract on `onSetWipLimit`: paint from `outcome.limit`. Vanilla
            // does the same with `paintLimit(sectionId, body.limit)`.
            if (outcome.ok) {
              // ⚠️ THE BASELINE TRAVELS WITH THE PAINT — see
              // `wipLimitOverrides`' own docblock. `against` is what the
              // SERVER said for this group at the moment the reader's pick
              // settled; the badge draws `limit` only while that is still
              // what the server says, so a teammate's later change takes the
              // badge back without anything having to sweep the map.
              setWipLimitOverrides((was) => new Map(was).set(id, {
                limit: outcome.limit,
                against: serverWipLimits.get(id) ?? null,
              }));
            }

            return outcome;
          }
        : undefined,
      onFoldAllSections: (open: boolean) => sections.setAllCollapsed(allSectionKeys, !open),
      onDeleteSection: isReal ? () => sections.deleteSection(id) : undefined,
      // ⚠️ THE HEADING'S `+` IS `$isSectionHeading`, NOT `$isRealSection` —
      // `list.blade.php:936-943` draws it for the unsectioned bucket too, and
      // only the ⋯ beside it (`:945`) is gated on the section being real. It
      // is the same door as the `+ Add task` row below the group.
      onAddTask: addable(group.key) ? () => create.openComposer(group.key) : undefined,
      addTaskLabel: t('section_add_task'),
      // ⚠️ NOT WIRED HERE, AND DELIBERATELY SO — `MineListView` supplies its
      // own and composes this one onto it. Raising a heading whose ⋯ is open
      // means changing the `zIndex` of the box it is drawn INSIDE, which only
      // the view knows; this container would be guessing at a tree it does not
      // draw. See that file's own comment on the group box.
      onMenuOpenChange: undefined,
    };
  };

  const wipChoices = [
    { value: null, label: t('wip_none') },
    ...MINE_WIP_CHOICE_VALUES.map((count: number) => ({ value: count, label: tChoice('wip_n', count) })),
  ];

  // ⚠️ EVERY LOADED ROW IS SELECTABLE; ONLY THE VISIBLE ONES ARE SWEEPABLE.
  // `bulk-actions.js:179-192` draws that line itself — "sweeping in collapsed
  // sub-tasks would hand the reader a selection they cannot see and then act
  // on it" — so a folded child is in `rows` (it can still be ticked once its
  // branch is open) and out of `visibleIds`, which is what select-all and
  // shift-range walk.
  const selectableRows = React.useMemo(() => {
    const out: { id: number; spaceId: number }[] = [];

    for (const row of rowsById.values()) out.push({ id: row.id, spaceId: row.spaceId });

    return out;
  }, [rowsById]);

  const visibleIds = React.useMemo(() => {
    const out: number[] = [];

    for (const group of page.listGroups) {
      if (sections.isCollapsed(group.id === '' ? 'unsectioned' : group.isReal ? `section-${group.id}` : group.id)) continue;
      for (const id of group.ids) {
        out.push(id);

        if (!openBranchIds.has(String(id))) continue;

        for (const child of dictGet(page.subtasksByParent, id) ?? []) out.push(child);
      }
    }

    if (page.grouping.key === 'section') {
      for (const row of page.assignedGroup.tasks) out.push(row.id);
    }
    return [...new Set(out)];
  }, [page.listGroups, page.subtasksByParent, openBranchIds, page.assignedGroup.tasks, page.grouping.key, sections]);

  const selection = useMineSelection({
    rows: selectableRows,
    visibleIds,
    pageSpaceId: page.pickerSpaceId,
    fetchMoreOnly: page.fetchMoreOnly,
    sections: page.sections,
    assignable: page.assignable,
  });

  // ⚠️ A REAL ANCHOR, AND `handleVisit` IS WHY IT STAYS ONE.
  // `column-head.blade.php:150-156`: "An order and a grouping are in the URL —
  // somebody can send one… an arrangement is this reader's own and is POSTed."
  // So sort is a link and move/hide are buttons, exactly as Blade has it.
  // `handleVisit` lets ⌘-click, ctrl-click and shift-click through to the
  // browser and takes only an unmodified primary press — the guard four React
  // sites had copies or omissions of before it was written once.
  /**
   * The groups this render draws, in the order it draws them — see
   * `groups={drawnGroups}` below and `useMineSections`'s own `orderGroups()`.
   *
   * ⚠️ BUILT ONCE PER RENDER AND READ THREE TIMES: the view draws it, the drag
   * reports against it, and `reorderSections()` turns it into the posted
   * `section_ids`. Building it twice would let a drop be measured against a
   * list the reader was not looking at.
   */
  const drawnGroups = rowMove.orderRows(sections.orderGroups(buildGroups()));

  /**
   * The same groups, said in the four facts a move turns on — `rowDrag.ts` and
   * `useMineRowMove` never read the document for an order.
   *
   * ⚠️ EVERY GROUP IS IN IT, INCLUDING THE ONES NOTHING MAY LAND IN. A
   * keyboard crossing steps THROUGH a derived bucket to the next real section
   * (`list-dnd.js:2104-2128`), so a list with them left out would skip the
   * wrong distance. `role` is what refuses the drop, not absence.
   *
   * ⚠️ AND `ids` IS WHAT IS DRAWN, NOT WHAT THE WIRE SENT. A folded section's
   * `rows` are emptied above so the windowing arithmetic agrees with the
   * screen; this reads the same array, so a drop's index and the order it is
   * applied to are the one list.
   */
  const moveGroups: MineRowGroupRef[] = drawnGroups.map((group) => ({
    key: group.key,
    sectionId: page.grouping.key !== 'section' || group.key === 'assigned' ? null : String(sectionIdOf(group.key) ?? ''),
    role: groupRoleOf(group.key),
    collapsed: group.key !== 'assigned' && sections.isCollapsed(group.key),
    // ⚠️ THE GROUP'S TRUE ROWS, NOT THE DRAWN ONES — `buildGroups()` empties a
    // COLLAPSED group's `rows` so the windowing arithmetic agrees with the
    // screen, and reading that here made a drop on a folded heading file the
    // row at the section's START: `neighboursIn([], …)` answers `{at:'start'}`.
    // Vanilla does the opposite, appending into the section's last (hidden)
    // tbody and naming its last row (`list-dnd.js:1206-1221`). Fold a section,
    // drop a row on it, unfold: the row was at the top, and the server had been
    // told so. Found by review, 2026-09-10.
    ids: (group.key === 'assigned' || !sections.isCollapsed(group.key)
      ? group.rows.map((row) => row.id)
      : (page.listGroups.find((wire) => wire.key === group.key)?.ids ?? [])
    ).map(String),
    // The heading's own words, for the sentence a keyboard crossing announces
    // — `announce(t('moved_to_section', { name }))`, `list-dnd.js:2263`.
    name: group.section.name,
  }));

  // The name cell's background and the title (read-only until renamed) open
  // the panel; editors and controls keep their actions. A title click waits
  // out a double-click, which renames instead — see `renameTitle()`.
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    function openNameSpace(event: MouseEvent): void {
      if (selection.selecting || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const cell = target.closest('[data-mine-task-name-cell]');
      if (!cell || target.closest('input:not([readonly]), textarea, select, button, a, [role="button"], [role="checkbox"], [role="combobox"], [role="menu"], [data-mine-grip]')) return;
      const row = cell.closest('[data-task-row]');
      const id = Number(row?.getAttribute('data-task-id'));
      if (!Number.isFinite(id) || id <= 0) return;
      clearTimeout(pending);
      const title = target.closest<HTMLInputElement>('[data-mine-title]');
      if (!title) rowMenu.onOpenTask(id);
      // A drag that selected part of the title is a selection, not an open.
      else if (event.detail <= 1 && title.selectionStart === title.selectionEnd) pending = setTimeout(() => rowMenu.onOpenTask(id), RENAME_CLICK_MS);
    }
    function renameOnDoubleClick(event: MouseEvent): void {
      if (selection.selecting || !(event.target instanceof Element)) return;
      const title = event.target.closest<HTMLElement>('[data-mine-title][readonly]');
      if (!title) return;
      clearTimeout(pending);
      renameTitle(title);
    }
    function renameOnF2(event: KeyboardEvent): void {
      if (selection.selecting || event.key !== 'F2' || !(event.target instanceof Element) || !event.target.matches('[data-task-row]')) return;
      const title = event.target.querySelector<HTMLElement>('[data-mine-task-name-cell] [data-mine-title][readonly]');
      if (!title) return;
      event.preventDefault();
      renameTitle(title);
    }
    document.addEventListener('click', openNameSpace);
    document.addEventListener('dblclick', renameOnDoubleClick);
    document.addEventListener('keydown', renameOnF2);
    return () => {
      clearTimeout(pending);
      document.removeEventListener('click', openNameSpace);
      document.removeEventListener('dblclick', renameOnDoubleClick);
      document.removeEventListener('keydown', renameOnF2);
    };
  }, [selection.selecting, rowMenu.onOpenTask]);


  /**
   * A group's `+ Add task` row, and the draft row above it while the composer
   * is open there — `list.blade.php:1072-1079` and `task-create.js`'s own
   * `insertBefore(row, addRow)` + `button.hidden = true`.
   *
   * ⚠️ NEITHER CARRIES `role="row"`, so neither joins the grid's row set.
   * Blade draws both as `<tr>` because a table has nowhere else to put them;
   * a screen reader counting "row 12 of 30: Add task" would be told the list
   * holds a task it does not. `MineListView`'s `aria-rowcount` therefore needs
   * no term for these, and every real row's `aria-rowindex` stays the index it
   * had.
   */

  const [sectionDraft, setSectionDraft] = useState<string | null>(null);
  const [sectionBusy, setSectionBusy] = useState(false);
  async function createSection(name: string): Promise<void> {
    if (sectionBusy) return;
    setSectionBusy(true);
    const ids = page.sections.map((section) => String(section.id));
    try {
      const result = await sections.addSection({ name, anchorSectionId: ids.at(-1) ?? '', before: false, orderedSectionIds: ids });
      if (result.ok) setSectionDraft(null);
    } finally { setSectionBusy(false); }
  }

  const renderAddRow = (group: MineListGroupShape): React.ReactNode => {
    const open = create.draft !== null && create.draft.groupKey === group.key;

    return (
      <>
        {open && create.draft !== null && (
          <MineComposerRow
            placeholder={t('new_task')}
            accessibilityLabel={vocabulary.tasksField ?? ''}
            columns={columns.slice(1)}
            value={create.draft.title}
            busy={create.draft.busy}
            focusToken={create.draft.focusToken}
            onChangeText={create.onChangeTitle}
            onSubmit={create.submit}
            onClose={create.closeComposer}
            onPaste={create.onPaste}
            // Same three words as the `+ Add task` row below — the muted
            // "↵ Add task" at the end of the name column says Enter commits.
            confirmLabel={t('add_task')}
            textScale={columnScale}
            testID={`mine-list-composer-${group.key}`}
          />
        )}

        <MineAddTaskRow
          // ⚠️ THE ROOT `app.add_task`'s OWN THREE WORDS, under a `js` twin
          // added in this same round — `MineAddTaskRow`'s docblock records that
          // `js.add_task` was missing from all three locales when it was
          // written, which is exactly the trap that renders a key as its own
          // name and passes every test.
          label={t('add_task')}
          icon={props.icon}
          onPress={() => create.openComposer(group.key)}
          hidden={open}
          testID={`mine-list-add-task-${group.key}`}
        />
      </>
    );
  };

  /**
   * What to do with a dropped section, always read at DROP TIME.
   *
   * ⚠️ A REF AND A STABLE FUNCTION, AND THAT IS A FIX RATHER THAN A STYLE.
   * `sectionDrag.ts` keeps ONE handler per container, written by whichever
   * heading mounted last, and `MineSectionDrag` refreshes its own `latest` ref
   * only while it is mounted. The list is WINDOWED: a heading scrolled out of
   * the band unmounts, and if it was the registrant the container is left
   * holding that heading's LAST render — a closure over the group order as it
   * stood then. Drag a section after that and `web/drag/engine.ts` counts `toIndex` off
   * the live DOM while `moveSectionTo` applies it to a stale array: the wrong
   * `section_ids` are posted AND the reader watches the list rearrange into an
   * order nobody asked for. Found by review, 2026-09-10.
   *
   * The indirection makes the frozen value harmless: every heading is handed
   * the SAME function, and that function reads this ref, which every render
   * refreshes.
   */
  const dropRef = useRef<(drop: { groupKey: string; toIndex: number }) => void>(() => undefined);

  dropRef.current = (drop) =>
    sections.reorderSections({
      groups: drawnGroups.map((drawn) => ({ key: drawn.key, sectionId: sectionIdOf(drawn.key) })),
      groupKey: drop.groupKey,
      toIndex: drop.toIndex,
    });

  const onSectionDropped = useCallback((drop: { groupKey: string; toIndex: number }) => {
    dropRef.current(drop);
  }, []);

  /**
   * The ROW drag, armed once over the whole list.
   *
   * ⚠️ THE HANDLERS RIDE IN A REF FOR THE REASON `dropRef` ABOVE DOES, and
   * here the exposure is wider rather than narrower: `rowDrag.ts` keeps ONE
   * handler set per container and this component re-renders on every keystroke
   * in every inline field, so a set captured at arming time would be a closure
   * over the groups as they stood when the list first mounted. `rowDrag.ts`
   * re-reads its `HANDLERS` map on every drop, so refreshing this ref each
   * render is what makes the answer current — the same shape, one level up.
   */
  const rowDragRef = useRef<MineRowDragHandlers | null>(null);

  /**
   * ⚠️ WRITTEN IN A LAYOUT EFFECT, NOT DURING RENDER. React is free to begin a
   * render and throw it away — a transition, a Suspense retry — and a ref
   * filled in the render body would keep the discarded attempt's `moveGroups`.
   * Nothing on this page starts a transition today; this is the cheap way to
   * keep it that way. Found by review, 2026-09-10.
   */
  const childMoveGroups: MineRowGroupRef[] = drawnGroups.flatMap((group) => group.rows.map((row) => ({
    key: `children:${row.id}`,
    sectionId: row.sectionId == null ? null : String(row.sectionId),
    role: groupRoleOf(group.key),
    collapsed: !openBranchIds.has(String(row.id)),
    ids: row.children.map((child) => String(child.id)),
  })));
  const allMoveGroups = [...moveGroups, ...childMoveGroups];

  const rowDragHandlers: MineRowDragHandlers = {
    onRowDropped: (drop) => {
      const row = rowsById.get(Number(drop.rowId)) ?? dictGet(page.subtasks, drop.rowId);

      rowMove.onRowDropped({
        groups: allMoveGroups,
        drop,
        row: { hasSubtree: (dictGet(page.subtasksByParent, drop.rowId) ?? []).length > 0, done: row?.done === true },
      });
    },
    onRowNested: (nest) => rowMove.onRowNested(nest),
    onKeyMove: (move) => {
      const row = rowsById.get(Number(move.rowId)) ?? dictGet(page.subtasks, move.rowId);

      rowMove.keyMove({
        groups: allMoveGroups,
        rowId: move.rowId,
        groupKey: move.groupKey,
        direction: move.direction,
        row: { hasSubtree: (dictGet(page.subtasksByParent, move.rowId) ?? []).length > 0, done: row?.done === true },
      });
    },
    // The fold is this container's state — see `MineListRowTask.expanded` — so
    // unfolding a branch a nest target armed over is a `setState`, where
    // `list-dnd.js:1531-1544` clicks the twisty.
    onUnfold: (rowId) => {
      if (!openBranchIds.has(rowId)) toggleBranch(Number(rowId));
    },
    groupRole: (groupKey) => allMoveGroups.find((group) => group.key === groupKey)?.role ?? 'foreign',
    // Direct child groups and section groups each supply their own siblings.
    siblingAbove: (rowId) => {
      for (const group of allMoveGroups) {
        const at = group.ids.indexOf(rowId);

        if (at > 0) return group.ids[at - 1];
        if (at === 0) return null;
      }

      return null;
    },
    subtreeIds: (rowId) => (dictGet(page.allSubtasksByParent, rowId) ?? []).map(String),
    // ⚠️ OFF THIS RENDER'S OWN PROPS, WHICH IS THE WHOLE FIX. `rowDrag.ts` used
    // to parse `<script data-page>` for this: Blade writes that tag once and
    // Inertia only ever reads it, so on an SPA it answers for the FIRST
    // document. `maxDepth` is `PROPS_BY_VIEW['list']`-only while `/`, `/plan`
    // and `/mine` are all `Chrome::REACT_EXACT`, so a reader arriving from Home
    // or the board — no new document — got "no stated maximum", which is the
    // PERMISSIVE answer, and their over-deep nest was refused by the server's
    // 422 instead of by the greyed menu row. `rowDragRef` is refreshed every
    // render (below), so this is current by construction.
    //
    // `?? 0` is `MineRowDragHandlers.maxDepth`'s own "not stated" — the same
    // fallback a page genuinely without the prop has always had.
    maxDepth: () => page.maxDepth ?? 0,
    selecting: () => selection.selecting,
  };

  useLayoutEffect(() => {
    rowDragRef.current = rowDragHandlers;
  });

  const onListHostNode = useCallback((node: HTMLDivElement | null) => {
    if (node === null) return;

    void armMineRowDrag(node, {
      onRowDropped: (drop) => rowDragRef.current?.onRowDropped(drop),
      onRowNested: (nest) => rowDragRef.current?.onRowNested(nest),
      onKeyMove: (move) => rowDragRef.current?.onKeyMove(move),
      onUnfold: (rowId) => rowDragRef.current?.onUnfold(rowId),
      groupRole: (key) => rowDragRef.current?.groupRole(key) ?? 'foreign',
      siblingAbove: (rowId) => rowDragRef.current?.siblingAbove(rowId) ?? null,
      subtreeIds: (rowId) => rowDragRef.current?.subtreeIds(rowId) ?? [],
      // `0` where the ref is not filled yet is "no stated maximum" — the
      // permissive fallback every member here uses for the same window.
      maxDepth: () => rowDragRef.current?.maxDepth() ?? 0,
      selecting: () => rowDragRef.current?.selecting() ?? false,
    });
  }, []);

  /**
   * One heading, armed for dragging — `list-sections.js:2272-2317`'s
   * `TasksDrag.enable()`, said in React. `MineSectionDrag` holds the element,
   * arms the engine on the grid above it once, and reports a drop; the
   * arithmetic and the write are the hook's.
   */
  const renderSectionHead = (group: MineListGroupShape, head: React.ReactNode): React.ReactNode => (
    <MineSectionDrag
      groupKey={group.key}
      sectionId={sectionIdOf(group.key)}
      name={group.section.name}
      // See `sectionProps`'s own note: this page is the reader's own board, so
      // the answer is a constant rather than a global.
      canArrange
      onSectionDropped={onSectionDropped}
    >
      {head}
    </MineSectionDrag>
  );

  /**
   * A column heading's sort link — a REAL anchor, so ⌘-click still opens the
   * ordering in a tab (`HANDOFF.md`'s own settled note on this).
   *
   * ⚠️ AND IT CARRIES A STYLE, WHICH IT DID NOT, AND THAT WAS A REPORTED
   * DEFECT — 2026-09-10, "at small screen sizes the arrow with column options
   * is not clickable". Blade fixed the identical bug in its own sheet and left
   * the measurement behind (`app.css:6774-6779`):
   *
   *   "Measured on a 10%-wide custom field column: the sort link asked for
   *    68px and the chevron 18 inside 71px of cell, and because an
   *    `inline-flex` box's `min-width` defaults to its content's, the link
   *    refused to shrink and pushed the chevron 15px PAST the cell."
   *
   * A bare `<a>` inside `MineColumnHead`'s flex row is that same box: a flex
   * item's `min-width` resolves to `auto`, which is its content's minimum, so
   * the anchor would not give an inch however narrow the column got — the
   * `numberOfLines={1}` on the words inside it never had room to clip, and the
   * chevron was pushed under the next heading, which paints over it. `flex: 0
   * 1 auto; min-width: 0; overflow: hidden` is `.tasks-sort-head`'s own rule,
   * verbatim; `display: flex` is what makes the anchor a box at all rather
   * than an inline run.
   */
  const renderColumnLink = (
    href: string,
    content: React.ReactNode,
    options?: { title?: string; testID?: string; onFocus?: () => void; onBlur?: () => void },
  ): React.ReactNode => (
    <a
      href={href}
      title={options?.title}
      data-testid={options?.testID}
      style={{ display: 'flex', flex: '0 1 auto', minWidth: 0, overflow: 'hidden' }}
      onClick={handleVisit(href, (target) => router.visit(target, { preserveState: true }))}
      // `MineColumnHead.tsx`'s own `sortLinkFocused` — this real `<a>` is the
      // one node in its cell that can report its own focus; a Tier A `View`
      // carries no `onFocus`/`onBlur` at all.
      onFocus={options?.onFocus}
      onBlur={options?.onBlur}
    >
      {content}
    </a>
  );

  /**
   * "Manage custom fields" as the real `<a href>` Blade draws —
   * `list.blade.php:781-793`.
   *
   * ⚠️ BOTH HALVES OF THAT ANCHOR ARE KEPT, WHICH IS WHY IT IS AN ANCHOR AND
   * NOT A `Pressable`. A PLAIN press is `data-space-settings-open="fields"`:
   * `space-panel.js` slides the board's own settings out OVER the columns,
   * because "leaving the board to add a field loses the horizontal scroll
   * position of the very columns this menu is about" — here that is
   * `Mine.tsx`'s one `SpaceSettingsModal`, reached through `onOpenSettings`. A
   * MODIFIED press (⌘, ctrl, shift, middle) is left entirely to the browser by
   * `handleVisit`, which follows the href — the settings page itself, hash
   * included — exactly as Blade's fallback does for a reader with no UIkit.
   *
   * ⚠️ AND WITH NO `onOpenSettings` THE ANCHOR IS NOT INTERCEPTED AT ALL. No
   * `preventDefault`, so a plain press is a plain document load: the same
   * fallback, rather than a press that silently does nothing.
   */
  const renderManageFieldsLink = (
    href: string,
    content: React.ReactNode,
    options?: { title?: string; testID?: string }
  ): React.ReactNode => {
    const openSettings = props.onOpenSettings;

    return (
      <a
        href={href}
        title={options?.title}
        data-testid={options?.testID}
        aria-haspopup={openSettings === undefined ? undefined : 'dialog'}
        style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}
        onClick={openSettings === undefined ? undefined : handleVisit(href, (target) => openSettings(target))}
      >
        {content}
      </a>
    );
  };

  const columnVocabulary: MineColumnMenuVocabulary = {
    sort: t('sort'),
    group: t('group'),
    moveColumn: t('move_column'),
    moveLeft: t('move_column_left'),
    moveRight: t('move_column_right'),
    hideColumn: t('hide_column'),
  };

  const columnMenu = (column: MineColumn): MineColumnHeadMenu => ({
    icon: props.icon,
    renderLink: renderColumnLink,
    vocabulary: columnVocabulary,
    columnOptionsLabel: t('column_options', { name: column.label }),
    moveState: moveStates[column.key],
    // The name column is `locked` on the wire and cannot be moved or hidden;
    // its sort menu is still offered, which is what Blade draws too.
    onMove: column.locked ? undefined : (direction) => onMove(column.key, direction),
    onHide: column.locked ? undefined : () => onHide(column.key),
  });

  useEffect(() => {
    function onDocumentPointerDown(event: PointerEvent): void {
      closeOutsideListColumnMenus(event.target);
    }

    document.addEventListener('pointerdown', onDocumentPointerDown);

    return () => document.removeEventListener('pointerdown', onDocumentPointerDown);
  }, []);


  /**
   * A panel commit landed — `schedule-cell.js:346-372`'s own four acts.
   *
   * ⚠️ THE ROW REPAINTS ITSELF AND THE LIST STILL RE-ASKS. `MineDateCell`
   * hears `tasks:date-changed` and writes the day into the row's optimistic
   * `current` at once, which is `writeBack` + `inline.flash`; this is the
   * other two. `markRepeat` cannot be done from here at all — the chip is
   * drawn from `page.repeats`, which only the server can change — and
   * `inline.resort` is a re-sort this container does not do by hand. Both are
   * a re-ask, which is also what closes the third hole review found: the row's
   * `current` is seeded once and never re-seeded, so a day set on a row that
   * is then scrolled out of the window and back would silently revert to the
   * wire's old value.
   *
   * ⚠️ AND IT IS UNCONDITIONAL, unlike an inline field's `afterSave`. Opening
   * this panel, choosing and pressing OK is a deliberate act a reader makes
   * seldom; a keystroke is not. Paying one partial reload for it buys the
   * repeat chip, the re-sort and the durable value together.
   */
  function afterPanelSave(): void {
    redraw();
  }

  /**
   * The truncation note — G3, AS SETTLED WITH THE USER. Three states, and the
   * middle one is the only one that draws a sentence:
   *
   *   `hasMore` + a cursor   → the "Load more tasks" control, and NO note.
   *   `hasMore`, NO cursor   → the DISPLAY CAP. `canFetchMore` already
   *                            requires a cursor so the control withdraws on
   *                            its own; this is the one state where rows
   *                            genuinely exist that no amount of pressing can
   *                            reach, so "narrow the list" is the reader's
   *                            only route and must be on screen.
   *   `hasMore` false        → neither. Nothing is truncated.
   *
   * ⚠️ COMPOSED HERE, NOT TAKEN FROM `page.truncatedNote` — which is the
   * whole point. That prop is `MineScreen` chrome, deliberately outside
   * `MineWire::fetchMoreOnly()` ("this chrome is unchanged by a fetch-more"),
   * and `MineScreen::truncatedNote()` builds its number from THIS response's
   * `ownSummary.count + assignedSummary.count` — so Inertia keeps page 1's
   * sentence for the life of the page while the rows underneath it grow. The
   * count has to be the rows actually on screen, and only this side knows
   * that once a fold has happened. At the cap with nothing appended the two
   * numbers agree, which is why nothing was visibly wrong yet; composing it
   * here is what stops them coming apart the first time anybody appends
   * before reaching the cap.
   *
   * ⚠️ `t()`, NOT `tChoice()` — `app.js.tasks_truncated` has no plural
   * branches, so picking one would be arithmetic over a string that states
   * nothing. The key is in all three locales.
   */
  const rowsOnScreen = page.tasks.length + page.assignedGroup.tasks.length;
  const truncationNote = page.hasMore && page.cursor === null
    ? t('tasks_truncated', { count: rowsOnScreen })
    : null;

  // ── the "Pinned" band — the reader's pins, above the groups ───────────
  // ⚠️ `HomeTaskRow`'s ⋯ IS `data-row-menu`, NOT `useMineRowMenu`'s `data-row-menu-for`,
  // so the band finds its own row; the menu itself is the same one.
  function onBandMenu(id: number): void {
    const row = document.querySelector(`[data-pinned-band] [data-task-row][data-task-id="${id}"]`);
    const dots = row?.querySelector('[data-row-menu]') ?? null;

    if (row === null || dots === null) return;

    const box = dots.getBoundingClientRect();

    openRowMenu(row, { x: box.left, y: box.bottom + 4 });
  }

  const pinnedRows: PinnedRow[] = page.pinned.map((row) => {
    const due = resolveDue(row);
    const done = row.done === true;

    return {
      task: {
        id: row.id,
        title: row.title,
        kind: row.kind ?? 'task',
        canEdit: row.canEdit === true,
        canTick: row.canEdit === true && row.kind !== 'approval',
        approval: row.kind === 'approval',
        priority: row.priority ?? 'medium',
        priorityChip: row.priority === 'urgent' || row.priority === 'high'
          ? { text: t(`priority_${row.priority}`), tone: row.priority }
          : null,
        urgency: row.overdue === true ? 'overdue' : '',
        repeats: false,
        late: row.overdue === true && !done,
        lateText: null,
        where: spacesById.get(row.spaceId)?.name ?? null,
        parent: null,
        waitingFor: null,
        due: due === null ? { kind: 'none' } : { kind: 'chip', text: due.text, title: due.title, overdue: due.tone === 'overdue' },
        openSubtasks: row.subtasksCount === undefined ? 0 : row.subtasksCount - (row.completedSubtasksCount ?? 0),
      },
      days: row.dueDate === undefined ? null : daysBetween(readerDay, row.dueDate.slice(0, 10)),
      dueTitle: row.dueDate,
    };
  });

  const pinnedBand = pinnedRows.length === 0 ? undefined : (
    <PinnedBand
      heading={t('pinned_heading')}
      rows={pinnedRows}
      countdown={{
        left: (days) => tChoice('days_left', days),
        today: t('due_today_left'),
        late: (days) => tChoice('days_late_left', days),
      }}
      menuLabel={t('row_menu')}
      markCompleteLabel={t('mark_complete')}
      icon={props.icon}
      onOpenTask={rowMenu.onOpenTask}
      onOpenParent={rowMenu.onOpenTask}
      onRowMenu={onBandMenu}
      onComplete={onToggleDone}
      testID="mine-pinned"
    />
  );

  const list = (
    /* ⚠️ `WindowedMineList`, NOT `MineListView` DIRECTLY — stage 2a. It is
       `MineListView` with a `range` prop computed from `.tasks-pane`'s own
       scroll position, so a `/mine` holding thousands of rows keeps only the
       visible ones mounted; every prop below is passed through untouched. It
       falls back to drawing every row whenever it cannot find a scroll
       container to measure against (jsdom, SSR, a detached tree), which is why
       this file's own tests still see every row. See
       `resources/js/web/app/mine/WindowedMineList.tsx`. */
    <>
    {/* ⚠️ THE BULK TOGGLE, PORTALLED — stage 6, batch 5. `bulk-toggle.blade.php`'s
        own gate, `$canEdit && $view === 'list'`: this file only ever renders
        for the list view, so `page.canEdit` (always `true` on `/mine` —
        `MineCommonProps.canEdit`'s own docblock) is the one half left to
        check. `viewToolSlot === null` (the node not yet found, or absent
        from the document) draws nothing — same rule `BoardHost.tsx`'s own
        portal follows — never a thrown render. */}
    {viewToolSlot !== null && page.canEdit && (
      createPortal(
        <MineBulkToggle
          label={t('bulk_select')}
          cancelLabel={t('bulk_cancel')}
          isOn={selection.selecting}
          onToggle={selection.selecting ? selection.exitSelecting : selection.enterSelecting}
          icon={props.icon}
          testID="mine-bulk-toggle"
        />,
        viewToolSlot
      )
    )}

    {/* ⚠️ A REAL `position: fixed` DIV, AND TIER A CANNOT DRAW ONE.
        `packages/ui/style.ts` refuses both `fixed` and `sticky` outright —
        React Native has `relative` and `absolute` only — so no composition of
        `@piju/ui` primitives can pin this bar, and Blade's is pinned. This is
        the same Tier B escape hatch `MineDateBox` above already uses for a
        real `<input type="date">`: the bar itself stays portable, and the web
        host says where it sits. The z-index clears the heading row's own
        10000, which clears every row wrapper. */}
    {selection.selecting && (
      <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 20000, display: 'flex', justifyContent: 'center', pointerEvents: 'none' }}>
        <div style={{ pointerEvents: 'auto' }}>
          <MineBulkBar
            {...selection.bar}
            deadlineSlot={<BulkDeadline disabled={selection.bar.busy || selection.bar.count === 0} onPick={selection.setDue} icon={props.icon} />}
            icon={props.icon}
            testID="mine-bulk-bar"
          />
        </div>
      </div>
    )}

    {/*
      ⚠️ "DUPLICATE SECTION", MOUNTED FOR ONE PRESS — see `duplicating`'s own
      docblock on why that mount IS the reset `list-sections.js` performs by
      hand on a page-wide modal.

      ⚠️ PORTALLED TO `document.body`, AND THE BACKDROP IS TIER B. Nothing in
      `@piju/ui` can draw a `position: fixed` box — `packages/ui/style.ts`
      refuses both `fixed` and `sticky` outright, React Native having only
      `relative` and `absolute` — so the scrim and the centring are this host's
      the same way `MineBulkBar`'s pinned strip above already is. The body is
      the portal target rather than this subtree because on `?view=board` the
      pane is `overflow: hidden` and a stacking context under it is not a
      place a dialog belongs.

      ⚠️ THE SCRIM CLOSES IT, THE DIALOG DOES NOT. `uk-modal`'s own behaviour,
      and the reason for the `event.target === event.currentTarget` test —
      `SpaceSettingsModal.tsx` makes the identical one for the identical
      reason: a press that started inside the box must not dismiss it.

      ⚠️ A REAL `<input type="date">` THROUGH `renderDateInput` — the render-prop
      hole `MineSectionDuplicate.tsx`'s own docblock opens, because `@piju/ui`'s
      `TextInput` exposes no `type` and Tier A may not reach the DOM. Without
      one the reader has to type `2026-09-14` by hand. `disabled` is honoured
      here (the portable fallback cannot honour it), which is the second of the
      two gaps that file discloses.
    */}
    {duplicating !== null && createPortal(
      <div
        style={{ position: 'fixed', inset: 0, zIndex: 20010, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', overflowY: 'auto', padding: '4vh 16px', background: 'rgba(0,0,0,.45)' }}
        onClick={(event) => { if (event.target === event.currentTarget && !duplicateBusy) setDuplicating(null); }}
        data-testid="mine-section-duplicate-scrim"
      >
        <MineSectionDuplicate
          sectionName={duplicating.sectionName}
          spaceId={boardBeingRead}
          spaces={duplicateSpaces ?? []}
          where={duplicating.where}
          labels={duplicateLabels}
          icon={props.icon}
          submitting={duplicateBusy}
          renderDateInput={(field) => (
            <input
              type="date"
              aria-label={field.label}
              defaultValue={field.defaultValue}
              disabled={field.disabled}
              onChange={(event) => field.onChange(event.target.value)}
              data-testid="mine-section-duplicate-shift-input"
              style={{ width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: '.84rem', color: 'var(--ink)', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: '6px', padding: '.3rem .45rem' }}
            />
          )}
          onCancel={() => setDuplicating(null)}
          onSubmit={(answers) => { void submitDuplicate(answers); }}
          testID="mine-section-duplicate"
        />
      </div>,
      document.body
    )}

    <WindowedMineList
      onHostNode={onListHostNode}
      columns={columns}
      columnMenu={columnMenu}
      sectionProps={sectionProps}
      renderSectionHead={renderSectionHead}
      renderAddRow={renderAddRow}
      columnAddPanel={
        <MineColumnAddPanel
          columns={columns}
          label={t('add_column')}
          emptyLabel={t('no_hidden_columns')}
          icon={props.icon}
          onShow={onShow}
          /*
            ⚠️ `?? null` OVER TWO OPTIONALS, AND EITHER ABSENCE DRAWS NOTHING.
            `columnsChrome` is landing on the wire in a file this batch does not
            own, so the key may not be there yet; `manageFields` inside it is
            `null` unless the reader may manage, and therefore `null` for ever
            on `/mine`, where `list.blade.php:781`'s `$canManage` is never set.
            Both absences mean the same thing to this panel — no footer row —
            which is what lets the two halves land in either order.
          */
          manageFields={page.columnsChrome?.manageFields ?? null}
          renderManageLink={renderManageFieldsLink}
          testID="mine-list-add-column"
        />
      }
      fieldCount={page.fields.length}
      textScale={textScale}
      // ⚠️ `orderGroups()` AND NOT `buildGroups()` ALONE — a section dragged
      // to a new place has moved in this reader's browser before the server
      // has answered, and the wire it was built from still says the old
      // order. The hook holds the pending order and applies it here; it is
      // identity while nothing is pending, and it drops itself the moment the
      // wire comes back agreeing (or refusing).
      groups={drawnGroups}
      vocabulary={vocabulary}
      pointerIsCoarse={coarsePointer}
      descriptionLabel={t('section_description')}
      // ⚠️ `app.js.done_section` — PRESENT IN ALL THREE LOCALES, and the
      // comment that stood here saying it was not was reading the ROOT-scope
      // copy alone (`lang/en/app.php:298`, what `list.blade.php:909`'s
      // `uk-tooltip` renders server-side). The `js` group carries its own —
      // "Completes tasks dropped here" / "Completa las tareas que se sueltan
      // aquí" / "Completa i task trascinati qui" — checked against all three
      // files on 2026-09-10, not assumed. The trap it was written against is
      // real and worth keeping in mind: a key missing from every locale
      // renders as its own name and passes every test we have.
      doneSectionTooltip={t('done_section')}
      emptyText={page.emptyText}
      empty={mineEmptyState(page, props.icon)}
      // ⚠️ NO `truncated` PROP — REVISED. `MineListView` used to gate this
      // sentence on `page.truncated` (`hasMore && cursor === null`) as well;
      // `MineScreen::truncatedNote()` already decided from `hasMore` alone
      // whether a reader is owed one, so re-narrowing it here under-reported
      // — see finding 1 / `mine-stage1-fixes.md` and `MineListView.tsx`'s own
      // docblock on `truncatedNote`.
      // ⚠️ STOOD DOWN WHILE THE CONTROL IS PRESSABLE — stage 5b, reason
      // revised stage 5c once the control got its own verb (`t('fetch_more')`,
      // below) rather than borrowing this sentence. The ADVICE this note
      // gives — "Narrow the list with a filter or a search to see the
      // rest" — is stale the moment a button already offers the rest
      // directly, and the count chip (`Mine.tsx`'s own `task_count_more`)
      // already states the number, so nothing is lost standing it down here.
      // When nothing more can be fetched (`hasMore` with no cursor — the
      // display cap, `truncated`) the control does not render and this is the
      // only copy, unchanged.
      //
      // ⚠️ `truncationNote`, THIS FILE'S OWN — G3, as settled with the user.
      // See its own docblock above for the three states and for why the
      // sentence is composed here rather than taken from `page.truncatedNote`
      // (which nothing in this host reads any more; the server key stays for
      // the Blade page, and this Tier A prop keeps its name and its
      // `mine-list-truncated` testID).
      //
      // Six hundred matching rows, two presses (258 + 258 + 84): the last
      // response is `hasMore: false, cursor: null`, and what used to surface
      // here was page 1's sentence beneath 600 fully loaded rows, telling the
      // reader to narrow a list that has nothing left to narrow.
      truncatedNote={truncationNote}
      pinnedBand={pinnedBand}
      icon={props.icon}
      renderSourceLink={renderSourceLink}
      testID="mine-list"
    />
    {page.canEdit && page.grouping.key === 'section' && (
      <View style={{ padding: 12, maxWidth: 360 }}>
        {sectionDraft === null ? <Pressable onPress={() => setSectionDraft('')} testID="mine-list-add-section"
          style={state => ({ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6.4, paddingVertical: 7.2, paddingHorizontal: 12.8, borderWidth: 1, borderStyle: 'dashed', borderRadius: 9, borderColor: state.hovered ? tokens.accent : tokens['line-strong'], backgroundColor: state.hovered ? tokens['accent-tint'] : 'transparent' })}>
          <Text aria-hidden style={{ color: tokens.muted }}>{props.icon('fas fa-plus')}</Text>
          <Text style={{ fontFamily: tokens['font-sans'], fontSize: 12.32, fontWeight: 700, color: tokens.muted }}>{t('add_section')}</Text>
        </Pressable> : <MineBoardComposer value={sectionDraft} busy={sectionBusy} placeholder={t('new_section')}
          onChange={setSectionDraft} onSubmit={(name) => { void createSection(name); }} onClose={() => setSectionDraft(null)} kind="section" testID="mine-list-section-composer" />}
      </View>
    )}
    {(fetch.canFetchMore || fetch.loading) && (
      <View style={{ padding: 12 }}>
        {/*
          * ⚠️ `t('fetch_more')`, THE PAGER'S OWN VERB — stage 5c. It used to
          * borrow `page.truncatedNote` (`MineScreen::truncatedNote()`'s
          * sentence) for the good reason that a key absent from the locales
          * renders as its own name on a live page; that borrowed sentence
          * went stale on this control instead, because it is `MineScreen`
          * CHROME, deliberately absent from `MineWire::fetchMoreOnly()`, so it
          * kept page 1's count for the life of the page — "Showing the first
          * 257 tasks" beside 515 rows, after one append. `lang/en/app.php`'s
          * own comment beside `fetch_more` has the full reasoning, including
          * why this is a NEW key rather than one of the `js` group's existing
          * disclosure verbs. `loading` is a real `js` key in all three
          * locales, same as before.
          */}
        <Pressable onPress={fetch.fetchMore} disabled={fetch.loading} testID="mine-list-fetch-more"
          style={state => ({ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6.4, paddingVertical: 7.2, paddingHorizontal: 12.8, borderWidth: 1, borderRadius: 9, borderColor: state.hovered && !fetch.loading ? tokens.accent : tokens['line-strong'], backgroundColor: state.hovered && !fetch.loading ? tokens['accent-tint'] : 'transparent', opacity: fetch.loading ? 0.6 : 1 })}>
          <Text aria-hidden style={{ color: tokens.muted }}>{props.icon(fetch.loading ? 'fas fa-spinner' : 'fas fa-chevron-down')}</Text>
          <Text style={{ fontFamily: tokens['font-sans'], fontSize: 12.32, fontWeight: 700, color: tokens.muted, lineHeight: 12.32 * 1.5 }}>
            {fetch.loading ? t('loading') : t('fetch_more')}
          </Text>
        </Pressable>
      </View>
    )}
    </>
  );

  // ⚠️ ONE PANEL FOR THE WHOLE LIST, MOUNTED HERE RATHER THAN IN `Mine.tsx` —
  // moved on review, 2026-09-10. The screen above has the chrome but not the
  // rows; `SchedulePickerHost.onSaved` carries `repeats`, whose own docblock
  // says it is "NOT DECORATION", and a provider mounted a level up had nowhere
  // to put it. Every `MineDateCell` under this opens THIS one through
  // `useSchedulePicker()`.
  if (page.schedule === undefined) return list;

  return (
    <SchedulePickerHost
      chrome={page.schedule}
      glyphs={SCHEDULE_GLYPHS}
      today={page.schedule.today}
      onSaved={afterPanelSave}
    >
      {list}
    </SchedulePickerHost>
  );
}
