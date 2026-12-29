import { renderArrangeToggle } from './ArrangeTogglePortal';
import { CalendarModeMenu } from './CalendarModeMenu';
/**
 * `/mine?view=calendar` (`cal=day|days`) — the Tier B container for the
 * agenda, the SIBLING of `CalendarHost.tsx` (`Mine.tsx` renders exactly one
 * of the two, never both — `props.calendar.mode === 'day' || 'days'` here,
 * `'year' | 'month' | 'week'` there). Stage 4b, batch H — the integration
 * batch: five finished pieces (`agendaCalc.ts`, `MineAgendaGrid/Block/Band/
 * Fold.tsx`, `agendaDrag.ts`, `useMineAgendaZoom/Now/Compose.ts`) become one
 * working screen here, and every seam nobody else owned is closed in this
 * file. See this batch's own report for the full list; the six load-bearing
 * ones are marked ⚠️ SEAM below, at the exact line that closes them.
 *
 * ⚠️ A SIBLING HOST, NOT A FOURTH ARM INSIDE `CalendarHost.tsx` — contract
 * §4's own words. That file is a grid of day cells; this one is an hour grid
 * with absolutely-positioned blocks. The genuinely shared chrome (`redraw()`,
 * `useMineLive`, `pendingIds`) is `useMineCalendarShell.ts`, adopted by both;
 * everything else below is this screen's own.
 *
 * ⚠️ REACT'S HOUR GRID NEVER EMITS `data-agenda-canvas` — contract §0's one
 * rule that outranks the rest. This file's own vocabulary is exclusively
 * `data-mine-agenda-*`/`data-mine-cal-*`, never the vanilla name, and that is
 * still the rule although the files it kept its distance from are gone:
 * `resources/js/app/agenda.js` returned at its own `[data-agenda-canvas]`
 * guard on every document in this product — nothing emitted the attribute —
 * and has been deleted. `resources/js/web/drawer.ts` no longer loads it;
 * `agenda-now.js` (an independent file, its own global) was still on that
 * list when this was written, but round 6 (2026-09-18) deleted it too —
 * `drawer.ts`'s own docblock: it returned at its own
 * `if (!document.querySelector('.tasks-agenda')) return` and no view
 * rendered one.
 *
 * ⚠️ ONE FLAT PASS OVER EVERY CHIP, THEN A REGROUP — not a per-column filter.
 * A chip's EFFECTIVE bucket (undated / a day's all-day band / a day's timed
 * clock, at a minute) is a pure function of its (possibly overridden) `due`/
 * `time`, computed once per chip and independent of which column the WIRE
 * happened to put it in — exactly what a cross-day, cross-bucket drag needs
 * (a chip dragged from the pile onto Tuesday's 14:00, or from Monday's clock
 * onto Wednesday's all-day band in `days` mode) and a per-column filter
 * cannot give for free. See `columnDataFor()` below.
 *
 * ⚠️ TWO OVERRIDE MAPS, NOT ONE, BECAUSE TWO ID SPACES NEVER COLLIDE —
 * `chipOverride` (keyed by task id) and `blockOverride` (keyed by numeric
 * block id), mirroring `agendaDrag.ts`'s own four-family handler split. Both
 * are PARTIAL per entry (`due`/`time`/`minutes` for a chip; `day`/`start`/
 * `minutes` for a block) — a resize overrides `minutes` alone and leaves
 * `due`/`day` to fall through to the wire, so a live resize frame never has
 * to already know the chip's own day to report a partial fact about its
 * length.
 *
 * ⚠️ COUNTS ARE THE WIRE'S OWN, NEVER LIVE-RECOMPUTED — a disclosed
 * simplification, `CalendarHost.tsx`'s own span-overlay precedent. `earlyCount`/
 * `lateCount` (the fold's own "would this hide work" gate) and each column's
 * `count` (the empty-day sentence's gate) reflect the last redraw, not a
 * chip's live optimistic bucket — both settle correctly the moment the drag's
 * own `redraw()` lands, and reproducing `DayAgenda::recount()` client-side for
 * the brief window before that is a second copy of a rule the server already
 * owns.
 *
 * ⚠️ THE BAND'S OWN "+" OPENS THE DATE-ONLY COMPOSER, AND MAKES AN ALL-DAY
 * TASK — parity review #12, fixed. It used to open the MINUTE composer
 * snapped near "now", so a task created from the all-day band landed on the
 * clock with a time on it: a behaviour change, not only a shape one. Blade's
 * `data-add-day` (`agenda.blade.php:270`, `agenda-days.blade.php:112`) is
 * read by `calendar-create.js:349-373`, which opens a bare title field
 * INSIDE the band's own chip list (`cell.querySelector('[data-allday-list]')`
 * — never the cell, "so the composer is not appended under the scroller")
 * and posts `{title, due_date}` with no `due_time`/`duration_minutes` at all.
 * This file drives that with `useMineCalendarCreate` — the SAME hook
 * `CalendarHost.tsx` uses for a month cell's `+` — and portals the date-only
 * `QuickCreateDayAnchor` popover into `[data-mine-agenda-band="{day}"]`, which is
 * contract §0's own "node that DIRECTLY parents that day's chips" and so is
 * `[data-allday-list]`'s exact twin. The minute composer is untouched and
 * still owns the bare-grid press.
 */

import { detailFieldChoices, expandFieldDetails, detailScopeValue, DetailFieldStyles } from './detailFields';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { router, usePage } from '@inertiajs/react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { MineCalendarNav } from '@piju/ui/components/app/mine/MineCalendarNav';
import { MineCalendarDetails, type MineCalendarViewMode } from '@piju/ui/components/app/mine/MineCalendarDetails';
import { MineAgendaGrid, MineAgendaRuler, type MineAgendaColumn, type MineAgendaTimedBlock } from '@piju/ui/components/app/mine/MineAgendaGrid';
import { MineAgendaBand, type MineAgendaBandColumn } from '@piju/ui/components/app/mine/MineAgendaBand';
import { MineAgendaFold } from '@piju/ui/components/app/mine/MineAgendaFold';
import { MineAgendaComposerGhost } from '../../../ui/app/mine/MineAgendaComposer';
import { QuickCreateAnchor, QuickCreateDayAnchor, quickCreateVocabulary } from './QuickCreateAnchor';
import { useQuickCreateSpaces } from './useQuickCreateSpaces';
import { useQuickCreateFields } from './useQuickCreateFields';
import { type MineCalendarChipShape, type MineCalendarChipVocabulary } from '../../../ui/app/mine/MineCalendarChip';
import { useTokens } from '../../../ui/tokens';
import { DAY_MINUTES, DEFAULT_MINUTES, hhmm, minutesOf } from '../../../ui/app/mine/agendaCalc';
import type { RunChipProps } from '@piju/ui/components/app/run/RunChip';
import type { OpenRun } from '@piju/ui/components/app/run/RunPresence';

import { armMineAgendaDrag, disarmMineAgendaDrag, type MineAgendaDragHandlers } from './agendaDrag';
import { useMineAgendaZoom } from './useMineAgendaZoom';
import { useRootTextScale } from '../../chrome/useRootTextScale';
import { MINE_AGENDA_PANE_SELECTOR, useMineAgendaNow, useMineAgendaReveal } from './useMineAgendaNow';
import { useMineAgendaCompose } from './useMineAgendaCompose';
import { revealAgendaSlot } from './revealAgendaSlot';
import { useAgendaGridPress } from './agendaGridPress';
import { useMineCalendarShell } from './useMineCalendarShell';
import { useMineCalendarKeys } from './useMineCalendarKeys';
import { mineCalendarZoom } from './useMineCalendarModeZoom';
import { useMineRowMenu } from './useMineRowMenu';
import {
  closeOutsideArrangeFunnel,
  mineCalendarDetailsPayload,
  mineCalendarHref,
  pageLocale,
  resolveMineCalendarChip,
  type MineCalendarChipSpaceContext,
  useMineCalendarDetailsToggle,
  weekdayShortOf,
  mineCalendarIsoWeekdayOf,
} from './CalendarHost';
import { useMineCalendarCreate } from './useMineCalendarCreate';
import { CalendarStrip, fetchCalendarPage, mergeCalendarPages, useCalendarPages, type CalendarPageProps } from './calendarPages';
import { useMineDetailsEveryone } from './useMineCardDetails';
import { MineArrangePanel, type MineArrangeFilter } from '../../../ui/app/mine/MineArrangePanel';
import { layoutStyles, useMineArrangeOpen } from './useMineArrangeOpen';
import { arrangeMonthLabels, buildArrangeMonthCalc } from './arrangeMonthCalc';
import { HoistedPanel } from '../task/HoistedPanel';
// §6 "Plan time…" — the function, shared with `/plan`'s own clock, and the
// registry `web/menu/row.ts` reads it out of at press time.
import { mineAgendaPlanFor } from './agendaPlan';
import { setAgendaPlanFor } from '../../planFor';
import { RunHost } from '../run/RunHost';
import { handleVisit } from '../../nav';
import { post, type Json, type WriteResult } from '../../write';
import { openEvent as openEventDetail } from '../../chrome/eventDetailStore';
import { t } from '../../t';
import type {
  MineAgendaTimedChip as MineAgendaTimedChipWire,
  MineCalendarChip as MineCalendarChipWire,
  MineCalendarChrome,
  MineCalendarProps,
  MineOpenRun,
} from './props';

export interface AgendaHostProps {
  page: MineCalendarProps & {
    /** `AppScreenProps.url` — the PATH, not a full URL; see `CalendarHostProps.page.url`'s own docblock, whose wording this key shares and which records why the "full `/mine?…` URL" reading was wrong. */
    url: string;
    calendarChrome: MineCalendarChrome;
    truncatedNote: string | null;
  };
  icon: (glyph: string) => React.ReactNode;
}

// ─────────────────────────────────────────────────────────────────────────
// The agenda's own nine `js`-orphaned strings — `MineScreen::calendarChrome()`
// resolves and sends these on every day/days response
// (`app/Services/Mine/MineScreen.php`'s own `'agenda' => [...]` block), and
// `props.ts`'s `MineCalendarChrome` TYPES them: `agenda?: { … }`
// (`props.ts:1721-1736`), optional because a month/week/year response omits
// the key rather than nulling it.
//
// ⚠️ THE TYPE IS IMPORTED, NEVER RESTATED — seams review #13. This file used
// to declare a second, hand-maintained copy of those nine fields beside a
// comment claiming `props.ts` "has not grown the field". It had; the comment
// was stale and the copy was a shape free to drift from the wire it claims to
// describe, silently, in whichever direction was edited last. `NonNullable`
// strips the `?` — the FALLBACK below is what answers for an absent bundle.
// ─────────────────────────────────────────────────────────────────────────

type MineAgendaChromeStrings = NonNullable<MineCalendarChrome['agenda']>;

/** Never a crash if the chrome key is somehow missing (a hand-built fixture, most likely) — empty strings read as absent furniture, not as a thrown error, matching this codebase's general "degrade, do not crash" bias for display text. */
const FALLBACK_AGENDA_WORDS: MineAgendaChromeStrings = {
  allDay: '',
  showEarlierHours: '',
  hideEarlierHours: '',
  showLaterHours: '',
  hideLaterHours: '',
  nothingDue: '',
  agendaZoom: '',
  agendaZoomIn: '',
  agendaZoomOut: '',
  runPresence: '',
};

/**
 * The nine words, degraded PER KEY — fix review R2.
 *
 * ⚠️ `chrome.agenda ?? FALLBACK_AGENDA_WORDS` ONLY ANSWERED FOR AN ABSENT
 * BUNDLE. A server shipping eight of the nine — one field misspelled in
 * `MineScreen.php`, one added to `props.ts` and forgotten in the PHP —
 * satisfied that `??` completely and then handed `undefined` to a `<Text>`
 * and to a `title=`, which React renders as nothing and as no attribute at
 * all: a word silently missing from the screen, in exactly the shape this
 * whole file's review round keeps finding. The server side is pinned hard
 * (`MineScreenTest.php:1399-1490` asserts all nine by `assertSame` and
 * non-empty, on day AND days), so this is belt-and-braces — but a client
 * that cannot tell "absent" from "malformed" is the thing being fixed.
 *
 * ⚠️ A LOOP, NOT `{ ...FALLBACK, ...bundle }`. A spread copies own keys
 * whose VALUE is `undefined` too, so the malformed bundle would win the
 * merge and nothing would change. Driven off the fallback's own keys, so a
 * tenth word joins this the moment `tsc` makes it add its fallback entry.
 */
function mineAgendaWords(bundle: MineCalendarChrome['agenda']): MineAgendaChromeStrings {
  const said = (bundle ?? {}) as Partial<Record<keyof MineAgendaChromeStrings, unknown>>;
  const words = { ...FALLBACK_AGENDA_WORDS };

  for (const key of Object.keys(FALLBACK_AGENDA_WORDS) as (keyof MineAgendaChromeStrings)[]) {
    const value = said[key];

    // Anything that is not a string — absent, null, a number a hand-built
    // fixture put there — is the fallback's, never the reader's problem.
    if (typeof value === 'string') {
      words[key] = value;
    }
  }

  return words;
}

// ─────────────────────────────────────────────────────────────────────────
// Vocabulary — contract §0. The scope root's own id (mirrors `CalendarHost.tsx`'s
// `tasks-mine-calendar-scope`) and the transient fold marker's own timing.
// ─────────────────────────────────────────────────────────────────────────

const SCOPE_ID = 'tasks-mine-agenda-scope';
const SCOPE_SELECTOR = `[data-mine-agenda-scope]`;
const CANVAS_SELECTOR = '[data-mine-agenda-canvas]';
/** `app.css:1855`'s own `260ms` fold transition — see seam 5's own comment below for why this file, not the stylesheet, owns the timer. */
const FOLD_MS = 260;

// ─────────────────────────────────────────────────────────────────────────
// Overrides — see this file's own top docblock.
// ─────────────────────────────────────────────────────────────────────────

interface ChipOverride {
  due?: string | null;
  time?: number | null;
  minutes?: number;
}

interface BlockOverride {
  day?: string;
  start?: number;
  minutes?: number;
}

/** `MineAgendaTimedChip`'s own extra fields — a duck-type guard, `CalendarHost.tsx`'s identical `hasAgendaLayout()` restated here rather than imported (that one is private to its own file). */
function hasAgendaLayout(wire: MineCalendarChipWire): wire is MineAgendaTimedChipWire {
  const candidate = wire as Partial<MineAgendaTimedChipWire>;

  return typeof candidate.startMinutes === 'number' && typeof candidate.endMinutes === 'number';
}

/** A chip's effective placement — its own wire facts, or whatever a live/landed drag has overridden. `timeMinutes === null` means the all-day band (or, with `due === null`, the undated pile); a numeric `timeMinutes` means the clock. */
function effectiveChipPlacement(wire: MineCalendarChipWire, override: ChipOverride | undefined): { due: string | null; timeMinutes: number | null; minutes: number } {
  const due = override?.due !== undefined ? override.due : wire.due;
  const timeMinutes = override?.time !== undefined ? override.time : minutesOf(wire.time ?? null);
  const layoutMinutes = hasAgendaLayout(wire) ? wire.endMinutes - wire.startMinutes : (wire.minutes ?? DEFAULT_MINUTES);
  const minutes = override?.minutes !== undefined ? override.minutes : layoutMinutes;

  return { due, timeMinutes, minutes };
}

/** `Y-m-d` → `d/m/Y` — `MineCalendarGrid.tsx`'s own `ymdToDmy()`, restated (that one is private to its own file; the same small, disclosed duplication `agendaCalc.ts`'s own top docblock already accepts for pure string arithmetic this size). */
function ymdToDmy(ymd: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
}

function mapOpenRun(run: MineOpenRun | null): OpenRun | null {
  if (run === null) return null;

  return {
    taskId: run.task_id,
    startedAt: run.started_at,
    elapsedSeconds: run.elapsed_seconds,
    title: run.title,
    elapsedSaid: run.elapsed_said,
    canStop: run.can_stop,
    canDiscard: run.can_discard,
    unattended: run.unattended,
    proposedMinutes: run.proposed_minutes,
    paused: run.paused,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// The host.
// ─────────────────────────────────────────────────────────────────────────

export function AgendaHost(props: AgendaHostProps): React.ReactElement {
  const tokens = useTokens();
  const { page, icon } = props;
  const agendaWords = mineAgendaWords(page.calendarChrome.agenda);
  const mode = page.calendar.mode === 'days' ? 'days' : 'day';
  const inertiaPage = usePage();
  // `reader.region` — plan §5. `clock` labels the hour gutter; `weekStart`
  // is only for the Arrange panel's own mini month (step 4), which draws a
  // real month grid even here.
  const region = (inertiaPage.props as unknown as { reader?: { region?: { weekStart: number; clock: '24h' | '12h' } } })
    .reader?.region;
  const clock = region?.clock ?? '24h';
  const firstDay = region?.weekStart ?? 1;

  const [containerNode, setContainerNode] = useState<HTMLElement | null>(null);
  const [navHeight, setNavHeight] = useState(0);

  useEffect(() => {
    setContainerNode(document.getElementById(SCOPE_ID));
  }, []);

  const [viewToolSlot, setViewToolSlot] = useState<Element | null>(null);

  useEffect(() => {
    setViewToolSlot(document.querySelector('[data-mine-view-tool-slot]'));
  }, []);

  // Review #5 — see `CalendarHost.tsx`'s `closeOutsideArrangeFunnel`, reused
  // rather than restated: it reads only global `document` markers, nothing
  // specific to either host.
  useEffect(() => {
    function onDocumentPointerDown(event: PointerEvent): void {
      closeOutsideArrangeFunnel(event.target);
    }

    document.addEventListener('pointerdown', onDocumentPointerDown);

    return () => document.removeEventListener('pointerdown', onDocumentPointerDown);
  }, []);

  const { redraw, pendingIds, markPending } = useMineCalendarShell({ fetchMoreOnly: page.fetchMoreOnly });

  // ⚠️ STEP 8 — DAY/DAYS ARE A SIDEWAYS STRIP OF PAGES AT EVERY WIDTH
  // (calendar-scroll plan, C): `CalendarHost.tsx`'s week store, one page per
  // window (a `span`-day run, or one day), 5 panes, snapping per COLUMN (§7 S).
  // The URL and the chrome follow the page holding the first visible column.
  const pageOnly = page.calendarPageOnly;
  const resetKey = JSON.stringify([mode, page.calendar.span, page.url, page.scope, page.sort, page.filters, page.workspaceLens]);
  const store = useCalendarPages<CalendarPageProps>({
    seed: page,
    resetKey,
    enabled: pageOnly !== undefined,
    strip: true,
    step: (from, direction, signal) => {
      const nav = from.props.calendarChrome.nav;
      const href = direction === 0 ? from.href : direction === 1 ? nav.next.href : nav.previous.href;

      return fetchCalendarPage(href, pageOnly ?? [], inertiaPage.version, signal).then((props) => (props === null ? null : { href, props }));
    },
    onVisibleHref: (url) => router.replace({ url, preserveState: true, preserveScroll: true }),
  });
  const visible = store.visible.props;
  // `here` is the page; Today stays live while today's column is off screen.
  const todayKey = (page.calendar.now ?? page.readerNow).slice(0, 10);
  const [todayOff, setTodayOff] = useState(false);
  const chrome = { ...visible.calendarChrome, nav: { ...visible.calendarChrome.nav, here: visible.calendarChrome.nav.here && !todayOff } };
  // `people`/`spaces`/`overdue`, unioned over every mounted page.
  const merged = useMemo(() => mergeCalendarPages(store.pages, () => []), [store.pages]);

  // ⚠️ STEP 4 — THIS READER'S OWN ARRANGE, LIFTED AND POSTED. See
  // `CalendarHost.tsx`'s identical block for the full reasoning; restated
  // here rather than shared, the same "two hosts, no shared file this batch
  // owns to hold one copy" precedent `arrangeVocabulary`/`hoistArrangeMenu`
  // already keep. `space` is omitted from the POST on a space's own
  // days/day window for the same reason `CalendarHost.tsx` omits it there —
  // "All lists" is a `/mine`-only concept.
  const [arrange, setArrangeState] = useState<MineArrangeFilter>(() => ({
    due: page.arrange.due,
    group: page.arrange.group,
    space: page.arrange.space,
    hierarchy: page.arrange.hierarchy,
    hideCompleted: page.arrange.hideCompleted ?? false,
  }));

  const onSpacePage = page.url.startsWith('/spaces/');

  function postArrange(next: MineArrangeFilter, open: boolean | null): Promise<WriteResult> {
    const body: Json = { open, due: next.due, group: next.group, hierarchy: next.hierarchy, hideCompleted: next.hideCompleted ?? false };

    if (!onSpacePage) body.space = next.space;

    return post('/preferences/calendar/arrange', body);
  }

  // ⚠️ REVIEW #2/#3/#6 — see `CalendarHost.tsx`'s identical block for the
  // full reasoning: idle, a call posts immediately (unchanged); busy, it
  // chains onto whatever is already in flight, so the writes reach the
  // server in the order they were made. `arrangeOpen.storedOpen` (what was
  // actually persisted, never the merely-measured `open`) rides on the
  // filter's own POST.
  const arrangePostChain = useRef<Promise<void> | null>(null);

  function queueArrangePost(next: MineArrangeFilter, open: boolean | null): Promise<WriteResult> {
    const request: Promise<WriteResult> =
      arrangePostChain.current === null ? postArrange(next, open) : arrangePostChain.current.then(() => postArrange(next, open));

    const settled = request.then(
      () => undefined,
      () => undefined
    );

    arrangePostChain.current = settled;
    void settled.then(() => {
      if (arrangePostChain.current === settled) arrangePostChain.current = null;
    });

    return request;
  }

  const arrangeOpen = useMineArrangeOpen(SCOPE_ID, page.arrange.open, (nextOpen) => {
    void queueArrangePost(arrange, nextOpen);
  });

  function onArrangeChange(next: MineArrangeFilter): void {
    const askedOverdueBefore = arrange.due.includes('overdue');

    setArrangeState(next);

    const posted = queueArrangePost(next, arrangeOpen.storedOpen);

    // Review #2 — after the POST resolves, never alongside it; see
    // `CalendarHost.tsx`'s identical block.
    if (askedOverdueBefore !== next.due.includes('overdue')) {
      void posted.then(() => redraw());
    }
  }

  // Decision G, step 9 — a pinch past the last hour rung steps week ↔ days ↔ day.
  const zoom = useMineAgendaZoom({
    onPastEnd: (direction, event) =>
      mineCalendarZoom(direction, event, {
        mode,
        span: page.calendar.span,
        anchor: () => leftmostDay() ?? visible.calendar.anchor.slice(0, 10),
        onZoom: (to, query) => switchCalendarMode(to, mineCalendarHref(page.url, query)),
      }),
  });

  /** The strip's leftmost visible column — the first whose left edge is at or past the ruler. */
  function leftmostDay(): string | null {
    const strip = document.querySelector<HTMLElement>(`#${SCOPE_ID} [data-mine-cal-strip]`);
    const edge = strip === null ? 0 : strip.getBoundingClientRect().left + zoom.gutterPx - 1;
    const canvas = strip === null ? undefined : Array.from(strip.querySelectorAll('[data-mine-agenda-canvas]')).find((node) => node.getBoundingClientRect().left >= edge);

    return canvas?.getAttribute('data-mine-agenda-canvas') ?? null;
  }
  const textScale = useRootTextScale();

  // ⚠️ `useMineAgendaNow` IS CALLED FURTHER DOWN, AFTER SEAM 3 — see its own
  // call site. The reveal has no such constraint: it fires on `load` plus a
  // frame, long after every effect on this commit. Its root is the pane on
  // screen — today's when the reader is on it — never a pane off to the side.
  const visibleKey = useRef(store.visible.key);

  visibleKey.current = store.visible.key;
  const revealed = useMineAgendaReveal(zoom.hourHeightPx, () => document.querySelector(`#${SCOPE_ID} [data-mine-cal-page="${visibleKey.current}"]`));

  // ── The window, normalised — `MineDayAgenda`/`MineDaysAgenda` share every
  // field but the column shape; `columns` folds each page's single day or N
  // days into one list, in page order. Hours and the working window are the
  // reader's (the same on every page); counts add up; ONE fold spans the
  // strip, open when any page's is (step 8).
  const pageColumns = (props: CalendarPageProps) =>
    mode === 'day'
      ? props.agenda === null || props.agenda === undefined
        ? []
        : [{ key: props.calendar.gridStart.slice(0, 10), isToday: props.agenda.isToday, allDay: props.agenda.allDay, timed: props.agenda.timed, count: props.agenda.count }]
      : (props.daysAgenda?.days ?? []).map((column) => ({ key: column.key, isToday: column.isToday, allDay: column.allDay, timed: column.timed, count: column.count }));
  const paneColumns = store.pages.map((one) => ({ key: one.key, columns: pageColumns(one.props) }));
  const windows = store.pages.map((one) => (mode === 'day' ? one.props.agenda : one.props.daysAgenda) ?? null);
  const shown = (mode === 'day' ? visible.agenda : visible.daysAgenda) ?? null;
  const sum = (count: (one: NonNullable<(typeof windows)[number]>) => number): number => windows.reduce((total, one) => total + (one === null ? 0 : count(one)), 0);

  const agendaWindow = {
    hours: shown?.hours ?? [],
    earlyOpen: windows.some((one) => one?.earlyOpen === true),
    lateOpen: windows.some((one) => one?.lateOpen === true),
    earlyCount: sum((one) => one.earlyCount),
    lateCount: sum((one) => one.lateCount),
    earlyMinutes: shown?.earlyMinutes ?? 0,
    lateMinutes: shown?.lateMinutes ?? DAY_MINUTES,
    nowMinutes: shown?.nowMinutes ?? 0,
    columns: paneColumns.flatMap((pane) => pane.columns),
  };

  // ── Fold state — the wire's own answer, until the reader presses the fold;
  // their choice then holds across every page and redraw until the store
  // resets (mode, span, filters). A band holding work is always open: a fold
  // never hides work.
  const [earlyChoice, setEarlyChoice] = useState<boolean | null>(null);
  const [lateChoice, setLateChoice] = useState<boolean | null>(null);
  const [foldKey, setFoldKey] = useState(resetKey);

  if (foldKey !== resetKey) {
    setFoldKey(resetKey);
    setEarlyChoice(null);
    setLateChoice(null);
  }

  // Once content opens a band it stays open for the view (a latch): pages
  // load and evict on both sides, and a fold that followed them would move
  // every row under the reader. The count shown is the visible page's.
  const earlyByContent = agendaWindow.earlyCount > 0 || (earlyChoice === null && agendaWindow.earlyOpen);
  const lateByContent = agendaWindow.lateCount > 0 || (lateChoice === null && agendaWindow.lateOpen);

  if (earlyByContent && earlyChoice !== true) setEarlyChoice(true);
  if (lateByContent && lateChoice !== true) setLateChoice(true);

  const earlyOpen = earlyByContent || earlyChoice === true;
  const lateOpen = lateByContent || lateChoice === true;
  // ⚠️ WHAT THE READER IS LOOKING AT HOLDS STILL while pages land and evict:
  // a latch opening the early hours, or a taller all-day band from a
  // neighbour, would push every row down. The ruler's first open hour is the
  // anchor (a canvas's folded gridlines keep their 1px border; the blocks and
  // the now-line are placed, like the ruler, as if they were 0); when its place in the content moves and the reader did not
  // move it (a fold press — its transition marker —, a zoom step, a drag), the
  // pane scrolls by as much, before the paint: on this host's commits, and on
  // a resize no commit of its own caused (a band measuring itself).
  const anchorWas = useRef<{ at: number; hourPx: number } | null>(null);
  const holdStill = useRef<() => void>(() => undefined);

  holdStill.current = () => {
    const was = anchorWas.current;
    const scope = document.getElementById(SCOPE_ID);
    const pane = document.querySelector<HTMLElement>(MINE_AGENDA_PANE_SELECTOR);
    const firstOpen = Math.max(0, agendaWindow.hours.findIndex((hour) => hour.band === 'open'));
    const row = scope?.querySelector(`[data-mine-agenda-ruler-pin] [data-mine-agenda-hour="${firstOpen}"]`) ?? null;
    // From the scope's top: only what moves inside this screen counts.
    const at = scope === null || row === null ? null : row.getBoundingClientRect().top - scope.getBoundingClientRect().top;

    anchorWas.current = at === null ? null : { at, hourPx: zoom.hourHeightPx };

    // Before the reveal has run, it places the grid itself (it bails once scrolled).
    if (at === null || was === null || !revealed.current || was.hourPx !== zoom.hourHeightPx || Math.abs(at - was.at) < 0.5) return;
    if (scope?.hasAttribute('data-mine-agenda-folding') === true || document.body.classList.contains('tasks-dragging')) return;

    if (pane !== null) pane.scrollTop += at - was.at;
    else window.scrollBy(0, at - was.at);
  };

  useLayoutEffect(() => holdStill.current());
  useEffect(() => {
    if (containerNode === null || typeof ResizeObserver === 'undefined') return undefined;

    const observer = new ResizeObserver(() => holdStill.current());

    observer.observe(containerNode);
    containerNode.querySelectorAll('[data-mine-agenda-head-strip], [data-mine-cal-strip]').forEach((node) => observer.observe(node));

    return () => observer.disconnect();
  }, [containerNode]);

  // `windowStart`/`windowEnd` — `DayAgenda::from()`'s own `windowStart = earlyOpen
  // ? 0 : earlyMinutes` formula, restated client-side because folding here is
  // purely local state the server never sees again. `windowEnd` has no wire
  // equivalent at all (contract §0: "vanilla keeps the END as a CLASS" — a
  // batch Z addition), so it is symmetric with `windowStart` by construction,
  // never a separate flag.
  const windowStart = earlyOpen ? 0 : agendaWindow.earlyMinutes;
  const windowEnd = lateOpen ? DAY_MINUTES : agendaWindow.lateMinutes;

  /** Reveal occupied hours during a resize, matching vanilla's unfoldFor(). */
  function unfoldFor(start: number, minutes: number): void {
    if (start < agendaWindow.earlyMinutes) setEarlyChoice(true);
    if (start + minutes - 1 >= agendaWindow.lateMinutes) setLateChoice(true);
  }

  // ── Drag/create overlays — reset the moment fresh wire data actually
  // lands (the STORE's applied seed: a `router.replace` re-renders with new
  // props and no new data, and a redraw mid-drag waits for the drop),
  // `CalendarHost.tsx`'s own `chipDueOverride`/`spanOverride` rule restated
  // for two id spaces instead of one.
  const [chipOverride, setChipOverride] = useState<ReadonlyMap<number, ChipOverride>>(() => new Map());
  const [blockOverride, setBlockOverride] = useState<ReadonlyMap<number, BlockOverride>>(() => new Map());
  const [pendingBlockIds, setPendingBlockIds] = useState<ReadonlySet<number>>(() => new Set());
  const [lastSeed, setLastSeed] = useState(store.seed);

  // The overrides a landed seed answered, cleared once the page holding
  // their day (either end of a move) is fresh: a redraw reloads only the URL's
  // page, and columns snap, so a write can land on its neighbour — stale until
  // its refetch, and it would paint the old slot. (Work moved into a closed
  // band opens it through the fold's latch.)
  const [settling, setSettling] = useState<{ chips: ReadonlyMap<number, ChipOverride>; blocks: ReadonlyMap<number, BlockOverride> } | null>(null);

  if (lastSeed !== store.seed) {
    setLastSeed(store.seed);
    setSettling({ chips: chipOverride, blocks: blockOverride });
  }

  useLayoutEffect(() => {
    if (settling === null) return;

    const staleDays = new Set<string>();
    const staleIds = new Set<string>();

    for (const one of store.pages.filter((candidate) => candidate.stale)) {
      for (const column of pageColumns(one.props)) {
        staleDays.add(column.key);
        for (const wire of [...column.allDay, ...column.timed]) staleIds.add(typeof wire.block_id === 'number' ? `block-${wire.block_id}` : `task-${wire.id}`);
      }
    }

    let held = false;
    const settle = <V,>(map: ReadonlyMap<number, V>, answered: ReadonlyMap<number, V>, kind: string, day: (value: V) => unknown, set: (next: ReadonlyMap<number, V>) => void): void => {
      const next = new Map(map);

      answered.forEach((value, id) => {
        // Touched since (a new drag) is not this seed's to clear.
        if (map.get(id) !== value) return;
        if (staleIds.has(`${kind}-${id}`) || staleDays.has(day(value) as string)) held = true;
        else next.delete(id);
      });

      if (next.size !== map.size) set(next);
    };

    settle(chipOverride, settling.chips, 'task', (value) => value.due, setChipOverride);
    settle(blockOverride, settling.blocks, 'block', (value) => value.day, setBlockOverride);
    if (!held) setSettling(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settling, store.pages]);

  function markBlockPending(blockId: number): void {
    setPendingBlockIds((was) => {
      if (was.has(blockId)) return was;

      const next = new Set(was);

      next.add(blockId);

      return next;
    });
  }

  const rowMenu = useMineRowMenu(() => redraw());

  // ⚠️ THE BAND'S OWN COMPOSER — see this file's own top docblock. A SECOND,
  // separate state machine from `compose` below on purpose: they answer two
  // different questions (`bandCreate` makes an ALL-DAY task on a date;
  // `compose` makes a timed task or a block at a minute) and Blade keeps them
  // in two different modules for the same reason.
  const bandCreate = useMineCalendarCreate({
    onCreated: () => redraw(),
    pageSpaceId: page.rememberSpaceId,
    // The chip's default is what an untouched chip files to — the one value the fields and the create read.
    defaultSpaceId: () => (onSpacePage ? null : bandSpaces[0]?.id ?? null),
  });

  const compose = useMineAgendaCompose({
    pageSpaceId: page.rememberSpaceId,
    defaultSpaceId: () => (onSpacePage ? null : quickSpaces[0]?.id ?? null),
    newTaskMinutes: page.newTaskMinutes,
    timeBlocks: page.timeBlocks,
    getComposeWindow: () => ({ windowStart, windowEnd }),
    revealSlot: (day, start, minutes) => revealAgendaSlot(day, start, minutes, windowStart, zoom.hourHeightPx),
    onTaskCreated: () => redraw(),
    onBlockCreated: () => redraw(),
  });

  // A space page fixes where a task lands; only /mine lets the popover pick.
  const quickSpaces = useQuickCreateSpaces(compose.draft !== null && !onSpacePage);
  const bandSpaces = useQuickCreateSpaces(bandCreate.draft !== null && !onSpacePage);
  // The `+` menu's fields, of the space the chip names (the page's own where the chip is absent).
  const quickFields = useQuickCreateFields({ open: compose.draft !== null, picked: compose.draft?.spaceId ?? null, spaces: onSpacePage ? null : quickSpaces, pageSpaceId: page.rememberSpaceId, extras: compose.draft?.extras, onChange: compose.onChangeExtras });
  const bandFields = useQuickCreateFields({ open: bandCreate.draft !== null, picked: bandCreate.draft?.spaceId ?? null, spaces: onSpacePage ? null : bandSpaces, pageSpaceId: page.rememberSpaceId, extras: bandCreate.draft?.extras, onChange: bandCreate.onChangeExtras });

  const detailChoices = detailFieldChoices(chrome.details.choices, page.fields);
  const detailKeys = detailChoices.map(choice => choice.key);
  const detailsToggle = useMineCalendarDetailsToggle({
    mode,
    span: page.calendar.span,
    detailChoices: detailKeys,
    details: expandFieldDetails(page.details, detailKeys),
    scopeSelector: SCOPE_SELECTOR,
  });

  // ⚠️ SAVE FOR EVERYONE — decision C, step 1, `CalendarHost.tsx`'s own
  // identical wiring. `chrome.details.everyone` is already `null`
  // server-side unless `canSetDefault`.
  const detailsEveryone = useMineDetailsEveryone({
    endpoint: '/preferences/calendar/default',
    buildBody: () => mineCalendarDetailsPayload(mode, page.calendar.span, detailsToggle.wanted()),
    everyone: chrome.details.everyone,
  });

  // ⚠️ `isOn` — decision D, `CalendarHost.tsx`'s own identical rule: lit when
  // ANY offered detail is currently shown, against the calendar's `[]`
  // fallback.
  const detailsIsOn = detailChoices.some((choice) => detailsToggle.isChecked(choice.key));

  // ⚠️ THE SERVER'S "TODAY", NOT THE DEVICE'S, AND IT IS ALREADY ON THE WIRE.
  // `App\Contracts\HostClock` measures a person's day in their ACCOUNT's
  // timezone; `DayAgenda`/`MineWire` put the answer on every column as
  // `isToday`, computed there. `mineAgendaPlanFor` used to decide "is the day
  // I am planning on today?" by comparing the column against
  // `new Date()` — the machine's date, which disagrees for a reader whose
  // laptop is in another zone and for anybody at all between the two
  // midnights. `null` when today is not drawn at all, which in a `days`
  // window is an ordinary Tuesday-to-Thursday view of next week.
  const todayYmd = agendaWindow.columns.find((column) => column.isToday)?.key ?? null;

  // ── §6 "Plan time…" — register this screen's own `planFor` with
  // `web/planFor.ts` for as long as it is mounted, and declare `plan` in
  // `data-menu-offers` only once that has happened.
  //
  // ⚠️ NO LOADER, AND THAT IS THE POINT. This effect used to `import(
  // '../../drawer')`, await `loadDrawer()`'s fourteen dynamic imports and then
  // install `planFor` onto `window.TasksAgenda` — but ONLY if that object
  // existed, which it did solely because `resources/js/app/agenda.js` was #9 of
  // that list and assigned it. Delete that script and the row would have gone
  // quiet with no test saying so. The registry is linked by the bundler, so
  // there is nothing to wait for and nothing to find.
  //
  // ⚠️ THE GATE IS KEPT, AND IT NOW GUARDS A REAL ORDERING. `planForReady` is
  // set in the same effect that registers, so the token can only ever appear
  // AFTER the function is answerable — never the other way round, which is the
  // arrangement that produced "A time block cannot cross midnight" on a press
  // nowhere near midnight. `web/menu/row.ts` reads the registry at PRESS time,
  // so a row drawn in the render before this effect is simply not offered
  // rather than offered-and-wrong.
  const [planForReady, setPlanForReady] = useState(false);

  useEffect(() => {
    // Two arguments, as `agenda.js:2411`'s own `planFor(element, minutes)`
    // took — the second is ignored unless positive.
    const forget = setAgendaPlanFor((on, stated) => mineAgendaPlanFor(on, { newTaskMinutes: page.newTaskMinutes, todayYmd }, stated));

    setPlanForReady(true);

    return () => {
      forget();
      setPlanForReady(false);
    };
  }, [page.newTaskMinutes, todayYmd]);

  // ⚠️ SEAM 3 — `data-window-start`/`data-window-end` on every canvas,
  // numeric minutes, kept current with fold state. `useMineAgendaNow()`
  // reads these DIRECTLY off the DOM (it is deliberately not React state —
  // that file's own top docblock) and defaults to `0`/`1440` when either is
  // absent, which is what makes the now-line believe it is always on-grid
  // under a closed late fold if nobody writes these. `MineAgendaGrid.tsx`
  // (batch T, not this batch's to edit) renders the canvas with no such
  // attributes at all (verified: `dataSet={{ mineAgendaCanvas: column.key }}`
  // alone) — closed here, imperatively, the same DOM-write pattern
  // `CalendarHost.tsx`'s own `redrawScope()` already uses for a fact Tier A
  // has no prop for. Runs after every render (no dependency array) so a
  // column added/removed by a redraw is never missed.
  //
  // ⚠️ A LAYOUT EFFECT, NOT A PASSIVE ONE — the same correction `/plan`'s own
  // `ClockHost.tsx` needed (a reader saw the line 768px below the grid there).
  // `useMineAgendaNow()`'s corrector is itself a `useLayoutEffect` (its own
  // fix review R6), and EVERY layout effect runs before EVERY passive one on
  // the same commit — so as a passive effect this wrote the window one whole
  // painted frame after the first tick had already fallen back to `0`/`1440`
  // and put the line at midnight's offset. Declaration order only settles the
  // two once both are in the same phase.
  useLayoutEffect(() => {
    const scope = document.getElementById(SCOPE_ID);

    if (scope === null) return;

    scope.querySelectorAll(CANVAS_SELECTOR).forEach((canvas) => {
      canvas.setAttribute('data-window-start', String(windowStart));
      canvas.setAttribute('data-window-end', String(windowEnd));
    });
  });

  // ⚠️ THE NOW-LINE TICKER, AND IT IS DECLARED HERE RATHER THAN BESIDE
  // `useMineAgendaZoom` ABOVE — seams review #1. The ticker reads
  // `data-window-start` off each canvas to place the line, and effects run in
  // DECLARATION order within a component: called above seam 3, its very first
  // tick would find a canvas with no window attributes at all, fall back to
  // `0`/`1440` and place the line at midnight's offset until the next minute
  // boundary. `hourHeightPx` is passed because Tier A's inline `top` beats
  // every stylesheet, so the hook has to write pixels — see
  // `useMineAgendaNow.ts`'s own top docblock.
  useMineAgendaNow(zoom.hourHeightPx);

  // ⚠️ SEAM 5 — `data-mine-agenda-folding`, transient, on the scope, for the
  // 260ms `app.css:1896-1915` fold-roll transition. Set on a real toggle,
  // cleared after `FOLD_MS`, AND on unmount — left on, every frame of every
  // drag afterwards smears across 260ms, which is the one failure mode this
  // marker exists to prevent. A `ref`-held timeout id, not React state: the
  // clear is a DOM write with no render of its own to cause.
  const foldTimeoutRef = useRef<number | null>(null);

  function triggerFoldingTransition(): void {
    const scope = document.getElementById(SCOPE_ID);

    if (scope === null) return;

    if (foldTimeoutRef.current !== null) {
      window.clearTimeout(foldTimeoutRef.current);
    }

    scope.setAttribute('data-mine-agenda-folding', '');
    foldTimeoutRef.current = window.setTimeout(() => {
      foldTimeoutRef.current = null;
      scope.removeAttribute('data-mine-agenda-folding');
    }, FOLD_MS);
  }

  // ⚠️ `containerNode` ITSELF, NEVER A FRESH `document.getElementById()` —
  // the bug this batch's own report names. React tears passive effects down
  // AFTER it has already detached the unmounting subtree from `document`, so
  // re-querying by id at cleanup time finds nothing and silently no-ops,
  // leaving the attribute on the (now-detached, but still real) element
  // forever — proven with a fake-timer test that unmounts mid-transition.
  // `containerNode` is a direct reference captured at mount, valid whether or
  // not the node is still attached, so `removeAttribute` on it always reaches
  // the real element. Depends on `[containerNode]` rather than `[]` because
  // it starts `null` and is corrected by the sibling mount effect above —
  // harmless churn (the `null` instance's own cleanup is a no-op), never a
  // second real cleanup registered.
  useEffect(
    () => () => {
      if (foldTimeoutRef.current !== null) {
        window.clearTimeout(foldTimeoutRef.current);
      }

      containerNode?.removeAttribute('data-mine-agenda-folding');
    },
    [containerNode]
  );

  // ⚠️ STEP 8 — THE HEAD FOLLOWS THE BODY SIDEWAYS: one line, on every
  // `scroll` of the body's strip (a swipe, a snap, `‹ ›`, a flip mid-drag, a
  // prepend's shift), and once per commit (a page landed, a zoom step).
  const headWas = useRef(0);
  const wheelQuiet = useRef(0);

  useLayoutEffect(() => {
    const strip = document.querySelector<HTMLElement>(`#${SCOPE_ID} [data-mine-cal-strip]`);
    const head = document.querySelector<HTMLElement>(`#${SCOPE_ID} [data-mine-agenda-head-strip]`);

    if (strip === null || head === null) return undefined;

    // Both ways (a focus inside the head scrolls it) — but only a value the
    // head did not get from here: its `scroll` lands a frame late, and writing
    // that stale value back would stop a smooth turn of the body. A sideways
    // wheel over the head turns the body with its snap off, then lets it snap
    // (the timer outlives this effect, which re-runs on every commit).
    const mirror = (): void => {
      head.scrollLeft = strip.scrollLeft;
      headWas.current = head.scrollLeft;
      // Today stays live while today's column is off screen, even on its page.
      const today = strip.querySelector(`[data-mine-agenda-canvas="${todayKey}"]`)?.getBoundingClientRect();
      const box = strip.getBoundingClientRect();

      setTodayOff(today !== undefined && box.width > 0 && (today.left < box.left + zoom.gutterPx - 1 || today.right > box.right + 1));
    };
    const back = (): void => {
      if (Math.abs(head.scrollLeft - headWas.current) > 1) strip.scrollLeft = head.scrollLeft;
    };
    const wheel = (event: WheelEvent): void => {
      if (event.deltaX === 0) return;

      strip.style.scrollSnapType = 'none';
      strip.scrollLeft += event.deltaX;
      window.clearTimeout(wheelQuiet.current);
      wheelQuiet.current = window.setTimeout(() => strip.style.removeProperty('scroll-snap-type'), 150);
    };

    mirror();
    strip.addEventListener('scroll', mirror, { passive: true });
    head.addEventListener('scroll', back, { passive: true });
    head.addEventListener('wheel', wheel, { passive: true });

    return () => {
      strip.removeEventListener('scroll', mirror);
      head.removeEventListener('scroll', back);
      head.removeEventListener('wheel', wheel);
    };
  });

  /** `agenda.js:1633-1635`'s own rule, restated: "a band holding work cannot be folded closed." Guarded here too (not only via `Pressable`'s own `disabled`), so a press that somehow reaches this function while disabled is a no-op rather than a spurious 260ms marker with no real state change behind it. */
  function toggleEarly(): void {
    if (agendaWindow.earlyCount > 0 && earlyOpen) return;

    triggerFoldingTransition();
    setEarlyChoice(!earlyOpen);
  }

  function toggleLate(): void {
    if (agendaWindow.lateCount > 0 && lateOpen) return;

    triggerFoldingTransition();
    setLateChoice(!lateOpen);
  }

  // ── Drag engine — kept fresh every render (no dependency array), exactly
  // `CalendarHost.tsx`'s own established reason: handlers must see the
  // LATEST override setters and `redraw`, including across the many renders
  // a single drag itself causes.
  useEffect(() => {
    if (containerNode === null) return;

    const handlers: MineAgendaDragHandlers = {
      onBlockMoving: (blockId, live) => {
        setBlockOverride((was) => {
          const next = new Map(was);

          if (live === null) next.delete(blockId);
          else next.set(blockId, { day: live.day, start: live.start, minutes: live.minutes });

          return next;
        });
      },
      onBlockMoved: () => redraw(),
      onBlockMoveQueued: (blockId) => markBlockPending(blockId),
      onBlockMoveRefused: (blockId, original) => {
        setBlockOverride((was) => new Map(was).set(blockId, { day: original.day, start: original.start, minutes: original.minutes }));
      },

      onBlockResizing: (blockId, live) => {
        if (live !== null) unfoldFor(live.start, live.minutes);
        setBlockOverride((was) => {
          const next = new Map(was);

          if (live === null) next.delete(blockId);
          else next.set(blockId, { ...next.get(blockId), start: live.start, minutes: live.minutes });

          return next;
        });
      },
      onBlockResized: () => redraw(),
      onBlockResizeQueued: (blockId) => markBlockPending(blockId),
      onBlockResizeRefused: (blockId, original) => {
        setBlockOverride((was) => new Map(was).set(blockId, { ...was.get(blockId), start: original.start, minutes: original.minutes }));
      },

      onChipMoving: (taskId, live) => {
        setChipOverride((was) => {
          const next = new Map(was);

          if (live === null) next.delete(taskId);
          else next.set(taskId, { due: live.due, time: live.time });

          return next;
        });
      },
      onChipScheduled: () => redraw(),
      onChipScheduleQueued: (taskId) => markPending(taskId),
      onChipScheduleRefused: (taskId, original) => {
        setChipOverride((was) => new Map(was).set(taskId, { due: original.due, time: original.time }));
      },

      onChipResizing: (taskId, live) => {
        if (live !== null) unfoldFor(live.start, live.minutes);
        setChipOverride((was) => {
          const next = new Map(was);

          if (live === null) next.delete(taskId);
          else next.set(taskId, { ...next.get(taskId), time: live.start, minutes: live.minutes });

          return next;
        });
      },
      onChipResized: () => redraw(),
      onChipResizeQueued: (taskId) => markPending(taskId),
      onChipResizeRefused: (taskId, original) => {
        setChipOverride((was) => new Map(was).set(taskId, { ...was.get(taskId), time: original.start, minutes: original.minutes }));
      },
    };

    void armMineAgendaDrag(containerNode, handlers);
  });

  // ⚠️ SEAM 6 — the drag engine's own teardown, called on unmount (or a
  // container swap) via the SEPARATE, dependency-scoped effect
  // `CalendarHost.tsx`'s own span-drag teardown already established the
  // reason for: the arm effect above has no dependency array (handlers must
  // stay fresh every render) so returning ITS OWN cleanup would disarm the
  // engine after every render, including the ones a live gesture itself
  // causes. `armMineAgendaDrag()`'s own `document`-level `pointerup`/
  // `pointercancel` binding is permanent per arm call — skipping this leaks
  // two listeners' worth of engine state per mount.
  useEffect(() => {
    if (containerNode === null) return undefined;

    return () => disarmMineAgendaDrag(containerNode);
  }, [containerNode]);

  // ── Bare-grid press (open the composer) and hover (the ghost preview) —
  // neither `MineAgendaGrid` nor any Tier A file exposes a canvas-level press
  // prop (contract's §4 shape list names no such thing), so this file binds
  // real listeners on the scope root, exactly the imperative-DOM discipline
  // `agendaDrag.ts` itself uses one level up. Safe alongside that engine: its
  // own `pointerdown` returns with no `preventDefault()` the moment it finds
  // no draggable chip under the press (`agendaDrag.ts:1163-1165`), so the
  // `click` this effect listens for still fires normally, and its own
  // `pointermove` is a no-op whenever no gesture is held — the two engines
  // read the same events without either needing to know the other exists.
  useAgendaGridPress(containerNode, page.canEdit, zoom.hourHeightPx, windowStart, windowEnd, compose, bandCreate.openComposer);

  // ── The composer/ghost's own portal target — the specific day's canvas
  // DOM node, re-resolved whenever the open composer/ghost moves to a
  // different column. `createPortal` needs a real node, which cannot exist
  // before `MineAgendaGrid`'s own first commit — the same reason
  // `containerNode`/`viewToolSlot` above are `useEffect`-resolved state
  // rather than read straight off `document` during render.
  const [composerNode, setComposerNode] = useState<Element | null>(null);
  const [ghostNode, setGhostNode] = useState<Element | null>(null);

  useEffect(() => {
    if (compose.draft === null) {
      setComposerNode(null);

      return;
    }

    setComposerNode(document.querySelector(`[data-mine-agenda-canvas="${compose.draft.day}"]`));
  }, [compose.draft?.day, compose.draft === null]);

  useEffect(() => {
    if (compose.ghost === null) {
      setGhostNode(null);

      return;
    }

    setGhostNode(document.querySelector(`[data-mine-agenda-canvas="${compose.ghost.day}"]`));
  }, [compose.ghost?.day, compose.ghost === null]);

  // The band composer's own portal target — `[data-mine-agenda-band="{day}"]`
  // is the node that DIRECTLY parents that day's chips (contract §0), the
  // exact twin of the `[data-allday-list]` `calendar-create.js:369` appends
  // its field to. Resolved the same `useEffect`-after-commit way as the two
  // above, and for the same reason: the node cannot exist during the render
  // that first asks for it.
  const [bandComposerNode, setBandComposerNode] = useState<Element | null>(null);

  useEffect(() => {
    if (bandCreate.draft === null) {
      setBandComposerNode(null);

      return;
    }

    setBandComposerNode(document.querySelector(`[data-mine-agenda-band="${bandCreate.draft.day}"]`));
  }, [bandCreate.draft?.day, bandCreate.draft === null]);

  // ─────────────────────────────────────────────────────────────────────
  // Chips — one flat pass, then a regroup. See this file's own top docblock.
  // ─────────────────────────────────────────────────────────────────────

  const chipVocabulary: MineCalendarChipVocabulary = {
    rowMenu: t('row_menu'),
    typeMilestone: t('type_milestone'),
    typeApproval: t('type_approval'),
    googleEvent: chrome.grid.googleEvent,
    timeBlock: t('time_block'),
    repeats: t('repeat'),
    timeBlockDone: t('time_block_done'),
    priorityUrgent: t('priority_urgent'),
    priorityHigh: t('priority_high'),
    priorityMedium: t('priority_medium'),
    priorityLow: t('priority_low'),
    durationUnitHour: t('duration_unit_hour'),
    durationUnitMinute: t('duration_unit_minute'),
  };

  // ⚠️ THE ARRANGE PANEL'S OWN WORDS — see `CalendarHost.tsx`'s identical
  // block, restated here for the reason that file's own duplicated
  // `attrsFromDataSet` already gives: two hosts, no shared file this batch
  // owns to hold one copy.
  const arrangeVocabulary = {
    arrangeTasks: t('arrange_tasks'),
    arrange: t('arrange'),
    list: t('arrange_list'),
    priority: t('arrange_priority'),
    allLists: t('arrange_all_lists'),
    noDate: t('arrange_no_date'),
    close: t('close_panel'),
    dropHint: chrome.grid.undatedDropHint,
    filter: t('arrange_filter'),
    overdue: t('arrange_overdue'),
    hideHierarchy: t('arrange_hide_hierarchy'),
    hideCompleted: t('arrange_hide_completed'),
  };

  // ⚠️ THE MINI MONTH (step 4) — see `CalendarHost.tsx`'s identical block,
  // memoised for the identical reason.
  // `monthAnchor` seeds off `page.calendar.anchor`, the window on screen
  // right now, whichever day/days span that is.
  const arrangeMonthCalcInstance = useMemo(
    () => buildArrangeMonthCalc(firstDay, page.readerNow.slice(0, 10)),
    [firstDay, page.readerNow]
  );
  const arrangeMonthAnchor = visible.calendar.anchor.slice(0, 10);

  function onPickArrangeDate(ymd: string): void {
    if (scrollToDay(ymd)) return;

    const href =
      mode === 'days'
        ? mineCalendarHref(page.url, `cal=days&day=${ymd}&span=${page.calendar.span}`)
        : mineCalendarHref(page.url, `cal=day&day=${ymd}`);

    router.visit(href, { preserveState: true });
  }

  const hoistArrangeMenu = useCallback(
    (node: React.ReactNode) => (
      <HoistedPanel>
        <div data-mine-floating>{node}</div>
      </HoistedPanel>
    ),
    []
  );

  /** A block's own press opens the task it names, when this reader can still see it — `chip.blockOpenUrl`, resolved by `resolveMineCalendarChip`'s stage-4b fix above. A bare block, or one whose task this reader has lost sight of, presses to nothing, matching `MineAgendaBlock.tsx`'s own "absent draws no cluster" discipline for the identical kind of missing route. */
  function onOpenBlock(blockId: string): void {
    const found = allWireChips.find((wire) => wire.type === 'time_block' && String(wire.block_id ?? '') === blockId);

    if (found?.open_url !== undefined && found.open_url !== null) {
      router.visit(found.open_url);
    }
  }

  function onOpenEvent(eventId: string): void {
    openEventDetail(eventId);
  }

  // Every chip on this response, whichever column/band/pile the wire put it
  // in — the flat list `effectiveChipPlacement()` reclassifies below.
  const allWireChips: MineCalendarChipWire[] = [];

  for (const column of agendaWindow.columns) {
    allWireChips.push(...column.allDay, ...column.timed);
  }

  allWireChips.push(...page.undated);

  // Task/event chips (never blocks) and blocks are two separate families
  // with two separate override maps, keyed once, ahead of the per-column
  // regroup below — see this file's own top docblock. Overdue chips are
  // folded in AFTER `drawnTaskIds` below (this base list is what that dedupe
  // itself reads) — see `flatTaskChips`'s own re-declaration further down.
  const flatTaskChipsBase = allWireChips.filter((wire) => !(wire.id === null && wire.type === 'time_block'));
  const flatBlocks = allWireChips.filter((wire): wire is MineAgendaTimedChipWire => wire.id === null && wire.type === 'time_block' && hasAgendaLayout(wire));

  /** Each block's own ORIGINAL column — needed once, ahead of the loop, both to fall back on when no override names a day and to know whether an override has actually MOVED it (in which case its own `lane`/`lanes` no longer apply — see this file's own top docblock on why lanes are never live-recomputed). */
  const blockOriginColumn = new Map<MineAgendaTimedChipWire, string>();

  for (const column of agendaWindow.columns) {
    for (const wire of column.timed) {
      if (wire.id === null && wire.type === 'time_block' && hasAgendaLayout(wire)) {
        blockOriginColumn.set(wire, column.key);
      }
    }
  }

  /**
   * ⚠️ D2 — THE AGENDA ASKS FOR THE BOARD NAME TOO. `resolveMineCalendarChip`
   * used to take this as an OPTIONAL fourth argument, and the three-argument
   * call this file used to make compiled perfectly while silently dropping
   * the fact: every chip on the clock, in the band and in the undated pile
   * read `11/09 · DA Dev Admin · Cotton · Medium` where Blade's reads
   * `… · Medium · ⊞ Personal task`. The optionality is what made it quiet, so
   * the argument is REQUIRED now (and, fix review R3, the runtime
   * `=== undefined` half of its guard is gone too — it throws rather than
   * answering `null`); all four call sites below pass it.
   *
   * Built once here for the same reason `CalendarHost.tsx` builds its own once
   * — `t('personal_task')` is a lookup per chip otherwise. See
   * `MineCalendarChipSpaceContext`'s docblock for the resolution rule.
   */
  const spaceContext: MineCalendarChipSpaceContext = {
    spaces: merged.spaces,
    home: page.space,
    personalLabel: t('personal_task'),
    here: onSpacePage ? page.rememberSpaceId : null,
  };

  // ⚠️ STEP 4 — SEE `CalendarHost.tsx`'s IDENTICAL BLOCK for the full
  // reasoning on both the `arrange.due` gate and the defensive dedupe.
  // "Drawn on the grid" here is every task chip this response placed on a
  // real day (`flatTaskChipsBase` minus the undated ones below) — the
  // day/days window's own twin of `byDate`/`barChips`. Computed off the
  // BASE list, never the overdue-widened one below: an overdue chip's own
  // wire `due` is always a real (past) date, which would otherwise mark it
  // "drawn" here regardless of whether the window it names is even on
  // screen.
  const drawnTaskIds = new Set(
    flatTaskChipsBase
      .filter((wire) => wire.id !== null && effectiveChipPlacement(wire, chipOverride.get(wire.id as number)).due !== null)
      .map((wire) => wire.id as number)
  );

  // The one filtered, deduped read of `page.overdue` — fed to BOTH
  // `flatTaskChips` below (so a chip dragged out of the Overdue block onto a
  // day is picked up by `columnDataFor()`'s own scan, review #1) and
  // `overdueChips` further down (so the SAME chip leaves the Overdue list the
  // moment that override lands).
  const overdueWire = arrange.due.includes('overdue')
    ? (merged.overdue ?? []).filter((wire) => wire.id === null || !drawnTaskIds.has(wire.id))
    : [];

  const flatTaskChips = [...flatTaskChipsBase, ...overdueWire];

  const undated: MineCalendarChipShape[] = flatTaskChips
    .filter((wire) => effectiveChipPlacement(wire, wire.id !== null ? chipOverride.get(wire.id) : undefined).due === null)
    .map((wire) => resolveMineCalendarChip(wire, merged.people, page.labels, spaceContext));

  // Review #1 — a chip the override has already moved leaves this list; see
  // `CalendarHost.tsx`'s identical comment.
  const overdueChips: MineCalendarChipShape[] = overdueWire
    .filter((wire) => wire.id === null || !chipOverride.has(wire.id))
    .map((wire) => resolveMineCalendarChip(wire, merged.people, page.labels, spaceContext));

  // ─────────────────────────────────────────────────────────────────────
  // ⚠️ SEAM 7 — THE THREE ATTRIBUTES A BLOCK CHIP NEEDS AND TIER A CANNOT
  // GIVE IT. Parity review #3 and #8, both measured: a right-click on a React
  // block opened NOTHING (Blade opens "Mark done | Space | Repeat… | Remove
  // ⌫"), and a repeating block's series was invisible to the menu that did
  // open.
  //
  //   `data-today-row` — `web/menu/row.ts:560-570`'s own `BLOCK_TARGETS` is
  //   `.tasks-calendar-item[data-block-id], .tasks-today-row[data-block-id],
  //   [data-today-row][data-block-id]`. A Tier A chip wears no `className` at
  //   all (`@piju/ui` exposes no route to one), so it matched none of the
  //   three and the document-level `contextmenu` listener walked past it.
  //   Home's Today card hit this EXACT wall and was fixed by adding the third,
  //   class-less spelling — which is why the right answer here is to wear that
  //   spelling rather than to add a fourth.
  //
  //   `data-block-recurrence` / `data-block-repeat` —
  //   `calendar-chip.blade.php:412-415`'s own pair, `props.ts:688-694`'s
  //   "the partial splits this in two and a port must keep the split", and
  //   `TodayRow.tsx:299-302`'s already-shipped React implementation of it.
  //   `web/menu/row.ts` reads both; `:4248` posts `block-recur-stop`
  //   to the RULE's id off the first, so without them "Repeat…" and "Stop
  //   repeating" cannot work even once the menu opens.
  //
  // ⚠️ WRITTEN IMPERATIVELY, NOT RENDERED — `MineCalendarChipShape`
  // (`MineCalendarChip.tsx`) declares no field for a recurrence and its
  // identity block emits neither attribute; that file is Tier A and not this
  // batch's. This is seam 3's own pattern (a fact Tier A has no prop for,
  // written onto the nodes it did render) and runs with no dependency array
  // for seam 3's own reason: a chip added or removed by a redraw is never
  // missed.
  // ─────────────────────────────────────────────────────────────────────
  const blockSeriesById = new Map<string, { recurrence: string; repeat: string }>();

  for (const wire of flatBlocks) {
    if (typeof wire.block_id !== 'number') continue;

    const rule = wire.recurrence ?? null;

    if (rule === null) continue;

    // `Arr::except($chip['recurrence'], 'id')` — the id becomes the OTHER
    // attribute, and the payload the editor opens on carries the shape alone.
    const { id, ...shape } = rule;

    blockSeriesById.set(String(wire.block_id), { recurrence: String(id), repeat: JSON.stringify(shape) });
  }

  useEffect(() => {
    const scope = document.getElementById(SCOPE_ID);

    if (scope === null) return;

    scope.querySelectorAll('[data-mine-cal-chip][data-block-id]').forEach((chip) => {
      chip.setAttribute('data-today-row', '');

      const series = blockSeriesById.get(chip.getAttribute('data-block-id') ?? '');

      if (series === undefined) {
        // A block that names no rule this reader can read carries NEITHER
        // attribute — Blade's own `@if`, and the failure case its comment
        // insists stays true ("a badge nobody can act on").
        chip.removeAttribute('data-block-recurrence');
        chip.removeAttribute('data-block-repeat');

        return;
      }

      chip.setAttribute('data-block-recurrence', series.recurrence);
      chip.setAttribute('data-block-repeat', series.repeat);
    });
  });

  function columnDataFor(runParts: {
    run: OpenRun | null;
    face: string;
    start: (taskId: number, title: string) => void;
    stop: (blockId: number | null) => void;
    discard: () => void;
    togglePause?: () => void;
  }): { grid: MineAgendaColumn[]; band: MineAgendaBandColumn[]; undated: MineCalendarChipShape[] } {
    const grid: MineAgendaColumn[] = [];
    const band: MineAgendaBandColumn[] = [];

    for (const column of agendaWindow.columns) {
      const bandChips: MineCalendarChipShape[] = [];
      const timedBlocks: MineAgendaTimedBlock[] = [];
      const originalChips = new Set([...column.allDay, ...column.timed]);
      const movedTasks = new Set<number>();
      const movedBlocks = new Set<number>();

      for (const wire of flatTaskChips) {
        const override = wire.id !== null ? chipOverride.get(wire.id) : undefined;
        const { due, timeMinutes, minutes } = effectiveChipPlacement(wire, override);

        // The server assigns spanning tasks to every day they cover. Their
        // due date is the end of the span, not the column to render them in.
        // Only an actual local schedule change replaces that assignment;
        // restoring the original schedule after a refused write keeps it too.
        const original = effectiveChipPlacement(wire, undefined);
        const moved = due !== original.due || timeMinutes !== original.timeMinutes;
        if (!moved) {
          if (!originalChips.has(wire)) continue;
        } else {
          if (due !== column.key) continue;
          // A spanning task occurs in several source columns. Once moved,
          // those copies become one task in its new destination.
          if (wire.id !== null) {
            if (movedTasks.has(wire.id)) continue;
            movedTasks.add(wire.id);
          }
        }

        if (timeMinutes === null) {
          const shape = resolveMineCalendarChip({ ...wire, due, time: undefined }, merged.people, page.labels, spaceContext);
          if (moved) bandChips.unshift(shape);
          else bandChips.push(shape);

          continue;
        }

        const ownLane = hasAgendaLayout(wire) && due === wire.due;
        const shape = resolveMineCalendarChip({ ...wire, due, time: hhmm(timeMinutes) } as MineCalendarChipWire, merged.people, page.labels, spaceContext);

        timedBlocks.push({
          key: `task-${wire.id}`,
          start: timeMinutes,
          minutes,
          lane: ownLane && hasAgendaLayout(wire) ? wire.lane : 0,
          lanes: ownLane && hasAgendaLayout(wire) ? wire.lanes : 1,
          chip: { ...shape, minutes },
          pending: wire.id !== null && pendingIds.has(wire.id),
        });
      }

      // Blocks — own override map, own family, always timed.
      for (const wire of flatBlocks) {
        const blockId = typeof wire.block_id === 'number' ? wire.block_id : null;
        const override = blockId !== null ? blockOverride.get(blockId) : undefined;
        const originColumn = blockOriginColumn.get(wire) ?? column.key;
        const day = override?.day ?? originColumn;

        if (day !== column.key) continue;
        // A move across pages is on both until the stale one refetches: one copy.
        if (blockId !== null && override?.day !== undefined) {
          if (movedBlocks.has(blockId)) continue;
          movedBlocks.add(blockId);
        }

        const start = override?.start ?? wire.startMinutes;
        const minutes = override?.minutes ?? wire.endMinutes - wire.startMinutes;
        const ownLane = day === originColumn;
        const shape = resolveMineCalendarChip({ ...wire, due: day, time: hhmm(start) } as MineCalendarChipWire, merged.people, page.labels, spaceContext);

        const canRun = column.isToday && wire.block_task !== null && wire.block_task !== undefined && wire.block_task_time === true;

        const runningHere = runParts.run?.taskId === wire.block_task;

        const run: Omit<RunChipProps, 'testID'> | undefined = canRun
          ? {
              taskId: wire.block_task as number,
              blockId: blockId ?? 0,
              title: shape.title,
              face: runningHere ? runParts.face : '',
              state: runningHere ? 'running' : 'idle',
              // ⚠️ `paused` ONLY MEANS SOMETHING WHILE `runningHere` — the
              // page's one run, when it happens to be this block's own task.
              paused: runningHere && runParts.run !== null && runParts.run.paused,
              labels: {
                runStart: t('run_start'),
                runStop: t('run_stop'),
                runDiscard: t('run_discard'),
                runPause: t('run_pause'),
                runResume: t('run_resume'),
              },
              icon,
              onStart: () => runParts.start(wire.block_task as number, shape.title),
              onStop: () => runParts.stop(blockId),
              onDiscard: () => runParts.discard(),
              onTogglePause: () => runParts.togglePause?.(),
            }
          : undefined;

        timedBlocks.push({
          key: `block-${blockId}`,
          start,
          minutes,
          lane: ownLane ? wire.lane : 0,
          lanes: ownLane ? wire.lanes : 1,
          chip: shape,
          pending: blockId !== null && pendingBlockIds.has(blockId),
          run,
        });
      }

      grid.push({ key: column.key, isToday: column.isToday, blocks: timedBlocks });

      band.push({
        date: column.key,
        chips: bandChips,
        emptyLabel: mode === 'day' && column.count === 0 ? agendaWords.nothingDue : null,
        addLabel: page.canEdit ? chrome.grid.addTaskOn.replace(':date', ymdToDmy(column.key)) : undefined,
        // ⚠️ THE DATE-ONLY COMPOSER — parity review #12; see this file's own
        // top docblock. Never `compose.openComposer(day, minute)`: this
        // button's whole meaning in Blade is "a task on this day with no time
        // at all".
        onAdd: page.canEdit ? () => bandCreate.openComposer(column.key) : undefined,
      });
    }

    return { grid, band, undated };
  }

  /**
   * The ⋯ on a chip or a block — parity review #3(b).
   *
   * ⚠️ A BLOCK'S OWN ⋯ USED TO BE INERT: this returned unless `chip.taskId
   * !== null`, and a bare time block never has one (`web/menu/row.ts:541-551`:
   * "a block carries `data-block-id` and never `data-task-id`, precisely so
   * that… every other binder of that attribute walks past it"). Blade draws
   * TWO buttons on the block wrapper for exactly this reason — one naming a
   * task in `data-row-menu-for`, one naming a block in `data-row-menu-block`
   * (`agenda-block.blade.php:156-204`) — and `MineAgendaBlock.tsx:262-278`
   * already renders the right one of the two; it simply had nothing behind
   * the press.
   *
   * ⚠️ THE BLOCK BRANCH RE-RAISES `contextmenu`, IT DOES NOT CALL A GLOBAL.
   * `seams.ts`'s `openRowMenu` reaches `TasksMenu.openMenu`, which is
   * `stateOf(element)` and refuses anything with no `data-task-id`
   * (`web/menu/row.ts`). The block opener — `openBlockMenu` — is NOT
   * on `window.TasksMenu` at all (checked: `:2039-2069` exports `openMenu`,
   * `blockItemsFor` and `blockStateOf`, never that), and `seams.ts` is not
   * this batch's file to widen. What IS bound, unconditionally, on every
   * document is `web/menu/row.ts`'s own `contextmenu` listener, whose FIRST
   * branch is `closest(BLOCK_TARGETS)` → `openBlockMenu(block, {x, y})` — the
   * very path seam 7 above just made reachable. Raising a real `contextmenu`
   * on the chip, at the BUTTON's own corner, is therefore the same call Blade
   * makes from the same press, through the same code, at the same point
   * (`:5368-5371`'s own `{ left, bottom + 4 }`). A `click` cannot be used:
   * RNW's `PressResponder.onClick` has already called `stopPropagation()` on
   * the native event before `onPress` runs, so nothing this component
   * re-dispatches as a click reaches `document` either.
   */
  function renderRowMenuDispatch(chip: MineCalendarChipShape): void {
    if (chip.taskId !== null) {
      rowMenu.onRowMenu(chip.taskId);

      return;
    }

    if (chip.blockId === null) return;

    const scope = document.getElementById(SCOPE_ID);
    const button = scope?.querySelector(`[data-row-menu-block="${chip.blockId}"]`) ?? null;
    const row = scope?.querySelector(`[data-block-id="${chip.blockId}"]`) ?? null;

    if (button === null || row === null) return;

    const box = button.getBoundingClientRect();

    row.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: box.left,
        // `bottom + 4` — `web/menu/row.ts`'s own number for a ⋯ press, not
        // a second opinion about where a menu belongs.
        clientY: box.bottom + 4,
      })
    );
  }

  const detailModes: MineCalendarViewMode[] = chrome.details.modes.map((entry) => ({
    mode: entry.key as MineCalendarViewMode['mode'],
    label: entry.label,
    glyph: entry.icon,
    href: entry.href,
  }));

  // ⚠️ EXTRACTED FROM `renderLink`'s OWN `onClick` — calendar-scroll plan,
  // decision F, matching `CalendarHost.tsx`'s identical extraction. Only the
  // plain mode-switch case (never the days `±` stepper's own width, which
  // stays inline below — §7 K keeps a key out of that stepper entirely), so
  // `useMineCalendarKeys`'s `d`/`w`/`m`/`y` POST and visit exactly what the
  // five mode links already do.
  function switchCalendarMode(mode: string, href: string): void {
    // ⚠️ NO `details` — a mode switch is not a choice of details, and posting
    // the ones on screen would pin whatever workspace default the reader was
    // shown into a row of their own (`PreferenceController::calendar()`).
    void post('/preferences/calendar', { mode, span: page.calendar.span }, undefined, true);
    router.visit(href, { preserveState: true });
  }

  /** Turns the strip so `ymd`'s column is the first after the ruler — `false` when it is not mounted. */
  function scrollToDay(ymd: string): boolean {
    const strip = document.querySelector<HTMLElement>(`#${SCOPE_ID} [data-mine-cal-strip]`);
    const canvas = strip?.querySelector(`[data-mine-agenda-canvas="${ymd}"]`) ?? null;

    if (strip === null || strip === undefined || canvas === null) return false;

    strip.scrollTo({ left: strip.scrollLeft + canvas.getBoundingClientRect().left - strip.getBoundingClientRect().left - zoom.gutterPx, behavior: 'smooth' });

    return true;
  }

  /**
   * A nav href — `‹ ›`/`j`/`k` scroll one PAGE where the neighbour is mounted
   * (from the pane a smooth turn is still heading to, so `››` is two), Today
   * scrolls to today's column; anything else visits (and re-seeds the store).
   */
  function goTo(href: string): void {
    const at = store.pages.indexOf(store.aimed());
    const target = href === chrome.nav.next.href ? store.pages[at + 1] : href === chrome.nav.previous.href ? store.pages[at - 1] : undefined;

    if (target !== undefined) {
      store.scrollToPage(target.key);

      return;
    }

    if (href === chrome.nav.today.href && scrollToDay(todayKey)) return;

    router.visit(href, { preserveState: true });
  }

  useMineCalendarKeys({
    nav: chrome.nav,
    modes: chrome.details.modes,
    onNavigate: goTo,
    onSwitchMode: switchCalendarMode,
  });

  const renderLink = (
    href: string,
    content: React.ReactNode,
    options?: {
      accessibilityLabel?: string;
      title?: string;
      testID?: string;
      ariaCurrent?: boolean;
      dataSet?: Record<string, string | number>;
      /**
       * ⚠️ A REAL DOCUMENT LOAD, NEVER `router.visit` — seams review #2. The
       * five calendar-window links this helper builds all land on THIS
       * component, so they are ordinary Inertia visits (verified
       * day→days→month, no dialog). `/plan` is not: contract §7 keeps it on
       * Blade, and Inertia does not fall back to a full visit when a response
       * comes back without its header — it opens the error dialog instead.
       * Measured: href `/plan?day=2026-09-11`, clicked → `{ errDialog: true,
       * hasPlanBody: false }`.
       */
      fullLoad?: boolean;
    }
  ): React.ReactNode => (
    <a
      href={href}
      title={options?.title}
      aria-label={options?.accessibilityLabel}
      aria-current={options?.ariaCurrent === true ? 'true' : undefined}
      data-testid={options?.testID}
      onClick={handleVisit(href, (target) => {
        if (options?.fullLoad === true) {
          window.location.assign(target);

          return;
        }

        // `calendar-view.js:120-175`'s own mode-click handler — posts the new
        // window to `/preferences/calendar` before it navigates, `keepalive`,
        // exactly `CalendarHost.tsx`'s identical parity review #8 fix.
        const calendarMode = options?.dataSet?.calendarMode;
        const calendarDays = options?.dataSet?.calendarDays;

        // ⚠️ THE WIDTH IS ASKED FOR FIRST, AND THAT ORDER IS THE WHOLE FIX.
        // `calendar-view.js:170-180`: the `±` beside the stepper carry the
        // mode they stay IN and the width they are about to draw — "which is
        // not the width on screen; reading the grid here would save the
        // number the reader just pressed away from". Both links therefore
        // carry `calendarMode: 'days'` AND a `calendarDays`, so a branch that
        // asked about the mode first would match them, post `page.calendar.
        // span`, and save the width being left behind. The five pure mode
        // links carry no `calendarDays` at all and fall through to the mode
        // branch, which is the one that should answer for them.
        const width = typeof calendarDays === 'string' ? Number(calendarDays) : calendarDays;

        if (typeof width === 'number' && Number.isFinite(width)) {
          // No `details`, for `switchCalendarMode()`'s reason.
          void post('/preferences/calendar', { mode: 'days', span: width }, undefined, true);
          router.visit(target, { preserveState: true });

          return;
        }

        if (typeof calendarMode === 'string' && calendarMode !== '') {
          switchCalendarMode(calendarMode, target);

          return;
        }

        goTo(target);
      })}
      {...attrsFromDataSet(options?.dataSet ?? {})}
    >
      {content}
    </a>
  );

  const scopeDataSet: Record<string, string | number> = {
    mineAgendaScope: '',
    mineBoardScope: '',
    mineCalScope: '',
    details: detailScopeValue(detailsToggle.wanted()),
    detailsOther: page.details.filter((key) => !page.detailChoices.includes(key)).join(' '),
    // ⚠️ `dates ranks` — the identical reasoning `CalendarHost.tsx` gives:
    // this screen has no date field or priority select of its own for a
    // block/task chip's row menu, so the ambient view states both tokens.
    // `plan` joins only once this host has REGISTERED its `planFor` with
    // `web/planFor.ts` (§6) AND this screen draws blocks at all.
    //
    // ⚠️ `page.timeBlocks` IS NOT ALWAYS TRUE ON THIS HOST — it was read as
    // such here until 2026-09-15, and that reading was wrong. This host is
    // reached from TWO controllers: `MyTasksController`, which sets it true,
    // and `SpaceController.php:1154`, which sets it FALSE for a space's own
    // day/days calendar and says in place that "the two controls that CREATE
    // one (the composer's block mode, and the menu's 'Plan time…' row) must
    // not be offered where the result would be invisible". The composer half
    // was gated (`showModeToggle={page.timeBlocks}`); this half was not, so
    // the row appeared on a board calendar as soon as the drawer resolved.
    // Pressing it SUCCEEDED — `POST /tasks/blocks` carries no `,edit` and
    // `TaskTimeBlockService::assertTaskReachable()` accepts any task
    // `Task::visibleTo()` answers for, a board's included — writing a real
    // personal block that the reload then drew nowhere. Silent success with
    // an invisible result, which is worse than a refusal.
    //
    // ⚠️ AND IT MIRRORS `menuLogTime` BELOW, not `ClockHost.tsx`'s own
    // `menuOffers`. That screen gates `plan` on its own registration alone:
    // `PlannerController.php:368` sends `'timeBlocks' => true` unconditionally,
    // so the question this half asks — would a block created here be VISIBLE
    // here — is answered yes by construction on `/plan`, and only sometimes on
    // this host, which `SpaceController.php:1154` reaches with `false`.
    menuOffers: planForReady && page.timeBlocks ? 'dates ranks plan' : 'dates ranks',
    ...(page.timeBlocks && page.blockLogTime ? { menuLogTime: '' } : {}),
    // ⚠️ SEAM 2 — `data-mine-agenda-days`, bare, `days` mode only: the band
    // row's sticky offset under the day head reads it. The sideways scroll it
    // once also gated (≤900px, settled 2026-09-11) is the strip now, at every
    // width (calendar-scroll plan, step 8).
    ...(mode === 'days' ? { mineAgendaDays: '' } : {}),
    // ⚠️ SEAM 4 — `data-early-open`, derived rather than duplicated: the CSS
    // twin of `.is-early-open` is arguably just "the window starts at
    // minute 0" (contract's own suggestion), and DayAgenda::from()'s own
    // formula (`windowStart = earlyOpen ? 0 : earlyMinutes`) makes the two
    // facts agree everywhere except the one edge case named in this batch's
    // own report (a reader whose working day already starts at 00:00, where
    // both readings compute the identical `--window-start: 0` regardless).
    ...(windowStart === 0 ? { earlyOpen: '' } : {}),
  };

  // ── The `days` window's own `− 3 +` — `calendar-nav.blade.php:114-150`,
  // seams review #10. `MineCalendarNav` has drawn this since batch C1; what
  // was missing was the three ROOT-group words, which now ride on
  // `chrome.nav.span` (`MineScreen::calendarChrome()`, six keys, `null` on
  // the four windows that have no span to state).
  //
  // ⚠️ AN END OF THE RANGE IS AN INERT `<span>`, NEVER A DEAD LINK — Blade's
  // own reason, kept: "at two columns `widened(-1)` answers with the URL
  // already on screen — CalendarWindow clamps rather than refusing — so a
  // link there would look live and reload the same page." `fewer`/`more` are
  // `null` at the clamp, which is exactly the "is-spent" state
  // `MineCalendarNav` already draws.
  //
  // ⚠️ THE HREF IS `CalendarWindow::widened()`'s OWN QUERY, restated: `cal=
  // days&day={anchor}&span={n}` (`CalendarWindow.php:788-793`'s `daysQuery`,
  // built from the ANCHOR — the first day of the run — never from `gridStart`
  // or from today).
  //
  // ⚠️ THE WIDTH IS REMEMBERED BY THE PRESS, and Blade does that with
  // `data-calendar-mode` + `data-calendar-days` on the anchor
  // (`calendar-view.js:170-180`). `MineCalendarNav` builds its two step links
  // through `renderLink` WITHOUT forwarding a `dataSet`
  // (`MineCalendarNav.tsx:176-186,196-200` pass only label/title/testID), and
  // that file is Tier A and not this batch's — so the same fact is carried
  // here instead, as an href→width registry `renderLink` consults. Not a
  // sniff: these are the two hrefs THIS file just built, keyed by the exact
  // string it handed over.
  const spanWords = chrome.nav.span;
  const spanAnchor = visible.calendar.anchor.slice(0, 10);

  const spanHref = (next: number): string => mineCalendarHref(page.url, `cal=days&day=${spanAnchor}&span=${next}`);

  const navSpan =
    spanWords === null || spanWords === undefined
      ? null
      : {
          count: spanWords.value,
          groupLabel: spanWords.label,
          fewer: spanWords.value > spanWords.min ? { href: spanHref(spanWords.value - 1), label: spanWords.fewer } : null,
          more: spanWords.value < spanWords.max ? { href: spanHref(spanWords.value + 1), label: spanWords.more } : null,
        };

  const showEarlyFold = agendaWindow.earlyMinutes > 0;
  const showLateFold = agendaWindow.lateMinutes < DAY_MINUTES;

  const styles = StyleSheet.create({
    navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
    zoomGroup: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    zoomButton: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    zoomButtonDisabled: { opacity: 0.4 },
    zoomGlyph: { fontFamily: 'inherit', fontSize: 12, color: tokens['ink-soft'] },
    dayHeadRow: { flexDirection: 'row' },
    dayHeadGutter: { flexBasis: 62, flexGrow: 0, flexShrink: 0 },
    dayHeadCols: { flexDirection: 'row', flexGrow: 1, minWidth: 0 },
    dayHeadCell: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, alignItems: 'center', paddingVertical: 4.8 },
    dayHeadStack: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
    dayHeadName: { fontFamily: tokens['font-sans'], fontSize: 11.2, lineHeight: 16.8, fontWeight: '700', color: tokens.muted },
    dayHeadNum: { fontFamily: tokens['font-sans'], fontSize: 15.36, lineHeight: 23.04, fontWeight: '700', color: tokens.ink },
    body: { position: 'relative' },
    truncated: { fontFamily: tokens['font-sans'], fontSize: 12, marginTop: 8, color: tokens.muted },
  });

  return (
    <RunHost
      run={mapOpenRun(page.openRun)}
      labels={{
        runStop: t('run_stop'),
        runDiscard: t('run_discard'),
        runPresence: agendaWords.runPresence,
        runPause: t('run_pause'),
        runResume: t('run_resume'),
      }}
      icon={icon}
      testID="mine-agenda-run"
    >
      {(runParts) => {
        const { grid, band, undated } = columnDataFor(runParts);

        return (
          <>
            {viewToolSlot !== null &&
              createPortal(
                <>
                  <CalendarModeMenu
                    label={chrome.details.windowTitle}
                    modes={detailModes}
                    currentMode={mode}
                    renderLink={renderLink}
                    icon={icon}
                    testID="mine-agenda-modes"
                  />

                  <span data-mine-arrange-tool="" />
                  {/* Day/days always offer at least one detail choice — unlike
                      the grid's year, so this gate is defensive rather than
                      reachable today; kept for parity with `CalendarHost.tsx`'s
                      identical guard (decision C). */}
                  {detailChoices.length > 0 && (
                    <div className="tasks-picker" data-picker-anchor="tasks-calendar-details">
                      <MineCalendarDetails
                        label={chrome.details.label}
                        title={chrome.details.title}
                        choices={detailChoices}
                        isChecked={detailsToggle.isChecked}
                        onToggle={detailsToggle.onToggle}
                        isOn={detailsIsOn}
                        everyone={detailsEveryone}
                        closeLabel={t('close_panel')}
                        icon={icon}
                        testID="mine-agenda-details"
                      />
                    </div>
                  )}

                  {/* The zoom stepper — no Tier A owner in the contract's own
                      §4 shape list (batch Z built the hook, never a button);
                      built here with `@piju/ui` directly, the same "small ad
                      hoc control" precedent, named in this batch's
                      report rather than silently assumed someone else's
                      job. */}
                  <View role="group" accessibilityLabel={agendaWords.agendaZoom} style={styles.zoomGroup} dataSet={{ mineAgendaZoomGroup: '' }}>
                    <Pressable
                      role="button"
                      disabled={zoom.zoomOutDisabled}
                      accessibilityLabel={agendaWords.agendaZoomOut}
                      title={agendaWords.agendaZoomOut}
                      onPress={zoom.zoomOut}
                      dataSet={{ mineAgendaZoom: 'out' }}
                      style={[styles.zoomButton, zoom.zoomOutDisabled && styles.zoomButtonDisabled]}
                      testID="mine-agenda-zoom-out"
                    >
                      <Text style={styles.zoomGlyph}>{icon('fas fa-magnifying-glass-minus')}</Text>
                    </Pressable>

                    <Pressable
                      role="button"
                      disabled={zoom.zoomInDisabled}
                      accessibilityLabel={agendaWords.agendaZoomIn}
                      title={agendaWords.agendaZoomIn}
                      onPress={zoom.zoomIn}
                      dataSet={{ mineAgendaZoom: 'in' }}
                      style={[styles.zoomButton, zoom.zoomInDisabled && styles.zoomButtonDisabled]}
                      testID="mine-agenda-zoom-in"
                    >
                      <Text style={styles.zoomGlyph}>{icon('fas fa-magnifying-glass-plus')}</Text>
                    </Pressable>
                  </View>

                  {/* ⚠️ ABSENT ON A BOARD — PlannerPageTest's regression fix, and
                      the twin of `CalendarHost.tsx`'s own gate on the same key.
                      `/plan` is personal and single-reader;
                      `MineScreen::calendarChrome()` omits `plan` entirely when
                      `$space` is not null, and `Mine.tsx` dispatches BOTH
                      `/mine` and a board's `day`/`days` here, so `chrome.plan`
                      is `undefined` on a board and reading `.href` off it would
                      throw. Skip the whole toolbar item rather than draw a dead
                      link. */}
                  {chrome.plan &&
                    renderLink(
                      chrome.plan.href,
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={{ color: tokens['ink-soft'] }}>{icon(chrome.plan.glyph)}</Text>
                        <Text
                          style={{ fontFamily: tokens['font-sans'], fontSize: 12.8, fontWeight: '600', color: tokens['ink-soft'] }}
                          dataSet={{ pickerLabel: '' }}
                        >
                          {chrome.plan.label}
                        </Text>
                      </View>,
                      { title: chrome.plan.label, accessibilityLabel: chrome.plan.label, dataSet: { mineCalPlan: '' }, testID: 'mine-agenda-plan', fullLoad: true }
                    )}
                </>,
                viewToolSlot
              )}

            <View dataSet={{ mineAgendaNavRow: '' }} style={styles.navRow} onLayout={event => setNavHeight(event.nativeEvent.layout.height)}>
              <MineCalendarNav
                label={chrome.nav.label}
                previous={chrome.nav.previous}
                next={chrome.nav.next}
                current={chrome.nav.today}
                here={chrome.nav.here}
                // `calendar-nav.blade.php:114-150`'s own `− 3 +`, and it is
                // `null` on every window but `days` — the server says which
                // by sending `chrome.nav.span` or `null`, so this file never
                // decides it twice. See `navSpan` above.
                span={navSpan}
                renderLink={renderLink}
                icon={icon}
                testID="mine-agenda-nav"
              />
            </View>

            {/* The Today card's whole running-timer story — see this file's
                own top docblock: the presence bar Blade includes only when
                `$timeBlocks` (`my-tasks.blade.php:487-489`), which is always
                true on this host, so it renders unconditionally like every
                other `RunPresence` mount in this codebase. */}
            {runParts.presence}

            <View id={SCOPE_ID} dataSet={scopeDataSet} testID="mine-agenda">
              <DetailFieldStyles choices={detailKeys} details={detailsToggle.wanted()} />
              <View style={layoutStyles.arrangeLayout} dataSet={{ mineArrangeLayout: '' }}>
              <View style={layoutStyles.arrangeMain} dataSet={{ mineArrangeMain: '' }}>
              {/* ⚠️ STEP 8 — THE STRIPS. `--agenda-span` sizes a column
                  (`mine.css`: `max((strip − gutter) / span, 7.5rem)`). The head
                  and the all-day band sit in their OWN strip above the body's
                  (M4): a box that scrolls sideways is the sticky container on
                  both axes, so inside the body's strip they could not stick to
                  the pane's top. It scrolls with the body by one mirrored
                  `scrollLeft`, and sticks itself. */}
              <div data-mine-agenda-strips="" style={{ '--agenda-span': mode === 'days' ? page.calendar.span : 1 } as React.CSSProperties}>
              <div data-mine-agenda-head-strip="" style={{ top: navHeight }}>
              <div data-mine-agenda-head-track="" style={{ width: `calc(var(--agenda-gutter) + var(--agenda-col) * ${agendaWindow.columns.length})` }}>
              {mode === 'days' && (
                <View
                  style={[styles.dayHeadRow, { paddingLeft: 0 }]}
                  // ⚠️ `mineAgendaDayhead` — step 0's shared vocabulary, and
                  // the lead's `app.css:2034` already selects it to make this
                  // row `position: sticky` the way Blade's own day head is
                  // (`app.css:2394-2400`; parity review #4 measured React's
                  // at `top: -1646` against Blade's `110`). RNW cannot express
                  // `position: sticky` at all, so the marker is the whole of
                  // this file's half.
                  dataSet={{ mineAgendaRow: '', mineAgendaDayhead: '' }}
                  testID="mine-agenda-day-head"
                >
                  <View style={[styles.dayHeadGutter, { flexBasis: zoom.gutterPx }]} aria-hidden testID="mine-agenda-day-head-gutter" />
                  <View style={styles.dayHeadCols}>
                    {agendaWindow.columns.map((column) => {
                      const iso = mineCalendarIsoWeekdayOf(column.key) ?? 1;

                      // ⚠️ WRAPPED IN `styles.dayHeadCell`, NOT PASSED TO
                      // `renderLink` — that helper's own options carry no
                      // `style` field (nav/details/plan links never need
                      // one), so the equal-width column sizing that lines
                      // this label up with its own canvas below is applied
                      // to a container one level up instead. `key` lives on
                      // this same wrapper for the identical reason: `renderLink`
                      // returns a bare `<a>`, not a list-ready element.
                      return (
                        // The whole cell names its day, not just the link inside it — a pinch lands on it (step 9).
                        <View key={column.key} style={styles.dayHeadCell} dataSet={{ mineAgendaDaycol: column.key }}>
                          {renderLink(
                            mineCalendarHref(page.url, `cal=day&day=${column.key}`),
                            // ⚠️ A `<View>`, NOT A BARE FRAGMENT — the anchor
                            // `renderLink` returns has no flex layout of its
                            // own, so two adjacent `<Text>` siblings render
                            // inline with no gap ("Sat26"). `styles.dayHeadStack`
                            // is a baseline row with a gap: "Sat 26", on the ONE
                            // line the fixed 34px sticky header has room for.
                            <View style={styles.dayHeadStack}>
                              <Text style={styles.dayHeadName}>{weekdayShortOf(iso, pageLocale())}</Text>
                              <Text style={styles.dayHeadNum}>{Number(column.key.slice(8, 10))}</Text>
                            </View>,
                            {
                              accessibilityLabel: chrome.grid.openDay.replace(':date', ymdToDmy(column.key)),
                              testID: `mine-agenda-day-head-${column.key}`,
                              dataSet: column.isToday ? { today: '' } : {},
                            }
                          )}
                        </View>
                      );
                    })}
                  </View>
                </View>
              )}

              <View dataSet={{ mineAgendaRow: '' }}>
                <MineAgendaBand
                  allDayLabel={agendaWords.allDay}
                  spanningDragHint={t('agenda_span_drag_unavailable')}
                  gutterPx={zoom.gutterPx}
                  columns={band}
                  vocabulary={chipVocabulary}
                  clock={clock}
                  icon={icon}
                  isPending={(taskId) => pendingIds.has(taskId)}
                  onOpenTask={rowMenu.onOpenTask}
                  onOpenEvent={onOpenEvent}
                  onOpenBlock={onOpenBlock}
                  onRowMenu={renderRowMenuDispatch}
                  testID="mine-agenda-band"
                />

                {bandComposerNode !== null &&
                  bandCreate.draft !== null &&
                  createPortal(
                    <QuickCreateDayAnchor
                      day={bandCreate.draft.day}
                      title={bandCreate.draft.title}
                      description={bandCreate.draft.description}
                      priority={bandCreate.draft.priority}
                      spaces={onSpacePage ? null : bandSpaces}
                      spaceId={bandCreate.draft.spaceId}
                      fields={bandFields}
                      busy={bandCreate.draft.busy}
                      focusToken={bandCreate.draft.focusToken}
                      timeFormat={clock}
                      icon={icon}
                      accessibilityLabel={t('tasks')}
                      vocabulary={quickCreateVocabulary(t)}
                      onChangeTitle={bandCreate.onChangeTitle}
                      onChangeDescription={bandCreate.onChangeDescription}
                      onChangePriority={bandCreate.onChangePriority}
                      onChangeSpace={bandCreate.onChangeSpace}
                      onSubmit={bandCreate.submit}
                      onClose={bandCreate.closeComposer}
                      notice={bandCreate.draft.notice}
                      testID="mine-agenda-band-composer-field"
                    />,
                    bandComposerNode
                  )}
              </View>
              </div>
              </div>

              {showEarlyFold && (
                <MineAgendaFold
                  band="early"
                  gutterPx={zoom.gutterPx}
                  open={earlyOpen}
                  disabled={agendaWindow.earlyCount > 0 && earlyOpen}
                  count={shown?.earlyCount ?? 0}
                  showLabel={agendaWords.showEarlierHours}
                  hideLabel={agendaWords.hideEarlierHours}
                  icon={icon}
                  onPress={toggleEarly}
                  testID="mine-agenda-fold-early"
                />
              )}

              <View style={styles.body} dataSet={{ mineAgendaBody: '' }} testID="mine-agenda-grid-wrap">
                <CalendarStrip>
                  <div data-mine-agenda-ruler-pin="">
                    <MineAgendaRuler
                      hours={agendaWindow.hours.map((hour) => hour.band)}
                      gutterPx={zoom.gutterPx}
                      earlyOpen={earlyOpen}
                      lateOpen={lateOpen}
                      hourHeightPx={zoom.hourHeightPx}
                      clock={clock}
                      testID="mine-agenda-grid"
                    />
                  </div>
                  {paneColumns.map((pane) => (
                    <div key={pane.key} data-mine-cal-page={pane.key} style={{ '--agenda-page-cols': pane.columns.length } as React.CSSProperties}>
                    <MineAgendaGrid
                      ruler={false}
                      hours={agendaWindow.hours.map((hour) => hour.band)}
                      gutterPx={zoom.gutterPx}
                      windowStart={windowStart}
                      earlyOpen={earlyOpen}
                      lateOpen={lateOpen}
                      hourHeightPx={zoom.hourHeightPx}
                      textScale={textScale}
                      nowMinutes={agendaWindow.nowMinutes}
                      clock={clock}
                      columns={pane.columns.flatMap((column) => grid.filter((one) => one.key === column.key))}
                      vocabulary={chipVocabulary}
                      icon={icon}
                      isPending={(taskId) => pendingIds.has(taskId)}
                      onOpenTask={rowMenu.onOpenTask}
                      onOpenEvent={onOpenEvent}
                      onOpenBlock={onOpenBlock}
                      onRowMenu={renderRowMenuDispatch}
                      testID="mine-agenda-grid"
                    />
                    </div>
                  ))}
                </CalendarStrip>

                {composerNode !== null &&
                  compose.draft !== null &&
                  createPortal(
                    <QuickCreateAnchor
                      day={compose.draft.day}
                      start={compose.draft.start}
                      minutes={compose.draft.minutes}
                      windowStart={windowStart}
                      hourHeightPx={zoom.hourHeightPx}
                      title={compose.draft.title}
                      description={compose.draft.description}
                      priority={compose.draft.priority}
                      spaces={onSpacePage ? null : quickSpaces}
                      spaceId={compose.draft.spaceId}
                      fields={quickFields}
                      busy={compose.draft.busy}
                      focusToken={compose.draft.focusToken}
                      mode={compose.mode}
                      showModeToggle={page.timeBlocks}
                      timeFormat={clock}
                      icon={icon}
                      accessibilityLabel={t('tasks')}
                      vocabulary={quickCreateVocabulary(t)}
                      onChangeTitle={compose.onChangeTitle}
                      onChangeDescription={compose.onChangeDescription}
                      onChangeMinutes={compose.onChangeMinutes}
                      onChangePriority={compose.onChangePriority}
                      onChangeSpace={compose.onChangeSpace}
                      onChangeMode={compose.onChangeMode}
                      onSubmit={compose.submit}
                      onClose={compose.closeComposer}
                      notice={compose.draft.notice}
                      testID="mine-agenda-compose"
                    />,
                    composerNode
                  )}

                {ghostNode !== null &&
                  compose.ghost !== null &&
                  createPortal(
                    <MineAgendaComposerGhost
                      start={compose.ghost.start}
                      minutes={compose.ghost.minutes}
                      windowStart={windowStart}
                      hourHeightPx={zoom.hourHeightPx}
                      icon={icon}
                      timeFormat={clock}
                      testID="mine-agenda-ghost"
                    />,
                    ghostNode
                  )}
              </View>

              {showLateFold && (
                <MineAgendaFold
                  band="late"
                  gutterPx={zoom.gutterPx}
                  open={lateOpen}
                  disabled={agendaWindow.lateCount > 0 && lateOpen}
                  count={shown?.lateCount ?? 0}
                  showLabel={agendaWords.showLaterHours}
                  hideLabel={agendaWords.hideLaterHours}
                  icon={icon}
                  onPress={toggleLate}
                  testID="mine-agenda-fold-late"
                />
              )}
              </div>

              </View>

              {/* decision E — replaces the inline "No due date" pile this
                  block used to draw (contract's REUSE TABLE entry, field-for-
                  field, now superseded). `agendaDrag.ts`'s
                  `MINE_AGENDA_UNDATED_SELECTOR` is `chipDrag.ts`'s own
                  `MINE_CAL_UNDATED_SELECTOR` — `MineArrangePanel.tsx`'s zone
                  carries that exact marker, so nothing there needed to
                  change. */}
              <MineArrangePanel renderToggle={renderArrangeToggle}
                open={arrangeOpen.open}
                onToggleOpen={arrangeOpen.onToggleOpen}
                chips={undated}
                overdueChips={overdueChips}
                arrange={arrange}
                onArrangeChange={onArrangeChange}
                chipVocabulary={chipVocabulary}
                vocabulary={arrangeVocabulary}
                icon={icon}
                isPending={(taskId) => pendingIds.has(taskId)}
                onOpenTask={rowMenu.onOpenTask}
                onRowMenu={renderRowMenuDispatch}
                renderMenu={hoistArrangeMenu}
                monthCalc={arrangeMonthCalcInstance}
                monthToday={page.readerNow.slice(0, 10)}
                monthAnchor={arrangeMonthAnchor}
                monthLabels={arrangeMonthLabels()}
                onPickDate={onPickArrangeDate}
                testID="mine-arrange-panel"
              />
              </View>
            </View>

            {visible.truncatedNote !== null && (
              <Text dataSet={{ mineCalTruncated: '' }} testID="mine-agenda-truncated" style={styles.truncated}>
                {visible.truncatedNote}
              </Text>
            )}

          </>
        );
      }}
    </RunHost>
  );
}

/** `dataSet`'s own `data-`+kebab-case rule, restated for a plain DOM `<a>` — `CalendarHost.tsx`'s identical helper, duplicated because that file's own copy is not exported (a one-line, disclosed duplication). */
function attrsFromDataSet(dataSet: Record<string, string | number>): Record<string, string | number> {
  const out: Record<string, string | number> = {};

  for (const [key, value] of Object.entries(dataSet)) {
    const attr = `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

    out[attr] = value;
  }

  return out;
}
