/**
 * Plan my day's clock (`dev-docs/2026-10-01-mobile-plan-my-day.md` §3-§5, B8):
 * the Calendar's one-day agenda — band, early/late folds, grid, pinch, chip
 * drag (`useAgendaDrag`) — with Plan's free-time labels and mid-day quiet
 * folds on top.
 *
 * The folds follow `CalendarScreen.tsx`'s rules: reseeded per day, revealed
 * once work lands in a folded band, never folded shut over work. The window is
 * the reader's work window (`planScreen().window`), not the Calendar's fixed 8-20.
 *
 * Presses: a block chip opens `onBlockMenu` at the finger (iOS long press is
 * `HoldMenu` with `blockGroups`); a task chip opens it, iOS long press is
 * `TaskHold`, Android's is `TaskActions`. A bare block's chip draws no
 * `Pressable` of its own (`MineCalendarChip`'s `interactive`), so a press on
 * the canvas is hit-tested: a block → its menu, a quiet strip → open it, an
 * empty minute on today or later → `onCreateAt`.
 *
 * D7, reversed: a held chip dragged moves it on the same day — iOS through the
 * native menu's own drag, Android by an armed long press whose let-go, never
 * moved, is still the menu. A task takes the clock time, or none on the band
 * (`scheduleTask`, as the Calendar's drop; only with an edit right); a block
 * keeps its length (`onMoveBlock`) and ignores the band. No drag on a past day.
 */

import React, { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Pressable, ScrollView, Text, View, type GestureResponderEvent } from 'react-native';

import { SharedTokens } from '../SharedTokens';
import { HoldMenu } from '../MoreMenu';
import { NATIVE_HOLD, TaskHold } from '../TaskHold';
import { TaskActions } from '../TaskActions';
import { CORNER, pointOf, type Anchor, type MenuGroup } from '../sheets/ContextMenu';
import { RAIL_CLEARANCE } from '../surface';
import { colour, space, text, themed } from '../theme';
import { useApp } from '../state';
import { scheduleTask } from '@piju/core/actions/write';
import type { Card } from '@piju/core/view/cards';
import type { PlanBlock, PlanWindow } from '@piju/core/view/plan';
import type { FeedBlockMeta } from '@piju/core/wire/calendarFeed';
import { clockTime as trimClock } from '@piju/core/when/format';
import { buildAgenda, clampLength, DAY_MINUTES, DEFAULT_MINUTES, hhmm, minutesAt, minutesOf, snap, stripAt } from '@piju/ui/components/app/mine/agendaCalc';
import { MineAgendaGrid, type MineAgendaTimedBlock } from '@piju/ui/components/app/mine/MineAgendaGrid';
import { MineAgendaBand } from '@piju/ui/components/app/mine/MineAgendaBand';
import { MineAgendaFold } from '@piju/ui/components/app/mine/MineAgendaFold';
import type { MineCalendarChipShape, MineChipHold } from '@piju/ui/components/app/mine/MineCalendarChip';
import { planFreeTime } from '@piju/ui/components/app/plan/planFreeTime';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { mineLabels } from '@piju/ui/mine-labels';
import { scheduleStrings } from '@piju/ui/generated/schedule';
import { useAgendaPinch } from './useAgendaPinch';
import { AgendaAim, useAgendaDrag } from './useAgendaDrag';
import { DropArea } from '../dragReorder';
import { AGENDA_HOUR_HEIGHT_DEFAULT, AGENDA_HOUR_HEIGHT_MAX, AGENDA_HOUR_HEIGHT_MIN, writeAgendaHourHeight } from './calendarAgendaZoomMark';
import { blockToChip, cardToChip } from './calendarEvents';
import { chipWords, icon } from './calendarChip';

/** The ⋯ View rows' step (plan §2 #15). */
const ZOOM_STEP_PX = 16;
/** `CalendarScreen.tsx`'s all-day collapse. */
const BAND_MAX_VISIBLE = 6;
/** The hour ruler's width, left of the columns. */
const GUTTER = 46;

/** The ⋯ View rows' handle on the clock's hour height. */
export interface PlanClockZoom {
  /** `null` until the stored height is read: disable both rows. */
  hourHeightPx: number | null;
  /** ±16 px, clamped to 32–96, and stored. */
  step: (by: 1 | -1) => void;
}

export interface PlanClockProps {
  shown: string;
  today: string;
  /** The reader's minute — `useNowMinute()`; read only when `shown === today`. */
  now: number;
  window: PlanWindow;
  /** Any cards; those due on `shown` are drawn (timed on the clock, untimed in the band). */
  cards: readonly Card[];
  /** `useCalendarEvents().chipsFor(shown)`. */
  events: readonly { key: string; chip: MineCalendarChipShape }[];
  /** `planScreen().blocks` — the shown day's. */
  blocks: readonly PlanBlock[];
  /** `useCalendarEvents().blockMeta`: marks a recurring block. */
  blockMeta?: Record<number, FeedBlockMeta>;
  /** The block menu's rows — iOS's native hold menu. */
  blockGroups: (id: number) => MenuGroup[];
  /** A block tapped (both platforms) or held (Android): open `ContextMenu` at `at`. */
  onBlockMenu: (id: number, at: Anchor) => void;
  /** A block dropped at `start` on the shown day, its length kept. */
  onMoveBlock: (block: PlanBlock, start: string) => void;
  onOpenTask: (card: Card) => void;
  /** `useCalendarEvents().open`. */
  onOpenEvent: (key: string) => void;
  /** An empty minute tapped on today or later, snapped to 15. */
  onCreateAt: (hhmm: string) => void;
  zoomRef?: MutableRefObject<PlanClockZoom | null>;
  /** Every hour-height change, for the ⋯ rows' disabled state. */
  onHourHeight?: (px: number | null) => void;
}

export { useNowMinute } from '../useNowMinute';

type Drawn = { key: string; chip: MineCalendarChipShape; pending?: boolean };
/** What a chip drag holds. */
type Moving = { kind: 'task'; card: Card } | { kind: 'block'; block: PlanBlock };

export function PlanClock(props: PlanClockProps): React.ReactElement {
  const { shown, today, now, window: work, cards, events, blocks, blockMeta } = props;
  const app = useApp();
  const t = planCloseT(app.locale);
  const words = chipWords(app.locale);
  const mine = mineLabels(app.locale);
  const isToday = shown === today;

  const dayCards = useMemo(() => cards.filter((card) => card.dueDate === shown), [cards, shown]);
  const cardOf = (id: number | null): Card | undefined => (id === null ? undefined : dayCards.find((card) => card.id === id));

  // ── The day, laid out by `buildAgenda` over the reader's work window.
  const agenda = buildAgenda<Drawn>([shown], () => [
    ...dayCards.map((card) => ({ item: { key: `task:${card.tenantId}:${card.id}`, chip: { ...cardToChip(card, false, app.me), due: null }, pending: card.pending }, time: trimClock(card.dueTime), minutes: card.durationMinutes, title: card.title })),
    ...blocks.map((block) => {
      const task = block.taskId === null ? undefined : cards.find((card) => card.id === block.taskId && card.tenantId === (block.taskTenantId ?? block.tenantId));
      const title = block.taskId === null ? block.title ?? '' : block.taskTitle ?? mine.calendarChrome.taskUnavailable;
      const chip = blockToChip({
        tenant_id: block.tenantId, id: block.id, task_id: block.taskId, title: block.title, block_date: block.day,
        start_time: hhmm(block.start), duration_minutes: block.minutes, completed_at: block.done ? block.day : null,
      }, task, title);

      return { item: { key: `block:${block.tenantId}:${block.id}`, chip: { ...chip, repeats: !!blockMeta?.[block.id]?.recurrence } }, time: hhmm(block.start), minutes: block.minutes, title };
    }),
    ...events.map((event) => ({ item: { key: `event:${event.key}`, chip: event.chip }, time: event.chip.time, minutes: event.chip.minutes ?? null, title: event.chip.title })),
  ], today, now, { start: work.firstHour, end: work.lastHour + 1 });
  const column = agenda.columns[0]!;
  const timed: MineAgendaTimedBlock[] = column.timed.map(({ item, start, minutes, lane, lanes }) => ({ ...item, start, minutes, lane, lanes }));

  // ── Folds: `CalendarScreen.tsx:714-748`.
  const { earlyCount, lateCount } = agenda;
  const [earlyOpen, setEarlyOpen] = useState(agenda.earlyOpen);
  const [lateOpen, setLateOpen] = useState(agenda.lateOpen);
  const [allDayExpanded, setAllDayExpanded] = useState(false);
  /** Quiet runs tapped open, as hour ranges — for the day on screen only. */
  const [opened, setOpened] = useState<{ day: string; ranges: [number, number][] }>({ day: shown, ranges: [] });

  useEffect(() => {
    setEarlyOpen(agenda.earlyOpen);
    setLateOpen(agenda.lateOpen);
    setAllDayExpanded(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  // Reveal, never re-close, once work lands in a folded band.
  useEffect(() => {
    setEarlyOpen((was) => was || earlyCount > 0);
    setLateOpen((was) => was || lateCount > 0);
  }, [earlyCount, lateCount]);

  const windowStart = earlyOpen ? 0 : agenda.earlyMinutes;
  const pinch = useAgendaPinch(app.db, windowStart);
  const { hourHeightPx, setHourHeightPx } = pinch;

  // ── The ⋯ View rows (plan §3).
  const { zoomRef, onHourHeight } = props;
  useEffect(() => { onHourHeight?.(hourHeightPx); }, [hourHeightPx, onHourHeight]);
  if (zoomRef) {
    zoomRef.current = {
      hourHeightPx,
      step: (by) => {
        const next = Math.max(AGENDA_HOUR_HEIGHT_MIN, Math.min(AGENDA_HOUR_HEIGHT_MAX, (hourHeightPx ?? AGENDA_HOUR_HEIGHT_DEFAULT) + by * ZOOM_STEP_PX));

        setHourHeightPx(next);
        void writeAgendaHourHeight(app.db, next);
      },
    };
  }

  // ── Free time and quiet folds (plan §5), from the drawn blocks.
  const free = hourHeightPx === null ? null : planFreeTime({
    hours: agenda.hours,
    workWindow: shown < today ? undefined : { start: work.start, end: work.end },
    blocks: timed,
    // dP:394 — a drawn task's stored length, and whether it has a block of its own today.
    taskFacts: (chip) => {
      const card = cardOf(chip.taskId);

      return card && { durationMinutes: card.durationMinutes, ownBlock: blocks.some((one) => one.taskId === card.id && (one.taskTenantId ?? one.tenantId) === card.tenantId) };
    },
    now: isToday ? now : null,
    hourHeightPx, earlyOpen, lateOpen, t,
  }, opened.day === shown ? opened.ranges : []);

  // ── The drag, on today or later (a past day books nothing either).
  const movable = shown >= today;
  const canMove = (card: Card): boolean => movable && card.canEdit !== false;
  const blockOf = (blockId: string): PlanBlock | undefined => blocks.find((one) => String(one.id) === blockId);
  const drag = useAgendaDrag<Moving>(pinch, {
    windowStart,
    windowEnd: lateOpen ? DAY_MINUTES : agenda.lateMinutes,
    rows: free?.rows,
    span: (held) => (held.kind === 'block'
      ? { from: held.block.start, length: held.block.minutes }
      : { from: minutesOf(held.card.dueTime), length: clampLength(held.card.durationMinutes ?? DEFAULT_MINUTES, 0) }),
    onDrop: (held, outcome) => {
      if (held.kind === 'block') {
        if (outcome.kind === 'clock' && outcome.start !== held.block.start) props.onMoveBlock(held.block, hhmm(outcome.start));
        return;
      }

      const time = outcome.kind === 'band' ? null : hhmm(outcome.start);
      const { card } = held;

      if (trimClock(card.dueTime) === time) return;
      // A refused write changes nothing on screen, as the Calendar's drop.
      scheduleTask(app.db, card.tenantId, card.id, { due_date: shown, due_time: time }).then(() => app.touch(), () => {});
    },
  });

  // ── Presses. The finger's point, for a menu at it (`onRowHold` carries no event).
  const touch = useRef<Anchor>(CORNER);
  /** The canvas's left in the window and its width: `pressCanvas` reads the lane off the finger's x. */
  const canvasRef = useRef<View>(null);
  const canvasBox = useRef({ left: 0, width: 0 });
  const [acting, setActing] = useState<{ card: Card; at: Anchor } | null>(null);
  const blockMenu = (blockId: string): void => props.onBlockMenu(Number(blockId), touch.current);
  /** Android: a held block arms its drag, or opens its menu where it cannot move. */
  const holdBlock = (blockId: string): void => {
    const block = blockOf(blockId);

    if (block && movable) drag.arm({ kind: 'block', block }); else blockMenu(blockId);
  };
  const hold = (chip: MineCalendarChipShape): void => {
    if (chip.blockId !== null) { holdBlock(chip.blockId); return; }
    const card = cardOf(chip.taskId);

    if (card && canMove(card)) drag.arm({ kind: 'task', card });
    else if (card) setActing({ card, at: touch.current });
  };
  /** Android: the let-go of an armed press never moved is the menu it always was. */
  const letGo = (is: (held: Moving) => boolean): void => {
    const held = drag.release(is);

    if (held?.kind === 'block') blockMenu(String(held.block.id));
    else if (held) setActing({ card: held.card, at: touch.current });
  };
  const release = (chip: MineCalendarChipShape): void => letGo((held) => (held.kind === 'block' ? String(held.block.id) === chip.blockId : chip.blockId === null && held.card.id === chip.taskId));
  const holdChip: MineChipHold | undefined = NATIVE_HOLD ? (chip, node, style) => {
    if (chip.blockId !== null) {
      const block = blockOf(chip.blockId);

      return <HoldMenu groups={props.blockGroups(Number(chip.blockId))} drag={block && drag.hold({ kind: 'block', block }, movable)} style={style}>{node}</HoldMenu>;
    }
    const card = cardOf(chip.taskId);

    return card ? <TaskHold card={card} onOpen={() => props.onOpenTask(card)} style={style} drag={drag.hold({ kind: 'task', card }, canMove(card))}>{node}</TaskHold> : node;
  } : undefined;
  const openTask = (id: number): void => { const card = cardOf(id); if (card) props.onOpenTask(card); };

  /** A press on the canvas, outside any pressable chip: `CalendarScreen.tsx`'s pinch offset, then what is at that minute. */
  function pressCanvas(event: GestureResponderEvent, held: boolean): void {
    const at = pointOf(event);

    if (hourHeightPx === null || at === undefined) return;

    const offset = pinch.scrollYRef.current + (at.y - pinch.wrapperPageYRef.current) - pinch.gridTopRef.current;
    const rows = free?.rows;
    const strip = stripAt(offset, hourHeightPx, rows);

    if (strip !== null) {
      const run = free?.runs.find(([from]) => from * 60 === strip);

      if (run && !held) setOpened((was) => ({ day: shown, ranges: [...(was.day === shown ? was.ranges : []), run] }));
      return;
    }

    const minute = minutesAt(offset, hourHeightPx, windowStart, rows);
    // The finger's share of the columns' width (the gutter left of them); two blocks side by side answer by lane. Unmeasured: no lane.
    const columns = canvasBox.current.width - GUTTER;
    const across = columns > 0 ? Math.min(0.9999, Math.max(0, (at.x - canvasBox.current.left - GUTTER) / columns)) : null;
    const covers = timed.filter((one) => minute >= one.start && minute < one.start + one.minutes && (across === null || (across >= one.lane / one.lanes && across < (one.lane + 1) / one.lanes)));
    const hit = covers.find((one) => one.chip.blockId !== null) ?? covers[0];

    touch.current = at;
    if (hit) { if (hit.chip.blockId !== null) (held ? holdBlock : blockMenu)(hit.chip.blockId); return; }
    if (!held && shown >= today) props.onCreateAt(hhmm(Math.min(1425, snap(minute, 15))));
  }

  return (
    <View
      ref={pinch.wrapRef}
      style={styles.wrap}
      {...pinch.panHandlers}
      onTouchStart={(event) => {
        touch.current = pointOf(event) ?? touch.current;
        // One finger down is a new press: a hold left armed by a chip that unmounted is stale. The press that arms is yet to come.
        if (event.nativeEvent.touches?.length === 1) drag.disarm();
      }}
      onLayout={() => { pinch.wrapRef.current?.measureInWindow((_x, y) => { pinch.wrapperPageYRef.current = y; }); }}
      testID="plan-clock-pinch"
    >
      <ScrollView
        ref={pinch.scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.body}
        onScroll={(event) => { pinch.scrollYRef.current = event.nativeEvent.contentOffset.y; }}
        scrollEventThrottle={16}
        scrollEnabled={!pinch.pinching && !drag.lifting}
        {...drag.scroll}
        testID="plan-clock-scroll"
      >
        <SharedTokens>
          <DropArea zone={drag.zone}>
          {blocks.length === 0 && !timed.some((one) => one.chip.taskId !== null) ? <Text style={[text.small, styles.empty]} testID="plan-clock-empty">{t('mobile_plan_day_empty')}</Text> : null}

          <View onLayout={(event) => { drag.bandBottomRef.current = event.nativeEvent.layout.y + event.nativeEvent.layout.height; }} testID="plan-clock-band-box">
          <MineAgendaBand
            allDayLabel={scheduleStrings[app.locale]?.all_day ?? scheduleStrings.en.all_day}
            columns={[{
              date: shown,
              chips: column.allDay.map((one) => one.chip),
              collapse: { maxVisible: BAND_MAX_VISIBLE, expanded: allDayExpanded, onToggleMore: () => setAllDayExpanded(true), moreLabel: (hidden) => mine.others(hidden) },
            }]}
            gutterPx={GUTTER}
            vocabulary={words}
            icon={icon}
            isPending={(id) => cardOf(id)?.pending ?? false}
            onOpenTask={openTask}
            onOpenEvent={props.onOpenEvent}
            onRowHold={NATIVE_HOLD ? undefined : hold}
            onRowRelease={NATIVE_HOLD ? undefined : release}
            holdChip={holdChip}
            compactChips
            testID="plan-clock-band"
          />
          </View>

          <MineAgendaFold
            band="early"
            gutterPx={GUTTER}
            open={earlyOpen}
            disabled={earlyCount > 0 && earlyOpen}
            count={earlyCount}
            showLabel={mine.showEarlierHours}
            hideLabel={mine.hideEarlierHours}
            icon={icon}
            onPress={() => { if (!(earlyCount > 0 && earlyOpen)) setEarlyOpen((was) => !was); }}
            testID="plan-clock-fold-early"
          />

          {/* Held, not flashed: no grid until the stored height answers (`useAgendaPinch`). */}
          <Pressable
            ref={canvasRef}
            onLayout={(event) => {
              pinch.gridTopRef.current = event.nativeEvent.layout.y;
              canvasBox.current.width = event.nativeEvent.layout.width;
              canvasRef.current?.measureInWindow((x) => { canvasBox.current.left = x; });
            }}
            onPress={(event) => pressCanvas(event, false)}
            onLongPress={NATIVE_HOLD ? undefined : (event) => pressCanvas(event, true)}
            onPressOut={NATIVE_HOLD ? undefined : () => letGo((held) => held.kind === 'block')}
            accessible={false}
            testID="plan-clock-canvas"
          >
            {hourHeightPx !== null && free !== null && (
              <MineAgendaGrid
                hours={free.hours}
                free={free.free}
                windowStart={windowStart}
                earlyOpen={earlyOpen}
                lateOpen={lateOpen}
                hourHeightPx={hourHeightPx}
                nowMinutes={now}
                columns={[{ key: shown, isToday, blocks: timed }]}
                gutterPx={GUTTER}
                vocabulary={words}
                clock={app.clockFormat}
                icon={icon}
                isPending={(id) => cardOf(id)?.pending ?? false}
                onOpenTask={openTask}
                onOpenEvent={props.onOpenEvent}
                onOpenBlock={blockMenu}
                onRowHold={NATIVE_HOLD ? undefined : hold}
                onRowRelease={NATIVE_HOLD ? undefined : release}
                holdChip={holdChip}
                fitShortRows
                testID="plan-clock"
              />
            )}
            <AgendaAim aim={drag.aim} windowStart={windowStart} hourHeightPx={hourHeightPx} rows={free?.rows} clock={app.clockFormat} testID="plan-clock-aim" />
          </Pressable>

          <MineAgendaFold
            band="late"
            gutterPx={GUTTER}
            open={lateOpen}
            disabled={lateCount > 0 && lateOpen}
            count={lateCount}
            showLabel={mine.showLaterHours}
            hideLabel={mine.hideLaterHours}
            icon={icon}
            onPress={() => { if (!(lateCount > 0 && lateOpen)) setLateOpen((was) => !was); }}
            testID="plan-clock-fold-late"
          />
          </DropArea>
        </SharedTokens>
      </ScrollView>

      {acting ? <TaskActions card={acting.card} at={acting.at} onOpen={() => props.onOpenTask(acting.card)} onClose={() => setActing(null)} /> : null}
    </View>
  );
}

const styles = themed(() => ({
  wrap: { flex: 1 },
  scroll: { flex: 1 },
  body: { paddingHorizontal: space.lg, paddingBottom: RAIL_CLEARANCE },
  empty: { color: colour.faint, paddingBottom: space.sm },
}));
