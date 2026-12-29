/**
 * The menu a held row opens, drawn where the finger is.
 *
 * ⚠️ NOT A BOTTOM SHEET, WHICH IS WHAT THIS REPLACES. A `ChoiceSheet` rising
 * from the foot of the screen is the right shape for a question the app asks —
 * "which of these?" — and the wrong one for a menu ABOUT something: it leaves
 * the thing it concerns behind a scrim at the other end of the screen, and
 * neither platform does it that way. Both anchor a held row's menu to the row.
 *
 * ⚠️ THE MATERIAL IS `Chrome`'S, SO THE PLATFORM DECIDES IT. That component
 * already resolves Liquid Glass on iOS 26, a `UIVisualEffectView` on iOS below
 * it, and an opaque surface on Android — the same three answers this menu
 * wants, and a second copy of that ladder here would be one to keep in step.
 *
 * ⚠️ WHAT IS LEFT IS GEOMETRY, AND IT DIFFERS ON PURPOSE. iOS puts the label
 * first and the glyph against the trailing edge, on a 14pt radius, with a
 * hairline between rows. Android puts the glyph first at a 4dp radius with no
 * rules between items — a Material menu, not an iOS one wearing Android
 * colours. Getting this wrong is the kind of thing nobody can name but
 * everybody feels.
 */

import React, { useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@piju/ui/components/app/Avatar';

import { Chip } from '../parts';
import type { Choice } from './ChoiceSheet';
import { Chrome } from '../surface';
import { Glyph, ICON, type IconName } from '../icons';
import { useReduceMotion } from '../reduceMotion';
import { colour, radius, shadow, space, text, themed } from '../theme';

export interface MenuItem {
  key: string;
  label: string;
  /** Absent for a row that is one answer among several — its tick is the mark. */
  glyph?: IconName;
  /**
   * The row's current value, drawn quietly against the trailing edge.
   *
   * ⚠️ A MENU THAT OPENS A PANEL SHOULD SAY WHAT THE PANEL WOULD SHOW. "Sort
   * by" alone makes somebody open it to find out what the sort is; "Sort by ·
   * Title" answers the question the menu was opened to ask.
   */
  detail?: string;
  /** A person's disc, leading the row — the assignee and "add person" pickers'. */
  avatar?: { initials: string; avatar?: string | null };
  /** Ticked, for a row that is one of several answers to the same question. */
  on?: boolean;
  /** Drawn in the product's red, and read out as destructive. */
  danger?: boolean;
  /**
   * Drawn dimmed and not pressable — for a row that cannot act right now and
   * says why in {@link detail}, rather than vanishing.
   */
  disabled?: boolean;
  /**
   * A row that opens more rows (iOS: a native submenu; here: the menu's own
   * content is replaced by these, under a back row). Its `onPress` is unused.
   */
  submenu?: MenuItem[];
  /** The submenu with its group titles and breaks; set beside `submenu` (its flat form), which keeps the arrow. */
  submenuGroups?: MenuGroup[];
  onPress: () => void;
}

const IOS = Platform.OS !== 'android';
const WIDTH = IOS ? 260 : 240;
/** Longer than iOS's fade, so it only fires when `onDismiss` never will. */
const DISMISS_FALLBACK_MS = 600;
/** One row's height, used to decide whether the menu fits below the finger. */
const ROW = 46;

export interface MenuGroup {
  key: string;
  /** Drawn over the run. Absent for a menu that only does one thing. */
  title?: string;
  /**
   * Read together rather than scanned down.
   *
   * ⚠️ CHIPS ARE FOR TWO OR THREE SHORT, PERMANENT ALTERNATIVES that are two
   * halves of one question — reading them together IS the point. Rows are for
   * a set that grows and for anything a person named.
   */
  chips?: boolean;
  items: MenuItem[];
}

export type Anchor = { x: number; y: number };

/**
 * Where a press landed, for anchoring a menu to the control that opened it.
 *
 * ⚠️ A PRESS FROM A KEYBOARD OR A SCREEN READER CARRIES NO POINT — no
 * `pageX`/`pageY`, or both 0 from an accessibility action — and says so with
 * `undefined`, so a caller with a sheet (`TaskActions`) opens that instead of
 * a menu in the corner. A caller with no sheet anchors at {@link CORNER}; the
 * menu clamps itself onto the screen.
 */
export const pointOf = (event?: GestureResponderEvent): Anchor | undefined => {
  const x = event?.nativeEvent?.pageX;
  const y = event?.nativeEvent?.pageY;

  return x === undefined || y === undefined || (x === 0 && y === 0) ? undefined : { x, y };
};

export const CORNER: Anchor = { x: 0, y: 0 };

export function ContextMenu({ groups: given, at, align = 'center', closeLabel, onClose, afterDismiss }: {
  groups: MenuGroup[];
  /** Where the hold happened, in window coordinates. */
  at: { x: number; y: number };
  /**
   * ⚠️ `'center'` IS A HELD ROW'S OWN SHAPE — a touch point, centred under
   * the finger. `'end'` is a fixed control's — a header item, whose menu
   * belongs under its OWN trailing edge, not straddling it (adversarial
   * review: `MyTasksScreen`'s `⋯` opened dead centre of the screen, over the
   * clock, before this existed). `at.x` is read as that edge under `'end'`.
   */
  align?: 'center' | 'end';
  closeLabel: string;
  onClose: () => void;
  /**
   * Run the chosen row only once iOS has finished taking this menu away — for
   * a row that presents a system view controller (a picker).
   *
   * ⚠️ WITHOUT IT THE PICKER DIES WITH THE MENU. The native call reaches the
   * main queue before the unmount does, so the picker is presented ON this
   * menu's still-live controller, and the menu's dismissal then takes the
   * picker down with it: tapping "File" showed nothing at all.
   */
  afterDismiss?: boolean;
}): React.ReactElement {
  const win = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // A stack: "Views ›" holds "Manage ›". Back pops one level.
  const [stack, setStack] = useState<MenuItem[]>([]);
  const sub = stack[stack.length - 1] ?? null;
  const setSub = (item: MenuItem | null) => setStack((was) => (item ? [...was, item] : was.slice(0, -1)));
  const back: MenuItem = { key: 'submenu-back', label: sub?.label ?? '', glyph: 'back', onPress: () => setSub(null), submenu: undefined };
  const inner = sub ? (sub.submenuGroups ?? [{ key: 'submenu', items: sub.submenu ?? [] }]) : [];
  // The back row leads the first group, or stands alone above a titled one.
  const groups: MenuGroup[] = sub
    ? (inner[0]?.title ? [{ key: 'submenu-back', items: [back] }, ...inner] : inner.map((one, at) => (at === 0 ? { ...one, items: [back, ...one.items] } : one)))
    : given;
  const quiet = useReduceMotion();
  const [leaving, setLeaving] = useState<{ action: () => void } | null>(null);
  // ⚠️ ONCE, AND NEVER LOST: `onDismiss` does not fire for a menu unmounted
  // mid-fade or never presented, so a timer stands in for it.
  const ran = useRef(false);
  const fallback = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finish = (action: () => void) => {
    if (ran.current) return;
    ran.current = true;
    if (fallback.current) clearTimeout(fallback.current);
    onClose();
    action();
  };
  // ⚠️ SYNCHRONOUS, ON PURPOSE. Sort, filter, assignee, priority — nearly
  // every row this menu ever draws changes on-screen state a caller reads
  // right back, immediately; deferring every row here to fix ONE family of
  // rows (the drawer's ⋯ "Add attachment/subtask/comment", which opens a
  // picker or focuses a field while iOS is still animating this menu away —
  // see `DrawerSheet`'s own `adds`) would have traded a rare iOS race for a
  // fade's lag on every menu in the app. A caller opts in with `afterDismiss`.
  const choose = (action: () => void) => {
    // `onDismiss` is iOS-only; Android has no presentation to wait for.
    if (afterDismiss === true && IOS) {
      if (fallback.current || ran.current) return;
      setLeaving({ action });
      fallback.current = setTimeout(() => finish(action), DISMISS_FALLBACK_MS);
      return;
    }
    onClose();
    action();
  };
  const rows = groups.reduce((total, group) => total + (group.chips === true ? 1 : group.items.length), 0);
  const titles = groups.filter((group) => group.title !== undefined).length;
  // ⚠️ CAPPED TO THE SCREEN, AND THE REST SCROLLS. An assignee menu is a whole
  // roster; uncapped, the clamp below would push its top off the screen.
  const tall = Math.min(rows * ROW + titles * ROW + space.xs * 2, win.height - space.xxl * 2);

  // Kept on screen whatever was held: a row near the right edge would otherwise
  // hang the menu off it, and one near the foot would draw it under the home
  // indicator.
  const rawLeft = align === 'end' ? at.x - WIDTH : at.x - WIDTH / 2;
  const left = Math.min(Math.max(rawLeft, space.md), Math.max(space.md, win.width - WIDTH - space.md));
  // ⚠️ NEVER ABOVE THE SAFE AREA (adversarial review) — the floor used to be
  // a fixed `space.xxl` guess, which a Dynamic Island or a cut-out can still
  // sit under; the real top inset wins whichever is larger.
  const floor = Math.max(space.xxl, insets.top + space.md);
  const under = at.y + space.md;
  const top = under + tall > win.height - space.xxl ? Math.max(floor, at.y - tall - space.md) : Math.max(floor, under);

  return (
    <Modal
      transparent
      animationType={quiet ? 'none' : 'fade'}
      visible={leaving === null}
      onDismiss={leaving ? () => finish(leaving.action) : undefined}
      onRequestClose={stack.length > 0 ? () => setSub(null) : onClose}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={closeLabel}
        testID="context-menu-scrim"
        onPress={onClose}
      >
        <View style={styles.scrim} />
      </Pressable>

      <Chrome style={[styles.menu, { top, left, maxHeight: tall }]}>
        <ScrollView testID="context-menu" bounces={false}>
          {groups.map((group, run) => (
            <View key={group.key}>
              {/* ⚠️ A TITLE STARTS A SECTION; AN UNTITLED RUN CONTINUES ONE.
                  That is what lets "Filters" hold a row of chips AND a list
                  under one heading without a rule cutting it in half. */}
              {run > 0 && group.title !== undefined ? <View style={styles.groupRule} /> : null}

              {group.title === undefined ? null : (
                <Text style={[text.label, styles.title]} testID={`context-menu-title-${group.key}`}>
                  {group.title}
                </Text>
              )}

              {group.chips === true ? (
                <View style={styles.chips}>
                  {group.items.map((item) => (
                    <Chip
                      key={item.key}
                      label={item.label}
                      tone={item.on === true ? 'accent' : 'plain'}
                      testID={`context-menu-${item.key}`}
                      onPress={() => choose(item.onPress)}
                    />
                  ))}
                </View>
              ) : (
                group.items.map((item, index) => (
                  <View key={item.key}>
                    {index > 0 && IOS ? <View style={styles.rule} /> : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={item.label}
                      accessibilityState={{ selected: item.on, disabled: item.disabled === true }}
                      aria-selected={item.on}
                      aria-disabled={item.disabled === true}
                      disabled={item.disabled === true}
                      testID={`context-menu-${item.key}`}
                      style={({ pressed }) => [styles.row, pressed && item.disabled !== true ? styles.rowOn : null, item.disabled === true ? styles.dimmed : null]}
                      onPress={item.disabled === true ? undefined : item.submenu ? () => setSub(item) : item.key === 'submenu-back' && sub ? () => setSub(null) : () => choose(item.onPress)}
                    >
                      {item.avatar ? <Avatar initials={item.avatar.initials} avatar={item.avatar.avatar ?? null} size={ICON.inline} /> : null}
                      {IOS || item.glyph === undefined || item.submenu ? null : <Glyph
                        name={item.glyph}
                        size={ICON.inline}
                        color={item.danger === true ? colour.brickInk : colour.inkSoft}
                      />}
                      <Text style={[text.card, styles.label, item.avatar ? styles.labelBeside : null, item.danger === true ? styles.danger : null]}>
                        {item.label}
                      </Text>
                      {item.detail === undefined
                        ? null
                        : <Text style={[text.small, styles.detail]} numberOfLines={item.disabled === true ? 2 : 1}>{item.detail}</Text>}
                      {item.submenu ? <Glyph name="forward" size={ICON.inline} color={colour.inkSoft} /> : null}
                      {item.on === true ? <Glyph
                        name="tick"
                        size={ICON.inline}
                        color={colour.accentDeep}
                        weight="bold"
                      /> : null}
                      {item.on === undefined && IOS && item.glyph !== undefined && !item.submenu ? <Glyph
                        name={item.glyph}
                        size={ICON.inline}
                        color={item.danger === true ? colour.brickInk : colour.inkSoft}
                      /> : null}
                    </Pressable>
                  </View>
                ))
              )}
            </View>
          ))}
        </ScrollView>
      </Chrome>
    </Modal>
  );
}

/**
 * One question at the control that asked it — `ChoiceSheet`'s props, anchored.
 *
 * ⚠️ `chosen` TICKS ONE ROW; ABSENT, NO ROW IS TICKED. A list with no current
 * answer (which section to move to) must not tick the first one by accident.
 */
export function ChoiceMenu<T extends string | number>({ at, choices, chosen, closeLabel, onChoose, onClose, afterDismiss }: {
  at: Anchor;
  choices: Choice<T>[];
  chosen?: T;
  closeLabel: string;
  onChoose: (value: T) => void;
  onClose: () => void;
  /** See {@link ContextMenu}'s own. */
  afterDismiss?: boolean;
}): React.ReactElement {
  return (
    <ContextMenu
      at={at}
      afterDismiss={afterDismiss}
      closeLabel={closeLabel}
      onClose={onClose}
      groups={[{ key: 'choices', items: choices.map((one) => ({
        key: String(one.value),
        label: one.label,
        detail: one.detail,
        avatar: one.avatar,
        on: chosen === undefined ? undefined : one.value === chosen,
        onPress: () => onChoose(one.value),
      })) }]}
    />
  );
}

const styles = themed(() => ({
  scrim: { flex: 1, backgroundColor: 'rgba(15,23,42,0.28)' },
  menu: {
    position: 'absolute',
    width: WIDTH,
    paddingVertical: space.xs,
    borderRadius: IOS ? 14 : radius.sm,
    overflow: 'hidden',
    ...shadow,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    // The label takes the room and the glyph sits at whichever edge the
    // platform puts it, which is what `gap` plus this does on both.
    justifyContent: 'space-between',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  rowOn: { backgroundColor: colour.surface2 },
  title: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    paddingBottom: space.xs,
    color: colour.faint,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.xs,
    paddingBottom: space.md,
  },
  label: { flexShrink: 1 },
  // Beside a face the label takes the slack, or `space-between` pushes the name to the far edge.
  labelBeside: { flex: 1 },
  // ⚠️ IT TAKES THE SLACK, so the label keeps its own width and the value sits
  // against the glyph rather than drifting with the longest row.
  detail: { flex: 1, textAlign: 'right', color: colour.faint },
  dimmed: { opacity: 0.45 },
  danger: { color: colour.brickInk },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colour.line, marginHorizontal: space.md },
  /** Between runs: full bleed and heavier, so a group reads as a group. */
  groupRule: { height: StyleSheet.hairlineWidth, backgroundColor: colour.lineStrong },
}));
