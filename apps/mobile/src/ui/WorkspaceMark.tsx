/**
 * O14/O15: a workspace's picture (its initial when it has none) and Home's
 * switcher button. Apart from `workspaceLens.tsx` because they draw an icon,
 * and the screens that only narrow by the lens should not import the icon set.
 */

import React from 'react';
import { Image, Pressable, Text, View, useWindowDimensions } from 'react-native';

import { mobileLabels } from '@piju/ui/mobile-labels';
import { Glyph, ICON } from './icons';
import { useApp } from './state';
import { colour, text, themed } from './theme';
import { lensName, useWorkspaceLens, useWorkspaces } from './workspaceLens';

/** A workspace's picture in a rounded square, or a tile with its initial. `label` names it for VoiceOver; without one it is decoration. */
export function WorkspaceMark({ tenantId, size, label, testID }: { tenantId: number | null; size: number; label?: string; testID?: string }): React.ReactElement {
  const { workspaces, pictures } = useWorkspaces();
  const one = tenantId === null ? null : workspaces.find((row) => row.tenantId === tenantId) ?? null;
  const box = { width: size, height: size, borderRadius: Math.round(size * 0.24) };
  const uri = tenantId === null ? undefined : pictures[tenantId];

  if (uri) {
    return <Image testID={testID} source={{ uri }} style={box} accessible={label !== undefined} accessibilityLabel={label} accessibilityRole="image" />;
  }

  return (
    <View testID={testID} style={[box, styles.tile, { backgroundColor: colour.accentTint }]} accessible={label !== undefined} accessibilityLabel={label} accessibilityRole="image">
      {tenantId === null
        ? <Glyph name="workspace" size={Math.round(size * 0.5)} color={colour.accentDeep} />
        : <Text style={{ color: colour.accentDeep, fontSize: Math.round(size * 0.45), fontWeight: '600' }}>{(one?.name ?? label ?? '?').trim().charAt(0).toUpperCase()}</Text>}
    </View>
  );
}

/** Home's header-left button. Absent (`null`) below two workspaces. */
export function WorkspaceButton({ onPress }: { onPress: () => void }): React.ReactElement | null {
  const app = useApp();
  const lens = useWorkspaceLens();
  const { workspaces } = useWorkspaces();
  const words = mobileLabels(app.locale);
  const width = useWindowDimensions().width;

  if (workspaces.length < 2) return null;

  const name = lensName(words, workspaces, lens);

  // ⚠️ THE NAME BESIDE THE PICTURE, LIKE SLACK — one line, ellipsised, and capped at 55% of the screen so it never reaches the bell.
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button" accessibilityLabel={words.workspaceLens.replace(':name', name)} testID="home-workspace-lens" style={[styles.button, { maxWidth: Math.round(width * 0.55) }]}>
      <WorkspaceMark tenantId={lens} size={28} />
      <Text style={[text.body, styles.name]} numberOfLines={1} testID="home-workspace-lens-name">{name}</Text>
      <Glyph name="expand" size={ICON.tiny} color={colour.inkSoft} />
    </Pressable>
  );
}

const styles = themed(() => ({
  tile: { alignItems: 'center', justifyContent: 'center' },
  button: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, color: colour.inkSoft },
}));
