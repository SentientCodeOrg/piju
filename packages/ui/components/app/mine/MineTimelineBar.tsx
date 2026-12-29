/**
 * One bar on the timeline/Gantt chart — the Tier A twin of `.tasks-gantt-bar`
 * (`timeline.blade.php:538-589`, styled at `gantt.css:216-490`).
 *
 * ⚠️ THREE THINGS BLADE'S GEOMETRY LEANS ON THAT TIER A STRUCTURALLY CANNOT
 * HAVE, so all three are worked around here rather than half-attempted:
 *
 *  1. **No CSS Grid.** `packages/ui/style.ts`'s `REFUSED` table refuses
 *     `gridColumn`/`gridRow`/`gridTemplateColumns` outright ("no CSS Grid in
 *     React Native — use flex"), and two OTHER Tier A files already document
 *     hitting this (`HomeView.tsx`'s own top docblock, `PlanCards.tsx:33-35`
 *     — "gridTemplateColumns is refused... THE THREE-ACROSS GRID IS FLEX, NOT
 *     CSS GRID"). So `column`/`span` — `TimelineWindow::bar()`'s own answer,
 *     unchanged — are read here as PIXELS rather than grid lines:
 *     `timelineBarLeftPx()`/`timelineBarWidthPx()` below are this file's
 *     `grid-column: {column} / span {span}`. The placement is still stated,
 *     never guessed at from a sibling — same discipline, arithmetic instead
 *     of a browser's grid engine.
 *  2. **No `position: sticky`.** `REFUSED_VALUES.position` lists `sticky`
 *     alongside `fixed` ("React Native has `relative` and `absolute` only").
 *     Not this file's problem directly — this bar never sticks — but it is
 *     why `MineTimelineGrid.tsx` cannot freeze the name column the way
 *     `timeline.blade.php` does, which is where this file's `column` numbers
 *     ultimately come from (see that file's own top docblock).
 *  3. **No CSS custom property at all.** Blade's bar colour is inline
 *     `--bar-color: {{ $priorityColour[$task->priority] ?? … }}`, the
 *     fallback being the CSS function wrapping `--accent`
 *     (`timeline.blade.php:556`), `$priorityColour` = `CalendarChip::
 *     PRIORITY_COLOUR`. `MineCalendarChip.tsx:359-365` already solved this
 *     exact problem for the calendar's chips — a local
 *     `Record<'urgent'|'high'|'medium'|'low', string>` built from
 *     `useTokens()` (`urgent: tokens.brick, high: tokens.gold, medium:
 *     tokens.accent, low: tokens['line-strong']`) applied as a real style
 *     property, never a CSS custom property or a `data-` attribute. This file
 *     follows that precedent verbatim rather than inventing a second answer —
 *     see `priorityColor` below. (Custom properties are named here as the bare
 *     property, `--gantt-col-w`, never wrapped in the CSS function that reads
 *     one — on purpose: see this file's own closing note on
 *     `TierAStaysPortableTest`.)
 *
 * ⚠️ THE MILESTONE DIAMOND IS A GLYPH, NOT A ROTATED SHAPE — A DELIBERATE,
 * DISCLOSED DEVIATION. `gantt.css:456-465` draws it as a `::before` rotated
 * 45° (`transform: rotate(45deg)`). Tier A has no pseudo-elements (`content`
 * is in `REFUSED` — "no pseudo-elements in React Native — render the thing"),
 * and `MineListRow.tsx:967-974` already faced the identical shape problem for
 * its checkbox tick and refused `transform: rotate(...)` for it: "Tier A's
 * style system has no pseudo-element and no proven `transform: rotate(...)`
 * route (neither `packages/ui/style.ts` nor `primitives.tsx` mentions
 * `transform` at all, refused or otherwise), so reproducing the exact CSS art
 * risked an untested style property for a cosmetic mark." This file makes the
 * same call, for the same reason, and lands on the SAME glyph the rest of the
 * product already draws for a milestone — `fas fa-diamond` +
 * `app.type_milestone` (`card.blade.php:131`, `list-row.blade.php:282`,
 * `MineCalendarChip.tsx:306`, `MineCard.tsx:369` — this is not an invented
 * stand-in, it is what a milestone already looks like everywhere else this
 * product draws one).
 *
 * ⚠️ `is-cursor`/`is-open` ARE BACK, AND THEY ARE NOT THIS FILE'S TO DRAW —
 * THE PARAGRAPH THIS REPLACES SAID THEY WERE A DISCLOSED LOSS. They are
 * `web/cursor/row.ts`'s state: where the keyboard is, and which task the panel is
 * showing. That module is vanilla, web-only, and writes the two classes onto
 * the DOM node with `classList.add`; a Tier A component cannot read a class,
 * and a prop for it would be one no native host could ever set, since a phone
 * has no keyboard walk to have a cursor in. So this follows the rule the
 * coarse-pointer paragraph below already follows and `packages/ui`'s own
 * `:focus-visible` ring follows before it — **portable owns the base, the
 * stylesheet owns the conditional the platform cannot express**. What makes it
 * reach this bar is the `taskRow` mark in `identity` below (already there for
 * `web/menu/row.ts`, and the opt-in half of `web/cursor/row.ts`'s own `ROWS`) plus
 * `gantt.css`'s `[data-mine-timeline-bar].is-cursor`/`.is-open`, the same
 * second spelling `app.css` already keeps for `/search`'s React result row.
 * `TimelineHost.tsx` loads the module; read that rule's own note for why its
 * four longhands are `!important` and what that costs the overdue ring.
 *
 * ⚠️ `:hover{filter:brightness(1.08)}` IS STILL REFUSED AND STILL A LOSS.
 * `filter` has no native equivalent at all, and it is dropped exactly as the
 * handbook's own "Porting a Blade screen" section expects a refused property
 * to be — recorded here rather than attempted and left half-working.
 *
 * ⚠️ GRIPS ARE PLAIN, HANDLER-LESS `View`s, on purpose. `MineAgendaBlock.tsx`'s
 * own two grips carry no `onPress`/`onPointerDown` of their own either — the
 * pointer machinery is a separate module (there, `calendar-span.js`; here,
 * `timelineDrag.ts`) that binds against exactly one attribute.
 *
 * ⚠️ AND THAT ATTRIBUTE IS `data-mine-timeline-grip`, NOT BLADE'S OWN
 * `data-resize` — ROUND 3's marker fix, and the one change in this file that
 * is a contract rather than a preference. `timelineDrag.ts:184-187` exports
 * `MINE_TIMELINE_GRIP_SELECTOR = '[data-mine-timeline-grip]'` and reads
 * `grip.getAttribute('data-mine-timeline-grip')` for the `'start'`/`'end'`
 * edge (`:640-641`); this file shipped `data-resize` instead, which is
 * `gantt-drag.js:404`'s spelling — a module that is not loaded on an Inertia
 * document at all (`resources/js/app` is excluded from this program) and
 * whose own chart root, `.tasks-gantt[data-gantt-start]`, this page never
 * renders. So the old marker had exactly no reader here; both vocabularies
 * were never going to be spoken on one page, and carrying two would only
 * invite a future module to bind the dead one. The full map is in
 * `MineTimelineGrid.tsx`'s own top docblock.
 *
 * ⚠️ THE COARSE-POINTER RULE IS NO LONGER A DISCLOSED LOSS — this paragraph
 * used to say the grips are "always rendered when editable" because
 * `packages/ui` has no media-query primitive. It still has none, and the
 * answer was never Tier A's to give: §6.4's house rule is that the portable
 * style owns the base and CSS owns anything conditional on a pointer or a
 * viewport. `app.css:24778-24780` now carries
 * `@media (pointer: coarse) { [data-mine-timeline-grip] { display: none; } }`
 * — `gantt.css:622-624`'s twin, keyed on the marker below, which is what
 * makes the interaction gate (`draggableBy()` refuses every non-mouse
 * pointer) and the visual gate agree again.
 *
 * ⚠️ ONE MORE HAZARD, NAMED RATHER THAN SMOOTHED OVER: this file's own
 * docblock cites `--gantt-col-w`/`--bar-color` etc. as bare custom properties,
 * never inside the CSS function that would read one. The batch brief says
 * that call — the three letters, an open paren, two dashes — "may not appear
 * anywhere… including inside a comment"; `TierAStaysPortableTest` itself
 * (`tests/Feature/TierAStaysPortableTest.php:117-125`) actually SKIPS comment
 * lines when it scans for that string, and `MineCalendarChip.tsx:358` already
 * ships the exact sequence inside a `//` comment today — so the two disagree,
 * and the stricter, explicitly-stated rule is the one this file follows
 * rather than the one the test happens to enforce.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

/**
 * `gantt.css:48` — `grid-auto-rows: 30px`. Every row this chart draws, a
 * heading band or a bar, is exactly this tall; Blade never makes it a custom
 * property (unlike the column width) so this file does not invent one either.
 * `MineTimelineGrid.tsx` is this constant's main consumer — re-exported here
 * because a bar's own vertical centring (below) is a fraction of it.
 */
export const TIMELINE_ROW_HEIGHT_PX = 30;

/** `.tasks-gantt-bar`/`.is-summary`/`.is-child`'s own heights — `gantt.css:216,340,432` — never the row's. */
export function timelineBarHeightPx(summary: boolean, child: boolean): number {
  if (summary) return 14;
  if (child) return 12;

  return 18;
}

/**
 * A bar's own top, centred in its 30px row — the arithmetic
 * `align-items: center` (`gantt.css:44`) does for Blade for free, and
 * `margin-top: 8px`/`9px` (`gantt.css:341,433`) restates for the two shorter
 * shapes. `(30-14)/2 = 8` and `(30-12)/2 = 9` — this formula reproduces
 * Blade's own numbers exactly rather than by coincidence.
 */
export function timelineBarTopPx(summary: boolean, child: boolean): number {
  return (TIMELINE_ROW_HEIGHT_PX - timelineBarHeightPx(summary, child)) / 2;
}

/**
 * Tier A's substitute for `grid-column: {column} / span {span}`
 * (`timeline.blade.php:553-554`) — see this file's own top docblock, point 1.
 * `column`/`firstCalendarColumn` are `TimelineWindow`'s own 1-based,
 * label-offset-inclusive numbering (`TimelineWindow::labelOffset()`); the
 * result is pixels from the SCROLLABLE calendar area's own left edge, never
 * the viewport's — the same "the overlay's coordinates are the grid's, not
 * the viewport's" rule `gantt-deps.js:159-162` states for the arrows this
 * file's sibling draws.
 */
export function timelineBarLeftPx(column: number, firstCalendarColumn: number, columnWidthPx: number): number {
  return (column - firstCalendarColumn) * columnWidthPx;
}

export function timelineBarWidthPx(span: number, columnWidthPx: number): number {
  return span * columnWidthPx;
}

export type MineTimelinePriority = 'urgent' | 'high' | 'low';

/**
 * One row's worth of bar facts — `TimelineWindow::bar()`'s placement plus
 * everything `timeline.blade.php:538-589` reads off the row `$entry`/`$task`
 * to draw it. Not the wire's own `MineTaskRow` — this is what a container
 * resolves ONE of those, plus its row context (`$entry['band']`, `$entry
 * ['bar']`, `$isSummary`, `$isChild`), into.
 */
export interface MineTimelineBarShape {
  taskId: number;
  title: string;
  /** Absent means an ordinary task — `Task::kind()`'s own convention, mirrored by `MineTaskRow.kind`. */
  kind?: 'milestone' | 'approval';
  done: boolean;
  overdue: boolean;
  /** Absent means `'medium'`, mirroring `MineTaskRow.priority`'s own omit-the-common-case rule — medium draws no colour of its own, the bar's default fill. */
  priority?: MineTimelinePriority;
  /** `$isSummary` — a parent bracket over its children's span, never the parent's own dates. */
  summary: boolean;
  /** `$isChild` — `($entry['depth'] ?? 0) > 0`. */
  child: boolean;
  /** `isset($ganttCritical['tasks'][$task->id])` — always accurate, whether or not the reader has the critical-path toggle on; see `criticalPathOn` below. */
  critical: boolean;
  canEdit: boolean;
  /** `TimelineWindow::bar()`'s own answer — already computed, never recomputed here. See §"placement" in this file's own top docblock. */
  column: number;
  span: number;
  /** `$entry['band']` — the section index this row falls under. Not read by any of the 8 vanilla modules today (`stage5-explore-markup-server.md` §6: "no JS hit found — styling/debug only"); carried for parity and for whichever module forks next. */
  band: number;
  rank: string;
  dueDate: string | null;
  startDate: string | null;
  assigneeName: string;
  /** `$ganttPlanned['more'][$task->id] ?? 0` — `GanttLinks::plan()`'s own answer, unchanged. 0 draws no badge. */
  linksUndrawnCount: number;
  /** `trans_choice('app.gantt_links_undrawn', linksUndrawnCount)` — already resolved; this file calls no translator. Present only when `linksUndrawnCount > 0`. */
  linksUndrawnTooltip?: string;
}

export interface MineTimelineBarProps {
  bar: MineTimelineBarShape;
  /** Tier A's substitute for `--gantt-col-w` (`gantt.css:47`) — pixels one day/week column draws as. Required, no default: the sibling batch's `useMineTimelineZoom` is the intended source, exactly as `hourHeightPx` names `useMineAgendaZoom` in `MineAgendaGrid.tsx:116-117`. */
  columnWidthPx: number;
  /** `TimelineWindow::labelOffset($labelColumns)` — the first calendar column's own number; converts `bar.column` to a pixel offset. */
  firstCalendarColumn: number;
  /** Whether the reader has `gantt-critical.js`'s toggle on — dims every bar that is not `bar.critical` and rings the ones that are. `bar.critical` itself is always accurate regardless (`gantt.css:604-608`'s own "the marks are always in the markup and this is the switch"). */
  criticalPathOn: boolean;
  /**
   * `app.gantt_summary_of` ("Spans its sub-tasks"), appended to a summary
   * bar's tooltip after an em dash — `timeline.blade.php:557`.
   *
   * ⚠️ **IT COMES FROM `MineScreen::timelineChrome()`'s `ganttSummaryOf`, AND
   * THE "MISSING FROM `js`" NOTE THIS PARAGRAPH USED TO CARRY IS STALE** —
   * re-checked 2026-09-11 by loading all three `lang/{locale}/app.php` files
   * and asking their `js` arrays directly: `gantt_summary_of` IS in the group
   * now, in en, es and it alike (so are `gantt_subtasks_deeper` and
   * `gantt_links_undrawn`, which the stage-5 map also lists as missing). It
   * is still the CHROME the host hands down, not a `t()` call — §6.5 puts
   * this among the nine static, page-level strings a controller states —
   * but a reader of this docblock should not go looking for a gap that has
   * been closed. Optional and undefined draws the bare title.
   */
  summaryOfSuffix?: string;
  /**
   * `app.type_milestone` — an accessible label for the milestone glyph. A
   * disclosed ADDITION over Blade, whose CSS diamond carries no label of its
   * own; see this file's own top docblock. Confirmed present in the `js`
   * group (en/es/it) as the same field name `MineCalendarChipVocabulary
   * .typeMilestone` already documents. Optional: undefined draws the glyph
   * with no label rather than blocking the marker.
   */
  typeMilestoneLabel?: string;
  icon: (glyph: string) => React.ReactNode;
  onOpen: () => void;
  testID?: string;
}

const GLYPH = {
  /** `card.blade.php:131`, `MineCalendarChip.tsx:306` — the same glyph a milestone already draws everywhere else. */
  milestone: 'fas fa-diamond',
  /** `.tasks-gantt-deeper > i` — `timeline.blade.php:512`. */
  deeper: 'fas fa-diagram-next',
};

export function MineTimelineBar(props: MineTimelineBarProps): React.ReactElement {
  const tokens = useTokens();
  const { bar } = props;
  const [hovered, setHovered] = useState(false);
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // Same map, same fallback, same precedent — `MineCalendarChip.tsx:359-365`.
  // See this file's own top docblock, point 3.
  const priorityColor: Record<'urgent' | 'high' | 'medium' | 'low', string> = {
    urgent: tokens.brick,
    high: tokens.gold,
    medium: tokens.accent,
    low: tokens['line-strong'],
  };
  const barColor = priorityColor[bar.priority ?? 'medium'];

  const milestone = bar.kind === 'milestone';
  const height = timelineBarHeightPx(bar.summary, bar.child);
  const top = timelineBarTopPx(bar.summary, bar.child);
  // Blade's `margin: 0 1px` (gantt.css:225) inset within the same grid cell —
  // baked into left/width rather than left as a CSS margin on an absolutely
  // positioned box, so the two stay predictable together.
  const left = timelineBarLeftPx(bar.column, props.firstCalendarColumn, props.columnWidthPx) + 1;
  const width = Math.max(0, timelineBarWidthPx(bar.span, props.columnWidthPx) - 2);
  const showGrips = bar.canEdit && !bar.summary && !milestone;
  const dimmed = props.criticalPathOn && !bar.critical;
  const ringCritical = props.criticalPathOn && bar.critical;
  const title = bar.summary && props.summaryOfSuffix !== undefined ? `${bar.title} — ${props.summaryOfSuffix}` : bar.title;

  const styles = StyleSheet.create({
    bar: {
      position: 'absolute',
      borderRadius: 9,
      paddingHorizontal: 7.2,
      flexDirection: 'row',
      alignItems: 'center',
    },
    barClip: {
      overflow: 'hidden',
    },
    label: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      lineHeight: 13,
      color: tokens['on-accent'],
    },
    // `.is-done` (gantt.css:349-354): hollow, dashed, struck through — never merely faded.
    done: {
      backgroundColor: 'transparent',
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: tokens['line-strong'],
    },
    doneLabel: {
      color: tokens.faint,
      textDecorationLine: 'line-through',
    },
    // `.is-summary` (gantt.css:432-438): a hollow bracket, never a filled bar — see this file's own top docblock. `borderStyle` is explicit — Blade's own `border: 2px solid …` names it, and leaving it out is not merely a visual gap: jsdom's own CSSOM (`cssstyle`) does not reflect a `borderColor` set with no `borderStyle` back through `.style.borderColor` at all, which is how the batch's own test caught this.
    summary: {
      backgroundColor: 'transparent',
      borderStyle: 'solid',
      borderWidth: 2,
      borderBottomWidth: 6,
      borderRadius: 3,
    },
    summaryLabel: {
      color: tokens.ink,
    },
    // `.is-overdue` (gantt.css:254): a ring, not a colour swap — the bar's fill already says priority. Longhands only: `outline` itself is refused (`packages/ui/style.ts`'s own note, cited on `MineCalendarChip.tsx:466-468`).
    //
    // ⚠️ DISCLOSED, NOT SILENT: THIS BAR IS A `Pressable`, so it carries
    // `data-piju-pressable` and `resources/css/piju-ui.css`'s central ring
    // (`2px solid var(--accent)`) genuinely targets it on `:focus-visible`.
    // `outlineStyle`/`outlineWidth`/`outlineColor`/`outlineOffset` are the
    // same four longhands that ring is drawn from, and an inline style always
    // beats a stylesheet rule for the same property — so for as long as a bar
    // is overdue (or critical, below), tabbing onto it never shows the accent
    // ring at all; this brick/ink outline wins outright and holds regardless
    // of focus.
    //
    // ⚠️ AND BLADE ITSELF AVOIDS EXACTLY THIS, WHICH IS WHY IT IS WORTH
    // SAYING OUT LOUD. `.tasks-gantt-bar.is-overdue` is actually a
    // `box-shadow` (`gantt.css:254`), not an outline — and `.is-cursor`'s own
    // comment names the reason: "AN OUTLINE, NOT THE INSET BAR THE LIST
    // USES … an outline does not fight `is-overdue`'s box-shadow above,
    // which is the other ring a bar can be wearing" (gantt.css:262-264).
    // Blade keeps its priority ring and its keyboard ring on two different
    // properties so neither ever preempts the other. This file cannot: the
    // `boxShadow` shorthand is refused the same way `outline` is, and
    // RN's `shadowColor`/`shadowOffset`/`shadowOpacity`/`shadowRadius`
    // quartet has no route to a spread-only "0 0 0 2px" ring at all
    // (`MineColumnMenu.tsx`'s own note on `--shadow-sm`'s `color-mix()`,
    // which `MineCard.tsx` also cites, is the same wall from the other
    // side) — so this reuses `outline` for the
    // priority ring too, recreating in Tier A the one collision Blade's own
    // stylesheet was written to keep apart. Accepted as a legitimate,
    // non-focus use of `outline` rather than left for a reader to
    // rediscover as a silent gap; there is no portable third property left
    // to draw it with instead.
    overdueRing: {
      outlineStyle: 'solid',
      outlineWidth: 2,
      outlineColor: tokens.brick,
      outlineOffset: 1,
    },
    // `.is-critical-on .tasks-gantt-bar.is-critical` (gantt.css:648-651) —
    // the identical collision `overdueRing` discloses above, on the same
    // `Pressable`; Blade's own rule for this one IS already an `outline`
    // (`gantt.css:648`), so this one restates Blade's own trade rather than
    // recreating a gap Blade avoided.
    criticalRing: {
      outlineStyle: 'solid',
      outlineWidth: 2,
      outlineColor: tokens.ink,
      outlineOffset: 1,
    },
    // `.is-critical-on .tasks-gantt-bar.is-summary.is-critical` (gantt.css:655-658) — the bracket goes solid ink instead of a second outline.
    criticalSummaryBorder: {
      borderColor: tokens.ink,
    },
    // `.is-critical-on .tasks-gantt-bar:not(.is-critical)` (gantt.css:644-646).
    dimmed: {
      opacity: 0.3,
    },
    milestoneRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
    },
    // `::before` (gantt.css:456-465) — a glyph stands in; see this file's own top docblock.
    milestoneGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 15,
    },
    // `.tasks-kind--milestone .tasks-gantt-bar-label` (gantt.css:470-474): ink, not on-accent — there is no fill behind it to contrast with.
    milestoneLabel: {
      color: tokens.ink,
      fontFamily: tokens['font-sans'],
      fontSize: 10.56,
      lineHeight: 13,
    },
    // `.tasks-gantt-grip` (gantt.css:600-608): revealed on hover only — see this file's own top docblock on `:focus-visible` and coarse pointers.
    grip: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: 6,
      opacity: 0,
      backgroundColor: tokens.surface,
      borderRadius: 2,
    },
    gripStart: {
      left: 1,
    },
    gripEnd: {
      right: 1,
    },
    gripVisible: {
      opacity: 0.55,
    },
    // `.tasks-gantt-more` (gantt.css:376-388).
    more: {
      marginLeft: 'auto',
      paddingHorizontal: 4,
      borderRadius: 7,
      backgroundColor: tokens.surface,
      color: tokens.muted,
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      lineHeight: 13,
      fontWeight: '800',
      opacity: 0.9,
    },
    // `.is-summary .tasks-gantt-more` (gantt.css:390) — same background either way here, both read `tokens.surface`; kept as its own rule so a future divergence has somewhere to land.
    moreOnSummary: {
      backgroundColor: tokens.surface,
    },
  });

  // ⚠️ `data-mine-timeline-bar` AND `data-task-row` BOTH, AND NEITHER IS
  // DECORATION.
  //
  //  - `mineTimelineBar` is half of `MINE_TIMELINE_BAR_SELECTOR`
  //    (`[data-mine-timeline-bar][data-task-id]`) — the engine's own
  //    `closest()` target on every press, and what tells a bar apart from the
  //    name cell that carries the same task's id nowhere near it.
  //  - `taskRow` is `web/menu/row.ts`'s opt-in (`MENU_TARGETS`, `:183-193`:
  //    "a React row carries NO class at all… `data-task-row` is a mark a
  //    React row puts on itself to say 'I am one of these'"). Blade's bar
  //    wears `class="tasks-row tasks-gantt-bar"` and is matched by that
  //    file's `OPENERS`, so a right-click and a long press open the row menu
  //    on a Blade bar today; without this attribute both would be dead on
  //    the React one, which is a lost behaviour rather than a trade-off.
  //
  // ⚠️ `due` AND `start` ARE ALWAYS BOTH EMITTED, EMPTY WHEN ABSENT, exactly
  // as `timeline.blade.php:543,549` emits them — and `mineTimelineMayMove()`
  // requires only that ONE of them is non-empty (`gantt-drag.js:168-179`,
  // "ONE DATE IS ENOUGH"). They are the TASK's own dates, never a summary
  // bar's borrowed span: a summary is refused the gesture by the attribute
  // below rather than by its dates.
  const identity: Record<string, string | number> = {
    mineTimelineBar: '',
    taskRow: '',
    taskId: bar.taskId,
    taskType: bar.kind ?? 'task',
    canEdit: bar.canEdit ? '1' : '0',
    // ⚠️ `web/menu/row.ts`'s `stateOf()` reads `data-done` before falling
    // back to `classList.contains('is-done')` — a fallback a Tier A bar can
    // never satisfy, since `@piju/ui` exposes no `className` at all. Without
    // this the row menu's own `stateOf()` always answered `done: false` for
    // a finished task on the Gantt bar, offering "Mark complete" and POSTing
    // `/complete` to a task that already was. `'1'`/`'0'`, matching
    // `TaskRow.tsx`'s own identical fact.
    done: bar.done ? '1' : '0',
    band: bar.band,
    rank: bar.rank,
    due: bar.dueDate ?? '',
    start: bar.startDate ?? '',
    priority: bar.priority ?? '',
    assignee: bar.assigneeName,
    // `MINE_TIMELINE_SUMMARY_ATTR` — present or absent, never `'0'`:
    // `mineTimelineMayMove()` asks `hasAttribute`, so any value at all
    // refuses the drag.
    ...(bar.summary ? { mineTimelineSummary: '' } : {}),
  };

  return (
    <Pressable
      role="button"
      onPress={props.onOpen}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      title={title}
      dataSet={identity}
      style={[
        styles.bar,
        !milestone && styles.barClip,
        { left, width, top, height, backgroundColor: milestone ? 'transparent' : barColor },
        bar.done && styles.done,
        bar.summary && [styles.summary, { borderColor: barColor }],
        bar.overdue && styles.overdueRing,
        ringCritical && (bar.summary ? styles.criticalSummaryBorder : styles.criticalRing),
        dimmed && styles.dimmed,
      ]}
      testID={props.testID}
    >
      {milestone ? (
        <View style={styles.milestoneRow}>
          <Text
            style={[styles.milestoneGlyph, { color: barColor }]}
            accessibilityLabel={props.typeMilestoneLabel}
            title={props.typeMilestoneLabel}
            testID={part('milestone')}
          >
            {props.icon(GLYPH.milestone)}
          </Text>
          <Text style={styles.milestoneLabel} numberOfLines={1} testID={part('label')}>
            {bar.title}
          </Text>
        </View>
      ) : (
        <Text style={[styles.label, bar.done && styles.doneLabel, bar.summary && styles.summaryLabel]} numberOfLines={1} testID={part('label')}>
          {bar.title}
        </Text>
      )}

      {showGrips && (
        <>
          <View
            aria-hidden
            dataSet={{ mineTimelineGrip: 'start' }}
            style={[styles.grip, styles.gripStart, hovered && styles.gripVisible]}
            testID={part('grip-start')}
          />
          <View
            aria-hidden
            dataSet={{ mineTimelineGrip: 'end' }}
            style={[styles.grip, styles.gripEnd, hovered && styles.gripVisible]}
            testID={part('grip-end')}
          />
        </>
      )}

      {bar.linksUndrawnCount > 0 && (
        <Text
          style={[styles.more, bar.summary && styles.moreOnSummary]}
          accessibilityLabel={bar.linksUndrawnTooltip}
          title={bar.linksUndrawnTooltip}
          testID={part('more')}
        >
          {bar.linksUndrawnCount}
        </Text>
      )}
    </Pressable>
  );
}

/**
 * `.tasks-gantt-deeper` (`timeline.blade.php:512`, styled `gantt.css:222-232`)
 * — how many levels are still folded away inside a sub-task row. Exported
 * from here rather than defined on `MineTimelineGrid.tsx`, because the batch
 * brief assigns "the two badges" to this file even though Blade draws this
 * one inside `.tasks-gantt-name` (the frozen column, `MineTimelineGrid.tsx`'s
 * own concern) and the other (`linksUndrawnCount` above) inside the bar
 * itself — `MineTimelineGrid.tsx` imports this component for its name cell
 * rather than a second copy of the badge markup existing there.
 */
export interface MineTimelineDeeperBadgeProps {
  /** 0 draws nothing at all — matching Blade's own `@if ($deeper > 0)`. */
  count: number;
  /** `trans_choice('app.gantt_subtasks_deeper', count)` — already resolved. Read only when `count > 0`. */
  tooltip?: string;
  icon: (glyph: string) => React.ReactNode;
  testID?: string;
}

export function MineTimelineDeeperBadge(props: MineTimelineDeeperBadgeProps): React.ReactElement | null {
  const tokens = useTokens();

  if (props.count <= 0) {
    return null;
  }

  const styles = StyleSheet.create({
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 1.2,
      marginLeft: 5.6,
    },
    glyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 14,
      color: tokens.muted,
    },
    count: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.88,
      lineHeight: 14,
      fontWeight: '700',
      color: tokens.muted,
    },
  });

  return (
    // ⚠️ `title` READS ON `Text`, NOT `View` — `ViewProps`
    // (`packages/ui/primitives.tsx`) declares no such prop at all (only
    // `TextProps`/`PressableProps` do), so the tooltip goes on the glyph
    // rather than the row; `accessibilityLabel` stays on the row so a screen
    // reader announces the icon and the count together, once.
    <View style={styles.badge} accessibilityLabel={props.tooltip} testID={props.testID}>
      <Text style={styles.glyph} title={props.tooltip}>
        {props.icon(GLYPH.deeper)}
      </Text>
      <Text style={styles.count}>{props.count}</Text>
    </View>
  );
}
