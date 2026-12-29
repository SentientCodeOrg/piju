/**
 * What More opens (D17, Q7): the bar grown upward in place (owner, TickTick's
 * More) — a title, Edit, and a tile for every destination the bar does not
 * hold. More itself never selects, so the tab the reader is on stays lit.
 *
 * ⚠️ TWO SHAPES, ONE GROWTH. A JS view can neither extend a native bar nor
 * read its frame, so each platform fakes "the bar got taller" its own way:
 * - iOS: Liquid Glass BEHIND the real capsule (owner, TickTick, 2026-09-24),
 *   bottom-aligned with it at its approximate frame (`CAPSULE`), growing from
 *   the capsule's height to its content. The real bar stays visible and live
 *   on top — so this is NOT a `Modal` (that draws over the bar): Shell mounts
 *   it inside the focused tab, which UIKit draws under its tab bar.
 * - Android: a flat, full-width sheet in a transparent `Modal`, growing from
 *   the bar's height, the Material row redrawn under a divider (`row`) —
 *   Material's items share the width equally, so the redraw lands on the
 *   native one's positions.
 * A formSheet route would slide up from the bottom edge and cover the very
 * bar this belongs to.
 *
 * ⚠️ THE INBOX'S DOT RIDES ON ITS TILE when Inbox is in here: More carries the
 * bar's badge then (`barBadge`), and the tile is where that news is.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, Modal, type LayoutChangeEvent, Platform, Pressable, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Glyph, ICON } from '../icons';
import { colour, radius, space, text, textFactor, themed } from '../theme';
import { CATALOGUE, type Dest } from '../nav';
import { strings } from '../strings';
import { useReduceMotion } from '../reduceMotion';
import { Chrome } from '../surface';

/**
 * iOS 26's floating glass capsule, approximated: 62pt tall, its top at
 * `tabBarInset` (safe area + 49), ~20pt in from each edge. A device check, not
 * a measured frame — `react-native-screens` publishes none.
 */
const CAPSULE = { height: 62, side: space.xl - space.xs };

/** Material 3's navigation bar content height — `tabBarInset`'s Android BAR_HEIGHT. */
const BAR_HEIGHT = 80;

/** One item of the bar, redrawn under the Android sheet exactly where the native one sits. */
export interface BarItem {
  key: string;
  label: string;
  /** Material's regular / selected bitmap, as the native bar is handed them. */
  icon: ImageSourcePropType;
  lit: boolean;
  dot: boolean;
  onPress: () => void;
}

export function MorePopover({ dests, locale, title, editLabel, bottom, row, foldRef, onOpen, onEdit, onClose }: {
  /** `hiddenDests(bar)`, in the catalogue's order. */
  dests: Dest[];
  locale: string;
  title: string;
  editLabel: string;
  /** The bar's own top edge (`tabBarInset`); iOS's glass sits `CAPSULE.height` below it, behind the capsule. */
  bottom: number;
  /** The bar's own items, in order — drawn only by the Android sheet. */
  row: BarItem[];
  /** Set to the fold — iOS's real More tab, pressed again, folds the panel through it. */
  foldRef?: { current: (() => void) | null };
  onOpen: (dest: Dest) => void;
  onEdit: () => void;
  onClose: () => void;
}): React.ReactElement {
  const sheet = Platform.OS !== 'ios';
  const inset = useSafeAreaInsets();
  const reduce = useReduceMotion();
  // ⚠️ GROWS FROM THE BAR, on both platforms (owner, TickTick): the panel opens
  // at the bar's own height and rises to its content, the row pinned at the
  // bottom where the bar was, while the page behind dims.
  const start = sheet ? BAR_HEIGHT + inset.bottom : CAPSULE.height;
  const grow = useRef(new Animated.Value(0)).current;
  const [full, setFull] = useState(0);

  // Reduce Motion reads in late, so it snaps a spring already under way.
  useEffect(() => {
    if (full === 0) return;
    if (reduce) grow.setValue(1);
    else Animated.spring(grow, { toValue: 1, useNativeDriver: false, bounciness: 4 }).start();
  }, [full, grow, reduce]);

  const height = grow.interpolate({ inputRange: [0, 1], outputRange: [start, Math.max(full, start)] });
  // The body's natural height; the panel clips it while it grows. ⚠️ NOT ONCE:
  // Android's new-architecture Modal first lays out at 0×0 (adversarial review),
  // so a first measure is a one-character-wide column — skip any layout too
  // narrow to be real and let the right one re-aim the spring.
  const measure = (e: LayoutChangeEvent) => {
    const { width, height: natural } = e.nativeEvent.layout;
    if (width > 2 * space.lg) setFull(natural);
  };
  // ⚠️ FOLDS BACK INTO THE BAR before it unmounts — the scrim, Back and More itself.
  const close = () => {
    if (reduce) onClose();
    else Animated.timing(grow, { toValue: 0, duration: 180, useNativeDriver: false }).start(() => onClose());
  };

  if (foldRef) foldRef.current = close;

  // Material's AUTO label mode: more than three items label only the selected one.
  const labelAll = row.length <= 3;

  const content = (
    <>
      <View style={styles.head}>
        <Text style={text.heading} accessibilityRole="header">{title}</Text>
        <Pressable onPress={onEdit} accessibilityRole="button" hitSlop={space.sm}>
          <Text style={[text.body, { color: colour.accentDeep }]}>{editLabel}</Text>
        </Pressable>
      </View>
      <View style={styles.grid}>
        {dests.map((dest) => {
          const label = CATALOGUE[dest].label(locale);

          return (
            <Pressable
              key={dest}
              onPress={() => onOpen(dest)}
              accessibilityRole="button"
              accessibilityLabel={label}
              testID={`more-${dest}`}
              style={({ pressed }) => [styles.tile, pressed ? { backgroundColor: colour.surface2 } : null]}
            >
              <View>
                <Glyph name={CATALOGUE[dest].icon} size={ICON.rail} color={colour.ink} />
              </View>
              <Text style={[text.small, styles.label]} numberOfLines={2}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );

  const bar = (
    <View style={styles.bar} accessibilityRole="tablist">
      {row.map((item) => (
        <Pressable
          key={item.key}
          onPress={item.key === 'more' ? close : item.onPress}
          accessibilityRole="tab"
          accessibilityState={{ selected: item.lit }}
          accessibilityLabel={item.label}
          testID={`more-bar-${item.key}`}
          style={styles.item}
        >
          <View style={[styles.indicator, item.lit ? { backgroundColor: colour.accentTint } : null]}>
            <View>
              <Image source={item.icon} style={[styles.icon, { tintColor: item.lit ? colour.accent : colour.ink }]} />
              {item.dot ? <View style={styles.dot} testID={`more-bar-dot-${item.key}`} /> : null}
            </View>
          </View>
          {labelAll || item.lit ? (
            <Text style={[styles.itemLabel, { color: item.lit ? colour.accent : colour.ink }]} numberOfLines={1}>{item.label}</Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );

  const layers = (
    <>
      <Animated.View style={[styles.dim, { opacity: grow }]} pointerEvents="none" />
      {/* ⚠️ `strings.cancel`, NOT `title` (adversarial review): the scrim's
          announced action is closing the popover, the same word `ContextMenu`
          reads for the same job — `title` is what it's closing, not the close
          action itself. */}
      <Pressable style={styles.scrim} onPress={close} accessibilityRole="button" accessibilityLabel={strings.cancel} testID="more-scrim" />
      <Animated.View style={[sheet ? styles.sheet : [styles.capsule, { bottom: Math.max(bottom - CAPSULE.height, space.sm) }], { height }]} testID="more-sheet">
        {sheet ? (
          <View style={[styles.sheetBody, { paddingBottom: inset.bottom }]} onLayout={measure}>
            {content}
            <View style={styles.rowTop} />
            {bar}
          </View>
        ) : (
          <>
            <Chrome style={[StyleSheet.absoluteFill, styles.glass]} isInteractive={false}>{null}</Chrome>
            {/* The capsule's own height left empty at the bottom: the real bar sits over it. */}
            <View style={[styles.capsuleBody, { paddingBottom: CAPSULE.height }]} onLayout={measure}>
              {content}
            </View>
          </>
        )}
      </Animated.View>
    </>
  );

  return sheet ? (
    <Modal transparent animationType="none" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>{layers}</Modal>
  ) : (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>{layers}</View>
  );
}

const styles = themed(() => ({
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  dim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.32)' },
  // iOS: the capsule grown — its frame, its radius; the glass fills it, the clip lets it grow.
  capsule: { position: 'absolute', left: CAPSULE.side, right: CAPSULE.side, borderRadius: CAPSULE.height / 2, overflow: 'hidden', justifyContent: 'flex-end' },
  glass: { borderRadius: CAPSULE.height / 2 },
  capsuleBody: { paddingTop: space.lg, paddingHorizontal: space.lg, gap: space.md },
  // Android: flat, full width, only its top corners rounded (owner, TickTick).
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colour.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, overflow: 'hidden', justifyContent: 'flex-end' },
  sheetBody: { paddingTop: space.lg, paddingHorizontal: space.lg, gap: space.md },
  rowTop: { height: StyleSheet.hairlineWidth, backgroundColor: colour.line, marginHorizontal: -space.lg },
  // ⚠️ MATERIAL 3's NAVIGATION BAR: 80dp tall, items sharing the width, a
  // 64×32 pill behind the lit icon — `tabBarInset`'s BAR_HEIGHT is the same 80.
  bar: { flexDirection: 'row', height: BAR_HEIGHT, marginHorizontal: -space.lg, marginTop: -space.md },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xs },
  indicator: { width: 64, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 24, height: 24 },
  itemLabel: { ...text.small, fontSize: 12 * textFactor(), lineHeight: 16 * textFactor() },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { width: '25%', alignItems: 'center', gap: space.xs, paddingVertical: space.sm, borderRadius: radius.md },
  label: { color: colour.ink, textAlign: 'center' },
  dot: { position: 'absolute', top: -2, right: -4, width: 9, height: 9, borderRadius: 5, backgroundColor: colour.gold },
}));
