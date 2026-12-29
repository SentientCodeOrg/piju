/**
 * One row of `/plan`'s backlog — the Tier A twin of `plan.blade.php`'s
 * `<div class="tasks-plan-row">` loop body (`:986-1147`).
 *
 * ⚠️ FIX BATCH C'S OWN FINDING C4 — the hourglass estimate, the progress
 * sliver (`data-plan-sliver`/`data-plan-fill`), the "planned X of Y"
 * sentence and the settle sort are drawn now. The controller ships
 * `planEstimates`/`plannedMinutes`/`planOrder`/`planSettled` (confirmed —
 * `PlannerController::show()`'s own return, each with a docblock naming the
 * exact React field it feeds) and nothing read them before this batch;
 * `PlanBacklog.tsx` now threads them down as `estimateMinutes`/
 * `plannedMinutes`/`settled` below, and does the settle SORT itself
 * (`planRow.ts`'s own `sortPlanBacklogRows`) before ever handing rows to
 * this file.
 *
 * ⚠️ THE "ELSEWHERE DAY" LINK IS STILL LEFT OUT, AND THIS TIME IT IS A
 * REPORTED GAP, NOT AN OVERSIGHT — read `planRow.ts`'s own top docblock on
 * `PlanRowDurationWords` first, which explains why `plan_planned_of`/
 * `plan_planned_only` COULD be composed here. `plan_planned_elsewhere` is
 * different: it is ROOT-GROUP ONLY (en:2867 — confirmed absent from the
 * `js` group, which starts at en:3984), so `PijuT`/`t()` cannot reach it,
 * and its `:day` parameter is `Carbon::translatedFormat('D j M')` — genuine
 * server-locale date formatting, not a template a Tier A file may fill in
 * with a formatted number the way `planRowSaid()` does. `usePlanHeadFormat.
 * ts`'s own `planPillDow` takes a disclosed, Intl-based approximation of a
 * SIMILAR fact (a weekday abbreviation) and says so at length; inventing a
 * second one here, for a full sentence this file cannot translate at all,
 * would be the very thing this page's own batch brief warns against most
 * directly. What is needed instead is a controller-composed prop — e.g.
 * `planElsewhere: Record<number, {href: string, dateText: string, said:
 * string}>`, finished server-side the way `weekLine` now is (fix batch C's
 * own C2) — and `PlannerController.php` is off-limits to this batch. See
 * this batch's own report.
 *
 * ⚠️ NO DRAG. `plan.blade.php`'s own top-of-file note: "the whole row is the
 * drag surface" — dropping it onto the clock books time without moving
 * `due_date`. That gesture reads the DOM this file renders (`data-plan-task`
 * below) and is Tier B/pointer work no Tier A view can hold; see AGENTS.md's
 * frontend rule. `data-plan-task` is written so a later drag engine has the
 * same anchor Blade's version does — the id, never `data-task-id` (twenty
 * other modules bind that one; see `plan.blade.php`'s own top-of-file
 * warning) — because §4.13.2 names "drops from the backlog" as part of
 * 13c's own clock composition, a real, near-term reader of this DOM.
 *
 * ⚠️ THREE `dataSet` MARKERS, AND EVERY ONE OF THEM HAS A LIVE READER —
 * `ViewProps.dataSet`'s own docblock: "THIS IS FOR REACHING A MODULE THAT
 * ALREADY EXISTS, NOT FOR STYLING OR FOR TESTS." `data-plan-task` is the
 * row's identity; `data-plan-focus` and `data-plan-open` are the two URLs
 * `web/menu/row.ts`'s `planStateOf()` gates the backlog menu's "Open in focus"
 * and "Open task" rows on, each one built by the server and read off the
 * row rather than assembled in the browser (that file's own rule, stated at
 * `data-block-open` and repeated at `planStateOf`). `testID` is still the
 * hook for a test; `style` is still the hook for appearance.
 *
 * ⚠️ AND THE PARAGRAPH THAT USED TO STAND HERE WAS FALSE, WHICH IS WHY THE
 * MENU LOST TWO ROWS FOR A WHOLE PHASE. It said `web/menu/row.ts` "is one of
 * the 30 deleted at this page's own flip … so a React `/plan` never runs
 * alongside it and the attribute would have no reader," and every word after
 * the first clause followed from a premise that was never true:
 * `web/menu/row.ts` is not a `/plan` module and was not among the deletions —
 * it rides in the ADMIN LAYOUT'S own bundle (`resources/js/pages/
 * app-layouts-admin-2.js`, `@vite`'d from `app/layouts/admin.blade.php`,
 * which `inertia.blade.php` extends), so it is loaded on every document in
 * the product, this one included. `web/app/plan/usePlanRowMenuSeams.ts`
 * exists for no other reason than to publish globals FOR THAT MODULE, on
 * this page, at the same time. The measured cost of the false sentence: the
 * ⋯ on a React backlog row drew two rows where Blade drew four, and a test
 * (`web/app/plan/__tests__/planRowMenuEndToEnd.test.tsx`) was written to
 * pin the absence rather than close it.
 *
 * ⚠️ `data-menu-through` IS STILL NOT DRAWN, AND THAT IS A SEPARATE, LIVE
 * DECISION rather than a leftover of the paragraph above. Blade stamped it
 * on the title so `web/menu/row.ts`'s delegated `contextmenu` listener would
 * NOT stand down over an `<a>`; this row's title is a `Pressable` that
 * react-native-web renders as a plain `<div>` (no `link` entry in its
 * `roleComponents` map), so `standsDownFor`'s `closest('input, textarea,
 * select, a')` matches nothing and there is nothing to stand down from. The
 * day this title becomes a real anchor it must gain `data-menu-through` in
 * the same commit — `web/app/plan/usePlanRowContextMenu.ts`'s own
 * `standsDownFor` docblock says so at length, and it is still correct.
 *
 * ⚠️ THE TITLE IS STILL A CALLBACK, NEVER AN `href` — fix batch C's own
 * finding C5, STILL UNFIXED, but the reason has changed and half of it is
 * gone. Blade's `<a>` is the product's one stable link to the task
 * (`route('app.items.open', ...)`, which 302s to `/t/{id}` —
 * `TaskController::open()`), and a hand-built copy of that path is exactly
 * what this codebase's own `planFocusHrefs` argues against on the same page:
 * "THE SERVER'S URL, NEVER CLIENT-BUILT… the named route is the router's to
 * change." That objection no longer applies: the URL IS on `/plan`'s wire —
 * `PlannerController::show()`'s own `planOpenHrefs`, keyed by task id,
 * `planFocusHrefs`'s twin, threaded down to `openHref` below — so an anchor
 * here would be the server's address and not a client-built one.
 *
 * What is left of C5 is the anchor itself, and the missing piece is NOT the
 * primitive: `@piju/ui`'s `Pressable` takes `href` and react-native-web's
 * `View` renders a real `<a>` for it (`exports/View/index.js`'s own `if
 * (props.href != null)` branch — that prop's docblock says so, and says it
 * is exactly what restores ⌘-click, middle-click and copy-link-address).
 * `openHref` below is already the value it would be given. Two things stand
 * in the way, and both are behaviours this page would otherwise lose:
 *
 * 1. THE PLAIN LEFT CLICK MUST PEEK, NOT NAVIGATE — phase 9c, and vanilla's
 *    own title did it (`planner.js` took the click and handed
 *    `data-plan-task` to the drawer; the `href` stayed for the modified
 *    click). This package's `onPress` is deliberately zero-argument, so a
 *    `Pressable` wired to both `href` and `onPress` cannot `preventDefault()`
 *    and would do BOTH: open the panel and then navigate out of the day the
 *    reader is holding. The package names the shape that works — read the DOM
 *    node off the forwarded `ref` and bind a plain, unmodified-left-click
 *    listener there — which is a `web/` container's job, not this file's.
 * 2. THE NEW ANCHOR MUST CARRY `data-menu-through`, IN THE SAME COMMIT, or
 *    `standsDownFor`'s `closest('a')` starts matching the title and a
 *    right-click on the row's NAME silently stands down
 *    (`usePlanRowContextMenu.ts` warns about this at length).
 *
 * Until both are done `onOpenTask(id)` stands in for the press, and what a
 * reader loses against Blade is narrower than it was: middle-click,
 * cmd-click, copy-link-address and the status-bar preview — not the menu
 * row, which is drawn again.
 *
 * ⚠️ `onRowMenu` IS `(id: number) => void`, NOT A RENDERED PANEL — the same
 * shape `MineCard.tsx`/`MineBoardColumn.tsx` already settled on. The ⋯ opens
 * something the CALLER owns; this file only says which row it was pressed
 * on.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import {
  normalizePlanRow,
  planRowDurationSaid,
  planRowFillPercent,
  planRowSaid,
  type PlanBacklogTask,
  type PlanRowDurationWords,
} from './planRow';

export interface PlanBacklogRowProps {
  task: PlanBacklogTask;
  /** `app.row_menu` — the ⋯ button's `title`/`accessibilityLabel`. */
  rowMenuLabel: string;
  /** `planEstimates[id]` — minutes, 0 where nobody has estimated (draws no hourglass, no sliver track). */
  estimateMinutes: number;
  /** `plannedMinutes[id]` — the STANDING plan from today forward, minutes, 0 where nothing is booked. */
  plannedMinutes: number;
  /** `planSettled[id] === true` — the sort's own answer, pre-computed by the controller; see `planRow.ts`'s own `sortPlanBacklogRows`. */
  settled: boolean;
  /**
   * `planOpenHrefs[id]` — `route('app.items.open', …)`, resolved by
   * `PlannerController::show()`, stamped as `data-plan-open` for
   * `web/menu/row.ts`'s "Open task" row. `null` where the page has no URL for
   * this row: the attribute is then not drawn at all and the menu loses that
   * row, exactly as a Blade row drawn without an `<a href>` did.
   */
  openHref: string | null;
  /**
   * `planFocusHrefs[id]` — `route('app.focus', …)`, stamped as
   * `data-plan-focus`, the attribute name `web/menu/row.ts` has always read and
   * `plan.blade.php` always wrote. `null` behaves as `openHref`'s does.
   */
  focusHref: string | null;
  /** The finished words `planRowSaid`/`planRowDurationSaid` fill in — see `planRow.ts`'s own `PlanRowDurationWords` docblock. */
  durationWords: PlanRowDurationWords;
  /** The container builds `<i className={glyph} aria-hidden />`; this file never sees a class name. */
  icon: (glyph: string) => React.ReactNode;
  onOpenTask: (id: number) => void;
  onRowMenu: (id: number) => void;
  /**
   * A touch host: the row presses to this, a long press calls `onRowMenu`,
   * and the ⋯ is not drawn (as `MineAgendaGrid`'s absent `onRowMenu`).
   */
  onPressRow?: (id: number) => void;
  testID?: string;
}

const GLYPH = {
  ellipsis: 'fas fa-ellipsis',
  hourglass: 'fas fa-hourglass-half',
};

/**
 * The row's `data-*` markers — see this file's own top docblock on all three.
 *
 * ⚠️ AN ABSENT URL IS AN ABSENT ATTRIBUTE, NOT AN EMPTY ONE — AND BOTH WOULD
 * HAVE WORKED, SO THIS IS A CHOICE. `dataSet` renders `''` as a bare
 * attribute (`ViewProps.dataSet`'s own note) and drops `undefined` entirely,
 * and `planStateOf()`'s `|| ''` reads either back as `''` and loses the row
 * either way. Omission is chosen because presence and absence are the only
 * two things a `data-*` attribute can say to a reader that is not this file:
 * a marker present-but-empty claims "there is an answer and it is nothing",
 * which is a different sentence from "the page sent no URL for this row",
 * and the next module to bind one of these will test for presence before it
 * tests for a value. Blade had no such choice to make — it wrote
 * `data-plan-focus` for every row because it held the route for every row;
 * a props map can simply not carry the key.
 */
function rowMarkers(id: number, openHref: string | null, focusHref: string | null): Record<string, string> {
  const markers: Record<string, string> = { planTask: String(id) };

  if (openHref !== null && openHref !== '') markers.planOpen = openHref;
  if (focusHref !== null && focusHref !== '') markers.planFocus = focusHref;

  return markers;
}

export function PlanBacklogRow(props: PlanBacklogRowProps): React.ReactElement {
  const tokens = useTokens();
  const task = normalizePlanRow(props.task);
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}`);

  // `.tasks-plan-row-title:hover { text-decoration: underline }` — a Text's
  // own decoration cannot read a sibling Pressable's `state.hovered`
  // (`TabStripProps`'s hovered-key precedent), so this row holds it itself.
  const [titleHovered, setTitleHovered] = useState(false);
  // `.tasks-plan-row:hover .tasks-rowmenu { opacity: 1 }` (app.css:12684) —
  // the button's OWN `:hover`/`:focus-visible` also reveal it
  // (app.css:12690-12698). Three booleans, not `Pressable`'s own
  // function-of-state `style` prop: this package's `Pressable` renders
  // `children` as a plain node, never re-invoked with `PressableState` the
  // way its `style` prop is (checked against `packages/ui/primitives.tsx`
  // before writing this — `RNPressable`'s own `{children}` is not a
  // render-prop here), so the icon's hover colour has nowhere to read
  // `state.hovered` from except a boolean this file holds itself.
  const [rowHovered, setRowHovered] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [menuHovered, setMenuHovered] = useState(false);
  const [menuFocused, setMenuFocused] = useState(false);

  const estimateMinutes = props.estimateMinutes;
  const plannedMinutes = props.plannedMinutes;
  const hasEstimate = estimateMinutes > 0;
  const estimateText = hasEstimate
    ? planRowDurationSaid(estimateMinutes, props.durationWords.durationUnitHour, props.durationWords.durationUnitMinute)
    : null;
  const fillPercent = planRowFillPercent(estimateMinutes, plannedMinutes);
  const saidText = planRowSaid(estimateMinutes, plannedMinutes, props.durationWords);
  // `.tasks-plan-row.is-settled { opacity: .75 }`, restored to 1 on
  // `:hover`/`:focus-within` (app.css:14172-14175) — approximated from the
  // hover/focus booleans this row already tracks for its own title
  // underline and its ⋯'s reveal, rather than a real `:focus-within` this
  // package has no primitive for.
  const revealed = rowHovered || titleFocused || menuFocused;

  // A touch host presses the whole body; otherwise it stays the plain View it always was.
  const Body: React.ElementType = props.onPressRow ? Pressable : View;
  const bodyPress = props.onPressRow
    ? { onPress: () => props.onPressRow?.(task.id), onLongPress: () => props.onRowMenu(task.id), testID: part('press') }
    : {};

  const styles = StyleSheet.create({
    // `.tasks-plan-row` (app.css:14113-14132). `is-lifted` is not drawn — it
    // depends on a live drag, which this batch does not implement (see this
    // file's own top docblock).
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 5.6,
      paddingVertical: 6.4,
      paddingHorizontal: 8,
      borderWidth: 1,
      borderColor: tokens.line,
      borderRadius: 8,
      backgroundColor: tokens['surface-2'],
    },
    // `.tasks-plan-row.is-settled` (app.css:14172-14175).
    rowSettled: {
      opacity: 0.75,
    },
    body: {
      flexDirection: 'column',
      gap: 2.4,
      minWidth: 0,
      flex: 1,
    },
    // `.tasks-plan-row-title` (app.css:14215-14223).
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      lineHeight: 17.68,
      color: tokens.ink,
      textDecorationLine: 'none',
    },
    titleHover: {
      textDecorationLine: 'underline',
    },
    // `.tasks-plan-row-facts` (app.css:14225-14231).
    facts: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4.8,
    },
    // `.tasks-plan-space` (app.css:14233).
    space: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    // `.tasks-plan-dot` (app.css:14235-14240).
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: tokens.faint,
    },
    spaceText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.13,
      color: tokens['ink-soft'],
    },
    // `.tasks-plan-estimate` (app.css:14242).
    estimate: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    estimateGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.24,
      color: tokens['ink-soft'],
    },
    estimateText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.52,
      lineHeight: 16.13,
      color: tokens['ink-soft'],
    },
    // `.tasks-plan-sliver`/`.tasks-plan-sliver-fill` (app.css:14247-14261):
    // 3px track, 2px radius, `--line`; the fill is `--forest`. Drawn only
    // where there is an estimate — a bar with no denominator is a bar the
    // reader cannot read, the identical rule `PlanWeekStrip.tsx`'s own load
    // bar keeps for a day with nothing on it.
    sliver: {
      height: 3,
      marginTop: 0.8,
      borderRadius: 2,
      backgroundColor: tokens.line,
      overflow: 'hidden',
    },
    sliverFill: {
      height: '100%',
      backgroundColor: tokens.forest,
    },
    // `.tasks-plan-said:not(:empty)` (app.css:14263-14266) — drawn either
    // way, per this file's own top docblock; empty text simply has no
    // padding/colour to speak of, so a bare fontSize is enough here.
    said: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.faint,
    },
    // `.tasks-rowmenu`/`.tasks-plan-rowmenu` (app.css:12658-12699,14205).
    menu: {
      alignSelf: 'flex-start',
      width: 26.4,
      height: 26.4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 6,
      opacity: 0.45,
    },
    menuRevealed: {
      opacity: 1,
    },
    menuHover: {
      backgroundColor: tokens['surface-2'],
    },
    menuGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 18.37,
      color: tokens['ink-soft'],
    },
    menuGlyphHover: {
      color: tokens.ink,
    },
  });

  return (
    <View
      style={[styles.row, props.settled && !revealed && styles.rowSettled]}
      dataSet={rowMarkers(task.id, props.openHref, props.focusHref)}
      onPointerEnter={() => setRowHovered(true)}
      onPointerLeave={() => setRowHovered(false)}
      testID={props.testID}
    >
      <Body style={styles.body} {...bodyPress}>
        <Pressable
          role={props.onPressRow ? 'button' : 'link'}
          onPress={() => (props.onPressRow ? props.onPressRow(task.id) : props.onOpenTask(task.id))}
          onLongPress={props.onPressRow ? () => props.onRowMenu(task.id) : undefined}
          onHoverIn={() => setTitleHovered(true)}
          onHoverOut={() => setTitleHovered(false)}
          onFocus={() => setTitleFocused(true)}
          onBlur={() => setTitleFocused(false)}
          testID={part('title')}
        >
          <Text style={[styles.title, titleHovered && styles.titleHover]}>{task.title}</Text>
        </Pressable>

        {(task.context !== null || hasEstimate) && (
          <View style={styles.facts}>
            {task.context !== null && (
              <View style={styles.space}>
                <View style={styles.dot} aria-hidden />
                <Text style={styles.spaceText}>{task.context}</Text>
              </View>
            )}

            {hasEstimate && (
              <View style={styles.estimate} testID={part('estimate')}>
                {/* On the phone the glyph is a View: inside a Text it is cropped at the top. */}
                {props.onPressRow ? <View aria-hidden>{props.icon(GLYPH.hourglass)}</View> : (
                  <Text style={styles.estimateGlyph} aria-hidden>
                    {props.icon(GLYPH.hourglass)}
                  </Text>
                )}
                <Text style={styles.estimateText}>{estimateText}</Text>
              </View>
            )}
          </View>
        )}

        {/*
          ⚠️ THE TRACK IS DRAWN ONLY WHERE THERE IS AN ESTIMATE — see this
          file's own top docblock and `planRow.ts`'s own `planRowFillPercent`.
          The SENTENCE beside it is always drawn, empty where there is
          nothing to say (`planRowSaid`'s own contract).
        */}
        {hasEstimate && (
          <View style={styles.sliver} aria-hidden testID={part('sliver')}>
            <View style={[styles.sliverFill, { width: `${fillPercent}%` }]} testID={part('sliver-fill')} />
          </View>
        )}

        <Text style={styles.said} testID={part('said')}>
          {saidText}
        </Text>
      </Body>

      {props.onPressRow === undefined && (
      <Pressable
        role="button"
        title={props.rowMenuLabel}
        accessibilityLabel={props.rowMenuLabel}
        aria-haspopup="true"
        onPress={() => props.onRowMenu(task.id)}
        onHoverIn={() => setMenuHovered(true)}
        onHoverOut={() => setMenuHovered(false)}
        onFocus={() => setMenuFocused(true)}
        onBlur={() => setMenuFocused(false)}
        style={[styles.menu, (rowHovered || menuHovered || menuFocused) && styles.menuRevealed, menuHovered && styles.menuHover]}
        testID={part('menu')}
      >
        <Text style={[styles.menuGlyph, menuHovered && styles.menuGlyphHover]}>{props.icon(GLYPH.ellipsis)}</Text>
      </Pressable>
      )}
    </View>
  );
}
