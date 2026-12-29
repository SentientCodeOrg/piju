/**
 * The ⋯ menu a `/system` table row hangs its verbs off — the product's own
 * `.tasks-rowmenu` button, in Tier A.
 *
 * ⚠️ IT EXISTS BECAUSE VERBS IN THE CELL ITSELF DO NOT FIT. The users table
 * drew "Suspend" and "Delete account" stacked one above the other in a 150px
 * cell, which made every row two lines tall and read as a broken layout; side
 * by side they needed 220px and pushed the last column off the right edge at
 * 1280px. A row's verbs are rare presses — the menu is the shape the rest of
 * the product already uses for exactly that (`row-menu.js`, `card.blade.php`,
 * `home-task-row.blade.php`), and it costs one row-height whatever a row can
 * do.
 *
 * ⚠️ TIER A, SO THE POPUP IS A SIBLING, NOT A PORTAL. There is no portal
 * target a Tier A component may reach for (see `ConfirmPanel`'s docblock), so
 * the panel is absolutely positioned against this component's own box. Two
 * consequences the caller owns: `dropUp` for a row near the bottom of the
 * table, because a `SystemTable` scrolls horizontally and clips whatever
 * overflows it; and `open` being the CALLER's state, so a table keeps at most
 * one menu open at a time rather than every row holding its own.
 *
 * ⚠️ `data-system-row-menu` IS ON THE ROOT SO A CONTAINER CAN ASK "WAS THAT
 * CLICK MINE?". Dismissing on a press somewhere else is a document-level
 * listener, which is the web's business and not Tier A's — `Users.tsx` holds
 * `open` and closes it when a press lands outside `[data-system-row-menu]`.
 * The attribute is NOT the product's own `data-row-menu`: `web/menu/row.ts` owns
 * the click on that one everywhere in the app, and a `/system` menu wearing it
 * would be opened at by a module that knows nothing about this screen.
 *
 * ⚠️ A DISABLED ITEM IS DRAWN, NOT DROPPED. "Cannot be deleted" is the answer
 * to the question the reader opened the menu to ask; a menu that simply has
 * no delete in it reads as a menu that failed to load. The reason travels as
 * `title`, the same hover hint the chip in the cell used to carry.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from '@piju/ui';

import { useTokens } from '@piju/ui/tokens';

export interface RowMenuItem {
  key: string;
  label: string;
  /** Draws the item in the danger colour — a delete, an erasure. */
  danger?: boolean;
  /** Drawn, greyed and unpressable. `title` says why. */
  disabled?: boolean;
  /** A hover hint. The web draws a tooltip; native ignores it. */
  title?: string;
  onPress?: () => void;
  testID?: string;
}

export interface RowMenuProps {
  /** The trigger's accessible name — `app.row_menu`, already translated. */
  label: string;
  items: RowMenuItem[];
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** Opens the panel above the trigger, for a row near the bottom of a table. */
  dropUp?: boolean;
  /** The ⋯ itself. Omit for the plain glyph — a web caller passes `fa-ellipsis`. */
  glyph?: React.ReactNode;
  testID?: string;
}

export function RowMenu(props: RowMenuProps): React.ReactElement {
  const tokens = useTokens();
  // Lifted the same way `SystemTable.tsx`'s sortable header is: the glyph is
  // a sibling `Text`, which cannot read the trigger `Pressable`'s own
  // `hovered` callback state.
  const [triggerHovered, setTriggerHovered] = useState(false);

  const styles = StyleSheet.create({
    root: {
      alignSelf: 'flex-end',
    },
    trigger: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 28,
      height: 28,
      borderRadius: 8,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: 'transparent',
    },
    triggerOpen: {
      borderColor: tokens.line,
      backgroundColor: tokens['surface-2'],
    },
    // ⚠️ HOVER — `.tasks-rowmenu:hover` (app.css:12681): `background:
    // var(--surface-2); color: var(--ink)`, additive to (and independent of)
    // `triggerOpen` above, which answers a different question (is the menu
    // open) than this one (is the pointer over the trigger).
    triggerHovered: {
      backgroundColor: tokens['surface-2'],
    },
    glyph: {
      fontSize: 14,
      lineHeight: 14,
      fontFamily: tokens['font-sans'],
      color: tokens.muted,
    },
    glyphHovered: {
      color: tokens.ink,
    },
    // ⚠️ ABSOLUTE, AND ABOVE THE ROWS BELOW IT. Rows are siblings drawn in
    // order, so without a `zIndex` the next row's ground paints over an open
    // panel — the panel is there, and invisible.
    panel: {
      position: 'absolute',
      right: 0,
      zIndex: 30,
      minWidth: 180,
      paddingBlock: 4,
      borderRadius: 10,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      // ⚠️ THE `shadow*` QUARTET, NOT `boxShadow` — `@piju/ui` refuses that
      // outright, and a token holding a `var()` handed to `shadowColor` drops
      // `shadowOpacity` on the floor. `shade-deep` is a plain hex.
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.14,
      shadowRadius: 20,
    },
    panelDown: {
      top: '100%',
      marginTop: 4,
    },
    panelUp: {
      bottom: '100%',
      marginBottom: 4,
    },
    item: {
      paddingBlock: 7,
      paddingInline: 12,
    },
    itemText: {
      fontSize: 13,
      fontWeight: 600,
      // ⚠️ NAMED, NOT INHERITED. A Tier A `<Text>` that does not say
      // `font-sans` draws in the platform's own -apple-system.
      fontFamily: tokens['font-sans'],
      lineHeight: 18,
      color: tokens.ink,
    },
    itemTextDanger: {
      color: tokens.brick,
    },
    itemTextDisabled: {
      color: tokens.muted,
      fontWeight: 500,
    },
    // ⚠️ HOVER — `.tasks-menu-item:hover` (app.css:13013), the vanilla
    // dropdown `row-menu.js`'s own docblock names as this panel's model:
    // `background: var(--surface-2)`. `.is-disabled:hover` stays transparent
    // (app.css:13054), which is why this is applied only when the item is not
    // disabled, below.
    itemHovered: {
      backgroundColor: tokens['surface-2'],
    },
  });

  // Escape closes from anywhere inside the menu — the trigger included, which
  // is where focus still is when it opens.
  //
  // ⚠️ THE KEY, NOT THE EVENT'S TYPE. Naming `React.KeyboardEvent<HTMLElement>`
  // here would put a DOM type in Tier A, which `TierAStaysPortableTest` refuses
  // — and rightly: the only member this reads is one a native key event has too.
  const onKeyDown = (event: { key: string }): void => {
    if (event.key === 'Escape' && props.open) props.onClose();
  };

  return (
    <View style={styles.root} dataSet={{ systemRowMenu: '' }} testID={props.testID}>
      <Pressable
        role="button"
        accessibilityLabel={props.label}
        accessibilityState={{ expanded: props.open }}
        onPress={() => (props.open ? props.onClose() : props.onOpen())}
        onKeyDown={onKeyDown}
        onHoverIn={() => setTriggerHovered(true)}
        onHoverOut={() => setTriggerHovered(false)}
        style={[styles.trigger, props.open && styles.triggerOpen, triggerHovered && styles.triggerHovered]}
        testID={props.testID === undefined ? undefined : `${props.testID}-trigger`}
      >
        {props.glyph === undefined ? (
          <Text style={[styles.glyph, triggerHovered && styles.glyphHovered]}>⋯</Text>
        ) : (
          props.glyph
        )}
      </Pressable>

      {props.open && (
        <View
          role="menu"
          accessibilityLabel={props.label}
          style={[styles.panel, props.dropUp === true ? styles.panelUp : styles.panelDown]}
        >
          {props.items.map((item) => (
            <Pressable
              key={item.key}
              role="menuitem"
              accessibilityLabel={item.label}
              disabled={item.disabled === true}
              onKeyDown={onKeyDown}
              onPress={() => {
                if (item.disabled === true) return;

                // ⚠️ CLOSED BEFORE THE VERB RUNS. A verb that opens a confirm
                // panel below the table would otherwise leave this hanging
                // over the row it was opened from.
                props.onClose();
                item.onPress?.();
              }}
              style={(state) => [styles.item, state.hovered && item.disabled !== true && styles.itemHovered]}
              testID={item.testID}
            >
              <Text
                style={[
                  styles.itemText,
                  item.danger === true && styles.itemTextDanger,
                  item.disabled === true && styles.itemTextDisabled,
                ]}
                title={item.title}
              >
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}
