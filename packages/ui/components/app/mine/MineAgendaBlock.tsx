/**
 * One positioned block on the clock, plus its two resize grips — the Tier A
 * twin of `agenda-block.blade.php` (218L), reused by both `agenda.blade.php`
 * (day) and `agenda-days.blade.php` (days; `isToday` is the COLUMN's there,
 * never the page's — that distinction is `MineAgendaGrid.tsx`'s to make,
 * this file only draws what it is handed).
 *
 * ⚠️ THE SPLIT THE WHOLE FILE IS BUILT AROUND: GEOMETRY ON THE WRAPPER,
 * IDENTITY ON THE CHIP (contract §0). Blade puts `--start`/`--minutes`/
 * `--left`/`--width` on `.tasks-agenda-block` and `data-block-id` (or
 * `data-task-id`) on the `.tasks-calendar-item` INSIDE it, because "a press
 * on the foot grip — a sibling of the chip inside that wrapper — reaches
 * nothing by climbing" (`agenda.js:1486-1500`). This file's own wrapper
 * `View` carries `data-mine-agenda-block`/`data-start`/`data-minutes` and
 * every pixel of `top`/`height`/`left`/`width`; the chip is rendered by
 * `MineCalendarChip` UNCHANGED, which already stamps `data-mine-cal-chip`
 * plus `data-task-id`/`data-block-id`/`data-event-id` on ITS OWN root
 * (`MineCalendarChip.tsx:587-616,858`) — nothing here needs to repeat that
 * work, only avoid smearing it onto the wrapper by mistake.
 *
 * ⚠️ TIER A CANNOT READ `--agenda-hour`, SO `hourHeightPx` IS A PROP. Every
 * pixel this file computes — `top`/`height` and the `.is-brief`/`.is-snug`
 * thresholds — goes through `agendaCalc.ts`'s `blockTop`/`blockHeight`/
 * `isBrief`/`isSnug`, fed by this one number. Batch Z's zoom stepper
 * (`useMineAgendaZoom.ts`) is the intended source; this file does not care
 * where the number comes from, only that it is pixels-per-hour.
 *
 * ⚠️ BOTH GRIPS ARE DRAWN AT EVERY LENGTH, INCLUDING A BLOCK TOO SHORT TO
 * SHOW ITS FACTS — measured on the fixture set (a 15-minute, `.is-brief
 * .is-snug` block still carries both). What this file does NOT reproduce is
 * `app.css:2735`'s own COARSE-POINTER-ONLY rule hiding the head grip once
 * `.is-snug` (`(hover: none), (pointer: coarse)`), because `@piju/ui` has no
 * portable way to ask "is the pointer coarse" — there is no media-query
 * primitive in `packages/ui`. Both grips are simply always present here;
 * a host that wants the coarse-pointer-only hide back can pass its own
 * media query result down as a style override. Grips ARE still gated on
 * editability, exactly as Blade gates them (`agenda-block.blade.php:76`:
 * `$blockId !== null || ($chip['id'] !== null && ($chip['can_edit'] ??
 * $canEdit))`) — a block is always draggable regardless of `can_edit`
 * (contract §0's own warning: "a block has no `can_edit` and is still
 * draggable"), a task chip needs its own resolved `chip.canEdit`.
 *
 * ⚠️ THE CHIP DRAWS NO ROW MENU OF ITS OWN INSIDE A BLOCK — `offerRowMenu`
 * is passed `false` unconditionally, matching `agenda-block.blade.php:57`'s
 * own `@include('calendar-chip', ['chip'=>$chip])` (no `rowMenu` key, so
 * `calendar-chip.blade.php`'s own default of `false` applies). THIS FILE
 * draws the row-menu button instead, one level up on the wrapper, exactly
 * as `agenda-block.blade.php:156-207` does — task-flavoured
 * (`data-row-menu-for`, reusing `MineCalendarChip.tsx`'s own established
 * name) when `chip.taskId !== null`, block-flavoured (`data-row-menu-block`,
 * new — flagged per the contract's own rule) when `chip.blockId !== null`.
 * ⚠️ NEITHER FIRES FOR A GOOGLE/ICS EVENT DRAWN AS A TIMED BLOCK — verified
 * against Blade, not assumed: `agenda-block.blade.php`'s two gates are
 * `$chip['id'] !== null` (task only; `props.ts`'s own `MineCalendarChip.id`
 * docblock: "a Google/subscribed event has `id: null`") and `$blockId !==
 * null`, so an event chip satisfies neither and gets NO row-menu at all
 * inside the agenda specifically — a real, if easy to miss, Blade behaviour,
 * reproduced here rather than "fixed," since nothing in the brief asks for
 * a third flavour and inventing one would be a silent feature add, not a
 * port.
 *
 * ⚠️ `data-agenda-when`/`data-agenda-at` — RESOLVED, STAGE 4B FIX ROUND
 * (parity review #6). `MineCalendarChip.tsx` now takes `agendaWhen`/
 * `agendaAt` booleans precisely because neither can be left to CSS: that
 * file renders both nodes' `display: none` (`styles.hidden`) INLINE, which no
 * stylesheet selector can ever beat regardless of specificity — so
 * `app.css:1935-1936`'s own `[data-mine-agenda-brief] [data-agenda-when]
 * { display: inline }` could never win on a non-brief block, which is
 * exactly the defect the review measured (every block losing its duration).
 * This file passes `agendaWhen` unconditionally (Blade shows the duration on
 * every agenda block, brief or not — `app.css:2694`) and `agendaAt={brief}`
 * (Blade shows the start clock only once the facts row is gone — `app.css
 * :2681`), both computed below, already, for `isBrief()`.
 *
 * ⚠️ `.is-brief`'S OWN "HIDE THE FACTS ROW" NEEDED NO PROP, IN THE END.
 * Blade drops `.tasks-fact` entirely under `.is-brief` (`app.css:2429-2431`)
 * so a 15-minute block reads one line, `13:00 ⧗ Stand-up 15m`; the React
 * twin already reaches every fact node by attribute
 * (`[data-mine-agenda-block][data-mine-agenda-brief] [data-fact] { display:
 * none }`, this codebase's own agenda stylesheet section) because a fact
 * carries `data-fact` unconditionally and `styles.hidden` only when ITS OWN
 * value is absent — never unconditionally, unlike `agenda-at`/`agenda-when`
 * above — so there is no competing inline style for that CSS rule to lose
 * to. `isBrief()`/`isSnug()` are computed here and stamped onto the wrapper
 * as `data-mine-agenda-brief`/`data-mine-agenda-snug` (not in the contract's
 * §0 table — flagged; named to match the wrapper's own `data-mine-agenda-*`
 * siblings rather than Blade's bare `.is-brief`/`.is-snug` classes) purely so
 * that CSS rule has something to select — this file decides nothing about
 * what disappears under brief. ⚠️ NO `overflow: 'hidden'` ON THE
 * WRAPPER TO FAKE IT — Blade's own `.tasks-agenda-block` (`app.css:2166-
 * 2179`) carries no `overflow` at all, so a short block's contents are free
 * to spill visually rather than being clipped, and the two grips plus the
 * row-menu button must stay reachable at every length (contract: "both
 * grips are drawn at every length"); a wrapper that clips would cut a
 * 22.4px row-menu button off a block shorter than that at a small hour
 * height.
 *
 * ⚠️ THE RUN CLUSTER (▶/■/✕) IS SUPPORTED, NOT WIRED. Blade draws it
 * (`agenda-block.blade.php:266-273`) whenever `isToday && timeBlocks &&
 * blockId !== null && block_task !== null`, and nothing in the contract's
 * §5 batch list owns the ticking/POST-start/stop/discard half of that — it
 * is page-wide state (`resources/js/ui/app/run/RunChip.tsx`'s own docblock:
 * "a run drawn per chip would be the same fact written a dozen times"), not
 * a per-block concern this file could resolve alone. This file accepts an
 * optional, already-resolved `run` prop and renders the EXISTING
 * `RunChip` component (built for Home, generic in its own right) when
 * handed one; the caller decides whether the gate holds and supplies
 * `state`/`face`/the three callbacks — this file adds no gate of its own,
 * matching `RunChip.tsx`'s own "the caller's gate, not this file's" rule.
 * Flagged in this batch's report for whoever owns the ticking half.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { blockHeight, blockTop, isBrief, isSnug, lanePercent } from '@piju/ui/components/app/mine/agendaCalc';
import { MineCalendarChip, type MineCalendarChipShape, type MineCalendarChipVocabulary, type MineChipHold } from '@piju/ui/components/app/mine/MineCalendarChip';
import { RunChip, type RunChipProps } from '../run/RunChip';

export interface MineAgendaBlockProps {
  /** Minutes from midnight this block starts at — `data-start`, and the `top` formula's own numerator. */
  start: number;
  /** The block's length in minutes — `data-minutes`, and the `.is-brief`/`.is-snug` thresholds' own input. */
  minutes: number;
  /** This block's lane index within its overlap cluster — `agendaCalc.layout()`'s own output shape, field for field; the wire's `MineAgendaTimedChip.lane` already carries it. */
  lane: number;
  /** The cluster's lane count. `1` draws a full-width block. */
  lanes: number;
  /** Minutes from midnight the drawn grid begins at — `MineDayAgenda.windowStart`/`MineDaysAgenda.windowStart` off the wire, verbatim. */
  windowStart: number;
  /** Cumulative hour-row tops when a mid-day stretch is folded (plan §11) — `agendaCalc.agendaRowTops()`. Absent, the linear formula. */
  rows?: readonly number[];
  /** Pixels one hour of the grid draws as — see this file's own top docblock. */
  hourHeightPx: number;
  /**
   * The root font-size ratio the "text size" appearance setting put in
   * force — `agendaCalc.ts`'s `isBrief()`/`isSnug()` own `textScale`
   * parameter, forwarded. Defaults to `1` (the product's own size); the web
   * host measures the real value (`useRootTextScale.ts`), native has no such
   * setting and passes nothing.
   */
  textScale?: number;
  /** The chip drawn inside — passed to `MineCalendarChip` with `offerRowMenu` forced `false`; see this file's own top docblock. */
  chip: MineCalendarChipShape;
  vocabulary: MineCalendarChipVocabulary;
  /**
   * `24h` or `12h` (plan D9/D10), forwarded straight to `MineCalendarChip`.
   * Defaults to `24h`, which reproduces every existing caller's output
   * unchanged.
   */
  clock?: '24h' | '12h';
  icon: (glyph: string) => React.ReactNode;
  /** The outbox mark — `MineCalendarChipProps.pending`, forwarded unchanged. */
  pending?: boolean;
  onOpen?: () => void;
  /** The wrapper's OWN row-menu press — never the chip's, which draws none inside a block. Absent renders no button, matching a chip that is neither a task nor a block. */
  onRowMenu?: () => void;
  /** `MineCalendarChipProps.onLongPress`, forwarded. */
  onLongPress?: () => void;
  /** `MineCalendarChipProps.onPressOut`, forwarded. */
  onPressOut?: () => void;
  /** `MineAgendaGridProps.holdChip`, for this block's chip. */
  holdChip?: MineChipHold;
  /**
   * Already-resolved run-timer props, or absent to draw no cluster at all.
   * See this file's own top docblock — the gate and the ticking state are
   * the caller's, not this file's.
   */
  run?: Omit<RunChipProps, 'testID'>;
  /** `MineAgendaGridProps.fitShortRows`, forwarded. */
  fitShortRows?: boolean;
  testID?: string;
}

/** A brief block's floor under `fitShortRows`: its one title line (15.12) plus border and foot. */
const ONE_LINE_PX = 18;

const GLYPH = {
  rowMenu: 'fas fa-ellipsis',
};

export function MineAgendaBlock(props: MineAgendaBlockProps): React.ReactElement {
  const tokens = useTokens();
  const { chip } = props;
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const top = blockTop(props.start, props.windowStart, props.hourHeightPx, props.rows);
  const height = props.rows === undefined ? blockHeight(props.minutes, props.hourHeightPx) : blockTop(props.start + props.minutes, props.windowStart, props.hourHeightPx, props.rows) - top;
  const { left, width } = lanePercent(props.lane, props.lanes);
  const brief = isBrief(props.minutes, props.hourHeightPx, props.textScale);
  const snug = isSnug(props.minutes, props.hourHeightPx, props.textScale);
  const oneLine = props.fitShortRows === true && brief;

  // ⚠️ D4, FIX-OF-THE-FIX ROUND — TRACKED HERE, NOT LEFT UNCONDITIONAL.
  // `app.css:1942-1944`: `[data-mine-agenda-grip] { opacity: 0 }` at rest,
  // lifted to `.55` only `[data-mine-agenda-block]:hover`. The previous style
  // set `opacity: 0.55` on the grip UNCONDITIONALLY — an inline value a
  // stylesheet can never beat regardless of specificity — so both grips sat
  // at `.55` with no hover at all (measured). `View` has no `:hover`
  // pseudo-class of its own in `@piju/ui`; `onPointerEnter`/`onPointerLeave`
  // is "the only way a non-pressable box here can answer a hover"
  // (`packages/ui/primitives.tsx`'s own `ViewProps` docblock) — used on the
  // WRAPPER below, never on a grip itself, matching the CSS rule's own
  // ancestor selector.
  const [hovered, setHovered] = useState(false);

  // `agenda-block.blade.php:76` — see this file's own top docblock.
  const showGrips = chip.blockId !== null || (chip.taskId !== null && chip.canEdit);

  // `agenda-block.blade.php:156,200` — task-flavoured OR block-flavoured,
  // never both (a block chip never also carries a task id — the
  // Structural identity rule), never for a Google/ics event.
  // No ⋯ when the host passes no `onRowMenu`: the phone's long press is the menu.
  const rowMenuFlavour: 'task' | 'block' | null = props.onRowMenu === undefined ? null : chip.taskId !== null ? 'task' : chip.blockId !== null ? 'block' : null;

  const hold = (face: React.ReactElement): React.ReactElement => (props.holdChip ? props.holdChip(chip, face, styles.fill) : face);

  const styles = StyleSheet.create({
    // `.tasks-agenda-block` (app.css:2166-2179): `position:absolute;
    // padding:0 3px 1px 0`. `top`/`height`/`left`/`width` are computed per
    // instance below, never in this static sheet — they change every drag
    // frame and every zoom step.
    block: {
      position: 'absolute',
      paddingTop: 0,
      paddingRight: 3,
      paddingBottom: 1,
      paddingLeft: 0,
    },
    // The painted face fills the scheduled interval, including before hover.
    fill: {
      height: '100%',
    },
    chip: {
      height: '100%',
      overflow: 'hidden',
      alignItems: 'flex-start',
      paddingVertical: 4.8,
      paddingHorizontal: 8,
    },
    chipOneLine: {
      paddingVertical: 0,
    },
    // `.tasks-agenda-grip` (app.css:2549-2556 outline): 8px tall, full
    // width, `cursor:ns-resize` (web-only; no portable cursor primitive, and
    // `cursor` is REFUSED by `@piju/ui`'s own style guard regardless).
    //
    // ⚠️ `opacity: 0` HERE, NOT `.55` — the REST state (`app.css:1942`).
    // `gripVisible` below is the hover-lifted `.55` (`app.css:1943-1944`),
    // applied only while `hovered`; see this file's own top-of-component note.
    grip: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: 8,
      opacity: 0,
    },
    gripVisible: {
      opacity: 0.55,
    },
    gripTop: {
      top: 0,
    },
    gripBottom: {
      bottom: 0,
    },
    // `.tasks-agenda-rowmenu` (app.css:2204-2208): `position:absolute;
    // top:1px;right:4px`.
    // `.tasks-rowmenu` (app.css:12651-12667): opacity `.45` at rest.
    // `.tasks-agenda-block:hover .tasks-rowmenu` (app.css:12679) and
    // `.tasks-rowmenu:hover` (app.css:12681-12685) both lift it to `1` — the
    // wrapper's own `hovered` (tracked above, for the grips) covers the
    // first, the button's own `state.hovered` the second; `rowMenuHover`
    // restates that second rule's `background: var(--surface-2)` too. Its
    // `color: var(--ink)` is left to the glyph's own resting `faint` —
    // `MineListRow.tsx`'s `toolButtonHot` is the same call for the identical
    // class, and a Tier A `Text`'s `color` cannot inherit from a hovered
    // ancestor the way the DOM icon does.
    rowMenuButton: {
      position: 'absolute',
      top: 1,
      right: 4,
      width: 22.4,
      height: 22.4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 4,
      opacity: 0.45,
    },
    rowMenuButtonOn: {
      opacity: 1,
    },
    rowMenuButtonHover: {
      backgroundColor: tokens['surface-2'],
    },
    rowMenuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      color: tokens.faint,
    },
    // The run cluster sits clear of the ⋯ button (`app.css:12455-12464`'s
    // own coarse-pointer `right:36px`); given no row-menu button on a block
    // wearing a run cluster is impossible (a run needs `block_task`, and a
    // linked task still gets the block-flavoured ⋯), this leaves the same
    // clearance at every pointer type rather than only the coarse one.
    runWrap: {
      position: 'absolute',
      top: 1,
      right: 30,
    },
  });

  return (
    <View
      style={[styles.block, { top, height: oneLine ? Math.max(height, ONE_LINE_PX) : height, left: `${left}%`, width: `${width}%` }]}
      dataSet={{
        mineAgendaBlock: '',
        start: props.start,
        minutes: props.minutes,
        // Not in the contract's §0 table — added so `isBrief()`/`isSnug()`
        // are at least visible in the DOM/to a test; see this file's own
        // top docblock for why no CSS/style reads them back yet.
        ...(brief ? { mineAgendaBrief: '' } : {}),
        ...(snug ? { mineAgendaSnug: '' } : {}),
      }}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      testID={props.testID}
    >
      {hold(<MineCalendarChip
        chip={chip}
        style={[styles.chip, oneLine && styles.chipOneLine]}
        compactChips={oneLine}
        offerRowMenu={false}
        pending={props.pending}
        vocabulary={props.vocabulary}
        clock={props.clock}
        icon={props.icon}
        // Parity review #6 — see this file's own top docblock. Every agenda
        // block shows its duration; only a brief one also shows its start
        // clock, since that is the one case the facts row (which would
        // otherwise say the same minute) is gone.
        agendaWhen
        agendaAt={brief}
        onOpen={props.onOpen}
        onLongPress={props.onLongPress}
        onPressOut={props.onPressOut}
        testID={part('chip')}
      />)}

      {/* Top-then-bottom, deliberately — Blade draws them in this order so a
          test can slice from `.tasks-agenda-block` to the first grip and
          prove the chip carries no handle of its own
          (`agenda-block.blade.php:87-94`). */}
      {showGrips && <View aria-hidden style={[styles.grip, styles.gripTop, hovered && styles.gripVisible]} dataSet={{ mineAgendaGrip: 'top' }} testID={part('grip-top')} />}
      {showGrips && <View aria-hidden style={[styles.grip, styles.gripBottom, hovered && styles.gripVisible]} dataSet={{ mineAgendaGrip: 'bottom' }} testID={part('grip-bottom')} />}

      {rowMenuFlavour !== null && (
        <Pressable
          role="button"
          accessibilityLabel={props.vocabulary.rowMenu}
          title={props.vocabulary.rowMenu}
          aria-haspopup="true"
          dataSet={
            rowMenuFlavour === 'block'
              ? { rowMenu: '', rowMenuBlock: chip.blockId ?? '' }
              : { rowMenu: '', rowMenuFor: String(chip.taskId ?? '') }
          }
          onPress={() => props.onRowMenu?.()}
          style={(state) => [styles.rowMenuButton, (hovered || state.hovered) && styles.rowMenuButtonOn, state.hovered && styles.rowMenuButtonHover]}
          testID={part('menu')}
        >
          <Text style={styles.rowMenuGlyph}>{props.icon(GLYPH.rowMenu)}</Text>
        </Pressable>
      )}

      {props.run !== undefined && (
        <View style={styles.runWrap} testID={part('run-wrap')}>
          {/* `.tasks-agenda-block:hover .tasks-run-press` (app.css:12770-
              12772, `RunChip.tsx`'s own docblock) — the wrapper's own
              `hovered`, already tracked above for the grips, is the identical
              ancestor-hover signal this cluster's `revealed` prop asks for. */}
          <RunChip {...props.run} revealed={hovered} testID={part('run')} />
        </View>
      )}
    </View>
  );
}
