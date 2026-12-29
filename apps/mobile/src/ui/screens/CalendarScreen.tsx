/**
 * D13 (owner: (b), agenda plus the month grid): one day's agenda, and a
 * continuous month (week rows scrolling without end, TickTick's) — over the
 * SAME synced store every other screen reads, never a second read of the server. Reachable from My tasks — controlled
 * (`mode`/`onMode`) by `MyTasksScreen.tsx`'s own left-menu Agenda/Month
 * toggle, its only caller now that the in-screen switch this file used to
 * draw is gone.
 *
 * ⚠️ THE AGENDA'S ONE WRITE IS A TASK'S OWN TIME. A task chip's long press is
 * a list row's menu (`TaskActions`); on iOS it is the row's native menu and
 * drag (`TaskHold`), dropped on the clock or the all-day band. Nothing here
 * creates, moves or resizes a time block. A month day's tap is a menu: open
 * it in the agenda, or add a task due that day (Capture, preset).
 *
 * ⚠️ FOLD, FIXED HOURS. `App\Services\DayAgenda::from()`'s own rule, ported:
 * before `DEFAULT_FIRST_HOUR` (8) and at/after `DEFAULT_LAST_HOUR + 1` (20)
 * folds shut UNLESS it holds work or the reader's own clock sits in it —
 * `earlyOpen = earlyCount > 0 || (nowMinutes !== null && nowMinutes <
 * earlyMinutes)`, `lateOpen`'s mirror. This screen has no per-admin custom
 * window (nothing local to read one from), so `AGENDA_FIRST_HOUR`/
 * `AGENDA_LAST_HOUR` below are the product's own defaults, never a stored
 * preference. The web does NOT persist the fold across a reload (`AgendaHost
 * .tsx`'s own `earlyOpen`/`lateOpen` state, reseeded from the wire every
 * fresh window and never written to `localStorage` — only its ZOOM rung is);
 * this screen matches that and keeps the fold in plain component state too.
 *
 * ⚠️ PINCH ZOOM, PERSISTED. The web's own equivalent
 * (`useMineAgendaZoom.ts`) is a five-rung ladder from a CSS custom property;
 * this screen has no such property to read; a plain pixel height, clamped to
 * `[AGENDA_HOUR_HEIGHT_MIN, AGENDA_HOUR_HEIGHT_MAX]`, is this app's own
 * equivalent — see the constants in `calendarAgendaZoomMark.ts` for what was picked and why. Kept per
 * device via `calendarAgendaZoomMark.ts` (a `marks` row, not a schema bump),
 * matching the web's own per-browser persistence.
 *
 * ⚠️ CAPTURE-PHASE RESPONDER, AND WHAT A DEVICE CHECK MUST VERIFY. jsdom has
 * no real two-finger touch to raise, so this file's own tests drive the
 * `PanResponder` config directly (`CalendarScreen.test.tsx`'s own captured
 * `held.panConfig`) — real, but not proof against a real `ScrollView`'s own
 * native responder claiming the gesture first. A device (or simulator) pass
 * before this ships must confirm, on the actual agenda screen:
 *   1. A two-finger pinch changes the hour height smoothly WITHOUT the
 *      `ScrollView` also scrolling underneath it (the capture-phase claim,
 *      fix round #3 — the one thing jsdom cannot exercise at all).
 *   2. A one-finger drag still scrolls normally, before/after/between pinches.
 *   3. A tap on a chip still opens its task, before/after/between pinches.
 *   4. Releasing the pinch restores one-finger scrolling immediately.
 *   5. The point under the fingers stays roughly under them as the hour
 *      height changes (the focal-point math, fix round #2).
 *   6. A pinch cut off mid-gesture (a call, an alert, the app backgrounding)
 *      still persists the height it had reached (fix round #4).
 *   7. Force-quitting and reopening the app keeps the last pinched height.
 */

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type FlatListProps, type ViewToken } from 'react-native';

import { SharedTokens } from '../SharedTokens';
import { NATIVE_HOLD, TaskHold } from '../TaskHold';
import { TaskActions } from '../TaskActions';
import { TaskRow } from '../TaskRow';
import { closeOpenSwipe } from '../swipeOpen';
import { DropArea } from '../dragReorder';
import { completeTask, reopenTask, scheduleTask } from '@piju/core/actions/write';
import { Glyph, ICON } from '../icons';
import { completedTaskNews, useDone } from '../parts';
import { useReduceMotion } from '../reduceMotion';
import { RAIL_CLEARANCE } from '../surface';
import { type Anchor } from '../sheets/ContextMenu';
import { openCapture } from '../sheets/CaptureSheet';
import { colour, radius, space, text, themed } from '../theme';
import { mineLabels } from '@piju/ui/mine-labels';
import { scheduleStrings } from '@piju/ui/generated/schedule';
import { useApp, useView } from '../state';
import { canEditBoard } from '@piju/core/view/boards';
import { cardsWhereEditable, pendingKeys, type Card } from '@piju/core/view/cards';
import { myTasks, type MineNarrow, type MineScope } from '@piju/core/view/mine';
import { defaultWorkspaceOf } from '@piju/core/store/store';
import { addDays, daysBetween, isDay, weekStart } from '@piju/core/when/day';
import { clockTime as trimClock } from '@piju/core/when/format';
import { isoWeekdayOf, shiftYmd } from '@piju/core/when/calendar';
import { clampLength, DAY_MINUTES, DEFAULT_MINUTES, hhmm, layout, minutesOf, type LayoutItem } from '@piju/ui/components/app/mine/agendaCalc';
import { MineAgendaGrid, type MineAgendaColumn, type MineAgendaTimedBlock } from '@piju/ui/components/app/mine/MineAgendaGrid';
import { MineAgendaBand, type MineAgendaBandColumn } from '@piju/ui/components/app/mine/MineAgendaBand';
import { MineAgendaFold } from '@piju/ui/components/app/mine/MineAgendaFold';
import { MineCalendarGrid, type MineCalendarCalc, type MineCalendarGridProps } from '@piju/ui/components/app/mine/MineCalendarGrid';
import { MineCalendarChip, type MineCalendarChipShape, type MineChipHold } from '@piju/ui/components/app/mine/MineCalendarChip';
import { scheduleLabels } from '@piju/ui/schedule-labels';
import { useAgendaPinch } from './useAgendaPinch';
import { AgendaAim, useAgendaDrag } from './useAgendaDrag';
import { blockToChip, cardToChip, useCalendarEvents, type CalendarBlock } from './calendarEvents';
import { surfaceLabels } from '@piju/ui/surface-labels';
import { useDeviceEvents } from '../useDeviceEvents';
import type { DeviceEvent } from '../deviceEvents';
import { scheduleDays, type ScheduleDay } from '@piju/ui/components/app/mine/calendarItems';
import { MineScheduleList } from '@piju/ui/components/app/mine/MineScheduleList';
import { windowFor } from '@piju/core/sync/sync';
import { chipWords, icon } from './calendarChip';

/**
 * `App\Services\DayAgenda::DEFAULT_FIRST_HOUR`/`DEFAULT_LAST_HOUR`, ported —
 * never a stored preference on this client (see this file's own top
 * docblock).
 */
const AGENDA_FIRST_HOUR = 8;
const AGENDA_LAST_HOUR = 19;
const AGENDA_EARLY_MINUTES = AGENDA_FIRST_HOUR * 60;
const AGENDA_LATE_MINUTES = (AGENDA_LAST_HOUR + 1) * 60;

/** One entry per hour, 0-23 — `DayAgenda::bandOf()`, ported. Static: the window never varies on this client. */
type AgendaBand = 'early' | 'open' | 'late';

function bandOfHour(hour: number): AgendaBand {
  if (hour < AGENDA_FIRST_HOUR) return 'early';

  return hour > AGENDA_LAST_HOUR ? 'late' : 'open';
}

const AGENDA_HOURS: readonly AgendaBand[] = Array.from({ length: 24 }, (_unused, hour) => bandOfHour(hour));

/** `DayAgenda::inBand()`, ported: TOUCH, not start-in — a block that only ends inside a folded band still counts. */
function touchesAgendaBand(startMinutes: number, minutes: number, band: 'early' | 'late'): boolean {
  const first = Math.floor(startMinutes / 60);
  const last = Math.floor(Math.max(0, startMinutes + minutes - 1) / 60);

  for (let hour = first; hour <= Math.min(last, 23); hour++) {
    if (bandOfHour(hour) === band) return true;
  }

  return false;
}

/** The all-day band's own collapse — a chip COUNT standing in for "about three rows" (see `MineAgendaBand.tsx`'s own docblock on why: no layout pass here to count real rows). */
const AGENDA_BAND_MAX_VISIBLE = 6;

/**
 * D13 (fix round, finding 8): a card can share a numeric id with a DIFFERENT
 * workspace's card — `MyTasksScreen.tsx`'s own `keyOf`/Batch 1 defect, ported
 * here. `preferTenantId` (the default workspace, the one blocks are read
 * from) is the tie-break when more than one tenant answers the same id;
 * within a single DAY'S own list (agenda mode, or a month cell resolved
 * against `cardsByDay`) two cards never actually share a `(tenantId, id)`
 * pair, so this only matters for the rarer cross-day collision month mode's
 * bare `onOpenTask(id)` cannot otherwise tell apart (`MineCalendarGrid`'s own
 * callback carries no day/tenant context — a real, disclosed limit of that
 * shared component's interface, not silently accepted).
 */

function findCard(cards: readonly Card[], id: number, preferTenantId: number | null): Card | undefined {
  const matches = cards.filter((one) => one.id === id);

  if (matches.length <= 1) return matches[0];

  return matches.find((one) => one.tenantId === preferTenantId) ?? matches[0];
}

/**
 * `App\Services\TimeBlockReader::titleFor()`, ported verbatim: a bare
 * block's own title (`task_id === null` — the service enforces title-xor-
 * task_id on every write, so `block.title` is always set on this branch); a
 * linked task's LIVE title, by id, off the device's own `tasks` row —
 * `taskTitles` is `blockTaskTitles` from this file's own `data` (a plain
 * `id in (…)` read across every workspace, never `cards`, which is filtered by the due-
 * date range AND `mineFilter` and would blank a real, still-held task); or,
 * only for a task this device genuinely has not (or no longer) got, the
 * same redacted line the web falls back to (`app.time_block_task_unavailable`,
 * `mineLabels().calendarChrome.taskUnavailable`).
 */
function blockTitle(block: CalendarBlock, taskTitles: ReadonlyMap<number, string>, unavailableLabel: string): string {
  if (block.task_id === null) return block.title ?? '';

  const found = taskTitles.get(block.task_id);

  return found !== undefined ? found : unavailableLabel;
}

/** `Y-m-d` → a formatted heading, the shared calendar labels' own `weekdayName`/`monthName` — never the raw ISO string (finding 10). */
function dayHeading(ymd: string, said: ReturnType<typeof scheduleLabels>): string {
  const iso = isoWeekdayOf(ymd);
  const [year, month, dayOfMonth] = ymd.split('-').map(Number);

  if (!year || !month || !dayOfMonth) return ymd;

  const weekday = iso !== null ? `${said.weekdayName(iso)} ` : '';

  return `${weekday}${dayOfMonth} ${said.monthName(year, month)}`;
}


/**
 * The month view is ONE CONTINUOUS SCROLL of week rows (owner, TickTick's
 * month): no pages, no month edges but the line `MineCalendarGrid`'s own
 * `continuous` mode traces. A row is `MineCalendarGrid`'s 108px cell plus the
 * 1px rule under it — fixed, so `getItemLayout` never measures.
 */
const WEEK_ROW = 109;
/** Weeks loaded either side of today's at first, and added whenever an end comes near. */
const WEEK_PAD = 26;
const NONE = (): never[] => [];

/** `Y-m` shifted by whole months. */
function shiftMonth(ym: string, by: number): string {
  const at = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + by;

  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}`;
}

/** `from`'s month to `to`'s, whole — the Agenda's feed read: a day-to-day swipe stays inside one month row. */
function monthSpan(day: string): { from: string; to: string } {
  const first = `${day.slice(0, 7)}-01`;
  const next = `${shiftMonth(day.slice(0, 7), 1)}-01`;

  return { from: first, to: addDays(next, -1) };
}

/** Before `data` first resolves — a stable instance, never a fresh `Map` every render. */
const EMPTY_TITLES: ReadonlyMap<number, string> = new Map();
const VIEWABLE = { itemVisiblePercentThreshold: 50 };
/** A whole month is ONE list item: at 50% a month taller than two screens is never viewable. Any pixel counts; the topmost wins. */
const SCHEDULE_VIEWABLE = { itemVisiblePercentThreshold: 0 };
/** A month re-renders only when its own rows do — the header's `shown` moving redraws none. Handlers are re-made with `days`. */
const ScheduleMonth = memo(MineScheduleList, (a, b) => a.days === b.days && a.heading === b.heading && a.today === b.today
  && a.noteBefore === b.noteBefore && a.noteAfter === b.noteAfter && a.calc === b.calc && a.words === b.words && a.clock === b.clock);

type WeekShared = Omit<MineCalendarGridProps, 'mode' | 'gridStart' | 'gridEnd' | 'anchorMonth' | 'today' | 'dayCountFor' | 'testID'>;

/** One week row. `counts` is its seven day counts, joined — a row redraws only when its own numbers do. */
const MonthWeek = memo(function MonthWeek({ monday, counts, today, openDay, shared }: { monday: string; counts: string; today: string; openDay: string | null; shared: WeekShared }) {
  const count = counts.split(',').map(Number);

  return (
    <View style={styles.weekRow}>
      <MineCalendarGrid
        {...shared}
        mode="month"
        gridStart={monday}
        gridEnd={addDays(monday, 6)}
        anchorMonth={monday.slice(0, 7)}
        today={today}
        openDay={openDay}
        dayCountFor={(ymd) => count[daysBetween(monday, ymd)] ?? 0}
        testID="calendar-month-grid"
      />
    </View>
  );
});

export function CalendarScreen({ onOpen, mode, onMode, mineFilter, space }: {
  onOpen: (card: Card) => void;
  /**
   * Controlled — `MyTasksScreen`'s own left-menu Agenda/Month toggle is
   * `CalendarScreen`'s only caller now (the in-screen switch this file used
   * to draw is gone), so there is no uncontrolled case left to serve.
   */
  mode: 'agenda' | 'month' | 'schedule';
  onMode: (mode: 'agenda' | 'month' | 'schedule') => void;
  /**
   * Present only from `MyTasksScreen`: narrows the cards this screen draws
   * to the SAME rows `myTasks()` would answer for that scope/filter/narrow,
   * as the web's `/mine?view=calendar` does. Absent keeps today's behaviour —
   * every held task with a due date, whatever the scope or filters say.
   */
  mineFilter?: { filter: number | null; scope: MineScope; narrow: MineNarrow };
  /**
   * Present only from a space's own Layout switch (O16): one board's tasks —
   * homed there or linked in — and no time blocks (a block has no space).
   * `mineFilter` is ignored when this is set. `narrow`: the board's own
   * filters (a saved view's too) — `SpaceFilters` narrows every layout.
   */
  space?: { tenantId: number; spaceId: number; narrow?: MineNarrow };
}): React.ReactElement {
  const app = useApp();
  const setMode = onMode;
  const [day, setDay] = useState(app.today);
  /** The task whose long-press menu is open (`TaskActions`, as a list row's) — `at`, when given, is the finger's own point, `MyTasksScreen`'s own `acting` shape. */
  const [acting, setActing] = useState<{ card: Card; at?: Anchor } | null>(null);
  const sayDone = useDone();

  // ── Month: the weeks loaded, Mondays from `first` — widened at either end
  // as the list nears it, and the store is read for exactly that range.
  const [weeks, setWeeks] = useState(() => ({ first: addDays(weekStart(app.today, app.first), -7 * WEEK_PAD), count: 2 * WEEK_PAD + 1 }));
  // ── Schedule (the Agenda list): every month of the sync window, fixed — the store holds no task outside it.
  // ⚠️ NEVER GROWN BY A REACH: each reach moved `from`/`to`, restarting the read below, and the list grew
  // itself from the top (phone, 2026-09-29: opened at July, no tasks, today's month blank).
  const sync = useMemo(() => windowFor(app.today), [app.today]);
  const from = mode === 'month' ? weeks.first : mode === 'schedule' ? `${sync.calendarFrom.slice(0, 7)}-01` : day;
  const to = mode === 'month' ? addDays(weeks.first, weeks.count * 7 - 1) : mode === 'schedule' ? monthSpan(sync.calendarTo).to : day;

  const data = useView(async (held) => {
    const pending = await pendingKeys(held.db);
    // The list reads by overlap: a task begun before the month and due after it is still in it.
    const inSpace = space
      ? ' and t.tenant_id = ? and (t.space_id = ? or exists (select 1 from links l where l.tenant_id = t.tenant_id and l.task_id = t.id and l.space_id = ?))'
      : '';
    const spaceArgs = space ? [space.tenantId, space.spaceId, space.spaceId] : [];
    let cards = mode === 'schedule'
      ? await cardsWhereEditable(held.db, `t.due_date >= ? and coalesce(t.start_date, t.due_date) <= ?${inSpace}`, [from, to, ...spaceArgs], held.today, pending)
      : await cardsWhereEditable(held.db, `t.due_date >= ? and t.due_date <= ?${inSpace}`, [from, to, ...spaceArgs], held.today, pending);

    // `MyTasksScreen`'s own scope/filter/narrow (this batch's own plan) —
    // kept only to the rows `myTasks()` would answer, the cheapest call
    // shape (no sections/subtasks/fields/collaborators; only a membership set
    // is wanted here).
    if (mineFilter && !space) {
      const mine = await myTasks(held.db, held.today, mineFilter.filter, mineFilter.scope, mineFilter.narrow, 'when', 'date', 'asc');
      const allowed = new Set(mine.groups.flatMap((group) => group.cards).map((card) => `${card.tenantId}:${card.id}`));

      cards = cards.filter((card) => allowed.has(`${card.tenantId}:${card.id}`));
    }

    // Only a narrow that says something is worth the board's own read.
    if (space?.narrow && Object.values(space.narrow).some((value) => value != null && value !== '')) {
      const board = await myTasks(held.db, held.today, null, 'all', space.narrow, 'when', 'date', 'asc', false, false, true, false, space, held.clockFormat, false);

      // Unnarrowed, the board's own read answers only its listed rows; the calendar keeps every linked one.
      if (board.narrowed > 0 || space.narrow.q?.trim()) {
        const allowed = new Set(board.groups.flatMap((group) => group.cards).map((card) => `${card.tenantId}:${card.id}`));

        cards = cards.filter((card) => allowed.has(`${card.tenantId}:${card.id}`));
      }
    }

    // D13 (fix round, finding 8): read blocks from the DEFAULT workspace
    // only — `localProjection.ts`'s own `localCalendar()`, ported. A time
    // block has one workspace; a device with several has no "which one"
    // to ask for anything else. Never filtered by `mineFilter` — a time block
    // has no scope/filter concept.
    const defaultWorkspace = await defaultWorkspaceOf(held.db);
    const blocks = defaultWorkspace && !space
      ? await held.db.all<CalendarBlock>(
        `select tenant_id, id, task_id, title, block_date, start_time, duration_minutes, completed_at
           from time_blocks
          where tenant_id = ? and block_date >= ? and block_date <= ?
          order by block_date, start_time`,
        [defaultWorkspace.tenantId, from, to]
      )
      : [];

    // `TimeBlockReader::titleFor()`, ported: a block's title comes off the
    // TASK ROW ITSELF, by id — never off `cards` above, which is filtered by
    // the due-date range AND `mineFilter`. A task blocked today but due
    // later, completed, assigned elsewhere, or simply outside "My tasks"'
    // own narrowing is still a task this device HAS; the web's own rule
    // shows its title regardless — only a task the device does not (or no
    // longer) have at all falls back to the "can no longer open" line
    // (`blockTitle()`, below). One query for every block on screen, never
    // one per block, same discipline as the PHP this ports.
    const blockTaskIds = [...new Set(blocks.map((block) => block.task_id).filter((id): id is number => id !== null))];
    const blockTaskTitles = new Map<number, string>();

    // ⚠️ EVERY WORKSPACE, NOT THE DEFAULT ONE: a block in the reader's own
    // plan can hold a task from any workspace they belong to (owner's Pixel,
    // 2026-09-25: "a task you can no longer open" on tasks that opened fine).
    // Task ids are server identity keys, unique across tenants.
    if (blockTaskIds.length > 0) {
      const rows = await held.db.all<{ id: number; title: string | null }>(
        `select id, title from tasks where id in (${blockTaskIds.map(() => '?').join(',')})`,
        blockTaskIds
      );

      for (const row of rows) blockTaskTitles.set(row.id, row.title ?? '');
    }

    return { cards, blocks, defaultTenantId: defaultWorkspace?.tenantId ?? null, blockTaskTitles };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, mode === 'schedule', mineFilter?.filter, mineFilter?.scope, JSON.stringify(mineFilter?.narrow), space?.tenantId, space?.spaceId, JSON.stringify(space?.narrow)]);

  const said = useMemo(() => scheduleLabels(app.locale), [app.locale]);
  const mineCalc: MineCalendarCalc = useMemo(() => ({
    daysBetween(start, end) {
      if (!isDay(start) || !isDay(end)) return [];
      const span = daysBetween(start, end);

      return span < 0 ? [] : Array.from({ length: span + 1 }, (_unused, at) => addDays(start, at));
    },
    isoWeekdayOf,
    shiftYmd,
    dayOfMonth: (ymd) => Number(ymd.slice(8, 10)),
    monthOf: (ymd) => ymd.slice(0, 7),
    weekdayShort: (iso) => said.weekdayName(iso).slice(0, 3),
  }), [said]);

  const cardsByDay = useMemo(() => {
    const map = new Map<string, Card[]>();

    for (const card of data?.cards ?? []) {
      if (!card.dueDate) continue;
      map.set(card.dueDate, [...(map.get(card.dueDate) ?? []), card]);
    }

    return map;
  }, [data]);
  const blocksByDay = useMemo(() => {
    const map = new Map<string, CalendarBlock[]>();

    for (const block of data?.blocks ?? []) {
      map.set(block.block_date, [...(map.get(block.block_date) ?? []), block]);
    }

    return map;
  }, [data]);

  const words = chipWords(app.locale);
  const defaultTenantId = data?.defaultTenantId ?? null;
  const blockTaskTitles = data?.blockTaskTitles ?? EMPTY_TITLES;
  const blockUnavailableLabel = mineLabels(app.locale).calendarChrome.taskUnavailable;
  const openChip = (chip: MineCalendarChipShape) => {
    if (chip.taskId === null) return;

    const found = findCard(data?.cards ?? [], chip.taskId, defaultTenantId);

    if (found) onOpen(found);
  };

  // ── Month mode: each day's count — its tasks plus the default workspace's blocks, as the agenda draws them.
  const countsByDay = useMemo(() => {
    const map = new Map<string, number>();

    for (const card of data?.cards ?? []) if (card.dueDate) map.set(card.dueDate, (map.get(card.dueDate) ?? 0) + 1);
    // A block linked to a task due the SAME day is that task's own row in the panel (`panelRowsFor`), so it is not a second item.
    const dueOn = new Set((data?.cards ?? []).map((card) => `${card.tenantId}:${card.id}:${card.dueDate}`));

    for (const block of data?.blocks ?? []) {
      if (block.task_id !== null && dueOn.has(`${defaultTenantId}:${block.task_id}:${block.block_date}`)) continue;
      map.set(block.block_date, (map.get(block.block_date) ?? 0) + 1);
    }

    return map;
  }, [data, defaultTenantId]);
  const weekList = useMemo(() => Array.from({ length: weeks.count }, (_unused, at) => addDays(weeks.first, at * 7)), [weeks]);
  /** `Y-m` — the month most of the viewable weeks' days sit in, the header's. */
  const [shown, setShown] = useState(app.today.slice(0, 7));
  /** The Agenda list's LAST month on screen: several short months show at once, and each needs its feed. */
  const [shownLast, setShownLast] = useState(app.today.slice(0, 7));
  /**
   * The phone's own calendars (dev-docs/2026-09-25-phone-device-calendars.md):
   * read for the weeks round the Agenda's day or the Month's month, drawn as
   * read-only `ics` chips that open in the phone's Calendar — never a task.
   */
  // A space calendar draws no device or Google events (the web's `SpaceController`): a null anchor reads nothing.
  const device = useDeviceEvents(space ? null : mode === 'agenda' ? day : `${shown}-01`);
  const deviceState = space ? 'off' : device.state;
  // The month on screen and its neighbours — never every loaded week (up to 26 months, each a GET).
  const feedLast = mode === 'schedule' && shownLast > shown ? shownLast : shown;
  const feedSpan = mode === 'agenda' ? monthSpan(day) : { from: monthSpan(addDays(`${shown}-01`, -1)).from, to: monthSpan(addDays(monthSpan(`${feedLast}-01`).to, 1)).to };
  const events = useCalendarEvents(device, feedSpan.from, feedSpan.to, !!space);
  const phone = surfaceLabels(app.locale).phoneCalendars;
  /**
   * The month opens on `day`'s month — the agenda's day follows it back, as
   * the old one-month window did — with the week holding its 1st at the top,
   * so most of what shows IS that month. "This month" reopens it on today's
   * (`reopen`), which also covers a today the loaded weeks no longer reach.
   */
  const [reopen, setReopen] = useState(0);
  /**
   * The month's own inline day panel (owner, TickTick's expandable day):
   * tapping a day opens it directly under that day's week row, tapping it
   * (or the lit day) again closes it, and tapping another day moves it —
   * `null` for closed. Declared here, ABOVE the `openedFor !== opening`
   * render-phase block below, so that block can reset it in the same pass —
   * review finding 4: a stale panel left `initialScrollIndex` pointed at a
   * week that had shifted out from under it once "This month" remounted the
   * list; resetting here, in the SAME render that reanchors `weeks`, keeps
   * the two in step, rather than a separate effect racing it one render late.
   */
  const [openDay, setOpenDay] = useState<string | null>(null);
  // ⚠️ FIX ROUND, ADVERSARIAL FINDING 2: `app.first` IS PART OF THE KEY. A
  // live week-start change is not a `day`/`reopen` change, so without it the
  // header (recomputed every render from `app.first`) rotated while `weeks`
  // stayed anchored to the OLD start day — and, since `weeks` was never
  // rebuilt, `daysBetween(weeks.first, openWeek) / 7` below went fractional
  // the moment the two first-days disagreed.
  const opening = mode === 'month' ? `${day.slice(0, 7)}:${reopen}:${app.first}` : null;
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const openWeek = weekStart(`${day.slice(0, 7)}-01`, app.first);
  let openIndex = daysBetween(weeks.first, openWeek) / 7;

  if (openedFor !== opening) {
    // Adjusted during render, so the list's first mount already sees it.
    setOpenedFor(opening);
    if (openDay !== null) setOpenDay(null);
    if (opening !== null) {
      setShown(day.slice(0, 7));
      // Not an integer means `weeks` is anchored to a first day that is no
      // longer `app.first`'s — realign rather than hand `FlatList` a
      // fractional `initialScrollIndex`.
      if (openIndex < 0 || openIndex > weeks.count - 6 || !Number.isInteger(openIndex)) {
        setWeeks({ first: addDays(openWeek, -7 * WEEK_PAD), count: 2 * WEEK_PAD + 1 });
        openIndex = WEEK_PAD;
      }
    }
  }
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    // The top-most viewable item owns the title: a week row's month is the one
    // most of its days sit in (its fourth day — a row changes month once); the
    // open day's panel, when it is what tops the screen, is its day's month.
    // (A tally over every viewable row named October over a September panel.)
    const top = viewableItems[0]?.item;

    if (typeof top !== 'string') return;
    setShown(top.startsWith('panel:') ? top.slice(6, 13) : addDays(top, 3).slice(0, 7));
  }).current;
  // Still reset on a mode change AWAY from month (agenda has no panel of its
  // own) — `opening` above only tracks month's own reopen/day/first-day key,
  // never a plain flip to agenda, so this is not the redundant effect the
  // review found (that one raced the render-phase reset above one render
  // late; this one covers a different transition entirely).
  useEffect(() => { if (mode !== 'month') setOpenDay(null); }, [mode]);

  // Add task on a space's calendar creates INTO that space, and only for someone who can edit it (the board's own Fab gate).
  const canAdd = useView((held) => (space ? canEditBoard(held.db, space.tenantId, space.spaceId) : Promise.resolve(true)), [space?.tenantId, space?.spaceId]) === true;
  const deviceOn = deviceState === 'on' || events.any;
  const shared: WeekShared = useMemo(() => {
    const mine = mineLabels(app.locale);

    return {
      calc: mineCalc, canEdit: false, chipsFor: NONE, spanRowsFor: NONE, undated: [], chipVocabulary: chipWords(app.locale),
      firstDay: app.first, clock: app.clockFormat,
      vocabulary: {
        openDayAriaLabel: (date) => mine.openDay(date),
        // Fix round #7 — the real, generated pluralised sentence (`js.task_count`).
        // "N tasks" would be false once the phone's events count too (L14).
        taskCountLabel: (count) => (deviceOn ? phone.dayItems(count) : mine.toolbar.taskCount(count)),
        addTaskAriaLabel: () => '',
        noDueDate: '',
        undatedDropHint: '',
      },
      icon,
      // `cellMode: 'count'` draws no link, no chip and no ⋯: these are never called.
      renderLink: (_href, content) => content,
      weekHrefFor: (monday) => monday,
      dayHrefFor: (ymd) => ymd,
      onOpenTask: () => {},
      onRowMenu: () => {},
      cellMode: 'count',
      onPickDay: (ymd) => { setOpenDay((was) => (was === ymd ? null : ymd)); },
      // ponytail: a three-letter slice, as `weekdayShort` does; a `schedule_month_short_N` set if a locale needs another length.
      continuous: { monthLabel: (ymd) => said.monthNameOnly(Number(ymd.slice(5, 7))).slice(0, 3) },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.locale, app.first, app.clockFormat, mineCalc, said, deviceOn]);
  const renderWeek = useCallback(({ item }: { item: string }) => {
    // Only the ONE week that actually holds `openDay` gets a non-null value
    // — every other row keeps seeing `null`, before and after a tap, so
    // `MonthWeek`'s own `memo()` still bails out for the five-plus rows a
    // panel open/move/close never actually touches (review finding 8).
    const weekOpenDay = openDay !== null && daysBetween(item, openDay) >= 0 && daysBetween(item, openDay) < 7 ? openDay : null;

    return (
      <MonthWeek
        monday={item}
        counts={Array.from({ length: 7 }, (_unused, at) => (countsByDay.get(addDays(item, at)) ?? 0) + events.chipsFor(addDays(item, at)).length).join(',')}
        today={app.today}
        openDay={weekOpenDay}
        shared={shared}
      />
    );
  }, [countsByDay, app.today, openDay, shared, events.chipsFor]);
  // ── The month list's own data: every loaded week, plus — while a day's
  // panel is open — one extra entry right after that week, so the panel
  // becomes its own list item rather than growing the week row it belongs
  // to. `MineCalendarGrid`'s week row is a FIXED `WEEK_ROW` height that
  // `getItemLayout` (below) already trusts for every other row and for
  // `initialScrollIndex`/`maintainVisibleContentPosition`'s own prepend math
  // — folding the panel INTO that row would make its real height diverge
  // from the one the list already believes, silently misplacing every row
  // beneath it. A second, separately-sized list item keeps every row's
  // height decidable without measuring: `WEEK_ROW` for a week, `panelHeight`
  // for the one panel entry.
  const panelItem = openDay === null ? null : `panel:${openDay}`;
  const listData = useMemo(() => {
    if (panelItem === null) return weekList;

    const weekOfOpenDay = weekStart(panelItem.slice(6), app.first);
    const at = weekList.indexOf(weekOfOpenDay);

    if (at === -1) return weekList;

    const next = weekList.slice();

    next.splice(at + 1, 0, panelItem);

    return next;
  }, [weekList, panelItem, app.first]);
  const panelIndex = panelItem === null ? -1 : listData.indexOf(panelItem);
  const { height: windowHeight } = useWindowDimensions();
  /** Capped at ~46% of the screen (the brief's own 45-50%), scrolling internally past that. */
  const panelCap = Math.round(windowHeight * 0.46);
  /** The panel hugs its content up to the cap; the list's `getItemLayout` needs the height it really has, so `onLayout` reports it. */
  const [panelMeasured, setPanelMeasured] = useState<number | null>(null);
  const panelHeight = Math.min(panelMeasured ?? panelCap, panelCap);
  // A stable reference, never a fresh array literal every render — `FlatList`
  // treats a changed `extraData` identity as "re-render what's on screen",
  // so a new array each render defeated that check for every row, panel or
  // not (review finding 8's other half).
  const monthExtraData = useMemo(() => [openDay, panelHeight, events.chipsFor] as const, [openDay, panelHeight, events.chipsFor]);
  const monthListRef = useRef<FlatList<string>>(null);
  const reduceMotion = useReduceMotion();
  /** The month list's own scroll offset and box height — `onScroll`/`onLayout` below, read only by the scroll-into-view effect. */
  const monthScrollYRef = useRef(0);
  const monthViewportHeightRef = useRef(0);

  // Scroll the panel into view once it opens or moves — review round 2,
  // finding C: the FIRST version of this checked "is the day's WEEK
  // visible", which answered yes even while the panel itself (which sits
  // BELOW that week) was mostly below the fold — the actual bug reported
  // from a device. The real question is the panel's own top/bottom offset
  // (the same arithmetic `getItemLayout` above uses — every row before
  // `panelIndex` is a plain `WEEK_ROW`, so the panel's own top is simply
  // `WEEK_ROW * panelIndex`) against the CURRENT scroll offset and viewport
  // height. Fully visible: do nothing. Taller than the viewport: align its
  // TOP with the viewport's top. Otherwise: align its BOTTOM with the
  // viewport's bottom — the one placement that keeps the tapped day's own
  // row and the panel under it both on screen, from either direction.
  useEffect(() => {
    if (panelIndex === -1) return;

    const viewHeight = monthViewportHeightRef.current;

    if (viewHeight === 0) return; // Not laid out yet — nothing to compare against.

    const panelTop = WEEK_ROW * panelIndex;
    const panelBottom = panelTop + panelHeight;
    const viewTop = monthScrollYRef.current;
    const viewBottom = viewTop + viewHeight;

    if (panelTop >= viewTop && panelBottom <= viewBottom) return; // Already fully visible.

    const offset = panelHeight > viewHeight ? panelTop : panelBottom - viewHeight;

    monthListRef.current?.scrollToOffset({ offset: Math.max(0, offset), animated: !reduceMotion });
  }, [openDay, panelIndex, panelHeight]);

  // ── Agenda mode — one day, unfolded.
  const dayCards = cardsByDay.get(day) ?? [];
  const dayBlocks = blocksByDay.get(day) ?? [];
  const dayEvents = events.chipsFor(day);
  const timedEvents = dayEvents.filter((one) => one.chip.time !== null);
  const timedCards = dayCards.filter((card) => card.dueTime !== null);
  // ⚠️ FIX ROUND, HIGH #1 — `clampLength()`, PORTED, NOT A BARE `?? 30`. Both
  // the server's default length (`DayAgenda::lengthOf`'s own 60, not 30) and
  // its floor/ceiling (`max(5, min(m, 1440 - start))`) matter here: an
  // unclamped duration can carry a task well past midnight in this file's own
  // `layout()`, and — since `earlyCount`/`lateCount` below read this SAME
  // array — can wrongly touch (or wrongly miss) a fold band the server's own
  // arithmetic would not have. One clamp, fed to both.
  const items: LayoutItem[] = [
    ...timedCards.map((card) => {
      const start = minutesOf(card.dueTime) ?? 0;

      return { start, minutes: clampLength(card.durationMinutes ?? DEFAULT_MINUTES, start), title: card.title };
    }),
    ...dayBlocks.map((block) => {
      const start = minutesOf(trimClock(block.start_time)) ?? 0;

      return { start, minutes: clampLength(block.duration_minutes ?? DEFAULT_MINUTES, start), title: block.title ?? '' };
    }),
    ...timedEvents.map(({ chip }) => {
      const start = minutesOf(chip.time) ?? 0;

      return { start, minutes: clampLength(chip.minutes ?? DEFAULT_MINUTES, start), title: chip.title };
    }),
  ];
  const placed = layout(items);
  const untimedCards = dayCards.filter((card) => card.dueTime === null);
  const timedBlocks: MineAgendaTimedBlock[] = [
    ...timedCards.map((card, at) => ({
      // Compound key — two workspaces are two id spaces (finding 8, `MyTasksScreen.tsx`'s own `keyOf`).
      key: `task:${card.tenantId}:${card.id}`, start: placed[at]!.start, minutes: placed[at]!.minutes,
      lane: placed[at]!.lane, lanes: placed[at]!.lanes, chip: { ...cardToChip(card, false, app.me, space ?? null), due: null }, pending: card.pending,
    })),
    ...dayBlocks.map((block, at) => {
      const placement = placed[timedCards.length + at]!;

      return {
        key: `block:${block.tenant_id}:${block.id}`, start: placement.start, minutes: placement.minutes,
        lane: placement.lane, lanes: placement.lanes,
        chip: blockToChip(
          block,
          dayCards.find((c) => c.id === block.task_id && c.tenantId === defaultTenantId),
          blockTitle(block, blockTaskTitles, blockUnavailableLabel)
        ),
      };
    }),
    // The phone's events take lanes like blocks do; a task drag passes over them (L12).
    ...timedEvents.map((one, at) => {
      const placement = placed[timedCards.length + dayBlocks.length + at]!;

      return { key: `event:${one.key}`, start: placement.start, minutes: placement.minutes, lane: placement.lane, lanes: placement.lanes, chip: one.chip };
    }),
  ];
  const columns: MineAgendaColumn[] = [{ key: day, isToday: day === app.today, blocks: timedBlocks }];
  const nowMinutes = day === app.today ? (minutesOf(app.clock.time()) ?? 0) : 0;
  /** `null` on any day but today — `DayAgenda::from()`'s own rule: a band is not unfolded because of the clock on a day the reader is not looking at. */
  const nowMinutesForFold = day === app.today ? minutesOf(app.clock.time()) : null;

  const earlyCount = items.filter((one) => touchesAgendaBand(one.start, one.minutes, 'early')).length;
  const lateCount = items.filter((one) => touchesAgendaBand(one.start, one.minutes, 'late')).length;
  const naturalEarlyOpen = earlyCount > 0 || (nowMinutesForFold !== null && nowMinutesForFold < AGENDA_EARLY_MINUTES);
  const naturalLateOpen = lateCount > 0 || (nowMinutesForFold !== null && nowMinutesForFold >= AGENDA_LATE_MINUTES);

  const [earlyOpen, setEarlyOpen] = useState(naturalEarlyOpen);
  const [lateOpen, setLateOpen] = useState(naturalLateOpen);
  const [allDayExpanded, setAllDayExpanded] = useState(false);

  // Reseed to the natural defaults on a real day change — `AgendaHost.tsx`'s
  // own `windowSignature` reseed, ported for a screen whose only "window" is
  // the day picked. Never re-closes on its own otherwise; see the effect below.
  useEffect(() => {
    setEarlyOpen(naturalEarlyOpen);
    setLateOpen(naturalLateOpen);
    setAllDayExpanded(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  // Reveal — never re-close — once fresh data actually shows work in a
  // folded band, the same day still selected: `AgendaHost.tsx`'s own
  // `lastPage`-driven reveal, ported.
  useEffect(() => {
    if (data === null) return;
    setEarlyOpen((was) => was || earlyCount > 0);
    setLateOpen((was) => was || lateCount > 0);
    // `dayEvents` too: the phone's events can land after the tasks (H4).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, dayEvents]);

  /** `agenda.js:1633-1635`'s own rule, ported: a band holding work cannot be folded closed. */
  function toggleEarly(): void {
    if (earlyCount > 0 && earlyOpen) return;
    setEarlyOpen((was) => !was);
  }

  function toggleLate(): void {
    if (lateCount > 0 && lateOpen) return;
    setLateOpen((was) => !was);
  }

  const windowStart = earlyOpen ? 0 : AGENDA_EARLY_MINUTES;

  // ── Pinch zoom — see this file's own top docblock (`useAgendaPinch.ts`).
  // The drag below (`useAgendaDrag`) rides its responder.
  const pinch = useAgendaPinch(app.db, windowStart);
  const { hourHeightPx, pinching, panHandlers: pinchHandlers, wrapRef: agendaWrapRef, scrollRef: agendaScrollRef, scrollYRef, wrapperPageYRef, gridTopRef } = pinch;

  // ── All-day band — `MineAgendaBand`'s own data, collapsed per this file's
  // top docblock.
  const bandColumns: MineAgendaBandColumn[] = [{
    date: day,
    // Tasks, then events: the web's day list is `array_merge(tasks, google, subscribed)` (`MyTasksController`).
    chips: [...untimedCards.map((card) => ({ ...cardToChip(card, false, app.me, space ?? null), due: null })), ...dayEvents.filter((one) => one.chip.time === null).map((one) => one.chip)],
    collapse: {
      maxVisible: AGENDA_BAND_MAX_VISIBLE,
      expanded: allDayExpanded,
      onToggleMore: () => setAllDayExpanded(true),
      // `mineLabels().others` — `app.board_others` ("+:count more"), the
      // real iOS-style wording, not `surfaceLabels().homeShowMore`'s
      // "Show :count more" stand-in.
      moreLabel: (hidden) => mineLabels(app.locale).others(hidden),
    },
  }];

  // ── Agenda: a list row's own long-press menu and, on iOS, its native drag
  // (`TaskHold`). A task dropped on the clock takes that time on this day; on
  // the all-day band (anything above the clock), no time — the web agenda's
  // own `POST /items/{id}/schedule` (`agendaDrag.ts`), as `task.schedule`.
  // `data?.cards ?? []`, never `dayCards` — the month panel's own long-press
  // menu (below) reuses this same handler for a day that is not `day` at
  // all; `data.cards` already spans the whole loaded range in both modes.
  const cardOf = (chip: MineCalendarChipShape): Card | undefined => (chip.taskId === null ? undefined : findCard(data?.cards ?? [], chip.taskId, defaultTenantId));
  const menuFor = (chip: MineCalendarChipShape): void => {
    const card = cardOf(chip);

    if (card) setActing({ card }); else openChip(chip);
  };
  // The drag (`useAgendaDrag`): a task dropped on the clock takes that time, on the band none.
  const drag = useAgendaDrag<Card>(pinch, {
    windowStart,
    windowEnd: lateOpen ? DAY_MINUTES : AGENDA_LATE_MINUTES,
    span: (card) => ({ from: minutesOf(card.dueTime), length: clampLength(card.durationMinutes ?? DEFAULT_MINUTES, 0) }),
    onDrop: (card, outcome) => {
      const time = outcome.kind === 'band' ? null : hhmm(outcome.start);

      if (card.dueDate === day && trimClock(card.dueTime) === time) return;
      // ⚠️ A REFUSED WRITE CHANGES NOTHING ON SCREEN — the chip is drawn from the
      // store, which kept the old time; the list rows' own drop is as quiet.
      scheduleTask(app.db, card.tenantId, card.id, { due_date: day, due_time: time }).then(() => app.touch(), () => {});
    },
  });
  /** iOS: `TaskHold`'s native menu and drag round each task chip. */
  const holdChip: MineChipHold | undefined = NATIVE_HOLD ? (chip, node, style) => {
    const card = cardOf(chip);

    // The server refuses a scheduled write from a reader with no edit right on the task; offer no drag for one.
    return card ? <TaskHold card={card} onOpen={() => onOpen(card)} style={style} drag={drag.hold(card, card.canEdit !== false)}>{node}</TaskHold> : node;
  } : undefined;
  /** Elsewhere: the long press arms, the let-go opens the menu, a move drags (the pinch responder claims it). */
  const holdRow = (chip: MineCalendarChipShape): void => {
    const card = cardOf(chip);

    // No card to act on, or no edit right on it: the menu at once, `MyTasksScreen`'s own locked-lane rule — no arming, no knock.
    if (!card || card.canEdit === false) { menuFor(chip); return; }
    drag.arm(card);
  };
  const releaseRow = (chip: MineCalendarChipShape): void => {
    const card = drag.release((held) => held.id === chip.taskId);

    if (card) setActing({ card });
  };

  // ── Month's own inline day panel (owner, TickTick's expandable day): the
  // SAME rows the agenda draws for the same items, never a new task row —
  // `TaskRow` (a task/milestone/approval's own checkbox, "Today"/time and
  // space name, exactly as `MyTasksScreen`'s own list already draws them —
  // this file's own chip-based agenda has no checkbox at all, so a chip
  // cannot stand in for one) and `MineCalendarChip` (a bare time block,
  // exactly what the agenda's own band/grid already draw for one). Review
  // finding 7: the agenda wires `onRowHold`/`onRowRelease`/`holdChip` onto
  // EVERY chip it draws, block chips included (`MineAgendaBand.tsx`'s own
  // `renderChip`) — a bare block's long press still resolves to nothing
  // today (`cardOf` returns `undefined` for a chip with no `taskId`, which
  // is every block), but the WIRING itself is unconditional there. The panel
  // below wires the same `holdRow`/`releaseRow`/`holdChip` onto its own
  // block chip for parity, rather than silently omitting it.
  async function togglePanelCard(card: Card): Promise<void> {
    await (card.done ? reopenTask(app.db, card.tenantId, card.id) : completeTask(app.db, card.tenantId, card.id));

    app.touch();
    // `MyTasksScreen`'s/`BoardScreen`'s own `toggle()`, verbatim: the Undo
    // toast and its announcement only fire from here, never from `app.touch()`.
    if (!card.done) sayDone(await completedTaskNews(app, card));
  }
  function panelRowsFor(ymd: string): Array<{ key: string; kind: 'card'; card: Card } | { key: string; kind: 'block'; block: CalendarBlock } | { key: string; kind: 'event'; event: DeviceEvent }> {
    const cards = cardsByDay.get(ymd) ?? [];
    const blocks = blocksByDay.get(ymd) ?? [];
    // Owner (device review, Tue 22 Sep): a block linked to a task that is
    // ALSO due this day is the SAME piece of work TickTick shows once — the
    // task row, not a second block row underneath it. `minutesFor` below
    // then sorts that task row by the BLOCK's own time (when it has one, the
    // schedule that block actually represents) rather than the task's own
    // due time, which the merge would otherwise silently drop from the
    // ordering.
    const cardKey = (card: Card): string => `${card.tenantId}:${card.id}`;
    const cardKeys = new Set(cards.map(cardKey));
    const blockMinutesByCardKey = new Map<string, number>();
    const mergedBlockIds = new Set<number>();

    for (const block of blocks) {
      if (block.task_id === null) continue;
      const key = `${defaultTenantId}:${block.task_id}`;

      if (!cardKeys.has(key)) continue;
      mergedBlockIds.add(block.id);
      if (!blockMinutesByCardKey.has(key)) blockMinutesByCardKey.set(key, minutesOf(trimClock(block.start_time)) ?? 0);
    }

    const minutesFor = (card: Card): number | null => blockMinutesByCardKey.get(cardKey(card)) ?? minutesOf(card.dueTime);
    const rows = [
      ...cards.map((card) => ({ key: `task:${card.tenantId}:${card.id}`, kind: 'card' as const, card, minutes: minutesFor(card) })),
      ...blocks.filter((block) => !mergedBlockIds.has(block.id))
        .map((block) => ({ key: `block:${block.tenant_id}:${block.id}`, kind: 'block' as const, block, minutes: minutesOf(trimClock(block.start_time)) })),
      // The phone's events, Home's order: all-day first (before every clock), then by time.
      ...events.chipsFor(ymd).map((event) => ({ key: `event:${event.key}`, kind: 'event' as const, event, minutes: event.chip.time === null ? -1 : minutesOf(event.chip.time) })),
    ];

    // Timed first, earliest to latest; untimed (no minutes at all) last.
    return rows.sort((a, b) => (a.minutes ?? Number.MAX_SAFE_INTEGER) - (b.minutes ?? Number.MAX_SAFE_INTEGER));
  }
  /** A bare block row — `holdRow`/`releaseRow`/`holdChip` wired exactly as the agenda's own `renderChip()` wires them onto every chip it draws (review finding 7). */
  function renderBlockRow(block: CalendarBlock, key: string): React.ReactElement {
    // Owner (device review, round 2): the ORIGINAL defect was never scoped
    // to the panel — `cardsByDay`/`data.cards` are both filtered by the
    // due-date range AND `mineFilter`, so a block linked to a task blocked
    // today but due elsewhere, completed, or simply outside "My tasks"' own
    // narrowing read blank in the AGENDA too. `blockTitle()` (this file's own
    // port of `TimeBlockReader::titleFor()`) is the fix, shared by both.
    const linkedTask = block.task_id === null ? undefined : findCard(data?.cards ?? [], block.task_id, defaultTenantId);
    const title = blockTitle(block, blockTaskTitles, blockUnavailableLabel);
    // The panel is already one named day — repeating "22/09" on every row
    // said nothing the heading above it had not already said. `due: null`
    // drops that fact's date+time line; `agendaAt` reveals the SAME
    // time-only text the agenda's own brief blocks show at the head of the
    // title line (`MineAgendaBlock.tsx`'s own `agendaAt={brief}`).
    const chip: MineCalendarChipShape = { ...blockToChip(block, linkedTask, title), due: null };
    const face = (
      <MineCalendarChip
        key={key}
        chip={chip}
        agendaAt
        vocabulary={words}
        icon={icon}
        clock={app.clockFormat}
        onOpen={block.task_id === null ? undefined : () => { if (linkedTask) onOpen(linkedTask); }}
        onLongPress={NATIVE_HOLD ? undefined : () => holdRow(chip)}
        onPressOut={NATIVE_HOLD ? undefined : () => releaseRow(chip)}
        testID={`calendar-month-panel-block-${block.id}`}
      />
    );

    return holdChip ? <React.Fragment key={key}>{holdChip(chip, face)}</React.Fragment> : face;
  }
  /** A phone event: pressable, opening in the phone's Calendar — never dragged, never the task menu. */
  function renderEventRow(event: DeviceEvent, key: string): React.ReactElement {
    return (
      <MineCalendarChip
        key={key}
        chip={{ ...event.chip, start: null, due: null }}
        agendaAt
        vocabulary={words}
        icon={icon}
        clock={app.clockFormat}
        onOpen={() => events.open(event.key)}
        testID={`calendar-month-panel-event-${event.key}`}
      />
    );
  }
  function renderPanel(ymd: string): React.ReactElement {
    const rows = panelRowsFor(ymd);

    return (
      <SharedTokens>
        <View style={[styles.panel, { maxHeight: panelCap }]} onLayout={(event) => setPanelMeasured(event.nativeEvent.layout.height)} testID="calendar-month-panel">
          <View style={styles.panelHeader}>
            <Text style={[text.heading, styles.panelHeading]} accessibilityRole="header" testID="calendar-month-panel-heading">
              {dayHeading(ymd, said)}
            </Text>
            <Pressable onPress={() => { setDay(ymd); setMode('agenda'); }} hitSlop={12} accessibilityRole="button" testID="calendar-month-panel-agenda">
              <Text style={[text.body, styles.todayLink]}>{mineLabels(app.locale).openInAgenda}</Text>
            </Pressable>
          </View>

          <ScrollView
            style={styles.panelScroll}
            // Android: the native side arbitrates the outer FlatList against
            // this inner scroll. Review finding 2: a capture responder here
            // (`onMoveShouldSetResponderCapture`) also intercepted every row's
            // OWN tap, long-press and swipe before `TaskRow`/`MineCalendarChip`
            // ever saw them — `nestedScrollEnabled` alone is the fix.
            nestedScrollEnabled
            onScrollBeginDrag={closeOpenSwipe}
            testID="calendar-month-panel-scroll"
          >
            {rows.length === 0 ? (
              <Text style={[text.body, styles.panelEmpty]} testID="calendar-month-panel-empty">{mineLabels(app.locale).calendarChrome.nothingDue}</Text>
            ) : rows.map((row) => row.kind === 'card' ? (
              NATIVE_HOLD ? (
                <TaskHold key={row.key} card={row.card} onOpen={() => onOpen(row.card)}>
                  <TaskRow card={row.card} dayShown onOpen={() => onOpen(row.card)} onToggle={() => void togglePanelCard(row.card)} />
                </TaskHold>
              ) : (
                <TaskRow
                  key={row.key}
                  card={row.card}
                  dayShown
                  onOpen={() => onOpen(row.card)}
                  onToggle={() => void togglePanelCard(row.card)}
                  // `TaskRow` already knocks on its own long press (review
                  // finding 6, a double buzz) and hands back the finger's own
                  // point, so `TaskActions` opens where it was pressed.
                  onLongPress={(at) => setActing({ card: row.card, at })}
                />
              )
            ) : row.kind === 'block' ? renderBlockRow(row.block, row.key) : renderEventRow(row.event, row.key))}

            {canAdd ? (
              <Pressable onPress={() => openCapture(space ? { spaceId: space.spaceId } : null, null, ymd)} style={[styles.panelAdd, styles.panelAddRow]} accessibilityRole="button" testID="calendar-month-panel-add">
                <Glyph name="add" size={ICON.inline} color={colour.accentDeep} />
                <Text style={[text.body, styles.todayLink]}>{mineLabels(app.locale).addTask}</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      </SharedTokens>
    );
  }
  // ── Schedule: every loaded month through `scheduleDays()`, then split back into month blocks.
  const monthList = useMemo(() => {
    const list = [sync.calendarFrom.slice(0, 7)];

    while (list[list.length - 1] < sync.calendarTo.slice(0, 7)) list.push(shiftMonth(list[list.length - 1], 1));

    return list;
  }, [sync]);
  const todayIndex = monthList.indexOf(app.today.slice(0, 7));
  const scheduleByMonth = useMemo(() => {
    const byMonth = new Map<string, ScheduleDay[]>();

    if (mode !== 'schedule') return byMonth;

    const chips = new Map<string, MineCalendarChipShape[]>();
    const put = (date: string, chip: MineCalendarChipShape): void => { chips.set(date, [...(chips.get(date) ?? []), chip]); };

    for (const card of data?.cards ?? []) {
      const chip = cardToChip(card, true, app.me, space ?? null);

      // A multi-day item sits on its first visible day.
      if (card.dueDate) put((chip.start ?? card.dueDate) < from ? from : chip.start ?? card.dueDate, chip);
    }

    for (const one of data?.blocks ?? []) {
      put(one.block_date, blockToChip(one, one.task_id === null ? undefined : findCard(data?.cards ?? [], one.task_id, defaultTenantId), blockTitle(one, blockTaskTitles, blockUnavailableLabel)));
    }

    // Events are read for the feed span only (`feedSpan`), so only those days are asked.
    for (let date = feedSpan.from > from ? feedSpan.from : from, end = feedSpan.to < to ? feedSpan.to : to; date <= end; date = addDays(date, 1)) {
      for (const one of events.chipsFor(date)) put(date, one.chip);
    }

    for (const one of scheduleDays([...chips.keys()], (date) => chips.get(date) ?? [], app.today, [from, to])) {
      const month = one.date.slice(0, 7);

      byMonth.set(month, [...(byMonth.get(month) ?? []), one]);
    }

    return byMonth;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, data, from, to, feedSpan.from, feedSpan.to, defaultTenantId, events.chipsFor, app.today, blockTaskTitles, blockUnavailableLabel, app.me]);
  const scheduleWords = useMemo(() => {
    const chrome = mineLabels(app.locale).calendarChrome;

    return { allDay: chrome.allDay, empty: chrome.scheduleEmpty, end: chrome.scheduleEnd };
  }, [app.locale]);
  const scheduleListRef = useRef<FlatList<string>>(null);
  /** Today's row within its month block, and whether the reader has taken the scroll from us (then it stays theirs). */
  const todayRowY = useRef(0);
  const scheduleTaken = useRef(false);
  /** Failed `scrollToIndex` retries — bounded, so a list that never measures today's month cannot spin. */
  const scheduleTries = useRef(0);
  // Each entry into the Agenda list starts over at today, as `opening` does for the month.
  const [scheduleFor, setScheduleFor] = useState(false);

  if (scheduleFor !== (mode === 'schedule')) {
    setScheduleFor(mode === 'schedule');
    if (mode === 'schedule') {
      setShown(app.today.slice(0, 7));
      setShownLast(app.today.slice(0, 7));
      scheduleTaken.current = false;
      scheduleTries.current = 0;
    }
  }
  /**
   * ⚠️ MEASURED, NEVER ESTIMATED. A month is one item, a busy one thousands of px tall, and with no
   * `getItemLayout` the list places an unmeasured index by the AVERAGE height — `scrollToIndex` and
   * viewability both did, so Today (a remount) landed on 9–12 Oct under a "March 2027" header. Each
   * MOUNTED month's own frame in the content, from its cell's layout; an unmounted one is dropped, never stale.
   */
  const scheduleFrames = useRef(new Map<string, { y: number; height: number }>());
  /** The list's scroll offset and box height, from `onScroll`/`onLayout`. */
  const scheduleScroll = useRef({ offset: 0, height: 0 });
  const monthAt = (y: number): string | undefined => {
    for (const [month, frame] of scheduleFrames.current) if (y >= frame.y && y < frame.y + frame.height) return month;

    return undefined;
  };
  // The header is the month under the list's top edge, the feed reaches the one under its bottom; viewability's guess only where no measured month is.
  const followSchedule = (first?: string, last?: string): void => {
    const { offset, height } = scheduleScroll.current;
    const top = monthAt(offset) ?? first;
    const bottom = monthAt(offset + Math.max(0, height - 1)) ?? last ?? top;

    if (top) setShown(top);
    if (bottom) setShownLast(bottom);
  };
  // Until the reader drags, on every layout and content size change: months measured above move today's row.
  const scrollToToday = (): void => {
    if (scheduleTaken.current || todayIndex < 0) return;

    const frame = scheduleFrames.current.get(app.today.slice(0, 7));

    // Not mounted yet: go by the list's estimate, and today's cell layout, once it mounts, corrects it here.
    if (frame) scheduleListRef.current?.scrollToOffset({ offset: frame.y + todayRowY.current, animated: false });
    else scheduleListRef.current?.scrollToIndex({ index: todayIndex, viewOffset: -todayRowY.current, animated: false });
  };
  const onScheduleCell = useRef((_month: string): void => {});

  onScheduleCell.current = (month) => {
    if (month === app.today.slice(0, 7)) scrollToToday();
    followSchedule();
  };
  // Stable, or every cell would remount: it reads the current handler through the ref.
  const ScheduleCell = useRef(({ item, onLayout, cellKey: _key, index: _index, ...cell }: React.ComponentProps<NonNullable<FlatListProps<string>['CellRendererComponent']>>): React.ReactElement => {
    useEffect(() => () => { scheduleFrames.current.delete(item); }, [item]);

    return (
      <View
        {...cell}
        onLayout={(event) => {
          onLayout?.(event);
          scheduleFrames.current.set(item, { y: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height });
          onScheduleCell.current(item);
        }}
        testID={`calendar-schedule-cell-${item}`}
      />
    );
  }).current;
  const onScheduleViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    // Viewability goes by estimated frames too: the fallback only. viewableItems arrive in index order.
    const months = viewableItems.map(({ item }) => item).filter((item): item is string => typeof item === 'string' && /^\d{4}-\d{2}$/.test(item));

    if (months.length > 0) followSchedule(months[0], months[months.length - 1]);
  }).current;
  const renderScheduleMonth = ({ item }: { item: string }): React.ReactElement => (
    <ScheduleMonth
      stacked
      dayShown
      whenPx={app.clockFormat === '12h' ? 64 : 46}
      heading={said.monthName(Number(item.slice(0, 4)), Number(item.slice(5, 7)))}
      days={scheduleByMonth.get(item) ?? []}
      calc={mineCalc}
      monthShort={(ymd) => said.monthNameOnly(Number(ymd.slice(5, 7))).slice(0, 3)}
      clock={app.clockFormat}
      today={app.today}
      words={scheduleWords}
      noteBefore={item === sync.calendarFrom.slice(0, 7) ? scheduleWords.end : undefined}
      noteAfter={item === sync.calendarTo.slice(0, 7) ? scheduleWords.end : undefined}
      chipVocabulary={words}
      icon={icon}
      isPending={(taskId) => findCard(data?.cards ?? [], taskId, defaultTenantId)?.pending ?? false}
      onOpenTask={(id) => { const found = findCard(data?.cards ?? [], id, defaultTenantId); if (found) onOpen(found); }}
      onOpenEvent={events.open}
      onOpenBlock={(id) => {
        const linked = data?.blocks.find((one) => String(one.id) === id)?.task_id;
        const found = linked == null ? undefined : findCard(data?.cards ?? [], linked, defaultTenantId);

        if (found) onOpen(found);
      }}
      // Long press is the row's action sheet (Complete, Reopen, …); a list row never drags.
      onRowHold={(chip) => { const card = cardOf(chip); if (card) setActing({ card }); }}
      onDayLayout={(date, y) => { if (date === app.today) { todayRowY.current = y; scrollToToday(); } }}
      testID={`calendar-schedule-${item}`}
    />
  );
  const renderMonthItem = ({ item }: { item: string }): React.ReactElement => (
    item.startsWith('panel:') ? renderPanel(item.slice(6)) : renderWeek({ item })
  );

  return (
    <View style={styles.screen} collapsable={false}>
      {mode === 'agenda' ? (
        <>
          <View style={styles.dayNav}>
            <Pressable onPress={() => setDay((was) => shiftYmd(was, -1) ?? was)} hitSlop={12} testID="calendar-day-prev">
              <Glyph name="back" size={ICON.inline} color={colour.faint} />
            </Pressable>
            <Text style={text.heading}>{dayHeading(day, said)}</Text>
            <Pressable onPress={() => setDay((was) => shiftYmd(was, 1) ?? was)} hitSlop={12} testID="calendar-day-next">
              <Glyph name="forward" size={ICON.inline} color={colour.faint} />
            </Pressable>
            {/*
              The in-screen Agenda/Month switch is gone (the left views menu
              already picks the layout) — this is its replacement: a way back
              to today, shown only while the reader has navigated away from it
              ("what is on stays on the screen, only when it's true").
            */}
            {day !== app.today ? (
              <Pressable onPress={() => setDay(app.today)} hitSlop={12} testID="calendar-agenda-today">
                <Text style={[text.body, styles.todayLink]}>{mineLabels(app.locale).calendarChrome.step.day[2]}</Text>
              </Pressable>
            ) : null}
          </View>

          {deviceState === 'offer' ? (
            <View style={styles.phoneLine} testID="calendar-phone-offer">
              <Text style={[text.body, styles.phoneWords]}>{phone.offer}</Text>
              <Pressable onPress={device.turnOn} hitSlop={8} accessibilityRole="button" testID="calendar-phone-show">
                <Text style={[text.body, styles.todayLink]}>{phone.show}</Text>
              </Pressable>
              <Pressable onPress={device.dismiss} hitSlop={8} accessibilityRole="button" accessibilityLabel={phone.dismiss} testID="calendar-phone-dismiss">
                <Glyph name="close" size={ICON.inline} color={colour.faint} />
              </Pressable>
            </View>
          ) : deviceState === 'error' ? (
            <View style={styles.phoneLine} testID="calendar-phone-error">
              <Text style={[text.body, styles.phoneWords]}>{phone.error}</Text>
            </View>
          ) : deviceState === 'ask' || deviceState === 'settings' ? (
            <View style={styles.phoneLine} testID="calendar-phone-off">
              <Text style={[text.body, styles.phoneWords]}>{phone.off}</Text>
              <Pressable onPress={device.turnOn} hitSlop={8} accessibilityRole="button" testID="calendar-phone-allow">
                <Text style={[text.body, styles.todayLink]}>{deviceState === 'ask' ? phone.allow : phone.openSettings}</Text>
              </Pressable>
            </View>
          ) : null}

          <View
            ref={agendaWrapRef}
            style={styles.agendaWrap}
            {...pinchHandlers}
            // One finger down is a new press: a hold left armed by a chip that unmounted is stale.
            onTouchStart={(event) => { if (event.nativeEvent.touches.length === 1) drag.disarm(); }}
            onLayout={() => { agendaWrapRef.current?.measureInWindow((_x, y) => { wrapperPageYRef.current = y; }); }}
            testID="calendar-agenda-pinch"
          >
            <ScrollView
              ref={agendaScrollRef}
              style={styles.agendaScroll}
              contentContainerStyle={styles.agendaBody}
              onScroll={(event) => { scrollYRef.current = event.nativeEvent.contentOffset.y; }}
              scrollEventThrottle={16}
              scrollEnabled={!pinching && !drag.lifting}
              {...drag.scroll}
              testID="calendar-agenda-scroll"
            >
              <SharedTokens>
                <DropArea zone={drag.zone}>
                <View
                  onLayout={(event) => { drag.bandBottomRef.current = event.nativeEvent.layout.y + event.nativeEvent.layout.height; }}
                  testID="calendar-agenda-band-box"
                >
                <MineAgendaBand
                  allDayLabel={scheduleStrings[app.locale]?.all_day ?? scheduleStrings.en.all_day}
                  columns={bandColumns}
                  gutterPx={46}
                  vocabulary={words}
                  icon={icon}
                  isPending={(taskId) => findCard(dayCards, taskId, defaultTenantId)?.pending ?? false}
                  onOpenTask={(id) => { const found = findCard(dayCards, id, defaultTenantId); if (found) onOpen(found); }}
                  onOpenEvent={events.open}
                  onRowHold={NATIVE_HOLD ? undefined : holdRow}
                  onRowRelease={NATIVE_HOLD ? undefined : releaseRow}
                  holdChip={holdChip}
                  compactChips
                  testID="calendar-agenda-band"
                />
                </View>

                <MineAgendaFold
                  band="early"
                  gutterPx={46}
                  open={earlyOpen}
                  disabled={earlyCount > 0 && earlyOpen}
                  count={earlyCount}
                  showLabel={mineLabels(app.locale).showEarlierHours}
                  hideLabel={mineLabels(app.locale).hideEarlierHours}
                  icon={icon}
                  onPress={toggleEarly}
                  testID="calendar-agenda-fold-early"
                />

                {/* ⚠️ FIX ROUND #5 — HELD, NOT FLASHED. `onLayout` measures
                    this wrapper's own offset within the scroll content
                    (`gridTopRef`, past the band and the early fold above it)
                    whether or not the grid inside has mounted yet, so the
                    very first real layout already has a usable number. */}
                <View onLayout={(event) => { gridTopRef.current = event.nativeEvent.layout.y; }} testID="calendar-agenda-grid-box">
                  {hourHeightPx !== null && (
                    <MineAgendaGrid
                      fitShortRows
                      hours={AGENDA_HOURS}
                      windowStart={windowStart}
                      earlyOpen={earlyOpen}
                      lateOpen={lateOpen}
                      hourHeightPx={hourHeightPx}
                      nowMinutes={nowMinutes}
                      columns={columns}
                      gutterPx={46}
                      vocabulary={words}
                      clock={app.clockFormat}
                      icon={icon}
                      isPending={(taskId) => findCard(dayCards, taskId, defaultTenantId)?.pending ?? false}
                      onOpenTask={(id) => { const found = findCard(dayCards, id, defaultTenantId); if (found) onOpen(found); }}
                      onOpenEvent={events.open}
                      onRowHold={NATIVE_HOLD ? undefined : holdRow}
                      onRowRelease={NATIVE_HOLD ? undefined : releaseRow}
                      holdChip={holdChip}
                      testID="calendar-agenda"
                    />
                  )}
                  <AgendaAim aim={drag.aim} windowStart={windowStart} hourHeightPx={hourHeightPx} clock={app.clockFormat} testID="calendar-agenda-aim" />
                </View>

                <MineAgendaFold
                  band="late"
                  gutterPx={46}
                  open={lateOpen}
                  disabled={lateCount > 0 && lateOpen}
                  count={lateCount}
                  showLabel={mineLabels(app.locale).showLaterHours}
                  hideLabel={mineLabels(app.locale).hideLaterHours}
                  icon={icon}
                  onPress={toggleLate}
                  testID="calendar-agenda-fold-late"
                />
                </DropArea>
              </SharedTokens>
            </ScrollView>
          </View>
        </>
      ) : mode === 'schedule' ? (
        <SharedTokens>
          <View style={styles.dayNav}>
            <Text style={text.heading} testID="calendar-schedule-shown">{said.monthName(Number(shown.slice(0, 4)), Number(shown.slice(5, 7)))}</Text>
            {/* Always there: from today's month too it scrolls back to today's row — the same list, its measurements kept. */}
            <Pressable
              onPress={() => { scheduleTaken.current = false; scheduleTries.current = 0; setShown(app.today.slice(0, 7)); setShownLast(app.today.slice(0, 7)); scrollToToday(); }}
              hitSlop={12}
              style={styles.todayPill}
              testID="calendar-schedule-today"
            >
              <Text style={[text.body, styles.todayLink]}>{mineLabels(app.locale).calendarChrome.today}</Text>
            </Pressable>
          </View>
          <FlatList
            ref={scheduleListRef}
            data={monthList}
            keyExtractor={(item) => item}
            renderItem={renderScheduleMonth}
            CellRendererComponent={ScheduleCell}
            extraData={scheduleByMonth}
            // Opens on today's month, drawing it and the next only; the months above are measured as they come
            // into view, and this keeps what is on screen where it is while they do.
            initialScrollIndex={todayIndex >= 0 ? todayIndex : undefined}
            initialNumToRender={2}
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            onContentSizeChange={scrollToToday}
            onLayout={(event) => { scheduleScroll.current.height = event.nativeEvent.layout.height; }}
            onScroll={(event) => { scheduleScroll.current.offset = event.nativeEvent.contentOffset.y; followSchedule(); }}
            scrollEventThrottle={64}
            onScrollBeginDrag={() => { scheduleTaken.current = true; }}
            onMomentumScrollBegin={() => { scheduleTaken.current = true; }}
            onScrollToIndexFailed={() => { if (scheduleTries.current++ < 5) setTimeout(scrollToToday, 50); }}
            onViewableItemsChanged={onScheduleViewable}
            viewabilityConfig={SCHEDULE_VIEWABLE}
            windowSize={5}
            style={styles.monthScroll}
            contentContainerStyle={styles.monthBody}
            testID="calendar-schedule-list"
          />
        </SharedTokens>
      ) : (
        <SharedTokens>
          <View style={styles.dayNav}>
            <Text style={text.heading}>{said.monthName(Number(shown.slice(0, 4)), Number(shown.slice(5, 7)))}</Text>
            {shown !== app.today.slice(0, 7) ? (
              <Pressable onPress={() => { setDay(app.today); setReopen((was) => was + 1); }} hitSlop={12} testID="calendar-month-today">
                <Text style={[text.body, styles.todayLink]}>{mineLabels(app.locale).calendarChrome.step.month[2]}</Text>
              </Pressable>
            ) : null}
          </View>
          {/* The weekday banner, once — `continuous` rows draw none of their own.
              Reordered from the reader's own first day (plan D10); the values
              stay ISO, the same `((first - 1 + i) % 7) + 1` the web's weekday
              discs use. */}
          <View style={styles.dowRow} testID="calendar-month-dow-row">
            {Array.from({ length: 7 }, (_unused, at) => ((app.first - 1 + at) % 7) + 1).map((iso) => (
              <Text key={iso} style={[text.small, styles.dow]}>{said.weekdayName(iso).slice(0, 3)}</Text>
            ))}
          </View>
          <FlatList
            ref={monthListRef}
            key={opening ?? ''}
            data={listData}
            keyExtractor={(item) => item}
            renderItem={renderMonthItem}
            extraData={monthExtraData}
            getItemLayout={(_rows, index) => {
              if (panelIndex === -1 || index < panelIndex) return { length: WEEK_ROW, offset: WEEK_ROW * index, index };
              if (index === panelIndex) return { length: panelHeight, offset: WEEK_ROW * panelIndex, index };

              return { length: WEEK_ROW, offset: WEEK_ROW * panelIndex + panelHeight + WEEK_ROW * (index - panelIndex - 1), index };
            }}
            initialScrollIndex={Math.round(openIndex)}
            initialNumToRender={10}
            windowSize={7}
            // A prepend keeps what is on screen where it is.
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            onStartReached={() => setWeeks((was) => ({ first: addDays(was.first, -7 * WEEK_PAD), count: was.count + WEEK_PAD }))}
            onEndReached={() => setWeeks((was) => ({ ...was, count: was.count + WEEK_PAD }))}
            // In visible lengths: RN 0.88 otherwise waits until the very edge, and a fling hits a wall.
            onStartReachedThreshold={2}
            onEndReachedThreshold={2}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={VIEWABLE}
            onScroll={(event) => { monthScrollYRef.current = event.nativeEvent.contentOffset.y; }}
            scrollEventThrottle={16}
            onLayout={(event) => { monthViewportHeightRef.current = event.nativeEvent.layout.height; }}
            style={styles.monthScroll}
            contentContainerStyle={styles.monthBody}
            testID="calendar-month-list"
          />
        </SharedTokens>
      )}

      {acting ? <TaskActions card={acting.card} at={acting.at} onOpen={() => onOpen(acting.card)} onClose={() => setActing(null)} /> : null}
    </View>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  dayNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingBottom: space.md },
  // The switch's replacement — back to today/this month, only while away from it.
  todayLink: { color: colour.accentDeep },
  todayPill: { paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.pill, borderWidth: 1, borderColor: colour.line },
  agendaWrap: { flex: 1 },
  // The phone calendars' one line (L15), above the band.
  phoneLine: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingBottom: space.sm },
  phoneWords: { flex: 1, color: colour.faint },
  agendaScroll: { flex: 1 },
  agendaBody: { paddingHorizontal: space.lg, paddingBottom: RAIL_CLEARANCE },
  monthScroll: { flex: 1 },
  monthBody: { paddingHorizontal: space.lg, paddingBottom: RAIL_CLEARANCE },
  dowRow: { flexDirection: 'row', gap: 1, paddingHorizontal: space.lg, paddingBottom: space.xs },
  dow: { flex: 1, textAlign: 'center', color: colour.faint, textTransform: 'uppercase' },
  weekRow: { height: WEEK_ROW, paddingBottom: 1, overflow: 'hidden' },
  // The month's own inline day panel — a list item hugging its content (this
  // file's own `panelCap`, ~46% of the screen), scrolling internally
  // past that; `overflow: hidden` keeps a taller inner list from pushing
  // the row below it around, matching `weekRow`'s own discipline.
  panel: { overflow: 'hidden', backgroundColor: colour.surface, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colour.line },
  panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingVertical: space.sm },
  panelHeading: { flex: 1 },
  // Shrinks past the panel's cap, never grows to fill it — `flex: 1` collapsed to nothing in an auto-height parent.
  panelScroll: { flexGrow: 0, flexShrink: 1 },
  panelEmpty: { color: colour.faint, paddingHorizontal: space.lg, paddingVertical: space.md },
  panelAdd: { paddingHorizontal: space.lg, paddingVertical: space.md },
  panelAddRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
}));
