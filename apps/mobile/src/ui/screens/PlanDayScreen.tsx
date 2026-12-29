/**
 * Plan my day (`dev-docs/2026-10-01-mobile-plan-my-day.md` §3-§5, B9) — the
 * screen web `/plan` and desktop `views/Plan.tsx` already have, on a phone.
 *
 * ⚠️ DESKTOP `views/Plan.tsx` IS THE REFERENCE for the reads, the booking
 * length and slot, and the week strip; `useBlockMenu.tsx` for the block menu's
 * rows and their order. Where the phone differs (D1, A2, A4):
 *
 * - The body is two segments, Day | Waiting, both kept mounted (the hidden one
 *   is `display: 'none'`) so the backlog's tab and filter survive a switch.
 * - A Waiting row's tap opens `whenSheet` in booking mode — there is no drag.
 *   Its long press is `ContextMenu` at the finger, the four desktop rows.
 * - A block's menu is one builder, `blockGroups`, feeding `PlanClock`'s iOS
 *   `HoldMenu` and the tap/Android `ContextMenu` alike. Every act re-finds the
 *   block with `bookedBlock` at press time, which survives `-seq` adoption —
 *   a block dragged on the clock (`onMoveBlock`) too.
 *
 * Everything but the facts, the reviews, AI and repeat works offline: every
 * write is a queued command. The facts answer is dropped unless it is about
 * the day still on screen (dP's `answer.day === shown`).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';

import { PlanBacklog, type PlanBacklogProps } from '@piju/ui/components/app/plan/PlanBacklog';
import { DayPriorityRow } from '@piju/ui/components/app/home/HomeIntentions';
import { PlanCapacity } from '@piju/ui/components/app/plan/PlanCapacity';
import { PlanStepper } from '@piju/ui/components/app/plan/PlanStepper';
import { PlanWeekStrip, type PlanWeekStripPill } from '@piju/ui/components/app/plan/PlanWeekStrip';
import { planHeadCapacityTexts, planPillDayNumber, planPillDow, planPillSaid, planPillTotalText } from '@piju/ui/components/app/plan/planHeadFormat';
import { remainingMinutesFor, wantedMinutesFor } from '@piju/ui/components/app/plan/planRow';
import { clockOf, readFields } from '@piju/ui/components/app/plan/PlanAtFields';
import { hhmm, minutesOf } from '@piju/ui/components/app/mine/agendaCalc';
import type { BlockRepeatLabels } from '@piju/ui/components/app/blockRepeatSpec';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { taskDetailLabels } from '@piju/ui/task-detail-labels';
import { homeLabels } from '@piju/ui/home-labels';
import type { Card } from '@piju/core/view/cards';
import { bookedBlock, nextSlot, planScreen, type PlanBlock, type PlanPile } from '@piju/core/view/plan';
import { dayFocus, PRIORITY_MAX } from '@piju/core/view/dayFocus';
import { addDays, isDay, weekStart } from '@piju/core/when/day';
import { datedDay } from '@piju/core/when/format';
import {
  completeTask, completeTimeBlock, createTimeBlock, deleteTimeBlock, moveTimeBlock, resizeTimeBlock, type Schedule,
} from '@piju/core/actions/write';
import { readMark, writeMark } from '@piju/core/store/store';
import { OnlineError, planFacts, post, type PlanFacts } from '@piju/core/wire/online';
import { mintIdempotencyKey } from '@piju/core/wire/batch';

import { SharedTokens } from '../SharedTokens';
import { HeaderIcon, MoreMenu, headerButton, headerMenu } from '../MoreMenu';
import { ContextMenu, CORNER, pointOf, type Anchor, type MenuGroup, type MenuItem } from '../sheets/ContextMenu';
import { useSheet } from '../sheets/host';
import { openCapture } from '../sheets/CaptureSheet';
import type { WhenSheetProps } from '../sheets/WhenSheet';
import { Muted, useDone, useNotice, useOpenFocus } from '../parts';
import { deviceRandomBytes } from '../platform';
import { strings } from '../strings';
import { colour, radius, space, text, themed } from '../theme';
import { useApp, useView } from '../state';
import { LensNote, useWorkspaceLens } from '../workspaceLens';
import { useDeviceEvents } from '../useDeviceEvents';
import { useCalendarEvents } from './calendarEvents';
import { PlanClock, useNowMinute, type PlanClockZoom } from './PlanClock';
import { phoneDayFocus, useDayFocusRow } from './homeExtras';
import { planGlyph, Unavailable } from './PlanCloseScreen';
import type { BlockRepeatRule } from './BlockRepeatScreen';
import { AGENDA_HOUR_HEIGHT_MAX, AGENDA_HOUR_HEIGHT_MIN } from './calendarAgendaZoomMark';

const PILES: PlanPile[] = ['overdue', 'today', 'week', 'undated'];
/** dP's `localStorage['app.plan.week']`, per device in `marks`. */
const WEEK_FULL_MARK = 'plan_week_full';
const ref = (card: { tenantId: number; id: number }): string => `${card.tenantId}:${card.id}`;

export interface PlanDayRepeat { block: { id: number }; rule: BlockRepeatRule | null; labels: BlockRepeatLabels }

export function PlanDayScreen({ day, onOpen, onOpenClose, onOpenWeek, onOpenAi, onOpenRepeat }: {
  day?: string;
  onOpen: (task: { tenantId: number; id: number }) => void;
  onOpenClose: () => void;
  onOpenWeek: (which: 'open' | 'close', monday: string) => void;
  onOpenAi: () => void;
  onOpenRepeat: (params: PlanDayRepeat) => void;
}): React.ReactElement {
  const app = useApp();
  const t = useMemo(() => planCloseT(app.locale), [app.locale]);
  const needsConnection = taskDetailLabels(app.locale).needsConnection;
  const navigation = useNavigation();
  const lens = useWorkspaceLens();
  const say = useDone();
  const notice = useNotice();
  const openFocus = useOpenFocus();
  const openWhen = useSheet<WhenSheetProps>('whenSheet');
  const transport = app.offline ? null : app.transport;
  const today = app.today;

  const [shown, setShown] = useState(() => (isDay(day) ? day : app.today));
  // dP: the shown day follows midnight only when it WAS today.
  const lastToday = useRef(app.today);
  useEffect(() => {
    const was = lastToday.current;

    lastToday.current = app.today;
    setShown((now) => (now === was ? app.today : now));
  }, [app.today]);

  const [segment, setSegment] = useState<'day' | 'waiting'>('day');
  const [retry, setRetry] = useState(0);
  const [menu, setMenu] = useState<{ groups: MenuGroup[]; at: Anchor } | null>(null);
  const touch = useRef<Anchor>(CORNER);
  const busy = useRef(false);
  const zoomRef = useRef<PlanClockZoom | null>(null);
  const [hourHeight, setHourHeight] = useState<number | null>(null);

  // ── The week's meetings (dP:113-114) and the clock's own events.
  const now = useNowMinute(shown, today);
  const monday = weekStart(shown);
  const device = useDeviceEvents(shown);
  const events = useCalendarEvents(device, monday, addDays(monday, 6));
  const meetings = useMemo(() => Array.from({ length: 7 }, (_, at) => addDays(monday, at)).flatMap((one) => events.chipsFor(one)
    .flatMap(({ chip }) => {
      const start = chip.due === one ? minutesOf(chip.time) : null;

      return start === null ? [] : [{ day: one, start, minutes: chip.minutes ?? 60 }];
    })), [events.chipsFor, monday]);
  const meetingsKey = JSON.stringify(meetings);

  // `useView` never catches (finding 3): the reader answers its own failure.
  const view = useView((held) => planScreen(held.db, held.today, shown, { lens, now, meetings })
    .then((s) => ({ s, failed: false as const }), () => ({ s: null, failed: true as const })), [shown, lens, now, meetingsKey, retry]);
  const screen = view?.s ?? null;
  // Today's top priority is a local read, so it draws offline too.
  const focus = phoneDayFocus(useView((held) => dayFocus(held.db, held.today), []));
  const focusRow = useDayFocusRow(focus);

  // ── Online facts: re-read on the day and on focus, an answer for another day dropped.
  const [facts, setFacts] = useState<{ facts: PlanFacts | null; failed: boolean }>({ facts: null, failed: false });
  useFocusEffect(useCallback(() => {
    // The last answer stays up while it is for the day on screen; only another day clears it.
    setFacts((was) => ({ facts: was.facts?.day === shown ? was.facts : null, failed: false }));
    if (transport === null) return undefined;

    let alive = true;

    planFacts(transport, shown)
      .then((answer) => { if (alive && answer.day === shown) setFacts({ facts: answer, failed: false }); })
      .catch(() => { if (alive) setFacts({ facts: null, failed: true }); });

    return () => { alive = false; };
  }, [transport, shown]));
  const bookend = transport === null ? undefined : facts.facts?.bookend;

  const [weekFull, setWeekFull] = useState(false);
  useEffect(() => { void readMark(app.db, WEEK_FULL_MARK).then((was) => setWeekFull(was === '1')).catch(() => undefined); }, [app.db]);

  // ── The backlog, numbered for the shared component (dP:170-191).
  const backlog = useMemo(() => {
    const rows = { overdue: [], today: [], week: [], undated: [] } as PlanBacklogProps['backlog'];
    const cards = new Map<number, Card>();
    const estimates: Record<number, number> = {};
    const plannedMinutes: Record<number, number> = {};
    const settled: Record<number, true> = {};
    const order: Record<number, number> = {};
    let id = 0;

    for (const pile of PILES) for (const card of screen?.backlog[pile] ?? []) {
      id += 1;
      cards.set(id, card);
      rows[pile].push({ id, title: card.title, spaceId: card.spaceId, context: card.spaceName ?? undefined,
        dueDate: card.dueDate ?? undefined, overdue: pile === 'overdue' ? true : undefined });
      estimates[id] = screen?.estimates[ref(card)] ?? 0;
      plannedMinutes[id] = screen?.planned[ref(card)]?.minutes ?? 0;
      if (screen?.settled[ref(card)]) settled[id] = true;
      order[id] = id;
    }

    return { rows, cards, estimates, plannedMinutes, settled, order };
  }, [screen]);
  const allCards = useMemo(() => [...backlog.cards.values()], [backlog]);

  // ── Booking (§4): the host validates and throws a sentence the sheet shows.
  function checked(schedule: Schedule): { day: string; start: string; minutes: number } {
    const on = schedule.due_date ?? shown;

    if (on < today) throw new Error(t('mobile_plan_past_day'));

    const read = readFields(schedule.due_time ?? '', schedule.duration_minutes ?? '');

    if ('error' in read) throw new Error(t(read.error === 'step' ? 'ai_plan_err_step' : read.error === 'midnight' ? 'time_block_err_midnight' : 'plan_at_err_fields'));

    return { day: on, start: clockOf(read.start), minutes: read.minutes };
  }

  /** A booking on another day steps the screen there, so the block is seen. */
  const land = (on: string): void => { app.touch(); if (on !== shown) setShown(on); };

  async function book(card: Card, schedule: Schedule): Promise<void> {
    const at = checked(schedule);
    const made = await createTimeBlock(app.db, card.tenantId, { taskId: card.id, blockDate: at.day, startTime: at.start, durationMinutes: at.minutes }, Date.now(), deviceRandomBytes);
    const booked = { tenantId: card.tenantId, blockId: made.mintedLocalId ?? 0, taskId: card.id, day: at.day, start: at.start, minutes: at.minutes };

    land(at.day);
    say({ tenantId: card.tenantId, id: card.id, note: t('plan_drop_booked'), action: { label: t('move_undo'), run: () => {
      void bookedBlock(app.db, booked).then(async (row) => {
        if (row === null) { notice(t('desktop_time_block_unavailable')); return; }
        await deleteTimeBlock(app.db, row.tenant_id, row.id);
        app.touch();
      });
    } } });
  }

  const slotFor = (card: Card) => nextSlot(app.db, shown, shown === today ? now : 0,
    remainingMinutesFor(card.durationMinutes, screen?.planned[ref(card)]?.minutes, screen?.defaultMinutes), meetings);

  async function openBooking(card: Card): Promise<void> {
    if (shown < today || screen === null) return;

    const minutes = Math.max(5, Math.round(wantedMinutesFor(card.durationMinutes, screen.planned[ref(card)]?.minutes) / 5) * 5);
    const slot = await slotFor(card).catch(() => null);

    openWhen({
      today,
      booking: { heading: card.title, note: slot === null ? t('desktop_plan_no_slot') : undefined },
      value: { due_date: shown, due_time: hhmm(slot?.start ?? screen.window.start), duration_minutes: minutes },
      onSet: (schedule) => book(card, schedule),
      onClose: () => {},
    });
  }

  /** "Plan the next free slot" books at once — once, however fast the second press (finding 28). */
  async function bookNext(card: Card): Promise<void> {
    if (busy.current || shown < today) return;
    busy.current = true;
    try {
      const slot = await slotFor(card);

      if (slot === null) { notice(t('desktop_plan_no_slot')); return; }
      await book(card, { due_date: shown, due_time: hhmm(slot.start), duration_minutes: slot.minutes });
    } catch (caught) {
      notice(caught instanceof Error ? caught.message : t('save_failed'));
    } finally {
      busy.current = false;
    }
  }

  const rowGroups = (card: Card): MenuGroup[] => [{ key: 'row', items: [
    { key: 'backlog-open', label: t('time_block_open_task'), glyph: 'reveal', onPress: () => onOpen(card) },
    { key: 'backlog-focus', label: t('open_in_focus'), glyph: 'focus', onPress: () => openFocus({ tenantId: card.tenantId, id: card.id }) },
    { key: 'backlog-slot', label: t('plan_menu_next_slot'), glyph: 'length', disabled: shown < today, onPress: () => void bookNext(card) },
    { key: 'backlog-at', label: t('plan_menu_at'), glyph: 'time', disabled: shown < today, onPress: () => void openBooking(card) },
  ] }];

  // ── The block menu (§4, `useBlockMenu.tsx`'s rows and order).
  const blockMeta = events.blockMeta;
  const repeatLabels = events.repeatLabels;

  /** The block as it stands NOW in the local store, renumbered or not. */
  const findBlock = (block: PlanBlock) => bookedBlock(app.db, { tenantId: block.tenantId, blockId: block.id, taskId: block.taskId ?? 0, day: block.day, start: hhmm(block.start), minutes: block.minutes });

  /** Run a block act on the block as it stands NOW, renumbered or not. */
  const onBlock = (block: PlanBlock, act: (tenantId: number, id: number) => Promise<unknown>) => async (): Promise<void> => {
    try {
      const row = await findBlock(block);

      if (row === null) { notice(t('desktop_time_block_unavailable')); return; }
      await act(row.tenant_id, row.id);
      app.touch();
    } catch (caught) {
      notice(caught instanceof Error ? caught.message : t('save_failed'));
    }
  };

  function changeTime(block: PlanBlock, title: string): void {
    openWhen({
      today,
      booking: { heading: title },
      value: { due_date: block.day, due_time: hhmm(block.start), duration_minutes: block.minutes },
      onSet: async (schedule) => {
        const at = checked(schedule);
        const row = await findBlock(block);

        if (row === null) throw new Error(t('desktop_time_block_unavailable'));
        // Finding 17: one resize carries a same-day start; another day moves, then resizes only a new length.
        if (at.day === block.day) {
          if (at.start !== hhmm(block.start) || at.minutes !== block.minutes) await resizeTimeBlock(app.db, row.tenant_id, row.id, at.minutes, at.start);
        } else {
          await moveTimeBlock(app.db, row.tenant_id, row.id, at.day, at.start);
          if (at.minutes !== block.minutes) await resizeTimeBlock(app.db, row.tenant_id, row.id, at.minutes);
        }
        land(at.day);
      },
      onClose: () => {},
    });
  }

  const blockGroups = (id: number): MenuGroup[] => {
    const block = screen?.blocks.find((one) => one.id === id);

    if (!block) return [];

    const meta = blockMeta[block.id];
    const rule = meta?.recurrence ?? null;
    const title = block.taskId === null ? block.title ?? '' : block.taskTitle ?? block.title ?? '';
    const task = block.taskId !== null && block.taskTenantId !== null ? { tenantId: block.taskTenantId, id: block.taskId } : null;
    const confirm = (heading: string, body: string, go: string, then: () => void): void => Alert.alert(heading, body, [
      { text: t('confirm_cancel'), style: 'cancel' },
      { text: go, style: 'destructive', onPress: then },
    ]);
    const acts: MenuItem[] = [
      block.done
        ? { key: 'block-undone', label: t('time_block_mark_undone'), glyph: 'restore', onPress: () => void onBlock(block, (tenant, one) => completeTimeBlock(app.db, tenant, one, false))() }
        : { key: 'block-done', label: t('time_block_mark_done'), glyph: 'tick', onPress: () => void onBlock(block, (tenant, one) => completeTimeBlock(app.db, tenant, one, true))() },
      ...(!block.done && task && !block.taskDone && (meta ? meta.block_task_do : true) ? [{
        key: 'block-done-task', label: t('time_block_mark_done_complete'), glyph: 'checklist' as const,
        onPress: () => void onBlock(block, async (tenant, one) => { await completeTimeBlock(app.db, tenant, one, true); await completeTask(app.db, task.tenantId, task.id); })(),
      }] : []),
      ...(shown >= today ? [{ key: 'block-change', label: t('mobile_plan_change_time'), glyph: 'time' as const, onPress: () => changeTime(block, title) }] : []),
      ...(task ? [
        { key: 'block-open', label: t('time_block_open_task'), glyph: 'reveal' as const, onPress: () => onOpen(task) },
        { key: 'block-focus', label: t('open_in_focus'), glyph: 'focus' as const, onPress: () => openFocus(task) },
      ] : []),
    ];
    const repeat: MenuItem[] = transport !== null && block.id > 0 && repeatLabels !== null ? [{
      key: 'block-repeat', label: t(rule ? 'time_block_recur_edit' : 'time_block_recur_repeat'), glyph: 'repeat',
      onPress: () => onOpenRepeat({ block: { id: block.id }, rule, labels: repeatLabels }),
    }] : [];
    const remove: MenuItem[] = [
      { key: 'block-remove', label: t(rule ? 'time_block_recur_remove_one' : 'time_block_remove'), glyph: 'bin', danger: true,
        onPress: () => confirm(t('time_block_remove_confirm'), [t('time_block_remove_body'), ...(rule ? [t('time_block_recur_remove_one_body')] : [])].join('\n\n'),
          t(rule ? 'time_block_recur_remove_one' : 'time_block_remove'), () => void onBlock(block, (tenant, one) => deleteTimeBlock(app.db, tenant, one))()) },
      ...(rule && transport !== null ? [{ key: 'block-stop', label: t('time_block_recur_stop'), glyph: 'stop' as const, danger: true,
        onPress: () => confirm(t('time_block_recur_stop_confirm'), `${t('time_block_recur_stop_body')}\n\n${t('time_block_recur_stop_kept')}`, t('time_block_recur_stop'), () => {
          post(transport, null, `block-recurrences/${rule.id}/delete`, {}, mintIdempotencyKey(deviceRandomBytes))
            .then(() => { app.touch(); void app.syncNow(); })
            .catch((caught: unknown) => notice(caught instanceof OnlineError ? caught.message : t('save_failed')));
        }) }] : []),
    ];

    return [{ key: 'block', items: acts }, ...(repeat.length > 0 ? [{ key: 'repeat', items: repeat }] : []), { key: 'remove', items: remove }];
  };

  // ── The header (§3): ONE `setOptions`, the moon on today, the ⋯ groups.
  const isToday = shown === today;
  const closeNudge = transport !== null && (facts.facts?.closeNudge ?? false);
  const weekNudge = !!bookend && ((bookend.openOffered && bookend.openNudge) || (bookend.closeOffered && bookend.closeNudge) || (bookend.lastOffered && bookend.lastNudge));
  const weekHides = shown >= today && (screen?.week.days.some((one) => one.isPast) ?? false) && (screen?.week.days.some((one) => !one.isPast) ?? false);
  const offline = transport === null;
  const groups = useMemo<MenuGroup[]>(() => {
    const offlineRow = { disabled: true, detail: needsConnection };
    const week: MenuItem[] = offline ? [
      { key: 'plan-week-open', label: t('week_open_button'), glyph: 'day', ...offlineRow, onPress: () => {} },
      { key: 'plan-week-close', label: t('week_close_button'), glyph: 'evening', ...offlineRow, onPress: () => {} },
    ] : bookend ? [
      ...(bookend.openOffered ? [{ key: 'plan-week-open', label: t('week_open_button'), glyph: 'day' as const, detail: bookend.openNudge ? t('week_open_nudge') : undefined, onPress: () => onOpenWeek('open', bookend.monday) }] : []),
      ...(bookend.closeOffered ? [{ key: 'plan-week-close', label: t('week_close_button'), glyph: 'evening' as const, detail: bookend.closeNudge ? t('week_close_nudge') : undefined, onPress: () => onOpenWeek('close', bookend.monday) }] : []),
      ...(bookend.lastOffered && bookend.lastMonday ? [{ key: 'plan-week-last', label: t('week_close_last_button'), glyph: 'evening' as const, detail: bookend.lastNudge ? t('week_close_last_nudge') : undefined, onPress: () => onOpenWeek('close', bookend.lastMonday!) }] : []),
    ] : [];
    return [
      { key: 'plan-ai', items: [{ key: 'plan-ai', label: t('ai_plan_button'), glyph: 'ai', ...(offline ? offlineRow : {}), onPress: onOpenAi }] },
      ...(week.length > 0 ? [{ key: 'plan-week', title: t('plan_more_week'), items: week }] : []),
      { key: 'plan-view', title: t('plan_more_view'), items: [
        ...(weekHides ? [{ key: 'plan-week-full', label: t('plan_week_full'), on: weekFull, onPress: () => {
          const next = !weekFull;

          setWeekFull(next);
          void writeMark(app.db, WEEK_FULL_MARK, next ? '1' : '0');
        } }] : []),
        { key: 'plan-zoom-in', label: t('agenda_zoom_in'), glyph: 'expand', disabled: hourHeight === null || hourHeight >= AGENDA_HOUR_HEIGHT_MAX, onPress: () => zoomRef.current?.step(1) },
        { key: 'plan-zoom-out', label: t('agenda_zoom_out'), glyph: 'collapse', disabled: hourHeight === null || hourHeight <= AGENDA_HOUR_HEIGHT_MIN, onPress: () => zoomRef.current?.step(-1) },
      ] },
    ];
  }, [t, offline, needsConnection, bookend, weekHides, weekFull, hourHeight, onOpenAi, onOpenWeek, app.db]);

  const ios = Platform.OS === 'ios';
  useEffect(() => {
    const moonLabel = closeNudge ? `${t('day_close_button')}. ${t('day_close_nudge')}` : t('day_close_button');

    navigation.setOptions(ios
      ? { headerRight: undefined, unstable_headerRightItems: () => [
        ...(isToday ? [headerButton(moonLabel, closeNudge ? 'moon.fill' : 'moon', onOpenClose)] : []),
        headerMenu(groups, t('plan_more'), weekNudge ? 'ellipsis.circle.fill' : undefined),
      ] }
      : { headerRight: () => (
        <View style={styles.headerRow}>
          {isToday ? <HeaderIcon glyph="evening" filled={closeNudge} label={moonLabel} onPress={onOpenClose} testID="plan-close-open" /> : null}
          <MoreMenu groups={groups} accessibilityLabel={t('plan_more')} filled={weekNudge} testID="plan-menu-open" />
        </View>
      ) });
  }, [navigation, ios, groups, isToday, closeNudge, weekNudge, onOpenClose, t]);

  // ── The head.
  const capacity = screen && planHeadCapacityTexts(screen.capacity, t, app.clockFormat);
  const pills: PlanWeekStripPill[] = (screen?.week.days ?? []).map((one) => ({
    day: one.day, dow: planPillDow(one.day, app.locale), dateNumber: planPillDayNumber(one.day), href: one.day,
    isShown: one.isShown, isToday: one.isToday, isPast: one.isPast, hidden: weekHides && one.isPast && !weekFull,
    over: one.over, load: one.load, totalText: planPillTotalText(one.total, t), saidText: planPillSaid(one, t),
  }));
  const jump = (): void => { openWhen({
    today, dateOnly: true,
    value: { due_date: shown, due_time: null, duration_minutes: null },
    // Clear's `due_date: null` is ignored: a plan always shows a day.
    onSet: (schedule) => { if (schedule.due_date) setShown(schedule.due_date); },
    onClose: () => {},
  }); };
  const count = PILES.reduce((sum, pile) => sum + backlog.rows[pile].length, 0);

  return (
    <SharedTokens>
      <View style={styles.screen} testID="plan-day">
        <View style={styles.head}>
          <PlanStepper
            dayLabel={datedDay(shown, today)}
            previousHref={addDays(shown, -1)}
            nextHref={addDays(shown, 1)}
            todayHref={isToday ? null : today}
            labels={{ previousDay: t('desktop_plan_previous'), nextDay: t('desktop_plan_next'), today: t('today'), jump: t('plan_jump'), jumpGo: t('plan_jump_go') }}
            jumpOpen={false}
            onToggleJump={jump}
            shownDay={shown}
            renderDayInput={() => null}
            onJumpGo={() => {}}
            renderLink={(href, content, options) => (
              <Pressable onPress={() => setShown(href)} hitSlop={12} accessibilityRole="button" accessibilityLabel={options?.accessibilityLabel} testID={options?.testID}>{content}</Pressable>
            )}
            icon={planGlyph}
            testID="plan-day-stepper"
          />
          {screen && capacity ? <PlanCapacity over={screen.capacity.over} {...capacity} icon={planGlyph} testID="plan-day-capacity" /> : null}
          {screen ? (
            <PlanWeekStrip
              ariaLabel={t('desktop_plan_week_nav')}
              pills={pills}
              renderLink={(href, content, options) => (options?.hidden ? null : (
                <Pressable key={href} onPress={() => setShown(href)} style={styles.pill} accessibilityRole="button" accessibilityLabel={options?.accessibilityLabel}
                  accessibilityState={{ selected: options?.ariaCurrent === true }} testID={options?.testID}>{content}</Pressable>
              ))}
              testID="plan-day-week"
            />
          ) : null}
          {isToday && focus ? (
            <DayPriorityRow
              data={focus}
              words={homeLabels(app.locale).dayFocus}
              max={PRIORITY_MAX}
              editable
              icon={focusRow.icon}
              linked={focusRow.linked}
              onSavePriority={focusRow.onSavePriority}
              onTick={focusRow.onTick}
              testID="plan-day-priority"
            />
          ) : null}
          {transport !== null && facts.facts?.weekLine && bookend ? (
            <Pressable onPress={() => onOpenWeek('open', bookend.monday)} accessibilityRole="button" accessibilityLabel={facts.facts.weekLine.label} testID="plan-day-week-line">
              <Text style={[text.small, styles.weekLine]}>{facts.facts.weekLine.said}</Text>
            </Pressable>
          ) : null}
          {transport !== null && facts.failed ? <Muted style={styles.line}>{t('day_close_failed')}</Muted> : null}
          <LensNote />
        </View>

        <View style={styles.pills} accessibilityRole="tablist">
          {(['day', 'waiting'] as const).map((key) => {
            const on = segment === key;
            const label = key === 'day' ? t('mobile_plan_day') : t('desktop_plan_waiting');

            return (
              <Pressable key={key} onPress={() => setSegment(key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                accessibilityLabel={key === 'waiting' ? `${label} (${count})` : label} style={[styles.segment, on ? styles.segmentOn : null]} testID={`plan-day-segment-${key}`}>
                <Text style={[text.chip, on ? { color: colour.onAccent } : null]} numberOfLines={1}>{key === 'waiting' ? `${label} · ${count}` : label}</Text>
              </Pressable>
            );
          })}
        </View>

        {view?.failed ? (
          <Unavailable testID="plan-day-failed" line={t('desktop_plan_read_failed')} onRetry={() => setRetry((was) => was + 1)} retry={t('desktop_retry')} />
        ) : screen === null ? (
          <Muted style={styles.line}>{t('desktop_plan_loading')}</Muted>
        ) : (
          <>
            <View style={[styles.body, segment === 'day' ? null : styles.hidden]} testID="plan-day-clock">
              <PlanClock
                shown={shown}
                today={today}
                now={now}
                window={screen.window}
                cards={allCards}
                events={events.chipsFor(shown)}
                blocks={screen.blocks}
                blockMeta={blockMeta}
                blockGroups={blockGroups}
                onBlockMenu={(id, at) => setMenu({ groups: blockGroups(id), at })}
                onMoveBlock={(block, start) => void onBlock(block, (tenant, id) => moveTimeBlock(app.db, tenant, id, shown, start))()}
                onOpenTask={onOpen}
                onOpenEvent={events.open}
                onCreateAt={(at) => openCapture(null, null, shown, { time: at })}
                zoomRef={zoomRef}
                onHourHeight={setHourHeight}
              />
            </View>
            <View style={[styles.body, styles.waiting, segment === 'waiting' ? null : styles.hidden]} onTouchStart={(event) => { touch.current = pointOf(event) ?? touch.current; }} testID="plan-day-waiting">
              <PlanBacklog
                key={shown}
                backlog={backlog.rows}
                estimates={backlog.estimates}
                plannedMinutes={backlog.plannedMinutes}
                order={backlog.order}
                settled={backlog.settled}
                openHrefs={{}}
                focusHrefs={{}}
                labels={{
                  heading: '', all: t('desktop_plan_all'), filterLabel: t('desktop_plan_filter_label'),
                  filterPlaceholder: t('desktop_plan_filter_placeholder'), filterClear: t('desktop_plan_filter_clear'),
                  filterNone: t('desktop_plan_filter_none'), groupEmpty: t('desktop_plan_empty'), rowMenu: t('row_menu'),
                  groups: { overdue: t('desktop_plan_overdue'), today: t('desktop_plan_today'), week: t('desktop_plan_week'), undated: t('desktop_plan_undated') },
                }}
                durationWords={{ durationUnitHour: t('duration_unit_hour'), durationUnitMinute: t('duration_unit_minute'), plannedOf: t('plan_planned_of'), plannedOnly: t('plan_planned_only') }}
                icon={planGlyph}
                onOpenTask={(id) => { const card = backlog.cards.get(id); if (card) onOpen(card); }}
                onPressRow={(id) => { const card = backlog.cards.get(id); if (card) void openBooking(card); }}
                onRowMenu={(id) => { const card = backlog.cards.get(id); if (card) setMenu({ groups: rowGroups(card), at: touch.current }); }}
                testID="plan-backlog"
              />
            </View>
          </>
        )}
      </View>

      {menu ? <ContextMenu at={menu.at} groups={menu.groups} closeLabel={strings.cancel} onClose={() => setMenu(null)} afterDismiss /> : null}
    </SharedTokens>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  head: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.sm },
  headerRow: { flexDirection: 'row', alignItems: 'center' },
  pill: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  weekLine: { color: colour.inkSoft },
  line: { textAlign: 'center', paddingVertical: space.md },
  pills: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm },
  segment: {
    flexGrow: 1, flexBasis: 0, minHeight: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
    paddingHorizontal: space.sm, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: colour.lineStrong,
  },
  segmentOn: { backgroundColor: colour.ink, borderColor: colour.ink },
  body: { flex: 1 },
  // The head's gutter: the shared backlog draws edge to edge.
  waiting: { paddingHorizontal: space.lg },
  hidden: { display: 'none' },
}));
