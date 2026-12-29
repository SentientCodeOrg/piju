/**
 * One task, as the mentions card and both halves of the assigned card draw
 * it — a title, what was said, which board, how long ago — the Tier A twin
 * of `home-event-row.blade.php`. Read rather than worked: no tick, no
 * deadline control, no assignee. §6 of the props contract: batch 8d's
 * `mentions.tsx`/`assigned.tsx` import this.
 *
 * ⚠️ THE ANCHOR KEEPS A REAL `href` — `/items/{id}/open` — because
 * right-click, middle-click, ⌘/Ctrl-click and a script-free load all have to
 * reach the task; only a plain left click is meant to peek in place
 * (`home-event-row.blade.php`'s own reasoning). `onOpen` fires for that plain
 * click alone — see `DateChip`-adjacent rows elsewhere in this barrel for the
 * same href-plus-onPress trade `Pressable`'s own docblock warns is normally a
 * double-navigation. What saves it is a document-level `click` interceptor
 * that calls `preventDefault()` before the browser acts on the href. That WAS
 * `task-drawer.js`'s `peekedEventRow()`; round 5 (2026-09-18) deleted that
 * file, and the live one is `web/app/home/HomeArrange.tsx`'s interceptor,
 * which carries an arm for `[data-event-open]` inside
 * `[data-event-row][data-task-id]`. ⚠️ THE INTERCEPTOR IS THE WHOLE SAFETY OF
 * THIS SHAPE, so a row that wears the attributes without an arm to match
 * peeks AND navigates — which is precisely what round 5's first attempt at
 * the sibling block row did. The rule this file's callback honours is
 * unchanged: fire `onOpen`, never let the caller ALSO navigate on top of it.
 * A native container never wires that interceptor — it does not need to:
 * `href` is inert off the web (`primitives.native.tsx` reads it only to pick
 * an accessibility role), so `onOpen` is the only navigation a phone ever
 * sees for this row.
 *
 * ⚠️ ATTRIBUTES. The wrapper carries `data-task-id`, `data-task-type`,
 * `data-can-edit`, `data-priority` (unchanged from Blade — nothing here
 * pairs a class with them) plus the two class-wall opt-ins Blade has no
 * words for because it never needed them: `data-event-row` (bare — pairs
 * with `data-task-id` for the interceptor's event-row arm, `task-drawer.js`'s
 * widened `peekedEventRow()` until round 5 and `HomeArrange.tsx`'s since) and
 * `data-task-row` (bare — the generic row mark, per this batch's own brief).
 * The anchor carries `data-menu-through` (unchanged — lets `web/menu/row.ts`'s
 * right-click stand its own menu down for this link) and `data-event-open`
 * (new — what the widened `peekedEventRow()` anchors its own `[data-event-
 * open]` half on, since a Tier A anchor carries no `.tasks-home-event`
 * class to match instead). The ⋯ carries `data-row-menu`, unchanged.
 *
 * ⚠️ AND `data-done` — FOUND MISSING BY REVIEW, NOT IN THE ORIGINAL LIST
 * ABOVE. `web/menu/row.ts`'s `stateOf()` reads it before ever falling back to
 * `classList.contains('is-done')`, a fallback this row can never satisfy —
 * `@piju/ui` exposes no `className` route at all. Without it a completed
 * task drawn here (the assigned card's "done" half, or a finished mention)
 * was offered "Mark complete" and POSTed `/complete` to a task that already
 * was. `'1'`/`'0'`, matching `TaskRow.tsx`'s own identical fact.
 *
 * ⚠️ NO `data-menu-offers` OF ITS OWN, deliberately, exactly as Blade's does
 * not — this row is on a page that declares `ranks` at the pane (§3 of the
 * contract's `labels`/pane-level `dataSet`), so the flyout is the only way to
 * set a priority from here and `data-priority` is what it ticks.
 *
 * ⚠️ TIER A, AND ALREADY TOKEN-ONLY. Every colour below already reads off
 * `useTokens()` — there is no `var(--token)` left in this file's actual
 * styles; the two mentions of `var(--...)` in the docblock above are quoting
 * the ORIGINAL CSS rules being ported, not code. Moved from `resources/js/
 * ui/app/home/HomeEventRow.tsx` (batch 1 of the web-components-on-the-phone
 * plan), unchanged apart from its own imports.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '../../../index';

import { useTokens } from '../../../tokens';

export interface HomeEventRowShape {
  taskId: number;
  /**
   * This row's own identity, unique across everything the list draws — the
   * React key, the testIDs, and what {@link HomeEventRowProps.onOpen} hands
   * back so the container knows WHICH row was pressed.
   *
   * ⚠️ OPTIONAL, AND ABSENT MEANS THE WEB. One web page's rows are one
   * tenant's, where `taskId` is already unique and was the key all along. A
   * client that aggregates workspaces fills this instead: `homeMentions()`
   * spans every membership this device holds, so two DIFFERENT tasks can carry
   * the same number, and the phone sends `${tenantId}:${id}`.
   */
  rowKey?: string;
  title: string;
  done: boolean;
  kind: string;
  canEdit: boolean;
  priority: string;
  /** `/items/{id}/open` — the real href, kept for every press but a plain left click. */
  href: string;
  where: string;
  when: string;
  /** `Str::limit(90)` — the mentions card only; `null` on assigned/added. */
  snippet: string | null;
  /**
   * The workspace this task sits in, drawn as its own meta part after the
   * board.
   *
   * ⚠️ `TaskRowDisplay.workspace`'s OWN RULE, not a new one: filled only where
   * the account has several, absent everywhere else. The web sends none.
   */
  workspace?: string | null;
}

export interface HomeEventRowProps {
  row: HomeEventRowShape;
  menuLabel: string | null;
  icon: (glyph: string) => React.ReactNode;
  /** The workspace draws as this glyph + its name, spoken as "{label}: {name}", `TaskRowContent`'s own prop. */
  workspaceMark?: { glyph: React.ReactNode; label: string };
  /**
   * The plain-left-click peek. The href stays real for every other kind of
   * press — see this file's own docblock.
   *
   * It is handed the task's id AND this row's {@link HomeEventRowShape.rowKey}:
   * the second is the only one of the two that tells two same-numbered tasks,
   * from two workspaces, apart.
   */
  onOpen: (taskId: number, rowKey: string) => void;
  /** The ⋯: the task's id AND this row's `rowKey`, which alone tells two same-numbered tasks from two workspaces apart. */
  onRowMenu: (id: number, rowKey: string) => void;
  testID?: string;
}

export function HomeEventRow(props: HomeEventRowProps): React.ReactElement {
  const tokens = useTokens();
  const { row } = props;
  const rowKey = row.rowKey ?? String(row.taskId);
  const part = (name: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${name}-${rowKey}`);

  // ⚠️ ONE HOVER, ON THE ROW'S OWN `View` — `.tasks-home-event-row:hover >
  // .tasks-home-event { background: --surface-2; }` and `.tasks-home-
  // event-row:hover > .tasks-rowmenu { opacity: 1; }` (app.css:20990-20998)
  // both key off the ROW, not the link: Blade's own comment on the second
  // rule says why — "REVEALED BY THE ROW, NOT BY THE LINK... the button sits
  // OUTSIDE the anchor, so a rule hung off `.tasks-home-event:hover` would
  // drop the ⋯ the moment the pointer arrived on it." `onPointerEnter`/
  // `onPointerLeave` is `ViewProps`' own route to a hover on a box that is
  // not itself a `Pressable` (primitives.tsx's own docblock on the pair).
  const [rowHovered, setRowHovered] = useState(false);
  // `.tasks-rowmenu:hover` (app.css:12681) — its own background and ink
  // colour, on top of the reveal above, only while the pointer is on the ⋯
  // itself rather than merely somewhere on the row.
  const [menuHovered, setMenuHovered] = useState(false);

  const styles = StyleSheet.create({
    // `.tasks-home-event-row` (app.css:20042).
    root: {
      position: 'relative',
    },
    // `.tasks-home-event` (app.css:20009-ish region, the anchor itself).
    link: {
      paddingVertical: 8,
      paddingHorizontal: 7.2,
      borderRadius: 10,
    },
    // `.tasks-home-event:hover` / the row-hover restatement of it
    // (app.css:20937, app.css:20990) — the same tint either way.
    linkHovered: {
      backgroundColor: tokens['surface-2'],
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 13.6,
      lineHeight: 18.36,
      fontWeight: 600,
      color: tokens.ink,
      paddingRight: 28.8,
    },
    titleDone: {
      textDecorationLine: 'line-through',
      color: tokens.faint,
    },
    snippet: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.64,
      lineHeight: 17.696,
      color: tokens.muted,
      marginTop: 2.4,
    },
    meta: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 5.6,
      marginTop: 2.4,
    },
    metaText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.68,
      lineHeight: 16.352,
      color: tokens.faint,
    },
    workspace: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    dot: {
      width: 3,
      height: 3,
      borderRadius: 999,
      backgroundColor: tokens['line-strong'],
    },
    menu: {
      position: 'absolute',
      top: 5.6,
      right: 5.6,
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
      // `.tasks-rowmenu`'s own base (app.css:12651-12666) — dim until the
      // row is hovered, focus-within, or the ⋯ itself takes either.
      opacity: 0.45,
    },
    menuRevealed: {
      opacity: 1,
    },
    // `.tasks-rowmenu:hover` (app.css:12681): `opacity: 1; background: var(
    // --surface-2); color: var(--ink);` — all three now restated (colour is
    // `menuGlyphOn`, on the glyph `<Text>` itself). `opacity` duplicates
    // `menuRevealed` above ONLY because this row's own `onPointerEnter` on
    // `root` guarantees `rowHovered` is already true whenever the pointer
    // is on the ⋯ itself (the button sits inside that box); restated anyway
    // rather than left to lean on that nesting fact staying true.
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

  // `where` · the workspace · `when`, dotted like `HomeFileRow`'s own meta —
  // the workspace is absent on the web, so this draws exactly what the two
  // hand-written conditionals here drew before it.
  const metaParts = [row.where, row.workspace ? <View style={styles.workspace} testID={part('workspace')}>{props.workspaceMark ? props.workspaceMark.glyph : props.icon('fas fa-building')}<Text style={styles.metaText} accessibilityLabel={props.workspaceMark ? `${props.workspaceMark.label}: ${row.workspace}` : undefined}>{row.workspace}</Text></View> : null, row.when].filter((part) => part !== null && part !== '');

  return (
    <View
      style={styles.root}
      onPointerEnter={() => setRowHovered(true)}
      onPointerLeave={() => setRowHovered(false)}
      dataSet={{
        eventRow: '',
        taskRow: '',
        taskId: String(row.taskId),
        rowKey,
        taskType: row.kind,
        canEdit: row.canEdit ? '1' : '0',
        // ⚠️ `web/menu/row.ts`'s `stateOf()` reads `data-done` before it ever
        // falls back to `classList.contains('is-done')` — a fallback this row
        // can never satisfy, since `@piju/ui` exposes no `className` at all.
        // Without it a completed task drawn here was always offered "Mark
        // complete" and POSTed `/complete` to a task that already was.
        // `'1'`/`'0'`, matching `TaskRow.tsx`'s own identical fact.
        done: row.done ? '1' : '0',
        priority: row.priority,
      }}
      testID={part('row')}
    >
      <Pressable
        style={rowHovered ? [styles.link, styles.linkHovered] : styles.link}
        href={row.href}
        dataSet={{ menuThrough: '', eventOpen: '' }}
        onPress={() => props.onOpen(row.taskId, rowKey)}
        testID={part('title')}
      >
        <Text style={[styles.title, row.done && styles.titleDone]} numberOfLines={1}>
          {row.title}
        </Text>

        {row.snippet !== null && (
          <Text style={styles.snippet} numberOfLines={2}>
            {row.snippet}
          </Text>
        )}

        <View style={styles.meta}>
          {metaParts.map((text, index) => (
            <React.Fragment key={index}>
              {index > 0 && <View style={styles.dot} />}
              {typeof text === 'string' ? <Text style={styles.metaText}>{text}</Text> : text}
            </React.Fragment>
          ))}
        </View>
      </Pressable>

      {props.menuLabel !== null && (
        <Pressable
          style={({ focused }) => [
            styles.menu,
            (rowHovered || focused) && styles.menuRevealed,
            menuHovered && styles.menuHoveredSelf,
          ]}
          dataSet={{ rowMenu: '' }}
          accessibilityLabel={props.menuLabel}
          title={props.menuLabel}
          aria-haspopup="true"
          onPress={() => props.onRowMenu(row.taskId, rowKey)}
          onHoverIn={() => setMenuHovered(true)}
          onHoverOut={() => setMenuHovered(false)}
          testID={part('menu')}
        >
          <Text style={menuHovered ? [styles.menuGlyph, styles.menuGlyphOn] : styles.menuGlyph}>{props.icon('fas fa-ellipsis')}</Text>
        </Pressable>
      )}
    </View>
  );
}
