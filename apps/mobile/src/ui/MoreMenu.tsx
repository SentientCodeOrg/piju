/**
 * The `⋯` that opens a menu — one control for every screen that has one.
 *
 * On iOS 26 the dots sit in a Liquid Glass circle, as every bar button does
 * (owner, 2026-10-01, reversing the earlier bare dots). Android draws bare
 * `ICON.more` in a 44pt touch target.
 *
 * ⚠️ iOS IS A NATIVE SwiftUI `Menu`, because only a native menu morphs out of
 * its button with iOS 26's elastic Liquid Glass — `ContextMenu` is a JS `Modal`
 * on `Chrome`'s material and can never move like that. Android keeps
 * `ContextMenu` itself, anchored under the button: one item model
 * (`MenuGroup`/`MenuItem`), two renderers.
 *
 * ⚠️ `afterDismiss` HAS NO PART HERE. It exists because a JS `Modal` fading
 * out takes a picker presented over it down with it; a UIMenu's action runs
 * once the menu is going, as every UIKit menu's does.
 */

import React, { useRef, useState } from 'react';
import { Platform, Pressable, Text as RNText, View, type GestureResponderEvent } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { Button, Host, Image, Menu, RNHostView, Section, Text, Toggle } from '@expo/ui/swift-ui';
import { accessibilityLabel as a11y, buttonStyle, disabled, frame, glassEffect, menuIndicator, menuOrder, menuStyle } from '@expo/ui/swift-ui/modifiers';
import type { NativeStackHeaderItemButton, NativeStackHeaderItemMenu } from '@react-navigation/native-stack';
import { mineLabels } from '@piju/ui/mine-labels';
import { mineStrings } from '@piju/ui/generated/mine';
import { mobileLabels } from '@piju/ui/mobile-labels';

import { DragMenuRow, type DragMenuRowProps, type NativeMenuItem } from '../../modules/drag-menu';

import { Glyph, ICON, type IconName } from './icons';
import { CORNER, ContextMenu, pointOf, type Anchor, type MenuGroup, type MenuItem } from './sheets/ContextMenu';
import { strings } from './strings';
import { activeScheme, colour, text } from './theme';

/** Every glyph a menu row can wear, as the SF Symbol iOS draws for it. */
export const MENU_SYMBOL: Record<IconName, SFSymbol> = {
  home: 'house', mine: 'checklist', inbox: 'tray', search: 'magnifyingglass', more: 'ellipsis',
  back: 'chevron.left', forward: 'chevron.right', close: 'xmark', expand: 'chevron.down', collapse: 'chevron.up',
  tick: 'checkmark', milestone: 'diamond', sync: 'arrow.triangle.2.circlepath', add: 'plus', when: 'calendar',
  board: 'square.grid.2x2', workspace: 'building.2', priority: 'flag', send: 'paperplane', pin: 'pin',
  unpin: 'pin.slash', person: 'person', attach: 'paperclip', notes: 'square.and.pencil', offline: 'icloud.slash',
  filter: 'line.3.horizontal.decrease', bin: 'trash', share: 'square.and.arrow.up', reveal: 'eye', conceal: 'eye.slash',
  readAll: 'checkmark.circle', comment: 'bubble.left', checklist: 'checklist', link: 'link',
  hideKeyboard: 'keyboard.chevron.compact.down', mention: 'at', heading1: 'textformat.size.larger',
  heading2: 'textformat.size', heading3: 'textformat.size.smaller', bold: 'bold', italic: 'italic',
  underline: 'underline', highlight: 'highlighter', strike: 'strikethrough', list: 'list.bullet',
  numberedList: 'list.number', quote: 'quote.opening', code: 'chevron.left.forwardslash.chevron.right',
  subtask: 'list.bullet.indent', photo: 'photo', lock: 'lock', label: 'tag', section: 'square.stack.3d.up', note: 'text.alignleft',
  erase: 'delete.left', time: 'clock', length: 'hourglass', repeat: 'repeat', day: 'sun.max', evening: 'moon',
  upload: 'icloud.and.arrow.up', urgent: 'bolt', high: 'chevron.up.2', medium: 'equal', focus: 'target',
  settings: 'gearshape', alarm: 'alarm', follow: 'bell',
  waitingFor: 'hand.raised', waitingOnThis: 'arrow.right.to.line',
  // The drawer's redesigned followers field row (D-phone-redesign).
  people: 'person.2',
  fullScreen: 'arrow.up.left.and.arrow.down.right', exitFullScreen: 'arrow.down.right.and.arrow.up.left',
  habits: 'calendar.badge.checkmark', stats: 'chart.bar', ai: 'sparkles',
  restore: 'arrow.uturn.backward', noResults: 'questionmark.circle',
  // Same mark as `mine` — the tick's own sub-task glyph (`SUBTASK_TICK_GLYPH`).
  subtasks: 'checklist',
  archive: 'archivebox', copy: 'doc.on.doc', key: 'key', warning: 'exclamationmark.triangle', views: 'bookmark', folder: 'folder', stop: 'stop.fill', week: 'calendar.badge.clock', needsYou: 'hand.raised',
};

const SIZE = 44;

/**
 * One row. A row with `on` set is one answer among several: a native Toggle,
 * which a menu draws as the system checkmark, and no glyph (as `ContextMenu`).
 */
function row(item: MenuItem): React.ReactElement {
  // A disabled submenu row is a plain disabled row (a native Menu cannot be disabled with its detail), so it falls through.
  // A submenu row keeps its row's glyph, as a plain row does.
  const glyph = item.glyph === undefined ? undefined : MENU_SYMBOL[item.glyph];
  if (item.disabled !== true && item.submenuGroups) return <Menu key={item.key} label={item.label} systemImage={glyph}>{item.submenuGroups.map((group) => <Section key={group.key} title={group.title}>{group.items.map(row)}</Section>)}</Menu>;
  if (item.disabled !== true && item.submenu) return <Menu key={item.key} label={item.label} systemImage={glyph}>{item.submenu.map(row)}</Menu>;

  const mods = item.disabled === true ? [disabled(true)] : undefined;
  const symbol = item.on === undefined && item.glyph !== undefined ? MENU_SYMBOL[item.glyph] : undefined;
  // ⚠️ TWO TEXTS ARE TITLE AND SUBTITLE in a SwiftUI menu row — `detail` keeps its place under the label.
  const texts = item.detail === undefined ? undefined : [
    <Text key="label">{item.label}</Text>,
    <Text key="detail">{item.detail}</Text>,
    ...(symbol ? [<Image key="glyph" systemName={symbol} />] : []),
  ];

  if (item.on !== undefined) {
    return (
      <Toggle key={item.key} isOn={item.on} label={texts ? undefined : item.label} onIsOnChange={item.onPress} modifiers={mods}>
        {texts}
      </Toggle>
    );
  }

  return (
    <Button
      key={item.key}
      label={texts ? undefined : item.label}
      systemImage={texts ? undefined : symbol}
      role={item.danger === true ? 'destructive' : undefined}
      onPress={item.onPress}
      modifiers={mods}
    >
      {texts}
    </Button>
  );
}

export function MoreMenu({ groups, accessibilityLabel, testID, filled = false }: {
  groups: MenuGroup[];
  accessibilityLabel: string;
  testID?: string;
  /** Android's nudge: the ⋯ drawn filled and accent, as `HeaderIcon` does (iOS passes a symbol to `headerMenu`). */
  filled?: boolean;
}): React.ReactElement {
  const button = useRef<View>(null);
  const [at, setAt] = useState<Anchor | null>(null);

  if (Platform.OS === 'ios') {
    return (
      <Host colorScheme={activeScheme()} style={{ width: SIZE, height: SIZE }} testID={testID}>
        <Menu
          // The label sits in its own interactive glass circle (iOS 26; an older
          // system ignores the modifier) — every in-body ⋯ is a sheet head's.
          label={<Image systemName="ellipsis" size={20} color={colour.inkSoft} modifiers={[frame({ width: SIZE, height: SIZE }), glassEffect({ glass: { variant: 'regular', interactive: true }, shape: 'circle' })]} />}
          // ⚠️ `button` + `plain` + no indicator: the label IS the trigger; the glass is the label's own.
          modifiers={[a11y(accessibilityLabel), menuStyle('button'), buttonStyle('plain'), menuIndicator('hidden'), menuOrder('fixed')]}
        >
          {/* An untitled Section still draws the system's separator between runs. */}
          {groups.map((group) => <Section key={group.key} title={group.title}>{group.items.map(row)}</Section>)}
        </Menu>
      </Host>
    );
  }

  // Anchored under the button's own trailing edge (`align="end"`), as the header ⋯ already is.
  const open = (event: GestureResponderEvent) => {
    if (button.current?.measureInWindow) {
      button.current.measureInWindow((x, y, width, height) => setAt({ x: x + width, y: y + height }));

      return;
    }

    setAt(pointOf(event) ?? CORNER);
  };

  return (
    <>
      <Pressable
        ref={button}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={open}
        style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}
      >
        <Glyph name="more" size={ICON.rail} color={filled ? colour.accentDeep : colour.inkSoft} weight={filled ? 'fill' : 'regular'} />
      </Pressable>
      {at ? <ContextMenu at={at} align="end" closeLabel={strings.cancel} groups={groups} onClose={() => setAt(null)} /> : null}
    </>
  );
}

/** The words and states a menu draws — `TitleMenu`'s redraw key (acts are not part of it). */
export const menuSignature = (groups: MenuGroup[]): string => JSON.stringify(groups, (key, value) => (typeof value === 'function' ? undefined : value));

/**
 * A page title that opens a menu — iOS's own SwiftUI `Menu`, so the menu morphs
 * out of the title in Liquid Glass like every bar button's (owner, 2026-10-03:
 * My tasks' and a space's title dropdowns were still the JS `ContextMenu`).
 * `children` is the title exactly as drawn before (face, name, ⌄, workspace
 * line), hosted inside the menu's label by `RNHostView`, deaf to touches so the
 * tap reaches the menu.
 *
 * ⚠️ `live` CARRIES THE ACTS. A header element is only redrawn when its
 * screen calls `setOptions` again, so the rows drawn may be a few renders old;
 * each one runs what the screen's CURRENT groups hold under the same keys.
 * iOS only — elsewhere the caller keeps its Pressable and `ContextMenu`.
 */
export function TitleMenu({ groups, live, accessibilityLabel, testID, children }: {
  groups: MenuGroup[];
  live?: { current: MenuGroup[] };
  accessibilityLabel: string;
  testID?: string;
  children: React.ReactElement;
}): React.ReactElement {
  // The same row in the screen's current groups, by its key path (submenus included).
  const fresh = (item: MenuItem, now: MenuItem[] | undefined): MenuItem => {
    const match = now?.find((one) => one.key === item.key);

    return {
      ...item,
      onPress: () => (match ?? item).onPress(),
      submenu: item.submenu?.map((one) => fresh(one, match?.submenu)),
      submenuGroups: item.submenuGroups?.map((group) => ({
        ...group,
        items: group.items.map((one) => fresh(one, match?.submenuGroups?.find((g) => g.key === group.key)?.items)),
      })),
    };
  };
  const current = (group: MenuGroup, item: MenuItem): MenuItem => fresh(item, live?.current.find((one) => one.key === group.key)?.items);

  return (
    <Host matchContents colorScheme={activeScheme()} testID={testID}>
      <Menu
        // ⚠️ `pointerEvents="none"`: a hosted RN view answers UIKit's hit test and swallows the tap, so the menu never opened.
        label={<RNHostView matchContents><View pointerEvents="none">{children}</View></RNHostView>}
        // As `MoreMenu`: the label IS the trigger — no system chevron, no button chrome.
        modifiers={[a11y(accessibilityLabel), menuStyle('button'), buttonStyle('plain'), menuIndicator('hidden'), menuOrder('fixed')]}
      >
        {groups.map((group) => <Section key={group.key} title={group.title}>{group.items.map((item) => row(current(group, item)))}</Section>)}
      </Menu>
    </Host>
  );
}

/**
 * A row's long-press menu, natively on iOS — UIKit's context menu
 * (`modules/drag-menu`), which lifts the row itself as the preview and opens
 * the Liquid Glass menu under it. Given `drag` (`useDragReorder`'s `hold`),
 * moving the finger after the lift turns it into a drag, as in Reminders.
 * Elsewhere it draws `children` as they are, and the caller keeps its own
 * `onLongPress` → `ContextMenu` path.
 */
export function HoldMenu({ groups, drag, style, children }: {
  groups: MenuGroup[];
  drag?: Pick<DragMenuRowProps, 'draggable' | 'onDragBegin' | 'onDragEnd'>;
  /** The native row's own box — a chip that fills its block needs the row to fill it too. */
  style?: DragMenuRowProps['style'];
  children: React.ReactElement;
}): React.ReactElement {
  if (!DragMenuRow) return children;

  // Every row by its native path, `<group>/<item>[/<child>]` — a submenu's rows included.
  const byKey = new Map<string, MenuItem>();
  const native = (item: MenuItem, path: string): NativeMenuItem => {
    byKey.set(path, item);

    return {
      key: item.key, label: item.label, detail: item.detail, on: item.on, danger: item.danger, disabled: item.disabled,
      // As `row()`: a row that is one answer among several wears the tick, no glyph.
      symbol: item.on === undefined && item.glyph !== undefined ? MENU_SYMBOL[item.glyph] : undefined,
      // An older build ignores this and runs the row's own `onPress`.
      items: item.submenu?.map((one) => native(one, `${path}/${one.key}`)),
    };
  };

  return (
    <DragMenuRow
      {...drag}
      style={style}
      groups={groups.map((group) => ({
        key: group.key,
        title: group.title,
        items: group.items.map((item) => native(item, `${group.key}/${item.key}`)),
      }))}
      onAction={(event) => byKey.get(event.nativeEvent.key)?.onPress()}
    >
      {children}
    </DragMenuRow>
  );
}

/**
 * The same menu as a native-stack header item — for a `⋯` in the navigation
 * bar, where UIKit's own bar-button menu morphs out of the bar.
 *
 * iOS 26 sets the button in the system's glass circle, rim included — the look
 * of every Liquid Glass bar button (owner, 2026-10-01). Neighbouring items share
 * one capsule, as in Apple's own apps.
 * ⚠️ iOS ONLY — native-stack ignores `unstable_headerRightItems` elsewhere, so
 * Android keeps `headerRight: () => <MoreMenu … />`.
 */
const headerAction = (item: MenuItem) => ({
  type: 'action' as const,
  label: item.label,
  description: item.detail,
  icon: item.on === undefined && item.glyph !== undefined ? { type: 'sfSymbol' as const, name: MENU_SYMBOL[item.glyph] } : undefined,
  state: item.on === undefined ? undefined : item.on ? 'on' as const : 'off' as const,
  destructive: item.danger,
  disabled: item.disabled,
  onPress: item.onPress,
});

export const headerMenu = (groups: MenuGroup[], label: string, icon?: SFSymbol | null): NativeStackHeaderItemMenu => ({
  type: 'menu',
  label,
  accessibilityLabel: label,
  // `null`: no icon, so UIKit draws the label as the button's text.
  ...(icon === null ? {} : { icon: { type: 'sfSymbol' as const, name: icon ?? 'ellipsis' } }),
  menu: {
    items: groups.map((group) => ({
      type: 'submenu' as const,
      inline: true,
      label: group.title ?? '',
      items: group.items.map((item) => item.submenu && item.disabled !== true ? {
        type: 'submenu' as const,
        label: item.label,
        items: item.submenuGroups
          ? item.submenuGroups.map((one) => ({ type: 'submenu' as const, inline: true, label: one.title ?? '', items: one.items.map(headerAction) }))
          : item.submenu.map(headerAction),
      } : headerAction(item)),
    })),
  },
});

/** A native-stack header BUTTON (O24's Display) — `headerMenu`'s sibling, same glass look. */
export const headerButton = (label: string, icon: SFSymbol, onPress: () => void): NativeStackHeaderItemButton => ({
  type: 'button',
  label,
  accessibilityLabel: label,
  icon: { type: 'sfSymbol', name: icon },
  onPress,
});

/**
 * Select mode's bar on iOS: "Select all" as a text item on the left, iOS 26's
 * prominent Done on the right — bar items, so both wear the system glass.
 * `{}` elsewhere: Android keeps the caller's `headerLeft`/`headerRight`, so
 * spread this AFTER them.
 */
export const selectHeaderItems = (selectAllLabel: string, onSelectAll: () => void, doneLabel: string, onDone: () => void) => (Platform.OS === 'ios' ? {
  headerLeft: undefined,
  headerRight: undefined,
  unstable_headerLeftItems: (): NativeStackHeaderItemButton[] => [{ type: 'button', label: selectAllLabel, onPress: onSelectAll }],
  unstable_headerRightItems: (): NativeStackHeaderItemButton[] => [
    { type: 'button', label: doneLabel, accessibilityLabel: doneLabel, icon: { type: 'sfSymbol', name: 'checkmark' }, variant: 'done', tintColor: colour.accent, onPress: onDone },
  ],
} : {});

/** `SharedHeaderItem.badge` draws only from iOS 26; read fresh, never frozen at import. */
export const hasHeaderItemBadge = (): boolean => Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26;

/**
 * O24: the header's Display button. The narrowed count is the item's badge on
 * iOS 26+; below it the glyph fills instead, and the label says the count.
 */
export function displayHeaderItem(locale: string, narrowed: number, onPress: () => void): NativeStackHeaderItemButton {
  const badge = hasHeaderItemBadge();
  const label = narrowed > 0 ? mobileLabels(locale).displayOn.replace(':count', String(narrowed)) : mobileLabels(locale).display;

  return {
    ...headerButton(label, narrowed > 0 && !badge ? 'line.3.horizontal.decrease.circle.fill' : 'line.3.horizontal.decrease.circle', onPress),
    badge: badge && narrowed > 0 ? { value: narrowed } : undefined,
  };
}

export type HeaderLayout = 'list' | 'agenda' | 'month' | 'schedule';

/** O24: the header's Layout menu — the four layouts, the current one ticked; its glyph and label name it. */
export function layoutMenu<L extends HeaderLayout | 'matrix'>(locale: string, current: L, pick: (next: L) => void, withMatrix = false): { groups: MenuGroup[]; label: string; glyph: IconName; symbol: SFSymbol } {
  const mine = mineLabels(locale);
  const names: Record<HeaderLayout | 'matrix', string> = {
    list: mine.list, agenda: mine.calendarChrome.mode.day, month: mine.calendarChrome.mode.month, schedule: mine.calendarChrome.mode.schedule,
    matrix: mineStrings[locale]?.view_matrix ?? mineStrings.en?.view_matrix ?? 'view_matrix',
  };
  // The matrix is My tasks' alone: a space's layouts are the four it always had.
  const keys = (Object.keys(names) as L[]).filter((key) => withMatrix || key !== 'matrix');

  return {
    groups: [{ key: 'layout', items: keys.map((key) => ({ key, label: names[key], on: key === current, onPress: () => pick(key) })) }],
    label: `${mobileLabels(locale).layout}: ${names[current]}`,
    glyph: current === 'list' ? 'list' : current === 'matrix' ? 'board' : 'when',
    symbol: current === 'list' ? 'list.bullet' : current === 'matrix' ? 'square.grid.2x2' : 'calendar',
  };
}

/** O24, Android: one header control — a glyph, with the count beside it when there is one. */
export function HeaderIcon({ glyph, label, onPress, count = 0, filled = false, testID, ref }: {
  glyph: IconName;
  label: string;
  onPress: () => void;
  count?: number;
  /** The filled glyph — the control's own state is on (a view is showing). */
  filled?: boolean;
  testID?: string;
  ref?: React.Ref<View>;
}): React.ReactElement {
  return (
    <Pressable
      ref={ref}
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, minWidth: 36, height: SIZE }}
    >
      <Glyph name={glyph} size={ICON.rail} color={count > 0 || filled ? colour.accentDeep : colour.inkSoft} weight={filled ? 'fill' : count > 0 ? 'bold' : 'regular'} />
      {count > 0 ? <RNText style={[text.chip, { color: colour.accentDeep }]}>{count}</RNText> : null}
    </Pressable>
  );
}
