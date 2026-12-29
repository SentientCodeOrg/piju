/**
 * `/mine`'s filter picker — the Tier B host for `MineFilterPanel.tsx` (Tier
 * A). Owns the wrapper `<div>` (`data-picker-anchor="tasks-filters-btn"` now
 * — see `SortPicker.tsx`'s own top docblock on the toolbar-popovers plan's
 * decision A, step 2), the delegated anchor listener (`usePickerLinks`,
 * §2.0a), and every
 * decision that needs `MineFilters`/the board's own vocabularies — which of
 * the eleven dimensions this board even has, which are drawn, covered by a
 * lit quick chip, or manually revealed, and the one URL every change (a
 * select, a checkbox, the custom-field trio, a ✕) is built into and visited
 * with.
 *
 * ⚠️ THE PROP SHAPE IS NARROW, NOT `page={props}` — following
 * `SavedViewsPicker.tsx`/`SortPicker.tsx`/`GroupPicker.tsx`'s own
 * already-landed precedent, each already narrower than the build plan's own
 * "page={props}" sketch. This picker needs `filters` plus the board's
 * vocabularies plus the five values every change must carry forward
 * (`view`/`scope`/`sort`/`grouping`/`calendar`) plus the three `toolbarChrome`
 * fields it actually reads (`quickChips`, `filtersClearHref`, `labels`) — so
 * the lead's assembly step is a plain destructure off `props`, not a whole
 * screen object.
 *
 * ⚠️ THE FORTY-EIGHT-WORD GAP THIS FILE'S OWN DOCBLOCK USED TO DESCRIBE IS
 * CLOSED — `MineScreen::toolbarChrome()['labels']` (`props.ts`'s
 * `MineToolbarLabels`) now resolves every root-scope caption/option word
 * server-side, landed in `6c04441d`. Read through `toolbarLabels` below,
 * never through a bare-string constant. ⚠️ NOT NAMED `labels` — this file
 * already has a `labels` prop, `readonly MineLabelOption[]` (the board's own
 * label DEFINITIONS, for the label-filter dropdown); the fix-round contract
 * that asked for a prop literally called `labels: MineToolbarLabels` would
 * have collided with it (a duplicate interface member, or a silent shadow of
 * the array by the captions object — either way the label filter breaks).
 * `toolbarLabels` is the same object under a name that does not collide.
 *
 * The handful this file still asks the translator for DIRECTLY — `t('assignee')`,
 * `t('priority')`, `t('labels')` (plural, the label-filter's own caption),
 * `t('filter')`, `t('hide_completed')`, `t('assigned_to_me')`,
 * `t('unassigned')` — stay direct calls: each is a real `js`-group key
 * (verified against `lang/en/app.php` line by line, not assumed), so `t()`
 * resolves them exactly as `SortPicker.tsx` resolves its own three.
 *
 * ⚠️ THE TRIGGER'S OWN "N filters" IS THE SERVER'S WORD, NOT `tChoice`'S.
 * It used to be `tChoice('filters_count', count)`, and `filters_count` is
 * root-scope only (outside the `js` group `php artisan lang:js` projects), so
 * that call answered with the bare string `filters_count` — on the trigger's
 * VISIBLE label (`filters.blade.php:290`) and its tooltip (`:284`), the
 * moment anything was filtered. The batch that found it could not close it:
 * the fix is a field on `MineToolbarChrome` and a value from `MineScreen
 * ::toolbarChrome()`, neither of them one of its four files. Closed as
 * `filtersCountLabel`, the way `sortsCountLabel` closed the identical miss
 * for `SortPicker.tsx`.
 *
 * ⚠️ `count` BELOW STILL DECIDES `isOn`, AND MUST KEEP AGREEING WITH THE
 * SERVER'S. Both subtract the workspace when one is set — Blade gates that
 * subtraction on `$filterWorkspaceField`, and `my-tasks.blade.php:316` passes
 * `false` for this page. If the two ever part, the trigger will say one
 * number and light for another.
 */

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { router } from '@inertiajs/react';

import {
  MineFilterPanel,
  type MineFilterGroup,
  type MineFilterOption,
  type MineFilterQuickChip,
  type MineFilterSelectField,
  type MineFilterToggleField,
  type MineFilterTrioField,
} from '@piju/ui/components/app/mine/MineFilterPanel';
import { HoistedPanel } from '../task/HoistedPanel';
import { t } from '../../t';
import { mineFilterKeeps } from './mineFilterKeeps';
import { mineSurfaceOf } from './minePlacement';
import { mineFilterQuery } from './mineFilterQuery';
import { usePickerLinks } from './usePickerLinks';
import type {
  MineAssignableOption,
  MineCalendarWindow,
  MineFieldDefinition,
  MineFilters,
  MineGrouping,
  MineLabelOption,
  MineProps,
  MineScope,
  MineSort,
  MineSpaceListItem,
  MineToolbarLabels,
  MineView,
  MineWorkspaces,
} from './props';

/** `App\Services\SpaceFilters::MAX_FIELD_VALUE`. */
const MAX_FIELD_VALUE = 190;

/** `App\Services\SpaceFilters::FIELD_ANSWERED` / `FIELD_EMPTY`. */
const FIELD_ANSWERED = 'set';
const FIELD_EMPTY = 'none';

/**
 * `SpaceFilters::activeCount()`, ported: `count(array_filter([…], value !==
 * null))` over the twelve dimensions that count (the custom field counts
 * once, never twice for its own value).
 */
function activeCount(f: MineFilters): number {
  return [f.assignee, f.creator, f.priority, f.kind, f.label, f.hideDone && !f.hideDoneByDefault ? 'x' : null, f.pinned ? 'x' : null, f.held ? 'x' : null, f.due, f.created, f.modified, f.completed, f.space, f.workspace, f.field].filter(
    (value) => value !== null
  ).length;
}

/** `SpaceFilters::toArray()`, ported — the names, in that method's own order. */
function filtersToParams(f: MineFilters): Record<string, string | null> {
  return {
    assignee: f.assignee,
    creator: f.creator,
    priority: f.priority,
    kind: f.kind,
    label: f.label,
    q: f.search,
    done: f.hideDone === (f.hideDoneByDefault === true) ? null : f.hideDone ? 'hide' : 'show',
    due: f.due,
    created: f.created,
    modified: f.modified,
    completed: f.completed,
    space: f.space === null ? null : String(f.space),
    workspace: f.workspace === null ? null : String(f.workspace),
    field: f.field === null ? null : String(f.field),
    fvop: f.fieldOp,
    fv: f.fieldValue,
    // The two flag filters ride along, or changing any other filter would drop a "Pinned" / "Snoozed & someday" view.
    pinned: f.pinned ? 'only' : null,
    held: f.held ? 'only' : null,
  };
}

/**
 * `filter-apply.js`'s own `stateOf()` trio rule, ported: the custom field
 * counts as a filter only with an id AND (a condition or a value). Applied
 * to whatever the next state would be, right before it becomes a URL — so a
 * field picked with nothing else yet never rides along as a stray `?field=`
 * with no question attached to it.
 *
 * ⚠️ THE MISSING ARM, STAGE 6 FIX ROUND — verified against `filter-apply.js`'s
 * own `stateOf()` (`if (!named.field || (!named.fvop && !named.fv))`): the
 * FIRST draft of this port only cleared the trio when `field` was SET and
 * both the others were not — never when `field` itself was the one cleared
 * while `fvop`/`fv` still lingered. Reachable from `mkTrio().field.onChange`:
 * a complete trio (`field: '5', fv: 'Blocked'`) whose FIELD select is put
 * back to "Any field" calls `commitTrio({field: null, op: null, value:
 * 'Blocked'})`, and `wasComplete` alone is enough for `commitTrio` to call
 * `applyFilters({field: null, fvop: null, fv: 'Blocked'})` — the old
 * one-arm guard left `fv=Blocked` riding the URL with no `field` naming what
 * it answers.
 */
function withTrioRule(params: Record<string, string | null>): Record<string, string | null> {
  if (params.field === null || (params.fvop === null && params.fv === null)) {
    return { ...params, field: null, fvop: null, fv: null };
  }

  return params;
}

/** `MineWire`'s own rule for every dictionary on this wire: "shaped like a map, ships as an array when empty." Ported unchanged from `ListHost.tsx`'s own `dictGet()` — same rule, same trap. */
function dictGet<T>(dict: Record<string, T> | readonly unknown[], key: number | string): T | undefined {
  if (Array.isArray(dict)) return undefined;

  return (dict as Record<string, T>)[String(key)];
}

const PRIORITIES = ['urgent', 'high', 'medium', 'low'] as const;
const KINDS = ['task', 'milestone', 'approval'] as const;

function windowOptions(anyLabel: string, windows: ReadonlyArray<readonly [string, string]>): MineFilterOption[] {
  return [{ value: '', label: anyLabel }, ...windows.map(([value, label]) => ({ value, label }))];
}

/**
 * `filter-people.blade.php:44-58`'s three non-person rows, ported with their
 * own glyphs — STAGE 6 FIX ROUND: this port drew bare text where Blade draws
 * `<option data-icon="…">`. "Any" and "…me" (absent a face — `me ===
 * undefined`) are the SAME two glyphs on both the assignee and the creator
 * picker (`fas fa-users`/`fas fa-user`, `filter-people.blade.php:48,54`);
 * "Nobody" differs per column and is the caller's own `nobodyIcon`
 * (`far fa-circle-user` for assignee, `far fa-circle-question` for creator —
 * `filters.blade.php:555,580`). Matched verbatim, never picked on meaning.
 */
function personOptions(
  anyLabel: string,
  mineLabel: string,
  nobodyLabel: string,
  nobodyIcon: string,
  me: { initials: string; avatar: string | null } | undefined
): MineFilterOption[] {
  return [
    { value: '', label: anyLabel, glyph: 'fas fa-users' },
    { value: 'me', label: mineLabel, avatarUrl: me?.avatar ?? null, initials: me?.initials ?? null, glyph: me === undefined ? 'fas fa-user' : undefined },
    { value: 'none', label: nobodyLabel, glyph: nobodyIcon },
  ];
}

function labelOptions(labels: readonly MineLabelOption[], anyLabel: string, unlabelledLabel: string): MineFilterOption[] {
  return [
    { value: '', label: anyLabel },
    { value: 'none', label: unlabelledLabel },
    ...labels.map((label) => ({ value: String(label.id), label: label.name, color: label.color })),
  ];
}

/**
 * `$filterSpaceGroups`/`$filterSpacesLoose` (`filters.blade.php:105-137`),
 * flattened — `MineInlinePicker.MineOption` has no `<optgroup>` concept, so
 * the workspace name that would have headed a group is folded into the
 * option's own label instead when there is more than one workspace to
 * disambiguate. Order preserved: `spaces` arrives already in the page's own
 * order and is not re-sorted here.
 */
function spaceOptions(spaces: readonly MineSpaceListItem[], workspaces: MineWorkspaces, anyLabel: string): MineFilterOption[] {
  const grouped = !Array.isArray(workspaces) && Object.keys(workspaces).length > 1;

  return [
    { value: '', label: anyLabel },
    ...spaces.map((space) => {
      const workspaceName = grouped && space.tenant_id !== null ? dictGet<string>(workspaces, space.tenant_id) : undefined;

      return { value: String(space.id), label: workspaceName === undefined ? space.name : `${workspaceName} — ${space.name}` };
    }),
  ];
}

function fieldOptions(fields: readonly MineFieldDefinition[], anyLabel: string): MineFilterOption[] {
  return [{ value: '', label: anyLabel }, ...fields.map((field) => ({ value: String(field.id), label: field.name }))];
}

/**
 * `$quickChips[*]['covers']`/`['sole']` (`filters.blade.php:224-278`) —
 * restated here because the wire (`toolbarChrome.quickChips`) carries only
 * `{key, icon, label, href, isOn}`, never the covers/sole metadata Blade's
 * own array literal keeps beside it. Four fixed chips, a fixed product
 * decision either way — this is the SAME kind of one-place statement Blade's
 * own array is, not a second copy of a rule that could drift, because the
 * thing that COULD drift (whether a chip is ON) is read off the wire's own
 * `isOn`, never recomputed here.
 */
const QUICK_CHIP_COVERS: Record<string, { dimension: string; sole?: true }> = {
  incomplete: { dimension: 'done', sole: true },
  completed: { dimension: 'completed' },
  // Only a space sends this chip (`MineScreen`'s `$base === '/mine'` gate).
  mine: { dimension: 'assignee' },
  overdue: { dimension: 'due' },
  'due-week': { dimension: 'due' },
};

export interface FilterPickerProps {
  filters: MineFilters;
  labels: readonly MineLabelOption[];
  spaces: readonly MineSpaceListItem[];
  workspaces: MineWorkspaces;
  /** Absent on a page that spans boards — `filters.blade.php`'s own `$fields` docblock. Empty here means "draw no custom-field trio". */
  fields: readonly MineFieldDefinition[];
  assignable: readonly MineAssignableOption[];
  view: MineView;
  scope: MineScope;
  sort: MineSort;
  grouping: MineGrouping;
  /**
   * The calendar's own window, present ONLY on the calendar view.
   *
   * ⚠️ OPTIONAL, AND THE FIRST DRAFT OF THIS LINE SAID OTHERWISE. It claimed
   * "always present regardless of view (`props.ts:1494`)" — but `:1494` sits
   * inside `MineCalendarProps`, not `MineCommonProps`, so `page.calendar`
   * does not exist on list, board or timeline at all and a required prop here
   * could not be satisfied at assembly. Read only when `view === 'calendar'`
   * (`mineFilterKeeps` guards on exactly that), so a filter, sort or group
   * change made while reading the calendar keeps its window — §10.2, and
   * `my-tasks.blade.php:110-118` records Blade fixing the same defect once.
   */
  calendar?: MineCalendarWindow;
  quickChips: readonly MineFilterQuickChip[];
  filtersClearHref: string;
  /**
   * THE PAGE'S OWN BASE PATH — `AppScreenProps.url`, which
   * `RendersAppScreen::appScreen()` sets to `$request->getPathInfo()`: the PATH
   * ALONE (no query string) and specifically the path the reader arrived by.
   *
   * ⚠️ IT USED TO BE THE LITERAL `'/mine'`, AND THAT IS A PARITY LOSS THE
   * MOMENT `/spaces/{space}` DRAWS THIS PANEL. Every control here rebuilds the
   * WHOLE view state onto one URL and visits it (`applyFilters()` below); built
   * onto `/mine`, a filter change made on a board would navigate the reader off
   * the board and onto My tasks. Blade never had the bug — `space.blade.php:
   * 411-413` passes `$spaceUrl` where `my-tasks.blade.php:307-309` passes the
   * literal — and `filtersClearHref` beside this prop is already built
   * server-side from the same base (`MineScreen::toolbarChrome()`'s own
   * `$base`), so this closes the one half that was still client-built.
   *
   * ⚠️ AND "THE PATH THE READER ARRIVED BY" IS THE POINT, not a canonical
   * board address. A board answers at `/spaces/13` and `/spaces/13-marketing`
   * alike; `getPathInfo()` keeps whichever one is in the address bar, so a
   * filter press does not silently rewrite it. The canonical address is a
   * different question with a different answer (`space_path($space)`,
   * server-side) and belongs to copy-link and the settings gear, not here.
   */
  basePath: string;
  /** `toolbarChrome.labels` — see this file's own top docblock on why this is not called `labels`. */
  toolbarLabels: MineToolbarLabels;
  /**
   * `toolbarChrome.filtersCountLabel` — the trigger's "N filters", already
   * resolved against THIS response's own count. See this file's own top
   * docblock on why it is not `tChoice('filters_count', count)`.
   */
  filtersCountLabel: string;
  icon: (glyph: string) => React.ReactNode;
}

/** Blade pools every select definition's choices; free-text definitions add none. */
function suggestionChoices(fields: readonly MineFieldDefinition[]): string[] {
  return fields.flatMap((field) => {
    if (field.type !== 'select' || field.options === null) return [];
    let parsed: unknown;
    try { parsed = JSON.parse(field.options); } catch { return []; }
    if (!Array.isArray(parsed)) return [];
    const labels = parsed.map((choice: unknown) => {
      const value = typeof choice === 'object' && choice !== null && 'label' in choice ? choice.label : choice;
      if (typeof value === 'boolean') return value ? '1' : '';
      return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    }).filter((label) => label !== '');
    return [...new Set(labels)];
  });
}

export function FilterPicker(props: FilterPickerProps): React.ReactElement {
  const choicesId = useId();
  const { filters, labels, spaces, workspaces, fields, assignable, view, scope, sort, grouping, calendar, quickChips, filtersClearHref, basePath, toolbarLabels, icon } = props;
  const pickerLinks = usePickerLinks();
  // ⚠️ `usePickerLinks` RETURNS A REF CALLBACK, NOT A `useRef` OBJECT —
  // `usePickerLinks.ts`'s own top docblock, "STAGE 6 FIX ROUND": a plain ref
  // object cannot survive `GroupPicker`'s wrapper unmounting and
  // remounting, so there is no `.current` to read here directly. `rootRef`
  // is this file's own second ref on the SAME node, composed alongside the
  // anchor-delegation callback, purely so the focus effect below has a DOM
  // handle to query.
  const rootRef = useRef<HTMLDivElement | null>(null);
  const wrapper = (node: HTMLDivElement | null): void => {
    rootRef.current = node;
    pickerLinks(node);
  };

  // Whether this reader is pointing with a finger — `MineFilterPanel.tsx`'s
  // own `pointerIsCoarse`, the signal its `drop` ✕ needs since an inline
  // `opacity: 0` beats `app.css`'s own `@media (pointer: coarse)` escape.
  // Asked once, not per render, the same call `ListHost.tsx`'s own
  // `coarsePointer` makes for the identical reason (`matchMedia` is a layout
  // question, and nobody's grip needs to move mid-gesture).
  const [coarsePointer] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  );

  // ── Step 9 (toolbar-popovers plan): Filter is the one panel with a scroll
  // box AND floating children — the Add-filter menu and every field's own
  // inline listbox. `HoistedPanel` (Tier B) portals each one to `<body>` so
  // `overflow-y: auto` below never clips them. See `MineFilterPanel.tsx`'s
  // own `renderFloating` docblock.
  //
  // ⚠️ `data-mine-floating` IS THIS FILE'S OWN MARKER, NOT `HoistedPanel`'s
  // `data-popover-open` — review round. `data-popover-open` is shared with
  // the task panel's own popovers (`drawerHost.ts`'s `triggerOfOpenPopover`
  // and outside-press guard), so `useMinePickerEscape.ts`'s
  // `insideAnyPicker` treating THAT marker as "inside a picker" also
  // exempted every task-panel popover from the toolbar's outside-press
  // close — too broad. This inner marker is scoped to exactly what this
  // file hoists.
  const hoistFloating = useCallback(
    (node: React.ReactNode) => (
      <HoistedPanel>
        <div data-mine-floating>{node}</div>
      </HoistedPanel>
    ),
    []
  );

  // ── Manually revealed dimensions — "+ Add filter" pressed on one that is
  // not currently drawn. Local, ephemeral UI state: nothing here is on the
  // wire, and it needs none — see `MineFilterPanel.tsx`'s own top docblock on
  // why an Inertia `preserveState` visit never remounts this component, so
  // it survives exactly as long as vanilla's own DOM attribute did.
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());

  function reveal(dimension: string): void {
    setRevealed((was) => {
      const next = new Set(was);

      next.add(dimension);

      return next;
    });
  }

  function unreveal(dimension: string): void {
    setRevealed((was) => {
      if (!was.has(dimension)) return was;

      const next = new Set(was);

      next.delete(dimension);

      return next;
    });
  }

  // ── The custom-field trio's own uncommitted state — §5 defect 1's own
  // "one field at a time" trio rule needs to know whether picking a field
  // ALONE (no condition, no value yet) is a real change or not, and the only
  // thing that can answer that is what was chosen a moment ago, which
  // `filters.field/fieldOp/fieldValue` cannot say once the trio is
  // incomplete — those three are the LAST SUBMITTED state, wiped back to
  // null by `withTrioRule` the moment only one of the three is set.
  const [pendingTrio, setPendingTrio] = useState<{ field: string | null; op: string | null; value: string | null }>({
    field: filters.field === null ? null : String(filters.field),
    op: filters.fieldOp,
    value: filters.fieldValue,
  });
  const [trioResetGen, setTrioResetGen] = useState(0);
  const pendingTrioText = useRef(filters.fieldValue ?? '');

  useEffect(() => {
    setPendingTrio({ field: filters.field === null ? null : String(filters.field), op: filters.fieldOp, value: filters.fieldValue });
    pendingTrioText.current = filters.fieldValue ?? '';
    setTrioResetGen((gen) => gen + 1);
    // Only the server-resolved trio, never `pendingTrio` itself — this
    // effect exists to catch the SERVER speaking, not to react to its own
    // writes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.field, filters.fieldOp, filters.fieldValue]);

  function trioComplete(candidate: { field: string | null; op: string | null; value: string | null }): boolean {
    return candidate.field !== null && (candidate.op !== null || candidate.value !== null);
  }

  function visit(url: string): void {
    router.visit(url, { preserveState: true, preserveScroll: true });
  }

  /**
   * The one function every control in this panel changes state through —
   * `ViewState::query()`'s own rule, called rather than restated (§2.0a's
   * ruling on `usePickerLinks`, the identical reasoning applied to the
   * panel's non-link controls, which have no href to delegate through).
   */
  function applyFilters(overrides: Record<string, string | null>): void {
    const current = withTrioRule(filtersToParams(filters));
    const next = withTrioRule({ ...current, ...overrides });

    // `filter-apply.js`'s own `stateOf(pairs()) === asked` guard, ported: a
    // ✕ pressed over a field nobody had filled in, or a trio edit the trio
    // rule above already cancelled out, asks the server for a page it is
    // already showing. Compared as the FIFTEEN params alone — `mineFilterKeeps`
    // is unaffected by anything this function changes, so it cannot be part
    // of what makes two states differ here.
    if (JSON.stringify(current) === JSON.stringify(next)) return;

    // ⚠️ `mineFilterKeeps` READS A `MineProps`-SHAPED PAGE — STAGE 6 FIX
    // ROUND, §10.2. This file's own local `keeps()` dropped the calendar
    // window entirely (never read `page.calendar` at all), reproducing the
    // identical defect Blade fixed once already (`my-tasks.blade.php:110-118`).
    // `mineFilterKeeps.ts` is B0's hoisted, correct gatherer; this narrow
    // prop shape (§ this file's own top docblock — no `page={props}`) does
    // not carry a real `MineProps`, so the cast is the same one
    // `mineFilterKeeps.test.ts`'s own `page()` fixture uses for the identical
    // reason: only the six fields the function ever reads are real.
    const page = { view, scope, sort, grouping, filters, calendar } as unknown as MineProps;
    // See `basePath`: the page's own path, never the `/mine` literal this line
    // used to carry.
    const url = mineFilterQuery(basePath, { ...mineFilterKeeps(page), ...next });

    visit(url);
  }

  function commitTrio(next: { field: string | null; op: string | null; value: string | null }): void {
    const wasComplete = trioComplete(pendingTrio);
    const nowComplete = trioComplete(next);

    setPendingTrio(next);

    // Picking a field alone (nothing else chosen yet) is not a change the
    // server can do anything with — `filter-apply.js`'s own reasoning for
    // its trio guard, ported: asking for it would reload the page to answer
    // exactly the question it is already answering.
    if (wasComplete || nowComplete) {
      applyFilters({ field: next.field, fvop: next.op, fv: next.value });
    }
  }

  // ── Which fact a lit quick chip already states — `$filterCovered`/`$filterSole`.
  const covered: Record<string, boolean> = {};
  const sole: Record<string, boolean> = {};

  for (const chip of quickChips) {
    const cover = QUICK_CHIP_COVERS[chip.key];

    if (cover !== undefined && chip.isOn) {
      covered[cover.dimension] = true;

      if (cover.sole === true) sole[cover.dimension] = true;
    }
  }

  // ── `$filterShown` — has a real value, whether or not a chip also covers it.
  const shown: Record<string, boolean> = {
    assignee: filters.assignee !== null,
    creator: filters.creator !== null,
    priority: filters.priority !== null,
    kind: filters.kind !== null,
    label: filters.label !== null,
    done: filters.hideDone && !filters.hideDoneByDefault,
    field: filters.field !== null,
    due: filters.due !== null,
    created: filters.created !== null,
    modified: filters.modified !== null,
    completed: filters.completed !== null,
    space: filters.space !== null,
  };

  function drawn(dimension: string): boolean {
    return (shown[dimension] && !covered[dimension]) || revealed.has(dimension);
  }

  function offered(dimension: string): boolean {
    return !drawn(dimension) && !(covered[dimension] === true && sole[dimension] === true);
  }

  function onRemove(dimension: string, extra: Record<string, string | null> = {}): () => void {
    return () => {
      unreveal(dimension);
      applyFilters({ [dimension]: null, ...extra });
    };
  }

  function onReveal(dimension: string): () => void {
    return () => reveal(dimension);
  }

  function mkSelect(dimension: string, caption: string, offerIcon: string, value: string, options: MineFilterOption[]): MineFilterSelectField {
    return {
      kind: 'select',
      dimension,
      caption,
      offerIcon,
      value,
      options,
      drawn: drawn(dimension),
      offered: offered(dimension),
      onChange: (next) => applyFilters({ [dimension]: next === '' ? null : next }),
      onRemove: onRemove(dimension),
      onReveal: onReveal(dimension),
    };
  }

  function mkToggle(dimension: string, caption: string, offerIcon: string, checked: boolean, toggleLabel: string): MineFilterToggleField {
    return {
      kind: 'toggle',
      dimension,
      caption,
      offerIcon,
      checked,
      toggleLabel,
      drawn: drawn(dimension),
      offered: offered(dimension),
      onChange: (next) => applyFilters({ [dimension]: next === (filters.hideDoneByDefault === true) ? null : next ? 'hide' : 'show' }),
      onRemove: onRemove(dimension),
      onReveal: onReveal(dimension),
    };
  }

  function mkTrio(): MineFilterTrioField {
    const fieldValue = pendingTrio.field ?? '';
    const opValue = pendingTrio.op ?? '';
    const valueDisabled = pendingTrio.op !== null;

    return {
      kind: 'trio',
      dimension: 'field',
      caption: toolbarLabels.customField,
      offerIcon: 'fas fa-list-check',
      drawn: drawn('field'),
      offered: offered('field'),
      onRemove: onRemove('field', { fvop: null, fv: null }),
      onReveal: onReveal('field'),
      field: {
        value: fieldValue,
        options: fieldOptions(fields, toolbarLabels.anyField),
        accessibilityLabel: toolbarLabels.customField,
        onChange: (next) => commitTrio({ field: next === '' ? null : next, op: pendingTrio.op, value: pendingTrio.value }),
      },
      condition: {
        value: opValue,
        options: [
          { value: '', label: toolbarLabels.fieldMatches },
          { value: FIELD_ANSWERED, label: toolbarLabels.fieldAnyAnswer },
          { value: FIELD_EMPTY, label: toolbarLabels.fieldNoAnswer },
        ],
        accessibilityLabel: toolbarLabels.fieldCondition,
        caption: toolbarLabels.fieldCondition,
        onChange: (next) => {
          const op = next === '' ? null : next;

          pendingTrioText.current = op === null ? pendingTrioText.current : '';
          commitTrio({ field: pendingTrio.field, op, value: op === null ? pendingTrio.value : null });
        },
      },
      value: {
        text: pendingTrio.value ?? '',
        accessibilityLabel: toolbarLabels.fieldValue,
        placeholder: toolbarLabels.fieldValuePlaceholder,
        caption: toolbarLabels.fieldValue,
        disabled: valueDisabled,
        maxLength: MAX_FIELD_VALUE,
        onChangeText: (next) => {
          pendingTrioText.current = next;
        },
        onCommit: () => {
          const value = pendingTrioText.current;

          commitTrio({ field: pendingTrio.field, op: null, value: value === '' ? null : value });
        },
        resetToken: trioResetGen,
      },
    };
  }

  const me = assignable[0];

  const groups: MineFilterGroup[] = [
    {
      key: 'who',
      fields: [
        // A space keeps its assignee filter; `/mine` has none (ed812ad8 took it
        // from every page, `4a2aa310` put the chip back on spaces only).
        ...(mineSurfaceOf(basePath) === 'board' ? [mkSelect(
          'assignee',
          t('assignee'),
          'fas fa-user',
          filters.assignee ?? '',
          // `others` = assigned, and not to me (`SpaceFilters::OTHERS`), the "Waiting on others" preset's
          // half.
          (([any, mine, nobody]) => [any, mine, { value: 'others', label: t('assigned_to_others'), glyph: 'fas fa-user-group' }, nobody])(
            personOptions(toolbarLabels.anyAssignee, t('assigned_to_me'), t('unassigned'), 'far fa-circle-user', me)
          )
        )] : []),
        mkSelect(
          'creator',
          toolbarLabels.createdBy,
          'fas fa-user-pen',
          filters.creator ?? '',
          personOptions(toolbarLabels.anyCreator, toolbarLabels.createdByMe, toolbarLabels.creatorUnknown, 'far fa-circle-question', me)
        ),
      ],
    },
    {
      key: 'what',
      fields: [
        mkSelect('priority', t('priority'), 'fas fa-circle-half-stroke', filters.priority ?? '', [
          { value: '', label: toolbarLabels.anyPriority },
          ...PRIORITIES.map((priority) => ({ value: priority, label: t(`priority_${priority}`) })),
        ]),
        mkSelect('kind', t('task_kind'), 'fas fa-shapes', filters.kind ?? '', [
          { value: '', label: t('any_kind') },
          ...KINDS.map((kind) => ({ value: kind, label: t(`type_${kind}`) })),
        ]),
        ...(labels.length > 0 ? [mkSelect('label', t('labels'), 'fas fa-tag', filters.label ?? '', labelOptions(labels, toolbarLabels.anyLabel, toolbarLabels.unlabelled))] : []),
        mkToggle('done', toolbarLabels.completionStatus, 'fas fa-circle-check', filters.hideDone, t('hide_completed')),
        ...(fields.length > 0 ? [mkTrio()] : []),
      ],
    },
    {
      key: 'when',
      fields: [
        mkSelect('due', toolbarLabels.filterDue, 'fas fa-calendar-day', filters.due ?? '', windowOptions(toolbarLabels.anyDue, [
          ['overdue', toolbarLabels.windowOverdue],
          ['today', toolbarLabels.windowToday],
          ['week', toolbarLabels.windowNextWeek],
          ['month', toolbarLabels.windowNextMonth],
          ['set', toolbarLabels.windowDated],
          ['none', toolbarLabels.windowUndated],
        ])),
        mkSelect('created', toolbarLabels.createdOn, 'fas fa-calendar-plus', filters.created ?? '', windowOptions(toolbarLabels.anyTime, [
          ['today', toolbarLabels.windowToday],
          ['week', toolbarLabels.windowLastWeek],
          ['month', toolbarLabels.windowLastMonth],
        ])),
        mkSelect('modified', toolbarLabels.modifiedOn, 'fas fa-clock-rotate-left', filters.modified ?? '', windowOptions(toolbarLabels.anyTime, [
          ['today', toolbarLabels.windowToday],
          ['week', toolbarLabels.windowLastWeek],
          ['month', toolbarLabels.windowLastMonth],
        ])),
        mkSelect('completed', toolbarLabels.completedOn, 'fas fa-calendar-check', filters.completed ?? '', windowOptions(toolbarLabels.anyTime, [
          ['today', toolbarLabels.windowToday],
          ['week', toolbarLabels.windowLastWeek],
          ['month', toolbarLabels.windowLastMonth],
          ['set', toolbarLabels.windowFinished],
          ['none', toolbarLabels.windowUnfinished],
        ])),
      ],
    },
    ...(spaces.length > 0
      ? [
          {
            key: 'where',
            fields: [mkSelect('space', toolbarLabels.space, 'fas fa-table-columns', filters.space === null ? '' : String(filters.space), spaceOptions(spaces, workspaces, toolbarLabels.anySpace))],
          },
        ]
      : []),
  ];

  // ── Two lost focus moves, restored — `filter-add.js:198-202,230`. This
  // effect owns BOTH because a Tier B `document`-free query is the only way
  // to reach either target: `MineInlinePicker.tsx` (Tier A, not one of this
  // batch's four files) exposes no ref/imperative focus API for its own
  // trigger — its only internal `ref` is the search box, private to that
  // file — and Tier A itself may never call `document.` at all
  // (`TierAStaysPortableTest`). Scoped to `rootRef.current` (the same node
  // `usePickerLinks` delegates from, per §2.0a) and keyed on real ARIA
  // roles, never a `data-testid` — `role="combobox"` (`MineInlinePicker
  // .tsx:717`) and the native `role="switch"` under `Switch`
  // (`primitives.tsx:1137-1138`) are rendered in every environment, not
  // only under test.
  const drawnDimensionsRef = useRef<ReadonlySet<string> | null>(null);

  useEffect(() => {
    const currentlyDrawn = new Set(groups.flatMap((g) => g.fields).filter((f) => f.drawn).map((f) => f.dimension));
    const previouslyDrawn = drawnDimensionsRef.current;
    const root = rootRef.current;

    if (previouslyDrawn !== null && root !== null) {
      for (const dimension of currentlyDrawn) {
        if (!previouslyDrawn.has(dimension)) {
          // filter-add.js:195-202 — "the caret lands in what was just added."
          root
            .querySelector<HTMLElement>(`[data-filter-field="${dimension}"] [role="combobox"], [data-filter-field="${dimension}"] [role="switch"]`)
            ?.focus();
        }
      }

      for (const dimension of previouslyDrawn) {
        if (!currentlyDrawn.has(dimension)) {
          // filter-add.js:230 — the ✕ hands focus to "+ Add filter".
          root.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.focus();
        }
      }
    }

    drawnDimensionsRef.current = currentlyDrawn;
  });

  // ⚠️ THE PANEL'S OWN COUNT SUBTRACTS THE WORKSPACE — `/mine` never draws
  // that dimension (`my-tasks.blade.php` passes `filterWorkspaceField =>
  // false`; see the plan's own "What I would NOT build"), so a workspace
  // narrowed from the rail's own pill row must not read as "1 filter" on a
  // panel with no field set for it.
  const count = activeCount(filters) - (filters.workspace !== null ? 1 : 0);
  const isOn = count > 0;
  const label = count === 0 ? t('filter') : props.filtersCountLabel;

  return (
    <div ref={wrapper} className="tasks-picker tasks-filter-menu" data-picker-anchor="tasks-filters-btn" onFocusCapture={(event) => {
      // The portable input cannot name HTML's list attribute. Attach it before
      // the browser handles focus, including when the panel has just reopened.
      if (event.target instanceof HTMLInputElement && event.target.hasAttribute('data-field-value')) {
        event.target.setAttribute('list', choicesId);
      }
    }}>
      <datalist id={choicesId}>
        {suggestionChoices(fields).map((choice, index) => <option key={index} value={choice} />)}
      </datalist>
      <MineFilterPanel
        label={label}
        isOn={isOn}
        clearHref={isOn ? filtersClearHref : null}
        clearLabel={toolbarLabels.clearFilters}
        panelTitle={t('filter')}
        closeLabel={t('close_panel')}
        quickFiltersLabel={toolbarLabels.quickFilters}
        quickChips={quickChips}
        quickOnLabel={toolbarLabels.quickOn}
        groups={groups}
        addFilterLabel={toolbarLabels.addFilter}
        noMoreFiltersLabel={toolbarLabels.noMoreFilters}
        removeLabel={toolbarLabels.removeFilter}
        icon={icon}
        pointerIsCoarse={coarsePointer}
        renderFloating={hoistFloating}
        testID="mine-picker-filters"
      />
    </div>
  );
}
