/**
 * `/plan`'s backlog — the left-hand plate. The Tier A twin of
 * `plan.blade.php:778-1156`'s `<aside class="tasks-plan-backlog"
 * data-plan-backlog>`: the heading, the narrowing filter,
 * five icon tabs and the piles themselves.
 *
 * ⚠️ THE PROP SHAPE IS FIXED BY THE PAGE'S OWN CONTRACT (dev-docs/
 * 2026-09-06-pijuapp-work-surfaces.md §4.13), built in parallel by batch 13a
 * against `PlannerController.php`:
 *
 *     backlog: { overdue: Row[], today: Row[], week: Row[], undated: Row[] }
 *
 * all four keys always present, `[]` where a pile holds nothing — the whole
 * subject of Blade's `pileHolding()` test helper, turned into a props
 * lookup. `Row` is `App\Services\Mine\TaskWireRow::toArray()`; see
 * `planRow.ts` for why this file declares its own local copy of that shape
 * rather than importing `MineTaskRow` from `resources/js/web/app/mine/
 * props.ts`, and for the fields this row carries but does not draw.
 *
 * ⚠️ PROPS AND CALLBACKS ONLY. `onOpenTask`/`onRowMenu` are the two writes
 * a backlog row can start (open the task, open its ⋯); everything else —
 * which route `onOpenTask` visits, what the ⋯ panel offers, the drag onto
 * the clock — is the container's (a `web/` screen, not built by this batch).
 *
 * ⚠️ `estimates`/`plannedMinutes`/`order`/`settled` ARE THE FOUR MAPS
 * `PlannerController::show()` ALREADY SHIPS (`planEstimates`/
 * `plannedMinutes`/`planOrder`/`planSettled`) AND FIX BATCH C'S OWN FINDING
 * C4 CLOSES: nothing read them before this batch. Each is keyed by task id,
 * looked up per row with `?? 0`/`=== true` (an id absent from a map is the
 * ordinary value — no estimate, no settle — the identical omit-on-the-
 * ordinary-value contract `TaskWireRow::toArray()` already keeps), and
 * `sortPlanBacklogRows()` (`planRow.ts`) sinks a settled row to the foot of
 * its pile before the text filter ever narrows it, Blade's own order. See
 * `PlanBacklogRow.tsx`'s own top docblock for what this draws with them
 * (the hourglass estimate, the sliver, the "planned X of Y" sentence) and
 * what it still does not (the "elsewhere day" link).
 *
 * ⚠️ NO FLIP ANIMATION OF A LIVE SETTLE. `planner.js`'s own `settle()`/
 * `reseat()` re-measure and transition a row's DOM position the moment a
 * drop crosses the threshold; this batch draws the RESULT of that sort on
 * every render and does not implement the transition itself (there is no
 * drag in this batch either — see `PlanBacklogRow.tsx`'s own top docblock —
 * so nothing here would ever trigger one today).
 *
 * ⚠️ THE FILTER IS LOCAL STATE, NARROWING ONLY THE OPEN VIEW — Blade's own
 * comment on `.tasks-plan-filter` explains why the plate is unbounded and
 * why narrowing happens in the browser rather than a round trip: "the whole
 * plate is already in the markup." This file follows the identical shape
 * with React state instead of a DOM query: `planRowMatches()` folds title +
 * `context` (the same two fields `PlannerController::planFind()` folds
 * server-side into `data-plan-find`), and only the ACTIVE view's rows are
 * ever filtered or rendered. All combines the four sorted piles; a single
 * pile leaves the other three unmounted (`@piju/ui`'s primitives have no `hidden`
 * prop to toggle instead; see `MineFilterPanel.tsx`'s own top docblock on
 * the same constraint, checked against the package rather than assumed).
 * The selected heading's count stays the UNFILTERED `backlog[group].length`, exactly as
 * Blade's own `{{ count($backlog[$group] ?? []) }}` is computed before any
 * client-side narrowing runs.
 *
 * ⚠️ `@piju/ui`'s `TextInput` IS UNCONTROLLED — NO `value` PROP EXISTS.
 * `packages/ui/primitives.tsx`'s own top docblock: a controlled input's
 * `onChangeText` can drop a keystroke under React's scheduling. So `query`
 * (the filtering state) is fed FROM `onChangeText`, never back INTO the
 * field, and the clear button cannot set the field's text directly either —
 * it bumps `filterKey`, which remounts the field with a fresh, empty
 * `defaultValue` rather than reaching for a ref and writing `.value` by
 * hand.
 *
 * ⚠️ WHICH TAB OPENS IS LOCAL STATE, COMPUTED ONCE — `defaultPlanGroup()`,
 * `plan.blade.php`'s own `$openGroup` rule (the first pile with anything in
 * it, falling back to the first tab). It is computed from the FIRST
 * `backlog` this component ever receives and does not recompute itself on a
 * later prop change — a reader who has clicked into "No date" keeps that
 * pile open across whatever causes a re-render. A container that navigates
 * to a different day and wants a FRESH default (Blade's own behaviour on a
 * full page load) remounts this component — `key={day}` on the caller's
 * side — rather than this file reaching for a `useEffect` that would also
 * undo a reader's own tab choice on every unrelated re-render.
 *
 * ⚠️ NO `dataSet` MARKERS OF ITS OWN, DELIBERATELY. `ViewProps.dataSet`'s own
 * docblock: "THIS IS FOR REACHING A MODULE THAT ALREADY EXISTS, NOT FOR
 * STYLING OR FOR TESTS." Blade's `data-plan-backlog`/`data-plan-piles`/
 * `data-plan-group`/`data-plan-filter`/`data-plan-none` are all read by
 * `planner.js` and `hint.js`, two of the modules `§4.13`'s own table names
 * among the "last of the deferred deletions" — gone at this page's flip, so
 * a React `/plan` never runs beside them and the attributes would have no
 * reader. Real DOM `id`s stand in wherever ARIA needs one to resolve
 * (`aria-controls`/`aria-labelledby`, both below); `testID` is the hook for
 * a test. `PlanBacklogRow.tsx`'s own three markers (`data-plan-task` and the
 * two server-built URLs this file threads down as `openHrefs`/`focusHrefs`)
 * are the exception, and every one of them is read by `web/menu/row.ts`, which
 * is NOT among the deletions above: it rides in the admin layout's own
 * bundle and is loaded on this document too — see that file.
 */

import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { PlanBacklogRow } from './PlanBacklogRow';
import { PlanBacklogTabs } from '../../../../../resources/js/ui/app/plan/PlanBacklogTabs';
import {
  PLAN_GROUP_ORDER,
  defaultPlanGroup,
  planRowMatches,
  sortPlanBacklogRows,
  type PlanBacklogTask,
  type PlanGroupKey,
  type PlanRowDurationWords,
} from './planRow';

export interface PlanBacklogLabels {
  /** `app.plan_backlog` — the `<h2>`. */
  heading: string;
  /** `app.plan_filter_label` — the filter box's hidden `<label>`. */
  filterLabel: string;
  /** `app.plan_filter_placeholder`. */
  filterPlaceholder: string;
  /** `app.plan_filter_clear`. */
  filterClear: string;
  /** `app.plan_filter_none` — a search that matches nothing in the open pile. */
  filterNone: string;
  /** `app.plan_group_empty` — a pile the SERVER drew with nothing in it. */
  groupEmpty: string;
  /** The unfiltered view of all four piles. */
  all: string;
  /** `app.plan_group_overdue` / `_today` / `_week` / `_undated`, keyed by group. */
  groups: Record<PlanGroupKey, string>;
  /** `app.row_menu` — every row's ⋯. */
  rowMenu: string;
}

export interface PlanBacklogProps {
  backlog: Record<PlanGroupKey, PlanBacklogTask[]>;
  labels: PlanBacklogLabels;
  /**
   * `PlannerController::show()`'s own `planEstimates` — keyed by task id,
   * minutes, 0 where nobody has estimated. Fix batch C's own finding C4;
   * see `PlanBacklogRow.tsx`'s own top docblock.
   */
  estimates: Record<number, number>;
  /** `plannedMinutes` — the STANDING plan from today forward, keyed by task id, 0 where nothing is booked. */
  plannedMinutes: Record<number, number>;
  /** `planOrder` — `MyTaskQuery`'s own position within its pile, before the settle sort, keyed by task id. */
  order: Record<number, number>;
  /** `planSettled` — keyed by task id, present and `true` when the row's hours are found; absent means unsettled. */
  settled: Record<number, true>;
  /**
   * `PlannerController::show()`'s own `planOpenHrefs`/`planFocusHrefs` —
   * `route('app.items.open', …)` and `route('app.focus', …)`, keyed by task
   * id, resolved on the server because "the named route is the router's to
   * change" (`planFocusHrefs`'s own docblock). Looked up per row with `??
   * null`, the same absent-is-the-ordinary-value shape `estimates`/`settled`
   * above keep; the row stamps each as a `data-*` marker for `web/menu/row.ts`
   * and draws nothing with either — see `PlanBacklogRow.tsx`'s own top
   * docblock.
   */
  openHrefs: Record<number, string>;
  focusHrefs: Record<number, string>;
  /** The finished words the "planned X of Y" sentence fills in — see `planRow.ts`'s own `PlanRowDurationWords`. */
  durationWords: PlanRowDurationWords;
  /** The container builds `<i className={glyph} aria-hidden />`; this file never sees a class name. */
  icon: (glyph: string) => React.ReactNode;
  onOpenTask: (id: number) => void;
  onRowMenu: (id: number) => void;
  /** A touch host: a row press books/acts, a long press is `onRowMenu`, and no ⋯ is drawn. See `PlanBacklogRow`. */
  onPressRow?: (id: number) => void;
  testID?: string;
}

const GLYPH = {
  search: 'fas fa-magnifying-glass',
  clear: 'fas fa-xmark',
};

export function PlanBacklog(props: PlanBacklogProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // See this file's own top docblock: computed once, from the first
  // `backlog` this component ever mounts with.
  const [active, setActive] = useState<'all' | PlanGroupKey>(() => defaultPlanGroup(props.backlog));
  const [query, setQuery] = useState('');
  const [filterFocused, setFilterFocused] = useState(false);
  const [clearHovered, setClearHovered] = useState(false);
  // Bumped by the clear button to remount the (uncontrolled) filter field —
  // see this file's own top docblock.
  const [filterKey, setFilterKey] = useState(0);

  const counts = useMemo(() => {
    const out = {} as Record<'all' | PlanGroupKey, number>;

    for (const key of PLAN_GROUP_ORDER) {
      out[key] = (props.backlog[key] ?? []).length;
    }
    out.all = PLAN_GROUP_ORDER.reduce((count, key) => count + out[key], 0);

    return out;
  }, [props.backlog]);

  const activeRows = active === 'all'
    ? PLAN_GROUP_ORDER.flatMap(key => sortPlanBacklogRows(props.backlog[key] ?? [], props.settled, props.order))
    : props.backlog[active] ?? [];
  // ⚠️ SORTED BEFORE IT IS FILTERED — Blade's own order: `usort()` sinks a
  // settled row to the foot of its pile server-side, and the (client-side)
  // filter narrows whatever is already in that order. See `planRow.ts`'s
  // own `sortPlanBacklogRows` (fix batch C's own finding C4).
  const sortedRows = useMemo(
    () => active === 'all' ? activeRows : sortPlanBacklogRows(activeRows, props.settled, props.order),
    [active, activeRows, props.settled, props.order]
  );
  const filteredRows = useMemo(() => sortedRows.filter((row) => planRowMatches(row, query)), [sortedRows, query]);

  const styles = StyleSheet.create({
    // `.tasks-plan-backlog` (app.css:13934-13939). The CONTAINER still places
    // the column — the desktop `position: sticky`, the `max-height` that caps
    // it against the scrollport, the 45vh cap under 900px — and this file
    // still draws only its contents. What moved back here is the SCROLLER,
    // `piles` below, and the reason is that on a React page nothing else can
    // reach it: `.tasks-plan-piles` is keyed on a class, and Tier A's
    // primitives expose none (`ConfirmDialog.tsx`'s own note). The rule is
    // still in app.css and still correct; it simply matches nothing this file
    // renders.
    //
    // ⚠️ `flexShrink: 1` IS THE LINE THAT LETS THE CAP BITE. An `@piju/ui`
    // `View` is `flexShrink: 0` (react-native-web's own base style, React
    // Native's default), so this box — the capped column's only child — stood
    // at its full content height and simply overflowed the `max-height` above
    // it: measured before the fix, a column capped at 633px holding a 476px
    // root, and every row past the cap drawn straight over the clock once the
    // pile was longer. See `web/app/plan/usePlanHeadHeight.ts` for the other
    // half of the same report.
    root: {
      flexDirection: 'column',
      gap: 8,
      minWidth: 0,
      flexShrink: 1,
    },
    // `.tasks-plan-heading` (app.css:13975-13980).
    heading: {
      fontFamily: tokens['font-sans'],
      fontSize: 15.2,
      lineHeight: 21.28,
      fontWeight: '600',
      color: tokens.ink,
    },
    // `.tasks-plan-filter` (app.css:13988-13992).
    filter: {
      position: 'relative',
      flexDirection: 'row',
      alignItems: 'center',
    },
    filterGlyph: {
      position: 'absolute',
      left: 8,
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.faint,
    },
    // `.tasks-plan-filter-box` (app.css:14002-14025).
    filterBox: {
      width: '100%',
      paddingVertical: 4.8,
      paddingLeft: 27.2,
      paddingRight: 25.6,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 6,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      color: tokens.ink,
      backgroundColor: tokens.surface,
    },
    // `:focus { outline: 2px solid var(--accent); border-color: var(--line-strong) }`
    // — `outline` is refused (`packages/ui/style.ts`'s own `REFUSED` list:
    // "use borderColor, or leave focus to the platform"), so the ring
    // itself is left to the platform and only the border half is drawn
    // here. Disclosed, not silently dropped.
    filterBoxFocused: {
      borderColor: tokens['line-strong'],
    },
    // `.tasks-plan-filter-clear` (app.css:14027-14042).
    filterClear: {
      position: 'absolute',
      right: 5.6,
      width: 18,
      height: 18,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filterClearHover: {
      backgroundColor: tokens.line,
    },
    filterClearGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.muted,
    },
    filterClearGlyphHover: {
      color: tokens.ink,
    },
    // `.tasks-plan-piles` (app.css:13963-13970), drawn as a `ScrollView` so
    // the piles scroll INSIDE the column instead of running past it — the
    // whole point of the cap the container puts on that column, and the
    // behaviour the drag engine already assumes ("a finger meaning to SCROLL
    // the backlog past this row", `web/app/plan/planClockDrag.ts:386-388`).
    //
    // ⚠️ `flexBasis` IS LEFT ALONE, AND `flex: 1` WOULD BE WRONG HERE. The
    // CSS rule says `flex: 1 1 auto`, not `1 1 0`, and the difference is the
    // column's resting height: the container sizes the column from its
    // content (`align-items: start` on the grid, `max-height` rather than
    // `height`), so a `flexBasis: 0` here would make the piles contribute
    // nothing to that content and collapse the column to its heading on any
    // day the reader has few tasks. Growing and shrinking from `auto` leaves
    // a short pile exactly as tall as it is and a long one capped.
    //
    // ⚠️ `minHeight: 0` IS THE OTHER LOAD-BEARING LINE, app.css's own note on
    // the same rule: a flex item's floor is its content, so without it this
    // box is as tall as every row it holds and never scrolls at all.
    piles: {
      flexGrow: 1,
      flexShrink: 1,
      minHeight: 0,
    },
    // The `ScrollView`'s inner content box — where the layout of the rows
    // lives, never on `piles` itself (a scroller's own box is what scrolls;
    // its content is what is scrolled). `minWidth: '100%'` is the RNW gotcha:
    // the content container shrink-wraps its children, so without it a narrow
    // row draws narrower than the column it sits in.
    pilesContent: {
      flexDirection: 'column',
      gap: 4.8,
      minWidth: '100%',
    },
    // `.tasks-plan-group` (app.css:14089-14093).
    group: {
      flexDirection: 'column',
      gap: 4.8,
    },
    // `.tasks-plan-empty` (app.css:14267-14271).
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      lineHeight: 17.47,
      color: tokens.faint,
    },
  });

  return (
    <View style={styles.root} testID={props.testID}>
      {props.labels.heading !== '' && (
        <Text role="heading" aria-level={2} style={styles.heading}>{props.labels.heading}</Text>
      )}

      <View style={styles.filter}>
        {/* On the phone the glyph is a View: inside a Text it is cropped at the top. */}
        {props.onPressRow ? <View style={styles.filterGlyph} aria-hidden>{props.icon(GLYPH.search)}</View> : (
          <Text style={styles.filterGlyph} aria-hidden>
            {props.icon(GLYPH.search)}
          </Text>
        )}
        <TextInput
          key={filterKey}
          id="tasks-plan-filter"
          accessibilityLabel={props.labels.filterLabel}
          placeholder={props.labels.filterPlaceholder}
          placeholderTextColor={tokens.faint}
          inputMode="search"
          autoComplete="off"
          onChangeText={setQuery}
          onFocus={() => setFilterFocused(true)}
          onBlur={() => setFilterFocused(false)}
          style={[styles.filterBox, filterFocused && styles.filterBoxFocused]}
          testID={part('filter-box')}
        />
        {query !== '' && (
          <Pressable
            role="button"
            title={props.labels.filterClear}
            accessibilityLabel={props.labels.filterClear}
            onPress={() => {
              setQuery('');
              setFilterKey((was) => was + 1);
            }}
            onHoverIn={() => setClearHovered(true)}
            onHoverOut={() => setClearHovered(false)}
            style={[styles.filterClear, clearHovered && styles.filterClearHover]}
            testID={part('filter-clear')}
          >
            <Text style={[styles.filterClearGlyph, clearHovered && styles.filterClearGlyphHover]}>{props.icon(GLYPH.clear)}</Text>
          </Pressable>
        )}
      </View>

      <PlanBacklogTabs
        order={['all', ...PLAN_GROUP_ORDER]}
        labels={{ all: props.labels.all, ...props.labels.groups }}
        active={active}
        onSelect={setActive}
        icon={props.icon}
        // A host that books on a press is the phone's (`onPressRow`'s own docblock).
        touch={props.onPressRow !== undefined}
        testID={part('tabs')}
      />
      <Text role="heading" aria-level={3} style={styles.heading}>{active === 'all' ? props.labels.all : props.labels.groups[active]} · {counts[active]}</Text>

      <ScrollView style={styles.piles} contentContainerStyle={styles.pilesContent} testID={part('piles')}>
        <View
          key={active}
          id={`tasks-plan-group-${active}`}
          role="tabpanel"
          aria-labelledby={`tasks-plan-tab-${active}`}
          style={styles.group}
          testID={part('group')}
        >
          {activeRows.length === 0 ? (
            <Text style={styles.empty}>{props.labels.groupEmpty}</Text>
          ) : filteredRows.length === 0 ? (
            <Text style={styles.empty} testID={part('filter-none')}>
              {props.labels.filterNone}
            </Text>
          ) : (
            filteredRows.map((row) => (
              <PlanBacklogRow
                key={row.id}
                task={row}
                rowMenuLabel={props.labels.rowMenu}
                estimateMinutes={props.estimates[row.id] ?? 0}
                plannedMinutes={props.plannedMinutes[row.id] ?? 0}
                settled={props.settled[row.id] === true}
                openHref={props.openHrefs[row.id] ?? null}
                focusHref={props.focusHrefs[row.id] ?? null}
                durationWords={props.durationWords}
                icon={props.icon}
                onOpenTask={props.onOpenTask}
                onRowMenu={props.onRowMenu}
                onPressRow={props.onPressRow}
                testID={part(`row-${row.id}`)}
              />
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}
