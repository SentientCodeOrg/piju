/**
 * `PopoverField` / `PopoverList` — the inline "opens a list under itself"
 * idiom every picker on the task detail screen now uses: the per-board
 * section picker (`BoardsRow`), the head's people "+", the labels wall's
 * "+", each dependency direction's "+", the move-to-space picker, and now
 * this file's own custom-field `select`/`date` controls.
 *
 * ⚠️ EXTRACTED FROM `TaskDetailView.tsx`, WHICH IS WHERE BOTH USED TO LIVE,
 * UNEXPORTED, AS "local helpers — small enough not to earn their own file."
 * `CustomFieldList.tsx` needing the identical idiom for an editable
 * `select`/`date` field is what changed that: `TaskDetailView.tsx` imports
 * `CustomFieldList`, so a reverse import back into that file would be
 * circular. Two callers is what "earning their own file" meant.
 *
 * ⚠️ THE STACKING-CONTEXT FIX LIVES IN `PopoverField` ITSELF, AND IT IS ONLY
 * HALF THE FIX. react-native-web's base `View` is `position: relative;
 * z-index: 0`, so every sibling in a column (a section, a row, a grid cell)
 * is its own stacking context and a LATER one paints over an EARLIER one's
 * open, absolutely-positioned popover regardless of the popover's own
 * `zIndex`. This file's `wrap` carries `zIndex: 30` while open (0 otherwise)
 * and the popover panel itself repeats `zIndex: 30` — but that only lifts
 * the popover over whatever sits INSIDE the same immediate parent. The
 * CALLER carries the other half: whichever row/cell/section actually
 * CONTAINS the open `PopoverField` must raise ITS OWN wrapper the identical
 * way (`BoardsRow`'s own `styles.chipAbove`, `TaskDetailView`'s own
 * `styles.sectionAbove`, `CustomFieldList`'s own per-cell and per-row
 * equivalents) or a later sibling at THAT level still paints over it.
 *
 * ⚠️ ESCAPE AND AN OUTSIDE CLICK ARE THE CONTAINER'S JOB, AND THE TWO
 * ATTRIBUTES BELOW ARE HOW IT FINDS THIS POPOVER. Vanilla shuts a popover on
 * Escape and puts focus back on its trigger — `task-drawer.js:10843-10855`,
 * *"Escape shuts the POPOVER rather than the drawer behind it"* — and stops
 * the event (`:10851-10852`) so the drawer behind does not close with it. A
 * `document`-level, CAPTURE-phase listener is the only way to see either
 * event at all: react-native-web's `Pressable` calls `stopPropagation()` on
 * `click` and `keydown`, so a bubble-phase listener never fires
 * (`ColourDot.tsx:13-21` states the same contract verbatim, and
 * `SpaceSettings.tsx:307-336` is the working implementation this follows).
 *
 * Tier A may not touch `document`, so this file marks the two boundaries the
 * container's listener needs and nothing more:
 *   - `data-popover-open` on the WRAP, only while open — it holds the trigger
 *     AND the panel, so `closest('[data-popover-open]')` is the "was this
 *     click inside the popover that is currently open?" test in one call.
 *     Only-while-open is what makes pressing a DIFFERENT, closed popover's
 *     trigger dismiss this one, and pressing THIS one's trigger not
 *     double-fire.
 *   - `data-popover-panel` on the panel, so the container can tell the
 *     trigger (the first focusable in the wrap that is NOT in the panel)
 *     from the panel's own contents when it puts focus back.
 */

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from '@piju/ui';

import { FieldInput } from '@piju/ui/components/FieldInput';
import { useTokens } from '@piju/ui/tokens';
import { Avatar } from '@piju/ui/components/app/Avatar';

/**
 * One row that opens a popover list under itself — the shape the deleted
 * top-level board/section picker used to need, `BoardsRow`'s own per-board
 * section picker (batch V5) needs now, and §11's move-to-space picker could
 * (it currently borrows only `PopoverList` below, with its own trigger —
 * see `ActsMenu`). Carries the `zIndex` half of the stacking-context fix;
 * the CALLER carries the other half on the section's own wrapper — see this
 * file's own top docblock.
 */
export function PopoverField(props: {
  label?: string;
  value?: string;
  open: boolean;
  onToggle: () => void;
  chevron?: React.ReactNode;
  children: React.ReactNode;
  testID: string;
  /**
   * ⚠️ FIX BATCH V5 — NEW. A smaller trigger for a control that sits inside
   * a chip-height row (`BoardsRow`'s own per-board section picker) rather
   * than the page's own uncaptioned property grid. `false` (this file's
   * original, still spacious shape) is the default for every other caller —
   * there is none left today, but the flag stays opt-in rather than
   * flipping the default, so a future full-width caller need not ask for it
   * back.
   */
  compact?: boolean;
  /**
   * ⚠️ NEW. A caller whose trigger is not this field's own "value +
   * chevron" row — the four "+" pickers converted off `AddPicker`'s centred
   * overlay (people, labels, boards, dependencies), each already drawing
   * its own icon-only `Pressable` — supplies it here instead, and
   * `label`/`value`/`chevron` go unused. `null` draws NO trigger at all: a
   * caller whose own trigger is drawn elsewhere (`DependencyList`'s own
   * "+", already inside its own `position: relative` wrapper) reuses only
   * the popover panel this component positions and stacks. `undefined`
   * (every caller before this batch) keeps the original row.
   */
  trigger?: React.ReactNode | null;
  /**
   * ⚠️ NEW. `'right'` lines the popover's own right edge up with the
   * trigger's, for a trigger that sits near the panel's own right edge (the
   * head's people "+", each dependency direction's "+") rather than
   * overflowing further right — `ActsMenu`'s/`AccessPanel`'s own hand-rolled
   * `right: 0` popovers are the same idiom, precedented elsewhere on this
   * page. Defaults to `'left'`, the original and only behaviour before this.
   */
  align?: 'left' | 'right';
}): React.ReactElement {
  const tokens = useTokens();
  const compact = props.compact ?? false;
  const align = props.align ?? 'left';

  const styles = StyleSheet.create({
    wrap: {
      position: 'relative',
      zIndex: props.open ? 30 : 0,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: compact ? 4 : 8,
      minHeight: compact ? 22 : 36,
      paddingHorizontal: compact ? 6 : 8,
      borderRadius: compact ? 999 : 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    value: {
      /**
       * ⚠️ `flex: 0` HERE DREW THE WORD AT ZERO WIDTH — a compact field showed
       * its chevron and nothing else. react-native-web does not map `flex: 0`
       * to `0 0 auto`: `createReactDOMStyle` writes `flex: 0 1 0%`, so the
       * label got `flex-basis: 0%` with nothing to grow it back, and the
       * `overflow: hidden` that `numberOfLines={1}` brings clipped what was
       * left. Measured on `/t/4`: the board row's section field held the text
       * "Done" at `clientWidth: 0` inside a 56px pill. A compact field sizes to
       * its own word (vanilla's chips do), so it grows not at all and shrinks
       * when the row runs out of room — spelled as the three longhands, never
       * as the shorthand this comment exists about.
       */
      flexGrow: compact ? 0 : 1,
      flexShrink: 1,
      flexBasis: compact ? 'auto' : 0,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: compact ? 11.5 : 13.44,
      lineHeight: compact ? 17.25 : 20.16,
      fontWeight: 600,
      color: tokens.ink,
    },
    chevron: {
      fontFamily: tokens['font-sans'],
      fontSize: compact ? 9 : 10,
      lineHeight: compact ? 13.5 : 15,
      color: tokens.faint,
    },
    popover: {
      position: 'absolute',
      top: '100%',
      ...(align === 'right' ? { right: 0 } : { left: 0 }),
      marginTop: 4,
      minWidth: compact ? 160 : 220,
      zIndex: 30,
      backgroundColor: tokens.surface,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 10,
      padding: 4,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.18,
      shadowRadius: 18,
    },
  });

  return (
    <View
      style={styles.wrap}
      // ⚠️ ONLY WHILE OPEN — see this file's own top docblock. `undefined`
      // renders no attribute at all (`ViewProps.dataSet`'s own `!= null`
      // branch), which is exactly what "this popover is shut" has to look
      // like to the container's `closest()`.
      dataSet={props.open ? { popoverOpen: '' } : undefined}
      testID={props.testID}
    >
      {props.trigger !== undefined ? (
        props.trigger
      ) : (
        <Pressable
          role="button"
          accessibilityLabel={props.label}
          accessibilityState={{ expanded: props.open }}
          onPress={props.onToggle}
          style={styles.row}
          testID={`${props.testID}-open`}
        >
          <Text style={styles.value} numberOfLines={1}>
            {props.value}
          </Text>
          <Text style={styles.chevron} aria-hidden>
            {props.chevron}
          </Text>
        </Pressable>
      )}

      {props.open && (
        <View style={styles.popover} dataSet={{ popoverPanel: '' }} testID={`${props.testID}-popover`}>
          {props.children}
        </View>
      )}
    </View>
  );
}

/**
 * The list inside a `PopoverField` — one press-to-pick row each.
 *
 * ⚠️ `search`. The four "+" pickers converted off `AddPicker`'s own
 * centred overlay (people, labels, boards, dependencies) need the same
 * client-side `includes()` filter that component already ran
 * (`AddPicker.tsx`'s own top docblock: "NO SEARCH DEBOUNCE … filtering is a
 * client-side `includes()` over a list already in memory"). `undefined`
 * draws no search box at all.
 *
 * ⚠️ THE QUERY RESETS FOR FREE. This component is already only ever
 * mounted while its own `PopoverField` is `open` (`{props.open && …}`), so
 * closing and reopening UNMOUNTS and REMOUNTS it — `useState('')` below
 * starts blank again every time, with no reset plumbing needed anywhere
 * else, the same free reset `SubtaskComposer`'s own conditionally-rendered
 * date popover already banks on.
 *
 * ⚠️ POPOVER FIX PASS — CAPPED AT ROUGHLY TEN ROWS, NOW SCROLLS. Every
 * caller used to render `options` in full, so a workspace with sixty people
 * or eighty labels turned its own picker into "an endless list" (the user's
 * own words) with no way to reach the bottom other than scrolling the whole
 * page underneath it. `styles.optionsScroll`'s `maxHeight: 340` is ten of
 * THIS list's own rows, measured off `option`/`text` below — a row is
 * `paddingVertical` top+bottom (7.2 × 2 = 14.4) plus `text.lineHeight`
 * (19.68) = 34.08px, and 10 × 34.08 = 340.8, rounded down to 340. The SEARCH
 * BOX and the loading/empty state stay where they were for search's own
 * sake — `TeamCard.tsx`'s own `optionsScroll` docblock states the same
 * split ("Caps at list's own [height] minus roughly the search field's own
 * height, so the field stays put and only the matches scroll under it") —
 * only the OPTION ROWS move into the `ScrollView`. This is also why the cap
 * lives here rather than on `PopoverField`'s own popover box: that box can
 * carry MORE than a `PopoverList` (`LabelsWall`'s create-a-label form,
 * `BoardsRow`'s "include sub-tasks" toggle), and capping the whole box would
 * either clip that trailing content or scroll it away with the options —
 * neither of which the fix is about. `PopoverField`'s own box keeps its
 * shadow and stays uncapped, so nothing here adds `overflow: 'hidden'`
 * anywhere near it — `TeamsView.tsx`'s own docblock states the general rule
 * this file's stacking fixes all follow, "never fix [a paint-order] class of
 * bug with overflow," and this is the other direction of the same caution:
 * a genuine, intentional clip of the options alone (so the list stops
 * growing forever), never reached for to paper over a popover painting in
 * the wrong order.
 */
/**
 * One row of a `PopoverList`.
 *
 * ⚠️ NAMED AND EXPORTED, HAVING BEEN INLINE IN THE PROPS. `TaskDetailView`'s
 * own `groupSpacesByTeam()` returns rows carrying `group` below, and a helper
 * that builds them needs a name to return — `TaskDetailPickerOption` (that
 * file's own wire-shaped row) is the INPUT to that helper, not its output.
 *
 * ⚠️ `face` — SUB-TASK PARITY ROUND. `fillAssignMenu()`
 * (`task-drawer.js:4434-4449`) puts a DISC in front of every name in the
 * sub-task assignee menu, through `TasksAssignPick.discFor()`, and its own
 * comment is the reason: "Every row of this menu used to draw `fa-user` —
 * the same outline beside every name — while the button that opens it and
 * the rows behind it drew the same people as discs." `.tasks-assign-item`
 * (`app.css:6262-6276`) is what lays that row out: `display: flex;
 * align-items: center; gap: .5rem`, which is the `row`/`gap: 8` below.
 * `undefined` draws no disc — a label, a board, a dependency and a custom
 * field's choice are not people.
 */
export interface PopoverListOption {
  id: number | string;
  label: string;
  current?: boolean;
  disabled?: boolean;
  hint?: string;
  face?: { initials: string; avatar?: string | null; team?: boolean };
  /**
   * ⚠️ WHICH HEADING THIS ROW SITS UNDER — the "add to space" picker's own
   * grouping by team, and nothing else's yet. `undefined` (every caller
   * before it) draws the flat list this component has always drawn, with
   * the same keys and the same testIDs.
   *
   * ⚠️ A HEADING IS DRAWN WHEREVER `key` CHANGES BETWEEN TWO ADJACENT ROWS,
   * so the CALLER sorts — this component never reorders `options`. That is
   * what makes the search free: filtering is `shown`, the headings are read
   * off `shown`, and a bucket a search empties loses its heading with its
   * rows rather than standing over nothing.
   *
   * ⚠️ AND IT IS WHY THE ROW KEY IS COMPOSITE BELOW. `SpacesScreen::
   * groupByTeam()` (`:683-725`) puts a space under EVERY team that grants
   * it, so one `id` legitimately appears in several buckets — `key` and
   * `testID` take the group's own key in front of it, or React sees a
   * duplicate key and the two rows share one testID.
   */
  group?: { key: string; title: string };
  /**
   * ⚠️ A LEADING GLYPH, AND ONLY THE "CONVERT TO" FLYOUT PASSES ONE SO FAR.
   * `web/menu/row.ts`'s own `convertItems()` (`:1499-1515`) gives every one of
   * its six rows an icon — `fa-circle-check`/`fa-diamond`/`fa-stamp` for the
   * three kinds, `fa-diagram-project`/`fa-note-sticky`/`fa-folder-tree` for
   * the three verbs — and this list drew none of them, so the flyout's rows
   * stood label-only under a parent row (`fas fa-shapes`) and beside seven
   * siblings in the same menu that all carry a glyph.
   *
   * ⚠️ THE NODE IS THE CALLER'S, like `currentMark` above and for the same
   * reason: Tier A draws no icon font of its own. `aria-hidden`, because the
   * label beside it already says what the row does.
   *
   * ⚠️ OPT-IN. `undefined` (every other picker) draws exactly the row this
   * list has always drawn, with the same keys and the same testIDs.
   */
  glyph?: React.ReactNode;
}

export function PopoverList(props: {
  options: PopoverListOption[];
  onPick: (id: number | string) => void;
  testID: string;
  /**
   * ⚠️ NEW — THE TRAILING TICK `fillAssignMenu()` PUTS ON THE CHOSEN ROW,
   * `task-drawer.js:4454-4462`: *"if (value === chosen) { … mark.className =
   * 'fas fa-check tasks-assign-mark' … row.appendChild(mark); }"*. The glyph
   * is the CALLER's (`icon('fas fa-check')`) for the same reason every other
   * glyph on this page is — Tier A draws no icon font of its own.
   *
   * ⚠️ OPT-IN, AND IT IS NOT AN OVERSIGHT THAT THE OTHER PICKERS DO NOT PASS
   * IT. This component is shared by ten pickers on this page, and the ones
   * whose vanilla is NOT `fillAssignMenu()` mark their current row their own
   * way (`.tasks-assign-item.is-on { font-weight: 700 }`, `app.css:6298`, for
   * the task's OWN assignee menu). `undefined` draws exactly what this list
   * drew before.
   *
   * ⚠️ AND IT IS AT THE END, NEVER IN FRONT OF THE NAME — `.tasks-assign-mark`
   * (`app.css:6289-6296`): *"Leading it would put the chosen row's name at a
   * different left edge from every other row's"*; `margin-left: auto` comes
   * from `.tasks-drawer-more-item .tasks-assign-mark` (`app.css:6314`).
   */
  currentMark?: React.ReactNode;
  search?: {
    placeholder: string;
    loading?: boolean;
    /** Shown when a search narrows a NON-empty option list to nothing. */
    emptyLabel?: string;
    /**
     * Shown INSTEAD of `emptyLabel` when `options` itself arrived empty —
     * `drawBoardOptions()`'s own two-message split, `task-drawer.js:9684-
     * 9689` (`board_none_left` vs `board_no_match`). Falls back to
     * `emptyLabel` when omitted — most callers draw no such distinction.
     */
    emptyLabelNoOptions?: string;
  };
  /** Notice displayed inside the popover (e.g. when an action requires another condition first). */
  notice?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const [query, setQuery] = useState('');

  const styles = StyleSheet.create({
    search: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.ink,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 6,
      paddingVertical: 5,
      paddingHorizontal: 8,
      marginBottom: 4,
    },
    option: {
      paddingVertical: 7.2,
      paddingHorizontal: 8.8,
      borderRadius: 8,
    },
    // ⚠️ `.tasks-assign-item`'s own line (`app.css:6262-6266`): the disc and
    // the name on one row, `align-items: center`, `gap: .5rem` = 8. Only worn
    // by a row that HAS a face — a row without one keeps the plain text box it
    // has always had, so nothing shifts for the pickers that draw no people.
    faceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    // `.tasks-assign-item-name` (`app.css:6281-6287`) — the name is what gives
    // way, never the disc.
    faceName: {
      flex: 1,
      minWidth: 0,
    },
    optionOn: {
      backgroundColor: tokens['surface-2'],
    },
    text: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.12,
      lineHeight: 19.68,
      color: tokens['ink-soft'],
    },
    textCurrent: {
      fontWeight: 700,
      color: tokens.ink,
    },
    /**
     * ⚠️ `.tasks-assign-mark` (`app.css:6292-6296`) PLUS THE DRAWER'S OWN
     * `margin-left: auto` (`app.css:6314`): `flex: 0 0 auto`, `--accent`,
     * `.7rem` = 11.2. `flex: 0` is spelled as the three longhands on purpose —
     * react-native-web maps the shorthand to `0 1 0%`, which would draw the
     * tick at zero width (this file's own `value` docblock records the
     * measurement that taught it).
     */
    mark: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 'auto',
      marginLeft: 'auto',
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      color: tokens.accent,
    },
    // ⚠️ THE ACTS MENU'S OWN `rowGlyph` (`TaskDetailView.tsx:7688-7694`),
    // repeated rather than shared because the two files draw from the same
    // tokens and nothing crosses between them: a 16px column so the labels
    // line up with the rows above the flyout, at `--faint`. Three longhands
    // for the flex, never `flex: 0` — react-native-web maps that to
    // `0 1 0%`, which would let the column collapse.
    glyph: {
      flexGrow: 0,
      flexShrink: 0,
      flexBasis: 'auto',
      width: 16,
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.faint,
    },
    hint: {
      fontFamily: tokens['font-sans'],
      color: tokens.faint,
      fontSize: 11.5,
    },
    state: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      color: tokens.faint,
      paddingVertical: 7.2,
      paddingHorizontal: 8.8,
    },
    notice: {
      paddingVertical: 8,
      paddingHorizontal: 8.8,
      marginTop: 2,
    },
    noticeText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18,
      color: tokens['ink-soft'],
    },
    // ⚠️ POPOVER FIX PASS — see this file's own docblock above for the
    // 340 = 10-rows arithmetic. Wraps ONLY the option rows (and the
    // loading/empty text that stands in for them) — never the search box,
    // which stays outside so the rest of a long list is always reachable by
    // typing rather than scrolling.
    optionsScroll: {
      maxHeight: 340,
    },
    /**
     * ⚠️ `.tasks-team-heading` (`app.css:882-892`), WITH THE POPOVER'S
     * MARGINS RATHER THAN THE PAGE'S. The typography is the one
     * `SpacesView.tsx:585-593` already ports from that rule — 11.2 / 16.8 /
     * 800 / 1.12 tracking / uppercase / `faint` — because this heading does
     * the same job `/spaces`'s band heading does: it titles a RUN OF ROWS,
     * not a block. `.tasks-space-access-pop .tasks-team-heading`
     * (`app.css:17302-17305`) and `.tasks-create-pop`'s twin
     * (`app.css:18272-18275`) both restate the size for a heading that
     * titles a whole panel section; neither is this.
     *
     * ⚠️ THE MARGIN IS WHERE THE POPOVER RULE DOES APPLY. Both overrides
     * replace `.tasks-team-heading`'s own `margin: 1.9rem 0 .8rem` for the
     * reason stated verbatim at `app.css:17299-17301` — "a page heading with
     * a page's air around it; three of them inside a 22rem popover is mostly
     * margin" — and the Access popover's `0 0 .3rem` is the one this list
     * takes: `.3rem` = 4.8.
     *
     * ⚠️ NO GLYPH. `SpacesView`'s band heading draws the TEAM'S OWN icon
     * (`row.icon`); `/items/{id}/spaces/options` sends `teams: [{id, name}]`
     * and no icon, so there is nothing to draw and nothing to invent.
     */
    groupHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 0,
      marginBottom: 4.8,
      paddingHorizontal: 8.8,
    },
    /**
     * ⚠️ AIR ABOVE EVERY HEADING BUT THE FIRST, so a bucket does not butt
     * against the last row of the one before it. `.7rem` = 11.2, the gap the
     * same Access popover puts between two stacked blocks —
     * `.tasks-access-block + .tasks-access-block` (`app.css:17293-17297`).
     * The first heading keeps the `0` above, which is what `margin: 0 0
     * .3rem` says.
     */
    groupHeadingLater: {
      marginTop: 11.2,
    },
    groupHeadingText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.2,
      lineHeight: 16.8,
      fontWeight: 800,
      letterSpacing: 1.12,
      textTransform: 'uppercase',
      color: tokens.faint,
    },
    // `.tasks-team-heading::after` (`app.css:894-899`) — the line that runs
    // out to the end of the row, as `SpacesView.tsx:603-607` ports it.
    groupHeadingRule: {
      flexGrow: 1,
      height: 1,
      backgroundColor: tokens.line,
    },
  });

  const needle = query.trim().toLowerCase();
  const shown =
    props.search === undefined || needle === ''
      ? props.options
      : props.options.filter((option) => {
          const label = option.label.toLowerCase();
          const hint = (option.hint ?? '').toLowerCase();

          return label.includes(needle) || (hint !== '' && hint.includes(needle));
        });
  const loading = props.search?.loading === true;
  const emptyText =
    props.options.length === 0
      ? (props.search?.emptyLabelNoOptions ?? props.search?.emptyLabel)
      : props.search?.emptyLabel;

  return (
    <View testID={props.testID}>
      {props.notice !== undefined && (
        <View style={styles.notice} testID={`${props.testID}-notice`}>
          <Text style={styles.noticeText}>{props.notice}</Text>
        </View>
      )}

      {props.search !== undefined && (
        <FieldInput
          style={styles.search}
          defaultValue=""
          onChangeText={setQuery}
          placeholder={props.search.placeholder}
          placeholderTextColor={tokens.faint}
          accessibilityLabel={props.search.placeholder}
          testID={`${props.testID}-search`}
        />
      )}

      {props.search !== undefined && loading && (
        <Text style={styles.state} testID={`${props.testID}-loading`}>
          …
        </Text>
      )}

      <ScrollView style={styles.optionsScroll} testID={`${props.testID}-scroll`}>
        {props.search !== undefined && !loading && shown.length === 0 && emptyText !== undefined && (
          <Text style={styles.state} testID={`${props.testID}-empty`}>
            {emptyText}
          </Text>
        )}

        {!loading &&
          shown.map((option, index) => {
            // The heading is drawn by the FIRST row of each run — see the
            // `group` prop's own docblock on why that is all the bookkeeping
            // a search needs.
            const first = index === 0;
            const heading =
              option.group !== undefined && (first || shown[index - 1].group?.key !== option.group.key)
                ? option.group
                : null;
            const rowTestID =
              option.group === undefined
                ? `${props.testID}-${option.id}`
                : `${props.testID}-${option.group.key}-${option.id}`;
            // ⚠️ ONLY ON THE CHOSEN ROW, AND ONLY WHERE THE CALLER ASKED FOR
            // ONE — `fillAssignMenu()`'s own `if (value === chosen)`
            // (`task-drawer.js:4454`). `aria-hidden` because the tick says the
            // same thing `accessibilityState.checked` on the row already says,
            // exactly as vanilla marks it `aria-hidden="true"` (`:4458`).
            const mark =
              props.currentMark !== undefined && option.current === true ? (
                <Text style={styles.mark} aria-hidden testID={`${rowTestID}-mark`}>
                  {props.currentMark}
                </Text>
              ) : null;

            return (
              <React.Fragment key={option.group === undefined ? option.id : `${option.group.key}:${option.id}`}>
                {heading !== null && (
                  // ⚠️ NOT A ROW. No `Pressable`, no `role="button"`, nothing
                  // to press — `PopoverList`'s rows are the only pressable
                  // things in it, and a heading that answers a click is a
                  // heading that looks like an option.
                  <View
                    style={first ? styles.groupHeading : [styles.groupHeading, styles.groupHeadingLater]}
                    testID={`${props.testID}-group-${heading.key}`}
                  >
                    {/* `<h2 class="tasks-team-heading">` everywhere vanilla
                        draws one, the Access popover's own included
                        (`space-access.blade.php:57`/`:100`/`:206`) — so level
                        2, the same `role`/`aria-level` pair
                        `SpacesView.tsx:706` uses for the identical heading. */}
                    <Text role="heading" aria-level={2} style={styles.groupHeadingText}>
                      {heading.title}
                    </Text>
                    <View style={styles.groupHeadingRule} />
                  </View>
                )}

                <Pressable
                  role="button"
                  accessibilityState={{ checked: option.current === true, disabled: option.disabled === true }}
                  // ⚠️ FIX BATCH V5 — NEW. `boardSectionControl()`'s own
                  // "unknown section" option (`task-drawer.js:4185-4196`) is
                  // disabled AND selected at once — a fact the task already
                  // carries, not a place this picker can send anything.
                  // `accessibilityState.disabled` alone is inert here (this
                  // file's own note by `CompletePill`'s tick); the real
                  // `disabled` prop below is what a press actually respects,
                  // and what reaches the DOM as `aria-disabled`.
                  disabled={option.disabled === true}
                  onPress={() => {
                    if (option.disabled === true) return;

                    props.onPick(option.id);
                  }}
                  style={({ hovered, focused }) =>
                    hovered || focused ? [styles.option, styles.optionOn] : styles.option
                  }
                  testID={rowTestID}
                >
                  {option.glyph !== undefined ? (
                    // ⚠️ THE GLYPH ROW — see `PopoverListOption.glyph`. It
                    // reuses `faceRow` rather than inventing a fourth layout:
                    // the shape is the same one the face and the tick already
                    // need, a leading fixed-width column then the name then
                    // whatever trails it.
                    <View style={styles.faceRow}>
                      <Text style={styles.glyph} aria-hidden>
                        {option.glyph}
                      </Text>
                      <Text
                        style={[styles.text, styles.faceName, option.current === true && styles.textCurrent]}
                        numberOfLines={1}
                      >
                        {option.label}
                        {option.hint !== undefined && <Text style={styles.hint}>{` · ${option.hint}`}</Text>}
                      </Text>
                      {mark}
                    </View>
                  ) : option.face === undefined && mark === null ? (
                    <Text style={[styles.text, option.current === true && styles.textCurrent]}>
                      {option.label}
                      {option.hint !== undefined && <Text style={styles.hint}>{` · ${option.hint}`}</Text>}
                    </Text>
                  ) : option.face === undefined ? (
                    // ⚠️ A ROW ONLY WHEN THERE IS A TICK TO PUT AT THE END OF
                    // IT. Without one this stays the single `Text` it has
                    // always been, so nothing moves for the nine pickers that
                    // pass no `currentMark`.
                    <View style={styles.faceRow}>
                      <Text
                        style={[styles.text, styles.faceName, option.current === true && styles.textCurrent]}
                        numberOfLines={1}
                      >
                        {option.label}
                        {option.hint !== undefined && <Text style={styles.hint}>{` · ${option.hint}`}</Text>}
                      </Text>
                      {mark}
                    </View>
                  ) : (
                    <View style={styles.faceRow}>
                      {/* ⚠️ 20px — `Avatar`'s own default, which is
                          `.tasks-person--sm`'s 1.25rem. `.tasks-assign-item`
                          puts no size of its own on the disc it draws, so it
                          gets the bare `.tasks-person` size the partial
                          ships. */}
                      <Avatar
                        initials={option.face.initials}
                        avatar={option.face.avatar ?? null}
                        team={option.face.team}
                      />
                      <Text
                        style={[styles.text, styles.faceName, option.current === true && styles.textCurrent]}
                        numberOfLines={1}
                      >
                        {option.label}
                        {option.hint !== undefined && <Text style={styles.hint}>{` · ${option.hint}`}</Text>}
                      </Text>
                      {mark}
                    </View>
                  )}
                </Pressable>
              </React.Fragment>
            );
          })}
      </ScrollView>
    </View>
  );
}
