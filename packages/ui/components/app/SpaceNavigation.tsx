import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from '../../index';
import { faceInitial, inkOn } from './boards/BoardTile';
import { useTokens } from '../../tokens';
import { type SpaceQuickFilter, type NavigationSpace } from '@piju/core/view/spaceNavigation';

export interface SpaceNavigationLabels {
  switchSpace: string;
  pinned: string;
  recent: string;
  all: string;
  search: string;
  searchAll: string;
  recentEmpty: string;
  hideRecent?: string;
  clearRecent?: string;
  more(count: number): string;
  empty: string;
  pin: string;
  unpin: string;
  close: string;
  taskCount(count: number): string;
}

export interface RecentSpaceActions {
  renderRecentSpace?(space: NavigationSpace, row: React.ReactElement): React.ReactElement;
  onClearRecent?(): void;
}

/** Compact navigation rows shared by the directory and search. */
export function SpaceRows({ spaces, labels, onOpen, onPin, onSettings, settingsLabel, openLabel, icon, onIdentity, identityLabel, onAccess, accessLabel, navigationOnly = false, renderRecentSpace, onLongPress }: RecentSpaceActions & {
  onLongPress?(space: NavigationSpace): void;
  navigationOnly?: boolean;
  spaces: readonly NavigationSpace[];
  labels: SpaceNavigationLabels;
  onOpen(space: NavigationSpace): void;
  onPin?(space: NavigationSpace): void;
  onSettings?(space: NavigationSpace): void;
  settingsLabel?: string;
  openLabel?(space: NavigationSpace): string;
  icon?(glyph: string, active?: boolean): React.ReactNode;
  onIdentity?(space: NavigationSpace): void;
  identityLabel?: string;
  onAccess?(space: NavigationSpace): void;
  accessLabel?: string;
}): React.ReactElement {
  const tokens = useTokens();
  const { width } = useWindowDimensions();
  const stacked = width <= 480 && Boolean(onAccess || onSettings);
  const styles = StyleSheet.create({
    row: { flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'stretch' : 'center', gap: stacked ? 0 : 8, paddingVertical: stacked ? 4 : 0, borderBottomWidth: 1, borderColor: tokens.line, minHeight: 56 },
    details: { flexDirection: 'row', alignItems: 'center', flex: stacked ? undefined : 1, minWidth: 0, gap: 8 },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: stacked ? 'flex-end' : undefined },
    open: { flex: 1, minWidth: 0, paddingVertical: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
    name: { fontFamily: tokens['font-sans'], fontSize: 14, lineHeight: 21, fontWeight: 600, color: tokens.ink },
    context: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, color: tokens.muted },
    count: { fontFamily: tokens['font-sans'], fontSize: 12, lineHeight: 18, color: tokens.muted, paddingHorizontal: 8 },
    button: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    face: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    image: { width: 30, height: 30, borderRadius: 8 },
    glyph: { fontSize: 16, lineHeight: 24, color: tokens.muted },
  });
  return <View>{spaces.map(space => {
    const face = space.face ?? { kind: 'class' as const, class: '', emoji: null, url: null };
    const initial = faceInitial(face, space.name) ?? (!icon && face.kind === 'class' ? Array.from(space.name)[0]?.toUpperCase() : null);
    const accent = /^#[0-9a-f]{6}$/i.test(space.color ?? '') ? space.color! : tokens.accent;
    const shownFace = <View style={[styles.face, { backgroundColor: initial ? accent : `${accent}1f` }]} aria-hidden>
        {face.kind === 'image' && face.url ? <Image source={{ uri: face.url }} style={styles.image} accessibilityLabel="" />
          : face.kind === 'emoji' && face.emoji ? <Text>{face.emoji}</Text>
          : initial ? <Text style={{ color: inkOn(accent, tokens.surface) }}>{initial}</Text> : <Text style={{ color: accent }}>{icon?.(face.class)}</Text>}
      </View>;
    const wrap = (row: React.ReactElement) => <React.Fragment key={space.key}>{renderRecentSpace ? renderRecentSpace(space, row) : row}</React.Fragment>;
    if (navigationOnly) return wrap(<Pressable key={space.key} role="button" accessibilityLabel={`${space.name} · ${space.workspace}`} onPress={() => onOpen(space)}
      onLongPress={onLongPress ? () => onLongPress(space) : undefined}
      style={[styles.row, { gap: 10, paddingVertical: 10, paddingHorizontal: 4 }]} testID={`space-shortcut-${space.key}`}>
      {shownFace}<View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={styles.name} numberOfLines={1}>{space.name}</Text>
        <Text style={styles.context} numberOfLines={1}>{space.workspace}</Text>
      </View>
    </Pressable>);
    return wrap(<View key={space.key} style={styles.row} testID={`space-row-${space.key}`}>
    <View style={styles.details}>
    {onIdentity && space.canManage !== false ? <Pressable style={styles.button} role="button" testID="space-face" accessibilityLabel={`${identityLabel}: ${space.name}`} onPress={() => onIdentity(space)}>{shownFace}</Pressable> : <View style={styles.button}>{shownFace}</View>}
    <Pressable style={styles.open} role="button" accessibilityLabel={openLabel?.(space)} onPress={() => onOpen(space)} onLongPress={onLongPress ? () => onLongPress(space) : undefined}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}><Text style={styles.name} numberOfLines={1}>{space.name}</Text>
      <Text style={styles.context} numberOfLines={1}>{space.workspace}</Text></View>
    </Pressable>
    </View>
    <View style={styles.actions}><Text style={styles.count}>{labels.taskCount(space.taskCount)}</Text>
    {onPin && space.canPin !== false ? <Pressable style={styles.button} role="button" accessibilityLabel={`${space.pinned ? labels.unpin : labels.pin}: ${space.name}`}
      accessibilityState={{ selected: space.pinned }} onPress={() => onPin(space)}><Text style={[styles.glyph, space.pinned && { color: tokens['accent-deep'] }]}>{icon?.('fas fa-thumbtack', space.pinned)}</Text></Pressable>
      : space.pinned ? <Text style={styles.glyph} accessibilityLabel={labels.pinned}>{icon?.('fas fa-thumbtack', space.pinned)}</Text> : null}
    {onAccess && space.canManage !== false && <Pressable style={styles.button} role="button" accessibilityLabel={`${accessLabel}: ${space.name}`} onPress={() => onAccess(space)}><Text style={styles.glyph}>{icon?.('fas fa-users')}</Text></Pressable>}
    {onSettings && space.canManage !== false && <Pressable style={styles.button} role="button" accessibilityLabel={`${settingsLabel}: ${space.name}`} onPress={() => onSettings(space)}><Text style={styles.glyph}>{icon?.('fas fa-gear')}</Text></Pressable>}
    </View>
  </View>); })}</View>;
}

/** Browsing shortcuts beside the directory's existing search field. */
export function SpaceQuickFilters({ labels, selected, onChange, onClearRecent }: RecentSpaceActions & {
  labels: SpaceNavigationLabels; selected: SpaceQuickFilter; onChange(filter: SpaceQuickFilter): void;
}): React.ReactElement {
  const tokens = useTokens();
  const { width } = useWindowDimensions();
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: width <= 640 ? 'center' : 'flex-start', gap: 8 }}>
    <View role="tablist" style={{ flexDirection: 'row', gap: 8 }}>
    {(['all', 'pinned', 'recent'] as const).map(key => <Pressable key={key} role="tab" accessibilityState={{ selected: selected === key }}
      onPress={() => onChange(key)} style={{ padding: 10, borderRadius: 8, backgroundColor: selected === key ? tokens['accent-tint'] : undefined }}>
      <Text style={{ fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 20, color: tokens.ink }}>{labels[key]}</Text>
    </Pressable>)}
    </View>
    {selected === 'recent' && onClearRecent && <Pressable role="button" onPress={onClearRecent} style={{ padding: 10 }}><Text style={{ color: tokens.muted }}>{labels.clearRecent}</Text></Pressable>}
  </View>;
}

/** Measure the content area: a wide window can still have a narrow pane beside the rail. */
export function SpaceDirectoryLayout({ recent, labels, icon, onOpen, children, renderRecentSpace, onClearRecent }: RecentSpaceActions & {
  recent: readonly NavigationSpace[];
  labels: SpaceNavigationLabels;
  icon(glyph: string): React.ReactNode;
  onOpen(space: NavigationSpace): void;
  children(split: boolean): React.ReactNode;
}): React.ReactElement {
  const tokens = useTokens();
  const [width, setWidth] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const split = width >= 960;
  const shown = expanded ? recent : recent.slice(0, 8);
  const heading = { fontFamily: tokens['font-sans'], fontSize: 16, lineHeight: 24, fontWeight: 600 as const, color: tokens.ink, marginBottom: 16 };
  return <View testID="space-directory-layout" onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    <View style={{ flexDirection: split ? 'row' : 'column', gap: split ? 28 : 0 }}>
      {split && <View style={{ width: 280, paddingRight: 24, borderRightWidth: 1, borderColor: tokens.line }} testID="spaces-recent-column">
        <Text role="heading" aria-level={2} style={heading}>{labels.recent}</Text>
        {recent.length > 0 && onClearRecent && <Pressable role="button" onPress={onClearRecent} style={{ paddingVertical: 8, alignSelf: 'flex-start' }}><Text style={{ color: tokens.muted }}>{labels.clearRecent}</Text></Pressable>}
        {shown.length ? <SpaceRows navigationOnly spaces={shown} labels={labels} icon={icon} onOpen={onOpen} renderRecentSpace={renderRecentSpace} />
          : <Text style={{ fontSize: 13, lineHeight: 21, color: tokens.muted }}>{labels.recentEmpty}</Text>}
        {!expanded && recent.length > 8 && <Pressable role="button" onPress={() => setExpanded(true)} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontSize: 13, color: tokens['accent-deep'] }}>{labels.more(recent.length - 8)}</Text>
        </Pressable>}
      </View>}
      <View style={{ flex: 1, minWidth: 0 }} testID="spaces-directory-column">
        {split && <Text role="heading" aria-level={2} style={heading}>{labels.all}</Text>}
        {children(split)}
      </View>
    </View>
  </View>;
}
