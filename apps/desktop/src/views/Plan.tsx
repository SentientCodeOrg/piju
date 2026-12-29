import './plan.css';
/** A day planner over the saved task and block store. Every booking is one queued `block.create`. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Db } from '@piju/core/store/db';
import type { Transport } from '@piju/core/wire/types';
import { planFacts, type PlanFacts } from '@piju/core/wire/online';
import { addDays, isDay, weekStart } from '@piju/core/when/day';
import { deviceClock } from '@piju/core/when/clock';
import { clockTime } from '@piju/core/when/format';
import { bookedBlock, nextSlot, planScreen, type PlanPile, type PlanScreen } from '@piju/core/view/plan';
import { whileLive } from '../screens/localProjection';
import type { Schedule } from '@piju/core/actions/write';
import type { MineCalendarChipShape } from '@piju/ui/components/app/mine/MineCalendarChip';
import { mayEdit } from './mineRowRules';
import { openChildIds, type Card } from '@piju/core/view/cards';
import { dayFocus, PRIORITY_MAX, type DayFocus } from '@piju/core/view/dayFocus';
import { DayPriorityRow } from '@piju/ui/components/app/home/HomeIntentions';
import { homeLabels } from '@piju/ui/home-labels';
import type { DayFocusWrite, DesktopCommand } from '../actions/commands';
import { completeOrReopen } from './completeToast';
import { PlanBacklog, type PlanBacklogProps } from '@piju/ui/components/app/plan/PlanBacklog';
import { PlanCapacity } from '@piju/ui/components/app/plan/PlanCapacity';
import { PlanWeekStrip, type PlanWeekStripPill } from '@piju/ui/components/app/plan/PlanWeekStrip';
import { remainingMinutesFor, wantedMinutesFor } from '@piju/ui/components/app/plan/planRow';
import { PlanHead } from '@piju/ui/components/app/plan/PlanHead';
import { PlanStepper } from '@piju/ui/components/app/plan/PlanStepper';
import { PlanTools } from '@piju/ui/components/app/plan/PlanTools';
import { mineLabels } from '@piju/ui/mine-labels';
import { PlanAgenda, type AgendaBlockWrite } from './MineAgenda';
import type { BlockMeta } from './useBlockMenu';
import type { BlockRepeatLabels } from '@piju/ui/components/app/blockRepeatSpec';
import { dropTwins, feedChip } from '@piju/ui/components/app/mine/calendarItems';
import { readCalendarFeed, type FeedChip, type FeedSlice } from '@piju/core/wire/calendarFeed';
import { calendarLabel } from './mineCalendarPlan';
import { eventChip, useLocalEvents, type LocalEvent } from '../chrome/localEvents';
import { MacEventDialog } from './MacEventDialog';
import { useGoogleEvents } from './GoogleEventDialog';
import { useRegion } from '../region';
import { planHeadCapacityTexts, planPillSaid, planPillTotalText } from '../../../../resources/js/web/app/plan/usePlanHeadFormat';
import { blockHeight, blockTop, rowTopsFrom } from '@piju/ui/components/app/mine/agendaCalc';
import { armPlanClockDrop, planClockDropSays } from '../../../../resources/js/web/app/plan/planClockDrag';
import { offer as offerUndo } from '../../../../resources/js/web/undo';
import { flash } from '../chrome/FlashHost';
import { AppBarPage } from '../../../../resources/js/web/chrome/AppBarPage';
import { t } from '../../../../resources/js/lang/store.js';
import { useMineAgendaZoom } from '../../../../resources/js/web/app/mine/useMineAgendaZoom';
import { usePlanHeadHeight } from '../../../../resources/js/web/app/plan/usePlanHeadHeight';
import { desktopLocale, workLabels } from '../screens/workLabels';
import { planCloseT } from '@piju/ui/plan-close-labels';
import { PlanReviews, type PlanReview } from './PlanReviews';
import type { QuickCreateClock } from './quickCreateSpaces';
import { contextPoint } from '../chrome/contextMenu';
import { MenuPanel, placeFor, useRowMenuDismiss, type RowMenuAnchor, type RowMenuPlace } from './MineRowMenu';

const PILES: PlanPile[] = ['overdue', 'today', 'week', 'undated'];
const time = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

const minutesOf = (value: string): number => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
const ref = (card: Card): string => `${card.tenantId}:${card.id}`;
/** The drop ghost's box — across a folded mid-day stretch (plan §11) through the grid's own row tops. */
const dropGhostBox = (start: number, minutes: number, windowStart: number, hourHeightPx: number, rows: number[] | undefined) => ({
  top: blockTop(start, windowStart, hourHeightPx, rows),
  height: rows === undefined ? blockHeight(minutes, hourHeightPx) : blockTop(start + minutes, windowStart, hourHeightPx, rows) - blockTop(start, windowStart, hourHeightPx, rows),
});

export function Plan({ db, today, day, lens, revision, locked, online, transport, onDay, onOpenAi, onOpenTask, onOpenTaskRef, onComplete, onFlags, onChanged, onCommand, onDayFocus, onBook, onBlock, onCreate, onFocus, onSchedule }: {
  db: Db; today: string; day?: string; lens: number | null; revision: number; locked: boolean;
  online?: boolean; transport?: Transport;
  onDay(day: string): void;
  onOpenAi?(): void;
  onOpenTask(card: Card): void;
  onOpenTaskRef?(task: { tenantId: number; taskId: number }): void;
  onComplete?(task: { tenantId: number; taskId: number }): Promise<boolean>;
  /** The week review's Snooze/Someday: a queued `task.flags`, so My tasks and Home hide the task at once. */
  onFlags?(task: { tenantId: number; taskId: number }, flags: { snoozed_until?: string; parked?: boolean }): Promise<boolean>;
  onChanged?(): void;
  /** The tick on the top priority: a Needs-you tick's own path (`completeOrReopen`). */
  onCommand?(command: DesktopCommand): void | Promise<boolean>;
  /** Today's priority and the week's intentions, queued under the default workspace; `null` when held, else the refusal's words. */
  onDayFocus?(write: DayFocusWrite): Promise<string | null>;
  onBlock?(write: AgendaBlockWrite): Promise<string | null>;
  onCreate?(title: string, day: string, clock?: QuickCreateClock): Promise<string | null>;
  onFocus?(card: Card): void;
  onSchedule?(card: Card, schedule: Schedule): Promise<string | null>;
  /** The block's own (local) id once queued, `null` when refused. */
  onBook(card: Card, day: string, start: string, minutes: number): Promise<number | null>;
}) {
  const shown = isDay(day) ? day : today;
  const [screen, setScreen] = useState<PlanScreen | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [minuteTick, setMinuteTick] = useState(0);
  const [menuCard, setMenuCard] = useState<{ card: Card; anchor: RowMenuAnchor; place: RowMenuPlace } | null>(null);
  const [selected, setSelected] = useState<Card | null>(null);
  const [start, setStart] = useState('09:00');
  const [length, setLength] = useState(30);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [facts, setFacts] = useState<PlanFacts | null>(null);
  const [focus, setFocus] = useState<DayFocus | null>(null);
  const [review, setReview] = useState<PlanReview | null>(null);
  const [factsError, setFactsError] = useState(false);
  const [dropGhost, setDropGhost] = useState<{ title: string; start: number; minutes: number; windowStart: number; book: boolean } | null>(null);
  const [canvasNode, setCanvasNode] = useState<HTMLElement | null>(null);
  const clockRef = useRef<HTMLElement>(null);
  const zoom = useMineAgendaZoom();
  const region = useRegion();
  const locale = desktopLocale();
  const words = mineLabels(locale);
  const [panel, setPanel] = useState<'jump' | 'more' | null>(null);
  const [jumpDay, setJumpDay] = useState(shown);
  const head = useRef<HTMLDivElement>(null);
  usePlanHeadHeight(head);
  // One tick in flight at a time: a double press must not send two completes (or offer the sub-tasks toast twice).
  const ticking = useRef(false);
  const [weekOpen, setWeekOpen] = useState(() => { try { return localStorage.getItem('app.plan.week') === 'full'; } catch { return false; } });
  const monday = weekStart(shown);
  // Keyed by the week read: a new week draws none of the last one's chips while it loads.
  // The week's rows also carry each block's repeat rule and the Repeat form's words — online-only, as on the calendar.
  const [feed, setFeed] = useState<{ monday: string; chips: FeedChip[]; blocks: BlockMeta; repeatLabels: BlockRepeatLabels | null }>({ monday: '', chips: [], blocks: {}, repeatLabels: null });
  const feedOf = (week: string, slice: FeedSlice | null) => ({ monday: week, chips: slice?.chips ?? [], repeatLabels: slice?.repeatLabels as BlockRepeatLabels | null ?? null,
    blocks: Object.fromEntries(Object.values(slice?.blocks ?? {}).flat().map(block => [block.block_id, { recurrence: block.recurrence, taskDo: block.block_task_do === true }])) });
  const events = useMemo(() => feed.monday === monday ? feed.chips : [], [feed, monday]);
  const localEvents = useLocalEvents(monday, addDays(monday, 6));
  const [openEvent, setOpenEvent] = useState<LocalEvent | null>(null);
  const google = useGoogleEvents({ transport, chips: events, onHidden: (id, hidden) => {
    setFeed(was => ({ ...was, chips: was.chips.map(chip => chip.event_id === id ? { ...chip, event_hidden: hidden } : chip) }));
    // The stored month still says "shown" until it is read again.
    void readCalendarFeed(transport, db, monday, addDays(monday, 6), { online: true, force: true }).catch(() => undefined);
  } });
  const eventChips = useMemo(() => [...events.map(feedChip), ...dropTwins(events.map(feedChip), localEvents.map(eventChip))], [events, localEvents]);
  const meetings = useMemo(() => eventChips.flatMap(one => one.time === null || one.due === null ? [] :
    [{ day: one.due, start: minutesOf(one.time), minutes: one.minutes ?? 60 }]), [eventChips]);
  const reviewT = planCloseT(desktopLocale());
  const live = online === true && transport !== undefined;
  const now = shown === today ? minutesOf(deviceClock().time()) : 0;

  useEffect(() => {
    if (!panel) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : event.target instanceof Node && !head.current?.contains(event.target)) setPanel(null);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [panel]);

  useEffect(() => {
    let active = true;
    void readCalendarFeed(transport, db, monday, addDays(monday, 6), { online: live })
      .then(slice => { if (active) setFeed(feedOf(monday, slice)); })
      .catch(() => { if (active) setFeed(feedOf(monday, null)); });
    return () => { active = false; };
  }, [live, transport, db, monday, revision]);

  useEffect(() => {
    if (shown !== today) return;
    const timer = window.setInterval(() => setMinuteTick(value => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, [shown, today]);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    // Gated (`whileLive`): a superseded read — a new day, a meetings change — stops querying the one connection.
    void planScreen(whileLive(db, () => alive), today, shown, { lens, now, meetings }).then(value => { if (alive) setScreen(value); }).catch(() => { if (alive) { setScreen(null); setFailed(true); } });
    return () => { alive = false; };
  }, [db, today, shown, lens, revision, retry, minuteTick, meetings]);

  // The top priority is a local read, so it draws offline too (`HomeScreen::intentions()`'s twin).
  useEffect(() => {
    let alive = true;
    void dayFocus(db, today).then(value => { if (alive) setFocus(value); }).catch(() => { if (alive) setFocus(null); });
    return () => { alive = false; };
  }, [db, today, revision]);

  useEffect(() => {
    if (!live || !transport) { setFacts(null); setReview(null); return; }
    let alive = true;
    setFacts(null); setFactsError(false);
    void planFacts(transport, shown).then(answer => {
      if (alive && answer.day === shown) setFacts(answer);
    }).catch(() => { if (alive) setFactsError(true); });
    return () => { alive = false; };
  }, [live, transport, shown, revision]);

  useEffect(() => {
    if (selected === null) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null);
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [selected]);
  useRowMenuDismiss(menuCard !== null, () => setMenuCard(null));

  const all = useMemo(() => Object.values(screen?.backlog ?? {}).flat(), [screen]);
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
      const key = ref(card);
      estimates[id] = screen?.estimates[key] ?? 0;
      plannedMinutes[id] = screen?.planned[key]?.minutes ?? 0;
      if (screen?.settled[key]) settled[id] = true;
      order[id] = id;
    }
    return { rows, cards, estimates, plannedMinutes, settled, order };
  }, [screen]);
  // Use the backlog's workspace-safe identities for due tasks on the clock too.
  const taskChips: MineCalendarChipShape[] = [...backlog.cards].flatMap(([id, card]) => card.dueDate !== shown || !card.dueTime ? [] : [{
    taskId: id, eventId: null, blockId: null, title: card.title, kind: 'task', due: card.dueDate, start: null,
    time: clockTime(card.dueTime), minutes: card.durationMinutes, done: card.done,
    priority: (['urgent', 'high', 'medium', 'low'] as const).find(priority => priority === card.priority) ?? 'medium',
    color: null, canEdit: !locked && !!onSchedule && mayEdit(card.canEdit), repeats: !!card.repeats, rank: '', fields: [], labels: [],
    assignee: null, context: card.spaceName, eventHidden: false,
  }]);
  const chosen = selected && all.find(card => ref(card) === ref(selected));
  function openMenu(id: number, at?: { x: number; y: number }) {
    const point = at ?? contextPoint() ?? undefined;
    const card = backlog.cards.get(id);
    const row = document.querySelector(`[data-plan-task="${id}"]`);
    if (!card || (!row && !point)) return;
    const rect = row?.getBoundingClientRect() ?? new DOMRect();
    const anchor: RowMenuAnchor = point
      ? { left: point.x, right: point.x, top: point.y, bottom: point.y, pointer: true }
      : { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, pointer: false };
    setMenuCard({ card, anchor, place: placeFor(anchor, 200) });
  }
  const blocks = screen?.blocks ?? [];
  const remaining = (card: Card): number => remainingMinutesFor(card.durationMinutes, screen?.planned[ref(card)]?.minutes, screen?.defaultMinutes);

  async function book(card: Card, at: number, wanted: number): Promise<number | null> {
    if (locked || shown < today || busy || at < 0 || at % 5 !== 0 || at + wanted > 1440 || wanted < 5 || wanted % 5 !== 0) return null;
    setBusy(true);
    try {
      const id = await onBook(card, shown, time(at), wanted);
      if (id !== null) { setSelected(null); setNotice(null); }
      return id;
    } finally { setBusy(false); }
  }

  async function next(card: Card) {
    if (locked || shown < today) return;
    try {
      const slot = await nextSlot(db, shown, shown === today ? minutesOf(deviceClock().time()) : 0, remaining(card), meetings);
      if (slot === null) { setNotice(t('desktop_plan_no_slot')); return; }
      await book(card, slot.start, slot.minutes);
    } catch { setNotice(t('desktop_plan_read_failed')); }
  }

  async function planAt(card: Card) {
    setSelected(card);
    setNotice(null);
    setLength(Math.max(5, Math.round(wantedMinutesFor(card.durationMinutes, screen?.planned[ref(card)]?.minutes) / 5) * 5));
    try {
      const slot = await nextSlot(db, shown, shown === today ? minutesOf(deviceClock().time()) : 0, remaining(card), meetings);
      setStart(time(slot?.start ?? screen?.window.start ?? 480));
    } catch { setStart(time(screen?.window.start ?? 480)); }
  }

  const dropLength = (card: Card, at: number): number => Math.min(remaining(card), Math.floor((1440 - at) / 5) * 5);

  /** Plan §11c: a backlog row dropped on the clock books a block, a due chip moves (⌥ swaps either). Both offer Undo. */
  async function dropOnClock(card: Card, at: number, bookIt: boolean) {
    const answer = (refused: string | null) => (refused === null ? { kind: 'ok' } : { kind: 'refused', error: refused });
    if (bookIt) {
      const minutes = dropLength(card, at);
      const blockId = await book(card, at, minutes);
      if (blockId === null || !onBlock) return;
      const made = { tenantId: card.tenantId, blockId, taskId: card.id, day: shown, start: time(at), minutes };
      offerUndo({ note: t('plan_drop_booked'), press: t('move_undo') }, async () => {
        const row = await bookedBlock(db, made);
        return row ? answer(await onBlock({ type: 'block.delete', tenantId: row.tenant_id, blockId: row.id })) : answer(t('desktop_time_block_unavailable'));
      }, () => undefined);
      return;
    }
    if (!onSchedule) return;
    const before = { due_date: card.dueDate ?? null, due_time: clockTime(card.dueTime ?? null) };
    const refused = await onSchedule(card, { due_date: shown, due_time: time(at) });
    if (refused !== null) { flash(refused, 'danger'); return; }
    offerUndo({ note: t('plan_drop_moved'), press: t('move_undo') }, async () => answer(await onSchedule(card, before)), () => undefined);
  }
  // Read by the armed engine at event time, so a re-read of the day mid-drag never re-arms it.
  const dropLatest = useRef({ cards: backlog.cards, dropOnClock, dropLength, hourHeightPx: zoom.hourHeightPx });
  dropLatest.current = { cards: backlog.cards, dropOnClock, dropLength, hourHeightPx: zoom.hourHeightPx };
  // The grid draws its canvas after the day is read, and may redraw it: follow the node itself.
  useEffect(() => {
    const canvas = clockRef.current?.querySelector<HTMLElement>('[data-mine-agenda-canvas]') ?? null;
    if (canvas !== canvasNode) setCanvasNode(canvas);
  });

  useEffect(() => {
    const canvas = canvasNode;
    if (canvas === null || locked || shown < today) return undefined;
    const dragging = (on: boolean) => document.body.classList.toggle('tasks-dragging', on);
    const windowOf = () => ({ windowStart: Number(canvas.getAttribute('data-window-start') ?? 0),
      windowEnd: Number(canvas.getAttribute('data-window-end') ?? 1440), hourHeightPx: dropLatest.current.hourHeightPx });
    const stop = armPlanClockDrop(canvas, windowOf, {
      onDragging: (id, at, bookIt) => {
        dragging(true);
        const card = dropLatest.current.cards.get(id);
        setDropGhost(at === null || !card ? null
          : { title: card.title, start: at, minutes: dropLatest.current.dropLength(card, at), windowStart: windowOf().windowStart, book: bookIt });
      },
      onDrop: (id, at, _point, bookIt) => {
        dragging(false);
        setDropGhost(null);
        const card = dropLatest.current.cards.get(id);
        if (card) void dropLatest.current.dropOnClock(card, at, bookIt);
      },
      onCancel: () => { dragging(false); setDropGhost(null); },
    });
    // A teardown mid-drag calls `onCancel` above: the ghost and the hand both go.
    return stop;
  }, [canvasNode, shown, today, locked]);

  const pileNames: Record<PlanPile, string> = {
    overdue: t('desktop_plan_overdue'), today: t('desktop_plan_today'),
    week: t('desktop_plan_week'), undated: t('desktop_plan_undated'),
  };
  const weekHides = shown >= today && (screen?.week.days.some(one => one.isPast) ?? false)
    && (screen?.week.days.some(one => !one.isPast) ?? false);
  const capacityTexts = screen && planHeadCapacityTexts(screen.capacity, t, region.clock);
  const jump = () => { if (isDay(jumpDay)) { setPanel(null); onDay(jumpDay); } };
  const openReview = (next: PlanReview) => { setPanel(null); setReview(next); };
  const reviewsReady = live && !locked && !!facts && !!onComplete && !!onFlags && !!onOpenTaskRef && !!onChanged;
  const bookend = facts?.bookend;
  const link = (day: string, content: React.ReactNode, options?: { accessibilityLabel?: string; testID?: string }) =>
    <button type="button" className="desktop-plan-nav-link" aria-label={options?.accessibilityLabel} data-testid={options?.testID} onClick={() => onDay(day)}>{content}</button>;
  const weekPills: PlanWeekStripPill[] = (screen?.week.days ?? []).map(one => {
    const dow = new Intl.DateTimeFormat(desktopLocale(), { weekday: 'short', timeZone: 'UTC' })
      .format(new Date(`${one.day}T12:00:00Z`));
    const totalText = planPillTotalText(one.total, t);
    return { day: one.day, dow, dateNumber: String(Number(one.day.slice(8))), href: one.day,
      isShown: one.isShown, isToday: one.isToday, isPast: one.isPast, hidden: weekHides && one.isPast && !weekOpen,
      over: one.over, load: one.load, totalText, saidText: planPillSaid(one, t) };
  });
  const icon = (glyph: string) => <i className={glyph} aria-hidden="true" />;

  return <>
    <AppBarPage title={t('desktop_plan_title')} heading={null} />
    <div className="tasks-shell tasks-shell--page">
    <div className="tasks-pane tasks-pane--stack tasks-plan desktop-plan" data-testid="desktop-plan">
      <div className="tasks-plan-chrome" ref={head} style={{ zIndex: panel ? 30 : undefined }}>
        <PlanHead raised={panel !== null}
          stepper={<PlanStepper dayLabel={calendarLabel({ mode: 'day', anchor: shown }, locale)}
            previousHref={addDays(shown, -1)} nextHref={addDays(shown, 1)} todayHref={shown === today ? null : today}
            labels={{ previousDay: t('desktop_plan_previous'), nextDay: t('desktop_plan_next'), today: t('today'), jump: t('plan_jump'), jumpGo: t('plan_jump_go') }}
            jumpOpen={panel === 'jump'} onToggleJump={() => { setJumpDay(shown); setPanel(panel === 'jump' ? null : 'jump'); }} shownDay={shown}
            renderDayInput={() => <input type="date" aria-label={t('plan_jump')} value={jumpDay} onChange={event => setJumpDay(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') jump(); }} />}
            onJumpGo={jump} renderLink={link} icon={icon} />}
          capacity={screen && capacityTexts && <PlanCapacity over={screen.capacity.over} {...capacityTexts} icon={icon} />}
          tools={<PlanTools aiUsable={!!onOpenAi && live && !locked} onOpenAi={() => onOpenAi?.()}
            isToday={shown === today && reviewsReady} closeDayNudged={facts?.closeNudge ?? false}
            onOpenDayClose={() => openReview({ kind: 'day', day: shown })}
            bookend={{ openOffered: reviewsReady && !!bookend?.openOffered, openNudge: !!bookend?.openNudge,
              closeOffered: reviewsReady && !!bookend?.closeOffered, closeNudge: !!bookend?.closeNudge,
              lastOffered: reviewsReady && !!bookend?.lastOffered, lastNudge: !!bookend?.lastNudge, lastMonday: bookend?.lastMonday ?? null }}
            weekHides={weekHides} weekOpen={weekOpen} onToggleWeek={() => {
              const next = !weekOpen; setWeekOpen(next); try { localStorage.setItem('app.plan.week', next ? 'full' : 'ahead'); } catch {} setPanel(null);
            }}
            onOpenWeekOpen={() => bookend && openReview({ kind: 'week-open', monday: bookend.monday })}
            onOpenWeekClose={() => bookend && openReview({ kind: 'week-close', monday: bookend.monday })}
            onOpenWeekCloseLast={() => bookend?.lastMonday && openReview({ kind: 'week-close', monday: bookend.lastMonday })}
            zoomOutDisabled={zoom.zoomOutDisabled} zoomInDisabled={zoom.zoomInDisabled} onZoomOut={zoom.zoomOut} onZoomIn={zoom.zoomIn}
            labels={{ aiPlan: t('ai_plan_button'), dayClose: t('day_close_button'), more: t('plan_more'), moreWeek: t('plan_more_week'), moreView: t('plan_more_view'),
              weekOpen: t('week_open_button'), weekClose: t('week_close_button'), weekCloseLast: t('week_close_last_button'), weekFull: t('plan_week_full'),
              zoomGroup: t('agenda_zoom'), zoomIn: t('agenda_zoom_in'), zoomOut: t('agenda_zoom_out') }}
            nudgeSaid={{ day: t('day_close_nudge'), more: t('plan_more_nudge'), weekOpen: t('week_open_nudge'), weekClose: t('week_close_nudge'), weekLast: t('week_close_last_nudge') }}
            moreOpen={panel === 'more'} onToggleMore={() => setPanel(panel === 'more' ? null : 'more')} icon={icon} />}
        />
        {!live && <p className="desktop-plan-online-note" role="status">{t('mobile_needs_connection')}</p>}
        {live && factsError && <p className="desktop-plan-online-note" role="status">{reviewT('day_close_failed')}</p>}
        {screen && <PlanWeekStrip ariaLabel={t('desktop_plan_week_nav')} pills={weekPills}
          renderLink={(day, content, options) => <button type="button" key={day} className="desktop-plan-week-link"
            hidden={options?.hidden} aria-label={options?.accessibilityLabel} aria-current={options?.ariaCurrent ? 'date' : undefined}
            title={options?.title} onClick={() => onDay(day)}>{content}</button>} />}
        {facts?.weekLine && <button type="button" className="desktop-plan-intentions" disabled={!reviewsReady}
          aria-label={facts.weekLine.label} onClick={() => bookend && openReview({ kind: 'week-open', monday: bookend.monday })}>{facts.weekLine.said}</button>}
      </div>
      {shown === today && focus !== null && <div className="desktop-plan-priority" data-testid="desktop-plan-priority">
        <DayPriorityRow data={focus} words={homeLabels(locale).dayFocus} max={PRIORITY_MAX} editable={!locked && !!onDayFocus} icon={icon}
          linked={focus.linked !== null}
          onSavePriority={async (title, unlink) => onDayFocus
            ? onDayFocus({ type: 'day.priority', day: today, title: title.trim() === '' ? null : title, task: unlink || title.trim() === '' ? null : focus.linked })
            : t('save_failed')}
          onTick={() => {
            if (!focus.card || !onCommand || ticking.current) return;
            ticking.current = true;
            void completeOrReopen(focus.card, onCommand, card => openChildIds(db, card.tenantId, card.id), locale).finally(() => { ticking.current = false; });
          }}
          testID="desktop-plan-priority-row" />
      </div>}
      <div className="tasks-plan-body">
        <aside className="tasks-plan-backlog" aria-label={t('desktop_plan_waiting')}
          onContextMenu={event => {
            const row = (event.target as Element).closest('[data-plan-task]');
            if (!row) return;
            event.preventDefault();
            openMenu(Number(row.getAttribute('data-plan-task')), event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined);
          }}>
          {screen === null ? <p role="status">{failed ? <>{t('desktop_plan_read_failed')} <button type="button" onClick={() => setRetry(value => value + 1)}>{t('desktop_retry')}</button></> : t('desktop_plan_loading')}</p> :
            <PlanBacklog key={shown} backlog={backlog.rows} estimates={backlog.estimates} plannedMinutes={backlog.plannedMinutes}
              order={backlog.order} settled={backlog.settled} openHrefs={{}} focusHrefs={{}}
              labels={{ heading: t('desktop_plan_waiting'), all: t('desktop_plan_all'), filterLabel: t('desktop_plan_filter_label'),
                filterPlaceholder: t('desktop_plan_filter_placeholder'), filterClear: t('desktop_plan_filter_clear'),
                filterNone: t('desktop_plan_filter_none'), groupEmpty: t('desktop_plan_empty'), groups: pileNames,
                rowMenu: t('row_menu') }}
              durationWords={{ durationUnitHour: t('duration_unit_hour'), durationUnitMinute: t('duration_unit_minute'),
                plannedOf: t('plan_planned_of'), plannedOnly: t('plan_planned_only') }}
              icon={icon}
              onOpenTask={id => { const card = backlog.cards.get(id); if (card) onOpenTask(card); }}
              onRowMenu={openMenu} />}
        </aside>
        <section ref={clockRef} className="tasks-plan-clock tasks-calendar-scope" data-plan-clock="" aria-label={t('desktop_plan_clock')}>
          {screen && <div className="desktop-plan-agenda">
            <PlanAgenda window={{ mode: 'day', anchor: shown }} today={today} taskChips={[...taskChips, ...eventChips]} zoom={zoom}
              blocks={blocks.map(one => ({ tenantId: one.tenantId, id: one.id, taskId: one.taskId, title: one.title, blockDate: one.day,
                startTime: time(one.start), durationMinutes: one.minutes, completedAt: one.done ? shown : null,
                task: one.taskTenantId === null ? null : { tenantId: one.taskTenantId, title: one.taskTitle ?? '', done: one.taskDone } }))}
              words={words} labels={workLabels()} canEdit={!locked && !!onBlock} canCreate={!locked && !!onCreate} timeBlocks db={db}
              workWindow={{ start: screen.window.firstHour, end: screen.window.lastHour + 1 }}
              freeWindow={screen.capacity.scope === 'past' ? undefined : { start: screen.window.start, end: screen.window.end }}
              taskFacts={chip => { const card = chip.taskId === null ? undefined : backlog.cards.get(chip.taskId); return card && { durationMinutes: card.durationMinutes,
                ownBlock: blocks.some(one => one.taskId === card.id && (one.taskTenantId ?? one.tenantId) === card.tenantId) }; }} newTaskMinutes={screen.defaultMinutes} details="" locale={locale} icon={icon} link={link} dayHref={day => day}
              onSchedule={(id, schedule) => { const card = backlog.cards.get(id); return card && onSchedule ? onSchedule(card, schedule) : Promise.resolve(t('save_failed')); }} onCreate={(title, day, clock) => onCreate ? onCreate(title, day, clock) : Promise.resolve(t('save_failed'))}
              onBlock={write => onBlock ? onBlock(write) : Promise.resolve(t('save_failed'))}
              onCompleteTask={async task => await onComplete?.(task) ? null : t('save_failed')}
              onOpenTask={id => { const card = backlog.cards.get(id); if (card) onOpenTask(card); }} onOpenBlockTask={task => onOpenTaskRef?.(task)}
              onFocusBlockTask={task => { const card = all.find(one => one.tenantId === task.tenantId && one.id === task.taskId); if (card) onFocus?.(card); }}
              onRowMenu={openMenu}
              timerTransport={live ? transport : undefined} blockMeta={feed.monday === monday ? feed.blocks : {}} repeatLabels={feed.monday === monday ? feed.repeatLabels : null}
              // A repeat write leaves the stored week saying "no rule": re-read it, or the next edit posts a second repeat.
              onOnlineChanged={() => { void readCalendarFeed(transport, db, monday, addDays(monday, 6), { online: true, force: true })
                .then(slice => setFeed(feedOf(monday, slice))).catch(() => undefined); onChanged?.(); }}
              onOpenEvent={id => { const event = localEvents.find(one => one.eventId === id); if (event) setOpenEvent(event); else google.open(id); }} />
          </div>}
        </section>
      </div>
      {notice && <p role="status">{notice}</p>}
    </div>
    </div>
    {chosen && <div className="desktop-plan-overlay" role="presentation" onClick={() => setSelected(null)}>
      <div role="dialog" aria-modal="true" aria-label={t('plan_menu_at')} className="desktop-plan-dialog" onClick={event => event.stopPropagation()}>
        <h2>{chosen.title}</h2>
        <p>{t('plan_at_lead')}</p>
        <label>{t('desktop_plan_clock')} <input type="time" step={300} value={start} onChange={event => setStart(event.target.value)} /></label>
        <label>{t('desktop_plan_length')} <input type="number" min={5} step={5} value={length} onChange={event => setLength(Number(event.target.value))} /></label>
        <div className="desktop-plan-actions">
          <button type="button" onClick={() => setSelected(null)}>{t('confirm_cancel')}</button>
          <button type="button" disabled={busy || locked || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || length < 5 || length % 5 !== 0 || minutesOf(start) % 5 !== 0 || minutesOf(start) + length > 1440}
            onClick={() => void book(chosen, minutesOf(start), length)}>{t('desktop_plan_book')}</button>
        </div>
      </div>
    </div>}
    {menuCard && createPortal(<div style={{ position: 'relative', zIndex: 1030 }}>
      <MenuPanel bare label={menuCard.card.title} place={menuCard.place} onClose={() => setMenuCard(null)}
        onMeasure={height => setMenuCard(was => was && { ...was, place: placeFor(was.anchor, height) })}
        testID="desktop-plan-row-menu" items={[
          { key: 'backlog-open', label: t('time_block_open_task'), icon: 'fa-eye', onPress: () => { setMenuCard(null); onOpenTask(menuCard.card); } },
          ...(onFocus ? [{ key: 'backlog-focus', label: t('open_in_focus'), icon: 'fa-circle-dot', onPress: () => { setMenuCard(null); onFocus(menuCard.card); } }] : []),
          { key: 'backlog-slot', label: t('plan_menu_next_slot'), icon: 'fa-hourglass-half', disabled: locked || shown < today || busy,
            onPress: () => { setMenuCard(null); void next(menuCard.card); } },
          { key: 'backlog-at', label: t('plan_menu_at'), icon: 'fa-clock', disabled: locked || shown < today || busy,
            onPress: () => { setMenuCard(null); void planAt(menuCard.card); } },
        ]} />
    </div>, document.body)}
    {dropGhost && canvasNode && createPortal(<div className="desktop-plan-drop-ghost" data-plan-clock-drop-ghost="" data-testid="desktop-plan-drop-ghost"
      style={dropGhostBox(dropGhost.start, dropGhost.minutes, dropGhost.windowStart, zoom.hourHeightPx, rowTopsFrom(canvasNode.getAttribute('data-row-tops')))}>
      <strong>{dropGhost.title}</strong>
      <span data-testid="desktop-plan-drop-ghost-says">{planClockDropSays(dropGhost.book, dropGhost.start, dropGhost.minutes, region.clock)}</span>
    </div>, canvasNode)}
    {openEvent && <MacEventDialog event={openEvent} onClose={() => setOpenEvent(null)} />}
    {google.node}
    {review && live && transport && onComplete && onFlags && onOpenTaskRef && onChanged && <PlanReviews key={`${review.kind}:${'day' in review ? review.day : review.monday}`}
      review={review} transport={transport} db={db} onClose={() => setReview(null)} onChanged={onChanged}
      onSaveIntentions={onDayFocus && ((monday, titles) => onDayFocus({ type: 'week.intentions', monday, titles }))}
      onOpenTask={onOpenTaskRef} onComplete={onComplete} onFlags={onFlags} />}
  </>;
}
