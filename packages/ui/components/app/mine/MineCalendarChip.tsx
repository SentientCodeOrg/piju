/**
 * One calendar chip — the Tier A twin of `calendar-chip.blade.php` (432L) and
 * `calendar-chip-body.blade.php` (181L), for `/mine`'s month, week and year
 * calendar (stage 4a; `cal=day`/`cal=days` are 4b and draw nothing here yet).
 *
 * ⚠️ THREE BRANCHES, ONE COMPONENT, EXACTLY AS BLADE SPLITS THEM
 * (`calendar-chip.blade.php:140-431`): a TASK chip (`chip.taskId !== null`,
 * `kind` one of `task`/`milestone`/`approval`), a GOOGLE event
 * (`taskId === null && kind === 'gcal'`), and everything else — a subscribed
 * (`ics`) feed event or a time block (`taskId === null && kind !== 'gcal'`).
 * **No chip ever carries more than one of `taskId`/`eventId`/`blockId`** —
 * repeated as a warning throughout the Blade partial this ports, and this
 * file's own identity-attribute block below follows the same rule: never more
 * than one of `data-task-id`/`data-event-id`/`data-block-id` on one node.
 *
 * ⚠️ COLOUR IS A PURE FUNCTION OF PRIORITY FOR THE TASK BRANCH AND FOR
 * NOTHING ELSE. `CalendarChip::fromTask()` (`app/Services/CalendarChip.php:111`)
 * derives it from `priority`; a Google, subscribed or time-block chip carries
 * its OWN colour and sets `priority: ''` precisely so this file keeps it
 * (`MineWire.php:2894`). This file therefore reads `chip.color` FIRST, on
 * every branch, and only falls back to `PRIORITY_COLOUR` when `color` is
 * `null` — never the other way around, or five Google calendars paint one
 * accent.
 *
 * ⚠️ EVERY FACT IS ALWAYS IN THE DOM, following `MineCard.tsx:8-22`'s own
 * discipline exactly: this file draws every `data-fact` node unconditionally
 * and hides an unanswered one with `styles.hidden` (`display: 'none'`),
 * because the reader's own "Card details"-equivalent toggle for the calendar
 * (`data-details` on the calendar's scope, `calendar.blade.php:46`) patches
 * CSS on an ALREADY-RENDERED node — it does not, and structurally cannot,
 * re-render every chip on the grid. `context` is the one fact Blade never
 * gates by `data-details` at all (`app.css:3457`'s own note, cited in the
 * markup map) — drawn here whenever `chip.context` is non-null, unconditionally.
 *
 * ⚠️ NO `aria-keyshortcuts`. Blade's own segment chip carries
 * `aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight Alt+ArrowLeft
 * Alt+ArrowRight"` when `segment !== null && canEdit` (`calendar-chip.blade.php:184`).
 * `packages/ui/primitives.tsx` forwards no such prop — checked directly against
 * its full `aria-*` allow-list (`aria-hidden`, `aria-labelledby`, `aria-rowcount`,
 * `aria-rowindex`, `aria-level`, `aria-live`, `aria-current`, `aria-controls`,
 * `aria-pressed`, `aria-haspopup`, `aria-activedescendant`, plus
 * `accessibilityState.{checked,disabled,expanded,selected}`) — a confirmed
 * primitive gap, the same shape as `ScheduleCalendar.tsx`'s own disclosed
 * `aria-live` gap, not a guess. Reported rather than silently dropped.
 *
 * ⚠️ NO "OVERDUE" STATE ON THIS CHIP, AND THAT IS BLADE'S OWN CHOICE, NOT A
 * GAP. `MineCard.tsx`'s board card tints its due chip red when
 * `task.due.overdue`; this file's Blade twin does not — `calendar-chip-body
 * .blade.php`'s own `.tasks-fact--due` carries no overdue-conditional class,
 * and `app.css:3499`'s rule for it (`gap: .2rem`) is the only declaration
 * touching that fact at all (grepped directly, no hit for `overdue` anywhere
 * near `tasks-fact--due` or `tasks-calendar-item`). If the calendar is meant
 * to gain the board's overdue tint as a deliberate improvement, that is a
 * decision for the lead, not something invented here.
 *
 * ⚠️ `d/m` AND `d/m/Y` ARE STRING SLICES, NOT `new Date`. The due fact
 * (`Carbon::parse(due)->format('d/m')`, `calendar-chip-body.blade.php:124`)
 * takes an already-resolved `Y-m-d` wire string and reorders its digits —
 * no timezone, no instant, no `Date` object is involved, so this does not
 * reach for the calculator prop the grid file needs for month/week
 * arithmetic. Given a real `Y-m-d`, `ymdToDm()` below cannot disagree with
 * Carbon's own `d/m`.
 *
 * ⚠️ FIVE `js` LANG KEYS THIS FILE WANTS ARE MISSING FROM THE `js` GROUP —
 * present only in the ROOT group, which the browser never receives
 * (`lang/en/app.php`'s `js` block starts at `:3790`; grepped the whole file,
 * not assumed). Each is documented at its own call site in `MineCalendarGrid
 * .tsx` or here, with the root-group line and the nearest existing `js` key
 * used meanwhile. Not fixed here — `AGENTS.md` forbids editing `lang/`.
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp } from '../../../index';

import { useTokens } from '../../../tokens';
import { LabelChip, type LabelChipShape } from '../LabelChip';
import { durationLabel } from './agendaCalc';
import { clockLabel } from '@piju/core/when/format';

/** `Task::kind()` for a task-branch chip; a fixed literal for anything else. */
export type MineCalendarChipKind = 'task' | 'milestone' | 'approval' | 'gcal' | 'ics' | 'time_block';

/** `''` is the sentinel meaning "not priority-driven" — see this file's own top docblock. */
export type MineCalendarChipPriority = 'urgent' | 'high' | 'medium' | 'low' | '';

export interface MineCalendarChipAssignee {
  name: string;
  initials: string;
}

/** `chip.fields[]` — coloured custom-field answers, task chips only. */
export interface MineCalendarChipField {
  id?: number;
  name: string;
  value: string;
  /** Already validated (`/^#[0-9a-fA-F]{6}$/`) or `null` — `LabelChipShape.color`'s own rule. */
  color: string | null;
}

/**
 * One calendar chip, however Tier B resolved it off the wire's own
 * `MineCalendarChip` (`props.ts:570-635`) — `labelIds`/`assignedTo` already
 * resolved into `labels`/`assignee` below, exactly as `MineCardTask` takes an
 * already-resolved `labels`/`assignee` rather than raw ids
 * (`MineCard.tsx`'s own docblock). This file imports NOTHING from
 * `resources/js/web/` (`TierAStaysPortableTest` refuses it), so this shape is
 * declared fresh here rather than imported.
 *
 * ⚠️ FOUR FIELDS THE CURRENT WIRE CANNOT FILL, KEPT ANYWAY. `blockOpenUrl`,
 * `blockFocusUrl`, `blockLinkedTaskId` and `blockTaskDo` mirror
 * `calendar-chip.blade.php:343-387`'s own `open_url`/`focus_url`/`block_task`/
 * `block_task_do`, none of which `MineCalendarChip` on `props.ts` carries
 * today (checked directly — that interface has no `block_*` key at all). Kept
 * optional and unpopulated rather than omitted, so this component does not
 * have to change shape the day `props.ts` gains them; until then every caller
 * simply never sets them, and the affected branch (a time block linked to a
 * task) renders as its own inert default.
 */
export interface MineCalendarChipShape {
  /** Null for anything that is not a task. */
  taskId: number | null;
  /** Google events only. */
  eventId: string | null;
  /** Time blocks only. */
  blockId: string | null;
  title: string;
  /** `Y-m-d`, or `null` on the undated pile. */
  due: string | null;
  /** `Y-m-d`. `null` on a one-day chip with no separate start. */
  start: string | null;
  /** `H:i`, or `null` for "all day"/untimed. */
  time: string | null;
  /**
   * The chip's own drawn length, in minutes — `data-agenda-when`'s own input
   * (stage 4b, batch H). Optional/`undefined` on every non-agenda caller
   * (`MineCalendarGrid`'s month/week chips carry no length at all), which
   * `durationLabel(chip.minutes ?? 0, …)` already reads as "say nothing" —
   * no other call site needed a change for this to land safely.
   */
  minutes?: number | null;
  kind: MineCalendarChipKind;
  done: boolean;
  priority: MineCalendarChipPriority;
  /** Set whenever colour does NOT come from priority (`MineWire.php:2894`) — read verbatim, never recomputed. */
  color: string | null;
  /**
   * `$mayEdit` already resolved (`calendar-chip.blade.php:69`: `chip.can_edit
   * === null ? ($canEdit ?? false) : (bool)chip.can_edit`) — Tier B's job,
   * since it needs the PAGE's own `canEdit` to fall back to, which this
   * per-chip shape has no business carrying. Gates the drag grips and the
   * `data-can-edit` attribute `calendar-dnd.js`/`calendar-span.js` read.
   */
  canEdit: boolean;
  repeats: boolean;
  /** `data-rank` — never shown, only for `resort.js`'s calendar-side twin, if one is ever built. `''` when the row has no rank. */
  rank: string;
  fields: MineCalendarChipField[];
  labels: LabelChipShape[];
  assignee: MineCalendarChipAssignee | null;
  /** Event chips only — the calendar's/subscription's own name. */
  context: string | null;
  /**
   * TASK CHIPS ONLY — the board this task lives on, `props.ts`'s own
   * `spaceId`, carried through unresolved (the Arrange panel's own filter
   * needs the id, not a name two differently-named-but-distinct spaces could
   * collide on — `context` above stays the resolved display name for both).
   */
  spaceId?: number;
  /**
   * ARRANGE PANEL CHIPS ONLY (No date/Overdue) — `props.ts`'s own `parentId`,
   * absent on a top-level task and on every grid chip. The panel's hierarchy
   * flatten reads it; nothing else does.
   */
  parentId?: number;
  /** Google chips only. */
  eventHidden: boolean;
  /** See this file's own top docblock — not in the wire today. */
  blockOpenUrl?: string | null;
  blockFocusUrl?: string | null;
  /** The linked task's id — `chip.block_task` (`calendar-chip.blade.php:371`). Distinct from `taskId` above, which is always `null` on a time-block-kind chip by construction. */
  blockLinkedTaskId?: number | string | null;
  blockTaskDo?: boolean;
}

/** `$slot`'s own geometry when this chip is a lane segment, not a plain day chip — `MineSpanGeometry` (`props.ts:753-758`), renamed field-for-field. */
export interface MineCalendarChipSegment {
  /** How many grid cells wide this segment draws. */
  cells: number;
  /** No start grip without this. */
  starts: boolean;
  /** No end grip without this. */
  ends: boolean;
}

/** Words this file does not vary itself — Tier A calls no translator. */
export interface MineCalendarChipVocabulary {
  /** `app.row_menu` — js group, `:1479`. */
  rowMenu: string;
  /** `app.type_milestone` — js group, `:513`. */
  typeMilestone: string;
  /** `app.type_approval` — js group, `:514`. */
  typeApproval: string;
  /**
   * ⚠️ STAND-IN. `app.google_event` ("Google Calendar event") lives only at
   * `lang/en/app.php:2323`, in the ROOT group — absent from the `js` group
   * entirely (grepped the whole `js` block, no hit). Pass `t('event_calendar')`
   * ("Calendar", js group) here meanwhile — the nearest existing `js` key —
   * never invent new English for it.
   */
  googleEvent: string;
  /** `app.time_block` — js group, `:1029`. */
  timeBlock: string;
  /** `app.repeat` — js group, `:885`. */
  repeats: string;
  /** `app.time_block_done` — js group, `:1043`. */
  timeBlockDone: string;
  /** `app.priority_urgent` — js group, `:505`. */
  priorityUrgent: string;
  /** `app.priority_high` — js group, `:512`. */
  priorityHigh: string;
  /** `app.priority_medium` — js group, `:511`. */
  priorityMedium: string;
  /** `app.priority_low` — js group, `:510`. */
  priorityLow: string;
  /**
   * `app.duration_unit_hour`/`app.duration_unit_minute` — js group, `:1013-1014`.
   * `data-agenda-when`'s own units (stage 4b, batch H). Optional: absent on
   * every caller that never sets `chip.minutes` either (`durationLabel(0, …)`
   * ignores its units argument regardless — see that function's own "empty
   * for non-positive" rule), so month/week's existing `MineCalendarChipVocabulary`
   * literal needed no change for this pair to land safely.
   */
  durationUnitHour?: string;
  durationUnitMinute?: string;
}

/**
 * A touch host's own wrapper round one agenda chip — the phone's native
 * long-press menu and its drag. `style` is what the wrapper must wear for the
 * chip inside to keep its size (a block's chip fills the block's height).
 */
export type MineChipHold = (chip: MineCalendarChipShape, node: React.ReactElement, style?: object) => React.ReactElement;

export interface MineCalendarChipProps {
  dragDisabledReason?: string;
  chip: MineCalendarChipShape;
  /**
   * `24h` or `12h` (plan D9/D10) — `chip.time` stays wire `H:i`; only the
   * two displayed labels below read this. Defaults to `24h`, which
   * reproduces every existing caller's output unchanged.
   */
  clock?: '24h' | '12h';
  /** `null`/absent for a plain day chip; set only inside a lane strip (`calendar-chip.blade.php`'s two call sites). */
  segment?: MineCalendarChipSegment | null;
  /** A one-day task chip's own end grip — week only (calendar-scroll plan H); pulled, it makes the chip a bar. */
  endGrip?: boolean;
  /**
   * `$rowMenu` param. Blade's own two call sites both pass `true`
   * (`calendar.blade.php:267`, `undated.blade.php:42`) — kept as a prop
   * rather than hardwired so a lane segment (which never wants one: `$rowMenu
   * = ... && segment === null`) can say so explicitly by passing `false`
   * rather than this file re-deriving Blade's own `segment === null` half of
   * the gate from a prop that might drift from the `segment` prop above.
   */
  offerRowMenu?: boolean;
  /**
   * The outbox mark: a write for this chip is queued and has not landed.
   *
   * ⚠️ VISIBLE ONLY BECAUSE THIS PORT MADE IT POSSIBLE. Blade's calendar sends
   * none of its four writes through the offline queue, so it never has a
   * pending chip to draw. The React calendar does (settled with the user,
   * 2026-09-10, contract §2.1), and a write that queues silently is worse than
   * one that fails loudly — so the mark comes with it.
   *
   * Same name and same type as `MineCard.tsx:314`'s and
   * `MineListRow.tsx:736`'s, so a host wiring all three from one `pendingIds`
   * set does not have to remember which is which.
   */
  pending?: boolean;
  vocabulary: MineCalendarChipVocabulary;
  /** Renders an FA glyph — Tier B's job; see `MineCard.tsx`'s identical seam. */
  icon: (glyph: string) => React.ReactNode;
  /**
   * Extra style merged onto the chip's own ROOT, after everything this file
   * computes itself — never a wrapper. `MineCalendarGrid.tsx`'s undated-pile
   * cap (`.tasks-undated .tasks-calendar-item { max-width: 20rem; }`, Blade's
   * own scoped rule — the pile's OWN card carries no such cap, only what sits
   * inside it, see this file's neighbour's own top docblock) is the only
   * caller today. Landing this on the existing root rather than a fresh
   * wrapper keeps the chip a DIRECT child of whatever zone rendered it — the
   * zone rule this whole port is built around.
   */
  style?: StyleProp;
  /**
   * Absent draws no press affordance at all — matching Blade exactly for an
   * ics/subscribed chip and a bare time block with no linked task, NEITHER of
   * which ever gets `tabindex`/`role="button"` in `calendar-chip.blade.php`
   * (Branch C only gains them `if (chip.block_task !== null)`,
   * `:371-374`). A caller passes this whenever the branch below computes
   * `interactive: true`.
   */
  onOpen?: () => void;
  /** The ⋯ was pressed. Read only when the row-menu button actually renders — see `rowMenu` below. */
  onRowMenu?: () => void;
  /** A touch host's long press on the chip itself (the phone's row menu). Web callers pass none. */
  onLongPress?: () => void;
  /** The finger leaving the chip, however it left — a touch host's let-go after that long press. */
  onPressOut?: () => void;
  /**
   * `data-agenda-when`'s own visibility (parity review #6) — `.tasks-calendar-
   * scope .tasks-agenda .tasks-calendar-when` (`app.css:2694`): shown on every
   * chip drawn inside the agenda's clock or band, hidden everywhere else
   * (`.tasks-calendar-when { display: none }`, `app.css:2667`, is every other
   * caller's own default). Absent/`false` for every non-agenda caller
   * (`MineCalendarGrid.tsx`'s month/week/undated chips) — unchanged, matching
   * that default; `MineAgendaBlock.tsx`/`MineAgendaBand.tsx` pass `true`.
   *
   * ⚠️ A PROP, NOT A CSS DESCENDANT SELECTOR THIS FILE LEAVES TO WIN. This
   * node's `display: none` (`styles.hidden`) reaches the DOM INLINE, which no
   * stylesheet rule can ever beat regardless of specificity — inline `style`
   * always wins over any selector. `app.css:1935-1936`'s own
   * `[data-mine-agenda-brief] [data-agenda-when] { display: inline }` could
   * therefore never restore this on a non-brief block; the caller has to say
   * so instead, the same way every other Tier A state in this directory is
   * computed in JavaScript rather than left for a cascade to resolve.
   */
  agendaWhen?: boolean;
  /**
   * `data-agenda-at`'s own visibility (parity review #6) — `.tasks-calendar-
   * scope .tasks-agenda .tasks-agenda-block.is-brief .tasks-calendar-at`
   * (`app.css:2681`): shown ONLY on a brief agenda block (`MineAgendaBlock
   * .tsx`'s own `isBrief()`) — never a band chip, which is never brief, and
   * never outside the agenda. See `agendaWhen` above for why this is a prop.
   */
  agendaAt?: boolean;
  /**
   * Opt-in, default unchanged (`undefined`/`false`): draws the title alone,
   * on one line, and nothing else — no kind mark, no repeat/done tick, no
   * facts row, whatever `hasFacts` would otherwise say. The phone's all-day
   * agenda band is the first caller (`MineAgendaBand.tsx`'s own `compactChips`
   * — an iOS-style "a few rows, then +N more" strip has no room for a fact
   * line under each title). Web and desktop never set this, so their chips
   * are untouched.
   */
  compactChips?: boolean;
  testID?: string;
}

const GLYPH = {
  rowMenu: 'fas fa-ellipsis',
  milestone: 'fas fa-diamond',
  approval: 'fas fa-stamp',
  google: 'fas fa-calendar',
  timeBlock: 'fas fa-hourglass-half',
  repeat: 'fas fa-rotate',
  clock: 'far fa-clock',
  blockDone: 'fas fa-check',
  context: 'fas fa-table-columns',
  /**
   * ⚠️ #10 — THE CONTEXT FACT'S OWN GOOGLE GLYPH, NEVER `GLYPH.google`.
   * `calendar-chip-body.blade.php:171-178`: `$chip['type'] === GoogleEventChip
   * ::TYPE ? 'fa-calendar-days' : 'fa-table-columns'` — copied, not chosen on
   * meaning. `GLYPH.google` (`fa-calendar`, plain) is the KIND MARK's own
   * glyph (the line-1 icon saying "this is a Google event"); reusing it here
   * drew the same glyph twice on one chip and was never what Blade drew for
   * the calendar-name fact specifically.
   */
  contextGoogle: 'fas fa-calendar-days',
};

/** `Y-m-d` → `d/m`, matching `Carbon::parse($due)->format('d/m')` — see this file's own top docblock on why this is safe without a `Date`. */
function ymdToDm(ymd: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
}

export function MineCalendarChip(props: MineCalendarChipProps): React.ReactElement {
  const tokens = useTokens();
  const { chip, icon, vocabulary } = props;
  const chipTime = chip.time === null ? '' : clockLabel(chip.time, props.clock ?? '24h');
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  const isTask = chip.taskId !== null;
  const isGoogle = chip.taskId === null && chip.kind === 'gcal';
  // Branch C: a subscribed/ics event, a bare time block, or a task-linked time block.
  const isOther = chip.taskId === null && chip.kind !== 'gcal';

  // `$rowMenu` (`calendar-chip.blade.php:133`): `(param ?? false) && (id !==
  // null || isEvent) && segment === null`. `isEvent` there means "has an
  // `event_id`", i.e. Google only — an ics chip never has one (Structural
  // identity rule, markup map §4) and never gets a row menu either.
  const segment = props.segment ?? null;
  const rowMenu = (props.offerRowMenu ?? false) && (isTask || isGoogle) && segment === null;

  // A subscribed/ics chip and a bare time block draw no press affordance at
  // all in Blade (Branch C gains `role="button"` only `if (chip.block_task
  // !== null)`). A task-linked block is drawn interactive here too, though
  // the wire cannot populate `blockLinkedTaskId` yet — see this file's own
  // top docblock.
  // A read-only event WITH an id — the desktop's Mac calendars (S1a) — opens
  // its details panel; the web's subscribed chips carry none and stay inert.
  const opensEvent = isOther && chip.kind === 'ics' && chip.eventId !== null;
  const interactive = isTask || isGoogle || opensEvent || (isOther && chip.kind === 'time_block' && chip.blockLinkedTaskId != null);

  // ⚠️ COLOUR: `chip.color` FIRST, on every branch — see this file's own top
  // docblock. Only a task chip with no explicit colour reaches the priority
  // map, and `''`/absent both read as `'medium'`, matching `CalendarChip
  // .php:111`'s own `PRIORITY_COLOUR[...] ?? 'var(--accent)'` fallback.
  const priorityColor: Record<'urgent' | 'high' | 'medium' | 'low', string> = {
    urgent: tokens.brick,
    high: tokens.gold,
    medium: tokens.accent,
    low: tokens['line-strong'],
  };
  const laneColor = chip.color ?? priorityColor[chip.priority === '' || chip.priority === undefined ? 'medium' : chip.priority];

  const hasFacts =
    chip.due !== null ||
    chip.assignee !== null ||
    chip.labels.length > 0 ||
    chip.priority === 'urgent' ||
    chip.priority === 'high' ||
    chip.priority === 'medium' ||
    chip.priority === 'low' ||
    chip.fields.length > 0 ||
    chip.context !== null;

  // The kind mark(s) — `calendar-chip-body.blade.php:23-64`'s `$marks` table:
  // at most one "what kind of thing is this" icon, plus an independent repeat
  // icon, so at most two.
  const kindMark: { glyph: string; label: string } | null =
    chip.kind === 'milestone'
      ? { glyph: GLYPH.milestone, label: vocabulary.typeMilestone }
      : chip.kind === 'approval'
        ? { glyph: GLYPH.approval, label: vocabulary.typeApproval }
        // A feed or phone event wears the Google event's calendar too, as Home's Today rows do (`eventTodayRow`).
        : chip.kind === 'gcal' || chip.kind === 'ics'
          ? { glyph: GLYPH.google, label: vocabulary.googleEvent }
          : chip.kind === 'time_block'
            ? { glyph: GLYPH.timeBlock, label: vocabulary.timeBlock }
            : null;

  const doneTick = chip.kind === 'time_block' && chip.done;

  // `1rem = 16px` throughout this port — `ScheduleCalendar.tsx`'s own
  // conversions (e.g. `.8rem` -> `12.8`) confirm the ratio.
  const styles = StyleSheet.create({
    // `.tasks-calendar-item` (app.css:3362-3373).
    //
    // ⚠️ #14 (drag review) — `position: 'relative'`, WHICH WAS MISSING. The
    // two span grips below (`styles.grip`) are `position: 'absolute'`; without
    // a positioned ancestor of their own, `top`/`bottom`/`left`/`right: 0`
    // resolve against whatever ANCESTOR happens to be positioned instead —
    // measured as the row-menu button on a neighbouring chip, since nothing
    // else in this tree declares a positioning context. This is the fix, not
    // a repositioning of the grips themselves: they were always correct
    // relative to a properly contained root.
    chip: {
      position: 'relative',
      flexDirection: 'column',
      borderRadius: 5,
      paddingVertical: 2.88,
      paddingHorizontal: 5.6,
      borderLeftWidth: 3,
      borderLeftColor: laneColor,
      backgroundColor: tokens['surface-2'],
    },
    /**
     * ⚠️ THE GUTTER THE ⋯ SITS IN, AND IT MUST BE HERE RATHER THAN IN
     * `app.css`. `app.css:3911-3922`'s twin pairs an absolutely-positioned ⋯
     * with `padding-right: 26px` on the chip — but react-native-web writes
     * this style's padding INLINE (`padding: 2.88px 5.6px`), and an inline
     * declaration beats any stylesheet. The rule was added to `app.css`, its
     * selector matched, its media query matched, and the computed value
     * stayed 5.6px: the title ran 19.4px PAST the ⋯ on every month, week,
     * band and undated chip. The absolute half landed; this half could not.
     *
     * ⚠️ AND IT IS UNCONDITIONAL ON `rowMenu`, not on a pointer query, because
     * a portable style cannot ask one. Blade reserves 26px for a fine pointer
     * and 34px for a coarse one; 34 is the one a thumb needs and the one a
     * mouse merely has a little more air in, so the wider number is the safe
     * single answer. `app.css:3930`'s coarse branch is where 34 comes from.
     */
    chipRowMenuGutter: {
      paddingRight: 34,
    },
    // `.tasks-kind--gcal` / `.tasks-kind--ics` (app.css:12894-12901): dashed
    // top/right/bottom in the fixed neutral `line` token — never the event's
    // own colour.
    chipEventBorder: {
      borderTopWidth: 1,
      borderRightWidth: 1,
      borderBottomWidth: 1,
      borderTopColor: tokens.line,
      borderRightColor: tokens.line,
      borderBottomColor: tokens.line,
      borderStyle: 'dashed',
    },
    // `.tasks-kind--time_block` (app.css:12994-12999): dashed all four sides,
    // fixed `line-strong` — never tinted by anything task/event-like.
    chipBlockBorder: {
      borderWidth: 1,
      borderColor: tokens['line-strong'],
      borderLeftColor: tokens['line-strong'],
      borderStyle: 'dashed',
    },
    chipDone: {
      opacity: 0.7,
    },
    chipMuted: {
      opacity: 0.33,
    },
    // The outbox mark — `.is-outbox-pending` in the offline stylesheet, drawn
    // here the same way `MineCard.tsx:439` draws it: 1px dashed faint, inset
    // by one so it does not eat the chip's own edge.
    //
    // ⚠️ THE FOUR LONG HANDS, NEVER THE `outline` SHORTHAND, which
    // `packages/ui/style.ts` refuses outright ("use borderColor, or leave
    // focus to the platform"). A border here would move the text, and these
    // chips are 15px tall.
    chipPending: {
      outlineStyle: 'dashed',
      outlineWidth: 1,
      outlineColor: tokens.faint,
      outlineOffset: -1,
    },
    // `.is-span` (app.css:3623-3639): a lane strip's own segment — a row, not
    // a column, fixed height, own radius/background. `width`/`z-index`/
    // `position` are the grid file's job (they depend on the cell's own
    // layout), not this chip's.
    chipSpan: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 18.4,
      paddingHorizontal: 6.4,
      borderRadius: 4,
    },
    // `.is-cut-left`/`.is-cut-right` (app.css:3652-3660): squared off on the
    // side the bar carries on past, no border on the cut-left side (no
    // coloured head where the bar does not begin).
    chipCutLeft: {
      borderLeftWidth: 0,
      borderTopLeftRadius: 0,
      borderBottomLeftRadius: 0,
    },
    chipCutRight: {
      borderTopRightRadius: 0,
      borderBottomRightRadius: 0,
    },
    hidden: {
      display: 'none',
    },
    line: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3.2,
    },
    // `.tasks-calendar-item.is-span` is itself a row (see `chipSpan` above),
    // so the title line has to be told to shrink inside it or the row never
    // wraps and the chip overflows its own cell — Blade gets this for free
    // from `calendar-chip-body.blade.php`'s own block-level `<span>` sitting
    // inside a flex parent; this file has to say it explicitly.
    lineInSpan: {
      flex: 1,
      minWidth: 0,
    },
    kindIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.6,
    },
    kindIconMilestone: { color: tokens.gold },
    kindIconApproval: { color: tokens['accent-deep'] },
    kindIconEvent: { color: chip.color ?? tokens.faint },
    kindIconBlock: { color: tokens.faint },
    repeatIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.6,
      color: tokens.faint,
    },
    doneTickIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.6,
      color: tokens.forest,
    },
    title: {
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 15.12,
      color: tokens.ink,
    },
    titleDone: {
      textDecorationLine: 'line-through',
      color: tokens.muted,
    },
    when: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.4,
      lineHeight: 14.56,
      color: tokens.muted,
    },
    facts: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4,
      // ⚠️ NO `marginTop`. `app.css:3696-3701`'s `.tasks-calendar-facts` is
      // `display:flex; flex-wrap:wrap; gap:.2rem; align-items:center` and
      // nothing else — the 1.6px that used to sit here was not in the twin,
      // and it is the whole of a band chip measuring 44px against Blade's 42
      // (42.36 + 1.6 = 43.96). Measured on both pages, same chip, same day.
    },
    fact: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3.2,
    },
    // A long name must ellipsize inside a narrow week cell, not spill over its neighbours.
    factFit: {
      minWidth: 0,
      maxWidth: '100%',
    },
    /**
     * ⚠️ THE CONTEXT FACT IS NOT THE OTHERS, AND THIS IS WHERE THE CHIP'S LAST
     * FEW PIXELS WERE. `app.css:3782-3794`'s `.tasks-calendar-item
     * .tasks-fact--context` is a rule of its own: `margin-top: .16rem`,
     * `font-size: .63rem`, `font-weight: 700`, `--faint`. React drew it with
     * the generic `fact`/`factText` pair, so a month chip measured 35.88
     * against Blade's 39 — its facts row is the context fact ALONE, so the
     * missing 2.56px margin is the whole of the row's height. A band chip hid
     * the same gap, because its row is sized by the assignee avatar instead:
     * both sides measured 21.5 there whether the margin was present or not.
     *
     * ⚠️ WHICH IS ALSO WHY A `marginTop` ON THE FACTS ROW WAS THE WRONG PLACE
     * FOR IT. One used to sit there and made the band 1.6px too tall while
     * leaving month and week short; `.tasks-calendar-facts`
     * (`app.css:3696-3701`) really has no margin. Moving it to the fact that
     * Blade actually gives one answers both chips instead of trading them.
     */
    contextFact: {
      marginTop: 2.56,
      maxWidth: '100%',
    },
    contextText: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.08,
      lineHeight: 13.608,
      fontWeight: '700',
      color: tokens.faint,
    },
    factText: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      lineHeight: 13,
      color: tokens.muted,
    },
    factIcon: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.6,
      color: tokens.faint,
    },
    dueGap: {
      gap: 3.2,
    },
    avatar: {
      width: 15,
      height: 15,
      flexShrink: 0,
      borderRadius: 7.5,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens['accent-tint'],
    },
    avatarText: {
      fontFamily: tokens['font-sans'],
      fontSize: 8.32,
      fontWeight: '800',
      color: tokens['accent-deep'],
    },
    priorityFactText: {
      fontFamily: tokens['font-sans'],
      fontSize: 9.92,
      lineHeight: 13,
      fontWeight: '700',
      color: tokens.muted,
    },
    grip: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: 10,
    },
    gripStart: { left: 0 },
    gripEnd: { right: 0 },
    // Mostly in the cell's padding, clear of the ⋯ pinned 1px in from the right.
    gripChip: { right: -4, width: 6 },
    // ⚠️ OPACITY-ON-HOVER NOT REPRODUCED — DISCLOSED, NOT SILENT. Blade hides
    // this at rest on a fine pointer only (`.tasks-calendar-item > .tasks-
    // rowmenu`, app.css:4008-4021, `@media (hover: hover) and (pointer:
    // fine)`) and keeps it at rest on a coarse one (no override needed there
    // — the unconditional base rule never sets `opacity: 0`, but it does not
    // leave the button fully opaque either: `.tasks-rowmenu`'s own rule,
    // app.css:12664, rests it at `opacity: .45`). This component takes no
    // `pointerIsCoarse` prop (unlike `MineBoardColumn.tsx`/`MineListRow.tsx`,
    // which do), so there is no signal here to tell the two apart; hiding it
    // unconditionally would leave a touch reader with no way to reach it at
    // all, the exact regression this codebase's own agenda/board fixes were
    // written to avoid. Flagged for whoever adds that prop — only the
    // self-hover background below is restored here, and the `.45` resting
    // fade is not restated either, so this ⋯ is brighter than Blade's own on
    // both pointers, not merely un-hidden on the coarse one.
    rowMenuButton: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // `.tasks-rowmenu:hover` (app.css:12681-12685) — background only, same
    // call as `MineListRow.tsx`'s own `toolButtonHot` for the identical
    // shared class (a Tier A `Text`'s `color` cannot inherit from a hovered
    // ancestor the way the DOM icon does).
    rowMenuButtonHover: {
      backgroundColor: tokens['surface-2'],
    },
    rowMenuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      color: tokens.faint,
    },
    // `.tasks-calendar-item:hover` (app.css:3716) — background only; its own
    // `color: var(--ink)` is left off (see this batch's report: the chip's
    // several child texts carry their own resolved colours — `title` alone
    // already rests at `tokens.ink` — and forcing the rest to ink on hover
    // would be a wider, unreviewed recolour of a shared, heavily-reused
    // component well past a single hover restoration).
    chipHover: {
      backgroundColor: tokens['accent-tint'],
    },
  });

  const priorityFactLabel =
    chip.priority === 'urgent'
      ? vocabulary.priorityUrgent
      : chip.priority === 'high'
        ? vocabulary.priorityHigh
        : chip.priority === 'medium'
          ? vocabulary.priorityMedium
          : chip.priority === 'low'
            ? vocabulary.priorityLow
            : '';

  // Identity attributes — never more than one of the three, matching the
  // Structural identity rule (markup map §4). `data-can-edit`/`data-start`/
  // `data-due`/`data-time`/`data-priority`/`data-assignee`/`data-rank`/
  // `data-task-type` are read verbatim off Blade's own task-chip branch
  // (`calendar-chip.blade.php:143-173`) and ARE consumed by name today —
  // `calendar-dnd.js:162` and `calendar-span.js:138` both read
  // `data-can-edit`, and `calendar-span.js:218-329` reads `data-start`/
  // `data-due` back off a bar mid-drag. None of these eight are in the
  // contract's §0 table; added here because they are load-bearing for
  // whichever engine batch C forks from those two files, and named in this
  // file's own report rather than invented silently.
  //
  // ⚠️ #23 — NOT FIXED, AND CANNOT BE FROM HERE. `calendar-chip.blade.php:
  // 174-178` also writes one `data-{factName}` per `TaskSort::facts()` entry,
  // for `resort.js`'s client-side re-sort after a drag. This chip is not
  // handed that data at all — `MineWire.php:2876` (`unset($chip['facts'], ...)`)
  // strips it off every calendar chip on the wire, so there is nothing here to
  // stamp. No reader-visible effect today (React re-renders from props rather
  // than re-sorting the DOM in place), but it does mean `resort.js` can never
  // be reached from this calendar until the wire keeps `facts` and this
  // file's own `MineCalendarChipShape` grows a field for it — a wire change,
  // reported rather than worked around.
  const identity: Record<string, string> = { mineCalChip: '', ...(props.dragDisabledReason ? { agendaDragDisabled: '', tip: props.dragDisabledReason } : {}) };

  if (isTask) {
    identity.taskId = String(chip.taskId);
    identity.taskRow = '';
    identity.taskType = chip.kind;
    identity.canEdit = chip.canEdit ? '1' : '0';
    identity.rank = chip.rank;
    identity.start = chip.start ?? '';
    identity.due = chip.due ?? '';
    identity.time = chip.time ?? '';
    identity.priority = chip.priority;
    identity.assignee = chip.assignee?.name ?? '';
  } else if (isGoogle) {
    identity.eventId = chip.eventId ?? '';
    identity.canEdit = '0';
    if (chip.eventHidden) identity.eventHidden = '1';
  } else if (chip.blockId !== null) {
    identity.blockId = chip.blockId;
    identity.start = chip.start ?? '';
    identity.due = chip.due ?? '';
    identity.time = chip.time ?? '';
    // `blockOpenUrl`/`blockFocusUrl`/`blockTaskDo` are not on the wire today
    // (this file's own top docblock) — rendered when a future host supplies
    // them, silently absent meanwhile, matching Blade's own `@if` gates.
    if (chip.blockOpenUrl !== undefined && chip.blockOpenUrl !== null) identity.blockOpen = chip.blockOpenUrl;
    if (chip.blockFocusUrl !== undefined && chip.blockFocusUrl !== null) identity.blockFocus = chip.blockFocusUrl;
    if (chip.blockLinkedTaskId !== undefined && chip.blockLinkedTaskId !== null) identity.blockTask = String(chip.blockLinkedTaskId);
    if (chip.blockTaskDo === true) identity.blockTaskDo = '';
  }

  if (segment !== null) {
    identity.mineCalSpan = '';
    if (!segment.starts) identity.cutLeft = '';
    if (!segment.ends) identity.cutRight = '';
  }

  // `data-row-menu-for` — the react-specific bridge `useMineRowMenu.ts`
  // needs, on the BUTTON, never the chip root (Blade's own button carries no
  // such attribute at all; it walks the DOM instead). Copied from
  // `MineCard.tsx:762` verbatim, per this batch's brief.
  const rowMenuForId = isTask ? String(chip.taskId) : (chip.eventId ?? '');

  const content = (
    <>
      <View style={[styles.line, segment !== null && styles.lineInSpan]}>
        {/* `.tasks-calendar-at`/`.tasks-calendar-when` — `calendar-chip-body
            .blade.php`'s title line also carries these two, read/rewritten by
            the agenda modules (`data-agenda-at`, `data-agenda-when`,
            `data-when-untimed`). RESOLVED, stage 4b (batch H, per
            `stage4b-findings.md` L35): two facts on two cadences, never one
            string rendered twice. `data-agenda-at` = `hhmm(start)`, written
            when a gesture LANDS — already correct here, unchanged: it simply
            echoes `chip.time`, which every agenda caller already sets to
            `hhmm(block.start)`. `data-agenda-when` = `durationLabel(minutes)`,
            written every FRAME of a drag/resize — `chip.minutes` is plain
            React state on this file's own caller, so a re-render already
            recomputes it on every frame with no imperative rewrite needed
            here. `chip.minutes` is `undefined` on every month/week chip, and
            `durationLabel(0, …)` answers `''` for a non-positive length, so
            this stays exactly as invisible there as it was before. */}
        <Text style={[styles.when, !props.agendaAt && styles.hidden]} dataSet={{ agendaAt: '' }} testID={part('at')}>
          {chipTime}
        </Text>

        {!props.compactChips && kindMark !== null && (
          <Text
            style={[
              styles.kindIcon,
              chip.kind === 'milestone' && styles.kindIconMilestone,
              chip.kind === 'approval' && styles.kindIconApproval,
              (chip.kind === 'gcal' || chip.kind === 'ics') && styles.kindIconEvent,
              chip.kind === 'time_block' && styles.kindIconBlock,
            ]}
            accessibilityLabel={kindMark.label}
            title={kindMark.label}
            testID={part('kind')}
          >
            {icon(kindMark.glyph)}
          </Text>
        )}

        {!props.compactChips && chip.repeats && (
          <Text style={styles.repeatIcon} accessibilityLabel={vocabulary.repeats} title={vocabulary.repeats} testID={part('repeat')}>
            {icon(GLYPH.repeat)}
          </Text>
        )}

        {!props.compactChips && doneTick && (
          <Text style={styles.doneTickIcon} accessibilityLabel={vocabulary.timeBlockDone} title={vocabulary.timeBlockDone} testID={part('done-tick')}>
            {icon(GLYPH.blockDone)}
          </Text>
        )}

        {/* ⚠️ `title` LANDS HERE, NOT ON THE OUTER CONTAINER, when that
            container is a plain `View` (the non-interactive branch below) —
            `ViewProps` carries no `title` route at all, only `Text`/
            `Pressable` do (`DateChip.tsx`'s own identical, disclosed
            workaround). Hovering the chip's own padding then shows nothing;
            recorded rather than silently treated as exact. The interactive
            branch below ALSO sets `title` on its own `Pressable` root
            (which does support it), so this is not a second source of
            truth — both simply say `chip.title`. */}
        <Text
          style={[styles.title, chip.done && styles.titleDone]}
          dataSet={{ taskTitle: '' }}
          title={interactive ? undefined : chip.title}
          numberOfLines={1}
          testID={part('title')}
        >
          {chip.title}
        </Text>

        <Text style={[styles.when, !props.agendaWhen && styles.hidden]} dataSet={{ agendaWhen: '', whenUntimed: chip.time === null ? '1' : '0' }} testID={part('when')}>
          {durationLabel(chip.minutes ?? 0, { hour: vocabulary.durationUnitHour ?? '', minute: vocabulary.durationUnitMinute ?? '' })}
        </Text>
      </View>

      {/* `.tasks-calendar-item.is-span .tasks-calendar-facts { display:
          none; }` (app.css:3647) — Blade still RENDERS this row for a
          segment, CSS only hides it; matched here with `styles.hidden`
          rather than skipping the render, so `hasFacts`'s own gate stays
          independent of `segment`, exactly as Blade's is. */}
      {hasFacts && !props.compactChips && (
        <View style={[styles.facts, segment !== null && styles.hidden]} testID={part('facts')}>
          <View style={[styles.fact, styles.dueGap, chip.due === null && styles.hidden]} dataSet={{ fact: 'due' }} testID={part('due')}>
            <Text style={styles.factIcon}>{icon(GLYPH.clock)}</Text>
            <Text style={styles.factText}>{chip.due === null ? '' : ymdToDm(chip.due)}</Text>
            <Text style={styles.factText} dataSet={{ chipClock: '' }}>
              {chipTime}
            </Text>
          </View>

          {/* `title` duplicated onto both inner `Text`s, never the outer
              `View` — `ViewProps` carries no `title` route at all; the same
              "hovering either half shows it" workaround `MineCard.tsx`'s own
              blocked-chip uses for an icon+label pair (see that file's own
              top docblock). */}
          <View style={[styles.fact, styles.factFit, chip.assignee === null && styles.hidden]} dataSet={{ fact: 'assignee' }} testID={part('assignee')}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText} title={chip.assignee?.name}>
                {chip.assignee?.initials ?? ''}
              </Text>
            </View>
            <Text style={[styles.factText, styles.factFit]} title={chip.assignee?.name} numberOfLines={1}>
              {chip.assignee?.name ?? ''}
            </Text>
          </View>

          {/* ⚠️ #9 — `data-fact="labels"`, WHICH WAS MISSING. The gate itself
              already exists and already works — `CalendarHost.tsx` stamps
              `data-mine-board-scope` alongside `data-mine-cal-scope` on the
              calendar's own root specifically so the board's shipped
              `[data-mine-board-scope]:not([data-details~="labels"]) [data-fact
              ="labels"]` (app.css:728-732) reaches here too (that file's own
              top docblock). This node simply never carried the marker for
              that rule to select. `LabelChip` itself carries no `dataSet`
              route of its own (packages/ui shares it across every screen; not
              this batch's file), so the marker sits on a plain wrapping
              `View` instead — never a wrapper around a CHIP in the zone-rule
              sense (this is a label pill nested well inside one chip's own
              facts row, not the chip's own root), so the zone rule this
              file's neighbour is built around is untouched. */}
          {chip.labels.map((label) => (
            <View key={label.id} style={styles.fact} dataSet={{ fact: 'labels' }} testID={part(`label-${label.id}`)}>
              <LabelChip label={label} />
            </View>
          ))}

          <View
            style={[styles.fact, chip.priority !== 'urgent' && chip.priority !== 'high' && chip.priority !== 'medium' && chip.priority !== 'low' && styles.hidden]}
            dataSet={{ fact: 'priority', priority: chip.priority }}
            testID={part('priority')}
          >
            <Text style={styles.priorityFactText}>{priorityFactLabel}</Text>
          </View>

          {/* ⚠️ #9 — `data-fact="fields"`, WHICH WAS MISSING (same already-
              working, reused board gate as labels above; this node already
              existed, it just never carried the marker the CSS rule selects
              on). */}
          {chip.fields.map((field, index) => (
            <View key={`${field.name}-${index}`} style={styles.fact} dataSet={{ fact: 'fields', ...(field.id === undefined ? {} : { factField: `field.${field.id}` }) }} testID={part(`field-${index}`)}>
              <Text style={[styles.factText, field.color !== null && { color: field.color }]} title={field.name}>
                {field.value}
              </Text>
            </View>
          ))}

          <View style={[styles.fact, styles.contextFact, chip.context === null && styles.hidden]} testID={part('context')}>
            <Text style={styles.factIcon} title={chip.context ?? undefined}>
              {/* ⚠️ #10 — `GLYPH.contextGoogle`, NOT `GLYPH.google`. See this
                  file's own GLYPH table for why. */}
              {icon(chip.kind === 'gcal' ? GLYPH.contextGoogle : GLYPH.context)}
            </Text>
            <Text style={[styles.factText, styles.contextText]} title={chip.context ?? undefined} numberOfLines={1}>
              {chip.context ?? ''}
            </Text>
          </View>
        </View>
      )}
    </>
  );

  const chipStyle: StyleProp = [
    styles.chip,
    rowMenu && styles.chipRowMenuGutter,
    segment !== null && styles.chipSpan,
    isGoogle && styles.chipEventBorder,
    isOther && chip.kind !== 'time_block' && styles.chipEventBorder,
    isOther && chip.kind === 'time_block' && styles.chipBlockBorder,
    chip.done && styles.chipDone,
    chip.eventHidden && styles.chipMuted,
    segment !== null && !segment.starts && styles.chipCutLeft,
    segment !== null && !segment.ends && styles.chipCutRight,
    props.pending === true && styles.chipPending,
    // Last, so a caller's own cap (the undated pile's 20rem) can override
    // anything above it — never a wrapper, see this prop's own docblock.
    props.style,
  ];

  const body = (
    <>
      {content}

      {rowMenu && (
        <Pressable
          role="button"
          accessibilityLabel={vocabulary.rowMenu}
          title={vocabulary.rowMenu}
          aria-haspopup="true"
          dataSet={{ rowMenu: '', rowMenuFor: rowMenuForId }}
          onPress={() => props.onRowMenu?.()}
          style={(state) => [styles.rowMenuButton, state.hovered && styles.rowMenuButtonHover]}
          testID={part('menu')}
        >
          <Text style={styles.rowMenuGlyph}>{icon(GLYPH.rowMenu)}</Text>
        </Pressable>
      )}

      {segment !== null && chip.canEdit && (
        <>
          {segment.starts && <View style={[styles.grip, styles.gripStart]} aria-hidden dataSet={{ mineCalSpanGrip: 'start' }} testID={part('grip-start')} />}
          {segment.ends && <View style={[styles.grip, styles.gripEnd]} aria-hidden dataSet={{ mineCalSpanGrip: 'end' }} testID={part('grip-end')} />}
        </>
      )}

      {segment === null && props.endGrip === true && isTask && chip.kind !== 'milestone' && chip.canEdit && chip.due !== null && (
        <View style={[styles.grip, styles.gripChip]} aria-hidden dataSet={{ mineCalSpanGrip: 'end' }} testID={part('grip-end')} />
      )}
    </>
  );

  if (interactive) {
    // `aria-haspopup="dialog"` on a Google event (`calendar-chip.blade.php:268`)
    // and on a time block with a linked task (`:373`) — never on a plain task
    // chip, which carries neither (`:179`, just `role="button" tabindex="0"`).
    const opensDialog = isGoogle || opensEvent || (isOther && chip.kind === 'time_block');

    return (
      <Pressable
        role="button"
        aria-haspopup={opensDialog ? 'dialog' : undefined}
        onPress={() => props.onOpen?.()}
        onLongPress={props.onLongPress}
        onPressOut={props.onPressOut}
        style={(state) => [chipStyle, state.hovered && styles.chipHover]}
        title={props.dragDisabledReason ? undefined : chip.title}
        dataSet={identity}
        testID={props.testID}
      >
        {body}
      </Pressable>
    );
  }

  // No `title` here — `ViewProps` has no such route at all (see the title
  // `Text` node above, inside `content`, for where it actually lands).
  return (
    <View style={chipStyle} dataSet={identity} testID={props.testID}>
      {body}
    </View>
  );
}
