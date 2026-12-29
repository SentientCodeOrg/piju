/**
 * One row of the Home "Today" card's timeline — the Tier A twin of the
 * `<li>` `app.partials.home-card-today_plan.blade.php`'s `@foreach` builds,
 * minus the now-line separator (`today_plan.tsx`, the card, draws that
 * between rows — it is not a fact about any one row).
 *
 * ⚠️ EVERY ROW CARRIES THE WHOLE IDENTITY SET, MOST OF IT NULL — this file
 * reads `row.taskId`/`row.blockId`/`row.eventId` to decide which of four
 * branches it is, exactly as the Blade partial's own `@if`/`@elseif` chain
 * does, and wears the matching `data-*` attributes. See `HomeScreen.php`'s
 * `todayRow()` — the built code, and the authority over the props-contract
 * documents where they differ.
 *
 * ⚠️ FOUR BRANCHES, ONE EACH:
 *   1. `taskId !== null` — a due-timed task. ⚠️ ROUND 5 FIX 3 — THE WHOLE
 *      WRAPPER IS NOW THE PRESS TARGET, not only the title button inside
 *      `TodayRowBody`. `.tasks-today-row[data-task-id] .tasks-today-row-
 *      link:hover` (this file's own `taskLinkHovered`) already tinted the
 *      FULL wrapper — a click 67px right of the title, inside that same
 *      tint, used to do nothing at all (measured in a real browser). The
 *      wrapper is a `Pressable role="presentation" tabIndex={-1}`, the same
 *      shape `Flash.tsx` uses for "the box keeps its press for a mouse,
 *      stops being announced, and leaves the tab order to the action": a
 *      default `role="button"` here would draw a `<button>` wrapping the
 *      title's own `<button>`, which is invalid HTML (batch 8b's measured
 *      finding). No double press either way — react-native-web's own
 *      `PressResponder` calls `event.stopPropagation()` unconditionally on
 *      both `click` and a valid keydown, BEFORE it even asks whether an
 *      `onPress` exists (`PressResponder.js`'s own `onClick`/`onKeyDown`),
 *      so a press that lands on the title fires the title's `onOpenTask`
 *      alone and never reaches this wrapper too; a press anywhere else in
 *      the row's own padding reaches the wrapper because nothing nested
 *      intercepts it there. Carries `data-menu-offers=""` — see the warning
 *      below.
 *   2. `eventId !== null` — a Google or subscribed meeting. The wrapper is a
 *      `Pressable role="button" aria-haspopup="dialog"`, which — per
 *      `role="button"` mapping to a REAL `<button>` on `@piju/ui` (batch 8b's
 *      own measured finding, restated in this batch's brief) — is a plainer
 *      reading of Blade's own hand-rolled `<span role="button"
 *      tabindex="0">` than reproducing the span would have been. Its press
 *      opens the event detail panel; `onOpenMeeting` is a NEW callback this
 *      card's props carry beyond `HomeCardComponentProps` — see this batch's
 *      own report. A SUBSCRIBED `.ics` meeting carries no `eventId` at all
 *      (its feed publishes no per-event address) and never reaches this
 *      branch — it falls to branch 4, exactly as Blade's own comment says.
 *   3. `eventId === null && url !== null` — a block that names a task whose
 *      task the reader can still see (`openUrl`). ⚠️ ROUND 5 — A REAL
 *      ANCHOR AND NOTHING ELSE: NO `onPress` HERE, DELIBERATELY. The wrapper
 *      is a `Pressable href`, kept for every modified click, middle click
 *      and a script-free load; a PLAIN left click peeks at the task panel,
 *      and the half that makes that happen is the CONTAINER's —
 *      `web/app/home/HomeArrange.tsx`'s capture-phase click listener, whose
 *      third arm sits beside the two `HomeEventRow` and `HomeFileRow`
 *      already have. That arm is the vanilla's own door re-pointed:
 *      `task-drawer.js`'s `peekedBlockRow()` matched an `a[href]` inside
 *      `[data-block-task]`, called `preventDefault()` and opened the id the
 *      wrapper names, and it stopped firing only because that file returns
 *      at its own `if (!drawer) return` on every Inertia document (measured
 *      before the arm existed: `GET /items/9/open → GET /t/9`).
 *
 *      ⚠️ AND AN `onPress` HERE IS THE DEFECT, NOT THE FIX — round 5 added
 *      one and a review measured it back out. It rested on `@piju/ui`'s
 *      `Pressable` intercepting the anchor's default; `primitives.tsx`'s own
 *      `href` docblock says the opposite in as many words — this package's
 *      `onPress` is zero-argument by design, so a caller wired to both
 *      `href` and `onPress` cannot reach the click event to
 *      `preventDefault()` it, and the wrapper's own `() => onPress()` throws
 *      the event away. Driving this row measured `onOpenTask` calls = 1 and
 *      `defaultPrevented` = false: the panel opened AND the browser followed
 *      the href a moment later, which is strictly worse than the single
 *      clean navigation it replaced. (The interception contract that IS real
 *      is `Text`'s; the two were confused.) react-native-web's own
 *      `PressResponder.onClick` `preventDefault()`s for a long press or a
 *      selection-terminated gesture and for nothing else — and it calls
 *      `onPress` for a ⌘-click and a shift-click too, so an `onPress` here
 *      would ALSO peek on the one gesture whose whole point is a new tab.
 *      The container's arm asks `navigates(event)` first and takes the plain
 *      press alone, which is what `peekedBlockRow()`'s own `plainPress()`
 *      did.
 *
 *      `aria-haspopup="dialog"` stays conditioned on `row.blockTask !==
 *      null` — the same condition `data-block-task` is stamped under below,
 *      and `data-block-task` is exactly what the container's arm reads, so
 *      the attribute and what a press does agree. `data-menu-through` rides
 *      on the anchor when the row is menued, so a right-click over the link
 *      is not swallowed by `web/menu/row.ts`'s passive-element rule.
 *   4. everything else — a bare block, or a subscribed `.ics` meeting. A
 *      plain, non-interactive `View`, wearing no press of any kind: there is
 *      nowhere for either to go and nothing on this screen to ask either
 *      about.
 *
 * ⚠️ AND THE TASK ROWS DECLARE `data-menu-offers=""` FOR THEMSELVES. The pane
 * around this card declares `ranks` (`HomeView.tsx`'s own root `dataSet`),
 * which is right for a card of work and wrong for a clock: a Today row is
 * one line of a timeline with no priority control anywhere near it, and the
 * deadline strip would be six date buttons on a row drawn AT a time. An
 * EMPTY own-declaration is `stateOf()`'s "none of the sections apply to me"
 * — the search-result row's own precedent, and 8i's own widening of
 * `EVENT_TARGETS`/`BLOCK_TARGETS` to `[data-today-row][data-event-id]` /
 * `[data-today-row][data-block-id]` is what lets a class-less block or
 * meeting row answer the ⋯ and the right-click at all.
 *
 * ⚠️ THE RUN CLUSTER'S GATE IS `blockTaskTime`, READ THROUGH `runChipGate()`
 * — imported from `../run/RunChip`, never re-derived. `blockTaskDo` crosses
 * the wire too (both fields — `HomeScreen.php:1551-1552`) and is carried as
 * a bare `data-block-task-do` attribute for `web/menu/row.ts`'s own read
 * ("Mark complete" on a block row), but this file never reads it itself:
 * gating the ▶ cluster on the editor-level tick instead of the
 * commenter-level `blockTaskTime` would hand a space viewer four buttons
 * whose every press is a 403 — the defect `tests/js/tasks-run-chip.
 * test.mjs:1373`'s loop exists to catch.
 *
 * ⚠️ `role="button"` RENDERS A REAL `<button>`, AND NEVER NESTED INSIDE
 * ANOTHER — batch 8b's measured finding (`FoldCard.tsx`'s own docblock): a
 * `Pressable role="button"` inside another is invalid HTML and silently
 * zeroes the OUTER control's Enter/Space handling. The meeting branch's
 * wrapper, the run cluster and the ⋯ button are therefore SIBLINGS under
 * this file's own root `View`, never nested inside one another —
 * `TaskRow.tsx`'s own precedent.
 *
 * ⚠️ `next` DOES NOT GET RECOMPUTED HERE. `row.next` is
 * `TodayPlanCard::build()`'s `nextUpIndex`, already resolved server-side —
 * this file only reads it to choose a style.
 *
 * ⚠️ TIER A. No `fetch`, no `window`, no `document`, no timers.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { RunChip, runChipGate, type RunChipLabels } from '../run/RunChip';
import { TodayRowBody } from './TodayRowBody';

export interface TodayPlanRowShape {
  /** `TimeBlockChip::TYPE` | `GoogleEventChip::TYPE` | `SubscribedEventChip::TYPE` | `'task'`. Drives which kind style this row wears. */
  type: string;
  title: string;
  time: string;
  /** The time in the reader's clock ("10:00 AM"); `time` stays HH:MM for maths. */
  label?: string;
  minutes: number;
  done: boolean;
  /** `eventHidden` — a meeting the reader has quietened. Faint, not gone. */
  muted: boolean;
  /** `nextUpIndex === this row's index` — read, never recomputed. */
  next: boolean;
  glyph: string | null;
  repeats: boolean;
  taskId: number | null;
  canEdit: boolean;
  taskType: string;
  blockId: number | null;
  blockOpenUrl: string | null;
  blockFocusUrl: string | null;
  /** The task THIS BLOCK plans time for — never `taskId`, which is null on every block row. */
  blockTask: number | null;
  /** The editor-level tick `web/menu/row.ts` reads — NOT the run cluster's own gate. */
  blockTaskDo: boolean;
  /** The commenter-level answer `startRun()` asks for — the run cluster's own gate, read through `runChipGate()`. */
  blockTaskTime: boolean;
  blockRepeat: ({ id: number } & Record<string, unknown>) | null;
  eventId: string | null;
  eventUrl: string | null;
  /** A block's own `openUrl`, or `null` on everything else. The block-with-task anchor's `href`. */
  url: string | null;
  /** `taskId !== null || blockId !== null || eventId !== null` — already resolved server-side. */
  menued: boolean;
}

export interface TodayRowProps {
  row: TodayPlanRowShape;
  /** `null` draws no ⋯ at all, on any branch. */
  rowMenuLabel: string | null;
  timeBlockDoneLabel: string;
  repeatLabel: string;
  icon: (glyph: string) => React.ReactNode;
  onOpenTask?: (id: number) => void;
  /** NEW — not in `HomeCardComponentProps`. See this batch's own report. */
  onOpenMeeting?: (eventId: string) => void;
  /** Task rows only — the same callback `HomeTaskRow`/`HomeEventRow` share. */
  onRowMenu?: (id: number) => void;
  /** NEW — block rows' own ⋯. */
  onBlockMenu?: (blockId: number) => void;
  /** NEW — meeting rows' own ⋯. */
  onEventMenu?: (eventId: string) => void;
  /** The page's one running clock, or `null`. Read from `cards.today_plan.run` by the card, passed straight through. `paused` only means something while this row's own block is the one running — see `RunChip.tsx`'s own docblock on the toggle. */
  run: { taskId: number; paused: boolean } | null;
  /** A finished clock face — ticked by the Tier B host, never here. */
  runFace: string;
  runLabels: RunChipLabels;
  onRunStart?: (taskId: number, blockId: number) => void;
  /** `null` is never passed here — a chip-initiated stop always names its own block (§16.53). */
  onRunStop?: (blockId: number) => void;
  onRunDiscard?: (blockId: number) => void;
  /** No block — see `RunHost.tsx`'s own docblock on `togglePause()` taking none either. */
  onRunTogglePause?: () => void;
  testID?: string;
}

export function TodayRow(props: TodayRowProps): React.ReactElement {
  const tokens = useTokens();
  const { row } = props;

  const isTimeBlock = row.type === 'time_block';
  const isMeetingKind = row.type === 'gcal' || row.type === 'ics';

  // `.tasks-today-row:hover .tasks-rowmenu` (app.css:12676, the same shared
  // list `HomeEventRow.tsx`'s own note reads off for its ⋯) — the WHOLE row,
  // not the link, is what reveals the ⋯; hovering the link, the run cluster
  // or the ⋯ itself all count, because all three sit inside this `View`.
  const [rowHovered, setRowHovered] = useState(false);
  // `.tasks-today-row[data-task-id] .tasks-today-row-link:hover` (app.css:
  // 14613) — branch 1's wrapper is a plain `View` (the press lives on the
  // title button inside `TodayRowBody`), so this is its own local hover via
  // `onPointerEnter`/`onPointerLeave` rather than a `Pressable` callback.
  const [taskLinkHovered, setTaskLinkHovered] = useState(false);
  // `.tasks-rowmenu:hover` (app.css:12681) — its own background/colour, on
  // top of the row-wide reveal above.
  const [menuHovered, setMenuHovered] = useState(false);

  const styles = StyleSheet.create({
    // `.tasks-today-row` (app.css:13889-13897), restated per kind exactly as
    // the stylesheet's own compound selectors do (`.tasks-today-row.tasks-
    // kind--X`), because a bare per-kind rule and this row's base rule are
    // the same specificity in CSS — here there is only ever one rule in
    // force, so no such tie exists, but the SAME three looks are kept.
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3.2,
      borderRadius: 8,
      backgroundColor: tokens['surface-2'],
      borderWidth: 1,
      borderStyle: isTimeBlock || isMeetingKind ? 'dashed' : 'solid',
      borderColor: isTimeBlock ? tokens['line-strong'] : isMeetingKind ? tokens.line : 'transparent',
      opacity: row.muted ? 0.33 : row.done && isTimeBlock ? 0.7 : 1,
    },
    // `.tasks-today-row.is-next` (app.css:14060-14065).
    rowNext: {
      backgroundColor: tokens['accent-tint'],
      borderColor: tokens.accent,
    },
    // `.tasks-today-row-link` (app.css:13921-13935).
    link: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6.4,
      paddingVertical: 4.8,
      paddingHorizontal: 8,
    },
    // `a.tasks-today-row-link:hover` (app.css:14553, branch 3's real anchor)
    // and `.tasks-today-row[data-task-id] .tasks-today-row-link:hover`
    // (app.css:14613, branch 1's `View` — "the hover the anchor used to
    // give, kept for the row that stopped being one") — the same
    // `background: --surface` either way, restated once.
    linkHovered: {
      backgroundColor: tokens.surface,
    },
    // `.tasks-rowmenu` (app.css:12651-12666) — dim until the row, or the ⋯
    // itself, is hovered or focus-within. The precedent this comment used to
    // cite (`RunChip.tsx`'s own "no hover state") no longer holds — that
    // file carries one now too.
    menu: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      opacity: 0.45,
    },
    menuRevealed: {
      opacity: 1,
    },
    // `.tasks-rowmenu:hover` (app.css:12681) — see `HomeEventRow.tsx`'s own
    // note on this identical pair: `opacity` restated even though this
    // row's own nesting already guarantees it whenever `menuHoveredSelf`
    // applies.
    menuHoveredSelf: {
      opacity: 1,
      backgroundColor: tokens['surface-2'],
    },
    menuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens.faint,
    },
    menuGlyphOn: {
      color: tokens.ink,
    },
  });

  const bodyShape = {
    time: row.time,
    label: row.label,
    glyph: row.glyph,
    done: row.done,
    repeats: row.repeats,
    taskId: row.taskId,
    title: row.title,
  };

  const bodyPart = props.testID === undefined ? undefined : `${props.testID}-body`;

  const body = (
    <TodayRowBody
      row={bodyShape}
      timeBlockDoneLabel={props.timeBlockDoneLabel}
      repeatLabel={props.repeatLabel}
      icon={props.icon}
      onOpenTask={props.onOpenTask}
      testID={bodyPart}
    />
  );

  let wrapper: React.ReactNode;

  if (row.taskId !== null) {
    // ⚠️ Branch 1 — a task. ⚠️ ROUND 5 FIX 3 — the WHOLE wrapper is now the
    // press target, matching `taskLinkHovered`'s own full-wrapper tint; the
    // title button inside `body` still fires its own `onOpenTask` and never
    // double-fires with this one — see this file's own top docblock.
    // `role="presentation"` + `tabIndex={-1}` is `Flash.tsx`'s own
    // precedent, so the title stays the only tab stop and the only thing a
    // screen reader hears.
    wrapper = (
      <Pressable
        style={taskLinkHovered ? [styles.link, styles.linkHovered] : styles.link}
        role="presentation"
        tabIndex={-1}
        onPress={() => props.onOpenTask?.(row.taskId as number)}
        onPointerEnter={() => setTaskLinkHovered(true)}
        onPointerLeave={() => setTaskLinkHovered(false)}
        testID={props.testID === undefined ? undefined : `${props.testID}-open`}
      >
        {body}
      </Pressable>
    );
  } else if (row.eventId !== null) {
    // ⚠️ Branch 2 — a Google or subscribed-with-an-id meeting.
    wrapper = (
      <Pressable
        style={styles.link}
        role="button"
        aria-haspopup="dialog"
        onPress={() => props.onOpenMeeting?.(row.eventId as string)}
        testID={props.testID === undefined ? undefined : `${props.testID}-open`}
      >
        {body}
      </Pressable>
    );
  } else if (row.url !== null) {
    // ⚠️ Branch 3 — a block naming a task the reader can still see. A REAL
    // anchor, kept for every modified click, middle click and a script-free
    // load, and carrying NO `onPress` of its own — the plain-left-click peek
    // is `web/app/home/HomeArrange.tsx`'s third capture-phase arm, reading
    // the `data-block-task` stamped on this row's wrapper below. An
    // `onPress` here cannot suppress the anchor and fires on a ⌘-click too,
    // so the row would peek AND navigate; see this file's own top docblock
    // for the measurement. `data-menu-through` only when the row is actually
    // menued (a bare block with a url but no `blockTask` — a contradiction
    // TodayPlanCard::build() never produces — would otherwise wear an
    // opt-out with nothing to opt out of).
    wrapper = (
      <Pressable
        style={({ hovered }) => [styles.link, hovered && styles.linkHovered]}
        href={row.url}
        aria-haspopup={row.blockTask !== null ? 'dialog' : undefined}
        dataSet={row.menued ? { menuThrough: '' } : undefined}
        testID={props.testID === undefined ? undefined : `${props.testID}-open`}
      >
        {body}
      </Pressable>
    );
  } else {
    // ⚠️ Branch 4 — a bare block, or a subscribed `.ics` meeting with no id.
    // Nowhere to go, nothing to ask either about.
    wrapper = <View style={styles.link}>{body}</View>;
  }

  function onMenuPress(): void {
    if (row.taskId !== null) {
      props.onRowMenu?.(row.taskId);
    } else if (row.blockId !== null) {
      props.onBlockMenu?.(row.blockId);
    } else if (row.eventId !== null) {
      props.onEventMenu?.(row.eventId);
    }
  }

  const rowDataSet: Record<string, string> = { todayRow: '' };

  if (row.taskId !== null) {
    // ⚠️ AND DELIBERATELY *NOT* `data-task-row`, WHICH THIS FILE CARRIED FOR
    // ONE COMMIT AND WHICH BROKE THE CURSOR. `web/cursor/row.ts` keeps two
    // sets on purpose — `ROWS` (a row of a list, which the arrows walk) and
    // `PEERS` (a drawing of a task that is NOT such a row, `[data-today-row]`
    // among them) — and `putOn()` tries `ROWS` FIRST and returns. Stamped
    // `data-task-row` this row joined `ROWS`, the `PEERS` branch became
    // unreachable, `fromPeer` stayed false, and peeking from the Today card
    // lit the same task's row two cards away while ↑/↓ started walking the
    // clock. That is verbatim the defect `PEERS`'s own docblock says it
    // exists to prevent, and a clock is not a list.
    //
    // The ⋯ that stamp was meant to fix is reached by this row's OWN
    // spelling instead: `Home.tsx`'s `onRowMenu` falls back to
    // `[data-today-row][data-task-id]`, and `web/menu/row.ts`'s
    // `MENU_TARGETS` carries the same, beside the `.tasks-today-row` its
    // Blade twin wore.
    rowDataSet.taskId = String(row.taskId);
    rowDataSet.taskType = row.taskType;
    rowDataSet.canEdit = row.canEdit ? '1' : '0';
    // ⚠️ THE ROW'S OWN, AND EMPTY — see this file's own top docblock.
    rowDataSet.menuOffers = '';
  } else if (row.blockId !== null) {
    rowDataSet.blockId = String(row.blockId);
    if (row.blockOpenUrl !== null) rowDataSet.blockOpen = row.blockOpenUrl;
    if (row.blockFocusUrl !== null) rowDataSet.blockFocus = row.blockFocusUrl;
    if (row.blockTask !== null) rowDataSet.blockTask = String(row.blockTask);
    // ⚠️ BARE, PRESENCE-ONLY — Blade's own `@if(...) data-block-task-do
    // @endif`, never `="0"`. `web/menu/row.ts` reads it this way.
    if (row.blockTaskDo) rowDataSet.blockTaskDo = '';
    if (row.blockTaskTime) rowDataSet.blockTaskTime = '';
    if (row.blockRepeat !== null) {
      rowDataSet.blockRecurrence = String(row.blockRepeat.id);
      const { id: _id, ...rest } = row.blockRepeat;
      rowDataSet.blockRepeat = JSON.stringify(rest);
    }
  } else if (row.eventId !== null) {
    rowDataSet.eventId = row.eventId;
    if (row.eventUrl !== null) rowDataSet.eventUrl = row.eventUrl;
    if (row.muted) rowDataSet.eventHidden = '1';
    // ⚠️ THE ONE THING THE ROW SAYS THAT ONLY THE EVENT PANEL ASKS FOR, and
    // the half `web/chrome/EventDetailDialogHost.tsx` has no other way to
    // reach. Its loading heading exists so the box never opens empty on a
    // slow connection: the vanilla read the chip's `title` on the calendar
    // and `.tasks-today-row-title`'s text on this row. `@piju/ui` exposes no
    // `className` at all, so the second reader answers `null` here forever,
    // and `TodayRowBody`'s title is a bare `<Text>` with nothing to key on —
    // reading the row's own `textContent` instead would put the clock and the
    // kind glyph into the heading. `data-event-title` is that element's
    // answer, spelt as an attribute, beside the identity the panel already
    // resolves the row by. Both halves or neither: the selector that reads it
    // is `titleOf()`'s, and `eventDetailStore.ts`'s `SHAPES` is what finds
    // this node at all.
    rowDataSet.eventTitle = row.title;
  }

  const runGated = runChipGate(row);
  const running = props.run !== null && row.blockTask !== null && props.run.taskId === row.blockTask;

  return (
    <View
      style={[styles.row, row.next && styles.rowNext]}
      onPointerEnter={() => setRowHovered(true)}
      onPointerLeave={() => setRowHovered(false)}
      dataSet={rowDataSet}
      testID={props.testID}
    >
      {wrapper}

      {runGated && (
        <RunChip
          taskId={row.blockTask as number}
          blockId={row.blockId as number}
          title={row.title}
          face={props.runFace}
          state={running ? 'running' : 'idle'}
          paused={running && props.run !== null && props.run.paused}
          labels={props.runLabels}
          icon={props.icon}
          onStart={() => props.onRunStart?.(row.blockTask as number, row.blockId as number)}
          onStop={() => props.onRunStop?.(row.blockId as number)}
          onDiscard={() => props.onRunDiscard?.(row.blockId as number)}
          onTogglePause={props.onRunTogglePause}
          // `.tasks-today-row:hover .tasks-run-press` (app.css:12771) — this
          // row's own hover reveals the cluster too; see `RunChip.tsx`'s own
          // docblock on `revealed`.
          revealed={rowHovered}
          testID={props.testID === undefined ? undefined : `${props.testID}-run`}
        />
      )}

      {row.menued && props.rowMenuLabel !== null && (
        <Pressable
          style={({ focused }) => [
            styles.menu,
            (rowHovered || focused) && styles.menuRevealed,
            menuHovered && styles.menuHoveredSelf,
          ]}
          dataSet={{ rowMenu: '', ...(row.blockId !== null ? { rowMenuBlock: String(row.blockId) } : {}) }}
          accessibilityLabel={props.rowMenuLabel}
          title={props.rowMenuLabel}
          aria-haspopup="true"
          onPress={onMenuPress}
          onHoverIn={() => setMenuHovered(true)}
          onHoverOut={() => setMenuHovered(false)}
          testID={props.testID === undefined ? undefined : `${props.testID}-menu`}
        >
          <Text style={menuHovered ? [styles.menuGlyph, styles.menuGlyphOn] : styles.menuGlyph}>{props.icon('fas fa-ellipsis')}</Text>
        </Pressable>
      )}
    </View>
  );
}
