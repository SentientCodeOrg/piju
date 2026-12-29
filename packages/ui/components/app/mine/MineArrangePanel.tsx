/**
 * The Arrange panel — TickTick's own idea, replacing the "No due date" pile
 * `MineCalendarGrid.tsx`/`AgendaHost.tsx` used to draw inline
 * (`dev-docs/2026-09-26-calendar-scroll-and-arrange.md`, decision E, steps 3
 * and 4). Docked as the calendar's own right column at ≥760px of the SCOPE's
 * own width (a `@container` question, the host's stylesheet); an overlay,
 * closed by default, below it (§7 P).
 *
 * ⚠️ THE "NO DATE" LIST IS THE SAME `[data-mine-cal-undated]` ZONE THE PILE
 * WAS — no selector change, so `chipDrag.ts`/`agendaDrag.ts` keep dragging a
 * task onto a day from here, and a day chip dropped here still clears its
 * due date, unchanged. `MINE_CAL_CHIP_SELECTOR`'s own zone rule applies here
 * too: every chip is this zone's DIRECT child, never wrapped — grouping (List/
 * Priority) and hierarchy indentation are drawn with plain heading/spacing
 * `Text`/style, never a wrapping `View` around a subset of them, or the
 * engine's `insertBefore` throws the moment a chip is dropped in
 * (`MineCalendarGrid.tsx`'s own top docblock, the identical trap). The SAME
 * rule holds for `[data-mine-arrange-overdue]` below — it is not a drop
 * target (dropping onto it does nothing, decision E step 4), but its chips
 * still drag OUT onto a day like any other, so they too must stay direct
 * children of whatever draws them.
 *
 * ⚠️ STEP 4 — CONTROLLED FILTER STATE. `arrange`/`onArrangeChange` replace
 * step 3's own local `grouping`/`space` state: the host remembers this
 * reader's own Arrange (`calendar_preferences.arrange`) and both hosts POST a
 * change through `CalendarPreference::rememberArrange()`. `open`/
 * `onToggleOpen` stay a separate pair — see this file's own next paragraph —
 * because the width-based docked/overlay default is a DOM measurement
 * (`useMineArrangeOpen.ts`) neither this component nor `arrange` itself can
 * answer; the host is what folds a stored `arrange.open` into that hook's own
 * default.
 *
 * ⚠️ OPEN STATE IS STILL A SEPARATE PAIR, MEASURED BY THE HOST.
 * `open`/`onToggleOpen` are OPTIONAL and CONTROLLED when given: a plain
 * `useWindowDimensions()` width cannot tell a merely-narrow window from a wide
 * one whose scope is narrowed by the web's own sidebar or split task panel —
 * measured live, at 1024px with neither panel, this component's own scope
 * already sits at 746px, under the 759px `@container` break the stylesheet
 * keys the docked/overlay switch on. Both hosts therefore measure the REAL
 * `[data-mine-arrange-layout]` row (the same node `container-type:
 * inline-size` is set on — `web/app/mine/useMineArrangeOpen.ts`, shared by
 * both) with a `ResizeObserver` in a `useLayoutEffect`, so the real width
 * lands before the browser paints and this file's own width read is only ever
 * the UNCONTROLLED fallback — every test in this file, and any future caller
 * with nothing to measure.
 *
 * ⚠️ THE SPACE FILTER IS AN ID NOW, NOT A NAME (step 4). Step 3 grouped and
 * filtered "All lists" by the chip's own already-resolved `context` STRING,
 * disclosed as a limit: "two differently-workspaced spaces that happen to
 * share a name merge". `arrange.space` is `CalendarPreference`'s own stored
 * `int|null`, and every panel chip now carries `spaceId` (props.ts) —
 * `arrangeSpaceOptions()` keys its options by that id, `context` staying only
 * the LABEL a picker row shows. Grouping ("list") still buckets by `context`
 * — a display question this narrower fix does not need to touch.
 *
 * ⚠️ DROP-TO-CLEAR WITH THE PANEL CLOSED (§7 D) OR MID-DRAG (M1/M2). When
 * closed, this draws a toggle AND a second, always-present
 * `[data-mine-cal-undated]` strip — CSS (`shared/mine.css`) keeps the
 * strip's own width at zero outside `body.tasks-dragging`, so it costs no
 * layout space until a drag is live, and the drop zone is real (not a fake
 * or a timed reveal) at every moment a drag could land on it. When OPEN as
 * an overlay sheet (≤759px), the SAME "No date" zone below keeps that job
 * during a drag: `shared/mine.css` collapses the sheet to a full-width band
 * along the calendar's own top edge and hides everything above the zone
 * (`[data-mine-arrange-head]`/`-segment`/`-space`/`-no-date-label`/-funnel/
 * `-overdue`/`-month`), so the sheet never has to cover the days a panel
 * chip needs to land on.
 *
 * ⚠️ AND THE SAME STRIP TRICK COVERS "NO DATE" UNTICKED, OPEN (step 4). A
 * reader may untick "No date" in the funnel while keeping "Overdue" — the
 * zone still has to exist for a day chip dropped on it to clear (a drag does
 * not know or care which filters are on), so this draws the SAME empty,
 * markerless `[data-mine-cal-undated][data-mine-arrange-drop-strip]` band
 * that the CLOSED panel draws, reusing the identical CSS rule (zero-height
 * outside a drag) rather than inventing a second "collapsed but present" rule.
 * "No date" ticked draws the real heading and its chips instead, as before.
 *
 * ⚠️ OVERDUE (M7) IS ITS OWN BLOCK, `[data-mine-arrange-overdue]`, OUTSIDE
 * THE UNDATED ZONE — not part of `zoneSelector` in either drag engine, so a
 * drop there is simply refused (the engine's own `accepts()`/`dateOfZone()`
 * never resolves it), no code here has to say so. Its own chips still carry
 * `[data-mine-cal-chip][data-task-id]` and drag OUT to a day like any other.
 * `chipDrag.ts`/`agendaDrag.ts` separately refuse a drop ONTO the undated
 * zone by a chip that started in THIS block (an overdue chip dragged back
 * onto "No date" would otherwise clear a due date nobody asked to clear).
 *
 * ⚠️ HIERARCHY (step 4) NESTS WITHIN A GROUP, NEVER ACROSS ONE. `orderChips()`
 * below runs once the grouping/filter/priority-vs-list split has already
 * chosen a chip's group; a parent and child that land in different priority
 * buckets are each drawn as their own top-level row in their own bucket
 * rather than reaching across groups to reunite. One level of indentation
 * only (plan's own "keep it simple"), and a chip whose `parentId` names a
 * task NOT among the chips actually listed here (a subtask assigned to this
 * reader whose parent this reader cannot see, or one dropped by the 258 seat
 * cap) is drawn top-level — never indented under nothing.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type StyleProp } from '../../../index';

import { useTokens } from '../../../tokens';
import { MineCalendarChip, type MineCalendarChipShape, type MineCalendarChipVocabulary } from './MineCalendarChip';
import { MineInlinePicker, type MineOption } from './MineInlinePicker';
import { ScheduleCalendar, type ScheduleCalendarCalc } from '../schedule/ScheduleCalendar';

/** A focusable handle — never the DOM type itself, matching `MineColumnMenu.tsx`'s own `FocusHandle`. */
type FocusHandle = { focus: () => void };

/** Word this file does not vary itself — Tier A calls no translator. */
export interface MineArrangePanelVocabulary {
  /** `app.arrange_tasks` — the panel's own title AND the closed toggle's accessible name. */
  arrangeTasks: string;
  /** `app.arrange` — the toggle's visible word. */
  arrange: string;
  /** `app.arrange_list` — the List segment. */
  list: string;
  /** `app.arrange_priority` — the Priority segment. */
  priority: string;
  /** `app.arrange_all_lists` — the "no filter" option in the space picker. */
  allLists: string;
  /** `app.arrange_no_date` — the list's own heading AND the funnel's "No date" checkbox. */
  noDate: string;
  /** `close_panel`, reused verbatim — the head's ✕. */
  close: string;
  /** `calendarChrome.grid.undatedDropHint` — reused verbatim, same words the pile always drew. */
  dropHint: string;
  /** `app.arrange_filter` — the funnel button's accessible name. */
  filter: string;
  /** `app.arrange_overdue` — the Overdue block's own heading AND the funnel's checkbox. */
  overdue: string;
  /** `app.arrange_hide_hierarchy` — the funnel's own last row. */
  hideHierarchy: string;
  hideCompleted: string;
}

/** This reader's own Arrange filter — `CalendarPreference::canonicalArrange()`'s shape, minus `open` (a separate, host-measured pair — see this file's own top docblock). */
export interface MineArrangeFilter {
  /** `'none'` is the undated pile; `'overdue'` is opt-in. Never empty — the funnel refuses to untick the last one. */
  due: Array<'none' | 'overdue'>;
  group: 'list' | 'priority';
  /** A space id (`spaceId`), or `null` for every space. `/mine` only — a space page's own panel never offers this filter at all (`arrangeSpaceOptions()` returns one option at most there). */
  space: number | null;
  /** `false` flattens the hierarchy. */
  hierarchy: boolean;
  hideCompleted?: boolean;
}

const GLYPH = {
  toggle: 'fas fa-list-check',
  close: 'fas fa-xmark',
  filter: 'fas fa-filter',
  check: 'fas fa-check',
};

export interface MineArrangePanelProps {
  /**
   * Controlled open state — see this file's own top docblock. Omitted, this
   * component tracks its own (width-based, less accurate) default and
   * toggle; the web hosts always pass both, measuring the real scope.
   */
  open?: boolean;
  /** Paired with `open` — omitted alongside it. */
  onToggleOpen?: () => void;
  /** Every kept, undated chip — `MineCalendarGrid.tsx`'s own former `undated` prop, unfiltered; this file filters and groups it. */
  chips: MineCalendarChipShape[];
  /**
   * Every kept, OVERDUE chip — absent/`[]` for a reader whose `arrange.due`
   * excludes `'overdue'`, or on any caller with nothing to offer (every test
   * before step 4). The host is what decides this array's presence off
   * `arrange.due` alone, never off whether the wire's own `overdue` key was
   * sent — an Inertia partial reload can carry a STALE previous value of a
   * missing key, so gating on the prop's mere presence here would flash
   * yesterday's overdue list the moment a reader unticks the filter.
   */
  overdueChips?: MineCalendarChipShape[];
  /** This panel's own filter/grouping state — controlled; see `MineArrangeFilter`'s own docblock. */
  arrange: MineArrangeFilter;
  /** The reader changed the filter, the grouping, the space, or hierarchy — the host POSTs the whole thing. */
  onArrangeChange: (next: MineArrangeFilter) => void;
  chipVocabulary: MineCalendarChipVocabulary;
  vocabulary: MineArrangePanelVocabulary;
  icon: (glyph: string) => React.ReactNode;
  isPending?: (taskId: number) => boolean;
  onOpenTask: (id: number) => void;
  onRowMenu: (chip: MineCalendarChipShape) => void;
  /**
   * Draws the "All lists" listbox AND the funnel menu through this instead of
   * in place — the same `renderFloating` seam `MineInlinePicker.tsx` already
   * exposes, renamed per the plan's own decision E ("menus come in through a
   * `renderMenu` prop"). The web host passes `HoistedPanel` (Tier B, so this
   * component never touches `document` itself); `undefined` (every test, and
   * any caller with nothing to escape) draws each in place, absolutely
   * positioned under its own trigger — this panel's own `overflow-y: auto`
   * would otherwise clip it, the identical trap `MineFilterPanel.tsx`'s own
   * `renderFloating` docblock names.
   */
  renderMenu?: (node: React.ReactNode) => React.ReactNode;
  /** Draw the same focusable toggle in the host's toolbar. */
  renderToggle?: (node: React.ReactNode) => React.ReactNode;
  /**
   * The mini month at the panel's own foot (step 4) — all four absent draws
   * none, which keeps every caller before this one (and any test not
   * exercising it) unchanged. `calc`/`today` are `@piju/core/when/calendar`'s
   * six portable sums plus the reader's own language
   * (`web/app/mine/arrangeMonthCalc.ts`); `anchor` is a `Y-m-d` inside the
   * window CURRENTLY ON SCREEN — the month this seeds and re-seeds to
   * whenever the host's own window changes, never "today".
   */
  monthCalc?: ScheduleCalendarCalc;
  monthToday?: string;
  monthAnchor?: string;
  monthLabels?: { previousMonth: string; thisMonth: string; nextMonth: string };
  /** A day was picked on the mini month — the host visits that date's own window. */
  onPickDate?: (ymd: string) => void;
  testID?: string;
}

type Grouping = 'list' | 'priority';

interface ArrangeGroup {
  key: string;
  label: string | null;
  chips: MineCalendarChipShape[];
}

const PRIORITY_ORDER: MineCalendarChipShape['priority'][] = ['urgent', 'high', 'medium', 'low'];

/** Exported for its own test. */
export function groupArrangeChips(chips: MineCalendarChipShape[], grouping: Grouping, chipVocabulary: MineCalendarChipVocabulary): ArrangeGroup[] {
  if (grouping === 'priority') {
    const labels: Record<string, string> = {
      urgent: chipVocabulary.priorityUrgent,
      high: chipVocabulary.priorityHigh,
      medium: chipVocabulary.priorityMedium,
      low: chipVocabulary.priorityLow,
    };

    return PRIORITY_ORDER.map((key) => ({
      key,
      label: labels[key],
      // `'' → 'medium'` — `MineCalendarChip.tsx`'s own `laneColor` reads the
      // same chip the same way; this is not a new fallback invented here.
      chips: chips.filter((chip) => (chip.priority === '' ? 'medium' : chip.priority) === key),
    })).filter((group) => group.chips.length > 0);
  }

  // 'list' — flat on a space: grouped by the chip's own already-resolved
  // `context` label (`resolveMineCalendarChip`'s own D2 rule already turned
  // a task's space id into this string), A→Z, contextless chips last under
  // no heading at all rather than inventing one.
  const buckets = new Map<string, MineCalendarChipShape[]>();
  const nameless: MineCalendarChipShape[] = [];

  for (const chip of chips) {
    if (chip.context === null || chip.context === '') {
      nameless.push(chip);
      continue;
    }

    buckets.set(chip.context, [...(buckets.get(chip.context) ?? []), chip]);
  }

  const groups: ArrangeGroup[] = [...buckets.keys()].sort((a, b) => a.localeCompare(b)).map((key) => ({ key, label: key, chips: buckets.get(key)! }));

  if (nameless.length > 0) {
    groups.push({ key: '\u0000none', label: null, chips: nameless });
  }

  return groups;
}

/**
 * One level of indentation, within a group, never across one — see this
 * file's own top docblock. A chip whose `parentId` names a task not among
 * `chips` (dropped by a filter, a seat cap, or simply not this reader's to
 * see) draws top-level. Exported for its own test.
 *
 * ⚠️ REVIEW — GRANDCHILDREN AND CYCLES (step 4 fix round). The first draft
 * stopped at the IMMEDIATE parent: a chip whose own parent is itself nested
 * (a three-level chain) was filed under that parent's `taskId`, which this
 * function's own render loop only ever reads for a TOP-LEVEL chip — so a
 * grandchild was computed, kept in a map, and never drawn at all. Fixed by
 * walking the WHOLE `parentId` chain to each chip's nearest LISTED ancestor
 * with no listed parent of its own — the plan's own "one level of
 * indentation only" then nests every descendant, however deep its own chain,
 * directly under that one root. A chain a reader's own edits turned into a
 * loop (A's parent is B, B's parent is A) has no such ancestor — `ancestryOf`
 * detects it with a visited set and such a chip is never nested, only ever
 * emitted top-level, after every ordinary root — "anything not yet emitted
 * is emitted top-level at the end". Every input chip lands in exactly one of
 * the three buckets below, so every one is drawn exactly once.
 */
export function orderArrangeHierarchy(
  chips: MineCalendarChipShape[],
  hierarchy: boolean
): Array<{ chip: MineCalendarChipShape; indent: boolean }> {
  if (!hierarchy) {
    return chips.map((chip) => ({ chip, indent: false }));
  }

  const byTaskId = new Map<number, MineCalendarChipShape>();

  for (const chip of chips) {
    if (chip.taskId !== null) byTaskId.set(chip.taskId, chip);
  }

  /**
   * The nearest LISTED ancestor `chip` nests one level under, walking the
   * WHOLE chain rather than stopping at the immediate parent. `root === chip`
   * means top-level on its own (no listed parent, including an orphan whose
   * parent this reader cannot see); `cyclic` means the walk revisited a chip
   * it had already passed through without ever reaching one with no listed
   * parent — a loop, never nested, always top-level.
   */
  function ancestryOf(chip: MineCalendarChipShape): { root: MineCalendarChipShape; cyclic: boolean } {
    const visited = new Set<number>();
    let current = chip;

    for (;;) {
      if (current.taskId !== null) {
        if (visited.has(current.taskId)) return { root: chip, cyclic: true };
        visited.add(current.taskId);
      }

      const parent = current.parentId === undefined ? undefined : byTaskId.get(current.parentId);

      if (parent === undefined) return { root: current, cyclic: false };

      current = parent;
    }
  }

  const childrenOfRoot = new Map<number, MineCalendarChipShape[]>();
  const topLevel: MineCalendarChipShape[] = [];
  const cyclic: MineCalendarChipShape[] = [];

  for (const chip of chips) {
    const ancestry = ancestryOf(chip);

    if (ancestry.cyclic) {
      cyclic.push(chip);
    } else if (ancestry.root === chip || ancestry.root.taskId === null) {
      // A root with no `taskId` at all cannot be filed under — should never
      // happen (only a task chip carries `parentId`), kept top-level rather
      // than silently dropped.
      topLevel.push(chip);
    } else {
      childrenOfRoot.set(ancestry.root.taskId, [...(childrenOfRoot.get(ancestry.root.taskId) ?? []), chip]);
    }
  }

  const out: Array<{ chip: MineCalendarChipShape; indent: boolean }> = [];

  for (const chip of topLevel) {
    out.push({ chip, indent: false });

    for (const child of childrenOfRoot.get(chip.taskId ?? -1) ?? []) {
      out.push({ chip: child, indent: true });
    }
  }

  for (const chip of cyclic) {
    out.push({ chip, indent: false });
  }

  return out;
}

/**
 * The distinct spaces among these chips, A→Z by their own label — `MineOption`s
 * for the "All lists" picker, keyed by `spaceId` (step 4, see this file's own
 * top docblock), never `context`. Exported for its own test.
 */
export function arrangeSpaceOptions(chips: MineCalendarChipShape[]): MineOption[] {
  const labelOf = new Map<number, string>();

  for (const chip of chips) {
    if (chip.spaceId === undefined || labelOf.has(chip.spaceId)) continue;
    if (chip.context !== null && chip.context !== '') labelOf.set(chip.spaceId, chip.context);
  }

  return [...labelOf.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, label]) => ({ value: String(id), label }));
}

export function MineArrangePanel(props: MineArrangePanelProps): React.ReactElement {
  const tokens = useTokens();
  const { width } = useWindowDimensions();
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // The UNCONTROLLED fallback — see this file's own top docblock. Not used
  // by either web host, which always pass `open`/`onToggleOpen` measured
  // against the real scope element.
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const fallbackOpen = manualOpen ?? width >= 760;
  const open = props.open ?? fallbackOpen;
  const setOpen = (next: boolean): void => {
    if (props.onToggleOpen !== undefined) {
      props.onToggleOpen();

      return;
    }

    setManualOpen(next);
  };

  const [funnelOpen, setFunnelOpen] = useState(false);

  // ⚠️ FUNNEL KEYBOARD (step 4 fix round) — the roving-tabindex shape
  // `MineColumnMenu.tsx`'s own N16 fix already established, reused rather
  // than invented: focus the first row the moment the menu opens, Escape
  // closes the MENU alone (never `useMineArrangeOpen`'s own document
  // listener, which already stands aside for a keydown whose
  // `defaultPrevented` is set — see that file's own top docblock) and
  // returns focus to the toggle that opened it, arrows rove between rows.
  const FUNNEL_ROW_COUNT = 4;
  const funnelItemRefs = useRef<Array<FocusHandle | null>>([]);
  const funnelToggleRef = useRef<FocusHandle | null>(null);
  const [funnelActiveIndex, setFunnelActiveIndex] = useState(0);

  useEffect(() => {
    if (funnelOpen) {
      setFunnelActiveIndex(0);
      funnelItemRefs.current[0]?.focus();
    }
  }, [funnelOpen]);

  function closeFunnel(): void {
    setFunnelOpen(false);
    funnelToggleRef.current?.focus();
  }

  function focusFunnelAt(index: number): void {
    const next = ((index % FUNNEL_ROW_COUNT) + FUNNEL_ROW_COUNT) % FUNNEL_ROW_COUNT;

    setFunnelActiveIndex(next);
    funnelItemRefs.current[next]?.focus();
  }

  function onFunnelKeyDown(event: { key: string; preventDefault: () => void }, index: number): void {
    if (event.key === 'Escape') {
      // `preventDefault()` ONLY — never `stopPropagation()`, which Tier A may
      // not reach for (`TierAStaysPortableTest`). `useMineArrangeOpen.ts`'s
      // own document Escape listener already refuses a keydown whose
      // `defaultPrevented` is set, so this alone keeps the whole panel open.
      event.preventDefault();
      closeFunnel();

      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusFunnelAt(index + 1);

      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusFunnelAt(index - 1);
    }
  }

  const arrange = props.arrange;
  const overdueChips = arrange.due.includes('overdue') ? (props.overdueChips ?? []) : [];
  const showNoDate = arrange.due.includes('none');

  const spaceOptions = arrangeSpaceOptions([...props.chips, ...overdueChips]);
  // M3 — a filter value that no longer names a live space (every chip in it
  // got dragged onto a day, or the reader switched boards) reads as "All
  // lists" instead of silently hiding every remaining chip with no control
  // left to reset it. A DISPLAY fallback only — never written back.
  const activeSpaceId = arrange.space !== null && spaceOptions.some((option) => Number(option.value) === arrange.space) ? arrange.space : null;
  const activeSpaceValue = activeSpaceId === null ? '' : String(activeSpaceId);

  function filterBySpace(chips: MineCalendarChipShape[]): MineCalendarChipShape[] {
    return chips.filter(chip => (!arrange.hideCompleted || !chip.done) && (activeSpaceId === null || chip.spaceId === activeSpaceId));
  }

  const filteredNoDate = filterBySpace(props.chips);
  const filteredOverdue = filterBySpace(overdueChips);
  const noDateGroups = groupArrangeChips(filteredNoDate, arrange.group, props.chipVocabulary);
  const overdueGroups = groupArrangeChips(filteredOverdue, arrange.group, props.chipVocabulary);
  const noDateIsEmpty = filteredNoDate.length === 0;

  function setArrange(patch: Partial<MineArrangeFilter>): void {
    props.onArrangeChange({ ...arrange, ...patch });
  }

  function toggleDue(value: 'none' | 'overdue'): void {
    const on = arrange.due.includes(value);

    // Refused — keep at least one of "No date"/"Overdue" (funnel, step 4).
    if (on && arrange.due.length <= 1) return;

    setArrange({ due: on ? arrange.due.filter((entry) => entry !== value) : [...arrange.due, value] });
  }

  // m6 — focus returns to the toggle that opened it on any real open→closed
  // transition — the ✕ here, or the host's own Escape listener
  // (`useMineArrangeOpen.ts`: this file's `View` never forwards `onKeyDown`
  // to the DOM at all, see that hook's own top docblock, so Escape is
  // necessarily handled a layer up). Only on a genuine transition, never on
  // mount: a reader who loads the page with the panel already closed (the
  // common case, off-screen chrome) should not have focus silently stolen
  // onto a toggle they never touched.
  const toggleRef = useRef<FocusHandle | null>(null);
  const wasOpen = useRef(open);

  useEffect(() => {
    if (wasOpen.current && !open) {
      toggleRef.current?.focus();
      // Step 4 fix round — a funnel left open when the panel itself closes
      // (the overlay's own Escape, or a resize past the docked/overlay
      // boundary) must not still be open, invisibly, the next time the panel
      // reopens.
      setFunnelOpen(false);
    }

    wasOpen.current = open;
  }, [open]);

  const styles = StyleSheet.create({
    panel: {
      flexDirection: 'column',
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.line,
      // ⚠️ 8, NOT THE PILE'S OWN 14 — measured in a real browser: acceptance
      // asks `elementFromPoint` 4px inside each corner to hit the panel, and
      // a 14px radius geometrically excludes that exact point (the corner
      // arc's own distance check: `(14-4)² + (14-4)² > 14²`). 8px clears it
      // with room to spare while still reading as a rounded card.
      borderRadius: 8,
      padding: 12.8,
      gap: 9.6,
    },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
    },
    // popovers.md's own rule — raise the popover's own row so an UNHOISTED
    // funnel menu (see `funnelMenu`'s own docblock) paints over the segment/
    // list/month drawn AFTER `head` in this same `panel`, every one of which
    // stays at the default `zIndex: 0` every react-native-web `View` opens
    // with.
    headWithOpenFunnel: {
      zIndex: 30,
    },
    headButtons: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    title: {
      flex: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      fontWeight: '700',
      color: tokens.ink,
    },
    close: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
    },
    closeGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    filterButton: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
    },
    filterButtonOpen: {
      backgroundColor: tokens['surface-2'],
    },
    filterGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      color: tokens.muted,
    },
    // ⚠️ ABSOLUTE, UNHOISTED ONLY (step 4 fix round) — `renderFloating`'s own
    // fallback in `MineInlinePicker.tsx`'s `list`/`listTop` is the precedent:
    // without `renderMenu` (every test, and any caller with nothing to
    // escape) this drew IN FLOW, pushing the list and the mini month down a
    // menu's height rather than overlaying them. `right: 0` anchors it under
    // the funnel button, which sits at the head's own right edge.
    funnelMenu: {
      position: 'absolute',
      top: '100%',
      right: 0,
      marginTop: 2,
      zIndex: 25,
      minWidth: 200,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingVertical: 4,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.14,
      shadowRadius: 16,
    },
    // See `renderFloating`'s own docblock (`MineInlinePicker.tsx`) — cancels
    // the offsets above for the one path (`renderMenu`, both web hosts) that
    // hoists this to `HoistedPanel`'s own `position: fixed` wrapper, which
    // already places itself correctly.
    funnelMenuHoisted: {
      position: 'relative',
      top: 'auto',
      right: 'auto',
      marginTop: 0,
    },
    funnelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6,
      paddingHorizontal: 10,
    },
    funnelCheck: {
      width: 14,
      alignItems: 'center',
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.ink,
    },
    funnelLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      color: tokens.ink,
    },
    funnelSeparator: {
      height: 1,
      backgroundColor: tokens.line,
      marginVertical: 4,
      marginHorizontal: 6,
    },
    segment: {
      flexDirection: 'row',
      borderRadius: 8,
      backgroundColor: tokens['surface-2'],
      padding: 2,
    },
    segmentButton: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 5.6,
      borderRadius: 6,
    },
    segmentButtonActive: {
      backgroundColor: tokens.surface,
    },
    segmentLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.84,
      fontWeight: '600',
      color: tokens.muted,
    },
    segmentLabelActive: {
      color: tokens.ink,
    },
    // m5 — fills whatever the panel leaves after its head/segment/filter,
    // not a fixed cap: `shared/mine.css`'s own `[data-mine-arrange-list]`
    // gives the panel's own box a definite height for this to flex into.
    list: {
      flex: 1,
      minHeight: 0,
    },
    groupLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      fontWeight: '800',
      letterSpacing: 0.95,
      textTransform: 'uppercase',
      color: tokens.faint,
      marginTop: 9.6,
      marginBottom: 4.8,
      width: '100%',
    },
    zoneHeading: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      fontWeight: '800',
      letterSpacing: 1.12,
      textTransform: 'uppercase',
      color: tokens.faint,
      marginBottom: 4.8,
    },
    zone: {
      flexDirection: 'column',
      alignItems: 'stretch',
      gap: 6.4,
      minHeight: 40,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.48,
      color: tokens.muted,
    },
    chipCap: {
      maxWidth: 320,
    },
    chipIndent: {
      marginLeft: 20,
    },
    toggle: {
      height: 40,
      paddingHorizontal: 12,
      flexDirection: 'row',
      gap: 6,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 20,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderColor: tokens.line,
    },
    toggleGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      color: tokens.ink,
    },
    toggleLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      fontWeight: '600',
      color: tokens.ink,
    },
    dropStrip: {
      flex: 1,
      minHeight: 40,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens['accent-tint'],
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 10,
    },
    dropStripLabel: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      fontWeight: '700',
      color: tokens['accent-deep'],
      textAlign: 'center',
    },
    month: {
      marginTop: 9.6,
      paddingTop: 9.6,
      borderTopWidth: 1,
      borderTopColor: tokens.line,
    },
  });

  function renderChip(chip: MineCalendarChipShape, indent: boolean, key: React.Key, testID?: string): React.ReactElement {
    return (
      <MineCalendarChip
        key={key}
        chip={chip}
        offerRowMenu
        pending={chip.taskId !== null && props.isPending?.(chip.taskId) === true}
        vocabulary={props.chipVocabulary}
        icon={props.icon}
        onOpen={chip.taskId !== null ? () => props.onOpenTask(chip.taskId as number) : undefined}
        onRowMenu={() => props.onRowMenu(chip)}
        style={[styles.chipCap, indent && styles.chipIndent] as StyleProp}
        testID={testID}
      />
    );
  }

  /**
   * One zone's worth of grouped, hierarchy-ordered chips, rendered as this
   * zone's DIRECT children — group headings and chips alike. Shared by the
   * "No date" zone and the Overdue block (step 4's own "grouping applies to
   * both").
   */
  function renderZoneChips(groups: ArrangeGroup[], zoneKey: string, idPrefix: string): React.ReactNode {
    if (groups.length <= 1) {
      return orderArrangeHierarchy(groups.flatMap((group) => group.chips), arrange.hierarchy).map(({ chip, indent }, index) =>
        renderChip(chip, indent, chip.taskId ?? chip.eventId ?? chip.blockId ?? index, part(`${idPrefix}-${index}`))
      );
    }

    return groups.map((group) => {
      const ordered = orderArrangeHierarchy(group.chips, arrange.hierarchy);

      return [
        group.label !== null && (
          // ⚠️ A HEADING `Text`, A SIBLING OF THE CHIPS BELOW IT — NEVER A
          // WRAPPER. See this file's own top docblock: every chip stays this
          // ONE zone's direct child, whichever group it belongs to, or a drop
          // here throws.
          <Text key={`${zoneKey}-${group.key}-label`} style={styles.groupLabel} dataSet={{ mineArrangeGroupLabel: '' }}>
            {group.label}
          </Text>
        ),
        ...ordered.map(({ chip, indent }, index) =>
          renderChip(chip, indent, chip.taskId ?? chip.eventId ?? chip.blockId ?? `${group.key}-${index}`, part(`${idPrefix}-${group.key}-${index}`))
        ),
      ];
    });
  }

  const toggle = (
    <Pressable
      ref={(node) => {
        toggleRef.current = node;
      }}
      role="button"
      accessibilityLabel={props.vocabulary.arrangeTasks}
      accessibilityState={{ expanded: open }}
      title={props.vocabulary.arrangeTasks}
      onPress={() => setOpen(!open)}
      dataSet={{ mineArrangeToggle: '' }}
      style={styles.toggle}
      testID={part('toggle')}
    >
      <Text style={styles.toggleGlyph}>{props.icon(GLYPH.toggle)}</Text>
      <Text style={styles.toggleLabel}>{props.vocabulary.arrange}</Text>
    </Pressable>
  );

  if (!open) {
    return (
      <View dataSet={{ mineArrangePanel: '' }} testID={props.testID}>
        {props.renderToggle ? props.renderToggle(toggle) : toggle}

        {/* §7 D / M2 — a real, permanent drop zone; CSS collapses it to
            nothing outside `body.tasks-dragging`, when it draws as a
            full-width band along the calendar's own top edge. */}
        <View dataSet={{ mineCalUndated: '', mineArrangeDropStrip: '' }} style={styles.dropStrip} testID={part('drop-strip')}>
          <Text style={styles.dropStripLabel}>{props.vocabulary.dropHint}</Text>
        </View>
      </View>
    );
  }

  const funnelMenu = funnelOpen && (
    <View
      role="menu"
      dataSet={{ mineArrangeFunnelMenu: '' }}
      accessibilityLabel={props.vocabulary.filter}
      style={[styles.funnelMenu, props.renderMenu !== undefined && styles.funnelMenuHoisted]}
      testID={part('funnel-menu')}
    >
      {(['none', 'overdue'] as const).map((value, index) => {
        const checked = arrange.due.includes(value);

        return (
          <Pressable
            key={value}
            ref={(node) => {
              funnelItemRefs.current[index] = node;
            }}
            role="menuitemcheckbox"
            accessibilityState={{ checked }}
            tabIndex={funnelActiveIndex === index ? 0 : -1}
            onFocus={() => setFunnelActiveIndex(index)}
            onPress={() => toggleDue(value)}
            onKeyDown={(event) => onFunnelKeyDown(event, index)}
            style={styles.funnelRow}
            testID={part(`funnel-${value}`)}
          >
            <Text style={styles.funnelCheck}>{checked ? props.icon(GLYPH.check) : ''}</Text>
            <Text style={styles.funnelLabel}>{value === 'none' ? props.vocabulary.noDate : props.vocabulary.overdue}</Text>
          </Pressable>
        );
      })}

      <View style={styles.funnelSeparator} />

      <Pressable
        ref={(node) => {
          funnelItemRefs.current[2] = node;
        }}
        role="menuitemcheckbox"
        accessibilityState={{ checked: !arrange.hierarchy }}
        tabIndex={funnelActiveIndex === 2 ? 0 : -1}
        onFocus={() => setFunnelActiveIndex(2)}
        onPress={() => setArrange({ hierarchy: !arrange.hierarchy })}
        onKeyDown={(event) => onFunnelKeyDown(event, 2)}
        style={styles.funnelRow}
        testID={part('funnel-hide-hierarchy')}
      >
        <Text style={styles.funnelCheck}>{!arrange.hierarchy ? props.icon(GLYPH.check) : ''}</Text>
        <Text style={styles.funnelLabel}>{props.vocabulary.hideHierarchy}</Text>
      </Pressable>
      <Pressable ref={node => { funnelItemRefs.current[3] = node; }} role="menuitemcheckbox"
        accessibilityState={{ checked: arrange.hideCompleted === true }} tabIndex={funnelActiveIndex === 3 ? 0 : -1}
        onFocus={() => setFunnelActiveIndex(3)} onPress={() => setArrange({ hideCompleted: !arrange.hideCompleted })}
        onKeyDown={event => onFunnelKeyDown(event, 3)} style={styles.funnelRow} testID={part('funnel-hide-completed')}>
        <Text style={styles.funnelCheck}>{arrange.hideCompleted ? props.icon(GLYPH.check) : ''}</Text>
        <Text style={styles.funnelLabel}>{props.vocabulary.hideCompleted}</Text>
      </Pressable>
    </View>
  );

  return (
    <>
    {props.renderToggle?.(toggle)}
    <View dataSet={{ mineArrangePanel: '', open: '' }} style={styles.panel} testID={props.testID}>
      <View style={[styles.head, funnelOpen && styles.headWithOpenFunnel]} dataSet={{ mineArrangeHead: '' }}>
        <Text style={styles.title}>{props.vocabulary.arrangeTasks}</Text>

        <View style={styles.headButtons}>
          <View dataSet={{ mineArrangeFunnel: '' }}>
            <Pressable
              ref={(node) => {
                funnelToggleRef.current = node;
              }}
              role="button"
              accessibilityLabel={props.vocabulary.filter}
              accessibilityState={{ expanded: funnelOpen }}
              title={props.vocabulary.filter}
              onPress={() => setFunnelOpen((was) => !was)}
              style={[styles.filterButton, funnelOpen && styles.filterButtonOpen]}
              testID={part('funnel')}
            >
              <Text style={styles.filterGlyph}>{props.icon(GLYPH.filter)}</Text>
            </Pressable>

            {funnelOpen && (props.renderMenu ?? ((node: React.ReactNode) => node))(funnelMenu)}
          </View>

          <Pressable
            role="button"
            accessibilityLabel={props.vocabulary.close}
            title={props.vocabulary.close}
            onPress={() => setOpen(false)}
            dataSet={{ mineArrangeClose: '' }}
            style={styles.close}
            testID={part('close')}
          >
            <Text style={styles.closeGlyph}>{props.icon(GLYPH.close)}</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.segment} dataSet={{ mineArrangeSegment: '' }}>
        {(['list', 'priority'] as const).map((key) => (
          <Pressable
            key={key}
            role="button"
            accessibilityState={{ selected: arrange.group === key }}
            onPress={() => setArrange({ group: key })}
            dataSet={{ mineArrangeGroup: key, ...(arrange.group === key ? { active: '' } : {}) }}
            style={[styles.segmentButton, arrange.group === key && styles.segmentButtonActive]}
            testID={part(`group-${key}`)}
          >
            <Text style={[styles.segmentLabel, arrange.group === key && styles.segmentLabelActive]}>
              {key === 'list' ? props.vocabulary.list : props.vocabulary.priority}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Meaningless with one list or none — "All lists" needs an actual
          choice, matching `/mine` only, `AGENTS.md`'s own reading of §3 E. */}
      {spaceOptions.length > 1 && (
        <View dataSet={{ mineArrangeSpace: '' }}>
          <MineInlinePicker
            value={activeSpaceValue}
            options={[{ value: '', label: props.vocabulary.allLists }, ...spaceOptions]}
            accessibilityLabel={props.vocabulary.allLists}
            onChange={(value) => setArrange({ space: value === '' ? null : Number(value) })}
            icon={props.icon}
            renderFloating={props.renderMenu}
            testID={part('space')}
          />
        </View>
      )}

      {/* §7 D, "No date" unticked (review #7) — a SIBLING of the ScrollView
          below, never a child of it: the zone still has to exist, empty, for
          a day chip dropped on it to clear, and a drop target that scrolls
          out of view the moment the reader has scrolled the list is not a
          real one for the whole time a drag could land on it. The SAME strip
          CSS the closed panel draws (zero-height outside a drag) covers it
          here. */}
      {!showNoDate && (
        <View dataSet={{ mineCalUndated: '', mineArrangeDropStrip: '' }} style={styles.dropStrip} testID={part('zone')}>
          <Text style={styles.dropStripLabel}>{props.vocabulary.dropHint}</Text>
        </View>
      )}

      <ScrollView style={styles.list} dataSet={{ mineArrangeList: '' }} testID={part('list')}>
        {showNoDate && (
          <>
            <Text style={styles.zoneHeading} dataSet={{ mineArrangeNoDateLabel: '' }}>{props.vocabulary.noDate}</Text>

            <View style={styles.zone} dataSet={{ mineCalUndated: '' }} testID={part('zone')}>
              {renderZoneChips(noDateGroups, 'no-date', 'chip')}

              {noDateIsEmpty && <Text style={styles.hint}>{props.vocabulary.dropHint}</Text>}
            </View>
          </>
        )}

        {arrange.due.includes('overdue') && (
          <>
            <Text style={styles.zoneHeading} dataSet={{ mineArrangeOverdueLabel: '' }}>{props.vocabulary.overdue}</Text>

            <View style={styles.zone} dataSet={{ mineArrangeOverdue: '' }} testID={part('overdue-zone')}>
              {renderZoneChips(overdueGroups, 'overdue', 'overdue-chip')}
            </View>
          </>
        )}
      </ScrollView>

      {props.monthCalc !== undefined && props.monthToday !== undefined && props.onPickDate !== undefined && props.monthLabels !== undefined && (
        <View style={styles.month} dataSet={{ mineArrangeMonth: '' }} testID={part('month')}>
          <ScheduleCalendar
            which="due"
            calc={props.monthCalc}
            chosen={props.monthAnchor ?? props.monthToday}
            paired={null}
            today={props.monthToday}
            resetToken={props.monthAnchor === undefined ? 0 : Number(props.monthAnchor.replace(/-/g, '').slice(0, 6)) || 0}
            labels={props.monthLabels}
            glyphs={{
              previousMonth: props.icon('fas fa-chevron-left'),
              thisMonth: props.icon('fas fa-calendar-day'),
              nextMonth: props.icon('fas fa-chevron-right'),
            }}
            onPick={props.onPickDate}
            testID={part('month-cal')}
          />
        </View>
      )}
    </View>
    </>
  );
}
