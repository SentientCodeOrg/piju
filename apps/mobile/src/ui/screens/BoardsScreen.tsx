import { useSpacePictures } from '../useSpacePictures';
import { filterSpaces, matchingSpaces, navigationFace, recentSpaceKeys, forgetSpaceVisits, type SpaceQuickFilter, type NavigationSpace } from '@piju/core/view/spaceNavigation';
import { SpaceRows, SpaceQuickFilters } from '@piju/ui/components/app/SpaceNavigation';
import { spaceNavigationLabels } from '@piju/ui/space-navigation-labels';
/**
 * A compact directory of spaces and their workspaces.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { mobileLabels } from '@piju/ui/mobile-labels';

import { SectionHeading } from '../parts';
import { Glyph, ICON } from '../icons';
import { hasSpaceIcon, SpaceIcon } from '../SpaceIcon';
import { colour, radius, space, text, themed } from '../theme';
import { RAIL_CLEARANCE } from '../surface';
import { strings } from '../strings';
import { useApp, useView } from '../state';
import { boards, type BoardOrder } from '@piju/core/view/boards';
import { pinSpace } from '@piju/core/actions/write';
import { SharedTokens } from '../SharedTokens';
import { LensNote, useWorkspaceLens } from '../workspaceLens';
import { APPLE_SEARCH_GLYPH, appleSearch } from '../searchField';
import { MoreMenu, HoldMenu, headerMenu } from '../MoreMenu';
import { ContextMenu, type MenuGroup, type Anchor } from '../sheets/ContextMenu';
import { mobileStrings } from '@piju/ui/generated/mobile';

export function BoardsScreen({ onOpen, onNew }: {
  onOpen: (board: { tenantId: number; spaceId: number }) => void;
  /** S1: opens New space. Absent, the header draws no "+". */
  onNew?: () => void;
}): React.ReactElement {
  const app = useApp();
  // O14: narrowed to the device-wide workspace lens.
  const lens = useWorkspaceLens();
  const [filter, setFilter] = useState<SpaceQuickFilter>('all');
  const [order, setOrder] = useState<BoardOrder>('name');
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState('');
  const navigation = useNavigation();
  const words = mobileLabels(app.locale);
  const recentLabels = spaceNavigationLabels(app.locale);
  const rowRefs = useRef(new Map<string, View>());
  const [recentMenu, setRecentMenu] = useState<{ key: string; at: Anchor } | null>(null);
  const forgetRecent = (keys?: string[]) => {
    void forgetSpaceVisits(app.db, keys).then(() => app.touch()).catch(() => Alert.alert(mobileStrings[app.locale]?.settings_save_failed ?? 'settings_save_failed'));
  };
  const recentGroups = (key: string): MenuGroup[] => [{ key: 'recent', items: [{ key: 'hide', label: recentLabels.hideRecent!, glyph: 'conceal', onPress: () => forgetRecent([key]) }] }];
  const holdRecent = (space: NavigationSpace) => {
    if (Platform.OS === 'ios') return;
    rowRefs.current.get(space.key)?.measureInWindow((x, y, width, height) => setRecentMenu({ key: space.key, at: { x: x + width / 2, y: y + height } }));
  };
  const view = useView(async (held) => {
    // The web's list is `whereNull('personal_user_id')`: My tasks' own board is not a space to browse.
    const all = (await boards(held.db, order, archived)).workspaces
      .map((one) => ({ ...one, boards: one.boards.filter((board) => board.personal !== true) }));

    return { workspaces: lens === null ? all : all.filter((one) => one.tenantId === lens), recent: await recentSpaceKeys(held.db).catch(() => []) };
  }, [lens, order, archived]);
  const ios = Platform.OS === 'ios';
  const needle = query.trim().toLocaleLowerCase();
  const filteredRows = filterSpaces(matchingSpaces((view?.workspaces ?? []).flatMap(workspace => workspace.boards.map(board => ({
    key: `${board.tenantId}:${board.spaceId}`, id: board.spaceId, tenantId: board.tenantId, name: board.name,
    workspace: workspace.name, pinned: board.pinned, taskCount: board.open, canPin: !archived,
    face: navigationFace(board), color: board.color,
  }))), query), filter, view?.recent ?? []);

  const rows = useSpacePictures(filteredRows);

  // ⚠️ ONE `setOptions` FOR THE WHOLE HEADER. `headerRight` (Android) and
  // `unstable_headerRightItems` (iOS) each REPLACE the last call's.
  // Owner (2026-10-01): New space (S1) is not a daily act — it is the ⋯'s first row, not its own "+".
  const menuGroups = useMemo<MenuGroup[]>(() => [
    ...(onNew ? [{ key: 'new', items: [{ key: 'new-space', label: words.newSpace, glyph: 'add' as const, onPress: onNew }] }] : []),
    { key: 'sort', items: ([['name', strings.orderName], ['recent', strings.orderRecent]] as const)
      .map(([key, label]) => ({ key, label, on: order === key, onPress: () => setOrder(key) })) },
    { key: 'archived', items: [{ key: 'archived', label: words.showArchived, on: archived, onPress: () => setArchived((was) => !was) }] },
  ], [order, archived, words.showArchived, words.newSpace, onNew]);

  useEffect(() => {
    navigation.setOptions(ios
      ? { headerRight: undefined, unstable_headerRightItems: () => [headerMenu(menuGroups, strings.viewOptions)] }
      : { headerRight: () => <MoreMenu groups={menuGroups} accessibilityLabel={strings.viewOptions} testID="boards-menu-open" /> });
  }, [navigation, menuGroups, ios]);

  return (
    <SharedTokens><ScrollView style={styles.screen} contentInsetAdjustmentBehavior="automatic">
      {/* ⚠️ INSIDE THE SCROLLVIEW, FIRST — the native large title collapses against the first scrollable child's offset. */}
      <View style={[ios ? appleSearch.box : styles.field, styles.search]}>
        {ios ? <Glyph name="search" size={APPLE_SEARCH_GLYPH} color={colour.muted} /> : null}
        <TextInput
          value={query}
          onChangeText={setQuery}
          accessibilityLabel={words.spacesSearchPlaceholder}
          placeholder={words.spacesSearchPlaceholder}
          placeholderTextColor={ios ? colour.muted : colour.faint}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          style={ios ? appleSearch.text : [text.body, styles.input]}
          testID="boards-search"
        />
      </View>
      {needle !== '' && view !== null && rows.length === 0
        ? <Text style={[text.body, styles.none]} testID="boards-no-match">{words.boardNoMatch}</Text> : null}
      {needle === '' && filter !== 'all' && rows.length === 0 ? <Text style={styles.none}>{spaceNavigationLabels(app.locale).empty}</Text> : null}
      <LensNote />
      <View style={styles.boards}><SpaceQuickFilters labels={recentLabels} selected={filter} onChange={setFilter} onClearRecent={view?.recent.length ? () => forgetRecent() : undefined} /><SpaceRows spaces={rows} labels={recentLabels}
        onLongPress={filter === 'recent' && !ios ? holdRecent : undefined}
        renderRecentSpace={filter === 'recent' ? (space, row) => <HoldMenu groups={recentGroups(space.key)}><View ref={node => { if (node) rowRefs.current.set(space.key, node); else rowRefs.current.delete(space.key); }}>{row}</View></HoldMenu> : undefined}
        icon={(glyph, active) => glyph === 'fas fa-thumbtack' ? <Glyph name="pin" size={16} weight={active ? 'fill' : 'regular'} color={active ? colour.accentDeep : colour.muted} />
          : glyph === 'fas fa-gear' ? <Glyph name="settings" size={16} color={colour.muted} />
          : hasSpaceIcon(glyph)
            ? <SpaceIcon glyph={glyph} size={ICON.tiny} color={colour.accentDeep} />
            : <Glyph name="board" size={ICON.tiny} color={colour.accentDeep} />} onOpen={space => onOpen({ tenantId: space.tenantId, spaceId: space.id })}
        onPin={space => { void pinSpace(app.db, space.tenantId, space.id, !space.pinned).then(() => app.touch()); }} /></View>

      <View style={styles.tail} />
    </ScrollView>{recentMenu && <ContextMenu groups={recentGroups(recentMenu.key)} at={recentMenu.at} closeLabel={recentLabels.close} onClose={() => setRecentMenu(null)} />}</SharedTokens>
  );
}

const styles = themed(() => ({
  screen: { flex: 1, backgroundColor: colour.paper },
  search: { marginHorizontal: space.lg, marginBottom: space.md },
  field: {
    flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colour.lineStrong, borderRadius: radius.md,
    backgroundColor: colour.surface, paddingHorizontal: space.md, paddingVertical: space.sm,
  },
  none: { marginHorizontal: space.lg, color: colour.muted },
  input: { flex: 1, padding: 0, color: colour.ink },
  boards: { paddingHorizontal: space.lg, gap: space.sm },
  tail: { height: RAIL_CLEARANCE },
}));
