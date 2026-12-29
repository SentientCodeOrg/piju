import { spaceNavigationLabels } from '@piju/ui/space-navigation-labels';
/**
 * O14: the Slack-style workspace panel. Its own file because it reads the safe
 * area, which `workspaceLens.tsx` (imported by every lens-aware screen) must not.
 */

import React, { useEffect } from 'react';
import { Animated, type GestureResponderEvent, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { mobileLabels } from '@piju/ui/mobile-labels';
import { homeLabels } from '@piju/ui/home-labels';
import { boards } from '@piju/core/view/boards';
import { compareRanks } from '@piju/core/wire/rank';
import { useReduceMotion } from './reduceMotion';
import { readLens } from './nav';
import { DragMenuRow } from '../../modules/drag-menu';
import { DropArea, useDragReorder } from './dragReorder';
import { HoldMenu } from './MoreMenu';
import { pointOf } from './sheets/ContextMenu';
import { cachePersonPhoto } from './platform';
import { useApp, useView } from './state';
import { storedWorkspaces } from '@piju/core/store/store';
import { reorderPins } from '@piju/core/actions/write';
import { mineLabels } from '@piju/ui/mine-labels';
import { Glyph, ICON } from './icons';
import { hasSpaceIcon, SpaceIcon } from './SpaceIcon';
import { colour, space, text, themed } from './theme';
import { chooseLens, currentLens, patchLens, setWorkspaceDirectory, sortedByName, useWorkspaceLens, useWorkspaces } from './workspaceLens';
import { WorkspaceMark } from './WorkspaceMark';

/** Shell mounts this once: the stored lens, the directory, and each picture fetched with the token. */
export function useHydrateWorkspaces(): void {
  const app = useApp();
  const list = useView((held) => storedWorkspaces(held.db));

  useEffect(() => { void readLens(app.db).then((lens) => patchLens({ lens })); }, [app.db]);
  useEffect(() => { if (list) setWorkspaceDirectory(list); }, [list]);
  useEffect(() => {
    const pairing = app.pairing;

    if (!list || !pairing) return;

    for (const one of list) {
      if (!one.image) continue;

      void cachePersonPhoto(`w${one.tenantId}`, one.image, pairing.token, one.tenantId, pairing.baseUrl).then((uri) => {
        if (uri && currentLens().pictures[one.tenantId] !== uri) patchLens({ pictures: { ...currentLens().pictures, [one.tenantId]: uri } });
      });
    }
  }, [list, app.pairing]);
}

/** The Slack-style drawer from the left: All workspaces, then each one by name. */
export function WorkspacePanel({ open, onClose, unread, onOpenBoard, onSwitchSpace }: { open: boolean; onClose: () => void; unread: Record<number, number>; onSwitchSpace?: () => void; onOpenBoard?: (board: { tenantId: number; spaceId: number }) => void }): React.ReactElement | null {
  const app = useApp();
  const lens = useWorkspaceLens();
  const { workspaces } = useWorkspaces();
  const words = mobileLabels(app.locale);
  const quiet = useReduceMotion();
  const insets = useSafeAreaInsets();
  // O18: the reader's pins, as the web rail draws them: narrowed by the lens, in rank order.
  const pins = useView(async (held) => (await boards(held.db, 'pinned')).workspaces
    .flatMap((one) => one.boards.map((board) => ({ ...board, workspace: one.name })))
    .filter((board) => board.pinned && (lens === null || board.tenantId === lens))
    .sort((a, b) => compareRanks(a.pinRank, b.pinRank)), [lens]);
  // R1: drag (or Move up/down) reorders the pins. ⚠️ A HOOK, ABOVE `!open`'s early return.
  // `tenant:space` — two workspaces are two id spaces.
  const pinKey = (pin: { tenantId: number; spaceId: number }): string => `${pin.tenantId}:${pin.spaceId}`;
  const pool = new Map((pins ?? []).map((pin) => [pinKey(pin), pin]));
  const save = async (ids: string[]) => {
    // The queue's lane is the first named pin's workspace; an unsent (negative) pin of another one keeps its slot.
    // The ids stay numeric: a server board id is global, and `reorder()` is the reader's whole rail.
    const named = ids.map((id) => pool.get(id)).filter((pin): pin is NonNullable<typeof pin> => pin !== undefined);
    const lane = (named.find((pin) => pin.spaceId > 0) ?? named[0])?.tenantId;

    if (lane === undefined) return;

    await reorderPins(app.db, lane, named.filter((pin) => pin.spaceId > 0 || pin.tenantId === lane).map((pin) => pin.spaceId));
    app.touch();
  };
  const drag = useDragReorder({
    enabled: (pins?.length ?? 0) > 1,
    lanes: [{ key: 'pins', ids: [...pool.keys()] }],
    version: pins,
    words: mineLabels(app.locale),
    onDrop: ({ ids }) => save(ids),
  });
  const width = Math.round(useWindowDimensions().width * 0.85);
  const slide = React.useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (open) Animated.timing(slide, { toValue: 1, duration: quiet ? 0 : 200, useNativeDriver: false }).start();
    else slide.setValue(0);
  }, [open, quiet, slide]);

  if (!open) return null;

  const choose = (tenantId: number | null) => { onClose(); void chooseLens(app.db, tenantId); };
  const rows: { id: number | null; name: string }[] = [{ id: null, name: words.allWorkspaces }, ...sortedByName(workspaces).map((one) => ({ id: one.tenantId, name: one.name }))];

  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel={words.workspaces} testID="workspace-panel-scrim" />
      <Animated.View style={[styles.panel, { width, paddingTop: insets.top + space.lg, backgroundColor: colour.surface, transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }]} testID="workspace-panel" {...drag.handlers}>
        <Text style={[text.heading, styles.title]} accessibilityRole="header">{words.workspaces}</Text>
        <ScrollView {...drag.scroll}>
          {onSwitchSpace && <Pressable style={styles.row} accessibilityRole="button" onPress={onSwitchSpace}><Text style={text.body}>{spaceNavigationLabels(app.locale).switchSpace} ▾</Text></Pressable>}
          {rows.map((row) => {
            const current = row.id === lens;
            const count = row.id === null ? 0 : unread[row.id] ?? 0;

            return (
              <Pressable
                key={row.id ?? 'all'}
                onPress={() => choose(row.id)}
                accessibilityRole="button"
                accessibilityLabel={row.name}
                accessibilityState={{ selected: current }}
                aria-selected={current}
                testID={`workspace-row-${row.id ?? 'all'}`}
                style={[styles.row, current ? { backgroundColor: colour.accentTint } : null]}
              >
                <View>
                  <WorkspaceMark tenantId={row.id} size={48} />
                  {count > 0 ? <View style={styles.badge} testID={`workspace-badge-${row.id}`}><Text style={styles.badgeText}>{count > 99 ? '99+' : count}</Text></View> : null}
                </View>
                <Text style={[text.body, styles.name]} numberOfLines={1}>{row.name}</Text>
              </Pressable>
            );
          })}
          {pins && pins.length > 0 ? (
            <DropArea zone={drag.zone}>
            <View testID="workspace-pinned">
              <Text style={[text.heading, styles.title, styles.pinnedTitle]} accessibilityRole="header">{homeLabels(app.locale).pinned}</Text>
              {drag.arrange('pins', pins, pool).map((pin, at, list) => {
                const id = pinKey(pin);
                const move = (by: number) => {
                  const ids = list.map(pinKey);

                  ids.splice(at + by, 0, ...ids.splice(at, 1));
                  void save(ids);
                };
                const moves = [
                  ...(at > 0 ? [{ key: 'up', label: words.moveUp, onPress: () => move(-1) }] : []),
                  ...(at < list.length - 1 ? [{ key: 'down', label: words.moveDown, onPress: () => move(1) }] : []),
                ];

                return (
                  <Animated.View key={id} {...drag.row(id)}>
                    <HoldMenu groups={list.length > 1 ? [{ key: 'move', items: moves }] : []} drag={list.length > 1 ? drag.hold(id) : undefined}>
                      <Pressable
                        onPress={() => { onClose(); onOpenBoard?.({ tenantId: pin.tenantId, spaceId: pin.spaceId }); }}
                        accessibilityRole="button"
                        accessibilityLabel={pin.name}
                        accessibilityActions={moves.map((one) => ({ name: one.key, label: one.label }))}
                        onAccessibilityAction={(event) => moves.find((one) => one.key === event.nativeEvent.actionName)?.onPress()}
                        testID={`workspace-pin-${pin.spaceId}`}
                        style={styles.row}
                        {...(list.length > 1 && !DragMenuRow ? (({ onLongPress, onPressOut }) => ({ onLongPress: (event: GestureResponderEvent) => onLongPress(pointOf(event)), onPressOut }))(drag.press(id, () => {})) : {})}
                      >
                        <View style={styles.face}>
                          {pin.emoji ? <Text>{pin.emoji}</Text>
                            : pin.icon && hasSpaceIcon(pin.icon) ? <SpaceIcon glyph={pin.icon} size={ICON.tiny} color={colour.accentDeep} />
                            : <Glyph name="board" size={ICON.tiny} color={colour.accentDeep} />}
                        </View>
                        <Text style={[text.body, styles.name]} numberOfLines={1}>{pin.name}</Text>
                        {lens === null ? <Text style={[text.small, styles.workspace]} numberOfLines={1}>{pin.workspace}</Text> : null}
                      </Pressable>
                    </HoldMenu>
                  </Animated.View>
                );
              })}
            </View>
            </DropArea>
          ) : null}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const styles = themed(() => ({
  scrim: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.4)' },
  panel: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  title: { paddingHorizontal: space.lg, paddingBottom: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  name: { flex: 1 },
  pinnedTitle: { paddingTop: space.lg },
  face: { width: 48, alignItems: 'center' },
  workspace: { color: colour.muted, maxWidth: '40%' },
  badge: { position: 'absolute', top: -4, right: -6, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: colour.accentDeep },
  badgeText: { color: colour.surface, fontSize: 11, fontWeight: '600' },
}));
