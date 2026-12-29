/**
 * The `+` at the end of `/mine`'s heading row — the Tier A twin of
 * `list.blade.php:724-796`'s `<th class="tasks-col-add">`: the one place a
 * column that is off screen can be named at all, because a hidden column has
 * no heading of its own left to carry a menu.
 *
 * ⚠️ A REAL COLUMN, THE LAST ONE — `list.blade.php:714-718`'s own reasoning:
 * the table is `table-layout: fixed`, so a control floated over the last
 * heading has no width of its own and is drawn over whatever that heading's
 * cells hold. `MineListView.tsx` is expected to render this as a sibling
 * AFTER mapping `columns` through `MineColumnHead`, exactly where Blade's
 * `<th class="tasks-col-add">` sits — see this batch's own report for the
 * exact prop shape `MineListView.tsx` needs to grow to carry it.
 *
 * ⚠️ READS LABEL AND ICON OFF THE ARRAY IT IS ALREADY HANDED, no second
 * vocabulary. Blade rebuilds this list by DIFFING against the DOM so an open
 * menu does not blink, and reads each row's label/icon off the
 * still-present-but-`hidden` `<th>` rather than a second JS table
 * (`list-columns.js:320-392`'s own reasoning). Neither problem exists here:
 * `columns` is one array `MineColumnHead` already draws from, so filtering it
 * for `hidden` on every render is the whole trick — no DOM to diff against,
 * and the panel not blinking is simply what React re-rendering the SAME
 * `open` state with a shorter list already looks like. `mineColumnIcon()`
 * (`MineColumnHead.tsx`'s own docblock explains why it exists) supplies the
 * icon a hidden column's own now-absent heading would have carried.
 *
 * ⚠️ "MANAGE FIELDS" IS HERE NOW — REVISED, WORK-SURFACES PAGE 12. This file's
 * own earlier docblock said the footer link had nothing to port because
 * `list.blade.php:781`'s `@if (!empty($canManage) && isset($space))` is dead on
 * `/mine`, where `MyTasksController` sets neither. That is still true of
 * `/mine` and is now only HALF the story: this same component draws the
 * heading row of `/spaces/{space}`, where both are set for a reader who may
 * manage the board. So the row is drawn from `manageFields`, which is `null`
 * on `/mine` for ever and non-null exactly where Blade's gate passes. The
 * decision stays on the server; nothing here asks who the reader is.
 *
 * ⚠️ AND ITS LABEL CANNOT COME FROM `t()`. `app.manage_fields` is in the ROOT
 * lang group, not the `js` one the browser is handed, so a client-side lookup
 * would print `manage_fields` on screen — the failure
 * `handbook/frontend/react.md` records for `place_where`. It arrives already
 * translated, with its own glyph read off that view (`fas fa-sliders`) rather
 * than chosen on meaning.
 *
 * ⚠️ IT IS A REAL LINK WHERE THE CALLER GIVES IT ONE. Blade draws an `<a href>`
 * carrying `data-space-settings-open="fields"`: a plain press slides the
 * board's settings out over the columns (leaving the page would lose the
 * horizontal scroll of the very columns this menu is about), and a MODIFIED
 * press — or a reader without UIkit — follows the href to the settings page
 * itself. Both halves survive only if Tier B owns the anchor, which is what
 * `renderManageLink` is for; with no renderer the row is a plain `Pressable`
 * calling `onManageFields`, which is what a phone would draw.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';
import { mineColumnIcon, type MineColumn } from './MineColumnHead';

export interface MineColumnAddPanelProps {
  /** The WHOLE arrangement, name column included or not — only the `hidden` entries are drawn; see this file's own docblock. */
  columns: MineColumn[];
  /** `app.add_column` — the trigger's accessible name/tooltip AND the panel's own heading, exactly as `list.blade.php:728-736` uses the one word for both. */
  label: string;
  /** `app.no_hidden_columns` — shown when every column is already on screen. */
  emptyLabel: string;
  icon: (glyph: string) => React.ReactNode;
  /** A hidden column's own key — bring it back. Never refused; only hiding can be. */
  onShow: (key: string) => void;
  /**
   * The footer row — `MineScreen::columnsChrome()`'s `manageFields`, already
   * translated and carrying its own glyph. `null` or absent draws nothing,
   * which is `/mine`'s permanent answer and any caller written before this
   * prop existed. See this file's own docblock.
   */
  manageFields?: MineColumnAddManageFields | null;
  /**
   * Wraps the footer row in a real `<a href>` — Tier B's anchor, injected the
   * same way `MineColumnHeadMenu.renderLink` already injects every sort link,
   * so a ⌘-click / ctrl-click / shift-click keeps opening the board's settings
   * in a tab exactly as it does in Blade. Absent, the row is a `Pressable`
   * calling `onManageFields`.
   */
  renderManageLink?: (href: string, content: React.ReactNode, options?: { title?: string; testID?: string }) => React.ReactNode;
  /**
   * The footer row was pressed, plainly — the caller opens the board's
   * settings over the page. Only ever called when no `renderManageLink` is
   * given: an anchor's own press is the anchor's, and a container that draws
   * one binds this behaviour inside it.
   */
  onManageFields?: () => void;
  testID?: string;
}

/**
 * `list.blade.php:781-793`'s footer link, in the two facts this component
 * draws. The `href` is Tier B's business — this file only hands it back to
 * `renderManageLink`, never builds or parses it.
 */
export interface MineColumnAddManageFields {
  href: string;
  /** `app.manage_fields`, already translated — see this file's own docblock on why it cannot be looked up here. */
  label: string;
  /** The full Font Awesome class string; the view says `fas fa-sliders`. */
  glyph: string;
}

export function MineColumnAddPanel(props: MineColumnAddPanelProps): React.ReactElement {
  const tokens = useTokens();
  const [open, setOpen] = useState(false);
  // `.tasks-col-add-btn:hover, :focus-visible, [aria-expanded="true"]`
  // (app.css:7296-7301) — ONE rule, all three; `triggerOpen`'s background
  // already restated the `[aria-expanded]` third, `triggerHovered` adds the
  // other two's own trigger, and both drive the identical style below —
  // matching Blade's own grouping rather than treating open/hover as two
  // different looks.
  const [triggerHovered, setTriggerHovered] = useState(false);
  const triggerActive = open || triggerHovered;
  const hidden = props.columns.filter((column) => column.hidden);

  const styles = StyleSheet.create({
    root: {
      position: 'relative',
      flexShrink: 0,
      paddingHorizontal: 8,
      justifyContent: 'center',
    },
    trigger: {
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    triggerOpen: {
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    triggerGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.faint,
    },
    // The `color: var(--ink)` third of the same rule `triggerOpen` above
    // restates — see this file's own `triggerActive`.
    triggerGlyphActive: {
      color: tokens.ink,
    },
    // `pos: bottom-right` — `list.blade.php:734`'s own choice for exactly
    // this trigger, unlike every other column's `bottom-left` panel: it is
    // the LAST column, so a left-aligned panel would hang off the table's
    // right edge.
    panel: {
      position: 'absolute',
      top: '100%',
      right: 0,
      marginTop: 2,
      zIndex: 25,
      minWidth: 200,
      maxWidth: 260,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      paddingVertical: 6,
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.14,
      shadowRadius: 16,
    },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 10.5,
      fontWeight: 700,
      letterSpacing: 0.3,
      textTransform: 'uppercase',
      color: tokens.faint,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    empty: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.5,
      lineHeight: 18,
      color: tokens.muted,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6,
      paddingHorizontal: 10,
    },
    actionGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      color: tokens.faint,
      width: 14,
      textAlign: 'center',
    },
    actionText: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17,
      color: tokens.ink,
    },
    // `.tasks-col-action:hover` (app.css:7246-7251) — background only;
    // `color: var(--ink)` is already this row's own resting colour.
    actionHover: {
      backgroundColor: tokens['surface-2'],
    },
    // `.tasks-col-add-manage` (app.css:7344-7349), rule for rule: it is a
    // `.tasks-col-action` with a rule above it and no rounded corners, and
    // `margin-top`/`padding-top` are `.35rem`/`.45rem` against a 16px root.
    manage: {
      marginTop: 5.6,
      paddingTop: 7.2,
      borderStyle: 'solid',
      borderTopWidth: 1,
      borderTopColor: tokens.line,
      borderRadius: 0,
    },
  });

  function onKeyDown(event: { key: string }): void {
    if (event.key === 'Escape' && open) {
      setOpen(false);
    }
  }

  // `?? null` once, so the two draws below and the gate all read one value.
  const manage = props.manageFields ?? null;

  /**
   * The row's contents — the glyph and the word, built once because the two
   * branches below differ only in what WRAPS them (a `Pressable` or Tier B's
   * anchor), never in what they draw.
   */
  const manageRow = manage === null ? null : (
    <>
      <Text style={styles.actionGlyph}>{props.icon(manage.glyph)}</Text>
      <Text style={styles.actionText}>{manage.label}</Text>
    </>
  );

  return (
    <View style={styles.root} testID={props.testID}>
      <Pressable
        role="button"
        accessibilityLabel={props.label}
        accessibilityState={{ expanded: open }}
        aria-haspopup="menu"
        dataSet={{ tip: props.label }}
        onPress={() => setOpen((was) => !was)}
        onKeyDown={onKeyDown}
        onHoverIn={() => setTriggerHovered(true)}
        onHoverOut={() => setTriggerHovered(false)}
        style={[styles.trigger, triggerActive && styles.triggerOpen]}
        testID={props.testID === undefined ? undefined : `${props.testID}-trigger`}
      >
        <Text style={[styles.triggerGlyph, triggerActive && styles.triggerGlyphActive]}>{props.icon('fas fa-plus')}</Text>
      </Pressable>

      {open && (
        <View
          dataSet={{ mineListColumnAddMenu: '' }}
          role="menu"
          accessibilityLabel={props.label}
          style={styles.panel}
          testID={props.testID === undefined ? undefined : `${props.testID}-panel`}
        >
          <Text style={styles.title}>{props.label}</Text>

          {hidden.length === 0 ? (
            <Text style={styles.empty} testID={props.testID === undefined ? undefined : `${props.testID}-empty`}>
              {props.emptyLabel}
            </Text>
          ) : (
            hidden.map((column) => (
              <Pressable
                key={column.key}
                role="menuitem"
                accessibilityLabel={column.label}
                onPress={() => props.onShow(column.key)}
                style={(state) => [styles.action, state.hovered && styles.actionHover]}
                testID={props.testID === undefined ? undefined : `${props.testID}-show-${column.key}`}
              >
                <Text style={styles.actionGlyph}>{props.icon(column.icon ?? mineColumnIcon(column.key))}</Text>
                <Text style={styles.actionText}>{column.label}</Text>
              </Pressable>
            ))
          )}

          {/*
            * ⚠️ BELOW BOTH, AND BELOW THE EMPTY LINE TOO — `list.blade.php`
            * puts this after `.tasks-col-add-list` AND after
            * `.tasks-col-add-empty`, so a reader with every column on screen
            * still has the one door to a NEW field. A column is not a field.
            */}
          {manage !== null && (
            props.renderManageLink === undefined ? (
              <Pressable
                role="menuitem"
                accessibilityLabel={manage.label}
                onPress={props.onManageFields}
                style={(state) => [styles.action, styles.manage, state.hovered && styles.actionHover]}
                testID={props.testID === undefined ? undefined : `${props.testID}-manage`}
              >
                {manageRow}
              </Pressable>
            ) : (
              props.renderManageLink(
                manage.href,
                <View style={[styles.action, styles.manage]}>{manageRow}</View>,
                { title: manage.label, testID: props.testID === undefined ? undefined : `${props.testID}-manage` }
              )
            )
          )}
        </View>
      )}
    </View>
  );
}
