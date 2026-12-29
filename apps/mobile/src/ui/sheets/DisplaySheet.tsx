/**
 * "Display…" — one sheet, for My tasks AND a board, modelled on Todoist's own
 * panel of the same name: layout, "Show completed", Grouping, Sorting and
 * every filter the screen supports, each a row that opens a sub-page and
 * shows its current value on the right. Replaces `MineFiltersSheet`,
 * `FiltersSheet`'s own use on these two screens (Search keeps its own),
 * `BoardFilterControl`, `BoardSortControl` and the `⋯` menu's own sort/group
 * rows — a caller builds its OWN grouping/sorting/filter option lists (core's
 * full vocabulary) and hands them in, so this file carries no per-screen
 * knowledge of what My tasks or a board can ask for.
 *
 * ⚠️ CHANGES APPLY ON ✓, NEVER LIVE. Todoist's own Display panel: every
 * toggle is a DRAFT until "Apply"; ✕ (or the sheet's own swipe-away) discards
 * it. So this file holds its own draft state, seeded from the props it opened
 * with, and calls `onApply` exactly once, with the whole draft, only from a
 * press on ✓ — never from a row inside a sub-page, which only edits the
 * draft and pops back to the main page.
 *
 * ⚠️ A ROW'S "CURRENT VALUE", NEVER A LIVE PREVIEW OF THE DRAFT — Todoist's
 * own list shows what IS, and answers "what would changing this do" only once
 * the sub-page is open. The main page's own row labels therefore read the
 * draft too (so picking Grouping shows the picked grouping immediately) —
 * that much preview is the sub-page's own point — but nothing outside this
 * sheet hears about it before ✓.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';

import { Glyph, ICON, type IconName } from '../icons';
import { colour, radius, space, text, themed } from '../theme';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import type { RowColumnKey } from '@piju/ui/components/app/task/TaskRowContent';
import { strings } from '../strings';
import { useSheetRoute } from './host';
import { SheetHeader } from './SheetHeader';

/**
 * D-phone-redesign: which row facts My tasks/a board draw — the web's own
 * `column_preferences`. `useRowColumns(spaceId)` is the wire; this sheet only
 * drafts and applies whatever it is handed, same as every other row here.
 */
export interface DisplayRowColumnsSection {
  label: string;
  /** Only the keys the space's own answer carries — see `useRowColumns`. */
  items: readonly { key: RowColumnKey; label: string; icon: IconName }[];
  hidden: ReadonlySet<RowColumnKey>;
}

export interface DisplayChoice {
  value: string;
  label: string;
}

export interface DisplayLayoutOption {
  key: string;
  label: string;
  icon: IconName;
}

export interface DisplayFilterRow {
  key: string;
  label: string;
  icon: IconName;
  /** `''` reads as its own `''` option's label when one is offered (Kind's "Any type"), else "All". */
  value: string;
  options: DisplayChoice[];
}

export interface DisplaySheetProps {
  locale: string;
  /** Absent draws no layout row at all (neither screen is forced to have one). */
  layouts?: DisplayLayoutOption[];
  layout?: string;
  /**
   * Absent draws no "Show completed" row — the board now asks the same
   * question through its own Status filter row instead (fix round, finding
   * 7: a plain on/off here could never offer "Done only", which the board's
   * old sheet had; a caller wanting a two-state toggle still passes this).
   */
  showCompleted?: boolean;
  /** Absent draws no "Show sub-tasks" row (Search has none): a list's parents drawn with or without their sub-tasks under them. */
  showSubtasks?: boolean;
  /** Absent draws no Grouping row (Search has none). */
  grouping?: { current: string; options: DisplayChoice[] };
  /** Absent draws no Sorting row — Search has none (core's `view/search.ts` offers no order). */
  sorting?: { current: string; options: DisplayChoice[] };
  filters: DisplayFilterRow[];
  /** Absent draws no "Show on rows" section — Search has none. */
  rowColumns?: DisplayRowColumnsSection;
  onApply: (result: DisplayResult) => void;
  /** Absent draws no "Save this view" row. The route applies the choices first, then calls this. */
  onSaveView?: (result: DisplayResult) => void;
  onClose: () => void;
}

export type DisplayResult = {
  layout?: string;
  showCompleted?: boolean;
  showSubtasks?: boolean;
  grouping?: string;
  sorting?: string;
  filters: Record<string, string>;
  hidden?: ReadonlySet<RowColumnKey>;
};

type Page = 'main' | 'grouping' | 'sorting' | { filter: string };

const pageKey = (page: Page): string => (typeof page === 'string' ? page : `filter:${page.filter}`);

export function DisplaySheet(props: DisplaySheetProps): React.ReactElement {
  const mine = mineLabels(props.locale);
  const surface = surfaceLabels(props.locale);
  const [page, setPage] = useState<Page>('main');
  const [layout, setLayout] = useState(props.layout);
  const [showCompleted, setShowCompleted] = useState(props.showCompleted);
  const [showSubtasks, setShowSubtasks] = useState(props.showSubtasks);
  const [grouping, setGrouping] = useState(props.grouping?.current);
  const [sorting, setSorting] = useState(props.sorting?.current);
  const [filterValues, setFilterValues] = useState<Record<string, string>>(
    Object.fromEntries(props.filters.map((one) => [one.key, one.value]))
  );
  const [hiddenColumns, setHiddenColumns] = useState<ReadonlySet<RowColumnKey>>(props.rowColumns?.hidden ?? new Set());
  const tall = useWindowDimensions().height * 0.85;

  // ⚠️ `hidden` ONLY WHEN THE SET ACTUALLY CHANGED — `columnsChanged` below,
  // not "a `rowColumns` prop was given". Applying it unconditionally made
  // pressing ✓ after changing only a filter or Sorting also PATCH the
  // column set (unchanged), a wasted, and racy, save.
  const result = (): DisplayResult => ({ layout, showCompleted, showSubtasks, grouping, sorting, filters: filterValues, hidden: columnsChanged ? hiddenColumns : undefined });
  const apply = () => props.onApply(result());

  // LOW item (fix round): an unmatched value used to fall back to `surface
  // .close` — reads as "Close" on a Sorting/Grouping/filter row, never right.
  // "All" is what an unset filter row already shows one line down; this is
  // just the same fallback for a value this sheet was not given an option for.
  const labelFor = (options: DisplayChoice[], value: string | undefined): string =>
    options.find((one) => one.value === value)?.label ?? strings.all;

  const back = () => setPage('main');

  const currentFilter = typeof page === 'object' ? props.filters.find((one) => one.key === page.filter) : undefined;

  // Owner request (fix round): the ✓ is dimmed while the draft matches
  // exactly what this sheet opened with — nothing pressed would be nothing
  // to apply.
  const columnsChanged = props.rowColumns
    ? hiddenColumns.size !== props.rowColumns.hidden.size || [...hiddenColumns].some((one) => !props.rowColumns!.hidden.has(one))
    : false;
  const changed = layout !== props.layout
    || showCompleted !== props.showCompleted
    || showSubtasks !== props.showSubtasks
    || grouping !== props.grouping?.current
    || sorting !== props.sorting?.current
    || props.filters.some((one) => filterValues[one.key] !== one.value)
    || columnsChanged;

  return (
    <View style={[styles.sheet, { maxHeight: tall }]}>
      {/* ⚠️ SheetHeader IS ITS OWN ROW — inside another row it shrinks to its
          content and ✓ lands against the title instead of the right edge. */}
      {page === 'main' ? (
          <SheetHeader
            title={strings.display}
            cancelLabel={surface.close}
            applyLabel={strings.applyDisplay}
            onCancel={props.onClose}
            onApply={apply}
            applyDisabled={!changed}
            cancelTestID="display-cancel"
            applyTestID="display-apply"
          />
        ) : (
          <View style={styles.head}>
            <Pressable onPress={back} hitSlop={12} accessibilityRole="button" accessibilityLabel={strings.back} testID="display-back">
              <Glyph name="back" size={ICON.inline} color={colour.faint} />
            </Pressable>
            <Text style={text.heading}>
              {page === 'grouping' ? surface.groupBy : page === 'sorting' ? mine.toolbar.sort : currentFilter?.label ?? ''}
            </Text>
            <View style={{ width: ICON.inline }} />
          </View>
        )}

      <View collapsable={false} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {page === 'main' ? (
            <>
              {props.layouts && props.layouts.length > 0 ? (
                <View style={styles.tiles} testID="display-layouts">
                  {props.layouts.map((one) => (
                    <Pressable
                      key={one.key}
                      onPress={() => setLayout(one.key)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: layout === one.key }}
                      style={[styles.tile, layout === one.key ? styles.tileOn : null]}
                      testID={`display-layout-${one.key}`}
                    >
                      <Glyph name={one.icon} size={ICON.rail} color={layout === one.key ? colour.accentDeep : colour.inkSoft} />
                      <Text style={[text.small, layout === one.key ? styles.tileLabelOn : null]}>{one.label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {props.showCompleted !== undefined || props.showSubtasks !== undefined ? (
                <View style={styles.card}>
                  {props.showCompleted !== undefined ? (
                    <Row
                      icon="reveal"
                      label={surface.showCompleted}
                      testID="display-show-completed"
                      onPress={() => setShowCompleted((was) => !was)}
                      trailing={<Toggle on={showCompleted === true} />}
                      last={props.showSubtasks === undefined}
                    />
                  ) : null}
                  {props.showSubtasks !== undefined ? (
                    <Row
                      icon="subtask"
                      label={surface.showSubtasks}
                      testID="display-show-subtasks"
                      onPress={() => setShowSubtasks((was) => !was)}
                      trailing={<Toggle on={showSubtasks === true} />}
                      last
                    />
                  ) : null}
                </View>
              ) : null}

              {props.grouping || props.sorting ? (
                <View style={styles.card}>
                  {props.grouping ? (
                    <Row
                      icon="section"
                      label={surface.groupBy}
                      value={labelFor(props.grouping.options, grouping)}
                      onPress={() => setPage('grouping')}
                      testID="display-grouping"
                      last={!props.sorting}
                    />
                  ) : null}
                  {props.sorting ? (
                    <Row
                      icon="expand"
                      label={mine.toolbar.sort}
                      value={labelFor(props.sorting.options, sorting)}
                      onPress={() => setPage('sorting')}
                      testID="display-sorting"
                      last
                    />
                  ) : null}
                </View>
              ) : null}

              {props.filters.length > 0 ? (
                <>
                  <View style={styles.groupHead}>
                    <Text style={[text.label, styles.groupTitle]}>{mine.toolbar.filter}</Text>
                    <Pressable
                      onPress={() => setFilterValues(Object.fromEntries(props.filters.map((one) => [one.key, ''])))}
                      testID="display-reset"
                    >
                      <Text style={[text.small, styles.reset]}>{mine.toolbar.clearFilters}</Text>
                    </Pressable>
                  </View>
                  <View style={styles.card}>
                    {props.filters.map((one, index) => (
                      <Row
                        key={one.key}
                        icon={one.icon}
                        label={one.label}
                        value={labelFor(one.options, filterValues[one.key] ?? '')}
                        onPress={() => setPage({ filter: one.key })}
                        testID={`display-filter-${one.key}`}
                        last={index === props.filters.length - 1}
                      />
                    ))}
                  </View>
                </>
              ) : null}

              {props.rowColumns && props.rowColumns.items.length > 0 ? (
                <>
                  <View style={styles.groupHead}>
                    <Text style={[text.label, styles.groupTitle]}>{props.rowColumns.label}</Text>
                  </View>
                  <View style={styles.card}>
                    {props.rowColumns.items.map((one, index, all) => (
                      <Row
                        key={one.key}
                        icon={one.icon}
                        label={one.label}
                        onPress={() => setHiddenColumns((was) => {
                          const next = new Set(was);
                          if (next.has(one.key)) next.delete(one.key); else next.add(one.key);
                          return next;
                        })}
                        trailing={<Toggle on={!hiddenColumns.has(one.key)} />}
                        testID={`display-row-column-${one.key}`}
                        last={index === all.length - 1}
                      />
                    ))}
                  </View>
                </>
              ) : null}

              {props.onSaveView ? (
                <View style={styles.card}>
                  <Row icon="views" label={mine.savedView.saveThis} onPress={() => props.onSaveView!(result())} testID="display-save-view" last />
                </View>
              ) : null}
            </>
          ) : (
            <View style={styles.card}>
              {(page === 'grouping' ? props.grouping!.options : page === 'sorting' ? props.sorting!.options : currentFilter!.options)
                .map((one, index, all) => {
                  const current = page === 'grouping' ? grouping : page === 'sorting' ? sorting : filterValues[currentFilter!.key];
                  const on = (one.value === '' && !current) || one.value === current;

                  return (
                    <Pressable
                      key={one.value || 'all'}
                      onPress={() => {
                        if (page === 'grouping') setGrouping(one.value || undefined);
                        else if (page === 'sorting') setSorting(one.value);
                        else setFilterValues((was) => ({ ...was, [currentFilter!.key]: one.value }));
                        back();
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      style={[styles.row, index === all.length - 1 ? null : styles.rowRule]}
                      testID={`display-option-${pageKey(page)}-${one.value || 'all'}`}
                    >
                      <Text style={[text.body, styles.rowLabel, on ? styles.rowLabelOn : null]}>{one.label}</Text>
                      {on ? <Glyph name="tick" size={ICON.inline} color={colour.accentDeep} weight="bold" /> : null}
                    </Pressable>
                  );
                })}
            </View>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

function Row({ icon, label, value, trailing, onPress, testID, last }: {
  icon: IconName;
  label: string;
  value?: string;
  trailing?: React.ReactNode;
  onPress: () => void;
  testID?: string;
  last?: boolean;
}): React.ReactElement {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.row, last ? null : styles.rowRule]}
      testID={testID}
    >
      <Glyph name={icon} size={ICON.inline} color={colour.inkSoft} />
      <Text style={[text.body, styles.rowLabel]}>{label}</Text>
      {value !== undefined ? <Text style={[text.small, styles.rowValue]}>{value}</Text> : null}
      {trailing ?? <Glyph name="forward" size={ICON.tiny} color={colour.faint} />}
    </Pressable>
  );
}

function Toggle({ on }: { on: boolean }): React.ReactElement {
  return (
    <View style={[styles.toggle, on ? styles.toggleOn : null]}>
      <View style={[styles.toggleThumb, on ? styles.toggleThumbOn : null]} />
    </View>
  );
}

/**
 * The root-stack route (D20: `formSheet`).
 */
export function DisplaySheetRoute(): React.ReactElement | null {
  const { props, settle } = useSheetRoute<DisplaySheetProps>();

  if (!props) return null;

  return (
    <DisplaySheet
      {...props}
      onApply={(result) => settle(() => props.onApply(result))}
      onSaveView={props.onSaveView ? (result) => settle(() => { props.onApply(result); props.onSaveView!(result); }) : undefined}
      onClose={() => settle(props.onClose)}
    />
  );
}

const styles = themed(() => ({
  // ⚠️ `flex: 1`, NOT JUST `maxHeight` (device report, round 3 fix): a
  // content-sized parent gives its own `flex: 1` child (the `ScrollView`
  // wrapper, below) no definite height to fill, and Yoga resolves that to
  // ZERO — the sheet opened to a header with nothing under it. This View
  // fills the route screen's own full-height container up to `maxHeight`'s
  // cap, so the wrapper has a real height to fill.
  sheet: { flex: 1, backgroundColor: colour.paper, paddingTop: space.lg },
  head: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: space.lg, paddingBottom: space.md,
  },
  body: { paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.lg },
  tiles: { flexDirection: 'row', gap: space.sm },
  tile: {
    flex: 1, alignItems: 'center', gap: space.xs, paddingVertical: space.md,
    borderRadius: radius.md, borderWidth: 1, borderColor: colour.line, backgroundColor: colour.surface,
  },
  tileOn: { borderColor: colour.accentDeep, backgroundColor: colour.surface2 },
  tileLabelOn: { color: colour.accentDeep, fontWeight: '600' },
  card: { borderRadius: radius.lg, backgroundColor: colour.surface, overflow: 'hidden' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md,
    minHeight: 44, paddingHorizontal: space.lg, paddingVertical: space.sm,
  },
  rowRule: { borderBottomWidth: 1, borderBottomColor: colour.line },
  rowLabel: { flex: 1 },
  rowLabelOn: { color: colour.accentDeep, fontWeight: '600' },
  rowValue: { color: colour.faint },
  groupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.xs },
  groupTitle: { color: colour.faint },
  reset: { color: colour.accentDeep },
  toggle: { width: 44, height: 26, borderRadius: radius.pill, backgroundColor: colour.line, padding: 2, justifyContent: 'center' },
  toggleOn: { backgroundColor: colour.accentDeep },
  toggleThumb: { width: 22, height: 22, borderRadius: radius.pill, backgroundColor: colour.paper },
  toggleThumbOn: { marginLeft: 18 },
}));
