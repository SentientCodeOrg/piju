/**
 * One compact board presentation shared by the web Home strip and the native
 * board list. The host owns navigation: web supplies only `href`, retaining a
 * real anchor; native supplies only `onPress`, so no touch can navigate twice.
 */

import React from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from '../../../index';
import { useTokens } from '../../../tokens';

export interface BoardFace {
  kind: 'image' | 'emoji' | 'class';
  class: string;
  emoji: string | null;
  url: string | null;
}

export interface BoardTileShape {
  id: number;
  name: string;
  workspace?: string | null;
  face: BoardFace;
  accent: string | null;
  openText: string;
  lateText: string | null;
  /** What the late count covers — drawn as the count's tooltip. */
  lateTitle?: string | null;
  pinned?: boolean;
  /** The day sheet's tile: open, late and done this week, stated as three figures (drawn only with `figureLabels`). */
  figures?: { open: number; late: number; done: number };
}

const FA_STYLE = /(^|\s)(fa|fas|far|fal|fab|fad|fat|fa-(solid|regular|light|thin|duotone|brands))(\s|$)/;

/**
 * The letter a space whose icon class would draw nothing is drawn as, or null
 * when it has a face. A class with no Font Awesome style prefix (a bare
 * `fa-rocket`) renders blank; `fas fa-table-columns` is a real choice and draws.
 */
export function faceInitial(face: BoardFace, name: string): string | null {
  if (face.kind !== 'class' || FA_STYLE.test(face.class)) return null;

  return Array.from(name.trim())[0]?.toUpperCase() ?? null;
}

/** Black or white, whichever reads on a `#rrggbb` ground; `fallback` for anything else (a theme token). */
export function inkOn(ground: string, fallback: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(ground);

  if (hex === null) return fallback;

  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16));

  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#1a1a1a' : '#ffffff';
}

type BoardTileAction =
  | { href: string; onPress?: never }
  | { href?: never; onPress: () => void };

export type BoardTileProps = BoardTileAction & {
  board: BoardTileShape;
  icon: (glyph: string) => React.ReactNode;
  pinnedIcon?: React.ReactNode;
  onLongPress?: () => void;
  delayLongPress?: number;
  /** Fill a list row rather than keeping the compact Home-strip width. */
  wide?: boolean;
  /** With `board.figures`: draw the roomy day-sheet tile, three figures under their words. */
  figureLabels?: { open: string; late: string; done: string };
  accessibilityLabel?: string;
  testID?: string;
};

export function BoardTile(props: BoardTileProps): React.ReactElement {
  const tokens = useTokens();
  const { board } = props;
  const { face } = board;
  const initial = faceInitial(face, board.name);
  const sheet = props.figureLabels !== undefined && board.figures !== undefined;

  const styles = StyleSheet.create({
    tile: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minWidth: 176,
      maxWidth: 224,
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderStyle: 'solid',
      borderColor: tokens.line,
      backgroundColor: tokens.surface,
      ...(Platform.OS === 'web' ? {
        transitionProperty: 'transform, box-shadow, border-color',
        transitionDuration: '0.12s',
      } : {}),
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.06,
      shadowRadius: 14,
    },
    tileHovered: {
      transform: [{ translateY: -1 }],
      borderColor: tokens['line-strong'],
      shadowColor: tokens['shade-deep'],
      shadowOffset: { width: 0, height: 18 },
      shadowOpacity: 0.22,
      shadowRadius: 40,
    },
    tilePressed: { backgroundColor: tokens['surface-2'] },
    wide: { width: '100%', maxWidth: '100%' },
    sheetTile: { flexDirection: 'column', alignItems: 'stretch', gap: 14, minWidth: 0, maxWidth: '100%', padding: 18, borderRadius: 14 },
    sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    sheetName: { flexShrink: 1, fontFamily: tokens['font-sans'], fontSize: 16, lineHeight: 22, fontWeight: 700, color: tokens.ink },
    figures: { flexDirection: 'row', gap: 8 },
    figure: { flex: 1, minWidth: 0 },
    figureValue: { fontFamily: tokens['font-sans'], fontSize: 24, lineHeight: 30, fontWeight: 700, color: tokens.ink },
    figureLate: { color: tokens['brick-ink'] },
    figureDone: { color: tokens['forest-ink'] },
    figureLabel: { fontFamily: tokens['font-sans'], fontSize: 13, lineHeight: 19.5, color: tokens.muted },
    faceTile: {
      width: sheet ? 36 : 30,
      height: sheet ? 36 : 30,
      borderRadius: sheet ? 10 : 9,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: initial !== null ? (board.accent ?? tokens.accent) : `${board.accent ?? tokens.accent}1f`,
    },
    faceImage: { width: sheet ? 36 : 30, height: sheet ? 36 : 30, borderRadius: sheet ? 10 : 9 },
    faceEmoji: { fontFamily: tokens['font-sans'], fontSize: 15.2, lineHeight: 15.2 },
    faceInitial: {
      fontFamily: tokens['font-sans'],
      fontSize: 14,
      lineHeight: 14,
      fontWeight: 700,
      color: inkOn(board.accent ?? tokens.accent, tokens.surface),
    },
    faceGlyph: {
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 12.8,
      color: board.accent ?? tokens.accent,
    },
    body: { flex: 1, minWidth: 0 },
    nameLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    name: {
      flexShrink: 1,
      fontFamily: tokens['font-sans'],
      fontSize: 12.8,
      lineHeight: 17.92,
      fontWeight: 700,
      color: tokens.ink,
    },
    counts: { flexDirection: 'row', gap: 6.4, marginTop: 1.6 },
    countText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.68,
      lineHeight: 16.352,
      color: tokens.muted,
    },
    lateText: {
      fontFamily: tokens['font-sans'],
      fontSize: 11.68,
      lineHeight: 16.352,
      fontWeight: 700,
      color: tokens.brick,
    },
  });

  const faceNode = (
    <View style={styles.faceTile} aria-hidden>
      {face.kind === 'image' && face.url !== null ? (
        <Image source={{ uri: face.url }} style={styles.faceImage} accessibilityLabel="" />
      ) : face.kind === 'emoji' && face.emoji !== null ? (
        <Text style={styles.faceEmoji}>{face.emoji}</Text>
      ) : initial !== null ? (
        <Text style={styles.faceInitial}>{initial}</Text>
      ) : (
        <Text style={styles.faceGlyph}>{props.icon(face.class)}</Text>
      )}
    </View>
  );

  return (
    <Pressable
      style={({ hovered, pressed }) => [
        styles.tile,
        sheet && styles.sheetTile,
        props.wide === true && styles.wide,
        hovered && styles.tileHovered,
        Platform.OS !== 'web' && pressed && styles.tilePressed,
      ]}
      href={props.href}
      onPress={props.onPress}
      onLongPress={props.onLongPress}
      delayLongPress={props.delayLongPress}
      accessibilityLabel={props.accessibilityLabel}
      testID={props.testID}
    >
      {sheet ? (
        <>
          <View style={styles.sheetHead}>
            {faceNode}
            <Text style={styles.sheetName} numberOfLines={1}>{board.name}</Text>
            {board.pinned === true && props.pinnedIcon !== undefined ? <View aria-hidden>{props.pinnedIcon}</View> : null}
          </View>
          <View style={styles.figures}>
            {(['open', 'late', 'done'] as const).map((key) => (
              <View key={key} style={styles.figure}>
                <Text style={[styles.figureValue, key === 'late' && board.figures![key] > 0 && styles.figureLate, key === 'done' && board.figures![key] > 0 && styles.figureDone]}>{board.figures![key]}</Text>
                <Text style={styles.figureLabel}>{props.figureLabels![key]}</Text>
              </View>
            ))}
          </View>
        </>
      ) : (
        <>
          {faceNode}
          <View style={styles.body}>
            <View style={styles.nameLine}>
              <Text style={styles.name} numberOfLines={1}>{board.name}</Text>
              {board.pinned === true && props.pinnedIcon !== undefined ? (
                <View aria-hidden>{props.pinnedIcon}</View>
              ) : null}
            </View>
            {board.workspace && <Text style={styles.countText}>{board.workspace}</Text>}
            <View style={styles.counts}>
              <Text style={styles.countText}>{board.openText}</Text>
              {board.lateText !== null && <Text style={styles.lateText} title={board.lateTitle ?? undefined}>{board.lateText}</Text>}
            </View>
          </View>
        </>
      )}
    </Pressable>
  );
}
