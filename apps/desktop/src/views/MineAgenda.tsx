import { useDesktopTimer } from '../chrome/DesktopTimer';
/**
 * The agenda — My tasks' or a space's day and days (3e of
 * `dev-docs/2026-09-23-desktop-board-views.md`): the web's Tier A
 * `MineAgendaGrid`, `MineAgendaBand`, `MineAgendaFold` and
 * `MineAgendaComposer`, fed from the store the way `MineCalendar.tsx` feeds
 * the month. `AgendaHost.tsx` reads a laid-out day from the server
 * (`DayAgenda`/`MultiDayAgenda`); `buildAgenda()` lays it out here.
 *
 * The web's own pieces, imported as they are: `useMineAgendaZoom` (the hour
 * height, remembered in this browser), `useMineAgendaNow`/`Reveal` (the now
 * line and the first scroll), `useAgendaGridPress` (a bare hour opens the
 * composer). Split behind a required `send`: `agendaDrag.ts` (a block's or a
 * chip's move and resize) and `useMineAgendaCompose.ts` (the minute
 * composer) — each write one queued command: `block.create/move/resize`,
 * `task.schedule`, `task.create`. The band's `+` is the month's own
 * `useCalendarCreate`. A block's ⋯ opens its task or focus, marks it done,
 * or takes it off the day (`block.delete`).
 *
 * Online repeat and log-time actions read the server's recurrence and
 * completion facts; offline block ticks continue through the local queue.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';
import { MineAgendaGrid, MineAgendaRuler, type MineAgendaColumn, type MineAgendaTimedBlock } from '@piju/ui/components/app/mine/MineAgendaGrid';
import { MineAgendaBand, type MineAgendaBandColumn } from '@piju/ui/components/app/mine/MineAgendaBand';
import { MineAgendaFold } from '@piju/ui/components/app/mine/MineAgendaFold';
import { MineCalendarChip, type MineCalendarChipShape, type MineCalendarChipVocabulary } from '@piju/ui/components/app/mine/MineCalendarChip';
import type { mineLabels } from '@piju/ui/mine-labels';
import { useTokens } from '@piju/ui/tokens';
import { DAY_MINUTES, buildAgenda, hhmm, minutesOf } from '@piju/ui/components/app/mine/agendaCalc';
import type { Schedule } from '@piju/core/actions/write';
import { addDays } from '@piju/core/when/day';
import { useRegion } from '../region';
import { MineAgendaComposerGhost } from '../../../../resources/js/ui/app/mine/MineAgendaComposer';
import { QuickCreateAnchor, QuickCreateDayAnchor, quickCreateVocabulary } from '../../../../resources/js/web/app/mine/QuickCreateAnchor';
import type { Db } from '@piju/core/store/db';
import { useDesktopQuickCreateFields, useQuickCreateSpaces, type DesktopQuickSpace, type QuickCreateClock, pickQuickFields } from './quickCreateSpaces';
import { extrasPayload } from '../../../../resources/js/web/app/mine/quickCreateExtras';
import { armAgendaDrag, disarmMineAgendaDrag, type MineAgendaWrite } from '../../../../resources/js/web/app/mine/agendaDrag';
import { useMineAgendaZoom } from '../../../../resources/js/web/app/mine/useMineAgendaZoom';
import { useMineAgendaNow, useMineAgendaReveal } from '../../../../resources/js/web/app/mine/useMineAgendaNow';
import { useAgendaCompose } from '../../../../resources/js/web/app/mine/useMineAgendaCompose';
import { revealAgendaSlot } from '../../../../resources/js/web/app/mine/revealAgendaSlot';
import { useAgendaGridPress } from '../../../../resources/js/web/app/mine/agendaGridPress';
import { usePlanFreeTime, type PlanFreeTimeInput } from '../../../../resources/js/web/app/plan/planFreeTime';
import { useCalendarCreate } from '../../../../resources/js/web/app/mine/useMineCalendarCreate';
import { weekdayShortOf } from '../../../../resources/js/web/app/mine/calendarShape';
import type { WriteResult, Json } from '../../../../resources/js/web/write';
import { t } from '../../../../resources/js/web/t';
import type { AgendaBlock } from '../screens/localProjection';
import type { BlockRepeatLabels } from '@piju/ui/components/app/blockRepeatSpec';
import type { WorkLabels } from './shared';
import { RunHost } from '../../../../resources/js/web/app/run/RunHost';
import type { OpenRun } from '@piju/ui/components/app/run/RunPresence';
import { type Transport } from '@piju/core/wire/types';
import { CalendarStrip, type CalendarPage, type CalendarPageData } from '../../../../resources/js/web/app/mine/calendarPages';
import { mineCalendarZoom, type MineCalendarZoomOptions } from '../../../../resources/js/web/app/mine/useMineCalendarModeZoom';
import { calendarRange, isBar, type CalendarWindow } from './mineCalendarPlan';
import { openEventMenu } from '../chrome/contextMenu';
import { useBlockMenu } from './useBlockMenu';

/**
 * What a gesture, a composer or a block's ⋯ asks the host to queue — every
 * block verb. A new block has no workspace yet (the host's default); every
 * other names the workspace its row is stored under.
 */
export type AgendaBlockWrite =
  | { type: 'block.create'; block: { title: string; blockDate: string; startTime: string; durationMinutes: number } }
  | { type: 'block.move'; tenantId: number; blockId: number; blockDate: string; startTime: string }
  | { type: 'block.resize'; tenantId: number; blockId: number; durationMinutes: number; startTime?: string }
  | { type: 'block.delete'; tenantId: number; blockId: number }
  | { type: 'block.complete'; tenantId: number; blockId: number; done: boolean };

const SCOPE_ID = 'tasks-mine-agenda-scope';

/** One thing the agenda draws, before any live override. */
interface Entry {
  key: string;
  chip: MineCalendarChipShape;
  /** The task's own id, or the block's. */
  taskId: number | null;
  blockId: number | null;
  due: string | null;
  time: number | null;
  minutes: number;
  /** A multi-day task: all-day on every day it crosses but its last, and never dragged from the band. */
  bar: boolean;
}

/** A stored time block as the chip every calendar draws (the day grid's, and the Agenda list's). */
export function blockChip(block: AgendaBlock, { taskUnavailable, canEdit, repeats }: { taskUnavailable: string; canEdit: boolean; repeats: boolean }): MineCalendarChipShape {
  return {
    taskId: null, eventId: null, blockId: String(block.id),
    // `TimeBlockReader::titleFor()`: its own title, else its task's, else "unavailable".
    title: block.title ?? block.task?.title ?? taskUnavailable,
    due: block.blockDate, start: null, time: block.startTime, minutes: block.durationMinutes, kind: 'time_block',
    done: block.completedAt !== null, priority: '', color: null, canEdit, repeats, rank: '',
    fields: [], labels: [], assignee: null, context: null, eventHidden: false,
    // Pressable only when the task is here to open — `open_url`'s own condition.
    blockLinkedTaskId: block.task === null ? null : block.taskId,
  };
}

/** `ymdToDmy()` — the day's own words in an aria-label. */
const dmy = (ymd: string): string => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

export function MineAgenda({ zoomOptions, ...props }: Omit<React.ComponentProps<typeof PlanAgenda>, 'zoom'> & { zoomOptions?: MineCalendarZoomOptions }) {
  const zoom = useMineAgendaZoom({ onPastEnd: zoomOptions ? (direction, event) => mineCalendarZoom(direction, event, zoomOptions) : undefined });
  return <PlanAgenda {...props} zoom={zoom} />;
}

export function PlanAgenda({
  window: shown, today, taskChips, blocks, words, labels, canEdit, canCreate, timeBlocks, workWindow, freeWindow, taskFacts, newTaskMinutes, timerRun, timerTransport, blockMeta = {}, repeatLabels = null, logTime = false, onOnlineChanged, details, locale, icon, link, dayHref,
  onSchedule, onCreate, onBlock, onCompleteTask, onOpenTask, onOpenBlockTask, onFocusBlockTask, onRowMenu, onOpenEvent, zoom, pages, renderArrange, onTodayOff, db, pageBoard,
}: {
  /** The local store, for the popover's space list. Absent: no space chip. */
  db?: Db;
  /** The space this page is about, where the popover has no space chip: the `+` menu's sections, labels and people are its own. */
  pageBoard?: { tenantId: number; spaceId: number } | null;
  zoom: ReturnType<typeof useMineAgendaZoom>;
  pages?: CalendarPage<CalendarPageData>[];
  onTodayOff?(off: boolean): void;
  renderArrange?: (chips: MineCalendarChipShape[]) => ReactNode;
  window: CalendarWindow;
  today: string;
  /** Every drawn task as a chip — its start, due, time and length the stored ones. */
  taskChips: MineCalendarChipShape[];
  blocks: AgendaBlock[];
  words: ReturnType<typeof mineLabels>;
  /** The confirm's own words (`DeleteConfirmHost`). */
  labels: WorkLabels;
  canEdit: boolean;
  /**
   * Whether this agenda is a place for the reader's own time blocks — My
   * tasks', never a space's (`SpaceController`'s `timeBlocks=false`): no block
   * drawn, no block mode in the composer.
   */
  timeBlocks: boolean;
  workWindow?: { start: number; end: number };
  /** Plan my day only (plan §11): the reader's work window in minutes — free-time labels and mid-day folds on a one-day clock. */
  freeWindow?: { start: number; end: number };
  /** Plan's booked-time facts for a drawn task chip — `PlanFreeTimeInput.taskFacts`. */
  taskFacts?: PlanFreeTimeInput['taskFacts'];
  newTaskMinutes?: number | null;
  timerRun?: Record<string, unknown> | null;
  timerTransport?: Transport;
  blockMeta?: Record<number, { recurrence: { id: number; frequency: string; interval: number; weekdays: string | null; ends_on: string | null } | null; taskDo: boolean }>;
  repeatLabels?: BlockRepeatLabels | null;
  logTime?: boolean;
  onOnlineChanged?(): void;
  /** Whether a new task has a board to land on — without one the composer makes blocks only. */
  canCreate: boolean;
  /** The scope's `data-details` — `MineCalendar`'s own. */
  details: string;
  locale: string;
  icon(glyph: string): ReactNode;
  /** `MineCalendar`'s link seam — a day's head is a link to its own agenda. */
  link(href: string, content: ReactNode, options?: { accessibilityLabel?: string; testID?: string; dataSet?: Record<string, string | number> }): ReactNode;
  dayHref(day: string): string;
  /** Each queues one command, unsaid — `null` when held, else the refusal's words, which the engine or composer says once. */
  onSchedule(taskId: number, schedule: Schedule): Promise<string | null>;
  onCreate(title: string, day: string, clock?: QuickCreateClock): Promise<string | null>;
  onBlock(write: AgendaBlockWrite): Promise<string | null>;
  onOpenTask(taskId: number): void;
  /** "Mark done and complete" — the block's task, completed after it. */
  onCompleteTask(task: { tenantId: number; taskId: number }): Promise<string | null>;
  onOpenBlockTask(task: { tenantId: number; taskId: number }): void;
  onFocusBlockTask?(task: { tenantId: number; taskId: number }): void;
  onRowMenu(taskId: number): void;
  /** A Mac calendar's event (S1a) — its details panel. */
  onOpenEvent?(eventId: string): void;
}) {
  const tokens = useTokens();
  const C = words.calendarChrome;
  const range = calendarRange(shown);
  const from = pages?.[0]?.props.calendar.gridStart ?? range.from;
  const to = pages?.[pages.length - 1]?.props.calendar.gridEnd ?? range.to;
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);

  const sharedTimer = useDesktopTimer();
  const region = useRegion();
  useMineAgendaReveal(zoom.hourHeightPx, pages ? () => document.querySelector(`[data-mine-cal-page] [data-mine-agenda-canvas="${today}"]`)?.closest('[data-mine-cal-page]') ?? null : undefined);
  useMineAgendaNow(zoom.hourHeightPx);

  // The reader's minute, kept current — it decides which fold a fresh window opens.
  const clock = (): number => { const at = new Date(); return at.getHours() * 60 + at.getMinutes(); };
  const [nowMinutes, setNowMinutes] = useState(clock);
  useEffect(() => {
    const id = setInterval(() => setNowMinutes(clock()), 60000);
    return () => clearInterval(id);
  }, []);

  // ── What is on each day, from the stored dates — `DayAgenda::from()`'s input.
  const entries: Entry[] = [];
  for (const chip of taskChips) {
    // A task, or a Mac calendar's event (S1a) — `ics`, inert: no id the engine or a menu reads.
    if (chip.taskId === null && chip.kind !== 'ics' && chip.kind !== 'gcal') continue;
    const time = minutesOf(chip.time);
    entries.push({
      key: chip.taskId === null ? `event-${[chip.eventId, chip.start, chip.time].join('-')}` : `task-${chip.taskId}`, chip, taskId: chip.taskId, blockId: null, due: chip.due, time,
      minutes: chip.minutes ?? 60, bar: isBar(chip.start, chip.due),
    });
  }
  for (const block of blocks) {
    entries.push({
      key: `block-${block.id}`, taskId: null, blockId: block.id, due: block.blockDate, time: minutesOf(block.startTime), minutes: block.durationMinutes, bar: false,
      chip: blockChip(block, { taskUnavailable: C.taskUnavailable, canEdit, repeats: !!blockMeta[block.id]?.recurrence }),
    });
  }
  const agenda = buildAgenda(days, (day) => entries.flatMap((entry) => {
    if (entry.bar) {
      // `CalendarSpans::covering()`: every day it crosses, clocked only on its due day.
      const start = entry.chip.start!;
      if (day < start || day > entry.due!) return [];
      return [{ item: entry, time: day === entry.due && entry.time !== null ? hhmm(entry.time) : null, minutes: entry.minutes, title: entry.chip.title }];
    }
    return entry.due === day ? [{ item: entry, time: entry.time === null ? null : hhmm(entry.time), minutes: entry.minutes, title: entry.chip.title }] : [];
  }), today, nowMinutes, workWindow);
  const visibleTimed = agenda.columns.filter(column => column.key >= range.from && column.key <= range.to).flatMap(column => column.timed);
  const earlyCount = visibleTimed.filter(item => item.start < agenda.earlyMinutes).length;
  const lateCount = visibleTimed.filter(item => item.start + item.minutes > agenda.lateMinutes).length;

  // ── The folds: open where they hide work or the reader's own hour, reseeded per window (`AgendaHost`'s `windowSignature`).
  const signature = `${shown.mode}:${shown.span}:${pages ? 'strip' : from + to}:${agenda.earlyMinutes}:${agenda.lateMinutes}`;
  const [fold, setFold] = useState({ signature, early: agenda.earlyOpen, late: agenda.lateOpen });
  if (fold.signature !== signature) setFold({ signature, early: agenda.earlyOpen, late: agenda.lateOpen });
  // Neighbours open the shared fold; Plan retains its single-window behaviour.
  const wantsEarly = pages ? agenda.earlyOpen : agenda.earlyCount > 0;
  const wantsLate = pages ? agenda.lateOpen : agenda.lateCount > 0;
  useEffect(() => {
    if (wantsEarly || wantsLate) setFold(was => ({ ...was, early: was.early || wantsEarly, late: was.late || wantsLate }));
  }, [wantsEarly, wantsLate]);
  const headWas = useRef(0);
  const wheelQuiet = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(wheelQuiet.current), []);
  const hourAnchor = useRef<{ top: number; scroll: number; day: string } | null>(null);
  useLayoutEffect(() => {
    if (!pages) return;
    const scope = document.getElementById(SCOPE_ID);
    const strip = scope?.querySelector<HTMLElement>('[data-mine-cal-strip]');
    const head = scope?.querySelector<HTMLElement>('[data-mine-agenda-head-strip]');
    const pane = document.querySelector<HTMLElement>('.tasks-pane');
    if (!strip || !head || !pane) return;
    const anchor = hourAnchor.current;
    const canvas = scope?.querySelector<HTMLElement>(`[data-mine-agenda-canvas="${anchor?.day ?? shown.anchor}"]`);
    if (anchor && canvas && pane.scrollTop === anchor.scroll) {
      const top = canvas.getBoundingClientRect().top + (fold.early ? agenda.earlyMinutes / 60 * zoom.hourHeightPx : 0);
      pane.scrollTop += top - anchor.top;
    }
    const remember = () => {
      const day = shown.anchor;
      const node = scope?.querySelector<HTMLElement>(`[data-mine-agenda-canvas="${day}"]`);
      if (node) hourAnchor.current = { day, top: node.getBoundingClientRect().top + (fold.early ? agenda.earlyMinutes / 60 * zoom.hourHeightPx : 0), scroll: pane.scrollTop };
    };
    const mirror = () => {
      head.scrollLeft = strip.scrollLeft; headWas.current = head.scrollLeft;
      const cell = strip.querySelector(`[data-mine-agenda-canvas="${today}"]`)?.getBoundingClientRect();
      const box = strip.getBoundingClientRect();
      onTodayOff?.(cell !== undefined && box.width > 0 && (cell.left < box.left + zoom.gutterPx - 1 || cell.right > box.right + 1));
    };
    const back = () => { if (Math.abs(head.scrollLeft - headWas.current) > 1) strip.scrollLeft = head.scrollLeft; };
    const wheel = (event: WheelEvent) => {
      if (!event.deltaX) return;
      strip.style.scrollSnapType = 'none';
      strip.scrollLeft += event.deltaX;
      clearTimeout(wheelQuiet.current);
      wheelQuiet.current = setTimeout(() => strip.style.removeProperty('scroll-snap-type'), 150);
    };
    mirror(); remember();
    strip.addEventListener('scroll', mirror, { passive: true }); head.addEventListener('scroll', back, { passive: true });
    head.addEventListener('wheel', wheel, { passive: true }); pane.addEventListener('scroll', remember, { passive: true });
    return () => { strip.removeEventListener('scroll', mirror); head.removeEventListener('scroll', back); head.removeEventListener('wheel', wheel); pane.removeEventListener('scroll', remember); };
  });
  const windowStart = fold.early ? 0 : agenda.earlyMinutes;
  const windowEnd = fold.late ? DAY_MINUTES : agenda.lateMinutes;
  const unfoldFor = (start: number, minutes: number): void => {
    if (start < agenda.earlyMinutes && !fold.early) setFold(was => ({ ...was, early: true }));
    if (start + minutes - 1 >= agenda.lateMinutes && !fold.late) setFold(was => ({ ...was, late: true }));
  };

  // ── Live overrides a gesture draws before the re-read — `AgendaHost`'s two maps.
  const [chipOverride, setChipOverride] = useState<ReadonlyMap<number, { due?: string | null; time?: number | null; minutes?: number }>>(new Map());
  const [blockOverride, setBlockOverride] = useState<ReadonlyMap<number, { day?: string; start?: number; minutes?: number }>>(new Map());
  const moving = useRef(0);
  useEffect(() => {
    if (moving.current === 0) { setChipOverride(new Map()); setBlockOverride(new Map()); }
  }, [taskChips, blocks]);

  /** The workspace a block's row is stored under — what a write to it names. */
  const tenantOf = (blockId: number): number => blocks.find(one => one.id === blockId)?.tenantId ?? 0;

  /** The one command a settled gesture means, counted in flight so a re-read does not drop the overlay under it. */
  async function send(_url: string, _body: Json, write: MineAgendaWrite | null): Promise<WriteResult> {
    const args = (write?.args ?? {}) as Record<string, unknown>;
    let refusal: string | null = words.moveFailed;
    moving.current += 1;
    try {
      if (write?.type === 'task.schedule') {
        const { task_id: taskId, ...schedule } = args;
        refusal = await onSchedule(Number(taskId), schedule as Schedule);
      } else if (write?.type === 'block.move') {
        refusal = await onBlock({ type: 'block.move', tenantId: tenantOf(Number(args.block_id)), blockId: Number(args.block_id), blockDate: String(args.block_date), startTime: String(args.start_time) });
      } else if (write?.type === 'block.resize') {
        refusal = await onBlock({
          type: 'block.resize', tenantId: tenantOf(Number(args.block_id)), blockId: Number(args.block_id), durationMinutes: Number(args.duration_minutes),
          ...(typeof args.start_time === 'string' ? { startTime: args.start_time } : {}),
        });
      }
    } finally {
      moving.current -= 1;
    }
    return refusal === null ? { kind: 'ok', body: {} } : { kind: 'refused', error: refusal, body: {} };
  }

  // The engine, armed on the scope every render (it keeps one registration per node).
  const [scopeNode, setScopeNode] = useState<HTMLElement | null>(null);
  useEffect(() => { setScopeNode(document.getElementById(SCOPE_ID)); }, []);
  useEffect(() => {
    if (scopeNode === null || !canEdit) return;
    armAgendaDrag(scopeNode, {
      onBlockMoving: (blockId, live) => setBlockOverride((was) => {
        const next = new Map(was);
        if (live === null) next.delete(blockId); else next.set(blockId, { day: live.day, start: live.start, minutes: live.minutes });
        return next;
      }),
      onBlockMoved: () => undefined,
      onBlockMoveRefused: (blockId, original) => setBlockOverride(was => new Map(was).set(blockId, { day: original.day, start: original.start, minutes: original.minutes })),
      onBlockResizing: (blockId, live) => {
        if (live !== null) unfoldFor(live.start, live.minutes);
        setBlockOverride((was) => {
          const next = new Map(was);
          if (live === null) next.delete(blockId); else next.set(blockId, { ...next.get(blockId), start: live.start, minutes: live.minutes });
          return next;
        });
      },
      onBlockResized: () => undefined,
      onBlockResizeRefused: (blockId, original) => setBlockOverride(was => new Map(was).set(blockId, { ...was.get(blockId), start: original.start, minutes: original.minutes })),
      onChipMoving: (taskId, live) => setChipOverride((was) => {
        const next = new Map(was);
        if (live === null) next.delete(taskId); else next.set(taskId, { due: live.due, time: live.time });
        return next;
      }),
      onChipScheduled: () => undefined,
      onChipScheduleRefused: (taskId, original) => setChipOverride(was => new Map(was).set(taskId, { due: original.due, time: original.time })),
      onChipResizing: (taskId, live) => {
        if (live !== null) unfoldFor(live.start, live.minutes);
        setChipOverride((was) => {
          const next = new Map(was);
          if (live === null) next.delete(taskId); else next.set(taskId, { ...next.get(taskId), time: live.start, minutes: live.minutes });
          return next;
        });
      },
      onChipResized: () => undefined,
      onChipResizeRefused: (taskId, original) => setChipOverride(was => new Map(was).set(taskId, { ...was.get(taskId), time: original.start, minutes: original.minutes })),
      send,
    });
  });
  useEffect(() => (scopeNode === null ? undefined : () => disarmMineAgendaDrag(scopeNode)), [scopeNode]);

  // `data-window-start/end` on each canvas — what the engine and the now line read.
  useLayoutEffect(() => {
    scopeNode?.querySelectorAll('[data-mine-agenda-canvas]').forEach((canvas) => {
      canvas.setAttribute('data-window-start', String(windowStart));
      canvas.setAttribute('data-window-end', String(windowEnd));
    });
  });

  // ── The minute composer, the band's `+`, and the bare-hour press that opens the first.
  const refused = (refusal: string | null): WriteResult => (refusal === null ? { kind: 'ok', body: {} } : { kind: 'refused', error: refusal, body: {} });
  const compose = useAgendaCompose({
    newTaskMinutes: newTaskMinutes ?? null,
    timeBlocks: canEdit && timeBlocks,
    getComposeWindow: () => ({ windowStart, windowEnd }),
    revealSlot: (day, start, minutes) => revealAgendaSlot(day, start, minutes, windowStart, zoom.hourHeightPx),
    onTaskCreated: () => undefined,
    onBlockCreated: () => undefined,
    taskWritable: canCreate,
    // The chip's default is what an untouched chip files to — the one value the fields and the create read.
    defaultSpaceId: () => (timeBlocks ? quickSpaces[0]?.id ?? null : null),
    sendTask: (payload, picked, extras) => (canCreate ? onCreate(String(payload.title), String(payload.due_date), {
      priority: typeof payload.priority === 'string' ? payload.priority : null,
      space: quickSpaces.find(one => one.id === picked) ?? null,
      time: String(payload.due_time), minutes: typeof payload.duration_minutes === 'number' ? payload.duration_minutes : null,
      description: typeof payload.description === 'string' ? payload.description : null,
      fields: pickQuickFields(payload),
      files: extras.files,
    }).then(refused) : null),
    sendBlock: (payload) => onBlock({
      type: 'block.create',
      block: { title: String(payload.title), blockDate: String(payload.block_date), startTime: String(payload.start_time), durationMinutes: Number(payload.duration_minutes) },
    }).then(refused),
  });
  // A space page (no time blocks, see `timeBlocks`) fixes where a task lands; My tasks and Plan let the popover pick.
  const quickSpaces: DesktopQuickSpace[] = useQuickCreateSpaces(db, compose.draft !== null && timeBlocks);
  const bandCreate = useCalendarCreate({
    onCreated: () => undefined,
    defaultSpaceId: () => (timeBlocks ? bandSpaces[0]?.id ?? null : null),
    send: (title, day, _token, extras) => onCreate(title, day, { description: extras?.description || null, priority: extras?.priority ?? null, space: bandSpaces.find(one => one.id === extras?.spaceId) ?? null, fields: pickQuickFields(extrasPayload(extras?.fields)), files: extras?.fields?.files }).then(refused),
  });
  const bandSpaces: DesktopQuickSpace[] = useQuickCreateSpaces(db, bandCreate.draft !== null && timeBlocks);
  const quickFields = useDesktopQuickCreateFields(db, { open: compose.draft !== null, picked: compose.draft?.spaceId ?? null, spaces: timeBlocks ? quickSpaces : null, pageBoard, extras: compose.draft?.extras, onChange: compose.onChangeExtras });
  const bandFields = useDesktopQuickCreateFields(db, { open: bandCreate.draft !== null, picked: bandCreate.draft?.spaceId ?? null, spaces: timeBlocks ? bandSpaces : null, pageBoard, extras: bandCreate.draft?.extras, onChange: bandCreate.onChangeExtras });
  useAgendaGridPress(scopeNode, canEdit, zoom.hourHeightPx, windowStart, windowEnd, compose, canCreate ? bandCreate.openComposer : undefined);
  const portalOf = (selector: string | null): Element | null => (selector === null ? null : scopeNode?.querySelector(selector) ?? null);
  const composerNode = portalOf(compose.draft ? `[data-mine-agenda-canvas="${compose.draft.day}"]` : null);
  const ghostNode = portalOf(compose.ghost ? `[data-mine-agenda-canvas="${compose.ghost.day}"]` : null);
  const bandComposerNode = portalOf(bandCreate.draft ? `[data-mine-agenda-band="${bandCreate.draft.day}"]` : null);
  // The portal targets exist only after the grid's own commit: one more render once they do. A draft whose day
  // has left the window closes — its canvas is not coming back, and waiting for it redrew forever.
  const [, redraw] = useState(0);
  const misses = useRef(0);
  const shownDays = new Set(agenda.columns.map(column => column.key));
  const { closeComposer: closeCompose } = compose;
  const { closeComposer: closeBand } = bandCreate;
  useEffect(() => {
    if (compose.draft && !shownDays.has(compose.draft.day)) closeCompose();
    if (bandCreate.draft && !shownDays.has(bandCreate.draft.day)) closeBand();
    if (!((compose.draft && !composerNode) || (compose.ghost && !ghostNode) || (bandCreate.draft && !bandComposerNode))) { misses.current = 0; return; }
    // ponytail: two more renders; a target that has not mounted by then is not coming until something else redraws.
    if (misses.current < 2) { misses.current += 1; redraw(n => n + 1); }
  });

  // ── The columns as drawn: `AgendaHost`'s `columnDataFor()` — a moved thing loses its lane, a resized one keeps it.
  const grid: MineAgendaColumn[] = [];
  const band: MineAgendaBandColumn[] = [];
  for (const column of agenda.columns) {
    const bandChips: MineCalendarChipShape[] = [];
    const timed: MineAgendaTimedBlock[] = [];
    const laid = new Map(column.timed.map(one => [one.item, one]));
    const here = new Set([...column.allDay, ...column.timed.map(one => one.item)]);
    for (const entry of entries) {
      if (entry.blockId !== null) {
        const override = blockOverride.get(entry.blockId);
        const day = override?.day ?? entry.due!;
        if (day !== column.key) continue;
        const start = override?.start ?? entry.time ?? 0;
        const minutes = override?.minutes ?? entry.minutes;
        const own = day === entry.due ? laid.get(entry) : undefined;
        timed.push({
          key: entry.key, start, minutes, lane: own?.lane ?? 0, lanes: own?.lanes ?? 1,
          chip: { ...entry.chip, due: day, time: hhmm(start), minutes },
        });
        continue;
      }
      const override = chipOverride.get(entry.taskId!);
      const due = override?.due !== undefined ? override.due : entry.due;
      const time = override?.time !== undefined ? override.time : entry.time;
      const minutes = override?.minutes ?? entry.minutes;
      const moved = due !== entry.due || time !== entry.time;
      if (moved ? due !== column.key : !here.has(entry)) continue;
      const own = moved ? undefined : laid.get(entry);
      const clock = moved ? time : own ? own.start : null;
      if (clock === null || (!moved && own === undefined)) {
        const shape = { ...entry.chip, due, time: null };
        if (moved) bandChips.unshift(shape); else bandChips.push(shape);
        continue;
      }
      // Laid out, it is clipped at midnight (`buildAgenda`'s `clampLength`) — 23:00–01:00 stops at 24:00.
      const length = override?.minutes ?? own?.minutes ?? minutes;
      timed.push({
        key: entry.key, start: clock, minutes: length, lane: own?.lane ?? 0, lanes: own?.lanes ?? 1,
        chip: { ...entry.chip, due, time: hhmm(clock), minutes: length },
      });
    }
    grid.push({ key: column.key, isToday: column.isToday, blocks: timed });
    band.push({
      date: column.key, chips: bandChips,
      emptyLabel: shown.mode === 'day' && column.count === 0 ? C.nothingDue : null,
      addLabel: canEdit && canCreate ? C.addTaskOn(dmy(column.key)) : undefined,
      onAdd: canEdit && canCreate ? () => bandCreate.openComposer(column.key) : undefined,
    });
  }
  // Plan §11: free time and mid-day folds, on Plan's one-day clock only — from the drawn blocks, so they follow a drag.
  const freeTime = usePlanFreeTime(scopeNode, from, {
    hours: agenda.hours, workWindow: grid.length === 1 ? freeWindow : undefined, blocks: grid[0]?.blocks ?? [], taskFacts,
    now: grid[0]?.isToday ? agenda.nowMinutes : null, hourHeightPx: zoom.hourHeightPx, earlyOpen: fold.early, lateOpen: fold.late, t,
  });


  // ── A block's ⋯: its task, or off the day — `row.ts`'s `blockItemsFor()`, as far as this device can act.
  const blockMenu = useBlockMenu({ blocks, blockMeta, canEdit, timerTransport, repeatLabels, logTime, labels, icon, locale, timeBlockLabel: C.timeBlock,
    onBlock, onCompleteTask, onOpenBlockTask, onFocusBlockTask, onOnlineChanged });
  const { timerWrite } = blockMenu;
  function rowMenu(chip: MineCalendarChipShape): void {
    if (chip.taskId !== null) { onRowMenu(chip.taskId); return; }
    if (chip.eventId !== null) { openEventMenu(chip.eventId); return; }
    if (chip.blockId !== null) blockMenu.openFor(Number(chip.blockId), scopeNode);
  }
  const openBlock = (blockId: string): void => {
    const block = blocks.find(one => String(one.id) === blockId);
    // The task's own workspace, never the block's: a block is stored where its feed came from.
    if (block?.task && block.taskId !== null) onOpenBlockTask({ tenantId: block.task.tenantId, taskId: block.taskId });
  };

  const vocabulary: MineCalendarChipVocabulary = {
    rowMenu: words.vocabulary.rowMenu ?? '', typeMilestone: words.vocabulary.milestone ?? '', typeApproval: words.vocabulary.approval ?? '',
    googleEvent: C.googleEvent, timeBlock: C.timeBlock, repeats: words.vocabulary.repeats ?? '', timeBlockDone: C.timeBlockDone,
    priorityUrgent: words.vocabulary.priorityUrgent ?? '', priorityHigh: words.vocabulary.priorityHigh ?? '',
    priorityMedium: words.vocabulary.priorityMedium ?? '', priorityLow: words.vocabulary.priorityLow ?? '',
    durationUnitHour: t('duration_unit_hour'), durationUnitMinute: t('duration_unit_minute'),
  };
  const styles = StyleSheet.create({
    zoomGroup: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    zoomButton: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    zoomButtonDisabled: { opacity: 0.4 },
    zoomGlyph: { fontSize: 12, color: tokens['ink-soft'] },
    dayHeadRow: { flexDirection: 'row' },
    dayHeadCols: { flexDirection: 'row', flexGrow: 1, minWidth: 0 },
    dayHeadCell: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, alignItems: 'center', paddingVertical: 4.8 },
    dayHeadStack: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
    dayHeadName: { fontFamily: tokens['font-sans'], fontSize: 11.2, lineHeight: 16.8, fontWeight: '700', color: tokens.muted },
    dayHeadNum: { fontFamily: tokens['font-sans'], fontSize: 15.36, lineHeight: 23.04, fontWeight: '700', color: tokens.ink },
    body: { position: 'relative' },
  });
  const [toolSlot, setToolSlot] = useState<Element | null>(null);
  useEffect(() => { setToolSlot(document.querySelector('[data-mine-view-tool-slot]')); }, []);

  const openRun: OpenRun | null = timerRun && typeof timerRun.task_id === 'number' && typeof timerRun.started_at === 'string'
    ? { taskId: timerRun.task_id, startedAt: timerRun.started_at, elapsedSeconds: Number(timerRun.elapsed_seconds ?? 0),
      title: String(timerRun.title ?? ''), elapsedSaid: String(timerRun.elapsed_said ?? ''), canStop: timerRun.can_stop === true,
      canDiscard: timerRun.can_discard === true, unattended: timerRun.unattended === true,
      proposedMinutes: Number(timerRun.proposed_minutes ?? 0), paused: timerRun.paused === true } : null;

  return <RunHost run={openRun} write={timerWrite} labels={{ runStop: t('run_stop'), runDiscard: t('run_discard'), runPresence: t('desktop_run_presence'),
    runPause: t('run_pause'), runResume: t('run_resume') }} icon={icon}>
  {localRunParts => { const runParts = sharedTimer ?? localRunParts; return <>
    {/* The zoom pair, in the toolbar's view-tool slot beside the mode picker — `AgendaHost`'s own portal. */}
    {toolSlot !== null && createPortal(<View role="group" accessibilityLabel={C.zoom} style={styles.zoomGroup} dataSet={{ mineAgendaZoomGroup: '' }}>
      {([['out', zoom.zoomOutDisabled, C.zoomOut, zoom.zoomOut, 'fas fa-magnifying-glass-minus'], ['in', zoom.zoomInDisabled, C.zoomIn, zoom.zoomIn, 'fas fa-magnifying-glass-plus']] as const)
        .map(([which, disabled, label, press, glyph]) => <Pressable key={which} role="button" disabled={disabled} accessibilityLabel={label} title={label}
          onPress={press} dataSet={{ mineAgendaZoom: which }} style={[styles.zoomButton, disabled && styles.zoomButtonDisabled]} testID={`mine-agenda-zoom-${which}`}>
          <Text style={styles.zoomGlyph}>{icon(glyph)}</Text>
        </Pressable>)}
    </View>, toolSlot)}
    <View id={SCOPE_ID} testID="mine-agenda" dataSet={{
      mineAgendaScope: '', mineBoardScope: '', mineCalScope: '', details,
      ...(shown.mode === 'days' ? { mineAgendaDays: '' } : {}), ...(windowStart === 0 ? { earlyOpen: '' } : {}),
    }}>
      {runParts.presence}
      <div data-mine-arrange-layout={renderArrange ? '' : undefined} style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
      <div data-mine-arrange-main={renderArrange ? '' : undefined} style={{ flex: 1, minWidth: 0 }}>
      <div data-mine-agenda-strips={pages ? '' : undefined} style={{ '--agenda-span': shown.mode === 'days' ? shown.span : 1 } as React.CSSProperties}>
      <div data-mine-agenda-head-strip={pages ? '' : undefined} style={pages ? undefined : { display: 'contents' }}>
      <div data-mine-agenda-head-track={pages ? '' : undefined} style={pages ? { width: `calc(var(--agenda-gutter) + var(--agenda-col) * ${agenda.columns.length})` } : { display: 'contents' }}>
      {shown.mode === 'days' && <View style={styles.dayHeadRow} dataSet={{ mineAgendaRow: '', mineAgendaDayhead: '' }} testID="mine-agenda-day-head">
        <View style={{ flexBasis: zoom.gutterPx, flexGrow: 0, flexShrink: 0 }} aria-hidden />
        <View style={styles.dayHeadCols}>{agenda.columns.map(column => <View key={column.key} style={styles.dayHeadCell}>
          {/* A `<View>`, not a bare fragment — see `AgendaHost.tsx`'s identical fix: the anchor `link()`
              returns has no flex layout, so the two `<Text>` siblings render inline with no gap ("Sat26"); a baseline row with a gap, one line, as the 34px header allows. */}
          {link(dayHref(column.key), <View style={styles.dayHeadStack}>
            <Text style={styles.dayHeadName}>{weekdayShortOf(new Date(`${column.key}T00:00:00Z`).getUTCDay() || 7, locale)}</Text>
            <Text style={styles.dayHeadNum}>{Number(column.key.slice(8, 10))}</Text>
          </View>, { accessibilityLabel: words.openDay(dmy(column.key)), testID: `mine-agenda-day-head-${column.key}`, dataSet: { mineAgendaDaycol: column.key, ...(column.isToday ? { today: '' } : {}) } })}
        </View>)}</View>
      </View>}
      <View dataSet={{ mineAgendaRow: '' }}>
        <MineAgendaBand allDayLabel={t('all_day')} spanningDragHint={t('agenda_span_drag_unavailable')} gutterPx={zoom.gutterPx} columns={band}
          vocabulary={vocabulary} icon={icon} onOpenTask={onOpenTask} onOpenEvent={onOpenEvent} onOpenBlock={openBlock} onRowMenu={rowMenu} testID="mine-agenda-band" />
        {bandComposerNode !== null && bandCreate.draft !== null && createPortal(<QuickCreateDayAnchor day={bandCreate.draft.day} title={bandCreate.draft.title} description={bandCreate.draft.description}
          priority={bandCreate.draft.priority} spaces={timeBlocks ? bandSpaces : null} spaceId={bandCreate.draft.spaceId} fields={bandFields} busy={bandCreate.draft.busy}
          focusToken={bandCreate.draft.focusToken} icon={icon} accessibilityLabel={words.vocabulary.tasksField ?? ''}
          vocabulary={quickCreateVocabulary(t, { newTask: words.newTask })}
          onChangeTitle={bandCreate.onChangeTitle} onChangeDescription={bandCreate.onChangeDescription} onChangePriority={bandCreate.onChangePriority}
          onChangeSpace={bandCreate.onChangeSpace} onSubmit={bandCreate.submit} onClose={bandCreate.closeComposer} notice={bandCreate.draft.notice} testID="mine-agenda-band-composer-field" />, bandComposerNode)}
      </View>
      </div></div>
      {agenda.earlyMinutes > 0 && <MineAgendaFold band="early" gutterPx={zoom.gutterPx} open={fold.early} disabled={agenda.earlyCount > 0 && fold.early}
        count={earlyCount} showLabel={words.showEarlierHours} hideLabel={words.hideEarlierHours} icon={icon}
        onPress={() => { if (!(agenda.earlyCount > 0 && fold.early)) setFold(was => ({ ...was, early: !was.early })); }} testID="mine-agenda-fold-early" />}
      <View style={styles.body} dataSet={{ mineAgendaBody: '' }}>
        {(() => {
          const renderGrid = (columns: MineAgendaColumn[]) => <MineAgendaGrid ruler={!pages} hours={freeTime.hours} free={freeTime.free} gutterPx={zoom.gutterPx} windowStart={windowStart} earlyOpen={fold.early} lateOpen={fold.late}
          hourHeightPx={zoom.hourHeightPx} nowMinutes={agenda.nowMinutes} columns={columns.map(column => ({ ...column, blocks: column.blocks.map(item => {
            const block = item.chip.blockId === null ? null : blocks.find(one => String(one.id) === item.chip.blockId);
            if (!(sharedTimer?.online ?? !!timerTransport) || !column.isToday || !block?.task || block.taskId === null || !canEdit) return item;
            const running = runParts.run?.taskId === block.taskId;
            return { ...item, run: { taskId: block.taskId, blockId: block.id, title: item.chip.title, face: running ? runParts.face : '',
              state: running ? 'running' as const : 'idle' as const, paused: running && runParts.run?.paused,
              labels: { runStart: t('run_start'), runStop: t('run_stop'), runDiscard: t('run_discard'), runPause: t('run_pause'), runResume: t('run_resume') },
              icon, onStart: () => runParts.start(block.taskId!, item.chip.title), onStop: () => runParts.stop(block.id),
              onDiscard: runParts.discard, onTogglePause: () => runParts.togglePause?.() } };
          }) }))} vocabulary={vocabulary} icon={icon}
          clock={region.clock} onOpenTask={onOpenTask} onOpenEvent={onOpenEvent} onOpenBlock={openBlock} onRowMenu={rowMenu} testID="mine-agenda-grid" />;
          return pages ? <CalendarStrip>
            <div data-mine-agenda-ruler-pin=""><MineAgendaRuler hours={agenda.hours} gutterPx={zoom.gutterPx} earlyOpen={fold.early}
              lateOpen={fold.late} hourHeightPx={zoom.hourHeightPx} clock={region.clock} testID="mine-agenda-grid" /></div>
            {pages.map(page => {
              const columns = grid.filter(column => column.key >= page.props.calendar.gridStart && column.key <= page.props.calendar.gridEnd);
              return <div key={page.key} data-mine-cal-page={page.key} style={{ '--agenda-page-cols': columns.length } as React.CSSProperties}>{renderGrid(columns)}</div>;
            })}
          </CalendarStrip> : renderGrid(grid);
        })()}

        {composerNode !== null && compose.draft !== null && createPortal(<QuickCreateAnchor day={compose.draft.day} start={compose.draft.start} minutes={compose.draft.minutes}
          windowStart={windowStart} hourHeightPx={zoom.hourHeightPx} rows={freeTime.rows} title={compose.draft.title} description={compose.draft.description} priority={compose.draft.priority}
          spaces={timeBlocks ? quickSpaces : null} spaceId={compose.draft.spaceId} fields={quickFields} busy={compose.draft.busy} focusToken={compose.draft.focusToken}
          mode={compose.mode} showModeToggle={canEdit && timeBlocks} icon={icon} accessibilityLabel={words.vocabulary.tasksField ?? ''}
          vocabulary={quickCreateVocabulary(t, { newTask: words.newTask, timeBlock: C.timeBlock })}
          onChangeTitle={compose.onChangeTitle} onChangeDescription={compose.onChangeDescription} onChangeMinutes={compose.onChangeMinutes} onChangePriority={compose.onChangePriority} onChangeSpace={compose.onChangeSpace}
          onChangeMode={compose.onChangeMode} onSubmit={compose.submit} onClose={compose.closeComposer} notice={compose.draft.notice}
          testID="mine-agenda-compose" />, composerNode)}
        {ghostNode !== null && compose.ghost !== null && createPortal(<MineAgendaComposerGhost start={compose.ghost.start} minutes={compose.ghost.minutes}
          windowStart={windowStart} hourHeightPx={zoom.hourHeightPx} rows={freeTime.rows} icon={icon} testID="mine-agenda-ghost" />, ghostNode)}
      </View>
      {agenda.lateMinutes < DAY_MINUTES && <MineAgendaFold band="late" gutterPx={zoom.gutterPx} open={fold.late} disabled={agenda.lateCount > 0 && fold.late}
        count={lateCount} showLabel={words.showLaterHours} hideLabel={words.hideLaterHours} icon={icon}
        onPress={() => { if (!(agenda.lateCount > 0 && fold.late)) setFold(was => ({ ...was, late: !was.late })); }} testID="mine-agenda-fold-late" />}
      </div></div>
      {renderArrange?.(taskChips.map(chip => {
        const override = chip.taskId === null ? undefined : chipOverride.get(chip.taskId);
        return override ? { ...chip, due: override.due !== undefined ? override.due : chip.due,
          time: override.time !== undefined ? override.time === null ? null : hhmm(override.time) : chip.time } : chip;
      }))}
      </div>
    </View>
    {blockMenu.node}
  </>; }}
  </RunHost>;
}
