/**
 * The calendar's page store — `dev-docs/2026-09-26-calendar-scroll-and-arrange.md`,
 * decisions A and B, step 5. A *page* is exactly one window's response
 * (`month:2026-09`), seated on its own by the server; the continuous month
 * draws every mounted page one under the other and asks for the next one as
 * the reader nears an edge.
 *
 * ⚠️ `fetch`, NEVER `router.visit`, FOR A NEIGHBOUR. A sync visit cancels the
 * reader's own; an async one is the stale-merge trap `MineWire.php:120-136`
 * names. A page is asked for with Inertia's own partial headers and exactly
 * `calendarPageOnly`, and accepted only when it really is an `App/Mine` page —
 * a login redirect, the host split or a deploy's 409 turned 500 stops the
 * scroll and draws a retry row instead.
 *
 * ⚠️ `redraw()` STAYS ONE PARTIAL VISIT OF THE URL, which follows the visible
 * page. Its response arrives as a new `seed`: it replaces that page, and every
 * other mounted page goes stale and refetches once it comes within a viewport.
 * A seed is NEW BY ITS `calendar` OBJECT, never by the props object: every
 * server answer parses a fresh `calendar`, while `router.replace` (the URL
 * following the scroll) re-renders with new props around the SAME one.
 *
 * ⚠️ FROZEN WHILE A DRAG IS LIVE (`body.tasks-dragging`): nothing loads,
 * evicts or replaces — the engines hold DOM nodes. Results queue and land on
 * the drop.
 */

import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';

import type { MineCalendarChip, MineCalendarChrome, MineCalendarProps, MineSpanChipEntry, MineSpanLane } from './props';
import { readInertiaPage } from '../../readInertiaPage';

/** What one page carries — `calendarPageOnly`'s keys, the seed's full props being a superset. */
export type CalendarPageProps = Pick<MineCalendarProps, 'calendar'> &
  Partial<Pick<MineCalendarProps, 'byDate' | 'spanRows' | 'spanChips' | 'barChips' | 'people' | 'labels' | 'spaces' | 'overdue' | 'year' | 'agenda' | 'daysAgenda' | 'scheduleByDate'>> & {
    calendarChrome: MineCalendarChrome;
    truncatedNote: string | null;
  };

export type CalendarPageData = Pick<CalendarPageProps, 'calendar'>;

export interface CalendarPage<P extends CalendarPageData = CalendarPageProps> {
  key: string;
  /** The URL this page answers at — the seed's own, or the neighbour's nav href it was fetched by. */
  href: string;
  props: P;
  stale: boolean;
}

export type CalendarStep<P extends CalendarPageData = CalendarPageProps> = (page: CalendarPage<P>, direction: -1 | 0 | 1, signal: AbortSignal) => Promise<{ href: string; props: P } | null>;

const CAP = 7;
const REACH = 3;
/** The sideways strip (C): 5 panes mounted, loading within one pane of an edge. */
const STRIP_CAP = 5;
const STRIP_REACH = 2;
const SPACING_MS = 300;
/** A strip settles on `scrollend`, or this long without a scroll. */
const SETTLE_MS = 150;

/** A window's store key — `month:2026-09`, `schedule:2026-09`, `year:2026`, `week:2026-09-21`, `days:2026-09-26+3`. */
export function calendarWindowKey(calendar: MineCalendarProps['calendar']): string {
  if (calendar.mode === 'month' || calendar.mode === 'schedule') return `${calendar.mode}:${calendar.anchor.slice(0, 7)}`;
  if (calendar.mode === 'year') return `year:${calendar.anchor.slice(0, 4)}`;

  const start = calendar.gridStart.slice(0, 10);

  return calendar.mode === 'days' ? `days:${start}+${calendar.span}` : `${calendar.mode}:${start}`;
}

/** One page over Inertia's partial protocol. `null` for anything that is not an `App/Mine` page. */
export async function fetchCalendarPage(href: string, keys: readonly string[], version: string | null | undefined, signal: AbortSignal): Promise<CalendarPageProps | null> {
  try {
    const props = await readInertiaPage<CalendarPageProps>(href, 'App/Mine', { only: keys, version: version ?? null, signal });
    return props?.calendar !== undefined ? props : null;
  } catch (error) {
    if (signal.aborted) throw error;
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// The merge — one `byDate`/`spanRows`/`spanChips`/`barChips` for the host.
// ─────────────────────────────────────────────────────────────────────────

type Dict<T> = Record<string, T>;

function dict<T>(value: Dict<T> | readonly unknown[] | undefined): Dict<T> {
  return value === undefined || Array.isArray(value) ? {} : (value as Dict<T>);
}

export interface MergedCalendar {
  byDate: Dict<MineCalendarChip[]>;
  spanRows: Dict<MineSpanLane[]>;
  spanChips: Dict<MineSpanChipEntry[]>;
  barChips: Dict<MineCalendarChip>;
  /** Every mounted Agenda page's days, unioned — a bar sits on a day of two pages, `scheduleDays()` keeps the earlier. */
  scheduleByDate: Dict<MineCalendarChip[]>;
  people: MineCalendarProps['people'];
  labels: MineCalendarProps['labels'];
  spaces: MineCalendarProps['spaces'];
  /** Every mounted page's `overdue`, one per id — `undefined` when no page carried the key. */
  overdue: MineCalendarChip[] | undefined;
  /** The week rows each page draws, by page key, in order. */
  weeks: Dict<string[][]>;
}

/**
 * A week row belongs to the page whose month holds the week's first day (on
 * a month page), else to the first page that has it — so a boundary week is
 * drawn once, with one page's lanes. Dictionaries union by id.
 */
export function mergeCalendarPages(pages: readonly CalendarPage[], daysBetween: (start: string, end: string) => string[]): MergedCalendar {
  const owner = new Map<string, string>();
  const rows = new Map<string, string[][]>();

  for (const page of pages) {
    const { calendar } = page.props;
    const days = daysBetween(calendar.gridStart.slice(0, 10), calendar.gridEnd.slice(0, 10));
    const weeks: string[][] = [];

    for (let at = 0; at < days.length; at += 7) weeks.push(days.slice(at, at + 7));
    rows.set(page.key, weeks);

    for (const week of weeks) {
      const mine = calendar.mode === 'month' && calendar.anchor.slice(0, 7) === week[0].slice(0, 7);

      if (mine || !owner.has(week[0])) owner.set(week[0], page.key);
    }
  }

  const byDate: Dict<MineCalendarChip[]> = {};
  const spanRows: Dict<MineSpanLane[]> = {};
  const spanChips: Dict<MineSpanChipEntry[]> = {};
  const barChips: Dict<MineCalendarChip> = {};
  const scheduleByDate: Dict<MineCalendarChip[]> = {};
  const people: Dict<unknown> = {};
  const labels = new Map<number, MineCalendarProps['labels'][number]>();
  const spaces = new Map<number, MineCalendarProps['spaces'][number]>();
  const overdue = new Map<number, MineCalendarChip>();
  let anyOverdue = false;
  const weeks: Dict<string[][]> = {};

  for (const page of pages) {
    const props = page.props;
    const own = (rows.get(page.key) ?? []).filter((week) => owner.get(week[0]) === page.key);
    const pageByDate = dict<MineCalendarChip[]>(props.byDate);
    const pageSpanRows = dict<MineSpanLane[]>(props.spanRows);
    const pageSpanChips = dict<MineSpanChipEntry[]>(props.spanChips);

    weeks[page.key] = own;

    for (const week of own) {
      for (const ymd of week) {
        if (pageByDate[ymd] !== undefined) byDate[ymd] = pageByDate[ymd];
        if (pageSpanRows[ymd] !== undefined) spanRows[ymd] = pageSpanRows[ymd];
        if (pageSpanChips[ymd] !== undefined) spanChips[ymd] = pageSpanChips[ymd];
      }
    }

    Object.assign(barChips, dict(props.barChips));
    Object.assign(scheduleByDate, dict(props.scheduleByDate));
    Object.assign(people, dict(props.people));
    for (const label of props.labels ?? []) labels.set(label.id, label);
    for (const space of props.spaces ?? []) spaces.set(space.id, space);

    if (props.overdue !== undefined) {
      anyOverdue = true;
      for (const chip of props.overdue) if (chip.id !== null && !overdue.has(chip.id)) overdue.set(chip.id, chip);
    }
  }

  return {
    byDate,
    spanRows,
    spanChips,
    barChips,
    scheduleByDate,
    people: people as MergedCalendar['people'],
    labels: [...labels.values()],
    spaces: [...spaces.values()],
    overdue: anyOverdue ? [...overdue.values()] : undefined,
    weeks,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// The scroller and the anchor.
// ─────────────────────────────────────────────────────────────────────────

/** `.tasks-pane` where it scrolls, else `null` for the window — `web/drag/helpers.ts`' own `edgeScroll()` rule. */
function scroller(): HTMLElement | null {
  const pane = document.querySelector<HTMLElement>('.tasks-pane');

  return pane !== null && pane.scrollHeight > pane.clientHeight ? pane : null;
}

/** The band a reader sees: the scroller's box, below the sticky nav row and weekday banner. */
function viewport(): { top: number; bottom: number } {
  const pane = scroller();
  const box = pane === null ? { top: 0, bottom: window.innerHeight } : pane.getBoundingClientRect();
  const below = (selector: string): number => document.querySelector(selector)?.getBoundingClientRect().bottom ?? 0;

  // The nav row sticks too; month hides it behind the banner, year does not.
  return { top: Math.max(box.top, below('[data-mine-cal-banner]'), below('[data-mine-cal-nav-row]')), bottom: box.bottom };
}

function scrollByY(delta: number): void {
  const pane = scroller();

  if (pane !== null) pane.scrollTop += delta;
  else window.scrollBy(0, delta);
}

function pageNode(key: string): Element | null {
  return document.querySelector(`[data-mine-cal-page="${key}"]`);
}

function stripNode(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-mine-cal-strip]');
}

/** Where the strip's first column starts: its `scroll-padding-left` (the day/days pinned ruler), else its edge. */
function stripLeft(strip: HTMLElement): number {
  return strip.getBoundingClientRect().left + (parseFloat(getComputedStyle(strip).scrollPaddingLeft) || 0);
}

/** The strip's pane holding its first column (day/days snap per column), else the one nearest its left edge — where a week snaps. */
function paneAtStrip(strip: HTMLElement, keys: readonly string[]): { key: string; left: number } | null {
  const left = stripLeft(strip);
  let best: { key: string; left: number } | null = null;

  for (const key of keys) {
    const box = pageNode(key)?.getBoundingClientRect();

    if (box !== undefined && box.left <= left + 1 && box.right > left + 1) return { key, left: box.left };
    if (box !== undefined && (best === null || Math.abs(box.left - left) < Math.abs(best.left - left))) best = { key, left: box.left };
  }

  return best;
}

/**
 * The sideways strip of pages — calendar-scroll plan, C (step 7). One pane
 * per page, snapping per pane (§7 S); `mine.css` owns every rule
 * (`[data-mine-cal-strip]`), including snap off while a drag is live.
 */
export function CalendarStrip(props: { children: ReactNode }): ReactElement {
  return createElement('div', { 'data-mine-cal-strip': '' }, props.children);
}

/**
 * The page the reader is on: the month holding the LAST day of the top day
 * row (the first more than half below the viewport top) — the row
 * `scrollToPage` puts there for a month, its 1st's — not the page whose
 * box reaches the top. A month page ends with the boundary week it owns
 * (31 Aug–6 Sep is August's): prepended above a September read from its
 * first row, August's box reached the top by that row alone, and the box
 * rule replaced the URL with August. A year page is the one holding that
 * first day. An Agenda page owns exactly its month's rows (no boundary
 * week): the page holding that row. Week keeps the box rule.
 */
function pageAtTop<P extends CalendarPageData>(pages: readonly CalendarPage<P>[], first: CalendarPage<P>, top: number): CalendarPage<P> {
  // The row may be the next page's first, when `first` shows only a sliver.
  const nodes = (page: CalendarPage<P> | undefined): Element[] => Array.from((page && pageNode(page.key)?.querySelectorAll('[data-mine-cal-day], [data-mine-year-day]')) ?? []);
  // An empty Agenda month has no row to test: the reader is on it.
  if (first.key.startsWith('schedule:') && nodes(first).length === 0) return first;

  const days = [...nodes(first), ...nodes(pages[pages.indexOf(first) + 1])];
  const at = days.findIndex((node) => {
    const box = node.getBoundingClientRect();

    return (box.top + box.bottom) / 2 > top;
  });

  if (at === -1) return first;

  // A year has no boundary week, nor has an Agenda page: its page is the one holding that day.
  const holder = days[at].closest('[data-mine-cal-page]')?.getAttribute('data-mine-cal-page');

  if (days[at].hasAttribute('data-mine-year-day') || holder?.startsWith('schedule:') === true) {
    return pages.find((page) => page.key === holder) ?? first;
  }

  const rowTop = days[at].getBoundingClientRect().top;
  let end = at;

  while (end + 1 < days.length && Math.abs(days[end + 1].getBoundingClientRect().top - rowTop) < 1) end++;

  const month = (days[end].getAttribute('data-mine-cal-day') ?? '').slice(0, 7);

  return pages.find((page) => page.props.calendar.mode === 'month' && page.props.calendar.anchor.startsWith(month)) ?? first;
}

// ⚠️ STEP 6 — THE ANCHOR NOW SPANS TWO MARKERS. Month/week draw
// `[data-mine-cal-day="Y-m-d"]`; the year grid (`MineYearGrid.tsx`) carries no
// such node — its own day cell is `[data-mine-year-day="Y-m-d"]` (the ymd now
// rides as the ATTRIBUTE'S OWN VALUE, same as the month's, so this file need
// not special-case which one it found). `pageAtTop()` above names a year
// page by the page holding the first year day more than half below the top.
const ANCHOR_DAY_SELECTOR = '[data-mine-cal-page] [data-mine-cal-day], [data-mine-cal-page] [data-mine-year-day]';

function anchorDayKey(node: Element): string {
  return node.getAttribute('data-mine-cal-day') ?? node.getAttribute('data-mine-year-day') ?? '';
}

function anchorDayNode(ymd: string): Element | null {
  return document.querySelector(`[data-mine-cal-page] [data-mine-cal-day="${ymd}"], [data-mine-cal-page] [data-mine-year-day="${ymd}"]`);
}

/**
 * Keeps the day row at the top of the viewport where it was across a commit
 * that adds, drops or replaces a page above it (M10). `record()` before the
 * change; the restore runs in a layout effect on `deps`, on whichever
 * scroller moved (M12).
 */
export function useCalendarScrollAnchor(deps: readonly unknown[]): { record: () => void } {
  const saved = useRef<{ ymd: string; top: number } | null>(null);
  /** The strip's pane at its left edge — a left-end prepend shifts `scrollLeft` by what it pushed (C). */
  const savedX = useRef<{ key: string; left: number } | null>(null);

  const record = useCallback((): void => {
    const top = viewport().top;
    const strip = stripNode();

    saved.current = null;
    savedX.current =
      strip === null ? null : paneAtStrip(strip, Array.from(strip.querySelectorAll('[data-mine-cal-page]'), (node) => node.getAttribute('data-mine-cal-page') ?? ''));

    for (const node of Array.from(document.querySelectorAll(ANCHOR_DAY_SELECTOR))) {
      const box = node.getBoundingClientRect();

      if (box.bottom > top) {
        saved.current = { ymd: anchorDayKey(node), top: box.top };

        return;
      }
    }
  }, []);

  useLayoutEffect(() => {
    const was = saved.current;
    const wasX = savedX.current;
    const strip = stripNode();
    const pane = wasX === null ? null : pageNode(wasX.key);

    saved.current = null;
    savedX.current = null;

    if (strip !== null && pane !== null && wasX !== null) {
      const deltaX = pane.getBoundingClientRect().left - wasX.left;

      if (Math.abs(deltaX) >= 1) strip.scrollLeft += deltaX;
    }

    if (was === null) return;

    const node = anchorDayNode(was.ymd);
    const delta = node === null ? 0 : node.getBoundingClientRect().top - was.top;

    if (Math.abs(delta) >= 1) scrollByY(delta);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { record };
}

/** The Agenda pages a quiet edge is made of — D11: three months with nothing in them. */
const QUIET_RUN = 3;

/**
 * Whether the `QUIET_RUN` pages at an edge of the list (`direction` 1 = the
 * last ones, -1 = the first) all carry no day — the edge then stops loading
 * and the list draws its "Nothing for three months" row there.
 */
export function emptyRunAtEdge<P extends CalendarPageData & { scheduleByDate?: unknown }>(pages: readonly CalendarPage<P>[], direction: -1 | 1): boolean {
  const run = direction === 1 ? pages.slice(-QUIET_RUN) : pages.slice(0, QUIET_RUN);

  return run.length === QUIET_RUN && run.every((page) => Object.keys(dict(page.props.scheduleByDate as Dict<unknown>)).length === 0);
}

/**
 * Which stopped edges draw the "Nothing for three months" note. Two edges over
 * the SAME empty run (a short list with no day anywhere) draw one, below it.
 */
export function quietNotes<P extends CalendarPageData & { scheduleByDate?: unknown }>(pages: readonly CalendarPage<P>[]): { before: boolean; after: boolean } {
  const before = emptyRunAtEdge(pages, -1);
  const after = emptyRunAtEdge(pages, 1);
  const allEmpty = pages.every((page) => Object.keys(dict(page.props.scheduleByDate as Dict<unknown>)).length === 0);

  return { before: before && !(after && allEmpty), after };
}

/**
 * Scrolls the first Agenda day row at or after `ymd` to the top of the
 * viewport (else the last row there is) — where the list opens and `t` goes.
 * `false` when no row is drawn at all.
 */
export function scrollToScheduleDay(ymd: string): boolean {
  const rows = Array.from(document.querySelectorAll('[data-mine-cal-page^="schedule:"] [data-mine-cal-day]'));
  const row = rows.find((node) => (node.getAttribute('data-mine-cal-day') ?? '') >= ymd) ?? rows[rows.length - 1];

  if (row === undefined) return false;

  scrollByY(row.getBoundingClientRect().top - viewport().top);

  return true;
}

// ─────────────────────────────────────────────────────────────────────────
// The store.
// ─────────────────────────────────────────────────────────────────────────

export interface UseCalendarPagesOptions<P extends CalendarPageData = CalendarPageProps> {
  /** Desktop routes use a local calendar href, independent of location. */
  seedHref?: string;
  /** The Inertia page's own props — the first paint, and every `redraw()` after it. */
  seed: P;
  /** Everything but the window: mode, span, filters, sort, scope, lens. A change resets the store. */
  resetKey: string;
  /** Fetch a neighbour (±1) or refetch a stale page (0). */
  step: CalendarStep<P>;
  /** Load at the edges at all — the continuous month, with a server that names `calendarPageOnly`. */
  enabled: boolean;
  /** The pages sit side by side in a `CalendarStrip` (week ≥641px, day/days): visible = the pane holding its first column, 5 mounted. */
  strip?: boolean;
  /**
   * Whether the page at an edge may be stepped past in a direction. `false`
   * skips THAT edge without setting `failed` (which stops both and draws the
   * retry row) — the other edge keeps loading. Absent: every edge steps. The
   * Agenda list stops an edge after three empty months; desktop and phone at
   * their sync window.
   */
  canStep?: (page: CalendarPage<P>, direction: -1 | 1, pages: readonly CalendarPage<P>[]) => boolean;
  /** `router.replace` to a page's href — called at page granularity, never during an Inertia visit. */
  onVisibleHref?: (href: string) => void;
}

export interface CalendarPages<P extends CalendarPageData = CalendarPageProps> {
  pages: CalendarPage<P>[];
  visible: CalendarPage<P>;
  /** A page was refused — the scroll stopped; the host draws the retry row. */
  failed: boolean;
  /** Scrolls the reader to a mounted page's top — a month's row holding its 1st. */
  scrollToPage: (key: string) => void;
  /** The strip pane last turned to and not yet settled on, else `visible` — a second `›` steps from it. */
  aimed: () => CalendarPage<P>;
  /** Counts resets — a new seed that is a visit, not a redraw. The host scrolls to today's row on each. */
  epoch: number;
  /** The seed the store last APPLIED — held while a drag is live; the host's overrides reset when it changes. */
  seed: P;
}

interface StoreState<P extends CalendarPageData> {
  seed: P;
  resetKey: string;
  epoch: number;
  pages: CalendarPage<P>[];
  failed: boolean;
}

/** A live drag — the engines' `body.tasks-dragging`, or a span bar's own mark (`spanDrag.ts`). */
export function dragging(): boolean {
  return document.body.classList.contains('tasks-dragging') || document.querySelector('[data-mine-cal-span-dragging]') !== null;
}

function hereHref(): string {
  return window.location.pathname + window.location.search;
}

function capPages<P extends CalendarPageData>(pages: CalendarPage<P>[], visibleKey: string, cap: number): CalendarPage<P>[] {
  const out = pages.slice();

  while (out.length > cap) {
    const at = Math.max(0, out.findIndex((page) => page.key === visibleKey));

    if (at > out.length - 1 - at) out.shift();
    else out.pop();
  }

  return out;
}

/** `b` starts at most one day after `a` ends — `b` follows `a` with no window between them. */
function follows(a: CalendarPageProps['calendar'], b: CalendarPageProps['calendar']): boolean {
  const end = new Date(`${a.gridEnd.slice(0, 10)}T00:00:00Z`);

  end.setUTCDate(end.getUTCDate() + 1);

  return b.gridStart.slice(0, 10) <= end.toISOString().slice(0, 10) && b.gridStart > a.gridStart;
}

export function useCalendarPages<P extends CalendarPageData = CalendarPageProps>(options: UseCalendarPagesOptions<P>): CalendarPages<P> {
  const { seed, resetKey } = options;
  const [state, setState] = useState<StoreState<P>>(() => ({
    seed,
    resetKey,
    epoch: 0,
    pages: [{ key: calendarWindowKey(seed.calendar), href: options.seedHref ?? hereHref(), props: seed, stale: false }],
    failed: false,
  }));
  const [visibleKey, setVisibleKey] = useState(state.pages[0].key);
  const [, setWake] = useState(0);
  const anchor = useCalendarScrollAnchor([state.pages]);
  const visiting = useRef(false);
  /** The last Inertia visit was a partial reload — a `redraw()`, never a visit somewhere else. */
  const partial = useRef(false);

  // A new seed — a redraw, or a visit somewhere else. Decided in render
  // (`BoardHost.tsx`'s `lastPage` rule); held while a drag is live and
  // re-read on the drop.
  if (state.seed.calendar !== seed.calendar && !dragging()) {
    const key = calendarWindowKey(seed.calendar);
    const mounted = state.pages.some((page) => page.key === key);

    anchor.record();

    if (state.resetKey !== resetKey || (!mounted && !partial.current)) {
      setState({ seed, resetKey, epoch: state.epoch + 1, pages: [{ key, href: options.seedHref ?? hereHref(), props: seed, stale: false }], failed: false });
      setVisibleKey(key);
    } else {
      // A redraw whose window was evicted while it flew joins the store only
      // beside an edge; elsewhere it is dropped. Every other page goes stale.
      const fresh: CalendarPage<P> = { key, href: options.seedHref ?? hereHref(), props: seed, stale: false };
      const pages = state.pages.map((page) => (page.key === key ? { ...page, props: seed, stale: false } : { ...page, stale: true }));
      const edge = mounted
        ? pages
        : follows(state.pages[state.pages.length - 1].props.calendar, seed.calendar)
          ? [...pages, fresh]
          : follows(seed.calendar, state.pages[0].props.calendar)
            ? [fresh, ...pages]
            : pages;

      setState({ ...state, seed, pages: capPages(edge, visibleKey, options.strip === true ? STRIP_CAP : CAP) });
    }
  }

  const visible = state.pages.find((page) => page.key === visibleKey) ?? state.pages[0];

  const latest = useRef({ state, visible, options, anchor });

  latest.current = { state, visible, options, anchor };

  const flight = useRef<{ controller: AbortController; epoch: number } | null>(null);
  const lastAt = useRef(0);
  const timer = useRef<number | null>(null);
  const queued = useRef<Array<() => void>>([]);
  const urlKey = useRef(state.pages[0].key);
  /** The strip is mid-scroll: nothing is decided until it settles. */
  const settling = useRef(false);
  /** The pane `scrollToPage` last turned the strip to; the settle clears it. */
  const aimedKey = useRef<string | null>(null);

  // Reset or unmount aborts whatever was asked for the old store.
  useEffect(() => {
    return () => {
      flight.current?.controller.abort();
      flight.current = null;
    };
  }, [state.epoch]);

  const check = useCallback((): void => {
    const { state: now, options: opts } = latest.current;

    if (dragging()) return;

    const strip = opts.strip === true ? stripNode() : null;

    if (opts.strip === true && (strip === null || settling.current)) return;

    // Which page is at the top of the viewport — or, in the strip, at its left edge.
    const view = viewport();
    const boxes = now.pages.map((page) => pageNode(page.key)?.getBoundingClientRect() ?? null);
    const reached = now.pages.find((_page, at) => (boxes[at]?.bottom ?? 0) > view.top + 1);
    const settled = strip === null ? null : paneAtStrip(strip, now.pages.map((page) => page.key));
    const top =
      strip !== null ? now.pages.find((page) => page.key === settled?.key) : reached === undefined ? undefined : pageAtTop(now.pages, reached, view.top);

    if (top !== undefined && top.key !== latest.current.visible.key) setVisibleKey(top.key);

    if (!opts.enabled || now.failed || flight.current !== null) return;

    const wait = lastAt.current + SPACING_MS - Date.now();

    if (wait > 0) {
      if (timer.current === null) {
        timer.current = window.setTimeout(() => {
          timer.current = null;
          check();
        }, wait);
      }

      return;
    }

    const height = view.bottom - view.top;
    const visibleAt = Math.max(0, now.pages.findIndex((page) => page.key === (top ?? latest.current.visible).key));
    // The strip counts panes: one either side is "near", an edge within one pane loads.
    const near = (at: number): boolean => {
      const box = boxes[at];

      return strip !== null ? Math.abs(at - visibleAt) <= 1 : box !== null && box.bottom > view.top - height && box.top < view.bottom + height;
    };
    const reach = strip !== null ? STRIP_REACH : REACH;
    const last = now.pages.length - 1;
    const staleAt = now.pages.findIndex((page, at) => page.stale && near(at));

    let target: { page: CalendarPage<P>; direction: -1 | 0 | 1 } | null = null;
    // An edge that cannot step is skipped, not failed: the other edge still loads.
    const steps = (page: CalendarPage<P>, direction: -1 | 1): boolean => opts.canStep?.(page, direction, now.pages) !== false;

    if (staleAt !== -1) target = { page: now.pages[staleAt], direction: 0 };
    else if (last - visibleAt < reach && (strip !== null || (boxes[last] !== null && (boxes[last]?.bottom ?? 0) < view.bottom + height)) && steps(now.pages[last], 1)) target = { page: now.pages[last], direction: 1 };
    else if (visibleAt < reach && (strip !== null || (boxes[0] !== null && (boxes[0]?.top ?? 0) > view.top - height)) && steps(now.pages[0], -1)) target = { page: now.pages[0], direction: -1 };

    if (target === null) return;

    const controller = new AbortController();
    const epoch = now.epoch;
    const seedAt = now.seed;
    const { page, direction } = target;

    flight.current = { controller, epoch };
    lastAt.current = Date.now();

    const land = (result: { href: string; props: P } | null): void => {
      if (latest.current.state.epoch !== epoch) return;
      if (result !== null) latest.current.anchor.record();

      setState((was) => {
        if (was.epoch !== epoch) return was;
        if (result === null) return { ...was, failed: true };

        // A neighbour asked for before a redraw may predate its write: stale.
        const fresh: CalendarPage<P> = { key: calendarWindowKey(result.props.calendar), href: result.href, props: result.props, stale: was.seed !== seedAt };

        if (direction === 0) {
          // A refetch answering another window would refetch forever: stop.
          if (fresh.key !== page.key) return { ...was, failed: true };

          // Applies only over the very page it was asked for — a redraw or an
          // eviction since then has already said something newer. A new array
          // either way, so the store looks again for what is still stale.
          return { ...was, pages: was.pages.map((one) => (one === page ? fresh : one)) };
        }

        const without = was.pages.filter((one) => one.key !== fresh.key);
        const pages = direction === 1 ? [...without, fresh] : [fresh, ...without];

        return { ...was, pages: capPages(pages, latest.current.visible.key, strip !== null ? STRIP_CAP : CAP) };
      });
    };

    opts
      .step(page, direction, controller.signal)
      .then(
        (result) => result,
        (error: unknown) => (error instanceof DOMException && error.name === 'AbortError' ? undefined : null)
      )
      .then((result) => {
        if (flight.current?.controller === controller) flight.current = null;
        if (result === undefined) return;
        // A strip mid-scroll waits too: moving `scrollLeft` under a smooth
        // scroll (`›`, Today) would stop it short of its pane.
        if (dragging() || settling.current) queued.current.push(() => land(result));
        else land(result);
      });
  }, []);

  // After every commit that changed the pages: look again (a load may leave
  // the reader still near an edge; the spacing timer covers the 300 ms).
  useEffect(() => {
    check();
  }, [state.pages, state.failed, options.enabled, check]);

  // One passive, rAF-throttled listener on the pane and the window.
  useEffect(() => {
    let frame: number | null = null;
    const raf = window.requestAnimationFrame?.bind(window) ?? ((fn: FrameRequestCallback) => window.setTimeout(() => fn(0), 16));
    const onScroll = (): void => {
      if (frame !== null) return;
      frame = raf(() => {
        frame = null;
        check();
      });
    };
    const pane = document.querySelector('.tasks-pane');

    window.addEventListener('scroll', onScroll, { passive: true });
    pane?.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      window.removeEventListener('scroll', onScroll);
      pane?.removeEventListener('scroll', onScroll);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [check]);

  // The strip settles on `scrollend`, or SETTLE_MS without a scroll (C). A
  // LAYOUT effect: a strip drawn anew (a resize back past 641px) opens on the
  // visible pane before any check reads its left edge — at 0 it names pages[0].
  // A reset (day → days in one host) re-opens on its seed too: the old
  // `scrollLeft`, clamped, would snap the seed a column late (step 9).
  useLayoutEffect(() => {
    const strip = options.strip === true ? stripNode() : null;

    if (strip === null) return undefined;

    const shown = pageNode(latest.current.visible.key);

    if (shown !== null) strip.scrollLeft += shown.getBoundingClientRect().left - stripLeft(strip);

    let quiet: number | null = null;
    const settle = (): void => {
      if (quiet !== null) window.clearTimeout(quiet);
      quiet = null;
      settling.current = false;
      aimedKey.current = null;

      // What landed mid-scroll; a live drag keeps it for the drop.
      if (!dragging()) {
        const held = queued.current;

        queued.current = [];
        held.forEach((apply) => apply());
      }

      check();
    };
    const onScroll = (): void => {
      settling.current = true;
      if (quiet !== null) window.clearTimeout(quiet);
      quiet = window.setTimeout(settle, SETTLE_MS);
    };

    strip.addEventListener('scroll', onScroll, { passive: true });
    strip.addEventListener('scrollend', settle);

    return () => {
      strip.removeEventListener('scroll', onScroll);
      strip.removeEventListener('scrollend', settle);
      if (quiet !== null) window.clearTimeout(quiet);
      settling.current = false;
    };
  }, [check, options.strip, state.epoch]);

  // The drop: land whatever queued, re-read a held seed, look again.
  useEffect(() => {
    let wasDragging = dragging();
    const observer = new MutationObserver(() => {
      if (dragging() || !wasDragging) {
        wasDragging = dragging();

        return;
      }

      wasDragging = false;

      const held = queued.current;

      queued.current = [];
      held.forEach((apply) => apply());
      setWake((n) => n + 1);
      check();
    });

    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    // A span drag's own mark sits on its grid (or the strip), not the body.
    observer.observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ['data-mine-cal-span-dragging'] });

    return () => observer.disconnect();
  }, [check]);

  // The URL follows the visible page — never during an Inertia visit (a
  // client visit resets its `componentId`); the visit's finish retries.
  const follow = useCallback((): void => {
    const { visible: shown, options: opts } = latest.current;

    if (visiting.current || shown.key === urlKey.current || opts.onVisibleHref === undefined) return;

    urlKey.current = shown.key;
    opts.onVisibleHref(shown.href);
  }, []);

  // A reset is a visit: the URL already names its seed.
  useEffect(() => {
    urlKey.current = latest.current.state.pages[0].key;
  }, [state.epoch]);

  useEffect(follow, [visible.key, follow]);

  useEffect(() => {
    const start = (event: Event): void => {
      visiting.current = true;
      partial.current = ((event as CustomEvent<{ visit?: { only?: string[] } }>).detail?.visit?.only?.length ?? 0) > 0;
    };
    const finish = (): void => {
      visiting.current = false;
      follow();
    };

    document.addEventListener('inertia:start', start);
    document.addEventListener('inertia:finish', finish);

    return () => {
      document.removeEventListener('inertia:start', start);
      document.removeEventListener('inertia:finish', finish);
    };
  }, [follow]);

  const scrollToPage = useCallback((key: string): void => {
    const strip = stripNode();
    const pane = pageNode(key);

    // The strip turns sideways, smoothly; the settle names the page. An
    // absolute target: a press mid-scroll still lands on its pane.
    if (strip !== null && pane !== null && strip.contains(pane)) {
      aimedKey.current = key;
      strip.scrollTo({ left: strip.scrollLeft + pane.getBoundingClientRect().left - stripLeft(strip), behavior: 'smooth' });

      return;
    }

    // A month's first days may sit in the boundary week the page above draws.
    const first = key.startsWith('month:') ? document.querySelector(`[data-mine-cal-page] [data-mine-cal-day="${key.slice(6)}-01"]`) : null;
    const node = first ?? pageNode(key);

    if (node !== null) scrollByY(node.getBoundingClientRect().top - viewport().top);
  }, []);

  const aimed = useCallback((): CalendarPage<P> => {
    const { state: now, visible: shown } = latest.current;

    return now.pages.find((page) => page.key === aimedKey.current) ?? shown;
  }, []);

  return useMemo(
    () => ({ pages: state.pages, visible, failed: state.failed, scrollToPage, aimed, seed: state.seed, epoch: state.epoch }),
    [state.pages, visible, state.failed, scrollToPage, aimed, state.seed, state.epoch]
  );
}
