import { renderArrangeToggle } from './ArrangeTogglePortal';
import { CalendarModeMenu } from './CalendarModeMenu';
/**
 * `/mine?view=calendar` (`cal=month|week|year`) — the Tier B container for
 * the calendar, the sibling of `BoardHost.tsx`/`ListHost.tsx` (`Mine.tsx`
 * renders exactly one of the three, never more than one). Turns
 * `MineCalendarProps` plus `MineScreen::calendarChrome()`'s strings into
 * `MineCalendarNav`/`MineCalendarDetails`/`MineCalendarGrid`/`MineYearGrid`'s
 * finished props, owns both calendar drag engines (`chipDrag.ts`,
 * `spanDrag.ts`, both batch C1), and wires the composer hook (also C1).
 *
 * `cal=day`/`cal=days` never reach this component — `Mine.tsx`'s own ternary
 * sends those two to `AgendaHost.tsx` instead (stage 4b, a SIBLING host, not
 * a fourth arm here), so `page.calendar.mode` here is always `'year'`,
 * `'month'`, `'week'` or `'schedule'` (the Agenda list, `MineScheduleList`:
 * the third body branch, gated as `year` is — it scrolls, and arms no drag
 * engine). Both hosts still render React: `MyTasksController::rendersReact()`
 * answers true for all six `CalendarWindow` modes.
 *
 * ⚠️ NO Tier A COMPONENT DRAWS A SINGLE "CALENDAR ROOT" NODE. `MineCalendarGrid`
 * returns a `Fragment` of TWO sibling roots (the grid, and the undated pile
 * below it) — there is no one node inside it that parents both. `chipDrag.ts`'s
 * own `container` therefore has to be a node THIS file renders, wrapping
 * whatever `MineCalendarGrid`/`MineYearGrid` draws — `#tasks-mine-calendar-scope`
 * below, found once by id the same way `BoardHost.tsx` finds `#tasks-board`
 * (that file's own docblock: "React commits the WHOLE tree to the DOM before
 * any effect runs"). `armMineSpanDrag()` is armed on the NARROWER
 * `[data-mine-cal-grid]` node inside it (`spanDrag.ts`'s own docblock: "NOT a
 * wider shell").
 *
 * ⚠️ `data-mine-cal-scope` CARRIES `data-mine-board-scope` TOO, DELIBERATELY —
 * a disclosed reuse, not a naming mistake. Contract §0 names `data-mine-cal-scope`
 * as the calendar's own scope marker; `useMineCardDetails.ts` (another
 * batch's file, not this one's to edit) is hard-coded to
 * `document.querySelector('[data-mine-board-scope]')` and to `POST
 * /preferences/board` — neither of which is right for the calendar's own
 * preference row (`POST /preferences/calendar`, `PreferenceController::calendar()`,
 * which additionally needs `mode`/`span` beside `details`, a different
 * payload shape). Reusing that hook here would silently persist a reader's
 * calendar toggle onto their BOARD's preference row instead. This file
 * therefore carries its OWN small toggle/persist pair
 * (`useMineCalendarDetailsToggle` below) rather than editing a file outside
 * its brief, and stamps `data-mine-board-scope` alongside `data-mine-cal-scope`
 * only so the EXISTING, shipped CSS gate on `[data-mine-board-scope]:not([data-details~="…"])
 * [data-fact="…"]` — the identical five-fact mechanism `MineCalendarChip.tsx`
 * was built against (`data-fact="due|assignee|labels|priority|fields"`, this
 * file's own top docblock) — applies here too, without waiting on a second,
 * `[data-mine-cal-scope]`-keyed copy of the same five rules to be added to
 * `app.css` (the lead's file). Reported in this batch's own report rather
 * than silently reused.
 *
 * ⚠️ THE SCHEDULE PICKER IS NOT MOUNTED HERE, AND THAT IS CHECKED, NOT A GAP.
 * `calendar-chip-body.blade.php:123-125`'s own due fact is a plain, inert
 * `<span class="tasks-fact tasks-fact--due">` — no `data-date-open`, no click
 * route of any kind — and `MineCalendarChip.tsx`'s own landed props carry no
 * due-press callback for one either (only `onOpen`, which opens the whole
 * task, and `onRowMenu`). Blade's calendar chip has no schedule-picker route
 * to port; matches `BoardHost.tsx`'s own identical finding for the board's
 * due chip, for the identical reason. `page.schedule` arrives (a required
 * common-chrome field on every `/mine` response) and goes unread here too.
 *
 * ⚠️ THE OPTIMISTIC OVERLAYS, AND WHEN EACH ONE CLEARS. `chipDueOverride`
 * (single-day chip moves) and `spanOverride` (bar drags) are this file's own
 * local state, cleared the moment the page store APPLIES a new seed — the
 * `lastPage !== page` rule `BoardHost.tsx` uses for `cardPlan`/`doneOverrides`,
 * so a stale optimistic mark cannot outlive the response that was going to
 * settle it. A CHIP move applies its overlay immediately and asks for nothing
 * further on success (a chip's day membership is a pure function of `due`,
 * which the overlay already states); a chip REFUSAL restores the carried
 * original due date locally, no redraw needed — `chipDrag.ts` now carries the
 * chip's own pre-drag `due` (drag review #7, fixed this round: it used to
 * carry nothing, so a refusal here fell back to a full redraw, and the chip
 * stayed on the wrong day until one answered — indefinitely, with no network,
 * which is exactly decision #1's condition). A SPAN move paints live on every
 * `onSpanMoving` and redraws on success (lane geometry is server-computed
 * across the whole week and cannot be re-derived from one bar's own new
 * dates); a span REFUSAL restores the carried original pair locally, no
 * redraw needed — the identical shape, now shared by both engines.
 *
 * ⚠️ THE SPAN OVERLAY IS A DISCLOSED SIMPLIFICATION, NOT A REBUILD OF
 * `CalendarSpans::plan()`. Repainting a dragged bar "in its own lane, at its
 * candidate range" (contract's own words) is done by finding the bar's
 * CURRENT lane index (scanning `page.spanRows` once) and drawing a synthetic,
 * one-cell-wide segment across the candidate range at that same index — never
 * reassigning any OTHER bar's lane, and never computing multi-cell width
 * (`segment.cells`, which the landed `MineCalendarChip.tsx` does not read for
 * layout at all — checked directly, not assumed). A visually exact
 * reproduction of the server's own lane algorithm is out of reach here by
 * design (contract's own "React cannot inject Blade HTML" for this file's
 * span engine) and this file's own report says so plainly.
 */

import { detailFieldChoices, expandFieldDetails, detailScopeValue, DetailFieldStyles } from './detailFields';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { router, usePage } from '@inertiajs/react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { MineCalendarNav } from '@piju/ui/components/app/mine/MineCalendarNav';
import { MineCalendarDetails, type MineCalendarViewMode } from '@piju/ui/components/app/mine/MineCalendarDetails';
import {
  MineCalendarGrid,
  type MineCalendarCalc,
  type MineCalendarGridSpanSlot,
  type MineCalendarGridVocabulary,
} from '../../../ui/app/mine/MineCalendarGrid';
import { MineArrangePanel, type MineArrangeFilter } from '../../../ui/app/mine/MineArrangePanel';
import { layoutStyles, useMineArrangeOpen } from './useMineArrangeOpen';
import { arrangeMonthLabels, buildArrangeMonthCalc } from './arrangeMonthCalc';
import { MineYearGrid, type MineYearCell } from '@piju/ui/components/app/mine/MineYearGrid';
import { MineScheduleList } from '@piju/ui/components/app/mine/MineScheduleList';
import { scheduleDays } from '@piju/ui/components/app/mine/calendarItems';
import type { MineCalendarChipAssignee, MineCalendarChipField, MineCalendarChipShape, MineCalendarChipVocabulary } from '../../../ui/app/mine/MineCalendarChip';
import { CalendarMonthOverflow } from './CalendarMonthOverflow';
import { useTokens } from '../../../ui/tokens';
import type { LabelChipShape } from '../../../ui/app/LabelChip';
import { HoistedPanel } from '../task/HoistedPanel';

import { armMineChipDrag, type MineChipDrop } from './chipDrag';
import { armMineSpanDrag, disarmMineSpanDrag, type MineSpanDatePair } from './spanDrag';
import { CalendarStrip, emptyRunAtEdge, fetchCalendarPage, mergeCalendarPages, quietNotes, scrollToScheduleDay, useCalendarPages, type CalendarPageProps } from './calendarPages';
import { scheduleLabels } from '@piju/ui/schedule-labels';
import { useMineCalendarCreate } from './useMineCalendarCreate';
import { QuickCreateDayAnchor, quickCreateVocabulary } from './QuickCreateAnchor';
import { useQuickCreateSpaces } from './useQuickCreateSpaces';
import { useQuickCreateFields } from './useQuickCreateFields';
import { useMineDetailsEveryone } from './useMineCardDetails';
import { useMineRowMenu } from './useMineRowMenu';
import { useMineCalendarShell } from './useMineCalendarShell';
import { useMineCalendarKeys } from './useMineCalendarKeys';
import { useMineCalendarModeZoom } from './useMineCalendarModeZoom';
import {
  buildCalendarCalc,
  mineCalendarDaysBetween,
  mineCalendarIsoWeekdayOf,
  mineCalendarShiftYmd,
  pageLocale,
  weekdayShortOf,
} from './calendarShape';

export { mineCalendarDaysBetween, mineCalendarIsoWeekdayOf, mineCalendarShiftYmd, pageLocale, weekdayShortOf };
import { handleVisit } from '../../nav';
import { openEventRowMenu } from '../../seams';
import { post, type Json, type WriteResult } from '../../write';
import { openEvent as openEventDetail } from '../../chrome/eventDetailStore';
import { t, tChoice } from '../../t';
import type { MineAgendaTimedChip, MineCalendarChip as MineCalendarChipWire, MineCalendarChrome, MineCalendarProps, MineChipRef, MineSpanLane } from './props';

export interface CalendarHostProps {
  page: MineCalendarProps & {
    /**
     * `AppScreenProps.url` — the PATH this response was rendered for, and
     * `mineCalendarHref()`'s own base.
     *
     * ⚠️ THIS LINE USED TO SAY "the current, full `/mine?…` URL", AND THAT WAS
     * WRONG. `RendersAppScreen::appScreen()` sets it to
     * `$request->getPathInfo()` (`app/Http/Controllers/Concerns/
     * RendersAppScreen.php:51`), which is the path ALONE — Symfony's
     * `getPathInfo()` never includes the query string. Harmless only because
     * `mineCalendarUrlBase()` below splits on `?` defensively and then adds
     * every parameter it needs itself; a reader who believed the comment would
     * have concluded this host already carries the reader's filters through a
     * window step, which it does not.
     *
     * ⚠️ AND IT IS THE PATH THE READER ARRIVED BY, WHICH IS THE PROPERTY THE
     * BOARD NEEDS. A board answers at `/spaces/13` and `/spaces/13-marketing`
     * alike; building a window link off this keeps whichever address is in the
     * address bar instead of silently rewriting it. A CANONICAL board address
     * is a different question (`space_path($space)`, server-side) with
     * different callers — copy-link, the settings gear — and is not this.
     */
    url: string;
    /** `MineScreen::calendarChrome()` — merged onto this response only. See `props.ts`'s own `MineCalendarChrome` docblock. */
    calendarChrome: MineCalendarChrome;
    /** `MineScreen::truncatedNote()` — rendered the way `ListHost.tsx:2168` does; `null` when nothing was left off. */
    truncatedNote: string | null;
  };
  icon: (glyph: string) => React.ReactNode;
}

/** `MineWire`'s own rule for every dictionary on this wire: "shaped like a map, ships as an array when empty." Ported from `BoardHost.tsx`'s identical `dictGet()` — same rule, same trap, restated here because this file may not import a `/web/`-side helper from a Tier A file and this batch owns no shared module to hold one copy for both hosts. */
function dictGet<T>(dict: Record<string, T> | readonly unknown[] | undefined, key: number | string): T | undefined {
  // ⚠️ `undefined` IS A REAL ANSWER NOW, NOT A MISSING ARGUMENT — the lead's
  // step-0 `props.ts` change made `byDate`/`spanRows`/`spanChips`/`barChips`
  // OPTIONAL (seams review #8: omitting them on `cal=days&span=14` is what
  // brings that response back under the 200 kB budget, and only this file
  // reads them at all). An agenda response carries none of the four, so every
  // dictionary read here must answer "nothing" rather than throw — the same
  // answer the `Array.isArray` arm has always given for PHP's empty-array-as-
  // `[]` encoding.
  if (dict === undefined || Array.isArray(dict)) return undefined;

  return (dict as Record<string, T>)[String(key)];
}

// ─────────────────────────────────────────────────────────────────────────
// Hrefs the grid/year need that `calendarChrome` does not carry — built by
// this file per `MineCalendarGridProps.weekHrefFor`/`.dayHrefFor` and
// `MineYearGridProps.hrefForDay`/`.hrefForMonth`'s own docblocks: "built by
// the host". NOT date arithmetic — `CalendarWindow::weekQueryFor()`
// (app/Services/CalendarWindow.php:772-774) normalises ANY day within a week
// to its Monday SERVER-SIDE, once the link is followed
// (`CalendarWindow::from()`'s own `->startOfWeek(Carbon::MONDAY)` on the
// parsed `week=` parameter) — so a raw `ymd` is a correct `week=` value
// without this file ever finding a Monday itself. `dayQueryFor()`/
// `monthQueryFor()` (`:740-758`) take their own strings through unchanged the
// same way. Verified by reading those three methods directly, not assumed.
// ─────────────────────────────────────────────────────────────────────────

const WINDOW_QUERY_KEYS = ['cal', 'day', 'week', 'month', 'year', 'span'];

/**
 * `page.url` with the window-describing query keys removed — `calendar.blade.php`'s
 * own `$calendarUrl`, "the page this grid lives on, without any window
 * parameters; the bar appends its own" (`:13-14`). Exported for its own test.
 */
export function mineCalendarUrlBase(pageUrl: string): string {
  const [path, query] = pageUrl.split('?');
  const params = new URLSearchParams(query ?? '');

  for (const key of WINDOW_QUERY_KEYS) params.delete(key);
  // A second tab can change the remembered view while this calendar is open.
  params.set('view', 'calendar');

  const rest = params.toString();

  return rest === '' ? path : `${path}?${rest}`;
}

/** One window-describing query appended onto `mineCalendarUrlBase()` — the join `calendar.blade.php`'s own `$daySeparator` makes, restated as a pure function. Exported for its own test. */
export function mineCalendarHref(pageUrl: string, windowQuery: string): string {
  const base = mineCalendarUrlBase(pageUrl);
  const separator = base.includes('?') ? '&' : '?';

  return `${base}${separator}${windowQuery}`;
}

// ─────────────────────────────────────────────────────────────────────────
// Wire chip → Tier A chip shape. `MineCalendarChip` (props.ts:570-635) →
// `MineCalendarChipShape` (`MineCalendarChip.tsx`'s own Tier A shape).
// ─────────────────────────────────────────────────────────────────────────

/**
 * True for a wire chip `DayAgenda::lanes()`/`MultiDayAgenda` has already laid
 * into a lane — `MineAgendaTimedChip`'s own `startMinutes`/`endMinutes`, on
 * top of the generic `MineCalendarChip` shape both hosts share. A duck-type
 * guard rather than a `chip.type === 'time_block'` check: a bare TASK chip
 * timed onto the agenda's own clock is laid out identically and needs the
 * same drawn-length arithmetic for `data-agenda-when`.
 */
function hasAgendaLayout(wire: MineCalendarChipWire): wire is MineAgendaTimedChip {
  const candidate = wire as Partial<MineAgendaTimedChip>;

  return typeof candidate.startMinutes === 'number' && typeof candidate.endMinutes === 'number';
}

/**
 * `resolveMineCalendarChip()`'s own D2 fix — a task chip's board name.
 * `props.ts:628-630`: `context` on the wire is EVENT CHIPS ONLY; a task
 * chip's board name is `spaceId` resolved against the common `spaces`
 * catalogue instead — or, when it names the reader's own current board,
 * against the common `space` singular key, matching `MineWire.php:1500-1512`'s
 * own rule for exactly this ambiguity ("resolving purely by name says 'My
 * tasks' for the reader's own board, where `contextLabel()` says 'Personal
 * task' ... both existing rules reduce to one comparison a client already
 * has everything for: `spaceId === ` the common `space` key's `id`").
 * `personalLabel` is `t('personal_task')` — the SAME `js`-group key
 * `Space::contextLabel()` itself calls `__()` with, per that same docblock —
 * resolved once by the host rather than by this pure function, matching how
 * `chipVocabulary`/`gridVocabulary` are already built once and threaded down.
 *
 * ⚠️ REQUIRED, NOT OPTIONAL, AND THAT IS THE POINT. It landed optional so the
 * batch that wrote it could fix `CalendarHost.tsx` without touching
 * `AgendaHost.tsx`, which another batch owned at the time — and the cost was
 * immediate: the agenda's own four call sites kept compiling, kept passing
 * three arguments, and kept silently drawing every chip on the clock, in the
 * band and in the undated pile WITHOUT the board name. That is D2 all over
 * again, in the file the fix was written for. Both hosts pass it now, so the
 * compiler is what keeps a third caller from repeating it.
 */
export interface MineCalendarChipSpaceContext {
  spaces: MineCalendarProps['spaces'];
  home: MineCalendarProps['space'];
  personalLabel: string;
  /** The space page being viewed, else null: a chip whose home is this page draws no space — the page title already says it. Only a task placed here from another space names its home. */
  here: number | null;
}

/**
 * Exported for its own test.
 *
 * ⚠️ THE ONE PLACE EITHER HOST TURNS A WIRE CHIP INTO `MineCalendarChipShape`
 * — `AgendaHost.tsx` (stage 4b, batch H) calls this too, for every band/
 * canvas/undated-pile chip alike, rather than keeping a second copy of the
 * identity/label/priority resolution this function already owns.
 */
export function resolveMineCalendarChip(
  wire: MineCalendarChipWire,
  people: MineCalendarProps['people'],
  labels: MineCalendarProps['labels'],
  spaceContext: MineCalendarChipSpaceContext
): MineCalendarChipShape {
  const isGoogle = wire.id === null && wire.type === 'gcal';
  // ⚠️ RESOLVED, STAGE 4B — this used to be hard-coded `null` with a comment
  // that the wire never sent a time-block chip at all. The lead's `props.ts`
  // update (contract §1) landed `block_id`/`open_url`/`focus_url`/
  // `block_task`/`block_task_do`/`block_task_time`/`recurrence` on the exact
  // same `MineCalendarChip` shape, so a block wire chip now reaches this
  // function through `AgendaHost.tsx` exactly as a task/event chip already
  // does through `CalendarHost.tsx`.
  const isBlock = wire.id === null && wire.type === 'time_block';

  const fields: MineCalendarChipField[] = (wire.fields ?? []).map((field) => ({
    id: field.id,
    name: field.name,
    value: field.value,
    color: field.color,
  }));

  const resolvedLabels: LabelChipShape[] =
    wire.labelIds !== undefined
      ? wire.labelIds
          .map((id) => labels.find((label) => label.id === id))
          .filter((label): label is (typeof labels)[number] => label !== undefined)
          .map((label) => ({ id: label.id, name: label.name, color: label.color }))
      : [];

  const assignee: MineCalendarChipAssignee | null =
    wire.assignedTo !== undefined
      ? (() => {
          const person = dictGet(people, wire.assignedTo as number);

          return person === undefined ? null : { name: person.name, initials: person.initials };
        })()
      : (wire.assignee ?? null);

  // ⚠️ THE DRAWN LENGTH, NOT THE STORED ONE — `data-agenda-when`'s own input
  // (`MineCalendarChip.tsx`'s narrow stage-4b change). `startMinutes`/
  // `endMinutes` are `DayAgenda::lanes()`'s RESOLVED geometry — a chip with
  // no chosen duration is still laid out at `DEFAULT_MINUTES` — where the
  // generic `wire.minutes` is the STORED value and can be absent even for a
  // timed chip. `agenda.js`'s own `draw()` measures the wrapper it just
  // placed, never the record behind it; this does the same. Falls back to
  // `wire.minutes` only for a caller that never laid this chip into a lane at
  // all (month/week, where `data-agenda-when` is never shown regardless).
  const minutes = hasAgendaLayout(wire) ? wire.endMinutes - wire.startMinutes : (wire.minutes ?? null);

  // ⚠️ D2 — SEE THIS FUNCTION'S OWN `MineCalendarChipSpaceContext` DOCBLOCK.
  // `wire.spaceId` is TASK CHIPS ONLY (props.ts:620) — absent on an event, so
  // this stays `null` there and `wire.context ?? resolvedSpaceName` below
  // falls through to whatever an event chip actually carries, exactly as
  // before this fix.
  //
  // ⚠️ AND THAT IS THE ONLY `undefined` THIS BRANCH ANSWERS FOR — fix review
  // R3. It used to read `spaceContext === undefined || wire.spaceId ===
  // undefined`, which is the same silent `null` that made D2 invisible for a
  // whole round: a caller that forgot the argument got board names back as
  // `null` with nothing failing anywhere. `spaceContext` is REQUIRED in the
  // signature above and no caller omits it, so the half that guarded it was
  // dead code keeping a trapdoor open; it is gone. `wire.spaceId` stays,
  // because an event chip legitimately has none.
  const resolvedSpaceName: string | null =
    wire.spaceId === undefined || wire.spaceId === spaceContext.here
      ? null
      : spaceContext.home !== null && wire.spaceId === spaceContext.home.id
        ? spaceContext.personalLabel
        : (spaceContext.spaces.find((space) => space.id === wire.spaceId)?.name ?? null);

  return {
    taskId: wire.id,
    eventId: isGoogle ? (wire.event_id ?? null) : null,
    blockId: isBlock && wire.block_id !== undefined ? String(wire.block_id) : null,
    title: wire.title,
    due: wire.due,
    start: wire.start ?? null,
    time: wire.time ?? null,
    minutes,
    kind: wire.type ?? 'task',
    done: wire.done === true,
    priority: wire.priority === undefined ? 'medium' : wire.priority,
    color: wire.color ?? null,
    canEdit: wire.can_edit === true,
    // ⚠️ A RECURRING BLOCK STATES IT THROUGH `recurrence`, NEVER `repeats` —
    // a small, disclosed fix alongside the block resolution above. A task
    // chip's plain boolean flag stays the primary signal; a block's own
    // richer `MineBlockRecurrence` row (props.ts) is checked too, so the
    // repeat glyph does not go dark on a repeating block merely because the
    // server never doubles the fact onto the generic flag. `!== undefined &&
    // !== null` covers "absent" and "present and null" (a block that names
    // no rule) alike — only a REAL row counts.
    repeats: wire.repeats === true || (isBlock && wire.recurrence !== undefined && wire.recurrence !== null),
    rank: wire.rank ?? '',
    fields,
    labels: resolvedLabels,
    assignee,
    // ⚠️ D2, FIX-OF-THE-FIX ROUND — `wire.context` (event chips) always wins
    // where it is set; a task chip carries none, so this now falls through
    // to `resolvedSpaceName` instead of going straight to `null`. See this
    // function's own `MineCalendarChipSpaceContext` docblock above.
    context: wire.context ?? resolvedSpaceName,
    // ⚠️ THE ARRANGE PANEL'S OWN TWO FACTS (step 4) — carried through
    // unresolved, never derived from `resolvedSpaceName` above: the panel's
    // space filter needs the id itself, and its hierarchy flatten needs the
    // raw parent id, absent on a top-level task and on every grid chip.
    spaceId: wire.spaceId,
    parentId: wire.parentId,
    eventHidden: wire.event_hidden === true,
    blockOpenUrl: isBlock ? (wire.open_url ?? null) : undefined,
    blockFocusUrl: isBlock ? (wire.focus_url ?? null) : undefined,
    blockLinkedTaskId: isBlock ? (wire.block_task ?? null) : undefined,
    blockTaskDo: isBlock ? wire.block_task_do === true : undefined,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// The Arrange panel's own funnel menu — an outside press closes it, review
// finding #5. `BoardHost.tsx`'s own `closeOutsideColumnMenus` is the
// precedent this restates: Tier A (`MineArrangePanel.tsx`) may not reach for
// `document` at all, so a press outside the funnel is this Tier B file's own
// to notice and act on, by re-clicking the SAME trigger the funnel's own
// `onPress` already toggles — no new prop threaded through for it.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Closes the Arrange panel's own funnel menu when it is open and `target`
 * lands neither on its trigger nor anywhere inside the menu itself —
 * `[data-mine-arrange-funnel-menu]` is checked directly rather than via the
 * trigger's own ancestor, because `renderMenu` (`hoistArrangeMenu` below)
 * portals the open menu to `<body>`, outside `[data-mine-arrange-funnel]`
 * entirely, in exactly the same shape `HoistedPanel.tsx`'s own docblock
 * describes for the task panel's pickers. Exported for its own test, the
 * same way `closeOutsideColumnMenus` is.
 */
export function closeOutsideArrangeFunnel(target: EventTarget | null): void {
  const menu = document.querySelector<HTMLElement>('[data-mine-arrange-funnel-menu]');

  if (menu === null) return;
  if (target instanceof Node && menu.contains(target)) return;

  const wrapper = document.querySelector<HTMLElement>('[data-mine-arrange-funnel]');

  if (wrapper === null || (target instanceof Node && wrapper.contains(target))) return;

  wrapper.querySelector<HTMLElement>('[role="button"]')?.click();
}

// ─────────────────────────────────────────────────────────────────────────
// Single-day chips, WITH the chip-drag overlay applied — a chip's effective
// day is `chipDueOverride.get(id) ?? wire.due`, so grouping by day is a
// single pass over the flat id→chip map rather than removing-then-reinserting
// entries in `page.byDate` by hand.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The ⋯ on a Google meeting chip, on this grid.
 *
 * ⚠️ THE CHIP, NEVER THE BUTTON, IS WHAT THE OPENER IS HANDED.
 * `eventStateOf()` reads `data-event-id`, `data-event-url` and
 * `data-event-hidden` off whatever it is given; the ⋯ carries
 * `data-row-menu-for` and none of those, so handing it the button would open a
 * menu with no meeting in it and close again.
 *
 * ⚠️ AND THE MEASUREMENT IS THE MODULE'S — `left` and `bottom + 4` off the
 * BUTTON's own box, exactly as `useMineRowMenu.ts`'s `handleRowMenu` and
 * `Home.tsx`'s own two openers do. Deciding where a menu belongs is a question
 * about a document, and `web/menu/row.ts` has already answered it.
 *
 * ⚠️ THE ID IS GOOGLE'S, SO THE BUTTON IS FOUND BY COMPARING RATHER THAN BY
 * INTERPOLATING. `MineCalendarChip.tsx:759` puts that same id straight into
 * `data-row-menu-for`, and `[data-row-menu-for="…"]` built from it stops being
 * a selector the day one arrives with a `"` or a `]` in it — see
 * `web/chrome/eventDetailStore.ts`'s own `cssEscape()`, which exists for
 * exactly that and is private to that module. A task's id is a number and
 * keeps its template.
 */
function openMineCalendarEventMenu(eventId: string, scope: ParentNode = document): void {
  const chip = Array.from(scope.querySelectorAll('[data-mine-cal-chip][data-event-id]'))
    .find((node) => node.getAttribute('data-event-id') === eventId) ?? null;
  const button = Array.from(chip?.querySelectorAll('[data-row-menu-for]') ?? [])
    .find((node) => node.getAttribute('data-row-menu-for') === eventId) ?? null;

  // A missing chip or button returns rather than throws — the same silence
  // `openEventMenu()` itself falls into when `eventStateOf(element).event` is
  // falsy, and the same one `useMineRowMenu.ts` keeps for a task.
  if (chip === null || button === null) {
    return;
  }

  const box = button.getBoundingClientRect();

  openEventRowMenu(chip, { x: box.left, y: box.bottom + 4 });
}

/**
 * Every single-day/undated chip on this response — `page.byDate`'s values
 * flattened, plus `page.undated`.
 *
 * ⚠️ A FLAT LIST, NOT A MAP KEYED BY id — parity review finding #1, the most
 * severe defect this batch owns. A Google or subscribed event chip carries
 * `id: null` BY CONSTRUCTION (`GoogleEventChip`/`SubscribedEventChip`'s own
 * docblocks: "that is the whole of read-only"; `MineWire.php:2740-2747`
 * exists specifically to keep them on the wire rather than dropping them the
 * way a task past the ceiling is dropped). The earlier shape of this function
 * keyed its `Map` by `chip.id` and skipped every chip whose id was `null` —
 * so every single-day Google/subscribed event silently vanished from month
 * and week, and the day-count badge under-counted by the same number. There
 * is no key every chip here is guaranteed to carry: `event_id` exists only on
 * a Google chip, and a subscribed (`ics`) chip has neither `id` nor
 * `event_id` (`props.ts`'s own `MineCalendarChip` docblock). A flat array
 * needs none — `mineCalendarEffectiveDue()` below already handles `id ===
 * null` correctly (an event's due date is never overridden by a drag, since
 * neither engine's selectors ever admit one), so nothing downstream of this
 * function had to change to pick every chip back up. Exported for its own
 * test.
 *
 * ⚠️ `overdue`, STEP 4 FIX ROUND — review finding #1. A chip dragged out of
 * the Arrange panel's own Overdue block onto a day sets `chipDueOverride`
 * exactly like any other chip move (`chipDrag.ts`'s `onDrop` reads no
 * "started in Overdue" fact before calling `onChipMoved`, only before
 * refusing a drop back onto "No date" — see that file's own docblock), but
 * an overdue task was never one of `mineCalendarSingleDayChips`' own inputs:
 * `chipsFor(ymd)`/`undated` below both scan THIS list with the override
 * already applied, so a task this function never returned could never be
 * found on the day it was just dropped on — the drop looked like it did
 * nothing at all. The caller passes `page.overdue` here (gated on
 * `arrange.due` including `'overdue'`, the same "zero bytes, not null" rule
 * `overdueChips` itself already reads) so an overdue chip's move is picked
 * up by `chipsFor()` the same way an undated chip's always was. Optional,
 * defaulting to `[]` — every existing caller (this file's own
 * `blockSeriesById`, `AgendaHost.tsx` has no equivalent call) keeps scanning
 * exactly what it always has.
 */
export function mineCalendarSingleDayChips(
  page: Pick<MineCalendarProps, 'byDate' | 'undated'>,
  overdue: MineCalendarChipWire[] = []
): MineCalendarChipWire[] {
  const out: MineCalendarChipWire[] = [];
  const byDate = page.byDate === undefined || Array.isArray(page.byDate) ? {} : page.byDate;

  for (const day of Object.keys(byDate)) {
    out.push(...byDate[day]);
  }

  out.push(...page.undated, ...overdue);

  return out;
}

/** The effective due date a chip renders under — the override if one is pending for it, its own wire `due` otherwise. Exported for its own test. */
export function mineCalendarEffectiveDue(chip: MineCalendarChipWire, override: ReadonlyMap<number, string | null>): string | null {
  if (chip.id === null || !override.has(chip.id)) return chip.due;

  return override.get(chip.id) ?? null;
}

// ─────────────────────────────────────────────────────────────────────────
// Span bars — resolving a `MineSpanLane` reference against `barChips`, and
// the drag overlay's "same lane, shifted range" repaint. See this file's own
// top docblock on why the repaint is a disclosed simplification.
// ─────────────────────────────────────────────────────────────────────────

/**
 * The chip a `spanRows`/`spanChips` entry names, resolved against `barChips`
 * for a reference — `MineChipRef.id !== undefined` is always a number and
 * always a reference (props.ts's own `MineChipRef` docblock: "an EVENT bar…
 * has nothing to key a dictionary by and stays inline as a whole
 * `MineCalendarChip`"), so checking for the `chip` key first, rather than
 * `id`, is what a plain `MineChipRef` (`{id}`, nothing else) safely fails.
 * Typed over the union `MineSpanLane`'s two non-null branches share
 * (`MineChipRef | { chip }`, before either is intersected with its own
 * geometry/continuation fields) rather than the narrower, unrelated
 * `MineSpanChipEntry` (`spanChips`' own per-day covering list, a distinct
 * wire shape `resolveSpanSlot`/`mineCalendarSpanLaneIndex` never read).
 */
function chipOfSpanEntry(entry: MineChipRef | { chip: MineCalendarChipWire }, barChips: MineCalendarProps['barChips']): MineCalendarChipWire | null {
  if ('chip' in entry) {
    return entry.chip;
  }

  return dictGet(barChips, entry.id) ?? null;
}

/** One lane's slot for one day, resolved to Tier A's shape — the base render, no overlay. */
function resolveSpanSlot(
  slot: MineSpanLane,
  barChips: MineCalendarProps['barChips'],
  people: MineCalendarProps['people'],
  labels: MineCalendarProps['labels'],
  spaceContext: MineCalendarChipSpaceContext
): MineCalendarGridSpanSlot {
  if (slot === null) return null;

  const wireChip = chipOfSpanEntry(slot, barChips);

  if (wireChip === null) return null;

  const chip = resolveMineCalendarChip(wireChip, people, labels, spaceContext);

  if ('continues' in slot && slot.continues === true) {
    return { continues: true, chip };
  }

  const geometry = slot as { cells: number; starts: boolean; ends: boolean };

  return { chip, segment: { cells: geometry.cells, starts: geometry.starts, ends: geometry.ends } };
}

/** Which lane index a task's bar currently occupies, scanning every day this window's `spanRows` names — `null` if it is not on this response at all (a redraw already dropped it, or the id was never a bar). Exported for its own test. */
export function mineCalendarSpanLaneIndex(spanRows: MineCalendarProps['spanRows'], barChips: MineCalendarProps['barChips'], taskId: number): number | null {
  const rows = spanRows === undefined || Array.isArray(spanRows) ? {} : spanRows;

  for (const day of Object.keys(rows)) {
    const lanes = rows[day];

    for (let index = 0; index < lanes.length; index += 1) {
      const slot = lanes[index];

      if (slot === null) continue;

      const wireChip = chipOfSpanEntry(slot, barChips);

      if (wireChip?.id === taskId) return index;
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────
// The calendar's own details toggle + persist — NOT `useMineCardDetails`, see
// this file's own top docblock on why that hook's hard-coded selector and
// endpoint are wrong for this screen. Mirrors its debounce/flush shape
// (`SETTLE_MS`, `pagehide`, `keepalive: true`) because that shape is the
// established, reviewed answer to "a toggle mid-navigation must not be lost"
// — restated here rather than imported, since the file it lives in is not
// this batch's to change.
// ─────────────────────────────────────────────────────────────────────────

const DETAILS_SETTLE_MS = 250;
const SCOPE_SELECTOR = '[data-mine-cal-scope]';

/** `POST /preferences/calendar`'s own body — `PreferenceController::calendar()`: "posts mode AND details together… posting details alone could not distinguish 'I turned them all off' from 'I did not mention them'." Exported for its own test. */
export function mineCalendarDetailsPayload(mode: string, span: number, details: readonly string[]): { details: string[] } & Record<string, unknown> {
  return { mode, span, details: details.slice() };
}

/** Exported for `AgendaHost.tsx`'s own reuse — see `useMineCalendarDetailsToggle`'s own docblock. */
export interface UseMineCalendarDetailsToggleOptions {
  mode: string;
  span: number;
  detailChoices: readonly string[];
  details: readonly string[];
  /** `[data-mine-cal-scope]` when absent — `AgendaHost.tsx` passes its own `[data-mine-agenda-scope]` instead, since the two hosts never share one root. */
  scopeSelector?: string;
}

export interface UseMineCalendarDetailsToggleResult {
  isChecked: (key: string) => boolean;
  onToggle: (key: string) => void;
  /**
   * The full details list as it stands right now — `wanted()`'s own value,
   * exposed so a mode-switch link (`renderLink`'s own `onClick`, parity
   * review #8) can carry the READER'S live choices rather than the page's
   * original `page.details` snapshot, matching `calendar-view.js`'s own
   * `control.wanted()` read on the identical click.
   */
  wanted: () => string[];
}

/**
 * Exported for `AgendaHost.tsx`'s own reuse — stage 4b, batch H. Behaviour
 * unchanged for every existing `CalendarHost` caller: `scopeSelector` is
 * optional and defaults to this file's own `SCOPE_SELECTOR`, so nothing here
 * needed to change to make this available to a second host.
 */
export function useMineCalendarDetailsToggle(options: UseMineCalendarDetailsToggleOptions): UseMineCalendarDetailsToggleResult {
  const { mode, span, detailChoices, details } = options;
  const scopeSelector = options.scopeSelector ?? SCOPE_SELECTOR;

  const [chosen, setChosenState] = useState<string[]>(() => details.filter((key) => detailChoices.includes(key)));
  const [other] = useState<string[]>(() => details.filter((key) => !detailChoices.includes(key)));
  const chosenRef = useRef(chosen);
  const pendingRef = useRef<number | null>(null);

  function setChosen(next: string[]): void {
    chosenRef.current = next;
    setChosenState(next);
  }

  function wanted(): string[] {
    return chosenRef.current.concat(other);
  }

  function redrawScope(): void {
    const scope = document.querySelector(scopeSelector);

    if (scope !== null) {
      scope.setAttribute('data-details', detailScopeValue(wanted()));
    }
  }

  function flushNow(): void {
    if (pendingRef.current === null) return;

    window.clearTimeout(pendingRef.current);
    pendingRef.current = null;
    void post('/preferences/calendar', mineCalendarDetailsPayload(mode, span, wanted()), undefined, true);
  }

  function scheduleSave(): void {
    if (pendingRef.current !== null) window.clearTimeout(pendingRef.current);

    pendingRef.current = window.setTimeout(() => {
      pendingRef.current = null;
      void post('/preferences/calendar', mineCalendarDetailsPayload(mode, span, wanted()));
    }, DETAILS_SETTLE_MS);
  }

  useEffect(() => {
    redrawScope();

    window.addEventListener('pagehide', flushNow);

    return () => {
      window.removeEventListener('pagehide', flushNow);
      flushNow();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    isChecked: (key) => chosenRef.current.includes(key),
    onToggle: (key) => {
      if (!detailChoices.includes(key)) return;

      const next = chosenRef.current.includes(key) ? chosenRef.current.filter((k) => k !== key) : chosenRef.current.concat(key);

      setChosen(next);
      redrawScope();
      scheduleSave();
    },
    wanted,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// The host.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Week sideways from 641px (§7 PW) — a MEASURE, not a CSS switch: at 640px
 * and under, week is today's stacked column whose `‹ ›` visit, so the store
 * must stop loading and the pills must stop scrolling, which no stylesheet
 * can say. The same breakpoint as `mine.css`'s week stacking rule. `false`
 * where `matchMedia` is missing (jsdom): today's behaviour.
 */
const STRIP_QUERY = '(min-width: 641px)';

function useStripWidth(): boolean {
  const read = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia(STRIP_QUERY).matches;
  const [wide, setWide] = useState(read);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;

    const query = window.matchMedia(STRIP_QUERY);
    const onChange = (event: MediaQueryListEvent): void => setWide(event.matches);

    setWide(query.matches);
    query.addEventListener('change', onChange);

    return () => query.removeEventListener('change', onChange);
  }, []);

  return wide;
}

/**
 * The continuous month's nav row sticks at the scroller's top and the weekday
 * banner under it — plain DOM boxes, since `@piju/ui` has no `sticky`.
 * ⚠️ THE NAV ROW MUST STICK: a prepend holds the top day row where it is, so
 * a nav row scrolling with the pages went off-screen on load and bared the
 * prepended month in its place (browser QA, step 5). `--mine-cal-nav-h` is
 * its measured height; the Arrange panel sticks under it too (`mine.css`).
 */
const NAV_STYLE: React.CSSProperties = { position: 'sticky', top: 0, zIndex: 9, backgroundColor: 'var(--paper)' };
const BANNER_STYLE: React.CSSProperties = { position: 'sticky', top: 'var(--mine-cal-nav-h, 0px)', zIndex: 8 };

/**
 * One page's grid — calendar-scroll plan, B (M13) and H (M5). A `React.memo`
 * over `deps` (its page, the merge, and the overrides touching its own
 * dates), so a span drag's per-frame `onSpanMoving` re-renders the page under
 * it rather than all seven. `render` is the latest closure whenever it does
 * render. Its grid's span engine is disarmed when this page unmounts (an
 * evicted page, a switch to year) — never on a render a live drag causes.
 */
const CalendarPageGrid = React.memo(
  function CalendarPageGrid(props: { pageKey: string; stale: boolean; deps: readonly unknown[]; render: () => React.ReactNode }): React.ReactElement {
    const node = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
      const grid = node.current?.querySelector('[data-mine-cal-grid]') ?? null;

      return () => {
        if (grid !== null) disarmMineSpanDrag(grid);
      };
    }, []);

    return (
      <div ref={node} data-mine-cal-page={props.pageKey} data-stale={props.stale ? '' : undefined}>
        {props.render()}
      </div>
    );
  },
  (was, now) => was.pageKey === now.pageKey && was.stale === now.stale && was.deps.length === now.deps.length && was.deps.every((dep, at) => Object.is(dep, now.deps[at]))
);

export function CalendarHost(props: CalendarHostProps): React.ReactElement {
  const tokens = useTokens();
  const { page, icon } = props;
  const mode = page.calendar.mode;
  const inertiaPage = usePage() as unknown as { version?: string | null; props: { reader?: { region?: { weekStart: number; clock: '24h' | '12h' } } } };
  // `reader.region` — plan §5. `gridStart`/`gridEnd` already come off the
  // wire bound to it (`CalendarWindow`, P3); this is only for the two
  // grids' own Home/End snap-to-week-edge and `MineYearGrid`'s header.
  const region = inertiaPage.props.reader?.region;
  const firstDay = region?.weekStart ?? 1;
  const clock = region?.clock ?? '24h';

  const [calc] = useState<MineCalendarCalc>(buildCalendarCalc);

  const [containerNode, setContainerNode] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setContainerNode(document.getElementById('tasks-mine-calendar-scope'));
  }, []);

  const [viewToolSlot, setViewToolSlot] = useState<Element | null>(null);

  useEffect(() => {
    setViewToolSlot(document.querySelector('[data-mine-view-tool-slot]'));
  }, []);

  // Review #5 — see `closeOutsideArrangeFunnel`'s own top comment.
  // `pointerdown`, matching `BoardHost.tsx`'s own identical listener;
  // unconditional for the life of this component since the funnel's own
  // trigger is drawn unconditionally too, and a query that finds no open
  // menu is a cheap no-op.
  useEffect(() => {
    function onDocumentPointerDown(event: PointerEvent): void {
      closeOutsideArrangeFunnel(event.target);
    }

    document.addEventListener('pointerdown', onDocumentPointerDown);

    return () => document.removeEventListener('pointerdown', onDocumentPointerDown);
  }, []);

  // `redraw()`/`pendingIds`/`markPending`/`useMineLive` — the chrome every
  // calendar-shaped host shares with `AgendaHost.tsx` now, extracted into
  // `useMineCalendarShell.ts` (stage 4b, batch H) with no behaviour change:
  // see that file's own top docblock.
  const { redraw, pendingIds, markPending } = useMineCalendarShell({ fetchMoreOnly: page.fetchMoreOnly });

  // ⚠️ THE PAGE STORE — calendar-scroll plan, decisions A/B, steps 5/6. The
  // month AND year scroll without end: one page per window, fetched by the
  // edge page's own nav href with exactly `calendarPageOnly`. Week (≥641px) is
  // the same store, sideways (step 7). Everything below reads the MERGE, and
  // the chrome reads the VISIBLE page — never `page.props`, which still hold
  // whichever window was painted first.
  const continuous = mode === 'month';
  // ⚠️ STEP 6 — `scrolls` IS `continuous` PLUS YEAR. `continuous` alone stays
  // month-only: it also gates month-specific drawing (the weekday banner,
  // `continuousMonth`'s own labels, `MineCalendarGrid`'s `onEdge`) that a
  // year page does not share. `scrolls` is everything genuinely common to
  // BOTH continuous windows — the store itself, the sticky nav wrapper, and
  // `goTo()`'s "scroll to a mounted neighbour, else visit" rule below.
  //
  // ⚠️ AND THE AGENDA LIST (`schedule`) IS A THIRD SCROLLING WINDOW, in `scrolls`
  // and NOT in `continuous` (which gates month-only drawing: the banner,
  // `continuousMonth`, `onEdge`, the arrange lookup). A page is one month.
  const scrolls = continuous || mode === 'year' || mode === 'schedule';
  // ⚠️ STEP 7 — WEEK ≥641px IS A SIDEWAYS STRIP OF PAGES (decision C). The
  // same store, 5 panes; `‹ ›`/`j`/`k`/Today scroll it (`goTo()`), the URL
  // and chrome follow the pane it settles on.
  const strip = useStripWidth() && mode === 'week';
  const pageOnly = page.calendarPageOnly;
  const store = useCalendarPages<CalendarPageProps>({
    seed: page,
    resetKey: JSON.stringify([mode, page.calendar.span, page.url, page.scope, page.sort, page.filters, page.workspaceLens]),
    enabled: (scrolls || strip) && pageOnly !== undefined,
    strip,
    // An Agenda edge stops after three empty months (D11); the other keeps loading.
    canStep: (_edge, direction, pages) => mode !== 'schedule' || !emptyRunAtEdge(pages, direction),
    step: (from, direction, signal) => {
      const nav = from.props.calendarChrome.nav;
      const href = direction === 0 ? from.href : direction === 1 ? nav.next.href : nav.previous.href;

      return fetchCalendarPage(href, pageOnly ?? [], inertiaPage.version, signal).then((props) => (props === null ? null : { href, props }));
    },
    onVisibleHref: (url) => router.replace({ url, preserveState: true, preserveScroll: true }),
  });
  const visible = store.visible.props;
  const chrome = visible.calendarChrome;
  const [navHeight, setNavHeight] = useState(0);
  const merged = useMemo(() => mergeCalendarPages(store.pages, calc.daysBetween), [store.pages, calc]);

  // ⚠️ STEP 4 — THIS READER'S OWN ARRANGE, LIFTED AND POSTED. Seeded once
  // from `page.arrange` and never resynced off a later redraw — the same
  // "local state is the source of truth once mounted" rule
  // `useMineCalendarDetailsToggle` already keeps for mode/details (`:611-679`
  // above); a change updates this optimistically and POSTs the WHOLE
  // document (`PreferenceController::calendarArrange()`'s own note: it
  // replaces the column, never merges field by field).
  const [arrange, setArrangeState] = useState<MineArrangeFilter>(() => ({
    due: page.arrange.due,
    group: page.arrange.group,
    space: page.arrange.space,
    hierarchy: page.arrange.hierarchy,
    hideCompleted: page.arrange.hideCompleted ?? false,
  }));

  // ⚠️ `space` OMITTED ON A SPACE PAGE — this same host mounts for BOTH
  // `/mine` and a board's own calendar (`Mine.tsx` renders `CalendarHost` for
  // either — `RendersAppScreen::appScreen()`'s own `url` is `$request-
  // >getPathInfo()`, so `/spaces/13-marketing-site` is the one reliable,
  // page-identity signal this host already carries). "All lists" is a
  // `/mine`-only concept (`AGENTS.md`); a board page's own preference row
  // never gets a `space` write from here at all, so a stale one from before
  // this reader lost the filter cannot be clobbered by a page that never
  // offered it.
  const onSpacePage = page.url.startsWith('/spaces/');

  function postArrange(next: MineArrangeFilter, open: boolean | null): Promise<WriteResult> {
    const body: Json = { open, due: next.due, group: next.group, hierarchy: next.hierarchy, hideCompleted: next.hideCompleted ?? false };

    if (!onSpacePage) body.space = next.space;

    return post('/preferences/calendar/arrange', body);
  }

  // ⚠️ REVIEW #2/#3 — SEQUENCED, NEVER FIRE-AND-FORGET. A rapid run of
  // toggles (the funnel's own checkboxes, `List`/`Priority`, the ✕/toggle)
  // used to fire one `post()` per change with no ordering between them —
  // two in-flight requests can settle in either order, so the LAST toggle
  // the reader made was not necessarily the one that landed last. Chained
  // through one ref-held promise instead: idle, a call posts immediately
  // (unchanged from before — `switchCalendarMode`/`useMineCalendarDetailsToggle`
  // fire their own preference POST the same way, synchronously, on the
  // press); busy, it `.then()`s onto whatever is already in flight, so the
  // writes reach the server in the order they were made. Failure is silent,
  // matching those same existing preference POSTs — neither reads its own
  // `post()` result either.
  const arrangePostChain = useRef<Promise<void> | null>(null);

  function queueArrangePost(next: MineArrangeFilter, open: boolean | null): Promise<WriteResult> {
    const request: Promise<WriteResult> =
      arrangePostChain.current === null ? postArrange(next, open) : arrangePostChain.current.then(() => postArrange(next, open));

    const settled = request.then(
      () => undefined,
      () => undefined
    );

    arrangePostChain.current = settled;
    // Only clear the chain when nothing NEWER queued behind this one — a
    // later call already replaced this ref with its own `settled` promise,
    // and clearing it here would let a THIRD call jump the second's queue.
    void settled.then(() => {
      if (arrangePostChain.current === settled) arrangePostChain.current = null;
    });

    return request;
  }

  // ⚠️ REVIEW #6 — `arrangeOpen.storedOpen`, NEVER `arrangeOpen.open`. The
  // latter is merely MEASURED (docked vs. overlay, at whatever width this
  // reader's window happens to be right now); the former is what was
  // actually chosen or already stored — `useMineArrangeOpen.ts`'s own top
  // docblock: "an overlay toggle is never remembered". A filter change made
  // while a phone's overlay sheet happens to be open must not silently write
  // that transient state back as if it were a real choice.
  const arrangeOpen = useMineArrangeOpen('tasks-mine-calendar-scope', page.arrange.open, (nextOpen) => {
    void queueArrangePost(arrange, nextOpen);
  });

  function onArrangeChange(next: MineArrangeFilter): void {
    const askedOverdueBefore = arrange.due.includes('overdue');

    setArrangeState(next);

    const posted = queueArrangePost(next, arrangeOpen.storedOpen);

    // §7 O / step 4 — a change to whether Overdue is on needs the `overdue`
    // prop re-read: the server builds it only when asked (MineWire's own
    // "zero bytes, not null" rule), so toggling it needs a real redraw,
    // never merely a local re-filter of what is already on the wire.
    //
    // ⚠️ REVIEW #2 — AFTER THE POST RESOLVES, NEVER ALONGSIDE IT. Firing both
    // at once races them: a redraw that lands FIRST re-reads `page.overdue`
    // off a still-current preference row, and the toggle this very call just
    // made is not on it yet.
    if (askedOverdueBefore !== next.due.includes('overdue')) {
      void posted.then(() => redraw());
    }
  }

  const [chipDueOverride, setChipDueOverride] = useState<ReadonlyMap<number, string | null>>(() => new Map());
  const [spanOverride, setSpanOverride] = useState<ReadonlyMap<number, MineSpanDatePair | null>>(() => new Map());
  const [lastSeed, setLastSeed] = useState(store.seed);

  if (lastSeed !== store.seed) {
    // A real redraw landed — see `BoardHost.tsx`'s own identical rule. The
    // STORE's applied seed, never `page`: a `router.replace` re-renders with
    // new props and no new data, and a redraw mid-drag waits for the drop.
    setLastSeed(store.seed);
    setChipDueOverride(new Map());
    setSpanOverride(new Map());
  }

  const rowMenu = useMineRowMenu(() => redraw());

  const create = useMineCalendarCreate({
    onCreated: () => redraw(),
    pageSpaceId: page.rememberSpaceId,
    // The chip's default is what an untouched chip files to — the one value the fields and the create read.
    defaultSpaceId: () => (onSpacePage ? null : quickSpaces[0]?.id ?? null),
  });
  // A space page fixes where a task lands; only /mine lets the popover pick.
  const quickSpaces = useQuickCreateSpaces(create.draft !== null && !onSpacePage);
  const quickFields = useQuickCreateFields({ open: create.draft !== null, picked: create.draft?.spaceId ?? null, spaces: onSpacePage ? null : quickSpaces, pageSpaceId: page.rememberSpaceId, extras: create.draft?.extras, onChange: create.onChangeExtras });

  const detailChoices = detailFieldChoices(chrome.details.choices, page.fields);
  const detailKeys = detailChoices.map(choice => choice.key);
  const detailsToggle = useMineCalendarDetailsToggle({
    mode,
    span: page.calendar.span,
    detailChoices: detailKeys,
    details: expandFieldDetails(page.details, detailKeys),
  });

  // ⚠️ SAVE FOR EVERYONE — decision C, step 1. `chrome.details.everyone` is
  // already `null` server-side unless `canSetDefault` (`MineScreen.php`'s own
  // `calendarEveryone()`), so nothing here needs a separate flag. `buildBody`
  // reads `mode`/`page.calendar.span`/`detailsToggle.wanted()` FRESH, at press
  // time, before the confirm dialog opens — the same "read before the
  // question" ordering `useMineCardDetails.ts` documents at length, and the
  // reason this is a function rather than a captured value.
  const detailsEveryone = useMineDetailsEveryone({
    endpoint: '/preferences/calendar/default',
    buildBody: () => mineCalendarDetailsPayload(mode, page.calendar.span, detailsToggle.wanted()),
    everyone: chrome.details.everyone,
  });

  // ⚠️ `isOn` — decision D. The mirror of the board's own rule
  // (`useMineCardDetails.ts`'s `isOn`), but against the CALENDAR's fallback,
  // which is `[]` (`CalendarPreference::FALLBACK_DETAILS`), not "everything":
  // lit when ANY offered detail is currently shown, not when one is hidden.
  const detailsIsOn = detailChoices.some((choice) => detailsToggle.isChecked(choice.key));

  // ── Arm both drag engines against the real DOM, kept fresh every render —
  // both files' own docblocks: re-arming with fresh handlers on every call is
  // exactly what a re-render needs, and each is an internally-guarded no-op
  // past its first successful arm.
  useEffect(() => {
    if (containerNode === null || mode === 'year' || mode === 'schedule') return;

    void armMineChipDrag(containerNode, {
      onChipMoved: (drop: MineChipDrop) => {
        setChipDueOverride((was) => {
          const next = new Map(was);

          next.set(drop.taskId, drop.due);

          return next;
        });
      },
      onChipQueued: (taskId) => markPending(taskId),
      // ⚠️ REVERTED LOCALLY, NEVER A REDRAW — drag review #7.
      // `chipDrag.ts`'s `onDrop` now carries the chip's own pre-drag `due`
      // (read off `data-due`, which every task chip already has), so a
      // refusal can restore this file's OWN optimistic override the instant
      // `web/drag/engine.ts`'s own `refusedDrop()` toasts, exactly as `onSpanRefused`
      // already does for a bar below. Before this fix the chip stayed on the
      // wrong day until a full round trip answered — indefinitely with no
      // network, the exact condition decision #1's queue is about.
      onChipRefused: (taskId, original) => {
        setChipDueOverride((was) => new Map(was).set(taskId, original));
      },
    });

    // ⚠️ EVERY GRID, NOT THE FIRST — step 5 (M5): the continuous month draws
    // one grid per page, and a bar on page 3 must drag too. A grid that
    // unmounts (an evicted page) disarms itself — `CalendarPageGrid` below.
    // ⚠️ THE WEEK STRIP IS ARMED WHOLE (step 7): a bar dragged into the next
    // pane is redrawn THERE, and its pointer capture, lane lift and range tint
    // must follow it — a per-grid engine loses the gesture at the pane edge.
    const stripNode = strip ? containerNode.querySelector<HTMLElement>('[data-mine-cal-strip]') : null;

    (stripNode !== null ? [stripNode] : containerNode.querySelectorAll<HTMLElement>('[data-mine-cal-grid]')).forEach((grid) => {
      // ⚠️ THE RETURNED TEARDOWN IS DELIBERATELY DROPPED HERE — this effect
      // has no dependency array (the comment above states why: HANDLERS must
      // stay fresh every render, including the many a single span drag
      // itself causes via `onSpanMoving`), so returning THIS call's teardown
      // as this effect's own cleanup would disarm the engine — cancelling a
      // live gesture — after every one of those renders, including the ones
      // the gesture in progress just caused. The real teardown lifecycle is
      // the separate, dependency-scoped effect below, which reaches the same
      // (cached, per-container) teardown via `disarmMineSpanDrag()` without
      // needing to re-supply handlers. Drag review #10.
      armMineSpanDrag(grid, {
        onSpanMoving: (taskId, span) => {
          setSpanOverride((was) => {
            const next = new Map(was);

            if (span === null) next.delete(taskId);
            else next.set(taskId, span);

            return next;
          });
        },
        onSpanMoved: () => redraw(),
        onSpanQueued: (taskId) => markPending(taskId),
        onSpanRefused: (taskId, original) => {
          setSpanOverride((was) => new Map(was).set(taskId, original));
        },
      });
    });
  });

  // The strip's own span engine goes when the strip does (a resize to a phone, a mode switch).
  useEffect(() => {
    const node = strip ? containerNode?.querySelector('[data-mine-cal-strip]') : null;

    return () => {
      if (node) disarmMineSpanDrag(node);
    };
  }, [strip, containerNode]);

  // ⚠️ THE OUTBOX-SETTLE RESET LIVES IN `useMineCalendarShell.ts` NOW — drag
  // review #9's own fix, unchanged in behaviour, just reachable from
  // `AgendaHost.tsx` too. See that file's own top docblock.

  // ⚠️ THE SPAN ENGINE'S OWN TEARDOWN — drag review #10 — lives in
  // `CalendarPageGrid` now: each grid disarms when IT unmounts (an evicted
  // page, a mode switch to `year`), never on a render a live drag causes.
  // `armMineChipDrag`'s engine needs no twin: it owns no drift loop and its
  // document-level release net lives inside `web/drag/engine.ts`.

  // ─────────────────────────────────────────────────────────────────────
  // ⚠️ SEAM 7, THE FOURTH SITE (ported from `ClockHost.tsx:1461-1527`, scoped
  // to `containerNode` the way that file's own copy already is) — THE THREE
  // ATTRIBUTES A REPEATING BLOCK'S ⋯ MENU NEEDS, AND THIS HOST WROTE NONE OF
  // THEM. `web/menu/row.ts:1326`'s own `series = !!state.recurrence` reads
  // `data-block-recurrence` OFF THE DOM — never a React prop, because
  // `MineCalendarChipShape` (Tier A) declares no field for one and this
  // batch may not widen it — so a repeating block drawn on `/mine`'s
  // month/week/year grid lit its ↻ glyph (`repeats` below, contract-correct
  // and untouched by this fix) while its menu still believed no series
  // existed: "Repeat…" instead of "Edit…"/"Stop repeating", and a press of
  // it POSTs a brand new rule with defaults over the reader's real one.
  // `props.ts:703-720`'s own contract, split exactly as `calendar-chip.blade.
  // php:412-415` draws it and `AgendaHost.tsx:925-980`'s identical copy
  // already keeps: the rule's `id` becomes `data-block-recurrence` — a bare
  // integer that never depends on a parse — and the other four keys become
  // `data-block-repeat`, the JSON payload the repeat editor opens on.
  //
  // ⚠️ AND NEITHER OF THOSE TWO IS REACHABLE WITHOUT THE THIRD, FIRST-DRAFT
  // FINDING — CAUGHT IN REVIEW. `BLOCK_TARGETS` (`web/menu/row.ts:582-592`)
  // only ever matches a Tier A chip through its own third, class-less
  // spelling, `[data-today-row][data-block-id]` — so the effect below stamps
  // `data-today-row` on every block chip too (see its own comment, inline,
  // for why), or a right-click never reaches the two recurrence attributes
  // at all, whatever they say.
  //
  // ⚠️ WRITTEN IMPERATIVELY, NOT RENDERED — same reason as the other three
  // sites: `MineCalendarChip.tsx` is Tier A and not this batch's file to
  // widen. Runs with NO dependency array, `ClockHost.tsx`'s own stated
  // reason: a chip added or removed by a redraw (an override, a local
  // create) is never missed — and THIS host holds `chipDueOverride`/
  // `spanOverride`, both of which redraw chips on every drag frame, so the
  // risk a `[]` dependency array would create is sharper here than at any
  // of the other three sites.
  // ─────────────────────────────────────────────────────────────────────
  const blockSeriesById = useMemo(() => {
    const map = new Map<string, { recurrence: string; repeat: string }>();

    for (const wire of [...mineCalendarSingleDayChips({ byDate: merged.byDate, undated: page.undated }), ...Object.values(merged.scheduleByDate).flat()]) {
      if (wire.type !== 'time_block' || typeof wire.block_id !== 'number') {
        continue;
      }

      const rule = wire.recurrence ?? null;

      if (rule === null) {
        continue;
      }

      const { id, ...shape } = rule;

      map.set(String(wire.block_id), { recurrence: String(id), repeat: JSON.stringify(shape) });
    }

    return map;
  }, [merged, page.undated]);

  useEffect(() => {
    if (containerNode === null) {
      return;
    }

    containerNode.querySelectorAll('[data-mine-cal-chip][data-block-id]').forEach((chip) => {
      // ⚠️ THE ATTRIBUTE THAT MAKES THE OTHER TWO REACHABLE AT ALL, AND IT
      // WAS MISSING — caught in review, not by this file's own first draft.
      // `web/menu/row.ts:582-592`'s own `BLOCK_TARGETS` is
      // `.tasks-calendar-item[data-block-id], .tasks-today-row[data-block-id],
      // [data-today-row][data-block-id]` — a Tier A chip wears no `className`
      // at all (`@piju/ui` exposes no route to one), so it matches NEITHER
      // of the first two spellings, and only the third — `data-today-row`
      // paired with `data-block-id` on the SAME node — can ever match it.
      // Without this line a right-click (and the document contextmenu
      // listener behind it) walks past every block chip on this grid and
      // opens nothing at all, which means `data-block-recurrence`/
      // `data-block-repeat` below were being written onto a chip `row.ts`
      // could never even ask about. `ClockHost.tsx:1510`/`AgendaHost.tsx:963`
      // both stamp this unconditionally, before their own recurrence work,
      // for the identical reason — copied here rather than left implicit.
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

  // ⚠️ STEP 4 — GATED ON `arrange.due`, NEVER ON WHETHER `page.overdue` IS
  // PRESENT. An Inertia partial reload keeps a STALE previous value of a key
  // `fetchMoreOnly` did not ask for this time (`redraw()`'s own contract);
  // reading the prop's mere presence here would show yesterday's overdue
  // list the instant a reader unticks the filter, before the redraw this
  // very toggle triggers has landed. `page.overdue ?? []` covers the ONE
  // real gap this still leaves: the very first paint after ticking "Overdue"
  // on, before that redraw resolves.
  //
  // ⚠️ THE DEDUPE IS DEFENSIVE, NOT LOAD-BEARING — `MineWire.php`'s own
  // `overdue` now excludes a task already drawn on THIS window's grid
  // server-side (§7 O). Kept anyway, cheaply (one `Set`, no duplicate
  // `data-task-id` in the scope), rather than trusting a server invariant
  // this file can check for free.
  const drawnTaskIds = (() => {
    const ids = new Set<number>();
    // Every MOUNTED page's — step 5: `overdue` is per page (the server
    // leaves out what that page draws), so the union is checked here against
    // what any page draws.
    for (const day of Object.keys(merged.byDate)) {
      for (const chip of merged.byDate[day]) if (chip.id !== null) ids.add(chip.id);
    }

    for (const key of Object.keys(merged.barChips)) {
      const id = Number(key);

      if (Number.isFinite(id)) ids.add(id);
    }

    return ids;
  })();

  // The one filtered, deduped read of `page.overdue` — fed to BOTH
  // `mineCalendarSingleDayChips()` below (so a chip dragged out of the
  // Overdue block onto a day is found by `chipsFor()`/the override, review
  // #1) and `overdueChips` further down (so the SAME chip leaves the Overdue
  // list the moment that override lands).
  const overdueWire = arrange.due.includes('overdue')
    ? (merged.overdue ?? []).filter((wire) => wire.id === null || !drawnTaskIds.has(wire.id))
    : [];

  const singleDayChips = mineCalendarSingleDayChips({ byDate: merged.byDate, undated: page.undated }, overdueWire);

  // ⚠️ D2 — BUILT ONCE, THREADED THROUGH EVERY `resolveMineCalendarChip()`/
  // `resolveSpanSlot()` CALL BELOW. See `resolveMineCalendarChip`'s own
  // `MineCalendarChipSpaceContext` docblock for the resolution rule this
  // states the inputs for. `t('personal_task')` is resolved here, once, the
  // same way `chipVocabulary`/`gridVocabulary` below resolve every other
  // chip-facing string once rather than inside the per-chip function itself.
  const spaceContext: MineCalendarChipSpaceContext = {
    spaces: merged.spaces,
    home: page.space,
    personalLabel: t('personal_task'),
    here: onSpacePage ? page.rememberSpaceId : null,
  };

  // ── THE AGENDA LIST — `scheduleDays()` over every mounted page's days, so a
  // bar that two pages both list is drawn once, on the earlier. `within` is the
  // drawn range: a running item repeats at today's row only when today is on it.
  const scheduleToday = (page.calendar.now ?? page.readerNow).slice(0, 10);
  const scheduled = useMemo(
    () =>
      mode !== 'schedule'
        ? []
        : scheduleDays(
            Object.keys(merged.scheduleByDate),
            (ymd) => (merged.scheduleByDate[ymd] ?? []).map((wire) => resolveMineCalendarChip(wire, merged.people, merged.labels, spaceContext)),
            scheduleToday,
            [store.pages[0].props.calendar.gridStart.slice(0, 10), store.pages[store.pages.length - 1].props.calendar.gridEnd.slice(0, 10)]
          ),
    // `spaceContext` is rebuilt every render from `merged` and the page; those are its inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, merged, scheduleToday, store.pages, page.space]
  );

  function chipShapesFor(predicate: (chip: MineCalendarChipWire) => boolean): MineCalendarChipShape[] {
    const out: MineCalendarChipShape[] = [];

    for (const chip of singleDayChips) {
      if (predicate(chip)) out.push(resolveMineCalendarChip(chip, merged.people, merged.labels, spaceContext));
    }

    return out;
  }

  /** A one-day chip whose end grip made it a bar (plan H): `spanRowsFor` paints the bar until the redraw, so the chip steps aside. */
  function grownIntoBar(chip: MineCalendarChipWire): boolean {
    const span = chip.id === null ? undefined : spanOverride.get(chip.id);

    return span != null && span.startDate !== span.dueDate;
  }

  function chipsFor(ymd: string): MineCalendarChipShape[] {
    return chipShapesFor((chip) => mineCalendarEffectiveDue(chip, chipDueOverride) === ymd && !grownIntoBar(chip));
  }

  const undated = chipShapesFor((chip) => mineCalendarEffectiveDue(chip, chipDueOverride) === null);

  // ⚠️ REVIEW #1 — A CHIP THE OVERRIDE HAS ALREADY MOVED LEAVES THIS LIST.
  // `chipDueOverride` only ever carries a REAL day for a chip that started in
  // Overdue (`chipDrag.ts`'s own "drop on the undated zone by a chip that
  // started in the panel POSTs nothing" refuses the one case that would
  // otherwise clear it back to `null`), so its mere presence is enough: the
  // chip is drawn on the day it was dropped on by `chipsFor()` above instead.
  const overdueChips = overdueWire
    .filter((wire) => wire.id === null || !chipDueOverride.has(wire.id))
    .map((wire) => resolveMineCalendarChip(wire, merged.people, merged.labels, spaceContext));

  /**
   * `calendar.blade.php:243`: `count($byDate[$key] ?? []) + count($spanChips[$key]
   * ?? [])` — "THE BARS COUNT TOO". `spanChips`, never `spanRows`: the latter
   * is the LANE structure (nulls and continuation markers included, one entry
   * per lane whether occupied or not), where `spanChips[ymd]` is already the
   * flat "every bar crossing this day" list Blade itself counts.
   *
   * ⚠️ `chipsFor(ymd).length`, NOT a raw `byDate[ymd]` read — a deliberate
   * small improvement, not a drift from the formula: it is the SAME single-day
   * set with this file's own chip-drag overlay already applied, so a chip
   * just dropped onto (or off) this day updates the badge immediately rather
   * than showing a stale server count until the next redraw.
   */
  function dayCountFor(ymd: string): number {
    const singleDay = chipsFor(ymd).length;
    const bars = merged.spanChips[ymd]?.length ?? 0;

    return singleDay + bars;
  }

  function spanRowsFor(ymd: string): MineCalendarGridSpanSlot[] {
    const base = merged.spanRows[ymd] ?? [];
    const resolved = base.map((slot) => resolveSpanSlot(slot, merged.barChips, merged.people, merged.labels, spaceContext));

    if (spanOverride.size === 0) return resolved;

    const out = resolved.slice();

    for (const [taskId, span] of spanOverride) {
      if (span === null) continue;

      let laneIndex = mineCalendarSpanLaneIndex(merged.spanRows, merged.barChips, taskId);
      let bar = dictGet(merged.barChips, taskId);

      if (laneIndex === null) {
        // A one-day chip pulled by its end grip (plan H) has no lane yet: a new one below every bar its range crosses.
        const grown = span.startDate !== span.dueDate ? singleDayChips.find((chip) => chip.id === taskId) : undefined;

        if (grown === undefined) continue;

        bar = grown;
        laneIndex = Object.entries(merged.spanRows ?? {}).reduce((most, [day, lanes]) => (day >= span.startDate && day <= span.dueDate ? Math.max(most, lanes.length) : most), 0);
      }

      const inOverride = ymd >= span.startDate && ymd <= span.dueDate;
      const inOriginal = bar !== undefined && ymd >= (bar.start ?? bar.due ?? '') && ymd <= (bar.due ?? '');

      while (out.length <= laneIndex) out.push(null);

      if (inOverride) {
        if (bar !== undefined) {
          out[laneIndex] = {
            // ⚠️ THE OVERRIDE'S OWN DATES, NOT THE UNMODIFIED WIRE CHIP'S —
            // drag review #4. `resolveMineCalendarChip` used to be handed
            // `bar` as-is, so the painted bar showed the CANDIDATE range but
            // `MineCalendarChip.tsx` still wrote `data-start`/`data-due` from
            // `bar.start`/`bar.due` — the position BEFORE this drag. Every
            // read this engine (or a second gesture started before the
            // redraw lands) makes of those two attributes — `spanDrag.ts`'s
            // own `pointerdown` handler, and the keyboard gesture — was
            // therefore computing from a stale pair: a second drag jumped
            // from the wrong base, and an end-grip drag silently reverted the
            // start the reader had just moved. Feeding the override's own
            // `startDate`/`dueDate` through keeps the paint and the
            // read-back attributes in agreement for the whole window before
            // a real redraw answers.
            chip: resolveMineCalendarChip({ ...bar, start: span.startDate, due: span.dueDate }, merged.people, merged.labels, spaceContext),
            segment: { cells: 1, starts: ymd === span.startDate, ends: ymd === span.dueDate },
          };
        }
      } else if (inOriginal) {
        out[laneIndex] = null;
      }
    }

    return out;
  }

  const chipVocabulary: MineCalendarChipVocabulary = {
    rowMenu: t('row_menu'),
    typeMilestone: t('type_milestone'),
    typeApproval: t('type_approval'),
    // `calendarChrome.grid.googleEvent` — resolved server-side (`MineScreen::
    // calendarChrome()`'s own note on why the grid's five words ride here
    // rather than the `js` group); no `t()` stand-in needed any more.
    googleEvent: chrome.grid.googleEvent,
    timeBlock: t('time_block'),
    repeats: t('repeat'),
    timeBlockDone: t('time_block_done'),
    priorityUrgent: t('priority_urgent'),
    priorityHigh: t('priority_high'),
    priorityMedium: t('priority_medium'),
    priorityLow: t('priority_low'),
  };

  const gridVocabulary: MineCalendarGridVocabulary = {
    // `chrome.grid.openDay`/`.addTaskOn` still hold their own `:date`
    // placeholder — `props.ts`'s own docblock: "substitute at the cell",
    // since resolving one sentence per day server-side would put 35 (month)
    // or 365 (year, unread here) near-identical strings on the wire.
    openDayAriaLabel: (date) => chrome.grid.openDay.replace(':date', date),
    taskCountLabel: (count) => tChoice('task_count', count),
    addTaskAriaLabel: (date) => chrome.grid.addTaskOn.replace(':date', date),
    addTask: t('add_task'),
    noDueDate: chrome.grid.noDueDate,
    undatedDropHint: chrome.grid.undatedDropHint,
  };

  // ⚠️ THE ARRANGE PANEL'S OWN WORDS — calendar-scroll plan, decision E,
  // steps 3 and 4. `close`/`dropHint` are reused verbatim rather than
  // duplicated (`t('close_panel')` already exists, and
  // `chrome.grid.undatedDropHint` is the exact sentence the pile always drew
  // for an empty zone).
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

  // ⚠️ THE MINI MONTH (step 4) — `web/app/mine/arrangeMonthCalc.ts`'s own
  // portable calc plus the reader's own language; `monthAnchor` is a `Y-m-d`
  // INSIDE the window on screen right now, never "today" (the panel re-seeds
  // to it whenever the window changes underneath it).
  //
  // ⚠️ MEMOISED (step 4 fix round) — `buildArrangeMonthCalc()` walks six
  // portable weekday sums; rebuilding it on every render of a component that
  // already re-renders on each drag frame (`chipDueOverride`/`spanOverride`)
  // is wasted work for a value that only ever changes with `firstDay` (the
  // reader's region, effectively constant for the page's life) or the
  // reader's clock day rolling over.
  const arrangeMonthCalcInstance = useMemo(
    () => buildArrangeMonthCalc(firstDay, page.readerNow.slice(0, 10)),
    [firstDay, page.readerNow]
  );
  const arrangeMonthAnchor = visible.calendar.anchor.slice(0, 10);

  // ⚠️ YEAR STAYS YEAR (step 4 fix round) — a mini-month pick made from the
  // year view used to fall through to the `month=` branch below, landing the
  // reader on month mode for a pick that started in year. `CalendarWindow
  // ::next()`/`::previous()`'s own `year=YYYY` shape (`app/Services/
  // CalendarWindow.php:870`) is what a year window's own href already
  // carries, so this builds the identical query rather than inventing one —
  // month/week/days/day are unchanged, keeping whichever mode the reader was
  // already in.
  function onPickArrangeDate(ymd: string): void {
    const mounted = continuous ? store.pages.find((one) => one.key === `month:${ymd.slice(0, 7)}`) : strip ? weekHolding(ymd) : undefined;

    if (mounted !== undefined) {
      store.scrollToPage(mounted.key);

      return;
    }

    const href =
      mode === 'year'
        ? mineCalendarHref(page.url, `cal=year&year=${ymd.slice(0, 4)}`)
        : mode === 'week'
          ? mineCalendarHref(page.url, `cal=week&week=${ymd}`)
          : mineCalendarHref(page.url, `cal=month&month=${ymd.slice(0, 7)}`);

    router.visit(href, { preserveState: true });
  }

  // ⚠️ HOISTED, THE SAME WAY `FilterPicker.tsx`'s OWN `hoistFloating` IS —
  // the panel's own `overflow-y: auto` (step 3, `shared/mine.css`) would
  // otherwise clip the "All lists" listbox exactly the way Filter's scroll
  // box clips its Add-filter menu. `data-mine-floating` is scoped to what
  // THIS host hoists, never `HoistedPanel`'s own shared `data-popover-open`
  // — see `FilterPicker.tsx`'s identical docblock.
  const hoistArrangeMenu = useCallback(
    (node: React.ReactNode) => (
      <HoistedPanel>
        <div data-mine-floating>{node}</div>
      </HoistedPanel>
    ),
    []
  );

  /** A Google chip's own press opens the shared meeting dialog (`EventDetailDialogHost`); only a Google chip ever calls this. */
  function onOpenEvent(eventId: string): void {
    openEventDetail(eventId);
  }

  /** A block's press opens the task it names, when this reader can still see it — `AgendaHost.tsx`'s own lookup of the wire chip's `open_url`, which the Tier A shape does not carry. A bare block presses to nothing. */
  function onOpenBlock(blockId: string): void {
    const found = Object.values(merged.scheduleByDate).flat().find((wire) => wire.type === 'time_block' && String(wire.block_id ?? '') === blockId);

    if (found?.open_url !== undefined && found.open_url !== null) {
      router.visit(found.open_url);
    }
  }

  /** The ⋯ (and the phone's long press) on a chip the list draws — a task's row menu, a meeting's; a block has no ⋯ and opens its menu by right-click. */
  function onChipRowMenu(chip: MineCalendarChipShape, date: string): void {
    // A running item is drawn on two rows: the menu belongs to the row pressed.
    const scope = document.querySelector(`[data-mine-cal-day="${date}"]`) ?? document;

    if (chip.taskId !== null) {
      rowMenu.onRowMenu(chip.taskId, scope);

      return;
    }

    if (chip.eventId !== null) {
      openMineCalendarEventMenu(chip.eventId, scope);
    }
  }

  // The list opens at today: after a seed (a visit, never a redraw) whose page
  // holds today, scroll to the first row at or after it.
  useLayoutEffect(() => {
    const { gridStart, gridEnd } = store.pages[0].props.calendar;

    if (mode === 'schedule' && scheduleToday >= gridStart.slice(0, 10) && scheduleToday <= gridEnd.slice(0, 10)) {
      scrollToScheduleDay(scheduleToday);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.epoch, mode]);

  function renderComposer(ymd: string): React.ReactNode {
    if (create.draft === null || create.draft.day !== ymd) return null;

    return (
      <QuickCreateDayAnchor
        day={ymd}
        title={create.draft.title}
        description={create.draft.description}
        priority={create.draft.priority}
        spaces={onSpacePage ? null : quickSpaces}
        spaceId={create.draft.spaceId}
        fields={quickFields}
        busy={create.draft.busy}
        focusToken={create.draft.focusToken}
        timeFormat={clock}
        icon={icon}
        accessibilityLabel={t('tasks')}
        vocabulary={quickCreateVocabulary(t)}
        onChangeTitle={create.onChangeTitle}
        onChangeDescription={create.onChangeDescription}
        onChangePriority={create.onChangePriority}
        onChangeSpace={create.onChangeSpace}
        onSubmit={create.submit}
        onClose={create.closeComposer}
        notice={create.draft.notice}
        testID="mine-cal-quick-create"
      />
    );
  }

  /** The mounted strip pane whose week holds `ymd`. */
  function weekHolding(ymd: string): (typeof store.pages)[number] | undefined {
    return store.pages.find((one) => one.props.calendar.gridStart.slice(0, 10) <= ymd && ymd <= one.props.calendar.gridEnd.slice(0, 10));
  }

  /**
   * A nav href — scrolled to where the continuous month already has that
   * page mounted (`j`/`k`/PageUp/PageDown/‹ ›: the visible page's neighbour;
   * `t`: today's page), visited otherwise (which re-seeds the store).
   */
  function goTo(href: string): void {
    if (scrolls || strip) {
      // From the pane a smooth turn is still heading to: `››` is two weeks.
      const at = store.pages.indexOf(store.aimed());
      const today = scheduleToday;
      // ⚠️ STEP 6 — the SAME key `calendarWindowKey()` would build for
      // today's own window, restated rather than imported: that helper takes
      // a full `calendar` object and this only ever needs the mode/today
      // pair. Month, year and the Agenda list are the `scrolls` modes.
      const todayKey = mode === 'year' ? `year:${today.slice(0, 4)}` : `${mode === 'schedule' ? 'schedule' : 'month'}:${today.slice(0, 7)}`;

      // Today on the list is today's ROW (the first at or after it), not its month's top.
      // ‹ › into today's month share Today's href: they land on that month's top, so they win the tie.
      if (mode === 'schedule' && href === chrome.nav.today.href && href !== chrome.nav.next.href && href !== chrome.nav.previous.href && store.pages.some((one) => one.key === todayKey) && scrollToScheduleDay(today.slice(0, 10))) {
        return;
      }

      const target =
        href === chrome.nav.next.href
          ? store.pages[at + 1]
          : href === chrome.nav.previous.href
            ? store.pages[at - 1]
            : href === chrome.nav.today.href
              ? strip
                ? weekHolding(today.slice(0, 10))
                : store.pages.find((one) => one.key === todayKey)
              : undefined;

      if (target !== undefined) {
        store.scrollToPage(target.key);

        return;
      }
    }

    router.visit(href, { preserveState: true });
  }

  function onStepWindow(direction: -1 | 1): void {
    goTo(direction === -1 ? chrome.nav.previous.href : chrome.nav.next.href);
  }

  // ⚠️ EXTRACTED FROM `renderLink`'s OWN `onClick` — calendar-scroll plan,
  // decision F. `MineCalendarDetails`'s mode links post the new window here
  // before they navigate (parity review #8's own fix, this file's top
  // docblock on `renderLink`); `useMineCalendarKeys`'s `d`/`w`/`m`/`y` call
  // this SAME function so a keyboard mode switch does exactly what clicking
  // the link does, never a second copy of the POST.
  function switchCalendarMode(mode: string, href: string): void {
    // ⚠️ NO `details` — a mode switch is not a choice of details, and posting
    // the ones on screen would pin whatever workspace default the reader was
    // shown into a row of their own (`PreferenceController::calendar()`).
    void post('/preferences/calendar', { mode, span: page.calendar.span }, undefined, true);
    router.visit(href, { preserveState: true });
  }

  // ⚠️ THE LIST'S TODAY IS NEVER INERT: `chrome.nav.here` is "this month holds
  // today", true for a reader who scrolled to the 28th — and `t` / the pill
  // must still take them back to today's row (`goTo`).
  const nav = mode === 'schedule' ? { ...chrome.nav, here: false } : chrome.nav;

  useMineCalendarKeys({
    nav,
    modes: chrome.details.modes,
    onNavigate: goTo,
    onSwitchMode: switchCalendarMode,
  });

  // Decision G, step 9 — a pinch steps year ↔ month ↔ week ↔ days.
  useMineCalendarModeZoom(containerNode, {
    mode,
    span: page.calendar.span,
    anchor: () => visible.calendar.anchor.slice(0, 10),
    onZoom: (to, query) => switchCalendarMode(to, mineCalendarHref(page.url, query)),
  });

  const detailModes: MineCalendarViewMode[] = chrome.details.modes.map((entry) => ({
    mode: entry.key as MineCalendarViewMode['mode'],
    label: entry.label,
    glyph: entry.icon,
    href: entry.href,
  }));

  // ⚠️ `pointsAtBladeCalendarWindow()` IS GONE — stage 4b, batch H. Server
  // review #1's own fix (a `cal=day`/`cal=days` link had to be a real
  // document load, never `router.visit()`, because `@inertiajs/core@3.7.0`'s
  // `handleNonInertiaResponse()` opens the error dialog on a non-Inertia 200
  // rather than falling back) existed only because those two windows still
  // answered plain Blade HTML. `MyTasksController::rendersReact()` now
  // answers React for all five `CalendarWindow` modes (`AgendaHost.tsx` is
  // day/days' own host), so every link this file builds is an ordinary
  // Inertia visit again — including the three call sites below, which no
  // longer special-case anything.
  const renderLink = (
    href: string,
    content: React.ReactNode,
    options?: {
      accessibilityLabel?: string;
      title?: string;
      testID?: string;
      ariaCurrent?: boolean;
      dataSet?: Record<string, string | number>;
      onKeyDown?: (event: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; preventDefault: () => void }) => void;
      onFocus?: () => void;
      /**
       * ⚠️ A REAL DOCUMENT LOAD, NEVER `router.visit` — seams review #2.
       * `pointsAtBladeCalendarWindow()` was deleted (rightly: every calendar
       * window this file links to is React now), and "Plan my day" went with
       * it. `/plan` is still Blade (contract §7), and an Inertia visit that
       * gets a plain HTML 200 back does not fall back to a full load — it
       * opens the error dialog. Measured on the running page: `{ errDialog:
       * true, hasPlanBody: false }`.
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
      onFocus={options?.onFocus}
      onKeyDown={(event) => {
        options?.onKeyDown?.({
          key: event.key,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          preventDefault: () => event.preventDefault(),
        });
      }}
      onClick={handleVisit(href, (target) => {
        // ⚠️ PARITY REVIEW #8 — `calendar-view.js:120-175`'s own
        // mode-click handler posts the new window to
        // `/preferences/calendar` before it navigates, `keepalive`,
        // because the document that started the request is about to
        // unload. `MineCalendarDetails.tsx` already stamps every mode
        // link with `dataSet.calendarMode` (contract's own vocabulary
        // is silent on it, but nothing else reads it either); without
        // this, switching Month to Week and coming back to `/mine`
        // showed Month again, exactly the bug that attribute exists to
        // prevent. `detailsToggle.wanted()` — the reader's LIVE toggle
        // state — not `page.details`, matching vanilla's own
        // `control.wanted()` read on the same click.
        if (options?.fullLoad === true) {
          window.location.assign(target);

          return;
        }

        const calendarMode = options?.dataSet?.calendarMode;

        if (typeof calendarMode === 'string' && calendarMode !== '') {
          switchCalendarMode(calendarMode, target);

          return;
        }

        goTo(target);
      })}
      {...(options?.dataSet !== undefined ? attrsFromDataSet(options.dataSet) : {})}
    >
      {content}
    </a>
  );

  const renderGridLink = (
    href: string,
    content: React.ReactNode,
    options: {
      ariaLabel: string;
      tabIndex: number;
      onKeyDown: (event: { key: string; preventDefault: () => void }) => void;
      ref: (node: { focus?: () => void } | null) => void;
      testID?: string;
      dataSet?: Record<string, string | number>;
    }
  ): React.ReactNode => (
    <a
      href={href}
      aria-label={options.ariaLabel}
      tabIndex={options.tabIndex}
      data-testid={options.testID}
      ref={(node) => options.ref(node)}
      onKeyDown={(event) => options.onKeyDown({ key: event.key, preventDefault: () => event.preventDefault() })}
      onClick={handleVisit(href, (target) => router.visit(target, { preserveState: true }))}
      {...(options.dataSet !== undefined ? attrsFromDataSet(options.dataSet) : {})}
    >
      {content}
    </a>
  );

  const yearRenderLink = (
    href: string,
    content: React.ReactNode,
    options?: {
      accessibilityLabel?: string;
      title?: string;
      testID?: string;
      tabIndex?: number;
      dataSet?: Record<string, string | number>;
      onKeyDown?: (event: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; preventDefault: () => void }) => void;
      onFocus?: () => void;
      refCallback?: (node: { focus?: () => void } | null) => void;
    }
  ): React.ReactNode => (
    <a
      href={href}
      title={options?.title}
      aria-label={options?.accessibilityLabel}
      tabIndex={options?.tabIndex}
      data-testid={options?.testID}
      ref={options?.refCallback}
      onFocus={options?.onFocus}
      onKeyDown={(event) => {
        options?.onKeyDown?.({
          key: event.key,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          preventDefault: () => event.preventDefault(),
        });
      }}
      // ⚠️ EVERY `hrefForDay` LINK WAS ONCE `cal=day`, SERVER REVIEW #1's OWN
      // FULL-LOAD SPECIAL CASE — the year's 365 day squares were the largest
      // single surface it reached (confirmed live in the DOM at the time:
      // `dayLinkCount: 365`). Gone along with `pointsAtBladeCalendarWindow()`
      // itself now that `AgendaHost.tsx` renders `cal=day` in React too — a
      // year cell is an ordinary Inertia visit like every other link here.
      onClick={handleVisit(href, (target) => router.visit(target, { preserveState: true }))}
      {...(options?.dataSet !== undefined ? attrsFromDataSet(options.dataSet) : {})}
    >
      {content}
    </a>
  );

  // ⚠️ `mineBoardScope` RIDES ALONGSIDE `mineCalScope` — see this file's own
  // top docblock on why `useMineCalendarDetailsToggle`'s CSS gate is reused
  // from the board's own shipped `[data-mine-board-scope]` rule rather than
  // waiting on a second, `[data-mine-cal-scope]`-keyed copy of the same five
  // `data-fact` rules in `app.css` (the lead's file). `details`/`detailsOther`
  // are an initial snapshot only — `useMineCalendarDetailsToggle`'s own mount
  // effect overwrites `data-details` the moment it runs, matching
  // `useMineCardDetails.ts`'s identical `useEffect`-timed redraw (a single
  // frame's possible flash is the same, already-accepted trade that hook
  // makes).
  //
  // ⚠️ `menuOffers: 'dates ranks'` — PARITY REVIEW #2, same defect as drag
  // review #2's own numbering coincidence, unrelated fix. `calendar.blade.php:63`
  // declares `data-menu-offers="dates ranks{{ $timeBlocks ? ' plan' : '' }}"`
  // with a comment on why the VIEW states it: this screen has no date field
  // and no priority select of its own, so `web/menu/row.ts`'s `offers('dates')`/
  // `offers('ranks')` gate the chip menu's ONLY controls for either fact — the
  // quick-deadline strip and the `Priority ▸` row. An empty string matched
  // neither token and silently dropped both from every calendar chip's menu.
  // No `plan` token: `$timeBlocks` (`MyTasksController.php`'s own `$onAClock`)
  // is true only for `cal=day`/`cal=days` — stage 4b, still Blade — so it is
  // always false for the three windows this file draws; "Plan time…" writes a
  // time block, and a month/week/year cell draws no block for that act to
  // show on.
  const scopeDataSet = {
    mineCalScope: '',
    mineBoardScope: '',
    details: detailScopeValue(detailsToggle.wanted()),
    detailsOther: page.details.filter((key) => !page.detailChoices.includes(key)).join(' '),
    menuOffers: 'dates ranks',
  };

  // ── The continuous month's own pieces — step 5.
  const continuousMonth = { monthLabel: (ymd: string) => scheduleLabels(pageLocale()).monthNameOnly(Number(ymd.slice(5, 7))).slice(0, 3) };

  /** `onEdge` — ArrowUp/Down past a page's first/last row lands on the same weekday in the neighbouring page, if it is mounted. */
  function focusDayLink(ymd: string): void {
    document.querySelector<HTMLElement>(`[data-mine-cal-day="${ymd}"] a[tabindex]`)?.focus();
  }

  /**
   * `MineYearGrid`'s own `onEdge` — step 6. A PageUp from January, a
   * PageDown from December, or an Arrow off the 1st/31st lands on a `ymd`
   * outside the year on screen. Focuses that day's cell when its year is
   * already mounted (the store's own ±3-page reach usually has it) — its
   * `onFocus` moves the roving stop; otherwise this is exactly
   * `onPickArrangeDate`'s own fallback — an ordinary visit, which re-seeds
   * the store on the year the reader asked to move to. Reads the live DOM,
   * never `store.pages`: this runs from inside a memoised
   * `CalendarPageGrid` whose closure is as old as that page.
   */
  function focusYearDayLink(ymd: string): void {
    const cell = document.querySelector<HTMLElement>(`[data-mine-cal-page] [data-mine-year-day="${ymd}"]`);

    if (cell !== null) {
      cell.focus();

      return;
    }

    router.visit(mineCalendarHref(page.url, `cal=year&year=${ymd.slice(0, 4)}`), { preserveState: true });
  }

  /** The span overrides a page's `[first, last]` draws — its candidate range or its bar's own — so a drag frame re-renders only the page(s) under it (M13). */
  function spanOverrideTouching(first: string, last: string): string {
    const out: string[] = [];

    for (const [taskId, span] of spanOverride) {
      const bar = dictGet(merged.barChips, taskId);
      const candidate = span !== null && span.startDate <= last && span.dueDate >= first;
      const original = bar !== undefined && (bar.start ?? bar.due ?? '') <= last && (bar.due ?? '') >= first;

      if (candidate || original) out.push(`${taskId}:${span?.startDate}:${span?.dueDate}`);
    }

    return out.join(',');
  }

  const pageStyles = StyleSheet.create({
    // The weekday banner, once over every page — `MineCalendarGrid`'s own
    // `dow`/`dowText`, which `continuous` rows do not draw.
    banner: { flexDirection: 'row', gap: 1, backgroundColor: tokens['surface-2'] },
    bannerCell: { flex: 1, minWidth: 0, paddingTop: 8, paddingHorizontal: 9.6, paddingBottom: 4.8 },
    bannerText: { fontFamily: tokens['font-sans'], fontSize: 10.56, fontWeight: '800', letterSpacing: 0.95, textTransform: 'uppercase', textAlign: 'center', color: tokens.faint },
    retry: { alignSelf: 'center', marginVertical: 16, paddingVertical: 6, paddingHorizontal: 12 },
    retryText: { fontFamily: tokens['font-sans'], fontSize: 13, fontWeight: '600', color: tokens.accent },
    // ⚠️ STEP 6 — ONE PER MOUNTED YEAR PAGE (decision B, "Year"). Month draws
    // none at all (§7 H); a year needs one, since nothing else on a
    // continuous scroll of them says which year a given block is.
    yearHeading: { fontFamily: tokens['font-sans'], fontSize: 20, fontWeight: '700', color: tokens.ink, marginTop: 24, marginBottom: 4 },
  });

  const scheduleWords = chrome.scheduleWords ?? { empty: '', quiet: '', allDay: '' };

  const body =
    mode === 'schedule' ? (
      <View id="tasks-mine-calendar-scope" dataSet={scopeDataSet}>
        <DetailFieldStyles choices={detailKeys} details={detailsToggle.wanted()} />
        {/* One `MineScheduleList` per mounted page, under its month's heading (D10);
            each draws the days of `scheduled` that fall in its own month. */}
        {store.pages.map((one, at) => {
          const quiet = quietNotes(store.pages);
          const first = one.props.calendar.gridStart.slice(0, 10);
          const last = one.props.calendar.gridEnd.slice(0, 10);
          const words = one.props.calendarChrome.scheduleWords ?? scheduleWords;
          const noteBefore = at === 0 && quiet.before ? scheduleWords.quiet : undefined;
          const noteAfter = at === store.pages.length - 1 && quiet.after ? scheduleWords.quiet : undefined;

          return (
            <CalendarPageGrid
              key={one.key}
              pageKey={one.key}
              stale={one.stale}
              deps={[one, merged, pendingIds, tokens, clock, scheduleToday, words.allDay, words.empty, noteBefore, noteAfter, store.pages.length]}
              render={() => (
                <MineScheduleList
                  heading={one.props.calendarChrome.nav.label}
                  days={scheduled.filter((day) => day.date >= first && day.date <= last)}
                  calc={calc}
                  monthShort={continuousMonth.monthLabel}
                  clock={clock}
                  today={scheduleToday}
                  words={{ allDay: words.allDay, empty: words.empty }}
                  noteBefore={noteBefore}
                  noteAfter={noteAfter}
                  chipVocabulary={chipVocabulary}
                  icon={icon}
                  isPending={(taskId) => pendingIds.has(taskId)}
                  onOpenTask={rowMenu.onOpenTask}
                  onOpenEvent={onOpenEvent}
                  onOpenBlock={onOpenBlock}
                  onRowMenu={onChipRowMenu}
                  testID={`mine-schedule-${one.key}`}
                />
              )}
            />
          );
        })}
        {store.failed && (
          <Pressable role="button" onPress={() => router.visit(window.location.href)} style={pageStyles.retry} dataSet={{ mineCalRetry: '' }} testID="mine-calendar-retry">
            <Text style={pageStyles.retryText}>
              {icon('fas fa-rotate-right')} {t('load_failed')}
            </Text>
          </Pressable>
        )}
      </View>
    ) : mode === 'year' ? (
      <View id="tasks-mine-calendar-scope" dataSet={scopeDataSet}>
        <DetailFieldStyles choices={detailKeys} details={detailsToggle.wanted()} />
        {/* ⚠️ STEP 6 — ONE `MineYearGrid` PER MOUNTED YEAR PAGE, under its own
            `yearLabel` heading (decision B, "Year"): the continuous month
            draws no heading at all (§7 H), but a year page needs one — there
            is nothing else on screen naming which year a given block is.
            `calendarChrome`/`year` are read off EACH PAGE's own props, never
            `chrome`/`page.year` (the visible page's, painted first) — the
            exact "chrome follows the visible page" rule decision B1 states,
            restated per-page here because every mounted year draws its own
            heading, not only the one on screen. */}
        {store.pages.map((one) => {
          const year = one.props.year;

          if (year === null || year === undefined) return null;

          const pageChrome = one.props.calendarChrome;

          return (
            <CalendarPageGrid
              key={one.key}
              pageKey={one.key}
              stale={one.stale}
              deps={[one, tokens]}
              render={() => (
                <>
                  <Text role="heading" aria-level={1} style={pageStyles.yearHeading} dataSet={{ mineCalYearHeading: '' }} testID={`mine-year-grid-${one.key}-heading`}>
                    {pageChrome.nav.label}
                  </Text>

                  <MineYearGrid
                    year={year}
                    yearLabel={pageChrome.nav.label}
                    keysHint={pageChrome.grid.year?.keys ?? ''}
                    describeCell={(cell: MineYearCell) => `${cell.label} — ${tChoice('task_count', cell.count)}`}
                    hrefForDay={(cell) => mineCalendarHref(page.url, `cal=week&week=${cell.key}`)}
                    hrefForMonth={(monthKey) => mineCalendarHref(page.url, `cal=month&month=${monthKey}`)}
                    renderLink={yearRenderLink}
                    autoFill
                    onEdge={focusYearDayLink}
                    testID={`mine-year-grid-${one.key}`}
                  />
                </>
              )}
            />
          );
        })}
        {store.failed && (
          <Pressable role="button" onPress={() => router.visit(window.location.href)} style={pageStyles.retry} dataSet={{ mineCalRetry: '' }} testID="mine-calendar-retry">
            <Text style={pageStyles.retryText}>
              {icon('fas fa-rotate-right')} {t('load_failed')}
            </Text>
          </Pressable>
        )}
      </View>
    ) : (
      <View id="tasks-mine-calendar-scope" dataSet={scopeDataSet}>
        <DetailFieldStyles choices={detailKeys} details={detailsToggle.wanted()} />
        <View style={layoutStyles.arrangeLayout} dataSet={{ mineArrangeLayout: '' }}>
        <View style={layoutStyles.arrangeMain} dataSet={{ mineArrangeMain: '' }}>
        {continuous && (
          <div data-mine-cal-banner="" style={BANNER_STYLE}>
            <View style={pageStyles.banner}>
              {Array.from({ length: 7 }, (_unused, at) => ((firstDay - 1 + at) % 7) + 1).map((iso) => (
                <View key={iso} style={pageStyles.bannerCell}>
                  <Text style={pageStyles.bannerText}>{calc.weekdayShort(iso)}</Text>
                </View>
              ))}
            </View>
          </div>
        )}
        {(() => {
        // ⚠️ STEP 7 — week ≥641px draws every page side by side in the strip;
        // under it, only the visible page (today's stacked column, §7 PW).
        const grids = (mode === 'week' && !strip ? [store.visible] : store.pages).map((one) => {
          const weeks = merged.weeks[one.key] ?? [];

          if (weeks.length === 0) return null;

          const first = weeks[0][0];
          const last = weeks[weeks.length - 1][6];
          const draft = create.draft !== null && create.draft.day >= first && create.draft.day <= last ? create.draft : null;

          return (
            <CalendarPageGrid
              key={one.key}
              pageKey={one.key}
              stale={one.stale}
              deps={[one, merged, chipDueOverride, spanOverrideTouching(first, last), pendingIds, draft, quickSpaces, quickFields?.choices, quickFields?.attachDisabled, chrome, store.visible.key, tokens, arrange.due, page.canEdit]}
              render={() => (
                <MineCalendarGrid
                  // ⚠️ NOW REAL — the lead wired `pending` through
                  // `MineCalendarChip`/`MineCalendarGrid` after this batch reported
                  // the set was being kept and never drawn. A write we deliberately
                  // send through the offline queue has to say so on the chip.
                  isPending={(taskId: number) => pendingIds.has(taskId)}
                  mode={mode as 'month' | 'week'}
                  gridStart={weeks[0][0]}
                  gridEnd={weeks[weeks.length - 1][6]}
                  anchorMonth={one.props.calendar.anchor.slice(0, 7)}
                  continuous={continuous ? continuousMonth : undefined}
                  onEdge={continuous ? focusDayLink : undefined}
                  today={(page.calendar.now ?? page.readerNow).slice(0, 10)}
                  firstDay={firstDay}
                  clock={clock}
                  calc={calc}
                  canEdit={page.canEdit}
                  chipsFor={chipsFor}
                  spanRowsFor={spanRowsFor}
                  dayCountFor={dayCountFor}
                  chipVocabulary={chipVocabulary}
                  vocabulary={gridVocabulary}
                  icon={icon}
                  renderLink={renderGridLink}
                  weekHrefFor={(ymd) => mineCalendarHref(page.url, `cal=week&week=${ymd}`)}
                  dayHrefFor={(ymd) => mineCalendarHref(page.url, `cal=day&day=${ymd}`)}
                  onStepWindow={onStepWindow}
                  onAddDay={page.canEdit ? (ymd) => create.openComposer(ymd) : undefined}
                  composerFor={create.draft?.day ?? null}
                  endGrip
                  renderComposer={renderComposer}
                  onOpenTask={rowMenu.onOpenTask}
                  onOpenEvent={onOpenEvent}
                  // ⚠️ TWO KINDS OF CHIP DRAW A ⋯ HERE, AND ONLY ONE OF THEM WAS
                  // ANSWERED. `MineCalendarChip.tsx:349`'s own gate is `offerRowMenu
                  // && (isTask || isGoogle) && segment === null` — ported verbatim
                  // from `calendar-chip.blade.php:133` — so a Google meeting on this
                  // grid has ALWAYS been drawn with a ⋯ beside it, and until this line
                  // pressing it did nothing at all: the branch above tested `taskId`
                  // and returned. On Blade the same button worked, through
                  // `web/menu/row.ts`'s own delegated `[data-row-menu]` click
                  // listener; on a Tier A chip that listener never sees the press,
                  // because `PressResponder.onClick` calls `stopPropagation()`
                  // unconditionally before it looks at `onPress`. So this is the
                  // inverted bridge `seams.ts`'s `openRowMenu` docblock describes,
                  // one identity along.
                  //
                  // ⚠️ A DIFFERENT OPENER, NOT `rowMenu.onRowMenu` WITH THE EVENT'S
                  // ID. `openRowMenu` fills the TASK list off `stateOf()`, which reads
                  // `data-task-id` — a meeting carries `data-event-id` and never that
                  // — so it would draw nothing and look answered. `openEventRowMenu`
                  // fills `eventItemsFor()`, which is the three things this product
                  // can do with a meeting.
                  //
                  // ⚠️ A TIME BLOCK IS ABSENT FROM THIS FORK BECAUSE IT HAS NO BUTTON
                  // — the gate above renders none for one, on Blade and here alike.
                  // Its only door on this grid is the right-click, which
                  // `BLOCK_TARGETS` answers through the `data-today-row` this host
                  // stamps. See `web/app/mine/__tests__/mineCalendarRowMenu.test.ts`,
                  // which proves the absence rather than assuming it.
                  onRowMenu={(chip) => {
                    if (chip.taskId !== null) {
                      rowMenu.onRowMenu(chip.taskId);

                      return;
                    }

                    if (chip.eventId !== null) {
                      openMineCalendarEventMenu(chip.eventId);
                    }
                  }}
                  testID="mine-calendar"
                />
              )}
            />
          );
        });

        return strip ? <CalendarStrip>{grids}</CalendarStrip> : grids;
        })()}
        {store.failed && (
          <Pressable role="button" onPress={() => router.visit(window.location.href)} style={pageStyles.retry} dataSet={{ mineCalRetry: '' }} testID="mine-calendar-retry">
            <Text style={pageStyles.retryText}>
              {icon('fas fa-rotate-right')} {t('load_failed')}
            </Text>
          </Pressable>
        )}
        </View>

        {/* ⚠️ decision E — replaces the grid's own inline "No due date" pile
            (`undated` above is now unread by `MineCalendarGrid`, which draws
            nothing for it — M8's own "web stops passing it"). Lives INSIDE
            `#tasks-mine-calendar-scope`, the same container `chipDrag.ts`/
            `spanDrag.ts` are armed on, so its `[data-mine-cal-undated]` zone
            is reachable by the one chip engine with no selector change. */}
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
          onRowMenu={(chip) => {
            if (chip.taskId !== null) {
              rowMenu.onRowMenu(chip.taskId);

              return;
            }

            if (chip.eventId !== null) {
              openMineCalendarEventMenu(chip.eventId);
            }
          }}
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
    );

  // ⚠️ MOVED IN-COMPONENT, WHERE THIS FILE'S OWN PRIOR COMMENT SAID IT COULD
  // NOT BE. `styles` used to sit at module scope, "PLAIN VALUES, NO tokens…
  // no other Tier B host in this tree reaches for it" — true only because a
  // hook cannot be called outside a component; `useTokens()` above is the
  // fix, and every key below reads the real font/colour tokens exactly as
  // `AgendaHost.tsx`'s own in-component styles already do.
  const styles = StyleSheet.create({
    navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
    planButton: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    planLabel: { color: tokens['ink-soft'], fontFamily: tokens['font-sans'], fontSize: 12.8, fontWeight: '600' },
    truncated: { fontFamily: tokens['font-sans'], fontSize: 12, marginTop: 8 },
  });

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
              testID="mine-calendar-modes"
            />

            <span data-mine-arrange-tool="" />
            {/* ⚠️ YEAR HAS NO DETAILS TRIGGER — decision C: a year offers no
                chip for a fact to go on (`chrome.details.choices` arrives
                `[]`), so this component is not rendered at all rather than
                drawn with an empty switch list. The wrapper below is the
                anchor popovers step 2's CSS keys on
                (`data-picker-anchor="tasks-calendar-details"`). */}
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
                  testID="mine-calendar-details"
                />
              </div>
            )}

            {/* ⚠️ PARITY REVIEW #18 — `my-tasks.blade.php:411-418`'s "Plan my
                day" is the LAST item of the TOOLBAR's own tool cluster, an
                icon+label pair with a tooltip, "where a door OUT of this
                screen belongs". It had drifted into the nav row below as bare
                text with its glyph unread. `chrome.plan.glyph` is on the wire
                (`props.ts:1670`) — reading it here is the whole of the fix;
                the toolbar placement (this portal) is the other half. */}
            {/* ⚠️ ABSENT ON A BOARD — PlannerPageTest's regression fix. `/plan`
                is personal and single-reader; `MineScreen::calendarChrome()`
                now omits `plan` entirely on a board (gated on `$space !== null`),
                so `chrome.plan` is `undefined` there and reading `.href` off it
                would throw. Skip the whole item rather than draw a dead link. */}
            {chrome.plan &&
              renderLink(
                chrome.plan.href,
                <View style={styles.planButton}>
                  <Text style={{ color: tokens['ink-soft'] }}>{icon(chrome.plan.glyph)}</Text>
                  <Text style={styles.planLabel} dataSet={{ pickerLabel: '' }}>
                    {chrome.plan.label}
                  </Text>
                </View>,
                { title: chrome.plan.label, accessibilityLabel: chrome.plan.label, dataSet: { mineCalPlan: '' }, testID: 'mine-calendar-plan', fullLoad: true }
              )}
          </>,
          viewToolSlot
        )}

      {mode === 'month' && <CalendarMonthOverflow />}
      <div style={NAV_STYLE}>
      <View dataSet={{ mineCalNavRow: '' }} style={styles.navRow} onLayout={(event) => setNavHeight(event.nativeEvent.layout.height)}>
        <MineCalendarNav
          label={chrome.nav.label}
          previous={chrome.nav.previous}
          next={chrome.nav.next}
          current={chrome.nav.today}
          here={nav.here}
          span={null}
          renderLink={renderLink}
          icon={icon}
          testID="mine-calendar-nav"

        />
      </View>
      </div>

      <div style={{ display: 'contents', '--mine-cal-nav-h': `${navHeight}px` } as React.CSSProperties}>{body}</div>

      {visible.truncatedNote !== null && (
        <Text dataSet={{ mineCalTruncated: '' }} testID="mine-calendar-truncated" style={styles.truncated}>
          {visible.truncatedNote}
        </Text>
      )}
    </>
  );
}

/** `dataSet`'s own `data-`+kebab-case rule, restated for a plain DOM `<a>` this file builds itself — `packages/ui/primitives.tsx:104-105`'s rule, ported so `renderLink`'s callers can pass `dataSet` the same way every Tier A caller already does. */
function attrsFromDataSet(dataSet: Record<string, string | number>): Record<string, string | number> {
  const out: Record<string, string | number> = {};

  for (const [key, value] of Object.entries(dataSet)) {
    const attr = `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

    out[attr] = value;
  }

  return out;
}
