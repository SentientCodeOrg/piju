/**
 * The all-day lane — one cell per column — the Tier A twin of the all-day
 * band row both `agenda.blade.php:168-277` (day, one slot) and
 * `agenda-days.blade.php:92-118` (days, N slots) draw, sharing exactly one
 * shape between them: `.tasks-agenda-row.tasks-agenda-allday` containing a
 * `.tasks-agenda-slot` per column, each holding a `.tasks-agenda-allday-list`
 * of chips, an optional empty-day sentence and an optional `+`.
 *
 * ⚠️ THE ZONE RULE: `data-mine-agenda-band` MUST SIT ON THE NODE THAT
 * DIRECTLY PARENTS THAT DAY'S CHIPS — `MineBoardColumn.tsx:719-747`'s own
 * worked example, ported here in spirit: an outer `ScrollView` (`.tasks-
 * agenda-allday-list`'s own `overflow-y: auto`) wraps an inner `View` that
 * carries the marker AND `flexGrow: 1`/a real `minHeight`, because
 * react-native-web's `ScrollView` is two nodes (an outer scrolling `View`
 * taking `style`, an inner content container taking
 * `contentContainerStyle`) and the marker belongs on neither of THOSE —
 * it belongs on a `View` rendered as an actual CHILD, so it is the direct
 * parent of the chips and nothing else. `minHeight: 51.2` is Blade's own
 * `.tasks-agenda-slot { min-height: 3.2rem }` (`app.css:1985`), moved from
 * the outer cell (which this file also draws, for the padding that clears
 * the "+") onto the inner zone, because that is the node an empty day's
 * drop target actually needs it on — the contract's own words: "an empty
 * day's cell that is a four-pixel sliver matches every selector and accepts
 * no drop — that has shipped on this project twice."
 *
 * ⚠️ CHIPS TAKE `key` DIRECTLY, NEVER A WRAPPER — the same zone rule
 * `MineCalendarGrid.tsx`'s own top docblock states at length: `resources/js/web/drag/engine.ts`
 * moves a live drag with `zone.insertBefore(item, sibling)`, and a `View`
 * wrapped around a chip only to hold its React `key` makes both `item` and
 * `sibling` grandchildren of the zone, which throws `NotFoundError` inside
 * the drag engine's own `requestAnimationFrame` loop and never re-arms it.
 * `renderChip()` below is `MineCalendarGrid.tsx`'s own helper, copied
 * field-for-field (same three-way `onOpenTask`/`onOpenEvent`/`onOpenBlock`
 * dispatch, same `onRowMenu` binding), because a band chip and a month/week
 * chip resolve their press exactly the same way.
 *
 * ⚠️ `offerRowMenu` IS `true` HERE, `false` INSIDE `MineAgendaBlock.tsx` —
 * NOT AN INCONSISTENCY. `agenda.blade.php:197`/`agenda-days.blade.php:107`
 * both pass `rowMenu=true` to a band chip's own `@include('calendar-chip',
 * …)`; `agenda-block.blade.php:57`'s block-wrapped chip gets none at all
 * (its wrapper draws its own instead). A band chip has no wrapper, so it
 * keeps the row menu Blade always gave it.
 *
 * ⚠️ NO EMPTY-DAY SENTENCE STRUCTURE IN `days` MODE — `agenda-days.blade
 * .php` draws no equivalent of `agenda.blade.php:256-258`'s "Nothing due on
 * this day" anywhere (confirmed against the markup explorer's own read of
 * the full file). This file therefore takes `emptyLabel` PER COLUMN, `null`/
 * absent drawing nothing — a day-mode caller passes the resolved sentence
 * only when `!planner && count === 0` (Blade's own gate, `MyTasksController`
 * always has `$planner` false); a days-mode caller passes nothing, ever.
 *
 * ⚠️ `data-mine-agenda-add`/`data-mine-agenda-empty` ARE NOT IN THE
 * CONTRACT'S §0 TABLE — flagged per its own rule. Both mirror an existing,
 * already-established naming shape (`MineCalendarGrid.tsx`'s own
 * `data-mine-cal-add`) rather than inventing a new vocabulary; named here
 * because the agenda's own `+`/empty-sentence needed SOME marker and none
 * was reserved for either.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { MineCalendarChip, type MineCalendarChipShape, type MineCalendarChipVocabulary, type MineChipHold } from '@piju/ui/components/app/mine/MineCalendarChip';

export interface MineAgendaBandColumn {
  /** `Y-m-d` — `data-mine-agenda-band`'s own value, and what an add-task press names. */
  date: string;
  chips: MineCalendarChipShape[];
  /**
   * Day mode's own empty-day sentence (`app.nothing_due`), already resolved
   * — `null`/absent draws nothing. See this file's own top docblock: a
   * `days` caller never sets this at all.
   */
  emptyLabel?: string | null;
  /** `app.add_task_on`, already resolved with this column's own date. Absent (alongside `onAdd`) draws no "+" at all — mirrors `$canEdit` gating. */
  addLabel?: string;
  onAdd?: () => void;
  /**
   * Opt-in, per column, default unchanged (`undefined` keeps today's
   * scrollable, uncapped list). When set, this slot draws at most
   * `maxVisible` chips (wrapping, not scrolling) and — while collapsed and
   * there are more — a "+N more" control that calls `onToggleMore`. There is
   * no collapse-back: `expanded` only ever turns `true`. A phone's all-day
   * band is the first caller (the iOS-style "a few rows, then +N more"
   * shape); web/desktop never set this.
   *
   * ⚠️ `maxVisible` IS A CHIP COUNT, NOT A ROW COUNT. This file has no way to
   * measure how many chips actually fit per wrapped row (that depends on
   * each title's own width, which needs a real layout pass this portable
   * component does not get), so "at most ~3 rows" is approximated by the
   * CALLER picking a chip count that reads as roughly that many rows at a
   * typical phone width — a disclosed simplification, not a promise that
   * `maxVisible` chips always draw in exactly three rows.
   */
  collapse?: {
    maxVisible: number;
    expanded: boolean;
    onToggleMore: () => void;
    moreLabel: (hiddenCount: number) => string;
  };
}

export interface MineAgendaBandProps {
  /** `app.all_day` — drawn once, left of every column. */
  allDayLabel: string;
  spanningDragHint?: string;
  columns: MineAgendaBandColumn[];
  vocabulary: MineCalendarChipVocabulary;
  /**
   * `24h` or `12h` (plan D9/D10), forwarded straight to `MineCalendarChip`.
   * Defaults to `24h`, which reproduces every existing caller's output
   * unchanged.
   */
  clock?: '24h' | '12h';
  icon: (glyph: string) => React.ReactNode;
  /** The offline-queue mark — `MineCalendarChipProps.pending`'s own source; optional, absent draws no mark on any chip. */
  isPending?: (taskId: number) => boolean;
  onOpenTask: (id: number) => void;
  onOpenEvent?: (eventId: string) => void;
  onOpenBlock?: (blockId: string) => void;
  /** The ⋯ on each chip. Absent (the phone, whose long press is the menu), no ⋯ is drawn. */
  onRowMenu?: (chip: MineCalendarChipShape) => void;
  /** `MineAgendaGridProps.onRowHold`. */
  onRowHold?: (chip: MineCalendarChipShape) => void;
  /** `MineAgendaGridProps.onRowRelease`. */
  onRowRelease?: (chip: MineCalendarChipShape) => void;
  /** `MineAgendaGridProps.holdChip`. */
  holdChip?: MineChipHold;
  /**
   * Pixels the gutter draws as — Tier A's substitute for `--agenda-gutter`
   * (parity review #10; `MineAgendaGrid.tsx`/`MineAgendaFold.tsx` take the
   * identical prop, exactly this name). Defaults to 62, `app.css:1843`'s own
   * fallback, so a caller on a wide screen that never reads the zoom stepper
   * draws exactly what this file always drew. `useMineAgendaZoom` (batch C)
   * is the intended source on the narrowest screens, where the real value is
   * smaller (46px at 390px) — Tier A cannot read `--agenda-gutter` off the
   * cascade itself, so the number has to arrive as a prop.
   */
  gutterPx?: number;
  /** Opt-in, default unchanged: forwarded to every chip this band draws — see `MineCalendarChip.compactChips`. */
  compactChips?: boolean;
  testID?: string;
}

const GLYPH = {
  add: 'fas fa-plus',
};

export function MineAgendaBand(props: MineAgendaBandProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);
  const gutterPx = props.gutterPx ?? 62;
  // A phone's 46px gutter broke Italian's "giorno" as "giorn/o": the longest word sets the size.
  // ponytail: .6em a letter is a guess at the bold face; measure the text if a script outgrows it.
  const longestWord = Math.max(...props.allDayLabel.split(/\s+/).map((word) => word.length), 1);
  const gutterFontSize = Math.max(8, Math.min(11.2, (gutterPx - 9.6) / (longestWord * 0.6)));
  // `.tasks-calendar-add:hover { background: var(--accent); color: var(--on-
  // accent); }` (app.css:3374) — the reveal-on-hover itself is already carried
  // by `[data-mine-agenda-add]`'s own CSS bridge (app.css:2070-2088), but that
  // bridge cannot reach this Text's own explicit `color` (an inline value
  // always wins over an inherited one), so the swap is restated here, keyed
  // by column since one board draws one button per day.
  const [hoveredAddDate, setHoveredAddDate] = useState<string | null>(null);

  const styles = StyleSheet.create({
    // `.tasks-agenda-row` (app.css:1947): `display:flex; align-items:stretch`.
    row: {
      flexDirection: 'row',
      alignItems: 'stretch',
    },
    // `.tasks-agenda-gutter` (app.css:1949-1960) — shared, byte-identical,
    // with the ruler's own hour labels: `.7rem`/700/faint, `line-height:1`
    // (NOT the body's 1.5 — Blade's own comment: "the label belongs to the
    // line it names", which for THIS row is the band, not an hour).
    gutter: {
      flexBasis: gutterPx,
      flexGrow: 0,
      flexShrink: 0,
      paddingTop: 7.2,
      paddingRight: 9.6,
      textAlign: 'right',
      fontFamily: tokens['font-sans'],
      fontSize: gutterFontSize,
      lineHeight: 11.2,
      fontWeight: '700',
      color: tokens.faint,
    },
    cols: {
      flexDirection: 'row',
      flexGrow: 1,
      minWidth: 0,
    },
    // `.tasks-agenda-allday .tasks-agenda-slot` (app.css:1981-1990): relative,
    // `flex:1 1 auto`, `min-width:0`, padding `.5rem 2.4rem .6rem .2rem` —
    // the right padding clears the `+` (`.tasks-calendar-add`, 22px square,
    // `top:.2rem;right:.2rem`).
    slot: {
      position: 'relative',
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 0,
      minWidth: 0,
      paddingTop: 8,
      paddingRight: 38.4,
      paddingBottom: 9.6,
      paddingLeft: 3.2,
    },
    // `.tasks-agenda-allday-list` (app.css:2045-2052): column, gap `.3rem`,
    // `max-height: clamp(6rem, 24svh, 12rem)`. Tier A has no `clamp()`/`svh`
    // — 192px is the upper (12rem) bound, a reasonable fixed stand-in;
    // pinned as a simplification here rather than assumed identical.
    listArea: {
      maxHeight: 192,
    },
    listGrow: {
      flexGrow: 1,
    },
    // The zone rule's own node — see this file's own top docblock.
    listContent: {
      flexGrow: 1,
      minHeight: 51.2,
      gap: 4.8,
    },
    // `.tasks-calendar-empty` (app.css:2836-2840): margin `.35rem 0 0`,
    // `.82rem`/faint. No explicit line-height in Blade — the body's own 1.5
    // applies.
    empty: {
      marginTop: 5.6,
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.faint,
    },
    // `.tasks-calendar-add` (app.css:3028-3040): absolute, `top:.2rem;
    // right:.2rem`, 22px square, `border-radius:5px`, `surface-2`/`muted`.
    addButton: {
      position: 'absolute',
      top: 3.2,
      right: 3.2,
      width: 22,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 5,
      backgroundColor: tokens['surface-2'],
    },
    addButtonHover: {
      backgroundColor: tokens.accent,
    },
    addGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      lineHeight: 15.6,
      color: tokens.muted,
    },
    addGlyphHover: {
      color: tokens['on-accent'],
    },
    // The collapsed slot's own layout — a wrapping row, never the ScrollView
    // an uncapped slot uses, since "at most N chips, then +N more" has a
    // known, finite height and needs no scroll region of its own.
    collapseWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      flexGrow: 1,
      minHeight: 51.2,
      gap: 4.8,
    },
    moreChip: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 18.4,
      paddingHorizontal: 6.4,
      borderRadius: 4,
      backgroundColor: tokens['surface-2'],
    },
    moreChipText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      lineHeight: 14.56,
      fontWeight: '700',
      color: tokens.muted,
    },
  });

  /**
   * One band chip — `MineCalendarGrid.tsx`'s own `renderChip()`, copied
   * field-for-field (see this file's own top docblock on why).
   */
  function renderChip(chip: MineCalendarChipShape, columnDate: string, index: number): React.ReactElement {
    const onOpen: (() => void) | undefined =
      chip.taskId !== null
        ? () => props.onOpenTask(chip.taskId as number)
        : chip.kind === 'gcal' || chip.kind === 'ics'
          ? chip.eventId !== null
            ? () => props.onOpenEvent?.(chip.eventId as string)
            : undefined
          : chip.kind === 'time_block' && chip.blockId !== null
            ? () => props.onOpenBlock?.(chip.blockId as string)
            : undefined;

    const key = chip.taskId ?? chip.eventId ?? chip.blockId ?? index;

    const face = (
      <MineCalendarChip
        key={key}
        chip={chip}
        dragDisabledReason={chip.taskId !== null && chip.start !== null && chip.due !== null && chip.start < chip.due ? props.spanningDragHint : undefined}
        offerRowMenu={props.onRowMenu !== undefined}
        pending={chip.taskId !== null && props.isPending?.(chip.taskId) === true}
        vocabulary={props.vocabulary}
        clock={props.clock}
        icon={props.icon}
        onOpen={onOpen}
        onRowMenu={props.onRowMenu && (() => props.onRowMenu?.(chip))}
        // `app.css:2694`'s own scope is the whole `.tasks-agenda`, band
        // included, not only the clock's blocks (`MineAgendaBlock.tsx`'s own
        // identical prop) — parity review #6. Never `agendaAt`: that only
        // ever lights for a `.is-brief` BLOCK, a concept a band chip has no
        // equivalent of.
        agendaWhen
        compactChips={props.compactChips}
        onLongPress={props.onRowHold && (() => props.onRowHold?.(chip))}
        onPressOut={props.onRowRelease && (() => props.onRowRelease?.(chip))}
        testID={part(`${columnDate}-chip-${key}`)}
      />
    );

    // A host's wrapper carries the key; no DOM node of its own (a Fragment).
    return props.holdChip ? <React.Fragment key={key}>{props.holdChip(chip, face)}</React.Fragment> : face;
  }

  return (
    <View style={styles.row} testID={props.testID}>
      {/* ⚠️ NOT `aria-hidden` — unlike the ruler's own hour labels
          (`MineAgendaGrid.tsx`, wrapped `.tasks-agenda-ruler[aria-hidden=true]`
          in Blade), the band's own gutter names a real section ("All day")
          that a chip inside it never restates itself; Blade draws it with no
          such attribute (`agenda.blade.php:170`). */}
      <Text style={styles.gutter} testID={part('gutter')}>
        {props.allDayLabel}
      </Text>

      <View style={styles.cols} testID={part('cols')}>
        {props.columns.map((column) => (
          <View key={column.date} style={styles.slot} dataSet={{ mineAgendaSlot: column.date }} testID={part(`slot-${column.date}`)}>
            {column.collapse === undefined ? (
              <ScrollView style={styles.listArea} contentContainerStyle={styles.listGrow} dataSet={{ mineAgendaBandScroll: column.date }} testID={part(`list-${column.date}`)}>
                <View style={styles.listContent} dataSet={{ mineAgendaBand: column.date }} testID={part(`zone-${column.date}`)}>
                  {column.chips.map((chip, index) => renderChip(chip, column.date, index))}
                </View>
              </ScrollView>
            ) : (
              <View style={styles.collapseWrap} dataSet={{ mineAgendaBand: column.date }} testID={part(`zone-${column.date}`)}>
                {(column.collapse.expanded ? column.chips : column.chips.slice(0, column.collapse.maxVisible))
                  .map((chip, index) => renderChip(chip, column.date, index))}

                {!column.collapse.expanded && column.chips.length > column.collapse.maxVisible && (
                  <Pressable
                    role="button"
                    onPress={column.collapse.onToggleMore}
                    style={styles.moreChip}
                    testID={part(`more-${column.date}`)}
                  >
                    <Text style={styles.moreChipText}>{column.collapse.moreLabel(column.chips.length - column.collapse.maxVisible)}</Text>
                  </Pressable>
                )}
              </View>
            )}

            {(column.emptyLabel ?? null) !== null && column.chips.length === 0 && (
              <Text style={styles.empty} dataSet={{ mineAgendaEmpty: '' }} testID={part(`empty-${column.date}`)}>
                {column.emptyLabel}
              </Text>
            )}

            {column.addLabel !== undefined && column.onAdd !== undefined && (
              <Pressable
                role="button"
                accessibilityLabel={column.addLabel}
                title={column.addLabel}
                dataSet={{ mineAgendaAdd: column.date }}
                onPress={column.onAdd}
                onHoverIn={() => setHoveredAddDate(column.date)}
                onHoverOut={() => setHoveredAddDate(null)}
                style={[styles.addButton, hoveredAddDate === column.date && styles.addButtonHover]}
                testID={part(`add-${column.date}`)}
              >
                <Text style={[styles.addGlyph, hoveredAddDate === column.date && styles.addGlyphHover]}>{props.icon(GLYPH.add)}</Text>
              </Pressable>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}
