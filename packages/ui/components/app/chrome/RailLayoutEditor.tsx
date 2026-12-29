/**
 * "Customise sidebar": the list a reader arranges the rail with — the drawing
 * only, as props and callbacks, so a web dialog and a desktop one hang the same
 * body in their own frame.
 *
 * ⚠️ ONE FLAT LIST, AND THE DIVIDER IS A ROW IN IT. The draft is the movable
 * rows, a divider headed "More", then the rows that sit under More. Moving a
 * row past the divider IS moving it into More, so the arrows, the switch and a
 * drag are three ways of changing one array, and the host owns that array.
 *
 * ⚠️ WHAT THIS FILE DOES NOT DO: no frame, no scrim, no Escape, no pointer
 * stream. The drag is the host's (`useRailPinOrder`, reading `data-rail-layout-row`
 * off the box); this file marks each row with the slot the host numbered it by
 * and fades the one in the air.
 *
 * ⚠️ THE CONTROLS ARE MARKED `data-rail-nodrag`, because the host's pointer code
 * starts a drag on any press inside a row — a press on an arrow or the switch
 * has to stay a press.
 *
 * ⚠️ FOCUS FOLLOWS THE CONTROL, AS `SectionsPane.tsx` DOES. React re-inserts a
 * moved row, which blurs whatever was focused inside it, so the control to
 * focus is named BEFORE the press and restored once the new order has painted:
 * the arrow just pressed, or, when that arrow is about to disable itself at the
 * end of the list, the opposite one.
 */

import React from 'react';

import { Pressable, StyleSheet, Switch, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';
import { Button } from '../../system/Button';
import type { RailIcon } from './Rail';

/** The divider's id in the list. No stored key is this. */
export const RAIL_LAYOUT_DIVIDER = '|';

export interface RailLayoutItem {
  /** The stored key (`notes`, `spaces`, `plan`…), or {@link RAIL_LAYOUT_DIVIDER}. */
  id: string;
  /**
   * The number a drag follows this row by — stable while the row travels, which
   * `id`'s position in the list is not. The host numbers them and writes the
   * list back in the order the drag reached.
   */
  slot: number;
  /** The divider's is the heading over the rows under More. */
  label: string;
  /** A Font Awesome class list, handed to `icon`. '' for the divider. */
  icon: string;
}

export interface RailLayoutText {
  title: string;
  /** "Search, Home and My tasks stay at the top." */
  fixed: string;
  /** The divider's heading. */
  more: string;
  /** The switch's own words: "In More". */
  inMore: string;
  moveUp: (name: string) => string;
  moveDown: (name: string) => string;
  reset: string;
  save: string;
  cancel: string;
}

export interface RailLayoutEditorProps {
  /** Stamped on the title, for the host frame's `aria-labelledby`. */
  titleId: string;
  items: RailLayoutItem[];
  icon: RailIcon;
  text: RailLayoutText;
  /** The `slot` a drag has in the air, so it can be faded. */
  draggingSlot?: number | null;
  /** The save is in flight: the buttons, the arrows and the switches all wait. */
  busy?: boolean;
  onMove: (id: string, direction: -1 | 1) => void;
  onToggle: (id: string) => void;
  onReset: () => void;
  onCancel: () => void;
  onSave: () => void;
  testID?: string;
}

/** The members of a handle this file calls — no DOM type named. */
interface Focusable {
  focus?: () => void;
}

export function RailLayoutEditor(props: RailLayoutEditorProps): React.ReactElement {
  const tokens = useTokens();
  const { items, text } = props;
  const divider = items.findIndex((item) => item.id === RAIL_LAYOUT_DIVIDER);
  const [hovered, setHovered] = React.useState<string | null>(null);

  const handles = React.useRef(new Map<string, Focusable>());
  const wantsFocus = React.useRef<string | null>(null);

  React.useLayoutEffect(() => {
    const want = wantsFocus.current;

    if (want === null) return;

    wantsFocus.current = null;
    handles.current.get(want)?.focus?.();
  }, [items]);

  const handle = (name: string) => (node: Focusable | null): void => {
    if (node === null) handles.current.delete(name);
    else handles.current.set(name, node);
  };

  function move(id: string, index: number, direction: -1 | 1): void {
    const landing = index + direction;
    const ends = direction === -1 ? landing === 0 : landing === items.length - 1;

    wantsFocus.current = `${id}:${ends ? (direction === -1 ? 'down' : 'up') : direction === -1 ? 'up' : 'down'}`;
    props.onMove(id, direction);
  }

  const styles = StyleSheet.create({
    root: { gap: 14, padding: 20, backgroundColor: tokens.surface },
    title: {
      fontFamily: tokens['font-sans'],
      fontSize: 17,
      lineHeight: 24,
      fontWeight: 700,
      color: tokens.ink,
    },
    list: {
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      borderRadius: 12,
      overflow: 'hidden',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderBottomWidth: 1,
      borderBottomStyle: 'solid',
      borderBottomColor: tokens.line,
      backgroundColor: tokens.surface,
    },
    rowDragging: { opacity: 0.4 },
    // The divider reads as a heading, not as a movable destination.
    rowDivider: { backgroundColor: tokens['surface-2'], paddingVertical: 6 },
    grip: {
      width: 12,
      textAlign: 'center',
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 12,
      color: tokens.muted,
    },
    glyph: {
      width: 18,
      textAlign: 'center',
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 14,
      color: tokens['ink-soft'],
    },
    label: {
      flexGrow: 1,
      flexShrink: 1,
      minWidth: 0,
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 21,
      fontWeight: 500,
      color: tokens.ink,
    },
    heading: {
      flexGrow: 1,
      flexShrink: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 16,
      fontWeight: 800,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      color: tokens.muted,
    },
    controls: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
    arrow: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    arrowHovered: { backgroundColor: tokens['surface-2'] },
    arrowOff: { opacity: 0.3 },
    arrowGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 11,
      lineHeight: 11,
      color: tokens.muted,
    },
    inMore: {
      marginLeft: 6,
      fontFamily: tokens['font-sans'],
      fontSize: 12,
      lineHeight: 18,
      color: tokens.muted,
    },
    fixed: {
      fontFamily: tokens['font-sans'],
      fontSize: 13,
      lineHeight: 20,
      color: tokens['ink-soft'],
    },
    foot: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    spacer: { flexGrow: 1 },
  });

  const id = (suffix: string): string | undefined => (props.testID === undefined ? undefined : `${props.testID}-${suffix}`);

  const arrow = (item: RailLayoutItem, index: number, direction: -1 | 1): React.ReactElement => {
    const name = direction === -1 ? 'up' : 'down';
    // A save in flight freezes the list: a change made now would be drawn and then dropped.
    const off = props.busy === true || (direction === -1 ? index === 0 : index === items.length - 1);
    const label = direction === -1 ? text.moveUp(item.label) : text.moveDown(item.label);
    const at = `${item.id}:${name}`;

    return (
      <Pressable
        ref={handle(at)}
        role="button"
        accessibilityLabel={label}
        disabled={off}
        style={[styles.arrow, !off && hovered === at && styles.arrowHovered, off && styles.arrowOff]}
        onPress={() => move(item.id, index, direction)}
        onHoverIn={() => setHovered(at)}
        onHoverOut={() => setHovered((was) => (was === at ? null : was))}
        dataSet={{ tip: label }}
        testID={id(`${name}-${item.id}`)}
      >
        <Text style={styles.arrowGlyph}>{props.icon(direction === -1 ? 'fas fa-chevron-up' : 'fas fa-chevron-down')}</Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.root} testID={props.testID}>
      <Text id={props.titleId} role="heading" aria-level={2} style={styles.title}>
        {text.title}
      </Text>

      <View style={styles.list} role="list">
        {items.map((item, index) => {
          const dragging = props.draggingSlot === item.slot;

          if (item.id === RAIL_LAYOUT_DIVIDER) {
            return (
              <View
                key={item.id}
                role="listitem"
                style={[styles.row, styles.rowDivider, dragging && styles.rowDragging]}
                dataSet={{ railLayoutRow: item.slot, railLayoutDivider: '', ...(dragging ? { railDragging: '' } : {}) }}
                testID={id('divider')}
              >
                <Text style={styles.grip}>{props.icon('fas fa-grip-vertical')}</Text>
                <Text style={styles.heading}>{item.label}</Text>
              </View>
            );
          }

          const inMore = divider !== -1 && index > divider;

          return (
            <View
              key={item.id}
              role="listitem"
              style={[styles.row, dragging && styles.rowDragging]}
              dataSet={{ railLayoutRow: item.slot, railLayoutKey: item.id, ...(dragging ? { railDragging: '' } : {}) }}
              testID={id(`row-${item.id}`)}
            >
              <Text style={styles.grip}>{props.icon('fas fa-grip-vertical')}</Text>
              <Text style={styles.glyph}>{props.icon(item.icon)}</Text>
              <Text style={styles.label} numberOfLines={1}>
                {item.label}
              </Text>

              <View style={styles.controls} dataSet={{ railNodrag: '' }}>
                {arrow(item, index, -1)}
                {arrow(item, index, 1)}
                <Text style={styles.inMore}>{text.inMore}</Text>
                <Switch
                  ref={handle(`${item.id}:switch`)}
                  value={inMore}
                  disabled={props.busy}
                  accessibilityLabel={`${item.label}: ${text.inMore}`}
                  onValueChange={() => {
                    // `disabled` alone is not a gate: a click still reaches the input underneath.
                    if (props.busy === true) return;
                    wantsFocus.current = `${item.id}:switch`;
                    props.onToggle(item.id);
                  }}
                  testID={id(`more-${item.id}`)}
                />
              </View>
            </View>
          );
        })}
      </View>

      <Text style={styles.fixed}>{text.fixed}</Text>

      <View style={styles.foot}>
        <Button label={text.reset} tone="ghost" onPress={props.onReset} disabled={props.busy} testID={id('reset')} />
        <View style={styles.spacer} />
        <Button label={text.cancel} tone="ghost" onPress={props.onCancel} disabled={props.busy} testID={id('cancel')} />
        <Button label={text.save} tone="primary" onPress={props.onSave} disabled={props.busy} testID={id('save')} />
      </View>
    </View>
  );
}
