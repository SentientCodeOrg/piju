import { CalendarMonthOverflow } from '../../../../resources/js/web/app/mine/CalendarMonthOverflow';
import { CalendarModeMenu } from '../../../../resources/js/web/app/mine/CalendarModeMenu';
/**
 * My tasks' — or a space's — calendar in month, week and year: the web's
 * Tier A `MineCalendarGrid`, `MineYearGrid`, `MineCalendarNav` and
 * `MineCalendarDetails`, fed from the list's own rows the way `MineBoard.tsx`
 * feeds the board (3d of `dev-docs/2026-09-23-desktop-board-views.md`).
 *
 * The web's `CalendarHost.tsx` reads a window, lanes and a year the server
 * laid out; here `mineCalendarPlan.ts` lays them out off the store. The drag
 * engines are the web's own (`chipDrag.ts`, `spanDrag.ts`) and the day
 * composer is the web's (`useCalendarCreate`, the `QuickCreateDayAnchor` popover); each
 * `send` is one queued command — `task.schedule` for a move, `task.create`
 * with its `due_date` for a new task.
 *
 * The window is the host's route state, not `useMineCalendarShell`: every
 * link here (prev/next/today, a mode, a week, a month) is a `#cal:` href whose
 * press hands `onWindow` the window it names.
 *
 * Day and days (the agenda) are 3e — no mode link draws them yet, and a day's
 * own link opens its week. Personal Google and subscribed calendar chips are
 * read for the visible window while online; they stay out of a space calendar.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from '@piju/ui';
import { MineCalendarGrid, type MineCalendarGridSpanSlot } from '@piju/ui/components/app/mine/MineCalendarGrid';
import type { MineCalendarChipShape } from '@piju/ui/components/app/mine/MineCalendarChip';
import { MineScheduleList } from '@piju/ui/components/app/mine/MineScheduleList';
import { MineYearGrid } from '@piju/ui/components/app/mine/MineYearGrid';
import { MineCalendarNav } from '@piju/ui/components/app/mine/MineCalendarNav';
import { MineCalendarDetails } from '@piju/ui/components/app/mine/MineCalendarDetails';
import type { MineListGroupShape } from '@piju/ui/components/app/mine/MineListView';
import type { mineLabels } from '@piju/ui/mine-labels';
import type { MyTasks } from '@piju/core/view/mine';
import type { Card } from '@piju/core/view/cards';
import type { Schedule } from '@piju/core/actions/write';
import type { Db } from '@piju/core/store/db';
import { storedFocusPrefs } from '@piju/core/store/store';
import type { BlockRepeatLabels } from '@piju/ui/components/app/blockRepeatSpec';
import { armChipDrag } from '../../../../resources/js/web/app/mine/chipDrag';
import { armSpanDrag, disarmMineSpanDrag, type MineSpanDatePair } from '../../../../resources/js/web/app/mine/spanDrag';
import { useCalendarCreate } from '../../../../resources/js/web/app/mine/useMineCalendarCreate';
import { QuickCreateDayAnchor, quickCreateVocabulary } from '../../../../resources/js/web/app/mine/QuickCreateAnchor';
import { useDesktopQuickCreateFields, useQuickCreateSpaces, type DesktopQuickSpace, type QuickCreateClock, pickQuickFields } from './quickCreateSpaces';
import { extrasPayload } from '../../../../resources/js/web/app/mine/quickCreateExtras';
import { buildCalendarCalc } from '../../../../resources/js/web/app/mine/calendarShape';
import { detailFieldChoices, detailScopeValue, DetailFieldStyles, expandFieldDetails } from '../../../../resources/js/web/app/mine/detailFields';
import type { WriteResult } from '../../../../resources/js/web/write';
import {
  buildYear, calendarIsCurrent, calendarLabel, calendarStep, calendarSwitchTo, calendarWindowAt,
  CALENDAR_MODES, calendarTabModes, DEFAULT_SPAN, isBar, MAX_SPAN, MIN_SPAN, planSpans, type CalendarMode, type CalendarWindow,
} from './mineCalendarPlan';
import { blockChip, MineAgenda, type AgendaBlockWrite } from './MineAgenda';
import type { AgendaBlock } from '../screens/localProjection';
import type { WorkLabels } from './shared';
import type { MineRowFacts } from './mineList';
import { useRegion } from '../region';
import { eventChip, useLocalEvents, type LocalEvent } from '../chrome/localEvents';
import { MacEventDialog } from './MacEventDialog';
import { clockTime } from '@piju/core/when/format';
import type { Transport } from '@piju/core/wire/types';
import { t } from '../../../../resources/js/lang/store.js';
import { addDays } from '@piju/core/when/day';
import { CalendarStrip, scrollToScheduleDay } from '../../../../resources/js/web/app/mine/calendarPages';
import { scheduleLabels } from '@piju/ui/schedule-labels';
import { openEventMenu } from '../chrome/contextMenu';
import { useBlockMenu } from './useBlockMenu';
import { useMineCalendarKeys } from '../../../../resources/js/web/app/mine/useMineCalendarKeys';
import { useMineCalendarModeZoom } from '../../../../resources/js/web/app/mine/useMineCalendarModeZoom';
import { DesktopArrange } from './DesktopArrange';
import { calendarHref as hrefOf, calendarFromHref as windowOf, scheduleCanStep, useDesktopCalendarPages } from './useDesktopCalendarPages';
import { useGoogleEvents } from './GoogleEventDialog';
import { readCalendarFeed, type FeedChip } from '@piju/core/wire/calendarFeed';
import { dropTwins, feedChip, scheduleDays } from '@piju/ui/components/app/mine/calendarItems';

export type { FeedChip };

type Row = MineListGroupShape['rows'][number];


/** `CalendarPreference::DETAILS_ON_A_BOARD` / `DETAILS_ACROSS_SPACES` — My tasks spans boards, so it has no assignee; no due, a chip sits on its day. */
const DETAILS_ON_A_BOARD = ['assignee', 'labels', 'priority', 'fields'];
const DETAILS_ACROSS_SPACES = ['labels', 'priority', 'fields'];

/** `dataSet`'s own `data-` + kebab-case rule, for a plain `<a>` — `CalendarHost.tsx`'s `attrsFromDataSet()`. */
function attrs(dataSet: Record<string, string | number> | undefined): Record<string, string | number> {
  return Object.fromEntries(Object.entries(dataSet ?? {}).map(([key, value]) => [`data-${key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`, value]));
}

interface LinkOptions {
  accessibilityLabel?: string; ariaLabel?: string; title?: string; testID?: string; ariaCurrent?: boolean; tabIndex?: number;
  dataSet?: Record<string, string | number>;
  onKeyDown?: (event: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; preventDefault: () => void }) => void;
  onFocus?: () => void;
  ref?: (node: { focus?: () => void } | null) => void;
  refCallback?: (node: { focus?: () => void } | null) => void;
}

/** One `<a>` for every Tier A link seam here — the grid's, the year's, the bar's, the agenda's and the mode picker's. */
function linkTo(go: (window: CalendarWindow) => void, first: 1 | 6 | 7 = 1) {
  return (href: string, content: ReactNode, options?: LinkOptions): ReactNode => <a
    href={href}
    title={options?.title}
    aria-label={options?.accessibilityLabel ?? options?.ariaLabel}
    aria-current={options?.ariaCurrent === true ? 'true' : undefined}
    tabIndex={options?.tabIndex}
    data-testid={options?.testID}
    ref={node => (options?.ref ?? options?.refCallback)?.(node)}
    onFocus={options?.onFocus}
    onKeyDown={event => options?.onKeyDown?.({
      key: event.key, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey,
      preventDefault: () => event.preventDefault(),
    })}
    onClick={(event) => {
      const window = windowOf(href, first);
      event.preventDefault();
      if (window) go(window);
    }}
    {...attrs(options?.dataSet)}
  >{content}</a>;
}

/** The calendar's details, remembered on this device — `CalendarPreference`'s `mode` and `details`. */
export interface MineCalendarPrefs { mode: CalendarMode; details: string[]; /** How many days `days` draws — `CalendarPreference`'s `span`. */ span?: number }

/** The detail choices this calendar offers — none on a year, whose squares draw no chip. */
function detailChoicesFor(data: MyTasks, window: CalendarWindow, words: ReturnType<typeof mineLabels>) {
  if (window.mode === 'year') return [];
  const base = (data.space !== undefined ? DETAILS_ON_A_BOARD : DETAILS_ACROSS_SPACES).map(key => ({ key, label: words.calendarChrome.detail(key) }));
  return detailFieldChoices(base, data.fields);
}

/**
 * The mode picker and the detail switches — the view tool `CalendarHost.tsx`
 * portals into the toolbar. Only the modes this build draws.
 *
 * ⚠️ SPLIT IN TWO — toolbar-popovers plan (`dev-docs/2026-09-26-toolbar-
 * popovers.md`, decision C, step 1), the desktop twin of `CalendarHost.tsx`'s
 * own identical split. `MineCalendarModes` draws the Year/Month/Week/Days/
 * Agenda choice directly in the slot; `MineCalendarDetails` is now a picker
 * of its own, wrapped in the anchor popovers step 2's CSS keys on
 * (`data-picker-anchor="tasks-calendar-details"`). No "Save for everyone"
 * here — the desktop board never offers `canSetDefault` (`everyone: null`,
 * matching `boardDetails` a few lines up in `Mine.tsx`).
 */
export function MineCalendarTool({ data, window, today, prefs, words, icon, onWindow, onDetails }: {
  data: MyTasks; window: CalendarWindow; today: string; prefs: MineCalendarPrefs; words: ReturnType<typeof mineLabels>;
  icon(glyph: string): ReactNode; onWindow(window: CalendarWindow): void; onDetails(details: string[]): void;
}) {
  const C = words.calendarChrome;
  const region = useRegion();
  const choices = detailChoicesFor(data, window, words);
  const keys = choices.map(one => one.key);
  const chosen = expandFieldDetails(prefs.details, keys);
  // Decision D — lit when ANY offered detail is currently shown, against the
  // calendar's own `[]` fallback (`CalendarPreference::FALLBACK_DETAILS`).
  const isOn = keys.some(key => chosen.includes(key));

  return <>
    <CalendarModeMenu
      label={C.window}
      modes={calendarTabModes(C.mode, mode => hrefOf(calendarSwitchTo(window, mode, today, prefs.span, region.first)))}
      currentMode={window.mode}
      renderLink={linkTo(onWindow, region.first)}
      icon={icon}
      testID="mine-calendar-modes"
    />

    <span data-mine-arrange-tool="" />
    {/* Year offers no chip for a fact to go on — `detailChoicesFor()` answers
        `[]` there, so no wrapper and no trigger draw at all. */}
    {choices.length > 0 && <div className="tasks-picker" data-picker-anchor="tasks-calendar-details">
      <MineCalendarDetails
        label={C.details}
        title={C.details}
        choices={choices}
        isChecked={key => chosen.includes(key)}
        // The other boards' choices ride along untouched — `useMineCalendarDetailsToggle`'s `other`.
        onToggle={key => onDetails(chosen.includes(key) ? chosen.filter(one => one !== key) : [...chosen, key])}
        isOn={isOn}
        everyone={null}
        closeLabel={words.sections.closePanel}
        icon={icon}
        testID="mine-calendar-details"
      />
    </div>}
  </>;
}

export function MineCalendar({
  data, groups, byKey, facts, starts, blocks = [], words, canEdit, canCreate, today, locale, window, prefs, notice, icon, online = false, transport,
  onWindow, onSchedule, onCreate, onBlock, onCompleteTask, onOpenTask, onOpenRef, onFocusRef, onRowMenu, labels, timeBlocks, db, revision, onChanged,
}: {
  data: MyTasks;
  /** `mineListGroups()`'s own — the list's rows, each chip's facts. */
  groups: MineListGroupShape[];
  byKey: Map<string, Card>;
  facts: MineRowFacts;
  /** `tasks.start_date` by `tenantId:id` — the one date a card does not carry. */
  starts: Record<string, string>;
  /** The reader's time blocks in the window — the agenda's (3e). */
  blocks?: AgendaBlock[];
  words: ReturnType<typeof mineLabels>;
  /** The board's own right to arrange, and a way to write at all — every drag and the day's `+`. */
  canEdit: boolean;
  /** Whether a new task has a board to land on — `endpointFor()`'s space; without one the day draws no `+`. */
  canCreate: boolean;
  today: string;
  locale: string;
  window: CalendarWindow;
  prefs: MineCalendarPrefs;
  /** What stands above the grid — the history this device has not got for the window. */
  notice?: ReactNode;
  icon(glyph: string): ReactNode;
  onWindow(window: CalendarWindow): void;
  /** Queue one `task.schedule`, unsaid — `null` when held, else the refusal's words, which the engine's own toast says. */
  onSchedule(card: Card, schedule: Schedule): Promise<string | null>;
  /** Queue one `task.create` due on `day` — at a clock time from the agenda's composer — unsaid, as {@link onSchedule}; the composer says a refusal. */
  onCreate(title: string, day: string, clock?: QuickCreateClock): Promise<string | null>;
  /** Queue one block verb, unsaid, as {@link onSchedule}. */
  onBlock(write: AgendaBlockWrite): Promise<string | null>;
  onOpenTask(card: Card): void;
  /** A task by id — a block's own, which the drawn list may not hold. */
  onOpenRef(task: { tenantId: number; taskId: number }): void;
  onFocusRef?(task: { tenantId: number; taskId: number }): void;
  /** A block's task, completed from its ⋯ — unsaid, as {@link onSchedule}. */
  onCompleteTask(task: { tenantId: number; taskId: number }): Promise<string | null>;
  /** The agenda's confirm words. */
  labels: WorkLabels;
  /** Whether the agenda draws the reader's time blocks — My tasks' does, a space's never. */
  timeBlocks: boolean;
  db?: Db;
  revision?: number;
  onChanged?(): void;
  online?: boolean;
  transport?: Transport;
  onRowMenu?(card: Card): void;
}) {
  const C = words.calendarChrome;
  const vocabulary = words.vocabulary;
  const region = useRegion();
  const [calc] = useState(() => buildCalendarCalc(locale));
  const resetScope = JSON.stringify([data.space, data.scope, data.group, data.sorts, data.filter, data.narrow]);
  const pages = useDesktopCalendarPages(window, region.first, resetScope, onWindow, today);
  const shown = pages.visible.props.calendar;
  const from = pages.pages[0].props.calendar.gridStart;
  const to = pages.pages[pages.pages.length - 1].props.calendar.gridEnd;
  const days = calc.daysBetween(from, to);
  const feedKey = `${from}:${to}`;
  const [feed, setFeed] = useState<{ key: string; chips: FeedChip[]; blocks: Record<number, { recurrence: { id: number; frequency: string; interval: number; weekdays: string | null; ends_on: string | null } | null; taskDo: boolean }>; repeatLabels: BlockRepeatLabels | null } | null>(null);
  const [feedRefresh, setFeedRefresh] = useState(0);
  const [logTime, setLogTime] = useState(false);
  useEffect(() => {
    if (!db) return;
    let live = true;
    void storedFocusPrefs(db).then(prefs => { if (live) setLogTime(prefs?.logTime ?? false); }).catch(() => undefined);
    return () => { live = false; };
  }, [db, revision]);
  const [composePrefs, setComposePrefs] = useState<{ window: { start: number; end: number } | undefined; minutes: number | null } | null>(null);
  const [timerRun, setTimerRun] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    if (!online || !transport || !timeBlocks || (window.mode !== 'day' && window.mode !== 'days')) return;
    let live = true;
    void transport({ method: 'GET', path: '/api/v1/timer/current', headers: { Accept: 'application/json' } })
      .then(answer => { if (live && answer.status === 200) setTimerRun((answer.body as { run?: Record<string, unknown> | null } | null)?.run ?? null); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [online, transport, timeBlocks, window.mode]);
  useEffect(() => {
    if (!online || !transport || !timeBlocks || (window.mode !== 'day' && window.mode !== 'days')) return;
    let live = true;
    void transport({ method: 'GET', path: '/api/v1/account/new-tasks', headers: { Accept: 'application/json' } })
      .then(answer => {
        const values = (answer.body as { values?: { work_starts_hour?: string; work_ends_hour?: string; default_duration?: string } } | null)?.values;
        if (!live || answer.status !== 200 || !values) return;
        const start = Number(values.work_starts_hour), end = Number(values.work_ends_hour);
        const minutes = Number(values.default_duration);
        setComposePrefs({ window: values.work_starts_hour && values.work_ends_hour && Number.isInteger(start) && Number.isInteger(end) ? { start, end } : undefined,
          minutes: values.default_duration && Number.isInteger(minutes) ? minutes : null });
      }).catch(() => undefined);
    return () => { live = false; };
  }, [online, transport, timeBlocks, window.mode]);
  // The events come from the device's month rows (`readCalendarFeed`): online refreshes a stale month, offline reads it.
  const feedRanges = pages.pages.map(page => ({ from: page.props.calendar.gridStart, to: page.props.calendar.gridEnd }));
  const feedRangesKey = JSON.stringify(feedRanges);
  const feedForce = useRef(false);
  useEffect(() => {
    if (!db || !timeBlocks || window.mode === 'year') { setFeed(null); return; }
    let active = true;
    // Kept until a run that was not cancelled has read it: a revision bump mid-read must not drop it (review M1).
    const force = feedForce.current;
    const read = async (live: boolean) => {
      const chips = new Map<string, FeedChip>();
      const blocks: NonNullable<typeof feed>['blocks'] = {};
      let repeatLabels: BlockRepeatLabels | null = null;
      for (const range of feedRanges) {
        const slice = await readCalendarFeed(transport, db, range.from, range.to, { online: live, force });
        for (const chip of slice.chips) chips.set(JSON.stringify([chip.type, chip.event_id, chip.title, chip.start, chip.due, chip.time]), chip);
        for (const block of Object.values(slice.blocks).flat()) blocks[block.block_id] = { recurrence: block.recurrence, taskDo: block.block_task_do === true };
        repeatLabels ??= slice.repeatLabels as BlockRepeatLabels | null;
      }
      if (active) setFeed({ key: feedKey, chips: [...chips.values()], blocks, repeatLabels });
    };
    void (async () => {
      // The disk first, then the network (a stale month must not hide the cached one) — unless forced: that row is known wrong.
      if (!(force && online)) await read(false);
      if (online) await read(true);
      if (active) feedForce.current = false;
    })().catch(() => undefined);
    return () => { active = false; };
  }, [db, online, transport, timeBlocks, window.mode, feedRangesKey, feedKey, feedRefresh, revision]);

  /** A bare id back to its card — a chip names its task by `data-task-id` alone, as the board's card does. */
  const byId = new Map([...byKey.values()].map(card => [card.id, card]));
  const cardOf = (id: number): Card | undefined => byId.get(id);

  // ── The optimistic overlay a drop draws before the re-read — `CalendarHost`'s
  // `chipDueOverride`/`spanOverride`, dropped once a re-read lands with nothing in flight.
  const [dueOverride, setDueOverride] = useState<ReadonlyMap<number, string | null>>(new Map());
  const [spanOverride, setSpanOverride] = useState<ReadonlyMap<number, MineSpanDatePair>>(new Map());
  const moving = useRef(0);
  useEffect(() => {
    if (moving.current === 0) { setDueOverride(new Map()); setSpanOverride(new Map()); }
  }, [data]);

  /**
   * `CalendarChip::fromTask()` over the list's row: what a chip says. A chip
   * drag's override moves its day; a bar's is painted over the lanes below.
   */
  function chipOf(row: Row, card: Card): MineCalendarChipShape {
    const key = `${card.tenantId}:${card.id}`;
    return {
      taskId: card.id, eventId: null, blockId: null,
      title: row.title,
      due: spanOverride.get(card.id)?.dueDate ?? (dueOverride.has(card.id) ? dueOverride.get(card.id)! : card.dueDate),
      start: spanOverride.get(card.id)?.startDate ?? starts[key] ?? null,
      spaceId: data.space ? undefined : card.spaceId,
      parentId: card.parentTaskId ?? undefined,
      time: clockTime(card.dueTime ?? null),
      minutes: card.durationMinutes,
      kind: row.kind,
      done: row.done,
      priority: row.priorityValue || 'medium',
      // A task chip's colour is its priority's — `MineWire` drops it off the wire.
      color: null,
      canEdit: canEdit && row.canEdit === true,
      repeats: row.repeats,
      rank: '',
      // `TaskFieldService::colouredAnswers()` — a chip states only the answers that carry a colour.
      fields: row.fields.filter(field => field.text !== '' && field.color).map(field => ({
        id: Number(field.key.slice('field.'.length)), name: data.fields.find(one => `field.${one.id}` === field.key)?.name ?? '',
        value: field.text, color: field.color ?? null,
      })),
      labels: row.labels,
      assignee: card.assignee && { name: card.assignee.name, initials: card.assignee.initials },
      // `Space::contextLabel()`: the reader's own board says "Personal task", any other its name.
      // A space's own chips name no space — its title does; only a task placed there from elsewhere names its home.
      context: data.space && card.tenantId === data.space.tenantId && card.spaceId === data.space.spaceId ? null
        : facts.personal.has(`${card.tenantId}:${card.spaceId}`) ? words.personalTask : card.spaceName,
      eventHidden: false,
    };
  }

  const chips: MineCalendarChipShape[] = [];
  for (const group of groups) for (const row of group.rows) {
    const card = byKey.get(`${row.tenantId}:${row.id}`);
    if (card) chips.push(chipOf(row, card));
  }
  // S1a: the Mac's own calendars, after the tasks as the web merges a feed's —
  // My tasks' only (a space's calendar has no time blocks either), never the year.
  const events = useLocalEvents(from, to, timeBlocks && window.mode !== 'year');
  const [openEvent, setOpenEvent] = useState<LocalEvent | null>(null);
  const feedChips = feed?.key === feedKey && timeBlocks ? feed.chips : [];
  const blockMeta = feed?.key === feedKey ? feed.blocks : {};
  const patchHidden = (chips: FeedChip[], id: string, hidden: boolean) => chips.map(chip => chip.event_id === id ? { ...chip, event_hidden: hidden } : chip);
  // The row on disk still says "shown" until the month is read again — read it now.
  const google = useGoogleEvents({ transport, chips: feedChips, onHidden: (id, hidden) => {
    setFeed(was => was && ({ ...was, chips: patchHidden(was.chips, id, hidden) }));
    feedForce.current = true;
    setFeedRefresh(value => value + 1);
  } });
  const onOpenEvent = (id: string) => {
    const local = events.find(event => event.eventId === id);
    if (local) setOpenEvent(local); else google.open(id);
  };
  const drawn = useMemo(() => [...chips, ...dropTwins(feedChips.map(feedChip), events.map(eventChip)), ...feedChips.map(feedChip)], [groups, byKey, starts, dueOverride, spanOverride, events, feed, feedKey, canEdit, online, timeBlocks]);
  const bars = drawn.filter(chip => isBar(chip.start, chip.due) || (chip.taskId !== null && spanOverride.has(chip.taskId)));
  const single = drawn.filter(chip => !bars.includes(chip));
  const plan = planSpans(bars.map(chip => ({ item: chip, id: chip.taskId ?? 0, start: chip.start!, due: chip.due! })), days);
  const chipsFor = (ymd: string): MineCalendarChipShape[] => single.filter(chip => chip.due === ymd);
  /**
   * One day's lanes, laid out from the stored dates — and a bar mid-drag
   * painted over them as `CalendarHost`'s `spanRowsFor()` paints it: in its
   * own lane, one cell a day across the candidate range, every other bar left
   * where it is. It stays a bar even when the candidate is a single day.
   */
  function spanRowsFor(ymd: string): MineCalendarGridSpanSlot[] {
    const out: MineCalendarGridSpanSlot[] = (plan.rows.get(ymd) ?? []).map(slot => (slot === null ? null
      : 'continues' in slot ? { continues: true, chip: slot.item } : { chip: slot.item, segment: { cells: slot.cells, starts: slot.starts, ends: slot.ends } }));
    return out;
  }

  const refused: WriteResult = { kind: 'refused', error: null, body: {} };
  /** The one `task.schedule` a drop means, counted in flight so a re-read does not drop the overlay under it. */
  async function schedule(taskId: number, dates: Schedule): Promise<WriteResult> {
    const card = cardOf(taskId);
    if (card === undefined) return refused;
    moving.current += 1;
    const refusal = await onSchedule(card, dates);
    moving.current -= 1;
    return refusal === null ? { kind: 'ok', body: {} } : { kind: 'refused', error: refusal, body: {} };
  }

  // Both engines armed on the real DOM every render — each keeps one
  // registration per node and re-reads these handlers on every drop.
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const scope = box.current?.querySelector<HTMLElement>('#tasks-mine-calendar-scope');
    // The Agenda list (`schedule`) never drags a chip, as year draws none.
    if (!scope || window.mode === 'year' || window.mode === 'schedule' || !canEdit) return;
    void armChipDrag(scope, {
      onChipMoved: drop => setDueOverride(was => new Map(was).set(drop.taskId, drop.due)),
      onChipRefused: (taskId, original) => setDueOverride(was => new Map(was).set(taskId, original)),
      send: drop => schedule(drop.taskId, { due_date: drop.due }),
    });
    const strip = scope.querySelector<HTMLElement>('[data-mine-cal-strip]');
    for (const grid of strip ? [strip] : scope.querySelectorAll<HTMLElement>('[data-mine-cal-grid]')) armSpanDrag(grid, {
      onSpanMoving: (taskId, span) => setSpanOverride((was) => {
        const next = new Map(was);
        if (span === null) next.delete(taskId); else next.set(taskId, span);
        return next;
      }),
      onSpanMoved: () => undefined, // the re-read lays the lanes out again
      onSpanRefused: (taskId, original) => setSpanOverride(was => new Map(was).set(taskId, original)),
      send: drop => schedule(drop.taskId, { start_date: drop.startDate, due_date: drop.dueDate }),
    });
  });
  // The span engine's teardown — once, when the grid itself goes (unmount, or a year).
  useEffect(() => {
    const scope = box.current?.querySelector<HTMLElement>('#tasks-mine-calendar-scope');
    const strip = scope?.querySelector<HTMLElement>('[data-mine-cal-strip]');
    const grids = strip ? [strip] : scope?.querySelectorAll<HTMLElement>('[data-mine-cal-grid]');
    return () => grids?.forEach(disarmMineSpanDrag);
  }, [window.mode, pages.pages]);

  // ── The day's `+` — the web's composer, its write one queued `task.create`.
  const create = useCalendarCreate({
    onCreated: () => undefined,
    // The chip's default is what an untouched chip files to — the one value the fields and the create read.
    defaultSpaceId: () => (timeBlocks ? quickSpaces[0]?.id ?? null : null),
    send: (title, day, _token, extras) => onCreate(title, day, { description: extras?.description || null, priority: extras?.priority ?? null, space: quickSpaces.find(one => one.id === extras?.spaceId) ?? null, fields: pickQuickFields(extrasPayload(extras?.fields)), files: extras?.fields?.files })
      .then((refusal): WriteResult => (refusal === null ? { kind: 'ok', body: {} } : { kind: 'refused', error: refusal, body: {} })),
  });
  // A space page has no time blocks (see `timeBlocks`) and fixes where a task lands; My tasks lets the popover pick.
  const quickSpaces: DesktopQuickSpace[] = useQuickCreateSpaces(db, create.draft !== null && timeBlocks);
  const quickFields = useDesktopQuickCreateFields(db, { open: create.draft !== null, picked: create.draft?.spaceId ?? null, spaces: timeBlocks ? quickSpaces : null, pageBoard: data.personalBoard ?? null, extras: create.draft?.extras, onChange: create.onChangeExtras });

  const choices = detailChoicesFor(data, window, words).map(one => one.key);
  // Offered only — a device may still remember `due` from before it left the catalogue.
  const details = expandFieldDetails(prefs.details, choices).filter(key => choices.includes(key));
  const [todayOff, setTodayOff] = useState(false);
  const navigate = (next: CalendarWindow) => {
    if ((next.mode === 'day' || next.mode === 'days') && next.anchor === today) {
      const strip = box.current?.querySelector<HTMLElement>('[data-mine-cal-strip]');
      const cell = strip?.querySelector(`[data-mine-agenda-canvas="${today}"]`);
      if (strip && cell && strip.getBoundingClientRect().width > 0) {
        const gutter = parseFloat(getComputedStyle(strip).getPropertyValue('--agenda-gutter')) || 0;
        strip.scrollTo({ left: strip.scrollLeft + cell.getBoundingClientRect().left - strip.getBoundingClientRect().left - gutter, behavior: 'smooth' });
        return;
      }
    }
    // The list opens on today's ROW, not its month's top — but ‹ › j k win that tie (`CalendarHost`), so a step keeps the month's top.
    const steps = ([-1, 1] as const).map(by => hrefOf(calendarStep(pages.aimed().props.calendar, by)));
    if (next.mode === 'schedule' && next.anchor === `${today.slice(0, 7)}-01` && !steps.includes(hrefOf(next)) && pages.pages.some(page => page.props.calendar.anchor === next.anchor) && scrollToScheduleDay(today)) return;
    pages.navigate(next);
  };
  const link = linkTo(navigate, region.first);
  const zoomOptions = { mode: shown.mode, span: prefs.span ?? DEFAULT_SPAN, anchor: () => shown.anchor, waitsForVisit: false,
    onZoom: (mode: CalendarMode, query: string) => {
      const params = new URLSearchParams(query);
      const day = params.get('day') ?? params.get('week') ?? (params.has('month') ? `${params.get('month')}-01` : `${params.get('year')}-01-01`);
      onWindow(calendarWindowAt(mode, day, prefs.span, region.first));
    } };
  const [zoomScope, setZoomScope] = useState<HTMLElement | null>(null);
  useEffect(() => { setZoomScope(box.current?.querySelector<HTMLElement>('#tasks-mine-calendar-scope') ?? null); }, [window.mode]);
  useMineCalendarModeZoom(zoomScope, zoomOptions);
  // The Agenda list never claims to be "here" — Today and `t` scroll it to the day instead.
  const here = shown.mode !== 'schedule' && calendarIsCurrent(shown, today, region.first) && (!(shown.mode === 'day' || shown.mode === 'days') || !todayOff);
  useMineCalendarKeys({
    nav: { previous: { href: hrefOf(calendarStep(pages.aimed().props.calendar, -1)) }, next: { href: hrefOf(calendarStep(pages.aimed().props.calendar, 1)) },
      today: { href: hrefOf(calendarWindowAt(shown.mode, today, prefs.span, region.first)) }, here },
    modes: CALENDAR_MODES.map(key => ({ key, href: hrefOf(calendarSwitchTo(shown, key, today, prefs.span, region.first)) })),
    onNavigate: href => { const next = windowOf(href, region.first); if (next) navigate(next); },
    onSwitchMode: (_mode, href) => { const next = windowOf(href, region.first); if (next) onWindow(next); },
  });
  useLayoutEffect(() => {
    const root = box.current;
    const nav = root?.querySelector('[data-mine-cal-nav-row]');
    if (!root || !nav) return;
    const measure = () => root.style.setProperty('--mine-cal-nav-h', `${nav.getBoundingClientRect().height}px`);
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure); observer.observe(nav);
    return () => observer.disconnect();
  }, []);
  const [previous, next] = C.step[window.mode];
  const span = window.mode === 'days' ? window.span ?? DEFAULT_SPAN : null;
  const agenda = window.mode === 'day' || window.mode === 'days';
  const label = calendarLabel(shown, locale, region.first);
  const styles = StyleSheet.create({ navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 } });
  // `menuOffers: 'dates ranks'` is the web's row-menu gate; the desktop's menu reads its own.
  const scope = { mineCalScope: '', mineBoardScope: '', details: detailScopeValue(details) };

  const chipVocabulary = {
          rowMenu: vocabulary.rowMenu ?? '', typeMilestone: vocabulary.milestone ?? '', typeApproval: vocabulary.approval ?? '',
          googleEvent: C.googleEvent, timeBlock: C.timeBlock, repeats: vocabulary.repeats ?? '', timeBlockDone: C.timeBlockDone,
          priorityUrgent: vocabulary.priorityUrgent ?? '', priorityHigh: vocabulary.priorityHigh ?? '',
          priorityMedium: vocabulary.priorityMedium ?? '', priorityLow: vocabulary.priorityLow ?? '',
        };
  // A chip's ⋯: a task's menu, or a Google event's (`CalendarHost`'s `onChipRowMenu`) — the grid, the list and Arrange share it.
  const chipMenu = (chip: MineCalendarChipShape): void => {
    if (chip.eventId !== null) { openEventMenu(chip.eventId); return; }
    const card = chip.taskId === null ? undefined : cardOf(chip.taskId);
    if (card) onRowMenu?.(card);
  };
  const panel = (items: MineCalendarChipShape[]) => <DesktopArrange db={db}
    scopeId={agenda ? 'tasks-mine-agenda-scope' : 'tasks-mine-calendar-scope'} chips={items.filter(chip => chip.taskId !== null)}
    days={new Set(days)} today={today} anchor={shown.anchor} first={region.first} vocabulary={chipVocabulary}
    closeLabel={words.sections.closePanel} dropHint={C.undatedDropHint} icon={icon}
    onOpenTask={id => { const card = cardOf(id); if (card) onOpenTask(card); }}
    onRowMenu={chipMenu}
    onPickDate={day => navigate(calendarWindowAt(shown.mode, day, prefs.span, region.first))} />;
  // ── The Agenda list: each page (a month) lists a bar on its first visible day, `scheduleDays()` dedupes across pages and repeats a running item at today.
  // The web's `continuousMonth`: the month's name cut to three letters ("Sep", never en-GB's "Sept").
  const monthShort = (ymd: string): string => scheduleLabels(locale).monthNameOnly(Number(ymd.slice(5, 7))).slice(0, 3);
  const listed = useMemo(() => {
    if (window.mode !== 'schedule') return [];
    const chipsOnPage = [...drawn, ...(timeBlocks ? blocks.map(block => blockChip(block, { taskUnavailable: C.taskUnavailable, canEdit, repeats: !!blockMeta[block.id]?.recurrence })) : [])];
    const byDate = new Map<string, MineCalendarChipShape[]>();
    for (const page of pages.pages) {
      const { gridStart, gridEnd } = page.props.calendar;
      for (const chip of chipsOnPage) {
        if (chip.due === null) continue;
        const first = isBar(chip.start, chip.due) ? (chip.start! > gridStart ? chip.start! : gridStart) : chip.due;
        if (first < gridStart || first > gridEnd || chip.due < gridStart) continue;
        byDate.set(first, [...(byDate.get(first) ?? []), chip]);
      }
    }
    return scheduleDays([...byDate.keys()], date => byDate.get(date) ?? [], today, [from, to]);
  }, [window.mode, drawn, blocks, feed, timeBlocks, pages.pages, today, from, to, canEdit]);
  const blockMenu = useBlockMenu({ blocks, blockMeta, canEdit, timerTransport: timeBlocks && online ? transport : undefined, repeatLabels: feed?.key === feedKey ? feed.repeatLabels : null,
    logTime, labels, icon, locale, timeBlockLabel: C.timeBlock, listen: window.mode === 'schedule',
    onBlock, onCompleteTask, onOpenBlockTask: onOpenRef, onFocusBlockTask: onFocusRef, onOnlineChanged: () => { feedForce.current = true; setFeedRefresh(value => value + 1); onChanged?.(); } });
  const openBlock = (blockId: string): void => {
    const block = blocks.find(one => String(one.id) === blockId);
    // The task's own workspace, never the block's (`MineAgenda`'s own opener).
    if (block?.task && block.taskId !== null) onOpenRef({ tenantId: block.task.tenantId, taskId: block.taskId });
  };
  // The list opens at today: after a seed whose page holds today, on today's row.
  const moved = useRef(false);
  useLayoutEffect(() => {
    moved.current = false;
    if (window.mode === 'schedule' && today >= from && today <= to) scrollToScheduleDay(today);
  }, [pages.epoch, window.mode]);
  // Google chips and blocks land after the seed and can add rows above today: keep today on top until the reader scrolls.
  useEffect(() => {
    if (window.mode !== 'schedule') return undefined;
    const stop = (): void => { moved.current = true; };
    const events = ['wheel', 'touchmove', 'keydown', 'pointerdown'];
    events.forEach(name => document.addEventListener(name, stop, true));
    return () => events.forEach(name => document.removeEventListener(name, stop, true));
  }, [window.mode, pages.epoch]);
  useLayoutEffect(() => {
    if (window.mode === 'schedule' && !moved.current && feed?.key === feedKey && today >= from && today <= to) scrollToScheduleDay(today);
  }, [feed, blocks]);
  const scheduleBody = <View id="tasks-mine-calendar-scope" dataSet={scope}>
    {pages.pages.map((page, at) => {
      const own = page.props.calendar;
      return <div key={page.key} data-mine-cal-page={page.key}>
        <MineScheduleList
          heading={calendarLabel(own, locale, region.first)}
          days={listed.filter(day => day.date >= own.gridStart && day.date <= own.gridEnd)}
          calc={calc}
          monthShort={monthShort}
          clock={region.clock}
          today={today}
          words={{ allDay: C.allDay, empty: C.scheduleEmpty }}
          noteBefore={at === 0 && !scheduleCanStep(own, -1, today) ? C.scheduleEnd : undefined}
          noteAfter={at === pages.pages.length - 1 && !scheduleCanStep(own, 1, today) ? C.scheduleEnd : undefined}
          chipVocabulary={chipVocabulary}
          icon={icon}
          onOpenTask={id => { const card = cardOf(id); if (card) onOpenTask(card); }}
          onOpenEvent={onOpenEvent}
          onOpenBlock={openBlock}
          onRowMenu={chipMenu}
          testID={`mine-schedule-${page.key}`}
        />
      </div>;
    })}
    {blockMenu.node}
  </View>;
  const grids = pages.pages.map((page, index) => {
    const own = page.props.calendar;
    const start = own.mode === 'month' && index > 0 ? addDays(pages.pages[index - 1].props.calendar.gridEnd, 1) : own.gridStart;
    if (start > own.gridEnd) return null;
    return <div key={page.key} data-mine-cal-page={page.key}>
      {own.mode === 'year' ? (() => {
        const year = buildYear(own.anchor.slice(0, 4), chips, today, locale, region.first);
        const yearLabel = calendarLabel(own, locale, region.first);
        return <><h2 data-mine-cal-year-heading="" style={{ fontSize: 20, fontWeight: 700, marginTop: 24, marginBottom: 4 }}>{yearLabel}</h2><MineYearGrid autoFill onEdge={day => { const cell = box.current?.querySelector<HTMLElement>(`[data-mine-year-day="${day}"]`); if (cell) cell.focus(); else navigate(calendarWindowAt('year', day)); }} year={year} yearLabel={yearLabel} keysHint={C.yearKeys}
          describeCell={cell => `${cell.label} — ${words.toolbar.taskCount(cell.count)}`}
          hrefForDay={cell => hrefOf(calendarWindowAt('week', cell.key, undefined, region.first))} hrefForMonth={key => hrefOf(calendarWindowAt('month', `${key}-01`))}
          renderLink={link} testID="mine-year-grid" /></>;
      })() : <MineCalendarGrid
        mode={window.mode as 'month' | 'week'}
        gridStart={start}
        gridEnd={own.gridEnd}
        anchorMonth={own.anchor.slice(0, 7)}
        today={today}
        firstDay={region.first}
        clock={region.clock}
        calc={calc}
        canEdit={canEdit}
        chipsFor={chipsFor}
        spanRowsFor={spanRowsFor}
        // `calendar.blade.php:243` — "THE BARS COUNT TOO".
        dayCountFor={ymd => chipsFor(ymd).length + (plan.covering.get(ymd) ?? 0)}
        continuous={own.mode === 'month' ? { monthLabel: monthShort } : undefined}
        endGrip={own.mode === 'week'}
        onEdge={day => { const node = box.current?.querySelector<HTMLElement>(`[data-mine-cal-day="${day}"] a`); if (node) node.focus(); else navigate(calendarWindowAt(shown.mode, day, prefs.span, region.first)); }}
        chipVocabulary={chipVocabulary}
        vocabulary={{
          openDayAriaLabel: date => words.openDay(date),
          taskCountLabel: count => words.toolbar.taskCount(count),
          addTaskAriaLabel: date => C.addTaskOn(date),
          ...(own.mode === 'week' ? { addTask: words.addTask } : {}),
          noDueDate: C.noDueDate,
          undatedDropHint: C.undatedDropHint,
        }}
        icon={icon}
        renderLink={link}
        weekHrefFor={ymd => hrefOf(calendarWindowAt('week', ymd, undefined, region.first))}
        dayHrefFor={ymd => hrefOf(calendarWindowAt('day', ymd))}
        onStepWindow={by => navigate(calendarStep(pages.aimed().props.calendar, by))}
        onAddDay={canEdit && canCreate ? day => create.openComposer(day) : undefined}
        composerFor={create.draft?.day ?? null}
        renderComposer={ymd => (create.draft?.day === ymd ? <QuickCreateDayAnchor day={ymd} title={create.draft.title} description={create.draft.description}
          priority={create.draft.priority} spaces={timeBlocks ? quickSpaces : null} spaceId={create.draft.spaceId} fields={quickFields} busy={create.draft.busy}
          focusToken={create.draft.focusToken} icon={icon} accessibilityLabel={vocabulary.tasksField ?? ''}
          vocabulary={quickCreateVocabulary(t, { newTask: words.newTask })}
          onChangeTitle={create.onChangeTitle} onChangeDescription={create.onChangeDescription} onChangePriority={create.onChangePriority}
          onChangeSpace={create.onChangeSpace} onSubmit={create.submit} onClose={create.closeComposer} notice={create.draft.notice} testID="mine-cal-quick-create" /> : null)}
        onOpenTask={id => { const card = cardOf(id); if (card) onOpenTask(card); }}
        onOpenEvent={onOpenEvent}
        onRowMenu={chipMenu}
        testID="mine-calendar"
      />}
    </div>;
  });

  return <div ref={box} style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
    <div style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--surface)' }}><View dataSet={{ mineCalNavRow: '' }} style={styles.navRow}>
      <MineCalendarNav
        label={label}
        previous={{ href: hrefOf(calendarStep(pages.aimed().props.calendar, -1)), label: previous }}
        next={{ href: hrefOf(calendarStep(pages.aimed().props.calendar, 1)), label: next }}
        current={{ href: hrefOf(calendarWindowAt(window.mode, today, prefs.span, region.first)), label: C.today }}
        here={here}
        // `days`' own stepper — one day fewer or more, inert at `MIN_SPAN`/`MAX_SPAN`.
        span={span === null ? null : {
          count: span, groupLabel: C.daysOf(span),
          fewer: span > MIN_SPAN ? { href: hrefOf({ ...window, span: span - 1 }), label: C.daysFewer } : null,
          more: span < MAX_SPAN ? { href: hrefOf({ ...window, span: span + 1 }), label: C.daysMore } : null,
        }}
        renderLink={link}
        icon={icon}
        testID="mine-calendar-nav"
      />
    </View></div>
    {window.mode === 'month' && <CalendarMonthOverflow />}
    {notice}
    <DetailFieldStyles choices={choices} details={details} />
    {agenda ? <MineAgenda onTodayOff={setTodayOff} window={shown} pages={pages.pages} zoomOptions={zoomOptions} renderArrange={panel} today={today} taskChips={drawn} blocks={blocks} words={words} canEdit={canEdit} canCreate={canCreate}
      workWindow={timeBlocks ? composePrefs?.window : undefined} newTaskMinutes={timeBlocks ? composePrefs?.minutes : null}
      timerRun={timeBlocks ? timerRun : null} timerTransport={timeBlocks && online ? transport : undefined}
      blockMeta={blockMeta} repeatLabels={feed?.key === feedKey ? feed.repeatLabels : null} logTime={logTime}
      onOnlineChanged={() => { feedForce.current = true; setFeedRefresh(value => value + 1); onChanged?.(); }}
      details={scope.details} locale={locale} icon={icon} link={link} dayHref={day => hrefOf(calendarWindowAt('day', day))}
      onSchedule={(taskId, dates) => { const card = cardOf(taskId); return card ? onSchedule(card, dates) : Promise.resolve(words.moveFailed); }}
      onCreate={onCreate} onBlock={onBlock} onCompleteTask={onCompleteTask} labels={labels} timeBlocks={timeBlocks} db={db} pageBoard={data.personalBoard ?? null}
      onOpenTask={id => { const card = cardOf(id); if (card) onOpenTask(card); }} onOpenBlockTask={onOpenRef} onFocusBlockTask={onFocusRef}
      onRowMenu={(id) => { const card = cardOf(id); if (card) onRowMenu?.(card); }} onOpenEvent={onOpenEvent} />
    : window.mode === 'schedule' ? scheduleBody
    : <View id="tasks-mine-calendar-scope" dataSet={scope}>
      <div data-mine-arrange-layout="" style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
      <div data-mine-arrange-main="" style={{ flex: 1, minWidth: 0 }}>
        {window.mode === 'month' && <div data-mine-cal-banner="" style={{ display: 'flex', paddingLeft: 26, background: 'var(--surface)', position: 'sticky', top: 'var(--mine-cal-nav-h)', zIndex: 2 }}>
          {Array.from({ length: 7 }, (_, at) => ((region.first - 1 + at) % 7) + 1).map(iso => <div key={iso} style={{ flex: 1, textAlign: 'center', padding: 8 }}>{calc.weekdayShort(iso)}</div>)}
        </div>}
        {window.mode === 'week' ? <CalendarStrip>{grids}</CalendarStrip> : grids}
      </div>
      {window.mode !== 'year' && panel(chips)}
      </div>
    </View>}
    {openEvent !== null && <MacEventDialog event={openEvent} onClose={() => setOpenEvent(null)} />}
    {google.node}
  </div>;
}
