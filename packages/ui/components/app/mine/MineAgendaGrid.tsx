/**
 * The hour grid — the ruler and the columns — the Tier A twin of the body
 * both `agenda.blade.php:331-448` (day, one canvas) and
 * `agenda-days.blade.php:134-207` (days, N canvases sharing one ruler) draw.
 * The all-day band (`MineAgendaBand.tsx`) and the two fold strips
 * (`MineAgendaFold.tsx`) are siblings this file does not render — Blade's
 * own body is a THIRD section, below the band and the early fold, above the
 * late fold, and composing the four back together into one scope is the
 * host's job (batch H's `AgendaHost.tsx`), not this file's.
 *
 * ⚠️ ALL 24 HOUR ROWS ARE ALWAYS RENDERED. THE WINDOW CLIPS; IT DOES NOT
 * DECIDE WHICH ROWS EXIST (contract L30, `stage4b-fixtures.md`'s own
 * measured fact: "the first `.tasks-agenda-hour` reads `00:00` on a folded
 * day"). This file iterates `hour = 0..23` itself — never the length of
 * whatever `hours` prop it is handed — so a short/malformed prop cannot
 * quietly reduce the row count; a missing entry falls back to `'open'`
 * rather than folding a row nobody named.
 *
 * ⚠️ `data-band` HAS THREE VALUES, NOT TWO — `'early' | 'open' | 'late'`,
 * `agendaCalc.ts`'s own `AgendaBand`. Only `early`/`late` roll up under a
 * fold; `open` is always shown. A two-value port compiles fine and
 * silently mis-styles the unfolded middle of the day (markup explorer's
 * own warning, §7).
 *
 * ⚠️ THE FOLD ITSELF IS COMPUTED HERE, NOT LEFT TO CSS — there is no CSS in
 * Tier A. `earlyOpen`/`lateOpen` decide whether an `'early'`/`'late'` row's
 * HEIGHT is `hourHeightPx` or `0`; the ruler and every column's gridlines
 * share the exact same per-hour height array so the two stay pixel-aligned,
 * the same guarantee Blade's shared `--agenda-hour`/`--window-start`
 * variables gave for free. There is no animated roll (Blade's own 260ms
 * `--window-start` transition, `app.css:1854-1855`) — `transition` is
 * REFUSED by `@piju/ui`'s own style guard (React Native animates with
 * `Animated`/`Reanimated`, never in `style`), so a fold here snaps rather
 * than rolling; recorded as a real, disclosed loss rather than attempted
 * and left half-working.
 *
 * ⚠️ ONE COLUMN PER DAY, `cal=day` IS ONE, `cal=days` IS N — a single
 * `columns` prop serves both; a day-mode caller passes a one-element array.
 * `hours`/`windowStart`/`earlyOpen`/`lateOpen`/`hourHeightPx`/`nowMinutes`
 * are window-wide (Blade repeats the identical numbers on every column in
 * `days` mode, `agenda-days.blade.php:171-179`'s own comment says so) —
 * this file takes each exactly once rather than per column.
 *
 * ⚠️ THE NOW-LINE IS A NODE THIS FILE DRAWS WHEN A COLUMN `isToday`; IT DOES
 * NOT TICK — batch Z's `useMineAgendaNow.ts` owns the timer and the
 * hide-when-off-grid/hide-past-midnight behaviour `agenda-now.js:121-192`
 * describes. This file positions the line by pure arithmetic
 * (`agendaCalc.blockTop`) from whatever `nowMinutes` it is handed and draws
 * it unconditionally for an `isToday` column; an out-of-range value is
 * clipped only incidentally by the canvas's own bounds, never hidden on
 * purpose. Flagged in this batch's report as the exact boundary Batch Z
 * needs to know about.
 *
 * ⚠️ LANE/LANES ARE CONSUMED, NEVER RECOMPUTED. `agendaCalc.layout()` is
 * this stage's mirror of `DayAgenda::lanes()` for the LIVE DRAG engine
 * (batch D) to re-lane a column after a move/resize; the wire's own
 * `MineAgendaTimedChip.lane`/`.lanes` already carry the server's answer for
 * the page's first paint, and this file simply threads them through to
 * `MineAgendaBlock` unchanged.
 *
 * ⚠️ THE DAY-HEAD ROW (`agenda-days.blade.php:74-87` — one `<a>` per column,
 * naming the weekday and switching the window to that single day) IS NOT
 * BUILT HERE. It is not "the ruler" and not "the columns'" own canvas body;
 * this batch's own brief describes this file as exactly those two things.
 * It is also not named as any other batch's file in the contract's §5. Not
 * decided unilaterally and not silently dropped — said here and in this
 * batch's own report for the lead to place, most likely on `AgendaHost.tsx`
 * (batch H) beside `MineCalendarNav`'s own span stepper, since it is a real
 * navigational link (`CalendarWindow::dayQueryFor()`) rather than agenda
 * geometry.
 */

import React from 'react';
import { StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { agendaRowHeights, agendaRowTops, blockTop, type AgendaBand } from '@piju/ui/components/app/mine/agendaCalc';
import { hourLabel } from '@piju/core/when/format';
import { MineAgendaBlock } from './MineAgendaBlock';
import type { MineCalendarChipShape, MineCalendarChipVocabulary, MineChipHold } from '@piju/ui/components/app/mine/MineCalendarChip';
import type { RunChipProps } from '../run/RunChip';

const HOURS_PER_DAY = 24;

/** One timed block on a column's canvas — `MineAgendaTimedChip` off the wire, renamed field for field where it differs. */
export interface MineAgendaTimedBlock {
  /** React key — the block's own id, or the task's, stable across a redraw. */
  key: string;
  /** Minutes from midnight. */
  start: number;
  minutes: number;
  /** This block's lane and the cluster's lane count — `agendaCalc.LayoutPlacement`'s own shape. */
  lane: number;
  lanes: number;
  chip: MineCalendarChipShape;
  /** The offline-queue mark — `MineAgendaBlockProps.pending`, forwarded unchanged. */
  pending?: boolean;
  /** Already-resolved run-timer props — see `MineAgendaBlock.tsx`'s own top docblock. Absent draws no cluster. */
  run?: Omit<RunChipProps, 'testID'>;
}

/** One day's canvas — `MineDaysAgendaColumn` off the wire in `days` mode, or the sole entry of a one-element array in `day` mode. */
export interface MineAgendaColumn {
  /** `Y-m-d` — `data-mine-agenda-canvas`'s own value. */
  key: string;
  isToday: boolean;
  blocks: MineAgendaTimedBlock[];
}

export interface MineAgendaGridProps {
  /** One entry per hour, 0-23 — `MineAgendaHour.band` off the wire, verbatim, in order. A short/missing entry falls back to `'open'`; see this file's own top docblock. */
  hours: readonly AgendaBand[];
  /** Minutes from midnight the drawn grid begins at — `MineDayAgenda.windowStart`/`MineDaysAgenda.windowStart`, verbatim. */
  windowStart: number;
  earlyOpen: boolean;
  lateOpen: boolean;
  /** Pixels one hour draws as — Tier A's substitute for `--agenda-hour`; batch Z's zoom stepper is the intended source. */
  hourHeightPx: number;
  /** `MineAgendaBlockProps.textScale`, forwarded unchanged to every block. */
  textScale?: number;
  /** The reader's own clock, minutes from midnight — one value, shared by every column (`MineDayAgenda`/`MineDaysAgenda.nowMinutes`, unconditional on both). */
  nowMinutes: number;
  columns: MineAgendaColumn[];
  vocabulary: MineCalendarChipVocabulary;
  icon: (glyph: string) => React.ReactNode;
  isPending?: (taskId: number) => boolean;
  onOpenTask: (id: number) => void;
  onOpenEvent?: (eventId: string) => void;
  onOpenBlock?: (blockId: string) => void;
  /** The ⋯ on each block. Absent (the phone, whose long press is the menu), no ⋯ is drawn. */
  onRowMenu?: (chip: MineCalendarChipShape) => void;
  /** A touch host's long press on a chip — the phone's row menu. */
  onRowHold?: (chip: MineCalendarChipShape) => void;
  /** The finger leaving a chip after that long press. */
  onRowRelease?: (chip: MineCalendarChipShape) => void;
  /** A touch host's wrapper round each chip — the phone's native menu and drag. */
  holdChip?: MineChipHold;
  /**
   * Pixels the ruler's gutter draws as — Tier A's substitute for
   * `--agenda-gutter` (parity review #10; `MineAgendaBand.tsx`/
   * `MineAgendaFold.tsx` take the identical prop, exactly this name).
   * Defaults to 62, `app.css:1843`'s own fallback, so a caller that never
   * reads the zoom stepper draws exactly what this file always drew.
   * `useMineAgendaZoom` (batch C) is the intended source — the real value is
   * smaller on the narrowest screens (46px at 390px), and Tier A cannot read
   * `--agenda-gutter` off the cascade itself, so the number has to arrive as
   * a prop.
   */
  gutterPx?: number;
  /**
   * `24h` or `12h` (plan D9/D10) — the hour gutter's own clock. Defaults to
   * `24h`, which reproduces every existing caller's output unchanged.
   */
  clock?: '24h' | '12h';
  /**
   * Draw the hour ruler at the left — default true (`/plan`, desktop). The
   * web's sideways strip (calendar-scroll plan, C) draws one pane per page
   * with `false` and pins ONE `MineAgendaRuler` beside them all.
   */
  ruler?: boolean;
  /**
   * Plan my day's free stretches (plan §11), each drawn quiet across its gap
   * — or on its fold's strip when `hours` folds part of it — never pressable.
   * Opt-in: only the two Plan hosts pass it.
   */
  free?: readonly { start: number; end: number; label: string }[];
  /**
   * The phone's short rows (Plan my day). Opt-in, so web and desktop draw as
   * they did: a brief block keeps one line — its clock, title and length —
   * at least that line tall, its facts row gone (the web's `mine.css` brief
   * rule, which native has no CSS for); and a quiet strip's ruler label sits
   * centred in its strip, beside its free label, instead of crowding the next hour.
   */
  fitShortRows?: boolean;
  testID?: string;
}

/** `.tasks-agenda:not(.is-early-open) [data-band="early"]`/`:not(.is-late-open) [data-band="late"]` (`app.css:1881-1884`) — a folded row measures exactly zero; `'open'` never folds; a `'quiet'` run is one strip. */
function rowHeightsOf(props: Pick<MineAgendaGridProps, 'hours' | 'hourHeightPx' | 'earlyOpen' | 'lateOpen'>): number[] {
  return agendaRowHeights(props.hours, props.hourHeightPx, props.earlyOpen, props.lateOpen);
}

export type MineAgendaRulerProps = Pick<MineAgendaGridProps, 'hours' | 'earlyOpen' | 'lateOpen' | 'hourHeightPx' | 'gutterPx' | 'clock' | 'fitShortRows' | 'testID'>;

/**
 * The hour ruler alone — the grid's own, exported for a host that pins one
 * ruler beside several `ruler={false}` grids. `testID` is the GRID's: the
 * ruler is `{testID}-ruler`, its rows `{testID}-hour-N`, exactly as inside it.
 */
export function MineAgendaRuler(props: MineAgendaRulerProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);
  const rowHeights = rowHeightsOf(props);

  const styles = StyleSheet.create({
    // `.tasks-agenda-ruler[aria-hidden]` (app.css: shares `.tasks-agenda-hour`'s
    // own `display:flex` per row, below).
    ruler: {
      flexBasis: props.gutterPx ?? 62,
      flexGrow: 0,
      flexShrink: 0,
    },
    // `.tasks-agenda-hour { height: var(--agenda-hour); display: flex; }`
    // (app.css:2124) — `overflow:'hidden'` so a folded (0-height) row cannot
    // let its own padding/text spill past a box with nothing left to show.
    hourRow: {
      flexDirection: 'row',
      overflow: 'hidden',
    },
    // `.tasks-agenda-gutter` (app.css:1949-1960): `.7rem`/700/faint,
    // `line-height:1` — deliberately NOT the body's 1.5, matching Blade's
    // own comment: "the label belongs to the line it names, and a line is
    // drawn at the TOP of its hour."
    hourLabel: {
      paddingTop: 7.2,
      paddingRight: 9.6,
      textAlign: 'right',
      width: '100%',
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 11.2,
      fontWeight: '700',
      color: tokens.faint,
    },
    hourLabelCentred: {
      paddingTop: 0,
      alignSelf: 'center',
    },
  });
  const quietHead = (hour: number): boolean => props.fitShortRows === true && props.hours[hour] === 'quiet' && props.hours[hour - 1] !== 'quiet';

  return (
    <View style={styles.ruler} aria-hidden testID={part('ruler')}>
      {Array.from({ length: HOURS_PER_DAY }, (_unused, hour) => hour).map((hour) => (
        <View
          key={hour}
          style={[styles.hourRow, { height: rowHeights[hour] }]}
          dataSet={{ mineAgendaHour: hour, band: props.hours[hour] ?? 'open' }}
          testID={part(`hour-${hour}`)}
        >
          <Text style={[styles.hourLabel, quietHead(hour) && styles.hourLabelCentred]}>{rulerLabel(props.hours, hour, props.clock ?? '24h')}</Text>
        </View>
      ))}
    </View>
  );
}

/** An hour row's ruler label — a closed fold's strip names its whole range, "13–17" (plan §11). */
function rulerLabel(hours: readonly AgendaBand[], hour: number, clock: '24h' | '12h'): string {
  if (hours[hour] !== 'quiet' || hours[hour - 1] === 'quiet') return hourLabel(hour, clock);
  let end = hour;
  while (hours[end] === 'quiet') end++;
  const bare = (at: number): string => hourLabel(at, clock).split(/[ :]/)[0];

  return `${bare(hour)}–${clock === '12h' ? hourLabel(end, clock) : bare(end)}`;
}

export function MineAgendaGrid(props: MineAgendaGridProps): React.ReactElement {
  const tokens = useTokens();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const bandOf = (hour: number): AgendaBand => props.hours[hour] ?? 'open';
  const rowHeights = rowHeightsOf(props);
  const rows = agendaRowTops(props.hours, props.hourHeightPx, props.earlyOpen, props.lateOpen);

  /** A free stretch's box: its fold's strip when it holds one, else the gap itself. */
  function freeBox(start: number, end: number): { top: number; height: number } {
    for (let hour = Math.ceil(start / 60); hour * 60 < end && hour < HOURS_PER_DAY; hour++) {
      if (bandOf(hour) === 'quiet' && bandOf(hour - 1) !== 'quiet' && rows !== undefined) return { top: rows[hour], height: rowHeights[hour] };
    }
    const top = blockTop(start, props.windowStart, props.hourHeightPx, rows);

    return { top, height: blockTop(end, props.windowStart, props.hourHeightPx, rows) - top };
  }

  const styles = StyleSheet.create({
    free: {
      position: 'absolute',
      left: 0,
      right: 0,
      justifyContent: 'center',
      alignItems: 'center',
      overflow: 'hidden',
    },
    freeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens.faint,
    },
    body: {
      flexDirection: 'row',
    },
    canvases: {
      flexDirection: 'row',
      flexGrow: 1,
      minWidth: 0,
    },
    // `.tasks-agenda-canvas` (app.css:2133-2145): this file lays columns out
    // with flex instead of Blade's absolute-over-relative-ruler trick (an
    // equivalent CSS artifact, not a behaviour), so each canvas only needs
    // `flexGrow`/`position:relative` — the blocks inside it are still
    // absolutely positioned, exactly as Blade's are.
    canvas: {
      position: 'relative',
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 0,
      minWidth: 0,
    },
    // `.tasks-agenda-gridline { height: var(--agenda-hour); border-top: 1px
    // solid var(--line); }` (app.css:2156-2161).
    gridline: {
      borderTopWidth: 1,
      borderTopColor: tokens.line,
      overflow: 'hidden',
    },
    // Plan §11: a folded mid-day stretch — the dashed line says hours sit behind it.
    gridlineQuiet: {
      borderStyle: 'dashed',
    },
    gridlineFirst: {
      borderTopColor: tokens['line-strong'],
    },
    // `.tasks-agenda-now` (app.css:2812-2820): 2px solid brick, full width,
    // no height of its own (the border IS the line).
    now: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: 0,
      borderTopWidth: 2,
      borderTopColor: tokens.brick,
    },
    // `.tasks-agenda-now::before` (app.css:2823-2830): an 8px dot centred on
    // the line's own left edge.
    nowDot: {
      position: 'absolute',
      left: -4,
      top: -4,
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: tokens.brick,
    },
  });

  function renderBlock(column: MineAgendaColumn, block: MineAgendaTimedBlock): React.ReactElement {
    const onOpen: (() => void) | undefined =
      block.chip.taskId !== null
        ? () => props.onOpenTask(block.chip.taskId as number)
        : block.chip.kind === 'gcal' || block.chip.kind === 'ics'
          ? block.chip.eventId !== null
            ? () => props.onOpenEvent?.(block.chip.eventId as string)
            : undefined
          : block.chip.kind === 'time_block' && block.chip.blockId !== null
            ? () => props.onOpenBlock?.(block.chip.blockId as string)
            : undefined;

    return (
      <MineAgendaBlock
        key={block.key}
        start={block.start}
        minutes={block.minutes}
        lane={block.lane}
        lanes={block.lanes}
        windowStart={props.windowStart}
        rows={rows}
        hourHeightPx={props.hourHeightPx}
        textScale={props.textScale}
        chip={block.chip}
        vocabulary={props.vocabulary}
        clock={props.clock}
        icon={props.icon}
        pending={block.pending ?? (block.chip.taskId !== null && props.isPending?.(block.chip.taskId) === true)}
        onOpen={onOpen}
        onRowMenu={props.onRowMenu && (() => props.onRowMenu?.(block.chip))}
        onLongPress={props.onRowHold && (() => props.onRowHold?.(block.chip))}
        onPressOut={props.onRowRelease && (() => props.onRowRelease?.(block.chip))}
        holdChip={props.holdChip}
        run={block.run}
        fitShortRows={props.fitShortRows}
        testID={part(`canvas-${column.key}-block-${block.key}`)}
      />
    );
  }

  return (
    <View style={styles.body} testID={props.testID}>
      {props.ruler !== false && (
        <MineAgendaRuler
          hours={props.hours}
          earlyOpen={props.earlyOpen}
          lateOpen={props.lateOpen}
          hourHeightPx={props.hourHeightPx}
          gutterPx={props.gutterPx}
          clock={props.clock}
          fitShortRows={props.fitShortRows}
          testID={props.testID}
        />
      )}

      <View style={styles.canvases} testID={part('canvases')}>
        {props.columns.map((column) => (
          <View key={column.key} style={styles.canvas} dataSet={{ mineAgendaCanvas: column.key, ...(rows === undefined ? {} : { rowTops: rows.join(',') }) }} testID={part(`canvas-${column.key}`)}>
            {Array.from({ length: HOURS_PER_DAY }, (_unused, hour) => hour).map((hour) => (
              <View
                key={hour}
                aria-hidden
                style={[styles.gridline, hour === 0 && styles.gridlineFirst, bandOf(hour) === 'quiet' && styles.gridlineQuiet, { height: rowHeights[hour] }]}
                // `mineAgendaHour` too, not only `band` (parity review #7):
                // `app.css`'s own fold transition names
                // `[data-mine-agenda-folding] [data-mine-agenda-hour]`, which
                // the RULER's own row already carries (below) but this
                // gridline did not — so a fold rolled the ruler smoothly while
                // every gridline snapped straight to its final height, one
                // frame ahead of the blocks still animating across it.
                dataSet={{ band: bandOf(hour), mineAgendaHour: hour, ...(bandOf(hour) === 'quiet' && bandOf(hour - 1) !== 'quiet' ? { mineAgendaQuiet: hour * 60 } : {}) }}
                testID={part(`canvas-${column.key}-gridline-${hour}`)}
              />
            ))}

            {props.free?.map((stretch) => (
              <View key={stretch.start} pointerEvents="none" style={[styles.free, freeBox(stretch.start, stretch.end)]} dataSet={{ planFree: stretch.start }} testID={part(`canvas-${column.key}-free-${stretch.start}`)}>
                <Text style={styles.freeText} numberOfLines={1}>{stretch.label}</Text>
              </View>
            ))}

            {column.blocks.map((block) => renderBlock(column, block))}

            {column.isToday && (
              <View
                aria-hidden
                dataSet={{ mineAgendaNow: '' }}
                style={[styles.now, { top: blockTop(props.nowMinutes, props.windowStart, props.hourHeightPx, rows) }]}
                testID={part(`canvas-${column.key}-now`)}
              >
                <View aria-hidden style={styles.nowDot} />
              </View>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}
